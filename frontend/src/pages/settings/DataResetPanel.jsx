import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw, X } from 'lucide-react';
import api from '../../api/client';

const TARGET_OPTIONS = {
  ledger_treasury: {
    title: 'Ledger & Treasury Transactions',
    description: 'Remove ledger entries except member-linked registration fee income. Member savings and share balances are not changed.',
  },
  reports: {
    title: 'Reports & Summaries',
    description: 'Clear stored report/cache rows if present. Live reports are recalculated from source records.',
  },
  payroll_batches: {
    title: 'Payroll Batches',
    description: 'Remove pending, unposted batches and their items. Approved, posted, and receipted batches are protected.',
  },
  warnings: {
    title: 'Warnings',
    description: 'Remove warning history and reset warning counters. Dismissed member statuses are not reinstated.',
  },
  membership_requests: {
    title: 'Pending Membership Requests',
    description: 'Remove pending applications only. Active members, user accounts, and university staff records are retained.',
  },
};

function formatEtb(value) {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `${amount.toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`
    : '0.00 ETB';
}

function getTargetCount(target, summary) {
  const data = summary?.[target];
  if (!data) return 'Loading…';
  if (target === 'ledger_treasury' || target === 'reports') return `${data.count} record(s)`;
  if (target === 'payroll_batches') {
    return `${data.pending_count} pending batch(es), ${data.item_count} item(s)`;
  }
  if (target === 'warnings') {
    return `${data.count} warning(s), ${data.members_with_warning_count} member counter(s)`;
  }
  return `${data.pending_count} pending request(s)`;
}

function getTargetBlockers(target, summary) {
  const data = summary?.[target];
  if (target === 'ledger_treasury') return data?.blockers || [];
  if (target === 'reports') return data?.blockers || [];
  if (target === 'membership_requests') return data?.blockers || [];
  return [];
}

function describeDeletedRows(deleted = {}) {
  const labels = {
    ledger_treasury: 'ledger row(s)',
    payroll_batches: 'payroll batch(es)',
    payroll_items: 'payroll item(s)',
    warnings: 'warning(s)',
    warning_counters_reset: 'member warning counter(s)',
    membership_requests: 'pending application(s)',
  };
  const rows = [];
  for (const [key, count] of Object.entries(deleted)) {
    if (key === 'reports' && count && typeof count === 'object') {
      for (const [table, removed] of Object.entries(count)) rows.push(`${removed} row(s) from ${table}`);
    } else if (typeof count === 'number') {
      rows.push(`${count} ${labels[key] || key}`);
    }
  }
  return rows;
}

