import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, ShieldCheck } from 'lucide-react';
import api from '../api/client';
import { formatCurrency, formatEthiopianDate } from '../utils/ethiopianAccounting';

async function openDocument(depositId, onNotify) {
  const popup = window.open('about:blank', '_blank');
  if (!popup) {
    onNotify('error', 'Allow pop-ups to view the attached bank slip.');
    return;
  }
  try {
    const { data } = await api.get(`/savings/non-regular-deposits/${depositId}/document`, { responseType: 'blob' });
    const url = URL.createObjectURL(data);
    popup.location.href = url;
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    popup.close();
    onNotify('error', error.response?.data?.error || 'Unable to open the bank slip.');
  }
}

export default function NonRegularSavingDepositReview({ onNotify }) {
  const [deposits, setDeposits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [reasons, setReasons] = useState({});

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/savings/accountant/non-regular-deposits');
      setLoadError('');
      setDeposits(Array.isArray(data) ? data : []);
    } catch (error) {
      const message = error.response?.data?.error || 'Unable to load Non-Regular Saving Bank Slips.';
      setLoadError(message);
      onNotify('error', message);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => { void load(); }, [load]);

  const act = async (deposit, action) => {
    const reason = String(reasons[deposit.id] || '').trim();
    if (action === 'return' && !reason) {
      onNotify('error', 'Enter a return reason before sending this Bank Slip back.');
      return;
    }
    setBusyId(deposit.id);
    try {
      if (action === 'return') {
        await api.post(`/savings/non-regular-deposits/${deposit.id}/return`, { reason });
        onNotify('success', 'Bank Slip returned to the member with a reason.');
      } else {
        const { data } = await api.post(`/savings/non-regular-deposits/${deposit.id}/approve`);
        onNotify('success', data.message || 'Deposit approved and Official Receipt issued.');
      }
      await load();
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Unable to update this Bank Slip.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-xl border border-sky-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center gap-2">
        <ShieldCheck className="text-sky-700" size={20} />
        <div>
          <h2 className="text-lg font-bold text-slate-900">Non-Regular Saving Bank Slips — Accountant Approval</h2>
          <p className="text-sm text-slate-600">
            Approve a submitted slip to post its effective-date passbook and SACCO Ledger transaction and issue the appropriate official voucher.
          </p>
        </div>
      </div>
      {loading ? <p className="py-5 text-sm text-slate-500">Loading Bank Slips…</p> : loadError ? (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <p>{loadError}</p>
          <button className="mt-2 font-semibold underline" type="button" onClick={() => void load()}>Retry</button>
        </div>
      ) : deposits.length === 0 ? (
        <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">No Non-Regular Saving Bank Slips are awaiting approval.</p>
      ) : (
        <div className="space-y-4">
          {deposits.map((deposit) => (
            <article className="rounded-lg border border-slate-200 p-4" key={deposit.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-slate-900">
                    {deposit.member_name} ({deposit.member_code}) · {deposit.transaction_type === 'withdrawal' ? 'Withdrawal' : 'Deposit'} · {deposit.system_reference || `Submission #${deposit.id}`}
                  </h3>
                  <p className="mt-1 text-sm text-slate-600">
                    {formatCurrency(deposit.amount)} · Effective {formatEthiopianDate(deposit.effective_deposit_date)}
                  </p>
                  <p className="text-sm text-slate-600">Bank reference: {deposit.bank_reference}</p>
                  {deposit.notes && <p className="mt-1 text-sm text-slate-600">Member notes: {deposit.notes}</p>}
                  {deposit.finance_verified_amount != null && (
                    <p className="mt-1 text-sm text-emerald-800">
                      Previous verification record: {formatCurrency(deposit.finance_verified_amount)} · {deposit.finance_bank_reference || ''}
                    </p>
                  )}
                </div>
                {deposit.attachment_filename && (
                  <button className="inline-flex items-center gap-1 text-sm font-medium text-sky-700 hover:underline" type="button" onClick={() => void openDocument(deposit.id, onNotify)}>
                    <ExternalLink size={14} /> View attached bank slip
                  </button>
                )}
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto_auto]">
                <label className="text-sm font-medium text-slate-700">
                  Return reason (required only to return)
                  <input
                    className="mt-1 w-full rounded-lg border border-slate-300 p-2"
                    maxLength="1000"
                    value={reasons[deposit.id] || ''}
                    onChange={(event) => setReasons((current) => ({ ...current, [deposit.id]: event.target.value }))}
                  />
                </label>
                <button className="self-end rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" type="button" disabled={busyId === deposit.id} onClick={() => void act(deposit, 'approve')}>
                  {busyId === deposit.id ? 'Processing…' : deposit.transaction_type === 'withdrawal' ? 'Approve & Issue Payment Voucher' : 'Approve & Issue Official Receipt'}
                </button>
                <button className="self-end rounded-lg border border-rose-300 px-4 py-2 text-sm font-semibold text-rose-700 disabled:opacity-50" type="button" disabled={busyId === deposit.id || !String(reasons[deposit.id] || '').trim()} onClick={() => void act(deposit, 'return')}>
                  Return to Member
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
