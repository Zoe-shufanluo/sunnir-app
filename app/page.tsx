"use client";

import { UserButton } from "@clerk/nextjs";
import { MapPin, Settings, Sun } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { useGeolocation } from "@/src/hooks/useGeolocation";
import {
  type CommuteMode,
  useUserPreferences,
} from "@/src/hooks/useUserPreferences";
import {
  formatDecisionLine,
  formatExplainLine,
  type UIWeather,
} from "@/src/lib/uiWeather";

type ButtonState = "idle" | "searching" | "found";

export type RecommendedPlace = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  distanceKm: number;
  weather: string;
  /** For T11 decision/explain lines */
  temperatureC?: number;
  condition?: string;
  cloudPct?: number;
  precipMm?: number;
  /** T12: nearby POI highlight */
  highlight?: string;
  /** When present, use instead of building from lat/lng (from API navigationUrls) */
  googleUrl?: string;
  amapUrl?: string;
};

const COMMUTE_LABELS: Record<CommuteMode, string> = {
  walk: "步行",
  bike: "骑行",
  drive: "驾车",
  transit: "公交",
};

/** Map API recommendation candidate to UI place. Uses weather.raw.name when available for display name. */
function candidateToPlace(
  c: {
    lat: number;
    lon: number;
    distanceKm: number;
    reason: string;
    sunnyReason: string;
    weather?: {
      raw?: { name?: string };
      temperatureC?: number;
      condition?: string;
      cloudPct?: number;
      precipMm?: number;
    };
    highlight?: string;
    navigationUrls?: { google: string; amap: string };
  },
  index: number
): RecommendedPlace {
  const name = c.weather?.raw?.name ?? c.reason ?? `推荐 ${c.distanceKm.toFixed(1)} km`;
  return {
    id: `rec-${index}-${c.lat.toFixed(4)}-${c.lon.toFixed(4)}`,
    name,
    lat: c.lat,
    lng: c.lon,
    distanceKm: c.distanceKm,
    weather: c.sunnyReason || "—",
    temperatureC: c.weather?.temperatureC,
    condition: c.weather?.condition,
    cloudPct: c.weather?.cloudPct,
    precipMm: c.weather?.precipMm,
    highlight: c.highlight,
    googleUrl: c.navigationUrls?.google,
    amapUrl: c.navigationUrls?.amap,
  };
}

function buildGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

function buildAmapUrl(lng: number, lat: number, placeName: string): string {
  const encoded = encodeURIComponent(placeName);
  return `https://uri.amap.com/navigation?to=${lng},${lat},${encoded}&mode=car&policy=1`;
}

