"use client";

import { ExternalLink, Sun } from "lucide-react";
import type { RecommendationPlaceDTO } from "@/src/lib/curatedRecommendation";
import {
  categoryLabel,
  conditionLabel,
  formatDistanceKm,
  formatTemperature,
  pickDisplayTags,
} from "@/src/lib/uiPlace";

interface CuratedRecommendationCardProps {
  place: RecommendationPlaceDTO;
}

export function CuratedRecommendationCard({ place }: CuratedRecommendationCardProps) {
  const tags = pickDisplayTags(place, 3);
  const weather = place.weather;
  const tempLabel = formatTemperature(weather?.temperatureC);
  const condLabel = weather ? conditionLabel(weather.condition, weather.cloudPct, weather.precipMm) : null;
  const sunScoreVisible = typeof place.sunScore === "number";

  return (
    <article className="rounded-xl border border-[#CCCCCC]/50 bg-white/60 px-4 py-3 shadow-sm backdrop-blur-sm transition-transform duration-200 hover:-translate-y-0.5">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-[#2c3e50] leading-tight break-words">
            {place.name}
          </h3>
          <p className="mt-0.5 text-xs text-[#5a6c7d] break-words">
            {categoryLabel(place.category)} · {formatDistanceKm(place.distanceKm)}
            {place.suburb ? ` · ${place.suburb}` : ""}
          </p>
        </div>
        {sunScoreVisible && (
          <div
            className="flex shrink-0 items-center gap-1 rounded-full bg-[#FDF2E1] px-2 py-1 text-xs font-semibold text-[#c26f1a]"
            aria-label={`Sun Score ${place.sunScore}`}
          >
            <Sun className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            <span>Sun Score {place.sunScore}</span>
          </div>
        )}
      </header>

      <p className="mt-2 text-sm text-[#5a6c7d]">
        {place.weatherStatus === "available" && condLabel ? (
          <>
            {condLabel}
            {tempLabel ? ` · ${tempLabel}` : ""}
          </>
        ) : (
          <span className="italic text-[#8a97a3]">Weather unavailable</span>
        )}
      </p>

      {place.shortDescription && (
        <p className="mt-2 text-sm text-[#2c3e50]/90 leading-snug">
          {place.shortDescription}
        </p>
      )}

      {tags.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Highlights">
          {tags.map((t) => (
            <li
              key={t}
              className="rounded-full bg-[#E8EEF7] px-2 py-0.5 text-xs font-medium text-[#3a4a5f]"
            >
              {t}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3">
        <a
          href={place.googleMapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#CCCCCC]/60 bg-white/80 px-3 py-1.5 text-xs font-medium text-[#2c3e50] transition-colors hover:bg-white focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30"
        >
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
          View on Google Maps
        </a>
      </div>
    </article>
  );
}
