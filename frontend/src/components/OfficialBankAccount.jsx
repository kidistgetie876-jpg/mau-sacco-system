const BANK_ACCOUNT_KEYS = [
  ['official_bank_name', 'Bank Name'],
  ['official_bank_account_number', 'Account Number'],
  ['official_bank_account_name', 'Account Name'],
];

export default function OfficialBankAccount({ settings = [], className = '' }) {
  const values = new Map(
    (Array.isArray(settings) ? settings : [])
      .map((setting) => [setting.setting_key, setting.setting_value])
  );
  const details = BANK_ACCOUNT_KEYS.map(([key, label]) => ({
    key,
    label,
    value: String(values.get(key) || '').trim(),
  }));
  const isConfigured = details.every((detail) => detail.value);

  return (
    <section
      aria-label="Official SACCO deposit account"
      className={`rounded-xl border border-blue-200 bg-blue-50 p-4 ${className}`}
    >
      <h2 className="font-bold text-blue-950">Official SACCO Deposit Account</h2>
      {isConfigured ? (
        <dl className="mt-3 grid gap-3 sm:grid-cols-3">
          {details.map((detail) => (
            <div key={detail.key}>
              <dt className="text-xs font-semibold uppercase tracking-wide text-blue-800">{detail.label}</dt>
              <dd className="mt-1 break-words font-semibold text-slate-900">{detail.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-2 text-sm text-blue-900">
          Official deposit details have not been configured. Confirm the destination account with the SACCO before depositing.
        </p>
      )}
    </section>
  );
}
