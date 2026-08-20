#!/usr/bin/env node
// Phase 4 validation for the ranking layer.
//
// Two blocks:
//
// (A) Focused unit checks on the ranking module — weights, sample calc,
//     tier assignment, sorting/tie-break, no priority/category/bestFor influence,
//     Top-N is not forced.
//
// (B) End-to-end integration test using the REAL TypeScript modules:
//
//     getCuratedCandidates -> enrichCandidatesWithWeather -> scoreCuratedCandidates
//       -> rankCuratedCandidates
//
// Uses the same tiny ts-alias-loader that Phase 3 established (no npm deps).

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

const curatedMod = await import(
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
const rankMod = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/recommend/rankCuratedCandidates.ts"))
    .href
);

const { getCuratedCandidates } = curatedMod;
const { enrichCandidatesWithWeather } = enrichMod;
const { scoreCuratedCandidates } = scoreMod;
const {
  rankCuratedCandidates,
  computeFinalScore,
  SUN_SCORE_WEIGHT,
  DISTANCE_SCORE_WEIGHT,
  CURATION_SCORE_WEIGHT,
} = rankMod;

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

function makeScored(overrides = {}) {
  return {
    id: overrides.id ?? "test",
    name: overrides.name ?? "Test",
    suburb: overrides.suburb ?? "Auckland CBD",
    category: overrides.category ?? "park",
    categories: overrides.categories ?? ["park"],
    latitude: overrides.latitude ?? -36.85,
    longitude: overrides.longitude ?? 174.76,
    distanceKm: overrides.distanceKm ?? 1,
    bestFor: overrides.bestFor ?? ["walking"],
    vibe: overrides.vibe ?? ["relaxed"],
    bestTime: overrides.bestTime ?? ["afternoon"],
    shortDescription: overrides.shortDescription,
    googleMapsUrl: overrides.googleMapsUrl ?? "https://maps.example",
    priority: overrides.priority ?? "high",
    curationScore: overrides.curationScore ?? 5,
    weather: overrides.weather ?? {
      provider: "stub",
      observedAt: "2026-08-20T00:00:00.000Z",
      temperatureC: 20,
      cloudPct: 10,
      condition: "clear",
    },
    weatherStatus: overrides.weatherStatus ?? "available",
    weatherLookupLat: overrides.latitude ?? -36.85,
    weatherLookupLng: overrides.longitude ?? 174.76,
    sunnyEvaluation: overrides.sunnyEvaluation ?? {
      isSunny: true,
      reason: "cloudPct<=30",
      criteria: { cloudPctMax: 30, precipMmMax: 0, allowedConditions: ["clear", "partly_cloudy"] },
    },
    sunScore: overrides.sunScore,
    distanceScore: overrides.distanceScore,
    normalizedCurationScore: overrides.normalizedCurationScore,
    scoringStatus: overrides.scoringStatus ?? "scored",
  };
}

// -----------------------------------------------------------------------------
// (A) Unit checks
// -----------------------------------------------------------------------------

