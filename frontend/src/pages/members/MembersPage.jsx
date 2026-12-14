import { useRef, useState } from 'react';
import { UserPlus, CheckCircle, XCircle, AlertTriangle, LogOut, Edit3, Trash2, X, Eye } from 'lucide-react';
import api from '../../api/client';
import PasswordInput from '../../components/PasswordInput';
import DataResetPanel from '../settings/DataResetPanel';
import { CHAIRPERSON_DATA_RESET_TARGETS } from '../settings/dataResetTargets';
import { useLanguage } from '../../i18n/useLanguage';

const initialForm = {
  full_name: '',
  gender: '',
  interest_preference: '',
  employee_id: '',
  job_title: '',
  department: '',
  zone: '',
  woreda: '',
  kebele: '',
  house_no: '',
  phone: '',
  username: '',
  password: '',
  requested_share_count: '1',
  monthly_saving_mode: 'amount',
  monthly_regular_saving: '',
  monthly_salary: '',
  monthly_saving_percentage: '',
  beneficiary_name: '',
  beneficiary_relation: '',
  start_date: new Date().toISOString().slice(0, 10),
  auto_approve: true,
};

export default function MembersPage({ user, membersList, settings = [], onRefresh, onNotify }) {
  const { t } = useLanguage();
  const [form, setForm] = useState(initialForm);
  const [submitting, setSubmitting] = useState(false);
  const [selectedMemberIds, setSelectedMemberIds] = useState([]);
  const [salaryOverrides, setSalaryOverrides] = useState({});
  const [salaryUpdate, setSalaryUpdate] = useState(null);
  const [deletingMembers, setDeletingMembers] = useState(false);
  const [verifyingMember, setVerifyingMember] = useState(null);
  const [expandedPhoto, setExpandedPhoto] = useState(null);
  const [loadingVerificationId, setLoadingVerificationId] = useState(null);
  const [warningModal, setWarningModal] = useState(null);
  const [warningReason, setWarningReason] = useState('missed_saving');
  const [warningNotes, setWarningNotes] = useState('');
  const [warningError, setWarningError] = useState('');
  const [savingWarning, setSavingWarning] = useState(false);
  const [settlementModal, setSettlementModal] = useState(null);
  const [settlementPreview, setSettlementPreview] = useState(null);
  const [settlementError, setSettlementError] = useState('');
  const [loadingSettlementPreview, setLoadingSettlementPreview] = useState(false);
  const [settlingExit, setSettlingExit] = useState(false);
  const [initialShareMember, setInitialShareMember] = useState(null);
  const [initialShareReference, setInitialShareReference] = useState('');
  const [initialShareRemarks, setInitialShareRemarks] = useState('');
  const [initialShareConfirmed, setInitialShareConfirmed] = useState(false);
  const [initialShareError, setInitialShareError] = useState('');
  const [recordingInitialShares, setRecordingInitialShares] = useState(false);
  const settlementPreviewRequestRef = useRef(0);
  const minSalaryValue = settings.find((s) => s.setting_key === 'min_monthly_salary')?.setting_value;
  const minSalary = minSalaryValue == null || String(minSalaryValue).trim() === ''
    ? Number.NaN
    : Number(minSalaryValue);
  const minimumMonthlySavingValue = settings.find(
    (setting) => setting.setting_key === 'min_monthly_saving'
  )?.setting_value;
  const minimumMonthlySaving = minimumMonthlySavingValue == null || String(minimumMonthlySavingValue).trim() === ''
    ? Number.NaN
    : Number(minimumMonthlySavingValue);
  const regFee = settings.find((s) => s.setting_key === 'registration_fee')?.setting_value ?? '';
  const shareUnitPriceValue = settings.find(
    (setting) => setting.setting_key === 'share_unit_price'
  )?.setting_value;
  const shareUnitPrice = shareUnitPriceValue == null || String(shareUnitPriceValue).trim() === ''
    ? Number.NaN
    : Number(shareUnitPriceValue);
  const requestedShareCount = Number(form.requested_share_count || 0);
  const requestedShareAmount = requestedShareCount * shareUnitPrice;
  const initialShareCount = Number(initialShareMember?.requested_share_count || 0);
  const initialShareAmount = Number((initialShareCount * shareUnitPrice).toFixed(2));
  const monthlySavingEstimate = form.monthly_saving_mode === 'percentage'
    ? Number((Number(form.monthly_salary) * Number(form.monthly_saving_percentage) / 100).toFixed(2))
    : Number(form.monthly_regular_saving);
  const registrationFeeAmount = Number(regFee);
  const registrationFeeDisplay = Number.isFinite(registrationFeeAmount)
    ? registrationFeeAmount.toLocaleString()
    : '';

  // Edit Member States
  const [editingMember, setEditingMember] = useState(null);
  const [memberFilter, setMemberFilter] = useState('all');
  const [editForm, setEditForm] = useState({
    full_name: '',
    gender: 'Male',
    interest_preference: 'conventional',
    ledger_no: '',
    employee_id: '',
    phone: '',
    email: '',
    department: '',
    staff_category: 'academic',
    employment_type: 'permanent',
    monthly_salary: '',
    monthly_regular_saving: '',
    bank_account: '',
    beneficiary_name: '',
    beneficiary_relation: '',
    start_date: '',
  });

  const canRegister = user.role === 'chairperson';
  const canApprove = user.role === 'chairperson';
  const canWarn = ['chairperson', 'accountant'].includes(user.role);
  const canSettle = user.role === 'chairperson';
  const canRecordInitialShares = ['finance', 'accountant', 'chairperson'].includes(user.role);
  const canEdit = ['chairperson', 'accountant', 'finance'].includes(user.role);
  const canEditSalary = user.role === 'chairperson';
  const canDelete = ['chairperson', 'admin'].includes(user.role);
  const pendingApplications = membersList.filter((member) => member.status === 'pending');
  const activeMembers = membersList;
  const memberCounts = {
    male: activeMembers.filter((member) => member.gender === 'Male').length,
    female: activeMembers.filter((member) => member.gender === 'Female').length,
    regular: activeMembers.filter(
      (member) => member.monthly_saving_type === 'regular_saving' && Number(member.monthly_regular_saving) > 0
    ).length,
    nonRegular: activeMembers.filter((member) => member.monthly_saving_type === 'non_regular_saving').length,
    conventional: activeMembers.filter((member) => member.interest_preference === 'conventional').length,
    interestFree: activeMembers.filter((member) => member.interest_preference === 'interest_free').length,
  };
  const filters = [
    { key: 'all', label: 'All Members', count: membersList.length },
    { key: 'male', label: 'Male', count: memberCounts.male },
    { key: 'female', label: 'Female', count: memberCounts.female },
    { key: 'regular', label: 'Regular Savers', count: memberCounts.regular },
    { key: 'nonRegular', label: 'Non-Regular Savers', count: memberCounts.nonRegular },
    { key: 'conventional', label: 'Conventional (With Interest)', count: memberCounts.conventional },
    { key: 'interestFree', label: 'Interest-Free', count: memberCounts.interestFree },
  ];
  const filteredMembers = membersList.filter((member) => {
    if (memberFilter === 'male' || memberFilter === 'female') {
      return member.gender === (memberFilter === 'male' ? 'Male' : 'Female');
    }
    if (memberFilter === 'regular') {
      return member.monthly_saving_type === 'regular_saving' && Number(member.monthly_regular_saving) > 0;
    }
    if (memberFilter === 'nonRegular') return member.monthly_saving_type === 'non_regular_saving';
    if (memberFilter === 'conventional') return member.interest_preference === 'conventional';
    if (memberFilter === 'interestFree') return member.interest_preference === 'interest_free';
    return true;
  });
  const allMembersSelected =
    membersList.length > 0 &&
    membersList.every((member) => selectedMemberIds.includes(Number(member.id)));

  const validateSalary = (value) => {
    if (!Number.isFinite(minSalary) || minSalary < 0) {
      onNotify('error', 'The minimum monthly salary setting is invalid. Contact the system administrator.');
      return false;
    }
    if (
      value == null ||
      String(value).trim() === '' ||
      !Number.isFinite(Number(value)) ||
      Number(value) < minSalary
    ) {
      onNotify('error', `Monthly salary must be at least ${minSalary} ETB.`);
      return false;
    }
    return true;
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    const registrationFee = registrationFeeAmount;
    if (!Number.isFinite(registrationFee) || registrationFee < 0) {
      onNotify('error', 'The registration fee setting is invalid. Contact the system administrator.');
      return;
    }
    if (!Number.isFinite(shareUnitPrice) || shareUnitPrice <= 0) {
      onNotify('error', 'The share unit price setting is invalid. Contact the system administrator.');
      return;
    }
    if (
      !Number.isSafeInteger(requestedShareCount) ||
      requestedShareCount <= 0 ||
      requestedShareCount > 1000000
    ) {
      onNotify('error', 'Enter a valid positive number of shares.');
      return;
    }
    if (!validateSalary(form.monthly_salary)) return;
    const monthlySalary = Number(form.monthly_salary);
    let monthlyRegularSaving;
    let monthlySavingPercentage = null;
    if (form.monthly_saving_mode === 'percentage') {
      monthlySavingPercentage = Number(form.monthly_saving_percentage);
      if (
        !Number.isFinite(monthlySavingPercentage) ||
        monthlySavingPercentage <= 0 ||
        monthlySavingPercentage > 100
      ) {
        onNotify('error', 'Monthly saving percentage must be greater than 0 and no more than 100.');
        return;
      }
      monthlyRegularSaving = Number((monthlySalary * monthlySavingPercentage / 100).toFixed(2));
    } else if (form.monthly_saving_mode === 'amount') {
      monthlyRegularSaving = Number(form.monthly_regular_saving);
    } else {
      onNotify('error', 'Choose a monthly saving amount or salary percentage.');
      return;
    }
    if (
      !Number.isFinite(monthlyRegularSaving) ||
      monthlyRegularSaving <= 0 ||
      monthlyRegularSaving > 1000000000
    ) {
      onNotify('error', 'Monthly saving commitment must be greater than 0 ETB.');
      return;
    }

    const registrationPayload = {
      ...form,
      interest_preference: form.interest_preference,
      employee_id: form.employee_id.trim(),
      phone: form.phone.trim(),
      monthly_salary: monthlySalary,
      monthly_regular_saving: monthlyRegularSaving,
      monthly_saving_percentage: monthlySavingPercentage,
      requested_share_count: requestedShareCount,
      requested_share_amount: requestedShareAmount,
      registration_fee: registrationFee,
    };
    setSubmitting(true);
    try {
      const eligibility = await api.post('/members/eligibility', {
        employee_id: registrationPayload.employee_id,
        full_name: registrationPayload.full_name,
        gender: registrationPayload.gender,
        phone_number: registrationPayload.phone,
        username: registrationPayload.username,
        monthly_salary: registrationPayload.monthly_salary,
        job_title: registrationPayload.job_title,
        department: registrationPayload.department,
      });
      if (!eligibility.data?.eligible) {
        onNotify(
          'error',
          eligibility.data?.error || 'The membership details do not match the official staff record.'
        );
        return;
      }
      const res = await api.post('/members', registrationPayload);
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
    let rejectionReason;
    if (status === 'rejected') {
      rejectionReason = window.prompt('Why is this membership application being rejected?');
      if (rejectionReason === null) return;
    }
    try {
      await api.patch(`/members/${id}/approve`, {
        status,
        ...(status === 'rejected' ? { rejection_reason: rejectionReason.trim() } : {}),
      });
      onNotify('success', `Member status updated to ${status}.`);
      if (verifyingMember?.id === id) {
        setVerifyingMember(null);
        setExpandedPhoto(null);
      }
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to update status.');
    }
  };

  const openInitialShareModal = (member) => {
    setInitialShareMember(member);
    setInitialShareReference('');
    setInitialShareRemarks('');
    setInitialShareConfirmed(false);
    setInitialShareError('');
  };

  const handleInitialShareSubmit = async (event) => {
    event.preventDefault();
    if (!initialShareMember) return;
    if (!Number.isSafeInteger(initialShareCount) || initialShareCount <= 0) {
      setInitialShareError('The application share count is invalid.');
      return;
    }
    if (!Number.isFinite(shareUnitPrice) || shareUnitPrice <= 0 || !Number.isFinite(initialShareAmount)) {
      setInitialShareError('The share unit price setting is invalid. Contact the system administrator.');
      return;
    }
    if (!initialShareReference.trim()) {
      setInitialShareError('Enter the bank/CBE reference for the reconciled payment.');
      return;
    }
    if (!initialShareConfirmed) {
      setInitialShareError('Confirm that the payment was reconciled against the bank record.');
      return;
    }

    setRecordingInitialShares(true);
    setInitialShareError('');
    try {
      const { data } = await api.post(
        `/savings/members/${initialShareMember.id}/initial-shares`,
        {
          share_qty: initialShareCount,
          confirmed_amount: initialShareAmount,
          reference_no: initialShareReference.trim(),
          remarks: initialShareRemarks.trim(),
          confirmed: true,
        }
      );
      onNotify('success', data.message || 'Initial share purchase recorded.');
      setInitialShareMember(null);
      onRefresh();
    } catch (error) {
      setInitialShareError(
        error.response?.data?.error || 'Failed to record the initial share purchase.'
      );
    } finally {
      setRecordingInitialShares(false);
    }
  };

  const handleVerifyMember = async (member) => {
    setExpandedPhoto(null);
    setLoadingVerificationId(member.id);
    try {
      const response = await api.get(`/members/${member.id}`);
      setVerifyingMember(response.data);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to load membership details.');
    } finally {
      setLoadingVerificationId(null);
    }
  };

  const openWarningModal = (member) => {
    const currentCount = Math.max(0, Number(member.warning_count) || 0);
    if (currentCount >= 3) {
      onNotify('error', 'The member has already reached the third warning. Review Exit / Settle to close the account.');
      return;
    }
    setWarningModal({ member, currentCount });
    setWarningReason('missed_saving');
    setWarningNotes('');
    setWarningError('');
  };

  const openSettlementReview = async (member, thirdStrikeReached = false) => {
    const requestId = ++settlementPreviewRequestRef.current;
    setSettlementModal({
      memberId: member.id,
      fullName: member.full_name,
      memberCode: member.member_code,
      thirdStrikeReached,
    });
    setSettlementPreview(null);
    setSettlementError('');
    setLoadingSettlementPreview(true);
    try {
      const response = await api.get(`/members/${member.id}/exit-preview`);
      if (requestId === settlementPreviewRequestRef.current) {
        setSettlementPreview(response.data);
      }
    } catch (err) {
      if (requestId === settlementPreviewRequestRef.current) {
        setSettlementError(err.response?.data?.error || 'Failed to load exit settlement details.');
      }
    } finally {
      if (requestId === settlementPreviewRequestRef.current) {
        setLoadingSettlementPreview(false);
      }
    }
  };

  const closeSettlementReview = () => {
    settlementPreviewRequestRef.current += 1;
    setSettlementModal(null);
    setSettlementPreview(null);
    setSettlementError('');
    setLoadingSettlementPreview(false);
  };

  const handleWarnSubmit = async (event) => {
    event.preventDefault();
    if (!warningModal) return;
    const cleanNotes = warningNotes.trim();
    if (warningReason === 'other' && !cleanNotes) {
      setWarningError('Add a note when the warning reason is Other.');
      return;
    }
    setSavingWarning(true);
    setWarningError('');
    try {
      const response = await api.post(`/members/${warningModal.member.id}/warn`, {
        reason: warningReason,
        notes: cleanNotes,
      });
      const warnedMember = warningModal.member;
      setWarningModal(null);
      setWarningNotes('');
      onNotify('success', response.data.message);
      onRefresh();
      if (response.data.warning_number === 3 && user.role === 'chairperson') {
        openSettlementReview(warnedMember, true);
      }
    } catch (err) {
      setWarningError(err.response?.data?.error || 'Failed to issue warning.');
    } finally {
      setSavingWarning(false);
    }
  };

  const handleSettleExit = async () => {
    if (!settlementModal || !settlementPreview?.can_settle) return;
    setSettlingExit(true);
    setSettlementError('');
    try {
      const response = await api.post(`/members/${settlementModal.memberId}/settle-exit`);
      onNotify('success', response.data.message);
      closeSettlementReview();
      onRefresh();
    } catch (err) {
      setSettlementError(err.response?.data?.error || 'Exit settlement failed.');
    } finally {
      setSettlingExit(false);
    }
  };

  const openEditModal = (m) => {
    setEditingMember(m);
    setEditForm({
      full_name: m.full_name || '',
      gender: m.gender || 'Male',
      interest_preference: m.interest_preference || 'conventional',
      ledger_no: m.ledger_no || '',
      employee_id: m.employee_id || '',
      phone: m.phone || '',
      email: m.email || '',
      department: m.department || '',
      staff_category: m.staff_category || 'academic',
      employment_type: m.employment_type || 'permanent',
      monthly_salary: m.monthly_salary || '',
      monthly_regular_saving: m.monthly_regular_saving ?? '',
      bank_account: m.bank_account || '',
      beneficiary_name: m.beneficiary_name || '',
      beneficiary_relation: m.beneficiary_relation || '',
      start_date: String(m.joined_at || '').slice(0, 10),
    });
  };

  const handleSalaryUpdate = async (event) => {
    event.preventDefault();
    if (!salaryUpdate) return;
    const nextSalary = Number(salaryUpdate.newSalary);
    if (!Number.isFinite(nextSalary) || nextSalary < minSalary) {
      onNotify('error', `Monthly salary must be at least ${minSalary} ETB.`);
      return;
    }
    if (!salaryUpdate.reason.trim()) {
      onNotify('error', 'A reason/note is required for the salary update.');
      return;
    }
    setSubmitting(true);
    try {
      const response = await api.patch(`/members/${salaryUpdate.memberId}/monthly-salary`, {
        monthly_salary: nextSalary,
        reason: salaryUpdate.reason.trim(),
      });
      setSalaryOverrides((current) => ({ ...current, [salaryUpdate.memberId]: nextSalary }));
      setSalaryUpdate(null);
      onNotify('success', response.data.message);
      onRefresh();
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Could not update monthly salary.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateMember = async (e) => {
    e.preventDefault();
    if (!validateSalary(editForm.monthly_salary)) return;
    const updatedSavingAmount = Number(editForm.monthly_regular_saving);
    if (
      editForm.monthly_regular_saving !== '' &&
      (!Number.isFinite(minimumMonthlySaving) ||
        !Number.isFinite(updatedSavingAmount) ||
        updatedSavingAmount < 0 ||
        (updatedSavingAmount > 0 &&
          updatedSavingAmount < minimumMonthlySaving &&
          updatedSavingAmount !== Number(editingMember.monthly_regular_saving)))
    ) {
      onNotify(
        'error',
        Number.isFinite(minimumMonthlySaving)
          ? `Monthly saving plan must be 0 or at least ${minimumMonthlySaving} ETB.`
          : 'The minimum monthly saving setting is missing. Contact the system administrator.'
      );
      return;
    }
    try {
      await api.put(`/members/${editingMember.id}`, editForm);
      onNotify('success', `Member ${editingMember.member_code} updated successfully.`);
      setEditingMember(null);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to update member.');
    }
  };

  const handleDeleteSelectedMembers = async () => {
    const ids = selectedMemberIds;
    if (ids.length === 0) return;
    if (!window.confirm(`Permanently delete ${ids.length} selected member(s) and their linked financial records?`)) {
      return;
    }

    setDeletingMembers(true);
    try {
      const res = await api.post('/members/bulk-delete', { ids });
      onNotify('success', res.data.message);
      setSelectedMemberIds([]);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to delete selected members.');
    } finally {
      setDeletingMembers(false);
    }
  };

  return (
    <div className="space-y-6">
      {user?.role === 'chairperson' && (
        <DataResetPanel allowedTargets={CHAIRPERSON_DATA_RESET_TARGETS} onRefresh={onRefresh} />
      )}
      {warningModal && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleWarnSubmit}
            role="dialog"
            aria-modal="true"
            aria-labelledby="member-warning-title"
            className="w-full max-w-lg space-y-5 rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h2 id="member-warning-title" className="text-lg font-bold text-slate-900">Issue Member Warning</h2>
                <p className="mt-1 text-sm text-slate-600">
                  {warningModal.member.full_name} · {warningModal.member.member_code}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close warning dialog"
                disabled={savingWarning}
                onClick={() => setWarningModal(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
              >
                <X size={20} />
              </button>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
              <p className="font-semibold text-amber-950">
                Current warnings: {warningModal.currentCount}/3
              </p>
              <p className="mt-1 text-sm text-amber-900">
                This will record warning #{warningModal.currentCount + 1} of 3.
              </p>
              {warningModal.currentCount === 2 && (
                <p role="alert" className="mt-2 text-sm font-semibold text-red-800">
                  A third warning dismisses the member. The Chairperson will then review Exit / Settle.
                </p>
              )}
            </div>
            <label className="block text-sm font-semibold text-slate-700">
              Warning reason
              <select
                required
                value={warningReason}
                onChange={(event) => {
                  setWarningReason(event.target.value);
                  setWarningError('');
                }}
                className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="missed_saving">Missed savings</option>
                <option value="missed_loan_repayment">Missed loan repayment</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className="block text-sm font-semibold text-slate-700">
              Notes {warningReason === 'other' ? '*' : '(optional)'}
              <textarea
                value={warningNotes}
                onChange={(event) => {
                  setWarningNotes(event.target.value);
                  setWarningError('');
                }}
                maxLength={1000}
                required={warningReason === 'other'}
                rows={4}
                placeholder="Add context for the member warning"
                className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
              <span className="mt-1 block text-xs font-normal text-slate-500">Saved with the warning timestamp and included in the member’s warning history.</span>
            </label>
            {warningError && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                {warningError}
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={savingWarning}
                onClick={() => setWarningModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingWarning}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingWarning ? 'Saving warning…' : `Issue Warning ${warningModal.currentCount + 1}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {settlementModal && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="member-settlement-title"
            className="my-auto max-h-[92vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h2 id="member-settlement-title" className="text-lg font-bold text-slate-900">Review Exit / Settle</h2>
                <p className="mt-1 text-sm text-slate-600">
                  {settlementModal.fullName} · {settlementModal.memberCode}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close settlement review"
                disabled={settlingExit}
                onClick={closeSettlementReview}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
              >
                <X size={20} />
              </button>
            </div>
            {settlementModal.thirdStrikeReached && (
              <div role="status" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                Third warning recorded. The member is dismissed. Review the balances and warning history below; no settlement occurs until you confirm.
              </div>
            )}
            {loadingSettlementPreview && (
              <p role="status" className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">Loading current balances, loan debt, and warning history…</p>
            )}
            {settlementError && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{settlementError}</p>
            )}
            {settlementPreview && (
              <>
                <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-bold text-slate-900">Settlement summary</h3>
                    <span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-semibold capitalize text-slate-700">
                      {settlementPreview.member.status} · Warnings {settlementPreview.member.warning_count}/3
                    </span>
                  </div>
                  <dl className="grid gap-x-5 gap-y-3 text-sm sm:grid-cols-2">
                    {[
                      ['Regular savings', settlementPreview.regular_savings, 'ETB'],
                      ['Non-regular savings', settlementPreview.non_regular_savings, 'ETB'],
                      [`Shares (${Number(settlementPreview.share_count || 0).toLocaleString()})`, settlementPreview.share_balance, 'ETB'],
                      ['Gross capital', settlementPreview.gross_capital, 'ETB'],
                      ['Outstanding loan debt', settlementPreview.active_loan_balance, 'ETB'],
                      ['Registration fee retained', settlementPreview.registration_fee_retained, 'ETB'],
                      ['Estimated net payout', settlementPreview.net_payout, 'ETB'],
                    ].map(([label, amount, unit]) => (
                      <div key={label} className="flex justify-between gap-3 border-b border-slate-200 pb-2">
                        <dt className="text-slate-600">{label}</dt>
                        <dd className={`font-semibold ${label === 'Estimated net payout' ? 'text-blue-950' : 'text-slate-900'}`}>
                          {Number(amount || 0).toLocaleString()} {unit}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
                <section className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-bold text-slate-900">Warning history</h3>
                    <span className="text-xs font-semibold text-slate-500">{settlementPreview.warning_history.length} recorded</span>
                  </div>
                  {settlementPreview.warning_history.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-300 p-3 text-sm text-slate-500">No warnings are recorded for this member.</p>
                  ) : (
                    <ol className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-3">
                      {settlementPreview.warning_history.map((warning) => (
                        <li key={`${warning.warning_number}-${warning.issued_at}`} className="border-b border-slate-100 pb-2 last:border-0 last:pb-0">
                          <p className="text-sm font-semibold text-slate-800">
                            Warning {warning.warning_number}/3 · {warning.reason.replaceAll('_', ' ')}
                          </p>
                          <p className="text-xs text-slate-500">
                            {warning.issued_at || 'Timestamp unavailable'} · Issued by {warning.issued_by_name || 'former staff account'}
                          </p>
                          {warning.notes && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{warning.notes}</p>}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
                {!settlementPreview.can_settle && (
                  <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                    Settlement is blocked because outstanding loan debt exceeds the member’s savings and share capital. No balances will be changed.
                  </p>
                )}
              </>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={settlingExit}
                onClick={closeSettlementReview}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSettleExit}
                disabled={loadingSettlementPreview || settlingExit || !settlementPreview?.can_settle}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <LogOut size={15} />
                {settlingExit ? 'Settling…' : 'Confirm Exit & Settle'}
              </button>
            </div>
          </section>
        </div>
      )}

      {salaryUpdate && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/40 p-4" role="dialog" aria-modal="true" aria-labelledby="salary-update-title">
          <form onSubmit={handleSalaryUpdate} className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 id="salary-update-title" className="text-lg font-bold text-slate-900">Update Monthly Salary</h2>
                <p className="mt-1 text-sm text-slate-600">{salaryUpdate.fullName} · {salaryUpdate.memberCode}</p>
              </div>
              <button type="button" onClick={() => setSalaryUpdate(null)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">X</button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-600">Previous Salary
                <input disabled value={`${Number(salaryUpdate.previousSalary).toLocaleString()} ETB`} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm" />
              </label>
              <label className="text-xs font-semibold text-slate-600">New Salary
                <input type="number" min={Number.isFinite(minSalary) ? minSalary : 0} step="0.01" required value={salaryUpdate.newSalary} onChange={(event) => setSalaryUpdate((current) => ({ ...current, newSalary: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </label>
            </div>
            <label className="mt-4 block text-xs font-semibold text-slate-600">Reason / note *
              <textarea required maxLength={500} rows={4} value={salaryUpdate.reason} onChange={(event) => setSalaryUpdate((current) => ({ ...current, reason: event.target.value }))} placeholder="Explain the approved salary change" className="mt-1 w-full resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setSalaryUpdate(null)} className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={submitting || !salaryUpdate.reason.trim()} className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{submitting ? 'Updating...' : 'Update Salary'}</button>
            </div>
          </form>
        </div>
      )}
      {canApprove && pendingApplications.length > 0 && (
        <section className="rounded-xl border-2 border-amber-300 bg-amber-50 p-6 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold text-amber-950">{t('Pending Staff Membership Applications')}</h3>
              <p className="mt-1 text-sm text-amber-800">{t('Review each applicant’s MAU staff ID and details before approval.')}</p>
            </div>
            <span className="rounded-full bg-amber-200 px-3 py-1 text-xs font-bold text-amber-950">
              {pendingApplications.length} pending
            </span>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {pendingApplications.map((member) => (
              <article key={member.id} className="rounded-lg border border-amber-200 bg-white p-4">
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
                  <p><span className="block text-xs text-slate-500">Applicant</span><strong>{member.full_name}</strong></p>
                  <p><span className="block text-xs text-slate-500">Employee ID</span><strong>{member.employee_id || '—'}</strong></p>
                  <p><span className="block text-xs text-slate-500">Department</span><strong>{member.department}</strong></p>
                  <p><span className="block text-xs text-slate-500">Staff category</span><strong className="capitalize">{member.staff_category}</strong></p>
                  <p><span className="block text-xs text-slate-500">Employment</span><strong className="capitalize">{member.employment_type}</strong></p>
                  <p><span className="block text-xs text-slate-500">Monthly salary</span><strong>{Number(member.monthly_salary || 0).toLocaleString()} ETB</strong></p>
                  <p><span className="block text-xs text-slate-500">Phone</span><strong>{member.phone}</strong></p>
                </div>
                <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => handleVerifyMember(member)}
                    disabled={loadingVerificationId === member.id}
                    className="inline-flex items-center gap-1 rounded bg-blue-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                  >
                    <Eye size={14} /> {loadingVerificationId === member.id ? 'Loading…' : 'Verify ID & Details'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStatusChange(member.id, 'active')}
                    className="inline-flex items-center gap-1 rounded bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
                  >
                    <CheckCircle size={14} /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStatusChange(member.id, 'rejected')}
                    className="inline-flex items-center gap-1 rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    <XCircle size={14} /> Reject
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {canRegister && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
            <UserPlus size={20} className="text-blue-900" /> Register New MAU Staff Member
          </h3>
          <form onSubmit={handleRegister} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name (የአመልካች ሙሉ ስም) *</label>
                <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">ID Number / MAU Employee ID (የመታወቂያ ቁጥር) *</label>
                <input required maxLength={64} value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <fieldset className="rounded-lg border border-slate-200 px-3 py-2">
                <legend className="px-1 text-xs font-semibold text-slate-600">Gender (ጾታ) *</legend>
                <div className="flex gap-4 text-sm">
                  {['Male', 'Female'].map((gender) => (
                    <label key={gender} className="inline-flex items-center gap-2">
                      <input type="radio" name="member-gender" value={gender} required checked={form.gender === gender} onChange={() => setForm({ ...form, gender })} />
                      {gender}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="rounded-lg border border-slate-200 px-3 py-2">
                <legend className="px-1 text-xs font-semibold text-slate-600">Interest Preference (የወለድ ምርጫ) *</legend>
                <div className="flex flex-col gap-2 text-sm">
                  {[
                    ['conventional', 'Conventional (With Interest)'],
                    ['interest_free', 'Interest-Free'],
                  ].map(([value, label]) => (
                    <label key={value} className="inline-flex items-center gap-2">
                      <input
                        type="radio"
                        name="member-interest-preference"
                        value={value}
                        required
                        checked={form.interest_preference === value}
                        onChange={() => setForm({ ...form, interest_preference: value })}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Job Title / Position (የሥራ ድርሻ / መደብ) *</label>
                <input required value={form.job_title} onChange={(e) => setForm({ ...form, job_title: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Department (የሥራ ክፍል) *</label>
                <input required value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Start Date (Joining / Registration) *</label>
                <input required type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Monthly Salary (ETB) (ወርሃዊ ደመወዝ) *</label>
                <input required type="number" min={Number.isFinite(minSalary) ? minSalary : undefined} max="1000000000" step="0.01" value={form.monthly_salary} onChange={(e) => setForm({ ...form, monthly_salary: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                <p className="mt-1 text-xs text-slate-500">Minimum: {minSalary} ETB/month</p>
              </div>
              {[
                ['zone', 'Zone (ዞን)'],
                ['woreda', 'Woreda (ወረዳ)'],
                ['kebele', 'Kebele (ቀበሌ)'],
                ['house_no', 'House No. (የቤት ቁጥር)'],
              ].map(([field, label]) => (
                <div key={field}>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">{label} *</label>
                  <input required value={form[field]} onChange={(e) => setForm({ ...form, [field]: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
              ))}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Registration Fee (ETB) (የመመዝገቢያ ክፍያ)</label>
                <input readOnly value={registrationFeeDisplay} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-slate-100 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Number of Shares (የዕጣ ብዛት) *</label>
                <input required type="number" min="1" max="1000000" step="1" value={form.requested_share_count} onChange={(e) => setForm({ ...form, requested_share_count: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Share Amount (ETB) (የዕጣ ዋጋ)</label>
                <input readOnly value={Number.isSafeInteger(requestedShareCount) && requestedShareCount > 0 ? String(requestedShareAmount) : ''} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-slate-100 text-sm" />
                <p className="mt-1 text-xs text-slate-500">
                  Calculated at {Number.isFinite(shareUnitPrice) ? `${shareUnitPrice.toLocaleString()} ETB` : '—'} per share.
                </p>
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Monthly Saving Commitment *</label>
                <select required value={form.monthly_saving_mode} onChange={(e) => setForm({ ...form, monthly_saving_mode: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                  <option value="amount">Monthly Regular Saving Amount (ETB) (ወርሃዊ ቁጠባ በብር)</option>
                  <option value="percentage">Percentage of Monthly Salary (%) (ከወር ደመወዝ የሚቆረጥ መቶኛ %)</option>
                </select>
              </div>
              {form.monthly_saving_mode === 'percentage' ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Percentage of Monthly Salary (%) (ከወር ደመወዝ የሚቆረጥ መቶኛ %) *</label>
                    <input required type="number" min="0.01" max="100" step="0.01" value={form.monthly_saving_percentage} onChange={(e) => setForm({ ...form, monthly_saving_percentage: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                  </div>
                  <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900 sm:col-span-2 lg:col-span-4">
                    Calculated monthly saving: {Number.isFinite(monthlySavingEstimate) && monthlySavingEstimate > 0
                      ? `${monthlySavingEstimate.toFixed(2)} ETB`
                      : '—'}
                  </p>
                </>
              ) : (
                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Monthly Regular Saving Amount (ETB) (ወርሃዊ ቁጠባ በብር) *</label>
                  <input required type="number" min="0.01" max="1000000000" step="0.01" value={form.monthly_regular_saving} onChange={(e) => setForm({ ...form, monthly_regular_saving: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Phone Number (ስልክ ቁጥር) *</label>
                <input required type="tel" pattern="(?:\+?251|0)[79][0-9]{8}" placeholder="0912345678" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Login Username (የተጠቃሚ ስም) *</label>
                <input required autoComplete="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Login Password (የይለፍ ቃል) *</label>
                <PasswordInput required autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full px-3 py-2 pr-11 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Beneficiary Name *</label>
                <input required value={form.beneficiary_name} onChange={(e) => setForm({ ...form, beneficiary_name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Beneficiary Relation (የወራሽ መረጃ) *</label>
                <input required value={form.beneficiary_relation} onChange={(e) => setForm({ ...form, beneficiary_relation: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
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

      {verifyingMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="verify-member-title" className="max-h-[90vh] w-full max-w-6xl space-y-5 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 id="verify-member-title" className="text-lg font-bold text-slate-900">{t('Verify ID & Details')}</h3>
                <p className="text-sm text-slate-500">{verifyingMember.full_name} · {verifyingMember.employee_id || 'No employee ID'}</p>
              </div>
              <button type="button" aria-label="Close verification details" onClick={() => { setVerifyingMember(null); setExpandedPhoto(null); }} className="text-slate-400 hover:text-slate-700">
                <X size={20} />
              </button>
            </div>
            <div className="grid gap-5 lg:grid-cols-3">
              <section className="space-y-3">
                <h4 className="text-sm font-bold text-slate-700">Applicant details</h4>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                  {[
                    ['Member code', verifyingMember.member_code],
                    ['Employee ID', verifyingMember.employee_id],
                    ['Full name', verifyingMember.full_name],
                    ['Gender', verifyingMember.gender],
                    ['Interest preference', verifyingMember.interest_preference === 'interest_free' ? 'Interest-Free' : 'Conventional (With Interest)'],
                    ['Username', verifyingMember.username],
                    ['Phone', verifyingMember.phone],
                    ['Job title / position', verifyingMember.job_title],
                    ['Department', verifyingMember.department],
                    ['Residential address', [verifyingMember.zone, verifyingMember.woreda, verifyingMember.kebele, verifyingMember.house_no].filter(Boolean).join(', ')],
                    ['Monthly salary', Number(verifyingMember.monthly_salary) > 0 ? `${Number(verifyingMember.monthly_salary).toLocaleString()} ETB` : '—'],
                    ['Monthly saving commitment', Number(verifyingMember.monthly_saving_percentage) > 0
                      ? `${Number(verifyingMember.monthly_saving_percentage)}% (${Number(verifyingMember.monthly_regular_saving || 0).toLocaleString()} ETB/month)`
                      : `${Number(verifyingMember.monthly_regular_saving || 0).toLocaleString()} ETB/month`],
                    ['Agreed registration fee', `${Number(verifyingMember.registration_fee ?? regFee).toLocaleString()} ETB`],
                    ['Requested shares', Number(verifyingMember.requested_share_count || 0).toLocaleString()],
                    ['Requested share amount', `${Number(verifyingMember.requested_share_amount || 0).toLocaleString()} ETB`],
                    ['Beneficiary', verifyingMember.beneficiary_name],
                    ['Beneficiary relation', verifyingMember.beneficiary_relation],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-lg bg-slate-50 p-3">
                      <p className="text-xs font-semibold text-slate-500">{label}</p>
                      <p className="mt-1 break-words text-sm text-slate-900">{value || '—'}</p>
                    </div>
                  ))}
                </div>
              </section>
              <section className="lg:col-span-2">
              <h4 className="mb-2 text-sm font-bold text-slate-700">Application photos</h4>
              <div className="grid gap-3 sm:grid-cols-3">
                <section className="rounded-lg border border-slate-200 p-3">
                  <h5 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">Front</h5>
                  {verifyingMember.id_card_photo ? (
                    <button
                      type="button"
                      onClick={() => setExpandedPhoto({
                        src: verifyingMember.id_card_photo,
                        alt: `${verifyingMember.full_name} staff ID card front`,
                      })}
                      aria-label="Enlarge front ID photo"
                      className="block w-full cursor-zoom-in rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
                    >
                      <img src={verifyingMember.id_card_photo} alt={`${verifyingMember.full_name} staff ID card front`} className="h-64 w-full rounded-lg bg-slate-50 object-contain" />
                    </button>
                  ) : (
                    <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No front ID image was submitted.</p>
                  )}
                </section>
                <section className="rounded-lg border border-slate-200 p-3">
                  <h5 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">Back</h5>
                  {verifyingMember.back_id_photo ? (
                    <button
                      type="button"
                      onClick={() => setExpandedPhoto({
                        src: verifyingMember.back_id_photo,
                        alt: `${verifyingMember.full_name} staff ID card back`,
                      })}
                      aria-label="Enlarge back ID photo"
                      className="block w-full cursor-zoom-in rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
                    >
                      <img src={verifyingMember.back_id_photo} alt={`${verifyingMember.full_name} staff ID card back`} className="h-64 w-full rounded-lg bg-slate-50 object-contain" />
                    </button>
                  ) : (
                    <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No back ID image was submitted.</p>
                  )}
                </section>
                <section className="rounded-lg border border-slate-200 p-3">
                  <h5 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">Live selfie</h5>
                  {verifyingMember.selfie_photo ? (
                    <button
                      type="button"
                      onClick={() => setExpandedPhoto({
                        src: verifyingMember.selfie_photo,
                        alt: `${verifyingMember.full_name} live selfie`,
                      })}
                      aria-label="Enlarge live selfie"
                      className="block w-full cursor-zoom-in rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
                    >
                      <img src={verifyingMember.selfie_photo} alt={`${verifyingMember.full_name} live selfie`} className="h-64 w-full rounded-lg bg-slate-50 object-contain" />
                    </button>
                  ) : (
                    <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No live selfie was submitted.</p>
                  )}
                </section>
              </div>
              </section>
            </div>
            <div className="flex justify-end gap-2 border-t pt-4">
              <button type="button" onClick={() => handleStatusChange(verifyingMember.id, 'active')} className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700">
                <CheckCircle size={15} /> Approve
              </button>
              <button type="button" onClick={() => handleStatusChange(verifyingMember.id, 'rejected')} className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">
                <XCircle size={15} /> Reject
              </button>
            </div>
          </div>
          {expandedPhoto && (
            <div
              className="fixed inset-0 z-[70] flex items-center justify-center bg-black/90 p-4"
              onClick={() => setExpandedPhoto(null)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Expanded application photo"
                className="relative flex max-h-full max-w-full items-center justify-center"
                onClick={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  aria-label="Close enlarged photo"
                  onClick={() => setExpandedPhoto(null)}
                  className="absolute -right-2 -top-2 z-10 rounded-full bg-white p-2 text-slate-900 shadow-lg transition hover:bg-slate-200 sm:right-0 sm:top-0"
                >
                  <X size={20} />
                </button>
                <img
                  src={expandedPhoto.src}
                  alt={expandedPhoto.alt}
                  className="max-h-[90vh] max-w-[92vw] rounded-lg bg-black object-contain shadow-2xl"
                />
              </div>
            </div>
          )}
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
                <fieldset className="rounded-lg border border-slate-200 px-3 py-2">
                  <legend className="px-1 text-xs font-semibold text-slate-600">Gender *</legend>
                  <div className="flex gap-4 text-sm">
                    {['Male', 'Female'].map((gender) => (
                      <label key={gender} className="inline-flex items-center gap-2">
                        <input type="radio" name="edit-member-gender" value={gender} required checked={editForm.gender === gender} onChange={() => setEditForm({ ...editForm, gender })} />
                        {gender}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="rounded-lg border border-slate-200 px-3 py-2">
                  <legend className="px-1 text-xs font-semibold text-slate-600">Interest preference *</legend>
                  <div className="flex flex-wrap gap-4 text-sm">
                    {[
                      ['conventional', 'Conventional (With Interest)'],
                      ['interest_free', 'Interest-Free'],
                    ].map(([value, label]) => (
                      <label key={value} className="inline-flex items-center gap-2">
                        <input type="radio" name="edit-member-interest-preference" value={value} required checked={editForm.interest_preference === value} onChange={() => setEditForm({ ...editForm, interest_preference: value })} />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Employee ID</label>
                  <input value={editForm.employee_id} onChange={(e) => setEditForm({ ...editForm, employee_id: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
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
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Email</label>
                  <input type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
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
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Start Date (Joining / Registration)</label>
                  <input type="date" value={editForm.start_date} onChange={(e) => setEditForm({ ...editForm, start_date: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
                {canEditSalary && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Monthly Salary (Min {minSalary} ETB) *</label>
                    <input type="number" min={Number.isFinite(minSalary) ? minSalary : undefined} step="any" required value={editForm.monthly_salary} onChange={(e) => setEditForm({ ...editForm, monthly_salary: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                    <p className="mt-1 text-xs text-slate-500">Minimum: {minSalary} ETB/month</p>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Monthly Saving Plan (ETB/mo){user.role === 'accountant' ? ' — Chairperson approval required' : ''}
                  </label>
                  <input type="number" min="0" disabled={user.role === 'accountant'} value={editForm.monthly_regular_saving} onChange={(e) => setEditForm({ ...editForm, monthly_regular_saving: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-100 disabled:text-slate-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">CBE Bank Account</label>
                  <input value={editForm.bank_account} onChange={(e) => setEditForm({ ...editForm, bank_account: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Beneficiary (ወራሽ)</label>
                  <input value={editForm.beneficiary_name} onChange={(e) => setEditForm({ ...editForm, beneficiary_name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Beneficiary Relation</label>
                  <input value={editForm.beneficiary_relation} onChange={(e) => setEditForm({ ...editForm, beneficiary_relation: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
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
        <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
          <h3 className="text-lg font-bold text-slate-800">{t('Registered MAU SACCO Members')}</h3>
          {canDelete && selectedMemberIds.length > 0 && (
            <button
              type="button"
              onClick={handleDeleteSelectedMembers}
              disabled={deletingMembers}
              className="inline-flex items-center gap-2 px-3 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              <Trash2 size={15} /> Delete Selected ({selectedMemberIds.length})
            </button>
          )}
        </div>
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {[
            ['Male Members', memberCounts.male],
            ['Female Members', memberCounts.female],
            ['Regular Savers', memberCounts.regular],
            ['Non-Regular Savers', memberCounts.nonRegular],
            ['Conventional (With Interest)', memberCounts.conventional],
            ['Interest-Free', memberCounts.interestFree],
          ].map(([label, count]) => (
            <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-medium text-slate-500">{label}</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{count}</p>
            </div>
          ))}
        </div>
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter members">
          {filters.map((filter) => (
            <button
              key={filter.key}
              type="button"
              onClick={() => setMemberFilter(filter.key)}
              aria-pressed={memberFilter === filter.key}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${
                memberFilter === filter.key
                  ? 'border-blue-900 bg-blue-900 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {filter.label} ({filter.count})
            </button>
          ))}
        </div>
        <div className="overflow-x-auto scroll-smooth">
          <table className="min-w-[3200px] w-full whitespace-nowrap text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
              <tr>
                {canDelete && (
                  <th className="px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all members"
                      checked={allMembersSelected}
                      onChange={(e) =>
                        setSelectedMemberIds(
                          e.target.checked ? membersList.map((member) => Number(member.id)) : []
                        )
                      }
                    />
                  </th>
                )}
                <th className="px-3 py-3">Member Code</th>
                <th className="px-3 py-3">Employee ID</th>
                <th className="px-3 py-3">{t('Full Name')}</th>
                <th className="px-3 py-3">Gender</th>
                <th className="px-3 py-3">Phone</th>
                <th className="px-3 py-3">Zone (ዞን)</th>
                <th className="px-3 py-3">Woreda (ወረዳ)</th>
                <th className="px-3 py-3">Kebele (ቀበሌ)</th>
                <th className="px-3 py-3">House No. (የቤት ቁጥር)</th>
                <th className="px-3 py-3">Start Date</th>
                <th className="px-3 py-3">Job Title</th>
                <th className="px-3 py-3">Department</th>
                <th className="px-3 py-3">Staff Category</th>
                <th className="px-3 py-3">Employment Type</th>
                <th className="px-3 py-3">Monthly Salary</th>
                <th className="px-3 py-3">Interest Preference</th>
                <th className="px-3 py-3">Registration Fee</th>
                <th className="px-3 py-3">Committed Shares</th>
                <th className="px-3 py-3">Share Value</th>
                <th className="px-3 py-3">Monthly Saving Rate</th>
                <th className="px-3 py-3">Monthly Saving Amount</th>
                <th className="px-3 py-3">REG. SAVING</th>
                <th className="px-3 py-3">Actual Shares</th>
                <th className="px-3 py-3">Share Balance</th>
                <th className="px-3 py-3">Beneficiary Name</th>
                <th className="px-3 py-3">Beneficiary Relation</th>
                <th className="px-3 py-3">{t('Warnings')}</th>
                <th className="px-3 py-3">{t('Status')}</th>
                <th className="px-3 py-3">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredMembers.length === 0 && (
                <tr>
                  <td colSpan={canDelete ? 30 : 29} className="px-4 py-6 text-center text-slate-400">{memberFilter === 'all' ? t('No members registered yet.') : 'No members match this filter.'}</td>
                </tr>
              )}
              {filteredMembers.map((m) => (
                <tr key={m.id} className="align-top">
                  {canDelete && (
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${m.full_name}`}
                        checked={selectedMemberIds.includes(Number(m.id))}
                        onChange={(e) =>
                          setSelectedMemberIds((selected) =>
                            e.target.checked
                              ? [...new Set([...selected, Number(m.id)])]
                              : selected.filter((id) => id !== Number(m.id))
                          )
                        }
                      />
                    </td>
                  )}
                  <td className="px-3 py-3 font-semibold">{m.member_code || '—'}</td>
                  <td className="px-3 py-3">{m.employee_id || '—'}</td>
                  <td className="px-3 py-3 font-medium text-slate-900">{m.full_name || '—'}</td>
                  <td className="px-3 py-3">{m.gender || '—'}</td>
                  <td className="px-3 py-3">
                    {m.phone || '—'}
                  </td>
                  <td className="px-3 py-3">
                    {m.zone || '—'}
                  </td>
                  <td className="px-3 py-3">
                    {m.woreda || '—'}
                  </td>
                  <td className="px-3 py-3">
                    {m.kebele || '—'}
                  </td>
                  <td className="px-3 py-3">
                    {m.house_no || '—'}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">{String(m.joined_at || '').slice(0, 10) || '—'}</td>
                  <td className="px-3 py-3">{m.job_title || '—'}</td>
                  <td className="px-3 py-3">{m.department || '—'}</td>
                  <td className="px-3 py-3">{m.staff_category || '—'}</td>
                  <td className="px-3 py-3">{m.employment_type || '—'}</td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <span>{Number(salaryOverrides[m.id] ?? m.monthly_salary ?? 0).toLocaleString()} ETB</span>
                    {canEditSalary && (
                      <button
                        type="button"
                        onClick={() => {
                          setSalaryUpdate({
                            memberId: m.id,
                            memberCode: m.member_code,
                            fullName: m.full_name,
                            previousSalary: Number(salaryOverrides[m.id] ?? m.monthly_salary ?? 0),
                            newSalary: String(salaryOverrides[m.id] ?? m.monthly_salary ?? 0),
                            reason: '',
                          });
                        }}
                        className="ml-2 inline-flex text-xs font-semibold text-sky-700 hover:text-sky-900"
                      >
                        Update salary
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {m.interest_preference === 'interest_free' ? 'Interest-Free' : 'Conventional (With Interest)'}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">{Number(m.registration_fee || 0).toLocaleString()} ETB</td>
                  <td className="px-3 py-3">{Number(m.requested_share_count || 0).toLocaleString()}</td>
                  <td className="px-3 py-3">{Number(m.requested_share_amount || 0).toLocaleString()} ETB</td>
                  <td className="px-3 py-3">
                    {m.monthly_saving_percentage != null && Number(m.monthly_saving_percentage) > 0
                      ? `${Number(m.monthly_saving_percentage).toLocaleString()}%`
                      : '—'}
                  </td>
                  <td className="px-3 py-3">{Number(m.monthly_regular_saving || 0).toLocaleString()} ETB/month</td>
                  <td className="px-3 py-3 font-medium whitespace-nowrap">{Number(m.regular_saving_balance || 0).toLocaleString()} ETB</td>
                  <td className="px-3 py-3">{Number(m.share_count || 0).toLocaleString()}</td>
                  <td className="px-3 py-3">{Number(m.share_balance || 0).toLocaleString()} ETB</td>
                  <td className="px-3 py-3">{m.beneficiary_name || '—'}</td>
                  <td className="px-3 py-3">{m.beneficiary_relation || '—'}</td>
                  <td className="px-3 py-3">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${
                      Number(m.warning_count || 0) >= 3
                        ? 'bg-red-100 text-red-800'
                        : Number(m.warning_count || 0) > 0
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-100 text-slate-700'
                    }`}>
                      Warnings: {Number(m.warning_count || 0)}/3
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                      m.status === 'active' ? 'bg-sky-100 text-sky-800' : m.status === 'pending' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-700'
                    }`}>
                      {m.status}
                    </span>
                  </td>
                  <td className="px-3 py-3 space-x-1.5 whitespace-nowrap">
                    {canEdit && ['active', 'pending'].includes(m.status) && (
                      <button onClick={() => openEditModal(m)} className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs rounded cursor-pointer">
                        <Edit3 size={13} /> Edit
                      </button>
                    )}
                    {canApprove && m.status === 'pending' && (
                      <>
                        <button onClick={() => handleStatusChange(m.id, 'active')} className="inline-flex items-center gap-1 px-2 py-1 bg-sky-600 text-white text-xs rounded hover:bg-sky-700 cursor-pointer">
                          <CheckCircle size={13} /> Approve
                        </button>
                        <button onClick={() => handleStatusChange(m.id, 'rejected')} className="inline-flex items-center gap-1 px-2 py-1 bg-red-600 text-white text-xs rounded hover:bg-red-700 cursor-pointer">
                          <XCircle size={13} /> Reject
                        </button>
                      </>
                    )}
                    {canRecordInitialShares &&
                      m.status === 'active' &&
                      Number(m.requested_share_count) > 0 &&
                      Number(m.share_count) === 0 &&
                      Number(m.share_balance) === 0 && (
                        <button
                          type="button"
                          onClick={() => openInitialShareModal(m)}
                          className="inline-flex items-center gap-1 rounded bg-indigo-700 px-2 py-1 text-xs text-white hover:bg-indigo-800"
                        >
                          <CheckCircle size={13} /> Verify / Record Shares
                        </button>
                      )}
                    {canWarn && m.status === 'active' && (
                      <button type="button" onClick={() => openWarningModal(m)} className="inline-flex items-center gap-1 px-2 py-1 bg-amber-600 text-white text-xs rounded hover:bg-amber-700 cursor-pointer">
                        <AlertTriangle size={13} /> Warn
                      </button>
                    )}
                    {canSettle && m.status !== 'resigned' && (
                      <button type="button" onClick={() => openSettlementReview(m)} className="inline-flex items-center gap-1 px-2 py-1 bg-slate-700 text-white text-xs rounded hover:bg-slate-800 cursor-pointer">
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
      {initialShareMember && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleInitialShareSubmit}
            className="w-full max-w-xl space-y-5 rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Verify / Record Initial Shares</h2>
                <p className="mt-1 text-sm text-slate-600">
                  {initialShareMember.member_code} · {initialShareMember.full_name}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close initial share verification"
                onClick={() => setInitialShareMember(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X size={20} />
              </button>
            </div>
            <div className="rounded-lg border border-indigo-100 bg-indigo-50 p-4 text-sm text-indigo-950">
              Record only after checking the bank/CBE payment. This will post{' '}
              <strong>{initialShareCount.toLocaleString()} shares</strong> at{' '}
              <strong>{Number.isFinite(shareUnitPrice) ? shareUnitPrice.toLocaleString() : '—'} ETB</strong>{' '}
              each (<strong>{Number.isFinite(initialShareAmount) ? initialShareAmount.toLocaleString() : '—'} ETB</strong>)
              to the member passbook and treasury ledger.
            </div>
            <label className="block text-sm font-semibold text-slate-700">
              Bank / CBE reference *
              <input
                required
                maxLength={200}
                value={initialShareReference}
                onChange={(event) => setInitialShareReference(event.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="block text-sm font-semibold text-slate-700">
              Remarks
              <textarea
                maxLength={500}
                rows={2}
                value={initialShareRemarks}
                onChange={(event) => setInitialShareRemarks(event.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input
                required
                type="checkbox"
                checked={initialShareConfirmed}
                onChange={(event) => setInitialShareConfirmed(event.target.checked)}
                className="mt-1"
              />
              <span>I reconciled this reference and amount against the bank record.</span>
            </label>
            {initialShareError && (
              <p role="alert" className="text-sm font-medium text-red-700">{initialShareError}</p>
            )}
            <div className="flex justify-end gap-2 border-t pt-4">
              <button
                type="button"
                onClick={() => setInitialShareMember(null)}
                disabled={recordingInitialShares}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={recordingInitialShares}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
              >
                <CheckCircle size={15} />
                {recordingInitialShares ? 'Recording...' : 'Verify & Record'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}