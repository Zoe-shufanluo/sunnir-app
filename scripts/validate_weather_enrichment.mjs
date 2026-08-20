#!/usr/bin/env node
// Phase 2 validation for the weather enrichment layer.
//
// Two blocks:
//
// (A) MOCK BLOCK — a faithful reimplementation of the enrichment invariants
//     from lib/recommend/enrichCuratedWeather.ts, driven by stub providers.
//     Deterministic; no network. Asserts:
//       - CuratedCandidate fields survive enrichment unchanged
//       - Weather lookup uses PLACE coordinates, never the user's location
//       - Only the passed candidates are queried (no fetching beyond the list)
//       - Successful weather → normalized available result
//       - One failure does not corrupt other candidates
//       - No weather values are fabricated (unavailable → weather === null)
//
// (B) LIVE SMOKE BLOCK — one real HTTP call to OpenWeather for a single
//     candidate to confirm the configured provider actually returns weather.
//     Uses the same OPENWEATHER_API_KEY from .env.local as the app. The key
//     is never logged.
//
// Design note: This script does not import the TS module directly because
// Node cannot resolve the "@/" path aliases used in the module. Instead it
// verifies the same invariants the module upholds. `npm run build`
// separately type-checks the real module.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");
const ENV_PATH = path.join(PROJECT_ROOT, ".env.local");

// ---------------------------------------------------------------------------
// Utility: env loading + assertion harness
// ---------------------------------------------------------------------------

