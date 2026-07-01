/**
 * POST /api/recommend — Nearest-sunny + TTL cache + rate limiting + navigation URLs.
 * Flow: validate → cache key → cache get → (miss) rate limit consume → getOrSetPromise → response.
 *
 * Curl examples:
 *
 * 1) sunnyOnly=true, sunnyLimit=3 — when sunny exists: best non-null:
 *   curl -X POST http://localhost:3000/api/recommend -H "Content-Type: application/json" -d "{\"lat\":-36.85,\"lon\":174.76,\"maxDistanceKm\":300,\"limit\":5}"
 *
 * 2) Cache: same body twice → second meta.cache.hit=true, meta.weather.requested=0.
 *
 * 3) Rate limit: RECOMMEND_RL_LIMIT=2 RECOMMEND_RL_WINDOW_MS=60000, then 3 cache-miss requests → first two 200, third 429.
 *
 * 4) Navigation: transportMode=drive → best.navigationUrls.google contains "driving", amap "mode=0":
 *   curl -X POST ... -d "{\"lat\":-36.85,\"lon\":174.76,\"transportMode\":\"drive\",\"limit\":5}"
 *
 * 5) transportMode=walk → best.navigationUrls.google "walking", amap "mode=2".
 *
 * 6) transportMode=bike → Google "bicycling"; Amap fallback to walk (mode=2), meta.navigation.amapModeFallback=true.
 *
 * 7) GET returns 405:
 *   curl -X GET http://localhost:3000/api/recommend
 *
 * T10 observability:
 *   curl -H "x-request-id: test-123" -X POST http://localhost:3000/api/recommend -H "Content-Type: application/json" -d "{\"lat\":-36.85,\"lon\":174.76,\"limit\":5}"
 *   → response header x-request-id and body requestId both "test-123".
 *   LOG_LEVEL=info (or unset in dev): JSON single-line logs with requestId, request.received / request.completed / request.failed.
 *   NODE_ENV=production (or LOG_LEVEL=warn): only warn/error logs.
 */

import { NextRequest } from 'next/server'
import {
  errorResponse,
  getRequestId,
  successResponse,
  type RecommendCandidate,
  type RecommendSuccessData,
} from '@/lib/apiResponse'
import { get, set } from '@/lib/cache'
import { getOrSetPromise } from '@/lib/cache/inflight'
import { generateCandidatePoints } from '@/lib/candidates'
import {
  consumeRecommendRateLimit,
  getRecommendRateLimitKey,
} from '@/lib/ratelimit'
import { buildRecommendCacheKey, getCellForLog } from '@/lib/recommend/cacheKey'
import { rankCandidates } from '@/lib/recommend/ranking'
import { buildRecommendation } from '@/lib/recommend/recommendation'
import {
  getWeatherProvider,
  fetchWeatherForCandidates,
  evaluateSunny,
} from '@/lib/weather'
import { validateRecommendBody } from '@/lib/validate'
import { logError, logInfo } from '@/lib/observability/logger'
import { fetchNearbyHighlights } from '@/lib/poi/overpass'
import { pickHighlight } from '@/lib/poi/highlight'
import { buildPoiCacheKey } from '@/lib/poi/cacheKey'

const POOL_MULTIPLIER = 4
const POOL_CAP = 50
const BATCH_SIZE = 6
const DEFAULT_CACHE_TTL_MS = 300_000
const MOCK_CACHE_TTL_MS = 30_000
const POI_CACHE_TTL_MS = 24 * 60 * 60 * 1000 // 24h

function getCacheTtlMs(providerName: string): number {
  const env = process.env.RECOMMEND_CACHE_TTL_MS
  const base = env ? Math.max(0, Number(env)) || DEFAULT_CACHE_TTL_MS : DEFAULT_CACHE_TTL_MS
  if (providerName === 'mock') return Math.min(base, MOCK_CACHE_TTL_MS)
  return base
}

