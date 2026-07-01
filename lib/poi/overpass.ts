/**
 * T12: Fetch nearby POI names from OpenStreetMap Overpass API (no key required).
 * Defensive: timeout, errors return [].
 */

const OVERPASS_ENDPOINT = 'https://overpass-api.de/api/interpreter'
const DEFAULT_TIMEOUT_MS = 2000
const DEFAULT_RADIUS_METERS = 2500

function buildQuery(lat: number, lon: number, radiusMeters: number): string {
  const r = Math.min(radiusMeters, 5000)
  return `
[out:json][timeout:5];
(
  node(around:${r},${lat},${lon})["natural"="beach"];
  node(around:${r},${lat},${lon})["leisure"="park"];
  node(around:${r},${lat},${lon})["tourism"="viewpoint"];
  node(around:${r},${lat},${lon})["tourism"="attraction"];
);
out body;
`
}

type OverpassElement = {
  type?: string
  tags?: { name?: string; [k: string]: unknown }
}

type OverpassResponse = {
  elements?: OverpassElement[]
}

export async function fetchNearbyHighlights(
  lat: number,
  lon: number,
  radiusMeters: number = DEFAULT_RADIUS_METERS
): Promise<string[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS)
  try {
    const query = buildQuery(lat, lon, radiusMeters)
    const res = await fetch(OVERPASS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    })
    clearTimeout(timer)
    if (!res.ok) return []
    const data = (await res.json()) as OverpassResponse
    const elements = data.elements ?? []
    const names: string[] = []
    const seen = new Set<string>()
    for (const el of elements) {
      const name = el.tags?.name?.trim()
      if (name && !seen.has(name)) {
        seen.add(name)
        names.push(name)
        if (names.length >= 3) break
      }
    }
    return names
  } catch {
    clearTimeout(timer)
    return []
  }
}
