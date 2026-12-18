import { useEffect, useRef, useState } from 'react';
import { ShieldAlert, CheckCircle2, RefreshCw, Printer, Gift, FileCheck2, XCircle, Trash2 } from 'lucide-react';
import api from '../../api/client';
import MemberSearchSelect from '../../components/MemberSearchSelect';
import OfficialBankAccount from '../../components/OfficialBankAccount';
import OfficialReceipt from '../../components/OfficialReceipt';
import PayrollDepositProof from '../../components/PayrollDepositProof';
import ReportsPage from './ReportsPage';
import { formatPayrollDeductionType } from '../../utils/payrollLabels';
import { sortNewestFirst } from '../../utils/sortByTimestamp';
import { formatAccountingNumber, formatCurrency, formatEthiopianDate, formatEthiopianTimestamp, getCurrencyUnit } from '../../utils/ethiopianAccounting';
import { useLanguage } from '../../i18n/useLanguage';

const toFiniteNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const formatNumber = (value, fractionDigits) => {
  const number = toFiniteNumber(value);
  return formatAccountingNumber(number, undefined, fractionDigits === undefined
    ? undefined
    : { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits });
};

const formatEtb = (value) => formatCurrency(value);

const formatLedgerDate = (value) => formatEthiopianDate(value);

const OFFICIAL_VOUCHER_CATEGORIES = [
  { value: 'መደበኛ ቁጠባ', label: 'መደበኛ ቁጠባ (Regular Saving)' },
  { value: 'መደበኛ ያልሆነ ቁጠባ', label: 'መደበኛ ያልሆነ ቁጠባ (Non-Regular Saving)' },
  { value: 'እንቅስቃሴ ቁጠባ', label: 'እንቅስቃሴ ቁጠባ (Mobile/Transaction Saving)' },
  { value: 'የጊዜ ገደብ ቁጠባ', label: 'የጊዜ ገደብ ቁጠባ (Time Deposit)' },
  { value: 'ድርሻ ዋና', label: 'ድርሻ ዋና (Share Capital)' },
  { value: 'የብድር ወለድ', label: 'የብድር ወለድ (Loan Interest)' },
  { value: 'መመዝገቢያ', label: 'መመዝገቢያ (Registration Fee)' },
  { value: 'የብድር መ偿ወቻ', label: 'የብድር መ偿ወቻ (Loan Repayment)' },
  { value: 'ቅጣት', label: 'ቅጣት (Penalty)' },
  { value: 'ሌሎች', label: 'ሌሎች (Others)' },
];

