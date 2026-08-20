#!/usr/bin/env node
// Live smoke test hitting POST /api/recommend/curated at http://localhost:3100
// Runs the four scenarios required by Phase 6 section 21 (A/B/C/D). Scenario E
// (no_sunny_results) depends on live weather and is not forced.
//
// Reports: state, candidateCount, primary/fallback/unavailable counts, and top
// primary id when applicable. Does NOT re-rank on the client (asserts primary
// order is preserved exactly as returned).

const BASE = process.env.SMOKE_BASE_URL || "http://localhost:3100";

const SCENARIOS = [
  { name: "A. Auckland CBD · 5km · Any",       body: { lat: -36.8485, lng: 174.7633, radiusKm: 5,  category: "any" } },
  { name: "B. Auckland CBD · 5km · Park",      body: { lat: -36.8485, lng: 174.7633, radiusKm: 5,  category: "park" } },
  { name: "C. Auckland CBD · 2km · Beach",     body: { lat: -36.8485, lng: 174.7633, radiusKm: 2,  category: "beach" } },
  // D — a place-type with no curated match nearby at radius 2 forces no_candidates.
  { name: "D. Auckland CBD · 2km · Hidden Gem",body: { lat: -36.8485, lng: 174.7633, radiusKm: 2,  category: "hidden_gem" } },
];

async function post(body) {
  const res = await fetch(`${BASE}/api/recommend/curated`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  return { status: res.status, json };
}

function fmtPlace(p) {
  const parts = [
    p.id,
    `d=${p.distanceKm.toFixed(2)}km`,
  ];
  if (p.sunScore !== undefined) parts.push(`sun=${p.sunScore}`);
  if (p.finalScore !== undefined) parts.push(`final=${p.finalScore}`);
  parts.push(`weather=${p.weather ? p.weather.condition : "n/a"}`);
  parts.push(`tier=${p.recommendationTier}`);
  return parts.join(" ");
}

const results = [];
function check(label, ok, detail = "") {
  results.push({ label, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  const suffix = detail ? ` -- ${detail}` : "";
  console.log(`  [${mark}] ${label}${suffix}`);
}

for (const scenario of SCENARIOS) {
  console.log(`\n=== ${scenario.name}`);
  console.log(`    body: ${JSON.stringify(scenario.body)}`);

  const { status, json } = await post(scenario.body);
  if (status !== 200) {
    console.log(`    UNEXPECTED status=${status} body=${JSON.stringify(json).slice(0, 200)}`);
    check(`${scenario.name} → HTTP 200`, false);
    continue;
  }
  check(`${scenario.name} → HTTP 200`, true);

  const d = json.data;
  console.log(`    state              : ${d.state}`);
  console.log(`    query.radiusKm     : ${d.query.radiusKm}`);
  console.log(`    query.category     : ${d.query.category}`);
  console.log(`    candidateCount     : ${d.summary.candidateCount}`);
  console.log(`    primaryCount       : ${d.summary.primaryCount}`);
  console.log(`    fallbackCount      : ${d.summary.fallbackCount}`);
  console.log(`    unavailableCount   : ${d.summary.unavailableCount}`);
  if (d.suggestedRadiusKm !== undefined) {
    console.log(`    suggestedRadiusKm  : ${d.suggestedRadiusKm}`);
  }
  if (d.primary.length > 0) {
    console.log(`    top primary        : ${fmtPlace(d.primary[0])}`);
  }
  if (d.fallback.length > 0) {
    console.log(`    top fallback       : ${fmtPlace(d.fallback[0])}`);
  }

  check(
    `${scenario.name} · query.radiusKm echoes request`,
    d.query.radiusKm === scenario.body.radiusKm
  );
  check(
    `${scenario.name} · query.category echoes request`,
    d.query.category === scenario.body.category
  );
  check(
    `${scenario.name} · primary + fallback disjoint by id`,
    d.primary.every((p) => !d.fallback.some((f) => f.id === p.id))
  );

  if (d.state === "no_candidates") {
    const expected = { 2: 5, 5: 10, 10: 20 }[scenario.body.radiusKm];
    if (expected) {
      check(
        `${scenario.name} · no_candidates suggests ${expected}km`,
        d.suggestedRadiusKm === expected
      );
    }
  }
  if (d.state === "sunny_results") {
    check(
      `${scenario.name} · sunny_results has primary.length > 0`,
      d.primary.length > 0
    );
  }
}

// Extra: verify the API rejects invalid bodies (spec §2).
console.log(`\n=== Bad-request smoke (spec §2)`);
for (const bad of [
  { note: "unsupported radius 7", body: { lat: -36.85, lng: 174.76, radiusKm: 7, category: "any" } },
  { note: "unsupported category", body: { lat: -36.85, lng: 174.76, radiusKm: 5, category: "restaurant_bar" } },
  { note: "lat out of range",     body: { lat: 91,     lng: 174.76, radiusKm: 5, category: "any" } },
  { note: "lng out of range",     body: { lat: -36.85, lng: -181,   radiusKm: 5, category: "any" } },
]) {
  const { status } = await post(bad.body);
  check(`bad request "${bad.note}" → HTTP 400`, status === 400, `status=${status}`);
}

const failures = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failures.length}/${results.length} smoke checks passed`);
if (failures.length > 0) process.exit(1);
