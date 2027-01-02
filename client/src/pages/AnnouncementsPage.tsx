import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { Megaphone, Send } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { apiRequest, ApiError } from '../services/api';
import type {
  DriverRecord,
  NotificationRecord,
  RouteRecord,
  TripRecord,
} from '../types/models';
import { normalizeTimestampMs } from '../utils/routing';

type AudienceTarget =
  | 'all_parents'
  | 'all_drivers'
  | 'everyone'
  | 'route_parents'
  | 'trip'
  | 'driver'
  | 'pending_fees';

const TARGET_LABELS: Record<AudienceTarget, string> = {
  all_parents: 'All Parents',
  all_drivers: 'All Drivers',
  everyone: 'Everyone (All Parents + Drivers)',
  route_parents: 'Parents of Specific Route',
  trip: 'Specific Trip (Parents + Driver)',
  driver: 'Specific Driver',
  pending_fees: 'Parents with Pending Bus Fees',
};

export function AnnouncementsPage() {
  const { staff } = useAuth();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [target, setTarget] = useState<AudienceTarget>('all_parents');
  const [tripId, setTripId] = useState('');
  const [routeId, setRouteId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [drivers, setDrivers] = useState<DriverRecord[]>([]);
  const [history, setHistory] = useState<NotificationRecord[]>([]);
  const [pendingFeeCount, setPendingFeeCount] = useState<number>(0);

  useEffect(() => {
    if (!db || !staff) return;
    const s = staff.schoolId;
    const u1 = onSnapshot(
      query(
        collection(db, 'trips'),
        where('schoolId', '==', s),
        where('status', 'in', ['scheduled', 'active', 'in_transit', 'started', 'delayed', 'en_route']),
        limit(100),
      ),
      (snap) => {
        setTrips(snap.docs.map((d) => ({ tripId: d.id, ...(d.data() as Omit<TripRecord, 'tripId'>) })));
      },
    );
    const u2 = onSnapshot(
      query(collection(db, 'routes'), where('schoolId', '==', s), where('active', '==', true)),
      (snap) => {
        setRoutes(snap.docs.map((d) => ({ routeId: d.id, ...(d.data() as Omit<RouteRecord, 'routeId'>) })));
      },
    );
    const u3 = onSnapshot(
      query(collection(db, 'drivers'), where('schoolId', '==', s), where('active', '==', true)),
      (snap) => {
        setDrivers(snap.docs.map((d) => ({ driverId: d.id, ...(d.data() as Omit<DriverRecord, 'driverId'>) })));
      },
    );
    const u4 = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('schoolId', '==', s),
        where('type', '==', 'announcement'),
        limit(50),
      ),
      (snap) => {
        const docs = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<NotificationRecord, 'id'>),
        }));
        docs.sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt));
        setHistory(docs);
      },
    );
    const u5 = onSnapshot(
      query(
        collection(db, 'studentFees'),
        where('schoolId', '==', s),
        where('remainingAmount', '>', 0),
      ),
      (snap) => {
        setPendingFeeCount(snap.size);
      },
      () => setPendingFeeCount(0),
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, [staff]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!staff || !title.trim() || !body.trim()) return;
    setSending(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      await apiRequest('/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          body: body.trim(),
          target,
          tripId: target === 'trip' ? tripId : undefined,
          routeId: target === 'route_parents' ? routeId : undefined,
          driverId: target === 'driver' ? driverId : undefined,
        }),
      });
      setStatusMsg('Announcement sent successfully.');
      window.setTimeout(() => setStatusMsg(null), 4000);
      setTitle('');
      setBody('');
    } catch (apiErr) {
      // Only fall back when the Express API is unreachable/unavailable — never on 400/401/403/500 validation or auth errors
      if (apiErr instanceof ApiError && apiErr.status !== 503 && apiErr.status !== 504) {
        setErrorMsg(apiErr.message);
        return;
      }
      // Spark-plan direct Firestore fallback if Express server isn't running
      if (db) {
        try {
          const fallbackLabel =
            target === 'route_parents'
              ? `Parents of Route: ${routes.find((r) => r.routeId === routeId)?.name || routeId}`
              : target === 'driver'
                ? `Driver: ${drivers.find((d) => d.driverId === driverId)?.name || driverId}`
                : target === 'trip'
                  ? `Trip: ${trips.find((t) => t.tripId === tripId)?.routeName || tripId} (Parents + Driver)`
                  : TARGET_LABELS[target];

          await addDoc(collection(db, 'notifications'), {
            schoolId: staff.schoolId,
            type: 'announcement',
            title: title.trim(),
            body: body.trim(),
            target,
            targetLabel: fallbackLabel,
            recipientUids: [],
            readByUids: [],
            tripId: target === 'trip' && tripId ? tripId : null,
            routeId: target === 'route_parents' && routeId ? routeId : null,
            driverId: target === 'driver' && driverId ? driverId : null,
            createdBy: staff.uid,
            createdByName: staff.displayName,
            createdAt: serverTimestamp(),
          });
          setStatusMsg(
            `Saved announcement for ${fallbackLabel} (Express API offline, push not dispatched).`,
          );
          setTitle('');
          setBody('');
        } catch (fsErr) {
          setErrorMsg(fsErr instanceof Error ? fsErr.message : 'Failed to send announcement.');
        }
      } else {
        setErrorMsg(apiErr instanceof Error ? apiErr.message : 'Failed to send announcement.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Compose Form */}
      <form onSubmit={handleSend} className="lg:col-span-5 bustrack-card p-5 space-y-4 self-start">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-control bg-accent-container text-amber-700 flex items-center justify-center">
            <Megaphone className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-display font-bold text-ink-primary">New Announcement</h2>
            <p className="text-xs text-ink-secondary">Send to parents, drivers, routes, or trips</p>
          </div>
        </div>

        {statusMsg && (
          <div className="p-3 rounded-control bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 font-medium">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-control bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
            {errorMsg}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium mb-1">Target Audience</label>
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value as AudienceTarget)}
            className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm bg-surface"
          >
            <option value="all_parents">All Parents</option>
            <option value="all_drivers">All Drivers</option>
            <option value="everyone">Everyone (All Parents + Drivers)</option>
            <option value="route_parents">Parents of Specific Route</option>
            <option value="trip">Specific Trip (Parents + Driver)</option>
            <option value="driver">Specific Driver</option>
            <option value="pending_fees">Parents with Pending Bus Fees</option>
          </select>
        </div>

        {target === 'pending_fees' && (
          <div className="p-3 rounded-control bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-2">
            <span>
              Sends <strong>only</strong> to parents whose student&apos;s bus fees are still remaining (excludes fully paid parents).
              {pendingFeeCount > 0 ? ` (${pendingFeeCount} student(s) due)` : ''}
            </span>
            <button
              type="button"
              onClick={() => {
                setTitle('Bus Fee Payment Reminder');
                setBody(
                  "Dear Parent, your child's school bus fee payment is pending. Please clear the remaining balance at the earliest. Thank you.",
                );
              }}
              className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold shrink-0"
            >
              Fill Message
            </button>
          </div>
        )}

        {target === 'route_parents' && (
          <div>
            <label className="block text-xs font-medium mb-1">Select Route *</label>
            <select
              required
              value={routeId}
              onChange={(e) => setRouteId(e.target.value)}
              className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm bg-surface"
            >
              <option value="">Choose route...</option>
              {routes.map((r) => (
                <option key={r.routeId} value={r.routeId}>
                  {r.name} {r.code ? `(${r.code})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {target === 'trip' && (
          <div>
            <label className="block text-xs font-medium mb-1">Select Trip *</label>
            <select
              required
              value={tripId}
              onChange={(e) => setTripId(e.target.value)}
              className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm bg-surface"
            >
              <option value="">Choose trip...</option>
              {trips.map((t) => (
                <option key={t.tripId} value={t.tripId}>
                  {t.date} · {t.busNumber} · {t.routeName} ({t.driverName})
                </option>
              ))}
            </select>
          </div>
        )}

        {target === 'driver' && (
          <div>
            <label className="block text-xs font-medium mb-1">Select Driver *</label>
            <select
              required
              value={driverId}
              onChange={(e) => setDriverId(e.target.value)}
              className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm bg-surface"
            >
              <option value="">Choose driver...</option>
              {drivers.map((d) => (
                <option key={d.driverId} value={d.driverId}>
                  {d.name} {d.phone ? `(${d.phone})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium mb-1">Title *</label>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Bus Delay Notice"
            className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">Message *</label>
          <textarea
            required
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write your announcement message..."
            className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={sending}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-control bg-primary hover:bg-primary-hover text-white text-sm font-semibold disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          {sending ? 'Sending...' : 'Send Announcement'}
        </button>
      </form>

      {/* History Cards */}
      <div className="lg:col-span-7 space-y-3">
        <h3 className="text-sm font-display font-bold text-ink-primary">
          Announcement History ({history.length})
        </h3>
        {history.length === 0 ? (
          <div className="bustrack-card p-10 text-center text-sm text-ink-secondary">
            No announcements sent yet.
          </div>
        ) : (
          history.map((item) => {
            const raw = item as unknown as Record<string, unknown>;
            const ts = normalizeTimestampMs(item.createdAt);
            const targetBadge =
              (typeof raw.targetLabel === 'string' && raw.targetLabel) ||
              (item.tripId ? `Trip ${item.tripId.slice(0, 8)}` : 'All Parents');
            const titleLower = (item.title || '').toLowerCase();
            const isResolved = titleLower.includes('resolved');
            const isTripUpdate = titleLower.includes('trip assignment') || titleLower.includes('replaced');
            const cardColor = isResolved
              ? 'border-l-4 border-l-emerald-500 border-emerald-300/80 bg-gradient-to-br from-emerald-100/90 via-emerald-50/70 to-white'
              : isTripUpdate
                ? 'border-l-4 border-l-amber-500 border-amber-300/80 bg-gradient-to-br from-amber-100/90 via-amber-50/70 to-white'
                : 'border-l-4 border-l-teal-500 border-teal-300/80 bg-gradient-to-br from-teal-100/80 via-blue-50/60 to-white';
            const badgeColor = isResolved
              ? 'bg-emerald-200/70 text-emerald-900'
              : isTripUpdate
                ? 'bg-amber-200/70 text-amber-900'
                : 'bg-primary-container text-primary';
            return (
              <div
                key={item.id}
                className={`bustrack-card-hover p-4 space-y-1.5 ${cardColor}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h4 className="text-sm font-bold text-ink-primary">{item.title}</h4>
                  <span className="text-[11px] text-ink-muted tabular-nums whitespace-nowrap">
                    {ts ? new Date(ts).toLocaleString() : 'Just now'}
                  </span>
                </div>
                <p className="text-sm text-ink-secondary whitespace-pre-wrap">{item.body}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                  <span className={`px-2 py-0.5 rounded-full font-semibold ${badgeColor}`}>
                    {targetBadge}
                  </span>
                  <span className="text-ink-muted">By: {item.createdByName || 'Admin'}</span>
                  {Array.isArray(item.recipientUids) && item.recipientUids.length > 0 && (
                    <span className="text-ink-muted tabular-nums">
                      · {item.recipientUids.length} recipient(s)
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
