import { useEffect, useState } from 'react';
import api from '../../api/client';
import { CALENDAR_MONTHS, getCurrentCalendarPeriod } from '../../utils/calendar';
import {
  notifySavingInterestPeriodsChanged,
  subscribeToSavingInterestPeriodChanges,
} from '../../utils/savingInterestPeriods';
import { useLanguage } from '../../i18n/useLanguage';

function getInterestDateDefaults(monthName, budgetYear) {
  const monthIndex = CALENDAR_MONTHS.indexOf(monthName);
  if (monthIndex < 0 || !Number.isInteger(Number(budgetYear))) {
    return { startDate: '', endDate: '', creditedDate: '' };
  }
  const year = Number(budgetYear);
  const month = String(monthIndex + 1).padStart(2, '0');
  const endDay = String(new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()).padStart(2, '0');
  const startDate = `${year}-${month}-01`;
  const endDate = `${year}-${month}-${endDay}`;
  return { startDate, endDate, creditedDate: endDate };
}

export default function SavingMonthlyManagementPage({ onNotify }) {
  const { t } = useLanguage();
  const [budgetYear, setBudgetYear] = useState(
    () => getCurrentCalendarPeriod().budget_year
  );
  const [authorizations, setAuthorizations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [targetRole, setTargetRole] = useState('accountant');
  const [monthName, setMonthName] = useState(() => getCurrentCalendarPeriod().month_name);
  const [reason, setReason] = useState('');
  const [interestBudgetYear, setInterestBudgetYear] = useState(
    () => getCurrentCalendarPeriod().budget_year
  );
  const [interestMonthName, setInterestMonthName] = useState(
    () => getCurrentCalendarPeriod().month_name
  );
  const [interestWindows, setInterestWindows] = useState([]);
  const [interestWindowsLoading, setInterestWindowsLoading] = useState(true);
  const [interestSubmitting, setInterestSubmitting] = useState(false);
  const [interestDraft, setInterestDraft] = useState(null);
  const interestPeriodLabel = `${interestMonthName}/${interestBudgetYear}`;
  const selectedInterestWindow = interestWindows.find(
    (period) => period.period === interestPeriodLabel
  );
  const activeInterestWindow = interestWindows.find((period) => period.active);
  const otherActiveInterestWindow =
    activeInterestWindow?.period !== interestPeriodLabel ? activeInterestWindow : null;
  const interestDateDefaults = getInterestDateDefaults(interestMonthName, interestBudgetYear);
  const draftMatchesInterestPeriod = interestDraft?.period === interestPeriodLabel;
  const interestStartDate = draftMatchesInterestPeriod
    ? interestDraft.startDate
    : selectedInterestWindow?.interest_start_date || interestDateDefaults.startDate;
  const interestEndDate = draftMatchesInterestPeriod
    ? interestDraft.endDate
    : selectedInterestWindow?.interest_end_date || interestDateDefaults.endDate;
  const interestCreditedDate = draftMatchesInterestPeriod
    ? interestDraft.creditedDate
    : selectedInterestWindow?.interest_credited_date || interestDateDefaults.creditedDate;
  const interestReason = draftMatchesInterestPeriod
    ? interestDraft.reason
    : selectedInterestWindow?.reason || '';
  const interestDatesValid = Boolean(
    interestStartDate &&
    interestEndDate &&
    interestCreditedDate &&
    interestStartDate < interestEndDate &&
    interestCreditedDate >= interestEndDate
  );
  const selectedInterestStatus = interestWindowsLoading
    ? t('Loading...')
    : selectedInterestWindow?.processed
      ? t('Processed')
      : selectedInterestWindow?.active
        ? t('Active')
        : t('Closed');

  const updateInterestDraft = (field, value) => {
    setInterestDraft((current) => {
      const base = current?.period === interestPeriodLabel
        ? current
        : {
          period: interestPeriodLabel,
          startDate: interestStartDate,
          endDate: interestEndDate,
          creditedDate: interestCreditedDate,
          reason: interestReason,
        };
      return { ...base, [field]: value };
    });
  };

  const loadAuthorizations = async () => {
    setLoading(true);
    try {
      const response = await api.get('/savings/role-authorizations');
      setAuthorizations(Array.isArray(response.data) ? response.data.filter(Boolean) : []);
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Could not load role authorizations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAuthorizations();
  }, [budgetYear, onNotify]);

  useEffect(() => {
    let active = true;
    const refreshInterestWindows = async (showLoading = false) => {
      if (showLoading) setInterestWindowsLoading(true);
      try {
        const response = await api.get('/savings/interest-windows', {
          params: { budget_year: interestBudgetYear },
          cache: 'no-store',
        });
        if (active) setInterestWindows(Array.isArray(response.data) ? response.data : []);
      } catch (error) {
        if (active) {
          onNotify('error', error.response?.data?.error || 'Could not load INTEREST periods.');
        }
      } finally {
        if (active) setInterestWindowsLoading(false);
      }
    };
    const refresh = () => { void refreshInterestWindows(); };
    void refreshInterestWindows(true);
    const intervalId = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    const unsubscribe = subscribeToSavingInterestPeriodChanges(refresh);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refresh);
      unsubscribe();
    };
  }, [interestBudgetYear, onNotify]);

  const submitAuthorization = async (authorization, fallbackError, clearReason = false) => {
    setSubmitting(true);
    try {
      const response = await api.post('/savings/role-authorizations', authorization);
      if (clearReason) setReason('');
      onNotify('success', response.data.message);
      await loadAuthorizations();
    } catch (error) {
      onNotify('error', error.response?.data?.error || fallbackError);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenAuthorization = async (event) => {
    event.preventDefault();
    if (!reason.trim()) {
      onNotify('error', 'A reason is required before opening access.');
      return;
    }
    return submitAuthorization({
      role: targetRole,
      month_name: monthName,
      budget_year: budgetYear,
      reason: reason.trim(),
    }, 'Could not open role authorization.', true);
  };

  const handleReopenAuthorization = (authorization) => submitAuthorization({
    role: authorization.role,
    month_name: authorization.month_name,
    budget_year: authorization.budget_year,
    reason: `Authorization reopened by Chairperson for ${authorization.period}.`,
  }, 'Could not reopen role authorization.');

  const handleCloseAuthorization = async (authorization) => {
    setSubmitting(true);
    try {
      const response = await api.patch(
        `/savings/role-authorizations/${authorization.id}/close`,
        { reason: 'Closed by Chairperson.' }
      );
      onNotify('success', response.data.message);
      await loadAuthorizations();
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Could not close role authorization.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveInterestWindow = async (status, target = {
    month_name: interestMonthName,
    budget_year: interestBudgetYear,
    period: interestPeriodLabel,
  }) => {
    const reason = status === 'open'
      ? interestReason.trim()
      : `Closed by Chairperson from Saving Monthly Management.`;
    if (status === 'open') {
      if (!reason) {
        onNotify('error', 'A reason is required to open an INTEREST period.');
        return;
      }
      if (!interestDatesValid) {
        onNotify('error', 'Enter valid INTEREST dates. End Date must follow Start Date, and Credited Date must be on or after End Date.');
        return;
      }
      if (selectedInterestWindow?.processed) {
        onNotify('error', 'Interest has already been processed for this period.');
        return;
      }
      if (otherActiveInterestWindow) {
        onNotify('error', `Close the active INTEREST period for ${otherActiveInterestWindow.period} before opening another period.`);
        return;
      }
    }

    setInterestSubmitting(true);
    try {
      const response = await api.put(
        `/savings/interest-windows/${target.budget_year}/${encodeURIComponent(target.month_name)}`,
        {
          status,
          reason,
          ...(status === 'open' ? {
            interest_start_date: interestStartDate,
            interest_end_date: interestEndDate,
            interest_credited_date: interestCreditedDate,
          } : {}),
        }
      );
      const updatedWindow = response.data.authorization;
      setInterestWindows((current) => current.map((period) =>
        period.period === updatedWindow.period ? { ...period, ...updatedWindow } : period
      ));
      if (status === 'open' || target.period === interestPeriodLabel) {
        setInterestDraft(null);
      }
      notifySavingInterestPeriodsChanged();
      onNotify('success', response.data.message);
      try {
        const refreshed = await api.get('/savings/interest-windows', {
          params: { budget_year: interestBudgetYear },
          cache: 'no-store',
        });
        setInterestWindows(Array.isArray(refreshed.data) ? refreshed.data : []);
      } catch (refreshError) {
        onNotify(
          'error',
          refreshError.response?.data?.error || t('Authorization changed, but the period list could not be refreshed.')
        );
      }
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Unable to update the INTEREST period.');
    } finally {
      setInterestSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <header className="border-b border-slate-200 pb-4">
        <h1 className="text-xl font-bold text-slate-900">{t('Role & Month Authorization')}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {t('Select a role and month, provide the reason, and open direct access. The selected role receives a notification.')}
        </p>
      </header>

      <form onSubmit={handleOpenAuthorization} className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="grid gap-4 md:grid-cols-4">
          <label className="text-xs font-semibold text-slate-600">
            {t('Role')}
            <select value={targetRole} onChange={(event) => setTargetRole(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900">
              <option value="accountant">Accountant</option>
              <option value="finance">Finance</option>
              <option value="member">Member</option>
              <option value="loan_committee">Loan Committee</option>
              <option value="auditor">Auditor</option>
              <option value="chairperson">Chairperson</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">
            {t('Month')}
            <select value={monthName} onChange={(event) => setMonthName(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900">
              {CALENDAR_MONTHS.map((month) => <option key={month} value={month}>{month}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">
            {t('Budget Year')}
            <input type="number" min="1" max="9999" step="1" value={budgetYear} onChange={(event) => {
              const year = Number(event.target.value);
              if (Number.isInteger(year) && year >= 1 && year <= 9999) setBudgetYear(year);
            }} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900" />
          </label>
          <div className="md:pt-5">
            <button type="submit" disabled={submitting || !reason.trim()} className="w-full rounded-lg bg-blue-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
              {submitting ? t('Opening access...') : t('Open Access & Notify Role')}
            </button>
          </div>
        </div>
        <label className="mt-4 block text-xs font-semibold text-slate-600">
          {t('Reason')}
          <textarea value={reason} maxLength={500} required rows={3} onChange={(event) => setReason(event.target.value)} placeholder={t('Authorize this role to execute the workflow for the selected month.')} className="mt-1 w-full resize-none rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900" />
        </label>
      </form>

      <section className="rounded-lg border border-violet-200 bg-white p-5">
        <div className="mb-4">
          <h2 className="text-sm font-bold text-violet-950">{t('Saving INTEREST Periods')}</h2>
          <p className="mt-1 text-xs text-slate-600">
            {t('Configure period dates and authorize interest. Close the active period here before opening the next one.')}
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="text-xs font-semibold text-slate-600">
            {t('Month')}
            <select
              value={interestMonthName}
              onChange={(event) => {
                setInterestDraft(null);
                setInterestMonthName(event.target.value);
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            >
              {CALENDAR_MONTHS.map((month) => <option key={month} value={month}>{month}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">
            {t('Budget Year')}
            <input
              type="number"
              min="1"
              max="9999"
              step="1"
              value={interestBudgetYear}
              onChange={(event) => {
                const year = Number(event.target.value);
                if (Number.isInteger(year) && year >= 1 && year <= 9999) {
                  setInterestDraft(null);
                  setInterestBudgetYear(year);
                }
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
          </label>
          <div className="flex items-end">
            <div className="rounded bg-violet-50 px-3 py-2.5 text-sm text-violet-950">
              <p className="font-semibold">{t('Selected Period')}: {interestPeriodLabel}</p>
              <p className="mt-1 text-xs">{t('Status')}: <strong>{selectedInterestStatus}</strong></p>
            </div>
          </div>
          <label className="text-xs font-semibold text-slate-600">
            {t('Start Date')}
            <input
              type="date"
              value={interestStartDate}
              onChange={(event) => updateInterestDraft('startDate', event.target.value)}
              disabled={interestWindowsLoading || selectedInterestWindow?.processed}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            {t('End Date')}
            <input
              type="date"
              min={interestStartDate || undefined}
              value={interestEndDate}
              onChange={(event) => updateInterestDraft('endDate', event.target.value)}
              disabled={interestWindowsLoading || selectedInterestWindow?.processed}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            {t('Interest Credited Date')}
            <input
              type="date"
              min={interestEndDate || undefined}
              value={interestCreditedDate}
              onChange={(event) => updateInterestDraft('creditedDate', event.target.value)}
              disabled={interestWindowsLoading || selectedInterestWindow?.processed}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
          </label>
        </div>
        <label className="mt-3 block text-xs font-semibold text-slate-600">
          {t('Authorization reason')}
          <textarea
            value={interestReason}
            onChange={(event) => updateInterestDraft('reason', event.target.value)}
            maxLength={500}
            rows={2}
            className="mt-1 w-full resize-none rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
          />
        </label>
        {otherActiveInterestWindow && (
          <p role="alert" className="mt-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
            {t('Close the active INTEREST authorization for {{period}} before opening another period.', {
              period: otherActiveInterestWindow.period,
            })}
          </p>
        )}
        {selectedInterestWindow?.processed && (
          <p className="mt-3 text-xs font-semibold text-amber-800">
            {t('Interest has already been processed for this period.')}
          </p>
        )}
        <button
          type="button"
          onClick={() => handleSaveInterestWindow('open')}
          disabled={
            interestWindowsLoading ||
            interestSubmitting ||
            selectedInterestWindow?.processed ||
            Boolean(otherActiveInterestWindow) ||
            !interestDatesValid ||
            !interestReason.trim()
          }
          className="mt-4 rounded-lg bg-violet-800 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-900 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {interestSubmitting
            ? t('Saving authorization...')
            : selectedInterestWindow?.active
              ? t('Update INTEREST Authorization')
              : t('Open INTEREST Period')}
        </button>

        <div className="mt-5 overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-3 py-2">{t('Period')}</th>
                <th className="px-3 py-2">{t('Start Date')}</th>
                <th className="px-3 py-2">{t('End Date')}</th>
                <th className="px-3 py-2">{t('Interest Credited Date')}</th>
                <th className="px-3 py-2">{t('Status')}</th>
                <th className="px-3 py-2">{t('Action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {interestWindowsLoading ? (
                <tr><td colSpan={6} className="px-3 py-4 text-slate-500">{t('Loading INTEREST authorizations...')}</td></tr>
              ) : interestWindows.length === 0 ? (
                <tr><td colSpan={6} className="px-3 py-4 text-slate-500">{t('No INTEREST periods found for this year.')}</td></tr>
              ) : interestWindows.map((period) => (
                <tr key={period.period}>
                  <td className="px-3 py-2 font-semibold">{period.period}</td>
                  <td className="px-3 py-2">{period.interest_start_date || '—'}</td>
                  <td className="px-3 py-2">{period.interest_end_date || '—'}</td>
                  <td className="px-3 py-2">{period.interest_credited_date || '—'}</td>
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${period.active ? 'bg-emerald-100 text-emerald-800' : period.processed ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-600'}`}>
                      {period.processed ? t('Processed') : period.active ? t('Active') : t('Closed')}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {period.active ? (
                      <button
                        type="button"
                        onClick={() => handleSaveInterestWindow('closed', period)}
                        disabled={interestSubmitting}
                        className="rounded-lg px-3 py-1.5 text-xs font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-50"
                      >
                        {t('Close Period')}
                      </button>
                    ) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-bold text-slate-900">{t('Open Role Authorizations')}</h2>
        </div>
        {loading ? (
          <p className="px-4 py-5 text-sm text-slate-500">{t('Loading authorizations...')}</p>
        ) : authorizations.length === 0 ? (
          <p className="px-4 py-5 text-sm text-slate-500">{t('No role authorizations have been opened.')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">{t('Role')}</th>
                  <th className="px-4 py-3">{t('Month')}</th>
                  <th className="px-4 py-3">{t('Reason')}</th>
                  <th className="px-4 py-3">{t('Opened By')}</th>
                  <th className="px-4 py-3">{t('Status')}</th>
                  <th className="px-4 py-3">{t('Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {authorizations.map((authorization) => (
                  <tr key={authorization.id}>
                    <td className="px-4 py-3 font-semibold capitalize">{authorization.role.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-3 font-semibold">{authorization.period}</td>
                    <td className="max-w-md px-4 py-3 text-slate-600">{authorization.reason}</td>
                    <td className="px-4 py-3">{authorization.opened_by_name || t('Chairperson')}<br /><span className="text-xs text-slate-500">{authorization.opened_at}</span></td>
                    <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${authorization.status === 'open' ? 'bg-emerald-100 text-emerald-800' : authorization.status === 'processed' ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-600'}`}>{authorization.status}</span></td>
                    <td className="px-4 py-3">
                      {authorization.status === 'open' ? (
                        <button type="button" disabled={submitting} onClick={() => handleCloseAuthorization(authorization)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-50">{t('Close Access')}</button>
                      ) : authorization.status === 'closed' ? (
                        <button type="button" disabled={submitting} onClick={() => handleReopenAuthorization(authorization)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-blue-800 ring-1 ring-blue-200 hover:bg-blue-50 disabled:opacity-50">{t('Reopen')}</button>
                      ) : null}
                    </td>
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
