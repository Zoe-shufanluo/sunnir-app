/**
 * Rate limit types. Swap implementation for Redis/Upstash without changing callers.
 */

export type ConsumeResult = {
  allowed: boolean
  remaining: number
  resetMs: number
  limit: number
  windowMs: number
}

export type RateLimitKeyIdentity = {
  key: string
  keyType: 'ip' | 'user'
}

export type RateLimitMeta = {
  limit: number
  remaining: number
  resetMs: number
  keyType: 'ip' | 'user'
  windowMs: number
}

export type RateLimitStats = {
  size: number
  allowed: number
  blocked: number
}
