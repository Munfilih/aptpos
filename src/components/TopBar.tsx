import React, { useEffect, useState } from 'react';
import {
  ChevronRight,
  Search,
  Menu,
  ShoppingBag,
  Package,
  FileText,
  Users,
  Receipt,
  Wallet,
  Settings as SettingsIcon,
  LogOut,
  RotateCcw,
  BarChart3,
  Barcode,
  Files,
  QrCode,
  Landmark,
  BookOpen,
  Plus,
  X,
  Grid2x2,
  LayoutGrid,
  LayoutList,
  SlidersHorizontal,
  Star,
  Scale,
  BadgeCheck,
  AlertTriangle,
  UtensilsCrossed,
  ClipboardList,
} from 'lucide-react';
import { APP_COMPONENTS } from '../types/pos';
import type { AppComponentId, AppMenuType, AppScreenMode, SettingsSectionId, UserSession } from '../types/pos';
import type { ErpTicketTabSummary } from '../utils/erpTickets';
import { useLanguage } from '../i18n/LanguageContext';
import { SettingsSectionTabs } from './SettingsView';
import { LauncherAppArt } from './LauncherAppArt';
import { LauncherCustomizeModal } from './LauncherCustomizeModal';
import {
  loadLauncherConfig,
  saveLauncherConfig,
  type LauncherUserConfig,
} from '../utils/launcherConfig';
import type { ReportTab } from './ReportsView';
import { hasAnyModuleAccess, hasModuleAction } from '../utils/permissions';

export type NavTab =
  | 'register'
  | 'tables'
  | 'orders-board'
  | 'sales-entry'
  | 'inventory'
  | 'barcode-print'
  | 'purchases'
  | 'purchase-history'
  | 'purchase-return-register'
  | 'purchase-return-history'
  | 'goods-receipt'
  | 'repacking'
  | 'scrap-buying'
  | 'customers'
  | 'vendors'
  | 'sales'
  | 'sales-orders'
  | 'sales-quotations'
  | 'return-register'
  | 'return-history'
  | 'accounts'
  | 'banking'
  | 'ledger'
  | 'reports'
  | 'shift'
  | 'settings'
  | 'zatca'
  | 'files'
  | 'warranty'
  | 'unavailable';

export interface LauncherSummaryData {
  currencySymbol: string;
  decimalPoints: number;
  storeName: string;
  storeNameAr?: string;
  todaySalesTotal: number;
  todaySalesCount: number;
  todayCashSales: number;
  todayCardSales: number;
  totalSalesTotal: number;
  totalSalesCount: number;
  draftSalesCount: number;
  pendingReceivables: number;
  totalVatCollected: number;
  todayPurchasesTotal: number;
  todayPurchasesCount: number;
  totalPurchasesTotal: number;
  totalPurchasesCount: number;
  pendingPayables: number;
  totalProducts: number;
  lowStockCount: number;
  outOfStockCount: number;
  stockValue: number;
  goodsReceiptCount?: number;
  goodsReceiptPendingCount?: number;
  repackingCount?: number;
  todayRepackingCount?: number;
  repackingTotalPacks?: number;
  scrapBuyingPendingCount?: number;
  scrapBuyingTotal?: number;
  scrapBuyingNetKg?: number;
  totalCustomers: number;
  totalVendors: number;
  salesReturnCount: number;
  salesReturnTotal: number;
  todaySalesReturnCount: number;
  purchaseReturnCount: number;
  purchaseReturnTotal: number;
  todayPurchaseReturnCount: number;
  salesOrderCount: number;
  salesOrderOpenCount: number;
  salesOrderTotal: number;
  salesQuotationCount: number;
  salesQuotationOpenCount: number;
  salesQuotationTotal: number;
  cashbookBalance: number;
  cashbookInTotal: number;
  cashbookOutTotal: number;
  cashbookEntriesCount: number;
  bankBalance: number;
  bankInTotal: number;
  bankOutTotal: number;
  bankTransactionsCount: number;
  bankAccountsCount: number;
  taxRate: number;
  eInvoiceEnabled: boolean;
  paperWidth: string;
  shiftMode: 'daily' | 'manual' | 'off';
}

interface TopBarProps {
  appName: string;
  appScreenMode: AppScreenMode;
  rposTicketWidth?: number;
  menuType?: AppMenuType;
  activeTab: NavTab;
  activeSettingsSection: SettingsSectionId;
  showSettingsComponent: boolean;
  isAppAdmin: boolean;
  onSelectTab: (tab: NavTab) => void;
  onSelectReport?: (report: ReportTab) => void;
  onSettingsSectionChange: (section: SettingsSectionId) => void;
  onSettingsComponentChange: (open: boolean) => void;
  settingsWorkspace: React.ReactNode;
  onSettingsLauncherChange: (open: boolean) => void;
  onLogout: () => void;
  onOpenCashbook: () => void;
  currentUser: UserSession | null;
  demoExpiresAt?: string;
  registeredSystem?: boolean;
  amcStartDate?: string | null;
  amcEndDate?: string | null;
  disabledAppComponents?: AppComponentId[];
  iconOnlyLauncher: boolean;
  launcherBackgroundDataUrl?: string;
  launcherSummary?: LauncherSummaryData;
  openLauncherOnMount?: boolean;
  onLauncherOpened?: () => void;
  sideNavOpen?: boolean;
  onToggleSideNav?: () => void;
  billingInvoiceType?: 'B2B' | 'B2C';
  billingInvoiceNumber?: string;
  enableTableManagement?: boolean;
  enableOrderManagement?: boolean;
  occupiedTablesCount?: number;
  activeRunningOrdersCount?: number;
  purchaseVoucherNumber?: string;
  purchaseVendor?: {
    name: string;
    taxNumber: string;
    pendingBalance: number;
    currencySymbol: string;
    partialCount: number;
  } | null;
  erpTickets?: ErpTicketTabSummary[];
  onSelectErpTicket?: (ticketId: string) => void;
  onAddErpTicket?: () => void;
  onCloseErpTicket?: (ticketId: string) => void;
}

interface TopNavLink {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  permission?: string;
}

interface TopNavGroup {
  id: 'parties';
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  children: Array<{
    id: NavTab;
    label: string;
    permission: string;
  }>;
}

type TopNavItem = TopNavLink | TopNavGroup;

type HubModuleId =
  | 'sales'
  | 'purchase'
  | 'inventory'
  | 'reports'
  | 'accounts'
  | 'settings'
  | 'files'
  | 'organization';

interface HubDestination {
  label: string;
  labelAr: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  tab?: NavTab;
  reportTab?: ReportTab;
  comingSoon?: boolean;
  action?: 'open-cashbook';
}

interface HubModule {
  id: HubModuleId;
  label: string;
  labelAr: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  tab?: NavTab;
  destinations: HubDestination[];
}

