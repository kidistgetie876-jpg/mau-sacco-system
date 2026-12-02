import { useEffect, useRef, useState } from 'react';
import { Building2, CalendarDays, ChevronDown, KeyRound, LogOut, Menu, UserRound, X } from 'lucide-react';
import api from '../api/client';
import { getProfilePhotoUrl } from '../utils/profilePhoto';

export default function Topbar({ user, onToggleSidebar, onOpenProfile, onLogout, onNotify }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [passwords, setPasswords] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [passwordError, setPasswordError] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [failedPhotoUrl, setFailedPhotoUrl] = useState('');
  const [todayLabel] = useState(() =>
    new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date())
  );
  const menuRef = useRef(null);

  useEffect(() => {
    const closeMenuOnOutsideClick = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const closeMenuOnEscape = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };

    document.addEventListener('pointerdown', closeMenuOnOutsideClick);
    document.addEventListener('keydown', closeMenuOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeMenuOnOutsideClick);
      document.removeEventListener('keydown', closeMenuOnEscape);
    };
  }, []);

  const openPasswordDialog = () => {
    setMenuOpen(false);
    setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
    setPasswordError('');
    setPasswordDialogOpen(true);
  };

  const handlePasswordChange = async (event) => {
    event.preventDefault();
    setPasswordError('');

    if (passwords.newPassword.length < 6) {
      setPasswordError('Your new password must be at least 6 characters long.');
      return;
    }
    if (passwords.newPassword !== passwords.confirmPassword) {
      setPasswordError('The new passwords do not match.');
      return;
    }

    setPasswordLoading(true);
    try {
      await api.post('/auth/change-password', {
        currentPassword: passwords.currentPassword,
        newPassword: passwords.newPassword,
      });
      setPasswordDialogOpen(false);
      onNotify('success', 'Password updated successfully.');
    } catch (error) {
      setPasswordError(error.response?.data?.error || 'Failed to update your password.');
    } finally {
      setPasswordLoading(false);
    }
  };

  const roleLabel = user.role.replace(/_/g, ' ');
  const profilePhotoUrl = getProfilePhotoUrl(user.profile_photo_url);
  const showProfilePhoto = profilePhotoUrl && failedPhotoUrl !== user.profile_photo_url;

  return (
    <>
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white shadow-sm">
        <div className="bg-sky-600 px-4 py-1.5 text-white sm:px-6">
          <div className="mx-auto flex max-w-screen-2xl items-center justify-between gap-3 text-[11px] sm:text-xs">
            <p className="inline-flex min-w-0 items-center gap-1.5">
              <Building2 size={13} className="shrink-0" />
              <span className="truncate">Mekdela Amba University — Staff Saving &amp; Credit Cooperative</span>
            </p>
            <p className="inline-flex shrink-0 items-center gap-1.5">
              <CalendarDays size={13} />
              <span>Staff Portal · {todayLabel}</span>
            </p>
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-screen-2xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={onToggleSidebar}
              className="rounded-lg p-2 text-slate-600 hover:bg-sky-50 hover:text-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 cursor-pointer lg:hidden"
              aria-label="Toggle Menu"
            >
              <Menu size={20} />
            </button>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-100">
              <Building2 size={21} />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-wide text-sky-600 sm:text-lg">MAU SACCO</h1>
              <p className="truncate text-[11px] font-medium text-slate-500 sm:text-xs">Growing Together</p>
            </div>
          </div>

          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`Open profile menu for ${user.full_name}`}
              className="flex items-center gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 cursor-pointer"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-100 text-sm font-bold text-sky-800 ring-2 ring-white shadow-sm">
                {showProfilePhoto ? (
                  <img
                    src={profilePhotoUrl}
                    alt=""
                    className="h-full w-full rounded-full object-cover"
                    onError={() => setFailedPhotoUrl(user.profile_photo_url)}
                  />
                ) : (
                  user.full_name?.charAt(0)?.toUpperCase() || <UserRound size={18} />
                )}
              </span>
              <span className="hidden sm:block">
                <span className="block max-w-40 truncate text-sm font-semibold text-slate-800">{user.full_name}</span>
                <span className="block text-xs capitalize text-slate-500">{roleLabel}</span>
              </span>
              <ChevronDown size={16} className={`text-slate-500 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Profile menu"
                className="absolute right-0 top-full z-40 mt-2 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white py-1.5 shadow-xl shadow-slate-900/10"
              >
                <div className="border-b border-slate-100 px-4 py-3">
                  <p className="truncate text-sm font-semibold text-slate-800">{user.full_name}</p>
                  <p className="truncate text-xs text-slate-500">{user.username}</p>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenProfile();
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-sky-50 hover:text-sky-900 cursor-pointer"
                >
                  <UserRound size={17} className="text-sky-700" />
                  Profile / Edit Profile
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={openPasswordDialog}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-sky-50 hover:text-sky-900 cursor-pointer"
                >
                  <KeyRound size={17} className="text-sky-700" />
                  Change Password
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onLogout();
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-red-700 hover:bg-red-50 cursor-pointer"
                >
                  <LogOut size={17} />
                  Logout
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {passwordDialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !passwordLoading) setPasswordDialogOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="change-password-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 id="change-password-title" className="text-lg font-bold text-slate-900">Change Password</h2>
                <p className="mt-1 text-sm text-slate-500">Enter your current password and choose a new one.</p>
              </div>
              <button
                type="button"
                aria-label="Close change password dialog"
                disabled={passwordLoading}
                onClick={() => setPasswordDialogOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            {passwordError && (
              <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {passwordError}
              </p>
            )}

            <form onSubmit={handlePasswordChange} className="space-y-4">
              <label className="block text-sm font-medium text-slate-700">
                Current password
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={passwords.currentPassword}
                  onChange={(event) => setPasswords((current) => ({ ...current, currentPassword: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                New password
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={6}
                  required
                  value={passwords.newPassword}
                  onChange={(event) => setPasswords((current) => ({ ...current, newPassword: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Confirm new password
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={6}
                  required
                  value={passwords.confirmPassword}
                  onChange={(event) => setPasswords((current) => ({ ...current, confirmPassword: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={passwordLoading}
                  onClick={() => setPasswordDialogOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={passwordLoading}
                  className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  {passwordLoading ? 'Updating…' : 'Update Password'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
