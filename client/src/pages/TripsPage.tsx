import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  List,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import type {
  BusRecord,
  DriverRecord,
  RouteRecord,
  StudentRecord,
  TripDirection,
  TripRecord,
} from '../types/models';
import { downloadCsv } from '../utils/csv';

type RepeatMode = 'single' | 'week' | 'month' | 'custom';
type DirectionChoice = TripDirection | 'both';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatDateYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function TripsPage() {
  const { staff } = useAuth();
  const [view, setView] = useState<'daily' | 'calendar'>('daily');
  const [monthCursor, setMonthCursor] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => formatDateYmd(new Date()));

  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [buses, setBuses] = useState<BusRecord[]>([]);
  const [drivers, setDrivers] = useState<DriverRecord[]>([]);
  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);

  const [driverFilter, setDriverFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [directionFilter, setDirectionFilter] = useState('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pickupModalTrip, setPickupModalTrip] = useState<TripRecord | null>(null);

  const [form, setForm] = useState({
    routeId: '',
    busId: '',
    driverId: '',
    startDate: formatDateYmd(new Date()),
    direction: 'both' as DirectionChoice,
    repeatMode: 'single' as RepeatMode,
    customDays: [1, 2, 3, 4, 5] as number[],
    skipSundays: true,
    morningTime: '07:00',
    afternoonTime: '14:30',
  });

  useEffect(() => {
    if (!db || !staff) return;
    const s = staff.schoolId;
    const u1 = onSnapshot(
      query(collection(db, 'trips'), where('schoolId', '==', s), limit(300)),
      (snap) => {
        setTrips(
          snap.docs.map((d) => ({ tripId: d.id, ...(d.data() as Omit<TripRecord, 'tripId'>) })),
        );
      },
    );
    const u2 = onSnapshot(query(collection(db, 'buses'), where('schoolId', '==', s), where('active', '==', true)), (snap) => {
      setBuses(snap.docs.map((d) => ({ busId: d.id, ...(d.data() as Omit<BusRecord, 'busId'>) })));
    });
    const u3 = onSnapshot(query(collection(db, 'drivers'), where('schoolId', '==', s), where('active', '==', true)), (snap) => {
      setDrivers(snap.docs.map((d) => ({ driverId: d.id, ...(d.data() as Omit<DriverRecord, 'driverId'>) })));
    });
    const u4 = onSnapshot(query(collection(db, 'routes'), where('schoolId', '==', s), where('active', '==', true)), (snap) => {
      setRoutes(snap.docs.map((d) => ({ routeId: d.id, ...(d.data() as Omit<RouteRecord, 'routeId'>) })));
    });
    const u5 = onSnapshot(query(collection(db, 'students'), where('schoolId', '==', s), where('active', '==', true)), (snap) => {
      setStudents(
        snap.docs.map((d) => ({
          studentId: d.id,
          ...(d.data() as Omit<StudentRecord, 'studentId'>),
          guardianIds: Array.isArray(d.data().guardianIds) ? d.data().guardianIds : [],
        })),
      );
    });
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, [staff]);

  const filteredTrips = useMemo(() => {
    return trips
      .filter((t) => {
        if (view === 'daily' && t.date !== selectedDate) return false;
        if (driverFilter !== 'all' && t.driverId !== driverFilter) return false;
        if (statusFilter !== 'all' && t.status !== statusFilter) return false;
        if (directionFilter !== 'all' && t.direction !== directionFilter) return false;
        return true;
      })
      .sort((a, b) => (a.date + (a.scheduledStartTime || '')).localeCompare(b.date + (b.scheduledStartTime || '')));
  }, [trips, view, selectedDate, driverFilter, statusFilter, directionFilter]);

  const calendarCells = useMemo(() => {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const firstDay = new Date(year, month, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ date: string | null; day: number | null }> = [];
    for (let i = 0; i < startWeekday; i += 1) cells.push({ date: null, day: null });
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({ date: formatDateYmd(new Date(year, month, d)), day: d });
    }
    return cells;
  }, [monthCursor]);

  const tripsByDate = useMemo(() => {
    const map = new Map<string, TripRecord[]>();
    trips.forEach((t) => {
      if (driverFilter !== 'all' && t.driverId !== driverFilter) return;
      if (statusFilter !== 'all' && t.status !== statusFilter) return;
      if (directionFilter !== 'all' && t.direction !== directionFilter) return;
      const list = map.get(t.date) || [];
      list.push(t);
      map.set(t.date, list);
    });
    return map;
  }, [trips, driverFilter, statusFilter, directionFilter]);

  const handleCreateTrips = async (e: FormEvent) => {
    e.preventDefault();
    if (!db || !staff) return;
    const route = routes.find((r) => r.routeId === form.routeId);
    const bus = buses.find((b) => b.busId === form.busId);
    const driver = drivers.find((d) => d.driverId === form.driverId);
    if (!route || !bus || !driver) return;

    setSaving(true);
    try {
      const dates: string[] = [];
      const base = new Date(`${form.startDate}T00:00:00`);
      const totalDays = form.repeatMode === 'single' ? 1 : form.repeatMode === 'week' ? 7 : 30;
      for (let i = 0; i < totalDays; i += 1) {
        const d = new Date(base);
        d.setDate(base.getDate() + i);
        const dayOfWeek = d.getDay();
        if (form.skipSundays && dayOfWeek === 0) continue;
        if (form.repeatMode === 'custom' && !form.customDays.includes(dayOfWeek)) continue;
        dates.push(formatDateYmd(d));
      }

      if (dates.length === 0) {
        window.alert('No valid dates matched your selection (check Skip Sundays / Custom Weekdays).');
        return;
      }

      const directions: TripDirection[] =
        form.direction === 'both' ? ['morning_pickup', 'afternoon_dropoff'] : [form.direction];

      const routeStudents = students.filter((s) => s.defaultRouteId === route.routeId);
      const studentIds = routeStudents.map((s) => s.studentId);
      const authorizedParentIds = Array.from(
        new Set(routeStudents.flatMap((s) => s.guardianIds || [])),
      );

      const orderedStops = [...(route.stops || [])].sort((a, b) => a.order - b.order);
      const batch = writeBatch(db);

      dates.forEach((dateStr) => {
        directions.forEach((direction) => {
          const tripRef = doc(collection(db!, 'trips'));
          const stopsSnapshot =
            direction === 'afternoon_dropoff' ? [...orderedStops].reverse() : orderedStops;
          batch.set(tripRef, {
            tripId: tripRef.id,
            schoolId: staff.schoolId,
            date: dateStr,
            direction,
            routeId: route.routeId,
            routeName: route.name,
            busId: bus.busId,
            busNumber: bus.registrationNumber,
            driverId: driver.driverId,
            driverName: driver.name,
            studentIds,
            authorizedParentIds,
            stopsSnapshot,
            status: 'scheduled',
            scheduledStartTime:
              direction === 'morning_pickup' ? form.morningTime : form.afternoonTime,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
      });

      await batch.commit();
      setCreateOpen(false);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to schedule trips.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveDuplicates = async () => {
    if (!db) return;
    const seen = new Set<string>();
    const dupes: TripRecord[] = [];
    trips.forEach((t) => {
      const key = `${t.date}|${t.direction}|${t.routeId}|${t.busId}|${t.driverId}`;
      if (seen.has(key) && t.status === 'scheduled') {
        dupes.push(t);
      } else {
        seen.add(key);
      }
    });
    if (dupes.length === 0) {
      window.alert('No duplicate scheduled trips found.');
      return;
    }
    if (!window.confirm(`Remove ${dupes.length} duplicate scheduled trip(s)?`)) return;
    try {
      for (let i = 0; i < dupes.length; i += 400) {
        const batch = writeBatch(db);
        dupes.slice(i, i + 400).forEach((d) => batch.delete(doc(db!, 'trips', d.tripId)));
        await batch.commit();
      }
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to remove duplicate trips.');
    }
  };

  const handleCancelTrip = async (t: TripRecord) => {
    if (!db) return;
    const reason = window.prompt(`Reason for cancelling ${t.busNumber} (${t.routeName}):`);
    if (!reason?.trim()) return;
    try {
      await updateDoc(doc(db, 'trips', t.tripId), {
        status: 'cancelled',
        cancelledReason: reason.trim(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to cancel trip.');
    }
  };

  const handleDeleteTrip = async (t: TripRecord) => {
    if (!db || !window.confirm(`Delete trip ${t.date} — ${t.routeName}?`)) return;
    try {
      await deleteDoc(doc(db, 'trips', t.tripId));
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to delete trip.');
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      `bustrack-trips-${selectedDate}.csv`,
      ['Date', 'Direction', 'Start Time', 'Route', 'Bus', 'Driver', 'Status'],
      filteredTrips.map((t) => [
        t.date,
        t.direction,
        t.scheduledStartTime || '',
        t.routeName,
        t.busNumber,
        t.driverName,
        t.status,
      ]),
    );
  };

  const statusBadge = (status: string) => {
    if (['active', 'in_transit', 'started', 'en_route', 'approaching', 'arrived'].includes(status)) {
      return 'bg-emerald-100 text-emerald-700';
    }
    if (status === 'delayed') return 'bg-orange-100 text-orange-700';
    if (status === 'completed') return 'bg-emerald-50 text-emerald-700';
    if (status === 'cancelled') return 'bg-red-100 text-status-error';
    return 'bg-accent-container text-amber-800';
  };

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap p-1 rounded-control bg-surface border border-surface-outline">
            <button
              type="button"
              onClick={() => setView('daily')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                view === 'daily' ? 'bg-primary text-white' : 'text-ink-secondary'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              Daily
            </button>
            <button
              type="button"
              onClick={() => setView('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                view === 'calendar' ? 'bg-primary text-white' : 'text-ink-secondary'
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Calendar
            </button>
          </div>

          {view === 'daily' && (
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-3 py-1.5 rounded-control border border-surface-outline bg-surface text-xs"
            />
          )}

          <select value={driverFilter} onChange={(e) => setDriverFilter(e.target.value)} className="px-2.5 py-1.5 rounded-control border border-surface-outline bg-surface text-xs">
            <option value="all">All Drivers</option>
            {drivers.map((d) => (
              <option key={d.driverId} value={d.driverId}>{d.name}</option>
            ))}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-2.5 py-1.5 rounded-control border border-surface-outline bg-surface text-xs">
            <option value="all">All Status</option>
            <option value="scheduled">Scheduled</option>
            <option value="active">Active</option>
            <option value="in_transit">In Transit</option>
            <option value="started">Started</option>
            <option value="delayed">Delayed</option>
            <option value="en_route">En Route</option>
            <option value="approaching">Approaching</option>
            <option value="arrived">Arrived</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <select value={directionFilter} onChange={(e) => setDirectionFilter(e.target.value)} className="px-2.5 py-1.5 rounded-control border border-surface-outline bg-surface text-xs">
            <option value="all">All Directions</option>
            <option value="morning_pickup">Morning Pickup</option>
            <option value="afternoon_dropoff">Afternoon Drop-off</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void handleRemoveDuplicates()} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-control border border-surface-outline bg-surface hover:bg-surface-bg text-xs font-semibold">
            <Sparkles className="h-3.5 w-3.5" />
            Remove Duplicates
          </button>
          <button type="button" onClick={handleExportCsv} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-control border border-surface-outline bg-surface hover:bg-surface-bg text-xs font-semibold">
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
          <button type="button" onClick={() => setCreateOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-primary hover:bg-primary-hover text-white text-sm font-semibold">
            <Plus className="h-4 w-4" />
            Schedule Trip
          </button>
        </div>
      </div>

      {/* View Content */}
      {view === 'daily' ? (
        <div className="space-y-2.5">
          {filteredTrips.length === 0 ? (
            <div className="bustrack-card p-10 text-center text-sm text-ink-secondary">
              No trips scheduled for {selectedDate}.
            </div>
          ) : (
            filteredTrips.map((t) => {
              const pickupCount = t.studentPickupStatus ? Object.keys(t.studentPickupStatus).length : 0;
              return (
                <div
                  key={t.tripId}
                  className="bustrack-card-hover border-blue-200/80 bg-gradient-to-br from-blue-50/90 via-slate-50/60 to-white p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-ink-primary">{t.busNumber}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${statusBadge(t.status)}`}>
                        {t.status}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] bg-primary-container text-primary font-medium">
                        {t.direction === 'morning_pickup' ? 'Morning Pickup' : 'Afternoon Drop-off'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-ink-primary">{t.routeName}</p>
                    <p className="text-xs text-ink-secondary tabular-nums">
                      Driver: {t.driverName} · Start: {t.scheduledStartTime || '—'} · Date: {t.date}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPickupModalTrip(t)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-surface-outline text-xs font-medium text-ink-primary hover:bg-surface-bg"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      Pickups ({pickupCount})
                    </button>
                    {t.status !== 'cancelled' && t.status !== 'completed' && (
                      <button
                        type="button"
                        onClick={() => void handleCancelTrip(t)}
                        className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-status-error hover:bg-red-100"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteTrip(t)}
                      className="p-1.5 rounded-lg text-ink-muted hover:bg-red-50 hover:text-status-error"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="bustrack-card p-4">
          <div className="flex items-center justify-between mb-4">
            <button
              type="button"
              onClick={() => setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() - 1, 1))}
              className="p-1.5 rounded-lg border border-surface-outline hover:bg-surface-bg"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h3 className="font-display font-bold text-ink-primary">
              {monthCursor.toLocaleString(undefined, { month: 'long', year: 'numeric' })}
            </h3>
            <button
              type="button"
              onClick={() => setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 1))}
              className="p-1.5 rounded-lg border border-surface-outline hover:bg-surface-bg"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center text-[10px] sm:text-xs font-semibold text-ink-muted mb-2">
            {WEEKDAYS.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 sm:gap-2">
            {calendarCells.map((cell, idx) => {
              if (!cell.date) return <div key={`empty-${idx}`} className="h-12 sm:h-20" />;
              const dayTrips = tripsByDate.get(cell.date) || [];
              const hasActive = dayTrips.some((t) => t.status === 'active' || t.status === 'completed');
              const hasCancelled = dayTrips.some((t) => t.status === 'cancelled');
              const hasScheduled = dayTrips.some((t) => t.status === 'scheduled');
              return (
                <button
                  key={cell.date}
                  type="button"
                  onClick={() => {
                    setSelectedDate(cell.date!);
                    setView('daily');
                  }}
                  className={`h-12 sm:h-20 p-1 sm:p-2 rounded-lg sm:rounded-control border text-left flex flex-col justify-between transition-colors hover:border-primary ${
                    cell.date === selectedDate ? 'border-primary bg-primary-container/40' : 'border-surface-outline bg-surface'
                  }`}
                >
                  <span className="text-xs font-semibold tabular-nums text-ink-primary">{cell.day}</span>
                  {dayTrips.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {hasScheduled && <span className="h-2 w-2 rounded-full bg-accent" title="Scheduled" />}
                      {hasActive && <span className="h-2 w-2 rounded-full bg-status-success" title="Active/Completed" />}
                      {hasCancelled && <span className="h-2 w-2 rounded-full bg-status-error" title="Cancelled" />}
                      <span className="text-[10px] font-medium text-ink-secondary ml-auto tabular-nums">
                        {dayTrips.length}
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Schedule Trip Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-primary/40 p-4">
          <form onSubmit={handleCreateTrips} className="bustrack-card w-full max-w-lg p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">Schedule / Assign Trip</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1 rounded-lg hover:bg-surface-bg">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Route *</label>
              <select required value={form.routeId} onChange={(e) => setForm({ ...form, routeId: e.target.value })} className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm">
                <option value="">Select route...</option>
                {routes.map((r) => (
                  <option key={r.routeId} value={r.routeId}>{r.name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Bus *</label>
                <select required value={form.busId} onChange={(e) => setForm({ ...form, busId: e.target.value })} className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm">
                  <option value="">Select bus...</option>
                  {buses.map((b) => (
                    <option key={b.busId} value={b.busId}>{b.registrationNumber}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Driver *</label>
                <select required value={form.driverId} onChange={(e) => setForm({ ...form, driverId: e.target.value })} className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm">
                  <option value="">Select driver...</option>
                  {drivers.map((d) => (
                    <option key={d.driverId} value={d.driverId}>{d.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Start Date *</label>
                <input type="date" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Repeat Mode</label>
                <select value={form.repeatMode} onChange={(e) => setForm({ ...form, repeatMode: e.target.value as RepeatMode })} className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm">
                  <option value="single">Single Day</option>
                  <option value="week">1 Week (7 days)</option>
                  <option value="month">1 Month (30 days)</option>
                  <option value="custom">Custom Weekdays</option>
                </select>
              </div>
            </div>
            {form.repeatMode === 'custom' && (
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map((day, i) => (
                  <button
                    key={day}
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        customDays: prev.customDays.includes(i)
                          ? prev.customDays.filter((d) => d !== i)
                          : [...prev.customDays, i],
                      }))
                    }
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                      form.customDays.includes(i)
                        ? 'bg-primary text-white border-primary'
                        : 'bg-surface border-surface-outline text-ink-secondary'
                    }`}
                  >
                    {day}
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Direction</label>
                <select value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value as DirectionChoice })} className="w-full px-2 py-2 rounded-control border border-surface-outline text-xs">
                  <option value="both">Both (AM + PM)</option>
                  <option value="morning_pickup">Morning Pickup</option>
                  <option value="afternoon_dropoff">Afternoon Drop-off</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">AM Time</label>
                <input type="time" value={form.morningTime} onChange={(e) => setForm({ ...form, morningTime: e.target.value })} className="w-full px-2 py-2 rounded-control border border-surface-outline text-xs" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">PM Time</label>
                <input type="time" value={form.afternoonTime} onChange={(e) => setForm({ ...form, afternoonTime: e.target.value })} className="w-full px-2 py-2 rounded-control border border-surface-outline text-xs" />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.skipSundays} onChange={(e) => setForm({ ...form, skipSundays: e.target.checked })} />
              Skip Sundays
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="px-4 py-2 rounded-control border border-surface-outline text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-control bg-primary text-white text-xs font-semibold disabled:opacity-50">
                {saving ? 'Scheduling...' : 'Create Trip(s)'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Recorded Student Pickup Timings Modal */}
      {pickupModalTrip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-primary/40 p-4">
          <div className="bustrack-card w-full max-w-md p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-display font-bold">Pickup / Drop-off Timings</h3>
                <p className="text-xs text-ink-secondary">
                  {pickupModalTrip.busNumber} · {pickupModalTrip.routeName} ({pickupModalTrip.date})
                </p>
              </div>
              <button type="button" onClick={() => setPickupModalTrip(null)} className="p-1 rounded-lg hover:bg-surface-bg">
                <X className="h-4 w-4" />
              </button>
            </div>
            {!pickupModalTrip.studentPickupStatus ||
            Object.keys(pickupModalTrip.studentPickupStatus).length === 0 ? (
              <p className="text-sm text-ink-secondary py-4 text-center">
                No pickup/drop-off events recorded for this trip yet.
              </p>
            ) : (
              <ul className="space-y-2 max-h-64 overflow-y-auto">
                {Object.entries(pickupModalTrip.studentPickupStatus).map(([sid, val]) => (
                  <li key={sid} className="p-2.5 rounded-control bg-surface-bg border border-surface-outline text-xs">
                    <p className="font-mono font-semibold text-ink-primary">{sid}</p>
                    <pre className="mt-1 text-[11px] text-ink-secondary whitespace-pre-wrap">
                      {typeof val === 'string' ? val : JSON.stringify(val, null, 2)}
                    </pre>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
