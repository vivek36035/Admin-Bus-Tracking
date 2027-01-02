import { onValue, ref, update } from 'firebase/database';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  Bus,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  Navigation,
  Plus,
  Radio,
  RefreshCw,
  Route,
  School,
  Search,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db, rtdb } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import type { LiveLocation, RouteRecord, SchoolConfig, TripRecord } from '../types/models';
import { escapeHtml, loadLeaflet, MAP_TILE_LAYERS, type LeafletLib, type MapLayerKey } from '../utils/leaflet';
import { reverseGeocode } from '../utils/geocoding';
import {
  distanceKm,
  fetchOsrmPolyline,
  formatKm,
  formatRelativeTime,
  isLocationStale,
  mergeLiveLocation,
} from '../utils/routing';

const DEFAULT_CENTER: [number, number] = [18.5204, 73.8567]; // Pune fallback

const livePlaceCache = new Map<string, string>();

function LivePlaceLabel({ lat, lng }: { lat: number; lng: number }) {
  // Round to 3 decimals (~110m) so we don't spam Nominatim on tiny GPS jitter
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  const [name, setName] = useState<string>(() => livePlaceCache.get(key) || 'Locating...');

  useEffect(() => {
    const cached = livePlaceCache.get(key);
    if (cached) {
      setName(cached);
      return;
    }
    let cancelled = false;
    void reverseGeocode(lat, lng).then((res) => {
      const clean = res.startsWith('Stop (') ? 'On Route' : res;
      livePlaceCache.set(key, clean);
      if (!cancelled) setName(clean);
    });
    return () => {
      cancelled = true;
    };
  }, [key, lat, lng]);

  return (
    <span className="truncate" title={`GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}`}>
      {name}
    </span>
  );
}

function getNearestStopInfo(
  location: LiveLocation,
  stops: Array<{ name: string; order: number; lat: number; lng: number; geofenceRadiusMeters?: number }>,
  defaultRadiusMeters: number,
): {
  stopName: string;
  distKm: number;
  atStop: boolean;
  nextStopName: string | null;
  nextStopDistKm: number | null;
} | null {
  const valid = stops
    .filter((s) => typeof s.lat === 'number' && typeof s.lng === 'number')
    .sort((a, b) => a.order - b.order);
  if (valid.length === 0) return null;

  let bestIdx = 0;
  let bestDist = Infinity;
  valid.forEach((s, idx) => {
    const d = distanceKm(location.lat, location.lng, s.lat, s.lng);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = idx;
    }
  });
  const nearest = valid[bestIdx];
  const radiusKm = (nearest.geofenceRadiusMeters ?? defaultRadiusMeters) / 1000;
  const atStop = bestDist <= Math.max(radiusKm, 0.25);
  const nextStop = bestIdx + 1 < valid.length ? valid[bestIdx + 1] : null;
  const nextStopDistKm = nextStop
    ? distanceKm(location.lat, location.lng, nextStop.lat, nextStop.lng)
    : null;
  return {
    stopName: nearest.name,
    distKm: bestDist,
    atStop,
    nextStopName: nextStop ? nextStop.name : null,
    nextStopDistKm,
  };
}

