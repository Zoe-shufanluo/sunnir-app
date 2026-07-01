/**
 * In-memory TTL cache. Replaceable by Redis without changing callers.
 */

const MAX_SIZE_BEFORE_CLEAN = 500

export type CacheEntry<T = unknown> = {
  value: T
  expiresAt: number
  createdAt: number
}

export type CacheStats = {
  size: number
  hits: number
  misses: number
}

const store = new Map<string, CacheEntry>()
let hits = 0
let misses = 0

function pruneExpired(): void {
  const now = Date.now()
  for (const [k, v] of store.entries()) {
    if (v.expiresAt <= now) store.delete(k)
  }
}

function maybeClean(): void {
  if (store.size <= MAX_SIZE_BEFORE_CLEAN) return
  pruneExpired()
}

export function get<T>(key: string): CacheEntry<T> | null {
  const entry = store.get(key) as CacheEntry<T> | undefined
  if (!entry) {
    misses++
    return null
  }
  if (entry.expiresAt <= Date.now()) {
    store.delete(key)
    misses++
    return null
  }
  hits++
  return entry
}

export function set<T>(key: string, value: T, ttlMs: number): void {
  const now = Date.now()
  store.set(key, {
    value,
    expiresAt: now + ttlMs,
    createdAt: now,
  })
  maybeClean()
}

export function remove(key: string): void {
  store.delete(key)
}

export function clear(): void {
  store.clear()
  hits = 0
  misses = 0
}

export function stats(): CacheStats {
  return {
    size: store.size,
    hits,
    misses,
  }
}