export default function LedgerAuditPage({
  user,
  settings = [],
  onRefresh,
  onNotify,
  view = 'ledger',
  onNavigate,
  reportSummary,
  loansList = [],
}) {
  const { t } = useLanguage();
  const isLedgerView = view === 'ledger';
  const isBankSlipsView = view === 'bank-slips';
  const isVouchersView = view === 'vouchers';
  const [ledger, setLedger] = useState([]);
  const [transactionDate, setTransactionDate] = useState('');
  const [dailyTransactions, setDailyTransactions] = useState(null);
  const dailyRequestId = useRef(0);
  const [logs, setLogs] = useState([]);
  const [auditLogsSubmitting, setAuditLogsSubmitting] = useState(false);
  const [findings, setFindings] = useState([]);
  const [dividends, setDividends] = useState([]);
  const [reconciliation, setReconciliation] = useState(null);

  const [form, setForm] = useState({
    entry_type: 'income',
    category: 'service_fee',
    amount: '',
    bank_reference: '',
    description: '',
  });

  const [findingForm, setFindingForm] = useState({
    title: '',
    severity: 'warning',
    target_type: 'general',
    description: '',
  });

  const [divForm, setDivForm] = useState({
    fiscal_year: '',
    total_profit_pool: '',
    period_start: '',
    period_end: '',
  });
  const [vouchers, setVouchers] = useState([]);
  const [bankSlips, setBankSlips] = useState([]);
  const [selectedVoucher, setSelectedVoucher] = useState(null);
  const [selectedBankSlip, setSelectedBankSlip] = useState(null);
  const [bankSlipMode, setBankSlipMode] = useState('');
  const [verificationForm, setVerificationForm] = useState({
    verified_amount: '',
    bank_reference: '',
    rejection_note: '',
  });
  const [bankSlipSubmitting, setBankSlipSubmitting] = useState(false);
  const [voucherMembers, setVoucherMembers] = useState([]);
  const [voucherForm, setVoucherForm] = useState({
    voucher_type: 'receipt',
    category: 'መደበኛ ቁጠባ',
    member_id: '',
    amount: '',
    description: '',
    bank_reference: '',
  });

  const canViewLedger = ['accountant', 'chairperson', 'auditor', 'admin'].includes(user.role);
  const canPostLedger = ['accountant', 'admin'].includes(user.role);
  const canDistributeDiv = ['accountant', 'admin'].includes(user.role);
  const canViewAudit = user.role === 'auditor';
  const canViewFindings = ['auditor', 'chairperson'].includes(user.role);
  const canManageAuditLogs = user.role === 'auditor';
  const canPostFinding = user.role === 'auditor';
  const canResolveFinding = user.role === 'chairperson';
  const canViewVouchers = ['accountant', 'chairperson', 'auditor'].includes(user.role);
  const canGenerateVoucher = user.role === 'accountant';
  const pageTitle = user.role === 'auditor'
    ? 'Ledger & Audit'
    : user.role === 'chairperson'
      ? 'Chairperson Ledger Oversight'
      : 'Accounting Ledger';

  const loadAll = async () => {
    try {
      if (isLedgerView && canViewLedger) {
        const [lRes, dRes] = await Promise.all([
          api.get('/ledger'),
          api.get('/dividends'),
        ]);
        setLedger(sortNewestFirst(lRes.data, 'entry_date'));
        setDividends(dRes.data);
      }
      if (isLedgerView && canViewFindings) {
        const response = await api.get('/audit-findings');
        setFindings(response.data);
      }
      if (isVouchersView && canViewVouchers) {
        const [voucherResponse, memberResponse, bankSlipResponse] = await Promise.all([
          api.get('/savings/vouchers'),
          canGenerateVoucher ? api.get('/members') : Promise.resolve({ data: [] }),
          canGenerateVoucher ? api.get('/savings/bank-slips/inbox') : Promise.resolve({ data: [] }),
        ]);
        setVouchers(voucherResponse.data);
        setVoucherMembers(memberResponse.data);
        setBankSlips(Array.isArray(bankSlipResponse.data) ? bankSlipResponse.data : []);
      }
      if (isBankSlipsView && canGenerateVoucher) {
        const response = await api.get('/savings/bank-slips/inbox');
        setBankSlips(Array.isArray(response.data) ? response.data : []);
      }
      if (isLedgerView && canViewAudit) {
        const aRes = await api.get('/audit-logs');
        setLogs(sortNewestFirst(aRes.data, 'created_at'));
      }
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to load financial records.');
    }
  };

  const loadDailyTransactions = async () => {
    const requestId = ++dailyRequestId.current;
    if (!isLedgerView || !canViewLedger) return;
    try {
      const res = await api.get('/accountant/daily-transactions', {
        params: transactionDate ? { date: transactionDate } : {},
      });
      if (requestId !== dailyRequestId.current) return;
      const transactions = Array.isArray(res.data?.transactions)
        ? res.data.transactions.filter(Boolean)
        : Array.isArray(res.data)
          ? res.data.filter(Boolean)
          : [];
      const responseDate = Array.isArray(res.data) ? transactionDate : res.data?.date;
      setDailyTransactions({
        date: responseDate || transactionDate,
        count: Number.isFinite(Number(res.data?.count)) ? Number(res.data.count) : transactions.length,
        transactions: sortNewestFirst(transactions, 'transaction_date'),
      });
    } catch (err) {
      if (requestId !== dailyRequestId.current) return;
      onNotify('error', err.response?.data?.error || 'Failed to load daily transactions.');
    }
  };

  useEffect(() => {
    loadAll();
  }, [user, view]);

  useEffect(() => {
    loadDailyTransactions();
  }, [transactionDate, user, view]);

  const visibleDailyTransactions = dailyTransactions?.date === transactionDate
    ? dailyTransactions
    : null;

  const handleAddEntry = async (e) => {
    e.preventDefault();
    try {
      await api.post('/ledger', form);
      onNotify('success', 'Ledger entry recorded.');
      setForm({ ...form, amount: '', bank_reference: '', description: '' });
      loadAll();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to record ledger entry.');
    }
  };

  const handleRunReconciliation = async () => {
    try {
      const res = await api.get('/audit-reconciliation');
      setReconciliation(res.data);
      onNotify('success', 'System reconciliation check completed.');
      loadAll();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Reconciliation failed.');
    }
  };

  const handleCreateFinding = async (e) => {
    e.preventDefault();
    try {
      await api.post('/audit-findings', findingForm);
      onNotify('success', 'Audit finding submitted.');
      setFindingForm({ title: '', severity: 'warning', target_type: 'general', description: '' });
      loadAll();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to submit finding.');
    }
  };

  const handleResolveFinding = async (id) => {
    try {
      await api.patch(`/audit-findings/${id}/resolve`);
      onNotify('success', 'Audit finding marked as resolved.');
      loadAll();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to resolve finding.');
    }
  };

  const handleDeleteAuditLog = async (id) => {
    if (!window.confirm('Delete this audit log entry? Financial ledger entries and balances will not be changed.')) return;
    setAuditLogsSubmitting(true);
    try {
      await api.delete(`/audit-logs/${id}`);
      setLogs((currentLogs) => currentLogs.filter((log) => log.id !== id));
      onNotify('success', 'Audit log deleted.');
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to delete audit log.');
    } finally {
      setAuditLogsSubmitting(false);
    }
  };

  const handleClearAuditLogs = async () => {
    if (!window.confirm('Clear all system audit logs? Financial ledger entries and balances will not be changed.')) return;
    setAuditLogsSubmitting(true);
    try {
      const response = await api.delete('/audit-logs/clear');
      setLogs([]);
      onNotify('success', `${response.data.deleted_count} audit log entries cleared.`);
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to clear audit logs.');
    } finally {
      setAuditLogsSubmitting(false);
    }
  };

  const handleDistributeDividend = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/dividends/distribute', divForm);
      onNotify('success', res.data.message);
      setDivForm({ fiscal_year: '', total_profit_pool: '', period_start: '', period_end: '' });
      loadAll();
      if (onRefresh) onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Dividend distribution failed.');
    }
  };

  const handleGenerateVoucher = async (e) => {
    e.preventDefault();
    try {
      if (selectedBankSlip) {
        const response = await api.post(`/savings/bank-slips/${selectedBankSlip.id}/post`);
        onNotify('success', response.data.message);
        setSelectedBankSlip(null);
        setBankSlipMode('');
        setVoucherForm({
          voucher_type: 'receipt',
          category: 'መደበኛ ቁጠባ',
          member_id: '',
          amount: '',
          description: '',
          bank_reference: '',
        });
        await loadAll();
        return;
      }
      const { category, ...voucherFields } = voucherForm;
      const response = await api.post('/savings/vouchers', {
        ...voucherFields,
        official_category: category,
        member_id: Number(voucherForm.member_id),
        amount: Number(voucherForm.amount),
      });
      onNotify('success', response.data.message);
      setVoucherForm({ ...voucherForm, amount: '', description: '', bank_reference: '' });
      await loadAll();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to generate official voucher.');
    }
  };

  const getSlipCategory = (accountType) => ({
    regular_saving: 'መደበኛ ቁጠባ',
    non_regular_saving: 'መደበኛ ያልሆነ ቁጠባ',
    share: 'ድርሻ ዋና',
  }[accountType] || 'ሌሎች');

  const selectBankSlipForVoucher = (slip) => {
    setSelectedBankSlip(slip);
    setBankSlipMode('voucher');
    setVoucherForm({
      voucher_type: 'receipt',
      category: getSlipCategory(slip.account_type),
      member_id: String(slip.member_id),
      amount: String(slip.amount),
      description: `CBE-reconciled deposit ${slip.system_reference}`,
      bank_reference: slip.bank_reference,
    });
  };

  const selectBankSlipForVerification = (slip) => {
    setSelectedBankSlip(slip);
    setBankSlipMode('verify');
    setVerificationForm({
      verified_amount: '',
      bank_reference: '',
      rejection_note: '',
    });
  };

  const handleVerifyBankSlip = async (event) => {
    event.preventDefault();
    if (!selectedBankSlip || bankSlipMode !== 'verify') return;
    setBankSlipSubmitting(true);
    try {
      const response = await api.post(`/savings/bank-slips/${selectedBankSlip.id}/verify`, {
        verified_amount: Number(verificationForm.verified_amount),
        bank_reference: verificationForm.bank_reference,
      });
      onNotify('success', `${response.data.message} The slip is ready in Official Vouchers.`);
      setSelectedBankSlip(null);
      setBankSlipMode('');
      setVerificationForm({ verified_amount: '', bank_reference: '', rejection_note: '' });
      await loadAll();
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to reconcile bank slip.');
    } finally {
      setBankSlipSubmitting(false);
    }
  };

  const handleRejectBankSlip = async () => {
    if (!selectedBankSlip || !verificationForm.rejection_note.trim()) return;
    setBankSlipSubmitting(true);
    try {
      await api.post(`/savings/bank-slips/${selectedBankSlip.id}/reject`, {
        note: verificationForm.rejection_note,
      });
      onNotify('success', 'Bank slip rejected.');
      setSelectedBankSlip(null);
      setBankSlipMode('');
      setVerificationForm({ verified_amount: '', bank_reference: '', rejection_note: '' });
      await loadAll();
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to reject bank slip.');
    } finally {
      setBankSlipSubmitting(false);
    }
  };

  const totalIncome = ledger
    .filter((l) => l?.entry_type === 'income' && Number(l?.affects_treasury) !== 0)
    .reduce((sum, entry) => sum + toFiniteNumber(entry?.amount), 0);
  const totalExpense = ledger
    .filter((l) => l?.entry_type === 'expense' && Number(l?.affects_treasury) !== 0)
    .reduce((sum, entry) => sum + toFiniteNumber(entry?.amount), 0);

  return (
    <div className="space-y-6">
      {(isBankSlipsView || isVouchersView) && <OfficialBankAccount settings={settings} />}
      {isLedgerView && (
        <header className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">{t(pageTitle)}</h1>
          <p className="mt-1 text-sm text-slate-600">
            Financial summaries, dividend distribution, daily transactions, and ledger records.
          </p>
        </header>
      )}

      {/* Financial Summary */}
      {isLedgerView && canViewLedger && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Total Income')}</p>
            <h3 className="text-2xl font-bold text-sky-700 mt-1">{formatEtb(totalIncome)}</h3>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Total Expense')}</p>
            <h3 className="text-2xl font-bold text-red-700 mt-1">{formatEtb(totalExpense)}</h3>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">
              {t('MAU SACCO Bank Account / Total Treasury Balance')}
            </p>
            <h3 className="text-2xl font-bold text-blue-900 mt-1">
              {formatEtb(totalIncome - totalExpense)}
            </h3>
          </div>
        </div>
      )}

      {/* Auditor Automated Reconciliation & Print */}
      {isLedgerView && canViewAudit && (
        <div className="bg-white rounded-xl border border-sky-200 shadow-sm p-6 space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <div>
              <h3 className="text-lg font-bold text-sky-900 flex items-center gap-2">
                <ShieldAlert size={20} /> Auditor Verification & Reconciliation (አንቀጽ 22)
              </h3>
              <p className="text-xs text-slate-500">
                Verify that member balances, passbooks, loan guarantors, and 3-strike warnings are consistent.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleRunReconciliation}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <RefreshCw size={14} /> Run Reconciliation Check
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Printer size={14} /> Print Audit Report
              </button>
            </div>
          </div>

          {reconciliation && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className={`p-3 rounded-lg border ${reconciliation.regular_saving_match ? 'bg-sky-50 border-sky-200' : 'bg-red-50 border-red-200'}`}>
                <strong>Regular Saving Sync:</strong>{' '}
                {reconciliation.regular_saving_match ? 'MATCHED' : 'MISMATCH'}
                <div className="mt-1 text-slate-600">
                  Members: {formatNumber(reconciliation.member_regular_total)} | Passbook: {formatNumber(reconciliation.passbook_regular_total)}
                </div>
              </div>
              <div className={`p-3 rounded-lg border ${reconciliation.share_match ? 'bg-sky-50 border-sky-200' : 'bg-red-50 border-red-200'}`}>
                <strong>Share Capital Sync:</strong>{' '}
                {reconciliation.share_match ? 'MATCHED' : 'MISMATCH'}
                <div className="mt-1 text-slate-600">
                  Members: {formatNumber(reconciliation.member_share_total)} | Passbook: {formatNumber(reconciliation.passbook_share_total)}
                </div>
              </div>
              <div className={`p-3 rounded-lg border ${(reconciliation.loans_missing_guarantor || []).length === 0 ? 'bg-sky-50 border-sky-200' : 'bg-amber-50 border-amber-200'}`}>
                <strong>Loans Missing Guarantors:</strong> {(reconciliation.loans_missing_guarantor || []).length}
              </div>
              <div className={`p-3 rounded-lg border ${(reconciliation.unactioned_3strike_members || []).length === 0 ? 'bg-sky-50 border-sky-200' : 'bg-amber-50 border-amber-200'}`}>
                <strong>Unactioned 3-Strike Warnings:</strong> {(reconciliation.unactioned_3strike_members || []).length}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Auditor Submit Finding */}
      {isLedgerView && canPostFinding && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-4">{t('Submit Audit Finding / Recommendation')}</h3>
          <form onSubmit={handleCreateFinding} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <input
              required
              placeholder="Finding Title *"
              value={findingForm.title}
              onChange={(e) => setFindingForm({ ...findingForm, title: e.target.value })}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
            <select
              value={findingForm.severity}
              onChange={(e) => setFindingForm({ ...findingForm, severity: e.target.value })}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              <option value="critical">Critical</option>
            </select>
            <select
              value={findingForm.target_type}
              onChange={(e) => setFindingForm({ ...findingForm, target_type: e.target.value })}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="general">General</option>
              <option value="loan">Loan Record</option>
              <option value="passbook">Passbook / Saving</option>
              <option value="ledger">Financial Ledger</option>
            </select>
            <input
              required
              placeholder="Detailed Finding & Required Fix *"
              value={findingForm.description}
              onChange={(e) => setFindingForm({ ...findingForm, description: e.target.value })}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
            <div>
              <button type="submit" className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold rounded-lg cursor-pointer">
                Submit Audit Finding
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Audit Findings List */}
      {isLedgerView && canViewFindings && findings.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-4">{t('Audit Inspection Findings')}</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
                <tr>
                  <th className="px-3 py-2">Title</th>
                  <th className="px-3 py-2">Severity</th>
                  <th className="px-3 py-2">Details</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {findings.map((f) => (
                  <tr key={f.id}>
                    <td className="px-3 py-2 font-semibold">{f.title}</td>
                    <td className="px-3 py-2">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                        f.severity === 'critical' ? 'bg-red-100 text-red-700' : f.severity === 'warning' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'
                      }`}>
                        {f.severity}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">{f.description}</td>
                    <td className="px-3 py-2">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                        f.status === 'resolved' ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {f.status}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      {canResolveFinding && f.status === 'open' && (
                        <button
                          onClick={() => handleResolveFinding(f.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-sky-600 text-white text-xs rounded cursor-pointer"
                        >
                          <CheckCircle2 size={13} /> Mark Resolved
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Annual Dividend Distribution */}
      {isLedgerView && canDistributeDiv && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
          <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <Gift size={20} className="text-indigo-700" /> Annual Dividend Distribution (የትርፍ ክፍፍል)
          </h3>
          <form onSubmit={handleDistributeDividend} className="flex flex-wrap gap-4 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Fiscal Year *</label>
              <input
                required
                placeholder="e.g. 2018/2019 E.C."
                value={divForm.fiscal_year}
                onChange={(e) => setDivForm({ ...divForm, fiscal_year: e.target.value })}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Period Start (inclusive) *</label>
              <input
                type="date"
                required
                value={divForm.period_start}
                onChange={(e) => setDivForm({ ...divForm, period_start: e.target.value })}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Period End (exclusive) *</label>
              <input
                type="date"
                required
                value={divForm.period_end}
                onChange={(e) => setDivForm({ ...divForm, period_end: e.target.value })}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Total Profit Pool (ETB) *')}</label>
              <input
                type="number"
                required
                min="1"
                step="0.01"
                value={divForm.total_profit_pool}
                onChange={(e) => setDivForm({ ...divForm, total_profit_pool: e.target.value })}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <button type="submit" className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold rounded-lg cursor-pointer">
              Distribute Profit by Share Weight
            </button>
          </form>
          <p className="text-xs text-slate-500">
            Share weight (η) is the amount held, day-weighted across the selected period, divided by 30.
            Gross dividend is allocated by total η; 10% tax is withheld and 90% is credited.
          </p>

          {dividends.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
                  <tr>
                    <th className="px-3 py-2">ተ.ቁ</th>
                    <th className="px-3 py-2">የማህበሩ አባላት ስም</th>
                    <th className="px-3 py-2">ቀን</th>
                    <th className="px-3 py-2">ዕጣ</th>
                    <th className="px-3 py-2">የዕጣ ሚዛን</th>
                    <th className="px-3 py-2">የትርፍ ድርሻ</th>
                    <th className="px-3 py-2">የግብር ተቀናሽ 10%</th>
                    <th className="px-3 py-2">የተጣራ ትርፍ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {dividends.map((d, index) => (
                    <tr key={d.id}>
                      <td className="px-3 py-2">{index + 1}</td>
                      <td className="px-3 py-2">{d.full_name} ({d.member_code})</td>
                      <td className="px-3 py-2">{d.period_start || '—'} – {d.period_end || '—'}</td>
                      <td className="px-3 py-2">{formatNumber(d?.share_count)}</td>
                      <td className="px-3 py-2">{formatNumber(d?.member_eta ?? d?.share_weight, 2)}</td>
                      <td className="px-3 py-2">{formatEtb(d?.gross_dividend)}</td>
                      <td className="px-3 py-2">{formatEtb(d?.dividend_tax)}</td>
                      <td className="px-3 py-2 font-bold text-indigo-700">{formatEtb(d?.dividend_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {((isBankSlipsView && canGenerateVoucher) || (isVouchersView && canViewVouchers)) && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="mb-4 text-lg font-bold text-slate-800">
            {isBankSlipsView ? 'Bank Slip Verification' : 'Official Receipt & Payment Vouchers'}
          </h3>
          {canGenerateVoucher && (
            <>
              <section className="mb-5 rounded-lg border border-sky-200 bg-sky-50 p-4">
                <h4 className="font-bold text-slate-900">
                  {isBankSlipsView ? 'Incoming Member Bank Slips' : 'Verified Bank Slips Ready for Voucher'}
                </h4>
                <p className="mt-1 text-sm text-slate-600">
                  {isBankSlipsView
                    ? 'Review submitted system-generated slips and reconcile them against the official bank statement.'
                    : 'Select a verified member slip to post the matched transaction and issue its official voucher.'}
                </p>
                {bankSlips.filter((slip) => isBankSlipsView || slip.status === 'verified').length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">
                    {isBankSlipsView ? 'No member bank slips are awaiting verification.' : 'No verified bank slips are awaiting voucher posting.'}
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {bankSlips
                      .filter((slip) => isBankSlipsView || slip.status === 'verified')
                      .map((slip) => (
                      <article key={slip.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3">
                        <div>
                          <p className="font-semibold text-slate-900">
                            {slip.system_reference} · {slip.member_name} ({slip.member_code})
                          </p>
                          <p className="text-sm text-slate-600">
                            {slip.account_type.replace(/_/g, ' ')}
                            {slip.share_qty > 0 ? ` · ${slip.share_qty} share(s)` : ''}
                          </p>
                          <p className="text-sm text-slate-600">
                            Member account {slip.account_no || 'Not on file'} · Amount {formatEtb(slip.amount ?? slip.expected_amount)}
                            {slip.bank_reference ? ` · CBE Ref ${slip.bank_reference}` : ` · System Ref ${slip.system_reference}`}
                          </p>
                          {slip.deposit_reference && (
                            <p className="text-xs text-blue-800">
                              Member deposit proof: {slip.deposit_reference} · {slip.deposit_date || 'Date unavailable'}
                            </p>
                          )}
                          <p className="text-xs text-slate-500">
                            Previous balance {formatEtb(slip.previous_balance)}
                            {' · '}
                            {slip.status === 'verified' ? 'New balance' : 'Projected balance'} {formatEtb(slip.new_balance)}
                          </p>
                          <p className="text-xs font-semibold uppercase text-amber-700">{slip.status}</p>
                        </div>
                        {['submitted', 'submitted_for_verification'].includes(slip.status) && isBankSlipsView ? (
                          <button
                            type="button"
                            onClick={() => selectBankSlipForVerification(slip)}
                            className="rounded-lg bg-sky-700 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-800"
                          >
                            Reconcile CBE Statement
                          </button>
                        ) : slip.status === 'verified' && isVouchersView ? (
                          <button
                            type="button"
                            onClick={() => selectBankSlipForVoucher(slip)}
                            className="inline-flex items-center gap-2 rounded-lg bg-green-700 px-3 py-2 text-sm font-semibold text-white hover:bg-green-800"
                          >
                            <FileCheck2 size={16} aria-hidden="true" />
                            Use for Voucher
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onNavigate?.('accountant_vouchers')}
                            className="rounded-lg border border-green-300 px-3 py-2 text-sm font-semibold text-green-800 hover:bg-green-50"
                          >
                            Open Official Vouchers
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>

              {isBankSlipsView && selectedBankSlip && bankSlipMode === 'verify' && (
                <form
                  onSubmit={handleVerifyBankSlip}
                  className="mb-5 rounded-lg border border-amber-300 bg-amber-50 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h4 className="font-bold text-slate-900">Reconcile {selectedBankSlip.system_reference}</h4>
                      <p className="mt-1 text-sm text-slate-600">
                        {selectedBankSlip.member_name} ({selectedBankSlip.member_code}) · {selectedBankSlip.account_type.replace(/_/g, ' ')}
                      </p>
                      {Number(selectedBankSlip.expected_amount) > 0 && (
                        <p className="mt-1 text-sm font-semibold text-slate-800">
                          System-locked expected amount: {formatEtb(selectedBankSlip.expected_amount)}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-slate-600">
                        Account {selectedBankSlip.account_no || 'Not on file'} · Previous balance {formatEtb(selectedBankSlip.previous_balance)} · Projected balance {formatEtb(selectedBankSlip.new_balance)}
                      </p>
                      <p className="mt-1 text-xs text-amber-900">
                        Enter the exact posted amount and bank reference from the official CBE statement.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedBankSlip(null);
                        setBankSlipMode('');
                      }}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-white"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-semibold text-slate-600">
                      Statement amount ({getCurrencyUnit()})
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        required
                        value={verificationForm.verified_amount}
                        onChange={(event) => setVerificationForm((current) => ({ ...current, verified_amount: event.target.value }))}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                    </label>
                    <label className="text-xs font-semibold text-slate-600">
                      Actual CBE bank reference
                      <input
                        required
                        maxLength="200"
                        value={verificationForm.bank_reference}
                        onChange={(event) => setVerificationForm((current) => ({ ...current, bank_reference: event.target.value }))}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                    </label>
                    <label className="text-xs font-semibold text-slate-600 sm:col-span-2">
                      Rejection reason (only if the statement does not match)
                      <input
                        maxLength="500"
                        value={verificationForm.rejection_note}
                        onChange={(event) => setVerificationForm((current) => ({ ...current, rejection_note: event.target.value }))}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                    </label>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="submit"
                      disabled={bankSlipSubmitting}
                      className="rounded-lg bg-sky-800 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-900 disabled:opacity-50"
                    >
                      {bankSlipSubmitting ? 'Saving…' : 'Verify & Lock Bank Values'}
                    </button>
                    <button
                      type="button"
                      onClick={handleRejectBankSlip}
                      disabled={bankSlipSubmitting || !verificationForm.rejection_note.trim()}
                      className="inline-flex items-center gap-2 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                      <XCircle size={16} aria-hidden="true" />
                      Reject Slip
                    </button>
                  </div>
                </form>
              )}

              {isVouchersView && (
                <>
                  <p className="mb-4 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-sm leading-5 text-blue-950">
                    <span className="font-semibold">Accountant responsibility:</span> Record the verified cash or bank amount received for a receipt, or disbursed for a payment. When a reconciled Bank Slip is selected, its member, amount, category, and CBE reference are locked to the official statement data.
                  </p>
                  {bankSlipMode !== 'verify' && (
              <form onSubmit={handleGenerateVoucher} className="mb-6 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="text-xs font-semibold text-slate-600">
                  Voucher type
                  <select required disabled={Boolean(selectedBankSlip)} value={voucherForm.voucher_type} onChange={(e) => setVoucherForm({ ...voucherForm, voucher_type: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100">
                    <option value="receipt">Receipt Voucher (የገንዘብ መቀበያ ደረሰኝ)</option>
                    <option value="payment">Payment Voucher (የወጪ ማስመስከሪያ ደረሰኝ)</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  Official category
                  <select required disabled={Boolean(selectedBankSlip)} value={voucherForm.category} onChange={(e) => setVoucherForm({ ...voucherForm, category: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100">
                    {OFFICIAL_VOUCHER_CATEGORIES.map((category) => (
                      <option key={category.value} value={category.value}>{category.label}</option>
                    ))}
                  </select>
                </label>
                <MemberSearchSelect
                  members={voucherMembers}
                  value={voucherForm.member_id}
                  onChange={(memberId) => setVoucherForm({ ...voucherForm, member_id: memberId })}
                  label="Member"
                  disabled={Boolean(selectedBankSlip)}
                  required
                />
                <label className="text-xs font-semibold text-slate-600">
                  {selectedBankSlip ? `CBE-statement verified amount (${getCurrencyUnit()})` : `Verified cash/bank amount (${getCurrencyUnit()}) — entered by Accountant`}
                  <input type="number" min="0.01" step="0.01" required readOnly={Boolean(selectedBankSlip)} value={voucherForm.amount} onChange={(e) => setVoucherForm({ ...voucherForm, amount: e.target.value })} aria-label={`Verified cash or bank amount in ${getCurrencyUnit()}, entered by the Accountant`} className={`mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm ${selectedBankSlip ? 'cursor-not-allowed bg-slate-100' : ''}`} />
                </label>
                <label className="text-xs font-semibold text-slate-600 sm:col-span-2">
                  Description
                  <input value={voucherForm.description} onChange={(e) => setVoucherForm({ ...voucherForm, description: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  Bank / payroll reference
                  <input readOnly={Boolean(selectedBankSlip)} value={voucherForm.bank_reference} onChange={(e) => setVoucherForm({ ...voucherForm, bank_reference: e.target.value })} className={`mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm ${selectedBankSlip ? 'cursor-not-allowed bg-slate-100' : ''}`} />
                </label>
                <div className="flex items-end">
                  <button type="submit" className="w-full rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">
                    {selectedBankSlip ? 'Generate Official Voucher from Verified Slip' : 'Generate Voucher'}
                  </button>
                </div>
              </form>
                  )}
                </>
              )}
            </>
          )}
          {isVouchersView && <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
                <tr>
                  <th className="px-3 py-2">Document No.</th>
                  <th className="px-3 py-2">Document Type</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Member / Period</th>
                  <th className="px-3 py-2">Deduction Type</th>
                  <th className="px-3 py-2">{t('Amount')} ({getCurrencyUnit()})</th>
                  <th className="px-3 py-2">Submitted / Verified By</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {vouchers.map((voucher) => (
                  <tr key={voucher.id}>
                    <td className="px-3 py-2 font-semibold">{voucher.voucher_no}</td>
                    <td className="px-3 py-2">
                      <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${
                        voucher.document_kind === 'finance_bank_deposit_proof'
                          ? 'bg-blue-100 text-blue-900 ring-1 ring-inset ring-blue-300'
                          : voucher.voucher_type === 'payment'
                            ? 'bg-rose-100 text-rose-900 ring-1 ring-inset ring-rose-300'
                            : 'bg-emerald-100 text-emerald-900 ring-1 ring-inset ring-emerald-300'
                      }`}>
                        {voucher.document_kind === 'finance_bank_deposit_proof'
                          ? 'Bank Deposit Proof (Finance)'
                          : voucher.voucher_type === 'payment'
                            ? 'Payment Voucher (Accountant)'
                            : 'Official Receipt (Accountant)'}
                      </span>
                    </td>
                    <td className="px-3 py-2">{voucher.category}</td>
                    <td className="px-3 py-2">
                      {voucher.member_name} ({voucher.payroll_period || voucher.member_code})
                    </td>
                    <td className="px-3 py-2">
                      {voucher.payroll_batch_id
                        ? formatPayrollDeductionType(voucher.deduction_type)
                        : '—'}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{formatEtb(voucher.amount)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {voucher.document_kind === 'finance_bank_deposit_proof'
                        ? `Submitted by Finance — ${voucher.submitted_by_name || '—'}`
                        : voucher.payroll_batch_id
                          ? `Verified & Issued by Accountant — ${voucher.verified_by_name || voucher.issued_by_name || '—'}`
                          : `Issued by Accountant — ${voucher.issued_by_name || '—'}`}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{formatLedgerDate(voucher.issued_at)}</td>
                    <td className="px-3 py-2">
                      <button type="button" onClick={() => setSelectedVoucher(voucher)} className="rounded bg-blue-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-800">
                        View / Print
                      </button>
                    </td>
                  </tr>
                ))}
                {vouchers.length === 0 && (
                  <tr><td colSpan="9" className="px-3 py-6 text-center text-slate-400">No official vouchers or payroll deposit proofs have been stored.</td></tr>
                )}
              </tbody>
            </table>
          </div>}
        </div>
      )}

      {isVouchersView && selectedVoucher && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('Official Receipt & Payment Vouchers')}
          className="fixed inset-0 z-50 overflow-y-auto bg-black/50 p-4"
        >
          <div className="mx-auto my-6 w-full max-w-3xl">
            <div className="mb-3 flex justify-end print:hidden">
              <button
                type="button"
                onClick={() => setSelectedVoucher(null)}
                className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-700"
              >
                {t('Close')}
              </button>
            </div>
            {selectedVoucher.document_kind === 'finance_bank_deposit_proof' ? (
              <PayrollDepositProof
                batch={{
                  ...selectedVoucher,
                  batch_id: selectedVoucher.batch_id,
                  total_amount: selectedVoucher.amount,
                  deposit_reference: selectedVoucher.deposit_reference || selectedVoucher.bank_reference,
                }}
                settings={settings}
              />
            ) : (
              <OfficialReceipt
                kind="voucher"
                settings={settings}
                receipt={{
                  number: selectedVoucher.voucher_no,
                  issuedAt: selectedVoucher.issued_at,
                  memberName: selectedVoucher.member_name,
                  memberId: selectedVoucher.payroll_period || selectedVoucher.member_code,
                  counterpartyLabel: selectedVoucher.member_id == null ? 'Received From' : undefined,
                  counterpartyIdLabel: selectedVoucher.member_id == null ? 'Payroll Period' : undefined,
                  acknowledgementLabel: selectedVoucher.member_id == null
                    ? 'Finance Depositor Acknowledgement'
                    : undefined,
                  category: selectedVoucher.category,
                  amount: selectedVoucher.amount,
                  reference: selectedVoucher.bank_reference,
                  description: selectedVoucher.description,
                  accountantName: selectedVoucher.issued_by_name || '—',
                  isPayrollDepositReceipt: Boolean(selectedVoucher.payroll_batch_id && selectedVoucher.member_id == null),
                  payrollPeriod: selectedVoucher.payroll_period,
                  deductionType: formatPayrollDeductionType(selectedVoucher.deduction_type),
                  submittedByName: selectedVoucher.submitted_by_name,
                  verifiedByName: selectedVoucher.verified_by_name,
                  depositDate: selectedVoucher.deposit_date,
                  voucherType: selectedVoucher.voucher_type,
                }}
              />
            )}
          </div>
        </div>
      )}

      {/* Accountant Income / Expense Form & Ledger */}
      {isLedgerView && canPostLedger && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-4">{t('Record Income / Expense (CBE Bank)')}</h3>
          <form onSubmit={handleAddEntry} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Type</label>
              <select
                value={form.entry_type}
                onChange={(e) => setForm({ ...form, entry_type: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="income">Income (ገቢ)</option>
                <option value="expense">Expense (ወጪ)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Category</label>
              <input
                required
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('Amount')} ({getCurrencyUnit()})</label>
              <input
                type="number"
                step="0.01"
                required
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Description</label>
              <input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t('CBE Bank Reference')}</label>
              <input
                value={form.bank_reference}
                onChange={(e) => setForm({ ...form, bank_reference: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              Save Entry
            </button>
          </form>
        </div>
      )}

      {isLedgerView && canViewLedger && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex flex-wrap justify-between items-end gap-3 mb-4">
            <div>
              <h3 className="text-lg font-bold text-slate-800">{t('Daily Transactions')}</h3>
              <p className="text-xs text-slate-500">
                {visibleDailyTransactions
                  ? transactionDate
                    ? t('{{count}} transactions recorded for {{date}}.', {
                      count: visibleDailyTransactions.count,
                      date: formatLedgerDate(transactionDate),
                    })
                    : t('{{count}} transactions across all dates.', { count: visibleDailyTransactions.count })
                  : t('Loading transactions...')}
              </p>
            </div>
            <div className="flex gap-2 items-end">
              <label className="text-xs font-semibold text-slate-600">
                Transaction date
                <input
                  type="date"
                  value={transactionDate}
                  onChange={(e) => setTransactionDate(e.target.value)}
                  className="block mt-1 px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </label>
              <button
                type="button"
                onClick={() => setTransactionDate('')}
                disabled={!transactionDate}
                className="px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t('Show All Dates')}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Printer size={14} /> Print
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
                <tr>
                  <th className="px-3 py-3">Time</th>
                  <th className="px-3 py-3">Member</th>
                  <th className="px-3 py-3">Source</th>
                  <th className="px-3 py-3">Category / Type</th>
                  <th className="px-3 py-3">{t('Amount')} ({getCurrencyUnit()})</th>
                  <th className="px-3 py-3">Reference / Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visibleDailyTransactions?.transactions?.map((transaction) => (
                  <tr key={`${transaction.source}-${transaction.id}`}>
                    <td className="px-3 py-3">{formatEthiopianTimestamp(transaction.transaction_date)}</td>
                    <td className="px-3 py-3">
                      {transaction.full_name
                        ? `${transaction.full_name} (${transaction.member_code})`
                        : '-'}
                    </td>
                    <td className="px-3 py-3 capitalize">{(transaction.source || 'other').replace('_', ' ')}</td>
                    <td className="px-3 py-3">
                      {transaction.category} / {transaction.transaction_type}
                    </td>
                    <td className="px-3 py-3 font-semibold">{formatNumber(transaction?.amount)}</td>
                    <td className="px-3 py-3 text-slate-600">
                      {[transaction.reference, transaction.description].filter(Boolean).join(' · ') || '-'}
                    </td>
                  </tr>
                ))}
                {visibleDailyTransactions?.transactions?.length === 0 && (
                  <tr>
                    <td colSpan="6" className="px-3 py-6 text-center text-slate-400">
                      {transactionDate
                        ? t('No transactions recorded for {{date}}.', { date: formatLedgerDate(transactionDate) })
                        : t('No transactions recorded across all dates.')}
                      {transactionDate && (
                        <button
                          type="button"
                          onClick={() => setTransactionDate('')}
                          className="ml-2 font-semibold text-blue-800 underline underline-offset-2"
                        >
                          {t('Show All Dates')}
                        </button>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isLedgerView && canViewLedger && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-4">{t('Income & Expense Ledger')}</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
                <tr>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3">Source / Category</th>
                  <th className="px-3 py-3">{t('Amount')} ({getCurrencyUnit()})</th>
                  <th className="px-3 py-3">Bank Reference</th>
                  <th className="px-3 py-3">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {ledger.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-3">{formatLedgerDate(l.entry_date)}</td>
                    <td className="px-3 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          l.entry_type === 'income'
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {l.entry_type}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      {l.category}
                      {Number(l.affects_treasury) === 0 && (
                        <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
                          {l.category === 'Interest' ? 'Accrual - no cash movement' : 'Member allocation'}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 font-semibold">{formatEtb(l?.amount)}</td>
                    <td className="px-3 py-3 font-mono text-xs">{l.bank_reference || '—'}</td>
                    <td className="px-3 py-3 text-slate-600">{l.description || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isLedgerView && canViewAudit && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-slate-800">{t('System Audit Trail')}</h3>
              <p className="mt-1 text-xs text-slate-500">
                Removing audit history does not change financial ledger entries or balances.
              </p>
            </div>
            {canManageAuditLogs && (
              <button
                type="button"
                onClick={handleClearAuditLogs}
                disabled={auditLogsSubmitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 size={14} /> Clear Audit Logs
              </button>
            )}
          </div>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs sticky top-0">
                <tr>
                  <th className="px-3 py-3">Time</th>
                  <th className="px-3 py-3">User</th>
                  <th className="px-3 py-3">Action</th>
                  <th className="px-3 py-3">Details</th>
                  {canManageAuditLogs && <th className="px-3 py-3">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {logs.map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2 text-xs text-slate-500">
                      {formatEthiopianTimestamp(a.created_at)}
                    </td>
                    <td className="px-3 py-2 font-medium">
                      {a.username || 'system'} ({a.role || '-'})
                    </td>
                    <td className="px-3 py-2 font-semibold text-blue-900">{a.action}</td>
                    <td className="px-3 py-2 text-slate-600">{a.details || '-'}</td>
                    {canManageAuditLogs && (
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => handleDeleteAuditLog(a.id)}
                          disabled={auditLogsSubmitting}
                          aria-label={`Delete audit log ${a.id}`}
                          title="Delete audit log"
                          className="inline-flex items-center rounded p-1.5 text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {logs.length === 0 && (
                  <tr>
                    <td colSpan={canManageAuditLogs ? 5 : 4} className="px-3 py-6 text-center text-slate-400">
                      No audit log entries.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {isLedgerView && canViewLedger && (
        <ReportsPage reportSummary={reportSummary} loansList={loansList} />
      )}
    </div>
  );
}