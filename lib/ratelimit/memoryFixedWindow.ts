/**
 * Fixed-window rate limiter (in-memory). Clean expired windows on consume.
 */

import type { ConsumeResult, RateLimitStats } from './types'

type Window = { count: number; windowEndMs: number }

const store = new Map<string, Window>()
let allowedCount = 0
let blockedCount = 0

const DEFAULT_LIMIT = 30
const DEFAULT_WINDOW_MS = 60_000

function getLimit(): number {
  const v = process.env.RECOMMEND_RL_LIMIT
  if (v == null || v === '') return DEFAULT_LIMIT
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_LIMIT
}

function getWindowMs(): number {
  const v = process.env.RECOMMEND_RL_WINDOW_MS
  if (v == null || v === '') return DEFAULT_WINDOW_MS
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_WINDOW_MS
}

function pruneExpired(now: number, windowMs: number): void {
  for (const [k, w] of store.entries()) {
    if (w.windowEndMs <= now) store.delete(k)
  }
}

export function consume(
  key: string,
  cost: number = 1,
  limit?: number,
  windowMs?: number
): ConsumeResult {
  const lim = limit ?? getLimit()
  const winMs = windowMs ?? getWindowMs()
  const now = Date.now()
  pruneExpired(now, winMs)

  const windowStart = Math.floor(now / winMs) * winMs
  const windowEndMs = windowStart + winMs
  const existing = store.get(key)

  if (cost === 0) {
    if (!existing || existing.windowEndMs <= now) {
      return { allowed: true, remaining: lim, resetMs: windowEndMs, limit: lim, windowMs: winMs }
    }
    const remaining = Math.max(0, lim - existing.count)
    return {
      allowed: true,
      remaining,
      resetMs: existing.windowEndMs,
      limit: lim,
      windowMs: winMs,
    }
  }

  let count: number
  let currentWindowEnd: number

  if (existing && existing.windowEndMs > now) {
    count = existing.count + cost
    currentWindowEnd = existing.windowEndMs
  } else {
    count = cost
    currentWindowEnd = windowEndMs
  }

  store.set(key, { count, windowEndMs: currentWindowEnd })

  const allowed = count <= lim
  if (allowed) allowedCount++
  else blockedCount++

  const remaining = Math.max(0, lim - count)
  return {
    allowed,
    remaining,
    resetMs: currentWindowEnd,
    limit: lim,
    windowMs: winMs,
  }
}

export function stats(): RateLimitStats {
  return {
    size: store.size,
    allowed: allowedCount,
    blocked: blockedCount,
  }
}

export function clear(): void {
  store.clear()
  allowedCount = 0
  blockedCount = 0
}
