"use client";

import { useCallback, useEffect, useState } from "react";

export type GeolocationPermission = "granted" | "denied" | "prompt" | null;

export interface UseGeolocationReturn {
  coords: { lat: number; lng: number } | null;
  loading: boolean;
  error: string | null;
  permission: GeolocationPermission;
  retry: () => void;
}

const ERRORS: Record<number, string> = {
  1: "需要定位权限才能寻找阳光",
  2: "无法获取位置信息",
  3: "定位超时，请重试",
};

const UNSUPPORTED_MESSAGE = "当前浏览器不支持定位功能";

function fetchPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !navigator.geolocation) {
      reject(new Error(UNSUPPORTED_MESSAGE));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0,
    });
  });
}

export function useGeolocation(): UseGeolocationReturn {
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [permission, setPermission] = useState<GeolocationPermission>(null);
  const [retryCount, setRetryCount] = useState(0);

  const requestLocation = useCallback(() => {
    setLoading(true);
    setError(null);
    setCoords(null);

    fetchPosition()
      .then((pos) => {
        setCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setPermission("granted");
        setError(null);
      })
      .catch((err: GeolocationPositionError & Error) => {
        const code = err?.code;
        if (typeof code === "number" && ERRORS[code]) {
          setError(ERRORS[code]);
          if (code === 1) setPermission("denied");
          else setPermission(null);
        } else {
          setError(err?.message ?? UNSUPPORTED_MESSAGE);
          setPermission(err?.message === UNSUPPORTED_MESSAGE ? null : "denied");
        }
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    requestLocation();
  }, [requestLocation, retryCount]);

  const retry = useCallback(() => {
    setRetryCount((c) => c + 1);
  }, []);

  return { coords, loading, error, permission, retry };
}
