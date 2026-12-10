import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Minus,
  Plus,
  Search,
  Trash2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ShoppingBag,
  Edit2,
  ArrowRight,
  ArrowLeft,
  ArrowUpDown,
  X,
  Layers,
  LayoutGrid,
  List,
  Sparkles,
  Package,
  PackageCheck,
  CreditCard,
  Banknote,
  Eye,
  Printer,
  Barcode,
  History as HistoryIcon,
  Zap,
  UserPlus,
  UtensilsCrossed,
  Truck,
} from 'lucide-react';
import { formatUnitConversionDetail } from '../utils/unitConversion';
import { CustomerFormModal } from './CustomerFormModal';
import type {
  CartItem,
  Customer,
  DeliveryPlatform,
  InventoryOption,
  PaymentMethod,
  PaperWidth,
  Product,
  ProductCategory,
  RestaurantTable,
  RunningOrder,
  RunningOrderItem,
  Sale,
  StoreSettings,
} from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { ProductImage } from './ProductImage';
import { getPaymentMethods } from '../utils/paymentMethods';
import { getKotNumberFromInvoice } from '../utils/documentNumbers';
import { calculateSalesTax } from '../utils/salesTax';
import { createPrintTemplateJob, printTemplateJob } from '../printTemplates/render';
import { getPrintDocumentFormat, resolvePrintTemplate } from '../printTemplates/catalog';
import { DocumentTemplate } from '../printTemplates/DocumentTemplate';
import type { PrintDocumentData } from '../printTemplates/types';
import { shouldAutoFocusForDesktop } from '../utils/focusBehavior';
import {
  CUSTOMER_DISPLAY_CHANNEL,
  getScreenSaverConfigFromSettings,
  postCustomerDisplayMessage,
  type CustomerDisplayMessage,
} from '../utils/customerDisplay';
import { matchesSearchTerms, tokenizeSearchTerms } from '../utils/searchTerms';
import { normalizeFastMovingTabs } from '../utils/fastMovingTabs';

export interface InvoiceTab {
  id: string;
  tabNumber: number;
  label: string;
  invoiceNumber?: string;
  cart: CartItem[];
  customerName: string;
  discountType: 'fixed' | 'percent';
  discountValue: string;
  paymentMethod: PaymentMethod;
  cashTendered: string;
  cashTenderedManuallySet?: boolean;
  cardTendered?: string;
  editingSaleId?: number;
  editingOriginalItems?: Array<{
    productId: number;
    quantity: number;
    unitPrice: number;
    unitId?: string;
    unitsPerBase?: number;
  }>;
  isHeld: boolean;
  createdAt: string;
}

interface RegisterState {
  tabs: InvoiceTab[];
  activeTabId: string;
}

interface RegisterViewProps {
  products: Product[];
  customers?: Customer[];
  onRefreshCustomers?: () => Promise<void>;
  sales?: Sale[];
  settings: StoreSettings;
  rposTicketWidth: number;
  onRposTicketWidthChange: (width: number) => void;
  onSaleCompleted: (sale: Sale, queuedOffline: boolean) => void;
  restoredSale?: Sale | null;
  onClearRestoredSale?: () => void;
  receiptModalOpen?: boolean;
  onOpenSalesHistory?: () => void;
  onOpenInventory?: () => void;
  onEditProduct?: (product: Product) => void;
  onAddProduct?: (barcode: string) => void;
  productEditorOpen?: boolean;
  productCreateModalOpen?: boolean;
  onInvoiceTypeChange?: (type: 'B2B' | 'B2C') => void;
  inventoryOptionsVersion?: number;
  activeTableContext?: { table: RestaurantTable | null; order: RunningOrder | null; requestId: number } | null;
  onClearTableContext?: () => void;
  onRunningOrdersChanged?: () => Promise<void>;
  onOpenTables?: () => void;
  currentUserName?: string;
}

function isInventoryOption(value: unknown): value is InventoryOption {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'number' &&
    'type' in value &&
    (value.type === 'category' || value.type === 'brand' || value.type === 'taxRate' || value.type === 'unit') &&
    'value' in value &&
    typeof value.value === 'string' &&
    (!('imageData' in value) || typeof value.imageData === 'string') &&
    (!('hideFromCatalogue' in value) || typeof value.hideFromCatalogue === 'boolean')
  );
}

const REGISTER_STATE_KEY = 'counterline_register_state';
const RPOS_RESIZE_HANDLE_WIDTH = 8;

function getCartItemLineId(item: CartItem): string {
  return item.lineId || `${item.product.id}:${item.unitId || 'base'}`;
}

function getCartItemUnitsPerBase(item: CartItem): number {
  return item.unitsPerBase || 1;
}

function getDefaultProductUnitPrice(product: Product, unitId?: string): number | undefined {
  if (!unitId) return product.retailPrice;
  const unit = product.multiUnits?.find((entry) => entry.id === unitId);
  return unit ? unit.price ?? product.retailPrice * unit.unitsPerBase : undefined;
}

function resolveCardDimension(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function refreshCartItemProduct(
  item: CartItem,
  product: Product,
  previousProduct: Product | undefined,
  extraStock: number
): CartItem {
  const previousDefaultPrice = previousProduct
    ? getDefaultProductUnitPrice(previousProduct, item.unitId)
    : undefined;
  const nextDefaultPrice = getDefaultProductUnitPrice(product, item.unitId);
  const useDefaultPrice =
    previousDefaultPrice !== undefined &&
    item.product.retailPrice === previousDefaultPrice &&
    nextDefaultPrice !== undefined;
  const unit = item.unitId
    ? product.multiUnits?.find((entry) => entry.id === item.unitId)
    : undefined;
  const unitName = item.unitId
    ? unit?.name || item.unitName || item.product.unit
    : product.unit;

  return {
    ...item,
    unitName,
    unitsPerBase: item.unitId ? unit?.unitsPerBase || item.unitsPerBase || 1 : 1,
    product: {
      ...product,
      retailPrice: useDefaultPrice ? nextDefaultPrice : item.product.retailPrice,
      stock: product.stock + extraStock,
      unit: unitName,
    },
  };
}

function isInvoiceTab(value: unknown): value is InvoiceTab {
  if (!value || typeof value !== 'object') return false;
  const tab = value as InvoiceTab;
  return (
    typeof tab.id === 'string' &&
    typeof tab.tabNumber === 'number' &&
    typeof tab.label === 'string' &&
    (tab.invoiceNumber === undefined || typeof tab.invoiceNumber === 'string') &&
    Array.isArray(tab.cart) &&
    tab.cart.every(
      (item) =>
        item &&
        typeof item.quantity === 'number' &&
        item.product &&
        typeof item.product.id === 'number'
    ) &&
    typeof tab.customerName === 'string' &&
    (tab.discountType === 'fixed' || tab.discountType === 'percent') &&
    typeof tab.discountValue === 'string' &&
    typeof tab.paymentMethod === 'string' &&
    tab.paymentMethod.trim().length > 0 &&
    typeof tab.cashTendered === 'string' &&
    (tab.cardTendered === undefined || typeof tab.cardTendered === 'string') &&
    typeof tab.isHeld === 'boolean' &&
    typeof tab.createdAt === 'string'
  );
}

function renumberTicketTabs(tabs: InvoiceTab[]): InvoiceTab[] {
  return tabs.map((tab, index) => {
    const tabNumber = index + 1;
    return {
      ...tab,
      tabNumber,
      label: /^Ticket #\d+$/.test(tab.label) ? `Ticket #${tabNumber}` : tab.label,
    };
  });
}

function loadRegisterState(): RegisterState | null {
  try {
    const stored = sessionStorage.getItem(REGISTER_STATE_KEY);
    if (!stored) return null;

    const state: unknown = JSON.parse(stored);
    if (
      !state ||
      typeof state !== 'object' ||
      !('tabs' in state) ||
      !Array.isArray(state.tabs) ||
      !state.tabs.every(isInvoiceTab) ||
      !('activeTabId' in state) ||
      typeof state.activeTabId !== 'string' ||
      !state.tabs.some((tab) => tab.id === state.activeTabId)
    ) {
      return null;
    }

    const tabs = state.tabs.map((tab) => {
      const migratedTab = { ...tab };
      const legacyTab = migratedTab as InvoiceTab & { orderNumber?: string; kotNumber?: string };
      delete legacyTab.orderNumber;
      delete legacyTab.kotNumber;
      if (migratedTab.cart.length === 0 && !migratedTab.editingSaleId) {
        delete migratedTab.invoiceNumber;
      }
      return migratedTab;
    });
    return { tabs, activeTabId: state.activeTabId };
  } catch (error) {
    console.error('Failed to restore POS tickets:', error);
    return null;
  }
}

// Audio synthesizer for scanner beep
function playScannerBeep() {
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1800, ctx.currentTime);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
  } catch {
    // AudioContext not supported or restricted
  }
}

// Audio synthesizer for error buzz
function playErrorBeep() {
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, ctx.currentTime);
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch {
    // AudioContext restricted
  }
}

