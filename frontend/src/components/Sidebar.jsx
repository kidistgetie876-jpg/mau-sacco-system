import {
  LayoutDashboard,
  Users,
  BookOpen,
  Banknote,
  CalendarCheck,
  CalendarDays,
  FileSpreadsheet,
  BarChart3,
  Settings,
  LogOut,
  ShieldCheck,
  HardDriveDownload,
  Activity,
  X,
} from 'lucide-react';

export default function Sidebar({ user, activeTab, setActiveTab, onLogout, isOpen, onClose }) {
  const isAdmin = user.role === 'admin';
  const canManageSavingWindows = ['chairperson', 'admin'].includes(user.role);
  const canSeeMembers = ['chairperson', 'accountant', 'loan_committee', 'auditor'].includes(user.role);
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
    `w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition cursor-pointer ${
      activeTab === tab ? 'bg-blue-800 text-white' : 'text-slate-300 hover:bg-slate-800'
    }`;

  return (
    <>
      {isOpen && (
        <div onClick={onClose} className="fixed inset-0 bg-black/40 z-20 lg:hidden" />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-30 w-64 bg-slate-900 text-white flex flex-col p-4 shrink-0 transform transition-transform duration-200 lg:static lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="pb-4 mb-4 border-b border-slate-700 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-bold tracking-wide">MAU SACCO</h2>
            <span className="inline-block mt-1 px-2 py-0.5 text-xs font-semibold rounded bg-teal-600/30 text-teal-300 uppercase">
              {user.role.replace('_', ' ')}
            </span>
          </div>
          <button onClick={onClose} className="lg:hidden text-slate-400 hover:text-white cursor-pointer">
            <X size={20} />
          </button>
        </div>

        <nav className="space-y-1 flex-1">
          <button onClick={() => handleSelect('dashboard')} className={navClass('dashboard')}>
            <LayoutDashboard size={18} /> Dashboard
          </button>

          {canManageSavingWindows && (
            <button
              onClick={() => handleSelect('saving_monthly_management')}
              className={navClass('saving_monthly_management')}
            >
              <CalendarDays size={18} /> Saving Monthly Management
            </button>
          )}

          {isAdmin && (
            <>
              <button onClick={() => handleSelect('users')} className={navClass('users')}>
                <ShieldCheck size={18} /> Users & Roles
              </button>
              <button onClick={() => handleSelect('settings')} className={navClass('settings')}>
                <Settings size={18} /> System Settings
              </button>
              <button onClick={() => handleSelect('backup')} className={navClass('backup')}>
                <HardDriveDownload size={18} /> Backup & Recovery
              </button>
              <button onClick={() => handleSelect('admin_logs')} className={navClass('admin_logs')}>
                <Activity size={18} /> Activity & Security Logs
              </button>
            </>
          )}

          {canSeeMembers && (
            <button onClick={() => handleSelect('members')} className={navClass('members')}>
              <Users size={18} /> Members
            </button>
          )}

          {canSeePassbook && (
            <button onClick={() => handleSelect('passbook')} className={navClass('passbook')}>
              <BookOpen size={18} /> Passbook & Savings
            </button>
          )}

          {canSeeLoans && (
            <button onClick={() => handleSelect('loans')} className={navClass('loans')}>
              <Banknote size={18} /> Loans & Schedule
            </button>
          )}

          {canSeePayroll && (
            <button onClick={() => handleSelect('payroll')} className={navClass('payroll')}>
              <CalendarCheck size={18} /> Monthly Payroll
            </button>
          )}

          {canSeeLedger && (
            <button onClick={() => handleSelect('ledger')} className={navClass('ledger')}>
              <FileSpreadsheet size={18} /> Ledger & Audit
            </button>
          )}

          {canSeeReports && (
            <button onClick={() => handleSelect('reports')} className={navClass('reports')}>
              <BarChart3 size={18} /> Cooperative Reports
            </button>
          )}
        </nav>

        <button
          onClick={onLogout}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-red-300 hover:bg-red-950/50 transition cursor-pointer"
        >
          <LogOut size={18} /> Logout
        </button>
      </aside>
    </>
  );
}