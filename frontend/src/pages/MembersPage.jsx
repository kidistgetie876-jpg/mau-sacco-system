import { useState } from 'react';
import { UserPlus, CheckCircle, XCircle, AlertTriangle, LogOut, Edit3, X } from 'lucide-react';
import api from '../api/client';

const initialForm = {
  full_name: '',
  username: '',
  password: '',
  ledger_no: '',
  phone: '',
  email: '',
  department: '',
  staff_category: 'academic',
  employment_type: 'permanent',
  monthly_salary: '',
  monthly_regular_saving: '500',
  bank_account: '',
  beneficiary_name: '',
  beneficiary_relation: '',
  initial_shares: '1',
  auto_approve: true,
};

export default function MembersPage({ user, membersList, settings = [], onRefresh, onNotify }) {
  const [form, setForm] = useState(initialForm);
  const [submitting, setSubmitting] = useState(false);

  // Edit Member States
  const [editingMember, setEditingMember] = useState(null);
  const [editForm, setEditForm] = useState({
    full_name: '',
    ledger_no: '',
    phone: '',
    department: '',
    staff_category: 'academic',
    employment_type: 'permanent',
    monthly_salary: '',
    monthly_regular_saving: '',
    bank_account: '',
    beneficiary_name: '',
    beneficiary_relation: '',
  });

  const regFee = settings.find((s) => s.setting_key === 'registration_fee')?.setting_value || '50';
  const sharePrice = settings.find((s) => s.setting_key === 'share_unit_price')?.setting_value || '100';

  const canRegister = ['chairperson', 'accountant'].includes(user.role);
  const canApprove = user.role === 'chairperson';
  const canWarn = ['chairperson', 'accountant'].includes(user.role);
  const canSettle = ['chairperson', 'accountant'].includes(user.role);
  const canEdit = ['chairperson', 'accountant', 'admin'].includes(user.role);

  const handleRegister = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.post('/members', form);
      onNotify('success', `Member ${res.data.member_code} registered (${res.data.status}).`);
      setForm(initialForm);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to register member.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (id, status) => {
    try {
      await api.patch(`/members/${id}/approve`, { status });
      onNotify('success', `Member status updated to ${status}.`);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to update status.');
    }
  };

  const handleWarn = async (id, name) => {
    const reason = window.prompt(
      `Issue warning for ${name}?\nType reason: missed_saving or missed_loan_repayment`,
      'missed_saving'
    );
    if (!reason) return;
    try {
      const res = await api.post(`/members/${id}/warn`, {
        reason: reason === 'missed_loan_repayment' ? 'missed_loan_repayment' : 'missed_saving',
        notes: 'Issued from Members panel',
      });
      onNotify('success', res.data.message);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to issue warning.');
    }
  };

  const handleSettleExit = async (m) => {
    const ok = window.confirm(
      `Settle exit & close account for ${m.full_name} (${m.member_code})?\n\nThis returns Saving + Shares, deducts any unpaid Loan balance, and retains the non-refundable ${regFee} ETB registration fee.`
    );
    if (!ok) return;
    try {
      const res = await api.post(`/members/${m.id}/settle-exit`);
      onNotify('success', res.data.message);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Exit settlement failed.');
    }
  };

  const openEditModal = (m) => {
    setEditingMember(m);
    setEditForm({
      full_name: m.full_name || '',
      ledger_no: m.ledger_no || '',
      phone: m.phone || '',
      department: m.department || '',
      staff_category: m.staff_category || 'academic',
      employment_type: m.employment_type || 'permanent',
      monthly_salary: m.monthly_salary || '',
      monthly_regular_saving: m.monthly_regular_saving || '',
      bank_account: m.bank_account || '',
      beneficiary_name: m.beneficiary_name || '',
      beneficiary_relation: m.beneficiary_relation || '',
    });
  };

  const handleUpdateMember = async (e) => {
    e.preventDefault();
    try {
      await api.put(`/members/${editingMember.id}`, editForm);
      onNotify('success', `Member ${editingMember.member_code} updated successfully.`);
      setEditingMember(null);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to update member.');
    }
  };

  return (
    <div className="space-y-6">
      {canRegister && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
            <UserPlus size={20} className="text-blue-900" /> Register New MAU Staff Member
          </h3>
          <form onSubmit={handleRegister} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name *</label>
                <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Login Username *</label>
                <input required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Login Password *</label>
                <input type="password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Ledger No (ደ/ቁ)</label>
                <input value={form.ledger_no} onChange={(e) => setForm({ ...form, ledger_no: e.target.value })} placeholder="e.g. 39" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Phone *</label>
                <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Department *</label>
                <input required value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Staff Category</label>
                <select value={form.staff_category} onChange={(e) => setForm({ ...form, staff_category: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                  <option value="academic">Academic (መምህራን)</option>
                  <option value="admin">Admin (አስተዳደር)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Employment Type</label>
                <select value={form.employment_type} onChange={(e) => setForm({ ...form, employment_type: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                  <option value="permanent">Permanent</option>
                  <option value="contract">Contract</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Monthly Salary (ETB) *</label>
                <input type="number" required value={form.monthly_salary} onChange={(e) => setForm({ ...form, monthly_salary: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Monthly Saving Plan (ETB/mo)</label>
                <input type="number" min="100" value={form.monthly_regular_saving} onChange={(e) => setForm({ ...form, monthly_regular_saving: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Initial Shares ({sharePrice} ETB/share)</label>
                <input type="number" min="1" value={form.initial_shares} onChange={(e) => setForm({ ...form, initial_shares: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">CBE Bank Account</label>
                <input value={form.bank_account} onChange={(e) => setForm({ ...form, bank_account: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Beneficiary (ወራሽ)</label>
                <input value={form.beneficiary_name} onChange={(e) => setForm({ ...form, beneficiary_name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Relation</label>
                <input value={form.beneficiary_relation} onChange={(e) => setForm({ ...form, beneficiary_relation: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
            </div>

            {canApprove && (
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={form.auto_approve} onChange={(e) => setForm({ ...form, auto_approve: e.target.checked })} />
                Approve membership immediately
              </label>
            )}

            <div>
              <button type="submit" disabled={submitting} className="px-4 py-2 bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer">
                {submitting ? 'Registering...' : `Register Member (+${regFee} ETB Reg. Fee)`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Member Modal */}
      {editingMember && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-3">
              <h3 className="text-lg font-bold text-slate-800">
                Edit Member — {editingMember.member_code}
              </h3>
              <button onClick={() => setEditingMember(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleUpdateMember} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
                  <input required value={editForm.full_name} onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Ledger No (ደ/ቁ)</label>
                  <input value={editForm.ledger_no} onChange={(e) => setEditForm({ ...editForm, ledger_no: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Phone</label>
                  <input required value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Department</label>
                  <input required value={editForm.department} onChange={(e) => setEditForm({ ...editForm, department: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Staff Category</label>
                  <select value={editForm.staff_category} onChange={(e) => setEditForm({ ...editForm, staff_category: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                    <option value="academic">Academic (መምህራን)</option>
                    <option value="admin">Admin (አስተዳደር)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Employment Type</label>
                  <select value={editForm.employment_type} onChange={(e) => setEditForm({ ...editForm, employment_type: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                    <option value="permanent">Permanent</option>
                    <option value="contract">Contract</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Monthly Salary (ETB)</label>
                  <input type="number" required value={editForm.monthly_salary} onChange={(e) => setEditForm({ ...editForm, monthly_salary: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Monthly Saving Plan (ETB/mo)</label>
                  <input type="number" min="100" value={editForm.monthly_regular_saving} onChange={(e) => setEditForm({ ...editForm, monthly_regular_saving: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">CBE Bank Account</label>
                  <input value={editForm.bank_account} onChange={(e) => setEditForm({ ...editForm, bank_account: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Beneficiary (ወራሽ)</label>
                  <input value={editForm.beneficiary_name} onChange={(e) => setEditForm({ ...editForm, beneficiary_name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button type="submit" className="px-4 py-2 bg-blue-900 text-white text-sm font-semibold rounded-lg cursor-pointer">Save Changes</button>
                <button type="button" onClick={() => setEditingMember(null)} className="px-4 py-2 bg-slate-200 text-slate-700 text-sm font-semibold rounded-lg cursor-pointer">Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <h3 className="text-lg font-bold text-slate-800 mb-4">Registered MAU SACCO Members</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
              <tr>
                <th className="px-3 py-3">Code / ደ/ቁ</th>
                <th className="px-3 py-3">Full Name</th>
                <th className="px-3 py-3">Category / Dept</th>
                <th className="px-3 py-3">Reg. Saving</th>
                <th className="px-3 py-3">Shares</th>
                <th className="px-3 py-3">Warnings</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {membersList.length === 0 && (
                <tr>
                  <td colSpan="8" className="px-4 py-6 text-center text-slate-400">No members registered yet.</td>
                </tr>
              )}
              {membersList.map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-3 font-semibold">
                    {m.member_code}
                    {m.ledger_no && <span className="block text-xs text-slate-400">ደ/ቁ: {m.ledger_no}</span>}
                  </td>
                  <td className="px-3 py-3">
                    <span className="font-medium text-slate-900">{m.full_name}</span>
                    <span className="block text-xs text-slate-500">{m.phone}</span>
                  </td>
                  <td className="px-3 py-3">
                    <span className="capitalize">{m.staff_category}</span> ({m.employment_type})
                    <span className="block text-xs text-slate-500">{m.department}</span>
                  </td>
                  <td className="px-3 py-3 font-medium">{m.regular_saving_balance.toLocaleString()} ETB</td>
                  <td className="px-3 py-3">{m.share_balance.toLocaleString()} ETB ({m.share_count})</td>
                  <td className="px-3 py-3 font-semibold text-amber-700">{m.warning_count} / 3</td>
                  <td className="px-3 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                      m.status === 'active' ? 'bg-emerald-100 text-emerald-800' : m.status === 'pending' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-700'
                    }`}>
                      {m.status}
                    </span>
                  </td>
                  <td className="px-3 py-3 space-x-1.5 whitespace-nowrap">
                    {canEdit && m.status !== 'resigned' && (
                      <button onClick={() => openEditModal(m)} className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs rounded cursor-pointer">
                        <Edit3 size={13} /> Edit
                      </button>
                    )}
                    {canApprove && m.status === 'pending' && (
                      <>
                        <button onClick={() => handleStatusChange(m.id, 'active')} className="inline-flex items-center gap-1 px-2 py-1 bg-emerald-600 text-white text-xs rounded hover:bg-emerald-700 cursor-pointer">
                          <CheckCircle size={13} /> Approve
                        </button>
                        <button onClick={() => handleStatusChange(m.id, 'suspended')} className="inline-flex items-center gap-1 px-2 py-1 bg-red-600 text-white text-xs rounded hover:bg-red-700 cursor-pointer">
                          <XCircle size={13} /> Reject
                        </button>
                      </>
                    )}
                    {canWarn && m.status === 'active' && (
                      <button onClick={() => handleWarn(m.id, m.full_name)} className="inline-flex items-center gap-1 px-2 py-1 bg-amber-600 text-white text-xs rounded hover:bg-amber-700 cursor-pointer">
                        <AlertTriangle size={13} /> Warn
                      </button>
                    )}
                    {canSettle && m.status !== 'resigned' && (
                      <button onClick={() => handleSettleExit(m)} className="inline-flex items-center gap-1 px-2 py-1 bg-slate-700 text-white text-xs rounded hover:bg-slate-800 cursor-pointer">
                        <LogOut size={13} /> Exit / Settle
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}