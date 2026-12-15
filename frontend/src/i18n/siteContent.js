import { translateForLanguage } from './LanguageContext';

const englishContent = {
  home: {
    universityName: 'Mekdela Amba University',
    cooperativeName: 'Staff Saving and Credit Cooperative (MAU SACCO)',
    heroSlides: [
      {
        badge: 'SECURE PAYROLL SAVINGS',
        headlineLead: 'Empowering ',
        headlineAccent: 'Financial Growth',
        headlineTail: ' for Mekdela Amba University Staff',
        subtitle: 'Automated monthly payroll deductions with interest and complete passbook transparency.',
        alt: 'University campus building surrounded by greenery',
      },
      {
        badge: 'AFFORDABLE CREDIT SOLUTIONS',
        headlineLead: 'Medium-Term Loans Designed for ',
        headlineAccent: 'Your Life Goals',
        headlineTail: '',
        subtitle: 'Loan eligibility, rates, caps, and repayment periods follow the active SACCO policy settings.',
        alt: 'University students gathering on a campus lawn',
      },
      {
        badge: 'MEMBER-OWNED COOPERATIVE',
        headlineLead: 'Build Your Wealth with ',
        headlineAccent: 'Shared Ownership & Annual Dividends',
        headlineTail: '',
        subtitle: 'Purchase cooperative shares at the current unit price and receive proportional annual profit distributions.',
        alt: 'Quiet university library with study tables and bookshelves',
      },
      {
        badge: 'TRANSPARENT GOVERNANCE',
        headlineLead: '',
        headlineAccent: 'Digital Integrity',
        headlineTail: ' Across Six Dedicated Cooperative Roles',
        subtitle: 'From Chairperson approvals to automated Auditor reconciliation checks—your funds are protected.',
        alt: 'Modern academic and administrative campus buildings',
      },
    ],
    metrics: [
      { value: '7%', label: 'Annual savings interest' },
      { value: 'Up to 500K ETB', label: 'Loan cap · up to 6× own capital' },
      { value: '1–60 months', label: 'Loan term range in current settings' },
    ],
  },
  services: {
    eyebrow: 'Core services',
    heading: 'The tools members use to save, borrow, and stay informed',
    description: 'Services represented in the MAU SACCO management system, from passbook transactions to payroll batches and exit settlement.',
    gallery: [
      { title: 'Savings that grow together', alt: 'Cash savings set aside for the future' },
      { title: 'A passbook for every step', alt: 'A customer using digital financial services' },
      { title: 'A stronger staff community', alt: 'Colleagues collaborating on shared goals' },
    ],
    cards: [
      {
        number: '01',
        title: 'Regular & non-regular savings',
        description: 'Track both savings accounts in your digital passbook. Eligible regular savings earn interest at the rate set by the SACCO and can be posted through payroll batches.',
        detail: 'Interest follows current SACCO settings',
      },
      {
        number: '02',
        title: 'Share capital & dividends',
        description: 'Purchase shares at the current unit price to build ownership equity. Annual profit distributions are calculated in proportion to each eligible member’s share balance.',
        detail: 'Share pricing follows current SACCO settings',
      },
      {
        number: '03',
        title: 'Loans & amortization',
        description: 'Loan eligibility, rates, caps, and repayment periods follow the active SACCO policy settings.',
        detail: 'Up to 3 guarantors or house-map collateral',
      },
      {
        number: '04',
        title: 'Monthly payroll processing',
        description: 'An accountant-run monthly batch records regular savings and scheduled loan installments for active members, with academic and administrative staff categories.',
        detail: 'Posted to payroll records & passbooks',
      },
      {
        number: '05',
        title: 'Member exit & settlement',
        description: 'At exit, settlement totals regular savings, non-regular savings, and shares, then deducts eligible outstanding loan debt and retains the registration fee.',
        detail: 'Transparent net payout calculation',
      },
    ],
    note: 'Rates and limits reflect the system’s configured defaults and may be changed by SACCO administrators. Eligibility and collateral are assessed during the application and review process.',
  },
  about: {
    since: 'Since 2011 E.C.',
    rooted: 'Rooted in the MAU community at Tulu Awuliya.',
    eyebrow: 'About our cooperative',
    heading: 'When we grow together, everyone moves forward.',
    introduction: 'Established in 2011 E.C. at Tulu Awuliya, Mekdela Amba University Employees SACCO serves the university’s academic and administrative staff, including permanent and contract employees.',
    missionTitle: 'Our mission',
    mission: 'To support members through cooperative savings, responsible credit, and shared financial participation.',
    visionTitle: 'Our vision',
    vision: 'A transparent, self-reliant staff cooperative supported by accountable governance and efficient digital services.',
    valuesHeading: 'Our values',
    values: ['Transparency', 'Self-reliance', 'Democratic governance', 'Digital efficiency'],
    rolesHeading: 'Six system roles',
    roles: ['Admin', 'Chairperson', 'Loan Committee', 'Accountant', 'Auditor', 'Member'],
  },
  loanPolicy: {
    eyebrow: 'Loan policy highlights',
    heading: 'Clear checks. Accountable decisions. Tracked repayment.',
    description: 'Loan applications follow system-configured eligibility and collateral rules, then move through role-based review before disbursement.',
    portalLink: 'Access the staff portal',
    cards: [
      {
        title: 'Membership eligibility',
        description: 'Applicants must be active members with at least 6 months of membership. A member can have only one active or pending loan at a time.',
      },
      {
        title: 'Salary capacity indicator',
        description: 'The review screen compares the installment with one-third of monthly salary and displays “OK” or “HIGH RATIO” as a review indicator.',
      },
      {
        title: 'Three-strike warning policy',
        description: 'Warnings can be issued for missed savings, missed loan repayments, or other reasons. The third warning dismisses the member.',
      },
      {
        title: 'Review & disbursement',
        description: 'Member application → Loan Committee review → Chairperson decision → Accountant disbursement and schedule generation.',
      },
    ],
    note: 'The salary-capacity label is a review indicator; the backend does not automatically reject a loan based on a HIGH RATIO result. Loan terms are controlled by current settings.',
  },
  contact: {
    eyebrow: 'We’re here to help',
    heading: 'Let’s make your next step count.',
    description: 'Have a question about membership, savings, or a loan? Send us a message or visit the SACCO office.',
    visitLabel: 'Visit us',
    addressLines: ['Tulu Awuliya, Legambo', 'South Wollo, Ethiopia'],
    phoneLabel: 'Phone support',
    phone: '0995015403',
    emailLabel: 'Email support',
    email: 'kidistgetie876@gmail.com',
    formHeading: 'Send us a message',
    formDescription: 'Fill in the form to open a ready-to-review email draft to {{email}}.',
    nameLabel: 'Your name',
    namePlaceholder: 'Enter your name',
    emailFieldLabel: 'Email address',
    emailPlaceholder: 'you@example.com',
    subjectLabel: 'Subject',
    subjectPlaceholder: 'How can we help?',
    messageLabel: 'Message',
    messagePlaceholder: 'Write your message...',
    submitLabel: 'Send message',
  },
};

function localize(value) {
  if (typeof value === 'string') return translateForLanguage('am', value);
  if (Array.isArray(value)) return value.map(localize);
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, localize(item)])
  );
}

export const DEFAULT_SITE_CONTENT = {
  en: englishContent,
  am: localize(englishContent),
};

export function mergeSiteContent(defaults, overrides) {
  if (Array.isArray(defaults)) {
    return defaults.map((item, index) => (
      Array.isArray(overrides) && index < overrides.length
        ? mergeSiteContent(item, overrides[index])
        : item
    ));
  }
  if (defaults && typeof defaults === 'object') {
    const source = overrides && typeof overrides === 'object' && !Array.isArray(overrides)
      ? overrides
      : {};
    return Object.fromEntries(
      Object.entries(defaults).map(([key, value]) => [
        key,
        mergeSiteContent(value, source[key]),
      ])
    );
  }
  return typeof overrides === 'string' ? overrides : defaults;
}

export function mergeBilingualSiteContent(overrides) {
  return {
    en: mergeSiteContent(DEFAULT_SITE_CONTENT.en, overrides?.en),
    am: mergeSiteContent(DEFAULT_SITE_CONTENT.am, overrides?.am),
  };
}
