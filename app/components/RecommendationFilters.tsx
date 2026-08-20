"use client";

import {
  RADIUS_OPTIONS_KM,
  type PublicFilterCategory,
  type RadiusOptionKm,
} from "@/src/lib/curatedRecommendation";
import { CATEGORY_OPTIONS } from "@/src/lib/uiPlace";

interface RecommendationFiltersProps {
  radiusKm: RadiusOptionKm;
  category: PublicFilterCategory;
  onRadiusChange: (radiusKm: RadiusOptionKm) => void;
  onCategoryChange: (category: PublicFilterCategory) => void;
  disabled?: boolean;
}

export function RecommendationFilters({
  radiusKm,
  category,
  onRadiusChange,
  onCategoryChange,
  disabled = false,
}: RecommendationFiltersProps) {
  return (
    <div className="w-full space-y-4">
      <div>
        <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[#2c3e50]/70">
          Search radius
        </label>
        <div
          role="radiogroup"
          aria-label="Search radius"
          className="flex flex-wrap gap-2"
        >
          {RADIUS_OPTIONS_KM.map((r) => {
            const active = r === radiusKm;
            return (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onRadiusChange(r)}
                disabled={disabled}
                className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30 disabled:cursor-not-allowed disabled:opacity-60 ${
                  active
                    ? "border-[#2c3e50]/50 bg-[#2c3e50]/15 text-[#2c3e50]"
                    : "border-white/60 bg-white/50 text-[#2c3e50]/80 hover:bg-white/70"
                }`}
              >
                {r} km
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label
          htmlFor="category-select"
          className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[#2c3e50]/70"
        >
          Place type
        </label>
        <div
          role="radiogroup"
          aria-label="Place type"
          className="flex flex-wrap gap-2"
        >
          {CATEGORY_OPTIONS.map((opt) => {
            const active = opt.value === category;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onCategoryChange(opt.value)}
                disabled={disabled}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30 disabled:cursor-not-allowed disabled:opacity-60 ${
                  active
                    ? "border-[#2c3e50]/50 bg-[#2c3e50]/15 text-[#2c3e50]"
                    : "border-white/60 bg-white/50 text-[#2c3e50]/80 hover:bg-white/70"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
