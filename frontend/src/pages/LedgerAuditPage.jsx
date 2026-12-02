import { useEffect, useState } from 'react';
import { ShieldAlert, CheckCircle2, RefreshCw, Printer, Gift } from 'lucide-react';
import api from '../api/client';
import { useLanguage } from '../i18n/useLanguage';

export default function LedgerAuditPage({ user, onRefresh, onNotify }) {
  const { t } = useLanguage();
  const [ledger, setLedger] = useState([]);
  const [transactionDate, setTransactionDate] = useState(() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  });
  const [dailyTransactions, setDailyTransactions] = useState(null);
  const [logs, setLogs] = useState([]);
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
  });

  const canViewLedger = ['accountant', 'chairperson', 'auditor', 'admin'].includes(user.role);
  const canPostLedger = ['accountant', 'admin'].includes(user.role);
  const canDistributeDiv = ['accountant', 'chairperson', 'admin'].includes(user.role);
  const canViewAudit = ['auditor', 'admin', 'chairperson'].includes(user.role);
  const canPostFinding = ['auditor', 'admin'].includes(user.role);
  const canResolveFinding = ['auditor', 'chairperson', 'admin'].includes(user.role);

  const loadAll = async () => {
    try {
      if (canViewLedger) {
        const [lRes, fRes, dRes] = await Promise.all([
          api.get('/ledger'),
          api.get('/audit-findings'),
          api.get('/dividends'),
        ]);
        setLedger(lRes.data);
        setFindings(fRes.data);
        setDividends(dRes.data);
      }
      if (canViewAudit) {
        const aRes = await api.get('/audit-logs');
        setLogs(aRes.data);
      }
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to load financial records.');
    }
  };

  const loadDailyTransactions = async () => {
    try {
      const res = await api.get('/accountant/daily-transactions', { params: { date: transactionDate } });
      const transactions = Array.isArray(res.data?.transactions)
        ? res.data.transactions.filter(Boolean)
        : Array.isArray(res.data)
          ? res.data.filter(Boolean)
          : [];
      setDailyTransactions({
        ...res.data,
        count: Number.isFinite(Number(res.data?.count)) ? Number(res.data.count) : transactions.length,
        transactions,
      });
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Failed to load daily transactions.');
    }
  };

  useEffect(() => {
    loadAll();
  }, [user]);

  useEffect(() => {
    loadDailyTransactions();
  }, [transactionDate, user]);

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

  const handleDistributeDividend = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/dividends/distribute', divForm);
      onNotify('success', res.data.message);
      setDivForm({ fiscal_year: '', total_profit_pool: '' });
      loadAll();
      if (onRefresh) onRefresh();
    } catch (err) {
      onNotify('error', err.response?.data?.error || 'Dividend distribution failed.');
    }
  };

  const totalIncome = ledger.filter((l) => l.entry_type === 'income').reduce((s, l) => s + l.amount, 0);
  const totalExpense = ledger.filter((l) => l.entry_type === 'expense').reduce((s, l) => s + l.amount, 0);

  return (
    <div className="space-y-6">
      {/* Financial Summary */}
      {canViewLedger && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Total Income')}</p>
            <h3 className="text-2xl font-bold text-sky-700 mt-1">{totalIncome.toLocaleString()} ETB</h3>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Total Expense')}</p>
            <h3 className="text-2xl font-bold text-red-700 mt-1">{totalExpense.toLocaleString()} ETB</h3>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase">{t('Net Ledger Balance')}</p>
            <h3 className="text-2xl font-bold text-blue-900 mt-1">
              {(totalIncome - totalExpense).toLocaleString()} ETB
            </h3>
          </div>
        </div>
      )}

      {/* Auditor Automated Reconciliation & Print */}
      {canViewAudit && (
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
                  Members: {reconciliation.member_regular_total.toLocaleString()} | Passbook: {reconciliation.passbook_regular_total.toLocaleString()}
                </div>
              </div>
              <div className={`p-3 rounded-lg border ${reconciliation.share_match ? 'bg-sky-50 border-sky-200' : 'bg-red-50 border-red-200'}`}>
                <strong>Share Capital Sync:</strong>{' '}
                {reconciliation.share_match ? 'MATCHED' : 'MISMATCH'}
                <div className="mt-1 text-slate-600">
                  Members: {reconciliation.member_share_total.toLocaleString()} | Passbook: {reconciliation.passbook_share_total.toLocaleString()}
                </div>
              </div>
              <div className={`p-3 rounded-lg border ${reconciliation.loans_missing_guarantor.length === 0 ? 'bg-sky-50 border-sky-200' : 'bg-amber-50 border-amber-200'}`}>
                <strong>Loans Missing Guarantors:</strong> {reconciliation.loans_missing_guarantor.length}
              </div>
              <div className={`p-3 rounded-lg border ${reconciliation.unactioned_3strike_members.length === 0 ? 'bg-sky-50 border-sky-200' : 'bg-amber-50 border-amber-200'}`}>
                <strong>Unactioned 3-Strike Warnings:</strong> {reconciliation.unactioned_3strike_members.length}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Auditor Submit Finding */}
      {canPostFinding && (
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
      {findings.length > 0 && (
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
      {canDistributeDiv && (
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
              Distribute Profit by Shares
            </button>
          </form>

          {dividends.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
                  <tr>
                    <th className="px-3 py-2">Year</th>
                    <th className="px-3 py-2">Member</th>
                    <th className="px-3 py-2">Share Weight</th>
                    <th className="px-3 py-2">Dividend Credited</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {dividends.map((d) => (
                    <tr key={d.id}>
                      <td className="px-3 py-2 font-medium">{d.fiscal_year}</td>
                      <td className="px-3 py-2">{d.full_name} ({d.member_code})</td>
                      <td className="px-3 py-2">{d.share_weight}%</td>
                      <td className="px-3 py-2 font-bold text-indigo-700">{d.dividend_amount.toLocaleString()} ETB</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Accountant Income / Expense Form & Ledger */}
      {canPostLedger && (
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
              <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (ETB)</label>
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

      {canViewLedger && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex flex-wrap justify-between items-end gap-3 mb-4">
            <div>
              <h3 className="text-lg font-bold text-slate-800">{t('Daily Transactions')}</h3>
              <p className="text-xs text-slate-500">
                {dailyTransactions ? `${dailyTransactions.count} transactions recorded` : 'Loading transactions...'}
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
                  <th className="px-3 py-3">Amount (ETB)</th>
                  <th className="px-3 py-3">Reference / Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {dailyTransactions?.transactions?.map((transaction) => (
                  <tr key={`${transaction.source}-${transaction.id}`}>
                    <td className="px-3 py-3">{new Date(transaction.transaction_date).toLocaleTimeString()}</td>
                    <td className="px-3 py-3">
                      {transaction.full_name
                        ? `${transaction.full_name} (${transaction.member_code})`
                        : '-'}
                    </td>
                    <td className="px-3 py-3 capitalize">{(transaction.source || 'other').replace('_', ' ')}</td>
                    <td className="px-3 py-3">
                      {transaction.category} / {transaction.transaction_type}
                    </td>
                    <td className="px-3 py-3 font-semibold">{Number(transaction.amount).toLocaleString()}</td>
                    <td className="px-3 py-3 text-slate-600">
                      {[transaction.reference, transaction.description].filter(Boolean).join(' · ') || '-'}
                    </td>
                  </tr>
                ))}
                {dailyTransactions?.transactions?.length === 0 && (
                  <tr>
                    <td colSpan="6" className="px-3 py-6 text-center text-slate-400">
                      No transactions recorded for this date.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {canViewLedger && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-4">{t('Income & Expense Ledger')}</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs">
                <tr>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3">Category</th>
                  <th className="px-3 py-3">Amount (ETB)</th>
                  <th className="px-3 py-3">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {ledger.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-3">{new Date(l.entry_date).toLocaleDateString()}</td>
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
                    <td className="px-3 py-3">{l.category}</td>
                    <td className="px-3 py-3 font-semibold">{l.amount.toLocaleString()}</td>
                    <td className="px-3 py-3 text-slate-600">{l.description || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {canViewAudit && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="text-lg font-bold text-slate-800 mb-4">{t('System Audit Trail')}</h3>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs sticky top-0">
                <tr>
                  <th className="px-3 py-3">Time</th>
                  <th className="px-3 py-3">User</th>
                  <th className="px-3 py-3">Action</th>
                  <th className="px-3 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {logs.map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2 text-xs text-slate-500">
                      {new Date(a.created_at).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 font-medium">
                      {a.username || 'system'} ({a.role || '-'})
                    </td>
                    <td className="px-3 py-2 font-semibold text-blue-900">{a.action}</td>
                    <td className="px-3 py-2 text-slate-600">{a.details || '-'}</td>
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