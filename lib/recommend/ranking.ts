/**
 * Candidate ranking: distance computation, dedupe, filter, sort.
 * Never throws; invalid inputs yield empty ranked and stats.
 *
 * Self-test expectations (curl):
 * 1) Normal: maxDistanceKm=300, limit=5 → outputCount=5, ranked by distanceKm ascending.
 * 2) Small radius: maxDistanceKm=1, limit=5 → outputCount may < 5, all distanceKm <= 1.
 * 3) Lon boundary: origin lon=179.9, candidate lon=-179.9 → distance small (haversine + normalized dedupe key).
 */

import { haversineDistanceKm, normalizeLon } from '@/lib/geo'
import type {
  CandidatePoint,
  LatLon,
  RankCandidatesStats,
  ScoredCandidate,
} from './types'

const DEFAULT_DEDUPE_PRECISION = 4
const DISTANCE_TIE_THRESHOLD_KM = 0.01

function roundTo(val: number, decimals: number): number {
  const f = 10 ** decimals
  return Math.round(val * f) / f
}

function dedupeKey(lat: number, lon: number, precision: number): string {
  const nLon = normalizeLon(lon)
  return `${roundTo(lat, precision)}:${roundTo(nLon, precision)}`
}

function isValidNumber(x: number): boolean {
  return typeof x === 'number' && Number.isFinite(x)
}

function isValidLatLon(o: LatLon): boolean {
  return isValidNumber(o.lat) && isValidNumber(o.lon)
}

export type RankCandidatesParams = {
  origin: LatLon
  candidates: CandidatePoint[]
  maxDistanceKm: number
  limit: number
  dedupePrecision?: number
}

export type RankCandidatesResult = {
  ranked: ScoredCandidate[]
  stats: RankCandidatesStats
}

export function rankCandidates(params: RankCandidatesParams): RankCandidatesResult {
  const {
    origin,
    candidates,
    maxDistanceKm,
    limit,
    dedupePrecision = DEFAULT_DEDUPE_PRECISION,
  } = params

  const stats: RankCandidatesStats = {
    inputCount: 0,
    dedupedCount: 0,
    inRangeCount: 0,
    outputCount: 0,
  }

  if (!isValidLatLon(origin) || maxDistanceKm <= 0 || limit <= 0) {
    return { ranked: [], stats }
  }

  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { ranked: [], stats }
  }

  const oLat = origin.lat
  const oLon = origin.lon

  const scored: ScoredCandidate[] = []
  for (const c of candidates) {
    if (!isValidNumber(c.lat) || !isValidNumber(c.lon)) continue
    let d: number
    try {
      d = haversineDistanceKm(oLat, oLon, c.lat, c.lon)
    } catch {
      continue
    }
    if (!Number.isFinite(d)) continue
    scored.push({
      lat: c.lat,
      lon: c.lon,
      ...(c.name !== undefined && { name: c.name }),
      ...(c.reason !== undefined && { reason: c.reason }),
      distanceKm: Math.round(d * 100) / 100,
    })
  }

  stats.inputCount = scored.length

  const byKey = new Map<string, ScoredCandidate>()
  for (const s of scored) {
    const key = dedupeKey(s.lat, s.lon, dedupePrecision)
    const existing = byKey.get(key)
    if (!existing || s.distanceKm < existing.distanceKm) {
      byKey.set(key, s)
    }
  }
  const deduped = Array.from(byKey.values())
  stats.dedupedCount = deduped.length

  const inRange = deduped.filter((s) => s.distanceKm <= maxDistanceKm)
  stats.inRangeCount = inRange.length

  inRange.sort((a, b) => {
    const d = a.distanceKm - b.distanceKm
    if (Math.abs(d) >= DISTANCE_TIE_THRESHOLD_KM) return d
    const aName = a.name ?? ''
    const bName = b.name ?? ''
    if (aName !== bName) return bName.localeCompare(aName)
    return (a.reason ?? '').localeCompare(b.reason ?? '')
  })

  const ranked = inRange.slice(0, limit)
  stats.outputCount = ranked.length

  return { ranked, stats }
}
