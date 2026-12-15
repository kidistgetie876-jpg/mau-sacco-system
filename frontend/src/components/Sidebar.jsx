import { useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  Banknote,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  FileCheck2,
  FileClock,
  FileSpreadsheet,
  HardDriveDownload,
  Landmark,
  LayoutDashboard,
  PiggyBank,
  Receipt,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useLanguage } from '../i18n/useLanguage';
import { useSystemStatus } from '../contexts/SystemStatusContext';

export default function Sidebar({ user, activeTab, setActiveTab, isOpen, onClose }) {
  const { t } = useLanguage();
  const { systemStatus, accessControls } = useSystemStatus();
  const isAdmin = user.role === 'admin';
  const isChairperson = user.role === 'chairperson';
  const isNonAdminClosed = systemStatus.isSystemClosed && !isAdmin;
  const isFinance = user.role === 'finance';
  const canShow = (tab, roleAllows) => roleAllows &&
    (isAdmin || accessControls.modules?.[tab] !== false) &&
    accessControls.sidebarVisibility?.[user.role]?.[tab] !== false;
  const canSeeDashboard = canShow('dashboard', true);
  const canManageSavingWindows = canShow('saving_monthly_management', isChairperson);
  const canReviewWithdrawals = canShow('withdrawal_requests', isChairperson || user.role === 'member');
  const canDisburseWithdrawals = canShow('withdrawal_disbursements', user.role === 'accountant');
  const canSeeUsers = canShow('users', isAdmin);
  const canSeeBackup = canShow('backup', isAdmin);
  const canSeeAdminLogs = canShow('admin_logs', isAdmin);
  const canSeeSiteContent = canShow('site_content', isAdmin);
  const canSeeContactMessages = canShow('contact_messages', isAdmin);
  const canSeeSystemLockdown = canShow('system_lockdown', isAdmin);
  const canSeePolicySettings = canShow('policy_settings', isChairperson);
  const canSeeBankAccount = canShow('bank_account_configuration', isChairperson);
  const canSeeMembers = canShow('members', ['chairperson', 'accountant', 'finance', 'loan_committee', 'auditor'].includes(user.role));
  const canSeeSavings = canShow('savings', !isAdmin && !isFinance && !isChairperson);
  const canSeeBankSlips = canShow('bank_slips', user.role === 'member');
  const canSeePassbook = canShow('passbook', !isAdmin && !isFinance);
  const canSeeLoans = canShow('loans', !isAdmin && !isFinance);
  const canSeePayroll = canShow('payroll', ['finance', 'accountant', 'chairperson', 'auditor'].includes(user.role));
  const canSeeLedger = canShow('ledger', ['accountant', 'chairperson', 'auditor'].includes(user.role));
  const canSeeSaccoLedger = canShow('sacco_ledger', ['finance', 'accountant', 'chairperson', 'auditor'].includes(user.role));
  const canVerifyBankSlips = canShow('accountant_bank_slips', user.role === 'accountant');
  const canSeeOfficialVouchers = canShow('accountant_vouchers', ['accountant', 'chairperson', 'auditor'].includes(user.role));
  const canSeeStoredSlips = canShow('stored_slips', ['member', 'finance', 'accountant', 'chairperson'].includes(user.role));
  const canSeeShareCommitments = canShow('share_commitments', ['member', 'chairperson', 'finance'].includes(user.role));
  const canSeeOpeningCapital = canShow('opening_capital', isFinance);
  const canSeeFinanceMemberSalaries = canShow('finance_member_salaries', isFinance);

  const groups = useMemo(() => [
    {
      id: 'members',
      label: t('Members'),
      icon: Users,
      items: [
        canSeeMembers && { tab: 'members', label: t('Member Directory'), icon: Users },
      ].filter(Boolean),
    },
    {
      id: 'savings-shares',
      label: t('Savings'),
      icon: PiggyBank,
      items: [
        canManageSavingWindows && { tab: 'saving_monthly_management', label: t('Saving Monthly Management'), icon: CalendarDays },
        canSeeSavings && { tab: 'savings', label: t('Savings & Deposits'), icon: PiggyBank },
        canSeeBankSlips && { tab: 'bank_slips', label: t('Bank Slips / My Receipts'), icon: Receipt },
        canSeePassbook && { tab: 'passbook', label: t('Passbook'), icon: BookOpen },
        canSeeStoredSlips && { tab: 'stored_slips', label: t('Store Slip'), icon: Archive },
      ].filter(Boolean),
    },
    {
      id: 'requests-approvals',
      label: t('Requests & Approvals'),
      icon: ClipboardCheck,
      items: [
        canSeeShareCommitments && { tab: 'share_commitments', label: t('Share Commitment Changes'), icon: FileClock },
        canReviewWithdrawals && {
          tab: 'withdrawal_requests',
          label: t(isChairperson ? 'Membership & Withdrawal Requests' : 'Non-Regular Saving Withdrawals'),
          icon: ClipboardCheck,
        },
        canDisburseWithdrawals && { tab: 'withdrawal_disbursements', label: t('Withdrawal Disbursement'), icon: Banknote },
      ].filter(Boolean),
    },
    {
      id: 'loans',
      label: t('Loans'),
      icon: Banknote,
      items: [
        canSeeLoans && { tab: 'loans', label: t('Loans & Schedule'), icon: Banknote },
      ].filter(Boolean),
    },
    {
      id: 'ledger-reports',
      label: t('Ledger & Reports'),
      icon: FileSpreadsheet,
      items: [
        canSeePayroll && { tab: 'payroll', label: t('Monthly Payroll'), icon: CalendarCheck },
        canSeeSaccoLedger && { tab: 'sacco_ledger', label: t('SACCO Ledger / Financial Activity Book'), icon: BookOpen },
        canSeeLedger && { tab: 'ledger', label: t('Ledger & Audit'), icon: FileSpreadsheet },
        canVerifyBankSlips && { tab: 'accountant_bank_slips', label: t('Bank Slip / Payroll Verification'), icon: ClipboardCheck },
        canSeeOfficialVouchers && { tab: 'accountant_vouchers', label: t('Official Vouchers'), icon: FileCheck2 },
      ].filter(Boolean),
    },
    {
      id: 'finance-operations',
      label: t('Finance Operations'),
      icon: Landmark,
      items: [
        canSeeOpeningCapital && { tab: 'opening_capital', label: t('Opening / Seed Capital'), icon: Landmark },
        canSeeFinanceMemberSalaries && { tab: 'finance_member_salaries', label: t('Member Salaries & Deductions'), icon: Users },
      ].filter(Boolean),
    },
    {
      id: 'settings',
      label: t('Settings'),
      icon: Settings,
      items: [
        canSeeUsers && { tab: 'users', label: t('User Management'), icon: ShieldCheck },
        canSeeBackup && { tab: 'backup', label: t('Backup & Recovery'), icon: HardDriveDownload },
        canSeeAdminLogs && { tab: 'admin_logs', label: t('Activity & Security Logs'), icon: Activity },
        canSeeSiteContent && { tab: 'site_content', label: t('Site Content'), icon: Settings },
        canSeeContactMessages && { tab: 'contact_messages', label: t('Contact Messages'), icon: FileClock },
        canSeeSystemLockdown && { tab: 'system_lockdown', label: t('System Lockdown'), icon: Settings },
        canSeePolicySettings && { tab: 'policy_settings', label: t('Policy Settings'), icon: Settings },
        canSeeBankAccount && { tab: 'bank_account_configuration', label: t('Bank Account Configuration'), icon: Landmark },
      ].filter(Boolean),
    },
  ].filter((group) => group.items.length > 0), [
    canDisburseWithdrawals,
    canManageSavingWindows,
    canReviewWithdrawals,
    canSeeAdminLogs,
    canSeeBackup,
    canSeeContactMessages,
    canSeeSiteContent,
    canSeeBankAccount,
    canSeeBankSlips,
    canVerifyBankSlips,
    canSeeLedger,
    canSeeLoans,
    canSeeMembers,
    canSeeOfficialVouchers,
    canSeeOpeningCapital,
    canSeeFinanceMemberSalaries,
    canSeePassbook,
    canSeePayroll,
    canSeePolicySettings,
    canSeeSavings,
    canSeeSaccoLedger,
    canSeeShareCommitments,
    canSeeStoredSlips,
    canSeeSystemLockdown,
    canSeeUsers,
    isChairperson,
    t,
  ]);

  const activeGroup = groups.find((group) => group.items.some((item) => item.tab === activeTab));
  const [expandedGroups, setExpandedGroups] = useState(() => (
    activeGroup ? { [activeGroup.id]: true } : {}
  ));

  if (isNonAdminClosed) return null;

  const handleSelect = (tab) => {
    const group = groups.find((entry) => entry.items.some((item) => item.tab === tab));
    if (group) {
      setExpandedGroups((current) => ({ ...current, [group.id]: true }));
    }
    setActiveTab(tab);
    onClose();
  };

  const navClass = (isActive) =>
    `w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer ${
      isActive
        ? 'bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-100 shadow-sm'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
    }`;

  return (
    <>
      {isOpen && (
        <div onClick={onClose} className="fixed inset-0 bg-black/40 z-20 lg:hidden" />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-30 h-dvh max-h-dvh w-64 overflow-hidden border-r border-slate-200 bg-white text-slate-800 flex flex-col p-4 shadow-sm shrink-0 transform transition-transform duration-200 lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-4 flex shrink-0 items-start justify-between border-b border-slate-200 pb-4">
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

        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pb-4 pr-1">
          {canSeeDashboard && (
            <button onClick={() => handleSelect('dashboard')} className={navClass(activeTab === 'dashboard')}>
              <LayoutDashboard size={18} /> {t('Dashboard')}
            </button>
          )}

          {groups.map((group) => {
            const GroupIcon = group.icon;
            const isExpanded = Boolean(expandedGroups[group.id]);
            const containsActiveTab = group.items.some((item) => item.tab === activeTab);

            return (
              <section key={group.id}>
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-controls={`sidebar-group-${group.id}`}
                  onClick={() => setExpandedGroups((current) => ({ ...current, [group.id]: !isExpanded }))}
                  className={`${navClass(containsActiveTab)} justify-between`}
                >
                  <span className="flex items-center gap-3">
                    <GroupIcon size={18} />
                    {group.label}
                  </span>
                  <ChevronRight
                    size={16}
                    className={`shrink-0 transition-transform duration-200 ${isExpanded ? 'rotate-90' : ''}`}
                  />
                </button>
                <div
                  id={`sidebar-group-${group.id}`}
                  aria-hidden={!isExpanded}
                  inert={!isExpanded}
                  className={`grid transition-[grid-template-rows,opacity] duration-200 ease-in-out ${
                    isExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="min-h-0 overflow-hidden">
                    <div className="ml-4 mt-1 space-y-1 border-l border-slate-200 pl-2">
                      {group.items.map((item) => {
                        const ItemIcon = item.icon;
                        return (
                          <button
                            key={item.tab}
                            type="button"
                            onClick={() => handleSelect(item.tab)}
                            className={navClass(activeTab === item.tab)}
                          >
                            <ItemIcon size={17} />
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
