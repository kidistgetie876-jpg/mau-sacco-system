import { useState } from 'react';
import {
  Activity,
  Archive,
  Banknote,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  FileCheck2,
  FileClock,
  FileSpreadsheet,
  HardDriveDownload,
  Landmark,
  LayoutDashboard,
  PiggyBank,
  Receipt,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useLanguage } from '../i18n/useLanguage';
import { useSystemStatus } from '../contexts/SystemStatusContext';
import sidebarRegistry from '../navigation/sidebarRegistry.json';

const ICONS = {
  Activity,
  Archive,
  Banknote,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  FileCheck2,
  FileClock,
  FileSpreadsheet,
  HardDriveDownload,
  Landmark,
  LayoutDashboard,
  PiggyBank,
  Receipt,
  Settings,
  ShieldCheck,
  Users,
};

export default function Sidebar({ user, activeTab, setActiveTab, isOpen, onClose }) {
  const { t } = useLanguage();
  const { systemStatus, accessControls } = useSystemStatus();
  const isAdmin = user.role === 'admin';
  const isNonAdminClosed = systemStatus.isSystemClosed && !isAdmin;
  const visibleItems = sidebarRegistry.items
    .filter(({ key, roles }) => (
      roles.includes(user.role) &&
      (isAdmin || accessControls.modules?.[key] !== false) &&
      (
        accessControls.sidebarVisibility?.[user.role]?.[key] !== false ||
        (isAdmin && key === 'system_lockdown')
      )
    ))
    .map((item) => ({
      ...item,
      label: t(item.roleLabels?.[user.role] || item.label),
      icon: ICONS[item.icon] || LayoutDashboard,
    }));
  const standaloneItems = visibleItems.filter((item) => !item.group);
  const groups = sidebarRegistry.groups
    .map((group) => ({
      ...group,
      label: t(group.label),
      icon: ICONS[group.icon] || Settings,
      items: visibleItems.filter((item) => item.group === group.id),
    }))
    .filter((group) => group.items.length > 0);

  const activeGroup = groups.find((group) => group.items.some((item) => item.key === activeTab));
  const [expandedGroups, setExpandedGroups] = useState(() => (
    activeGroup ? { [activeGroup.id]: true } : {}
  ));

  if (isNonAdminClosed) return null;

  const handleSelect = (tab) => {
    const group = groups.find((entry) => entry.items.some((item) => item.key === tab));
    if (group) {
      setExpandedGroups((current) => ({ ...current, [group.id]: true }));
    }
    setActiveTab(tab);
    onClose();
  };

  const navClass = (isActive) =>
    `w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer ${
      isActive
        ? 'bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-100 shadow-sm'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
    }`;

  return (
    <>
      {isOpen && (
        <div onClick={onClose} className="fixed inset-0 bg-black/40 z-20 lg:hidden" />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-30 h-dvh max-h-dvh w-64 overflow-hidden border-r border-slate-200 bg-white text-slate-800 flex flex-col p-4 shadow-sm shrink-0 transform transition-transform duration-200 lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-4 flex shrink-0 items-start justify-between border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-lg font-bold tracking-wide text-slate-900">MAU SACCO</h2>
            <span className="inline-block mt-1 px-2 py-0.5 text-xs font-semibold rounded-full bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-100 uppercase">
              {t(user.role.replace('_', ' '))}
            </span>
          </div>
          <button onClick={onClose} className="lg:hidden rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer">
            <X size={20} />
          </button>
        </div>

        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pb-4 pr-1">
          {standaloneItems.map((item) => {
            const ItemIcon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelect(item.key)}
                className={navClass(activeTab === item.key)}
              >
                <ItemIcon size={18} /> {item.label}
              </button>
            );
          })}

          {groups.map((group) => {
            const GroupIcon = group.icon;
            const isExpanded = Boolean(expandedGroups[group.id]);
            const containsActiveTab = group.items.some((item) => item.key === activeTab);

            return (
              <section key={group.id}>
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-controls={`sidebar-group-${group.id}`}
                  onClick={() => setExpandedGroups((current) => ({ ...current, [group.id]: !isExpanded }))}
                  className={`${navClass(containsActiveTab)} justify-between`}
                >
                  <span className="flex items-center gap-3">
                    <GroupIcon size={18} />
                    {group.label}
                  </span>
                  <ChevronRight
                    size={16}
                    className={`shrink-0 transition-transform duration-200 ${isExpanded ? 'rotate-90' : ''}`}
                  />
                </button>
                <div
                  id={`sidebar-group-${group.id}`}
                  aria-hidden={!isExpanded}
                  inert={!isExpanded}
                  className={`grid transition-[grid-template-rows,opacity] duration-200 ease-in-out ${
                    isExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="min-h-0 overflow-hidden">
                    <div className="ml-4 mt-1 space-y-1 border-l border-slate-200 pl-2">
                      {group.items.map((item) => {
                        const ItemIcon = item.icon;
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => handleSelect(item.key)}
                            className={navClass(activeTab === item.key)}
                          >
                            <ItemIcon size={17} />
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
