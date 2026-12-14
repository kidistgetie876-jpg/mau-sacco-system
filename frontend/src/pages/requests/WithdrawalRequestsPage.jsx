import { ArrowRight, Receipt } from 'lucide-react';
import { useLanguage } from '../../i18n/useLanguage';

export default function WithdrawalRequestsPage({ onNavigate }) {
  const { t } = useLanguage();

  return (
    <div className="space-y-6">
      <header className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">{t('Non-Regular Saving Withdrawals')}</h1>
        <p className="mt-2 text-sm text-slate-600">
          {t('Withdrawals from Regular Saving are not permitted. Withdrawals are handled from your Non-Regular Saving balance after deposit and Accountant approval.')}
        </p>
      </header>

      <section className="rounded-xl border border-sky-200 bg-sky-50 p-6">
        <div className="flex items-start gap-3">
          <Receipt className="mt-0.5 shrink-0 text-sky-800" size={22} />
          <div>
            <h2 className="font-bold text-sky-950">{t('Submit a Non-Regular Saving withdrawal')}</h2>
            <p className="mt-1 text-sm text-sky-900">
              {t('Open Bank Slips / My Receipts, select Withdrawal, enter the amount and bank reference, and submit it to the Accountant. The Non-Regular Saving balance is updated after approval.')}
            </p>
            <button
              type="button"
              onClick={() => onNavigate?.('bank_slips')}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-sky-800 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-900"
            >
              {t('Go to Bank Slips / My Receipts')} <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
