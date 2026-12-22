import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import api from './api/client';
import Sidebar from './components/Sidebar';
import Topbar from './components/Topbar';
import SystemShutdownCard from './components/SystemShutdownCard';
import LoginPage from './pages/LoginPage';
import LandingPage from './pages/LandingPage';
import DashboardPage from './pages/DashboardPage';
import OpeningCapitalPage from './pages/finance/OpeningCapitalPage';
import FinanceMemberSalariesPage from './pages/finance/FinanceMemberSalariesPage';
import MembersPage from './pages/members/MembersPage';
import PassbookPage from './pages/savings/PassbookPage';
import BankSlipsPage from './pages/savings/BankSlipsPage';
import SavingsManagementPage from './pages/savings/SavingsManagementPage';
import LoansPage from './pages/loans/LoansPage';
import LoanRepaymentsPage from './pages/loans/LoanRepaymentsPage';
import PayrollPage from './pages/reports/PayrollPage';
import LedgerAuditPage from './pages/reports/LedgerAuditPage';
import SaccoLedgerPage from './pages/reports/SaccoLedgerPage';
import AccountantBankSlipsPage from './pages/reports/AccountantBankSlipsPage';
import AccountantVouchersPage from './pages/reports/AccountantVouchersPage';
import UsersPage from './pages/settings/UsersPage';
import SettingsPage from './pages/settings/SettingsPage';
import SystemAccessPage from './pages/settings/SystemAccessPage';
import BackupPage from './pages/settings/BackupPage';
import ActivityLogsPage from './pages/settings/ActivityLogsPage';
import SiteContentPage from './pages/settings/SiteContentPage';
import ContactMessagesPage from './pages/settings/ContactMessagesPage';
import SavingMonthlyManagementPage from './pages/savings/SavingMonthlyManagementPage';
import ChairpersonApprovalPage from './pages/reports/ChairpersonApprovalPage';
import WithdrawalRequestsPage from './pages/requests/WithdrawalRequestsPage';
import SavingAmountChangeRequestPage from './pages/requests/SavingAmountChangeRequestPage';
import ChairpersonSavingAmountApprovalsPage from './pages/requests/ChairpersonSavingAmountApprovalsPage';
import ProfilePage from './pages/settings/ProfilePage';
import StoreSlipPage from './pages/savings/StoreSlipPage';
import ShareCommitmentsPage from './pages/savings/ShareCommitmentsPage';
import { useLanguage } from './i18n/useLanguage';
import { SystemStatusContext } from './contexts/SystemStatusContext';
import sidebarRegistry from './navigation/sidebarRegistry.json';

const TAB_ROUTES = {
  ...Object.fromEntries(sidebarRegistry.items.map(({ key, route }) => [key, route])),
  profile: '/profile',
  reports: '/reports',
};
const ROUTE_TABS = Object.fromEntries(
  Object.entries(TAB_ROUTES).map(([tab, route]) => [route, tab])
);
const TAB_ROLES = Object.fromEntries(
  sidebarRegistry.items.map(({ key, roles }) => [key, roles])
);
const MEMBER_DIRECTORY_TABS = [
  'members',
  'accountant_member_records',
  'finance_member_records',
  'loan_eligible_members',
];
const SAVINGS_TABS = ['savings', 'accountant_savings'];
const SHARE_COMMITMENT_TABS = [
  'share_commitments',
  'chairperson_share_commitments',
  'finance_share_commitments',
];
const LOAN_WORKFLOW_TABS = [
  'loans',
  'accountant_loans',
  'finance_loans',
  'chairperson_loans',
  'loan_committee_loans',
];
const PAYROLL_TABS = [
  'payroll',
  'accountant_payroll',
  'chairperson_payroll',
  'auditor_payroll',
];
const LEDGER_TABS = ['ledger', 'accountant_ledger', 'chairperson_ledger'];
const REPORT_TAB_BY_ROLE = {
  accountant: 'accountant_ledger',
  chairperson: 'chairperson_ledger',
  auditor: 'ledger',
  finance: 'dashboard',
};

