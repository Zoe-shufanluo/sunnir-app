#!/usr/bin/env node
// Phase 3 real-TS-module integration validation.
//
// Registers a small custom loader (scripts/ts-alias-loader.mjs) so Node can
// resolve "@/*" aliases and extensionless TS imports, then dynamic-imports
// the REAL modules and exercises the full pipeline end-to-end:
//
//   getCuratedCandidates(...)           // Phase 1
//     -> enrichCandidatesWithWeather()  // Phase 2, with stub provider
//        -> scoreCuratedCandidates()    // Phase 3 (this phase)
//
// Also unit-checks the pure Phase 3 helpers:
//   - computeDistanceScore
//   - normalizeCurationScore
//
// No new npm dependency; relies on Node 24 native TypeScript support.

import { register } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");

register("./ts-alias-loader.mjs", {
  parentURL: pathToFileURL(__filename).href,
  data: { projectRoot: PROJECT_ROOT },
});

// -----------------------------------------------------------------------------
// Dynamic-import the actual TS modules
// -----------------------------------------------------------------------------

const curatedCandidatesMod = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/curatedCandidates.ts")).href
);
const enrichMod = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/recommend/enrichCuratedWeather.ts"))
    .href
);
const scoreMod = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/recommend/scoreCuratedCandidates.ts"))
    .href
);
const sunnyMod = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/weather/sunny.ts")).href
);

const { getCuratedCandidates } = curatedCandidatesMod;
const { enrichCandidatesWithWeather } = enrichMod;
const {
  scoreCuratedCandidates,
  computeDistanceScore,
  normalizeCurationScore,
  CURATION_SCORE_SOURCE_MIN,
  CURATION_SCORE_SOURCE_MAX,
} = scoreMod;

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

function nearly(a, b, epsilon = 1) {
  return Math.abs(a - b) <= epsilon;
}

// -----------------------------------------------------------------------------
// (A) Pure helper unit checks
// -----------------------------------------------------------------------------

function runHelperChecks() {
  console.log("\n(A) Pure helper checks:");

  // computeDistanceScore
  check(
    "distanceScore: 0 km with radius 10 -> 100",
    computeDistanceScore(0, 10) === 100
  );
  check(
    "distanceScore: half radius (5 km, radius 10) -> 50",
    nearly(computeDistanceScore(5, 10), 50, 0.5),
    `got ${computeDistanceScore(5, 10)}`
  );
  check(
    "distanceScore: at radius (10 km, radius 10) -> 0",
    computeDistanceScore(10, 10) === 0
  );
  check(
    "distanceScore: beyond radius is clamped to 0",
    computeDistanceScore(15, 10) === 0 && computeDistanceScore(1000, 10) === 0
  );
  check(
    "distanceScore: invalid radius returns null",
    computeDistanceScore(5, 0) === null &&
      computeDistanceScore(5, -1) === null &&
      computeDistanceScore(5, NaN) === null
  );
  check(
    "distanceScore: invalid distance returns null",
    computeDistanceScore(NaN, 10) === null &&
      computeDistanceScore(-1, 10) === null
  );

  // normalizeCurationScore — observed source scale 2..5
  check(
    `normalizeCurationScore: default source range is [${CURATION_SCORE_SOURCE_MIN}, ${CURATION_SCORE_SOURCE_MAX}]`,
    CURATION_SCORE_SOURCE_MIN === 2 && CURATION_SCORE_SOURCE_MAX === 5
  );
  check(
    "normalizeCurationScore: 2 -> 0, 5 -> 100, 3.5 -> 50",
    normalizeCurationScore(2) === 0 &&
      normalizeCurationScore(5) === 100 &&
      normalizeCurationScore(3.5) === 50
  );
  check(
    "normalizeCurationScore: values outside [2,5] are clamped, not extrapolated",
    normalizeCurationScore(1) === 0 && normalizeCurationScore(10) === 100
  );
  check(
    "normalizeCurationScore: undefined/null returns null (no fabrication)",
    normalizeCurationScore(undefined) === null &&
      normalizeCurationScore(null) === null &&
      normalizeCurationScore(NaN) === null
  );
}

