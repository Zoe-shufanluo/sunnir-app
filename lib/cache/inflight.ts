/**
 * In-flight dedupe: same key reuses one running Promise to avoid stampede.
 */

const inflight = new Map<string, Promise<unknown>>()

export async function getOrSetPromise<T>(
  key: string,
  fn: () => Promise<T>
): Promise<T> {
  const existing = inflight.get(key)
  if (existing) return existing as Promise<T>

  const p = fn().finally(() => {
    inflight.delete(key)
  })
  inflight.set(key, p)
  return p as Promise<T>
}

export function clearInflight(): void {
  inflight.clear()
}
