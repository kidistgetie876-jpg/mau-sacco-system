import { Building2, Printer } from 'lucide-react';
import OfficialBankAccount from './OfficialBankAccount';
import { useLanguage } from '../i18n/useLanguage';
import { amountInWords } from '../utils/amountInWords';

function formatReceiptDate(value) {
  const dateValue = typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
    ? `${value.replace(' ', 'T')}Z`
    : value;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return String(value || 'Date unavailable');
  return new Intl.DateTimeFormat('en-ET', {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(date);
}

export default function OfficialReceipt({ receipt, kind = 'deposit', settings = [] }) {
  const { t } = useLanguage();
  if (!receipt) return null;

  const isVoucher = kind === 'voucher';
  const isWithdrawal = kind === 'withdrawal' ||
    (isVoucher && receipt.voucherType === 'payment');
  const isPayrollDepositReceipt = isVoucher && receipt.isPayrollDepositReceipt;
  const amount = Number(receipt.amount);
  const amountWords = amountInWords(amount);
  const title = isPayrollDepositReceipt
    ? 'ACCOUNTANT OFFICIAL RECEIPT (Verified & Issued by Accountant)'
    : isVoucher
      ? `Official MAU SACCO ${isWithdrawal ? 'Payment' : 'Receipt'} Voucher`
      : isWithdrawal
        ? 'Withdrawal Receipt & Payment Voucher'
        : 'Official MAU SACCO Deposit Receipt';
  const headingAmharic = isVoucher
    ? isWithdrawal
      ? 'የወጪ ማስመስከሪያ ደረሰኝ'
      : 'የገንዘብ መቀበያ ደረሰኝ'
    : isWithdrawal
      ? 'የክፍያ ደረሰኝ'
      : 'ደረሰኝ';

  const handlePrint = () => {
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
      className={`receipt-print-root mx-auto w-full max-w-3xl rounded-xl border-2 bg-white p-5 text-slate-900 shadow-sm sm:p-8 ${
        isPayrollDepositReceipt ? 'border-emerald-800' : 'border-slate-800'
      }`}
      aria-label={title}
    >
      <div className={`flex flex-wrap items-start justify-between gap-4 border-b-2 pb-5 ${
        isPayrollDepositReceipt ? 'border-emerald-800' : 'border-slate-800'
      }`}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-200">
            <Building2 size={26} aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-sky-800">
              Mekdela Amba University
            </p>
            <h2 className="mt-1 text-lg font-extrabold tracking-wide">MAU SACCO</h2>
            <p className="text-xs text-slate-600">Staff Saving &amp; Credit Cooperative</p>
          </div>
        </div>
        <div className="ml-auto text-right">
          <p className="text-sm font-bold text-sky-800">{headingAmharic}</p>
          <h3 className="mt-1 max-w-xs text-base font-bold sm:text-lg">{t(title)}</h3>
          {isPayrollDepositReceipt && (
            <span className="mt-2 inline-flex rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wide text-emerald-900 ring-1 ring-inset ring-emerald-300">
              {t('Official Receipt (Accountant)')}
            </span>
          )}
          <button
            type="button"
            onClick={handlePrint}
            className="mt-3 inline-flex items-center gap-2 rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700 print:hidden"
          >
            <Printer size={16} aria-hidden="true" />
            {t('Print / Save PDF')}
          </button>
        </div>
      </div>

      <dl className="mt-5 grid gap-x-8 gap-y-4 sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {t(isPayrollDepositReceipt ? 'Receipt No.' : isWithdrawal ? 'Voucher Number' : 'Receipt Number')}
          </dt>
          <dd className="mt-1 text-base font-bold">{receipt.number}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Date')}</dt>
          <dd className="mt-1 text-sm font-semibold">{formatReceiptDate(receipt.issuedAt)}</dd>
        </div>
        {isPayrollDepositReceipt ? (
          <>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Period')}</dt>
              <dd className="mt-1 text-sm font-semibold">{receipt.payrollPeriod || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Deduction Type')}</dt>
              <dd className="mt-1 text-sm font-semibold">{receipt.deductionType || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Bank Reference')}</dt>
              <dd className="mt-1 break-all text-sm font-semibold">{receipt.reference || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Deposit Date')}</dt>
              <dd className="mt-1 text-sm font-semibold">{receipt.depositDate || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Submitted By')}</dt>
              <dd className="mt-1 text-sm font-semibold">
                Finance — {receipt.submittedByName || '—'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Issued / Confirmed By')}</dt>
              <dd className="mt-1 text-sm font-semibold">
                Accountant — {receipt.verifiedByName || receipt.accountantName || '—'}
              </dd>
            </div>
          </>
        ) : (
          <>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {t(receipt.counterpartyLabel || 'Member Name')}
              </dt>
              <dd className="mt-1 text-sm font-semibold">{receipt.memberName}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {t(receipt.counterpartyIdLabel || 'Member ID')}
              </dt>
              <dd className="mt-1 text-sm font-semibold">{receipt.memberId}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {t(isVoucher ? 'Category' : isWithdrawal ? 'Transaction Type' : 'Deposit Type')}
              </dt>
              <dd className="mt-1 text-sm font-semibold">
                {t(isVoucher ? receipt.category : receipt.transactionType)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Reference')}</dt>
              <dd className="mt-1 text-sm font-semibold">{receipt.reference || '—'}</dd>
            </div>
          </>
        )}
        {receipt.description && (
          <div className="sm:col-span-2">
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {t('Description')}
            </dt>
            <dd className="mt-1 text-sm font-semibold">{receipt.description}</dd>
          </div>
        )}
      </dl>

      {!isWithdrawal && <OfficialBankAccount settings={settings} className="mt-5" />}

      <div className="mt-6 rounded-lg border border-slate-300 bg-slate-50 p-4 sm:p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {t('Amount in Figures')}
        </p>
        <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950">
          {amount.toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB
        </p>
        <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
          {t('Amount in Words')}
        </p>
        <p className="mt-1 text-sm font-semibold capitalize leading-6 text-slate-800">
          {amountWords}
        </p>
      </div>

      <div className="mt-10 grid gap-8 sm:grid-cols-2">
        <div>
          <p className="text-sm font-semibold">
            {t(isPayrollDepositReceipt ? 'Issued / Confirmed By Accountant' : 'Accountant / Disbursing Officer')}
          </p>
          <div className="mt-8 border-b border-slate-500" />
          <p className="mt-2 text-xs text-slate-600">
            {receipt.accountantName} · {t('Signature and Date')}
          </p>
        </div>
        <div>
          <p className="text-sm font-semibold">
            {t(receipt.acknowledgementLabel || (isWithdrawal ? 'Received by Member' : 'Member Acknowledgement'))}
          </p>
          <div className="mt-8 border-b border-slate-500" />
          <p className="mt-2 text-xs text-slate-600">{t('Signature and Date')}</p>
        </div>
      </div>

      <p className="mt-8 border-t border-slate-200 pt-3 text-center text-[11px] text-slate-500">
        {t('Official MAU SACCO transaction record')}
      </p>
    </section>
  );
}
