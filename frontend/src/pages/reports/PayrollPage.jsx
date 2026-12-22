import { Fragment, useCallback, useEffect, useState } from 'react';
import { CalendarCheck, Download, Printer, RefreshCw } from 'lucide-react';
import api from '../../api/client';
import OfficialBankAccount from '../../components/OfficialBankAccount';
import OfficialReceipt from '../../components/OfficialReceipt';
import PayrollDepositProof from '../../components/PayrollDepositProof';
import { CALENDAR_MONTHS, formatPayrollPeriod, getCurrentCalendarPeriod } from '../../utils/calendar';
import { formatCurrency, formatEthiopianDate, getCurrencyUnit } from '../../utils/ethiopianAccounting';
import { useLanguage } from '../../i18n/useLanguage';

const formatEtb = (value) => formatCurrency(value);

const formatDeductionType = (value) => ({
  share: 'Share',
  saving: 'Regular Saving',
  both: 'Share + Regular Saving',
  loan_repayment: 'Loan Repayment',
}[value] || 'Legacy payroll');

function getLocalDateInputValue() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function PayrollDateSummary({ effectiveDate, payrollPeriod, t, readOnly = false }) {
  return (
    <div className="mt-3 grid gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm sm:grid-cols-2">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-blue-800">
          {t(readOnly ? 'Chairperson Effective Date (Locked)' : 'Selected Effective Date (YYYY-MM-DD)')}
        </p>
        {readOnly ? (
          <input
            type="text"
            value={formatEthiopianDate(effectiveDate)}
            readOnly
            aria-readonly="true"
            className="mt-1 w-full rounded border border-blue-200 bg-white px-2.5 py-1.5 font-semibold text-slate-900"
          />
        ) : (
          <p className="mt-1 font-semibold text-slate-900">{formatEthiopianDate(effectiveDate)}</p>
        )}
      </div>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-blue-800">{t('Payroll Period')}</p>
        <p className="mt-1 font-semibold text-slate-900">
          {formatPayrollPeriod(payrollPeriod, effectiveDate, t)}
        </p>
      </div>
      <div className="sm:col-span-2">
        <p className="font-bold text-blue-900">{t('Standard 30-Day Interest Cycle')}</p>
        <p className="mt-1 text-xs text-blue-900">
          {t('Payroll period is the effective date’s calendar month. Interest eligibility uses a 30-day minimum regardless of whether that month has 28, 30, or 31 days; the calculation uses actual eligible days over a 360-day year.')}
        </p>
      </div>
    </div>
  );
}

