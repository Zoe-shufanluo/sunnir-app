/**
 * Structured JSON logger. LOG_LEVEL env: debug|info|warn|error|silent.
 * Default: production = warn/error; development = info/warn/error.
 * Do not log exact lat/lon or full IP.
 */

const LEVELS = ['silent', 'error', 'warn', 'info', 'debug'] as const
type Level = (typeof LEVELS)[number]

function currentLevel(): Level {
  const env = process.env.LOG_LEVEL?.toLowerCase()?.trim()
  if (env && LEVELS.includes(env as Level)) return env as Level
  return process.env.NODE_ENV === 'production' ? 'warn' : 'info'
}

let levelCache: Level | null = null
function getLevel(): Level {
  if (levelCache == null) levelCache = currentLevel()
  return levelCache
}

function shouldLog(level: Level): boolean {
  const current = getLevel()
  return LEVELS.indexOf(level) <= LEVELS.indexOf(current)
}

function sanitize(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue
    if (k === 'lat' || k === 'lon' || k === 'ip') continue
    out[k] = v
  }
  return out
}

function write(level: string, event: string, requestId: string | undefined, fields: Record<string, unknown>): void {
  const payload = {
    level,
    event,
    requestId: requestId ?? undefined,
    ts: new Date().toISOString(),
    ...sanitize(fields),
  }
  const line = JSON.stringify(payload)
  if (level === 'error') console.error(line)
  else console.log(line)
}

export function logDebug(event: string, requestId: string | undefined, fields: Record<string, unknown> = {}): void {
  if (!shouldLog('debug')) return
  write('debug', event, requestId, fields)
}

export function logInfo(event: string, requestId: string | undefined, fields: Record<string, unknown> = {}): void {
  if (!shouldLog('info')) return
  write('info', event, requestId, fields)
}

export function logWarn(event: string, requestId: string | undefined, fields: Record<string, unknown> = {}): void {
  if (!shouldLog('warn')) return
  write('warn', event, requestId, fields)
}

export function logError(event: string, requestId: string | undefined, fields: Record<string, unknown> = {}): void {
  if (!shouldLog('error')) return
  write('error', event, requestId, fields)
}

export function resetLevelCache(): void {
  levelCache = null
}
