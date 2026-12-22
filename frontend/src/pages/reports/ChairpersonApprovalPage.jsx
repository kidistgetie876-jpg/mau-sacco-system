import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import api from '../../api/client';
import { useLanguage } from '../../i18n/useLanguage';
import { formatCurrency, formatEthiopianDate, formatEthiopianTimestamp } from '../../utils/ethiopianAccounting';

export default function ChairpersonApprovalPage({ user, onNotify }) {
  const { t } = useLanguage();
  const isChairperson = user.role === 'chairperson';
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [membershipRequests, setMembershipRequests] = useState([]);
  const [membershipLoading, setMembershipLoading] = useState(isChairperson);
  const [membershipError, setMembershipError] = useState('');
  const [reviewingMembershipId, setReviewingMembershipId] = useState(null);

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

  const loadMembershipRequests = useCallback(async () => {
    if (!isChairperson) return;
    setMembershipLoading(true);
    try {
      const response = await api.get('/members/chairperson-queue', { cache: 'no-store' });
      setMembershipRequests(Array.isArray(response.data) ? response.data : []);
      setMembershipError('');
    } catch (error) {
      setMembershipError(error.response?.data?.error || 'Unable to load membership requests.');
    } finally {
      setMembershipLoading(false);
    }
  }, [isChairperson]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    if (isChairperson) void loadMembershipRequests();
  }, [isChairperson, loadMembershipRequests]);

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

  const reviewMembershipRequest = async (request, status) => {
    const rejectionReason = status === 'rejected'
      ? window.prompt(`Optional reason for rejecting ${request.full_name}'s membership request:`, '')
      : '';
    if (status === 'rejected' && rejectionReason === null) return;

    setReviewingMembershipId(request.id);
    try {
      const response = await api.patch(`/members/${request.id}/approve`, {
        status,
        rejection_reason: rejectionReason || '',
      });
      onNotify('success', response.data.message);
      await Promise.all([loadMembershipRequests(), loadRequests()]);
      window.dispatchEvent(new Event('mau:membership-requests-updated'));
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Could not review this membership request.');
    } finally {
      setReviewingMembershipId(null);
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {isChairperson
              ? t('Requests & Approvals')
              : t('Legacy Regular Saving Withdrawal Requests')}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isChairperson
              ? t('Review membership applications. Regular Saving withdrawals are no longer approved here.')
              : t('Regular Saving withdrawals are no longer disbursed here. Non-Regular Saving withdrawals are reviewed in Bank Slip / Payroll Verification.')}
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

      {isChairperson && (
        <section className="space-y-4 rounded-xl border border-sky-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Pending Membership Requests</h2>
              <p className="mt-1 text-sm text-slate-600">
                Review verified staff details, credentials, ID photos, and live selfies.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadMembershipRequests()}
              disabled={membershipLoading}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw size={16} /> Refresh ({membershipRequests.length})
            </button>
          </div>

          {membershipError && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {membershipError}
            </p>
          )}
          {membershipLoading ? (
            <p role="status" className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
              Loading membership requests…
            </p>
          ) : membershipRequests.length === 0 ? (
            <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
              There are no membership requests awaiting review.
            </p>
          ) : (
            <div className="space-y-4">
              {membershipRequests.map((application) => (
                <article key={application.id} className="rounded-lg border border-slate-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
                      {[
                        ['Member code', application.member_code],
                        ['Full name', application.full_name],
                        ['Employee ID', application.employee_id],
                        ['Username', application.username],
                        ['Submitted', formatEthiopianTimestamp(application.submitted_at)],
                        ['Status', application.status],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
                          <dd className="mt-1 break-words font-medium text-slate-900">{value || '—'}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>

                  <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                    {[
                      ['Phone', application.phone],
                      ['Gender', application.gender],
                      ['Department', application.department],
                      ['Job title', application.job_title],
                      ['Monthly salary', formatCurrency(application.monthly_salary, 'en')],
                      ['Verified monthly salary', application.verified_monthly_salary == null
                        ? '—'
                        : formatCurrency(application.verified_monthly_salary, 'en')],
                      ['Interest preference', application.interest_preference],
                      ['Monthly saving', formatCurrency(application.monthly_saving, 'en')],
                      ['Monthly saving percentage', application.monthly_saving_percentage == null
                        ? '—'
                        : `${application.monthly_saving_percentage}%`],
                      ['Requested shares count', application.requested_shares_count],
                      ['Requested shares amount', formatCurrency(application.requested_shares_amount, 'en')],
                      ['Registration fee', formatCurrency(application.registration_fee, 'en')],
                      ['Verified staff phone', application.verified_staff_phone],
                      ['Verified staff status', application.verified_staff_status],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-md bg-slate-50 px-3 py-2">
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
                        <dd className="mt-1 break-words text-slate-800">
                          {value == null || value === '' ? '—' : value}
                        </dd>
                      </div>
                    ))}
                  </dl>

                  <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                    {[
                      ['Zone', application.address?.zone],
                      ['Woreda', application.address?.woreda],
                      ['Town', application.address?.town],
                      ['Kebele', application.address?.kebele],
                      ['House number', application.address?.house_no],
                      ['Beneficiary name', application.beneficiary?.name],
                      ['Beneficiary relation', application.beneficiary?.relation],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-md bg-slate-50 px-3 py-2">
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
                        <dd className="mt-1 break-words text-slate-800">{value || '—'}</dd>
                      </div>
                    ))}
                  </dl>

                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    {[
                      ['Front of staff ID', application.front_id_photo_url],
                      ['Back of staff ID', application.back_id_photo_url],
                      ['Live selfie', application.live_selfie_photo_url],
                    ].map(([label, photo]) => (
                      <figure key={label} className="rounded-md border border-slate-200 bg-slate-50 p-2">
                        <figcaption className="mb-2 text-xs font-semibold text-slate-700">{label}</figcaption>
                        {photo ? (
                          <img
                            src={photo}
                            alt={label}
                            loading="lazy"
                            className="h-48 w-full rounded bg-white object-contain"
                          />
                        ) : (
                          <p className="flex h-48 items-center justify-center text-sm text-slate-500">Photo unavailable</p>
                        )}
                      </figure>
                    ))}
                  </div>

                  {!application.approval_eligible && (
                    <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
                      This application no longer exactly matches an active university staff record. Do not approve it.
                    </p>
                  )}
                  <p className={`mt-3 text-sm font-semibold ${
                    application.approval_eligible ? 'text-amber-900' : 'text-red-800'
                  }`}>
                    Eligibility: {application.approval_eligible ? 'Pending review' : 'Staff details need re-verification'}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!application.approval_eligible || reviewingMembershipId === application.id}
                      onClick={() => void reviewMembershipRequest(application, 'active')}
                      className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {reviewingMembershipId === application.id ? 'Saving…' : 'Approve'}
                    </button>
                    <button
                      type="button"
                      disabled={reviewingMembershipId === application.id}
                      onClick={() => void reviewMembershipRequest(application, 'rejected')}
                      className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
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
                    {t('Requested')}: {formatCurrency(request.amount)} · {formatEthiopianDate(request.requested_date)}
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
                {t('Requested amount')}: {formatCurrency(request.amount)}
              </p>
              <p role="status" className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                {t('Regular Saving withdrawals are not permitted. Use the Non-Regular Saving transaction workflow instead. This legacy request cannot be approved or paid.')}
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
                  <button
                    type="button"
                    onClick={() => void reviewRequest(request, 'reject')}
                    className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800"
                  >{t('Reject Legacy Request')}</button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
