import api from '../api/client';
import { useLanguage } from '../i18n/useLanguage';

export default function SettingsPage({ settings, setSettings, onNotify }) {
  const { t } = useLanguage();
  const updateSetting = (index, settingValue) => {
    const updated = [...settings];
    updated[index] = { ...updated[index], setting_value: settingValue };
    setSettings(updated);
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      const payload = {};
      settings.forEach((s) => {
        payload[s.setting_key] = s.setting_value;
      });
      await api.put('/settings', payload);
      onNotify('success', 'System settings updated successfully.');
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to update settings.');
    }
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
      <h3 className="text-lg font-bold text-slate-800 mb-4">{t('Update MAU SACCO Parameters')}</h3>
      <form onSubmit={handleSaveSettings} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {settings.map((s, idx) => (
            <div key={s.setting_key}>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {s.description}
              </label>
              {s.setting_key.startsWith('enable_') ? (
                <select
                  value={s.setting_value === '0' ? '0' : '1'}
                  onChange={(e) => updateSetting(idx, e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="1">{t('Yes (Enabled)')}</option>
                  <option value="0">{t('No (Disabled)')}</option>
                </select>
              ) : (
                <input
                  type={['min_monthly_salary', 'registration_fee'].includes(s.setting_key) ? 'number' : 'text'}
                  min={['min_monthly_salary', 'registration_fee'].includes(s.setting_key) ? '0' : undefined}
                  step={['min_monthly_salary', 'registration_fee'].includes(s.setting_key) ? '0.01' : undefined}
                  value={s.setting_value}
                  onChange={(e) => updateSetting(idx, e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              )}
            </div>
          ))}
        </div>
        <button
          type="submit"
          className="px-4 py-2 bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
        >
          {t('Save Settings')}
        </button>
      </form>
    </div>
  );
}