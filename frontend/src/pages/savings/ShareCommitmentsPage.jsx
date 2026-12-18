import { useCallback, useEffect, useState } from 'react';
import { Check, Clock3, FileCheck2, TrendingDown, TrendingUp, X } from 'lucide-react';
import api from '../../api/client';
import { formatAccountingNumber, formatCurrency, formatEthiopianTimestamp, getCurrencyUnit } from '../../utils/ethiopianAccounting';

const SHARE_PRICE = 100;

function formatAmount(value) {
  return formatCurrency(value);
}

function formatDate(value) {
  return formatEthiopianTimestamp(value);
}

function statusClass(status) {
  if (status === 'completed') return 'bg-emerald-100 text-emerald-800';
  if (status === 'approved') return 'bg-sky-100 text-sky-800';
  if (status === 'rejected') return 'bg-red-100 text-red-800';
  return 'bg-amber-100 text-amber-900';
}

export default function ShareCommitmentsPage({ user, memberProfile, onNotify }) {
  const [requests, setRequests] = useState([]);
  const [approvedShareCounts, setApprovedShareCounts] = useState({});
  const [currentCommitment, setCurrentCommitment] = useState(null);
  const [shareCount, setShareCount] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState(null);

  const loadRequests = useCallback(async () => {
    try {
      const response = await api.get('/members/share-commitments');
      setLoadError('');
      setRequests(response.data.requests);
      setApprovedShareCounts(Object.fromEntries(
        response.data.requests.map((request) => [request.id, String(request.requested_share_count)])
      ));
      setCurrentCommitment(response.data.current_commitment);
    } catch (error) {
      setLoadError(error.response?.data?.error || 'Unable to load share commitment requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialLoadId = window.setTimeout(() => void loadRequests(), 0);
    return () => window.clearTimeout(initialLoadId);
  }, [loadRequests]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const count = Number(shareCount);
    if (!Number.isSafeInteger(count) || count < 0 || count > 1000000) {
      onNotify('error', 'Enter a whole number of shares between 0 and 1,000,000.');
      return;
    }
    if (!reason.trim()) {
      onNotify('error', 'Provide a reason for changing your share commitment.');
      return;
    }

    setSubmitting(true);
    try {
      await api.post('/members/share-commitments', {
        requested_share_count: count,
        reason: reason.trim(),
      });
      setShareCount('');
      setReason('');
      onNotify('success', 'Your share commitment change was submitted for Chairperson approval.');
      await loadRequests();
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to submit your request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (request, decision) => {
    let decisionNote = '';
    if (decision === 'reject') {
      decisionNote = window.prompt('Provide a reason for rejecting this request:') || '';
      if (!decisionNote.trim()) return;
    }

    setBusyRequestId(request.id);
    try {
      await api.post(`/members/share-commitments/${request.id}/decision`, {
        decision,
        decision_note: decisionNote.trim(),
      });
      onNotify('success', `Share commitment request ${decision === 'approve' ? 'approved' : 'rejected'}.`);
      await loadRequests();
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to record the Chairperson decision.');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleApply = async (request) => {
    const count = Number(approvedShareCounts[request.id] ?? request.requested_share_count);
    if (!Number.isSafeInteger(count) || count < 0 || count > 1000000) {
      onNotify('error', 'Enter a whole number of shares between 0 and 1,000,000.');
      return;
    }

    setBusyRequestId(request.id);
    try {
      await api.post(`/members/share-commitments/${request.id}/apply`, {
        requested_share_count: count,
        requested_share_amount: Number((count * SHARE_PRICE).toFixed(2)),
      });
      onNotify('success', `Approved commitment change applied for ${request.member_name_snapshot}.`);
      await loadRequests();
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to apply the approved commitment change.');
    } finally {
      setBusyRequestId(null);
    }
  };

  const isMember = user.role === 'member';
  const isChairperson = user.role === 'chairperson';
  const canApply = user.role === 'finance';
  const pendingCount = requests.filter((request) => request.status === 'pending').length;
  const approvedCount = requests.filter((request) => request.status === 'approved').length;
  const requestedAmount = Number(shareCount || 0) * SHARE_PRICE;

  return (
    <div className="space-y-6">
      <header className="rounded-2xl bg-gradient-to-r from-sky-900 to-blue-800 p-6 text-white shadow-sm">
        <div className="flex items-start gap-3">
          <FileCheck2 className="mt-1 shrink-0" size={24} />
          <div>
            <h1 className="text-xl font-bold">Share Commitment Modifications</h1>
            <p className="mt-1 max-w-3xl text-sm text-sky-100">
              Member requests require Chairperson approval. New approvals take effect immediately;
              earlier approvals awaiting application remain available to Finance.
            </p>
          </div>
        </div>
      </header>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span>{loadError}</span>
          <button type="button" onClick={() => void loadRequests()} className="font-semibold underline">
            Retry
          </button>
        </div>
      )}

      {isMember && currentCommitment && (
        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm font-medium text-slate-500">Current committed shares</p>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {formatAccountingNumber(currentCommitment.share_count || 0)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm font-medium text-slate-500">Current committed value</p>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {formatAmount(currentCommitment.share_value)}
            </p>
          </div>
        </section>
      )}

      {isMember && (
        <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Request a commitment change</h2>
            <p className="mt-1 text-sm text-slate-600">
              Your commitment changes only after the Chairperson approves your request.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">
              New committed shares
              <input
                type="number"
                min="0"
                max="1000000"
                step="1"
                required
                value={shareCount}
                onChange={(event) => setShareCount(event.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal"
              />
              <span className="mt-1 block text-xs font-normal text-slate-500">
                Proposed value: {formatAmount(requestedAmount)}
              </span>
            </label>
            <label className="text-sm font-semibold text-slate-700">
              Reason for the change
              <textarea
                required
                maxLength={1000}
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal"
                placeholder="Explain why you want to increase or decrease your commitment."
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-sky-800 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? 'Submitting…' : 'Submit for Chairperson approval'}
          </button>
        </form>
      )}

      {!isMember && (
        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
            <p className="text-sm font-medium text-amber-900">Awaiting Chairperson decision</p>
            <p className="mt-1 text-2xl font-bold text-amber-950">{pendingCount}</p>
          </div>
          <div className="rounded-xl border border-sky-200 bg-sky-50 p-5">
            <p className="text-sm font-medium text-sky-900">Approved, awaiting Finance</p>
            <p className="mt-1 text-2xl font-bold text-sky-950">{approvedCount}</p>
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-lg font-bold text-slate-900">Request history</h2>
          {loading && <span role="status" className="text-sm text-slate-500">Loading…</span>}
        </div>
        {!loading && requests.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">No share commitment requests found.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {requests.map((request) => (
              <article key={request.id} className="space-y-4 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {isMember
                        ? `${request.direction === 'increase' ? 'Increase' : 'Decrease'} request`
                        : `${request.member_name_snapshot} · ${request.member_code_snapshot}`}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      {formatAccountingNumber(request.previous_share_count)} shares ({formatAmount(request.previous_share_amount)})
                      {' → '}
                      {formatAccountingNumber(request.requested_share_count)} shares ({formatAmount(request.requested_share_amount)})
                    </p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${statusClass(request.status)}`}>
                    {request.status}
                  </span>
                </div>

                <div className="grid gap-3 text-sm text-slate-600 sm:grid-cols-2 lg:grid-cols-4">
                  <p><span className="block text-xs text-slate-400">Requested by</span>{request.requester_name_snapshot}</p>
                  <p><span className="block text-xs text-slate-400">Submitted</span>{formatDate(request.requested_at)}</p>
                  <p>
                    <span className="block text-xs text-slate-400">Chairperson decision</span>
                    {request.chairperson_name_snapshot
                      ? `${request.chairperson_name_snapshot} · ${formatDate(request.decided_at)}`
                      : 'Awaiting review'}
                  </p>
                  <p>
                    <span className="block text-xs text-slate-400">Applied by</span>
                    {request.applied_by_name_snapshot
                      ? `${request.applied_by_name_snapshot} · ${formatDate(request.applied_at)}`
                      : 'Not applied'}
                  </p>
                </div>
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
                  <strong>Reason ({request.direction}):</strong> {request.reason}
                </p>
                <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
                  <label className="text-sm font-semibold text-slate-700">
                    Committed shares
                    <input
                      type="number"
                      min="0"
                      max="1000000"
                      step="1"
                      value={approvedShareCounts[request.id] ?? request.requested_share_count}
                      disabled={!canApply || request.status !== 'approved'}
                      onChange={(event) => setApprovedShareCounts((counts) => ({
                        ...counts,
                        [request.id]: event.target.value,
                      }))}
                      className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal disabled:bg-slate-200 disabled:text-slate-600"
                    />
                    <span className="mt-1 block text-xs font-normal text-slate-500">
                      Locked until Chairperson approval; application must match the approved request.
                    </span>
                  </label>
                  <div className="text-sm font-semibold text-slate-700">
                    Committed value
                    <p className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal">
                      {formatAmount(Number(approvedShareCounts[request.id] ?? request.requested_share_count) * SHARE_PRICE)}
                    </p>
                    <span className="mt-1 block text-xs font-normal text-slate-500">
                      Calculated at {formatCurrency(SHARE_PRICE)} per share.
                    </span>
                  </div>
                </div>
                {request.decision_note && (
                  <p className="text-sm text-slate-600">
                    <strong>Chairperson note:</strong> {request.decision_note}
                  </p>
                )}

                {isChairperson && request.status === 'pending' && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyRequestId === request.id}
                      onClick={() => void handleDecision(request, 'approve')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                    >
                      <Check size={16} /> Approve
                    </button>
                    <button
                      type="button"
                      disabled={busyRequestId === request.id}
                      onClick={() => void handleDecision(request, 'reject')}
                      className="inline-flex items-center gap-1 rounded-lg bg-red-700 px-3 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
                    >
                      <X size={16} /> Reject
                    </button>
                  </div>
                )}
                {canApply && request.status === 'approved' && (
                  <button
                    type="button"
                    disabled={busyRequestId === request.id}
                    onClick={() => void handleApply(request)}
                    className="inline-flex items-center gap-2 rounded-lg bg-sky-800 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-900 disabled:opacity-60"
                  >
                    {request.direction === 'increase' ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                    {busyRequestId === request.id ? 'Applying…' : 'Apply approved commitment'}
                  </button>
                )}
                {request.status === 'pending' && (
                  <p className="inline-flex items-center gap-1 text-xs font-medium text-amber-800">
                    <Clock3 size={14} /> No commitment values are changed while this request is pending.
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
      {isMember && memberProfile?.id && (
        <p className="text-xs text-slate-500">Requests are tied to your member account and visible only to you and authorized staff.</p>
      )}
    </div>
  );
}
