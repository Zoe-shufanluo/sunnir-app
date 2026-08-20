#!/usr/bin/env node
// Phase 6 validation for the curated recommendation UI integration.
//
// Blocks:
//   (A) UI helpers (categoryLabel, humanizeTag, pickDisplayTags, conditionLabel,
//       formatTemperature, formatDistanceKm) — pure, deterministic checks.
//   (B) Category label ↔ API-value mapping (labels required by Phase 6 spec).
//   (C) fetchCuratedRecommendations against a stubbed global fetch — verifies
//       the request body shape and the client-side response typing.
//   (D) Presentation policy — verifies the caps in app/page.tsx by static
//       source inspection (top 3 primary, up to 2 fallback during sunny,
//       up to 3 fallback during no_sunny_results).
//   (E) English-only guard — asserts app/page.tsx and the shared UI files
//       contain no Chinese characters (but /suggest-place is untouched).

import { register } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import fs from "node:fs/promises";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");

register("./ts-alias-loader.mjs", {
  parentURL: pathToFileURL(__filename).href,
  data: { projectRoot: PROJECT_ROOT },
});

const {
  categoryLabel,
  humanizeTag,
  pickDisplayTags,
  conditionLabel,
  formatTemperature,
  formatDistanceKm,
  CATEGORY_OPTIONS,
} = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "src/lib/uiPlace.ts")).href
);

const { fetchCuratedRecommendations, PUBLIC_FILTER_CATEGORIES, RADIUS_OPTIONS_KM } =
  await import(
    pathToFileURL(path.join(PROJECT_ROOT, "src/lib/curatedRecommendation.ts")).href
  );

