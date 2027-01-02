import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  History,
  MapPin,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import type {
  BusRecord,
  DriverRecord,
  ExceptionRecord,
  RouteRecord,
  StudentRecord,
  TripRecord,
} from '../types/models';
import { downloadCsv } from '../utils/csv';
import { reverseGeocode } from '../utils/geocoding';
import { normalizeTimestampMs } from '../utils/routing';

const placeNameCache = new Map<string, string>();

function ReadableLocationLink({ lat, lng }: { lat: number; lng: number }) {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const [label, setLabel] = useState<string>(() => placeNameCache.get(key) || 'Loading location...');

  useEffect(() => {
    const cached = placeNameCache.get(key);
    if (cached) {
      setLabel(cached);
      return;
    }
    let cancelled = false;
    void reverseGeocode(lat, lng).then((name) => {
      const clean = name.startsWith('Stop (') ? 'View on Google Maps' : name;
      placeNameCache.set(key, clean);
      if (!cancelled) setLabel(clean);
    });
    return () => {
      cancelled = true;
    };
  }, [key, lat, lng]);

  return (
    <a
      href={`https://www.google.com/maps?q=${lat},${lng}`}
      target="_blank"
      rel="noopener noreferrer"
      title={`Exact GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}`}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-bg border border-surface-outline text-primary hover:bg-primary-container font-medium"
    >
      <MapPin className="h-3.5 w-3.5 shrink-0" />
      <span>{label}</span>
      <ExternalLink className="h-3 w-3 shrink-0" />
    </a>
  );
}

type ReportType =
  | 'trips'
  | 'pickups'
  | 'drivers'
  | 'students'
  | 'buses'
  | 'routes'
  | 'alerts';

type DatePreset = 'today' | '7d' | '30d' | 'all' | 'custom';

