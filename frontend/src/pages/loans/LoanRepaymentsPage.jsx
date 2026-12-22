import { useCallback, useEffect, useState } from 'react';
import { Banknote, Check, Clock3, ReceiptText } from 'lucide-react';
import api from '../../api/client';
import { useLanguage } from '../../i18n/useLanguage';
import { formatCurrency, formatEthiopianDate } from '../../utils/ethiopianAccounting';

function formatAmount(value) {
  return formatCurrency(value);
}

function getInstallmentStatus(row) {
  if (row.transfer_status === 'pending_accountant') return 'Awaiting Accountant';
  if (Number(row.is_paid) === 1) {
    return 'Paid';
  }
  return new Date(`${row.due_date}T23:59:59`) < new Date() ? 'Overdue' : 'Scheduled';
}

export default function LoanRepaymentsPage({ user, onNotify, onRefresh }) {
  const { t } = useLanguage();
  const [schedules, setSchedules] = useState([]);
  const [repayments, setRepayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [transferReferences, setTransferReferences] = useState({});
  const [earlyPayments, setEarlyPayments] = useState({});
  const [submittingId, setSubmittingId] = useState(null);
  const isFinance = user.role === 'finance';
  const isAccountant = user.role === 'accountant';
  const canSubmitEarlyPayment = ['member', 'finance', 'accountant'].includes(user.role);

  const loadRepayments = useCallback(async () => {
    try {
      const [scheduleResponse, repaymentResponse] = await Promise.all([
        api.get('/loans/repayment-schedules'),
        api.get('/loans/repayment-transactions'),
      ]);
      setSchedules(scheduleResponse.data);
      setRepayments(repaymentResponse.data);
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Could not load repayment schedules.'));
    } finally {
      setLoading(false);
    }
  }, [onNotify, t]);

  useEffect(() => {
    loadRepayments();
  }, [loadRepayments]);

  const loans = [...new Map(schedules.map((row) => [Number(row.loan_id), {
    id: Number(row.loan_id),
    loan_code: row.loan_code,
    loan_status: row.loan_status,
    loan_type: row.loan_type,
    monthly_installment: row.monthly_installment,
    remaining_balance: row.loan_remaining_balance,
    disbursed_at: row.disbursed_at,
    disbursement_ref: row.disbursement_ref,
    member_id: row.member_id,
    full_name: row.full_name,
    member_code: row.member_code,
  }])).values()];
  const pendingTransfers = repayments.filter((record) => record.transfer_status === 'pending_accountant');

  const recordInstallment = async (loanId) => {
    setSubmittingId(loanId);
    try {
      const response = await api.post(`/loans/${loanId}/repay`, {
        payment_method: 'payroll_deduction',
        payment_reference: transferReferences[`deduction-${loanId}`] || undefined,
      });
      onNotify('success', response.data.message);
      await loadRepayments();
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Repayment failed.'));
    } finally {
      setSubmittingId(null);
    }
  };

  const submitEarlyPayment = async (loan) => {
    const form = earlyPayments[loan.id] || {};
    const repaymentType = form.repayment_type || 'early_settlement';
    const amount = repaymentType === 'early_settlement' ? Number(loan.remaining_balance) : Number(form.amount);
    setSubmittingId(loan.id);
    try {
      const response = await api.post(`/loans/${loan.id}/early-payoff`, {
        repayment_type: repaymentType,
        amount,
        payment_reference: form.payment_reference,
      });
      onNotify('success', response.data.message);
      await loadRepayments();
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Early payoff submission failed.'));
    } finally {
      setSubmittingId(null);
    }
  };

  const confirmTransfer = async (record) => {
    const reference = transferReferences[record.id]?.trim();
    if (!reference) {
      onNotify('error', t('Transfer reference is required.'));
      return;
    }
    setSubmittingId(record.id);
    try {
      const response = await api.post(`/loans/repayment-transactions/${record.id}/transfer`, {
        transfer_reference: reference,
      });
      onNotify('success', `${response.data.message} ${t('Receipt')}: ${response.data.receipt.voucher_no}`);
      await loadRepayments();
      onRefresh?.();
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Repayment transfer failed.'));
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">{t('Loans')}</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">{t('Monthly Loan Repayments')}</h1>
        </div>
        <button type="button" onClick={loadRepayments} className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          <Clock3 size={16} /> {t('Refresh')}
        </button>
      </header>

      {isAccountant && (
        <section className="border-b border-slate-200 pb-5">
          <h2 className="mb-3 text-lg font-bold text-slate-900">{t('Pending Accountant Transfers')}</h2>
          {pendingTransfers.length === 0 ? (
            <p className="text-sm text-slate-500">{t('No repayments are awaiting transfer.')}</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-slate-200">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                  <tr><th className="px-3 py-2">{t('Member')}</th><th className="px-3 py-2">{t('Loan')}</th><th className="px-3 py-2">{t('Period')}</th><th className="px-3 py-2 text-right">{t('Amount')}</th><th className="px-3 py-2">{t('Transfer reference')}</th><th className="px-3 py-2">{t('Action')}</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pendingTransfers.map((record) => (
                    <tr key={record.id}>
                      <td className="px-3 py-2">{record.full_name}<span className="block text-xs text-slate-500">{record.member_code}</span></td>
                      <td className="px-3 py-2">{record.loan_code}<span className="block text-xs text-slate-500">{t(record.repayment_type.replaceAll('_', ' '))}</span></td>
                      <td className="px-3 py-2">{record.payroll_period || '—'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatAmount(record.amount)}</td>
                      <td className="px-3 py-2"><input value={transferReferences[record.id] || ''} onChange={(event) => setTransferReferences((values) => ({ ...values, [record.id]: event.target.value }))} aria-label={t('Transfer reference')} className="w-44 rounded border border-slate-300 px-2 py-1" /></td>
                      <td className="px-3 py-2"><button type="button" disabled={submittingId === record.id} onClick={() => confirmTransfer(record)} className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"><Check size={14} />{t('Confirm transfer')}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {repayments.length > 0 && (
        <section className="border-b border-slate-200 pb-5">
          <h2 className="mb-3 text-lg font-bold text-slate-900">{t('Repayment transactions and receipts')}</h2>
          <div className="overflow-x-auto rounded-md border border-slate-200">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr><th className="px-3 py-2">{t('Period')}</th><th className="px-3 py-2">{t('Loan')}</th><th className="px-3 py-2">{t('Type')}</th><th className="px-3 py-2 text-right">{t('Amount')}</th><th className="px-3 py-2">{t('Status')}</th><th className="px-3 py-2">{t('Confirmed on')}</th><th className="px-3 py-2">{t('Receipt')}</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {repayments.slice(0, 12).map((record) => (
                  <tr key={record.id}>
                    <td className="px-3 py-2">{record.payroll_period || '—'}</td>
                    <td className="px-3 py-2">{record.loan_code}{record.full_name ? <span className="block text-xs text-slate-500">{record.full_name}</span> : null}</td>
                    <td className="px-3 py-2">{t(record.repayment_type.replaceAll('_', ' '))}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatAmount(record.amount)}</td>
                    <td className="px-3 py-2">{t(record.transfer_status === 'transferred' ? 'Transferred' : 'Awaiting Accountant')}</td>
                    <td className="px-3 py-2">{record.transferred_at ? formatEthiopianDate(record.transferred_at) : '—'}</td>
                    <td className="px-3 py-2">{record.receipt_no ? <span className="inline-flex items-center gap-1 text-emerald-800"><ReceiptText size={14} />{record.receipt_no}</span> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {loading ? <p className="py-8 text-center text-sm text-slate-500">{t('Loading repayment schedules...')}</p> : loans.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">{t('No approved loans have a repayment schedule.')}</p>
      ) : (
        <div className="space-y-6">
          {loans.map((loan) => {
            const loanSchedule = schedules.filter((row) => Number(row.loan_id) === loan.id);
            const loanIsActive = loan.loan_status === 'disbursed' && Number(loan.remaining_balance) > 0;
            const hasPendingRepayment = repayments.some(
              (record) =>
                Number(record.loan_id) === loan.id &&
                record.transfer_status === 'pending_accountant'
            );
            return (
              <article key={loan.id} className="overflow-hidden rounded-md border border-slate-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-slate-50 px-4 py-3">
                  <div>
                    <h2 className="font-bold text-slate-900">{loan.loan_code} <span className="font-normal text-slate-500">· {loan.full_name || t('My loan')}</span></h2>
                    <p className="mt-1 text-xs text-slate-500">
                      {loan.member_code} · {t(loan.loan_status === 'disbursed' ? 'Disbursed' : 'Completed')} · {t('Monthly installment')}: {formatAmount(loan.monthly_installment)}
                      {loan.disbursed_at && (
                        <span className="block">
                          {t('Disbursed')}: {formatEthiopianDate(loan.disbursed_at)}
                          {loan.disbursement_ref && ` · ${t('CBE Ref')}: ${loan.disbursement_ref}`}
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="text-right"><p className="text-xs uppercase text-slate-500">{t('Remaining principal')}</p><p className="font-bold tabular-nums text-slate-900">{formatAmount(loan.remaining_balance)}</p></div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead className="border-b border-slate-100 text-xs uppercase text-slate-500">
                      <tr><th className="px-4 py-2">{t('Month / Due date')}</th><th className="px-4 py-2 text-right">{t('Installment')}</th><th className="px-4 py-2 text-right">{t('Principal remaining')}</th><th className="px-4 py-2">{t('Status')}</th><th className="px-4 py-2">{t('Receipt')}</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {loanSchedule.map((row) => {
                        const status = getInstallmentStatus(row);
                        return <tr key={row.id}>
                          <td className="px-4 py-2">{formatEthiopianDate(row.due_date)}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatAmount(row.total_payment)}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatAmount(row.ending_balance)}</td>
                          <td className="px-4 py-2"><span className={`inline-flex items-center gap-1 font-semibold ${status === 'Overdue' ? 'text-rose-700' : status === 'Paid' ? 'text-emerald-700' : status === 'Awaiting Accountant' ? 'text-amber-700' : 'text-slate-600'}`}>{Number(row.is_paid) ? <Check size={13} /> : <Clock3 size={13} />}{t(status)}</span></td>
                          <td className="px-4 py-2">{row.receipt_no ? <span className="inline-flex items-center gap-1 text-emerald-800"><ReceiptText size={14} />{row.receipt_no}</span> : '—'}</td>
                        </tr>;
                      })}
                    </tbody>
                  </table>
                </div>

                {loanIsActive && !hasPendingRepayment && (isFinance || canSubmitEarlyPayment) && (
                  <div className="flex flex-wrap items-end gap-3 border-t border-slate-200 px-4 py-4">
                    {isFinance && <div className="flex min-w-[220px] flex-1 items-end gap-2">
                      <label className="min-w-0 flex-1 text-xs font-semibold text-slate-600">{t('Payroll reference (optional)')}<input value={transferReferences[`deduction-${loan.id}`] || ''} onChange={(event) => setTransferReferences((values) => ({ ...values, [`deduction-${loan.id}`]: event.target.value }))} className="mt-1 block w-full rounded border border-slate-300 px-2 py-2 text-sm" /></label>
                      <button type="button" disabled={submittingId === loan.id} onClick={() => recordInstallment(loan.id)} className="inline-flex h-9 items-center gap-1 rounded bg-slate-800 px-3 text-sm font-semibold text-white disabled:opacity-50"><Banknote size={15} />{t('Record installment')}</button>
                    </div>}
                    {canSubmitEarlyPayment && <div className="flex min-w-[280px] flex-1 items-end gap-2">
                      <label className="text-xs font-semibold text-slate-600">{t('Early payment type')}<select value={earlyPayments[loan.id]?.repayment_type || 'early_settlement'} onChange={(event) => setEarlyPayments((values) => ({ ...values, [loan.id]: { ...values[loan.id], repayment_type: event.target.value } }))} className="mt-1 block w-full rounded border border-slate-300 bg-white px-2 py-2 text-sm"><option value="early_settlement">{t('Full early settlement')}</option><option value="extra_principal">{t('Extra principal')}</option></select></label>
                      {earlyPayments[loan.id]?.repayment_type === 'extra_principal' && <label className="w-32 text-xs font-semibold text-slate-600">{t('Amount')}<input type="number" min="0.01" max={loan.remaining_balance} step="0.01" value={earlyPayments[loan.id]?.amount || ''} onChange={(event) => setEarlyPayments((values) => ({ ...values, [loan.id]: { ...values[loan.id], amount: event.target.value } }))} className="mt-1 block w-full rounded border border-slate-300 px-2 py-2 text-sm" /></label>}
                      <label className="min-w-0 flex-1 text-xs font-semibold text-slate-600">{t('Payment reference')}<input value={earlyPayments[loan.id]?.payment_reference || ''} onChange={(event) => setEarlyPayments((values) => ({ ...values, [loan.id]: { ...values[loan.id], payment_reference: event.target.value } }))} className="mt-1 block w-full rounded border border-slate-300 px-2 py-2 text-sm" /></label>
                      <button type="button" disabled={submittingId === loan.id} onClick={() => submitEarlyPayment(loan)} className="h-9 rounded border border-emerald-700 px-3 text-sm font-semibold text-emerald-800 disabled:opacity-50">{t('Submit payoff')}</button>
                    </div>}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}