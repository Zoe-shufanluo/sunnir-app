/**
 * POST /api/recommend/curated
 *
 * Phase 5 endpoint. Runs the curated recommendation pipeline:
 *
 *   getCuratedCandidates(...)
 *     -> enrichCandidatesWithWeather(...)
 *        -> scoreCuratedCandidates(..., { selectedRadiusKm })
 *           -> rankCuratedCandidates(...)
 *
 * Independent from the existing /api/recommend ring-based route, which is
 * intentionally left untouched.
 *
 * Curl examples (dev):
 *
 *   curl -X POST http://localhost:3000/api/recommend/curated \
 *        -H "Content-Type: application/json" \
 *        -d "{\"lat\":-36.8485,\"lng\":174.7633,\"radiusKm\":5,\"category\":\"any\"}"
 *
 *   Bad request (invalid radius):
 *   curl -X POST http://localhost:3000/api/recommend/curated \
 *        -H "Content-Type: application/json" \
 *        -d "{\"lat\":-36.8485,\"lng\":174.7633,\"radiusKm\":7,\"category\":\"any\"}"
 */

import { NextRequest } from "next/server";
import {
  errorResponse,
  getRequestId,
  successResponse,
} from "@/lib/apiResponse";
import { logError, logInfo } from "@/lib/observability/logger";
import {
  consumeRecommendRateLimit,
  getRecommendRateLimitKey,
} from "@/lib/ratelimit";
import { getCuratedRecommendations } from "@/lib/recommend/getCuratedRecommendations";
import { toCuratedRecommendationResponse } from "@/lib/recommend/curatedDto";
import { validateCuratedRecommendBody } from "@/lib/recommend/validateCuratedRequest";

export async function GET(request: NextRequest) {
  const start = Date.now();
  return errorResponse(
    request,
    405,
    "METHOD_NOT_ALLOWED",
    "Method Not Allowed. Use POST.",
    undefined,
    Date.now() - start
  );
}

export async function POST(request: NextRequest) {
  const start = Date.now();
  const requestId = getRequestId(request);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    const tookMs = Date.now() - start;
    return errorResponse(
      request,
      400,
      "BAD_REQUEST",
      "Invalid JSON body",
      { reason: "parse_error" },
      tookMs
    );
  }

  const validated = validateCuratedRecommendBody(body);
  if (!validated.ok) {
    const tookMs = Date.now() - start;
    logInfo("curated.request.rejected", requestId, {
      statusCode: 400,
      tookMs,
      code: validated.code,
    });
    return errorResponse(
      request,
      400,
      validated.code,
      validated.message,
      validated.details,
      tookMs
    );
  }

  const { lat, lng, radiusKm, category } = validated.params;

  // Reuse the legacy /api/recommend limiter so a single RECOMMEND_RL_*
  // configuration governs both endpoints. Identity keying (IP or user) is
  // unchanged; this route does not yet plumb Clerk userId so IP-based keys
  // are used, matching the legacy route's default behaviour.
  const identity = getRecommendRateLimitKey(request);
  const rl = consumeRecommendRateLimit(identity, 1);

  logInfo("curated.request.received", requestId, {
    method: "POST",
    radiusKm,
    category,
    rateLimitKeyType: identity.keyType,
    rateLimitRemaining: rl.remaining,
    rateLimitAllowed: rl.allowed,
  });

  if (!rl.allowed) {
    const tookMs = Date.now() - start;
    const retryAfterSec = Math.max(0, Math.ceil((rl.resetMs - Date.now()) / 1000));
    const headers: HeadersInit = {
      "Content-Type": "application/json",
      "Retry-After": String(retryAfterSec),
      "X-RateLimit-Limit": String(rl.limit),
      "X-RateLimit-Remaining": String(rl.remaining),
      "X-RateLimit-Reset": String(rl.resetMs),
    };
    logInfo("curated.request.rate_limited", requestId, {
      statusCode: 429,
      tookMs,
      code: "RATE_LIMITED",
      keyType: identity.keyType,
    });
    return errorResponse(
      request,
      429,
      "RATE_LIMITED",
      "Too many requests, please try again later.",
      undefined,
      tookMs,
      {
        meta: {
          ratelimit: {
            limit: rl.limit,
            remaining: rl.remaining,
            resetMs: rl.resetMs,
            keyType: identity.keyType,
            windowMs: rl.windowMs,
          },
        },
        headers,
      }
    );
  }

  try {
    const result = await getCuratedRecommendations({
      lat,
      lng,
      radiusKm,
      category,
    });

    const data = toCuratedRecommendationResponse(result);
    const tookMs = Date.now() - start;

    logInfo("curated.request.completed", requestId, {
      statusCode: 200,
      tookMs,
      state: result.state,
      radiusKm,
      category,
      candidateCount: result.summary.candidateCount,
      primaryCount: result.summary.primaryCount,
      fallbackCount: result.summary.fallbackCount,
      unavailableCount: result.summary.unavailableCount,
      weatherProvider: result.provider,
      weatherRequested: result.meta.weatherRequested,
      weatherAvailable: result.meta.weatherAvailable,
      weatherUnavailable: result.meta.weatherUnavailable,
      weatherCacheHits: result.meta.weatherCacheHits,
      weatherTookMs: result.meta.weatherTookMs,
      looksLikeProviderFailure: result.meta.looksLikeProviderFailure,
    });

    return successResponse(request, data, tookMs, {
      weather: {
        provider: result.provider,
        requested: result.meta.weatherRequested,
        succeeded: result.meta.weatherAvailable,
        failed: result.meta.weatherUnavailable,
        tookMs: result.meta.weatherTookMs,
      },
    });
  } catch (err) {
    const tookMs = Date.now() - start;
    const rawMessage = err instanceof Error ? err.message : String(err);

    // Config error path: getWeatherProvider throws "CONFIG_ERROR: ..." when
    // OPENWEATHER_API_KEY is missing in production. Surface it distinctly
    // rather than folding it into weather_unavailable.
    if (rawMessage.startsWith("CONFIG_ERROR")) {
      logError("curated.request.config_error", requestId, {
        statusCode: 500,
        tookMs,
        code: "CONFIG_ERROR",
        // Do not log the API key or its presence; the message from
        // getWeatherProvider does not contain the key value.
        message: rawMessage,
      });
      return errorResponse(
        request,
        500,
        "CONFIG_ERROR",
        rawMessage,
        undefined,
        tookMs
      );
    }

    const stack =
      process.env.NODE_ENV === "development" && err instanceof Error
        ? err.stack
        : undefined;
    logError("curated.request.failed", requestId, {
      statusCode: 500,
      tookMs,
      code: "INTERNAL_ERROR",
      message: rawMessage,
      ...(stack && { stack }),
    });
    return errorResponse(
      request,
      500,
      "INTERNAL_ERROR",
      "Internal server error",
      process.env.NODE_ENV === "development" && err instanceof Error
        ? { message: err.message }
        : undefined,
      tookMs
    );
  }
}
