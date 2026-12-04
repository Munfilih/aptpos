import React, { useEffect, useState } from 'react';
import { BookOpen, ChevronDown, Landmark, Scale, Users, Wallet } from 'lucide-react';
import type { NavTab } from './TopBar';

type AccountsSubtab =
  | 'overview'
  | 'chart-of-accounts'
  | 'ledger'
  | 'opening-balance'
  | 'customers'
  | 'vendors';

interface AccountsNavigationProps {
  isRtl: boolean;
  effectiveTab: NavTab;
  accountsSubtab: AccountsSubtab;
  hasPermission: (tab: NavTab) => boolean;
  onSelect: (tab: NavTab, subtab: AccountsSubtab) => void;
  onOpenCashbook: () => void;
  children: React.ReactNode;
}

interface AccountsNavItem {
  subtab: AccountsSubtab;
  tab: NavTab;
  label: string;
  labelAr: string;
  description: string;
  descriptionAr: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface AccountsNavGroup {
  id: string;
  label: string;
  labelAr: string;
  icon: React.ComponentType<{ className?: string }>;
  items: AccountsNavItem[];
}

const ACCOUNTS_GROUPS: AccountsNavGroup[] = [
  {
    id: 'accounting',
    label: 'Accounting',
    labelAr: 'المحاسبة',
    icon: Landmark,
    items: [
      {
        subtab: 'overview',
        tab: 'accounts',
        label: 'Overview',
        labelAr: 'نظرة عامة',
        description: 'Balances, cashbook & financial summary',
        descriptionAr: 'الأرصدة وحركة النقدية والملخص المالي',
        icon: Landmark,
      },
      {
        subtab: 'chart-of-accounts',
        tab: 'accounts',
        label: 'Chart of Accounts',
        labelAr: 'دليل الحسابات',
        description: 'Account groups, codes & categories',
        descriptionAr: 'شجرة الحسابات والأكواد والتصنيفات',
        icon: BookOpen,
      },
    ],
  },
  {
    id: 'ledgers',
    label: 'Ledgers & Balances',
    labelAr: 'الدفاتر والأرصدة',
    icon: Scale,
    items: [
      {
        subtab: 'ledger',
        tab: 'accounts',
        label: 'Ledger',
        labelAr: 'دفتر الأستاذ',
        description: 'Customer, vendor & account statements',
        descriptionAr: 'كشوف حساب العملاء والموردين والحسابات',
        icon: BookOpen,
      },
      {
        subtab: 'opening-balance',
        tab: 'accounts',
        label: 'Opening Balance',
        labelAr: 'الرصيد الافتتاحي',
        description: 'Set initial account & party balances',
        descriptionAr: 'تعيين الأرصدة الافتتاحية للحسابات والأطراف',
        icon: Scale,
      },
    ],
  },
  {
    id: 'parties',
    label: 'Parties',
    labelAr: 'الأطراف',
    icon: Users,
    items: [
      {
        subtab: 'customers',
        tab: 'customers',
        label: 'Customers',
        labelAr: 'العملاء',
        description: 'Customer profiles, VAT & credit',
        descriptionAr: 'بيانات العملاء والرقم الضريبي والائتمان',
        icon: Users,
      },
      {
        subtab: 'vendors',
        tab: 'vendors',
        label: 'Vendors',
        labelAr: 'الموردون',
        description: 'Supplier directory & payable balances',
        descriptionAr: 'دليل الموردين والأرصدة المستحقة',
        icon: Users,
      },
    ],
  },
];

export const AccountsNavigation: React.FC<AccountsNavigationProps> = ({
  isRtl,
  effectiveTab,
  accountsSubtab,
  hasPermission,
  onSelect,
  onOpenCashbook,
  children,
}) => {
  const visibleGroups = ACCOUNTS_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => hasPermission(item.tab)),
  })).filter((group) => group.items.length > 0);

  const isItemActive = (item: AccountsNavItem) =>
    item.subtab === 'customers'
      ? effectiveTab === 'customers'
      : item.subtab === 'vendors'
        ? effectiveTab === 'vendors'
        : effectiveTab === 'accounts' && accountsSubtab === item.subtab;

  const activeGroupId =
    visibleGroups.find((group) => group.items.some(isItemActive))?.id ??
    visibleGroups[0]?.id ??
    'accounting';

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    [activeGroupId]: true,
  });

  useEffect(() => {
    setExpandedGroups({ [activeGroupId]: true });
  }, [activeGroupId]);

  const toggleGroup = (groupId: string) => {
    const willExpand = !expandedGroups[groupId];
    setExpandedGroups(willExpand ? { [groupId]: true } : {});
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="settings-view flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden lg:flex-row"
    >
      <aside
        aria-label={isRtl ? 'أقسام الحسابات' : 'Accounts directory'}
        className="no-print hidden w-64 shrink-0 flex-col border-e border-slate-200 bg-slate-50/90 lg:flex"
      >
        <div className="border-b border-slate-200 px-4 py-3.5">
          <h1 className="text-sm font-extrabold tracking-tight text-slate-900">
            {isRtl ? 'الحسابات والأطراف' : 'Accounts & Parties'}
          </h1>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {isRtl
              ? 'إدارة الحسابات والدفاتر والعملاء والموردين'
              : 'Chart of accounts, ledgers, customers & vendors'}
          </p>
        </div>

        <nav className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3" role="tablist">
          {visibleGroups.map((group) => {
            const GroupIcon = group.icon;
            const isExpanded = Boolean(expandedGroups[group.id]);
            const hasActive = group.id === activeGroupId;
            return (
              <div key={group.id} className="rounded-xl border border-transparent">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={isExpanded}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-bold transition-colors ${
                    hasActive
                      ? 'bg-blue-50/90 text-blue-900'
                      : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                        hasActive
                          ? 'bg-blue-700 text-white'
                          : 'bg-white text-slate-600 ring-1 ring-slate-200'
                      }`}
                    >
                      <GroupIcon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="truncate">{isRtl ? group.labelAr : group.label}</span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
                      isExpanded ? 'rotate-180 text-slate-600' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {isExpanded && (
                  <div className="mt-1 ms-3.5 space-y-0.5 border-s border-slate-200 ps-2.5 pb-1">
                    {group.items.map((item) => {
                      const ItemIcon = item.icon;
                      const active = isItemActive(item);
                      return (
                        <button
                          key={item.subtab}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => onSelect(item.tab, item.subtab)}
                          className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-start transition ${
                            active
                              ? 'border border-blue-200 bg-white text-blue-700 shadow-xs'
                              : 'border border-transparent text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                          }`}
                        >
                          <ItemIcon
                            className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                              active ? 'text-blue-700' : 'text-slate-400'
                            }`}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-semibold">
                              {isRtl ? item.labelAr : item.label}
                            </span>
                            <span className="block truncate text-[10px] text-slate-500">
                              {isRtl ? item.descriptionAr : item.description}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3">
          <button
            type="button"
            onClick={onOpenCashbook}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-blue-800"
          >
            <Wallet className="h-4 w-4 shrink-0" />
            <span>{isRtl ? 'المدفوعات والمقبوضات' : 'Payment & Receipts'}</span>
          </button>
        </div>
      </aside>

      {/* Mobile / Tablet Compact Groupwise Selector */}
      <nav
        aria-label={isRtl ? 'أقسام الحسابات' : 'Accounts sections'}
        role="tablist"
        className="no-print space-y-1.5 border-b border-slate-200 bg-slate-50 px-3 py-2 lg:hidden"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
            {visibleGroups.map((group) => {
              const isExpanded = Boolean(expandedGroups[group.id]);
              const hasActive = group.id === activeGroupId;
              return (
                <button
                  key={group.id}
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => toggleGroup(group.id)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                    isExpanded || hasActive
                      ? 'bg-blue-700 text-white shadow-xs'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span>{isRtl ? group.labelAr : group.label}</span>
                  <ChevronDown
                    className={`h-3 w-3 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onOpenCashbook}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-800"
          >
            <Wallet className="h-3 w-3" />
            <span>{isRtl ? 'النقدية' : 'Cashbook'}</span>
          </button>
        </div>
        {visibleGroups.some((group) => expandedGroups[group.id]) && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {visibleGroups
              .filter((group) => expandedGroups[group.id])
              .flatMap((group) => group.items)
              .map((item) => {
                const ItemIcon = item.icon;
                const active = isItemActive(item);
                return (
                  <button
                    key={item.subtab}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onSelect(item.tab, item.subtab)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-white text-blue-700 shadow-xs ring-1 ring-blue-200'
                        : 'text-slate-600 hover:bg-slate-200/60'
                    }`}
                  >
                    <ItemIcon className="h-3.5 w-3.5 shrink-0" />
                    <span>{isRtl ? item.labelAr : item.label}</span>
                  </button>
                );
              })}
          </div>
        )}
      </nav>

      <div className="settings-content-scroll min-h-0 min-w-0 flex-1 overflow-y-auto">
        {children}
      </div>
    </div>
  );
};
