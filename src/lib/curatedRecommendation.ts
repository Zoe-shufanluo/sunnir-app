/**
 * Client-side types + fetcher for POST /api/recommend/curated.
 *
 * These types mirror the DTO produced by `lib/recommend/curatedDto.ts` on the
 * server. Kept as a shallow copy (no cross-imports from `lib/`) so the client
 * bundle does not pull in server-only modules.
 */

export type PublicFilterCategory =
  | "any"
  | "beach"
  | "park"
  | "walk"
  | "viewpoint"
  | "cafe"
  | "shop"
  | "hidden_gem";

export const PUBLIC_FILTER_CATEGORIES: readonly PublicFilterCategory[] = [
  "any",
  "beach",
  "park",
  "walk",
  "viewpoint",
  "cafe",
  "shop",
  "hidden_gem",
] as const;

export type RadiusOptionKm = 2 | 5 | 10 | 20;
export const RADIUS_OPTIONS_KM: readonly RadiusOptionKm[] = [2, 5, 10, 20] as const;

export type CuratedRecommendationState =
  | "sunny_results"
  | "no_sunny_results"
  | "weather_unavailable"
  | "no_candidates";

export type RecommendationTier = "primary" | "fallback" | "unavailable";

export interface CuratedRecommendationRequest {
  lat: number;
  lng: number;
  radiusKm: RadiusOptionKm;
  category: PublicFilterCategory;
}

export interface RecommendationWeatherDTO {
  provider: string;
  observedAt: string;
  condition: string;
  temperatureC?: number;
  cloudPct?: number;
  precipMm?: number;
}

export interface RecommendationPlaceDTO {
  id: string;
  name: string;
  suburb: string;
  category: string;
  categories: string[];

  distanceKm: number;

  shortDescription?: string;
  bestFor: string[];
  vibe: string[];
  bestTime: string[];

  googleMapsUrl: string;

  weatherStatus: "available" | "unavailable";
  weather: RecommendationWeatherDTO | null;

  sunScore?: number;
}

export interface CuratedRecommendationResponseData {
  state: CuratedRecommendationState;
  query: {
    radiusKm: RadiusOptionKm;
    category: PublicFilterCategory;
  };
  summary: {
    candidateCount: number;
    primaryCount: number;
    fallbackCount: number;
    unavailableCount: number;
  };
  suggestedRadiusKm?: RadiusOptionKm;
  primary: RecommendationPlaceDTO[];
  fallback: RecommendationPlaceDTO[];
  unavailable: RecommendationPlaceDTO[];
}

export type FetchCuratedRecommendationsResult =
  | { ok: true; data: CuratedRecommendationResponseData }
  | { ok: false; status: number; code: string; message: string };

/** User-safe error copy for known server error codes. */
const SAFE_ERROR_COPY: Record<string, string> = {
  BAD_REQUEST: "That combination isn't supported. Please adjust your filters and try again.",
  CONFIG_ERROR: "Recommendations are temporarily unavailable. Please try again later.",
  INTERNAL_ERROR: "Something went wrong on our end. Please try again in a moment.",
  RATE_LIMITED: "Too many requests. Please wait a moment and try again.",
};

/**
 * POST /api/recommend/curated with a strict, typed contract.
 * Never surfaces raw server internals to the UI.
 */
export async function fetchCuratedRecommendations(
  body: CuratedRecommendationRequest,
  init?: { signal?: AbortSignal }
): Promise<FetchCuratedRecommendationsResult> {
  let res: Response;
  try {
    res = await fetch("/api/recommend/curated", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      ...(init?.signal !== undefined && { signal: init.signal }),
    });
  } catch (err) {
    // Network / abort / offline.
    if ((err as { name?: string })?.name === "AbortError") {
      return { ok: false, status: 0, code: "ABORTED", message: "" };
    }
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message: "We couldn't reach the recommendation service. Check your connection and try again.",
    };
  }

  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    return {
      ok: false,
      status: res.status,
      code: "PARSE_ERROR",
      message: "Something went wrong on our end. Please try again in a moment.",
    };
  }

  if (!res.ok) {
    const j = json as { error?: { code?: string; message?: string } } | null;
    const code = j?.error?.code ?? "INTERNAL_ERROR";
    const message = SAFE_ERROR_COPY[code] ?? SAFE_ERROR_COPY.INTERNAL_ERROR!;
    return { ok: false, status: res.status, code, message };
  }

  const j = json as {
    success?: boolean;
    data?: CuratedRecommendationResponseData;
  } | null;
  if (!j?.success || !j.data) {
    return {
      ok: false,
      status: res.status,
      code: "INTERNAL_ERROR",
      message: SAFE_ERROR_COPY.INTERNAL_ERROR!,
    };
  }
  return { ok: true, data: j.data };
}
