import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronDown, ClipboardList, Edit2, FileText, History, Loader2, Plus, Printer, RotateCcw, Save, Search, Settings, Trash2, X } from 'lucide-react';
import type {
  CreateSalesOrderInput,
  CreateSalesQuotationInput,
  Customer,
  Product,
  PurchaseEntry,
  QuotationExtraSection,
  Sale,
  SalesOrder,
  SalesQuotation,
  StoreSettings,
} from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { calculateSalesTax, getTaxExcludedUnitPrice } from '../utils/salesTax';
import { getSaleBalanceDue } from '../utils/saleBalances';
import { shouldAutoFocusForDesktop } from '../utils/focusBehavior';
import { matchesSearchTerms, tokenizeSearchTerms } from '../utils/searchTerms';
import { ERP_INVOICE_PREFERENCES_KEY } from '../utils/erpInvoiceDefaults';
import { formatWarrantyDuration } from '../utils/warranty';
import { formatUnitConversionDetail } from '../utils/unitConversion';
import { formatVoucherNumber, resolveVoucherNumberRule } from '../utils/voucherNumbering';
import { getPrintDocumentFormat } from '../printTemplates/catalog';
import { createVoucherTemplateJob, printTemplateJob } from '../printTemplates/render';
import { AppDateInput } from './AppDateInput';
import { CustomerFormModal } from './CustomerFormModal';
import { QuotationDetailsModal } from './QuotationDetailsModal';
import { QuotationHistoryModal } from './QuotationHistoryModal';
import { QuotationSummaryModal } from './QuotationSummaryModal';
import {
  createEmptyErpRow,
  ensureErpRowCapacity,
  ERP_SALES_INITIAL_ROW_COUNT,
  type ErpSaleRow,
  type ErpTicketTab,
} from '../utils/erpTickets';
import {
  CUSTOMER_DISPLAY_CHANNEL,
  getScreenSaverConfigFromSettings,
  type CustomerDisplayMessage,
} from '../utils/customerDisplay';

interface ErpSalesViewProps {
  products: Product[];
  customers: Customer[];
  sales: Sale[];
  salesDrafts?: Sale[];
  purchases: PurchaseEntry[];
  settings: StoreSettings;
  ticket: ErpTicketTab;
  onUpdateTicket: (updater: (current: ErpTicketTab) => ErpTicketTab) => void;
  onClearTicket: () => void;
  onCompleteTicket: () => void;
  onLoadDraft?: (draft: Sale) => void;
  onNavigateInvoice?: (sale: Sale) => void;
  onOpenSalesHistory?: () => void;
  readOnlyInvoiceId?: number | null;
  onReadOnlyInvoiceChange?: (saleId: number | null) => void;
  canEditInvoice?: boolean;
  onDeleteDraft?: (saleId: number) => Promise<void>;
  onSaleCompleted: (sale: Sale, queuedOffline: boolean) => void;
  onInvoiceTypeChange?: (type: 'B2B' | 'B2C') => void;
  onCustomerCreated?: (customer: Customer) => void;
  onEditProduct?: (product: Product) => void;
  onOpenPrintSettings?: () => void;
  onOpenCustomerLedger?: (customerId: number) => void;
  salesOrders?: SalesOrder[];
  onOpenSalesOrders?: () => void;
  onOpenSalesQuotations?: () => void;
  onOpenSalesReturn?: () => void;
  onConvertSalesOrder?: (orderId: number) => Promise<{ order: SalesOrder; sale: Sale }>;
  documentMode?: 'sale' | 'sales-order' | 'sales-quotation';
  cashierName?: string;
  onSaveSalesOrder?: (input: CreateSalesOrderInput, editingOrderId?: number) => Promise<SalesOrder>;
  onDeleteSalesOrder?: (orderId: number) => Promise<void>;
  onLoadSalesOrdersToSales?: (orders: SalesOrder[]) => void;
  onSalesOrdersInvoiced?: (orderIds: number[], sale: Sale) => void;
  salesQuotations?: SalesQuotation[];
  onSaveSalesQuotation?: (input: CreateSalesQuotationInput, editingQuotationId?: number) => Promise<SalesQuotation>;
  onDeleteSalesQuotation?: (quotationId: number) => Promise<void>;
  onLoadSalesQuotationsToSales?: (quotations: SalesQuotation[]) => void;
  onConvertSalesQuotationToOrder?: (quotationId: number) => Promise<{ quotation: SalesQuotation; order: SalesOrder }>;
  onSalesQuotationsInvoiced?: (quotationIds: number[], sale: Sale) => void;
}

type GridField = 'barcode' | 'productSearch' | 'quantity' | 'unit' | 'unitPrice';
type ErpPaymentMethod = 'Cash' | 'Card' | 'Credit';
type ErpInvoiceColumn =
  | 'number'
  | 'barcode'
  | 'itemName'
  | 'arabicName'
  | 'quantity'
  | 'unit'
  | 'itemCost'
  | 'rate'
  | 'subtotal'
  | 'taxRate'
  | 'tax'
  | 'stock'
  | 'total'
  | 'delete';

const EMPTY_PRODUCT_MATCHES: Product[] = [];

interface ErpInvoicePreferences {
  autoIncrementQuantity: boolean;
  barcodeScanningMode: boolean;
  itemRateIncludesTax: boolean;
  defaultCustomerId: number | null;
  defaultPaymentMethod: ErpPaymentMethod;
  itemHistoryPopup: boolean;
  allowInvoiceDateEdit: boolean;
  visibleColumns: ErpInvoiceColumn[];
  editableColumns: ErpInvoiceColumn[];
  columnOrder: ErpInvoiceColumn[];
  columnWidths: Record<ErpInvoiceColumn, number>;
}

const ERP_INVOICE_COLUMNS: ErpInvoiceColumn[] = [
  'number',
  'barcode',
  'itemName',
  'arabicName',
  'quantity',
  'unit',
  'itemCost',
  'rate',
  'subtotal',
  'taxRate',
  'tax',
  'stock',
  'total',
  'delete',
];
const ERP_MIN_COLUMN_WIDTH = 48;
const ERP_MAX_COLUMN_WIDTH = 640;
const ERP_DEFAULT_COLUMN_WIDTHS: Record<ErpInvoiceColumn, number> = {
  number: 48,
  barcode: 112,
  itemName: 256,
  arabicName: 224,
  quantity: 72,
  unit: 72,
  itemCost: 80,
  rate: 80,
  subtotal: 88,
  taxRate: 56,
  tax: 72,
  stock: 80,
  total: 96,
  delete: 48,
};
const ERP_EDITABLE_COLUMNS: ErpInvoiceColumn[] = [
  'barcode',
  'itemName',
  'quantity',
  'unit',
  'rate',
];
const ERP_COLUMN_GRID_FIELDS: Partial<Record<ErpInvoiceColumn, GridField>> = {
  barcode: 'barcode',
  itemName: 'productSearch',
  quantity: 'quantity',
  unit: 'unit',
  rate: 'unitPrice',
};
const ERP_COLUMN_LABELS: Record<ErpInvoiceColumn, { en: string; ar: string }> = {
  number: { en: 'Sl', ar: 'رقم' },
  barcode: { en: 'Barcode', ar: 'الباركود' },
  itemName: { en: 'Item Name', ar: 'اسم الصنف' },
  arabicName: { en: 'Arabic Name', ar: 'اسم الصنف بالعربية' },
  quantity: { en: 'Qty', ar: 'الكمية' },
  unit: { en: 'Unit', ar: 'الوحدة' },
  itemCost: { en: 'Item Cost', ar: 'تكلفة الصنف' },
  rate: { en: 'Rate', ar: 'السعر' },
  subtotal: { en: 'Subtotal', ar: 'الفرعي' },
  taxRate: { en: 'Tax %', ar: 'ض%' },
  tax: { en: 'Tax', ar: 'الضريبة' },
  stock: { en: 'Stock', ar: 'المخزون' },
  total: { en: 'Total', ar: 'الإجمالي' },
  delete: { en: 'Del', ar: 'حذف' },
};

const convertErpUnitPriceTaxMode = (
  price: number,
  taxRate: number,
  source: 'inclusive' | 'exclusive',
  target: 'inclusive' | 'exclusive'
): number => {
  if (!Number.isFinite(price) || source === target) return price;
  return source === 'inclusive'
    ? getTaxExcludedUnitPrice(price, 1, 'inclusive', taxRate)
    : calculateSalesTax([{ amount: price, taxRate }], 0, 'exclusive').total;
};

const formatErpUnitRate = (price: number, decimalPlaces: number): string =>
  Number.isFinite(price) ? price.toFixed(decimalPlaces) : String(price);

const normalizeErpColumnWidths = (value: unknown): Record<ErpInvoiceColumn, number> => {
  const widths = { ...ERP_DEFAULT_COLUMN_WIDTHS };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return widths;
  const savedWidths = value as Record<string, unknown>;
  for (const column of ERP_INVOICE_COLUMNS) {
    const width = savedWidths[column];
    if (typeof width === 'number' && Number.isFinite(width)) {
      widths[column] = Math.round(Math.max(ERP_MIN_COLUMN_WIDTH, Math.min(ERP_MAX_COLUMN_WIDTH, width)));
    }
  }
  return widths;
};

const createDefaultErpInvoicePreferences = (
  allowInvoiceDateEdit = false,
  itemRateIncludesTax = true
): ErpInvoicePreferences => ({
  autoIncrementQuantity: true,
  barcodeScanningMode: false,
  itemRateIncludesTax,
  defaultCustomerId: null,
  defaultPaymentMethod: 'Cash',
  itemHistoryPopup: false,
  allowInvoiceDateEdit,
  visibleColumns: [...ERP_INVOICE_COLUMNS],
  editableColumns: [...ERP_EDITABLE_COLUMNS],
  columnOrder: [...ERP_INVOICE_COLUMNS],
  columnWidths: { ...ERP_DEFAULT_COLUMN_WIDTHS },
});

const loadErpInvoicePreferences = (
  allowInvoiceDateEdit: boolean,
  defaultItemRateIncludesTax: boolean
): {
  preferences: ErpInvoicePreferences;
  error: string | null;
  hasSaved: boolean;
  hasSavedItemRateIncludesTax: boolean;
} => {
  try {
    const raw = localStorage.getItem(ERP_INVOICE_PREFERENCES_KEY);
    if (!raw) {
      return {
        preferences: createDefaultErpInvoicePreferences(
          allowInvoiceDateEdit,
          defaultItemRateIncludesTax
        ),
        error: null,
        hasSaved: false,
        hasSavedItemRateIncludesTax: false,
      };
    }

    const saved: unknown = JSON.parse(raw);
    if (typeof saved !== 'object' || saved === null) {
      throw new Error('Saved ERP invoice preferences are invalid.');
    }
    const value = saved as Partial<ErpInvoicePreferences>;
    const savedVisible = Array.isArray(value.visibleColumns) ? value.visibleColumns : null;
    const hasOldColumnPreferences = !Array.isArray(value.columnOrder);
    const savedColumns = savedVisible
      ? ERP_INVOICE_COLUMNS.filter(
          (column) =>
            savedVisible.includes(column) ||
            (hasOldColumnPreferences && (column === 'number' || column === 'delete'))
        )
      : [...ERP_INVOICE_COLUMNS];
    const savedEditable = Array.isArray(value.editableColumns)
      ? ERP_EDITABLE_COLUMNS.filter((column) => value.editableColumns?.includes(column))
      : [...ERP_EDITABLE_COLUMNS];
    const savedOrder = Array.isArray(value.columnOrder)
      ? value.columnOrder.filter(
          (column): column is ErpInvoiceColumn =>
            typeof column === 'string' &&
            ERP_INVOICE_COLUMNS.includes(column as ErpInvoiceColumn)
        )
      : [...ERP_INVOICE_COLUMNS];
    const columnOrder = [
      ...savedOrder,
      ...ERP_INVOICE_COLUMNS.filter((column) => !savedOrder.includes(column)),
    ];
    const columnWidths = normalizeErpColumnWidths(value.columnWidths);
    return {
      preferences: {
        autoIncrementQuantity:
          typeof value.autoIncrementQuantity === 'boolean' ? value.autoIncrementQuantity : true,
        barcodeScanningMode:
          typeof value.barcodeScanningMode === 'boolean' ? value.barcodeScanningMode : false,
        itemRateIncludesTax:
          typeof value.itemRateIncludesTax === 'boolean'
            ? value.itemRateIncludesTax
            : defaultItemRateIncludesTax,
        defaultCustomerId:
          typeof value.defaultCustomerId === 'number' && Number.isFinite(value.defaultCustomerId)
            ? value.defaultCustomerId
            : null,
        defaultPaymentMethod:
          value.defaultPaymentMethod === 'Card' || value.defaultPaymentMethod === 'Credit'
            ? value.defaultPaymentMethod
            : 'Cash',
        itemHistoryPopup: value.itemHistoryPopup === true,
        allowInvoiceDateEdit:
          typeof value.allowInvoiceDateEdit === 'boolean'
            ? value.allowInvoiceDateEdit
            : allowInvoiceDateEdit,
        visibleColumns: savedColumns.length > 0 ? savedColumns : [...ERP_INVOICE_COLUMNS],
        editableColumns: savedEditable,
        columnOrder,
        columnWidths,
      },
      error: null,
      hasSaved: true,
      hasSavedItemRateIncludesTax: typeof value.itemRateIncludesTax === 'boolean',
    };
  } catch (error) {
    return {
      preferences: createDefaultErpInvoicePreferences(
        allowInvoiceDateEdit,
        defaultItemRateIncludesTax
      ),
      error: error instanceof Error ? error.message : 'Could not load ERP invoice preferences.',
      hasSaved: false,
      hasSavedItemRateIncludesTax: false,
    };
  }
};