function exportPayrollSheet(rows, period, settings) {
  const escapeCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const settingValue = (key) => (
    settings.find((setting) => setting.setting_key === key)?.setting_value || ''
  );
  const csvRows = [
    ['Official SACCO Deposit Bank', settingValue('official_bank_name')],
    ['Official SACCO Account Number', settingValue('official_bank_account_number')],
    ['Official SACCO Account Name', settingValue('official_bank_account_name')],
    [],
    ['No.', 'Member Name', 'Ledger / Member ID', 'Staff Category', `Monthly Salary (${getCurrencyUnit()})`, 'Initial Shares', `Share Unit Price (${getCurrencyUnit()})`, `Share Deposit (${getCurrencyUnit()})`, `Regular Saving (${getCurrencyUnit()})`, `Loan Repayment (${getCurrencyUnit()})`, `Total Deduction (${getCurrencyUnit()})`, 'Period'],
    ...rows.map((row, index) => [
      index + 1,
      row.full_name,
      row.ledger_no || row.member_code,
      row.staff_category,
      row.monthly_salary === null || row.monthly_salary === undefined || row.monthly_salary === ''
        ? ''
        : Number.isFinite(Number(row.monthly_salary))
          ? Number(row.monthly_salary).toFixed(2)
          : '',
      Number(row.share_qty || 0),
      Number(row.unit_share_price || 0).toFixed(2),
      Number(row.share_amount || 0).toFixed(2),
      Number(row.saving_amount || 0).toFixed(2),
      Number(row.loan_repayment_amount || 0).toFixed(2),
      Number(row.total_amount || 0).toFixed(2),
      period,
    ]),
  ];
  const csv = `\uFEFF${csvRows.map((row) => row.map(escapeCell).join(',')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `mau-payroll-${period.replace(/[^\w-]/g, '-')}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function PayrollSideBySideRows({ rows, loading, emptyMessage }) {
  if (loading) {
    return <p role="status" className="rounded-lg bg-slate-50 p-5 text-center text-sm text-slate-500">Loading member salaries and deductions…</p>;
  }
  if (rows.length === 0) {
    return <p className="rounded-lg bg-slate-50 p-5 text-center text-sm text-slate-500">{emptyMessage}</p>;
  }

  return (
    <div className="space-y-3">
      {rows.map((row) => {
        const hasSalary = row.monthly_salary !== null
          && row.monthly_salary !== undefined
          && row.monthly_salary !== '';
        const salary = hasSalary ? Number(row.monthly_salary) : null;
        const totalDeduction = Number(row.total_amount || 0);
        const priorDeduction = Number(row.prior_period_deducted || 0);
        return (
          <article
            key={row.member_id}
            className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]"
          >
            <section className="rounded-lg border border-sky-200 bg-sky-50 p-4">
              <h5 className="mb-3 text-sm font-bold text-sky-950">Member &amp; Salary</h5>
              <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Member ID</dt>
                  <dd className="mt-1 font-semibold text-slate-900">{row.member_code || row.ledger_no || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Full Name</dt>
                  <dd className="mt-1 font-semibold text-slate-900">{row.full_name || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Monthly Salary ({getCurrencyUnit()})</dt>
                  <dd className="mt-1 font-semibold tabular-nums text-slate-900">
                    {salary === null || !Number.isFinite(salary) ? '—' : formatEtb(salary)}
                  </dd>
                </div>
              </dl>
            </section>
            <section className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <h5 className="mb-3 text-sm font-bold text-emerald-950">Salary Deductions</h5>
              <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Share Deduction ({getCurrencyUnit()})</dt>
                  <dd className="mt-1 font-semibold tabular-nums text-slate-900">{formatEtb(row.share_amount)}</dd>
                  {Number(row.share_qty || 0) > 0 && (
                    <dd className="text-xs text-slate-500">{row.share_qty} shares × {formatEtb(row.unit_share_price)}</dd>
                  )}
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Regular Saving Deduction ({getCurrencyUnit()})</dt>
                  <dd className="mt-1 font-semibold tabular-nums text-slate-900">{formatEtb(row.saving_amount)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Loan Repayment ({getCurrencyUnit()})</dt>
                  <dd className="mt-1 font-semibold tabular-nums text-slate-900">{formatEtb(row.loan_repayment_amount)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total Deduction ({getCurrencyUnit()})</dt>
                  <dd className="mt-1 font-bold tabular-nums text-blue-900">{formatEtb(totalDeduction)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Remaining Salary ({getCurrencyUnit()})</dt>
                  <dd className="mt-1 font-bold tabular-nums text-emerald-900">
                    {salary === null || !Number.isFinite(salary)
                      ? '—'
                      : formatEtb(Math.max(0, salary - priorDeduction - totalDeduction))}
                  </dd>
                  {priorDeduction > 0 && (
                    <dd className="text-xs text-slate-500">Prior in period: {formatEtb(priorDeduction)}</dd>
                  )}
                </div>
              </dl>
            </section>
          </article>
        );
      })}
    </div>
  );
}

export default function PayrollPage({ user, settings = [], onRefresh, onNotify }) {
  const { t } = useLanguage();
  const currentPeriod = getCurrentCalendarPeriod();
  const [batches, setBatches] = useState([]);
  const [selectedPeriod, setSelectedPeriod] = useState('');
  const [sheetRows, setSheetRows] = useState([]);
  const [monthName, setMonthName] = useState(currentPeriod.month_name);
  const [budgetYear, setBudgetYear] = useState(String(currentPeriod.budget_year));
  const [effectiveDate, setEffectiveDate] = useState(getLocalDateInputValue);
  const [deductionType, setDeductionType] = useState('both');
  const [requestRoster, setRequestRoster] = useState(null);
  const [requestRosterLoading, setRequestRosterLoading] = useState(false);
  const [requestRosterError, setRequestRosterError] = useState(null);
  const [requestRosterRetry, setRequestRosterRetry] = useState(0);
  const [selectedRequestMembers, setSelectedRequestMembers] = useState({});
  const [requestAmounts, setRequestAmounts] = useState({});
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [financeSubmittingId, setFinanceSubmittingId] = useState(null);
  const [financeForms, setFinanceForms] = useState({});
  const [returnReasons, setReturnReasons] = useState({});
  const [returningBatchId, setReturningBatchId] = useState(null);
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [proofBatch, setProofBatch] = useState(null);
  const [receiptBatch, setReceiptBatch] = useState(null);
  const [officialPayrollReceipt, setOfficialPayrollReceipt] = useState(null);
  const [batchReceipts, setBatchReceipts] = useState([]);
  const [receiptsLoading, setReceiptsLoading] = useState(false);

  useEffect(() => {
    const authorizedPeriod = sessionStorage.getItem('mau_sacco_authorized_month');
    if (!authorizedPeriod) return;
    const separatorIndex = authorizedPeriod.lastIndexOf('/');
    if (separatorIndex < 1) return;
    const authorizedMonth = authorizedPeriod.slice(0, separatorIndex);
    const authorizedYear = Number(authorizedPeriod.slice(separatorIndex + 1));
    if (CALENDAR_MONTHS.includes(authorizedMonth) && Number.isInteger(authorizedYear)) {
      setMonthName(authorizedMonth);
      setBudgetYear(String(authorizedYear));
    }
  }, []);

  const canAuthorize = user.role === 'chairperson';
  const isFinance = user.role === 'finance';
  const canViewPayrollSalary = ['finance', 'accountant', 'auditor'].includes(user.role);
  const canViewPayrollDocuments = ['finance', 'accountant', 'chairperson', 'auditor'].includes(user.role);

  const loadBatches = useCallback(async (silent = false) => {
    try {
      const response = await api.get('/payroll', {
        params: isFinance ? { include_members: 1 } : undefined,
      });
      setBatches(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      if (!silent) onNotify('error', error.response?.data?.error || 'Failed to load payroll batches.');
    }
  }, [isFinance, onNotify]);

  const loadSheet = useCallback(async (period, batchId = null, batch = null) => {
    try {
      const params = { period };
      if (batchId) params.batch_id = batchId;
      const response = await api.get('/payroll', { params });
      setSelectedPeriod(period);
      setSheetRows(Array.isArray(response.data) ? response.data : []);
      setSelectedBatch(batch);
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to load payroll sheet.');
    }
  }, [onNotify]);

  useEffect(() => {
    void loadBatches();
    const intervalId = window.setInterval(() => {
      void loadBatches(true);
    }, 10000);
    return () => window.clearInterval(intervalId);
  }, [loadBatches]);

  useEffect(() => {
    if (!canAuthorize) {
      setRequestRosterLoading(false);
      return undefined;
    }
    let active = true;
    setRequestRosterLoading(true);
    setRequestRosterError(null);
    api.get('/payroll/deduction-request-roster', {
      params: { effective_date: effectiveDate, deduction_type: deductionType },
    })
      .then((response) => {
        if (!active) return;
        const roster = response.data;
        if (!roster || typeof roster !== 'object' || Array.isArray(roster) || !Array.isArray(roster.rows)) {
          throw new Error('The active member roster response was empty or invalid. Please retry.');
        }
        setRequestRoster(roster);
        setRequestRosterError(null);
        setRequestAmounts((current) => {
          const next = { ...current };
          roster.rows.forEach((row) => {
            if (!next[row.member_id]) {
              next[row.member_id] = {
                share_qty: Number(row.suggested_share_qty || 0),
                saving_amount: Number(row.suggested_saving_amount || 0),
              };
            }
          });
          return next;
        });
      })
      .catch((error) => {
        if (!active) return;
        const message = error.response?.data?.error
          || error.message
          || 'Failed to load active members for the salary deduction request.';
        setRequestRoster(null);
        setRequestRosterError({
          effectiveDate,
          deductionType,
          message,
        });
        onNotify('error', message);
      })
      .finally(() => {
        if (active) setRequestRosterLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canAuthorize, deductionType, effectiveDate, onNotify, requestRosterRetry]);

  useEffect(() => {
    if (!isFinance || selectedPeriod) return;
    const authorizedBatch = batches.find((batch) => batch.status === 'authorized' && batch.batch_id);
    if (authorizedBatch) {
      void loadSheet(authorizedBatch.payroll_period, authorizedBatch.batch_id, authorizedBatch);
    }
  }, [batches, isFinance, loadSheet, selectedPeriod]);

  useEffect(() => {
    if (!selectedBatch?.batch_id) return;
    const latestBatch = batches.find((batch) => batch.batch_id === selectedBatch.batch_id);
    if (latestBatch && latestBatch.status !== selectedBatch.status) {
      void loadSheet(latestBatch.payroll_period, latestBatch.batch_id, latestBatch);
    }
  }, [batches, loadSheet, selectedBatch]);

  useEffect(() => {
    if (!canViewPayrollSalary) return undefined;
    let active = true;
    setPreviewLoading(true);
    api.get('/payroll/preview', {
      params: { month_name: monthName, budget_year: budgetYear },
    })
      .then((response) => {
        if (active) setPreview(response.data);
      })
      .catch((error) => {
        if (active) {
          setPreview(null);
          onNotify('error', error.response?.data?.error || 'Failed to load payroll preview.');
        }
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [budgetYear, canViewPayrollSalary, monthName, onNotify]);

  const handleProcessPayroll = async (event) => {
    event.preventDefault();
    if (
      submitting
      || !requestRoster?.can_submit
      || requestRoster.effective_date !== effectiveDate
      || requestRoster.deduction_type !== deductionType
    ) return;
    const selectedRows = (Array.isArray(requestRoster.rows) ? requestRoster.rows : [])
      .filter((row) => selectedRequestMembers[row.member_id]);
    if (selectedRows.length === 0) {
      onNotify('error', 'Select at least one member for this salary deduction request.');
      return;
    }
    const requestItems = selectedRows.map((row) => {
      const amounts = requestAmounts[row.member_id] || {};
      const shareQty = deductionType === 'saving' ? 0 : Number(amounts.share_qty || 0);
      const savingAmount = deductionType === 'share' ? 0 : Number(amounts.saving_amount || 0);
      const shareAmount = Number((shareQty * Number(row.share_unit_price || 0)).toFixed(2));
      const totalAmount = Number((shareAmount + savingAmount).toFixed(2));
      return {
        member_id: row.member_id,
        share_qty: shareQty,
        saving_amount: savingAmount,
        salary: Number(row.monthly_salary),
        total_amount: totalAmount,
        can_purchase_initial_shares: row.can_purchase_initial_shares,
      };
    });
    const invalidMember = requestItems.find((item) => (
      !Number.isSafeInteger(item.share_qty)
      || item.share_qty < 0
      || !Number.isFinite(item.saving_amount)
      || item.saving_amount < 0
      || !Number.isFinite(item.salary)
      || item.salary <= 0
      || !Number.isFinite(item.total_amount)
      || item.total_amount <= 0
      || item.total_amount > item.salary
      || (item.share_qty > 0 && !item.can_purchase_initial_shares)
    ));
    if (invalidMember) {
      onNotify('error', 'Each selected member needs a valid salary and positive deductions within salary; initial shares are available only to members who have not purchased shares.');
      return;
    }
    setSubmitting(true);
    try {
      const response = await api.post('/payroll/process', {
        effective_date: effectiveDate,
        deduction_type: deductionType,
        members: requestItems.map(({ member_id, share_qty, saving_amount }) => ({
          member_id,
          share_qty,
          saving_amount,
        })),
      });
      onNotify('success', response.data.message);
      setRequestRoster((current) => current
        ? { ...current, can_submit: false, existing_status: 'authorized' }
        : current);
      const batch = {
        batch_id: response.data.batch_id,
        payroll_period: response.data.payroll_period,
        effective_date: response.data.effective_date,
        deduction_type: response.data.deduction_type,
        member_count: response.data.members_processed,
        grand_total: response.data.grand_total,
        status: 'authorized',
      };
      await Promise.all([
        loadBatches(),
        loadSheet(response.data.payroll_period, response.data.batch_id, batch),
      ]);
      onRefresh();
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Payroll processing failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const updateFinanceForm = (batchId, field, value) => {
    setFinanceForms((current) => ({
      ...current,
      [batchId]: { ...current[batchId], [field]: value },
    }));
  };

  const handleFinanceSubmit = async (event, batch) => {
    event.preventDefault();
    if (financeSubmittingId !== null) return;
    if (!Array.isArray(batch.members) || batch.members.length !== Number(batch.member_count)) {
      onNotify('error', 'The complete member deduction breakdown must be loaded before submitting bank proof. Refresh the payroll history and try again.');
      return;
    }
    const form = financeForms[batch.batch_id] || {};
    const depositReference = String(form.deposit_reference || '').trim();
    const depositDate = String(form.deposit_date || batch.effective_date || '').trim();
    if (!depositReference || !depositDate) {
      onNotify('error', 'Enter the CBE bank deposit reference and date.');
      return;
    }
    if (batch.effective_date && depositDate < batch.effective_date) {
      onNotify('error', t('Deposit Date cannot be before the locked Chairperson effective date ({{date}}).', {
        date: batch.effective_date,
      }));
      return;
    }

    setFinanceSubmittingId(batch.batch_id);
    try {
      const response = await api.post(`/payroll/${batch.batch_id}/submit`, {
        deposit_reference: depositReference,
        deposit_date: depositDate,
      });
      const submittedBatch = {
        ...batch,
        ...response.data.deposit_proof,
        status: response.data.status,
        receipt_status: response.data.status,
        workflow_stage: 'submitted',
        deposit_proof_type: response.data.proof_type,
      };
      setBatches((current) => current.map((currentBatch) => (
        Number(currentBatch.batch_id) === Number(batch.batch_id)
          ? submittedBatch
          : currentBatch
      )));
      onNotify('success', response.data.message);
      setFinanceForms((current) => ({ ...current, [batch.batch_id]: {} }));
      await Promise.all([
        loadBatches(),
        selectedPeriod === batch.payroll_period
          ? loadSheet(batch.payroll_period, batch.batch_id, submittedBatch)
          : Promise.resolve(),
      ]);
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to submit payroll breakdown.');
    } finally {
      setFinanceSubmittingId(null);
    }
  };

  const handleReturnOrder = async (event, batch) => {
    event.preventDefault();
    if (returningBatchId !== null) return;
    const reason = String(returnReasons[batch.batch_id] || '').trim();
    if (!reason) {
      onNotify('error', 'Enter a reason for returning this payroll deduction order.');
      return;
    }

    setReturningBatchId(batch.batch_id);
    try {
      const response = await api.post(`/payroll/${batch.batch_id}/return`, { reason });
      setBatches((current) => current.map((currentBatch) => (
        Number(currentBatch.batch_id) === Number(batch.batch_id)
          ? { ...currentBatch, status: 'returned', workflow_stage: 'rejected', rejection_reason: reason }
          : currentBatch
      )));
      if (Number(selectedBatch?.batch_id) === Number(batch.batch_id)) {
        setSelectedPeriod('');
        setSelectedBatch(null);
        setSheetRows([]);
      }
      onNotify('success', response.data.message);
      setReturnReasons((current) => ({ ...current, [batch.batch_id]: '' }));
      await loadBatches();
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to return payroll deduction order.');
    } finally {
      setReturningBatchId(null);
    }
  };

  const handleViewReceipts = async (batch) => {
    setReceiptsLoading(true);
    try {
      const response = await api.get(`/payroll/${batch.batch_id}/receipts`);
      setReceiptBatch(response.data.batch);
      setOfficialPayrollReceipt(response.data.official_receipt || null);
      setBatchReceipts(Array.isArray(response.data.receipts) ? response.data.receipts : []);
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to load official payroll receipts.');
    } finally {
      setReceiptsLoading(false);
    }
  };

  const previewRows = Array.isArray(preview?.rows) ? preview.rows : [];
  const requestRosterRows = Array.isArray(requestRoster?.rows) ? requestRoster.rows : [];
  const getRequestAmounts = (row) => {
    const amounts = requestAmounts[row.member_id] || {};
    const shareQty = ['saving', 'loan_repayment'].includes(deductionType)
      ? 0
      : Number(amounts.share_qty || 0);
    const savingAmount = ['share', 'loan_repayment'].includes(deductionType)
      ? 0
      : Number(amounts.saving_amount || 0);
    const shareAmount = Number((shareQty * Number(row.share_unit_price || 0)).toFixed(2));
    const loanRepaymentAmount = deductionType === 'loan_repayment'
      ? Number(row.suggested_loan_repayment_amount || 0)
      : 0;
    const totalAmount = Number((shareAmount + savingAmount + loanRepaymentAmount).toFixed(2));
    return { shareQty, shareAmount, savingAmount, loanRepaymentAmount, totalAmount };
  };
  const selectedRequestRows = requestRosterRows.filter((row) => selectedRequestMembers[row.member_id]);
  const requestTotal = selectedRequestRows.reduce(
    (total, row) => total + getRequestAmounts(row).totalAmount,
    0
  );
  const requestCanSubmit = Boolean(requestRoster?.can_submit)
    && requestRoster?.effective_date === effectiveDate
    && requestRoster?.deduction_type === deductionType
    && !requestRosterLoading
    && selectedRequestRows.length > 0
    && selectedRequestRows.every((row) => {
      const amounts = getRequestAmounts(row);
      const salary = Number(row.monthly_salary);
      return Number.isFinite(salary)
        && salary > 0
        && Number.isSafeInteger(amounts.shareQty)
        && amounts.shareQty >= 0
        && Number.isFinite(amounts.savingAmount)
        && amounts.savingAmount >= 0
        && amounts.totalAmount > 0
        && Number(row.prior_period_deducted || 0) + amounts.totalAmount <= salary
        && (amounts.shareQty === 0 || row.can_purchase_initial_shares);
    });
  const sheetSums = sheetRows.reduce((sums, row) => ({
    saving: sums.saving + Number(row.saving_amount || 0),
    shares: sums.shares + Number(row.share_amount || 0),
    loan: sums.loan + Number(row.loan_repayment_amount || 0),
    total: sums.total + Number(row.total_amount || 0),
  }), { saving: 0, shares: 0, loan: 0, total: 0 });
  const sheetItemsByMemberId = new Map(sheetRows.map((row) => [Number(row.member_id), row]));
  const sheetDisplayRows = isFinance
    ? previewRows.map((member) => {
      const batchItem = sheetItemsByMemberId.get(Number(member.member_id));
      return {
        ...member,
        ...(batchItem || {}),
        monthly_salary: member.monthly_salary,
        share_amount: Number(batchItem?.share_amount || 0),
        share_qty: Number(batchItem?.share_qty || 0),
        unit_share_price: Number(batchItem?.unit_share_price || 0),
        saving_amount: Number(batchItem?.saving_amount || 0),
        loan_repayment_amount: Number(batchItem?.loan_repayment_amount || 0),
        total_amount: Number(batchItem?.total_amount || 0),
      };
    })
    : sheetRows;

  return (
    <div className="space-y-6">
      <OfficialBankAccount settings={settings} />
      {canAuthorize && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h3 className="mb-3 flex items-center gap-2 text-lg font-bold text-slate-800">
            <CalendarCheck size={20} className="text-blue-900" />
            Salary Deduction Request (ከደሞዝ ቅናሽ)
          </h3>
          <form onSubmit={handleProcessPayroll}>
            <div className="flex flex-wrap items-end gap-3">
            <label className="block text-xs font-semibold text-slate-600">
              {t('Deduction / Effective Date (YYYY-MM-DD)')}
              <input
                required
                type="date"
                value={effectiveDate}
                onChange={(event) => {
                  setEffectiveDate(event.target.value);
                  setSelectedRequestMembers({});
                }}
                className="mt-1 block rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Deduction Type
              <select
                required
                value={deductionType}
                onChange={(event) => {
                  setDeductionType(event.target.value);
                  setSelectedRequestMembers({});
                }}
                className="mt-1 block rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
              >
                <option value="share">Share (ዕጣ)</option>
                <option value="saving">Saving (ቁጠባ)</option>
                <option value="both">Share and Saving (ዕጣ + ቁጠባ)</option>
                <option value="loan_repayment">Loan Repayment (ብድር ተመላሽ)</option>
              </select>
            </label>
            <button
              type="submit"
              disabled={submitting || !requestCanSubmit}
              className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? 'Sending Request…' : 'Send One Salary Deduction Request to Finance'}
            </button>
            </div>

            <PayrollDateSummary
              effectiveDate={effectiveDate}
              payrollPeriod={requestRoster?.effective_date === effectiveDate ? requestRoster.payroll_period : ''}
              t={t}
            />

            <p className="mt-4 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">
              Select members and enter per-member share quantities and/or regular savings, or select members with an unpaid installment for Loan Repayment. Initial shares are available only to members who have not purchased shares. Finance submits the bank proof, and Accountant approval posts the deductions.
            </p>
            {requestRosterError?.effectiveDate === effectiveDate
              && requestRosterError?.deductionType === deductionType && (
              <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                <span>{requestRosterError.message}</span>
                <button
                  type="button"
                  onClick={() => setRequestRosterRetry((current) => current + 1)}
                  className="rounded border border-red-300 px-3 py-1.5 font-semibold hover:bg-red-100"
                >
                  Retry loading members
                </button>
              </div>
            )}
            {requestRoster?.effective_date === effectiveDate
              && requestRoster.deduction_type === deductionType
              && requestRoster.can_submit === false && (
              <p role="alert" className="mt-3 rounded-lg border border-amber-400 bg-amber-100 px-4 py-3 text-sm font-bold text-amber-950">
                A {deductionType} payroll request for {requestRoster.payroll_period} has already been {requestRoster.existing_status}. You can still submit a different deduction type for this period.
              </p>
            )}
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[1150px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-3">Pick Member</th>
                    <th className="px-3 py-3">Member ID &amp; Full Name</th>
                    <th className="px-3 py-3 text-right">Monthly Salary ({getCurrencyUnit()})</th>
                    <th className="px-3 py-3 text-right">Share Quantity</th>
                    <th className="px-3 py-3 text-right">Share Deduction ({getCurrencyUnit()})</th>
                    <th className="px-3 py-3 text-right">Regular Saving ({getCurrencyUnit()})</th>
                    <th className="px-3 py-3 text-right">Loan Repayment ({getCurrencyUnit()})</th>
                    <th className="px-3 py-3 text-right">Total ({getCurrencyUnit()})</th>
                    <th className="px-3 py-3 text-right">Remaining Salary ({getCurrencyUnit()})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {requestRosterLoading ? (
                    <tr><td colSpan="9" className="px-3 py-6 text-center text-slate-500">Loading active members and salaries…</td></tr>
                  ) : requestRosterRows.length === 0 ? (
                    <tr>
                      <td colSpan="9" className="px-3 py-6 text-center text-slate-500">
                        {requestRosterError?.effectiveDate === effectiveDate
                          && requestRosterError?.deductionType === deductionType
                          ? 'Could not load active members. Review the error above and retry.'
                          : 'No active cooperative members were found.'}
                      </td>
                    </tr>
                  ) : requestRosterRows.map((row) => {
                    const selected = Boolean(selectedRequestMembers[row.member_id]);
                    const amounts = getRequestAmounts(row);
                    const salary = Number(row.monthly_salary);
                    const hasSalary = Number.isFinite(salary) && salary > 0;
                    const canEnterShares = !['saving', 'loan_repayment'].includes(deductionType)
                      && selected
                      && row.can_purchase_initial_shares;
                    const canEnterSaving = !['share', 'loan_repayment'].includes(deductionType) && selected;
                    const canSelectMember = hasSalary
                      && requestRoster?.can_submit !== false
                      && (deductionType !== 'loan_repayment' || amounts.loanRepaymentAmount > 0);
                    return (
                      <tr key={row.member_id} className={selected ? 'bg-blue-50/50' : ''}>
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            aria-label={`Include ${row.full_name} in salary deduction request`}
                            checked={selected}
                            disabled={!canSelectMember}
                            onChange={(event) => setSelectedRequestMembers((current) => ({
                              ...current,
                              [row.member_id]: event.target.checked,
                            }))}
                            className="h-4 w-4 rounded border-slate-300 text-blue-900"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <span className="block font-semibold text-slate-900">{row.member_code || row.ledger_no || '—'}</span>
                          <span className="block text-xs text-slate-600">{row.full_name}</span>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {hasSalary ? formatEtb(salary) : <span className="text-amber-700">Not set</span>}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={requestAmounts[row.member_id]?.share_qty ?? 0}
                            disabled={!canEnterShares}
                            onChange={(event) => setRequestAmounts((current) => ({
                              ...current,
                              [row.member_id]: {
                                ...current[row.member_id],
                                share_qty: event.target.value,
                              },
                            }))}
                            className="w-24 rounded border border-slate-300 px-2 py-1 text-right disabled:bg-slate-100"
                            aria-label={`Share quantity for ${row.full_name}`}
                          />
                          {!row.can_purchase_initial_shares && (
                            <span className="mt-1 block text-[10px] text-slate-500">Initial shares already purchased</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {formatEtb(amounts.shareAmount)}
                          {amounts.shareQty > 0 && (
                            <span className="block text-[10px] text-slate-500">{amounts.shareQty} × {formatEtb(row.share_unit_price)}</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={requestAmounts[row.member_id]?.saving_amount ?? 0}
                            disabled={!canEnterSaving}
                            onChange={(event) => setRequestAmounts((current) => ({
                              ...current,
                              [row.member_id]: {
                                ...current[row.member_id],
                                saving_amount: event.target.value,
                              },
                            }))}
                            className="w-28 rounded border border-slate-300 px-2 py-1 text-right disabled:bg-slate-100"
                            aria-label={`Regular saving amount for ${row.full_name}`}
                          />
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {formatEtb(amounts.loanRepaymentAmount)}
                        </td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatEtb(amounts.totalAmount)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {hasSalary
                            ? formatEtb(Math.max(
                              0,
                              salary - Number(row.prior_period_deducted || 0) - amounts.totalAmount
                            ))
                            : '—'}
                          {Number(row.prior_period_deducted || 0) > 0 && (
                            <span className="block text-[10px] text-slate-500">
                              Prior: {formatEtb(row.prior_period_deducted)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <dl className="mt-4 grid gap-3 rounded-lg bg-slate-100 p-4 text-sm sm:grid-cols-3">
              <div><dt className="text-slate-500">Selected members</dt><dd className="font-bold">{selectedRequestRows.length}</dd></div>
              <div><dt className="text-slate-500">Payroll period</dt><dd className="font-bold">{requestRoster?.payroll_period || '—'}</dd></div>
              <div><dt className="text-slate-500">One-request total</dt><dd className="font-bold text-blue-900">{formatEtb(requestTotal)}</dd></div>
            </dl>
            {!requestRosterLoading
              && requestRoster?.can_submit
              && selectedRequestRows.length > 0
              && !requestCanSubmit && (
                <p role="alert" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  Each selected member needs a positive deduction that, combined with prior deductions in this period, does not exceed monthly salary. Share quantities must be whole numbers and initial shares can only be purchased once.
                </p>
              )}
          </form>
        </section>
      )}
      {receiptBatch && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Official payroll receipts"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setReceiptBatch(null);
              setOfficialPayrollReceipt(null);
              setBatchReceipts([]);
            }
          }}
        >
          <section className="my-4 w-full max-w-4xl rounded-xl bg-slate-100 p-4 shadow-xl">
            <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {officialPayrollReceipt ? 'Accountant Official Receipt' : 'Official Payroll Receipts'} · {receiptBatch.payroll_period}
                </h2>
                <p className="text-sm text-slate-600">
                  Accountant-issued receipt confirming the reconciled payroll deposit, separate from Finance’s bank deposit proof.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReceiptBatch(null);
                  setOfficialPayrollReceipt(null);
                  setBatchReceipts([]);
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700"
              >
                Close
              </button>
            </header>
            {officialPayrollReceipt && (
              <OfficialReceipt
                kind="voucher"
                settings={settings}
                receipt={{
                  number: officialPayrollReceipt.voucher_no,
                  issuedAt: officialPayrollReceipt.issued_at,
                  memberName: 'MAU SACCO Finance Department',
                  memberId: receiptBatch.payroll_period,
                  counterpartyLabel: 'Received From',
                  counterpartyIdLabel: 'Payroll Period',
                  acknowledgementLabel: 'Finance Depositor Acknowledgement',
                  category: officialPayrollReceipt.category,
                  reference: officialPayrollReceipt.bank_reference,
                  description: officialPayrollReceipt.description,
                  amount: officialPayrollReceipt.amount,
                  accountantName: officialPayrollReceipt.issued_by_name || 'MAU SACCO Accountant',
                  isPayrollDepositReceipt: true,
                  payrollPeriod: officialPayrollReceipt.payroll_period || receiptBatch.payroll_period,
                  deductionType: formatDeductionType(
                    officialPayrollReceipt.deduction_type || receiptBatch.deduction_type
                  ),
                  submittedByName: officialPayrollReceipt.submitted_by_name || receiptBatch.submitted_by_name,
                  verifiedByName: officialPayrollReceipt.verified_by_name || receiptBatch.verified_by_name,
                  depositDate: officialPayrollReceipt.deposit_date || receiptBatch.deposit_date,
                  voucherType: officialPayrollReceipt.voucher_type,
                }}
              />
            )}
            {batchReceipts.length === 0 && !officialPayrollReceipt ? (
              <p className="rounded-lg bg-white p-5 text-sm text-slate-600">
                The batch is verified, but no member receipts were issued.
              </p>
            ) : batchReceipts.length > 0 && (
              <div className="space-y-4">
                {batchReceipts.map((voucher) => (
                  <OfficialReceipt
                    key={voucher.id}
                    kind="voucher"
                    settings={settings}
                    receipt={{
                      number: voucher.voucher_no,
                      issuedAt: voucher.issued_at,
                      memberName: voucher.member_name,
                      memberId: voucher.member_code,
                      category: voucher.category,
                      reference: voucher.bank_reference,
                      description: voucher.description,
                      amount: voucher.amount,
                      accountantName: voucher.issued_by_name || 'MAU SACCO Accountant',
                      voucherType: voucher.voucher_type,
                    }}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
      {proofBatch && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Payroll bank deposit proof"
          className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setProofBatch(null);
          }}
        >
          <div className="mx-auto my-6 w-full max-w-3xl">
            <div className="mb-3 flex justify-end print:hidden">
              <button
                type="button"
                onClick={() => setProofBatch(null)}
                className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
            <PayrollDepositProof batch={proofBatch} settings={settings} />
          </div>
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-bold text-slate-800">
            {isFinance ? 'Chairperson-Authorized Payroll Deduction Orders & History' : t('Monthly Payroll Deduction Batches')}
          </h3>
          <button
            type="button"
            onClick={() => void loadBatches()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw size={14} /> Refresh History
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-3 py-3">{t('Period')}</th>
                <th className="px-3 py-3">{t('Status')}</th>
                <th className="px-3 py-3">{t('Members')}</th>
                <th className="px-3 py-3">Initial Shares</th>
                <th className="px-3 py-3">{t('Regular Savings (ቁጠባ)')}</th>
                <th className="px-3 py-3">{t('Total Loan Repay (ብ/ተመላሽ)')}</th>
                <th className="px-3 py-3">{t('Grand Total (ድምር)')}</th>
                <th className="px-3 py-3">{t('Action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {batches.length === 0 ? (
                <tr><td colSpan="8" className="px-4 py-6 text-center text-slate-400">{t('No monthly payroll processed yet.')}</td></tr>
              ) : batches.map((batch) => {
                const memberRows = Array.isArray(batch.members) ? batch.members : [];
                const breakdownLoaded = memberRows.length === Number(batch.member_count);
                return (
                <Fragment key={batch.batch_id || batch.payroll_period}>
                <tr>
                  <td className="px-3 py-3">
                    <span className="block font-semibold">
                      {formatPayrollPeriod(batch.payroll_period, batch.effective_date, t)}
                    </span>
                    <span className="block text-xs font-normal text-slate-500">
                      {batch.deduction_type
                        ? `${formatDeductionType(batch.deduction_type)} · ${t('Effective')}: ${batch.effective_date || '—'}`
                        : 'Legacy payroll batch'}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <span className={`rounded-full px-2 py-1 text-xs font-semibold ${
                      ['rejected', 'returned'].includes(batch.status)
                          ? 'bg-red-100 text-red-700'
                          : ['approved', 'reconciled_receipt_issued'].includes(batch.status)
                            ? 'bg-emerald-100 text-emerald-800'
                            : batch.status === 'authorized'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-amber-100 text-amber-800'
                    }`}>
                      {batch.finance_ledger_entry_id
                        ? 'Deposit confirmed · Passbook deductions posted'
                        : t(batch.status || 'approved')}
                    </span>
                    {batch.status === 'returned' && batch.rejection_reason && (
                      <p className="mt-1 max-w-xs text-xs text-red-700">
                        {t('Return reason')}: {batch.rejection_reason}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-3">{batch.member_count}</td>
                  <td className="px-3 py-3">{formatEtb(batch.total_shares)}</td>
                  <td className="px-3 py-3">{formatEtb(batch.total_saving)}</td>
                  <td className="px-3 py-3">{formatEtb(batch.total_loan)}</td>
                  <td className="px-3 py-3 font-bold text-blue-900">{formatEtb(batch.grand_total)}</td>
                  <td className="px-3 py-3">
                    <div className="flex min-w-[300px] flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => loadSheet(batch.payroll_period, batch.batch_id, batch)}
                        className="cursor-pointer rounded bg-slate-100 px-3 py-1.5 text-xs font-semibold hover:bg-slate-200"
                      >
                        {batch.status === 'authorized' ? 'View Deduction Order' : t('View Sheet')}
                      </button>
                      {canViewPayrollDocuments && ['submitted', 'submitted_awaiting_receipt'].includes(batch.status) && (
                        <>
                          <span className="text-xs text-slate-600">
                            {batch.finance_posted_at
                              ? t('Bank proof submitted; awaiting Accountant receipt')
                              : t('Bank proof submitted; awaiting Accountant approval. Passbooks update after approval.')} · {batch.deposit_reference || t('Reference pending')} · {batch.deposit_date || ''}
                          </span>
                          {batch.status === 'submitted_awaiting_receipt' && batch.finance_posted_at && (
                            <span className="text-xs font-medium text-amber-800">
                              {t('Official Receipt is available after Accountant verification.')}
                            </span>
                          )}
                          {batch.deposit_proof_type === 'system_generated' && (
                            <button
                              type="button"
                              onClick={() => setProofBatch(batch)}
                              className="rounded border border-blue-300 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50"
                            >
                              {t('View Finance Bank Deposit Proof')}
                            </button>
                          )}
                        </>
                      )}
                      {canViewPayrollDocuments && ['approved', 'reconciled_receipt_issued'].includes(batch.status) && batch.batch_id && (
                        <>
                          {batch.deposit_proof_type === 'system_generated' && (
                            <button
                              type="button"
                              onClick={() => setProofBatch(batch)}
                              className="rounded border border-blue-300 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50"
                            >
                              {t('View Finance Bank Deposit Proof')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleViewReceipts(batch)}
                            disabled={receiptsLoading}
                            className="inline-flex items-center rounded bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
                          >
                            {receiptsLoading
                              ? t('Loading receipt…')
                              : `${t('Accountant Official Receipt')}${batch.official_receipt_no ? ` ${batch.official_receipt_no}` : ''} / ${t('Download')}`}
                          </button>
                        </>
                      )}
                      {batch.finance_ledger_entry_id && (
                        <div className="w-full rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                          <p className="font-bold">Bank deposit confirmed by Accountant and recorded in Treasury.</p>
                          <p className="mt-1">
                            Verified {formatEtb(batch.verified_amount ?? batch.grand_total)}
                            {' · Reference: '}{batch.bank_reference || batch.deposit_reference || '—'}
                            {' · Deposit date: '}{batch.deposit_date || '—'}
                            {batch.reviewed_by_name ? ` · Confirmed by ${batch.reviewed_by_name}` : ''}
                          </p>
                          <p className="mt-1 font-semibold">Payroll deductions are reflected in member Passbooks without duplicate posting.</p>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
                {isFinance && (
                  <tr className="bg-slate-50/80">
                    <td colSpan="8" className="px-4 pb-5 pt-2">
                      <div className="rounded-lg border border-slate-200 bg-white p-4">
                        <h4 className="mb-3 text-sm font-bold text-slate-900">
                          Individual member salary deduction breakdown · {batch.payroll_period}
                        </h4>
                        {memberRows.length === 0 ? (
                          <p role="status" className="rounded bg-amber-50 px-3 py-3 text-sm text-amber-800">
                            No individual member breakdown is available for this payroll batch.
                          </p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[980px] text-left text-sm">
                              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                                <tr>
                                  <th className="px-3 py-2.5">Member ID &amp; Full Name</th>
                                  <th className="px-3 py-2.5 text-right">Monthly Salary ({getCurrencyUnit()})</th>
                                  <th className="px-3 py-2.5 text-right">Share Deduction ({getCurrencyUnit()})</th>
                                  <th className="px-3 py-2.5 text-right">Regular Saving Deduction ({getCurrencyUnit()})</th>
                                  <th className="px-3 py-2.5 text-right">Loan Repayment ({getCurrencyUnit()})</th>
                                  <th className="px-3 py-2.5 text-right">Total Deducted from Salary ({getCurrencyUnit()})</th>
                                  <th className="px-3 py-2.5 text-right">Remaining Salary ({getCurrencyUnit()})</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {memberRows.map((member) => {
                                  const parsedSalary = Number(member.monthly_salary);
                                  const hasSalary = member.monthly_salary !== null
                                    && member.monthly_salary !== undefined
                                    && member.monthly_salary !== ''
                                    && Number.isFinite(parsedSalary)
                                    && parsedSalary > 0;
                                  const totalDeduction = Number(member.total_amount || 0);
                                  const priorDeduction = Number(member.prior_period_deducted || 0);
                                  return (
                                    <tr key={member.member_id}>
                                      <td className="px-3 py-2.5">
                                        <span className="block font-semibold text-slate-900">{member.member_code || member.ledger_no || '—'}</span>
                                        <span className="block text-xs text-slate-600">{member.full_name || '—'}</span>
                                      </td>
                                      <td className="px-3 py-2.5 text-right tabular-nums">
                                        {hasSalary ? formatEtb(parsedSalary) : <span className="text-amber-700">Not set</span>}
                                      </td>
                                      <td className="px-3 py-2.5 text-right tabular-nums">
                                        {formatEtb(member.share_amount)}
                                        {Number(member.share_qty || 0) > 0 && (
                                          <span className="block text-[10px] text-slate-500">
                                            {member.share_qty} shares × {formatEtb(member.unit_share_price)}
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-3 py-2.5 text-right tabular-nums">{formatEtb(member.saving_amount)}</td>
                                      <td className="px-3 py-2.5 text-right tabular-nums">{formatEtb(member.loan_repayment_amount)}</td>
                                      <td className="px-3 py-2.5 text-right font-bold tabular-nums text-blue-900">{formatEtb(totalDeduction)}</td>
                                      <td className="px-3 py-2.5 text-right tabular-nums">
                                        {hasSalary
                                          ? formatEtb(Math.max(0, parsedSalary - priorDeduction - totalDeduction))
                                          : '—'}
                                        {priorDeduction > 0 && (
                                          <span className="block text-[10px] text-slate-500">
                                            Prior: {formatEtb(priorDeduction)}
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                        {isFinance && batch.status === 'authorized' && (
                          <div className="mt-4 border-t border-slate-200 pt-4">
                            <PayrollDateSummary
                              effectiveDate={batch.effective_date}
                              payrollPeriod={batch.payroll_period}
                              t={t}
                              readOnly
                            />
                            <form
                              onSubmit={(event) => handleReturnOrder(event, batch)}
                              className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3"
                            >
                              <label className="min-w-[220px] flex-1 text-xs font-semibold text-slate-700">
                                Return to Chairperson
                                <textarea
                                  required
                                  maxLength={500}
                                  rows={2}
                                  value={returnReasons[batch.batch_id] || ''}
                                  onChange={(event) => setReturnReasons((current) => ({
                                    ...current,
                                    [batch.batch_id]: event.target.value,
                                  }))}
                                  placeholder="Explain why this order needs correction, such as the wrong payroll period."
                                  className="mt-1 block w-full rounded border border-slate-300 px-2.5 py-2 text-sm"
                                />
                              </label>
                              <button
                                type="submit"
                                disabled={returningBatchId !== null || !returnReasons[batch.batch_id]?.trim()}
                                className="rounded-lg border border-amber-400 bg-white px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {returningBatchId === batch.batch_id ? 'Returning order...' : 'Return to Chairperson'}
                              </button>
                            </form>
                            {!breakdownLoaded && (
                              <p role="alert" className="mb-3 text-sm text-amber-800">
                                The complete member breakdown has not loaded. Refresh payroll history before submitting bank proof.
                              </p>
                            )}
                            <form onSubmit={(event) => handleFinanceSubmit(event, batch)} className="flex flex-wrap items-end gap-3">
                              <label className="text-xs font-semibold text-slate-600">
                                {t('CBE Deposit Reference')}
                                <input
                                  required
                                  maxLength="200"
                                  value={financeForms[batch.batch_id]?.deposit_reference || ''}
                                  onChange={(event) => updateFinanceForm(batch.batch_id, 'deposit_reference', event.target.value)}
                                  className="mt-1 block w-48 rounded border border-slate-300 px-2.5 py-2 text-sm"
                                />
                              </label>
                              <label className="text-xs font-semibold text-slate-600">
                                {t('Actual CBE Deposit Date')}
                                <input
                                  required
                                  type="date"
                                  min={batch.effective_date || undefined}
                                  value={financeForms[batch.batch_id]?.deposit_date ?? batch.effective_date ?? ''}
                                  onChange={(event) => updateFinanceForm(batch.batch_id, 'deposit_date', event.target.value)}
                                  aria-invalid={Boolean(
                                    batch.effective_date
                                    && (financeForms[batch.batch_id]?.deposit_date ?? batch.effective_date)
                                    && (financeForms[batch.batch_id]?.deposit_date ?? batch.effective_date) < batch.effective_date
                                  )}
                                  className={`mt-1 block rounded border px-2.5 py-2 text-sm ${
                                    batch.effective_date
                                    && (financeForms[batch.batch_id]?.deposit_date ?? batch.effective_date) < batch.effective_date
                                      ? 'border-red-500'
                                      : 'border-slate-300'
                                  }`}
                                />
                                <span className="mt-1 block max-w-56 text-xs font-normal text-slate-500">
                                  {t('The bank deposit date is separate from the locked Chairperson effective date.')}
                                </span>
                                {batch.effective_date
                                  && (financeForms[batch.batch_id]?.deposit_date ?? batch.effective_date) < batch.effective_date
                                  && (
                                    <span role="alert" className="mt-1 block max-w-48 text-xs font-semibold text-red-700">
                                      {t('Deposit Date cannot be before the locked Chairperson effective date ({{date}}).', {
                                        date: batch.effective_date,
                                      })}
                                    </span>
                                  )}
                              </label>
                              <button
                                type="submit"
                                disabled={financeSubmittingId !== null || !breakdownLoaded || memberRows.length === 0}
                                className="rounded bg-blue-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {financeSubmittingId === batch.batch_id
                                  ? t('Submitting…')
                                  : t('Submit Deduction Breakdown & Bank Proof for Approval')}
                              </button>
                              <p className="w-full text-xs text-slate-500">
                                {t('The breakdown above is included with the system-generated bank deposit proof. Passbooks update after Accountant approval.')}
                              </p>
                            </form>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
                </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {selectedPeriod && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-bold text-slate-800">
              {t('MAU Payroll Deduction Sheet')} — {selectedPeriod}
            </h3>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => exportPayrollSheet(sheetRows, selectedPeriod, settings)}
                disabled={sheetRows.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Download size={14} /> {isFinance ? 'Export Bank Payroll Sheet' : t('Export CSV')}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Printer size={14} /> {isFinance ? 'Print Bank Payroll Sheet' : t('Print Sheet')}
              </button>
            </div>
          </div>
          {selectedBatch && (
            <p className="mb-4 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
              Request type: <strong>{selectedBatch.deduction_type || 'Legacy payroll'}</strong>
              {selectedBatch.effective_date ? ` · Effective date: ${selectedBatch.effective_date}` : ''}
              {selectedBatch.status ? ` · Workflow status: ${selectedBatch.status}` : ''}
            </p>
          )}
          {sheetRows[0]?.batch_status && sheetRows[0].batch_status !== 'approved' && (
            <p className={`mb-4 rounded-lg px-3 py-2 text-sm font-medium ${
              ['authorized', 'submitted', 'submitted_awaiting_receipt'].includes(sheetRows[0].batch_status)
                ? 'bg-amber-50 text-amber-800'
                : 'bg-red-50 text-red-700'
            }`}>
              {sheetRows[0].batch_status === 'authorized'
                ? 'Chairperson-authorized deduction order; awaiting Finance submission and Accountant verification.'
                : ['submitted', 'submitted_awaiting_receipt'].includes(sheetRows[0].batch_status)
                  ? `Finance submitted deposit reference ${sheetRows[0].deposit_reference || '—'} dated ${sheetRows[0].deposit_date || '—'}; ${sheetRows[0].finance_posted_at ? 'member balances and treasury were already posted, awaiting Accountant receipt.' : 'member Passbooks and cooperative totals will be updated only after Accountant approval.'}`
                  : t('This payroll batch is {{status}}; no savings or loan balances have been updated.', { status: t(sheetRows[0].batch_status) })}
            </p>
          )}
          <PayrollSideBySideRows
            rows={sheetDisplayRows}
            loading={isFinance && previewLoading}
            emptyMessage={isFinance
              ? 'No active cooperative members were found for this payroll period.'
              : 'No member deduction details are available for this payroll batch.'}
          />
          {sheetRows.length > 0 && (
            <dl className="mt-4 grid gap-3 rounded-lg bg-slate-100 p-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
              <div><dt className="text-slate-500">Share deductions</dt><dd className="font-bold">{formatEtb(sheetSums.shares)}</dd></div>
              <div><dt className="text-slate-500">Regular saving deductions</dt><dd className="font-bold">{formatEtb(sheetSums.saving)}</dd></div>
              <div><dt className="text-slate-500">Loan repayments</dt><dd className="font-bold">{formatEtb(sheetSums.loan)}</dd></div>
              <div><dt className="text-slate-500">Total payroll deduction</dt><dd className="font-bold text-blue-900">{formatEtb(sheetSums.total)}</dd></div>
            </dl>
          )}
        </section>
      )}
    </div>
  );
}
