import { AlertCircle, Bus, Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { isFirebaseConfigured } from '../config/firebase';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { staff, login, error, clearError } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  if (staff) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearError();
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = localError || error;

  return (
    <div className="min-h-screen relative overflow-hidden bg-gradient-to-br from-[#172E6E] via-[#1E3A8A] to-[#0F172A] flex items-center justify-center p-4">
      {/* Subtle decorative ambient blobs */}
      <div className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-amber-400/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 -right-20 h-96 w-96 rounded-full bg-blue-400/20 blur-3xl" />

      <div className="w-full max-w-md relative z-10">
        <div className="text-center mb-7">
          <div className="h-16 w-16 mx-auto rounded-2xl bg-accent text-[#172554] flex items-center justify-center shadow-xl shadow-slate-900/30 ring-4 ring-white/15">
            <Bus className="h-8 w-8 stroke-[2.2]" />
          </div>
          <h1 className="mt-4 text-3xl font-display font-extrabold text-white tracking-tight">
            BusTrack Admin
          </h1>
          <p className="mt-1.5 text-sm text-blue-100/85">
            School Transport Command Center
          </p>
        </div>

        <div className="bg-white rounded-2xl shadow-2xl shadow-slate-950/35 border border-white/60 p-6 sm:p-8">
          <div className="mb-5 flex items-center gap-2 text-xs font-semibold text-primary bg-primary-container px-3 py-2 rounded-xl">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>Sign in with your authorized school staff account</span>
          </div>

          {!isFirebaseConfigured && (
            <div className="mb-5 p-3.5 rounded-control bg-accent-container border border-amber-200 text-amber-900 text-xs leading-relaxed">
              <p className="font-semibold">Firebase setup required</p>
              <p className="mt-1">
                Copy <code className="font-mono">client/.env.example</code> to{' '}
                <code className="font-mono">client/.env</code> and add your Firebase Web config
                values from project <code className="font-mono">school-bus-tracking-f0597</code>.
              </p>
            </div>
          )}

          {displayError && (
            <div className="mb-5 p-3.5 rounded-control bg-red-50 border border-red-200 flex items-start gap-2.5 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{displayError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-semibold text-ink-primary mb-1.5 uppercase tracking-wide">
                Staff Email
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@school.edu"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-surface-outline bg-surface-bg text-sm text-ink-primary placeholder:text-ink-muted focus:bg-white transition-colors"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-semibold text-ink-primary mb-1.5 uppercase tracking-wide">
                Password
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-11 py-2.5 rounded-xl border border-surface-outline bg-surface-bg text-sm text-ink-primary placeholder:text-ink-muted focus:bg-white transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="p-1.5 rounded-lg text-ink-muted hover:text-primary hover:bg-primary-container absolute right-2 top-1/2 -translate-y-1/2 transition-colors"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !isFirebaseConfigured}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#1E3A8A] to-[#2549B0] hover:from-[#172E6E] hover:to-[#1E3A8A] text-white text-sm font-semibold shadow-md shadow-blue-900/25 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {submitting ? 'Signing in...' : 'Sign In to Admin Panel'}
            </button>
          </form>

          <p className="mt-5 text-center text-[11px] text-ink-muted">
            Restricted to <span className="font-semibold text-ink-secondary">super_admin</span>,{' '}
            <span className="font-semibold text-ink-secondary">transport_manager</span>, and{' '}
            <span className="font-semibold text-ink-secondary">dispatcher</span>.
          </p>
        </div>
      </div>
    </div>
  );
}