export const RegisterView: React.FC<RegisterViewProps> = ({
  products,
  customers = [],
  sales = [],
  settings,
  rposTicketWidth,
  onRposTicketWidthChange,
  onSaleCompleted,
  restoredSale,
  onClearRestoredSale,
  receiptModalOpen,
  onOpenSalesHistory,
  onOpenInventory,
  onEditProduct,
  onAddProduct,
  productEditorOpen = false,
  productCreateModalOpen = false,
  onInvoiceTypeChange,
  onRefreshCustomers,
  inventoryOptionsVersion = 0,
  activeTableContext = null,
  onClearTableContext,
  onRunningOrdersChanged,
  onOpenTables,
  currentUserName = '',
}) => {
  const { t, isRtl } = useLanguage();
  const isRpos = settings.posScreenLayout === 'rpos';
  const registeredBusinessName = settings.registeredSystem
    ? settings.registrationDetails?.businessName.trim() || ''
    : '';
  const paymentMethods = getPaymentMethods(settings.paymentMethods);
  const paymentMethodLabel = (method: PaymentMethod) =>
    method === 'Cash'
      ? (isRtl ? 'نقداً' : 'Cash')
      : method === 'Card'
        ? (isRtl ? 'بطاقة' : 'Card')
        : method === 'Split'
          ? (isRtl ? 'مجزأ' : 'Split')
          : method;
  const productCardWidthIn = resolveCardDimension(settings.productCardWidthIn, 2);
  const productCardHeightIn = resolveCardDimension(settings.productCardHeightIn, 3);
  const categoryCardWidthIn = resolveCardDimension(settings.categoryCardWidthIn, 2);
  const categoryCardHeightIn = resolveCardDimension(settings.categoryCardHeightIn, 3);
  const wrapCategoryNavigation = settings.catalogCategoryDisplay === 'wrap';
  const productCardGridStyle: React.CSSProperties = {
    gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${productCardWidthIn}in), 1fr))`,
    justifyItems: 'start',
  };
  const categoryCardGridStyle: React.CSSProperties = {
    gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${categoryCardWidthIn}in), 1fr))`,
    justifyItems: 'start',
  };
  const [mobileTab, setMobileTab] = useState<'table' | 'checkout'>('table');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [posProductSearch, setPosProductSearch] = useState('');
  const [posSearchHighlightIndex, setPosSearchHighlightIndex] = useState(0);
  const posProductSearchInputRef = useRef<HTMLInputElement>(null);
  const posSearchItemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [flavorPickerRequest, setFlavorPickerRequest] = useState<{
    product: Product;
    unitId?: string;
    scannedBarcode?: string;
  } | null>(null);
  const [flavorPickerIndex, setFlavorPickerIndex] = useState(0);
  const flavorButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rposStartWithCategories = settings.rposDefaultCatalogView !== 'items';
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);
  const [isBrowsingCategories, setIsBrowsingCategories] = useState(
    () => settings.posScreenLayout === 'rpos' && settings.rposDefaultCatalogView !== 'items'
  );
  useEffect(() => {
    if (isRpos) {
      setIsBrowsingCategories(rposStartWithCategories);
    }
  }, [isRpos, rposStartWithCategories]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [rposSearchMode, setRposSearchMode] = useState<'barcode' | 'all'>(
    () => settings.rposDefaultSearchField || 'barcode'
  );
  useEffect(() => {
    setRposSearchMode(settings.rposDefaultSearchField || 'barcode');
  }, [settings.rposDefaultSearchField]);
  const [catalogView, setCatalogView] = useState<'grid' | 'list'>('grid');
  const [highlightedCatalogProductId, setHighlightedCatalogProductId] = useState<number | null>(null);
  const [catalogSort, setCatalogSort] = useState<'frequent' | 'featured' | 'name' | 'price-low' | 'price-high'>(
    () => (settings.posScreenLayout === 'rpos' ? 'frequent' : 'featured')
  );
  const [catalogCategory, setCatalogCategory] = useState<string>('All');
  const [rposCategories, setRposCategories] = useState<Array<{ value: string; imageData: string }>>([]);
  const [hiddenCategoryNames, setHiddenCategoryNames] = useState<Set<string>>(() => new Set());
  const [rposCategoriesLoaded, setRposCategoriesLoaded] = useState(false);
  const [rposCategoryError, setRposCategoryError] = useState<string | null>(null);
  const [editingTicketItemId, setEditingTicketItemId] = useState<string | null>(null);
  const [selectedTicketItemId, setSelectedTicketItemId] = useState<string | null>(null);
  const [pendingPriceItem, setPendingPriceItem] = useState<CartItem | null>(null);
  const [zeroPriceDialogItems, setZeroPriceDialogItems] = useState<CartItem[] | null>(null);
  const [selectedZeroPriceItemId, setSelectedZeroPriceItemId] = useState<string | null>(null);
  const [ticketEditPrice, setTicketEditPrice] = useState('');
  const [ticketEditDescription, setTicketEditDescription] = useState('');
  const [ticketEditQuantity, setTicketEditQuantity] = useState('');
  const [ticketEditUnitId, setTicketEditUnitId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [isCustomerPickerOpen, setIsCustomerPickerOpen] = useState(false);

  const flavorModalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!flavorPickerRequest) return;
    setFlavorPickerIndex(0);
    const frame = window.requestAnimationFrame(() => {
      flavorModalRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [flavorPickerRequest]);

  useEffect(() => {
    let active = true;
    const loadCategories = async () => {
      setRposCategoryError(null);
      try {
        const response = await fetch('/api/inventory-options');
        const payload: unknown = await response.json();
        if (!response.ok) {
          const message =
            typeof payload === 'object' && payload !== null && 'error' in payload &&
            typeof payload.error === 'string'
              ? payload.error
              : 'Failed to load RPOS categories.';
          throw new Error(message);
        }
        if (!Array.isArray(payload) || !payload.every(isInventoryOption)) {
          throw new Error('RPOS categories response has an invalid format.');
        }
        const hidden = new Set(
          payload
            .filter((option) => option.type === 'category' && option.hideFromCatalogue === true)
            .map((option) => option.value.trim().toLowerCase())
        );
        const categories = payload
          .filter((option) => option.type === 'category' && !option.hideFromCatalogue)
          .map((option) => ({ value: option.value, imageData: option.imageData || '' }));
        if (active) {
          setHiddenCategoryNames(hidden);
          setRposCategories(categories);
        }
      } catch (error) {
        if (active) setRposCategoryError((error as Error).message);
      } finally {
        if (active) setRposCategoriesLoaded(true);
      }
    };
    void loadCategories();
    return () => {
      active = false;
    };
  }, [inventoryOptionsVersion]);

  // Wrong Barcode Alert Dialog state - when active, scanning next product is locked
  const [wrongBarcodeModal, setWrongBarcodeModal] = useState<{
    isOpen: boolean;
    barcode: string;
  } | null>(null);

  // Multi-tab / Held Invoices State
  const [initialRegisterState] = useState(loadRegisterState);
  const previousProductsRef = useRef(products);
  const wasProductEditorOpenRef = useRef(productEditorOpen);
  const [tabs, setTabs] = useState<InvoiceTab[]>(
    () =>
      initialRegisterState?.tabs
        ? renumberTicketTabs(initialRegisterState.tabs)
        : [
            {
              id: 'tab-1',
              tabNumber: 1,
              label: 'Ticket #1',
              cart: [],
              customerName: settings.defaultCustomer || 'Walk-in Customer / عميل نقدي',
              discountType: 'fixed',
              discountValue: '',
              paymentMethod: 'Cash',
              cashTendered: '',
              isHeld: false,
              createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ]
  );
  const [activeTabId, setActiveTabId] = useState<string>(
    () => initialRegisterState?.activeTabId || 'tab-1'
  );

  useEffect(() => {
    try {
      sessionStorage.setItem(REGISTER_STATE_KEY, JSON.stringify({ tabs, activeTabId }));
    } catch (error) {
      console.error('Failed to save POS tickets:', error);
    }
  }, [tabs, activeTabId]);

  const activeTab = useMemo(
    () =>
      tabs.find((t) => t.id === activeTabId) ||
      tabs[0] || {
        id: 'tab-1',
        tabNumber: 1,
        label: 'Ticket #1',
        cart: [],
        customerName: settings.defaultCustomer || 'Walk-in Customer / عميل نقدي',
        discountType: 'fixed' as const,
        discountValue: '',
        paymentMethod: 'Cash' as const,
        cashTendered: '',
        isHeld: false,
        createdAt: '',
      },
    [tabs, activeTabId, settings.defaultCustomer]
  );

  const cart = activeTab.cart;
  const customerName = activeTab.customerName;
  const matchedCustomer = useMemo(
    () => customers.find((entry) => entry.name.trim() === customerName.trim()),
    [customers, customerName]
  );
  const currentInvoiceType: 'B2B' | 'B2C' =
    matchedCustomer?.vatNumber && /^\d{15}$/.test(matchedCustomer.vatNumber.trim())
      ? 'B2B'
      : 'B2C';
  useEffect(() => {
    onInvoiceTypeChange?.(currentInvoiceType);
  }, [currentInvoiceType, onInvoiceTypeChange]);
  const defaultCustomerName = settings.defaultCustomer || 'Walk-in Customer / عميل نقدي';
  const customerQuery = customerSearch.trim().toLowerCase();
  const matchingCustomers = customers.filter((cust) => {
    const name = cust.name.trim().toLowerCase();
    const isDefaultCustomer =
      name === defaultCustomerName.trim().toLowerCase() ||
      name === 'walk-in customer' ||
      name === 'عميل نقدي';
    const searchableText = [cust.name, cust.nameAr, cust.phone]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return !isDefaultCustomer && (!customerQuery || searchableText.includes(customerQuery));
  });
  const showDefaultCustomerOption =
    !customerQuery ||
    defaultCustomerName.toLowerCase().includes(customerQuery) ||
    'walk-in customer'.includes(customerQuery) ||
    'عميل نقدي'.includes(customerQuery);
  const discountType = activeTab.discountType;
  const discountValue = activeTab.discountValue;
  const paymentMethod = activeTab.paymentMethod;
  const cashTendered = activeTab.cashTendered;
  const cardTendered = activeTab.cardTendered ?? '';

  useEffect(() => {
    const wasOpen = wasProductEditorOpenRef.current;
    wasProductEditorOpenRef.current = productEditorOpen;
    if (
      wasOpen &&
      !productEditorOpen &&
      pendingPriceItem &&
      editingTicketItemId === null
    ) {
      setEditingTicketItemId(getCartItemLineId(pendingPriceItem));
    }
  }, [editingTicketItemId, pendingPriceItem, productEditorOpen]);

  useEffect(() => {
    const previousProducts = previousProductsRef.current;
    if (previousProducts === products) return;

    const previousProductsById = new Map(previousProducts.map((product) => [product.id, product]));
    const productsById = new Map(products.map((product) => [product.id, product]));

    const editedItem =
      activeTab.cart.find((item) => getCartItemLineId(item) === editingTicketItemId) ??
      (pendingPriceItem && getCartItemLineId(pendingPriceItem) === editingTicketItemId
        ? pendingPriceItem
        : undefined);
    if (editedItem) {
      const previousProduct = previousProductsById.get(editedItem.product.id);
      const nextProduct = productsById.get(editedItem.product.id);
      const previousDefaultPrice = previousProduct
        ? getDefaultProductUnitPrice(previousProduct, editedItem.unitId)
        : undefined;
      const nextDefaultPrice = nextProduct
        ? getDefaultProductUnitPrice(nextProduct, editedItem.unitId)
        : undefined;
      if (
        previousDefaultPrice !== undefined &&
        nextDefaultPrice !== undefined &&
        editedItem.product.retailPrice === previousDefaultPrice &&
        Number(ticketEditPrice) === previousDefaultPrice
      ) {
        setTicketEditPrice(String(nextDefaultPrice));
      }
    }

    setTabs((previousTabs) => {
      let changed = false;
      const nextTabs = previousTabs.map((tab) => {
        if (tab.cart.length === 0) return tab;
        const originalUnitsByProduct = new Map<number, number>();
        for (const originalItem of tab.editingOriginalItems || []) {
          originalUnitsByProduct.set(
            originalItem.productId,
            (originalUnitsByProduct.get(originalItem.productId) || 0) +
              originalItem.quantity * (originalItem.unitsPerBase || 1)
          );
        }
        const cart = tab.cart.map((item) => {
          const nextProduct = productsById.get(item.product.id);
          if (!nextProduct) return item;
          changed = true;
          return refreshCartItemProduct(
            item,
            nextProduct,
            previousProductsById.get(item.product.id),
            originalUnitsByProduct.get(item.product.id) || 0
          );
        });
        return { ...tab, cart };
      });
      return changed ? nextTabs : previousTabs;
    });

    setPendingPriceItem((item) => {
      if (!item) return item;
      const nextProduct = productsById.get(item.product.id);
      if (!nextProduct) return item;
      const originalUnits = activeTab.editingOriginalItems
        ?.filter((originalItem) => originalItem.productId === item.product.id)
        .reduce(
          (sum, originalItem) =>
            sum + originalItem.quantity * (originalItem.unitsPerBase || 1),
          0
        ) || 0;
      return refreshCartItemProduct(
        item,
        nextProduct,
        previousProductsById.get(item.product.id),
        originalUnits
      );
    });

    previousProductsRef.current = products;
  }, [
    activeTab,
    editingTicketItemId,
    pendingPriceItem,
    products,
    ticketEditPrice,
  ]);

  const setCart = (action: React.SetStateAction<CartItem[]>) => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTabId) return tab;
        const nextCart = typeof action === 'function' ? action(tab.cart) : action;
        return { ...tab, cart: nextCart, cashTenderedManuallySet: false };
      })
    );
  };

  const setCustomerName = (name: string) => {
    setTabs((prev) =>
      prev.map((tab) => (tab.id === activeTabId ? { ...tab, customerName: name } : tab))
    );
    if (name.trim() && name.trim() !== defaultCustomerName.trim()) {
      postCustomerDisplayMessage({ type: 'ticket-opened' });
    }
  };

  const setDiscountType = (action: React.SetStateAction<'fixed' | 'percent'>) => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTabId) return tab;
        const next = typeof action === 'function' ? action(tab.discountType) : action;
        return { ...tab, discountType: next };
      })
    );
  };

  const setDiscountValue = (val: string) => {
    setTabs((prev) =>
      prev.map((tab) => (tab.id === activeTabId ? { ...tab, discountValue: val } : tab))
    );
  };

  const setPaymentMethod = (method: PaymentMethod) => {
    setTabs((prev) =>
      prev.map((tab) => (tab.id === activeTabId ? { ...tab, paymentMethod: method } : tab))
    );
  };

  const setCashTendered = (tendered: string, manual = false) => {
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTabId
          ? { ...tab, cashTendered: tendered, cashTenderedManuallySet: manual || tab.cashTenderedManuallySet }
          : tab
      )
    );
  };

  const setCardTendered = (tendered: string) => {
    setTabs((prev) =>
      prev.map((tab) => (tab.id === activeTabId ? { ...tab, cardTendered: tendered } : tab))
    );
  };

  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const completeSaleRef = useRef<((confirmed?: boolean) => Promise<void>) | null>(null);
  const openSettlementRef = useRef<(() => void) | null>(null);
  const [isCancelConfirmationOpen, setIsCancelConfirmationOpen] = useState(false);
  const keepTicketButtonRef = useRef<HTMLButtonElement>(null);
  const cancelTicketButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isCancelConfirmationOpen) return;
    const frame = window.requestAnimationFrame(() => {
      cancelTicketButtonRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isCancelConfirmationOpen]);
  const [isTenderModalOpen, setIsTenderModalOpen] = useState(false);
  const [isOrderTypeModalOpen, setIsOrderTypeModalOpen] = useState(false);
  const [selectedOrderType, setSelectedOrderType] = useState<'dine_in' | 'take_away' | 'delivery' | null>(null);
  const [selectedDeliveryPlatformId, setSelectedDeliveryPlatformId] = useState<string | null>(null);
  const [deliveryOrderRef, setDeliveryOrderRef] = useState('');
  const [linkedTable, setLinkedTable] = useState<RestaurantTable | null>(null);
  const [linkedRunningOrder, setLinkedRunningOrder] = useState<RunningOrder | null>(null);
  const [waiterName, setWaiterName] = useState(() => currentUserName || settings.cashierName || '');
  const [isSavingRunningOrder, setIsSavingRunningOrder] = useState(false);
  const handledTableContextRef = useRef<number | null>(null);

  useEffect(() => {
    if (!activeTableContext) return;
    if (handledTableContextRef.current === activeTableContext.requestId) return;
    handledTableContextRef.current = activeTableContext.requestId;

    const { table, order } = activeTableContext;
    setLinkedTable(table);
    setLinkedRunningOrder(order);
    setWaiterName(order?.waiterName || currentUserName || settings.cashierName || '');
    if (order) {
      setSelectedOrderType(order.orderType);
      setCustomerName(order.customerName || settings.defaultCustomer || 'Walk-in Customer / عميل نقدي');
      setSelectedDeliveryPlatformId(order.deliveryPlatformId || null);
      setDeliveryOrderRef(order.deliveryOrderRef || '');
      const restoredItems: CartItem[] = order.items.map((it) => {
        const matchedProd = products.find((p) => p.id === it.productId);
        const prod: Product = matchedProd
          ? { ...matchedProd, retailPrice: it.unitPrice, name: it.name, nameAr: it.nameAr ?? matchedProd.nameAr }
          : {
              id: it.productId,
              sku: it.sku,
              barcode: it.sku,
              name: it.name,
              nameAr: it.nameAr,
              category: '',
              costPrice: 0,
              retailPrice: it.unitPrice,
              stock: 999,
              reorderLevel: 0,
              unit: it.unitName || 'ea',
              updatedAt: order.updatedAt,
            };
        return {
          product: prod,
          quantity: it.quantity,
          unitId: it.unitId,
          unitName: it.unitName,
          unitsPerBase: it.unitsPerBase || 1,
          flavor: it.flavor,
          description: it.description,
          lineId: it.lineId,
        };
      });
      setCart(restoredItems);
    } else if (table) {
      setSelectedOrderType('dine_in');
      setSelectedDeliveryPlatformId(null);
      setDeliveryOrderRef('');
      setCart([]);
    }
  }, [activeTableContext, products, currentUserName, settings.cashierName, settings.defaultCustomer, setCart, setCustomerName]);

  const handleSaveToRunningOrder = async (printDeltaKot: boolean) => {
    if (cart.length === 0 || isSavingRunningOrder) return;
    setIsSavingRunningOrder(true);
    setFeedback(null);
    try {
      const prevSentByKey = new Map<string, number>();
      if (linkedRunningOrder) {
        for (const prevItem of linkedRunningOrder.items) {
          const key = `${prevItem.productId}::${prevItem.unitId || ''}::${prevItem.flavor || ''}`;
          prevSentByKey.set(key, (prevSentByKey.get(key) || 0) + (prevItem.kotSentQuantity || 0));
        }
      }
      const orderItems: RunningOrderItem[] = cart.map((ci) => {
        const key = `${ci.product.id}::${ci.unitId || ''}::${ci.flavor || ''}`;
        return {
          lineId: getCartItemLineId(ci),
          productId: ci.product.id,
          sku: ci.product.sku,
          name: ci.product.name,
          nameAr: ci.product.nameAr,
          quantity: ci.quantity,
          unitPrice: ci.product.retailPrice,
          unitId: ci.unitId,
          unitName: ci.unitName || ci.product.unit,
          unitsPerBase: ci.unitsPerBase || 1,
          flavor: ci.flavor,
          description: ci.description,
          kotSentQuantity: prevSentByKey.get(key) || 0,
        };
      });

      // Print Delta KOT if requested (only newly added items if previous KOT was already sent!)
      if (printDeltaKot && settings.enableKot) {
        const hasPrevSent = Array.from(prevSentByKey.values()).some((qty) => qty > 0);
        const deltaRows = orderItems
          .map((it) => {
            const deltaQty = Number((it.quantity - (it.kotSentQuantity || 0)).toFixed(4));
            return { item: it, deltaQty };
          })
          .filter((entry) => entry.deltaQty > 0);
        const rowsToPrint = hasPrevSent && deltaRows.length > 0
          ? deltaRows.map((entry) => ({
              values: [
                `${isRtl && entry.item.nameAr ? entry.item.nameAr : entry.item.name}${entry.item.description ? `\n${entry.item.description}` : ''}`,
                String(entry.deltaQty),
              ],
            }))
          : orderItems.map((it) => ({
              values: [
                `${isRtl && it.nameAr ? it.nameAr : it.name}${it.description ? `\n${it.description}` : ''}`,
                String(it.quantity),
              ],
            }));

        const kotData: PrintDocumentData = {
          ...getKotPrintData(linkedRunningOrder?.orderNumber || (linkedTable ? linkedTable.code : 'KOT')),
          title:
            hasPrevSent && deltaRows.length > 0
              ? isRtl
                ? 'إضافات للمطبخ (ADD-ON KOT)'
                : 'ADD-ON KOT'
              : isRtl
                ? 'طلب المطبخ'
                : 'Kitchen Order',
          rows: rowsToPrint,
        };
        try {
          const job = await createPrintTemplateJob(
            kotData,
            settings,
            kotFormat,
            settings.printDocumentProfiles?.kot?.[kotFormat]?.templateId
          );
          await printTemplateJob(job);
        } catch (kotErr) {
          console.error('Delta KOT print failed:', kotErr);
        }
      }

      const res = await fetch('/api/restaurant/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: linkedRunningOrder?.id || null,
          tableId: linkedTable?.id || linkedRunningOrder?.tableId || null,
          orderType: selectedDeliveryPlatform
            ? 'delivery'
            : linkedTable
              ? 'dine_in'
              : selectedOrderType || 'take_away',
          deliveryPlatformId: selectedDeliveryPlatform?.id || '',
          deliveryPlatformName: selectedDeliveryPlatform?.name || '',
          deliveryOrderRef: deliveryOrderRef.trim(),
          customerName: customerName.trim() || settings.defaultCustomer || 'Walk-in Customer',
          waiterName: waiterName.trim() || currentUserName || settings.cashierName || '',
          items: orderItems,
          subtotal,
          taxAmount,
          total,
          markKotSent: printDeltaKot,
        }),
      });
      const saved = await res.json().catch(() => null);
      if (!res.ok) throw new Error(saved?.error || 'Failed to save running order.');
      await onRunningOrdersChanged?.();
      clearCart();
      setLinkedTable(null);
      setLinkedRunningOrder(null);
      setSelectedDeliveryPlatformId(null);
      setDeliveryOrderRef('');
      onClearTableContext?.();
      setFeedback({
        type: 'info',
        text: isRtl
          ? `تم حفظ الطلب ${saved.tableCode ? `للطاولة ${saved.tableCode}` : saved.orderNumber} بنجاح.`
          : `Saved order ${saved.tableCode ? `to Table ${saved.tableCode}` : saved.orderNumber}.`,
      });
      if (linkedTable && onOpenTables) {
        onOpenTables();
      }
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    } finally {
      setIsSavingRunningOrder(false);
    }
  };
  const enabledDeliveryPlatforms = useMemo<DeliveryPlatform[]>(
    () =>
      settings.enableDeliveryPlatforms
        ? (settings.deliveryPlatforms || []).filter((p) => p.enabled && p.name.trim())
        : [],
    [settings.enableDeliveryPlatforms, settings.deliveryPlatforms]
  );
  const selectedDeliveryPlatform = useMemo(
    () => enabledDeliveryPlatforms.find((p) => p.id === selectedDeliveryPlatformId) || null,
    [enabledDeliveryPlatforms, selectedDeliveryPlatformId]
  );
  const resolvePlatformUnitPrice = useCallback(
    (product: Product, basePrice: number, platform: DeliveryPlatform | null): number => {
      if (!platform) return basePrice;
      const override = product.platformPrices?.[platform.id];
      if (typeof override === 'number' && Number.isFinite(override) && override >= 0) {
        return Number(override.toFixed(2));
      }
      if (platform.priceMarkupPercent > 0 && basePrice > 0) {
        return Number((basePrice * (1 + platform.priceMarkupPercent / 100)).toFixed(2));
      }
      return basePrice;
    },
    []
  );
  const handleSelectDeliveryPlatform = useCallback(
    (platform: DeliveryPlatform | null) => {
      setSelectedDeliveryPlatformId(platform ? platform.id : null);
      if (platform) {
        setSelectedOrderType('delivery');
        setPaymentMethod(platform.name as PaymentMethod);
      } else {
        setDeliveryOrderRef('');
        setPaymentMethod('Cash');
      }
      setCart((prev) =>
        prev.map((item) => {
          const sourceProduct = products.find((p) => p.id === item.product.id) || item.product;
          const unitBasePrice = item.unitId
            ? (sourceProduct.multiUnits?.find((u) => u.id === item.unitId)?.price ?? sourceProduct.retailPrice)
            : sourceProduct.retailPrice;
          const nextPrice = resolvePlatformUnitPrice(sourceProduct, unitBasePrice, platform);
          return {
            ...item,
            product: {
              ...item.product,
              retailPrice: nextPrice,
            },
          };
        })
      );
    },
    [products, resolvePlatformUnitPrice, setCart, setPaymentMethod]
  );
  const [isCreateCustomerModalOpen, setIsCreateCustomerModalOpen] = useState(false);
  const tenderCompleteButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isTenderModalOpen) return;
    const frame = window.requestAnimationFrame(() => {
      tenderCompleteButtonRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isTenderModalOpen]);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'info'; text: string } | null>(null);
  const [isPrintingKot, setIsPrintingKot] = useState(false);
  const [isPreparingKotPreview, setIsPreparingKotPreview] = useState(false);
  const [isKotPreviewOpen, setIsKotPreviewOpen] = useState(false);

  const issueInvoiceNumber = async (): Promise<string> => {
    const response = await fetch('/api/invoice-numbers', { method: 'POST' });
    const responseText = await response.text();
    let data: { invoiceNumber?: unknown; error?: string };
    try {
      data = JSON.parse(responseText) as typeof data;
    } catch {
      throw new Error('The server returned an invalid response while issuing an invoice number.');
    }
    if (!response.ok) {
      throw new Error(data.error || `Failed to issue an invoice number (HTTP ${response.status}).`);
    }
    if (typeof data.invoiceNumber !== 'string' || !data.invoiceNumber) {
      throw new Error('The server returned an incomplete invoice number.');
    }
    return data.invoiceNumber;
  };

  const ensureActiveInvoiceNumber = async () => {
    if (activeTab.invoiceNumber) return activeTab.invoiceNumber;
    const invoiceNumber = await issueInvoiceNumber();
    setTabs((previous) =>
      previous.map((tab) =>
        tab.id === activeTabId ? { ...tab, invoiceNumber } : tab
      )
    );
    return invoiceNumber;
  };

  const kotFormat: PaperWidth = getPrintDocumentFormat(settings, 'kot', settings.paperWidth || '80mm');
  const kotTemplate = resolvePrintTemplate('kot', kotFormat, settings.printDocumentProfiles?.kot?.[kotFormat]?.templateId);
  const getKotPrintData = (kotNumber: string): PrintDocumentData => ({
    documentType: 'kot',
    title: isRtl ? 'طلب المطبخ' : 'Kitchen Order',
    number: kotNumber,
    date: new Date().toLocaleString(isRtl ? 'ar-SA' : 'en-GB'),
    companyName: '',
    companyLogo: settings.storeLogoDataUrl,
    fields: [
      ...(linkedTable || linkedRunningOrder?.tableCode
        ? [
            {
              label: isRtl ? 'الطاولة' : 'Table',
              value: linkedTable ? linkedTable.code : (linkedRunningOrder?.tableCode || ''),
            },
          ]
        : []),
      ...(waiterName.trim() && (linkedTable || linkedRunningOrder)
        ? [
            {
              label: isRtl ? 'النادل' : 'Waiter',
              value: waiterName.trim(),
            },
          ]
        : []),
      ...(selectedDeliveryPlatform
        ? [
            {
              label: isRtl ? 'منصة التوصيل' : 'Delivery App',
              value:
                isRtl && selectedDeliveryPlatform.nameAr
                  ? `${selectedDeliveryPlatform.name} / ${selectedDeliveryPlatform.nameAr}`
                  : selectedDeliveryPlatform.name,
            },
            ...(deliveryOrderRef.trim()
              ? [
                  {
                    label: isRtl ? 'رقم طلب المنصة' : 'Platform Order #',
                    value: deliveryOrderRef.trim(),
                  },
                ]
              : []),
          ]
        : []),
      ...(!selectedDeliveryPlatform && selectedOrderType
        ? [{
            label: settings.multiLanguageInvoices
              ? 'Order Type / نوع الطلب'
              : isRtl
                ? 'نوع الطلب'
                : 'Order Type',
            value:
              selectedOrderType === 'dine_in'
                ? settings.multiLanguageInvoices
                  ? 'Dine In / محلي'
                  : isRtl
                    ? 'محلي'
                    : 'Dine In'
                : selectedOrderType === 'take_away'
                  ? settings.multiLanguageInvoices
                    ? 'Take Away / سفري'
                    : isRtl
                      ? 'سفري'
                      : 'Take Away'
                  : settings.multiLanguageInvoices
                    ? 'Delivery / توصيل'
                    : isRtl
                      ? 'توصيل'
                      : 'Delivery',
          }]
        : []),
      {
        label: isRtl ? 'العميل' : 'Customer',
        value: customerName || defaultCustomerName,
      },
      {
        label: isRtl ? 'الكاشير' : 'Cashier',
        value: settings.cashierName || 'Cashier',
      },
    ],
    columns: [isRtl ? 'الصنف' : 'Item', isRtl ? 'الكمية' : 'Qty'],
    numericColumns: [1],
    rows: cart.map((item) => {
      const itemName = isRtl && item.product.nameAr ? item.product.nameAr : item.product.name;
      const unit = item.unitId && item.unitName ? ` (${item.unitName})` : '';
      const description = item.description?.trim() ? `\n${item.description.trim()}` : '';
      return { values: [`${itemName}${unit}${description}`, String(item.quantity)] };
    }),
    totals: [],
    direction: isRtl ? 'rtl' : 'ltr',
  });

  const handlePreviewKot = async () => {
    if (
      cart.length === 0 ||
      isPrintingKot ||
      isPreparingKotPreview ||
      settings.enableKot !== true
    ) return;

    setFeedback(null);
    setIsPreparingKotPreview(true);
    try {
      await ensureActiveInvoiceNumber();
      setIsKotPreviewOpen(true);
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'KOT preview could not be opened.',
      });
    } finally {
      setIsPreparingKotPreview(false);
    }
  };

  const handlePrintKot = async () => {
    if (
      cart.length === 0 ||
      isPrintingKot ||
      isPreparingKotPreview ||
      settings.enableKot !== true
    ) return;

    setFeedback(null);
    setIsKotPreviewOpen(false);
    try {
      const invoiceNumber = await ensureActiveInvoiceNumber();
      const kotNumber = getKotNumberFromInvoice(invoiceNumber);
      setIsPrintingKot(true);
      const job = await createPrintTemplateJob(
        getKotPrintData(kotNumber),
        settings,
        kotFormat,
        kotTemplate.id
      );
      await printTemplateJob(job);
      setFeedback({ type: 'info', text: `KOT ${kotNumber} sent.` });
    } catch (error) {
      console.error('Failed to print KOT:', error);
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Kitchen order ticket could not be printed.',
      });
    } finally {
      setIsPrintingKot(false);
    }
  };

  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const rposSearchInputRef = useRef<HTMLInputElement>(null);
  const catalogSearchInputRef = useRef<HTMLInputElement>(null);
  const cashTenderedInputRef = useRef<HTMLInputElement>(null);
  const dismissButtonRef = useRef<HTMLButtonElement>(null);
  const ticketEditPriceInputRef = useRef<HTMLInputElement>(null);
  const c = isRtl ? 'ر.س' : (settings.currencySymbol || 'SAR');

  const isAnyRegisterModalOpen = Boolean(
    wrongBarcodeModal ||
      editingTicketItemId !== null ||
      flavorPickerRequest ||
      isTenderModalOpen ||
      isOrderTypeModalOpen ||
      isCreateCustomerModalOpen ||
      isCancelConfirmationOpen ||
      isKotPreviewOpen ||
      isCatalogOpen ||
      receiptModalOpen ||
      productEditorOpen ||
      productCreateModalOpen
  );
  const isAnyRegisterModalOpenRef = useRef(isAnyRegisterModalOpen);
  isAnyRegisterModalOpenRef.current = isAnyRegisterModalOpen;

  useEffect(() => {
    if (
      !pendingPriceItem ||
      !editingTicketItemId ||
      !shouldAutoFocusForDesktop() ||
      getCartItemLineId(pendingPriceItem) !== editingTicketItemId
    ) {
      return;
    }

    const focusFrame = requestAnimationFrame(() => {
      const input = ticketEditPriceInputRef.current;
      if (!input) return;
      input.focus();
      input.select();
    });
    return () => cancelAnimationFrame(focusFrame);
  }, [editingTicketItemId, pendingPriceItem]);

  // Robust auto-focus barcode / RPOS search input across all render states and device widths
  const focusBarcodeInput = useCallback(() => {
    if (isAnyRegisterModalOpenRef.current) {
      return;
    }
    setMobileTab('table');

    if (isRpos) {
      const focusRposTarget = () => {
        if (
          isAnyRegisterModalOpenRef.current ||
          ticketEditPriceInputRef.current ||
          document.querySelector('[role="dialog"], .app-launcher-backdrop')
        ) {
          return;
        }
        const activeEl = document.activeElement as HTMLElement | null;
        if (
          activeEl &&
          activeEl !== rposSearchInputRef.current &&
          (activeEl.tagName === 'SELECT' ||
            activeEl.tagName === 'TEXTAREA' ||
            (activeEl.tagName === 'INPUT' && activeEl.id !== 'rpos-search-scanner-input'))
        ) {
          return;
        }
        const el =
          rposSearchInputRef.current ||
          (document.getElementById('rpos-search-scanner-input') as HTMLInputElement | null);
        if (el && !el.disabled) {
          if (document.activeElement !== el) {
            el.focus({ preventScroll: true });
          }
          const len = el.value.length;
          try {
            el.setSelectionRange(len, len);
          } catch {
            // Ignore selection range errors
          }
        }
      };

      focusRposTarget();
      requestAnimationFrame(focusRposTarget);
      setTimeout(focusRposTarget, 25);
      setTimeout(focusRposTarget, 90);
      return;
    }

    if (!shouldAutoFocusForDesktop()) return;

    const focusTarget = (initial = false) => {
      if (
        ticketEditPriceInputRef.current ||
        productEditorOpen ||
        productCreateModalOpen ||
        document.querySelector('[aria-labelledby="product-modal-title"]')
      ) {
        return;
      }
      const el =
        barcodeInputRef.current ||
        (document.getElementById('pos-barcode-scanner-input') as HTMLInputElement | null);
      if (el && !el.disabled) {
        if (!initial && document.activeElement !== document.body && document.activeElement !== el) {
          return;
        }
        el.focus();
        el.select();
      }
    };

    focusTarget(true);
    requestAnimationFrame(() => focusTarget());
    setTimeout(() => focusTarget(), 30);
    setTimeout(() => focusTarget(), 100);
    setTimeout(() => focusTarget(), 250);
  }, [isRpos, productCreateModalOpen, productEditorOpen]);

  useEffect(() => {
    if (!isAnyRegisterModalOpen) {
      focusBarcodeInput();
    }
  }, [activeTabId, isAnyRegisterModalOpen, settings.rposDefaultSearchField, focusBarcodeInput]);

  // In RPOS mode, keep cursor focused on the search/barcode input whenever no modal is open
  useEffect(() => {
    if (!isRpos) return;
    const restoreFocusIfIdle = () => {
      if (
        isAnyRegisterModalOpenRef.current ||
        document.querySelector('[role="dialog"], .app-launcher-backdrop')
      ) {
        return;
      }
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        (activeEl === rposSearchInputRef.current ||
          activeEl.tagName === 'SELECT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'INPUT')
      ) {
        return;
      }
      focusBarcodeInput();
    };
    const handlePointerUp = () => {
      requestAnimationFrame(restoreFocusIfIdle);
      setTimeout(restoreFocusIfIdle, 30);
    };
    window.addEventListener('pointerup', handlePointerUp, true);
    return () => window.removeEventListener('pointerup', handlePointerUp, true);
  }, [isRpos, focusBarcodeInput]);

  // Whenever the receipt preview modal closes, automatically re-focus the barcode scanner
  const prevReceiptOpenRef = useRef(receiptModalOpen);
  useEffect(() => {
    if (prevReceiptOpenRef.current && !receiptModalOpen) {
      focusBarcodeInput();
    }
    prevReceiptOpenRef.current = receiptModalOpen;
  }, [receiptModalOpen, focusBarcodeInput]);

  // When window gains focus (e.g. cashier switches back to browser tab or POS window), re-focus barcode
  useEffect(() => {
    const handleWindowFocus = () => {
      if (!wrongBarcodeModal && !isCatalogOpen && !receiptModalOpen) {
        const activeElement = document.activeElement;
        if (
          activeElement instanceof HTMLElement &&
          activeElement !== document.body &&
          activeElement !== document.documentElement &&
          activeElement !== barcodeInputRef.current &&
          activeElement.isConnected &&
          activeElement.getClientRects().length > 0
        ) {
          return;
        }
        focusBarcodeInput();
      }
    };
    window.addEventListener('focus', handleWindowFocus);
    return () => window.removeEventListener('focus', handleWindowFocus);
  }, [wrongBarcodeModal, isCatalogOpen, receiptModalOpen, focusBarcodeInput]);

  // Restore an existing invoice as a register ticket for editing.
  useEffect(() => {
    if (!restoredSale) return;

    const originalQuantities = new Map<number, number>();
    for (const item of restoredSale.items) {
      originalQuantities.set(
        item.productId,
        (originalQuantities.get(item.productId) || 0) +
          item.quantity * (item.unitsPerBase || 1)
      );
    }

    const restoredCart: CartItem[] = restoredSale.items.map((item) => {
      const existingProduct = products.find((p) => p.id === item.productId);
      const product: Product = existingProduct
        ? {
            ...existingProduct,
            retailPrice: item.unitPrice,
            stock: existingProduct.stock + (originalQuantities.get(item.productId) || 0),
            unit: item.unitName || existingProduct.unit,
          }
        : {
            id: item.productId,
            sku: item.sku || `ITEM-${item.productId}`,
            barcode: item.sku || '',
            name: item.productName,
            nameAr: item.nameAr,
            category: 'Bakery & Pantry',
            costPrice: 0,
            retailPrice: item.unitPrice,
            stock: 100,
            reorderLevel: 5,
            unit: 'ea',
            multiUnits: item.unitId
              ? [{
                  id: item.unitId,
                  name: item.unitName || 'Unit',
                  barcode: '',
                  unitsPerBase: item.unitsPerBase || 1,
                  price: item.unitPrice,
                }]
              : [],
            updatedAt: new Date().toISOString(),
          };
      return {
        product,
        description: item.description ?? '',
        quantity: item.quantity,
        unitId: item.unitId,
        unitName: item.unitName || product.unit,
        unitsPerBase: item.unitsPerBase || 1,
        lineId: `${item.productId}:${item.unitId || 'base'}`,
      };
    });

    const newTabId = `tab-edit-${Date.now()}`;
    const nextTabNumber = (tabs.length > 0 ? Math.max(...tabs.map((t) => t.tabNumber)) : 0) + 1;
    const restoredTab: InvoiceTab = {
      id: newTabId,
      tabNumber: nextTabNumber,
      label: `Edit #${restoredSale.receiptNumber}`,
      invoiceNumber: restoredSale.receiptNumber,
      cart: restoredCart,
      customerName: restoredSale.customerName || settings.defaultCustomer || 'Walk-in Customer / عميل نقدي',
      discountType: restoredSale.discountType === 'percent' ? 'percent' : 'fixed',
      discountValue: restoredSale.discountValue ? String(restoredSale.discountValue) : '',
      paymentMethod: restoredSale.paymentMethod || 'Cash',
      cashTendered: restoredSale.paymentMethod === 'Cash' ? restoredSale.total.toFixed(2) : '',
      editingSaleId: restoredSale.id,
      editingOriginalItems: restoredSale.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        unitId: item.unitId,
        unitsPerBase: item.unitsPerBase || 1,
      })),
      isHeld: false,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setTabs((prev) => {
      const current = prev.find((t) => t.id === activeTabId);
      if (current && current.cart.length === 0 && prev.length === 1) {
        return renumberTicketTabs([restoredTab]);
      }
      return renumberTicketTabs([...prev, restoredTab]);
    });

    setActiveTabId(newTabId);
    postCustomerDisplayMessage({ type: 'ticket-opened' });
    setFeedback({
      type: 'info',
      text: `Editing invoice ${restoredSale.receiptNumber}. Save changes to update this invoice.`,
    });

    onClearRestoredSale?.();
    focusBarcodeInput();
    setTimeout(() => {
      focusBarcodeInput();
    }, 50);
    setTimeout(() => {
      focusBarcodeInput();
    }, 200);
  }, [restoredSale, products]);

  const clearCart = useCallback(() => {
    setSelectedTicketItemId(null);
    setEditingTicketItemId(null);
    setPendingPriceItem(null);
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTabId
          ? {
              ...tab,
              cart: [],
              invoiceNumber: undefined,
              customerName: settings.defaultCustomer || 'Walk-in Customer / عميل نقدي',
              discountValue: '',
              paymentMethod: 'Cash',
              cashTendered: '',
              cashTenderedManuallySet: false,
              cardTendered: '',
              editingSaleId: undefined,
              editingOriginalItems: undefined,
              isHeld: false,
            }
          : tab
      )
    );
    setFeedback(null);
    focusBarcodeInput();
  }, [activeTabId, settings.defaultCustomer, focusBarcodeInput]);

  const confirmCancelCart = useCallback(() => {
    setIsCancelConfirmationOpen(true);
  }, []);

  const cancelCurrentTicket = useCallback(() => {
    setIsCancelConfirmationOpen(false);
    if (tabs.length > 1) {
      const remainingTabs = tabs.filter((tab) => tab.id !== activeTabId);
      if (remainingTabs.length > 0) {
        setSelectedTicketItemId(null);
        setEditingTicketItemId(null);
        setPendingPriceItem(null);
        setTabs(renumberTicketTabs(remainingTabs));
        setActiveTabId(remainingTabs[0].id);
        setFeedback(null);
        focusBarcodeInput();
        return;
      }
    }
    clearCart();
  }, [activeTabId, clearCart, focusBarcodeInput, tabs]);

  // Global Keyboard shortcuts & scanning lock trap
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // If Wrong Barcode Dialog is open, INTERCEPT KEYSTROKES to lock scanning, but allow Escape to dismiss!
      if (wrongBarcodeModal) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          dismissWrongBarcode();
          return;
        }
        if ((e.key === '+' || e.code === 'NumpadAdd') && onAddProduct) {
          e.preventDefault();
          e.stopPropagation();
          addProductFromWrongBarcode();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      if (editingTicketItemId !== null && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setEditingTicketItemId(null);
        setPendingPriceItem(null);
        return;
      }

      if (isCancelConfirmationOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setIsCancelConfirmationOpen(false);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (document.activeElement === cancelTicketButtonRef.current) {
            cancelCurrentTicket();
          } else {
            setIsCancelConfirmationOpen(false);
          }
        } else if (
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown'
        ) {
          e.preventDefault();
          const buttons = [keepTicketButtonRef.current, cancelTicketButtonRef.current].filter(
            (button): button is HTMLButtonElement => button !== null
          );
          const currentIndex = buttons.findIndex((button) => button === document.activeElement);
          const moveForward =
            e.key === 'ArrowDown' ||
            (e.key === 'ArrowRight' && !isRtl) ||
            (e.key === 'ArrowLeft' && isRtl);
          const step = moveForward ? 1 : -1;
          const nextIndex =
            currentIndex < 0
              ? (moveForward ? 0 : buttons.length - 1)
              : (currentIndex + step + buttons.length) % buttons.length;
          buttons[nextIndex]?.focus();
        }
        return;
      }

      if (isKotPreviewOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setIsKotPreviewOpen(false);
        }
        return;
      }

      if (receiptModalOpen) return;

      // Catalog open: Escape closes catalog
      if (isCatalogOpen && e.key === 'Escape') {
        e.preventDefault();
        setIsCatalogOpen(false);
        focusBarcodeInput();
        return;
      }

      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === 'F2') {
        e.preventDefault();
        focusBarcodeInput();
      } else if (e.key === 'F4') {
        e.preventDefault();
        setIsCatalogOpen((prev) => !prev);
      } else if (e.key === 'F5') {
        e.preventDefault();
        confirmCancelCart();
      } else if (e.key === 'F6') {
        e.preventDefault();
        handleHoldCurrentTab();
      } else if (
        e.key === 'F9' ||
        e.key === 'F10' ||
        (e.altKey && !e.ctrlKey && !e.metaKey && (e.key.toLowerCase() === 's' || e.code === 'KeyS'))
      ) {
        if (isCreateCustomerModalOpen) return;
        e.preventDefault();
        if (isTenderModalOpen) {
          const completeSale = completeSaleRef.current;
          if (completeSale) void completeSale(true);
        } else {
          openSettlementRef.current?.();
        }
      } else if (e.key === 'Escape' && isOrderTypeModalOpen) {
        e.preventDefault();
        setIsOrderTypeModalOpen(false);
      } else if (e.key === 'Escape' && isTenderModalOpen && !isCreateCustomerModalOpen) {
        e.preventDefault();
        setIsTenderModalOpen(false);
      } else if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        focusBarcodeInput();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [
    wrongBarcodeModal,
    isCatalogOpen,
    isCancelConfirmationOpen,
    isTenderModalOpen,
    isOrderTypeModalOpen,
    isCreateCustomerModalOpen,
    isKotPreviewOpen,
    confirmCancelCart,
    cancelCurrentTicket,
    cart,
    isSubmitting,
    activeTabId,
    settings.defaultCustomer,
    settings.taxType,
    settings.roundTotalToFiveCents,
    isRpos,
    isRtl,
    paymentMethod,
    cashTendered,
    cardTendered,
    discountType,
    discountValue,
    receiptModalOpen,
    editingTicketItemId,
  ]);

  // Dismiss wrong barcode alert and restore scanner readiness
  const dismissWrongBarcode = () => {
    setWrongBarcodeModal(null);
    setBarcodeInput('');
    if (isRpos) setCatalogSearch('');
    setTimeout(() => {
      focusBarcodeInput();
    }, 50);
  };

  const addProductFromWrongBarcode = () => {
    if (!wrongBarcodeModal || !onAddProduct) return;
    const barcode = wrongBarcodeModal.barcode;
    setWrongBarcodeModal(null);
    setBarcodeInput('');
    if (isRpos) setCatalogSearch('');
    onAddProduct(barcode);
  };

  const getOriginalBaseUnits = (productId: number) =>
    (activeTab.editingOriginalItems || [])
      .filter((item) => item.productId === productId)
      .reduce((sum, item) => sum + item.quantity * (item.unitsPerBase || 1), 0);

  const getReservedBaseUnits = (productId: number, exceptLineId?: string) =>
    cart
      .filter((item) => item.product.id === productId && getCartItemLineId(item) !== exceptLineId)
      .reduce((sum, item) => sum + item.quantity * getCartItemUnitsPerBase(item), 0);

  const getAvailableBaseUnits = (productId: number, exceptLineId?: string) => {
    const product = products.find((entry) => entry.id === productId);
    if (!product) {
      const cartProduct = cart.find((item) => item.product.id === productId)?.product;
      return Math.max(0, (cartProduct?.stock || 0) + getOriginalBaseUnits(productId) -
        getReservedBaseUnits(productId, exceptLineId));
    }
    return Math.max(
      0,
      product.stock + getOriginalBaseUnits(productId) -
        getReservedBaseUnits(productId, exceptLineId)
    );
  };

  const getUnitDetails = (product: Product, unitId?: string) => {
    const baseProduct = products.find((entry) => entry.id === product.id) || product;
    const multiUnit = unitId
      ? baseProduct.multiUnits?.find((unit) => unit.id === unitId)
      : undefined;
    return {
      unitId: multiUnit?.id,
      unitName: multiUnit?.name || baseProduct.unit,
      unitsPerBase: multiUnit?.unitsPerBase || 1,
      unitPrice: multiUnit
        ? multiUnit.price ?? baseProduct.retailPrice * multiUnit.unitsPerBase
        : baseProduct.retailPrice,
    };
  };

  const getMaxQuantityForItem = (
    item: CartItem,
    unitsPerBase = getCartItemUnitsPerBase(item)
  ) => {
    if (settings.allowNegativeStock) return 99999;
    return getAvailableBaseUnits(item.product.id, getCartItemLineId(item)) / unitsPerBase;
  };

  // Add a product in its scanned or selected unit while reserving base-unit stock.
  const addToCart = (product: Product, unitId?: string, scannedBarcode?: string, chosenFlavor?: string) => {
    setFeedback(null);
    const isBarcodeScan = Boolean(scannedBarcode);
    const resolvedUnitId =
      unitId === undefined &&
      !scannedBarcode &&
      product.defaultSalesUnitId &&
      product.multiUnits?.some((entry) => entry.id === product.defaultSalesUnitId)
        ? product.defaultSalesUnitId
        : unitId;
    const shouldPromptFlavor =
      !chosenFlavor &&
      product.enableFlavors &&
      product.flavors &&
      product.flavors.length > 0 &&
      (!isBarcodeScan || settings.enableFlavorOnBarcodeScan === true);
    if (shouldPromptFlavor) {
      setFlavorPickerRequest({ product, unitId: resolvedUnitId, scannedBarcode });
      return;
    }
    const unit = getUnitDetails(product, resolvedUnitId);
    if (resolvedUnitId && !unit.unitId) {
      setFeedback({ type: 'error', text: `The selected unit is not available for ${product.name}.` });
      return;
    }
    const matchedFlavor = chosenFlavor
      ? product.flavors?.find((entry) => entry.name === chosenFlavor)
      : undefined;
    const customFlavorPrice =
      matchedFlavor?.price !== null &&
      matchedFlavor?.price !== undefined &&
      Number.isFinite(matchedFlavor.price)
        ? matchedFlavor.price
        : undefined;
    const effectiveUnitPrice =
      customFlavorPrice !== undefined
        ? unit.unitId
          ? Number((customFlavorPrice * unit.unitsPerBase).toFixed(2))
          : customFlavorPrice
        : unit.unitPrice;
    const isZeroPriced = effectiveUnitPrice <= 0;
    const flavorSuffix = chosenFlavor ? `:flavor:${chosenFlavor}` : '';
    const unitLinePrefix = `${product.id}:${unit.unitId || 'base'}${flavorSuffix}`;
    const lineId = isZeroPriced ? `${unitLinePrefix}:${crypto.randomUUID()}` : unitLinePrefix;
    const existing = isZeroPriced
      ? undefined
      : cart.find(
          (item) =>
            item.product.id === product.id &&
            (item.unitId || '') === (unit.unitId || '') &&
            (item.flavor || '') === (chosenFlavor || '')
        );
    const availableBaseUnits = getAvailableBaseUnits(product.id);
    if (!settings.allowNegativeStock && availableBaseUnits < unit.unitsPerBase) {
      setFeedback({
        type: 'error',
        text: `${product.name} does not have enough base units in stock for one ${unit.unitName}.`,
      });
      if (isRpos) focusBarcodeInput();
      return;
    }

    const originalItem = activeTab.editingOriginalItems?.find(
      (item) => item.productId === product.id && (item.unitId || '') === (unit.unitId || '')
    );
    const baseResolvedPrice =
      existing?.product.retailPrice ??
      (isZeroPriced
        ? effectiveUnitPrice
        : customFlavorPrice !== undefined
          ? effectiveUnitPrice
          : originalItem?.unitPrice ?? effectiveUnitPrice);
    const itemUnitPrice = existing
      ? baseResolvedPrice
      : resolvePlatformUnitPrice(product, baseResolvedPrice, selectedDeliveryPlatform);
    const productForCart: Product = {
      ...product,
      name: chosenFlavor ? `${product.name} ${chosenFlavor}` : product.name,
      nameAr: product.nameAr
        ? (chosenFlavor ? `${product.nameAr} ${chosenFlavor}` : product.nameAr)
        : product.nameAr,
      stock: product.stock + getOriginalBaseUnits(product.id),
      unit: unit.unitName,
      retailPrice: itemUnitPrice,
    };
    const nextItem: CartItem = {
      product: productForCart,
      quantity: 1,
      unitId: unit.unitId,
      unitName: unit.unitName,
      unitsPerBase: unit.unitsPerBase,
      lineId,
      scannedBarcode,
      flavor: chosenFlavor,
    };
    if (settings.barcodeScanBeep) playScannerBeep();
    if (isZeroPriced) {
      setPendingPriceItem(nextItem);
      openTicketItemEditor(nextItem);
      return;
    }

    setCart((prev) => {
      const sameUnit = prev.find(
        (item) =>
          item.product.id === product.id &&
          (item.unitId || '') === (unit.unitId || '') &&
          (item.flavor || '') === (chosenFlavor || '')
      );
      if (sameUnit) {
        return [
          {
            ...sameUnit,
            quantity: sameUnit.quantity + 1,
            scannedBarcode: scannedBarcode || sameUnit.scannedBarcode,
          },
          ...prev.filter((item) => getCartItemLineId(item) !== getCartItemLineId(sameUnit)),
        ];
      }
      return [nextItem, ...prev];
    });
    if (isRpos) {
      focusBarcodeInput();
    }
  };

  const openTicketItemEditor = (item: CartItem) => {
    setTicketEditPrice(String(item.product.retailPrice));
    setTicketEditDescription(item.description ?? '');
    setTicketEditQuantity(String(item.quantity));
    setTicketEditUnitId(item.unitId || '');
    setEditingTicketItemId(getCartItemLineId(item));
  };

  const closeTicketItemEditor = () => {
    setEditingTicketItemId(null);
    setPendingPriceItem(null);
  };

  const openProductEditor = (product: Product) => {
    const preservePendingPriceItem =
      pendingPriceItem !== null &&
      getCartItemLineId(pendingPriceItem) === editingTicketItemId;
    setEditingTicketItemId(null);
    if (!preservePendingPriceItem) setPendingPriceItem(null);
    onEditProduct?.(product);
  };

  const saveTicketItemEdits = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const item = cart.find((cartItem) => getCartItemLineId(cartItem) === editingTicketItemId) ??
      (pendingPriceItem && getCartItemLineId(pendingPriceItem) === editingTicketItemId
        ? pendingPriceItem
        : undefined);
    const isPendingPriceItem = Boolean(
      pendingPriceItem && getCartItemLineId(pendingPriceItem) === editingTicketItemId
    );
    const price = Number(ticketEditPrice);
    const quantity = Number(ticketEditQuantity);
    const sourceProduct = item
      ? products.find((entry) => entry.id === item.product.id) || item.product
      : null;
    const unit = sourceProduct ? getUnitDetails(sourceProduct, ticketEditUnitId || undefined) : null;

    if (
      item?.product.retailPrice === 0 &&
      (!/^\d{1,4}(?:\.\d{0,2})?$/.test(ticketEditPrice) || price <= 0 || price > 9999.99)
    ) {
      setFeedback({
        type: 'error',
        text: isRtl
          ? 'يجب أن يكون السعر أكبر من صفر وألا يتجاوز 9999.99.'
          : 'Price must be greater than zero and at most 9,999.99.',
      });
      return;
    }

    if (
      !item ||
      !unit ||
      (ticketEditUnitId && !unit.unitId) ||
      !Number.isFinite(price) ||
      price < 0 ||
      !Number.isFinite(quantity) ||
      quantity < 1 ||
      (unit.unitId !== undefined && !Number.isInteger(quantity))
    ) {
      setFeedback({ type: 'error', text: isRtl ? 'أدخل سعراً وكمية صالحين.' : 'Enter a valid price and quantity.' });
      return;
    }

    const nextLineId = unit.unitPrice <= 0
      ? (item.unitId || '') === (unit.unitId || '')
        ? getCartItemLineId(item)
        : `${item.product.id}:${unit.unitId || 'base'}:${crypto.randomUUID()}`
      : `${item.product.id}:${unit.unitId || 'base'}`;
    if (
      unit.unitPrice > 0 &&
      cart.some(
        (entry) =>
          entry !== item &&
          entry.product.id === item.product.id &&
          (entry.unitId || '') === (unit.unitId || '')
      )
    ) {
      setFeedback({
        type: 'error',
        text: isRtl
          ? 'هذه الوحدة موجودة بالفعل في الفاتورة.'
          : 'This unit already has a line on the ticket.',
      });
      return;
    }

    if (!settings.allowNegativeStock && quantity > getMaxQuantityForItem(item, unit.unitsPerBase)) {
      setFeedback({
        type: 'error',
        text: `Only ${getMaxQuantityForItem(item, unit.unitsPerBase)} ${unit.unitName} available.`,
      });
      return;
    }

    const updatedItem: CartItem = {
      ...item,
      quantity,
      unitId: unit.unitId,
      unitName: unit.unitName,
      unitsPerBase: unit.unitsPerBase,
      lineId: nextLineId,
      description: ticketEditDescription,
      product: { ...item.product, unit: unit.unitName, retailPrice: price },
    };
    setCart((prev) =>
      isPendingPriceItem
        ? [updatedItem, ...prev]
        : prev.map((entry) =>
            getCartItemLineId(entry) === editingTicketItemId ? updatedItem : entry
          )
    );
    setFeedback(null);
    setSelectedTicketItemId(nextLineId);
    setEditingTicketItemId(null);
    setPendingPriceItem(null);
  };

  const adjustTicketEditQuantity = (delta: number) => {
    const item = cart.find((cartItem) => getCartItemLineId(cartItem) === editingTicketItemId) ??
      (pendingPriceItem && getCartItemLineId(pendingPriceItem) === editingTicketItemId
        ? pendingPriceItem
        : undefined);
    const currentQuantity = Number(ticketEditQuantity);
    const current = Number.isFinite(currentQuantity) && currentQuantity >= 1 ? currentQuantity : 1;
    const units = item ? getUnitDetails(item.product, ticketEditUnitId || undefined).unitsPerBase : 1;
    const maximum = item ? getMaxQuantityForItem(item, units) : 99999;
    setTicketEditQuantity(String(Math.max(1, Math.min(maximum, current + delta))));
  };

  const removeFromCart = (lineId: string) => {
    setCart((prev) => prev.filter((item) => getCartItemLineId(item) !== lineId));
    if (editingTicketItemId === lineId) setEditingTicketItemId(null);
    if (selectedTicketItemId === lineId) setSelectedTicketItemId(null);
  };

  const adjustCartItemQuantity = (lineId: string, delta: number) => {
    setCart((prev) =>
      prev.map((item) => {
        if (getCartItemLineId(item) !== lineId) return item;
        const nextQty = item.quantity + delta;
        if (delta < 0) {
          return { ...item, quantity: Math.max(1, nextQty) };
        }
        const units = getUnitDetails(item.product, item.unitId || undefined).unitsPerBase;
        const maximum = Math.floor(getMaxQuantityForItem(item, units));
        const capped = Math.max(item.quantity, Math.min(maximum, nextQty));
        return { ...item, quantity: capped };
      })
    );
    setFeedback(null);
  };

  const selectTicketItem = (lineId: string) => {
    setSelectedTicketItemId(lineId);
    requestAnimationFrame(() => {
      Array.from(document.querySelectorAll<HTMLElement>('[data-ticket-item]'))
        .find((element) => element.dataset.ticketItemId === lineId)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  // Multi-tab Management
  const handleNewTab = () => {
    const nextNum = tabs.length + 1;
    const newTabId = `tab-${Date.now()}`;
    const newTab: InvoiceTab = {
      id: newTabId,
      tabNumber: nextNum,
      label: `Ticket #${nextNum}`,
      cart: [],
      customerName: settings.defaultCustomer || 'Walk-in Customer / عميل نقدي',
      discountType: 'fixed',
      discountValue: '',
      paymentMethod: 'Cash',
      cashTendered: '',
      cardTendered: '',
      isHeld: false,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setTabs((prev) => renumberTicketTabs([...prev, newTab]));
    setActiveTabId(newTabId);
    setFeedback(null);
    postCustomerDisplayMessage({ type: 'ticket-opened' });
    focusBarcodeInput();
  };

  const handleHoldCurrentTab = () => {
    if (activeTab.cart.length === 0) {
      setFeedback({ type: 'info', text: 'Current ticket is empty. Scan items before placing on hold.' });
      return;
    }

    setTabs((prev) =>
      prev.map((tab) => (tab.id === activeTabId ? { ...tab, isHeld: true } : tab))
    );

    const nextNum = tabs.length + 1;
    const newTabId = `tab-${Date.now()}`;
    const newTab: InvoiceTab = {
      id: newTabId,
      tabNumber: nextNum,
      label: `Ticket #${nextNum}`,
      cart: [],
      customerName: settings.defaultCustomer || 'Walk-in Customer / عميل نقدي',
      discountType: 'fixed',
      discountValue: '',
      paymentMethod: 'Cash',
      cashTendered: '',
      cardTendered: '',
      isHeld: false,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setTabs((prev) => renumberTicketTabs([...prev, newTab]));
    setActiveTabId(newTabId);
    postCustomerDisplayMessage({ type: 'ticket-opened' });
    setFeedback({
      type: 'info',
      text: `${activeTab.label} placed ON HOLD. Opened a fresh ticket for next customer.`,
    });
    focusBarcodeInput();
  };

  const handleCloseTab = (tabId: string) => {
    const target = tabs.find((t) => t.id === tabId);
    if (!target) return;
    if (target.cart.length > 0) {
      if (!window.confirm(`Discard ${target.label} with ${target.cart.length} item(s)?`)) {
        return;
      }
    }

    if (tabs.length === 1) {
      setTabs([
        {
          id: `tab-${Date.now()}`,
          tabNumber: 1,
          label: 'Ticket #1',
          cart: [],
          customerName: settings.defaultCustomer || 'Walk-in Customer / عميل نقدي',
          discountType: 'fixed',
          discountValue: '',
          paymentMethod: 'Cash',
          cashTendered: '',
          cardTendered: '',
          isHeld: false,
          createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
      return;
    }

    const remaining = renumberTicketTabs(tabs.filter((t) => t.id !== tabId));
    setTabs(remaining);
    if (activeTabId === tabId) {
      setActiveTabId(remaining[remaining.length - 1].id);
    }
    focusBarcodeInput();
  };

  // Fast indexed lookup for exact barcode scans
  const barcodeMap = useMemo(() => {
    const bMap = new Map<string, { product: Product; unitId?: string }>();
    for (const product of products) {
      if (product.barcode) {
        bMap.set(product.barcode.toLowerCase(), { product });
      }
      for (const unit of product.multiUnits || []) {
        if (unit.barcode) {
          bMap.set(unit.barcode.toLowerCase(), { product, unitId: unit.id });
        }
      }
      for (const alias of product.additionalBarcodes || []) {
        if (alias.barcode) {
          bMap.set(alias.barcode.toLowerCase(), {
            product,
            unitId: alias.unitId || undefined,
          });
        }
      }
    }
    return bMap;
  }, [products]);

  const posSearchMode = settings.posDefaultSearchField || 'barcode';

  const posSearchMatches = useMemo(() => {
    const raw = posProductSearch.trim();
    if (!raw) return [];

    return products
      .filter((product) => {
        const taxRate = product.taxRate ?? settings.taxRate ?? 0;
        return matchesSearchTerms(raw, [
          product.name,
          product.nameAr || '',
          product.sku,
          product.barcode,
          product.category,
          product.brand || '',
          product.unit || '',
          String(product.retailPrice),
          product.retailPrice.toFixed(settings.decimalPoints ?? 2),
          String(product.costPrice),
          String(product.stock),
          String(taxRate),
          `${taxRate}%`,
          ...(product.flavors || []).map((f) => `${f.name} ${f.price ?? ''}`),
          ...(product.multiUnits || []).flatMap((unit) => [
            unit.name,
            unit.barcode,
            String(unit.price ?? ''),
          ]),
          ...(product.additionalBarcodes || []).map((entry) => entry.barcode),
        ]);
      })
      .slice(0, 12);
  }, [posProductSearch, products, settings.decimalPoints, settings.taxRate]);

  useEffect(() => {
    setPosSearchHighlightIndex(0);
  }, [posProductSearch]);

  useEffect(() => {
    if (posSearchMatches.length === 0) return;
    const clamped = Math.min(posSearchHighlightIndex, posSearchMatches.length - 1);
    posSearchItemRefs.current[clamped]?.scrollIntoView({ block: 'nearest' });
  }, [posSearchHighlightIndex, posSearchMatches.length]);

  // BARCODE SCAN HANDLER WITH SCANNER-LOCK ON INVALID BARCODE
  const handleBarcodeSubmit = (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (wrongBarcodeModal) return;

    const raw = barcodeInput.trim();
    if (!raw) {
      focusBarcodeInput();
      return;
    }

    const q = raw.toLowerCase();

    // Exact barcode match always works immediately across all modes.
    const exactMatch = barcodeMap.get(q);

    if (exactMatch) {
      addToCart(exactMatch.product, exactMatch.unitId, raw);
      setBarcodeInput('');
      focusBarcodeInput();
      return;
    }

    if (posSearchMode !== 'barcode') {
      const selected = posSearchMatches[posSearchHighlightIndex] || posSearchMatches[0];
      if (selected) {
        addToCart(selected);
        setBarcodeInput('');
        setPosSearchHighlightIndex(0);
        focusBarcodeInput();
        return;
      }
      setFeedback({
        type: 'error',
        text: isRtl ? `لم يتم العثور على منتج مطابق لـ "${raw}"` : `No matching product found for "${raw}"`,
      });
      focusBarcodeInput();
      return;
    }

    // NO MATCH FOUND -> TRIGGER SCANNER LOCK & MODAL DIALOG
    playErrorBeep();
    setWrongBarcodeModal({
      isOpen: true,
      barcode: raw,
    });
  };

  // Catalog state & pagination
  const [catalogPage, setCatalogPage] = useState(1);
  const CATALOG_PAGE_SIZE = 32;

  useEffect(() => {
    setCatalogPage(1);
  }, [catalogCategory, catalogSearch, catalogSort]);

  const productUsageFrequency = useMemo(() => {
    const counts = new Map<number, number>();
    sales.forEach((sale) => {
      if (sale.status !== 'COMPLETED') return;
      sale.items.forEach((item) => {
        counts.set(item.productId, (counts.get(item.productId) || 0) + Math.max(1, item.quantity || 1));
      });
    });
    return counts;
  }, [sales]);

  // Catalog filtered products
  const catalogFilteredProducts = useMemo(() => {
    const hasSearchTerms = tokenizeSearchTerms(catalogSearch).length > 0;
    const filtered = products.filter((p) => {
      if (
        catalogCategory !== 'All' &&
        p.category !== catalogCategory &&
        !(isRpos && rposSearchMode === 'all' && hasSearchTerms)
      ) {
        return false;
      }
      if (hasSearchTerms) {
        const taxRate = p.taxRate ?? settings.taxRate ?? 0;
        const searchableValues =
          isRpos && rposSearchMode === 'barcode'
            ? [
                p.barcode,
                ...(p.multiUnits || []).map((unit) => unit.barcode),
                ...(p.additionalBarcodes || []).map((entry) => entry.barcode),
              ]
            : [
                p.name,
                p.nameAr || '',
                p.sku,
                p.barcode,
                p.category,
                p.brand || '',
                p.unit || '',
                p.retailPrice,
                p.retailPrice.toFixed(settings.decimalPoints ?? 2),
                p.costPrice,
                p.stock,
                taxRate,
                `${taxRate}%`,
                ...(p.flavors || []).flatMap((f) => [f.name, f.price ?? '']),
                ...(p.multiUnits || []).flatMap((unit) => [
                  unit.name,
                  unit.barcode,
                  unit.price ?? '',
                ]),
                ...(p.additionalBarcodes || []).map((entry) => entry.barcode),
              ];
        return matchesSearchTerms(catalogSearch, searchableValues);
      }
      return true;
    });

    if (catalogSort === 'frequent') {
      return [...filtered].sort((a, b) => {
        const diff = (productUsageFrequency.get(b.id) || 0) - (productUsageFrequency.get(a.id) || 0);
        return diff !== 0 ? diff : a.name.localeCompare(b.name);
      });
    }
    if (catalogSort === 'name') {
      return filtered.sort((a, b) => a.name.localeCompare(b.name));
    }
    if (catalogSort === 'price-low') {
      return filtered.sort((a, b) => a.retailPrice - b.retailPrice || a.name.localeCompare(b.name));
    }
    if (catalogSort === 'price-high') {
      return filtered.sort((a, b) => b.retailPrice - a.retailPrice || a.name.localeCompare(b.name));
    }
    return filtered;
  }, [
    products,
    catalogCategory,
    catalogSearch,
    catalogSort,
    productUsageFrequency,
    isRpos,
    rposSearchMode,
    settings.decimalPoints,
    settings.taxRate,
  ]);

  const totalCatalogPages = Math.max(1, Math.ceil(catalogFilteredProducts.length / CATALOG_PAGE_SIZE));

  const paginatedCatalogProducts = useMemo(() => {
    const start = (catalogPage - 1) * CATALOG_PAGE_SIZE;
    return catalogFilteredProducts.slice(start, start + CATALOG_PAGE_SIZE);
  }, [catalogFilteredProducts, catalogPage]);
  const highlightedCatalogId =
    paginatedCatalogProducts.find((product) => product.id === highlightedCatalogProductId)?.id ??
    paginatedCatalogProducts[0]?.id ??
    null;

  useEffect(() => {
    setHighlightedCatalogProductId(paginatedCatalogProducts[0]?.id ?? null);
  }, [catalogPage, catalogCategory, catalogSearch, catalogSort, paginatedCatalogProducts]);

  // Screen model check: POS (standard retail scanning) vs RPOS (restaurant touch catalogue)
  // Available product groups for restaurant catalogue
  const availableGroups = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category && p.category.trim()) {
        const trimmed = p.category.trim();
        if (!hiddenCategoryNames.has(trimmed.toLowerCase())) {
          set.add(trimmed);
        }
      }
    });
    const orderIndex = new Map<string, number>();
    rposCategories.forEach((cat, idx) => {
      orderIndex.set(cat.value.trim().toLowerCase(), idx);
    });
    return Array.from(set)
      .filter((group) => group !== 'All')
      .sort((a, b) => {
        const idxA = orderIndex.get(a.toLowerCase());
        const idxB = orderIndex.get(b.toLowerCase());
        if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
        if (idxA !== undefined) return -1;
        if (idxB !== undefined) return 1;
        return a.localeCompare(b);
      });
  }, [products, hiddenCategoryNames, rposCategories]);
  const catalogCategoryFilters = useMemo(
    () => ['All', ...availableGroups],
    [availableGroups]
  );

  const categoryImageByName = useMemo(
    () => new Map(rposCategories.map((category) => [category.value, category.imageData])),
    [rposCategories]
  );

  const getGroupDisplayName = useCallback(
    (group: string) => {
      switch (group) {
        case 'All':
          return isRtl ? 'الفئات' : 'Categories';
        case 'Beverages':
          return isRtl ? 'مشروبات' : 'Beverages';
        case 'Bakery & Pantry':
          return isRtl ? 'مخبوزات وتموين' : 'Bakery & Pantry';
        case 'Snacks':
          return isRtl ? 'وجبات خفيفة' : 'Snacks';
        case 'Household':
          return isRtl ? 'منزليات' : 'Household';
        case 'Stationery':
          return isRtl ? 'قرطاسية' : 'Stationery';
        default:
          return group;
      }
    },
    [isRtl]
  );

  const getCategoryCount = useCallback(
    (cat: string) => {
      return products.filter((p) => p.category === cat).length;
    },
    [products]
  );

  // Financial Computations (Subtotal is strictly WITHOUT tax)
  const grossTotal = useMemo(
    () =>
      Number(
        cart
          .reduce((sum, item) => sum + item.product.retailPrice * item.quantity, 0)
          .toFixed(2)
      ),
    [cart]
  );

  const numericDiscount = Math.max(0, Number(discountValue) || 0);
  const discountAmount = useMemo(() => {
    if (numericDiscount <= 0) return 0;
    if (discountType === 'percent') {
      return Number(((grossTotal * Math.min(100, numericDiscount)) / 100).toFixed(2));
    }
    return Number(Math.min(grossTotal, numericDiscount).toFixed(2));
  }, [grossTotal, discountType, numericDiscount]);

  const taxBreakdown = useMemo(
    () => calculateSalesTax(
      cart.map((item) => ({
        amount: item.product.retailPrice * item.quantity,
        taxRate: item.product.taxRate ?? 0,
      })),
      discountAmount,
      settings.taxType
    ),
    [cart, discountAmount, settings.taxType]
  );
  const { taxAmount, subtotal } = taxBreakdown;
  const calculatedTotal = taxBreakdown.total;

  const total = useMemo(() => {
    if (settings.roundTotalToFiveCents) {
      return Number((Math.round(calculatedTotal * 20) / 20).toFixed(2));
    }
    return calculatedTotal;
  }, [calculatedTotal, settings.roundTotalToFiveCents]);

  const cashTenderedNum = Math.max(0, Number(cashTendered) || 0);
  const cardTenderedNum = Math.max(0, Number(cardTendered) || 0);
  const tenderedNum =
    paymentMethod === 'Cash'
      ? cashTendered === ''
        ? total
        : cashTenderedNum
      : paymentMethod === 'Split'
      ? Number((cashTenderedNum + cardTenderedNum).toFixed(2))
      : total;
  const changeDue =
    paymentMethod === 'Cash' ? Number(Math.max(0, tenderedNum - total).toFixed(2)) : 0;
  const splitAmountsMatchTotal = Math.abs(tenderedNum - total) < 0.005;

  const customerDisplayImageCacheRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    let active = true;
    const channel = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
    const isCompleting = isTenderModalOpen;
    const showProductImages = Boolean(isRpos && (settings.customerDisplayShowProductImages ?? true));
    const displayStatus = isSubmitting
      ? ('saving' as const)
      : isCompleting && cart.length > 0
        ? ('completing' as const)
        : cart.length > 0
          ? ('active' as const)
          : ('idle' as const);

    const resolveLineImage = (imageData?: string, imagePath?: string): string | undefined => {
      if (!showProductImages) return undefined;
      if (imageData) return imageData;
      if (!imagePath) return undefined;
      const cached = customerDisplayImageCacheRef.current.get(imagePath);
      if (cached) return cached;
      if (/^(https?:\/\/|\/)/i.test(imagePath)) return imagePath;
      return undefined;
    };

    const buildSnapshot = () => ({
      storeName: settings.storeName,
      storeNameAr: settings.storeNameAr,
      storeLogoDataUrl: settings.storeLogoDataUrl,
      storeAddress: settings.address || settings.city,
      storePhone: settings.phone,
      receiptFooter: settings.receiptFooter,
      receiptFooterAr: settings.receiptFooterAr,
      taxRate: settings.taxRate,
      currencySymbol: settings.currencySymbol || 'SAR',
      customerName: customerName.trim() || undefined,
      showProductImages,
      ticketPreviewEnabled: settings.customerDisplayTicketPreviewEnabled ?? true,
      lines: cart.map((item, index) => ({
        id: item.lineId || `${item.product.id}:${index}`,
        name: item.product.name,
        nameAr: item.product.nameAr,
        category: item.product.category,
        flavor: item.flavor,
        description: item.description,
        imageData: resolveLineImage(item.product.imageData, item.product.imagePath),
        quantity: item.quantity,
        unitName: item.unitName || item.product.unit,
        unitPrice: item.product.retailPrice,
        lineTotal: Number((item.product.retailPrice * item.quantity).toFixed(2)),
        barcode: item.product.barcode || item.product.sku,
      })),
      grossTotal,
      subtotal,
      discountAmount,
      taxAmount,
      total,
      itemCount: cart.length,
      totalUnits: cart.reduce((acc, it) => acc + (it.quantity || 1), 0),
      paymentMethod,
      tenderedAmount: (isCompleting || isSubmitting) && tenderedNum > 0 ? tenderedNum : undefined,
      changeAmount: isCompleting || isSubmitting ? changeDue : undefined,
      status: displayStatus,
      screenSaver: getScreenSaverConfigFromSettings(settings),
    });

    const publishSnapshot = () => {
      if (!active) return;
      channel.postMessage({
        type: 'snapshot',
        snapshot: buildSnapshot(),
      } satisfies CustomerDisplayMessage);
    };
    const handleMessage = (event: MessageEvent<CustomerDisplayMessage>) => {
      if (event.data.type === 'request') publishSnapshot();
    };

    channel.addEventListener('message', handleMessage);
    publishSnapshot();

    // Resolve any local Electron product image paths for RPOS mode
    if (showProductImages && window.electronAPI?.readProductImage) {
      const missingPaths = Array.from(
        new Set(
          cart
            .map((item) => (!item.product.imageData ? item.product.imagePath : undefined))
            .filter(
              (p): p is string =>
                typeof p === 'string' &&
                p.length > 0 &&
                !/^(https?:\/\/|\/)/i.test(p) &&
                !customerDisplayImageCacheRef.current.has(p)
            )
        )
      );
      if (missingPaths.length > 0) {
        void Promise.all(
          missingPaths.map(async (imagePath) => {
            try {
              const dataUrl = await window.electronAPI!.readProductImage(imagePath);
              if (dataUrl) customerDisplayImageCacheRef.current.set(imagePath, dataUrl);
            } catch {
              // ignore unreadable image path
            }
          })
        ).then(() => {
          publishSnapshot();
        });
      }
    }

    return () => {
      active = false;
      channel.removeEventListener('message', handleMessage);
      channel.close();
    };
  }, [
    cart,
    changeDue,
    customerName,
    discountAmount,
    grossTotal,
    isRpos,
    isSubmitting,
    isTenderModalOpen,
    paymentMethod,
    settings.address,
    settings.city,
    settings.currencySymbol,
    settings.customerDisplayTicketPreviewEnabled,
    settings.customerDisplayShowProductImages,
    settings.customerDisplayScreenSaverEnabled,
    settings.customerDisplayScreenSaverTimeoutSec,
    settings.customerDisplayScreenSaverSlideDurationSec,
    settings.customerDisplayScreenSaverImages,
    settings.phone,
    settings.receiptFooter,
    settings.receiptFooterAr,
    settings.storeLogoDataUrl,
    settings.storeName,
    settings.storeNameAr,
    settings.taxRate,
    subtotal,
    taxAmount,
    tenderedNum,
    total,
  ]);
  const canCompleteSale =
    cart.length > 0 &&
    !isSubmitting &&
    (paymentMethod === 'Cash'
      ? cashTendered.trim() !== '' && tenderedNum >= total
      : paymentMethod === 'Split'
      ? cashTendered.trim() !== '' && cardTendered.trim() !== '' && splitAmountsMatchTotal
      : true);

  useEffect(() => {
    if (paymentMethod === 'Cash' && !activeTab.cashTenderedManuallySet) {
      setCashTendered(cart.length > 0 ? total.toFixed(settings.decimalPoints ?? 2) : '');
    }
  }, [cart.length, paymentMethod, total, settings.decimalPoints, activeTab.cashTenderedManuallySet]);

  const handlePaymentMethodSelection = (method: PaymentMethod) => {
    setPaymentMethod(method);
    // Reset manual flag so cash field re-syncs to total for the new method
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTabId ? { ...tab, cashTenderedManuallySet: false } : tab
      )
    );
    if (method === 'Cash' && cashTendered.trim() === '') {
      setCashTendered(total.toFixed(2));
    }
    if (method === 'Split') {
      if (cashTendered.trim() === '') setCashTendered(total.toFixed(2));
      if (cardTendered.trim() === '') setCardTendered('0.00');
    }
  };

  const warnForZeroPriceItems = () => {
    const zeroPriceItems = cart.filter((item) => item.product.retailPrice <= 0);
    if (zeroPriceItems.length === 0) return false;

    setFeedback(null);
    setZeroPriceDialogItems(zeroPriceItems);
    setSelectedZeroPriceItemId(getCartItemLineId(zeroPriceItems[0]));
    return true;
  };

  const returnToZeroPriceItem = () => {
    const lineId = selectedZeroPriceItemId ?? (
      zeroPriceDialogItems?.[0] ? getCartItemLineId(zeroPriceDialogItems[0]) : undefined
    );
    setZeroPriceDialogItems(null);
    if (!lineId) return;

    setSelectedTicketItemId(lineId);
    requestAnimationFrame(() => {
      Array.from(document.querySelectorAll<HTMLElement>('[data-ticket-item]'))
        .find((element) => element.dataset.ticketItemId === lineId)
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleOpenSettlement = () => {
    if (cart.length === 0) {
      setFeedback({ type: 'error', text: isRtl ? 'أضف صنفاً إلى الفاتورة قبل تسوية الدفع.' : 'Add an item to the ticket before settling tender.' });
      return;
    }

    if (warnForZeroPriceItems()) return;

    if (paymentMethod === 'Cash' && cashTendered.trim() === '') {
      setCashTendered(total.toFixed(2));
    }
    if (paymentMethod === 'Split') {
      if (cashTendered.trim() === '') setCashTendered(total.toFixed(2));
      if (cardTendered.trim() === '') setCardTendered('0.00');
    }

    setCustomerSearch('');
    setIsCustomerPickerOpen(false);
    setFeedback(null);
    if (isRpos && settings.enableRposOrderTypePrompt && !selectedDeliveryPlatform) {
      setIsOrderTypeModalOpen(true);
      return;
    }
    setIsTenderModalOpen(true);
  };

  const handleCompleteSale = async (_confirmed = false) => {
    if (isSubmitting || isSubmittingRef.current) return;

    if (cart.length === 0) {
      playErrorBeep();
      setFeedback({
        type: 'error',
        text: isRtl
          ? 'السلة فارغة! يرجى اختيار صنف من الكتالوج أو مسح الباركود أولاً قبل إتمام البيع.'
          : 'Cart is empty! Please select an item from the menu or scan a barcode first before completing the sale.',
      });
      return;
    }

    if (warnForZeroPriceItems()) return;

    if (
      paymentMethod === 'Split' &&
      (cashTendered.trim() === '' || cardTendered.trim() === '' || !splitAmountsMatchTotal)
    ) {
      setMobileTab('checkout');
      setFeedback({
        type: 'error',
        text: isRtl
          ? 'يجب أن يساوي مجموع المبلغين النقدي والبطاقة إجمالي الفاتورة.'
          : 'Cash and card amounts must add up to the invoice total.',
      });
      return;
    }

    if (paymentMethod === 'Cash' && tenderedNum < total) {
      setMobileTab('checkout');
      playErrorBeep();
      setFeedback({
        type: 'error',
        text: isRtl
          ? `المبلغ المستلم غير كافٍ! المبلغ الإجمالي المطلوب: ${c} ${total.toFixed(2)} (المتبقي: ${c} ${(total - tenderedNum).toFixed(2)})`
          : `Insufficient cash tendered! Total due: ${c} ${total.toFixed(2)} (Short by ${c} ${(total - tenderedNum).toFixed(2)})`,
      });
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setFeedback(null);

    try {
      const salesUrl = activeTab.editingSaleId
        ? `/api/sales/${activeTab.editingSaleId}/invoice`
        : '/api/sales';
      const invoiceNumber = await ensureActiveInvoiceNumber();
      const matchedCustomer = customers.find(
        (entry) => entry.name.trim() === customerName.trim()
      );
      const res = await fetch(salesUrl, {
        method: activeTab.editingSaleId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appScreenMode: isRpos ? 'rpos' : 'pos',
          ...(selectedOrderType ? { orderType: selectedOrderType } : {}),
          ...(selectedDeliveryPlatform
            ? {
                deliveryPlatformId: selectedDeliveryPlatform.id,
                deliveryPlatformName: selectedDeliveryPlatform.name,
                deliveryOrderRef: deliveryOrderRef.trim(),
                deliveryCommissionPercent: selectedDeliveryPlatform.commissionPercent,
              }
            : {}),
          ...(linkedTable || linkedRunningOrder?.tableCode
            ? {
                tableName: linkedTable ? linkedTable.code : (linkedRunningOrder?.tableCode || ''),
                waiterName: waiterName.trim() || currentUserName || settings.cashierName || '',
              }
            : {}),
          ...(linkedRunningOrder ? { runningOrderId: linkedRunningOrder.id } : {}),
          customerId: matchedCustomer ? matchedCustomer.id : null,
          customerName: customerName.trim() || settings.defaultCustomer || 'Walk-in Customer / عميل نقدي',
          invoiceNumber,
          discountType,
          discountValue: numericDiscount,
          paymentMethod,
          amountTendered: tenderedNum,
          items: cart.map((item) => ({
            productId: item.product.id,
            quantity: item.quantity,
            unitPrice: item.product.retailPrice,
            unitId: item.unitId || null,
            description: item.description ?? '',
            ...(item.flavor ? { flavor: item.flavor } : {}),
            ...(item.serialNumber?.trim() ? { serialNumber: item.serialNumber.trim() } : {}),
          })),
        }),
      });

      const responseText = await res.text();
      let data: { sale?: Sale; queuedOfflinePrint?: boolean; error?: string } | null = null;
      if (responseText.trim()) {
        try {
          data = JSON.parse(responseText);
        } catch {
          if (res.ok) {
            throw new Error('Server returned an invalid response while saving the sale.');
          }
        }
      }
      if (!res.ok) {
        const errorMessage = data?.error || `Failed to complete sale (HTTP ${res.status}).`;
        if (errorMessage.includes('invoice number has already been used')) {
          const invoiceNumber = await issueInvoiceNumber();
          setTabs((previous) =>
            previous.map((tab) =>
              tab.id === activeTabId
                ? { ...tab, invoiceNumber }
                : tab
            )
          );
          throw new Error('The invoice number was already used. A new number is ready; try again.');
        }
        throw new Error(errorMessage);
      }
      if (!data?.sale) throw new Error('Server returned an empty response while saving the sale.');

      try {
        const completedChannel = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
        completedChannel.postMessage({
          type: 'sale-completed',
          notice: {
            invoiceNumber: data.sale.receiptNumber,
            total: data.sale.total,
            currencySymbol: settings.currencySymbol || 'SAR',
            change: data.sale.changeDue ?? changeDue,
            tendered: data.sale.amountTendered ?? tenderedNum,
            paymentMethod: data.sale.paymentMethod || paymentMethod,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        } satisfies CustomerDisplayMessage);
        completedChannel.close();
      } catch {
        // BroadcastChannel optional failure safety
      }

      if (tabs.length > 1) {
        const remaining = tabs.filter((t) => t.id !== activeTabId);
        const nextNum = remaining.length + 1;
        const newTabId = `tab-${Date.now()}`;
        const newTab: InvoiceTab = {
          id: newTabId,
          tabNumber: nextNum,
          label: `Ticket #${nextNum}`,
          cart: [],
          customerName: settings.defaultCustomer || 'Walk-in Customer / عميل نقدي',
          discountType: 'fixed',
          discountValue: '',
          paymentMethod: 'Cash',
          cashTendered: '',
          cardTendered: '',
          isHeld: false,
          createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };
        setTabs(renumberTicketTabs([...remaining, newTab]));
        setActiveTabId(newTabId);
      } else {
        clearCart();
      }

      setIsTenderModalOpen(false);
      setSelectedOrderType(null);
      setSelectedDeliveryPlatformId(null);
      setDeliveryOrderRef('');
      if (linkedRunningOrder || linkedTable) {
        setLinkedRunningOrder(null);
        setLinkedTable(null);
        onClearTableContext?.();
        void onRunningOrdersChanged?.();
      }
      if (isRpos) setIsBrowsingCategories(rposStartWithCategories);
      onSaleCompleted(data.sale, Boolean(data.queuedOfflinePrint));
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
      focusBarcodeInput();
    }
  };
  completeSaleRef.current = handleCompleteSale;
  openSettlementRef.current = handleOpenSettlement;

  const [activeFastMovingTabIndex, setActiveFastMovingTabIndex] = useState(0);
  const fastMovingTabs = useMemo(
    () => normalizeFastMovingTabs(settings.fastMovingTabs),
    [settings.fastMovingTabs]
  );
  const fastMovingMode = settings.fastMovingMode === 'manual' ? 'manual' : 'frequent';
  const frequentFastMovingProductIds = useMemo<Array<number | null>>(() => {
    const sorted = [...products].sort((a, b) => {
      const diff = (productUsageFrequency.get(b.id) || 0) - (productUsageFrequency.get(a.id) || 0);
      return diff !== 0 ? diff : a.name.localeCompare(b.name);
    });
    return Array.from({ length: 9 }, (_, index) => sorted[index]?.id ?? null);
  }, [products, productUsageFrequency]);
  const displayedFastMovingProductIds =
    fastMovingMode === 'manual'
      ? (fastMovingTabs[activeFastMovingTabIndex] || fastMovingTabs[0]).productIds
      : frequentFastMovingProductIds;
  const productsById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const totalUnitsInCart = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const handleRposSearchSubmit = () => {
    if (wrongBarcodeModal) return;
    const raw = catalogSearch.trim();
    if (!raw) {
      focusBarcodeInput();
      return;
    }

    const exactMatch = barcodeMap.get(raw.toLowerCase());
    if (exactMatch) {
      addToCart(exactMatch.product, exactMatch.unitId, raw);
      setCatalogSearch('');
      focusBarcodeInput();
      return;
    }

    if (rposSearchMode === 'all') {
      const selected = paginatedCatalogProducts[0] || catalogFilteredProducts[0];
      if (selected) {
        addToCart(selected);
        setCatalogSearch('');
        focusBarcodeInput();
        return;
      }
      setFeedback({
        type: 'error',
        text: isRtl
          ? `لم يتم العثور على منتج مطابق لـ "${raw}"`
          : `No matching product found for "${raw}"`,
      });
      focusBarcodeInput();
      return;
    }

    playErrorBeep();
    setCatalogSearch('');
    setWrongBarcodeModal({
      isOpen: true,
      barcode: raw,
    });
  };

  const handleContainerClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (!target.closest('[data-ticket-item]') && !target.closest('[role="dialog"]')) {
      setSelectedTicketItemId(null);
    }
    if (
      (!isRpos && target.closest('button')) ||
      target.closest('input') ||
      target.closest('select') ||
      target.closest('textarea') ||
      target.closest('a') ||
      target.closest('[role="dialog"]') ||
      isAnyRegisterModalOpen
    ) {
      return;
    }
    focusBarcodeInput();
  };

  const resizeRposTicket = (clientX: number) => {
    const viewportWidth = document.documentElement.clientWidth;
    const maxWidth = Math.max(150, Math.min(800, viewportWidth - 120));
    const nextWidth = Math.min(
      maxWidth,
      Math.max(150, viewportWidth - clientX - RPOS_RESIZE_HANDLE_WIDTH / 2)
    );
    onRposTicketWidthChange(nextWidth);
  };

  const handleRposResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRposTicket(e.clientX);
  };

  const handleRposResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    resizeRposTicket(e.clientX);
  };

  const handleRposResizeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const delta = e.key === 'ArrowLeft' ? 16 : -16;
    onRposTicketWidthChange(Math.min(800, Math.max(150, rposTicketWidth + delta)));
  };

  const editingCartItem = cart.find(
    (item) => getCartItemLineId(item) === editingTicketItemId
  ) ?? (
    pendingPriceItem && getCartItemLineId(pendingPriceItem) === editingTicketItemId
      ? pendingPriceItem
      : undefined
  );

  const kotPrintData = getKotPrintData(
    activeTab.invoiceNumber ? getKotNumberFromInvoice(activeTab.invoiceNumber) : ''
  );
  const kotPrintArea = (
    <div id="kot-print-area" className="kot-print-area">
      <DocumentTemplate data={kotPrintData} format={kotFormat} variant={kotTemplate.variant} />
    </div>
  );

  const renderTicketTabs = () => (
    <header
      className={`bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 z-10 ${
        isRpos ? 'px-2 py-1.5' : 'px-3 sm:px-4 py-2'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <div
          role="tablist"
          aria-label={isRtl ? 'فواتير البيع المفتوحة' : 'Open tickets'}
          className="flex w-fit min-w-0 max-w-[calc(100%-2.75rem)] flex-none items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            const itemCount = tab.cart.reduce((s, i) => s + i.quantity, 0);
            const tabTotal = tab.cart.reduce(
              (s, i) => s + i.product.retailPrice * i.quantity,
              0
            );

            return (
              <div
                key={tab.id}
                className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border px-1.5 text-xs font-bold transition-all active:scale-[0.98] ${
                  isActive
                    ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    if (tab.id !== activeTabId) {
                      postCustomerDisplayMessage({ type: 'ticket-opened' });
                    }
                    setActiveTabId(tab.id);
                    focusBarcodeInput();
                  }}
                  className={`flex items-center gap-2 text-left ${isRpos ? 'px-1.5 py-2' : 'px-2.5 py-2'}`}
                >
                  {tab.isHeld && (
                    <span
                      className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"
                      title={isRtl ? 'الفاتورة معلقة' : 'Ticket on Hold'}
                    />
                  )}
                  <span>{tab.label}</span>
                  {itemCount > 0 && (
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                        isActive ? 'bg-slate-700 text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {itemCount} | {c} {tabTotal.toFixed(2)}
                    </span>
                  )}
                </button>

                {tabs.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleCloseTab(tab.id)}
                    className={`me-1 rounded p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                      isActive
                        ? 'text-slate-300 hover:bg-slate-700 hover:text-white'
                        : 'text-slate-400 hover:bg-slate-100 hover:text-red-600'
                    }`}
                    title={isRtl ? 'إغلاق الفاتورة' : 'Close ticket'}
                    aria-label={`${isRtl ? 'إغلاق' : 'Close'} ${tab.label}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <button
          type="button"
          onClick={handleNewTab}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          title={isRtl ? 'فتح فاتورة جديدة' : 'Open new invoice tab'}
          aria-label={isRtl ? 'فتح فاتورة جديدة' : 'New ticket'}
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </header>
  );

  return (
    <div
      onClick={handleContainerClick}
      className="flex-1 flex flex-col min-h-0 bg-slate-100 overflow-hidden relative pb-[0.5cm]"
    >
      {!isRpos && renderTicketTabs()}

      {/* Universal Register Feedback Banner (Always visible in both POS and RPOS) */}
      {feedback && (
        <div
          className={`px-4 py-2.5 border-b text-xs flex items-center justify-between shrink-0 shadow-xs animate-in slide-in-from-top-1 ${
            feedback.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-900 font-semibold'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900 font-semibold'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-bold underline ml-4 hover:opacity-75"
          >
            {isRtl ? 'إغلاق' : 'Dismiss'}
          </button>
        </div>
      )}

      {/* Mobile Switcher (< 900px) */}
      {!isRpos && (
      <div className="min-[900px]:hidden p-2 bg-white border-b border-slate-200 flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
              setMobileTab('table');
              focusBarcodeInput();
          }}
          className={`flex-1 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 ${
            mobileTab === 'table'
              ? 'bg-blue-700 text-white shadow-xs'
              : 'bg-slate-100 text-slate-700'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>
              {isRtl ? `الأصناف (${totalUnitsInCart})` : `Scanned Table (${totalUnitsInCart})`}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('checkout')}
          className={`flex-1 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 ${
              mobileTab === 'checkout'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700'
          }`}
        >
          <ShoppingBag className="w-3.5 h-3.5" />
          <span>{isRtl ? `الدفع · ${c} ${total.toFixed(2)}` : `Pay · ${c} ${total.toFixed(2)}`}</span>
        </button>
      </div>
      )}

      {/* 2. MAIN LAYOUT: SCANNED TABLE (TAKES MOST SPACE) + DOCKED CHECKOUT PANEL */}
      <div className={`flex-1 flex min-h-0 overflow-hidden ${
        isRpos ? (isRtl ? 'flex-row-reverse' : 'flex-row') : 'flex-col min-[900px]:flex-row'
      }`}>
        {/* ======================================================== */}
        {/* LEFT / CENTER: EITHER RPOS (RESTAURANT) OR POS (RETAIL)   */}
        {/* ======================================================== */}
        {isRpos ? (
          <main
            className={`order-1 flex-1 flex flex-col min-h-0 min-w-0 border-r border-slate-200 bg-slate-50 overflow-hidden ${
              mobileTab === 'table' ? 'flex' : 'hidden min-[900px]:flex'
            }`}
          >
            {/* 1. RPOS Search & Toolbar */}
            <div className="shrink-0 border-b border-slate-200 bg-slate-100/80 p-2.5 sm:p-3">
              <div className="flex min-w-0 flex-row items-stretch gap-1.5 min-[900px]:gap-2">
                <div className="flex min-w-0 flex-1 items-stretch gap-1.5 min-[900px]:gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCatalogCategory('All');
                      setCatalogPage(1);
                      setCatalogSearch('');
                      setIsBrowsingCategories(false);
                    }}
                    aria-label={isRtl ? 'كل الفئات' : 'All categories'}
                    aria-pressed={catalogCategory === 'All'}
                    title={isRtl ? 'كل الفئات' : 'All categories'}
                    className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border shadow-xs transition-colors focus:outline-none focus:ring-2 focus:ring-blue-300 ${
                      catalogCategory === 'All'
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:bg-blue-50'
                    }`}
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRposSearchMode((mode) => (mode === 'barcode' ? 'all' : 'barcode'))
                    }
                    aria-label={
                      rposSearchMode === 'barcode'
                        ? (isRtl ? 'التبديل إلى البحث' : 'Switch to search mode')
                        : (isRtl ? 'التبديل إلى مسح الباركود' : 'Switch to barcode scan mode')
                    }
                    aria-pressed={rposSearchMode === 'all'}
                    title={
                      rposSearchMode === 'barcode'
                        ? (isRtl ? 'التبديل إلى البحث' : 'Switch to search mode')
                        : (isRtl ? 'التبديل إلى مسح الباركود' : 'Switch to barcode scan mode')
                    }
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-sky-200 bg-sky-50 text-sky-700 shadow-xs transition-colors hover:bg-sky-100 focus:outline-none focus:ring-2 focus:ring-sky-300"
                  >
                    {rposSearchMode === 'barcode' ? (
                      <Barcode className="h-4 w-4" />
                    ) : (
                      <Search className="h-4 w-4" />
                    )}
                  </button>
                  <div className="relative min-w-0 flex-1">
                    <input
                      ref={rposSearchInputRef}
                      id="rpos-search-scanner-input"
                      type="text"
                      disabled={Boolean(wrongBarcodeModal)}
                      value={catalogSearch}
                      onChange={(event) => {
                        setCatalogSearch(event.target.value);
                        setIsBrowsingCategories(false);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape' && catalogSearch) {
                          event.preventDefault();
                          setCatalogSearch('');
                          focusBarcodeInput();
                          return;
                        }
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          handleRposSearchSubmit();
                        }
                      }}
                      onBlur={() => {
                        requestAnimationFrame(() => {
                          if (
                            isAnyRegisterModalOpenRef.current ||
                            document.querySelector('[role="dialog"], .app-launcher-backdrop')
                          ) {
                            return;
                          }
                          const activeEl = document.activeElement as HTMLElement | null;
                          if (
                            activeEl &&
                            (activeEl.tagName === 'SELECT' ||
                              activeEl.tagName === 'TEXTAREA' ||
                              activeEl.tagName === 'INPUT')
                          ) {
                            return;
                          }
                          focusBarcodeInput();
                        });
                      }}
                      placeholder={
                        rposSearchMode === 'barcode'
                          ? (isRtl ? 'امسح أو أدخل الباركود...' : 'Scan or enter barcode...')
                          : (isRtl
                              ? 'ابحث في جميع المنتجات أو امسح الباركود...'
                              : 'Search all products or scan barcode...')
                      }
                      className={`h-full w-full rounded-[5px] border border-sky-200 bg-sky-50 py-2.5 text-xs font-medium text-slate-900 shadow-xs placeholder:text-sky-700/60 focus:bg-white focus:outline-none ${rposSearchMode === 'barcode' ? 'font-mono' : ''} ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'}`}
                    />
                    {catalogSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setCatalogSearch('');
                          focusBarcodeInput();
                        }}
                        className={`absolute top-1/2 -translate-y-1/2 rounded-lg p-1 text-sky-600 hover:bg-sky-200/70 hover:text-sky-900 ${isRtl ? 'left-2' : 'right-2'}`}
                        aria-label={isRtl ? 'مسح البحث' : 'Clear search'}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  {onOpenSalesHistory && (
                    <button
                      type="button"
                      onClick={onOpenSalesHistory}
                      aria-label={isRtl ? 'سجل المبيعات' : 'Sales history'}
                      title={isRtl ? 'سجل المبيعات' : 'Sales history'}
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-emerald-600 bg-emerald-600 text-white shadow-xs transition-colors hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-300"
                    >
                      <HistoryIcon className="h-4 w-4 text-white" />
                    </button>
                  )}
                  {onOpenInventory && (
                    <button
                      type="button"
                      onClick={onOpenInventory}
                      aria-label={isRtl ? 'المخزون' : 'Inventory'}
                      title={isRtl ? 'المخزون' : 'Inventory'}
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 shadow-xs transition-colors hover:border-blue-300 hover:bg-blue-100 focus:outline-none focus:ring-2 focus:ring-blue-300"
                    >
                      <Package className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div
                  title={isRtl ? 'ترتيب المنتجات' : 'Sort products'}
                  className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-violet-200 bg-violet-50 text-violet-800 shadow-xs transition-colors hover:bg-violet-100 focus-within:border-violet-500 focus-within:ring-2 focus-within:ring-violet-200"
                >
                  <ArrowUpDown className="h-4 w-4" aria-hidden="true" />
                  <select
                    aria-label={isRtl ? 'ترتيب المنتجات' : 'Sort products'}
                    value={catalogSort}
                    onChange={(event) => {
                      setCatalogSort(event.target.value as typeof catalogSort);
                      requestAnimationFrame(() => focusBarcodeInput());
                    }}
                    className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
                  >
                    <option value="frequent">{isRtl ? 'الأكثر استخداماً' : 'Frequently Used'}</option>
                    <option value="featured">{isRtl ? 'الترتيب الافتراضي' : 'Featured'}</option>
                    <option value="name">{isRtl ? 'الاسم: أ إلى ي' : 'Name: A to Z'}</option>
                    <option value="price-low">{isRtl ? 'السعر: الأقل أولاً' : 'Price: Low to high'}</option>
                    <option value="price-high">{isRtl ? 'السعر: الأعلى أولاً' : 'Price: High to low'}</option>
                  </select>
                </div>
              </div>
            </div>

            {/* 3. Product Cards Grid */}
            <div
              className={`min-h-0 flex-1 overflow-y-auto overscroll-contain bg-slate-100/60 ${
                isBrowsingCategories
                  ? 'p-2 pb-24 sm:p-2.5 sm:pb-24 min-[900px]:pb-2.5'
                  : 'px-2 pb-24 pt-0 sm:px-2.5 sm:pb-24 sm:pt-0 min-[900px]:pb-2.5'
              }`}
            >
              {isBrowsingCategories ? (
                <>
                  {rposCategoryError && (
                    <div role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                      {rposCategoryError}
                    </div>
                  )}
                  <div
                    className="grid gap-3"
                    style={categoryCardGridStyle}
                  >
                    {availableGroups.map((group) => {
                      const imageData = categoryImageByName.get(group) || '';
                      const selected = group === catalogCategory;
                      const cartCount = cart.reduce(
                        (sum, ci) =>
                          (ci.product.category || '').trim() === group ? sum + ci.quantity : sum,
                        0
                      );
                      return (
                        <button
                          key={group}
                          type="button"
                          onClick={() => {
                            setCatalogCategory(group);
                            setCatalogPage(1);
                            setCatalogSearch('');
                            setIsBrowsingCategories(false);
                          }}
                          className={`group relative flex w-full select-none flex-col overflow-hidden rounded-2xl border bg-white p-2.5 text-start shadow-sm transition-all active:scale-[0.99] ${
                            selected
                              ? 'border-blue-500 ring-2 ring-blue-500/20 shadow-md'
                              : 'border-slate-200 hover:-translate-y-0.5 hover:border-blue-400 hover:shadow-lg'
                          }`}
                          style={{
                            maxWidth: `${categoryCardWidthIn}in`,
                            height: `${categoryCardHeightIn}in`,
                          }}
                        >
                          {cartCount > 0 && (
                            <span
                              className="absolute end-2 top-2 z-10 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-600 px-1.5 font-mono text-[10px] font-extrabold text-white ring-2 ring-white shadow-xs"
                              aria-label={`${cartCount} ${isRtl ? 'مختار' : 'selected'}`}
                            >
                              {cartCount}
                            </span>
                          )}
                          <div className="product-image-surface relative mb-1.5 flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-white">
                            {imageData ? (
                              <img
                                src={imageData}
                                alt={getGroupDisplayName(group)}
                                className="h-auto w-auto max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-105"
                              />
                            ) : (
                              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300">
                                <LayoutGrid className="h-10 w-10" />
                                <span className="text-[10px] font-medium text-slate-400">
                                  {isRtl ? 'لا توجد صورة' : 'No image'}
                                </span>
                              </div>
                            )}
                          </div>
                          <div className="mt-0.5 flex w-full flex-col gap-1">
                            <span className="truncate whitespace-nowrap text-sm font-medium leading-snug text-slate-900">
                              {getGroupDisplayName(group)}
                            </span>
                            <span className="text-xs font-semibold text-slate-500">
                              {getCategoryCount(group)} {isRtl ? 'منتج' : 'products'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : paginatedCatalogProducts.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-center p-6 bg-white rounded-2xl border border-slate-200 shadow-xs">
                  <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
                    <Search className="w-8 h-8" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-800">
                    {isRtl ? 'لا توجد منتجات في هذه المجموعة' : 'No products found in this group'}
                  </h4>
                  <p className="text-xs text-slate-500 mt-1">
                    {isRtl ? 'حاول اختيار فئة أخرى.' : 'Try selecting another category.'}
                  </p>
                  {catalogCategory !== 'All' && (
                    <button
                      type="button"
                      onClick={() => {
                        setCatalogCategory('All');
                        setCatalogSearch('');
                      }}
                      className="mt-3 px-3 py-1.5 bg-blue-50 text-blue-700 text-xs font-bold rounded-lg border border-blue-200 hover:bg-blue-100"
                    >
                      {isRtl ? 'عرض كل الأصناف' : 'Show All Items'}
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className="sticky top-0 z-30 -mx-2 mb-2 flex min-w-0 items-stretch gap-1.5 bg-slate-100/95 px-2 pb-2 sm:-mx-2.5 sm:px-2.5">
                    <div
                      className={`min-w-0 flex-1 ${
                        wrapCategoryNavigation
                          ? 'grid w-full gap-2'
                          : 'flex items-stretch gap-1.5 flex-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
                      }`}
                      style={wrapCategoryNavigation ? productCardGridStyle : undefined}
                    >
                    {availableGroups.map((group) => {
                      const active = catalogCategory === group;
                      const imageData = categoryImageByName.get(group) || '';
                      const cartCount = cart.reduce(
                        (sum, ci) =>
                          (ci.product.category || '').trim() === group ? sum + ci.quantity : sum,
                        0
                      );
                      return (
                        <button
                          key={group}
                          type="button"
                          onClick={() => {
                            setCatalogCategory(group);
                            setCatalogPage(1);
                            setCatalogSearch('');
                            setIsBrowsingCategories(false);
                          }}
                          className={`group relative flex items-center rounded-xl border bg-white text-start shadow-xs transition-all active:scale-[0.98] ${
                            wrapCategoryNavigation
                              ? 'w-full min-w-0 gap-1.5 px-1.5 py-1'
                              : 'w-36 shrink-0 gap-2 px-2 py-1.5 sm:w-40'
                          } ${
                            active
                              ? 'border-blue-600 bg-blue-50/50 text-blue-800 ring-2 ring-blue-500/20 shadow-sm'
                              : 'border-slate-200 text-slate-700 hover:border-blue-300 hover:shadow-sm'
                          }`}
                          style={
                            wrapCategoryNavigation
                              ? { maxWidth: `${productCardWidthIn}in` }
                              : undefined
                          }
                        >
                          {cartCount > 0 && (
                            <span
                              className="absolute end-1.5 top-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 font-mono text-[10px] font-extrabold text-white ring-2 ring-white shadow-xs"
                              aria-label={`${cartCount} ${isRtl ? 'مختار' : 'selected'}`}
                            >
                              {cartCount}
                            </span>
                          )}
                          <span
                            className={`product-image-surface flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white ${
                              wrapCategoryNavigation ? 'h-7 w-7' : 'h-10 w-10'
                            }`}
                          >
                            {imageData ? (
                              <img
                                src={imageData}
                                alt={getGroupDisplayName(group)}
                                className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-105"
                              />
                            ) : (
                              <LayoutGrid className="h-4 w-4 text-slate-300" />
                            )}
                          </span>
                          <span
                            className={`min-w-0 flex-1 font-bold leading-tight line-clamp-2 break-words ${
                              wrapCategoryNavigation ? 'text-[10px]' : 'text-[11px]'
                            }`}
                            title={getGroupDisplayName(group)}
                          >
                            {getGroupDisplayName(group)}
                          </span>
                        </button>
                      );
                    })}
                    </div>
                  </div>
                  <div
                    className="grid gap-2"
                    style={productCardGridStyle}
                  >
                  {paginatedCatalogProducts.map((prod) => {
                    const isOut = !settings.allowNegativeStock && prod.stock <= 0;
                    const inCartCount = cart.find((ci) => ci.product.id === prod.id)?.quantity || 0;

                    return (
                      <div
                        key={prod.id}
                        className="w-full min-w-0"
                        style={{ maxWidth: `${productCardWidthIn}in` }}
                      >
                        <button
                          type="button"
                          disabled={isOut}
                          onMouseDown={(event) => {
                            if (event.button === 0) event.preventDefault();
                          }}
                          onClick={() => addToCart(prod)}
                          className={`rpos-product-card group relative flex w-full select-none flex-col overflow-hidden rounded-2xl border bg-white text-start shadow-sm transition-all active:scale-[0.99] ${
                            isOut
                              ? 'cursor-not-allowed border-slate-200 opacity-60'
                              : inCartCount > 0
                              ? 'border-blue-500 ring-2 ring-blue-500/20 shadow-md'
                              : 'border-slate-200 hover:-translate-y-0.5 hover:border-blue-400 hover:shadow-lg'
                          }`}
                          style={{ height: `${productCardHeightIn}in` }}
                        >
                          <div className="product-image-surface relative mb-1.5 flex aspect-square w-full flex-none items-center justify-center overflow-hidden rounded-2xl bg-white">
                            {!prod.imagePath && !prod.imageData && (
                              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300">
                                <PackageCheck className="h-10 w-10" />
                                <span className="text-[10px] font-medium text-slate-400">
                                  {isRtl ? 'لا توجد صورة' : 'No image'}
                                </span>
                              </div>
                            )}
                            {(prod.imagePath || prod.imageData) && (
                              <ProductImage
                                imagePath={prod.imagePath}
                                imageData={prod.imageData}
                                alt={prod.name}
                                className="relative z-10 h-auto w-auto max-h-full max-w-full object-contain"
                              />
                            )}
                            {inCartCount > 0 && (
                              <span className={`absolute ${isRtl ? 'left-2' : 'right-2'} top-2 z-20 inline-flex items-center gap-1 rounded-full bg-blue-700 px-2.5 py-1 text-[10px] font-bold text-white shadow-sm`}>
                                <ShoppingBag className="h-3 w-3" />
                                ×{inCartCount}
                              </span>
                            )}
                            {isOut && (
                              <span className={`absolute bottom-2 ${isRtl ? 'right-2' : 'left-2'} z-20 rounded-full bg-slate-900/80 px-2.5 py-1 text-[10px] font-bold text-white`}>
                                {isRtl ? 'نفذ المخزون' : 'Out of stock'}
                              </span>
                            )}
                          </div>

                          <div className="mt-auto flex w-full shrink-0 flex-col gap-0.5 px-1.5 pb-1.5 pt-1">
                            <div className="flex w-full min-w-0 flex-col items-center text-center">
                              <div
                                dir="ltr"
                                title={prod.name}
                                className="w-full truncate whitespace-nowrap text-[11px] font-medium leading-snug text-slate-900"
                              >
                                {prod.name}
                              </div>
                              {prod.nameAr && (
                                <div
                                  dir="rtl"
                                  title={prod.nameAr}
                                  className="w-full truncate whitespace-nowrap text-[10px] font-medium leading-snug text-slate-500"
                                >
                                  {prod.nameAr}
                                </div>
                              )}
                            </div>
                        </div>
                        </button>
                        <div className="mt-1 flex min-h-8 w-full flex-col items-center justify-center gap-0.5 rounded-lg border border-slate-200 bg-white px-1.5 py-1 shadow-xs">
                          <span className="font-mono text-sm font-black tabular-nums text-red-600">
                            {c} {prod.retailPrice.toFixed(2)}
                          </span>
                          {isOut && (
                            <span className="max-w-full truncate rounded-lg bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">
                              {isRtl ? 'نفذ' : 'Unavailable'}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  </div>
                </>
              )}
            </div>

            {/* 4. Pagination / Page Switcher if multiple pages */}
            {totalCatalogPages > 1 && !isBrowsingCategories && (
              <div className="p-3 bg-white border-t border-slate-200 flex items-center justify-between text-xs text-slate-600 shrink-0">
                <span className="font-medium">
                  {isRtl
                    ? `عرض ${Math.min((catalogPage - 1) * CATALOG_PAGE_SIZE + 1, catalogFilteredProducts.length)} - ${Math.min(catalogPage * CATALOG_PAGE_SIZE, catalogFilteredProducts.length)} من ${catalogFilteredProducts.length}`
                    : `Showing ${Math.min((catalogPage - 1) * CATALOG_PAGE_SIZE + 1, catalogFilteredProducts.length)} - ${Math.min(catalogPage * CATALOG_PAGE_SIZE, catalogFilteredProducts.length)} of ${catalogFilteredProducts.length}`}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={catalogPage <= 1}
                    onClick={() => setCatalogPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg font-bold text-xs"
                  >
                    {isRtl ? 'السابق' : 'Prev'}
                  </button>
                  <span className="px-2 font-mono font-bold text-slate-800">
                    {catalogPage} / {totalCatalogPages}
                  </span>
                  <button
                    type="button"
                    disabled={catalogPage >= totalCatalogPages}
                    onClick={() => setCatalogPage((p) => Math.min(totalCatalogPages, p + 1))}
                    className="px-3 py-1 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg font-bold text-xs"
                  >
                    {isRtl ? 'التالي' : 'Next'}
                  </button>
                </div>
              </div>
            )}
          </main>
        ) : (
          <main
            className={`flex-1 flex flex-col min-h-0 min-w-0 bg-white ${
              isRtl ? 'border-l' : 'border-r'
            } border-slate-200 overflow-hidden ${
              mobileTab === 'table' ? 'flex' : 'hidden min-[900px]:flex'
            }`}
          >
          {/* BARCODE SCANNING & QUICK ACTION BAR */}
          <div className="p-2 sm:p-3 bg-slate-50 border-b border-slate-200 space-y-1.5 shrink-0">
            <form onSubmit={handleBarcodeSubmit} className="flex flex-col gap-1.5">
              <div className="flex flex-col gap-1.5 sm:flex-row">
                {/* Column 1: Barcode Scan (Auto-focused) */}
                <div className="relative min-w-0 flex-1 sm:max-w-[260px]">
                  <input
                    ref={barcodeInputRef}
                    id="pos-barcode-scanner-input"
                    disabled={Boolean(wrongBarcodeModal)}
                    type="text"
                    value={barcodeInput}
                    onKeyDown={(e) => {
                      const moveNextKey = isRtl ? 'ArrowLeft' : 'ArrowRight';
                      if (e.key === moveNextKey) {
                        const el = e.currentTarget;
                        const atEnd = el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
                        if (atEnd || el.value.length === 0) {
                          e.preventDefault();
                          posProductSearchInputRef.current?.focus();
                          return;
                        }
                      }
                      if (e.key === 'Escape' && barcodeInput) {
                        e.preventDefault();
                        setBarcodeInput('');
                        return;
                      }
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleBarcodeSubmit(e);
                      }
                    }}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    placeholder={isRtl ? 'امسح الباركود...' : 'Scan barcode...'}
                    className="w-full rounded border border-blue-300 bg-white px-3 py-1.5 font-mono text-xs font-semibold text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 transition-colors focus:outline-none disabled:bg-slate-100 disabled:opacity-50 sm:text-sm"
                  />
                </div>

                {/* Column 2: Search Product (Any part of product & name) */}
                <div className="relative min-w-0 flex-1">
                  <input
                    ref={posProductSearchInputRef}
                    id="pos-product-search-input"
                    disabled={Boolean(wrongBarcodeModal)}
                    type="text"
                    value={posProductSearch}
                    onKeyDown={(e) => {
                      const movePrevKey = isRtl ? 'ArrowRight' : 'ArrowLeft';
                      if (e.key === movePrevKey) {
                        const el = e.currentTarget;
                        const atStart = el.selectionStart === 0 && el.selectionEnd === 0;
                        if (atStart || el.value.length === 0) {
                          e.preventDefault();
                          focusBarcodeInput();
                          return;
                        }
                      }
                      if (posSearchMatches.length > 0) {
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setPosSearchHighlightIndex((prev) => (prev + 1) % posSearchMatches.length);
                          return;
                        }
                        if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setPosSearchHighlightIndex((prev) => (prev - 1 + posSearchMatches.length) % posSearchMatches.length);
                          return;
                        }
                      }
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        setPosProductSearch('');
                        focusBarcodeInput();
                        return;
                      }
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const selected =
                          posSearchMatches[Math.min(posSearchHighlightIndex, Math.max(0, posSearchMatches.length - 1))] ||
                          posSearchMatches[0];
                        if (selected) {
                          addToCart(selected);
                          setPosProductSearch('');
                          setPosSearchHighlightIndex(0);
                          focusBarcodeInput();
                        } else if (posProductSearch.trim()) {
                          setFeedback({
                            type: 'error',
                            text: isRtl
                              ? `لم يتم العثور على منتج مطابق لـ "${posProductSearch.trim()}"`
                              : `No matching product found for "${posProductSearch.trim()}"`,
                          });
                        }
                      }
                    }}
                    onChange={(e) => setPosProductSearch(e.target.value)}
                    placeholder={
                      isRtl
                        ? 'ابحث بأي جزء من اسم المنتج، الرمز، الباركود، الفئة...'
                        : 'Search by product name, SKU, barcode, category...'
                    }
                    className="w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-600 focus:outline-none disabled:bg-slate-100 disabled:opacity-50 sm:text-sm"
                  />
                  {posProductSearch.trim() !== '' && (
                    <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-xl">
                      {posSearchMatches.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-slate-500">
                          {isRtl ? 'لا توجد منتجات مطابقة.' : 'No matching products.'}
                        </div>
                      ) : (
                        posSearchMatches.map((product, idx) => {
                          const highlighted = idx === Math.min(posSearchHighlightIndex, posSearchMatches.length - 1);
                          const prodTax = product.taxRate ?? settings.taxRate ?? 0;
                          return (
                            <button
                              key={product.id}
                              ref={(el) => {
                                posSearchItemRefs.current[idx] = el;
                              }}
                              type="button"
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => {
                                addToCart(product);
                                setPosProductSearch('');
                                setPosSearchHighlightIndex(0);
                                focusBarcodeInput();
                              }}
                              onMouseEnter={() => setPosSearchHighlightIndex(idx)}
                              className={`flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-start text-xs transition-colors ${
                                highlighted ? 'bg-blue-700 text-white' : 'text-slate-800 hover:bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-semibold">
                                  {isRtl && product.nameAr ? product.nameAr : product.name}
                                  {product.nameAr && !isRtl ? ` · ${product.nameAr}` : ''}
                                </div>
                                <div className={`mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] ${highlighted ? 'text-blue-100' : 'text-slate-500'}`}>
                                  {product.sku && <span className="font-mono">SKU: {product.sku}</span>}
                                  {product.barcode && <span className="font-mono">{product.barcode}</span>}
                                  {product.category && <span>{product.category}</span>}
                                  <span className="font-mono">VAT {prodTax}%</span>
                                </div>
                              </div>
                              <div className={`shrink-0 font-mono text-xs font-bold tabular-nums ${highlighted ? 'text-white' : 'text-blue-700'}`}>
                                {c} {product.retailPrice.toFixed(settings.decimalPoints ?? 2)}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
                {onOpenSalesHistory && (
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={onOpenSalesHistory}
                      className="inline-flex min-w-0 flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-500 hover:bg-blue-50 hover:text-blue-700 sm:flex-none"
                    >
                      <HistoryIcon className="h-4 w-4" />
                      {isRtl ? 'سجل المبيعات' : 'Sales History'}
                    </button>
                  </div>
                )}
              </div>

            </form>

          </div>

          {/* THE ENTERPRISE SCANNED PRODUCTS TABLE */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {cart.length === 0 ? (
              <div className="pos-welcome-screen flex h-full min-h-[360px] items-center justify-center p-6 text-center">
                <div>
                  {registeredBusinessName ? (
                    <>
                      <div className="text-sm font-semibold text-slate-600 dark:text-white/75">
                        {isRtl ? 'مرحباً بكم في' : 'Welcome to'}
                      </div>
                      <div dir="auto" className="mt-1 break-words text-xl font-bold text-slate-800 dark:text-white">
                        {registeredBusinessName}
                      </div>
                    </>
                  ) : (
                    <div className="text-xl font-bold text-slate-800 dark:text-white">{settings.storeName}</div>
                  )}
                  {settings.storeNameAr && (
                    <div className="mt-1 font-arabic text-lg font-semibold text-slate-600 dark:text-white/75" dir="rtl">
                      {settings.storeNameAr}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2 bg-white p-3 sm:p-4">
                {cart.map((item) => {
                  const lineSubtotal = item.product.retailPrice * item.quantity;
                  const taxRate = item.product.taxRate ?? 0;
                  const lineTax = calculateSalesTax(
                    [{ amount: lineSubtotal, taxRate }],
                    0,
                    settings.taxType
                  ).lines[0].taxAmount;
                  const lineWithoutTax = settings.taxType === 'inclusive'
                    ? Number((lineSubtotal - lineTax).toFixed(2))
                    : lineSubtotal;
                  const lineTotal =
                    settings.taxType === 'inclusive'
                      ? lineSubtotal
                      : Number((lineSubtotal + lineTax).toFixed(2));
                  const lineId = getCartItemLineId(item);
                  const baseProductUnit =
                    products.find((entry) => entry.id === item.product.id)?.unit || item.product.unit;
                  const unitConversionDetail = formatUnitConversionDetail(
                    item.unitName,
                    item.unitsPerBase,
                    baseProductUnit
                  );
                  const isSelected = selectedTicketItemId === lineId;
                  return (
                    <div
                      key={lineId}
                      className="flex items-stretch overflow-hidden"
                    >
                      <div
                        data-ticket-item
                        data-ticket-item-id={lineId}
                        onClick={() => {
                          if (isSelected) {
                            setSelectedTicketItemId(null);
                          } else {
                            selectTicketItem(lineId);
                          }
                        }}
                        onDoubleClick={() => openTicketItemEditor(item)}
                        title={isRtl ? 'انقر للتحكم بالكمية أو انقر مرتين للتعديل' : 'Click to adjust quantity, double-click to edit'}
                        className={`grid min-w-0 flex-1 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-xl border p-2.5 transition-all duration-200 ease-out ${
                          isSelected
                            ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-200'
                            : 'border-slate-200 bg-white hover:bg-blue-50/40'
                        }`}
                      >
                        <div className="col-span-2 flex min-w-0 items-center gap-2">
                          <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                            <span className="min-w-0 truncate text-left text-xs font-bold text-slate-900">
                              {item.product.name}
                              {unitConversionDetail ? ` ${unitConversionDetail}` : ''}
                            </span>
                            <span dir="rtl" className="min-w-0 truncate text-right text-xs font-bold text-slate-700">
                              {item.product.nameAr || ''}
                            </span>
                          </div>
                        </div>
                        <div className="col-span-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[10px] font-semibold text-slate-600">
                          <span className="whitespace-nowrap font-mono text-xs font-bold text-blue-700">
                            {item.quantity}
                          </span>
                          <span className="whitespace-nowrap text-xs font-semibold text-slate-600">
                            · {item.unitName || item.product.unit || 'ea'} ·
                          </span>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              setSelectedTicketItemId(lineId);
                              openTicketItemEditor(item);
                            }}
                            className="whitespace-nowrap font-mono text-xs font-bold text-blue-700 hover:text-blue-900"
                            title={isRtl ? 'اضغط لتعديل السعر' : 'Click to edit price'}
                          >
                            {item.product.retailPrice.toFixed(2)}
                          </button>
                          <span className="whitespace-nowrap">
                            {isRtl ? 'قبل الضريبة' : 'Excl. Tax'}{' '}
                            <span className="font-mono text-xs font-semibold text-blue-700">
                              {lineWithoutTax.toFixed(2)}
                            </span>
                          </span>
                          <span className="whitespace-nowrap">
                            VAT <span className="font-mono text-xs font-semibold text-blue-700">{taxRate}%</span>
                          </span>
                          <span className="whitespace-nowrap">
                            {isRtl ? 'الضريبة' : 'Tax'}{' '}
                            <span className="font-mono text-xs font-semibold text-blue-700">
                              {lineTax.toFixed(2)}
                            </span>
                          </span>
                          {(item.scannedBarcode || item.product.barcode) && (
                            <span className="whitespace-nowrap font-mono text-[10px] text-slate-400/70">
                              ({item.scannedBarcode || item.product.barcode})
                            </span>
                          )}
                          <span className="ml-auto whitespace-nowrap text-right">
                            {isRtl ? 'الإجمالي' : 'Total'}{' '}
                            <strong className="font-mono text-xs font-black text-slate-900">
                              {lineTotal.toFixed(2)}
                            </strong>
                          </span>
                        </div>
                        {item.description && (
                          <p className="col-span-2 whitespace-pre-wrap break-words text-[11px] font-normal text-slate-500">
                            {item.description}
                          </p>
                        )}
                      </div>

                      {/* Slide-in Quantity (+/-) & Separate Delete Controls */}
                      <div
                        aria-hidden={!isSelected}
                        className={`flex shrink-0 items-stretch gap-1.5 overflow-hidden transition-all duration-200 ease-out ${
                          isSelected
                            ? `${isRtl ? 'mr-2' : 'ml-2'} w-[164px] translate-x-0 opacity-100 pointer-events-auto`
                            : 'w-0 translate-x-2 opacity-0 pointer-events-none'
                        }`}
                      >
                        <button
                          type="button"
                          tabIndex={isSelected ? 0 : -1}
                          onClick={(event) => {
                            event.stopPropagation();
                            removeFromCart(lineId);
                          }}
                          aria-label={isRtl ? 'حذف الصنف' : 'Delete item'}
                          title={isRtl ? 'حذف الصنف' : 'Delete item'}
                          className="flex w-10 shrink-0 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-600 shadow-xs transition-colors hover:border-red-300 hover:bg-red-600 hover:text-white active:scale-95"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                        <div className="flex h-full flex-1 items-center justify-between gap-1 rounded-xl border border-blue-200 bg-blue-50/90 px-1.5 py-1.5 shadow-xs">
                          <button
                            type="button"
                            tabIndex={isSelected && item.quantity > 1 ? 0 : -1}
                            aria-hidden={item.quantity <= 1}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={(event) => {
                              event.stopPropagation();
                              if (item.quantity > 1) adjustCartItemQuantity(lineId, -1);
                            }}
                            aria-label={isRtl ? 'إنقاص الكمية' : 'Decrease quantity'}
                            title={isRtl ? 'إنقاص الكمية' : 'Decrease quantity'}
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-xs transition-colors hover:border-blue-400 hover:bg-blue-100 hover:text-blue-800 active:scale-95 ${
                              item.quantity <= 1 ? 'invisible pointer-events-none' : ''
                            }`}
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="min-w-[24px] text-center font-mono text-xs font-bold tabular-nums text-blue-900">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            tabIndex={isSelected ? 0 : -1}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={(event) => {
                              event.stopPropagation();
                              adjustCartItemQuantity(lineId, 1);
                            }}
                            aria-label={isRtl ? 'زيادة الكمية' : 'Increase quantity'}
                            title={isRtl ? 'زيادة الكمية' : 'Increase quantity'}
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-blue-600 bg-blue-700 text-white shadow-xs transition-colors hover:bg-blue-800 active:scale-95"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </main>
        )}

        {/* ======================================================== */}
        {/* RIGHT SIDE: DOCKED TOTALS & CHECKOUT / PAYMENT PANEL     */}
        {/* ======================================================== */}
        {isRpos && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={isRtl ? 'تغيير عرض لوحة التذكرة' : 'Resize ticket panel'}
            aria-valuemin={150}
            aria-valuemax={800}
            aria-valuenow={Math.round(rposTicketWidth)}
            tabIndex={0}
            onPointerDown={handleRposResizePointerDown}
            onPointerMove={handleRposResizePointerMove}
            onKeyDown={handleRposResizeKeyDown}
            className="order-2 z-10 flex w-2 shrink-0 cursor-col-resize touch-none items-center justify-center bg-slate-200 transition-colors hover:bg-blue-400 focus-visible:bg-blue-500 focus-visible:outline-none"
            title={isRtl ? 'اسحب لتغيير عرض التذكرة' : 'Drag to resize the ticket panel'}
          >
            <span className="h-10 w-1 rounded-full bg-slate-400" />
          </div>
        )}
        <aside
          data-pos-checkout-panel
          style={isRpos
            ? { '--rpos-ticket-width': `${rposTicketWidth}px` } as React.CSSProperties
            : undefined}
          className={`${isRpos ? 'rpos-checkout-panel order-2 z-0 h-full' : 'order-2 z-0 h-full'} shrink-0 ${
            isRpos
              ? 'min-w-[150px] max-w-[800px]'
              : `w-full min-[900px]:fixed min-[900px]:inset-y-0 ${
                  isRtl
                    ? 'min-[900px]:left-0 min-[900px]:right-auto'
                    : 'min-[900px]:right-0 min-[900px]:left-auto'
                } min-[900px]:z-30 min-[900px]:w-1/3 min-[900px]:h-[100dvh]`
          } bg-white flex flex-col min-h-0 ${
            isRpos || !isRtl ? 'border-l border-r-0' : 'border-r border-l-0'
          } border-slate-200 ${
            isRpos ? 'xl:flex-none' : 'lg:flex-none'
          } ${
            isRpos
              ? mobileTab === 'checkout' ? 'flex flex-1 min-[900px]:flex-none' : 'hidden min-[900px]:flex'
              : mobileTab === 'checkout' ? 'flex flex-1 min-[900px]:flex-none' : 'hidden min-[900px]:flex'
          }`}
        >
          {isRpos && renderTicketTabs()}
          {/* Fast-moving product header */}
          {!isRpos && (
            <div className="px-3 py-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0 gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Zap className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>{isRtl ? 'المنتجات سريعة الحركة' : 'Fast Moving Items'}</span>
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {fastMovingMode === 'frequent'
                    ? (isRtl ? 'المنتجات الأكثر مبيعاً' : 'Frequent Products')
                    : activeTab.label}{' '}
                  · {cart.length} {isRtl ? 'بنود' : 'lines'} ({totalUnitsInCart} {isRtl ? 'قطع' : 'items'})
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                {displayedFastMovingProductIds.filter((id) => id !== null && productsById.has(id)).length}/9
              </span>
            </div>
          )}

          {(linkedTable || linkedRunningOrder || (settings.enableOrderManagement && cart.length > 0)) && (
            <div className="border-b border-blue-200 bg-blue-50/80 px-2.5 py-1.5 shrink-0 flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                {(linkedTable || linkedRunningOrder?.tableCode) && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2 py-0.5 text-[11px] font-extrabold text-white">
                    <UtensilsCrossed className="h-3 w-3" />
                    {linkedTable ? linkedTable.code : linkedRunningOrder?.tableCode}
                  </span>
                )}
                {linkedRunningOrder && (
                  <span className="font-mono text-[11px] font-bold text-blue-900">
                    {linkedRunningOrder.orderNumber}
                  </span>
                )}
                {(linkedTable || linkedRunningOrder) && (
                  <input
                    type="text"
                    value={waiterName}
                    onChange={(e) => setWaiterName(e.target.value)}
                    placeholder={isRtl ? 'النادل' : 'Waiter'}
                    className="h-6 w-24 rounded-md border border-blue-200 bg-white px-1.5 text-[11px] font-semibold text-slate-800 focus:border-blue-600 focus:outline-none"
                  />
                )}
              </div>
              <div className="flex items-center gap-1">
                {cart.length > 0 && (
                  <button
                    type="button"
                    disabled={isSavingRunningOrder}
                    onClick={() => void handleSaveToRunningOrder(Boolean(settings.enableKot))}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Printer className="h-3 w-3" />
                    <span>
                      {linkedTable || linkedRunningOrder?.tableCode
                        ? isRtl
                          ? 'حفظ للطاولة + KOT'
                          : 'Save Table + KOT'
                        : isRtl
                          ? 'إرسال للمطبخ'
                          : 'Send to Kitchen'}
                    </span>
                  </button>
                )}
                {(linkedTable || linkedRunningOrder) && (
                  <button
                    type="button"
                    onClick={() => {
                      setLinkedTable(null);
                      setLinkedRunningOrder(null);
                      onClearTableContext?.();
                    }}
                    className="rounded-lg p-1 text-blue-700 hover:bg-blue-100"
                    title={isRtl ? 'إلغاء ربط الطاولة' : 'Unlink table'}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {enabledDeliveryPlatforms.length > 0 && (
            <div className="border-b border-slate-200 bg-white px-2.5 py-2 shrink-0 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelectDeliveryPlatform(null)}
                  className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-all active:scale-[0.98] ${
                    !selectedDeliveryPlatform
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span>{isRtl ? 'عادي' : 'Standard'}</span>
                </button>
                {enabledDeliveryPlatforms.map((platform) => {
                  const isActive = selectedDeliveryPlatform?.id === platform.id;
                  return (
                    <button
                      key={platform.id}
                      type="button"
                      onClick={() => handleSelectDeliveryPlatform(platform)}
                      style={
                        isActive
                          ? { backgroundColor: platform.color, borderColor: platform.color }
                          : undefined
                      }
                      className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-all active:scale-[0.98] ${
                        isActive
                          ? 'text-white shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: isActive ? '#ffffff' : platform.color }}
                      />
                      <span>{isRtl && platform.nameAr ? platform.nameAr : platform.name}</span>
                    </button>
                  );
                })}
              </div>
              {selectedDeliveryPlatform && (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={deliveryOrderRef}
                    onChange={(e) => setDeliveryOrderRef(e.target.value)}
                    placeholder={
                      isRtl
                        ? `رقم طلب ${selectedDeliveryPlatform.nameAr || selectedDeliveryPlatform.name} (مثال: #4821)`
                        : `${selectedDeliveryPlatform.name} Order # (e.g. #4821)`
                    }
                    className="h-7 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-mono font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                  {selectedDeliveryPlatform.priceMarkupPercent > 0 && (
                    <span className="shrink-0 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">
                      +{selectedDeliveryPlatform.priceMarkupPercent}%
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {!isRpos && fastMovingMode === 'manual' && (
            <div className="grid grid-cols-5 gap-1 border-b border-slate-200 bg-slate-100/80 p-1.5 shrink-0">
              {fastMovingTabs.map((tab, idx) => {
                const active = idx === activeFastMovingTabIndex;
                return (
                  <button
                    key={idx}
                    type="button"
                    onMouseDown={(event) => {
                      if (event.button === 0) event.preventDefault();
                    }}
                    onClick={() => setActiveFastMovingTabIndex(idx)}
                    title={tab.name}
                    className={`truncate rounded-md px-1.5 py-1.5 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-white text-blue-800 shadow-xs ring-1 ring-slate-200'
                        : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                    }`}
                  >
                    {tab.name}
                  </button>
                );
              })}
            </div>
          )}

          <div className={`flex-1 min-h-0 flex flex-col ${
            isRpos
              ? 'overflow-y-auto px-3 pt-3 pb-3 space-y-3'
              : 'overflow-y-auto min-[900px]:overflow-hidden p-2'
          }`}>
            {/* IN RPOS MODE: TICKET ITEMS LIST WITH TOUCH CONTROLS */}
            {isRpos ? (
              <div className="flex min-h-0 flex-1 flex-col space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                  <span>{isRtl ? 'الأصناف في الطلب' : 'Order Items'}</span>
                  <span className="text-[11px] text-slate-400 font-normal">
                    {cart.length} {isRtl ? 'بنود' : 'lines'} · {totalUnitsInCart} {isRtl ? 'قطع' : 'units'}
                  </span>
                </div>

                {cart.length === 0 ? (
                  <div className="p-5 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-slate-400 text-xs">
                    <ShoppingBag className="w-7 h-7 mx-auto mb-2 text-slate-300" />
                    <p className="font-semibold text-slate-600">
                      {isRtl ? 'الطلب فارغ حالياً' : 'Order Ticket is Empty'}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {isRtl ? 'اضغط على أي صنف من الكتالوج لإضافته للطلب' : 'Click any dish or beverage from the menu to add'}
                    </p>
                  </div>
                ) : (
                  <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                    {cart.map((item) => {
                      const lineSubtotal = item.product.retailPrice * item.quantity;
                      const taxRate = item.product.taxRate ?? 0;
                      const lineTax = calculateSalesTax(
                        [{ amount: lineSubtotal, taxRate }],
                        0,
                        settings.taxType
                      ).lines[0].taxAmount;
                      const lineWithoutTax =
                        settings.taxType === 'inclusive'
                          ? Number((lineSubtotal - lineTax).toFixed(2))
                          : lineSubtotal;
                      const lineTotal =
                        settings.taxType === 'inclusive'
                          ? lineSubtotal
                          : Number((lineSubtotal + lineTax).toFixed(2));
                      const lineId = getCartItemLineId(item);
                      const baseProductUnit =
                        products.find((entry) => entry.id === item.product.id)?.unit || item.product.unit;
                      const unitConversionDetail = formatUnitConversionDetail(
                        item.unitName,
                        item.unitsPerBase,
                        baseProductUnit
                      );
                      return (
                        <div
                            key={lineId}
                          data-ticket-item
                            data-ticket-item-id={lineId}
                            onClick={() => selectTicketItem(lineId)}
                          onDoubleClick={() => openTicketItemEditor(item)}
                          title={isRtl ? 'انقر مرتين لتعديل الصنف' : 'Double-click to edit item'}
                          className={`grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-xl border p-2.5 transition-colors ${
                            selectedTicketItemId === lineId
                              ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-200'
                              : 'border-slate-200 bg-white hover:bg-blue-50/40'
                          }`}
                        >
                          <div className="col-span-2 flex min-w-0 items-center gap-2">
                            <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                              <span className="min-w-0 truncate text-left text-xs font-bold text-slate-900">
                                {item.product.name}
                                {unitConversionDetail ? ` ${unitConversionDetail}` : ''}
                              </span>
                              <span dir="rtl" className="min-w-0 truncate text-right text-xs font-bold text-slate-700">
                                {item.product.nameAr || ''}
                              </span>
                            </div>
                            {selectedTicketItemId === lineId && (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  removeFromCart(lineId);
                                }}
                                aria-label={isRtl ? 'حذف الصنف' : 'Delete item'}
                                title={isRtl ? 'حذف الصنف' : 'Delete item'}
                                className="rounded-md p-1 text-red-600 hover:bg-red-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          {item.description && (
                            <p className="col-span-2 whitespace-pre-wrap break-words text-[11px] font-normal text-slate-500">
                              {item.description}
                            </p>
                          )}
                          <div className="col-span-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] font-semibold text-slate-600">
                            <span className="whitespace-nowrap text-xs font-mono font-bold text-blue-700">
                              {item.quantity}
                            </span>
                            <span className="whitespace-nowrap text-xs font-semibold text-slate-600">
                              · {item.unitName || item.product.unit || 'ea'} ·
                            </span>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setSelectedTicketItemId(lineId);
                                openTicketItemEditor(item);
                              }}
                              className="whitespace-nowrap font-mono text-xs font-bold text-blue-700 hover:text-blue-900"
                              title={isRtl ? 'اضغط لتعديل السعر' : 'Click to edit price'}
                            >
                              {item.product.retailPrice.toFixed(2)}
                            </button>
                            <span className="whitespace-nowrap">
                              {isRtl ? 'قبل الضريبة' : 'Excl. Tax'}{' '}
                              <span className="font-mono text-xs font-semibold text-blue-700">
                                {lineWithoutTax.toFixed(2)}
                              </span>
                            </span>
                            <span className="whitespace-nowrap">
                              VAT <span className="font-mono text-xs font-semibold text-blue-700">{taxRate}%</span>
                            </span>
                            <span className="whitespace-nowrap">
                              {isRtl ? 'الضريبة' : 'Tax'}{' '}
                              <span className="font-mono text-xs font-semibold text-blue-700">
                                {lineTax.toFixed(2)}
                              </span>
                            </span>
                            {(item.scannedBarcode || item.product.barcode) && (
                              <span className="whitespace-nowrap font-mono text-[10px] text-slate-400/70">
                                ({item.scannedBarcode || item.product.barcode})
                              </span>
                            )}
                            <span className="ml-auto whitespace-nowrap text-right">
                              {isRtl ? 'الإجمالي' : 'Total'}{' '}
                              <strong className="font-mono text-xs font-black text-red-600">
                                {lineTotal.toFixed(2)}
                              </strong>
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 min-[900px]:flex-1 min-[900px]:min-h-0 min-[900px]:grid-rows-3">
                {displayedFastMovingProductIds.map((productId, slotIndex) => {
                  const prod = productId !== null ? productsById.get(productId) : undefined;
                  if (!prod) {
                    return (
                      <div
                        key={slotIndex}
                        className="flex min-h-[84px] min-[900px]:min-h-0 h-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-2 text-center text-[10px] font-medium text-slate-400"
                      >
                        <span>{isRtl ? `فارغ #${slotIndex + 1}` : `Empty`}</span>
                      </div>
                    );
                  }

                  const isOut = !settings.allowNegativeStock && prod.stock <= 0;
                  const inCartCount = cart.find((ci) => ci.product.id === prod.id)?.quantity || 0;
                  const showCardImage = Boolean(settings.fastMovingShowImages);

                  return (
                    <button
                      key={`${slotIndex}-${prod.id}`}
                      type="button"
                      disabled={isOut}
                      onMouseDown={(event) => {
                        if (event.button === 0) event.preventDefault();
                      }}
                      onClick={() => addToCart(prod)}
                      className={`group relative flex h-full min-h-[84px] min-[900px]:min-h-0 w-full select-none flex-col ${
                        showCardImage ? '' : 'justify-center'
                      } overflow-hidden rounded-xl border bg-white p-1.5 text-start shadow-xs transition-all active:scale-[0.99] ${
                        isOut
                          ? 'cursor-not-allowed border-slate-200 opacity-60'
                          : inCartCount > 0
                            ? 'border-blue-500 ring-2 ring-blue-500/20 shadow-sm'
                            : 'border-slate-200 hover:-translate-y-0.5 hover:border-blue-400 hover:shadow-md'
                      }`}
                    >
                      {showCardImage ? (
                        <div className="product-image-surface relative mb-1 flex aspect-square min-[900px]:aspect-auto min-[900px]:flex-1 min-[900px]:min-h-0 w-full items-center justify-center overflow-hidden rounded-lg bg-slate-50">
                          {!prod.imagePath && !prod.imageData && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 text-slate-300">
                              <PackageCheck className="h-5 w-5" />
                            </div>
                          )}
                          {(prod.imagePath || prod.imageData) && (
                            <ProductImage
                              imagePath={prod.imagePath}
                              imageData={prod.imageData}
                              alt={prod.name}
                              className="relative z-10 h-full w-full object-contain p-0.5"
                            />
                          )}
                          {inCartCount > 0 && (
                            <span className={`absolute ${isRtl ? 'left-1' : 'right-1'} top-1 z-20 inline-flex items-center gap-0.5 rounded-full bg-blue-700 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm`}>
                              ×{inCartCount}
                            </span>
                          )}
                          {isOut && (
                            <span className={`absolute bottom-1 ${isRtl ? 'right-1' : 'left-1'} z-20 rounded-full bg-slate-900/80 px-1.5 py-0.5 text-[9px] font-bold text-white`}>
                              {isRtl ? 'نفذ' : 'Out'}
                            </span>
                          )}
                        </div>
                      ) : (
                        <>
                          {inCartCount > 0 && (
                            <span className={`absolute ${isRtl ? 'left-1' : 'right-1'} top-1 z-20 inline-flex items-center gap-0.5 rounded-full bg-blue-700 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm`}>
                              ×{inCartCount}
                            </span>
                          )}
                          {isOut && (
                            <span className={`absolute bottom-1 ${isRtl ? 'right-1' : 'left-1'} z-20 rounded-full bg-slate-900/80 px-1.5 py-0.5 text-[9px] font-bold text-white`}>
                              {isRtl ? 'نفذ' : 'Out'}
                            </span>
                          )}
                        </>
                      )}

                      <div className={`flex w-full flex-col text-center ${
                        showCardImage ? 'shrink-0 gap-0.5' : 'flex-1 justify-between gap-1 px-1 py-0.5'
                      }`}>
                        <div className={`flex flex-col ${showCardImage ? 'gap-0.5' : 'flex-1 justify-center gap-0.5'}`}>
                          <div
                            dir="ltr"
                            title={prod.name}
                            className={`w-full text-slate-900 ${
                              showCardImage
                                ? 'truncate text-xs sm:text-sm font-bold leading-tight'
                                : 'line-clamp-2 text-sm sm:text-base font-extrabold leading-tight'
                            }`}
                          >
                            {prod.name}
                          </div>
                          {prod.nameAr && (
                            <div
                              dir="rtl"
                              title={prod.nameAr}
                              className={`w-full truncate text-slate-600 ${
                                showCardImage
                                  ? 'text-[11px] font-semibold leading-tight'
                                  : 'text-xs sm:text-sm font-semibold leading-tight'
                              }`}
                            >
                              {prod.nameAr}
                            </div>
                          )}
                        </div>
                        <div className={`whitespace-nowrap font-mono font-black tabular-nums text-blue-700 ${
                          showCardImage ? 'mt-0.5 text-xs sm:text-sm' : 'pt-1 text-base sm:text-lg'
                        }`}>
                          {c} {prod.retailPrice.toFixed(settings.decimalPoints ?? 2)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-slate-200 bg-white px-3 pt-1 pb-3">
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                {discountAmount > 0 && (
                  <>
                    <div className="flex justify-between text-slate-700">
                      <span>{isRtl ? 'الإجمالي قبل الخصم' : 'Before Discount'}</span>
                      <span className="font-mono font-semibold">{c} {grossTotal.toFixed(settings.decimalPoints ?? 2)}</span>
                    </div>
                    <div className="flex justify-between text-red-700">
                      <span>{isRtl ? 'الخصم' : 'Discount'}</span>
                      <span className="font-mono font-semibold">−{c} {discountAmount.toFixed(2)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>{isRtl ? 'المجموع الفرعي' : 'Subtotal'}</span>
                  <span className="font-mono font-semibold">{c} {subtotal.toFixed(settings.decimalPoints ?? 2)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>{isRtl ? 'ضريبة القيمة المضافة' : 'VAT'}</span>
                  <span className="font-mono font-semibold">{c} {taxAmount.toFixed(2)}</span>
                </div>
                <div className="flex items-baseline justify-between border-t border-slate-200 pt-2">
                  <span className="text-sm sm:text-base font-bold text-slate-900">{isRtl ? 'الإجمالي' : 'Total'}</span>
                  <strong className="checkout-total-value font-mono text-2xl sm:text-3xl font-black tabular-nums text-red-600">{c} {total.toFixed(2)}</strong>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={confirmCancelCart}
                  disabled={isSubmitting || cart.length === 0}
                  className="flex h-16 min-w-0 items-center justify-center gap-2 rounded-lg border border-red-700 bg-red-700 px-2 text-sm font-bold text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <X className="h-5 w-5 shrink-0" />
                  <span>{isRtl ? 'إلغاء' : 'Cancel'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenSettlement}
                  disabled={isSubmitting || cart.length === 0}
                  className="flex h-16 min-w-0 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-2 text-sm font-bold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  <span>{isRtl ? 'إتمام' : 'Complete'}</span>
                </button>
              </div>
            </div>
        </aside>
      </div>

      {!isRpos && mobileTab === 'table' && (
        <div className="shrink-0 border-t border-slate-200 bg-white p-2 min-[900px]:hidden">
          <button
            type="button"
            onClick={() => setMobileTab('checkout')}
            aria-label={isRtl ? 'فتح تسوية الدفع' : 'Open settlement'}
            className="flex w-full items-center justify-between rounded-lg bg-blue-700 px-4 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-800"
          >
            <span className="flex items-center gap-2">
              <CreditCard className="h-4 w-4" />
              {isRtl ? 'تسوية الدفع' : 'Open Settlement'}
            </span>
            <span className="font-mono tabular-nums">{c} {total.toFixed(2)}</span>
          </button>
        </div>
      )}

      {isRpos && (
        <button
          type="button"
          onClick={() => setMobileTab(mobileTab === 'table' ? 'checkout' : 'table')}
          className="rpos-mobile-cart-button inline-flex items-center justify-between gap-3 rounded-xl bg-blue-700 px-4 py-3 text-white shadow-xl ring-1 ring-blue-900/10 transition-colors hover:bg-blue-800 active:bg-blue-900 min-[900px]:hidden"
          aria-label={
            mobileTab === 'table'
              ? (isRtl ? `عرض السلة، ${totalUnitsInCart} أصناف، ${c} ${total.toFixed(2)}` : `View cart, ${totalUnitsInCart} items, ${c} ${total.toFixed(2)}`)
              : (isRtl ? 'العودة إلى قائمة الأصناف' : 'Back to menu')
          }
        >
          <span className="inline-flex min-w-0 items-center gap-2">
            <span className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15">
              {mobileTab === 'table'
                ? <ShoppingBag className="h-5 w-5" />
                : <LayoutGrid className="h-5 w-5" />}
              <span className="absolute -right-1.5 -top-1.5 inline-flex min-h-5 min-w-5 items-center justify-center rounded-full bg-white px-1 text-[10px] font-black text-blue-800">
                {totalUnitsInCart}
              </span>
            </span>
            <span className="truncate text-sm font-bold">
              {mobileTab === 'table'
                ? (isRtl ? 'عرض السلة' : 'View Cart')
                : (isRtl ? 'العودة إلى قائمة الأصناف' : 'Back to Menu')}
            </span>
          </span>
          <span className="shrink-0 font-mono text-sm font-black tabular-nums">
            {c} {total.toFixed(settings.decimalPoints ?? 2)}
          </span>
        </button>
      )}

      {!isRpos && (
        <footer
          className={`${mobileTab === 'table' ? 'flex' : 'hidden min-[900px]:flex'} fixed bottom-0 left-0 z-40 h-[0.5cm] w-full min-[900px]:w-2/3 items-center border-t border-slate-200 bg-white px-2`}
        >
          <div className="flex w-full flex-nowrap items-center justify-between gap-1 overflow-hidden whitespace-nowrap text-[9px] text-slate-500">
            <span><kbd className="font-mono">F2</kbd> {isRtl ? 'مسح' : 'Scan'}</span>
            <span><kbd className="font-mono">F4</kbd> {isRtl ? 'كتالوج الأصناف' : 'Browse catalog'}</span>
            <span><kbd className="font-mono">F5</kbd> {isRtl ? 'إلغاء' : 'Cancel'}</span>
            <span><kbd className="font-mono">F6</kbd> {isRtl ? 'تعليق' : 'Hold ticket'}</span>
            <span><kbd className="font-mono">F9/F10</kbd> {isRtl ? 'تسوية الدفع' : 'Settle'}</span>
          </div>
        </footer>
      )}

      {isCancelConfirmationOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-ticket-title"
          aria-describedby="cancel-ticket-description"
          dir={isRtl ? 'rtl' : 'ltr'}
        >
          <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start gap-3 border-b border-red-100 bg-red-50 px-5 py-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div>
                <h2 id="cancel-ticket-title" className="text-sm font-bold text-slate-900">
                  {isRtl ? 'إلغاء الفاتورة الحالية؟' : 'Cancel current ticket?'}
                </h2>
                <p id="cancel-ticket-description" className="mt-1 text-xs leading-relaxed text-slate-600">
                  {isRtl
                    ? 'سيؤدي ذلك إلى مسح جميع الأصناف وإعادة تعيين الفاتورة.'
                    : 'This will remove all items and reset the ticket.'}
                </p>
              </div>
            </div>
            <footer className="flex justify-end gap-2 border-t border-slate-200 bg-white px-5 py-3">
              <button
                type="button"
                ref={keepTicketButtonRef}
                onClick={() => setIsCancelConfirmationOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
              >
                {isRtl ? 'الاحتفاظ بالفاتورة' : 'Keep ticket'}
              </button>
              <button
                type="button"
                ref={cancelTicketButtonRef}
                onClick={cancelCurrentTicket}
                className="rounded-lg bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800 focus:outline-none focus:ring-2 focus:ring-red-600 focus:ring-offset-2"
              >
                {isRtl ? 'نعم، إلغاء الفاتورة' : 'Yes, cancel ticket'}
              </button>
            </footer>
          </div>
        </div>
      )}

      {zeroPriceDialogItems && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="zero-price-dialog-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) returnToZeroPriceItem();
          }}
        >
          <div className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <header className="flex items-center justify-between border-b border-slate-200 bg-amber-50 px-4 py-3">
              <h2 id="zero-price-dialog-title" className="text-sm font-bold text-slate-900">
                {isRtl ? 'أصناف بسعر صفر' : 'Items with zero price'}
              </h2>
              <button
                type="button"
                onClick={returnToZeroPriceItem}
                className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-slate-800"
                aria-label={isRtl ? 'العودة للتذكرة' : 'Go back to ticket'}
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="space-y-3 p-4">
              <p className="text-xs text-slate-600">
                {isRtl
                  ? 'حدد صنفاً ثم اضغط رجوع إلى التذكرة لإبرازه وتعديل سعره.'
                  : 'Select an item, then go back to the ticket to highlight it and edit its price.'}
              </p>
              <div className="max-h-60 space-y-1 overflow-y-auto">
                {zeroPriceDialogItems.map((item) => {
                  const lineId = getCartItemLineId(item);
                  const isSelected = selectedZeroPriceItemId === lineId;
                  return (
                    <button
                      key={lineId}
                      type="button"
                      onClick={() => setSelectedZeroPriceItemId(lineId)}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-xs ${
                        isSelected
                          ? 'border-blue-500 bg-blue-50 text-blue-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="min-w-0 truncate font-semibold">
                        {isRtl && item.product.nameAr ? item.product.nameAr : item.product.name}
                      </span>
                      <span className="shrink-0 font-mono font-bold text-red-600">
                        {c} {item.product.retailPrice.toFixed(2)}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={returnToZeroPriceItem}
                className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-blue-800"
              >
                {isRtl ? 'العودة إلى التذكرة' : 'Go Back to Ticket'}
              </button>
            </div>
          </div>
        </div>
      )}

      {editingTicketItemId !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-ticket-item-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeTicketItemEditor();
          }}
        >
          <form
            onSubmit={saveTicketItemEdits}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                const integerDigits = ticketEditPrice.split('.')[0].replace(/\D/g, '').length;
                if (integerDigits > 3) event.preventDefault();
              }
            }}
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 id="edit-ticket-item-title" className="text-sm font-bold text-slate-900">
                {isRtl ? 'تعديل الصنف' : 'Edit ticket item'}
              </h2>
              <div className="flex items-center gap-1">
                {editingCartItem && onEditProduct && (
                  <button
                    type="button"
                    onClick={() => openProductEditor(editingCartItem.product)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                    {isRtl ? 'تعديل المنتج' : 'Edit Product'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeTicketItemEditor}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label={isRtl ? 'إغلاق' : 'Close'}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            {(editingCartItem?.product.multiUnits?.length || 0) > 0 && (
              <label className="mt-3 block text-xs font-semibold text-slate-600">
                {isRtl ? 'الوحدة' : 'Unit'}
                <select
                  value={ticketEditUnitId}
                  onChange={(event) => {
                    const nextUnitId = event.target.value;
                    setTicketEditUnitId(nextUnitId);
                    if (editingCartItem) {
                      const sourceProduct =
                        products.find((entry) => entry.id === editingCartItem.product.id) ||
                        editingCartItem.product;
                      const unit = getUnitDetails(sourceProduct, nextUnitId || undefined);
                      setTicketEditPrice(String(unit.unitPrice));
                      if (unit.unitId) setTicketEditQuantity('1');
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                >
                  <option value="">
                    {products.find((entry) => entry.id === editingCartItem?.product.id)?.unit ||
                      editingCartItem?.product.unit ||
                      (isRtl ? 'الوحدة الأساسية' : 'Base unit')}
                  </option>
                  {editingCartItem?.product.multiUnits?.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.name} ({unit.unitsPerBase})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-600">
                {isRtl ? 'السعر' : 'Price'} ({c})
                <input
                  type="number"
                  inputMode="decimal"
                  min={editingCartItem?.product.retailPrice === 0 ? '0.01' : '0'}
                  max={editingCartItem?.product.retailPrice === 0 ? '9999.99' : undefined}
                  step={editingCartItem?.product.retailPrice === 0 ? '0.01' : 'any'}
                  ref={ticketEditPriceInputRef}
                  data-enter-ignore={editingCartItem?.product.retailPrice === 0 ? 'true' : undefined}
                  required
                  value={ticketEditPrice}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (
                      editingCartItem?.product.retailPrice === 0 &&
                      value !== '' &&
                      !/^\d{0,4}(?:\.\d{0,2})?$/.test(value)
                    ) {
                      return;
                    }
                    setTicketEditPrice(value);
                  }}
                  onFocus={(event) => event.currentTarget.select()}
                  onClick={(event) => event.currentTarget.select()}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                {isRtl ? 'الكمية' : 'Quantity'}
                <div className="mt-1 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => adjustTicketEditQuantity(-1)}
                    disabled={Number(ticketEditQuantity) <= 1}
                    aria-label={isRtl ? 'تقليل الكمية' : 'Decrease quantity'}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="1"
                    step={ticketEditUnitId ? '1' : 'any'}
                    max={
                      settings.allowNegativeStock || !editingCartItem
                        ? undefined
                        : getMaxQuantityForItem(
                            editingCartItem,
                            getUnitDetails(editingCartItem.product, ticketEditUnitId || undefined).unitsPerBase
                          )
                    }
                    required
                    value={ticketEditQuantity}
                    onFocus={(event) => event.currentTarget.select()}
                    onClick={(event) => event.currentTarget.select()}
                    onChange={(event) => setTicketEditQuantity(event.target.value)}
                    className="min-w-0 w-full rounded-lg border border-slate-300 px-2 py-2 text-center text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                  <button
                    type="button"
                    onClick={() => adjustTicketEditQuantity(1)}
                    disabled={
                      !settings.allowNegativeStock &&
                      Number(ticketEditQuantity) >=
                        (editingCartItem
                          ? getMaxQuantityForItem(
                              editingCartItem,
                              getUnitDetails(editingCartItem.product, ticketEditUnitId || undefined).unitsPerBase
                            )
                          : 0)
                    }
                    aria-label={isRtl ? 'زيادة الكمية' : 'Increase quantity'}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </label>
            </div>
            <label className="mt-3 block text-xs font-semibold text-slate-600">
              {isRtl ? 'وصف المنتج' : 'Product Description'}
              <textarea
                rows={3}
                value={ticketEditDescription}
                onChange={(event) => setTicketEditDescription(event.target.value)}
                className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeTicketItemEditor}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                {isRtl ? 'حفظ' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {isOrderTypeModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rpos-order-type-modal-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setIsOrderTypeModalOpen(false);
            }
          }}
        >
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <header className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div>
                <h2 id="rpos-order-type-modal-title" className="text-sm font-bold text-slate-900">
                  {isRtl ? 'اختر نوع الطلب' : 'Select Order Type'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {isRtl ? 'اختر محلي أو سفري أو توصيل للمتابعة إلى الدفع.' : 'Choose Dine In, Take Away, or Delivery to proceed to settlement.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOrderTypeModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-900"
                aria-label={isRtl ? 'إغلاق' : 'Close'}
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedOrderType('dine_in');
                  setIsOrderTypeModalOpen(false);
                  setIsTenderModalOpen(true);
                }}
                className="group flex flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-blue-600 bg-blue-600 px-4 py-6 text-white shadow-md transition-all hover:-translate-y-0.5 hover:bg-blue-700 hover:shadow-lg active:scale-[0.98]"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
                  <UtensilsCrossed className="h-6 w-6" />
                </span>
                <span className="text-sm font-bold">{isRtl ? 'محلي' : 'Dine In'}</span>
                <span className="text-[11px] text-blue-100">{isRtl ? 'داخل المطعم' : 'Table Service'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedOrderType('take_away');
                  setIsOrderTypeModalOpen(false);
                  setIsTenderModalOpen(true);
                }}
                className="group flex flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-amber-500 bg-amber-500 px-4 py-6 text-white shadow-md transition-all hover:-translate-y-0.5 hover:bg-amber-600 hover:shadow-lg active:scale-[0.98]"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
                  <ShoppingBag className="h-6 w-6" />
                </span>
                <span className="text-sm font-bold">{isRtl ? 'سفري' : 'Take Away'}</span>
                <span className="text-[11px] text-amber-50">{isRtl ? 'استلام فوري' : 'Counter Pickup'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedOrderType('delivery');
                  setIsOrderTypeModalOpen(false);
                  setIsTenderModalOpen(true);
                }}
                className="group flex flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-emerald-600 bg-emerald-600 px-4 py-6 text-white shadow-md transition-all hover:-translate-y-0.5 hover:bg-emerald-700 hover:shadow-lg active:scale-[0.98]"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
                  <Truck className="h-6 w-6" />
                </span>
                <span className="text-sm font-bold">{isRtl ? 'توصيل' : 'Delivery'}</span>
                <span className="text-[11px] text-emerald-100">{isRtl ? 'توصيل للعميل' : 'Dispatch Order'}</span>
              </button>
            </div>

            <footer className="flex justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setIsOrderTypeModalOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
            </footer>
          </div>
        </div>
      )}

      {isTenderModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tender-modal-title"
          onClick={(event) => {
            if (event.target === event.currentTarget && !isSubmitting) {
              setIsTenderModalOpen(false);
            }
          }}
        >
          <div
            className="flex max-h-[90dvh] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(event) => {
              if (!(event.target instanceof Element) || !event.target.closest('[data-customer-picker]')) {
                setIsCustomerPickerOpen(false);
              }
            }}
          >
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <h2 id="tender-modal-title" className="shrink-0 text-sm font-bold uppercase tracking-wide text-slate-900">
                  {isRtl ? 'تسوية الدفع' : 'Settle Tender'}
                </h2>
                <span className="min-w-0 truncate rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-600">
                  {activeTab.label} · {cart.length} {isRtl ? 'أصناف' : 'lines'}
                </span>
                <span
                  title={
                    currentInvoiceType === 'B2B'
                      ? (isRtl ? 'فاتورة ضريبية قياسية (B2B)' : 'Standard Tax Invoice (B2B)')
                      : (isRtl ? 'فاتورة ضريبية مبسطة (B2C)' : 'Simplified Tax Invoice (B2C)')
                  }
                  className={`shrink-0 text-[11px] font-semibold tracking-wide ${
                    currentInvoiceType === 'B2B' ? 'text-indigo-700' : 'text-slate-600'
                  }`}
                >
                  {currentInvoiceType === 'B2B'
                    ? (isRtl ? 'B2B · فاتورة ضريبية' : 'B2B · Tax Invoice')
                    : (isRtl ? 'B2C · مبسطة' : 'B2C · Simplified')}
                </span>
                {isRpos && selectedOrderType && !selectedDeliveryPlatform && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsTenderModalOpen(false);
                      setIsOrderTypeModalOpen(true);
                    }}
                    title={isRtl ? 'تغيير نوع الطلب' : 'Change order type'}
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs transition-opacity hover:opacity-90 ${
                      selectedOrderType === 'dine_in'
                        ? 'bg-blue-600'
                        : selectedOrderType === 'take_away'
                          ? 'bg-amber-500'
                          : 'bg-emerald-600'
                    }`}
                  >
                    {selectedOrderType === 'dine_in'
                      ? (isRtl ? 'محلي' : 'Dine In')
                      : selectedOrderType === 'take_away'
                        ? (isRtl ? 'سفري' : 'Take Away')
                        : (isRtl ? 'توصيل' : 'Delivery')}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsTenderModalOpen(false)}
                className="shrink-0 rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-900"
                aria-label={isRtl ? 'إغلاق نافذة الدفع' : 'Close tender window'}
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="flex-1 space-y-3.5 overflow-y-auto p-5">
              {feedback?.type === 'error' && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                  {feedback.text}
                </div>
              )}

              {/* Compact Amount Due Bar */}
              <div className="rounded-xl border border-blue-200/80 bg-gradient-to-br from-blue-50/90 to-slate-50 px-4 py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    {isRtl ? 'الإجمالي المستحق' : 'Amount Due'}
                  </span>
                  <strong className="font-mono text-3xl font-black tabular-nums text-blue-800">
                    {c} {total.toFixed(2)}
                  </strong>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-0.5 border-t border-blue-200/50 pt-1.5 text-xs text-slate-600">
                  {discountAmount > 0 && (
                    <>
                      <span>
                        {isRtl ? 'قبل الخصم' : 'Before Disc'}:{' '}
                        <strong className="font-mono text-slate-800">{c} {grossTotal.toFixed(settings.decimalPoints ?? 2)}</strong>
                      </span>
                      <span className="text-red-700">
                        {isRtl ? 'الخصم' : 'Disc'}:{' '}
                        <strong className="font-mono">−{c} {discountAmount.toFixed(2)}</strong>
                      </span>
                    </>
                  )}
                  <span>
                    {isRtl ? 'الفرعي' : 'Subtotal'}:{' '}
                    <strong className="font-mono text-slate-800">{c} {subtotal.toFixed(settings.decimalPoints ?? 2)}</strong>
                  </span>
                  <span>
                    {isRtl ? 'الضريبة' : 'VAT'}:{' '}
                    <strong className="font-mono text-slate-800">{c} {taxAmount.toFixed(2)}</strong>
                  </span>
                </div>
              </div>

              {/* Customer & Discount */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.45fr_0.85fr]">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {isRtl ? 'العميل' : 'Customer'}
                  </label>
                  <div className="flex items-stretch gap-1.5">
                    <div className="relative min-w-0 flex-1" data-customer-picker>
                      <input
                        type="text"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded={isCustomerPickerOpen}
                        aria-controls="customer-options"
                        value={isCustomerPickerOpen ? customerSearch : customerName}
                        onFocus={() => {
                          setCustomerSearch('');
                          setIsCustomerPickerOpen(true);
                        }}
                        onClick={() => {
                          if (!isCustomerPickerOpen) {
                            setCustomerSearch('');
                            setIsCustomerPickerOpen(true);
                          }
                        }}
                        onChange={(event) => {
                          setCustomerSearch(event.target.value);
                          setIsCustomerPickerOpen(true);
                        }}
                        placeholder={
                          isCustomerPickerOpen && customerName
                            ? customerName
                            : isRtl
                              ? 'بحث عن عميل'
                              : 'Search customers'
                        }
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-200"
                      />
                      {isCustomerPickerOpen && (
                        <div
                          id="customer-options"
                          role="listbox"
                          className="absolute z-30 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-xl"
                        >
                          {showDefaultCustomerOption && (
                            <button
                              type="button"
                              role="option"
                              aria-selected={customerName === defaultCustomerName}
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => {
                                setCustomerName(defaultCustomerName);
                                setCustomerSearch('');
                                setIsCustomerPickerOpen(false);
                              }}
                              className="w-full rounded px-2.5 py-1.5 text-left text-xs text-slate-800 hover:bg-blue-50"
                            >
                              {defaultCustomerName}
                            </button>
                          )}
                          {matchingCustomers.map((cust) => (
                            <button
                              key={cust.id}
                              type="button"
                              role="option"
                              aria-selected={customerName === cust.name}
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => {
                                setCustomerName(cust.name);
                                setCustomerSearch('');
                                setIsCustomerPickerOpen(false);
                              }}
                              className="flex w-full flex-col items-start rounded px-2.5 py-1.5 text-left text-xs text-slate-800 hover:bg-blue-50"
                            >
                              <span className="font-medium">{cust.name}</span>
                              {(cust.nameAr || cust.phone) && (
                                <span className="text-[10px] text-slate-500">
                                  {[cust.nameAr, cust.phone].filter(Boolean).join(' · ')}
                                </span>
                              )}
                            </button>
                          ))}
                          {matchingCustomers.length === 0 && !showDefaultCustomerOption && (
                            <p className="px-2.5 py-1.5 text-xs text-slate-500">
                              {isRtl ? 'لا يوجد عملاء مطابقون' : 'No matching customers'}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsCustomerPickerOpen(false);
                        setIsCreateCustomerModalOpen(true);
                      }}
                      title={isRtl ? 'إضافة عميل جديد' : 'Add new customer'}
                      className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 transition-colors hover:border-blue-400 hover:bg-blue-100"
                    >
                      <UserPlus className="h-3.5 w-3.5 shrink-0" />
                      <span>{isRtl ? 'جديد' : 'New'}</span>
                    </button>
                  </div>
                </div>

                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {isRtl ? 'الخصم' : 'Discount'}
                  </label>
                  <div className="flex h-9">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={discountValue}
                      onFocus={(event) => event.currentTarget.select()}
                      onClick={(event) => event.currentTarget.select()}
                      onChange={(e) => setDiscountValue(e.target.value)}
                      placeholder="0.00"
                      className={`h-full w-full min-w-0 border border-slate-300 bg-white px-2.5 text-right text-xs font-mono text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none ${isRtl ? 'rounded-r-lg border-l-0' : 'rounded-l-lg border-r-0'}`}
                    />
                    <button
                      type="button"
                      onClick={() => setDiscountType((prev) => (prev === 'fixed' ? 'percent' : 'fixed'))}
                      className={`h-full shrink-0 border border-slate-300 bg-slate-100 px-3 text-xs font-mono font-bold text-slate-700 hover:bg-slate-200 ${isRtl ? 'rounded-l-lg border-r-0' : 'rounded-r-lg border-l-0'}`}
                      title="Toggle currency or percentage discount"
                    >
                      {discountType === 'fixed' ? c : '%'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Payment Method */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  {isRtl ? 'طريقة الدفع' : 'Payment Method'}
                </label>
                {selectedDeliveryPlatform && (
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold text-white shadow-xs"
                        style={{ backgroundColor: selectedDeliveryPlatform.color }}
                      >
                        <Truck className="h-3.5 w-3.5" />
                        <span>
                          {isRtl && selectedDeliveryPlatform.nameAr
                            ? selectedDeliveryPlatform.nameAr
                            : selectedDeliveryPlatform.name}
                        </span>
                      </span>
                      <input
                        type="text"
                        value={deliveryOrderRef}
                        onChange={(e) => setDeliveryOrderRef(e.target.value)}
                        placeholder={isRtl ? 'رقم الطلب #' : 'Order #'}
                        className="h-7 w-28 rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        handlePaymentMethodSelection(selectedDeliveryPlatform.name as PaymentMethod);
                        window.requestAnimationFrame(() => tenderCompleteButtonRef.current?.focus());
                      }}
                      className={`h-8 rounded-lg border px-3 text-xs font-bold transition-colors ${
                        paymentMethod === selectedDeliveryPlatform.name
                          ? 'border-emerald-700 bg-emerald-700 text-white shadow-xs'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {isRtl
                        ? `ذمم ${selectedDeliveryPlatform.nameAr || selectedDeliveryPlatform.name}`
                        : `${selectedDeliveryPlatform.name} Receivable`}
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-3 gap-2">
                  {paymentMethods.map((method) => {
                    const selected = paymentMethod === method;
                    return (
                      <button
                        key={method}
                        type="button"
                        onClick={() => {
                          handlePaymentMethodSelection(method);
                          window.requestAnimationFrame(() => tenderCompleteButtonRef.current?.focus());
                        }}
                        className={`flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                          selected
                            ? 'border-blue-700 bg-blue-700 text-white shadow-xs'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {method === 'Cash' ? <Banknote className="h-4 w-4 shrink-0" /> : <CreditCard className="h-4 w-4 shrink-0" />}
                        <span className="truncate">{paymentMethodLabel(method)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {paymentMethod === 'Cash' && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        {isRtl ? 'المبلغ المستلم' : 'Cash Received'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={cashTendered}
                        onFocus={(event) => event.currentTarget.select()}
                        onClick={(event) => event.currentTarget.select()}
                        onChange={(e) => setCashTendered(e.target.value, true)}
                        placeholder={total.toFixed(2)}
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-right font-mono text-sm font-bold tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <span className="mb-1 block text-xs font-semibold text-slate-700">
                        {cashTendered !== '' && tenderedNum < total
                          ? (isRtl ? 'المبلغ الناقص' : 'Amount Short')
                          : (isRtl ? 'الباقي للعميل' : 'Change Due')}
                      </span>
                      <div
                        className={`flex h-9 items-center justify-end rounded-lg border px-3 font-mono text-sm font-bold tabular-nums ${
                          cashTendered !== '' && tenderedNum < total
                            ? 'border-red-200 bg-red-50 text-red-600'
                            : 'border-emerald-200 bg-emerald-50/70 text-emerald-700'
                        }`}
                      >
                        {cashTendered !== '' && tenderedNum < total
                          ? `${c} ${(total - tenderedNum).toFixed(2)}`
                          : `${c} ${changeDue.toFixed(2)}`}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[
                      { label: isRtl ? 'بالضبط' : 'Exact', value: total },
                      { label: '10', value: 10 },
                      { label: '50', value: 50 },
                      { label: '100', value: 100 },
                      { label: '500', value: 500 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setCashTendered(preset.value.toFixed(2));
                          window.requestAnimationFrame(() => tenderCompleteButtonRef.current?.focus());
                        }}
                        className="rounded-md border border-slate-200 bg-white py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-500 hover:bg-blue-50 hover:text-blue-700"
                      >
                        {preset.label === (isRtl ? 'بالضبط' : 'Exact') ? preset.label : `${c}${preset.label}`}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {paymentMethod === 'Split' && (
                <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                  <div className="grid grid-cols-2 gap-3">
                    <label className="text-xs font-semibold text-slate-700">
                      {isRtl ? 'المبلغ النقدي' : 'Cash Amount'}
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={cashTendered}
                        onFocus={(event) => event.currentTarget.select()}
                        onClick={(event) => event.currentTarget.select()}
                        onChange={(event) => setCashTendered(event.target.value, true)}
                        placeholder="0.00"
                        className="mt-1 h-9 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-right font-mono text-sm font-bold tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                      />
                    </label>
                    <label className="text-xs font-semibold text-slate-700">
                      {isRtl ? 'مبلغ البطاقة' : 'Card Amount'}
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={cardTendered}
                        onFocus={(event) => event.currentTarget.select()}
                        onClick={(event) => event.currentTarget.select()}
                        onChange={(event) => setCardTendered(event.target.value)}
                        placeholder="0.00"
                        className="mt-1 h-9 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-right font-mono text-sm font-bold tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                      />
                    </label>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-xs">
                    <span className="font-medium text-slate-600">
                      {isRtl ? 'المتبقي' : 'Remaining'}
                    </span>
                    <strong className={`font-mono ${splitAmountsMatchTotal ? 'text-emerald-700' : 'text-red-600'}`}>
                      {splitAmountsMatchTotal
                        ? (isRtl ? 'مكتمل' : 'Balanced')
                        : `${c} ${Math.abs(total - tenderedNum).toFixed(2)}`}
                    </strong>
                  </div>
                </section>
              )}
            </div>

            <footer className="grid shrink-0 grid-cols-3 gap-2.5 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
              <button
                type="button"
                onClick={() => setIsTenderModalOpen(false)}
                disabled={isSubmitting}
                className="col-span-1 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {isRtl ? 'رجوع' : 'Back'}
              </button>
              <button
                ref={tenderCompleteButtonRef}
                type="button"
                onClick={() => void handleCompleteSale(true)}
                disabled={!canCompleteSale || isPrintingKot || isPreparingKotPreview || isKotPreviewOpen}
                className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {isSubmitting
                  ? (isRtl ? 'جارٍ إتمام البيع...' : 'Completing Sale...')
                  : activeTab.editingSaleId
                    ? (isRtl ? 'حفظ الفاتورة' : 'Save Invoice')
                    : (isRtl ? 'إتمام البيع' : 'Complete Sale')}
              </button>
            </footer>
          </div>
        </div>
      )}

      {isCreateCustomerModalOpen && (
        <CustomerFormModal
          customer={null}
          onClose={() => setIsCreateCustomerModalOpen(false)}
          onSaved={async (createdCustomer) => {
            setCustomerName(createdCustomer.name);
            setCustomerSearch('');
            setIsCustomerPickerOpen(false);
            setIsCreateCustomerModalOpen(false);
            if (onRefreshCustomers) {
              await onRefreshCustomers();
            }
          }}
        />
      )}

      {flavorPickerRequest && (
        <div
          ref={flavorModalRef}
          tabIndex={-1}
          className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs focus:outline-none"
          role="dialog"
          aria-modal="true"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setFlavorPickerRequest(null);
              window.requestAnimationFrame(() => focusBarcodeInput());
            }
          }}
          onKeyDown={(event) => {
            const flavors = flavorPickerRequest.product.flavors || [];
            if (flavors.length === 0) return;
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setFlavorPickerRequest(null);
              window.requestAnimationFrame(() => focusBarcodeInput());
              return;
            }
            if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
              event.preventDefault();
              event.stopPropagation();
              const nextIndex = (flavorPickerIndex + 1) % flavors.length;
              setFlavorPickerIndex(nextIndex);
              flavorButtonRefs.current[nextIndex]?.focus();
              flavorButtonRefs.current[nextIndex]?.scrollIntoView({ block: 'nearest' });
              return;
            }
            if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
              event.preventDefault();
              event.stopPropagation();
              const prevIndex = (flavorPickerIndex - 1 + flavors.length) % flavors.length;
              setFlavorPickerIndex(prevIndex);
              flavorButtonRefs.current[prevIndex]?.focus();
              flavorButtonRefs.current[prevIndex]?.scrollIntoView({ block: 'nearest' });
              return;
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              event.stopPropagation();
              const chosen = flavors[Math.min(flavorPickerIndex, flavors.length - 1)] || flavors[0];
              const req = flavorPickerRequest;
              setFlavorPickerRequest(null);
              addToCart(req.product, req.unitId, req.scannedBarcode, chosen.name);
              window.requestAnimationFrame(() => focusBarcodeInput());
              return;
            }
            if (/^[1-9]$/.test(event.key)) {
              const quickIndex = Number(event.key) - 1;
              if (quickIndex >= 0 && quickIndex < flavors.length) {
                event.preventDefault();
                event.stopPropagation();
                const chosen = flavors[quickIndex];
                const req = flavorPickerRequest;
                setFlavorPickerRequest(null);
                addToCart(req.product, req.unitId, req.scannedBarcode, chosen.name);
                window.requestAnimationFrame(() => focusBarcodeInput());
              }
            }
          }}
        >
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className="relative w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-slate-200/80"
          >
            {/* Floating Close Button */}
            <button
              type="button"
              onClick={() => {
                setFlavorPickerRequest(null);
                window.requestAnimationFrame(() => focusBarcodeInput());
              }}
              className="absolute end-3.5 top-3.5 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-900"
              aria-label={isRtl ? 'إغلاق' : 'Close'}
            >
              <X className="h-4 w-4" />
            </button>

            {/* Visual Hero: Centered Product Photo + Name */}
            <div className="flex flex-col items-center px-6 pb-4 pt-6 text-center">
              {(flavorPickerRequest.product.imagePath || flavorPickerRequest.product.imageData) && (
                <div className="mb-3 flex h-28 w-28 items-center justify-center overflow-hidden bg-white">
                  <ProductImage
                    imagePath={flavorPickerRequest.product.imagePath}
                    imageData={flavorPickerRequest.product.imageData}
                    alt={flavorPickerRequest.product.name}
                    className="h-full w-full object-contain"
                  />
                </div>
              )}
              {flavorPickerRequest.product.category && (
                <span className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {flavorPickerRequest.product.category}
                </span>
              )}
              <h3 className="text-lg font-extrabold leading-tight text-slate-900">
                {isRtl && flavorPickerRequest.product.nameAr
                  ? flavorPickerRequest.product.nameAr
                  : flavorPickerRequest.product.name}
              </h3>
              {!isRtl && flavorPickerRequest.product.nameAr && (
                <p className="mt-0.5 text-sm font-medium text-slate-500 font-arabic" dir="rtl">
                  {flavorPickerRequest.product.nameAr}
                </p>
              )}
            </div>

            {/* Large Centered Touch Tiles */}
            <div className="max-h-[48vh] overflow-y-auto border-t border-slate-100 bg-slate-50/70 p-4">
              <div
                className={`grid gap-2.5 ${
                  (flavorPickerRequest.product.flavors || []).length === 1
                    ? 'grid-cols-1'
                    : (flavorPickerRequest.product.flavors || []).length === 2 ||
                        (flavorPickerRequest.product.flavors || []).length === 4
                      ? 'grid-cols-2'
                      : 'grid-cols-3'
                }`}
              >
                {(flavorPickerRequest.product.flavors || []).map((flavor, idx) => {
                  const isSelected = idx === flavorPickerIndex;
                  const hasCustomPrice =
                    flavor.price !== null &&
                    flavor.price !== undefined &&
                    Number.isFinite(flavor.price);
                  const rawPrice = hasCustomPrice
                    ? (flavor.price as number)
                    : flavorPickerRequest.product.retailPrice;
                  const displayPrice = resolvePlatformUnitPrice(
                    flavorPickerRequest.product,
                    rawPrice,
                    selectedDeliveryPlatform
                  );
                  return (
                    <button
                      key={flavor.name}
                      ref={(el) => {
                        flavorButtonRefs.current[idx] = el;
                      }}
                      type="button"
                      onMouseEnter={() => setFlavorPickerIndex(idx)}
                      onFocus={() => setFlavorPickerIndex(idx)}
                      onClick={() => {
                        const req = flavorPickerRequest;
                        setFlavorPickerRequest(null);
                        addToCart(req.product, req.unitId, req.scannedBarcode, flavor.name);
                        window.requestAnimationFrame(() => focusBarcodeInput());
                      }}
                      className={`flex min-h-[82px] flex-col items-center justify-center gap-1 rounded-2xl border px-3 py-3 text-center transition-all active:scale-[0.97] focus:outline-none ${
                        isSelected
                          ? 'border-slate-900 bg-slate-900 text-white shadow-lg'
                          : 'border-slate-200 bg-white text-slate-900 shadow-2xs hover:border-slate-400'
                      }`}
                    >
                      <span className="text-sm font-bold leading-snug">
                        {flavor.name}
                      </span>
                      <span
                        className={`font-mono text-base sm:text-lg font-extrabold tabular-nums leading-tight ${
                          isSelected ? 'text-emerald-300' : 'text-blue-700'
                        }`}
                      >
                        {c} {displayPrice.toFixed(settings.decimalPoints ?? 2)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {isKotPreviewOpen && (
        <div
          className="fixed inset-0 z-[70] flex flex-col bg-slate-900/80 p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="kot-preview-title"
        >
          <header className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 rounded-t-xl border border-slate-200 bg-white px-4 py-3">
            <h2 id="kot-preview-title" className="text-sm font-bold text-slate-900">
              {isRtl ? 'معاينة KOT' : 'KOT Preview'}
            </h2>
            <button
              type="button"
              onClick={() => setIsKotPreviewOpen(false)}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label={isRtl ? 'إغلاق المعاينة' : 'Close preview'}
            >
              <X className="h-4 w-4" />
            </button>
          </header>
          <main className="min-h-0 flex-1 overflow-auto bg-slate-200/80 py-4">
            <div className="kot-print-preview-paper mx-auto w-fit max-w-full bg-white text-black shadow-xl">
              {kotPrintArea}
            </div>
          </main>
          <footer className="mx-auto flex w-full max-w-4xl justify-end gap-2 rounded-b-xl border border-slate-200 bg-white px-4 py-3">
            <button
              type="button"
              onClick={() => setIsKotPreviewOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {isRtl ? 'رجوع' : 'Back'}
            </button>
            <button
              type="button"
              onClick={() => void handlePrintKot()}
              disabled={isPrintingKot}
              className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" />
              {isRtl ? 'طباعة KOT' : 'Print KOT'}
            </button>
          </footer>
        </div>
      )}

      {/* ======================================================== */}
      {/* 3. WRONG BARCODE DIALOG MODAL (LOCKS SCANNER UNTIL DISMISSED) */}
      {/* ======================================================== */}
      {wrongBarcodeModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wrong-barcode-title"
        >
          <div className="w-full max-w-sm overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center gap-2.5 bg-red-600 px-4 py-3 text-white">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h3 id="wrong-barcode-title" className="text-sm font-bold">
                {isRtl ? 'الصنف غير متوفر' : 'Product Not Available'}
              </h3>
            </div>
            <div className="space-y-3 p-4">
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-center">
                <div className="text-[10px] font-semibold text-red-700">
                  {isRtl ? 'الباركود' : 'Barcode'}
                </div>
                <div className="font-mono text-base font-bold text-red-950">
                  {wrongBarcodeModal.barcode}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                {onAddProduct && (
                  <button
                    type="button"
                    onClick={addProductFromWrongBarcode}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {isRtl ? 'إضافة منتج' : 'Add Product'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={dismissWrongBarcode}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50"
                  aria-label={isRtl ? 'إغلاق' : 'Close'}
                >
                  <X className="h-3.5 w-3.5" />
                  {isRtl ? 'إغلاق' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 4. PRODUCT CATALOG MODAL (USED IN STANDARD POS MODE)   */}
      {/* ======================================================== */}
      {!isRpos && isCatalogOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="catalog-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full h-[88vh] min-h-0 flex flex-col overflow-hidden shadow-2xl">
            {/* Catalog Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0 bg-slate-50">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
                  <LayoutGrid className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="catalog-modal-title" className="text-base font-bold text-slate-900">
                    {isRtl ? 'كتالوج المنتجات' : 'Product Catalogue'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isRtl ? 'انقر على أي منتج لإضافته إلى الفاتورة النشطة. اضغط Esc للإغلاق.' : 'Click any item to add it to the active invoice ticket. Press Esc to close.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsCatalogOpen(false);
                  focusBarcodeInput();
                }}
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg transition-colors"
                aria-label="Close catalog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search & Category Filter */}
            <div className="p-4 border-b border-slate-200 bg-white space-y-3 shrink-0">
              <div className="relative">
                <Search className={`w-4 h-4 text-slate-400 absolute ${isRtl ? 'right-3.5' : 'left-3.5'} top-1/2 -translate-y-1/2`} />
                <input
                  type="text"
                  ref={catalogSearchInputRef}
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        const selected = paginatedCatalogProducts.find(
                          (product) => product.id === highlightedCatalogProductId
                        ) || paginatedCatalogProducts[0];
                        if (selected && (settings.allowNegativeStock || selected.stock > 0)) {
                          addToCart(selected);
                        }
                      }
                      return;
                    }

                    if (paginatedCatalogProducts.length === 0) return;
                    event.preventDefault();
                    const selectedIndex = paginatedCatalogProducts.findIndex(
                      (product) => product.id === highlightedCatalogProductId
                    );
                    const nextIndex = Math.max(
                      0,
                      Math.min(
                        paginatedCatalogProducts.length - 1,
                        (selectedIndex < 0 ? 0 : selectedIndex) + (event.key === 'ArrowDown' ? 1 : -1)
                      )
                    );
                    setHighlightedCatalogProductId(paginatedCatalogProducts[nextIndex].id);
                  }}
                  placeholder={isRtl ? 'البحث بالاسم العربي أو الإنجليزي، الرمز أو الباركود...' : 'Search products by English or Arabic name, SKU, or Barcode...'}
                  className={`w-full ${isRtl ? 'pr-10 pl-4' : 'pl-10 pr-4'} py-2.5 text-xs sm:text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-blue-700`}
                />
              </div>

              <div className="flex items-center gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-1">
                  {catalogCategoryFilters.map((cat) => {
                  const active = catalogCategory === cat;
                  const catLabel =
                    cat === 'All'
                      ? (isRtl ? 'الكل' : 'All Items')
                      : cat === 'Beverages'
                      ? (isRtl ? 'مشروبات' : cat)
                      : cat === 'Bakery & Pantry'
                      ? (isRtl ? 'مخبوزات وتموين' : cat)
                      : cat === 'Snacks'
                      ? (isRtl ? 'وجبات خفيفة' : cat)
                      : cat === 'Household'
                      ? (isRtl ? 'منزليات' : cat)
                      : cat === 'Stationery'
                      ? (isRtl ? 'قرطاسية' : cat)
                      : cat;

                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCatalogCategory(cat)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-blue-700 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                        }`}
                      >
                        {catLabel}
                      </button>
                    );
                  })}
                </div>
                <div className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                  <button
                    type="button"
                    aria-label={isRtl ? 'عرض شبكي' : 'Grid view'}
                    aria-pressed={catalogView === 'grid'}
                    title={isRtl ? 'عرض شبكي' : 'Grid view'}
                    onClick={() => setCatalogView('grid')}
                    className={`rounded-md p-1.5 ${catalogView === 'grid' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={isRtl ? 'عرض قائمة' : 'List view'}
                    aria-pressed={catalogView === 'list'}
                    title={isRtl ? 'عرض قائمة' : 'List view'}
                    onClick={() => setCatalogView('list')}
                    className={`rounded-md p-1.5 ${catalogView === 'list' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    <List className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Product Catalogue */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 bg-slate-50">
              {paginatedCatalogProducts.length === 0 ? (
                <div className="h-48 flex flex-col items-center justify-center text-center text-slate-500">
                  <p className="text-sm font-semibold">{isRtl ? 'لا توجد منتجات مطابقة' : 'No matching products found'}</p>
                  <p className="text-xs mt-1">{isRtl ? 'حاول تعديل مصطلح البحث أو اختيار تصنيف آخر.' : 'Try adjusting your search query or category filter.'}</p>
                </div>
              ) : (
                <div
                  className={catalogView === 'grid' ? 'grid gap-3' : 'flex flex-col gap-2'}
                  style={catalogView === 'grid' ? productCardGridStyle : undefined}
                >
                  {paginatedCatalogProducts.map((prod) => {
                    const isOut = !settings.allowNegativeStock && prod.stock <= 0;
                    const inCartCount =
                      cart.find((ci) => ci.product.id === prod.id)?.quantity || 0;
                    const isHighlighted = highlightedCatalogId === prod.id;

                    return (
                      <button
                        key={prod.id}
                        type="button"
                        disabled={isOut}
                        onMouseEnter={() => setHighlightedCatalogProductId(prod.id)}
                        onClick={() => addToCart(prod)}
                        className={`text-left rounded-xl border transition-all ${
                          catalogView === 'grid'
                            ? 'flex flex-col justify-between p-3.5'
                            : 'flex w-full items-center gap-4 px-4 py-3'
                        } ${
                          isHighlighted
                            ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-200 shadow-sm'
                            : ''
                        } ${
                          isOut
                            ? 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                            : isHighlighted
                              ? ''
                              : 'bg-white border-slate-200 hover:border-blue-600 hover:shadow-sm active:scale-[0.98]'
                        }`}
                        style={catalogView === 'grid'
                          ? {
                            width: '100%',
                            maxWidth: `${productCardWidthIn}in`,
                            height: `${productCardHeightIn}in`,
                          }
                          : undefined}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-1.5">
                            <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                              {isRtl && prod.nameAr ? prod.nameAr : prod.name}
                            </h4>
                            {inCartCount > 0 && (
                              <span className="font-mono text-xs font-bold bg-blue-600 text-white px-1.5 py-0.5 rounded shrink-0">
                                ×{inCartCount}
                              </span>
                            )}
                          </div>
                          {isRtl && prod.name && (
                            <div className="text-[11px] text-slate-500 font-normal mt-0.5 truncate">
                              {prod.name}
                            </div>
                          )}
                          {!isRtl && prod.nameAr && (
                            <div
                              className="text-[11px] text-blue-800 font-semibold mt-1 truncate"
                              dir="rtl"
                            >
                              {prod.nameAr}
                            </div>
                          )}
                          <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-slate-500 font-mono">
                            <span>{prod.sku}</span>
                            <span>·</span>
                            <span>{isRtl ? `المخزون: ${prod.stock} ${prod.unit}` : `Stock: ${prod.stock} ${prod.unit}`}</span>
                          </div>
                        </div>

                        <div className={`flex shrink-0 items-center justify-between ${
                          catalogView === 'grid'
                            ? 'mt-3 border-t border-slate-100 pt-2'
                            : 'min-w-[120px] gap-3'
                        }`}>
                          <span className="text-[10px] text-slate-400 truncate max-w-[80px]">
                            {prod.category}
                          </span>
                          <span className="font-mono text-xs font-black text-slate-900 tabular-nums">
                            {c} {prod.retailPrice.toFixed(2)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer with Catalog Pagination & Close Button */}
            <div className="px-5 py-3 border-t border-slate-200 bg-white flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>
                  {isRtl ? (
                    <>
                      عرض <strong className="text-slate-900">
                        {Math.min((catalogPage - 1) * CATALOG_PAGE_SIZE + 1, catalogFilteredProducts.length)}
                      </strong> إلى <strong className="text-slate-900">
                        {Math.min(catalogPage * CATALOG_PAGE_SIZE, catalogFilteredProducts.length)}
                      </strong> من أصل <strong className="text-slate-900">{catalogFilteredProducts.length}</strong> صنف
                    </>
                  ) : (
                    <>
                      Showing <strong className="text-slate-900">
                        {Math.min((catalogPage - 1) * CATALOG_PAGE_SIZE + 1, catalogFilteredProducts.length)}
                      </strong> to <strong className="text-slate-900">
                        {Math.min(catalogPage * CATALOG_PAGE_SIZE, catalogFilteredProducts.length)}
                      </strong> of <strong className="text-slate-900">{catalogFilteredProducts.length}</strong> items
                    </>
                  )}
                </span>

                {totalCatalogPages > 1 && (
                  <div className="flex items-center gap-1 mx-2">
                    <button
                      type="button"
                      disabled={catalogPage <= 1}
                      onClick={() => setCatalogPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 bg-slate-100 border border-slate-200 hover:bg-slate-200 disabled:opacity-40 rounded text-slate-700 text-xs font-semibold"
                    >
                      {isRtl ? 'السابق' : 'Prev'}
                    </button>
                    <span className="px-2 py-0.5 bg-slate-50 font-mono text-xs font-bold text-slate-800">
                      {catalogPage} / {totalCatalogPages}
                    </span>
                    <button
                      type="button"
                      disabled={catalogPage >= totalCatalogPages}
                      onClick={() => setCatalogPage((p) => Math.min(totalCatalogPages, p + 1))}
                      className="px-2.5 py-1 bg-slate-100 border border-slate-200 hover:bg-slate-200 disabled:opacity-40 rounded text-slate-700 text-xs font-semibold"
                    >
                      {isRtl ? 'التالي' : 'Next'}
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsCatalogOpen(false);
                  focusBarcodeInput();
                }}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors"
              >
                {isRtl ? 'إغلاق الكتالوج (Esc)' : 'Close Catalog (Esc)'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
