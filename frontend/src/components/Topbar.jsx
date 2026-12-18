import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Building2,
  CalendarDays,
  ChevronDown,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  Sun,
  UserRound,
  X,
} from 'lucide-react';
import api from '../api/client';
import PasswordInput from './PasswordInput';
import { getProfilePhotoUrl } from '../utils/profilePhoto';
import { useLanguage } from '../i18n/useLanguage';
import LanguageToggle from '../i18n/LanguageToggle';
import { useSystemStatus } from '../contexts/SystemStatusContext';
import { formatCurrency, formatEthiopianDate } from '../utils/ethiopianAccounting';

export default function Topbar({ user, memberProfile, onToggleSidebar, onOpenProfile, onNavigate, onLogout, onNotify }) {
  const { language, setLanguage, t } = useLanguage();
  const { systemStatus } = useSystemStatus();
  const isNonAdminClosed = systemStatus.isSystemClosed && user.role !== 'admin';
  const notificationMemberId = memberProfile?.id;
  const canLoadNotifications =
    ['accountant', 'finance', 'member', 'loan_committee', 'auditor', 'chairperson'].includes(user.role);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(canLoadNotifications);
  const [notificationsError, setNotificationsError] = useState('');
  const [theme, setTheme] = useState(() =>
    sessionStorage.getItem('mau_sacco_theme') === 'dark' ? 'dark' : 'light'
  );
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [passwords, setPasswords] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [passwordError, setPasswordError] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [failedPhotoUrl, setFailedPhotoUrl] = useState('');
  const [todayDate] = useState(() => new Date());
  const todayLabel = formatEthiopianDate(todayDate, language, { style: 'long' });
  const menuRef = useRef(null);
  const notificationsRef = useRef(null);

  useEffect(() => {
    const closeMenuOnOutsideClick = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
      if (notificationsRef.current && !notificationsRef.current.contains(event.target)) {
        setNotificationsOpen(false);
      }
    };
    const closeMenuOnEscape = (event) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setNotificationsOpen(false);
      }
    };

    document.addEventListener('pointerdown', closeMenuOnOutsideClick);
    document.addEventListener('keydown', closeMenuOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeMenuOnOutsideClick);
      document.removeEventListener('keydown', closeMenuOnEscape);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
    sessionStorage.setItem('mau_sacco_theme', theme);
  }, [theme]);

  const loadNotifications = useCallback(async () => {
    try {
      const roleResponse = await api.get('/savings/role-notifications');
      const roleNotifications = (Array.isArray(roleResponse.data) ? roleResponse.data : [])
        .filter((notification) => !notification.read_at)
        .map((notification) => ({
          id: `role-${notification.id}`,
          roleNotificationId: notification.id,
          title: notification.title,
          detail: `${notification.detail}${notification.opened_by_name ? ` · Opened by ${notification.opened_by_name}` : ''}`,
          targetTab: notification.target_tab,
          monthName: notification.month_name,
          budgetYear: notification.budget_year,
          period: notification.period,
        }));

      let operationalNotifications = [];
      if (['accountant', 'chairperson'].includes(user.role)) {
        const [transactionsResponse, payrollResponse, membershipQueueResponse] = await Promise.all([
          api.get('/savings/pending-transactions'),
          api.get('/payroll/pending-approval-batches'),
          user.role === 'chairperson'
            ? api.get('/members/chairperson-queue/count')
            : Promise.resolve({ data: { count: 0 } }),
        ]);
        const memberRequests = Array.isArray(transactionsResponse.data)
          ? transactionsResponse.data.filter(Boolean)
          : [];
        const payrollBatches = Array.isArray(payrollResponse.data)
          ? payrollResponse.data.filter(Boolean)
          : [];
        const pendingMembershipCount = Number(membershipQueueResponse.data?.count) || 0;
        operationalNotifications = [
          ...(pendingMembershipCount > 0 ? [{
            id: 'membership-queue',
            pendingCount: pendingMembershipCount,
            title: `${pendingMembershipCount} membership request${pendingMembershipCount === 1 ? '' : 's'} awaiting review`,
            detail: 'Open Requests & Approvals to review staff applications.',
            targetTab: 'withdrawal_requests',
          }] : []),
          ...memberRequests.map((request) => ({
            id: `transaction-${request.id}`,
            title: `${request.member_name || 'Member'} · ${request.account_type?.replace(/_/g, ' ') || 'Savings'} ${request.tx_type || 'request'}`,
            detail: `${formatCurrency(request.amount, language)}${request.reference_no ? ` · Ref: ${request.reference_no}` : ''}`,
          })),
          ...payrollBatches.map((batch) => ({
            id: `payroll-${batch.batch_id}`,
            title: `Payroll approval · ${batch.payroll_period || 'Payroll batch'}`,
            detail: `${Number(batch.member_count || 0)} members · ${formatCurrency(batch.total_amount, language)}`,
          })),
        ];
      } else if (user.role === 'member' && notificationMemberId) {
        const response = await api.get(`/passbook/${notificationMemberId}`);
        const transactions = Array.isArray(response.data?.transactions)
          ? response.data.transactions
          : [];
        operationalNotifications = transactions
          .filter((transaction) => ['pending', 'rejected'].includes(
            transaction.approval_status ?? transaction.status
          ))
          .map((transaction) => ({
            id: `member-transaction-${transaction.id}`,
            title: `${transaction.account_type?.replace(/_/g, ' ') || 'Savings'} ${transaction.tx_type || 'request'}`,
            detail: `${formatCurrency(transaction.amount, language)} · ${
              transaction.approval_status_label ||
              (transaction.approval_status === 'rejected' || transaction.status === 'rejected'
                ? 'Rejected'
                : 'Pending verification')
            }`,
          }));
      }

      setNotificationsError('');
      setNotifications(user.role === 'chairperson'
        ? [...operationalNotifications, ...roleNotifications]
        : [...roleNotifications, ...operationalNotifications]);
    } catch (error) {
      setNotificationsError(error.response?.data?.error || 'Could not load notifications.');
    } finally {
      setNotificationsLoading(false);
    }
  }, [user.role, notificationMemberId]);

  useEffect(() => {
    if (!canLoadNotifications) return undefined;
    const initialLoadId = window.setTimeout(() => void loadNotifications(), 0);
    const intervalId = window.setInterval(() => void loadNotifications(), 60000);
    return () => {
      window.clearTimeout(initialLoadId);
      window.clearInterval(intervalId);
    };
  }, [canLoadNotifications, loadNotifications]);

  useEffect(() => {
    const refreshMembershipNotifications = () => void loadNotifications();
    window.addEventListener('mau:membership-requests-updated', refreshMembershipNotifications);
    return () => window.removeEventListener(
      'mau:membership-requests-updated',
      refreshMembershipNotifications
    );
  }, [loadNotifications]);

  const openPasswordDialog = () => {
    setMenuOpen(false);
    setNotificationsOpen(false);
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
        confirmPassword: passwords.confirmPassword,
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
  const profilePhotoUrl = getProfilePhotoUrl(user.profile_photo_url, user.profile_photo_version);
  const showProfilePhoto = profilePhotoUrl && failedPhotoUrl !== user.profile_photo_url;
  const canReviewApprovals = ['accountant', 'chairperson'].includes(user.role);
  const notificationCount = notifications.reduce(
    (count, notification) => count + (
      notification.id === 'membership-queue'
        ? Number(notification.pendingCount) || 0
        : 1
    ),
    0
  );

  return (
    <>
      <header className="sticky top-0 z-50 border-b border-slate-200 bg-white shadow-sm">
        <div className="bg-sky-600 px-4 py-1.5 text-white sm:px-6">
          <div className="mx-auto flex max-w-screen-2xl items-center justify-between gap-3 text-[11px] sm:text-xs">
            <p className="inline-flex min-w-0 items-center gap-1.5">
              <Building2 size={13} className="shrink-0" />
              <span className="truncate">
                {systemStatus.isSystemClosed
                  ? `${systemStatus.title} · ${systemStatus.reason}`
                  : t('Mekdela Amba University — Staff Saving & Credit Cooperative')}
              </span>
            </p>
            <p className="inline-flex shrink-0 items-center gap-1.5">
              <CalendarDays size={13} />
              <span>
                {systemStatus.isSystemClosed ? t('System Closed') : t('Staff Portal')} · {todayLabel}
              </span>
            </p>
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-screen-2xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {!isNonAdminClosed && <button
              onClick={onToggleSidebar}
              className="rounded-lg p-2 text-slate-600 hover:bg-sky-50 hover:text-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 cursor-pointer lg:hidden"
              aria-label={t('Toggle Menu')}
            >
              <Menu size={20} />
            </button>}
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-100">
              <Building2 size={21} />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-wide text-sky-600 sm:text-lg">
                {systemStatus.isSystemClosed ? systemStatus.title : 'MAU SACCO'}
              </h1>
              <p className="truncate text-[11px] font-medium text-slate-500 sm:text-xs">
                {systemStatus.isSystemClosed ? systemStatus.subtitle : t('Growing Together')}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <LanguageToggle />
            {!isNonAdminClosed && <div className="relative" ref={notificationsRef}>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setNotificationsOpen((open) => !open);
                }}
                aria-haspopup="dialog"
                aria-expanded={notificationsOpen}
                aria-label={`${t('Notifications')}${notificationCount ? `, ${notificationCount} ${t('items')}` : ''}`}
                className="relative rounded-lg p-2 text-slate-600 hover:bg-sky-50 hover:text-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 cursor-pointer"
              >
                <Bell size={20} />
                {notificationCount > 0 && (
                  <span className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-4 text-white">
                    {notificationCount > 99 ? '99+' : notificationCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div
                  role="dialog"
                  aria-label={t('Notifications')}
                  className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10"
                >
                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">{t('Notifications')}</h2>
                      <p className="text-xs text-slate-500">
                        {notificationCount
                          ? `${notificationCount} ${notificationCount === 1 ? t('item') : t('items')}`
                          : t('No pending items')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setNotificationsLoading(true);
                        setNotificationsError('');
                        void loadNotifications();
                      }}
                      disabled={notificationsLoading}
                      className="rounded-md px-2 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-50"
                    >
                      {notificationsLoading ? t('Refreshing…') : t('Refresh')}
                    </button>
                  </div>
                  {notificationsError ? (
                    <p role="alert" className="px-4 py-4 text-sm text-red-700">{notificationsError}</p>
                  ) : notificationsLoading && notificationCount === 0 ? (
                    <p role="status" className="px-4 py-4 text-sm text-slate-500">{t('Loading notifications…')}</p>
                  ) : notificationCount === 0 ? (
                    <p className="px-4 py-4 text-sm text-slate-500">{t('You’re all caught up.')}</p>
                  ) : (
                    <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                      {notifications.slice(0, 10).map((notification) => (
                        <li key={notification.id}>
                          <button
                            type="button"
                            onClick={async () => {
                              if (notification.roleNotificationId) {
                                sessionStorage.setItem('mau_sacco_authorized_month', notification.period || '');
                                sessionStorage.setItem('mau_sacco_authorized_budget_year', String(notification.budgetYear || ''));
                                try {
                                  await api.patch(`/savings/role-notifications/${notification.roleNotificationId}/read`);
                                } catch {
                                  // Keep navigation working even if read-state update fails.
                                }
                                setNotificationsOpen(false);
                                onNavigate(notification.targetTab || 'dashboard');
                              } else if (notification.targetTab) {
                                setNotificationsOpen(false);
                                onNavigate(notification.targetTab);
                              }
                            }}
                            className="w-full px-4 py-3 text-left hover:bg-sky-50"
                          >
                            <p className="text-sm font-semibold capitalize text-slate-800">{notification.title}</p>
                            <p className="mt-1 break-words text-xs text-slate-500">{notification.detail}</p>
                            {notification.roleNotificationId && (
                              <p className="mt-1 text-xs font-semibold text-sky-700">Open authorized {notification.period} workflow</p>
                            )}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {notificationCount > 0 && (canReviewApprovals || user.role === 'member') && (
                    <button
                      type="button"
                      onClick={() => {
                        setNotificationsOpen(false);
                        onNavigate(user.role === 'accountant'
                          ? 'accountant_bank_slips'
                          : canReviewApprovals ? 'dashboard' : 'passbook');
                      }}
                      className="w-full border-t border-slate-100 px-4 py-3 text-left text-sm font-semibold text-sky-700 hover:bg-sky-50"
                    >
                      {user.role === 'accountant'
                        ? t('Open bank and payroll verification')
                        : canReviewApprovals ? t('Open approval dashboard') : t('Open passbook')}
                    </button>
                  )}
                </div>
              )}
            </div>}

            <button
              type="button"
              onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? t('Switch to light mode') : t('Switch to dark mode')}
              title={theme === 'dark' ? t('Switch to light mode') : t('Switch to dark mode')}
              className="rounded-lg p-2 text-slate-600 hover:bg-sky-50 hover:text-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 cursor-pointer"
            >
              {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
            </button>

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen(false);
                  setMenuOpen((open) => !open);
                }}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label={t('Open profile menu for {{name}}', { name: user.full_name })}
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
                  aria-label={t('Profile menu')}
                  className="absolute right-0 top-full z-40 mt-2 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white py-1.5 shadow-xl shadow-slate-900/10"
                >
                  <div className="border-b border-slate-100 px-4 py-3">
                    <p className="truncate text-sm font-semibold text-slate-800">{user.full_name}</p>
                    <p className="truncate text-xs text-slate-500">{user.username}</p>
                  </div>
                  <label className="block border-b border-slate-100 px-4 py-3 text-xs font-semibold text-slate-600">
                    {t('Language')}
                    <select
                      aria-label={t('Language')}
                      value={language}
                      onChange={(event) => setLanguage(event.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-medium text-slate-800"
                    >
                      <option value="am">አማርኛ (Amharic)</option>
                      <option value="en">English</option>
                    </select>
                  </label>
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
                    {t('Profile / Edit Profile')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={openPasswordDialog}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-sky-50 hover:text-sky-900 cursor-pointer"
                  >
                    <KeyRound size={17} className="text-sky-700" />
                    {t('Change Password')}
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
                    {t('Logout')}
                  </button>
                </div>
              )}
            </div>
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
                <h2 id="change-password-title" className="text-lg font-bold text-slate-900">{t('Change Password')}</h2>
                <p className="mt-1 text-sm text-slate-500">{t('Enter your current password and choose a new one.')}</p>
              </div>
              <button
                type="button"
                aria-label={t('Close change password dialog')}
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
                {t('Current Password')}
                <PasswordInput
                  autoComplete="current-password"
                  required
                  value={passwords.currentPassword}
                  onChange={(event) => setPasswords((current) => ({ ...current, currentPassword: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 pr-11 text-sm"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                {t('New Password')}
                <PasswordInput
                  autoComplete="new-password"
                  minLength={6}
                  required
                  value={passwords.newPassword}
                  onChange={(event) => setPasswords((current) => ({ ...current, newPassword: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 pr-11 text-sm"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                {t('Confirm New Password')}
                <PasswordInput
                  autoComplete="new-password"
                  minLength={6}
                  required
                  value={passwords.confirmPassword}
                  onChange={(event) => setPasswords((current) => ({ ...current, confirmPassword: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 pr-11 text-sm"
                />
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={passwordLoading}
                  onClick={() => setPasswordDialogOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={passwordLoading}
                  className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  {passwordLoading ? t('Updating…') : t('Update Password')}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
