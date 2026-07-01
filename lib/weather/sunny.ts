/**
 * Sunny evaluation: pure function over NormalizedWeather only. No provider-specific fields.
 */

import type { NormalizedWeather } from './types'

export type SunnyCriteria = {
  cloudPctMax: number
  precipMmMax: number
  allowedConditions: string[]
}

const DEFAULT_CRITERIA: SunnyCriteria = {
  cloudPctMax: 30,
  precipMmMax: 0,
  allowedConditions: ['clear', 'partly_cloudy'],
}

const ENV_CLOUD = 'SUNNY_CLOUD_PCT_MAX'
const ENV_PRECIP = 'SUNNY_PRECIP_MM_MAX'
const ENV_CONDITIONS = 'SUNNY_ALLOWED_CONDITIONS'

function parseNumberEnv(key: string, fallback: number): number {
  const v = process.env[key]
  if (v === undefined || v === '') return fallback
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function parseConditionsEnv(key: string, fallback: string[]): string[] {
  const v = process.env[key]
  if (v === undefined || v === '') return fallback
  const list = v.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  return list.length > 0 ? list : fallback
}

export function getSunnyCriteriaFromEnv(): SunnyCriteria {
  return {
    cloudPctMax: parseNumberEnv(ENV_CLOUD, DEFAULT_CRITERIA.cloudPctMax),
    precipMmMax: parseNumberEnv(ENV_PRECIP, DEFAULT_CRITERIA.precipMmMax),
    allowedConditions: parseConditionsEnv(
      ENV_CONDITIONS,
      DEFAULT_CRITERIA.allowedConditions
    ),
  }
}

export type SunnyEvaluation = {
  isSunny: boolean | null
  reason: string
  criteria: {
    cloudPctMax: number
    precipMmMax: number
    allowedConditions: string[]
  }
}

export function evaluateSunny(
  weather: NormalizedWeather | null,
  opts?: Partial<SunnyCriteria>
): SunnyEvaluation {
  const base = getSunnyCriteriaFromEnv()
  const criteria: SunnyCriteria = {
    cloudPctMax: opts?.cloudPctMax ?? base.cloudPctMax,
    precipMmMax: opts?.precipMmMax ?? base.precipMmMax,
    allowedConditions:
      opts?.allowedConditions && opts.allowedConditions.length > 0
        ? opts.allowedConditions
        : base.allowedConditions,
  }

  if (weather == null) {
    return {
      isSunny: null,
      reason: 'no_weather',
      criteria,
    }
  }

  const { condition, cloudPct, precipMm } = weather
  const cond = (condition ?? 'unknown').toLowerCase()

  if (precipMm != null && precipMm > criteria.precipMmMax) {
    return {
      isSunny: false,
      reason: `precipMm=${precipMm}>${criteria.precipMmMax}`,
      criteria,
    }
  }

  if (!criteria.allowedConditions.includes(cond)) {
    return {
      isSunny: false,
      reason: cond === 'unknown' ? 'condition=unknown' : `condition=${cond}`,
      criteria,
    }
  }

  if (cloudPct != null) {
    if (cloudPct > criteria.cloudPctMax) {
      return {
        isSunny: false,
        reason: `cloudPct=${cloudPct}>${criteria.cloudPctMax}`,
        criteria,
      }
    }
    return {
      isSunny: true,
      reason: `cloudPct<=${criteria.cloudPctMax}`,
      criteria,
    }
  }

  return {
    isSunny: true,
    reason: `condition=${cond}_no_cloudPct`,
    criteria,
  }
}
