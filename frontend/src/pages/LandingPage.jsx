import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  CalendarCheck,
  CalendarDays,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  HandCoins,
  HeartHandshake,
  Landmark,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Phone,
  Search,
  Share2,
  Scale,
  ShieldCheck,
  TrendingUp,
  Wallet,
  Workflow,
  X,
} from 'lucide-react';
import api from '../api/client';
import PasswordInput from '../components/PasswordInput';
import { useLanguage } from '../i18n/useLanguage';
import LanguageToggle from '../i18n/LanguageToggle';
import { DEFAULT_SITE_CONTENT, mergeBilingualSiteContent } from '../i18n/siteContent';

function normalizeEthiopianMobilePhone(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  const normalizedPhone = digits.startsWith('251') ? `0${digits.slice(3)}` : digits;
  return /^0[79]\d{8}$/.test(normalizedPhone) ? normalizedPhone : null;
}

const navigation = [
  { label: 'Home', href: '#home', module: 'home' },
  { label: 'Core services', href: '#services', module: 'services' },
  { label: 'About us', href: '#about', module: 'about' },
  { label: 'Loan policy', href: '#loan-policy', module: 'loan_policy' },
  { label: 'Contact', href: '#contact', module: 'contact' },
];

const services = [
  {
    icon: Wallet,
    number: '01',
    title: 'Regular & non-regular savings',
    description:
      'Track both savings accounts in your digital passbook. Eligible regular savings earn interest at the rate set by the SACCO and can be posted through payroll batches.',
    detail: 'Interest follows current SACCO settings',
  },
  {
    icon: TrendingUp,
    number: '02',
    title: 'Share capital & dividends',
    description:
      'Purchase shares at the current unit price to build ownership equity. Annual profit distributions are calculated in proportion to each eligible member’s share balance.',
    detail: 'Share pricing follows current SACCO settings',
  },
  {
    icon: HandCoins,
    number: '03',
    title: 'Loans & amortization',
    description:
      'Loan eligibility, rates, caps, and repayment periods follow the active SACCO policy settings.',
    detail: 'Up to 3 guarantors or house-map collateral',
  },
  {
    icon: BadgeCheck,
    number: '04',
    title: 'Monthly payroll processing',
    description:
      'An accountant-run monthly batch records regular savings and scheduled loan installments for active members, with academic and administrative staff categories.',
    detail: 'Posted to payroll records & passbooks',
  },
  {
    icon: HeartHandshake,
    number: '05',
    title: 'Member exit & settlement',
    description:
      'At exit, settlement totals regular savings, non-regular savings, and shares, then deducts eligible outstanding loan debt and retains the registration fee.',
    detail: 'Transparent net payout calculation',
  },
];

const heroSlides = [
  {
    badge: 'SECURE PAYROLL SAVINGS',
    headlineLead: 'Empowering ',
    headlineAccent: 'Financial Growth',
    headlineTail: ' for Mekdela Amba University Staff',
    subtitle: 'Automated monthly payroll deductions with interest and complete passbook transparency.',
    sources: ['/images/mau1.webp'],
    alt: 'University campus building surrounded by greenery',
  },
  {
    badge: 'AFFORDABLE CREDIT SOLUTIONS',
    headlineLead: 'Medium-Term Loans Designed for ',
    headlineAccent: 'Your Life Goals',
    headlineTail: '',
    subtitle: 'Loan eligibility, rates, caps, and repayment periods follow the active SACCO policy settings.',
    sources: ['/images/mau2.webp'],
    alt: 'University students gathering on a campus lawn',
  },
  {
    badge: 'MEMBER-OWNED COOPERATIVE',
    headlineLead: 'Build Your Wealth with ',
    headlineAccent: 'Shared Ownership & Annual Dividends',
    headlineTail: '',
    subtitle: 'Purchase cooperative shares at the current unit price and receive proportional annual profit distributions.',
    sources: ['/images/mau3.webp'],
    alt: 'Quiet university library with study tables and bookshelves',
  },
  {
    badge: 'TRANSPARENT GOVERNANCE',
    headlineLead: '',
    headlineAccent: 'Digital Integrity',
    headlineTail: ' Across Six Dedicated Cooperative Roles',
    subtitle: 'From Chairperson approvals to automated Auditor reconciliation checks—your funds are protected.',
    sources: ['/images/mau4.webp'],
    alt: 'Modern academic and administrative campus buildings',
  },
];

const galleryImages = [
  {
    title: 'Savings that grow together',
    sources: [
      '/images/birr.jpg',
      'https://images.unsplash.com/photo-1526304640581-d334cdbbf45e?auto=format&fit=crop&w=900&q=80',
    ],
    alt: 'Cash savings set aside for the future',
  },
  {
    title: 'A passbook for every step',
    sources: [
      '/images/hero-3.jpg',
      'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=900&q=80',
    ],
    alt: 'A customer using digital financial services',
  },
  {
    title: 'A stronger staff community',
    sources: [
      '/images/hero-2.jpg',
      'https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=900&q=80',
    ],
    alt: 'Colleagues collaborating on shared goals',
  },
];

const loanChecks = [
  {
    icon: CalendarCheck,
    title: 'Membership eligibility',
    description: 'Applicants must be active members with at least 6 months of membership. A member can have only one active or pending loan at a time.',
  },
  {
    icon: Scale,
    title: 'Salary capacity indicator',
    description: 'The review screen compares the installment with one-third of monthly salary and displays “OK” or “HIGH RATIO” as a review indicator.',
  },
  {
    icon: ShieldCheck,
    title: 'Three-strike warning policy',
    description: 'Warnings can be issued for missed savings, missed loan repayments, or other reasons. The third warning dismisses the member.',
  },
  {
    icon: Workflow,
    title: 'Review & disbursement',
    description: 'Member application → Loan Committee review → Chairperson decision → Accountant disbursement and schedule generation.',
  },
];

const currentYear = new Date().getFullYear();
const currentDateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date());
const initialApplicationForm = {
  full_name: '',
  employee_id: '',
  gender: '',
  interest_preference: '',
  job_title: '',
  department: '',
  zone: '',
  woreda: '',
  kebele: '',
  house_no: '',
  phone: '',
  username: '',
  password: '',
  requested_share_count: '1',
  monthly_saving_mode: 'amount',
  monthly_regular_saving: '',
  monthly_salary: '',
  monthly_saving_percentage: '',
  beneficiary_name: '',
  beneficiary_relation: '',
};
const modalInputClass = 'mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-blue-800 focus:ring-4 focus:ring-blue-900/10';
const applicationSectionClass = 'rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5';

function ApplicationField({ label, amharic, children, className = '' }) {
  const { language, t } = useLanguage();

  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="block text-sm font-semibold leading-5 text-slate-800">{t(label)}</span>
      {amharic && language === 'en' && <span className="mt-0.5 block text-xs font-normal leading-4 text-slate-500">{amharic}</span>}
      {children}
    </label>
  );
}
const hasControlCharacters = (value) => Array.from(value).some((character) => {
  const codePoint = character.codePointAt(0);
  return (codePoint <= 8) || codePoint === 11 || codePoint === 12 ||
    (codePoint >= 14 && codePoint <= 31) || (codePoint >= 127 && codePoint <= 159);
});
const applicationTextFieldLabels = [
  ['full_name', 'Full Name'],
  ['job_title', 'Job Title / Position'],
  ['department', 'Department'],
  ['zone', 'Zone'],
  ['woreda', 'Woreda'],
  ['kebele', 'Kebele'],
  ['house_no', 'House No.'],
  ['phone', 'Phone Number'],
  ['username', 'Username'],
  ['beneficiary_name', 'Beneficiary Name'],
  ['beneficiary_relation', 'Beneficiary Relation'],
];
const fallbackImage = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
    <defs>
      <linearGradient id="bg" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#1e3a8a"/>
        <stop offset="1" stop-color="#0369a1"/>
      </linearGradient>
    </defs>
    <rect width="1200" height="800" fill="url(#bg)"/>
    <circle cx="950" cy="170" r="220" fill="#7dd3fc" opacity=".18"/>
    <circle cx="230" cy="690" r="260" fill="#bfdbfe" opacity=".14"/>
    <rect x="390" y="240" width="420" height="320" rx="36" fill="#ffffff" opacity=".12" stroke="#ffffff" stroke-opacity=".5" stroke-width="8"/>
    <path d="M470 470l100-95 75 55 95-115" fill="none" stroke="#7dd3fc" stroke-linecap="round" stroke-linejoin="round" stroke-width="22"/>
    <circle cx="740" cy="315" r="20" fill="#7dd3fc"/>
    <text x="600" y="625" text-anchor="middle" fill="#ffffff" font-family="Arial,sans-serif" font-size="44" font-weight="700">MAU SACCO</text>
    <text x="600" y="675" text-anchor="middle" fill="#dbeafe" font-family="Arial,sans-serif" font-size="22">Growing together</text>
  </svg>
`)}`;

function SafeImage({ sources, alt, className, loading = 'lazy' }) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const source = sources[sourceIndex] || fallbackImage;

  return (
    <img
      src={source}
      alt={alt}
      loading={loading}
      className={className}
      onError={() => setSourceIndex((index) => Math.min(index + 1, sources.length))}
    />
  );
}

