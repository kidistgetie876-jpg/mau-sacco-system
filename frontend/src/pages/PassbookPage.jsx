import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import api from '../api/client';

export default function PassbookPage({ user, memberProfile, membersList, onNotify }) {
  const isMember = user.role === 'member';
  const [selectedMemberId, setSelectedMemberId] = useState(null);
  const [passbook, setPassbook] = useState(null);
  const [loadErrorMemberId, setLoadErrorMemberId] = useState('');
  const activeMemberId = isMember && memberProfile
    ? String(memberProfile.id)
    : selectedMemberId ?? (membersList[0] ? String(membersList[0].id) : '');

  useEffect(() => {
    if (!activeMemberId) return undefined;

    let active = true;
    const loadPassbook = async () => {
      try {
        const response = await api.get(`/savings/${activeMemberId}/passbook`);
        if (active) {
          setPassbook(response.data);
          setLoadErrorMemberId('');
        }
      } catch (error) {
        if (active) {
          setPassbook(null);
          setLoadErrorMemberId(activeMemberId);
          onNotify('error', error.response?.data?.error || 'Could not load passbook.');
        }
      }
    };

    loadPassbook();
    const intervalId = window.setInterval(loadPassbook, 60000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [activeMemberId, onNotify]);

  const activePassbook = passbook && String(passbook.member.id) === activeMemberId
    ? passbook
    : null;
  const transactionsWithTotals = activePassbook
    ? (() => {
        const balances = {
          regular_saving: Number(activePassbook.member.regular_saving_balance ?? 0),
          non_regular_saving: Number(activePassbook.member.non_regular_saving_balance ?? 0),
          share: Number(activePassbook.member.share_balance ?? 0),
        };
        const memberSalary = Number(activePassbook.member.monthly_salary ?? 0);
        const accountBalanceKeys = {
          regular_saving: 'regular_saving',
          non_regular_saving: 'non_regular_saving',
          share: 'share',
        };

        return activePassbook.transactions.map((transaction) => {
          const totalBalanceAfter = Number(
            (
              memberSalary +
              balances.regular_saving +
              balances.non_regular_saving +
              balances.share
            ).toFixed(2)
          );
          const balanceKey = accountBalanceKeys[transaction.account_type];
          const amount = Number(transaction.amount ?? 0);
          const transactionEffect = transaction.approval_status &&
            transaction.approval_status !== 'approved'
            ? 0
            : transaction.tx_type === 'withdrawal'
              ? -amount
              : ['deposit', 'interest', 'dividend'].includes(transaction.tx_type)
                ? amount
                : 0;

          if (balanceKey && transactionEffect !== 0) {
            balances[balanceKey] = Number((balances[balanceKey] - transactionEffect).toFixed(2));
          }

          return { ...transaction, total_balance_after: totalBalanceAfter };
        });
      })()
    : [];

  const member = activePassbook?.member;
  const totalBalance = member
    ? Number((
        Number(member.monthly_salary ?? 0) +
        Number(member.regular_saving_balance ?? 0) +
        Number(member.non_regular_saving_balance ?? 0) +
        Number(member.share_balance ?? 0)
      ).toFixed(2))
    : 0;

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <BookOpen size={24} className="text-blue-900" />
            Passbook
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review your savings, share balances, and complete transaction history.
          </p>
        </div>
        {!isMember && (
          <label className="w-full sm:w-80">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Select Member</span>
            <select
              value={activeMemberId}
              onChange={(event) => {
                setSelectedMemberId(event.target.value);
                setPassbook(null);
                setLoadErrorMemberId('');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">-- Choose Member --</option>
              {membersList.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.member_code} - {item.full_name} ({item.status})
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

      {member && (
        <>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">Financial statement for</p>
            <h2 className="mt-1 text-lg font-bold text-slate-900">
              {member.full_name} <span className="font-medium text-slate-500">({member.member_code})</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total Balance</p>
              <p className="mt-2 text-xl font-bold text-slate-900">{totalBalance.toLocaleString()} ETB</p>
            </div>
            <div className="rounded-xl border border-blue-100 bg-blue-50 p-4">
              <p className="inline-flex rounded-full border border-blue-200 bg-blue-100 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-blue-800">Regular</p>
              <p className="mt-2 text-xl font-bold text-blue-900">
                {Number(member.regular_saving_balance ?? 0).toLocaleString()} ETB
              </p>
            </div>
            <div className="rounded-xl border border-sky-100 bg-sky-50 p-4">
              <p className="inline-flex rounded-full border border-sky-200 bg-sky-100 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-sky-800">Non-Regular</p>
              <p className="mt-2 text-xl font-bold text-sky-900">
                {Number(member.non_regular_saving_balance ?? 0).toLocaleString()} ETB
              </p>
            </div>
            <div className="rounded-xl border border-indigo-100 bg-indigo-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Shares</p>
              <p className="mt-2 text-xl font-bold text-indigo-900">
                {Number(member.share_balance ?? 0).toLocaleString()} ETB
              </p>
              <p className="mt-1 text-xs text-indigo-700">{Number(member.share_count ?? 0)} shares</p>
            </div>
          </div>
        </>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-lg font-bold text-slate-900">Transaction History</h2>
          <p className="mt-1 text-sm text-slate-500">Deposits, withdrawals, interest, and share purchases.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-3 py-3">Date (ቀን)</th>
                <th className="px-3 py-3">Account</th>
                <th className="px-3 py-3">Type (Deposit / Payroll / Withdrawal)</th>
                <th className="px-3 py-3">Shares</th>
                <th className="px-3 py-3">Amount (ETB)</th>
                <th className="px-3 py-3">Balance (ቀሪ)</th>
                <th className="px-3 py-3">Total (አጠቃላይ)</th>
                <th className="px-3 py-3">Payroll Period / Reference / Remarks</th>
                <th className="px-3 py-3">Recorded By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {activeMemberId && !activePassbook && loadErrorMemberId !== activeMemberId && (
                <tr>
                  <td colSpan="9" className="px-4 py-6 text-center text-slate-500">Loading passbook...</td>
                </tr>
              )}
              {!activeMemberId && (
                <tr>
                  <td colSpan="9" className="px-4 py-6 text-center text-slate-500">
                    Select a member to view their passbook.
                  </td>
                </tr>
              )}
              {loadErrorMemberId === activeMemberId && (
                <tr>
                  <td colSpan="9" className="px-4 py-6 text-center text-red-600">
                    Unable to load transaction history.
                  </td>
                </tr>
              )}
              {activePassbook?.transactions.length === 0 && (
                <tr>
                  <td colSpan="9" className="px-4 py-6 text-center text-slate-500">No passbook entries yet.</td>
                </tr>
              )}
              {transactionsWithTotals.map((transaction) => (
                <tr key={transaction.id}>
                  <td className="px-3 py-3 text-slate-600">
                    {new Date(transaction.tx_date).toLocaleDateString()}
                  </td>
                  <td className="px-3 py-3 capitalize">{transaction.account_type.replace('_', ' ')}</td>
                  <td className="px-3 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        transaction.approval_status === 'pending'
                          ? 'bg-amber-100 text-amber-800'
                          : transaction.approval_status === 'rejected'
                            ? 'bg-slate-200 text-slate-700'
                            : transaction.tx_type === 'withdrawal'
                              ? 'bg-red-100 text-red-700'
                              : transaction.tx_type === 'interest'
                                ? 'bg-sky-100 text-sky-800'
                                : 'bg-sky-100 text-sky-800'
                      }`}
                    >
                      {transaction.approval_status === 'pending'
                        ? 'Pending Approval'
                        : transaction.approval_status === 'rejected'
                          ? 'Rejected'
                          : transaction.tx_type === 'deposit' && transaction.payment_method === 'payroll_deduction'
                            ? 'Payroll Deposit'
                            : transaction.tx_type.charAt(0).toUpperCase() + transaction.tx_type.slice(1)}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    {transaction.share_qty > 0
                      ? `${transaction.share_qty} × ${transaction.unit_share_price}`
                      : '-'}
                  </td>
                  <td className={`px-3 py-3 font-semibold ${transaction.tx_type === 'withdrawal' ? 'text-red-700' : ''}`}>
                    {transaction.tx_type === 'withdrawal' ? '-' : ''}
                    {Number(transaction.amount ?? 0).toLocaleString()}
                  </td>
                  <td className="px-3 py-3 font-bold text-blue-900">
                    {transaction.balance_after == null
                      ? '—'
                      : Number(transaction.balance_after).toLocaleString()}
                  </td>
                  <td className="px-3 py-3 font-bold text-sky-900">
                    {transaction.total_balance_after.toLocaleString()}
                  </td>
                  <td className="px-3 py-3 text-slate-600">
                    {transaction.payroll_period ? `[${transaction.payroll_period}] ` : ''}
                    {transaction.reference_no ? `${transaction.reference_no} · ` : ''}
                    {transaction.remarks || '-'}
                  </td>
                  <td className="px-3 py-3 text-slate-500">{transaction.recorded_by_name || 'System'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
