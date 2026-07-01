/**
 * Normalized weather types (provider-agnostic). Server-only.
 */

export type WeatherCondition =
  | 'clear'
  | 'partly_cloudy'
  | 'cloudy'
  | 'rain'
  | 'snow'
  | 'fog'
  | 'unknown'

export type NormalizedWeather = {
  provider: string
  observedAt: string
  temperatureC?: number
  cloudPct?: number
  precipMm?: number
  condition: WeatherCondition
  raw?: unknown
}

export type WeatherProvider = {
  readonly name: string
  fetchWeather(lat: number, lon: number, signal?: AbortSignal): Promise<NormalizedWeather | null>
}