export default function Home() {
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const { coords, loading, error, permission, retry } = useGeolocation();
  const {
    preferences,
    setMaxDistance,
    toggleCommuteMode,
    resetPreferences,
    ready,
  } = useUserPreferences();
  const [buttonState, setButtonState] = useState<ButtonState>("idle");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [recommendedPlaces, setRecommendedPlaces] = useState<RecommendedPlace[]>([]);
  const [apiError, setApiError] = useState<string | null>(null);

  const handleFindSun = useCallback(async () => {
    if (buttonState !== "idle") return;
    if (!isSignedIn) {
      router.push("/sign-in");
      return;
    }
    if (!coords) {
      setApiError("请先允许定位后再试");
      return;
    }
    setApiError(null);
    setButtonState("searching");
    setRecommendedPlaces([]);

    const transportMode = preferences.commuteModes[0] ?? "walk";
    const body = {
      lat: coords.lat,
      lon: coords.lng,
      maxDistanceKm: preferences.maxDistanceKm,
      transportMode,
      limit: 5,
      sunnyOnly: true,
      sunnyLimit: 3,
    };

    try {
      const res = await fetch("/api/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();

      if (!res.ok) {
        const msg = json?.error?.message ?? json?.message ?? `请求失败 (${res.status})`;
        setApiError(msg);
        setButtonState("idle");
        return;
      }

      if (!json.success || json.data == null) {
        setApiError("未返回推荐数据");
        setButtonState("idle");
        return;
      }

      const rec = json.data.recommendation;
      if (!rec) {
        setApiError("响应格式异常");
        setButtonState("idle");
        return;
      }

      const list: RecommendedPlace[] = [];
      if (rec.best) list.push(candidateToPlace(rec.best, 0));
      rec.alternatives?.forEach((c: Parameters<typeof candidateToPlace>[0], i: number) => {
        list.push(candidateToPlace(c, i + 1));
      });
      setRecommendedPlaces(list);
      setButtonState("found");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "网络或请求异常";
      setApiError(msg);
      setButtonState("idle");
    }
  }, [buttonState, isSignedIn, router, coords, preferences.maxDistanceKm, preferences.commuteModes]);

  const isFound = buttonState === "found";

  const locationText = loading
    ? "正在获取位置…"
    : coords
      ? `已定位：${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`
      : error ?? "定位中…";

  return (
    <div
      className="relative flex min-h-screen flex-col overflow-hidden transition-colors duration-700"
      style={{
        backgroundColor: isFound ? "#F7C58E" : "#B0C4DE",
      }}
    >
      {permission === "denied" && (
        <div
          className="relative z-10 mx-4 mt-4 rounded-xl border border-amber-200/80 bg-amber-50/95 px-4 py-3 shadow-sm backdrop-blur-sm"
          role="alert"
        >
          <p className="text-center text-sm font-medium text-amber-900">
            需要定位权限才能寻找阳光
          </p>
          <div className="mt-3 flex justify-center">
            <button
              type="button"
              onClick={retry}
              className="rounded-full bg-amber-500 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-400 focus:ring-offset-2"
            >
              重新授权
            </button>
          </div>
        </div>
      )}

      <header className="relative flex shrink-0 items-center justify-center gap-2 px-4 pt-14 pb-5">
        <MapPin className="h-5 w-5 text-[#2c3e50]" strokeWidth={2} aria-hidden />
        <span className="text-sm font-medium text-[#2c3e50]" aria-live="polite">
          {locationText}
        </span>
      </header>

      <main className="relative flex flex-1 flex-col items-center justify-center px-6">
        <button
          type="button"
          onClick={handleFindSun}
          disabled={buttonState === "searching"}
          className="relative flex h-48 w-48 flex-col items-center justify-center rounded-full shadow-lg transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30 focus:ring-offset-2 disabled:pointer-events-none disabled:opacity-80"
          style={{
            backgroundColor: isFound ? "#FAE0B5" : "#C2D1E8",
          }}
          aria-busy={buttonState === "searching"}
          aria-label={buttonState === "searching" ? "正在寻找阳光" : "去晒晒"}
        >
          <Sun className="h-20 w-20 text-[#e67e22]" strokeWidth={1.8} aria-hidden />
          <span className="mt-2 text-xl font-semibold text-[#2c3e50]">去晒晒</span>
        </button>
      </main>

      <footer className="relative shrink-0 px-4 pb-12 pt-6">
        <div
          className="mx-auto max-w-md rounded-2xl border border-white/40 bg-white/40 px-5 py-4 backdrop-blur-md"
          role="status"
          aria-live="polite"
        >
          {buttonState === "idle" && (
            <>
              {apiError && (
                <p className="mb-2 text-center text-sm font-medium text-red-600" role="alert">
                  {apiError}
                </p>
              )}
              <p className="text-center text-sm text-[#2c3e50]">点击「去晒晒」提示</p>
            </>
          )}
          {buttonState === "searching" && (
            <p className="flex items-center justify-center gap-2 text-sm font-medium text-[#2c3e50]">
              <span className="inline-block h-2 w-2 animate-ping rounded-full bg-[#e67e22]" />
              正在寻找最近阳光
            </p>
          )}
          {buttonState === "found" && (
            <div className="space-y-3">
              {recommendedPlaces.length === 0 ? (
                <p className="text-center text-sm text-[#2c3e50]">暂无推荐</p>
              ) : (
                recommendedPlaces.map((place) => {
                  const uiWeather: UIWeather = place.condition != null || place.temperatureC != null || place.cloudPct != null || place.precipMm != null
                    ? {
                        temperatureC: place.temperatureC,
                        condition: place.condition,
                        cloudPct: place.cloudPct,
                        precipMm: place.precipMm,
                      }
                    : null;
                  return (
                  <div
                    key={`${place.lat.toFixed(6)}_${place.lng.toFixed(6)}`}
                    className="rounded-xl border border-[#CCCCCC]/50 bg-white/50 px-4 py-3 shadow-sm backdrop-blur-sm transition-transform duration-200 hover:-translate-y-0.5"
                  >
                    <p className="font-semibold text-[#2c3e50]">{place.name}</p>
                    <p className="mt-0.5 text-sm text-[#5a6c7d]">
                      {formatDecisionLine(place.distanceKm, uiWeather)}
                    </p>
                    <p className="text-sm text-[#5a6c7d]">
                      {formatExplainLine(uiWeather)}
                    </p>
                    {place.highlight && (
                      <p className="mt-0.5 text-sm text-[#2c3e50]/90">
                        附近亮点：{place.highlight}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <a
                        href={place.googleUrl ?? buildGoogleMapsUrl(place.lat, place.lng)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border border-[#CCCCCC]/60 bg-white/70 px-3 py-1.5 text-xs font-medium text-[#2c3e50] transition-colors hover:bg-white focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30"
                      >
                        Google Maps
                      </a>
                      <a
                        href={place.amapUrl ?? buildAmapUrl(place.lng, place.lat, place.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border border-[#CCCCCC]/60 bg-white/70 px-3 py-1.5 text-xs font-medium text-[#2c3e50] transition-colors hover:bg-white focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30"
                      >
                        高德导航
                      </a>
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </footer>

      <div className="absolute right-4 top-4 z-10 flex items-center gap-2">
        {isSignedIn ? (
          <UserButton afterSignOutUrl="/" />
        ) : (
          <Link
            href="/sign-in"
            className="rounded-full border border-white/40 bg-white/40 px-3 py-1.5 text-sm font-medium text-[#2c3e50] shadow-sm backdrop-blur-md transition-colors hover:bg-white/60 focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30"
          >
            登录
          </Link>
        )}
        <button
          type="button"
          onClick={() => setSettingsOpen((o) => !o)}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-white/40 bg-white/40 text-[#2c3e50] shadow-sm backdrop-blur-md transition-colors hover:bg-white/60 focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30"
          aria-expanded={settingsOpen}
          aria-label="设置"
        >
          <Settings className="h-4 w-4" strokeWidth={2} />
        </button>
        {ready && settingsOpen && (
          <div
            className="absolute right-0 top-12 w-64 rounded-xl border border-white/40 bg-white/60 px-4 py-3 shadow-lg backdrop-blur-md"
            role="dialog"
            aria-label="偏好设置"
          >
            <p className="mb-3 text-xs font-medium text-[#2c3e50]/80">开发设置</p>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-[#2c3e50]">
                  最大距离 (km)
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={preferences.maxDistanceKm}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (!Number.isNaN(v)) setMaxDistance(v);
                  }}
                  className="w-full rounded-lg border border-white/60 bg-white/50 px-2 py-1.5 text-sm text-[#2c3e50] focus:border-[#2c3e50]/40 focus:outline-none"
                />
              </div>
              <div>
                <span className="mb-1 block text-xs text-[#2c3e50]">通勤方式</span>
                <div className="flex flex-wrap gap-2">
                  {(["walk", "bike", "drive", "transit"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => toggleCommuteMode(mode)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30 ${
                        preferences.commuteModes.includes(mode)
                          ? "border-[#2c3e50]/40 bg-[#2c3e50]/15 text-[#2c3e50]"
                          : "border-white/60 bg-white/40 text-[#2c3e50]/70 hover:bg-white/60"
                      }`}
                    >
                      {COMMUTE_LABELS[mode]}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={resetPreferences}
                className="w-full rounded-lg border border-white/60 bg-white/40 py-1.5 text-xs font-medium text-[#2c3e50] transition-colors hover:bg-white/60 focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30"
              >
                重置
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
