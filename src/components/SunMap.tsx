"use client";

import L from "leaflet";
import {
  CircleMarker,
  MapContainer,
  Marker,
  TileLayer,
  useMap,
} from "react-leaflet";
import { useEffect, useMemo, useRef } from "react";

const DEFAULT_CENTER: [number, number] = [39.9042, 116.4074];
const ZOOM = 13;
const RADAR_DELAY_MS = 500;
const RADAR_DURATION_MS = 800;
const RADAR_MAX_RADIUS_M = 800;
const FLY_DURATION_MS = 1400;
const FLY_ZOOM = 13;

export type MapStatus = "idle" | "searching" | "found";

export interface SunMapProps {
  coords: { lat: number; lng: number } | null;
  targetCoords: { lat: number; lng: number } | null;
  status: MapStatus;
  refocusKey?: number;
}

function createPulseIcon() {
  return L.divIcon({
    className: "sunnir-user-pulse-wrapper",
    html: `
      <div class="sunnir-user-pulse-outer"></div>
      <div class="sunnir-user-pulse-inner"></div>
    `,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

function SetInitialView({ coords }: { coords: { lat: number; lng: number } | null }) {
  const map = useMap();
  const doneRef = useRef(false);
  useEffect(() => {
    if (doneRef.current) return;
    if (coords) {
      map.setView([coords.lat, coords.lng], ZOOM);
      doneRef.current = true;
    }
  }, [coords, map]);
  return null;
}

function MapEffects({
  coords,
  targetCoords,
  status,
  refocusKey,
}: {
  coords: { lat: number; lng: number } | null;
  targetCoords: { lat: number; lng: number } | null;
  status: MapStatus;
  refocusKey?: number;
}) {
  const map = useMap();
  const radarRef = useRef<L.Circle | null>(null);
  const radarStartRef = useRef<number | null>(null);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    if (status !== "searching" || !coords) return;
    const delayTimer = setTimeout(() => {
      const center: L.LatLngExpression = [coords.lat, coords.lng];
      const circle = L.circle(center, {
        radius: 0,
        color: "transparent",
        fillColor: "#FEF29C",
        fillOpacity: 0.35,
        weight: 1,
        stroke: false,
      });
      circle.addTo(map);
      radarRef.current = circle;
      radarStartRef.current = performance.now();

      const animate = (now: number) => {
        const start = radarStartRef.current;
        if (start == null) return;
        const elapsed = now - start;
        const t = Math.min(elapsed / RADAR_DURATION_MS, 1);
        const radius = t * RADAR_MAX_RADIUS_M;
        circle.setRadius(radius);
        if (t < 1) {
          rafRef.current = requestAnimationFrame(animate);
        } else {
          circle.remove();
          radarRef.current = null;
        }
      };
      rafRef.current = requestAnimationFrame(animate);
    }, RADAR_DELAY_MS);
    return () => {
      clearTimeout(delayTimer);
      cancelAnimationFrame(rafRef.current);
      if (radarRef.current) {
        radarRef.current.remove();
        radarRef.current = null;
      }
    };
  }, [status, coords, map]);

  useEffect(() => {
    if (!targetCoords) return;
    map.flyTo([targetCoords.lat, targetCoords.lng], FLY_ZOOM, {
      duration: FLY_DURATION_MS / 1000,
    });
  }, [targetCoords, map]);

  useEffect(() => {
    if (refocusKey == null || refocusKey === 0 || !targetCoords) return;
    map.flyTo([targetCoords.lat, targetCoords.lng], FLY_ZOOM, {
      duration: FLY_DURATION_MS / 1000,
    });
  }, [refocusKey, targetCoords, map]);

  return null;
}

export function SunMap({ coords, targetCoords, status, refocusKey }: SunMapProps) {
  const center: [number, number] = coords
    ? [coords.lat, coords.lng]
    : DEFAULT_CENTER;

  const pulseIcon = useMemo(() => createPulseIcon(), []);

  return (
    <MapContainer
      center={center}
      zoom={ZOOM}
      className="h-full w-full rounded-xl"
      zoomControl={true}
      scrollWheelZoom={true}
      style={{ minHeight: 200 }}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {coords && (
        <Marker position={[coords.lat, coords.lng]} icon={pulseIcon} />
      )}
      {targetCoords && (
        <CircleMarker
          center={[targetCoords.lat, targetCoords.lng]}
          radius={10}
          pathOptions={{
            color: "#e67e22",
            fillColor: "#FEF29C",
            fillOpacity: 0.9,
            weight: 2,
          }}
        />
      )}
      <SetInitialView coords={coords} />
      <MapEffects coords={coords} targetCoords={targetCoords} status={status} refocusKey={refocusKey} />
    </MapContainer>
  );
}
