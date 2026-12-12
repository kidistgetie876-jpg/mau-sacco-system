import { Printer, BarChart3 } from 'lucide-react';
import { useLanguage } from '../../i18n/useLanguage';

const formatAmount = (value) => {
  const amount = Number(value);
  return (Number.isFinite(amount) ? amount : 0).toLocaleString();
};

export default function ReportsPage({ reportSummary, loansList = [] }) {
  const { t } = useLanguage();
  if (!reportSummary) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-6 text-sm text-slate-500">
        {t('Loading cooperative reports...')}
      </div>
    );
  }

  const members = reportSummary.members || {};
  const loans = reportSummary.loans || {};
  const repayments = reportSummary.repayments || {};
  const ledger = reportSummary.ledger || {};
  const establishmentCapitalEntries = Array.isArray(ledger.establishment_capital_entries)
    ? ledger.establishment_capital_entries
    : [];
  const decidedLoans = (Array.isArray(loansList) ? loansList : [])
    .filter((loan) => loan && loan.status !== 'pending_committee');

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 flex flex-wrap justify-between items-center gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <BarChart3 size={20} className="text-blue-900" /> {t('MAU SACCO Cooperative Reports & Oversight')}
          </h3>
          <p className="text-xs text-slate-500">
            {t('Member Reports • Saving & Share Reports • Loan & Repayment Reports • Financial Summary • Decision History')}
          </p>
        </div>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
        >
          <Printer size={15} /> {t('Print Cooperative Report')}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* 1. Member Report */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-2 text-sm">
          <h4 className="font-bold text-blue-900 border-b pb-2">{t('1. Member Report')}</h4>
          <div className="flex justify-between"><span>{t('Total Registered Members:')}</span><strong>{members.total_members ?? 0}</strong></div>
          <div className="flex justify-between"><span>{t('Active Members:')}</span><strong className="text-sky-700">{members.active_members ?? 0}</strong></div>
          <div className="flex justify-between"><span>{t('Pending Member Applications:')}</span><strong className="text-amber-700">{members.pending_members ?? 0}</strong></div>
          <div className="flex justify-between"><span>{t('Dismissed (3-Strike) / Resigned:')}</span><strong>{members.dismissed_members ?? 0} / {members.resigned_members ?? 0}</strong></div>
          <div className="flex justify-between"><span>{t('Academic vs Admin Staff:')}</span><strong>{members.academic_members ?? 0} / {members.admin_members ?? 0}</strong></div>
        </div>

        {/* 2. Saving & Share Report */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-2 text-sm">
          <h4 className="font-bold text-sky-800 border-b pb-2">{t('2. Saving & Share Capital Report')}</h4>
          <div className="flex justify-between"><span>{t('Total Regular Savings:')}</span><strong>{formatAmount(members.total_regular_saving)} ETB</strong></div>
          <div className="flex justify-between"><span>{t('Total Non-Regular Savings:')}</span><strong>{formatAmount(members.total_non_regular_saving)} ETB</strong></div>
          <div className="flex justify-between">
            <span>{t('Combined Total Savings:')}</span>
            <strong className="text-sky-700">
              {formatAmount(Number(members.total_regular_saving || 0) + Number(members.total_non_regular_saving || 0))} ETB
            </strong>
          </div>
          <div className="flex justify-between"><span>{t('Total Share Capital ({{count}} shares):', { count: members.total_shares_count ?? 0 })}</span><strong>{formatAmount(members.total_share_capital)} ETB</strong></div>
          <div className="flex justify-between"><span>{t('Total Annual Dividends Distributed:')}</span><strong>{formatAmount(ledger.total_dividends_paid)} ETB</strong></div>
        </div>

        {/* 3. Loan Report */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-2 text-sm">
          <h4 className="font-bold text-indigo-800 border-b pb-2">{t('3. Loan Report')}</h4>
          <div className="flex justify-between"><span>{t('Total Loan Applications:')}</span><strong>{loans.total_loans ?? 0}</strong></div>
          <div className="flex justify-between"><span>Pending Committee / Pending Chairperson:</span><strong>{loans.pending_committee_loans ?? 0} / {loans.pending_chairperson_loans ?? 0}</strong></div>
          <div className="flex justify-between"><span>Approved (Awaiting Disbursement):</span><strong>{loans.awaiting_disbursement ?? 0}</strong></div>
          <div className="flex justify-between"><span>Active Disbursed / Completed / Rejected:</span><strong>{loans.active_disbursed_loans ?? 0} / {loans.completed_loans ?? 0} / {loans.rejected_loans ?? 0}</strong></div>
          <div className="flex justify-between"><span>Total Principal Disbursed:</span><strong>{formatAmount(loans.total_disbursed_amount)} ETB</strong></div>
          <div className="flex justify-between"><span>Total Outstanding Loan Balance:</span><strong className="text-blue-900">{formatAmount(loans.total_outstanding_balance)} ETB</strong></div>
        </div>

        {/* 4. Repayment & Financial Summary */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-2 text-sm">
          <h4 className="font-bold text-slate-800 border-b pb-2">{t('4. Repayment & Financial Summary')}</h4>
          <div className="flex justify-between"><span>Paid Installments Count:</span><strong>{repayments.paid_installments ?? 0}</strong></div>
          <div className="flex justify-between"><span>Total Principal Repaid:</span><strong>{formatAmount(repayments.total_repaid_principal)} ETB</strong></div>
          <div className="flex justify-between"><span>Total Loan Interest / Service Repaid:</span><strong>{formatAmount(repayments.total_repaid_interest)} ETB</strong></div>
          <div className="flex justify-between"><span>Total Cash Repaid:</span><strong className="text-sky-700">{formatAmount(repayments.total_repaid_amount)} ETB</strong></div>
          <div className="flex justify-between pt-2 border-t"><span>Ledger Total Income / Expense:</span><strong>{formatAmount(ledger.total_income)} / {formatAmount(ledger.total_expense)} ETB</strong></div>
          <div className="flex justify-between"><span>Net Financial Balance:</span><strong className="text-blue-900">{formatAmount(ledger.net_balance)} ETB</strong></div>
        </div>
      </div>

      <section className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h4 className="font-bold text-blue-900">{t('Establishment / Seed Capital — Cooperative Treasury')}</h4>
            <p className="mt-1 text-xs text-slate-500">
              {t('Opening capital is treasury income and is separate from individual member savings.')}
            </p>
          </div>
          <strong className="text-blue-900">
            {formatAmount(ledger.establishment_capital_total)} ETB
          </strong>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-3 py-2">{t('Date')}</th>
                <th className="px-3 py-2">{t('Amount (ETB)')}</th>
                <th className="px-3 py-2">{t('Reference / Voucher Number')}</th>
                <th className="px-3 py-2">{t('Source Note')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {establishmentCapitalEntries.map((entry) => (
                <tr key={entry.id}>
                  <td className="px-3 py-2">{String(entry.entry_date || '').slice(0, 10) || '—'}</td>
                  <td className="px-3 py-2 font-semibold">{formatAmount(entry.amount)}</td>
                  <td className="px-3 py-2 font-mono text-xs">{entry.bank_reference || '—'}</td>
                  <td className="px-3 py-2 text-slate-600">{entry.description || '—'}</td>
                </tr>
              ))}
              {establishmentCapitalEntries.length === 0 && (
                <tr>
                  <td colSpan="4" className="px-3 py-4 text-center text-slate-400">
                    {t('No establishment capital entries recorded.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. Decision History */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <h4 className="font-bold text-slate-800 mb-3">{t('5. Loan Decision & Authorization History')}</h4>
        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
              <tr>
                <th className="px-3 py-2">{t('Loan Code')}</th>
                <th className="px-3 py-2">{t('Applicant')}</th>
                <th className="px-3 py-2">{t('Amount')}</th>
                <th className="px-3 py-2">{t('Status')}</th>
                <th className="px-3 py-2">{t('Committee Note')}</th>
                <th className="px-3 py-2">{t('Chairperson Note / Reason')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {decidedLoans.length === 0 && (
                <tr>
                  <td colSpan="6" className="px-3 py-4 text-center text-slate-400">
                    {t('No loan decisions recorded yet.')}
                  </td>
                </tr>
              )}
              {decidedLoans.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2 font-semibold">{l.loan_code}</td>
                  <td className="px-3 py-2">{l.full_name}</td>
                  <td className="px-3 py-2">{formatAmount(l.approved_amount ?? l.requested_amount)} ETB</td>
                  <td className="px-3 py-2">
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100">{l.status}</span>
                  </td>
                  <td className="px-3 py-2 text-slate-600">{l.committee_note || '-'}</td>
                  <td className="px-3 py-2 text-slate-600">{l.chairperson_note || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}