import { useCallback, useEffect, useMemo, useState } from 'react';
import { Save, RefreshCw } from 'lucide-react';
import api from '../../api/client';
import { useLanguage } from '../../i18n/useLanguage';
import { formatEthiopianTimestamp } from '../../utils/ethiopianAccounting';
import { DEFAULT_SITE_CONTENT, mergeBilingualSiteContent } from '../../i18n/siteContent';

const SECTIONS = [
  { key: 'home', label: 'Home' },
  { key: 'services', label: 'Core services' },
  { key: 'about', label: 'About us' },
  { key: 'loanPolicy', label: 'Loan policy' },
  { key: 'contact', label: 'Contact' },
];

const LANGUAGES = [
  { key: 'en', label: 'English' },
  { key: 'am', label: 'አማርኛ' },
];

function updateAtPath(source, path, value) {
  const [key, ...remaining] = path;
  if (remaining.length === 0) {
    if (Array.isArray(source)) {
      return source.map((item, index) => (index === key ? value : item));
    }
    return { ...source, [key]: value };
  }

  const child = source[key];
  const updatedChild = updateAtPath(child, remaining, value);
  if (Array.isArray(source)) {
    return source.map((item, index) => (index === key ? updatedChild : item));
  }
  return { ...source, [key]: updatedChild };
}

function formatFieldLabel(key) {
  if (typeof key === 'number') return `Item ${key + 1}`;
  return String(key)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, (character) => character.toUpperCase());
}

function getFieldLabel(section, path) {
  if (section === 'home' && path.length === 1) {
    if (path[0] === 'universityName') return 'Large Main Title';
    if (path[0] === 'cooperativeName') return 'Subtitle';
  }
  return formatFieldLabel(path[path.length - 1]);
}

export default function SiteContentPage({ onNotify }) {
  const { t } = useLanguage();
  const [content, setContent] = useState(DEFAULT_SITE_CONTENT);
  const [activeSection, setActiveSection] = useState('home');
  const [activeLanguage, setActiveLanguage] = useState('en');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [lastSaved, setLastSaved] = useState('');

  const loadContent = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const response = await api.get('/site-content');
      setContent(mergeBilingualSiteContent(response.data?.content));
      setLastSaved(response.data?.updatedAt || '');
    } catch (error) {
      setLoadError(error.response?.data?.error || t('Unable to load site content.'));
      onNotify('error', error.response?.data?.error || t('Unable to load site content.'));
    } finally {
      setLoading(false);
    }
  }, [onNotify, t]);

  useEffect(() => {
    void loadContent();
  }, [loadContent]);

  const sectionDefaults = useMemo(
    () => DEFAULT_SITE_CONTENT[activeLanguage][activeSection],
    [activeLanguage, activeSection]
  );
  const sectionContent = content[activeLanguage][activeSection];

  const updateContent = (path, value) => {
    setContent((current) => ({
      ...current,
      [activeLanguage]: {
        ...current[activeLanguage],
        [activeSection]: updateAtPath(
          current[activeLanguage][activeSection],
          path,
          value
        ),
      },
    }));
  };

  const saveContent = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await api.put('/site-content', { content });
      setLastSaved(response.data?.updatedAt || new Date().toISOString());
      window.dispatchEvent(new Event('mau-site-content-updated'));
      onNotify('success', t('Site content saved successfully.'));
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Unable to save site content.'));
    } finally {
      setSaving(false);
    }
  };

  const renderFields = (value, defaults, path = []) => {
    if (typeof defaults === 'string') {
      const fieldId = `site-content-${activeLanguage}-${activeSection}-${path.join('-')}`;
      const isLongText = defaults.length > 100;
      return (
        <label key={fieldId} htmlFor={fieldId} className="block space-y-1.5">
          <span className="text-sm font-semibold text-slate-700">
            {getFieldLabel(activeSection, path)}
          </span>
          {isLongText ? (
            <textarea
              id={fieldId}
              rows={4}
              value={typeof value === 'string' ? value : defaults}
              onChange={(event) => updateContent(path, event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-100"
            />
          ) : (
            <input
              id={fieldId}
              type="text"
              value={typeof value === 'string' ? value : defaults}
              onChange={(event) => updateContent(path, event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-100"
            />
          )}
        </label>
      );
    }

    if (Array.isArray(defaults)) {
      return (
        <div key={path.join('-')} className="space-y-4">
          {defaults.map((item, index) => {
            const currentItem = Array.isArray(value) ? value[index] : undefined;
            const itemPath = [...path, index];
            return (
              <fieldset key={itemPath.join('-')} className="space-y-3 rounded-xl border border-slate-200 p-4">
                <legend className="px-2 text-sm font-bold text-slate-800">
                  {typeof item === 'object' && item !== null
                    ? `${formatFieldLabel(path[path.length - 1])} ${index + 1}`
                    : formatFieldLabel(index)}
                </legend>
                {renderFields(currentItem, item, itemPath)}
              </fieldset>
            );
          })}
        </div>
      );
    }

    if (defaults && typeof defaults === 'object') {
      return (
        <div key={path.join('-')} className="space-y-4">
          {Object.entries(defaults).map(([key, childDefault]) => (
            <div key={[...path, key].join('-')}>
              {renderFields(value?.[key], childDefault, [...path, key])}
            </div>
          ))}
        </div>
      );
    }

    return null;
  };

  return (
    <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('Site Content')}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {t('Edit bilingual content displayed on the public landing page.')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadContent()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw size={16} /> {t('Reload')}
        </button>
      </header>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-4" role="tablist" aria-label={t('Landing page sections')}>
        {SECTIONS.map((section) => (
          <button
            key={section.key}
            type="button"
            role="tab"
            aria-selected={activeSection === section.key}
            onClick={() => setActiveSection(section.key)}
            className={`rounded-lg px-3 py-2 text-sm font-semibold ${
              activeSection === section.key
                ? 'bg-blue-950 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {t(section.label)}
          </button>
        ))}
      </div>

      <div className="flex gap-2" role="tablist" aria-label={t('Content language')}>
        {LANGUAGES.map((language) => (
          <button
            key={language.key}
            type="button"
            role="tab"
            aria-selected={activeLanguage === language.key}
            onClick={() => setActiveLanguage(language.key)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${
              activeLanguage === language.key
                ? 'bg-sky-700 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {language.label}
          </button>
        ))}
      </div>

      {loadError && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">
          {loadError}
        </p>
      )}
      {loading ? (
        <p className="py-8 text-center text-sm text-slate-500">{t('Loading site content...')}</p>
      ) : (
        <form onSubmit={saveContent} className="space-y-5">
          <div className="max-h-[60vh] space-y-5 overflow-y-auto pr-1">
            {renderFields(sectionContent, sectionDefaults)}
          </div>
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <span className="text-xs text-slate-500">
              {lastSaved
                ? `${t('Last saved')}: ${formatEthiopianTimestamp(lastSaved)}`
                : t('Using default content until changes are saved.')}
            </span>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-950 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save size={16} /> {saving ? t('Saving...') : t('Save site content')}
            </button>
          </footer>
        </form>
      )}
    </section>
  );
}
