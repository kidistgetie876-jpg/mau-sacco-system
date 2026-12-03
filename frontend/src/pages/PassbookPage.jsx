import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import api from '../api/client';
import { useLanguage } from '../i18n/useLanguage';

function formatTransactionDate(transaction) {
  const value = transaction.tx_date || transaction.transaction_date || transaction.created_at;
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}

export default function PassbookPage({ user, memberProfile, membersList, onNotify }) {
  const { t } = useLanguage();
  const isMember = user.role === 'member';
  const [statementDate] = useState(() => new Date().toLocaleDateString());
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
    const intervalId = window.setInterval(loadPassbook, 15000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [activeMemberId, onNotify]);

  const activePassbook = passbook && String(passbook.member.id) === activeMemberId
    && passbook.source === 'sqlite'
    ? passbook
    : null;
  const offlineDemoPassbook = passbook?.source === 'offline-demo' &&
    String(passbook.member.id) === activeMemberId;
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
  ];
  const visibleTransactions = accountFilter === 'all'
    ? transactionsWithTotals
    : transactionsWithTotals.filter((transaction) => transaction.account_type === accountFilter);

  const member = activePassbook?.member;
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
      : Number(member?.share_balance ?? 0);
  const visibleColumnCount = accountFilter === 'all' ? 9 : accountFilter === 'share' ? 8 : 7;

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <BookOpen size={24} className="text-blue-900" />
            {t('Passbook')}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {t('Review your savings, share balances, and complete transaction history.')}
          </p>
        </div>
        {!isMember && (
          <label className="w-full sm:w-80">
            <span className="mb-1 block text-xs font-semibold text-slate-600">{t('Select Member')}</span>
            <select
              value={activeMemberId}
              onChange={(event) => {
                setSelectedMemberId(event.target.value);
                setPassbook(null);
                setLoadErrorMemberId('');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">{t('-- Choose Member --')}</option>
              {membersList.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.member_code} - {item.full_name} ({item.status})
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

      {offlineDemoPassbook && (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {t('Live SQLite passbook records are unavailable in offline demo mode. Offline transactions are not displayed.')}
        </p>
      )}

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
                <p className="mt-1 text-sm font-semibold">ETB · Ethiopian Birr</p>
              </div>
            </div>
          </div>

          <div className="passbook-particulars mx-5 mt-5 border sm:mx-8">
            <div className="passbook-section-label border-b px-4 py-2 text-xs font-bold uppercase tracking-[0.16em]">
              {t('Member Particulars')}
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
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
              {t('Account Balance Summary')}
            </div>
            {accountFilter === 'all' ? (
              <div className="passbook-balances grid grid-cols-1 border-b-2 sm:grid-cols-2 lg:grid-cols-4">
                <div className="passbook-balance-cell border-b px-4 py-4 sm:border-r lg:border-b-0">
                  <p className="text-[0.65rem] font-bold uppercase tracking-wider">{t('Total Balance')}</p>
                  <p className="mt-2 text-xl font-extrabold tabular-nums">
                    {totalBalance.toLocaleString()} <span className="text-xs font-semibold">ETB</span>
                  </p>
                </div>
                <div className="passbook-balance-cell border-b px-4 py-4 lg:border-r lg:border-b-0">
                  <p className="text-[0.65rem] font-bold uppercase tracking-wider">{t('Regular Saving')}</p>
                  <p className="mt-2 text-xl font-extrabold tabular-nums">
                    {Number(member.regular_saving_balance ?? 0).toLocaleString()} <span className="text-xs font-semibold">ETB</span>
                  </p>
                </div>
                <div className="passbook-balance-cell border-b px-4 py-4 sm:border-r lg:border-b-0">
                  <p className="text-[0.65rem] font-bold uppercase tracking-wider">{t('Non-Regular Saving')}</p>
                  <p className="mt-2 text-xl font-extrabold tabular-nums">
                    {Number(member.non_regular_saving_balance ?? 0).toLocaleString()} <span className="text-xs font-semibold">ETB</span>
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
                    {Number(member.share_balance ?? 0).toLocaleString()} <span className="text-xs font-semibold">ETB</span>
                  </p>
                  <p className="mt-1 text-xs font-semibold">
                    {Number(member.share_count ?? 0).toLocaleString()} {Number(member.share_count ?? 0) === 1 ? t('share') : t('shares')}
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
                    {filteredBalance.toLocaleString()} <span className="text-xs font-semibold">ETB</span>
                  </p>
                  {accountFilter === 'share' && (
                    <p className="mt-1 text-xs font-semibold">
                      {Number(member.share_count ?? 0).toLocaleString()} {Number(member.share_count ?? 0) === 1 ? t('share') : t('shares')}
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
                    ? t('Deposits, withdrawals, interest, and share purchases.')
                    : t('Transactions for the selected account only.')}
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1050px] text-left text-sm">
                <thead className="passbook-ledger-head">
                  <tr>
                    <th className="px-3 py-3">{t('Date (ቀን)')}</th>
                    <th className="px-3 py-3">{t('Account')}</th>
                    <th className="px-3 py-3">{t('Type (Deposit / Payroll / Withdrawal)')}</th>
                    {(accountFilter === 'all' || accountFilter === 'share') && (
                      <th className="px-3 py-3">{t('Shares')}</th>
                    )}
                    <th className="px-3 py-3">
                      {accountFilter === 'share' ? t('Share total (ETB)') : t('Amount (ETB)')}
                    </th>
                    <th className="px-3 py-3">{t('Balance (ቀሪ)')}</th>
                    {accountFilter === 'all' && (
                      <th className="px-3 py-3">{t('Total (አጠቃላይ)')}</th>
                    )}
                    <th className="px-3 py-3">{t('Payroll Period / Reference / Remarks')}</th>
                    <th className="px-3 py-3">{t('Recorded By')}</th>
                  </tr>
                </thead>
                <tbody className="passbook-ledger-body divide-y divide-slate-200">
              {activeMemberId && !activePassbook && !offlineDemoPassbook && loadErrorMemberId !== activeMemberId && (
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
                  <td className="px-3 py-3 capitalize">{transaction.account_type.replace('_', ' ')}</td>
                  <td className="px-3 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        transaction.approval_status === 'pending'
                          ? 'bg-amber-100 text-amber-800'
                          : transaction.approval_status === 'rejected'
                            ? 'bg-slate-200 text-slate-700'
                            : transaction.tx_type === 'withdrawal'
                              ? 'bg-red-100 text-red-700'
                              : transaction.account_type === 'share'
                                ? 'bg-indigo-100 text-indigo-800'
                              : transaction.tx_type === 'interest'
                                ? 'bg-sky-100 text-sky-800'
                                : 'bg-sky-100 text-sky-800'
                      }`}
                    >
                      {transaction.approval_status === 'pending'
                        ? transaction.approval_status_label || t('Pending Accountant / Bank Verification')
                        : transaction.approval_status === 'rejected'
                          ? t('Rejected')
                          : transaction.account_type === 'share' && transaction.approval_status === 'approved'
                            ? `${transaction.tx_type === 'deposit' ? t('Share Purchase') : t(transaction.tx_type)} · ${t('Approved')}`
                          : transaction.tx_type === 'deposit' && transaction.payment_method === 'payroll_deduction'
                            ? t('Payroll Deposit')
                            : t(transaction.tx_type.charAt(0).toUpperCase() + transaction.tx_type.slice(1))}
                    </span>
                  </td>
                  {(accountFilter === 'all' || accountFilter === 'share') && (
                    <td className="px-3 py-3">
                    {transaction.account_type === 'share' && Number(transaction.share_qty) > 0
                      ? (
                        <>
                          <span className="block font-semibold">
                            {Number(transaction.share_qty)} {Number(transaction.share_qty) === 1 ? t('share') : t('shares')}
                          </span>
                          <span className="block text-xs text-slate-500">
                            {Number(transaction.unit_share_price).toLocaleString()} ETB each
                          </span>
                        </>
                      )
                      : '-'}
                    </td>
                  )}
                  <td className={`px-3 py-3 font-semibold ${transaction.tx_type === 'withdrawal' ? 'text-red-700' : ''}`}>
                    {transaction.tx_type === 'withdrawal' ? '-' : ''}
                    {Number(transaction.account_type === 'share'
                      ? transaction.share_total_amount
                      : transaction.amount).toLocaleString()}
                  </td>
                  <td className="px-3 py-3 font-bold text-blue-900">
                    {transaction.balance_after == null
                      ? '—'
                      : Number(transaction.balance_after).toLocaleString()}
                  </td>
                  {accountFilter === 'all' && (
                    <td className="px-3 py-3 font-bold text-sky-900">
                      {transaction.total_balance_after.toLocaleString()}
                    </td>
                  )}
                  <td className="px-3 py-3 text-slate-600">
                    {transaction.payroll_period ? `[${transaction.payroll_period}] ` : ''}
                    {transaction.reference_no ? `${transaction.reference_no} · ` : ''}
                    {transaction.remarks || '-'}
                  </td>
                  <td className="px-3 py-3 text-slate-500">{transaction.recorded_by_name || 'System'}</td>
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
