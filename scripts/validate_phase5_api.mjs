#!/usr/bin/env node
// Phase 5 validation for the curated recommendation API.
//
// Blocks:
//   (A) Request-validator unit checks — verifies strict 400s for bad inputs.
//   (B) Orchestration state-machine checks — drives the real orchestration
//       with deterministic stub providers to force each of the four states.
//   (C) DTO shape checks — ensures the public response preserves fields the
//       UI needs and never invents weather values.
//   (D) Route-handler checks — calls the actual POST handler with a mock
//       Request to confirm end-to-end HTTP behavior.
//   (E) Small LIVE smoke test — one real POST through the handler using the
//       project's configured OpenWeather provider.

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

// Load env vars from .env.local so the LIVE block can hit OpenWeather.
async function loadEnvLocal() {
  const raw = await fs.readFile(path.join(PROJECT_ROOT, ".env.local"), "utf8").catch(() => "");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!(k in process.env)) process.env[k] = v;
  }
}
await loadEnvLocal();

// Dynamic imports of the real TS modules (via alias loader).
const {
  validateCuratedRecommendBody,
} = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/recommend/validateCuratedRequest.ts"))
    .href
);
const {
  getCuratedRecommendations,
} = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/recommend/getCuratedRecommendations.ts"))
    .href
);
const { toCuratedRecommendationResponse } = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/recommend/curatedDto.ts")).href
);
const { POST, GET } = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "app/api/recommend/curated/route.ts")).href
);

// Reset the cached weather provider so we can control it via env.
const { resetWeatherProvider } = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/weather/index.ts")).href
);
resetWeatherProvider();

// -----------------------------------------------------------------------------
// Harness
// -----------------------------------------------------------------------------

