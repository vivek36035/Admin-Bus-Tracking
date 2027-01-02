import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { AlertTriangle, Lock, MapPin, Save, ShieldCheck, Unlock, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../services/api';
import type { AuditLogRecord, UserRecord, UserRole } from '../types/models';
import { reverseGeocode } from '../utils/geocoding';
import { loadLeaflet, MAP_TILE_LAYERS, type LeafletLib } from '../utils/leaflet';
import { normalizeTimestampMs } from '../utils/routing';

const ALL_ROLES: UserRole[] = [
  'super_admin',
  'transport_manager',
  'dispatcher',
  'driver',
  'parent',
];

export function SettingsPage() {
  const { staff } = useAuth();
  const [form, setForm] = useState({
    name: '',
    transportDeskPhone: '',
    emergencyHelpline: '',
    contactEmail: '',
    gpsTargetIntervalSeconds: '10',
    staleLocationThresholdSeconds: '45',
    defaultGeofenceRadiusMeters: '250',
    retentionDays: '90',
    schoolLat: 18.5204,
    schoolLng: 73.8567,
    schoolLocationName: 'School Campus',
  });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [pendingRoleChange, setPendingRoleChange] = useState<{
    user: UserRecord;
    newRole: UserRole;
  } | null>(null);
  const [savingRole, setSavingRole] = useState(false);
  const [isEditingLocation, setIsEditingLocation] = useState(false);
  const isEditingLocationRef = useRef(false);
  const [pendingLocation, setPendingLocation] = useState<{
    lat: number;
    lng: number;
    name: string;
  } | null>(null);
  const [savingLocation, setSavingLocation] = useState(false);

  useEffect(() => {
    isEditingLocationRef.current = isEditingLocation;
  }, [isEditingLocation]);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const leafletRef = useRef<LeafletLib | null>(null);
  const markerRef = useRef<any>(null);

  const canManageRoles = staff?.role === 'super_admin';
  const canViewLogs = staff?.role === 'super_admin' || staff?.role === 'transport_manager';

  useEffect(() => {
    if (!db || !staff) return;
    const uSchool = onSnapshot(doc(db, 'schools', staff.schoolId), (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      setForm({
        name: d.name || '',
        transportDeskPhone: d.transportDeskPhone || d.contactPhone || '',
        emergencyHelpline: d.emergencyHelpline || '',
        contactEmail: d.contactEmail || '',
        gpsTargetIntervalSeconds: String(d.gpsTargetIntervalSeconds ?? 10),
        staleLocationThresholdSeconds: String(d.staleLocationThresholdSeconds ?? 45),
        defaultGeofenceRadiusMeters: String(d.defaultGeofenceRadiusMeters ?? 250),
        retentionDays: String(d.retentionDays ?? 90),
        schoolLat: typeof d.schoolLat === 'number' ? d.schoolLat : 18.5204,
        schoolLng: typeof d.schoolLng === 'number' ? d.schoolLng : 73.8567,
        schoolLocationName: d.schoolLocationName || 'School Campus',
      });
    });

    const uUsers = canManageRoles
      ? onSnapshot(
          query(collection(db, 'users'), where('schoolId', '==', staff.schoolId), limit(100)),
          (snap) => {
            setUsers(snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<UserRecord, 'uid'>) })));
          },
        )
      : () => undefined;

    const uLogs = canViewLogs
      ? onSnapshot(
          query(collection(db, 'auditLogs'), where('schoolId', '==', staff.schoolId), limit(50)),
          (snap) => {
            const next = snap.docs.map((d) => ({
              logId: d.id,
              ...(d.data() as Omit<AuditLogRecord, 'logId'>),
            }));
            next.sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt));
            setLogs(next);
          },
        )
      : () => undefined;

    return () => {
      uSchool();
      uUsers();
      uLogs();
    };
  }, [staff, canManageRoles, canViewLogs]);

  // Interactive Leaflet School Location Picker
  useEffect(() => {
    let cancelled = false;
    async function initMap() {
      if (!mapContainerRef.current) return;
      try {
        const L = await loadLeaflet();
        if (cancelled || !mapContainerRef.current) return;
        leafletRef.current = L;
        const map = L.map(mapContainerRef.current, {
          center: [form.schoolLat, form.schoolLng],
          zoom: 13,
        });
        const cfg = MAP_TILE_LAYERS.default;
        L.tileLayer(cfg.url, { attribution: cfg.attribution, maxZoom: cfg.maxZoom }).addTo(map);
        markerRef.current = L.marker([form.schoolLat, form.schoolLng]).addTo(map);
        map.on('click', async (ev: any) => {
          // Locked in View-Only mode by default — prevent accidental location changes
          if (!isEditingLocationRef.current) return;
          const lat = Number(ev.latlng.lat);
          const lng = Number(ev.latlng.lng);
          setPendingLocation({ lat, lng, name: 'Loading place name...' });
          const name = await reverseGeocode(lat, lng);
          setPendingLocation((prev) =>
            prev && prev.lat === lat && prev.lng === lng && prev.name === 'Loading place name...'
              ? { ...prev, name }
              : prev,
          );
        });
        mapRef.current = map;
      } catch (err) {
        console.error('[SettingsPage map init]', err);
        setSavedMsg('Map failed to load. Check your internet connection.');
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

  useEffect(() => {
    if (markerRef.current) {
      markerRef.current.setLatLng([form.schoolLat, form.schoolLng]);
    }
    if (mapRef.current && !isEditingLocation) {
      mapRef.current.panTo([form.schoolLat, form.schoolLng], { animate: true });
    }
  }, [form.schoolLat, form.schoolLng, isEditingLocation]);

  const confirmSchoolLocationChange = async () => {
    if (!pendingLocation || !db || !staff) return;
    setSavingLocation(true);
    try {
      await setDoc(
        doc(db, 'schools', staff.schoolId),
        {
          schoolLat: pendingLocation.lat,
          schoolLng: pendingLocation.lng,
          schoolLocationName: pendingLocation.name,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      setForm((prev) => ({
        ...prev,
        schoolLat: pendingLocation.lat,
        schoolLng: pendingLocation.lng,
        schoolLocationName: pendingLocation.name,
      }));
      markerRef.current?.setLatLng([pendingLocation.lat, pendingLocation.lng]);
      setPendingLocation(null);
      setIsEditingLocation(false);
      setSavedMsg('School location updated.');
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to update school location.');
    } finally {
      setSavingLocation(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!db || !staff) return;
    setSaving(true);
    setSavedMsg(null);
    try {
      await setDoc(
        doc(db, 'schools', staff.schoolId),
        {
          name: form.name.trim(),
          transportDeskPhone: form.transportDeskPhone.trim(),
          emergencyHelpline: form.emergencyHelpline.trim(),
          contactEmail: form.contactEmail.trim(),
          gpsTargetIntervalSeconds: Math.max(1, Number(form.gpsTargetIntervalSeconds) || 10),
          staleLocationThresholdSeconds: Math.max(10, Number(form.staleLocationThresholdSeconds) || 45),
          defaultGeofenceRadiusMeters: Math.max(25, Number(form.defaultGeofenceRadiusMeters) || 250),
          retentionDays: Math.max(1, Number(form.retentionDays) || 90),
          schoolLat: form.schoolLat,
          schoolLng: form.schoolLng,
          schoolLocationName: form.schoolLocationName.trim(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      setSavedMsg('School configuration saved.');
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const requestRoleChange = (user: UserRecord, newRole: UserRole) => {
    if (newRole === user.role) return;
    setPendingRoleChange({ user, newRole });
  };

  const confirmRoleChange = async () => {
    if (!pendingRoleChange) return;
    setSavingRole(true);
    try {
      await apiRequest(`/users/${pendingRoleChange.user.uid}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: pendingRoleChange.newRole }),
      });
      setPendingRoleChange(null);
    } catch (err) {
      window.alert(
        err instanceof Error
          ? err.message
          : 'Failed to update role. Ensure the Express server is running.',
      );
    } finally {
      setSavingRole(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* School Config Form */}
        <form onSubmit={handleSaveSettings} className="xl:col-span-6 bustrack-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-display font-bold text-ink-primary">
              School Configuration
            </h2>
            {savedMsg && (
              <span className="text-xs font-semibold text-status-success">{savedMsg}</span>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">School Name</label>
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Transport Desk Phone</label>
              <input
                value={form.transportDeskPhone}
                onChange={(e) => setForm({ ...form, transportDeskPhone: e.target.value })}
                className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Emergency Helpline</label>
              <input
                value={form.emergencyHelpline}
                onChange={(e) => setForm({ ...form, emergencyHelpline: e.target.value })}
                className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Contact Email</label>
            <input
              type="email"
              value={form.contactEmail}
              onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
              className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium mb-1">GPS Interval (s)</label>
              <input
                type="number"
                value={form.gpsTargetIntervalSeconds}
                onChange={(e) => setForm({ ...form, gpsTargetIntervalSeconds: e.target.value })}
                className="w-full px-2.5 py-2 rounded-control border border-surface-outline text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">Stale Cutoff (s)</label>
              <input
                type="number"
                value={form.staleLocationThresholdSeconds}
                onChange={(e) => setForm({ ...form, staleLocationThresholdSeconds: e.target.value })}
                className="w-full px-2.5 py-2 rounded-control border border-surface-outline text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">Geofence (m)</label>
              <input
                type="number"
                value={form.defaultGeofenceRadiusMeters}
                onChange={(e) => setForm({ ...form, defaultGeofenceRadiusMeters: e.target.value })}
                className="w-full px-2.5 py-2 rounded-control border border-surface-outline text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">Retention (d)</label>
              <input
                type="number"
                value={form.retentionDays}
                onChange={(e) => setForm({ ...form, retentionDays: e.target.value })}
                className="w-full px-2.5 py-2 rounded-control border border-surface-outline text-sm tabular-nums"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-control bg-primary hover:bg-primary-hover text-white text-sm font-semibold disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </form>

        {/* Interactive School Location Picker (Locked View-Only by default) */}
        <div className="xl:col-span-6 bustrack-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-primary" />
              <h2 className="text-base font-display font-bold text-ink-primary">
                School Location
              </h2>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  isEditingLocation
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-100 text-ink-secondary'
                }`}
              >
                {isEditingLocation ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                {isEditingLocation ? 'Edit Mode' : 'View Only'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingLocation(null);
                setIsEditingLocation((prev) => !prev);
              }}
              className={`px-3 py-1.5 rounded-control text-xs font-semibold border transition-colors ${
                isEditingLocation
                  ? 'border-surface-outline bg-surface hover:bg-surface-bg text-ink-secondary'
                  : 'border-primary bg-primary hover:bg-primary-hover text-white'
              }`}
            >
              {isEditingLocation ? 'Cancel Change' : 'Change Location'}
            </button>
          </div>
          {isEditingLocation && (
            <div className="px-3 py-2 rounded-control bg-amber-50 border border-amber-200 text-xs text-amber-800 font-medium">
              Click anywhere on the map to choose a new school location. You will be asked to confirm before saving.
            </div>
          )}
          <div
            className={`h-72 rounded-control border overflow-hidden bg-slate-100 ${
              isEditingLocation ? 'border-amber-400 ring-2 ring-amber-200 cursor-crosshair' : 'border-surface-outline'
            }`}
          >
            <div ref={mapContainerRef} className="h-full w-full" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
            <span className="font-medium text-ink-primary">{form.schoolLocationName}</span>
            <span className="font-mono tabular-nums">
              {form.schoolLat.toFixed(5)}, {form.schoolLng.toFixed(5)}
            </span>
          </div>
        </div>
      </div>

      {/* Staff Role Management (super_admin) */}
      {canManageRoles && (
        <div className="bustrack-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-surface-outline flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-display font-bold text-ink-primary">
              Staff & User Role Management (via Express Admin SDK)
            </h3>
          </div>
          <div className="overflow-x-auto max-h-72">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-bg border-b border-surface-outline text-xs uppercase text-ink-muted">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">User</th>
                  <th className="px-4 py-2.5 font-semibold">Email</th>
                  <th className="px-4 py-2.5 font-semibold">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-outline">
                {users.map((u) => (
                  <tr key={u.uid}>
                    <td className="px-4 py-2.5 font-medium text-ink-primary">{u.displayName}</td>
                    <td className="px-4 py-2.5 text-ink-secondary text-xs">{u.email}</td>
                    <td className="px-4 py-2.5">
                      <select
                        value={u.role}
                        onChange={(e) => requestRoleChange(u, e.target.value as UserRole)}
                        className="px-2.5 py-1 rounded border border-surface-outline text-xs bg-surface"
                      >
                        {ALL_ROLES.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Audit Logs (super_admin & transport_manager) */}
      {canViewLogs && (
        <div className="bustrack-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-surface-outline flex items-center justify-between">
            <h3 className="text-sm font-display font-bold text-ink-primary">
              Audit Logs (Last 50)
            </h3>
            <span className="text-xs text-ink-muted tabular-nums">{logs.length} entry(ies)</span>
          </div>
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-xs text-left">
              <thead className="bg-surface-bg border-b border-surface-outline text-ink-muted uppercase">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Time</th>
                  <th className="px-4 py-2.5 font-semibold">Action</th>
                  <th className="px-4 py-2.5 font-semibold">Role</th>
                  <th className="px-4 py-2.5 font-semibold">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-outline">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-ink-secondary">
                      No audit logs recorded yet.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
                    <tr key={log.logId}>
                      <td className="px-4 py-2.5 tabular-nums whitespace-nowrap text-ink-muted">
                        {normalizeTimestampMs(log.createdAt)
                          ? new Date(normalizeTimestampMs(log.createdAt)).toLocaleString()
                          : '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-primary">{log.action}</td>
                      <td className="px-4 py-2.5 text-ink-secondary">{log.actorRole}</td>
                      <td className="px-4 py-2.5 text-ink-primary">{log.summary}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Centered Confirm Role Change Modal */}
      {pendingRoleChange && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/55 backdrop-blur-[1px] p-4">
          <div className="bustrack-card w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-display font-bold text-ink-primary">
                    Confirm Role Change?
                  </h3>
                  <p className="text-xs text-ink-secondary mt-0.5">
                    {pendingRoleChange.user.displayName} ({pendingRoleChange.user.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingRole}
                onClick={() => setPendingRoleChange(null)}
                className="p-1 rounded-lg text-ink-muted hover:bg-surface-bg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-3 rounded-control bg-amber-50 border border-amber-200 flex items-center justify-center gap-2 text-xs">
              <span className="px-2 py-0.5 rounded-full bg-white border border-slate-300 font-mono font-semibold text-ink-secondary">
                {pendingRoleChange.user.role}
              </span>
              <span className="font-bold text-amber-700">→</span>
              <span className="px-2 py-0.5 rounded-full bg-primary text-white font-mono font-semibold">
                {pendingRoleChange.newRole}
              </span>
            </div>

            <p className="text-xs text-ink-secondary">
              Changing this user&apos;s role will update their Admin Panel and database permissions. Save this change?
            </p>

            <div className="flex justify-end gap-2 pt-2 border-t border-surface-outline">
              <button
                type="button"
                disabled={savingRole}
                onClick={() => setPendingRoleChange(null)}
                className="px-4 py-2 rounded-control border border-surface-outline text-xs font-semibold text-ink-secondary hover:bg-surface-bg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingRole}
                onClick={() => void confirmRoleChange()}
                className="px-4 py-2 rounded-control bg-primary hover:bg-primary-hover text-white text-xs font-semibold disabled:opacity-50"
              >
                {savingRole ? 'Saving...' : 'Yes, Save Role'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Centered Confirm Change School Location Modal */}
      {pendingLocation && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/55 backdrop-blur-[1px] p-4">
          <div className="bustrack-card w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-display font-bold text-ink-primary">
                    Change School Location?
                  </h3>
                  <p className="text-xs text-ink-secondary mt-0.5">
                    This updates the school pin across Live Map and Routes.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingLocation}
                onClick={() => setPendingLocation(null)}
                className="p-1 rounded-lg text-ink-muted hover:bg-surface-bg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-3 rounded-control bg-amber-50 border border-amber-200 space-y-2 text-xs">
              <div>
                <span className="font-semibold text-ink-muted">Current: </span>
                <span className="font-medium text-ink-primary">{form.schoolLocationName}</span>
              </div>
              <div>
                <span className="font-semibold text-primary">New: </span>
                <span className="font-bold text-primary">{pendingLocation.name}</span>
                <p className="text-[11px] font-mono text-ink-muted tabular-nums mt-0.5">
                  {pendingLocation.lat.toFixed(5)}, {pendingLocation.lng.toFixed(5)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-surface-outline">
              <button
                type="button"
                disabled={savingLocation}
                onClick={() => setPendingLocation(null)}
                className="px-3.5 py-2 rounded-control border border-surface-outline text-xs font-semibold text-ink-secondary hover:bg-surface-bg"
              >
                Keep Editing
              </button>
              <button
                type="button"
                disabled={savingLocation}
                onClick={() => {
                  setPendingLocation(null);
                  setIsEditingLocation(false);
                }}
                className="px-3.5 py-2 rounded-control border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-status-error"
              >
                Close Without Saving
              </button>
              <button
                type="button"
                disabled={savingLocation || pendingLocation.name === 'Loading place name...'}
                onClick={() => void confirmSchoolLocationChange()}
                className="px-3.5 py-2 rounded-control bg-primary hover:bg-primary-hover text-white text-xs font-semibold disabled:opacity-50"
              >
                {savingLocation ? 'Saving...' : 'Yes, Change Location'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
