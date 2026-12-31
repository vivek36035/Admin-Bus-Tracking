import {
  AlertTriangle,
  ArrowLeft,
  Bus,
  CalendarDays,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Map,
  Megaphone,
  Menu,
  Route,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/live', label: 'Live Fleet Map', icon: Map },
  { to: '/trips', label: 'Trips & Schedule', icon: CalendarDays },
  { to: '/fleet', label: 'Fleet', icon: Bus },
  { to: '/students', label: 'Students & Parents', icon: Users },
  { to: '/fees', label: 'Bus Fees', icon: IndianRupee },
  { to: '/routes', label: 'Routes & Stops', icon: Route },
  { to: '/history', label: 'History & Alerts', icon: AlertTriangle },
  { to: '/announcements', label: 'Announcements', icon: Megaphone },
  { to: '/settings', label: 'Settings & Logs', icon: Settings },
];

const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Super Admin',
  transport_manager: 'Transport Manager',
  dispatcher: 'Dispatcher',
};

export function Layout() {
  const { staff, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const showBackButton = location.pathname !== '/dashboard';

  const currentTitle =
    NAV_ITEMS.find((item) => location.pathname.startsWith(item.to))?.label || 'Dashboard';

  const initials = (staff?.displayName || 'A')
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="h-screen overflow-hidden flex bg-[#d2eefc]">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/50 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Rich Deep Indigo Sidebar (independent scroll) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 h-full w-[264px] bg-gradient-to-b from-[#172E6E] via-[#1E3A8A] to-[#172554] text-white flex flex-col shrink-0 overflow-hidden shadow-xl transition-transform duration-200 lg:relative lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand */}
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-3 group cursor-default">
            <div className="h-10 w-10 rounded-xl bg-accent text-[#172554] flex items-center justify-center shadow-md shadow-amber-900/20 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6">
              <Bus className="h-5 w-5 stroke-[2.3]" />
            </div>
            <div>
              <p className="font-display font-bold text-white leading-none text-[15px] tracking-tight">
                BusTrack
              </p>
              <p className="text-[11px] font-medium text-blue-200/80 mt-1">Admin Control</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-blue-100 hover:bg-white/10"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 min-h-0 px-2.5 py-3 space-y-1 overflow-y-auto overscroll-contain">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `group flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-all duration-200 hover:translate-x-1 ${
                  isActive
                    ? 'bg-white text-primary shadow-sm'
                    : 'text-blue-100/90 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`h-6 w-6 rounded-md flex items-center justify-center transition-transform duration-200 group-hover:scale-110 ${
                      isActive
                        ? 'bg-accent/20 text-amber-600'
                        : 'text-blue-200/80 group-hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                  </span>
                  <span className="truncate">{label}</span>
                  {isActive && (
                    <span className="ml-auto h-1.5 w-1.5 rounded-full bg-accent shrink-0" />
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* User Profile Card */}
        <div className="p-2.5 border-t border-white/10">
          <div className="p-2.5 rounded-xl bg-white/10 backdrop-blur-sm mb-1.5 flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-full bg-accent text-[#172554] font-display font-bold text-xs flex items-center justify-center shrink-0">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-white truncate">
                {staff?.displayName}
              </p>
              <p className="text-[11px] text-blue-200/80 truncate">{staff?.email}</p>
              <span className="mt-1 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-400/20 text-amber-200 border border-amber-300/25">
                {staff ? ROLE_LABELS[staff.role] || staff.role : 'Staff'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-blue-100 hover:bg-red-500/20 hover:text-red-200 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content (independent scroll) */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <header className="h-14 sm:h-16 shrink-0 bg-[#4B5563] border-b border-[#6B7280] px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 z-20 shadow-sm">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-xl text-gray-200 hover:bg-white/10 border border-gray-600 shrink-0"
              aria-label="Open sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>
            {showBackButton && (
              <button
                type="button"
                onClick={() => navigate(-1)}
                className="p-2 rounded-xl text-white bg-white/10 hover:bg-white/20 border border-white/20 shrink-0"
                title="Go back"
                aria-label="Go back"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div className="min-w-0">
              <h1
                key={currentTitle}
                className="title-slide text-base sm:text-lg font-display font-bold text-white leading-tight truncate"
              >
                {currentTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 live-dot" />
              System Online
            </span>
            <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full text-xs font-mono font-medium bg-white/10 text-gray-100 border border-white/15">
              {staff?.schoolId}
            </span>
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4 lg:p-6">
          <div key={location.pathname} className="page-enter max-w-7xl w-full mx-auto">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
