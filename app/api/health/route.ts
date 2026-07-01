/**
 * GET /api/health — Health check. Same unified structure as /api/recommend.
 *
 * Curl:
 *   curl http://localhost:3000/api/health
 * → 200, success=true, data.status=ok, data.dependencies (weatherProvider, weatherProviderKeyPresent, cache, ratelimit),
 *   response header x-request-id. LOG_LEVEL / NODE_ENV: same as recommend (production = warn/error only).
 */

import { NextRequest } from 'next/server'
import { getRequestId } from '@/lib/apiResponse'
import { successResponse } from '@/lib/apiResponse'
import { getWeatherProvider } from '@/lib/weather'

export async function GET(request: NextRequest) {
  const start = Date.now()
  const requestId = getRequestId(request)

  let weatherProviderName = 'unknown'
  let weatherProviderKeyPresent = false
  try {
    const p = getWeatherProvider()
    weatherProviderName = p.name
    weatherProviderKeyPresent = !!process.env.OPENWEATHER_API_KEY?.trim()
  } catch {
    weatherProviderName = 'unconfigured'
  }

  const data = {
    status: 'ok' as const,
    service: 'SunNIr',
    env: process.env.NODE_ENV ?? 'development',
    version: process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.NEXT_PUBLIC_APP_VERSION ?? undefined,
    time: new Date().toISOString(),
    dependencies: {
      weatherProvider: weatherProviderName,
      weatherProviderKeyPresent,
      cache: 'memory',
      ratelimit: 'memory',
    },
  }

  const tookMs = Date.now() - start
  return successResponse(request, data, tookMs)
}
