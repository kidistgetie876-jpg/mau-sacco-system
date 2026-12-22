import { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import api from '../api/client';
import { formatCurrency, formatEthiopianDate } from '../utils/ethiopianAccounting';

async function openAttachment(depositId, onNotify) {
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

function formatAmount(value) {
  return formatCurrency(value);
}

export default function NonRegularSavingDepositSlips({ user, onNotify, refreshKey = 0 }) {
  const [slips, setSlips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const historyUrl = user?.role === 'accountant'
    ? '/savings/accountant/my-non-regular-deposits'
    : '/savings/my-non-regular-deposits';

  const loadSlips = useCallback(async () => {
    try {
      const { data } = await api.get(historyUrl);
      setLoadError('');
      setSlips(Array.isArray(data) ? data : []);
    } catch (error) {
      const message = error.response?.data?.error || 'Unable to load Non-Regular Saving Bank Slips.';
      setLoadError(message);
      onNotify('error', message);
    } finally {
      setLoading(false);
    }
  }, [historyUrl, onNotify]);

  useEffect(() => { void loadSlips(); }, [loadSlips, refreshKey]);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-bold text-slate-900">My Non-Regular Saving Bank Slips</h2>
      {loading ? (
        <p className="mt-3 text-sm text-slate-500">Loading Bank Slips…</p>
      ) : loadError ? (
        <div role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          <p>{loadError}</p>
          <button className="mt-2 font-semibold underline" type="button" onClick={() => void loadSlips()}>Retry</button>
        </div>
      ) : slips.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Your Non-Regular Saving Bank Slips will appear here.</p>
      ) : (
        <div className="mt-4 space-y-3">
          {slips.map((slip) => (
            <article key={slip.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
              <div>
                <p className="font-semibold text-slate-900">
                  {slip.system_reference || `Submission #${slip.id}`} · {slip.bank_reference}
                  <span className={`ml-2 rounded-full px-2 py-0.5 text-xs ${
                    slip.status === 'approved'
                      ? 'bg-emerald-100 text-emerald-800'
                      : slip.status === 'returned'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-100 text-amber-800'
                  }`}>
                    {slip.status === 'approved' ? 'Approved' : slip.status === 'returned' ? 'Returned' : 'Awaiting Accountant'}
                  </span>
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {slip.transaction_type === 'withdrawal' ? 'Withdrawal' : 'Deposit'} · {formatAmount(slip.amount)} · Effective {formatEthiopianDate(slip.effective_deposit_date)} · Bank ref {slip.bank_reference}
                </p>
                {slip.decision_reason && (
                  <p className="mt-1 text-sm text-rose-700">Accountant return reason: {slip.decision_reason}</p>
                )}
              </div>
              {slip.attachment_filename && (
                <button className="inline-flex items-center gap-1 text-sm font-medium text-sky-700 hover:underline" type="button" onClick={() => void openAttachment(slip.id, onNotify)}>
                  <ExternalLink size={14} /> View attachment
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
