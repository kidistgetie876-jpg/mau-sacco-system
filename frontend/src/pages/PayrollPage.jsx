import { useEffect, useState } from 'react';
import { CalendarCheck, Printer } from 'lucide-react';
import api from '../api/client';
import { useLanguage } from '../i18n/useLanguage';

export default function PayrollPage({ user, onRefresh, onNotify }) {
  const { t } = useLanguage();
  const [batches, setBatches] = useState([]);
  const [selectedPeriod, setSelectedPeriod] = useState('');
  const [sheetRows, setSheetRows] = useState([]);
  const [newPeriod, setNewPeriod] = useState('');

  const canProcess = ['accountant', 'admin'].includes(user.role);

  const loadBatches = async () => {
    try {
      const res = await api.get('/payroll');
      setBatches(res.data);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to load payroll batches.');
    }
  };

  const loadSheet = async (period) => {
    try {
      setSelectedPeriod(period);
      const res = await api.get(`/payroll?period=${encodeURIComponent(period)}`);
      setSheetRows(res.data);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to load payroll sheet.');
    }
  };

  useEffect(() => {
    loadBatches();
  }, []);

  const handleProcessPayroll = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/payroll/process', { payroll_period: newPeriod });
      onNotify('success', res.data.message);
      const processed = newPeriod;
      setNewPeriod('');
      await loadBatches();
      await loadSheet(processed);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Payroll processing failed.');
    }
  };

  const sumSaving = sheetRows.reduce((s, r) => s + r.saving_amount, 0);
  const sumLoan = sheetRows.reduce((s, r) => s + r.loan_repayment_amount, 0);
  const sumTotal = sheetRows.reduce((s, r) => s + r.total_amount, 0);

  return (
    <div className="space-y-6">
      {canProcess && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-3 flex items-center gap-2">
            <CalendarCheck size={20} className="text-blue-900" /> {t('Process Monthly Payroll Deduction (በየወሩ የሚቆረጥ)')}
          </h3>
          <form onSubmit={handleProcessPayroll} className="flex flex-wrap gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t('Payroll Period (Month / Year)')}
              </label>
              <input
                required
                value={newPeriod}
                onChange={(e) => setNewPeriod(e.target.value)}
                placeholder={t('e.g. January/2026')}
                className="px-3.5 py-2 border border-slate-300 rounded-lg text-sm w-64"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {t('Submit Payroll for Approval')}
            </button>
          </form>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <h3 className="text-lg font-bold text-slate-800 mb-4">{t('Processed Monthly Payroll Batches')}</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
              <tr>
                <th className="px-3 py-3">{t('Period')}</th>
                <th className="px-3 py-3">{t('Status')}</th>
                <th className="px-3 py-3">{t('Members')}</th>
                <th className="px-3 py-3">{t('Total Savings (ቁጠባ)')}</th>
                <th className="px-3 py-3">{t('Total Loan Repay (ብ/ተመላሽ)')}</th>
                <th className="px-3 py-3">{t('Grand Total (ድምር)')}</th>
                <th className="px-3 py-3">{t('Action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {batches.length === 0 && (
                <tr>
                  <td colSpan="7" className="px-4 py-6 text-center text-slate-400">
                    {t('No monthly payroll processed yet.')}
                  </td>
                </tr>
              )}
              {batches.map((b) => (
                <tr key={b.batch_id || b.payroll_period}>
                  <td className="px-3 py-3 font-semibold">{b.payroll_period}</td>
                  <td className="px-3 py-3">
                    <span className={`rounded-full px-2 py-1 text-xs font-semibold ${
                      b.status === 'pending'
                        ? 'bg-amber-100 text-amber-800'
                        : b.status === 'rejected'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-sky-100 text-sky-800'
                    }`}>
                      {b.status || 'approved'}
                    </span>
                  </td>
                  <td className="px-3 py-3">{b.member_count}</td>
                  <td className="px-3 py-3">{b.total_saving.toLocaleString()} ETB</td>
                  <td className="px-3 py-3">{b.total_loan.toLocaleString()} ETB</td>
                  <td className="px-3 py-3 font-bold text-blue-900">{b.grand_total.toLocaleString()} ETB</td>
                  <td className="px-3 py-3">
                    <button
                      onClick={() => loadSheet(b.payroll_period)}
                      className="px-3 py-1 text-xs rounded bg-slate-100 hover:bg-slate-200 font-semibold cursor-pointer"
                    >
                      {t('View Sheet')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {selectedPeriod && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-lg font-bold text-slate-800">
              {t('MAU Payroll Deduction Sheet')} — {selectedPeriod}
            </h3>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded-lg cursor-pointer"
            >
              <Printer size={14} /> {t('Print Sheet')}
            </button>
          </div>
          {sheetRows[0]?.batch_status && sheetRows[0].batch_status !== 'approved' && (
            <p className={`mb-4 rounded-lg px-3 py-2 text-sm font-medium ${
              sheetRows[0].batch_status === 'pending'
                ? 'bg-amber-50 text-amber-800'
                : 'bg-red-50 text-red-700'
            }`}>
              {t('This payroll batch is {{status}}; no savings or loan balances have been updated.', { status: t(sheetRows[0].batch_status) })}
            </p>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
                <tr>
                  <th className="px-3 py-2">ተ.ቁ</th>
                  <th className="px-3 py-2">የሰራተኛው ስም</th>
                  <th className="px-3 py-2">ደ/ቁ</th>
                  <th className="px-3 py-2">ምድብ</th>
                  <th className="px-3 py-2">ቁጠባ</th>
                  <th className="px-3 py-2">ብ/ተመላሽ</th>
                  <th className="px-3 py-2">ድምር</th>
                  <th className="px-3 py-2">ምርመራ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {sheetRows.map((r, i) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2">{i + 1}</td>
                    <td className="px-3 py-2 font-medium">{r.full_name}</td>
                    <td className="px-3 py-2">{r.ledger_no || r.member_code}</td>
                    <td className="px-3 py-2 capitalize">{r.staff_category}</td>
                    <td className="px-3 py-2">{r.saving_amount.toLocaleString()}</td>
                    <td className="px-3 py-2">{r.loan_repayment_amount.toLocaleString()}</td>
                    <td className="px-3 py-2 font-bold text-blue-900">{r.total_amount.toLocaleString()}</td>
                    <td className="px-3 py-2 text-slate-500">{r.remarks}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-100 font-bold">
                <tr>
                  <td colSpan="4" className="px-3 py-2.5 text-right">ድምር (Grand Total):</td>
                  <td className="px-3 py-2.5">{sumSaving.toLocaleString()} ETB</td>
                  <td className="px-3 py-2.5">{sumLoan.toLocaleString()} ETB</td>
                  <td className="px-3 py-2.5 text-blue-900">{sumTotal.toLocaleString()} ETB</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}