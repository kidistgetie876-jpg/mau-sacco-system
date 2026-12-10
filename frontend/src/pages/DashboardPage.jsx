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
  settings,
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
  const [financePayrollBatches, setFinancePayrollBatches] = useState([]);
  const [financePayrollError, setFinancePayrollError] = useState('');
  const [financeReceipt, setFinanceReceipt] = useState(null);
  const [financeReceiptLoading, setFinanceReceiptLoading] = useState(false);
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
  const canReviewApprovals = isChairperson || user.role === 'accountant';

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
    if (user.role !== 'finance') return undefined;

    let active = true;
    const loadPayrollReceipts = async () => {
      try {
        const response = await api.get('/payroll');
        if (active) {
          setFinancePayrollBatches(
            (Array.isArray(response.data) ? response.data : [])
              .filter((batch) => (
                batch.status === 'reconciled_receipt_issued' && batch.official_receipt_no
              ))
              .slice(0, 5)
          );
          setFinancePayrollError('');
        }
      } catch (error) {
        if (active) {
          setFinancePayrollError(error.response?.data?.error || 'Could not load official payroll receipts.');
        }
      }
    };

    void loadPayrollReceipts();
    const intervalId = window.setInterval(loadPayrollReceipts, 30000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [user.role]);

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
      : '/payroll');
  };

  const handleViewFinancePayrollReceipt = async (batch) => {
    if (financeReceiptLoading) return;
    setFinanceReceiptLoading(true);
    try {
      const response = await api.get(`/payroll/${batch.batch_id}/receipts`);
      if (!response.data.official_receipt) {
        throw new Error('The official receipt is not available for this payroll batch.');
      }
      setFinanceReceipt({
        batch,
        voucher: response.data.official_receipt,
      });
    } catch (error) {
      onNotify('error', error.response?.data?.error || error.message || 'Could not load the official payroll receipt.');
    } finally {
      setFinanceReceiptLoading(false);
    }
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
            <ClickableSummaryCard onClick={() => navigate('/loans')}>
              <p className="text-xs font-medium text-amber-700 uppercase">{t('Pending Loan Decisions')}</p>
              <h3 className="text-2xl font-bold text-amber-700 mt-1">{reportSummary.loans.pending_chairperson_loans}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/loans')}>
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
            <ClickableSummaryCard onClick={() => navigate('/loans')}>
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
            </ClickableSummaryCard>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-wrap gap-3 items-center justify-between">
            <span className="text-sm font-semibold text-slate-700">{t('Chairperson Oversight & Reports')}</span>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => onNavigate('members')} className="px-3.5 py-2 bg-amber-600 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Member Applications')} ({reportSummary.members.pending_members})
              </button>
              <button onClick={() => onNavigate('loans')} className="px-3.5 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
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
            <ClickableSummaryCard onClick={() => navigate('/loans')}>
              <p className="text-xs font-medium text-blue-700 uppercase">{t('New Loan Applications')}</p>
              <h3 className="text-2xl font-bold text-blue-900 mt-1">{newLoanAppsCount}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/loans')}>
              <p className="text-xs font-medium text-amber-700 uppercase">{t('Pending Loan Reviews')}</p>
              <h3 className="text-2xl font-bold text-amber-700 mt-1">{pendingCommitteeLoans.length}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/members')}>
              <p className="text-xs font-medium text-slate-500 uppercase">{t('Eligible Members')}</p>
              <h3 className="text-2xl font-bold text-sky-700 mt-1">
                {eligibleMembersCount} <span className="text-sm text-slate-400">/ {membersList.length}</span>
              </h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/loans')}>
              <p className="text-xs font-medium text-sky-700 uppercase">{t('Recommended Loans')}</p>
              <h3 className="text-2xl font-bold text-sky-700 mt-1">{recommendedLoansCount}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/loans')}>
              <p className="text-xs font-medium text-red-700 uppercase">{t('Rejected Applications')}</p>
              <h3 className="text-2xl font-bold text-red-600 mt-1">{rejectedLoansCount}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/loans')}>
              <p className="text-xs font-medium text-slate-500 uppercase">{t('Loan History (Total)')}</p>
              <h3 className="text-2xl font-bold text-slate-800 mt-1">{loansList.length}</h3>
            </ClickableSummaryCard>
            <ClickableSummaryCard onClick={() => navigate('/loans')} className="sm:col-span-2">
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
              <button onClick={() => onNavigate('loans')} className="px-4 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Loan Evaluation')} ({pendingCommitteeLoans.length} {t('Pending')})
              </button>
              <button onClick={() => onNavigate('members')} className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Verify Eligible Members')}
              </button>
            </div>
          </div>
        </>
      )}

      {/* 4. MEMBER DASHBOARD */}
      {user.role === 'member' && memberProfile && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
      )}

      {/* Accountant financial overview uses server-side aggregate metrics. */}
      {user.role === 'accountant' && financialDashboard && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              [
                t('MAU SACCO Bank Account / Total Treasury Balance'),
                treasurySummary?.net_balance ?? reportSummary?.ledger?.net_balance ?? 0,
                'ledger',
              ],
              [t('Total Savings'), financialDashboard.total_savings, '/savings'],
              [`${t('Share Capital')} (${financialDashboard.total_share_count} ${t('shares')} × ${financialDashboard.share_unit_price} ETB)`, financialDashboard.total_share_capital, '/savings'],
              [t('Total Loan Disbursed'), financialDashboard.total_loan_disbursed, '/loans'],
              [t('Total Loan Repaid'), financialDashboard.total_loan_repaid, '/loans'],
              [t('Outstanding Loan Balance'), financialDashboard.outstanding_loan_balance, '/loans'],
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
              <button onClick={() => onNavigate('ledger')} className="px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Daily Transactions')}
              </button>
              <button onClick={() => onNavigate('savings')} className="px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
                {t('Savings & Deposits')}
              </button>
              <button onClick={() => onNavigate('payroll')} className="px-3.5 py-2 bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer">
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
          </ClickableSummaryCard>
        </div>
      )}

      {user.role === 'finance' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-900">{t('Official Monthly Payroll Receipts')}</h2>
              <p className="mt-1 text-sm text-slate-600">
                Accountant-reconciled deposit vouchers available to view, print, or save as PDF.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/payroll')}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              {t('Monthly Payroll History')}
            </button>
          </div>
          {financePayrollError && (
            <p role="status" className="mt-3 text-sm text-amber-800">{financePayrollError}</p>
          )}
          {financePayrollBatches.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">No Accountant-issued payroll receipts are available yet.</p>
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {financePayrollBatches.map((batch) => (
                <div key={batch.batch_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-semibold text-slate-900">{batch.payroll_period} · Receipt {batch.official_receipt_no}</p>
                    <p className="text-sm text-slate-600">{Number(batch.grand_total).toLocaleString()} ETB · CBE Ref {batch.deposit_reference}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleViewFinancePayrollReceipt(batch)}
                    disabled={financeReceiptLoading}
                    className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {financeReceiptLoading ? t('Loading…') : `${t('View')} / ${t('Download')} ${t('Official Receipt')}`}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {financeReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Official payroll receipt"
          className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setFinanceReceipt(null);
          }}
        >
          <div className="mx-auto my-6 w-full max-w-3xl">
            <div className="mb-3 flex justify-end print:hidden">
              <button
                type="button"
                onClick={() => setFinanceReceipt(null)}
                className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-700"
              >
                {t('Close')}
              </button>
            </div>
            <OfficialReceipt
              kind="voucher"
              settings={settings}
              receipt={{
                number: financeReceipt.voucher.voucher_no,
                issuedAt: financeReceipt.voucher.issued_at,
                memberName: 'MAU SACCO Finance Department',
                memberId: financeReceipt.batch.payroll_period,
                counterpartyLabel: 'Received From',
                counterpartyIdLabel: 'Payroll Period',
                acknowledgementLabel: 'Finance Depositor Acknowledgement',
                category: financeReceipt.voucher.category,
                amount: financeReceipt.voucher.amount,
                reference: financeReceipt.voucher.bank_reference,
                description: financeReceipt.voucher.description,
                accountantName: financeReceipt.voucher.issued_by_name || 'MAU SACCO Accountant',
                voucherType: financeReceipt.voucher.voucher_type,
              }}
            />
          </div>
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
          <ClickableSummaryCard onClick={() => navigate('/members')}>
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Registered Members')}</p>
            <h3 className="text-2xl font-bold text-blue-900 mt-1">{membersList.length}</h3>
          </ClickableSummaryCard>
          <ClickableSummaryCard onClick={() => navigate('/savings')}>
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Total Regular Savings')}</p>
            <h3 className="text-2xl font-bold text-sky-700 mt-1">
              {totalRegularSavings.toLocaleString()} ETB
            </h3>
          </ClickableSummaryCard>
          <ClickableSummaryCard onClick={() => navigate('/savings')}>
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Total Share Capital')}</p>
            <h3 className="text-2xl font-bold text-sky-700 mt-1">
              {totalShares.toLocaleString()} ETB
            </h3>
          </ClickableSummaryCard>
          <ClickableSummaryCard onClick={() => navigate('/loans')}>
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Active Disbursed Loans')}</p>
            <h3 className="text-2xl font-bold text-slate-800 mt-1">{activeLoans.length}</h3>
          </ClickableSummaryCard>
        </div>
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