const results = [];
function check(label, ok, detail = "") {
  results.push({ label, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  const suffix = detail ? ` -- ${detail}` : "";
  console.log(`  [${mark}] ${label}${suffix}`);
}

function makeRequest(body) {
  return new Request("http://localhost/api/recommend/curated", {
    method: "POST",
    headers: { "content-type": "application/json", "x-request-id": "test-req" },
    body: JSON.stringify(body),
  });
}

// -----------------------------------------------------------------------------
// (A) Request validator
// -----------------------------------------------------------------------------

function runValidatorChecks() {
  console.log("\n(A) Request validator:");

  const good = validateCuratedRecommendBody({
    lat: -36.85, lng: 174.76, radiusKm: 5, category: "any",
  });
  check("valid body -> ok", good.ok === true);

  check(
    "missing lat -> 400",
    validateCuratedRecommendBody({ lng: 174.76, radiusKm: 5, category: "any" }).ok === false
  );
  check(
    "missing lng -> 400",
    validateCuratedRecommendBody({ lat: -36.85, radiusKm: 5, category: "any" }).ok === false
  );
  check(
    "missing radiusKm -> 400",
    validateCuratedRecommendBody({ lat: -36.85, lng: 174.76, category: "any" }).ok === false
  );
  check(
    "missing category -> 400",
    validateCuratedRecommendBody({ lat: -36.85, lng: 174.76, radiusKm: 5 }).ok === false
  );
  check(
    "lat out of range -> 400",
    validateCuratedRecommendBody({ lat: 91, lng: 174.76, radiusKm: 5, category: "any" }).ok === false
  );
  check(
    "lng out of range -> 400",
    validateCuratedRecommendBody({ lat: -36.85, lng: -181, radiusKm: 5, category: "any" }).ok === false
  );
  check(
    "unsupported radiusKm 7 -> 400 (no coercion)",
    validateCuratedRecommendBody({ lat: -36.85, lng: 174.76, radiusKm: 7, category: "any" }).ok === false
  );
  check(
    "invalid category -> 400 (no coercion)",
    validateCuratedRecommendBody({ lat: -36.85, lng: 174.76, radiusKm: 5, category: "restaurant_bar" }).ok === false
  );
  check(
    "non-object body -> 400",
    validateCuratedRecommendBody(null).ok === false &&
      validateCuratedRecommendBody("hello").ok === false &&
      validateCuratedRecommendBody([]).ok === false
  );
  check(
    "string lat -> 400",
    validateCuratedRecommendBody({ lat: "-36.85", lng: 174.76, radiusKm: 5, category: "any" }).ok === false
  );
}

// -----------------------------------------------------------------------------
// Stub providers
// -----------------------------------------------------------------------------

function stubProviderAllSunny() {
  return {
    name: "stub-sunny",
    async fetchWeather() {
      return {
        provider: "stub-sunny",
        observedAt: "2026-08-20T00:00:00.000Z",
        temperatureC: 22,
        cloudPct: 5,
        condition: "clear",
      };
    },
  };
}

function stubProviderAllCloudy() {
  return {
    name: "stub-cloudy",
    async fetchWeather() {
      return {
        provider: "stub-cloudy",
        observedAt: "2026-08-20T00:00:00.000Z",
        temperatureC: 14,
        cloudPct: 90,
        condition: "cloudy",
      };
    },
  };
}

function stubProviderAllNull() {
  return {
    name: "stub-null",
    async fetchWeather() {
      return null;
    },
  };
}

function stubProviderRecording() {
  const queried = [];
  return {
    provider: {
      name: "stub-record",
      async fetchWeather(lat, lng) {
        queried.push({ lat, lng });
        return {
          provider: "stub-record",
          observedAt: "2026-08-20T00:00:00.000Z",
          temperatureC: 20,
          cloudPct: 10,
          condition: "clear",
        };
      },
    },
    queried,
  };
}

// -----------------------------------------------------------------------------
// (B) Orchestration state-machine
// -----------------------------------------------------------------------------

async function runOrchestrationChecks() {
  console.log("\n(B) Orchestration state-machine:");

  const userLat = -36.8485;
  const userLng = 174.7633;

  // sunny_results
  const sunny = await getCuratedRecommendations(
    { lat: userLat, lng: userLng, radiusKm: 5, category: "any" },
    { provider: stubProviderAllSunny(), enrich: { useCache: false } }
  );
  check(
    "state=sunny_results when at least one primary exists",
    sunny.state === "sunny_results" && sunny.summary.primaryCount > 0,
    `state=${sunny.state}, primary=${sunny.summary.primaryCount}, fallback=${sunny.summary.fallbackCount}, unavailable=${sunny.summary.unavailableCount}`
  );

  // no_sunny_results
  const cloudy = await getCuratedRecommendations(
    { lat: userLat, lng: userLng, radiusKm: 5, category: "any" },
    { provider: stubProviderAllCloudy(), enrich: { useCache: false } }
  );
  check(
    "state=no_sunny_results when primary=0 and fallback>0",
    cloudy.state === "no_sunny_results" &&
      cloudy.summary.primaryCount === 0 &&
      cloudy.summary.fallbackCount > 0,
    `state=${cloudy.state}, primary=${cloudy.summary.primaryCount}, fallback=${cloudy.summary.fallbackCount}, unavailable=${cloudy.summary.unavailableCount}`
  );

  // weather_unavailable
  const unavail = await getCuratedRecommendations(
    { lat: userLat, lng: userLng, radiusKm: 5, category: "any" },
    { provider: stubProviderAllNull(), enrich: { useCache: false } }
  );
  check(
    "state=weather_unavailable when primary=0, fallback=0, unavailable>0",
    unavail.state === "weather_unavailable" &&
      unavail.summary.primaryCount === 0 &&
      unavail.summary.fallbackCount === 0 &&
      unavail.summary.unavailableCount > 0,
    `state=${unavail.state}, primary=${unavail.summary.primaryCount}, fallback=${unavail.summary.fallbackCount}, unavailable=${unavail.summary.unavailableCount}`
  );

  // no_candidates: point far from any curated place (middle of Pacific)
  const noCands = await getCuratedRecommendations(
    { lat: 0, lng: -155, radiusKm: 5, category: "any" },
    { provider: stubProviderAllSunny(), enrich: { useCache: false } }
  );
  check(
    "state=no_candidates when Phase 1 returns 0 candidates",
    noCands.state === "no_candidates" &&
      noCands.summary.candidateCount === 0 &&
      noCands.ranking.primary.length === 0 &&
      noCands.ranking.fallback.length === 0 &&
      noCands.ranking.unavailable.length === 0,
    `state=${noCands.state}, candidateCount=${noCands.summary.candidateCount}`
  );

  // Radius suggestion table
  const s2 = await getCuratedRecommendations(
    { lat: 0, lng: -155, radiusKm: 2, category: "any" },
    { provider: stubProviderAllSunny(), enrich: { useCache: false } }
  );
  const s5 = await getCuratedRecommendations(
    { lat: 0, lng: -155, radiusKm: 5, category: "any" },
    { provider: stubProviderAllSunny(), enrich: { useCache: false } }
  );
  const s10 = await getCuratedRecommendations(
    { lat: 0, lng: -155, radiusKm: 10, category: "any" },
    { provider: stubProviderAllSunny(), enrich: { useCache: false } }
  );
  const s20 = await getCuratedRecommendations(
    { lat: 0, lng: -155, radiusKm: 20, category: "any" },
    { provider: stubProviderAllSunny(), enrich: { useCache: false } }
  );

  check("no_candidates at radius 2 suggests 5", s2.suggestedRadiusKm === 5);
  check("no_candidates at radius 5 suggests 10", s5.suggestedRadiusKm === 10);
  check("no_candidates at radius 10 suggests 20", s10.suggestedRadiusKm === 20);
  check(
    "no_candidates at radius 20 has no wider suggestion",
    s20.suggestedRadiusKm === undefined
  );

  // No suggestion when candidates DO exist (even 0 primary/fallback).
  const noSuggWhenCandidates = await getCuratedRecommendations(
    { lat: userLat, lng: userLng, radiusKm: 5, category: "any" },
    { provider: stubProviderAllCloudy(), enrich: { useCache: false } }
  );
  check(
    "no_sunny_results does NOT include suggestedRadiusKm",
    noSuggWhenCandidates.suggestedRadiusKm === undefined
  );

  // Filter-before-weather ordering — count provider calls.
  const rec = stubProviderRecording();
  const filtered = await getCuratedRecommendations(
    { lat: userLat, lng: userLng, radiusKm: 5, category: "park" },
    { provider: rec.provider, enrich: { useCache: false } }
  );
  check(
    "weather queried ONLY for the already-filtered candidates (never the full 34)",
    rec.queried.length === filtered.summary.candidateCount &&
      rec.queried.length < 34,
    `queried=${rec.queried.length}, candidateCount=${filtered.summary.candidateCount}`
  );

  // radiusKm and category reach getCuratedCandidates correctly (evidenced by
  // candidates all matching the category + within radius).
  const parkAll = filtered.ranking.primary
    .concat(filtered.ranking.fallback, filtered.ranking.unavailable);
  const allParks = parkAll.every(
    (p) => p.category === "park" || p.categories.includes("park")
  );
  const withinRadius = parkAll.every((p) => p.distanceKm <= 5);
  check(
    "category param reaches getCuratedCandidates (every returned place is park)",
    parkAll.length === 0 || allParks
  );
  check(
    "radiusKm param reaches getCuratedCandidates (every distanceKm <= radius)",
    parkAll.length === 0 || withinRadius
  );

  // selectedRadiusKm reaches scoreCuratedCandidates -> distanceScore reflects the passed radius, not something else.
  //   distanceScore = round(clamp(1 - distanceKm/radiusKm, 0, 1) * 100)
  const scoredOk = parkAll.every((p) => {
    if (typeof p.distanceScore !== "number") return true; // unavailable candidates may lack scoring
    const expected = Math.round(
      Math.max(0, Math.min(1, 1 - p.distanceKm / 5)) * 100
    );
    return p.distanceScore === expected;
  });
  check(
    "selectedRadiusKm reaches scoreCuratedCandidates (distanceScore matches formula)",
    scoredOk
  );

  return { sunny, cloudy, unavail, noCands };
}

// -----------------------------------------------------------------------------
// (C) DTO shape checks
// -----------------------------------------------------------------------------

function runDtoChecks(orchState) {
  console.log("\n(C) DTO shape:");

  const dto = toCuratedRecommendationResponse(orchState.sunny);

  check(
    "DTO preserves state/query/summary",
    dto.state === orchState.sunny.state &&
      dto.query.radiusKm === orchState.sunny.query.radiusKm &&
      dto.query.category === orchState.sunny.query.category &&
      dto.summary.primaryCount === orchState.sunny.summary.primaryCount
  );

  // Order preserved from ranking layer -> DTO.
  const rankingIds = orchState.sunny.ranking.primary.map((p) => p.id);
  const dtoIds = dto.primary.map((p) => p.id);
  check(
    "DTO preserves primary ranking order (no resort)",
    JSON.stringify(rankingIds) === JSON.stringify(dtoIds)
  );

  // No mixing between primary and fallback.
  const sharedIds = dto.primary.filter((p) => dto.fallback.some((f) => f.id === p.id));
  check("primary and fallback contain disjoint id sets", sharedIds.length === 0);

  // Curated metadata present on each DTO. Phase 7 tightening: `sunny`,
  // `recommendationTier` and `priority` are no longer part of the public DTO.
  const first = dto.primary[0];
  if (first) {
    const requiredFields = [
      "id", "name", "suburb", "category", "categories", "distanceKm",
      "bestFor", "vibe", "bestTime", "googleMapsUrl",
      "weatherStatus",
    ];
    const missing = requiredFields.filter((f) => first[f] === undefined);
    check(
      "primary[0] DTO carries all curated fields",
      missing.length === 0,
      missing.length ? `missing=${missing.join(",")}` : ""
    );

    // Only sunScore remains on the public DTO. All other component scores +
    // finalScore are now server-internal (still computed, still drive ranking).
    check(
      "primary[0] DTO carries sunScore only (no distance/curation/final on the wire)",
      typeof first.sunScore === "number"
    );

    // Weather fields never invented — only expose what NormalizedWeather has.
    const weatherKeysAllowed = new Set([
      "provider", "observedAt", "condition", "temperatureC", "cloudPct", "precipMm",
    ]);
    const weatherKeysOk = first.weather
      ? Object.keys(first.weather).every((k) => weatherKeysAllowed.has(k))
      : true;
    check(
      "DTO weather fields are a subset of NormalizedWeather (no invented fields)",
      weatherKeysOk
    );

    // Implementation-only fields hidden.
    const HIDDEN_ON_PUBLIC_DTO = [
      "weatherLookupLat", "weatherLookupLng", "scoringStatus",
      // Phase 7: additional tightening
      "priority", "finalScore", "distanceScore", "normalizedCurationScore",
      "recommendationTier", "sunny", "weatherReason",
    ];
    const leaked = HIDDEN_ON_PUBLIC_DTO.filter((k) => k in first);
    check(
      "DTO does NOT expose implementation/editorial fields (weatherLookup*, scoringStatus, priority, finalScore, distanceScore, normalizedCurationScore, recommendationTier, sunny, weatherReason)",
      leaked.length === 0,
      leaked.length ? `leaked=${leaked.join(",")}` : ""
    );
  }

  // Unavailable candidate: no sunScore, no fabricated weather. `finalScore` is
  // no longer a public field so we only assert `sunScore` absence + weather===null.
  const unavailDto = toCuratedRecommendationResponse(orchState.unavail);
  const anyFabricated = unavailDto.unavailable.some(
    (u) =>
      "sunScore" in u ||
      (u.weather !== null && u.weather !== undefined)
  );
  check(
    "unavailable DTO has no fabricated sunScore and weather=null",
    !anyFabricated,
    unavailDto.unavailable.length === 0 ? "no unavailable to inspect" : ""
  );

  // no_candidates DTO carries suggestedRadiusKm (radius 5 -> 10).
  const noCandDto = toCuratedRecommendationResponse(orchState.noCands);
  check(
    "no_candidates DTO carries suggestedRadiusKm",
    noCandDto.suggestedRadiusKm === 10 &&
      noCandDto.primary.length === 0 &&
      noCandDto.fallback.length === 0 &&
      noCandDto.unavailable.length === 0,
    `suggestedRadiusKm=${noCandDto.suggestedRadiusKm}`
  );
}

// -----------------------------------------------------------------------------
// (D) Route handler
// -----------------------------------------------------------------------------

async function runRouteChecks() {
  console.log("\n(D) Route handler:");

  // GET -> 405
  const getRes = await GET(new Request("http://localhost/api/recommend/curated", { method: "GET" }));
  check("GET returns 405", getRes.status === 405);

  // Invalid JSON -> 400
  const badJson = await POST(
    new Request("http://localhost/api/recommend/curated", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not json",
    })
  );
  check("invalid JSON body -> 400", badJson.status === 400);

  // Missing field -> 400
  const missing = await POST(makeRequest({ lat: -36.85, lng: 174.76, radiusKm: 5 }));
  check("missing category -> 400", missing.status === 400);

  // Invalid radius -> 400
  const badR = await POST(makeRequest({ lat: -36.85, lng: 174.76, radiusKm: 7, category: "any" }));
  check("invalid radiusKm -> 400", badR.status === 400);

  // Invalid category -> 400
  const badCat = await POST(makeRequest({ lat: -36.85, lng: 174.76, radiusKm: 5, category: "restaurant_bar" }));
  check("invalid category -> 400", badCat.status === 400);

  // Invalid lat -> 400
  const badLat = await POST(makeRequest({ lat: 91, lng: 174.76, radiusKm: 5, category: "any" }));
  check("invalid latitude -> 400", badLat.status === 400);

  // Invalid lng -> 400
  const badLng = await POST(makeRequest({ lat: -36.85, lng: -181, radiusKm: 5, category: "any" }));
  check("invalid longitude -> 400", badLng.status === 400);
}

// -----------------------------------------------------------------------------
// (E) LIVE smoke test through the real handler + configured OpenWeather.
// -----------------------------------------------------------------------------

async function runLiveSmoke() {
  console.log("\n(E) Live smoke test (single POST through the real handler):");

  if (!process.env.OPENWEATHER_API_KEY) {
    check("live smoke skipped (no OPENWEATHER_API_KEY)", true, "skipped");
    return;
  }

  resetWeatherProvider(); // force re-read with the actual env key

  const req = makeRequest({
    lat: -36.8485,
    lng: 174.7633,
    radiusKm: 5,
    category: "any",
  });
  const res = await POST(req);
  const body = await res.json();

  check("live POST returns 200", res.status === 200);
  check(
    "live response body has success:true and expected shape",
    body?.success === true &&
      typeof body?.data?.state === "string" &&
      typeof body?.data?.summary === "object"
  );

  const d = body?.data;
  if (d) {
    console.log(
      `\n  Live result:`
    );
    console.log(`    state              : ${d.state}`);
    console.log(`    candidateCount     : ${d.summary.candidateCount}`);
    console.log(`    primaryCount       : ${d.summary.primaryCount}`);
    console.log(`    fallbackCount      : ${d.summary.fallbackCount}`);
    console.log(`    unavailableCount   : ${d.summary.unavailableCount}`);
    // Phase 7 note: finalScore / distanceScore / normalizedCurationScore /
    // sunny / recommendationTier are no longer on the public DTO. Diagnostics
    // show only what the wire carries — sunScore and distance.
    if (d.primary?.length > 0) {
      const p = d.primary[0];
      console.log(
        `    top primary        : ${p.id}  sun=${p.sunScore ?? "n/a"}  d=${p.distanceKm.toFixed(2)}km  cond=${p.weather?.condition ?? "n/a"}`
      );
    } else if (d.fallback?.length > 0) {
      const f = d.fallback[0];
      console.log(
        `    top fallback       : ${f.id}  sun=${f.sunScore ?? "n/a"}  d=${f.distanceKm.toFixed(2)}km  cond=${f.weather?.condition ?? "n/a"}`
      );
    }
  }
}

// -----------------------------------------------------------------------------
// Main
// -----------------------------------------------------------------------------

runValidatorChecks();
const orchState = await runOrchestrationChecks();
runDtoChecks(orchState);
await runRouteChecks();
await runLiveSmoke();

const failures = results.filter((r) => !r.ok);
console.log(
  `\nSummary: ${results.length - failures.length}/${results.length} checks passed`
);
if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
