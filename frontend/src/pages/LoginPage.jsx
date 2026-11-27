import { useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CloudSun,
  LoaderCircle,
  LockKeyhole,
  MoonStar,
  ShieldAlert,
  Sun,
  UserRound,
} from 'lucide-react';
import api from '../api/client';

function getLocalGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return { text: 'Good morning', Icon: Sun };
  if (hour < 17) return { text: 'Good afternoon', Icon: CloudSun };
  return { text: 'Good evening', Icon: MoonStar };
}

export default function LoginPage({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [greeting] = useState(getLocalGreeting);
  const GreetingIcon = greeting.Icon;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const response = await api.post('/auth/login', { username, password });
      localStorage.setItem('mau_token', response.data.token);
      localStorage.setItem('mau_user', JSON.stringify(response.data.user));
      onLogin(response.data);
    } catch (requestError) {
      setError(
        requestError.response?.data?.error ||
          'Login failed. Check your details and confirm the server is available.',
      );
    } finally {
      setLoading(false);
    }
  };

  const updateUsername = (event) => {
    setUsername(event.target.value);
    if (error) setError('');
  };

  const updatePassword = (event) => {
    setPassword(event.target.value);
    if (error) setError('');
  };

  return (
    <main className="relative isolate flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-slate-950 via-blue-950 to-teal-900 px-4 py-10 sm:px-6">
      <div aria-hidden="true" className="pointer-events-none absolute -left-32 top-[-7rem] -z-10 h-96 w-96 rounded-full bg-blue-500/20 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-36 -right-20 -z-10 h-[28rem] w-[28rem] rounded-full bg-teal-400/20 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-400/10 blur-3xl" />

      <section className="w-full max-w-[460px] rounded-3xl border border-white/40 bg-white/[0.96] p-6 shadow-2xl shadow-black/30 backdrop-blur-xl sm:p-9">
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50 px-3.5 py-1.5 text-xs font-semibold text-blue-900">
            <GreetingIcon size={15} className="text-emerald-700" />
            {greeting.text}
          </div>

          <div className="mx-auto mt-6 flex h-[68px] w-[68px] items-center justify-center rounded-[1.35rem] bg-gradient-to-br from-blue-800 via-blue-900 to-teal-700 text-white shadow-lg shadow-blue-900/25 ring-4 ring-blue-50">
            <Building2 size={32} strokeWidth={1.7} />
          </div>

          <p className="mt-5 text-xs font-bold uppercase tracking-[0.2em] text-emerald-800">Mekdela Amba University</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950">MAU SACCO Portal</h1>
          <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-slate-500">
            Mekdela Amba University Staff Saving &amp; Credit System
          </p>
        </div>

        <div className="my-7 flex items-center gap-3">
          <span className="h-px flex-1 bg-slate-200" />
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Staff sign in</span>
          <span className="h-px flex-1 bg-slate-200" />
        </div>

        {error && (
          <div
            role="alert"
            className="mau-error-shake mb-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-800"
          >
            <ShieldAlert size={19} className="mt-0.5 shrink-0 text-red-600" />
            <p className="leading-5">{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label htmlFor="username" className="mb-2 block text-sm font-semibold text-slate-700">
              Username
            </label>
            <div className="relative">
              <UserRound size={18} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                id="username"
                name="username"
                type="text"
                value={username}
                onChange={updateUsername}
                autoComplete="username"
                placeholder="Enter your username"
                required
                disabled={loading}
                aria-invalid={Boolean(error)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3.5 pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-700 focus:bg-white focus:ring-4 focus:ring-blue-700/10 disabled:cursor-not-allowed disabled:opacity-60"
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="mb-2 block text-sm font-semibold text-slate-700">
              Password
            </label>
            <div className="relative">
              <LockKeyhole size={18} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                id="password"
                name="password"
                type="password"
                value={password}
                onChange={updatePassword}
                autoComplete="current-password"
                placeholder="Enter your password"
                required
                disabled={loading}
                aria-invalid={Boolean(error)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3.5 pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-700 focus:bg-white focus:ring-4 focus:ring-blue-700/10 disabled:cursor-not-allowed disabled:opacity-60"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="group mt-2 inline-flex w-full items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-blue-900 via-blue-800 to-teal-700 px-5 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-900/20 transition duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-blue-900/25 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-75 disabled:hover:translate-y-0"
          >
            {loading ? (
              <>
                <LoaderCircle size={18} className="animate-spin" />
                Signing in...
              </>
            ) : (
              'Sign in to your account'
            )}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-slate-500">
          <ShieldAlert size={14} className="text-emerald-700" />
          Secure access for authorized MAU SACCO staff
        </div>

        <footer className="mt-7 border-t border-slate-200 pt-5 text-center">
          <p className="text-xs leading-5 text-slate-500">
            Mekdela Amba University <span className="px-1 text-slate-300">•</span>
            College of Computing &amp; Informatics
          </p>
          <a href="/" className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-800 transition hover:text-teal-700">
            <ArrowLeft size={14} /> Back to MAU SACCO
          </a>
        </footer>
      </section>
    </main>
  );
}
