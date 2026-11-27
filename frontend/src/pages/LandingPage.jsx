import { useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CalendarCheck,
  Check,
  ChevronRight,
  HandCoins,
  HeartHandshake,
  Landmark,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Phone,
  Share2,
  Scale,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  Workflow,
  X,
} from 'lucide-react';

const navigation = [
  { label: 'Home', href: '#home' },
  { label: 'Core services', href: '#services' },
  { label: 'About us', href: '#about' },
  { label: 'Loan policy', href: '#loan-policy' },
  { label: 'Contact', href: '#contact' },
];

const services = [
  {
    icon: Wallet,
    number: '01',
    title: 'Regular & non-regular savings',
    description:
      'Track both savings accounts in your digital passbook. Regular savings earn 7% annual interest and are posted through payroll batches. Regular savings cannot be withdrawn while membership is active.',
    detail: '7% annual interest on regular savings',
  },
  {
    icon: TrendingUp,
    number: '02',
    title: 'Share capital & dividends',
    description:
      'Purchase shares at 100 ETB each to build ownership equity. Annual profit distributions are calculated in proportion to each eligible member’s share balance.',
    detail: '100 ETB per share',
  },
  {
    icon: HandCoins,
    number: '03',
    title: 'Loans & amortization',
    description:
      'Borrow up to 6× regular savings plus shares, capped at 500,000 ETB. Choose 15% annual declining-balance interest or a 10% service charge; system settings currently allow 1–60 month terms.',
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
      'At exit, settlement totals regular savings, non-regular savings, and shares, then deducts eligible outstanding loan debt. The 50 ETB registration fee is retained.',
    detail: 'Transparent net payout calculation',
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

const roles = ['Admin', 'Chairperson', 'Loan Committee', 'Accountant', 'Auditor', 'Member'];
const values = ['Transparency', 'Self-reliance', 'Democratic governance', 'Digital efficiency'];
const currentYear = new Date().getFullYear();
const supportPhone = '0995015403';
const supportEmail = 'kidistgetie876@gmail.com';

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [formMessage, setFormMessage] = useState('');

  const handleContactSubmit = (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const subject = encodeURIComponent(formData.get('subject'));
    const body = encodeURIComponent(
      `Name: ${formData.get('name')}\nEmail: ${formData.get('email')}\n\n${formData.get('message')}`,
    );
    setFormMessage(`Your email app will open with a draft addressed to ${supportEmail}. Review and send it there.`);
    window.location.href = `mailto:${supportEmail}?subject=${subject}&body=${body}`;
  };

  return (
    <div className="min-h-screen bg-white font-sans text-slate-800">
      <header className="absolute inset-x-0 top-0 z-30">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8 lg:px-10">
          <a href="#home" className="flex items-center gap-3" aria-label="MAU SACCO home">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 text-emerald-300 ring-1 ring-white/20 backdrop-blur">
              <Landmark size={23} strokeWidth={1.8} />
            </span>
            <span>
              <span className="block text-base font-extrabold tracking-[0.12em] text-white">MAU SACCO</span>
              <span className="block text-[10px] font-medium tracking-[0.16em] text-blue-100/80">GROWING TOGETHER</span>
            </span>
          </a>

          <nav className="hidden items-center gap-8 lg:flex" aria-label="Main navigation">
            {navigation.map((item) => (
              <a key={item.label} href={item.href} className="text-sm font-medium text-blue-50/90 transition hover:text-emerald-300">
                {item.label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center gap-3 lg:flex">
            <a href="/login" className="rounded-full px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10">
              Staff Portal Login
            </a>
            <a href="#contact" className="rounded-full bg-emerald-400 px-5 py-2.5 text-sm font-bold text-blue-950 shadow-lg shadow-emerald-950/20 transition hover:bg-emerald-300">
              Join SACCO <ArrowUpRight className="ml-1 inline" size={16} />
            </a>
          </div>

          <button
            type="button"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/20 text-white lg:hidden"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>

        {menuOpen && (
          <nav className="mx-4 rounded-2xl border border-white/10 bg-blue-950/95 p-4 shadow-xl backdrop-blur lg:hidden" aria-label="Mobile navigation">
            {navigation.map((item) => (
              <a
                key={item.label}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className="block rounded-lg px-3 py-3 text-sm font-medium text-blue-50 hover:bg-white/10"
              >
                {item.label}
              </a>
            ))}
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/10 pt-3">
              <a href="/login" className="rounded-full border border-white/20 px-3 py-2.5 text-center text-sm font-semibold text-white">Staff Portal Login</a>
              <a href="#contact" onClick={() => setMenuOpen(false)} className="rounded-full bg-emerald-400 px-3 py-2.5 text-center text-sm font-bold text-blue-950">Join SACCO</a>
            </div>
          </nav>
        )}
      </header>

      <main>
        <section id="home" className="relative isolate min-h-[760px] overflow-hidden bg-blue-950">
          <div className="absolute inset-0 -z-20 bg-[url('https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=2200&q=85')] bg-cover bg-center" />
          <div className="absolute inset-0 -z-10 bg-gradient-to-r from-blue-950 via-blue-950/95 to-blue-950/60" />
          <div className="absolute -right-36 top-28 -z-10 h-96 w-96 rounded-full bg-emerald-400/10 blur-3xl" />

          <div className="mx-auto grid min-h-[760px] max-w-7xl items-center gap-14 px-5 pb-20 pt-32 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:px-10 lg:pb-24 lg:pt-36">
            <div className="max-w-2xl">
              <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-emerald-300/25 bg-white/5 px-4 py-2 text-xs font-semibold tracking-wide text-emerald-200 backdrop-blur">
                <Sparkles size={15} /> A stronger future, built together
              </div>
              <h1 className="text-4xl font-semibold leading-[1.12] tracking-tight text-white sm:text-5xl lg:text-6xl">
                Mekdela Amba University <span className="text-emerald-300">Staff Saving &amp; Credit Cooperative Society</span>
              </h1>
              <p className="mt-6 max-w-xl text-base leading-7 text-blue-100/80 sm:text-lg sm:leading-8">
                Secure digital passbooks, monthly payroll deduction batches, medium-term loans, and transparent audit trails—all in one cooperative system for MAU staff.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <a href="/login" className="inline-flex items-center justify-center gap-2 rounded-full bg-emerald-400 px-7 py-3.5 text-sm font-bold text-blue-950 shadow-xl shadow-emerald-950/30 transition hover:-translate-y-0.5 hover:bg-emerald-300">
                  Access Portal <ArrowRight size={17} />
                </a>
                <a href="#about" className="inline-flex items-center justify-center gap-2 rounded-full border border-white/25 bg-white/5 px-7 py-3.5 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/10">
                  Learn More <ChevronRight size={17} />
                </a>
              </div>
              <div className="mt-10 flex flex-wrap items-center gap-x-7 gap-y-3 text-xs font-medium text-blue-100/80">
                <span className="inline-flex items-center gap-2"><ShieldCheck size={16} className="text-emerald-300" /> Member-focused support</span>
                <span className="inline-flex items-center gap-2"><Check size={16} className="text-emerald-300" /> Transparent terms</span>
              </div>
            </div>

            <div className="relative mx-auto w-full max-w-[500px]">
              <div className="absolute -right-4 -top-5 h-24 w-24 rounded-full border border-emerald-200/20" />
              <div className="absolute -bottom-5 -left-5 h-24 w-24 rounded-full border border-emerald-200/20" />
              <div className="relative overflow-hidden rounded-[2rem] border border-white/20 bg-white/10 p-2 shadow-2xl shadow-black/30 backdrop-blur-sm">
                <img
                  src="https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=1100&q=85"
                  alt="Colleagues working together around a table"
                  className="h-[390px] w-full rounded-[1.5rem] object-cover sm:h-[440px]"
                />
                <div className="absolute inset-x-5 bottom-5 rounded-2xl border border-white/30 bg-white/90 p-5 shadow-lg backdrop-blur-md sm:inset-x-7 sm:bottom-7">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.15em] text-emerald-800">Together, we grow</p>
                      <p className="mt-1 text-lg font-bold text-blue-950">Your savings. Your future.</p>
                    </div>
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800"><TrendingUp size={23} /></span>
                  </div>
                </div>
              </div>
              <div className="absolute -left-8 top-12 hidden items-center gap-3 rounded-2xl border border-white/40 bg-white px-4 py-3 shadow-xl sm:flex">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-800"><Users size={20} /></span>
                <span><span className="block text-xs text-slate-500">A community that</span><span className="block text-sm font-bold text-slate-900">moves forward together</span></span>
              </div>
            </div>
          </div>
          <a href="#services" aria-label="Scroll to services" className="absolute bottom-6 left-1/2 hidden -translate-x-1/2 text-white/60 transition hover:text-white sm:block"><ArrowDown size={20} /></a>
        </section>

        <section className="relative z-10 mx-auto -mt-1 max-w-7xl px-5 sm:px-8 lg:px-10">
          <div className="grid gap-4 rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_20px_60px_-35px_rgba(15,23,42,0.28)] sm:grid-cols-3 sm:p-8">
            <div className="flex items-center gap-4 sm:border-r sm:border-slate-100">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-800"><Wallet size={22} /></span>
              <div><p className="text-2xl font-bold text-blue-950">7%</p><p className="text-sm text-slate-500">Annual savings interest</p></div>
            </div>
            <div className="flex items-center gap-4 sm:justify-center sm:border-r sm:border-slate-100">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-800"><HandCoins size={22} /></span>
              <div><p className="text-2xl font-bold text-blue-950">Up to 500K ETB</p><p className="text-sm text-slate-500">Loan cap · up to 6× own capital</p></div>
            </div>
            <div className="flex items-center gap-4 sm:justify-end">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700"><ShieldCheck size={22} /></span>
              <div><p className="text-2xl font-bold text-blue-950">1–60 months</p><p className="text-sm text-slate-500">Loan term range in current settings</p></div>
            </div>
          </div>
        </section>

        <section id="services" className="scroll-mt-20 bg-slate-50 px-5 py-24 sm:px-8 lg:px-10 lg:py-28">
          <div className="mx-auto max-w-7xl">
            <div className="mx-auto mb-14 max-w-2xl text-center">
              <span className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-800">Core services</span>
              <h2 className="mt-4 text-3xl font-semibold tracking-tight text-blue-950 sm:text-4xl">The tools members use to save, borrow, and stay informed</h2>
              <p className="mt-4 text-base leading-7 text-slate-600">Services represented in the MAU SACCO management system, from passbook transactions to payroll batches and exit settlement.</p>
            </div>
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {services.map((service) => {
                const Icon = service.icon;
                return (
                  <article key={service.number} className="group rounded-3xl border border-slate-200/80 bg-white p-7 transition duration-300 hover:-translate-y-1 hover:border-emerald-200 hover:shadow-xl hover:shadow-blue-950/5">
                    <div className="flex items-start justify-between">
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-800 transition group-hover:bg-emerald-100 group-hover:text-emerald-800"><Icon size={22} strokeWidth={1.8} /></span>
                      <span className="text-xs font-bold tracking-widest text-slate-300">{service.number}</span>
                    </div>
                    <h3 className="mt-6 text-lg font-bold text-blue-950">{service.title}</h3>
                    <p className="mt-3 min-h-[72px] text-sm leading-6 text-slate-600">{service.description}</p>
                    <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
                      <span className="text-xs font-semibold text-emerald-800">{service.detail}</span>
                      <ArrowUpRight size={16} className="text-slate-400 transition group-hover:text-emerald-700" />
                    </div>
                  </article>
                );
              })}
            </div>
            <p className="mx-auto mt-6 max-w-3xl text-center text-xs leading-5 text-slate-500">Rates and limits reflect the system’s configured defaults and may be changed by SACCO administrators. Eligibility and collateral are assessed during the application and review process.</p>
          </div>
        </section>

        <section id="about" className="scroll-mt-20 px-5 py-24 sm:px-8 lg:px-10 lg:py-28">
          <div className="mx-auto grid max-w-7xl items-center gap-14 lg:grid-cols-2">
            <div className="relative">
              <div className="absolute -left-4 -top-4 h-24 w-24 rounded-tl-[2rem] border-l-2 border-t-2 border-emerald-300" />
              <img src="https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=1200&q=85" alt="A community sharing ideas together outdoors" className="relative h-[360px] w-full rounded-[2rem] object-cover shadow-xl sm:h-[440px]" />
              <div className="absolute -bottom-6 right-4 max-w-[250px] rounded-2xl bg-blue-950 p-5 text-white shadow-xl sm:-right-5">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-300">Since 2011 E.C.</p>
                <p className="mt-2 text-sm leading-6 text-blue-50/90">Rooted in the MAU community at Tulu Awuliya.</p>
              </div>
            </div>
            <div className="pt-4 lg:pl-5">
              <span className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-800">About our cooperative</span>
              <h2 className="mt-4 text-3xl font-semibold leading-tight tracking-tight text-blue-950 sm:text-4xl">When we grow together, everyone moves forward.</h2>
              <p className="mt-5 text-base leading-7 text-slate-600">
                Established in 2011 E.C. at Tulu Awuliya, Mekdela Amba University Employees SACCO serves the university’s academic and administrative staff, including permanent and contract employees.
              </p>
              <div className="mt-8 grid gap-5 sm:grid-cols-2">
                <div className="rounded-2xl bg-slate-50 p-5">
                  <h3 className="font-bold text-blue-950">Our mission</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">To support members through cooperative savings, responsible credit, and shared financial participation.</p>
                </div>
                <div className="rounded-2xl bg-slate-50 p-5">
                  <h3 className="font-bold text-blue-950">Our vision</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">A transparent, self-reliant staff cooperative supported by accountable governance and efficient digital services.</p>
                </div>
              </div>
              <div className="mt-7">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">Our values</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {values.map((value) => <span key={value} className="rounded-full border border-emerald-100 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900">{value}</span>)}
                </div>
              </div>
              <div className="mt-7">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">Six system roles</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {roles.map((role) => <span key={role} className="rounded-full border border-blue-100 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-900">{role}</span>)}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="loan-policy" className="scroll-mt-20 bg-blue-950 px-5 py-24 text-white sm:px-8 lg:px-10 lg:py-28">
          <div className="mx-auto max-w-7xl">
            <div className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:items-end">
              <div>
                <span className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">Loan policy highlights</span>
                <h2 className="mt-4 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">Clear checks. Accountable decisions. Tracked repayment.</h2>
                <p className="mt-5 max-w-lg text-base leading-7 text-blue-100/75">Loan applications follow system-configured eligibility and collateral rules, then move through role-based review before disbursement.</p>
                <a href="/login" className="mt-7 inline-flex items-center gap-2 text-sm font-bold text-emerald-300 transition hover:text-emerald-200">Access the staff portal <ArrowRight size={17} /></a>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {loanChecks.map((check) => {
                  const Icon = check.icon;
                  return (
                    <article key={check.title} className="rounded-2xl border border-white/10 bg-white/[0.06] p-6 transition hover:border-emerald-300/30 hover:bg-white/[0.09]">
                      <Icon size={23} className="text-emerald-300" strokeWidth={1.8} />
                      <h3 className="mt-5 font-bold text-white">{check.title}</h3>
                      <p className="mt-2 text-sm leading-6 text-blue-100/70">{check.description}</p>
                    </article>
                  );
                })}
              </div>
            </div>
            <p className="mt-7 text-xs leading-5 text-blue-100/55">The salary-capacity label is a review indicator; the backend does not automatically reject a loan based on a HIGH RATIO result. Loan terms are controlled by current settings.</p>
          </div>
        </section>

        <section id="contact" className="scroll-mt-20 bg-slate-50 px-5 py-24 sm:px-8 lg:px-10 lg:py-28">
          <div className="mx-auto max-w-7xl">
            <div className="grid overflow-hidden rounded-[2rem] bg-white shadow-xl shadow-blue-950/5 lg:grid-cols-[0.8fr_1.2fr]">
              <div className="bg-gradient-to-br from-blue-950 to-blue-900 p-8 text-white sm:p-10 lg:p-12">
                <span className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">We’re here to help</span>
                <h2 className="mt-4 text-3xl font-semibold tracking-tight">Let’s make your next step count.</h2>
                <p className="mt-4 text-sm leading-6 text-blue-100/75">Have a question about membership, savings, or a loan? Send us a message or visit the SACCO office.</p>
                <div className="mt-9 space-y-5">
                  <div className="flex gap-4"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-emerald-300"><MapPin size={19} /></span><div><p className="text-xs font-semibold uppercase tracking-wider text-blue-100/60">Visit us</p><p className="mt-1 text-sm leading-6 text-white">Tulu Awuliya, Legambo<br />South Wollo, Ethiopia</p></div></div>
                  <div className="flex gap-4"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-emerald-300"><Phone size={19} /></span><div><p className="text-xs font-semibold uppercase tracking-wider text-blue-100/60">Phone support</p><a href={`tel:${supportPhone}`} className="mt-1 block text-sm leading-6 text-white transition hover:text-emerald-300">{supportPhone}</a></div></div>
                  <div className="flex gap-4"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-emerald-300"><Mail size={19} /></span><div><p className="text-xs font-semibold uppercase tracking-wider text-blue-100/60">Email support</p><a href={`mailto:${supportEmail}`} className="mt-1 block break-all text-sm leading-6 text-white transition hover:text-emerald-300">{supportEmail}</a></div></div>
                </div>
                <div className="mt-10 flex gap-3 border-t border-white/10 pt-6">
                  <a href="#contact" aria-label="Ask the office about social channels" title="Ask the office about social channels" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"><MessageCircle size={17} /></a>
                  <a href="#contact" aria-label="Share our contact details" title="Share our contact details" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"><Share2 size={17} /></a>
                </div>
              </div>

              <div className="p-8 sm:p-10 lg:p-12">
                <h3 className="text-xl font-bold text-blue-950">Send us a message</h3>
                <p className="mt-2 text-sm text-slate-500">Fill in the form to open a ready-to-review email draft to {supportEmail}.</p>
                <form onSubmit={handleContactSubmit} className="mt-7 space-y-5">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <label className="block text-sm font-semibold text-slate-700">Your name
                      <input name="name" required autoComplete="name" className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-normal text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-600/10" placeholder="Name" />
                    </label>
                    <label className="block text-sm font-semibold text-slate-700">Email address
                      <input name="email" type="email" required autoComplete="email" className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-normal text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-600/10" placeholder="you@example.com" />
                    </label>
                  </div>
                  <label className="block text-sm font-semibold text-slate-700">Subject
                    <input name="subject" required className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-normal text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-600/10" placeholder="How can we help?" />
                  </label>
                  <label className="block text-sm font-semibold text-slate-700">Message
                    <textarea name="message" required rows={4} className="mt-2 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-normal text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-600/10" placeholder="Write your message..." />
                  </label>
                  {formMessage && <p role="status" className="text-sm leading-6 text-emerald-800">{formMessage}</p>}
                  <button type="submit" className="inline-flex items-center justify-center gap-2 rounded-full bg-blue-950 px-6 py-3.5 text-sm font-bold text-white transition hover:bg-blue-900">
                    Open email draft <ArrowUpRight size={17} />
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
            <a href="#home" className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-emerald-300"><Landmark size={21} /></span>
              <span><span className="block text-sm font-extrabold tracking-[0.12em]">MAU SACCO</span><span className="mt-1 block text-[10px] tracking-[0.12em] text-blue-100/60">GROWING TOGETHER</span></span>
            </a>
            <nav className="flex flex-wrap gap-x-6 gap-y-3 text-sm text-blue-100/70" aria-label="Footer navigation">
              {navigation.map((item) => <a key={item.label} href={item.href} className="transition hover:text-emerald-300">{item.label}</a>)}
            </nav>
            <a href="/login" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-300 transition hover:text-emerald-200">Staff Portal Login <ArrowUpRight size={15} /></a>
          </div>
          <div className="flex flex-col gap-5 pt-6 text-xs text-blue-100/50">
            <div className="flex flex-wrap gap-3">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 px-3 py-2 text-blue-100/70"><ShieldCheck size={14} className="text-emerald-300" /> JWT authentication</span>
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 px-3 py-2 text-blue-100/70"><BadgeCheck size={14} className="text-emerald-300" /> Role-based access</span>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p>© {currentYear} Mekdela Amba University SACCO. All rights reserved.</p>
              <p className="inline-flex items-center gap-2"><Phone size={13} /> Member support: <a href={`tel:${supportPhone}`} className="transition hover:text-emerald-300">{supportPhone}</a></p>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
