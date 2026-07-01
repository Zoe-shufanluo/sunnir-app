"use client";

import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "sunnir_preferences_v1";

export type CommuteMode = "walk" | "bike" | "drive" | "transit";

export interface UserPreferences {
  maxDistanceKm: number;
  commuteModes: CommuteMode[];
}

const DEFAULT_PREFERENCES: UserPreferences = {
  maxDistanceKm: 50,
  commuteModes: ["walk", "bike"],
};

function readFromStorage(): UserPreferences {
  if (typeof window === "undefined") return DEFAULT_PREFERENCES;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw == null) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as unknown;
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as UserPreferences).maxDistanceKm === "number" &&
      Array.isArray((parsed as UserPreferences).commuteModes)
    ) {
      const p = parsed as UserPreferences;
      const modes = p.commuteModes.filter((m): m is CommuteMode =>
        ["walk", "bike", "drive", "transit"].includes(m)
      );
      const maxKm = Math.max(1, Math.min(500, Math.round(p.maxDistanceKm)));
      return { maxDistanceKm: maxKm, commuteModes: modes.length ? modes : DEFAULT_PREFERENCES.commuteModes };
    }
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_PREFERENCES));
  return DEFAULT_PREFERENCES;
}

function writeToStorage(prefs: UserPreferences): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function useUserPreferences() {
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setPreferences(readFromStorage());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    writeToStorage(preferences);
  }, [ready, preferences]);

  const setMaxDistance = useCallback((km: number) => {
    const clamped = Math.max(1, Math.min(500, Math.round(km)));
    setPreferences((prev) => ({ ...prev, maxDistanceKm: clamped }));
  }, []);

  const toggleCommuteMode = useCallback((mode: CommuteMode) => {
    setPreferences((prev) => {
      const next = prev.commuteModes.includes(mode)
        ? prev.commuteModes.filter((m) => m !== mode)
        : [...prev.commuteModes, mode];
      return { ...prev, commuteModes: next.length ? next : DEFAULT_PREFERENCES.commuteModes };
    });
  }, []);

  const resetPreferences = useCallback(() => {
    setPreferences(DEFAULT_PREFERENCES);
  }, []);

  return {
    preferences,
    setMaxDistance,
    toggleCommuteMode,
    resetPreferences,
    ready,
  };
}