export function LiveFleetPage() {
  const { staff } = useAuth();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const leafletRef = useRef<LeafletLib | null>(null);
  const tileLayerRef = useRef<any>(null);
  const routeLayerRef = useRef<any>(null);
  const markerLayerRef = useRef<any>(null);
  const schoolLayerRef = useRef<any>(null);
  const hasAutoFittedRef = useRef(false);
  const hasAutoFittedBusRef = useRef(false);

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [layerKey, setLayerKey] = useState<MapLayerKey>('default');
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [rtdbLocations, setRtdbLocations] = useState<Record<string, LiveLocation>>({});
  const [selectedRouteId, setSelectedRouteId] = useState<string>('');
  const [followTripId, setFollowTripId] = useState<string | null>(null);
  const [showStops, setShowStops] = useState(true);
  const [showRouteLine, setShowRouteLine] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [rtdbKeys, setRtdbKeys] = useState<string[]>([]);
  const [tripSearch, setTripSearch] = useState('');
  const [tripStatusFilter, setTripStatusFilter] = useState<'all' | 'live' | 'stale'>('all');
  const [cancelTarget, setCancelTarget] = useState<TripRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [statusModal, setStatusModal] = useState<'active' | 'live' | 'stale' | 'nogps' | null>(null);
  const [, setTick] = useState(0);

  const [schoolConfig, setSchoolConfig] = useState<SchoolConfig>({
    schoolId: staff?.schoolId || 'school_001',
    name: 'School Campus',
    schoolLat: null,
    schoolLng: null,
    schoolLocationName: 'School Campus',
    staleLocationThresholdSeconds: 45,
    defaultGeofenceRadiusMeters: 250,
  });

  // Re-render every 10s so stale indicators and "last updated" stay fresh
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 10_000);
    return () => window.clearInterval(id);
  }, []);

  // Initialize Leaflet map from CDN
  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      if (!mapContainerRef.current) return;
      try {
        const L = await loadLeaflet();
        if (cancelled || !mapContainerRef.current) return;
        leafletRef.current = L;

        const map = L.map(mapContainerRef.current, {
          center: DEFAULT_CENTER,
          zoom: 12,
          zoomControl: false,
        });

        const layerCfg = MAP_TILE_LAYERS.default;
        tileLayerRef.current = L.tileLayer(layerCfg.url, {
          attribution: layerCfg.attribution,
          maxZoom: layerCfg.maxZoom,
        }).addTo(map);

        routeLayerRef.current = L.layerGroup().addTo(map);
        schoolLayerRef.current = L.layerGroup().addTo(map);
        markerLayerRef.current = L.layerGroup().addTo(map);

        mapRef.current = map;
        setMapReady(true);
      } catch (err) {
        if (!cancelled) {
          setMapError(err instanceof Error ? err.message : 'Failed to load map.');
        }
      }
    }

    void initMap();
    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Switch tile layer (Default / Satellite / Terrain)
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!map || !L || !mapReady) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const cfg = MAP_TILE_LAYERS[layerKey];
    tileLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
    }).addTo(map);
    tileLayerRef.current.bringToBack?.();
  }, [layerKey, mapReady]);

  // Listen to school config (for School marker & stale threshold)
  useEffect(() => {
    if (!db || !staff) return;
    return onSnapshot(doc(db, 'schools', staff.schoolId), (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      setSchoolConfig({
        schoolId: staff.schoolId,
        name: typeof data.name === 'string' ? data.name : 'School Campus',
        schoolLat: typeof data.schoolLat === 'number' ? data.schoolLat : null,
        schoolLng: typeof data.schoolLng === 'number' ? data.schoolLng : null,
        schoolLocationName:
          typeof data.schoolLocationName === 'string' ? data.schoolLocationName : 'School Campus',
        staleLocationThresholdSeconds:
          typeof data.staleLocationThresholdSeconds === 'number'
            ? data.staleLocationThresholdSeconds
            : 45,
        defaultGeofenceRadiusMeters:
          typeof data.defaultGeofenceRadiusMeters === 'number'
            ? data.defaultGeofenceRadiusMeters
            : 250,
      });
    });
  }, [staff]);

  // Listen to active trips (matches all live statuses written by the Flutter Driver app)
  useEffect(() => {
    if (!db || !staff) return;
    const q = query(
      collection(db, 'trips'),
      where('schoolId', '==', staff.schoolId),
      where('status', 'in', ['active', 'in_transit', 'started', 'delayed', 'en_route', 'approaching', 'arrived']),
    );
    return onSnapshot(
      q,
      (snap) => {
        setDataError(null);
        const nextTrips = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            ...(data as Omit<TripRecord, 'tripId'>),
            // Always keep Firestore document ID authoritative so RTDB liveLocations/{id} matches
            tripId: d.id,
          };
        });
        setTrips(nextTrips);
      },
      (err) => {
        console.error('[LiveFleet trips listener]', err);
        setDataError(`Firestore trips error: ${err.message}`);
      },
    );
  }, [staff]);

  // Listen to active routes (for stop preview & OSRM polylines)
  useEffect(() => {
    if (!db || !staff) return;
    const q = query(
      collection(db, 'routes'),
      where('schoolId', '==', staff.schoolId),
      where('active', '==', true),
    );
    return onSnapshot(
      q,
      (snap) => {
        const nextRoutes = snap.docs.map((d) => ({
          routeId: d.id,
          ...(d.data() as Omit<RouteRecord, 'routeId'>),
        }));
        setRoutes(nextRoutes);
        setSelectedRouteId((prev) => prev || nextRoutes[0]?.routeId || '');
      },
      (err) => {
        console.error('[LiveFleet routes listener]', err);
        setDataError(`Firestore routes error: ${err.message}`);
      },
    );
  }, [staff]);

  // Listen per-trip to RTDB liveLocations/{tripId} (matches strict RTDB security rules)
  useEffect(() => {
    if (!rtdb || trips.length === 0) return;

    const unsubs = trips.map((trip) => {
      const locRef = ref(rtdb!, `liveLocations/${trip.tripId}`);
      return onValue(
        locRef,
        (snap) => {
          const val = snap.val();
          if (!val) return;
          setRtdbLocations((prev) => ({
            ...prev,
            [trip.tripId]: val as LiveLocation,
          }));
          setRtdbKeys((prev) => (prev.includes(trip.tripId) ? prev : [...prev, trip.tripId]));
        },
        (err) => {
          console.error(`[LiveFleet RTDB liveLocations/${trip.tripId}]`, err);
          setDataError(
            `RTDB permission denied on liveLocations/${trip.tripId}: ${err.message}. Check RTDB rules or ensure your admin account has role custom claim.`,
          );
        },
      );
    });

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [trips]);

  // Merge RTDB and Firestore liveLocation per trip (matches by tripId, busId, driverId, or embedded tripId)
  const enrichedTrips = useMemo(() => {
    const rtdbEntries = Object.entries(rtdbLocations);
    return trips.map((trip) => {
      let rtdbCandidate: unknown = rtdbLocations[trip.tripId] ?? null;

      if (!rtdbCandidate && rtdbEntries.length > 0) {
        const match = rtdbEntries.find(([, val]) => {
          if (!val || typeof val !== 'object') return false;
          const v = val as unknown as Record<string, unknown>;
          return (
            v.tripId === trip.tripId ||
            (trip.busId && v.busId === trip.busId) ||
            (trip.driverId && v.driverId === trip.driverId)
          );
        });
        if (match) rtdbCandidate = match[1];
      }

      const rawTrip = trip as unknown as Record<string, unknown>;
      const fsCandidate =
        trip.liveLocation ??
        rawTrip.lastLocation ??
        (rawTrip.lat !== undefined && rawTrip.lng !== undefined ? rawTrip : null);
      const merged = mergeLiveLocation(rtdbCandidate, fsCandidate);
      const stale = isLocationStale(merged, schoolConfig.staleLocationThresholdSeconds);
      return { trip, location: merged, stale };
    });
  }, [trips, rtdbLocations, schoolConfig.staleLocationThresholdSeconds]);

  const liveCount = useMemo(
    () => enrichedTrips.filter((t) => t.location && !t.stale).length,
    [enrichedTrips],
  );
  const staleCount = useMemo(
    () => enrichedTrips.filter((t) => t.location && t.stale).length,
    [enrichedTrips],
  );
  const noGpsCount = useMemo(
    () => enrichedTrips.filter((t) => !t.location).length,
    [enrichedTrips],
  );

  const visibleTrips = useMemo(() => {
    const q = tripSearch.trim().toLowerCase();
    return enrichedTrips.filter(({ trip, location, stale }) => {
      if (tripStatusFilter === 'live' && (!location || stale)) return false;
      if (tripStatusFilter === 'stale' && location && !stale) return false;
      if (!q) return true;
      return (
        trip.busNumber?.toLowerCase().includes(q) ||
        trip.routeName?.toLowerCase().includes(q) ||
        trip.driverName?.toLowerCase().includes(q)
      );
    });
  }, [enrichedTrips, tripSearch, tripStatusFilter]);

  const activePreviewRoute = useMemo(() => {
    if (trips.length > 0) {
      const activeTripRouteId =
        trips.find((t) => t.tripId === followTripId)?.routeId || trips[0].routeId;
      return routes.find((r) => r.routeId === activeTripRouteId) || null;
    }
    return routes.find((r) => r.routeId === selectedRouteId) || null;
  }, [trips, routes, selectedRouteId, followTripId]);

  // Render School marker
  useEffect(() => {
    const L = leafletRef.current;
    const layer = schoolLayerRef.current;
    if (!L || !layer || !mapReady) return;
    layer.clearLayers();
    if (schoolConfig.schoolLat !== null && schoolConfig.schoolLng !== null) {
      const icon = L.divIcon({
        className: '',
        html: `<div style="background:#1E3A8A;color:#F59E0B;border:2px solid #fff;border-radius:10px;width:30px;height:30px;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(15,23,42,.25);font-size:14px;font-weight:700;">S</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      L.marker([schoolConfig.schoolLat, schoolConfig.schoolLng], { icon })
        .bindPopup(
          `<div style="font-family:Inter,sans-serif;font-size:12px;">
            <strong>${escapeHtml(schoolConfig.name)}</strong><br/>
            <span>${escapeHtml(schoolConfig.schoolLocationName)}</span>
          </div>`,
        )
        .addTo(layer);
    }
  }, [schoolConfig, mapReady]);

  // Draw route polyline(s) (OSRM) and stop markers
  useEffect(() => {
    const L = leafletRef.current;
    const layer = routeLayerRef.current;
    if (!L || !layer || !mapReady) return;

    let cancelled = false;
    layer.clearLayers();

    if (!showStops && !showRouteLine) return;

    const ROUTE_COLORS = ['#1E3A8A', '#0284C7', '#7C3AED', '#0F766E', '#B45309'];
    const routesToDraw: Array<{ route: RouteRecord; color: string }> = [];

    if (trips.length > 0) {
      const uniqueRouteIds = Array.from(
        new Set(
          followTripId
            ? [trips.find((t) => t.tripId === followTripId)?.routeId].filter(Boolean)
            : trips.map((t) => t.routeId).filter(Boolean),
        ),
      );
      uniqueRouteIds.forEach((rid, i) => {
        const found = routes.find((r) => r.routeId === rid);
        if (found) {
          routesToDraw.push({ route: found, color: ROUTE_COLORS[i % ROUTE_COLORS.length] });
        }
      });
    } else if (activePreviewRoute) {
      routesToDraw.push({ route: activePreviewRoute, color: '#1E3A8A' });
    }

    routesToDraw.forEach(({ route, color }) => {
      const stops = route.stops ? [...route.stops].sort((a, b) => a.order - b.order) : [];
      if (stops.length === 0) return;

      if (showStops) {
        stops.forEach((stop, idx) => {
          if (typeof stop.lat !== 'number' || typeof stop.lng !== 'number') return;
          L.circleMarker([stop.lat, stop.lng], {
            radius: 6,
            color,
            weight: 2,
            fillColor: '#FFFFFF',
            fillOpacity: 1,
          })
            .bindPopup(
              `<div style="font-family:Inter,sans-serif;font-size:12px;line-height:1.4;">
                <strong>#${idx + 1} ${escapeHtml(stop.name)}</strong><br/>
                <span style="color:#64748B;">Route: ${escapeHtml(route.name)}</span><br/>
                ${stop.plannedMorningTime ? `Morning: ${escapeHtml(stop.plannedMorningTime)}<br/>` : ''}
                ${stop.plannedAfternoonTime ? `Afternoon: ${escapeHtml(stop.plannedAfternoonTime)}<br/>` : ''}
                Geofence: ${Number(stop.geofenceRadiusMeters ?? schoolConfig.defaultGeofenceRadiusMeters)}m
              </div>`,
            )
            .addTo(layer);
        });
      }

      if (showRouteLine) {
        void fetchOsrmPolyline(stops).then((coords) => {
          if (cancelled || coords.length < 2) return;
          L.polyline(coords, {
            color,
            weight: 4,
            opacity: 0.72,
          }).addTo(layer);
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    activePreviewRoute,
    trips,
    routes,
    followTripId,
    showStops,
    showRouteLine,
    mapReady,
    schoolConfig.defaultGeofenceRadiusMeters,
  ]);

  // Render live bus markers & handle Follow Bus
  useEffect(() => {
    const L = leafletRef.current;
    const layer = markerLayerRef.current;
    const map = mapRef.current;
    if (!L || !layer || !map || !mapReady) return;

    layer.clearLayers();

    enrichedTrips.forEach(({ trip, location, stale }) => {
      if (!location || typeof location.lat !== 'number' || typeof location.lng !== 'number') {
        return;
      }

      const bg = stale ? '#F59E0B' : '#10B981';
      const ringColor = stale ? 'rgba(245,158,11,.28)' : 'rgba(16,185,129,.28)';
      const icon = L.divIcon({
        className: 'bustrack-bus-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
          <div style="margin-bottom:3px;background:#0F172A;color:#FFFFFF;border:1.5px solid #FFFFFF;border-radius:6px;padding:1px 6px;font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(15,23,42,.35);">${escapeHtml(trip.busNumber || 'BUS')}</div>
          <div style="width:40px;height:40px;border-radius:9999px;background:${bg};border:3px solid #FFFFFF;box-shadow:0 0 0 5px ${ringColor},0 6px 16px rgba(15,23,42,.32);display:flex;align-items:center;justify-content:center;">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <path d="M8 6v6"/>
              <path d="M15 6v6"/>
              <path d="M2 12h19.6"/>
              <path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/>
              <circle cx="7" cy="18" r="2"/>
              <path d="M9 18h5"/>
              <circle cx="16" cy="18" r="2"/>
            </svg>
          </div>
          <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:7px solid ${bg};margin-top:-1px;"></div>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const demoBadge = location.isDemo
        ? `<span style="background:#FFEEDE;color:#92400E;padding:1px 5px;border-radius:4px;font-size:10px;font-weight:600;">DEMO</span>`
        : '';

      L.marker([location.lat, location.lng], { icon, zIndexOffset: 1000 })
        .bindPopup(
          `<div style="font-family:Inter,sans-serif;font-size:12px;line-height:1.5;min-width:170px;">
            <div style="display:flex;align-items:center;gap:6px;">
              <strong>${escapeHtml(trip.busNumber)}</strong> ${demoBadge}
            </div>
            <div>Driver: ${escapeHtml(trip.driverName)}</div>
            <div>Route: ${escapeHtml(trip.routeName)}</div>
            <div>Accuracy: ${typeof location.accuracy === 'number' ? `${Math.round(location.accuracy)}m` : 'N/A'}</div>
            <div>Updated: ${formatRelativeTime(location.timestamp)}</div>
            <div style="margin-top:4px;font-weight:600;color:${stale ? '#D97706' : '#059669'};">
              ${stale ? 'Stale / Signal Lost' : 'Live'}
            </div>
          </div>`,
        )
        .addTo(layer);

      if (followTripId === trip.tripId) {
        map.panTo([location.lat, location.lng], { animate: true });
      }
    });
  }, [enrichedTrips, followTripId, mapReady]);

  const handleFitRoute = useCallback(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;

    const points: Array<[number, number]> = [];
    if (schoolConfig.schoolLat !== null && schoolConfig.schoolLng !== null) {
      points.push([schoolConfig.schoolLat, schoolConfig.schoolLng]);
    }
    if (activePreviewRoute?.stops) {
      activePreviewRoute.stops.forEach((s) => {
        if (typeof s.lat === 'number' && typeof s.lng === 'number') {
          points.push([s.lat, s.lng]);
        }
      });
    }
    enrichedTrips.forEach(({ location }) => {
      if (location && typeof location.lat === 'number' && typeof location.lng === 'number') {
        points.push([location.lat, location.lng]);
      }
    });

    if (points.length === 1) {
      map.setView(points[0], 14);
    } else if (points.length > 1) {
      map.fitBounds(L.latLngBounds(points), { padding: [40, 40] });
    }
  }, [activePreviewRoute, enrichedTrips, schoolConfig]);

  const handleFitAllBuses = useCallback(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    const busPoints: Array<[number, number]> = [];
    enrichedTrips.forEach(({ location }) => {
      if (location) busPoints.push([location.lat, location.lng]);
    });
    if (busPoints.length === 1) {
      map.setView(busPoints[0], 15, { animate: true });
    } else if (busPoints.length > 1) {
      map.fitBounds(L.latLngBounds(busPoints), { padding: [50, 50] });
    } else {
      handleFitRoute();
    }
  }, [enrichedTrips, handleFitRoute]);

  const handleCenterSchool = useCallback(() => {
    const map = mapRef.current;
    if (!map || schoolConfig.schoolLat === null || schoolConfig.schoolLng === null) return;
    setFollowTripId(null);
    map.setView([schoolConfig.schoolLat, schoolConfig.schoolLng], 15, { animate: true });
  }, [schoolConfig]);

  const handleZoomIn = useCallback(() => {
    mapRef.current?.zoomIn();
  }, []);

  const handleZoomOut = useCallback(() => {
    mapRef.current?.zoomOut();
  }, []);

  const handleRefresh = useCallback(() => {
    setTick((t) => t + 1);
    handleFitAllBuses();
  }, [handleFitAllBuses]);

  useEffect(() => {
    if (mapReady && mapRef.current) {
      window.setTimeout(() => mapRef.current?.invalidateSize(), 120);
    }
  }, [isFullscreen, mapReady]);

  // Allow pressing Escape to exit fullscreen map
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  // Auto-fit once for stops/school, AND re-fit once the first real bus GPS coordinate arrives
  useEffect(() => {
    if (!mapReady) return;
    const hasBusCoords = enrichedTrips.some(({ location }) => location !== null);
    const hasStops = (activePreviewRoute?.stops?.length ?? 0) > 0;
    const hasSchool = schoolConfig.schoolLat !== null && schoolConfig.schoolLng !== null;

    if (hasBusCoords && !hasAutoFittedBusRef.current) {
      hasAutoFittedBusRef.current = true;
      hasAutoFittedRef.current = true;
      handleFitRoute();
      return;
    }

    if (!hasAutoFittedRef.current && (hasStops || hasSchool)) {
      hasAutoFittedRef.current = true;
      handleFitRoute();
    }
  }, [mapReady, enrichedTrips, activePreviewRoute, schoolConfig, handleFitRoute]);

  const handleCancelTrip = async () => {
    if (!cancelTarget || !cancelReason.trim() || !db) return;
    setCancelling(true);
    try {
      await updateDoc(doc(db, 'trips', cancelTarget.tripId), {
        status: 'cancelled',
        cancelledReason: cancelReason.trim(),
        updatedAt: serverTimestamp(),
      });
      if (rtdb) {
        await update(ref(rtdb, `tripAccess/${cancelTarget.tripId}`), {
          status: 'cancelled',
          active: false,
        }).catch(() => undefined);
      }
      if (followTripId === cancelTarget.tripId) {
        setFollowTripId(null);
      }
      setCancelTarget(null);
      setCancelReason('');
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Failed to cancel trip.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className={isFullscreen ? 'fixed inset-0 z-50 bg-surface-bg p-3 flex flex-col gap-3' : 'space-y-4'}>
      {/* Live Status Summary Strip (clickable) */}
      {!isFullscreen && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => {
              setTripStatusFilter('all');
              setStatusModal('active');
            }}
            className="bustrack-card-hover hover:scale-[1.03] hover:-translate-y-1 transition-all duration-200 px-4 py-3 text-left flex items-center justify-between border-blue-300/80 bg-gradient-to-br from-blue-100 via-blue-50/80 to-white"
          >
            <div>
              <p className="text-[11px] font-semibold text-[#1E3A8A]">Active Trips</p>
              <p className="text-xl font-display font-extrabold text-[#1E3A8A] tabular-nums">
                {enrichedTrips.length}
              </p>
              <p className="text-[10px] text-[#1E3A8A]/70 mt-0.5">Click for details</p>
            </div>
            <Radio className="h-5 w-5 text-primary shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => {
              setTripStatusFilter('live');
              setStatusModal('live');
            }}
            className="bustrack-card-hover hover:scale-[1.03] hover:-translate-y-1 transition-all duration-200 px-4 py-3 text-left flex items-center justify-between border-emerald-300/90 bg-gradient-to-br from-emerald-100 via-emerald-50/80 to-white"
          >
            <div>
              <p className="text-[11px] font-semibold text-emerald-800">Live Signal</p>
              <p className="text-xl font-display font-extrabold text-emerald-800 tabular-nums">
                {liveCount}
              </p>
              <p className="text-[10px] text-emerald-800/70 mt-0.5">Click for details</p>
            </div>
            <Bus className="h-5 w-5 text-status-success shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => {
              setTripStatusFilter('stale');
              setStatusModal('stale');
            }}
            className="bustrack-card-hover hover:scale-[1.03] hover:-translate-y-1 transition-all duration-200 px-4 py-3 text-left flex items-center justify-between border-amber-300/90 bg-gradient-to-br from-amber-100 via-amber-50/80 to-white"
          >
            <div>
              <p className="text-[11px] font-semibold text-amber-900">Stale Signal</p>
              <p className="text-xl font-display font-extrabold text-amber-900 tabular-nums">
                {staleCount}
              </p>
              <p className="text-[10px] text-amber-900/70 mt-0.5">Click for details</p>
            </div>
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => {
              setTripStatusFilter('stale');
              setStatusModal('nogps');
            }}
            className="bustrack-card-hover hover:scale-[1.03] hover:-translate-y-1 transition-all duration-200 px-4 py-3 text-left flex items-center justify-between border-slate-300/90 bg-gradient-to-br from-slate-200/80 via-slate-100/70 to-white"
          >
            <div>
              <p className="text-[11px] font-semibold text-slate-700">No GPS Yet</p>
              <p className="text-xl font-display font-extrabold text-slate-800 tabular-nums">
                {noGpsCount}
              </p>
              <p className="text-[10px] text-slate-700/70 mt-0.5">Click for details</p>
            </div>
            <Crosshair className="h-5 w-5 text-slate-600 shrink-0" />
          </button>
        </div>
      )}

      <div className={`grid grid-cols-1 xl:grid-cols-12 gap-4 ${isFullscreen ? 'flex-1 min-h-0' : ''}`}>
      {/* Map Column */}
      <div className="xl:col-span-8 bustrack-card overflow-hidden flex flex-col">
        {/* Toolbar */}
        <div className="p-3 border-b border-surface-outline flex flex-wrap items-center justify-between gap-2 bg-surface">
          <div className="flex items-center gap-1.5 bg-surface-bg p-1 rounded-control border border-surface-outline">
            <Layers className="h-3.5 w-3.5 text-ink-muted ml-1.5" />
            {(Object.keys(MAP_TILE_LAYERS) as MapLayerKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setLayerKey(key)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  layerKey === key
                    ? 'bg-primary text-white'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {MAP_TILE_LAYERS[key].label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {trips.length === 0 && routes.length > 0 && (
              <select
                value={selectedRouteId}
                onChange={(e) => setSelectedRouteId(e.target.value)}
                className="px-2.5 py-1.5 rounded-control border border-surface-outline bg-surface text-xs text-ink-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                {routes.map((r) => (
                  <option key={r.routeId} value={r.routeId}>
                    Preview: {r.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={handleFitAllBuses}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-control border border-surface-outline bg-surface hover:bg-surface-bg text-xs font-medium text-ink-primary"
              title="Fit all live buses"
            >
              <Bus className="h-3.5 w-3.5 text-primary" />
              All Buses
            </button>
            <button
              type="button"
              onClick={handleFitRoute}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-control border border-surface-outline bg-surface hover:bg-surface-bg text-xs font-medium text-ink-primary"
              title="Fit active routes and stops"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Fit Route
            </button>
            <button
              type="button"
              onClick={() => setShowRouteLine((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-control border text-xs font-medium transition-colors ${
                showRouteLine
                  ? 'border-primary/30 bg-primary-container text-primary'
                  : 'border-surface-outline bg-surface text-ink-secondary'
              }`}
              title="Toggle route polylines"
            >
              <Route className="h-3.5 w-3.5" />
              Lines
            </button>
            <button
              type="button"
              onClick={() => setShowStops((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-control border text-xs font-medium transition-colors ${
                showStops
                  ? 'border-primary/30 bg-primary-container text-primary'
                  : 'border-surface-outline bg-surface text-ink-secondary'
              }`}
              title="Toggle stop markers"
            >
              {showStops ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              Stops
            </button>
            <button
              type="button"
              onClick={() => setShowDebug((v) => !v)}
              className={`px-2.5 py-1.5 rounded-control border text-xs font-medium transition-colors ${
                showDebug
                  ? 'border-accent bg-accent-container text-amber-900'
                  : 'border-surface-outline bg-surface text-ink-secondary hover:bg-surface-bg'
              }`}
              title="Inspect live Firebase data"
            >
              Debug
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control border text-xs font-semibold transition-colors ${
                isFullscreen
                  ? 'border-primary bg-primary text-white hover:bg-primary-hover'
                  : 'border-surface-outline bg-surface hover:bg-surface-bg text-ink-primary'
              }`}
              title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen map'}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  Exit
                </>
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
            {followTripId && (
              <button
                type="button"
                onClick={() => setFollowTripId(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-control bg-primary text-white text-xs font-semibold"
              >
                <Navigation className="h-3.5 w-3.5" />
                Stop Follow
              </button>
            )}
          </div>
        </div>

        {/* Map Canvas */}
        {dataError && (
          <div className="px-4 py-2.5 bg-red-50 border-b border-red-200 flex items-center gap-2 text-xs text-red-700">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{dataError}</span>
          </div>
        )}
        {showDebug && (
          <div className="px-4 py-3 bg-slate-900 text-slate-100 text-[11px] font-mono space-y-1 max-h-44 overflow-auto">
            <div>schoolId: <span className="text-amber-300">{staff?.schoolId}</span> | activeTrips: <span className="text-emerald-300">{trips.length}</span> | rtdbKeys({rtdbKeys.length}): <span className="text-sky-300">{rtdbKeys.join(', ') || 'none'}</span></div>
            <div>tripIds: {trips.map((t) => t.tripId).join(', ') || 'none'}</div>
            <div>busesWithCoords: {enrichedTrips.filter((t) => t.location).length} / {enrichedTrips.length}</div>
            {dataError && <div className="text-red-400">error: {dataError}</div>}
          </div>
        )}
        <div className={`relative w-full bg-slate-100 ${isFullscreen ? 'flex-1 min-h-0' : 'h-[280px] sm:h-[340px] lg:h-[380px]'}`}>
          <div ref={mapContainerRef} className="h-full w-full z-0" />

          {/* Floating Back button when in Fullscreen */}
          {isFullscreen && (
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="absolute left-3 top-3 z-[400] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-surface border border-surface-outline shadow-md text-xs font-bold text-ink-primary hover:bg-primary hover:text-white hover:border-primary"
              title="Back to normal view (Esc)"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </button>
          )}

          {/* Floating Quick Map Action Buttons (right edge) */}
          <div className="absolute right-3 top-3 z-[400] flex flex-col gap-1.5">
            <button
              type="button"
              onClick={handleZoomIn}
              className="h-9 w-9 rounded-control bg-surface border border-surface-outline shadow-card flex items-center justify-center text-ink-primary hover:bg-surface-bg"
              title="Zoom in"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleZoomOut}
              className="h-9 w-9 rounded-control bg-surface border border-surface-outline shadow-card flex items-center justify-center text-ink-primary hover:bg-surface-bg"
              title="Zoom out"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleCenterSchool}
              className="h-9 w-9 rounded-control bg-surface border border-surface-outline shadow-card flex items-center justify-center text-primary hover:bg-primary-container"
              title="Center on School"
            >
              <School className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleFitAllBuses}
              className="h-9 w-9 rounded-control bg-surface border border-surface-outline shadow-card flex items-center justify-center text-status-success hover:bg-emerald-50"
              title="Fit All Active Buses"
            >
              <Bus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleRefresh}
              className="h-9 w-9 rounded-control bg-surface border border-surface-outline shadow-card flex items-center justify-center text-ink-secondary hover:bg-surface-bg"
              title="Refresh map & fit buses"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>

          {!mapReady && !mapError && (
            <div className="absolute inset-0 flex items-center justify-center bg-surface-bg/80 z-10">
              <p className="text-sm text-ink-secondary">Loading map...</p>
            </div>
          )}
          {mapError && (
            <div className="absolute inset-0 flex items-center justify-center bg-surface-bg z-10 p-6 text-center">
              <div>
                <AlertTriangle className="h-8 w-8 text-status-error mx-auto" />
                <p className="mt-2 text-sm font-medium text-ink-primary">{mapError}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Active Trips Side Panel */}
      <div className={`xl:col-span-4 bustrack-card flex flex-col ${isFullscreen ? 'min-h-0' : 'max-h-[440px]'}`}>
        <div className="p-4 border-b border-surface-outline space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-status-success" />
              <h2 className="text-sm font-display font-bold text-ink-primary">Active Trips</h2>
            </div>
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums bg-emerald-50 text-status-success">
              {visibleTrips.length} / {enrichedTrips.length}
            </span>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={tripSearch}
              onChange={(e) => setTripSearch(e.target.value)}
              placeholder="Search bus, route, driver..."
              className="w-full pl-8 pr-2.5 py-1.5 rounded-control border border-surface-outline bg-surface-bg text-xs focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="flex items-center gap-1.5">
            {(
              [
                ['all', `All (${enrichedTrips.length})`],
                ['live', `Live (${liveCount})`],
                ['stale', `Stale (${staleCount + noGpsCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTripStatusFilter(key)}
                className={`flex-1 px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  tripStatusFilter === key
                    ? 'bg-primary text-white'
                    : 'bg-surface-bg text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          {visibleTrips.length === 0 ? (
            <div className="py-10 px-4 text-center">
              <Route className="h-8 w-8 text-ink-muted mx-auto" />
              <p className="mt-2 text-sm font-medium text-ink-primary">
                {enrichedTrips.length === 0 ? 'No active trips right now' : 'No matching trips'}
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                {enrichedTrips.length === 0
                  ? 'Select a route above the map to preview its ordered stops and OSRM path.'
                  : 'Try clearing your search or status filter.'}
              </p>
            </div>
          ) : (
            visibleTrips.map(({ trip, location, stale }) => {
              const isFollowing = followTripId === trip.tripId;
              return (
                <div
                  key={trip.tripId}
                  onClick={() => {
                    if (location && mapRef.current) {
                      mapRef.current.setView([location.lat, location.lng], 15, { animate: true });
                    }
                  }}
                  className={`p-3.5 rounded-control border cursor-pointer transition-colors ${
                    isFollowing
                      ? 'border-primary bg-primary-container/50'
                      : 'border-surface-outline bg-surface hover:border-primary/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Bus className="h-4 w-4 text-primary shrink-0" />
                        <span className="font-mono text-sm font-semibold text-ink-primary">
                          {trip.busNumber}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            !location
                              ? 'bg-slate-100 text-ink-muted'
                              : stale
                                ? 'bg-accent-container text-amber-800'
                                : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {!location ? 'No GPS' : stale ? 'Stale' : 'Live'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-primary-container text-primary text-[10px] font-medium">
                          {trip.direction === 'morning_pickup' ? 'AM' : 'PM'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-ink-primary font-medium truncate">
                        {trip.routeName}
                      </p>
                      <p className="text-xs text-ink-secondary truncate">
                        Driver: {trip.driverName}
                      </p>
                      {location ? (
                        <div className="mt-1.5 space-y-1 text-[11px]">
                          <div className="flex items-center gap-1 text-ink-primary font-medium min-w-0">
                            <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />
                            <LivePlaceLabel lat={location.lat} lng={location.lng} />
                          </div>
                          {(() => {
                            const routeObj = routes.find((r) => r.routeId === trip.routeId);
                            const stops =
                              trip.stopsSnapshot && trip.stopsSnapshot.length > 0
                                ? trip.stopsSnapshot
                                : routeObj?.stops || [];
                            const info = getNearestStopInfo(
                              location,
                              stops,
                              schoolConfig.defaultGeofenceRadiusMeters,
                            );
                            if (!info) return null;
                            return (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                    info.atStop
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-blue-100 text-[#1E3A8A]'
                                  }`}
                                >
                                  {info.atStop
                                    ? `At stop: ${info.stopName}`
                                    : `Near: ${info.stopName} (${formatKm(info.distKm)})`}
                                </span>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-900">
                                  {info.nextStopName
                                    ? `Next: ${info.nextStopName}${info.nextStopDistKm !== null ? ` (${formatKm(info.nextStopDistKm)})` : ''}`
                                    : 'Final Stop'}
                                </span>
                              </div>
                            );
                          })()}
                          <p className="text-ink-muted tabular-nums">
                            {formatRelativeTime(location.timestamp)}
                            {typeof location.speed === 'number'
                              ? ` · ${Math.round(location.speed * 3.6)} km/h`
                              : ''}
                          </p>
                        </div>
                      ) : (
                        <p className="mt-1 text-[11px] text-ink-muted">No GPS signal received yet</p>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => {
                        const nextId = isFollowing ? null : trip.tripId;
                        setFollowTripId(nextId);
                        if (nextId && location && mapRef.current) {
                          mapRef.current.setView([location.lat, location.lng], 15, { animate: true });
                        }
                      }}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        isFollowing
                          ? 'bg-primary text-white'
                          : 'bg-surface-bg border border-surface-outline text-ink-primary hover:bg-primary-container'
                      }`}
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                      {isFollowing ? 'Following' : 'Follow Bus'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCancelTarget(trip);
                        setCancelReason('');
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-status-error transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
      </div>

      {/* Cancel Trip Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-primary/40 p-4">
          <div className="bustrack-card w-full max-w-md p-5">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-display font-bold text-ink-primary">
                  Cancel Trip — {cancelTarget.busNumber}
                </h3>
                <p className="text-xs text-ink-secondary mt-0.5">{cancelTarget.routeName}</p>
              </div>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="p-1 rounded-lg text-ink-muted hover:bg-surface-bg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4">
              <label className="block text-xs font-medium text-ink-primary mb-1.5">
                Cancellation Reason (required)
              </label>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g., Bus breakdown, weather delay, route suspended..."
                className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm focus:outline-none focus:ring-2 focus:ring-status-error/20 focus:border-status-error"
              />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="px-3.5 py-2 rounded-control border border-surface-outline text-xs font-semibold text-ink-secondary hover:bg-surface-bg"
              >
                Keep Trip
              </button>
              <button
                type="button"
                disabled={!cancelReason.trim() || cancelling}
                onClick={() => void handleCancelTrip()}
                className="px-3.5 py-2 rounded-control bg-status-error hover:bg-red-600 text-white text-xs font-semibold disabled:opacity-50"
              >
                {cancelling ? 'Cancelling...' : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Live Status Details Modal */}
      {statusModal && (() => {
        const meta = {
          active: {
            title: 'Active Trips',
            desc: 'All trips currently started/in transit on the road right now.',
            list: enrichedTrips,
            emptyText: 'No active trips are running right now. Start a trip from the Driver app to see it live here.',
            badge: 'bg-blue-100 text-[#1E3A8A]',
          },
          live: {
            title: 'Live Signal Buses',
            desc: `Buses actively sending fresh GPS updates within the last ${schoolConfig.staleLocationThresholdSeconds} seconds.`,
            list: enrichedTrips.filter((t) => t.location && !t.stale),
            emptyText: 'No buses are currently sending fresh live GPS signals.',
            badge: 'bg-emerald-100 text-emerald-800',
          },
          stale: {
            title: 'Stale Signal Buses',
            desc: `Buses that sent GPS earlier, but haven't updated in over ${schoolConfig.staleLocationThresholdSeconds}s (lost internet, GPS turned off, or app closed).`,
            list: enrichedTrips.filter((t) => t.location && t.stale),
            emptyText: 'All clear! None of your active buses have lost their GPS signal.',
            badge: 'bg-amber-100 text-amber-900',
          },
          nogps: {
            title: 'No GPS Yet',
            desc: 'Active trips that have started, but no GPS coordinates have been received from the driver phone yet.',
            list: enrichedTrips.filter((t) => !t.location),
            emptyText: 'No trips are waiting for their first GPS signal.',
            badge: 'bg-slate-200 text-slate-800',
          },
        }[statusModal];

        return (
          <div
            className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/55 p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setStatusModal(null);
            }}
          >
            <div className="bustrack-card w-full max-w-lg p-5 space-y-4 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-display font-bold text-ink-primary">
                      {meta.title}
                    </h3>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold tabular-nums ${meta.badge}`}>
                      {meta.list.length}
                    </span>
                  </div>
                  <p className="text-xs text-ink-secondary mt-1">{meta.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setStatusModal(null)}
                  className="p-1 rounded-lg text-ink-muted hover:bg-surface-bg"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {meta.list.length === 0 ? (
                <p className="py-5 text-center text-sm text-ink-secondary bg-surface-bg rounded-control border border-surface-outline px-4">
                  {meta.emptyText}
                </p>
              ) : (
                <ul className="space-y-2 max-h-72 overflow-y-auto">
                  {meta.list.map(({ trip, location, stale }) => (
                    <li
                      key={trip.tripId}
                      className="p-3 rounded-control border border-surface-outline bg-surface-bg flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-ink-primary">
                          {trip.busNumber}{' '}
                          <span className="font-sans font-medium text-ink-secondary">
                            · {trip.routeName}
                          </span>
                        </p>
                        <p className="text-ink-muted mt-0.5">
                          Driver: {trip.driverName} ·{' '}
                          {location ? formatRelativeTime(location.timestamp) : 'No GPS yet'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setStatusModal(null);
                          if (location && mapRef.current) {
                            setFollowTripId(trip.tripId);
                            mapRef.current.setView([location.lat, location.lng], 15, {
                              animate: true,
                            });
                          }
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 ${
                          !location
                            ? 'bg-slate-200 text-slate-700'
                            : stale
                              ? 'bg-amber-500 text-white'
                              : 'bg-emerald-600 text-white'
                        }`}
                      >
                        {location ? 'Locate' : 'Waiting'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex justify-end pt-2 border-t border-surface-outline">
                <button
                  type="button"
                  onClick={() => setStatusModal(null)}
                  className="px-4 py-2 rounded-control bg-primary hover:bg-primary-hover text-white text-xs font-semibold"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
