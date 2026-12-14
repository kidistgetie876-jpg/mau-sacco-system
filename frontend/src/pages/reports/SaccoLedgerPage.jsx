import { useEffect, useState } from 'react';
import { BookOpen, RefreshCw } from 'lucide-react';
import api from '../../api/client';
import { useLanguage } from '../../i18n/useLanguage';

const formatEtb = (value) => (
  value === null || value === undefined || value === ''
    ? '—'
    : Number(value).toLocaleString('en-ET', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
);

const formatDateTime = (value) => {
  if (!value) return '—';
  const timestamp = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(timestamp)) {
    const dateOnly = new Date(`${timestamp}T00:00:00`);
    return Number.isNaN(dateOnly.getTime()) ? timestamp : dateOnly.toLocaleDateString();
  }
  const date = new Date(timestamp.replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
};

function SummaryCard({ label, value, tone = 'text-slate-900' }) {
  const { t } = useLanguage();
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-semibold uppercase text-slate-500">{t(label)}</p>
      <p className={`mt-1 text-xl font-bold ${tone}`}>{formatEtb(value)} ETB</p>
    </div>
  );
}

export default function SaccoLedgerPage() {
  const { t } = useLanguage();
  const [filters, setFilters] = useState({
    month: '',
    from_date: '',
    to_date: '',
    category: '',
    search: '',
  });
  const [ledger, setLedger] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const response = await api.get('/ledger/activity-book', { params: filters });
        if (active) setLedger(response.data);
      } catch (requestError) {
        if (active) {
          setError(requestError.response?.data?.error || t('Could not load the SACCO activity book.'));
        }
      } finally {
        if (active) setLoading(false);
      }
    }, filters.search ? 250 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [filters, retry, t]);

  const updateFilter = (name, value) => {
    setFilters((current) => ({ ...current, [name]: value }));
  };
  const summary = ledger?.summary;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <BookOpen size={22} className="text-blue-900" />
            {t('SACCO Ledger / Financial Activity Book')}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {t('Chronological cash movements with references, inflows, outflows, and running balance.')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setRetry((current) => current + 1)}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          {t('Refresh')}
        </button>
      </header>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <SummaryCard label="Selected Period Inflow" value={summary?.current_period_inflow} tone="text-emerald-800" />
        <SummaryCard label="Interest Paid Out" value={summary?.interest_paid_out} tone="text-red-700" />
        <SummaryCard label="Loans Disbursed" value={summary?.loans_disbursed} tone="text-red-700" />
        <SummaryCard label="Loans Repaid" value={summary?.loans_repaid} tone="text-emerald-800" />
        <SummaryCard label="Remaining Balance" value={summary?.remaining_balance} tone="text-blue-900" />
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-xs font-semibold text-slate-600">
            {t('Period / Month')}
            <select
              value={filters.month}
              onChange={(event) => updateFilter('month', event.target.value)}
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">{t('All periods')}</option>
              {(ledger?.available_periods || []).map((period) => (
                <option key={period.value} value={period.value}>{period.label}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">
            {t('Category')}
            <select
              value={filters.category}
              onChange={(event) => updateFilter('category', event.target.value)}
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">{t('All categories')}</option>
              {(ledger?.categories || []).map((category) => (
                <option key={category} value={category}>{t(category)}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">
            {t('From date')}
            <input
              type="date"
              value={filters.from_date}
              onChange={(event) => updateFilter('from_date', event.target.value)}
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            {t('To date')}
            <input
              type="date"
              value={filters.to_date}
              onChange={(event) => updateFilter('to_date', event.target.value)}
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            {t('Search')}
            <input
              type="search"
              value={filters.search}
              onChange={(event) => updateFilter('search', event.target.value)}
              placeholder={t('Description, reference, member...')}
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </label>
        </div>
        {summary && (
          <p className="mt-3 text-xs text-slate-500">
            {t('Showing {{count}} entries for {{period}}. Running balance always includes prior activity.', {
              count: summary.entry_count,
              period: summary.selected_period,
            })}
          </p>
        )}
      </section>

      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="max-h-[65vh] overflow-auto">
          <table className="w-full min-w-[1100px] border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] uppercase text-slate-600">
              <tr>
                <th className="whitespace-nowrap px-3 py-3">{t('Date & Time')}</th>
                <th className="whitespace-nowrap px-3 py-3">{t('Category / Type')}</th>
                <th className="whitespace-nowrap px-3 py-3">{t('Description / Reference')}</th>
                <th className="whitespace-nowrap px-3 py-3 text-right">{t('Inflow (+ ETB)')}</th>
                <th className="whitespace-nowrap px-3 py-3 text-right">{t('Outflow (- ETB)')}</th>
                <th className="whitespace-nowrap px-3 py-3 text-right">{t('Running Balance (ETB)')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ledger?.entries?.map((entry) => (
                <tr key={entry.id} className="align-top hover:bg-slate-50">
                  <td className="whitespace-nowrap px-3 py-3">{formatDateTime(entry.transaction_at)}</td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <span className="font-semibold text-slate-800">{t(entry.category)}</span>
                    <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      entry.transaction_type === 'inflow'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-red-100 text-red-700'
                    }`}>
                      {t(entry.transaction_type)}
                    </span>
                  </td>
                  <td className="max-w-[32rem] whitespace-normal px-3 py-3">
                    <p className="text-slate-800">
                      {entry.description || '—'}
                      {entry.member_name && (
                        <span className="text-slate-500"> · {entry.member_name} ({entry.member_code})</span>
                      )}
                    </p>
                    {entry.reference && <p className="mt-1 break-all font-mono text-[10px] text-slate-500">{entry.reference}</p>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-emerald-800">
                    {entry.inflow ? `${formatEtb(entry.inflow)} ETB` : '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-red-700">
                    {entry.outflow ? `${formatEtb(entry.outflow)} ETB` : '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-blue-900">
                    {formatEtb(entry.running_balance)} ETB
                  </td>
                </tr>
              ))}
              {!loading && ledger?.entries?.length === 0 && (
                <tr>
                  <td colSpan="6" className="px-3 py-8 text-center text-slate-500">
                    {t('No financial activity matches these filters.')}
                  </td>
                </tr>
              )}
              {loading && (
                <tr>
                  <td colSpan="6" className="px-3 py-8 text-center text-slate-500">
                    {t('Loading SACCO financial activity...')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
