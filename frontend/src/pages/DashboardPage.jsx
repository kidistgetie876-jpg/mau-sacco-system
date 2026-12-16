import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, X } from 'lucide-react';
import api from '../api/client';
import OfficialReceipt from '../components/OfficialReceipt';
import { useLanguage } from '../i18n/useLanguage';

function completedMembershipMonths(joinedAt, referenceDate = new Date()) {
  const joinedDate = new Date(joinedAt);
  if (Number.isNaN(joinedDate.getTime())) return Number.NaN;
  const anniversaryDay = Math.min(
    joinedDate.getUTCDate(),
    new Date(Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth() + 1, 0)).getUTCDate()
  );
  return (
    (referenceDate.getUTCFullYear() - joinedDate.getUTCFullYear()) * 12 +
    referenceDate.getUTCMonth() - joinedDate.getUTCMonth() -
    (referenceDate.getUTCDate() < anniversaryDay ? 1 : 0)
  );
}

function formatActivityEtb(value) {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? amount.toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '—';
}

function ClickableSummaryCard({ children, className = '', onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative w-full cursor-pointer rounded-xl border border-slate-200 bg-white p-5 text-left shadow-sm transition-all duration-200 hover:border-sky-400 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${className}`}
    >
      <div className="pr-7">{children}</div>
      <ArrowUpRight
        size={17}
        aria-hidden="true"
        className="absolute right-4 top-4 text-sky-600 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
      />
    </button>
  );
}

export default function DashboardPage({
  user,
  memberProfile,
  membersList,
  loansList = [],
  adminStats,
  financialDashboard,
  reportSummary,
  settings = [],
  onNavigate,
  onRefresh,
  onNotify,
}) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [pendingMemberTransactions, setPendingMemberTransactions] = useState([]);
  const [pendingPayrollBatches, setPendingPayrollBatches] = useState([]);
  const [treasurySummary, setTreasurySummary] = useState(null);
  const [treasuryError, setTreasuryError] = useState('');
  const [activitySummary, setActivitySummary] = useState(null);
  const [activitySummaryError, setActivitySummaryError] = useState('');
  const [activityMonth, setActivityMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [lastReceipt, setLastReceipt] = useState(null);
  const [reviewingApproval, setReviewingApproval] = useState('');
  const [approvalQueueLoading, setApprovalQueueLoading] = useState(true);
  const [approvalQueueError, setApprovalQueueError] = useState('');
  const [approvalQueueRetry, setApprovalQueueRetry] = useState(0);
  const [warningsOpen, setWarningsOpen] = useState(false);
  const [warnings, setWarnings] = useState([]);
  const [warningsLoading, setWarningsLoading] = useState(false);
  const [warningsError, setWarningsError] = useState('');
  const [warningsRetry, setWarningsRetry] = useState(0);
  const isChairperson = user.role === 'chairperson';
  const canViewActivitySummary = ['accountant', 'chairperson', 'auditor'].includes(user.role);
  const canOpenActivityBook = canViewActivitySummary;
  const canReviewApprovals = isChairperson || user.role === 'accountant';
  const activityBookTab = {
    accountant: 'accountant_ledger',
    chairperson: 'chairperson_ledger',
    auditor: 'ledger',
  }[user.role];
  const officialBankDetails = [
    ['Bank', settings.find((setting) => setting.setting_key === 'official_bank_name')?.setting_value],
    ['Account Number', settings.find((setting) => setting.setting_key === 'official_bank_account_number')?.setting_value],
    ['Account Name', settings.find((setting) => setting.setting_key === 'official_bank_account_name')?.setting_value],
  ];
  const officialBankDetailsConfigured = officialBankDetails.every(
    ([, value]) => Boolean(typeof value === 'string' && value.trim())
  );
  const officialBankDetailsSummary = officialBankDetailsConfigured
    ? officialBankDetails.map(([label, value]) => `${t(label)}: ${value}`).join(' · ')
    : t('Official deposit account details are not configured.');

  useEffect(() => {
    if (!['chairperson', 'accountant', 'auditor', 'finance'].includes(user.role)) {
      return undefined;
    }

    let active = true;
    const loadTreasurySummary = async () => {
      try {
        const response = await api.get('/reports/treasury-summary');
        if (active) {
          setTreasurySummary(response.data);
          setTreasuryError('');
        }
      } catch (error) {
        if (active) {
          setTreasuryError(error.response?.data?.error || 'Could not load the MAU SACCO treasury balance.');
        }
      }
    };

    void loadTreasurySummary();
    const intervalId = window.setInterval(loadTreasurySummary, 30000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [user.role]);

  useEffect(() => {
    if (!canViewActivitySummary) return undefined;
    let active = true;
    const loadActivitySummary = async () => {
      try {
        const response = await api.get('/ledger/activity-book/summary', {
          params: { month: activityMonth },
        });
        if (active) {
          setActivitySummary(response.data?.summary || null);
          setActivitySummaryError('');
        }
      } catch (error) {
        if (active) {
          setActivitySummaryError(
            error.response?.data?.error || 'Could not load the SACCO activity summary.'
          );
        }
      }
    };

    void loadActivitySummary();
    const intervalId = window.setInterval(loadActivitySummary, 60000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [activityMonth, canViewActivitySummary]);

  useEffect(() => {
    if (lastReceipt) {
      document.querySelector('.receipt-print-root')?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [lastReceipt]);

  useEffect(() => {
    if (!canReviewApprovals) return undefined;

    let active = true;
    const loadApprovalQueues = async () => {
      try {
        const [transactionsResponse, payrollResponse] = await Promise.all([
          api.get('/savings/pending-transactions'),
          api.get('/payroll/pending-approval-batches'),
        ]);
        if (active) {
          setPendingMemberTransactions(Array.isArray(transactionsResponse.data) ? transactionsResponse.data.filter(Boolean) : []);
          setPendingPayrollBatches(Array.isArray(payrollResponse.data) ? payrollResponse.data.filter(Boolean) : []);
          setApprovalQueueError('');
        }
      } catch (error) {
        if (active) {
          setApprovalQueueError(error.response?.data?.error || 'Could not load approval queues.');
        }
      } finally {
        if (active) setApprovalQueueLoading(false);
      }
    };
    void loadApprovalQueues();
    const intervalId = window.setInterval(loadApprovalQueues, 60000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [approvalQueueRetry, canReviewApprovals]);

  useEffect(() => {
    if (!warningsOpen || !memberProfile?.id) return undefined;

    let active = true;
    const loadWarnings = async () => {
      try {
        const response = await api.get(`/members/${memberProfile.id}/warnings`);
        if (active) {
          setWarnings(response.data);
          setWarningsError('');
        }
      } catch (error) {
        if (active) {
          setWarningsError(error.response?.data?.error || 'Could not load your warning history.');
        }
      } finally {
        if (active) setWarningsLoading(false);
      }
    };

    void loadWarnings();
    return () => {
      active = false;
    };
  }, [memberProfile?.id, warningsOpen, warningsRetry]);

  const openWarnings = () => {
    setWarningsLoading(true);
    setWarningsError('');
    setWarningsOpen(true);
  };

  const navigateToApprovalQueue = () => {
    navigate('/dashboard#pending-approvals');
    window.requestAnimationFrame(() => {
      document.getElementById('pending-approvals')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    });
  };

  const navigateToPayrollQueue = () => {
    navigate(user.role === 'accountant'
      ? '/accountant/bank-slip-verification'
      : '/chairperson/payroll-approval');
  };

  const handleApprovalReview = async (item, decision) => {
    const approvalKey = `member-${item.id}`;
    setReviewingApproval(approvalKey);
    let response;
    try {
      response = await api.post(`/savings/transaction-requests/${item.id}/review`, { decision });
    } catch (error) {
      onNotify('error', error.response?.data?.error || `Could not ${decision} request.`);
      setReviewingApproval('');
      return;
    }

    const isAccountantDepositApproval =
      user.role === 'accountant' &&
      decision === 'approve' &&
      item.request_type === 'transaction' &&
      item.tx_type === 'deposit';
    if (isAccountantDepositApproval) {
      const voucher = Array.isArray(response.data.vouchers)
        ? response.data.vouchers.find((itemVoucher) => itemVoucher.voucher_type === 'receipt')
        : null;
      if (voucher?.voucher_no) {
        const accountTypeLabels = {
          regular_saving: 'Regular Saving',
          non_regular_saving: 'Non-Regular Saving',
          share: 'Share Purchase',
        };
        setLastReceipt({
          number: voucher.voucher_no,
          issuedAt: voucher.issued_at || new Date().toISOString(),
          memberName: item.member_name,
          memberId: item.member_code || item.member_id,
          transactionType: accountTypeLabels[item.account_type] || item.account_type,
          amount: Number(voucher.amount ?? response.data.amount ?? item.amount),
          reference: item.reference_no || '',
          accountantName: user.full_name || user.username,
        });
        onNotify('success', t('Deposit approved. The official receipt is ready to print or save as PDF.'));
      } else {
        onNotify('error', t('Deposit approved, but the official receipt number was not returned.'));
      }
    } else {
      onNotify('success', response.data.message || `Request ${decision === 'approve' ? 'approved' : 'rejected'}.`);
    }
    try {
      const [transactionsResponse, payrollResponse] = await Promise.all([
        api.get('/savings/pending-transactions'),
        api.get('/payroll/pending-approval-batches'),
      ]);
      setPendingMemberTransactions(Array.isArray(transactionsResponse.data) ? transactionsResponse.data.filter(Boolean) : []);
      setPendingPayrollBatches(Array.isArray(payrollResponse.data) ? payrollResponse.data.filter(Boolean) : []);
      setApprovalQueueError('');
      if (onRefresh) await onRefresh();
    } catch (error) {
      const message = error.response?.data?.error || 'Approval completed, but the dashboard could not refresh.';
      setApprovalQueueError(message);
      onNotify('error', message);
    } finally {
      setReviewingApproval('');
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

  const minSaveMonthsValue =
    settings.find((s) => s.setting_key === 'min_membership_months_for_loan')?.setting_value;
  const minSaveMonths = minSaveMonthsValue == null || String(minSaveMonthsValue).trim() === ''
    ? Number.NaN
    : Number(minSaveMonthsValue);
  const eligibleMembersCount = membersList.filter((m) => {
    if (
      !Number.isFinite(minSaveMonths) ||
      m.status !== 'active' ||
      m.regular_saving_balance + m.share_balance <= 0
    ) return false;
    const months = completedMembershipMonths(m.joined_at);
    return months >= minSaveMonths;
  }).length;

  const memberActiveLoan = loansList.find((l) => l.status === 'disbursed');
  const getPolicyNumber = (key) => {
    const rawValue = settings.find((setting) => setting.setting_key === key)?.setting_value;
    return rawValue == null || String(rawValue).trim() === '' ? Number.NaN : Number(rawValue);
  };
  const loanMultiplier = getPolicyNumber('loan_multiplier');
  const maximumLoanCap = getPolicyNumber('max_loan_cap');
  const minimumLoanMembership = getPolicyNumber('min_membership_months_for_loan');
  const minimumLoanTerm = getPolicyNumber('min_loan_months');
  const maximumLoanTerm = getPolicyNumber('max_loan_months');
  const loanAnnualInterestRate = getPolicyNumber('loan_interest_rate');
  const memberOwnCapital = Number(memberProfile?.regular_saving_balance || 0) +
    Number(memberProfile?.share_balance || 0);
  const multiplierEligibleAmount = Number.isFinite(loanMultiplier) && loanMultiplier > 0
    ? Number((memberOwnCapital * loanMultiplier).toFixed(2))
    : Number.NaN;
  const memberMaximumEligibleLoan = Number.isFinite(multiplierEligibleAmount) &&
    Number.isFinite(maximumLoanCap) && maximumLoanCap > 0
    ? Math.min(multiplierEligibleAmount, maximumLoanCap)
    : Number.NaN;
  const memberCompletedLoanTenure = memberProfile
    ? completedMembershipMonths(memberProfile.joined_at)
    : Number.NaN;
  const memberLoanTenureEligible = Number.isFinite(memberCompletedLoanTenure) &&
    Number.isFinite(minimumLoanMembership) &&
    memberCompletedLoanTenure >= minimumLoanMembership;
  const memberLoanPolicyReady = Number.isFinite(memberMaximumEligibleLoan) &&
    Number.isFinite(loanMultiplier) && loanMultiplier > 0 &&
    Number.isFinite(maximumLoanCap) && maximumLoanCap > 0 &&
    Number.isFinite(minimumLoanMembership) && minimumLoanMembership >= 0 &&
    Number.isFinite(minimumLoanTerm) && Number.isSafeInteger(minimumLoanTerm) &&
    Number.isFinite(maximumLoanTerm) && Number.isSafeInteger(maximumLoanTerm) &&
    minimumLoanTerm <= maximumLoanTerm &&
    Number.isFinite(loanAnnualInterestRate) && loanAnnualInterestRate >= 0;
  const maximumWarningsValue =
    settings.find((setting) => setting.setting_key === 'max_warnings_before_dismissal')?.setting_value;
  const maximumWarnings = maximumWarningsValue == null || String(maximumWarningsValue).trim() === ''
    ? Number.NaN
    : Number(maximumWarningsValue);

  return (
    <div className="space-y-6">
      {/* 1. ADMIN DASHBOARD */}
      {user.role === 'admin' && adminStats && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <ClickableSummaryCard onClick={() => navigate('/users')}>
              <p className="text-xs font-medium text-slate-500 uppercase">{t('Total Users')}</p>
              <h3 className="text-2xl font-bold text-blue-900 mt-1">{adminStats.total_users}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/users')}>
              <p className="text-xs font-medium text-slate-500 uppercase">{t('Active Members')}</p>
              <h3 className="text-2xl font-bold text-sky-700 mt-1">{adminStats.active_members}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/users')}>
              <p className="text-xs font-medium text-slate-500 uppercase">{t('Total System Accounts')}</p>
              <h3 className="text-2xl font-bold text-indigo-700 mt-1">{adminStats.total_system_accounts}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/admin-logs')}>
              <p className="text-xs font-medium text-slate-500 uppercase">{t('Failed Login Alerts')}</p>
              <h3 className="text-2xl font-bold text-red-600 mt-1">{adminStats.failed_logins}</h3>
            </ClickableSummaryCard>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
            <h3 className="text-base font-bold text-slate-800 mb-3">{t('Admin Technical Control Panel')}</h3>
            <div className="flex flex-wrap gap-3">
              <button onClick={() => onNavigate('users')} className="px-4 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('User & Role Management')}
              </button>
              <button onClick={() => onNavigate('system_lockdown')} className="px-4 py-2 bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('System Lockdown')}
              </button>
              <button onClick={() => onNavigate('backup')} className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Backup Management')}
              </button>
              <button onClick={() => onNavigate('admin_logs')} className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('System Activity Logs')} ({adminStats.total_logs})
              </button>
            </div>
          </div>
        </>
      )}

      {/* 2. CHAIRPERSON DASHBOARD */}
      {user.role === 'chairperson' && reportSummary && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <ClickableSummaryCard onClick={() => navigate('/members')}>
              <p className="text-xs font-medium text-slate-500 uppercase">{t('Total Members')}</p>
              <h3 className="text-2xl font-bold text-blue-900 mt-1">{reportSummary.members.total_members}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/members')}>
              <p className="text-xs font-medium text-amber-700 uppercase">{t('Pending Member Applications')}</p>
              <h3 className="text-2xl font-bold text-amber-700 mt-1">{reportSummary.members.pending_members}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/chairperson/loans')}>
              <p className="text-xs font-medium text-amber-700 uppercase">{t('Pending Loan Decisions')}</p>
              <h3 className="text-2xl font-bold text-amber-700 mt-1">{reportSummary.loans.pending_chairperson_loans}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/chairperson/loans')}>
              <p className="text-xs font-medium text-sky-700 uppercase">{t('Approved / Rejected Loans')}</p>
              <h3 className="text-2xl font-bold text-sky-700 mt-1">
                {reportSummary.loans.approved_loans} <span className="text-sm text-red-600">/ {reportSummary.loans.rejected_loans} Rej</span>
              </h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/savings')}>
              <p className="text-xs font-medium text-slate-500 uppercase">{t('Total Savings')}</p>
              <h3 className="text-2xl font-bold text-sky-700 mt-1">
                {(reportSummary.members.total_regular_saving + reportSummary.members.total_non_regular_saving).toLocaleString()} ETB
              </h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/chairperson/loans')}>
              <p className="text-xs font-medium text-slate-500 uppercase">{t('Total Outstanding Loans')}</p>
              <h3 className="text-2xl font-bold text-indigo-700 mt-1">
                {reportSummary.loans.total_outstanding_balance.toLocaleString()} ETB
              </h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard
              onClick={() => navigate('/reports')}
              className="sm:col-span-2"
            >
              <p className="text-xs font-medium text-slate-500 uppercase">{t('MAU SACCO Bank Account / Total Treasury Balance')}</p>
              <h3 className="text-xl font-bold text-blue-900 mt-1">
                {Number(treasurySummary?.net_balance ?? reportSummary.ledger.net_balance).toLocaleString()} ETB
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                {t('Income')} {Number(treasurySummary?.total_income ?? reportSummary.ledger.total_income).toLocaleString()} · {t('Expense')} {Number(treasurySummary?.total_expense ?? reportSummary.ledger.total_expense).toLocaleString()}
              </p>
              <span className="mt-2 block break-words text-xs font-medium text-slate-600">
                {officialBankDetailsSummary}
              </span>
            </ClickableSummaryCard>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-bold text-slate-900">{t('Establishment / Seed Capital in Treasury')}</h2>
              <span className="text-sm font-semibold text-blue-900">
                {Number(treasurySummary?.establishment_capital_total ?? reportSummary.ledger.establishment_capital_total ?? 0).toLocaleString()} ETB
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-2">{t('Date')}</th>
                    <th className="px-3 py-2">{t('Amount (ETB)')}</th>
                    <th className="px-3 py-2">{t('Reference / Voucher Number')}</th>
                    <th className="px-3 py-2">{t('Source Note')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(treasurySummary?.establishment_capital_entries
                    ?? reportSummary.ledger.establishment_capital_entries
                    ?? []).map((entry) => (
                    <tr key={entry.id}>
                      <td className="px-3 py-2">{String(entry.entry_date || '').slice(0, 10) || '—'}</td>
                      <td className="px-3 py-2 font-semibold">{Number(entry.amount).toLocaleString()}</td>
                      <td className="px-3 py-2 font-mono text-xs">{entry.bank_reference || '—'}</td>
                      <td className="px-3 py-2 text-slate-600">{entry.description || '—'}</td>
                    </tr>
                  ))}
                  {(treasurySummary?.establishment_capital_entries
                    ?? reportSummary.ledger.establishment_capital_entries
                    ?? []).length === 0 && (
                    <tr>
                      <td colSpan="4" className="px-3 py-4 text-center text-slate-400">
                        {t('No establishment capital entries recorded.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-wrap gap-3 items-center justify-between">
            <span className="text-sm font-semibold text-slate-700">{t('Chairperson Oversight & Reports')}</span>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => onNavigate('members')} className="px-3.5 py-2 bg-amber-600 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Member Applications')} ({reportSummary.members.pending_members})
              </button>
              <button onClick={() => onNavigate('chairperson_loans')} className="px-3.5 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Loan Decisions')} ({reportSummary.loans.pending_chairperson_loans})
              </button>
              <button onClick={() => onNavigate('reports')} className="px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('View Cooperative Reports')}
              </button>
            </div>
          </div>
        </>
      )}

      {lastReceipt && <OfficialReceipt receipt={lastReceipt} />}

      {canReviewApprovals && (
        <section id="pending-approvals" className="scroll-mt-24 space-y-4 rounded-xl border border-amber-200 bg-amber-50/50 p-5">
          <div>
            <h3 className="font-bold text-slate-800">{t('Pending Approvals & Verification')}</h3>
            <p className="mt-1 text-sm text-slate-600">
              {t('Review member deposits, share purchases, and monthly savings. Payroll savings are credited when Finance submits; other balances update through their approval workflow.')}
            </p>
          </div>
          {approvalQueueLoading && (
            <p role="status" className="flex items-center gap-2 text-sm text-slate-600">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-sky-700 border-r-transparent" />
              {t('Loading pending approvals…')}
            </p>
          )}
          {approvalQueueError && !approvalQueueLoading && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              <span>{approvalQueueError}</span>
              <button
                type="button"
                onClick={() => {
                  setApprovalQueueLoading(true);
                  setApprovalQueueRetry((current) => current + 1);
                }}
                className="rounded-md border border-red-300 px-3 py-1 font-semibold hover:bg-red-100"
              >
                {t('Retry')}
              </button>
            </div>
          )}
          {!approvalQueueLoading && !approvalQueueError && (
          <div className="grid gap-4 xl:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <button
                type="button"
                onClick={navigateToApprovalQueue}
                className="mb-3 inline-flex items-center gap-1 text-sm font-bold text-slate-800 hover:text-sky-700"
              >
                {user.role === 'chairperson'
                  ? t('Member Requests — Pending Chairperson / Bank Verification')
                  : t('Member Requests — Pending Accountant / Bank Verification')} ({pendingMemberTransactions.length})
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
              {pendingMemberTransactions.length === 0 ? (
                <p className="text-sm text-slate-500">{t('No member transactions awaiting review.')}</p>
              ) : (
                <div className="space-y-3">
                  {pendingMemberTransactions.map((transaction) => {
                    const approvalKey = `member-${transaction.id}`;
                    const isSavingPlanChange = transaction.request_type === 'saving_plan';
                    const requestLabel = isSavingPlanChange
                      ? t('Regular saving plan change')
                      : transaction.account_type === 'share'
                        ? t('Share purchase')
                        : transaction.tx_type;
                    return (
                      <div key={transaction.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                        <button
                          type="button"
                          onClick={navigateToApprovalQueue}
                          className="text-left text-sm hover:text-sky-700"
                        >
                          <p className="font-semibold text-slate-800">
                            {transaction.member_name} · {String(transaction.account_type || 'savings').replace(/_/g, ' ')}
                          </p>
                          <p className="text-xs text-slate-500">
                            {requestLabel}
                            {' · '}{Number(transaction.amount).toLocaleString()} ETB
                            {isSavingPlanChange && Number.isFinite(Number(transaction.current_monthly_regular_saving))
                              ? ` · Current deduction: ${Number(transaction.current_monthly_regular_saving).toLocaleString()} ETB/month`
                              : ''}
                            {transaction.requested_by_name ? ` · ${transaction.requested_by_name}` : ''}
                            {transaction.reference_no ? ` · Bank ref: ${transaction.reference_no}` : ''}
                          </p>
                        </button>
                        {isSavingPlanChange && user.role !== 'chairperson' ? (
                          <span className="text-xs font-semibold text-amber-700">{t('Chairperson approval required')}</span>
                        ) : (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={Boolean(reviewingApproval)}
                              onClick={() => handleApprovalReview(transaction, 'approve')}
                              className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                            >
                              {reviewingApproval === approvalKey ? t('Working...') : t('Approve')}
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(reviewingApproval)}
                              onClick={() => handleApprovalReview(transaction, 'reject')}
                              className="rounded-md bg-red-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              {t('Reject')}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <button
                type="button"
                onClick={navigateToPayrollQueue}
                className="mb-3 inline-flex items-center gap-1 text-sm font-bold text-slate-800 hover:text-sky-700"
              >
                {t('Payroll Batches')} ({pendingPayrollBatches.length})
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
              {pendingPayrollBatches.length === 0 ? (
                <p className="text-sm text-slate-500">{t('No payroll batches awaiting review.')}</p>
              ) : (
                <div className="space-y-3">
                  {pendingPayrollBatches.map((batch) => (
                      <div key={batch.batch_id} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                        <div className="text-sm">
                          <p className="font-semibold text-slate-800">
                            {batch.payroll_period} · {batch.member_count} members
                          </p>
                          <p className="text-xs text-slate-500">
                            {Number(batch.total_amount).toLocaleString()} ETB
                            {batch.requested_by_name ? ` · Authorized by ${batch.requested_by_name}` : ''}
                            {batch.deposit_reference ? ` · CBE Ref: ${batch.deposit_reference}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={navigateToPayrollQueue}
                          className="rounded-md border border-blue-300 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50"
                        >
                          {user.role === 'accountant' ? t('Verify bank statement') : t('View payroll')}
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
          )}
        </section>
      )}

      {/* 3. LOAN COMMITTEE DASHBOARD (Separate New vs Pending + Overdue) */}
      {user.role === 'loan_committee' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <ClickableSummaryCard onClick={() => navigate('/loan-committee/reviews')}>
              <p className="text-xs font-medium text-blue-700 uppercase">{t('New Loan Applications')}</p>
              <h3 className="text-2xl font-bold text-blue-900 mt-1">{newLoanAppsCount}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/loan-committee/reviews')}>
              <p className="text-xs font-medium text-amber-700 uppercase">{t('Pending Loan Reviews')}</p>
              <h3 className="text-2xl font-bold text-amber-700 mt-1">{pendingCommitteeLoans.length}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/loan-committee/eligible-members')}>
              <p className="text-xs font-medium text-slate-500 uppercase">{t('Eligible Members')}</p>
              <h3 className="text-2xl font-bold text-sky-700 mt-1">
                {eligibleMembersCount} <span className="text-sm text-slate-400">/ {membersList.length}</span>
              </h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/loan-committee/reviews')}>
              <p className="text-xs font-medium text-sky-700 uppercase">{t('Recommended Loans')}</p>
              <h3 className="text-2xl font-bold text-sky-700 mt-1">{recommendedLoansCount}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/loan-committee/reviews')}>
              <p className="text-xs font-medium text-red-700 uppercase">{t('Rejected Applications')}</p>
              <h3 className="text-2xl font-bold text-red-600 mt-1">{rejectedLoansCount}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/loan-committee/reviews')}>
              <p className="text-xs font-medium text-slate-500 uppercase">{t('Loan History (Total)')}</p>
              <h3 className="text-2xl font-bold text-slate-800 mt-1">{loansList.length}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/loan-committee/reviews')} className="sm:col-span-2">
              <p className="text-xs font-medium text-indigo-700 uppercase">{t('Outstanding Loan Overview')}</p>
              <h3 className="text-xl font-bold text-indigo-800 mt-1">
                {activeLoans.length} Active ({totalOutstanding.toLocaleString()} ETB)
                {overdueLoansCount > 0 && (
                  <span className="ml-2 text-sm text-red-600">• {overdueLoansCount} Overdue!</span>
                )}
              </h3>
            </ClickableSummaryCard>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-wrap gap-3 items-center justify-between">
            <span className="text-sm font-semibold text-slate-700">{t('Loan Committee Evaluation Workbench')}</span>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => onNavigate('loan_committee_loans')} className="px-4 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Loan Evaluation')} ({pendingCommitteeLoans.length} {t('Pending')})
              </button>
              <button onClick={() => onNavigate('loan_eligible_members')} className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Verify Eligible Members')}
              </button>
            </div>
          </div>
        </>
      )}

      {/* 4. MEMBER DASHBOARD */}
      {user.role === 'member' && memberProfile && (
        <>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <ClickableSummaryCard onClick={() => navigate('/profile')}>
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Monthly Salary')}</p>
            <h3 className="text-2xl font-bold text-indigo-700 mt-1">
              {Number(memberProfile.monthly_salary || 0).toLocaleString()} ETB
            </h3>
          </ClickableSummaryCard>
          <ClickableSummaryCard onClick={() => navigate('/passbook')}>
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Remaining Salary')}</p>
            <h3 className="text-2xl font-bold text-emerald-700 mt-1">
              {Number(memberProfile.remaining_salary ?? memberProfile.monthly_salary ?? 0).toLocaleString()} ETB
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {Number(memberProfile.latest_deduction_total || 0) > 0
                ? [
                    Number(memberProfile.latest_active_deduction_total || 0) > 0
                      ? `Includes active payroll order ${Number(memberProfile.latest_active_deduction_total).toLocaleString()} ETB`
                      : `Deducted ${Number(memberProfile.latest_deduction_total).toLocaleString()} ETB`,
                    memberProfile.latest_deduction_period ? `(${memberProfile.latest_deduction_period})` : '',
                    Number(memberProfile.latest_share_deduction || 0) > 0
                      ? `Share ${Number(memberProfile.latest_share_deduction).toLocaleString()} ETB`
                      : '',
                    Number(memberProfile.latest_regular_saving_deduction || 0) > 0
                      ? `Saving ${Number(memberProfile.latest_regular_saving_deduction).toLocaleString()} ETB`
                      : '',
                    Number(memberProfile.latest_loan_repayment_deduction || 0) > 0
                      ? `Loan ${Number(memberProfile.latest_loan_repayment_deduction).toLocaleString()} ETB`
                      : '',
                  ].filter(Boolean).join(' · ')
                : 'No payroll deduction yet'}
            </p>
          </ClickableSummaryCard>
          <ClickableSummaryCard onClick={() => navigate('/savings')}>
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Regular Saving')}</p>
            <h3 className="text-2xl font-bold text-blue-900 mt-1">
              {memberProfile.regular_saving_balance.toLocaleString()} ETB
            </h3>
          </ClickableSummaryCard>
          <ClickableSummaryCard onClick={() => navigate('/savings')}>
            <p className="text-xs font-medium text-slate-500 uppercase">
              {t('Share Capital')} ({memberProfile.share_count} {t('shares')})
            </p>
            <h3 className="text-2xl font-bold text-sky-700 mt-1">
              {memberProfile.share_balance.toLocaleString()} ETB
            </h3>
          </ClickableSummaryCard>
          <ClickableSummaryCard onClick={() => navigate('/loans')}>
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Active Loan Remaining')}</p>
            <h3 className="text-2xl font-bold text-sky-700 mt-1">
              {memberActiveLoan ? `${memberActiveLoan.remaining_balance.toLocaleString()} ETB` : '0 ETB'}
            </h3>
          </ClickableSummaryCard>
          <ClickableSummaryCard onClick={openWarnings} className="border-amber-200">
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Warnings')}</p>
            <h3 className="text-2xl font-bold text-amber-600 mt-1">
              {memberProfile.warning_count} / {maximumWarnings}
            </h3>
          </ClickableSummaryCard>
        </div>
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-bold text-slate-900">{t('Loan Eligibility')}</h3>
              <p className="mt-1 text-xs text-slate-500">{t('Eligibility uses the current saved SACCO policy settings.')}</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/loans')}
              className="rounded-lg bg-blue-900 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              {t('Loans & Schedule')}
            </button>
          </div>
          {!memberLoanPolicyReady ? (
            <p role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {t('Loan parameters are not fully configured. Ask the administrator to complete system settings.')}
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-500">{t('Savings + Share Capital')}</p>
                <p className="mt-1 font-bold text-slate-900">{memberOwnCapital.toLocaleString()} ETB</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-500">{t('Capital × Policy Multiplier ({{multiplier}}×)', { multiplier: loanMultiplier })}</p>
                <p className="mt-1 font-bold text-slate-900">{multiplierEligibleAmount.toLocaleString()} ETB</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-500">{t('Policy Maximum Loan Cap')}</p>
                <p className="mt-1 font-bold text-slate-900">{maximumLoanCap.toLocaleString()} ETB</p>
              </div>
              <div className="rounded-lg bg-sky-50 p-3">
                <p className="text-xs font-medium text-sky-800">{t('Maximum Eligible Loan')}</p>
                <p className="mt-1 font-bold text-sky-900">{memberMaximumEligibleLoan.toLocaleString()} ETB</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-500">{t('Membership Tenure')}</p>
                <p className="mt-1 font-bold text-slate-900">
                  {Number.isFinite(memberCompletedLoanTenure)
                    ? t('{{months}} months completed', { months: memberCompletedLoanTenure })
                    : t('Membership date unavailable')}
                </p>
                <p className={`mt-1 text-xs font-semibold ${memberLoanTenureEligible ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {memberProfile.status !== 'active'
                    ? t('Membership is not active')
                    : t(memberLoanTenureEligible ? 'Meets minimum tenure' : 'Minimum required: {{months}} months', { months: minimumLoanMembership })}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-500">{t('Loan Terms & Rate')}</p>
                <p className="mt-1 font-bold text-slate-900">
                  {minimumLoanTerm}–{maximumLoanTerm} {t('months')} · {loanAnnualInterestRate}% {t('annual interest')}
                </p>
              </div>
            </div>
          )}
        </section>
        </>
      )}

      {/* Accountant financial overview uses server-side aggregate metrics. */}
      {user.role === 'accountant' && financialDashboard && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              [
                t('MAU SACCO Bank Account / Total Treasury Balance'),
                treasurySummary?.net_balance ?? reportSummary?.ledger?.net_balance ?? 0,
                '/accountant/ledger',
              ],
              [t('Total Savings'), financialDashboard.total_savings, '/accountant/savings'],
              [`${t('Share Capital')} (${financialDashboard.total_share_count} ${t('shares')} × ${financialDashboard.share_unit_price} ETB)`, financialDashboard.total_share_capital, '/accountant/savings'],
              [t('Total Loan Disbursed'), financialDashboard.total_loan_disbursed, '/accountant/loans'],
              [t('Total Loan Repaid'), financialDashboard.total_loan_repaid, '/accountant/loans'],
              [t('Outstanding Loan Balance'), financialDashboard.outstanding_loan_balance, '/accountant/loans'],
              [t('Pending Transactions'), financialDashboard.pending_transactions, null],
            ].map(([label, value, route]) => (
              <ClickableSummaryCard
                key={label}
                onClick={route ? () => navigate(route) : navigateToApprovalQueue}
              >
                <p className="text-xs font-medium text-slate-500 uppercase">{label}</p>
                <h3 className="text-2xl font-bold text-blue-900 mt-1">
                  {Number(value).toLocaleString()} {label === 'Pending Transactions' ? '' : 'ETB'}
                </h3>
              </ClickableSummaryCard>
            ))}
          </div>
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-wrap gap-3 items-center justify-between">
            <span className="text-sm font-semibold text-slate-700">{t('Financial Management')}</span>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => onNavigate('reports')} className="px-3.5 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Financial Reports')}
              </button>
              <button onClick={() => onNavigate('accountant_ledger')} className="px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Daily Transactions')}
              </button>
              <button onClick={() => onNavigate('accountant_savings')} className="px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Savings & Deposits')}
              </button>
              <button onClick={() => onNavigate('accountant_payroll')} className="px-3.5 py-2 bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Process Payroll')}
              </button>
            </div>
          </div>
        </>
      )}

      {user.role === 'finance' && treasurySummary && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <ClickableSummaryCard onClick={() => navigate('/payroll')}>
            <p className="text-xs font-medium text-slate-500 uppercase">
              {t('MAU SACCO Bank Account / Total Treasury Balance')}
            </p>
            <h3 className="mt-1 text-2xl font-bold text-blue-900">
              {Number(treasurySummary.net_balance).toLocaleString()} ETB
            </h3>
            <span className="mt-2 block break-words text-xs font-medium text-slate-600">
              {officialBankDetailsSummary}
            </span>
          </ClickableSummaryCard>
          <ClickableSummaryCard onClick={() => navigate('/opening-capital')}>
            <p className="text-xs font-medium uppercase text-slate-500">{t('Establishment / Seed Capital')}</p>
            <h3 className="mt-1 text-2xl font-bold text-sky-700">
              {Number(treasurySummary.establishment_capital_total || 0).toLocaleString()} ETB
            </h3>
          </ClickableSummaryCard>
        </div>
      )}

      {treasuryError && (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {treasuryError}
        </p>
      )}

      {/* 5. AUDITOR OVERVIEW */}
      {user.role === 'auditor' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <ClickableSummaryCard onClick={() => navigate('/ledger')}>
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Registered Members')}</p>
            <h3 className="text-2xl font-bold text-blue-900 mt-1">{membersList.length}</h3>
          </ClickableSummaryCard>
          <ClickableSummaryCard onClick={() => navigate('/ledger')}>
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Total Regular Savings')}</p>
            <h3 className="text-2xl font-bold text-sky-700 mt-1">
              {totalRegularSavings.toLocaleString()} ETB
            </h3>
          </ClickableSummaryCard>
          <ClickableSummaryCard onClick={() => navigate('/ledger')}>
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Total Share Capital')}</p>
            <h3 className="text-2xl font-bold text-sky-700 mt-1">
              {totalShares.toLocaleString()} ETB
            </h3>
          </ClickableSummaryCard>
          <ClickableSummaryCard onClick={() => navigate('/ledger')}>
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Active Disbursed Loans')}</p>
            <h3 className="text-2xl font-bold text-slate-800 mt-1">{activeLoans.length}</h3>
          </ClickableSummaryCard>
        </div>
      )}

      {canViewActivitySummary && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-slate-900">{t('SACCO Ledger / Financial Activity Book')}</h3>
              <p className="mt-1 text-xs text-slate-500">
                {t('Selected Period')}: {activitySummary?.selected_period || activityMonth}
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-semibold text-slate-600">
                {t('Period / Month')}
                <input
                  type="month"
                  value={activityMonth}
                  onChange={(event) => setActivityMonth(event.target.value)}
                  className="mt-1 block rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </label>
              {canOpenActivityBook && (
                <button
                  type="button"
                  onClick={() => onNavigate(activityBookTab)}
                  className="rounded-lg bg-blue-900 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  {t('Open Financial Activity Book')}
                </button>
              )}
            </div>
          </div>
          {activitySummaryError && (
            <p role="status" className="mb-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {activitySummaryError}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {[
              [t('Selected Period Inflow'), activitySummary?.current_period_inflow, 'text-emerald-800'],
              [t('Interest Paid Out'), activitySummary?.interest_paid_out, 'text-red-700'],
              [t('Loans Disbursed'), activitySummary?.loans_disbursed, 'text-red-700'],
              [t('Loans Repaid'), activitySummary?.loans_repaid, 'text-emerald-800'],
              [t('Remaining Balance'), activitySummary?.remaining_balance, 'text-blue-900'],
            ].map(([label, amount, tone]) => (
              <div key={label} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                <p className="text-[11px] font-semibold uppercase text-slate-500">{label}</p>
                <p className={`mt-1 text-lg font-bold ${tone}`}>
                  {activitySummary ? formatActivityEtb(amount) : '—'} ETB
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {user.role !== 'admin' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-4">{t('Active MAU SACCO Policy Rules')}</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
                <tr>
                  <th className="px-4 py-3">{t('Rule / Parameter')}</th>
                  <th className="px-4 py-3">{t('Current Value')}</th>
                  <th className="px-4 py-3">{t('Description')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {settings.map((s) => (
                  <tr key={s.setting_key}>
                    <td className="px-4 py-3 font-semibold text-slate-800">{s.setting_key}</td>
                    <td className="px-4 py-3">
                      <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-sky-100 text-sky-800">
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
      )}

      {warningsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setWarningsOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="membership-warnings-title"
            className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 id="membership-warnings-title" className="text-lg font-bold text-slate-900">
                  {t('Membership warnings')}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {memberProfile.warning_count} of {maximumWarnings} warnings recorded for your membership.
                </p>
              </div>
              <button
                type="button"
                aria-label={t('Close warnings')}
                onClick={() => setWarningsOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <X size={20} />
              </button>
            </div>

            {warningsLoading && (
              <p role="status" className="flex items-center gap-2 text-sm text-slate-600">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-sky-700 border-r-transparent" />
                {t('Loading warning history…')}
              </p>
            )}
            {warningsError && !warningsLoading && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                <span>{warningsError}</span>
                <button
                  type="button"
                  onClick={() => {
                    setWarningsLoading(true);
                    setWarningsRetry((current) => current + 1);
                  }}
                  className="rounded-md border border-red-300 px-3 py-1 font-semibold hover:bg-red-100"
                >
                  {t('Retry')}
                </button>
              </div>
            )}
            {!warningsLoading && !warningsError && warnings.length === 0 && (
              <p className="rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-sky-800">
                {t('No warning records are currently listed for your membership.')}
              </p>
            )}
            {!warningsLoading && !warningsError && warnings.length > 0 && (
              <ul className="space-y-3">
                {warnings.map((warning) => (
                  <li key={warning.id} className="rounded-xl border border-sky-200 bg-sky-50/60 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-slate-900">Warning #{warning.warning_number}</p>
                      <time className="text-xs text-slate-500" dateTime={warning.issued_at}>
                        {new Date(warning.issued_at).toLocaleString()}
                      </time>
                    </div>
                    <p className="mt-2 text-sm capitalize text-sky-800">
                      {warning.reason.replace(/_/g, ' ')}
                    </p>
                    {warning.notes && <p className="mt-1 text-sm text-slate-600">{warning.notes}</p>}
                    {warning.issued_by_name && (
                      <p className="mt-2 text-xs text-slate-500">{t('Recorded by')} {warning.issued_by_name}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}