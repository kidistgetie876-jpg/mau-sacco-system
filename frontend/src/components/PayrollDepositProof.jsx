import { Building2, Printer } from 'lucide-react';
import OfficialBankAccount from './OfficialBankAccount';
import { amountInWords } from '../utils/amountInWords';
import { formatPayrollPeriod } from '../utils/calendar';
import { useLanguage } from '../i18n/useLanguage';
import { formatPayrollDeductionType } from '../utils/payrollLabels';

const formatEtb = (value) => Number(value || 0).toLocaleString('en-ET', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export default function PayrollDepositProof({ batch, settings = [] }) {
  const { t } = useLanguage();
  if (!batch) return null;

  const depositAmount = Number(batch.total_amount ?? batch.grand_total);
  const depositAmountCents = Math.round(depositAmount * 100);
  if (
    !Number.isFinite(depositAmount)
    || depositAmount < 0
    || !Number.isSafeInteger(depositAmountCents)
  ) {
    return (
      <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
        {t('The payroll deposit amount is missing or invalid. Refresh payroll history before viewing this proof.')}
      </p>
    );
  }

  const printProof = () => {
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

  return (
    <section
      className="receipt-print-root mx-auto w-full max-w-3xl overflow-hidden rounded-xl border border-blue-200 bg-white shadow-sm"
      aria-label={t('FINANCE BANK DEPOSIT PROOF (Submitted by Finance)')}
    >
      <header className="flex items-center gap-4 bg-blue-950 px-5 py-5 text-white sm:px-8">
        <Building2 size={30} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold">MAU SACCO · Finance</h2>
          <p className="mt-1 inline-flex rounded-full border border-blue-200/50 bg-blue-800 px-3 py-1 text-xs font-extrabold tracking-wide">
            {t('FINANCE BANK DEPOSIT PROOF (Submitted by Finance)')}
          </p>
        </div>
        <button
          type="button"
          onClick={printProof}
          className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-blue-950 print:hidden"
        >
          <Printer size={16} aria-hidden="true" />
          {t('Print / Save PDF')}
        </button>
      </header>
      <main className="space-y-4 p-5 sm:p-8">
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
          {t('System-generated Finance submission record. This is not a bank-issued slip; reconcile it against the CBE statement.')}
        </p>
        <p className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900">
          <strong>{t('Standard 30-Day Interest Cycle')}</strong>
          {' · '}
          {t('Payroll period is the effective date’s calendar month. Interest eligibility uses a 30-day minimum regardless of whether that month has 28, 30, or 31 days; the calculation uses actual eligible days over a 360-day year.')}
        </p>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Payroll period')}</dt>
            <dd className="mt-1 font-bold text-slate-900">
              {formatPayrollPeriod(batch.payroll_period, batch.effective_date, t)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Chairperson effective date')}</dt>
            <dd className="mt-1 font-bold text-slate-900">{batch.effective_date || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Deduction Type')}</dt>
            <dd className="mt-1 font-bold text-slate-900">{formatPayrollDeductionType(batch.deduction_type)}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Bank Reference')}</dt>
            <dd className="mt-1 break-all font-bold text-slate-900">{batch.deposit_reference}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Deposit date')}</dt>
            <dd className="mt-1 font-semibold text-slate-900">{batch.deposit_date || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Finance submission')}</dt>
            <dd className="mt-1 font-semibold text-slate-900">{batch.finance_posted_at || batch.submitted_at || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Submitted by')}</dt>
            <dd className="mt-1 font-semibold text-slate-900">
              Finance — {batch.submitted_by_name || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Members')}</dt>
            <dd className="mt-1 font-semibold text-slate-900">{batch.member_count}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Deposited amount')}</dt>
            <dd className="mt-1 text-2xl font-extrabold text-blue-950">{formatEtb(depositAmount)} ETB</dd>
            <dd className="mt-1 text-sm capitalize text-slate-700">{amountInWords(depositAmount)}</dd>
          </div>
        </dl>
        <OfficialBankAccount settings={settings} />
      </main>
    </section>
  );
}
