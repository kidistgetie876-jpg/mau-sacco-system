import { useEffect, useState } from 'react';
import api from '../api/client';
import { CALENDAR_MONTHS, getCurrentCalendarPeriod } from '../utils/calendar';
import { useLanguage } from '../i18n/useLanguage';

export default function SavingMonthlyManagementPage({ onNotify }) {
  const { t } = useLanguage();
  const [budgetYear, setBudgetYear] = useState(
    () => getCurrentCalendarPeriod().budget_year
  );
  const [monthlyWindows, setMonthlyWindows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyMonth, setBusyMonth] = useState('');

  useEffect(() => {
    let active = true;
    const loadMonthlyWindows = async () => {
      setLoading(true);
      try {
        const response = await api.get('/savings/monthly-windows', {
          params: { budget_year: budgetYear },
        });
        if (active) {
          setMonthlyWindows(Array.isArray(response.data) ? response.data.filter(Boolean) : []);
        }
      } catch (error) {
        if (active) {
          onNotify('error', error.response?.data?.error || 'Could not load monthly saving windows.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadMonthlyWindows();
    return () => {
      active = false;
    };
  }, [budgetYear, onNotify]);

  const handleWindowChange = async (monthName, currentStatus) => {
    const status = currentStatus === 'open' ? 'closed' : 'open';
    setBusyMonth(monthName);
    try {
      const response = await api.put(
        `/savings/monthly-windows/${budgetYear}/${encodeURIComponent(monthName)}`,
        { status }
      );
      setMonthlyWindows((current) => {
        const windows = Array.isArray(current) ? current.filter(Boolean) : [];
        const responseWindow = response.data?.window;
        const updatedWindow = responseWindow?.month_name ? responseWindow : {
          month_name: monthName,
          budget_year: Number(budgetYear),
          status,
        };
        const alreadyExists = windows.some((month) => month?.month_name === monthName);
        return alreadyExists
          ? windows.map((month) => month?.month_name === monthName ? updatedWindow : month)
          : [...windows, updatedWindow];
      });
      onNotify('success', response.data?.message || 'Monthly saving window updated.');
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Could not update monthly saving window.');
    } finally {
      setBusyMonth('');
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800">
            {t('12-Month Regular Saving Window Management')}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {t('Open or close regular savings for each calendar month and budget year.')}
          </p>
        </div>
        <label className="text-xs font-semibold text-slate-600">
          {t('Budget Year')}
          <input
            type="number"
            min="1"
            max="9999"
            step="1"
            value={budgetYear}
            onChange={(event) => {
              const year = Number(event.target.value);
              if (Number.isInteger(year) && year >= 1 && year <= 9999) {
                setBudgetYear(year);
              }
            }}
            className="ml-2 w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
          />
        </label>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-xs uppercase text-slate-600">
            <tr>
              <th className="px-4 py-3">{t('MONTH')}</th>
              <th className="px-4 py-3">{t('Budget Year')}</th>
              <th className="px-4 py-3">{t('Window Status')}</th>
              <th className="px-4 py-3">{t('Action')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {loading && monthlyWindows.length === 0 ? (
              <tr>
                <td colSpan="4" className="px-4 py-5 text-center text-slate-500">
                  {t('Loading monthly windows...')}
                </td>
              </tr>
            ) : (
              CALENDAR_MONTHS.map((monthName) => {
                const month = monthlyWindows.find((item) => item?.month_name === monthName);
                const isOpen = month?.status === 'open';
                return (
                  <tr key={monthName}>
                    <td className="px-4 py-3 font-semibold">{monthName}</td>
                    <td className="px-4 py-3">{budgetYear}</td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        isOpen ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {isOpen ? t('Open') : t('Closed')}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        disabled={Boolean(busyMonth) || loading}
                        onClick={() => handleWindowChange(monthName, month?.status || 'closed')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${
                          isOpen ? 'bg-red-700 hover:bg-red-800' : 'bg-blue-900 hover:bg-blue-800'
                        }`}
                      >
                        {busyMonth === monthName
                          ? t('Saving...')
                          : isOpen ? t('Close Window') : t('Open Window')}
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
