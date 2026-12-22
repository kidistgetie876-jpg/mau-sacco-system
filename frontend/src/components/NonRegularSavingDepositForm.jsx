import { useState } from 'react';
import { FileUp } from 'lucide-react';
import api from '../api/client';
import { getCurrencyUnit } from '../utils/ethiopianAccounting';

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export default function NonRegularSavingDepositForm({
  user,
  memberProfile,
  membersList = [],
  onNotify,
  onSubmitted,
}) {
  const isAccountant = user?.role === 'accountant';
  const [memberId, setMemberId] = useState(String(memberProfile?.id || membersList[0]?.id || ''));
  const [transactionType, setTransactionType] = useState('deposit');
  const [amount, setAmount] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(today);
  const [bankReference, setBankReference] = useState('');
  const [notes, setNotes] = useState('');
  const [attachment, setAttachment] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const activeMembers = membersList.filter((member) => member.status === 'active');
  const selectedMemberId = memberId || String(activeMembers[0]?.id || '');

  const submit = async (event) => {
    event.preventDefault();
    const body = new FormData();
    body.append('transaction_type', transactionType);
    body.append('amount', amount);
    body.append('effective_deposit_date', effectiveDate);
    body.append('bank_reference', bankReference);
    body.append('notes', notes);
    if (attachment) body.append('bank_slip', attachment);
    if (isAccountant) body.append('member_id', selectedMemberId);
    setSubmitting(true);
    try {
      const { data } = await api.post('/savings/non-regular-deposits', body);
      onNotify('success', data.message || 'Your submission was sent directly to the Accountant for approval.');
      setAmount('');
      setBankReference('');
      setNotes('');
      setAttachment(null);
      setTransactionType('deposit');
      event.target.reset();
      onSubmitted?.();
    } catch (error) {
      onNotify('error', error.response?.data?.error || `Unable to submit the Non-Regular Saving ${transactionType}.`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-xl border border-sky-200 bg-white p-5 shadow-sm">
      <div className="mb-4">
        <h2 className="text-lg font-bold text-slate-900">Non-Regular Saving Transaction</h2>
        <p className="mt-1 text-sm text-slate-600">
          {transactionType === 'withdrawal'
            ? 'Submit a withdrawal from your Non-Regular Saving balance directly to the Accountant for approval.'
            : 'Pay at the bank, then submit your deposit details and uploaded bank slip directly to the Accountant. The Official Receipt is issued after approval.'}
        </p>
      </div>
      <form className="grid gap-4 md:grid-cols-2" onSubmit={submit}>
        {isAccountant && (
          <label className="text-sm font-medium text-slate-700">
            Member passbook
            <select className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" value={selectedMemberId} onChange={(event) => setMemberId(event.target.value)} required>
              <option value="">Select a member</option>
              {activeMembers.map((member) => (
                <option key={member.id} value={member.id}>{member.full_name} ({member.member_code})</option>
              ))}
            </select>
          </label>
        )}
        <label className="text-sm font-medium text-slate-700">
          Transaction type
          <select className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" value={transactionType} onChange={(event) => setTransactionType(event.target.value)}>
            <option value="deposit">Non-Regular Saving Deposit</option>
            <option value="withdrawal">Non-Regular Saving Withdrawal</option>
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          {transactionType === 'withdrawal' ? 'Withdrawal amount' : 'Deposit amount'} ({getCurrencyUnit()})
          <input className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Effective date
          <input className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" type="date" value={effectiveDate} onChange={(event) => setEffectiveDate(event.target.value)} required />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Bank reference
          <input className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" maxLength="200" value={bankReference} onChange={(event) => setBankReference(event.target.value)} required />
        </label>
        <label className="text-sm font-medium text-slate-700">
          {transactionType === 'deposit' ? 'Bank slip attachment (required)' : 'Supporting attachment (optional)'} (PDF, JPEG, PNG, WebP; up to 10 MB)
          <input className="mt-1 block w-full rounded-lg border border-slate-300 p-2 text-sm" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" required={transactionType === 'deposit'} onChange={(event) => setAttachment(event.target.files?.[0] || null)} />
        </label>
        <label className="text-sm font-medium text-slate-700 md:col-span-2">
          Notes (optional)
          <textarea className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" maxLength="1000" rows="2" value={notes} onChange={(event) => setNotes(event.target.value)} />
        </label>
        <div className="md:col-span-2">
          <button className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" type="submit" disabled={submitting || (isAccountant && !selectedMemberId)}>
            <FileUp size={16} /> {submitting ? 'Submitting…' : `Submit ${transactionType === 'withdrawal' ? 'Withdrawal' : 'Deposit'} to Accountant`}
          </button>
        </div>
      </form>
    </section>
  );
}
