import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  CheckCircle2,
  ChevronLeft,
  CloudSun,
  LoaderCircle,
  LockKeyhole,
  MoonStar,
  ShieldCheck,
  ShieldAlert,
  Sun,
  UserRound,
  X,
} from 'lucide-react';
import api from '../api/client';
import { useLanguage } from '../i18n/useLanguage';

function getLocalGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return { text: 'Good morning', Icon: Sun };
  if (hour < 17) return { text: 'Good afternoon', Icon: CloudSun };
  return { text: 'Good evening', Icon: MoonStar };
}

export default function LoginPage({ onLogin }) {
  const { t } = useLanguage();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [resetUsername, setResetUsername] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showResetModal, setShowResetModal] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const resetDialogRef = useRef(null);
  const [greeting, setGreeting] = useState(getLocalGreeting);
  const GreetingIcon = greeting.Icon;

  useEffect(() => {
    const updateGreeting = () => setGreeting(getLocalGreeting());
    const intervalId = window.setInterval(updateGreeting, 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    const dialog = resetDialogRef.current;
    if (!dialog) return;

    if (showResetModal && !dialog.open) dialog.showModal();
    if (!showResetModal && dialog.open) dialog.close();
  }, [showResetModal]);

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
          'Login failed. Check the offline demo username and password.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordUpdate = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');

    if (newPassword.length < 6) {
      setError('Your new password must be at least 6 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const loginResponse = await api.post('/auth/login', {
        username: resetUsername,
        password: currentPassword,
      });

      await api.post(
        '/auth/change-password',
        { currentPassword, newPassword },
        { headers: { Authorization: `Bearer ${loginResponse.data.token}` } },
      );

      setUsername(resetUsername);
      setPassword('');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowResetModal(false);
      setSuccess('Your password has been updated. Sign in with your new password.');
    } catch (requestError) {
      setError(
        requestError.response?.data?.error ||
          'Password update failed. Check the offline demo account details.',
      );
    } finally {
      setLoading(false);
    }
  };

  const openPasswordUpdate = () => {
    setResetUsername(username);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError('');
    setSuccess('');
    setShowResetModal(true);
  };

  const closePasswordUpdate = () => {
    setError('');
    setShowResetModal(false);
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
    <main className="relative isolate flex min-h-screen items-center justify-center overflow-hidden bg-slate-100 px-4 py-10 sm:px-6">
      <div aria-hidden="true" className="pointer-events-none absolute -left-32 top-[-7rem] -z-10 h-96 w-96 rounded-full bg-blue-400/20 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-36 -right-20 -z-10 h-[28rem] w-[28rem] rounded-full bg-sky-300/25 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-300/15 blur-3xl" />

      <section className="w-full max-w-[460px] rounded-3xl border border-white bg-white p-6 shadow-2xl shadow-slate-900/10 sm:p-9">
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50 px-3.5 py-1.5 text-xs font-semibold text-blue-900">
            <GreetingIcon size={15} className="text-sky-700" />
            {greeting.text}
          </div>

          <div className="mx-auto mt-6 flex h-[68px] w-[68px] items-center justify-center rounded-[1.35rem] bg-gradient-to-br from-blue-800 via-blue-900 to-sky-700 text-white shadow-lg shadow-blue-900/25 ring-4 ring-blue-50">
            <Building2 size={32} strokeWidth={1.7} />
          </div>

          <p className="mt-5 text-xs font-bold uppercase tracking-[0.2em] text-sky-800">Mekdela Amba University</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950">{t('MAU SACCO Portal')}</h1>
          <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-slate-500">
            {t('Mekdela Amba University Staff Saving & Credit System')}
          </p>
        </div>

        <div className="my-7 flex items-center gap-3">
          <span className="h-px flex-1 bg-slate-200" />
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">{t('Staff sign in')}</span>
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

        {success && (
          <div
            role="status"
            className="mb-5 flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3.5 text-sm text-sky-800"
          >
            <CheckCircle2 size={19} className="mt-0.5 shrink-0 text-sky-700" />
            <p className="leading-5">{success}</p>
          </div>
        )}

        <div className="mb-5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          <p className="font-semibold">{t('Offline demo sign-in')}</p>
          <p className="mt-1 text-xs leading-5 text-sky-800">
            {t('Member:')} <strong>kidist</strong>; {t('other demo roles:')} admin, chairperson, accountant, loancommittee, auditor.
            {t('Use password')} <strong>demo123</strong>. {t('Changes stay in this browser.')}
          </p>
        </div>

        <>
          <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label htmlFor="username" className="mb-2 block text-sm font-semibold text-slate-700">
                  {t('Username')}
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
                    placeholder={t('Enter your username')}
                    required
                    disabled={loading}
                    aria-invalid={Boolean(error)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3.5 pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-700 focus:bg-white focus:ring-4 focus:ring-blue-700/10 disabled:cursor-not-allowed disabled:opacity-60"
                  />
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <label htmlFor="password" className="text-sm font-semibold text-slate-700">
                    {t('Password')}
                  </label>
                  <button
                    type="button"
                    onClick={openPasswordUpdate}
                    className="text-xs font-semibold text-blue-800 transition hover:text-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
                  >
                    {t('Forgot Password?')}
                  </button>
                </div>
                <div className="relative">
                  <LockKeyhole size={18} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="password"
                    name="password"
                    type="password"
                    value={password}
                    onChange={updatePassword}
                    autoComplete="current-password"
                    placeholder={t('Enter your password')}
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
                className="group mt-2 inline-flex w-full items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-blue-900 via-blue-800 to-sky-700 px-5 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-900/20 transition duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-blue-900/25 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-75 disabled:hover:translate-y-0"
              >
                {loading ? (
                  <>
                    <LoaderCircle size={18} className="animate-spin" />
                    {t('Signing in...')}
                  </>
                ) : (
                  t('Sign in to your account')
                )}
              </button>
          </form>

          <div className="mt-6 flex items-center justify-center gap-2 text-xs text-slate-500">
            <ShieldAlert size={14} className="text-sky-700" />
            {t('Local demo access — no server connection')}
          </div>
        </>

        <footer className="mt-7 border-t border-slate-200 pt-5 text-center">
          <p className="text-xs leading-5 text-slate-500">
            Mekdela Amba University <span className="px-1 text-slate-300">•</span>
            College of Computing &amp; Informatics
          </p>
          <Link
            to="/"
            className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-blue-900 transition-colors hover:text-sky-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
          >
            <ChevronLeft size={14} aria-hidden="true" />
            Back to Home
          </Link>
        </footer>
      </section>

      <dialog
        ref={resetDialogRef}
        aria-labelledby="password-reset-title"
        onCancel={(event) => {
          if (loading) {
            event.preventDefault();
            return;
          }
          setShowResetModal(false);
        }}
        onClose={() => {
          setShowResetModal(false);
          setError('');
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && !loading) closePasswordUpdate();
        }}
        className="mau-password-dialog fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-3xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl shadow-slate-950/20 backdrop:bg-slate-950/40 backdrop:backdrop-blur-sm"
      >
        <div className="p-6 sm:p-8">
          <div className="mb-6 flex items-start justify-between gap-4">
            <div>
              <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-800 to-sky-700 text-white shadow-md shadow-blue-900/20">
                <ShieldCheck size={22} />
              </div>
              <h2 id="password-reset-title" className="text-xl font-bold tracking-tight text-slate-950">
                Update your password
              </h2>
              <p className="mt-1.5 text-sm leading-5 text-slate-500">
                Verify your identity with your current password.
              </p>
            </div>
            <button
              type="button"
              onClick={closePasswordUpdate}
              disabled={loading}
              aria-label="Close password update dialog"
              className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <X size={20} />
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mau-error-shake mb-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <ShieldAlert size={18} className="mt-0.5 shrink-0 text-red-600" />
              <p className="leading-5">{error}</p>
            </div>
          )}

          <form onSubmit={handlePasswordUpdate} className="space-y-4">
            <div>
              <label htmlFor="reset-username" className="mb-2 block text-sm font-semibold text-slate-700">
                Username
              </label>
              <div className="relative">
                <UserRound size={18} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="reset-username"
                  name="username"
                  type="text"
                  value={resetUsername}
                  onChange={(event) => setResetUsername(event.target.value)}
                  autoComplete="username"
                  placeholder="Enter your username"
                  required
                  autoFocus
                  disabled={loading}
                  aria-invalid={Boolean(error)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3.5 pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-700 focus:bg-white focus:ring-4 focus:ring-blue-700/10 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label htmlFor="current-password" className="mb-2 block text-sm font-semibold text-slate-700">
                Current password
              </label>
              <div className="relative">
                <LockKeyhole size={18} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="current-password"
                  name="current-password"
                  type="password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                  placeholder="Enter your current password"
                  required
                  disabled={loading}
                  aria-invalid={Boolean(error)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3.5 pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-700 focus:bg-white focus:ring-4 focus:ring-blue-700/10 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label htmlFor="new-password" className="mb-2 block text-sm font-semibold text-slate-700">
                New password
              </label>
              <div className="relative">
                <ShieldCheck size={18} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="new-password"
                  name="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  autoComplete="new-password"
                  placeholder="At least 6 characters"
                  minLength={6}
                  required
                  disabled={loading}
                  aria-invalid={Boolean(error)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3.5 pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-700 focus:bg-white focus:ring-4 focus:ring-blue-700/10 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label htmlFor="confirm-password" className="mb-2 block text-sm font-semibold text-slate-700">
                Confirm new password
              </label>
              <div className="relative">
                <LockKeyhole size={18} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="confirm-password"
                  name="confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                  placeholder="Re-enter your new password"
                  minLength={6}
                  required
                  disabled={loading}
                  aria-invalid={Boolean(error)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3.5 pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-700 focus:bg-white focus:ring-4 focus:ring-blue-700/10 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={closePasswordUpdate}
                disabled={loading}
                className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-900 to-sky-800 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-blue-900/15 transition hover:-translate-y-0.5 hover:shadow-xl disabled:cursor-not-allowed disabled:opacity-75 disabled:hover:translate-y-0"
              >
                {loading ? (
                  <>
                    <LoaderCircle size={17} className="animate-spin" />
                    Updating...
                  </>
                ) : (
                  'Update password'
                )}
              </button>
            </div>
          </form>
        </div>
      </dialog>
    </main>
  );
}
