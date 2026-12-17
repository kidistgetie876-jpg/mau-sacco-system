import { useCallback, useEffect, useState } from 'react';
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

<<<<<<< HEAD
=======
const scheduleAmountFormatter = new Intl.NumberFormat('en-ET', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatScheduleAmount(amount) {
  return scheduleAmountFormatter.format(Number(amount));
}

function getServiceChargeMonthlyInstallment(principal, serviceChargeRate, termMonths) {
  const serviceChargeTotal = Number((principal * serviceChargeRate / 100).toFixed(2));
  const totalPayableCents = Math.round((principal + serviceChargeTotal) * 100);
  return Math.round(totalPayableCents / termMonths) / 100;
}

function getServiceChargeEstimate(principal, serviceChargeRate, termMonths) {
  const totalServiceCharge = Number((principal * serviceChargeRate / 100).toFixed(2));
  const principalCents = Math.round(principal * 100);
  const serviceChargeCents = Math.round(totalServiceCharge * 100);
  const monthlyPrincipalCents = Math.floor(principalCents / termMonths);
  const monthlyChargeCents = Math.floor(serviceChargeCents / termMonths);
  let maxMonthlyInstallment = 0;
  for (let installment = 1; installment <= termMonths; installment++) {
    const principalPart = installment === termMonths
      ? principalCents - monthlyPrincipalCents * (termMonths - 1)
      : monthlyPrincipalCents;
    const charge = installment === termMonths
      ? serviceChargeCents - monthlyChargeCents * (termMonths - 1)
      : monthlyChargeCents;
    maxMonthlyInstallment = Math.max(maxMonthlyInstallment, (principalPart + charge) / 100);
  }
  return {
    monthlyInstallment: getServiceChargeMonthlyInstallment(principal, serviceChargeRate, termMonths),
    maxMonthlyInstallment,
    totalPayable: Number((principal + totalServiceCharge).toFixed(2)),
  };
}

function getLocalISODate(date = new Date()) {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
}

function getLoanInterestEstimate(principal, annualRate, termMonths) {
  const principalCents = Math.round(principal * 100);
  const monthlyPrincipalCents = Math.floor(principalCents / termMonths);
  const days = 30;
  let balanceCents = principalCents;
  let cumulativeInterest = 0;
  let totalPayable = 0;
  let maxMonthlyInstallment = 0;

  for (let installment = 1; installment <= termMonths; installment++) {
    const interest = Number((
      balanceCents / 100 * (annualRate / 100) * days / 360
    ).toFixed(2));
    const principalPart = installment === termMonths
      ? balanceCents
      : monthlyPrincipalCents;
    const payment = Number((principalPart / 100 + interest).toFixed(2));
    cumulativeInterest = Number((cumulativeInterest + interest).toFixed(2));
    totalPayable += payment;
    maxMonthlyInstallment = Math.max(maxMonthlyInstallment, payment);
    balanceCents -= principalPart;
  }

  return {
    monthlyInstallment: Math.round(Math.round(totalPayable * 100) / termMonths) / 100,
    maxMonthlyInstallment,
    totalPayable: Number(totalPayable.toFixed(2)),
    totalInterest: cumulativeInterest,
  };
}

>>>>>>> 4ab1f7b (Update feature by Genanew)
function getCompletedMembershipMonths(joinedAt, currentDate = new Date()) {
  const joinedDate = new Date(joinedAt);
  if (Number.isNaN(joinedDate.getTime()) || Number.isNaN(currentDate.getTime())) return null;

  const anniversaryDay = Math.min(
    joinedDate.getUTCDate(),
    new Date(Date.UTC(currentDate.getUTCFullYear(), currentDate.getUTCMonth() + 1, 0)).getUTCDate()
  );
  return (
    (currentDate.getUTCFullYear() - joinedDate.getUTCFullYear()) * 12 +
    currentDate.getUTCMonth() - joinedDate.getUTCMonth() -
    (currentDate.getUTCDate() < anniversaryDay ? 1 : 0)
  );
}

export default function LoansPage({ user, memberProfile, membersList, settings = [], onRefresh, onNotify }) {
  const { t, language } = useLanguage();
  const [policySettings, setPolicySettings] = useState(settings);
  const [loans, setLoans] = useState([]);
  const [schedulePreview, setSchedulePreview] = useState(null);
  const [schedulePreviewLoading, setSchedulePreviewLoading] = useState(false);
  const [schedulePreviewError, setSchedulePreviewError] = useState('');
  const [loanAuthorization, setLoanAuthorization] = useState(null);
  const [loanAuthorizationLoading, setLoanAuthorizationLoading] = useState(true);
  const [loanAuthorizationSaving, setLoanAuthorizationSaving] = useState(false);
  const [loanAuthorizationReason, setLoanAuthorizationReason] = useState('');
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
    committee_meeting_date: getLocalISODate(),
  });

  const isMember = user.role === 'member';
  const canApply = isMember;
  const isCommittee = user.role === 'loan_committee';
  const isChairperson = user.role === 'chairperson';
  const canManageLoanAuthorization = isChairperson;
  const canDeleteLoans = isChairperson;
  const isFinanceWorker = ['accountant', 'finance'].includes(user.role);
  const canFollowup = isCommittee;

  const localizeLoanMessage = useCallback((message) => {
    if (!message || language !== 'am') return message;
    const termMatch = message.match(/Loan term must be between (\d+) and (\d+) months\./);
    if (termMatch) return t('Loan term must be between {{min}} and {{max}} months.', { min: termMatch[1], max: termMatch[2] });
    const amountMatch = message.match(/Requested amount exceeds maximum eligible limit of (.+) ETB\./);
    if (amountMatch) return t('Requested amount exceeds maximum eligible limit of {{amount}} ETB.', { amount: amountMatch[1] });
    const salaryMatch = message.match(/Estimated monthly installment exceeds the configured salary limit of (.+)% \((.+) ETB\)\./);
    if (salaryMatch) return t('Estimated monthly installment exceeds the configured salary limit of {{percent}}% ({{amount}} ETB).', { percent: salaryMatch[1], amount: salaryMatch[2] });
    const recommendedSalaryMatch = message.match(/Recommended installment exceeds the configured salary limit of (.+)% \((.+) ETB\)\./);
    if (recommendedSalaryMatch) return t('Recommended installment exceeds the configured salary limit of {{percent}}% ({{amount}} ETB).', { percent: recommendedSalaryMatch[1], amount: recommendedSalaryMatch[2] });
    const membershipMatch = message.match(/Member must complete at least (\d+) months of membership before borrowing\./);
    if (membershipMatch) return t('Member must complete at least {{months}} months of membership before borrowing.', { months: membershipMatch[1] });
<<<<<<< HEAD
=======
    const savingTenureMatch = message.match(/Member must complete at least (\d+) months of saving before a loan can be recommended\./);
    if (savingTenureMatch) return t('Member must complete at least {{months}} months of saving before a loan can be recommended.', { months: savingTenureMatch[1] });
>>>>>>> 4ab1f7b (Update feature by Genanew)
    const deletedMatch = message.match(/Permanently delete (\d+) selected loan record\(s\) and their schedules\/guarantors\?/);
    if (deletedMatch) return t('Permanently delete {{count}} selected loan record(s) and their schedules/guarantors?', { count: deletedMatch[1] });
    const bulkDeleteMatch = message.match(/^(\d+) loan\(s\) deleted successfully\.$/);
    if (bulkDeleteMatch) return t('{{count}} loan(s) deleted successfully.', { count: bulkDeleteMatch[1] });
    const installmentMatch = message.match(/Installment #(\d+) recorded\./);
    if (installmentMatch) return t('Installment #{{number}} recorded.', { number: installmentMatch[1] });
    const applicationClosedMatch = message.match(/^Loan applications are closed\./);
    if (applicationClosedMatch) return t('Loan applications are closed by the Chairperson.');
    const extraCollateralMatch = message.match(/Extra collateral\/guarantor is required for (.+) ETB above own capital\./);
    if (extraCollateralMatch) return t('Extra collateral/guarantor is required for {{amount}} ETB above own capital.', { amount: extraCollateralMatch[1] });
    const preferenceMatch = message.match(/Members with an Interest-Free preference cannot apply for the (.+)% interest loan\./);
    if (preferenceMatch) return t('Members with an Interest-Free preference cannot apply for the {{rate}}% interest loan.', { rate: preferenceMatch[1] });
    const activeLimitMatch = message.match(/Member has reached the configured limit of (\d+) active or pending loan\(s\)\./);
    if (activeLimitMatch) return t('You have reached the maximum of {{count}} active or pending loan(s) allowed by policy.', { count: activeLimitMatch[1] });
    const guarantorLimitMatch = message.match(/No more than (\d+) guarantor\(s\) may be submitted under current policy\./);
    if (guarantorLimitMatch) return t('No more than {{count}} guarantor(s) may be submitted under current policy.', { count: guarantorLimitMatch[1] });
    const guarantorRequiredMatch = message.match(/Please provide at least 1 guarantor \(up to (\d+)\)\./);
    if (guarantorRequiredMatch) return t('Please provide at least 1 guarantor (up to {{count}}).', { count: guarantorRequiredMatch[1] });
    if (message === 'Loan term is outside the current policy range.') return t(message);
    if (message === 'Approved amount exceeds the current eligible loan limit.') return t(message);
    if (message === 'This loan type is disabled in current policy settings.') return t(message);
    return t(message);
  }, [language, t]);

  const getSettingNum = (key) => {
    const found = policySettings.find((s) => s.setting_key === key);
    return found && String(found.setting_value).trim() !== ''
      ? Number(found.setting_value)
      : Number.NaN;
  };
  const getLoanStatusLabel = (status) => {
    const labels = {
      pending_committee: 'Pending',
      committee_reviewed: 'Committee Recommended',
      approved: 'Approved',
      rejected: 'Rejected',
      disbursed: 'Disbursed',
      completed: 'Completed',
      defaulted: 'Defaulted',
    };
    return t(labels[status] || status);
  };

  const minTerm = getSettingNum('min_loan_months');
  const maxTerm = getSettingNum('max_loan_months');
  const minMembershipMonths = getSettingNum('min_membership_months_for_loan');
  const multiplier = getSettingNum('loan_multiplier');
  const maxCap = getSettingNum('max_loan_cap');
  const annualRate = getSettingNum('loan_interest_rate');
  const serviceCharge = getSettingNum('interest_free_service_charge');
  const salaryLimitPercent = getSettingNum('loan_salary_deduction_limit_percent');
  const maxActiveLoans = getSettingNum('max_active_loans_per_member');
  const maxGuarantors = getSettingNum('max_loan_guarantors');
<<<<<<< HEAD
=======
  const minSavingMonths = getSettingNum('min_saving_months');
>>>>>>> 4ab1f7b (Update feature by Genanew)
  const interest15LoanEnabled = getSettingNum('enable_interest_15_loan') === 1;
  const interestFreeLoanEnabled = getSettingNum('enable_interest_free_loan') === 1;
  const loanSettingsReady = [
    minTerm,
    maxTerm,
    minMembershipMonths,
    multiplier,
    maxCap,
    annualRate,
    serviceCharge,
    salaryLimitPercent,
    maxActiveLoans,
    maxGuarantors,
<<<<<<< HEAD
  ].every(Number.isFinite) && minTerm >= 1 && maxTerm >= minTerm &&
    Number.isSafeInteger(minTerm) && Number.isSafeInteger(maxTerm) &&
    minMembershipMonths >= 0 && Number.isSafeInteger(minMembershipMonths) &&
=======
    minSavingMonths,
  ].every(Number.isFinite) && minTerm >= 1 && maxTerm >= minTerm &&
    Number.isSafeInteger(minTerm) && Number.isSafeInteger(maxTerm) &&
    minMembershipMonths >= 0 && Number.isSafeInteger(minMembershipMonths) &&
    minSavingMonths >= 0 && Number.isSafeInteger(minSavingMonths) &&
