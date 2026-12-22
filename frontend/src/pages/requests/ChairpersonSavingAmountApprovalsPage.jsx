import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import api from '../../api/client';
import { useLanguage } from '../../i18n/useLanguage';
<<<<<<< HEAD

function formatDateTime(value) {
  const dateTime = String(value ?? '').trim().replace('T', ' ');
  return dateTime ? dateTime.slice(0, 19) : '—';
}

function formatAmount(value) {
  return `${Number(value || 0).toLocaleString()} ETB`;
=======
import { formatCurrency, formatEthiopianTimestamp } from '../../utils/ethiopianAccounting';

function formatDateTime(value) {
  return formatEthiopianTimestamp(value);
}

function formatAmount(value) {
  return formatCurrency(value);
>>>>>>> 7b75041235529d4e4e95115b5b6f02cbf85ca553
}

export default function ChairpersonSavingAmountApprovalsPage({ onNotify }) {
  const { t } = useLanguage();
  const [requests, setRequests] = useState([]);
  const [verifiedPhones, setVerifiedPhones] = useState({});
  const [rejectionReasons, setRejectionReasons] = useState({});
  const [loading, setLoading] = useState(true);
  const [reviewingId, setReviewingId] = useState(null);
  const [error, setError] = useState('');

  const loadRequests = useCallback(async (showLoading = false) => {
    if (showLoading) {
      setLoading(true);
      setError('');
    }
    try {
      const response = await api.get('/savings/amount-change-requests', { cache: 'no-store' });
      setRequests(Array.isArray(response.data.requests) ? response.data.requests : []);
    } catch (requestError) {
      const message = requestError.response?.data?.error || t('Unable to load saving amount requests.');
      setError(message);
      onNotify('error', message);
    } finally {
      setLoading(false);
    }
  }, [onNotify, t]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const reviewRequest = async (request, decision) => {
    const rejectionReason = rejectionReasons[request.id]?.trim() || '';
    if (decision === 'reject' && !rejectionReason) {
      onNotify('error', t('Enter a rejection reason before rejecting this request.'));
      return;
    }
    setReviewingId(request.id);
    try {
      const response = await api.post(`/savings/amount-change-requests/${request.id}/review`, {
        decision,
        verified_phone: verifiedPhones[request.id] || '',
        rejection_reason: rejectionReason,
      });
      onNotify('success', response.data.message);
      await loadRequests(true);
    } catch (requestError) {
      onNotify(
        'error',
        requestError.response?.data?.error || t('Could not review this saving amount request.')
      );
    } finally {
      setReviewingId(null);
    }
  };

  const pendingRequests = requests.filter((request) => request.status === 'pending');
  const reviewedRequests = requests.filter((request) => request.status !== 'pending');

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{t('Saving Amount Change Approvals')}</h1>
          <p className="mt-2 text-sm text-slate-600">
            {t('Compare the submitted phone with the member record and enter the member phone to verify before approval. Approved amounts apply to future savings deductions only.')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadRequests(true)}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw size={16} /> {t('Refresh')}
        </button>
      </header>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      )}

      <section className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900">
          {t('Pending Requests')} ({pendingRequests.length})
        </h2>
        {loading ? (
          <p className="text-sm text-slate-600">{t('Loading…')}</p>
        ) : pendingRequests.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
            {t('No pending saving amount changes.')}
          </p>
        ) : pendingRequests.map((request) => (
          <article key={request.id} className="space-y-4 rounded-xl border border-amber-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">{request.member_name}</h3>
                <p className="text-sm text-slate-600">
                  {t('Member Code')}: {request.member_code} · {t('Requested On')}: {formatDateTime(request.created_at)}
                </p>
              </div>
              <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
                {t('Pending')}
              </span>
            </div>

            <div className="grid gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2">
              <p>{t('Current Amount')}: <strong>{formatAmount(request.current_amount)}</strong></p>
              <p>{t('Previous Amount')}: <strong>{formatAmount(request.previous_amount)}</strong></p>
              <p>{t('Requested Amount')}: <strong>{formatAmount(request.requested_amount)}</strong></p>
              <p>{t('Phone Submitted')}: <strong>{request.phone}</strong></p>
              <p>{t('Member Record Phone')}: <strong>{request.member_phone}</strong></p>
            </div>

            <label className="block text-sm font-medium text-slate-700">
              {t('Confirm Member Phone')}
              <input
                type="tel"
                autoComplete="off"
                value={verifiedPhones[request.id] || ''}
                onChange={(event) => setVerifiedPhones((values) => ({
                  ...values,
                  [request.id]: event.target.value,
                }))}
                placeholder={t('Enter the phone shown on the member record')}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 sm:max-w-md"
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              {t('Rejection Reason')}
              <input
                type="text"
                maxLength={500}
                value={rejectionReasons[request.id] || ''}
                onChange={(event) => setRejectionReasons((values) => ({
                  ...values,
                  [request.id]: event.target.value,
                }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 sm:max-w-md"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={reviewingId === request.id || !verifiedPhones[request.id]?.trim()}
                onClick={() => void reviewRequest(request, 'approve')}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {reviewingId === request.id ? t('Processing…') : t('Approve After Phone Verification')}
              </button>
              <button
                type="button"
                disabled={reviewingId === request.id || !rejectionReasons[request.id]?.trim()}
                onClick={() => void reviewRequest(request, 'reject')}
                className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t('Reject Request')}
              </button>
            </div>
          </article>
        ))}
      </section>

      {reviewedRequests.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-lg font-bold text-slate-900">{t('Reviewed Requests')}</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-3">{t('Member')}</th>
                  <th className="px-3 py-3">{t('Previous Amount')}</th>
                  <th className="px-3 py-3">{t('Requested Amount')}</th>
                  <th className="px-3 py-3">{t('Status')}</th>
                  <th className="px-3 py-3">{t('Approved At')}</th>
                  <th className="px-3 py-3">{t('Rejection Reason')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {reviewedRequests.map((request) => (
                  <tr key={request.id}>
                    <td className="px-3 py-3">{request.member_name} ({request.member_code})</td>
                    <td className="px-3 py-3">{formatAmount(request.previous_amount)}</td>
                    <td className="px-3 py-3">{formatAmount(request.requested_amount)}</td>
                    <td className="px-3 py-3">{t(request.status)}</td>
                    <td className="px-3 py-3">{formatDateTime(request.approved_at)}</td>
                    <td className="px-3 py-3">{request.rejection_reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
