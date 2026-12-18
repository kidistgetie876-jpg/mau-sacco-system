import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/client';
import { useLanguage } from '../../i18n/useLanguage';
import { getCurrentCalendarPeriod } from '../../utils/calendar';
import { formatCurrency, getCurrencyUnit } from '../../utils/ethiopianAccounting';

const formatEtb = (value) => formatCurrency(value);

export default function FinanceMemberSalariesPage() {
  const { t } = useLanguage();
  const { month_name: monthName, budget_year: budgetYear } = getCurrentCalendarPeriod();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const loadRoster = async () => {
      try {
        const response = await api.get('/payroll/finance-roster', {
          params: { month_name: monthName, budget_year: budgetYear },
        });
        if (active) {
          setRows(Array.isArray(response.data?.rows) ? response.data.rows : []);
          setError('');
        }
      } catch (requestError) {
        if (active) {
          setError(requestError.response?.data?.error || 'Could not load active member salary deductions.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadRoster();
    const intervalId = window.setInterval(loadRoster, 30000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [budgetYear, monthName]);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-sky-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">{t('Active Member Salary & Payroll Deductions')}</h1>
            <p className="mt-1 text-sm text-slate-600">
              {t('Current payroll forecast')} · {t(monthName)} {budgetYear}
            </p>
          </div>
          <Link
            to="/payroll"
            className="rounded-lg bg-blue-900 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            {t('Open Monthly Payroll workflow')}
          </Link>
        </div>
        <p className="mb-4 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">
          {t('This is a read-only payroll forecast. Deduction authorization, Finance submission, and Accountant approval remain in Monthly Payroll.')}
        </p>
        <div className="mb-4 flex justify-end">
          <span className="text-sm font-semibold text-slate-600">
            {rows.length} {t('active members')}
          </span>
        </div>
        {error && (
          <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        )}
        {loading ? (
          <p role="status" className="rounded-lg bg-slate-50 p-5 text-center text-sm text-slate-500">
            {t('Loading active member salaries and deductions…')}
          </p>
        ) : rows.length === 0 ? (
          <p className="rounded-lg bg-slate-50 p-5 text-center text-sm text-slate-500">
            {t('No active cooperative members were found.')}
          </p>
        ) : (
          <div className="space-y-3">
            {rows.map((row) => {
              const salary = Number(row.monthly_salary);
              const hasSalary = Number.isFinite(salary) && salary > 0;
              const totalDeduction = Number(row.total_amount || 0);
              return (
                <article
                  key={row.member_id}
                  className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]"
                >
                  <section className="rounded-lg border border-sky-200 bg-sky-50 p-4">
                    <h2 className="mb-3 text-sm font-bold text-sky-950">{t('Member & Salary')}</h2>
                    <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Member ID')}</dt>
                        <dd className="mt-1 font-semibold text-slate-900">{row.member_code || row.ledger_no || row.member_id}</dd>
                        {row.ledger_no && row.member_code && (
                          <dd className="mt-0.5 text-xs text-slate-600">{t('Ledger ID')}: {row.ledger_no}</dd>
                        )}
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Full Name')}</dt>
                        <dd className="mt-1 font-semibold text-slate-900">{row.full_name || '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Monthly Salary')} ({getCurrencyUnit()})</dt>
                        <dd className="mt-1 font-semibold tabular-nums text-slate-900">
                          {hasSalary ? formatEtb(salary) : t('Not set')}
                        </dd>
                      </div>
                    </dl>
                  </section>
                  <section className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                    <h2 className="mb-3 text-sm font-bold text-emerald-950">{t('Salary Deductions')}</h2>
                    <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Share Deduction')} ({getCurrencyUnit()})</dt>
                        <dd className="mt-1 font-semibold tabular-nums text-slate-900">{formatEtb(row.share_amount)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Regular Saving Deduction')} ({getCurrencyUnit()})</dt>
                        <dd className="mt-1 font-semibold tabular-nums text-slate-900">{formatEtb(row.saving_amount)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Loan Repayment')} ({getCurrencyUnit()})</dt>
                        <dd className="mt-1 font-semibold tabular-nums text-slate-900">{formatEtb(row.loan_repayment_amount)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Total Deduction')} ({getCurrencyUnit()})</dt>
                        <dd className="mt-1 font-bold tabular-nums text-blue-900">{formatEtb(totalDeduction)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Remaining Salary')} ({getCurrencyUnit()})</dt>
                        <dd className="mt-1 font-bold tabular-nums text-emerald-900">
                          {hasSalary ? formatEtb(salary - totalDeduction) : '—'}
                        </dd>
                      </div>
                    </dl>
                  </section>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
