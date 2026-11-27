import { useState } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import api from '../api/client';

const ROLES = [
  { value: 'chairperson', label: 'Chairperson' },
  { value: 'loan_committee', label: 'Loan Committee' },
  { value: 'accountant', label: 'Accountant' },
  { value: 'auditor', label: 'Auditor' },
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
];

export default function UsersPage({ usersList, onRefresh, onNotify }) {
  const [roleFilter, setRoleFilter] = useState('all');
  const [newUser, setNewUser] = useState({
    username: '',
    password: '',
    full_name: '',
    role: 'accountant',
  });

  const handleCreateUser = async (e) => {
    e.preventDefault();
    try {
      await api.post('/users', newUser);
      onNotify('success', `User "${newUser.username}" (${newUser.role}) created successfully.`);
      setNewUser({ username: '', password: '', full_name: '', role: 'accountant' });
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to create user.');
    }
  };

  const handleToggleStatus = async (u) => {
    try {
      const res = await api.patch(`/users/${u.id}/status`, { is_active: !u.is_active });
      onNotify('success', res.data.message);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to update user status.');
    }
  };

  const handleRoleChange = async (u, newRole) => {
    if (newRole === u.role) return;
    try {
      const res = await api.patch(`/users/${u.id}/role`, { role: newRole });
      onNotify('success', res.data.message);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to change role.');
    }
  };

  const handleResetPassword = async (u) => {
    const newPassword = window.prompt(
      `Enter new password (min 6 characters) for ${u.full_name} (${u.username}):`
    );
    if (!newPassword) return;
    try {
      const res = await api.patch(`/users/${u.id}/reset-password`, { newPassword });
      onNotify('success', res.data.message);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Password reset failed.');
    }
  };

  const filteredUsers =
    roleFilter === 'all' ? usersList : usersList.filter((u) => u.role === roleFilter);

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
          <ShieldCheck size={20} className="text-blue-900" /> Create User Account & Assign Role
        </h3>
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name *</label>
              <input
                value={newUser.full_name}
                onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })}
                required
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Username *</label>
              <input
                value={newUser.username}
                onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                required
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Password *</label>
              <input
                type="password"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                required
                minLength={6}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Assign Role *</label>
              <select
                value={newUser.role}
                onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="submit"
            className="px-4 py-2 bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
          >
            Create User
          </button>
        </form>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
          <h3 className="text-lg font-bold text-slate-800">
            User Accounts & Role Permissions ({filteredUsers.length})
          </h3>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
          >
            <option value="all">All Roles</option>
            {ROLES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
              <tr>
                <th className="px-3 py-3">ID</th>
                <th className="px-3 py-3">Full Name</th>
                <th className="px-3 py-3">Username</th>
                <th className="px-3 py-3">Role (Editable)</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredUsers.map((u) => (
                <tr key={u.id}>
                  <td className="px-3 py-3">{u.id}</td>
                  <td className="px-3 py-3 font-medium">{u.full_name}</td>
                  <td className="px-3 py-3 text-slate-600">{u.username}</td>
                  <td className="px-3 py-3">
                    <select
                      value={u.role}
                      onChange={(e) => handleRoleChange(u, e.target.value)}
                      className="px-2 py-1 border border-slate-300 rounded text-xs font-semibold bg-white"
                    >
                      {ROLES.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                        u.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {u.is_active ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td className="px-3 py-3 space-x-2 whitespace-nowrap">
                    <button
                      onClick={() => handleResetPassword(u)}
                      className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 cursor-pointer"
                    >
                      <KeyRound size={12} /> Reset Password
                    </button>
                    {u.username !== 'admin' && (
                      <button
                        onClick={() => handleToggleStatus(u)}
                        className="text-xs px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-100 cursor-pointer"
                      >
                        {u.is_active ? 'Disable' : 'Enable'}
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