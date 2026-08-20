/**
 * Small UI helpers for rendering curated places.
 * Pure functions only — safe to import from client components.
 */

import type { PublicFilterCategory } from "./curatedRecommendation";

// -----------------------------------------------------------------------------
// Categories (filter UI labels ↔ API values)
// -----------------------------------------------------------------------------

export interface CategoryOption {
  value: PublicFilterCategory;
  label: string;
}

export const CATEGORY_OPTIONS: CategoryOption[] = [
  { value: "any", label: "Any" },
  { value: "beach", label: "Beaches" },
  { value: "park", label: "Parks" },
  { value: "walk", label: "Walks" },
  { value: "viewpoint", label: "Viewpoints" },
  { value: "cafe", label: "Cafés" },
  { value: "shop", label: "Shops" },
  { value: "hidden_gem", label: "Hidden Gems" },
];

/** Titlecase label for a single API category value (used on cards). */
export function categoryLabel(value: string): string {
  const opt = CATEGORY_OPTIONS.find((c) => c.value === value);
  if (opt) return opt.label;
  // Fallback for underscore-separated values coming from the data layer.
  return humanizeTag(value);
}

// -----------------------------------------------------------------------------
// Tags
// -----------------------------------------------------------------------------

/** "getting_sun" -> "Getting sun". Never used for user secrets — data-only. */
export function humanizeTag(raw: string): string {
  if (!raw) return raw;
  const spaced = raw.replace(/_/g, " ").trim();
  if (!spaced) return spaced;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Pick up to `max` compact display tags from a place. We prefer diversity
 * across vibe / bestFor / bestTime so cards stay compact but informative.
 */
export function pickDisplayTags(
  place: {
    bestFor?: readonly string[];
    vibe?: readonly string[];
    bestTime?: readonly string[];
  },
  max: number = 3
): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();

  const push = (tag: string | undefined) => {
    if (!tag) return;
    const humanized = humanizeTag(tag);
    const key = humanized.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    tags.push(humanized);
  };

  push(place.vibe?.[0]);
  push(place.bestFor?.[0]);
  push(place.bestTime?.[0]);

  // If we still have room, top up from bestFor / vibe.
  let i = 1;
  while (tags.length < max && (place.bestFor?.[i] || place.vibe?.[i])) {
    push(place.bestFor?.[i]);
    if (tags.length < max) push(place.vibe?.[i]);
    i += 1;
  }

  return tags.slice(0, max);
}

// -----------------------------------------------------------------------------
// Weather
// -----------------------------------------------------------------------------

/**
 * Friendly English label for the small set of weather conditions actually
 * emitted by the curated DTO. We intentionally never expose raw OpenWeather
 * condition IDs.
 */
export function conditionLabel(
  condition: string | undefined,
  cloudPct?: number,
  precipMm?: number
): string {
  if (precipMm != null && precipMm > 0) {
    if (precipMm < 2) return "Light rain";
    return "Rainy";
  }
  switch (condition) {
    case "clear":
      return "Clear";
    case "partly_cloudy":
      return cloudPct != null && cloudPct <= 30 ? "Mostly clear" : "Partly cloudy";
    case "cloudy":
      return "Cloudy";
    case "rain":
      return "Rainy";
    case "snow":
      return "Snow";
    case "fog":
      return "Foggy";
    default:
      return "—";
  }
}

export function formatTemperature(temperatureC: number | undefined): string | null {
  if (temperatureC == null) return null;
  return `${Math.round(temperatureC)}°C`;
}

export function formatDistanceKm(distanceKm: number): string {
  return distanceKm < 10
    ? `${distanceKm.toFixed(1)} km`
    : `${Math.round(distanceKm)} km`;
}
