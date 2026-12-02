import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import api from '../api/client';
import { CALENDAR_MONTHS, getCurrentCalendarPeriod } from '../utils/calendar';
import { useLanguage } from '../i18n/useLanguage';

export default function SavingsManagementPage({ user, memberProfile, membersList, settings = [], onRefresh, onNotify }) {
  const { t } = useLanguage();
  const isMember = user.role === 'member';
  const canRunInterest = user.role === 'accountant';
  const savingRate =
    settings.find((s) => s.setting_key === 'saving_interest_rate')?.setting_value || '7';
  const regularSavingEnabled =
    Number(settings.find((s) => s.setting_key === 'enable_regular_saving')?.setting_value ?? 1) === 1;
  const nonRegularSavingEnabled =
    Number(settings.find((s) => s.setting_key === 'enable_non_regular_saving')?.setting_value ?? 1) === 1;
  const sharePrice = Number(
    settings.find((s) => s.setting_key === 'share_unit_price')?.setting_value ?? 100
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
  const [monthlyWindows, setMonthlyWindows] = useState([]);
  const [monthlyWindowsLoading, setMonthlyWindowsLoading] = useState(true);
  const [targetPeriod, setTargetPeriod] = useState(() => getCurrentCalendarPeriod());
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
  const [savingPlanReferenceNo, setSavingPlanReferenceNo] = useState('');
  const [nonRegularTransactionMemberId, setNonRegularTransactionMemberId] = useState(null);
  const [nonRegularTransaction, setNonRegularTransaction] = useState({
    tx_type: 'deposit',
    amount: '',
    payment_method: 'payroll_deduction',
    reference_no: '',
    remarks: '',
  });
  const [nonRegularTransactionSubmitting, setNonRegularTransactionSubmitting] = useState(false);
  const [shareQuantity, setShareQuantity] = useState('1');
  const [shareReferenceNo, setShareReferenceNo] = useState('');
  const [sharePurchaseSubmitting, setSharePurchaseSubmitting] = useState(false);
  const requestedShareQuantity = Number(shareQuantity);
  const canPurchaseShare =
    Number.isSafeInteger(requestedShareQuantity) &&
    requestedShareQuantity >= 1 &&
    Number.isFinite(sharePrice) &&
    sharePrice > 0 &&
    !sharePurchaseSubmitting;
  const selectedSavingTypeEnabled =
    savingPlanType === 'regular_saving' ? regularSavingEnabled : nonRegularSavingEnabled;
  const showSavingPlanFields = !isMember || savingPlanType === 'regular_saving';
  const showNonRegularTransactionForm =
    savingPlanType === 'non_regular_saving' &&
    nonRegularTransactionMemberId === selectedMemberId;
  const availableSavingsBalance = Number((
    Number(selectedMemberData?.regular_saving_balance ?? 0) +
    Number(selectedMemberData?.non_regular_saving_balance ?? 0)
  ).toFixed(2));
  const requestedNonRegularAmount = Number(nonRegularTransaction.amount);
  const nonRegularWithdrawalExceedsBalance =
    nonRegularTransaction.tx_type === 'withdrawal' &&
    nonRegularTransaction.amount !== '' &&
    Number.isFinite(requestedNonRegularAmount) &&
    requestedNonRegularAmount > availableSavingsBalance;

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
      const response = await api.post('/transactions/deposit', {
        member_id: Number(selectedMemberId),
        account_type: 'share',
        tx_type: 'deposit',
        share_qty: requestedShareQuantity,
        payment_method: 'bank_transfer',
        reference_no: shareReferenceNo,
        remarks: 'Member self-service share purchase',
      });
      setShareQuantity('1');
      setShareReferenceNo('');
      onNotify(
        'success',
        response.data.status === 'pending'
          ? `Request for ${requestedShareQuantity} share${requestedShareQuantity === 1 ? '' : 's'} (${Number(response.data.amount).toLocaleString()} ETB) submitted for accountant / bank verification.`
          : `Purchased ${requestedShareQuantity} share${requestedShareQuantity === 1 ? '' : 's'} for ${Number(response.data.amount).toLocaleString()} ETB.`
      );
      await loadPassbook(selectedMemberId);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Share purchase failed.');
    } finally {
      setSharePurchaseSubmitting(false);
    }
  };

  const handleNonRegularTransaction = async (event) => {
    event.preventDefault();
    if (!selectedMemberId || !selectedMemberIsActive || savingsLockedForMember) return;

    if (!Number.isFinite(requestedNonRegularAmount) || requestedNonRegularAmount <= 0) {
      onNotify('error', 'Enter a transaction amount greater than zero.');
      return;
    }
    if (nonRegularWithdrawalExceedsBalance) {
      onNotify('error', `Insufficient savings balance. Available balance: ${availableSavingsBalance.toLocaleString()} ETB.`);
      return;
    }

    setNonRegularTransactionSubmitting(true);
    try {
      const paymentMethod = isMember ? 'bank_transfer' : nonRegularTransaction.payment_method;
      const endpoint = isMember
        ? nonRegularTransaction.tx_type === 'withdrawal'
          ? '/transactions/withdrawal'
          : '/transactions/deposit'
        : '/savings/transaction';
      const response = await api.post(endpoint, {
        ...nonRegularTransaction,
        account_type: 'non_regular_saving',
        amount: requestedNonRegularAmount,
        payment_method: paymentMethod,
        payroll_period:
          !isMember &&
          nonRegularTransaction.tx_type === 'deposit' &&
          paymentMethod === 'payroll_deduction'
            ? `${targetPeriod.month_name}/${targetPeriod.budget_year}`
            : '',
        month_name: targetPeriod.month_name,
        budget_year: Number(targetPeriod.budget_year),
        member_id: Number(selectedMemberId),
      });
      onNotify(
        'success',
        response.data.status === 'pending'
          ? response.data.message
          : response.data.message || 'Non-Regular saving transaction recorded.'
      );
      setNonRegularTransaction((current) => ({
        ...current,
        amount: '',
        reference_no: '',
        remarks: '',
      }));
      await Promise.all([loadPassbook(selectedMemberId), onRefresh()]);
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Non-Regular saving transaction failed.');
    } finally {
      setNonRegularTransactionSubmitting(false);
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
    if (savingsLockedForMember) {
      onNotify('error', 'Please purchase your initial share(s) first before starting savings.');
      return;
    }
    const monthlyRegularSaving = Number(savingPlanAmount);
    if (!Number.isFinite(monthlyRegularSaving) || monthlyRegularSaving < 100) {
      onNotify('error', 'Monthly saving plan must be at least 100 ETB.');
      return;
    }
    if (savingPlanType === 'regular_saving' && !selectedMemberHasInitialShares) {
      onNotify('error', 'Member must purchase at least 1 share before starting a regular saving plan.');
      return;
    }
    setSavingPlanSubmitting(true);
    try {
      if (savingPlanType === 'regular_saving' && !(await refreshTargetMonthlyWindow())) {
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
        reference_no: savingPlanReferenceNo,
      });
      setSavingPlanReferenceNo('');
      onNotify('success', res.data.message);
      await Promise.all([loadPassbook(selectedMemberId), onRefresh()]);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to update monthly saving plan.');
    } finally {
      setSavingPlanSubmitting(false);
    }
  };

  const handleRunInterest = async () => {
    const period = window.prompt('Enter Payroll Period (e.g. January/2026):', '');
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
          <div className="min-w-[260px]">
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              {t('Select Member Passbook')}
            </label>
            <select
              value={selectedMemberId}
              onChange={(e) => {
                setSelectedMemberId(e.target.value);
                setNonRegularTransactionMemberId(null);
              }}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="">{t('-- Choose Member --')}</option>
              {membersList.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.member_code} - {m.full_name} ({m.status})
                </option>
              ))}
            </select>
          </div>

          {canRunInterest && regularSavingEnabled && (
            <button
              onClick={handleRunInterest}
              className="inline-flex items-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              <Sparkles size={16} /> {t('Run Monthly Saving Interest', { rate: savingRate })}
            </button>
          )}
        </div>
      )}

      {canManageSavingPlan &&
        selectedMemberId &&
        !regularSavingWindowOpen &&
        savingPlanType === 'regular_saving' && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          {monthlyWindowsLoading
            ? `Checking the regular saving window for ${targetPeriod.month_name}/${targetPeriod.budget_year}...`
            : `The regular saving window for ${targetPeriod.month_name}/${targetPeriod.budget_year} is currently closed.`}
          {!monthlyWindowsLoading && ' Regular saving plan changes are locked until the window opens.'}
        </div>
      )}

      {isMember && selectedMemberId && selectedMemberIsActive && !selectedMemberHasInitialShares && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          Please purchase your initial share(s) first before starting savings.
        </div>
      )}

      {isMember && selectedMemberId && selectedMemberIsActive && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800">{t('Buy Share / Share Capital')}</h3>
          <p className="mt-1 text-sm text-slate-600">
            {Number.isFinite(sharePrice) && sharePrice > 0
              ? `Each share costs ${sharePrice.toLocaleString()} ETB. Share purchase requests require staff approval before balances update.`
              : 'The share price is unavailable. Please contact an accountant before purchasing.'}
          </p>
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
                value={shareQuantity}
                onChange={(event) => setShareQuantity(event.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div className="w-full sm:max-w-xs">
              <label htmlFor="member-share-reference" className="block text-xs font-semibold text-slate-600 mb-1">
                {t('Bank Slip / Payroll Reference')}
              </label>
              <input
                id="member-share-reference"
                maxLength="200"
                value={shareReferenceNo}
                onChange={(event) => setShareReferenceNo(event.target.value)}
                placeholder={t('Optional reference number')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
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
              {sharePurchaseSubmitting ? t('Processing…') : t('Buy Shares')}
            </button>
          </form>
        </div>
      )}

      {canManageSavingPlan && selectedMemberId && selectedMemberIsActive && (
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
                  setNonRegularTransactionMemberId(
                    savingType === 'non_regular_saving' ? selectedMemberId : null
                  );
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
                    'The 15% interest loan is unavailable; the current 10% service-charge loan remains available.'}{' '}
                  {isMember
                    ? 'This plan and initial contribution remain pending accountant / bank verification until approved; approved plans are included in future payroll deductions.'
                    : 'Submitting posts this amount as a deposit now and sets it for future payroll deductions.'}
                </p>
                <form onSubmit={handleSavingPlanUpdate}>
                  <fieldset
                    disabled={savingsLockedForMember || !selectedSavingTypeEnabled}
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
                        disabled={savingPlanType === 'regular_saving' && !regularSavingWindowOpen}
                        onChange={(e) => setInterestPreference(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                      >
                        <option value="conventional">{t('Conventional (with interest)')}</option>
                        <option value="interest_free">{t('Interest-Free / Sharia-Compliant')}</option>
                      </select>
                    </div>
                    <div className="w-full sm:max-w-xs">
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        {t('Monthly saving (minimum 100 ETB)')}
                      </label>
                      {savingPlanType === 'regular_saving' &&
                        !selectedMemberHasInitialShares &&
                        !isMember && (
                          <p className="mb-1 text-xs text-amber-700">Purchase at least one share to activate this plan.</p>
                        )}
                      {savingPlanType === 'regular_saving' && !regularSavingWindowOpen && (
                        <p className="mb-1 text-xs text-amber-700">
                          The {targetPeriod.month_name}/{targetPeriod.budget_year} window is closed; regular plan changes and deposits are locked.
                        </p>
                      )}
                      <input
                        type="number"
                        min="100"
                        step="0.01"
                        required
                        disabled={
                          savingPlanType === 'regular_saving' &&
                          (!selectedMemberHasInitialShares || !regularSavingWindowOpen)
                        }
                        value={savingPlanAmount}
                        onChange={(e) => setSavingPlanAmount(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      />
                    </div>
                    {isMember && (
                      <div className="w-full sm:max-w-xs">
                        <label htmlFor="monthly-saving-reference" className="block text-xs font-semibold text-slate-600 mb-1">
                          {t('Bank Slip / Payroll Reference')}
                        </label>
                        <input
                          id="monthly-saving-reference"
                          maxLength="200"
                          value={savingPlanReferenceNo}
                          onChange={(event) => setSavingPlanReferenceNo(event.target.value)}
                          placeholder={t('Optional reference number')}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={
                        savingsLockedForMember ||
                        !selectedSavingTypeEnabled ||
                        savingPlanSubmitting ||
                        (savingPlanType === 'regular_saving' &&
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

      {canManageSavingPlan &&
        selectedMemberId &&
        selectedMemberIsActive &&
        nonRegularSavingEnabled &&
        showNonRegularTransactionForm && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
            <h3 className="text-lg font-bold text-slate-800 mb-2">{t('Deposit / Withdraw Non-Regular Savings')}</h3>
            {isMember && (
              <p className="mb-4 text-sm text-slate-600">
                {t('Member transactions remain pending until accountant verification.')}
              </p>
            )}
            <form onSubmit={handleNonRegularTransaction}>
              <fieldset
                disabled={savingsLockedForMember || nonRegularTransactionSubmitting}
                className="flex flex-col lg:flex-row lg:flex-wrap lg:items-end gap-3"
              >
                <div className="w-full sm:max-w-xs">
                  <label htmlFor="non-regular-transaction-type" className="block text-xs font-semibold text-slate-600 mb-1">
                    {t('Transaction type')}
                  </label>
                  <select
                    id="non-regular-transaction-type"
                    value={nonRegularTransaction.tx_type}
                    onChange={(event) =>
                      setNonRegularTransaction((current) => ({
                        ...current,
                        tx_type: event.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="deposit">{t('Deposit')}</option>
                    <option value="withdrawal">{t('Withdrawal')}</option>
                  </select>
                </div>
                <div className="w-full sm:max-w-xs">
                  <label htmlFor="non-regular-transaction-amount" className="block text-xs font-semibold text-slate-600 mb-1">
                    {t('Amount (ETB)')}
                  </label>
                  <input
                    id="non-regular-transaction-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={nonRegularTransaction.amount}
                    onChange={(event) =>
                      setNonRegularTransaction((current) => ({
                        ...current,
                        amount: event.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  {nonRegularWithdrawalExceedsBalance && (
                    <p role="alert" className="mt-1 text-xs font-medium text-red-700">
                      {t('Available savings balance: {{amount}} ETB.', { amount: availableSavingsBalance.toLocaleString() })}
                    </p>
                  )}
                </div>
                {isMember ? (
                  <div className="w-full sm:max-w-xs">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Payment method')}</label>
                    <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                      {t('Bank Transfer')}
                    </p>
                  </div>
                ) : (
                  <div className="w-full sm:max-w-xs">
                    <label htmlFor="non-regular-payment-method" className="block text-xs font-semibold text-slate-600 mb-1">
                      {t('Payment method')}
                    </label>
                    <select
                      id="non-regular-payment-method"
                      value={nonRegularTransaction.payment_method}
                      onChange={(event) =>
                        setNonRegularTransaction((current) => ({
                          ...current,
                          payment_method: event.target.value,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="payroll_deduction">{t('Payroll Deduction')}</option>
                      <option value="bank_transfer">{t('Bank Transfer (CBE)')}</option>
                    </select>
                  </div>
                )}
                <div className="w-full sm:max-w-xs">
                  <label htmlFor="non-regular-transaction-reference" className="block text-xs font-semibold text-slate-600 mb-1">
                    {nonRegularTransaction.tx_type === 'withdrawal'
                      ? t('Payout Reference (if available)')
                      : t('Bank Slip / Payroll Reference')}
                  </label>
                  <input
                    id="non-regular-transaction-reference"
                    maxLength="200"
                    value={nonRegularTransaction.reference_no}
                    onChange={(event) =>
                      setNonRegularTransaction((current) => ({
                        ...current,
                        reference_no: event.target.value,
                      }))
                    }
                    placeholder={t('Optional reference number')}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="w-full sm:max-w-xs">
                  <label htmlFor="non-regular-transaction-remarks" className="block text-xs font-semibold text-slate-600 mb-1">
                    {t('Remarks')}
                  </label>
                  <input
                    id="non-regular-transaction-remarks"
                    value={nonRegularTransaction.remarks}
                    onChange={(event) =>
                      setNonRegularTransaction((current) => ({
                        ...current,
                        remarks: event.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={
                    savingsLockedForMember ||
                    nonRegularTransactionSubmitting ||
                    nonRegularWithdrawalExceedsBalance
                  }
                  className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {nonRegularTransactionSubmitting ? t('Submitting…') : t('Submit Transaction')}
                </button>
              </fieldset>
            </form>
          </div>
        )}

    </div>
  );
}