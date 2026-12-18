import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../i18n/useLanguage';

function getMemberValue(member) {
  return String(member.id ?? member.member_id ?? member.member_code ?? '');
}

function getMemberCode(member) {
  return String(member.member_code ?? member.member_id ?? member.id ?? '');
}

export default function MemberSearchSelect({
  members = [],
  value,
  onChange,
  label,
  disabled = false,
  required = false,
  className = '',
}) {
  const { t } = useLanguage();
  const componentId = useId();
  const wrapperRef = useRef(null);
  const inputRef = useRef(null);
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const selectedMember = members.find((member) => getMemberValue(member) === String(value ?? ''));
  const normalizedQuery = query.trim().toLowerCase();
  const matchingMembers = useMemo(() => members.filter((member) => {
    if (!normalizedQuery) return true;
    const memberIdentifiers = [
      member.member_id,
      member.member_code,
      member.id,
    ].filter((identifier) => identifier != null).join(' ').toLowerCase();
    const fullName = String(member.full_name ?? '').toLowerCase();
    return memberIdentifiers.includes(normalizedQuery) || fullName.includes(normalizedQuery);
  }), [members, normalizedQuery]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const closeOnOutsidePointer = (event) => {
      if (!wrapperRef.current?.contains(event.target)) setIsOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [isOpen]);

  useEffect(() => {
    if (!inputRef.current) return;
    inputRef.current.setCustomValidity(
      required && !selectedMember && query
        ? t('Select a member from the matching results.')
        : ''
    );
  }, [query, required, selectedMember, t]);

  const clearSelection = () => {
    onChange('');
    setQuery('');
    setIsOpen(true);
    inputRef.current?.focus();
  };

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      {label && (
        <label
          htmlFor={`${componentId}-search`}
          className="mb-1 block text-xs font-semibold text-slate-600"
        >
          {label}
        </label>
      )}

      {selectedMember && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950">
          <span className="min-w-0">
            <strong>{getMemberCode(selectedMember)}</strong>
            <span> · {selectedMember.full_name || t('Unnamed member')}</span>
            <span className="ml-1 text-xs text-slate-600">
              ({selectedMember.status || t('Unknown')})
            </span>
          </span>
          <button
            type="button"
            disabled={disabled}
            aria-label={t('Clear selected member')}
            onClick={clearSelection}
            className="shrink-0 rounded px-1 text-lg leading-none text-slate-500 hover:bg-sky-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            ×
          </button>
        </div>
      )}

      <div className="relative">
        <input
          ref={inputRef}
          id={`${componentId}-search`}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={`${componentId}-results`}
          aria-required={required || undefined}
          required={required && !selectedMember}
          disabled={disabled}
          autoComplete="off"
          value={query}
          placeholder={t('Search by Member ID or Name...')}
          onClick={() => setIsOpen(true)}
          onFocus={() => setIsOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setIsOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setIsOpen(false);
          }}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-10 text-sm text-slate-800 placeholder:text-slate-400 disabled:cursor-not-allowed disabled:bg-slate-100"
        />
        {query && (
          <button
            type="button"
            aria-label={t('Clear member search')}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setQuery('');
              setIsOpen(true);
              inputRef.current?.focus();
            }}
            className="absolute inset-y-0 right-1 my-auto h-8 rounded px-2 text-lg leading-none text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            ×
          </button>
        )}
      </div>

      {isOpen && !disabled && (
        <div
          id={`${componentId}-results`}
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          {matchingMembers.length ? matchingMembers.map((member) => {
            const memberValue = getMemberValue(member);
            return (
              <button
                key={memberValue}
                type="button"
                role="option"
                aria-selected={memberValue === String(value ?? '')}
                onClick={() => {
                  onChange(memberValue);
                  setQuery('');
                  setIsOpen(false);
                }}
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-sky-50 focus:bg-sky-50 focus:outline-none"
              >
                <span className="min-w-0">
                  <strong className="text-slate-900">{getMemberCode(member)}</strong>
                  <span className="ml-2 text-slate-700">{member.full_name || t('Unnamed member')}</span>
                </span>
                <span className="shrink-0 text-xs capitalize text-slate-500">
                  {member.status || t('Unknown')}
                </span>
              </button>
            );
          }) : (
            <p className="px-3 py-2 text-sm text-slate-500">{t('No matching members found')}</p>
          )}
        </div>
      )}
    </div>
  );
}
