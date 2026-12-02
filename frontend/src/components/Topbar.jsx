import { useEffect, useRef, useState } from 'react';
import { ChevronDown, KeyRound, LogOut, Menu, UserRound, X } from 'lucide-react';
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
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-4 flex justify-between items-center gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={onToggleSidebar}
            className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
            aria-label="Toggle Menu"
          >
            <Menu size={20} />
          </button>
          <h1 className="font-bold text-slate-800 text-sm sm:text-base truncate">
            Mekdela Amba University — Staff Saving &amp; Credit System
          </h1>
        </div>

        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`Open profile menu for ${user.full_name}`}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 cursor-pointer"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-900">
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
              className="absolute right-0 top-full z-40 mt-2 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl shadow-slate-900/10"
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
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <UserRound size={17} className="text-slate-500" />
                Profile / Edit Profile
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={openPasswordDialog}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <KeyRound size={17} className="text-slate-500" />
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