export type CachedRecommendPayload = {
  data: RecommendSuccessData
  metaSnapshot: {
    weather: { provider: string; requested: number; succeeded: number; failed: number; tookMs: number; failureRate?: number }
    sunny: { evaluated: number; sunny: number; notSunny: number; unknown: number }
    search: { poolSize: number; fetchedWeatherPoints: number; earlyStop: boolean; sunnyOnly: boolean; sunnyLimit: number }
    navigation?: { included: 'recommendation-only' | 'all-candidates'; amapModeFallback: boolean }
  }
}

async function enrichWithPoi(
  data: RecommendSuccessData
): Promise<{
  data: RecommendSuccessData
  poi: { requested: number; succeeded: number; failed: number; tookMs: number }
}> {
  const items = [
    data.recommendation.best,
    ...(data.recommendation.alternatives ?? []),
  ].filter((c): c is RecommendCandidate => c != null)
  let requested = 0
  let succeeded = 0
  let failed = 0
  const poiStart = Date.now()
  const radiusMeters = 2500

  const enriched = await Promise.all(
    items.map(async (c): Promise<RecommendCandidate> => {
      requested++
      const poiKey = buildPoiCacheKey(c.lat, c.lon, radiusMeters)
      const entry = get<string[]>(poiKey)
      let names: string[]
      if (entry != null) {
        names = entry.value
        succeeded++
        return { ...c, highlight: pickHighlight(names) ?? undefined }
      }
      try {
        names = await fetchNearbyHighlights(c.lat, c.lon, radiusMeters)
        set(poiKey, names, POI_CACHE_TTL_MS)
        const highlight = pickHighlight(names)
        succeeded++
        return { ...c, highlight: highlight ?? undefined }
      } catch {
        failed++
        return { ...c }
      }
    })
  )
  const tookMs = Date.now() - poiStart
  const best = enriched[0] ?? data.recommendation.best
  const alternatives = enriched.slice(1)
  return {
    data: {
      ...data,
      recommendation: {
        ...data.recommendation,
        best,
        alternatives,
      },
    },
    poi: { requested, succeeded, failed, tookMs },
  }
}

export async function GET(request: NextRequest) {
  const start = Date.now()
  const tookMs = Date.now() - start
  return errorResponse(
    request,
    405,
    'METHOD_NOT_ALLOWED',
    'Method Not Allowed. Use POST.',
    undefined,
    tookMs
  )
}

