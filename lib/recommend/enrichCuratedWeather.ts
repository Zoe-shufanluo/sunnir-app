/**
 * Phase 2 — Weather enrichment for curated candidates.
 *
 * Takes CuratedCandidate[] (already filtered by radius + category) and
 * attaches a NormalizedWeather record fetched at each PLACE's coordinates
 * (never the user's location).
 *
 * Deliberate reuse of existing infrastructure:
 *   - Weather provider from lib/weather (`getWeatherProvider`) — no second client.
 *   - Normalized fields from lib/weather/types (`NormalizedWeather`) — no shadow type.
 *   - Timeout-aware fetch from lib/weather (`fetchNormalizedWeather`) — never throws.
 *   - Per-coordinate cache from lib/cache + in-flight dedupe from lib/cache/inflight,
 *     matching the pattern used by the /api/recommend route.
 *
 * Explicit non-goals (kept out until later phases):
 *   - Sun Score / final scoring
 *   - Distance / curation / priority / mood weighting
 *   - Top-N selection
 *   - Any UI concerns
 */

import { get, set } from "@/lib/cache";
import { getOrSetPromise } from "@/lib/cache/inflight";
import type { CuratedCandidate } from "@/lib/curatedCandidates";
import {
  fetchNormalizedWeather,
  getWeatherProvider,
} from "@/lib/weather";
import type {
  NormalizedWeather,
  WeatherProvider,
} from "@/lib/weather/types";

const DEFAULT_TIMEOUT_MS = 7_000;
const DEFAULT_CONCURRENCY = 5;
const DEFAULT_TTL_REAL_MS = 5 * 60 * 1_000; // 5 min for real providers
const DEFAULT_TTL_MOCK_MS = 30 * 1_000; // 30s for mock provider
const CACHE_COORD_PRECISION = 4; // ~11 metres — good enough to dedupe distinct places

export type WeatherStatus = "available" | "unavailable";

/**
 * Curated candidate + weather record. All original CuratedCandidate fields
 * are preserved unchanged; only weather fields are added.
 */
export interface WeatherEnrichedCandidate extends CuratedCandidate {
  weather: NormalizedWeather | null;
  weatherStatus: WeatherStatus;
  /** Populated only when weatherStatus === "unavailable". Not a fabricated weather value. */
  weatherReason?: string;
  /** Records the coordinates actually used for the weather lookup (the PLACE, not the user). */
  weatherLookupLat: number;
  weatherLookupLng: number;
}

export interface EnrichCandidatesOptions {
  /** Injectable provider (used for tests/stubbing). Defaults to `getWeatherProvider()`. */
  provider?: WeatherProvider;
  timeoutMs?: number;
  concurrency?: number;
  /** Enable per-coordinate cache + in-flight dedupe. Default true. */
  useCache?: boolean;
  /** Override cache TTL. Default 5 min real, 30 s mock. */
  cacheTtlMs?: number;
}

export interface EnrichmentStats {
  provider: string;
  requested: number;
  available: number;
  unavailable: number;
  cacheHits: number;
  networkFetches: number;
  tookMs: number;
  /** True when every candidate ended up unavailable — hint of provider-wide failure. */
  looksLikeProviderFailure: boolean;
}

export interface EnrichmentBatchResult {
  candidates: WeatherEnrichedCandidate[];
  stats: EnrichmentStats;
}

