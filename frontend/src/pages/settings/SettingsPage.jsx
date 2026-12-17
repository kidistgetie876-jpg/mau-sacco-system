import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api/client';
import { useLanguage } from '../../i18n/useLanguage';

const parameterFields = [
  {
    key: 'min_monthly_salary',
    labelKey: 'adminSettings.minMonthlySalary.label',
    descriptionKey: 'adminSettings.minMonthlySalary.description',
  },
  {
    key: 'registration_fee',
    labelKey: 'adminSettings.registrationFee.label',
    descriptionKey: 'adminSettings.registrationFee.description',
  },
  {
    key: 'share_unit_price',
    labelKey: 'adminSettings.shareUnitPrice.label',
    descriptionKey: 'adminSettings.shareUnitPrice.description',
  },
  {
    key: 'saving_interest_rate',
    labelKey: 'adminSettings.regularSavingInterestRate.label',
    descriptionKey: 'adminSettings.regularSavingInterestRate.description',
  },
  {
    key: 'loan_interest_rate',
    labelKey: 'adminSettings.loanInterestRate.label',
    descriptionKey: 'adminSettings.loanInterestRate.description',
  },
  {
    key: 'loan_salary_deduction_limit_percent',
    labelKey: 'adminSettings.loanSalaryDeductionLimit.label',
    descriptionKey: 'adminSettings.loanSalaryDeductionLimit.description',
    min: 0,
    max: 100,
  },
  {
    key: 'max_active_loans_per_member',
    labelKey: 'adminSettings.maxActiveLoans.label',
    descriptionKey: 'adminSettings.maxActiveLoans.description',
    integer: true,
    min: 0,
  },
  {
    key: 'max_loan_guarantors',
    labelKey: 'adminSettings.maxLoanGuarantors.label',
    descriptionKey: 'adminSettings.maxLoanGuarantors.description',
    integer: true,
    min: 0,
  },
  {
    key: 'min_membership_months_for_loan',
    labelKey: 'adminSettings.minimumMembershipMonthsForLoan.label',
    descriptionKey: 'adminSettings.minimumMembershipMonthsForLoan.description',
    integer: true,
    min: 0,
<<<<<<< HEAD
=======
  },
  {
    key: 'min_saving_months',
    labelKey: 'adminSettings.minimumSavingMonthsForLoan.label',
    descriptionKey: 'adminSettings.minimumSavingMonthsForLoan.description',
    integer: true,
    min: 0,
>>>>>>> 4ab1f7b (Update feature by Genanew)
  },
  {
    key: 'max_loan_cap',
    labelKey: 'adminSettings.maximumLoanAmount.label',
    descriptionKey: 'adminSettings.maximumLoanAmount.description',
  },
  {
    key: 'withdrawal_saving_limit_threshold',
    labelKey: 'adminSettings.withdrawalThreshold.label',
    descriptionKey: 'adminSettings.withdrawalThreshold.description',
  },
  {
    key: 'interest_free_service_charge',
    labelKey: 'adminSettings.interestFreeLoanServiceCharge.label',
    descriptionKey: 'adminSettings.interestFreeLoanServiceCharge.description',
  },
  {
    key: 'loan_multiplier',
    labelKey: 'adminSettings.loanMultiplier.label',
    descriptionKey: 'adminSettings.loanMultiplier.description',
  },
  {
    key: 'max_loan_months',
    labelKey: 'adminSettings.maximumLoanTerm.label',
    descriptionKey: 'adminSettings.maximumLoanTerm.description',
    integer: true,
    min: 1,
  },
  {
    key: 'min_loan_months',
    labelKey: 'adminSettings.minimumLoanTerm.label',
    descriptionKey: 'adminSettings.minimumLoanTerm.description',
    integer: true,
    min: 1,
  },
  {
    key: 'min_monthly_saving',
    labelKey: 'adminSettings.minimumMonthlySaving.label',
    descriptionKey: 'adminSettings.minimumMonthlySaving.description',
  },
  {
    key: 'regular_saving_window_days',
    labelKey: 'adminSettings.regularSavingWindow.label',
    descriptionKey: 'adminSettings.regularSavingWindow.description',
    integer: true,
  },
  {
    key: 'dividend_tax_rate',
    labelKey: 'adminSettings.dividendTaxRate.label',
    descriptionKey: 'adminSettings.dividendTaxRate.description',
  },
  {
    key: 'max_dividend_period_days',
    labelKey: 'adminSettings.maximumDividendPeriod.label',
    descriptionKey: 'adminSettings.maximumDividendPeriod.description',
    integer: true,
  },
  {
    key: 'max_warnings_before_dismissal',
    labelKey: 'adminSettings.maximumWarnings.label',
    descriptionKey: 'adminSettings.maximumWarnings.description',
    integer: true,
  },
];