export async function POST(request: NextRequest) {
  const start = Date.now()
  const requestId = getRequestId(request)

  try {
    let provider
    try {
      provider = getWeatherProvider()
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Config error'
      if (msg.startsWith('CONFIG_ERROR')) {
        const tookMs = Date.now() - start
        return errorResponse(
          request,
          500,
          'CONFIG_ERROR',
          msg,
          undefined,
          tookMs
        )
      }
      throw e
    }

    let body: unknown
    try {
      body = await request.json()
    } catch {
      const tookMs = Date.now() - start
      return errorResponse(
        request,
        400,
        'BAD_REQUEST',
        'Invalid JSON body',
        { reason: 'parse_error' },
        tookMs
      )
    }

    const validated = validateRecommendBody(body)
    if (!validated.ok) {
      const tookMs = Date.now() - start
      return errorResponse(
        request,
        400,
        validated.code,
        validated.message,
        validated.details,
        tookMs
      )
    }

    const { params } = validated
    const ttlMs = getCacheTtlMs(provider.name)
    const cacheKey = buildRecommendCacheKey(
      {
        lat: params.lat,
        lon: params.lon,
        maxDistanceKm: params.maxDistanceKm,
        sunnyOnly: params.sunnyOnly,
        sunnyLimit: params.sunnyLimit,
      },
      provider.name
    )

    const cachedEntry = get<CachedRecommendPayload>(cacheKey)
    const cell = getCellForLog({ lat: params.lat, lon: params.lon })
    if (cachedEntry) {
      logInfo('request.received', requestId, {
        method: 'POST',
        cacheHit: true,
        latCell: cell.latCell,
        lonCell: cell.lonCell,
        maxDistanceKm: params.maxDistanceKm,
        sunnyOnly: params.sunnyOnly,
        sunnyLimit: params.sunnyLimit,
        limit: params.limit,
      })
      const tookMs = Date.now() - start
      const ageMs = Date.now() - cachedEntry.createdAt
      const metaWeather = {
        ...cachedEntry.value.metaSnapshot.weather,
        requested: 0,
        succeeded: cachedEntry.value.metaSnapshot.weather.succeeded,
        failed: cachedEntry.value.metaSnapshot.weather.failed,
        tookMs: 0,
      }
      logInfo('request.completed', requestId, {
        statusCode: 200,
        tookMs,
        weatherRequested: metaWeather.requested,
        weatherSucceeded: metaWeather.succeeded,
        weatherFailed: metaWeather.failed,
        cacheHit: true,
        earlyStop: cachedEntry.value.metaSnapshot.search.earlyStop,
        recommendationStatus: cachedEntry.value.data.recommendation.status,
      })
      const { data: enrichedData, poi: poiMeta } = await enrichWithPoi(cachedEntry.value.data)
      return successResponse(request, enrichedData, tookMs, {
        weather: metaWeather,
        sunny: cachedEntry.value.metaSnapshot.sunny,
        search: {
          ...cachedEntry.value.metaSnapshot.search,
          fetchedWeatherPoints: 0,
        },
        cache: {
          hit: true,
          ...(process.env.NODE_ENV !== 'production' && { key: cacheKey }),
          ttlMs,
          ageMs,
        },
        poi: poiMeta,
        ...(cachedEntry.value.metaSnapshot.navigation && {
          navigation: cachedEntry.value.metaSnapshot.navigation,
        }),
      })
    }

    const identity = getRecommendRateLimitKey(request)
    const rl = consumeRecommendRateLimit(identity, 1)
    logInfo('request.received', requestId, {
      method: 'POST',
      cacheHit: false,
      rateLimitKeyType: identity.keyType,
      latCell: cell.latCell,
      lonCell: cell.lonCell,
      maxDistanceKm: params.maxDistanceKm,
      sunnyOnly: params.sunnyOnly,
      sunnyLimit: params.sunnyLimit,
      limit: params.limit,
    })
    if (!rl.allowed) {
      const tookMs = Date.now() - start
      const retryAfterSec = Math.max(0, Math.ceil((rl.resetMs - Date.now()) / 1000))
      const headers: HeadersInit = {
        'Content-Type': 'application/json',
        'Retry-After': String(retryAfterSec),
        'X-RateLimit-Limit': String(rl.limit),
        'X-RateLimit-Remaining': String(rl.remaining),
        'X-RateLimit-Reset': String(rl.resetMs),
      }
      return errorResponse(
        request,
        429,
        'RATE_LIMITED',
        'Too many requests, please try again later.',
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
      )
    }
    const result = await getOrSetPromise(cacheKey, async () => {
      const origin = { lat: params.lat, lon: params.lon }
      const poolSize = Math.min(
        Math.max(params.limit * POOL_MULTIPLIER, params.limit),
        POOL_CAP
      )

      const raw = generateCandidatePoints(
        origin,
        params.maxDistanceKm,
        poolSize
      )

      const { ranked } = rankCandidates({
        origin,
        candidates: raw,
        maxDistanceKm: params.maxDistanceKm,
        limit: poolSize,
      })

      type Wr = { weather: import('@/lib/weather/types').NormalizedWeather | null }
      const results: Wr[] = ranked.map(() => ({ weather: null }))
      let requested = 0
      let succeeded = 0
      let failed = 0
      const weatherStart = Date.now()
      let earlyStop = false

      for (let s = 0; s < ranked.length; s += BATCH_SIZE) {
        const batch = ranked.slice(s, s + BATCH_SIZE)
        const fr = await fetchWeatherForCandidates(batch, { provider })
        for (let j = 0; j < fr.results.length; j++) {
          results[s + j] = { weather: fr.results[j]!.weather ?? null }
        }
        requested += fr.stats.requested
        succeeded += fr.stats.succeeded
        failed += fr.stats.failed

        let sunnyCount = 0
        for (let i = 0; i < s + fr.results.length; i++) {
          const ev = evaluateSunny(results[i]!.weather)
          if (ev.isSunny === true) sunnyCount++
        }
        if (sunnyCount >= params.sunnyLimit) {
          earlyStop = true
          break
        }
      }

      const weatherTookMs = Date.now() - weatherStart

      let evaluated = 0
      let sunnyCount = 0
      let notSunnyCount = 0
      let unknownCount = 0

      const candidates: RecommendCandidate[] = ranked.map((s, i) => {
        const weather = results[i]?.weather ?? null
        const ev = evaluateSunny(weather)
        if (weather != null) evaluated++
        else unknownCount++
        if (ev.isSunny === true) sunnyCount++
        else if (ev.isSunny === false) notSunnyCount++

        return {
          lat: Math.round(s.lat * 1e6) / 1e6,
          lon: Math.round(s.lon * 1e6) / 1e6,
          distanceKm: s.distanceKm,
          reason: s.reason ?? '',
          weather,
          isSunny: ev.isSunny,
          sunnyReason: ev.reason,
        }
      })

      const rec = buildRecommendation(candidates, {
        sunnyOnly: params.sunnyOnly,
        sunnyLimit: params.sunnyLimit,
        origin: { lat: params.lat, lon: params.lon },
        transportMode: params.transportMode,
      })

      const data: RecommendSuccessData = {
        origin: { lat: params.lat, lon: params.lon },
        params,
        candidates,
        recommendation: {
          status: rec.status,
          best: rec.best as RecommendCandidate | null,
          alternatives: rec.alternatives as RecommendCandidate[],
        },
      }

      const failureRate = requested > 0 ? failed / requested : 0
      const metaSnapshot: CachedRecommendPayload['metaSnapshot'] = {
        weather: {
          provider: provider.name,
          requested,
          succeeded,
          failed,
          tookMs: weatherTookMs,
          failureRate: Math.round(failureRate * 100) / 100,
        },
        sunny: {
          evaluated,
          sunny: sunnyCount,
          notSunny: notSunnyCount,
          unknown: unknownCount,
        },
        search: {
          poolSize,
          fetchedWeatherPoints: requested,
          earlyStop,
          sunnyOnly: params.sunnyOnly,
          sunnyLimit: params.sunnyLimit,
        },
        navigation: {
          included: 'recommendation-only',
          amapModeFallback: rec.amapModeFallback ?? false,
        },
      }

      const payload: CachedRecommendPayload = { data, metaSnapshot }
      set(cacheKey, payload, ttlMs)
      return { ...payload, createdAt: Date.now() }
    })

    const tookMs = Date.now() - start
    logInfo('request.completed', requestId, {
      statusCode: 200,
      tookMs,
      weatherRequested: result.metaSnapshot.weather.requested,
      weatherSucceeded: result.metaSnapshot.weather.succeeded,
      weatherFailed: result.metaSnapshot.weather.failed,
      cacheHit: false,
      earlyStop: result.metaSnapshot.search.earlyStop,
      recommendationStatus: result.data.recommendation.status,
    })
    const { data: enrichedData, poi: poiMeta } = await enrichWithPoi(result.data)
    return successResponse(request, enrichedData, tookMs, {
      weather: result.metaSnapshot.weather,
      sunny: result.metaSnapshot.sunny,
      search: result.metaSnapshot.search,
      cache: {
        hit: false,
        ...(process.env.NODE_ENV !== 'production' && { key: cacheKey }),
        ttlMs,
      },
      poi: poiMeta,
      ...(result.metaSnapshot.navigation && {
        navigation: result.metaSnapshot.navigation,
      }),
    })
  } catch (err) {
    const tookMs = Date.now() - start
    const code = 'INTERNAL_ERROR'
    const message = err instanceof Error ? err.message : String(err)
    const stack =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? err.stack
        : undefined
    logError('request.failed', requestId, { code, message, ...(stack && { stack }) })
    return errorResponse(
      request,
      500,
      'INTERNAL_ERROR',
      'Internal server error',
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? { message: err.message }
        : undefined,
      tookMs
    )
  }
}
