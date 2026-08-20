#!/usr/bin/env node
// Merge geocoded results with curated metadata into a typed TS module.
// Inputs:
//   data/sunnir_geocoded_mvp36_v0_4.json                 (Google-derived + basic curated fields)
//   scripts/sunnir_curated_metadata_mvp36_v0_4.json      (best_for, vibe, best_time, description, tips, etc.)
// Output:
//   data/aucklandPlaces.v0_4.ts

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");
const GEO_PATH = path.join(PROJECT_ROOT, "data", "sunnir_geocoded_mvp36_v0_4.json");
const META_PATH = path.join(PROJECT_ROOT, "scripts", "sunnir_curated_metadata_mvp36_v0_4.json");
const OUT_PATH = path.join(PROJECT_ROOT, "data", "aucklandPlaces.v0_4.ts");

const KNOWN_CATEGORIES = [
  "beach",
  "cafe",
  "gallery",
  "hidden_gem",
  "library",
  "park",
  "restaurant_bar",
  "shop",
  "viewpoint",
  "walk",
];

const KNOWN_PRIORITIES = ["high", "medium", "low", "review"];

function nonEmptyString(v) {
  return typeof v === "string" && v.trim().length > 0;
}

function nonEmptyArray(v) {
  return Array.isArray(v) && v.length > 0;
}

function assertString(v, label) {
  if (!nonEmptyString(v)) throw new Error(`Expected non-empty string for ${label}, got ${JSON.stringify(v)}`);
}

function assertNumber(v, label) {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`Expected finite number for ${label}, got ${JSON.stringify(v)}`);
}

function assertCategory(v, label) {
  if (!KNOWN_CATEGORIES.includes(v)) throw new Error(`Unknown category '${v}' at ${label}`);
}

function assertPriority(v, label) {
  if (!KNOWN_PRIORITIES.includes(v)) throw new Error(`Unknown priority '${v}' at ${label}`);
}

function tsStringLiteral(s) {
  return JSON.stringify(s);
}

function renderStringArray(arr) {
  return `[${arr.map((x) => tsStringLiteral(x)).join(", ")}]`;
}

function renderPlace(p) {
  const lines = [];
  lines.push("  {");
  lines.push(`    id: ${tsStringLiteral(p.id)},`);
  lines.push(`    name: ${tsStringLiteral(p.name)},`);
  lines.push(`    suburb: ${tsStringLiteral(p.suburb)},`);
  lines.push(`    category: ${tsStringLiteral(p.category)},`);
  lines.push(`    categories: ${renderStringArray(p.categories)},`);
  lines.push(`    placeKind: "place",`);
  lines.push(`    latitude: ${p.latitude},`);
  lines.push(`    longitude: ${p.longitude},`);
  lines.push(`    googlePlaceId: ${tsStringLiteral(p.googlePlaceId)},`);
  lines.push(`    googleMapsUrl: ${tsStringLiteral(p.googleMapsUrl)},`);
  lines.push(`    formattedAddress: ${tsStringLiteral(p.formattedAddress)},`);
  if (nonEmptyString(p.googlePrimaryType)) {
    lines.push(`    googlePrimaryType: ${tsStringLiteral(p.googlePrimaryType)},`);
  }
  if (nonEmptyString(p.matchedDisplayName)) {
    lines.push(`    matchedDisplayName: ${tsStringLiteral(p.matchedDisplayName)},`);
  }
  lines.push(`    bestFor: ${renderStringArray(p.bestFor)},`);
  lines.push(`    vibe: ${renderStringArray(p.vibe)},`);
  lines.push(`    bestTime: ${renderStringArray(p.bestTime)},`);
  if (nonEmptyString(p.shortDescription)) {
    lines.push(`    shortDescription: ${tsStringLiteral(p.shortDescription)},`);
  }
  if (nonEmptyString(p.notes)) {
    lines.push(`    notes: ${tsStringLiteral(p.notes)},`);
  }
  if (nonEmptyArray(p.tips)) {
    lines.push(`    tips: ${renderStringArray(p.tips)},`);
  }
  if (nonEmptyArray(p.recommendationReasons)) {
    lines.push(`    recommendationReasons: ${renderStringArray(p.recommendationReasons)},`);
  }
  if (nonEmptyString(p.qualityTier)) {
    lines.push(`    qualityTier: ${tsStringLiteral(p.qualityTier)},`);
  }
  if (typeof p.curationScore === "number" && Number.isFinite(p.curationScore)) {
    lines.push(`    curationScore: ${p.curationScore},`);
  }
  lines.push(`    priority: ${tsStringLiteral(p.priority)},`);
  lines.push(`    status: "approved",`);
  lines.push(`    recommendable: ${p.recommendable ? "true" : "false"},`);
  if (nonEmptyString(p.recommendableReason)) {
    lines.push(`    recommendableReason: ${tsStringLiteral(p.recommendableReason)},`);
  }
  lines.push("  }");
  return lines.join("\n");
}

