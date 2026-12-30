export interface PlaceSuggestion {
  displayName: string;
  shortName: string;
  lat: number;
  lng: number;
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

export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return `Stop (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
    const data = await res.json();
    const displayName = typeof data?.display_name === 'string' ? data.display_name : '';
    return displayName.split(',').slice(0, 2).join(', ').trim() || `Stop (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
  } catch {
    return `Stop (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
  }
}
