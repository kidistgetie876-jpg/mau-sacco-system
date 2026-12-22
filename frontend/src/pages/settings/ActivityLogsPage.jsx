import { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import api from '../../api/client';
import { useLanguage } from '../../i18n/useLanguage';
import { formatEthiopianTimestamp, sortNewestFirst } from '../../utils/ethiopianAccounting';

export default function ActivityLogsPage({ onNotify }) {
  const { t } = useLanguage();
  const [logs, setLogs] = useState([]);
  const [actionFilter, setActionFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const loadLogs = useCallback(async () => {
    const params = {};
    if (actionFilter) params.action = actionFilter;
    if (roleFilter) params.role = roleFilter;
    if (startDate) params.start_date = startDate;
    if (endDate) params.end_date = endDate;
    try {
        const res = await api.get('/admin/logs', { params });
        setLogs(sortNewestFirst(Array.isArray(res.data) ? res.data.filter(Boolean) : [], 'created_at'));
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to load activity logs.');
    }
  }, [actionFilter, endDate, onNotify, roleFilter, startDate]);

  useEffect(() => {
    const initialFetchTimeout = window.setTimeout(loadLogs, 0);
    const intervalId = window.setInterval(loadLogs, 15000);
    return () => {
      window.clearTimeout(initialFetchTimeout);
      window.clearInterval(intervalId);
    };
  }, [loadLogs]);

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
          <Activity size={20} className="text-blue-900" /> {t('System Activity & Security Logs')}
        </h3>
        <div className="flex gap-2">
          <label className="text-xs text-slate-600">
            {t('Event type')}
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="ml-1 px-2 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="">{t('All System Events')}</option>
              <option value="LOGIN">{t('Login Events')}</option>
              <option value="MEMBER">{t('Member Activity')}</option>
              <option value="SAVING">{t('Savings Activity')}</option>
              <option value="PASSBOOK_TX">{t('Share and Passbook Transactions')}</option>
              <option value="LOAN">{t('Loan Activity')}</option>
              <option value="PAYROLL">{t('Payroll Activity')}</option>
              <option value="SETTINGS">{t('Settings Updates')}</option>
              <option value="USER">{t('User / Role Changes')}</option>
              <option value="DB_">{t('Backup & Recovery')}</option>
            </select>
          </label>
          <label className="text-xs text-slate-600">
            {t('User role')}
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="ml-1 px-2 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="">{t('All roles')}</option>
              <option value="admin">{t('Administrator')}</option>
              <option value="chairperson">{t('Chairperson')}</option>
              <option value="loan_committee">{t('Loan Committee')}</option>
              <option value="accountant">{t('Accountant')}</option>
              <option value="auditor">{t('Auditor')}</option>
              <option value="member">{t('Member')}</option>
            </select>
          </label>
          <label className="text-xs text-slate-600">
            {t('From')}
            <input
              aria-label={t('From date')}
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="ml-1 px-2 py-1 border border-slate-300 rounded-lg text-sm"
            />
          </label>
          <label className="text-xs text-slate-600">
            {t('To')}
            <input
              aria-label={t('To date')}
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="ml-1 px-2 py-1 border border-slate-300 rounded-lg text-sm"
            />
          </label>
          <button
            onClick={loadLogs}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <RefreshCw size={14} /> {t('Refresh')}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto max-h-[500px]">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-slate-600 uppercase text-xs sticky top-0">
            <tr>
              <th className="px-3 py-3">{t('Timestamp')}</th>
              <th className="px-3 py-3">{t('User')}</th>
              <th className="px-3 py-3">{t('Action')}</th>
              <th className="px-3 py-3">{t('Details')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="px-3 py-2 text-xs text-slate-500">
                    {formatEthiopianTimestamp(l.created_at)}
                </td>
                <td className="px-3 py-2 font-medium">
                  {l.username || 'unknown'} <span className="text-xs text-slate-400">({l.role || '-'})</span>
                </td>
                <td className="px-3 py-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                      l.action === 'LOGIN_FAILED'
                        ? 'bg-red-100 text-red-700'
                        : l.action === 'LOGIN'
                        ? 'bg-sky-100 text-sky-800'
                        : 'bg-blue-100 text-blue-900'
                    }`}
                  >
                    {l.action}
                  </span>
                </td>
                <td className="px-3 py-2 text-slate-600">
                  <div>{l.details || '-'}</div>
                  {l.ip_address && <div className="mt-1 text-xs text-slate-400">IP: {l.ip_address}</div>}
                </td>
              </tr>
            ))}
            {logs.length === 0 && (
              <tr>
                <td colSpan="4" className="px-3 py-6 text-center text-slate-400">
                  {t('No activity logs found.')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}