/**
 * Geospatial utilities: Haversine distance, destination point, and bounds helpers.
 * Handles lat/lon edge cases (poles, ±180 longitude).
 */

const EARTH_RADIUS_KM = 6371

/** Clamp latitude to [-90, 90]. */
export function clampLat(lat: number): number {
  return Math.max(-90, Math.min(90, lat))
}

/** Normalize longitude to [-180, 180]. */
export function normalizeLon(lon: number): number {
  let l = lon
  while (l > 180) l -= 360
  while (l < -180) l += 360
  return l
}

/**
 * Haversine distance between two points in km.
 */
export function haversineDistanceKm(
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number
): number {
  const φ1 = (aLat * Math.PI) / 180
  const φ2 = (bLat * Math.PI) / 180
  const Δφ = ((bLat - aLat) * Math.PI) / 180
  const Δλ = ((normalizeLon(bLon - aLon)) * Math.PI) / 180

  const a =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return EARTH_RADIUS_KM * c
}

/**
 * Compute destination point from (lat, lon) given bearing (degrees from North, clockwise)
 * and distance in km. Uses spherical Earth model.
 * Output lat/lon are clamped/normalized for poles and date line.
 */
export function destinationPoint(
  lat: number,
  lon: number,
  bearingDeg: number,
  distanceKm: number
): { lat: number; lon: number } {
  const φ1 = (lat * Math.PI) / 180
  const λ1 = (lon * Math.PI) / 180
  const θ = (bearingDeg * Math.PI) / 180
  const δ = distanceKm / EARTH_RADIUS_KM

  const φ2 = Math.asin(
    Math.min(
      1,
      Math.max(
        -1,
        Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ)
      )
    )
  )
  const λ2 =
    λ1 +
    Math.atan2(
      Math.sin(θ) * Math.sin(δ) * Math.cos(φ1),
      Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2)
    )

  const outLat = (φ2 * 180) / Math.PI
  const outLon = (λ2 * 180) / Math.PI
  return {
    lat: clampLat(outLat),
    lon: normalizeLon(outLon),
  }
}
