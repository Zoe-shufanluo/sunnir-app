/**
 * Unified API response types and helpers for SunNir backend.
 */

export type ApiError = {
  code: string
  message: string
  details?: unknown
}

export type ApiMeta = {
  tookMs: number
  weather?: {
    provider: string
    requested: number
    succeeded: number
    failed: number
    tookMs: number
    failureRate?: number
  }
  sunny?: {
    evaluated: number
    sunny: number
    notSunny: number
    unknown: number
  }
  search?: {
    poolSize: number
    fetchedWeatherPoints: number
    earlyStop: boolean
    sunnyOnly: boolean
    sunnyLimit: number
  }
  cache?: {
    hit: boolean
    key?: string
    ttlMs: number
    ageMs?: number
  }
  ratelimit?: {
    limit: number
    remaining: number
    resetMs: number
    keyType: 'ip' | 'user'
    windowMs: number
  }
  navigation?: {
    included: 'recommendation-only' | 'all-candidates'
    amapModeFallback: boolean
  }
  /** T12: POI enrichment stats */
  poi?: {
    requested: number
    succeeded: number
    failed: number
    tookMs: number
  }
}

export type ApiResponse<T = unknown> = {
  success: boolean
  requestId: string
  data: T | null
  error: ApiError | null
  meta: ApiMeta
}

const TRANSPORT_MODES = ['drive', 'transit', 'walk', 'bike'] as const
const UNITS = ['metric', 'imperial'] as const

export type TransportMode = (typeof TRANSPORT_MODES)[number]
export type Units = (typeof UNITS)[number]

export type RecommendParams = {
  lat: number
  lon: number
  maxDistanceKm: number
  transportMode: TransportMode
  limit: number
  units: Units
  sunnyOnly: boolean
  sunnyLimit: number
}

import type { NormalizedWeather } from '@/lib/weather/types'

export type RecommendCandidate = {
  lat: number
  lon: number
  distanceKm: number
  reason: string
  weather: NormalizedWeather | null
  isSunny: boolean | null
  sunnyReason: string
  navigationUrls?: { google: string; amap: string }
  /** T12: nearby POI highlight (e.g. "Mission Bay Beach / Waterfront Walk") */
  highlight?: string
}

export type RecommendSuccessData = {
  origin: { lat: number; lon: number }
  params: RecommendParams
  candidates: RecommendCandidate[]
  recommendation: {
    status: 'FOUND_SUNNY' | 'NO_SUNNY_IN_RADIUS' | 'NO_WEATHER_DATA' | 'ERROR_PARTIAL'
    best: RecommendCandidate | null
    alternatives: RecommendCandidate[]
  }
}

export function getRequestId(request: Request): string {
  const id = request.headers.get('x-request-id')?.trim()
  if (id) return id
  const corr = request.headers.get('x-correlation-id')?.trim()
  if (corr) return corr
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

function mergeRequestIdHeader(payload: ApiResponse<unknown>, headersInit?: HeadersInit): HeadersInit {
  const h = new Headers(headersInit ?? {})
  if (!h.has('Content-Type')) h.set('Content-Type', 'application/json')
  h.set('x-request-id', payload.requestId)
  return h
}

export function jsonResponse<T>(
  payload: ApiResponse<T>,
  status: number,
  headersInit?: HeadersInit
): Response {
  const headers = new Headers(headersInit ?? { 'Content-Type': 'application/json' })
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  return new Response(JSON.stringify(payload), {
    status,
    headers,
  })
}
export function successResponse<T>(
  request: Request,
  data: T,
  tookMs: number,
  extraMeta?: Partial<Omit<ApiMeta, 'tookMs'>>
): Response {
  const payload = {
    success: true,
    requestId: getRequestId(request),
    data,
    error: null,
    meta: { tookMs, ...extraMeta },
  } as ApiResponse<T>
  return jsonResponse(payload, 200, mergeRequestIdHeader(payload))
}

export function errorResponse(
  request: Request,
  status: number,
  code: string,
  message: string,
  details?: unknown,
  tookMs: number = 0,
  options?: { headers?: HeadersInit; meta?: Partial<ApiMeta> }
): Response {
  const payload: ApiResponse<null> = {
    success: false,
    requestId: getRequestId(request),
    data: null,
    error: { code, message, ...(details != null && { details }) },
    meta: { tookMs, ...options?.meta },
  }
  const headers = mergeRequestIdHeader(payload, options?.headers)
  return jsonResponse(payload, status, headers)
}