const fieldByKey = new Map(parameterFields.map((field) => [field.key, field]));
const bankAccountFields = [
  {
    key: 'official_bank_name',
    label: 'Bank Name',
    placeholder: 'Commercial Bank of Ethiopia (CBE)',
    maxLength: 120,
  },
  {
    key: 'official_bank_account_number',
    label: 'Account Number',
    placeholder: 'Enter the official SACCO account number',
    maxLength: 64,
  },
  {
    key: 'official_bank_account_name',
    label: 'Account Name',
    placeholder: 'Enter the official SACCO account name',
    maxLength: 120,
  },
];
const bankAccountKeys = new Set(bankAccountFields.map((field) => field.key));
const additionalSettingLabels = {
  enable_loan_applications: {
    labelKey: 'adminSettings.enableLoanApplications.label',
    descriptionKey: 'adminSettings.enableLoanApplications.description',
  },
  enable_short_term_loan: {
    labelKey: 'adminSettings.enableShortTermLoan.label',
    descriptionKey: 'adminSettings.enableShortTermLoan.description',
  },
  enable_long_term_loan: {
    labelKey: 'adminSettings.enableLongTermLoan.label',
    descriptionKey: 'adminSettings.enableLongTermLoan.description',
  },
  enable_emergency_loan: {
    labelKey: 'adminSettings.enableEmergencyLoan.label',
    descriptionKey: 'adminSettings.enableEmergencyLoan.description',
  },
  enable_regular_saving: {
    labelKey: 'adminSettings.enableRegularSavings.label',
    descriptionKey: 'adminSettings.enableRegularSavings.description',
  },
  enable_non_regular_saving: {
    labelKey: 'adminSettings.enableNonRegularSavings.label',
    descriptionKey: 'adminSettings.enableNonRegularSavings.description',
  },
  enable_interest_15_loan: {
    labelKey: 'adminSettings.enableInterestBearingLoan.label',
    descriptionKey: 'adminSettings.enableInterestBearingLoan.description',
  },
  enable_interest_free_loan: {
    labelKey: 'adminSettings.enableInterestFreeLoan.label',
    descriptionKey: 'adminSettings.enableInterestFreeLoan.description',
  },
  regular_saving_interest_rate: {
    labelKey: 'adminSettings.regularSavingInterestRate.label',
    descriptionKey: 'adminSettings.regularSavingInterestRate.description',
  },
  non_regular_saving_interest_rate: {
    labelKey: 'adminSettings.nonRegularSavingInterestRate.label',
    descriptionKey: 'adminSettings.nonRegularSavingInterestRate.description',
  },
  loan_service_charge_rate: {
    labelKey: 'adminSettings.loanServiceChargeRate.label',
    descriptionKey: 'adminSettings.loanServiceChargeRate.description',
  },
};

