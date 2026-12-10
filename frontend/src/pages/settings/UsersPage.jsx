import { useState } from 'react';
import { KeyRound, Save, ShieldCheck, Trash2 } from 'lucide-react';
import api from '../../api/client';
import { useLanguage } from '../../i18n/useLanguage';

const ROLES = [
  { value: 'chairperson', label: 'Chairperson' },
  { value: 'loan_committee', label: 'Loan Committee' },
  { value: 'accountant', label: 'Accountant' },
  { value: 'finance', label: 'Finance' },
  { value: 'auditor', label: 'Auditor' },
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
];

export default function UsersPage({
  user,
  usersList,
  onRefresh,
  onNotify,
  onRecoveryEmailSaved,
}) {
  const { t } = useLanguage();
  const [roleFilter, setRoleFilter] = useState('all');
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [deletingUsers, setDeletingUsers] = useState(false);
  const [emailDrafts, setEmailDrafts] = useState({});
  const [savingEmailUserId, setSavingEmailUserId] = useState(null);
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

  const handleSaveEmail = async (event, targetUser) => {
    event.preventDefault();
    setSavingEmailUserId(targetUser.id);
    try {
      const response = await api.put(`/users/${targetUser.id}/email`, {
        email: emailDrafts[targetUser.id] ?? targetUser.email ?? '',
      });
      setEmailDrafts((drafts) => ({ ...drafts, [targetUser.id]: response.data.email }));
      if (Number(targetUser.id) === Number(user.id)) {
        onRecoveryEmailSaved?.(response.data.email);
      }
      onNotify('success', response.data.message);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to update the Admin recovery email.');
    } finally {
      setSavingEmailUserId(null);
    }
  };

  const filteredUsers =
    roleFilter === 'all' ? usersList : usersList.filter((u) => u.role === roleFilter);
  const selectableUsers = filteredUsers.filter(
    (u) => u.username !== 'admin' && Number(u.id) !== Number(user.id)
  );
  const selectableUserIds = selectableUsers.map((u) => Number(u.id));
  const allSelectableUsersSelected =
    selectableUserIds.length > 0 &&
    selectableUserIds.every((id) => selectedUserIds.includes(id));

  const handleDeleteSelectedUsers = async () => {
    const ids = selectedUserIds;
    if (ids.length === 0) return;
    if (!window.confirm(`Permanently delete ${ids.length} selected user account(s) and linked member records?`)) {
      return;
    }

    setDeletingUsers(true);
    try {
      const res = await api.post('/users/bulk-delete', { ids });
      onNotify('success', res.data.message);
      setSelectedUserIds([]);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to delete selected users.');
    } finally {
      setDeletingUsers(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
          <ShieldCheck size={20} className="text-blue-900" /> {t('Create User Account & Assign Role')}
        </h3>
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Full Name *')}</label>
              <input
                value={newUser.full_name}
                onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })}
                required
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Username *')}</label>
              <input
                value={newUser.username}
                onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                required
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Password *')}</label>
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
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Assign Role *')}</label>
              <select
                value={newUser.role}
                onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {t(r.label)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="submit"
            className="px-4 py-2 bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
          >
            {t('Create User')}
          </button>
        </form>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
          <h3 className="text-lg font-bold text-slate-800">
            {t('User Accounts & Role Permissions')} ({filteredUsers.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            {selectedUserIds.length > 0 && (
              <button
                type="button"
                onClick={handleDeleteSelectedUsers}
                disabled={deletingUsers}
                className="inline-flex items-center gap-2 px-3 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                <Trash2 size={15} /> Delete Selected ({selectedUserIds.length})
              </button>
            )}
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
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
              <tr>
                <th className="px-3 py-3">
                  <input
                    type="checkbox"
                    aria-label="Select all eligible users"
                    checked={allSelectableUsersSelected}
                    onChange={(e) =>
                      setSelectedUserIds((selected) =>
                        e.target.checked
                          ? [...new Set([...selected, ...selectableUserIds])]
                          : selected.filter((id) => !selectableUserIds.includes(id))
                      )
                    }
                  />
                </th>
                <th className="px-3 py-3">ID</th>
                <th className="px-3 py-3">{t('Full Name')}</th>
                <th className="px-3 py-3">{t('Username')}</th>
                <th className="px-3 py-3">{t('Email')}</th>
                <th className="px-3 py-3">{t('Role (Editable)')}</th>
                <th className="px-3 py-3">{t('Status')}</th>
                <th className="px-3 py-3">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredUsers.map((u) => (
                <tr key={u.id}>
                  <td className="px-3 py-3">
                    {u.username !== 'admin' && Number(u.id) !== Number(user.id) && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${u.username}`}
                        checked={selectedUserIds.includes(Number(u.id))}
                        onChange={(e) =>
                          setSelectedUserIds((selected) =>
                            e.target.checked
                              ? [...new Set([...selected, Number(u.id)])]
                              : selected.filter((id) => id !== Number(u.id))
                          )
                        }
                      />
                    )}
                  </td>
                  <td className="px-3 py-3">{u.id}</td>
                  <td className="px-3 py-3 font-medium">{u.full_name}</td>
                  <td className="px-3 py-3 text-slate-600">{u.username}</td>
                  <td className="px-3 py-3">
                    {u.role === 'admin' ? (
                      <form onSubmit={(event) => handleSaveEmail(event, u)} className="flex min-w-64 items-center gap-2">
                        <input
                          type="email"
                          required
                          maxLength={254}
                          autoComplete="email"
                          aria-label={`Recovery email for ${u.username}`}
                          value={emailDrafts[u.id] ?? u.email ?? ''}
                          onChange={(event) =>
                            setEmailDrafts((drafts) => ({ ...drafts, [u.id]: event.target.value }))
                          }
                          className="w-full min-w-0 rounded border border-slate-300 px-2 py-1 text-xs"
                        />
                        <button
                          type="submit"
                          disabled={savingEmailUserId === u.id}
                          className="inline-flex shrink-0 items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <Save size={13} /> Save
                        </button>
                      </form>
                    ) : (
                      <span className="text-slate-600">{u.email || '—'}</span>
                    )}
                  </td>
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
                        u.is_active ? 'bg-sky-100 text-sky-800' : 'bg-red-100 text-red-700'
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