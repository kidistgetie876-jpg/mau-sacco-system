import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Eye,
  EyeOff,
  LockKeyhole,
  Power,
  Save,
  UnlockKeyhole,
} from 'lucide-react';
import api from '../../api/client';
import { useSystemStatus } from '../../contexts/SystemStatusContext';
import { useLanguage } from '../../i18n/useLanguage';
import sidebarRegistry from '../../navigation/sidebarRegistry.json';
import DataResetPanel from './DataResetPanel';
import { ADMIN_DATA_RESET_TARGETS } from './dataResetTargets';

const REASON_OPTIONS = [
  'Scheduled System Maintenance',
  'Annual Audit & Reconciliation',
  'Fiscal Year-End Closing',
  'Emergency Security / Incident',
];
const MODULE_LABELS = {
  home: 'Home',
  services: 'Services',
  about: 'About Us',
  loan_policy: 'Loan Policy',
  contact: 'Contact',
};
const ROLE_LABELS = Object.fromEntries(
  sidebarRegistry.roles.map(({ key, label }) => [key, label])
);
const SIDEBAR_ITEM_LABELS = Object.fromEntries(
  sidebarRegistry.items.map(({ key, label }) => [key, label])
);
const SIDEBAR_ITEMS_BY_ROLE = Object.fromEntries(
  sidebarRegistry.roles.map(({ key: role }) => [
    role,
    sidebarRegistry.items.filter((item) => item.roles.includes(role)).map(({ key }) => key),
  ])
);

const cardClass = 'rounded-xl border border-slate-200 bg-white p-6 shadow-sm';
const inputClass = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-100';

