const DEDUCTION_TYPE_LABELS = {
  share: 'Share',
  saving: 'Regular Saving',
  both: 'Share & Regular Saving',
  loan_repayment: 'Loan Repayment',
};

export function formatPayrollDeductionType(value) {
  const deductionType = String(value || '').trim().toLowerCase();
  return DEDUCTION_TYPE_LABELS[deductionType] || value || '—';
}
