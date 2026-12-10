import { Printer } from 'lucide-react';
import { useLanguage } from '../i18n/useLanguage';
import OfficialBankAccount from './OfficialBankAccount';
import { amountInWords } from '../utils/amountInWords';

function formatDate(value) {
  if (!value) return '—';
  const normalized = typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
    ? `${value.replace(' ', 'T')}Z`
    : value;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime())
    ? String(value)
    : new Intl.DateTimeFormat('en-ET', { dateStyle: 'long', timeStyle: 'short' }).format(date);
}

function formatAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `ETB ${amount.toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : '—';
}

export default function StoredSlipDocument({ slip, settings = [] }) {
  const { t } = useLanguage();
  if (!slip) return null;

  const archivedSettings = [
    { setting_key: 'official_bank_name', setting_value: slip.official_bank_name || '' },
    { setting_key: 'official_bank_account_name', setting_value: slip.official_bank_account_name || '' },
    { setting_key: 'official_bank_account_number', setting_value: slip.official_bank_account_number || '' },
  ];
  const bankSettings = archivedSettings.every((setting) => setting.setting_value)
    ? archivedSettings
    : settings;
  const isReceipt = slip.source_type === 'official_receipt';
  const isPayrollProof = slip.source_type === 'payroll_deposit_proof';
  const title = isReceipt
    ? 'Official MAU SACCO Income Receipt'
    : isPayrollProof
      ? 'Monthly Payroll Bank Deposit Proof'
      : 'Verified Bank Deposit Slip';
  const issuedDate = slip.issued_at || slip.verified_at || slip.created_at;
  const period = slip.payroll_period ||
    (slip.archive_year && slip.archive_month
      ? `${new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(
        new Date(Date.UTC(Number(slip.archive_year), Number(slip.archive_month) - 1, 1))
      )} ${slip.archive_year}`
      : null);

  const printDocument = () => {
    const cleanup = () => {
      document.body.classList.remove('printing-receipt');
      window.removeEventListener('afterprint', cleanup);
    };
    document.body.classList.add('printing-receipt');
    window.addEventListener('afterprint', cleanup, { once: true });
    try {
      window.print();
    } finally {
      window.setTimeout(cleanup, 0);
    }
  };

  const details = [
    [isReceipt ? 'Receipt Number' : 'Reference Number', slip.document_number || slip.bank_reference || '—'],
    ['Date', formatDate(issuedDate)],
    [isPayrollProof ? 'Payroll period' : 'Member Name', isPayrollProof ? (period || '—') : (slip.member_name || '—')],
    [isPayrollProof ? 'Members' : 'Member ID', isPayrollProof ? (slip.member_count ?? '—') : (slip.member_code || '—')],
    ['Category', slip.category || '—'],
    ['CBE / Bank Reference', slip.bank_reference || '—'],
    ['Status', slip.status || '—'],
  ];
  if (slip.deposit_date) details.push(['Deposit Date', slip.deposit_date]);
  if (slip.issued_by_name) details.push(['Issued / Verified By', slip.issued_by_name]);
  if (slip.bank_name) details.push(['Bank', slip.bank_name]);

  return (
    <section
      className="receipt-print-root mx-auto w-full max-w-3xl rounded-xl border-2 border-slate-800 bg-white p-5 text-slate-900 shadow-sm sm:p-8"
      aria-label={t(title)}
    >
      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-800 pb-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-sky-800">Mekdela Amba University</p>
          <h2 className="mt-1 text-xl font-extrabold tracking-wide">MAU SACCO</h2>
          <p className="text-xs text-slate-600">Staff Saving &amp; Credit Cooperative</p>
        </div>
        <div className="text-right">
          <h3 className="text-lg font-bold">{t(title)}</h3>
          <button
            type="button"
            onClick={printDocument}
            className="mt-3 inline-flex items-center gap-2 rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700 print:hidden"
          >
            <Printer size={16} aria-hidden="true" />
            {t('Print / Save PDF')}
          </button>
        </div>
      </header>

      <dl className="mt-5 grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {details.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t(label)}</dt>
            <dd className="mt-1 break-words text-sm font-semibold">{value}</dd>
          </div>
        ))}
        {slip.description && (
          <div className="sm:col-span-2">
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Description')}</dt>
            <dd className="mt-1 text-sm font-semibold">{slip.description}</dd>
          </div>
        )}
      </dl>

      <div className="mt-6 rounded-lg border border-slate-300 bg-slate-50 p-4 sm:p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Amount')}</p>
        <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950">{formatAmount(slip.amount)}</p>
        <p className="mt-2 text-sm font-semibold capitalize text-slate-700">
          {Number.isFinite(Number(slip.amount)) ? amountInWords(Number(slip.amount)) : '—'}
        </p>
      </div>

      {(isReceipt || isPayrollProof) && (
        <OfficialBankAccount settings={bankSettings} className="mt-5" />
      )}

      <footer className="mt-8 border-t border-slate-200 pt-3 text-center text-[11px] text-slate-500">
        {t('Archived MAU SACCO transaction record')}
      </footer>
    </section>
  );
}