const results = [];
function check(label, ok, detail = "") {
  results.push({ label, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  const suffix = detail ? ` -- ${detail}` : "";
  console.log(`  [${mark}] ${label}${suffix}`);
}

// -----------------------------------------------------------------------------
// (A) UI helpers
// -----------------------------------------------------------------------------

console.log("\n(A) UI helpers:");

check("humanizeTag('getting_sun') === 'Getting sun'", humanizeTag("getting_sun") === "Getting sun");
check("humanizeTag('dog_walk') === 'Dog walk'", humanizeTag("dog_walk") === "Dog walk");
check("humanizeTag('') === ''", humanizeTag("") === "");

const t1 = pickDisplayTags(
  { vibe: ["relaxed", "scenic"], bestFor: ["walking", "sunset"], bestTime: ["sunset", "evening"] },
  3
);
check(
  "pickDisplayTags returns 3 diversified tags",
  Array.isArray(t1) && t1.length === 3 &&
    t1.includes("Relaxed") && t1.includes("Walking") && t1.includes("Sunset"),
  JSON.stringify(t1)
);

const t2 = pickDisplayTags({ vibe: [], bestFor: ["coffee"], bestTime: [] }, 3);
check("pickDisplayTags skips missing categories", t2.length === 1 && t2[0] === "Coffee");

const t3 = pickDisplayTags(
  { vibe: ["relaxed"], bestFor: ["relaxed"], bestTime: ["relaxed"] },
  3
);
check("pickDisplayTags de-duplicates repeated values", t3.length === 1);

check(
  "conditionLabel maps clear/cloudy/partly_cloudy correctly",
  conditionLabel("clear") === "Clear" &&
    conditionLabel("cloudy") === "Cloudy" &&
    conditionLabel("partly_cloudy", 20) === "Mostly clear" &&
    conditionLabel("partly_cloudy", 60) === "Partly cloudy"
);

check(
  "conditionLabel prioritises precipitation",
  conditionLabel("cloudy", 90, 3) === "Rainy" &&
    conditionLabel("clear", 5, 0.5) === "Light rain"
);

check(
  "conditionLabel never exposes raw provider IDs (unknown -> '—')",
  conditionLabel("thunderstorm_moderate_rain_800") === "—"
);

check(
  "formatTemperature rounds; undefined -> null",
  formatTemperature(21.6) === "22°C" && formatTemperature(undefined) === null
);

check(
  "formatDistanceKm uses 1 decimal below 10 and integer above",
  formatDistanceKm(3.24) === "3.2 km" && formatDistanceKm(11.7) === "12 km"
);

// -----------------------------------------------------------------------------
// (B) Category mapping (required by Phase 6 spec, section 3)
// -----------------------------------------------------------------------------

console.log("\n(B) Category mapping:");

const EXPECTED_MAP = [
  { label: "Any", value: "any" },
  { label: "Beaches", value: "beach" },
  { label: "Parks", value: "park" },
  { label: "Walks", value: "walk" },
  { label: "Viewpoints", value: "viewpoint" },
  { label: "Cafés", value: "cafe" },
  { label: "Shops", value: "shop" },
  { label: "Hidden Gems", value: "hidden_gem" },
];

for (const { label, value } of EXPECTED_MAP) {
  const opt = CATEGORY_OPTIONS.find((c) => c.value === value);
  check(
    `label "${label}" maps to API value "${value}"`,
    !!opt && opt.label === label
  );
}

check(
  "CATEGORY_OPTIONS values are exactly PUBLIC_FILTER_CATEGORIES (set-equal)",
  CATEGORY_OPTIONS.length === PUBLIC_FILTER_CATEGORIES.length &&
    CATEGORY_OPTIONS.every((o) => PUBLIC_FILTER_CATEGORIES.includes(o.value))
);

check(
  "RADIUS_OPTIONS_KM equals [2, 5, 10, 20]",
  JSON.stringify([...RADIUS_OPTIONS_KM]) === JSON.stringify([2, 5, 10, 20])
);

check(
  "categoryLabel('cafe') -> 'Cafés' (never a raw API value)",
  categoryLabel("cafe") === "Cafés" && categoryLabel("hidden_gem") === "Hidden Gems"
);

// -----------------------------------------------------------------------------
// (C) fetchCuratedRecommendations against a stubbed global fetch
// -----------------------------------------------------------------------------

console.log("\n(C) fetchCuratedRecommendations client:");

let capturedRequest = null;
function stubFetch(response) {
  globalThis.fetch = async (url, init) => {
    capturedRequest = {
      url: String(url),
      method: init?.method,
      contentType: (init?.headers && init.headers["Content-Type"]) || null,
      body: init?.body ? JSON.parse(init.body) : null,
    };
    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      async json() {
        return response.body;
      },
    };
  };
}

// Success
stubFetch({
  status: 200,
  body: {
    success: true,
    data: {
      state: "sunny_results",
      query: { radiusKm: 5, category: "park" },
      summary: { candidateCount: 3, primaryCount: 3, fallbackCount: 0, unavailableCount: 0 },
      primary: [], fallback: [], unavailable: [],
    },
  },
});

const ok = await fetchCuratedRecommendations({
  lat: -36.8485,
  lng: 174.7633,
  radiusKm: 5,
  category: "park",
});

check("fetcher POSTs to /api/recommend/curated", capturedRequest?.url === "/api/recommend/curated" && capturedRequest?.method === "POST");
check("fetcher sends application/json content type", capturedRequest?.contentType === "application/json");
check(
  "fetcher body contains {lat, lng, radiusKm, category} — no legacy fields",
  capturedRequest?.body &&
    Object.keys(capturedRequest.body).sort().join(",") === "category,lat,lng,radiusKm"
);
check(
  "fetcher body values are passed through as numbers/strings verbatim",
  capturedRequest?.body?.lat === -36.8485 &&
    capturedRequest?.body?.lng === 174.7633 &&
    capturedRequest?.body?.radiusKm === 5 &&
    capturedRequest?.body?.category === "park"
);
check("success result is ok:true with parsed data", ok.ok === true && ok.data?.state === "sunny_results");

// Server 400
stubFetch({ status: 400, body: { success: false, error: { code: "BAD_REQUEST", message: "raw server message" } } });
const bad = await fetchCuratedRecommendations({ lat: 0, lng: 0, radiusKm: 5, category: "any" });
check("400 returns ok:false with user-safe copy", bad.ok === false && bad.code === "BAD_REQUEST" && !/raw server message/.test(bad.message));

// Server 500 CONFIG_ERROR
stubFetch({ status: 500, body: { success: false, error: { code: "CONFIG_ERROR", message: "CONFIG_ERROR: OPENWEATHER_API_KEY missing in production" } } });
const cfg = await fetchCuratedRecommendations({ lat: 0, lng: 0, radiusKm: 5, category: "any" });
check(
  "500 CONFIG_ERROR returns generic user-safe copy (no server internals)",
  cfg.ok === false && cfg.code === "CONFIG_ERROR" && !/OPENWEATHER/.test(cfg.message) && !/API_KEY/.test(cfg.message)
);

// Network failure
globalThis.fetch = async () => {
  throw new Error("boom");
};
const net = await fetchCuratedRecommendations({ lat: 0, lng: 0, radiusKm: 5, category: "any" });
check("network error returns ok:false NETWORK_ERROR", net.ok === false && net.code === "NETWORK_ERROR");

// AbortError
globalThis.fetch = async () => {
  const e = new Error("aborted");
  e.name = "AbortError";
  throw e;
};
const aborted = await fetchCuratedRecommendations({ lat: 0, lng: 0, radiusKm: 5, category: "any" });
check("AbortError returns ok:false ABORTED (empty message)", aborted.ok === false && aborted.code === "ABORTED");

// -----------------------------------------------------------------------------
// (D) Presentation policy caps — parse app/page.tsx as source
// -----------------------------------------------------------------------------

console.log("\n(D) Presentation policy caps in app/page.tsx:");

const pageSrc = await fs.readFile(path.join(PROJECT_ROOT, "app/page.tsx"), "utf8");

check(
  "MAX_PRIMARY_DISPLAY = 3 constant present",
  /MAX_PRIMARY_DISPLAY\s*=\s*3\b/.test(pageSrc)
);
check(
  "MAX_FALLBACK_DURING_SUNNY = 2 constant present",
  /MAX_FALLBACK_DURING_SUNNY\s*=\s*2\b/.test(pageSrc)
);
check(
  "MAX_FALLBACK_DURING_NO_SUNNY = 3 constant present",
  /MAX_FALLBACK_DURING_NO_SUNNY\s*=\s*3\b/.test(pageSrc)
);
check(
  "primary slice uses MAX_PRIMARY_DISPLAY",
  /primary\.slice\(0,\s*MAX_PRIMARY_DISPLAY\)/.test(pageSrc)
);
check(
  "fallback during sunny slice uses MAX_FALLBACK_DURING_SUNNY",
  /fallback\.slice\(0,\s*MAX_FALLBACK_DURING_SUNNY\)/.test(pageSrc)
);
check(
  "fallback during no_sunny_results slice uses MAX_FALLBACK_DURING_NO_SUNNY",
  /fallback\.slice\(0,\s*MAX_FALLBACK_DURING_NO_SUNNY\)/.test(pageSrc)
);
check(
  "page never resorts by distance / sunScore / name (spec §17)",
  !/\.sort\(/.test(pageSrc)
);
check(
  "page calls the CURATED endpoint (not the legacy one)",
  /\/api\/recommend\/curated/.test(pageSrc) ||
    /fetchCuratedRecommendations/.test(pageSrc)
);
check(
  "page does not call the legacy /api/recommend directly",
  !/fetch\(\s*["']\/api\/recommend["']/.test(pageSrc)
);

// Card must not render internal ranking / diagnostic fields.
const cardSrc = await fs.readFile(
  path.join(PROJECT_ROOT, "app/components/CuratedRecommendationCard.tsx"),
  "utf8"
);
const HIDDEN_FIELDS = [
  "finalScore",
  "normalizedCurationScore",
  "distanceScore",
  "recommendationTier",
  "priority",
  "weatherReason",
];
for (const f of HIDDEN_FIELDS) {
  check(
    `card does NOT render ${f} (spec §9)`,
    !new RegExp(`place\\.${f}\\b`).test(cardSrc)
  );
}
check(
  "card renders googleMapsUrl (spec §10)",
  /place\.googleMapsUrl/.test(cardSrc)
);
check(
  "card uses button copy 'View on Google Maps'",
  /View on Google Maps/.test(cardSrc)
);
check(
  "card does NOT include an Amap/高德 link",
  !/amap|高德|Amap/.test(cardSrc)
);
check(
  "card uses target=\"_blank\" for Google Maps link",
  /target="_blank"/.test(cardSrc) && /rel="noopener noreferrer"/.test(cardSrc)
);

// State-message text checks.
const stateSrc = await fs.readFile(
  path.join(PROJECT_ROOT, "app/components/RecommendationStateMessage.tsx"),
  "utf8"
);
check(
  "no_sunny_results copy exists and matches spec",
  /No sunny spots found nearby right now\./.test(stateSrc)
);
check(
  "no_sunny_results copy does NOT call fallback places 'sunny'",
  !/sunny alternatives|sunny fallback|sunny spots below/i.test(stateSrc)
);
check(
  "weather_unavailable copy is distinct and does NOT say 'No sunny spots'",
  /Weather data is temporarily unavailable/.test(stateSrc) &&
    !/No sunny/.test(
      stateSrc.match(/state === "weather_unavailable"[\s\S]*?state === "no_candidates"/)?.[0] ?? ""
    )
);
check(
  "no_candidates copy interpolates radiusKm",
  /No matching places found within \{currentRadiusKm\} km/.test(stateSrc)
);
check(
  "'Try {suggestedRadiusKm} km instead' button present",
  /Try \{suggestedRadiusKm\} km instead/.test(stateSrc)
);
check(
  "when no suggestion, fallback copy 'Try another place type.' is shown",
  /Try another place type\./.test(stateSrc)
);

// -----------------------------------------------------------------------------
// (E) English-only guard for the new main UI
// -----------------------------------------------------------------------------

console.log("\n(E) English-only guard (main UI):");

const CJK = /[\u3400-\u9FFF\uFF00-\uFFEF]/; // CJK unified ideographs + fullwidth
const filesToCheck = [
  "app/page.tsx",
  "app/components/CuratedRecommendationCard.tsx",
  "app/components/RecommendationFilters.tsx",
  "app/components/RecommendationStateMessage.tsx",
  "src/lib/curatedRecommendation.ts",
  "src/lib/uiPlace.ts",
];
for (const rel of filesToCheck) {
  const src = await fs.readFile(path.join(PROJECT_ROOT, rel), "utf8");
  check(`${rel} contains no CJK characters`, !CJK.test(src));
}

// /suggest-place stays untouched (bilingual is intentional there).
const suggestSrc = await fs.readFile(
  path.join(PROJECT_ROOT, "app/suggest-place/page.tsx"),
  "utf8"
);
check(
  "/suggest-place still references the Chinese Google Form URL (untouched)",
  /docs\.google\.com\/forms\/d\/e\/1FAIpQLSfFiCtl_yaP9faoTO9qFFqUG49hPs2uCv_inY8J1HC6rsC5yQ/.test(
    suggestSrc
  )
);

// -----------------------------------------------------------------------------
// Summary
// -----------------------------------------------------------------------------

const failures = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failures.length}/${results.length} checks passed`);
if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
