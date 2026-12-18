import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eye, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import api from '../../api/client';
import OfficialBankAccount from '../../components/OfficialBankAccount';
import PayrollDepositProof from '../../components/PayrollDepositProof';
import SystemBankSlipReceipt from '../../components/SystemBankSlipReceipt';
import NonRegularSavingDepositReview from '../../components/NonRegularSavingDepositReview';
import { useLanguage } from '../../i18n/useLanguage';
import { formatCurrency, formatEthiopianTimestamp, getCurrencyUnit } from '../../utils/ethiopianAccounting';

const SYSTEM_REFERENCE_RE = /^CBE-REF-\d{8}-\d{4}$/;

const formatPayrollDeductionType = (value) => ({
  share: 'Share',
  saving: 'Regular Saving',
  both: 'Share + Regular Saving',
  loan_repayment: 'Loan Repayment',
}[value] || 'Legacy payroll');

const formatEtb = (value) => formatCurrency(value);

const formatDate = (value) => formatEthiopianTimestamp(value);

const isValidSystemSlip = (slip) => (
  slip
  && Number.isInteger(Number(slip.id))
  && Number(slip.id) > 0
  && SYSTEM_REFERENCE_RE.test(String(slip.system_reference || ''))
  && ['deposit', 'withdrawal'].includes(slip.transaction_type)
  && Boolean(String(slip.member_code || '').trim())
  && Boolean(String(slip.member_name || '').trim())
  && Number.isFinite(Number(slip.expected_amount))
  && Number(slip.expected_amount) > 0
);

