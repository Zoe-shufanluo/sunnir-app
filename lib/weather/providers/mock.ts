/**
 * Mock weather provider for development when API key is missing.
 */

import type { NormalizedWeather, WeatherProvider } from '../types'

const CONDITIONS: Array<NormalizedWeather['condition']> = [
  'clear',
  'partly_cloudy',
  'cloudy',
  'rain',
  'snow',
  'fog',
]

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!
}

export function createMockWeatherProvider(): WeatherProvider {
  return {
    name: 'mock',
    async fetchWeather(): Promise<NormalizedWeather | null> {
      return {
        provider: 'mock',
        observedAt: new Date().toISOString(),
        temperatureC: Math.round((10 + Math.random() * 20) * 10) / 10,
        cloudPct: Math.floor(Math.random() * 101),
        precipMm: Math.random() > 0.7 ? Math.round(Math.random() * 5 * 10) / 10 : undefined,
        condition: pick(CONDITIONS),
      }
    },
  }
}
