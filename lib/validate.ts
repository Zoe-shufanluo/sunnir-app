/**
 * POST /api/recommend body schema and runtime validation.
 * - Required: lat, lon
 * - Optional: maxDistanceKm (default 300, max 2000), transportMode (default "drive"),
 *   limit (default 5, max 20), units (default "metric")
 */

import type { RecommendParams, TransportMode, Units } from './apiResponse'

const TRANSPORT_MODES = ['drive', 'transit', 'walk', 'bike'] as const
const UNITS = ['metric', 'imperial'] as const

const DEFAULTS = {
  maxDistanceKm: 300,
  transportMode: 'drive' as TransportMode,
  limit: 5,
  units: 'metric' as Units,
  sunnyOnly: true,
  sunnyLimit: 3,
} as const

const LIMITS = {
  maxDistanceKmMax: 2000,
  limitMax: 20,
  sunnyLimitMax: 10,
  latMin: -90,
  latMax: 90,
  lonMin: -180,
  lonMax: 180,
} as const

export type RecommendBodyInput = {
  lat?: unknown
  lon?: unknown
  maxDistanceKm?: unknown
  transportMode?: unknown
  limit?: unknown
  units?: unknown
  sunnyOnly?: unknown
  sunnyLimit?: unknown
}

export type ValidateResult =
  | { ok: true; params: RecommendParams }
  | { ok: false; code: string; message: string; details?: unknown }

function isNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x)
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function validateRecommendBody(body: unknown): ValidateResult {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) {
    return {
      ok: false,
      code: 'BAD_REQUEST',
      message: 'Body must be a JSON object',
      details: { reason: 'invalid_body' },
    }
  }

  const b = body as Record<string, unknown>
  const lat = b.lat
  const lon = b.lon

  if (lat === undefined || lon === undefined) {
    const missing: string[] = []
    if (lat === undefined) missing.push('lat')
    if (lon === undefined) missing.push('lon')
    return {
      ok: false,
      code: 'BAD_REQUEST',
      message: `Missing required field(s): ${missing.join(', ')}`,
      details: { missing },
    }
  }

  if (!isNumber(lat) || !isNumber(lon)) {
    const invalid: string[] = []
    if (!isNumber(lat)) invalid.push('lat')
    if (!isNumber(lon)) invalid.push('lon')
    return {
      ok: false,
      code: 'BAD_REQUEST',
      message: `Invalid type for field(s): ${invalid.join(', ')}. Must be number.`,
      details: { invalid },
    }
  }

  if (lat < LIMITS.latMin || lat > LIMITS.latMax) {
    return {
      ok: false,
      code: 'BAD_REQUEST',
      message: `lat must be between ${LIMITS.latMin} and ${LIMITS.latMax}`,
      details: { field: 'lat', value: lat, min: LIMITS.latMin, max: LIMITS.latMax },
    }
  }

  if (lon < LIMITS.lonMin || lon > LIMITS.lonMax) {
    return {
      ok: false,
      code: 'BAD_REQUEST',
      message: `lon must be between ${LIMITS.lonMin} and ${LIMITS.lonMax}`,
      details: { field: 'lon', value: lon, min: LIMITS.lonMin, max: LIMITS.lonMax },
    }
  }

  let maxDistanceKm: number = DEFAULTS.maxDistanceKm
  if (b.maxDistanceKm !== undefined) {
    if (!isNumber(b.maxDistanceKm) || b.maxDistanceKm < 0) {
      return {
        ok: false,
        code: 'BAD_REQUEST',
        message: 'maxDistanceKm must be a non-negative number',
        details: { field: 'maxDistanceKm' },
      }
    }
    maxDistanceKm = clampNumber(b.maxDistanceKm, 0, LIMITS.maxDistanceKmMax)
  }

  let transportMode = DEFAULTS.transportMode
  if (b.transportMode !== undefined) {
    if (typeof b.transportMode !== 'string' || !TRANSPORT_MODES.includes(b.transportMode as TransportMode)) {
      return {
        ok: false,
        code: 'BAD_REQUEST',
        message: `transportMode must be one of: ${TRANSPORT_MODES.join(', ')}`,
        details: { field: 'transportMode', allowed: TRANSPORT_MODES },
      }
    }
    transportMode = b.transportMode as TransportMode
  }

  let limit: number = DEFAULTS.limit
  if (b.limit !== undefined) {
    if (!isNumber(b.limit) || !Number.isInteger(b.limit) || b.limit < 1) {
      return {
        ok: false,
        code: 'BAD_REQUEST',
        message: 'limit must be a positive integer',
        details: { field: 'limit' },
      }
    }
    limit = clampNumber(Math.floor(b.limit), 1, LIMITS.limitMax)
  }

  let units = DEFAULTS.units
  if (b.units !== undefined) {
    if (typeof b.units !== 'string' || !UNITS.includes(b.units as Units)) {
      return {
        ok: false,
        code: 'BAD_REQUEST',
        message: `units must be one of: ${UNITS.join(', ')}`,
        details: { field: 'units', allowed: UNITS },
      }
    }
    units = b.units as Units
  }

  let sunnyOnly: boolean = DEFAULTS.sunnyOnly
  if (b.sunnyOnly !== undefined) {
    if (typeof b.sunnyOnly !== 'boolean') {
      return {
        ok: false,
        code: 'BAD_REQUEST',
        message: 'sunnyOnly must be a boolean',
        details: { field: 'sunnyOnly' },
      }
    }
    sunnyOnly = b.sunnyOnly
  }

  let sunnyLimit: number = DEFAULTS.sunnyLimit
  if (b.sunnyLimit !== undefined) {
    if (!isNumber(b.sunnyLimit) || !Number.isInteger(b.sunnyLimit) || b.sunnyLimit < 1) {
      return {
        ok: false,
        code: 'BAD_REQUEST',
        message: 'sunnyLimit must be a positive integer',
        details: { field: 'sunnyLimit' },
      }
    }
    sunnyLimit = clampNumber(Math.floor(b.sunnyLimit), 1, LIMITS.sunnyLimitMax)
  }

  const params: RecommendParams = {
    lat,
    lon,
    maxDistanceKm,
    transportMode,
    limit,
    units,
    sunnyOnly,
    sunnyLimit,
  }
  return { ok: true, params }
}
