#!/usr/bin/env node
// Geocode SunNir MVP places via Google Places API (New) - Text Search.
// Reads:  data/sunnir_geocoding_queue_mvp36_v0_4.json
// Writes: data/sunnir_geocoded_mvp36_v0_4.json
//         data/sunnir_geocoded_mvp36_v0_4.csv

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(PROJECT_ROOT, "data");
const INPUT_PATH = path.join(DATA_DIR, "sunnir_geocoding_queue_mvp36_v0_4.json");
const OUTPUT_JSON = path.join(DATA_DIR, "sunnir_geocoded_mvp36_v0_4.json");
const OUTPUT_CSV = path.join(DATA_DIR, "sunnir_geocoded_mvp36_v0_4.csv");
const ENV_PATH = path.join(PROJECT_ROOT, ".env.local");

const PLACES_ENDPOINT = "https://places.googleapis.com/v1/places:searchText";
const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.googleMapsUri",
  "places.primaryType",
].join(",");

// Politeness / rate-limit spacing between requests (ms).
const REQUEST_DELAY_MS = 250;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadEnvLocal(envPath) {
  let raw;
  try {
    raw = await fs.readFile(envPath, "utf8");
  } catch (err) {
    throw new Error(`Unable to read .env.local at ${envPath}: ${err.message}`);
  }
  const env = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

// Normalize a string for loose matching (lowercase, strip accents, collapse punct).
function normalize(str) {
  if (!str) return "";
  return String(str)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

// Extract meaningful tokens (drop very short/common tokens) from a name.
function tokenize(str) {
  const stop = new Set([
    "the", "and", "of", "a", "an", "cafe", "coffee", "bar", "bistro",
    "restaurant", "park", "beach", "regional", "reserve", "nature",
    "gallery", "library", "farm", "house", "rooms", "tea", "eatery",
    "bay", "st", "mount", "mt",
  ]);
  return normalize(str)
    .split(" ")
    .filter((t) => t.length >= 3 && !stop.has(t));
}

// suburb_or_area can contain multiple parts separated by '/'.
function suburbParts(suburb) {
  if (!suburb) return [];
  return String(suburb)
    .split("/")
    .map((s) => normalize(s))
    .filter(Boolean);
}

function classifyConfidence(place, googlePlace) {
  if (!googlePlace) return "low";

  const inputName = place.canonical_name || "";
  const suburbs = suburbParts(place.suburb_or_area);

  const gName = googlePlace.displayName?.text || "";
  const gAddress = googlePlace.formattedAddress || "";
  const gNameNorm = normalize(gName);
  const gAddrNorm = normalize(gAddress);

  const inputTokens = tokenize(inputName);
  let nameMatched = false;
  if (inputTokens.length === 0) {
    // fallback: whole normalized name substring check
    nameMatched = gNameNorm.includes(normalize(inputName));
  } else {
    const hits = inputTokens.filter((t) => gNameNorm.includes(t)).length;
    nameMatched = hits / inputTokens.length >= 0.6;
  }

  const suburbMatched = suburbs.some((s) => s && gAddrNorm.includes(s));

  if (nameMatched && suburbMatched) return "high";
  if (nameMatched || suburbMatched) return "medium";
  return "low";
}

function buildQuery(place) {
  if (place.api_query && String(place.api_query).trim()) {
    return String(place.api_query).trim();
  }
  const parts = [];
  if (place.canonical_name) parts.push(String(place.canonical_name).trim());
  if (place.suburb_or_area) parts.push(String(place.suburb_or_area).trim());
  parts.push("Auckland");
  parts.push("New Zealand");
  return parts.filter(Boolean).join(", ");
}

async function textSearch(query, apiKey) {
  const body = {
    textQuery: query,
    languageCode: "en",
    regionCode: "NZ",
    maxResultCount: 5,
  };
  const res = await fetch(PLACES_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": FIELD_MASK,
    },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { _rawText: text };
  }

  return { ok: res.ok, status: res.status, json, rawText: text };
}

function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv(rows, columns) {
  const header = columns.join(",");
  const lines = rows.map((r) =>
    columns.map((c) => csvEscape(r[c])).join(",")
  );
  return [header, ...lines].join("\r\n") + "\r\n";
}

function isFatalGoogleError(status, json) {
  // Auth/billing/restriction/config errors -> stop entire run.
  if (status === 401 || status === 403) return true;
  const err = json && json.error;
  if (!err) return false;
  const statusStr = String(err.status || "").toUpperCase();
  const fatalStatuses = new Set([
    "UNAUTHENTICATED",
    "PERMISSION_DENIED",
    "FAILED_PRECONDITION",
    "RESOURCE_EXHAUSTED",
  ]);
  if (fatalStatuses.has(statusStr)) return true;
  const msg = String(err.message || "").toLowerCase();
  const fatalKeywords = [
    "api key",
    "api_key",
    "not authorized",
    "not enabled",
    "billing",
    "referer",
    "referrer",
    "ip address",
    "restrict",
    "permission",
    "expired",
    "invalid key",
  ];
  return fatalKeywords.some((k) => msg.includes(k));
}

async function main() {
  const env = await loadEnvLocal(ENV_PATH);
  const apiKey = env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    console.error("ERROR: GOOGLE_MAPS_API_KEY is missing from .env.local");
    process.exit(1);
  }

  const inputRaw = await fs.readFile(INPUT_PATH, "utf8");
  const inputPlaces = JSON.parse(inputRaw);
  if (!Array.isArray(inputPlaces)) {
    throw new Error("Input JSON is not an array");
  }

  console.log(`Loaded ${inputPlaces.length} places from ${path.relative(PROJECT_ROOT, INPUT_PATH)}`);
  console.log("Starting Google Places API (New) Text Search geocoding...\n");

  const results = [];
  const summary = {
    total: inputPlaces.length,
    matched: 0,
    high: 0,
    medium: 0,
    low: 0,
    needs_manual_verification: 0,
    not_found: 0,
    api_error: 0,
  };

  for (let i = 0; i < inputPlaces.length; i++) {
    const place = inputPlaces[i];
    const query = buildQuery(place);
    const label = `${(i + 1).toString().padStart(2, "0")}/${inputPlaces.length}`;
    process.stdout.write(`[${label}] ${place.canonical_name || place.place_id} ... `);

    const enriched = {
      ...place,
      google_place_id: null,
      latitude: null,
      longitude: null,
      matched_display_name: null,
      formatted_address: null,
      canonical_google_maps_url: null,
      google_primary_type: null,
      geocode_status: null,
      match_confidence: null,
    };

    let response;
    try {
      response = await textSearch(query, apiKey);
    } catch (err) {
      enriched.geocode_status = "api_error";
      enriched.match_confidence = "low";
      summary.api_error += 1;
      results.push(enriched);
      console.log(`api_error (network: ${err.message})`);
      await sleep(REQUEST_DELAY_MS);
      continue;
    }

    if (!response.ok) {
      // Check for fatal auth/billing/restriction errors -> stop.
      if (isFatalGoogleError(response.status, response.json)) {
        console.log("FATAL");
        console.error("\n--- Google Places API returned a fatal error. Aborting run. ---");
        console.error(`HTTP ${response.status}`);
        console.error(JSON.stringify(response.json, null, 2));
        // Save partial results so nothing is lost.
        results.push(enriched);
        await fs.writeFile(
          OUTPUT_JSON.replace(/\.json$/, ".partial.json"),
          JSON.stringify(results, null, 2),
          "utf8"
        );
        process.exit(2);
      }

      enriched.geocode_status = "api_error";
      enriched.match_confidence = "low";
      summary.api_error += 1;
      const errMsg =
        response.json?.error?.message || `HTTP ${response.status}`;
      results.push(enriched);
      console.log(`api_error (${errMsg})`);
      await sleep(REQUEST_DELAY_MS);
      continue;
    }

    const placesArr = response.json?.places || [];
    if (placesArr.length === 0) {
      enriched.geocode_status = "not_found";
      enriched.match_confidence = "low";
      summary.not_found += 1;
      results.push(enriched);
      console.log("not_found");
      await sleep(REQUEST_DELAY_MS);
      continue;
    }

    const top = placesArr[0];
    enriched.google_place_id = top.id ?? null;
    enriched.latitude = top.location?.latitude ?? null;
    enriched.longitude = top.location?.longitude ?? null;
    enriched.matched_display_name = top.displayName?.text ?? null;
    enriched.formatted_address = top.formattedAddress ?? null;
    enriched.canonical_google_maps_url = top.googleMapsUri ?? null;
    enriched.google_primary_type = top.primaryType ?? null;

    const confidence = classifyConfidence(place, top);
    enriched.match_confidence = confidence;

    if (confidence === "high") {
      enriched.geocode_status = "matched";
      summary.matched += 1;
      summary.high += 1;
    } else if (confidence === "medium") {
      enriched.geocode_status = "matched";
      summary.matched += 1;
      summary.medium += 1;
    } else {
      enriched.geocode_status = "needs_manual_verification";
      summary.needs_manual_verification += 1;
      summary.low += 1;
    }

    results.push(enriched);
    console.log(
      `${enriched.geocode_status} [${confidence}] -> ${enriched.matched_display_name}`
    );

    await sleep(REQUEST_DELAY_MS);
  }

  // Write JSON output.
  await fs.writeFile(OUTPUT_JSON, JSON.stringify(results, null, 2), "utf8");

  // Write CSV output.
  const csvColumns = [
    "place_id",
    "canonical_name",
    "suburb_or_area",
    "primary_category",
    "place_kind",
    "priority",
    "status",
    "google_maps_query",
    "supplied_google_maps_url_or_address",
    "needs_manual_verification",
    "notes",
    "api_query",
    "google_place_id",
    "latitude",
    "longitude",
    "matched_display_name",
    "formatted_address",
    "canonical_google_maps_url",
    "google_primary_type",
    "geocode_status",
    "match_confidence",
  ];
  await fs.writeFile(OUTPUT_CSV, toCsv(results, csvColumns), "utf8");

  console.log("\n---------- SUMMARY ----------");
  console.log(`Total processed          : ${summary.total}`);
  console.log(`Matched                  : ${summary.matched}`);
  console.log(`  - high confidence      : ${summary.high}`);
  console.log(`  - medium confidence    : ${summary.medium}`);
  console.log(`Needs manual verification: ${summary.needs_manual_verification}`);
  console.log(`Not found                : ${summary.not_found}`);
  console.log(`API errors               : ${summary.api_error}`);
  console.log("-----------------------------");
  console.log(`JSON output: ${path.relative(PROJECT_ROOT, OUTPUT_JSON)}`);
  console.log(`CSV  output: ${path.relative(PROJECT_ROOT, OUTPUT_CSV)}`);
}

main().catch((err) => {
  console.error("\nUnexpected error:", err && err.stack ? err.stack : err);
  process.exit(1);
});
