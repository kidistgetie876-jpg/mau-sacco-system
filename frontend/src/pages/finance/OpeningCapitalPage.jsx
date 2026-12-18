import { useEffect, useState } from 'react';
import api from '../../api/client';
import OfficialBankAccount from '../../components/OfficialBankAccount';
import { formatCurrency, formatEthiopianDate, getCurrencyUnit } from '../../utils/ethiopianAccounting';
import { useLanguage } from '../../i18n/useLanguage';

const formatEtb = (value) => formatCurrency(value);

export default function OpeningCapitalPage({ settings = [], onNotify }) {
  const { t } = useLanguage();
  const [form, setForm] = useState(() => {
    const now = new Date();
    return {
      amount: '',
      entry_date: new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10),
      bank_reference: '',
      description: '',
    };
  });
  const [treasurySummary, setTreasurySummary] = useState(null);
  const [summaryError, setSummaryError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    const loadSummary = async () => {
      try {
        const response = await api.get('/reports/treasury-summary');
        if (active) {
          setTreasurySummary(response.data);
          setSummaryError('');
        }
      } catch (error) {
        if (active) {
          setSummaryError(error.response?.data?.error || 'Could not load the establishment capital summary.');
        }
      }
    };

    void loadSummary();
    const intervalId = window.setInterval(loadSummary, 30000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const response = await api.post('/ledger/establishment-capital', {
        ...form,
        amount: Number(form.amount),
      });
      setTreasurySummary(response.data.treasury_summary);
      onNotify('success', response.data.message);
      setForm((current) => ({ ...current, amount: '', bank_reference: '', description: '' }));
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Could not record establishment capital.');
    } finally {
      setSubmitting(false);
    }
  };

  const entries = treasurySummary?.establishment_capital_entries || [];

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">{t('Opening / Seed Capital')}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {t('Record establishment funding as treasury income, not member savings.')}
        </p>
      </header>
      {summaryError && (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {summaryError}
        </p>
      )}
      <section className="space-y-4 rounded-xl border border-sky-200 bg-white p-5 shadow-sm">
        <div>
          <h2 className="font-bold text-slate-900">{t('Record Cooperative Opening / Seed Capital')}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {t('This records establishment funding as treasury income, not member savings.')}
          </p>
        </div>
        <OfficialBankAccount settings={settings} />
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-600">
              {t('Amount')} ({getCurrencyUnit()})
              <input
                type="number"
                min="0.01"
                step="0.01"
                required
                value={form.amount}
                onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              {t('Entry Date')}
              <input
                type="date"
                required
                value={form.entry_date}
                onChange={(event) => setForm((current) => ({ ...current, entry_date: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              {t('Reference / Voucher Number')}
              <input
                type="text"
                required
                value={form.bank_reference}
                onChange={(event) => setForm((current) => ({ ...current, bank_reference: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              {t('Source Note')}
              <input
                type="text"
                required
                value={form.description}
                onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                placeholder={t('University establishment support')}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? t('Recording...') : t('Record Opening Capital')}
          </button>
        </form>
      </section>
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-bold text-slate-900">{t('Recent Establishment / Seed Capital Entries')}</h2>
          <strong className="text-sky-800">
            {formatEtb(treasurySummary?.establishment_capital_total)}
          </strong>
        </div>
        {entries.length === 0 ? (
          <p className="text-sm text-slate-500">{t('No establishment capital entries recorded.')}</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {entries.map((entry) => (
              <li key={entry.id} className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-2">
                <span>{entry.description} · {entry.bank_reference} · {formatEthiopianDate(entry.entry_date)}</span>
                <strong>{formatEtb(entry.amount)}</strong>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
