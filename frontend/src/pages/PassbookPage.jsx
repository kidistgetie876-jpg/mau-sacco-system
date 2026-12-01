import { useEffect, useState } from 'react';
import { BookOpen, Sparkles } from 'lucide-react';
import api from '../api/client';

export default function PassbookPage({ user, memberProfile, membersList, settings = [], onRefresh, onNotify }) {
  const isMember = user.role === 'member';
  const canPost = ['accountant', 'chairperson'].includes(user.role);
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
  const initialAccountType = regularSavingEnabled
    ? 'regular_saving'
    : nonRegularSavingEnabled
      ? 'non_regular_saving'
      : 'share';

  const [selectedMemberId, setSelectedMemberId] = useState(() => {
    if (isMember && memberProfile) return String(memberProfile.id);
    return membersList[0] ? String(membersList[0].id) : '';
  });
  const selectedMember = membersList.find((member) => String(member.id) === selectedMemberId);
  const selectedMemberIsActive = isMember
    ? memberProfile?.status === 'active'
    : selectedMember?.status === 'active';
  const [passbook, setPassbook] = useState(null);
  const [savingWindow, setSavingWindow] = useState(null);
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
    Number(selectedMemberData?.monthly_salary ?? 0) +
    Number(selectedMemberData?.regular_saving_balance ?? 0) +
    Number(selectedMemberData?.non_regular_saving_balance ?? 0) +
    Number(selectedMemberData?.share_balance ?? 0)
  ).toFixed(2));
  const selectedMemberShareCount = Number(selectedMemberData?.share_count ?? 0);
  const canManageSavingPlan = ['accountant', 'member'].includes(user.role);
  const canManageTransactions = ['accountant', 'member'].includes(user.role);
  const regularSavingWindowOpen = savingWindow?.is_open === true;
  const [savingPlanAmount, setSavingPlanAmount] = useState('');
  const [savingPlanType, setSavingPlanType] = useState('regular_saving');
  const [interestPreference, setInterestPreference] = useState('conventional');
  const [savingPlanSubmitting, setSavingPlanSubmitting] = useState(false);
  const [shareQuantity, setShareQuantity] = useState('1');
  const [sharePurchaseSubmitting, setSharePurchaseSubmitting] = useState(false);
  const requestedShareQuantity = Number(shareQuantity);
  const canPurchaseShare =
    Number.isSafeInteger(requestedShareQuantity) &&
    requestedShareQuantity >= 1 &&
    Number.isFinite(sharePrice) &&
    sharePrice > 0 &&
    !sharePurchaseSubmitting;

  const [txForm, setTxForm] = useState({
    account_type: initialAccountType,
    tx_type: 'deposit',
    amount: '',
    share_qty: '',
    payment_method: 'payroll_deduction',
    payroll_period: '',
    reference_no: '',
    remarks: '',
  });

  const loadPassbook = async (id) => {
    if (!id) return;
    try {
      const res = await api.get(`/savings/${id}/passbook`);
      setPassbook(res.data);
      setSavingWindow(res.data.saving_window);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Could not load passbook.');
    }
  };

  const handleSharePurchase = async (event) => {
    event.preventDefault();
    if (!selectedMemberId || !selectedMemberIsActive || !canPurchaseShare) return;

    setSharePurchaseSubmitting(true);
    try {
      const response = await api.post('/savings/transaction', {
        member_id: Number(selectedMemberId),
        account_type: 'share',
        tx_type: 'deposit',
        share_qty: requestedShareQuantity,
        payment_method: 'bank_transfer',
        remarks: 'Member self-service share purchase',
      });
      setShareQuantity('1');
      onNotify(
        'success',
        `Purchased ${requestedShareQuantity} share${requestedShareQuantity === 1 ? '' : 's'} for ${Number(response.data.amount).toLocaleString()} ETB.`
      );
      await loadPassbook(selectedMemberId);
      onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Share purchase failed.');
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
    const typeEnabled =
      txForm.account_type === 'share' ||
      (txForm.account_type === 'regular_saving' && regularSavingEnabled) ||
      (txForm.account_type === 'non_regular_saving' && nonRegularSavingEnabled);
    if (!typeEnabled) {
      setTxForm((previous) => ({
        ...previous,
        account_type: regularSavingEnabled
          ? 'regular_saving'
          : nonRegularSavingEnabled
            ? 'non_regular_saving'
            : 'share',
        tx_type: 'deposit',
      }));
    }
  }, [txForm.account_type, regularSavingEnabled, nonRegularSavingEnabled]);

  useEffect(() => {
    if (selectedMemberId) loadPassbook(selectedMemberId);
  }, [selectedMemberId]);

  useEffect(() => {
    if (!selectedMemberId) return undefined;

    let active = true;
    let failureNotified = false;
    const refreshPassbook = async () => {
      try {
        const response = await api.get(`/savings/${selectedMemberId}/passbook`);
        if (active) {
          setPassbook(response.data);
          setSavingWindow(response.data.saving_window);
          failureNotified = false;
        }
      } catch (error) {
        if (active && !failureNotified) {
          onNotify('error', error.response?.data?.error || 'Could not refresh the passbook.');
          failureNotified = true;
        }
      }
    };

    const intervalId = window.setInterval(refreshPassbook, 60000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [selectedMemberId, onNotify]);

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

  useEffect(() => {
    if (
      isMember &&
      passbook &&
      String(passbook.member.id) === selectedMemberId &&
      txForm.account_type === 'regular_saving' &&
      !regularSavingWindowOpen &&
      nonRegularSavingEnabled
    ) {
      setTxForm((previous) => ({ ...previous, account_type: 'non_regular_saving' }));
    }
  }, [
    isMember,
    passbook,
    selectedMemberId,
    txForm.account_type,
    regularSavingWindowOpen,
    nonRegularSavingEnabled,
  ]);

  const handleTransaction = async (e) => {
    e.preventDefault();
    if (isMember && txForm.account_type === 'regular_saving' && !regularSavingWindowOpen) {
      onNotify(
        'error',
        'Monthly regular saving window is currently closed. Please wait for the chairperson to open this month’s window.'
      );
      return;
    }
    if (
      txForm.account_type === 'regular_saving' &&
      txForm.tx_type === 'deposit' &&
      selectedMemberShareCount < 1
    ) {
      onNotify('error', 'Member must purchase at least 1 share before starting regular saving.');
      return;
    }
    try {
      await api.post('/savings/transaction', {
        ...txForm,
        payment_method: isMember ? 'bank_transfer' : txForm.payment_method,
        member_id: Number(selectedMemberId),
      });
      onNotify('success', 'Passbook transaction recorded.');
      setTxForm({ ...txForm, amount: '', share_qty: '', reference_no: '', remarks: '' });
      await Promise.all([loadPassbook(selectedMemberId), onRefresh()]);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Transaction failed.');
    }
  };

  const handleSavingPlanUpdate = async (e) => {
    e.preventDefault();
    const monthlyRegularSaving = Number(savingPlanAmount);
    if (!Number.isFinite(monthlyRegularSaving) || monthlyRegularSaving < 100) {
      onNotify('error', 'Monthly saving plan must be at least 100 ETB.');
      return;
    }
    if (savingPlanType === 'regular_saving' && selectedMemberShareCount < 1) {
      onNotify('error', 'Member must purchase at least 1 share before starting a regular saving plan.');
      return;
    }

    setSavingPlanSubmitting(true);
    try {
      const res = await api.patch(`/savings/${selectedMemberId}/saving-plan`, {
        monthly_regular_saving: monthlyRegularSaving,
        account_type: savingPlanType,
        interest_preference: interestPreference,
      });
      onNotify('success', res.data.message);
      await Promise.all([loadPassbook(selectedMemberId), onRefresh()]);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to update monthly saving plan.');
    } finally {
      setSavingPlanSubmitting(false);
    }
  };

  const handleRunInterest = async () => {
    const period = window.prompt('Enter Payroll Period (e.g. Hidar/2019):', '');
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

  const passbookTransactionsWithTotals = passbook
    ? (() => {
        const balances = {
          regular_saving: Number(passbook.member.regular_saving_balance ?? 0),
          non_regular_saving: Number(passbook.member.non_regular_saving_balance ?? 0),
          share: Number(passbook.member.share_balance ?? 0),
        };
        const memberSalary = Number(passbook.member.monthly_salary ?? 0);
        const accountBalanceKeys = {
          regular_saving: 'regular_saving',
          non_regular_saving: 'non_regular_saving',
          share: 'share',
        };

        return passbook.transactions.map((transaction) => {
          const totalBalanceAfter = Number(
            (
              memberSalary +
              balances.regular_saving +
              balances.non_regular_saving +
              balances.share
            ).toFixed(2)
          );
          const balanceKey = accountBalanceKeys[transaction.account_type];
          const amount = Number(transaction.amount ?? 0);
          const transactionEffect =
            transaction.tx_type === 'withdrawal'
              ? -amount
              : ['deposit', 'interest', 'dividend'].includes(transaction.tx_type)
                ? amount
                : 0;

          if (balanceKey && transactionEffect !== 0) {
            balances[balanceKey] = Number((balances[balanceKey] - transactionEffect).toFixed(2));
          }

          return { ...transaction, total_balance_after: totalBalanceAfter };
        });
      })()
    : [];

  return (
    <div className="space-y-6">
      {isMember && selectedMemberData && (
        <section className="rounded-xl bg-gradient-to-r from-blue-950 via-blue-900 to-teal-800 p-5 text-white shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-blue-100">Member Savings Summary</p>
              <h2 className="mt-1 text-xl font-bold">{selectedMemberData.full_name || user.full_name}</h2>
            </div>
            <p className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold">
              Member ID: {selectedMemberData.member_code || selectedMemberData.id}
            </p>
          </div>
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <div className="rounded-lg bg-white/10 p-3">
              <p className="text-xs font-medium text-blue-100">Monthly Salary</p>
              <p className="mt-1 text-lg font-bold">
                {Number(selectedMemberData.monthly_salary ?? 0).toLocaleString()} ETB
              </p>
            </div>
            <div className="rounded-lg bg-white/10 p-3">
              <p className="text-xs font-medium text-blue-100">Planned Monthly {selectedSavingType} Saving</p>
              <p className="mt-1 text-lg font-bold">
                {Number(selectedMemberData.monthly_regular_saving ?? 0).toLocaleString()} ETB
              </p>
            </div>
            <div className="rounded-lg bg-white/10 p-3">
              <p className="text-xs font-medium text-blue-100">Regular Savings Balance</p>
              <p className="mt-1 text-lg font-bold">
                {Number(selectedMemberData.regular_saving_balance ?? 0).toLocaleString()} ETB
              </p>
            </div>
            <div className="rounded-lg bg-white/10 p-3">
              <p className="text-xs font-medium text-blue-100">Non-Regular Savings Balance</p>
              <p className="mt-1 text-lg font-bold">
                {Number(selectedMemberData.non_regular_saving_balance ?? 0).toLocaleString()} ETB
              </p>
            </div>
            <div className="rounded-lg bg-white/10 p-3">
              <p className="text-xs font-medium text-blue-100">Total (አጠቃላይ ድምር)</p>
              <p className="mt-1 text-lg font-bold">
                {selectedMemberCombinedTotal.toLocaleString()} ETB
              </p>
            </div>
            <div className="rounded-lg bg-white/10 p-3">
              <p className="text-xs font-medium text-blue-100">Interest Preference</p>
              <p className="mt-1 text-lg font-bold">
                {selectedInterestPreference === 'interest_free'
                  ? 'Interest-Free · 0%'
                  : `Conventional · ${savingRate}%`}
              </p>
              <p className="mt-1 text-xs text-blue-100">Annual rate applies to eligible Regular Savings.</p>
            </div>
          </div>
        </section>
      )}

      {!isMember && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-wrap gap-4 items-end justify-between">
          <div className="min-w-[260px]">
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Select Member Passbook
            </label>
            <select
              value={selectedMemberId}
              onChange={(e) => setSelectedMemberId(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="">-- Choose Member --</option>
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
              className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              <Sparkles size={16} /> Run Monthly {savingRate}% Saving Interest
            </button>
          )}
        </div>
      )}

      {canPost && selectedMemberId && !selectedMemberIsActive && (
        <div className="p-3.5 rounded-lg border border-amber-200 bg-amber-50 text-sm text-amber-800">
          Passbook transactions can only be posted for active members.
        </div>
      )}

      {isMember && selectedMemberId && savingWindow && !regularSavingWindowOpen && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          Monthly regular saving window is currently closed. Please wait for the chairperson to open this month’s window.
          Non-Regular Savings remain available for deposits and withdrawals.
        </div>
      )}

      {selectedMemberId &&
        selectedMemberData &&
        savingPlanType === 'regular_saving' &&
        selectedMemberShareCount < 1 && (
          <div className="p-3.5 rounded-lg border border-amber-200 bg-amber-50 text-sm text-amber-800">
            Before starting Monthly Saving, purchase at least 1 share ({sharePrice} ETB/share).
            {isMember
              ? ' Use the Buy Share form below.'
              : canPost
                ? ' Record a Share Capital deposit below.'
                : ' Please ask an accountant to record the share purchase.'}
          </div>
        )}

      {isMember && selectedMemberId && selectedMemberIsActive && selectedMemberShareCount < 1 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800">Buy Share / Share Capital</h3>
          <p className="mt-1 text-sm text-slate-600">
            {Number.isFinite(sharePrice) && sharePrice > 0
              ? `Each share costs ${sharePrice.toLocaleString()} ETB. Your share balance and passbook will update after purchase.`
              : 'The share price is unavailable. Please contact an accountant before purchasing.'}
          </p>
          <form onSubmit={handleSharePurchase} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="w-full sm:max-w-xs">
              <label htmlFor="member-share-quantity" className="block text-xs font-semibold text-slate-600 mb-1">
                Number of shares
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
            <p className="text-sm font-semibold text-blue-900">
              Total: {Number.isFinite(sharePrice) && sharePrice > 0 && Number.isSafeInteger(requestedShareQuantity) && requestedShareQuantity >= 1
                ? (requestedShareQuantity * sharePrice).toLocaleString()
                : '—'} ETB
            </p>
            <button
              type="submit"
              disabled={!canPurchaseShare}
              className="px-4 py-2 bg-indigo-700 hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50 text-white text-sm font-semibold rounded-lg"
            >
              {sharePurchaseSubmitting ? 'Processing…' : 'Buy Shares'}
            </button>
          </form>
        </div>
      )}

      {canManageSavingPlan &&
        (regularSavingEnabled || nonRegularSavingEnabled) &&
        selectedMemberId &&
        selectedMemberIsActive && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
            <h3 className="text-lg font-bold text-slate-800 mb-3">
              Start / Update Monthly Saving Plan (ETB/mo)
            </h3>
            <p className="mb-3 text-sm text-slate-600">
              {savingPlanType === 'non_regular_saving'
                ? 'Non-Regular savings earn 0% interest.'
                : interestPreference === 'interest_free'
                  ? 'Interest-Free preference applies 0% interest to Regular savings.'
                  : `Conventional Regular savings earn ${savingRate}% annual interest.`}{' '}
              {interestPreference === 'interest_free' &&
                'The 15% interest loan is unavailable; the current 10% service-charge loan remains available.'}{' '}
              Submitting posts this amount as a deposit now and sets it for future payroll deductions.
            </p>
            <form onSubmit={handleSavingPlanUpdate} className="flex flex-col lg:flex-row lg:items-end gap-3">
              <div className="w-full sm:max-w-xs">
                <label htmlFor="monthly-saving-type" className="block text-xs font-semibold text-slate-600 mb-1">
                  Savings type
                </label>
                <select
                  id="monthly-saving-type"
                  value={savingPlanType}
                  onChange={(e) => setSavingPlanType(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  {regularSavingEnabled && <option value="regular_saving">Regular Saving</option>}
                  {nonRegularSavingEnabled && <option value="non_regular_saving">Non-Regular Saving</option>}
                </select>
              </div>
              <div className="w-full sm:max-w-xs">
                <label htmlFor="savings-interest-preference" className="block text-xs font-semibold text-slate-600 mb-1">
                  Interest preference
                </label>
                <select
                  id="savings-interest-preference"
                  value={interestPreference}
                  onChange={(e) => setInterestPreference(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="conventional">Conventional (with interest)</option>
                  <option value="interest_free">Interest-Free / Sharia-Compliant</option>
                </select>
              </div>
              <div className="w-full sm:max-w-xs">
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Monthly saving (minimum 100 ETB)
                </label>
                {savingPlanType === 'regular_saving' && selectedMemberShareCount < 1 && (
                  <p className="mb-1 text-xs text-amber-700">Purchase at least one share to activate this plan.</p>
                )}
                {savingPlanType === 'regular_saving' && !regularSavingWindowOpen && (
                  <p className="mb-1 text-xs text-amber-700">
                    The monthly window is closed; regular plan changes and deposits are locked.
                  </p>
                )}
                <input
                  type="number"
                  min="100"
                  step="0.01"
                  required
                  disabled={
                    savingPlanType === 'regular_saving' &&
                    (selectedMemberShareCount < 1 || !regularSavingWindowOpen)
                  }
                  value={savingPlanAmount}
                  onChange={(e) => setSavingPlanAmount(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={
                  savingPlanSubmitting ||
                  (savingPlanType === 'regular_saving' &&
                    (selectedMemberShareCount < 1 || !regularSavingWindowOpen))
                }
                className="px-4 py-2 bg-blue-900 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {savingPlanSubmitting ? 'Saving...' : 'Save Monthly Plan'}
              </button>
            </form>
          </div>
        )}

      {canManageTransactions && selectedMemberId && selectedMemberIsActive && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-4">
            {isMember ? 'Deposit / Withdraw Savings' : 'Record Saving / Share Transaction'}
          </h3>
          <form onSubmit={handleTransaction} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Account Type</label>
                <select
                  value={txForm.account_type}
                  onChange={(e) => {
                    const accountType = e.target.value;
                    setTxForm({
                      ...txForm,
                      account_type: accountType,
                      tx_type: accountType === 'regular_saving' ? 'deposit' : txForm.tx_type,
                    });
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  {regularSavingEnabled && (
                    <option value="regular_saving" disabled={isMember && !regularSavingWindowOpen}>
                      Regular Saving (መደበኛ ቁጠባ){isMember && !regularSavingWindowOpen ? ' — Window Closed' : ''}
                    </option>
                  )}
                  {nonRegularSavingEnabled && (
                    <option value="non_regular_saving">Non-Regular Saving</option>
                  )}
                  {canPost && <option value="share">Share Capital (ዕጣ)</option>}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Transaction Type</label>
                <select
                  value={txForm.tx_type}
                  onChange={(e) => setTxForm({ ...txForm, tx_type: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="deposit">Deposit (ገቢ)</option>
                  <option value="withdrawal" disabled={txForm.account_type === 'share'}>
                    Withdrawal (ወጪ)
                  </option>
                </select>
              </div>
              {txForm.account_type === 'share' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Share Qty (የዕጣ ብዛት)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={txForm.share_qty}
                    onChange={(e) => setTxForm({ ...txForm, share_qty: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (ETB)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={txForm.amount}
                    onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              )}
              {!isMember && <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Method</label>
                <select
                  value={txForm.payment_method}
                  onChange={(e) => setTxForm({ ...txForm, payment_method: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="payroll_deduction">Payroll Deduction</option>
                  <option value="bank_transfer">Bank Transfer (CBE)</option>
                </select>
              </div>}
              {isMember && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Method</label>
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                    Bank Transfer
                  </p>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Payroll Period</label>
                <input
                  value={txForm.payroll_period}
                  required={
                    !isMember &&
                    txForm.account_type !== 'share' &&
                    txForm.tx_type === 'deposit' &&
                    txForm.payment_method === 'payroll_deduction'
                  }
                  onChange={(e) => setTxForm({ ...txForm, payroll_period: e.target.value })}
                  placeholder="e.g. Tikimt/2019"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Bank Reference</label>
                <input
                  value={txForm.reference_no}
                  onChange={(e) => setTxForm({ ...txForm, reference_no: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Remarks</label>
                <input
                  value={txForm.remarks}
                  onChange={(e) => setTxForm({ ...txForm, remarks: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={
                (txForm.account_type === 'regular_saving' && !regularSavingWindowOpen) ||
                (txForm.account_type === 'regular_saving' &&
                  txForm.tx_type === 'deposit' &&
                  selectedMemberShareCount < 1)
              }
              className="px-4 py-2 bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              Post Transaction
            </button>
          </form>
        </div>
      )}

      {passbook && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex flex-wrap justify-between items-center gap-4 mb-4">
            <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <BookOpen size={20} className="text-blue-900" />
              Passbook — {passbook.member.full_name} ({passbook.member.member_code})
            </h3>
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              <span className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-800">
                Total: {Number((
                  Number(passbook.member.monthly_salary ?? 0) +
                  Number(passbook.member.regular_saving_balance ?? 0) +
                  Number(passbook.member.non_regular_saving_balance ?? 0) +
                  Number(passbook.member.share_balance ?? 0)
                ).toFixed(2)).toLocaleString()} ETB
              </span>
              <span className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-900">
                Regular: {passbook.member.regular_saving_balance.toLocaleString()} ETB
              </span>
              <span className="px-3 py-1.5 rounded-lg bg-teal-50 text-teal-800">
                Non-Regular: {passbook.member.non_regular_saving_balance.toLocaleString()} ETB
              </span>
              <span className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-800">
                Shares: {passbook.member.share_balance.toLocaleString()} ETB ({passbook.member.share_count})
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
                <tr>
                  <th className="px-3 py-3">Date (ቀን)</th>
                  <th className="px-3 py-3">Account</th>
                  <th className="px-3 py-3">Type (Deposit / Payroll / Withdrawal)</th>
                  <th className="px-3 py-3">Shares</th>
                  <th className="px-3 py-3">Amount (ETB)</th>
                  <th className="px-3 py-3">Balance (ቀሪ)</th>
                  <th className="px-3 py-3">Total (አጠቃላይ)</th>
                  <th className="px-3 py-3">Payroll Period / Reference / Remarks</th>
                  <th className="px-3 py-3">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {passbook.transactions.length === 0 && (
                  <tr>
                    <td colSpan="9" className="px-4 py-6 text-center text-slate-400">
                      No passbook entries yet.
                    </td>
                  </tr>
                )}
                {passbookTransactionsWithTotals.map((t) => (
                  <tr key={t.id}>
                    <td className="px-3 py-3 text-slate-600">
                      {new Date(t.tx_date).toLocaleDateString()}
                    </td>
                    <td className="px-3 py-3 capitalize">{t.account_type.replace('_', ' ')}</td>
                    <td className="px-3 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          t.tx_type === 'withdrawal'
                            ? 'bg-red-100 text-red-700'
                            : t.tx_type === 'interest'
                            ? 'bg-teal-100 text-teal-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {t.tx_type === 'deposit' && t.payment_method === 'payroll_deduction'
                          ? 'Payroll Deposit'
                          : t.tx_type.charAt(0).toUpperCase() + t.tx_type.slice(1)}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      {t.share_qty > 0 ? `${t.share_qty} × ${t.unit_share_price}` : '-'}
                    </td>
                    <td className={`px-3 py-3 font-semibold ${t.tx_type === 'withdrawal' ? 'text-red-700' : ''}`}>
                      {t.tx_type === 'withdrawal' ? '-' : ''}
                      {t.amount.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 font-bold text-blue-900">
                      {t.balance_after == null ? '—' : t.balance_after.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 font-bold text-teal-900">
                      {t.total_balance_after.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 text-slate-600">
                      {t.payroll_period ? `[${t.payroll_period}] ` : ''}
                      {t.reference_no ? `${t.reference_no} · ` : ''}
                      {t.remarks || '-'}
                    </td>
                    <td className="px-3 py-3 text-slate-500">{t.recorded_by_name || 'System'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}