export default function LandingPage({ accessControls }) {
  const { language, t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [siteContent, setSiteContent] = useState(DEFAULT_SITE_CONTENT);
  const [siteContentLoadError, setSiteContentLoadError] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [contactErrors, setContactErrors] = useState({});
  const [contactFeedback, setContactFeedback] = useState({ type: '', message: '' });
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactDraft, setContactDraft] = useState(null);
  const [applicationModalOpen, setApplicationModalOpen] = useState(false);
  const [applicationForm, setApplicationForm] = useState(initialApplicationForm);
  const [applicationPhotos, setApplicationPhotos] = useState({ front: '', back: '', selfie: '' });
  const [applicationPhotoLoading, setApplicationPhotoLoading] = useState({ front: false, back: false, selfie: false });
  const [applicationRegistrationFee, setApplicationRegistrationFee] = useState(null);
  const [applicationShareUnitPrice, setApplicationShareUnitPrice] = useState(null);
  const [applicationMinimumSalary, setApplicationMinimumSalary] = useState(null);
  const [applicationStep, setApplicationStep] = useState(1);
  const [applicationResult, setApplicationResult] = useState(null);
  const [applicationError, setApplicationError] = useState('');
  const [applicationSubmitting, setApplicationSubmitting] = useState(false);
  const [applicationVerifyingStaff, setApplicationVerifyingStaff] = useState(false);
  const isModuleOpen = (key) => accessControls?.modules?.[key] !== false;
  const visibleNavigation = navigation.filter((item) => isModuleOpen(item.module));
  const applicationFormRef = useRef(null);
  const registrationFeeRequestRef = useRef(0);
  const staffVerificationAttemptRef = useRef(0);
  const selfieVideoRef = useRef(null);
  const selfieCanvasRef = useRef(null);
  const selfieCameraStreamRef = useRef(null);
  const [selfieCameraActive, setSelfieCameraActive] = useState(false);
  const [selfieCameraError, setSelfieCameraError] = useState('');
  const [selfieCameraUnavailable, setSelfieCameraUnavailable] = useState(false);
  const [selfieCameraAttempt, setSelfieCameraAttempt] = useState(0);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusQuery, setStatusQuery] = useState('');
  const [statusResult, setStatusResult] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [statusLoading, setStatusLoading] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);
  const [carouselTimerReset, setCarouselTimerReset] = useState(0);
  const activeSiteContent = siteContent[language] || DEFAULT_SITE_CONTENT[language];
  const homeContent = activeSiteContent.home;
  const servicesContent = activeSiteContent.services;
  const aboutContent = activeSiteContent.about;
  const loanPolicyContent = activeSiteContent.loanPolicy;
  const contactContent = activeSiteContent.contact;
  const supportPhone = contactContent.phone;
  const supportEmail = contactContent.email;
  const localizedHeroSlides = homeContent.heroSlides.map((slide, index) => ({
    ...heroSlides[index],
    ...slide,
  }));
  const localizedGalleryImages = servicesContent.gallery.map((image, index) => ({
    ...galleryImages[index],
    ...image,
  }));
  const localizedServices = servicesContent.cards.map((service, index) => ({
    ...services[index],
    ...service,
  }));
  const localizedLoanChecks = loanPolicyContent.cards.map((check, index) => ({
    ...loanChecks[index],
    ...check,
  }));
  const slideCount = localizedHeroSlides.length;
  const activeHeroSlide = localizedHeroSlides[activeSlide] || localizedHeroSlides[0];
  const contactDraftHref = contactDraft
    ? `mailto:${contactDraft.to}?subject=${encodeURIComponent(contactDraft.subject)}&body=${encodeURIComponent(`${t('Name')}: ${contactDraft.name}\n${t('Email')}: ${contactDraft.email}\n\n${contactDraft.message}`)}`
    : '';
  const applicationShareCount = Number(applicationForm.requested_share_count || 0);
  const requestedShareAmount = applicationShareCount * Number(applicationShareUnitPrice || 0);
  const applicationMonthlySalary = Number(applicationForm.monthly_salary);
  const applicationSavingPercentage = Number(applicationForm.monthly_saving_percentage);
  const applicationRegularSaving = applicationForm.monthly_saving_mode === 'percentage'
    ? Number((applicationMonthlySalary * applicationSavingPercentage / 100).toFixed(2))
    : Number(applicationForm.monthly_regular_saving);
  const requiredApplicationFields = [
    applicationForm.full_name,
    applicationForm.employee_id,
    applicationForm.gender,
    applicationForm.interest_preference,
    applicationForm.job_title,
    applicationForm.department,
    applicationForm.zone,
    applicationForm.woreda,
    applicationForm.kebele,
    applicationForm.house_no,
    applicationForm.phone,
    applicationForm.username,
    applicationForm.password,
    applicationForm.beneficiary_name,
    applicationForm.beneficiary_relation,
    applicationForm.requested_share_count,
    applicationForm.monthly_salary,
    ...(applicationForm.monthly_saving_mode === 'percentage'
      ? [applicationForm.monthly_saving_percentage]
      : [applicationForm.monthly_regular_saving]),
  ];
  const normalizedApplicantPhone = normalizeEthiopianMobilePhone(applicationForm.phone);
  const validShareRequest =
    Number.isSafeInteger(applicationShareCount) &&
    applicationShareCount > 0 &&
    applicationShareCount <= 1000000 &&
    Number.isFinite(requestedShareAmount) &&
    requestedShareAmount > 0;
  const validMonthlySaving =
    Number.isFinite(applicationRegularSaving) &&
    applicationRegularSaving > 0 &&
    applicationRegularSaving <= 1000000000 &&
    applicationMinimumSalary !== null &&
    Number.isFinite(applicationMonthlySalary) &&
    applicationMonthlySalary >= applicationMinimumSalary &&
    applicationMonthlySalary <= 1000000000 &&
    (applicationForm.monthly_saving_mode === 'percentage'
      ? Number.isFinite(applicationSavingPercentage) &&
        applicationSavingPercentage > 0 &&
        applicationSavingPercentage <= 100
      : applicationForm.monthly_saving_mode === 'amount');
  const canContinueApplication =
    requiredApplicationFields.every((value) => value.trim()) &&
    applicationRegistrationFee !== null &&
    validShareRequest &&
    validMonthlySaving &&
    applicationForm.employee_id.trim().length <= 64 &&
    !hasControlCharacters(applicationForm.employee_id) &&
    Boolean(normalizedApplicantPhone);
  const canContinueIdPhotos =
    Boolean(applicationPhotos.front) &&
    Boolean(applicationPhotos.back) &&
    !applicationPhotoLoading.front &&
    !applicationPhotoLoading.back;
  const canSubmitApplication =
    canContinueApplication &&
    canContinueIdPhotos &&
    Boolean(applicationPhotos.selfie) &&
    applicationRegistrationFee !== null &&
    !selfieCameraActive &&
    !applicationSubmitting;

  useEffect(() => {
    let active = true;
    const loadSiteContent = async () => {
      try {
        const response = await api.get('/site-content');
        if (!active) return;
        setSiteContent(mergeBilingualSiteContent(response.data?.content));
        setSiteContentLoadError(false);
      } catch (error) {
        if (!active) return;
        console.error('Unable to load customized landing page content:', error);
        setSiteContentLoadError(true);
      }
    };

    const refreshSiteContent = () => {
      void loadSiteContent();
    };
    refreshSiteContent();
    window.addEventListener('mau-site-content-updated', refreshSiteContent);
    return () => {
      active = false;
      window.removeEventListener('mau-site-content-updated', refreshSiteContent);
    };
  }, []);

  const handleSectionNavigation = (event, href) => {
    event.preventDefault();
    setMenuOpen(false);
    navigate({ pathname: '/', hash: href }, { preventScrollReset: true });

    if (location.pathname === '/' && location.hash === href) {
      document.getElementById(href.slice(1))?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  useEffect(() => {
    const sectionId = location.hash.slice(1);
    if (!sectionId) return undefined;

    const frameId = window.requestAnimationFrame(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [location.hash, location.pathname]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveSlide((current) => (current + 1) % slideCount);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [carouselTimerReset, slideCount]);

  useEffect(() => {
    if (!applicationModalOpen || applicationStep !== 3 || applicationPhotos.selfie) return undefined;

    let cancelled = false;
    let stream;
    const videoElement = selfieVideoRef.current;
    setSelfieCameraError('');
    setSelfieCameraUnavailable(false);
    setSelfieCameraActive(false);

    const startSelfieCamera = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setSelfieCameraUnavailable(true);
          return;
        }

        const cameraStream = await navigator.mediaDevices.getUserMedia({ video: true });
        if (cancelled) {
          cameraStream.getTracks().forEach((track) => track.stop());
          return;
        }

        stream = cameraStream;
        selfieCameraStreamRef.current = cameraStream;
        if (videoElement) videoElement.srcObject = cameraStream;
      } catch (error) {
        if (cancelled) return;
        setSelfieCameraActive(false);
        if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') {
          setSelfieCameraUnavailable(true);
          return;
        }
        console.error('Unable to access the applicant camera:', error);
        setSelfieCameraError(
          error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError'
            ? 'Camera permission was denied. Allow camera access in your browser settings, then try again.'
            : 'Could not start the camera. Check that a camera is connected and not being used by another app.'
        );
      }
    };

    void startSelfieCamera();

    return () => {
      cancelled = true;
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        if (selfieCameraStreamRef.current === stream) selfieCameraStreamRef.current = null;
        if (videoElement?.srcObject === stream) videoElement.srcObject = null;
      }
    };
  }, [applicationModalOpen, applicationStep, applicationPhotos.selfie, selfieCameraAttempt]);

  const moveSlide = (offset) => {
    setActiveSlide((current) => (current + offset + slideCount) % slideCount);
    setCarouselTimerReset((current) => current + 1);
  };

  const selectSlide = (index) => {
    setActiveSlide(index);
    setCarouselTimerReset((current) => current + 1);
  };

  const openApplicationModal = () => {
    const requestId = registrationFeeRequestRef.current + 1;
    registrationFeeRequestRef.current = requestId;
    setApplicationForm(initialApplicationForm);
    setApplicationPhotos({ front: '', back: '', selfie: '' });
    setApplicationPhotoLoading({ front: false, back: false, selfie: false });
    setApplicationRegistrationFee(null);
    setApplicationShareUnitPrice(null);
    setApplicationMinimumSalary(null);
    setApplicationStep(1);
    setApplicationResult(null);
    setApplicationError('');
    setApplicationModalOpen(true);
    setStatusModalOpen(false);
    api.get('/members/registration-fee')
      .then(({ data }) => {
        if (registrationFeeRequestRef.current !== requestId) return;
        const registrationFee = Number(data?.registration_fee);
        const shareUnitPrice = Number(data?.share_unit_price);
        const minimumMonthlySalary = Number(data?.min_monthly_salary);
        if (
          !Number.isFinite(registrationFee) ||
          registrationFee < 0 ||
          !Number.isFinite(shareUnitPrice) ||
          shareUnitPrice <= 0 ||
          !Number.isFinite(minimumMonthlySalary) ||
          minimumMonthlySalary < 0
        ) {
          throw new Error('The current registration fee, share price, or minimum salary setting is invalid.');
        }
        setApplicationRegistrationFee(registrationFee);
        setApplicationShareUnitPrice(shareUnitPrice);
        setApplicationMinimumSalary(minimumMonthlySalary);
      })
      .catch((error) => {
        if (registrationFeeRequestRef.current !== requestId) return;
        setApplicationError(
          error.response?.data?.error ||
            error.message ||
            'Unable to load the current membership fee and share price. Please try again.'
        );
      });
  };

  const openStatusModal = () => {
    registrationFeeRequestRef.current += 1;
    setStatusQuery('');
    setStatusResult(null);
    setStatusError('');
    setStatusModalOpen(true);
    setApplicationModalOpen(false);
  };

  const closeApplicationModal = () => {
    registrationFeeRequestRef.current += 1;
    setApplicationModalOpen(false);
  };

  const handleApplicationPhotoChange = (event, side) => {
    const file = event.target.files?.[0];
    const photoLabel = side === 'selfie' ? 'selfie image' : 'ID card image';
    setApplicationPhotos((photos) => ({ ...photos, [side]: '' }));
    setApplicationError('');
    if (!file) {
      setApplicationPhotoLoading((loading) => ({ ...loading, [side]: false }));
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setApplicationPhotoLoading((loading) => ({ ...loading, [side]: false }));
      setApplicationError('Choose a JPEG, PNG, or WebP image no larger than 5 MB.');
      event.target.value = '';
      return;
    }
    setApplicationPhotoLoading((loading) => ({ ...loading, [side]: true }));
    const reader = new FileReader();
    reader.onload = () => {
      setApplicationPhotoLoading((loading) => ({ ...loading, [side]: false }));
      if (typeof reader.result !== 'string') {
        setApplicationError(`The selected ${photoLabel} could not be read.`);
        event.target.value = '';
        return;
      }
      setApplicationPhotos((photos) => ({ ...photos, [side]: reader.result }));
      setApplicationError('');
    };
    reader.onerror = () => {
      setApplicationPhotoLoading((loading) => ({ ...loading, [side]: false }));
      setApplicationError(`The selected ${photoLabel} could not be read.`);
      event.target.value = '';
    };
    reader.readAsDataURL(file);
  };

  const handleCaptureSelfie = () => {
    const video = selfieVideoRef.current;
    const canvas = selfieCanvasRef.current;
    if (!video || !canvas || !video.videoWidth || !video.videoHeight) {
      setSelfieCameraError('Wait for the camera preview to appear, then capture your photo.');
      return;
    }

    const maxDimension = 1280;
    const scale = Math.min(1, maxDimension / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) {
      setSelfieCameraError('The selfie could not be captured. Please try again.');
      return;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const selfiePhoto = canvas.toDataURL('image/jpeg', 0.88);
    const stream = selfieCameraStreamRef.current;
    if (stream) stream.getTracks().forEach((track) => track.stop());
    selfieCameraStreamRef.current = null;
    video.srcObject = null;
    setSelfieCameraActive(false);
    setSelfieCameraError('');
    setApplicationPhotos((photos) => ({ ...photos, selfie: selfiePhoto }));
  };

  const handleRetakeSelfie = () => {
    setApplicationPhotos((photos) => ({ ...photos, selfie: '' }));
    setSelfieCameraError('');
  };

  const handleApplicationNext = async () => {
    setApplicationError('');
    if (applicationStep === 1) {
      const requiredFieldLabels = [
        ['full_name', 'Full Name'],
        ['employee_id', 'Employee ID'],
        ['gender', 'Gender'],
        ['phone', 'Phone Number'],
        ['interest_preference', 'Interest Preference'],
        ['job_title', 'Job Title / Position'],
        ['department', 'Department'],
        ['zone', 'Zone'],
        ['woreda', 'Woreda'],
        ['kebele', 'Kebele'],
        ['house_no', 'House No.'],
        ['username', 'Username'],
        ['password', 'Password'],
        ['beneficiary_name', 'Beneficiary Name'],
        ['beneficiary_relation', 'Beneficiary Relation'],
        ['requested_share_count', 'Number of Shares'],
        ['monthly_salary', 'Monthly Salary'],
        ...(applicationForm.monthly_saving_mode === 'percentage'
          ? [['monthly_saving_percentage', 'Monthly Saving Percentage']]
          : [['monthly_regular_saving', 'Monthly Regular Saving Amount']]),
      ];
      const missingField = requiredFieldLabels.find(([field]) => !String(applicationForm[field] ?? '').trim());
      if (missingField) {
        setApplicationError(`${missingField[1]} is required.`);
        return;
      }
      if (!normalizeEthiopianMobilePhone(applicationForm.phone)) {
        setApplicationError(
          'Phone Number must be a 10-digit Ethiopian mobile number starting with 09 or 07, or use +251 format.'
        );
        return;
      }
      if (applicationRegistrationFee === null) {
        setApplicationError('The current registration fee has not loaded. Close and reopen the application before continuing.');
        return;
      }
      const employeeIdLength = Array.from(applicationForm.employee_id.trim()).length;
      if (employeeIdLength > 64) {
        setApplicationError('Employee ID must be 64 characters or fewer.');
        return;
      }
      if (hasControlCharacters(applicationForm.employee_id)) {
        setApplicationError('Employee ID cannot contain control characters.');
        return;
      }
      const invalidTextField = applicationTextFieldLabels.find(([field]) => {
        const value = applicationForm[field];
        return Array.from(value).length > 200 || hasControlCharacters(value);
      });
      if (invalidTextField) {
        const [field, label] = invalidTextField;
        const value = applicationForm[field];
        setApplicationError(
          Array.from(value).length > 200
            ? `${label} must be 200 characters or fewer.`
            : `${label} cannot contain control characters.`
        );
        return;
      }
      if (!applicationFormRef.current?.reportValidity()) return;
      if (applicationMinimumSalary === null) {
        setApplicationError('The minimum monthly salary setting has not loaded. Close and reopen the application before continuing.');
        return;
      }
      if (!Number.isFinite(applicationMonthlySalary) || applicationMonthlySalary < applicationMinimumSalary) {
        setApplicationError(
          `Monthly salary must be at least ${applicationMinimumSalary} ETB.`
        );
        return;
      }
      if (!validShareRequest || !validMonthlySaving) {
        setApplicationError('Enter a valid share request and monthly saving commitment.');
        return;
      }
      const verificationAttempt = ++staffVerificationAttemptRef.current;
      setApplicationVerifyingStaff(true);
      try {
        const eligibilityResponse = await api.post('/members/eligibility', {
          employee_id: applicationForm.employee_id,
          full_name: applicationForm.full_name,
          gender: applicationForm.gender,
          phone_number: applicationForm.phone,
          username: applicationForm.username,
          monthly_salary: applicationMonthlySalary,
          job_title: applicationForm.job_title,
          department: applicationForm.department,
        });
        if (verificationAttempt !== staffVerificationAttemptRef.current) return;
        if (!eligibilityResponse.data?.eligible) {
          setApplicationError(
            eligibilityResponse.data?.error ||
              'Your details are not in the active university staff database. You cannot send this request.'
          );
          return;
        }
      } catch (error) {
        setApplicationError(
          error.response?.data?.error ||
            'Could not verify your details against the active university staff database.'
        );
        return;
      } finally {
        if (verificationAttempt === staffVerificationAttemptRef.current) {
          setApplicationVerifyingStaff(false);
        }
      }
      setApplicationStep(2);
      return;
    }
    if (!canContinueIdPhotos) {
      setApplicationError('Upload both the front and back of your MAU staff ID card before continuing.');
      return;
    }
    setApplicationStep(3);
  };

  const handleIdentityFieldChange = (field, value) => {
    staffVerificationAttemptRef.current += 1;
    setApplicationVerifyingStaff(false);
    setApplicationForm((form) => ({ ...form, [field]: value }));
    setApplicationError('');
  };

  const handleApplicationSubmit = async (event) => {
    event.preventDefault();
    if (applicationStep < 3) {
      handleApplicationNext();
      return;
    }
    if (!canContinueIdPhotos || !applicationPhotos.selfie || applicationPhotoLoading.selfie) {
      setApplicationError('Upload both sides of your MAU staff ID card and a live selfie before submitting.');
      return;
    }
    if (applicationRegistrationFee === null) {
      setApplicationError('The current registration fee has not loaded. Close and reopen the application before submitting.');
      return;
    }
    if (!canContinueApplication) {
      setApplicationError('Return to step 1 and complete all required fields with valid details.');
      setApplicationStep(1);
      return;
    }
    setApplicationSubmitting(true);
    setApplicationError('');
    setApplicationResult(null);
    try {
      const eligibilityResponse = await api.post('/members/eligibility', {
        employee_id: applicationForm.employee_id,
        full_name: applicationForm.full_name,
        gender: applicationForm.gender,
        phone_number: applicationForm.phone,
        username: applicationForm.username,
        monthly_salary: applicationMonthlySalary,
        job_title: applicationForm.job_title,
        department: applicationForm.department,
      });
      if (!eligibilityResponse.data?.eligible) {
        setApplicationError(
          eligibilityResponse.data?.error ||
            'Your details are not in the active university staff database. You cannot send this request.'
        );
        return;
      }
      const latestVerifiedSalary = Number(eligibilityResponse.data.monthly_salary);
      if (!Number.isFinite(latestVerifiedSalary) || applicationMonthlySalary !== latestVerifiedSalary) {
        setApplicationError(
          'Monthly Salary no longer matches the official staff record. Review the staff details before sending the request again.'
        );
        return;
      }
      const applicationPayload = {
        full_name: applicationForm.full_name,
        employee_id: applicationForm.employee_id,
        gender: applicationForm.gender,
        interest_preference: applicationForm.interest_preference,
        job_title: applicationForm.job_title,
        department: applicationForm.department,
        zone: applicationForm.zone,
        woreda: applicationForm.woreda,
        kebele: applicationForm.kebele,
        house_no: applicationForm.house_no,
        phone: applicationForm.phone,
        username: applicationForm.username,
        password: applicationForm.password,
        monthly_salary: applicationMonthlySalary,
        requested_share_count: applicationShareCount,
        requested_share_amount: Number(requestedShareAmount.toFixed(2)),
        beneficiary_name: applicationForm.beneficiary_name,
        beneficiary_relation: applicationForm.beneficiary_relation,
        id_card_photo: applicationPhotos.front,
        back_id_photo: applicationPhotos.back,
        selfie_photo: applicationPhotos.selfie,
        registration_fee: applicationRegistrationFee,
      };
      if (applicationForm.monthly_saving_mode === 'percentage') {
        applicationPayload.monthly_saving_mode = 'percentage';
        applicationPayload.monthly_saving_percentage = applicationSavingPercentage;
      } else {
        applicationPayload.monthly_saving_mode = 'amount';
        applicationPayload.monthly_regular_saving = Number(applicationForm.monthly_regular_saving);
      }
      const response = await api.post('/members/apply', applicationPayload);
      setApplicationResult(response.data);
    } catch (err) {
      const responseData = err.response?.data;
      const backendMessage = typeof responseData === 'string'
        ? responseData
        : responseData?.error || responseData?.message;
      setApplicationError(
        (typeof backendMessage === 'string' && backendMessage) ||
          err.message ||
          'Unable to submit your application. Please try again.'
      );
    } finally {
      setApplicationSubmitting(false);
    }
  };

  const handleStatusCheck = async (event) => {
    event.preventDefault();
    const query = statusQuery.trim();
    if (!query) {
      setStatusError('Enter your employee ID, phone number, or member code.');
      return;
    }
    setStatusLoading(true);
    setStatusError('');
    setStatusResult(null);
    try {
      const response = await api.get('/members/application-status', { params: { q: query } });
      setStatusResult(response.data);
    } catch (error) {
      setStatusError(error.response?.data?.error || 'Unable to check application status. Please try again.');
    } finally {
      setStatusLoading(false);
    }
  };

  const handleContactSubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const name = String(formData.get('name') || '').trim();
    const email = String(formData.get('email') || '').trim();
    const subject = String(formData.get('subject') || '').trim();
    const message = String(formData.get('message') || '').trim();
    const errors = {};

    if (!name) errors.name = t('Please enter your name.');
    else if (name.length > 120) errors.name = t('Your name must be 120 characters or fewer.');

    if (!email) errors.email = t('Please enter your email address.');
    else if (
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) errors.email = t('Enter a valid email address.');

    if (!subject) errors.subject = t('Please enter a subject.');
    else if (subject.length > 200) errors.subject = t('Your subject must be 200 characters or fewer.');

    if (!message) errors.message = t('Please enter a message.');
    else if (message.length > 5000) errors.message = t('Your message must be 5000 characters or fewer.');

    setContactErrors(errors);
    if (Object.keys(errors).length > 0) {
      setContactFeedback({ type: 'error', message: t('Please correct the highlighted fields and try again.') });
      form.elements.namedItem(Object.keys(errors)[0])?.focus();
      return;
    }

    setContactSubmitting(true);
    setContactFeedback({ type: '', message: '' });
    setContactDraft(null);
    try {
      await api.post('/contact', { name, email, subject, message });
      setContactDraft({ name, email, subject, message, to: supportEmail });
      setContactFeedback({
        type: 'success',
        message: t('Your message has been received. You can also open an email draft below.'),
      });
      setContactErrors({});
      form.reset();
    } catch (error) {
      console.error('Unable to save contact inquiry:', error);
      setContactFeedback({
        type: 'error',
        message: t('Unable to save your message. Please try again.'),
      });
    } finally {
      setContactSubmitting(false);
    }
  };

  const handleContactFieldChange = (event) => {
    const { name } = event.target;
    setContactDraft(null);
    setContactErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
    setContactFeedback({ type: '', message: '' });
  };

  return (
    <div className="min-h-screen bg-white font-sans text-slate-800">
      <header className="sticky top-0 z-50 w-full border-b border-slate-200 bg-white shadow-sm">
        <div className="bg-sky-600 px-4 py-1.5 text-white sm:px-8 lg:px-10">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 text-[11px] sm:text-xs">
            <div className="flex min-w-0 items-center gap-3 sm:gap-5">
              <a href={`tel:${supportPhone}`} className="inline-flex shrink-0 items-center gap-1.5 transition hover:text-sky-100">
                <Phone size={13} aria-hidden="true" />
                {supportPhone}
              </a>
              <a href={`mailto:${supportEmail}`} className="hidden min-w-0 items-center gap-1.5 transition hover:text-sky-100 sm:inline-flex">
                <Mail size={13} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{supportEmail}</span>
              </a>
            </div>
            <p className="inline-flex shrink-0 items-center gap-1.5">
              <CalendarDays size={13} aria-hidden="true" />
              <span className="hidden sm:inline">Mekdela Amba University · </span>
              {currentDateLabel}
            </p>
          </div>
        </div>

        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-8 lg:px-10">
          <Link to="#home" onClick={(event) => handleSectionNavigation(event, '#home')} className="flex min-w-0 items-center gap-3" aria-label={t('MAU SACCO home')}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-100">
              <Building2 size={21} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-base font-bold tracking-wide text-sky-600 sm:text-lg">MAU SACCO</span>
              <span className="block text-[11px] font-medium text-slate-500 sm:text-xs">{t('Growing Together')}</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-3 lg:flex xl:gap-5" aria-label="Main navigation">
            {visibleNavigation.map((item) => (
              <Link key={item.label} to={item.href} onClick={(event) => handleSectionNavigation(event, item.href)} className="cursor-pointer text-xs font-semibold text-slate-600 transition-colors hover:text-sky-700 xl:text-sm">
                {t(item.label)}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 xl:gap-2">
            <LanguageToggle />
            <div className="hidden items-center gap-1.5 sm:flex xl:gap-2">
              <Link to="/login" className="rounded-lg border border-sky-200 px-2.5 py-2 text-xs font-semibold text-sky-700 transition-all hover:border-sky-300 hover:bg-sky-50 hover:shadow-sm xl:px-3 xl:text-sm">
                {t('Staff Portal Login')}
              </Link>
              <button type="button" onClick={openStatusModal} className="hidden rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-sky-700 lg:inline-flex xl:px-3 xl:text-sm">
                {t('Track Status')}
              </button>
              <button type="button" onClick={openApplicationModal} className="rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white shadow-sm transition-all hover:-translate-y-0.5 hover:bg-sky-700 hover:shadow-lg xl:px-3.5 xl:text-sm">
                {t('Join SACCO')} <ArrowUpRight className="ml-1 inline" size={16} />
              </button>
            </div>
          </div>

          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-700 transition-colors hover:bg-sky-50 hover:text-sky-700 lg:hidden"
            aria-label={menuOpen ? t('Close navigation menu') : t('Open navigation menu')}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
        </div>

        {menuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 pb-4 shadow-lg lg:hidden">
            <nav className="mx-auto max-w-7xl sm:px-4" aria-label="Mobile navigation">
              {visibleNavigation.map((item) => (
                <Link
                  key={item.label}
                  to={item.href}
                  onClick={(event) => handleSectionNavigation(event, item.href)}
                  className="block rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-sky-50 hover:text-sky-700"
                >
                  {t(item.label)}
                </Link>
              ))}
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 sm:hidden">
                <Link to="/login" className="col-span-2 rounded-lg border border-sky-200 px-3 py-2.5 text-center text-sm font-semibold text-sky-700 hover:bg-sky-50">{t('Staff Portal Login')}</Link>
                <button type="button" onClick={() => { setMenuOpen(false); openStatusModal(); }} className="rounded-lg border border-slate-200 px-2 py-2.5 text-center text-xs font-semibold text-slate-700 hover:bg-slate-50">{t('Track Status')}</button>
                <button type="button" onClick={() => { setMenuOpen(false); openApplicationModal(); }} className="rounded-lg bg-sky-600 px-2 py-2.5 text-center text-xs font-bold text-white hover:bg-sky-700">{t('Join SACCO')}</button>
              </div>
              <div className="mt-3 hidden gap-2 border-t border-slate-100 pt-3 sm:flex lg:hidden">
                <button type="button" onClick={() => { setMenuOpen(false); openStatusModal(); }} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">{t('Track Status')}</button>
              </div>
            </nav>
          </div>
        )}
      </header>

      <main>
        <section id="home" hidden={!isModuleOpen('home')} className="relative isolate min-h-[calc(100svh-5.75rem)] overflow-hidden bg-blue-950">
          <div className="absolute inset-0">
            {localizedHeroSlides.map((slide, index) => (
              <div
                key={slide.badge}
                className={`absolute inset-0 transition-opacity duration-700 ease-in-out ${
                  index === activeSlide ? 'opacity-100' : 'pointer-events-none opacity-0'
                }`}
                aria-hidden="true"
              >
                <SafeImage
                  sources={slide.sources}
                  alt=""
                  loading={index === activeSlide ? 'eager' : 'lazy'}
                  className={`h-full w-full object-cover brightness-105 contrast-105 saturate-110 ${
                    index === activeSlide ? 'animate-ken-burns' : ''
                  }`}
                />
              </div>
            ))}
          </div>

          <div className="absolute inset-x-0 bottom-12 z-10 bg-sky-600/80 px-5 py-5 text-center backdrop-blur-sm sm:px-8 sm:py-6">
            <p className="text-xs font-bold tracking-[0.18em] text-sky-100 sm:text-sm">{activeHeroSlide.badge}</p>
            <h1 className="mx-auto mt-2 max-w-5xl text-2xl font-semibold tracking-wide text-white sm:text-3xl md:text-5xl">
              {activeHeroSlide.headlineLead}<span className="text-amber-200">{activeHeroSlide.headlineAccent}</span>{activeHeroSlide.headlineTail}
            </h1>
            <p className="mx-auto mt-2 max-w-3xl text-sm text-white/90 sm:text-base">{activeHeroSlide.subtitle}</p>
            <p className="mt-2 text-xs text-white/75 sm:text-sm">
              {homeContent.universityName} · {homeContent.cooperativeName}
            </p>
          </div>

          <button
            type="button"
            aria-label={t('Previous hero slide')}
            onClick={() => moveSlide(-1)}
            className="absolute left-1 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-blue-950/35 text-white shadow-lg backdrop-blur-md transition hover:bg-white/20 sm:left-5 sm:h-12 sm:w-12"
          >
            <ChevronLeft size={22} />
          </button>
          <button
            type="button"
            aria-label={t('Next hero slide')}
            onClick={() => moveSlide(1)}
            className="absolute right-1 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-blue-950/35 text-white shadow-lg backdrop-blur-md transition hover:bg-white/20 sm:right-5 sm:h-12 sm:w-12"
          >
            <ChevronRight size={22} />
          </button>

          <div className="absolute inset-x-0 bottom-5 z-20 flex justify-center gap-2" aria-label={t('Choose hero slide')}>
            {localizedHeroSlides.map((slide, index) => (
              <button
                key={slide.badge}
                type="button"
                aria-label={t('Show slide {{number}}: {{badge}}', { number: index + 1, badge: slide.badge })}
                aria-current={index === activeSlide ? 'true' : undefined}
                onClick={() => selectSlide(index)}
                className={`h-2.5 rounded-full border border-white/30 shadow transition-all duration-300 ${
                  index === activeSlide ? 'w-8 bg-sky-300' : 'w-2.5 bg-white/60 hover:bg-white'
                }`}
              />
            ))}
          </div>
        </section>

        {siteContentLoadError && (
          <p role="alert" className="mx-auto max-w-7xl px-5 pt-4 text-sm text-amber-800 sm:px-8 lg:px-10">
            {t('Customized landing content could not be loaded. Showing default content.')}
          </p>
        )}

        <section hidden={!isModuleOpen('home')} className="relative z-10 mx-auto -mt-1 max-w-7xl px-5 sm:px-8 lg:px-10">
          <div className="grid gap-4 rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_20px_60px_-35px_rgba(15,23,42,0.28)] sm:grid-cols-3 sm:p-8">
            {homeContent.metrics.map((metric, index) => {
              const MetricIcon = [Wallet, HandCoins, ShieldCheck][index] || Wallet;
              return (
                <div
                  key={metric.label}
                  className={`animate-fadeInUp flex items-center gap-4 ${index === 1 ? 'sm:justify-center sm:border-r' : index === 2 ? 'sm:justify-end' : 'sm:border-r'} sm:border-slate-100`}
                  style={{ animationDelay: `${index * 100}ms` }}
                >
                  <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${index === 2 ? 'bg-amber-50 text-amber-700' : index === 1 ? 'bg-sky-50 text-sky-800' : 'bg-blue-50 text-blue-800'}`}>
                    <MetricIcon size={22} />
                  </span>
                  <div><p className="text-2xl font-bold text-blue-950">{metric.value}</p><p className="text-sm text-slate-500">{metric.label}</p></div>
                </div>
              );
            })}
          </div>
        </section>

        <section id="services" hidden={!isModuleOpen('services')} className="scroll-mt-20 bg-slate-50 px-5 py-24 sm:px-8 lg:px-10 lg:py-28">
          <div className="mx-auto max-w-7xl">
            <div className="mx-auto mb-14 max-w-2xl text-center">
              <span className="text-xs font-bold uppercase tracking-[0.2em] text-sky-800">{servicesContent.eyebrow}</span>
              <h2 className="mt-4 text-3xl font-semibold tracking-tight text-blue-950 sm:text-4xl">{servicesContent.heading}</h2>
              <p className="mt-4 text-base leading-7 text-slate-600">{servicesContent.description}</p>
            </div>
            <div className="mb-8 grid gap-4 sm:grid-cols-3">
              {localizedGalleryImages.map((image, index) => (
                <article
                  key={image.title}
                  className="group relative isolate h-44 overflow-hidden rounded-2xl bg-blue-950 shadow-lg sm:h-52"
                >
                  <SafeImage
                    sources={image.sources}
                    alt={image.alt}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/50 via-transparent to-transparent" />
                  <h3
                    className="animate-fadeInUp absolute inset-x-4 bottom-4 text-sm font-bold text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] sm:text-base"
                    style={{ animationDelay: `${index * 100}ms` }}
                  >
                    {image.title}
                  </h3>
                </article>
              ))}
            </div>
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {localizedServices.map((service) => {
                const Icon = service.icon;
                return (
                  <article
                    key={service.number}
                    className="group animate-fadeInUp rounded-3xl border border-slate-200/80 bg-white p-7 transition-all duration-300 hover:-translate-y-2 hover:border-sky-300 hover:shadow-2xl hover:shadow-sky-900/10 hover:ring-1 hover:ring-sky-300/60"
                    style={{ animationDelay: `${Number(service.number) * 90}ms` }}
                  >
                    <div className="flex items-start justify-between">
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-800 transition group-hover:bg-sky-100 group-hover:text-sky-800"><Icon size={22} strokeWidth={1.8} /></span>
                      <span className="text-xs font-bold tracking-widest text-slate-300">{service.number}</span>
                    </div>
                    <h3 className="mt-6 text-lg font-bold text-blue-950">{service.title}</h3>
                    <p className="mt-3 min-h-[72px] text-sm leading-6 text-slate-600">{service.description}</p>
                    <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
                      <span className="text-xs font-semibold text-sky-800">{service.detail}</span>
                      <ArrowUpRight size={16} className="text-slate-400 transition group-hover:text-sky-700" />
                    </div>
                  </article>
                );
              })}
            </div>
            <p className="mx-auto mt-6 max-w-3xl text-center text-xs leading-5 text-slate-500">{servicesContent.note}</p>
          </div>
        </section>

        <section id="about" hidden={!isModuleOpen('about')} className="scroll-mt-20 px-5 py-24 sm:px-8 lg:px-10 lg:py-28">
          <div className="mx-auto grid max-w-7xl items-center gap-14 lg:grid-cols-2">
            <div className="relative">
              <div className="absolute -left-4 -top-4 h-24 w-24 rounded-tl-[2rem] border-l-2 border-t-2 border-sky-300" />
              <SafeImage
                sources={[
                  '/images/hero-5.jpg',
                  'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=1200&q=85',
                ]}
                alt={t('A community sharing ideas together outdoors')}
                className="relative h-[360px] w-full rounded-[2rem] object-cover shadow-xl sm:h-[440px]"
              />
              <div className="animate-floatDelayed absolute -bottom-6 right-4 max-w-[250px] rounded-2xl bg-blue-950 p-5 text-white shadow-xl sm:-right-5">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-300">{aboutContent.since}</p>
                <p className="mt-2 text-sm leading-6 text-blue-50/90">{aboutContent.rooted}</p>
              </div>
            </div>
            <div className="pt-4 lg:pl-5">
              <span className="text-xs font-bold uppercase tracking-[0.2em] text-sky-800">{aboutContent.eyebrow}</span>
              <h2 className="mt-4 text-3xl font-semibold leading-tight tracking-tight text-blue-950 sm:text-4xl">{aboutContent.heading}</h2>
              <p className="mt-5 text-base leading-7 text-slate-600">
                {aboutContent.introduction}
              </p>
              <div className="mt-8 grid gap-5 sm:grid-cols-2">
                <div className="animate-fadeInUp rounded-2xl border border-sky-100 bg-slate-50 p-5 transition-all duration-300 hover:-translate-y-2 hover:shadow-2xl hover:shadow-sky-900/10">
                  <h3 className="font-bold text-blue-950">{aboutContent.missionTitle}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{aboutContent.mission}</p>
                </div>
                <div className="animate-fadeInUp rounded-2xl border border-sky-100 bg-slate-50 p-5 transition-all duration-300 hover:-translate-y-2 hover:shadow-2xl hover:shadow-sky-900/10" style={{ animationDelay: '120ms' }}>
                  <h3 className="font-bold text-blue-950">{aboutContent.visionTitle}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{aboutContent.vision}</p>
                </div>
              </div>
              <div className="mt-7">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">{aboutContent.valuesHeading}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {aboutContent.values.map((value) => <span key={value} className="rounded-full border border-sky-100 bg-sky-50 px-4 py-2 text-sm font-semibold text-sky-900">{value}</span>)}
                </div>
              </div>
              <div className="mt-7">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">{aboutContent.rolesHeading}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {aboutContent.roles.map((role) => <span key={role} className="rounded-full border border-blue-100 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-900">{role}</span>)}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="loan-policy" hidden={!isModuleOpen('loan_policy')} className="scroll-mt-20 bg-blue-950 px-5 py-24 text-white sm:px-8 lg:px-10 lg:py-28">
          <div className="mx-auto max-w-7xl">
            <div className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:items-end">
              <div>
                <span className="text-xs font-bold uppercase tracking-[0.2em] text-sky-300">{loanPolicyContent.eyebrow}</span>
                <h2 className="mt-4 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{loanPolicyContent.heading}</h2>
                <p className="mt-5 max-w-lg text-base leading-7 text-blue-100/75">{loanPolicyContent.description}</p>
                <Link to="/login" className="mt-7 inline-flex items-center gap-2 text-sm font-bold text-sky-300 transition hover:text-sky-200">{loanPolicyContent.portalLink} <ArrowRight size={17} /></Link>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {localizedLoanChecks.map((check, index) => {
                  const Icon = check.icon;
                  return (
                    <article
                      key={check.title}
                      className="animate-fadeInUp rounded-2xl border border-white/10 bg-white/[0.06] p-6 transition-all duration-300 hover:-translate-y-2 hover:border-sky-300/70 hover:bg-white/[0.09] hover:shadow-2xl hover:shadow-sky-400/10"
                      style={{ animationDelay: `${index * 100}ms` }}
                    >
                      <Icon size={23} className="text-sky-300" strokeWidth={1.8} />
                      <h3 className="mt-5 font-bold text-white">{check.title}</h3>
                      <p className="mt-2 text-sm leading-6 text-blue-100/70">{check.description}</p>
                    </article>
                  );
                })}
              </div>
            </div>
            <p className="mt-7 text-xs leading-5 text-blue-100/55">{loanPolicyContent.note}</p>
          </div>
        </section>

        <section id="contact" hidden={!isModuleOpen('contact')} className="scroll-mt-20 bg-slate-50 px-5 py-24 sm:px-8 lg:px-10 lg:py-28">
          <div className="mx-auto max-w-7xl">
            <div className="grid overflow-hidden rounded-[2rem] bg-white shadow-xl shadow-blue-950/5 lg:grid-cols-[0.8fr_1.2fr]">
              <div className="bg-gradient-to-br from-blue-950 to-blue-900 p-8 text-white sm:p-10 lg:p-12">
                <span className="text-xs font-bold uppercase tracking-[0.2em] text-sky-300">{contactContent.eyebrow}</span>
                <h2 className="mt-4 text-3xl font-semibold tracking-tight">{contactContent.heading}</h2>
                <p className="mt-4 text-sm leading-6 text-blue-100/75">{contactContent.description}</p>
                <div className="mt-9 space-y-5">
                  <div className="flex gap-4"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-sky-300"><MapPin size={19} /></span><div><p className="text-xs font-semibold uppercase tracking-wider text-blue-100/60">{contactContent.visitLabel}</p><p className="mt-1 text-sm leading-6 text-white">{contactContent.addressLines.map((line, index) => <span key={line}>{index > 0 && <br />}{line}</span>)}</p></div></div>
                  <div className="flex gap-4"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-sky-300"><Phone size={19} /></span><div><p className="text-xs font-semibold uppercase tracking-wider text-blue-100/60">{contactContent.phoneLabel}</p><a href={`tel:${supportPhone}`} className="mt-1 block text-sm leading-6 text-white transition hover:text-sky-300">{supportPhone}</a></div></div>
                  <div className="flex gap-4"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-sky-300"><Mail size={19} /></span><div><p className="text-xs font-semibold uppercase tracking-wider text-blue-100/60">{contactContent.emailLabel}</p><a href={`mailto:${supportEmail}`} className="mt-1 block break-all text-sm leading-6 text-white transition hover:text-sky-300">{supportEmail}</a></div></div>
                </div>
                <div className="mt-10 flex gap-3 border-t border-white/10 pt-6">
                  <Link to="#contact" onClick={(event) => handleSectionNavigation(event, '#contact')} aria-label={t('Ask the office about social channels')} title={t('Ask the office about social channels')} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"><MessageCircle size={17} /></Link>
                  <Link to="#contact" onClick={(event) => handleSectionNavigation(event, '#contact')} aria-label={t('Share our contact details')} title={t('Share our contact details')} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"><Share2 size={17} /></Link>
                </div>
              </div>

              <div className="p-8 sm:p-10 lg:p-12">
                <h3 className="text-xl font-bold text-blue-950">{contactContent.formHeading}</h3>
                <p className="mt-2 text-sm text-slate-500">{contactContent.formDescription.replaceAll('{{email}}', supportEmail)}</p>
                <form noValidate onSubmit={handleContactSubmit} className="mt-7 space-y-5">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <label htmlFor="contact-name" className="block text-sm font-semibold text-slate-700">{contactContent.nameLabel}
                      <input id="contact-name" name="name" required maxLength={120} autoComplete="name" aria-invalid={Boolean(contactErrors.name)} aria-describedby={contactErrors.name ? 'contact-name-error' : undefined} onChange={handleContactFieldChange} className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-normal text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-sky-600 focus:bg-white focus:ring-4 focus:ring-sky-600/10" placeholder={contactContent.namePlaceholder} />
                      {contactErrors.name && <span id="contact-name-error" className="mt-1 block text-xs font-medium text-red-700">{contactErrors.name}</span>}
                    </label>
                    <label htmlFor="contact-email" className="block text-sm font-semibold text-slate-700">{contactContent.emailFieldLabel}
                      <input id="contact-email" name="email" type="email" required maxLength={254} autoComplete="email" aria-invalid={Boolean(contactErrors.email)} aria-describedby={contactErrors.email ? 'contact-email-error' : undefined} onChange={handleContactFieldChange} className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-normal text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-sky-600 focus:bg-white focus:ring-4 focus:ring-sky-600/10" placeholder={contactContent.emailPlaceholder} />
                      {contactErrors.email && <span id="contact-email-error" className="mt-1 block text-xs font-medium text-red-700">{contactErrors.email}</span>}
                    </label>
                  </div>
                  <label htmlFor="contact-subject" className="block text-sm font-semibold text-slate-700">{contactContent.subjectLabel}
                    <input id="contact-subject" name="subject" required maxLength={200} aria-invalid={Boolean(contactErrors.subject)} aria-describedby={contactErrors.subject ? 'contact-subject-error' : undefined} onChange={handleContactFieldChange} className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-normal text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-sky-600 focus:bg-white focus:ring-4 focus:ring-sky-600/10" placeholder={contactContent.subjectPlaceholder} />
                    {contactErrors.subject && <span id="contact-subject-error" className="mt-1 block text-xs font-medium text-red-700">{contactErrors.subject}</span>}
                  </label>
                  <label htmlFor="contact-message" className="block text-sm font-semibold text-slate-700">{contactContent.messageLabel}
                    <textarea id="contact-message" name="message" required maxLength={5000} rows={4} aria-invalid={Boolean(contactErrors.message)} aria-describedby={contactErrors.message ? 'contact-message-error' : undefined} onChange={handleContactFieldChange} className="mt-2 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-normal text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-sky-600 focus:bg-white focus:ring-4 focus:ring-sky-600/10" placeholder={contactContent.messagePlaceholder} />
                    {contactErrors.message && <span id="contact-message-error" className="mt-1 block text-xs font-medium text-red-700">{contactErrors.message}</span>}
                  </label>
                  {contactFeedback.message && (
                    <p role={contactFeedback.type === 'error' ? 'alert' : 'status'} className={`text-sm leading-6 ${contactFeedback.type === 'error' ? 'text-red-700' : 'text-sky-800'}`}>
                      {contactFeedback.message}
                    </p>
                  )}
                  {contactDraft && (
                    <a href={contactDraftHref} className="inline-flex items-center justify-center gap-2 rounded-full border border-blue-950 px-6 py-3 text-sm font-bold text-blue-950 transition hover:bg-blue-50">
                      {t('Open email draft')} <ArrowUpRight size={17} />
                    </a>
                  )}
                  <button type="submit" disabled={contactSubmitting} className="inline-flex items-center justify-center gap-2 rounded-full bg-blue-950 px-6 py-3.5 text-sm font-bold text-white transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-60">
                    {contactSubmitting ? t('Sending...') : contactContent.submitLabel} <ArrowUpRight size={17} />
                  </button>
                </form>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-[#07152f] px-5 py-10 text-white sm:px-8 lg:px-10">
        <div className="mx-auto max-w-7xl">
          <div className="flex flex-col gap-8 border-b border-white/10 pb-8 md:flex-row md:items-center md:justify-between">
            <Link to="#home" onClick={(event) => handleSectionNavigation(event, '#home')} className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-sky-300"><Landmark size={21} /></span>
              <span><span className="block text-sm font-extrabold tracking-[0.12em]">MAU SACCO</span><span className="mt-1 block text-[10px] tracking-[0.12em] text-blue-100/60">{t('Growing Together').toUpperCase()}</span></span>
            </Link>
            <nav className="flex flex-wrap gap-x-6 gap-y-3 text-sm text-blue-100/70" aria-label="Footer navigation">
              {visibleNavigation.map((item) => <Link key={item.label} to={item.href} onClick={(event) => handleSectionNavigation(event, item.href)} className="transition hover:text-sky-300">{t(item.label)}</Link>)}
            </nav>
            <Link to="/login" className="inline-flex items-center gap-2 text-sm font-semibold text-sky-300 transition hover:text-sky-200">{t('Staff Portal Login')} <ArrowUpRight size={15} /></Link>
          </div>
          <div className="flex flex-col gap-5 pt-6 text-xs text-blue-100/50">
            <div className="flex flex-wrap gap-3">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 px-3 py-2 text-blue-100/70"><ShieldCheck size={14} className="text-sky-300" /> {t('JWT authentication')}</span>
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 px-3 py-2 text-blue-100/70"><BadgeCheck size={14} className="text-sky-300" /> {t('Role-based access')}</span>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p>© {currentYear} {t('Mekdela Amba University')} SACCO. {t('All rights reserved.')}</p>
              <p className="inline-flex items-center gap-2"><Phone size={13} /> {t('Member support:')} <a href={`tel:${supportPhone}`} className="transition hover:text-sky-300">{supportPhone}</a></p>
            </div>
          </div>
        </div>
      </footer>

      {applicationModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/70 p-3 backdrop-blur-sm sm:p-6">
          <div role="dialog" aria-modal="true" aria-labelledby="membership-application-title" className="my-auto flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="shrink-0 px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8">
              <div className="mb-5 flex items-start justify-between border-b border-slate-200 pb-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-sky-800">{t('Mekdela Amba University')}</p>
                  <h2 id="membership-application-title" className="mt-1 text-xl font-bold text-blue-950 sm:text-2xl">{t('MAU Staff Membership Application')}</h2>
                  <p className="mt-1 text-sm text-slate-500">{t('Submit your staff details for Chairperson verification.')}</p>
                </div>
                <button type="button" aria-label="Close membership application" onClick={closeApplicationModal} className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
                  <X size={20} />
                </button>
              </div>
            </div>

            {applicationResult ? (
              <div role="status" aria-live="polite" className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-6 sm:pb-6 lg:px-8 lg:pb-8">
                <div className="rounded-2xl border border-sky-200 bg-sky-50 p-6 text-center">
                  <CheckCircle size={42} className="mx-auto text-sky-700" />
                  <h3 className="mt-3 text-xl font-bold text-sky-950">{t('Application submitted')}</h3>
                  <p className="mt-2 text-sm text-sky-900">{applicationResult.message}</p>
                  <div className="mx-auto mt-5 grid max-w-md gap-3 sm:grid-cols-2">
                    <div className="rounded-xl bg-white p-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Member code')}</p>
                      <p className="mt-1 text-lg font-bold text-blue-950">{applicationResult.member_code}</p>
                    </div>
                    <div className="rounded-xl bg-white p-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Employee ID')}</p>
                      <p className="mt-1 text-lg font-bold text-blue-950">{applicationResult.employee_id}</p>
                    </div>
                  </div>
                  <p className="mt-4 text-sm text-slate-600">{t('Keep these details to track your application. Your account will be enabled after approval.')}</p>
                  <button type="button" onClick={openStatusModal} className="mt-5 inline-flex items-center gap-2 rounded-full bg-blue-950 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-blue-900">
                    {t('Track application')} <Search size={16} />
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-smooth px-4 pb-4 sm:px-6 sm:pb-6 lg:px-8 lg:pb-8">
                <ol className="mb-6 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3" aria-label={t('Membership application steps')}>
                  {[
                    ['1', t('Staff details & phone')],
                    ['2', t('Front & back ID photos')],
                    ['3', t('Live selfie')],
                  ].map(([step, title]) => (
                    <li
                      key={step}
                      aria-current={applicationStep === Number(step) ? 'step' : undefined}
                      className={`flex min-w-0 items-center gap-3 rounded-xl border px-3 py-3 text-sm font-semibold leading-5 transition ${
                        applicationStep === Number(step)
                          ? 'border-blue-950 bg-blue-950 text-white shadow-sm'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                        applicationStep === Number(step) ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {step}
                      </span>
                      <span className="min-w-0 break-words">{title}</span>
                    </li>
                  ))}
                </ol>
                <form id="membership-application-form" ref={applicationFormRef} onSubmit={handleApplicationSubmit} className="space-y-5">
                  {applicationStep === 1 ? (
                    <>
                      <p className="break-words rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-5 text-amber-950">
                        Your full name, employee ID, gender, and phone number must match your active MAU staff record. Make sure your name, ID, and phone match your staff ID card.
                      </p>
                      <section className={applicationSectionClass}>
                        <div className="mb-4">
                          <h3 className="text-base font-bold text-blue-950">{t('Staff Identity & Verification')}</h3>
                          <p className="mt-1 text-sm leading-5 text-slate-500">{t('Enter the details we use to confirm your university staff record.')}</p>
                        </div>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5">
                          <ApplicationField label="Full Name *" amharic="የአመልካች ሙሉ ስም">
                            <input required autoComplete="name" value={applicationForm.full_name} onChange={(event) => handleIdentityFieldChange('full_name', event.target.value)} className={modalInputClass} />
                          </ApplicationField>
                          <ApplicationField label="ID Number / MAU Employee ID *" amharic="የመታወቂያ ቁጥር">
                            <input required maxLength={64} value={applicationForm.employee_id} onChange={(event) => handleIdentityFieldChange('employee_id', event.target.value)} className={modalInputClass} />
                          </ApplicationField>
                          <fieldset className="min-w-0 md:col-span-2">
                            <legend className="text-sm font-semibold leading-5 text-slate-800">{t('Gender *')}</legend>
                            <span className="mt-0.5 block text-xs leading-4 text-slate-500">ጾታ</span>
                            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                              {['Male', 'Female'].map((gender) => (
                                <label
                                  key={gender}
                                  className={`flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border p-3 transition ${
                                    applicationForm.gender === gender
                                      ? 'border-blue-800 bg-blue-50 ring-2 ring-blue-800/10'
                                      : 'border-slate-300 bg-white hover:border-slate-400'
                                  }`}
                                >
                                  <input
                                    required
                                    type="radio"
                                    name="application-gender"
                                    value={gender}
                                    checked={applicationForm.gender === gender}
                                    onChange={(event) => handleIdentityFieldChange('gender', event.target.value)}
                                    className="h-4 w-4 shrink-0 accent-blue-950"
                                  />
                                  <span className="min-w-0 text-sm font-semibold text-slate-800">{t(gender)}</span>
                                </label>
                              ))}
                            </div>
                          </fieldset>
                          <ApplicationField
                            label="Phone Number *"
                            amharic="ስልክ ቁጥር"
                            className="md:col-span-2"
                          >
                            <input required type="tel" autoComplete="tel" placeholder="0912345678" value={applicationForm.phone} onChange={(event) => handleIdentityFieldChange('phone', event.target.value)} className={modalInputClass} />
                            <span className="mt-1.5 block text-xs font-normal leading-5 text-slate-500">
                              Use an Ethiopian mobile number, e.g. 0912345678, 0712345678, or +251912345678.
                            </span>
                          </ApplicationField>
                        </div>
                      </section>

                      <section className={applicationSectionClass}>
                        <div className="mb-4">
                          <h3 className="text-base font-bold text-blue-950">{t('Address & Job Information')}</h3>
                          <p className="mt-1 text-sm leading-5 text-slate-500">{t('Add your current address and university employment details.')}</p>
                        </div>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5">
                          {[
                            ['zone', 'Zone *', 'ዞን'],
                            ['woreda', 'Woreda *', 'ወረዳ'],
                            ['kebele', 'Kebele *', 'ቀበሌ'],
                            ['house_no', 'House No. *', 'የቤት ቁጥር'],
                            ['job_title', 'Job Title / Position *', 'የሥራ ድርሻ / መደብ'],
                            ['department', 'Department *', 'የሥራ ክፍል'],
                          ].map(([field, label, amharic]) => (
                            <ApplicationField key={field} label={label} amharic={amharic}>
                              <input required value={applicationForm[field]} onChange={(event) => handleIdentityFieldChange(field, event.target.value)} className={modalInputClass} />
                            </ApplicationField>
                          ))}
                          <ApplicationField label="Monthly Salary (ETB) *" amharic="ወርሃዊ ደመወዝ">
                            <input required type="number" min={applicationMinimumSalary ?? 0} max="1000000000" step="0.01" value={applicationForm.monthly_salary} onChange={(event) => handleIdentityFieldChange('monthly_salary', event.target.value)} className={modalInputClass} />
                          </ApplicationField>
                        </div>
                      </section>

                      <section className={applicationSectionClass}>
                        <div className="mb-4">
                          <h3 className="text-base font-bold text-blue-950">{t('SACCO Shares & Saving Plan')}</h3>
                          <p className="mt-1 text-sm leading-5 text-slate-500">{t('Choose your share preference and monthly saving commitment.')}</p>
                        </div>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5">
                          <fieldset className="min-w-0 md:col-span-2">
                            <legend className="text-sm font-semibold leading-5 text-slate-800">{t('Interest Preference *')}</legend>
                            <span className="mt-0.5 block text-xs leading-4 text-slate-500">የወለድ ምርጫ</span>
                            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                              {[
                                ['conventional', t('Conventional (With Interest)')],
                                ['interest_free', t('Interest Free')],
                              ].map(([value, label]) => (
                                <label
                                  key={value}
                                  className={`flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                                    applicationForm.interest_preference === value
                                      ? 'border-blue-800 bg-blue-50 ring-2 ring-blue-800/10'
                                      : 'border-slate-300 bg-white hover:border-slate-400'
                                  }`}
                                >
                                  <input
                                    required
                                    type="radio"
                                    name="application-interest-preference"
                                    value={value}
                                    checked={applicationForm.interest_preference === value}
                                    onChange={(event) => handleIdentityFieldChange('interest_preference', event.target.value)}
                                    className="mt-0.5 h-4 w-4 shrink-0 accent-blue-950"
                                  />
                                  <span className="min-w-0 break-words text-sm font-semibold leading-5 text-slate-800">{label}</span>
                                </label>
                              ))}
                            </div>
                          </fieldset>
                          <ApplicationField label="Registration Fee (ETB)" amharic="የመመዝገቢያ ክፍያ">
                            <input readOnly value={applicationRegistrationFee == null ? '' : applicationRegistrationFee.toLocaleString()} className={`${modalInputClass} bg-slate-100`} />
                          </ApplicationField>
                          <ApplicationField label="Number of Shares *" amharic="የዕጣ ብዛት">
                            <input required type="number" min="1" max="1000000" step="1" value={applicationForm.requested_share_count} onChange={(event) => handleIdentityFieldChange('requested_share_count', event.target.value)} className={modalInputClass} />
                          </ApplicationField>
                          <ApplicationField label="Share Amount (ETB)" amharic="የዕጣ ዋጋ">
                            <input readOnly value={Number.isFinite(requestedShareAmount) && requestedShareAmount > 0 ? String(requestedShareAmount) : ''} className={`${modalInputClass} bg-slate-100`} />
                            <span className="mt-1.5 block text-xs font-normal leading-5 text-slate-500">
                              {applicationShareUnitPrice == null
                                ? 'Share unit price is loading.'
                                : `Calculated at ${applicationShareUnitPrice.toLocaleString()} ETB per share.`}
                            </span>
                          </ApplicationField>
                          <ApplicationField label="Monthly Saving Commitment *" amharic="ወርሃዊ የቁጠባ ዕቅድ">
                            <select required value={applicationForm.monthly_saving_mode} onChange={(event) => handleIdentityFieldChange('monthly_saving_mode', event.target.value)} className={`${modalInputClass} pr-8`}>
                              <option value="amount">{t('Fixed monthly amount (ETB)')}</option>
                              <option value="percentage">{t('Percentage of salary (%)')}</option>
                            </select>
                          </ApplicationField>
                          {applicationForm.monthly_saving_mode === 'percentage' ? (
                            <>
                              <ApplicationField label="Percentage of Monthly Salary (%) *" amharic="ከወር ደመወዝ የሚቆረጥ መቶኛ">
                                <input required type="number" min="0.01" max="100" step="0.01" value={applicationForm.monthly_saving_percentage} onChange={(event) => handleIdentityFieldChange('monthly_saving_percentage', event.target.value)} className={modalInputClass} />
                              </ApplicationField>
                              <div role="status" className="flex min-w-0 items-center rounded-xl border border-sky-100 bg-sky-50 px-4 py-3 text-sm leading-5 text-sky-950">
                                Calculated monthly saving: {Number.isFinite(applicationRegularSaving) && applicationRegularSaving > 0 ? `${applicationRegularSaving.toFixed(2)} ETB` : '—'}
                              </div>
                            </>
                          ) : (
                            <ApplicationField label="Monthly Regular Saving Amount (ETB) *" amharic="ወርሃዊ ቁጠባ በብር">
                              <input required type="number" min="0.01" max="1000000000" step="0.01" value={applicationForm.monthly_regular_saving} onChange={(event) => handleIdentityFieldChange('monthly_regular_saving', event.target.value)} className={modalInputClass} />
                            </ApplicationField>
                          )}
                        </div>
                      </section>

                      <section className={applicationSectionClass}>
                        <div className="mb-4">
                          <h3 className="text-base font-bold text-blue-950">{t('Portal Credentials & Beneficiary')}</h3>
                          <p className="mt-1 text-sm leading-5 text-slate-500">{t('Create a new username and password. You will use these to sign in once the Chairperson approves your application.')}</p>
                        </div>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5">
                          <ApplicationField label="Username *" amharic="የተጠቃሚ ስም">
                            <input required autoComplete="username" value={applicationForm.username} onChange={(event) => handleIdentityFieldChange('username', event.target.value)} className={modalInputClass} />
                          </ApplicationField>
                          <ApplicationField label="Password *" amharic="የይለፍ ቃል">
                            <PasswordInput required autoComplete="new-password" value={applicationForm.password} onChange={(event) => handleIdentityFieldChange('password', event.target.value)} className={`${modalInputClass} pr-12`} />
                          </ApplicationField>
                          <ApplicationField label="Beneficiary Name *">
                            <input required value={applicationForm.beneficiary_name} onChange={(event) => handleIdentityFieldChange('beneficiary_name', event.target.value)} className={modalInputClass} />
                          </ApplicationField>
                          <ApplicationField label="Beneficiary Relation *" amharic="የወራሽ መረጃ">
                            <input required value={applicationForm.beneficiary_relation} onChange={(event) => handleIdentityFieldChange('beneficiary_relation', event.target.value)} className={modalInputClass} />
                          </ApplicationField>
                        </div>
                      </section>
                    </>
                  ) : applicationStep === 2 ? (
                    <>
                      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-5 text-amber-950">
                        The Chairperson will review your ID photos against the staff details you submit.
                        <div className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                          <p><strong>Full name:</strong> {applicationForm.full_name}</p>
                          <p><strong>Employee ID:</strong> {applicationForm.employee_id}</p>
                          <p><strong>Phone:</strong> {applicationForm.phone}</p>
                          <p><strong>Department:</strong> {applicationForm.department}</p>
                        </div>
                      </div>
                      <div className="grid gap-4 md:grid-cols-2">
                        {[
                          {
                            side: 'front',
                            title: '1. Front ID Photo (የፊት ገጽ)',
                            description: 'Upload the front side showing your full name, employee ID, and department.',
                          },
                          {
                            side: 'back',
                            title: '2. Back ID Photo (የኋላ ገጽ)',
                            description: 'Upload the back side showing institutional reminders and staff contact details.',
                          },
                        ].map(({ side, title, description }) => (
                          <label key={side} className="block rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs font-semibold text-slate-700">
                            <span className="block text-sm font-bold text-blue-950">{title}</span>
                            <span className="mt-1 block min-h-10 font-normal leading-5 text-slate-600">{description}</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              aria-required="true"
                              onChange={(event) => handleApplicationPhotoChange(event, side)}
                              className="mt-3 block w-full text-xs file:mr-3 file:rounded-md file:border-0 file:bg-blue-100 file:px-3 file:py-1.5 file:font-semibold file:text-blue-950"
                            />
                            {applicationPhotoLoading[side] && <span className="mt-2 block text-blue-800">Reading image…</span>}
                            {applicationPhotos[side] && (
                              <img
                                src={applicationPhotos[side]}
                                alt={`${side === 'front' ? 'Front' : 'Back'} of MAU staff ID card preview`}
                                className="mt-3 h-40 w-full rounded-lg border border-slate-200 bg-white object-contain"
                              />
                            )}
                          </label>
                        ))}
                      </div>
                      <p className="text-xs leading-5 text-slate-500">JPEG, PNG, or WebP images, up to 5 MB per side. Both images are required for verification.</p>
                    </>
                  ) : (
                    <>
                      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-5 text-amber-950">
                        Take a clear, recent selfie in good lighting. Allow camera access when your browser prompts you.
                      </div>
                      <section className="mx-auto block max-w-lg rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs font-semibold text-slate-700">
                        <span className="block text-sm font-bold text-blue-950">3. Live Photo / Selfie</span>
                        <span className="mt-1 block font-normal leading-5 text-slate-600">Center your face in the live preview, then capture a clear photo.</span>
                        {applicationPhotos.selfie && (
                          <img
                            src={applicationPhotos.selfie}
                            alt="Applicant selfie preview"
                            className="mx-auto mt-3 h-56 w-full rounded-lg border border-slate-200 bg-white object-contain"
                          />
                        )}
                        {!applicationPhotos.selfie && !selfieCameraError && !selfieCameraUnavailable && (
                          <>
                            <video
                              ref={selfieVideoRef}
                              autoPlay
                              muted
                              playsInline
                              onLoadedData={() => setSelfieCameraActive(true)}
                              aria-label="Live selfie camera preview"
                              className="mt-3 h-64 w-full rounded-lg border border-slate-200 bg-slate-950 object-contain"
                            />
                            {!selfieCameraActive && <p role="status" className="mt-2 text-center text-blue-800">Starting camera…</p>}
                            <button
                              type="button"
                              onClick={handleCaptureSelfie}
                              disabled={!selfieCameraActive}
                              className="mt-3 w-full rounded-lg bg-sky-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              Take Photo / Capture
                            </button>
                          </>
                        )}
                        {!applicationPhotos.selfie && selfieCameraUnavailable && (
                          <div role="status" className="mt-3 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
                            <p>No webcam detected on this device. Please upload or select a selfie image.</p>
                            <input
                              type="file"
                              accept="image/*"
                              aria-label="Upload or select a selfie image"
                              onChange={(event) => handleApplicationPhotoChange(event, 'selfie')}
                              className="mt-3 block w-full text-xs file:mr-3 file:rounded-md file:border-0 file:bg-sky-100 file:px-3 file:py-1.5 file:font-semibold file:text-sky-950"
                            />
                            {applicationPhotoLoading.selfie && <p className="mt-2">Reading selfie image…</p>}
                          </div>
                        )}
                        {selfieCameraError && (
                          <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                            <p>{selfieCameraError}</p>
                            <button
                              type="button"
                              onClick={() => {
                                setSelfieCameraError('');
                                setSelfieCameraAttempt((attempt) => attempt + 1);
                              }}
                              className="mt-2 rounded-md border border-red-300 bg-white px-3 py-1.5 font-semibold hover:bg-red-100"
                            >
                              Try camera again
                            </button>
                          </div>
                        )}
                        {applicationPhotos.selfie && (
                          <button
                            type="button"
                            onClick={handleRetakeSelfie}
                            className="mt-3 w-full rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
                          >
                            Retake
                          </button>
                        )}
                        <canvas ref={selfieCanvasRef} className="hidden" aria-hidden="true" />
                      </section>
                    </>
                  )}
                  {applicationStep === 3 && (
                    <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm leading-5 text-blue-950">
                      {applicationRegistrationFee === null
                        ? 'Loading the current registration fee…'
                        : `By submitting this application, you agree to the non-refundable registration fee of ${applicationRegistrationFee.toLocaleString()} ETB.`}
                    </p>
                  )}
                  {applicationError && <p role="alert" className="break-words rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm leading-5 text-red-700">{applicationError}</p>}
                </form>
                </div>
                <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 sm:px-6 sm:py-4 lg:px-8">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      {applicationStep > 1 && (
                        <button type="button" onClick={() => { setApplicationStep(applicationStep - 1); setApplicationError(''); }} className="inline-flex h-11 items-center justify-center rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">Back</button>
                      )}
                      <button type="button" onClick={closeApplicationModal} className="inline-flex h-11 items-center justify-center rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">Cancel</button>
                    </div>
                    {applicationStep === 1 ? (
                      <button type="button" onClick={handleApplicationNext} disabled={applicationVerifyingStaff} className="inline-flex h-11 min-w-[6rem] items-center justify-center rounded-lg bg-blue-950 px-5 text-sm font-bold text-white transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-50">
                        {applicationVerifyingStaff ? 'Verifying staff details…' : 'Next'}
                      </button>
                    ) : applicationStep === 2 ? (
                      <button type="button" onClick={handleApplicationNext} disabled={!canContinueIdPhotos} className="inline-flex h-11 min-w-[6rem] items-center justify-center rounded-lg bg-blue-950 px-5 text-sm font-bold text-white transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-50">Next</button>
                    ) : (
                      <button type="submit" form="membership-application-form" disabled={!canSubmitApplication} className="inline-flex h-11 items-center justify-center rounded-lg bg-blue-950 px-5 text-sm font-bold text-white transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-60">
                        {applicationSubmitting ? 'Sending Request…' : 'Send Request'}
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {statusModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-labelledby="application-status-title" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
            <div className="mb-5 flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-sky-800">MAU SACCO</p>
                <h2 id="application-status-title" className="mt-1 text-xl font-bold text-blue-950">Track Application Status</h2>
                <p className="mt-1 text-sm text-slate-500">Search with your employee ID, phone number, or member code.</p>
              </div>
              <button type="button" aria-label="Close status tracker" onClick={() => setStatusModalOpen(false)} className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleStatusCheck} className="flex gap-2">
              <input required value={statusQuery} onChange={(event) => setStatusQuery(event.target.value)} placeholder="Employee ID, phone, or member code" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-600/15" />
              <button type="submit" disabled={statusLoading} className="inline-flex items-center gap-2 rounded-lg bg-blue-950 px-4 py-2 text-sm font-bold text-white hover:bg-blue-900 disabled:opacity-60">
                <Search size={16} /> {statusLoading ? 'Checking…' : 'Check'}
              </button>
            </form>
            {statusError && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{statusError}</p>}
            {statusResult && (
              <div className={`mt-5 rounded-xl border p-4 ${
                statusResult.status === 'active' ? 'border-sky-200 bg-sky-50' :
                  statusResult.status === 'rejected' ? 'border-red-200 bg-red-50' : 'border-amber-200 bg-amber-50'
              }`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold text-slate-900">{statusResult.full_name}</h3>
                  <span className={`rounded-full px-3 py-1 text-xs font-bold ${
                    statusResult.status === 'active' ? 'bg-sky-200 text-sky-900' :
                      statusResult.status === 'rejected' ? 'bg-red-200 text-red-900' : 'bg-amber-200 text-amber-950'
                  }`}>
                    {statusResult.status === 'active' ? 'Approved / Active' : statusResult.status === 'rejected' ? 'Rejected' : statusResult.status === 'pending' ? 'Pending' : statusResult.status}
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-700">Employee ID: <strong>{statusResult.employee_id || '—'}</strong></p>
                <p className="text-sm text-slate-700">Member code: <strong>{statusResult.member_code}</strong></p>
                <p className="text-sm text-slate-700">Department: {statusResult.department}</p>
                {statusResult.status === 'pending' && <p className="mt-3 text-sm text-amber-900">Your application is awaiting Chairperson review. You can log in once it has been approved.</p>}
                {statusResult.status === 'active' && (
                  <div className="mt-3 rounded-lg bg-white/80 p-3 text-sm text-sky-950">
                    <p>Your membership is active. You can now sign in to the Staff Portal.</p>
                    <p className="mt-1">Username: <strong>{statusResult.username}</strong></p>
                    <Link to="/login" className="mt-2 inline-flex items-center gap-1 font-bold underline">Go to Staff Portal Login <ArrowRight size={14} /></Link>
                  </div>
                )}
                {statusResult.status === 'rejected' && (
                  <div className="mt-3 rounded-lg bg-white/80 p-3 text-sm text-red-900">
                    <p>Your membership application was not approved.</p>
                    <p className="mt-1"><strong>Chairperson’s reason:</strong> {statusResult.rejection_reason || 'No reason was provided. Please contact the SACCO Chairperson.'}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