function ymd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function printLandscapePdf(title: string, headers: string[], rows: string[][]): void {
  const win = window.open('', '_blank', 'width=1100,height=750');
  if (!win) {
    window.alert('Please allow popups to generate the printable PDF report.');
    return;
  }
  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  win.document.write(`<!doctype html>
<html>
<head>
  <title>${esc(title)}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: Inter, Arial, sans-serif; color: #0F172A; font-size: 11px; }
    h1 { font-size: 18px; color: #1E3A8A; margin: 0 0 4px; }
    p { margin: 0 0 12px; color: #64748B; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #CBD5E1; padding: 6px 8px; text-align: left; }
    th { background: #EFF0FF; color: #1E3A8A; font-weight: 700; }
    tr:nth-child(even) td { background: #F8FAFC; }
  </style>
</head>
<body>
  <h1>BusTrack — ${esc(title)}</h1>
  <p>Generated on ${new Date().toLocaleString()} · ${rows.length} row(s)</p>
  <table>
    <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
  win.document.close();
}

export function HistoryPage() {
  const { staff } = useAuth();
  const [tab, setTab] = useState<'alerts' | 'history' | 'reports'>('alerts');
  const [search, setSearch] = useState('');

  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [alerts, setAlerts] = useState<ExceptionRecord[]>([]);
  const [buses, setBuses] = useState<BusRecord[]>([]);
  const [drivers, setDrivers] = useState<DriverRecord[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [routes, setRoutes] = useState<RouteRecord[]>([]);

  const [resolveTarget, setResolveTarget] = useState<ExceptionRecord | null>(null);
  const [resolveNote, setResolveNote] = useState('');
  const [resolving, setResolving] = useState(false);

  // 7-Report Center state
  const [reportType, setReportType] = useState<ReportType>('trips');
  const [datePreset, setDatePreset] = useState<DatePreset>('30d');
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return ymd(d);
  });
  const [toDate, setToDate] = useState(() => ymd(new Date()));

  useEffect(() => {
    if (!db || !staff) return;
    const s = staff.schoolId;
    const unsubs = [
      onSnapshot(query(collection(db, 'trips'), where('schoolId', '==', s), limit(300)), (snap) => {
        setTrips(snap.docs.map((d) => ({ tripId: d.id, ...(d.data() as Omit<TripRecord, 'tripId'>) })));
      }),
      onSnapshot(query(collection(db, 'exceptions'), where('schoolId', '==', s), limit(200)), (snap) => {
        setAlerts(snap.docs.map((d) => ({ exceptionId: d.id, ...(d.data() as Omit<ExceptionRecord, 'exceptionId'>) })));
      }),
      onSnapshot(query(collection(db, 'buses'), where('schoolId', '==', s)), (snap) => {
        setBuses(snap.docs.map((d) => ({ busId: d.id, ...(d.data() as Omit<BusRecord, 'busId'>) })));
      }),
      onSnapshot(query(collection(db, 'drivers'), where('schoolId', '==', s)), (snap) => {
        setDrivers(snap.docs.map((d) => ({ driverId: d.id, ...(d.data() as Omit<DriverRecord, 'driverId'>) })));
      }),
      onSnapshot(query(collection(db, 'students'), where('schoolId', '==', s)), (snap) => {
        setStudents(
          snap.docs.map((d) => ({
            studentId: d.id,
            ...(d.data() as Omit<StudentRecord, 'studentId'>),
            guardianIds: Array.isArray(d.data().guardianIds) ? d.data().guardianIds : [],
          })),
        );
      }),
      onSnapshot(query(collection(db, 'routes'), where('schoolId', '==', s)), (snap) => {
        setRoutes(
          snap.docs.map((d) => ({
            routeId: d.id,
            ...(d.data() as Omit<RouteRecord, 'routeId'>),
            stops: Array.isArray(d.data().stops) ? d.data().stops : [],
          })),
        );
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, [staff]);

  const applyPreset = (preset: DatePreset) => {
    setDatePreset(preset);
    const today = new Date();
    if (preset === 'today') {
      setFromDate(ymd(today));
      setToDate(ymd(today));
    } else if (preset === '7d') {
      const start = new Date();
      start.setDate(today.getDate() - 7);
      setFromDate(ymd(start));
      setToDate(ymd(today));
    } else if (preset === '30d') {
      const start = new Date();
      start.setDate(today.getDate() - 30);
      setFromDate(ymd(start));
      setToDate(ymd(today));
    }
  };

  const inDateRange = (dateStr?: string, rawTs?: unknown): boolean => {
    if (datePreset === 'all') return true;
    const target = dateStr
      ? dateStr.slice(0, 10)
      : rawTs
        ? ymd(new Date(normalizeTimestampMs(rawTs) || Date.now()))
        : '';
    if (!target) return true;
    return target >= fromDate && target <= toDate;
  };

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trips
      .filter((t) =>
        !q
          ? true
          : t.routeName?.toLowerCase().includes(q) ||
            t.busNumber?.toLowerCase().includes(q) ||
            t.driverName?.toLowerCase().includes(q) ||
            t.date?.toLowerCase().includes(q) ||
            t.status?.toLowerCase().includes(q),
      )
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [trips, search]);

  const reportData = useMemo((): { title: string; headers: string[]; rows: string[][] } => {
    switch (reportType) {
      case 'trips':
        return {
          title: 'Trips Report',
          headers: ['Date', 'Direction', 'Route', 'Bus', 'Driver', 'Start Time', 'Status'],
          rows: trips
            .filter((t) => inDateRange(t.date))
            .map((t) => [
              t.date,
              t.direction === 'morning_pickup' ? 'Morning Pickup' : 'Afternoon Drop-off',
              t.routeName || '',
              t.busNumber || '',
              t.driverName || '',
              t.scheduledStartTime || '',
              t.status || '',
            ]),
        };
      case 'pickups': {
        const rows: string[][] = [];
        trips
          .filter((t) => inDateRange(t.date))
          .forEach((t) => {
            if (!t.studentPickupStatus) return;
            Object.entries(t.studentPickupStatus).forEach(([studentId, val]) => {
              const info = val && typeof val === 'object' ? (val as Record<string, unknown>) : {};
              rows.push([
                t.date,
                t.routeName || '',
                t.busNumber || '',
                studentId,
                String(info.status || info.state || val || ''),
                String(info.stopName || info.stopId || ''),
                String(info.timestamp || info.pickedUpAt || ''),
              ]);
            });
          });
        return {
          title: 'Student Pickup Log',
          headers: ['Date', 'Route', 'Bus', 'Student ID', 'Status', 'Stop', 'Recorded Time'],
          rows,
        };
      }
      case 'drivers':
        return {
          title: 'Drivers Report',
          headers: ['Name', 'Email', 'Phone', 'License', 'Status'],
          rows: drivers.map((d) => [
            d.name || '',
            d.email || '',
            d.phone || '',
            d.licenseNumber || '',
            d.active ? 'Active' : 'Inactive',
          ]),
        };
      case 'students':
        return {
          title: 'Students Report',
          headers: ['Student ID', 'Name', 'Grade', 'Section', 'Route ID', 'Guardians', 'Status'],
          rows: students.map((s) => [
            s.studentId,
            s.name || '',
            s.grade || '',
            s.section || '',
            s.defaultRouteId || 'Unlinked',
            String(s.guardianIds.length),
            s.active ? 'Active' : 'Inactive',
          ]),
        };
      case 'buses':
        return {
          title: 'Buses Report',
          headers: ['Registration', 'Model', 'Capacity', 'Status', 'Notes'],
          rows: buses.map((b) => [
            b.registrationNumber || '',
            b.model || '',
            String(b.capacity ?? ''),
            b.active ? 'Active' : 'Inactive',
            b.notes || '',
          ]),
        };
      case 'routes':
        return {
          title: 'Routes & Stops Report',
          headers: ['Route', 'Code', 'Stops Count', 'Stops List', 'Status'],
          rows: routes.map((r) => [
            r.name || '',
            r.code || '',
            String(r.stops.length),
            r.stops.map((st) => st.name).join(' → '),
            r.active ? 'Active' : 'Inactive',
          ]),
        };
      case 'alerts':
        return {
          title: 'Alerts & Exceptions Report',
          headers: ['Type', 'Severity', 'Description', 'Status', 'Resolved By', 'Resolved Note'],
          rows: alerts
            .filter((a) => inDateRange(undefined, a.createdAt))
            .map((a) => [
              a.type || '',
              a.severity || '',
              a.description || '',
              a.status || '',
              a.resolvedBy || '',
              a.resolvedNote || '',
            ]),
        };
    }
  }, [reportType, trips, drivers, students, buses, routes, alerts, datePreset, fromDate, toDate]);

  const handleResolveAlert = async () => {
    if (!db || !staff || !resolveTarget) return;
    setResolving(true);
    try {
      await updateDoc(doc(db, 'exceptions', resolveTarget.exceptionId), {
        status: 'resolved',
        resolvedBy: staff.displayName || staff.email,
        resolvedNote: resolveNote.trim(),
        updatedAt: serverTimestamp(),
      });
      setResolveTarget(null);
      setResolveNote('');
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to resolve alert.');
    } finally {
      setResolving(false);
    }
  };

  const severityBadge = (sev: string) => {
    if (sev === 'critical') return 'bg-red-100 text-status-error';
    if (sev === 'high') return 'bg-orange-100 text-orange-700';
    if (sev === 'medium') return 'bg-accent-container text-amber-800';
    return 'bg-slate-100 text-ink-secondary';
  };

  const busMap = useMemo(() => new Map(buses.map((b) => [b.busId, b])), [buses]);
  const driverMap = useMemo(() => new Map(drivers.map((d) => [d.driverId, d])), [drivers]);
  const routeMap = useMemo(() => new Map(routes.map((r) => [r.routeId, r])), [routes]);
  const tripMap = useMemo(() => new Map(trips.map((t) => [t.tripId, t])), [trips]);

  const enrichedAlerts = useMemo(() => {
    return alerts
      .map((a) => {
        const raw = a as unknown as Record<string, unknown>;
        const trip = a.tripId ? tripMap.get(a.tripId) : undefined;
        const busNumber =
          (typeof raw.busNumber === 'string' && raw.busNumber) ||
          (a.busId ? busMap.get(a.busId)?.registrationNumber : undefined) ||
          trip?.busNumber ||
          'Unknown Bus';
        const driverName =
          (typeof raw.driverName === 'string' && raw.driverName) ||
          (a.driverId ? driverMap.get(a.driverId)?.name : undefined) ||
          trip?.driverName ||
          'Unknown Driver';
        const routeName =
          (typeof raw.routeName === 'string' && raw.routeName) ||
          (a.routeId ? routeMap.get(a.routeId)?.name : undefined) ||
          trip?.routeName ||
          '';
        const reason =
          (typeof a.description === 'string' && a.description.trim()) ||
          (typeof raw.reason === 'string' && raw.reason.trim()) ||
          (typeof raw.message === 'string' && raw.message.trim()) ||
          'No reason provided';
        const createdMs = normalizeTimestampMs(
          a.createdAt ?? raw.timestamp ?? raw.reportedAt ?? raw.updatedAt,
        );
        const lat =
          typeof a.lat === 'number'
            ? a.lat
            : typeof raw.latitude === 'number'
              ? raw.latitude
              : trip?.liveLocation?.lat ?? null;
        const lng =
          typeof a.lng === 'number'
            ? a.lng
            : typeof raw.longitude === 'number'
              ? raw.longitude
              : trip?.liveLocation?.lng ?? null;
        return {
          alert: a,
          busNumber,
          driverName,
          routeName,
          reason,
          createdMs,
          lat,
          lng,
        };
      })
      // Always show newest alerts at the top
      .sort((a, b) => b.createdMs - a.createdMs);
  }, [alerts, busMap, driverMap, routeMap, tripMap]);

  const openAlertsCount = alerts.filter((a) => a.status !== 'resolved').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1 p-1 rounded-control bg-surface border border-surface-outline w-full sm:w-fit">
        <button
          type="button"
          onClick={() => setTab('alerts')}
          className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
            tab === 'alerts' ? 'bg-primary text-white' : 'text-ink-secondary'
          }`}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Open Alerts ({openAlertsCount})
        </button>
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
            tab === 'history' ? 'bg-primary text-white' : 'text-ink-secondary'
          }`}
        >
          <History className="h-4 w-4 shrink-0" />
          Trip History
        </button>
        <button
          type="button"
          onClick={() => setTab('reports')}
          className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
            tab === 'reports' ? 'bg-primary text-white' : 'text-ink-secondary'
          }`}
        >
          <FileSpreadsheet className="h-4 w-4 shrink-0" />
          7-Report Center
        </button>
      </div>

      {tab === 'alerts' && (
        <div className="space-y-2.5">
          {enrichedAlerts.length === 0 ? (
            <div className="bustrack-card p-10 text-center text-sm text-ink-secondary">
              No driver exceptions or alerts reported.
            </div>
          ) : (
            enrichedAlerts.map(({ alert: a, busNumber, driverName, routeName, reason, createdMs, lat, lng }) => (
              <div
                key={a.exceptionId}
                className={`bustrack-card-hover p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                  a.status !== 'resolved'
                    ? 'border-l-4 border-l-rose-500 border-rose-300/80 bg-gradient-to-br from-rose-100/90 via-rose-50/70 to-white'
                    : 'border-l-4 border-l-emerald-500 border-emerald-300/80 bg-gradient-to-br from-emerald-100/90 via-emerald-50/70 to-white'
                }`}
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase ${severityBadge(a.severity)}`}>
                      {a.severity}
                    </span>
                    <span className="text-sm font-bold text-ink-primary capitalize">{a.type}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${a.status === 'resolved' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-status-error'}`}>
                      {a.status}
                    </span>
                    <span className="text-[11px] text-ink-muted tabular-nums ml-auto sm:ml-0">
                      {createdMs ? new Date(createdMs).toLocaleString() : '—'}
                    </span>
                  </div>

                  {/* Bus, Driver & Route Details */}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2 py-0.5 rounded bg-surface-bg border border-surface-outline font-mono font-semibold text-ink-primary">
                      Bus: {busNumber}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-primary-container text-primary font-medium">
                      Driver: {driverName}
                    </span>
                    {routeName && (
                      <span className="px-2 py-0.5 rounded bg-surface-bg border border-surface-outline text-ink-secondary">
                        Route: {routeName}
                      </span>
                    )}
                  </div>

                  {/* Delay / Exception Reason */}
                  <p className="text-sm text-ink-primary">
                    <span className="font-semibold text-ink-secondary">Reason: </span>
                    {reason}
                  </p>

                  {/* Bus Location */}
                  <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
                    {lat !== null && lng !== null ? (
                      <ReadableLocationLink lat={lat} lng={lng} />
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-bg text-ink-muted">
                        <MapPin className="h-3.5 w-3.5" />
                        Location unavailable
                      </span>
                    )}
                  </div>

                  {a.resolvedNote && (
                    <p className="text-xs text-emerald-700">
                      Resolved by {a.resolvedBy}: {a.resolvedNote}
                    </p>
                  )}
                </div>
                {a.status !== 'resolved' && (
                  <button
                    type="button"
                    onClick={() => {
                      setResolveTarget(a);
                      setResolveNote('');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-status-success hover:bg-emerald-600 text-white text-xs font-semibold shrink-0"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Resolve
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="space-y-3">
          <div className="relative max-w-md">
            <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search route, bus, driver, date, or status..."
              className="w-full pl-9 pr-3 py-2 rounded-control border border-surface-outline bg-surface text-sm"
            />
          </div>
          <div className="bustrack-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-surface-bg border-b border-surface-outline text-xs uppercase text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 font-semibold">Route</th>
                    <th className="px-4 py-3 font-semibold">Bus</th>
                    <th className="px-4 py-3 font-semibold">Driver</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-outline">
                  {filteredHistory.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-ink-secondary">
                        No trip history found.
                      </td>
                    </tr>
                  ) : (
                    filteredHistory.map((t) => (
                      <tr key={t.tripId} className="hover:bg-surface-bg/60">
                        <td className="px-4 py-3 tabular-nums">{t.date}</td>
                        <td className="px-4 py-3 font-medium text-ink-primary">{t.routeName}</td>
                        <td className="px-4 py-3 font-mono text-xs">{t.busNumber}</td>
                        <td className="px-4 py-3 text-ink-secondary">{t.driverName}</td>
                        <td className="px-4 py-3 capitalize text-xs font-semibold">{t.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'reports' && (
        <div className="space-y-4">
          <div className="bustrack-card p-4 space-y-4">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['trips', '1. Trips Report'],
                  ['pickups', '2. Student Pickup Log'],
                  ['drivers', '3. Drivers Report'],
                  ['students', '4. Students Report'],
                  ['buses', '5. Buses Report'],
                  ['routes', '6. Routes & Stops'],
                  ['alerts', '7. Alerts & Exceptions'],
                ] as Array<[ReportType, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setReportType(key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                    reportType === key
                      ? 'bg-primary text-white border-primary'
                      : 'bg-surface border-surface-outline text-ink-secondary hover:bg-surface-bg'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-surface-outline">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    ['today', 'Today'],
                    ['7d', 'Last 7 Days'],
                    ['30d', 'Last 30 Days'],
                    ['all', 'All Time'],
                  ] as Array<[DatePreset, string]>
                ).map(([p, label]) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                      datePreset === p ? 'bg-primary-container text-primary' : 'text-ink-secondary hover:bg-surface-bg'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setDatePreset('custom');
                    setFromDate(e.target.value);
                  }}
                  className="px-2 py-1 rounded border border-surface-outline text-xs"
                />
                <span className="text-xs text-ink-muted">to</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setDatePreset('custom');
                    setToDate(e.target.value);
                  }}
                  className="px-2 py-1 rounded border border-surface-outline text-xs"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      `bustrack-${reportType}-${ymd(new Date())}.csv`,
                      reportData.headers,
                      reportData.rows,
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-control border border-surface-outline bg-surface hover:bg-surface-bg text-xs font-semibold"
                >
                  <Download className="h-4 w-4" />
                  CSV (UTF-8)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    printLandscapePdf(reportData.title, reportData.headers, reportData.rows)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-control bg-primary hover:bg-primary-hover text-white text-xs font-semibold"
                >
                  <Printer className="h-4 w-4" />
                  Landscape PDF
                </button>
              </div>
            </div>
          </div>

          {/* Preview Table */}
          <div className="bustrack-card overflow-hidden">
            <div className="px-4 py-3 border-b border-surface-outline flex items-center justify-between">
              <h3 className="text-sm font-display font-bold text-ink-primary">
                Preview: {reportData.title}
              </h3>
              <span className="text-xs text-ink-muted tabular-nums">
                {reportData.rows.length} row(s)
              </span>
            </div>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-bg sticky top-0 border-b border-surface-outline text-ink-muted uppercase">
                  <tr>
                    {reportData.headers.map((h) => (
                      <th key={h} className="px-3 py-2.5 font-semibold whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-outline">
                  {reportData.rows.length === 0 ? (
                    <tr>
                      <td colSpan={reportData.headers.length} className="px-4 py-8 text-center text-ink-secondary">
                        No data found for this report and date range.
                      </td>
                    </tr>
                  ) : (
                    reportData.rows.slice(0, 100).map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-surface-bg/60">
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3 py-2 whitespace-nowrap text-ink-primary">
                            {cell || '—'}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Resolve Alert Modal */}
      {resolveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-primary/40 p-4">
          <div className="bustrack-card w-full max-w-md p-5 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-display font-bold capitalize">
                  Resolve {resolveTarget.type} Alert
                </h3>
                <p className="text-xs text-ink-secondary mt-0.5">{resolveTarget.description}</p>
              </div>
              <button type="button" onClick={() => setResolveTarget(null)} className="p-1 rounded-lg hover:bg-surface-bg">
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              rows={3}
              value={resolveNote}
              onChange={(e) => setResolveNote(e.target.value)}
              placeholder="Resolution note (e.g., Replacement bus dispatched)..."
              className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResolveTarget(null)} className="px-3.5 py-2 rounded-control border border-surface-outline text-xs font-semibold">
                Cancel
              </button>
              <button
                type="button"
                disabled={resolving}
                onClick={() => void handleResolveAlert()}
                className="px-3.5 py-2 rounded-control bg-status-success text-white text-xs font-semibold disabled:opacity-50"
              >
                {resolving ? 'Resolving...' : 'Mark Resolved'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
