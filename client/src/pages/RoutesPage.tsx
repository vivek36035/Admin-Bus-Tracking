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
  MapPin,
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
import { loadLeaflet, MAP_TILE_LAYERS, type LeafletLib } from '../utils/leaflet';
import { fetchOsrmPolyline } from '../utils/routing';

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

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const leafletRef = useRef<LeafletLib | null>(null);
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
      const cfg = MAP_TILE_LAYERS.default;
      L.tileLayer(cfg.url, { attribution: cfg.attribution, maxZoom: cfg.maxZoom }).addTo(map);
      layerRef.current = L.layerGroup().addTo(map);

      map.on('click', async (ev: any) => {
        const lat = Number(ev.latlng.lat);
        const lng = Number(ev.latlng.lng);
        const name = await reverseGeocode(lat, lng);
        setForm((prev) => ({
          ...prev,
          stops: [
            ...prev.stops,
            {
              stopId: `stop_${Date.now()}`,
              name,
              order: prev.stops.length,
              lat,
              lng,
              plannedMorningTime: '',
              plannedAfternoonTime: '',
              geofenceRadiusMeters: schoolConfig?.defaultGeofenceRadiusMeters ?? 250,
            },
          ],
        }));
      });

      mapRef.current = map;
      window.setTimeout(() => map.invalidateSize(), 150);
    }

    void init();
    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, [builderOpen]);

  // Draw builder stops & OSRM polyline
  useEffect(() => {
    const L = leafletRef.current;
    const layer = layerRef.current;
    if (!L || !layer || !builderOpen) return;
    let cancelled = false;
    layer.clearLayers();

    form.stops.forEach((s, idx) => {
      L.circleMarker([s.lat, s.lng], {
        radius: 7,
        color: '#1E3A8A',
        weight: 2,
        fillColor: '#F59E0B',
        fillOpacity: 1,
      })
        .bindPopup(`<strong>#${idx + 1} ${s.name}</strong>`)
        .addTo(layer);
    });

    if (form.stops.length >= 2) {
      void fetchOsrmPolyline(form.stops).then((coords) => {
        if (!cancelled && coords.length >= 2) {
          L.polyline(coords, { color: '#1E3A8A', weight: 4, opacity: 0.8 }).addTo(layer);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [form.stops, builderOpen]);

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
    setEditingRoute(null);
    setForm({ name: '', code: '', description: '', active: true, stops: [] });
    setPlaceQuery('');
    setSuggestions([]);
    setBuilderOpen(true);
  };

  const openEditRoute = (r: RouteRecord) => {
    setEditingRoute(r);
    setForm({
      name: r.name || '',
      code: r.code || '',
      description: r.description || '',
      active: r.active !== false,
      stops: [...r.stops].sort((a, b) => a.order - b.order),
    });
    setPlaceQuery('');
    setSuggestions([]);
    setBuilderOpen(true);
  };

  const addSuggestedStop = (p: PlaceSuggestion) => {
    setForm((prev) => ({
      ...prev,
      stops: [
        ...prev.stops,
        {
          stopId: `stop_${Date.now()}`,
          name: p.shortName,
          order: prev.stops.length,
          lat: p.lat,
          lng: p.lng,
          plannedMorningTime: '',
          plannedAfternoonTime: '',
          geofenceRadiusMeters: schoolConfig?.defaultGeofenceRadiusMeters ?? 250,
        },
      ],
    }));
    setPlaceQuery('');
    setSuggestions([]);
    mapRef.current?.setView([p.lat, p.lng], 14);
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

  const handleSaveRoute = async (e: FormEvent) => {
    e.preventDefault();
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
      setBuilderOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRoute = async (r: RouteRecord) => {
    if (!db || !window.confirm(`Delete route "${r.name}"?`)) return;
    await deleteDoc(doc(db, 'routes', r.routeId));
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
    const firestore = db;
    const batch = writeBatch(firestore);
    let updatedCount = 0;
    routes.forEach((r) => {
      const hasSchool = r.stops.some(
        (s) =>
          Math.abs(s.lat - schoolConfig.schoolLat!) < 0.0005 &&
          Math.abs(s.lng - schoolConfig.schoolLng!) < 0.0005,
      );
      if (!hasSchool) {
        const nextStops: RouteStop[] = [
          ...r.stops,
          {
            stopId: 'school_campus',
            name: schoolConfig.schoolLocationName || schoolConfig.name,
            order: r.stops.length,
            lat: schoolConfig.schoolLat!,
            lng: schoolConfig.schoolLng!,
            geofenceRadiusMeters: schoolConfig.defaultGeofenceRadiusMeters,
          },
        ];
        batch.update(doc(firestore, 'routes', r.routeId), {
          stops: nextStops,
          updatedAt: serverTimestamp(),
        });
        updatedCount += 1;
      }
    });
    if (updatedCount > 0) {
      await batch.commit();
      window.alert(`Added School stop to ${updatedCount} route(s).`);
    } else {
      window.alert('All routes already include the School stop.');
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
            return (
              <div key={r.routeId} className="bustrack-card overflow-hidden">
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
                        {stops.length} stop(s){r.description ? ` · ${r.description}` : ''}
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
                            <div className="flex items-center gap-3 text-ink-secondary tabular-nums">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-primary/40 p-4">
          <form
            onSubmit={handleSaveRoute}
            className="bustrack-card w-full max-w-5xl max-h-[92vh] overflow-y-auto p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">
                {editingRoute ? `Edit Route — ${editingRoute.name}` : 'Create Route & Stops'}
              </h3>
              <button type="button" onClick={() => setBuilderOpen(false)} className="p-1 rounded-lg hover:bg-surface-bg">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left Form + Stops */}
              <div className="lg:col-span-6 space-y-3">
                <div className="grid grid-cols-3 gap-2">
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
                  {form.stops.map((st, idx) => (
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
                        <button type="button" onClick={() => moveStop(idx, -1)} className="p-1 text-ink-muted hover:text-ink-primary">
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={() => moveStop(idx, 1)} className="p-1 text-ink-muted hover:text-ink-primary">
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              stops: prev.stops.filter((_, i) => i !== idx).map((s, i) => ({ ...s, order: i })),
                            }))
                          }
                          className="p-1 text-ink-muted hover:text-status-error"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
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
                  ))}
                </div>
              </div>

              {/* Right Map Picker */}
              <div className="lg:col-span-6">
                <div className="rounded-control border border-surface-outline overflow-hidden h-[420px] bg-slate-100">
                  <div ref={mapContainerRef} className="h-full w-full" />
                </div>
                <p className="mt-1.5 text-[11px] text-ink-muted">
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
                <button type="button" onClick={() => setBuilderOpen(false)} className="px-4 py-2 rounded-control border border-surface-outline text-xs font-semibold">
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
    </div>
  );
}
