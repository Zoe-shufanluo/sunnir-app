/**
 * Weather provider factory and batch fetch with concurrency + timeout. Server-only.
 */

import type { NormalizedWeather, WeatherProvider } from './types'
import { createMockWeatherProvider } from './providers/mock'
import { createOpenWeatherProvider } from './providers/openweather'

const ENV_KEY = 'OPENWEATHER_API_KEY'
const FETCH_TIMEOUT_MS = 7000
const CONCURRENCY = 5

let cachedProvider: WeatherProvider | null = null

function getProviderFromEnv(): WeatherProvider {
  const key = process.env[ENV_KEY]?.trim()
  if (process.env.NODE_ENV === 'development') {
    // Server-side only: check in terminal when POST /api/recommend runs (browser cannot see OPENWEATHER_API_KEY)
    console.log('OPENWEATHER_API_KEY exists:', !!key)
  }
  if (key) {
    return createOpenWeatherProvider(key)
  }
  if (process.env.NODE_ENV === 'development') {
    return createMockWeatherProvider()
  }
  throw new Error('CONFIG_ERROR: OPENWEATHER_API_KEY is required in production')
}

export function getWeatherProvider(): WeatherProvider {
  if (!cachedProvider) {
    cachedProvider = getProviderFromEnv()
  }
  return cachedProvider
}

export function resetWeatherProvider(): void {
  cachedProvider = null
}

/**
 * Fetch weather for one point with timeout. Returns null on any failure.
 */
export async function fetchNormalizedWeather(
  provider: WeatherProvider,
  lat: number,
  lon: number,
  timeoutMs: number = FETCH_TIMEOUT_MS
): Promise<NormalizedWeather | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const result = await provider.fetchWeather(lat, lon, controller.signal)
    return result
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Run at most `concurrency` promises at a time.
 */
async function runPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = []
  let index = 0
  async function worker(): Promise<void> {
    while (index < items.length) {
      const i = index++
      results[i] = await fn(items[i]!)
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  await Promise.all(workers)
  return results
}

export type WeatherFetchResult = {
  weather: NormalizedWeather | null
  error?: string
}

export type FetchWeatherForCandidatesOptions = {
  provider: WeatherProvider
  timeoutMs?: number
  concurrency?: number
}

export type FetchWeatherForCandidatesResult = {
  results: WeatherFetchResult[]
  stats: { requested: number; succeeded: number; failed: number; tookMs: number }
}

/**
 * Fetch weather for each candidate (lat, lon). Concurrency-limited; single failure does not throw.
 */
export async function fetchWeatherForCandidates(
  candidates: Array<{ lat: number; lon: number }>,
  options: FetchWeatherForCandidatesOptions
): Promise<FetchWeatherForCandidatesResult> {
  const {
    provider,
    timeoutMs = FETCH_TIMEOUT_MS,
    concurrency = CONCURRENCY,
  } = options
  const start = Date.now()
  const results = await runPool(candidates, concurrency, async (c) => {
    try {
      const w = await fetchNormalizedWeather(provider, c.lat, c.lon, timeoutMs)
      return { weather: w } as WeatherFetchResult
    } catch (e) {
      return {
        weather: null,
        error: e instanceof Error ? e.message : 'fetch_failed',
      } as WeatherFetchResult
    }
  })
  const succeeded = results.filter((r) => r.weather != null).length
  const failed = results.length - succeeded
  const tookMs = Date.now() - start
  return {
    results,
    stats: {
      requested: results.length,
      succeeded,
      failed,
      tookMs,
    },
  }
}

export { evaluateSunny, getSunnyCriteriaFromEnv } from './sunny'
export type { SunnyCriteria, SunnyEvaluation } from './sunny'
