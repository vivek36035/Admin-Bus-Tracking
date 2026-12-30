import {
  AlertTriangle,
  ArrowRight,
  Bus,
  CalendarPlus,
  Map,
  Megaphone,
  Radio,
  Route,
  UserCheck,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, getCountFromServer, query, where } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../services/api';
import type { DashboardSummary } from '../types/models';

const EMPTY_SUMMARY: DashboardSummary = {
  activeBuses: 0,
  activeDrivers: 0,
  activeStudents: 0,
  activeRoutes: 0,
  activeTrips: 0,
  openAlerts: 0,
};

export function DashboardPage() {
  const { staff } = useAuth();
  const navigate = useNavigate();
  const [summary, setSummary] = useState<DashboardSummary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function loadSummary() {
      if (!staff) return;
      setLoading(true);
      try {
        const data = await apiRequest<DashboardSummary>('/dashboard/summary');
        if (active) {
          setSummary(data);
        }
      } catch {
        if (db) {
          try {
            const s = staff.schoolId;
            const [buses, drivers, students, routes, trips, alerts] = await Promise.all([
              getCountFromServer(query(collection(db, 'buses'), where('schoolId', '==', s), where('active', '==', true))),
              getCountFromServer(query(collection(db, 'drivers'), where('schoolId', '==', s), where('active', '==', true))),
              getCountFromServer(query(collection(db, 'students'), where('schoolId', '==', s), where('active', '==', true))),
              getCountFromServer(query(collection(db, 'routes'), where('schoolId', '==', s), where('active', '==', true))),
              getCountFromServer(
                query(
                  collection(db, 'trips'),
                  where('schoolId', '==', s),
                  where('status', 'in', ['active', 'in_transit', 'started', 'delayed', 'en_route', 'approaching', 'arrived']),
                ),
              ),
              getCountFromServer(
                query(collection(db, 'exceptions'), where('schoolId', '==', s), where('status', 'in', ['open', 'acknowledged'])),
              ),
            ]);
            if (active) {
              setSummary({
                activeBuses: buses.data().count,
                activeDrivers: drivers.data().count,
                activeStudents: students.data().count,
                activeRoutes: routes.data().count,
                activeTrips: trips.data().count,
                openAlerts: alerts.data().count,
              });
            }
          } catch {
            // Keep default zero summary on failure
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadSummary();
    return () => {
      active = false;
    };
  }, [staff]);

  const kpiCards = [
    {
      label: 'Active Buses',
      hint: 'Registered & ready',
      value: summary.activeBuses,
      icon: Bus,
      to: '/fleet',
      iconStyle: 'bg-blue-100 text-[#1E3A8A]',
      cardStyle: 'border-surface-outline bg-white',
      valueStyle: 'text-ink-primary',
    },
    {
      label: 'Active Drivers',
      hint: 'Assigned staff',
      value: summary.activeDrivers,
      icon: UserCheck,
      to: '/fleet',
      iconStyle: 'bg-sky-100 text-sky-700',
      cardStyle: 'border-surface-outline bg-white',
      valueStyle: 'text-ink-primary',
    },
    {
      label: 'Active Students',
      hint: 'Enrolled riders',
      value: summary.activeStudents,
      icon: Users,
      to: '/students',
      iconStyle: 'bg-indigo-100 text-indigo-700',
      cardStyle: 'border-surface-outline bg-white',
      valueStyle: 'text-ink-primary',
    },
    {
      label: 'Active Routes',
      hint: 'Configured paths',
      value: summary.activeRoutes,
      icon: Route,
      to: '/routes',
      iconStyle: 'bg-amber-100 text-amber-700',
      cardStyle: 'border-surface-outline bg-white',
      valueStyle: 'text-ink-primary',
    },
    {
      label: 'Active Trips',
      hint: 'Live on the road',
      value: summary.activeTrips,
      icon: Radio,
      to: '/live',
      iconStyle: 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/30',
      cardStyle: 'border-emerald-200 bg-gradient-to-br from-emerald-50 to-white',
      valueStyle: 'text-emerald-700',
      live: summary.activeTrips > 0,
    },
    {
      label: 'Open Alerts',
      hint: summary.openAlerts > 0 ? 'Needs attention' : 'All clear',
      value: summary.openAlerts,
      icon: AlertTriangle,
      to: '/history',
      iconStyle:
        summary.openAlerts > 0
          ? 'bg-red-500 text-white shadow-sm shadow-red-500/30'
          : 'bg-slate-100 text-ink-muted',
      cardStyle:
        summary.openAlerts > 0
          ? 'border-red-200 bg-gradient-to-br from-red-50 to-white'
          : 'border-surface-outline bg-white',
      valueStyle: summary.openAlerts > 0 ? 'text-red-600' : 'text-ink-primary',
    },
  ];

  const quickActions = [
    {
      label: 'Live Fleet Map',
      desc: 'Track buses in real time',
      icon: Map,
      to: '/live',
      accent: 'bg-primary text-white',
    },
    {
      label: 'Schedule Trip',
      desc: 'Assign routes & drivers',
      icon: CalendarPlus,
      to: '/trips',
      accent: 'bg-accent text-[#172554]',
    },
    {
      label: 'Alerts & Reports',
      desc: 'View delays & export PDF',
      icon: AlertTriangle,
      to: '/history',
      accent: 'bg-rose-500 text-white',
    },
    {
      label: 'Announcements',
      desc: 'Message all parents',
      icon: Megaphone,
      to: '/announcements',
      accent: 'bg-teal-600 text-white',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Indigo Hero Welcome Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#172E6E] via-[#1E3A8A] to-[#2549B0] text-white p-6 shadow-lg shadow-blue-950/15">
        <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-amber-400/20 blur-2xl" />
        <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-2xl font-display font-bold tracking-tight">
              Welcome back, {staff?.displayName}
            </h2>
            <p className="text-sm text-blue-100/85 mt-1">
              Real-time control center for your school transport fleet
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate('/live')}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-accent hover:bg-amber-400 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-amber-500/30 text-[#172554] text-sm font-bold shadow-md transition-all self-start sm:self-center shrink-0"
          >
            <Map className="h-4 w-4" />
            Open Live Map
          </button>
        </div>
      </div>

      {/* 2x3 Clickable KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {kpiCards.map(({ label, hint, value, icon: Icon, to, iconStyle, cardStyle, valueStyle, live }) => (
          <button
            key={label}
            type="button"
            onClick={() => navigate(to)}
            className={`bustrack-card-hover ${cardStyle} p-5 text-left group`}
          >
            <div className="flex items-start justify-between">
              <div className={`h-11 w-11 rounded-xl flex items-center justify-center transition-transform duration-300 group-hover:scale-110 group-hover:rotate-3 ${iconStyle}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="flex items-center gap-2">
                {live && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-status-success live-dot" />
                    LIVE
                  </span>
                )}
                <ArrowRight className="h-4 w-4 text-ink-muted opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
              </div>
            </div>
            <p className={`mt-4 text-3xl font-display font-extrabold tabular-nums ${valueStyle}`}>
              {loading ? '—' : value}
            </p>
            <div className="mt-1 flex items-center justify-between">
              <p className="text-sm font-semibold text-ink-primary">{label}</p>
              <p className="text-[11px] font-medium text-ink-muted">{hint}</p>
            </div>
          </button>
        ))}
      </div>

      {/* Quick Actions */}
      <div>
        <h3 className="text-sm font-display font-bold text-ink-primary uppercase tracking-wider mb-3">
          Quick Actions
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {quickActions.map(({ label, desc, icon: Icon, to, accent }) => (
            <button
              key={label}
              type="button"
              onClick={() => navigate(to)}
              className="bustrack-card-hover p-4 flex items-center gap-3.5 text-left group"
            >
              <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3 ${accent}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-ink-primary group-hover:text-primary transition-colors truncate">
                  {label}
                </p>
                <p className="text-xs text-ink-muted truncate">{desc}</p>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
