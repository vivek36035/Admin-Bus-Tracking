import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Edit2,
  Layers,
  MapPin,
  Maximize2,
  Plus,
  Route,
  School,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../services/api';
import type { RouteRecord, RouteStop, SchoolConfig } from '../types/models';
import { reverseGeocode, searchPlacesIndia, type PlaceSuggestion } from '../utils/geocoding';
import { escapeHtml, loadLeaflet, MAP_TILE_LAYERS, type LeafletLib, type MapLayerKey } from '../utils/leaflet';
import { computeStopDistances, distanceKm, fetchOsrmPolyline, formatKm } from '../utils/routing';

export function RoutesPage() {
  const { staff } = useAuth();
  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [schoolConfig, setSchoolConfig] = useState<SchoolConfig | null>(null);
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingRoute, setEditingRoute] = useState<RouteRecord | null>(null);
  const [form, setForm] = useState({
    name: '',
    code: '',
    description: '',
    active: true,
    stops: [] as RouteStop[],
  });
  const [placeQuery, setPlaceQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [saving, setSaving] = useState(false);
  const [layerKey, setLayerKey] = useState<MapLayerKey>('default');
  const [mapReady, setMapReady] = useState(false);
  const [pendingStop, setPendingStop] = useState<RouteStop | null>(null);
  const [deleteStopTarget, setDeleteStopTarget] = useState<{ index: number; stop: RouteStop } | null>(null);
  const [initialFormSnapshot, setInitialFormSnapshot] = useState('');
  const [unsavedPromptOpen, setUnsavedPromptOpen] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const leafletRef = useRef<LeafletLib | null>(null);
  const tileLayerRef = useRef<any>(null);
  const layerRef = useRef<any>(null);

  useEffect(() => {
    if (!db || !staff) return;
    const unsubRoutes = onSnapshot(
      query(collection(db, 'routes'), where('schoolId', '==', staff.schoolId)),
      (snap) => {
        setRoutes(
          snap.docs.map((d) => ({
            routeId: d.id,
            ...(d.data() as Omit<RouteRecord, 'routeId'>),
            stops: Array.isArray(d.data().stops) ? d.data().stops : [],
          })),
        );
      },
    );
    const unsubSchool = onSnapshot(doc(db, 'schools', staff.schoolId), (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      setSchoolConfig({
        schoolId: staff.schoolId,
        name: d.name || 'School Campus',
        schoolLat: typeof d.schoolLat === 'number' ? d.schoolLat : null,
        schoolLng: typeof d.schoolLng === 'number' ? d.schoolLng : null,
        schoolLocationName: d.schoolLocationName || 'School Campus',
        staleLocationThresholdSeconds: d.staleLocationThresholdSeconds ?? 45,
        defaultGeofenceRadiusMeters: d.defaultGeofenceRadiusMeters ?? 250,
      });
    });
    return () => {
      unsubRoutes();
      unsubSchool();
    };
  }, [staff]);

  // Debounced Nominatim autocomplete
  useEffect(() => {
    if (!builderOpen || placeQuery.trim().length < 3) {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void searchPlacesIndia(placeQuery).then(setSuggestions);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [placeQuery, builderOpen]);

  // Initialize mini Leaflet map inside Route Builder modal
  useEffect(() => {
    if (!builderOpen) return;
    let cancelled = false;

    async function init() {
      if (!mapContainerRef.current) return;
      try {
        const L = await loadLeaflet();
        if (cancelled || !mapContainerRef.current) return;
        leafletRef.current = L;

        const center: [number, number] =
          schoolConfig?.schoolLat !== null &&
          schoolConfig?.schoolLng !== null &&
          schoolConfig?.schoolLat !== undefined &&
          schoolConfig?.schoolLng !== undefined
            ? [schoolConfig.schoolLat, schoolConfig.schoolLng]
            : form.stops[0]
              ? [form.stops[0].lat, form.stops[0].lng]
              : [18.5204, 73.8567];

        const map = L.map(mapContainerRef.current, { center, zoom: 12 });
        const cfg = MAP_TILE_LAYERS[layerKey];
        tileLayerRef.current = L.tileLayer(cfg.url, {
          attribution: cfg.attribution,
          maxZoom: cfg.maxZoom,
        }).addTo(map);
        layerRef.current = L.layerGroup().addTo(map);

        map.on('click', async (ev: any) => {
          const lat = Number(ev.latlng.lat);
          const lng = Number(ev.latlng.lng);
          const defaultRadius = schoolConfig?.defaultGeofenceRadiusMeters ?? 250;
          // Show centered confirmation modal immediately with loading placeholder name
          setPendingStop({
            stopId: `stop_${Date.now()}`,
            name: 'Loading place name...',
            order: 0,
            lat,
            lng,
            plannedMorningTime: '',
            plannedAfternoonTime: '',
            geofenceRadiusMeters: defaultRadius,
          });
          const name = await reverseGeocode(lat, lng);
          setPendingStop((prev) =>
            prev && prev.lat === lat && prev.lng === lng && prev.name === 'Loading place name...'
              ? { ...prev, name }
              : prev,
          );
        });

        mapRef.current = map;
        setMapReady(true);
        window.setTimeout(() => map.invalidateSize(), 150);
      } catch (err) {
        console.error('[RoutesPage map init]', err);
        window.alert(err instanceof Error ? err.message : 'Failed to load map.');
      }
    }

    void init();
    return () => {
      cancelled = true;
      setMapReady(false);
      tileLayerRef.current = null;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, [builderOpen]);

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

  const hasFittedBuilderRef = useRef(false);

  const fitBuilderRoute = () => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    const pts: Array<[number, number]> = form.stops.map((s) => [s.lat, s.lng]);
    if (pendingStop) pts.push([pendingStop.lat, pendingStop.lng]);
    if (
      pts.length === 0 &&
      schoolConfig?.schoolLat !== null &&
      schoolConfig?.schoolLng !== null &&
      schoolConfig?.schoolLat !== undefined &&
      schoolConfig?.schoolLng !== undefined
    ) {
      pts.push([schoolConfig.schoolLat, schoolConfig.schoolLng]);
    }
    if (pts.length === 1) {
      map.setView(pts[0], 14, { animate: true });
    } else if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), { padding: [36, 36] });
    }
  };

  // Draw current route stops, school marker, pending stop preview & OSRM polyline
  useEffect(() => {
    const L = leafletRef.current;
    const layer = layerRef.current;
    const map = mapRef.current;
    if (!L || !layer || !map || !builderOpen || !mapReady) return;
    let cancelled = false;
    layer.clearLayers();

    // School marker for geographic context
    if (
      schoolConfig?.schoolLat !== null &&
      schoolConfig?.schoolLng !== null &&
      schoolConfig?.schoolLat !== undefined &&
      schoolConfig?.schoolLng !== undefined
    ) {
      const schoolIcon = L.divIcon({
        className: '',
        html: `<div style="background:#1E3A8A;color:#F59E0B;border:2px solid #fff;border-radius:8px;width:26px;height:26px;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(15,23,42,.25);font-size:12px;font-weight:700;">S</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
      L.marker([schoolConfig.schoolLat, schoolConfig.schoolLng], { icon: schoolIcon })
        .bindPopup(`<strong>${escapeHtml(schoolConfig.name)}</strong>`)
        .addTo(layer);
    }

    // Current route ordered stops
    form.stops.forEach((s, idx) => {
      const icon = L.divIcon({
        className: '',
        html: `<div style="width:24px;height:24px;border-radius:9999px;background:#F59E0B;color:#0F172A;border:2px solid #1E3A8A;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;box-shadow:0 2px 6px rgba(15,23,42,.25);">${idx + 1}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker([s.lat, s.lng], { icon })
        .bindPopup(`<strong>#${idx + 1} ${escapeHtml(s.name)}</strong>`)
        .addTo(layer);
    });

    // Pending stop preview marker + dashed connector from last stop
    if (pendingStop) {
      L.circleMarker([pendingStop.lat, pendingStop.lng], {
        radius: 9,
        color: '#FFFFFF',
        weight: 2.5,
        fillColor: '#10B981',
        fillOpacity: 1,
      })
        .bindPopup(`<strong>New: ${escapeHtml(pendingStop.name)}</strong>`)
        .addTo(layer);
      if (form.stops.length > 0) {
        const last = form.stops[form.stops.length - 1];
        L.polyline(
          [
            [last.lat, last.lng],
            [pendingStop.lat, pendingStop.lng],
          ],
          { color: '#10B981', weight: 3, dashArray: '6,6', opacity: 0.9 },
        ).addTo(layer);
      }
    }

    // OSRM road-following polyline for the current route
    if (form.stops.length >= 2) {
      void fetchOsrmPolyline(form.stops).then((coords) => {
        if (!cancelled && coords.length >= 2) {
          L.polyline(coords, { color: '#1E3A8A', weight: 4, opacity: 0.85 }).addTo(layer);
        }
      });
    }

    // Auto-fit once when builder opens so the entire current route is immediately visible
    if (!hasFittedBuilderRef.current) {
      hasFittedBuilderRef.current = true;
      window.setTimeout(() => fitBuilderRoute(), 180);
    }

    return () => {
      cancelled = true;
    };
  }, [form.stops, pendingStop, builderOpen, mapReady, schoolConfig]);

  useEffect(() => {
    if (!builderOpen) {
      hasFittedBuilderRef.current = false;
    }
  }, [builderOpen]);

  const filteredRoutes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return routes;
    return routes.filter(
      (r) =>
        r.name?.toLowerCase().includes(q) ||
        r.code?.toLowerCase().includes(q) ||
        r.description?.toLowerCase().includes(q) ||
        r.stops.some((s) => s.name?.toLowerCase().includes(q)),
    );
  }, [routes, search]);

  const openNewRoute = () => {
    const empty = { name: '', code: '', description: '', active: true, stops: [] as RouteStop[] };
    setEditingRoute(null);
    setForm(empty);
    setInitialFormSnapshot(JSON.stringify(empty));
    setUnsavedPromptOpen(false);
    setPlaceQuery('');
    setSuggestions([]);
    setBuilderOpen(true);
  };

  const openEditRoute = (r: RouteRecord) => {
    const initial = {
      name: r.name || '',
      code: r.code || '',
      description: r.description || '',
      active: r.active !== false,
      stops: [...r.stops].sort((a, b) => a.order - b.order),
    };
    setEditingRoute(r);
    setForm(initial);
    setInitialFormSnapshot(JSON.stringify(initial));
    setUnsavedPromptOpen(false);
    setPlaceQuery('');
    setSuggestions([]);
    setBuilderOpen(true);
  };

  const hasUnsavedChanges =
    builderOpen && initialFormSnapshot !== '' && JSON.stringify(form) !== initialFormSnapshot;

  const requestCloseBuilder = () => {
    if (hasUnsavedChanges) {
      setUnsavedPromptOpen(true);
      return;
    }
    setBuilderOpen(false);
  };

  // Warn when refreshing/closing browser tab with unsaved route changes
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  // Intercept Escape key when Route Builder is open
  useEffect(() => {
    if (!builderOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pendingStop && !deleteStopTarget && !unsavedPromptOpen) {
        e.preventDefault();
        requestCloseBuilder();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [builderOpen, hasUnsavedChanges, pendingStop, deleteStopTarget, unsavedPromptOpen]);

  const addSuggestedStop = (p: PlaceSuggestion) => {
    setPendingStop({
      stopId: `stop_${Date.now()}`,
      name: p.shortName,
      order: form.stops.length,
      lat: p.lat,
      lng: p.lng,
      plannedMorningTime: '',
      plannedAfternoonTime: '',
      geofenceRadiusMeters: schoolConfig?.defaultGeofenceRadiusMeters ?? 250,
    });
    setPlaceQuery('');
    setSuggestions([]);
    mapRef.current?.setView([p.lat, p.lng], 14);
  };

  const confirmAddPendingStop = () => {
    if (!pendingStop || !pendingStop.name.trim()) return;
    setForm((prev) => ({
      ...prev,
      stops: [
        ...prev.stops,
        {
          ...pendingStop,
          name: pendingStop.name.trim(),
          order: prev.stops.length,
        },
      ],
    }));
    setPendingStop(null);
  };

  const moveStop = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= form.stops.length) return;
    setForm((prev) => {
      const next = [...prev.stops];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return { ...prev, stops: next.map((s, i) => ({ ...s, order: i })) };
    });
  };

  const saveRouteChanges = async () => {
    if (!db || !staff || !form.name.trim()) return;
    setSaving(true);
    try {
      const normalizedStops = form.stops.map((s, i) => ({ ...s, order: i }));
      const payload = {
        schoolId: staff.schoolId,
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        description: form.description.trim(),
        active: form.active,
        stops: normalizedStops,
        updatedAt: serverTimestamp(),
      };
      if (editingRoute) {
        await updateDoc(doc(db, 'routes', editingRoute.routeId), payload);
        await apiRequest('/operations/sync/route', {
          method: 'POST',
          body: JSON.stringify({
            routeId: editingRoute.routeId,
            routeName: payload.name,
            stopsSnapshot: normalizedStops,
          }),
        }).catch(() => undefined);
      } else {
        await addDoc(collection(db, 'routes'), {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
      setUnsavedPromptOpen(false);
      setBuilderOpen(false);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to save route.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRoute = async (e: FormEvent) => {
    e.preventDefault();
    await saveRouteChanges();
  };

  const handleDeleteRoute = async (r: RouteRecord) => {
    if (!db || !window.confirm(`Delete route "${r.name}"?`)) return;
    try {
      await deleteDoc(doc(db, 'routes', r.routeId));
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to delete route.');
    }
  };

  const handleApplySchoolStopToAll = async () => {
    if (
      !db ||
      !schoolConfig ||
      schoolConfig.schoolLat === null ||
      schoolConfig.schoolLng === null
    ) {
      window.alert('Set the School Location in Settings first before applying it to all routes.');
      return;
    }
    if (!window.confirm('Append the School Campus stop to all routes that do not already have it?')) {
      return;
    }
    try {
      const firestore = db;
      const updates: Array<{ route: RouteRecord; stops: RouteStop[] }> = [];
      routes.forEach((r) => {
        const hasSchool = r.stops.some(
          (s) =>
            Math.abs(s.lat - schoolConfig.schoolLat!) < 0.0005 &&
            Math.abs(s.lng - schoolConfig.schoolLng!) < 0.0005,
        );
        if (!hasSchool) {
          updates.push({
            route: r,
            stops: [
              ...r.stops,
              {
                stopId: 'school_campus',
                name: schoolConfig.schoolLocationName || schoolConfig.name,
                order: r.stops.length,
                lat: schoolConfig.schoolLat!,
                lng: schoolConfig.schoolLng!,
                geofenceRadiusMeters: schoolConfig.defaultGeofenceRadiusMeters,
              },
            ],
          });
        }
      });
      if (updates.length === 0) {
        window.alert('All routes already include the School stop.');
        return;
      }
      for (let i = 0; i < updates.length; i += 400) {
        const batch = writeBatch(firestore);
        updates.slice(i, i + 400).forEach(({ route, stops }) => {
          batch.update(doc(firestore, 'routes', route.routeId), {
            stops,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
      await Promise.all(
        updates.map(({ route, stops }) =>
          apiRequest('/operations/sync/route', {
            method: 'POST',
            body: JSON.stringify({
              routeId: route.routeId,
              routeName: route.name,
              stopsSnapshot: stops,
            }),
          }).catch(() => undefined),
        ),
      );
      window.alert(`Added School stop to ${updates.length} route(s).`);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to apply school stop to routes.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search routes or stops..."
            className="w-full pl-9 pr-3 py-2 rounded-control border border-surface-outline bg-surface text-sm"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleApplySchoolStopToAll()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-control border border-surface-outline bg-surface hover:bg-surface-bg text-xs font-semibold text-ink-primary"
          >
            <School className="h-4 w-4" />
            Apply School Stop to All
          </button>
          <button
            type="button"
            onClick={openNewRoute}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-primary hover:bg-primary-hover text-white text-sm font-semibold"
          >
            <Plus className="h-4 w-4" />
            New Route
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {filteredRoutes.length === 0 ? (
          <div className="bustrack-card p-10 text-center">
            <Route className="h-8 w-8 text-ink-muted mx-auto" />
            <p className="mt-2 text-sm font-medium text-ink-primary">No routes found</p>
            <p className="mt-1 text-xs text-ink-secondary">
              Create your first route and click on the map to add ordered stops.
            </p>
          </div>
        ) : (
          filteredRoutes.map((r) => {
            const expanded = expandedId === r.routeId;
            const stops = [...r.stops].sort((a, b) => a.order - b.order);
            const dist = computeStopDistances(stops);
            return (
              <div
                key={r.routeId}
                className={`bustrack-card-hover overflow-hidden ${
                  r.active
                    ? 'border-l-4 border-l-emerald-500 border-emerald-300/80 bg-gradient-to-br from-emerald-100/90 via-emerald-50/70 to-white'
                    : 'border-l-4 border-l-slate-400 border-slate-300/80 bg-gradient-to-br from-slate-100 via-slate-50/70 to-white'
                }`}
              >
                <div className="p-4 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : r.routeId)}
                    className="flex-1 flex items-center gap-3 text-left min-w-0"
                  >
                    <div className="h-9 w-9 rounded-control bg-primary-container text-primary flex items-center justify-center shrink-0">
                      <Route className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-display font-bold text-ink-primary truncate">
                          {r.name}
                        </span>
                        {r.code && (
                          <span className="px-2 py-0.5 rounded bg-surface-bg border border-surface-outline font-mono text-[11px] text-ink-secondary">
                            {r.code}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            r.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-ink-muted'
                          }`}
                        >
                          {r.active ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      <p className="text-xs text-ink-secondary mt-0.5 tabular-nums">
                        {stops.length} stop(s)
                        {stops.length >= 2 ? ` · ${formatKm(dist.totalKm)} total` : ''}
                        {r.description ? ` · ${r.description}` : ''}
                      </p>
                    </div>
                    {expanded ? (
                      <ChevronUp className="h-4 w-4 text-ink-muted ml-auto shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-ink-muted ml-auto shrink-0" />
                    )}
                  </button>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => openEditRoute(r)} className="p-1.5 rounded-lg text-ink-secondary hover:bg-primary-container hover:text-primary">
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => void handleDeleteRoute(r)} className="p-1.5 rounded-lg text-ink-secondary hover:bg-red-50 hover:text-status-error">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="border-t border-surface-outline bg-surface-bg/50 px-4 py-3">
                    {stops.length === 0 ? (
                      <p className="text-xs text-ink-muted">No stops configured on this route.</p>
                    ) : (
                      <ol className="space-y-2">
                        {stops.map((st, idx) => (
                          <li key={st.stopId || idx} className="flex flex-wrap items-center justify-between gap-2 text-xs bg-surface border border-surface-outline rounded-control px-3 py-2">
                            <div className="flex items-center gap-2">
                              <span className="h-5 w-5 rounded-full bg-primary text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                                {idx + 1}
                              </span>
                              <span className="font-medium text-ink-primary">{st.name}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2.5 text-ink-secondary tabular-nums">
                              <span className="px-2 py-0.5 rounded bg-primary-container text-primary font-semibold text-[11px]">
                                {idx === 0
                                  ? 'Start (0.0 km)'
                                  : `${formatKm(dist.fromStartKm[idx])} (+${formatKm(dist.segmentKm[idx])})`}
                              </span>
                              {st.plannedMorningTime && <span>AM: {st.plannedMorningTime}</span>}
                              {st.plannedAfternoonTime && <span>PM: {st.plannedAfternoonTime}</span>}
                              <span>Geofence: {st.geofenceRadiusMeters ?? 250}m</span>
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Interactive Route Builder Modal */}
      {builderOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink-primary/40 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              requestCloseBuilder();
            }
          }}
        >
          <form
            onSubmit={handleSaveRoute}
            className="bustrack-card w-full max-w-5xl max-h-[92vh] overflow-y-auto p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">
                {editingRoute ? `Edit Route — ${editingRoute.name}` : 'Create Route & Stops'}
              </h3>
              <button type="button" onClick={requestCloseBuilder} className="p-1 rounded-lg hover:bg-surface-bg">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left Form + Stops */}
              <div className="lg:col-span-6 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="block text-xs font-medium mb-1">Route Name *</label>
                    <input
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="North Express"
                      className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Code</label>
                    <input
                      value={form.code}
                      onChange={(e) => setForm({ ...form, code: e.target.value })}
                      placeholder="R-01"
                      className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm font-mono uppercase"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Description</label>
                  <input
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
                  />
                </div>

                {/* Nominatim Place Search */}
                <div className="relative">
                  <label className="block text-xs font-medium mb-1">Add Stop (Search or Click Map)</label>
                  <div className="relative">
                    <MapPin className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={placeQuery}
                      onChange={(e) => setPlaceQuery(e.target.value)}
                      placeholder="Search place in India (Nominatim)..."
                      className="w-full pl-9 pr-3 py-2 rounded-control border border-surface-outline text-sm"
                    />
                  </div>
                  {suggestions.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1 bg-surface border border-surface-outline rounded-control shadow-lg z-20 max-h-48 overflow-y-auto">
                      {suggestions.map((sg) => (
                        <button
                          key={`${sg.lat}-${sg.lng}`}
                          type="button"
                          onClick={() => addSuggestedStop(sg)}
                          className="w-full text-left px-3 py-2 text-xs hover:bg-primary-container border-b border-surface-outline last:border-b-0"
                        >
                          <p className="font-semibold text-ink-primary">{sg.shortName}</p>
                          <p className="text-ink-muted truncate">{sg.displayName}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Ordered Stops List */}
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {form.stops.length >= 2 && (
                    <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-primary-container/70 text-[11px] font-semibold text-primary tabular-nums">
                      <span>{form.stops.length} stops configured</span>
                      <span>Total: {formatKm(computeStopDistances(form.stops).totalKm)}</span>
                    </div>
                  )}
                  {(() => {
                    const builderDist = computeStopDistances(form.stops);
                    return form.stops.map((st, idx) => (
                    <div key={st.stopId} className="p-2.5 rounded-control border border-surface-outline bg-surface-bg space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="h-5 w-5 rounded-full bg-primary text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <input
                          value={st.name}
                          onChange={(e) => {
                            const next = [...form.stops];
                            next[idx] = { ...st, name: e.target.value };
                            setForm({ ...form, stops: next });
                          }}
                          className="flex-1 px-2 py-1 rounded border border-surface-outline text-xs bg-surface"
                        />
                        <span className="text-[10px] font-mono font-semibold text-primary whitespace-nowrap tabular-nums">
                          {idx === 0 ? '0.0 km' : formatKm(builderDist.fromStartKm[idx])}
                        </span>
                        <button type="button" onClick={() => moveStop(idx, -1)} className="p-1 text-ink-muted hover:text-ink-primary">
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={() => moveStop(idx, 1)} className="p-1 text-ink-muted hover:text-ink-primary">
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteStopTarget({ index: idx, stop: st })}
                          className="p-1 text-ink-muted hover:text-status-error"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="time"
                          value={st.plannedMorningTime || ''}
                          onChange={(e) => {
                            const next = [...form.stops];
                            next[idx] = { ...st, plannedMorningTime: e.target.value };
                            setForm({ ...form, stops: next });
                          }}
                          title="Morning time"
                          className="px-2 py-1 rounded border border-surface-outline text-[11px] bg-surface"
                        />
                        <input
                          type="time"
                          value={st.plannedAfternoonTime || ''}
                          onChange={(e) => {
                            const next = [...form.stops];
                            next[idx] = { ...st, plannedAfternoonTime: e.target.value };
                            setForm({ ...form, stops: next });
                          }}
                          title="Afternoon time"
                          className="px-2 py-1 rounded border border-surface-outline text-[11px] bg-surface"
                        />
                        <input
                          type="number"
                          min={50}
                          value={st.geofenceRadiusMeters ?? 250}
                          onChange={(e) => {
                            const next = [...form.stops];
                            next[idx] = { ...st, geofenceRadiusMeters: Number(e.target.value) || 250 };
                            setForm({ ...form, stops: next });
                          }}
                          title="Geofence radius (meters)"
                          className="px-2 py-1 rounded border border-surface-outline text-[11px] bg-surface tabular-nums"
                        />
                      </div>
                    </div>
                  ));
                  })()}
                </div>
              </div>

              {/* Right Map Picker */}
              <div className="lg:col-span-6 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1 bg-surface-bg p-1 rounded-control border border-surface-outline">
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
                  <button
                    type="button"
                    onClick={fitBuilderRoute}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control border border-surface-outline bg-surface hover:bg-surface-bg text-xs font-medium text-ink-primary"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    Fit Route
                  </button>
                </div>
                <div className="rounded-control border border-surface-outline overflow-hidden h-[280px] sm:h-[360px] lg:h-[390px] bg-slate-100">
                  <div ref={mapContainerRef} className="h-full w-full" />
                </div>
                <p className="text-[11px] text-ink-muted">
                  Click anywhere on the map to add a stop and auto-fill its name using Nominatim.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-surface-outline">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm({ ...form, active: e.target.checked })}
                />
                Active route
              </label>
              <div className="flex gap-2">
                <button type="button" onClick={requestCloseBuilder} className="px-4 py-2 rounded-control border border-surface-outline text-xs font-semibold">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-control bg-primary text-white text-xs font-semibold disabled:opacity-50">
                  {saving ? 'Saving...' : 'Save Route'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Centered Confirm Add Stop Modal */}
      {pendingStop && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/55 backdrop-blur-[1px] p-4">
          <div className="bustrack-card w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-accent-container text-amber-700 flex items-center justify-center shrink-0">
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-display font-bold text-ink-primary">
                    Add This Stop?
                  </h3>
                  <p className="text-[11px] font-mono text-ink-muted tabular-nums">
                    {pendingStop.lat.toFixed(5)}, {pendingStop.lng.toFixed(5)}
                  </p>
                  {form.stops.length > 0 && (() => {
                    const last = form.stops[form.stops.length - 1];
                    const seg = distanceKm(last.lat, last.lng, pendingStop.lat, pendingStop.lng);
                    const total = computeStopDistances(form.stops).totalKm + seg;
                    return (
                      <p className="text-[11px] font-semibold text-primary mt-0.5 tabular-nums">
                        +{formatKm(seg)} from previous stop · {formatKm(total)} from Stop 1
                      </p>
                    );
                  })()}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingStop(null)}
                className="p-1 rounded-lg text-ink-muted hover:bg-surface-bg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-ink-primary mb-1">
                  Stop Name *
                </label>
                <input
                  value={pendingStop.name}
                  onChange={(e) => setPendingStop({ ...pendingStop, name: e.target.value })}
                  placeholder="Enter stop name"
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-ink-secondary mb-1">
                    Morning (AM)
                  </label>
                  <input
                    type="time"
                    value={pendingStop.plannedMorningTime || ''}
                    onChange={(e) =>
                      setPendingStop({ ...pendingStop, plannedMorningTime: e.target.value })
                    }
                    className="w-full px-2 py-2 rounded-control border border-surface-outline text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-ink-secondary mb-1">
                    Afternoon (PM)
                  </label>
                  <input
                    type="time"
                    value={pendingStop.plannedAfternoonTime || ''}
                    onChange={(e) =>
                      setPendingStop({ ...pendingStop, plannedAfternoonTime: e.target.value })
                    }
                    className="w-full px-2 py-2 rounded-control border border-surface-outline text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-ink-secondary mb-1">
                    Geofence (m)
                  </label>
                  <input
                    type="number"
                    min={50}
                    value={pendingStop.geofenceRadiusMeters ?? 250}
                    onChange={(e) =>
                      setPendingStop({
                        ...pendingStop,
                        geofenceRadiusMeters: Number(e.target.value) || 250,
                      })
                    }
                    className="w-full px-2 py-2 rounded-control border border-surface-outline text-xs tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-surface-outline">
              <button
                type="button"
                onClick={() => setPendingStop(null)}
                className="px-4 py-2 rounded-control border border-surface-outline text-xs font-semibold text-ink-secondary hover:bg-surface-bg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!pendingStop.name.trim() || pendingStop.name === 'Loading place name...'}
                onClick={confirmAddPendingStop}
                className="px-4 py-2 rounded-control bg-primary hover:bg-primary-hover text-white text-xs font-semibold disabled:opacity-50"
              >
                Add Stop
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Confirm Delete Stop Modal */}
      {deleteStopTarget && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/55 backdrop-blur-[1px] p-4">
          <div className="bustrack-card w-full max-w-sm p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-red-50 text-status-error flex items-center justify-center shrink-0">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-display font-bold text-ink-primary">
                    Delete This Stop?
                  </h3>
                  <p className="text-xs text-ink-secondary mt-0.5">
                    Stop #{deleteStopTarget.index + 1}:{' '}
                    <span className="font-semibold text-ink-primary">
                      {deleteStopTarget.stop.name}
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteStopTarget(null)}
                className="p-1 rounded-lg text-ink-muted hover:bg-surface-bg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-ink-secondary">
              Are you sure you want to remove this stop from the route? Click{' '}
              <span className="font-semibold">Save Route</span> afterward to apply changes.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-surface-outline">
              <button
                type="button"
                onClick={() => setDeleteStopTarget(null)}
                className="px-4 py-2 rounded-control border border-surface-outline text-xs font-semibold text-ink-secondary hover:bg-surface-bg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const removeIdx = deleteStopTarget.index;
                  setForm((prev) => ({
                    ...prev,
                    stops: prev.stops
                      .filter((_, i) => i !== removeIdx)
                      .map((s, i) => ({ ...s, order: i })),
                  }));
                  setDeleteStopTarget(null);
                }}
                className="px-4 py-2 rounded-control bg-status-error hover:bg-red-600 text-white text-xs font-semibold"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Unsaved Changes Modal */}
      {unsavedPromptOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-[1px] p-4">
          <div className="bustrack-card w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-display font-bold text-ink-primary">
                  Unsaved Changes
                </h3>
                <p className="text-xs text-ink-secondary mt-1">
                  You made changes to this route that haven&apos;t been saved yet. Would you like to save before closing?
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUnsavedPromptOpen(false)}
                className="p-1 rounded-lg text-ink-muted hover:bg-surface-bg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-surface-outline">
              <button
                type="button"
                onClick={() => setUnsavedPromptOpen(false)}
                className="px-3.5 py-2 rounded-control border border-surface-outline text-xs font-semibold text-ink-secondary hover:bg-surface-bg"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnsavedPromptOpen(false);
                  setBuilderOpen(false);
                }}
                className="px-3.5 py-2 rounded-control border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-status-error"
              >
                Close Without Saving
              </button>
              <button
                type="button"
                disabled={saving || !form.name.trim()}
                onClick={() => void saveRouteChanges()}
                className="px-3.5 py-2 rounded-control bg-primary hover:bg-primary-hover text-white text-xs font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Route'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
