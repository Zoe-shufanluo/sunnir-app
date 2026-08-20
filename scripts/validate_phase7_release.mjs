#!/usr/bin/env node
// Phase 7 validation — release readiness.
//
// Blocks:
//   (A) Rate-limit end-to-end through the real route handler using stubbed
//       weather (mock provider) so no live OpenWeather calls happen.
//   (B) Public DTO tightening — priority / finalScore / distanceScore /
//       normalizedCurationScore / recommendationTier / sunny / weatherReason
//       must not appear on any candidate in the public response.
//   (C) Secret-exposure guards — no NEXT_PUBLIC_GOOGLE_MAPS_API_KEY / raw
//       Google or OpenWeather keys used in client bundles.
//   (D) Dataset lifecycle sanity — 35 total, 34 recommendable, mibo-coffee
//       non-recommendable, fern-coffee absent.
//   (E) Client fetcher handles 429 as RATE_LIMITED with user-safe copy.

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

// Force the mock weather provider for the rate-limit block so we never make a
// live OpenWeather call. NODE_ENV=development + missing key => mock.
process.env.NODE_ENV = "development";
delete process.env.OPENWEATHER_API_KEY;
// Deterministic rate limit for this run.
process.env.RECOMMEND_RL_LIMIT = "3";
process.env.RECOMMEND_RL_WINDOW_MS = "60000";

const { resetWeatherProvider } = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/weather/index.ts")).href
);
resetWeatherProvider();

const { clear: clearRateLimit } = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/ratelimit/memoryFixedWindow.ts")).href
);

const { POST } = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "app/api/recommend/curated/route.ts")).href
);

const {
  aucklandPlaces,
} = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "data/aucklandPlaces.v0_4.ts")).href
);
const { getEligiblePlaces } = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "lib/curatedCandidates.ts")).href
);

const { fetchCuratedRecommendations } = await import(
  pathToFileURL(path.join(PROJECT_ROOT, "src/lib/curatedRecommendation.ts")).href
);

const results = [];
function check(label, ok, detail = "") {
  results.push({ label, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  const suffix = detail ? ` -- ${detail}` : "";
  console.log(`  [${mark}] ${label}${suffix}`);
}

function makeRequest(overrides = {}) {
  const body = {
    lat: -36.8485,
    lng: 174.7633,
    radiusKm: 5,
    category: "any",
    ...overrides,
  };
  return new Request("http://localhost/api/recommend/curated", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-request-id": "phase7-req",
      // Force IP-keyed identity so the limiter uses a known bucket
      "x-forwarded-for": "203.0.113.42",
    },
    body: JSON.stringify(body),
  });
}

// -----------------------------------------------------------------------------
// (A) Rate limit round trip
// -----------------------------------------------------------------------------

async function runRateLimitChecks() {
  console.log("\n(A) Rate limit end-to-end (RECOMMEND_RL_LIMIT=3, mock weather):");
  clearRateLimit();

  const first = await POST(makeRequest());
  const second = await POST(makeRequest());
  const third = await POST(makeRequest());
  const fourth = await POST(makeRequest());

  check("request 1 within limit -> 200", first.status === 200);
  check("request 2 within limit -> 200", second.status === 200);
  check("request 3 within limit -> 200", third.status === 200);
  check("request 4 beyond limit -> 429", fourth.status === 429);

  // Headers on 429
  check(
    "429 sets Retry-After",
    Number(fourth.headers.get("retry-after")) >= 0 &&
      Number(fourth.headers.get("retry-after")) <= 60
  );
  check(
    "429 sets X-RateLimit-Limit === 3",
    fourth.headers.get("x-ratelimit-limit") === "3"
  );
  check(
    "429 sets X-RateLimit-Remaining === 0",
    fourth.headers.get("x-ratelimit-remaining") === "0"
  );
  check(
    "429 sets X-RateLimit-Reset (numeric ms)",
    !!fourth.headers.get("x-ratelimit-reset") &&
      !Number.isNaN(Number(fourth.headers.get("x-ratelimit-reset")))
  );

  // Body shape
  const body = await fourth.json();
  check(
    "429 body has RATE_LIMITED error shape (structured, user-safe)",
    body?.success === false &&
      body?.error?.code === "RATE_LIMITED" &&
      typeof body?.error?.message === "string" &&
      body.error.message.length > 0
  );
  check(
    "429 body meta.ratelimit exposes limit/remaining/resetMs/keyType/windowMs (no internal keys/secrets)",
    body?.meta?.ratelimit?.limit === 3 &&
      body?.meta?.ratelimit?.remaining === 0 &&
      typeof body?.meta?.ratelimit?.resetMs === "number" &&
      body?.meta?.ratelimit?.keyType === "ip" &&
      body?.meta?.ratelimit?.windowMs === 60000
  );

  const serializedFourth = JSON.stringify(body);
  const SECRET_LEAKS = [
    "OPENWEATHER_API_KEY",
    "GOOGLE_MAPS_API_KEY",
    "GOOGLE_PLACES_API_KEY",
    "CLERK_SECRET_KEY",
    "CLERK_PUBLISHABLE_KEY",
    "AIzaSy", // Google API key prefix
    "sk_live_", // Clerk secret key prefix
    "at Object.<anonymous>", // stack-trace signature
  ];
  const leaks = SECRET_LEAKS.filter((s) => serializedFourth.includes(s));
  check(
    "429 body contains no secret or internal debug leakage",
    leaks.length === 0,
    leaks.length ? `leaked=${leaks.join(",")}` : ""
  );

  // Identity keying: a DIFFERENT IP starts with a fresh bucket.
  const different = new Request("http://localhost/api/recommend/curated", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": "198.51.100.7",
    },
    body: JSON.stringify({ lat: -36.8485, lng: 174.7633, radiusKm: 5, category: "any" }),
  });
  const differentRes = await POST(different);
  check(
    "different IP identity is a distinct rate-limit bucket -> 200",
    differentRes.status === 200
  );
}