async function main() {
  const [geoRaw, metaRaw] = await Promise.all([
    fs.readFile(GEO_PATH, "utf8"),
    fs.readFile(META_PATH, "utf8"),
  ]);
  const geo = JSON.parse(geoRaw);
  const meta = JSON.parse(metaRaw);
  if (!Array.isArray(geo) || !Array.isArray(meta)) {
    throw new Error("Both source files must be JSON arrays.");
  }

  const metaById = new Map(meta.map((m) => [m.place_id, m]));

  const missing = geo
    .map((g) => g.place_id)
    .filter((id) => !metaById.has(id));
  if (missing.length > 0) {
    throw new Error(`Curated metadata missing for place_ids: ${missing.join(", ")}`);
  }

  const merged = geo.map((g) => {
    const m = metaById.get(g.place_id);
    const id = g.place_id;
    assertString(id, `${id}.id`);

    const name = m.canonical_name || g.canonical_name;
    assertString(name, `${id}.name`);

    const suburb = m.suburb_or_area || g.suburb_or_area;
    assertString(suburb, `${id}.suburb`);

    const category = m.primary_category || g.primary_category;
    assertCategory(category, `${id}.category`);

    let categories = Array.isArray(m.categories) && m.categories.length > 0 ? m.categories : [category];
    categories = [...new Set(categories)];
    categories.forEach((c) => assertCategory(c, `${id}.categories`));

    assertNumber(g.latitude, `${id}.latitude`);
    assertNumber(g.longitude, `${id}.longitude`);

    assertString(g.google_place_id, `${id}.googlePlaceId`);
    assertString(g.canonical_google_maps_url, `${id}.googleMapsUrl`);
    assertString(g.formatted_address, `${id}.formattedAddress`);

    const priority = g.priority;
    assertPriority(priority, `${id}.priority`);

    const metadataComplete = m.metadata_status === "complete";
    const recommendable = metadataComplete;
    const recommendableReason = metadataComplete
      ? undefined
      : `metadata_status:${m.metadata_status ?? "unknown"}`;

    return {
      id,
      name,
      suburb,
      category,
      categories,
      latitude: g.latitude,
      longitude: g.longitude,
      googlePlaceId: g.google_place_id,
      googleMapsUrl: g.canonical_google_maps_url,
      formattedAddress: g.formatted_address,
      googlePrimaryType: g.google_primary_type ?? undefined,
      matchedDisplayName: g.matched_display_name ?? undefined,
      bestFor: Array.isArray(m.best_for) ? m.best_for : [],
      vibe: Array.isArray(m.vibe) ? m.vibe : [],
      bestTime: Array.isArray(m.best_time) ? m.best_time : [],
      shortDescription: m.short_description ?? undefined,
      notes: g.notes ?? undefined,
      tips: Array.isArray(m.tips) && m.tips.length > 0 ? m.tips : undefined,
      recommendationReasons:
        Array.isArray(m.recommendation_reasons) && m.recommendation_reasons.length > 0
          ? m.recommendation_reasons
          : undefined,
      qualityTier: m.quality_tier ?? undefined,
      curationScore: typeof m.curation_score === "number" ? m.curation_score : undefined,
      priority,
      recommendable,
      recommendableReason,
    };
  });

  const ids = new Set();
  for (const p of merged) {
    if (ids.has(p.id)) throw new Error(`Duplicate id: ${p.id}`);
    ids.add(p.id);
  }

  const usedCategories = new Set();
  merged.forEach((p) => {
    usedCategories.add(p.category);
    p.categories.forEach((c) => usedCategories.add(c));
  });
  const usedPriorities = new Set(merged.map((p) => p.priority));

  const categoryUnion = [...usedCategories]
    .sort()
    .map((c) => `  | ${tsStringLiteral(c)}`)
    .join("\n");
  const priorityUnion = [...usedPriorities]
    .sort()
    .map((p) => `  | ${tsStringLiteral(p)}`)
    .join("\n");

  const header = `// AUTO-GENERATED FILE. Do not edit by hand.
// Regenerate with: node scripts/build_auckland_places_v0_4.mjs
// Sources:
//   data/sunnir_geocoded_mvp36_v0_4.json
//   scripts/sunnir_curated_metadata_mvp36_v0_4.json
//
// TODO (post-MVP dataset lifecycle):
//   Today, records are removed at the source-JSON level when a place is
//   permanently closed (see the fern-coffee removal). A future schema
//   iteration should introduce an explicit lifecycle field, e.g.
//     lifecycle: "active" | "temporarily_closed" | "permanently_closed"
//   with matching eligibility rules in lib/curatedCandidates.ts so
//   temporarily-closed places can be preserved for historical context
//   while being kept out of recommendations. Do not implement now.
`;

  const typeBlock = `
export type PlaceCategory =
${categoryUnion};

export type PlacePriority =
${priorityUnion};

export interface AucklandPlace {
  id: string;
  name: string;
  suburb: string;

  category: PlaceCategory;
  categories: PlaceCategory[];
  placeKind: "place";

  latitude: number;
  longitude: number;

  googlePlaceId: string;
  googleMapsUrl: string;
  formattedAddress: string;
  googlePrimaryType?: string;
  matchedDisplayName?: string;

  bestFor: string[];
  vibe: string[];
  bestTime: string[];

  shortDescription?: string;
  notes?: string;

  tips?: string[];
  recommendationReasons?: string[];

  qualityTier?: string;
  curationScore?: number;

  priority: PlacePriority;
  status: "approved";
  recommendable: boolean;
  /** When recommendable is false, a short code explaining why (e.g. "metadata_status:missing_from_source_workbook"). */
  recommendableReason?: string;
}
`;

  const arrayBlock =
    `export const aucklandPlaces: AucklandPlace[] = [\n` +
    merged.map(renderPlace).join(",\n") +
    `,\n];\n`;

  const body = `${header}${typeBlock}\n${arrayBlock}`;

  await fs.writeFile(OUT_PATH, body, "utf8");
  console.log(`Wrote ${path.relative(PROJECT_ROOT, OUT_PATH)}`);
  console.log(`  places       : ${merged.length}`);
  console.log(`  categories   : ${[...usedCategories].sort().join(", ")}`);
  console.log(`  priorities   : ${[...usedPriorities].sort().join(", ")}`);
  const withCoords = merged.filter((p) => typeof p.latitude === "number" && typeof p.longitude === "number").length;
  console.log(`  with coords  : ${withCoords}/${merged.length}`);
  const withDesc = merged.filter((p) => nonEmptyString(p.shortDescription)).length;
  const withBestFor = merged.filter((p) => p.bestFor.length > 0).length;
  const withVibe = merged.filter((p) => p.vibe.length > 0).length;
  const withBestTime = merged.filter((p) => p.bestTime.length > 0).length;
  console.log(`  shortDescription: ${withDesc}/${merged.length}`);
  console.log(`  bestFor set     : ${withBestFor}/${merged.length}`);
  console.log(`  vibe set        : ${withVibe}/${merged.length}`);
  console.log(`  bestTime set    : ${withBestTime}/${merged.length}`);
  const recommendable = merged.filter((p) => p.recommendable).length;
  const nonRec = merged.filter((p) => !p.recommendable);
  console.log(`  recommendable   : ${recommendable}/${merged.length}`);
  if (nonRec.length > 0) {
    console.log(`  non-recommendable: ${nonRec.map((p) => `${p.id} (${p.recommendableReason})`).join(", ")}`);
  }
}

main().catch((err) => {
  console.error("Build failed:", err && err.stack ? err.stack : err);
  process.exit(1);
});
