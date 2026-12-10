const { db } = require('../database/db');

const voucherCategoryByAccount = {
  share: 'ድርሻ ዋና',
  regular_saving: 'መደበኛ ቁጠባ',
  non_regular_saving: 'መደበኛ ያልሆነ ቁጠባ',
};

function issueVoucher({
  transactionId = null,
  memberId = null,
  accountType,
  transactionType,
  amount,
  description,
  bankReference,
  issuedBy,
  category,
  voucherType: requestedVoucherType,
  ledgerEntryId = null,
  payrollBatchId = null,
}) {
  const voucherType = requestedVoucherType || (transactionType === 'withdrawal' ? 'payment' : 'receipt');
  const latest = db.prepare(`
    SELECT MAX(CAST(voucher_no AS INTEGER)) AS number
    FROM financial_vouchers
    WHERE voucher_type = ?
  `).get(voucherType);
  const documentedLastNumber = voucherType === 'receipt' ? 442 : 384;
  const nextNumber = Math.max(Number(latest.number || 0), documentedLastNumber) + 1;
  const voucherNo = String(nextNumber).padStart(4, '0');
  const voucherCategory = category || voucherCategoryByAccount[accountType];
  const result = db.prepare(`
    INSERT INTO financial_vouchers (
      voucher_no, voucher_type, category, passbook_transaction_id, ledger_entry_id, member_id,
      amount, payroll_batch_id, description, bank_reference, issued_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    voucherNo,
    voucherType,
    voucherCategory,
    transactionId,
    ledgerEntryId,
    memberId,
    amount,
    payrollBatchId,
    description || null,
    bankReference || null,
    issuedBy
  );
  const issuedAt = db.prepare(
    'SELECT issued_at FROM financial_vouchers WHERE id = ?'
  ).get(Number(result.lastInsertRowid)).issued_at;
  return {
    id: Number(result.lastInsertRowid),
    voucher_no: voucherNo,
    voucher_type: voucherType,
    category: voucherCategory,
    amount,
    issued_at: issuedAt,
  };
}

module.exports = { issueVoucher, voucherCategoryByAccount };
