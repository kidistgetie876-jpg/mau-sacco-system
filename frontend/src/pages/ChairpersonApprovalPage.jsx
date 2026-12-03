import { useCallback, useEffect, useState } from 'react';
import { Printer, RefreshCw } from 'lucide-react';
import api from '../api/client';
import { useLanguage } from '../i18n/useLanguage';

export default function ChairpersonApprovalPage({ user, onNotify }) {
  const { t } = useLanguage();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lastVoucher, setLastVoucher] = useState(null);
  const isChairperson = user.role === 'chairperson';

  const loadRequests = useCallback(async () => {
    try {
      const response = await api.get('/savings/withdrawal-requests');
      setRequests(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Unable to load withdrawal requests.'));
    } finally {
      setLoading(false);
    }
  }, [onNotify, t]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const reviewRequest = async (request, decision) => {
    const needsNote = decision === 'reject' || (decision === 'approve' && request.threshold_exception);
    const reviewNote = needsNote
      ? window.prompt(
        decision === 'reject'
          ? t('Enter a reason for rejecting this request:')
          : t('Enter a Chairperson note to approve this threshold exception:'),
        ''
      )
      : '';
    if (needsNote && !reviewNote?.trim()) return;
    try {
      const response = await api.post(`/savings/withdrawal-requests/${request.id}/review`, {
        decision,
        review_note: decision === 'approve' ? reviewNote || '' : '',
        rejection_reason: decision === 'reject' ? reviewNote || '' : '',
      });
      onNotify('success', response.data.message);
      await loadRequests();
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Failed to review withdrawal request.'));
    }
  };

  const disburseRequest = async (request) => {
    try {
      const response = await api.post(`/savings/withdrawal-requests/${request.id}/disburse`);
      setLastVoucher({
        ...response.data.voucher,
        member_name: request.member_name,
        member_code: request.member_code,
        requested_date: request.requested_date,
      });
      onNotify('success', response.data.message);
      await loadRequests();
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Failed to disburse withdrawal request.'));
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{t('Regular Savings Withdrawal Requests')}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {isChairperson
              ? t('Review member requests and approve or reject them before any cash is paid.')
              : t('Disburse Chairperson-approved requests and issue the official Payment Voucher.')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadRequests()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw size={16} /> {t('Refresh')}
        </button>
      </header>

      {lastVoucher && (
        <section className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm print:border-0 print:shadow-none">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('MAU SACCO')}</p>
              <h2 className="mt-1 text-xl font-bold text-slate-900">{t('Payment Voucher')}</h2>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white print:hidden"
            >
              <Printer size={16} /> {t('Print Voucher')}
            </button>
          </div>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-slate-500">{t('Voucher number')}</dt><dd className="font-semibold">{lastVoucher.voucher_no}</dd></div>
            <div><dt className="text-slate-500">{t('Voucher category')}</dt><dd className="font-semibold">መደበኛ ቁጠባ</dd></div>
            <div><dt className="text-slate-500">{t('Member')}</dt><dd className="font-semibold">{lastVoucher.member_name} ({lastVoucher.member_code})</dd></div>
            <div><dt className="text-slate-500">{t('Amount')}</dt><dd className="font-semibold">{Number(lastVoucher.amount).toLocaleString()} ETB</dd></div>
          </dl>
        </section>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">{t('Loading withdrawal requests...')}</div>
      ) : requests.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          {isChairperson ? t('There are no withdrawal requests to review.') : t('There are no approved withdrawals waiting for payment.')}
        </div>
      ) : (
        <div className="space-y-4">
          {requests.map((request) => (
            <article key={request.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold text-slate-900">{request.member_name} · {request.member_code}</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {t('Requested')}: {Number(request.amount).toLocaleString()} ETB · {request.requested_date}
                  </p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  request.status === 'Approved'
                    ? 'bg-green-100 text-green-800'
                    : request.status === 'Rejected'
                      ? 'bg-red-100 text-red-800'
                      : 'bg-amber-100 text-amber-800'
                }`}>{t(request.status)}</span>
              </div>
              <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
                <p className="font-semibold text-slate-700">{t('Reason for withdrawal')}</p>
                <p className="mt-1 whitespace-pre-wrap text-slate-700">{request.reason}</p>
              </div>
              <p className="mt-3 text-sm text-slate-600">
                {t('Current regular savings')}: {Number(request.regular_saving_balance || 0).toLocaleString()} ETB
              </p>
              {request.threshold_exception ? (
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-900">
                  {t('This request falls below the configured savings threshold and requires exception review.')}
                </p>
              ) : null}
              {request.status === 'Rejected' && (request.rejection_reason || request.review_note) ? (
                <p className="mt-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                  <span className="font-semibold">{t('Rejection Reason')}:</span> {request.rejection_reason || request.review_note}
                </p>
              ) : null}
              {request.status !== 'Rejected' && request.review_note ? (
                <p className="mt-2 text-sm text-slate-600">{t('Review note')}: {request.review_note}</p>
              ) : null}
              {request.voucher_no ? <p className="mt-2 text-sm font-semibold text-green-800">{t('Payment Voucher')}: {request.voucher_no}</p> : null}
              <div className="mt-4 flex flex-wrap gap-2">
                {isChairperson && request.status === 'Pending' && (
                  <>
                    <button
                      type="button"
                      onClick={() => void reviewRequest(request, 'approve')}
                      className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white hover:bg-green-800"
                    >{t('Approve')}</button>
                    <button
                      type="button"
                      onClick={() => void reviewRequest(request, 'reject')}
                      className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800"
                    >{t('Reject')}</button>
                  </>
                )}
                {!isChairperson && request.status === 'Approved' && !request.disbursed_at && (
                  <button
                    type="button"
                    onClick={() => void disburseRequest(request)}
                    className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
                  >{t('Disburse and Generate Payment Voucher')}</button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
