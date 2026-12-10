import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TopBar, type LauncherSummaryData, type NavTab } from './components/TopBar';
import { FlyErpSideNav } from './components/FlyErpSideNav';
import { RegisterView } from './components/RegisterView';
import { ErpSalesView } from './components/ErpSalesView';
import {
  countErpTicketItems,
  createErpTicketFromSale,
  createNewErpTicketTab,
  ensureErpRowCapacity,
  isErpTicketDirty,
  loadInitialErpTicketsState,
  renumberErpTicketTabs,
  saveErpTicketsState,
  type ErpSaleRow,
  type ErpTicketTab,
  type ErpTicketTabSummary,
} from './utils/erpTickets';
import { FlyErpSalesView } from './components/FlyErpSalesView';
import { InventoryView } from './components/InventoryView';
import { BarcodePrintView, type BarcodePrefillQueueItem } from './components/BarcodePrintView';
import { GoodsReceiptView } from './components/GoodsReceiptView';
import { RepackingView } from './components/RepackingView';
import { ScrapBuyingView } from './components/ScrapBuyingView';
import { TablesView } from './components/TablesView';
import { OrdersBoardView } from './components/OrdersBoardView';
import { AppLoadingSplash } from './components/AppLoadingSplash';
import { PurchasesView } from './components/PurchasesView';
import {
  PurchaseReturnHistoryView,
} from './components/PurchaseReturnsView';
import { CustomersView } from './components/CustomersView';
import { VendorsView } from './components/VendorsView';
import { SalesHistoryView } from './components/SalesHistoryView';
import { SalesReturnRegisterView } from './components/SalesReturnRegisterView';
import { SalesReturnHistoryView } from './components/SalesReturnHistoryView';
import { ReportsView, type CashbookTab, type ReportTab } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { ZatcaView } from './components/ZatcaView';
import { FilesView } from './components/FilesView';
import { WarrantyView } from './components/WarrantyView';
import { LedgerView } from './components/LedgerView';
import { OpeningBalanceView } from './components/OpeningBalanceView';
import { AccountsHubView } from './components/AccountsHubView';
import { AccountsNavigation } from './components/AccountsNavigation';
import { BankingView } from './components/BankingView';
import { ShiftView } from './components/ShiftView';
import { ThermalReceiptModal } from './components/ThermalReceiptModal';
import { FlyErpSaleCompletionModal } from './components/FlyErpSaleCompletionModal';
import { LoginForm } from './components/LoginForm';
import { DemoRegistrationWindow } from './components/DemoRegistrationWindow';
import {
  AdditionalSystemRegistrationModal,
  type TerminalRegistrationBlockInfo,
} from './components/AdditionalSystemRegistrationModal';
import { PwaStatusBar } from './components/PwaStatusBar';
import {
  applyLocalTerminalPrinterOverrides,
  saveLocalTerminalPrinterPrefsFromSettings,
} from './utils/terminalLocalPrefs';
import {
  CUSTOMER_DISPLAY_CHANNEL,
  getScreenSaverConfigFromSettings,
  postCustomerDisplayMessage,
  type CustomerDisplayMessage,
} from './utils/customerDisplay';
import {
  buildPwaEventSourceUrl,
  getOrCreatePwaSystemCode,
  isRemoteLanBrowser,
} from './utils/pwaClient';
import { LanguageProvider, useLanguage } from './i18n/LanguageContext';
import { DEFAULT_DELIVERY_PLATFORMS } from './types/pos';
import { formatVoucherNumber, resolveVoucherNumberRule } from './utils/voucherNumbering';
import type {
  AppComponentId,
  AppMenuType,
  AppScreenMode,
  AppVersion,
  BankAccount,
  CashbookBillAllocationInput,
  CashbookEntry,
  CashbookOpeningBalance,
  ChartAccount,
  LedgerOpeningBalance,
  Customer,
  DemoActivationResult,
  DemoAccessStatus,
  CreateCashbookEntryInput,
  CreatePurchaseReturnInput,
  CreateSalesReturnVoucherInput,
  InventoryOption,
  Product,
  RestaurantFloor,
  RestaurantTable,
  RunningOrder,
  PurchaseEntry,
  PurchaseReturnVoucher,
  GoodsReceipt,
  CreateGoodsReceiptInput,
  RepackingVoucher,
  CreateRepackingInput,
  ScrapBuyingVoucher,
  Sale,
  SalesOrder,
  SalesQuotation,
  SalesReturnVoucher,
  StoreSettings,
  SettingsSectionId,
  ThemeMode,
  UserSession,
  Vendor,
  VersionComponentPolicies,
  WarrantyClaim,
} from './types/pos';
import { APP_COMPONENTS, APP_VERSIONS } from './types/pos';
import { parseVersionComponentPolicies } from './utils/versionComponentPolicies';
import { shouldAutoFocusForDesktop } from './utils/focusBehavior';
import {
  getStoredAppScreenMode,
  getAppProductName,
  getAppScreenModeFromLocation,
} from './utils/appScreenMode';
import { getSaleAppliedPayment, getSaleBalanceDue } from './utils/saleBalances';
import { getInvoiceDateTime, toLocalDateKey } from './utils/dateFilters';
import {
  getCashbookAccountImpacts,
  getPaymentAccountKind,
  isCashbookOpeningBalanceInitial,
} from './utils/cashbookAccounting';
import { hasAnyModuleAccess, hasModuleAction } from './utils/permissions';

const RPOS_TICKET_WIDTH_KEY = 'counterline_rpos_ticket_width';
const DEFAULT_RPOS_TICKET_WIDTH = 320;

function loadRposTicketWidth(): number {
  try {
    const stored = Number(localStorage.getItem(RPOS_TICKET_WIDTH_KEY));
    return Number.isFinite(stored) && stored >= 150 && stored <= 800
      ? stored
      : DEFAULT_RPOS_TICKET_WIDTH;
  } catch (error) {
    console.error('Failed to restore RPOS ticket width:', error);
    return DEFAULT_RPOS_TICKET_WIDTH;
  }
}

const DEFAULT_SETTINGS: StoreSettings = {
  storeName: '',
  storeNameAr: '',
  crNumber: '',
  address: '',
  buildingNo: '',
  additionalNo: '',
  streetName: '',
  district: '',
  city: '',
  stateProvince: '',
  postalCode: '',
  country: '',
  phone: '',
  email: '',
  taxId: '',
  taxRate: 15.0,
  currencySymbol: 'SAR',
  receiptFooter: 'Thank you for your business!',
  receiptFooterAr: 'شكراً لتسوقكم معنا!',
  invoiceShowBankDetails: false,
  invoiceBankAccountId: null,
  invoiceBankAccountName: '',
  invoiceBankName: '',
  invoiceBankAccountNumber: '',
  invoiceBankSwiftBic: '',
  paperWidth: '80mm',
  printerOnline: true,
  cashierName: 'Cashier / الكاشير',
  taxType: 'inclusive',
  posScreenLayout: 'pos',
  customerDisplayTicketPreviewEnabled: true,
  customerDisplayScreenSaverEnabled: false,
  customerDisplayScreenSaverTimeoutSec: 15,
  customerDisplayScreenSaverSlideDurationSec: 6,
  customerDisplayScreenSaverImages: [],
  productCardWidthIn: 2,
  productCardHeightIn: 3,
  categoryCardWidthIn: 2,
  categoryCardHeightIn: 3,
  catalogCategoryDisplay: 'scroll',
  barcodeScanBeep: true,
  allowNegativeStock: true,
  enableDeliveryPlatforms: false,
  deliveryPlatforms: DEFAULT_DELIVERY_PLATFORMS,
  enableTableManagement: false,
  enableOrderManagement: false,
  roundTotalToFiveCents: false,
  autoPrintReceiptOnSale: true,
  defaultReceiptAction: 'print',
  decimalPoints: 2,
  receiptBarcodeEnabled: true,
  enableStockAlertsOnCheckout: true,
  defaultCustomer: 'Walk-in Customer / عميل نقدي',
  posDefaultSearchField: 'barcode',
  rposDefaultSearchField: 'barcode',
  enableProductImage: false,
  enableFlavorOnBarcodeScan: false,
  allowInvoiceDateEdit: false,
  paymentMethods: ['Cash', 'Card', 'Split'],
  enableKot: false,
  appLanguage: 'en',
  appVersion: 'Standard',
  disabledAppComponents: [],
};

async function readApiResponse(response: Response, operation: string): Promise<unknown> {
  const body = await response.text();
  let payload: unknown;
  try {
    payload = body ? JSON.parse(body) : undefined;
  } catch {
    payload = undefined;
  }

  if (!response.ok) {
    const apiError =
      typeof payload === 'object' && payload !== null && 'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : null;
    const restartHint = response.headers.get('content-type')?.includes('application/json')
      ? ''
      : ' Restart the local POS server to load the latest API routes.';
    throw new Error(apiError || `${operation} failed (HTTP ${response.status}).${restartHint}`);
  }

  if (payload === undefined) {
    throw new Error(
      `${operation} received an empty or invalid response. Restart the local POS server to load the latest API routes.`
    );
  }
  return payload;
}

function isCashbookEntry(value: unknown): value is CashbookEntry {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'id' in value && typeof value.id === 'number' &&
    'entryDate' in value && typeof value.entryDate === 'string' &&
    'direction' in value && (value.direction === 'IN' || value.direction === 'OUT') &&
    'category' in value && typeof value.category === 'string' &&
    'description' in value && typeof value.description === 'string' &&
    'amount' in value && typeof value.amount === 'number' &&
    'reference' in value && typeof value.reference === 'string' &&
    'createdBy' in value && typeof value.createdBy === 'string' &&
    'createdAt' in value && typeof value.createdAt === 'string'
  );
}

function isCashbookOpeningBalance(value: unknown): value is CashbookOpeningBalance {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'entryDate' in value && typeof value.entryDate === 'string' &&
    'amount' in value && typeof value.amount === 'number'
  );
}

function isLedgerOpeningBalance(value: unknown): value is LedgerOpeningBalance {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'accountKey' in value && typeof value.accountKey === 'string' &&
    'entryDate' in value && typeof value.entryDate === 'string' &&
    'amount' in value && typeof value.amount === 'number'
  );
}

function isBankAccount(value: unknown): value is BankAccount {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'id' in value && typeof value.id === 'number' &&
    'name' in value && typeof value.name === 'string' &&
    'bankName' in value && typeof value.bankName === 'string' &&
    'accountNumber' in value && typeof value.accountNumber === 'string' &&
    'createdAt' in value && typeof value.createdAt === 'string'
  );
}

interface AppCloseDialogProps {
  busy: boolean;
  error: string | null;
  onBackupAndClose: () => void;
  onCloseWithoutBackup: () => void;
  onCancel: () => void;
}

const AppCloseDialog: React.FC<AppCloseDialogProps> = ({
  busy,
  error,
  onBackupAndClose,
  onCloseWithoutBackup,
  onCancel,
}) => {
  const { isRtl } = useLanguage();

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/50 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="close-backup-title"
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <h2 id="close-backup-title" className="text-lg font-semibold text-slate-900">
          {isRtl ? 'إنشاء نسخة احتياطية قبل الإغلاق؟' : 'Back up before closing?'}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {isRtl
            ? 'يمكنك حفظ نسخة محلية ورفع نسخة إلى Google Drive إذا كان متصلاً قبل إغلاق aptPOS.'
            : 'Create a local backup and upload a copy to Google Drive if connected before closing aptPOS.'}
        </p>
        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </p>
        )}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {isRtl ? 'العودة إلى التطبيق' : 'Return to app'}
          </button>
          <button
            type="button"
            onClick={onCloseWithoutBackup}
            disabled={busy}
            className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {isRtl ? 'إغلاق دون نسخة' : 'Close without backup'}
          </button>
          <button
            type="button"
            onClick={onBackupAndClose}
            disabled={busy}
            className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60"
          >
            {busy
              ? (isRtl ? 'جارٍ إنشاء النسخة...' : 'Creating backup...')
              : (isRtl ? 'نسخ احتياطي وإغلاق' : 'Back up & close')}
          </button>
        </div>
      </section>
    </div>
  );
};

function isNavigableComponent(
  component: AppComponentId
): component is Extract<AppComponentId, NavTab> {
  switch (component) {
    case 'register':
    case 'inventory':
    case 'purchases':
    case 'purchase-history':
    case 'purchase-return-register':
    case 'purchase-return-history':
    case 'customers':
    case 'vendors':
    case 'sales':
    case 'return-register':
    case 'return-history':
    case 'accounts':
    case 'reports':
    case 'shift':
    case 'files':
      return true;
    default:
      return false;
  }
}

