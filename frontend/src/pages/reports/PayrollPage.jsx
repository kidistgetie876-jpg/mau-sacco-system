import { useCallback, useEffect, useState } from 'react';
import { CalendarCheck, Download, Printer, RefreshCw } from 'lucide-react';
import api from '../../api/client';
import OfficialBankAccount from '../../components/OfficialBankAccount';
import OfficialReceipt from '../../components/OfficialReceipt';
import PayrollDepositProof from '../../components/PayrollDepositProof';
import { CALENDAR_MONTHS, getCurrentCalendarPeriod } from '../../utils/calendar';
import { useLanguage } from '../../i18n/useLanguage';

const formatEtb = (value) => Number(value || 0).toLocaleString(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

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
    ['No.', 'Member Name', 'Ledger / Member ID', 'Staff Category', 'Monthly Salary (ETB)', 'Regular Saving (ETB)', 'Loan Repayment (ETB)', 'Total Deduction (ETB)', 'Period'],
    ...rows.map((row, index) => [
      index + 1,
      row.full_name,
      row.ledger_no || row.member_code,
      row.staff_category,
      Number(row.monthly_salary || 0).toFixed(2),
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

export default function PayrollPage({ user, settings = [], onRefresh, onNotify }) {
  const { t } = useLanguage();
  const currentPeriod = getCurrentCalendarPeriod();
  const [batches, setBatches] = useState([]);
  const [selectedPeriod, setSelectedPeriod] = useState('');
  const [sheetRows, setSheetRows] = useState([]);
  const [monthName, setMonthName] = useState(currentPeriod.month_name);
  const [budgetYear, setBudgetYear] = useState(String(currentPeriod.budget_year));
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [financeSubmittingId, setFinanceSubmittingId] = useState(null);
  const [financeForms, setFinanceForms] = useState({});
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
  const canViewPayrollSalary = ['chairperson', 'finance', 'accountant', 'auditor'].includes(user.role);

  const loadBatches = useCallback(async (silent = false) => {
    try {
      const response = await api.get('/payroll');
      setBatches(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      if (!silent) onNotify('error', error.response?.data?.error || 'Failed to load payroll batches.');
    }
  }, [onNotify]);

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
      || !previewMatchesPeriod
      || !preview?.can_submit
      || !preview.rows?.length
    ) return;
    setSubmitting(true);
    const payrollPeriod = `${monthName}/${budgetYear}`;
    try {
      const response = await api.post('/payroll/process', {
        month_name: monthName,
        budget_year: Number(budgetYear),
      });
      onNotify('success', response.data.message);
      setPreview((current) => current
        ? { ...current, can_submit: false, existing_status: 'authorized' }
        : current);
      await Promise.all([loadBatches(), loadSheet(payrollPeriod)]);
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
    const form = financeForms[batch.batch_id] || {};
    const depositReference = String(form.deposit_reference || '').trim();
    const depositDate = String(form.deposit_date || '').trim();
    if (!depositReference || !depositDate) {
      onNotify('error', 'Enter the CBE bank deposit reference and date.');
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
  const previewMatchesPeriod = preview?.month_name === monthName
    && Number(preview?.budget_year) === Number(budgetYear);
  const existingStatus = previewMatchesPeriod ? preview?.existing_status : null;
  const sheetSums = sheetRows.reduce((sums, row) => ({
    saving: sums.saving + Number(row.saving_amount || 0),
    loan: sums.loan + Number(row.loan_repayment_amount || 0),
    total: sums.total + Number(row.total_amount || 0),
  }), { saving: 0, loan: 0, total: 0 });

  return (
    <div className="space-y-6">
      <OfficialBankAccount settings={settings} />
      {canAuthorize && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h3 className="mb-3 flex items-center gap-2 text-lg font-bold text-slate-800">
            <CalendarCheck size={20} className="text-blue-900" />
            {t('Monthly Payroll')}
          </h3>
          <form onSubmit={handleProcessPayroll} className="flex flex-wrap items-end gap-3">
            <label className="block text-xs font-semibold text-slate-600">
              {t('Payroll Month')}
              <select
                required
                value={monthName}
                onChange={(event) => setMonthName(event.target.value)}
                className="mt-1 block rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
              >
                {CALENDAR_MONTHS.map((month) => <option key={month} value={month}>{t(month)}</option>)}
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              {t('Budget Year')}
              <input
                required
                type="number"
                min="1"
                max="9999"
                step="1"
                value={budgetYear}
                onChange={(event) => setBudgetYear(event.target.value)}
                className="mt-1 block w-32 rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
              />
            </label>
            {canAuthorize && <button
              type="submit"
              disabled={
                previewLoading
                || submitting
                || !previewMatchesPeriod
                || !preview?.can_submit
                || previewRows.length === 0
              }
              className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? t('Authorizing…') : 'Authorize & Forward Monthly Deduction Order to Finance'}
            </button>}
          </form>

          <p className="mt-4 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">
            {t('The order is calculated from active members’ registered saving commitments and any scheduled loan deductions. Amounts cannot be edited.')}
          </p>
          {existingStatus && (
            <p
              role="alert"
              className="mt-3 rounded-lg border border-amber-400 bg-amber-100 px-4 py-3 text-sm font-bold text-amber-950"
            >
              {t('Payroll for {{period}} has already been {{status}}.', {
                period: `${t(monthName)} ${budgetYear}`,
                status: t(existingStatus),
              })}
            </p>
          )}

          <div className="mt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-slate-900">
                  {t('Payroll Preview')} — {monthName}/{budgetYear}
                </h4>
                <p className="text-xs text-slate-500">
                  {previewRows.length} {t('members')} · {t('Total')}: {formatEtb(preview?.grand_total)} ETB
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={previewRows.length === 0 || previewLoading}
                  onClick={() => exportPayrollSheet(previewRows, `${monthName}-${budgetYear}`, settings)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Download size={14} /> {isFinance ? 'Export Bank Payroll Sheet' : t('Export CSV')}
                </button>
                <button
                  type="button"
                  disabled={previewRows.length === 0 || previewLoading}
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
                >
                  <Printer size={14} /> {isFinance ? 'Print Bank Payroll Sheet' : t('Print Payroll Sheet')}
                </button>
              </div>
            </div>
            {selectedBatch && (
              <p className="mb-4 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
                Workflow status: <strong>{selectedBatch.status}</strong>
                {selectedBatch.deposit_reference ? ` · CBE reference: ${selectedBatch.deposit_reference}` : ''}
                {selectedBatch.deposit_date ? ` · Deposit date: ${selectedBatch.deposit_date}` : ''}
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">{t('Member Name')}</th>
                    <th className="px-3 py-2">{t('Ledger / Member ID')}</th>
                    <th className="px-3 py-2">{t('Staff Category')}</th>
                    <th className="px-3 py-2">{t('Monthly Salary')}</th>
                    <th className="px-3 py-2">{t('Regular Saving (ቁጠባ)')}</th>
                    <th className="px-3 py-2">{t('Loan Repayment')}</th>
                    <th className="px-3 py-2">{t('Total Deduction')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {previewLoading ? (
                    <tr><td colSpan="8" className="px-4 py-6 text-center text-slate-500">{t('Loading payroll preview…')}</td></tr>
                  ) : previewRows.length === 0 ? (
                    <tr><td colSpan="8" className="px-4 py-6 text-center text-slate-500">{t('No active members have a payroll deduction for this period.')}</td></tr>
                  ) : previewRows.map((row, index) => (
                    <tr key={row.member_id}>
                      <td className="px-3 py-2">{index + 1}</td>
                      <td className="px-3 py-2 font-medium">{row.full_name}</td>
                      <td className="px-3 py-2">{row.ledger_no || row.member_code}</td>
                      <td className="px-3 py-2 capitalize">{row.staff_category}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{formatEtb(row.monthly_salary)}</td>
                      <td className="px-3 py-2">{formatEtb(row.saving_amount)}</td>
                      <td className="px-3 py-2">{formatEtb(row.loan_repayment_amount)}</td>
                      <td className="px-3 py-2 font-bold text-blue-900">{formatEtb(row.total_amount)}</td>
                    </tr>
                  ))}
                </tbody>
                {previewRows.length > 0 && (
                  <tfoot className="bg-slate-100 font-bold">
                    <tr>
                      <td colSpan="4" className="px-3 py-2.5 text-right">{t('Grand Total')}:</td>
                      <td className="px-3 py-2.5">{formatEtb(preview?.total_saving)} ETB</td>
                      <td className="px-3 py-2.5">{formatEtb(preview?.total_loan)} ETB</td>
                      <td className="px-3 py-2.5 text-blue-900">{formatEtb(preview?.grand_total)} ETB</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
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
                <h2 className="text-lg font-bold text-slate-900">Official Receipts · {receiptBatch.payroll_period}</h2>
                <p className="text-sm text-slate-600">Accountant-issued proof of reconciled payroll deposits.</p>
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
            {isFinance ? 'Chairperson Authorized Payroll Orders & History' : t('Processed Monthly Payroll Batches')}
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
                <th className="px-3 py-3">{t('Total Savings (ቁጠባ)')}</th>
                <th className="px-3 py-3">{t('Total Loan Repay (ብ/ተመላሽ)')}</th>
                <th className="px-3 py-3">{t('Grand Total (ድምር)')}</th>
                <th className="px-3 py-3">{t('Action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {batches.length === 0 ? (
                <tr><td colSpan="7" className="px-4 py-6 text-center text-slate-400">{t('No monthly payroll processed yet.')}</td></tr>
              ) : batches.map((batch) => (
                <tr key={batch.batch_id || batch.payroll_period}>
                  <td className="px-3 py-3 font-semibold">{batch.payroll_period}</td>
                  <td className="px-3 py-3">
                    <span className={`rounded-full px-2 py-1 text-xs font-semibold ${
                      batch.status === 'rejected'
                          ? 'bg-red-100 text-red-700'
                          : ['approved', 'reconciled_receipt_issued'].includes(batch.status)
                            ? 'bg-emerald-100 text-emerald-800'
                            : batch.status === 'authorized'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-amber-100 text-amber-800'
                    }`}>
                      {t(batch.status || 'approved')}
                    </span>
                  </td>
                  <td className="px-3 py-3">{batch.member_count}</td>
                  <td className="px-3 py-3">{formatEtb(batch.total_saving)} ETB</td>
                  <td className="px-3 py-3">{formatEtb(batch.total_loan)} ETB</td>
                  <td className="px-3 py-3 font-bold text-blue-900">{formatEtb(batch.grand_total)} ETB</td>
                  <td className="px-3 py-3">
                    <div className="flex min-w-[300px] flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => loadSheet(batch.payroll_period, batch.batch_id, batch)}
                        className="cursor-pointer rounded bg-slate-100 px-3 py-1.5 text-xs font-semibold hover:bg-slate-200"
                      >
                        {batch.status === 'authorized' ? 'View Deduction Order' : t('View Sheet')}
                      </button>
                      {isFinance && batch.status === 'authorized' && (
                        <form onSubmit={(event) => handleFinanceSubmit(event, batch)} className="flex flex-wrap items-end gap-2">
                          <label className="text-[11px] font-semibold text-slate-600">
                            {t('CBE Deposit Reference')}
                            <input
                              required
                              maxLength="200"
                              value={financeForms[batch.batch_id]?.deposit_reference || ''}
                              onChange={(event) => updateFinanceForm(batch.batch_id, 'deposit_reference', event.target.value)}
                              className="mt-1 block w-40 rounded border border-slate-300 px-2 py-1.5 text-xs"
                            />
                          </label>
                          <label className="text-[11px] font-semibold text-slate-600">
                            {t('Deposit Date')}
                            <input
                              required
                              type="date"
                              value={financeForms[batch.batch_id]?.deposit_date || ''}
                              onChange={(event) => updateFinanceForm(batch.batch_id, 'deposit_date', event.target.value)}
                              className="mt-1 block rounded border border-slate-300 px-2 py-1.5 text-xs"
                            />
                          </label>
                          <button
                            type="submit"
                            disabled={financeSubmittingId !== null}
                            className="rounded bg-blue-900 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                          >
                            {financeSubmittingId === batch.batch_id
                              ? t('Submitting…')
                              : t('Submit Deducted Member Breakdown & Bank Proof')}
                          </button>
                          <p className="w-full text-xs text-slate-500">
                            {t('A system-generated bank deposit proof slip will be attached automatically.')}
                          </p>
                        </form>
                      )}
                      {isFinance && ['submitted', 'submitted_awaiting_receipt'].includes(batch.status) && (
                        <>
                          <span className="text-xs text-slate-600">
                            {t('Bank proof submitted; awaiting Accountant receipt')} · {batch.deposit_reference || t('Reference pending')} · {batch.deposit_date || ''}
                          </span>
                          {batch.status === 'submitted_awaiting_receipt' && (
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
                              {t('View Bank Deposit Proof')}
                            </button>
                          )}
                        </>
                      )}
                      {isFinance && ['approved', 'reconciled_receipt_issued'].includes(batch.status) && batch.batch_id && (
                        <>
                          {batch.deposit_proof_type === 'system_generated' && (
                            <button
                              type="button"
                              onClick={() => setProofBatch(batch)}
                              className="rounded border border-blue-300 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50"
                            >
                              {t('View Bank Deposit Proof')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleViewReceipts(batch)}
                            disabled={receiptsLoading}
                            className="rounded border border-emerald-300 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                          >
                            {receiptsLoading
                              ? t('Loading receipt…')
                              : `${t('Official Receipt')}${batch.official_receipt_no ? ` ${batch.official_receipt_no}` : ''} / ${t('Download')}`}
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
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
          {sheetRows[0]?.batch_status && sheetRows[0].batch_status !== 'approved' && (
            <p className={`mb-4 rounded-lg px-3 py-2 text-sm font-medium ${
              ['authorized', 'submitted', 'submitted_awaiting_receipt'].includes(sheetRows[0].batch_status)
                ? 'bg-amber-50 text-amber-800'
                : 'bg-red-50 text-red-700'
            }`}>
              {sheetRows[0].batch_status === 'authorized'
                ? 'Chairperson-authorized deduction order; awaiting Finance submission and Accountant verification.'
                : ['submitted', 'submitted_awaiting_receipt'].includes(sheetRows[0].batch_status)
                  ? `Finance submitted deposit reference ${sheetRows[0].deposit_reference || '—'} dated ${sheetRows[0].deposit_date || '—'}; ${sheetRows[0].finance_posted_at ? 'member balances and treasury were posted, awaiting Accountant receipt.' : 'awaiting Accountant verification.'}`
                  : t('This payroll batch is {{status}}; no savings or loan balances have been updated.', { status: t(sheetRows[0].batch_status) })}
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2">No.</th>
                  <th className="px-3 py-2">{t('Member Name')}</th>
                  <th className="px-3 py-2">{t('Ledger / Member ID')}</th>
                  <th className="px-3 py-2">{t('Staff Category')}</th>
                  {canViewPayrollSalary && <th className="px-3 py-2">{t('Monthly Salary')}</th>}
                  <th className="px-3 py-2">Regular Saving</th>
                  <th className="px-3 py-2">Loan Repayment</th>
                  <th className="px-3 py-2">{t('Total Deduction')}</th>
                  <th className="px-3 py-2">{t('Period')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {sheetRows.map((row, index) => (
                  <tr key={row.id || row.member_id}>
                    <td className="px-3 py-2">{index + 1}</td>
                    <td className="px-3 py-2 font-medium">{row.full_name}</td>
                    <td className="px-3 py-2">{row.ledger_no || row.member_code}</td>
                    <td className="px-3 py-2 capitalize">{row.staff_category}</td>
                    {canViewPayrollSalary && <td className="px-3 py-2 whitespace-nowrap">{formatEtb(row.monthly_salary)}</td>}
                    <td className="px-3 py-2">{formatEtb(row.saving_amount)}</td>
                    <td className="px-3 py-2">{formatEtb(row.loan_repayment_amount)}</td>
                    <td className="px-3 py-2 font-bold text-blue-900">{formatEtb(row.total_amount)}</td>
                    <td className="px-3 py-2 text-slate-500">{row.remarks}</td>
                  </tr>
                ))}
              </tbody>
              {sheetRows.length > 0 && (
                <tfoot className="bg-slate-100 font-bold">
                  <tr>
                    <td colSpan="4" className="px-3 py-2.5 text-right">{t('Grand Total')}:</td>
                    <td className="px-3 py-2.5">{formatEtb(sheetSums.saving)} ETB</td>
                    <td className="px-3 py-2.5">{formatEtb(sheetSums.loan)} ETB</td>
                    <td className="px-3 py-2.5 text-blue-900">{formatEtb(sheetSums.total)} ETB</td>
                    <td></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
