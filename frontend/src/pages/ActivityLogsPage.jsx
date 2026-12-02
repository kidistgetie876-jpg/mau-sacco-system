import { useEffect, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import api from '../api/client';
import { useLanguage } from '../i18n/useLanguage';

export default function ActivityLogsPage({ onNotify }) {
  const { t } = useLanguage();
  const [logs, setLogs] = useState([]);
  const [filter, setFilter] = useState('');

  const loadLogs = async (action = filter) => {
    try {
      const res = await api.get(`/admin/logs${action ? `?action=${encodeURIComponent(action)}` : ''}`);
      setLogs(res.data);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to load activity logs.');
    }
  };

  useEffect(() => {
    loadLogs('');
  }, []);

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
          <Activity size={20} className="text-blue-900" /> {t('System Activity & Security Logs')}
        </h3>
        <div className="flex gap-2">
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              loadLogs(e.target.value);
            }}
            className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
          >
            <option value="">{t('All System Events')}</option>
            <option value="LOGIN">{t('Login Events')}</option>
            <option value="LOGIN_FAILED">{t('Failed Login Attempts')}</option>
            <option value="USER">{t('User / Role Changes')}</option>
            <option value="PASSWORD">{t('Password Resets')}</option>
            <option value="SETTINGS">{t('Settings Updates')}</option>
            <option value="DB_">{t('Backup & Recovery')}</option>
          </select>
          <button
            onClick={() => loadLogs(filter)}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <RefreshCw size={14} /> Refresh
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
                  {new Date(l.created_at).toLocaleString()}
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
                <td className="px-3 py-2 text-slate-600">{l.details || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}