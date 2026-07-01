/**
 * T11: UI formatters for recommendation cards (decision / explain / sun score).
 * Uses normalized weather shape from API; no secrets, client-safe.
 */

export type UIWeather = {
  temperatureC?: number;
  condition?: string;
  cloudPct?: number;
  precipMm?: number;
} | null;

/** Friendly label for condition + optional cloud/precip. */
export function getConditionLabel(
  condition: string,
  cloudPct?: number,
  precipMm?: number
): string {
  if (precipMm != null && precipMm > 0) {
    if (precipMm < 2) return "小雨";
    return "有雨";
  }
  switch (condition) {
    case "clear":
      return "晴空";
    case "partly_cloudy":
      return cloudPct != null && cloudPct <= 30 ? "少云" : "多云";
    case "cloudy":
      return "多云";
    case "rain":
      return "有雨";
    case "snow":
      return "有雪";
    case "fog":
      return "有雾";
    default:
      return "—";
  }
}

/** Line 1: e.g. "10 km · 晴空 · 体感 20°C" */
export function formatDecisionLine(
  distanceKm: number,
  weather: UIWeather
): string {
  const dist =
    distanceKm < 100
      ? String(Math.round(distanceKm))
      : distanceKm.toFixed(1);
  if (!weather) {
    return `${dist} km · 暂无天气 · --`;
  }
  const label = getConditionLabel(
    weather.condition ?? "unknown",
    weather.cloudPct,
    weather.precipMm
  );
  const temp =
    weather.temperatureC != null
      ? String(Math.round(weather.temperatureC))
      : "--";
  return `${dist} km · ${label} · 体感 ${temp}°C`;
}

/** MVP sun score 0–100 and reason string for explain line. */
export function computeSunScore(weather: UIWeather): {
  score: number | null;
  reason: string;
} {
  if (!weather) {
    return { score: null, reason: "暂无天气" };
  }
  let score = 100;
  score -= (weather.cloudPct ?? 0) * 1.0;
  if (weather.precipMm != null && weather.precipMm > 0) {
    score -= Math.min(60, weather.precipMm * 20);
  }
  const cond = weather.condition ?? "";
  if (cond !== "clear" && cond !== "partly_cloudy") {
    score -= 20;
  }
  score = Math.max(0, Math.min(100, Math.round(score)));
  const label = getConditionLabel(
    weather.condition ?? "unknown",
    weather.cloudPct,
    weather.precipMm
  );
  const pct = weather.cloudPct != null ? `${Math.round(weather.cloudPct)}%` : "—";
  const reason = `${label} ${pct}`;
  return { score, reason };
}

/** Line 2: e.g. "阳光评分 92/100（少云 0%）" */
export function formatExplainLine(weather: UIWeather): string {
  const { score, reason } = computeSunScore(weather);
  if (score === null) {
    return "阳光评分 --（暂无天气）";
  }
  return `阳光评分 ${score}/100（${reason}）`;
}
