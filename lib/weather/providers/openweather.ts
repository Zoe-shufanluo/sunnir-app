/**
 * OpenWeather Current Weather API provider.
 * https://api.openweathermap.org/data/2.5/weather?lat={lat}&lon={lon}&appid={key}&units=metric
 */

import type { NormalizedWeather, WeatherCondition, WeatherProvider } from '../types'

const BASE = 'https://api.openweathermap.org/data/2.5/weather'

function conditionFromId(id: number): WeatherCondition {
  if (id === 800) return 'clear'
  if (id === 801 || id === 802) return 'partly_cloudy'
  if (id === 803 || id === 804) return 'cloudy'
  if (id >= 200 && id < 300) return 'rain'
  if (id >= 300 && id < 400) return 'rain'
  if (id >= 500 && id < 600) return 'rain'
  if (id >= 600 && id < 700) return 'snow'
  if (id >= 700 && id < 800) return 'fog'
  return 'unknown'
}

export function createOpenWeatherProvider(apiKey: string): WeatherProvider {
  return {
    name: 'openweather',
    async fetchWeather(lat: number, lon: number, signal?: AbortSignal): Promise<NormalizedWeather | null> {
      const url = `${BASE}?lat=${lat}&lon=${lon}&appid=${apiKey}&units=metric`
      const res = await fetch(url, { signal })
      if (!res.ok) return null
      const data = (await res.json()) as {
        main?: { temp?: number }
        clouds?: { all?: number }
        weather?: Array<{ id?: number }>
        dt?: number
        rain?: { '1h'?: number }
        snow?: { '1h'?: number }
      }
      const temp = data.main?.temp
      const cloudPct = data.clouds?.all
      const id = data.weather?.[0]?.id ?? 0
      const condition = conditionFromId(id)
      const rainMm = data.rain?.['1h'] ?? 0
      const snowMm = data.snow?.['1h'] ?? 0
      const precipMm = rainMm + snowMm > 0 ? rainMm + snowMm : undefined
      const observedAt = data.dt
        ? new Date(data.dt * 1000).toISOString()
        : new Date().toISOString()
      return {
        provider: 'openweather',
        observedAt,
        temperatureC: temp != null ? Math.round(temp * 10) / 10 : undefined,
        cloudPct: cloudPct != null ? Math.min(100, Math.max(0, cloudPct)) : undefined,
        precipMm: precipMm != null && precipMm > 0 ? Math.round(precipMm * 10) / 10 : undefined,
        condition,
        raw: process.env.NODE_ENV === 'development' ? data : undefined,
      }
    },
  }
}