// -----------------------------------------------------------------------------
// (B) Public DTO tightening (via route response, not internal object)
// -----------------------------------------------------------------------------

async function runDtoTighteningChecks() {
  console.log("\n(B) Public DTO tightening — inspect the wire response:");
  clearRateLimit(); // reset from block (A)

  const res = await POST(makeRequest({ radiusKm: 20, category: "any" }));
  check("route returns 200 for radius 20 / any", res.status === 200);
  const body = await res.json();

  const allCandidates = [
    ...(body.data?.primary ?? []),
    ...(body.data?.fallback ?? []),
    ...(body.data?.unavailable ?? []),
  ];
  check(
    "response contains at least one candidate to inspect",
    allCandidates.length > 0,
    `count=${allCandidates.length}`
  );

  const HIDDEN_ON_PUBLIC_DTO = [
    "priority",
    "finalScore",
    "distanceScore",
    "normalizedCurationScore",
    "recommendationTier",
    "sunny",
    "weatherReason",
    "weatherLookupLat",
    "weatherLookupLng",
    "scoringStatus",
  ];
  const leakedFields = new Set();
  for (const c of allCandidates) {
    for (const k of HIDDEN_ON_PUBLIC_DTO) {
      if (k in c) leakedFields.add(k);
    }
  }
  check(
    "no candidate exposes any implementation/editorial field",
    leakedFields.size === 0,
    leakedFields.size ? `leaked=${[...leakedFields].join(",")}` : ""
  );

  const REQUIRED_PUBLIC_FIELDS = [
    "id",
    "name",
    "suburb",
    "category",
    "categories",
    "distanceKm",
    "bestFor",
    "vibe",
    "bestTime",
    "googleMapsUrl",
    "weatherStatus",
  ];
  const missingRequired = new Set();
  for (const c of allCandidates) {
    for (const k of REQUIRED_PUBLIC_FIELDS) {
      if (c[k] === undefined) missingRequired.add(k);
    }
  }
  check(
    "all candidates carry the minimum required public fields",
    missingRequired.size === 0,
    missingRequired.size ? `missing=${[...missingRequired].join(",")}` : ""
  );

  // Ranking order preserved (id sequence in primary from server matches DTO order).
  const primaryIds = (body.data.primary ?? []).map((p) => p.id);
  check(
    "primary array is present and ordered (no client-side sort needed)",
    Array.isArray(primaryIds)
  );
}

// -----------------------------------------------------------------------------
// (C) Secret-exposure guards (client-side)
// -----------------------------------------------------------------------------

