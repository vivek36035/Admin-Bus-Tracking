import type { LiveLocation, RouteStop } from '../types/models';

const routeGeometryCache = new Map<string, Array<[number, number]>>();
const MAX_ROUTE_CACHE = 200;

export async function fetchOsrmPolyline(stops: RouteStop[]): Promise<Array<[number, number]>> {
  const validStops = stops.filter(
    (s) => typeof s.lat === 'number' && typeof s.lng === 'number' && !Number.isNaN(s.lat) && !Number.isNaN(s.lng),
  );
  if (validStops.length < 2) {
    return validStops.map((s) => [s.lat, s.lng]);
  }

  const fallback: Array<[number, number]> = validStops.map((s) => [s.lat, s.lng]);
  const coordsParam = validStops.map((s) => `${s.lng},${s.lat}`).join(';');
  if (routeGeometryCache.has(coordsParam)) {
    return routeGeometryCache.get(coordsParam)!;
  }

  const controller = new AbortController();
  const timer = typeof window !== 'undefined' ? window.setTimeout(() => controller.abort(), 8000) : null;
  try {
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coordsParam}?overview=full&geometries=geojson`,
      { signal: controller.signal },
    );
    if (!res.ok) return fallback;
    const data = await res.json();
    const coords = data?.routes?.[0]?.geometry?.coordinates;
    if (Array.isArray(coords) && coords.length > 0) {
      const polyline = coords.map(([lng, lat]: [number, number]) => [lat, lng] as [number, number]);
      if (routeGeometryCache.size >= MAX_ROUTE_CACHE) {
        const firstKey = routeGeometryCache.keys().next().value;
        if (firstKey) routeGeometryCache.delete(firstKey);
      }
      routeGeometryCache.set(coordsParam, polyline);
      return polyline;
    }
    return fallback;
  } catch {
    return fallback;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function computeStopDistances(stops: RouteStop[]): {
  segmentKm: number[];
  fromStartKm: number[];
  totalKm: number;
} {
  const segmentKm: number[] = [];
  const fromStartKm: number[] = [];
  let running = 0;

  stops.forEach((s, i) => {
    if (i === 0) {
      segmentKm.push(0);
      fromStartKm.push(0);
    } else {
      const prev = stops[i - 1];
      const seg = distanceKm(prev.lat, prev.lng, s.lat, s.lng);
      running += seg;
      segmentKm.push(seg);
      fromStartKm.push(running);
    }
  });

  return { segmentKm, fromStartKm, totalKm: running };
}

export function formatKm(km: number): string {
  if (!Number.isFinite(km) || km <= 0) return '0.0 km';
  return `${km.toFixed(1)} km`;
}

export function normalizeTimestampMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Handle seconds vs milliseconds timestamps
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (raw && typeof raw === 'object' && 'toMillis' in raw && typeof (raw as any).toMillis === 'function') {
    return (raw as any).toMillis();
  }
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

export function parseLiveLocation(raw: unknown): LiveLocation | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawLat = obj.lat ?? obj.latitude;
  const rawLng = obj.lng ?? obj.longitude;
  const lat = typeof rawLat === 'number' ? rawLat : Number(rawLat);
  const lng = typeof rawLng === 'number' ? rawLng : Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
    return null;
  }
  const timestamp = normalizeTimestampMs(
    obj.timestamp ?? obj.updatedAt ?? obj.lastUpdated ?? obj.lastLocationAt,
  );
  return {
    lat,
    lng,
    accuracy:
      typeof obj.accuracy === 'number'
        ? obj.accuracy
        : obj.accuracy !== undefined
          ? Number(obj.accuracy) || undefined
          : undefined,
    speed:
      typeof obj.speed === 'number'
        ? obj.speed
        : obj.speed !== undefined
          ? Number(obj.speed) || undefined
          : undefined,
    heading:
      typeof obj.heading === 'number'
        ? obj.heading
        : obj.heading !== undefined
          ? Number(obj.heading) || undefined
          : undefined,
    timestamp,
    driverId: typeof obj.driverId === 'string' ? obj.driverId : undefined,
    busId: typeof obj.busId === 'string' ? obj.busId : undefined,
    status: typeof obj.status === 'string' ? obj.status : undefined,
    active: typeof obj.active === 'boolean' ? obj.active : undefined,
    isDemo: typeof obj.isDemo === 'boolean' ? obj.isDemo : undefined,
  };
}

export function mergeLiveLocation(
  rtdbLoc?: unknown,
  firestoreLoc?: unknown,
): LiveLocation | null {
  const r = parseLiveLocation(rtdbLoc);
  const f = parseLiveLocation(firestoreLoc);
  if (!r && !f) return null;
  if (r && !f) return r;
  if (!r && f) return f;
  return r!.timestamp >= f!.timestamp ? r! : f!;
}

export function isLocationStale(
  loc: LiveLocation | null | undefined,
  thresholdSeconds = 45,
): boolean {
  if (!loc) return true;
  if (loc.active === false) return true;
  const ts = normalizeTimestampMs(loc.timestamp);
  if (!ts) return true;
  return Date.now() - ts > thresholdSeconds * 1000;
}

export function formatRelativeTime(rawTimestamp: unknown): string {
  const ts = normalizeTimestampMs(rawTimestamp);
  if (!ts) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 5) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ts).toLocaleString();
}
