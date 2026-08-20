#!/usr/bin/env node
// Ad-hoc validation that Fern Coffee is fully gone from the active dataset
// and the recommendation pipeline, and that mibo-coffee remains the only
// non-recommendable place.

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

// Also load .env.local for provider config (not strictly required — we use stubs below).
const envRaw = await fs.readFile(path.join(PROJECT_ROOT, ".env.local"), "utf8").catch(() => "");
for (const line of envRaw.split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith("#")) continue;
  const eq = t.indexOf("=");
  if (eq === -1) continue;
  const k = t.slice(0, eq).trim();
  let v = t.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  if (!(k in process.env)) process.env[k] = v;
}

const { aucklandPlaces } = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "data/aucklandPlaces.v0_4.ts")).href
);
const { getAllPlaces, getRecommendablePlaces } = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/places.ts")).href
);
const {
  getEligiblePlaces,
  getCuratedCandidates,
  RADIUS_OPTIONS_KM,
  PUBLIC_FILTER_CATEGORIES,
} = await import(pathToFileURL(path.join(PROJECT_ROOT, "lib/curatedCandidates.ts")).href);
const { getCuratedRecommendations } = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/recommend/getCuratedRecommendations.ts")).href
);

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

const results = [];
function check(label, ok, detail = "") {
  results.push({ label, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  const suffix = detail ? ` -- ${detail}` : "";
  console.log(`  [${mark}] ${label}${suffix}`);
}

console.log("\n(A) Dataset counts:");

check(
  "aucklandPlaces.length === 35",
  aucklandPlaces.length === 35,
  `got ${aucklandPlaces.length}`
);
check(
  "getAllPlaces().length === 35",
  getAllPlaces().length === 35
);

const recommendable = aucklandPlaces.filter((p) => p.recommendable);
const nonRecommendable = aucklandPlaces.filter((p) => !p.recommendable);
check(
  "recommendable count === 34",
  recommendable.length === 34,
  `got ${recommendable.length}`
);
check(
  "non-recommendable count === 1",
  nonRecommendable.length === 1,
  nonRecommendable.map((p) => p.id).join(",")
);
check(
  "mibo-coffee is still present and non-recommendable",
  nonRecommendable.length === 1 && nonRecommendable[0].id === "mibo-coffee"
);
check(
  "getRecommendablePlaces().length === 34",
  getRecommendablePlaces().length === 34
);
check(
  "getEligiblePlaces().length === 34",
  getEligiblePlaces().length === 34
);

console.log("\n(B) fern-coffee absent everywhere:");

check(
  "no place has id === 'fern-coffee' in aucklandPlaces",
  !aucklandPlaces.some((p) => p.id === "fern-coffee")
);
check(
  "no place has name === 'Fern Coffee' in aucklandPlaces",
  !aucklandPlaces.some((p) => p.name === "Fern Coffee")
);
check(
  "getRecommendablePlaces() has no fern-coffee",
  !getRecommendablePlaces().some((p) => p.id === "fern-coffee")
);
check(
  "getEligiblePlaces() has no fern-coffee",
  !getEligiblePlaces().some((p) => p.id === "fern-coffee")
);

// Sweep every (radius, category) combo — 32 combos — from CBD to confirm none
// can surface fern-coffee.
const CBD = { lat: -36.8485, lng: 174.7633 };
let candidateFound = 0;
let combosWithFern = [];
for (const r of RADIUS_OPTIONS_KM) {
  for (const c of PUBLIC_FILTER_CATEGORIES) {
    const cands = getCuratedCandidates(CBD.lat, CBD.lng, { radiusKm: r, category: c });
    candidateFound += cands.length;
    if (cands.some((p) => p.id === "fern-coffee")) {
      combosWithFern.push(`${r}km/${c}`);
    }
  }
}
check(
  "sweep of all (radius, category) combos from Auckland CBD returns no fern-coffee",
  combosWithFern.length === 0,
  combosWithFern.length ? `found in: ${combosWithFern.join(", ")}` : `total-cand-visits=${candidateFound}`
);

console.log("\n(C) Full pipeline never surfaces fern-coffee (stubbed weather):");

const provider = stubProviderAllSunny();
const rec = await getCuratedRecommendations(
  { lat: CBD.lat, lng: CBD.lng, radiusKm: 20, category: "any" },
  { provider, enrich: { useCache: false } }
);
const allDelivered = [
  ...rec.ranking.primary,
  ...rec.ranking.fallback,
  ...rec.ranking.unavailable,
];
check(
  "orchestrated result at 20km/any never contains fern-coffee (primary/fallback/unavailable)",
  !allDelivered.some((p) => p.id === "fern-coffee"),
  `state=${rec.state}, delivered=${allDelivered.length}, ids sample: ${allDelivered.slice(0, 3).map(p => p.id).join(", ")}...`
);

const failures = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failures.length}/${results.length} checks passed`);
if (failures.length > 0) process.exit(1);