>>>>>>> 4ab1f7b (Update feature by Genanew)
    multiplier > 0 && maxCap > 0 && annualRate >= 0 && serviceCharge >= 0 &&
    salaryLimitPercent >= 0 && salaryLimitPercent <= 100 &&
    maxActiveLoans >= 0 && Number.isSafeInteger(maxActiveLoans) &&
    maxGuarantors >= 0 && Number.isSafeInteger(maxGuarantors);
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
    declaration_no_other_active_loan: false,
    declaration_proper_use: false,
  });
  const [guarantors, setGuarantors] = useState([]);

  const loadLoans = useCallback(async () => {
    try {
      const res = await api.get('/loans');
      setLoans(res.data);
    } catch (err) {
      onNotify('error', localizeLoanMessage(err.response?.data?.error || 'Failed to load loans.'));
    }
  }, [localizeLoanMessage, onNotify]);

  useEffect(() => {
    loadLoans();
    const intervalId = window.setInterval(loadLoans, 30000);
    window.addEventListener('focus', loadLoans);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', loadLoans);
    };
  }, [loadLoans, user?.id]);

  useEffect(() => {
    setPolicySettings(settings);
  }, [settings]);

  useEffect(() => {
    let active = true;
    const refreshPolicySettings = async () => {
      try {
<<<<<<< HEAD
        const response = await api.get('/settings', { cache: 'no-store' });
=======
        const response = await api.get('/policy-settings', { cache: 'no-store' });
>>>>>>> 4ab1f7b (Update feature by Genanew)
        if (active && Array.isArray(response.data)) setPolicySettings(response.data);
      } catch (error) {
        if (active) {
          onNotify('error', t(error.response?.data?.error || 'Failed to load current loan policy settings.'));
        }
      }
    };
    void refreshPolicySettings();
    const intervalId = window.setInterval(refreshPolicySettings, 60000);
    window.addEventListener('focus', refreshPolicySettings);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshPolicySettings);
    };
  }, [onNotify, t]);

  useEffect(() => {
    if (!canApply && !canManageLoanAuthorization) return undefined;
    let active = true;
    const loadLoanAuthorization = async () => {
      try {
        const response = await api.get('/savings/loan-authorization', { cache: 'no-store' });
        if (active) setLoanAuthorization(response.data || null);
      } catch (error) {
        if (active) {
          setLoanAuthorization({
            active: false,
            available: false,
            reason_code: error.response?.data?.code || 'authorization_unavailable',
          });
          onNotify('error', t(error.response?.data?.error || 'Could not load LOAN authorization.'));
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
  }, [canApply, canManageLoanAuthorization, onNotify, t]);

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
    ? Number(activeMember.regular_saving_balance || 0) + Number(activeMember.share_balance || 0)
    : 0;
  const shareCount = Number(activeMember?.share_count || 0);
  const maxEligible = loanSettingsReady ? Math.min(ownCapital * multiplier, maxCap) : 0;
  const completedMembershipMonths = activeMember
    ? getCompletedMembershipMonths(activeMember.joined_at)
    : null;
  const membershipRequirementBlocked = Boolean(activeMember) &&
    (completedMembershipMonths == null || completedMembershipMonths < minMembershipMonths);
  const memberStatusBlocked = Boolean(activeMember) && activeMember.status !== 'active';
  const activeLoanCount = loans.filter((loan) =>
    ['pending_committee', 'committee_reviewed', 'approved', 'disbursed'].includes(loan.status)
  ).length;
  const activeLoanLimitReached = isMember && loanSettingsReady && activeLoanCount >= maxActiveLoans;

  const reqAmt = Number(form.requested_amount || 0);
  const months = Number(form.term_months || minTerm);
  const previewStartDate = new Date().toISOString().slice(0, 10);
  let estMonthly = 0;
  let estMaxMonthly = 0;
  let estTotal = 0;
  if (reqAmt > 0 && loanSettingsReady && months >= minTerm) {
    if (form.loan_type === 'interest_free_service_10') {
      const estimate = getServiceChargeEstimate(reqAmt, serviceCharge, months);
      estMonthly = estimate.monthlyInstallment;
      estMaxMonthly = estimate.maxMonthlyInstallment;
      estTotal = estimate.totalPayable;
    } else {
      const estimate = getLoanInterestEstimate(reqAmt, annualRate, months);
      estMonthly = estimate.monthlyInstallment;
      estMaxMonthly = estimate.maxMonthlyInstallment;
      estTotal = estimate.totalPayable;
    }
  }
  const extraNeeded = Math.max(0, reqAmt - ownCapital);
  const salaryInstallmentLimit = Number.isFinite(salaryLimitPercent)
    ? (Number(activeMember?.monthly_salary) || 0) * salaryLimitPercent / 100
    : 0;
<<<<<<< HEAD
=======
  const reviewOwnCapital = reviewingLoan
    ? Number(reviewingLoan.regular_saving_balance || 0) + Number(reviewingLoan.share_balance || 0)
    : 0;
  const reviewMaxEligible = loanSettingsReady
    ? Math.min(reviewOwnCapital * multiplier, maxCap)
    : 0;
  const reviewMembershipMonths = reviewingLoan
    ? getCompletedMembershipMonths(reviewingLoan.joined_at)
    : null;
  const reviewSalaryLimit = reviewingLoan && Number.isFinite(salaryLimitPercent)
    ? Number(reviewingLoan.monthly_salary || 0) * salaryLimitPercent / 100
    : 0;
  const reviewAmount = Number(reviewForm.approved_amount || reviewingLoan?.requested_amount || 0);
  const reviewMonths = Number(reviewingLoan?.term_months || 0);
  const reviewEstimate = loanSettingsReady &&
    Number.isSafeInteger(reviewMonths) &&
    reviewAmount > 0 &&
    reviewMonths > 0
    ? reviewingLoan?.loan_type === 'interest_free_service_10'
      ? getServiceChargeEstimate(reviewAmount, serviceCharge, reviewMonths)
      : getLoanInterestEstimate(
        reviewAmount,
        annualRate,
        reviewMonths
      )
    : { monthlyInstallment: 0, maxMonthlyInstallment: 0, totalPayable: 0 };
  const reviewMonthlyInstallment = reviewEstimate.maxMonthlyInstallment;
  const reviewSalaryCapacityExceeded = reviewEstimate.maxMonthlyInstallment > reviewSalaryLimit;
  const reviewTenureEligible = reviewMembershipMonths != null &&
    reviewMembershipMonths >= minMembershipMonths;
  const reviewSavingTenureEligible = Number.isSafeInteger(reviewingLoan?.saving_months) &&
    Number.isSafeInteger(minSavingMonths) &&
    reviewingLoan.saving_months >= minSavingMonths;
  const reviewMemberEligible = reviewingLoan?.member_status === 'active';
  const reviewTermEligible = reviewingLoan &&
    reviewingLoan.term_months >= minTerm &&
    reviewingLoan.term_months <= maxTerm;
  const reviewRecommendationBlocked = !loanSettingsReady ||
    !reviewMemberEligible ||
    !reviewTenureEligible ||
    !reviewSavingTenureEligible ||
    !reviewTermEligible ||
    !(reviewAmount > 0) ||
    reviewAmount > Number(reviewingLoan?.requested_amount || 0) ||
    reviewAmount > reviewMaxEligible ||
    reviewSalaryCapacityExceeded;

>>>>>>> 4ab1f7b (Update feature by Genanew)
  useEffect(() => {
    if (
      !canApply ||
      !loanSettingsReady ||
      !(reqAmt > 0) ||
      !Number.isSafeInteger(months) ||
      months < minTerm ||
      months > maxTerm
    ) {
      setSchedulePreview(null);
      setSchedulePreviewLoading(false);
      setSchedulePreviewError('');
      return undefined;
    }

    let active = true;
    setSchedulePreview(null);
    setSchedulePreviewError('');
    setSchedulePreviewLoading(true);
    const timerId = window.setTimeout(async () => {
      try {
        const response = await api.post('/loans/preview', {
          loan_type: form.loan_type,
          requested_amount: reqAmt,
          term_months: months,
<<<<<<< HEAD
=======
          start_date: previewStartDate,
>>>>>>> 4ab1f7b (Update feature by Genanew)
        });
        if (active) setSchedulePreview(response.data);
      } catch {
        if (active) {
          setSchedulePreview(null);
          setSchedulePreviewError(t('Could not generate the repayment preview.'));
        }
      } finally {
        if (active) setSchedulePreviewLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timerId);
    };
  }, [
    annualRate,
    canApply,
    form.loan_type,
    loanSettingsReady,
    maxEligible,
    maxTerm,
    minTerm,
    months,
    reqAmt,
    serviceCharge,
<<<<<<< HEAD
=======
    ownCapital,
    previewStartDate,
>>>>>>> 4ab1f7b (Update feature by Genanew)
    t,
  ]);

  const quotedMonthlyInstallment = schedulePreview?.monthlyInstallment ?? estMonthly;
<<<<<<< HEAD
  const quotedTotalPayable = schedulePreview?.totalPayable ?? estTotal;
  const salaryCapacityExceeded = reqAmt > 0 && quotedMonthlyInstallment > salaryInstallmentLimit;
=======
  const quotedMaxMonthlyInstallment = schedulePreview?.maxMonthlyInstallment ?? estMaxMonthly;
  const quotedTotalPayable = schedulePreview?.totalPayable ?? estTotal;
  const quotedPolicyRate = schedulePreview?.applicableRate ??
    (form.loan_type === 'interest_free_service_10' ? serviceCharge : annualRate);
  const salaryCapacityExceeded = reqAmt > 0 && quotedMaxMonthlyInstallment > salaryInstallmentLimit;
>>>>>>> 4ab1f7b (Update feature by Genanew)

  const handleAddGuarantor = () => {
    if (guarantors.length >= maxGuarantors) return;
    setGuarantors([...guarantors, { ...emptyGuarantor }]);
  };

  const handleApply = async (e) => {
    e.preventDefault();
    if (!loanAuthorization?.active) {
      onNotify('error', t('Loan applications are closed by the Chairperson.'));
      return;
    }
    if (!loanSettingsReady) {
      onNotify('error', t('Loan parameters are not fully configured. Ask the administrator to complete system settings.'));
      return;
    }
    if (!enabledLoanTypes.includes(form.loan_type)) {
      onNotify('error', t('Select a loan type that is enabled in system settings.'));
      return;
    }
    if (activeLoanLimitReached) {
      onNotify('error', t('You have reached the maximum of {{count}} active or pending loan(s) allowed by policy.', { count: maxActiveLoans }));
      return;
    }
    if (membershipRequirementBlocked) {
      onNotify(
        'error',
        completedMembershipMonths == null
          ? t('Member join date is invalid.')
          : t('Member must complete at least {{months}} months of membership before borrowing.', { months: minMembershipMonths })
      );
      return;
    }
    if (memberStatusBlocked) {
      onNotify('error', t('Only active members can apply.'));
      return;
    }
    if (!Number.isSafeInteger(Number(form.term_months)) || Number(form.term_months) < minTerm || Number(form.term_months) > maxTerm) {
      onNotify('error', t('Loan term must be between {{min}} and {{max}} months.', { min: minTerm, max: maxTerm }));
      return;
    }
    if (!(reqAmt > 0) || reqAmt > maxEligible) {
      onNotify('error', t('Requested amount exceeds maximum eligible limit of {{amount}} ETB.', { amount: maxEligible.toLocaleString() }));
      return;
    }
    if (salaryCapacityExceeded) {
      onNotify('error', t('Estimated monthly installment exceeds the configured salary limit of {{percent}}% ({{amount}} ETB).', { percent: salaryLimitPercent, amount: salaryInstallmentLimit.toLocaleString() }));
      return;
    }
    try {
      const res = await api.post('/loans/apply', { ...form, guarantors });
      onNotify('success', t('Loan application {{code}} submitted successfully.', { code: res.data.loan_code }));
<<<<<<< HEAD
      setForm({ ...form, requested_amount: '', purpose: '', existing_debts_note: '', collateral_details: '' });
=======
      setForm({
        ...form,
        requested_amount: '',
        purpose: '',
        existing_debts_note: '',
        collateral_details: '',
        declaration_no_other_active_loan: false,
        declaration_proper_use: false,
      });
>>>>>>> 4ab1f7b (Update feature by Genanew)
      setGuarantors([]);
      loadLoans();
      onRefresh();
    } catch (err) {
      onNotify('error', localizeLoanMessage(err.response?.data?.error || 'Loan application failed.'));
    }
  };

  const handleLoanAuthorizationToggle = async () => {
    const nextStatus = loanAuthorization?.active ? 'closed' : 'open';
    const reason = loanAuthorizationReason.trim();
    if (nextStatus === 'open' && !reason) {
      onNotify('error', t('A reason is required to open LOAN applications.'));
      return;
    }

    setLoanAuthorizationSaving(true);
    try {
      const response = await api.put('/savings/loan-authorization', {
        status: nextStatus,
        reason,
      });
      setLoanAuthorization(response.data.authorization);
      setLoanAuthorizationReason('');
      onNotify('success', localizeLoanMessage(response.data.message));
    } catch (error) {
      onNotify('error', localizeLoanMessage(error.response?.data?.error || 'Could not update LOAN authorization.'));
    } finally {
      setLoanAuthorizationSaving(false);
    }
  };

  const handleViewDetails = async (loanId) => {
    try {
      const res = await api.get(`/loans/${loanId}`);
      setSelectedLoanDetail(res.data);
    } catch (err) {
      onNotify('error', localizeLoanMessage(err.response?.data?.error || 'Could not load loan details.'));
<<<<<<< HEAD
=======
    }
  };

  const handlePrintLoanAgreement = () => {
    const cleanup = () => {
      document.body.classList.remove('printing-loan-agreement');
      window.removeEventListener('afterprint', cleanup);
    };
    document.body.classList.add('printing-loan-agreement');
    window.addEventListener('afterprint', cleanup, { once: true });
    try {
      window.print();
    } finally {
      window.setTimeout(cleanup, 0);
>>>>>>> 4ab1f7b (Update feature by Genanew)
    }
  };

  const handleCommitteeSubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await api.patch(`/loans/${reviewingLoan.id}/committee-review`, reviewForm);
      onNotify('success', localizeLoanMessage(res.data.message));
      setReviewingLoan(null);
      loadLoans();
      onRefresh();
    } catch (err) {
      onNotify('error', localizeLoanMessage(err.response?.data?.error || 'Review failed.'));
    }
  };

  const handleChairSubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await api.patch(`/loans/${chairLoan.id}/chairperson-decision`, chairForm);
      onNotify('success', localizeLoanMessage(res.data.message));
      setChairLoan(null);
      loadLoans();
      onRefresh();
    } catch (err) {
      onNotify('error', localizeLoanMessage(err.response?.data?.error || 'Chairperson decision failed.'));
    }
  };

  const handleDisburse = async (loanId) => {
    const ref = window.prompt(t('Enter the actual CBE bank reference for this disbursement:'), '');
    if (ref === null) return;
    if (!ref.trim()) {
      onNotify('error', t('CBE bank reference is required before disbursement.'));
      return;
    }
    try {
      const res = await api.patch(`/loans/${loanId}/disburse`, {
        start_date: new Date().toISOString().slice(0, 10),
        disbursement_ref: ref,
      });
      onNotify('success', localizeLoanMessage(res.data.message));
      loadLoans();
      if (selectedLoanDetail?.loan.id === loanId) handleViewDetails(loanId);
      onRefresh();
    } catch (err) {
      onNotify('error', localizeLoanMessage(err.response?.data?.error || 'Disbursement failed.'));
    }
  };

  const handleRepay = async (loanId) => {
    try {
      const res = await api.post(`/loans/${loanId}/repay`, { payment_method: 'payroll_deduction' });
      onNotify('success', localizeLoanMessage(res.data.message));
      loadLoans();
      if (selectedLoanDetail?.loan.id === loanId) handleViewDetails(loanId);
      onRefresh();
    } catch (err) {
      onNotify('error', localizeLoanMessage(err.response?.data?.error || 'Repayment failed.'));
    }
  };

  const handleFollowup = async (loan) => {
    const note = window.prompt(`${t('Enter Loan Follow-up Note for')} ${loan.loan_code}:`, loan.followup_note || '');
    if (!note) return;
    try {
      const res = await api.patch(`/loans/${loan.id}/followup`, { followup_note: note });
      onNotify('success', localizeLoanMessage(res.data.message));
      loadLoans();
      if (selectedLoanDetail?.loan.id === loan.id) handleViewDetails(loan.id);
    } catch (err) {
      onNotify('error', localizeLoanMessage(err.response?.data?.error || 'Failed to save follow-up note.'));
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
    if (!window.confirm(t('Permanently delete {{count}} selected loan record(s) and their schedules/guarantors?', { count: ids.length }))) {
      return;
    }

    setDeletingLoans(true);
    try {
      const res = await api.post('/loans/bulk-delete', { ids });
      onNotify('success', localizeLoanMessage(res.data.message));
      setSelectedLoanIds([]);
      setSelectedLoanDetail(null);
      loadLoans();
      onRefresh();
    } catch (err) {
      onNotify('error', localizeLoanMessage(err.response?.data?.error || 'Failed to delete selected loans.'));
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

      {(canApply || canManageLoanAuthorization) && (
        <section className={`rounded-lg border p-4 ${loanAuthorization?.active ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900">LOAN · {t('Loan application authorization')}</h3>
            <span className={`text-xs font-bold uppercase ${loanAuthorization?.active ? 'text-emerald-800' : 'text-amber-800'}`}>
              {loanAuthorizationLoading ? t('Loading') : loanAuthorization?.active ? t('Open') : t('Closed')}
            </span>
          </div>
          {loanAuthorization?.active ? (
            <p className="mt-2 text-sm text-slate-700">
              {loanAuthorization.opened_by_name || t('System default')} · {loanAuthorization.opened_at || '—'}<br />
              {loanAuthorization.reason && <span className="font-medium">{t('Reason')}: {loanAuthorization.reason}</span>}
            </p>
          ) : (
            <p className="mt-2 text-sm text-slate-700">
              {loanAuthorizationLoading
                ? t('Checking Chairperson authorization...')
                : loanAuthorization?.reason_code === 'module_disabled'
                ? t('Loan applications are unavailable because the loan module is disabled.')
                : loanAuthorization?.reason_code === 'role_permission_disabled'
                ? t('Loan applications are unavailable because member loan access is disabled.')
                : loanAuthorization?.reason_code === 'system_lockdown'
                ? t('Loan applications are unavailable while the system is locked down.')
                : loanAuthorization?.has_authorization
                ? t('Loan applications are closed by the Chairperson.')
                : t('Loan applications are closed. There is no active LOAN authorization.')}
            </p>
          )}
          {canManageLoanAuthorization && loanAuthorization?.available && !loanAuthorizationLoading && (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              {!loanAuthorization.active && (
                <div className="min-w-64 flex-1">
                  <label htmlFor="loan-authorization-reason" className="mb-1 block text-xs font-semibold text-slate-700">
                    {t('Reason for opening LOAN applications *')}
                  </label>
                  <input
                    id="loan-authorization-reason"
                    value={loanAuthorizationReason}
                    onChange={(event) => setLoanAuthorizationReason(event.target.value)}
                    maxLength={500}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              )}
              <button
                type="button"
                onClick={handleLoanAuthorizationToggle}
                disabled={loanAuthorizationSaving || (!loanAuthorization.active && !loanAuthorizationReason.trim())}
                className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${loanAuthorization.active ? 'bg-amber-700 hover:bg-amber-800' : 'bg-emerald-700 hover:bg-emerald-800'}`}
              >
                {loanAuthorizationSaving
                  ? t('Saving...')
                  : t(loanAuthorization.active ? 'Close Loan Applications' : 'Open Loan Applications')}
              </button>
            </div>
          )}
        </section>
      )}

      {canApply && enabledLoanTypes.length > 0 && loanAuthorization?.available && loanAuthorization?.active && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-2 flex items-center gap-2">
            <Banknote size={20} className="text-blue-900" /> {t('Loan Application Form (የብድር ማመልከቻ)')}
          </h3>

          {!loanSettingsReady && (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {t('Loan parameters are not fully configured. Ask the administrator to complete system settings.')}
            </p>
          )}

          {activeMember && (
            <div className="mb-4 p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs sm:text-sm flex flex-wrap gap-4 text-blue-950">
              <span>{t('Regular Savings Balance:')} <strong>{Number(activeMember.regular_saving_balance || 0).toLocaleString()} ETB</strong></span>
              <span>{t('Non-Regular Savings Balance:')} <strong>{Number(activeMember.non_regular_saving_balance || 0).toLocaleString()} ETB</strong></span>
              <span>{t('Share Capital:')} <strong>{Number(activeMember.share_balance || 0).toLocaleString()} ETB ({shareCount.toLocaleString()} {t(shareCount === 1 ? 'share' : 'shares')})</strong></span>
              <span>{t('Monthly Saving Deduction:')} <strong>{Number(activeMember.monthly_regular_saving || 0).toLocaleString()} ETB</strong></span>
              <span>{t('Monthly Salary:')} <strong>{Number(activeMember.monthly_salary || 0).toLocaleString()} ETB</strong></span>
              <span>{t('Loan Salary Deduction Limit ({{percent}}%):', { percent: salaryLimitPercent })} <strong>{salaryInstallmentLimit.toLocaleString()} ETB/mo</strong></span>
              <span>{t('Own Capital (Saving + Share):')} <strong>{ownCapital.toLocaleString()} ETB</strong></span>
              <span>{t('Capital × Policy Multiplier ({{multiplier}}×):', { multiplier })} <strong>{(ownCapital * multiplier).toLocaleString()} ETB</strong></span>
              <span>{t('Policy Maximum Loan Cap:')} <strong>{maxCap.toLocaleString()} ETB</strong></span>
              <span>{t('Maximum Eligible Loan:')} <strong>{maxEligible.toLocaleString()} ETB</strong></span>
<<<<<<< HEAD
              <span>{t('Minimum Membership Period:')} <strong>{minMembershipMonths} {t('months')}</strong></span>
=======
              <span>{t('Minimum Saving / Membership Tenure:')} <strong>{minMembershipMonths} {t('months')}</strong></span>
>>>>>>> 4ab1f7b (Update feature by Genanew)
              {completedMembershipMonths != null && (
                <span>{t('Completed Membership Period:')} <strong>{completedMembershipMonths} {t('months')}</strong></span>
              )}
              <span className={membershipRequirementBlocked ? 'text-amber-800' : 'text-emerald-800'}>
                {t('Membership tenure status:')} <strong>{t(membershipRequirementBlocked ? 'Does not meet minimum tenure' : 'Meets minimum tenure')}</strong>
              </span>
<<<<<<< HEAD
              <span>{t('Loan Terms & Rate:')} <strong>{minTerm}–{maxTerm} {t('months')} · {annualRate}% {t('annual interest')}</strong></span>
=======
              <span>{t('Loan Terms & Rate:')} <strong>{minTerm}–{maxTerm} {t('months')} · {form.loan_type === 'interest_free_service_10' ? `${serviceCharge}% ${t('service charge')}` : `${annualRate}% ${t('annual interest')}`}</strong></span>
>>>>>>> 4ab1f7b (Update feature by Genanew)
              <span>{t('Maximum Active / Pending Loans:')} <strong>{maxActiveLoans}</strong></span>
              <span>{t('Max Monthly Installment ({{percent}}% of salary):', { percent: salaryLimitPercent })} <strong>{salaryInstallmentLimit.toLocaleString()} ETB</strong></span>
              {reqAmt > 0 && (
                <span>
<<<<<<< HEAD
                  {t('Est. Monthly Payment:')} <strong>{quotedMonthlyInstallment.toLocaleString()} ETB/mo</strong> ({t('Total')} ~{quotedTotalPayable.toLocaleString()} ETB)
=======
                  {t('Estimated Average Monthly Payment:')} <strong>{quotedMonthlyInstallment.toLocaleString()} ETB/mo</strong> · {t('Maximum Monthly Payment:')} <strong>{quotedMaxMonthlyInstallment.toLocaleString()} ETB</strong> ({t('Total')} ~{quotedTotalPayable.toLocaleString()} ETB)
>>>>>>> 4ab1f7b (Update feature by Genanew)
                </span>
              )}
            </div>
          )}

          {activeLoanLimitReached && (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {t('You have reached the maximum of {{count}} active or pending loan(s) allowed by policy.', { count: maxActiveLoans })}
            </p>
          )}

          {membershipRequirementBlocked && (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {completedMembershipMonths == null
                ? t('Member join date is invalid.')
                : t('Member must complete at least {{months}} months of membership before borrowing.', { months: minMembershipMonths })}
            </p>
          )}

          {memberStatusBlocked && (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {t('Only active members can apply.')}
            </p>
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
                  <option value="guarantor" disabled={maxGuarantors === 0}>{t('Salaried Guarantors (up to {{count}})', { count: maxGuarantors })}</option>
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
            {salaryCapacityExceeded && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                {t('Estimated monthly installment exceeds the configured salary limit of {{percent}}% ({{amount}} ETB).', { percent: salaryLimitPercent, amount: salaryInstallmentLimit.toLocaleString() })}
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-700">{t('Guarantors (up to {{count}})', { count: maxGuarantors })}</h4>
                {guarantors.length < maxGuarantors && (
                  <button type="button" onClick={handleAddGuarantor} className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded-lg cursor-pointer">
                    <Plus size={14} /> {t('Add Guarantor')}
                  </button>
                )}
              </div>

              {guarantors.map((g, idx) => (
                <div key={idx} className="p-4 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input placeholder={t('Guarantor Name *')} required value={g.guarantor_name} onChange={(e) => { const next = [...guarantors]; next[idx].guarantor_name = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <input placeholder={t('Job / Position')} value={g.guarantor_job} onChange={(e) => { const next = [...guarantors]; next[idx].guarantor_job = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <input placeholder={t('Phone')} value={g.guarantor_phone} onChange={(e) => { const next = [...guarantors]; next[idx].guarantor_phone = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <input type="number" placeholder={t('Monthly Salary (ETB)')} value={g.guarantor_salary} onChange={(e) => { const next = [...guarantors]; next[idx].guarantor_salary = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <input placeholder={t('Address (Zone/Woreda/Kebele)')} value={g.guarantor_address} onChange={(e) => { const next = [...guarantors]; next[idx].guarantor_address = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <input placeholder={t('Guarantor Spouse Name')} value={g.guarantor_spouse_name} onChange={(e) => { const next = [...guarantors]; next[idx].guarantor_spouse_name = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <input type="number" placeholder={t('Guaranteed Amount (ETB)')} value={g.guaranteed_amount} onChange={(e) => { const next = [...guarantors]; next[idx].guaranteed_amount = e.target.value; setGuarantors(next); }} className="px-3 py-1.5 border border-slate-300 rounded text-sm bg-white" />
                  <button type="button" onClick={() => setGuarantors(guarantors.filter((_, i) => i !== idx))} className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs text-red-700 bg-red-50 rounded border border-red-200 cursor-pointer">
                    <Trash2 size={14} /> {t('Remove')}
                  </button>
                </div>
              ))}
            </div>

<<<<<<< HEAD
=======
            <section className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <h4 className="text-sm font-bold text-slate-800">{t('Applicant Declarations')}</h4>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  required
                  checked={form.declaration_no_other_active_loan}
                  onChange={(event) => setForm({
                    ...form,
                    declaration_no_other_active_loan: event.target.checked,
                  })}
                  className="mt-1"
                />
                <span>{t('I declare that I have no other active loan.')}</span>
              </label>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  required
                  checked={form.declaration_proper_use}
                  onChange={(event) => setForm({
                    ...form,
                    declaration_proper_use: event.target.checked,
                  })}
                  className="mt-1"
                />
                <span>{t('I acknowledge that the loan will be used only for the purpose stated above.')}</span>
              </label>
            </section>

>>>>>>> 4ab1f7b (Update feature by Genanew)
            {schedulePreviewLoading && (
              <p className="text-sm text-slate-500">{t('Calculating repayment schedule...')}</p>
            )}
            {schedulePreviewError && (
              <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                {schedulePreviewError}
              </p>
            )}
            {schedulePreview && (
              <section className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/50 p-4">
<<<<<<< HEAD
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-blue-950">{t('Repayment Schedule Preview')}</h4>
                  <p className="text-xs text-blue-950">
                    {t('Monthly PMT')}: <strong>{schedulePreview.monthlyInstallment.toLocaleString()} ETB</strong>
                    {' · '}{t('Total Payable')}: <strong>{schedulePreview.totalPayable.toLocaleString()} ETB</strong>
                  </p>
                </div>
=======
                <h4 className="text-sm font-bold text-blue-950">{t('Repayment Schedule Preview')}</h4>
                {form.loan_type !== 'interest_free_service_10' && (
                  <p className="text-xs text-slate-600">
                    {t('Interest formula: Remaining Loan Balance × (Annual Rate ÷ 100) × 30 ÷ 360')}
                  </p>
                )}
                <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-8">
                  <div className="rounded border border-blue-100 bg-white p-2">
                    <p className="text-slate-500">{t('Loan Amount')}</p>
                    <p className="font-bold text-slate-900">{formatScheduleAmount(reqAmt)} ETB</p>
                  </div>
                  <div className="rounded border border-blue-100 bg-white p-2">
                    <p className="text-slate-500">{t('Term (Months)')}</p>
                    <p className="font-bold text-slate-900">{months}</p>
                  </div>
                  <div className="rounded border border-blue-100 bg-white p-2">
                    <p className="text-slate-500">{t(form.loan_type === 'interest_free_service_10' ? 'Service Charge Rate' : 'Interest Rate')}</p>
                    <p className="font-bold text-slate-900">
                      {quotedPolicyRate}%
                      {form.loan_type !== 'interest_free_service_10' && ` ${t('per year')}`}
                    </p>
                  </div>
                  <div className="rounded border border-blue-100 bg-white p-2">
                    <p className="text-slate-500">{t('Estimated Monthly Salary Deduction')}</p>
                    <p className="font-bold text-slate-900">{formatScheduleAmount(schedulePreview.maxMonthlyInstallment)} ETB</p>
                  </div>
                  <div className="rounded border border-blue-100 bg-white p-2">
                    <p className="text-slate-500">{t('Payoff Months')}</p>
                    <p className="font-bold text-slate-900">{months}</p>
                  </div>
                  <div className="rounded border border-blue-100 bg-white p-2">
                    <p className="text-slate-500">
                      {t(form.loan_type === 'interest_free_service_10' ? 'Total Service Charge' : 'Total Interest')}
                    </p>
                    <p className="font-bold text-slate-900">
                      {formatScheduleAmount(schedulePreview.schedule[schedulePreview.schedule.length - 1]?.cumulative_interest ?? 0)} ETB
                    </p>
                  </div>
                  <div className="rounded border border-blue-100 bg-white p-2">
                    <p className="text-slate-500">{t('Total Payable')}</p>
                    <p className="font-bold text-slate-900">{formatScheduleAmount(schedulePreview.totalPayable)} ETB</p>
                  </div>
                </div>
                <p className="text-right text-xs text-slate-500">{t('Amounts in ETB')}</p>
>>>>>>> 4ab1f7b (Update feature by Genanew)
                <div className="max-h-72 overflow-auto rounded border border-slate-200 bg-white">
                  <table className="w-full text-xs text-left">
                    <thead className="sticky top-0 bg-slate-100 text-slate-600 uppercase">
                      <tr>
<<<<<<< HEAD
                        <th className="px-2 py-2">{t('NO')}</th>
                        <th className="px-2 py-2">{t('Due Date')}</th>
                        <th className="px-2 py-2">{t('Beginning Bal.')}</th>
                        <th className="px-2 py-2">{t('Principal')}</th>
                        <th className="px-2 py-2">{t('Interest / Fee')}</th>
                        <th className="px-2 py-2">{t('Total Payment')}</th>
                        <th className="px-2 py-2">{t('Ending Bal.')}</th>
=======
                        <th className="px-2 py-2">{t('#')}</th>
                        <th className="px-2 py-2">{t('Payment Date')}</th>
                        <th className="px-2 py-2">{t('Days (30)')}</th>
                        <th className="px-2 py-2">{t('Beginning Balance')}</th>
                        <th className="px-2 py-2">{t('Principal')}</th>
                        <th className="px-2 py-2">{t(form.loan_type === 'interest_free_service_10' ? 'Service Charge' : 'Interest')}</th>
                        <th className="px-2 py-2">{t('Total Payment')}</th>
                        <th className="px-2 py-2">{t('Ending Balance')}</th>
                        <th className="px-2 py-2">{t(form.loan_type === 'interest_free_service_10' ? 'Cumulative Fee' : 'Cumulative Interest')}</th>
>>>>>>> 4ab1f7b (Update feature by Genanew)
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {schedulePreview.schedule.map((row) => (
                        <tr key={row.installment_no}>
                          <td className="px-2 py-2">{row.installment_no}</td>
                          <td className="px-2 py-2">{row.due_date}</td>
<<<<<<< HEAD
                          <td className="px-2 py-2">{row.beginning_balance.toLocaleString()}</td>
                          <td className="px-2 py-2">{row.principal_amount.toLocaleString()}</td>
                          <td className="px-2 py-2">{row.interest_amount.toLocaleString()}</td>
                          <td className="px-2 py-2 font-semibold">{row.total_payment.toLocaleString()}</td>
                          <td className="px-2 py-2">{row.ending_balance.toLocaleString()}</td>
=======
                          <td className="px-2 py-2">{row.days}</td>
                          <td className="px-2 py-2">{formatScheduleAmount(row.beginning_balance)}</td>
                          <td className="px-2 py-2">{formatScheduleAmount(row.principal_amount)}</td>
                          <td className="px-2 py-2">{formatScheduleAmount(row.interest_amount)}</td>
                          <td className="px-2 py-2 font-semibold">{formatScheduleAmount(row.total_payment)}</td>
                          <td className="px-2 py-2">{formatScheduleAmount(row.ending_balance)}</td>
                          <td className="px-2 py-2">{formatScheduleAmount(row.cumulative_interest)}</td>
>>>>>>> 4ab1f7b (Update feature by Genanew)
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <button type="submit" disabled={salaryCapacityExceeded || !loanSettingsReady || activeLoanLimitReached || membershipRequirementBlocked || memberStatusBlocked} className="px-5 py-2.5 bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
              {t('Submit Loan Application')}
            </button>
          </form>
        </div>
      )}

      {/* Loan Committee Evaluation Workbench */}
      {reviewingLoan && (
        <div className="bg-white rounded-xl border-2 border-blue-900 shadow-md p-6 space-y-4">
          <h3 className="text-lg font-bold text-blue-900">
<<<<<<< HEAD
            {t('Loan Committee Evaluation (ገጽ 22)')} — {reviewingLoan.loan_code} ({reviewingLoan.full_name})
=======
            {t('Loan Committee Decision')} — {reviewingLoan.loan_code} ({reviewingLoan.full_name})
>>>>>>> 4ab1f7b (Update feature by Genanew)
          </h3>
          {!loanSettingsReady && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {t('Current loan policy settings are incomplete; approval recommendations are disabled.')}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
            <div><strong>{t('Loan Purpose / Type:')}</strong> {reviewingLoan.purpose} · {t(reviewingLoan.loan_type === 'interest_free_service_10' ? 'Interest-Free' : 'Interest-Bearing')}</div>
            <div><strong>{t('Requested Amount / Term:')}</strong> {Number(reviewingLoan.requested_amount || 0).toLocaleString()} ETB · {reviewingLoan.term_months} {t('months')}</div>
            <div><strong>{t('Collateral')}:</strong> {t(reviewingLoan.collateral_type)} {reviewingLoan.collateral_details ? `· ${reviewingLoan.collateral_details}` : ''}</div>
            <div>
<<<<<<< HEAD
              <strong>{t('Saving + Share:')}</strong>{' '}
              {((reviewingLoan.regular_saving_balance || 0) + (reviewingLoan.share_balance || 0)).toLocaleString()} ETB
            </div>
            <div>
              <strong>{t('Max Limit ({{multiplier}}x / {{cap}}):', { multiplier, cap: maxCap.toLocaleString() })}</strong> {reviewingLoan.max_eligible_amount.toLocaleString()} ETB{' '}
              <span className="text-sky-700 font-bold">
                ({t(reviewingLoan.requested_amount <= reviewingLoan.max_eligible_amount ? 'ELIGIBLE' : 'EXCEEDS')})
              </span>
            </div>
            <div>
              <strong>{t('Salary Capacity ({{percent}}%):', { percent: salaryLimitPercent })}</strong>{' '}
              {reviewingLoan.monthly_installment.toLocaleString()} / {Math.round((reviewingLoan.monthly_salary || 0) * salaryLimitPercent / 100).toLocaleString()} ETB{' '}
              <span className={reviewingLoan.monthly_installment <= (reviewingLoan.monthly_salary || 0) * salaryLimitPercent / 100 ? 'text-sky-700 font-bold' : 'text-amber-700 font-bold'}>
                ({t(reviewingLoan.monthly_installment <= (reviewingLoan.monthly_salary || 0) * salaryLimitPercent / 100 ? 'OK' : 'HIGH RATIO')})
              </span>
            </div>
            <div>
              <strong>{t('Warnings / Debts:')}</strong> {reviewingLoan.warning_count || 0}/3 | {reviewingLoan.existing_debts_note || t('No extra debt')}
=======
              <strong>{t('Current Savings / Share Capital:')}</strong>{' '}
              {Number(reviewingLoan.regular_saving_balance || 0).toLocaleString()} / {Number(reviewingLoan.non_regular_saving_balance || 0).toLocaleString()} / {Number(reviewingLoan.share_balance || 0).toLocaleString()} ETB ({Number(reviewingLoan.share_count || 0).toLocaleString()} {t('shares')})
            </div>
            <div>
              <strong>{t('Current Eligible Limit ({{multiplier}}x / {{cap}}):', { multiplier, cap: Number(maxCap || 0).toLocaleString() })}</strong> {reviewMaxEligible.toLocaleString()} ETB{' '}
              <span className="text-sky-700 font-bold">
                ({t(reviewingLoan.requested_amount <= reviewMaxEligible ? 'ELIGIBLE' : 'EXCEEDS')})
              </span>
            </div>
            <div>
              <strong>{t('Membership Period:')}</strong>{' '}
              {reviewMembershipMonths == null ? t('Unavailable') : `${reviewMembershipMonths} ${t('months')}`} · {t('Minimum')}: {minMembershipMonths} {t('months')} · {t(reviewTenureEligible ? 'Eligible' : 'Not Eligible')}
            </div>
            <div className={reviewSavingTenureEligible ? 'rounded-md bg-emerald-50 p-2 text-emerald-800' : 'rounded-md bg-rose-50 p-2 text-rose-800'}>
              <strong>{t('Saving Tenure:')}</strong>{' '}
              {t(reviewSavingTenureEligible ? 'Met: {{actual}} / {{minimum}} months' : 'Not Met: {{actual}} / {{minimum}} months', {
                actual: reviewingLoan.saving_months ?? t('Unavailable'),
                minimum: Number.isSafeInteger(minSavingMonths) ? minSavingMonths : t('Unavailable'),
              })}
            </div>
            <div>
              <strong>{t('Current Term Policy:')}</strong> {minTerm}–{maxTerm} {t('months')} · {t(reviewTermEligible ? 'Within policy' : 'Outside policy')}
            </div>
            <div><strong>{t('Member Status:')}</strong> {t(reviewingLoan.member_status === 'active' ? 'Active' : 'Inactive')}</div>
            <div>
              <strong>{t('Salary Capacity ({{percent}}%):', { percent: salaryLimitPercent })}</strong>{' '}
              {reviewMonthlyInstallment.toLocaleString()} / {Math.round(reviewSalaryLimit).toLocaleString()} ETB{' '}
              <span className={reviewSalaryCapacityExceeded ? 'text-amber-700 font-bold' : 'text-sky-700 font-bold'}>
                ({t(reviewSalaryCapacityExceeded ? 'HIGH RATIO' : 'OK')})
              </span>
            </div>
            <div>
              <strong>{t('Warnings / Debts:')}</strong> {Number(reviewingLoan.warning_count || 0)} | {reviewingLoan.existing_debts_note || t('No extra debt')}
>>>>>>> 4ab1f7b (Update feature by Genanew)
            </div>
            <div><strong>{t('Employment / Salary:')}</strong> {reviewingLoan.job_title || reviewingLoan.department || '—'} · {Number(reviewingLoan.monthly_salary || 0).toLocaleString()} ETB</div>
            <div><strong>{t('Current Policy Rate:')}</strong> {reviewingLoan.loan_type === 'interest_free_service_10' ? `${serviceCharge}% ${t('service charge')}` : `${annualRate}% ${t('annual interest')}`}</div>
            <div><strong>{t('Applicant Declarations:')}</strong> {t('No other active loan')}: {t(reviewingLoan.declaration_no_other_active_loan ? 'Confirmed' : 'Not Confirmed')} · {t('Proper loan use')}: {t(reviewingLoan.declaration_proper_use ? 'Confirmed' : 'Not Confirmed')}</div>
          </div>

          <form onSubmit={handleCommitteeSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Committee Decision *')}</label>
              <select value={reviewForm.decision} onChange={(e) => setReviewForm({ ...reviewForm, decision: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
<<<<<<< HEAD
                <option value="recommend">{t('Recommended / Forward to Chairperson')}</option>
=======
                <option value="recommend">{t('Approved / Recommended for Chairperson Review')}</option>
>>>>>>> 4ab1f7b (Update feature by Genanew)
                <option value="request_docs">{t('Request Additional Documents / Info')}</option>
                <option value="reject">{t('Reject Application')}</option>
              </select>
            </div>
            <div>
<<<<<<< HEAD
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Recommended Amount (ETB)')}</label>
              <input type="number" value={reviewForm.approved_amount} onChange={(e) => setReviewForm({ ...reviewForm, approved_amount: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('3 Committee Members Names *')}</label>
=======
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Committee Meeting Date *')}</label>
              <input type="date" required value={reviewForm.committee_meeting_date} onChange={(e) => setReviewForm({ ...reviewForm, committee_meeting_date: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Approved / Recommended Amount (ETB)')}</label>
              <input type="number" min="0" max={Math.min(Number(reviewingLoan.requested_amount || 0), reviewMaxEligible)} disabled={!loanSettingsReady || reviewForm.decision !== 'recommend'} value={reviewForm.approved_amount} onChange={(e) => setReviewForm({ ...reviewForm, approved_amount: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-100" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Committee Member Sign-off Names *')}</label>
>>>>>>> 4ab1f7b (Update feature by Genanew)
              <input required placeholder={t('1. ..., 2. ..., 3. ...')} value={reviewForm.committee_members_names} onChange={(e) => setReviewForm({ ...reviewForm, committee_members_names: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
<<<<<<< HEAD
                {t('Committee Remarks *')}
=======
                {t('Reason / Committee Remarks *')}
>>>>>>> 4ab1f7b (Update feature by Genanew)
              </label>
              <input required value={reviewForm.committee_note} onChange={(e) => setReviewForm({ ...reviewForm, committee_note: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div className="sm:col-span-2 flex gap-2">
<<<<<<< HEAD
              <button type="submit" className="px-4 py-2 bg-blue-900 text-white text-sm font-semibold rounded-lg cursor-pointer">{t('Save Committee Decision')}</button>
=======
              <button type="submit" disabled={reviewForm.decision === 'recommend' && reviewRecommendationBlocked} className="px-4 py-2 bg-blue-900 text-white text-sm font-semibold rounded-lg cursor-pointer disabled:opacity-50">{t('Save Committee Decision')}</button>
>>>>>>> 4ab1f7b (Update feature by Genanew)
              <button type="button" onClick={() => setReviewingLoan(null)} className="px-4 py-2 bg-slate-200 text-slate-700 text-sm font-semibold rounded-lg cursor-pointer">{t('Cancel')}</button>
            </div>
          </form>
        </div>
      )}

      {/* Chairperson Authorization Box */}
      {chairLoan && (
        <div className="bg-white rounded-xl border-2 border-sky-700 shadow-md p-6">
          <h3 className="text-lg font-bold text-sky-900 mb-3">
            {t('Chairperson Final Authorization')} — {chairLoan.loan_code} ({chairLoan.full_name})
          </h3>
          <form onSubmit={handleChairSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Decision *')}</label>
              <select value={chairForm.decision} onChange={(e) => setChairForm({ ...chairForm, decision: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="approve">{t('Approve Loan (Forward to Accountant Disbursement)')}</option>
                <option value="return">{t('Return to Loan Committee for Revision')}</option>
                <option value="reject">{t('Reject Loan (Record Reason)')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t('Chairperson Note / Reason')} {chairForm.decision !== 'approve' ? '*' : ''}
              </label>
              <input required={chairForm.decision !== 'approve'} placeholder={t('Reason or authorization note')} value={chairForm.chairperson_note} onChange={(e) => setChairForm({ ...chairForm, chairperson_note: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div className="sm:col-span-2 flex gap-2">
              <button type="submit" className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold rounded-lg cursor-pointer">{t('Submit Chairperson Decision')}</button>
              <button type="button" onClick={() => setChairLoan(null)} className="px-4 py-2 bg-slate-200 text-slate-700 text-sm font-semibold rounded-lg cursor-pointer">{t('Cancel')}</button>
            </div>
          </form>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
          <h3 className="text-lg font-bold text-slate-800">{t('Loan Applications, History & Outstanding Overview')}</h3>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold bg-white"
          >
            <option value="all">{t('All Loans ({{count}})', { count: loans.length })}</option>
            <option value="pending_committee">{t('Pending')}</option>
            <option value="committee_reviewed">{t('Committee Recommended')}</option>
            <option value="approved">{t('Approved (Awaiting Disbursement)')}</option>
            <option value="disbursed">{t('Disbursed / Outstanding')}</option>
            <option value="completed">{t('Completed')}</option>
            <option value="rejected">{t('Rejected')}</option>
            <option value="overdue">{t('Overdue / Delayed')}</option>
          </select>
          {canDeleteLoans && selectedLoanIds.length > 0 && (
            <button
              type="button"
              onClick={handleDeleteSelectedLoans}
              disabled={deletingLoans}
              className="inline-flex items-center gap-2 px-3 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              <Trash2 size={15} /> {t('Delete Selected ({{count}})', { count: selectedLoanIds.length })}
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
                      aria-label={t('Select all visible loans')}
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
                <th className="px-3 py-3">{t('Code')}</th>
                <th className="px-3 py-3">{t('Applicant')}</th>
                <th className="px-3 py-3">{t('Type / Term')}</th>
                <th className="px-3 py-3">{t('Requested')}</th>
<<<<<<< HEAD
                <th className="px-3 py-3">{t('Monthly PMT')}</th>
=======
                <th className="px-3 py-3">{t('Average Monthly Payment')}</th>
>>>>>>> 4ab1f7b (Update feature by Genanew)
                <th className="px-3 py-3">{t('Remaining')}</th>
                <th className="px-3 py-3">{t('Status')}</th>
                <th className="px-3 py-3">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredLoans.length === 0 && (
                <tr>
                  <td colSpan={canDeleteLoans ? 9 : 8} className="px-4 py-6 text-center text-slate-400">{t('No loans match this filter.')}</td>
                </tr>
              )}
              {filteredLoans.map((l) => (
                <tr key={l.id}>
                  {canDeleteLoans && (
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        aria-label={`${t('Select loan')} ${l.loan_code}`}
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
                    {l.loan_type === 'interest_free_service_10' ? t('Interest-Free ({{rate}}%)', { rate: l.service_charge_rate }) : t('{{rate}}% Interest', { rate: l.annual_interest_rate })} • {l.term_months}m
                  </td>
                  <td className="px-3 py-3 font-medium">{l.requested_amount.toLocaleString()} ETB</td>
                  <td className="px-3 py-3">{l.monthly_installment.toLocaleString()} ETB</td>
                  <td className="px-3 py-3 font-semibold text-blue-900">
                    {(Number(['disbursed', 'defaulted'].includes(l.status) ? l.remaining_balance : 0) || 0).toLocaleString()} ETB
                  </td>
                  <td className="px-3 py-3">
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-800">{getLoanStatusLabel(l.status)}</span>
<<<<<<< HEAD
=======
                    {isCommittee && l.status === 'pending_committee' && (
                      <span className={`block mt-1 text-[11px] font-semibold ${Number.isSafeInteger(l.saving_months) && Number.isSafeInteger(minSavingMonths) && l.saving_months >= minSavingMonths ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {t(
                          Number.isSafeInteger(l.saving_months) && Number.isSafeInteger(minSavingMonths) && l.saving_months >= minSavingMonths
                            ? 'Met: {{actual}} / {{minimum}} months'
                            : 'Not Met: {{actual}} / {{minimum}} months',
                          {
                            actual: l.saving_months ?? t('Unavailable'),
                            minimum: Number.isSafeInteger(minSavingMonths) ? minSavingMonths : t('Unavailable'),
                          }
                        )}
                      </span>
                    )}
>>>>>>> 4ab1f7b (Update feature by Genanew)
                    {l.committee_request_docs && <span className="block text-[11px] text-amber-700 mt-0.5">{t('Docs requested')}</span>}
                    {l.overdue_count > 0 && <span className="block text-[11px] font-bold text-red-600 mt-0.5">{t('{{count}} Overdue', { count: l.overdue_count })}</span>}
                  </td>
                  <td className="px-3 py-3 space-x-1.5 whitespace-nowrap">
                    <button onClick={() => handleViewDetails(l.id)} className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-slate-100 hover:bg-slate-200 cursor-pointer">
                      <Eye size={13} /> {t('Details & Schedule')}
                    </button>

                    {isCommittee && l.status === 'pending_committee' && (
                      <button
                        onClick={() => {
                          setReviewingLoan(l);
                          setReviewForm({
                            decision: 'recommend',
                            approved_amount: String(l.requested_amount),
                            committee_note: '',
                            committee_members_names: '',
                            committee_meeting_date: getLocalISODate(),
                          });
                        }}
                        className="px-2 py-1 text-xs rounded bg-blue-900 text-white cursor-pointer"
                      >
                        {t('Review')}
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
                        <CheckCircle size={13} /> {t('Decide')}
                      </button>
                    )}

                    {isFinanceWorker && l.status === 'approved' && (
                      <button onClick={() => handleDisburse(l.id)} className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-sky-600 hover:bg-sky-700 text-white cursor-pointer">
                        <Send size={13} /> {t('Disburse')}
                      </button>
                    )}

                    {isFinanceWorker && l.status === 'disbursed' && (
                      <button onClick={() => handleRepay(l.id)} className="px-2 py-1 text-xs rounded bg-sky-600 hover:bg-sky-700 text-white cursor-pointer">
                        {t('Record Installment')}
                      </button>
                    )}

                    {canFollowup && l.status === 'disbursed' && (
                      <button onClick={() => handleFollowup(l)} className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-amber-100 text-amber-900 cursor-pointer">
                        <MessageSquareWarning size={13} /> {t('Follow-up')}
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
        <div className="loan-agreement-print-root bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <div>
              <h3 className="text-lg font-bold text-slate-800">
<<<<<<< HEAD
                {t('Loan Agreement & Schedule')} — {selectedLoanDetail.loan.loan_code} ({selectedLoanDetail.loan.full_name})
              </h3>
              <p className="text-xs text-slate-500">
                {t('Requested')}: {selectedLoanDetail.loan.requested_amount.toLocaleString()} ETB |
                {t('Monthly Payment')}: {selectedLoanDetail.loan.monthly_installment.toLocaleString()} ETB |
                {t('Total Payable')}: {selectedLoanDetail.loan.total_payable.toLocaleString()} ETB |
=======
                {t('Loan Agreement & Guarantors Summary')} — {selectedLoanDetail.loan.loan_code}
              </h3>
              <p className="text-xs text-slate-500">
                {t('Borrower')}: {selectedLoanDetail.loan.full_name} |
                {t('Loan Amount')}: {Number(selectedLoanDetail.loan.approved_amount || selectedLoanDetail.loan.requested_amount).toLocaleString()} ETB |
                {t('Term')}: {selectedLoanDetail.loan.term_months} {t('months')} |
                {t('Average Monthly Payment')}: {formatScheduleAmount(selectedLoanDetail.loan.monthly_installment)} ETB |
                {t('Total Payable')}: {formatScheduleAmount(selectedLoanDetail.loan.total_payable)} ETB |
>>>>>>> 4ab1f7b (Update feature by Genanew)
                {t('Status')}: <strong>{getLoanStatusLabel(selectedLoanDetail.loan.status)}</strong>
                {selectedLoanDetail.loan.disbursement_ref && ` | ${t('CBE Ref')}: ${selectedLoanDetail.loan.disbursement_ref}`}
              </p>
            </div>
<<<<<<< HEAD
            <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded-lg cursor-pointer">
              <Printer size={14} /> {t('Print Schedule / Contract')}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs">
=======
            {['approved', 'disbursed', 'completed', 'defaulted'].includes(selectedLoanDetail.loan.status) && (
              <button onClick={handlePrintLoanAgreement} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded-lg cursor-pointer print:hidden">
                <Printer size={14} /> {t('Print Loan Agreement & Schedule')}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs">
            <div><strong>{t('Borrower')}:</strong> {selectedLoanDetail.loan.full_name}</div>
            <div><strong>{t('Member Code')}:</strong> {selectedLoanDetail.loan.member_code || '—'}</div>
            <div><strong>{t('Job / Workplace')}:</strong> {selectedLoanDetail.loan.job_title || '—'} / {selectedLoanDetail.loan.department || '—'}</div>
            <div><strong>{t('Borrower Address')}:</strong> {[selectedLoanDetail.loan.town, selectedLoanDetail.loan.zone, selectedLoanDetail.loan.woreda, selectedLoanDetail.loan.kebele, selectedLoanDetail.loan.house_no].filter(Boolean).join(', ') || '—'}</div>
            <div><strong>{t('Phone')}:</strong> {selectedLoanDetail.loan.phone || selectedLoanDetail.loan.office_phone || '—'}</div>
            <div><strong>{t('Monthly Salary')}:</strong> {Number(selectedLoanDetail.loan.monthly_salary || 0).toLocaleString()} ETB</div>
            <div><strong>{t('Loan Amount')}:</strong> {Number(selectedLoanDetail.loan.approved_amount || selectedLoanDetail.loan.requested_amount).toLocaleString()} ETB</div>
            <div><strong>{t('Term')}:</strong> {selectedLoanDetail.loan.term_months} {t('months')}</div>
            <div><strong>{t('Committee Meeting Date')}:</strong> {selectedLoanDetail.loan.committee_meeting_date || '—'}</div>
>>>>>>> 4ab1f7b (Update feature by Genanew)
            <div><strong>{t('Purpose')}:</strong> {selectedLoanDetail.loan.purpose}</div>
            <div><strong>{t('Collateral')}:</strong> {t(selectedLoanDetail.loan.collateral_type)}</div>
            <div>
              <strong>{t(selectedLoanDetail.loan.loan_type === 'interest_free_service_10' ? 'Service Charge Rate' : 'Annual Interest Rate')}:</strong>{' '}
              {selectedLoanDetail.loan.loan_type === 'interest_free_service_10'
                ? `${selectedLoanDetail.loan.service_charge_rate}%`
                : `${selectedLoanDetail.loan.annual_interest_rate}%`}
            </div>
            {selectedLoanDetail.schedule.length > 0 && (
              <div>
<<<<<<< HEAD
                <strong>{t('Total Interest / Fee')}:</strong>{' '}
                {(selectedLoanDetail.schedule[selectedLoanDetail.schedule.length - 1]?.cumulative_interest ?? 0).toLocaleString()} ETB
=======
                <strong>{t(selectedLoanDetail.loan.loan_type === 'interest_free_service_10' ? 'Total Service Charge' : 'Total Interest')}:</strong>{' '}
                {formatScheduleAmount(selectedLoanDetail.schedule[selectedLoanDetail.schedule.length - 1]?.cumulative_interest ?? 0)} ETB
>>>>>>> 4ab1f7b (Update feature by Genanew)
              </div>
            )}
            <div><strong>{t('Own Capital / Extra Needed')}:</strong> {selectedLoanDetail.loan.covered_by_own_capital.toLocaleString()} / {selectedLoanDetail.loan.extra_guaranteed_amount.toLocaleString()} ETB</div>
            <div><strong>{t('Existing Debts')}:</strong> {selectedLoanDetail.loan.existing_debts_note || t('None')}</div>
            <div><strong>{t('Spouse (ባል/ሚስት)')}:</strong> {selectedLoanDetail.loan.spouse_name || '-'}</div>
            <div>
              <strong>{t('Witnesses (እማኞች)')}:</strong>{' '}
              {[selectedLoanDetail.loan.witness_1, selectedLoanDetail.loan.witness_2, selectedLoanDetail.loan.witness_3].filter(Boolean).join(', ') || '-'}
            </div>
            {selectedLoanDetail.loan.committee_members_names && (
              <div className="sm:col-span-3 text-blue-900">
                <strong>{t('Committee ({{name}})', { name: selectedLoanDetail.loan.reviewed_by_name || t('Reviewed') })}:</strong> {selectedLoanDetail.loan.committee_members_names}{' '}
<<<<<<< HEAD
                {selectedLoanDetail.loan.committee_note && `— ${t('Note:')} ${selectedLoanDetail.loan.committee_note}`}
=======
                {selectedLoanDetail.loan.committee_note && `— ${t('Reason / Committee Remarks')}: ${selectedLoanDetail.loan.committee_note}`}
>>>>>>> 4ab1f7b (Update feature by Genanew)
              </div>
            )}
            {selectedLoanDetail.loan.committee_request_docs && (
              <div className="sm:col-span-3 text-amber-800">
                <strong>{t('Requested Additional Docs')}:</strong> {selectedLoanDetail.loan.committee_request_docs}
              </div>
            )}
            {selectedLoanDetail.loan.chairperson_note && (
              <div className="sm:col-span-3 text-sky-900">
                <strong>{t('Chairperson ({{name}})', { name: selectedLoanDetail.loan.approved_by_name || t('Decision') })}:</strong> {selectedLoanDetail.loan.chairperson_note}
              </div>
            )}
            {selectedLoanDetail.loan.followup_note && (
              <div className="sm:col-span-3 text-amber-900">
                <strong>{t('Follow-up Note')}:</strong> {selectedLoanDetail.loan.followup_note}
              </div>
            )}
          </div>

          {selectedLoanDetail.guarantors.length > 0 && (
            <div className="p-3 rounded-lg bg-blue-50/50 border border-blue-200 text-xs space-y-1">
              <strong>{t('Guarantors (ዋሶች)')}:</strong>
              {selectedLoanDetail.guarantors.map((g) => (
                <div key={g.id}>
<<<<<<< HEAD
                  • {g.guarantor_name} | {t('Job')}: {g.guarantor_job || '-'} | {t('Phone')}: {g.guarantor_phone || '-'} | {t('Salary')}: {g.guarantor_salary?.toLocaleString() || 0} ETB | {t('Spouse')}: {g.guarantor_spouse_name || '-'}
=======
                  <p className="mt-2 font-semibold">{g.guarantor_name}</p>
                  <p>{t('Job / Workplace')}: {g.guarantor_job || '—'} / {g.guarantor_workplace || '—'} · {t('Address')}: {g.guarantor_address || '—'}</p>
                  <p>{t('Phone')}: {g.guarantor_phone || '—'} · {t('Monthly Salary')}: {Number(g.guarantor_salary || 0).toLocaleString()} ETB · {t('Guaranteed Amount')}: {Number(g.guaranteed_amount || 0).toLocaleString()} ETB</p>
                  <p>{t('Spouse')}: {g.guarantor_spouse_name || '—'}</p>
>>>>>>> 4ab1f7b (Update feature by Genanew)
                </div>
              ))}
            </div>
          )}

          {['approved', 'disbursed', 'completed', 'defaulted'].includes(selectedLoanDetail.loan.status) && (
            <section className="grid grid-cols-1 gap-5 rounded-lg border border-slate-300 p-4 text-xs sm:grid-cols-2">
              <div className="space-y-6">
                <h4 className="font-bold">{t('Borrower Sign-off')}</h4>
                <p>{t('Borrower')}: {selectedLoanDetail.loan.full_name}</p>
                <div className="border-b border-slate-500 pt-6">{t('Signature')} / {t('Date')}</div>
                <p>{t('Witnesses')}: {[selectedLoanDetail.loan.witness_1, selectedLoanDetail.loan.witness_2, selectedLoanDetail.loan.witness_3].filter(Boolean).join(', ') || '—'}</p>
              </div>
              <div className="space-y-6">
                <h4 className="font-bold">{t('SACCO / Committee Sign-off')}</h4>
                <p>{t('Committee Members')}: {selectedLoanDetail.loan.committee_members_names || '—'}</p>
                <p>{t('Committee Remarks')}: {selectedLoanDetail.loan.committee_note || '—'}</p>
                <div className="border-b border-slate-500 pt-6">{t('Authorized Signature')} / {t('Date')}</div>
              </div>
              {selectedLoanDetail.guarantors.map((guarantor) => (
                <div key={`signature-${guarantor.id}`} className="space-y-6">
                  <h4 className="font-bold">{t('Guarantor Sign-off')}: {guarantor.guarantor_name}</h4>
                  <p>{t('Guaranteed Amount')}: {Number(guarantor.guaranteed_amount || 0).toLocaleString()} ETB</p>
                  <div className="border-b border-slate-500 pt-6">{t('Signature')} / {t('Date')}</div>
                </div>
              ))}
            </section>
          )}

          {selectedLoanDetail.schedule.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500 bg-slate-50 rounded-lg">
              {t('Repayment schedule will be generated once approved by Chairperson and disbursed by Accountant/Finance.')}
            </div>
          ) : (
<<<<<<< HEAD
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs sm:text-sm text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-xs sticky top-0">
                  <tr>
                    <th className="px-3 py-2">{t('NO')}</th>
                    <th className="px-3 py-2">{t('Due Date')}</th>
                    <th className="px-3 py-2">{t('Beginning Bal.')}</th>
                    <th className="px-3 py-2">{t('Principal')}</th>
                    <th className="px-3 py-2">{t('Interest / Fee')}</th>
                    <th className="px-3 py-2">{t('Total Payment')}</th>
                    <th className="px-3 py-2">{t('Ending Bal.')}</th>
                    <th className="px-3 py-2">{t('Status')}</th>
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
                          {t(row.is_paid ? 'Paid' : 'Unpaid')}
                        </span>
                      </td>
=======
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                <div className="rounded border border-slate-200 bg-slate-50 p-2">
                  <p className="text-slate-500">{t('Estimated Monthly Salary Deduction')}</p>
                  <p className="font-bold text-slate-900">
                    {formatScheduleAmount(Math.max(...selectedLoanDetail.schedule.map((row) => Number(row.total_payment) || 0)))} ETB
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-2">
                  <p className="text-slate-500">{t('Payoff Months')}</p>
                  <p className="font-bold text-slate-900">{selectedLoanDetail.loan.term_months}</p>
                </div>
              </div>
              <div className="overflow-x-auto max-h-96">
                <table className="w-full text-xs sm:text-sm text-left">
                  <thead className="bg-slate-50 text-slate-600 uppercase text-xs sticky top-0">
                    <tr>
                      <th className="px-3 py-2">{t('#')}</th>
                      <th className="px-3 py-2">{t('Payment Date')}</th>
                      <th className="px-3 py-2">{t('Days (30)')}</th>
                      <th className="px-3 py-2">{t('Beginning Balance')}</th>
                      <th className="px-3 py-2">{t('Principal')}</th>
                      <th className="px-3 py-2">{t(selectedLoanDetail.loan.loan_type === 'interest_free_service_10' ? 'Service Charge' : 'Interest')}</th>
                      <th className="px-3 py-2">{t('Total Payment')}</th>
                      <th className="px-3 py-2">{t('Ending Balance')}</th>
                      <th className="px-3 py-2">{t(selectedLoanDetail.loan.loan_type === 'interest_free_service_10' ? 'Cumulative Fee' : 'Cumulative Interest')}</th>
                      <th className="px-3 py-2">{t('Status')}</th>
>>>>>>> 4ab1f7b (Update feature by Genanew)
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {selectedLoanDetail.schedule.map((row) => (
                      <tr key={row.id} className={row.is_paid ? 'bg-sky-50/50' : ''}>
                        <td className="px-3 py-2 font-medium">{row.installment_no}</td>
                        <td className="px-3 py-2">{row.due_date}</td>
                        <td className="px-3 py-2">{row.days ?? '—'}</td>
                        <td className="px-3 py-2">{formatScheduleAmount(row.beginning_balance)}</td>
                        <td className="px-3 py-2">{formatScheduleAmount(row.principal_amount)}</td>
                        <td className="px-3 py-2">{formatScheduleAmount(row.interest_amount)}</td>
                        <td className="px-3 py-2 font-semibold">{formatScheduleAmount(row.total_payment)}</td>
                        <td className="px-3 py-2 font-bold text-blue-900">{formatScheduleAmount(row.ending_balance)}</td>
                        <td className="px-3 py-2">{formatScheduleAmount(Number(row.cumulative_interest || 0))}</td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${row.is_paid ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'}`}>
                            {t(row.is_paid ? 'Paid' : 'Unpaid')}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}