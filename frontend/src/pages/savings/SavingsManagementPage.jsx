import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '../../api/client';
import OfficialBankAccount from '../../components/OfficialBankAccount';
import OfficialReceipt from '../../components/OfficialReceipt';
import MemberSearchSelect from '../../components/MemberSearchSelect';
import { CALENDAR_MONTHS, getCurrentCalendarPeriod } from '../../utils/calendar';
import {
  subscribeToSavingInterestPeriodChanges,
} from '../../utils/savingInterestPeriods';
import { useLanguage } from '../../i18n/useLanguage';

export default function SavingsManagementPage({ user, memberProfile, membersList, settings = [], onRefresh, onNotify }) {
  const { t } = useLanguage();
  const isMember = user.role === 'member';
  const canRunInterest = user.role === 'accountant';
  const savingRate = settings.find((s) => s.setting_key === 'saving_interest_rate')?.setting_value ?? '';
  const loanRate = settings.find((s) => s.setting_key === 'loan_interest_rate')?.setting_value ?? '';
  const interestFreeRate =
    settings.find((s) => s.setting_key === 'interest_free_service_charge')?.setting_value ?? '';
  const minimumMonthlySavingValue =
    settings.find((s) => s.setting_key === 'min_monthly_saving')?.setting_value;
  const minimumMonthlySaving = minimumMonthlySavingValue == null || String(minimumMonthlySavingValue).trim() === ''
    ? Number.NaN
    : Number(minimumMonthlySavingValue);
  const regularSavingEnabled =
    Number(settings.find((s) => s.setting_key === 'enable_regular_saving')?.setting_value ?? 1) === 1;
  const nonRegularSavingEnabled =
    Number(settings.find((s) => s.setting_key === 'enable_non_regular_saving')?.setting_value ?? 1) === 1;
  const sharePrice = Number(
    settings.find((s) => s.setting_key === 'share_unit_price')?.setting_value
  );
  const [selectedMemberId, setSelectedMemberId] = useState(() => {
    if (isMember && memberProfile) return String(memberProfile.id);
    return membersList[0] ? String(membersList[0].id) : '';
  });
  const selectedMember = membersList.find((member) => String(member.id) === selectedMemberId);
  const selectedMemberIsActive = isMember
    ? memberProfile?.status === 'active'
    : selectedMember?.status === 'active';
  const [passbook, setPassbook] = useState(null);
  const [interestPeriodQueue, setInterestPeriodQueue] = useState(null);
  const [interestPeriodsLoading, setInterestPeriodsLoading] = useState(
    () => canRunInterest && regularSavingEnabled
  );
  const [interestRunSubmitting, setInterestRunSubmitting] = useState(false);
  const [lastInterestRun, setLastInterestRun] = useState(null);
  const [interestPreview, setInterestPreview] = useState(null);
  const [interestPreviewLoading, setInterestPreviewLoading] = useState(false);
  const activeInterestPeriod = interestPeriodQueue?.active_period_details;
  const activeInterestStartDate = activeInterestPeriod?.interest_start_date ||
    activeInterestPeriod?.authorized_start_date ||
    activeInterestPeriod?.start_date ||
    '—';
  const activeInterestEndDate = activeInterestPeriod?.interest_end_date ||
    activeInterestPeriod?.end_date ||
    '—';
  const activeInterestCreditedDate = activeInterestPeriod?.interest_credited_date ||
    activeInterestPeriod?.credited_date ||
    '—';
  const isPeriodResponseOutdated = Boolean(
    interestPeriodQueue && (
      interestPeriodQueue.period_source !== 'workflow_authorizations' ||
      !Array.isArray(interestPeriodQueue.configured_periods) ||
      !Object.prototype.hasOwnProperty.call(interestPeriodQueue, 'active_period_details')
    )
  );
  const [monthlyWindows, setMonthlyWindows] = useState([]);
  const [monthlyWindowsLoading, setMonthlyWindowsLoading] = useState(true);
  const [targetPeriod, setTargetPeriod] = useState(() => getCurrentCalendarPeriod());

  useEffect(() => {
    const authorizedPeriod = sessionStorage.getItem('mau_sacco_authorized_month');
    const authorizedYear = Number(sessionStorage.getItem('mau_sacco_authorized_budget_year'));
    if (!authorizedPeriod) return;
    const separatorIndex = authorizedPeriod.lastIndexOf('/');
    if (separatorIndex < 1) return;
    const monthName = authorizedPeriod.slice(0, separatorIndex);
    const periodYear = Number(authorizedPeriod.slice(separatorIndex + 1));
    const year = Number.isInteger(authorizedYear) && authorizedYear > 0
      ? authorizedYear
      : periodYear;
    if (CALENDAR_MONTHS.includes(monthName) && Number.isInteger(year)) {
      setTargetPeriod({ month_name: monthName, budget_year: year });
    }
  }, []);
  const currentPassbookMember =
    passbook && String(passbook.member.id) === selectedMemberId ? passbook.member : null;
  const selectedMemberData = currentPassbookMember || (isMember ? memberProfile : selectedMember);
  const selectedInterestPreference =
    selectedMemberData?.interest_preference === 'interest_free' ? 'interest_free' : 'conventional';
  const selectedSavingType =
    selectedMemberData?.monthly_saving_type === 'non_regular_saving'
      ? 'Non-Regular'
      : 'Regular';
  const selectedMemberCombinedTotal = Number((
    Number(selectedMemberData?.regular_saving_balance ?? 0) +
    Number(selectedMemberData?.non_regular_saving_balance ?? 0) +
    Number(selectedMemberData?.share_balance ?? 0)
  ).toFixed(2));
  const selectedMemberShareCount = Number(selectedMemberData?.share_count ?? 0);
  const selectedMemberShareBalance = Number(selectedMemberData?.share_balance ?? 0);
  const selectedMemberHasInitialShares =
    selectedMemberShareCount > 0 && selectedMemberShareBalance > 0;
  const savingsLockedForMember = isMember && !selectedMemberHasInitialShares;
  const [committedShareCount, setCommittedShareCount] = useState(
    () => Number(memberProfile?.requested_share_count ?? 0)
  );
  const canManageSavingPlan = ['accountant', 'member'].includes(user.role);
  const regularSavingWindow = monthlyWindows.find((month) =>
    month.month_name === targetPeriod.month_name &&
    Number(month.budget_year) === Number(targetPeriod.budget_year)
  );
  const regularSavingWindowOpen = regularSavingWindow?.status === 'open';
  const [savingPlanAmount, setSavingPlanAmount] = useState('');
  const [savingPlanType, setSavingPlanType] = useState('regular_saving');
  const [interestPreference, setInterestPreference] = useState('conventional');
  const [savingPlanSubmitting, setSavingPlanSubmitting] = useState(false);
  const [withdrawalRequests, setWithdrawalRequests] = useState([]);
  const [withdrawalAmount, setWithdrawalAmount] = useState('');
  const [withdrawalReason, setWithdrawalReason] = useState('');
  const [withdrawalDate, setWithdrawalDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [withdrawalSubmitting, setWithdrawalSubmitting] = useState(false);
  const [sharePurchaseSubmitting, setSharePurchaseSubmitting] = useState(false);
  const [lastReceipt, setLastReceipt] = useState(null);
  const requestedShareQuantity = isMember
    ? committedShareCount
    : Number(selectedMemberData?.requested_share_count ?? 0);
  const canPurchaseShare =
    Number.isSafeInteger(requestedShareQuantity) &&
    requestedShareQuantity >= 1 &&
    Number.isFinite(sharePrice) &&
    sharePrice > 0 &&
    !sharePurchaseSubmitting;
  const selectedSavingTypeEnabled =
    savingPlanType === 'regular_saving' ? regularSavingEnabled : nonRegularSavingEnabled;
  const showSavingPlanFields = !isMember || savingPlanType === 'regular_saving';

  useEffect(() => {
    if (lastReceipt) {
      document.querySelector('.receipt-print-root')?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [lastReceipt]);

  const recordDepositReceipt = (data, accountType, reference) => {
    if (user.role !== 'accountant') return true;
    const voucher = Array.isArray(data.vouchers)
      ? data.vouchers.find((item) => item.voucher_type === 'receipt')
      : null;
    if (!voucher?.voucher_no) return false;

    const accountTypeLabels = {
      regular_saving: 'Regular Saving',
      non_regular_saving: 'Non-Regular Saving',
      share: 'Share Purchase',
    };
    setLastReceipt({
      number: voucher.voucher_no,
      issuedAt: voucher.issued_at || new Date().toISOString(),
      memberName: selectedMemberData?.full_name || user.full_name,
      memberId: selectedMemberData?.member_code || selectedMemberData?.id || selectedMemberId,
      transactionType: accountTypeLabels[accountType] || accountType,
      amount: Number(voucher.amount ?? data.amount),
      reference: reference || '',
      accountantName: user.full_name || user.username,
    });
    return true;
  };

  useEffect(() => {
    if (!isMember) return;
    let active = true;
    api.get('/auth/me')
      .then((response) => {
        if (active) {
          setCommittedShareCount(Number(response.data.memberProfile?.requested_share_count ?? 0));
        }
      })
      .catch((error) => {
        if (active) {
          onNotify('error', error.response?.data?.error || t('Unable to refresh your approved share commitment.'));
        }
      });
    return () => {
      active = false;
    };
  }, [isMember, memberProfile?.id, memberProfile?.requested_share_count, onNotify, t]);

  useEffect(() => {
    if (!isMember) return;
    api.get('/savings/withdrawal-requests')
      .then((response) => setWithdrawalRequests(Array.isArray(response.data) ? response.data : []))
      .catch((error) => {
        onNotify('error', error.response?.data?.error || t('Unable to load withdrawal requests.'));
      });
  }, [isMember, onNotify, t]);
  const loadPassbook = async (id) => {
    if (!id) return;
    try {
      const res = await api.get(`/passbook/${id}`);
      setPassbook(res.data);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Could not load passbook.');
    }
  };

  const refreshTargetMonthlyWindow = async () => {
    setMonthlyWindowsLoading(true);
    try {
      const response = await api.get('/savings/monthly-windows', {
        params: { budget_year: targetPeriod.budget_year },
      });
      setMonthlyWindows(response.data);
      return response.data.some(
        (month) =>
          month.month_name === targetPeriod.month_name &&
          Number(month.budget_year) === Number(targetPeriod.budget_year) &&
          month.status === 'open'
      );
    } finally {
      setMonthlyWindowsLoading(false);
    }
  };

  const handleRefreshTargetWindow = async () => {
    try {
      const isOpen = await refreshTargetMonthlyWindow();
      onNotify(
        'success',
        `Window for ${targetPeriod.month_name}/${targetPeriod.budget_year} is ${isOpen ? 'open' : 'closed'}.`
      );
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Could not refresh monthly window status.');
    }
  };

  const handleSharePurchase = async (event) => {
    event.preventDefault();
    if (!selectedMemberId || !selectedMemberIsActive || !canPurchaseShare) return;

    setSharePurchaseSubmitting(true);
    try {
      const response = await api.post('/savings/bank-slips', {
        account_type: 'share',
        share_qty: requestedShareQuantity,
      });
      onNotify(
        'success',
        `System bank reference ${response.data.slip.system_reference} created. Submit it from Bank Slips after making the transfer.`
      );
      await onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Share bank slip creation failed.');
    } finally {
      setSharePurchaseSubmitting(false);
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

  useEffect(() => {
    if (!selectedMemberId) return undefined;

    let active = true;
    let failureNotified = false;
    const refreshPassbook = async () => {
      try {
        const response = await api.get(`/passbook/${selectedMemberId}`);
        if (active) {
          setPassbook(response.data);
          failureNotified = false;
        }
      } catch (error) {
        if (active && !failureNotified) {
          onNotify('error', error.response?.data?.error || 'Could not refresh the passbook.');
          failureNotified = true;
        }
      }
    };

    const intervalId = window.setInterval(refreshPassbook, 15000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [selectedMemberId, onNotify]);

  useEffect(() => {
    if (!['member', 'accountant', 'chairperson'].includes(user.role)) {
      setMonthlyWindowsLoading(false);
      return undefined;
    }
    let active = true;
    const loadMonthlyWindows = async () => {
      try {
        const response = await api.get('/savings/monthly-windows', {
          params: { budget_year: targetPeriod.budget_year },
        });
        if (active) {
          setMonthlyWindows(response.data);
          setMonthlyWindowsLoading(false);
        }
      } catch (error) {
        if (active) {
          setMonthlyWindowsLoading(false);
          onNotify('error', error.response?.data?.error || 'Could not load monthly saving windows.');
        }
      }
    };
    setMonthlyWindowsLoading(true);
    loadMonthlyWindows();
    const intervalId = window.setInterval(loadMonthlyWindows, 60000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [targetPeriod.budget_year, user.role, onNotify]);

  useEffect(() => {
    if (!canRunInterest || !regularSavingEnabled || interestRunSubmitting) return undefined;
    let active = true;
    const refreshInterestPeriods = async () => {
      try {
        const response = await api.get('/savings/monthly-interest-periods', {
          cache: 'no-store',
        });
        if (active) setInterestPeriodQueue(response.data);
      } catch (error) {
        if (active) {
          onNotify('error', error.response?.data?.error || 'Could not load Chairperson saving periods.');
        }
      } finally {
        if (active) setInterestPeriodsLoading(false);
      }
    };
    refreshInterestPeriods();
    const intervalId = window.setInterval(refreshInterestPeriods, 60000);
    window.addEventListener('focus', refreshInterestPeriods);
    const unsubscribe = subscribeToSavingInterestPeriodChanges(refreshInterestPeriods);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshInterestPeriods);
      unsubscribe();
    };
  }, [canRunInterest, regularSavingEnabled, interestRunSubmitting, onNotify]);

  useEffect(() => {
    if (!canRunInterest || !regularSavingEnabled || !interestPeriodQueue?.active_period) {
      setInterestPreview(null);
      return undefined;
    }
    let active = true;
    setInterestPreviewLoading(true);
    api.get('/savings/monthly-interest-preview', { cache: 'no-store' }).then((response) => {
      if (active) setInterestPreview(response.data);
    }).catch((error) => {
      if (active) {
        setInterestPreview(null);
        onNotify('error', error.response?.data?.error || 'Could not preview monthly interest.');
      }
    }).finally(() => {
      if (active) setInterestPreviewLoading(false);
    });
    return () => { active = false; };
  }, [
    canRunInterest,
    regularSavingEnabled,
    interestPeriodQueue?.active_period,
    activeInterestPeriod?.interest_start_date,
    activeInterestPeriod?.interest_end_date,
    activeInterestPeriod?.interest_credited_date,
    onNotify,
  ]);

  useEffect(() => {
    if (selectedMemberData?.monthly_regular_saving != null) {
      setSavingPlanAmount(String(selectedMemberData.monthly_regular_saving));
    }
    setSavingPlanType(
      selectedMemberData?.monthly_saving_type === 'non_regular_saving'
        ? 'non_regular_saving'
        : 'regular_saving'
    );
    setInterestPreference(
      selectedMemberData?.interest_preference === 'interest_free' ? 'interest_free' : 'conventional'
    );
  }, [
    selectedMemberId,
    selectedMemberData?.monthly_regular_saving,
    selectedMemberData?.monthly_saving_type,
    selectedMemberData?.interest_preference,
  ]);

  useEffect(() => {
    if (savingPlanType === 'regular_saving' && !regularSavingEnabled && nonRegularSavingEnabled) {
      setSavingPlanType('non_regular_saving');
    } else if (
      savingPlanType === 'non_regular_saving' &&
      !nonRegularSavingEnabled &&
      regularSavingEnabled
    ) {
      setSavingPlanType('regular_saving');
    }
  }, [savingPlanType, regularSavingEnabled, nonRegularSavingEnabled]);

  const handleSavingPlanUpdate = async (e) => {
    e.preventDefault();
    const monthlyRegularSaving = Number(savingPlanAmount);
    if (
      !Number.isFinite(monthlyRegularSaving) ||
      monthlyRegularSaving < 0 ||
      (monthlyRegularSaving > 0 &&
        (!Number.isFinite(minimumMonthlySaving) || monthlyRegularSaving < minimumMonthlySaving))
    ) {
      onNotify(
        'error',
        Number.isFinite(minimumMonthlySaving)
          ? `Monthly saving plan must be 0 or at least ${minimumMonthlySaving} ETB.`
          : 'The minimum monthly saving setting is missing. Contact the system administrator.'
      );
      return;
    }
    if (savingsLockedForMember && (!isMember || monthlyRegularSaving > 0)) {
      onNotify('error', 'Please purchase your initial share(s) first before starting savings.');
      return;
    }
    if (savingPlanType === 'regular_saving' && monthlyRegularSaving > 0 && !selectedMemberHasInitialShares) {
      onNotify('error', 'Member must purchase at least 1 share before starting a regular saving plan.');
      return;
    }
    if (savingPlanType === 'regular_saving' && monthlyRegularSaving > 0) {
      const memberSalary = Number(selectedMemberData?.monthly_salary ?? 0);
      if (!Number.isFinite(memberSalary) || memberSalary <= 0) {
        onNotify('error', 'A valid member monthly salary is required before requesting a regular saving deduction.');
        return;
      }
      if (monthlyRegularSaving > memberSalary) {
        onNotify('error', `Monthly saving deduction cannot exceed the member's monthly salary of ${memberSalary.toLocaleString()} ETB.`);
        return;
      }
    }
    setSavingPlanSubmitting(true);
    if (user.role === 'accountant') setLastReceipt(null);
    try {
      if (!isMember && savingPlanType === 'regular_saving' && !(await refreshTargetMonthlyWindow())) {
        onNotify(
          'error',
          `The regular saving window for ${targetPeriod.month_name}/${targetPeriod.budget_year} is currently closed.`
        );
        return;
      }
      const res = await api.patch(`/savings/${selectedMemberId}/saving-plan`, {
        monthly_regular_saving: monthlyRegularSaving,
        account_type: savingPlanType,
        interest_preference: interestPreference,
        month_name: targetPeriod.month_name,
        budget_year: Number(targetPeriod.budget_year),
      });
      if (savingPlanType === 'regular_saving') {
        onNotify('success', res.data.message || 'Regular saving plan submitted. It will be executed by Finance payroll only.');
      } else {
        const receiptReady = monthlyRegularSaving === 0 || recordDepositReceipt(res.data, savingPlanType, '');
        onNotify(receiptReady ? 'success' : 'error', receiptReady ? res.data.message : t('Deposit was recorded, but the official receipt number was not returned.'));
      }
      await Promise.all([loadPassbook(selectedMemberId), onRefresh()]);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to update monthly saving plan.');
    } finally {
      setSavingPlanSubmitting(false);
    }
  };

  const handleWithdrawalRequest = async (event) => {
    event.preventDefault();
    const amount = Number(withdrawalAmount);
    if (!Number.isFinite(amount) || amount <= 0 || !withdrawalReason.trim() || !withdrawalDate) {
      onNotify('error', t('Enter a valid amount, reason, and request date.'));
      return;
    }
    setWithdrawalSubmitting(true);
    try {
      const response = await api.post('/savings/withdrawal-requests', {
        amount,
        reason: withdrawalReason.trim(),
        requested_date: withdrawalDate,
      });
      setWithdrawalAmount('');
      setWithdrawalReason('');
      const requestsResponse = await api.get('/savings/withdrawal-requests');
      setWithdrawalRequests(Array.isArray(requestsResponse.data) ? requestsResponse.data : []);
      onNotify('success', response.data.message);
      await onRefresh();
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Failed to submit withdrawal request.'));
    } finally {
      setWithdrawalSubmitting(false);
    }
  };

  const handleRunInterest = async () => {
    const period = interestPeriodQueue?.active_period;
    if (
      !period ||
      interestPeriodQueue?.active_period_processed ||
      interestPeriodQueue?.configuration_error ||
      interestRunSubmitting ||
      interestPeriodsLoading
    ) return;
    setInterestRunSubmitting(true);
    try {
      const res = await api.post('/savings/run-monthly-interest', {
        payroll_period: interestPeriodQueue.active_period,
      });
      setLastInterestRun(res.data);
      const periodCreditedDate = res.data.interest_credited_date ||
        String(res.data.credited_at || '').slice(0, 10);
      const runDate = res.data.effective_date || 'unknown';
      const dateSummary = res.data.members_credited > 0
        ? `Credited on ${periodCreditedDate || runDate}.`
        : `No members credited on ${runDate}.`;
      onNotify(
        'success',
        `${res.data.message} ${dateSummary} Total interest credited: ${res.data.total_interest_etb} ETB.`
      );
      if (res.data.period_queue) setInterestPeriodQueue(res.data.period_queue);
      try {
        await Promise.all([
          selectedMemberId ? loadPassbook(selectedMemberId) : Promise.resolve(),
          onRefresh(),
        ]);
      } catch (refreshError) {
        onNotify(
          'error',
          refreshError.response?.data?.error || 'Interest was run, but the latest passbook data could not be refreshed.'
        );
      }
    } catch (err) {
      if (err.response?.data?.configured_periods) {
        setInterestPeriodQueue(err.response.data);
      }
      onNotify('error', err.response?.data?.error || 'Failed to apply monthly interest.');
    } finally {
      setInterestRunSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {lastReceipt && <OfficialReceipt receipt={lastReceipt} />}

      {canRunInterest && lastInterestRun && (
        <section className="rounded-lg border border-emerald-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {t('Interest run verification')} · {lastInterestRun.period}
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                {t('Run completed')} {lastInterestRun.run_at ? new Date(lastInterestRun.run_at).toLocaleString() : ''}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs font-semibold uppercase text-slate-500">{t('SACCO fund expense')}</p>
              <p className="text-lg font-bold text-emerald-800">
                {Number(lastInterestRun.treasury_expense_etb ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB
              </p>
              <p className="text-xs text-slate-600">
                {lastInterestRun.treasury_expense_recorded
                  ? t('Recorded in treasury expenses')
                  : t('No expense recorded because no interest was credited')}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 py-3 text-sm sm:grid-cols-3 xl:grid-cols-7">
            <p><span className="text-slate-500">{t('Members credited')}</span><br /><strong>{lastInterestRun.members_credited}</strong></p>
            <p><span className="text-slate-500">{t('Members eligible')}</span><br /><strong>{lastInterestRun.members_eligible ?? lastInterestRun.members_credited}</strong></p>
            <p><span className="text-slate-500">{t('Members skipped')}</span><br /><strong>{lastInterestRun.members_skipped}</strong></p>
            <p><span className="text-slate-500">{t('Total interest credited')}</span><br /><strong>{Number(lastInterestRun.total_interest_etb ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB</strong></p>
            <p><span className="text-slate-500">{t('Authorized Start Date')}</span><br /><strong>{lastInterestRun.interest_start_date}</strong></p>
            <p><span className="text-slate-500">{t('End Date')}</span><br /><strong>{lastInterestRun.interest_end_date}</strong></p>
            <p><span className="text-slate-500">{t('Interest Credited Date')}</span><br /><strong>{lastInterestRun.interest_credited_date}</strong></p>
          </div>
          {(lastInterestRun.eligible_member_details || lastInterestRun.credited_member_details || []).length ? (
            <div className="overflow-x-auto border-t border-slate-200">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead className="text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">{t('Member')}</th>
                    <th className="py-2 pr-3">{t('Start Date')}</th>
                    <th className="py-2 pr-3">{t('End Date')}</th>
                    <th className="py-2 pr-3 text-right">{t('Days')}</th>
                    <th className="py-2 pr-3 text-right">{t('Balance before')}</th>
                    <th className="py-2 pr-3 text-right">{t('Interest credited')}</th>
                    <th className="py-2 text-right">{t('Balance after')}</th>
                    <th className="py-2 text-right">{t('Status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(lastInterestRun.eligible_member_details || lastInterestRun.credited_member_details || []).map((member) => (
                    <tr key={member.member_code}>
                      <td className="py-2 pr-3 font-medium text-slate-800">
                        {member.full_name} <span className="text-slate-500">({member.member_code})</span>
                      </td>
                      <td className="py-2 pr-3">{member.start_date || lastInterestRun.interest_start_date || '—'}</td>
                      <td className="py-2 pr-3">{member.end_date || lastInterestRun.interest_end_date || '—'}</td>
                      <td className="py-2 pr-3 text-right">{member.eligible_days}</td>
                      <td className="py-2 pr-3 text-right">{Number(member.balance_before_etb).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      <td className="py-2 pr-3 text-right font-semibold text-emerald-800">{Number(member.interest_etb).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      <td className="py-2 text-right">{Number(member.balance_after_etb).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      <td className="py-2 text-right">{member.credited === false ? t('Not credited (rounded to zero)') : t('Credited')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="border-t border-slate-200 pt-3 text-sm text-slate-600">
              {t('No eligible members received interest in this run.')}
            </p>
          )}
        </section>
      )}

      {isMember && selectedMemberData && (
        <section className="rounded-xl bg-gradient-to-r from-blue-950 via-blue-900 to-sky-800 p-5 text-white shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-blue-100">{t('Member Savings Summary')}</p>
              <h2 className="mt-1 text-xl font-bold">{selectedMemberData.full_name || user.full_name}</h2>
            </div>
            <p className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold">
              Member ID: {selectedMemberData.member_code || selectedMemberData.id}
            </p>
          </div>
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <div className="rounded-lg bg-white/10 p-3">
              <p className="text-xs font-medium text-blue-100">{t('Monthly Salary')}</p>
              <p className="mt-1 text-lg font-bold">
                {Number(selectedMemberData.monthly_salary ?? 0).toLocaleString()} ETB
              </p>
            </div>
            <div className="rounded-lg bg-white/10 p-3">
              <p className="text-xs font-medium text-blue-100">{t('Planned Monthly Saving')}</p>
              <p className="mt-1 text-lg font-bold">
                {Number(selectedMemberData.monthly_regular_saving ?? 0).toLocaleString()} ETB
              </p>
            </div>
            <div className="rounded-lg bg-white/10 p-3">
              <p className="text-xs font-medium text-blue-100">{t('Regular Savings Balance')}</p>
              <p className="mt-1 text-lg font-bold">
                {Number(selectedMemberData.regular_saving_balance ?? 0).toLocaleString()} ETB
              </p>
            </div>
            <div className="rounded-lg bg-white/10 p-3">
              <p className="text-xs font-medium text-blue-100">{t('Non-Regular Savings Balance')}</p>
              <p className="mt-1 text-lg font-bold">
                {Number(selectedMemberData.non_regular_saving_balance ?? 0).toLocaleString()} ETB
              </p>
            </div>
            <div className="rounded-lg bg-white/10 p-3">
              <p className="text-xs font-medium text-blue-100">{t('Total (አጠቃላይ ድምር)')}</p>
              <p className="mt-1 text-lg font-bold">
                {selectedMemberCombinedTotal.toLocaleString()} ETB
              </p>
            </div>
            <div className="rounded-lg bg-white/10 p-3">
              <p className="text-xs font-medium text-blue-100">{t('Interest Preference')}</p>
              <p className="mt-1 text-lg font-bold">
                {selectedInterestPreference === 'interest_free'
                  ? t('Interest-Free · 0%')
                  : t('Conventional · {{rate}}%', { rate: savingRate })}
              </p>
              <p className="mt-1 text-xs text-blue-100">{t('Annual rate applies to eligible Regular Savings.')}</p>
            </div>
          </div>
        </section>
      )}

      {!isMember && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-wrap gap-4 items-end justify-between">
          <MemberSearchSelect
            members={membersList}
            value={selectedMemberId}
            label={t('Select Member Passbook')}
            className="min-w-[260px]"
            onChange={(memberId) => {
              setSelectedMemberId(memberId);
            }}
          />

          {user.role === 'chairperson' && (
            <p className="w-full text-sm text-slate-600">
              {t('Manage monthly saving INTEREST periods in')}{' '}
              <Link
                to="/saving-monthly-management"
                className="font-semibold text-violet-800 underline hover:text-violet-950"
              >
                {t('Saving Monthly Management')}
              </Link>
              .
            </p>
          )}

          {canRunInterest && regularSavingEnabled && (
            <div className="w-full rounded-lg border border-sky-200 bg-sky-50 p-3 sm:max-w-2xl">
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-sky-900">
                {t('Cooperative-wide batch action')}
              </p>
              <p className="mb-2 text-sm font-bold text-sky-950">
                {activeInterestPeriod
                  ? t('Active Month: {{month}} {{year}}', {
                    month: activeInterestPeriod.month_name,
                    year: activeInterestPeriod.budget_year,
                  })
                  : interestPeriodsLoading
                    ? t('Loading saving periods...')
                    : interestPeriodQueue?.configuration_error
                      ? t(interestPeriodQueue.configuration_error)
                      : isPeriodResponseOutdated
                        ? t('Period data is outdated. Restart the backend to load Chairperson periods.')
                      : interestPeriodQueue
                        ? t('No active INTEREST period opened by Chairperson')
                        : t('INTEREST authorization data is unavailable.')}
              </p>
              {activeInterestPeriod && (
                <p className="mb-2 rounded border border-sky-200 bg-white px-2 py-1.5 text-xs text-slate-700">
                  <strong>{activeInterestPeriod.purpose || 'INTEREST'} · {t('Authorized by')}</strong>{' '}
                  {activeInterestPeriod.opened_by_name || t('Chairperson')} · {activeInterestPeriod.opened_at || '—'}
                  <br />{t('Reason')}: {activeInterestPeriod.reason || t('No reason recorded')}
                </p>
              )}
              {activeInterestPeriod && (
                <div className="mb-3 grid gap-2 rounded border border-sky-100 bg-white p-2 text-xs sm:grid-cols-3">
                  <p><span className="text-slate-500">{t('Start Date')}</span><br /><strong>{activeInterestStartDate}</strong></p>
                  <p><span className="text-slate-500">{t('End Date')}</span><br /><strong>{activeInterestEndDate}</strong></p>
                  <p><span className="text-slate-500">{t('Credited Date')}</span><br /><strong>{activeInterestCreditedDate}</strong></p>
                </div>
              )}
              {interestPeriodQueue?.active_period_processed && (
                <p className="mb-2 text-xs font-semibold text-amber-800">
                  {t('Interest has already been processed for this period.')}
                </p>
              )}
              <div className="mb-3 rounded-md border border-sky-100 bg-white p-2">
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                  {t('Chairperson-authorized INTEREST periods')}
                </p>
                {interestPeriodsLoading ? (
                  <p className="text-xs text-slate-500">{t('Loading saving periods...')}</p>
                ) : interestPeriodQueue?.configured_periods?.length ? (
                  <ol className="max-h-36 space-y-1 overflow-y-auto text-xs">
                    {interestPeriodQueue.configured_periods.map((period) => (
                      <li
                        key={period.label}
                        className={`flex items-center justify-between gap-2 rounded px-2 py-1 ${
                          period.active ? 'bg-sky-100 font-bold text-sky-950' : 'text-slate-600'
                        }`}
                      >
                        <div>
                          <span className="font-semibold">{period.purpose || 'INTEREST'} · {period.month_name} {period.budget_year}</span>
                          <p className="font-normal">
                            {t('Start Date')}: {period.interest_start_date || period.authorized_start_date || period.start_date || '—'} · {t('End Date')}: {period.interest_end_date || period.end_date || '—'} · {t('Credited Date')}: {period.interest_credited_date || period.credited_date || '—'}
                          </p>
                          {period.reason && <p className="mt-0.5 max-w-[14rem] truncate font-normal">{period.reason}</p>}
                        </div>
                        <span>
                          {period.processed
                            ? t('Processed')
                            : period.active ? t('Active') : t('Closed')}
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-xs text-slate-500">
                    {interestPeriodQueue
                      ? t('No INTEREST periods configured by Chairperson.')
                      : t('INTEREST authorization data is unavailable.')}
                  </p>
                )}
              </div>
              <p className="mb-3 rounded-md border border-sky-100 bg-white px-3 py-2 text-sm text-slate-700">
                {t('Active saving interest rate')}: <strong>{interestPreview?.annual_rate_percent ?? savingRate}% p.a.</strong>
                {' · '}{t('Calculated per member as (Saving × rate × eligible days) / 360.')}
              </p>
              {!interestPreviewLoading && interestPreview && (
                <p className="mb-2 text-xs font-semibold text-sky-900">
                  {t('Eligible members (at least 30 elapsed days): {{count}}', {
                    count: interestPreview.eligible_member_count ?? interestPreview.members.length,
                  })}
                </p>
              )}
              {interestPreviewLoading ? (
                <p className="mb-3 text-xs text-slate-500">{t('Calculating interest preview...')}</p>
              ) : interestPreview?.members?.length ? (
                <div className="mb-3 max-h-52 overflow-x-auto overflow-y-auto overscroll-x-contain rounded-md border border-sky-100 bg-white">
                  <table className="w-full min-w-[900px] table-auto text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] uppercase text-slate-600">
                      <tr>
                        <th className="min-w-[220px] whitespace-nowrap px-3 py-2">Member</th>
                        <th className="min-w-[145px] whitespace-nowrap px-3 py-2 text-right">Saving (ETB)</th>
                        <th className="min-w-[115px] whitespace-nowrap px-3 py-2">Start Date</th>
                        <th className="min-w-[115px] whitespace-nowrap px-3 py-2">End Date</th>
                        <th className="min-w-[80px] whitespace-nowrap px-3 py-2 text-right">Days</th>
                        <th className="min-w-[155px] whitespace-nowrap px-3 py-2 text-right">Interest (ETB)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {interestPreview.members.map((member) => (
                        <tr key={member.member_code}>
                          <td className="whitespace-nowrap px-3 py-2 font-medium" title={member.full_name}>
                            {member.full_name} <span className="text-slate-500">({member.member_code})</span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right">
                            {Number(member.saving_amount_etb ?? member.balance_before_etb).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">{member.start_date}</td>
                          <td className="whitespace-nowrap px-3 py-2">{member.end_date}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right">{member.eligible_days}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-semibold">{Number(member.interest_etb).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mb-3 text-xs text-slate-500">{t('No eligible interest entries for this end date.')}</p>
              )}
              <button
                type="button"
                onClick={handleRunInterest}
                disabled={
                  !interestPeriodQueue?.active_period ||
                  isPeriodResponseOutdated ||
                  interestPeriodQueue?.active_period_processed ||
                  Boolean(interestPeriodQueue?.configuration_error) ||
                  interestPeriodsLoading ||
                  interestRunSubmitting
                }
                className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Sparkles size={16} /> {interestRunSubmitting
                  ? t('Processing active month...')
                  : t('Run Monthly Saving Interest', { rate: savingRate })}
              </button>
              <p className="mt-2 max-w-xs text-xs text-slate-600">
                {t('Applies to all eligible members, regardless of the selected passbook.')}
              </p>
            </div>
          )}
        </div>
      )}

      {isMember && selectedMemberId && selectedMemberIsActive && !selectedMemberHasInitialShares && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          Please purchase your initial share(s) first before starting savings.
        </div>
      )}

      {isMember && selectedMemberId && selectedMemberIsActive && (
        <section className="rounded-xl border border-amber-200 bg-white p-6 shadow-sm">
          <h3 className="text-lg font-bold text-slate-800">{t('Request Regular Savings Withdrawal')}</h3>
          <p className="mt-1 text-sm text-slate-600">
            {t('Regular savings are not withdrawn directly. Submit a reasoned request for Chairperson review; approved requests go to the Accountant for payment and voucher issuance.')}
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-700">
            {t('Available regular savings')}: {Number(selectedMemberData?.regular_saving_balance || 0).toLocaleString()} ETB
          </p>
          <form onSubmit={handleWithdrawalRequest} className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="withdrawal-member-id" className="mb-1 block text-xs font-semibold text-slate-600">
                {t('Member ID')}
              </label>
              <input
                id="withdrawal-member-id"
                value={selectedMemberData?.member_code || selectedMemberData?.id || ''}
                readOnly
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="withdrawal-amount" className="mb-1 block text-xs font-semibold text-slate-600">
                {t('Amount to withdraw (ETB)')}
              </label>
              <input
                id="withdrawal-amount"
                type="number"
                min="0.01"
                max={Number(selectedMemberData?.regular_saving_balance || 0)}
                step="0.01"
                required
                value={withdrawalAmount}
                onChange={(event) => setWithdrawalAmount(event.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="withdrawal-date" className="mb-1 block text-xs font-semibold text-slate-600">
                {t('Request date')}
              </label>
              <input
                id="withdrawal-date"
                type="date"
                required
                value={withdrawalDate}
                onChange={(event) => setWithdrawalDate(event.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="withdrawal-reason" className="mb-1 block text-xs font-semibold text-slate-600">
                {t('Reason for withdrawal')}
              </label>
              <textarea
                id="withdrawal-reason"
                required
                maxLength="1000"
                rows="2"
                value={withdrawalReason}
                onChange={(event) => setWithdrawalReason(event.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={withdrawalSubmitting}
                className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {withdrawalSubmitting ? t('Submitting…') : t('Submit Withdrawal Request')}
              </button>
            </div>
          </form>
          <div className="mt-6 border-t border-slate-200 pt-4">
            <h4 className="font-semibold text-slate-800">{t('My Withdrawal Requests')}</h4>
            {withdrawalRequests.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">{t('No withdrawal requests yet.')}</p>
            ) : (
              <div className="mt-3 space-y-2">
                {withdrawalRequests.map((request) => (
                  <article key={request.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{Number(request.amount).toLocaleString()} ETB · {request.requested_date}</span>
                      <span className={`rounded-full px-2 py-1 text-xs font-semibold ${
                        request.status === 'Approved'
                          ? 'bg-green-100 text-green-800'
                          : request.status === 'Rejected'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}>{t(request.status)}</span>
                    </div>
                    <p className="mt-1 text-slate-600">{request.reason}</p>
                    {request.threshold_exception ? (
                      <p className="mt-1 text-xs font-semibold text-amber-800">
                        {t('This request falls below the configured savings threshold and requires exception review.')}
                      </p>
                    ) : null}
                    {request.status === 'Rejected' && (request.rejection_reason || request.review_note) ? (
                      <p className="mt-2 rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800">
                        <span className="font-semibold">{t('Rejection Reason')}:</span> {request.rejection_reason || request.review_note}
                      </p>
                    ) : null}
                    {request.status !== 'Rejected' && request.review_note ? (
                      <p className="mt-1 text-xs text-slate-500">{t('Review note')}: {request.review_note}</p>
                    ) : null}
                    {request.voucher_no ? <p className="mt-1 text-xs text-slate-500">{t('Payment Voucher')}: {request.voucher_no}</p> : null}
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {isMember && selectedMemberId && selectedMemberIsActive && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800">{t('Buy Share / Share Capital')}</h3>
          <p className="mt-1 text-sm text-slate-600">
            {Number.isFinite(sharePrice) && sharePrice > 0
              ? `Each share costs ${sharePrice.toLocaleString()} ETB. Create a system bank slip; the Accountant confirms the deposit before balances update.`
              : 'The share price is unavailable. Please contact an accountant before purchasing.'}
          </p>
          <OfficialBankAccount settings={settings} className="mt-4" />
          <Link
            to="/bank-slips"
            className="mt-2 inline-flex text-sm font-semibold text-sky-800 underline underline-offset-2"
          >
            {t('Open Bank Slips / My Receipts')}
          </Link>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-100 bg-indigo-50 px-4 py-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">{t('Current Share Capital')}</p>
              <p className="mt-1 text-lg font-bold text-indigo-900">
                {selectedMemberShareBalance.toLocaleString()} ETB
              </p>
            </div>
            <p className="text-sm font-semibold text-indigo-800">
              {selectedMemberShareCount.toLocaleString()} {selectedMemberShareCount === 1 ? t('share') : t('shares')} {t('owned')}
            </p>
          </div>
          <form onSubmit={handleSharePurchase} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="w-full sm:max-w-xs">
              <label htmlFor="member-share-quantity" className="block text-xs font-semibold text-slate-600 mb-1">
                {t('Number of shares')}
              </label>
              <input
                id="member-share-quantity"
                type="number"
                min="1"
                step="1"
                required
                value={requestedShareQuantity}
                readOnly
                aria-readonly="true"
                className="w-full cursor-not-allowed rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-sm"
              />
              <p className="mt-1 text-xs font-semibold text-slate-600">
                {t('Committed Shares')}: {requestedShareQuantity.toLocaleString()} {requestedShareQuantity === 1 ? t('share') : t('shares')} (
                {Number.isFinite(sharePrice) && sharePrice > 0
                  ? `${(requestedShareQuantity * sharePrice).toLocaleString()} ETB`
                  : '—'}
                )
              </p>
              <Link
                to="/share-commitments"
                className="mt-1 inline-flex text-xs font-semibold text-sky-800 underline underline-offset-2"
              >
                {t('Request a commitment change')}
              </Link>
            </div>
            <div className="rounded-lg border border-sky-100 bg-sky-50 px-3 py-2 text-sm font-semibold text-blue-900">
              <span className="block text-xs text-slate-600">{t('Total for {{count}} {{unit}}', {
                count: requestedShareQuantity,
                unit: requestedShareQuantity === 1 ? t('share') : t('shares'),
              })}</span>
              <span>
                {Number.isFinite(sharePrice) && sharePrice > 0 && Number.isSafeInteger(requestedShareQuantity) && requestedShareQuantity >= 1
                  ? `${(requestedShareQuantity * sharePrice).toLocaleString()} ETB`
                  : '—'}
              </span>
            </div>
            <button
              type="submit"
              disabled={!canPurchaseShare}
              className="px-4 py-2 bg-sky-600 hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50 text-white text-sm font-semibold rounded-lg"
            >
              {sharePurchaseSubmitting ? t('Processing…') : t('Create Share Bank Slip')}
            </button>
          </form>
        </div>
      )}

      {canManageSavingPlan && !isMember && selectedMemberId && selectedMemberIsActive && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
            <h3 className="text-lg font-bold text-slate-800 mb-3">
              {isMember && savingPlanType === 'non_regular_saving'
                ? t('Savings Type')
                : t('Start / Update Monthly Saving Plan (ETB/mo)')}
            </h3>
            <div className="w-full sm:max-w-xs">
              <label htmlFor="monthly-saving-type" className="block text-xs font-semibold text-slate-600 mb-1">
                {t('Savings type')}
              </label>
              <select
                id="monthly-saving-type"
                value={savingPlanType}
                onChange={(e) => {
                  const savingType = e.target.value;
                  setSavingPlanType(savingType);
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="regular_saving" disabled={!regularSavingEnabled}>
                  {t('Regular Saving')}
                </option>
                <option value="non_regular_saving" disabled={!nonRegularSavingEnabled}>
                  {t('Non-Regular Saving')}
                </option>
              </select>
            </div>
            {showSavingPlanFields && (
              <>
                <p className="mt-3 mb-3 text-sm text-slate-600">
                  {savingPlanType === 'non_regular_saving'
                    ? 'Non-Regular savings earn 0% interest.'
                    : interestPreference === 'interest_free'
                      ? 'Interest-Free preference applies 0% interest to Regular savings.'
                      : `Conventional Regular savings earn ${savingRate}% annual interest.`}{' '}
                  {interestPreference === 'interest_free' &&
                    `The ${loanRate}% interest loan is unavailable; the current ${interestFreeRate}% service-charge loan remains available.`}{' '}
                  {isMember
                      ? 'This monthly payroll deduction change stays pending until the Chairperson approves it. Approval updates future deductions only; use Bank Slips to request a deposit.'
                    : 'Submitting creates a plan request only. It remains pending until Chairperson approval and is executed once by Finance payroll.'}
                </p>
                <form onSubmit={handleSavingPlanUpdate}>
                  <fieldset
                    disabled={(savingsLockedForMember && !isMember) || !selectedSavingTypeEnabled}
                    className="flex flex-col lg:flex-row lg:flex-wrap lg:items-end gap-3"
                  >
                    {savingPlanType === 'regular_saving' && (
                      <>
                        <div className="w-full sm:max-w-xs">
                          <label htmlFor="regular-saving-month" className="block text-xs font-semibold text-slate-600 mb-1">
                            {t('Target month')}
                          </label>
                          <select
                            id="regular-saving-month"
                            value={targetPeriod.month_name}
                            onChange={(event) =>
                              setTargetPeriod((current) => ({
                                ...current,
                                month_name: event.target.value,
                              }))
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                          >
                            {CALENDAR_MONTHS.map((monthName) => (
                              <option key={monthName} value={monthName}>{monthName}</option>
                            ))}
                          </select>
                        </div>
                        <div className="w-full sm:max-w-[8rem]">
                          <label htmlFor="regular-saving-year" className="block text-xs font-semibold text-slate-600 mb-1">
                            {t('Budget year')}
                          </label>
                          <input
                            id="regular-saving-year"
                            type="number"
                            min="1"
                            max="9999"
                            step="1"
                            value={targetPeriod.budget_year}
                            onChange={(event) => {
                              const year = Number(event.target.value);
                              if (Number.isInteger(year) && year >= 1 && year <= 9999) {
                                setTargetPeriod((current) => ({
                                  ...current,
                                  budget_year: year,
                                }));
                              }
                            }}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                          />
                        </div>
                      </>
                    )}
                    {savingPlanType === 'regular_saving' && (
                      <div className="flex items-center gap-2 text-xs">
                        <p className={`font-semibold ${
                          regularSavingWindowOpen ? 'text-sky-700' : 'text-amber-700'
                        }`}>
                          {monthlyWindowsLoading
                            ? 'Checking monthly window status...'
                            : `Window for ${targetPeriod.month_name}/${targetPeriod.budget_year} is ${regularSavingWindowOpen ? 'open' : 'closed'}.`}
                        </p>
                        {regularSavingWindowOpen && (
                          <p className="max-w-xs text-slate-600">
                            <strong>{regularSavingWindow.purpose || 'SAVING'}:</strong>{' '}
                            {regularSavingWindow.reason || t('No reason recorded')}
                          </p>
                        )}
                        <button
                          type="button"
                          disabled={monthlyWindowsLoading}
                          onClick={handleRefreshTargetWindow}
                          className="font-semibold text-blue-800 underline disabled:opacity-50"
                        >
                          {t('Refresh')}
                        </button>
                      </div>
                    )}
                    <div className="w-full sm:max-w-xs">
                      <label htmlFor="savings-interest-preference" className="block text-xs font-semibold text-slate-600 mb-1">
                        {t('Interest preference')}
                      </label>
                      <select
                        id="savings-interest-preference"
                        value={interestPreference}
                        disabled={!isMember && savingPlanType === 'regular_saving' && !regularSavingWindowOpen}
                        onChange={(e) => setInterestPreference(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                      >
                        <option value="conventional">{t('Conventional (with interest)')}</option>
                        <option value="interest_free">{t('Interest-Free / Sharia-Compliant')}</option>
                      </select>
                    </div>
                    <div className="w-full sm:max-w-xs">
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        {t('Monthly deduction (0 or minimum {{amount}} ETB)', {
                          amount: Number.isFinite(minimumMonthlySaving) ? minimumMonthlySaving : '—',
                        })}
                      </label>
                      {savingPlanType === 'regular_saving' &&
                        !selectedMemberHasInitialShares &&
                        !isMember && (
                          <p className="mb-1 text-xs text-amber-700">Purchase at least one share to activate this plan.</p>
                        )}
                      {savingPlanType === 'regular_saving' && !regularSavingWindowOpen && !isMember && (
                        <p className="mb-1 text-xs text-amber-700">
                          The {targetPeriod.month_name}/{targetPeriod.budget_year} window is closed; regular plan changes and deposits are locked.
                        </p>
                      )}
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        disabled={
                          !isMember &&
                          savingPlanType === 'regular_saving' &&
                          (!selectedMemberHasInitialShares || !regularSavingWindowOpen)
                        }
                        value={savingPlanAmount}
                        onChange={(e) => setSavingPlanAmount(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={
                        (savingsLockedForMember && (!isMember || Number(savingPlanAmount) > 0)) ||
                        !selectedSavingTypeEnabled ||
                        savingPlanSubmitting ||
                        (!isMember && savingPlanType === 'regular_saving' &&
                          (!selectedMemberHasInitialShares || !regularSavingWindowOpen))
                      }
                      className="px-4 py-2 bg-blue-900 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg cursor-pointer"
                    >
                      {savingPlanSubmitting ? t('Saving...') : t('Save Monthly Plan')}
                    </button>
                  </fieldset>
                </form>
              </>
            )}
          </div>
        )}

    </div>
  );
}