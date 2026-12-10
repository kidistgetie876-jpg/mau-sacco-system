import { Building2, Printer, X } from 'lucide-react';
import OfficialBankAccount from './OfficialBankAccount';
import { amountInWords } from '../utils/amountInWords';

function formatReceiptDate(value) {
  const dateValue = typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
    ? `${value.replace(' ', 'T')}Z`
    : value;
  const date = new Date(dateValue);
  return Number.isNaN(date.getTime())
    ? String(value || 'Date unavailable')
    : new Intl.DateTimeFormat('en-ET', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `ETB ${amount.toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : '—';
}

function titleCase(value) {
  return value.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

export default function SystemBankSlipReceipt({ slip, settings = [], onClose }) {
  if (!slip) return null;

  const isDeposit = slip.transaction_type === 'deposit';
  const verified = ['verified', 'vouchered'].includes(slip.status);
  const rejected = slip.status === 'rejected';
  const amount = Number(slip.amount ?? slip.expected_amount);
  const previousBalance = slip.previous_balance == null ? Number.NaN : Number(slip.previous_balance);
  const calculatedNewBalance = isDeposit
    ? previousBalance + amount
    : previousBalance - amount;
  const newBalance = slip.new_balance != null && Number.isFinite(Number(slip.new_balance))
    ? Number(slip.new_balance)
    : calculatedNewBalance;
  const receiptNo = `DEMO-${String(slip.id).padStart(6, '0')}`;
  const bankReference = slip.deposit_reference || slip.bank_reference || slip.system_reference || '—';
  const statusLabel = rejected ? 'REJECTED' : verified ? 'COMPLETED' : 'PENDING';
  const statusClass = rejected
    ? 'bg-red-100 text-red-800'
    : verified
      ? 'bg-green-100 text-green-800'
      : 'bg-amber-100 text-amber-900';
  const amountWords = Number.isFinite(amount) && amount >= 0
    ? titleCase(amountInWords(amount))
    : '—';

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
      className="receipt-print-root mx-auto w-full max-w-3xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
      aria-label={isDeposit ? 'MAU SACCO Deposit Receipt' : 'MAU SACCO Withdrawal Receipt'}
    >
      <header className="flex items-center gap-4 px-5 py-5 sm:px-8" style={{ backgroundColor: '#0B3C6D' }}>
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-white/60 text-white">
          <Building2 size={30} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1 text-white">
          <h1 className="font-serif text-2xl font-bold tracking-wide">MAU SACCO</h1>
          <p className="mt-1 text-sm font-medium">Mekdela Amba University</p>
          <p className="text-xs sm:text-sm">Staff Savings and Credit Cooperative Society</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-100"
          >
            <Printer size={16} aria-hidden="true" />
            View / Print
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="rounded-lg border border-white/50 p-2 text-white hover:bg-white/10"
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="px-5 py-3 text-center font-bold tracking-wide text-white sm:text-lg" style={{ backgroundColor: '#008B99' }}>
        {isDeposit ? 'DEPOSIT RECEIPT (ገንዘብ ገቢ)' : 'WITHDRAWAL RECEIPT (ገንዘብ ወጪ)'}
      </div>

      <main className="space-y-4 p-5 sm:p-8">
        <div className="rounded-lg border border-sky-200 px-4 py-3 text-center" style={{ backgroundColor: '#E6F0FA' }}>
          <p className="font-bold tracking-wide text-[#0B3C6D]">MAU SACCO – SYSTEM SAMPLE</p>
          <p className="mt-1 text-xs font-extrabold tracking-[0.12em] text-red-700">
            SAMPLE • NOT A VALID BANK RECEIPT
          </p>
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-300">
          <table className="w-full border-collapse text-sm">
            <tbody className="divide-y divide-slate-200">
              <tr><th scope="row" className="w-2/5 bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Receipt No:</th><td className="px-3 py-2 font-semibold">{receiptNo}</td></tr>
              <tr><th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Date &amp; Time:</th><td className="px-3 py-2">{formatReceiptDate(slip.created_at)}</td></tr>
              <tr><th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Member Name:</th><td className="px-3 py-2">{slip.member_name || '—'}</td></tr>
              <tr><th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Member ID:</th><td className="px-3 py-2">{slip.member_code || '—'}</td></tr>
              <tr><th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Member Account No:</th><td className="px-3 py-2">{slip.account_no || 'Not on file'}</td></tr>
              <tr><th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Amount:</th><td className="px-3 py-2 text-base font-extrabold text-[#0B3C6D]">{formatAmount(amount)}</td></tr>
              <tr><th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Amount in Words:</th><td className="px-3 py-2 capitalize">{amountWords}</td></tr>
              <tr><th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Service Charge:</th><td className="px-3 py-2">ETB 0.00</td></tr>
              <tr><th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Previous Balance:</th><td className="px-3 py-2">{formatAmount(previousBalance)}</td></tr>
              <tr style={{ backgroundColor: '#D5F3F0' }}>
                <th scope="row" className="px-3 py-2 text-left font-bold text-[#0B3C6D]">
                  {verified ? 'New Balance:' : 'Projected New Balance:'}
                </th>
                <td className="px-3 py-2 font-extrabold text-[#0B3C6D]">{formatAmount(newBalance)}</td>
              </tr>
              <tr><th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Payment Method:</th><td className="px-3 py-2">Bank Transfer</td></tr>
              <tr>
                <th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">
                  {slip.deposit_reference && !slip.bank_reference ? 'Member CBE Deposit Reference:' : 'Bank Reference:'}
                </th>
                <td className="px-3 py-2 break-all">
                  {bankReference}
                  {!slip.deposit_reference && !slip.bank_reference && <span className="ml-2 text-xs text-slate-500">(System reference)</span>}
                </td>
              </tr>
              {slip.deposit_date && (
                <tr>
                  <th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Member Deposit Date:</th>
                  <td className="px-3 py-2">{slip.deposit_date}</td>
                </tr>
              )}
              <tr>
                <th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Processed By:</th>
                <td className="px-3 py-2">{verified && slip.verified_by_name ? slip.verified_by_name : 'Pending Accountant Verification'}</td>
              </tr>
              <tr><th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Branch:</th><td className="px-3 py-2">MAU SACCO Office</td></tr>
              <tr>
                <th scope="row" className="bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Status:</th>
                <td className="px-3 py-2"><span className={`inline-flex rounded-full px-3 py-1 text-xs font-extrabold tracking-wide ${statusClass}`}>{statusLabel}</span></td>
              </tr>
            </tbody>
          </table>
        </div>

        {isDeposit && <OfficialBankAccount settings={settings} />}

        {slip.voucher_no && (
          <p className="text-sm font-semibold text-green-800">Official MAU SACCO Voucher: {slip.voucher_no}</p>
        )}
      </main>

      <footer className="px-5 py-4 text-center text-sm italic text-white sm:px-8" style={{ backgroundColor: '#0B3C6D' }}>
        For MAU SACCO system demonstration only. Verify actual bank transfers through the bank’s official channel.
      </footer>
    </section>
  );
}