function runUnitChecks() {
  console.log("\n(A) Ranking unit checks:");

  // Weight constants sum to 1.
  const sum = SUN_SCORE_WEIGHT + DISTANCE_SCORE_WEIGHT + CURATION_SCORE_WEIGHT;
  check(
    `weight constants sum to 1 (${SUN_SCORE_WEIGHT} + ${DISTANCE_SCORE_WEIGHT} + ${CURATION_SCORE_WEIGHT})`,
    Math.abs(sum - 1) < 1e-9,
    `sum=${sum}`
  );

  // Known sample: sunScore 80, distanceScore 90, normalizedCurationScore 80 -> 83.
  const sample = computeFinalScore({
    sunScore: 80,
    distanceScore: 90,
    normalizedCurationScore: 80,
  });
  check(
    "sample: sunScore=80, distance=90, curation=80 -> finalScore 83",
    sample === 83,
    `got ${sample}`
  );

  // finalScore endpoint bounds.
  const zeroes = computeFinalScore({ sunScore: 0, distanceScore: 0, normalizedCurationScore: 0 });
  const hundreds = computeFinalScore({ sunScore: 100, distanceScore: 100, normalizedCurationScore: 100 });
  check("finalScore stays in 0..100", zeroes === 0 && hundreds === 100);

  // Missing component -> null (no fabrication).
  check(
    "computeFinalScore returns null when any component is missing",
    computeFinalScore({ sunScore: undefined, distanceScore: 50, normalizedCurationScore: 50 }) === null &&
      computeFinalScore({ sunScore: 50, distanceScore: undefined, normalizedCurationScore: 50 }) === null &&
      computeFinalScore({ sunScore: 50, distanceScore: 50, normalizedCurationScore: undefined }) === null
  );

  // Tier assignment.
  const sunnyC = makeScored({
    id: "sunny",
    sunScore: 90, distanceScore: 100, normalizedCurationScore: 100,
    sunnyEvaluation: { isSunny: true, reason: "ok", criteria: {} },
  });
  const cloudyC = makeScored({
    id: "cloudy",
    sunScore: 40, distanceScore: 80, normalizedCurationScore: 80,
    sunnyEvaluation: { isSunny: false, reason: "cloudy", criteria: {} },
  });
  const unavailC = makeScored({
    id: "unavail",
    weather: null,
    weatherStatus: "unavailable",
    sunnyEvaluation: { isSunny: null, reason: "no_weather", criteria: {} },
    scoringStatus: "weather_unavailable",
    // sunScore intentionally absent
    distanceScore: 60,
    normalizedCurationScore: 0,
  });

  const r1 = rankCuratedCandidates([sunnyC, cloudyC, unavailC]);
  check(
    "isSunny=true -> primary",
    r1.primary.length === 1 && r1.primary[0].id === "sunny"
  );
  check(
    "isSunny=false with weather available -> fallback",
    r1.fallback.length === 1 && r1.fallback[0].id === "cloudy"
  );
  check(
    "weather unavailable -> unavailable",
    r1.unavailable.length === 1 && r1.unavailable[0].id === "unavail"
  );

  check(
    "unavailable candidate has NO finalScore",
    !("finalScore" in r1.unavailable[0]) || r1.unavailable[0].finalScore === undefined
  );
  check(
    "primary candidate has finalScore",
    typeof r1.primary[0].finalScore === "number"
  );
  check(
    "fallback candidate has finalScore",
    typeof r1.fallback[0].finalScore === "number"
  );
  check(
    "recommendationTier field set correctly",
    r1.primary[0].recommendationTier === "primary" &&
      r1.fallback[0].recommendationTier === "fallback" &&
      r1.unavailable[0].recommendationTier === "unavailable"
  );

  // Sort by finalScore desc within primary.
  const primaryA = makeScored({ id: "pA", sunScore: 100, distanceScore: 100, normalizedCurationScore: 100 }); // final=100
  const primaryB = makeScored({ id: "pB", sunScore: 60, distanceScore: 100, normalizedCurationScore: 100 });  // final=78
  const primaryC = makeScored({ id: "pC", sunScore: 80, distanceScore: 100, normalizedCurationScore: 100 });  // final=89
  const rSort = rankCuratedCandidates([primaryB, primaryA, primaryC]);
  check(
    "primary sorted by finalScore descending",
    rSort.primary.map((p) => p.id).join(",") === "pA,pC,pB"
  );

  // Tie-break: same finalScore -> higher sunScore first.
  const tie1 = makeScored({ id: "tie1", sunScore: 100, distanceScore: 0, normalizedCurationScore: 0 });     // final=55
  const tie2 = makeScored({ id: "tie2", sunScore: 50, distanceScore: 100, normalizedCurationScore: 50 });   // final=55 (27.5+30+7.5=65? re-verify)
  // Actually: 50*.55 + 100*.30 + 50*.15 = 27.5 + 30 + 7.5 = 65. Not 55. Let me pick real ties.
  // I want ties on finalScore then sunScore is the tie-break. Choose sunScore diff, other components compensate.
  //   finalScore = sunScore*.55 + distanceScore*.30 + curationScore*.15
  //   For a tie between (sun=100, dist=X, cur=Y) and (sun=50, dist=X', cur=Y'):
  //   100*.55 + X*.3 + Y*.15 == 50*.55 + X'*.3 + Y'*.15
  //   55 + .3X + .15Y == 27.5 + .3X' + .15Y'
  //   .3X' + .15Y' - .3X - .15Y = 27.5
  // Pick X=0, Y=0 -> 55 + 0 + 0 = 55
  // Pick X'=X''=?, Y'=? such that 27.5 + .3X' + .15Y' = 55 => .3X' + .15Y' = 27.5 -> X'=Y'=? Try Y'=100, X'=(27.5-15)/.3=41.67 (not integer)
  // Use X'=50, Y'=(27.5-15)/.15=83.33 (bad). Use X'=91.667, Y'=0.
  // Rather than exact ties, use identical finalScore inputs with different sunScores by construction — but distances must offset.
  // Easier: pick equal sunScores + curationScores, unequal distances; primary should be sorted by finalScore then sunScore ties won't fire.
  // Best: use identical component scores except differing sunScore + offsetting distanceScore to preserve finalScore.
  //   finalScore = 55*sun + 30*dist + 15*cur (all /100 already implicit; whatever)
  //   want both to give same finalScore: pick (sun=80, dist=100, cur=100) -> 80*.55 + 30 + 15 = 89 ; (sun=70, dist=100+X, cur=100) -> 38.5 + .3(100+X) + 15 = 89 -> .3X = 5.5 -> X=18.33 (non-integer).
  //   Round-to-int can absorb small fractional differences. Try: (sun=80, dist=100, cur=100) -> 44+30+15 = 89 ; (sun=60, dist=100, cur=100) -> 33+30+15 = 78 (different). Try  (sun=60, dist=137, cur=100) -> ... but dist score is 0..100.
  // Use non-integer intermediate: (sun=80, dist=100, cur=100) -> 89; (sun=100, dist=63, cur=100) -> 55 + 18.9 + 15 = 88.9 -> rounded 89.
  const eqA = makeScored({ id: "eqA", sunScore: 80, distanceScore: 100, normalizedCurationScore: 100 }); // 44+30+15=89
  const eqB = makeScored({ id: "eqB", sunScore: 100, distanceScore: 63, normalizedCurationScore: 100 }); // 55+18.9+15=88.9 -> rounded 89
  const rTieSun = rankCuratedCandidates([eqA, eqB]);
  check(
    `tie-break: same finalScore ⇒ higher sunScore first (eqB.sun=100 wins over eqA.sun=80) [scores: ${rTieSun.primary[0].id}=${rTieSun.primary[0].finalScore}, ${rTieSun.primary[1].id}=${rTieSun.primary[1].finalScore}]`,
    rTieSun.primary[0]?.id === "eqB" && rTieSun.primary[1]?.id === "eqA"
  );

  // Tie-break 2: same finalScore + sunScore -> lower distanceKm first.
  const eqC = makeScored({ id: "eqC", sunScore: 80, distanceScore: 100, normalizedCurationScore: 100, distanceKm: 3 });
  const eqD = makeScored({ id: "eqD", sunScore: 80, distanceScore: 100, normalizedCurationScore: 100, distanceKm: 1 });
  const rTieDist = rankCuratedCandidates([eqC, eqD]);
  check(
    "tie-break: same finalScore+sunScore ⇒ lower distanceKm first",
    rTieDist.primary[0].id === "eqD" && rTieDist.primary[1].id === "eqC"
  );

  // Tie-break 3: same finalScore+sunScore+distanceKm -> higher normalizedCurationScore first.
  const eqE = makeScored({ id: "eqE", sunScore: 80, distanceScore: 100, normalizedCurationScore: 33 });
  const eqF = makeScored({ id: "eqF", sunScore: 80, distanceScore: 100, normalizedCurationScore: 100 });
  // Different curation gives different finalScore though... adjust so finalScore ties:
  //   eqE: 44 + 30 + 4.95 = 78.95 -> 79 ; eqF: 44 + 30 + 15 = 89 (different)
  // Force same finalScore via offsetting distance: eqE 44 + 30 + 4.95 = 78.95; eqF 44 + (?)*.30 + 15 = 78.95 -> distance = (78.95-59)/.30 = 66.5
  const eqG = makeScored({ id: "eqG", sunScore: 80, distanceScore: 100, normalizedCurationScore: 33, distanceKm: 1 });
  const eqH = makeScored({ id: "eqH", sunScore: 80, distanceScore: 66.5, normalizedCurationScore: 100, distanceKm: 1 });
  // Verify finalScore ties (rounded)
  const rTieCur = rankCuratedCandidates([eqG, eqH]);
  const sameFinal = rTieCur.primary[0].finalScore === rTieCur.primary[1].finalScore;
  check(
    `tie-break 3 setup: same finalScore between eqG(${rTieCur.primary.find(p=>p.id==='eqG')?.finalScore}) and eqH(${rTieCur.primary.find(p=>p.id==='eqH')?.finalScore})`,
    sameFinal
  );
  check(
    "tie-break: same finalScore+sunScore+distanceKm ⇒ higher normalizedCurationScore first",
    rTieCur.primary[0].id === "eqH" && rTieCur.primary[1].id === "eqG"
  );

  // Tie-break 4: identical scores ⇒ id ascending.
  const eqI = makeScored({ id: "zzz", sunScore: 80, distanceScore: 100, normalizedCurationScore: 100, distanceKm: 1 });
  const eqJ = makeScored({ id: "aaa", sunScore: 80, distanceScore: 100, normalizedCurationScore: 100, distanceKm: 1 });
  const rTieId = rankCuratedCandidates([eqI, eqJ]);
  check(
    "tie-break: identical scores ⇒ id ascending",
    rTieId.primary[0].id === "aaa" && rTieId.primary[1].id === "zzz"
  );

  // Priority does NOT affect ranking (equal scores + different priority ⇒ id decides, not priority).
  const prioHi = makeScored({ id: "zebra", priority: "high", sunScore: 80, distanceScore: 100, normalizedCurationScore: 100, distanceKm: 1 });
  const prioLo = makeScored({ id: "apple", priority: "review", sunScore: 80, distanceScore: 100, normalizedCurationScore: 100, distanceKm: 1 });
  const rPrio = rankCuratedCandidates([prioHi, prioLo]);
  check(
    "priority is NOT used in ranking (id decides when scores tie)",
    rPrio.primary[0].id === "apple" && rPrio.primary[1].id === "zebra"
  );

  // bestFor/vibe/bestTime/category do NOT affect ranking.
  const differentTags = makeScored({
    id: "cat-a",
    category: "cafe",
    categories: ["cafe"],
    bestFor: ["coffee"],
    vibe: ["cozy"],
    bestTime: ["morning"],
    sunScore: 80, distanceScore: 100, normalizedCurationScore: 100, distanceKm: 1,
  });
  const commonTags = makeScored({
    id: "cat-b",
    category: "park",
    categories: ["park"],
    bestFor: ["walking"],
    vibe: ["relaxed"],
    bestTime: ["afternoon"],
    sunScore: 80, distanceScore: 100, normalizedCurationScore: 100, distanceKm: 1,
  });
  const rTags = rankCuratedCandidates([differentTags, commonTags]);
  check(
    "bestFor/vibe/bestTime/category do NOT influence ranking (id decides)",
    rTags.primary[0].id === "cat-a" && rTags.primary[1].id === "cat-b" &&
      rTags.primary[0].finalScore === rTags.primary[1].finalScore
  );

  // Top-N is NOT forced: 2 sunny + 8 non-sunny ⇒ primary=2, fallback=8, never mixed.
  const two = Array.from({ length: 2 }, (_, i) =>
    makeScored({ id: `s${i}`, sunScore: 80, distanceScore: 100, normalizedCurationScore: 100 })
  );
  const eight = Array.from({ length: 8 }, (_, i) =>
    makeScored({
      id: `f${i}`,
      sunScore: 40,
      distanceScore: 100,
      normalizedCurationScore: 100,
      sunnyEvaluation: { isSunny: false, reason: "cloudy", criteria: {} },
    })
  );
  const rTopN = rankCuratedCandidates([...two, ...eight]);
  check(
    "no Top-N padding: 2 sunny + 8 non-sunny stays primary=2, fallback=8",
    rTopN.primary.length === 2 &&
      rTopN.fallback.length === 8 &&
      rTopN.unavailable.length === 0 &&
      rTopN.primary.every((p) => p.sunnyEvaluation.isSunny === true) &&
      rTopN.fallback.every((p) => p.sunnyEvaluation.isSunny === false)
  );

  // Input candidate fields survive ranking unchanged.
  const inputCand = makeScored({ id: "keep", sunScore: 80, distanceScore: 100, normalizedCurationScore: 100 });
  const outputCand = rankCuratedCandidates([inputCand]).primary[0];
  const preservedKeys = [
    "id", "name", "suburb", "category", "categories", "latitude", "longitude",
    "distanceKm", "bestFor", "vibe", "bestTime", "shortDescription",
    "googleMapsUrl", "priority", "curationScore",
    "weather", "weatherStatus", "weatherLookupLat", "weatherLookupLng",
    "sunnyEvaluation", "sunScore", "distanceScore", "normalizedCurationScore",
    "scoringStatus",
  ];
  const allPreserved = preservedKeys.every(
    (k) => JSON.stringify(outputCand[k]) === JSON.stringify(inputCand[k])
  );
  check("input candidate fields survive ranking unchanged", allPreserved);

  // Empty input handled.
  const empty = rankCuratedCandidates([]);
  check(
    "empty input -> all arrays empty",
    empty.primary.length === 0 && empty.fallback.length === 0 && empty.unavailable.length === 0
  );

  // Unavailable list sorted by distanceKm asc, id asc.
  const uA = makeScored({ id: "uz", distanceKm: 5, weatherStatus: "unavailable", weather: null, sunnyEvaluation: { isSunny: null, reason: "no_weather", criteria: {} }, sunScore: undefined });
  const uB = makeScored({ id: "ua", distanceKm: 3, weatherStatus: "unavailable", weather: null, sunnyEvaluation: { isSunny: null, reason: "no_weather", criteria: {} }, sunScore: undefined });
  const uC = makeScored({ id: "ub", distanceKm: 3, weatherStatus: "unavailable", weather: null, sunnyEvaluation: { isSunny: null, reason: "no_weather", criteria: {} }, sunScore: undefined });
  const rUnavail = rankCuratedCandidates([uA, uB, uC]);
  check(
    "unavailable sorted by distanceKm asc then id asc",
    rUnavail.unavailable.map((u) => u.id).join(",") === "ua,ub,uz"
  );

  // 0..100 finalScore range for a batch.
  const inRange = rTopN.primary.concat(rTopN.fallback).every(
    (c) => typeof c.finalScore === "number" && c.finalScore >= 0 && c.finalScore <= 100
  );
  check("all finalScore values stay within 0..100", inRange);
}