export default function SettingsPage({
  user,
  view = 'policy_settings',
  settings,
  setSettings,
  onNotify,
}) {
  const { t } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingBankAccount, setSavingBankAccount] = useState(false);
  const [bankAccount, setBankAccount] = useState({
    official_bank_name: '',
    official_bank_account_number: '',
    official_bank_account_name: '',
  });
  const isChairperson = user?.role === 'chairperson';
  const showPolicySettings = isChairperson && view === 'policy_settings';
  const showBankAccount = isChairperson && view === 'bank_account_configuration';

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get('/settings');
      setSettings(response.data);
      const savedByKey = new Map(response.data.map((setting) => [setting.setting_key, setting.setting_value]));
      setBankAccount(Object.fromEntries(
        bankAccountFields.map(({ key }) => [key, savedByKey.get(key) || ''])
      ));
      return true;
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('adminSettings.loadError'));
      return false;
    } finally {
      setLoading(false);
    }
  }, [onNotify, setSettings, t]);

  useEffect(() => {
    if (!showPolicySettings && !showBankAccount) return;
    void loadSettings();
  }, [loadSettings, showBankAccount, showPolicySettings]);

  const settingRows = useMemo(() => {
    const savedByKey = new Map((settings || []).map((setting) => [setting.setting_key, setting]));
    const configuredRows = parameterFields.map((field) => ({
      setting_key: field.key,
      setting_value: savedByKey.get(field.key)?.setting_value ?? '',
      descriptionKey: field.descriptionKey,
    }));
    const otherRows = (settings || []).filter(
      (setting) =>
        !fieldByKey.has(setting.setting_key) &&
        !bankAccountKeys.has(setting.setting_key) &&
        Boolean(additionalSettingLabels[setting.setting_key])
    );
    return [...configuredRows, ...otherRows];
  }, [settings]);

  const getSettingLabel = (setting) => {
    const field = fieldByKey.get(setting.setting_key);
    const toggleLabel = additionalSettingLabels[setting.setting_key];
    if (field?.labelKey || toggleLabel?.labelKey) {
      return t(field?.labelKey || toggleLabel.labelKey);
    }
    if (setting.descriptionKey) return t(setting.descriptionKey);
    if (setting.description && !setting.setting_key.startsWith('enable_')) return setting.description;
    return setting.setting_key
      .replace(/^enable_/, '')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  };

  const getSettingDescription = (setting) => {
    const field = fieldByKey.get(setting.setting_key);
    const translatedSetting = additionalSettingLabels[setting.setting_key];
    const descriptionKey =
      field?.descriptionKey ||
      translatedSetting?.descriptionKey ||
      setting.descriptionKey;
    return descriptionKey ? t(descriptionKey) : setting.description;
  };

  const updateSetting = (key, settingValue) => {
    const updated = [...settingRows];
    const index = updated.findIndex((setting) => setting.setting_key === key);
    if (index >= 0) updated[index] = { ...updated[index], setting_value: settingValue };
    setSettings(updated);
  };

  const handleSaveSettings = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = {};
      settingRows.forEach((setting) => {
        payload[setting.setting_key] = setting.setting_value;
      });
      await api.put('/settings', payload);
      if (!(await loadSettings())) {
        onNotify('error', t('adminSettings.savedReloadError'));
        return;
      }
      onNotify('success', t('adminSettings.saveSuccess'));
    } catch (error) {
      onNotify('error', t(error.response?.data?.error || 'adminSettings.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBankAccount = async (event) => {
    event.preventDefault();
    setSavingBankAccount(true);
    try {
      await api.put('/settings', bankAccount);
      if (!(await loadSettings())) {
        onNotify('error', 'Bank account details were saved, but could not be reloaded.');
        return;
      }
      onNotify('success', 'Official SACCO bank account details saved.');
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to save bank account details.');
    } finally {
      setSavingBankAccount(false);
    }
  };

  return (
    <div className="space-y-6">
      {showPolicySettings && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h3 className="mb-4 text-lg font-bold text-slate-800">{t('adminSettings.title')}</h3>
          {loading ? (
            <p className="text-sm text-slate-500">{t('adminSettings.loading')}</p>
          ) : (
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {settingRows.map((setting) => {
                  const field = fieldByKey.get(setting.setting_key);
                  const isToggle = setting.setting_key.startsWith('enable_');
                  return (
                    <div key={setting.setting_key}>
                      <label htmlFor={`setting-${setting.setting_key}`} className="mb-1 block text-xs font-semibold text-slate-700">
                        {getSettingLabel(setting)}
                      </label>
                      {isToggle ? (
                        <select
                          id={`setting-${setting.setting_key}`}
                          value={setting.setting_value === '0' ? '0' : '1'}
                          onChange={(event) => updateSetting(setting.setting_key, event.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          <option value="1">{t('Yes (Enabled)')}</option>
                          <option value="0">{t('No (Disabled)')}</option>
                        </select>
                      ) : (
                        <input
                          id={`setting-${setting.setting_key}`}
                          type={field ? 'number' : 'text'}
                          step={field?.integer ? '1' : field ? 'any' : undefined}
                          min={field?.min}
                          max={field?.max}
                          required={Boolean(field)}
                          value={setting.setting_value}
                          onChange={(event) => updateSetting(setting.setting_key, event.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      )}
                      {getSettingDescription(setting) && (
                        <p className="mt-1 text-xs text-slate-500">{getSettingDescription(setting)}</p>
                      )}
                    </div>
                  );
                })}
              </div>
              <button
                type="submit"
                disabled={saving || loading}
                className="cursor-pointer rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {saving ? t('adminSettings.saving') : t('adminSettings.save')}
              </button>
            </form>
          )}
        </section>
      )}

      {showBankAccount && (
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="text-lg font-bold text-slate-800">Bank Account Configuration</h3>
        <p className="mt-1 text-sm text-slate-600">
          These are the official SACCO deposit details shown on Finance payroll sheets, member bank slips, and official receipts.
        </p>
        {loading ? (
          <p className="mt-4 text-sm text-slate-500">{t('adminSettings.loading')}</p>
        ) : (
          <form onSubmit={handleSaveBankAccount} className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {bankAccountFields.map((field) => (
                <div key={field.key}>
                  <label htmlFor={field.key} className="mb-1 block text-xs font-semibold text-slate-700">
                    {field.label}
                  </label>
                  <input
                    id={field.key}
                    type="text"
                    required
                    maxLength={field.maxLength}
                    value={bankAccount[field.key]}
                    placeholder={field.placeholder}
                    onChange={(event) => setBankAccount((current) => ({
                      ...current,
                      [field.key]: event.target.value,
                    }))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              ))}
            </div>
            <button
              type="submit"
              disabled={savingBankAccount || loading}
              className="cursor-pointer rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {savingBankAccount ? 'Saving bank details…' : 'Save Bank Account'}
            </button>
          </form>
        )}
      </section>
      )}
    </div>
  );
}
