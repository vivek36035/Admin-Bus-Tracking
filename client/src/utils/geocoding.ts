export interface PlaceSuggestion {
  displayName: string;
  shortName: string;
  lat: number;
  lng: number;
}

const STORAGE_KEY = 'bustrack_geocode_cache_v1';
const memoryCache = new Map<string, string>();
const inFlight = new Map<string, Promise<string>>();

// Load persisted place names so repeated page loads never re-query geocoding APIs
try {
  const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
  if (raw) {
    const parsed = JSON.parse(raw) as Record<string, string>;
    Object.entries(parsed).forEach(([k, v]) => {
      if (typeof v === 'string' && v.trim() && !v.startsWith('Stop (')) {
        memoryCache.set(k, v);
      }
    });
  }
} catch {
  // Ignore storage errors (private browsing, quota, etc.)
}

const MAX_CACHE_ENTRIES = 500;

function saveToCache(key: string, name: string): void {
  if (!name || name.startsWith('Stop (')) return;
  if (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = memoryCache.keys().next().value;
    if (firstKey) memoryCache.delete(firstKey);
  }
  memoryCache.set(key, name);
  try {
    if (typeof localStorage !== 'undefined') {
      const obj: Record<string, string> = {};
      memoryCache.forEach((v, k) => {
        obj[k] = v;
      });
      localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export async function searchPlacesIndia(query: string): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=in&limit=5&q=${encodeURIComponent(trimmed)}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data.map((item: any) => {
      const displayName = String(item.display_name || '');
      return {
        displayName,
        shortName: displayName.split(',')[0]?.trim() || displayName,
        lat: Number(item.lat),
        lng: Number(item.lon),
      };
    });
  } catch {
    return [];
  }
}

// Strict 1 req/sec queue for Nominatim so burst requests never hit HTTP 429
let lastNominatimCallMs = 0;
let queueTail: Promise<void> = Promise.resolve();

function scheduleNominatim<T>(task: () => Promise<T>): Promise<T> {
  const run = queueTail.then(async () => {
    const waitMs = Math.max(0, 1100 - (Date.now() - lastNominatimCallMs));
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
    lastNominatimCallMs = Date.now();
    return task();
  });
  queueTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function fetchWithTimeout(url: string, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchBigDataCloudFallback(lat: number, lng: number): Promise<string> {
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}&localityLanguage=en`;
    const res = await fetchWithTimeout(url, 8000);
    if (!res.ok) return '';
    const data = await res.json();
    const parts = [data?.locality || data?.city, data?.principalSubdivision]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    return Array.from(new Set(parts)).join(', ');
  } catch {
    return '';
  }
}

async function fetchNominatimName(lat: number, lng: number): Promise<string> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`;
    const res = await fetchWithTimeout(url, 8000);
    if (!res.ok) return '';
    const data = await res.json();
    const displayName = typeof data?.display_name === 'string' ? data.display_name : '';
    return displayName
      .split(',')
      .slice(0, 2)
      .join(', ')
      .trim();
  } catch {
    return '';
  }
}

export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = memoryCache.get(key);
  if (cached) return cached;

  const existing = inFlight.get(key);
  if (existing) return existing;

  const promise = scheduleNominatim(async () => {
    const cachedAgain = memoryCache.get(key);
    if (cachedAgain) return cachedAgain;

    // Primary: OpenStreetMap Nominatim (queued 1 req/sec)
    let name = await fetchNominatimName(lat, lng);

    // Fallback: BigDataCloud free reverse-geocoding API if Nominatim is unavailable or empty
    if (!name) {
      name = await fetchBigDataCloudFallback(lat, lng);
    }

    if (name) {
      saveToCache(key, name);
      return name;
    }

    return `Stop (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
  }).finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, promise);
  return promise;
}
