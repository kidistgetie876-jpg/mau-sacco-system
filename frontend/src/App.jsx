import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import api from './api/client';
import Sidebar from './components/Sidebar';
import Topbar from './components/Topbar';
import LoginPage from './pages/LoginPage';
import LandingPage from './pages/LandingPage';
import DashboardPage from './pages/DashboardPage';
import MembersPage from './pages/MembersPage';
import PassbookPage from './pages/PassbookPage';
import SavingsManagementPage from './pages/SavingsManagementPage';
import LoansPage from './pages/LoansPage';
import PayrollPage from './pages/PayrollPage';
import LedgerAuditPage from './pages/LedgerAuditPage';
import ReportsPage from './pages/ReportsPage';
import UsersPage from './pages/UsersPage';
import SettingsPage from './pages/SettingsPage';
import BackupPage from './pages/BackupPage';
import ActivityLogsPage from './pages/ActivityLogsPage';
import SavingMonthlyManagementPage from './pages/SavingMonthlyManagementPage';
import ChairpersonApprovalPage from './pages/ChairpersonApprovalPage';
import ProfilePage from './pages/ProfilePage';
import { useLanguage } from './i18n/useLanguage';

const TAB_ROUTES = {
  dashboard: '/dashboard',
  profile: '/profile',
  saving_monthly_management: '/saving-monthly-management',
  withdrawal_requests: '/withdrawal-requests',
  users: '/users',
  settings: '/settings',
  backup: '/backup',
  admin_logs: '/admin-logs',
  members: '/members',
  savings: '/savings',
  passbook: '/passbook',
  loans: '/loans',
  payroll: '/payroll',
  ledger: '/ledger',
  reports: '/reports',
};
const ROUTE_TABS = Object.fromEntries(
  Object.entries(TAB_ROUTES).map(([tab, route]) => [route, tab])
);
const TAB_ROLES = {
  saving_monthly_management: ['admin', 'accountant'],
  withdrawal_requests: ['chairperson', 'accountant'],
  users: ['admin'],
  settings: ['admin'],
  backup: ['admin'],
  admin_logs: ['admin'],
  members: ['chairperson', 'accountant', 'loan_committee', 'auditor'],
  savings: ['member', 'chairperson', 'accountant', 'loan_committee', 'auditor'],
  passbook: ['member', 'chairperson', 'accountant', 'loan_committee', 'auditor'],
  loans: ['member', 'chairperson', 'accountant', 'loan_committee', 'auditor'],
  payroll: ['accountant', 'chairperson', 'auditor'],
  ledger: ['accountant', 'chairperson', 'auditor'],
  reports: ['chairperson', 'accountant', 'auditor'],
};

