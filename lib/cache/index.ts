/**
 * Cache layer: memory TTL + in-flight dedupe. Swap for Redis by replacing impl.
 */

export { get, set, remove, clear, stats } from './memory'
export type { CacheEntry, CacheStats } from './memory'
export { getOrSetPromise, clearInflight } from './inflight'