export default function DataResetPanel({ allowedTargets, onRefresh }) {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedTargets, setSelectedTargets] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState('');
  const [confirmationChecked, setConfirmationChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetResult, setResetResult] = useState(null);
  const [refreshError, setRefreshError] = useState('');
  const targetsKey = useMemo(() => selectedTargets.slice().sort().join(','), [selectedTargets]);
  const allowedTargetsKey = useMemo(() => allowedTargets.join(','), [allowedTargets]);

  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;
    api.get('/system/reset-data/summary', {
      params: {
        targets: targetsKey,
      },
    })
      .then(({ data }) => {
        if (active) setSummary(data);
      })
      .catch((error) => {
        if (active) setSummaryError(error.response?.data?.error || 'Could not load reset preview.');
      })
      .finally(() => {
        if (active) setLoadingSummary(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, targetsKey, allowedTargetsKey]);

  const blockedSelection = selectedTargets.some(
    (target) => getTargetBlockers(target, summary).length > 0
  );

  const toggleTarget = (target) => {
    setLoadingSummary(true);
    setSummaryError('');
    setSelectedTargets((current) => (
      current.includes(target)
        ? current.filter((item) => item !== target)
        : [...current, target]
    ));
    setConfirmationChecked(false);
    setResetError('');
    setResetResult(null);
  };

  const openModal = () => {
    setLoadingSummary(true);
    setSummaryError('');
    setSelectedTargets([]);
    setConfirmationChecked(false);
    setResetError('');
    setRefreshError('');
    setResetResult(null);
    setIsOpen(true);
  };

  const closeModal = () => {
    if (submitting) return;
    setIsOpen(false);
  };

  const submitReset = async (event) => {
    event.preventDefault();
    if (!selectedTargets.length || !confirmationChecked || blockedSelection) return;
    setSubmitting(true);
    setResetError('');
    setRefreshError('');
    try {
      const { data } = await api.post('/system/reset-data', {
        targets: selectedTargets,
        confirmed: true,
      });
      setSummary(data.summary);
      setResetResult(data);
      setSelectedTargets([]);
      setConfirmationChecked(false);
      try {
        await onRefresh?.();
      } catch {
        setRefreshError('Reset succeeded, but the page could not refresh its data automatically. Reload the page to see current values.');
      }
    } catch (error) {
      setResetError(error.response?.data?.error || 'The selected data could not be cleared.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <section className="rounded-xl border border-rose-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Selective Data Reset</h2>
            <p className="mt-1 max-w-3xl text-sm text-slate-600">
              Preview and clear only the categories you select. Users, roles, university staff,
              system settings, and active member records are protected.
            </p>
          </div>
          <button
            type="button"
            onClick={openModal}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-100"
          >
            <RotateCcw size={16} /> Clear / Reset Data
          </button>
        </div>
        {resetResult && (
          <div role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <p className="font-semibold">{resetResult.message}</p>
            {describeDeletedRows(resetResult.deleted).length > 0 && (
              <ul className="mt-2 list-inside list-disc">
                {describeDeletedRows(resetResult.deleted).map((line) => <li key={line}>{line}</li>)}
              </ul>
            )}
            {resetResult.financial_balances && (
              <p className="mt-2">
                Total income: {formatEtb(resetResult.financial_balances.total_income)} ·
                {' '}Total expense: {formatEtb(resetResult.financial_balances.total_expense)} ·
                {' '}Treasury balance: {formatEtb(resetResult.financial_balances.treasury_balance)}
              </p>
            )}
            {refreshError && <p role="alert" className="mt-2 text-amber-900">{refreshError}</p>}
          </div>
        )}
      </section>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="data-reset-title"
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="data-reset-title" className="text-xl font-bold text-slate-900">Clear selected data</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Counts refresh from SQLite as you select categories. Cleared records cannot be restored from this screen.
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={submitting}
                aria-label="Close data reset dialog"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-5 space-y-3">
              {allowedTargets.map((target) => {
                const option = TARGET_OPTIONS[target];
                const targetSummary = summary?.[target];
                const blockers = getTargetBlockers(target, summary);
                const checked = selectedTargets.includes(target);
                return (
                  <label
                    key={target}
                    className={`block rounded-lg border p-4 ${
                      checked ? 'border-rose-300 bg-rose-50/60' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <span className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTarget(target)}
                        disabled={loadingSummary || submitting}
                        className="mt-1 h-4 w-4 accent-rose-700"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="font-semibold text-slate-900">{option.title}</span>
                          <span className="text-xs font-semibold text-slate-600">{getTargetCount(target, summary)}</span>
                        </span>
                        <span className="mt-1 block text-sm text-slate-600">{option.description}</span>
                        {target === 'ledger_treasury' && targetSummary && (
                          <span className="mt-2 block text-xs text-slate-500">
                            Income {formatEtb(targetSummary.total_income)} · Expense {formatEtb(targetSummary.total_expense)} ·
                            {' '}Treasury {formatEtb(targetSummary.treasury_balance)}
                          </span>
                        )}
                        {target === 'ledger_treasury' && targetSummary?.preserved_registration_fee_count > 0 && (
                          <span className="mt-1 block text-xs text-sky-800">
                            {targetSummary.preserved_registration_fee_count} member registration fee(s), totaling{' '}
                            {formatEtb(targetSummary.preserved_registration_fee_total)}, will be retained.
                          </span>
                        )}
                        {target === 'payroll_batches' && targetSummary?.protected_count > 0 && (
                          <span className="mt-2 block text-xs text-amber-800">
                            {targetSummary.protected_count} other batch(es), including approved/posted records, will be retained.
                          </span>
                        )}
                        {blockers.length > 0 && (
                          <span role="alert" className="mt-2 block text-xs font-medium text-red-700">
                            This category has linked records and cannot be cleared safely until those are resolved.
                          </span>
                        )}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
              <p className="flex items-start gap-2">
                <AlertTriangle size={17} className="mt-0.5 shrink-0" />
                <span>
                  University staff and user accounts/roles are never deleted here. Active members and their balances are
                  preserved; clearing other ledger rows retains member registration-fee income in treasury and does not
                  change passbook savings or shares.
                  Record IDs are not reused so audit references remain safe.
                </span>
              </p>
            </div>

            {resetError && (
              <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {resetError}
              </p>
            )}
            {summaryError && (
              <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {summaryError}
              </p>
            )}
            {resetResult && (
              <p role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                {resetResult.message}
              </p>
            )}

            <form onSubmit={submitReset} className="mt-5">
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={confirmationChecked}
                  onChange={(event) => setConfirmationChecked(event.target.checked)}
                  disabled={submitting || !selectedTargets.length}
                  className="mt-0.5 h-4 w-4 accent-rose-700"
                />
                <span>I have reviewed the counts and understand that selected records will be permanently cleared.</span>
              </label>
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={submitting}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={
                    loadingSummary ||
                    Boolean(summaryError) ||
                    submitting ||
                    !selectedTargets.length ||
                    !confirmationChecked ||
                    blockedSelection
                  }
                  className="inline-flex items-center gap-2 rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? <RefreshCw size={15} className="animate-spin" /> : <RotateCcw size={15} />}
                  {submitting ? 'Clearing…' : 'Clear selected data'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
