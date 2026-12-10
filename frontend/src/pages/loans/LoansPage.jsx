import { useEffect, useState } from 'react';
import { Banknote, CheckCircle, Send, Eye, Plus, Trash2, Printer, MessageSquareWarning } from 'lucide-react';
import api from '../../api/client';
import MemberSearchSelect from '../../components/MemberSearchSelect';
import { useLanguage } from '../../i18n/useLanguage';

const emptyGuarantor = {
  guarantor_name: '',
  guarantor_job: '',
  guarantor_workplace: 'MAU',
  guarantor_phone: '',
  guarantor_address: '',
  guarantor_salary: '',
  guarantor_spouse_name: '',
  guaranteed_amount: '',
};

export default function LoansPage({ user, memberProfile, membersList, settings = [], onRefresh, onNotify }) {
  const { t } = useLanguage();
  const [loans, setLoans] = useState([]);
  const [loanAuthorization, setLoanAuthorization] = useState(null);
  const [loanAuthorizationLoading, setLoanAuthorizationLoading] = useState(true);
  const [selectedLoanIds, setSelectedLoanIds] = useState([]);
  const [deletingLoans, setDeletingLoans] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedLoanDetail, setSelectedLoanDetail] = useState(null);
  const [reviewingLoan, setReviewingLoan] = useState(null);
  const [chairLoan, setChairLoan] = useState(null);
  const [chairForm, setChairForm] = useState({ decision: 'approve', chairperson_note: '' });

  const [reviewForm, setReviewForm] = useState({
    decision: 'recommend',
    approved_amount: '',
    committee_note: '',
    committee_members_names: '',
  });

  const isMember = user.role === 'member';
  const canApply = ['member', 'accountant'].includes(user.role);
  const isCommittee = user.role === 'loan_committee';
  const isChairperson = user.role === 'chairperson';
  const canDeleteLoans = isCommittee || isChairperson;
  const isAccountant = user.role === 'accountant';
  const canFollowup = ['loan_committee', 'accountant', 'chairperson'].includes(user.role);

  const getSettingNum = (key) => {
    const found = settings.find((s) => s.setting_key === key);
    return found && String(found.setting_value).trim() !== ''
      ? Number(found.setting_value)
      : Number.NaN;
  };

  const minTerm = getSettingNum('min_loan_months');
  const maxTerm = getSettingNum('max_loan_months');
  const multiplier = getSettingNum('loan_multiplier');
  const maxCap = getSettingNum('max_loan_cap');
  const annualRate = getSettingNum('loan_interest_rate');
  const serviceCharge = getSettingNum('interest_free_service_charge');
  const interest15LoanEnabled = getSettingNum('enable_interest_15_loan') === 1;
  const interestFreeLoanEnabled = getSettingNum('enable_interest_free_loan') === 1;
  const loanSettingsReady = [
    minTerm,
    maxTerm,
    multiplier,
    maxCap,
    annualRate,
    serviceCharge,
  ].every(Number.isFinite);
  const enabledLoanTypes = [
    ...(interest15LoanEnabled ? ['interest_15'] : []),
    ...(interestFreeLoanEnabled ? ['interest_free_service_10'] : []),
  ];

  const [form, setForm] = useState({
    member_id: isMember && memberProfile ? String(memberProfile.id) : '',
    loan_type: enabledLoanTypes[0] || 'interest_15',
    requested_amount: '',
    term_months: Number.isFinite(minTerm) ? String(minTerm) : '',
    purpose: '',
    existing_debts_note: '',
    collateral_type: 'self_capital',
    collateral_details: '',
    spouse_name: '',
    witness_1: '',
    witness_2: '',
    witness_3: '',
  });
  const [guarantors, setGuarantors] = useState([]);

  const loadLoans = async () => {
    try {
      const res = await api.get('/loans');
      setLoans(res.data);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to load loans.');
    }
  };

  useEffect(() => {
    loadLoans();
  }, [user]);

  useEffect(() => {
    if (!canApply) return undefined;
    let active = true;
    const loadLoanAuthorization = async () => {
      try {
        const response = await api.get('/savings/loan-authorization', { cache: 'no-store' });
        if (active) setLoanAuthorization(response.data || null);
      } catch (error) {
        if (active) {
          setLoanAuthorization(null);
          onNotify('error', error.response?.data?.error || 'Could not load LOAN authorization.');
        }
      } finally {
        if (active) setLoanAuthorizationLoading(false);
      }
    };
    loadLoanAuthorization();
    const intervalId = window.setInterval(loadLoanAuthorization, 60000);
    window.addEventListener('focus', loadLoanAuthorization);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', loadLoanAuthorization);
    };
  }, [canApply, onNotify]);

  useEffect(() => {
    if (isMember && memberProfile) {
      setForm((prev) => ({ ...prev, member_id: String(memberProfile.id) }));
    } else if (!form.member_id && membersList[0]) {
      setForm((prev) => ({ ...prev, member_id: String(membersList[0].id) }));
    }
  }, [memberProfile, membersList]);

  useEffect(() => {
    if (enabledLoanTypes.length > 0 && !enabledLoanTypes.includes(form.loan_type)) {
      setForm((previous) => ({ ...previous, loan_type: enabledLoanTypes[0] }));
    }
  }, [form.loan_type, interest15LoanEnabled, interestFreeLoanEnabled]);

  const activeMember = isMember
    ? memberProfile
    : membersList.find((m) => String(m.id) === String(form.member_id));

  const ownCapital = activeMember
    ? (activeMember.regular_saving_balance || 0) + (activeMember.share_balance || 0)
    : 0;
  const maxEligible = loanSettingsReady ? Math.min(ownCapital * multiplier, maxCap) : 0;

  const reqAmt = Number(form.requested_amount || 0);
  const months = Number(form.term_months || minTerm);
  let estMonthly = 0;
  let estTotal = 0;
  if (reqAmt > 0 && loanSettingsReady && months >= minTerm) {
    if (form.loan_type === 'interest_free_service_10') {
      estTotal = reqAmt + (reqAmt * serviceCharge) / 100;
      estMonthly = Math.round(estTotal / months);
    } else {
      const r = annualRate / 100 / 12;
      const factor = Math.pow(1 + r, months);
      estMonthly = r === 0
        ? Math.round(reqAmt / months)
        : Math.round((reqAmt * r * factor) / (factor - 1));
      estTotal = estMonthly * months;
    }
  }
  const extraNeeded = Math.max(0, reqAmt - ownCapital);

  const handleAddGuarantor = () => {
    if (guarantors.length >= 3) return;
    setGuarantors([...guarantors, { ...emptyGuarantor }]);
  };

  const handleApply = async (e) => {
    e.preventDefault();
    if (!loanAuthorization?.active) {
      onNotify('error', 'Loan applications are closed until the Chairperson opens the LOAN permission.');
      return;
    }
    if (!loanSettingsReady) {
      onNotify('error', 'Loan parameters are not fully configured. Ask the administrator to complete system settings.');
      return;
    }
    if (!enabledLoanTypes.includes(form.loan_type)) {
      onNotify('error', 'Select a loan type that is enabled in system settings.');
      return;
    }
    try {
      const res = await api.post('/loans/apply', { ...form, guarantors });
      onNotify('success', `Loan application ${res.data.loan_code} submitted successfully.`);
      setForm({ ...form, requested_amount: '', purpose: '', existing_debts_note: '', collateral_details: '' });
      setGuarantors([]);
      loadLoans();
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Loan application failed.');
    }
  };

  const handleViewDetails = async (loanId) => {
    try {
      const res = await api.get(`/loans/${loanId}`);
      setSelectedLoanDetail(res.data);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Could not load loan details.');
    }
  };

  const handleCommitteeSubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await api.patch(`/loans/${reviewingLoan.id}/committee-review`, reviewForm);
      onNotify('success', res.data.message);
      setReviewingLoan(null);
      loadLoans();
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Review failed.');
    }
  };

  const handleChairSubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await api.patch(`/loans/${chairLoan.id}/chairperson-decision`, chairForm);
      onNotify('success', res.data.message);
      setChairLoan(null);
      loadLoans();
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Chairperson decision failed.');
    }
  };

  const handleDisburse = async (loanId) => {
    const ref = window.prompt('Enter the actual CBE bank reference for this disbursement:', '');
    if (ref === null) return;
    if (!ref.trim()) {
      onNotify('error', 'CBE bank reference is required before disbursement.');
      return;
    }
    try {
      const res = await api.patch(`/loans/${loanId}/disburse`, {
        start_date: new Date().toISOString().slice(0, 10),
        disbursement_ref: ref,
      });
      onNotify('success', res.data.message);
      loadLoans();
      if (selectedLoanDetail?.loan.id === loanId) handleViewDetails(loanId);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Disbursement failed.');
    }
  };

  const handleRepay = async (loanId) => {
    try {
      const res = await api.post(`/loans/${loanId}/repay`, { payment_method: 'payroll_deduction' });
      onNotify('success', res.data.message);
      loadLoans();
      if (selectedLoanDetail?.loan.id === loanId) handleViewDetails(loanId);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Repayment failed.');
    }
  };

  const handleFollowup = async (loan) => {
    const note = window.prompt(`Enter Loan Follow-up Note for ${loan.loan_code}:`, loan.followup_note || '');
    if (!note) return;
    try {
      const res = await api.patch(`/loans/${loan.id}/followup`, { followup_note: note });
      onNotify('success', res.data.message);
      loadLoans();
      if (selectedLoanDetail?.loan.id === loan.id) handleViewDetails(loan.id);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to save follow-up note.');
    }
  };

  const filteredLoans =
    statusFilter === 'all'
      ? loans
      : statusFilter === 'overdue'
      ? loans.filter((l) => (l.overdue_count || 0) > 0)
      : loans.filter((l) => l.status === statusFilter);
  const allVisibleLoansSelected =
    filteredLoans.length > 0 &&
    filteredLoans.every((loan) => selectedLoanIds.includes(Number(loan.id)));

  const handleDeleteSelectedLoans = async () => {
    const ids = selectedLoanIds;
    if (ids.length === 0) return;
    if (!window.confirm(`Permanently delete ${ids.length} selected loan record(s) and their schedules/guarantors?`)) {
      return;
    }

    setDeletingLoans(true);
    try {
      const res = await api.post('/loans/bulk-delete', { ids });
      onNotify('success', res.data.message);
      setSelectedLoanIds([]);
      setSelectedLoanDetail(null);
      loadLoans();
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to delete selected loans.');
    } finally {
      setDeletingLoans(false);
    }
  };

  return (
    <div className="space-y-6">
      {canApply && enabledLoanTypes.length === 0 && (
        <div className="p-4 rounded-lg border border-amber-200 bg-amber-50 text-sm text-amber-800">
          {t('Loan applications are currently disabled because all loan types are turned off in system settings.')}
        </div>
      )}

      {canApply && (
        <section className={`rounded-lg border p-4 ${loanAuthorization?.active ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900">LOAN · {t('Loan application authorization')}</h3>
            <span className={`text-xs font-bold uppercase ${loanAuthorization?.active ? 'text-emerald-800' : 'text-amber-800'}`}>
              {loanAuthorizationLoading ? t('Loading') : loanAuthorization?.active ? t('Open') : t('Closed')}
            </span>
          </div>
          {loanAuthorization?.active ? (
            <p className="mt-2 text-sm text-slate-700">
              {loanAuthorization.opened_by_name || t('Chairperson')} · {loanAuthorization.opened_at || '—'}<br />
              <span className="font-medium">{t('Reason')}: {loanAuthorization.reason}</span>
            </p>
          ) : (
            <p className="mt-2 text-sm text-slate-700">
              {loanAuthorizationLoading
                ? t('Checking Chairperson authorization...')
                : t('Loan applications are closed. SAVING or INTEREST permissions do not authorize loan applications.')}
            </p>
          )}
        </section>
      )}

      {canApply && enabledLoanTypes.length > 0 && loanAuthorization?.active && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-2 flex items-center gap-2">
            <Banknote size={20} className="text-blue-900" /> {t('Loan Application Form (የብድር ማመልከቻ)')}
          </h3>

          {!loanSettingsReady && (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Loan parameters are not fully configured. Ask the administrator to complete system settings.
            </p>
          )}

          {activeMember && (
            <div className="mb-4 p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs sm:text-sm flex flex-wrap gap-4 text-blue-950">
              <span>{t('Own Capital (Saving + Share):')} <strong>{ownCapital.toLocaleString()} ETB</strong></span>
              <span>{t('Max Eligible ({{multiplier}}x, Cap {{cap}} ETB):', { multiplier, cap: maxCap.toLocaleString() })} <strong>{maxEligible.toLocaleString()} ETB</strong></span>
              {reqAmt > 0 && (
                <span>
                  {t('Est. Monthly Payment:')} <strong>{estMonthly.toLocaleString()} ETB/mo</strong> ({t('Total')} ~{estTotal.toLocaleString()} ETB)
                </span>
              )}
            </div>
          )}

          <form onSubmit={handleApply} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {!isMember && (
                <MemberSearchSelect
                  members={membersList}
                  value={form.member_id}
                  onChange={(memberId) => setForm({ ...form, member_id: memberId })}
                  label={t('Member *')}
                  required
                />
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Loan Type *')}</label>
                <select value={form.loan_type} onChange={(e) => setForm({ ...form, loan_type: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                  {interest15LoanEnabled && (
                    <option value="interest_15">{t('Standard Loan ({{rate}}% Annual Interest)', { rate: annualRate })}</option>
                  )}
                  {interestFreeLoanEnabled && (
                    <option value="interest_free_service_10">{t('Interest-Free ({{rate}}% Service Charge)', { rate: serviceCharge })}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Requested Amount (ETB) *')}</label>
                <input type="number" required max={maxEligible} disabled={!loanSettingsReady} value={form.requested_amount} onChange={(e) => setForm({ ...form, requested_amount: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-100" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Repayment Months ({{min}}–{{max}}) *', { min: minTerm, max: maxTerm })}</label>
                <input type="number" required min={minTerm} max={maxTerm} step="1" disabled={!loanSettingsReady} value={form.term_months} onChange={(e) => setForm({ ...form, term_months: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-100" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Collateral Type *')}</label>
                <select value={form.collateral_type} onChange={(e) => setForm({ ...form, collateral_type: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                  <option value="self_capital">{t('Own Saving & Share Only')}</option>
                  <option value="guarantor">{t('Salaried Guarantors (1–3)')}</option>
                  <option value="house_map">{t('House Map & Plan (ካርታና ፕላን)')}</option>
                  <option value="mixed">{t('Mixed Collateral')}</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Purpose / Business Plan Summary *')}</label>
                <input required value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Existing Debts (ሌላ ዕዳ ካለ)')}</label>
                <input value={form.existing_debts_note} onChange={(e) => setForm({ ...form, existing_debts_note: e.target.value })} placeholder={t('None or details')} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Borrower Spouse Name')}</label>
                <input value={form.spouse_name} onChange={(e) => setForm({ ...form, spouse_name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Witness 1')}</label>
                <input value={form.witness_1} onChange={(e) => setForm({ ...form, witness_1: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Witness 2')}</label>
                <input value={form.witness_2} onChange={(e) => setForm({ ...form, witness_2: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Witness 3')}</label>
                <input value={form.witness_3} onChange={(e) => setForm({ ...form, witness_3: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              </div>
            </div>

            {extraNeeded > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                {t('Requested amount exceeds own capital by {{amount}} ETB. Please select Guarantors or House Map above.', { amount: extraNeeded.toLocaleString() })}
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-700">{t('Guarantors (ዋሶች — Max 3)')}</h4>
                {guarantors.length < 3 && (
                  <button type="button" onClick={handleAddGuarantor} className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded-lg cursor-pointer">
                    <Plus size={14} /> {t('Add Guarantor')}
                  </button>
                )}
              </div>

              {guarantors.map((g, idx) => (
                <div key={idx} className="p-4 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input placeholder="Guarantor Name *" required value={g.guarantor_name} onChange={(e) => { const next = [...guarantors]; next[idx].guarantor_name = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <input placeholder="Job / Position" value={g.guarantor_job} onChange={(e) => { const next = [...guarantors]; next[idx].guarantor_job = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <input placeholder="Phone" value={g.guarantor_phone} onChange={(e) => { const next = [...guarantors]; next[idx].guarantor_phone = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <input type="number" placeholder="Monthly Salary (ETB)" value={g.guarantor_salary} onChange={(e) => { const next = [...guarantors]; next[idx].guarantor_salary = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <input placeholder="Address (Zone/Woreda/Kebele)" value={g.guarantor_address} onChange={(e) => { const next = [...guarantors]; next[idx].guarantor_address = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <input placeholder="Guarantor Spouse Name" value={g.guarantor_spouse_name} onChange={(e) => { const next = [...guarantors]; next[idx].guarantor_spouse_name = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <input type="number" placeholder="Guaranteed Amount (ETB)" value={g.guaranteed_amount} onChange={(e) => { const next = [...guarantors]; next[idx].guaranteed_amount = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <button type="button" onClick={() => setGuarantors(guarantors.filter((_, i) => i !== idx))} className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs text-red-700 bg-red-50 rounded border border-red-200 cursor-pointer">
                    <Trash2 size={14} /> Remove
                  </button>
                </div>
              ))}
            </div>

            <button type="submit" className="px-5 py-2.5 bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer">
              {t('Submit Loan Application')}
            </button>
          </form>
        </div>
      )}

      {/* Loan Committee Evaluation Workbench */}
      {reviewingLoan && (
        <div className="bg-white rounded-xl border-2 border-blue-900 shadow-md p-6 space-y-4">
          <h3 className="text-lg font-bold text-blue-900">
            Loan Committee Evaluation (ገጽ 22) — {reviewingLoan.loan_code} ({reviewingLoan.full_name})
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
            <div>
              <strong>Saving + Share:</strong>{' '}
              {((reviewingLoan.regular_saving_balance || 0) + (reviewingLoan.share_balance || 0)).toLocaleString()} ETB
            </div>
            <div>
              <strong>Max Limit (6x / 500k):</strong> {reviewingLoan.max_eligible_amount.toLocaleString()} ETB{' '}
              <span className="text-sky-700 font-bold">
                ({reviewingLoan.requested_amount <= reviewingLoan.max_eligible_amount ? 'ELIGIBLE' : 'EXCEEDS'})
              </span>
            </div>
            <div>
              <strong>1/3 Salary Capacity:</strong>{' '}
              {reviewingLoan.monthly_installment.toLocaleString()} / {Math.round((reviewingLoan.monthly_salary || 0) / 3).toLocaleString()} ETB{' '}
              <span className={reviewingLoan.monthly_installment <= (reviewingLoan.monthly_salary || 0) / 3 ? 'text-sky-700 font-bold' : 'text-amber-700 font-bold'}>
                ({reviewingLoan.monthly_installment <= (reviewingLoan.monthly_salary || 0) / 3 ? 'OK' : 'HIGH RATIO'})
              </span>
            </div>
            <div>
              <strong>Warnings / Debts:</strong> {reviewingLoan.warning_count || 0}/3 | {reviewingLoan.existing_debts_note || 'No extra debt'}
            </div>
          </div>

          <form onSubmit={handleCommitteeSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Committee Decision *</label>
              <select value={reviewForm.decision} onChange={(e) => setReviewForm({ ...reviewForm, decision: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="recommend">Recommend / Forward to Chairperson</option>
                <option value="request_docs">Request Additional Documents / Info</option>
                <option value="reject">Reject Application</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Recommended Amount (ETB)</label>
              <input type="number" value={reviewForm.approved_amount} onChange={(e) => setReviewForm({ ...reviewForm, approved_amount: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">3 Committee Members Names *</label>
              <input required placeholder="1. ..., 2. ..., 3. ..." value={reviewForm.committee_members_names} onChange={(e) => setReviewForm({ ...reviewForm, committee_members_names: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Committee Remarks / Requested Documents {reviewForm.decision !== 'recommend' ? '*' : ''}
              </label>
              <input required={reviewForm.decision !== 'recommend'} value={reviewForm.committee_note} onChange={(e) => setReviewForm({ ...reviewForm, committee_note: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div className="sm:col-span-2 flex gap-2">
              <button type="submit" className="px-4 py-2 bg-blue-900 text-white text-sm font-semibold rounded-lg cursor-pointer">Save Committee Decision</button>
              <button type="button" onClick={() => setReviewingLoan(null)} className="px-4 py-2 bg-slate-200 text-slate-700 text-sm font-semibold rounded-lg cursor-pointer">Cancel</button>
            </div>
          </form>
        </div>
      )}

      {/* Chairperson Authorization Box */}
      {chairLoan && (
        <div className="bg-white rounded-xl border-2 border-sky-700 shadow-md p-6">
          <h3 className="text-lg font-bold text-sky-900 mb-3">
            Chairperson Final Authorization — {chairLoan.loan_code} ({chairLoan.full_name})
          </h3>
          <form onSubmit={handleChairSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Decision *</label>
              <select value={chairForm.decision} onChange={(e) => setChairForm({ ...chairForm, decision: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="approve">Approve Loan (Forward to Accountant Disbursement)</option>
                <option value="return">Return to Loan Committee for Revision</option>
                <option value="reject">Reject Loan (Record Reason)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Chairperson Note / Reason {chairForm.decision !== 'approve' ? '*' : ''}
              </label>
              <input required={chairForm.decision !== 'approve'} placeholder="Reason or authorization note" value={chairForm.chairperson_note} onChange={(e) => setChairForm({ ...chairForm, chairperson_note: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div className="sm:col-span-2 flex gap-2">
              <button type="submit" className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold rounded-lg cursor-pointer">Submit Chairperson Decision</button>
              <button type="button" onClick={() => setChairLoan(null)} className="px-4 py-2 bg-slate-200 text-slate-700 text-sm font-semibold rounded-lg cursor-pointer">Cancel</button>
            </div>
          </form>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
          <h3 className="text-lg font-bold text-slate-800">Loan Applications, History & Outstanding Overview</h3>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold bg-white"
          >
            <option value="all">All Loans ({loans.length})</option>
            <option value="pending_committee">Pending Committee Review</option>
            <option value="committee_reviewed">Recommended (Pending Chair)</option>
            <option value="approved">Approved (Awaiting Disbursement)</option>
            <option value="disbursed">Disbursed / Outstanding</option>
            <option value="completed">Completed</option>
            <option value="rejected">Rejected</option>
            <option value="overdue">Overdue / Delayed</option>
          </select>
          {canDeleteLoans && selectedLoanIds.length > 0 && (
            <button
              type="button"
              onClick={handleDeleteSelectedLoans}
              disabled={deletingLoans}
              className="inline-flex items-center gap-2 px-3 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              <Trash2 size={15} /> Delete Selected ({selectedLoanIds.length})
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
              <tr>
                {canDeleteLoans && (
                  <th className="px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all visible loans"
                      checked={allVisibleLoansSelected}
                      onChange={(e) =>
                        setSelectedLoanIds((selected) =>
                          e.target.checked
                            ? [...new Set([...selected, ...filteredLoans.map((loan) => Number(loan.id))])]
                            : selected.filter(
                                (id) => !filteredLoans.some((loan) => Number(loan.id) === id)
                              )
                        )
                      }
                    />
                  </th>
                )}
                <th className="px-3 py-3">Code</th>
                <th className="px-3 py-3">Applicant</th>
                <th className="px-3 py-3">Type / Term</th>
                <th className="px-3 py-3">Requested</th>
                <th className="px-3 py-3">Monthly PMT</th>
                <th className="px-3 py-3">Remaining</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredLoans.length === 0 && (
                <tr>
                  <td colSpan={canDeleteLoans ? 9 : 8} className="px-4 py-6 text-center text-slate-400">No loans match this filter.</td>
                </tr>
              )}
              {filteredLoans.map((l) => (
                <tr key={l.id}>
                  {canDeleteLoans && (
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Select loan ${l.loan_code}`}
                        checked={selectedLoanIds.includes(Number(l.id))}
                        onChange={(e) =>
                          setSelectedLoanIds((selected) =>
                            e.target.checked
                              ? [...new Set([...selected, Number(l.id)])]
                              : selected.filter((id) => id !== Number(l.id))
                          )
                        }
                      />
                    </td>
                  )}
                  <td className="px-3 py-3 font-semibold">{l.loan_code}</td>
                  <td className="px-3 py-3">{l.full_name || user.full_name}</td>
                  <td className="px-3 py-3 text-xs">
                    {l.loan_type === 'interest_free_service_10' ? `Interest-Free (${l.service_charge_rate}%)` : `${l.annual_interest_rate}% Interest`} • {l.term_months}m
                  </td>
                  <td className="px-3 py-3 font-medium">{l.requested_amount.toLocaleString()} ETB</td>
                  <td className="px-3 py-3">{l.monthly_installment.toLocaleString()} ETB</td>
                  <td className="px-3 py-3 font-semibold text-blue-900">{l.remaining_balance.toLocaleString()} ETB</td>
                  <td className="px-3 py-3">
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-800">{l.status}</span>
                    {l.committee_request_docs && <span className="block text-[11px] text-amber-700 mt-0.5">Docs requested</span>}
                    {l.overdue_count > 0 && <span className="block text-[11px] font-bold text-red-600 mt-0.5">{l.overdue_count} Overdue</span>}
                  </td>
                  <td className="px-3 py-3 space-x-1.5 whitespace-nowrap">
                    <button onClick={() => handleViewDetails(l.id)} className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-slate-100 hover:bg-slate-200 cursor-pointer">
                      <Eye size={13} /> Details & Schedule
                    </button>

                    {isCommittee && l.status === 'pending_committee' && (
                      <button
                        onClick={() => {
                          setReviewingLoan(l);
                          setReviewForm({ decision: 'recommend', approved_amount: String(l.requested_amount), committee_note: '', committee_members_names: '' });
                        }}
                        className="px-2 py-1 text-xs rounded bg-blue-900 text-white cursor-pointer"
                      >
                        Review
                      </button>
                    )}

                    {isChairperson && l.status === 'committee_reviewed' && (
                      <button
                        onClick={() => {
                          setChairLoan(l);
                          setChairForm({ decision: 'approve', chairperson_note: '' });
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-sky-600 text-white cursor-pointer"
                      >
                        <CheckCircle size={13} /> Decide
                      </button>
                    )}

                    {isAccountant && l.status === 'approved' && (
                      <button onClick={() => handleDisburse(l.id)} className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-sky-600 hover:bg-sky-700 text-white cursor-pointer">
                        <Send size={13} /> Disburse
                      </button>
                    )}

                    {isAccountant && l.status === 'disbursed' && (
                      <button onClick={() => handleRepay(l.id)} className="px-2 py-1 text-xs rounded bg-sky-600 hover:bg-sky-700 text-white cursor-pointer">
                        Record Installment
                      </button>
                    )}

                    {canFollowup && l.status === 'disbursed' && (
                      <button onClick={() => handleFollowup(l)} className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-amber-100 text-amber-900 cursor-pointer">
                        <MessageSquareWarning size={13} /> Follow-up
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {selectedLoanDetail && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <div>
              <h3 className="text-lg font-bold text-slate-800">
                Loan Agreement & Schedule — {selectedLoanDetail.loan.loan_code} ({selectedLoanDetail.loan.full_name})
              </h3>
              <p className="text-xs text-slate-500">
                Requested: {selectedLoanDetail.loan.requested_amount.toLocaleString()} ETB |
                Monthly Payment: {selectedLoanDetail.loan.monthly_installment.toLocaleString()} ETB |
                Total Payable: {selectedLoanDetail.loan.total_payable.toLocaleString()} ETB |
                Status: <strong>{selectedLoanDetail.loan.status}</strong>
                {selectedLoanDetail.loan.disbursement_ref && ` | CBE Ref: ${selectedLoanDetail.loan.disbursement_ref}`}
              </p>
            </div>
            <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded-lg cursor-pointer">
              <Printer size={14} /> Print Schedule / Contract
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs">
            <div><strong>Purpose:</strong> {selectedLoanDetail.loan.purpose}</div>
            <div><strong>Collateral:</strong> {selectedLoanDetail.loan.collateral_type}</div>
            <div><strong>Own Capital / Extra Needed:</strong> {selectedLoanDetail.loan.covered_by_own_capital.toLocaleString()} / {selectedLoanDetail.loan.extra_guaranteed_amount.toLocaleString()} ETB</div>
            <div><strong>Existing Debts:</strong> {selectedLoanDetail.loan.existing_debts_note || 'None'}</div>
            <div><strong>Spouse (ባል/ሚስት):</strong> {selectedLoanDetail.loan.spouse_name || '-'}</div>
            <div>
              <strong>Witnesses (እማኞች):</strong>{' '}
              {[selectedLoanDetail.loan.witness_1, selectedLoanDetail.loan.witness_2, selectedLoanDetail.loan.witness_3].filter(Boolean).join(', ') || '-'}
            </div>
            {selectedLoanDetail.loan.committee_members_names && (
              <div className="sm:col-span-3 text-blue-900">
                <strong>Committee ({selectedLoanDetail.loan.reviewed_by_name || 'Reviewed'}):</strong> {selectedLoanDetail.loan.committee_members_names}{' '}
                {selectedLoanDetail.loan.committee_note && `— Note: ${selectedLoanDetail.loan.committee_note}`}
              </div>
            )}
            {selectedLoanDetail.loan.committee_request_docs && (
              <div className="sm:col-span-3 text-amber-800">
                <strong>Requested Additional Docs:</strong> {selectedLoanDetail.loan.committee_request_docs}
              </div>
            )}
            {selectedLoanDetail.loan.chairperson_note && (
              <div className="sm:col-span-3 text-sky-900">
                <strong>Chairperson ({selectedLoanDetail.loan.approved_by_name || 'Decision'}):</strong> {selectedLoanDetail.loan.chairperson_note}
              </div>
            )}
            {selectedLoanDetail.loan.followup_note && (
              <div className="sm:col-span-3 text-amber-900">
                <strong>Follow-up Note:</strong> {selectedLoanDetail.loan.followup_note}
              </div>
            )}
          </div>

          {selectedLoanDetail.guarantors.length > 0 && (
            <div className="p-3 rounded-lg bg-blue-50/50 border border-blue-200 text-xs space-y-1">
              <strong>Guarantors (ዋሶች):</strong>
              {selectedLoanDetail.guarantors.map((g) => (
                <div key={g.id}>
                  • {g.guarantor_name} | Job: {g.guarantor_job || '-'} | Phone: {g.guarantor_phone || '-'} | Salary: {g.guarantor_salary?.toLocaleString() || 0} ETB | Spouse: {g.guarantor_spouse_name || '-'}
                </div>
              ))}
            </div>
          )}

          {selectedLoanDetail.schedule.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500 bg-slate-50 rounded-lg">
              Repayment schedule will be generated once approved by Chairperson and disbursed by Accountant.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs sm:text-sm text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-xs sticky top-0">
                  <tr>
                    <th className="px-3 py-2">NO</th>
                    <th className="px-3 py-2">Due Date</th>
                    <th className="px-3 py-2">Beginning Bal.</th>
                    <th className="px-3 py-2">Principal</th>
                    <th className="px-3 py-2">Interest / Fee</th>
                    <th className="px-3 py-2">Total Payment</th>
                    <th className="px-3 py-2">Ending Bal.</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {selectedLoanDetail.schedule.map((row) => (
                    <tr key={row.id} className={row.is_paid ? 'bg-sky-50/50' : ''}>
                      <td className="px-3 py-2 font-medium">{row.installment_no}</td>
                      <td className="px-3 py-2">{row.due_date}</td>
                      <td className="px-3 py-2">{row.beginning_balance.toLocaleString()}</td>
                      <td className="px-3 py-2">{row.principal_amount.toLocaleString()}</td>
                      <td className="px-3 py-2">{row.interest_amount.toLocaleString()}</td>
                      <td className="px-3 py-2 font-semibold">{row.total_payment.toLocaleString()}</td>
                      <td className="px-3 py-2 font-bold text-blue-900">{row.ending_balance.toLocaleString()}</td>
                      <td className="px-3 py-2">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${row.is_paid ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'}`}>
                          {row.is_paid ? 'Paid' : 'Unpaid'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}