export const ErpSalesView: React.FC<ErpSalesViewProps> = ({
  products,
  customers,
  sales,
  salesDrafts = [],
  purchases,
  settings,
  ticket,
  onUpdateTicket,
  onClearTicket,
  onCompleteTicket,
  onLoadDraft,
  onNavigateInvoice,
  onOpenSalesHistory,
  readOnlyInvoiceId = null,
  onReadOnlyInvoiceChange,
  canEditInvoice = false,
  onDeleteDraft,
  onSaleCompleted,
  onInvoiceTypeChange,
  onCustomerCreated,
  onEditProduct,
  onOpenPrintSettings,
  onOpenCustomerLedger,
  salesOrders = [],
  onOpenSalesOrders,
  onOpenSalesQuotations,
  onOpenSalesReturn,
  onConvertSalesOrder,
  documentMode = 'sale',
  cashierName = 'System',
  onSaveSalesOrder,
  onDeleteSalesOrder,
  onLoadSalesOrdersToSales,
  onSalesOrdersInvoiced,
  salesQuotations = [],
  onSaveSalesQuotation,
  onDeleteSalesQuotation,
  onLoadSalesQuotationsToSales,
  onConvertSalesQuotationToOrder,
  onSalesQuotationsInvoiced,
}) => {
  const isSalesOrderMode = documentMode === 'sales-order';
  const isSalesQuotationMode = documentMode === 'sales-quotation';
  const isNonSaleDocumentMode = isSalesOrderMode || isSalesQuotationMode;
  const { isRtl } = useLanguage();
  const currency = settings.currencySymbol || 'SAR';
  const decimalPlaces = settings.decimalPoints ?? 2;
  const rateDecimalPlaces = Number.isFinite(decimalPlaces)
    ? Math.max(0, Math.min(20, Math.trunc(decimalPlaces)))
    : 2;
  const rateStep = 1 / (10 ** rateDecimalPlaces);

  const {
    customerId,
    invoiceDate,
    paymentMethod,
    discountType,
    discountValue,
    cashTendered,
    notes,
    rows,
    nextRowId,
  } = ticket;

  const setCustomerId = (nextCustomerId: number | null) => {
    onUpdateTicket((current) => ({ ...current, customerId: nextCustomerId }));
  };
  const setInvoiceDate = (nextDate: string) => {
    onUpdateTicket((current) => ({ ...current, invoiceDate: nextDate }));
  };
  const setPaymentMethod = (nextMethod: ErpPaymentMethod) => {
    onUpdateTicket((current) => ({ ...current, paymentMethod: nextMethod }));
  };
  const setDiscountType = (nextType: 'fixed' | 'percent') => {
    onUpdateTicket((current) => ({ ...current, discountType: nextType }));
  };
  const setDiscountValue = (nextValue: string) => {
    onUpdateTicket((current) => ({ ...current, discountValue: nextValue }));
  };
  const setCashTendered = (nextCash: string) => {
    onUpdateTicket((current) => ({ ...current, cashTendered: nextCash }));
  };
  const employeeName = ticket.employeeName || '';
  const setEmployeeName = (nextEmployee: string) => {
    onUpdateTicket((current) => ({ ...current, employeeName: nextEmployee }));
  };
  const setNotes = (nextNotes: string) => {
    onUpdateTicket((current) => ({ ...current, notes: nextNotes }));
  };
  const setRows = (updater: (currentRows: ErpSaleRow[]) => ErpSaleRow[]) => {
    onUpdateTicket((current) => ({
      ...current,
      ...ensureErpRowCapacity(updater(current.rows), current.nextRowId),
    }));
  };

  const [customerSearch, setCustomerSearch] = useState('');
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [columnEditorOpen, setColumnEditorOpen] = useState(false);
  const [additionalInfoRowId, setAdditionalInfoRowId] = useState<number | null>(null);
  const [additionalInfoDescription, setAdditionalInfoDescription] = useState('');
  const [additionalInfoSerialNumber, setAdditionalInfoSerialNumber] = useState('');
  const [productSummaryDismissedRowId, setProductSummaryDismissedRowId] = useState<number | null>(null);
  const [productSearchOpenRowId, setProductSearchOpenRowId] = useState<number | null>(null);
  const [activeRowId, setActiveRowId] = useState<number | null>(ticket.rows[0]?.id ?? null);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingAsDraft, setSavingAsDraft] = useState(false);
  const [saveConfirmationOpen, setSaveConfirmationOpen] = useState(false);
  const invoiceNumberRequestsRef = useRef(new Map<string, Promise<string>>());
  const activeTicketIdRef = useRef(ticket.id);
  activeTicketIdRef.current = ticket.id;
  const ticketRef = useRef(ticket);
  ticketRef.current = ticket;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const productSearchBlurTimeoutRef = useRef<number | null>(null);
  const [draftsModalOpen, setDraftsModalOpen] = useState(false);
  const [draftsSearch, setDraftsSearch] = useState('');
  const [pendingOrdersModalOpen, setPendingOrdersModalOpen] = useState(false);
  const [pendingOrdersSearch, setPendingOrdersSearch] = useState('');
  const [selectedPendingOrderIds, setSelectedPendingOrderIds] = useState<number[]>([]);
  const [salesOrderSavedNotice, setSalesOrderSavedNotice] = useState<string | null>(null);
  const [quotationHeader, setQuotationHeader] = useState('Sales Quotation');
  const [validUntilDate, setValidUntilDate] = useState('');
  const [quotationsModalOpen, setQuotationsModalOpen] = useState(false);
  const [quotationsModalFilter, setQuotationsModalFilter] = useState<'pending' | 'past'>('pending');
  const [quotationsSearch, setQuotationsSearch] = useState('');
  const [salesQuotationSavedNotice, setSalesQuotationSavedNotice] = useState<string | null>(null);
  const [convertingQuotationId, setConvertingQuotationId] = useState<number | null>(null);
  const [quotationSummaryModalTarget, setQuotationSummaryModalTarget] = useState<SalesQuotation | null>(null);
  const [quotationHistoryModalOpen, setQuotationHistoryModalOpen] = useState(false);
  const [quotationExtraDetails, setQuotationExtraDetails] = useState<QuotationExtraSection[]>([]);
  const [quotationDetailsModalOpen, setQuotationDetailsModalOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const createMenuRef = useRef<HTMLDivElement | null>(null);
  const [printingSaleId, setPrintingSaleId] = useState<number | null>(null);
  const [deletingDraftId, setDeletingDraftId] = useState<number | null>(null);
  const [deletingPendingOrderId, setDeletingPendingOrderId] = useState<number | null>(null);
  const [preferenceLoad] = useState(() =>
    loadErpInvoicePreferences(
      settings.allowInvoiceDateEdit === true,
      settings.taxType === 'inclusive'
    )
  );
  const hasSavedInvoiceDatePreference = useRef(preferenceLoad.hasSaved);
  const hasSavedItemRateIncludesTaxPreference = useRef(
    preferenceLoad.hasSavedItemRateIncludesTax
  );
  const [invoicePreferences, setInvoicePreferences] = useState(preferenceLoad.preferences);
  const columnResizeRef = useRef<{
    column: ErpInvoiceColumn;
    pointerId: number;
    startX: number;
    startWidth: number;
    header: HTMLTableCellElement;
  } | null>(null);
  const [preferencesError, setPreferencesError] = useState<string | null>(preferenceLoad.error);
  const invoiceTaxType = invoicePreferences.itemRateIncludesTax ? 'inclusive' : 'exclusive';

  const ensureInvoiceNumber = useCallback((targetTicket: ErpTicketTab): Promise<string> => {
    if (targetTicket.invoiceNumber) return Promise.resolve(targetTicket.invoiceNumber);
    const existingRequest = invoiceNumberRequestsRef.current.get(targetTicket.id);
    if (existingRequest) return existingRequest;

    const request = (async () => {
      const response = await fetch('/api/invoice-numbers', { method: 'POST' });
      const responseText = await response.text();
      let payload: { invoiceNumber?: unknown; error?: string };
      try {
        payload = JSON.parse(responseText) as typeof payload;
      } catch {
        throw new Error('The server returned an invalid response while issuing an invoice number.');
      }
      if (!response.ok) {
        throw new Error(payload.error || `Failed to issue an invoice number (HTTP ${response.status}).`);
      }
      const invoiceNumber = payload.invoiceNumber;
      if (typeof invoiceNumber !== 'string' || !invoiceNumber) {
        throw new Error('The server returned an incomplete invoice number.');
      }
      onUpdateTicket((current) =>
        current.id === targetTicket.id &&
        !current.invoiceNumber &&
        current.rows.some((row) => row.productId !== null)
          ? { ...current, invoiceNumber }
          : current
      );
      return invoiceNumber;
    })().finally(() => {
      invoiceNumberRequestsRef.current.delete(targetTicket.id);
    });
    invoiceNumberRequestsRef.current.set(targetTicket.id, request);
    return request;
  }, [onUpdateTicket]);

  useEffect(() => {
    try {
      localStorage.setItem(ERP_INVOICE_PREFERENCES_KEY, JSON.stringify(invoicePreferences));
      setPreferencesError(null);
    } catch (error) {
      setPreferencesError(
        error instanceof Error ? error.message : 'Could not save ERP invoice preferences.'
      );
    }
  }, [invoicePreferences]);

  useEffect(() => {
    const allowInvoiceDateEdit = settings.allowInvoiceDateEdit;
    if (
      hasSavedInvoiceDatePreference.current ||
      typeof allowInvoiceDateEdit !== 'boolean'
    ) {
      return;
    }
    setInvoicePreferences((current) =>
      current.allowInvoiceDateEdit === allowInvoiceDateEdit
        ? current
        : { ...current, allowInvoiceDateEdit }
    );
  }, [settings.allowInvoiceDateEdit]);

  const draftSales = useMemo(
    () =>
      salesDrafts
        .filter((sale) => sale.appScreenMode !== 'flyerp')
        .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt)),
    [salesDrafts]
  );

  const filteredDraftSales = useMemo(() => {
    const query = draftsSearch.trim();
    if (!query) return draftSales;
    return draftSales.filter((draft) =>
      matchesSearchTerms(query, [
        draft.receiptNumber,
        draft.customerName,
        ...draft.items.flatMap((item) => [item.productName, item.nameAr, item.description]),
      ])
    );
  }, [draftSales, draftsSearch]);

  const formRef = useRef<HTMLFormElement | null>(null);
  const submitInvoiceRef = useRef<((asDraft: boolean, confirmed?: boolean) => Promise<void>) | null>(null);
  const cellRefs = useRef(
    new Map<number, Partial<Record<GridField, HTMLInputElement | HTMLSelectElement>>>()
  );

  const setCellRef = (
    rowId: number,
    field: GridField,
    el: HTMLInputElement | HTMLSelectElement | null
  ) => {
    const entry = cellRefs.current.get(rowId) || {};
    if (el) entry[field] = el;
    else delete entry[field];
    if (Object.keys(entry).length > 0) cellRefs.current.set(rowId, entry);
    else cellRefs.current.delete(rowId);
  };

  const productsById = useMemo(() => {
    const lookup = new Map<number, Product>();
    for (const product of products) {
      lookup.set(product.id, product);
    }
    return lookup;
  }, [products]);

  useEffect(() => {
    if (hasSavedItemRateIncludesTaxPreference.current) return;
    const itemRateIncludesTax = settings.taxType === 'inclusive';
    setInvoicePreferences((current) =>
      current.itemRateIncludesTax === itemRateIncludesTax
        ? current
        : { ...current, itemRateIncludesTax }
    );
  }, [settings.taxType]);

  useEffect(() => {
    if (ticket.editingSaleId !== undefined && readOnlyInvoiceId === ticket.editingSaleId) return;
    const targetTaxType = invoiceTaxType;
    if (ticket.rateIncludesTax === (targetTaxType === 'inclusive')) return;

    onUpdateTicket((current) => {
      if (current.id !== ticket.id) return current;
      const currentSourceTaxType =
        current.rateIncludesTax === undefined
          ? settings.taxType
          : current.rateIncludesTax
            ? 'inclusive'
            : 'exclusive';
      if (currentSourceTaxType === targetTaxType) {
        return { ...current, rateIncludesTax: targetTaxType === 'inclusive' };
      }
      return {
        ...current,
        rateIncludesTax: targetTaxType === 'inclusive',
        rows: current.rows.map((row) => {
          if (row.productId === null || !row.unitPrice.trim()) return row;
          const product = productsById.get(row.productId);
          if (!product) return row;
          const price = Number(row.unitPrice);
          const taxRate = product.taxRate ?? settings.taxRate;
          return {
            ...row,
            unitPrice: formatErpUnitRate(
              convertErpUnitPriceTaxMode(price, taxRate, currentSourceTaxType, targetTaxType),
              rateDecimalPlaces
            ),
          };
        }),
      };
    });
  }, [
    invoiceTaxType,
    onUpdateTicket,
    productsById,
    rateDecimalPlaces,
    readOnlyInvoiceId,
    settings.taxRate,
    settings.taxType,
    ticket.editingSaleId,
    ticket.id,
    ticket.rateIncludesTax,
  ]);

  const productsByBarcode = useMemo(() => {
    const lookup = new Map<string, { product: Product; unitId: string }>();
    const addBarcode = (barcode: string | undefined, product: Product, unitId: string) => {
      if (!barcode) return;
      const key = barcode.trim().toLocaleLowerCase();
      if (!key) return;
      if (!lookup.has(key)) lookup.set(key, { product, unitId });
    };

    for (const product of products) {
      addBarcode(product.barcode, product, '');
      for (const unit of product.multiUnits || []) {
        addBarcode(unit.barcode, product, unit.id);
      }
      for (const entry of product.additionalBarcodes || []) {
        addBarcode(entry.barcode, product, entry.unitId || '');
      }
    }

    return lookup;
  }, [products]);
  const productSearchIndex = useMemo(
    () =>
      products.map((product) => ({
        product,
        searchableText: tokenizeSearchTerms(
          [
            product.name,
            product.nameAr,
            product.sku,
            product.barcode,
            product.category,
            product.brand,
          ]
            .filter(Boolean)
            .join(' ')
        ).join(' '),
      })),
    [products]
  );
  const findProductMatches = useCallback((query: string) => {
    const queryTerms = tokenizeSearchTerms(query.trim());
    if (queryTerms.length === 0) return EMPTY_PRODUCT_MATCHES;

    const matches: Product[] = [];
    if (queryTerms.length === 1) {
      const term = queryTerms[0];
      for (const entry of productSearchIndex) {
        if (entry.searchableText.includes(term)) {
          matches.push(entry.product);
          if (matches.length === 15) break;
        }
      }
      return matches;
    }

    for (const entry of productSearchIndex) {
      if (queryTerms.every((queryTerm) => entry.searchableText.includes(queryTerm))) {
        matches.push(entry.product);
        if (matches.length === 15) break;
      }
    }
    return matches;
  }, [productSearchIndex]);
  const openSearchRow = useMemo(
    () =>
      productSearchOpenRowId === null
        ? undefined
        : rows.find((row) => row.id === productSearchOpenRowId && row.productId === null),
    [productSearchOpenRowId, rows]
  );
  const openRowMatchingProducts = useMemo(
    () => (openSearchRow ? findProductMatches(openSearchRow.productSearch) : EMPTY_PRODUCT_MATCHES),
    [findProductMatches, openSearchRow?.id, openSearchRow?.productSearch]
  );

  const focusCell = (rowId: number, field: GridField, select = true) => {
    window.requestAnimationFrame(() => {
      const rowCells = cellRefs.current.get(rowId);
      const requestedTarget = rowCells?.[field];
      const target =
        requestedTarget && !requestedTarget.disabled
          ? requestedTarget
          : invoicePreferences.columnOrder
              .filter(
                (column) =>
                  invoicePreferences.visibleColumns.includes(column) &&
                  invoicePreferences.editableColumns.includes(column)
              )
              .map((column) => ERP_COLUMN_GRID_FIELDS[column])
              .filter((candidate): candidate is GridField => candidate !== undefined)
              .map((candidate) => rowCells?.[candidate])
              .find((candidate) => candidate && !candidate.disabled);
      if (!target) return;
      target.focus();
      if (select && target instanceof HTMLInputElement) target.select();
    });
  };

  const handleGridArrowKeyDown = (
    event: React.KeyboardEvent<HTMLTableRowElement>,
    rowId: number
  ) => {
    if (
      (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    ) {
      return;
    }

    const cell = (event.target as HTMLElement).closest<HTMLElement>('[data-erp-grid-field]');
    const field = cell?.dataset.erpGridField as GridField | undefined;
    if (!field) return;

    const input = event.target instanceof HTMLInputElement ? event.target : null;
    if (input?.type === 'text') {
      const { selectionStart, selectionEnd, value } = input;
      const selectionCoversValue = selectionStart === 0 && selectionEnd === value.length;
      const caretAtEdge =
        selectionStart === selectionEnd &&
        (event.key === 'ArrowLeft' ? selectionStart === 0 : selectionEnd === value.length);
      if (!selectionCoversValue && !caretAtEdge) return;
    }

    const activeRow = rows.find((row) => row.id === rowId);
    const direction = (event.key === 'ArrowRight' ? 1 : -1) * (isRtl ? -1 : 1);
    if (
      field === 'productSearch' &&
      direction > 0 &&
      activeRow?.productId === null &&
      !activeRow.barcode.trim() &&
      !activeRow.productSearch.trim()
    ) {
      event.preventDefault();
      return;
    }

    const visibleFields = invoicePreferences.columnOrder
      .filter(
        (column) =>
          invoicePreferences.visibleColumns.includes(column) &&
          invoicePreferences.editableColumns.includes(column)
      )
      .map((column) => ERP_COLUMN_GRID_FIELDS[column])
      .filter((candidate): candidate is GridField => candidate !== undefined);
    const currentFieldIndex = visibleFields.indexOf(field);
    if (currentFieldIndex < 0 || visibleFields.length === 0) return;
    let targetRowIndex = rows.findIndex((row) => row.id === rowId);
    let targetFieldIndex = currentFieldIndex + direction;

    while (targetRowIndex >= 0 && targetRowIndex < rows.length) {
      if (targetFieldIndex < 0 || targetFieldIndex >= visibleFields.length) {
        targetRowIndex += direction;
        targetFieldIndex = direction > 0 ? 0 : visibleFields.length - 1;
        continue;
      }

      const targetField = visibleFields[targetFieldIndex];
      const target = cellRefs.current.get(rows[targetRowIndex].id)?.[targetField];
      if (target && !target.disabled) {
        event.preventDefault();
        focusCell(rows[targetRowIndex].id, targetField, false);
        return;
      }
      targetFieldIndex += direction;
    }
  };

  useEffect(() => {
    const isReadOnly =
      ticket.editingSaleId !== undefined && readOnlyInvoiceId === ticket.editingSaleId;
    if (isReadOnly) return;

    const firstEmptyRow = rows.find((row) => row.productId === null);
    if (!firstEmptyRow) return;

    const handleBlankGridClick = (event: PointerEvent | MouseEvent) => {
      const target = event.target;
      if (
        !(target instanceof Node) ||
        !formRef.current?.querySelector('[data-erp-invoice-grid]')?.contains(target)
      ) {
        return;
      }
      if (target instanceof Element && target.closest('thead')) return;
      if (target instanceof Element && target.closest('[data-erp-product-suggestions-for]')) return;

      const clickedRowEl =
        target instanceof Element ? target.closest<HTMLElement>('[data-erp-sale-row]') : null;
      const clickedSaleRowId = clickedRowEl ? Number(clickedRowEl.dataset.erpSaleRow) : NaN;
      const isPopulatedSaleRow = rows.some(
        (row) => row.id === clickedSaleRowId && row.productId !== null
      );
      if (isPopulatedSaleRow) return;

      const firstEmptyCells = cellRefs.current.get(firstEmptyRow.id);
      const allowedEntryFields = [
        firstEmptyCells?.barcode,
        firstEmptyCells?.productSearch,
      ].filter((field): field is HTMLInputElement => field instanceof HTMLInputElement);

      if (
        clickedSaleRowId === firstEmptyRow.id &&
        allowedEntryFields.some((field) => field.contains(target))
      ) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (event.type === 'pointerdown') {
        const clickedField =
          target instanceof Element
            ? (target.closest<HTMLElement>('[data-erp-grid-field]')?.dataset.erpGridField as
                | GridField
                | undefined)
            : undefined;
        const redirectField: GridField =
          clickedField === 'productSearch' ? 'productSearch' : 'barcode';
        setActiveRowId(firstEmptyRow.id);
        focusCell(firstEmptyRow.id, redirectField, false);
      }
    };

    document.addEventListener('pointerdown', handleBlankGridClick, true);
    document.addEventListener('click', handleBlankGridClick, true);
    return () => {
      document.removeEventListener('pointerdown', handleBlankGridClick, true);
      document.removeEventListener('click', handleBlankGridClick, true);
    };
  }, [readOnlyInvoiceId, rows, ticket.editingSaleId]);

  useEffect(() => {
    setCustomerSearch('');
    setCustomerSearchOpen(false);
    setProductSearchOpenRowId(null);
    setAdditionalInfoRowId(null);
    setProductSummaryDismissedRowId(null);
    setError(null);
    if (!shouldAutoFocusForDesktop()) return;
    const targetRow = rows.find((row) => row.productId === null) || rows[rows.length - 1];
    if (targetRow) {
      setActiveRowId(targetRow.id);
      focusCell(targetRow.id, 'barcode', false);
    }
  }, [ticket.id]);

  useEffect(() => {
    if (ticket.editingSaleId || ticket.isHeld || customerId !== null || paymentMethod !== 'Cash') {
      return;
    }
    if (
      rows.some(
        (row) =>
          row.productId !== null ||
          row.barcode.trim() !== '' ||
          row.productSearch.trim() !== '' ||
          row.remark.trim() !== ''
      )
    ) {
      return;
    }
    if (invoicePreferences.defaultCustomerId !== null) {
      const defaultCustomer = customers.find(
        (entry) => entry.id === invoicePreferences.defaultCustomerId
      );
      if (defaultCustomer) setCustomerId(defaultCustomer.id);
    }
    if (invoicePreferences.defaultPaymentMethod !== 'Cash') {
      setPaymentMethod(invoicePreferences.defaultPaymentMethod);
    }
  }, [ticket.id, customers]);

  useEffect(() => {
    const isReadOnly = ticket.editingSaleId !== undefined && readOnlyInvoiceId === ticket.editingSaleId;
    if (
      isReadOnly ||
      customerModalOpen ||
      draftsModalOpen ||
      saveConfirmationOpen ||
      pendingOrdersModalOpen ||
      settingsModalOpen ||
      quotationsModalOpen ||
      quotationHistoryModalOpen ||
      quotationDetailsModalOpen ||
      quotationSummaryModalTarget !== null ||
      additionalInfoRowId !== null
    ) return;
    const handleSaveShortcut = (event: KeyboardEvent) => {
      if (!event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 's') {
        event.preventDefault();
        void submitInvoiceRef.current?.(false);
      } else if (key === 'd') {
        event.preventDefault();
        void submitInvoiceRef.current?.(true);
      }
    };
    window.addEventListener('keydown', handleSaveShortcut);
    return () => window.removeEventListener('keydown', handleSaveShortcut);
  }, [
    additionalInfoRowId,
    customerModalOpen,
    draftsModalOpen,
    saveConfirmationOpen,
    pendingOrdersModalOpen,
    quotationDetailsModalOpen,
    quotationHistoryModalOpen,
    quotationSummaryModalTarget,
    quotationsModalOpen,
    readOnlyInvoiceId,
    settingsModalOpen,
    ticket.editingSaleId,
  ]);

  const customer = customers.find((entry) => entry.id === customerId);
  const customerPendingBalance = useMemo(() => {
    if (!customer) return 0;
    const balance = sales.reduce(
      (total, sale) =>
        sale.status === 'COMPLETED' && sale.customerId === customer.id
          ? total + getSaleBalanceDue(sale)
          : total,
      0
    );
    return Number(balance.toFixed(2));
  }, [customer, sales]);
  const activeInvoiceRow = rows.find((row) => row.id === activeRowId) || rows[0];
  const additionalInfoRow =
    additionalInfoRowId === null ? undefined : rows.find((row) => row.id === additionalInfoRowId);
  const additionalInfoProduct =
    additionalInfoRow && additionalInfoRow.productId !== null
      ? productsById.get(additionalInfoRow.productId)
      : undefined;
  const activeProduct =
    activeInvoiceRow && activeInvoiceRow.productId !== null
      ? productsById.get(activeInvoiceRow.productId)
      : undefined;
  const upcomingSalesInvoiceNumber = formatVoucherNumber(
    resolveVoucherNumberRule(settings.voucherNumbering, 'salesInvoice'),
    resolveVoucherNumberRule(settings.voucherNumbering, 'salesInvoice').nextNumber
  );
  const upcomingSalesOrderNumber = formatVoucherNumber(
    resolveVoucherNumberRule(settings.voucherNumbering, 'salesOrder'),
    resolveVoucherNumberRule(settings.voucherNumbering, 'salesOrder').nextNumber
  );
  const upcomingSalesQuotationNumber = formatVoucherNumber(
    resolveVoucherNumberRule(settings.voucherNumbering, 'salesQuotation'),
    resolveVoucherNumberRule(settings.voucherNumbering, 'salesQuotation').nextNumber
  );
  const editingSaleRecord = ticket.editingSaleId
    ? (salesDrafts.find(
        (sale) => sale.id === ticket.editingSaleId && sale.receiptNumber === ticket.editingReceiptNumber
      ) || sales.find((sale) => sale.id === ticket.editingSaleId))
    : undefined;
  const isEditingDraft = editingSaleRecord?.status === 'DRAFT';
  const displayedInvoiceNumber = ticket.invoiceNumber || (isEditingDraft ? undefined : ticket.editingReceiptNumber);
  const invoiceHistory = useMemo(
    () =>
      sales
        .filter((sale) => sale.status !== 'DRAFT')
        .sort(
          (left, right) =>
            right.createdAt.localeCompare(left.createdAt) || right.id - left.id
        ),
    [sales]
  );
  const currentInvoiceHistoryIndex = invoiceHistory.findIndex(
    (sale) => sale.id === ticket.editingSaleId
  );
  const canViewPreviousInvoice =
    invoiceHistory.length > 0 &&
    (currentInvoiceHistoryIndex < 0 || currentInvoiceHistoryIndex < invoiceHistory.length - 1);
  const canViewNextInvoice = currentInvoiceHistoryIndex > 0;
  const isNavigatedInvoiceReadOnly =
    ticket.editingSaleId !== undefined && readOnlyInvoiceId === ticket.editingSaleId;
  const showProductSummary =
    Boolean(invoicePreferences.itemHistoryPopup && activeProduct) &&
    !isNavigatedInvoiceReadOnly &&
    productSummaryDismissedRowId !== activeInvoiceRow?.id;
  const headerInvoiceNumber = displayedInvoiceNumber || upcomingSalesInvoiceNumber;
  const navigateInvoiceHistory = (direction: 'previous' | 'next') => {
    if (!onLoadDraft || invoiceHistory.length === 0) return;
    const targetIndex =
      currentInvoiceHistoryIndex < 0
        ? direction === 'previous'
          ? 0
          : -1
        : currentInvoiceHistoryIndex + (direction === 'previous' ? 1 : -1);
    if (targetIndex < 0 || targetIndex >= invoiceHistory.length) return;
    setProductSearchOpenRowId(null);
    setError(null);
    onReadOnlyInvoiceChange?.(invoiceHistory[targetIndex].id);
    if (isNavigatedInvoiceReadOnly && onNavigateInvoice) {
      onNavigateInvoice(invoiceHistory[targetIndex]);
    } else {
      onLoadDraft(invoiceHistory[targetIndex]);
    }
  };
  const activeProductLedger = useMemo(() => {
    if (!invoicePreferences.itemHistoryPopup || !activeProduct) {
      return { sales: [], purchases: [] };
    }
    const purchaseCostHistory = purchases
      .flatMap((purchase) =>
        purchase.items
          .filter((item) => item.productId === activeProduct.id)
          .map((item) => ({
            date: purchase.receivedDate || purchase.createdAt,
            unitCost: item.unitCost,
          }))
      )
      .sort((left, right) => left.date.localeCompare(right.date));
    const getPurchaseCostAt = (date: string): number | null => {
      let low = 0;
      let high = purchaseCostHistory.length;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (purchaseCostHistory[middle].date <= date) low = middle + 1;
        else high = middle;
      }
      return low === 0 ? null : purchaseCostHistory[low - 1].unitCost;
    };
    const saleEntries = sales
      .filter((sale) => sale.status === 'COMPLETED')
      .flatMap((sale) =>
        sale.items
          .filter((item) => item.productId === activeProduct.id)
          .map((item) => {
            let unitCost = item.unitCost ?? null;
            if (unitCost === null) {
              const purchaseCost = getPurchaseCostAt(sale.invoiceDate || sale.createdAt);
              unitCost =
                purchaseCost === null
                  ? null
                  : Number((purchaseCost * (item.unitsPerBase || 1)).toFixed(2));
            }
            return {
              id: `sale-${sale.id}-${item.id}`,
              date: sale.invoiceDate || sale.createdAt,
              invoiceNumber: sale.receiptNumber,
              party: sale.customerName,
              quantity: item.quantity,
              unitName:
                item.unitName ||
                activeProduct.multiUnits?.find((unit) => unit.id === item.unitId)?.name ||
                activeProduct.unit,
              unitCost,
              total: item.lineTotal,
            };
          })
      );
    const purchaseEntries = purchases.flatMap((purchase) =>
      purchase.items
        .filter((item) => item.productId === activeProduct.id)
        .map((item) => ({
          id: `purchase-${purchase.id}-${item.id}`,
          date: purchase.receivedDate || purchase.createdAt,
          invoiceNumber: purchase.invoiceNumber,
          party: purchase.vendorName,
          quantity: item.quantity,
          unitName: null,
          unitCost: item.unitCost,
          total: item.lineTotal,
        }))
    );
    return {
      sales: saleEntries
        .sort((left, right) => right.date.localeCompare(left.date))
        .slice(0, 10),
      purchases: purchaseEntries
        .sort((left, right) => right.date.localeCompare(left.date))
        .slice(0, 10),
    };
  }, [activeProduct, invoicePreferences.itemHistoryPopup, purchases, sales]);
  const billableRowCount = rows.filter((row) => row.productId !== null).length;
  const hasBillableRow = billableRowCount > 0;
  // Invoice numbers are issued on invoice completion so drafts and abandoned tickets never skip numbers.
  useEffect(() => {
    const isB2B = Boolean(customer?.vatNumber && /^\d{15}$/.test(customer.vatNumber.trim()));
    onInvoiceTypeChange?.(isB2B ? 'B2B' : 'B2C');
  }, [customer, onInvoiceTypeChange]);

  useEffect(() => {
    if (
      isNavigatedInvoiceReadOnly ||
      customerModalOpen ||
      draftsModalOpen ||
      pendingOrdersModalOpen ||
      settingsModalOpen ||
      quotationsModalOpen ||
      quotationHistoryModalOpen ||
      quotationDetailsModalOpen ||
      quotationSummaryModalTarget !== null ||
      additionalInfoRowId !== null
    ) return;
    const handleGlobalType = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key.length !== 1 || event.key === ' ') return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const currentRows = rowsRef.current;
      const targetRow = currentRows.find((r) => r.productId === null) || currentRows[currentRows.length - 1];
      if (!targetRow) return;
      event.preventDefault();
      updateRow(targetRow.id, {
        productId: null,
        barcode: '',
        productSearch: `${targetRow.productSearch}${event.key}`,
        unitId: '',
        unitPrice: '',
      });
      setProductSearchOpenRowId(targetRow.id);
      setActiveSuggestionIndex(0);
      window.requestAnimationFrame(() => {
        const input = cellRefs.current.get(targetRow.id)?.productSearch;
        if (input instanceof HTMLInputElement) {
          input.focus();
          const len = input.value.length;
          input.setSelectionRange(len, len);
        }
      });
    };
    window.addEventListener('keydown', handleGlobalType);
    return () => window.removeEventListener('keydown', handleGlobalType);
  }, [
    additionalInfoRowId,
    customerModalOpen,
    draftsModalOpen,
    isNavigatedInvoiceReadOnly,
    pendingOrdersModalOpen,
    quotationDetailsModalOpen,
    quotationHistoryModalOpen,
    quotationSummaryModalTarget,
    quotationsModalOpen,
    settingsModalOpen,
  ]);
  const filteredCustomers = useMemo(() => {
    const query = customerSearch.trim().toLocaleLowerCase();
    if (!query) return customers.slice(0, 30);
    return customers.filter((entry) =>
      entry.name.toLocaleLowerCase().includes(query) ||
      (entry.nameAr?.toLocaleLowerCase().includes(query) ?? false) ||
      entry.phone.toLocaleLowerCase().includes(query) ||
      entry.email.toLocaleLowerCase().includes(query)
    ).slice(0, 30);
  }, [customerSearch, customers]);

  const getUnitDetails = (product: Product, unitId: string) => {
    const unit = product.multiUnits?.find((entry) => entry.id === unitId);
    return {
      name: unit?.name || product.unit,
      factor: unit?.unitsPerBase || 1,
      price: unit ? unit.price ?? product.retailPrice * unit.unitsPerBase : product.retailPrice,
    };
  };

  const rowDetails = useMemo(() => {
    const editingSale = ticket.editingSaleId
      ? sales.find((sale) => sale.id === ticket.editingSaleId)
      : undefined;
    const previousInvoiceBaseUnits = new Map<number, number>();
    if (
      editingSale &&
      editingSale.status === 'COMPLETED' &&
      editingSale.appScreenMode !== 'flyerp'
    ) {
      for (const item of editingSale.items) {
        previousInvoiceBaseUnits.set(
          item.productId,
          (previousInvoiceBaseUnits.get(item.productId) || 0) +
            item.quantity * (item.unitsPerBase || 1)
        );
      }
    }
    const requestedBaseUnits = new Map<number, number>();
    for (const row of rows) {
      const product = row.productId === null ? undefined : productsById.get(row.productId);
      const quantity = Number(row.quantity);
      const unitPrice = Number(row.unitPrice);
      if (
        !product ||
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        !Number.isFinite(unitPrice) ||
        unitPrice < 0
      ) {
        continue;
      }
      const unit = getUnitDetails(product, row.unitId);
      requestedBaseUnits.set(
        product.id,
        (requestedBaseUnits.get(product.id) || 0) + quantity * unit.factor
      );
    }

    return rows.map((row) => {
      const product = row.productId === null ? undefined : productsById.get(row.productId);
      const quantity = Number(row.quantity);
      const unitPrice = Number(row.unitPrice);
      const validLine =
        product &&
        Number.isFinite(quantity) &&
        quantity > 0 &&
        Number.isFinite(unitPrice) &&
        unitPrice >= 0;
      const amount = validLine ? quantity * unitPrice : 0;
      const taxRate = product?.taxRate ?? settings.taxRate;
      const tax = calculateSalesTax(
        validLine ? [{ amount, taxRate }] : [],
        0,
        invoiceTaxType
      );
      const unit = product ? getUnitDetails(product, row.unitId) : null;
      const effectiveBaseStock = product
        ? product.stock + (previousInvoiceBaseUnits.get(product.id) || 0)
        : 0;
      const stockInUnit = product && unit ? effectiveBaseStock / unit.factor : 0;
      const costInUnit = product && unit && product.costPrice > 0 ? product.costPrice * unit.factor : 0;
      const sellingPriceBeforeTax = getTaxExcludedUnitPrice(
        unitPrice,
        1,
        invoiceTaxType,
        taxRate
      );
      const totalRequestedBase = product ? requestedBaseUnits.get(product.id) || 0 : 0;

      return {
        product,
        subtotal: tax.subtotal,
        taxAmount: tax.taxAmount,
        total: tax.total,
        stockInUnit,
        costInUnit,
        unitName: unit?.name || '',
        exceedsStock: Boolean(validLine && totalRequestedBase > effectiveBaseStock),
        belowCost: Boolean(validLine && costInUnit > 0 && sellingPriceBeforeTax < costInUnit),
      };
    });
  }, [invoiceTaxType, productsById, rows, sales, settings.taxRate, ticket.editingSaleId]);
  const totals = useMemo(() => {
    const grossItems = rows.flatMap((row, index) => {
      const detail = rowDetails[index];
      const quantity = Number(row.quantity);
      const unitPrice = Number(row.unitPrice);
      if (
        !detail.product ||
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        !Number.isFinite(unitPrice) ||
        unitPrice < 0
      ) {
        return [];
      }
      return [{
        amount: quantity * unitPrice,
        taxRate: detail.product.taxRate ?? settings.taxRate,
      }];
    });
    const grossTotal = grossItems.reduce((sum, item) => sum + item.amount, 0);
    const parsedDiscount = Math.max(0, Number(discountValue) || 0);
    const discountAmount = discountType === 'percent'
      ? Number((grossTotal * Math.min(100, parsedDiscount) / 100).toFixed(2))
      : Number(Math.min(grossTotal, parsedDiscount).toFixed(2));
    const tax = calculateSalesTax(grossItems, discountAmount, invoiceTaxType);
    const total = settings.roundTotalToFiveCents
      ? Number((Math.round(tax.total * 20) / 20).toFixed(2))
      : tax.total;
    const totalUnits = rows.reduce((sum, row, index) => {
      if (!rowDetails[index].product) return sum;
      const qty = Number(row.quantity);
      return sum + (Number.isFinite(qty) && qty > 0 ? qty : 0);
    }, 0);
    return {
      grossTotal: Number(grossTotal.toFixed(2)),
      subtotal: tax.subtotal,
      discountAmount,
      tax: tax.taxAmount,
      total,
      totalUnits,
    };
  }, [discountType, discountValue, invoiceTaxType, rowDetails, rows, settings.roundTotalToFiveCents, settings.taxRate]);

  const tenderedAmount = paymentMethod === 'Cash'
    ? (cashTendered.trim() === '' ? totals.total : Number(cashTendered))
    : totals.total;
  const changeAmount = paymentMethod === 'Cash' && Number.isFinite(tenderedAmount)
    ? Math.max(0, Number((tenderedAmount - totals.total).toFixed(2)))
    : 0;

  const displayLinesKey = useMemo(
    () =>
      JSON.stringify(
        rows.flatMap((row, index) => {
          const detail = rowDetails[index];
          const quantity = Number(row.quantity);
          const unitPrice = Number(row.unitPrice);
          if (
            !detail?.product ||
            !Number.isFinite(quantity) ||
            quantity <= 0 ||
            !Number.isFinite(unitPrice) ||
            unitPrice < 0
          ) {
            return [];
          }
          return [[
            `${ticket.id}:${row.id}`,
            detail.product.id,
            detail.product.name,
            detail.product.nameAr || '',
            detail.product.category || '',
            row.remark.trim(),
            quantity,
            detail.unitName || detail.product.unit,
            unitPrice,
            detail.product.barcode || detail.product.sku,
          ]];
        })
      ),
    [rowDetails, rows, ticket.id]
  );

  const displayLines = useMemo(
    () =>
      rows.flatMap((row, index) => {
        const detail = rowDetails[index];
        const quantity = Number(row.quantity);
        const unitPrice = Number(row.unitPrice);
        if (
          !detail?.product ||
          !Number.isFinite(quantity) ||
          quantity <= 0 ||
          !Number.isFinite(unitPrice) ||
          unitPrice < 0
        ) {
          return [];
        }
        return [
          {
            id: `${ticket.id}:${row.id}`,
            name: detail.product.name,
            nameAr: detail.product.nameAr,
            category: detail.product.category,
            description: row.remark.trim() || undefined,
            quantity,
            unitName: detail.unitName || detail.product.unit,
            unitPrice,
            lineTotal: Number((quantity * unitPrice).toFixed(2)),
            barcode: detail.product.barcode || detail.product.sku,
          },
        ];
      }),
    // Only recompute display lines when valid billable product lines actually change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [displayLinesKey]
  );

  const {
    grossTotal: displayGrossTotal,
    subtotal: displaySubtotal,
    discountAmount: displayDiscountAmount,
    tax: displayTaxAmount,
    total: displayTotal,
    totalUnits: displayTotalUnits,
  } = totals;
  const customerDisplayChannelRef = useRef<BroadcastChannel | null>(null);
  const buildCustomerDisplaySnapshot = useCallback((): CustomerDisplayMessage => {
    const isSavingFinal = saving && !savingAsDraft;
    const status = isSavingFinal
      ? ('saving' as const)
      : displayLines.length > 0
        ? ('active' as const)
        : ('idle' as const);

    return {
      type: 'snapshot',
      snapshot: {
        storeName: settings.storeName,
        storeNameAr: settings.storeNameAr,
        storeLogoDataUrl: settings.storeLogoDataUrl,
        storeAddress: settings.address || settings.city,
        storePhone: settings.phone,
        receiptFooter: settings.receiptFooter,
        receiptFooterAr: settings.receiptFooterAr,
        taxRate: settings.taxRate,
        currencySymbol: settings.currencySymbol || 'SAR',
        customerName: customer?.name || settings.defaultCustomer || undefined,
        showProductImages: false,
        ticketPreviewEnabled: settings.customerDisplayTicketPreviewEnabled ?? true,
        lines: displayLines,
        grossTotal: displayGrossTotal,
        subtotal: displaySubtotal,
        discountAmount: displayDiscountAmount,
        taxAmount: displayTaxAmount,
        total: displayTotal,
        itemCount: displayLines.length,
        totalUnits: displayTotalUnits,
        paymentMethod,
        tenderedAmount: isSavingFinal && Number.isFinite(tenderedAmount) ? tenderedAmount : undefined,
        changeAmount: isSavingFinal ? changeAmount : undefined,
        status,
        screenSaver: getScreenSaverConfigFromSettings(settings),
      },
    };
  }, [
    changeAmount,
    customer?.name,
    displayDiscountAmount,
    displayGrossTotal,
    displayLines,
    displaySubtotal,
    displayTaxAmount,
    displayTotal,
    displayTotalUnits,
    paymentMethod,
    saving,
    savingAsDraft,
    settings,
    tenderedAmount,
  ]);
  const buildCustomerDisplaySnapshotRef = useRef(buildCustomerDisplaySnapshot);
  buildCustomerDisplaySnapshotRef.current = buildCustomerDisplaySnapshot;

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
    customerDisplayChannelRef.current = channel;
    const handleMessage = (event: MessageEvent<CustomerDisplayMessage>) => {
      if (event.data?.type === 'request') {
        channel.postMessage(buildCustomerDisplaySnapshotRef.current());
      }
    };
    channel.addEventListener('message', handleMessage);
    return () => {
      channel.removeEventListener('message', handleMessage);
      channel.close();
      if (customerDisplayChannelRef.current === channel) {
        customerDisplayChannelRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    customerDisplayChannelRef.current?.postMessage(buildCustomerDisplaySnapshot());
  }, [buildCustomerDisplaySnapshot]);

  useEffect(() => {
    if (rows.length >= ERP_SALES_INITIAL_ROW_COUNT) return;
    onUpdateTicket((current) => {
      if (current.id !== ticket.id || current.rows.length >= ERP_SALES_INITIAL_ROW_COUNT) return current;
      return {
        ...current,
        ...ensureErpRowCapacity(current.rows, current.nextRowId),
      };
    });
  }, [onUpdateTicket, rows.length, ticket.id]);

  useEffect(() => () => {
    if (productSearchBlurTimeoutRef.current !== null) {
      window.clearTimeout(productSearchBlurTimeoutRef.current);
      productSearchBlurTimeoutRef.current = null;
    }
  }, []);

  const addRow = (focusField: GridField = 'barcode') => {
    const newId = nextRowId;
    onUpdateTicket((current) => ({
      ...current,
      rows: [...current.rows, createEmptyErpRow(current.nextRowId)],
      nextRowId: current.nextRowId + 1,
    }));
    focusCell(newId, focusField, false);
  };

  const updateRow = (rowId: number, patch: Partial<ErpSaleRow>) => {
    setRows((current) =>
      current.map((row) => row.id === rowId ? { ...row, ...patch } : row)
    );
  };

  const toggleInvoiceColumn = (column: ErpInvoiceColumn) => {
    setInvoicePreferences((current) => {
      const visibleColumns = current.visibleColumns.includes(column)
        ? current.visibleColumns.filter((entry) => entry !== column)
        : ERP_INVOICE_COLUMNS.filter(
            (entry) => current.visibleColumns.includes(entry) || entry === column
          );
      return visibleColumns.length > 0 ? { ...current, visibleColumns } : current;
    });
  };

  const toggleInvoiceColumnEditing = (column: ErpInvoiceColumn) => {
    if (!ERP_EDITABLE_COLUMNS.includes(column)) return;
    setInvoicePreferences((current) => ({
      ...current,
      editableColumns: current.editableColumns.includes(column)
        ? current.editableColumns.filter((entry) => entry !== column)
        : ERP_EDITABLE_COLUMNS.filter(
            (entry) => current.editableColumns.includes(entry) || entry === column
          ),
    }));
  };

  const moveInvoiceColumn = (column: ErpInvoiceColumn, offset: -1 | 1) => {
    setInvoicePreferences((current) => {
      const index = current.columnOrder.indexOf(column);
      const nextIndex = index + offset;
      if (index < 0 || nextIndex < 0 || nextIndex >= current.columnOrder.length) return current;
      const columnOrder = [...current.columnOrder];
      [columnOrder[index], columnOrder[nextIndex]] = [columnOrder[nextIndex], columnOrder[index]];
      return { ...current, columnOrder };
    });
  };

  const startInvoiceColumnResize = (
    column: ErpInvoiceColumn,
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    if (event.button !== 0) return;
    const header = event.currentTarget.closest('th');
    if (!header) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    columnResizeRef.current = {
      column,
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: invoicePreferences.columnWidths[column],
      header,
    };
  };

  const moveInvoiceColumnResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const resize = columnResizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    const direction = isRtl ? -1 : 1;
    const width = Math.round(
      Math.max(
        ERP_MIN_COLUMN_WIDTH,
        Math.min(
          ERP_MAX_COLUMN_WIDTH,
          resize.startWidth + (event.clientX - resize.startX) * direction
        )
      )
    );
    resize.header.style.width = `${width}px`;
    resize.header.style.minWidth = `${width}px`;
  };

  const finishInvoiceColumnResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const resize = columnResizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    const direction = isRtl ? -1 : 1;
    const width = Math.round(
      Math.max(
        ERP_MIN_COLUMN_WIDTH,
        Math.min(
          ERP_MAX_COLUMN_WIDTH,
          resize.startWidth + (event.clientX - resize.startX) * direction
        )
      )
    );
    columnResizeRef.current = null;
    setInvoicePreferences((current) => ({
      ...current,
      columnWidths: { ...current.columnWidths, [resize.column]: width },
    }));
  };

  const cancelInvoiceColumnResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const resize = columnResizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    resize.header.style.width = `${resize.startWidth}px`;
    resize.header.style.minWidth = `${resize.startWidth}px`;
    columnResizeRef.current = null;
  };

  const resizeInvoiceColumnByKeyboard = (column: ErpInvoiceColumn, offset: -1 | 1) => {
    const direction = isRtl ? -1 : 1;
    setInvoicePreferences((current) => {
      const width = Math.round(
        Math.max(
          ERP_MIN_COLUMN_WIDTH,
          Math.min(
            ERP_MAX_COLUMN_WIDTH,
            current.columnWidths[column] + offset * direction * 8
          )
        )
      );
      return { ...current, columnWidths: { ...current.columnWidths, [column]: width } };
    });
  };

  const selectProduct = (
    row: ErpSaleRow,
    product: Product,
    unitId = '',
    focusField: GridField = 'quantity',
    advanceToNextLine = false,
    fromBarcodeScan = false
  ) => {
    const resolvedUnitId =
      !unitId &&
      !fromBarcodeScan &&
      product.defaultSalesUnitId &&
      product.multiUnits?.some((entry) => entry.id === product.defaultSalesUnitId)
        ? product.defaultSalesUnitId
        : unitId;
    const unit = getUnitDetails(product, resolvedUnitId);
    const selectedUnit = product.multiUnits?.find((entry) => entry.id === resolvedUnitId);
    const taxRate = product.taxRate ?? settings.taxRate;
    const unitRateValue = convertErpUnitPriceTaxMode(
      unit.price,
      taxRate,
      settings.taxType,
      invoiceTaxType
    );
    const unitRate = formatErpUnitRate(unitRateValue, rateDecimalPlaces);
    const duplicateRow =
      invoicePreferences.autoIncrementQuantity && unitRateValue > 0
      ? rows.find(
          (entry) =>
            entry.id !== row.id &&
            entry.productId === product.id &&
            entry.unitId === resolvedUnitId
        )
      : undefined;
    if (duplicateRow) {
      if (!fromBarcodeScan) {
        const currentQuantity = Number(duplicateRow.quantity);
        updateRow(duplicateRow.id, {
          quantity: String((Number.isFinite(currentQuantity) ? currentQuantity : 0) + 1),
        });
        updateRow(row.id, {
          productId: null,
          barcode: '',
          productSearch: '',
          unitId: '',
          unitPrice: '',
        });
        setProductSearchOpenRowId(null);
        setError(null);
        focusCell(row.id, focusField === 'productSearch' ? 'productSearch' : 'barcode', false);
        return;
      }

      const nextEmptyRow = advanceToNextLine
        ? rows.find(
            (entry) =>
              entry.id !== duplicateRow.id &&
              entry.id !== row.id &&
              entry.productId === null &&
              !entry.barcode.trim() &&
              !entry.productSearch.trim()
          )
        : undefined;
      const nextScanRowId = advanceToNextLine
        ? nextEmptyRow?.id ?? nextRowId
        : null;
      onUpdateTicket((current) => {
        const currentDuplicate = current.rows.find((entry) => entry.id === duplicateRow.id);
        const scannedRow = current.rows.find((entry) => entry.id === row.id);
        if (!currentDuplicate || !scannedRow) return current;

        const currentQuantity = Number(currentDuplicate.quantity);
        const movedRow: ErpSaleRow = {
          ...currentDuplicate,
          id: scannedRow.id,
          productId: product.id,
          barcode: selectedUnit?.barcode || product.barcode,
          productSearch: isRtl ? product.nameAr || product.name : product.name,
          unitId: resolvedUnitId,
          quantity: String((Number.isFinite(currentQuantity) ? currentQuantity : 0) + 1),
          unitPrice: currentDuplicate.unitPrice || unitRate,
        };
        const remainingRows = current.rows.filter(
          (entry) => entry.id !== currentDuplicate.id && entry.id !== scannedRow.id
        );
        const productRows = remainingRows.filter((entry) => entry.productId !== null);
        const emptyRows = remainingRows.filter((entry) => entry.productId === null);
        const rows = [...productRows, movedRow, ...emptyRows];
        const hasEmptyScanRow = emptyRows.some(
          (entry) => !entry.barcode.trim() && !entry.productSearch.trim()
        );
        if (advanceToNextLine && !hasEmptyScanRow) {
          rows.push(createEmptyErpRow(current.nextRowId));
        }

        const capacity = ensureErpRowCapacity(
          rows,
          current.nextRowId + (advanceToNextLine && !hasEmptyScanRow ? 1 : 0)
        );
        return {
          ...current,
          ...capacity,
        };
      });
      setProductSearchOpenRowId(null);
      setError(null);
      if (advanceToNextLine && nextScanRowId !== null) {
        focusCell(nextScanRowId, 'barcode', false);
      } else {
        focusCell(row.id, 'quantity', false);
      }
      return;
    }
    updateRow(row.id, {
      productId: product.id,
      productSearch: isRtl ? product.nameAr || product.name : product.name,
      barcode: selectedUnit?.barcode || product.barcode,
      unitId: resolvedUnitId,
      unitPrice: unitRate,
    });
    setProductSearchOpenRowId(null);
    setError(null);
    if (advanceToNextLine) {
      const rowIndex = rows.findIndex((entry) => entry.id === row.id);
      const nextRow = rows[rowIndex + 1];
      if (
        nextRow &&
        nextRow.productId === null &&
        !nextRow.barcode.trim() &&
        !nextRow.productSearch.trim()
      ) {
        focusCell(nextRow.id, 'barcode', false);
      } else {
        addRow('barcode');
      }
    } else {
      const hasAnotherEmptyRow = rows.some(
        (entry) =>
          entry.id !== row.id &&
          entry.productId === null &&
          !entry.barcode.trim() &&
          !entry.productSearch.trim()
      );
      if (!hasAnotherEmptyRow) {
        onUpdateTicket((current) => {
          const stillHasEmptyRow = current.rows.some(
            (entry) =>
              entry.id !== row.id &&
              entry.productId === null &&
              !entry.barcode.trim() &&
              !entry.productSearch.trim()
          );
          if (stillHasEmptyRow) return current;
          return {
            ...current,
            rows: [...current.rows, createEmptyErpRow(current.nextRowId)],
            nextRowId: current.nextRowId + 1,
          };
        });
      }
      focusCell(row.id, focusField, false);
    }
  };

  const selectBarcodeMatch = (
    row: ErpSaleRow,
    match: { product: Product; unitId: string }
  ) => {
    const scannedUnitPrice = getUnitDetails(match.product, match.unitId).price;
    const missingPrice = !Number.isFinite(scannedUnitPrice) || scannedUnitPrice <= 0;
    selectProduct(
      row,
      match.product,
      match.unitId,
      missingPrice ? 'unitPrice' : 'quantity',
      invoicePreferences.barcodeScanningMode && !missingPrice,
      true
    );
  };

  const clearDraft = () => {
    const confirmed = window.confirm(
      isRtl
        ? 'هل تريد بالتأكيد مسح الفاتورة الحالية؟ سيتم حذف جميع تفاصيلها.'
        : 'Are you sure you want to clear the current invoice? All invoice details will be removed.'
    );
    if (!confirmed) return;
    setCustomerSearch('');
    setCustomerSearchOpen(false);
    setProductSearchOpenRowId(null);
    setError(null);
    onClearTicket();
    focusCell(1, 'barcode', false);
  };

  const submitInvoice = async (asDraft: boolean, confirmed = false) => {
    if (saving || isNavigatedInvoiceReadOnly) return;
    setError(null);
    const hasIncompleteRow = rows.some(
      (row) => row.productId === null && (row.barcode.trim() !== '' || row.productSearch.trim() !== '')
    );
    if (hasIncompleteRow) {
      setError(
        isRtl
          ? 'اختر صنفاً لكل سطر أو احذف السطر غير المكتمل.'
          : 'Select a product for every line or remove the incomplete line.'
      );
      return;
    }
    const billableRows = rows.filter((row) => row.productId !== null);
    if (billableRows.length === 0) {
      setError(
        isRtl
          ? 'أضف صنفاً واحداً على الأقل للفاتورة.'
          : 'Add at least one product line to the invoice.'
      );
      return;
    }
    if (paymentMethod === 'Credit' && !customer) {
      setError(isRtl ? 'اختر عميلاً للفاتورة الآجلة.' : 'Select a customer for a credit invoice.');
      return;
    }
    if (
      !asDraft &&
      !isNonSaleDocumentMode &&
      paymentMethod === 'Credit' &&
      customer &&
      typeof customer.creditLimit === 'number' &&
      customer.creditLimit > 0
    ) {
      const previousSaleBalance =
        editingSaleRecord && editingSaleRecord.status === 'COMPLETED'
          ? getSaleBalanceDue(editingSaleRecord)
          : 0;
      const projectedBalance = Number(
        Math.max(0, customerPendingBalance - previousSaleBalance + totals.total).toFixed(2)
      );
      if (projectedBalance > customer.creditLimit) {
        const proceedOverLimit = confirmed || window.confirm(
          isRtl
            ? `تجاوز هذا العميل الحد الائتماني (${currency} ${customer.creditLimit.toFixed(decimalPlaces)}). الرصيد المتوقع بعد هذه الفاتورة: ${currency} ${projectedBalance.toFixed(decimalPlaces)}. هل تريد المتابعة؟`
            : `This invoice exceeds ${customer.name}'s credit limit (${currency} ${customer.creditLimit.toFixed(decimalPlaces)}). Projected balance: ${currency} ${projectedBalance.toFixed(decimalPlaces)}. Continue anyway?`
        );
        if (!proceedOverLimit) return;
      }
    }
    if (
      billableRows.some(
        (row) =>
          !Number.isFinite(Number(row.quantity)) ||
          Number(row.quantity) <= 0 ||
          !Number.isFinite(Number(row.unitPrice)) ||
          Number(row.unitPrice) < 0
      )
    ) {
      setError(isRtl ? 'تحقق من الكمية والسعر لكل صنف.' : 'Check the quantity and rate for each product.');
      return;
    }

    const parsedCashTendered =
      cashTendered.trim() === '' ? totals.total : Number(cashTendered);
    if (
      paymentMethod === 'Cash' &&
      (!Number.isFinite(parsedCashTendered) || parsedCashTendered < 0)
    ) {
      setError(
        isRtl
          ? 'أدخل مبلغاً نقدياً مستلماً صالحاً.'
          : 'Enter a valid non-negative cash received amount.'
      );
      return;
    }
    if (paymentMethod === 'Cash' && parsedCashTendered < totals.total && !customer) {
      setError(
        isRtl
          ? 'اختر عميلاً للفاتورة ذات الرصيد المتبقي.'
          : 'Select a customer for an invoice with an outstanding balance.'
      );
      return;
    }

    if (!asDraft && !isNonSaleDocumentMode && !confirmed) {
      setSaveConfirmationOpen(true);
      return;
    }

    setSaving(true);
    setSavingAsDraft(asDraft);
    setSalesOrderSavedNotice(null);
    setSalesQuotationSavedNotice(null);
    try {
      if (isSalesQuotationMode && onSaveSalesQuotation) {
        const savedQuotation = await onSaveSalesQuotation(
          {
            quotationHeader: quotationHeader.trim() || 'Sales Quotation',
            quotationDate: invoiceDate || new Date().toISOString().slice(0, 10),
            validUntilDate: validUntilDate || undefined,
            extraDetails: quotationExtraDetails,
            status: asDraft ? 'draft' : 'sent',
            customerId: customer ? customer.id : undefined,
            customerName: customer?.name || settings.defaultCustomer || 'Walk-in Customer',
            customerPhone: customer?.phone || undefined,
            customerTaxNumber: customer?.vatNumber || undefined,
            invoiceType: customer?.vatNumber ? 'b2b' : 'b2c',
            taxType: invoiceTaxType,
            subtotal: totals.subtotal,
            discountAmount: totals.discountAmount,
            taxAmount: totals.tax,
            total: totals.total,
            paymentMethod,
            notes: notes.trim() || undefined,
            cashierName,
            employeeName: employeeName.trim() || undefined,
            items: billableRows.map((row) => {
              const prod = products.find((p) => p.id === row.productId);
              const qty = Number(row.quantity);
              const price = Number(row.unitPrice);
              const lineGross = qty * price;
              const rate = prod?.taxRate ?? settings.taxRate ?? 15;
              const lineTax =
                invoiceTaxType === 'inclusive'
                  ? rate > 0
                    ? Math.round(((lineGross * rate) / (100 + rate) + Number.EPSILON) * 100) / 100
                    : 0
                  : rate > 0
                    ? Math.round(((lineGross * rate) / 100 + Number.EPSILON) * 100) / 100
                    : 0;
              return {
                productId: row.productId!,
                sku: row.barcode || prod?.sku || '',
                productName: prod?.name || row.productSearch,
                nameAr: prod?.nameAr,
                quantity: qty,
                unitPrice: price,
                discountAmount: 0,
                taxAmount: lineTax,
                lineTotal:
                  invoiceTaxType === 'inclusive' ? lineGross : lineGross + lineTax,
                unitName: prod ? getUnitDetails(prod, row.unitId).name : undefined,
              };
            }),
          },
          ticket.editingSaleId
        );
        onCompleteTicket();
        setQuotationHeader('Sales Quotation');
        setValidUntilDate('');
        setQuotationExtraDetails([]);
        setCustomerSearch('');
        setCustomerSearchOpen(false);
        setProductSearchOpenRowId(null);
        setError(null);
        setSalesQuotationSavedNotice(
          isRtl
            ? `تم حفظ عرض السعر ${savedQuotation.quotationNumber}`
            : `Saved Sales Quotation ${savedQuotation.quotationNumber}`
        );
        return;
      }

      if (isSalesOrderMode && onSaveSalesOrder) {
        const savedOrder = await onSaveSalesOrder(
          {
            orderDate: invoiceDate || new Date().toISOString().slice(0, 10),
            status: asDraft ? 'draft' : 'confirmed',
            customerId: customer ? customer.id : undefined,
            customerName: customer?.name || settings.defaultCustomer || 'Walk-in Customer',
            customerPhone: customer?.phone || undefined,
            customerTaxNumber: customer?.vatNumber || undefined,
            invoiceType: customer?.vatNumber ? 'b2b' : 'b2c',
            taxType: invoiceTaxType,
            subtotal: totals.subtotal,
            discountAmount: totals.discountAmount,
            taxAmount: totals.tax,
            total: totals.total,
            advancePaid:
              paymentMethod === 'Cash' && cashTendered.trim() !== ''
                ? Math.max(0, Number(cashTendered) || 0)
                : 0,
            paymentMethod,
            notes: notes.trim() || undefined,
            cashierName,
            employeeName: employeeName.trim() || undefined,
            items: billableRows.map((row) => {
              const prod = products.find((p) => p.id === row.productId);
              const qty = Number(row.quantity);
              const price = Number(row.unitPrice);
              const lineGross = qty * price;
              const rate = prod?.taxRate ?? settings.taxRate ?? 15;
              const lineTax =
                invoiceTaxType === 'inclusive'
                  ? rate > 0
                    ? Math.round(((lineGross * rate) / (100 + rate) + Number.EPSILON) * 100) / 100
                    : 0
                  : rate > 0
                    ? Math.round(((lineGross * rate) / 100 + Number.EPSILON) * 100) / 100
                    : 0;
              return {
                productId: row.productId!,
                sku: row.barcode || prod?.sku || '',
                productName: prod?.name || row.productSearch,
                nameAr: prod?.nameAr,
                quantity: qty,
                unitPrice: price,
                discountAmount: 0,
                taxAmount: lineTax,
                lineTotal:
                  invoiceTaxType === 'inclusive' ? lineGross : lineGross + lineTax,
                unitName: prod ? getUnitDetails(prod, row.unitId).name : undefined,
              };
            }),
          },
          ticket.editingSaleId
        );
        onCompleteTicket();
        setCustomerSearch('');
        setCustomerSearchOpen(false);
        setProductSearchOpenRowId(null);
        setError(null);
        setSalesOrderSavedNotice(
          isRtl
            ? `تم حفظ طلب المبيعات ${savedOrder.orderNumber}`
            : `Saved Sales Order ${savedOrder.orderNumber}`
        );
        return;
      }

      const invoiceNumber = asDraft
        ? ticket.editingReceiptNumber || undefined
        : ticket.editingSaleId
          ? isEditingDraft
            ? undefined
            : ticket.editingReceiptNumber
          : await ensureInvoiceNumber(ticket);
      const endpoint = isEditingDraft && ticket.editingSaleId
        ? `/api/sales-drafts/${ticket.editingSaleId}`
        : asDraft
          ? '/api/sales-drafts'
          : ticket.editingSaleId
            ? `/api/sales/${ticket.editingSaleId}/invoice`
            : '/api/sales';
      const method = ticket.editingSaleId ? 'PUT' : 'POST';
      const response = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appScreenMode: 'erp',
          status: asDraft ? 'DRAFT' : 'COMPLETED',
          taxType: invoiceTaxType,
          ...(invoiceNumber ? { invoiceNumber } : {}),
          customerId: customer ? customer.id : null,
          customerName: customer?.name || settings.defaultCustomer,
          employeeName: employeeName.trim() || undefined,
          ...(invoicePreferences.allowInvoiceDateEdit ? { invoiceDate } : {}),
          ...(!asDraft && ticket.sourceOrderIds?.length
            ? { sourceOrderIds: ticket.sourceOrderIds }
            : {}),
          ...(!asDraft && ticket.sourceQuotationIds?.length
            ? { sourceQuotationIds: ticket.sourceQuotationIds }
            : {}),
          discountType,
          discountValue: Math.max(0, Number(discountValue) || 0),
          paymentMethod,
          amountTendered:
            paymentMethod === 'Credit'
              ? 0
              : paymentMethod === 'Cash'
                ? parsedCashTendered
                : totals.total,
          items: billableRows.map((row, idx) => ({
            productId: row.productId,
            quantity: Number(row.quantity),
            ...(row.unitId ? { unitId: row.unitId } : {}),
            unitPrice: Number(row.unitPrice),
            description: row.remark.trim() || (idx === 0 ? notes.trim() : ''),
            ...(row.serialNumber?.trim() ? { serialNumber: row.serialNumber.trim() } : {}),
          })),
        }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof payload === 'object' &&
          payload !== null &&
          'error' in payload &&
          typeof payload.error === 'string'
            ? payload.error
            : `Could not save invoice (HTTP ${response.status}).`;
        throw new Error(message);
      }
      if (
        typeof payload !== 'object' ||
        payload === null ||
        !('sale' in payload) ||
        typeof payload.sale !== 'object' ||
        payload.sale === null
      ) {
        throw new Error('The sales service returned an invalid invoice.');
      }
      const result = payload as { sale: Sale; queuedOfflinePrint?: boolean };
      setSaveConfirmationOpen(false);
      if (result.sale.status !== 'DRAFT') {
        try {
          const completedChannel = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
          completedChannel.postMessage({
            type: 'sale-completed',
            notice: {
              invoiceNumber: result.sale.receiptNumber,
              total: result.sale.total,
              currencySymbol: settings.currencySymbol || 'SAR',
              change: result.sale.changeDue ?? 0,
              tendered: result.sale.amountTendered ?? result.sale.total,
              paymentMethod: result.sale.paymentMethod || paymentMethod,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          } satisfies CustomerDisplayMessage);
          completedChannel.close();
        } catch {
          // BroadcastChannel optional failure safety
        }
      }
      onSaleCompleted(result.sale, result.queuedOfflinePrint === true);
      if (result.sale.status === 'COMPLETED' && ticket.sourceOrderIds?.length) {
        onSalesOrdersInvoiced?.(ticket.sourceOrderIds, result.sale);
      }
      if (result.sale.status === 'COMPLETED' && ticket.sourceQuotationIds?.length) {
        onSalesQuotationsInvoiced?.(ticket.sourceQuotationIds, result.sale);
      }
      onCompleteTicket();
      setCustomerSearch('');
      setCustomerSearchOpen(false);
      setProductSearchOpenRowId(null);
      setError(null);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : 'Could not save the invoice.'
      );
    } finally {
      setSaving(false);
      setSavingAsDraft(false);
    }
  };
  submitInvoiceRef.current = submitInvoice;

  const handlePrintQuotation = (q: SalesQuotation) => {
    setError(null);
    setQuotationSummaryModalTarget(q);
  };

  const handlePrintSale = async (saleId: number, fallbackError: string) => {
    setPrintingSaleId(saleId);
    setError(null);
    try {
      const salesFormat = getPrintDocumentFormat(
        settings,
        'sales-invoice',
        settings.paperWidth || '80mm'
      );
      const salesTemplateId =
        settings.printDocumentProfiles?.['sales-invoice']?.[salesFormat]?.templateId;
      const job = await createVoucherTemplateJob(
        'sales-invoice',
        saleId,
        settings,
        salesFormat,
        isRtl,
        undefined,
        salesTemplateId
      );
      await printTemplateJob({ ...job, silent: false });
    } catch (printErr) {
      setError(
        printErr instanceof Error
          ? printErr.message
          : fallbackError
      );
    } finally {
      setPrintingSaleId(null);
    }
  };

  const handlePrintDraft = (draft: Sale) =>
    handlePrintSale(
      draft.id,
      isRtl ? 'تعذرت طباعة مسودة المبيعات.' : 'Could not print sales draft.'
    );

  const handleReprintInvoice = () => {
    if (readOnlyInvoiceId === null) return;
    void handlePrintSale(
      readOnlyInvoiceId,
      isRtl
        ? 'تعذرت إعادة طباعة فاتورة المبيعات.'
        : 'Could not reprint sales invoice.'
    );
  };

  const handleCancelHistoricalInvoice = () => {
    setError(null);
    setProductSearchOpenRowId(null);
    onReadOnlyInvoiceChange?.(null);
    onClearTicket();
  };

  const renderInvoiceColumnCell = (
    column: ErpInvoiceColumn,
    row: ErpSaleRow,
    index: number
  ): React.ReactNode => {
    const detail = rowDetails[index];
    const product = detail.product;
    const selectedUnit = product?.multiUnits?.find((unit) => unit.id === row.unitId);
    const canEdit = invoicePreferences.editableColumns.includes(column);
    const matchingProducts =
      productSearchOpenRowId === row.id ? openRowMatchingProducts : EMPTY_PRODUCT_MATCHES;
    const taxRate = product?.taxRate ?? settings.taxRate;

    switch (column) {
      case 'number':
        return (
          <td
            key={column}
            onDoubleClick={() => {
              if (row.productId === null) return;
              setAdditionalInfoDescription(row.remark);
              setAdditionalInfoSerialNumber(row.serialNumber || '');
              setAdditionalInfoRowId(row.id);
            }}
            title={
              row.productId !== null
                ? (isRtl ? 'انقر مرتين لإضافة معلومات الصنف' : 'Double-click to add item information')
                : undefined
            }
            className={`border-b border-e border-slate-200 px-1 py-1 text-center font-mono text-[10px] text-slate-400 ${
              row.productId !== null ? 'cursor-pointer hover:bg-blue-50' : ''
            }`}
          >
            {index + 1}
          </td>
        );
      case 'barcode':
        return (
          <td key={column} className="border-b border-e border-slate-200 p-0">
            <input
              ref={(el) => setCellRef(row.id, 'barcode', el)}
              data-erp-grid-field="barcode"
              data-erp-first-barcode={index === 0 ? 'true' : undefined}
              type="text"
              value={row.barcode}
              disabled={!canEdit}
              onChange={(event) => {
                updateRow(row.id, {
                  productId: null,
                  barcode: event.target.value,
                  productSearch: '',
                  unitId: '',
                  unitPrice: '',
                });
              }}
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                const query = event.currentTarget.value.trim().toLocaleLowerCase();
                const match = query ? productsByBarcode.get(query) : undefined;
                if (match) {
                  selectBarcodeMatch(row, match);
                } else {
                  focusCell(row.id, 'productSearch', false);
                }
              }}
              aria-label={isRtl ? 'الباركود' : 'Barcode'}
              className="w-full border-0 bg-transparent px-2 py-2 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-blue-600 disabled:text-slate-400"
            />
          </td>
        );
      case 'itemName': {
        const unitConversionDetail =
          product && selectedUnit
            ? formatUnitConversionDetail(selectedUnit.name, selectedUnit.unitsPerBase, product.unit)
            : '';
        return (
          <td key={column} className="border-b border-e border-slate-200 p-0">
            <div className="relative">
              <input
                ref={(el) => setCellRef(row.id, 'productSearch', el)}
                data-erp-grid-field="productSearch"
                type="text"
                value={row.productSearch}
                disabled={!canEdit}
                onChange={(event) => {
                  const nextValue = event.target.value;
                  if (productSearchBlurTimeoutRef.current !== null) {
                    window.clearTimeout(productSearchBlurTimeoutRef.current);
                    productSearchBlurTimeoutRef.current = null;
                  }
                  updateRow(row.id, {
                    productId: null,
                    barcode: '',
                    productSearch: nextValue,
                    unitId: '',
                    unitPrice: '',
                  });
                  setProductSearchOpenRowId(nextValue.trim() ? row.id : null);
                  setActiveSuggestionIndex(0);
                }}
                onFocus={() => {
                  if (productSearchBlurTimeoutRef.current !== null) {
                    window.clearTimeout(productSearchBlurTimeoutRef.current);
                    productSearchBlurTimeoutRef.current = null;
                  }
                  if (row.productId === null && row.productSearch.trim()) {
                    setProductSearchOpenRowId(row.id);
                    setActiveSuggestionIndex(0);
                  }
                }}
                onBlur={() => {
                  if (productSearchBlurTimeoutRef.current !== null) {
                    window.clearTimeout(productSearchBlurTimeoutRef.current);
                  }
                  productSearchBlurTimeoutRef.current = window.setTimeout(() => {
                    productSearchBlurTimeoutRef.current = null;
                    setProductSearchOpenRowId((cur) => (cur === row.id ? null : cur));
                  }, 120);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' && matchingProducts.length > 0) {
                    event.preventDefault();
                    setProductSearchOpenRowId(row.id);
                    setActiveSuggestionIndex((cur) => Math.min(cur + 1, matchingProducts.length - 1));
                  } else if (event.key === 'ArrowUp' && matchingProducts.length > 0) {
                    event.preventDefault();
                    setActiveSuggestionIndex((cur) => Math.max(0, cur - 1));
                  } else if (event.key === 'Enter') {
                    const currentMatches = findProductMatches(event.currentTarget.value);
                    if (currentMatches.length > 0) {
                      event.preventDefault();
                      selectProduct(
                        row,
                        currentMatches[Math.min(activeSuggestionIndex, currentMatches.length - 1)],
                        '',
                        rows[rows.length - 1]?.id === row.id ? 'productSearch' : 'quantity'
                      );
                    } else {
                      event.preventDefault();
                    }
                  } else if (event.key === 'Escape') {
                    setProductSearchOpenRowId(null);
                  }
                }}
                aria-label={isRtl ? 'اسم الصنف' : 'Product name'}
                className="w-full border-0 bg-transparent px-2 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-blue-600 disabled:text-slate-400"
              />
              {unitConversionDetail && (
                <div className="px-2 pb-1 text-[10px] font-semibold text-blue-700">
                  {unitConversionDetail}
                </div>
              )}
              {productSearchOpenRowId === row.id && matchingProducts.length > 0 && canEdit && (
                <div
                  data-erp-product-suggestions-for={row.id}
                  className="absolute left-0 top-full z-20 max-h-72 w-[min(560px,90vw)] min-w-0 overflow-y-auto rounded-b-md border border-slate-200 bg-white shadow-xl sm:min-w-[440px]"
                >
                  {matchingProducts.map((entry, optionIdx) => {
                    const entryTax = entry.taxRate ?? settings.taxRate;
                    const isActive = optionIdx === activeSuggestionIndex;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setActiveSuggestionIndex(optionIdx)}
                        onClick={() => selectProduct(row, entry)}
                        className={`flex w-full items-start justify-between gap-3 border-b border-slate-100 px-3 py-2 text-left text-xs last:border-0 transition-colors ${
                          isActive ? 'bg-blue-700 text-white' : 'hover:bg-slate-100'
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-baseline gap-x-2">
                            <span className={`font-semibold ${isActive ? 'text-white' : 'text-slate-900'}`}>
                              {isRtl ? entry.nameAr || entry.name : entry.name}
                            </span>
                            {((isRtl && entry.name) || (!isRtl && entry.nameAr)) && (
                              <span className={`text-[11px] ${isActive ? 'text-blue-100' : 'text-slate-500'}`} dir={isRtl ? 'ltr' : 'rtl'}>
                                {isRtl ? entry.name : entry.nameAr}
                              </span>
                            )}
                          </span>
                          <span className={`mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] ${isActive ? 'text-blue-100' : 'text-slate-500'}`}>
                            {entry.sku && <span className="font-mono">SKU: {entry.sku}</span>}
                            {entry.barcode && <span className="font-mono">· {entry.barcode}</span>}
                            {entry.category && <span>· {entry.category}</span>}
                            {entry.brand && <span>· {entry.brand}</span>}
                            <span>· {entry.unit}</span>
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className={`block font-mono text-xs font-bold tabular-nums ${isActive ? 'text-white' : 'text-blue-800'}`}>
                            {currency} {entry.retailPrice.toFixed(decimalPlaces)}
                          </span>
                          <span className={`mt-0.5 block font-mono text-[10px] tabular-nums ${isActive ? 'text-blue-100' : 'text-slate-500'}`}>
                            <span className={
                              isActive
                                ? (entry.stock <= 0 ? 'font-semibold text-red-200' : 'text-emerald-200')
                                : (entry.stock <= 0 ? 'font-semibold text-red-600' : 'text-emerald-700')
                            }>
                              {isRtl ? 'مخزون' : 'Stock'}: {entry.stock}
                            </span>
                            {entry.costPrice > 0 && ` · ${isRtl ? 'تكلفة' : 'Cost'}: ${entry.costPrice.toFixed(decimalPlaces)}`}
                            {` · ${isRtl ? 'ض' : 'Tax'} ${entryTax}%`}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </td>
        );
      }
      case 'arabicName':
        return (
          <td key={column} className="border-b border-e border-slate-200 px-2 py-2 text-right text-xs">
            <span dir="rtl" className="block">
              {product?.nameAr || ''}
            </span>
          </td>
        );
      case 'quantity':
        return (
          <td key={column} className={`border-b border-e border-slate-200 p-0 ${detail.exceedsStock ? 'bg-amber-50' : ''}`}>
            <input
              ref={(el) => setCellRef(row.id, 'quantity', el)}
              data-erp-grid-field="quantity"
              type="number"
              min={selectedUnit ? '1' : '0.001'}
              step={selectedUnit ? '1' : 'any'}
              value={row.productId === null && row.quantity === '1' ? '' : row.quantity}
              disabled={!canEdit}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => updateRow(row.id, { quantity: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  focusCell(row.id, 'unitPrice');
                }
              }}
              className="w-full border-0 bg-transparent px-2 py-2 text-right font-mono text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-blue-600 disabled:text-slate-400"
            />
          </td>
        );
      case 'unit':
        return (
          <td key={column} className="border-b border-e border-slate-200 p-0">
            <select
              ref={(el) => setCellRef(row.id, 'unit', el)}
              data-erp-grid-field="unit"
              disabled={!product || !canEdit}
              value={row.unitId}
              onChange={(event) => {
                if (!product) return;
                const unit = getUnitDetails(product, event.target.value);
                const selected = product.multiUnits?.find((entry) => entry.id === event.target.value);
                updateRow(row.id, {
                  unitId: event.target.value,
                  barcode: selected?.barcode || product.barcode,
                  unitPrice: formatErpUnitRate(
                    convertErpUnitPriceTaxMode(
                      unit.price,
                      product.taxRate ?? settings.taxRate,
                      settings.taxType,
                      invoiceTaxType
                    ),
                    rateDecimalPlaces
                  ),
                });
              }}
              className="w-full border-0 bg-transparent px-1.5 py-2 text-xs disabled:text-slate-400 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-blue-600"
            >
              {product && <option value="">{product.unit}</option>}
              {product?.multiUnits?.map((unit) => (
                <option key={unit.id} value={unit.id}>{unit.name}</option>
              ))}
              {!product && <option value=""></option>}
            </select>
          </td>
        );
      case 'itemCost':
        return (
          <td key={column} className="border-b border-e border-slate-200 px-2 py-2 text-right font-mono tabular-nums text-slate-600">
            {product ? detail.costInUnit.toFixed(decimalPlaces) : ''}
          </td>
        );
      case 'rate':
        return (
          <td key={column} className={`border-b border-e border-slate-200 p-0 ${detail.belowCost ? 'bg-red-50' : ''}`}>
            <input
              ref={(el) => setCellRef(row.id, 'unitPrice', el)}
              data-erp-grid-field="unitPrice"
              type="number"
              min="0"
              step={rateStep}
              value={row.unitPrice}
              disabled={!canEdit}
              onFocus={(event) => event.currentTarget.select()}
              onBlur={(event) => {
                if (!event.currentTarget.value.trim()) return;
                const amount = Number(event.currentTarget.value);
                if (!Number.isFinite(amount)) return;
                const formattedRate = formatErpUnitRate(amount, rateDecimalPlaces);
                if (formattedRate !== row.unitPrice) {
                  updateRow(row.id, { unitPrice: formattedRate });
                }
              }}
              onChange={(event) => updateRow(row.id, { unitPrice: event.target.value })}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                const amount = Number(row.unitPrice);
                if (!Number.isFinite(amount) || amount <= 0) {
                  setError(
                    isRtl
                      ? 'أدخل مبلغاً صالحاً أكبر من صفر قبل المتابعة.'
                      : 'Enter a valid amount greater than zero before continuing.'
                  );
                  focusCell(row.id, 'unitPrice', false);
                  return;
                }
                setError(null);
                const nextRow = rows[index + 1];
                if (nextRow) focusCell(nextRow.id, 'barcode', false);
                else addRow('barcode');
              }}
              title={detail.belowCost ? (isRtl ? 'أقل من سعر التكلفة' : 'Below cost price') : undefined}
              className={`w-full border-0 bg-transparent px-2 py-2 text-right font-mono text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-blue-600 disabled:text-slate-400 ${
                detail.belowCost ? 'font-semibold text-red-700' : ''
              }`}
            />
            {detail.belowCost && (
              <div
                role="status"
                className="flex items-center gap-1 px-2 pb-1 text-[9px] font-semibold text-red-700"
              >
                <AlertCircle className="h-3 w-3 shrink-0" />
                <span>{isRtl ? 'أقل من التكلفة' : 'Below cost'}</span>
              </div>
            )}
          </td>
        );
      case 'subtotal':
        return (
          <td key={column} className="border-b border-e border-slate-200 px-2 py-2 text-right font-mono tabular-nums text-slate-700">
            {product ? detail.subtotal.toFixed(decimalPlaces) : ''}
          </td>
        );
      case 'taxRate':
        return (
          <td key={column} className="border-b border-e border-slate-200 px-2 py-2 text-right font-mono tabular-nums text-slate-600">
            {product ? `${taxRate}%` : ''}
          </td>
        );
      case 'tax':
        return (
          <td key={column} className="border-b border-e border-slate-200 px-2 py-2 text-right font-mono tabular-nums text-slate-700">
            {product ? detail.taxAmount.toFixed(decimalPlaces) : ''}
          </td>
        );
      case 'stock':
        return (
          <td key={column} className={`border-b border-e border-slate-200 px-2 py-2 text-right font-mono tabular-nums ${detail.exceedsStock ? 'font-semibold text-amber-700' : 'text-slate-600'}`}>
            {product ? detail.stockInUnit.toFixed(decimalPlaces) : ''}
          </td>
        );
      case 'total':
        return (
          <td key={column} className="border-b border-e border-slate-200 px-2 py-2 text-right font-mono font-semibold tabular-nums text-slate-900">
            {product ? detail.total.toFixed(decimalPlaces) : ''}
          </td>
        );
      case 'delete':
        return (
          <td key={column} className="border-b border-slate-200 px-1 py-1 text-center">
            {row.productId !== null && (
              <button
                type="button"
                disabled={rows.length === 1}
                onClick={() => setRows((current) => current.filter((entry) => entry.id !== row.id))}
                aria-label={isRtl ? 'حذف الصنف' : 'Remove product'}
                className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-30"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </td>
        );
      default:
        return null;
    }
  };

  return (
    <section className="entry-grid-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-x-auto overflow-y-hidden bg-slate-100/70 text-slate-900">
      <div className="mx-auto flex min-h-0 min-w-0 w-full max-w-[1440px] flex-1 flex-col border-x border-slate-200 bg-white">
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold text-slate-900">
                  {isSalesQuotationMode
                    ? isRtl
                      ? 'إدخال عرض سعر'
                      : 'Sales Quotation Entry'
                    : isSalesOrderMode
                      ? isRtl
                        ? 'إدخال طلب مبيعات'
                        : 'Sales Order Entry'
                      : isRtl
                        ? 'فاتورة مبيعات'
                        : 'Sales Invoice Entry'}
                </h1>
                <span className="inline-flex items-center rounded-md border border-violet-200 bg-violet-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-violet-800">
                  {isSalesQuotationMode
                    ? ticket.editingReceiptNumber || upcomingSalesQuotationNumber
                    : isSalesOrderMode
                      ? ticket.editingReceiptNumber || upcomingSalesOrderNumber
                      : isEditingDraft && editingSaleRecord
                        ? isRtl
                          ? `مسودة ${editingSaleRecord.receiptNumber}`
                          : `Draft ${editingSaleRecord.receiptNumber}`
                        : isRtl
                          ? `فاتورة #${ticket.tabNumber}`
                          : ticket.label}
                </span>
                {isSalesQuotationMode && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                    <span>{isRtl ? 'عنوان العرض:' : 'Header:'}</span>
                    <input
                      type="text"
                      value={quotationHeader}
                      onChange={(event) => setQuotationHeader(event.target.value)}
                      placeholder="Sales Quotation"
                      aria-label={isRtl ? 'عنوان عرض السعر' : 'Quotation Header'}
                      className="h-7 w-44 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </label>
                )}
                {!isNonSaleDocumentMode && (headerInvoiceNumber || invoiceHistory.length > 0) && (
                  <div
                    dir={isRtl ? 'rtl' : 'ltr'}
                    data-erp-invoice-navigation
                    className="inline-flex items-center gap-1"
                  >
                    <button
                      type="button"
                      disabled={!canViewPreviousInvoice}
                      onClick={() => navigateInvoiceHistory('previous')}
                      aria-label={isRtl ? 'الفاتورة السابقة' : 'Previous invoice'}
                      title={isRtl ? 'الفاتورة السابقة' : 'Previous invoice'}
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-800">
                      <span
                        role={onOpenSalesHistory && headerInvoiceNumber ? 'button' : undefined}
                        tabIndex={onOpenSalesHistory && headerInvoiceNumber ? 0 : undefined}
                        onDoubleClick={
                          onOpenSalesHistory && headerInvoiceNumber ? onOpenSalesHistory : undefined
                        }
                        onKeyDown={
                          onOpenSalesHistory && headerInvoiceNumber
                            ? (event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  onOpenSalesHistory();
                                }
                              }
                            : undefined
                        }
                        title={
                          onOpenSalesHistory && headerInvoiceNumber
                            ? isRtl
                              ? 'انقر مرتين لفتح سجل المبيعات'
                              : 'Double-click to open Sales History'
                            : undefined
                        }
                        aria-label={
                          onOpenSalesHistory && headerInvoiceNumber
                            ? isRtl
                              ? 'افتح سجل المبيعات'
                              : 'Open Sales History'
                            : undefined
                        }
                        className={
                          onOpenSalesHistory && headerInvoiceNumber
                            ? 'cursor-pointer rounded-sm hover:bg-sky-100 focus:outline-none focus:ring-2 focus:ring-sky-300'
                            : undefined
                        }
                      >
                        {isRtl
                          ? `رقم الفاتورة ${headerInvoiceNumber || '—'}`
                          : `Invoice ${headerInvoiceNumber || '—'}`}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={!canViewNextInvoice}
                      onClick={() => navigateInvoiceHistory('next')}
                      aria-label={isRtl ? 'الفاتورة التالية' : 'Next invoice'}
                      title={isRtl ? 'الفاتورة التالية' : 'Next invoice'}
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                {isNavigatedInvoiceReadOnly
                  ? isRtl
                    ? 'عرض فقط · اختر تعديل الفاتورة لإجراء تغييرات'
                    : 'Read-only · Choose Edit Invoice to make changes'
                  : isSalesQuotationMode
                    ? isRtl
                      ? 'aptERP · عروض الأسعار · حفظ Alt+S · مسودة Alt+D'
                      : 'aptERP · Sales Quotations · Save Alt+S · Draft Alt+D'
                    : isSalesOrderMode
                      ? isRtl
                        ? 'aptERP · طلبات المبيعات · حفظ Alt+S · مسودة Alt+D'
                        : 'aptERP · Sales Orders · Save Alt+S · Draft Alt+D'
                      : isRtl
                        ? 'aptERP · المبيعات · حفظ Alt+S · مسودة Alt+D'
                        : 'aptERP · Sales · Save Alt+S · Draft Alt+D'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {!isNonSaleDocumentMode && (onOpenSalesOrders || onOpenSalesQuotations || onOpenSalesReturn) && (
              <div
                ref={createMenuRef}
                className="relative"
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setCreateMenuOpen(false);
                  }
                }}
              >
                <button
                  type="button"
                  onClick={() => setCreateMenuOpen((open) => !open)}
                  aria-expanded={createMenuOpen}
                  aria-haspopup="menu"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-blue-600 bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isRtl ? 'إنشاء' : 'Create'}</span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-85" />
                </button>
                {createMenuOpen && (
                  <div
                    role="menu"
                    className={`absolute top-full z-40 mt-1.5 w-48 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg ${
                      isRtl ? 'left-0' : 'right-0'
                    }`}
                  >
                    {onOpenSalesOrders && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setCreateMenuOpen(false);
                          onOpenSalesOrders();
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-start text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-800"
                      >
                        <ClipboardList className="h-3.5 w-3.5 text-blue-600" />
                        <span>{isRtl ? 'طلب مبيعات' : 'Sales Order'}</span>
                      </button>
                    )}
                    {onOpenSalesQuotations && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setCreateMenuOpen(false);
                          onOpenSalesQuotations();
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-start text-xs font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-800"
                      >
                        <FileText className="h-3.5 w-3.5 text-emerald-600" />
                        <span>{isRtl ? 'عرض سعر' : 'Sales Quotation'}</span>
                      </button>
                    )}
                    {onOpenSalesReturn && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setCreateMenuOpen(false);
                          onOpenSalesReturn();
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-start text-xs font-medium text-slate-700 hover:bg-amber-50 hover:text-amber-800"
                      >
                        <RotateCcw className="h-3.5 w-3.5 text-amber-600" />
                        <span>{isRtl ? 'مرتجع مبيعات' : 'Sales Return'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setColumnEditorOpen(false);
                setSettingsModalOpen(true);
              }}
              title={isRtl ? 'إعدادات فاتورة المبيعات' : 'Sales invoice settings'}
              aria-label={isRtl ? 'إعدادات فاتورة المبيعات' : 'Sales invoice settings'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            >
              <Settings className="h-4 w-4" />
            </button>
            {isNavigatedInvoiceReadOnly && canEditInvoice && (
              <button
                type="button"
                onClick={() => onReadOnlyInvoiceChange?.(null)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
              >
                <Edit2 className="h-3.5 w-3.5" />
                {isRtl ? 'تعديل الفاتورة' : 'Edit Invoice'}
              </button>
            )}
            {isNavigatedInvoiceReadOnly && readOnlyInvoiceId !== null && (
              <button
                type="button"
                disabled={printingSaleId === readOnlyInvoiceId}
                onClick={handleReprintInvoice}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                title={isRtl ? 'إعادة طباعة الفاتورة' : 'Reprint Invoice'}
              >
                {printingSaleId === readOnlyInvoiceId ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Printer className="h-3.5 w-3.5" />
                )}
                {isRtl ? 'إعادة طباعة' : 'Reprint'}
              </button>
            )}
            {!isNonSaleDocumentMode && onOpenSalesHistory && (
              <button
                type="button"
                onClick={onOpenSalesHistory}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <History className="h-3.5 w-3.5" />
                {isRtl ? 'سجل المبيعات' : 'Sales History'}
              </button>
            )}
            {!isSalesQuotationMode && (
              <button
                type="button"
                onClick={() => setPendingOrdersModalOpen(true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-900 hover:bg-blue-100"
              >
                <ClipboardList className="h-3.5 w-3.5" />
                <span>{isRtl ? 'الطلبات المعلقة' : 'Pending Orders'}</span>
                {salesOrders.filter((o) => o.status === 'draft' || o.status === 'confirmed').length > 0 && (
                  <span className="rounded-full bg-blue-200/80 px-1.5 py-0.2 font-mono text-[10px] font-bold text-blue-950">
                    {salesOrders.filter((o) => o.status === 'draft' || o.status === 'confirmed').length}
                  </span>
                )}
              </button>
            )}
            {isSalesQuotationMode && (
              <button
                type="button"
                onClick={() => setQuotationDetailsModalOpen(true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-900 hover:bg-blue-100"
              >
                <ClipboardList className="h-3.5 w-3.5" />
                <span>{isRtl ? 'التفاصيل' : 'Details'}</span>
                {quotationExtraDetails.length > 0 && (
                  <span className="rounded-full bg-blue-200/80 px-1.5 py-0.2 font-mono text-[10px] font-bold text-blue-950">
                    {quotationExtraDetails.length}
                  </span>
                )}
              </button>
            )}
            {isSalesQuotationMode && (
              <button
                type="button"
                disabled={!hasBillableRow}
                onClick={() => {
                  const printableRows = rows.filter(
                    (row) => row.productId !== null && Number(row.quantity) > 0
                  );
                  const previewQuotation: SalesQuotation = {
                    id: ticket.editingSaleId || 0,
                    quotationNumber: ticket.editingReceiptNumber || upcomingSalesQuotationNumber,
                    quotationHeader: quotationHeader.trim() || 'Sales Quotation',
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                    quotationDate: invoiceDate || new Date().toISOString().slice(0, 10),
                    validUntilDate: validUntilDate || undefined,
                    status: 'sent',
                    customerId: customer?.id,
                    customerName: customer?.name || settings.defaultCustomer || 'Walk-in Customer',
                    customerPhone: customer?.phone || undefined,
                    customerTaxNumber: customer?.vatNumber || undefined,
                    invoiceType: customer?.vatNumber ? 'b2b' : 'b2c',
                    taxType: invoiceTaxType,
                    subtotal: totals.subtotal,
                    discountAmount: totals.discountAmount,
                    taxAmount: totals.tax,
                    total: totals.total,
                    paymentMethod,
                    notes: notes.trim() || undefined,
                    cashierName,
                    extraDetails: quotationExtraDetails,
                    items: printableRows.map((row, idx) => {
                      const prod = products.find((p) => p.id === row.productId);
                      const qty = Number(row.quantity);
                      const price = Number(row.unitPrice);
                      const lineGross = qty * price;
                      const rate = prod?.taxRate ?? settings.taxRate ?? 15;
                      const lineTax =
                        invoiceTaxType === 'inclusive'
                          ? rate > 0
                            ? Math.round(((lineGross * rate) / (100 + rate) + Number.EPSILON) * 100) / 100
                            : 0
                          : rate > 0
                            ? Math.round(((lineGross * rate) / 100 + Number.EPSILON) * 100) / 100
                            : 0;
                      return {
                        id: idx + 1,
                        quotationId: ticket.editingSaleId || 0,
                        productId: row.productId!,
                        sku: row.barcode || prod?.sku || '',
                        productName: prod?.name || row.productSearch,
                        nameAr: prod?.nameAr,
                        quantity: qty,
                        unitPrice: price,
                        discountAmount: 0,
                        taxAmount: lineTax,
                        lineTotal: invoiceTaxType === 'inclusive' ? lineGross : lineGross + lineTax,
                        unitName: prod ? getUnitDetails(prod, row.unitId).name : undefined,
                      };
                    }),
                  };
                  handlePrintQuotation(previewQuotation);
                }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{isRtl ? 'طباعة العرض' : 'Print'}</span>
              </button>
            )}
            {isSalesQuotationMode && ticket.editingSaleId && onConvertSalesQuotationToOrder && (
              <button
                type="button"
                disabled={convertingQuotationId === ticket.editingSaleId}
                onClick={async () => {
                  if (!ticket.editingSaleId) return;
                  setConvertingQuotationId(ticket.editingSaleId);
                  setError(null);
                  try {
                    const { quotation, order } = await onConvertSalesQuotationToOrder(ticket.editingSaleId);
                    onCompleteTicket();
                    setQuotationHeader('Sales Quotation');
                    setValidUntilDate('');
                    setSalesQuotationSavedNotice(
                      isRtl
                        ? `تم تحويل عرض السعر ${quotation.quotationNumber} إلى طلب مبيعات ${order.orderNumber}`
                        : `Converted ${quotation.quotationNumber} to Sales Order ${order.orderNumber}`
                    );
                  } catch (err) {
                    setError(
                      err instanceof Error
                        ? err.message
                        : isRtl
                          ? 'فشل تحويل عرض السعر إلى طلب مبيعات.'
                          : 'Failed to convert quotation to sales order.'
                    );
                  } finally {
                    setConvertingQuotationId(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-violet-300 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-900 hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ClipboardList className="h-3.5 w-3.5" />
                <span>{isRtl ? 'تحويل لطلب مبيعات' : 'Convert to Sales Order'}</span>
              </button>
            )}
            {(isSalesQuotationMode || (isSalesOrderMode && salesQuotations.some((q) => q.status === 'draft' || q.status === 'sent'))) && (
              <button
                type="button"
                onClick={() => {
                  setQuotationsModalFilter('pending');
                  setQuotationsModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>{isRtl ? 'المعلقة' : 'Pending'}</span>
                {salesQuotations.filter((q) => q.status === 'draft' || q.status === 'sent').length > 0 && (
                  <span className="rounded-full bg-emerald-200/80 px-1.5 py-0.2 font-mono text-[10px] font-bold text-emerald-950">
                    {salesQuotations.filter((q) => q.status === 'draft' || q.status === 'sent').length}
                  </span>
                )}
              </button>
            )}
            {isSalesQuotationMode && (
              <button
                type="button"
                onClick={() => setQuotationHistoryModalOpen(true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <History className="h-3.5 w-3.5" />
                <span>{isRtl ? 'عروض الأسعار السابقة' : 'Past Quotations'}</span>
                {salesQuotations.filter((q) => q.status === 'accepted' || q.status === 'invoiced' || q.status === 'cancelled').length > 0 && (
                  <span className="rounded-full bg-slate-200 px-1.5 py-0.2 font-mono text-[10px] font-bold text-slate-800">
                    {salesQuotations.filter((q) => q.status === 'accepted' || q.status === 'invoiced' || q.status === 'cancelled').length}
                  </span>
                )}
              </button>
            )}
            {!isNonSaleDocumentMode && (
              <button
                type="button"
                onClick={() => setDraftsModalOpen(true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>{isRtl ? 'المسودات' : 'Drafts'}</span>
                {draftSales.length > 0 && (
                  <span className="rounded-full bg-amber-200/80 px-1.5 py-0.2 font-mono text-[10px] font-bold text-amber-950">
                    {draftSales.length}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              disabled={saving || isNavigatedInvoiceReadOnly}
              onClick={clearDraft}
              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {isRtl ? 'مسح' : 'Clear'}
            </button>
          </div>
        </header>

        <form
          ref={formRef}
          onSubmit={(event) => event.preventDefault()}
          className="flex min-h-0 min-w-0 flex-1 flex-col"
        >
          <fieldset
            disabled={isNavigatedInvoiceReadOnly}
            className="flex min-h-0 min-w-0 flex-1 flex-col"
          >
          <div className="grid shrink-0 grid-cols-1 gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <div className="relative min-w-0 lg:col-span-2">
              <label htmlFor="erp-sale-customer" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                {isRtl ? 'العميل' : 'Customer'}
              </label>
              <div className="flex items-center gap-1.5">
                <div className="relative min-w-0 flex-1">
                  <Search className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 ${isRtl ? 'right-2.5' : 'left-2.5'}`} />
                  <input
                    id="erp-sale-customer"
                    type="text"
                    autoComplete="off"
                    value={
                      customerSearchOpen
                        ? customerSearch
                        : customer
                          ? (isRtl ? customer.nameAr || customer.name : customer.name)
                          : ''
                    }
                    onFocus={() => {
                      setCustomerSearch('');
                      setCustomerSearchOpen(true);
                    }}
                    onClick={() => {
                      if (!customerSearchOpen) {
                        setCustomerSearch('');
                        setCustomerSearchOpen(true);
                      }
                    }}
                    onBlur={() => window.setTimeout(() => setCustomerSearchOpen(false), 120)}
                    onChange={(event) => {
                      setCustomerSearch(event.target.value);
                      setCustomerSearchOpen(true);
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter') return;
                      event.preventDefault();
                      event.stopPropagation();
                      const query = customerSearch.trim();
                      if (!customerSearchOpen || !query) {
                        setCustomerSearchOpen(false);
                        return;
                      }
                      const match = filteredCustomers[0];
                      if (!match) return;
                      setCustomerId(match.id);
                      setCustomerSearch('');
                      setCustomerSearchOpen(false);
                    }}
                    placeholder={isRtl ? 'ابحث عن العميل بالاسم أو الهاتف...' : 'Search customer by name or phone...'}
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={customerSearchOpen}
                    className={`w-full rounded border border-slate-200 bg-white py-1.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none ${isRtl ? 'pr-8 pl-7' : 'pl-8 pr-7'}`}
                  />
                  {customerId !== null && (
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setCustomerId(null);
                        setCustomerSearch('');
                      }}
                      aria-label={isRtl ? 'مسح العميل' : 'Clear customer'}
                      className={`absolute top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 ${isRtl ? 'left-2' : 'right-2'}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {customerSearchOpen && (
                    <div className="absolute inset-x-0 top-full z-30 mt-0.5 max-h-56 overflow-y-auto rounded border border-slate-200 bg-white shadow-lg">
                      {filteredCustomers.length ? filteredCustomers.map((entry) => (
                        <button
                          key={entry.id}
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            setCustomerId(entry.id);
                            setCustomerSearch('');
                            setCustomerSearchOpen(false);
                          }}
                          className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs last:border-0 hover:bg-blue-50"
                        >
                          <span className="truncate font-medium text-slate-900">
                            {isRtl ? entry.nameAr || entry.name : entry.name}
                          </span>
                          {entry.phone && <span className="shrink-0 font-mono text-[10px] text-slate-500">{entry.phone}</span>}
                        </button>
                      )) : (
                        <div className="px-3 py-2 text-xs text-slate-500">
                          {isRtl ? 'لا يوجد عميل مطابق' : 'No matching customers'}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCustomerSearchOpen(false);
                    setCustomerModalOpen(true);
                  }}
                  title={isRtl ? 'إضافة عميل جديد' : 'Add new customer'}
                  aria-label={isRtl ? 'إضافة عميل جديد' : 'Add new customer'}
                  className="inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded border border-slate-200 bg-white text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="erp-sale-date" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                {isSalesQuotationMode
                  ? (isRtl ? 'تاريخ العرض' : 'Quotation Date')
                  : (isRtl ? 'تاريخ الفاتورة' : 'Invoice Date')}
              </label>
              <AppDateInput
                id="erp-sale-date"
                value={invoiceDate}
                disabled={!isSalesQuotationMode && !invoicePreferences.allowInvoiceDateEdit}
                onChange={setInvoiceDate}
                className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            {isSalesQuotationMode ? (
              <div>
                <label htmlFor="erp-quotation-valid-until" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                  {isRtl ? 'صالح حتى' : 'Valid Until'}
                </label>
                <AppDateInput
                  id="erp-quotation-valid-until"
                  value={validUntilDate}
                  onChange={setValidUntilDate}
                  className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="erp-sale-payment" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                  {isRtl ? 'طريقة الدفع' : 'Payment Method'}
                </label>
                <select
                  id="erp-sale-payment"
                  value={paymentMethod}
                  onChange={(event) => setPaymentMethod(event.target.value as 'Cash' | 'Card' | 'Credit')}
                  className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
                >
                  <option value="Cash">{isRtl ? 'نقداً' : 'Cash'}</option>
                  <option value="Card">{isRtl ? 'بطاقة' : 'Card'}</option>
                  <option value="Credit">{isRtl ? 'آجل' : 'Credit'}</option>
                </select>
              </div>
            )}

            <div>
              <label htmlFor="erp-sale-employee" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                {isRtl ? 'الموظف' : 'Employee'}
              </label>
              <input
                id="erp-sale-employee"
                type="text"
                disabled={isNavigatedInvoiceReadOnly}
                value={employeeName}
                onChange={(event) => setEmployeeName(event.target.value)}
                placeholder={isRtl ? 'اسم الموظف...' : 'Employee name...'}
                className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>

          {error && (
            <div role="alert" className="flex shrink-0 items-start gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}
          {salesOrderSavedNotice && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800">
              <span>{salesOrderSavedNotice}</span>
              <button
                type="button"
                onClick={() => setSalesOrderSavedNotice(null)}
                className="text-emerald-700 hover:text-emerald-950"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {salesQuotationSavedNotice && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800">
              <span>{salesQuotationSavedNotice}</span>
              <button
                type="button"
                onClick={() => setSalesQuotationSavedNotice(null)}
                className="text-emerald-700 hover:text-emerald-950"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div
            data-erp-invoice-grid
            className="entry-grid-scroll min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain bg-white"
          >
            <table className={`w-full min-w-[1160px] table-fixed border-collapse ${isRtl ? 'text-right' : 'text-left'}`}>
              <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  {invoicePreferences.columnOrder
                    .filter((column) => invoicePreferences.visibleColumns.includes(column))
                    .map((column) => (
                      <th
                        key={column}
                        className={`relative border-b border-e border-slate-300 px-2 py-2 ${
                          column === 'number' || column === 'delete'
                            ? 'text-center'
                            : column === 'taxRate' ||
                                column === 'itemCost' ||
                                column === 'rate' ||
                                column === 'subtotal' ||
                                column === 'tax' ||
                                column === 'stock' ||
                                column === 'total'
                              ? 'text-right'
                              : ''
                        }`}
                        style={{
                          width: invoicePreferences.columnWidths[column],
                          minWidth: invoicePreferences.columnWidths[column],
                        }}
                      >
                        {isRtl ? ERP_COLUMN_LABELS[column].ar : ERP_COLUMN_LABELS[column].en}
                        <div
                          role="separator"
                          aria-orientation="vertical"
                          aria-label={`${isRtl ? ERP_COLUMN_LABELS[column].ar : ERP_COLUMN_LABELS[column].en} ${
                            isRtl ? 'تغيير العرض' : 'column width'
                          }`}
                          aria-valuemin={ERP_MIN_COLUMN_WIDTH}
                          aria-valuemax={ERP_MAX_COLUMN_WIDTH}
                          aria-valuenow={invoicePreferences.columnWidths[column]}
                          tabIndex={0}
                          onPointerDown={(event) => startInvoiceColumnResize(column, event)}
                          onPointerMove={moveInvoiceColumnResize}
                          onPointerUp={finishInvoiceColumnResize}
                          onPointerCancel={cancelInvoiceColumnResize}
                          onClick={(event) => event.stopPropagation()}
                          onKeyDown={(event) => {
                            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                            event.preventDefault();
                            const offset: -1 | 1 = event.key === 'ArrowRight' ? 1 : -1;
                            resizeInvoiceColumnByKeyboard(column, offset);
                          }}
                          className={`absolute inset-y-0 z-20 w-1 touch-none cursor-col-resize bg-transparent hover:bg-blue-500/60 active:bg-blue-600 ${
                            isRtl ? 'left-0' : 'right-0'
                          }`}
                        />
                      </th>
                    ))}
                </tr>
              </thead>
              <tbody className="text-xs">
                {rows.map((row, index) => (
                  <tr
                    key={row.id}
                    data-erp-sale-row={row.id}
                    className="hover:bg-slate-50/70"
                    onFocusCapture={() => {
                      setActiveRowId(row.id);
                      setProductSummaryDismissedRowId(null);
                    }}
                    onClick={() => {
                      setActiveRowId(row.id);
                      setProductSummaryDismissedRowId(null);
                    }}
                    onKeyDown={(event) => handleGridArrowKeyDown(event, row.id)}
                  >
                    {invoicePreferences.columnOrder
                      .filter((column) => invoicePreferences.visibleColumns.includes(column))
                      .map((column) => renderInvoiceColumnCell(column, row, index))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {showProductSummary && activeProduct && activeInvoiceRow &&
            createPortal(
              <section
                dir={isRtl ? 'rtl' : 'ltr'}
                role="dialog"
                aria-labelledby="erp-active-product-details-title"
                className="fixed bottom-4 left-4 z-[110] h-40 max-h-[calc(100vh-2rem)] w-[min(64rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xl"
              >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 id="erp-active-product-details-title" className="text-xs font-bold text-slate-800">
                    {isRtl ? 'ملخص المنتج' : 'Product Summary'}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  {activeProduct.imageData && (
                    <img
                      src={activeProduct.imageData}
                      alt={activeProduct.name}
                      className="h-10 w-10 shrink-0 rounded border border-slate-200 bg-white object-contain"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setProductSummaryDismissedRowId(activeInvoiceRow.id)}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    aria-label={isRtl ? 'إغلاق ملخص المنتج' : 'Close product summary'}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div dir="ltr" className="grid min-w-0 gap-3">
                <div dir={isRtl ? 'rtl' : 'ltr'} className="min-w-0">
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[10px] sm:grid-cols-3 lg:grid-cols-6">
                {[
                  [isRtl ? 'الاسم بالإنجليزية' : 'English Name', activeProduct.name],
                  [isRtl ? 'الاسم بالعربية' : 'Arabic Name', activeProduct.nameAr || '—'],
                  ['SKU', activeProduct.sku || '—'],
                  [isRtl ? 'الباركود' : 'Barcode', activeProduct.barcode || '—'],
                  [isRtl ? 'الفئة' : 'Category', activeProduct.category || '—'],
                  [isRtl ? 'العلامة التجارية' : 'Brand', activeProduct.brand || '—'],
                  [isRtl ? 'الوحدة' : 'Unit', activeProduct.unit || '—'],
                  [isRtl ? 'المخزون' : 'Stock', activeProduct.stock],
                  [
                    isRtl ? 'سعر التكلفة (بدون الضريبة)' : 'Cost Price (excl. tax)',
                    `${currency} ${activeProduct.costPrice.toFixed(decimalPlaces)}`,
                  ],
                  [
                    isRtl ? 'سعر التكلفة (شامل الضريبة)' : 'Cost Price (incl. tax)',
                    `${currency} ${calculateSalesTax(
                      [{ amount: activeProduct.costPrice, taxRate: activeProduct.taxRate ?? settings.taxRate }],
                      0,
                      'exclusive'
                    ).total.toFixed(decimalPlaces)}`,
                  ],
                  [isRtl ? 'سعر البيع' : 'Retail Price', `${currency} ${activeProduct.retailPrice.toFixed(decimalPlaces)}`],
                  [isRtl ? 'الضريبة' : 'Tax Rate', `${(activeProduct.taxRate ?? settings.taxRate).toFixed(2)}%`],
                  [isRtl ? 'معرّف الصنف' : 'Product ID', activeProduct.id],
                  [
                    isRtl ? 'الباركودات الإضافية' : 'Additional Barcodes',
                    activeProduct.additionalBarcodes?.map((entry) => entry.barcode).filter(Boolean).join(', ') || '—',
                  ],
                  [
                    isRtl ? 'الوحدات المتعددة' : 'Multi-units',
                    activeProduct.multiUnits?.map((unit) =>
                      `${unit.name}: ${unit.unitsPerBase} ${activeProduct.unit}, ${currency} ${(unit.price == null ? activeProduct.retailPrice * unit.unitsPerBase : unit.price).toFixed(decimalPlaces)}`
                    ).join(' · ') || '—',
                  ],
                  [
                    isRtl ? 'النكهات' : 'Flavors',
                    activeProduct.flavors?.map((flavor) =>
                      flavor.price == null ? flavor.name : `${flavor.name} (${currency} ${flavor.price.toFixed(decimalPlaces)})`
                    ).join(', ') || '—',
                  ],
                  ...(activeProduct.enableFlavors ? [[isRtl ? 'النكهات مفعلة' : 'Flavors Enabled', isRtl ? 'نعم' : 'Yes']] : []),
                  ...(activeProduct.requiresItinerary ? [[isRtl ? 'يتطلب تفاصيل رحلة' : 'Requires Itinerary', isRtl ? 'نعم' : 'Yes']] : []),
                  ...(activeProduct.imageData || activeProduct.imagePath
                    ? [[isRtl ? 'الصورة' : 'Image', activeProduct.imagePath || (isRtl ? 'مرفقة' : 'Attached')]]
                    : []),
                ].filter(([, value]) => value != null && value !== '—' && value !== '').map(([label, value]) => (
                  <div key={String(label)} className="min-w-0">
                    <dt className="font-semibold text-slate-500">{label}</dt>
                    <dd className="break-words text-slate-800">{value}</dd>
                  </div>
                ))}
                  </dl>
                </div>
                <div
                  dir="ltr"
                  className="grid min-w-0 grid-cols-1 gap-3 border-t border-slate-200 pt-2 md:grid-cols-2"
                >
                  {[
                    {
                      key: 'purchases',
                      title: isRtl ? 'سجل المشتريات' : 'Purchase History',
                      emptyMessage: isRtl ? 'لا توجد مشتريات سابقة' : 'No previous purchases',
                      entries: activeProductLedger.purchases,
                      showUnitCost: true,
                      showSoldUnit: false,
                    },
                    {
                      key: 'sales',
                      title: isRtl ? 'سجل المبيعات' : 'Sales History',
                      emptyMessage: isRtl ? 'لا توجد مبيعات سابقة' : 'No previous sales',
                      entries: activeProductLedger.sales,
                      showUnitCost: false,
                      showSoldUnit: true,
                    },
                  ].map((section) => (
                    <section key={section.key} dir={isRtl ? 'rtl' : 'ltr'} className="min-w-0">
                      <h3 className="mb-1 text-[10px] font-bold text-slate-700">{section.title}</h3>
                      {section.entries.length > 0 ? (
                        <div className="overflow-x-auto">
                          <table className={`w-full text-[10px] ${isRtl ? 'text-right' : 'text-left'}`}>
                            <thead className="text-slate-500">
                              <tr>
                                <th className="px-1 py-1 font-semibold">{isRtl ? 'التاريخ' : 'Date'}</th>
                                <th className="px-1 py-1 font-semibold">{isRtl ? 'الفاتورة' : 'Invoice'}</th>
                                <th className="px-1 py-1 font-semibold">{isRtl ? 'الطرف' : 'Party'}</th>
                                {section.showSoldUnit && (
                                  <th className="px-1 py-1 font-semibold">{isRtl ? 'الوحدة' : 'Unit'}</th>
                                )}
                                <th className="px-1 py-1 font-semibold">{isRtl ? 'الكمية' : 'Qty'}</th>
                                {section.showUnitCost && (
                                  <th className="px-1 py-1 font-semibold">
                                    {isRtl ? 'تكلفة الوحدة' : 'Unit Cost'}
                                  </th>
                                )}
                                <th className="px-1 py-1 text-right font-semibold">{isRtl ? 'الإجمالي' : 'Total'}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {section.entries.map((entry) => (
                                <tr key={entry.id} className="border-t border-slate-200 text-slate-700">
                                  <td className="px-1 py-1">{new Date(entry.date).toLocaleDateString()}</td>
                                  <td className="px-1 py-1">{entry.invoiceNumber}</td>
                                  <td className="px-1 py-1">{entry.party}</td>
                                  {section.showSoldUnit && (
                                    <td className="px-1 py-1">{entry.unitName || '—'}</td>
                                  )}
                                  <td className="px-1 py-1">{entry.quantity}</td>
                                  {section.showUnitCost && (
                                    <td className="px-1 py-1">
                                      {entry.unitCost === null
                                        ? '—'
                                        : `${currency} ${entry.unitCost.toFixed(decimalPlaces)}`}
                                    </td>
                                  )}
                                  <td className="px-1 py-1 text-right">
                                    {`${currency} ${entry.total.toFixed(decimalPlaces)}`}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="text-[10px] text-slate-500">{section.emptyMessage}</p>
                      )}
                    </section>
                  ))}
                </div>
              </div>
              </section>,
              document.body
            )}

          </fieldset>
          <footer className="sticky bottom-0 z-20 grid min-w-0 shrink-0 grid-cols-1 gap-x-6 gap-y-2 border-t border-slate-200 bg-white/95 px-2 pt-2 pb-14 shadow-[0_-8px_16px_-12px_rgba(15,23,42,0.25)] backdrop-blur sm:px-4 sm:py-3 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.75fr)]">
            <div className="grid min-w-0 grid-cols-2 items-end gap-2 sm:grid-cols-3 sm:gap-3">
              {customer && (
                <button
                  type="button"
                  disabled={!onOpenCustomerLedger}
                  onClick={() => onOpenCustomerLedger?.(customer.id)}
                  aria-label={
                    isRtl
                      ? `فتح دفتر الأستاذ للعميل ${customer.nameAr || customer.name}`
                      : `Open ledger for ${customer.name}`
                  }
                  title={onOpenCustomerLedger ? (isRtl ? 'فتح دفتر العميل' : 'Open customer ledger') : undefined}
                  className={`col-span-2 flex min-w-0 items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-start font-[inherit] sm:col-span-3 ${
                    onOpenCustomerLedger
                      ? 'cursor-pointer transition-colors hover:border-blue-300 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500'
                      : 'cursor-default disabled:opacity-100'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900">
                      {isRtl ? customer.nameAr || customer.name : customer.name}
                    </p>
                    <div className="mt-0.5 flex min-w-0 flex-wrap gap-x-3 text-[10px] text-slate-500">
                      {customer.phone && <span>{customer.phone}</span>}
                      {customer.email && <span className="truncate">{customer.email}</span>}
                      {customer.vatNumber && (
                        <span>
                          {isRtl ? 'الرقم الضريبي' : 'VAT'}: {customer.vatNumber}
                        </span>
                      )}
                      {(customer.address || customer.city) && (
                        <span className="truncate">{customer.address || customer.city}</span>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-end">
                    <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">
                      {isRtl ? 'الرصيد المستحق' : 'Pending Balance'}
                    </p>
                    <p className={`font-mono text-xs font-bold tabular-nums ${
                      customerPendingBalance > 0 ? 'text-red-700' : 'text-slate-700'
                    }`}>
                      {currency} {customerPendingBalance.toFixed(decimalPlaces)}
                    </p>
                  </div>
                </button>
              )}
              <div>
                <label htmlFor="erp-sale-discount" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                  {isRtl ? 'الخصم' : 'Discount'}
                </label>
                <div className="flex gap-1">
                  <input
                    id="erp-sale-discount"
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={isNavigatedInvoiceReadOnly}
                    value={discountValue}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => setDiscountValue(event.target.value)}
                    className="w-full min-w-0 rounded border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                  <select
                    disabled={isNavigatedInvoiceReadOnly}
                    value={discountType}
                    onChange={(event) => setDiscountType(event.target.value as 'fixed' | 'percent')}
                    aria-label={isRtl ? 'نوع الخصم' : 'Discount type'}
                    className="w-16 shrink-0 rounded border border-slate-200 bg-white px-1.5 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
                  >
                    <option value="fixed">{currency}</option>
                    <option value="percent">%</option>
                  </select>
                </div>
              </div>

              {!isSalesQuotationMode && paymentMethod === 'Cash' && (
                <div>
                  <label htmlFor="erp-sale-tendered" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                    {isRtl ? 'المبلغ المستلم' : 'Amount Tendered'}
                  </label>
                  <input
                    id="erp-sale-tendered"
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={isNavigatedInvoiceReadOnly}
                    value={cashTendered}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => setCashTendered(event.target.value)}
                    placeholder={totals.total.toFixed(decimalPlaces)}
                    className="w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
              )}

              <div
                className={
                  !isSalesQuotationMode && paymentMethod === 'Cash'
                    ? 'col-span-2 sm:col-span-1'
                    : 'col-span-2 sm:col-span-2'
                }
              >
                <label htmlFor="erp-sale-notes" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                  {isRtl ? 'ملاحظات / مرجع' : 'Notes / Reference'}
                </label>
                <input
                  id="erp-sale-notes"
                  type="text"
                  disabled={isNavigatedInvoiceReadOnly}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder={
                    isSalesQuotationMode
                      ? (isRtl ? 'شروط العرض، الصلاحية، أو ملاحظات التسليم...' : 'Quotation terms, validity, or delivery notes...')
                      : (isRtl ? 'ملاحظات الفاتورة الاختيارية...' : 'Optional invoice notes...')
                  }
                  className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>

            <div
              className="flex flex-col justify-between gap-2 border-t border-slate-200 pt-2 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0"
            >
              <table className="w-full border-collapse text-xs">
                <tbody>
                  {totals.discountAmount > 0 && (
                    <>
                      <tr>
                        <th scope="row" className={`py-0.5 font-medium text-slate-600 ${isRtl ? 'text-right' : 'text-left'}`}>
                          {isRtl ? 'الإجمالي قبل الخصم:' : 'Before Discount:'}
                        </th>
                        <td className="py-0.5 text-right font-mono font-semibold tabular-nums text-slate-800">
                          {currency} {totals.grossTotal.toFixed(decimalPlaces)}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" className={`py-0.5 font-medium text-slate-500 ${isRtl ? 'text-right' : 'text-left'}`}>
                          {isRtl ? 'الخصم:' : 'Discount:'}
                        </th>
                        <td className="py-0.5 text-right font-mono tabular-nums text-amber-700">
                          −{currency} {totals.discountAmount.toFixed(decimalPlaces)}
                        </td>
                      </tr>
                    </>
                  )}
                  <tr>
                    <th scope="row" className={`py-0.5 font-medium text-slate-500 ${isRtl ? 'text-right' : 'text-left'}`}>
                      {isRtl ? 'المجموع الفرعي:' : 'Subtotal:'}
                    </th>
                    <td className="py-0.5 text-right font-mono tabular-nums text-slate-800">
                      {currency} {totals.subtotal.toFixed(decimalPlaces)}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className={`py-0.5 font-medium text-slate-500 ${isRtl ? 'text-right' : 'text-left'}`}>
                      {isRtl ? 'الضريبة:' : 'Tax:'}
                    </th>
                    <td className="py-0.5 text-right font-mono tabular-nums text-slate-800">
                      {currency} {totals.tax.toFixed(decimalPlaces)}
                    </td>
                  </tr>
                  <tr className="border-t border-slate-200 text-sm font-bold text-slate-900">
                    <th scope="row" className={`py-1 ${isRtl ? 'text-right' : 'text-left'}`}>
                      {isRtl ? 'الإجمالي الكلي:' : 'Grand Total:'}
                    </th>
                    <td className="py-1 text-right font-mono text-base tabular-nums text-blue-800">
                      {currency} {totals.total.toFixed(decimalPlaces)}
                    </td>
                  </tr>
                  {!isSalesQuotationMode && changeAmount > 0 && (
                    <tr>
                      <th scope="row" className={`py-0.5 text-[11px] font-medium text-emerald-700 ${isRtl ? 'text-right' : 'text-left'}`}>
                        {isRtl ? 'الباقي للعميل:' : 'Change:'}
                      </th>
                      <td className="py-0.5 text-right font-mono text-[11px] font-semibold tabular-nums text-emerald-700">
                        {currency} {changeAmount.toFixed(decimalPlaces)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>

              {isNavigatedInvoiceReadOnly ? (
                <button
                  type="button"
                  onClick={handleCancelHistoricalInvoice}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-300"
                  title={isRtl ? 'إغلاق عرض الفاتورة' : 'Close invoice view'}
                >
                  <X className="h-3.5 w-3.5" />
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
              ) : (
                <div
                  className={`grid min-w-0 gap-2 ${
                    !isNonSaleDocumentMode && Boolean(ticket.editingSaleId) && !isEditingDraft
                      ? 'grid-cols-1'
                      : 'grid-cols-2'
                  }`}
                >
                  {(isNonSaleDocumentMode || !ticket.editingSaleId || isEditingDraft) && (
                    <button
                      type="button"
                      disabled={saving || products.length === 0}
                      onClick={() => void submitInvoice(true)}
                      className="inline-flex min-w-0 items-center justify-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-2 text-xs font-semibold text-amber-900 shadow-xs hover:bg-amber-100 focus:outline-none focus:ring-2 focus:ring-amber-200 disabled:cursor-not-allowed disabled:opacity-50 sm:px-3.5"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0" />
                      {saving && savingAsDraft
                        ? (isRtl ? 'جارٍ الحفظ…' : 'Saving…')
                        : ticket.editingSaleId
                          ? (isRtl ? 'تحديث المسودة' : 'Update Draft')
                          : (isRtl ? 'حفظ كمسودة' : 'Save as Draft')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={saving || products.length === 0}
                    onClick={() => void submitInvoice(false)}
                    className="inline-flex w-full min-w-0 items-center justify-center gap-2 rounded-md bg-blue-700 px-2 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4"
                  >
                    <Save className="h-4 w-4 shrink-0" />
                    {saving && !savingAsDraft
                      ? (isRtl ? 'جارٍ الحفظ…' : 'Saving…')
                      : isSalesQuotationMode
                        ? ticket.editingSaleId
                          ? (isRtl ? 'تحديث عرض السعر (Alt+S)' : 'Update Quotation (Alt+S)')
                          : (isRtl ? 'حفظ عرض السعر (Alt+S)' : 'Save Quotation (Alt+S)')
                        : isSalesOrderMode
                          ? ticket.editingSaleId
                            ? (isRtl ? 'تحديث الطلب (Alt+S)' : 'Update Order (Alt+S)')
                            : (isRtl ? 'حفظ الطلب (Alt+S)' : 'Save Order (Alt+S)')
                          : ticket.editingSaleId
                            ? (isRtl ? 'إتمام وحفظ الفاتورة (Alt+S)' : 'Complete Invoice (Alt+S)')
                            : (isRtl ? 'حفظ الفاتورة (Alt+S)' : 'Save Invoice (Alt+S)')}
                  </button>
                </div>
              )}
            </div>
          </footer>
        </form>
        {saveConfirmationOpen &&
          createPortal(
            <div
              className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/55 p-3"
              role="dialog"
              aria-modal="true"
              aria-labelledby="erp-sale-save-confirm-title"
              onMouseDown={(event) => {
                if (!saving && event.target === event.currentTarget) {
                  setSaveConfirmationOpen(false);
                  setError(null);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && !saving) {
                  event.preventDefault();
                  setSaveConfirmationOpen(false);
                  setError(null);
                  return;
                }
                if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !saving) {
                  const buttons = Array.from(
                    event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
                  );
                  if (buttons.length > 1) {
                    event.preventDefault();
                    const activeIndex = buttons.findIndex((button) => button === document.activeElement);
                    const step = event.key === 'ArrowRight'
                      ? (isRtl ? -1 : 1)
                      : (isRtl ? 1 : -1);
                    const nextIndex = activeIndex < 0
                      ? buttons.length - 1
                      : (activeIndex + step + buttons.length) % buttons.length;
                    buttons[nextIndex].focus();
                  }
                }
              }}
            >
              <div
                dir={isRtl ? 'rtl' : 'ltr'}
                className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
              >
                <header className="border-b border-slate-200 px-5 py-4">
                  <h2 id="erp-sale-save-confirm-title" className="text-base font-bold text-slate-900">
                    {isRtl ? 'تأكيد حفظ البيع' : 'Confirm Sale'}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {isRtl
                      ? 'هل تريد حفظ هذه الفاتورة كعملية بيع مكتملة؟'
                      : 'Save this invoice as a completed sale?'}
                  </p>
                </header>
                <div className="space-y-2 px-5 py-4 text-sm">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-500">{isRtl ? 'العميل' : 'Customer'}</span>
                    <span className="truncate font-medium text-slate-900">
                      {customer?.name || settings.defaultCustomer || (isRtl ? 'عميل نقدي' : 'Walk-in Customer')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-500">{isRtl ? 'الأصناف' : 'Items'}</span>
                    <span className="font-medium text-slate-900">{billableRowCount}</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-500">{isRtl ? 'طريقة الدفع' : 'Payment method'}</span>
                    <span className="font-medium text-slate-900">{paymentMethod}</span>
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-3">
                    <span className="font-semibold text-slate-700">{isRtl ? 'الإجمالي' : 'Total'}</span>
                    <span className="text-base font-bold text-slate-900">
                      {currency} {totals.total.toFixed(decimalPlaces)}
                    </span>
                  </div>
                  {error && (
                    <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                      {error}
                    </p>
                  )}
                </div>
                <footer className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setSaveConfirmationOpen(false);
                      setError(null);
                    }}
                    className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    {isRtl ? 'إلغاء' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void submitInvoice(false, true)}
                    autoFocus
                    className="rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {saving
                      ? (isRtl ? 'جارٍ الحفظ…' : 'Saving…')
                      : (isRtl ? 'تأكيد وحفظ البيع' : 'Confirm & Save Sale')}
                  </button>
                </footer>
              </div>
            </div>,
            document.body
          )}
        {settingsModalOpen &&
          createPortal(
            <div
              className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/50 p-3"
              role="dialog"
              aria-modal="true"
              aria-labelledby="erp-invoice-settings-title"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setSettingsModalOpen(false);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setSettingsModalOpen(false);
                }
              }}
            >
              <div
                dir={isRtl ? 'rtl' : 'ltr'}
                className="flex max-h-[min(82dvh,620px)] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
              >
                <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                  <h2 id="erp-invoice-settings-title" className="text-sm font-bold text-slate-900">
                    {isRtl ? 'إعدادات فاتورة المبيعات' : 'Sales Invoice Settings'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSettingsModalOpen(false)}
                    aria-label={isRtl ? 'إغلاق' : 'Close'}
                    className="rounded p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </header>

                <div className="min-h-0 space-y-3 overflow-y-auto p-4">
                  {!columnEditorOpen ? (
                    <>
                      <label className="flex items-center justify-between gap-3 text-xs font-medium text-slate-700">
                        <span>{isRtl ? 'زيادة الكمية تلقائياً عند تكرار الصنف' : 'Auto increment quantity for repeated items'}</span>
                        <input
                          type="checkbox"
                          checked={invoicePreferences.autoIncrementQuantity}
                          onChange={(event) =>
                            setInvoicePreferences((current) => ({
                              ...current,
                              autoIncrementQuantity: event.target.checked,
                            }))
                          }
                          className="h-4 w-4 accent-blue-700"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-3 text-xs font-medium text-slate-700">
                        <span className="min-w-0">
                          <span className="block">
                            {isRtl ? 'سعر الصنف شامل الضريبة' : 'Item Rate Includes Tax'}
                          </span>
                          <span className="mt-0.5 block text-[10px] font-normal text-slate-500">
                            {isRtl
                              ? 'عند الإيقاف، يُعامل السعر قبل الضريبة وتُضاف الضريبة إلى الإجمالي.'
                              : 'When off, the rate is before tax and tax is added to the total.'}
                          </span>
                        </span>
                        <input
                          type="checkbox"
                          checked={invoicePreferences.itemRateIncludesTax}
                          onChange={(event) => {
                            const itemRateIncludesTax = event.target.checked;
                            const nextTaxType = itemRateIncludesTax ? 'inclusive' : 'exclusive';
                            hasSavedItemRateIncludesTaxPreference.current = true;
                            onUpdateTicket((current) => {
                              const sourceTaxType =
                                current.rateIncludesTax === undefined
                                  ? settings.taxType
                                  : current.rateIncludesTax
                                    ? 'inclusive'
                                    : 'exclusive';
                              return {
                                ...current,
                                rateIncludesTax: itemRateIncludesTax,
                                rows: current.rows.map((row) => {
                                  if (
                                    sourceTaxType === nextTaxType ||
                                    row.productId === null ||
                                    !row.unitPrice.trim()
                                  ) {
                                    return row;
                                  }
                                  const product = productsById.get(row.productId);
                                  if (!product) return row;
                                  return {
                                    ...row,
                                    unitPrice: formatErpUnitRate(
                                      convertErpUnitPriceTaxMode(
                                        Number(row.unitPrice),
                                        product.taxRate ?? settings.taxRate,
                                        sourceTaxType,
                                        nextTaxType
                                      ),
                                      rateDecimalPlaces
                                    ),
                                  };
                                }),
                              };
                            });
                            setInvoicePreferences((current) => ({
                              ...current,
                              itemRateIncludesTax,
                            }));
                          }}
                          className="h-4 w-4 shrink-0 accent-blue-700"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-3 text-xs font-medium text-slate-700">
                        <span className="min-w-0">
                          <span className="block">
                            {isRtl ? 'وضع مسح الباركود' : 'Barcode Scanning Mode'}
                          </span>
                          <span className="mt-0.5 block text-[10px] font-normal text-slate-500">
                            {isRtl
                              ? 'يمسح الباركود تفاصيل الصنف وينتقل تلقائياً إلى السطر التالي.'
                              : 'Scanning a barcode fills the item and moves to the next line.'}
                          </span>
                        </span>
                        <input
                          type="checkbox"
                          checked={invoicePreferences.barcodeScanningMode}
                          onChange={(event) =>
                            setInvoicePreferences((current) => ({
                              ...current,
                              barcodeScanningMode: event.target.checked,
                            }))
                          }
                          className="h-4 w-4 shrink-0 accent-blue-700"
                        />
                      </label>

                      <label className="block text-xs font-medium text-slate-700">
                        <span className="mb-1.5 block">{isRtl ? 'العميل الافتراضي' : 'Default Customer'}</span>
                        <select
                          value={
                            customers.some((entry) => entry.id === invoicePreferences.defaultCustomerId)
                              ? String(invoicePreferences.defaultCustomerId)
                              : ''
                          }
                          onChange={(event) => {
                            const nextCustomerId = event.target.value ? Number(event.target.value) : null;
                            setInvoicePreferences((current) => ({
                              ...current,
                              defaultCustomerId: nextCustomerId,
                            }));
                            setCustomerId(nextCustomerId);
                            setCustomerSearch('');
                            setCustomerSearchOpen(false);
                          }}
                          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-blue-600 focus:outline-none"
                        >
                          <option value="">{isRtl ? 'بدون عميل (نقدي)' : 'Walk-in Customer'}</option>
                          {customers.map((entry) => (
                            <option key={entry.id} value={entry.id}>
                              {isRtl ? entry.nameAr || entry.name : entry.name}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block text-xs font-medium text-slate-700">
                        <span className="mb-1.5 block">{isRtl ? 'طريقة الدفع الافتراضية' : 'Default Payment Method'}</span>
                        <select
                          value={invoicePreferences.defaultPaymentMethod}
                          onChange={(event) => {
                            const nextMethod = event.target.value as ErpPaymentMethod;
                            setInvoicePreferences((current) => ({
                              ...current,
                              defaultPaymentMethod: nextMethod,
                            }));
                            setPaymentMethod(nextMethod);
                          }}
                          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-blue-600 focus:outline-none"
                        >
                          <option value="Cash">{isRtl ? 'نقداً' : 'Cash'}</option>
                          <option value="Card">{isRtl ? 'بطاقة' : 'Card'}</option>
                          <option value="Credit">{isRtl ? 'آجل' : 'Credit'}</option>
                        </select>
                      </label>

                      <label className="flex items-center justify-between gap-3 text-xs font-medium text-slate-700">
                        <span>{isRtl ? 'عرض معلومات الصنف في السطر النشط' : 'Show active-line product details'}</span>
                        <input
                          type="checkbox"
                          checked={invoicePreferences.itemHistoryPopup}
                          onChange={(event) =>
                            setInvoicePreferences((current) => ({
                              ...current,
                              itemHistoryPopup: event.target.checked,
                            }))
                          }
                          className="h-4 w-4 accent-blue-700"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-3 text-xs font-medium text-slate-700">
                        <span>{isRtl ? 'السماح بتعديل تاريخ الفاتورة' : 'Allow Invoice Date edit'}</span>
                        <input
                          type="checkbox"
                          checked={invoicePreferences.allowInvoiceDateEdit}
                          onChange={(event) => {
                            hasSavedInvoiceDatePreference.current = true;
                            setInvoicePreferences((current) => ({
                              ...current,
                              allowInvoiceDateEdit: event.target.checked,
                            }));
                          }}
                          className="h-4 w-4 accent-blue-700"
                        />
                      </label>

                      <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3">
                        <button
                          type="button"
                          disabled={!onOpenPrintSettings}
                          onClick={() => {
                            setSettingsModalOpen(false);
                            onOpenPrintSettings?.();
                          }}
                          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Printer className="me-1.5 inline h-3.5 w-3.5" />
                          {isRtl ? 'إعدادات الطباعة' : 'Print Settings'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setColumnEditorOpen(true)}
                          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {isRtl ? 'محرر الأعمدة' : 'Column Editor'}
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-3">
                        <h3 className="text-xs font-semibold text-slate-800">
                          {isRtl ? 'محرر الأعمدة' : 'Column Editor'}
                        </h3>
                        <button
                          type="button"
                          onClick={() => setColumnEditorOpen(false)}
                          className="text-xs font-semibold text-blue-700 hover:text-blue-900"
                        >
                          {isRtl ? 'رجوع' : 'Back'}
                        </button>
                      </div>
                      <p className="text-[10px] leading-4 text-slate-500">
                        {isRtl
                          ? 'فعّل عرض لإظهار العمود، وفعّل تعديل للسماح بتغيير قيمته. استخدم الأسهم لترتيب الأعمدة.'
                          : 'Tick Show to display a column and Edit to allow changes. Use the arrows to reorder columns.'}
                      </p>
                      <div dir="ltr" className="grid grid-cols-[minmax(0,1fr)_52px_52px] items-center gap-2 border-b border-slate-200 pb-2 text-[10px] font-semibold uppercase text-slate-500">
                        <span>{isRtl ? 'العمود / الصنف' : 'Column / Product'}</span>
                        <span className="text-center">{isRtl ? 'عرض' : 'Show'}</span>
                        <span className="text-center">{isRtl ? 'تعديل' : 'Edit'}</span>
                      </div>
                      <div dir="ltr" className="divide-y divide-slate-100">
                        {invoicePreferences.columnOrder.map((column, index) => {
                          const labels = ERP_COLUMN_LABELS[column];
                          return (
                            <div
                              key={column}
                              className="grid grid-cols-[minmax(0,1fr)_52px_52px] items-center gap-2 py-2"
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                <div className="flex shrink-0 flex-col">
                                  <button
                                    type="button"
                                    disabled={index === 0}
                                    onClick={() => moveInvoiceColumn(column, -1)}
                                    aria-label={isRtl ? `نقل ${labels.ar} للأعلى` : `Move ${labels.en} up`}
                                    title={isRtl ? 'تحريك العمود للأعلى' : 'Move column up'}
                                    className="rounded p-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                                  >
                                    <ArrowUp className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={index === invoicePreferences.columnOrder.length - 1}
                                    onClick={() => moveInvoiceColumn(column, 1)}
                                    aria-label={isRtl ? `نقل ${labels.ar} للأسفل` : `Move ${labels.en} down`}
                                    title={isRtl ? 'تحريك العمود للأسفل' : 'Move column down'}
                                    className="rounded p-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                                  >
                                    <ArrowDown className="h-3 w-3" />
                                  </button>
                                </div>
                                <div dir={isRtl ? 'rtl' : 'ltr'} className="min-w-0">
                                  <p className="truncate text-xs font-medium text-slate-800">
                                    {isRtl ? labels.ar : labels.en}
                                  </p>
                                </div>
                              </div>
                              <label className="flex justify-center" title={isRtl ? 'إظهار هذا العمود' : 'Show this column'}>
                                <input
                                  type="checkbox"
                                  aria-label={`${isRtl ? 'عرض' : 'Show'} ${isRtl ? labels.ar : labels.en}`}
                                  checked={invoicePreferences.visibleColumns.includes(column)}
                                  onChange={() => toggleInvoiceColumn(column)}
                                  className="h-4 w-4 accent-blue-700"
                                />
                              </label>
                              <label className="flex justify-center" title={isRtl ? 'السماح بتعديل هذا العمود' : 'Allow editing this column'}>
                                <input
                                  type="checkbox"
                                  aria-label={`${isRtl ? 'تعديل' : 'Edit'} ${isRtl ? labels.ar : labels.en}`}
                                  checked={invoicePreferences.editableColumns.includes(column)}
                                  disabled={!ERP_EDITABLE_COLUMNS.includes(column)}
                                  onChange={() => toggleInvoiceColumnEditing(column)}
                                  className="h-4 w-4 accent-blue-700 disabled:opacity-30"
                                />
                              </label>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                  {preferencesError && (
                    <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
                      {preferencesError}
                    </p>
                  )}
                </div>
              </div>
            </div>,
            document.body
          )}
        {customerModalOpen && (
          <CustomerFormModal
            customer={null}
            onClose={() => setCustomerModalOpen(false)}
            onSaved={(createdCustomer) => {
              onCustomerCreated?.(createdCustomer);
              setCustomerId(createdCustomer.id);
              setCustomerSearch('');
              setError(null);
            }}
          />
        )}
        {draftsModalOpen &&
          createPortal(
            <div
              dir={isRtl ? 'rtl' : 'ltr'}
              className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/10 p-3"
              role="dialog"
              aria-modal="true"
              aria-labelledby="erp-drafts-modal-title"
              onClick={(event) => {
                if (event.target === event.currentTarget) setDraftsModalOpen(false);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setDraftsModalOpen(false);
                }
              }}
            >
              <div
                dir={isRtl ? 'rtl' : 'ltr'}
                className="flex max-h-[min(80dvh,620px)] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
              >
                <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
                  <div>
                    <h2 id="erp-drafts-modal-title" className="text-sm font-bold text-slate-900">
                      {isRtl ? 'مسودات المبيعات المحفوظة' : 'Saved Sales Drafts'}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {isRtl
                        ? 'اطبع المسودة بتصميم الفاتورة أو حمّلها لإتمام البيع.'
                        : 'Print a Sales Draft in your invoice layout or load it to edit & complete.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDraftsModalOpen(false)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    aria-label={isRtl ? 'إغلاق المسودات' : 'Close drafts'}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                  <div className="relative">
                    <Search
                      className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 ${isRtl ? 'right-2.5' : 'left-2.5'}`}
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={draftsSearch}
                      onChange={(event) => setDraftsSearch(event.target.value)}
                      placeholder={
                        isRtl
                          ? 'ابحث برقم المسودة أو اسم العميل أو الصنف…'
                          : 'Search by draft number, customer, or item…'
                      }
                      className={`w-full rounded-lg border border-slate-200 bg-white py-1.5 text-xs text-slate-900 outline-none focus:border-blue-600 ${isRtl ? 'pr-8 pl-3' : 'pl-8 pr-3'}`}
                    />
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto p-3">
                  {filteredDraftSales.length === 0 ? (
                    <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
                        <FileText className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <p className="mt-3 text-sm font-semibold text-slate-800">
                        {draftSales.length === 0
                          ? (isRtl ? 'لا توجد مسودات محفوظة بعد' : 'No saved drafts yet')
                          : (isRtl ? 'لم يتم العثور على مسودات مطابقة' : 'No matching drafts found')}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {draftSales.length === 0
                          ? (isRtl
                              ? 'استخدم زر "حفظ كمسودة" لحفظ الفاتورة وطباعتها كمسودة مبيعات.'
                              : 'Use "Save as Draft" to save an invoice and print it with the Sales Draft header.')
                          : (isRtl ? 'جرّب كلمة بحث أخرى.' : 'Try a different search term.')}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {filteredDraftSales.map((draft) => {
                        const isLoaded = ticket.editingSaleId === draft.id;
                        const itemsPreview = draft.items
                          .map((item) => (isRtl ? item.nameAr || item.productName : item.productName))
                          .join(', ');
                        return (
                          <div
                            key={draft.id}
                            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 transition-colors ${
                              isLoaded
                                ? 'border-blue-300 bg-blue-50/50'
                                : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50/70'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-bold text-slate-900">
                                  {draft.receiptNumber}
                                </span>
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                  {isRtl ? 'مسودة مبيعات' : 'Sales Draft'}
                                </span>
                                {isLoaded && (
                                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                                    {isRtl ? 'محمّلة' : 'Loaded'}
                                  </span>
                                )}
                                <span className="text-[11px] text-slate-500">
                                  {(draft.invoiceDate || draft.createdAt.slice(0, 10))
                                    .split('-')
                                    .reverse()
                                    .join('/')}
                                </span>
                              </div>
                              <div className="mt-1 truncate text-xs font-semibold text-slate-800">
                                {draft.customerName}
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-slate-500" title={itemsPreview}>
                                {draft.items.length}{' '}
                                {isRtl ? 'أصناف' : draft.items.length === 1 ? 'item' : 'items'}
                                {itemsPreview ? ` · ${itemsPreview}` : ''}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <span className="font-mono text-xs font-bold tabular-nums text-blue-800">
                                {currency} {draft.total.toFixed(decimalPlaces)}
                              </span>
                              <button
                                type="button"
                                disabled={printingSaleId === draft.id}
                                onClick={() => void handlePrintDraft(draft)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-40"
                                title={isRtl ? 'طباعة مسودة المبيعات' : 'Print Sales Draft'}
                              >
                                {printingSaleId === draft.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Printer className="h-3.5 w-3.5" />
                                )}
                                <span>{isRtl ? 'طباعة' : 'Print'}</span>
                              </button>
                              {onLoadDraft && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onLoadDraft(draft);
                                    setDraftsModalOpen(false);
                                  }}
                                  className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                                >
                                  {isRtl ? 'تحميل' : 'Load'}
                                </button>
                              )}
                              {onDeleteDraft && (
                                <button
                                  type="button"
                                  disabled={deletingDraftId === draft.id}
                                  onClick={async () => {
                                    const confirmed = window.confirm(
                                      isRtl
                                        ? `هل تريد بالتأكيد حذف مسودة الفاتورة ${draft.receiptNumber}؟ لا يمكن التراجع عن ذلك.`
                                        : `Are you sure you want to delete draft invoice ${draft.receiptNumber}? This cannot be undone.`
                                    );
                                    if (!confirmed) return;
                                    setDeletingDraftId(draft.id);
                                    try {
                                      await onDeleteDraft(draft.id);
                                    } catch (deleteErr) {
                                      setError(
                                        deleteErr instanceof Error
                                          ? deleteErr.message
                                          : isRtl
                                            ? 'تعذر حذف المسودة.'
                                            : 'Could not delete draft.'
                                      );
                                    } finally {
                                      setDeletingDraftId(null);
                                    }
                                  }}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                                  title={isRtl ? 'حذف المسودة' : 'Delete draft'}
                                  aria-label={isRtl ? 'حذف المسودة' : 'Delete draft'}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>,
            document.body
          )}
        {pendingOrdersModalOpen &&
          createPortal(
            <div
              dir={isRtl ? 'rtl' : 'ltr'}
              className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/20 p-3"
              role="dialog"
              aria-modal="true"
              aria-labelledby="erp-pending-orders-modal-title"
              onClick={(event) => {
                if (event.target === event.currentTarget) setPendingOrdersModalOpen(false);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setPendingOrdersModalOpen(false);
                }
              }}
            >
              <div
                dir={isRtl ? 'rtl' : 'ltr'}
                className="flex max-h-[min(82dvh,640px)] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
              >
                <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
                  <div>
                    <h2 id="erp-pending-orders-modal-title" className="text-sm font-bold text-slate-900">
                      {isRtl ? 'طلبات المبيعات المعلقة' : 'Pending Sales Orders'}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {isRtl
                        ? 'حمّل الطلب في نافذة المبيعات أو حوّله مباشرة إلى فاتورة.'
                        : 'Load a pending order into the Sales Window or convert it directly to an invoice.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {onOpenSalesOrders && (
                      <button
                        type="button"
                        onClick={() => {
                          setPendingOrdersModalOpen(false);
                          onOpenSalesOrders();
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {isRtl ? 'إدارة الطلبات' : 'Manage Orders'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPendingOrdersModalOpen(false)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search
                      className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 ${
                        isRtl ? 'right-3' : 'left-3'
                      }`}
                    />
                    <input
                      type="text"
                      value={pendingOrdersSearch}
                      onChange={(e) => setPendingOrdersSearch(e.target.value)}
                      placeholder={
                        isRtl ? 'بحث برقم الطلب أو اسم العميل...' : 'Search by order # or customer...'
                      }
                      className={`w-full rounded-lg border border-slate-200 bg-white py-1.5 text-xs focus:border-blue-600 focus:outline-none ${
                        isRtl ? 'pr-8 pl-3' : 'pl-8 pr-3'
                      }`}
                    />
                  </div>
                  {selectedPendingOrderIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedPendingOrderIds([])}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      {isRtl ? 'إلغاء التحديد' : 'Clear Selection'}
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto p-3">
                  {(() => {
                    const q = pendingOrdersSearch.trim().toLowerCase();
                    const list = salesOrders.filter((o) => {
                      if (o.status !== 'draft' && o.status !== 'confirmed') return false;
                      if (!q) return true;
                      return (
                        o.orderNumber.toLowerCase().includes(q) ||
                        o.customerName.toLowerCase().includes(q) ||
                        (o.customerPhone || '').toLowerCase().includes(q)
                      );
                    });
                    if (list.length === 0) {
                      return (
                        <div className="py-12 text-center text-xs text-slate-400">
                          {isRtl ? 'لا توجد طلبات مبيعات معلقة' : 'No pending sales orders'}
                        </div>
                      );
                    }
                    const loadOrdersIntoTicket = (ordersToLoad: SalesOrder[]) => {
                      if (ordersToLoad.length === 0) return;
                      if (onLoadSalesOrdersToSales) {
                        onLoadSalesOrdersToSales(ordersToLoad);
                        setSelectedPendingOrderIds([]);
                        setPendingOrdersModalOpen(false);
                        return;
                      }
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
                            (m) =>
                              m.productId === item.productId &&
                              m.unitPrice === item.unitPrice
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
                      const padded = ensureErpRowCapacity(
                        loadedRows,
                        loadedRows.length + 1
                      );
                      const firstWithCustomer = ordersToLoad.find(
                        (o) => o.customerId != null
                      );
                      const totalDiscount = ordersToLoad.reduce(
                        (sum, o) => sum + Number(o.discountAmount || 0),
                        0
                      );
                      const orderRefs = ordersToLoad.map((o) => o.orderNumber).join(', ');
                      const extraNotes = ordersToLoad
                        .map((o) => o.notes)
                        .filter(Boolean)
                        .join(' · ');
                      onUpdateTicket((current) => ({
                        ...current,
                        ...(isSalesOrderMode && ordersToLoad.length === 1
                          ? {
                              editingSaleId: ordersToLoad[0].id,
                              editingReceiptNumber: ordersToLoad[0].orderNumber,
                            }
                          : !isSalesOrderMode
                            ? {
                                sourceOrderIds: Array.from(
                                  new Set([
                                    ...(current.sourceOrderIds || []),
                                    ...ordersToLoad.map((o) => o.id),
                                  ])
                                ),
                              }
                            : {}),
                        customerId: firstWithCustomer?.customerId ?? null,
                        discountType: 'fixed',
                        discountValue: String(
                          Math.round((totalDiscount + Number.EPSILON) * 100) / 100
                        ),
                        notes: [
                          ordersToLoad.length > 1
                            ? `Orders: ${orderRefs}`
                            : `Order ${orderRefs}`,
                          extraNotes,
                        ]
                          .filter(Boolean)
                          .join(' · '),
                        rateIncludesTax: ordersToLoad[0].taxType === 'inclusive',
                        rows: padded.rows,
                        nextRowId: padded.nextRowId,
                      }));
                      setSelectedPendingOrderIds([]);
                      setPendingOrdersModalOpen(false);
                    };

                    return (
                      <div className="space-y-2">
                        {list.map((order) => {
                          const isChecked = selectedPendingOrderIds.includes(order.id);
                          return (
                          <div
                            key={order.id}
                            className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 transition-colors ${
                              isChecked
                                ? 'border-blue-400 bg-blue-50/50'
                                : 'border-slate-200 bg-white hover:border-blue-300'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  setSelectedPendingOrderIds((prev) =>
                                    e.target.checked
                                      ? [...prev, order.id]
                                      : prev.filter((id) => id !== order.id)
                                  );
                                }}
                                aria-label={`Select ${order.orderNumber}`}
                                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs font-bold text-blue-700">
                                    {order.orderNumber}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      order.status === 'confirmed'
                                        ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                        : 'bg-slate-100 text-slate-700 border border-slate-200'
                                    }`}
                                  >
                                    {order.status === 'confirmed'
                                      ? isRtl
                                        ? 'مؤكد'
                                        : 'Confirmed'
                                      : isRtl
                                        ? 'مسودة'
                                        : 'Draft'}
                                  </span>
                                  <span className="text-[11px] text-slate-500">{order.orderDate}</span>
                                </div>
                                <div className="mt-0.5 text-xs font-semibold text-slate-900">
                                  {order.customerName}
                                  <span className="mx-1.5 text-slate-300">·</span>
                                  <span className="font-normal text-slate-500">
                                    {order.items.length} {isRtl ? 'أصناف' : 'items'}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <div className="text-end me-2">
                                <div className="font-mono text-xs font-bold text-slate-900">
                                  {currency} {order.total.toFixed(decimalPlaces)}
                                </div>
                                {order.advancePaid > 0 && (
                                  <div className="font-mono text-[10px] text-emerald-700">
                                    {isRtl ? 'دفعة: ' : 'Adv: '}
                                    {currency} {order.advancePaid.toFixed(decimalPlaces)}
                                  </div>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => loadOrdersIntoTicket([order])}
                                className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                              >
                                {isRtl ? 'تحميل للمبيعات' : 'Load to Sales'}
                              </button>
                              {onDeleteSalesOrder && (
                                <button
                                  type="button"
                                  disabled={deletingPendingOrderId === order.id}
                                  onClick={async () => {
                                    const confirmed = window.confirm(
                                      isRtl
                                        ? `هل تريد بالتأكيد حذف طلب المبيعات ${order.orderNumber}؟ لا يمكن التراجع عن ذلك.`
                                        : `Are you sure you want to delete sales order ${order.orderNumber}? This cannot be undone.`
                                    );
                                    if (!confirmed) return;
                                    setDeletingPendingOrderId(order.id);
                                    try {
                                      await onDeleteSalesOrder(order.id);
                                      setSelectedPendingOrderIds((prev) => prev.filter((id) => id !== order.id));
                                    } catch (deleteErr) {
                                      setError(
                                        deleteErr instanceof Error
                                          ? deleteErr.message
                                          : isRtl
                                            ? 'تعذر حذف طلب المبيعات.'
                                            : 'Could not delete sales order.'
                                      );
                                    } finally {
                                      setDeletingPendingOrderId(null);
                                    }
                                  }}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                                  title={isRtl ? 'حذف طلب المبيعات' : 'Delete sales order'}
                                  aria-label={isRtl ? 'حذف طلب المبيعات' : 'Delete sales order'}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>

                {selectedPendingOrderIds.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-blue-50/70 px-4 py-3">
                    <div className="text-xs font-semibold text-blue-950">
                      {isRtl
                        ? `تم تحديد ${selectedPendingOrderIds.length} طلبات`
                        : `${selectedPendingOrderIds.length} order${
                            selectedPendingOrderIds.length > 1 ? 's' : ''
                          } selected`}
                      {' · '}
                      <span className="font-mono">
                        {currency}{' '}
                        {salesOrders
                          .filter((o) => selectedPendingOrderIds.includes(o.id))
                          .reduce((sum, o) => sum + Number(o.total || 0), 0)
                          .toFixed(decimalPlaces)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const picked = salesOrders.filter((o) =>
                          selectedPendingOrderIds.includes(o.id)
                        );
                        if (picked.length === 0) return;
                        if (onLoadSalesOrdersToSales) {
                          onLoadSalesOrdersToSales(picked);
                          setSelectedPendingOrderIds([]);
                          setPendingOrdersModalOpen(false);
                          return;
                        }
                        const mergedItems: Array<{
                          productId: number;
                          sku: string;
                          productName: string;
                          quantity: number;
                          unitPrice: number;
                        }> = [];
                        for (const ord of picked) {
                          for (const item of ord.items) {
                            const existing = mergedItems.find(
                              (m) =>
                                m.productId === item.productId &&
                                m.unitPrice === item.unitPrice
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
                        const padded = ensureErpRowCapacity(
                          loadedRows,
                          loadedRows.length + 1
                        );
                        const firstWithCustomer = picked.find((o) => o.customerId != null);
                        const totalDiscount = picked.reduce(
                          (sum, o) => sum + Number(o.discountAmount || 0),
                          0
                        );
                        const orderRefs = picked.map((o) => o.orderNumber).join(', ');
                        const extraNotes = picked
                          .map((o) => o.notes)
                          .filter(Boolean)
                          .join(' · ');
                        onUpdateTicket((current) => ({
                          ...current,
                          ...(!isSalesOrderMode
                            ? {
                                sourceOrderIds: Array.from(
                                  new Set([
                                    ...(current.sourceOrderIds || []),
                                    ...picked.map((o) => o.id),
                                  ])
                                ),
                              }
                            : {}),
                          customerId: firstWithCustomer?.customerId ?? null,
                          discountType: 'fixed',
                          discountValue: String(
                            Math.round((totalDiscount + Number.EPSILON) * 100) / 100
                          ),
                          notes: [
                            picked.length > 1
                              ? `Orders: ${orderRefs}`
                              : `Order ${orderRefs}`,
                            extraNotes,
                          ]
                            .filter(Boolean)
                            .join(' · '),
                          rateIncludesTax: picked[0].taxType === 'inclusive',
                          rows: padded.rows,
                          nextRowId: padded.nextRowId,
                        }));
                        setSelectedPendingOrderIds([]);
                        setPendingOrdersModalOpen(false);
                      }}
                      className="rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      {isRtl
                        ? `تحميل الطلبات المحددة (${selectedPendingOrderIds.length}) لفاتورة واحدة`
                        : `Load ${selectedPendingOrderIds.length} Orders into Single Invoice`}
                    </button>
                  </div>
                )}
              </div>
            </div>,
            document.body
          )}
        {additionalInfoRow &&
          createPortal(
            <div
              className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-3 sm:p-5"
              role="dialog"
              aria-modal="true"
              aria-labelledby="erp-additional-info-title"
              onClick={(event) => {
                if (event.target === event.currentTarget) setAdditionalInfoRowId(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setAdditionalInfoRowId(null);
                }
              }}
            >
              <form
                dir={isRtl ? 'rtl' : 'ltr'}
                onSubmit={(event) => {
                  event.preventDefault();
                  updateRow(additionalInfoRow.id, {
                    remark: additionalInfoDescription,
                    serialNumber: additionalInfoSerialNumber.trim(),
                  });
                  setAdditionalInfoRowId(null);
                }}
                className="w-[min(28rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
              >
                <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
                  <div className="min-w-0">
                    <h2 id="erp-additional-info-title" className="text-sm font-bold text-slate-900">
                      {isRtl ? 'معلومات إضافية للصنف' : 'Additional Item Information'}
                    </h2>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {additionalInfoProduct
                        ? (isRtl
                            ? additionalInfoProduct.nameAr || additionalInfoProduct.name
                            : additionalInfoProduct.name)
                        : additionalInfoRow.productSearch}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAdditionalInfoRowId(null)}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    aria-label={isRtl ? 'إغلاق' : 'Close'}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </header>
                <div className="space-y-3 p-4">
                  {additionalInfoProduct?.warrantyEnabled && (additionalInfoProduct.warrantyDuration ?? 0) > 0 && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                      <span className="font-semibold">
                        {isRtl ? 'الضمان:' : 'Warranty:'}
                      </span>{' '}
                      {formatWarrantyDuration(
                        additionalInfoProduct.warrantyDuration,
                        additionalInfoProduct.warrantyUnit,
                        isRtl
                      )}
                      {additionalInfoProduct.warrantyTerms ? ` — ${additionalInfoProduct.warrantyTerms}` : ''}
                    </div>
                  )}
                  <label className="block text-xs font-semibold text-slate-700">
                    {isRtl ? 'الرقم التسلسلي / IMEI (اختياري)' : 'Serial Number / IMEI (optional)'}
                    <input
                      type="text"
                      value={additionalInfoSerialNumber}
                      onChange={(event) => setAdditionalInfoSerialNumber(event.target.value)}
                      placeholder={isRtl ? 'أدخل الرقم التسلسلي أو IMEI' : 'Enter serial number or IMEI'}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs font-normal text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isRtl ? 'وصف المنتج' : 'Product Description'}
                    <textarea
                      autoFocus
                      rows={3}
                      value={additionalInfoDescription}
                      onChange={(event) => setAdditionalInfoDescription(event.target.value)}
                      className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    />
                  </label>
                </div>
                <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
                  {additionalInfoProduct && onEditProduct ? (
                    <button
                      type="button"
                      onClick={() => {
                        updateRow(additionalInfoRow.id, {
                          remark: additionalInfoDescription,
                          serialNumber: additionalInfoSerialNumber.trim(),
                        });
                        setAdditionalInfoRowId(null);
                        onEditProduct(additionalInfoProduct);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                      {isRtl ? 'تعديل المنتج' : 'Edit Product'}
                    </button>
                  ) : <span />}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAdditionalInfoRowId(null)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {isRtl ? 'إلغاء' : 'Cancel'}
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      {isRtl ? 'حفظ' : 'Save'}
                    </button>
                  </div>
                </footer>
              </form>
            </div>,
            document.body
          )}
        {quotationsModalOpen &&
          createPortal(
            <div
              className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/50 p-3"
              role="dialog"
              aria-modal="true"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setQuotationsModalOpen(false);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  setQuotationsModalOpen(false);
                }
              }}
            >
              <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
                <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      {quotationsModalFilter === 'past'
                        ? (isRtl ? 'عروض الأسعار السابقة' : 'Past Quotations')
                        : (isRtl ? 'عروض الأسعار المعلقة' : 'Pending Quotations')}
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {quotationsModalFilter === 'past'
                        ? (isRtl
                            ? 'عروض الأسعار المحولة أو الملغاة'
                            : 'Converted or cancelled quotations')
                        : (isRtl
                            ? 'اختر عرض سعر للتعديل أو التحميل إلى المبيعات أو الطباعة'
                            : 'Select a pending quotation to edit, convert, load into Sales, or print')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuotationsModalOpen(false)}
                    className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </header>

                <div className="border-b border-slate-200 px-4 py-2.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={quotationsSearch}
                      onChange={(e) => setQuotationsSearch(e.target.value)}
                      placeholder={
                        isRtl
                          ? 'بحث برقم العرض أو العنوان أو العميل...'
                          : 'Search by quotation #, header, customer, or phone...'
                      }
                      className="w-full rounded-md border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-3">
                  {(() => {
                    const qText = quotationsSearch.trim().toLowerCase();
                    const list = salesQuotations.filter((q) => {
                      const isPending = q.status === 'draft' || q.status === 'sent';
                      if (quotationsModalFilter === 'pending' && !isPending) return false;
                      if (quotationsModalFilter === 'past' && isPending) return false;
                      if (!qText) return true;
                      return (
                        q.quotationNumber.toLowerCase().includes(qText) ||
                        q.quotationHeader.toLowerCase().includes(qText) ||
                        q.customerName.toLowerCase().includes(qText) ||
                        (q.customerPhone || '').toLowerCase().includes(qText)
                      );
                    });
                    if (list.length === 0) {
                      return (
                        <div className="py-12 text-center text-xs text-slate-400">
                          {quotationsModalFilter === 'past'
                            ? (isRtl ? 'لا توجد عروض أسعار سابقة' : 'No past quotations')
                            : (isRtl ? 'لا توجد عروض أسعار معلقة' : 'No pending quotations')}
                        </div>
                      );
                    }
                    const loadQuotationForEdit = (q: SalesQuotation) => {
                      const loadedRows: ErpSaleRow[] = q.items.map((item, idx) => {
                        const prod = products.find((p) => p.id === item.productId);
                        const matchedUnit = item.unitName
                          ? prod?.multiUnits?.find(
                              (u) => u.name.trim().toLowerCase() === item.unitName!.trim().toLowerCase()
                            )
                          : undefined;
                        return {
                          id: idx + 1,
                          productId: item.productId,
                          barcode: matchedUnit?.barcode || prod?.barcode || item.sku || '',
                          productSearch: item.productName,
                          unitId: matchedUnit?.id || '',
                          quantity: String(item.quantity),
                          unitPrice: String(item.unitPrice),
                          remark: '',
                        };
                      });
                      const padded = ensureErpRowCapacity(loadedRows, loadedRows.length + 1);
                      setQuotationHeader(q.quotationHeader || 'Sales Quotation');
                      setValidUntilDate(q.validUntilDate || '');
                      setQuotationExtraDetails(q.extraDetails || []);
                      onUpdateTicket((current) => ({
                        ...current,
                        editingSaleId: q.id,
                        editingReceiptNumber: q.quotationNumber,
                        customerId: q.customerId ?? null,
                        discountType: 'fixed',
                        discountValue: String(
                          Math.round((Number(q.discountAmount || 0) + Number.EPSILON) * 100) / 100
                        ),
                        notes: q.notes || '',
                        employeeName: q.employeeName || '',
                        paymentMethod: (
                          q.paymentMethod === 'Card' || q.paymentMethod === 'Credit'
                            ? q.paymentMethod
                            : 'Cash'
                        ) as ErpPaymentMethod,
                        rateIncludesTax: q.taxType !== 'exclusive',
                        invoiceDate: q.quotationDate || new Date().toISOString().slice(0, 10),
                        rows: padded.rows,
                        nextRowId: padded.nextRowId,
                      }));
                      setQuotationsModalOpen(false);
                    };
                    return (
                      <div className="space-y-2">
                        {list.map((q) => (
                          <div
                            key={q.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 hover:border-emerald-300"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-bold text-emerald-700">
                                  {q.quotationNumber}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                                  {q.quotationHeader || 'Sales Quotation'}
                                </span>
                                <span className="text-[11px] font-medium text-slate-800">
                                  {q.customerName}
                                </span>
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-700">
                                  {q.status}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {q.quotationDate}
                                {q.validUntilDate ? ` · ${isRtl ? 'صالح حتى' : 'Valid until'} ${q.validUntilDate}` : ''}
                                {' · '}
                                {q.items.length}{' '}
                                {isRtl ? 'صنف' : q.items.length === 1 ? 'item' : 'items'}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="text-right font-mono text-xs font-bold text-slate-900">
                                {currency} {q.total.toFixed(decimalPlaces)}
                              </div>
                              {isSalesQuotationMode && (
                                <button
                                  type="button"
                                  onClick={() => loadQuotationForEdit(q)}
                                  className="rounded-md bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800"
                                >
                                  {isRtl ? 'تعديل' : 'Edit'}
                                </button>
                              )}
                              {onConvertSalesQuotationToOrder && (
                                <button
                                  type="button"
                                  disabled={convertingQuotationId === q.id}
                                  onClick={async () => {
                                    setConvertingQuotationId(q.id);
                                    setError(null);
                                    try {
                                      const { quotation, order } = await onConvertSalesQuotationToOrder(q.id);
                                      setQuotationsModalOpen(false);
                                      setSalesQuotationSavedNotice(
                                        isRtl
                                          ? `تم تحويل عرض السعر ${quotation.quotationNumber} إلى طلب مبيعات ${order.orderNumber}`
                                          : `Converted ${quotation.quotationNumber} to Sales Order ${order.orderNumber}`
                                      );
                                    } catch (err) {
                                      setError(
                                        err instanceof Error
                                          ? err.message
                                          : isRtl
                                            ? 'فشل تحويل عرض السعر إلى طلب مبيعات.'
                                            : 'Failed to convert quotation to sales order.'
                                      );
                                    } finally {
                                      setConvertingQuotationId(null);
                                    }
                                  }}
                                  className="rounded-md bg-violet-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-800 disabled:opacity-50"
                                >
                                  {isRtl ? 'تحويل لطلب مبيعات' : 'To Sales Order'}
                                </button>
                              )}
                              {onLoadSalesQuotationsToSales && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onLoadSalesQuotationsToSales([q]);
                                    setQuotationsModalOpen(false);
                                  }}
                                  className="rounded-md bg-blue-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800"
                                >
                                  {isRtl ? 'تحميل للمبيعات' : 'Load to Sales'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handlePrintQuotation(q)}
                                title={isRtl ? 'طباعة عرض السعر' : 'Print Quotation'}
                                className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </button>
                              {onDeleteSalesQuotation && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const confirmed = window.confirm(
                                      isRtl
                                        ? `هل تريد بالتأكيد حذف عرض السعر ${q.quotationNumber}؟ لا يمكن التراجع عن ذلك.`
                                        : `Are you sure you want to delete quotation ${q.quotationNumber}? This cannot be undone.`
                                    );
                                    if (!confirmed) return;
                                    void onDeleteSalesQuotation(q.id);
                                  }}
                                  title={isRtl ? 'حذف عرض السعر' : 'Delete Quotation'}
                                  className="rounded-md border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>,
            document.body
          )}
        {quotationSummaryModalTarget && (
          <QuotationSummaryModal
            quotation={quotationSummaryModalTarget}
            settings={settings}
            customer={
              customers.find((c) => c.id === quotationSummaryModalTarget.customerId) ||
              customers.find((c) => c.name === quotationSummaryModalTarget.customerName)
            }
            onClose={() => setQuotationSummaryModalTarget(null)}
          />
        )}
        {quotationHistoryModalOpen &&
          createPortal(
            <QuotationHistoryModal
              quotations={salesQuotations}
              salesOrders={salesOrders}
              settings={settings}
              isSalesQuotationMode={isSalesQuotationMode}
              convertingQuotationId={convertingQuotationId}
              onEdit={(q) => {
                const loadedRows: ErpSaleRow[] = q.items.map((item, idx) => {
                  const prod = products.find((p) => p.id === item.productId);
                  const matchedUnit = item.unitName
                    ? prod?.multiUnits?.find(
                        (u) => u.name.trim().toLowerCase() === item.unitName!.trim().toLowerCase()
                      )
                    : undefined;
                  return {
                    id: idx + 1,
                    productId: item.productId,
                    barcode: matchedUnit?.barcode || prod?.barcode || item.sku || '',
                    productSearch: item.productName,
                    unitId: matchedUnit?.id || '',
                    quantity: String(item.quantity),
                    unitPrice: String(item.unitPrice),
                    remark: '',
                  };
                });
                const padded = ensureErpRowCapacity(loadedRows, loadedRows.length + 1);
                setQuotationHeader(q.quotationHeader || 'Sales Quotation');
                setValidUntilDate(q.validUntilDate || '');
                setQuotationExtraDetails(q.extraDetails || []);
                onUpdateTicket((current) => ({
                  ...current,
                  editingSaleId: q.id,
                  editingReceiptNumber: q.quotationNumber,
                  customerId: q.customerId ?? null,
                  discountType: 'fixed',
                  discountValue: String(
                    Math.round((Number(q.discountAmount || 0) + Number.EPSILON) * 100) / 100
                  ),
                  notes: q.notes || '',
                  employeeName: q.employeeName || '',
                  paymentMethod: (
                    q.paymentMethod === 'Card' || q.paymentMethod === 'Credit'
                      ? q.paymentMethod
                      : 'Cash'
                  ) as ErpPaymentMethod,
                  rateIncludesTax: q.taxType !== 'exclusive',
                  invoiceDate: q.quotationDate || new Date().toISOString().slice(0, 10),
                  rows: padded.rows,
                  nextRowId: padded.nextRowId,
                }));
                setQuotationHistoryModalOpen(false);
              }}
              onConvertToOrder={
                onConvertSalesQuotationToOrder
                  ? async (quotationId) => {
                      setConvertingQuotationId(quotationId);
                      setError(null);
                      try {
                        const { quotation, order } = await onConvertSalesQuotationToOrder(quotationId);
                        setSalesQuotationSavedNotice(
                          isRtl
                            ? `تم تحويل عرض السعر ${quotation.quotationNumber} إلى طلب مبيعات ${order.orderNumber}`
                            : `Converted ${quotation.quotationNumber} to Sales Order ${order.orderNumber}`
                        );
                      } catch (err) {
                        setError(
                          err instanceof Error
                            ? err.message
                            : isRtl
                              ? 'فشل تحويل عرض السعر إلى طلب مبيعات.'
                              : 'Failed to convert quotation to sales order.'
                        );
                      } finally {
                        setConvertingQuotationId(null);
                      }
                    }
                  : undefined
              }
              onLoadToSales={
                onLoadSalesQuotationsToSales
                  ? (q) => {
                      onLoadSalesQuotationsToSales([q]);
                      setQuotationHistoryModalOpen(false);
                    }
                  : undefined
              }
              onPrint={(q) => handlePrintQuotation(q)}
              onDelete={
                onDeleteSalesQuotation
                  ? (quotationId) => void onDeleteSalesQuotation(quotationId)
                  : undefined
              }
              onClose={() => setQuotationHistoryModalOpen(false)}
            />,
            document.body
          )}
        {quotationDetailsModalOpen &&
          createPortal(
            <QuotationDetailsModal
              sections={quotationExtraDetails}
              onSave={setQuotationExtraDetails}
              onClose={() => setQuotationDetailsModalOpen(false)}
            />,
            document.body
          )}
      </div>
    </section>
  );
};
