import { useCallback, useEffect, useState } from 'react';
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
import ProfilePage from './pages/ProfilePage';

export default function App() {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('mau_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [memberProfile, setMemberProfile] = useState(null);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [usersList, setUsersList] = useState([]);
  const [adminStats, setAdminStats] = useState(null);
  const [financialDashboard, setFinancialDashboard] = useState(null);
  const [membersList, setMembersList] = useState([]);
  const [loansList, setLoansList] = useState([]);
  const [reportSummary, setReportSummary] = useState(null);
  const [settings, setSettings] = useState([]);
  const [notice, setNotice] = useState({ type: '', text: '' });
  const isLoginRoute = window.location.pathname === '/login';

  const notify = useCallback((type, text) => {
    setNotice({ type, text });
    setTimeout(() => setNotice({ type: '', text: '' }), 6000);
  }, []);

  const handleLogout = () => {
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
    setActiveTab('dashboard');
    window.location.assign('/login');
  };

  const handleProfilePhotoSaved = (profilePhotoUrl) => {
    const updatedUser = { ...user, profile_photo_url: profilePhotoUrl };
    localStorage.setItem('mau_user', JSON.stringify(updatedUser));
    setUser(updatedUser);
  };

  const loadData = async (currentUser = user) => {
    if (!currentUser) return;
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
    } catch (err) {
      if (err.response?.status === 401 || err.response?.status === 403) {
        handleLogout();
      }
    }
  };

  useEffect(() => {
    if (user) loadData(user);
  }, [user]);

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
        }}
      />
    );
  }

  const isAdmin = user.role === 'admin';
  const canSeeMembers = ['chairperson', 'accountant', 'loan_committee', 'auditor'].includes(user.role);
  const canSeePayroll = ['accountant', 'chairperson', 'auditor'].includes(user.role);
  const canSeeLedger = ['accountant', 'chairperson', 'auditor'].includes(user.role);
  const canSeeReports = ['chairperson', 'accountant', 'auditor'].includes(user.role);
  const canManageMonthlyWindows = ['chairperson', 'admin'].includes(user.role);

  return (
    <div className="min-h-screen flex bg-slate-100 text-slate-900">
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
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          onOpenProfile={() => setActiveTab('profile')}
          onLogout={handleLogout}
          onNotify={notify}
        />

        <main className="p-4 sm:p-6 max-w-6xl w-full space-y-6">
          {notice.text && (
            <div
              className={`p-3.5 rounded-lg border text-sm ${
                notice.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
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