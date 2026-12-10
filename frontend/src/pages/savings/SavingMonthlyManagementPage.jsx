import { useEffect, useState } from 'react';
import api from '../../api/client';
import { CALENDAR_MONTHS, getCurrentCalendarPeriod } from '../../utils/calendar';
import { useLanguage } from '../../i18n/useLanguage';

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

  const handleOpenAuthorization = async (event) => {
    event.preventDefault();
    if (!reason.trim()) {
      onNotify('error', 'A reason is required before opening access.');
      return;
    }
    setSubmitting(true);
    try {
      const response = await api.put('/savings/role-authorizations', {
        role: targetRole,
        month_name: monthName,
        budget_year: budgetYear,
        reason: reason.trim(),
      });
      setReason('');
      onNotify('success', response.data.message);
      await loadAuthorizations();
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Could not open role authorization.');
    } finally {
      setSubmitting(false);
    }
  };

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
                    <td className="px-4 py-3">{authorization.status === 'open' && <button type="button" disabled={submitting} onClick={() => handleCloseAuthorization(authorization)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-50">{t('Close Access')}</button>}</td>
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
