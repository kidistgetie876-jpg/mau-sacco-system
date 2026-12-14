import { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  Copy,
  Download,
  KeyRound,
  Pencil,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import api from '../../api/client';
import PasswordInput from '../../components/PasswordInput';
import { useLanguage } from '../../i18n/useLanguage';
import StaffDatabaseUpload from './StaffDatabaseUpload';

const ROLES = [
  { value: 'chairperson', label: 'Chairperson' },
  { value: 'loan_committee', label: 'Loan Committee' },
  { value: 'accountant', label: 'Accountant' },
  { value: 'finance', label: 'Finance' },
  { value: 'auditor', label: 'Auditor' },
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
];

function generateTemporaryPassword() {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}

function downloadStaffCredentials(credentials) {
  const escapeCell = (value) => {
    const text = String(value ?? '');
    const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safeText.replace(/"/g, '""')}"`;
  };
  const rows = [
    ['employee_id', 'full_name', 'user_id', 'username', 'email', 'initial_password'],
    ...credentials.map((credential) => [
      credential.employee_id,
      credential.full_name,
      credential.user_id,
      credential.username,
      credential.email,
      credential.password,
    ]),
  ];
  const csv = rows.map((row) => row.map(escapeCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'university-staff-account-credentials.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function StaffCredentials({ credentials }) {
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-amber-900">
          Initial credentials — passwords shown only when accounts are created
        </p>
        <button
          type="button"
          onClick={() => downloadStaffCredentials(credentials)}
          className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
        >
          <Download size={14} /> Download credentials CSV
        </button>
      </div>
      <p className="mt-1 text-xs text-amber-800">
        Distribute these credentials securely. Passwords cannot be retrieved after leaving this page.
      </p>
      <div className="mt-3 overflow-x-auto rounded border border-amber-100 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="bg-amber-50 text-amber-900">
            <tr>
              <th className="px-2 py-2">Employee ID</th>
              <th className="px-2 py-2">Name</th>
              <th className="px-2 py-2">User ID</th>
              <th className="px-2 py-2">Username</th>
              <th className="px-2 py-2">Email</th>
              <th className="px-2 py-2">Initial password</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-amber-100">
            {credentials.map((credential) => (
              <tr key={credential.user_id}>
                <td className="px-2 py-2">{credential.employee_id}</td>
                <td className="px-2 py-2">{credential.full_name}</td>
                <td className="px-2 py-2">{credential.user_id}</td>
                <td className="px-2 py-2 font-mono">{credential.username}</td>
                <td className="px-2 py-2">{credential.email}</td>
                <td className="px-2 py-2 font-mono">{credential.password}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function UsersPage({
  user,
  usersList,
  onRefresh,
  onNotify,
  onUsernameSaved,
  onRecoveryEmailSaved,
  onFullNameSaved,
  onUserUpdated,
  onUserCreated,
}) {
  const { t } = useLanguage();
  const [roleFilter, setRoleFilter] = useState('all');
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [deletingUsers, setDeletingUsers] = useState(false);
  const [emailDrafts, setEmailDrafts] = useState({});
  const [usernameDrafts, setUsernameDrafts] = useState({});
  const [savingEmailUserId, setSavingEmailUserId] = useState(null);
  const [savingUsernameUserId, setSavingUsernameUserId] = useState(null);
  const [editingUser, setEditingUser] = useState(null);
  const [editUserForm, setEditUserForm] = useState(null);
  const [savingUserEdit, setSavingUserEdit] = useState(false);
  const [editUserError, setEditUserError] = useState('');
  const [deleteTargetUser, setDeleteTargetUser] = useState(null);
  const [deletingUserId, setDeletingUserId] = useState(null);
  const [deleteUserError, setDeleteUserError] = useState('');
  const [resetCredential, setResetCredential] = useState(null);
  const [universityStaffOpen, setUniversityStaffOpen] = useState(false);
  const [universityStaff, setUniversityStaff] = useState([]);
  const [universityStaffLoading, setUniversityStaffLoading] = useState(false);
  const [universityStaffError, setUniversityStaffError] = useState('');
  const [universityStaffSearch, setUniversityStaffSearch] = useState('');
  const [staffRoleDrafts, setStaffRoleDrafts] = useState({});
  const [assigningStaffId, setAssigningStaffId] = useState(null);
  const [staffCredentials, setStaffCredentials] = useState([]);
  const [nextEmployeeIdPreview, setNextEmployeeIdPreview] = useState('');
  const [employeeIdPreviewError, setEmployeeIdPreviewError] = useState('');
  const [newUser, setNewUser] = useState({
    username: '',
    password: '',
    full_name: '',
    role: 'accountant',
  });

  const isAdmin = user?.role?.trim().toLowerCase() === 'admin';
  const refreshNextEmployeeId = useCallback(async () => {
    if (!isAdmin) return;
    const response = await api.get('/users/next-employee-id', { cache: 'no-store' });
    return response.data.nextEmployeeId;
  }, [isAdmin]);

  useEffect(() => {
    let active = true;
    refreshNextEmployeeId()
      .then((employeeId) => {
        if (active) {
          setNextEmployeeIdPreview(employeeId);
          setEmployeeIdPreviewError('');
        }
      })
      .catch((error) => {
        if (active) {
          setEmployeeIdPreviewError(error.response?.data?.error || 'Could not load the next employee ID.');
        }
      });
    return () => {
      active = false;
    };
  }, [refreshNextEmployeeId]);

  const refreshUniversityStaff = useCallback(async () => {
    if (!isAdmin) return;
    setUniversityStaffLoading(true);
    setUniversityStaffError('');
    try {
      const response = await api.get('/staff', { cache: 'no-store' });
      const records = Array.isArray(response.data) ? response.data : [];
      setUniversityStaff(records);
      setStaffRoleDrafts((drafts) => ({
        ...drafts,
        ...Object.fromEntries(records.map((record) => [
          record.id,
          drafts[record.id] || record.role || 'member',
        ])),
      }));
    } catch (error) {
      setUniversityStaffError(error.response?.data?.error || 'Could not load university staff records.');
    } finally {
      setUniversityStaffLoading(false);
    }
  }, [isAdmin]);

  const toggleUniversityStaff = async () => {
    const opening = !universityStaffOpen;
    setUniversityStaffOpen(opening);
    setStaffCredentials([]);
    if (opening) await refreshUniversityStaff();
  };

  const handleAssignStaffRole = async (staffRecord) => {
    setAssigningStaffId(staffRecord.id);
    try {
      const response = await api.post(`/staff/${staffRecord.id}/account`, {
        role: staffRoleDrafts[staffRecord.id] || 'member',
      });
      if (response.data.credentials) {
        setStaffCredentials((credentials) => [
          ...credentials.filter((credential) => credential.user_id !== response.data.credentials.user_id),
          response.data.credentials,
        ]);
      }
      onNotify('success', response.data.message);
      await Promise.all([refreshUniversityStaff(), onRefresh?.()]);
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Could not assign a role or create the staff account.');
    } finally {
      setAssigningStaffId(null);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    try {
      const response = await api.post('/users', newUser);
      onUserCreated?.(response.data.user || response.data);
      const nextEmployeeId = response.data.next_employee_id || await refreshNextEmployeeId();
      setNextEmployeeIdPreview(nextEmployeeId);
      setEmployeeIdPreviewError('');
      onNotify('success', response.data.message || `User "${newUser.username}" (${newUser.role}) created successfully.`);
      setNewUser({ username: '', password: '', full_name: '', role: 'accountant' });
      await onRefresh?.();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to create user.');
    }
  };

  const handleToggleStatus = async (u) => {
    try {
      const res = await api.patch(`/users/${u.id}/status`, { is_active: !u.is_active });
      onNotify('success', res.data.message);
      await onRefresh?.();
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
    setResetCredential(null);
    const newPassword = generateTemporaryPassword();
    try {
      const res = await api.patch(`/users/${u.id}/reset-password`, { newPassword });
      setResetCredential({
        full_name: u.full_name,
        username: u.username,
        password: res.data.temporaryPassword || newPassword,
      });
      onNotify('success', res.data.message);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Password reset failed.');
    }
  };

  const handleCopyTemporaryPassword = async () => {
    if (!resetCredential?.password) return;
    try {
      await navigator.clipboard.writeText(resetCredential.password);
      onNotify('success', 'Temporary password copied to clipboard.');
    } catch {
      onNotify('error', 'Could not copy the temporary password. Select and copy it manually.');
    }
  };

  const handleSaveEmail = async (event, targetUser) => {
    event.preventDefault();
    const email = (emailDrafts[targetUser.id] ?? targetUser.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@(mkau\.edu\.et|gmail\.com)$/i.test(email)) {
      onNotify('error', 'Enter a valid email address ending in @mkau.edu.et or @gmail.com.');
      return;
    }

    setSavingEmailUserId(targetUser.id);
    try {
      const response = await api.put(`/users/${targetUser.id}/email`, {
        email,
      });
      setEmailDrafts((drafts) => ({ ...drafts, [targetUser.id]: response.data.email }));
      if (Number(targetUser.id) === Number(user.id)) {
        onRecoveryEmailSaved?.(response.data.email);
      }
      onNotify('success', response.data.message);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to update user email.');
    } finally {
      setSavingEmailUserId(null);
    }
  };

  const handleSaveUsername = async (event, targetUser) => {
    event.preventDefault();
    const username = (usernameDrafts[targetUser.id] ?? targetUser.username).trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
      onNotify(
        'error',
        'Username must be 3–32 characters and contain only letters, numbers, dots, underscores, or hyphens.'
      );
      return;
    }

    setSavingUsernameUserId(targetUser.id);
    try {
      const response = await api.patch(`/users/${targetUser.id}/username`, { username });
      setUsernameDrafts((drafts) => ({ ...drafts, [targetUser.id]: response.data.username }));
      if (Number(targetUser.id) === Number(user.id)) {
        onUsernameSaved?.(response.data.username);
      }
      onNotify('success', response.data.message);
      await onRefresh?.();
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to update username.');
    } finally {
      setSavingUsernameUserId(null);
    }
  };

  const openEditUser = (targetUser) => {
    setEditingUser(targetUser);
    setEditUserForm({
      full_name: targetUser.full_name || '',
      username: targetUser.username || '',
      email: targetUser.email || '',
      employee_id: targetUser.employee_id || '',
      role: targetUser.role || 'member',
      status: targetUser.is_active ? 'active' : 'disabled',
    });
    setEditUserError('');
  };

  const handleUpdateUser = async (event) => {
    event.preventDefault();
    if (!editingUser || !editUserForm) return;

    const fullName = editUserForm.full_name.trim();
    const username = editUserForm.username.trim().toLowerCase();
    const email = editUserForm.email.trim().toLowerCase();
    const employeeId = editUserForm.employee_id.trim();
    if (!fullName || fullName.length > 200) {
      setEditUserError('Enter a full name of 200 characters or fewer.');
      return;
    }
    if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
      setEditUserError('Username must be 3–32 characters and contain only letters, numbers, dots, underscores, or hyphens.');
      return;
    }
    if (email && !/^[^\s@]+@(mkau\.edu\.et|gmail\.com)$/i.test(email)) {
      setEditUserError('Enter a valid email address ending in @mkau.edu.et or @gmail.com, or leave it blank.');
      return;
    }
    const hasInvalidEmployeeIdCharacters = Array.from(employeeId).some((character) => {
      const codePoint = character.charCodeAt(0);
      return codePoint <= 31 || codePoint === 127;
    });
    if (employeeId.length > 64 || hasInvalidEmployeeIdCharacters) {
      setEditUserError('Employee ID must be 64 characters or fewer and contain no control characters.');
      return;
    }

    setSavingUserEdit(true);
    setEditUserError('');
    try {
      const response = await api.put(`/users/${editingUser.id}`, {
        full_name: fullName,
        username,
        email,
        employee_id: employeeId,
        role: editUserForm.role,
        status: editUserForm.status,
      });
      const updatedUser = response.data.user;
      onUserUpdated?.(updatedUser);
      setUsernameDrafts((drafts) => ({ ...drafts, [updatedUser.id]: updatedUser.username }));
      setEmailDrafts((drafts) => ({ ...drafts, [updatedUser.id]: updatedUser.email || '' }));
      if (Number(updatedUser.id) === Number(user.id)) {
        onUsernameSaved?.(updatedUser.username);
        onRecoveryEmailSaved?.(updatedUser.email || '');
        onFullNameSaved?.(updatedUser.full_name);
      }
      setEditingUser(null);
      setEditUserForm(null);
      onNotify('success', response.data.message);
      await onRefresh?.();
    } catch (error) {
      setEditUserError(error.response?.data?.error || 'Failed to update user account.');
    } finally {
      setSavingUserEdit(false);
    }
  };

  const openDeleteUser = (targetUser) => {
    setDeleteTargetUser(targetUser);
    setDeleteUserError('');
  };

  const handleDeleteUser = async () => {
    if (!deleteTargetUser) return;
    setDeletingUserId(deleteTargetUser.id);
    setDeleteUserError('');
    try {
      const response = await api.delete(`/users/${deleteTargetUser.id}`);
      setSelectedUserIds((ids) => ids.filter((id) => id !== Number(deleteTargetUser.id)));
      setDeleteTargetUser(null);
      onNotify('success', response.data.message);
      await onRefresh?.();
    } catch (error) {
      setDeleteUserError(error.response?.data?.error || 'Failed to delete user account.');
    } finally {
      setDeletingUserId(null);
    }
  };

  const filteredUsers =
    roleFilter === 'all' ? usersList : usersList.filter((u) => u.role === roleFilter);
  const activeAdminCount = usersList.filter(
    (u) => u.role === 'admin' && Number(u.is_active) === 1
  ).length;
  const getDeleteGuardMessage = (targetUser) => {
    if (Number(targetUser.id) === Number(user.id)) return 'You cannot delete your own account.';
    if (targetUser.username === 'admin') return 'The bootstrap admin account cannot be deleted.';
    if (targetUser.role === 'admin' && Number(targetUser.is_active) === 1 && activeAdminCount <= 1) {
      return 'The last active admin account cannot be deleted.';
    }
    return '';
  };
  const normalizedStaffSearch = universityStaffSearch.trim().toLowerCase();
  const filteredUniversityStaff = normalizedStaffSearch
    ? universityStaff.filter((staffRecord) => [
      staffRecord.employee_id,
      staffRecord.full_name,
      staffRecord.phone_number,
      staffRecord.field_of_study,
      staffRecord.qualification_level,
      staffRecord.staff_type,
      staffRecord.nationality,
    ].some((value) => String(value ?? '').toLowerCase().includes(normalizedStaffSearch)))
    : universityStaff;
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
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="mb-1 text-lg font-bold text-slate-800">University Staff Database</h3>
        <p className="mb-4 text-sm text-slate-600">
          Upload staff records in Excel (.xlsx or .xls) or CSV format. Required headers:
          {' '}employee_id, full_name, gender, phone_number, field_of_study, qualification_level,
          {' '}staff_type, nationality, joining_date, monthly_salary. Staff account credentials are
          generated when you assign a role from the staff list.
        </p>
        <StaffDatabaseUpload
          onNotify={onNotify}
          onUploadComplete={async () => {
            if (universityStaffOpen) await refreshUniversityStaff();
            await onRefresh?.();
          }}
        />
        <div className="mt-4 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={toggleUniversityStaff}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            aria-expanded={universityStaffOpen}
          >
            <ChevronDown
              size={16}
              className={`transition-transform ${universityStaffOpen ? 'rotate-180' : ''}`}
            />
            {universityStaffOpen ? 'Hide University Staff' : 'View University Staff'}
          </button>
        </div>
        {universityStaffOpen && (
          <div className="mt-4 space-y-3">
            {universityStaffError && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                {universityStaffError}
              </p>
            )}
            {staffCredentials.length > 0 && (
              <StaffCredentials credentials={staffCredentials} />
            )}
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={universityStaffSearch}
                onChange={(event) => setUniversityStaffSearch(event.target.value)}
                placeholder="Search staff by ID, name, phone, field of study, or type..."
                aria-label="Search university staff"
                className="w-full max-w-xl rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
              {universityStaffSearch && (
                <button
                  type="button"
                  onClick={() => setUniversityStaffSearch('')}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
                >
                  Clear search
                </button>
              )}
            </div>
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[1500px] text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase">
                  <tr>
                    <th className="px-3 py-3">Employee ID</th>
                    <th className="px-3 py-3">Full Name</th>
                    <th className="px-3 py-3">Gender</th>
                    <th className="px-3 py-3">Phone Number</th>
                    <th className="px-3 py-3">Field of Study</th>
                    <th className="px-3 py-3">Qualification</th>
                    <th className="px-3 py-3">Staff Type</th>
                    <th className="px-3 py-3">Nationality</th>
                    <th className="px-3 py-3">Joining Date</th>
                    <th className="px-3 py-3">Monthly Salary</th>
                    <th className="px-3 py-3">Staff Status</th>
                    <th className="px-3 py-3">Account</th>
                    <th className="px-3 py-3">Assign Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {universityStaffLoading ? (
                    <tr><td className="px-3 py-4 text-slate-500" colSpan={13}>Loading staff records…</td></tr>
                  ) : universityStaff.length === 0 ? (
                    <tr><td className="px-3 py-4 text-slate-500" colSpan={13}>No university staff records found.</td></tr>
                  ) : filteredUniversityStaff.length === 0 ? (
                    <tr><td className="px-3 py-4 text-slate-500" colSpan={13}>No university staff match your search.</td></tr>
                  ) : filteredUniversityStaff.map((staffRecord) => (
                    <tr key={staffRecord.id}>
                      <td className="px-3 py-3">{staffRecord.employee_id}</td>
                      <td className="px-3 py-3 font-medium">{staffRecord.full_name}</td>
                      <td className="px-3 py-3">{staffRecord.gender}</td>
                      <td className="px-3 py-3">{staffRecord.phone_number}</td>
                      <td className="px-3 py-3">{staffRecord.field_of_study}</td>
                      <td className="px-3 py-3">{staffRecord.qualification_level}</td>
                      <td className="px-3 py-3">{staffRecord.staff_type}</td>
                      <td className="px-3 py-3">{staffRecord.nationality}</td>
                      <td className="px-3 py-3">{staffRecord.joining_date}</td>
                      <td className="px-3 py-3 whitespace-nowrap">{Number(staffRecord.monthly_salary).toLocaleString()} ETB</td>
                      <td className="px-3 py-3">{staffRecord.status}</td>
                      <td className="px-3 py-3">
                        {staffRecord.account_user_id
                          ? `${staffRecord.username} (${staffRecord.role})`
                          : 'Not assigned'}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <select
                            value={staffRoleDrafts[staffRecord.id] || 'member'}
                            onChange={(event) => setStaffRoleDrafts((drafts) => ({
                              ...drafts,
                              [staffRecord.id]: event.target.value,
                            }))}
                            className="rounded border border-slate-300 bg-white px-2 py-1.5"
                            aria-label={`Assign role to ${staffRecord.full_name}`}
                          >
                            {ROLES.map((role) => (
                              <option key={role.value} value={role.value}>{role.label}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => handleAssignStaffRole(staffRecord)}
                            disabled={assigningStaffId === staffRecord.id}
                            className="rounded bg-blue-900 px-3 py-1.5 font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                          >
                            {assigningStaffId === staffRecord.id
                              ? 'Saving…'
                              : staffRecord.account_user_id ? 'Update Role' : 'Create Account'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
          <ShieldCheck size={20} className="text-blue-900" /> {t('Create User Account & Assign Role')}
        </h3>
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
            <p className="text-sm font-semibold text-blue-900">
              Next Employee ID:{' '}
              <span className="font-mono">{nextEmployeeIdPreview || 'Loading…'}</span>
            </p>
            {employeeIdPreviewError && (
              <p role="alert" className="mt-1 text-xs text-red-700">{employeeIdPreviewError}</p>
            )}
          </div>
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
              <PasswordInput
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                required
                minLength={6}
                className="w-full px-3 py-2 pr-11 border border-slate-300 rounded-lg text-sm"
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

        {resetCredential && (
          <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4">
            <p className="text-sm font-bold text-amber-900">
              Temporary password for {resetCredential.full_name} ({resetCredential.username})
            </p>
            <p className="mt-1 text-xs text-amber-800">
              This password is shown only now. Share it securely with the user.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="text"
                readOnly
                aria-label="Temporary password"
                value={resetCredential.password}
                onFocus={(event) => event.target.select()}
                className="min-w-64 flex-1 rounded border border-amber-300 bg-white px-3 py-2 font-mono text-sm text-slate-800"
              />
              <button
                type="button"
                onClick={handleCopyTemporaryPassword}
                className="inline-flex items-center gap-2 rounded-lg border border-amber-400 bg-white px-3 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100"
              >
                <Copy size={15} /> Copy password
              </button>
            </div>
          </div>
        )}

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
                <th className="px-3 py-3">Database ID</th>
                <th className="px-3 py-3">EMPLOYEE ID</th>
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
                  <td className="px-3 py-3 font-mono">{u.employee_id || '—'}</td>
                  <td className="px-3 py-3 font-medium">{u.full_name}</td>
                  <td className="px-3 py-3">
                    <form
                      onSubmit={(event) => handleSaveUsername(event, u)}
                      className="flex min-w-56 items-center gap-2"
                    >
                      <input
                        type="text"
                        required
                        minLength={3}
                        maxLength={32}
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        aria-label={`Username for ${u.full_name}`}
                        value={usernameDrafts[u.id] ?? u.username}
                        onChange={(event) =>
                          setUsernameDrafts((drafts) => ({ ...drafts, [u.id]: event.target.value }))
                        }
                        className="w-full min-w-0 rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={savingUsernameUserId === u.id}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <Save size={13} /> Save
                      </button>
                    </form>
                  </td>
                  <td className="px-3 py-3">
                    <form onSubmit={(event) => handleSaveEmail(event, u)} className="flex min-w-64 items-center gap-2">
                      <input
                        type="text"
                        inputMode="email"
                        required
                        maxLength={254}
                        autoComplete="email"
                        autoCapitalize="none"
                        spellCheck={false}
                        aria-label={`Email for ${u.username}`}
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
                      type="button"
                      onClick={() => openEditUser(u)}
                      aria-label={`Edit user ${u.username}`}
                      title="Edit user"
                      className="inline-flex items-center justify-center rounded border border-slate-300 bg-white p-1.5 text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => openDeleteUser(u)}
                      disabled={Boolean(getDeleteGuardMessage(u)) || deletingUserId === u.id}
                      aria-label={`Delete user ${u.username}`}
                      title={getDeleteGuardMessage(u) || 'Delete user'}
                      className="inline-flex items-center justify-center rounded border border-red-200 bg-white p-1.5 text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 size={14} />
                    </button>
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
      {editingUser && editUserForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-user-title"
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white p-6 shadow-2xl"
          >
            <h2 id="edit-user-title" className="text-lg font-bold text-slate-900">Edit user account</h2>
            <p className="mt-1 text-sm text-slate-600">
              Update account details for {editingUser.username}.
            </p>
            <form onSubmit={handleUpdateUser} className="mt-5 space-y-4">
              <label className="block text-sm font-medium text-slate-700">
                Full name
                <input
                  type="text"
                  required
                  maxLength={200}
                  autoComplete="name"
                  value={editUserForm.full_name}
                  onChange={(event) => setEditUserForm((form) => ({ ...form, full_name: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Username
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={32}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={editUserForm.username}
                  onChange={(event) => setEditUserForm((form) => ({ ...form, username: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Email
                <input
                  type="text"
                  inputMode="email"
                  maxLength={254}
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={editUserForm.email}
                  onChange={(event) => setEditUserForm((form) => ({ ...form, email: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                EMPLOYEE ID
                <input
                  type="text"
                  maxLength={64}
                  autoCapitalize="characters"
                  value={editUserForm.employee_id}
                  onChange={(event) => setEditUserForm((form) => ({ ...form, employee_id: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
                />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-700">
                  Role
                  <select
                    value={editUserForm.role}
                    disabled={Number(editingUser.id) === Number(user.id)}
                    onChange={(event) => setEditUserForm((form) => ({ ...form, role: event.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100"
                  >
                    {ROLES.map((roleOption) => (
                      <option key={roleOption.value} value={roleOption.value}>{roleOption.label}</option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Status
                  <select
                    value={editUserForm.status}
                    disabled={Number(editingUser.id) === Number(user.id)}
                    onChange={(event) => setEditUserForm((form) => ({ ...form, status: event.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100"
                  >
                    <option value="active">Active</option>
                    <option value="disabled">Disabled</option>
                  </select>
                </label>
              </div>
              {Number(editingUser.id) === Number(user.id) && (
                <p className="text-xs text-slate-500">
                  Your own admin role and account status cannot be changed here.
                </p>
              )}
              {editUserError && (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {editUserError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingUserEdit}
                  onClick={() => {
                    setEditingUser(null);
                    setEditUserForm(null);
                    setEditUserError('');
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingUserEdit}
                  className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {savingUserEdit ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {deleteTargetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-user-title"
            className="w-full max-w-md rounded-xl bg-white p-6 shadow-2xl"
          >
            <h2 id="delete-user-title" className="text-lg font-bold text-slate-900">Delete user account?</h2>
            <p className="mt-2 text-sm text-slate-600">
              Permanently delete {deleteTargetUser.full_name} ({deleteTargetUser.username})? Audit history is retained.
              Accounts linked to SACCO member history cannot be hard-deleted; disable those accounts instead.
            </p>
            {deleteUserError && (
              <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {deleteUserError}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingUserId === deleteTargetUser.id}
                onClick={() => {
                  setDeleteTargetUser(null);
                  setDeleteUserError('');
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingUserId === deleteTargetUser.id}
                onClick={handleDeleteUser}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Trash2 size={15} /> {deletingUserId === deleteTargetUser.id ? 'Deleting…' : 'Delete user'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}