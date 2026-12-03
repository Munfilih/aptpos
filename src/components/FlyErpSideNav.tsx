import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Barcode,
  BookOpen,
  ChevronDown,
  Clock,
  FileText,
  Files,
  Landmark,
  Package,
  Plane,
  QrCode,
  Receipt,
  RotateCcw,
  Settings,
  ShoppingBag,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import type { AppScreenMode } from '../types/pos';
import type { NavTab } from './TopBar';

type AccountsSubtab =
  | 'overview'
  | 'chart-of-accounts'
  | 'ledger'
  | 'opening-balance'
  | 'customers'
  | 'vendors';

interface FlyErpSideNavProps {
  isOpen: boolean;
  variant?: 'flyerp' | 'icons';
  appScreenMode?: AppScreenMode;
  activeTab: NavTab;
  accountsSubtab: AccountsSubtab;
  hasPermission: (tab: NavTab) => boolean;
  onSelectTab: (tab: NavTab) => void;
  onSelectAccountsSubtab: (subtab: AccountsSubtab) => void;
  onOpenLedger: () => void;
  onOpenCashbook: () => void;
  onCloseMobile?: () => void;
}

interface SideNavEntry {
  id: string;
  label: string;
  labelAr: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  tab: NavTab;
  accountsSubtab?: AccountsSubtab;
  action?: 'open-cashbook' | 'open-ledger';
}

interface SideNavGroup {
  id: string;
  label: string;
  labelAr: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  items: SideNavEntry[];
}

