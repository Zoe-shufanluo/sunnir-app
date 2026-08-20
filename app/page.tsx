"use client";

import { UserButton, useAuth } from "@clerk/nextjs";
import { MapPin, Sun } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CuratedRecommendationCard } from "@/app/components/CuratedRecommendationCard";
import { RecommendationFilters } from "@/app/components/RecommendationFilters";
import { RecommendationStateMessage } from "@/app/components/RecommendationStateMessage";
import { useGeolocation } from "@/src/hooks/useGeolocation";
import {
  fetchCuratedRecommendations,
  type CuratedRecommendationResponseData,
  type PublicFilterCategory,
  type RadiusOptionKm,
} from "@/src/lib/curatedRecommendation";

type FetchState = "idle" | "loading" | "loaded" | "error";

const DEFAULT_RADIUS: RadiusOptionKm = 5;
const DEFAULT_CATEGORY: PublicFilterCategory = "any";

// Presentation policy per Phase 6 spec.
const MAX_PRIMARY_DISPLAY = 3;
const MAX_FALLBACK_DURING_SUNNY = 2;
const MAX_FALLBACK_DURING_NO_SUNNY = 3;

export default function Home() {
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const { coords, loading: locLoading, error: locError, permission, retry: retryLocation } =
    useGeolocation();

  const [radiusKm, setRadiusKm] = useState<RadiusOptionKm>(DEFAULT_RADIUS);
  const [category, setCategory] = useState<PublicFilterCategory>(DEFAULT_CATEGORY);
  const [fetchState, setFetchState] = useState<FetchState>("idle");
  const [response, setResponse] = useState<CuratedRecommendationResponseData | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const activeRequest = useRef<AbortController | null>(null);

  const runSearch = useCallback(
    async (
      overrides?: {
        radiusKm?: RadiusOptionKm;
        category?: PublicFilterCategory;
      }
    ) => {
      if (!isSignedIn) {
        router.push("/sign-in");
        return;
      }
      if (!coords) {
        setErrorMessage("We need your location to find sunny places nearby.");
        setFetchState("error");
        return;
      }

      const effectiveRadius = overrides?.radiusKm ?? radiusKm;
      const effectiveCategory = overrides?.category ?? category;

      if (activeRequest.current) {
        activeRequest.current.abort();
      }
      const controller = new AbortController();
      activeRequest.current = controller;

      setHasSearched(true);
      setFetchState("loading");
      setErrorMessage(null);
      // Clear stale results while the new request is in flight per Phase 6 spec.
      setResponse(null);

      const result = await fetchCuratedRecommendations(
        {
          lat: coords.lat,
          lng: coords.lng,
          radiusKm: effectiveRadius,
          category: effectiveCategory,
        },
        { signal: controller.signal }
      );

      if (controller.signal.aborted) return;
      activeRequest.current = null;

      if (result.ok) {
        setResponse(result.data);
        setFetchState("loaded");
      } else if (result.code === "ABORTED") {
        // ignore
      } else {
        setErrorMessage(result.message);
        setFetchState("error");
      }
    },
    [isSignedIn, router, coords, radiusKm, category]
  );

  // Auto-refetch when filters change AFTER the first user-triggered search.
  useEffect(() => {
    if (!hasSearched) return;
    void runSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [radiusKm, category]);

  const handleWidenRadius = useCallback(
    (nextRadius: RadiusOptionKm) => {
      setRadiusKm(nextRadius);
      // useEffect above will trigger the fetch.
    },
    []
  );

  const handleRetry = useCallback(() => {
    void runSearch();
  }, [runSearch]);

  const isFound = fetchState === "loaded" && response?.state === "sunny_results";

  const locationText = locLoading
    ? "Locating you…"
    : coords
      ? `Located: ${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`
      : locError ?? "Waiting for location…";

  const primaryToShow =
    response?.state === "sunny_results"
      ? response.primary.slice(0, MAX_PRIMARY_DISPLAY)
      : [];

  const secondaryFallbackDuringSunny =
    response?.state === "sunny_results" &&
    response.primary.length < MAX_PRIMARY_DISPLAY
      ? response.fallback.slice(0, MAX_FALLBACK_DURING_SUNNY)
      : [];

  const noSunnyFallback =
    response?.state === "no_sunny_results"
      ? response.fallback.slice(0, MAX_FALLBACK_DURING_NO_SUNNY)
      : [];

  return (
    <div
      className="relative flex min-h-screen flex-col overflow-hidden transition-colors duration-700"
      style={{ backgroundColor: isFound ? "#F7C58E" : "#B0C4DE" }}
    >
      {/* Top-right auth */}
      <div className="absolute right-4 top-4 z-10 flex items-center gap-2">
        {isSignedIn ? (
          <UserButton afterSignOutUrl="/" />
        ) : (
          <Link
            href="/sign-in"
            className="rounded-full border border-white/40 bg-white/40 px-3 py-1.5 text-sm font-medium text-[#2c3e50] shadow-sm backdrop-blur-md transition-colors hover:bg-white/60 focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30"
          >
            Sign in
          </Link>
        )}
      </div>

      {/* Location permission banner */}
      {permission === "denied" && (
        <div
          className="relative z-10 mx-4 mt-4 rounded-xl border border-amber-200/80 bg-amber-50/95 px-4 py-3 shadow-sm backdrop-blur-sm"
          role="alert"
        >
          <p className="text-center text-sm font-medium text-amber-900">
            {locError ?? "Location permission is required to find sunny places."}
          </p>
          <div className="mt-3 flex justify-center">
            <button
              type="button"
              onClick={retryLocation}
              className="rounded-full bg-amber-500 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-400 focus:ring-offset-2"
            >
              Retry location
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="relative flex shrink-0 items-center justify-center gap-2 px-4 pt-14 pb-5">
        <MapPin className="h-5 w-5 text-[#2c3e50]" strokeWidth={2} aria-hidden />
        <span className="text-sm font-medium text-[#2c3e50]" aria-live="polite">
          {locationText}
        </span>
      </header>

      {/* Center: filters + big button OR results */}
      <main className="relative flex flex-1 flex-col items-center justify-start gap-6 px-6 pb-8">
        <div className="w-full max-w-md rounded-2xl border border-white/40 bg-white/40 px-4 py-4 shadow-sm backdrop-blur-md">
          <RecommendationFilters
            radiusKm={radiusKm}
            category={category}
            onRadiusChange={setRadiusKm}
            onCategoryChange={setCategory}
            disabled={fetchState === "loading"}
          />
        </div>

        {!hasSearched && (
          <button
            type="button"
            onClick={() => void runSearch()}
            disabled={fetchState === "loading" || locLoading || !coords}
            className="relative flex h-44 w-44 flex-col items-center justify-center rounded-full shadow-lg transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30 focus:ring-offset-2 disabled:pointer-events-none disabled:opacity-70"
            style={{ backgroundColor: "#C2D1E8" }}
            aria-label="Find sun"
          >
            <Sun className="h-16 w-16 text-[#e67e22]" strokeWidth={1.8} aria-hidden />
            <span className="mt-2 text-lg font-semibold text-[#2c3e50]">
              Find Sun
            </span>
          </button>
        )}

        {/* Results panel */}
        <section
          aria-live="polite"
          className="w-full max-w-md"
        >
          {fetchState === "loading" && (
            <div
              className="rounded-2xl border border-white/40 bg-white/50 px-4 py-4 text-center text-sm font-medium text-[#2c3e50] backdrop-blur-md"
              role="status"
            >
              <span className="inline-flex items-center gap-2">
                <span className="inline-block h-2 w-2 animate-ping rounded-full bg-[#e67e22]" />
                Finding sunny places…
              </span>
            </div>
          )}

          {fetchState === "error" && errorMessage && (
            <div
              className="rounded-2xl border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-800"
              role="alert"
            >
              <p className="font-medium">{errorMessage}</p>
              <div className="mt-2">
                <button
                  type="button"
                  onClick={handleRetry}
                  className="rounded-full border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-300"
                >
                  Try again
                </button>
              </div>
            </div>
          )}

          {fetchState === "loaded" && response && (
            <div className="space-y-4">
              {/* State-specific message (skipped for sunny_results) */}
              <RecommendationStateMessage
                state={response.state}
                currentRadiusKm={response.query.radiusKm}
                {...(response.suggestedRadiusKm !== undefined && {
                  suggestedRadiusKm: response.suggestedRadiusKm,
                })}
                onWidenRadius={handleWidenRadius}
                onRetry={handleRetry}
              />

              {/* Primary sunny results */}
              {response.state === "sunny_results" && primaryToShow.length > 0 && (
                <div className="space-y-3">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-[#2c3e50]/70">
                    Sunny spots for you
                  </h2>
                  {primaryToShow.map((p) => (
                    <CuratedRecommendationCard key={p.id} place={p} />
                  ))}
                </div>
              )}

              {/* Secondary "Other nearby options" during sunny_results */}
              {response.state === "sunny_results" &&
                secondaryFallbackDuringSunny.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-[#2c3e50]/70">
                      Other nearby options
                    </h2>
                    {secondaryFallbackDuringSunny.map((p) => (
                      <CuratedRecommendationCard key={p.id} place={p} />
                    ))}
                  </div>
                )}

              {/* Fallback list during no_sunny_results */}
              {response.state === "no_sunny_results" && noSunnyFallback.length > 0 && (
                <div className="space-y-3">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-[#2c3e50]/70">
                    Best nearby alternatives
                  </h2>
                  {noSunnyFallback.map((p) => (
                    <CuratedRecommendationCard key={p.id} place={p} />
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
