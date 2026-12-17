const systemSettingDefinitions = [
  {
    key: 'min_monthly_salary',
    defaultValue: '100',
    description: 'Minimum monthly salary required for MAU staff membership (ETB)',
    type: 'amount',
  },
  {
    key: 'registration_fee',
    defaultValue: '50',
    description: 'Non-refundable registration fee in ETB',
    type: 'amount',
  },
  {
    key: 'share_unit_price',
    defaultValue: '100',
    description: 'Price per single share in ETB',
    type: 'positiveAmount',
  },
  {
    key: 'saving_interest_rate',
    defaultValue: '7',
    description: 'Annual regular saving interest rate (%)',
    type: 'rate',
  },
  {
    key: 'loan_interest_rate',
    defaultValue: '15',
    description: 'Annual loan interest rate (%) - declining balance',
    type: 'rate',
  },
  {
    key: 'loan_salary_deduction_limit_percent',
    defaultValue: '33.3333333333',
    description: 'Maximum monthly loan installment as a percentage of member salary (%)',
    type: 'rate',
    maxValue: 100,
  },
  {
    key: 'max_active_loans_per_member',
    defaultValue: '1',
    description: 'Maximum active or pending loans allowed per member',
    type: 'integer',
  },
  {
    key: 'max_loan_guarantors',
    defaultValue: '3',
    description: 'Maximum guarantors accepted for a loan application',
    type: 'integer',
  },
  {
    key: 'min_membership_months_for_loan',
    defaultValue: '6',
    description: 'Minimum membership months required before borrowing',
    type: 'integer',
  },
  {
    key: 'min_saving_months',
    defaultValue: '6',
    description: 'Minimum saving tenure months required before a loan can be recommended',
    type: 'integer',
  },
  {
    key: 'max_loan_cap',
    defaultValue: '500000',
    description: 'Maximum loan amount in ETB allowed by MAU SACCO',
    type: 'positiveAmount',
  },
  {
    key: 'withdrawal_saving_limit_threshold',
    defaultValue: '0',
    description: 'Minimum combined savings balance required before a withdrawal (ETB)',
    type: 'amount',
  },
  {
    key: 'interest_free_service_charge',
    defaultValue: '10',
    description: 'Interest-free option service charge rate (%)',
    type: 'rate',
  },
  {
    key: 'loan_multiplier',
    defaultValue: '6',
    description: 'Maximum loan multiplier of a member’s regular savings and shares',
    type: 'positiveNumber',
  },
  {
    key: 'max_loan_months',
    defaultValue: '60',
    description: 'Maximum loan repayment period in months',
    type: 'positiveInteger',
  },
  {
    key: 'min_loan_months',
    defaultValue: '1',
    description: 'Minimum loan period in months',
    type: 'positiveInteger',
  },
  {
    key: 'min_monthly_saving',
    defaultValue: '100',
    description: 'Minimum positive monthly saving plan amount in ETB',
    type: 'positiveAmount',
  },
  {
    key: 'regular_saving_window_days',
    defaultValue: '5',
    description: 'Number of days after month start when regular saving windows may open',
    type: 'integer',
  },
  {
    key: 'dividend_tax_rate',
    defaultValue: '10',
    description: 'Dividend withholding tax rate (%)',
    type: 'rate',
  },
  {
    key: 'max_dividend_period_days',
    defaultValue: '366',
    description: 'Maximum number of days in a dividend distribution period',
    type: 'positiveInteger',
  },
  {
    key: 'max_warnings_before_dismissal',
    defaultValue: '3',
    description: 'Maximum member warnings before dismissal',
    type: 'positiveInteger',
  },
  {
    key: 'official_bank_name',
    defaultValue: 'Commercial Bank of Ethiopia (CBE)',
    description: 'Official SACCO deposit bank name',
    type: 'text',
    maxLength: 120,
  },
  {
    key: 'official_bank_account_number',
    defaultValue: '1000404831627',
    description: 'Official SACCO deposit account number',
    type: 'text',
    maxLength: 64,
  },
  {
    key: 'official_bank_account_name',
    defaultValue: 'MAU SACCO',
    description: 'Official SACCO deposit account name',
    type: 'text',
    maxLength: 120,
  },
  {
    key: 'enable_regular_saving',
    defaultValue: '1',
    description: 'Enable Regular Saving type (1=Yes, 0=No)',
    type: 'boolean',
  },
  {
    key: 'enable_non_regular_saving',
    defaultValue: '1',
    description: 'Enable Non-Regular Saving type (1=Yes, 0=No)',
    type: 'boolean',
  },
  {
    key: 'enable_interest_15_loan',
    defaultValue: '1',
    description: 'Enable interest-bearing loan type (1=Yes, 0=No)',
    type: 'boolean',
  },
  {
    key: 'enable_interest_free_loan',
    defaultValue: '1',
    description: 'Enable interest-free loan type (1=Yes, 0=No)',
    type: 'boolean',
  },
];

const systemSettingDefinitionByKey = new Map(
  systemSettingDefinitions.map((definition) => [definition.key, definition])
);
const officialBankSettingKeys = [
  'official_bank_name',
  'official_bank_account_number',
  'official_bank_account_name',
];

module.exports = {
  officialBankSettingKeys,
  systemSettingDefinitions,
  systemSettingDefinitionByKey,
};
