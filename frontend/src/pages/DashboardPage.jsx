import { useEffect, useState } from 'react';
import api from '../api/client';

export default function DashboardPage({
  user,
  memberProfile,
  membersList,
  loansList = [],
  adminStats,
  financialDashboard,
  reportSummary,
  settings,
  onNavigate,
  onNotify,
}) {
  const [savingWindow, setSavingWindow] = useState(null);
  const [savingWindowBusy, setSavingWindowBusy] = useState(false);
  const isChairperson = user.role === 'chairperson';
  const canViewSavingWindow = isChairperson || user.role === 'accountant';

  useEffect(() => {
    if (!canViewSavingWindow) return undefined;

    let active = true;
    const loadSavingWindow = async () => {
      try {
        const response = await api.get('/savings/window');
        if (active) setSavingWindow(response.data);
      } catch (error) {
        if (active) {
          onNotify('error', error.response?.data?.error || 'Could not load regular saving window status.');
        }
      }
    };

    loadSavingWindow();
    const intervalId = window.setInterval(loadSavingWindow, 60000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [canViewSavingWindow, onNotify]);

  const handleSavingWindowChange = async (action) => {
    setSavingWindowBusy(true);
    try {
      const response = await api.post(`/savings/window/${action}`);
      setSavingWindow(response.data.window);
      onNotify('success', response.data.message);
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Could not update regular saving window.');
    } finally {
      setSavingWindowBusy(false);
    }
  };

  const totalRegularSavings = membersList.reduce((sum, m) => sum + (m.regular_saving_balance || 0), 0);
  const totalShares = membersList.reduce((sum, m) => sum + (m.share_balance || 0), 0);

  const pendingCommitteeLoans = loansList.filter((l) => l.status === 'pending_committee');
  const newLoanAppsCount = pendingCommitteeLoans.filter(
    (l) => !l.chairperson_note && !l.committee_request_docs
  ).length;
  const recommendedLoansCount = loansList.filter((l) =>
    ['committee_reviewed', 'approved', 'disbursed', 'completed'].includes(l.status)
  ).length;
  const rejectedLoansCount = loansList.filter((l) => l.status === 'rejected').length;
  const activeLoans = loansList.filter((l) => l.status === 'disbursed');
  const overdueLoansCount = activeLoans.filter((l) => (l.overdue_count || 0) > 0).length;
  const totalOutstanding = activeLoans.reduce((s, l) => s + (l.remaining_balance || 0), 0);

  const minSaveMonths = Number(
    settings.find((s) => s.setting_key === 'min_membership_months_for_loan')?.setting_value || 6
  );
  const eligibleMembersCount = membersList.filter((m) => {
    if (m.status !== 'active' || m.regular_saving_balance + m.share_balance <= 0) return false;
    const months = (Date.now() - new Date(m.joined_at).getTime()) / (1000 * 60 * 60 * 24 * 30.44);
    return months >= minSaveMonths;
  }).length;

  const memberActiveLoan = loansList.find((l) => l.status === 'disbursed');

  return (
    <div className="space-y-6">
      {/* 1. ADMIN DASHBOARD */}
      {user.role === 'admin' && adminStats && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-xs font-medium text-slate-500 uppercase">Total Users</p>
              <h3 className="text-2xl font-bold text-blue-900 mt-1">{adminStats.total_users}</h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-xs font-medium text-slate-500 uppercase">Active Members</p>
              <h3 className="text-2xl font-bold text-teal-700 mt-1">{adminStats.active_members}</h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-xs font-medium text-slate-500 uppercase">Total System Accounts</p>
              <h3 className="text-2xl font-bold text-indigo-700 mt-1">{adminStats.total_system_accounts}</h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-xs font-medium text-slate-500 uppercase">Failed Login Alerts</p>
              <h3 className="text-2xl font-bold text-red-600 mt-1">{adminStats.failed_logins}</h3>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
            <h3 className="text-base font-bold text-slate-800 mb-3">Admin Technical Control Panel</h3>
            <div className="flex flex-wrap gap-3">
              <button onClick={() => onNavigate('users')} className="px-4 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
                User & Role Management
              </button>
              <button onClick={() => onNavigate('settings')} className="px-4 py-2 bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer">
                System Settings
              </button>
              <button onClick={() => onNavigate('backup')} className="px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                Backup Management
              </button>
              <button onClick={() => onNavigate('admin_logs')} className="px-4 py-2 bg-indigo-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                System Activity Logs ({adminStats.total_logs})
              </button>
            </div>
          </div>
        </>
      )}

      {/* 2. CHAIRPERSON DASHBOARD */}
      {user.role === 'chairperson' && reportSummary && (
        <>
          <div className="rounded-xl border border-blue-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-bold text-slate-800">Monthly Regular Saving Window</h3>
                <p className="mt-1 text-sm text-slate-600">
                  {savingWindow
                    ? `Period: ${savingWindow.period}. Opens during the first ${savingWindow.window_days} days of the month and closes automatically at the end of that window.`
                    : 'Loading current window status...'}
                </p>
                {savingWindow && (
                  <p className={`mt-2 text-sm font-semibold ${savingWindow.is_open ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {savingWindow.is_open
                      ? `OPEN until ${savingWindow.closes_at}`
                      : `CLOSED${savingWindow.closed_at ? ` since ${savingWindow.closed_at}` : ''}`}
                  </p>
                )}
              </div>
              {savingWindow?.is_open ? (
                <button
                  type="button"
                  disabled={savingWindowBusy}
                  onClick={() => handleSavingWindowChange('close')}
                  className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {savingWindowBusy ? 'Updating...' : 'Close Monthly Window'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={savingWindowBusy || !savingWindow?.can_open}
                  onClick={() => handleSavingWindowChange('open')}
                  className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingWindowBusy ? 'Updating...' : `Open ${savingWindow?.period || 'Monthly'} Window`}
                </button>
              )}
            </div>
            {savingWindow && !savingWindow.is_open && !savingWindow.can_open && (
              <p className="mt-2 text-xs text-slate-500">
                This month’s window is unavailable; it can only be opened once during the first {savingWindow.window_days} days.
              </p>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-xs font-medium text-slate-500 uppercase">Total Members</p>
              <h3 className="text-2xl font-bold text-blue-900 mt-1">{reportSummary.members.total_members}</h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-amber-200 shadow-sm">
              <p className="text-xs font-medium text-amber-700 uppercase">Pending Member Applications</p>
              <h3 className="text-2xl font-bold text-amber-700 mt-1">{reportSummary.members.pending_members}</h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-amber-200 shadow-sm">
              <p className="text-xs font-medium text-amber-700 uppercase">Pending Loan Decisions</p>
              <h3 className="text-2xl font-bold text-amber-700 mt-1">{reportSummary.loans.pending_chairperson_loans}</h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-emerald-200 shadow-sm">
              <p className="text-xs font-medium text-emerald-700 uppercase">Approved / Rejected Loans</p>
              <h3 className="text-2xl font-bold text-emerald-700 mt-1">
                {reportSummary.loans.approved_loans} <span className="text-sm text-red-600">/ {reportSummary.loans.rejected_loans} Rej</span>
              </h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-xs font-medium text-slate-500 uppercase">Total Savings</p>
              <h3 className="text-2xl font-bold text-teal-700 mt-1">
                {(reportSummary.members.total_regular_saving + reportSummary.members.total_non_regular_saving).toLocaleString()} ETB
              </h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-xs font-medium text-slate-500 uppercase">Total Outstanding Loans</p>
              <h3 className="text-2xl font-bold text-indigo-700 mt-1">
                {reportSummary.loans.total_outstanding_balance.toLocaleString()} ETB
              </h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm sm:col-span-2">
              <p className="text-xs font-medium text-slate-500 uppercase">Financial Summary (Income / Expense / Net)</p>
              <h3 className="text-xl font-bold text-slate-800 mt-1">
                +{reportSummary.ledger.total_income.toLocaleString()} / -{reportSummary.ledger.total_expense.toLocaleString()} ={' '}
                <span className="text-blue-900">{reportSummary.ledger.net_balance.toLocaleString()} ETB</span>
              </h3>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-wrap gap-3 items-center justify-between">
            <span className="text-sm font-semibold text-slate-700">Chairperson Oversight & Reports</span>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => onNavigate('members')} className="px-3.5 py-2 bg-amber-600 text-white text-xs font-semibold rounded-lg cursor-pointer">
                Member Applications ({reportSummary.members.pending_members})
              </button>
              <button onClick={() => onNavigate('loans')} className="px-3.5 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
                Loan Decisions ({reportSummary.loans.pending_chairperson_loans})
              </button>
              <button onClick={() => onNavigate('reports')} className="px-3.5 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                View Cooperative Reports
              </button>
            </div>
          </div>
        </>
      )}

      {user.role === 'accountant' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="font-bold text-slate-800">Monthly Regular Saving Window</h3>
          <p className="mt-1 text-sm text-slate-600">
            {savingWindow
              ? `Window for ${savingWindow.period} is ${savingWindow.is_open ? `OPEN until ${savingWindow.closes_at}` : 'CLOSED'}. The Chairperson controls this window.`
              : 'Loading current window status...'}
          </p>
        </div>
      )}

      {/* 3. LOAN COMMITTEE DASHBOARD (Separate New vs Pending + Overdue) */}
      {user.role === 'loan_committee' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-xl border border-blue-200 shadow-sm">
              <p className="text-xs font-medium text-blue-700 uppercase">New Loan Applications</p>
              <h3 className="text-2xl font-bold text-blue-900 mt-1">{newLoanAppsCount}</h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-amber-200 shadow-sm">
              <p className="text-xs font-medium text-amber-700 uppercase">Pending Loan Reviews</p>
              <h3 className="text-2xl font-bold text-amber-700 mt-1">{pendingCommitteeLoans.length}</h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-xs font-medium text-slate-500 uppercase">Eligible Members</p>
              <h3 className="text-2xl font-bold text-teal-700 mt-1">
                {eligibleMembersCount} <span className="text-sm text-slate-400">/ {membersList.length}</span>
              </h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-emerald-200 shadow-sm">
              <p className="text-xs font-medium text-emerald-700 uppercase">Recommended Loans</p>
              <h3 className="text-2xl font-bold text-emerald-700 mt-1">{recommendedLoansCount}</h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-red-200 shadow-sm">
              <p className="text-xs font-medium text-red-700 uppercase">Rejected Applications</p>
              <h3 className="text-2xl font-bold text-red-600 mt-1">{rejectedLoansCount}</h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-xs font-medium text-slate-500 uppercase">Loan History (Total)</p>
              <h3 className="text-2xl font-bold text-slate-800 mt-1">{loansList.length}</h3>
            </div>
            <div className="bg-white p-5 rounded-xl border border-indigo-200 shadow-sm sm:col-span-2">
              <p className="text-xs font-medium text-indigo-700 uppercase">Outstanding Loan Overview</p>
              <h3 className="text-xl font-bold text-indigo-800 mt-1">
                {activeLoans.length} Active ({totalOutstanding.toLocaleString()} ETB)
                {overdueLoansCount > 0 && (
                  <span className="ml-2 text-sm text-red-600">• {overdueLoansCount} Overdue!</span>
                )}
              </h3>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-wrap gap-3 items-center justify-between">
            <span className="text-sm font-semibold text-slate-700">Loan Committee Evaluation Workbench</span>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => onNavigate('loans')} className="px-4 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
                Loan Evaluation ({pendingCommitteeLoans.length} Pending)
              </button>
              <button onClick={() => onNavigate('members')} className="px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                Verify Eligible Members
              </button>
            </div>
          </div>
        </>
      )}

      {/* 4. MEMBER DASHBOARD */}
      {user.role === 'member' && memberProfile && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">Regular Saving</p>
            <h3 className="text-2xl font-bold text-blue-900 mt-1">
              {memberProfile.regular_saving_balance.toLocaleString()} ETB
            </h3>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">
              Share Capital ({memberProfile.share_count} shares)
            </p>
            <h3 className="text-2xl font-bold text-indigo-700 mt-1">
              {memberProfile.share_balance.toLocaleString()} ETB
            </h3>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">Active Loan Remaining</p>
            <h3 className="text-2xl font-bold text-teal-700 mt-1">
              {memberActiveLoan ? `${memberActiveLoan.remaining_balance.toLocaleString()} ETB` : '0 ETB'}
            </h3>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">Warnings</p>
            <h3 className="text-2xl font-bold text-amber-600 mt-1">
              {memberProfile.warning_count} / 3
            </h3>
          </div>
        </div>
      )}

      {/* Accountant financial overview uses server-side aggregate metrics. */}
      {user.role === 'accountant' && financialDashboard && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              ['Total Savings', financialDashboard.total_savings],
              [`Share Capital (${financialDashboard.total_share_count} shares × ${financialDashboard.share_unit_price} ETB)`, financialDashboard.total_share_capital],
              ['Total Loan Disbursed', financialDashboard.total_loan_disbursed],
              ['Total Loan Repaid', financialDashboard.total_loan_repaid],
              ['Outstanding Loan Balance', financialDashboard.outstanding_loan_balance],
              ['Pending Transactions', financialDashboard.pending_transactions],
            ].map(([label, value]) => (
              <div key={label} className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                <p className="text-xs font-medium text-slate-500 uppercase">{label}</p>
                <h3 className="text-2xl font-bold text-blue-900 mt-1">
                  {Number(value).toLocaleString()} {label === 'Pending Transactions' ? '' : 'ETB'}
                </h3>
              </div>
            ))}
          </div>
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-wrap gap-3 items-center justify-between">
            <span className="text-sm font-semibold text-slate-700">Financial Management</span>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => onNavigate('reports')} className="px-3.5 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
                Financial Reports
              </button>
              <button onClick={() => onNavigate('ledger')} className="px-3.5 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                Daily Transactions
              </button>
              <button onClick={() => onNavigate('passbook')} className="px-3.5 py-2 bg-indigo-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                Savings & Shares
              </button>
              <button onClick={() => onNavigate('payroll')} className="px-3.5 py-2 bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer">
                Process Payroll
              </button>
            </div>
          </div>
        </>
      )}

      {/* 5. AUDITOR OVERVIEW */}
      {user.role === 'auditor' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">Registered Members</p>
            <h3 className="text-2xl font-bold text-blue-900 mt-1">{membersList.length}</h3>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">Total Regular Savings</p>
            <h3 className="text-2xl font-bold text-teal-700 mt-1">
              {totalRegularSavings.toLocaleString()} ETB
            </h3>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">Total Share Capital</p>
            <h3 className="text-2xl font-bold text-indigo-700 mt-1">
              {totalShares.toLocaleString()} ETB
            </h3>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">Active Disbursed Loans</p>
            <h3 className="text-2xl font-bold text-slate-800 mt-1">{activeLoans.length}</h3>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <h3 className="text-lg font-bold text-slate-800 mb-4">Active MAU SACCO Policy Rules</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
              <tr>
                <th className="px-4 py-3">Rule / Parameter</th>
                <th className="px-4 py-3">Current Value</th>
                <th className="px-4 py-3">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {settings.map((s) => (
                <tr key={s.setting_key}>
                  <td className="px-4 py-3 font-semibold text-slate-800">{s.setting_key}</td>
                  <td className="px-4 py-3">
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                      {s.setting_value}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{s.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}