export function App() {
  const launchScreenMode = getAppScreenModeFromLocation() || getStoredAppScreenMode();
  const [runtimeScreenMode, setRuntimeScreenMode] = useState<AppScreenMode | null>(null);
  const [currentUser, setCurrentUser] = useState<UserSession | null>(() => {
    try {
      const stored = sessionStorage.getItem('counterline_user');
      const user = stored ? JSON.parse(stored) : null;
      return user?.username?.toLowerCase() === 'demo' ? null : user;
    } catch {
      return null;
    }
  });


  const [activeTab, setActiveTab] = useState<NavTab>('register');
  const [readOnlyErpInvoiceId, setReadOnlyErpInvoiceId] = useState<number | null>(null);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('general');
  const [showSettingsWorkspace, setShowSettingsWorkspace] = useState(false);
  const [showSettingsComponent, setShowSettingsComponent] = useState(false);
  const [accountsSubtab, setAccountsSubtab] = useState<
    'overview' | 'chart-of-accounts' | 'ledger' | 'opening-balance' | 'customers' | 'vendors'
  >('overview');
  const [selectedLedgerCustomerId, setSelectedLedgerCustomerId] = useState<number | null>(null);
  const [reportsInitialReport, setReportsInitialReport] = useState<ReportTab | null>(null);
  const [openLauncherAfterLogin, setOpenLauncherAfterLogin] = useState(false);
  const [flyErpSideNavOpen, setFlyErpSideNavOpen] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 1280
  );
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 1280) {
        setFlyErpSideNavOpen(true);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  const [loginDemoRegistration, setLoginDemoRegistration] = useState<{
    user: UserSession;
    status: DemoAccessStatus;
  } | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  useLayoutEffect(() => {
    const activeElement = document.activeElement;
    if (
      activeElement instanceof HTMLInputElement ||
      activeElement instanceof HTMLTextAreaElement ||
      activeElement instanceof HTMLSelectElement
    ) {
      activeElement.blur();
    }
  }, [activeTab, settingsSection, showSettingsWorkspace, showSettingsComponent]);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const savedTheme = localStorage.getItem('aptpos_theme');
    return savedTheme === 'dark' || savedTheme === 'medium' ? savedTheme : 'light';
  });
  const [iconOnlyLauncher, setIconOnlyLauncher] = useState(
    () => localStorage.getItem('aptpos_icon_only_launcher_v2') === 'true'
  );
  const [rposTicketWidth, setRposTicketWidth] = useState(loadRposTicketWidth);
  const handleLauncherOpened = useCallback(() => setOpenLauncherAfterLogin(false), []);
  const [products, setProducts] = useState<Product[]>([]);
  const [inventoryOptions, setInventoryOptions] = useState<InventoryOption[]>([]);
  const [inventoryOptionsVersion, setInventoryOptionsVersion] = useState(0);
  const activeProducts = useMemo(
    () => products.filter((p) => p.isActive !== false),
    [products]
  );
  const hiddenCatalogueCategories = useMemo(
    () =>
      new Set(
        inventoryOptions
          .filter((opt) => opt.type === 'category' && opt.hideFromCatalogue === true)
          .map((opt) => opt.value.trim().toLowerCase())
      ),
    [inventoryOptions]
  );
  const salesProducts = useMemo(
    () =>
      activeProducts.filter(
        (p) =>
          p.showInSales !== false &&
          !hiddenCatalogueCategories.has((p.category || '').trim().toLowerCase())
      ),
    [activeProducts, hiddenCatalogueCategories]
  );
  const purchaseProducts = useMemo(
    () => activeProducts.filter((p) => p.showInPurchase !== false),
    [activeProducts]
  );
  const [sales, setSales] = useState<Sale[]>([]);
  const [salesDrafts, setSalesDrafts] = useState<Sale[]>([]);
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([]);
  const [salesOrderTicket, setSalesOrderTicket] = useState<ErpTicketTab>(() =>
    createNewErpTicketTab(1)
  );
  const [salesQuotations, setSalesQuotations] = useState<SalesQuotation[]>([]);
  const [goodsReceipts, setGoodsReceipts] = useState<GoodsReceipt[]>([]);
  const [repackings, setRepackings] = useState<RepackingVoucher[]>([]);
  const [scrapBuyings, setScrapBuyings] = useState<ScrapBuyingVoucher[]>([]);
  const [restaurantFloors, setRestaurantFloors] = useState<RestaurantFloor[]>([]);
  const [restaurantTables, setRestaurantTables] = useState<RestaurantTable[]>([]);
  const [runningOrders, setRunningOrders] = useState<RunningOrder[]>([]);
  const [activeTableContext, setActiveTableContext] = useState<{
    table: RestaurantTable | null;
    order: RunningOrder | null;
    requestId: number;
  } | null>(null);
  const [barcodePrefillItems, setBarcodePrefillItems] = useState<BarcodePrefillQueueItem[] | null>(null);
  const [prefillPurchaseGrns, setPrefillPurchaseGrns] = useState<GoodsReceipt[] | null>(null);
  const [salesQuotationTicket, setSalesQuotationTicket] = useState<ErpTicketTab>(() =>
    createNewErpTicketTab(1)
  );
  const [salesReturnVouchers, setSalesReturnVouchers] = useState<SalesReturnVoucher[]>([]);
  const [cashbookEntries, setCashbookEntries] = useState<CashbookEntry[]>([]);
  const [cashbookSettlementTarget, setCashbookSettlementTarget] = useState<{
    direction: 'IN' | 'OUT';
    partyName: string;
    voucherType: 'SALE' | 'PURCHASE';
    voucherId: number;
    voucherNumber: string;
    balanceDue: number;
  } | null>(null);
  const [cashbookOpeningBalance, setCashbookOpeningBalance] =
    useState<CashbookOpeningBalance | null>(null);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [chartAccounts, setChartAccounts] = useState<ChartAccount[]>([]);
  const [ledgerOpeningBalances, setLedgerOpeningBalances] = useState<LedgerOpeningBalance[]>([]);
  const [cashbookModalOpen, setCashbookModalOpen] = useState(false);
  const [cashbookModalTab, setCashbookModalTab] = useState<CashbookTab>('RECEIPT');
  const [salesInvoicePrintSettingsOpen, setSalesInvoicePrintSettingsOpen] = useState(false);
  const [initialReturnSales, setInitialReturnSales] = useState<Sale[]>([]);
  const [editingReturnVoucher, setEditingReturnVoucher] = useState<SalesReturnVoucher | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [purchases, setPurchases] = useState<PurchaseEntry[]>([]);
  const [purchaseReturnVouchers, setPurchaseReturnVouchers] = useState<PurchaseReturnVoucher[]>([]);
  const [warrantyClaims, setWarrantyClaims] = useState<WarrantyClaim[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);
  const [isClientTerminal, setIsClientTerminal] = useState(false);
  const [terminalBusinessName, setTerminalBusinessName] = useState('');
  const [terminalBlockInfo, setTerminalBlockInfo] = useState<TerminalRegistrationBlockInfo | null>(null);
  const [billingInvoiceType, setBillingInvoiceType] = useState<'B2B' | 'B2C'>('B2C');
  const [erpTicketsState, setErpTicketsState] = useState(loadInitialErpTicketsState);
  const erpTickets = erpTicketsState.tabs;
  const activeErpTicketId = erpTicketsState.activeTabId;
  const activeErpTicket = useMemo(
    () =>
      erpTickets.find((tab) => tab.id === activeErpTicketId) ||
      erpTickets[0] ||
      createNewErpTicketTab(1, 'erp-tab-1'),
    [erpTickets, activeErpTicketId]
  );
  const erpTicketsPersistenceRef = useRef({
    tabs: erpTickets,
    activeTabId: activeErpTicket.id,
  });
  erpTicketsPersistenceRef.current = {
    tabs: erpTickets,
    activeTabId: activeErpTicket.id,
  };

  useEffect(() => {
    const pendingState = erpTicketsPersistenceRef.current;
    const timeoutId = window.setTimeout(
      () => saveErpTicketsState(pendingState.tabs, pendingState.activeTabId),
      250
    );
    return () => window.clearTimeout(timeoutId);
  }, [erpTickets, activeErpTicket.id]);

  useEffect(() => {
    const persistLatestTickets = () => {
      const current = erpTicketsPersistenceRef.current;
      saveErpTicketsState(current.tabs, current.activeTabId);
    };
    window.addEventListener('pagehide', persistLatestTickets);
    return () => window.removeEventListener('pagehide', persistLatestTickets);
  }, []);

  const handleUpdateActiveErpTicket = useCallback(
    (updater: (current: ErpTicketTab) => ErpTicketTab) => {
      setErpTicketsState((prev) => {
        const targetId = prev.activeTabId;
        return {
          ...prev,
          tabs: prev.tabs.map((tab) => (tab.id === targetId ? updater(tab) : tab)),
        };
      });
    },
    []
  );

  const handleSelectErpTicket = useCallback((ticketId: string) => {
    setErpTicketsState((prev) => {
      if (prev.activeTabId === ticketId) return prev;
      return {
        activeTabId: ticketId,
        tabs: prev.tabs.map((tab) => {
          if (tab.id === ticketId) return { ...tab, isHeld: false };
          if (tab.id === prev.activeTabId && isErpTicketDirty(tab)) {
            return { ...tab, isHeld: true };
          }
          return tab;
        }),
      };
    });
    setActiveTab('sales-entry');
    postCustomerDisplayMessage({ type: 'ticket-opened' });
  }, []);

  const handleAddErpTicket = useCallback(() => {
    setErpTicketsState((prev) => {
      const updatedExisting = prev.tabs.map((tab) =>
        tab.id === prev.activeTabId && isErpTicketDirty(tab)
          ? { ...tab, isHeld: true }
          : tab
      );
      const newTab = createNewErpTicketTab(updatedExisting.length + 1);
      return {
        activeTabId: newTab.id,
        tabs: renumberErpTicketTabs([...updatedExisting, newTab]),
      };
    });
    setActiveTab('sales-entry');
    postCustomerDisplayMessage({ type: 'ticket-opened' });
  }, []);

  const handleCloseErpTicket = useCallback(
    (ticketId: string) => {
      const target = erpTickets.find((tab) => tab.id === ticketId);
      if (!target) return;
      if (isErpTicketDirty(target)) {
        const itemCount = countErpTicketItems(target);
        const isAr = settings.appLanguage === 'ar';
        const message = isAr
          ? `هل تريد إغلاق وتجاهل فاتورة #${target.tabNumber}${itemCount > 0 ? ` (${itemCount} أصناف)` : ''}؟`
          : `Discard ${target.label}${itemCount > 0 ? ` with ${itemCount} item(s)` : ''}?`;
        if (!window.confirm(message)) return;
      }
      setErpTicketsState((prev) => {
        if (prev.tabs.length <= 1) {
          const resetTab = createNewErpTicketTab(1);
          return { tabs: [resetTab], activeTabId: resetTab.id };
        }
        const remaining = renumberErpTicketTabs(prev.tabs.filter((tab) => tab.id !== ticketId));
        const nextActiveId =
          prev.activeTabId === ticketId
            ? remaining[remaining.length - 1].id
            : prev.activeTabId;
        return {
          activeTabId: nextActiveId,
          tabs: remaining.map((tab) =>
            tab.id === nextActiveId ? { ...tab, isHeld: false } : tab
          ),
        };
      });
    },
    [erpTickets, settings.appLanguage]
  );

  const handleClearActiveErpTicket = useCallback(() => {
    setErpTicketsState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) =>
        tab.id === prev.activeTabId
          ? {
              ...createNewErpTicketTab(tab.tabNumber, tab.id),
              label: tab.label,
            }
          : tab
      ),
    }));
  }, []);

  const handleCompleteActiveErpTicket = useCallback(() => {
    setErpTicketsState((prev) => {
      const remaining = prev.tabs.filter((tab) => tab.id !== prev.activeTabId);
      if (remaining.length === 0) {
        const fresh = createNewErpTicketTab(1);
        return { tabs: [fresh], activeTabId: fresh.id };
      }
      const existingEmpty = remaining.find((tab) => !isErpTicketDirty(tab));
      if (existingEmpty) {
        const renumbered = renumberErpTicketTabs(remaining);
        return { tabs: renumbered, activeTabId: existingEmpty.id };
      }
      const fresh = createNewErpTicketTab(remaining.length + 1);
      const renumbered = renumberErpTicketTabs([...remaining, fresh]);
      return { tabs: renumbered, activeTabId: fresh.id };
    });
  }, []);

  const handleLoadErpDraft = useCallback(
    (draft: Sale) => {
      const isAr = settings.appLanguage === 'ar';
      setErpTicketsState((prev) => {
        const alreadyOpen = prev.tabs.find((tab) => tab.editingSaleId === draft.id);
        if (alreadyOpen) {
          return {
            activeTabId: alreadyOpen.id,
            tabs: prev.tabs.map((tab) => {
              if (tab.id === alreadyOpen.id) return { ...tab, isHeld: false };
              if (tab.id === prev.activeTabId && isErpTicketDirty(tab)) {
                return { ...tab, isHeld: true };
              }
              return tab;
            }),
          };
        }

        const currentActive = prev.tabs.find((tab) => tab.id === prev.activeTabId);
        const blankTab =
          (currentActive && !isErpTicketDirty(currentActive) ? currentActive : undefined) ||
          prev.tabs.find((tab) => !isErpTicketDirty(tab));
        if (blankTab) {
          const restored = createErpTicketFromSale(
            draft,
            products,
            blankTab.tabNumber,
            isAr,
            blankTab.id
          );
          return {
            activeTabId: restored.id,
            tabs: renumberErpTicketTabs(
              prev.tabs.map((tab) => (tab.id === blankTab.id ? restored : tab))
            ),
          };
        }

        const updatedExisting = prev.tabs.map((tab) =>
          tab.id === prev.activeTabId && isErpTicketDirty(tab)
            ? { ...tab, isHeld: true }
            : tab
        );
        const restored = createErpTicketFromSale(
          draft,
          products,
          updatedExisting.length + 1,
          isAr
        );
        return {
          activeTabId: restored.id,
          tabs: renumberErpTicketTabs([...updatedExisting, restored]),
        };
      });
      setActiveTab('sales-entry');
      postCustomerDisplayMessage({ type: 'ticket-opened' });
    },
    [products, settings.appLanguage]
  );

  const handleLoadSalesOrdersToSales = useCallback(
    (ordersToLoad: SalesOrder[]) => {
      if (ordersToLoad.length === 0) return;
      const mergedItems: Array<{
        productId: number;
        sku: string;
        productName: string;
        quantity: number;
        unitPrice: number;
      }> = [];
      for (const ord of ordersToLoad) {
        for (const item of ord.items) {
          const existing = mergedItems.find(
            (m) => m.productId === item.productId && m.unitPrice === item.unitPrice
          );
          if (existing) {
            existing.quantity += item.quantity;
          } else {
            mergedItems.push({
              productId: item.productId,
              sku: item.sku,
              productName: item.productName,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
            });
          }
        }
      }
      const loadedRows: ErpSaleRow[] = mergedItems.map((item, idx) => {
        const prod = products.find((p) => p.id === item.productId);
        return {
          id: idx + 1,
          productId: item.productId,
          barcode: prod?.barcode || item.sku || '',
          productSearch: item.productName,
          unitId: '',
          quantity: String(item.quantity),
          unitPrice: String(item.unitPrice),
          remark: '',
        };
      });
      const padded = ensureErpRowCapacity(loadedRows, loadedRows.length + 1);
      const firstWithCustomer = ordersToLoad.find((o) => o.customerId != null);
      const totalDiscount = ordersToLoad.reduce(
        (sum, o) => sum + Number(o.discountAmount || 0),
        0
      );
      const orderRefs = ordersToLoad.map((o) => o.orderNumber).join(', ');
      const extraNotes = ordersToLoad
        .map((o) => o.notes)
        .filter(Boolean)
        .join(' · ');
      const orderIds = ordersToLoad.map((o) => o.id);

      setErpTicketsState((prev) => {
        const currentActive = prev.tabs.find((tab) => tab.id === prev.activeTabId);
        const blankTab =
          (currentActive && !isErpTicketDirty(currentActive) ? currentActive : undefined) ||
          prev.tabs.find((tab) => !isErpTicketDirty(tab));

        const applyOrderToTab = (base: ErpTicketTab): ErpTicketTab => ({
          ...base,
          isHeld: false,
          sourceOrderIds: Array.from(new Set([...(base.sourceOrderIds || []), ...orderIds])),
          customerId: firstWithCustomer?.customerId ?? null,
          discountType: 'fixed',
          discountValue: String(Math.round((totalDiscount + Number.EPSILON) * 100) / 100),
          notes: [
            ordersToLoad.length > 1 ? `Orders: ${orderRefs}` : `Order ${orderRefs}`,
            extraNotes,
          ]
            .filter(Boolean)
            .join(' · '),
          rateIncludesTax: ordersToLoad[0].taxType === 'inclusive',
          rows: padded.rows,
          nextRowId: padded.nextRowId,
        });

        if (blankTab) {
          const updated = applyOrderToTab(blankTab);
          return {
            activeTabId: updated.id,
            tabs: renumberErpTicketTabs(
              prev.tabs.map((tab) => (tab.id === blankTab.id ? updated : tab))
            ),
          };
        }

        const updatedExisting = prev.tabs.map((tab) =>
          tab.id === prev.activeTabId && isErpTicketDirty(tab)
            ? { ...tab, isHeld: true }
            : tab
        );
        const newTab = applyOrderToTab(createNewErpTicketTab(updatedExisting.length + 1));
        return {
          activeTabId: newTab.id,
          tabs: renumberErpTicketTabs([...updatedExisting, newTab]),
        };
      });
      setActiveTab('sales-entry');
      postCustomerDisplayMessage({ type: 'ticket-opened' });
    },
    [products]
  );

  const handleLoadSalesQuotationsToSales = useCallback(
    (quotationsToLoad: SalesQuotation[]) => {
      if (quotationsToLoad.length === 0) return;
      const mergedItems: Array<{
        productId: number;
        sku: string;
        productName: string;
        quantity: number;
        unitPrice: number;
      }> = [];
      for (const q of quotationsToLoad) {
        for (const item of q.items) {
          const existing = mergedItems.find(
            (m) => m.productId === item.productId && m.unitPrice === item.unitPrice
          );
          if (existing) {
            existing.quantity += item.quantity;
          } else {
            mergedItems.push({
              productId: item.productId,
              sku: item.sku,
              productName: item.productName,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
            });
          }
        }
      }
      const loadedRows: ErpSaleRow[] = mergedItems.map((item, idx) => {
        const prod = products.find((p) => p.id === item.productId);
        return {
          id: idx + 1,
          productId: item.productId,
          barcode: prod?.barcode || item.sku || '',
          productSearch: item.productName,
          unitId: '',
          quantity: String(item.quantity),
          unitPrice: String(item.unitPrice),
          remark: '',
        };
      });
      const padded = ensureErpRowCapacity(loadedRows, loadedRows.length + 1);
      const firstWithCustomer = quotationsToLoad.find((q) => q.customerId != null);
      const totalDiscount = quotationsToLoad.reduce(
        (sum, q) => sum + Number(q.discountAmount || 0),
        0
      );
      const qRefs = quotationsToLoad.map((q) => q.quotationNumber).join(', ');
      const extraNotes = quotationsToLoad
        .map((q) => q.notes)
        .filter(Boolean)
        .join(' · ');

      setErpTicketsState((prev) => {
        const currentActive = prev.tabs.find((tab) => tab.id === prev.activeTabId);
        const blankTab =
          (currentActive && !isErpTicketDirty(currentActive) ? currentActive : undefined) ||
          prev.tabs.find((tab) => !isErpTicketDirty(tab));

        const applyQuotationToTab = (base: ErpTicketTab): ErpTicketTab => ({
          ...base,
          isHeld: false,
          sourceQuotationIds: Array.from(
            new Set([...(base.sourceQuotationIds || []), ...quotationsToLoad.map((q) => q.id)])
          ),
          customerId: firstWithCustomer?.customerId ?? null,
          discountType: 'fixed',
          discountValue: String(Math.round((totalDiscount + Number.EPSILON) * 100) / 100),
          notes: [
            quotationsToLoad.length > 1 ? `Quotations: ${qRefs}` : `Quotation ${qRefs}`,
            extraNotes,
          ]
            .filter(Boolean)
            .join(' · '),
          rateIncludesTax: quotationsToLoad[0].taxType === 'inclusive',
          rows: padded.rows,
          nextRowId: padded.nextRowId,
        });

        if (blankTab) {
          const updated = applyQuotationToTab(blankTab);
          return {
            activeTabId: updated.id,
            tabs: renumberErpTicketTabs(
              prev.tabs.map((tab) => (tab.id === blankTab.id ? updated : tab))
            ),
          };
        }

        const updatedExisting = prev.tabs.map((tab) =>
          tab.id === prev.activeTabId && isErpTicketDirty(tab)
            ? { ...tab, isHeld: true }
            : tab
        );
        const newTab = applyQuotationToTab(createNewErpTicketTab(updatedExisting.length + 1));
        return {
          activeTabId: newTab.id,
          tabs: renumberErpTicketTabs([...updatedExisting, newTab]),
        };
      });
      setActiveTab('sales-entry');
      postCustomerDisplayMessage({ type: 'ticket-opened' });
    },
    [products]
  );

  const handleNavigateErpInvoice = useCallback(
    (sale: Sale) => {
      const isAr = settings.appLanguage === 'ar';
      setErpTicketsState((prev) => {
        const currentActive = prev.tabs.find((tab) => tab.id === prev.activeTabId);
        if (!currentActive) return prev;
        const restored = createErpTicketFromSale(
          sale,
          products,
          currentActive.tabNumber,
          isAr,
          currentActive.id
        );
        return {
          ...prev,
          tabs: prev.tabs.map((tab) => (tab.id === currentActive.id ? restored : tab)),
        };
      });
      setActiveTab('sales-entry');
      postCustomerDisplayMessage({ type: 'ticket-opened' });
    },
    [products, settings.appLanguage]
  );


  const erpTicketSummaries = useMemo<ErpTicketTabSummary[]>(
    () =>
      erpTickets.map((tab) => {
        const matchedCustomer =
          tab.customerId !== null
            ? customers.find((c) => c.id === tab.customerId)
            : undefined;
        return {
          id: tab.id,
          tabNumber: tab.tabNumber,
          label: tab.label,
          customerName: matchedCustomer
            ? settings.appLanguage === 'ar'
              ? matchedCustomer.nameAr || matchedCustomer.name
              : matchedCustomer.name
            : undefined,
          itemCount: countErpTicketItems(tab),
          isHeld: tab.isHeld,
          isActive: tab.id === activeErpTicket.id,
        };
      }),
    [erpTickets, customers, settings.appLanguage, activeErpTicket.id]
  );
  const [purchaseVendor, setPurchaseVendor] = useState<{
    name: string;
    taxNumber: string;
    pendingBalance: number;
    currencySymbol: string;
    partialCount: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [productCreateRequest, setProductCreateRequest] = useState(0);
  const [productCreateBarcode, setProductCreateBarcode] = useState('');
  const [productCreateReturnTab, setProductCreateReturnTab] = useState<
    'register' | 'purchases' | 'sales-entry' | null
  >(null);
  const [purchaseBarcodeFocusRequest, setPurchaseBarcodeFocusRequest] = useState(0);
  const effectiveTabRef = useRef<NavTab>('register');
  const handlePurchasesNavigatePage = useCallback((page: 'entry' | 'history') => {
    if (effectiveTabRef.current === 'purchase-return-register') {
      setActiveTab(page === 'history' ? 'purchase-return-history' : 'purchase-return-register');
      return;
    }
    setActiveTab(page === 'history' ? 'purchase-history' : 'purchases');
  }, []);
  const handleRequestEditProduct = useCallback((product: Product) => {
    setProductEditRequest((request) => ({
      product,
      requestId: (request?.requestId || 0) + 1,
    }));
  }, []);
  const handlePurchasesAddProduct = useCallback((barcode: string) => {
    setProductCreateBarcode(barcode);
    setProductCreateReturnTab('purchases');
    setProductCreateRequest((request) => request + 1);
  }, []);
  const handleProductCreateRequestHandled = useCallback(() => {
    setProductCreateRequest(0);
    setProductCreateBarcode('');
  }, []);
  const handleProductCreatedFromRegister = useCallback(() => {
    const returnTab = productCreateReturnTab || 'register';
    if (returnTab === 'purchases') {
      setPurchaseBarcodeFocusRequest((request) => request + 1);
    }
    setProductCreateReturnTab(null);
    setActiveTab(returnTab);
  }, [productCreateReturnTab]);
  const handleProductCreateCancelled = useCallback(() => {
    if (productCreateReturnTab === 'purchases') {
      setPurchaseBarcodeFocusRequest((request) => request + 1);
    }
    if (productCreateReturnTab) setActiveTab(productCreateReturnTab);
    setProductCreateReturnTab(null);
  }, [productCreateReturnTab]);
  const [productEditRequest, setProductEditRequest] = useState<{
    product: Product;
    requestId: number;
  } | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<{
    sale: Sale;
    queuedOffline?: boolean;
  } | null>(null);
  const [flyErpCompletion, setFlyErpCompletion] = useState<{
    sale: Sale;
    queuedOffline?: boolean;
    isReprint?: boolean;
  } | null>(null);
  const [restoredSale, setRestoredSale] = useState<Sale | null>(null);
  const [flyErpInvoiceToEdit, setFlyErpInvoiceToEdit] = useState<Sale | null>(null);
  const [closeDialogOpen, setCloseDialogOpen] = useState(false);
  const [closeBackupBusy, setCloseBackupBusy] = useState(false);
  const [closeBackupError, setCloseBackupError] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem('aptpos_theme', theme);
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme === 'dark' ? 'dark' : 'light';
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('aptpos_icon_only_launcher_v2', String(iconOnlyLauncher));
  }, [iconOnlyLauncher]);

  useEffect(() => {
    try {
      localStorage.setItem(RPOS_TICKET_WIDTH_KEY, String(rposTicketWidth));
    } catch (error) {
      console.error('Failed to save RPOS ticket width:', error);
    }
  }, [rposTicketWidth]);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onCloseRequested) return;
    return api.onCloseRequested(() => {
      setCloseBackupError(null);
      setCloseDialogOpen(true);
    });
  }, []);

  const handleCloseWithoutBackup = async () => {
    const api = window.electronAPI;
    if (!api?.resolveCloseRequest) return;
    try {
      await api.resolveCloseRequest(true);
      setCloseDialogOpen(false);
    } catch (error) {
      setCloseBackupError(error instanceof Error ? error.message : 'Could not close the app.');
    }
  };

  const handleCancelClose = async () => {
    const api = window.electronAPI;
    if (!api?.resolveCloseRequest) return;
    try {
      await api.resolveCloseRequest(false);
      setCloseDialogOpen(false);
    } catch (error) {
      setCloseBackupError(error instanceof Error ? error.message : 'Could not cancel closing the app.');
    }
  };

  const handleBackupAndClose = async () => {
    const api = window.electronAPI;
    if (!api?.createDatabaseBackup || !api.resolveCloseRequest) {
      setCloseBackupError('Backup is only available in the installed desktop app.');
      return;
    }
    setCloseBackupBusy(true);
    setCloseBackupError(null);
    try {
      await api.createDatabaseBackup();
      await api.resolveCloseRequest(true);
      setCloseDialogOpen(false);
    } catch (error) {
      setCloseBackupError(error instanceof Error ? error.message : 'Could not create the backup.');
    } finally {
      setCloseBackupBusy(false);
    }
  };

  useEffect(() => {
    const handleProductShortcut = (event: KeyboardEvent) => {
      if (
        event.key !== 'F8' ||
        currentUser?.role !== 'admin' ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }

      event.preventDefault();
      setProductCreateBarcode('');
      setProductCreateReturnTab(null);
      setActiveTab('inventory');
      setProductCreateRequest((request) => request + 1);
    };

    window.addEventListener('keydown', handleProductShortcut);
    return () => window.removeEventListener('keydown', handleProductShortcut);
  }, [currentUser]);

  // Global Enter-to-next-field navigation across entry forms and inputs
  useEffect(() => {
    const handleEnterNextField = (event: KeyboardEvent) => {
      if (
        event.key !== 'Enter' ||
        event.defaultPrevented ||
        event.shiftKey ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.isComposing
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (!target) return;
      const tag = target.tagName;
      if (tag !== 'INPUT' && tag !== 'SELECT') return;

      if (tag === 'INPUT') {
        const inputType = ((target as HTMLInputElement).type || 'text').toLowerCase();
        if (['submit', 'button', 'reset', 'file'].includes(inputType)) return;
      }
      if (target.closest('[data-enter-ignore="true"]')) return;

      const form = (target as HTMLInputElement | HTMLSelectElement).form;
      const scope: ParentNode =
        form ||
        target.closest('[role="dialog"], section, main') ||
        document;

      const focusable = Array.from(
        scope.querySelectorAll<HTMLElement>(
          'input:not([type="hidden"]):not(:disabled):not([readonly]), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)'
        )
      ).filter((el) => {
        if (el.tabIndex < 0) return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });

      const currentIdx = focusable.indexOf(target);
      if (currentIdx < 0 || currentIdx + 1 >= focusable.length) return;

      event.preventDefault();
      const nextEl = focusable[currentIdx + 1];
      nextEl.focus();
      if (nextEl instanceof HTMLInputElement && typeof nextEl.select === 'function') {
        const nextType = (nextEl.type || 'text').toLowerCase();
        if (['text', 'number', 'search', 'tel', 'url', 'email'].includes(nextType)) {
          nextEl.select();
        }
      }
    };

    window.addEventListener('keydown', handleEnterNextField);
    return () => window.removeEventListener('keydown', handleEnterNextField);
  }, []);

  const checkTerminalAuthorization = useCallback(async () => {
    try {
      const response = await fetch('/api/terminals/status', { cache: 'no-store' });
      if (!response.ok) return;
      const data = (await response.json()) as {
        registered?: boolean;
        status?: string;
        demoStatus?: TerminalRegistrationBlockInfo['demoStatus'];
        expiresAt?: string | null;
        isPrimary?: boolean;
        clientSystemCode?: string;
        primarySystemCode?: string;
        storeName?: string;
        terminalName?: string;
      };
      if (typeof data.storeName === 'string' && data.storeName.trim()) {
        setTerminalBusinessName(data.storeName.trim());
      }
      const clientMode = data.isPrimary === false;
      setIsClientTerminal(clientMode);
      if (clientMode && !data.registered) {
        let localCode = data.clientSystemCode || '';
        if (!localCode && window.electronAPI?.getLocalSystemCode) {
          localCode = await window.electronAPI.getLocalSystemCode().catch(() => '');
        }
        if (!localCode && isRemoteLanBrowser()) {
          localCode = getOrCreatePwaSystemCode();
        }
        setTerminalBlockInfo({
          code: data.status === 'blocked' ? 'TERMINAL_BLOCKED' : 'TERMINAL_NOT_REGISTERED',
          clientSystemCode: localCode,
          primarySystemCode: data.primarySystemCode || '',
          storeName: data.storeName || 'aptPOS Primary Server',
          terminalName: data.terminalName || '',
          demoStatus: data.demoStatus,
          expiresAt: data.expiresAt ?? null,
        });
      } else {
        setTerminalBlockInfo(null);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void checkTerminalAuthorization();
  }, [checkTerminalAuthorization]);

  const fetchAll = useCallback(async () => {
    try {
      const [
        prodRes,
        salesRes,
        setRes,
        custRes,
        vendRes,
        purchRes,
        purchaseReturnsRes,
        returnsRes,
        cashbookRes,
        bankAccountsRes,
        chartAccountsRes,
        ledgerOpeningBalancesRes,
        warrantyClaimsRes,
        salesOrdersRes,
        salesQuotationsRes,
        salesDraftsRes,
        goodsReceiptsRes,
        repackingsRes,
        scrapBuyingsRes,
        inventoryOptionsRes,
      ] = await Promise.all([
        fetch('/api/products'),
        fetch('/api/sales'),
        fetch('/api/settings'),
        fetch('/api/customers'),
        fetch('/api/vendors'),
        fetch('/api/purchases'),
        fetch('/api/purchase-returns'),
        fetch('/api/sales-returns'),
        fetch('/api/cashbook'),
        fetch('/api/banking/accounts'),
        fetch('/api/accounts/chart'),
        fetch('/api/ledger/opening-balances'),
        fetch('/api/warranty-claims'),
        fetch('/api/sales-orders'),
        fetch('/api/sales-quotations'),
        fetch('/api/sales-drafts'),
        fetch('/api/goods-receipts'),
        fetch('/api/repackings'),
        fetch('/api/scrap-buying'),
        fetch('/api/inventory-options'),
      ]);

      if (setRes.status === 403 || prodRes.status === 403) {
        const blockedRes = setRes.status === 403 ? setRes : prodRes;
        const errBody = (await blockedRes.json().catch(() => null)) as {
          code?: string;
          clientSystemCode?: string;
          primarySystemCode?: string;
          storeName?: string;
          terminalName?: string;
          demoStatus?: TerminalRegistrationBlockInfo['demoStatus'];
          expiresAt?: string | null;
          error?: string;
        } | null;
        if (errBody?.code === 'TERMINAL_NOT_REGISTERED' || errBody?.code === 'TERMINAL_BLOCKED') {
          setIsClientTerminal(true);
          setTerminalBlockInfo({
            code: errBody.code,
            clientSystemCode: errBody.clientSystemCode || '',
            primarySystemCode: errBody.primarySystemCode || '',
            storeName: errBody.storeName || 'aptPOS Primary Server',
            terminalName: errBody.terminalName || '',
            demoStatus: errBody.demoStatus,
            expiresAt: errBody.expiresAt ?? null,
            message: errBody.error,
          });
          return;
        }
      }

      if (prodRes.ok) setProducts(await prodRes.json());
      if (salesRes.ok) setSales(await salesRes.json());
      if (setRes.ok) {
        const loadedSettings = (await setRes.json()) as StoreSettings;
        setSettings(applyLocalTerminalPrinterOverrides(loadedSettings, isClientTerminal));
      }
      if (custRes.ok) setCustomers(await custRes.json());
      if (vendRes.ok) setVendors(await vendRes.json());
      if (purchRes.ok) setPurchases(await purchRes.json());
      if (purchaseReturnsRes.ok) setPurchaseReturnVouchers(await purchaseReturnsRes.json());
      if (returnsRes.ok) setSalesReturnVouchers(await returnsRes.json());
      if (warrantyClaimsRes.ok) setWarrantyClaims(await warrantyClaimsRes.json());
      if (salesOrdersRes.ok) setSalesOrders(await salesOrdersRes.json());
      if (salesQuotationsRes.ok) setSalesQuotations(await salesQuotationsRes.json());
      if (salesDraftsRes.ok) setSalesDrafts(await salesDraftsRes.json());
      if (goodsReceiptsRes.ok) setGoodsReceipts(await goodsReceiptsRes.json());
      if (repackingsRes.ok) setRepackings(await repackingsRes.json());
      if (scrapBuyingsRes.ok) setScrapBuyings(await scrapBuyingsRes.json());
      if (!bankAccountsRes.ok) {
        throw new Error(`Loading bank accounts failed (HTTP ${bankAccountsRes.status}).`);
      }
      const bankAccountsPayload: unknown = await bankAccountsRes.json();
      if (!Array.isArray(bankAccountsPayload) || !bankAccountsPayload.every(isBankAccount)) {
        throw new Error('Bank accounts API returned an invalid data format.');
      }
      setBankAccounts(bankAccountsPayload);
      const ledgerOpeningBalancesPayload = await readApiResponse(
        ledgerOpeningBalancesRes,
        'Loading ledger opening balances'
      );
      if (
        !Array.isArray(ledgerOpeningBalancesPayload) ||
        !ledgerOpeningBalancesPayload.every(isLedgerOpeningBalance)
      ) {
        throw new Error('Ledger opening balances API returned an invalid data format.');
      }
      setLedgerOpeningBalances(ledgerOpeningBalancesPayload);
      if (inventoryOptionsRes.ok) {
        const optsPayload = await inventoryOptionsRes.json().catch(() => null);
        if (Array.isArray(optsPayload)) {
          setInventoryOptions(optsPayload as InventoryOption[]);
          setInventoryOptionsVersion((v) => v + 1);
        }
      }
      if (chartAccountsRes.ok) {
        const chartPayload = await readApiResponse(chartAccountsRes, 'Loading chart of accounts');
        if (Array.isArray(chartPayload)) {
          setChartAccounts(chartPayload as ChartAccount[]);
        }
      }
      if (cashbookRes.ok) {
        const cashbookData = await readApiResponse(cashbookRes, 'Loading cashbook');
        if (
          typeof cashbookData !== 'object' ||
          cashbookData === null ||
          !('entries' in cashbookData) ||
          !Array.isArray(cashbookData.entries) ||
          !cashbookData.entries.every(isCashbookEntry) ||
          !('openingBalance' in cashbookData) ||
          (cashbookData.openingBalance !== null &&
            !isCashbookOpeningBalance(cashbookData.openingBalance))
        ) {
          throw new Error('Cashbook API returned an invalid data format.');
        }
        setCashbookEntries(cashbookData.entries);
        setCashbookOpeningBalance(cashbookData.openingBalance);
      }
    } finally {
      setLoading(false);
    }
  }, [isClientTerminal]);

  const refreshLedgerOpeningBalances = useCallback(async () => {
    const response = await fetch('/api/ledger/opening-balances');
    const payload = await readApiResponse(response, 'Refreshing ledger opening balances');
    if (!Array.isArray(payload) || !payload.every(isLedgerOpeningBalance)) {
      throw new Error('Ledger opening balances API returned an invalid data format.');
    }
    setLedgerOpeningBalances(payload);
  }, []);

  const refreshChartAccounts = useCallback(async () => {
    const response = await fetch('/api/accounts/chart');
    const payload = await readApiResponse(response, 'Refreshing chart of accounts');
    if (Array.isArray(payload)) {
      setChartAccounts(payload as ChartAccount[]);
    }
  }, []);

  useEffect(() => {
    if (currentUser && !terminalBlockInfo) {
      fetchAll();
    } else {
      setLoading(false);
    }
  }, [currentUser, terminalBlockInfo, fetchAll]);

  // Real-time multi-terminal LAN sync via Server-Sent Events (/api/events)
  useEffect(() => {
    if (!currentUser || terminalBlockInfo) return;
    if (typeof EventSource === 'undefined') return;

    let closed = false;
    const pendingResources = new Set<string>();
    let debounceTimer: number | null = null;

    const flushPending = async () => {
      if (closed || pendingResources.size === 0) return;
      const batch = new Set(pendingResources);
      pendingResources.clear();

      try {
        if (batch.has('products') || batch.has('inventory-options')) {
          const [r, optR] = await Promise.all([
            fetch('/api/products'),
            fetch('/api/inventory-options'),
          ]);
          if (r.ok) setProducts(await r.json());
          if (optR.ok) {
            const opts = await optR.json().catch(() => null);
            if (Array.isArray(opts)) {
              setInventoryOptions(opts as InventoryOption[]);
              setInventoryOptionsVersion((v) => v + 1);
            }
          }
        }
        if (batch.has('restaurant')) {
          await refreshRestaurantData();
        }
        if (batch.has('sales')) {
          const [sRes, srRes, soRes, pRes] = await Promise.all([
            fetch('/api/sales'),
            fetch('/api/sales-returns'),
            fetch('/api/sales-orders'),
            fetch('/api/products'),
          ]);
          if (sRes.ok) setSales(await sRes.json());
          if (srRes.ok) setSalesReturnVouchers(await srRes.json());
          if (soRes.ok) setSalesOrders(await soRes.json());
          if (pRes.ok) setProducts(await pRes.json());
        }
        if (batch.has('purchases')) {
          const [puRes, prRes, pRes] = await Promise.all([
            fetch('/api/purchases'),
            fetch('/api/purchase-returns'),
            fetch('/api/products'),
          ]);
          if (puRes.ok) setPurchases(await puRes.json());
          if (prRes.ok) setPurchaseReturnVouchers(await prRes.json());
          if (pRes.ok) setProducts(await pRes.json());
        }
        if (batch.has('customers')) {
          const r = await fetch('/api/customers');
          if (r.ok) setCustomers(await r.json());
        }
        if (batch.has('vendors')) {
          const r = await fetch('/api/vendors');
          if (r.ok) setVendors(await r.json());
        }
        if (batch.has('cashbook')) {
          const [r, bankAccountsResponse] = await Promise.all([
            fetch('/api/cashbook'),
            fetch('/api/banking/accounts'),
          ]);
          if (r.ok) {
            const cb = await readApiResponse(r, 'Syncing cashbook');
            if (typeof cb === 'object' && cb !== null && 'entries' in cb && Array.isArray(cb.entries)) {
              setCashbookEntries(cb.entries as CashbookEntry[]);
              if ('openingBalance' in cb) {
                setCashbookOpeningBalance(cb.openingBalance as CashbookOpeningBalance | null);
              }
            }
          }
          if (bankAccountsResponse.ok) {
            const bankAccountsPayload: unknown = await bankAccountsResponse.json();
            if (Array.isArray(bankAccountsPayload) && bankAccountsPayload.every(isBankAccount)) {
              setBankAccounts(bankAccountsPayload);
            }
          }
        }
        if (batch.has('settings')) {
          const r = await fetch('/api/settings');
          if (r.ok) {
            const loaded = (await r.json()) as StoreSettings;
            setSettings(applyLocalTerminalPrinterOverrides(loaded, isClientTerminal));
          }
        }
        if (batch.has('terminals')) {
          void checkTerminalAuthorization();
        }
      } catch {
        // Ignore transient sync fetch errors
      }
    };

    const eventSource = new EventSource(buildPwaEventSourceUrl('/api/events'));
    const onChange = (event: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(event.data || '{}')) as { resource?: string };
        if (parsed.resource) {
          pendingResources.add(parsed.resource);
          if (debounceTimer !== null) window.clearTimeout(debounceTimer);
          debounceTimer = window.setTimeout(() => {
            debounceTimer = null;
            void flushPending();
          }, 300);
        }
      } catch {
        // Ignore malformed SSE events
      }
    };
    eventSource.addEventListener('change', onChange as EventListener);

    return () => {
      closed = true;
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      eventSource.removeEventListener('change', onChange as EventListener);
      eventSource.close();
    };
  }, [currentUser, terminalBlockInfo, isClientTerminal, checkTerminalAuthorization]);

  // Client terminal 60-second heartbeat so Primary Server tracks live counter status
  useEffect(() => {
    if (!isClientTerminal || terminalBlockInfo) return;
    const sendHeartbeat = () => {
      void fetch('/api/terminals/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ screenMode: runtimeScreenMode || launchScreenMode || 'pos' }),
      })
        .then((res) => {
          if (res.status === 403) void checkTerminalAuthorization();
        })
        .catch(() => {});
    };
    sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, 60_000);
    return () => window.clearInterval(timer);
  }, [isClientTerminal, terminalBlockInfo, runtimeScreenMode, launchScreenMode, checkTerminalAuthorization]);

  const handleLoginSuccess = (user: UserSession) => {
    setCurrentUser(user);
    const demoVersion = user.appVersion;
    if (user.demoMode && demoVersion) {
      setSettings((current) => ({
        ...current,
        appVersion: demoVersion,
      }));
    }
    setLoginDemoRegistration(null);
    setLoginError(null);
    try {
      sessionStorage.setItem('counterline_user', JSON.stringify(user));
    } catch {
      // storage disabled
    }
    setActiveTab('register');
    if (user.demoMode) {
      setSettingsSection('general');
      setShowSettingsWorkspace(false);
      setShowSettingsComponent(false);
      setAccountsSubtab('opening-balance');
    }
    setOpenLauncherAfterLogin(true);
    setLoading(true);
  };

  const handleDemoRegistrationRequested = (user: UserSession, status: DemoAccessStatus) => {
    setLoginDemoRegistration({ user, status });
  };

  const handleLogout = useCallback(() => {
    setCurrentUser(null);
    setCashbookModalOpen(false);
    setOpenLauncherAfterLogin(false);
    setLoginDemoRegistration(null);
    try {
      sessionStorage.removeItem('counterline_user');
    } catch {
      // ignore
    }
  }, []);

  const handleDemoActivated = async (activation: DemoActivationResult) => {
    if (!loginDemoRegistration) return;
    const response = await fetch('/api/settings', { cache: 'no-store' });
    const payload: unknown = await response.json().catch(() => null);
    if (
      !response.ok ||
      typeof payload !== 'object' ||
      payload === null ||
      !('appVersion' in payload)
    ) {
      throw new Error('Could not load the approved demo settings.');
    }
    const updatedSettings = payload as StoreSettings;
    if (updatedSettings.appVersion !== activation.appVersion) {
      throw new Error('The approved demo version could not be synchronized.');
    }
    setSettings((current) => ({
      ...updatedSettings,
      posScreenLayout: current.posScreenLayout,
    }));
    handleLoginSuccess({
      ...loginDemoRegistration.user,
      username: activation.username,
      displayName: activation.username,
      role: 'custom',
      permissions: activation.permissions,
      demoMode: true,
      registeredSystem: false,
      demoExpiresAt: activation.expiresAt,
      appVersion: activation.appVersion,
    });
  };

  useEffect(() => {
    if (!currentUser?.demoMode || !currentUser.demoExpiresAt) return;
    const expiresAt = Date.parse(currentUser.demoExpiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      handleLogout();
      setLoginDemoRegistration({ user: currentUser, status: 'expired' });
      return;
    }

    const timeout = window.setTimeout(() => {
      handleLogout();
      setLoginDemoRegistration({ user: currentUser, status: 'expired' });
    }, expiresAt - Date.now());
    return () => window.clearTimeout(timeout);
  }, [currentUser, handleLogout]);

  useEffect(() => {
    if (!currentUser?.demoMode && !currentUser?.registeredSystem) return;

    let active = true;
    let checking = false;
    const checkDemoAccess = async () => {
      if (!active || checking) return;
      checking = true;
      try {
        const response = await fetch('/api/registration/demo-access', {
          cache: 'no-store',
        });
        const payload: unknown = await response.json().catch(() => null);
        if (!active) return;

        if (!response.ok) {
          const message =
            typeof payload === 'object' &&
            payload !== null &&
            'error' in payload &&
            typeof payload.error === 'string'
              ? payload.error
              : 'Could not verify the demo license. Please sign in again.';
          handleLogout();
          setLoginError(message);
          return;
        }

        if (
          typeof payload !== 'object' ||
          payload === null ||
          !('status' in payload) ||
          !('expiresAt' in payload)
        ) {
          handleLogout();
          setLoginError('The demo status service returned an invalid response.');
          return;
        }

        const expiresAt = payload.expiresAt;
        if (payload.status === 'blocked') {
          handleLogout();
          return;
        }
        if (payload.status === 'registered') {
          const appVersionValue = 'appVersion' in payload ? payload.appVersion : undefined;
          const appVersion = APP_VERSIONS.find((version) => version === appVersionValue);
          if (!appVersion) {
            handleLogout();
            setLoginError('The registered-system status returned an invalid app version.');
            return;
          }
          const settingsResponse = await fetch('/api/settings', { cache: 'no-store' });
          if (!settingsResponse.ok) {
            throw new Error('Could not refresh the registered system permissions.');
          }
          const updatedSettings: StoreSettings = await settingsResponse.json();
          if (!active) return;
          if (!updatedSettings.registeredSystem || updatedSettings.appVersion !== appVersion) {
            throw new Error('The registered system permissions could not be synchronized.');
          }
          setSettings(updatedSettings);
          const updatedUser = {
            ...currentUser,
            demoMode: false,
            demoExpiresAt: undefined,
            registeredSystem: true,
            appVersion,
          };
          if (
            currentUser.registeredSystem !== true ||
            currentUser.appVersion !== appVersion ||
            currentUser.demoMode
          ) {
            setCurrentUser(updatedUser);
            try {
              sessionStorage.setItem('counterline_user', JSON.stringify(updatedUser));
            } catch {
              // storage disabled
            }
          }
          return;
        }
        if (payload.status === 'awaiting-activation') {
          handleLogout();
          setLoginError(null);
          setLoginDemoRegistration({
            user: currentUser,
            status: 'awaiting-activation',
          });
          return;
        }
        if (payload.status === 'deactivated') {
          handleLogout();
          setLoginError(null);
          setLoginDemoRegistration({
            user: currentUser,
            status: 'deactivated',
          });
          return;
        }
        if (payload.status === 'pending' || payload.status === 'previous-request') {
          handleLogout();
          setLoginDemoRegistration(null);
          setLoginError(
            payload.status === 'pending'
              ? 'A demo request is pending approval. Sign-in is unavailable until a demo key is activated.'
              : 'This system has a previous demo request. Please contact your service provider.'
          );
          return;
        }
        if (
          payload.status === 'active' &&
          typeof expiresAt === 'string' &&
          Date.parse(expiresAt) > Date.now()
        ) {
          const appVersion =
            'appVersion' in payload
              ? APP_VERSIONS.find((version) => version === payload.appVersion)
              : undefined;
          const rawPermissions =
            'permissions' in payload && Array.isArray(payload.permissions)
              ? payload.permissions
              : null;
          const permissions =
            rawPermissions?.filter((permission): permission is string => typeof permission === 'string') || [];
          if (
            !appVersion ||
            !rawPermissions ||
            permissions.length !== rawPermissions.length
          ) {
            handleLogout();
            setLoginError('The active demo returned an invalid version or permission configuration.');
            return;
          }

          const settingsResponse = await fetch('/api/settings', { cache: 'no-store' });
          if (!settingsResponse.ok) {
            throw new Error('Could not refresh the active demo configuration.');
          }
          const updatedSettings: StoreSettings = await settingsResponse.json();
          if (!active) return;
          if (updatedSettings.appVersion !== appVersion) {
            throw new Error('The active demo version could not be synchronized.');
          }
          setSettings((current) => ({
            ...updatedSettings,
            posScreenLayout: current.posScreenLayout,
          }));

          const permissionsChanged =
            JSON.stringify([...(currentUser.permissions || [])].sort()) !==
            JSON.stringify([...permissions].sort());
          if (
            currentUser.demoExpiresAt !== expiresAt ||
            currentUser.appVersion !== appVersion ||
            permissionsChanged
          ) {
            const updatedUser = {
              ...currentUser,
              demoExpiresAt: expiresAt,
              appVersion,
              permissions,
            };
            setCurrentUser(updatedUser);
            try {
              sessionStorage.setItem('counterline_user', JSON.stringify(updatedUser));
            } catch {
              // storage disabled
            }
          }
          return;
        }
        if (payload.status !== 'never' && payload.status !== 'expired') {
          handleLogout();
          setLoginError('The demo status service returned an invalid response.');
          return;
        }

        handleLogout();
        setLoginError(null);
        setLoginDemoRegistration({
          user: currentUser,
          status: payload.status,
        });
      } catch (error) {
        if (!active) return;
        handleLogout();
        setLoginError(
          error instanceof Error
            ? error.message
            : 'Could not verify the demo license. Please sign in again.'
        );
      } finally {
        checking = false;
      }
    };

    void checkDemoAccess();

    return () => {
      active = false;
    };
  }, [currentUser, handleLogout]);

  const refreshProducts = useCallback(async () => {
    const res = await fetch('/api/products');
    if (!res.ok) {
      throw new Error(`Failed to refresh products (HTTP ${res.status}).`);
    }
    setProducts(await res.json());
  }, []);

  const refreshInventoryOptions = useCallback(async () => {
    try {
      const res = await fetch('/api/inventory-options');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setInventoryOptions(data as InventoryOption[]);
          setInventoryOptionsVersion((v) => v + 1);
        }
      }
    } catch (error) {
      console.error('Failed to refresh inventory options:', error);
    }
  }, []);

  const refreshRestaurantData = useCallback(async () => {
    try {
      const [floorsRes, tablesRes, ordersRes] = await Promise.all([
        fetch('/api/restaurant/floors'),
        fetch('/api/restaurant/tables'),
        fetch('/api/restaurant/orders'),
      ]);
      if (floorsRes.ok) setRestaurantFloors(await floorsRes.json());
      if (tablesRes.ok) setRestaurantTables(await tablesRes.json());
      if (ordersRes.ok) setRunningOrders(await ordersRes.json());
    } catch (error) {
      console.error('Failed to refresh restaurant tables/orders:', error);
    }
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    if (settings.enableTableManagement || settings.enableOrderManagement) {
      void refreshRestaurantData();
    }
  }, [currentUser, settings.enableTableManagement, settings.enableOrderManagement, refreshRestaurantData]);

  const refreshCustomers = useCallback(async () => {
    const res = await fetch('/api/customers');
    if (res.ok) setCustomers(await res.json());
  }, []);

  const refreshVendors = useCallback(async () => {
    const res = await fetch('/api/vendors');
    if (res.ok) setVendors(await res.json());
  }, []);

  const refreshParties = useCallback(async () => {
    await Promise.all([refreshCustomers(), refreshVendors()]);
  }, [refreshCustomers, refreshVendors]);

  const refreshPurchases = useCallback(async () => {
    const res = await fetch('/api/purchases');
    if (res.ok) setPurchases(await res.json());
  }, []);

  const handleSaleCompleted = async (sale: Sale, queuedOffline: boolean) => {
    if (flyErpInvoiceToEdit?.id === sale.id) {
      setFlyErpInvoiceToEdit(null);
    }
    if (sale.status !== 'DRAFT' || sale.appScreenMode === 'erp') {
      setActiveReceipt(null);
      setFlyErpCompletion({ sale, queuedOffline });
    }
    await fetchAll();
  };

  const handleReprintSale = (sale: Sale) => {
    setActiveReceipt(null);
    setFlyErpCompletion({ sale, isReprint: true });
  };

  const handleDeleteSale = async (saleId: number) => {
    const res = await fetch(`/api/sales/${saleId}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Failed to delete sale.');
    }
    await fetchAll();
  };

  const handleDeleteSalesDraft = async (draftId: number) => {
    const res = await fetch(`/api/sales-drafts/${draftId}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Failed to delete sales draft.');
    }
    await fetchAll();
  };

  const handleCreateReturnVoucher = async (
    input: Omit<CreateSalesReturnVoucherInput, 'cashierName'>
  ) => {
    const res = await fetch('/api/sales-returns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...input,
        cashierName: currentUser?.displayName || '',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to process return voucher.');
    }
    if (!data.voucher || !Array.isArray(data.sales)) {
      throw new Error('The server returned an invalid return voucher response.');
    }
    await fetchAll();
    setEditingReturnVoucher(null);
    setInitialReturnSales([]);
    setActiveTab('return-register');
    return data.voucher as SalesReturnVoucher;
  };

  const handleUpdateReturnVoucher = async (
    voucherId: number,
    input: Omit<CreateSalesReturnVoucherInput, 'cashierName'>
  ) => {
    const res = await fetch(`/api/sales-returns/${voucherId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to update return voucher.');
    }
    if (!data.voucher || !Array.isArray(data.sales)) {
      throw new Error('The server returned an invalid updated return voucher response.');
    }
    await fetchAll();
    setEditingReturnVoucher(null);
    setInitialReturnSales([]);
    setActiveTab('return-history');
    return data.voucher as SalesReturnVoucher;
  };

  const handleDeleteReturnVoucher = async (voucherId: number) => {
    const res = await fetch(`/api/sales-returns/${voucherId}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to delete return voucher.');
    }
    await fetchAll();
  };

  const handleCreateCashbookEntryAndReturn = async (
    input: Omit<CreateCashbookEntryInput, 'createdBy'>
  ): Promise<CashbookEntry> => {
    const res = await fetch('/api/cashbook/entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, createdBy: currentUser?.displayName || '' }),
    });
    const created = await readApiResponse(res, 'Saving cashbook entry');
    await fetchAll();
    return created as CashbookEntry;
  };

  const handleCreateCashbookEntry = async (input: Omit<CreateCashbookEntryInput, 'createdBy'>) => {
    await handleCreateCashbookEntryAndReturn(input);
  };

  const handleUpdateCashbookEntry = async (
    entryId: number,
    input: Omit<CreateCashbookEntryInput, 'createdBy'>
  ) => {
    const res = await fetch(`/api/cashbook/entries/${entryId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const updated = (await readApiResponse(res, 'Updating cashbook entry')) as CashbookEntry;
    setCashbookEntries((prev) => prev.map((e) => (e.id === entryId ? updated : e)));
    void fetchAll();
  };

  const handleDeleteCashbookEntry = async (entryId: number) => {
    const res = await fetch(`/api/cashbook/entries/${entryId}`, { method: 'DELETE' });
    await readApiResponse(res, 'Deleting cashbook entry');
    setCashbookEntries((prev) => prev.filter((e) => e.id !== entryId));
    void fetchAll();
  };

  const handleAdjustCashbookAllocations = async (
    entryId: number,
    allocations: CashbookBillAllocationInput[]
  ) => {
    const res = await fetch(`/api/cashbook/entries/${entryId}/allocations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ allocations }),
    });
    const updated = (await readApiResponse(res, 'Adjusting bill allocations')) as CashbookEntry;
    setCashbookEntries((prev) => prev.map((e) => (e.id === entryId ? updated : e)));
    await fetchAll();
  };

  const handleEditReturnVoucher = (voucher: SalesReturnVoucher) => {
    setEditingReturnVoucher(voucher);
    setInitialReturnSales(
      sales.filter((sale) => voucher.items.some((item) => item.saleId === sale.id))
    );
    setActiveTab('return-register');
  };

  const handleEditInvoice = (sale: Sale) => {
    if (sale.returnStatus) return;
    if (
      currentUser?.role !== 'admin' &&
      !currentUser?.permissions?.includes('edit-sales')
    ) {
      return;
    }
    const currentScreenMode: AppScreenMode =
      runtimeScreenMode ||
      launchScreenMode ||
      (settings.posScreenLayout === 'rpos' ? 'rpos' : 'pos');
    if (currentScreenMode === 'flyerp') {
      setFlyErpInvoiceToEdit(sale);
      setRestoredSale(null);
      setActiveTab('sales-entry');
      postCustomerDisplayMessage({ type: 'ticket-opened' });
      return;
    }
    setFlyErpInvoiceToEdit(null);
    setRestoredSale(sale);
    setActiveTab('register');
    postCustomerDisplayMessage({ type: 'ticket-opened' });
  };

  const handleDeletePurchase = useCallback(async (purchaseId: number) => {
    const res = await fetch(`/api/purchases/${purchaseId}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Failed to delete purchase.');
    }
    await fetchAll();
  }, [fetchAll]);

  const handleCreatePurchaseReturn = useCallback(async (input: CreatePurchaseReturnInput) => {
    const res = await fetch('/api/purchase-returns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to process purchase return.');
    }
    if (!data || typeof data.id !== 'number' || !Array.isArray(data.items)) {
      throw new Error('The server returned an invalid purchase return response.');
    }
    await fetchAll();
    setActiveTab('purchase-return-register');
    return data as PurchaseReturnVoucher;
  }, [fetchAll]);

  const handleDeletePurchaseReturn = async (voucherId: number) => {
    const res = await fetch(`/api/purchase-returns/${voucherId}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to delete purchase return.');
    }
    await fetchAll();
  };

  const handleEditPurchase = useCallback(async (purchaseId: number, data: any) => {
    const res = await fetch(`/api/purchases/${purchaseId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const response = await res.json();
      throw new Error(response.error || 'Failed to update purchase.');
    }
    await fetchAll();
  }, [fetchAll]);

  const handleResetDatabase = async (
    password: string,
    mode: 'factory' | 'products_and_vouchers' = 'factory'
  ) => {
    const res = await fetch('/api/database/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password, mode }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.error || `Database reset failed (HTTP ${res.status}).`);
    }
    if (mode === 'products_and_vouchers') {
      try {
        sessionStorage.removeItem('counterline_register_state');
      } catch (error) {
        console.error('Failed to clear register session state after partial reset:', error);
      }
      await fetchAll();
      return;
    }
    try {
      sessionStorage.removeItem('counterline_register_state');
      localStorage.removeItem('counterline_rpos_ticket_width');
      localStorage.removeItem('aptpos_lang');
    } catch (error) {
      console.error('Failed to clear local POS state after database reset:', error);
    }
    handleLogout();
    window.location.reload();
  };

  const handleRestoreDatabase = async (fileBuffer: ArrayBuffer) => {
    const bytes = new Uint8Array(fileBuffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);
    const res = await fetch('/api/database/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64 }),
    });
    if (res.ok) {
      await fetchAll();
    } else {
      const data = await res.json();
      throw new Error(data.error || 'Restore failed');
    }
  };

  const saveFastMovingSettingsPatch = async (
    patch: Partial<Pick<StoreSettings, 'fastMovingMode' | 'fastMovingTabs' | 'fastMovingShowImages'>>
  ) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      const data: unknown = await res.json().catch(() => null);
      throw new Error(
        typeof data === 'object' &&
        data !== null &&
        'error' in data &&
        typeof data.error === 'string'
          ? data.error
          : 'Could not save fast moving settings.'
      );
    }
  };

  const handleSaveFastMovingTabs = async (fastMovingTabs: NonNullable<StoreSettings['fastMovingTabs']>) => {
    await saveFastMovingSettingsPatch({ fastMovingTabs });
  };

  const handleSaveFastMovingShowImages = async (fastMovingShowImages: boolean) => {
    await saveFastMovingSettingsPatch({ fastMovingShowImages });
  };

  const handleSaveFastMovingMode = async (fastMovingMode: 'frequent' | 'manual') => {
    await saveFastMovingSettingsPatch({ fastMovingMode });
  };

  const handleSaveSettings = async (updated: StoreSettings) => {
    // Always save printer preferences locally per terminal so counters never overwrite each other's printers.
    saveLocalTerminalPrinterPrefsFromSettings(updated);
    const payloadToServer: Partial<StoreSettings> = isClientTerminal
      ? {
          ...updated,
          defaultPrinter: undefined,
          kotPrinter: undefined,
          paperWidth: undefined,
          autoPrintReceiptOnSale: undefined,
          defaultReceiptAction: undefined,
          printerOnline: undefined,
        }
      : updated;
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadToServer),
    });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(
        typeof data === 'object' &&
        data !== null &&
        'error' in data &&
        typeof data.error === 'string'
          ? data.error
          : 'Could not save settings.'
      );
    }
    if (typeof data !== 'object' || data === null) {
      throw new Error('The settings service returned an invalid response.');
    }
    if (updated.versionComponentPolicies !== undefined) {
      const savedPolicies =
        'versionComponentPolicies' in data
          ? parseVersionComponentPolicies(data.versionComponentPolicies)
          : null;
      if (
        !savedPolicies ||
        JSON.stringify(savedPolicies) !== JSON.stringify(updated.versionComponentPolicies)
      ) {
        throw new Error('Version component policies were not saved correctly. Please retry.');
      }
    }
    const mergedSettings = applyLocalTerminalPrinterOverrides(
      data as StoreSettings,
      isClientTerminal
    );
    setSettings(mergedSettings);
    if (mergedSettings.enableDeliveryPlatforms) {
      void refreshCustomers();
    }
    if (mergedSettings.enableTableManagement || mergedSettings.enableOrderManagement) {
      void refreshRestaurantData();
    }
    try {
      const displayChannel = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
      displayChannel.postMessage({
        type: 'settings-updated',
        storeName: mergedSettings.storeName,
        storeNameAr: mergedSettings.storeNameAr,
        storeLogoDataUrl: mergedSettings.storeLogoDataUrl,
        currencySymbol: mergedSettings.currencySymbol,
        taxRate: mergedSettings.taxRate,
        ticketPreviewEnabled: mergedSettings.customerDisplayTicketPreviewEnabled ?? true,
        screenSaver: getScreenSaverConfigFromSettings(mergedSettings),
      } satisfies CustomerDisplayMessage);
      displayChannel.close();
    } catch {
      // BroadcastChannel optional failure safety
    }
  };

  const loadVersionComponentPolicies = useCallback(async () => {
    const response = await fetch('/api/version-control', { cache: 'no-store' });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(
        typeof payload === 'object' &&
        payload !== null &&
        'error' in payload &&
        typeof payload.error === 'string'
          ? payload.error
          : 'Could not load Firebase version policies.'
      );
    }
    if (typeof payload !== 'object' || payload === null || !('versionComponentPolicies' in payload)) {
      const contentType = response.headers.get('content-type') || 'an unknown content type';
      throw new Error(
        `The POS server returned ${contentType} instead of version policy data. Restart the POS app/server to load the updated API, then reopen Version settings.`
      );
    }
    const policies = parseVersionComponentPolicies(payload.versionComponentPolicies);
    if (!policies || APP_VERSIONS.some((version) => !Array.isArray(policies[version]))) {
      throw new Error('The version policy service returned an incomplete policy.');
    }
    return policies;
  }, []);

  const handleActivateVersion = async (input: {
    appVersion: AppVersion;
    password: string;
  }) => {
    const res = await fetch('/api/settings/activate-version', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(
        typeof data?.error === 'string' ? data.error : 'Could not activate the selected version.'
      );
    }
    setSettings(data as StoreSettings);
  };

  const handleActivateRegistrationKey = async (registrationKey: string) => {
    const response = await fetch('/api/registration/activate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ registrationKey }),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(
        typeof payload === 'object' &&
        payload !== null &&
        'error' in payload &&
        typeof payload.error === 'string'
          ? payload.error
          : `Could not activate this registration (HTTP ${response.status}).`
      );
    }
    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('settings' in payload) ||
      !('username' in payload) ||
      typeof payload.username !== 'string' ||
      !('appVersion' in payload) ||
      typeof payload.appVersion !== 'string' ||
      typeof payload.settings !== 'object' ||
      payload.settings === null ||
      !('registeredSystem' in payload.settings) ||
      payload.settings.registeredSystem !== true ||
      !APP_VERSIONS.some((version) => version === payload.appVersion)
    ) {
      throw new Error('The registration service returned an invalid activation response.');
    }
    setSettings(payload.settings as StoreSettings);
    return {
      username: payload.username,
      appVersion: payload.appVersion as AppVersion,
    };
  };

  const isAdmin = currentUser?.role === 'admin';
  const canAddSales = hasModuleAction(currentUser, 'sales', 'add');
  const canEditSales = hasModuleAction(currentUser, 'sales', 'edit');
  const canDeleteSales = hasModuleAction(currentUser, 'sales', 'delete');
  const canPrintSales = hasModuleAction(currentUser, 'sales', 'print');
  const canAddSalesReturn = hasModuleAction(currentUser, 'sales-return', 'add');
  const canEditSalesReturn = hasModuleAction(currentUser, 'sales-return', 'edit');
  const canDeleteSalesReturn = hasModuleAction(currentUser, 'sales-return', 'delete');
  const canManageSalesReturns = canEditSalesReturn || canDeleteSalesReturn;
  const canEditPurchase = hasModuleAction(currentUser, 'purchases', 'edit');
  const canDeletePurchase = hasModuleAction(currentUser, 'purchases', 'delete');
  const canAddPurchaseReturn = hasModuleAction(currentUser, 'purchase-return', 'add');
  const canDeletePurchaseReturn = hasModuleAction(currentUser, 'purchase-return', 'delete');
  const canAddProduct = hasModuleAction(currentUser, 'inventory', 'add');
  const canEditProduct = hasModuleAction(currentUser, 'inventory', 'edit');
  const isAppAdmin = currentUser?.username.toLowerCase() === 'aptadmin';
  const effectiveScreenMode: AppScreenMode =
    runtimeScreenMode ||
    launchScreenMode ||
    (settings.posScreenLayout === 'rpos' ? 'rpos' : 'pos');
  const isRposMode = effectiveScreenMode === 'rpos';
  const isErpMode = effectiveScreenMode === 'erp';
  const isFlyErpMode = effectiveScreenMode === 'flyerp';
  const isSalesEntryMode = isErpMode || isFlyErpMode;
  const effectiveMenuType: AppMenuType =
    settings.menuType ?? (isFlyErpMode ? 'sidebar-flyerp' : 'launcher');
  const usesSideNav = effectiveMenuType === 'sidebar-flyerp';

  useEffect(() => {
    if (usesSideNav && typeof window !== 'undefined' && window.innerWidth >= 1280) {
      setFlyErpSideNavOpen(true);
    }
  }, [usesSideNav]);
  const appName = getAppProductName(effectiveScreenMode);
  const loginScreenMode =
    runtimeScreenMode || launchScreenMode || (settings.posScreenLayout === 'rpos' ? 'rpos' : 'pos');

  useEffect(() => {
    const titleAppName = currentUser ? appName : getAppProductName(loginScreenMode);
    const titleMode = currentUser ? effectiveScreenMode : loginScreenMode;
    const descriptor = titleMode === 'flyerp'
      ? 'Flight & Sales Invoicing'
      : 'Retail Billing & Inventory';
    document.title = `${titleAppName} — ${descriptor}`;
  }, [appName, currentUser, effectiveScreenMode, loginScreenMode]);

  const isAuthenticatedForDisplay = Boolean(currentUser);
  const displayScreenMode: AppScreenMode = currentUser ? effectiveScreenMode : loginScreenMode;
  const isSaleCompletionDialogOpen = Boolean(activeReceipt || flyErpCompletion);
  const customerDisplayAuthRef = useRef({
    isAuthenticated: isAuthenticatedForDisplay,
    appScreenMode: displayScreenMode,
    receiptModalOpen: isSaleCompletionDialogOpen,
  });
  customerDisplayAuthRef.current = {
    isAuthenticated: isAuthenticatedForDisplay,
    appScreenMode: displayScreenMode,
    receiptModalOpen: isSaleCompletionDialogOpen,
  };

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
    const handleMessage = (event: MessageEvent<CustomerDisplayMessage>) => {
      if (event.data?.type === 'request') {
        channel.postMessage({
          type: 'auth-status',
          ...customerDisplayAuthRef.current,
        } satisfies CustomerDisplayMessage);
      }
    };
    channel.addEventListener('message', handleMessage);
    channel.postMessage({
      type: 'auth-status',
      ...customerDisplayAuthRef.current,
    } satisfies CustomerDisplayMessage);
    return () => {
      channel.removeEventListener('message', handleMessage);
      channel.close();
    };
  }, []);

  useEffect(() => {
    postCustomerDisplayMessage({
      type: 'auth-status',
      isAuthenticated: isAuthenticatedForDisplay,
      appScreenMode: displayScreenMode,
      receiptModalOpen: isSaleCompletionDialogOpen,
    });
  }, [isAuthenticatedForDisplay, displayScreenMode, isSaleCompletionDialogOpen]);

  const hasPermission = (tabId: NavTab) => {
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
      tabId !== 'unavailable' &&
      (!isAppAdmin || settings.registeredSystem === true) &&
      settings.disabledAppComponents?.some((component) => component === componentId)
    ) return false;
    if (isAdmin || isAppAdmin) return true;
    switch (tabId) {
      case 'register':
        return canAddSales;
      case 'sales-entry':
        return canAddSales || (flyErpInvoiceToEdit?.appScreenMode === 'flyerp' && canEditSales);
      case 'sales':
        return hasAnyModuleAccess(currentUser, 'sales');
      case 'sales-orders':
        return hasAnyModuleAccess(currentUser, 'sales-order');
      case 'sales-quotations':
        return hasAnyModuleAccess(currentUser, 'sales-quotation');
      case 'return-register':
        return canAddSalesReturn;
      case 'return-history':
        return hasAnyModuleAccess(currentUser, 'sales-return');
      case 'purchases':
        return hasModuleAction(currentUser, 'purchases', 'add') || hasAnyModuleAccess(currentUser, 'purchases');
      case 'purchase-history':
      case 'scrap-buying':
        return hasAnyModuleAccess(currentUser, 'purchases');
      case 'purchase-return-register':
        return canAddPurchaseReturn;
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
  const canReturnSales =
    hasPermission('return-register') || hasPermission('return-history');

  const fallbackTabs = APP_COMPONENTS
    .map((component) => component.id)
    .filter(isNavigableComponent)
    .filter((tab) => hasPermission(tab));
  const modeAdjustedTab: NavTab =
    isSalesEntryMode && activeTab === 'register'
      ? 'sales-entry'
      : !isSalesEntryMode && activeTab === 'sales-entry' && !flyErpInvoiceToEdit
        ? 'register'
        : activeTab;
  const effectiveTab: NavTab = hasPermission(modeAdjustedTab)
    ? modeAdjustedTab
    : fallbackTabs[0] || (hasPermission('settings') ? 'settings' : 'unavailable');
  effectiveTabRef.current = effectiveTab;
  const nextPurchaseVoucherId = purchases.length
    ? purchases.reduce((latest, purchase) => purchase.id > latest.id ? purchase : latest).id + 1
    : 1;
  const nextPurchaseVoucherNumber = `PV-${String(nextPurchaseVoucherId).padStart(6, '0')}`;
  const nextSalesInvoiceNumber = useMemo(() => {
    const rule = resolveVoucherNumberRule(settings.voucherNumbering, 'salesInvoice');
    const year = new Date().getFullYear();
    const expectedPrefix = `${rule.prefix}${rule.includeYear ? `${year}-` : ''}`;
    let maxSeq = 0;
    for (const s of sales) {
      if (s.status === 'DRAFT' || !s.receiptNumber) continue;
      if (!s.receiptNumber.startsWith(expectedPrefix)) continue;
      const tail = s.receiptNumber.slice(expectedPrefix.length);
      if (/^\d+$/.test(tail)) {
        const n = Number(tail);
        if (n > maxSeq) maxSeq = n;
      }
    }
    const nextSeq = Math.max(rule.nextNumber, maxSeq + 1);
    return formatVoucherNumber(rule, nextSeq, year);
  }, [settings.voucherNumbering, sales]);
  const settingsViewProps = {
    settings,
    bankAccounts,
    appScreenMode: effectiveScreenMode,
    onAppScreenModeChange: setRuntimeScreenMode,
    onActiveSectionChange: setSettingsSection,
    isAdmin,
    isAppAdmin,
    canRegisterSystem: isAdmin || isAppAdmin || currentUser?.demoMode === true,
    theme,
    onThemeChange: setTheme,
    iconOnlyLauncher,
    onIconOnlyLauncherChange: setIconOnlyLauncher,
    onSaveSettings: handleSaveSettings,
    onActivateVersion: handleActivateVersion,
    onActivateRegistrationKey: handleActivateRegistrationKey,
    onLoadVersionComponentPolicies: loadVersionComponentPolicies,
    onResetDatabase: handleResetDatabase,
    onRestoreDatabase: handleRestoreDatabase,
  };
  const settingsWorkspace = (
    <SettingsView
      {...settingsViewProps}
      activeSection={settingsSection}
      showSectionNavigation={!showSettingsComponent}
    />
  );

  const launcherSummary = useMemo<LauncherSummaryData>(() => {
    const todayKey = toLocalDateKey(new Date());
    const completedSales = sales.filter((s) => s.status === 'COMPLETED');
    const draftSalesCount = salesDrafts.length;
    let todaySalesTotal = 0;
    let todaySalesCount = 0;
    let todayCashSales = 0;
    let todayCardSales = 0;
    let totalSalesTotal = 0;
    let pendingReceivables = 0;
    let totalVatCollected = 0;

    for (const sale of completedSales) {
      const total = Number(sale.total || 0);
      totalSalesTotal += total;
      totalVatCollected += Number(sale.taxAmount || 0);
      pendingReceivables += getSaleBalanceDue(sale);
      const saleDateKey = toLocalDateKey(getInvoiceDateTime(sale.invoiceDate, sale.createdAt));
      if (saleDateKey === todayKey) {
        todaySalesTotal += total;
        todaySalesCount += 1;
        const pm = (sale.paymentMethod || '').toUpperCase();
        if (pm.includes('CASH')) todayCashSales += total;
        else if (pm.includes('CARD') || pm.includes('BANK')) todayCardSales += total;
      }
    }

    let todayPurchasesTotal = 0;
    let todayPurchasesCount = 0;
    let totalPurchasesTotal = 0;
    let pendingPayables = 0;
    for (const purchase of purchases) {
      const total = Number(purchase.total || 0);
      totalPurchasesTotal += total;
      if (purchase.paymentStatus !== 'PAID') {
        pendingPayables += Math.max(0, total - Number(purchase.paidAmount || 0));
      }
      const purchaseDateKey = purchase.receivedDate && /^\d{4}-\d{2}-\d{2}$/.test(purchase.receivedDate)
        ? purchase.receivedDate
        : toLocalDateKey(new Date(purchase.createdAt));
      if (purchaseDateKey === todayKey) {
        todayPurchasesTotal += total;
        todayPurchasesCount += 1;
      }
    }

    let lowStockCount = 0;
    let outOfStockCount = 0;
    let stockValue = 0;
    for (const product of products) {
      const stock = Number(product.stock || 0);
      const reorder = Number(product.reorderLevel ?? 5);
      if (stock <= 0) outOfStockCount += 1;
      else if (stock <= reorder) lowStockCount += 1;
      stockValue += Math.max(0, stock) * Number(product.costPrice || product.retailPrice || 0);
    }

    let salesReturnTotal = 0;
    let todaySalesReturnCount = 0;
    for (const voucher of salesReturnVouchers) {
      salesReturnTotal += Number(voucher.refundAmount || 0);
      if (toLocalDateKey(new Date(voucher.createdAt)) === todayKey) {
        todaySalesReturnCount += 1;
      }
    }

    let purchaseReturnTotal = 0;
    let todayPurchaseReturnCount = 0;
    for (const voucher of purchaseReturnVouchers) {
      purchaseReturnTotal += Number(voucher.total || 0);
      if (toLocalDateKey(new Date(voucher.createdAt)) === todayKey) {
        todayPurchaseReturnCount += 1;
      }
    }

    let cashbookInTotal = 0;
    let cashbookOutTotal = 0;
    let bankInTotal = 0;
    let bankOutTotal = 0;
    let bankTransactionsCount = 0;
    const cashActivityDates: string[] = [];
    for (const entry of cashbookEntries) {
      const cashImpact = getCashbookAccountImpacts(entry).CASH;
      if (cashImpact > 0) cashbookInTotal += cashImpact;
      else if (cashImpact < 0) cashbookOutTotal -= cashImpact;
      const bankImpact = getCashbookAccountImpacts(entry).BANK;
      if (bankImpact > 0) {
        bankInTotal += bankImpact;
        bankTransactionsCount += 1;
      } else if (bankImpact < 0) {
        bankOutTotal -= bankImpact;
        bankTransactionsCount += 1;
      }
      if (cashImpact !== 0) cashActivityDates.push(entry.entryDate);
    }
    for (const sale of completedSales) {
      const amountReceived = getSaleAppliedPayment(sale);
      if (amountReceived <= 0) continue;
      const paymentAccount = getPaymentAccountKind(sale.paymentMethod);
      if (paymentAccount === 'CASH') {
        cashbookInTotal += amountReceived;
        cashActivityDates.push(
          toLocalDateKey(getInvoiceDateTime(sale.invoiceDate, sale.createdAt))
        );
      } else if (paymentAccount === 'BANK') {
        bankInTotal += amountReceived;
        bankTransactionsCount += 1;
      }
    }
    for (const voucher of salesReturnVouchers) {
      if (voucher.refundAmount <= 0) continue;
      const paymentAccount = getPaymentAccountKind(voucher.paymentMethod);
      if (paymentAccount === 'CASH') {
        cashbookOutTotal += voucher.refundAmount;
        cashActivityDates.push(toLocalDateKey(new Date(voucher.createdAt)));
      } else if (paymentAccount === 'BANK') {
        bankOutTotal += voucher.refundAmount;
        bankTransactionsCount += 1;
      }
    }
    const openingBalanceIsInitial = isCashbookOpeningBalanceInitial(
      cashbookOpeningBalance,
      cashActivityDates
    );
    const openingBal = openingBalanceIsInitial && cashbookOpeningBalance
      && cashbookOpeningBalance.entryDate <= todayKey
      ? Number(cashbookOpeningBalance.amount || 0)
      : 0;
    const cashbookBalance = openingBal + cashbookInTotal - cashbookOutTotal;

    const pendingSalesOrders = salesOrders.filter(
      (order) => order.status === 'draft' || order.status === 'confirmed'
    );
    const salesOrderOpenCount = pendingSalesOrders.length;
    const salesOrderTotal = pendingSalesOrders.reduce((sum, order) => sum + Number(order.total || 0), 0);

    const openSalesQuotations = salesQuotations.filter(
      (q) => q.status !== 'invoiced' && q.status !== 'cancelled'
    );
    const salesQuotationOpenCount = openSalesQuotations.length;
    const salesQuotationTotal = openSalesQuotations.reduce((sum, q) => sum + Number(q.total || 0), 0);

    const shiftMode: 'daily' | 'manual' | 'off' =
      settings.enableCounterShift === false
        ? 'off'
        : settings.enableDailyCounterShift
          ? 'daily'
          : 'manual';

    return {
      currencySymbol: settings.currencySymbol || 'SAR',
      decimalPoints: settings.decimalPoints ?? 2,
      storeName: settings.storeName || appName,
      storeNameAr: settings.storeNameAr || '',
      todaySalesTotal,
      todaySalesCount,
      todayCashSales,
      todayCardSales,
      totalSalesTotal,
      totalSalesCount: completedSales.length,
      draftSalesCount,
      pendingReceivables,
      totalVatCollected,
      todayPurchasesTotal,
      todayPurchasesCount,
      totalPurchasesTotal,
      totalPurchasesCount: purchases.length,
      pendingPayables,
      totalProducts: products.length,
      lowStockCount,
      outOfStockCount,
      stockValue,
      goodsReceiptCount: goodsReceipts.filter((g) => g.status !== 'cancelled').length,
      goodsReceiptPendingCount: goodsReceipts.filter((g) => g.status === 'received').length,
      repackingCount: repackings.filter((r) => r.status !== 'cancelled').length,
      todayRepackingCount: repackings.filter(
        (r) => r.status !== 'cancelled' && (r.repackDate || '').slice(0, 10) === todayKey
      ).length,
      repackingTotalPacks: repackings
        .filter((r) => r.status !== 'cancelled')
        .reduce((sum, r) => sum + r.items.reduce((s, it) => s + it.packCount, 0), 0),
      scrapBuyingPendingCount: scrapBuyings.filter((s) => s.status === 'temporary').length,
      scrapBuyingTotal: scrapBuyings
        .filter((s) => s.status === 'temporary')
        .reduce((sum, s) => sum + Number(s.subtotal || 0), 0),
      scrapBuyingNetKg: scrapBuyings
        .filter((s) => s.status === 'temporary')
        .reduce((sum, s) => sum + s.items.reduce((is, it) => is + Number(it.netWeight || 0), 0), 0),
      totalCustomers: customers.length,
      totalVendors: vendors.length,
      salesReturnCount: salesReturnVouchers.length,
      salesReturnTotal,
      todaySalesReturnCount,
      purchaseReturnCount: purchaseReturnVouchers.length,
      purchaseReturnTotal,
      todayPurchaseReturnCount,
      salesOrderCount: pendingSalesOrders.length,
      salesOrderOpenCount,
      salesOrderTotal,
      salesQuotationCount: salesQuotations.length,
      salesQuotationOpenCount,
      salesQuotationTotal,
      cashbookBalance,
      cashbookInTotal,
      cashbookOutTotal,
      cashbookEntriesCount: cashbookEntries.length,
      bankBalance: bankInTotal - bankOutTotal,
      bankInTotal,
      bankOutTotal,
      bankTransactionsCount,
      bankAccountsCount: bankAccounts.length,
      taxRate: settings.taxRate ?? 15,
      eInvoiceEnabled: Boolean(settings.enableZatcaEinvoice),
      paperWidth: settings.paperWidth || '80mm',
      shiftMode,
    };
  }, [
    appName,
    bankAccounts,
    cashbookEntries,
    cashbookOpeningBalance,
    customers.length,
    goodsReceipts,
    products,
    purchaseReturnVouchers,
    purchases,
    repackings,
    scrapBuyings,
    sales,
    salesDrafts,
    salesOrders,
    salesQuotations,
    salesReturnVouchers,
    settings,
    vendors.length,
  ]);

  return (
    <LanguageProvider initialLanguage={settings.appLanguage}>
      <>
        <PwaStatusBar />
        {terminalBlockInfo && (
          <AdditionalSystemRegistrationModal
            info={terminalBlockInfo}
            onActivated={() => {
              setTerminalBlockInfo(null);
              void checkTerminalAuthorization();
              if (currentUser) void fetchAll();
            }}
            onRetryCheck={checkTerminalAuthorization}
          />
        )}
        {!currentUser ? (
          <>
            <LoginForm
              appScreenMode={loginScreenMode}
              onLoginSuccess={handleLoginSuccess}
              onDemoRegistrationRequested={handleDemoRegistrationRequested}
              initialError={loginError}
            />
            {loginDemoRegistration && (
              <DemoRegistrationWindow
                requestedBy={loginDemoRegistration.user.username}
                demoAccessStatus={loginDemoRegistration.status}
                onClose={() => setLoginDemoRegistration(null)}
                onDemoActivated={handleDemoActivated}
              />
            )}
          </>
        ) : (
          <div
            data-theme={theme}
            data-screen-mode={effectiveScreenMode}
            className={`pos-app-shell${effectiveTab === 'register' ? ' sales-screen-compact-hints' : ''}${activeReceipt || flyErpCompletion ? ' invoice-print-open' : ''} h-[100dvh] max-h-[100dvh] w-screen flex flex-col bg-slate-50 text-slate-900 overflow-hidden`}
          >
          {!loading && (
          <TopBar
            appName={appName}
            appScreenMode={effectiveScreenMode}
            rposTicketWidth={isRposMode && effectiveTab === 'register' ? rposTicketWidth : undefined}
            menuType={effectiveMenuType}
            activeTab={effectiveTab}
            activeSettingsSection={settingsSection}
            showSettingsComponent={showSettingsComponent}
            isAppAdmin={isAppAdmin}
            onSelectTab={(tab) => {
              if (tab === 'reports') setReportsInitialReport(null);
              setActiveTab(tab);
            }}
            onSelectReport={(report) => {
              setReportsInitialReport(report);
              setActiveTab('reports');
            }}
            onSettingsSectionChange={setSettingsSection}
            onSettingsComponentChange={setShowSettingsComponent}
            settingsWorkspace={settingsWorkspace}
            onSettingsLauncherChange={setShowSettingsWorkspace}
            onLogout={handleLogout}
            onOpenCashbook={() => setCashbookModalOpen(true)}
            currentUser={currentUser}
            disabledAppComponents={settings.disabledAppComponents}
            iconOnlyLauncher={iconOnlyLauncher}
            launcherBackgroundDataUrl={settings.launcherBackgroundDataUrl}
            launcherSummary={launcherSummary}
            openLauncherOnMount={openLauncherAfterLogin}
            onLauncherOpened={handleLauncherOpened}
            sideNavOpen={flyErpSideNavOpen}
            onToggleSideNav={() => setFlyErpSideNavOpen((open) => !open)}
            billingInvoiceType={billingInvoiceType}
            billingInvoiceNumber={
              effectiveTab === 'register' || effectiveTab === 'sales-entry'
                ? nextSalesInvoiceNumber
                : undefined
            }
            enableTableManagement={Boolean(settings.enableTableManagement)}
            enableOrderManagement={Boolean(settings.enableOrderManagement)}
            occupiedTablesCount={runningOrders.filter((o) => Boolean(o.tableId)).length}
            activeRunningOrdersCount={runningOrders.length}
            demoExpiresAt={currentUser.demoMode ? currentUser.demoExpiresAt : undefined}
            registeredSystem={settings.registeredSystem === true}
            amcStartDate={settings.registrationDetails?.amcStartDate}
            amcEndDate={settings.registrationDetails?.amcEndDate}
            purchaseVoucherNumber={effectiveTab === 'purchases' ? nextPurchaseVoucherNumber : undefined}
            purchaseVendor={effectiveTab === 'purchases' ? purchaseVendor : null}
            erpTickets={isErpMode ? erpTicketSummaries : undefined}
            onSelectErpTicket={isErpMode ? handleSelectErpTicket : undefined}
            onAddErpTicket={isErpMode ? handleAddErpTicket : undefined}
            onCloseErpTicket={isErpMode ? handleCloseErpTicket : undefined}
          />
          )}

          {loading ? (
            <AppLoadingSplash
              isRtl={settings.appLanguage === 'ar'}
              businessName={
                settings.appLanguage === 'ar'
                  ? settings.storeNameAr || settings.storeName || terminalBusinessName || appName
                  : settings.storeName || terminalBusinessName || appName
              }
            />
          ) : (
            <main className="win11-app-content flex-1 flex min-h-0 overflow-hidden">
          {usesSideNav && (
            <FlyErpSideNav
              isOpen={flyErpSideNavOpen}
              variant="flyerp"
              appScreenMode={effectiveScreenMode}
              activeTab={effectiveTab}
              accountsSubtab={accountsSubtab}
              hasPermission={hasPermission}
              onSelectTab={(tab) => {
                setShowSettingsWorkspace(false);
                setShowSettingsComponent(false);
                if (tab === 'reports') setReportsInitialReport(null);
                setActiveTab(tab);
              }}
              onSelectAccountsSubtab={setAccountsSubtab}
              onOpenLedger={() => {
                setReportsInitialReport('LEDGER');
                setActiveTab('reports');
              }}
              onOpenCashbook={() => setCashbookModalOpen(true)}
              onCloseMobile={() => {
                if (typeof window !== 'undefined' && window.innerWidth < 1280) {
                  setFlyErpSideNavOpen(false);
                }
              }}
            />
          )}
          <div className="flex-1 min-w-0 min-h-0 flex overflow-hidden">
          {effectiveTab === 'sales-entry' && (
            isFlyErpMode || flyErpInvoiceToEdit ? (
              <FlyErpSalesView
                products={salesProducts}
                customers={customers}
                sales={sales}
                salesDrafts={salesDrafts}
                settings={settings}
                editingSale={flyErpInvoiceToEdit}
                onInvoiceTypeChange={setBillingInvoiceType}
                onSaleCompleted={handleSaleCompleted}
                onLoadDraft={(draft) => {
                  setFlyErpInvoiceToEdit(draft);
                }}
                onDeleteDraft={canDeleteSales ? async (draftId) => {
                  await handleDeleteSalesDraft(draftId);
                  if (flyErpInvoiceToEdit?.id === draftId && flyErpInvoiceToEdit?.status === 'DRAFT') {
                    setFlyErpInvoiceToEdit(null);
                  }
                } : undefined}
                onCancelEdit={() => {
                  const wasDraft = flyErpInvoiceToEdit?.status === 'DRAFT';
                  setFlyErpInvoiceToEdit(null);
                  if (!wasDraft) {
                    setActiveTab('sales');
                  }
                }}
                onCustomerCreated={(customer) => {
                  setCustomers((current) => [
                    customer,
                    ...current.filter((entry) => entry.id !== customer.id),
                  ]);
                }}
                onOpenSalesHistory={hasPermission('sales') ? () => {
                  setFlyErpInvoiceToEdit(null);
                  setActiveTab('sales');
                } : undefined}
                onOpenServiceMaster={hasPermission('inventory') ? () => {
                  setProductCreateBarcode('');
                  setProductCreateReturnTab('sales-entry');
                  setProductCreateRequest((request) => request + 1);
                } : undefined}
                onEditService={hasPermission('inventory') ? (product) => {
                  setProductEditRequest((request) => ({
                    product,
                    requestId: (request?.requestId || 0) + 1,
                  }));
                } : undefined}
              />
            ) : (
              <ErpSalesView
                products={salesProducts}
                customers={customers}
                sales={sales}
                salesDrafts={salesDrafts}
                purchases={purchases}
                settings={settings}
                ticket={activeErpTicket}
                onUpdateTicket={handleUpdateActiveErpTicket}
                onClearTicket={handleClearActiveErpTicket}
                onCompleteTicket={handleCompleteActiveErpTicket}
                onLoadDraft={handleLoadErpDraft}
                onNavigateInvoice={handleNavigateErpInvoice}
                onOpenSalesHistory={
                  hasPermission('sales') ? () => setActiveTab('sales') : undefined
                }
                salesOrders={salesOrders}
                salesQuotations={salesQuotations}
                onLoadSalesQuotationsToSales={handleLoadSalesQuotationsToSales}
                onSalesQuotationsInvoiced={(quotationIds, sale) => {
                  setSalesQuotations((prev) =>
                    prev.map((q) =>
                      quotationIds.includes(q.id)
                        ? {
                            ...q,
                            status: 'invoiced',
                            convertedSaleId: sale.id,
                            convertedReceiptNumber: sale.receiptNumber,
                          }
                        : q
                    )
                  );
                }}
                onConvertSalesQuotationToOrder={async (quotationId) => {
                  const res = await fetch(`/api/sales-quotations/${quotationId}/convert-to-order`, {
                    method: 'POST',
                  });
                  const body = await res.json();
                  if (!res.ok) throw new Error(body?.error || 'Failed to convert quotation to order');
                  setSalesQuotations((prev) =>
                    prev.map((q) => (q.id === quotationId ? body.quotation : q))
                  );
                  setSalesOrders((prev) => [body.order, ...prev]);
                  await fetchAll();
                  return body as { quotation: SalesQuotation; order: SalesOrder };
                }}
                onOpenSalesOrders={
                  hasPermission('sales-orders') ? () => setActiveTab('sales-orders') : undefined
                }
                onOpenSalesQuotations={
                  hasPermission('sales-quotations') ? () => setActiveTab('sales-quotations') : undefined
                }
                onOpenSalesReturn={
                  hasPermission('return-register') ? () => setActiveTab('return-register') : undefined
                }
                onLoadSalesOrdersToSales={handleLoadSalesOrdersToSales}
                onDeleteSalesOrder={
                  canDeleteSales
                    ? async (orderId) => {
                        const res = await fetch(`/api/sales-orders/${orderId}`, { method: 'DELETE' });
                        const body = await res.json().catch(() => null);
                        if (!res.ok) throw new Error(body?.error || 'Failed to delete sales order');
                        setSalesOrders((prev) => prev.filter((o) => o.id !== orderId));
                        setSalesOrderTicket((prev) =>
                          prev.editingSaleId === orderId ? createNewErpTicketTab(1) : prev
                        );
                        await fetchAll();
                      }
                    : undefined
                }
                onSalesOrdersInvoiced={(orderIds, sale) => {
                  setSalesOrders((prev) =>
                    prev.map((o) =>
                      orderIds.includes(o.id)
                        ? {
                            ...o,
                            status: 'invoiced',
                            convertedSaleId: sale.id,
                            convertedReceiptNumber: sale.receiptNumber,
                          }
                        : o
                    )
                  );
                }}
                onConvertSalesOrder={async (orderId) => {
                  const res = await fetch(`/api/sales-orders/${orderId}/convert-to-sale`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      appScreenMode: runtimeScreenMode || launchScreenMode || 'erp',
                    }),
                  });
                  const body = await res.json();
                  if (!res.ok) throw new Error(body?.error || 'Failed to convert order');
                  setSalesOrders((prev) => prev.map((o) => (o.id === orderId ? body.order : o)));
                  setSales((prev) => [body.sale, ...prev]);
                  const pRes = await fetch('/api/products');
                  if (pRes.ok) setProducts(await pRes.json());
                  return body as { order: SalesOrder; sale: Sale };
                }}
                onOpenCustomerLedger={
                  hasPermission('reports')
                    ? (customerId) => {
                        setSelectedLedgerCustomerId(customerId);
                        setReportsInitialReport('LEDGER');
                        setActiveTab('reports');
                      }
                    : undefined
                }
                readOnlyInvoiceId={readOnlyErpInvoiceId}
                onReadOnlyInvoiceChange={setReadOnlyErpInvoiceId}
                canEditInvoice={canEditSales}
                onDeleteDraft={
                  canDeleteSales
                    ? async (draftId) => {
                        await handleDeleteSalesDraft(draftId);
                        setErpTicketsState((prev) => ({
                          ...prev,
                          tabs: prev.tabs.map((tab) =>
                            tab.editingSaleId === draftId
                              ? {
                                  ...createNewErpTicketTab(tab.tabNumber, tab.id),
                                  label: tab.label,
                                }
                              : tab
                          ),
                        }));
                      }
                    : undefined
                }
                onSaleCompleted={handleSaleCompleted}
                onInvoiceTypeChange={setBillingInvoiceType}
                onCustomerCreated={(customer) => {
                  setCustomers((current) => [
                    customer,
                    ...current.filter((entry) => entry.id !== customer.id),
                  ]);
                }}
                onEditProduct={
                  canEditProduct
                    ? (product) =>
                        setProductEditRequest((request) => ({
                          product,
                          requestId: (request?.requestId || 0) + 1,
                        }))
                    : undefined
                }
                onOpenPrintSettings={
                  hasPermission('settings')
                    ? () => setSalesInvoicePrintSettingsOpen(true)
                    : undefined
                }
              />
            )
          )}
          {effectiveTab === 'register' && (
            <div
              style={isRposMode
                ? { '--rpos-ticket-width': `${rposTicketWidth}px` } as React.CSSProperties
                : undefined}
              className={`${isRposMode ? 'rpos-register-main w-full' : 'w-full min-[900px]:w-2/3'} flex min-w-0 flex-col min-h-0`}
            >
              <div className="flex-1 min-w-0 min-h-0 flex">
                <RegisterView
                  products={salesProducts}
                  inventoryOptionsVersion={inventoryOptionsVersion}
                  activeTableContext={activeTableContext}
                  onClearTableContext={() => setActiveTableContext(null)}
                  onRunningOrdersChanged={refreshRestaurantData}
                  onOpenTables={() => setActiveTab('tables')}
                  currentUserName={currentUser.displayName || currentUser.username}
                  customers={customers}
                  onRefreshCustomers={refreshCustomers}
                  sales={sales}
                  settings={{ ...settings, posScreenLayout: isRposMode ? 'rpos' : 'pos' }}
                  rposTicketWidth={rposTicketWidth}
                  onInvoiceTypeChange={setBillingInvoiceType}
                  onRposTicketWidthChange={setRposTicketWidth}
                  onSaleCompleted={handleSaleCompleted}
                  restoredSale={restoredSale}
                  onClearRestoredSale={() => setRestoredSale(null)}
                  receiptModalOpen={Boolean(activeReceipt || flyErpCompletion)}
                  onOpenSalesHistory={
                    hasPermission('sales') ? () => setActiveTab('sales') : undefined
                  }
                  onOpenInventory={
                    hasPermission('inventory') ? () => setActiveTab('inventory') : undefined
                  }
                  onEditProduct={
                    canEditProduct
                      ? (product) =>
                          setProductEditRequest((request) => ({
                            product,
                            requestId: (request?.requestId || 0) + 1,
                          }))
                      : undefined
                  }
                  onAddProduct={
                    canAddProduct
                      ? (barcode) => {
                          setProductCreateBarcode(barcode);
                          setProductCreateReturnTab('register');
                          setProductCreateRequest((request) => request + 1);
                        }
                      : undefined
                  }
                  productEditorOpen={Boolean(productEditRequest)}
                  productCreateModalOpen={
                    effectiveTab === 'register' && productCreateReturnTab === 'register'
                  }
                />
              </div>
            </div>
          )}

          {(effectiveTab === 'register' ||
            effectiveTab === 'purchases' ||
            effectiveTab === 'purchase-history' ||
            effectiveTab === 'sales-entry') &&
            hasPermission('inventory') &&
            productEditRequest && (
            <InventoryView
              products={products}
              purchases={purchases}
              purchaseReturnVouchers={purchaseReturnVouchers}
              sales={sales}
              salesReturnVouchers={salesReturnVouchers}
              settings={{ ...settings, posScreenLayout: isRposMode ? 'rpos' : 'pos' }}
              theme={theme}
              onRefreshProducts={refreshProducts}
              editProductRequest={productEditRequest}
              editProductOnly
              isFlyErpMode={isFlyErpMode}
              onProductEditorClosed={(requestId) => {
                setProductEditRequest((request) =>
                  request?.requestId === requestId ? null : request
                );
                if (effectiveTab === 'purchases') {
                  setPurchaseBarcodeFocusRequest((request) => request + 1);
                }
              }}
            />
          )}

          {((effectiveTab === 'inventory' && hasPermission('inventory')) ||
            (((productCreateReturnTab === 'purchases' ||
              (effectiveTab === 'register' && productCreateReturnTab === 'register') ||
              (effectiveTab === 'sales-entry' && productCreateReturnTab === 'sales-entry')) &&
              hasPermission('inventory')))) && (
            <div className={effectiveTab === 'inventory' ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
              <InventoryView
                isFlyErpMode={isFlyErpMode}
                products={products}
                purchases={purchases}
                purchaseReturnVouchers={purchaseReturnVouchers}
                sales={sales}
                salesReturnVouchers={salesReturnVouchers}
                settings={{ ...settings, posScreenLayout: isRposMode ? 'rpos' : 'pos' }}
                theme={theme}
                onSaveSettings={handleSaveSettings}
                onSaveFastMovingTabs={handleSaveFastMovingTabs}
                onSaveFastMovingShowImages={handleSaveFastMovingShowImages}
                onSaveFastMovingMode={handleSaveFastMovingMode}
                onRefreshProducts={refreshProducts}
                onProductMerged={fetchAll}
                onInventoryOptionsChanged={() => void refreshInventoryOptions()}
                createProductRequest={productCreateRequest}
                createProductBarcode={productCreateBarcode}
                createServiceRequest={productCreateReturnTab === 'sales-entry'}
                onCreateProductRequestHandled={handleProductCreateRequestHandled}
                returnToSourceAfterCreate={Boolean(productCreateReturnTab)}
                onProductCreated={handleProductCreatedFromRegister}
                onProductCreateCancelled={handleProductCreateCancelled}
                warrantyClaims={warrantyClaims}
                onRefreshWarrantyClaims={async () => {
                  const res = await fetch('/api/warranty-claims');
                  if (res.ok) setWarrantyClaims(await res.json());
                }}
              />
            </div>
          )}

          {effectiveTab === 'files' && hasPermission('files') && <FilesView />}
          {effectiveTab === 'shift' && currentUser && (
            <ShiftView currentUser={currentUser} settings={settings} theme={theme} />
          )}

          {(hasPermission('purchases') ||
            hasPermission('purchase-history') ||
            hasPermission('purchase-return-register')) && (
            <div
              className={
                effectiveTab === 'purchases' ||
                effectiveTab === 'purchase-history' ||
                effectiveTab === 'purchase-return-register'
                  ? 'flex min-h-0 min-w-0 flex-1 flex-col'
                  : 'hidden'
              }
              aria-hidden={
                effectiveTab !== 'purchases' &&
                effectiveTab !== 'purchase-history' &&
                effectiveTab !== 'purchase-return-register'
              }
            >
              <PurchasesView
                isActive={
                  effectiveTab === 'purchases' ||
                  effectiveTab === 'purchase-history' ||
                  effectiveTab === 'purchase-return-register'
                }
                page={effectiveTab === 'purchase-history' ? 'history' : 'entry'}
                mode={effectiveTab === 'purchase-return-register' ? 'purchase-return' : 'purchase'}
                focusBarcodeRequest={purchaseBarcodeFocusRequest}
                onNavigatePage={handlePurchasesNavigatePage}
                onSelectedVendorChange={setPurchaseVendor}
                purchases={purchases}
                purchaseReturnVouchers={purchaseReturnVouchers}
                sales={sales}
                salesReturnVouchers={salesReturnVouchers}
                vendors={vendors}
                products={
                  effectiveTab === 'purchase-return-register'
                    ? activeProducts
                    : purchaseProducts
                }
                settings={settings}
                onRefreshPurchases={refreshPurchases}
                onRefreshProducts={refreshProducts}
                onRefreshVendors={refreshParties}
                onDeletePurchase={canDeletePurchase ? handleDeletePurchase : undefined}
                onEditPurchase={canEditPurchase ? handleEditPurchase : undefined}
                onCreatePurchaseReturn={
                  canAddPurchaseReturn
                    ? handleCreatePurchaseReturn
                    : undefined
                }
                onEditProduct={canEditProduct ? handleRequestEditProduct : undefined}
                onAddProduct={canAddProduct ? handlePurchasesAddProduct : undefined}
                prefillGoodsReceipts={prefillPurchaseGrns}
                onClearPrefillGoodsReceipts={() => setPrefillPurchaseGrns(null)}
                onRefreshGoodsReceipts={async () => {
                  const res = await fetch('/api/goods-receipts');
                  if (res.ok) setGoodsReceipts(await res.json());
                }}
                onPayPurchase={
                  hasPermission('accounts')
                    ? (purchase, balanceDue) => {
                        setCashbookModalTab('PAYMENT');
                        setCashbookSettlementTarget({
                          direction: 'OUT',
                          partyName: purchase.vendorName,
                          voucherType: 'PURCHASE',
                          voucherId: purchase.id,
                          voucherNumber: purchase.invoiceNumber,
                          balanceDue,
                        });
                        setCashbookModalOpen(true);
                      }
                    : undefined
                }
              />
            </div>
          )}

          {['accounts', 'customers', 'vendors'].includes(effectiveTab) && (
            <AccountsNavigation
              isRtl={settings.appLanguage === 'ar'}
              effectiveTab={effectiveTab}
              accountsSubtab={accountsSubtab}
              hasPermission={hasPermission}
              onSelect={(tab, subtab) => {
                setAccountsSubtab(subtab);
                setActiveTab(tab);
              }}
              onOpenCashbook={() => setCashbookModalOpen(true)}
            >
                {effectiveTab === 'accounts' && (accountsSubtab === 'overview' || accountsSubtab === 'chart-of-accounts') && (
                  <AccountsHubView
                    section={accountsSubtab === 'chart-of-accounts' ? 'chart' : 'overview'}
                    chartAccounts={chartAccounts}
                    bankAccounts={bankAccounts}
                    customers={customers}
                    vendors={vendors}
                    products={products}
                    sales={sales}
                    returnVouchers={salesReturnVouchers}
                    purchases={purchases}
                    purchaseReturnVouchers={purchaseReturnVouchers}
                    cashbookEntries={cashbookEntries}
                    cashbookOpeningBalance={cashbookOpeningBalance}
                    ledgerOpeningBalances={ledgerOpeningBalances}
                    settings={settings}
                    canManage={hasPermission('accounts')}
                    onRefreshChart={refreshChartAccounts}
                    onNavigate={(target) => {
                      if (target.openCashbook) {
                        setCashbookModalOpen(true);
                        return;
                      }
                      if (target.subtab) setAccountsSubtab(target.subtab);
                      setActiveTab(target.tab);
                    }}
                  />
                )}

                {effectiveTab === 'accounts' && accountsSubtab === 'ledger' && (
                  <LedgerView
                    sales={sales}
                    returnVouchers={salesReturnVouchers}
                    purchases={purchases}
                    customers={customers}
                    vendors={vendors}
                    cashbookEntries={cashbookEntries}
                    cashbookOpeningBalance={cashbookOpeningBalance}
                    ledgerOpeningBalances={ledgerOpeningBalances}
                    bankAccountNames={bankAccounts.map((account) => account.name)}
                    settings={settings}
                  />
                )}

                {effectiveTab === 'accounts' && accountsSubtab === 'opening-balance' && (
                  <OpeningBalanceView
                    bankAccounts={bankAccounts}
                    customers={customers}
                    vendors={vendors}
                    openingBalances={ledgerOpeningBalances}
                    cashbookOpeningBalance={cashbookOpeningBalance}
                    currency={settings.currencySymbol || 'SAR'}
                    canManage={hasPermission('accounts')}
                    onRefresh={refreshLedgerOpeningBalances}
                  />
                )}

                {effectiveTab === 'customers' && hasPermission('customers') && (
                  <CustomersView
                    customers={customers}
                    settings={settings}
                    onRefresh={refreshParties}
                  />
                )}

                {effectiveTab === 'vendors' && hasPermission('vendors') && (
                  <VendorsView
                    vendors={vendors}
                    settings={settings}
                    onRefresh={refreshParties}
                  />
                )}

            </AccountsNavigation>
          )}

          {effectiveTab === 'purchase-return-history' && hasPermission('purchase-return-history') && (
            <PurchaseReturnHistoryView
              vouchers={purchaseReturnVouchers}
              settings={settings}
              onCreateReturn={
                canAddPurchaseReturn
                  ? () => setActiveTab('purchase-return-register')
                  : undefined
              }
              onDeleteVoucher={canDeletePurchaseReturn ? handleDeletePurchaseReturn : undefined}
            />
          )}

          {effectiveTab === 'sales-orders' && (
            <ErpSalesView
              documentMode="sales-order"
              cashierName={currentUser.displayName}
              products={salesProducts}
              customers={customers}
              sales={sales}
              purchases={purchases}
              settings={settings}
              ticket={salesOrderTicket}
              salesOrders={salesOrders}
              salesQuotations={salesQuotations}
              onConvertSalesQuotationToOrder={async (quotationId) => {
                const res = await fetch(`/api/sales-quotations/${quotationId}/convert-to-order`, {
                  method: 'POST',
                });
                const body = await res.json();
                if (!res.ok) throw new Error(body?.error || 'Failed to convert quotation to order');
                setSalesQuotations((prev) =>
                  prev.map((q) => (q.id === quotationId ? body.quotation : q))
                );
                setSalesOrders((prev) => [body.order, ...prev]);
                await fetchAll();
                return body as { quotation: SalesQuotation; order: SalesOrder };
              }}
              onUpdateTicket={(updater) =>
                setSalesOrderTicket((prev) => updater(prev))
              }
              onClearTicket={() => setSalesOrderTicket(createNewErpTicketTab(1))}
              onCompleteTicket={() => setSalesOrderTicket(createNewErpTicketTab(1))}
              onSaleCompleted={() => {}}
              onLoadSalesOrdersToSales={handleLoadSalesOrdersToSales}
              onDeleteSalesOrder={
                canDeleteSales
                  ? async (orderId) => {
                      const res = await fetch(`/api/sales-orders/${orderId}`, { method: 'DELETE' });
                      const body = await res.json().catch(() => null);
                      if (!res.ok) throw new Error(body?.error || 'Failed to delete sales order');
                      setSalesOrders((prev) => prev.filter((o) => o.id !== orderId));
                      setSalesOrderTicket((prev) =>
                        prev.editingSaleId === orderId ? createNewErpTicketTab(1) : prev
                      );
                      await fetchAll();
                    }
                  : undefined
              }
              onSaveSalesOrder={async (input, editingOrderId) => {
                const endpoint = editingOrderId
                  ? `/api/sales-orders/${editingOrderId}`
                  : '/api/sales-orders';
                const method = editingOrderId ? 'PUT' : 'POST';
                const res = await fetch(endpoint, {
                  method,
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(input),
                });
                const body = await res.json();
                if (!res.ok) throw new Error(body?.error || 'Failed to save sales order');
                setSalesOrders((prev) =>
                  editingOrderId
                    ? prev.map((o) => (o.id === editingOrderId ? body : o))
                    : [body, ...prev]
                );
                return body as SalesOrder;
              }}
              onConvertSalesOrder={async (orderId) => {
                const res = await fetch(`/api/sales-orders/${orderId}/convert-to-sale`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    appScreenMode: runtimeScreenMode || launchScreenMode || 'erp',
                  }),
                });
                const body = await res.json();
                if (!res.ok) throw new Error(body?.error || 'Failed to convert order');
                setSalesOrders((prev) => prev.map((o) => (o.id === orderId ? body.order : o)));
                setSales((prev) => [body.sale, ...prev]);
                const pRes = await fetch('/api/products');
                if (pRes.ok) setProducts(await pRes.json());
                return body as { order: SalesOrder; sale: Sale };
              }}
              onOpenSalesHistory={
                hasPermission('sales') ? () => setActiveTab('sales') : undefined
              }
              onCustomerCreated={(customer) =>
                setCustomers((prev) =>
                  prev.some((c) => c.id === customer.id) ? prev : [customer, ...prev]
                )
              }
              onInvoiceTypeChange={setBillingInvoiceType}
            />
          )}

          {effectiveTab === 'sales-quotations' && (
            <ErpSalesView
              documentMode="sales-quotation"
              cashierName={currentUser.displayName}
              products={salesProducts}
              customers={customers}
              sales={sales}
              purchases={purchases}
              settings={settings}
              ticket={salesQuotationTicket}
              salesOrders={salesOrders}
              salesQuotations={salesQuotations}
              onUpdateTicket={(updater) =>
                setSalesQuotationTicket((prev) => updater(prev))
              }
              onClearTicket={() => setSalesQuotationTicket(createNewErpTicketTab(1))}
              onCompleteTicket={() => setSalesQuotationTicket(createNewErpTicketTab(1))}
              onSaleCompleted={() => {}}
              onLoadSalesQuotationsToSales={handleLoadSalesQuotationsToSales}
              onConvertSalesQuotationToOrder={async (quotationId) => {
                const res = await fetch(`/api/sales-quotations/${quotationId}/convert-to-order`, {
                  method: 'POST',
                });
                const body = await res.json();
                if (!res.ok) throw new Error(body?.error || 'Failed to convert quotation to order');
                setSalesQuotations((prev) =>
                  prev.map((q) => (q.id === quotationId ? body.quotation : q))
                );
                setSalesOrders((prev) => [body.order, ...prev]);
                await fetchAll();
                return body as { quotation: SalesQuotation; order: SalesOrder };
              }}
              onDeleteSalesQuotation={
                canDeleteSales
                  ? async (quotationId) => {
                      const res = await fetch(`/api/sales-quotations/${quotationId}`, { method: 'DELETE' });
                      const body = await res.json().catch(() => null);
                      if (!res.ok) throw new Error(body?.error || 'Failed to delete sales quotation');
                      setSalesQuotations((prev) => prev.filter((q) => q.id !== quotationId));
                      setSalesQuotationTicket((prev) =>
                        prev.editingSaleId === quotationId ? createNewErpTicketTab(1) : prev
                      );
                      await fetchAll();
                    }
                  : undefined
              }
              onSaveSalesQuotation={async (input, editingQuotationId) => {
                const endpoint = editingQuotationId
                  ? `/api/sales-quotations/${editingQuotationId}`
                  : '/api/sales-quotations';
                const method = editingQuotationId ? 'PUT' : 'POST';
                const res = await fetch(endpoint, {
                  method,
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(input),
                });
                const body = await res.json();
                if (!res.ok) throw new Error(body?.error || 'Failed to save sales quotation');
                setSalesQuotations((prev) =>
                  editingQuotationId
                    ? prev.map((q) => (q.id === editingQuotationId ? body : q))
                    : [body, ...prev]
                );
                await fetchAll();
                return body as SalesQuotation;
              }}
              onOpenSalesHistory={
                hasPermission('sales') ? () => setActiveTab('sales') : undefined
              }
              onCustomerCreated={(customer) =>
                setCustomers((prev) =>
                  prev.some((c) => c.id === customer.id) ? prev : [customer, ...prev]
                )
              }
              onInvoiceTypeChange={setBillingInvoiceType}
            />
          )}

          {effectiveTab === 'sales' && (
            <SalesHistoryView
              sales={sales}
              returnVouchers={salesReturnVouchers}
              settings={settings}
              onReprintSale={canPrintSales ? handleReprintSale : undefined}
              onOpenReturnRegister={
                canAddSalesReturn
                  ? (sale) => {
                      setInitialReturnSales([sale]);
                      setActiveTab('return-register');
                    }
                  : undefined
              }
              onDeleteSale={canDeleteSales ? handleDeleteSale : undefined}
              onEditInvoice={canEditSales ? handleEditInvoice : undefined}
              onReceiveSalePayment={
                hasPermission('accounts')
                  ? (sale, balanceDue) => {
                      setCashbookModalTab('RECEIPT');
                      setCashbookSettlementTarget({
                        direction: 'IN',
                        partyName: sale.customerName,
                        voucherType: 'SALE',
                        voucherId: sale.id,
                        voucherNumber: sale.receiptNumber,
                        balanceDue,
                      });
                      setCashbookModalOpen(true);
                    }
                  : undefined
              }
            />
          )}

          {effectiveTab === 'return-register' && canReturnSales && (
            <SalesReturnRegisterView
              initialSales={initialReturnSales}
              sales={sales}
              customers={customers}
              settings={settings}
              cashierName={currentUser.displayName}
              editingVoucher={editingReturnVoucher || undefined}
              onInvoiceTypeChange={setBillingInvoiceType}
              onOpenReturnHistory={() => {
                setEditingReturnVoucher(null);
                setInitialReturnSales([]);
                setActiveTab('return-history');
              }}
              onCancel={() => {
                const wasEditing = Boolean(editingReturnVoucher);
                setEditingReturnVoucher(null);
                setInitialReturnSales([]);
                setActiveTab(
                  wasEditing
                    ? 'return-history'
                    : hasPermission('sales')
                      ? 'sales'
                      : 'return-history'
                );
              }}
              onProcessVoucher={handleCreateReturnVoucher}
              onUpdateVoucher={handleUpdateReturnVoucher}
            />
          )}

          {effectiveTab === 'return-history' && canReturnSales && (
            <SalesReturnHistoryView
              vouchers={salesReturnVouchers}
              settings={settings}
              onEditVoucher={canEditSalesReturn ? handleEditReturnVoucher : undefined}
              onDeleteVoucher={canDeleteSalesReturn ? handleDeleteReturnVoucher : undefined}
            />
          )}

          {effectiveTab === 'reports' && hasPermission('reports') && (
            <ReportsView
              key="reports"
              mode="reports"
              sales={sales}
              returnVouchers={salesReturnVouchers}
              purchases={purchases}
              purchaseReturnVouchers={purchaseReturnVouchers}
              goodsReceipts={goodsReceipts}
              repackings={repackings}
              scrapBuyings={scrapBuyings}
              customers={customers}
              vendors={vendors}
              products={products}
              ledgerOpeningBalances={ledgerOpeningBalances}
              initialReport={reportsInitialReport ?? undefined}
              ledgerView={
                <LedgerView
                  customers={customers}
                  vendors={vendors}
                  sales={sales}
                  purchases={purchases}
                  returnVouchers={salesReturnVouchers}
                  cashbookEntries={cashbookEntries}
                  cashbookOpeningBalance={cashbookOpeningBalance}
                  settings={settings}
                  initialCustomerId={selectedLedgerCustomerId}
                  onInitialCustomerSelectionHandled={() => setSelectedLedgerCustomerId(null)}
                  ledgerOpeningBalances={ledgerOpeningBalances}
                  bankAccountNames={bankAccounts.map((account) => account.name)}
                />
              }
              cashbookEntries={cashbookEntries}
              cashbookOpeningBalance={cashbookOpeningBalance}
              bankAccountNames={bankAccounts.map((account) => account.name)}
              canManageCashbook={isAdmin}
              onCreateCashbookEntry={handleCreateCashbookEntry}
              onUpdateCashbookEntry={handleUpdateCashbookEntry}
              onDeleteCashbookEntry={handleDeleteCashbookEntry}
              settings={settings}
            />
          )}

          {effectiveTab === 'barcode-print' && (
            <BarcodePrintView
              products={activeProducts}
              settings={settings}
              initialQueueItems={barcodePrefillItems}
              onInitialQueueConsumed={() => setBarcodePrefillItems(null)}
            />
          )}

          {effectiveTab === 'repacking' && hasPermission('repacking') && (
            <RepackingView
              products={products}
              repackings={repackings}
              settings={settings}
              currentUserName={currentUser.displayName}
              onCreateRepacking={async (input: CreateRepackingInput) => {
                const res = await fetch('/api/repackings', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(input),
                });
                const created = (await readApiResponse(res, 'Saving repacking voucher')) as RepackingVoucher;
                setRepackings((prev) => [created, ...prev]);
                await refreshProducts();
                return created;
              }}
              onCancelRepacking={async (id: number) => {
                const res = await fetch(`/api/repackings/${id}/cancel`, { method: 'POST' });
                const cancelled = (await readApiResponse(res, 'Cancelling repacking voucher')) as RepackingVoucher;
                setRepackings((prev) => prev.map((r) => (r.id === cancelled.id ? cancelled : r)));
                await refreshProducts();
                return cancelled;
              }}
              onPrintLabels={(items) => {
                setBarcodePrefillItems(items);
                setActiveTab('barcode-print');
              }}
            />
          )}

          {effectiveTab === 'tables' && (
            <TablesView
              floors={restaurantFloors}
              tables={restaurantTables}
              runningOrders={runningOrders}
              settings={settings}
              onRefresh={refreshRestaurantData}
              onSelectTable={(table, existingOrder) => {
                setActiveTableContext((prev) => ({
                  table,
                  order: existingOrder,
                  requestId: (prev?.requestId || 0) + 1,
                }));
                setActiveTab('register');
              }}
              onOpenOrdersBoard={() => setActiveTab('orders-board')}
            />
          )}

          {effectiveTab === 'orders-board' && (
            <OrdersBoardView
              runningOrders={runningOrders}
              settings={settings}
              onRefresh={refreshRestaurantData}
              onOpenOrderInRegister={(order) => {
                const matchedTable = order.tableId
                  ? restaurantTables.find((t) => t.id === order.tableId) || null
                  : null;
                setActiveTableContext((prev) => ({
                  table: matchedTable,
                  order,
                  requestId: (prev?.requestId || 0) + 1,
                }));
                setActiveTab('register');
              }}
              onOpenTables={() => setActiveTab('tables')}
            />
          )}

          {effectiveTab === 'scrap-buying' && hasPermission('scrap-buying') && (
            <ScrapBuyingView
              products={purchaseProducts}
              vendors={vendors}
              scrapBuyings={scrapBuyings}
              settings={settings}
              currentUserName={currentUser.displayName}
              onRefresh={fetchAll}
            />
          )}

          {effectiveTab === 'goods-receipt' && (
            <GoodsReceiptView
              products={purchaseProducts}
              vendors={vendors}
              goodsReceipts={goodsReceipts}
              settings={settings}
              receivedByName={currentUser.displayName || currentUser.username}
              canConvertToPurchase={hasPermission('purchases')}
              onSaveGoodsReceipt={async (input: CreateGoodsReceiptInput, editingId?: number) => {
                const url = editingId ? `/api/goods-receipts/${editingId}` : '/api/goods-receipts';
                const res = await fetch(url, {
                  method: editingId ? 'PUT' : 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(input),
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data?.error || 'Could not save goods receipt.');
                setGoodsReceipts((prev) =>
                  editingId ? prev.map((g) => (g.id === data.id ? data : g)) : [data, ...prev]
                );
                await refreshProducts();
                return data as GoodsReceipt;
              }}
              onCancelGoodsReceipt={async (id: number) => {
                const res = await fetch(`/api/goods-receipts/${id}/cancel`, { method: 'POST' });
                const data = await res.json();
                if (!res.ok) throw new Error(data?.error || 'Could not cancel goods receipt.');
                setGoodsReceipts((prev) => prev.map((g) => (g.id === data.id ? data : g)));
                await refreshProducts();
                return data as GoodsReceipt;
              }}
              onDeleteGoodsReceipt={async (id: number) => {
                const res = await fetch(`/api/goods-receipts/${id}`, { method: 'DELETE' });
                const data = await res.json().catch(() => null);
                if (!res.ok) throw new Error(data?.error || 'Could not delete goods receipt.');
                setGoodsReceipts((prev) => prev.filter((g) => g.id !== id));
              }}
              onLoadGoodsReceiptsToPurchase={(receipts) => {
                setPrefillPurchaseGrns(receipts);
                setActiveTab('purchases');
              }}
            />
          )}

          {effectiveTab === 'zatca' && (
            <ZatcaView
              settings={settings}
              canEdit={hasModuleAction(currentUser, 'zatca', 'edit')}
              onSaveSettings={handleSaveSettings}
              onOpenBusinessSettings={
                hasPermission('settings')
                  ? () => {
                      setSettingsSection('business');
                      setActiveTab('settings');
                    }
                  : undefined
              }
            />
          )}

          {effectiveTab === 'banking' && hasPermission('banking') && (
            <BankingView
              cashbookEntries={cashbookEntries}
              sales={sales}
              returnVouchers={salesReturnVouchers}
              ledgerOpeningBalances={ledgerOpeningBalances}
              customers={customers}
              vendors={vendors}
              settings={settings}
              canManage={hasPermission('accounts')}
              onCreateCashbookEntry={handleCreateCashbookEntryAndReturn}
              onRefreshAppData={fetchAll}
            />
          )}

          {effectiveTab === 'warranty' && hasPermission('warranty') && (
            <WarrantyView
              sales={sales}
              claims={warrantyClaims}
              onRefreshClaims={async () => {
                const res = await fetch('/api/warranty-claims');
                if (res.ok) setWarrantyClaims(await res.json());
              }}
            />
          )}

          {effectiveTab === 'ledger' && hasPermission('ledger') && (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              <LedgerView
                sales={sales}
                returnVouchers={salesReturnVouchers}
                purchases={purchases}
                customers={customers}
                vendors={vendors}
                cashbookEntries={cashbookEntries}
                cashbookOpeningBalance={cashbookOpeningBalance}
                ledgerOpeningBalances={ledgerOpeningBalances}
                bankAccountNames={bankAccounts.map((account) => account.name)}
                settings={settings}
                initialCustomerId={selectedLedgerCustomerId}
                onInitialCustomerSelectionHandled={() => setSelectedLedgerCustomerId(null)}
              />
            </div>
          )}

          {effectiveTab === 'settings' && !showSettingsWorkspace && settingsWorkspace}
          {effectiveTab === 'unavailable' && (
            <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-slate-600">
              No app components are enabled for your account. Contact aptadmin.
            </div>
          )}
          </div>
          </main>
          )}

          {salesInvoicePrintSettingsOpen && currentUser && hasPermission('settings') && (
            <div
              className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/50 p-3"
              role="dialog"
              aria-modal="true"
              aria-labelledby="sales-invoice-print-settings-title"
              onClick={(event) => {
                if (event.target === event.currentTarget) {
                  setSalesInvoicePrintSettingsOpen(false);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setSalesInvoicePrintSettingsOpen(false);
                }
              }}
            >
              <section className="pos-app-shell flex h-[75dvh] min-h-[320px] w-1/2 min-w-[320px] max-h-[650px] max-w-[640px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
                <SettingsView
                  {...settingsViewProps}
                  activeSection="print"
                  showSectionNavigation={false}
                  printDocumentOnly="sales-invoice"
                  onClose={() => setSalesInvoicePrintSettingsOpen(false)}
                />
              </section>
            </div>
          )}

          {activeReceipt && (
            <ThermalReceiptModal
              sale={activeReceipt.sale}
              returnVouchers={salesReturnVouchers.filter((voucher) =>
                voucher.items.some((item) => item.saleId === activeReceipt.sale.id)
              )}
              settings={settings}
              queuedOffline={activeReceipt.queuedOffline}
              canPrint={canPrintSales}
              onClose={() => {
                setActiveReceipt(null);
                postCustomerDisplayMessage({ type: 'ticket-opened' });
                window.requestAnimationFrame(() => {
                  const target = (
                    document.getElementById('pos-barcode-scanner-input') ||
                    document.querySelector('[data-erp-first-barcode="true"]')
                  ) as HTMLInputElement | null;
                  if (shouldAutoFocusForDesktop() && target && !target.disabled) {
                    target.focus();
                    target.select();
                  }
                });
              }}
            />
          )}
          {flyErpCompletion && (
            <FlyErpSaleCompletionModal
              sale={flyErpCompletion.sale}
              sales={sales}
              settings={settings}
              appScreenMode={effectiveScreenMode}
              customer={
                customers.find((customer) => customer.id === flyErpCompletion.sale.customerId) ||
                customers.find((customer) => customer.name === flyErpCompletion.sale.customerName)
              }
              queuedOffline={flyErpCompletion.queuedOffline}
              isReprint={flyErpCompletion.isReprint}
              onClose={() => {
                setFlyErpCompletion(null);
                postCustomerDisplayMessage({ type: 'ticket-opened' });
                window.requestAnimationFrame(() => {
                  const target = (
                    document.getElementById('pos-barcode-scanner-input') ||
                    document.querySelector('[data-erp-first-barcode="true"]')
                  ) as HTMLInputElement | null;
                  if (shouldAutoFocusForDesktop() && target && !target.disabled) {
                    target.focus();
                    target.select();
                  }
                });
              }}
            />
          )}
          {cashbookModalOpen && currentUser && (
            <div
              className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-2 sm:p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="cashbook-modal-title"
              onClick={(event) => {
                if (event.target === event.currentTarget) setCashbookModalOpen(false);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setCashbookModalOpen(false);
                }
              }}
            >
              <section className="pos-app-shell flex h-[calc(100dvh-128px)] max-h-[calc(100dvh-1rem)] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl sm:max-h-[calc(100dvh-2rem)]">
                <header className="flex shrink-0 items-end justify-between gap-2 border-b border-slate-200 bg-slate-200/75 px-3 pt-2 sm:px-4">
                  <h2 id="cashbook-modal-title" className="sr-only">
                    {settings.appLanguage === 'ar' ? 'المدفوعات والمقبوضات' : 'Payment & Receipts'}
                  </h2>
                  <nav
                    className="flex min-w-0 flex-1 items-end justify-start gap-1 overflow-x-auto"
                    role="tablist"
                    aria-label={settings.appLanguage === 'ar' ? 'المدفوعات والمقبوضات' : 'Payment & Receipts'}
                  >
                    {([
                      {
                        id: 'PAYMENT' as const,
                        label: settings.appLanguage === 'ar' ? 'دفعة (صرف)' : 'Payment',
                      },
                      {
                        id: 'RECEIPT' as const,
                        label: settings.appLanguage === 'ar' ? 'إيصال (قبض)' : 'Receipt',
                      },
                      {
                        id: 'HISTORY' as const,
                        label: settings.appLanguage === 'ar' ? 'المعاملات' : 'Transactions',
                      },
                    ]).map((tab) => {
                      const active = cashbookModalTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setCashbookModalTab(tab.id)}
                          className={`relative -mb-px flex h-9 shrink-0 items-center rounded-t-lg px-4 text-xs font-semibold transition-colors ${
                            active
                              ? 'z-10 border border-b-0 border-slate-200 bg-white text-slate-900 shadow-[0_-1px_2px_rgba(0,0,0,0.03)]'
                              : 'border border-transparent text-slate-600 hover:bg-white/60 hover:text-slate-900'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </nav>
                  <button
                    type="button"
                    onClick={() => setCashbookModalOpen(false)}
                    className="mb-1.5 shrink-0 rounded-lg border border-slate-300/80 bg-white/90 px-3 py-1 text-xs font-semibold text-slate-600 transition hover:bg-white hover:text-slate-900"
                  >
                    {settings.appLanguage === 'ar' ? 'إغلاق' : 'Close'}
                  </button>
                </header>
                <ReportsView
                  key="cashbook-modal"
                  mode="cashbook"
                  cashbookTab={cashbookModalTab}
                  showCashbookTabs={false}
                  sales={sales}
                  returnVouchers={salesReturnVouchers}
                  purchases={purchases}
                  purchaseReturnVouchers={purchaseReturnVouchers}
                  customers={customers}
                  vendors={vendors}
                  cashbookEntries={cashbookEntries}
                  cashbookOpeningBalance={cashbookOpeningBalance}
                  ledgerOpeningBalances={ledgerOpeningBalances}
                  canManageCashbook={hasPermission('accounts')}
                  onCreateCashbookEntry={handleCreateCashbookEntry}
                  onUpdateCashbookEntry={handleUpdateCashbookEntry}
                  onDeleteCashbookEntry={handleDeleteCashbookEntry}
                  onAdjustCashbookAllocations={handleAdjustCashbookAllocations}
                  initialSettlementTarget={cashbookSettlementTarget}
                  onInitialSettlementHandled={() => setCashbookSettlementTarget(null)}
                  accountOptions={Array.from(
                    new Set([
                      'Cash',
                      ...(bankAccounts.length === 0
                        ? ['Bank']
                        : bankAccounts.map((account) => account.name)),
                      ...chartAccounts
                        .filter((account) => account.isActive)
                        .map((account) => account.name),
                      ...customers.map((customer) => customer.name),
                      ...vendors.map((vendor) => vendor.name),
                    ])
                  )}
                  bankAccountNames={bankAccounts.map((account) => account.name)}
                  settings={settings}
                />
              </section>
            </div>
          )}
          </div>
        )}
        {closeDialogOpen && (
          <AppCloseDialog
            busy={closeBackupBusy}
            error={closeBackupError}
            onBackupAndClose={handleBackupAndClose}
            onCloseWithoutBackup={handleCloseWithoutBackup}
            onCancel={handleCancelClose}
          />
        )}
      </>
    </LanguageProvider>
  );
}

export default App;
