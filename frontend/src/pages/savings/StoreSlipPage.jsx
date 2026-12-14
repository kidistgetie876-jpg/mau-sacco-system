import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Download, Eye, FileText, Info, Trash2, X } from 'lucide-react';
import api from '../../api/client';
import { useLanguage } from '../../i18n/useLanguage';
import StoredSlipDocument from '../../components/StoredSlipDocument';
import { formatPayrollDeductionType } from '../../utils/payrollLabels';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function getStoredSlipLabels(slip) {
  const sourceType = String(slip.source_type || '').toLowerCase();
  const documentType = slip.document_type || (
    sourceType === 'official_receipt'
      ? 'official_receipt'
      : sourceType === 'payroll_deposit_proof'
        ? 'payroll_slip'
        : sourceType === 'verified_bank_slip'
          ? 'bank_slip'
          : 'stored_document'
  );
  const payrollSaving = ['saving', 'both'].includes(
    String(slip.payroll_deduction_type || '').toLowerCase()
  );
  const accountType = String(slip.resolved_account_type || slip.account_type || '').toLowerCase();
  const description = `${slip.category || ''} ${slip.description || ''}`.toLowerCase();
  const savingType = accountType === 'regular_saving' || (!accountType && payrollSaving)
    ? 'Regular Saving'
    : accountType === 'non_regular_saving' || (!accountType && /non.?regular/.test(description))
      ? 'Non-Regular Saving'
      : accountType === 'share' || /share capital|share purchase/.test(description)
        ? 'Share Capital'
        : 'Saving type unavailable';

  const transactionType = String(slip.resolved_transaction_type || slip.transaction_type || '').toLowerCase();
  const isWithdrawal = transactionType === 'withdrawal' ||
    String(slip.voucher_type || '').toLowerCase() === 'payment' ||
    /\bwithdrawal\b/.test(description);
  const isDeposit = transactionType === 'deposit' ||
    documentType === 'payroll_slip' ||
    documentType === 'bank_slip' ||
    String(slip.voucher_type || '').toLowerCase() === 'receipt';
  const transactionLabel = isWithdrawal
    ? 'Withdrawal'
    : isDeposit
      ? 'Deposit'
      : 'Transaction type unavailable';
  const documentLabel = documentType === 'official_receipt'
    ? 'Official Receipt'
    : documentType === 'bank_slip'
      ? 'Bank Slip'
      : documentType === 'payroll_slip'
        ? 'Payroll Slip'
        : 'Stored Document';

  return { documentLabel, savingType, transactionLabel };
}