export default function App() {
  const { t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState(() => {
    if (!localStorage.getItem('mau_token')?.startsWith('mau-offline-demo-')) return null;
    const saved = localStorage.getItem('mau_user');
    if (!saved) return null;
    try {
      return JSON.parse(saved);
    } catch {
      return null;
    }
  });
  const [memberProfile, setMemberProfile] = useState(null);
  const activeTab = ROUTE_TABS[location.pathname] || 'dashboard';
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [usersList, setUsersList] = useState([]);
  const [adminStats, setAdminStats] = useState(null);
  const [financialDashboard, setFinancialDashboard] = useState(null);
  const [membersList, setMembersList] = useState([]);
  const [loansList, setLoansList] = useState([]);
  const [reportSummary, setReportSummary] = useState(null);
  const [settings, setSettings] = useState([]);
  const [appDataLoading, setAppDataLoading] = useState(false);
  const [appDataError, setAppDataError] = useState('');
  const [notice, setNotice] = useState({ type: '', text: '' });
  const isLoginRoute = location.pathname === '/login';

  const notify = useCallback((type, text) => {
    setNotice({ type, text });
    setTimeout(() => setNotice({ type: '', text: '' }), 6000);
  }, []);

  const handleLogout = useCallback(() => {
    localStorage.removeItem('mau_token');
    localStorage.removeItem('mau_user');
    setUser(null);
    setMemberProfile(null);
    setUsersList([]);
    setAdminStats(null);
    setFinancialDashboard(null);
    setMembersList([]);
    setLoansList([]);
    setReportSummary(null);
    setSettings([]);
    setAppDataError('');
    navigate('/login', { replace: true });
  }, [navigate]);

  const handleProfilePhotoSaved = (profilePhotoUrl) => {
    const updatedUser = { ...user, profile_photo_url: profilePhotoUrl };
    localStorage.setItem('mau_user', JSON.stringify(updatedUser));
    setUser(updatedUser);
  };

  const loadData = useCallback(async (currentUser) => {
    if (!currentUser) return;
    setAppDataLoading(true);
    setAppDataError('');
    try {
      const meRes = await api.get('/auth/me');
      setMemberProfile(meRes.data.memberProfile);
      if ((currentUser.profile_photo_url || null) !== (meRes.data.user.profile_photo_url || null)) {
        const updatedUser = { ...currentUser, ...meRes.data.user };
        localStorage.setItem('mau_user', JSON.stringify(updatedUser));
        setUser(updatedUser);
      }

      const settingsRes = await api.get('/settings');
      setSettings(settingsRes.data);

      if (currentUser.role === 'admin') {
        const [uRes, statsRes] = await Promise.all([api.get('/users'), api.get('/admin/stats')]);
        setUsersList(uRes.data);
        setAdminStats(statsRes.data);
        setFinancialDashboard(null);
        setMembersList([]);
        setLoansList([]);
        setReportSummary(null);
        setAppDataError('');
        return;
      }

      const loansRes = await api.get('/loans');
      setLoansList(loansRes.data);

      if (currentUser.role === 'accountant') {
        const financeRes = await api.get('/accountant/dashboard');
        setFinancialDashboard(financeRes.data);
      } else {
        setFinancialDashboard(null);
      }

      if (['chairperson', 'accountant', 'loan_committee', 'auditor'].includes(currentUser.role)) {
        const mRes = await api.get('/members');
        setMembersList(mRes.data);
      } else {
        setMembersList([]);
      }

      if (['chairperson', 'accountant', 'auditor'].includes(currentUser.role)) {
        const repRes = await api.get('/reports/summary');
        setReportSummary(repRes.data);
      } else {
        setReportSummary(null);
      }
      setAppDataError('');
    } catch (err) {
      if (err.response?.status === 401 || err.response?.status === 403) {
        handleLogout();
      } else {
        const message = err.response?.data?.error || 'Unable to refresh application data.';
        setAppDataError(message);
      }
    } finally {
      setAppDataLoading(false);
    }
  }, [handleLogout]);

  const setActiveTab = useCallback((tab) => {
    const targetRoute = TAB_ROUTES[tab] || TAB_ROUTES.dashboard;
    if (location.pathname === targetRoute && user) {
      void loadData(user);
    } else {
      navigate(targetRoute);
    }
    setSidebarOpen(false);
  }, [location.pathname, loadData, navigate, user]);

  useEffect(() => {
    if (user) void loadData(user);
  }, [user, activeTab, loadData]);

  useEffect(() => {
    if (!user || activeTab !== 'dashboard') return undefined;
    const intervalId = window.setInterval(() => {
      void loadData(user);
    }, 60000);
    return () => window.clearInterval(intervalId);
  }, [user, activeTab, loadData]);

  useEffect(() => {
    if (!user) {
      if (location.pathname !== '/' && location.pathname !== '/login') {
        navigate('/', { replace: true });
      }
      return;
    }

    const requestedTab = ROUTE_TABS[location.pathname];
    const allowedRoles = TAB_ROLES[requestedTab];
    if (
      !requestedTab ||
      location.pathname === '/login' ||
      (allowedRoles && !allowedRoles.includes(user.role))
    ) {
      navigate(TAB_ROUTES.dashboard, { replace: true });
    }
  }, [user, location.pathname, navigate]);

  useEffect(() => {
    if (!user || activeTab !== 'members') return undefined;

    let isCurrent = true;
    api.get('/settings')
      .then((res) => {
        if (isCurrent) setSettings(res.data);
      })
      .catch((err) => {
        if (isCurrent) {
          setNotice({
            type: 'error',
            text: err.response?.data?.error || 'Failed to refresh system settings.',
          });
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [activeTab, user]);

  if (!user) {
    if (!isLoginRoute) return <LandingPage />;

    return (
      <LoginPage
        onLogin={(data) => {
          setUser(data.user);
          setMemberProfile(data.memberProfile);
          setActiveTab('dashboard');
        }}
      />
    );
  }

  const isAdmin = user.role === 'admin';
  const canSeeMembers = ['chairperson', 'accountant', 'loan_committee', 'auditor'].includes(user.role);
  const canSeePayroll = ['accountant', 'chairperson', 'auditor'].includes(user.role);
  const canSeeLedger = ['accountant', 'chairperson', 'auditor'].includes(user.role);
  const canSeeReports = ['chairperson', 'accountant', 'auditor'].includes(user.role);
  const canManageMonthlyWindows = ['admin', 'accountant'].includes(user.role);

  return (
    <div className="app-shell min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        user={user}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 lg:ml-64">
        <Topbar
          user={user}
          memberProfile={memberProfile}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          onOpenProfile={() => setActiveTab('profile')}
          onNavigate={setActiveTab}
          onLogout={handleLogout}
          onNotify={notify}
        />

        <main className="app-content mx-auto p-4 sm:p-6 max-w-screen-2xl w-full space-y-6">
          <p className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm text-sky-800">
            {t('Offline demo mode — changes are saved in this browser only and are not sent to a bank or production database.')}
          </p>
          {appDataLoading && (
            <p role="status" className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm text-sky-800">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-sky-700 border-r-transparent" />
              {t('Refreshing application data…')}
            </p>
          )}
          {appDataError && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              <span>{appDataError}</span>
              <button
                type="button"
                onClick={() => void loadData(user)}
                className="rounded-md border border-red-300 px-3 py-1 font-semibold hover:bg-red-100"
              >
                {t('Retry')}
              </button>
            </div>
          )}
          {notice.text && (
            <div
              className={`p-3.5 rounded-lg border text-sm ${
                notice.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-sky-50 border-sky-200 text-sky-800'
              }`}
            >
              {notice.text}
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardPage
              user={user}
              memberProfile={memberProfile}
              membersList={membersList}
              loansList={loansList}
              adminStats={adminStats}
              financialDashboard={financialDashboard}
              reportSummary={reportSummary}
              settings={settings}
              onNavigate={setActiveTab}
              onRefresh={() => loadData(user)}
              onNotify={notify}
            />
          )}

          {activeTab === 'profile' && (
            <ProfilePage
              user={user}
              memberProfile={memberProfile}
              onProfilePhotoSaved={handleProfilePhotoSaved}
              onNotify={notify}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'saving_monthly_management' && canManageMonthlyWindows && (
            <SavingMonthlyManagementPage onNotify={notify} />
          )}

          {activeTab === 'withdrawal_requests' && ['chairperson', 'accountant'].includes(user.role) && (
            <ChairpersonApprovalPage user={user} onNotify={notify} />
          )}

          {activeTab === 'users' && isAdmin && (
            <UsersPage user={user} usersList={usersList} onRefresh={() => loadData(user)} onNotify={notify} />
          )}

          {activeTab === 'settings' && isAdmin && (
            <SettingsPage settings={settings} setSettings={setSettings} onNotify={notify} />
          )}

          {activeTab === 'backup' && isAdmin && <BackupPage onNotify={notify} />}

          {activeTab === 'admin_logs' && isAdmin && <ActivityLogsPage onNotify={notify} />}

          {activeTab === 'members' && canSeeMembers && (
            <MembersPage
              user={user}
              membersList={membersList}
              settings={settings}
              onRefresh={() => loadData(user)}
              onNotify={notify}
            />
          )}

          {activeTab === 'savings' && !isAdmin && (
            <SavingsManagementPage
              user={user}
              memberProfile={memberProfile}
              membersList={membersList}
              settings={settings}
              onRefresh={() => loadData(user)}
              onNotify={notify}
            />
          )}

          {activeTab === 'passbook' && !isAdmin && (
            <PassbookPage
              user={user}
              memberProfile={memberProfile}
              membersList={membersList}
              onNotify={notify}
            />
          )}

          {activeTab === 'loans' && !isAdmin && (
            <LoansPage
              user={user}
              memberProfile={memberProfile}
              membersList={membersList}
              settings={settings}
              onRefresh={() => loadData(user)}
              onNotify={notify}
            />
          )}

          {activeTab === 'payroll' && canSeePayroll && (
            <PayrollPage user={user} onRefresh={() => loadData(user)} onNotify={notify} />
          )}

          {activeTab === 'ledger' && canSeeLedger && (
            <LedgerAuditPage user={user} onRefresh={() => loadData(user)} onNotify={notify} />
          )}

          {activeTab === 'reports' && canSeeReports && (
            <ReportsPage reportSummary={reportSummary} loansList={loansList} />
          )}
        </main>
      </div>
    </div>
  );
}