export default function AccountantBankSlipsPage({ settings = [], onNavigate, onNotify, onRefresh }) {
  const { t } = useLanguage();
  const [slips, setSlips] = useState([]);
  const [payrollBatches, setPayrollBatches] = useState([]);
  const [payrollItems, setPayrollItems] = useState([]);
  const [payrollItemsByBatch, setPayrollItemsByBatch] = useState({});
  const [payrollItemsLoadingByBatch, setPayrollItemsLoadingByBatch] = useState({});
  const [payrollItemsErrorsByBatch, setPayrollItemsErrorsByBatch] = useState({});
  const [payrollFormsByBatch, setPayrollFormsByBatch] = useState({});
  const [selectedSlip, setSelectedSlip] = useState(null);
  const [selectedPayrollBatch, setSelectedPayrollBatch] = useState(null);
  const [form, setForm] = useState({
    verified_amount: '',
    bank_reference: '',
    rejection_note: '',
  });
  const [payrollForm, setPayrollForm] = useState({
    verified_amount: '',
    bank_reference: '',
    rejection_reason: '',
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [payrollSubmitting, setPayrollSubmitting] = useState(false);
  const [payrollItemsLoading, setPayrollItemsLoading] = useState(false);
  const [payrollItemsError, setPayrollItemsError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [documentPreview, setDocumentPreview] = useState(null);
  const [systemSlipPreview, setSystemSlipPreview] = useState(null);
  const requestInFlight = useRef(false);
  const payrollDetailsRequest = useRef(0);

  useEffect(() => () => {
    if (documentPreview?.url) URL.revokeObjectURL(documentPreview.url);
  }, [documentPreview]);

  const loadSlips = useCallback(async (isRefresh = false, silent = false) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setLoadError('');
    try {
      const [response, payrollResponse] = await Promise.all([
        api.get('/savings/bank-slips/inbox'),
        api.get('/payroll/pending-approval-batches'),
      ]);
      setSlips(Array.isArray(response.data) ? response.data.filter(isValidSystemSlip) : []);
      const nextPayrollBatches = Array.isArray(payrollResponse.data) ? payrollResponse.data.filter(Boolean) : [];
      setPayrollBatches(nextPayrollBatches);

      await Promise.all(nextPayrollBatches.map(async (batch) => {
        const batchId = batch.batch_id;
        setPayrollItemsLoadingByBatch((current) => ({ ...current, [batchId]: true }));
        setPayrollItemsErrorsByBatch((current) => {
          const next = { ...current };
          delete next[batchId];
          return next;
        });
        try {
          const detailsResponse = await api.get('/payroll', {
            params: { period: batch.payroll_period, batch_id: batchId },
          });
          setPayrollItemsByBatch((current) => ({
            ...current,
            [batchId]: Array.isArray(detailsResponse.data) ? detailsResponse.data : [],
          }));
        } catch (error) {
          const message = error.response?.data?.error || 'Could not load this payroll deduction breakdown.';
          setPayrollItemsErrorsByBatch((current) => ({ ...current, [batchId]: message }));
        } finally {
          setPayrollItemsLoadingByBatch((current) => ({ ...current, [batchId]: false }));
        }
      }));
    } catch (error) {
      const message = error.response?.data?.error || 'Could not load member bank slips.';
      setLoadError(message);
      if (!silent) onNotify('error', message);
    } finally {
      requestInFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadSlips();
    const intervalId = window.setInterval(() => {
      void loadSlips(true, true);
    }, 5000);
    return () => window.clearInterval(intervalId);
  }, [loadSlips]);

  const selectSlip = (slip) => {
    setSelectedPayrollBatch(null);
    setSelectedSlip(slip);
    setForm({
      verified_amount: '',
      bank_reference: slip.deposit_reference || '',
      rejection_note: '',
    });
  };

  const closeSelection = () => {
    setSelectedSlip(null);
    setForm({ verified_amount: '', bank_reference: '', rejection_note: '' });
  };

  const selectPayrollBatch = async (batch) => {
    const requestId = ++payrollDetailsRequest.current;
    setSelectedSlip(null);
    setSelectedPayrollBatch(batch);
    setPayrollItems([]);
    setPayrollItemsError('');
    setPayrollItemsLoading(true);
    setPayrollForm({ verified_amount: '', bank_reference: '', rejection_reason: '' });
    try {
      const response = await api.get('/payroll', {
        params: { period: batch.payroll_period, batch_id: batch.batch_id },
      });
      if (requestId === payrollDetailsRequest.current) {
        setPayrollItems(Array.isArray(response.data) ? response.data : []);
      }
    } catch (error) {
      if (requestId === payrollDetailsRequest.current) {
        const message = error.response?.data?.error || 'Could not load this payroll deduction breakdown.';
        setPayrollItemsError(message);
        onNotify('error', message);
      }
    } finally {
      if (requestId === payrollDetailsRequest.current) setPayrollItemsLoading(false);
    }
  };

  const closePayrollSelection = () => {
    payrollDetailsRequest.current += 1;
    setSelectedPayrollBatch(null);
    setPayrollItems([]);
    setPayrollItemsError('');
    setPayrollItemsLoading(false);
    setPayrollForm({ verified_amount: '', bank_reference: '', rejection_reason: '' });
  };

  const handleViewDocument = async (slip) => {
    try {
      const response = await api.get(`/savings/bank-slips/${slip.id}/document`, {
        responseType: 'blob',
      });
      setDocumentPreview({
        url: URL.createObjectURL(response.data),
        name: slip.bank_document_original_name || 'Uploaded bank document',
      });
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Could not load the uploaded bank document.');
    }
  };

  const handleVerify = async (event) => {
    event.preventDefault();
    if (!selectedSlip || submitting) return;
    const isShareCapitalSlip = selectedSlip.account_type === 'share';
    const amount = Number(form.verified_amount);
    if (!Number.isFinite(amount) || amount <= 0 || !form.bank_reference.trim()) {
      onNotify('error', 'Enter the amount and bank reference confirmed on the CBE statement.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await api.post(`/savings/bank-slips/${selectedSlip.id}/verify`, {
        verified_amount: amount,
        bank_reference: form.bank_reference.trim(),
      });
      const shareUpdateNotice = isShareCapitalSlip
        ? ' Member share count and share capital were updated immediately.'
        : '';
      onNotify('success', `${response.data.message}${shareUpdateNotice} The slip is ready in Official Vouchers.`);
      closeSelection();
      await loadSlips(true);
      if (isShareCapitalSlip && onRefresh) await onRefresh();
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to reconcile bank slip.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (!selectedSlip || submitting || !form.rejection_note.trim()) return;
    setSubmitting(true);
    try {
      await api.post(`/savings/bank-slips/${selectedSlip.id}/reject`, {
        note: form.rejection_note.trim(),
      });
      onNotify('success', 'Bank slip rejected.');
      closeSelection();
      await loadSlips(true);
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to reject bank slip.');
    } finally {
      setSubmitting(false);
    }
  };

  const updatePayrollForm = (batchId, field, value) => {
    setPayrollFormsByBatch((current) => ({
      ...current,
      [batchId]: {
        verified_amount: '',
        bank_reference: '',
        rejection_reason: '',
        ...current[batchId],
        [field]: value,
      },
    }));
  };

  const handlePayrollReview = async (event, decision, batch = null) => {
    event?.preventDefault();
    const reviewBatch = batch || selectedPayrollBatch;
    if (!reviewBatch || payrollSubmitting) return;
    const batchId = reviewBatch.batch_id;
    const batchItems = batch
      ? payrollItemsByBatch[batchId] || []
      : payrollItems;
    const batchItemsLoading = batch
      ? Boolean(payrollItemsLoadingByBatch[batchId])
      : payrollItemsLoading;
    const batchItemsError = batch
      ? payrollItemsErrorsByBatch[batchId] || ''
      : payrollItemsError;
    const batchForm = batch
      ? payrollFormsByBatch[batchId] || { verified_amount: '', bank_reference: '', rejection_reason: '' }
      : payrollForm;
    if (decision === 'approve' && (batchItemsLoading || batchItemsError || batchItems.length === 0)) {
      onNotify('error', 'Load the member salary and deduction breakdown before approving this payroll batch.');
      return;
    }

    const verifiedAmount = Number(batchForm.verified_amount);
    if (decision === 'approve') {
      if (!Number.isFinite(verifiedAmount) || verifiedAmount <= 0 || !batchForm.bank_reference.trim()) {
        onNotify('error', 'Enter the statement-confirmed amount and bank reference.');
        return;
      }
      if (Math.round(verifiedAmount * 100) !== Math.round(Number(reviewBatch.total_amount) * 100)) {
        onNotify('error', `The confirmed amount must match the payroll total of ${formatEtb(reviewBatch.total_amount)}.`);
        return;
      }
    } else if (!batchForm.rejection_reason.trim()) {
      onNotify('error', 'Enter a reason before rejecting this payroll batch.');
      return;
    }

    setPayrollSubmitting(true);
    try {
      const response = await api.post(`/payroll/${batchId}/review`, {
        decision,
        verified_amount: decision === 'approve' ? verifiedAmount : undefined,
        bank_reference: decision === 'approve' ? batchForm.bank_reference.trim() : undefined,
        rejection_reason: decision === 'reject' ? batchForm.rejection_reason.trim() : undefined,
      });
      if (decision === 'approve') {
        const receiptNumber = response.data.official_receipt?.voucher_no;
        const receiptCount = Array.isArray(response.data.vouchers) ? response.data.vouchers.length : 0;
        onNotify(
          'success',
          receiptNumber
            ? `${response.data.message} Accountant Official Receipt ${receiptNumber} is ready in payroll history and Official Vouchers.`
            : `${response.data.message} ${receiptCount} official receipt(s) issued.`
        );
      } else {
        onNotify('success', 'Payroll batch rejected.');
      }
      setPayrollBatches((current) => current.filter(
        (currentBatch) => currentBatch.batch_id !== batchId
      ));
      setPayrollItemsByBatch((current) => {
        const next = { ...current };
        delete next[batchId];
        return next;
      });
      setPayrollFormsByBatch((current) => {
        const next = { ...current };
        delete next[batchId];
        return next;
      });
      if (selectedPayrollBatch?.batch_id === batchId) closePayrollSelection();
      await loadSlips(true);
      if (decision === 'approve' && onRefresh) await onRefresh();
    } catch (error) {
      onNotify('error', error.response?.data?.error || `Failed to ${decision} payroll batch.`);
    } finally {
      setPayrollSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <NonRegularSavingDepositReview onNotify={onNotify} />
      <OfficialBankAccount settings={settings} />
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Bank Slip / Payroll Verification</h1>
          <p className="mt-1 text-sm text-slate-600">
            Reconcile member bank slips and verify submitted payroll batches against the bank statement.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadSlips(true)}
          disabled={refreshing || loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
          Refresh
        </button>
      </header>

      {loadError && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {loadError}
        </div>
      )}

      {selectedSlip && (
        <section className="rounded-xl border border-blue-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Reconcile selected bank slip</h2>
              <p className="mt-1 text-sm text-slate-600">
                Compare the system amount below with the official CBE statement before confirming.
              </p>
            </div>
            <button type="button" onClick={closeSelection} className="text-sm font-semibold text-slate-600 hover:text-slate-900">
              Close
            </button>
          </div>

          <dl className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-slate-500">Member</dt><dd className="font-semibold text-slate-900">{selectedSlip.member_name}</dd></div>
            <div><dt className="text-slate-500">Member ID</dt><dd className="font-semibold text-slate-900">{selectedSlip.member_code}</dd></div>
            <div><dt className="text-slate-500">Member Account No.</dt><dd className="font-semibold text-slate-900">{selectedSlip.account_no || 'Not on file'}</dd></div>
            <div><dt className="text-slate-500">Transaction</dt><dd className="font-semibold capitalize text-slate-900">{selectedSlip.transaction_type}</dd></div>
            <div><dt className="text-slate-500">System reference</dt><dd className="font-semibold text-slate-900">{selectedSlip.system_reference}</dd></div>
            <div><dt className="text-slate-500">System amount</dt><dd className="font-semibold text-blue-900">{formatEtb(selectedSlip.expected_amount)}</dd></div>
            <div><dt className="text-slate-500">Previous balance</dt><dd className="font-semibold text-slate-900">{formatEtb(selectedSlip.previous_balance)}</dd></div>
            <div><dt className="text-slate-500">Projected balance</dt><dd className="font-semibold text-slate-900">{formatEtb(selectedSlip.new_balance)}</dd></div>
            <div><dt className="text-slate-500">Submitted</dt><dd className="font-semibold text-slate-900">{formatDate(selectedSlip.submitted_at || selectedSlip.created_at)}</dd></div>
            <div><dt className="text-slate-500">Member CBE deposit reference</dt><dd className="break-all font-semibold text-slate-900">{selectedSlip.deposit_reference || 'Not provided on legacy slip'}</dd></div>
            <div><dt className="text-slate-500">Member deposit date</dt><dd className="font-semibold text-slate-900">{selectedSlip.deposit_date || '—'}</dd></div>
            <div className="sm:col-span-2 lg:col-span-4">
              <dt className="text-slate-500">System-generated slip reference</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                <span>{selectedSlip.system_reference} · {formatEtb(selectedSlip.expected_amount)}</span>
                <button
                  type="button"
                  onClick={() => setSystemSlipPreview(selectedSlip)}
                  className="inline-flex items-center gap-1 rounded-md border border-blue-300 px-2 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-50"
                >
                  <Eye size={14} />
                  View / Print system slip
                </button>
                {selectedSlip.bank_document_filename && (
                  <span className="text-xs font-normal text-slate-500">Legacy uploaded attachment:</span>
                )}
                {selectedSlip.bank_document_filename && (
                  <button
                    type="button"
                    onClick={() => handleViewDocument(selectedSlip)}
                    className="inline-flex items-center gap-1 rounded-md border border-blue-300 px-2 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-50"
                  >
                    <Eye size={14} />
                    View attachment
                  </button>
                )}
              </dd>
            </div>
          </dl>

          <form onSubmit={handleVerify} className="mt-5 grid gap-4 md:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">
              Amount confirmed on CBE statement ({getCurrencyUnit()})
              <input
                type="number"
                min="0.01"
                step="0.01"
                required
                value={form.verified_amount}
                onChange={(event) => setForm((current) => ({ ...current, verified_amount: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                placeholder="Enter reconciled amount"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Actual CBE bank reference
              <input
                type="text"
                maxLength={200}
                required
                value={form.bank_reference}
                onChange={(event) => setForm((current) => ({ ...current, bank_reference: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                placeholder="Enter reference from statement"
              />
            </label>
            <div className="flex flex-wrap gap-2 md:col-span-2">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <CheckCircle2 size={16} />
                {submitting ? 'Processing…' : 'Reconcile CBE Statement'}
              </button>
            </div>
          </form>

          <div className="mt-5 border-t border-slate-200 pt-4">
            <label className="block text-sm font-medium text-slate-700">
              Rejection reason
              <textarea
                rows="2"
                maxLength={500}
                value={form.rejection_note}
                onChange={(event) => setForm((current) => ({ ...current, rejection_note: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                placeholder="Required if the slip cannot be reconciled"
              />
            </label>
            <button
              type="button"
              onClick={handleReject}
              disabled={submitting || !form.rejection_note.trim()}
              className="mt-2 inline-flex items-center gap-2 rounded-lg border border-rose-300 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              <XCircle size={16} />
              Reject slip
            </button>
          </div>
        </section>
      )}

      {selectedPayrollBatch && (
        <section className="rounded-xl border border-blue-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{t('Inspect and verify monthly payroll deposit')}</h2>
              <p className="mt-1 text-sm text-slate-600">
                {selectedPayrollBatch.finance_posted_at
                  ? t("Compare Finance's deposit proof with the bank statement. Member savings and treasury were posted on Finance submission; verification will not post them again.")
                  : t('Compare Finance’s submitted deduction breakdown and deposit proof with the bank statement. Approval confirms the deposit in Treasury and posts the payroll deductions to member Passbooks once; rejection leaves balances unchanged.')}
              </p>
            </div>
            <button type="button" onClick={closePayrollSelection} className="text-sm font-semibold text-slate-600 hover:text-slate-900">
              Close
            </button>
          </div>
          <dl className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-slate-500">Payroll period</dt><dd className="font-semibold text-slate-900">{selectedPayrollBatch.payroll_period}</dd></div>
            <div><dt className="text-slate-500">Salary deduction type</dt><dd className="font-semibold capitalize text-slate-900">{selectedPayrollBatch.deduction_type || 'Legacy payroll'}</dd></div>
            <div><dt className="text-slate-500">Effective deduction date</dt><dd className="font-semibold text-slate-900">{selectedPayrollBatch.effective_date || '—'}</dd></div>
            <div><dt className="text-slate-500">Members</dt><dd className="font-semibold text-slate-900">{selectedPayrollBatch.member_count}</dd></div>
            <div><dt className="text-slate-500">Expected batch total</dt><dd className="font-semibold text-blue-900">{formatEtb(selectedPayrollBatch.total_amount)}</dd></div>
            <div><dt className="text-slate-500">Authorized by</dt><dd className="font-semibold text-slate-900">{selectedPayrollBatch.requested_by_name || '—'}</dd></div>
            <div><dt className="text-slate-500">Finance deposit reference</dt><dd className="font-semibold text-slate-900">{selectedPayrollBatch.deposit_reference || 'Legacy batch'}</dd></div>
            <div><dt className="text-slate-500">Finance deposit date</dt><dd className="font-semibold text-slate-900">{selectedPayrollBatch.deposit_date || '—'}</dd></div>
            <div><dt className="text-slate-500">Breakdown submitted by</dt><dd className="font-semibold text-slate-900">{selectedPayrollBatch.submitted_by_name || '—'}</dd></div>
          </dl>
          {selectedPayrollBatch.deposit_proof_type === 'system_generated' && (
            <div className="mt-4">
              <PayrollDepositProof batch={selectedPayrollBatch} settings={settings} />
            </div>
          )}
          <div className="mt-5">
            <h3 className="mb-2 font-semibold text-slate-900">Member salary and deduction breakdown</h3>
            {payrollItemsError && (
              <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                {payrollItemsError}
              </p>
            )}
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[1100px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-3">Member ID &amp; Full Name</th>
                    <th className="px-3 py-3 text-right">Monthly Salary ({getCurrencyUnit()})</th>
                    <th className="px-3 py-3 text-right">Share Deduction ({getCurrencyUnit()})</th>
                    <th className="px-3 py-3 text-right">Regular Saving Deduction ({getCurrencyUnit()})</th>
                    <th className="px-3 py-3 text-right">Loan Repayment ({getCurrencyUnit()})</th>
                    <th className="px-3 py-3 text-right">Total Deduction ({getCurrencyUnit()})</th>
                    <th className="px-3 py-3 text-right">Net Salary After Deduction ({getCurrencyUnit()})</th>
                    <th className="px-3 py-3">Status / Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payrollItemsLoading ? (
                    <tr><td colSpan="8" className="px-3 py-6 text-center text-slate-500">Loading member deductions…</td></tr>
                  ) : payrollItems.length === 0 ? (
                    <tr><td colSpan="8" className="px-3 py-6 text-center text-slate-500">No member deduction details are available for this batch.</td></tr>
                  ) : payrollItems.map((item) => {
                    const parsedSalary = Number(item.monthly_salary);
                    const salary = item.monthly_salary !== null
                      && item.monthly_salary !== undefined
                      && item.monthly_salary !== ''
                      && Number.isFinite(parsedSalary)
                      ? parsedSalary
                      : null;
                    const total = Number(item.total_amount || 0);
                    const priorDeduction = Number(item.prior_period_deducted || 0);
                    return (
                      <tr key={item.member_id}>
                        <td className="px-3 py-3">
                          <span className="block font-semibold text-slate-900">{item.member_code || item.ledger_no || '—'}</span>
                          <span className="block text-xs text-slate-600">{item.full_name || '—'}</span>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">{salary === null ? '—' : formatEtb(salary)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatEtb(item.share_amount)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatEtb(item.saving_amount)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatEtb(item.loan_repayment_amount)}</td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatEtb(total)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {salary === null ? '—' : formatEtb(Math.max(0, salary - priorDeduction - total))}
                          {priorDeduction > 0 && (
                            <span className="block text-[10px] text-slate-500">
                              Prior: {formatEtb(priorDeduction)}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <span className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${
                            selectedPayrollBatch.finance_posted_at
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {selectedPayrollBatch.finance_posted_at
                              ? 'Already posted; deposit verification pending'
                              : 'Awaiting deposit approval and Passbook posting'}
                          </span>
                          <span className="mt-1 block text-xs text-slate-500">Batch actions apply to all listed members.</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <form onSubmit={(event) => handlePayrollReview(event, 'approve')} className="mt-5 grid gap-4 md:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">
              Bank statement amount confirmed by Accountant ({getCurrencyUnit()})
              <input
                type="number"
                min="0.01"
                step="0.01"
                required
                value={payrollForm.verified_amount}
                onChange={(event) => setPayrollForm((current) => ({ ...current, verified_amount: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                placeholder="Enter reconciled amount"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Bank statement reference confirmed by Accountant
              <input
                type="text"
                maxLength={200}
                required
                value={payrollForm.bank_reference}
                onChange={(event) => setPayrollForm((current) => ({ ...current, bank_reference: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                placeholder="Enter reference from statement"
              />
            </label>
            <div className="flex flex-wrap gap-2 md:col-span-2">
              <button
                type="submit"
                disabled={payrollSubmitting || payrollItemsLoading || Boolean(payrollItemsError) || payrollItems.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <CheckCircle2 size={16} />
                {payrollSubmitting
                  ? 'Processing…'
                  : selectedPayrollBatch.finance_posted_at
                    ? t('Confirm Deposit & Issue Official Receipt')
                    : t('Approve Deposit & Post Payroll to Passbooks')}
              </button>
            </div>
          </form>
          {!selectedPayrollBatch.finance_posted_at && (
          <div className="mt-5 border-t border-slate-200 pt-4">
            <label className="block text-sm font-medium text-slate-700">
              Rejection reason
              <textarea
                rows="2"
                maxLength={500}
                value={payrollForm.rejection_reason}
                onChange={(event) => setPayrollForm((current) => ({ ...current, rejection_reason: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                placeholder="Required if the payroll batch cannot be reconciled"
              />
            </label>
            <button
              type="button"
              onClick={(event) => handlePayrollReview(event, 'reject')}
              disabled={payrollSubmitting || !payrollForm.rejection_reason.trim()}
              className="mt-2 inline-flex items-center gap-2 rounded-lg border border-rose-300 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              <XCircle size={16} />
              Reject payroll batch
            </button>
          </div>
          )}
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-bold text-slate-900">Payroll Verification</h2>
            <p className="mt-1 text-xs text-slate-500">
              {payrollBatches.length} payroll batch(es) awaiting Accountant approval or receipt reconciliation
            </p>
          </div>
        </div>
        {payrollBatches.length === 0 ? (
          <p className="p-5 text-sm text-slate-500">No payroll batches are awaiting verification.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {payrollBatches.map((batch) => (
              <article key={batch.batch_id} className="p-5">
                <dl className="grid gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <div><dt className="text-slate-500">Period</dt><dd className="font-semibold text-slate-900">{batch.payroll_period}</dd></div>
                  <div><dt className="text-slate-500">Deduction Type</dt><dd className="font-semibold text-slate-900">{formatPayrollDeductionType(batch.deduction_type)}</dd></div>
                  <div><dt className="text-slate-500">Effective Date</dt><dd className="font-semibold text-slate-900">{batch.effective_date || '—'}</dd></div>
                  <div><dt className="text-slate-500">CBE Deposit Reference</dt><dd className="break-all font-semibold text-slate-900">{batch.deposit_reference || '—'}</dd></div>
                  <div><dt className="text-slate-500">Deposit Date</dt><dd className="font-semibold text-slate-900">{batch.deposit_date || '—'}</dd></div>
                  <div><dt className="text-slate-500">Official SACCO Deposit Account</dt><dd className="font-semibold text-slate-900">CBE 1000404831627</dd></div>
                  <div><dt className="text-slate-500">Authorized By</dt><dd className="font-semibold text-slate-900">Chairperson{batch.requested_by_name ? ` — ${batch.requested_by_name}` : ''}</dd></div>
                  <div><dt className="text-slate-500">Submitted By</dt><dd className="font-semibold text-slate-900">Finance{batch.submitted_by_name ? ` — ${batch.submitted_by_name}` : ''}</dd></div>
                  <div className="sm:col-span-2 lg:col-span-4"><dt className="text-slate-500">Grand Total</dt><dd className="text-lg font-bold text-blue-900">{formatEtb(batch.total_amount)}</dd></div>
                </dl>

                <div className="mt-4">
                  <h3 className="mb-2 font-semibold text-slate-900">Full Member Deduction Breakdown</h3>
                  {payrollItemsErrorsByBatch[batch.batch_id] && (
                    <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                      {payrollItemsErrorsByBatch[batch.batch_id]}
                    </p>
                  )}
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full min-w-[1050px] text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                        <tr>
                          <th className="px-3 py-3">Member ID &amp; Full Name</th>
                          <th className="px-3 py-3 text-right">Monthly Salary ({getCurrencyUnit()})</th>
                          <th className="px-3 py-3 text-right">Share Deduction ({getCurrencyUnit()})</th>
                          <th className="px-3 py-3 text-right">Regular Saving Deduction ({getCurrencyUnit()})</th>
                          <th className="px-3 py-3 text-right">Loan Repayment ({getCurrencyUnit()})</th>
                          <th className="px-3 py-3 text-right">Total Deducted ({getCurrencyUnit()})</th>
                          <th className="px-3 py-3 text-right">Remaining Salary ({getCurrencyUnit()})</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {payrollItemsLoadingByBatch[batch.batch_id] ? (
                          <tr><td colSpan="7" className="px-3 py-6 text-center text-slate-500">Loading member deductions…</td></tr>
                        ) : (payrollItemsByBatch[batch.batch_id] || []).length === 0 ? (
                          <tr><td colSpan="7" className="px-3 py-6 text-center text-slate-500">No member deduction details are available for this batch.</td></tr>
                        ) : (payrollItemsByBatch[batch.batch_id] || []).map((item) => {
                          const parsedSalary = Number(item.monthly_salary);
                          const salary = item.monthly_salary !== null
                            && item.monthly_salary !== undefined
                            && item.monthly_salary !== ''
                            && Number.isFinite(parsedSalary)
                            ? parsedSalary
                            : null;
                          const total = Number(item.total_amount || 0);
                          const priorDeduction = Number(item.prior_period_deducted || 0);
                          return (
                            <tr key={item.member_id}>
                              <td className="px-3 py-3">
                                <span className="block font-semibold text-slate-900">{item.member_code || item.ledger_no || '—'}</span>
                                <span className="block text-xs text-slate-600">{item.full_name || '—'}</span>
                              </td>
                              <td className="px-3 py-3 text-right tabular-nums">{salary === null ? '—' : formatEtb(salary)}</td>
                              <td className="px-3 py-3 text-right tabular-nums">{formatEtb(item.share_amount)}</td>
                              <td className="px-3 py-3 text-right tabular-nums">{formatEtb(item.saving_amount)}</td>
                              <td className="px-3 py-3 text-right tabular-nums">{formatEtb(item.loan_repayment_amount)}</td>
                              <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatEtb(total)}</td>
                              <td className="px-3 py-3 text-right tabular-nums">
                                {salary === null ? '—' : formatEtb(Math.max(0, salary - priorDeduction - total))}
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
                </div>

                <form
                  onSubmit={(event) => handlePayrollReview(event, 'approve', batch)}
                  className="mt-5 grid gap-4 md:grid-cols-2"
                >
                  <label className="text-sm font-medium text-slate-700">
                    Bank statement amount confirmed by Accountant ({getCurrencyUnit()})
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                      value={payrollFormsByBatch[batch.batch_id]?.verified_amount || ''}
                      onChange={(event) => updatePayrollForm(batch.batch_id, 'verified_amount', event.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                      placeholder="Enter reconciled amount"
                    />
                  </label>
                  <label className="text-sm font-medium text-slate-700">
                    Bank statement reference confirmed by Accountant
                    <input
                      type="text"
                      maxLength={200}
                      required
                      value={payrollFormsByBatch[batch.batch_id]?.bank_reference || ''}
                      onChange={(event) => updatePayrollForm(batch.batch_id, 'bank_reference', event.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                      placeholder="Enter reference from statement"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2 md:col-span-2">
                    <button
                      type="submit"
                      disabled={
                        payrollSubmitting
                        || payrollItemsLoadingByBatch[batch.batch_id]
                        || Boolean(payrollItemsErrorsByBatch[batch.batch_id])
                        || (payrollItemsByBatch[batch.batch_id] || []).length === 0
                      }
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <CheckCircle2 size={16} />
                      {payrollSubmitting
                        ? 'Processing…'
                        : batch.finance_posted_at
                          ? 'Confirm Deposit & Issue Official Receipt'
                          : 'Approve Deposit & Post Payroll to Passbooks'}
                    </button>
                  </div>
                </form>

                {!batch.finance_posted_at && (
                  <div className="mt-5 border-t border-slate-200 pt-4">
                    <label className="block text-sm font-medium text-slate-700">
                      Rejection reason
                      <textarea
                        rows="2"
                        maxLength={500}
                        value={payrollFormsByBatch[batch.batch_id]?.rejection_reason || ''}
                        onChange={(event) => updatePayrollForm(batch.batch_id, 'rejection_reason', event.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                        placeholder="Required if the payroll batch cannot be reconciled"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={(event) => handlePayrollReview(event, 'reject', batch)}
                      disabled={payrollSubmitting || !(payrollFormsByBatch[batch.batch_id]?.rejection_reason || '').trim()}
                      className="mt-2 inline-flex items-center gap-2 rounded-lg border border-rose-300 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <XCircle size={16} />
                      Reject payroll batch
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-bold text-slate-900">Member Bank Slips</h2>
            <p className="mt-1 text-xs text-slate-500">{slips.length} valid system slip(s)</p>
          </div>
        </div>
        {loading ? (
          <p className="p-5 text-sm text-slate-500">Loading bank slips…</p>
        ) : slips.length === 0 ? (
          <div className="p-8 text-center">
            <ShieldAlert className="mx-auto text-slate-400" size={28} />
            <p className="mt-2 text-sm font-medium text-slate-700">No valid member bank slips are available.</p>
            <p className="mt-1 text-xs text-slate-500">Incomplete or legacy records are excluded from this verification queue.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {slips.map((slip) => (
              <article key={slip.id} className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div><p className="text-xs text-slate-500">Member</p><p className="font-semibold text-slate-900">{slip.member_name}</p><p className="text-xs text-slate-500">{slip.member_code} · Member account {slip.account_no || 'Not on file'}</p></div>
                  <div><p className="text-xs text-slate-500">Transaction / reference</p><p className="font-semibold capitalize text-slate-900">{slip.transaction_type}</p><p className="text-xs text-slate-500">{slip.system_reference}</p></div>
                  <div><p className="text-xs text-slate-500">System amount</p><p className="font-bold text-blue-900">{formatEtb(slip.expected_amount)}</p><p className="text-xs text-slate-500">{slip.account_type?.replace(/_/g, ' ') || '—'}</p></div>
                  <div>
                    <p className="text-xs text-slate-500">Submitted</p>
                    <p className="font-medium text-slate-900">{formatDate(slip.submitted_at || slip.created_at)}</p>
                    {slip.deposit_reference && <p className="mt-1 break-all text-xs text-blue-800">Member reference: {slip.deposit_reference}</p>}
                    {slip.deposit_date && <p className="text-xs text-slate-500">Deposit date: {slip.deposit_date}</p>}
                    <p className="text-xs text-slate-500">Previous balance: {formatEtb(slip.previous_balance)}</p>
                    <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                      ['submitted', 'submitted_for_verification'].includes(slip.status)
                        ? 'bg-amber-100 text-amber-800'
                        : slip.status === 'verified'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-700'
                    }`}>
                      {slip.status}
                    </span>
                    {slip.bank_reference && (
                      <p className="text-xs text-emerald-700">
                        {slip.status === 'verified' ? `Reconciled: ${formatEtb(slip.amount)} · ` : 'Bank reference: '}
                        {slip.bank_reference}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSystemSlipPreview(slip)}
                    className="inline-flex items-center gap-2 rounded-lg border border-blue-300 px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50"
                  >
                    <Eye size={16} />
                    View system slip
                  </button>
                  {slip.bank_document_filename && (
                    <button
                      type="button"
                      onClick={() => handleViewDocument(slip)}
                      className="inline-flex items-center gap-2 rounded-lg border border-sky-300 px-3 py-2 text-sm font-semibold text-sky-800 hover:bg-sky-50"
                    >
                      <Eye size={16} />
                      View bank slip
                    </button>
                  )}
                  {['submitted', 'submitted_for_verification'].includes(slip.status) && slip.transaction_type === 'deposit' ? (
                    <button
                      type="button"
                      onClick={() => selectSlip(slip)}
                      className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                    >
                      Reconcile CBE Statement
                    </button>
                  ) : ['submitted', 'submitted_for_verification'].includes(slip.status) ? (
                    <span className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-medium text-slate-600">
                      Not eligible for deposit reconciliation
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onNavigate?.('accountant_vouchers')}
                      className="rounded-lg border border-blue-300 px-4 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50"
                    >
                      View Official Vouchers
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      {documentPreview && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Uploaded bank document"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDocumentPreview(null);
          }}
        >
          <section className="max-h-[90vh] w-full max-w-4xl overflow-auto rounded-xl bg-white p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="font-semibold text-slate-900">{documentPreview.name}</h2>
              <button
                type="button"
                onClick={() => setDocumentPreview(null)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
            <img src={documentPreview.url} alt="Uploaded official bank deposit slip" className="mx-auto max-h-[75vh] max-w-full object-contain" />
          </section>
        </div>
      )}
      {systemSlipPreview && (
        <div
          className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-slate-950/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="System-generated bank slip"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSystemSlipPreview(null);
          }}
        >
          <div className="w-full max-w-3xl">
            <SystemBankSlipReceipt
              slip={systemSlipPreview}
              settings={settings}
              onClose={() => setSystemSlipPreview(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
