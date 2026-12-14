import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileCheck2, Send, Trash2 } from 'lucide-react';
import api from '../../api/client';
import OfficialBankAccount from '../../components/OfficialBankAccount';
import OfficialReceipt from '../../components/OfficialReceipt';
import SystemBankSlipReceipt from '../../components/SystemBankSlipReceipt';
import NonRegularSavingDepositForm from '../../components/NonRegularSavingDepositForm';
import NonRegularSavingDepositSlips from '../../components/NonRegularSavingDepositSlips';
import { CALENDAR_MONTHS, getCurrentCalendarPeriod } from '../../utils/calendar';
import { useLanguage } from '../../i18n/useLanguage';

const ACCOUNT_TYPES = [
  { value: 'regular_saving', label: 'Regular Saving' },
  { value: 'share', label: 'Share Capital' },
];

const SYSTEM_REFERENCE_RE = /^CBE-REF-\d{8}-\d{4}$/;

const isSubmittableSystemSlip = (slip) => (
  slip?.status === 'draft'
  && SYSTEM_REFERENCE_RE.test(String(slip.system_reference || ''))
  && Number.isFinite(Number(slip.expected_amount))
  && Number(slip.expected_amount) > 0
);

function formatSlipDate(value) {
  const dateValue = typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
    ? `${value.replace(' ', 'T')}Z`
    : value;
  const date = new Date(dateValue);
  return Number.isNaN(date.getTime())
    ? String(value || 'Date unavailable')
    : new Intl.DateTimeFormat('en-ET', { dateStyle: 'long', timeStyle: 'short' }).format(date);
}