function StatusPill({ open }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
      open ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
    }`}>
      {open ? <CheckCircle2 size={14} /> : <LockKeyhole size={14} />}
      {open ? 'Open' : 'Closed'}
    </span>
  );
}

export default function SystemAccessPage({ onNotify, onRefresh }) {
  const { t } = useLanguage();
  const { systemStatus, refreshSystemStatus, refreshAccessControls } = useSystemStatus();
  const [closureChoiceOverride, setClosureChoiceOverride] = useState(null);
  const [customReasonOverride, setCustomReasonOverride] = useState(null);
  const [savingLockdown, setSavingLockdown] = useState(false);
  const [selectedRole, setSelectedRole] = useState('admin');
  const [moduleAvailabilityOpen, setModuleAvailabilityOpen] = useState(false);
  const [accessControls, setAccessControls] = useState({ modules: {}, sidebarVisibility: {} });
  const [loadingControls, setLoadingControls] = useState(true);
  const [savingControls, setSavingControls] = useState(false);

  useEffect(() => {
    let active = true;
    api.get('/system/access-controls')
      .then(({ data }) => {
        if (active) setAccessControls(data);
      })
      .catch((error) => {
        if (active) {
          onNotify('error', t(error.response?.data?.error || 'Unable to load system access controls.'));
        }
      })
      .finally(() => {
        if (active) setLoadingControls(false);
      });
    return () => {
      active = false;
    };
  }, [onNotify, t]);

  const moduleKeys = useMemo(() => Object.keys(accessControls.modules || {}), [accessControls.modules]);
  const roles = sidebarRegistry.roles.map(({ key }) => key);
  const activeRole = roles.includes(selectedRole) ? selectedRole : roles[0] || 'admin';
  const allowedItems = SIDEBAR_ITEMS_BY_ROLE[activeRole] || [];
  const selectedRoleItems = allowedItems.map((key) => [
    key,
    activeRole === 'admin' && key === 'system_lockdown'
      ? true
      : accessControls.sidebarVisibility[activeRole]?.[key] !== false,
  ]);
  const visibleItemsCount = (role) => {
    const items = SIDEBAR_ITEMS_BY_ROLE[role] || [];
    return items.filter((key) => (
      (role === 'admin' && key === 'system_lockdown') ||
      accessControls.sidebarVisibility[role]?.[key] !== false
    )).length;
  };
  const getRoleLabel = (role) => t(ROLE_LABELS[role] || role);
  const getControlLabel = (key) => t(SIDEBAR_ITEM_LABELS[key] || MODULE_LABELS[key] || key);
  const closureChoice = closureChoiceOverride ?? (
    REASON_OPTIONS.includes(systemStatus.reason)
      ? systemStatus.reason
      : systemStatus.reason ? 'Other (Custom Reason)' : REASON_OPTIONS[0]
  );
  const customReason = customReasonOverride ?? (
    systemStatus.reason && !REASON_OPTIONS.includes(systemStatus.reason) ? systemStatus.reason : ''
  );
  const closureReason = closureChoice === 'Other (Custom Reason)' ? customReason.trim() : closureChoice;

  const updateModule = (key, isOpen) => {
    setAccessControls((current) => ({
      ...current,
      modules: { ...current.modules, [key]: isOpen },
    }));
  };

  const updateRoleItem = (role, key, isVisible) => {
    setAccessControls((current) => ({
      ...current,
      sidebarVisibility: {
        ...current.sidebarVisibility,
        [role]: { ...(current.sidebarVisibility[role] || {}), [key]: isVisible },
      },
    }));
  };

  const saveControls = async () => {
    setSavingControls(true);
    try {
      const { data } = await api.put('/system/access-controls', accessControls);
      setAccessControls(data.accessControls);
      await refreshAccessControls();
      onNotify('success', t('System modules and sidebar visibility saved.'));
    } catch (error) {
      onNotify('error', t(error.response?.data?.error || 'Failed to save system access controls.'));
    } finally {
      setSavingControls(false);
    }
  };

  const toggleLockdown = async () => {
    const closing = !systemStatus.isSystemClosed;
    if (closing && !closureReason) {
      onNotify('error', 'Choose or enter a closure reason before closing the system.');
      return;
    }
    if (closing && !window.confirm(
      'Close the entire system for all non-admin users? They will be unable to use the portal until an administrator reopens it.'
    )) return;

    setSavingLockdown(true);
    try {
      await api.post('/system/lockdown', {
        isSystemClosed: closing,
        closureReason,
      });
      if (await refreshSystemStatus()) {
        onNotify('success', closing ? 'System closed for maintenance.' : 'System reopened successfully.');
      } else {
        onNotify('error', 'System status changed, but could not be refreshed.');
      }
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to update system status.');
    } finally {
      setSavingLockdown(false);
    }
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">System Status, RBAC &amp; Access Controls</h1>
        <p className="mt-1 text-sm text-slate-600">Manage system availability, portal modules, and role sidebar access.</p>
      </header>

      <section className={cardClass}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Global System Lockdown</h2>
            <p className="mt-1 text-sm text-slate-600">Non-admin API activity and portal access are blocked while closed.</p>
          </div>
          <StatusPill open={!systemStatus.isSystemClosed} />
        </div>

        <div className="mt-5 max-w-2xl">
          <div>
            <label htmlFor="closure-reason-choice" className="mb-1.5 block text-sm font-semibold text-slate-700">Closure reason</label>
            <select
              id="closure-reason-choice"
              value={closureChoice}
              onChange={(event) => {
                setClosureChoiceOverride(event.target.value);
              }}
              className={inputClass}
            >
              {REASON_OPTIONS.map((reason) => <option key={reason}>{reason}</option>)}
              <option>Other (Custom Reason)</option>
            </select>
            {closureChoice === 'Other (Custom Reason)' && (
              <textarea
                aria-label="Custom closure reason"
                maxLength={1000}
                rows={3}
                value={customReason}
                onChange={(event) => {
                  setCustomReasonOverride(event.target.value);
                }}
                placeholder="Describe the reason for closing the system"
                className={`${inputClass} mt-3`}
              />
            )}
          </div>
        </div>

        {systemStatus.isSystemClosed && (
          <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
            <strong>Current closure reason:</strong> {systemStatus.reason}
          </p>
        )}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <p className="text-sm text-slate-500">
            {systemStatus.isSystemClosed ? 'Admin access remains available so the system can be reopened.' : 'Closing requires confirmation and a reason.'}
          </p>
          <button
            type="button"
            onClick={toggleLockdown}
            disabled={savingLockdown}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 ${
              systemStatus.isSystemClosed ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-rose-700 hover:bg-rose-800'
            }`}
          >
            {systemStatus.isSystemClosed ? <UnlockKeyhole size={17} /> : <LockKeyhole size={17} />}
            {savingLockdown ? 'Updating…' : systemStatus.isSystemClosed ? 'Reopen System' : 'Close Entire System'}
          </button>
        </div>
      </section>

      <section className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Portal Module Availability</h2>
            <p className="mt-1 text-sm text-slate-600">Closed modules are hidden and direct routes are blocked for non-admin users.</p>
          </div>
          <button
            type="button"
            aria-expanded={moduleAvailabilityOpen}
            aria-controls="portal-module-controls"
            onClick={() => setModuleAvailabilityOpen((open) => !open)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            {moduleAvailabilityOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            {moduleAvailabilityOpen ? 'Hide Module Controls' : 'Manage Modules'}
          </button>
        </div>
        {moduleAvailabilityOpen && (
          <div id="portal-module-controls">
            {loadingControls ? (
              <p role="status" className="mt-4 text-sm text-slate-500">Loading system access controls…</p>
            ) : (
              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {moduleKeys.map((key) => {
                  const isOpen = accessControls.modules[key] !== false;
                  return (
                    <div key={key} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-800">{getControlLabel(key)}</p>
                        <StatusPill open={isOpen} />
                      </div>
                      <button
                        type="button"
                        aria-label={t(isOpen ? 'Close {{module}}' : 'Open {{module}}', {
                          module: getControlLabel(key),
                        })}
                        onClick={() => updateModule(key, !isOpen)}
                        className={`rounded-lg p-2 ${isOpen ? 'text-rose-700 hover:bg-rose-50' : 'text-emerald-700 hover:bg-emerald-50'}`}
                      >
                        {isOpen ? <Power size={18} /> : <CheckCircle2 size={18} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            <button type="button" onClick={saveControls} disabled={loadingControls || savingControls} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50">
              <Save size={16} /> {savingControls ? t('Saving…') : t('Save Access Controls')}
            </button>
          </div>
        )}
      </section>

      <section className={cardClass}>
        <div className="mb-5">
          <h2 className="text-lg font-bold text-slate-900">{t('RBAC Sidebar Visibility')}</h2>
          <p className="mt-1 text-sm text-slate-600">{t('Control which navigation items are rendered for each role. Admin lockdown access cannot be hidden.')}</p>
          {!loadingControls && (
            <div role="tablist" aria-label={t('Sidebar visibility by role')} className="mt-4 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
              {roles.map((role) => {
                const isSelected = role === activeRole;
                return (
                  <button
                    key={role}
                    id={`role-tab-${role}`}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-controls="role-visibility-panel"
                    onClick={() => setSelectedRole(role)}
                    className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                      isSelected
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {getRoleLabel(role)}
                    <span className={`rounded-full px-1.5 py-0.5 text-xs ${
                      isSelected ? 'bg-white/15 text-white' : 'bg-white text-slate-600'
                    }`}>
                      {visibleItemsCount(role)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {loadingControls ? (
          <p role="status" className="text-sm text-slate-500">{t('Loading role visibility…')}</p>
        ) : (
          <div
            id="role-visibility-panel"
            role="tabpanel"
            aria-labelledby={`role-tab-${activeRole}`}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
          >
            {selectedRoleItems.map(([key, isVisible]) => {
              const locked = activeRole === 'admin' && key === 'system_lockdown';
              const itemLabel = getControlLabel(key);
              const activeRoleLabel = getRoleLabel(activeRole);
              return (
                <div key={key} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-4 py-3">
                  <span className="text-sm text-slate-700">{itemLabel}</span>
                  <button
                    type="button"
                    disabled={locked}
                    aria-label={t(isVisible ? 'Hide {{item}} for {{role}}' : 'Show {{item}} for {{role}}', {
                      item: itemLabel,
                      role: activeRoleLabel,
                    })}
                    onClick={() => updateRoleItem(activeRole, key, !isVisible)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                      isVisible ? 'text-emerald-700 hover:bg-emerald-50' : 'text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    {isVisible ? <Eye size={14} /> : <EyeOff size={14} />}
                    {t(isVisible ? 'Hide' : 'Show')}
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <button type="button" onClick={saveControls} disabled={loadingControls || savingControls} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50">
          <Save size={16} /> {savingControls ? t('Saving…') : t('Save Access Controls')}
        </button>
      </section>

      <DataResetPanel allowedTargets={ADMIN_DATA_RESET_TARGETS} onRefresh={onRefresh} />
    </div>
  );
}
