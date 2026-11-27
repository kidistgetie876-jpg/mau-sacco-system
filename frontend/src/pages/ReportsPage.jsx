import { Printer, BarChart3 } from 'lucide-react';

export default function ReportsPage({ reportSummary, loansList = [] }) {
  if (!reportSummary) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-6 text-sm text-slate-500">
        Loading cooperative reports...
      </div>
    );
  }

  const { members, loans, repayments, ledger } = reportSummary;
  const decidedLoans = loansList.filter((l) => l.status !== 'pending_committee');

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 flex flex-wrap justify-between items-center gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <BarChart3 size={20} className="text-blue-900" /> MAU SACCO Cooperative Reports & Oversight
          </h3>
          <p className="text-xs text-slate-500">
            Member Reports • Saving & Share Reports • Loan & Repayment Reports • Financial Summary • Decision History
          </p>
        </div>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
        >
          <Printer size={15} /> Print Cooperative Report
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* 1. Member Report */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-2 text-sm">
          <h4 className="font-bold text-blue-900 border-b pb-2">1. Member Report</h4>
          <div className="flex justify-between"><span>Total Registered Members:</span><strong>{members.total_members}</strong></div>
          <div className="flex justify-between"><span>Active Members:</span><strong className="text-emerald-700">{members.active_members}</strong></div>
          <div className="flex justify-between"><span>Pending Member Applications:</span><strong className="text-amber-700">{members.pending_members}</strong></div>
          <div className="flex justify-between"><span>Dismissed (3-Strike) / Resigned:</span><strong>{members.dismissed_members} / {members.resigned_members}</strong></div>
          <div className="flex justify-between"><span>Academic vs Admin Staff:</span><strong>{members.academic_members} / {members.admin_members}</strong></div>
        </div>

        {/* 2. Saving & Share Report */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-2 text-sm">
          <h4 className="font-bold text-teal-800 border-b pb-2">2. Saving & Share Capital Report</h4>
          <div className="flex justify-between"><span>Total Regular Savings:</span><strong>{members.total_regular_saving.toLocaleString()} ETB</strong></div>
          <div className="flex justify-between"><span>Total Non-Regular Savings:</span><strong>{members.total_non_regular_saving.toLocaleString()} ETB</strong></div>
          <div className="flex justify-between">
            <span>Combined Total Savings:</span>
            <strong className="text-teal-700">
              {(members.total_regular_saving + members.total_non_regular_saving).toLocaleString()} ETB
            </strong>
          </div>
          <div className="flex justify-between"><span>Total Share Capital ({members.total_shares_count} shares):</span><strong>{members.total_share_capital.toLocaleString()} ETB</strong></div>
          <div className="flex justify-between"><span>Total Annual Dividends Distributed:</span><strong>{ledger.total_dividends_paid.toLocaleString()} ETB</strong></div>
        </div>

        {/* 3. Loan Report */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-2 text-sm">
          <h4 className="font-bold text-indigo-800 border-b pb-2">3. Loan Report</h4>
          <div className="flex justify-between"><span>Total Loan Applications:</span><strong>{loans.total_loans}</strong></div>
          <div className="flex justify-between"><span>Pending Committee / Pending Chairperson:</span><strong>{loans.pending_committee_loans} / {loans.pending_chairperson_loans}</strong></div>
          <div className="flex justify-between"><span>Approved (Awaiting Disbursement):</span><strong>{loans.awaiting_disbursement}</strong></div>
          <div className="flex justify-between"><span>Active Disbursed / Completed / Rejected:</span><strong>{loans.active_disbursed_loans} / {loans.completed_loans} / {loans.rejected_loans}</strong></div>
          <div className="flex justify-between"><span>Total Principal Disbursed:</span><strong>{loans.total_disbursed_amount.toLocaleString()} ETB</strong></div>
          <div className="flex justify-between"><span>Total Outstanding Loan Balance:</span><strong className="text-blue-900">{loans.total_outstanding_balance.toLocaleString()} ETB</strong></div>
        </div>

        {/* 4. Repayment & Financial Summary */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-2 text-sm">
          <h4 className="font-bold text-slate-800 border-b pb-2">4. Repayment & Financial Summary</h4>
          <div className="flex justify-between"><span>Paid Installments Count:</span><strong>{repayments.paid_installments}</strong></div>
          <div className="flex justify-between"><span>Total Principal Repaid:</span><strong>{repayments.total_repaid_principal.toLocaleString()} ETB</strong></div>
          <div className="flex justify-between"><span>Total Loan Interest / Service Repaid:</span><strong>{repayments.total_repaid_interest.toLocaleString()} ETB</strong></div>
          <div className="flex justify-between"><span>Total Cash Repaid:</span><strong className="text-emerald-700">{repayments.total_repaid_amount.toLocaleString()} ETB</strong></div>
          <div className="flex justify-between pt-2 border-t"><span>Ledger Total Income / Expense:</span><strong>{ledger.total_income.toLocaleString()} / {ledger.total_expense.toLocaleString()} ETB</strong></div>
          <div className="flex justify-between"><span>Net Financial Balance:</span><strong className="text-blue-900">{ledger.net_balance.toLocaleString()} ETB</strong></div>
        </div>
      </div>

      {/* 5. Decision History */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <h4 className="font-bold text-slate-800 mb-3">5. Loan Decision & Authorization History</h4>
        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
              <tr>
                <th className="px-3 py-2">Loan Code</th>
                <th className="px-3 py-2">Applicant</th>
                <th className="px-3 py-2">Amount</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Committee Note</th>
                <th className="px-3 py-2">Chairperson Note / Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {decidedLoans.length === 0 && (
                <tr>
                  <td colSpan="6" className="px-3 py-4 text-center text-slate-400">
                    No loan decisions recorded yet.
                  </td>
                </tr>
              )}
              {decidedLoans.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2 font-semibold">{l.loan_code}</td>
                  <td className="px-3 py-2">{l.full_name}</td>
                  <td className="px-3 py-2">{(l.approved_amount || l.requested_amount).toLocaleString()} ETB</td>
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