export const TopBar: React.FC<TopBarProps> = ({
  appName,
  appScreenMode,
  rposTicketWidth,
  menuType = 'launcher',
  activeTab,
  activeSettingsSection,
  showSettingsComponent,
  isAppAdmin,
  onSelectTab,
  onSelectReport,
  onSettingsSectionChange,
  onSettingsComponentChange,
  settingsWorkspace,
  onSettingsLauncherChange,
  onLogout,
  onOpenCashbook,
  currentUser,
  demoExpiresAt,
  registeredSystem = false,
  amcStartDate,
  amcEndDate,
  disabledAppComponents = [],
  iconOnlyLauncher,
  launcherBackgroundDataUrl,
  launcherSummary,
  openLauncherOnMount = false,
  onLauncherOpened,
  sideNavOpen = true,
  onToggleSideNav,
  billingInvoiceType = 'B2C',
  billingInvoiceNumber,
  enableTableManagement = false,
  enableOrderManagement = false,
  occupiedTablesCount = 0,
  activeRunningOrdersCount = 0,
  purchaseVoucherNumber,
  purchaseVendor,
  erpTickets,
  onSelectErpTicket,
  onAddErpTicket,
  onCloseErpTicket,
}) => {
  const { t, language, toggleLanguage } = useLanguage();
  const businessDisplayName =
    language === 'ar'
      ? launcherSummary?.storeNameAr?.trim() || launcherSummary?.storeName?.trim() || appName
      : launcherSummary?.storeName?.trim() || appName;
  const settingsSectionLabel: Record<SettingsSectionId, string> = {
    general: language === 'ar' ? 'عام' : 'General',
    rpos: language === 'ar' ? 'إعدادات RPOS' : 'RPOS Settings',
    business: language === 'ar' ? 'الأعمال' : 'Business',
    billing: language === 'ar' ? 'الفوترة' : 'Billing',
    'voucher-numbers': language === 'ar' ? 'أرقام الفواتير والسندات' : 'Voucher Numbers',
    zatca: language === 'ar' ? 'الفوترة الإلكترونية' : 'E-Invoicing',
    'zatca-settings': language === 'ar' ? 'إعدادات الفوترة الإلكترونية' : 'E-Invoice Settings',
    print: language === 'ar' ? 'الطباعة' : 'Print',
    customers: language === 'ar' ? 'العملاء' : 'Customers',
    payment: language === 'ar' ? 'الدفع' : 'Payment',
    users: t.secUsersPerms,
    database: t.secDatabase,
    network: language === 'ar' ? 'الشبكة والأجهزة' : 'Network & Terminals',
    registration: language === 'ar' ? 'التسجيل' : 'Registration',
    updates: language === 'ar' ? 'التحديثات' : 'Software Updates',
  };
  const [showLauncher, setShowLauncher] = useState(
    openLauncherOnMount && menuType !== 'sidebar-flyerp'
  );
  const [openNavigationGroup, setOpenNavigationGroup] = useState<HubModuleId | null>(null);
  const [launcherSearch, setLauncherSearch] = useState('');
  const [launcherConfig, setLauncherConfig] = useState<LauncherUserConfig>(() =>
    loadLauncherConfig(currentUser?.username)
  );
  const [customizeLauncherOpen, setCustomizeLauncherOpen] = useState(false);

  useEffect(() => {
    setLauncherConfig(loadLauncherConfig(currentUser?.username));
  }, [currentUser?.username]);

  const updateLauncherConfig = (next: LauncherUserConfig) => {
    setLauncherConfig(next);
    saveLauncherConfig(next, currentUser?.username);
  };
  const [demoSecondsRemaining, setDemoSecondsRemaining] = useState<number | null>(null);
  const [currentTime, setCurrentTime] = useState(Date.now());

  useEffect(() => {
    const interval = window.setInterval(() => setCurrentTime(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!demoExpiresAt) {
      setDemoSecondsRemaining(null);
      return;
    }

    const updateCountdown = () => {
      const expiry = Date.parse(demoExpiresAt);
      setDemoSecondsRemaining(
        Number.isFinite(expiry) ? Math.max(0, Math.ceil((expiry - Date.now()) / 1000)) : 0
      );
    };
    updateCountdown();
    const interval = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(interval);
  }, [demoExpiresAt]);

  const formatDemoCountdown = (seconds: number) => {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainingSeconds = seconds % 60;
    const time = [hours, minutes, remainingSeconds]
      .map((part) => String(part).padStart(2, '0'))
      .join(':');
    return days ? `${days}d ${time}` : time;
  };
  const getDaysUntilDate = (date: string | null | undefined): number | null => {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const [year, month, day] = date.split('-').map(Number);
    const target = new Date(Date.UTC(year, month - 1, day));
    if (
      target.getUTCFullYear() !== year ||
      target.getUTCMonth() !== month - 1 ||
      target.getUTCDate() !== day
    ) {
      return null;
    }
    const now = new Date(currentTime);
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target.getTime() - today) / 86_400_000);
  };
  const amcStartDays = getDaysUntilDate(amcStartDate);
  const amcExpiryDays = getDaysUntilDate(amcEndDate);
  const amcStatus = (() => {
    if (!registeredSystem || currentUser?.demoMode) return null;
    if (!amcStartDate || !amcEndDate || amcStartDays === null || amcExpiryDays === null) {
      return {
        label: language === 'ar' ? 'بدون AMC' : 'No AMC',
        className: 'border-red-200 bg-red-50 text-red-700',
      };
    }
    if (amcStartDays > 0) {
      return {
        label: language === 'ar'
          ? `يبدأ AMC خلال ${amcStartDays} يوم`
          : `AMC starts in ${amcStartDays} day${amcStartDays === 1 ? '' : 's'}`,
        className: 'border-sky-200 bg-sky-50 text-sky-700',
      };
    }
    if (amcExpiryDays < 0) {
      return {
        label: language === 'ar' ? 'انتهى AMC' : 'AMC expired',
        className: 'border-red-200 bg-red-50 text-red-700',
      };
    }
    if (amcExpiryDays <= 10) {
      return {
        label: amcExpiryDays === 0
          ? (language === 'ar' ? 'ينتهي AMC اليوم' : 'AMC expires today')
          : language === 'ar'
            ? `ينتهي AMC خلال ${amcExpiryDays} يوم`
            : `AMC expires in ${amcExpiryDays} day${amcExpiryDays === 1 ? '' : 's'}`,
        className: 'border-orange-200 bg-orange-50 text-orange-800',
      };
    }
    return null;
  })();

  const isFlyErpMode = appScreenMode === 'flyerp';
  const usesSideNav = menuType === 'sidebar-flyerp';
  const isLauncherVisible = !usesSideNav && showLauncher;

  useEffect(() => {
    if (usesSideNav && showLauncher) {
      setShowLauncher(false);
    }
  }, [usesSideNav, showLauncher]);

  useEffect(() => {
    if (!openLauncherOnMount) return;
    if (!isFlyErpMode && !usesSideNav) {
      setShowLauncher(true);
    }
    onLauncherOpened?.();
  }, [isFlyErpMode, usesSideNav, openLauncherOnMount, onLauncherOpened]);

  const navItems: TopNavItem[] = [
    ...(appScreenMode === 'erp' || appScreenMode === 'flyerp'
      ? [{
          id: 'sales-entry' as const,
          label: appScreenMode === 'flyerp'
            ? language === 'ar' ? 'فاتورة المبيعات' : 'Sales Invoice'
            : language === 'ar' ? 'إدخال المبيعات' : 'Sales Entry',
          icon: FileText,
        }]
      : []),
    { id: 'register', label: t.navRegister, icon: ShoppingBag },
    {
      id: 'return-register',
      label: t.navSalesReturnRegister,
      icon: RotateCcw,
      permission: 'sales-return',
    },
    { id: 'purchases', label: t.navPurchases, icon: FileText },
    {
      id: 'purchase-return-register',
      label: language === 'ar' ? 'مرتجع مشتريات' : 'Purchase Return',
      icon: RotateCcw,
    },
    {
      id: 'inventory',
      label: appScreenMode === 'flyerp'
        ? language === 'ar' ? 'الخدمات' : 'Services'
        : t.navInventory,
      icon: Package,
    },
    {
      id: 'barcode-print',
      label: language === 'ar' ? 'طباعة الباركود' : 'Barcode Printing',
      icon: Barcode,
      permission: 'inventory',
    },
    { id: 'shift', label: language === 'ar' ? 'الوردية' : 'Shift', icon: Wallet, permission: 'register' },
    { id: 'accounts', label: t.navAccounts, icon: Wallet, permission: 'accounts' },
    { id: 'reports', label: t.navReports, icon: BarChart3, permission: 'reports' },
    { id: 'settings', label: t.navSettings, icon: SettingsIcon, permission: 'settings' },
    { id: 'zatca', label: language === 'ar' ? 'الفوترة الإلكترونية' : 'E-Invoicing', icon: QrCode, permission: 'zatca' },
    { id: 'files', label: language === 'ar' ? 'الملفات' : 'Files', icon: Files },
    {
      id: 'parties',
      label: language === 'ar' ? 'الأطراف' : 'Parties',
      icon: Users,
      children: [
        { id: 'customers', label: t.navCustomers, permission: 'customers' },
        { id: 'vendors', label: t.navVendors, permission: 'vendors' },
      ],
    },
  ];

  const hasTabPermission = (tabId: NavTab) => {
    if (!currentUser) return false;
    const componentId =
      tabId === 'banking' || tabId === 'ledger'
        ? 'accounts'
        : tabId === 'barcode-print' || tabId === 'repacking'
          ? 'inventory'
          : tabId === 'scrap-buying'
            ? 'purchases'
            : tabId;
    if (
      (!isAppAdmin || currentUser.registeredSystem === true) &&
      disabledAppComponents.some((component) => component === componentId)
    ) return false;
    if (isAppAdmin || currentUser.role === 'admin') return true;
    switch (tabId) {
      case 'register':
      case 'sales-entry':
        return hasModuleAction(currentUser, 'sales', 'add');
      case 'sales':
        return hasAnyModuleAccess(currentUser, 'sales');
      case 'sales-orders':
        return hasAnyModuleAccess(currentUser, 'sales-order');
      case 'sales-quotations':
        return hasAnyModuleAccess(currentUser, 'sales-quotation');
      case 'return-register':
        return hasModuleAction(currentUser, 'sales-return', 'add');
      case 'return-history':
        return hasAnyModuleAccess(currentUser, 'sales-return');
      case 'purchases':
        return hasModuleAction(currentUser, 'purchases', 'add') || hasAnyModuleAccess(currentUser, 'purchases');
      case 'purchase-history':
      case 'scrap-buying':
        return hasAnyModuleAccess(currentUser, 'purchases');
      case 'purchase-return-register':
        return hasModuleAction(currentUser, 'purchase-return', 'add');
      case 'purchase-return-history':
        return hasAnyModuleAccess(currentUser, 'purchase-return');
      case 'goods-receipt':
        return hasAnyModuleAccess(currentUser, 'goods-receipt');
      case 'inventory':
      case 'repacking':
        return hasAnyModuleAccess(currentUser, 'inventory');
      case 'barcode-print':
        return hasAnyModuleAccess(currentUser, 'barcode-print');
      case 'customers':
        return hasAnyModuleAccess(currentUser, 'customers');
      case 'vendors':
        return hasAnyModuleAccess(currentUser, 'vendors');
      case 'accounts':
        return hasAnyModuleAccess(currentUser, 'accounts');
      case 'banking':
        return hasAnyModuleAccess(currentUser, 'banking');
      case 'ledger':
        return hasAnyModuleAccess(currentUser, 'ledger');
      case 'reports':
        return hasAnyModuleAccess(currentUser, 'reports');
      case 'shift':
        return hasAnyModuleAccess(currentUser, 'shift');
      case 'files':
        return hasAnyModuleAccess(currentUser, 'files');
      case 'zatca':
        return hasAnyModuleAccess(currentUser, 'zatca');
      case 'warranty':
        return hasAnyModuleAccess(currentUser, 'warranty');
      case 'settings':
        return hasAnyModuleAccess(currentUser, 'settings');
      default:
        return false;
    }
  };

  const hubModules: HubModule[] = [
    {
      id: 'sales',
      label: 'Sales',
      labelAr: 'المبيعات',
      icon: ShoppingBag,
      tab: 'register',
      destinations: [
        { label: 'Sales', labelAr: 'المبيعات', icon: ShoppingBag, tab: 'register' },
      ],
    },
    {
      id: 'purchase',
      label: 'Purchase',
      labelAr: 'المشتريات',
      icon: FileText,
      tab: 'purchases',
      destinations: [
        { label: 'Purchase', labelAr: 'المشتريات', icon: FileText, tab: 'purchases' },
      ],
    },
    {
      id: 'inventory',
      label: appScreenMode === 'flyerp' ? 'Services' : 'Inventory',
      labelAr: appScreenMode === 'flyerp' ? 'الخدمات' : 'المخزون',
      icon: Package,
      tab: 'inventory',
      destinations: [
        {
          label: appScreenMode === 'flyerp' ? 'Services' : 'Inventory',
          labelAr: appScreenMode === 'flyerp' ? 'الخدمات' : 'المخزون',
          icon: Package,
          tab: 'inventory',
        },
      ],
    },
    {
      id: 'files',
      label: 'Files',
      labelAr: 'الملفات',
      icon: Files,
      tab: 'files',
      destinations: [
        { label: 'Files', labelAr: 'الملفات', icon: Files, tab: 'files' },
      ],
    },
    {
      id: 'reports',
      label: 'Reports',
      labelAr: 'التقارير',
      icon: BarChart3,
      tab: 'reports',
      destinations: [
        { label: 'Daily Summary', labelAr: 'الملخص اليومي', icon: BarChart3, tab: 'reports', reportTab: 'DAILY_SUMMARY' },
        { label: 'Sales Reports', labelAr: 'تقارير المبيعات', icon: Receipt, tab: 'reports', reportTab: 'DETAILED_SALES' },
        { label: 'Purchase Reports', labelAr: 'تقارير المشتريات', icon: FileText, tab: 'reports', reportTab: 'PURCHASE_SUMMARY' },
        { label: 'Tax Reports', labelAr: 'تقارير الضرائب', icon: Wallet, tab: 'reports', reportTab: 'TAX' },
        { label: 'Monthly Summary', labelAr: 'الملخص الشهري', icon: BarChart3, tab: 'reports', reportTab: 'MONTHWISE_SUMMARY' },
      ],
    },
    {
      id: 'accounts',
      label: 'Accounts',
      labelAr: 'الحسابات',
      icon: Wallet,
      tab: 'accounts',
      destinations: [
        { label: 'Customers', labelAr: 'العملاء', icon: Users, tab: 'customers' },
        { label: 'Vendors', labelAr: 'الموردون', icon: Users, tab: 'vendors' },
      ],
    },
    {
      id: 'settings',
      label: 'Settings',
      labelAr: 'الإعدادات',
      icon: SettingsIcon,
      destinations: [
        { label: 'Settings', labelAr: 'الإعدادات', icon: SettingsIcon, tab: 'settings' },
      ],
    },
  ];

  const visibleHubModules = hubModules
    .map((module) => ({
      ...module,
      tab: (appScreenMode === 'erp' || appScreenMode === 'flyerp') && module.id === 'sales'
        ? 'sales-entry'
        : module.tab,
      destinations: ((appScreenMode === 'erp' || appScreenMode === 'flyerp') && module.id === 'sales'
        ? [{
            ...module.destinations[0],
            label: appScreenMode === 'flyerp' ? 'Sales Invoice' : 'Sales Entry',
            labelAr: appScreenMode === 'flyerp' ? 'فاتورة المبيعات' : 'إدخال المبيعات',
            tab: 'sales-entry' as NavTab,
          }]
        : module.destinations).filter(
        (destination) => destination.comingSoon || (destination.tab && hasTabPermission(destination.tab))
      ),
    }))
    .filter((module) => module.destinations.length > 0);

  const menuShortcuts: Array<{
    id: string;
    label: string;
    labelAr: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    tab?: NavTab;
    componentId?: AppComponentId;
    comingSoon?: boolean;
    action?: 'open-cashbook';
  }> = [
    { id: 'sales-return', label: 'Sales Return', labelAr: 'مرتجع مبيعات', icon: RotateCcw, tab: 'return-register' },
    { id: 'purchase-return', label: 'Purchase Return', labelAr: 'مرتجع مشتريات', icon: RotateCcw, tab: 'purchase-return-register' },
    { id: 'sales-order', label: 'Sales Order', labelAr: 'طلب مبيعات', icon: ShoppingBag, tab: 'sales-orders' },
    { id: 'sales-quotation', label: 'Sales Quotation', labelAr: 'عرض سعر', icon: FileText, tab: 'sales-quotations' },
    { id: 'purchase-order', label: 'Purchase Order', labelAr: 'أمر شراء', icon: Package, componentId: 'purchase-order', comingSoon: true },
    { id: 'purchase-quotation', label: 'Purchase Quotation', labelAr: 'عرض سعر شراء', icon: FileText, componentId: 'purchase-quotation', comingSoon: true },
    { id: 'goods-delivery', label: 'Goods Delivery', labelAr: 'تسليم البضائع', icon: Package, componentId: 'goods-delivery', comingSoon: true },
    { id: 'goods-receipt', label: 'Goods Receipt', labelAr: 'استلام البضائع', icon: Package, tab: 'goods-receipt' },
    { id: 'repacking', label: 'Repacking', labelAr: 'إعادة التعبئة', icon: Package, tab: 'repacking' },
    { id: 'scrap-buying', label: 'Temporary Buying', labelAr: 'الشراء المؤقت', icon: Scale, tab: 'scrap-buying' },
    { id: 'organization-hr', label: 'HR', labelAr: 'الموارد البشرية', icon: Users, componentId: 'organization-hr', comingSoon: true },
    { id: 'salary-process', label: 'Salary Process', labelAr: 'معالجة الرواتب', icon: Wallet, componentId: 'salary-process', comingSoon: true },
    { id: 'organization-shift', label: 'Shift', labelAr: 'الورديات', icon: Wallet, tab: 'shift' },
    { id: 'cashbook', label: 'Payment & Receipts', labelAr: 'المدفوعات والمقبوضات', icon: Wallet, tab: 'accounts', action: 'open-cashbook' },
    { id: 'banking', label: 'Banking', labelAr: 'الخدمات المصرفية', icon: Landmark, tab: 'banking' },
    { id: 'ledger', label: 'Ledger', labelAr: 'دفتر الأستاذ', icon: BookOpen, tab: 'ledger' },
    { id: 'barcode-print', label: 'Barcode Printing', labelAr: 'طباعة الباركود', icon: Barcode, tab: 'barcode-print' },
  ];
  const visibleMenuShortcuts = menuShortcuts.filter(
    (item) =>
      (!item.componentId || !disabledAppComponents.includes(item.componentId)) &&
      (item.comingSoon || !item.tab || hasTabPermission(item.tab))
  );

  const selectedHubModule = visibleHubModules.find(
    (module) => module.id === openNavigationGroup
  );
  const launcherItems: Array<{
    id: string;
    label: string;
    labelAr: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    tab?: NavTab;
    comingSoon?: boolean;
    moduleId?: HubModuleId;
    reportTab?: ReportTab;
    action?: 'logout' | 'open-cashbook';
  }> = selectedHubModule
    ? selectedHubModule.destinations.map((destination, index) => ({
          ...destination,
          id: `${selectedHubModule.id}-${index}`,
        }))
    : [
        ...visibleHubModules.map((module) => ({
          id: module.id,
          label: module.label,
          labelAr: module.labelAr,
          icon: module.icon,
          moduleId: module.id,
          tab: module.tab,
        })),
        ...visibleMenuShortcuts,
      ];
  const closeLauncher = () => {
    if (selectedHubModule?.id === 'settings') {
        onSelectTab('settings');
        onSettingsLauncherChange(false);
    }
    onSettingsComponentChange(false);
    setOpenNavigationGroup(null);
    setLauncherSearch('');
    setShowLauncher(false);
  };

  useEffect(() => {
    if (!showLauncher) return;
    const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') closeLauncher();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    showLauncher,
    openNavigationGroup,
    onSelectTab,
    onSettingsLauncherChange,
    onSettingsComponentChange,
  ]);
  const visibleNav: TopNavItem[] = [];
  for (const item of navItems) {
    if ('children' in item) {
      const children = item.children.filter(
        (child) => hasTabPermission(child.id)
      );
      if (children.length) visibleNav.push({ ...item, children });
      continue;
    }
    if (hasTabPermission(item.id)) {
      visibleNav.push(item);
    }
  }

  const activePageLabel = visibleNav
    .flatMap((item) =>
      'children' in item
        ? item.children
        : [{ id: item.id, label: item.label }]
    )
    .find((item) => item.id === activeTab)?.label ||
    (activeTab === 'purchase-history'
      ? language === 'ar' ? 'سجل المشتريات' : 'Purchase History'
      : activeTab === 'purchase-return-history'
        ? language === 'ar' ? 'سجل مرتجعات المشتريات' : 'Purchase Return History'
        : activeTab === 'banking'
          ? language === 'ar' ? 'الخدمات المصرفية' : 'Banking'
          : activeTab === 'ledger'
            ? language === 'ar' ? 'دفتر الأستاذ' : 'Ledger'
            : activeTab === 'sales-orders'
              ? language === 'ar' ? 'طلبات المبيعات' : 'Sales Orders'
              : activeTab === 'sales-quotations'
                ? language === 'ar' ? 'عروض الأسعار' : 'Sales Quotations'
                : undefined);

  const handleSelectNavigationTab = (tab: NavTab) => {
    onSelectTab(tab);
    setShowLauncher(false);
    setOpenNavigationGroup(null);
  };

  const formatMoney = (amount: number) => {
    const currency = launcherSummary?.currencySymbol || 'SAR';
    const decimals = launcherSummary?.decimalPoints ?? 2;
    return `${currency} ${Number(amount || 0).toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })}`;
  };

  interface TileSummaryContent {
    subtitle: string;
    headline: string;
    headlineCaption: string;
    badge?: { label: string; tone: 'emerald' | 'amber' | 'red' | 'blue' | 'slate' };
    metrics: Array<{ label: string; value: string; tone?: 'emerald' | 'amber' | 'red' | 'blue' }>;
  }

  const getTileSummary = (entryId: string): TileSummaryContent | null => {
    const s = launcherSummary;
    if (!s) return null;
    const isAr = language === 'ar';

    switch (entryId) {
      case 'sales':
        return {
          subtitle: isAr ? 'نقطة البيع والفواتير' : 'Billing & Point of Sale',
          headline: formatMoney(s.todaySalesTotal),
          headlineCaption: isAr ? 'مبيعات اليوم' : "Today's Sales",
          badge: s.draftSalesCount > 0
            ? { label: isAr ? `${s.draftSalesCount} مسودة` : `${s.draftSalesCount} Drafts`, tone: 'amber' }
            : { label: isAr ? `${s.todaySalesCount} فاتورة` : `${s.todaySalesCount} Bills`, tone: 'emerald' },
          metrics: [
            { label: isAr ? 'اليوم' : 'Today Bills', value: String(s.todaySalesCount) },
            { label: isAr ? 'الإجمالي' : 'Total Sales', value: formatMoney(s.totalSalesTotal) },
            {
              label: isAr ? 'مستحق' : 'Receivable',
              value: formatMoney(s.pendingReceivables),
              tone: s.pendingReceivables > 0 ? 'amber' : undefined,
            },
          ],
        };
      case 'purchase':
        return {
          subtitle: isAr ? 'المشتريات وفواتير الموردين' : 'Procurement & Vendor Bills',
          headline: formatMoney(s.totalPurchasesTotal),
          headlineCaption: isAr ? 'إجمالي المشتريات' : 'Total Purchases',
          badge: s.pendingPayables > 0
            ? { label: isAr ? 'مستحق للموردين' : 'Payables Due', tone: 'amber' }
            : { label: isAr ? `${s.totalPurchasesCount} فاتورة` : `${s.totalPurchasesCount} Bills`, tone: 'blue' },
          metrics: [
            { label: isAr ? 'اليوم' : 'Today', value: formatMoney(s.todayPurchasesTotal) },
            { label: isAr ? 'الفواتير' : 'Bills', value: String(s.totalPurchasesCount) },
            {
              label: isAr ? 'المدفوعات المستحقة' : 'Payables',
              value: formatMoney(s.pendingPayables),
              tone: s.pendingPayables > 0 ? 'amber' : undefined,
            },
          ],
        };
      case 'inventory':
        return {
          subtitle: isAr ? 'المنتجات والأسعار والمخزون' : 'Products, Stock & Pricing',
          headline: isAr ? `${s.totalProducts} صنف` : `${s.totalProducts} Items`,
          headlineCaption: isAr ? 'إجمالي الأصناف' : 'Active Catalog',
          badge: s.outOfStockCount > 0
            ? { label: isAr ? `${s.outOfStockCount} نفد` : `${s.outOfStockCount} Out`, tone: 'red' }
            : s.lowStockCount > 0
              ? { label: isAr ? `${s.lowStockCount} منخفض` : `${s.lowStockCount} Low`, tone: 'amber' }
              : { label: isAr ? 'متوفر' : 'In Stock', tone: 'emerald' },
          metrics: [
            {
              label: isAr ? 'منخفض' : 'Low Stock',
              value: String(s.lowStockCount),
              tone: s.lowStockCount > 0 ? 'amber' : undefined,
            },
            {
              label: isAr ? 'نفد' : 'Out of Stock',
              value: String(s.outOfStockCount),
              tone: s.outOfStockCount > 0 ? 'red' : undefined,
            },
            { label: isAr ? 'قيمة المخزون' : 'Stock Value', value: formatMoney(s.stockValue) },
          ],
        };
      case 'accounts':
        return {
          subtitle: isAr ? 'العملاء والموردون' : 'Customers & Vendors',
          headline: formatMoney(s.pendingReceivables),
          headlineCaption: isAr ? 'ذمم العملاء المستحقة' : 'Customer Receivables',
          badge: {
            label: isAr ? `${s.totalCustomers + s.totalVendors} طرف` : `${s.totalCustomers + s.totalVendors} Parties`,
            tone: 'blue',
          },
          metrics: [
            { label: isAr ? 'العملاء' : 'Customers', value: String(s.totalCustomers) },
            { label: isAr ? 'الموردون' : 'Vendors', value: String(s.totalVendors) },
            {
              label: isAr ? 'مستحقات الموردين' : 'Payables',
              value: formatMoney(s.pendingPayables),
              tone: s.pendingPayables > 0 ? 'amber' : undefined,
            },
          ],
        };
      case 'reports':
        return {
          subtitle: isAr ? 'التقارير المالية والضريبية' : 'Financial, Sales & Tax Analytics',
          headline: formatMoney(s.totalSalesTotal - s.salesReturnTotal),
          headlineCaption: isAr ? 'صافي المبيعات' : 'Net Sales Volume',
          badge: { label: isAr ? 'تحليلات مباشرة' : 'Live Data', tone: 'blue' },
          metrics: [
            { label: isAr ? 'إجمالي الضريبة' : 'Total VAT', value: formatMoney(s.totalVatCollected) },
            { label: isAr ? 'فواتير البيع' : 'Sales Bills', value: String(s.totalSalesCount) },
            { label: isAr ? 'المرتجعات' : 'Returns', value: String(s.salesReturnCount) },
          ],
        };
      case 'organization-shift':
        return {
          subtitle: isAr ? 'إدارة الورديات وإقفال الصندوق' : 'Counter Shift & Drawer Closing',
          headline: formatMoney(s.todayCashSales),
          headlineCaption: isAr ? 'مبيعات الكاش اليوم' : "Today's Cash Sales",
          badge: {
            label: s.shiftMode === 'daily'
              ? (isAr ? 'وردية يومية' : 'Daily Shift')
              : s.shiftMode === 'manual'
                ? (isAr ? 'وردية يدوية' : 'Counter Shift')
                : (isAr ? 'غير مفعل' : 'Off'),
            tone: s.shiftMode === 'off' ? 'slate' : 'emerald',
          },
          metrics: [
            { label: isAr ? 'بطاقة اليوم' : 'Card Today', value: formatMoney(s.todayCardSales) },
            { label: isAr ? 'فواتير اليوم' : 'Today Bills', value: String(s.todaySalesCount) },
            { label: isAr ? 'إجمالي اليوم' : 'Day Total', value: formatMoney(s.todaySalesTotal) },
          ],
        };
      case 'cashbook':
        return {
          subtitle: isAr ? 'حركة النقدية والبنك اليومية' : 'Cash & Bank Movement Ledger',
          headline: formatMoney(s.cashbookBalance),
          headlineCaption: isAr ? 'الرصيد النقدي الصافي' : 'Net Cash Balance',
          badge: {
            label: isAr ? `${s.cashbookEntriesCount} قيد` : `${s.cashbookEntriesCount} Entries`,
            tone: s.cashbookBalance >= 0 ? 'emerald' : 'red',
          },
          metrics: [
            { label: isAr ? 'المقبوضات' : 'Cash In', value: formatMoney(s.cashbookInTotal), tone: 'emerald' },
            { label: isAr ? 'المدفوعات' : 'Cash Out', value: formatMoney(s.cashbookOutTotal), tone: 'red' },
            { label: isAr ? 'القيود' : 'Entries', value: String(s.cashbookEntriesCount) },
          ],
        };
      case 'banking':
        return {
          subtitle: isAr ? 'الحسابات البنكية وكشوف الحساب والتسوية' : 'Bank Accounts, Statements & Reconciliation',
          headline: formatMoney(s.bankBalance),
          headlineCaption: isAr ? 'صافي حركة البنك' : 'Net Bank Activity',
          badge: {
            label: isAr ? `${s.bankAccountsCount} حساب` : `${s.bankAccountsCount} Accounts`,
            tone: 'blue',
          },
          metrics: [
            { label: isAr ? 'إيداعات' : 'Bank In', value: formatMoney(s.bankInTotal), tone: 'emerald' },
            { label: isAr ? 'سحوبات' : 'Bank Out', value: formatMoney(s.bankOutTotal), tone: 'red' },
            { label: isAr ? 'الحركات' : 'Transactions', value: String(s.bankTransactionsCount) },
          ],
        };
      case 'ledger':
        return {
          subtitle: isAr ? 'دفتر الأستاذ العام وحسابات الأطراف والبنوك' : 'General, Party & Bank Account Ledgers',
          headline: formatMoney(s.pendingReceivables),
          headlineCaption: isAr ? 'ذمم العملاء المدينة' : 'Customer Receivables',
          badge: {
            label: isAr ? 'دفتر الأستاذ' : 'General Ledger',
            tone: 'blue',
          },
          metrics: [
            { label: isAr ? 'الذمم المدينة' : 'Receivables', value: formatMoney(s.pendingReceivables), tone: 'blue' },
            { label: isAr ? 'الذمم الدائنة' : 'Payables', value: formatMoney(s.pendingPayables), tone: 'amber' },
            { label: isAr ? 'رصيد البنوك' : 'Bank Net', value: formatMoney(s.bankBalance), tone: 'emerald' },
          ],
        };
      case 'sales-return':
        return {
          subtitle: isAr ? 'مرتجعات فواتير المبيعات' : 'Customer Refunds & Returns',
          headline: formatMoney(s.salesReturnTotal),
          headlineCaption: isAr ? 'إجمالي المرتجعات' : 'Total Refunded',
          badge: {
            label: isAr ? `${s.salesReturnCount} سند` : `${s.salesReturnCount} Vouchers`,
            tone: s.salesReturnCount > 0 ? 'amber' : 'slate',
          },
          metrics: [
            { label: isAr ? 'اليوم' : 'Today', value: String(s.todaySalesReturnCount) },
            { label: isAr ? 'الإجمالي' : 'Total Count', value: String(s.salesReturnCount) },
          ],
        };
      case 'purchase-return':
        return {
          subtitle: isAr ? 'مرتجعات فواتير المشتريات' : 'Supplier Return Vouchers',
          headline: formatMoney(s.purchaseReturnTotal),
          headlineCaption: isAr ? 'إجمالي مرتجع المشتريات' : 'Total Returned',
          badge: {
            label: isAr ? `${s.purchaseReturnCount} سند` : `${s.purchaseReturnCount} Vouchers`,
            tone: s.purchaseReturnCount > 0 ? 'amber' : 'slate',
          },
          metrics: [
            { label: isAr ? 'اليوم' : 'Today', value: String(s.todayPurchaseReturnCount) },
            { label: isAr ? 'الإجمالي' : 'Total Count', value: String(s.purchaseReturnCount) },
          ],
        };
      case 'goods-receipt': {
        const grnCount = s.goodsReceiptCount ?? 0;
        const grnPending = s.goodsReceiptPendingCount ?? 0;
        return {
          subtitle: isAr ? 'سندات استلام البضائع بالمستودع' : 'Warehouse Receiving Notes (GRN)',
          headline: isAr ? `${grnCount} سند` : `${grnCount} GRNs`,
          headlineCaption: isAr ? 'إجمالي سندات الاستلام' : 'Total Receipts',
          badge: {
            label:
              grnPending > 0
                ? isAr
                  ? `${grnPending} بانتظار الفوترة`
                  : `${grnPending} Pending`
                : isAr
                  ? 'مكتمل'
                  : 'Up to Date',
            tone: grnPending > 0 ? 'amber' : 'emerald',
          },
          metrics: [
            { label: isAr ? 'بانتظار الفوترة' : 'Pending Invoice', value: String(grnPending) },
            { label: isAr ? 'الإجمالي' : 'Total GRNs', value: String(grnCount) },
          ],
        };
      }
      case 'goods-delivery':
        return {
          subtitle: isAr ? 'إشعارات تسليم البضائع للعملاء' : 'Customer Dispatch & Delivery Notes',
          headline: isAr ? `${s.salesOrderOpenCount} طلب` : `${s.salesOrderOpenCount} Open`,
          headlineCaption: isAr ? 'طلبات جاهزة للتسليم' : 'Orders for Dispatch',
          badge: {
            label: isAr ? 'التسليم' : 'Dispatch',
            tone: 'blue',
          },
          metrics: [
            { label: isAr ? 'طلبات مفتوحة' : 'Open Orders', value: String(s.salesOrderOpenCount) },
            { label: isAr ? 'مبيعات اليوم' : 'Today Bills', value: String(s.todaySalesCount) },
          ],
        };
      case 'repacking': {
        const rpkCount = s.repackingCount ?? 0;
        const rpkToday = s.todayRepackingCount ?? 0;
        const rpkPacks = s.repackingTotalPacks ?? 0;
        return {
          subtitle: isAr ? 'تحويل الجملة إلى عبوات وملصقات' : 'Bulk-to-Retail Packs & Labeling',
          headline: isAr ? `${rpkPacks} عبوة` : `${rpkPacks} Packs`,
          headlineCaption: isAr ? 'إجمالي العبوات المعبأة' : 'Total Packs Created',
          badge: {
            label:
              rpkToday > 0
                ? isAr
                  ? `${rpkToday} اليوم`
                  : `${rpkToday} Today`
                : isAr
                  ? `${rpkCount} سند`
                  : `${rpkCount} Vouchers`,
            tone: rpkToday > 0 ? 'emerald' : 'blue',
          },
          metrics: [
            { label: isAr ? 'اليوم' : 'Today', value: String(rpkToday) },
            { label: isAr ? 'السندات' : 'Vouchers', value: String(rpkCount) },
          ],
        };
      }
      case 'scrap-buying': {
        const pending = s.scrapBuyingPendingCount ?? 0;
        const totalAmt = s.scrapBuyingTotal ?? 0;
        const netKg = s.scrapBuyingNetKg ?? 0;
        return {
          subtitle: isAr ? 'وزن وخصم وفاتورة شراء مؤقتة' : 'Weigh, Deduct & Temporary Buying',
          headline: formatMoney(totalAmt),
          headlineCaption: isAr ? 'إجمالي المشتريات المؤقتة' : 'Temporary Buying Value',
          badge: {
            label:
              pending > 0
                ? isAr
                  ? `${pending} بانتظار الفاتورة`
                  : `${pending} Pending`
                : isAr
                  ? 'مكتمل'
                  : 'All Finalized',
            tone: pending > 0 ? 'amber' : 'emerald',
          },
          metrics: [
            { label: isAr ? 'بانتظار الفاتورة' : 'Pending Slips', value: String(pending) },
            { label: isAr ? 'الصافي (كجم)' : 'Net Kg', value: String(Number(netKg.toFixed(1))) },
          ],
        };
      }
      case 'sales-order':
        return {
          subtitle: isAr ? 'طلبات المبيعات المعلقة' : 'Pending Sales Orders',
          headline: formatMoney(s.salesOrderTotal),
          headlineCaption: isAr ? 'الطلبات المعلقة' : 'Pending Orders',
          badge: {
            label: isAr ? `${s.salesOrderOpenCount} معلق` : `${s.salesOrderOpenCount} Pending`,
            tone: s.salesOrderOpenCount > 0 ? 'blue' : 'slate',
          },
          metrics: [
            {
              label: isAr ? 'معلق' : 'Pending',
              value: String(s.salesOrderOpenCount),
              tone: s.salesOrderOpenCount > 0 ? 'blue' : undefined,
            },
          ],
        };
      case 'sales-quotation':
        return {
          subtitle: isAr ? 'عروض الأسعار المفتوحة' : 'Open Sales Quotations',
          headline: formatMoney(s.salesQuotationTotal),
          headlineCaption: isAr ? 'إجمالي عروض الأسعار' : 'Quoted Value',
          badge: {
            label: isAr ? `${s.salesQuotationOpenCount} عرض` : `${s.salesQuotationOpenCount} Open`,
            tone: s.salesQuotationOpenCount > 0 ? 'emerald' : 'slate',
          },
          metrics: [
            {
              label: isAr ? 'مفتوح' : 'Open',
              value: String(s.salesQuotationOpenCount),
              tone: s.salesQuotationOpenCount > 0 ? 'emerald' : undefined,
            },
            { label: isAr ? 'الكل' : 'Total', value: String(s.salesQuotationCount) },
          ],
        };
      case 'files':
        return {
          subtitle: isAr ? 'أرشيف المستندات والتصدير' : 'Documents & Export Center',
          headline: isAr
            ? `${s.totalSalesCount + s.totalPurchasesCount} مستند`
            : `${s.totalSalesCount + s.totalPurchasesCount} Records`,
          headlineCaption: isAr ? 'إجمالي الفواتير والسندات' : 'Indexed Vouchers',
          metrics: [
            { label: isAr ? 'مبيعات' : 'Sales', value: String(s.totalSalesCount) },
            { label: isAr ? 'مشتريات' : 'Purchases', value: String(s.totalPurchasesCount) },
            { label: isAr ? 'مرتجعات' : 'Returns', value: String(s.salesReturnCount + s.purchaseReturnCount) },
          ],
        };
      case 'barcode-print':
        return {
          subtitle: isAr ? 'مسح وطباعة ملصقات الباركود' : 'Scan & Print Custom Labels',
          headline: isAr ? `${s.totalProducts} منتج` : `${s.totalProducts} Products`,
          headlineCaption: isAr ? 'جاهز للطباعة' : 'Ready to Label',
          badge: { label: isAr ? '9 تصاميم' : '9 Designs', tone: 'blue' },
          metrics: [
            { label: isAr ? 'المقاسات' : 'Sizes', value: isAr ? 'مخصص' : 'Custom' },
            { label: isAr ? 'التنسيقات' : 'Formats', value: 'CODE128/EAN' },
            { label: isAr ? 'الوضع' : 'Mode', value: isAr ? 'مسح فوري' : 'Instant Scan' },
          ],
        };
      case 'zatca':
        return {
          subtitle: isAr ? 'هيئة الزكاة والضريبة والجمارك (فاتورة)' : 'ZATCA Compliance & Fatoora',
          headline: s.eInvoiceEnabled
            ? (isAr ? 'مفعّل' : 'Active')
            : (isAr ? 'غير مفعّل' : 'Not Activated'),
          headlineCaption: isAr ? 'حالة الفوترة الإلكترونية' : 'E-Invoice Status',
          badge: {
            label: s.eInvoiceEnabled ? (isAr ? 'متوافق' : 'Enabled') : (isAr ? 'موقوف' : 'Off'),
            tone: s.eInvoiceEnabled ? 'emerald' : 'red',
          },
          metrics: [
            { label: isAr ? 'الضريبة' : 'VAT', value: `${s.taxRate}%` },
            { label: isAr ? 'إجمالي الضريبة' : 'VAT Total', value: formatMoney(s.totalVatCollected) },
            { label: isAr ? 'الفواتير' : 'Invoices', value: String(s.totalSalesCount) },
          ],
        };
      case 'settings':
        return {
          subtitle: isAr ? 'الأعمال والفوترة والطباعة والمستخدمون' : 'Business, Billing, Print & Users',
          headline: isAr
            ? `${s.currencySymbol} · ضريبة ${s.taxRate}%`
            : `${s.currencySymbol} · VAT ${s.taxRate}%`,
          headlineCaption: isAr ? `ورق ${s.paperWidth} · المستخدمون والنسخ` : `${s.paperWidth} Print · Users & Backup`,
          badge: {
            label: isAr ? 'الإعدادات' : 'Config',
            tone: 'slate',
          },
          metrics: [
            { label: isAr ? 'الضريبة' : 'VAT Rate', value: `${s.taxRate}%` },
            { label: isAr ? 'الورق' : 'Paper', value: s.paperWidth },
            { label: isAr ? 'العملة' : 'Currency', value: s.currencySymbol },
          ],
        };
      default:
        return null;
    }
  };

  const activeLauncherItems = launcherItems
    .filter((item) => !item.comingSoon)
    .sort((a, b) => (a.id === 'files' ? 1 : b.id === 'files' ? -1 : 0));
  const upgradeLauncherItems = launcherItems.filter((item) => item.comingSoon);

  type LauncherEntry = {
    id: string;
    label: string;
    labelAr: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    tab?: NavTab;
    comingSoon?: boolean;
    moduleId?: HubModuleId;
    reportTab?: ReportTab;
    action?: 'logout' | 'open-cashbook';
    settingsSection?: SettingsSectionId;
    keywords?: string;
    categoryLabel?: string;
    categoryLabelAr?: string;
  };

  const handleLauncherEntry = (entry: LauncherEntry) => {
    if (entry.action === 'logout') {
      closeLauncher();
      onLogout();
    } else if (entry.action === 'open-cashbook') {
      onOpenCashbook();
      setShowLauncher(false);
      setOpenNavigationGroup(null);
      setLauncherSearch('');
    } else if (entry.settingsSection) {
      onSelectTab('settings');
      onSettingsSectionChange(entry.settingsSection);
      onSettingsLauncherChange(false);
      onSettingsComponentChange(false);
      setOpenNavigationGroup(null);
      setLauncherSearch('');
      setShowLauncher(false);
    } else if (entry.reportTab && onSelectReport) {
      onSelectReport(entry.reportTab);
      setShowLauncher(false);
      setOpenNavigationGroup(null);
      setLauncherSearch('');
    } else if (entry.tab) {
      handleSelectNavigationTab(entry.tab);
      setLauncherSearch('');
    } else if (entry.moduleId === 'settings') {
      onSelectTab('settings');
      onSettingsLauncherChange(false);
      onSettingsComponentChange(false);
      setOpenNavigationGroup(null);
      setLauncherSearch('');
      setShowLauncher(false);
    } else if (entry.moduleId) {
      setOpenNavigationGroup(entry.moduleId);
    }
  };

  const settingsSearchEntries: LauncherEntry[] = hasTabPermission('settings')
    ? ([
        {
          id: 'settings-zatca',
          label: 'E-Invoicing (ZATCA)',
          labelAr: 'الفوترة الإلكترونية (زكاة)',
          icon: QrCode,
          settingsSection: 'zatca' as SettingsSectionId,
          keywords: 'e invoice einvoice e-invoice zatca phase 1 phase 2 qr onboarding فاتورة الكترونية',
          categoryLabel: 'Settings',
          categoryLabelAr: 'الإعدادات',
        },
        {
          id: 'settings-zatca-config',
          label: 'E-Invoice Settings',
          labelAr: 'إعدادات الفوترة الإلكترونية',
          icon: QrCode,
          settingsSection: 'zatca-settings' as SettingsSectionId,
          keywords: 'e invoice einvoice e-invoice zatca qr visibility size إعدادات الفوترة',
          categoryLabel: 'Settings',
          categoryLabelAr: 'الإعدادات',
        },
        {
          id: 'settings-voucher-numbers',
          label: 'Voucher Numbers',
          labelAr: 'أرقام الفواتير والسندات',
          icon: Receipt,
          settingsSection: 'voucher-numbers' as SettingsSectionId,
          keywords: 'voucher invoice draft order quotation sequence prefix numbering ترقيم تسلسل',
          categoryLabel: 'Settings',
          categoryLabelAr: 'الإعدادات',
        },
        {
          id: 'settings-business',
          label: 'Business Details',
          labelAr: 'بيانات المنشأة',
          icon: SettingsIcon,
          settingsSection: 'business' as SettingsSectionId,
          keywords: 'company store name address vat cr building additional number شعار عنوان',
          categoryLabel: 'Settings',
          categoryLabelAr: 'الإعدادات',
        },
        {
          id: 'settings-general',
          label: 'General Settings',
          labelAr: 'الإعدادات العامة',
          icon: SettingsIcon,
          settingsSection: 'general' as SettingsSectionId,
          keywords: 'language currency tax rate decimal general إعدادات عامة',
          categoryLabel: 'Settings',
          categoryLabelAr: 'الإعدادات',
        },
        {
          id: 'settings-billing',
          label: 'Billing Settings',
          labelAr: 'إعدادات الفوترة',
          icon: Receipt,
          settingsSection: 'billing' as SettingsSectionId,
          keywords: 'pos erp billing tax inclusive exclusive discount',
          categoryLabel: 'Settings',
          categoryLabelAr: 'الإعدادات',
        },
        {
          id: 'settings-print',
          label: 'Print & Templates',
          labelAr: 'الطباعة والقوالب',
          icon: FileText,
          settingsSection: 'print' as SettingsSectionId,
          keywords: 'printer thermal 80mm a4 receipt template طباعة',
          categoryLabel: 'Settings',
          categoryLabelAr: 'الإعدادات',
        },
        {
          id: 'settings-payment',
          label: 'Payment Settings',
          labelAr: 'إعدادات الدفع',
          icon: Wallet,
          settingsSection: 'payment' as SettingsSectionId,
          keywords: 'cash card credit payment methods دفع',
          categoryLabel: 'Settings',
          categoryLabelAr: 'الإعدادات',
        },
        {
          id: 'settings-database',
          label: 'Database & Backup',
          labelAr: 'قاعدة البيانات والنسخ الاحتياطي',
          icon: SettingsIcon,
          settingsSection: 'database' as SettingsSectionId,
          keywords: 'backup restore export import reset database نسخ احتياطي',
          categoryLabel: 'Settings',
          categoryLabelAr: 'الإعدادات',
        },
        {
          id: 'settings-network',
          label: 'Network & Terminals',
          labelAr: 'الشبكة والأجهزة',
          icon: SettingsIcon,
          settingsSection: 'network' as SettingsSectionId,
          keywords: 'lan sync terminals server network شبكة',
          categoryLabel: 'Settings',
          categoryLabelAr: 'الإعدادات',
        },
        ...((currentUser?.role === 'admin')
          ? [{
              id: 'settings-users',
              label: 'Users & Permissions',
              labelAr: 'المستخدمون والصلاحيات',
              icon: Users,
              settingsSection: 'users' as SettingsSectionId,
              keywords: 'users roles permissions cashier admin مستخدمين صلاحيات',
              categoryLabel: 'Settings',
              categoryLabelAr: 'الإعدادات',
            }]
          : []),
      ])
    : [];

  const extraVisibleDestinations: LauncherEntry[] = [
    ...(hasTabPermission('zatca')
      ? [{
          id: 'direct-zatca',
          label: 'ZATCA E-Invoicing',
          labelAr: 'الفوترة الإلكترونية ZATCA',
          icon: QrCode,
          tab: 'zatca' as NavTab,
          keywords: 'e invoice einvoice e-invoice zatca qr فاتورة الكترونية',
          categoryLabel: 'Module',
          categoryLabelAr: 'وحدة',
        }]
      : []),
    ...(hasTabPermission('purchase-history')
      ? [{
          id: 'direct-purchase-history',
          label: 'Purchase History',
          labelAr: 'سجل المشتريات',
          icon: FileText,
          tab: 'purchase-history' as NavTab,
          keywords: 'purchases bills invoices history مشتريات',
          categoryLabel: 'Module',
          categoryLabelAr: 'وحدة',
        }]
      : []),
    ...(hasTabPermission('return-history')
      ? [{
          id: 'direct-return-history',
          label: 'Sales Return History',
          labelAr: 'سجل مرتجعات المبيعات',
          icon: RotateCcw,
          tab: 'return-history' as NavTab,
          keywords: 'sales return credit note history مرتجع مبيعات',
          categoryLabel: 'Module',
          categoryLabelAr: 'وحدة',
        }]
      : []),
    ...(hasTabPermission('purchase-return-history')
      ? [{
          id: 'direct-purchase-return-history',
          label: 'Purchase Return History',
          labelAr: 'سجل مرتجعات المشتريات',
          icon: RotateCcw,
          tab: 'purchase-return-history' as NavTab,
          keywords: 'purchase return debit note history مرتجع مشتريات',
          categoryLabel: 'Module',
          categoryLabelAr: 'وحدة',
        }]
      : []),
  ];

  const allAdvancedSearchItems: LauncherEntry[] = (() => {
    const items: LauncherEntry[] = [...activeLauncherItems];
    const seenKeys = new Set(
      items.map((e) => `${e.tab || ''}|${e.reportTab || ''}|${e.action || ''}|${e.settingsSection || ''}`)
    );

    if (!selectedHubModule) {
      for (const mod of visibleHubModules) {
        for (const dest of mod.destinations) {
          if (dest.comingSoon) continue;
          const key = `${dest.tab || ''}|${dest.reportTab || ''}|${dest.action || ''}|`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          items.push({
            id: `search-${mod.id}-${dest.label}`,
            label: dest.label,
            labelAr: dest.labelAr,
            icon: dest.icon,
            tab: dest.tab,
            reportTab: dest.reportTab,
            action: dest.action,
            categoryLabel: mod.label,
            categoryLabelAr: mod.labelAr,
          });
        }
      }
      for (const extra of [...extraVisibleDestinations, ...settingsSearchEntries]) {
        const key = `${extra.tab || ''}|${extra.reportTab || ''}|${extra.action || ''}|${extra.settingsSection || ''}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        items.push(extra);
      }
    }
    return items;
  })();

  const matchesLauncherSearch = (entry: LauncherEntry, rawQuery: string) => {
    const q = rawQuery.trim().toLowerCase();
    if (!q) return true;
    const compactQ = q.replace(/[\s\-_]+/g, '');
    const haystack = `${entry.label} ${entry.labelAr} ${entry.keywords || ''} ${entry.categoryLabel || ''}`.toLowerCase();
    const compactHaystack = haystack.replace(/[\s\-_]+/g, '');
    if (haystack.includes(q) || compactHaystack.includes(compactQ)) return true;
    const tokens = q.split(/\s+/).filter(Boolean);
    return tokens.length > 1 && tokens.every((tok) => haystack.includes(tok));
  };

  const launcherQuery = launcherSearch.trim().toLowerCase();
  const filteredLauncherItems = launcherQuery
    ? allAdvancedSearchItems.filter((entry) => matchesLauncherSearch(entry, launcherQuery))
    : activeLauncherItems;

  const hiddenLauncherSet = new Set(launcherConfig.hiddenIds);
  const visibleConfiguredItems = activeLauncherItems.filter(
    (entry) => !hiddenLauncherSet.has(entry.id)
  );
  const tileOrderMap = new Map(launcherConfig.tileOrder.map((id, idx) => [id, idx]));
  const sortEntriesByOrder = (entries: LauncherEntry[]) => {
    if (tileOrderMap.size === 0) return entries;
    return [...entries].sort(
      (a, b) => (tileOrderMap.get(a.id) ?? 9999) - (tileOrderMap.get(b.id) ?? 9999)
    );
  };

  const pinnedLauncherItems = launcherConfig.pinnedIds
    .map((id) => visibleConfiguredItems.find((entry) => entry.id === id))
    .filter((entry): entry is LauncherEntry => Boolean(entry));

  const flatVisibleLauncherItems = sortEntriesByOrder(visibleConfiguredItems);

  const launcherGroups = launcherConfig.customGroups;
  const groupedIds = new Set(launcherGroups.flatMap((group) => group.itemIds));
  const groupedLauncherSections = launcherGroups
    .map((group) => ({
      ...group,
      items: sortEntriesByOrder(
        group.itemIds
          .map((id) => visibleConfiguredItems.find((entry) => entry.id === id))
          .filter((entry): entry is LauncherEntry => Boolean(entry))
      ),
    }))
    .map((group, idx, arr) =>
      idx === arr.length - 1
        ? {
            ...group,
            items: [
              ...group.items,
              ...sortEntriesByOrder(
                visibleConfiguredItems.filter((entry) => !groupedIds.has(entry.id))
              ),
            ],
          }
        : group
    )
    .filter((group) => group.items.length > 0);

  const launcherGridColsClass = (() => {
    if (launcherConfig.layoutMode === 'clean') {
      if (launcherConfig.columns === 4) return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4';
      if (launcherConfig.columns === 5) return 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5';
      if (launcherConfig.columns === 6) return 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6';
      return 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6';
    }
    if (launcherConfig.columns === 4) return 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4';
    if (launcherConfig.columns === 5) return 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5';
    if (launcherConfig.columns === 6) return 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6';
    return 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4';
  })();

  const renderLauncherTile = (entry: LauncherEntry, bar?: string) => {
    const Icon = entry.icon;
    const label = language === 'ar' ? entry.labelAr : entry.label;
    const isTopLevelArt =
      !selectedHubModule &&
      !entry.id.startsWith('search-') &&
      !entry.id.startsWith('settings-') &&
      !entry.id.startsWith('direct-');
    const summary = getTileSummary(entry.id);
    const categoryText =
      language === 'ar' ? entry.categoryLabelAr || entry.categoryLabel : entry.categoryLabel;

    if (launcherConfig.layoutMode === 'clean' && !launcherQuery) {
      return (
        <button
          key={entry.id}
          type="button"
          aria-label={label}
          title={label}
          onClick={() => handleLauncherEntry(entry)}
          className="group relative flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-slate-200/75 bg-white/90 px-3 py-4 text-center shadow-2xs transition-all hover:-translate-y-0.5 hover:border-blue-300 hover:bg-white hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <span
            data-art={isTopLevelArt ? entry.id : undefined}
            className="win11-launcher-icon relative flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl transition-transform duration-200 group-hover:scale-105"
          >
            {isTopLevelArt ? (
              <LauncherAppArt id={entry.id} />
            ) : (
              <Icon strokeWidth={1.75} className="relative z-10 h-6 w-6 text-blue-700" />
            )}
          </span>
          <span className="line-clamp-2 w-full text-xs font-bold leading-snug text-slate-800 group-hover:text-blue-700">
            {label}
          </span>
        </button>
      );
    }

    if (launcherConfig.layoutMode === 'compact') {
      return (
        <button
          key={entry.id}
          type="button"
          aria-label={label}
          title={label}
          onClick={() => handleLauncherEntry(entry)}
          className="group relative flex w-full min-w-0 items-center gap-3 overflow-hidden rounded-xl border border-slate-200/85 bg-white/95 px-3 py-2.5 text-start shadow-2xs transition-all hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          {bar && (
            <span
              aria-hidden="true"
              className={`absolute inset-y-0 start-0 w-1 opacity-75 transition-opacity group-hover:opacity-100 ${bar}`}
            />
          )}
          <span
            data-art={isTopLevelArt ? entry.id : undefined}
            className="win11-launcher-icon relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-transform group-hover:scale-105"
          >
            {isTopLevelArt ? (
              <LauncherAppArt id={entry.id} />
            ) : (
              <Icon strokeWidth={1.75} className="relative z-10 h-4.5 w-4.5 text-blue-700" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <span className="block truncate text-xs font-bold text-slate-900 group-hover:text-blue-700">
              {label}
            </span>
            {categoryText && (
              <span className="block truncate text-[10px] text-slate-400">{categoryText}</span>
            )}
          </div>
          <ChevronRight
            className={`h-3.5 w-3.5 shrink-0 text-slate-300 transition-transform group-hover:text-blue-600 ${
              language === 'ar' ? 'rotate-180 group-hover:-translate-x-0.5' : 'group-hover:translate-x-0.5'
            }`}
          />
        </button>
      );
    }

    const showCardSummary = !iconOnlyLauncher && launcherConfig.showLiveMetrics && summary;
    return (
      <button
        key={entry.id}
        type="button"
        aria-label={label}
        title={label}
        onClick={() => handleLauncherEntry(entry)}
        className="group relative flex min-h-[104px] w-full min-w-0 items-center gap-3.5 overflow-hidden rounded-xl border border-slate-200/90 bg-white/95 p-3.5 text-start shadow-xs transition-all hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 sm:min-h-[112px] sm:p-4"
      >
        {bar && (
          <span
            aria-hidden="true"
            className={`absolute inset-x-0 top-0 h-1 origin-left scale-x-0 transition-transform duration-300 group-hover:scale-x-100 ${bar}`}
          />
        )}
        <span
          data-art={isTopLevelArt ? entry.id : undefined}
          className="win11-launcher-icon relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-105 sm:h-14 sm:w-14"
        >
          {isTopLevelArt ? (
            <LauncherAppArt id={entry.id} />
          ) : (
            <Icon strokeWidth={1.75} className="relative z-10 h-5 w-5 text-blue-700 sm:h-6 sm:w-6" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm font-bold text-slate-900 group-hover:text-blue-700">{label}</span>
            {showCardSummary && summary?.badge ? (
              <span
                className={`shrink-0 truncate rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${badgeToneClass(summary.badge.tone)}`}
              >
                {summary.badge.label}
              </span>
            ) : categoryText ? (
              <span className="shrink-0 truncate rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                {categoryText}
              </span>
            ) : null}
          </div>
          {showCardSummary && (
            <div className="mt-0.5 flex min-w-0 flex-col">
              <span className="truncate font-mono text-xs font-bold tabular-nums text-slate-700">
                {summary.headline}
              </span>
              <span className="truncate text-[11px] text-slate-400">{summary.headlineCaption}</span>
            </div>
          )}
        </div>
        <ChevronRight
          className={`h-4 w-4 shrink-0 text-slate-300 transition-transform group-hover:text-blue-600 ${
            language === 'ar' ? 'rotate-180 group-hover:-translate-x-0.5' : 'group-hover:translate-x-0.5'
          }`}
        />
      </button>
    );
  };

  const badgeToneClass = (tone: 'emerald' | 'amber' | 'red' | 'blue' | 'slate') => {
    if (tone === 'emerald') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    if (tone === 'amber') return 'border-amber-200 bg-amber-50 text-amber-800';
    if (tone === 'red') return 'border-red-200 bg-red-50 text-red-700';
    if (tone === 'blue') return 'border-blue-200 bg-blue-50 text-blue-700';
    return 'border-slate-200 bg-slate-100 text-slate-600';
  };

  const metricToneClass = (tone?: 'emerald' | 'amber' | 'red' | 'blue') => {
    if (tone === 'emerald') return 'text-emerald-700';
    if (tone === 'amber') return 'text-amber-700';
    if (tone === 'red') return 'text-red-600';
    if (tone === 'blue') return 'text-blue-700';
    return 'text-slate-800';
  };

  return (
    <>
      <header
        style={
          rposTicketWidth && !showLauncher
            ? ({ '--rpos-ticket-width': `${rposTicketWidth}px` } as React.CSSProperties)
            : undefined
        }
        className={`win11-titlebar no-print relative h-14 min-w-0 overflow-hidden bg-white border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 shrink-0 ${
          rposTicketWidth && !showLauncher ? 'rpos-topbar' : ''
        } ${
          showLauncher ? 'z-[70]' : 'z-[30]'
        }`}
      >
        {/* Zone 1: Brand title & Menu Toggle */}
        <div className="flex min-w-0 shrink items-center gap-1.5 sm:gap-3">
          <button
            type="button"
            onClick={() => {
              if (usesSideNav) {
                onToggleSideNav?.();
                return;
              }
              if (showLauncher) {
                closeLauncher();
              } else {
                setOpenNavigationGroup(null);
                onSettingsComponentChange(false);
                setShowLauncher(true);
              }
            }}
            className="p-1.5 -ml-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
            aria-label={
              usesSideNav
                ? (language === 'ar' ? 'تبديل قائمة التنقل' : 'Toggle navigation panel')
                : (language === 'ar' ? 'فتح مشغل التطبيقات' : 'Open app launcher')
            }
            aria-expanded={usesSideNav ? sideNavOpen : showLauncher}
          >
            <Menu className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              handleSelectNavigationTab(
                appScreenMode === 'erp' || appScreenMode === 'flyerp' ? 'sales-entry' : 'register'
              );
              onSettingsLauncherChange(false);
              onSettingsComponentChange(false);
            }}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded flex items-center gap-1.5"
          >
            <span>apt<span className={appName === 'aptERP' ? 'text-violet-700' : appName === 'aptFlyERP' ? 'text-emerald-700' : 'text-blue-700'}>{appName.slice(3)}</span></span>
          </button>
          {activePageLabel && !(appScreenMode === 'erp' && activeTab === 'sales-entry' && !isLauncherVisible && erpTickets) && (
            <span className="hidden truncate border-s border-slate-200 ps-2 text-xs font-medium leading-none text-slate-600 sm:inline-flex sm:items-center sm:ps-3">
              {activePageLabel}
            </span>
          )}
          {(activeTab === 'register' || activeTab === 'sales-entry' || activeTab === 'return-register') && (
            <span
              className={`inline-flex shrink-0 items-center border-s border-slate-200 ps-2 text-xs font-semibold leading-none tracking-wide sm:ps-3 ${
                billingInvoiceType === 'B2B' ? 'text-violet-700' : 'text-slate-600'
              }`}
              title={
                billingInvoiceType === 'B2B'
                  ? (language === 'ar' ? 'فاتورة / إشعار ضريبي قياسي (عميل لديه رقم ضريبي)' : 'Standard Tax Document (VAT-registered customer)')
                  : (language === 'ar' ? 'فاتورة / إشعار ضريبي مبسط (عميل أفراد / نقدي)' : 'Simplified Tax Document (Walk-in / consumer)')
              }
            >
              {activeTab === 'return-register'
                ? billingInvoiceType === 'B2B'
                  ? (language === 'ar' ? 'B2B · إشعار دائن' : 'B2B · Credit Note')
                  : (language === 'ar' ? 'B2C · إشعار دائن' : 'B2C · Credit Note')
                : billingInvoiceType === 'B2B'
                  ? (language === 'ar' ? 'B2B · ضريبية' : 'B2B · Tax Invoice')
                  : (language === 'ar' ? 'B2C · مبسطة' : 'B2C · Simplified')}
            </span>
          )}
          {billingInvoiceNumber && (activeTab === 'register' || activeTab === 'sales-entry') && (
            <span className="inline-flex shrink-0 items-center border-s border-slate-200 ps-2 font-mono text-xs font-extrabold leading-none text-slate-900 sm:ps-3">
              {billingInvoiceNumber}
            </span>
          )}
          {(enableTableManagement || enableOrderManagement) && (
            <div className="flex shrink-0 items-center gap-1 border-s border-slate-200 ps-2 sm:ps-3">
              {enableTableManagement && (
                <button
                  type="button"
                  onClick={() => {
                    closeLauncher();
                    onSelectTab('tables');
                  }}
                  className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-bold transition-colors ${
                    activeTab === 'tables'
                      ? 'bg-blue-700 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <UtensilsCrossed className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{language === 'ar' ? 'الطاولات' : 'Tables'}</span>
                  {occupiedTablesCount > 0 && (
                    <span className={`rounded-full px-1.5 font-mono text-[10px] ${activeTab === 'tables' ? 'bg-white/25 text-white' : 'bg-amber-500 text-white'}`}>
                      {occupiedTablesCount}
                    </span>
                  )}
                </button>
              )}
              {enableOrderManagement && (
                <button
                  type="button"
                  onClick={() => {
                    closeLauncher();
                    onSelectTab('orders-board');
                  }}
                  className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-bold transition-colors ${
                    activeTab === 'orders-board'
                      ? 'bg-blue-700 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{language === 'ar' ? 'الطلبات' : 'Orders'}</span>
                  {activeRunningOrdersCount > 0 && (
                    <span className={`rounded-full px-1.5 font-mono text-[10px] ${activeTab === 'orders-board' ? 'bg-white/25 text-white' : 'bg-blue-700 text-white'}`}>
                      {activeRunningOrdersCount}
                    </span>
                  )}
                </button>
              )}
            </div>
          )}
          {purchaseVoucherNumber && activeTab === 'purchases' && (
            <span className="border-l border-slate-200 pl-2 font-mono text-[10px] font-semibold text-slate-700 sm:pl-3">
              {purchaseVoucherNumber}
            </span>
          )}
          {purchaseVendor && activeTab === 'purchases' && (
            <div
              className="min-w-0 border-l border-slate-200 pl-2 text-[10px] leading-4 text-slate-600 sm:pl-3"
              dir={language === 'ar' ? 'rtl' : 'ltr'}
            >
              <div className="max-w-[180px] truncate font-semibold text-slate-800" title={purchaseVendor.name}>
                {purchaseVendor.name}
              </div>
              <div className="flex gap-2 whitespace-nowrap">
                <span>{language === 'ar' ? 'الرقم الضريبي' : 'VAT'}: {purchaseVendor.taxNumber || '—'}</span>
                <span
                  className="font-semibold text-amber-700"
                  title={
                    purchaseVendor.partialCount > 0
                      ? (language === 'ar'
                        ? 'تُحتسب الفواتير المدفوعة جزئياً بكامل قيمتها لعدم تسجيل المبلغ المدفوع.'
                        : 'Partially paid invoices are counted at full value because the paid amount is not recorded.')
                      : undefined
                  }
                >
                  {language === 'ar' ? 'الرصيد المستحق' : 'Pending balance'}: {purchaseVendor.currencySymbol}{purchaseVendor.pendingBalance.toFixed(2)}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Zone 2: ERP Multi-Ticket Tabs */}
        {appScreenMode === 'erp' && activeTab === 'sales-entry' && !isLauncherVisible && erpTickets && hasTabPermission('sales-entry') && (
          <div
            role="tablist"
            aria-label={language === 'ar' ? 'فواتير البيع المفتوحة' : 'Open sales tickets'}
            className="flex min-w-0 flex-1 items-end gap-1 self-end overflow-x-auto border-s border-slate-200/80 ps-2 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {erpTickets.map((ticket) => {
              const isSelectedOnScreen =
                ticket.isActive && activeTab === 'sales-entry' && !isLauncherVisible;
              const showHoldDot = ticket.isHeld || (!ticket.isActive && ticket.itemCount > 0);
              const displayLabel = language === 'ar' ? `فاتورة #${ticket.tabNumber}` : ticket.label;
              return (
                <div
                  key={ticket.id}
                  className={`group flex shrink-0 items-center rounded-t-lg border border-b-0 text-xs transition-all ${
                    isSelectedOnScreen
                      ? 'h-9 border-slate-300 bg-white font-semibold text-slate-900 shadow-[0_-1px_3px_rgba(15,23,42,0.06)]'
                      : 'h-8 border-slate-200/80 bg-slate-100/85 font-medium text-slate-600 hover:bg-slate-200/75 hover:text-slate-900'
                  }`}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isSelectedOnScreen}
                    onClick={() => {
                      handleSelectNavigationTab('sales-entry');
                      onSettingsLauncherChange(false);
                      onSettingsComponentChange(false);
                      onSelectErpTicket?.(ticket.id);
                    }}
                    title={
                      showHoldDot
                        ? (language === 'ar' ? `${displayLabel} (معلقة)` : `${displayLabel} (On Hold)`)
                        : displayLabel
                    }
                    className="flex h-full items-center gap-1.5 px-2.5 text-left focus:outline-none"
                  >
                    {showHoldDot && (
                      <span
                        className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
                        aria-hidden="true"
                      />
                    )}
                    <span className="whitespace-nowrap">{displayLabel}</span>
                    {ticket.customerName && (
                      <span className="max-w-[88px] truncate text-[11px] font-normal text-slate-500">
                        · {ticket.customerName}
                      </span>
                    )}
                    {ticket.itemCount > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none ${
                          isSelectedOnScreen
                            ? 'bg-violet-600 text-white'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {ticket.itemCount}
                      </span>
                    )}
                  </button>
                  {erpTickets.length > 1 && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onCloseErpTicket?.(ticket.id);
                      }}
                      title={language === 'ar' ? 'إغلاق الفاتورة' : 'Close ticket'}
                      aria-label={language === 'ar' ? 'إغلاق الفاتورة' : 'Close ticket'}
                      className="me-1 rounded p-0.5 text-slate-400 transition-colors hover:bg-red-100 hover:text-red-700"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => {
                handleSelectNavigationTab('sales-entry');
                onSettingsLauncherChange(false);
                onSettingsComponentChange(false);
                onAddErpTicket?.();
              }}
              title={
                language === 'ar'
                  ? 'فتح فاتورة جديدة وتعليق الحالية'
                  : 'Open new ticket (hold current)'
              }
              aria-label={
                language === 'ar'
                  ? 'فتح فاتورة جديدة وتعليق الحالية'
                  : 'Open new ticket (hold current)'
              }
              className="mb-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-100/90 text-slate-700 transition-colors hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.4} />
            </button>
          </div>
        )}

        {currentUser && (
          <div
            className="flex min-w-0 shrink-0 items-center gap-1.5"
          >
            {currentUser.demoMode && (
              <span
                className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-bold ${
                  isFlyErpMode
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-amber-200 bg-amber-50 text-amber-800'
                }`}
                aria-label={
                  demoSecondsRemaining === null
                    ? (language === 'ar' ? 'وضع تجريبي' : 'Demo Mode')
                    : `Demo time remaining ${formatDemoCountdown(demoSecondsRemaining)}`
                }
                title={language === 'ar' ? 'وضع تجريبي' : 'Demo Mode'}
              >
                {language === 'ar' ? 'وضع تجريبي' : 'Demo Mode'}
                {demoSecondsRemaining !== null && (
                  <span className="ml-1 font-mono">{formatDemoCountdown(demoSecondsRemaining)}</span>
                )}
              </span>
            )}
            {amcStatus && (
              <span
                className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-bold ${amcStatus.className}`}
                role={amcExpiryDays !== null && amcExpiryDays >= 0 && amcExpiryDays <= 10 ? 'status' : undefined}
              >
                {amcStatus.label}
              </span>
            )}
            <div
              className="flex min-w-0 max-w-[240px] sm:max-w-[320px] cursor-pointer items-center gap-1.5 px-1"
              onDoubleClick={toggleLanguage}
              title={
                registeredSystem && !currentUser.demoMode
                  ? (language === 'ar'
                      ? `${businessDisplayName} — نظام مرخّص وموثّق (انقر مرتين لتغيير اللغة)`
                      : `${businessDisplayName} — Verified Licensed Business (Double-click to switch language)`)
                  : (language === 'ar'
                      ? `${businessDisplayName} — وضع تجريبي (انقر مرتين لتغيير اللغة)`
                      : `${businessDisplayName} — Demo Mode (Double-click to switch language)`)
              }
            >
              <span className="truncate text-xs font-bold text-slate-900">
                {businessDisplayName}
              </span>
              {registeredSystem && !currentUser.demoMode ? (
                <span
                  className="inline-flex shrink-0 items-center"
                  aria-label={language === 'ar' ? 'موثّق' : 'Verified'}
                >
                  <BadgeCheck className="h-[18px] w-[18px] fill-emerald-600 text-white" strokeWidth={2.4} />
                </span>
              ) : (
                <span
                  className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-amber-600"
                  aria-label={language === 'ar' ? 'تجريبي' : 'Demo'}
                >
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-500" strokeWidth={2.3} />
                  <span>{language === 'ar' ? 'تجريبي' : 'Demo'}</span>
                </span>
              )}
            </div>
          </div>
        )}

      </header>

      {!usesSideNav && showLauncher && (
        <div
          className="app-launcher-backdrop fixed inset-x-0 bottom-0 top-14 z-[60] flex items-start justify-center bg-white p-0 sm:px-4 sm:pb-0 sm:pt-0"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeLauncher();
          }}
        >
          <div
            dir={language === 'ar' ? 'rtl' : 'ltr'}
            className="win11-start-panel relative flex h-full max-h-full w-full max-w-7xl flex-col overflow-hidden rounded-t-2xl p-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:rounded-3xl sm:px-7 sm:pb-1 sm:pt-2"
            style={launcherBackgroundDataUrl
              ? {
                  backgroundImage: `linear-gradient(var(--theme-launcher-image-overlay), var(--theme-launcher-image-overlay)), url("${launcherBackgroundDataUrl}")`,
                  backgroundPosition: 'center',
                  backgroundSize: 'cover',
                }
              : undefined}
          >
            {selectedHubModule?.id === 'settings' ? (
              <>
                <nav
                  className="mb-3 flex shrink-0 items-center gap-1 border-b border-slate-300 pb-2.5 text-sm sm:mb-5 sm:pb-4"
                  aria-label={language === 'ar' ? 'مسار التنقل' : 'Breadcrumb'}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setOpenNavigationGroup(null);
                      onSettingsLauncherChange(false);
                      onSettingsComponentChange(false);
                    }}
                    className="font-medium text-slate-600 hover:text-blue-700"
                  >
                    {language === 'ar' ? 'القائمة' : 'Menu'}
                  </button>
                  <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  {showSettingsComponent ? (
                    <button
                      type="button"
                      onClick={() => onSettingsComponentChange(false)}
                      className="font-medium text-slate-600 hover:text-blue-700"
                    >
                      {language === 'ar' ? selectedHubModule.labelAr : selectedHubModule.label}
                    </button>
                  ) : (
                    <span aria-current="page" className="font-semibold text-slate-900">
                      {language === 'ar' ? selectedHubModule.labelAr : selectedHubModule.label}
                    </span>
                  )}
                  {showSettingsComponent && (
                    <>
                      <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      <span aria-current="page" className="font-semibold text-slate-900">
                        {settingsSectionLabel[activeSettingsSection]}
                      </span>
                    </>
                  )}
                </nav>
                {showSettingsComponent ? (
                  <div className="flex min-h-0 flex-1 flex-col">{settingsWorkspace}</div>
                ) : (
                  <nav
                    className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
                    aria-label={language === 'ar' ? 'مكونات الإعدادات' : 'Settings components'}
                    role="tablist"
                  >
                    <div className="[&_.settings-section-tabs]:!w-full [&_.settings-section-tabs]:flex-wrap">
                      <SettingsSectionTabs
                        activeSection={null}
                        appScreenMode={appScreenMode}
                        isAdmin={currentUser?.role === 'admin'}
                        isAppAdmin={isAppAdmin}
                        onSelect={(section) => {
                          onSettingsSectionChange(section);
                          onSettingsComponentChange(true);
                        }}
                      />
                    </div>
                  </nav>
                )}
              </>
            ) : selectedHubModule ? (
              <>
                <nav
                  className="mb-3 flex shrink-0 items-center gap-1 border-b border-slate-300 pb-2.5 text-sm sm:mb-5 sm:pb-4"
                  aria-label={language === 'ar' ? 'مسار التنقل' : 'Breadcrumb'}
                >
                  <button
                    type="button"
                    onClick={() => setOpenNavigationGroup(null)}
                    className="font-medium text-slate-600 hover:text-blue-700"
                  >
                    {language === 'ar' ? 'القائمة' : 'Menu'}
                  </button>
                  <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  <span aria-current="page" className="font-semibold text-slate-900">
                    {language === 'ar' ? selectedHubModule.labelAr : selectedHubModule.label}
                  </span>
                </nav>
                <nav
                  className="settings-section-navigation min-h-0 flex-1 overflow-y-auto overscroll-contain"
                  aria-label={language === 'ar' ? 'مكونات القسم' : 'Section components'}
                  role="tablist"
                >
                  <div className="settings-section-tabs !w-full flex-wrap">
                    {selectedHubModule.destinations.map((destination, index) => {
                      const label = language === 'ar' ? destination.labelAr : destination.label;
                      const isActive = index === 0;
                      return (
                        <button
                          key={`${selectedHubModule.id}-${destination.label}`}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          disabled={Boolean(destination.comingSoon)}
                          onClick={() => {
                            if (destination.reportTab && onSelectReport) {
                              onSelectReport(destination.reportTab);
                              setShowLauncher(false);
                              setOpenNavigationGroup(null);
                            } else if (destination.tab) {
                              handleSelectNavigationTab(destination.tab);
                            }
                          }}
                          className={`settings-section-tab${isActive ? ' is-active' : ''}`}
                          title={destination.comingSoon
                            ? `${label} - ${language === 'ar' ? 'ترقية' : 'Upgrade'}`
                            : label}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </nav>
              </>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:gap-4">
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <div className="flex min-w-[220px] w-full max-w-[410px] flex-1 items-center gap-2">
                    <div className="relative min-w-0 flex-1">
                      <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                      />
                      <input
                        type="search"
                        value={launcherSearch}
                        onChange={(event) => setLauncherSearch(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && filteredLauncherItems[0]) {
                            handleLauncherEntry(filteredLauncherItems[0]);
                          }
                        }}
                        placeholder={language === 'ar' ? 'ابحث عن شاشة أو تقرير أو إعداد...' : 'Search screens, reports, or settings...'}
                        aria-label={language === 'ar' ? 'بحث في الوحدات' : 'Search modules'}
                        className="w-full rounded-xl border border-slate-200 bg-white/95 py-2 pe-3 ps-9 text-sm text-slate-900 shadow-2xs placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                      />
                    </div>
                    {hasTabPermission('settings') && (
                      <button
                        type="button"
                        title={language === 'ar' ? 'الإعدادات' : 'Settings'}
                        aria-label={language === 'ar' ? 'الإعدادات' : 'Settings'}
                        onClick={() => {
                          handleSelectNavigationTab('settings');
                          setLauncherSearch('');
                        }}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white/95 text-slate-600 shadow-2xs transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <SettingsIcon className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {/* Quick Layout Mode Switcher */}
                  <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white/90 p-0.5 shadow-2xs">
                    {(
                      [
                        { id: 'clean' as const, icon: Grid2x2, title: language === 'ar' ? 'أيقونات نظيفة' : 'Clean Icons' },
                        { id: 'compact' as const, icon: LayoutList, title: language === 'ar' ? 'بطاقات مدمجة' : 'Compact Tiles' },
                        { id: 'dashboard' as const, icon: LayoutGrid, title: language === 'ar' ? 'بطاقات لوحة التحكم' : 'Dashboard Cards' },
                      ] as const
                    ).map((m) => {
                      const MIcon = m.icon;
                      const active = launcherConfig.layoutMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          title={m.title}
                          aria-label={m.title}
                          onClick={() => updateLauncherConfig({ ...launcherConfig, layoutMode: m.id })}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${
                            active
                              ? 'bg-blue-700 text-white shadow-xs'
                              : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                          }`}
                        >
                          <MIcon className="h-3.5 w-3.5" />
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setCustomizeLauncherOpen(true)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-3 text-xs font-bold text-slate-700 shadow-2xs transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>{language === 'ar' ? 'تخصيص' : 'Customize'}</span>
                  </button>

                  {currentUser && (
                    <div className={`flex min-w-0 shrink-0 items-center gap-3 ${language === 'ar' ? 'order-first' : 'ml-auto'}`}>
                      <div
                        className="flex min-w-0 cursor-pointer items-center gap-2.5"
                        onDoubleClick={toggleLanguage}
                        title={language === 'ar' ? 'انقر مرتين لتغيير اللغة' : 'Double-click to switch language'}
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold uppercase text-white shadow-xs">
                          {(currentUser.displayName || currentUser.username || 'U').slice(0, 2)}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-slate-900">
                            {currentUser.displayName || currentUser.username}
                          </div>
                          <div className="truncate text-[11px] text-slate-500">
                            {currentUser.username} · {currentUser.role}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          closeLauncher();
                          onLogout();
                        }}
                        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 text-xs font-bold text-red-700 shadow-2xs transition-colors hover:bg-red-600 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
                        aria-label={language === 'ar' ? 'تسجيل الخروج' : 'Log out'}
                      >
                        <LogOut className="h-3.5 w-3.5" strokeWidth={2.2} />
                        <span>{language === 'ar' ? 'تسجيل الخروج' : 'Log Out'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {filteredLauncherItems.length === 0 && (
                  <div className="py-10 text-center text-sm text-slate-400">
                    {language === 'ar' ? 'لا توجد وحدات مطابقة' : 'No matching modules'}
                  </div>
                )}

                <div className="shrink-0 space-y-4">
                  {launcherQuery ? (
                    filteredLauncherItems.length > 0 && (
                      <section aria-label={language === 'ar' ? 'نتائج البحث' : 'Matching Modules'}>
                        <div className="mb-2 flex items-center gap-2 px-0.5">
                          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-blue-500" />
                          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            {language === 'ar'
                              ? `نتائج البحث (${filteredLauncherItems.length})`
                              : `Matching Modules (${filteredLauncherItems.length})`}
                          </h3>
                          <span aria-hidden="true" className="h-px flex-1 bg-slate-200/80" />
                        </div>
                        <div className="launcher-grid grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-4">
                          {filteredLauncherItems.map((entry) => renderLauncherTile(entry, 'bg-blue-500'))}
                        </div>
                      </section>
                    )
                  ) : (
                    <>
                      {pinnedLauncherItems.length > 0 && (
                        <section aria-label={language === 'ar' ? 'المفضلة المثبتة' : 'Pinned Favorites'}>
                          <div className="mb-2 flex items-center gap-2 px-0.5">
                            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                              {language === 'ar' ? 'المفضلة السريعة' : 'Quick Favorites'}
                            </h3>
                            <span aria-hidden="true" className="h-px flex-1 bg-slate-200/80" />
                          </div>
                          <div className={`launcher-grid grid w-full gap-2.5 sm:gap-3 ${launcherGridColsClass}`}>
                            {pinnedLauncherItems.map((entry) => renderLauncherTile(entry, 'bg-amber-400'))}
                          </div>
                        </section>
                      )}

                      {launcherConfig.groupStyle === 'flat' ? (
                        <section aria-label={language === 'ar' ? 'جميع الشاشات' : 'All Modules'}>
                          <div className="mb-2 flex items-center gap-2 px-0.5">
                            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-blue-500" />
                            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                              {language === 'ar' ? 'الشاشات' : 'All Modules'}
                            </h3>
                            <span aria-hidden="true" className="h-px flex-1 bg-slate-200/80" />
                          </div>
                          <div className={`launcher-grid grid w-full gap-2.5 sm:gap-3 ${launcherGridColsClass}`}>
                            {flatVisibleLauncherItems.map((entry) => renderLauncherTile(entry, 'bg-blue-500'))}
                          </div>
                        </section>
                      ) : (
                        groupedLauncherSections.map((group) => (
                          <section key={group.id} aria-label={language === 'ar' ? group.labelAr : group.label}>
                            <div className="mb-2 flex items-center gap-2 px-0.5">
                              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${group.dot}`} />
                              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                {language === 'ar' ? group.labelAr : group.label}
                              </h3>
                              <span aria-hidden="true" className="h-px flex-1 bg-slate-200/80" />
                            </div>
                            <div className={`launcher-grid grid w-full gap-2.5 sm:gap-3 ${launcherGridColsClass}`}>
                              {group.items.map((entry) => renderLauncherTile(entry, group.bar))}
                            </div>
                          </section>
                        ))
                      )}
                    </>
                  )}
                </div>

                {launcherConfig.showComingSoon && upgradeLauncherItems.length > 0 && (
                  <div className="space-y-2 border-t border-slate-200/80 pt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        {language === 'ar' ? 'وحدات إضافية (ترقية)' : 'Additional Modules (Upgrade)'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {upgradeLauncherItems.map((entry) => {
                        const label = language === 'ar' ? entry.labelAr : entry.label;
                        const accessibleLabel = `${label} - ${language === 'ar' ? 'ترقية' : 'Upgrade'}`;
                        return (
                          <div
                            key={entry.id}
                            aria-label={accessibleLabel}
                            title={accessibleLabel}
                            className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-200/70 bg-white/70 px-3 py-2.5 opacity-65"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                data-art={entry.id}
                                className="win11-launcher-icon relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                              >
                                <LauncherAppArt id={entry.id} />
                              </span>
                              <span className="truncate text-xs font-semibold text-slate-700">
                                {label}
                              </span>
                            </div>
                            <span className="shrink-0 rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                              {language === 'ar' ? 'ترقية' : 'Upgrade'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

          </div>
        </div>
      )}

      {customizeLauncherOpen && (
        <LauncherCustomizeModal
          config={launcherConfig}
          items={activeLauncherItems.map((item) => ({
            id: item.id,
            label: item.label,
            labelAr: item.labelAr,
            comingSoon: item.comingSoon,
          }))}
          isRtl={language === 'ar'}
          onChange={updateLauncherConfig}
          onClose={() => setCustomizeLauncherOpen(false)}
        />
      )}
    </>
  );
};