function roundTo(v: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

/**
 * Cache key for a per-coordinate weather record. Provider name is included so
 * switching provider (e.g. mock ↔ openweather) does not surface stale entries.
 */
export function buildWeatherCacheKey(
  providerName: string,
  lat: number,
  lng: number
): string {
  return `weather:v1:${providerName}:${roundTo(lat, CACHE_COORD_PRECISION)}:${roundTo(lng, CACHE_COORD_PRECISION)}`;
}

function defaultTtlFor(providerName: string): number {
  return providerName === "mock" ? DEFAULT_TTL_MOCK_MS : DEFAULT_TTL_REAL_MS;
}

async function runConcurrentPool<T>(
  size: number,
  concurrency: number,
  worker: (index: number) => Promise<T>
): Promise<T[]> {
  const results: T[] = new Array(size);
  let cursor = 0;
  const active = Math.max(1, Math.min(concurrency, size));
  const runners = Array.from({ length: active }, async () => {
    while (true) {
      const i = cursor++;
      if (i >= size) return;
      results[i] = await worker(i);
    }
  });
  await Promise.all(runners);
  return results;
}

/**
 * Enrich already-filtered curated candidates with weather.
 *
 * IMPORTANT:
 *   - Weather is fetched at CANDIDATE (place) coordinates only.
 *   - No fetching is done for candidates outside the passed array — this
 *     function trusts that filtering has already happened.
 *   - Individual failures do not corrupt other candidates.
 */
export async function enrichCandidatesWithWeatherResult(
  candidates: CuratedCandidate[],
  options: EnrichCandidatesOptions = {}
): Promise<EnrichmentBatchResult> {
  const start = Date.now();

  if (!Array.isArray(candidates) || candidates.length === 0) {
    return {
      candidates: [],
      stats: {
        provider: options.provider?.name ?? "n/a",
        requested: 0,
        available: 0,
        unavailable: 0,
        cacheHits: 0,
        networkFetches: 0,
        tookMs: 0,
        looksLikeProviderFailure: false,
      },
    };
  }

  const provider = options.provider ?? getWeatherProvider();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;
  const useCache = options.useCache ?? true;
  const ttlMs = options.cacheTtlMs ?? defaultTtlFor(provider.name);

  let cacheHits = 0;
  let networkFetches = 0;

  const fetched = await runConcurrentPool(
    candidates.length,
    concurrency,
    async (i): Promise<{ weather: NormalizedWeather | null; reason?: string; fromCache: boolean }> => {
      const c = candidates[i]!;
      const cacheKey = buildWeatherCacheKey(provider.name, c.latitude, c.longitude);

      if (useCache) {
        const entry = get<NormalizedWeather>(cacheKey);
        if (entry) {
          cacheHits++;
          return { weather: entry.value, fromCache: true };
        }
      }

      networkFetches++;

      const weather = await getOrSetPromise(cacheKey, () =>
        fetchNormalizedWeather(provider, c.latitude, c.longitude, timeoutMs)
      );

      if (weather != null && useCache) {
        set(cacheKey, weather, ttlMs);
      }
      return {
        weather,
        fromCache: false,
        ...(weather == null && { reason: "provider_returned_null" }),
      };
    }
  );

  const enriched: WeatherEnrichedCandidate[] = candidates.map((c, i) => {
    const r = fetched[i]!;
    if (r.weather != null) {
      return {
        ...c,
        weather: r.weather,
        weatherStatus: "available",
        weatherLookupLat: c.latitude,
        weatherLookupLng: c.longitude,
      };
    }
    return {
      ...c,
      weather: null,
      weatherStatus: "unavailable",
      weatherReason: r.reason ?? "unavailable",
      weatherLookupLat: c.latitude,
      weatherLookupLng: c.longitude,
    };
  });

  const available = enriched.filter((e) => e.weatherStatus === "available").length;
  const unavailable = enriched.length - available;
  const looksLikeProviderFailure =
    enriched.length > 0 && available === 0 && networkFetches > 0;

  const stats: EnrichmentStats = {
    provider: provider.name,
    requested: enriched.length,
    available,
    unavailable,
    cacheHits,
    networkFetches,
    tookMs: Date.now() - start,
    looksLikeProviderFailure,
  };

  return { candidates: enriched, stats };
}

/**
 * Convenience wrapper matching the API the user sketched:
 *
 *   async function enrichCandidatesWithWeather(
 *     candidates: CuratedCandidate[]
 *   ): Promise<WeatherEnrichedCandidate[]>
 *
 * Callers that need diagnostics should use `enrichCandidatesWithWeatherResult`
 * instead.
 */
export async function enrichCandidatesWithWeather(
  candidates: CuratedCandidate[],
  options: EnrichCandidatesOptions = {}
): Promise<WeatherEnrichedCandidate[]> {
  const { candidates: enriched } = await enrichCandidatesWithWeatherResult(
    candidates,
    options
  );
  return enriched;
}