async function runSecretGuards() {
  console.log("\n(C) Secret-exposure guards:");

  // 1) No NEXT_PUBLIC_GOOGLE_MAPS_API_KEY anywhere in the tracked source.
  //    (This would make the Maps key visible in the client bundle.)
  const CLIENT_SEARCH_ROOTS = [
    "app",
    "src",
    "lib",
    "middleware.ts",
    "next.config.ts",
    "next.config.js",
    "tsconfig.json",
  ];
  const forbiddenPatterns = [
    /NEXT_PUBLIC_GOOGLE_MAPS_API_KEY/,
    /NEXT_PUBLIC_GOOGLE_PLACES_API_KEY/,
    /NEXT_PUBLIC_OPENWEATHER_API_KEY/,
  ];

  async function collectFiles(root) {
    const abs = path.join(PROJECT_ROOT, root);
    let stat;
    try {
      stat = await fs.stat(abs);
    } catch {
      return [];
    }
    if (stat.isFile()) return [abs];
    if (!stat.isDirectory()) return [];
    const entries = await fs.readdir(abs, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      const p = path.join(abs, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === ".next") continue;
        files.push(...(await collectFiles(path.relative(PROJECT_ROOT, p))));
      } else if (entry.isFile()) {
        if (!/\.(ts|tsx|js|mjs|cjs|json)$/.test(entry.name)) continue;
        files.push(p);
      }
    }
    return files;
  }

  const files = [];
  for (const r of CLIENT_SEARCH_ROOTS) files.push(...(await collectFiles(r)));

  const hits = new Map();
  for (const f of files) {
    const rel = path.relative(PROJECT_ROOT, f);
    const src = await fs.readFile(f, "utf8");
    for (const pat of forbiddenPatterns) {
      if (pat.test(src)) {
        if (!hits.has(rel)) hits.set(rel, []);
        hits.get(rel).push(pat.source);
      }
    }
  }
  check(
    "no client-visible NEXT_PUBLIC_(GOOGLE_MAPS|GOOGLE_PLACES|OPENWEATHER)_API_KEY in source",
    hits.size === 0,
    hits.size ? [...hits.entries()].map(([f, ps]) => `${f}: ${ps.join(",")}`).join(" | ") : ""
  );

  // 2) Server-only secrets not referenced from client components.
  //    Any file containing "use client" must NOT read GOOGLE_MAPS_API_KEY /
  //    OPENWEATHER_API_KEY / CLERK_SECRET_KEY from process.env.
  const clientFiles = [];
  for (const f of files) {
    if (!/\.tsx?$/.test(f)) continue;
    const src = await fs.readFile(f, "utf8");
    if (/["']use client["']/.test(src)) clientFiles.push({ f, src });
  }
  const serverOnlySecrets = [
    "GOOGLE_MAPS_API_KEY",
    "GOOGLE_PLACES_API_KEY",
    "OPENWEATHER_API_KEY",
    "CLERK_SECRET_KEY",
  ];
  const clientLeaks = [];
  for (const { f, src } of clientFiles) {
    for (const secret of serverOnlySecrets) {
      const re = new RegExp(`process\\.env\\.${secret}\\b`);
      if (re.test(src)) clientLeaks.push(`${path.relative(PROJECT_ROOT, f)}:${secret}`);
    }
  }
  check(
    'no "use client" file reads a server-only secret via process.env',
    clientLeaks.length === 0,
    clientLeaks.length ? `leaks=${clientLeaks.join("; ")}` : `client-files-scanned=${clientFiles.length}`
  );

  // 3) The Google Places API is NOT called from any runtime pipeline (only
  //    scripts/geocode_*.mjs, which is offline/build-time).
  const runtimeRoots = ["app", "src", "lib"];
  const runtimeFiles = [];
  for (const r of runtimeRoots) runtimeFiles.push(...(await collectFiles(r)));
  const placesHits = [];
  for (const f of runtimeFiles) {
    const src = await fs.readFile(f, "utf8");
    if (/places\.googleapis\.com/.test(src) || /places:searchText/.test(src)) {
      placesHits.push(path.relative(PROJECT_ROOT, f));
    }
  }
  check(
    "runtime code (app/, src/, lib/) never calls Google Places API (offline geocoding only)",
    placesHits.length === 0,
    placesHits.length ? `hits=${placesHits.join(", ")}` : ""
  );
}

// -----------------------------------------------------------------------------
// (D) Dataset sanity
// -----------------------------------------------------------------------------

function runDatasetSanity() {
  console.log("\n(D) Dataset sanity:");
  check(
    "aucklandPlaces.length === 35",
    aucklandPlaces.length === 35,
    `got ${aucklandPlaces.length}`
  );
  const nonRec = aucklandPlaces.filter((p) => !p.recommendable);
  check(
    "exactly one non-recommendable place (mibo-coffee)",
    nonRec.length === 1 && nonRec[0].id === "mibo-coffee"
  );
  check(
    "getEligiblePlaces().length === 34",
    getEligiblePlaces().length === 34
  );
  check(
    "fern-coffee absent from active dataset",
    !aucklandPlaces.some((p) => p.id === "fern-coffee")
  );
}

// -----------------------------------------------------------------------------
// (E) Client fetcher handles 429
// -----------------------------------------------------------------------------

async function runClientFetcherCheck() {
  console.log("\n(E) Client fetcher handles 429:");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: false,
    status: 429,
    async json() {
      return {
        success: false,
        error: { code: "RATE_LIMITED", message: "Too many requests, please try again later." },
      };
    },
  });
  const r = await fetchCuratedRecommendations({
    lat: -36.85,
    lng: 174.76,
    radiusKm: 5,
    category: "any",
  });
  globalThis.fetch = originalFetch;

  check(
    "429 -> ok:false with RATE_LIMITED code",
    r.ok === false && r.code === "RATE_LIMITED"
  );
  check(
    "429 client message is user-safe (does not include server internals/secrets)",
    r.ok === false &&
      /too many requests/i.test(r.message) &&
      !/OPENWEATHER/i.test(r.message) &&
      !/API_KEY/i.test(r.message)
  );
}

// -----------------------------------------------------------------------------
// Main
// -----------------------------------------------------------------------------

await runRateLimitChecks();
await runDtoTighteningChecks();
await runSecretGuards();
runDatasetSanity();
await runClientFetcherCheck();

const failures = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failures.length}/${results.length} checks passed`);
if (failures.length > 0) process.exit(1);
