import { useEffect, useState } from 'react';
import { HardDriveDownload, Upload, RotateCcw } from 'lucide-react';
import api from '../../api/client';
import { useLanguage } from '../../i18n/useLanguage';
import { formatEthiopianTimestamp } from '../../utils/ethiopianAccounting';

export default function BackupPage({ onNotify }) {
  const { t } = useLanguage();
  const [backups, setBackups] = useState([]);
  const [uploading, setUploading] = useState(false);

  const loadBackups = async () => {
    try {
      const res = await api.get('/admin/backups');
      setBackups(res.data);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to load backups.');
    }
  };

  useEffect(() => {
    loadBackups();
  }, []);

  const handleCreateBackup = async () => {
    try {
      const res = await api.post('/admin/backup');
      onNotify('success', res.data.message);
      loadBackups();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Backup creation failed.');
    }
  };

  const handleDownload = async (filename) => {
    try {
      const res = await api.get(`/admin/backups/${encodeURIComponent(filename)}`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Download failed.');
    }
  };

  const handleRestoreServer = async (filename) => {
    const ok = window.confirm(
      `Stage a restore of the server database from "${filename}"? The backend must be restarted to apply it.`
    );
    if (!ok) return;
    try {
      const res = await api.post('/admin/restore-server', { filename });
      onNotify('success', res.data.message);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Recovery failed.');
    }
  };

  const handleUploadRestore = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const buf = await file.arrayBuffer();
      const res = await api.post('/admin/restore-upload', buf, {
        headers: { 'Content-Type': 'application/octet-stream' },
      });
      onNotify('success', res.data.message);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Invalid backup file.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 flex flex-wrap justify-between items-center gap-4">
        <div>
          <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <HardDriveDownload size={20} className="text-blue-900" /> {t('Server Database Backup & Recovery')}
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Create or restore SQLite backups stored by the backend server.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleCreateBackup}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
          >
            <HardDriveDownload size={16} /> Create Backup Now
          </button>

          <label className="inline-flex items-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold rounded-lg cursor-pointer">
            <Upload size={16} /> {uploading ? 'Uploading...' : 'Restore from SQLite Backup'}
            <input type="file" accept=".db,application/octet-stream" onChange={handleUploadRestore} className="hidden" />
          </label>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <h3 className="text-lg font-bold text-slate-800 mb-4">{t('Saved Database Backups')}</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
              <tr>
                <th className="px-3 py-3">{t('Backup Filename')}</th>
                <th className="px-3 py-3">{t('Size')}</th>
                <th className="px-3 py-3">{t('Created At')}</th>
                <th className="px-3 py-3">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {backups.length === 0 && (
                <tr>
                  <td colSpan="4" className="px-4 py-6 text-center text-slate-400">
                    No backups created yet. Click "Create Backup Now" above.
                  </td>
                </tr>
              )}
              {backups.map((b) => (
                <tr key={b.filename}>
                  <td className="px-3 py-3 font-medium">{b.filename}</td>
                  <td className="px-3 py-3">{b.size_kb} KB</td>
                  <td className="px-3 py-3 text-slate-500">{formatEthiopianTimestamp(b.created_at)}</td>
                  <td className="px-3 py-3 space-x-2">
                    <button
                      onClick={() => handleDownload(b.filename)}
                      className="px-3 py-1 text-xs rounded bg-slate-100 hover:bg-slate-200 font-semibold cursor-pointer"
                    >
                      Download
                    </button>
                    <button
                      onClick={() => handleRestoreServer(b.filename)}
                      className="inline-flex items-center gap-1 px-3 py-1 text-xs rounded bg-amber-600 text-white hover:bg-amber-700 font-semibold cursor-pointer"
                    >
                      <RotateCcw size={12} /> Recover
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}