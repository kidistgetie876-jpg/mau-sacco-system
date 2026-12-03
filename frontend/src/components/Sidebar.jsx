import {
  LayoutDashboard,
  Users,
  BookOpen,
  PiggyBank,
  Banknote,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  FileSpreadsheet,
  BarChart3,
  Settings,
  ShieldCheck,
  HardDriveDownload,
  Activity,
  X,
} from 'lucide-react';
import { useLanguage } from '../i18n/useLanguage';

export default function Sidebar({ user, activeTab, setActiveTab, isOpen, onClose }) {
  const { t } = useLanguage();
  const isAdmin = user.role === 'admin';
  const canManageSavingWindows = ['admin', 'accountant'].includes(user.role);
  const canReviewWithdrawals = ['chairperson', 'accountant'].includes(user.role);
  const canSeeMembers = ['chairperson', 'accountant', 'loan_committee', 'auditor'].includes(user.role);
  const canSeeSavings = !isAdmin;
  const canSeePassbook = !isAdmin;
  const canSeeLoans = !isAdmin;
  const canSeePayroll = ['accountant', 'chairperson', 'auditor'].includes(user.role);
  const canSeeLedger = ['accountant', 'chairperson', 'auditor'].includes(user.role);
  const canSeeReports = ['chairperson', 'accountant', 'auditor'].includes(user.role);

  const handleSelect = (tab) => {
    setActiveTab(tab);
    onClose();
  };

  const navClass = (tab) =>
    `w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer ${
      activeTab === tab
        ? 'bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-100 shadow-sm'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
    }`;

  return (
    <>
      {isOpen && (
        <div onClick={onClose} className="fixed inset-0 bg-black/40 z-20 lg:hidden" />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-30 h-screen w-64 overflow-y-auto border-r border-slate-200 bg-white text-slate-800 flex flex-col p-4 shadow-sm shrink-0 transform transition-transform duration-200 lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="pb-4 mb-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-bold tracking-wide text-slate-900">MAU SACCO</h2>
            <span className="inline-block mt-1 px-2 py-0.5 text-xs font-semibold rounded-full bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-100 uppercase">
              {t(user.role.replace('_', ' '))}
            </span>
          </div>
          <button onClick={onClose} className="lg:hidden rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer">
            <X size={20} />
          </button>
        </div>

        <nav className="space-y-1 flex-1">
          <button onClick={() => handleSelect('dashboard')} className={navClass('dashboard')}>
            <LayoutDashboard size={18} /> {t('Dashboard')}
          </button>

          {canManageSavingWindows && (
            <button
              onClick={() => handleSelect('saving_monthly_management')}
              className={navClass('saving_monthly_management')}
            >
              <CalendarDays size={18} /> {t('Saving Monthly Management')}
            </button>
          )}

          {canReviewWithdrawals && (
            <button
              onClick={() => handleSelect('withdrawal_requests')}
              className={navClass('withdrawal_requests')}
            >
              <ClipboardCheck size={18} /> {t('Withdrawal Requests')}
            </button>
          )}

          {isAdmin && (
            <>
              <button onClick={() => handleSelect('users')} className={navClass('users')}>
                <ShieldCheck size={18} /> {t('Users & Roles')}
              </button>
              <button onClick={() => handleSelect('settings')} className={navClass('settings')}>
                <Settings size={18} /> {t('System Settings')}
              </button>
              <button onClick={() => handleSelect('backup')} className={navClass('backup')}>
                <HardDriveDownload size={18} /> {t('Backup & Recovery')}
              </button>
              <button onClick={() => handleSelect('admin_logs')} className={navClass('admin_logs')}>
                <Activity size={18} /> {t('Activity & Security Logs')}
              </button>
            </>
          )}

          {canSeeMembers && (
            <button onClick={() => handleSelect('members')} className={navClass('members')}>
              <Users size={18} /> {t('Members')}
            </button>
          )}

          {canSeeSavings && (
            <button onClick={() => handleSelect('savings')} className={navClass('savings')}>
              <PiggyBank size={18} /> {t('Savings & Deposits')}
            </button>
          )}

          {canSeePassbook && (
            <button onClick={() => handleSelect('passbook')} className={navClass('passbook')}>
              <BookOpen size={18} /> {t('Passbook')}
            </button>
          )}

          {canSeeLoans && (
            <button onClick={() => handleSelect('loans')} className={navClass('loans')}>
              <Banknote size={18} /> {t('Loans & Schedule')}
            </button>
          )}

          {canSeePayroll && (
            <button onClick={() => handleSelect('payroll')} className={navClass('payroll')}>
              <CalendarCheck size={18} /> {t('Monthly Payroll')}
            </button>
          )}

          {canSeeLedger && (
            <button onClick={() => handleSelect('ledger')} className={navClass('ledger')}>
              <FileSpreadsheet size={18} /> {t('Ledger & Audit')}
            </button>
          )}

          {canSeeReports && (
            <button onClick={() => handleSelect('reports')} className={navClass('reports')}>
              <BarChart3 size={18} /> {t('Cooperative Reports')}
            </button>
          )}
        </nav>

      </aside>
    </>
  );
}