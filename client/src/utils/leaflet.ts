export type MapLayerKey = 'default' | 'satellite' | 'terrain';

export interface TileLayerConfig {
  label: string;
  url: string;
  attribution: string;
  maxZoom: number;
}

export const MAP_TILE_LAYERS: Record<MapLayerKey, TileLayerConfig> = {
  default: {
    label: 'Default',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 19,
  },
  terrain: {
    label: 'Terrain',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenTopoMap contributors',
    maxZoom: 17,
  },
};

export interface LeafletLib {
  map: (el: HTMLElement, opts?: Record<string, unknown>) => any;
  tileLayer: (url: string, opts?: Record<string, unknown>) => any;
  marker: (latLng: [number, number], opts?: Record<string, unknown>) => any;
  circleMarker: (latLng: [number, number], opts?: Record<string, unknown>) => any;
  polyline: (latLngs: Array<[number, number]>, opts?: Record<string, unknown>) => any;
  layerGroup: () => any;
  divIcon: (opts: Record<string, unknown>) => any;
  latLngBounds: (coords: Array<[number, number]>) => any;
}

declare global {
  interface Window {
    L?: LeafletLib;
  }
}

const LEAFLET_CSS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_JS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';

let leafletPromise: Promise<LeafletLib> | null = null;

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function loadLeaflet(): Promise<LeafletLib> {
  if (typeof window !== 'undefined' && window.L) {
    return Promise.resolve(window.L);
  }
  if (leafletPromise) {
    return leafletPromise;
  }

  leafletPromise = new Promise<LeafletLib>((resolve, reject) => {
    if (!document.querySelector(`link[href="${LEAFLET_CSS}"]`)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = LEAFLET_CSS;
      document.head.appendChild(link);
    }

    const existingScript = document.querySelector<HTMLScriptElement>(`script[src="${LEAFLET_JS}"]`);
    if (existingScript) {
      if (window.L) {
        resolve(window.L);
        return;
      }
      existingScript.addEventListener('load', () => {
        if (window.L) resolve(window.L);
        else {
          leafletPromise = null;
          reject(new Error('Leaflet failed to initialize.'));
        }
      });
      existingScript.addEventListener('error', () => {
        leafletPromise = null;
        reject(new Error('Failed to load Leaflet script.'));
      });
      return;
    }

    const script = document.createElement('script');
    script.src = LEAFLET_JS;
    script.async = true;
    script.onload = () => {
      if (window.L) resolve(window.L);
      else reject(new Error('Leaflet loaded without window.L.'));
    };
    script.onerror = () => {
      leafletPromise = null;
      reject(new Error('Unable to load Leaflet from CDN.'));
    };
    document.head.appendChild(script);
  });

  return leafletPromise;
}