export default function StoreSlipPage({ settings = [], user, onNotify }) {
  const { t } = useLanguage();
  const [periods, setPeriods] = useState([]);
  const [selectedYear, setSelectedYear] = useState(null);
  const [selectedMonth, setSelectedMonth] = useState(null);
  const [slips, setSlips] = useState([]);
  const [selectedSlipId, setSelectedSlipId] = useState(null);
  const [loadingPeriods, setLoadingPeriods] = useState(true);
  const [loadingSlips, setLoadingSlips] = useState(false);
  const [pageError, setPageError] = useState('');
  const [documentPreview, setDocumentPreview] = useState(null);
  const [detailsSlip, setDetailsSlip] = useState(null);
  const [deletingSlipId, setDeletingSlipId] = useState(null);

  const years = useMemo(
    () => [...new Set(periods.map((period) => Number(period.year)))],
    [periods]
  );
  const availableMonths = useMemo(
    () => periods
      .filter((period) => Number(period.year) === selectedYear)
      .map((period) => Number(period.month)),
    [periods, selectedYear]
  );
  const selectedSlip = slips.find((slip) => Number(slip.id) === selectedSlipId) || null;

  const loadPeriods = useCallback(async () => {
    setLoadingPeriods(true);
    setPageError('');
    try {
      const response = await api.get('/stored-slips/periods');
      const loadedPeriods = Array.isArray(response.data?.periods) ? response.data.periods : [];
      setPeriods(loadedPeriods);
      return loadedPeriods;
    } catch (error) {
      const message = error.response?.data?.error || t('Unable to load stored slips.');
      setPageError(message);
      onNotify?.('error', message);
      return [];
    } finally {
      setLoadingPeriods(false);
    }
  }, [onNotify, t]);

  useEffect(() => {
    void loadPeriods();
  }, [loadPeriods, user?.id]);

  useEffect(() => () => {
    if (documentPreview?.url) URL.revokeObjectURL(documentPreview.url);
  }, [documentPreview]);

  useEffect(() => {
    if (!selectedYear || !selectedMonth) {
      setSlips([]);
      setSelectedSlipId(null);
      return undefined;
    }

    let active = true;
    setLoadingSlips(true);
    setPageError('');
    setSlips([]);
    setSelectedSlipId(null);
    setDocumentPreview(null);
    api.get('/stored-slips', { params: { year: selectedYear, month: selectedMonth } })
      .then((response) => {
        if (!active) return;
        const records = Array.isArray(response.data) ? response.data : [];
        setSlips(records);
        setSelectedSlipId(records.length ? Number(records[0].id) : null);
      })
      .catch((error) => {
        if (!active) return;
        const message = error.response?.data?.error || t('Unable to load stored slips.');
        setPageError(message);
        onNotify?.('error', message);
      })
      .finally(() => {
        if (active) setLoadingSlips(false);
      });

    return () => {
      active = false;
    };
  }, [onNotify, selectedMonth, selectedYear, t]);

  const handleOpenBankDocument = async (slip) => {
    try {
      const response = await api.get(`/stored-slips/${slip.id}/document`, { responseType: 'blob' });
      const url = URL.createObjectURL(response.data);
      setDocumentPreview({
        url,
        mimeType: slip.bank_document_mime_type || response.data.type,
        name: slip.bank_document_original_name || slip.bank_document_filename,
      });
    } catch (error) {
      const message = error.response?.data?.error || t('Unable to open the stored bank document.');
      setPageError(message);
      onNotify?.('error', message);
    }
  };

  const handleDelete = async (slip) => {
    if (deletingSlipId !== null) return;
    const confirmed = window.confirm(
      t('Hide this slip from your archive? The archived and financial record will remain preserved.')
    );
    if (!confirmed) return;

    setDeletingSlipId(Number(slip.id));
    try {
      await api.delete(`/stored-slips/${slip.id}`);
      const remaining = slips.filter((record) => Number(record.id) !== Number(slip.id));
      setSlips(remaining);
      setSelectedSlipId(remaining.length ? Number(remaining[0].id) : null);
      setDocumentPreview(null);
      onNotify?.('success', t('Slip hidden from your Store Slip archive.'));
      const refreshedPeriods = await loadPeriods();
      if (!refreshedPeriods.some(
        (period) => Number(period.year) === selectedYear && Number(period.month) === selectedMonth
      )) {
        setSelectedMonth(null);
      }
    } catch (error) {
      const message = error.response?.data?.error || t('Unable to remove this stored slip.');
      setPageError(message);
      onNotify?.('error', message);
    } finally {
      setDeletingSlipId(null);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-sky-800">{t('Archive')}</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-950">{t('Store Slip')}</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            {t('Browse preserved official receipts, verified bank slips, and payroll deposit proofs by year and month.')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadPeriods()}
          disabled={loadingPeriods || deletingSlipId !== null}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          {loadingPeriods ? t('Refreshing…') : t('Refresh archive')}
        </button>
      </header>

      {pageError && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {pageError}
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <CalendarDays size={18} aria-hidden="true" />
          {t('Choose a year')}
        </div>
        {loadingPeriods ? (
          <p role="status" className="mt-4 text-sm text-slate-600">{t('Loading archive periods…')}</p>
        ) : years.length ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {years.map((year) => (
              <button
                type="button"
                disabled={deletingSlipId !== null}
                key={year}
                onClick={() => {
                  setSelectedYear(year);
                  setSelectedMonth(null);
                  setSlips([]);
                  setSelectedSlipId(null);
                }}
                aria-pressed={selectedYear === year}
                className={`rounded-lg px-4 py-2 text-sm font-bold ring-1 ring-inset transition ${
                  selectedYear === year
                    ? 'bg-sky-800 text-white ring-sky-800'
                    : 'bg-white text-slate-700 ring-slate-300 hover:bg-sky-50'
                }`}
              >
                {year}
              </button>
            ))}
          </div>
        ) : (
          <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
            {t('No stored slips are available for your account yet.')}
          </p>
        )}

        {selectedYear && (
          <div className="mt-5 max-w-sm">
            <label htmlFor="stored-slip-month" className="mb-1.5 block text-sm font-semibold text-slate-700">
              {t('Select Month')}
            </label>
            <select
              id="stored-slip-month"
              value={selectedMonth || ''}
              disabled={deletingSlipId !== null}
              onChange={(event) => {
                const month = Number(event.target.value);
                setSelectedMonth(month || null);
                setSelectedSlipId(null);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
            >
              <option value="">{t('Choose a month')}</option>
              {availableMonths.map((month) => (
                <option key={month} value={month}>{t(MONTH_NAMES[month - 1])}</option>
              ))}
            </select>
          </div>
        )}
      </section>

      {selectedYear && selectedMonth && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-slate-900">
              {t(MONTH_NAMES[selectedMonth - 1])} {selectedYear}
            </h2>
            {!loadingSlips && (
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                {slips.length} {t(slips.length === 1 ? 'stored slip' : 'stored slips')}
              </span>
            )}
          </div>

          {loadingSlips ? (
            <p role="status" className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
              {t('Loading stored slips…')}
            </p>
          ) : slips.length ? (
            <>
              <div className="grid gap-3">
                {slips.map((slip) => {
                  const isFinanceProof = slip.source_type === 'payroll_deposit_proof';
                  const isPayrollReceipt = slip.source_type === 'official_receipt' && Boolean(slip.payroll_batch_id);
                  const slipLabels = getStoredSlipLabels(slip);
                  return (
                  <article
                    key={slip.id}
                    className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-white p-4 shadow-sm ${
                      selectedSlipId === Number(slip.id) ? 'border-sky-400 ring-2 ring-sky-100' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-800">
                        <FileText size={20} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate font-bold text-slate-900">
                          {slip.document_number || slip.bank_reference || t('Stored Slip')}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${
                            isFinanceProof
                              ? 'bg-blue-100 text-blue-900 ring-1 ring-inset ring-blue-300'
                              : isPayrollReceipt
                                ? 'bg-emerald-100 text-emerald-900 ring-1 ring-inset ring-emerald-300'
                                : 'bg-slate-100 text-slate-700'
                          }`}>
                            {t(slipLabels.documentLabel)}
                          </span>
                          <span className="inline-flex rounded-full bg-violet-50 px-2.5 py-1 text-[11px] font-bold text-violet-900 ring-1 ring-inset ring-violet-200">
                            {t(slipLabels.savingType)}
                          </span>
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset ${
                            slipLabels.transactionLabel === 'Withdrawal'
                              ? 'bg-rose-50 text-rose-900 ring-rose-200'
                              : slipLabels.transactionLabel === 'Deposit'
                                ? 'bg-teal-50 text-teal-900 ring-teal-200'
                                : 'bg-slate-100 text-slate-700 ring-slate-200'
                          }`}>
                            {t(slipLabels.transactionLabel)}
                          </span>
                          {slip.member_name && <span className="text-sm text-slate-600">{slip.member_name}</span>}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {(isFinanceProof || isPayrollReceipt) && (
                        <div className="mr-auto grid min-w-56 gap-1 text-xs text-slate-600 sm:grid-cols-2">
                          <span><strong>{t('Period')}:</strong> {slip.payroll_period || '—'}</span>
                          <span><strong>{t('Deduction Type')}:</strong> {formatPayrollDeductionType(slip.payroll_deduction_type)}</span>
                          <span><strong>{t('Amount')}:</strong> {Number(slip.amount || 0).toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB</span>
                          <span>
                            <strong>{isFinanceProof ? t('Submitted By') : t('Verified & Issued By')}:</strong>{' '}
                            {isFinanceProof
                              ? `Finance — ${slip.issued_by_name || '—'}`
                              : `Accountant — ${slip.payroll_verified_by_name || slip.issued_by_name || '—'}`}
                          </span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setDetailsSlip(slip)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-sm font-semibold text-violet-900 hover:bg-violet-100"
                      >
                        <Info size={16} aria-hidden="true" />
                        {t('Type & Details')}
                      </button>
                      {slip.bank_document_filename && (
                        <button
                          type="button"
                          onClick={() => void handleOpenBankDocument(slip)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Eye size={16} aria-hidden="true" />
                          {t('View bank slip')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedSlipId(Number(slip.id))}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-800 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-900"
                      >
                        <Eye size={16} aria-hidden="true" />
                        {t('View / Print')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(slip)}
                        disabled={deletingSlipId !== null}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                      >
                        <Trash2 size={16} aria-hidden="true" />
                        {deletingSlipId === Number(slip.id) ? t('Removing…') : t('Delete Slip')}
                      </button>
                    </div>
                  </article>
                  );
                })}
              </div>

              {selectedSlip && (
                <StoredSlipDocument slip={selectedSlip} settings={settings} />
              )}
            </>
          ) : (
            <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
              {t('No slips are stored for this month.')}
            </p>
          )}
        </section>
      )}

      {documentPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('Stored bank document')}
          onClick={() => setDocumentPreview(null)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <h2 className="truncate font-semibold text-slate-900">{documentPreview.name}</h2>
              <div className="flex shrink-0 items-center gap-2">
                <a
                  href={documentPreview.url}
                  download={documentPreview.name}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download size={16} aria-hidden="true" />
                  {t('Download')}
                </a>
                <button
                  type="button"
                  onClick={() => setDocumentPreview(null)}
                  aria-label={t('Close')}
                  className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </header>
            <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-3">
              {documentPreview.mimeType?.startsWith('image/') ? (
                <img src={documentPreview.url} alt={documentPreview.name} className="mx-auto max-h-[78vh] max-w-full object-contain" />
              ) : documentPreview.mimeType === 'application/pdf' ? (
                <iframe title={documentPreview.name} src={documentPreview.url} className="h-[78vh] w-full rounded-lg bg-white" />
              ) : (
                <p className="p-6 text-center text-sm text-slate-700">
                  {t('Preview is not available for this file type. Use Download to open it.')}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
      {detailsSlip && (() => {
        const detailLabels = getStoredSlipLabels(detailsSlip);
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="stored-slip-details-title"
            onClick={() => setDetailsSlip(null)}
          >
            <section
              className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 id="stored-slip-details-title" className="text-lg font-bold text-slate-950">
                    {t('Stored Slip Type & Details')}
                  </h2>
                  <p className="mt-1 break-all text-sm text-slate-600">
                    {detailsSlip.document_number || detailsSlip.bank_reference || t('Stored Slip')}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={t('Close')}
                  onClick={() => setDetailsSlip(null)}
                  className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50"
                >
                  <X size={18} />
                </button>
              </div>
              <dl className="mt-5 space-y-3 rounded-lg bg-slate-50 p-4 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="font-semibold text-slate-600">{t('File / Document Type')}</dt>
                  <dd className="font-bold text-slate-900">{t(detailLabels.documentLabel)}</dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="font-semibold text-slate-600">{t('Saving Type')}</dt>
                  <dd className="font-bold text-slate-900">{t(detailLabels.savingType)}</dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="font-semibold text-slate-600">{t('Transaction Type')}</dt>
                  <dd className="font-bold text-slate-900">{t(detailLabels.transactionLabel)}</dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="font-semibold text-slate-600">{t('Member')}</dt>
                  <dd className="font-bold text-slate-900">{detailsSlip.member_name || t('Not recorded')}</dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="font-semibold text-slate-600">{t('Amount')}</dt>
                  <dd className="font-bold text-slate-900">
                    {Number(detailsSlip.amount || 0).toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="font-semibold text-slate-600">{t('Reference')}</dt>
                  <dd className="break-all text-right font-medium text-slate-900">
                    {detailsSlip.bank_reference || detailsSlip.system_reference || t('Not recorded')}
                  </dd>
                </div>
              </dl>
              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  onClick={() => setDetailsSlip(null)}
                  className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
                >
                  {t('Close')}
                </button>
              </div>
            </section>
          </div>
        );
      })()}
    </div>
  );
}
