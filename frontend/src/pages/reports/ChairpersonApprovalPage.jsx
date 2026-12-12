import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import api from '../../api/client';
import OfficialReceipt from '../../components/OfficialReceipt';
import { useLanguage } from '../../i18n/useLanguage';

export default function ChairpersonApprovalPage({ user, onNotify }) {
  const { t } = useLanguage();
  const isChairperson = user.role === 'chairperson';
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lastVoucher, setLastVoucher] = useState(null);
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

  useEffect(() => {
    if (lastVoucher) {
      document.querySelector('.receipt-print-root')?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [lastVoucher]);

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

  const disburseRequest = async (request) => {
    try {
      const response = await api.post(`/savings/withdrawal-requests/${request.id}/disburse`);
      if (!response.data.voucher?.voucher_no) {
        onNotify('error', t('Withdrawal was disbursed, but the official voucher number was not returned.'));
        await loadRequests();
        return;
      }
      setLastVoucher({
        number: response.data.voucher.voucher_no,
        issuedAt: response.data.voucher.issued_at || new Date().toISOString(),
        memberName: request.member_name,
        memberId: request.member_code,
        transactionType: 'Regular Saving Withdrawal',
        amount: Number(response.data.amount),
        reference: `WR-${String(request.id).padStart(6, '0')}`,
        accountantName: user.full_name || user.username,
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
          <h1 className="text-2xl font-bold text-slate-900">
            {isChairperson
              ? t('Requests & Approvals')
              : t('Approved Withdrawals for Disbursement')}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isChairperson
              ? t('Review membership applications and member requests before approval or disbursement.')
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

      {lastVoucher && <OfficialReceipt receipt={lastVoucher} kind="withdrawal" />}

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
                    <div>
                      <h3 className="font-bold text-slate-900">
                        {application.full_name} · {application.member_code}
                      </h3>
                      <p className="mt-1 text-sm text-slate-600">
                        Employee ID: {application.employee_id} · Username: {application.username || '—'}
                      </p>
                      <p className="text-sm text-slate-600">
                        Submitted: {application.joined_at || '—'}
                      </p>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      application.approval_eligible
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-red-100 text-red-800'
                    }`}>
                      {application.approval_eligible ? 'Pending review' : 'Staff details need re-verification'}
                    </span>
                  </div>

                  <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                    {[
                      ['Phone', application.phone],
                      ['Gender', application.gender],
                      ['Department', application.department],
                      ['Job title', application.job_title],
                      ['Monthly salary', `${Number(application.monthly_salary || 0).toLocaleString()} ETB`],
                      ['Verified monthly salary', application.verified_monthly_salary == null
                        ? '—'
                        : `${Number(application.verified_monthly_salary).toLocaleString()} ETB`],
                      ['Interest preference', application.interest_preference],
                      ['Address', [application.zone, application.woreda, application.kebele, application.house_no].filter(Boolean).join(', ')],
                      ['Monthly saving', application.monthly_saving_percentage != null
                        ? `${application.monthly_saving_percentage}% of salary`
                        : `${Number(application.monthly_regular_saving || 0).toLocaleString()} ETB`],
                      ['Requested shares', `${application.requested_share_count} (${Number(application.requested_share_amount || 0).toLocaleString()} ETB)`],
                      ['Registration fee', `${Number(application.registration_fee || 0).toLocaleString()} ETB`],
                      ['Beneficiary', `${application.beneficiary_name || '—'}${application.beneficiary_relation ? ` · ${application.beneficiary_relation}` : ''}`],
                      ['Verified staff phone', application.verified_phone_number || '—'],
                      ['Verified staff status', application.staff_status || 'Not found'],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-md bg-slate-50 px-3 py-2">
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
                        <dd className="mt-1 break-words text-slate-800">{value || '—'}</dd>
                      </div>
                    ))}
                  </dl>

                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    {[
                      ['Front of staff ID', application.id_card_photo],
                      ['Back of staff ID', application.back_id_photo],
                      ['Live selfie', application.selfie_photo],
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