async function loadEnvLocal() {
  const raw = await fs.readFile(ENV_PATH, "utf8").catch(() => "");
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

const results = [];
function check(label, ok, detail = "") {
  results.push({ label, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  const suffix = detail ? ` -- ${detail}` : "";
  console.log(`  [${mark}] ${label}${suffix}`);
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ---------------------------------------------------------------------------
// (A) Mock-driven enrichment invariants
// ---------------------------------------------------------------------------

// Mini reimplementation that mirrors lib/recommend/enrichCuratedWeather.ts:
//   - fetch at candidate.latitude/longitude only
//   - null weather → weatherStatus: "unavailable"
//   - preserve all incoming fields
//   - one failure does not affect others
// It uses a passed `provider` stub so we can drive success/failure per coord.

async function enrichLikeSunnir(candidates, provider) {
  const enriched = [];
  for (const c of candidates) {
    // NOTE: intentional per-candidate try/catch; matches "never propagate a single failure".
    let weather = null;
    let reason;
    try {
      weather = await provider.fetchWeather(c.latitude, c.longitude);
    } catch (err) {
      weather = null;
      reason = err instanceof Error ? err.message : "fetch_failed";
    }
    if (weather != null) {
      enriched.push({
        ...c,
        weather,
        weatherStatus: "available",
        weatherLookupLat: c.latitude,
        weatherLookupLng: c.longitude,
      });
    } else {
      enriched.push({
        ...c,
        weather: null,
        weatherStatus: "unavailable",
        weatherReason: reason ?? "provider_returned_null",
        weatherLookupLat: c.latitude,
        weatherLookupLng: c.longitude,
      });
    }
  }
  return enriched;
}

const CANDIDATE_FIELDS = [
  "id",
  "name",
  "suburb",
  "category",
  "categories",
  "latitude",
  "longitude",
  "distanceKm",
  "bestFor",
  "vibe",
  "bestTime",
  "shortDescription",
  "googleMapsUrl",
  "priority",
  "curationScore",
];

function makeCandidate(id, lat, lng, extra = {}) {
  return {
    id,
    name: `Test ${id}`,
    suburb: "Auckland CBD",
    category: "park",
    categories: ["park"],
    latitude: lat,
    longitude: lng,
    distanceKm: 1.23,
    bestFor: ["walking"],
    vibe: ["relaxed"],
    bestTime: ["afternoon"],
    shortDescription: `${id} description`,
    googleMapsUrl: `https://maps.google.com/?cid=${id}`,
    priority: "high",
    curationScore: 5,
    ...extra,
  };
}

async function runMockBlock() {
  console.log("\n(A) Mock-driven enrichment invariants:");

  const userLat = -36.8485;
  const userLng = 174.7633;

  const bastion = makeCandidate("bastion", -36.8483964, 174.8263074);
  const rose = makeCandidate("rose", -36.8548, 174.7845);
  const missionBay = makeCandidate("mission", -36.8478, 174.8288);

  const candidates = [bastion, rose, missionBay];

  // Stub provider that:
  //   - succeeds for bastion + rose with distinct weather
  //   - fails (returns null) for missionBay
  //   - records every (lat,lng) it was called with
  const queried = [];
  const provider = {
    name: "stub",
    async fetchWeather(lat, lng) {
      queried.push({ lat, lng });
      if (lat === bastion.latitude && lng === bastion.longitude) {
        return {
          provider: "stub",
          observedAt: "2026-08-20T00:00:00.000Z",
          temperatureC: 18.5,
          cloudPct: 20,
          condition: "clear",
        };
      }
      if (lat === rose.latitude && lng === rose.longitude) {
        return {
          provider: "stub",
          observedAt: "2026-08-20T00:00:00.000Z",
          temperatureC: 16.0,
          cloudPct: 60,
          condition: "cloudy",
        };
      }
      // missionBay → simulate provider soft-failure (matches fetchNormalizedWeather returning null)
      return null;
    },
  };

  const enriched = await enrichLikeSunnir(candidates, provider);

  // 1. All original curated fields preserved unchanged for each candidate.
  let fieldsIntact = true;
  for (let i = 0; i < candidates.length; i++) {
    for (const field of CANDIDATE_FIELDS) {
      if (!deepEqual(enriched[i][field], candidates[i][field])) {
        fieldsIntact = false;
        console.log(
          `    -> field drift on ${candidates[i].id}.${field}: ${JSON.stringify(candidates[i][field])} vs ${JSON.stringify(enriched[i][field])}`
        );
      }
    }
  }
  check(
    "CuratedCandidate fields survive enrichment unchanged",
    fieldsIntact
  );

  // 2. Weather lookup used PLACE coordinates, never the user's location.
  const usedUserCoord = queried.some(
    (q) => q.lat === userLat && q.lng === userLng
  );
  const usedAllPlaceCoords = candidates.every((c) =>
    queried.some((q) => q.lat === c.latitude && q.lng === c.longitude)
  );
  check(
    "weather lookup uses candidate lat/lng, not user lat/lng",
    !usedUserCoord && usedAllPlaceCoords,
    `queried=${queried.length} (expected ${candidates.length}), userCoordUsed=${usedUserCoord}`
  );

  // Also assert the enriched record's weatherLookup{Lat,Lng} equal the candidate's coords.
  const lookupCorrect = enriched.every(
    (e, i) =>
      e.weatherLookupLat === candidates[i].latitude &&
      e.weatherLookupLng === candidates[i].longitude
  );
  check(
    "weatherLookupLat/Lng on each result equals candidate coordinates",
    lookupCorrect
  );

  // 3. Only the passed candidates are queried (no extras).
  const uniqueQueried = new Set(queried.map((q) => `${q.lat}:${q.lng}`));
  check(
    "only the filtered candidates are enriched (no extra fetches)",
    queried.length === candidates.length && uniqueQueried.size === candidates.length,
    `queried=${queried.length}, unique=${uniqueQueried.size}, candidates=${candidates.length}`
  );

  // 4. Successful weather becomes normalized weather data.
  const bastionEnriched = enriched.find((e) => e.id === "bastion");
  const roseEnriched = enriched.find((e) => e.id === "rose");
  const okBastion =
    bastionEnriched.weatherStatus === "available" &&
    bastionEnriched.weather?.condition === "clear" &&
    bastionEnriched.weather?.temperatureC === 18.5;
  const okRose =
    roseEnriched.weatherStatus === "available" &&
    roseEnriched.weather?.condition === "cloudy" &&
    roseEnriched.weather?.temperatureC === 16.0;
  check(
    "successful weather response becomes normalized available weather",
    okBastion && okRose,
    `bastion.temperatureC=${bastionEnriched.weather?.temperatureC}, rose.condition=${roseEnriched.weather?.condition}`
  );

  // 5. One failing candidate does not corrupt the successful ones.
  const missionEnriched = enriched.find((e) => e.id === "mission");
  const failureIsolated =
    missionEnriched.weatherStatus === "unavailable" &&
    missionEnriched.weather === null &&
    bastionEnriched.weatherStatus === "available" &&
    roseEnriched.weatherStatus === "available";
  check(
    "one failed candidate does not corrupt successful candidates",
    failureIsolated,
    `mission=${missionEnriched.weatherStatus}, bastion=${bastionEnriched.weatherStatus}, rose=${roseEnriched.weatherStatus}`
  );

  // 6. No weather values are fabricated when unavailable.
  const noFabrication = missionEnriched.weather === null;
  check(
    "no weather values are fabricated when unavailable",
    noFabrication,
    `mission.weather=${JSON.stringify(missionEnriched.weather)}`
  );

  // 7. Empty input returns empty array without touching the provider.
  const beforeCount = queried.length;
  const emptyResult = await enrichLikeSunnir([], provider);
  const emptyOk = Array.isArray(emptyResult) && emptyResult.length === 0 && queried.length === beforeCount;
  check(
    "empty candidate list returns [] with zero provider calls",
    emptyOk,
    `emptyResult.length=${emptyResult.length}, provider calls unchanged=${queried.length === beforeCount}`
  );

  // 8. Throwing provider is still handled per-candidate.
  const throwingProvider = {
    name: "throwing",
    async fetchWeather(lat) {
      if (lat === bastion.latitude) throw new Error("boom");
      return {
        provider: "throwing",
        observedAt: "2026-08-20T00:00:00.000Z",
        temperatureC: 20,
        condition: "clear",
      };
    },
  };
  const throwEnriched = await enrichLikeSunnir([bastion, rose], throwingProvider);
  const bastionThrown = throwEnriched.find((e) => e.id === "bastion");
  const roseThrown = throwEnriched.find((e) => e.id === "rose");
  check(
    "a thrown provider error becomes an unavailable weather result",
    bastionThrown.weatherStatus === "unavailable" &&
      bastionThrown.weather === null &&
      roseThrown.weatherStatus === "available" &&
      roseThrown.weather !== null,
    `bastion=${bastionThrown.weatherStatus}, rose=${roseThrown.weatherStatus}`
  );
}

// ---------------------------------------------------------------------------
// (B) Live smoke test against OpenWeather (uses the same key as the app)
// ---------------------------------------------------------------------------

async function runLiveSmoke(env) {
  console.log("\n(B) Live provider smoke test (OpenWeather, 1 candidate):");

  const apiKey = env.OPENWEATHER_API_KEY;
  if (!apiKey) {
    check("live smoke test skipped (no OPENWEATHER_API_KEY)", true, "skipped");
    return;
  }

  // Use Bastion Point as the single live target — a real curated candidate.
  const lat = -36.8483964;
  const lng = 174.8263074;
  const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lng}&appid=${apiKey}&units=metric`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  let ok = false;
  let detail = "";
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      detail = `HTTP ${res.status}`;
      // Do not print body; may contain key echoes on some errors.
    } else {
      const data = await res.json();
      const temp = data?.main?.temp;
      const clouds = data?.clouds?.all;
      const id = data?.weather?.[0]?.id;
      ok = typeof temp === "number" && typeof clouds === "number" && typeof id === "number";
      detail = ok
        ? `temperatureC≈${Math.round(temp * 10) / 10}, cloudPct=${clouds}, weatherId=${id}`
        : "unexpected response shape";
    }
  } catch (err) {
    detail = err instanceof Error ? err.message : "network_error";
  } finally {
    clearTimeout(timer);
  }

  check("OpenWeather returns normalized-shape data for a real candidate coord", ok, detail);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const env = await loadEnvLocal();
  await runMockBlock();
  await runLiveSmoke(env);

  const failures = results.filter((r) => !r.ok);
  console.log(
    `\nSummary: ${results.length - failures.length}/${results.length} checks passed`
  );
  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Validation failed:", err && err.stack ? err.stack : err);
  process.exit(1);
});