export default function BankSlipsPage({ user, memberProfile, settings = [], onNotify }) {
  const { t } = useLanguage();
  const [slips, setSlips] = useState([]);
  const [vouchers, setVouchers] = useState([]);
  const [accountType, setAccountType] = useState(() => (
    ACCOUNT_TYPES.some((type) => type.value === memberProfile?.monthly_saving_type)
      ? memberProfile.monthly_saving_type
      : 'share'
  ));
  const [shareQty, setShareQty] = useState('1');
  const [targetPeriod, setTargetPeriod] = useState(() => getCurrentCalendarPeriod());
  const [monthlyWindows, setMonthlyWindows] = useState([]);
  const [selectedSlip, setSelectedSlip] = useState(null);
  const [selectedVoucher, setSelectedVoucher] = useState(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [submittingSlipId, setSubmittingSlipId] = useState(null);
  const [depositProofs, setDepositProofs] = useState({});
  const [deletingSlipId, setDeletingSlipId] = useState(null);
  const [bankDocumentPreview, setBankDocumentPreview] = useState(null);
  const [pageError, setPageError] = useState('');
  const [depositHistoryVersion, setDepositHistoryVersion] = useState(0);
  const sharePrice = Number(settings.find((setting) => setting.setting_key === 'share_unit_price')?.setting_value);
  const regularSavingEnabled =
    Number(settings.find((setting) => setting.setting_key === 'enable_regular_saving')?.setting_value ?? 1) === 1;
  const nonRegularSavingEnabled =
    Number(settings.find((setting) => setting.setting_key === 'enable_non_regular_saving')?.setting_value ?? 1) === 1;
  const openMonths = useMemo(
    () => monthlyWindows.filter((month) => month.status === 'open'),
    [monthlyWindows]
  );
  const selectedWindowOpen = openMonths.some(
    (month) => month.month_name === targetPeriod.month_name &&
      Number(month.budget_year) === Number(targetPeriod.budget_year)
  );
  const requestedShareQty = Number(shareQty);
  const memberScheduledAmount = Number(memberProfile?.monthly_regular_saving);
  const hasMatchingSavingPlan =
    memberProfile?.monthly_saving_type === accountType &&
    Number.isFinite(memberScheduledAmount) &&
    memberScheduledAmount > 0;
  const systemExpectedAmount = accountType === 'share'
    ? Number((sharePrice * requestedShareQty).toFixed(2))
    : hasMatchingSavingPlan
      ? memberScheduledAmount
      : Number.NaN;
  const canCreate = memberProfile?.status === 'active' &&
    !creating &&
    Number.isFinite(systemExpectedAmount) &&
    systemExpectedAmount > 0 &&
    (accountType !== 'share' || (Number.isSafeInteger(requestedShareQty) && requestedShareQty > 0)) &&
    (accountType === 'share' || hasMatchingSavingPlan) &&
    (accountType !== 'regular_saving' || selectedWindowOpen);

  useEffect(() => {
    if (ACCOUNT_TYPES.some((type) => type.value === memberProfile?.monthly_saving_type)) {
      setAccountType(memberProfile.monthly_saving_type);
    }
  }, [memberProfile?.monthly_saving_type]);

  useEffect(() => () => {
    if (bankDocumentPreview?.url) URL.revokeObjectURL(bankDocumentPreview.url);
  }, [bankDocumentPreview]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setPageError('');
    try {
      const [slipResponse, voucherResponse] = await Promise.all([
        api.get('/savings/bank-slips'),
        api.get('/savings/my-vouchers'),
      ]);
      const loadedSlips = Array.isArray(slipResponse.data) ? slipResponse.data : [];
      setSlips(loadedSlips);
      setVouchers(Array.isArray(voucherResponse.data) ? voucherResponse.data : []);
    } catch (error) {
      const message = error.response?.data?.error || t('Unable to load bank slips and receipts.');
      setPageError(message);
      onNotify('error', message);
    } finally {
      setLoading(false);
    }
  }, [onNotify, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (accountType !== 'regular_saving') return undefined;
    let active = true;
    api.get('/savings/monthly-windows', { params: { budget_year: targetPeriod.budget_year } })
      .then((response) => {
        if (active) setMonthlyWindows(Array.isArray(response.data) ? response.data : []);
      })
      .catch((error) => {
        if (active) {
          onNotify('error', error.response?.data?.error || t('Unable to load regular saving windows.'));
        }
      });
    return () => {
      active = false;
    };
  }, [accountType, onNotify, targetPeriod.budget_year, t]);

  const handleCreateSlip = async (event) => {
    event.preventDefault();
    if (!canCreate) return;
    setCreating(true);
    setPageError('');
    try {
      const body = { account_type: accountType };
      if (accountType === 'share') body.share_qty = requestedShareQty;
      if (accountType === 'regular_saving') {
        body.month_name = targetPeriod.month_name;
        body.budget_year = Number(targetPeriod.budget_year);
      }
      const response = await api.post('/savings/bank-slips', body);
      onNotify('success', `${t('System bank reference')}: ${response.data.slip.system_reference}. ${t('Submit it after making the bank transfer.')}`);
      await loadData();
    } catch (error) {
      const message = error.response?.data?.error || t('Unable to create a bank slip.');
      setPageError(message);
      onNotify('error', message);
    } finally {
      setCreating(false);
    }
  };

  const handleSubmitSlip = async (event, slip) => {
    event.preventDefault();
    if (!isSubmittableSystemSlip(slip)) {
      onNotify('error', t('This slip is missing a valid system reference or system amount and cannot be submitted.'));
      return;
    }
    const proof = depositProofs[slip.id] || {};
    const depositReference = String(proof.reference || '').trim();
    const depositDate = String(proof.date || '').trim();
    if (!depositReference || !depositDate) {
      onNotify('error', t('Enter the CBE deposit reference and deposit date.'));
      return;
    }
    setSubmittingSlipId(slip.id);
    try {
      const response = await api.post(`/savings/bank-slips/${slip.id}/submit`, {
        deposit_reference: depositReference,
        deposit_date: depositDate,
      });
      setSlips((current) => current.map((item) => (
        item.id === slip.id ? { ...item, ...response.data.slip } : item
      )));
      setDepositProofs((current) => {
        const next = { ...current };
        delete next[slip.id];
        return next;
      });
      onNotify('success', t('Deposit proof sent to the Accountant for CBE statement reconciliation.'));
      await loadData();
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Unable to submit this bank slip.'));
    } finally {
      setSubmittingSlipId(null);
    }
  };

  const handleDeleteSlip = async (slip) => {
    if (slip.status !== 'draft' || deletingSlipId !== null) return;
    if (!window.confirm(t('Delete this draft bank slip? This action cannot be undone.'))) return;

    setDeletingSlipId(slip.id);
    try {
      await api.delete(`/bank-slips/${slip.id}`);
      setSlips((current) => current.filter((item) => item.id !== slip.id));
      onNotify('success', t('Draft bank slip deleted.'));
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Unable to delete this bank slip.'));
    } finally {
      setDeletingSlipId(null);
    }
  };

  const handleViewBankDocument = async (slip) => {
    try {
      const response = await api.get(`/savings/bank-slips/${slip.id}/document`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(response.data);
      setBankDocumentPreview({
        url,
        name: slip.bank_document_original_name || t('Uploaded bank document'),
      });
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Could not load the uploaded bank document.'));
    }
  };

  const receiptFor = (voucher) => ({
    number: voucher.voucher_no,
    issuedAt: voucher.issued_at,
    memberName: voucher.member_name,
    memberId: voucher.member_code,
    category: voucher.category,
    reference: voucher.bank_reference,
    description: voucher.description,
    amount: voucher.amount,
    accountantName: voucher.issued_by_name || t('Accountant'),
    voucherType: voucher.voucher_type,
  });

  return (
    <div className="space-y-6">
      <header className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">{t('Bank Slips / My Receipts')}</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">
          {t('Create Non-Regular Saving Bank Slips here, track other bank slips, and view Official Receipts after Accountant approval.')}
        </p>
      </header>

      <OfficialBankAccount settings={settings} />
      {nonRegularSavingEnabled ? (
        <NonRegularSavingDepositForm
          user={user}
          memberProfile={memberProfile}
          onNotify={onNotify}
          onSubmitted={() => setDepositHistoryVersion((version) => version + 1)}
        />
      ) : (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Non-Regular Saving deposits are currently disabled.
        </p>
      )}
      <NonRegularSavingDepositSlips
        user={user}
        onNotify={onNotify}
        refreshKey={depositHistoryVersion}
      />

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">{t('Create a Bank Deposit Slip')}</h2>
        <form onSubmit={handleCreateSlip} className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="bank-slip-account-type" className="mb-1 block text-xs font-semibold text-slate-600">
                {t('Deposit type')}
              </label>
              <select
                id="bank-slip-account-type"
                value={accountType}
                onChange={(event) => setAccountType(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {ACCOUNT_TYPES.map((type) => (
                  <option
                    key={type.value}
                    value={type.value}
                    disabled={type.value === 'regular_saving' && !regularSavingEnabled}
                  >
                    {t(type.label)}
                  </option>
                ))}
              </select>
            </div>
            {accountType === 'share' && (
              <div>
                <label htmlFor="bank-slip-share-qty" className="mb-1 block text-xs font-semibold text-slate-600">
                  {t('Number of shares')}
                </label>
                <input
                  id="bank-slip-share-qty"
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={shareQty}
                  onChange={(event) => setShareQty(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <p className="mt-1 text-xs text-slate-500">
                  {t('Estimated total')}: {Number.isFinite(sharePrice) && Number.isSafeInteger(requestedShareQty)
                    ? `${(sharePrice * requestedShareQty).toLocaleString()} ETB`
                    : '—'} · {t('Accountant confirms the amount from the CBE statement.')}
                </p>
              </div>
            )}
            {accountType === 'regular_saving' && (
              <>
                <div>
                  <label htmlFor="bank-slip-month" className="mb-1 block text-xs font-semibold text-slate-600">
                    {t('Target month')}
                  </label>
                  <select
                    id="bank-slip-month"
                    value={targetPeriod.month_name}
                    onChange={(event) => setTargetPeriod((current) => ({ ...current, month_name: event.target.value }))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {CALENDAR_MONTHS.map((month) => <option key={month} value={month}>{t(month)}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="bank-slip-year" className="mb-1 block text-xs font-semibold text-slate-600">
                    {t('Budget year')}
                  </label>
                  <input
                    id="bank-slip-year"
                    type="number"
                    min="1"
                    max="9999"
                    step="1"
                    value={targetPeriod.budget_year}
                    onChange={(event) => {
                      const year = Number(event.target.value);
                      if (Number.isInteger(year) && year >= 1 && year <= 9999) {
                        setTargetPeriod((current) => ({ ...current, budget_year: year }));
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <p className="text-sm sm:col-span-2">
                  {selectedWindowOpen
                    ? <span className="font-semibold text-green-700">{t('Regular saving window is open.')}</span>
                    : <span className="font-semibold text-amber-700">{t('The selected regular saving window is closed. Choose an open month before creating a slip.')}</span>}
                </p>
              </>
            )}
          </div>
          <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
            <span className="font-semibold">{t('System-locked amount')}:</span>{' '}
            {Number.isFinite(systemExpectedAmount) && systemExpectedAmount > 0
              ? `${systemExpectedAmount.toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`
              : t('No approved matching saving plan is available.')}
            {accountType !== 'share' && !hasMatchingSavingPlan && (
              <p className="mt-1 text-xs">
                {t('An approved monthly saving plan for this account type is required before creating a deposit slip.')}
              </p>
            )}
          </div>
          <p className="rounded-lg border border-sky-100 bg-sky-50 p-3 text-sm text-sky-900">
            {t('The system amount is read-only and comes from your approved saving plan or share price. The Accountant separately records the actual amount and bank reference from the CBE statement.')}
          </p>
          <button
            type="submit"
            disabled={!canCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileCheck2 size={17} aria-hidden="true" />
            {creating ? t('Creating…') : t('Create System Bank Slip')}
          </button>
        </form>
        {pageError && <p role="alert" className="mt-3 text-sm font-medium text-red-700">{pageError}</p>}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">{t('My Bank Slips')}</h2>
        {loading ? (
          <p className="mt-3 text-sm text-slate-500">{t('Loading bank slips…')}</p>
        ) : slips.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">{t('No bank slips yet.')}</p>
        ) : (
          <div className="mt-4 space-y-3">
            {slips.map((slip) => {
              const systemAmount = Number(slip.amount ?? slip.expected_amount);
              const isCompleted = ['verified', 'vouchered'].includes(slip.status);
              const isSubmitted = ['submitted', 'submitted_for_verification'].includes(slip.status);
              const statusClassName = isCompleted
                ? 'bg-green-100 text-green-800'
                : slip.status === 'rejected'
                  ? 'bg-red-100 text-red-800'
                  : isSubmitted
                    ? 'bg-blue-100 text-blue-800'
                    : 'bg-amber-100 text-amber-800';
              return (
              <article key={slip.id} className="rounded-lg border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-slate-900">{slip.system_reference}</p>
                    <p className="mt-1 text-sm text-slate-600">
                      {t(slip.transaction_type === 'withdrawal' ? 'Withdrawal' : 'Deposit')} · {t(slip.account_type.replace(/_/g, ' '))}
                      {slip.share_qty > 0 ? ` · ${slip.share_qty} ${t('shares')}` : ''}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">{formatSlipDate(slip.created_at)}</p>
                    <p className="mt-1 text-sm font-bold text-slate-900">
                      {t('Amount')}:{' '}
                      {Number.isFinite(systemAmount) && systemAmount > 0
                        ? `${systemAmount.toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`
                        : t('No approved schedule amount available')}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {t('Previous Balance')}: {Number(slip.previous_balance || 0).toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB
                      {' · '}
                      {t('New Balance')}: {Number(slip.new_balance || 0).toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB
                    </p>
                    {slip.voucher_no && <p className="mt-1 text-xs font-semibold text-green-800">{t('Official Voucher')}: {slip.voucher_no}</p>}
                    {slip.deposit_reference && (
                      <p className="mt-1 break-all text-xs text-blue-800">
                        {t('CBE Deposit Reference')}: {slip.deposit_reference} · {t('Deposit Date')}: {slip.deposit_date || '—'}
                      </p>
                    )}
                    {slip.verification_note && <p className="mt-1 text-xs text-red-700">{slip.verification_note}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClassName}`}>
                      {t(`Status: ${slip.status}`)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedVoucher(null);
                        setSelectedSlip(slip);
                      }}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {t('View / Print')}
                    </button>
                    {isSubmittableSystemSlip(slip) && (
                      <form
                        onSubmit={(event) => handleSubmitSlip(event, slip)}
                        className="grid w-full gap-3 rounded-lg border border-sky-200 bg-sky-50 p-4 sm:grid-cols-2"
                      >
                        <label className="text-sm font-semibold text-slate-700">
                          {t('CBE Deposit Reference / Transaction ID')}
                          <input
                            type="text"
                            maxLength={200}
                            required
                            value={depositProofs[slip.id]?.reference || ''}
                            onChange={(event) => setDepositProofs((current) => ({
                              ...current,
                              [slip.id]: { ...current[slip.id], reference: event.target.value },
                            }))}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal"
                            autoComplete="off"
                          />
                        </label>
                        <label className="text-sm font-semibold text-slate-700">
                          {t('Deposit Date')}
                          <input
                            type="date"
                            required
                            value={depositProofs[slip.id]?.date || ''}
                            onChange={(event) => setDepositProofs((current) => ({
                              ...current,
                              [slip.id]: { ...current[slip.id], date: event.target.value },
                            }))}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal"
                          />
                        </label>
                        <button
                          type="submit"
                          disabled={submittingSlipId === slip.id || deletingSlipId === slip.id}
                          className="inline-flex w-fit items-center gap-2 rounded-lg bg-sky-700 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50 sm:col-span-2"
                        >
                          <Send size={15} aria-hidden="true" />
                          {submittingSlipId === slip.id
                            ? t('Sending…')
                            : t('Submit Deposit Proof to Accountant')}
                        </button>
                      </form>
                    )}
                    {slip.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => handleDeleteSlip(slip)}
                        disabled={deletingSlipId !== null || submittingSlipId === slip.id}
                        aria-label={t('Delete draft bank slip')}
                        title={t('Delete draft bank slip')}
                        className="inline-flex items-center justify-center rounded-lg border border-red-300 p-2 text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Trash2 size={17} aria-hidden="true" />
                      </button>
                    )}
                    {slip.bank_document_filename && (
                      <button
                        type="button"
                        onClick={() => handleViewBankDocument(slip)}
                        className="rounded-lg border border-sky-300 px-3 py-2 text-sm font-semibold text-sky-800 hover:bg-sky-50"
                      >
                        {t('View uploaded bank slip')}
                      </button>
                    )}
                    {slip.status === 'draft' && !isSubmittableSystemSlip(slip) && (
                      <span className="text-xs font-medium text-rose-700">
                        {t('Cannot submit: system amount or reference is unavailable.')}
                      </span>
                    )}
                  </div>
                </div>
              </article>
            );})}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">{t('My Official Receipts')}</h2>
        {vouchers.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">{t('Official receipts will appear here after the Accountant posts a reconciled deposit or withdrawal.')}</p>
        ) : (
          <div className="mt-4 space-y-2">
            {vouchers.map((voucher) => (
              <article key={voucher.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
                <div>
                  <p className="font-semibold text-slate-900">{voucher.voucher_no}</p>
                  <p className="text-sm text-slate-600">
                    {t(voucher.category)} · {Number(voucher.amount).toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB
                  </p>
                  <p className="text-xs text-slate-500">{formatSlipDate(voucher.issued_at)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSlip(null);
                    setSelectedVoucher(voucher);
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {t('View / Print')}
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      {selectedSlip && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/70 p-3 sm:p-6 print:bg-white print:p-0"
          role="dialog"
          aria-modal="true"
          aria-label={t('Bank slip receipt')}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedSlip(null);
          }}
        >
          <SystemBankSlipReceipt
            slip={selectedSlip}
            settings={settings}
            onClose={() => setSelectedSlip(null)}
          />
        </div>
      )}
      {bankDocumentPreview && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('Uploaded bank document')}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setBankDocumentPreview(null);
          }}
        >
          <section className="max-h-[90vh] w-full max-w-4xl overflow-auto rounded-xl bg-white p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="font-semibold text-slate-900">{bankDocumentPreview.name}</h2>
              <button
                type="button"
                onClick={() => setBankDocumentPreview(null)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700"
              >
                {t('Close')}
              </button>
            </div>
            <img src={bankDocumentPreview.url} alt={t('Uploaded official bank deposit slip')} className="mx-auto max-h-[75vh] max-w-full object-contain" />
          </section>
        </div>
      )}
      {selectedVoucher && (
        <OfficialReceipt
          receipt={receiptFor(selectedVoucher)}
          kind="voucher"
          settings={settings}
        />
      )}
    </div>
  );
}
