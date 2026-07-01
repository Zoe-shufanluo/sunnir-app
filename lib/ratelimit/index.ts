/**
 * Rate limit for recommend API. Memory impl; replace with Redis/Upstash by swapping impl.
 */

import type { ConsumeResult, RateLimitKeyIdentity } from './types'
import { consume as consumeMemory, stats, clear } from './memoryFixedWindow'

export type { ConsumeResult, RateLimitMeta, RateLimitStats } from './types'
export { stats, clear }

const PREFIX_IP = 'rec:ip:'
const PREFIX_USER = 'rec:user:'

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded?.trim()) {
    const first = forwarded.split(',')[0]?.trim()
    if (first) return first
  }
  const real = request.headers.get('x-real-ip')?.trim()
  if (real) return real
  const req = request as Request & { ip?: string }
  if (req.ip) return req.ip
  return 'unknown'
}

export function getRecommendRateLimitKey(
  request: Request,
  userId?: string | null
): RateLimitKeyIdentity {
  if (userId?.trim()) {
    return { key: PREFIX_USER + userId.trim(), keyType: 'user' }
  }
  const ip = getClientIp(request)
  return { key: PREFIX_IP + ip, keyType: 'ip' }
}

export function consumeRecommendRateLimit(
  identity: RateLimitKeyIdentity,
  cost: number
): ConsumeResult {
  return consumeMemory(identity.key, cost)
}
