import { useEffect, useState } from 'react';
import { BookOpen, Sparkles } from 'lucide-react';
import api from '../api/client';

export default function PassbookPage({ user, memberProfile, membersList, settings = [], onRefresh, onNotify }) {
  const isMember = user.role === 'member';
  const canPost = ['accountant', 'admin'].includes(user.role);
  const savingRate =
    settings.find((s) => s.setting_key === 'saving_interest_rate')?.setting_value || '7';

  const [selectedMemberId, setSelectedMemberId] = useState(() => {
    if (isMember && memberProfile) return String(memberProfile.id);
    return membersList[0] ? String(membersList[0].id) : '';
  });
  const [passbook, setPassbook] = useState(null);

  const [txForm, setTxForm] = useState({
    account_type: 'regular_saving',
    tx_type: 'deposit',
    amount: '',
    share_qty: '',
    payment_method: 'payroll_deduction',
    payroll_period: '',
    remarks: '',
  });

  const loadPassbook = async (id) => {
    if (!id) return;
    try {
      const res = await api.get(`/savings/${id}/passbook`);
      setPassbook(res.data);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Could not load passbook.');
    }
  };

  useEffect(() => {
    if (isMember && memberProfile) {
      setSelectedMemberId(String(memberProfile.id));
      loadPassbook(memberProfile.id);
    } else if (!selectedMemberId && membersList[0]) {
      setSelectedMemberId(String(membersList[0].id));
    }
  }, [memberProfile, membersList]);

  useEffect(() => {
    if (selectedMemberId) loadPassbook(selectedMemberId);
  }, [selectedMemberId]);

  const handleTransaction = async (e) => {
    e.preventDefault();
    try {
      await api.post('/savings/transaction', {
        ...txForm,
        member_id: Number(selectedMemberId),
      });
      onNotify('success', 'Passbook transaction recorded.');
      setTxForm({ ...txForm, amount: '', share_qty: '', remarks: '' });
      loadPassbook(selectedMemberId);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Transaction failed.');
    }
  };

  const handleRunInterest = async () => {
    const period = window.prompt('Enter Payroll Period (e.g. Hidar/2019):', '');
    if (period === null) return;
    try {
      const res = await api.post('/savings/run-monthly-interest', { payroll_period: period });
      onNotify(
        'success',
        `Credited ${res.data.total_interest_etb} ETB interest across ${res.data.members_credited} active members.`
      );
      if (selectedMemberId) loadPassbook(selectedMemberId);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to apply monthly interest.');
    }
  };

  return (
    <div className="space-y-6">
      {!isMember && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-wrap gap-4 items-end justify-between">
          <div className="min-w-[260px]">
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Select Member Passbook
            </label>
            <select
              value={selectedMemberId}
              onChange={(e) => setSelectedMemberId(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="">-- Choose Member --</option>
              {membersList.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.member_code} - {m.full_name} ({m.status})
                </option>
              ))}
            </select>
          </div>

          {canPost && (
            <button
              onClick={handleRunInterest}
              className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              <Sparkles size={16} /> Run Monthly {savingRate}% Saving Interest
            </button>
          )}
        </div>
      )}

      {canPost && selectedMemberId && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-4">Record Saving / Share Transaction</h3>
          <form onSubmit={handleTransaction} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Account Type</label>
                <select
                  value={txForm.account_type}
                  onChange={(e) => setTxForm({ ...txForm, account_type: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="regular_saving">Regular Saving (መደበኛ ቁጠባ)</option>
                  <option value="non_regular_saving">Non-Regular Saving</option>
                  <option value="share">Share Capital (ዕጣ)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Transaction Type</label>
                <select
                  value={txForm.tx_type}
                  onChange={(e) => setTxForm({ ...txForm, tx_type: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="deposit">Deposit (ገቢ)</option>
                  <option value="withdrawal">Withdrawal (ወጪ)</option>
                </select>
              </div>
              {txForm.account_type === 'share' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Share Qty (የዕጣ ብዛት)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={txForm.share_qty}
                    onChange={(e) => setTxForm({ ...txForm, share_qty: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (ETB)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={txForm.amount}
                    onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Method</label>
                <select
                  value={txForm.payment_method}
                  onChange={(e) => setTxForm({ ...txForm, payment_method: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="payroll_deduction">Payroll Deduction</option>
                  <option value="bank_transfer">Bank Transfer (CBE)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Payroll Period</label>
                <input
                  value={txForm.payroll_period}
                  onChange={(e) => setTxForm({ ...txForm, payroll_period: e.target.value })}
                  placeholder="e.g. Tikimt/2019"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Remarks</label>
                <input
                  value={txForm.remarks}
                  onChange={(e) => setTxForm({ ...txForm, remarks: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              Post Transaction
            </button>
          </form>
        </div>
      )}

      {passbook && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex flex-wrap justify-between items-center gap-4 mb-4">
            <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <BookOpen size={20} className="text-blue-900" />
              Passbook — {passbook.member.full_name} ({passbook.member.member_code})
            </h3>
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              <span className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-900">
                Regular: {passbook.member.regular_saving_balance.toLocaleString()} ETB
              </span>
              <span className="px-3 py-1.5 rounded-lg bg-teal-50 text-teal-800">
                Non-Regular: {passbook.member.non_regular_saving_balance.toLocaleString()} ETB
              </span>
              <span className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-800">
                Shares: {passbook.member.share_balance.toLocaleString()} ETB ({passbook.member.share_count})
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
                <tr>
                  <th className="px-3 py-3">Date (ቀን)</th>
                  <th className="px-3 py-3">Account</th>
                  <th className="px-3 py-3">Type (ገቢ/ወጪ/ወለድ)</th>
                  <th className="px-3 py-3">Shares</th>
                  <th className="px-3 py-3">Amount (ETB)</th>
                  <th className="px-3 py-3">Balance (ቀሪ)</th>
                  <th className="px-3 py-3">Period / Remarks</th>
                  <th className="px-3 py-3">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {passbook.transactions.length === 0 && (
                  <tr>
                    <td colSpan="8" className="px-4 py-6 text-center text-slate-400">
                      No passbook entries yet.
                    </td>
                  </tr>
                )}
                {passbook.transactions.map((t) => (
                  <tr key={t.id}>
                    <td className="px-3 py-3 text-slate-600">
                      {new Date(t.tx_date).toLocaleDateString()}
                    </td>
                    <td className="px-3 py-3 capitalize">{t.account_type.replace('_', ' ')}</td>
                    <td className="px-3 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          t.tx_type === 'withdrawal'
                            ? 'bg-red-100 text-red-700'
                            : t.tx_type === 'interest'
                            ? 'bg-teal-100 text-teal-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {t.tx_type}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      {t.share_qty > 0 ? `${t.share_qty} × ${t.unit_share_price}` : '-'}
                    </td>
                    <td className="px-3 py-3 font-semibold">{t.amount.toLocaleString()}</td>
                    <td className="px-3 py-3 font-bold text-blue-900">{t.balance_after.toLocaleString()}</td>
                    <td className="px-3 py-3 text-slate-600">
                      {t.payroll_period ? `[${t.payroll_period}] ` : ''}
                      {t.remarks || '-'}
                    </td>
                    <td className="px-3 py-3 text-slate-500">{t.recorded_by_name || 'System'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}