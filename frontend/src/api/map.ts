import { apiFetch } from "./client";
import type { MapDoc } from "../lib/starmap";

export interface MapData {
  documents: MapDoc[];
  pending: { count: number; folders: { folder: string; count: number }[] };
}
export function getMap(): Promise<MapData> {
  return apiFetch("/map");
}

export interface HealthPoint { t: string; ok: boolean; ms: number | null }
export interface HealthHistory { interval_seconds: number; services: Record<string, HealthPoint[]> }
export function getHealthHistory(limit = 40): Promise<HealthHistory> {
  return apiFetch(`/health/history?limit=${limit}`);
}
