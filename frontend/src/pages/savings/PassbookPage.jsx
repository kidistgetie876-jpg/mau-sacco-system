import { useEffect, useState } from 'react';
import { BookOpen, Printer } from 'lucide-react';
import api from '../../api/client';
import MemberSearchSelect from '../../components/MemberSearchSelect';
import { useLanguage } from '../../i18n/useLanguage';
import { formatAccountingNumber, formatEthiopianDate, getCurrencyUnit } from '../../utils/ethiopianAccounting';

function formatTransactionDate(transaction) {
  const value = transaction.tx_date || transaction.transaction_date || transaction.created_at;
  if (!value) return '—';
  return formatEthiopianDate(value);
}

function formatPassbookAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? formatAccountingNumber(amount) : '—';
}

function formatPassbookBalance(value) {
  const balance = Number(value);
  return value == null || !Number.isFinite(balance) ? '—' : formatAccountingNumber(balance);
}

function isDebitTransaction(transaction) {
  return ['withdrawal', 'settlement'].includes(transaction.tx_type);
}

function isCreditTransaction(transaction) {
  return ['deposit', 'dividend', 'payment'].includes(transaction.tx_type);
}

function VerificationDetails({ transaction, t }) {
  const approvalStatus = transaction.approval_status;
  const approvalLabel = ['pending', 'rejected'].includes(approvalStatus)
    ? transaction.approval_status_label || t(approvalStatus === 'pending' ? 'Pending' : 'Rejected')
    : '';

  return (
    <div className="space-y-1">
      {approvalLabel && <span className="block font-semibold text-amber-800">{approvalLabel}</span>}
      <span className="block font-semibold">{transaction.recorded_by_name || t('System')}</span>
      {transaction.payroll_period && <span className="block">{transaction.payroll_period}</span>}
      {transaction.reference_no && <span className="block font-mono text-xs">{transaction.reference_no}</span>}
      {transaction.remarks && <span className="block">{transaction.remarks}</span>}
    </div>
  );
}

