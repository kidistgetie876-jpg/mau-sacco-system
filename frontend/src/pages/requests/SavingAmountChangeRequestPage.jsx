import { useCallback, useEffect, useState } from 'react';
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

export default function SavingAmountChangeRequestPage({ memberProfile, onNotify, onRefresh }) {
  const { t } = useLanguage();
  const [currentAmount, setCurrentAmount] = useState(
    Number(memberProfile?.monthly_regular_saving || 0)
  );
  const [memberStatus, setMemberStatus] = useState(memberProfile?.status || '');
  const [memberPhone, setMemberPhone] = useState(memberProfile?.phone || '');
  const [phone, setPhone] = useState(memberProfile?.phone || '');
  const [requestedAmount, setRequestedAmount] = useState('');
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const memberIsActive = ['active', 'approved'].includes(String(memberStatus).trim().toLowerCase());

  const loadRequests = useCallback(async (showLoading = false) => {
    if (showLoading) {
      setLoading(true);
      setError('');
    }
    try {
      const response = await api.get('/savings/amount-change-requests', { cache: 'no-store' });
      setCurrentAmount(Number(response.data.current_amount || 0));
      setMemberStatus(response.data.member_status || '');
      setMemberPhone(response.data.phone || '');
      setPhone((currentPhone) => currentPhone || response.data.phone || '');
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

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const response = await api.post('/savings/amount-change-requests', {
        requested_amount: requestedAmount,
        phone,
      });
      setRequestedAmount('');
      onNotify('success', response.data.message || t('Saving amount change request submitted.'));
      await Promise.all([loadRequests(true), onRefresh?.()]);
    } catch (requestError) {
      const message = requestError.response?.data?.error || t('Could not submit the saving amount request.');
      setError(message);
      onNotify('error', message);
    } finally {
      setSubmitting(false);
    }
  };

  const hasPendingRequest = requests.some((request) => request.status === 'pending');

  return (
    <div className="space-y-6">
      <header className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">{t('Saving Amount Change Request')}</h1>
        <p className="mt-2 text-sm text-slate-600">
          {t('Request a change to the saving amount on your existing approved member account. Your current amount remains in effect until the Chairperson approves the request.')}
        </p>
      </header>

      <section className="rounded-xl border border-sky-200 bg-white p-6 shadow-sm">
        {!memberIsActive && (
          <p role="alert" className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {t('Only active approved members can request a saving amount change.')}
          </p>
        )}
        {hasPendingRequest && (
          <p className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {t('You already have a pending saving amount change request.')}
          </p>
        )}
        {error && (
          <p role="alert" className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </p>
        )}

        <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            {t('Current / Previous Saving Amount (ETB)')}
            <input
              type="text"
              readOnly
              value={formatAmount(currentAmount)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            {t('New Requested Saving Amount (ETB)')}
            <input
              type="number"
              min="0"
              max="1000000000"
              step="0.01"
              required
              value={requestedAmount}
              onChange={(event) => setRequestedAmount(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
            {t('Phone Number')}
            <input
              type="tel"
              required
              autoComplete="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="0912345678 / +251912345678"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            <span className="mt-1 block text-xs font-normal text-slate-500">
              {t('Enter the phone number recorded on your member profile. The Chairperson will verify it before approval.')}
              {memberPhone ? ` ${t('Member profile phone')}: ${memberPhone}` : ''}
            </span>
          </label>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={
                submitting ||
                loading ||
                !memberIsActive ||
                hasPendingRequest ||
                !phone.trim() ||
                requestedAmount === ''
              }
              className="rounded-lg bg-sky-800 px-4 py-2 font-semibold text-white hover:bg-sky-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? t('Submitting…') : t('Submit Saving Change Request')}
            </button>
          </div>
        </form>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-slate-900">{t('Saving Amount Request History')}</h2>
        {loading ? (
          <p className="text-sm text-slate-600">{t('Loading…')}</p>
        ) : requests.length === 0 ? (
          <p className="text-sm text-slate-600">{t('No saving amount requests yet.')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-3">{t('Requested On')}</th>
                  <th className="px-3 py-3">{t('Previous Amount')}</th>
                  <th className="px-3 py-3">{t('Requested Amount')}</th>
                  <th className="px-3 py-3">{t('Status')}</th>
                  <th className="px-3 py-3">{t('Approved At')}</th>
                  <th className="px-3 py-3">{t('Rejection Reason')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {requests.map((request) => (
                  <tr key={request.id}>
                    <td className="px-3 py-3">{formatDateTime(request.created_at)}</td>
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
        )}
      </section>
    </div>
  );
}
