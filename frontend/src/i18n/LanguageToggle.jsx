import { useLanguage } from './useLanguage';

export default function LanguageToggle({ className = '' }) {
  const { language, setLanguage, t } = useLanguage();
  const nextLanguage = language === 'en' ? 'am' : 'en';

  return (
    <button
      type="button"
      onClick={() => setLanguage(nextLanguage)}
      aria-label={t(language === 'en' ? 'Switch language to Amharic' : 'Switch language to English')}
      title="English / አማርኛ"
      className={`inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${className}`}
    >
      <span className={language === 'en' ? 'text-sky-800' : 'text-slate-500'}>EN</span>
      <span aria-hidden="true" className="text-slate-400">/</span>
      <span className={language === 'am' ? 'text-sky-800' : 'text-slate-500'}>አማ</span>
    </button>
  );
}