export default function App() {
  const { t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(
    () => Boolean(localStorage.getItem('mau_token'))
  );
  const [sessionError, setSessionError] = useState('');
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
  const [systemStatus, setSystemStatus] = useState({
    closed: false,
    isSystemClosed: false,
    systemClosed: false,
    reason: '',
    title: '',
    subtitle: '',
    closedAt: null,
    closedBy: null,
  });
  const [systemStatusError, setSystemStatusError] = useState('');
  const [accessControls, setAccessControls] = useState({ modules: {}, sidebarVisibility: {} });
  const [accessControlsError, setAccessControlsError] = useState('');
  const isLoginRoute = location.pathname === '/login';

  const refreshSystemStatus = useCallback(async () => {
    try {
      const response = await api.get('/system/status');
      setSystemStatus(response.data);
      setSystemStatusError('');
      return true;
    } catch (error) {
      setSystemStatusError(
        error.response?.data?.error || 'Unable to verify the current system status.'
      );
      return false;
    }
  }, []);

  const refreshAccessControls = useCallback(async () => {
    try {
      const response = await api.get('/system/access-controls');
      setAccessControls(response.data);
      setAccessControlsError('');
      return true;
    } catch (error) {
      setAccessControlsError(t(
        error.response?.data?.error || 'Unable to load current portal access controls.'
      ));
      return false;
    }
  }, [t]);

  useEffect(() => {
    void refreshSystemStatus();
    void refreshAccessControls();
    const intervalId = window.setInterval(() => {
      void refreshSystemStatus();
      void refreshAccessControls();
    }, 15000);
    return () => window.clearInterval(intervalId);
  }, [refreshAccessControls, refreshSystemStatus]);

  const notify = useCallback((type, text) => {
    setNotice({ type, text });
    setTimeout(() => setNotice({ type: '', text: '' }), 6000);
  }, []);

  const handleLogout = useCallback(() => {
    localStorage.removeItem('mau_token');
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
    setSessionError('');
    navigate('/login', { replace: true });
  }, [navigate]);

  useEffect(() => {
    const handleUnauthorized = () => handleLogout();
    window.addEventListener('mau:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('mau:unauthorized', handleUnauthorized);
  }, [handleLogout]);

  const handleProfilePhotoSaved = (updatedUser) => {
    setUser((currentUser) => currentUser
      ? { ...currentUser, ...updatedUser, profile_photo_version: Date.now() }
      : currentUser);
  };

  const handleRecoveryEmailSaved = (email) => {
    setUser((currentUser) => currentUser ? { ...currentUser, email } : currentUser);
  };

  const handleUsernameSaved = (username) => {
    setUser((currentUser) => currentUser ? { ...currentUser, username } : currentUser);
  };

  const handleFullNameSaved = (fullName) => {
    setUser((currentUser) => currentUser ? { ...currentUser, full_name: fullName } : currentUser);
  };

  useEffect(() => {
    if (!localStorage.getItem('mau_token')) return undefined;
    let active = true;
    api.get('/auth/me')
      .then((response) => {
        if (active) {
          setUser(response.data.user);
          setMemberProfile(response.data.memberProfile);
        }
      })
      .catch((error) => {
        if (!active) return;
        if (![401, 403].includes(error.response?.status)) {
          setSessionError(
            error.response?.data?.error ||
              'Unable to verify your saved session with the MAU SACCO backend.'
          );
        }
      })
      .finally(() => {
        if (active) setSessionLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadData = useCallback(async (currentUser) => {
    if (!currentUser) return;
    setAppDataLoading(true);
    setAppDataError('');
    try {
      const meRes = await api.get('/auth/me');
      setMemberProfile(meRes.data.memberProfile);
      if (currentUser.role !== meRes.data.user.role) {
        setUser((authenticatedUser) => (
          authenticatedUser?.id === currentUser.id
            ? { ...authenticatedUser, role: meRes.data.user.role }
            : authenticatedUser
        ));
      }
      if ((currentUser.profile_photo_url || null) !== (meRes.data.user.profile_photo_url || null)) {
        const updatedUser = { ...currentUser, ...meRes.data.user };
        setUser(updatedUser);
      }

      if (currentUser.role === 'admin') {
        const settingsRes = await api.get('/settings');
        setSettings(settingsRes.data);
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

      if (currentUser.role === 'finance') {
        const [settingsRes, membersRes] = await Promise.all([
          api.get('/settings'),
          api.get('/members'),
        ]);
        setSettings(settingsRes.data);
        setFinancialDashboard(null);
        setMembersList(Array.isArray(membersRes.data) ? membersRes.data : []);
        setLoansList([]);
        setReportSummary(null);
        setUsersList([]);
        setAdminStats(null);
        setAppDataError('');
        return;
      }

      const settingsRes = await api.get('/settings');
      setSettings(settingsRes.data);

      const loansRes = await api.get('/loans');
      setLoansList(loansRes.data);

      if (currentUser.role === 'accountant') {
        const financeRes = await api.get('/accountant/dashboard');
        setFinancialDashboard(financeRes.data);
      } else {
        setFinancialDashboard(null);
      }

      if (['chairperson', 'accountant', 'finance', 'loan_committee', 'auditor'].includes(currentUser.role)) {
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
      if (err.response?.status !== 401 && err.response?.status !== 403) {
        const message = err.response?.data?.error || 'Unable to refresh application data.';
        setAppDataError(message);
      }
    } finally {
      setAppDataLoading(false);
    }
  }, []);

  const setActiveTab = useCallback((tab) => {
    if (systemStatus.isSystemClosed && user && user.role !== 'admin') return;
    const adminLockdownAccess = user?.role === 'admin' && tab === 'system_lockdown';
    if (
      user &&
      ((user.role !== 'admin' && accessControls.modules?.[tab] === false) ||
        (accessControls.sidebarVisibility?.[user.role]?.[tab] === false && !adminLockdownAccess))
    ) {
      notify('error', t('This portal section is currently unavailable for your role.'));
      return;
    }
    const targetRoute = TAB_ROUTES[tab] || TAB_ROUTES.dashboard;
    if (location.pathname === targetRoute && user) {
      void loadData(user);
    } else {
      navigate(targetRoute);
    }
    setSidebarOpen(false);
  }, [accessControls, location.pathname, loadData, navigate, notify, systemStatus.isSystemClosed, t, user]);

  useEffect(() => {
    if (user && (!systemStatus.isSystemClosed || user.role === 'admin')) void loadData(user);
  }, [user, activeTab, loadData, systemStatus.isSystemClosed]);

  useEffect(() => {
    if (!user || activeTab !== 'dashboard') return undefined;
    const intervalId = window.setInterval(() => {
      void loadData(user);
    }, 60000);
    return () => window.clearInterval(intervalId);
  }, [user, activeTab, loadData]);

  useEffect(() => {
    if (user?.role !== 'member' || !['dashboard', 'savings', 'loans'].includes(activeTab)) return undefined;
    let active = true;
    let requestInFlight = false;
    const refreshMemberProfile = async () => {
      if (requestInFlight) return;
      requestInFlight = true;
      try {
        const response = await api.get('/auth/me');
        if (active) setMemberProfile(response.data.memberProfile);
      } catch (error) {
        if (active && ![401, 403].includes(error.response?.status)) {
          setAppDataError(error.response?.data?.error || 'Unable to refresh member account balances.');
        }
      } finally {
        requestInFlight = false;
      }
    };
    const intervalId = window.setInterval(() => {
      void refreshMemberProfile();
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [activeTab, user?.role]);

  useEffect(() => {
    if (
      !['chairperson', 'accountant', 'finance', 'loan_committee', 'auditor'].includes(user?.role) ||
      activeTab !== 'members'
    ) return undefined;
    let active = true;
    let requestInFlight = false;
    const refreshMembers = async () => {
      if (requestInFlight) return;
      requestInFlight = true;
      try {
        const response = await api.get('/members');
        if (active) setMembersList(response.data);
      } catch (error) {
        if (active && ![401, 403].includes(error.response?.status)) {
          setAppDataError(error.response?.data?.error || 'Unable to refresh the Members list.');
        }
      } finally {
        requestInFlight = false;
      }
    };
    const intervalId = window.setInterval(() => {
      void refreshMembers();
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [activeTab, user?.role]);

  useEffect(() => {
    if (sessionLoading || sessionError) return;
    if (!user) {
      if (location.pathname !== '/' && location.pathname !== '/login') {
        navigate('/login', { replace: true });
      }
      return;
    }

    if (location.pathname === TAB_ROUTES.reports) {
      const reportTab = REPORT_TAB_BY_ROLE[user.role] || 'ledger';
      navigate(TAB_ROUTES[reportTab], { replace: true });
      return;
    }

    const requestedTab = ROUTE_TABS[location.pathname];
    if (user.role === 'chairperson' && requestedTab === 'savings') {
      navigate(TAB_ROUTES.saving_monthly_management, { replace: true });
      return;
    }

    const allowedRoles = TAB_ROLES[requestedTab];
    const adminLockdownAccess = user.role === 'admin' && requestedTab === 'system_lockdown';
    const accessBlocked = requestedTab && (
      (user.role !== 'admin' && (
        systemStatus.isSystemClosed ||
        accessControls.modules?.[requestedTab] === false
      )) ||
      (accessControls.sidebarVisibility?.[user.role]?.[requestedTab] === false && !adminLockdownAccess)
    );
    if (
      !requestedTab ||
      location.pathname === '/login' ||
      (allowedRoles && !allowedRoles.includes(user.role)) ||
      (accessBlocked && requestedTab !== 'dashboard' && (
        accessControls.modules?.dashboard !== false &&
        accessControls.sidebarVisibility?.[user.role]?.dashboard !== false
      ))
    ) {
      navigate(TAB_ROUTES.dashboard, { replace: true });
    }
  }, [accessControls, sessionError, sessionLoading, systemStatus.isSystemClosed, user, location.pathname, navigate]);

  useEffect(() => {
    if (!user || !MEMBER_DIRECTORY_TABS.includes(activeTab)) return undefined;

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

  if (sessionLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <p role="status" className="text-sm font-medium text-slate-700">
          {t('Connecting to the MAU SACCO backend…')}
        </p>
      </main>
    );
  }

  if (!user && sessionError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div role="alert" className="max-w-lg rounded-xl border border-red-200 bg-white p-6 text-sm text-red-800 shadow-sm">
          <p>{sessionError}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-blue-900 px-4 py-2 font-semibold text-white"
            >
              {t('Retry')}
            </button>
            <button
              type="button"
              onClick={() => {
                localStorage.removeItem('mau_token');
                setSessionError('');
                navigate('/login', { replace: true });
              }}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700"
            >
              {t('Continue to login')}
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (!user) {
    if (!isLoginRoute) {
      if (systemStatus.isSystemClosed) {
        return (
          <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
            <SystemShutdownCard
              reason={systemStatus.reason}
              onCheckStatus={refreshSystemStatus}
              onReturnToLogin={() => navigate('/login')}
            />
          </main>
        );
      }
      return <LandingPage accessControls={accessControls} />;
    }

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
  const isNonAdminClosed = systemStatus.isSystemClosed && !isAdmin;
  const isActiveTabBlocked = !isNonAdminClosed && (
    (!isAdmin && accessControls.modules?.[activeTab] === false) ||
    (accessControls.sidebarVisibility?.[user.role]?.[activeTab] === false &&
      !(isAdmin && activeTab === 'system_lockdown'))
  );
  const canSeeMembers = MEMBER_DIRECTORY_TABS.includes(activeTab) &&
    TAB_ROLES[activeTab]?.includes(user.role);
  const canSeeSavings = SAVINGS_TABS.includes(activeTab) &&
    TAB_ROLES[activeTab]?.includes(user.role);
  const canSeeShareCommitments = SHARE_COMMITMENT_TABS.includes(activeTab) &&
    TAB_ROLES[activeTab]?.includes(user.role);
  const canSeeLoans = LOAN_WORKFLOW_TABS.includes(activeTab) &&
    TAB_ROLES[activeTab]?.includes(user.role);
  const canSeePayroll = PAYROLL_TABS.includes(activeTab) &&
    TAB_ROLES[activeTab]?.includes(user.role);
  const canSeeLedger = LEDGER_TABS.includes(activeTab) &&
    TAB_ROLES[activeTab]?.includes(user.role);
  const canSeeSaccoLedger = activeTab === 'sacco_ledger' &&
    TAB_ROLES.sacco_ledger.includes(user.role);
  const canManageMonthlyWindows = TAB_ROLES.saving_monthly_management.includes(user.role);

  return (
    <SystemStatusContext.Provider value={{
      systemStatus,
      accessControls,
      refreshSystemStatus,
      refreshAccessControls,
    }}>
    <div className="app-shell min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        key={activeTab}
        user={user}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className={`flex-1 flex flex-col min-w-0 ${isNonAdminClosed ? '' : 'lg:ml-64'}`}>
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
          {appDataLoading && !isNonAdminClosed && (
            <p role="status" className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm text-sky-800">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-sky-700 border-r-transparent" />
              {t('Refreshing application data…')}
            </p>
          )}
          {appDataError && !isNonAdminClosed && (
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

          {systemStatusError && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {systemStatusError}
            </p>
          )}

          {accessControlsError && isAdmin && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {accessControlsError}
            </p>
          )}

          {systemStatus.isSystemClosed && isAdmin && (
            <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
              <p className="font-bold">{systemStatus.title}</p>
              <p className="mt-1 text-sm">{systemStatus.subtitle}</p>
              <p className="mt-1 text-sm"><strong>Closure reason:</strong> {systemStatus.reason}</p>
            </div>
          )}

          {isNonAdminClosed ? (
            <SystemShutdownCard
              reason={systemStatus.reason}
              onCheckStatus={refreshSystemStatus}
              onReturnToLogin={handleLogout}
            />
          ) : isActiveTabBlocked ? (
            <section
              role="alert"
              className="mx-auto max-w-3xl rounded-2xl border border-amber-300 bg-white p-8 text-center shadow-sm"
            >
              <h2 className="text-2xl font-bold text-slate-900">Section Unavailable</h2>
              <p className="mt-2 text-slate-700">
                This portal section has been disabled by an administrator.
              </p>
              <p className="mt-4 text-sm text-slate-500">Return to an available section or contact an administrator.</p>
            </section>
          ) : (
          <>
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

          {activeTab === 'opening_capital' && user.role === 'finance' && (
            <OpeningCapitalPage settings={settings} onNotify={notify} />
          )}

          {activeTab === 'finance_member_salaries' && user.role === 'finance' && (
            <FinanceMemberSalariesPage />
          )}

          {activeTab === 'profile' && (
            <ProfilePage
              user={user}
              memberProfile={memberProfile}
              onProfilePhotoSaved={handleProfilePhotoSaved}
              onUsernameSaved={handleUsernameSaved}
              onRecoveryEmailSaved={handleRecoveryEmailSaved}
              onNotify={notify}
            />
          )}

          {activeTab === 'saving_monthly_management' && canManageMonthlyWindows && (
            <SavingMonthlyManagementPage onNotify={notify} />
          )}

          {activeTab === 'chairperson_withdrawal_approvals' && user.role === 'chairperson' && (
            <ChairpersonApprovalPage user={user} onNotify={notify} />
          )}

          {activeTab === 'saving_amount_change_request' && user.role === 'member' && (
            <SavingAmountChangeRequestPage
              memberProfile={memberProfile}
              onNotify={notify}
              onRefresh={() => loadData(user)}
            />
          )}

          {activeTab === 'chairperson_saving_amount_approvals' && user.role === 'chairperson' && (
            <ChairpersonSavingAmountApprovalsPage onNotify={notify} />
          )}

          {activeTab === 'withdrawal_requests' && user.role === 'member' && (
            <WithdrawalRequestsPage
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'withdrawal_disbursements' && user.role === 'accountant' && (
            <ChairpersonApprovalPage user={user} onNotify={notify} />
          )}

          {activeTab === 'users' && isAdmin && (
            <UsersPage
              user={user}
              usersList={usersList}
              onRefresh={() => loadData(user)}
              onNotify={notify}
              onUsernameSaved={handleUsernameSaved}
              onRecoveryEmailSaved={handleRecoveryEmailSaved}
              onFullNameSaved={handleFullNameSaved}
              onUserUpdated={(updatedUser) => {
                setUsersList((accounts) => accounts.map((account) => (
                  Number(account.id) === Number(updatedUser.id)
                    ? { ...account, ...updatedUser }
                    : account
                )));
              }}
              onUserCreated={(createdUser) => {
                setUsersList((accounts) => [
                  createdUser,
                  ...accounts.filter((account) => Number(account.id) !== Number(createdUser.id)),
                ]);
              }}
            />
          )}

          {activeTab === 'system_lockdown' && isAdmin && (
            <SystemAccessPage onNotify={notify} onRefresh={() => loadData(user)} />
          )}

          {activeTab === 'policy_settings' && user.role === 'chairperson' && (
            <SettingsPage user={user} view="policy_settings" settings={settings} setSettings={setSettings} onNotify={notify} />
          )}

          {activeTab === 'bank_account_configuration' && user.role === 'chairperson' && (
            <SettingsPage user={user} view="bank_account_configuration" settings={settings} setSettings={setSettings} onNotify={notify} />
          )}

          {activeTab === 'backup' && isAdmin && <BackupPage onNotify={notify} />}

          {activeTab === 'admin_logs' && isAdmin && <ActivityLogsPage onNotify={notify} />}

          {activeTab === 'site_content' && isAdmin && <SiteContentPage onNotify={notify} />}

          {activeTab === 'contact_messages' && isAdmin && <ContactMessagesPage onNotify={notify} />}

          {canSeeMembers && (
            <MembersPage
              user={user}
              membersList={membersList}
              settings={settings}
              onRefresh={() => loadData(user)}
              onNotify={notify}
            />
          )}

          {canSeeShareCommitments && (
            <ShareCommitmentsPage user={user} memberProfile={memberProfile} onNotify={notify} />
          )}

          {canSeeSavings && (
            <SavingsManagementPage
              user={user}
              memberProfile={memberProfile}
              membersList={membersList}
              settings={settings}
              onRefresh={() => loadData(user)}
              onNotify={notify}
            />
          )}

          {activeTab === 'bank_slips' && user.role === 'member' && (
            <BankSlipsPage user={user} memberProfile={memberProfile} settings={settings} onNotify={notify} />
          )}

          {activeTab === 'passbook' && TAB_ROLES.passbook.includes(user.role) && (
            <PassbookPage
              user={user}
              memberProfile={memberProfile}
              membersList={membersList}
              onNotify={notify}
            />
          )}

          {canSeeLoans && (
            <LoansPage
              user={user}
              memberProfile={memberProfile}
              membersList={membersList}
              settings={settings}
              onRefresh={() => loadData(user)}
              onNotify={notify}
            />
          )}

          {['loan_repayments', 'finance_loan_repayments', 'accountant_loan_repayments'].includes(activeTab) && TAB_ROLES[activeTab]?.includes(user.role) && (
            <LoanRepaymentsPage user={user} onNotify={notify} onRefresh={() => loadData(user)} />
          )}

          {canSeePayroll && (
            <PayrollPage user={user} settings={settings} onRefresh={() => loadData(user)} onNotify={notify} />
          )}

          {canSeeLedger && (
            <LedgerAuditPage
              user={user}
              view="ledger"
              reportSummary={reportSummary}
              loansList={loansList}
              onRefresh={() => loadData(user)}
              onNotify={notify}
            />
          )}

          {activeTab === 'sacco_ledger' && canSeeSaccoLedger && <SaccoLedgerPage />}

          {activeTab === 'accountant_bank_slips' && user.role === 'accountant' && (
            <AccountantBankSlipsPage user={user} settings={settings} onNavigate={setActiveTab} onNotify={notify} onRefresh={() => loadData(user)} />
          )}

          {activeTab === 'accountant_vouchers' && TAB_ROLES.accountant_vouchers.includes(user.role) && (
            <AccountantVouchersPage user={user} settings={settings} onNotify={notify} />
          )}

          {activeTab === 'stored_slips' && TAB_ROLES.stored_slips.includes(user.role) && (
            <StoreSlipPage settings={settings} user={user} onNotify={notify} />
          )}
          </>
          )}
        </main>
      </div>
    </div>
    </SystemStatusContext.Provider>
  );
}