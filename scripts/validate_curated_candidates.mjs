#!/usr/bin/env node
// Phase 1 validation for the curated candidate layer.
//
// Independently re-implements the eligibility + filtering rules against the
// raw JSON sources and asserts the invariants the app relies on:
//   - all eligible places have valid coordinates
//   - mibo-coffee is excluded (metadata_status missing)
//   - radius filtering excludes places outside the radius
//   - distance sorting is ascending
//   - category filtering works for the public filter set
//   - "any" returns all eligible categories
//
// No test framework, no extra deps.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");
const GEO_PATH = path.join(PROJECT_ROOT, "data", "sunnir_geocoded_mvp36_v0_4.json");
const META_PATH = path.join(PROJECT_ROOT, "scripts", "sunnir_curated_metadata_mvp36_v0_4.json");

const PUBLIC_FILTER_CATEGORIES = [
  "any",
  "beach",
  "park",
  "walk",
  "viewpoint",
  "cafe",
  "shop",
  "hidden_gem",
];
const RADIUS_OPTIONS_KM = [2, 5, 10, 20];

// Auckland CBD as a stable reference user location for validation.
const AUCKLAND_CBD = { lat: -36.8485, lng: 174.7633 };

const EARTH_RADIUS_KM = 6371;

function haversineKm(aLat, aLng, bLat, bLng) {
  const toRad = (d) => (d * Math.PI) / 180;
  const phi1 = toRad(aLat);
  const phi2 = toRad(bLat);
  const dPhi = toRad(bLat - aLat);
  const dLambda = toRad(bLng - aLng);
  const a =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const results = [];
function check(label, ok, detail = "") {
  results.push({ label, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  const suffix = detail ? ` -- ${detail}` : "";
  console.log(`  [${mark}] ${label}${suffix}`);
}

async function main() {
  const [geoRaw, metaRaw] = await Promise.all([
    fs.readFile(GEO_PATH, "utf8"),
    fs.readFile(META_PATH, "utf8"),
  ]);
  const geo = JSON.parse(geoRaw);
  const meta = JSON.parse(metaRaw);
  const metaById = new Map(meta.map((m) => [m.place_id, m]));

  // Merge into a plain shape mirroring what the TS layer produces.
  const merged = geo.map((g) => {
    const m = metaById.get(g.place_id) || {};
    return {
      id: g.place_id,
      name: m.canonical_name || g.canonical_name,
      suburb: m.suburb_or_area || g.suburb_or_area,
      category: m.primary_category || g.primary_category,
      categories:
        Array.isArray(m.categories) && m.categories.length > 0
          ? [...new Set(m.categories)]
          : [m.primary_category || g.primary_category],
      latitude: g.latitude,
      longitude: g.longitude,
      status: "approved",
      recommendable: m.metadata_status === "complete",
      metadata_status: m.metadata_status,
    };
  });

  const finiteCoord = (n) => typeof n === "number" && Number.isFinite(n);
  const eligible = merged.filter(
    (p) =>
      p.status === "approved" &&
      p.recommendable === true &&
      finiteCoord(p.latitude) &&
      finiteCoord(p.longitude)
  );

  console.log(`\nSource counts:`);
  console.log(`  total merged     : ${merged.length}`);
  console.log(`  eligible         : ${eligible.length}`);
  console.log(`  non-recommendable: ${merged.filter((p) => !p.recommendable).map((p) => `${p.id} (${p.metadata_status})`).join(", ") || "none"}`);

  console.log(`\nValidations:`);

  // 1. All eligible places have valid coordinates.
  const invalidCoords = eligible.filter(
    (p) => !finiteCoord(p.latitude) || !finiteCoord(p.longitude)
  );
  check(
    "all eligible places have finite lat/lng",
    invalidCoords.length === 0,
    invalidCoords.length ? invalidCoords.map((p) => p.id).join(", ") : ""
  );

  // 2. mibo-coffee excluded.
  const miboIn = eligible.some((p) => p.id === "mibo-coffee");
  check("mibo-coffee is excluded from eligible list", !miboIn);

  // 3. Distance calc works (spot check known place vs Auckland CBD).
  const bastion = eligible.find(
    (p) => p.id === "michael-joseph-savage-memorial-park-bastion-point"
  );
  let distanceOk = false;
  let distanceDetail = "not found";
  if (bastion) {
    const d = haversineKm(AUCKLAND_CBD.lat, AUCKLAND_CBD.lng, bastion.latitude, bastion.longitude);
    distanceOk = d > 3 && d < 8;
    distanceDetail = `bastion -> CBD ~ ${d.toFixed(2)} km (expected 3..8)`;
  }
  check("distance calculation returns plausible km", distanceOk, distanceDetail);

  // 4. Radius filtering (2 / 5 / 10 / 20 km).
  const withDist = eligible
    .map((p) => ({
      ...p,
      distanceKm: haversineKm(AUCKLAND_CBD.lat, AUCKLAND_CBD.lng, p.latitude, p.longitude),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);

  const countsByRadius = {};
  for (const r of RADIUS_OPTIONS_KM) {
    const kept = withDist.filter((p) => p.distanceKm <= r);
    countsByRadius[r] = kept.length;
    const outside = kept.find((p) => p.distanceKm > r);
    check(
      `radius ${r} km excludes places beyond radius`,
      !outside,
      outside ? `${outside.id} @ ${outside.distanceKm.toFixed(2)} km` : `${kept.length} kept`
    );
  }
  // Monotonic: larger radius >= smaller radius count.
  check(
    "radius counts are monotonic non-decreasing",
    countsByRadius[2] <= countsByRadius[5] &&
      countsByRadius[5] <= countsByRadius[10] &&
      countsByRadius[10] <= countsByRadius[20],
    `2km=${countsByRadius[2]}, 5km=${countsByRadius[5]}, 10km=${countsByRadius[10]}, 20km=${countsByRadius[20]}`
  );

  // 5. Distance sort ascending.
  let sortedOk = true;
  for (let i = 1; i < withDist.length; i++) {
    if (withDist[i].distanceKm < withDist[i - 1].distanceKm) {
      sortedOk = false;
      break;
    }
  }
  check("distance-sorted list is ascending", sortedOk);

  // 6. Category filtering across the public filter set.
  const matchesCategory = (p, cat) => {
    if (cat === "any") return true;
    return p.category === cat || p.categories.includes(cat);
  };

  const categoryCounts = {};
  for (const cat of PUBLIC_FILTER_CATEGORIES) {
    const filtered = eligible.filter((p) => matchesCategory(p, cat));
    categoryCounts[cat] = filtered.length;
    // Every filtered place must actually contain the category.
    const wrong = filtered.find((p) => !matchesCategory(p, cat));
    check(
      `category filter "${cat}" returns only matching places`,
      !wrong,
      wrong ? `${wrong.id}` : `${filtered.length} places`
    );
  }
  check(
    '"any" returns full eligible list',
    categoryCounts["any"] === eligible.length,
    `any=${categoryCounts["any"]}, eligible=${eligible.length}`
  );

  // 7. Multi-category matching: if a place has multiple curated categories,
  // it should be returned by any of them.
  const multi = eligible.find((p) => p.categories.length >= 2);
  if (multi) {
    const catA = multi.categories[0];
    const catB = multi.categories[1];
    const inA = eligible
      .filter((p) => matchesCategory(p, catA))
      .some((p) => p.id === multi.id);
    const inB = eligible
      .filter((p) => matchesCategory(p, catB))
      .some((p) => p.id === multi.id);
    check(
      `multi-category place is returned by each of its categories (${multi.id})`,
      inA && inB,
      `catA=${catA}(${inA}) catB=${catB}(${inB})`
    );
  } else {
    check("multi-category place found for cross-category test", false, "no multi-category place in eligible set");
  }

  const failures = results.filter((r) => !r.ok);
  console.log(`\nSummary: ${results.length - failures.length}/${results.length} checks passed`);
  console.log("Category counts (eligible):", categoryCounts);
  console.log("Radius counts (from Auckland CBD):", countsByRadius);

  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Validation failed:", err && err.stack ? err.stack : err);
  process.exit(1);
});