export default function PassbookPage({ user, memberProfile, membersList, onNotify }) {
  const { t } = useLanguage();
  const isMember = user.role === 'member';
  const [statementDate] = useState(() => formatEthiopianDate(new Date()));
  const [selectedMemberId, setSelectedMemberId] = useState(null);
  const [passbook, setPassbook] = useState(null);
  const [loadErrorMemberId, setLoadErrorMemberId] = useState('');
  const [accountFilter, setAccountFilter] = useState('all');
  const activeMemberId = isMember && memberProfile
    ? String(memberProfile.id)
    : selectedMemberId ?? (membersList[0] ? String(membersList[0].id) : '');

  useEffect(() => {
    if (!activeMemberId) return undefined;

    let active = true;
    const loadPassbook = async () => {
      try {
        const response = await api.get(`/passbook/${activeMemberId}`);
        if (active) {
          setPassbook(response.data);
          setLoadErrorMemberId('');
        }
      } catch (error) {
        if (active) {
          setPassbook(null);
          setLoadErrorMemberId(activeMemberId);
          onNotify('error', error.response?.data?.error || 'Could not load passbook.');
        }
      }
    };

    loadPassbook();
    const refreshOnFocus = () => {
      if (document.visibilityState === 'visible') loadPassbook();
    };
    window.addEventListener('focus', refreshOnFocus);
    const intervalId = window.setInterval(loadPassbook, 5000);
    return () => {
      active = false;
      window.removeEventListener('focus', refreshOnFocus);
      window.clearInterval(intervalId);
    };
  }, [activeMemberId, onNotify]);

  const expectedMember = isMember
    ? memberProfile
    : membersList.find((member) => String(member.id) === activeMemberId);
  const activePassbook = passbook &&
    String(passbook.member.id) === activeMemberId &&
    passbook.member.member_code === expectedMember?.member_code
    && passbook.source === 'sqlite'
    ? passbook
    : null;
  const passbookTransactions = Array.isArray(activePassbook?.transactions)
    ? activePassbook.transactions
    : [];
  const transactionsWithTotals = activePassbook
    ? (() => {
        const balances = {
          regular_saving: Number(activePassbook.member.regular_saving_balance ?? 0),
          non_regular_saving: Number(activePassbook.member.non_regular_saving_balance ?? 0),
          share: Number(activePassbook.member.share_balance ?? 0),
        };
        const accountBalanceKeys = {
          regular_saving: 'regular_saving',
          non_regular_saving: 'non_regular_saving',
          share: 'share',
        };

        return passbookTransactions.map((transaction) => {
          const totalBalanceAfter = Number(
            (
              balances.regular_saving +
              balances.non_regular_saving +
              balances.share
            ).toFixed(2)
          );
          const balanceKey = accountBalanceKeys[transaction.account_type];
          const recordedAmount = Number(transaction.amount ?? 0);
          const approvalStatus = transaction.approval_status ?? transaction.status ?? 'approved';
          const recordedShareQuantity = Number(
            transaction.share_qty ?? transaction.share_quantity ?? transaction.quantity ?? 0
          );
          const recordedUnitPrice = Number(transaction.unit_share_price ?? 0);
          const shareQuantity = Number.isSafeInteger(recordedShareQuantity) && recordedShareQuantity > 0
            ? recordedShareQuantity
            : Number.isSafeInteger(recordedAmount / recordedUnitPrice) &&
              recordedAmount / recordedUnitPrice > 0 &&
              recordedUnitPrice > 0
              ? recordedAmount / recordedUnitPrice
              : 0;
          const unitSharePrice = Number.isFinite(recordedUnitPrice) && recordedUnitPrice > 0
            ? recordedUnitPrice
            : shareQuantity > 0 && recordedAmount > 0
              ? recordedAmount / shareQuantity
              : 0;
          const amount = transaction.account_type === 'share' && recordedAmount <= 0
            ? shareQuantity * unitSharePrice
            : Number.isFinite(recordedAmount)
              ? recordedAmount
              : 0;
          const transactionEffect = approvalStatus &&
            approvalStatus !== 'approved'
            ? 0
            : transaction.tx_type === 'withdrawal'
              ? -amount
              : ['deposit', 'interest', 'dividend'].includes(transaction.tx_type)
                ? amount
                : 0;

          if (balanceKey && transactionEffect !== 0) {
            balances[balanceKey] = Number((balances[balanceKey] - transactionEffect).toFixed(2));
          }

          return {
            ...transaction,
            approval_status: approvalStatus,
            share_qty: shareQuantity,
            unit_share_price: unitSharePrice,
            share_total_amount: amount,
            amount,
            total_balance_after: totalBalanceAfter,
          };
        });
      })()
    : [];
  const accountTabs = [
    { value: 'all', label: t('All Transactions'), count: transactionsWithTotals.length },
    {
      value: 'regular_saving',
      label: t('Regular Saving'),
      count: transactionsWithTotals.filter((transaction) => transaction.account_type === 'regular_saving').length,
    },
    {
      value: 'non_regular_saving',
      label: t('Non-Regular Saving'),
      count: transactionsWithTotals.filter((transaction) => transaction.account_type === 'non_regular_saving').length,
    },
    {
      value: 'share',
      label: t('Shares'),
      count: transactionsWithTotals.filter((transaction) => transaction.account_type === 'share').length,
    },
    {
      value: 'registration_fee',
      label: t('Registration Fee'),
      count: transactionsWithTotals.filter((transaction) => transaction.account_type === 'registration_fee').length,
    },
  ];
  const visibleTransactions = accountFilter === 'all'
    ? transactionsWithTotals
    : transactionsWithTotals.filter((transaction) => transaction.account_type === accountFilter);

  const member = activePassbook?.member;
  const registrationFeeTotal = transactionsWithTotals
    .filter((transaction) => transaction.account_type === 'registration_fee')
    .reduce((total, transaction) => total + Number(transaction.amount || 0), 0);
  const totalBalance = member
    ? Number(
        activePassbook.balance_summary?.total_balance ??
        (
          Number(member.regular_saving_balance ?? 0) +
          Number(member.non_regular_saving_balance ?? 0) +
          Number(member.share_balance ?? 0)
        ).toFixed(2)
      )
    : 0;
  const filteredBalance = accountFilter === 'regular_saving'
    ? Number(member?.regular_saving_balance ?? 0)
    : accountFilter === 'non_regular_saving'
      ? Number(member?.non_regular_saving_balance ?? 0)
      : accountFilter === 'registration_fee'
        ? registrationFeeTotal
        : Number(member?.share_balance ?? 0);
  const visibleColumnCount = accountFilter === 'all' ? 11 : accountFilter === 'share' ? 7 : 6;
  const tableMinWidth = accountFilter === 'all'
    ? 'min-w-[1500px]'
    : accountFilter === 'share'
      ? 'min-w-[1150px]'
      : 'min-w-[900px]';

  const handlePrintPassbook = () => {
    const cleanup = () => document.body.classList.remove('printing-passbook');
    document.body.classList.add('printing-passbook');
    window.addEventListener('afterprint', cleanup, { once: true });
    window.print();
  };

  return (
    <section className="passbook-page space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <BookOpen size={24} className="text-blue-900" />
            {t(isMember ? 'Passbook' : 'Member Passbook')}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {t(isMember
              ? 'Review your savings, share balances, and complete transaction history.'
              : 'Review the selected member’s savings, share balances, and complete transaction history.')}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {!isMember && (
            <MemberSearchSelect
              members={membersList}
              value={activeMemberId}
              label={t('Select Member')}
              className="w-full sm:w-80"
              onChange={(memberId) => {
                setSelectedMemberId(memberId);
                setPassbook(null);
                setLoadErrorMemberId('');
              }}
            />
          )}
          {member && (
            <button
              type="button"
              onClick={handlePrintPassbook}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              <Printer size={16} aria-hidden="true" />
              {t('Print Passbook / Save as PDF')}
            </button>
          )}
        </div>
      </header>

      {member && (
        <article className="passbook-booklet overflow-hidden rounded-sm border border-slate-300 border-l-4 shadow-lg">
          <div className="passbook-booklet-header border-b-2 px-5 py-6 sm:px-8">
            <div className="flex flex-wrap items-center justify-between gap-5">
              <div className="flex items-center gap-4">
                <div className="passbook-brand-mark flex h-14 w-14 items-center justify-center rounded-full border-2">
                  <BookOpen size={28} aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.2em]">{t('Mekdela Amba University')}</p>
                  <h2 className="mt-1 text-lg font-extrabold uppercase tracking-wide sm:text-xl">
                    {t('Staff Saving and Credit Cooperative')}
                  </h2>
                  <p className="mt-1 text-xs font-semibold uppercase tracking-[0.16em]">
                    {t('Member Passbook / Account Statement')}
                  </p>
                </div>
              </div>
              <div className="min-w-36 border-l-2 pl-4 text-left sm:text-right">
                <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em]">{t('Statement Date')}</p>
                <p className="mt-1 text-sm font-semibold">{statementDate}</p>
                <p className="mt-2 text-[0.65rem] font-bold uppercase tracking-[0.16em]">{t('Currency')}</p>
                <p className="mt-1 text-sm font-semibold">{getCurrencyUnit()} · Ethiopian Birr</p>
              </div>
            </div>
          </div>

          <div className="passbook-particulars mx-5 mt-5 border sm:mx-8">
            <div className="passbook-section-label border-b px-4 py-2 text-xs font-bold uppercase tracking-[0.16em]">
              {t('Member Particulars')}
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5">
              <div className="passbook-particular border-b px-4 py-3 sm:border-r">
                <dt className="text-[0.65rem] font-bold uppercase tracking-wider">{t('Account Holder')}</dt>
                <dd className="mt-1 font-semibold">{member.full_name || '—'}</dd>
              </div>
              <div className="passbook-particular border-b px-4 py-3 sm:border-r">
                <dt className="text-[0.65rem] font-bold uppercase tracking-wider">{t('Member ID')}</dt>
                <dd className="mt-1 font-semibold">{member.member_code || '—'}</dd>
              </div>
              <div className="passbook-particular border-b px-4 py-3 sm:border-r lg:border-b-0">
                <dt className="text-[0.65rem] font-bold uppercase tracking-wider">{t('Membership Status')}</dt>
                <dd className="mt-1 font-semibold capitalize">{member.status || '—'}</dd>
              </div>
              <div className="passbook-particular border-b px-4 py-3 sm:border-r lg:border-b-0">
                <dt className="text-[0.65rem] font-bold uppercase tracking-wider">{t('Approved On')}</dt>
                <dd className="mt-1 font-semibold">
                  {member.approved_at ? formatTransactionDate({ tx_date: member.approved_at }) : '—'}
                </dd>
              </div>
              <div className="passbook-particular border-b px-4 py-3 lg:border-b-0">
                <dt className="text-[0.65rem] font-bold uppercase tracking-wider">{t('Account Type')}</dt>
                <dd className="mt-1 font-semibold">{t('Savings and Share Capital')}</dd>
              </div>
            </dl>
          </div>

          <div className="mx-5 mt-5 sm:mx-8">
            <div className="passbook-section-label border-b-2 px-1 pb-2 text-xs font-bold uppercase tracking-[0.16em]">
              {t('Passbook Accounts')}
            </div>
            <div className="passbook-account-tabs flex gap-1 overflow-x-auto border-b-2 p-1" role="tablist" aria-label={t('Passbook account views')}>
              {accountTabs.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  id={`passbook-tab-${tab.value}`}
                  role="tab"
                  aria-selected={accountFilter === tab.value}
                  aria-controls="passbook-ledger-panel"
                  onClick={() => setAccountFilter(tab.value)}
                  className={`shrink-0 px-3 py-2 text-xs font-bold sm:px-4 ${
                    accountFilter === tab.value ? 'passbook-filter-active' : 'passbook-filter-inactive'
                  }`}
                >
                  {tab.label}
                  <span className="ml-1 font-normal">({tab.count})</span>
                </button>
              ))}
            </div>
          </div>

          <div className="mx-5 mt-5 sm:mx-8">
            <div className="passbook-section-label border-b-2 px-1 pb-2 text-xs font-bold uppercase tracking-[0.16em]">
              {t(accountFilter === 'registration_fee' ? 'Total Registration Fees' : 'Account Balance Summary')}
            </div>
            {accountFilter === 'all' ? (
              <div className="passbook-balances grid grid-cols-1 border-b-2 sm:grid-cols-2 lg:grid-cols-4">
                <div className="passbook-balance-cell border-b px-4 py-4 sm:border-r lg:border-b-0">
                  <p className="text-[0.65rem] font-bold uppercase tracking-wider">{t('Total Balance')}</p>
                  <p className="mt-2 text-xl font-extrabold tabular-nums">
                    {formatAccountingNumber(totalBalance)} <span className="text-xs font-semibold">{getCurrencyUnit()}</span>
                  </p>
                </div>
                <div className="passbook-balance-cell border-b px-4 py-4 lg:border-r lg:border-b-0">
                  <p className="text-[0.65rem] font-bold uppercase tracking-wider">{t('Regular Saving')}</p>
                  <p className="mt-2 text-xl font-extrabold tabular-nums">
                    {formatAccountingNumber(member.regular_saving_balance ?? 0)} <span className="text-xs font-semibold">{getCurrencyUnit()}</span>
                  </p>
                </div>
                <div className="passbook-balance-cell border-b px-4 py-4 sm:border-r lg:border-b-0">
                  <p className="text-[0.65rem] font-bold uppercase tracking-wider">{t('Non-Regular Saving')}</p>
                  <p className="mt-2 text-xl font-extrabold tabular-nums">
                    {formatAccountingNumber(member.non_regular_saving_balance ?? 0)} <span className="text-xs font-semibold">{getCurrencyUnit()}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAccountFilter('share')}
                  aria-label={t('Show share transactions')}
                  className="passbook-balance-cell w-full px-4 py-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-blue-700"
                >
                  <p className="text-[0.65rem] font-bold uppercase tracking-wider">{t('Share Capital')}</p>
                  <p className="mt-2 text-xl font-extrabold tabular-nums">
                    {formatAccountingNumber(member.share_balance ?? 0)} <span className="text-xs font-semibold">{getCurrencyUnit()}</span>
                  </p>
                  <p className="mt-1 text-xs font-semibold">
                    {formatAccountingNumber(member.share_count ?? 0)} {Number(member.share_count ?? 0) === 1 ? t('share') : t('shares')}
                  </p>
                </button>
              </div>
            ) : (
              <div className="passbook-balances grid grid-cols-1 border-b-2">
                <div className="passbook-balance-cell px-4 py-4">
                  <p className="text-[0.65rem] font-bold uppercase tracking-wider">
                    {accountTabs.find((tab) => tab.value === accountFilter)?.label}
                  </p>
                  <p className="mt-2 text-xl font-extrabold tabular-nums">
                    {formatAccountingNumber(filteredBalance)} <span className="text-xs font-semibold">{getCurrencyUnit()}</span>
                  </p>
                  {accountFilter === 'share' && (
                    <p className="mt-1 text-xs font-semibold">
                      {formatAccountingNumber(member.share_count ?? 0)} {Number(member.share_count ?? 0) === 1 ? t('share') : t('shares')}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          <section
            id="passbook-ledger-panel"
            aria-labelledby={`passbook-tab-${accountFilter}`}
            role="tabpanel"
            className="passbook-ledger mx-5 mb-6 mt-6 border sm:mx-8"
          >
            <div className="passbook-ledger-heading flex flex-wrap items-center justify-between gap-3 border-b px-4 py-4">
              <div>
                <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em]">{t('Official Transaction Record')}</p>
                <h3 className="mt-1 text-base font-bold">
                  {accountFilter === 'all'
                    ? t('Transaction History')
                    : `${t('Transaction History')} · ${accountTabs.find((tab) => tab.value === accountFilter)?.label}`}
                </h3>
                <p className="mt-1 text-xs">
                  {accountFilter === 'all'
                    ? t('Credits, debits, interest, share transactions, and account balances.')
                    : t('Transactions for the selected account only.')}
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className={`passbook-ledger-table w-full ${tableMinWidth} text-left text-sm ${accountFilter === 'all' ? 'passbook-ledger-table-all' : ''}`}>
                <thead className="passbook-ledger-head">
                  <tr>
                    <th className="px-3 py-3">{t('Date (ቀን)')}</th>
                    {accountFilter === 'all' && <th className="px-3 py-3">{t('Account')}</th>}
                    {accountFilter !== 'share' && (
                      <>
                        <th className="px-3 py-3">{t('Deposit / Credit (ገቢ)')}</th>
                        <th className="px-3 py-3">{t('Withdrawal / Debit (ወጪ)')}</th>
                        <th className="px-3 py-3">{t('Interest (ወለድ)')}</th>
                      </>
                    )}
                    {accountFilter === 'share' && (
                      <>
                        <th className="px-3 py-3">{t('Unit Share Price (የአንድ ዕጣ ዋጋ)')}</th>
                        <th className="px-3 py-3">{t('Number of Shares (የዕጣ ብዛት)')}</th>
                        <th className="px-3 py-3">{t('Share Deposit (ገቢ)')}</th>
                        <th className="px-3 py-3">{t('Share Withdrawal (ወጪ)')}</th>
                      </>
                    )}
                    {accountFilter === 'all' && (
                      <>
                        <th className="px-3 py-3">{t('Shares (quantity × unit price)')}</th>
                        <th className="px-3 py-3">{t('Share Deposit (ገቢ)')}</th>
                        <th className="px-3 py-3">{t('Share Withdrawal (ወጪ)')}</th>
                      </>
                    )}
                    <th className="px-3 py-3">{accountFilter === 'share' ? t('Share Balance (ቀሪ)') : t('Balance (ቀሪ)')}</th>
                    {accountFilter === 'all' && <th className="px-3 py-3">{t('Total Balance (አጠቃላይ)')}</th>}
                    <th className="px-3 py-3">
                      {t('Verified By / Receiver (የተቀባይ ማረጋገጫ) / Reference / Remarks')}
                    </th>
                  </tr>
                </thead>
                <tbody className="passbook-ledger-body divide-y divide-slate-200">
              {activeMemberId && !activePassbook && loadErrorMemberId !== activeMemberId && (
                <tr>
                  <td colSpan={visibleColumnCount} className="px-4 py-6 text-center text-slate-500">{t('Loading passbook...')}</td>
                </tr>
              )}
              {!activeMemberId && (
                <tr>
                  <td colSpan={visibleColumnCount} className="px-4 py-6 text-center text-slate-500">
                    {t('Select a member to view their passbook.')}
                  </td>
                </tr>
              )}
              {loadErrorMemberId === activeMemberId && (
                <tr>
                  <td colSpan={visibleColumnCount} className="px-4 py-6 text-center text-red-600">
                    {t('Unable to load transaction history.')}
                  </td>
                </tr>
              )}
              {activePassbook && visibleTransactions.length === 0 && (
                <tr>
                  <td colSpan={visibleColumnCount} className="px-4 py-6 text-center text-slate-500">
                    {accountFilter === 'all' ? t('No passbook entries yet.') : t('No transactions for this account yet.')}
                  </td>
                </tr>
              )}
              {visibleTransactions.map((transaction) => (
                <tr key={transaction.id} className="passbook-ledger-row">
                  <td className="px-3 py-3 text-slate-600">
                    {formatTransactionDate(transaction)}
                  </td>
                  {accountFilter === 'all' && (
                    <td className="px-3 py-3 capitalize">
                      {t({
                        regular_saving: 'Regular Saving',
                        non_regular_saving: 'Non-Regular Saving',
                        share: 'Share',
                        registration_fee: 'Registration Fee',
                      }[transaction.account_type] || transaction.account_type.replace(/_/g, ' '))}
                    </td>
                  )}
                  {accountFilter !== 'share' && (
                    <>
                      <td className="px-3 py-3 font-semibold tabular-nums">
                        {transaction.account_type !== 'share' && isCreditTransaction(transaction)
                          ? formatPassbookAmount(transaction.amount)
                          : '—'}
                      </td>
                      <td className="px-3 py-3 font-semibold tabular-nums">
                        {transaction.account_type !== 'share' && isDebitTransaction(transaction)
                          ? formatPassbookAmount(transaction.amount)
                          : '—'}
                      </td>
                      <td className="px-3 py-3 font-semibold tabular-nums">
                        {transaction.tx_type === 'interest'
                          ? formatPassbookAmount(transaction.amount)
                          : '—'}
                      </td>
                    </>
                  )}
                  {accountFilter === 'share' && (
                    <>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {formatPassbookAmount(transaction.unit_share_price)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {formatPassbookAmount(transaction.share_qty)}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums">
                        {isCreditTransaction(transaction) || transaction.tx_type === 'interest'
                          ? formatPassbookAmount(transaction.share_total_amount)
                          : '—'}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums">
                        {isDebitTransaction(transaction)
                          ? formatPassbookAmount(transaction.share_total_amount)
                          : '—'}
                      </td>
                    </>
                  )}
                  {accountFilter === 'all' && (
                    <>
                      <td className="px-3 py-3">
                        {transaction.account_type === 'share' && Number(transaction.share_qty) > 0
                          ? (
                            <>
                              <span className="block font-semibold tabular-nums">
                                {formatAccountingNumber(transaction.share_qty)}{' '}
                                {Number(transaction.share_qty) === 1 ? t('share') : t('shares')}
                              </span>
                              <span className="block text-xs text-slate-500 tabular-nums">
                                {formatPassbookAmount(transaction.unit_share_price)} {getCurrencyUnit()} each
                              </span>
                            </>
                          )
                          : '—'}
                      </td>
                      <td className="px-3 py-3 font-semibold tabular-nums">
                        {transaction.account_type === 'share' && isCreditTransaction(transaction)
                          ? formatPassbookAmount(transaction.share_total_amount)
                          : '—'}
                      </td>
                      <td className="px-3 py-3 font-semibold tabular-nums">
                        {transaction.account_type === 'share' && isDebitTransaction(transaction)
                          ? formatPassbookAmount(transaction.share_total_amount)
                          : '—'}
                      </td>
                    </>
                  )}
                  <td className="px-3 py-3 text-right font-bold text-blue-900 tabular-nums">
                    {formatPassbookBalance(transaction.balance_after)}
                  </td>
                  {accountFilter === 'all' && (
                    <td className="px-3 py-3 text-right font-bold text-sky-900 tabular-nums">
                      {formatAccountingNumber(transaction.total_balance_after)}
                    </td>
                  )}
                  <td className="px-3 py-3 text-slate-600">
                    <VerificationDetails transaction={transaction} t={t} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
          </section>
        </article>
      )}
    </section>
  );
}