export const FlyErpSideNav: React.FC<FlyErpSideNavProps> = ({
  isOpen,
  variant = 'flyerp',
  appScreenMode = 'flyerp',
  activeTab,
  accountsSubtab,
  hasPermission,
  onSelectTab,
  onSelectAccountsSubtab,
  onOpenLedger,
  onOpenCashbook,
  onCloseMobile,
}) => {
  const { language, isRtl } = useLanguage();
  const [flyoutGroupId, setFlyoutGroupId] = useState<string | null>(null);
  const isFlyErp = appScreenMode === 'flyerp';
  const isErp = appScreenMode === 'erp';
  const isIconRail = variant === 'icons';

  useEffect(() => {
    if (!isIconRail || !flyoutGroupId) return;
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-icon-rail-nav]')) return;
      setFlyoutGroupId(null);
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [flyoutGroupId, isIconRail]);

  const groups: SideNavGroup[] = [
    {
      id: 'sales',
      label: 'Sales',
      labelAr: 'المبيعات',
      icon: isFlyErp ? Plane : ShoppingBag,
      items: [
        {
          id: isFlyErp || isErp ? 'sales-entry' : 'register',
          label: isFlyErp ? 'Sales Invoice' : isErp ? 'Sales Entry' : 'Counter',
          labelAr: isFlyErp ? 'فاتورة المبيعات' : isErp ? 'إدخال المبيعات' : 'نقطة البيع',
          icon: isFlyErp ? Plane : ShoppingBag,
          tab: isFlyErp || isErp ? 'sales-entry' : 'register',
        },
        {
          id: 'sales',
          label: 'Sales History',
          labelAr: 'سجل المبيعات',
          icon: Receipt,
          tab: 'sales',
        },
        {
          id: 'return-register',
          label: 'Sales Return',
          labelAr: 'مرتجع مبيعات',
          icon: RotateCcw,
          tab: 'return-register',
        },
        {
          id: 'return-history',
          label: 'Sales Return History',
          labelAr: 'سجل مرتجعات المبيعات',
          icon: RotateCcw,
          tab: 'return-history',
        },
      ],
    },
    {
      id: 'purchase',
      label: 'Purchase',
      labelAr: 'المشتريات',
      icon: FileText,
      items: [
        {
          id: 'purchases',
          label: 'Purchase',
          labelAr: 'المشتريات',
          icon: FileText,
          tab: 'purchases',
        },
        {
          id: 'purchase-history',
          label: 'Purchase History',
          labelAr: 'سجل المشتريات',
          icon: FileText,
          tab: 'purchase-history',
        },
        {
          id: 'purchase-return-register',
          label: 'Purchase Return',
          labelAr: 'مرتجع مشتريات',
          icon: RotateCcw,
          tab: 'purchase-return-register',
        },
        {
          id: 'purchase-return-history',
          label: 'Purchase Return History',
          labelAr: 'سجل مرتجعات المشتريات',
          icon: RotateCcw,
          tab: 'purchase-return-history',
        },
      ],
    },
    {
      id: 'services',
      label: isFlyErp ? 'Services & Catalog' : 'Inventory & Barcode',
      labelAr: isFlyErp ? 'الخدمات والباركود' : 'المخزون والباركود',
      icon: Package,
      items: [
        {
          id: 'inventory',
          label: isFlyErp ? 'Services' : 'Inventory',
          labelAr: isFlyErp ? 'الخدمات' : 'المخزون',
          icon: Package,
          tab: 'inventory',
        },
        {
          id: 'barcode-print',
          label: 'Barcode Printing',
          labelAr: 'طباعة الباركود',
          icon: Barcode,
          tab: 'barcode-print',
        },
      ],
    },
    {
      id: 'accounts',
      label: 'Accounts & Banking',
      labelAr: 'الحسابات والبنوك',
      icon: Wallet,
      items: [
        {
          id: 'accounts-overview',
          label: 'Accounts Overview',
          labelAr: 'نظرة عامة للحسابات',
          icon: Wallet,
          tab: 'accounts',
          accountsSubtab: 'overview',
        },
        {
          id: 'chart-of-accounts',
          label: 'Chart of Accounts',
          labelAr: 'دليل الحسابات',
          icon: FileText,
          tab: 'accounts',
          accountsSubtab: 'chart-of-accounts',
        },
        {
          id: 'accounts-ledger',
          label: 'Ledger',
          labelAr: 'دفتر الأستاذ',
          icon: BookOpen,
          tab: 'accounts',
          accountsSubtab: 'ledger',
        },
        {
          id: 'opening-balance',
          label: 'Opening Balance',
          labelAr: 'الرصيد الافتتاحي',
          icon: FileText,
          tab: 'accounts',
          accountsSubtab: 'opening-balance',
        },
        {
          id: 'customers',
          label: 'Customers',
          labelAr: 'العملاء',
          icon: Users,
          tab: 'customers',
          accountsSubtab: 'customers',
        },
        {
          id: 'vendors',
          label: 'Vendors',
          labelAr: 'الموردون',
          icon: Users,
          tab: 'vendors',
          accountsSubtab: 'vendors',
        },
        {
          id: 'cashbook',
          label: 'Payment & Receipts',
          labelAr: 'المدفوعات والمقبوضات',
          icon: Wallet,
          tab: 'accounts',
          action: 'open-cashbook',
        },
        {
          id: 'banking',
          label: 'Banking',
          labelAr: 'الخدمات المصرفية',
          icon: Landmark,
          tab: 'banking',
        },
      ],
    },
    {
      id: 'ledger-standalone',
      label: 'Ledger',
      labelAr: 'دفتر الأستاذ',
      icon: BookOpen,
      items: [
        {
          id: 'ledger-tab',
          label: 'Ledger',
          labelAr: 'دفتر الأستاذ',
          icon: BookOpen,
          tab: 'ledger',
        },
      ],
    },
    {
      id: 'cashbook-standalone',
      label: 'Payment & Receipts',
      labelAr: 'المدفوعات والمقبوضات',
      icon: Wallet,
      items: [
        {
          id: 'cashbook-modal',
          label: 'Payment & Receipts',
          labelAr: 'المدفوعات والمقبوضات',
          icon: Wallet,
          tab: 'accounts',
          action: 'open-cashbook',
        },
      ],
    },
    {
      id: 'reports',
      label: 'Reports',
      labelAr: 'التقارير',
      icon: BarChart3,
      items: [
        {
          id: 'reports',
          label: 'Reports',
          labelAr: 'التقارير',
          icon: BarChart3,
          tab: 'reports',
        },
        {
          id: 'ledger',
          label: 'Account Ledger',
          labelAr: 'كشف دفتر الحسابات',
          icon: BookOpen,
          tab: 'reports',
          action: 'open-ledger',
        },
      ],
    },
    {
      id: 'system',
      label: 'Operations & System',
      labelAr: 'العمليات والنظام',
      icon: Settings,
      items: [
        {
          id: 'shift',
          label: 'Shift',
          labelAr: 'الوردية',
          icon: Clock,
          tab: 'shift',
        },
        {
          id: 'files',
          label: 'Files',
          labelAr: 'الملفات',
          icon: Files,
          tab: 'files',
        },
        {
          id: 'zatca',
          label: 'E-Invoicing',
          labelAr: 'الفوترة الإلكترونية',
          icon: QrCode,
          tab: 'zatca',
        },
        {
          id: 'settings',
          label: 'Settings',
          labelAr: 'الإعدادات',
          icon: Settings,
          tab: 'settings',
        },
      ],
    },
  ];

  const visibleGroups = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => hasPermission(item.tab)),
    }))
    .filter((group) => group.items.length > 0);

  const isEntryActive = (entry: SideNavEntry): boolean => {
    if (entry.action === 'open-cashbook' || entry.action === 'open-ledger') return false;
    if (entry.accountsSubtab) {
      if (entry.tab === 'customers') return activeTab === 'customers';
      if (entry.tab === 'vendors') return activeTab === 'vendors';
      return activeTab === 'accounts' && accountsSubtab === entry.accountsSubtab;
    }
    return activeTab === entry.tab;
  };

  const activeGroupId =
    visibleGroups.find((g) => g.items.some((item) => isEntryActive(item)))?.id || 'sales';
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    [activeGroupId]: true,
  });

  useEffect(() => {
    setExpandedGroups((prev) => (prev[activeGroupId] ? prev : { ...prev, [activeGroupId]: true }));
  }, [activeGroupId]);

  if (!isOpen) {
    return null;
  }

  const toggleGroup = (group: SideNavGroup) => {
    if (group.items.length === 1) {
      handleSelect(group.items[0]);
      return;
    }
    setExpandedGroups((prev) => ({
      ...prev,
      [group.id]: !prev[group.id],
    }));
  };

  const handleSelect = (entry: SideNavEntry) => {
    if (entry.action === 'open-cashbook') {
      onOpenCashbook();
    } else if (entry.action === 'open-ledger') {
      onOpenLedger();
    } else {
      if (entry.accountsSubtab) {
        onSelectAccountsSubtab(entry.accountsSubtab);
      }
      onSelectTab(entry.tab);
    }
    setFlyoutGroupId(null);
    onCloseMobile?.();
  };

  return (
    <>
      <div
        className="no-print fixed inset-x-0 bottom-0 top-14 z-30 bg-slate-950/35 xl:hidden"
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside
        data-icon-rail-nav={isIconRail ? 'true' : undefined}
        dir={isRtl ? 'rtl' : 'ltr'}
        aria-label={language === 'ar' ? 'التنقل الجانبي' : 'Side navigation'}
        className={`no-print fixed inset-y-0 start-0 top-14 z-40 flex shrink-0 flex-col border-e border-slate-200 bg-white shadow-xl xl:static xl:inset-auto xl:top-auto xl:z-20 xl:shadow-none ${
          isIconRail ? 'w-60 xl:w-[104px]' : 'w-60'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5 xl:hidden">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
            {language === 'ar' ? 'القائمة' : 'Navigation'}
          </span>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            aria-label={language === 'ar' ? 'إغلاق القائمة' : 'Close navigation'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className={`min-h-0 flex-1 space-y-1.5 py-3 ${isIconRail ? 'overflow-y-auto xl:overflow-visible px-2.5 xl:px-2' : 'overflow-y-auto px-2.5'}`}>
          {visibleGroups.map((group) => {
            const GroupIcon = group.icon;
            const hasActiveChild = group.items.some((item) => isEntryActive(item));
            const isExpanded = Boolean(expandedGroups[group.id]);
            const isFlyoutOpen = isIconRail && flyoutGroupId === group.id;
            const groupLabel = language === 'ar' ? group.labelAr : group.label;

            return (
              <div key={group.id} className="relative rounded-xl border border-transparent">
                <button
                  type="button"
                  title={groupLabel}
                  onClick={() => {
                    if (isIconRail && typeof window !== 'undefined' && window.innerWidth >= 1280) {
                      if (group.items.length === 1) {
                        handleSelect(group.items[0]);
                      } else {
                        setFlyoutGroupId((cur) => (cur === group.id ? null : group.id));
                      }
                      return;
                    }
                    toggleGroup(group);
                  }}
                  aria-expanded={group.items.length > 1 ? (isIconRail ? isFlyoutOpen : isExpanded) : undefined}
                  className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-bold transition-colors ${
                    isIconRail
                      ? 'justify-between text-start xl:flex-col xl:justify-center xl:gap-1 xl:px-1.5 xl:py-2 xl:text-center'
                      : 'justify-between text-start'
                  } ${
                    hasActiveChild || isFlyoutOpen
                      ? 'bg-emerald-50/90 text-emerald-900'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span
                    className={`flex min-w-0 items-center gap-2.5 ${
                      isIconRail ? 'xl:flex-col xl:gap-1' : ''
                    }`}
                  >
                    <span
                      className={`flex shrink-0 items-center justify-center rounded-lg ${
                        isIconRail ? 'h-7 w-7 xl:h-9 xl:w-9' : 'h-7 w-7'
                      } ${
                        hasActiveChild
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <GroupIcon className={isIconRail ? 'h-4 w-4 xl:h-5 xl:w-5' : 'h-4 w-4'} strokeWidth={2} />
                    </span>
                    <span
                      className={
                        isIconRail
                          ? 'truncate xl:whitespace-normal xl:text-[11px] xl:font-semibold xl:leading-tight'
                          : 'truncate'
                      }
                    >
                      {groupLabel}
                    </span>
                  </span>
                  {group.items.length > 1 && (
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
                        isIconRail ? 'xl:hidden ' : ''
                      }${isExpanded ? 'rotate-180 text-slate-600' : ''}`}
                    />
                  )}
                </button>

                {group.items.length > 1 && isFlyoutOpen && (
                  <div className="hidden xl:block absolute start-full top-0 z-50 ms-2 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                    <div className="border-b border-slate-100 px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {groupLabel}
                    </div>
                    <div className="mt-1 space-y-0.5">
                      {group.items.map((entry) => {
                        const Icon = entry.icon;
                        const active = isEntryActive(entry);
                        const label = language === 'ar' ? entry.labelAr : entry.label;
                        return (
                          <button
                            key={entry.id}
                            type="button"
                            onClick={() => handleSelect(entry)}
                            aria-current={active ? 'page' : undefined}
                            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-xs font-semibold transition-colors ${
                              active
                                ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                            }`}
                          >
                            <Icon
                              className={`h-3.5 w-3.5 shrink-0 ${
                                active ? 'text-emerald-700' : 'text-slate-400'
                              }`}
                              strokeWidth={2}
                            />
                            <span className="truncate">{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {group.items.length > 1 && isExpanded && (
                  <div className={`mt-1 ms-3.5 space-y-0.5 border-s border-slate-200 ps-2.5 pb-1 ${isIconRail ? 'xl:hidden' : ''}`}>
                    {group.items.map((entry) => {
                      const Icon = entry.icon;
                      const active = isEntryActive(entry);
                      const label = language === 'ar' ? entry.labelAr : entry.label;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => handleSelect(entry)}
                          aria-current={active ? 'page' : undefined}
                          className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-xs font-semibold transition-colors ${
                            active
                              ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          <Icon
                            className={`h-3.5 w-3.5 shrink-0 ${
                              active ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                            strokeWidth={2}
                          />
                          <span className="truncate">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </aside>
    </>
  );
};
