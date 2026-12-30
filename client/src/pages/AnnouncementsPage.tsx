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
import { apiRequest } from '../services/api';
import type { NotificationRecord, TripRecord } from '../types/models';
import { normalizeTimestampMs } from '../utils/routing';

export function AnnouncementsPage() {
  const { staff } = useAuth();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [target, setTarget] = useState<'all' | 'trip'>('all');
  const [tripId, setTripId] = useState('');
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [history, setHistory] = useState<NotificationRecord[]>([]);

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
    return () => {
      u1();
      u2();
    };
  }, [staff]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!staff || !title.trim() || !body.trim()) return;
    setSending(true);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ recipientCount: number; pushDispatched: boolean }>(
        '/announcements',
        {
          method: 'POST',
          body: JSON.stringify({
            title: title.trim(),
            body: body.trim(),
            target,
            tripId: target === 'trip' ? tripId : undefined,
          }),
        },
      );
      setStatusMsg(
        `Sent to ${res.recipientCount} parent(s)${res.pushDispatched ? ' with push notifications' : ''}.`,
      );
      setTitle('');
      setBody('');
    } catch {
      // Spark-plan direct Firestore fallback if Express server isn't running
      if (db) {
        await addDoc(collection(db, 'notifications'), {
          schoolId: staff.schoolId,
          type: 'announcement',
          title: title.trim(),
          body: body.trim(),
          recipientUids: [],
          readByUids: [],
          tripId: target === 'trip' && tripId ? tripId : null,
          createdBy: staff.uid,
          createdByName: staff.displayName,
          createdAt: serverTimestamp(),
        });
        setStatusMsg('Saved announcement to Firestore (Express API offline, push not dispatched).');
        setTitle('');
        setBody('');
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
            <p className="text-xs text-ink-secondary">Delivered safely via Express server</p>
          </div>
        </div>

        {statusMsg && (
          <div className="p-3 rounded-control bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 font-medium">
            {statusMsg}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium mb-1">Target Audience</label>
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value as 'all' | 'trip')}
            className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
          >
            <option value="all">All Active Parents</option>
            <option value="trip">Specific Trip Parents</option>
          </select>
        </div>

        {target === 'trip' && (
          <div>
            <label className="block text-xs font-medium mb-1">Select Trip *</label>
            <select
              required
              value={tripId}
              onChange={(e) => setTripId(e.target.value)}
              className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
            >
              <option value="">Choose trip...</option>
              {trips.map((t) => (
                <option key={t.tripId} value={t.tripId}>
                  {t.date} · {t.busNumber} · {t.routeName}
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
            placeholder="Write your announcement message for parents..."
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
            const ts = normalizeTimestampMs(item.createdAt);
            return (
              <div key={item.id} className="bustrack-card p-4 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-sm font-bold text-ink-primary">{item.title}</h4>
                  <span className="text-[11px] text-ink-muted tabular-nums whitespace-nowrap">
                    {ts ? new Date(ts).toLocaleString() : 'Just now'}
                  </span>
                </div>
                <p className="text-sm text-ink-secondary whitespace-pre-wrap">{item.body}</p>
                <div className="flex items-center gap-3 pt-1 text-[11px] text-ink-muted">
                  <span>By: {item.createdByName || 'Admin'}</span>
                  <span>
                    Target: {item.tripId ? `Trip ${item.tripId.slice(0, 8)}` : 'All Parents'}
                  </span>
                  {Array.isArray(item.recipientUids) && item.recipientUids.length > 0 && (
                    <span className="tabular-nums">{item.recipientUids.length} recipient(s)</span>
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
