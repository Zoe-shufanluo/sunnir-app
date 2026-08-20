"use client";

import type {
  CuratedRecommendationState,
  RadiusOptionKm,
} from "@/src/lib/curatedRecommendation";

interface RecommendationStateMessageProps {
  state: CuratedRecommendationState;
  currentRadiusKm: RadiusOptionKm;
  suggestedRadiusKm?: RadiusOptionKm;
  onWidenRadius?: (radiusKm: RadiusOptionKm) => void;
  onRetry?: () => void;
}

/**
 * Renders the copy for each of the four curated recommendation states.
 * Never labels weather_unavailable as "not sunny".
 */
export function RecommendationStateMessage({
  state,
  currentRadiusKm,
  suggestedRadiusKm,
  onWidenRadius,
  onRetry,
}: RecommendationStateMessageProps) {
  if (state === "no_sunny_results") {
    return (
      <div className="rounded-xl border border-[#DDD1B8] bg-[#FDF6EC] px-4 py-3 text-sm text-[#5a4a2f]">
        <p className="font-semibold">No sunny spots found nearby right now.</p>
        <p className="mt-1 text-xs text-[#7a6a4f]">
          Weather looks less than sunny across your matches. See the best nearby alternatives below.
        </p>
      </div>
    );
  }

  if (state === "weather_unavailable") {
    return (
      <div className="rounded-xl border border-[#D8DFEA] bg-[#EDF1F7] px-4 py-3 text-sm text-[#2c3e50]">
        <p className="font-semibold">
          Weather data is temporarily unavailable for these places.
        </p>
        <p className="mt-1 text-xs text-[#5a6c7d]">
          We couldn&apos;t determine the current conditions. Please try again in a moment.
        </p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 rounded-full border border-[#2c3e50]/40 bg-white/80 px-3 py-1.5 text-xs font-medium text-[#2c3e50] transition-colors hover:bg-white focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  if (state === "no_candidates") {
    return (
      <div className="rounded-xl border border-[#DDD1B8] bg-[#FDF6EC] px-4 py-3 text-sm text-[#5a4a2f]">
        <p className="font-semibold">
          No matching places found within {currentRadiusKm} km.
        </p>
        {suggestedRadiusKm !== undefined && onWidenRadius ? (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => onWidenRadius(suggestedRadiusKm)}
              className="rounded-full bg-[#e67e22] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#d0691a] focus:outline-none focus:ring-2 focus:ring-[#e67e22]/50"
            >
              Try {suggestedRadiusKm} km instead
            </button>
          </div>
        ) : (
          <p className="mt-1 text-xs text-[#7a6a4f]">
            Try another place type.
          </p>
        )}
      </div>
    );
  }

  return null;
}