// -----------------------------------------------------------------------------
// (B) End-to-end integration: real Phase 1 -> Phase 2 -> Phase 3
// -----------------------------------------------------------------------------

async function runIntegration() {
  console.log("\n(B) Integration (real modules, stub provider):");

  // Phase 1: get filtered curated candidates around Auckland CBD.
  // Uses "any" + 20 km so both weather-available and weather-unavailable
  // branches can be exercised by the stub provider below.
  const userLat = -36.8485;
  const userLng = 174.7633;
  const selectedRadiusKm = 20;
  const candidates = getCuratedCandidates(userLat, userLng, {
    radiusKm: selectedRadiusKm,
    category: "any",
  });

  check(
    "Phase 1 real getCuratedCandidates returns >= 3 candidates within 20 km of Auckland CBD",
    Array.isArray(candidates) && candidates.length >= 3,
    `count=${candidates?.length ?? "n/a"}`
  );

  // Sanity: no candidate exceeds radius.
  const outOfRadius = candidates.find((c) => c.distanceKm > selectedRadiusKm);
  check(
    "Phase 1 candidates all within selected radius",
    !outOfRadius,
    outOfRadius ? `${outOfRadius.id}@${outOfRadius.distanceKm}` : ""
  );

  // Phase 2: stub weather provider — one candidate deliberately unavailable, one deliberately sunny.
  const chosenUnavailableId = candidates[candidates.length - 1]?.id;
  const chosenSunnyId = candidates[0]?.id;
  const queried = [];
  const stubProvider = {
    name: "stub",
    async fetchWeather(lat, lng) {
      queried.push({ lat, lng });
      // Fail one lookup to test isolation.
      const failing = candidates.find(
        (c) => c.id === chosenUnavailableId && c.latitude === lat && c.longitude === lng
      );
      if (failing) return null;

      // Return sunny weather for the chosen sunny id, cloudy otherwise.
      const isSunny = candidates.some(
        (c) => c.id === chosenSunnyId && c.latitude === lat && c.longitude === lng
      );
      if (isSunny) {
        return {
          provider: "stub",
          observedAt: "2026-08-20T00:00:00.000Z",
          temperatureC: 20,
          cloudPct: 10,
          condition: "clear",
        };
      }
      return {
        provider: "stub",
        observedAt: "2026-08-20T00:00:00.000Z",
        temperatureC: 15,
        cloudPct: 80,
        condition: "cloudy",
      };
    },
  };

  const enriched = await enrichCandidatesWithWeather(candidates, {
    provider: stubProvider,
    useCache: false,
  });

  // Weather was queried at each candidate lat/lng (not user).
  const userCoordUsed = queried.some(
    (q) => q.lat === userLat && q.lng === userLng
  );
  const allPlaceCoordsUsed = candidates.every((c) =>
    queried.some((q) => q.lat === c.latitude && q.lng === c.longitude)
  );
  check(
    "Phase 2 fetches at candidate coords, not user coords",
    !userCoordUsed && allPlaceCoordsUsed,
    `queries=${queried.length}, candidates=${candidates.length}`
  );

  // Only filtered candidates queried.
  check(
    "Phase 2 only enriches the passed (filtered) candidates",
    queried.length === candidates.length
  );

  // Phase 3: score.
  const scored = scoreCuratedCandidates(enriched, {
    selectedRadiusKm,
  });

  check(
    "Phase 3 produces one scored record per enriched candidate",
    scored.length === enriched.length
  );

  // All original curated fields survive the whole pipeline.
  const curatedFieldsIntact = candidates.every((orig, i) => {
    const s = scored.find((x) => x.id === orig.id);
    if (!s) return false;
    const keys = [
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
    for (const k of keys) {
      if (JSON.stringify(s[k]) !== JSON.stringify(orig[k])) {
        console.log(`    -> field drift on ${orig.id}.${k}`);
        return false;
      }
    }
    return true;
  });
  check(
    "curated candidate fields survive all three phases unchanged",
    curatedFieldsIntact
  );

  // Weather-available result behavior.
  const availableScored = scored.filter(
    (s) => s.weatherStatus === "available"
  );
  const anyMissingSunEval = availableScored.some(
    (s) => !s.sunnyEvaluation || (s.sunnyEvaluation.isSunny !== true && s.sunnyEvaluation.isSunny !== false)
  );
  check(
    "weather available -> sunnyEvaluation.isSunny is boolean (true/false), never null",
    availableScored.length > 0 && !anyMissingSunEval,
    `available=${availableScored.length}`
  );

  const anyMissingSunScore = availableScored.some(
    (s) => typeof s.sunScore !== "number" || s.sunScore < 0 || s.sunScore > 100
  );
  check(
    "weather available -> sunScore is a 0-100 number",
    !anyMissingSunScore
  );

  const anyBadScoringStatus = availableScored.some(
    (s) => s.scoringStatus !== "scored"
  );
  check(
    'weather available -> scoringStatus === "scored"',
    !anyBadScoringStatus
  );

  // Weather-unavailable result behavior.
  const unavailableScored = scored.filter(
    (s) => s.weatherStatus === "unavailable"
  );
  const badUnavail = unavailableScored.some((s) => {
    return (
      s.scoringStatus !== "weather_unavailable" ||
      s.sunnyEvaluation.isSunny !== null ||
      "sunScore" in s // sunScore must be ABSENT, not fabricated
    );
  });
  check(
    "weather unavailable -> sunnyEvaluation.isSunny === null, sunScore absent, scoringStatus === 'weather_unavailable'",
    unavailableScored.length >= 1 && !badUnavail,
    `unavailable=${unavailableScored.length}`
  );

  // Distance score correctness on the pipeline.
  const anyBadDistScore = scored.some((s) => {
    if (typeof s.distanceScore !== "number") return true;
    const expected = Math.round(
      Math.max(0, Math.min(1, 1 - s.distanceKm / selectedRadiusKm)) * 100
    );
    return s.distanceScore !== expected;
  });
  check(
    "distanceScore on each candidate matches the formula for the selected radius",
    !anyBadDistScore
  );

  // Normalized curation score matches the helper (2..5 -> 0..100).
  const anyBadCurationNorm = scored.some((s) => {
    const expected = normalizeCurationScore(s.curationScore);
    const actual = s.normalizedCurationScore ?? null;
    return actual !== expected;
  });
  check(
    "normalizedCurationScore on each candidate matches normalizeCurationScore(raw)",
    !anyBadCurationNorm
  );

  // No arbitrary finalScore field.
  const anyFinalScore = scored.some(
    (s) =>
      "finalScore" in s ||
      "compositeScore" in s ||
      "score" in s // guard against stealth
  );
  check(
    "no combined finalScore/score field is added (weights not decided)",
    !anyFinalScore
  );

  // Priority preserved verbatim (not converted to a numeric contribution).
  const priorityPreserved = scored.every((s) => {
    return s.priority === "high" || s.priority === "medium" || s.priority === "review";
  });
  check("priority preserved as editorial metadata (not numeric)", priorityPreserved);

  // Sanity: sunny candidate is classified sunny by evaluateSunny.
  const sunnyRecord = scored.find((s) => s.id === chosenSunnyId);
  if (sunnyRecord && sunnyRecord.weatherStatus === "available") {
    check(
      `evaluateSunny classifies the sunny stub weather as isSunny=true (${chosenSunnyId})`,
      sunnyRecord.sunnyEvaluation.isSunny === true,
      `isSunny=${sunnyRecord.sunnyEvaluation.isSunny}, reason=${sunnyRecord.sunnyEvaluation.reason}`
    );
  }

  // Print a compact summary of the scored output.
  console.log("\n  Scored sample (id, distKm, sunScore, distScore, curScore, status):");
  for (const s of scored.slice(0, 6)) {
    console.log(
      `    - ${s.id.padEnd(48)} d=${s.distanceKm.toString().padStart(4)}km  sun=${
        s.sunScore ?? "--"
      }  dist=${s.distanceScore ?? "--"}  cur=${
        s.normalizedCurationScore ?? "--"
      }  status=${s.scoringStatus}`
    );
  }
}

// -----------------------------------------------------------------------------
// Main
// -----------------------------------------------------------------------------

runHelperChecks();
await runIntegration();

const failures = results.filter((r) => !r.ok);
console.log(
  `\nSummary: ${results.length - failures.length}/${results.length} checks passed`
);
if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