// -----------------------------------------------------------------------------
// (B) End-to-end pipeline with real modules + stub provider
// -----------------------------------------------------------------------------

async function runEndToEnd() {
  console.log("\n(B) End-to-end pipeline (real modules, stub provider):");

  const userLat = -36.8485;
  const userLng = 174.7633;
  const selectedRadiusKm = 20;

  const candidates = getCuratedCandidates(userLat, userLng, {
    radiusKm: selectedRadiusKm,
    category: "any",
  });
  check(
    "Phase 1 returned real curated candidates",
    Array.isArray(candidates) && candidates.length >= 5,
    `count=${candidates.length}`
  );

  // Deterministic weather assignment by candidate index:
  //   index % 5 === 0 -> null (unavailable)
  //   index % 3 === 0 -> non-sunny (cloudy)
  //   otherwise         -> sunny (clear)
  const stubProvider = {
    name: "stub",
    async fetchWeather(lat, lng) {
      const idx = candidates.findIndex(
        (c) => c.latitude === lat && c.longitude === lng
      );
      if (idx === -1) return null;
      if (idx % 5 === 0) return null;
      if (idx % 3 === 0) {
        return {
          provider: "stub",
          observedAt: "2026-08-20T00:00:00.000Z",
          temperatureC: 14,
          cloudPct: 85,
          condition: "cloudy",
        };
      }
      return {
        provider: "stub",
        observedAt: "2026-08-20T00:00:00.000Z",
        temperatureC: 21,
        cloudPct: 10,
        condition: "clear",
      };
    },
  };

  const enriched = await enrichCandidatesWithWeather(candidates, {
    provider: stubProvider,
    useCache: false,
  });
  check(
    "Phase 2 enriched every candidate",
    enriched.length === candidates.length
  );

  const scored = scoreCuratedCandidates(enriched, { selectedRadiusKm });
  const ranked = rankCuratedCandidates(scored);

  const partitionSum =
    ranked.primary.length + ranked.fallback.length + ranked.unavailable.length;
  check(
    "primary + fallback + unavailable = total scored",
    partitionSum === scored.length,
    `${ranked.primary.length}+${ranked.fallback.length}+${ranked.unavailable.length}=${partitionSum} vs total=${scored.length}`
  );

  // Every scored id appears in exactly one tier.
  const seen = new Map();
  for (const [tier, arr] of Object.entries(ranked)) {
    for (const c of arr) {
      seen.set(c.id, (seen.get(c.id) ?? 0) + 1);
      if (c.recommendationTier !== tier) {
        console.log(`    -> tier field mismatch on ${c.id}: field=${c.recommendationTier}, bucket=${tier}`);
      }
    }
  }
  const noDupes = [...seen.values()].every((n) => n === 1);
  check("each candidate assigned to exactly one tier", noDupes);

  // Tier semantics match the underlying scored data.
  const tierSemanticsOk = ranked.primary.every(
    (c) => c.weatherStatus === "available" && c.sunnyEvaluation.isSunny === true && typeof c.sunScore === "number"
  ) &&
    ranked.fallback.every(
      (c) => c.weatherStatus === "available" && c.sunnyEvaluation.isSunny === false && typeof c.sunScore === "number"
    ) &&
    ranked.unavailable.every(
      (c) => c.weatherStatus === "unavailable" || c.sunnyEvaluation.isSunny === null || typeof c.sunScore !== "number"
    );
  check("tier assignments follow the documented rules", tierSemanticsOk);

  // Primary + fallback finalScore desc.
  const primaryDesc = ranked.primary.every(
    (c, i, arr) => i === 0 || (arr[i - 1].finalScore ?? -Infinity) >= (c.finalScore ?? -Infinity)
  );
  const fallbackDesc = ranked.fallback.every(
    (c, i, arr) => i === 0 || (arr[i - 1].finalScore ?? -Infinity) >= (c.finalScore ?? -Infinity)
  );
  check("primary sorted by finalScore desc", primaryDesc);
  check("fallback sorted by finalScore desc", fallbackDesc);

  // No unavailable candidate has a finalScore.
  const unavailNoScore = ranked.unavailable.every((c) => !("finalScore" in c) || c.finalScore === undefined);
  check("no unavailable candidate has a finalScore", unavailNoScore);

  // Verify at least one primary matches (id, sunScore, dist, cur) → finalScore invariant using computeFinalScore.
  if (ranked.primary.length > 0) {
    const p = ranked.primary[0];
    const expected = computeFinalScore({
      sunScore: p.sunScore,
      distanceScore: p.distanceScore,
      normalizedCurationScore: p.normalizedCurationScore,
    });
    check(
      `primary[0] finalScore matches computeFinalScore(components)  [${p.id}]`,
      p.finalScore === expected,
      `finalScore=${p.finalScore}, expected=${expected}`
    );
  }

  console.log(
    `\n  Tier counts: primary=${ranked.primary.length}, fallback=${ranked.fallback.length}, unavailable=${ranked.unavailable.length}`
  );
  console.log("  Top-3 primary preview:");
  for (const p of ranked.primary.slice(0, 3)) {
    console.log(
      `    - ${p.id.padEnd(45)}  final=${p.finalScore}  sun=${p.sunScore}  dist=${p.distanceScore}  cur=${p.normalizedCurationScore}  d=${p.distanceKm.toFixed(2)}km`
    );
  }
  if (ranked.fallback.length > 0) {
    console.log("  Top fallback preview:");
    for (const f of ranked.fallback.slice(0, 3)) {
      console.log(
        `    - ${f.id.padEnd(45)}  final=${f.finalScore}  sun=${f.sunScore}  reason=${f.sunnyEvaluation.reason}`
      );
    }
  }
  if (ranked.unavailable.length > 0) {
    console.log("  Unavailable preview:");
    for (const u of ranked.unavailable.slice(0, 3)) {
      console.log(
        `    - ${u.id.padEnd(45)}  d=${u.distanceKm.toFixed(2)}km  reason=${u.weatherReason ?? "n/a"}`
      );
    }
  }
}

// -----------------------------------------------------------------------------
// Main
// -----------------------------------------------------------------------------

runUnitChecks();
await runEndToEnd();

const failures = results.filter((r) => !r.ok);
console.log(
  `\nSummary: ${results.length - failures.length}/${results.length} checks passed`
);
if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
