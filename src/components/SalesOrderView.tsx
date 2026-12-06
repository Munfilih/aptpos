import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Edit2,
  FileCheck2,
  History,
  Plus,
  Save,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CreateSalesOrderInput,
  CreateSalesOrderItemInput,
  Customer,
  PaymentMethod,
  Product,
  Sale,
  SalesOrder,
  SalesOrderStatus,
  StoreSettings,
} from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { getPaymentMethods } from '../utils/paymentMethods';
import { AppDateInput } from './AppDateInput';

export interface SalesOrderViewProps {
  orders: SalesOrder[];
  products: Product[];
  customers: Customer[];
  settings: StoreSettings;
  cashierName: string;
  onCreateOrder: (input: CreateSalesOrderInput) => Promise<SalesOrder>;
  onUpdateOrder: (id: number, input: CreateSalesOrderInput) => Promise<SalesOrder>;
  onUpdateOrderStatus: (id: number, status: SalesOrderStatus) => Promise<SalesOrder>;
  onConvertToSale: (
    id: number,
    options?: { paymentMethod?: PaymentMethod; amountTendered?: number }
  ) => Promise<{ order: SalesOrder; sale: Sale }>;
  onDeleteOrder: (id: number) => Promise<void>;
  onOpenSalesHistory?: () => void;
}

interface ErpOrderGridRow {
  rowKey: string;
  productId: number | null;
  barcodeInput: string;
  itemSearch: string;
  productName: string;
  nameAr: string;
  unitName: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  stock: number | null;
}

const INITIAL_ROW_COUNT = 10;

const createEmptyRow = (): ErpOrderGridRow => ({
  rowKey: `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  productId: null,
  barcodeInput: '',
  itemSearch: '',
  productName: '',
  nameAr: '',
  unitName: '',
  quantity: 1,
  unitPrice: 0,
  taxRate: 15,
  stock: null,
});

const padRows = (rows: ErpOrderGridRow[]): ErpOrderGridRow[] => {
  const next = [...rows];
  const last = next[next.length - 1];
  if (last && last.productId !== null) {
    next.push(createEmptyRow());
  }
  while (next.length < INITIAL_ROW_COUNT) {
    next.push(createEmptyRow());
  }
  return next;
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const STATUS_BADGES: Record<
  SalesOrderStatus,
  { en: string; ar: string; cls: string }
> = {
  draft: {
    en: 'Draft',
    ar: 'مسودة',
    cls: 'border-slate-300 bg-slate-100 text-slate-700',
  },
  confirmed: {
    en: 'Confirmed',
    ar: 'مؤكد',
    cls: 'border-blue-200 bg-blue-50 text-blue-800',
  },
  partially_invoiced: {
    en: 'Partially Invoiced',
    ar: 'مفوتر جزئياً',
    cls: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  invoiced: {
    en: 'Invoiced',
    ar: 'تمت الفوترة',
    cls: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  cancelled: {
    en: 'Cancelled',
    ar: 'ملغي',
    cls: 'border-rose-200 bg-rose-50 text-rose-800',
  },
};

export const SalesOrderView: React.FC<SalesOrderViewProps> = ({
  orders,
  products,
  customers,
  settings,
  cashierName,
  onCreateOrder,
  onUpdateOrder,
  onUpdateOrderStatus,
  onConvertToSale,
  onDeleteOrder,
  onOpenSalesHistory,
}) => {
  const { language, isRtl } = useLanguage();
  const isAr = language === 'ar';
  const decimalPlaces = settings.decimalPoints ?? 2;
  const currency = settings.currencySymbol || 'SAR';
  const paymentMethods = useMemo(
    () => getPaymentMethods(settings.paymentMethods),
    [settings.paymentMethods]
  );

  const today = new Date().toISOString().slice(0, 10);

  // Active order state (null = new order)
  const [activeOrderId, setActiveOrderId] = useState<number | null>(null);
  const [isReadOnly, setIsReadOnly] = useState(false);

  // Header & Customer fields
  const [customerId, setCustomerId] = useState<number | null>(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  const [orderDate, setOrderDate] = useState(today);
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [taxType, setTaxType] = useState<'inclusive' | 'exclusive'>(
    settings.taxType === 'exclusive' ? 'exclusive' : 'inclusive'
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    paymentMethods[0] || 'Cash'
  );
  const [discountValue, setDiscountValue] = useState('0');
  const [discountType, setDiscountType] = useState<'fixed' | 'percent'>('fixed');
  const [advancePaid, setAdvancePaid] = useState('0');
  const [notes, setNotes] = useState('');

  // Grid state
  const [rows, setRows] = useState<ErpOrderGridRow[]>(() => padRows([]));
  const [activeItemDropdownRow, setActiveItemDropdownRow] = useState<string | null>(null);
  const [itemHighlightIndex, setItemHighlightIndex] = useState(0);
  const [activeBarcodeDropdownRow, setActiveBarcodeDropdownRow] = useState<string | null>(null);
  const [barcodeHighlightIndex, setBarcodeHighlightIndex] = useState(0);
  const [customerHighlightIndex, setCustomerHighlightIndex] = useState(0);
  const barcodeInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Modals & UI feedback
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | SalesOrderStatus>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [convertPaymentMethod, setConvertPaymentMethod] = useState<PaymentMethod>(
    paymentMethods[0] || 'Cash'
  );
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusBanner, setStatusBanner] = useState('');

  const activeOrder = useMemo(
    () => orders.find((o) => o.id === activeOrderId) || null,
    [orders, activeOrderId]
  );

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === customerId) || null,
    [customers, customerId]
  );

  const loadOrderIntoSheet = useCallback(
    (order: SalesOrder, readOnly = true) => {
      setErrorMsg('');
      setStatusBanner('');
      setActiveOrderId(order.id);
      setIsReadOnly(
        readOnly ||
          order.status === 'invoiced' ||
          order.status === 'partially_invoiced' ||
          order.status === 'cancelled'
      );
      setCustomerId(order.customerId ?? null);
      setCustomerSearch('');
      setOrderDate(order.orderDate || today);
      setExpectedDeliveryDate(order.expectedDeliveryDate || '');
      setTaxType(order.taxType === 'exclusive' ? 'exclusive' : 'inclusive');
      setPaymentMethod(order.paymentMethod || paymentMethods[0] || 'Cash');
      setDiscountValue(String(order.discountAmount || 0));
      setDiscountType('fixed');
      setAdvancePaid(String(order.advancePaid || 0));
      setNotes(order.notes || '');
      const mappedRows: ErpOrderGridRow[] = order.items.map((item) => {
        const prod = products.find((p) => p.id === item.productId);
        return {
          rowKey: `loaded-${item.id}-${item.productId}`,
          productId: item.productId,
          barcodeInput: prod?.barcode || item.sku || '',
          itemSearch: item.productName,
          productName: item.productName,
          nameAr: item.nameAr || prod?.nameAr || '',
          unitName: item.unitName || prod?.unit || 'pcs',
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          taxRate: prod?.taxRate ?? settings.taxRate ?? 15,
          stock: prod ? prod.stock : null,
        };
      });
      setRows(padRows(mappedRows));
    },
    [products, settings.taxRate, paymentMethods, today]
  );

  const resetToNewOrder = useCallback(() => {
    setErrorMsg('');
    setStatusBanner('');
    setActiveOrderId(null);
    setIsReadOnly(false);
    setCustomerId(null);
    setCustomerSearch('');
    setOrderDate(today);
    setExpectedDeliveryDate('');
    setTaxType(settings.taxType === 'exclusive' ? 'exclusive' : 'inclusive');
    setPaymentMethod(paymentMethods[0] || 'Cash');
    setDiscountValue('0');
    setDiscountType('fixed');
    setAdvancePaid('0');
    setNotes('');
    setRows(padRows([]));
  }, [settings.taxType, paymentMethods, today]);

  // Previous / Next navigation through orders
  const sortedOrderIds = useMemo(
    () => [...orders].sort((a, b) => a.id - b.id).map((o) => o.id),
    [orders]
  );

  const currentNavIndex = activeOrderId !== null ? sortedOrderIds.indexOf(activeOrderId) : -1;
  const canGoPrev =
    sortedOrderIds.length > 0 && (currentNavIndex === -1 || currentNavIndex > 0);
  const canGoNext =
    sortedOrderIds.length > 0 && currentNavIndex !== -1 && currentNavIndex < sortedOrderIds.length - 1;

  const navigateOrder = (dir: 'prev' | 'next') => {
    if (sortedOrderIds.length === 0) return;
    let targetId: number | null = null;
    if (dir === 'prev') {
      if (currentNavIndex === -1) {
        targetId = sortedOrderIds[sortedOrderIds.length - 1];
      } else if (currentNavIndex > 0) {
        targetId = sortedOrderIds[currentNavIndex - 1];
      }
    } else if (currentNavIndex !== -1 && currentNavIndex < sortedOrderIds.length - 1) {
      targetId = sortedOrderIds[currentNavIndex + 1];
    }
    if (targetId !== null) {
      const found = orders.find((o) => o.id === targetId);
      if (found) loadOrderIntoSheet(found, true);
    }
  };

  // Filtered customers
  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    const list = q
      ? customers.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            (c.nameAr || '').toLowerCase().includes(q) ||
            (c.phone || '').toLowerCase().includes(q) ||
            (c.vatNumber || '').toLowerCase().includes(q)
        )
      : customers;
    return list.slice(0, 12);
  }, [customers, customerSearch]);

  // Barcode / SKU index (primary barcode, SKU, multi-units, additional barcodes)
  const productsByBarcode = useMemo(() => {
    const map = new Map<
      string,
      { product: Product; unitName?: string; unitPrice?: number; barcode: string }
    >();
    const addKey = (
      code: string | undefined,
      product: Product,
      unitName?: string,
      unitPrice?: number
    ) => {
      if (!code) return;
      const key = code.trim().toLowerCase();
      if (!key || map.has(key)) return;
      map.set(key, { product, unitName, unitPrice, barcode: code.trim() });
    };
    for (const p of products) {
      addKey(p.barcode, p);
      addKey(p.sku, p);
      for (const u of p.multiUnits || []) {
        addKey(
          u.barcode,
          p,
          u.name,
          u.price ?? round2(p.retailPrice * u.unitsPerBase)
        );
      }
      for (const extra of p.additionalBarcodes || []) {
        const matchedUnit = extra.unitId
          ? p.multiUnits?.find((u) => u.id === extra.unitId)
          : undefined;
        addKey(
          extra.barcode,
          p,
          matchedUnit?.name,
          matchedUnit
            ? (matchedUnit.price ?? round2(p.retailPrice * matchedUnit.unitsPerBase))
            : undefined
        );
      }
    }
    return map;
  }, [products]);

  // Assign product to a row
  const assignProductToRow = (
    rowKey: string,
    product: Product,
    override?: { unitName?: string; unitPrice?: number; barcode?: string }
  ) => {
    setErrorMsg('');
    setRows((prev) => {
      const updated = prev.map((r) =>
        r.rowKey === rowKey
          ? {
              ...r,
              productId: product.id,
              barcodeInput: override?.barcode || product.barcode || product.sku,
              itemSearch: product.name,
              productName: product.name,
              nameAr: product.nameAr || '',
              unitName: override?.unitName || product.unit || 'pcs',
              quantity: r.quantity > 0 ? r.quantity : 1,
              unitPrice: Number(override?.unitPrice ?? product.retailPrice ?? 0),
              taxRate: product.taxRate ?? settings.taxRate ?? 15,
              stock: product.stock,
            }
          : r
      );
      return padRows(updated);
    });
    setActiveItemDropdownRow(null);
    setActiveBarcodeDropdownRow(null);
  };

  const handleBarcodeCommit = (
    rowKey: string,
    rowIndex: number,
    code: string,
    advanceFocus: boolean
  ) => {
    const q = code.trim().toLowerCase();
    if (!q) return;
    const match = productsByBarcode.get(q);
    if (match) {
      assignProductToRow(rowKey, match.product, {
        unitName: match.unitName,
        unitPrice: match.unitPrice,
        barcode: match.barcode,
      });
      if (advanceFocus) {
        setTimeout(() => {
          barcodeInputRefs.current[rowIndex + 1]?.focus();
        }, 0);
      }
    } else if (advanceFocus) {
      setErrorMsg(
        isAr
          ? `لم يتم العثور على صنف بالباركود أو SKU: ${code.trim()}`
          : `No product found for barcode/SKU: ${code.trim()}`
      );
    }
  };

  const computeRowAmounts = (row: ErpOrderGridRow) => {
    if (row.productId === null) {
      return { subtotal: 0, tax: 0, total: 0 };
    }
    const gross = Math.max(0, row.quantity * row.unitPrice);
    const rate = Math.max(0, row.taxRate || 0);
    if (taxType === 'inclusive') {
      const tax = rate > 0 ? round2((gross * rate) / (100 + rate)) : 0;
      return {
        subtotal: round2(gross - tax),
        tax,
        total: round2(gross),
      };
    }
    const tax = rate > 0 ? round2((gross * rate) / 100) : 0;
    return {
      subtotal: round2(gross),
      tax,
      total: round2(gross + tax),
    };
  };

  const totals = useMemo(() => {
    const filledRows = rows.filter((r) => r.productId !== null && r.quantity > 0);
    let grossTotal = 0;
    let rawSubtotal = 0;
    let rawTax = 0;
    for (const r of filledRows) {
      const a = computeRowAmounts(r);
      rawSubtotal += a.subtotal;
      rawTax += a.tax;
      grossTotal += a.total;
    }

    const discInput = Math.max(0, Number(discountValue) || 0);
    const discountAmount =
      discountType === 'percent'
        ? round2(Math.min(grossTotal, (grossTotal * discInput) / 100))
        : round2(Math.min(grossTotal, discInput));

    const total = round2(Math.max(0, grossTotal - discountAmount));
    const discountRatio = grossTotal > 0 ? total / grossTotal : 1;
    const subtotal = round2(rawSubtotal * discountRatio);
    const tax = round2(rawTax * discountRatio);
    const adv = Math.max(0, Number(advancePaid) || 0);

    const items: CreateSalesOrderItemInput[] = filledRows.map((r) => {
      const a = computeRowAmounts(r);
      const lineDisc = round2(a.total * (1 - discountRatio));
      return {
        productId: r.productId!,
        sku: r.barcodeInput || '',
        productName: r.productName,
        nameAr: r.nameAr || undefined,
        quantity: r.quantity,
        unitPrice: r.unitPrice,
        discountAmount: lineDisc,
        taxAmount: round2(a.tax * discountRatio),
        lineTotal: round2(a.total - lineDisc),
        unitName: r.unitName || undefined,
      };
    });

    return {
      grossTotal: round2(grossTotal),
      subtotal,
      discountAmount,
      tax,
      total,
      advancePaid: round2(adv),
      balanceDue: round2(Math.max(0, total - adv)),
      items,
    };
  }, [rows, taxType, discountValue, discountType, advancePaid]);

  const handleSave = useCallback(
    async (targetStatus: 'confirmed' | 'draft') => {
      if (isReadOnly) return;
      setErrorMsg('');
      setStatusBanner('');
      if (totals.items.length === 0) {
        setErrorMsg(
          isAr
            ? 'يرجى إضافة صنف واحد على الأقل قبل الحفظ.'
            : 'Please add at least one item before saving.'
        );
        return;
      }

      const payload: CreateSalesOrderInput = {
        orderDate,
        expectedDeliveryDate: expectedDeliveryDate || undefined,
        status: targetStatus,
        customerId: selectedCustomer?.id ?? undefined,
        customerName: selectedCustomer?.name || (isAr ? 'عميل نقدي' : 'Walk-in Customer'),
        customerPhone: selectedCustomer?.phone || undefined,
        customerTaxNumber: selectedCustomer?.vatNumber || undefined,
        invoiceType: selectedCustomer?.vatNumber ? 'b2b' : 'b2c',
        taxType,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxAmount: totals.tax,
        total: totals.total,
        advancePaid: totals.advancePaid,
        paymentMethod,
        notes: notes.trim() || undefined,
        cashierName,
        items: totals.items,
      };

      setSaving(true);
      try {
        if (activeOrder) {
          const updated = await onUpdateOrder(activeOrder.id, payload);
          loadOrderIntoSheet(updated, true);
          setStatusBanner(
            isAr
              ? `تم تحديث طلب المبيعات ${updated.orderNumber}`
              : `Updated Sales Order ${updated.orderNumber}`
          );
        } else {
          const created = await onCreateOrder(payload);
          loadOrderIntoSheet(created, true);
          setStatusBanner(
            isAr
              ? `تم حفظ طلب المبيعات ${created.orderNumber}`
              : `Saved Sales Order ${created.orderNumber}`
          );
        }
      } catch (err) {
        setErrorMsg((err as Error).message || 'Failed to save sales order');
      } finally {
        setSaving(false);
      }
    },
    [
      isReadOnly,
      totals,
      isAr,
      orderDate,
      expectedDeliveryDate,
      selectedCustomer,
      taxType,
      paymentMethod,
      notes,
      cashierName,
      activeOrder,
      onUpdateOrder,
      onCreateOrder,
      loadOrderIntoSheet,
    ]
  );

  // Alt+S / Alt+D keyboard shortcuts matching ErpSalesView
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || isReadOnly) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        void handleSave('confirmed');
      } else if (key === 'd') {
        e.preventDefault();
        void handleSave('draft');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSave, isReadOnly]);

  const handleConfirmConvert = async () => {
    if (!activeOrder) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await onConvertToSale(activeOrder.id, {
        paymentMethod: convertPaymentMethod,
        amountTendered: activeOrder.total,
      });
      setConvertModalOpen(false);
      loadOrderIntoSheet(res.order, true);
      setStatusBanner(
        isAr
          ? `تم تحويل الطلب ${res.order.orderNumber} إلى الفاتورة ${res.sale.receiptNumber}`
          : `Converted ${res.order.orderNumber} → Sales Invoice ${res.sale.receiptNumber}`
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteActiveOrder = async () => {
    if (!activeOrder) return;
    setBusy(true);
    setErrorMsg('');
    try {
      await onDeleteOrder(activeOrder.id);
      resetToNewOrder();
      setStatusBanner(
        isAr ? `تم حذف الطلب ${activeOrder.orderNumber}` : `Deleted ${activeOrder.orderNumber}`
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const filteredHistoryOrders = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (historyStatusFilter !== 'all' && o.status !== historyStatusFilter) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        (o.customerPhone || '').toLowerCase().includes(q) ||
        (o.convertedReceiptNumber || '').toLowerCase().includes(q)
      );
    });
  }, [orders, historyStatusFilter, historySearch]);

  const canEditActive =
    activeOrder !== null &&
    (activeOrder.status === 'draft' || activeOrder.status === 'confirmed');

  return (
    <section className="entry-grid-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-x-auto overflow-y-hidden bg-slate-100/70 text-slate-900">
      <div className="mx-auto flex min-h-0 min-w-0 w-full max-w-[1440px] flex-1 flex-col border-x border-slate-200 bg-white">
        {/* Top ERP Header */}
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold text-slate-900">
                  {isAr ? 'إدخال طلب مبيعات' : 'Sales Order Entry'}
                </h1>
                {activeOrder ? (
                  <span
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                      STATUS_BADGES[activeOrder.status].cls
                    }`}
                  >
                    {isAr
                      ? STATUS_BADGES[activeOrder.status].ar
                      : STATUS_BADGES[activeOrder.status].en}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-md border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-800">
                    {isAr ? 'طلب جديد' : 'New Order'}
                  </span>
                )}

                {(activeOrder || orders.length > 0) && (
                  <div
                    dir={isRtl ? 'rtl' : 'ltr'}
                    className="inline-flex items-center gap-1"
                  >
                    <button
                      type="button"
                      disabled={!canGoPrev}
                      onClick={() => navigateOrder('prev')}
                      title={isAr ? 'الطلب السابق' : 'Previous order'}
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-800">
                      {activeOrder ? activeOrder.orderNumber : 'SO-NEW'}
                    </span>
                    <button
                      type="button"
                      disabled={!canGoNext}
                      onClick={() => navigateOrder('next')}
                      title={isAr ? 'الطلب التالي' : 'Next order'}
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {activeOrder?.convertedReceiptNumber && (
                  <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800">
                    → {activeOrder.convertedReceiptNumber}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                {isReadOnly
                  ? isAr
                    ? 'عرض فقط · اختر تعديل الطلب لإجراء تغييرات أو تحويله لفاتورة'
                    : 'Read-only · Choose Edit Order to modify or Convert to Sales Invoice'
                  : isAr
                    ? 'aptERP · طلبات المبيعات · حفظ Alt+S · مسودة Alt+D'
                    : 'aptERP · Sales Orders · Save Alt+S · Draft Alt+D'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {isReadOnly && canEditActive && (
              <button
                type="button"
                onClick={() => setIsReadOnly(false)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
              >
                <Edit2 className="h-3.5 w-3.5" />
                {isAr ? 'تعديل الطلب' : 'Edit Order'}
              </button>
            )}
            {canEditActive && (
              <button
                type="button"
                onClick={() => {
                  setConvertPaymentMethod(activeOrder.paymentMethod || paymentMethods[0] || 'Cash');
                  setConvertModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                {isAr ? 'تحويل إلى فاتورة مبيعات' : 'Convert to Invoice'}
              </button>
            )}
            {canEditActive && (
              <button
                type="button"
                disabled={busy}
                onClick={handleDeleteActiveOrder}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {isAr ? 'حذف' : 'Delete'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setHistoryModalOpen(true)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <History className="h-3.5 w-3.5" />
              {isAr ? `سجل الطلبات (${orders.length})` : `Order History (${orders.length})`}
            </button>
            <button
              type="button"
              onClick={resetToNewOrder}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {isAr ? 'طلب جديد' : 'New Order'}
            </button>
          </div>
        </header>

        {/* Alerts */}
        {(errorMsg || statusBanner) && (
          <div className="shrink-0 border-b border-slate-200 px-4 py-1.5 text-xs">
            {errorMsg && (
              <div className="flex items-center justify-between text-rose-700 font-medium">
                <span>{errorMsg}</span>
                <button type="button" onClick={() => setErrorMsg('')}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            {statusBanner && (
              <div className="flex items-center justify-between text-emerald-700 font-medium">
                <span>{statusBanner}</span>
                <button type="button" onClick={() => setStatusBanner('')}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Customer & Order Metadata Strip */}
        <div className="grid shrink-0 grid-cols-1 gap-2.5 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <div className="mb-1 flex items-center justify-between">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                {isAr ? 'العميل' : 'Customer'}
              </label>
              <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-700">
                {selectedCustomer?.vatNumber ? 'B2B (VAT)' : 'B2C'}
              </span>
            </div>
            <div className="relative">
              <Search
                className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 ${
                  isRtl ? 'right-2.5' : 'left-2.5'
                }`}
              />
              <input
                type="text"
                disabled={isReadOnly}
                autoComplete="off"
                value={
                  customerSearchOpen
                    ? customerSearch
                    : selectedCustomer
                      ? isAr
                        ? selectedCustomer.nameAr || selectedCustomer.name
                        : selectedCustomer.name
                      : isAr
                        ? 'عميل نقدي (Walk-in)'
                        : 'Walk-in Customer'
                }
                onFocus={() => {
                  if (isReadOnly) return;
                  setCustomerSearch('');
                  setCustomerHighlightIndex(0);
                  setCustomerSearchOpen(true);
                }}
                onClick={() => {
                  if (isReadOnly || customerSearchOpen) return;
                  setCustomerSearch('');
                  setCustomerHighlightIndex(0);
                  setCustomerSearchOpen(true);
                }}
                onBlur={() => setTimeout(() => setCustomerSearchOpen(false), 140)}
                onChange={(e) => {
                  setCustomerSearch(e.target.value);
                  setCustomerHighlightIndex(0);
                  setCustomerSearchOpen(true);
                }}
                onKeyDown={(e) => {
                  if (isReadOnly) return;
                  const totalOptions = filteredCustomers.length + 1;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (!customerSearchOpen) {
                      setCustomerSearchOpen(true);
                      setCustomerHighlightIndex(0);
                    } else {
                      setCustomerHighlightIndex((prev) => (prev + 1) % totalOptions);
                    }
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    if (!customerSearchOpen) {
                      setCustomerSearchOpen(true);
                      setCustomerHighlightIndex(totalOptions - 1);
                    } else {
                      setCustomerHighlightIndex(
                        (prev) => (prev - 1 + totalOptions) % totalOptions
                      );
                    }
                  } else if (e.key === 'Enter' && customerSearchOpen) {
                    e.preventDefault();
                    if (customerHighlightIndex === 0) {
                      setCustomerId(null);
                      setCustomerSearch('');
                      setCustomerSearchOpen(false);
                    } else {
                      const picked = filteredCustomers[customerHighlightIndex - 1];
                      if (picked) {
                        setCustomerId(picked.id);
                        setCustomerSearch('');
                        setCustomerSearchOpen(false);
                      }
                    }
                  } else if (e.key === 'Escape' && customerSearchOpen) {
                    e.preventDefault();
                    setCustomerSearchOpen(false);
                  }
                }}
                placeholder={isAr ? 'ابحث عن العميل...' : 'Search customer by name or phone...'}
                className={`w-full rounded border border-slate-200 bg-white py-1.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none disabled:bg-slate-100 ${
                  isRtl ? 'pr-8 pl-7' : 'pl-8 pr-7'
                }`}
              />
              {customerId !== null && !isReadOnly && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setCustomerId(null);
                    setCustomerSearch('');
                  }}
                  className={`absolute top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 ${
                    isRtl ? 'left-2' : 'right-2'
                  }`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              {customerSearchOpen && !isReadOnly && (
                <div className="absolute inset-x-0 top-full z-30 mt-0.5 max-h-56 overflow-y-auto rounded border border-slate-200 bg-white shadow-lg">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setCustomerHighlightIndex(0)}
                    onClick={() => {
                      setCustomerId(null);
                      setCustomerSearch('');
                      setCustomerSearchOpen(false);
                    }}
                    className={`w-full border-b border-slate-100 px-3 py-2 text-start text-xs font-medium text-slate-700 ${
                      customerHighlightIndex === 0 ? 'bg-blue-100 text-blue-900' : 'hover:bg-blue-50'
                    }`}
                  >
                    {isAr ? 'عميل نقدي (Walk-in)' : 'Walk-in Customer'}
                  </button>
                  {filteredCustomers.map((entry, cIdx) => {
                    const optionIdx = cIdx + 1;
                    const highlighted = customerHighlightIndex === optionIdx;
                    return (
                    <button
                      key={entry.id}
                      type="button"
                      ref={(el) => {
                        if (highlighted && el) el.scrollIntoView({ block: 'nearest' });
                      }}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setCustomerHighlightIndex(optionIdx)}
                      onClick={() => {
                        setCustomerId(entry.id);
                        setCustomerSearch('');
                        setCustomerSearchOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-start text-xs last:border-0 ${
                        highlighted ? 'bg-blue-100 text-blue-900' : 'hover:bg-blue-50'
                      }`}
                    >
                      <span className="truncate font-medium text-slate-900">
                        {isAr ? entry.nameAr || entry.name : entry.name}
                      </span>
                      {entry.phone && (
                        <span className="shrink-0 font-mono text-[10px] text-slate-500">
                          {entry.phone}
                        </span>
                      )}
                    </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              {isAr ? 'تاريخ الطلب' : 'Order Date'}
            </label>
            <AppDateInput
              value={orderDate}
              disabled={isReadOnly}
              onChange={setOrderDate}
              className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              {isAr ? 'تاريخ التسليم المتوقع' : 'Expected Delivery'}
            </label>
            <AppDateInput
              value={expectedDeliveryDate}
              disabled={isReadOnly}
              onChange={setExpectedDeliveryDate}
              className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              {isAr ? 'وضع الضريبة' : 'Tax Mode'}
            </label>
            <select
              disabled={isReadOnly}
              value={taxType}
              onChange={(e) =>
                setTaxType(e.target.value === 'exclusive' ? 'exclusive' : 'inclusive')
              }
              className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-blue-700 focus:outline-none disabled:bg-slate-100"
            >
              <option value="inclusive">{isAr ? 'شامل الضريبة' : 'Tax Inclusive'}</option>
              <option value="exclusive">{isAr ? 'غير شامل الضريبة' : 'Tax Exclusive'}</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              {isAr ? 'هاتف العميل' : 'Customer Phone'}
            </label>
            <input
              type="text"
              readOnly
              value={selectedCustomer?.phone || activeOrder?.customerPhone || '—'}
              className="w-full rounded border border-slate-200 bg-slate-100 px-2.5 py-1.5 font-mono text-xs text-slate-600"
            />
          </div>
        </div>

        {/* Spreadsheet-Style ERP Line Grid */}
        <div className="min-h-0 flex-1 overflow-auto bg-white">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] font-semibold text-slate-700 shadow-[inset_0_-1px_0_0_#cbd5e1]">
              <tr>
                <th className="w-10 border-r border-slate-200 px-2 py-2 text-center">#</th>
                <th className="w-28 border-r border-slate-200 px-2 py-2 text-start">
                  {isAr ? 'الباركود / SKU' : 'Barcode'}
                </th>
                <th className="min-w-[220px] border-r border-slate-200 px-2 py-2 text-start">
                  {isAr ? 'اسم الصنف' : 'Item Name'}
                </th>
                <th className="w-44 border-r border-slate-200 px-2 py-2 text-start">
                  {isAr ? 'الاسم العربي' : 'Arabic Name'}
                </th>
                <th className="w-20 border-r border-slate-200 px-2 py-2 text-end">
                  {isAr ? 'الكمية' : 'Qty'}
                </th>
                <th className="w-20 border-r border-slate-200 px-2 py-2 text-center">
                  {isAr ? 'الوحدة' : 'Unit'}
                </th>
                <th className="w-24 border-r border-slate-200 px-2 py-2 text-end">
                  {isAr ? 'السعر' : 'Rate'}
                </th>
                <th className="w-24 border-r border-slate-200 px-2 py-2 text-end">
                  {isAr ? 'المجموع' : 'Subtotal'}
                </th>
                <th className="w-16 border-r border-slate-200 px-2 py-2 text-end">
                  {isAr ? 'ض%' : 'Tax%'}
                </th>
                <th className="w-20 border-r border-slate-200 px-2 py-2 text-end">
                  {isAr ? 'الضريبة' : 'Tax'}
                </th>
                <th className="w-20 border-r border-slate-200 px-2 py-2 text-end">
                  {isAr ? 'المخزون' : 'Stock'}
                </th>
                <th className="w-24 border-r border-slate-200 px-2 py-2 text-end">
                  {isAr ? 'الإجمالي' : 'Total'}
                </th>
                <th className="w-10 px-2 py-2 text-center" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                const amounts = computeRowAmounts(row);
                const q = row.itemSearch.trim().toLowerCase();
                const matchingProducts = q
                  ? products
                      .filter(
                        (p) =>
                          p.name.toLowerCase().includes(q) ||
                          (p.nameAr || '').toLowerCase().includes(q) ||
                          p.sku.toLowerCase().includes(q) ||
                          (p.barcode || '').toLowerCase().includes(q)
                      )
                      .slice(0, 10)
                  : products.slice(0, 10);

                return (
                  <tr
                    key={row.rowKey}
                    className="border-b border-slate-200 hover:bg-blue-50/30"
                  >
                    <td className="border-r border-slate-200 bg-slate-50/70 px-2 py-1 text-center font-mono text-[11px] text-slate-500">
                      {idx + 1}
                    </td>

                    {/* Barcode */}
                    <td className="relative border-r border-slate-200 p-0">
                      {(() => {
                        const bq = row.barcodeInput.trim().toLowerCase();
                        const barcodeMatches = bq
                          ? products
                              .filter(
                                (p) =>
                                  (p.barcode || '').toLowerCase().includes(bq) ||
                                  p.sku.toLowerCase().includes(bq) ||
                                  p.name.toLowerCase().includes(bq) ||
                                  (p.multiUnits || []).some((u) =>
                                    (u.barcode || '').toLowerCase().includes(bq)
                                  ) ||
                                  (p.additionalBarcodes || []).some((b) =>
                                    b.barcode.toLowerCase().includes(bq)
                                  )
                              )
                              .slice(0, 10)
                          : [];
                        const isBarcodeOpen =
                          activeBarcodeDropdownRow === row.rowKey &&
                          !isReadOnly &&
                          row.productId === null &&
                          barcodeMatches.length > 0;
                        return (
                          <>
                            <input
                              ref={(el) => {
                                barcodeInputRefs.current[idx] = el;
                              }}
                              type="text"
                              disabled={isReadOnly}
                              value={row.barcodeInput}
                              onFocus={() => {
                                if (!isReadOnly && row.productId === null) {
                                  setBarcodeHighlightIndex(0);
                                  setActiveBarcodeDropdownRow(row.rowKey);
                                }
                              }}
                              onBlur={() => {
                                setTimeout(() => setActiveBarcodeDropdownRow(null), 150);
                                if (!isReadOnly && row.productId === null && row.barcodeInput.trim()) {
                                  handleBarcodeCommit(row.rowKey, idx, row.barcodeInput, false);
                                }
                              }}
                              onChange={(e) => {
                                const val = e.target.value;
                                setErrorMsg('');
                                setRows((prev) =>
                                  prev.map((r) => {
                                    if (r.rowKey !== row.rowKey) return r;
                                    if (!val.trim()) {
                                      return {
                                        ...createEmptyRow(),
                                        rowKey: r.rowKey,
                                        barcodeInput: val,
                                      };
                                    }
                                    return { ...r, barcodeInput: val, productId: null };
                                  })
                                );
                                setBarcodeHighlightIndex(0);
                                setActiveBarcodeDropdownRow(row.rowKey);
                              }}
                              onKeyDown={(e) => {
                                if (isReadOnly) return;
                                if (e.key === 'ArrowDown' && isBarcodeOpen) {
                                  e.preventDefault();
                                  setBarcodeHighlightIndex(
                                    (prev) => (prev + 1) % barcodeMatches.length
                                  );
                                } else if (e.key === 'ArrowUp' && isBarcodeOpen) {
                                  e.preventDefault();
                                  setBarcodeHighlightIndex(
                                    (prev) =>
                                      (prev - 1 + barcodeMatches.length) % barcodeMatches.length
                                  );
                                } else if (e.key === 'Escape' && isBarcodeOpen) {
                                  e.preventDefault();
                                  setActiveBarcodeDropdownRow(null);
                                } else if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const exact = productsByBarcode.get(
                                    row.barcodeInput.trim().toLowerCase()
                                  );
                                  if (exact) {
                                    handleBarcodeCommit(row.rowKey, idx, row.barcodeInput, true);
                                  } else if (isBarcodeOpen) {
                                    const picked =
                                      barcodeMatches[barcodeHighlightIndex] || barcodeMatches[0];
                                    if (picked) {
                                      assignProductToRow(row.rowKey, picked);
                                      setTimeout(() => {
                                        barcodeInputRefs.current[idx + 1]?.focus();
                                      }, 0);
                                    }
                                  } else {
                                    handleBarcodeCommit(row.rowKey, idx, row.barcodeInput, true);
                                  }
                                }
                              }}
                              className="w-full bg-transparent px-2 py-1.5 font-mono text-xs focus:bg-blue-50 focus:outline-none disabled:text-slate-600"
                            />
                            {isBarcodeOpen && (
                              <div className="absolute left-0 top-full z-30 w-80 max-h-56 overflow-y-auto rounded border border-slate-200 bg-white shadow-xl">
                                {barcodeMatches.map((p, bIdx) => {
                                  const highlighted = barcodeHighlightIndex === bIdx;
                                  return (
                                    <button
                                      key={p.id}
                                      type="button"
                                      ref={(el) => {
                                        if (highlighted && el) el.scrollIntoView({ block: 'nearest' });
                                      }}
                                      onMouseDown={(e) => e.preventDefault()}
                                      onMouseEnter={() => setBarcodeHighlightIndex(bIdx)}
                                      onClick={() => assignProductToRow(row.rowKey, p)}
                                      className={`flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-1.5 text-start text-xs last:border-b-0 ${
                                        highlighted ? 'bg-blue-100 text-blue-900' : 'hover:bg-blue-50'
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <div className="truncate font-semibold text-slate-900">
                                          {p.name}
                                        </div>
                                        <div className="font-mono text-[10px] text-slate-500">
                                          {p.barcode || p.sku} · SKU: {p.sku}
                                        </div>
                                      </div>
                                      <span className="shrink-0 font-mono font-bold text-blue-700">
                                        {p.retailPrice.toFixed(decimalPlaces)}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </td>

                    {/* Item Name with inline combobox */}
                    <td className="relative border-r border-slate-200 p-0">
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={row.itemSearch}
                        onFocus={() => {
                          if (!isReadOnly) {
                            setItemHighlightIndex(0);
                            setActiveItemDropdownRow(row.rowKey);
                          }
                        }}
                        onBlur={() => setTimeout(() => setActiveItemDropdownRow(null), 150)}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRows((prev) =>
                            prev.map((r) =>
                              r.rowKey === row.rowKey
                                ? { ...r, itemSearch: val, productId: null }
                                : r
                            )
                          );
                          setItemHighlightIndex(0);
                          setActiveItemDropdownRow(row.rowKey);
                        }}
                        onKeyDown={(e) => {
                          if (isReadOnly) return;
                          const isOpen = activeItemDropdownRow === row.rowKey;
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            if (!isOpen) {
                              setItemHighlightIndex(0);
                              setActiveItemDropdownRow(row.rowKey);
                            } else if (matchingProducts.length > 0) {
                              setItemHighlightIndex(
                                (prev) => (prev + 1) % matchingProducts.length
                              );
                            }
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            if (!isOpen) {
                              setItemHighlightIndex(Math.max(0, matchingProducts.length - 1));
                              setActiveItemDropdownRow(row.rowKey);
                            } else if (matchingProducts.length > 0) {
                              setItemHighlightIndex(
                                (prev) =>
                                  (prev - 1 + matchingProducts.length) % matchingProducts.length
                              );
                            }
                          } else if (e.key === 'Enter' && isOpen && matchingProducts.length > 0) {
                            e.preventDefault();
                            const picked =
                              matchingProducts[itemHighlightIndex] || matchingProducts[0];
                            if (picked) assignProductToRow(row.rowKey, picked);
                          } else if (e.key === 'Escape' && isOpen) {
                            e.preventDefault();
                            setActiveItemDropdownRow(null);
                          }
                        }}
                        placeholder={idx === 0 && !isReadOnly ? (isAr ? 'ابحث عن صنف...' : 'Type item name...') : ''}
                        className="w-full bg-transparent px-2 py-1.5 text-xs font-medium focus:bg-blue-50 focus:outline-none disabled:text-slate-700"
                      />
                      {activeItemDropdownRow === row.rowKey &&
                        !isReadOnly &&
                        matchingProducts.length > 0 && (
                          <div className="absolute left-0 top-full z-30 w-80 max-h-56 overflow-y-auto rounded border border-slate-200 bg-white shadow-xl">
                            {matchingProducts.map((p, pIdx) => {
                              const highlighted = itemHighlightIndex === pIdx;
                              return (
                              <button
                                key={p.id}
                                type="button"
                                ref={(el) => {
                                  if (highlighted && el) el.scrollIntoView({ block: 'nearest' });
                                }}
                                onMouseDown={(e) => e.preventDefault()}
                                onMouseEnter={() => setItemHighlightIndex(pIdx)}
                                onClick={() => assignProductToRow(row.rowKey, p)}
                                className={`flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-1.5 text-start text-xs last:border-b-0 ${
                                  highlighted ? 'bg-blue-100 text-blue-900' : 'hover:bg-blue-50'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="truncate font-semibold text-slate-900">
                                    {p.name}
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {p.sku} · {isAr ? 'المخزون:' : 'Stock:'} {p.stock}
                                  </div>
                                </div>
                                <span className="shrink-0 font-mono font-bold text-blue-700">
                                  {p.retailPrice.toFixed(decimalPlaces)}
                                </span>
                              </button>
                              );
                            })}
                          </div>
                        )}
                    </td>

                    {/* Arabic Name */}
                    <td className="border-r border-slate-200 px-2 py-1.5 text-xs text-slate-600 truncate max-w-[176px]">
                      {row.nameAr || '—'}
                    </td>

                    {/* Qty */}
                    <td className="border-r border-slate-200 p-0">
                      <input
                        type="number"
                        min={1}
                        disabled={isReadOnly || row.productId === null}
                        value={row.productId !== null ? row.quantity : ''}
                        onChange={(e) => {
                          const qty = Math.max(1, Number(e.target.value) || 1);
                          setRows((prev) =>
                            prev.map((r) =>
                              r.rowKey === row.rowKey ? { ...r, quantity: qty } : r
                            )
                          );
                        }}
                        className="w-full bg-transparent px-2 py-1.5 text-end font-mono text-xs focus:bg-blue-50 focus:outline-none disabled:text-slate-600"
                      />
                    </td>

                    {/* Unit */}
                    <td className="border-r border-slate-200 px-2 py-1.5 text-center text-[11px] text-slate-600">
                      {row.productId !== null ? row.unitName : ''}
                    </td>

                    {/* Rate */}
                    <td className="border-r border-slate-200 p-0">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        disabled={isReadOnly || row.productId === null}
                        value={row.productId !== null ? row.unitPrice : ''}
                        onChange={(e) => {
                          const price = Math.max(0, Number(e.target.value) || 0);
                          setRows((prev) =>
                            prev.map((r) =>
                              r.rowKey === row.rowKey ? { ...r, unitPrice: price } : r
                            )
                          );
                        }}
                        className="w-full bg-transparent px-2 py-1.5 text-end font-mono text-xs focus:bg-blue-50 focus:outline-none disabled:text-slate-600"
                      />
                    </td>

                    {/* Subtotal */}
                    <td className="border-r border-slate-200 px-2 py-1.5 text-end font-mono text-xs text-slate-700">
                      {row.productId !== null ? amounts.subtotal.toFixed(decimalPlaces) : ''}
                    </td>

                    {/* Tax % */}
                    <td className="border-r border-slate-200 px-2 py-1.5 text-end font-mono text-xs text-slate-500">
                      {row.productId !== null ? `${row.taxRate}%` : ''}
                    </td>

                    {/* Tax */}
                    <td className="border-r border-slate-200 px-2 py-1.5 text-end font-mono text-xs text-slate-700">
                      {row.productId !== null ? amounts.tax.toFixed(decimalPlaces) : ''}
                    </td>

                    {/* Stock */}
                    <td className="border-r border-slate-200 px-2 py-1.5 text-end font-mono text-xs text-slate-500">
                      {row.stock !== null ? row.stock : ''}
                    </td>

                    {/* Line Total */}
                    <td className="border-r border-slate-200 px-2 py-1.5 text-end font-mono text-xs font-semibold text-slate-900">
                      {row.productId !== null ? amounts.total.toFixed(decimalPlaces) : ''}
                    </td>

                    {/* Delete Row */}
                    <td className="px-1 py-1 text-center">
                      {row.productId !== null && !isReadOnly && (
                        <button
                          type="button"
                          onClick={() =>
                            setRows((prev) =>
                              padRows(prev.filter((r) => r.rowKey !== row.rowKey))
                            )
                          }
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Bottom ERP Footer Strip */}
        <footer className="shrink-0 border-t border-slate-200 bg-slate-50 px-4 py-3">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:col-span-2">
              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                  {isAr ? 'طريقة الدفع' : 'Payment Method'}
                </label>
                <select
                  disabled={isReadOnly}
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-blue-700 focus:outline-none disabled:bg-slate-100"
                >
                  {paymentMethods.map((pm) => (
                    <option key={pm} value={pm}>
                      {pm}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                  {isAr ? 'الخصم' : 'Discount'}
                </label>
                <div className="flex gap-1">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={isReadOnly}
                    value={discountValue}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    className="w-full min-w-0 rounded border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none disabled:bg-slate-100"
                  />
                  <select
                    disabled={isReadOnly}
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as 'fixed' | 'percent')}
                    className="w-16 shrink-0 rounded border border-slate-200 bg-white px-1.5 py-1.5 text-xs focus:border-blue-700 focus:outline-none disabled:bg-slate-100"
                  >
                    <option value="fixed">{currency}</option>
                    <option value="percent">%</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                  {isAr ? 'دفعة مقدمة' : 'Advance Paid'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={isReadOnly}
                  value={advancePaid}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setAdvancePaid(e.target.value)}
                  className="w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              <div className="col-span-2 sm:col-span-1">
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                  {isAr ? 'ملاحظات / مرجع' : 'Notes / Reference'}
                </label>
                <input
                  type="text"
                  disabled={isReadOnly}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={isAr ? 'ملاحظات الطلب...' : 'Optional order notes...'}
                  className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none disabled:bg-slate-100"
                />
              </div>
            </div>

            {/* Totals & Action Buttons */}
            <div className="flex flex-col justify-between gap-2 border-t border-slate-200 pt-2 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
              <table className="w-full border-collapse text-xs">
                <tbody>
                  {totals.discountAmount > 0 && (
                    <tr>
                      <th scope="row" className="py-0.5 text-start font-medium text-slate-500">
                        {isAr ? 'الخصم:' : 'Discount:'}
                      </th>
                      <td className="py-0.5 text-right font-mono tabular-nums text-amber-700">
                        −{currency} {totals.discountAmount.toFixed(decimalPlaces)}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <th scope="row" className="py-0.5 text-start font-medium text-slate-500">
                      {isAr ? 'المجموع الفرعي:' : 'Subtotal:'}
                    </th>
                    <td className="py-0.5 text-right font-mono tabular-nums text-slate-800">
                      {currency} {totals.subtotal.toFixed(decimalPlaces)}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="py-0.5 text-start font-medium text-slate-500">
                      {isAr ? 'الضريبة:' : 'Tax:'}
                    </th>
                    <td className="py-0.5 text-right font-mono tabular-nums text-slate-800">
                      {currency} {totals.tax.toFixed(decimalPlaces)}
                    </td>
                  </tr>
                  <tr className="border-t border-slate-200 text-sm font-bold text-slate-900">
                    <th scope="row" className="py-1 text-start">
                      {isAr ? 'الإجمالي الكلي:' : 'Grand Total:'}
                    </th>
                    <td className="py-1 text-right font-mono text-base tabular-nums text-blue-800">
                      {currency} {totals.total.toFixed(decimalPlaces)}
                    </td>
                  </tr>
                  {totals.advancePaid > 0 && (
                    <tr>
                      <th scope="row" className="py-0.5 text-start text-[11px] font-medium text-emerald-700">
                        {isAr ? 'المتبقي:' : 'Balance Due:'}
                      </th>
                      <td className="py-0.5 text-right font-mono text-[11px] font-semibold tabular-nums text-emerald-700">
                        {currency} {totals.balanceDue.toFixed(decimalPlaces)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>

              {isReadOnly ? (
                <div className="flex gap-2">
                  {canEditActive && (
                    <button
                      type="button"
                      onClick={() => {
                        setConvertPaymentMethod(
                          activeOrder.paymentMethod || paymentMethods[0] || 'Cash'
                        );
                        setConvertModalOpen(true);
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <FileCheck2 className="h-3.5 w-3.5" />
                      {isAr ? 'تحويل إلى فاتورة' : 'Convert to Invoice'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={resetToNewOrder}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {isAr ? 'طلب جديد' : 'New Order'}
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={saving || totals.items.length === 0}
                    onClick={() => void handleSave('draft')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {isAr ? 'مسودة' : 'Save Draft'}
                  </button>
                  <button
                    type="button"
                    disabled={saving || totals.items.length === 0}
                    onClick={() => void handleSave('confirmed')}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {saving
                      ? isAr
                        ? 'جارٍ الحفظ...'
                        : 'Saving...'
                      : activeOrder
                        ? isAr
                          ? 'تحديث الطلب'
                          : 'Update Order'
                        : isAr
                          ? 'تأكيد وحفظ الطلب'
                          : 'Confirm & Save Order'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </footer>
      </div>

      {/* Order History Modal */}
      {historyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-blue-700" />
                <h2 className="text-sm font-bold text-slate-900">
                  {isAr ? 'سجل طلبات المبيعات' : 'Sales Order History'}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                {onOpenSalesHistory && (
                  <button
                    type="button"
                    onClick={() => {
                      setHistoryModalOpen(false);
                      onOpenSalesHistory();
                    }}
                    className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {isAr ? 'سجل الفواتير' : 'Sales History'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setHistoryModalOpen(false)}
                  className="rounded p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'all', en: 'All', ar: 'الكل' },
                    { id: 'draft', en: 'Draft', ar: 'مسودة' },
                    { id: 'confirmed', en: 'Confirmed', ar: 'مؤكد' },
                    { id: 'invoiced', en: 'Invoiced', ar: 'مفوتر' },
                    { id: 'cancelled', en: 'Cancelled', ar: 'ملغي' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setHistoryStatusFilter(tab.id)}
                    className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                      historyStatusFilter === tab.id
                        ? 'bg-blue-700 text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {isAr ? tab.ar : tab.en}
                  </button>
                ))}
              </div>
              <div className="relative w-64">
                <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder={isAr ? 'بحث برقم الطلب أو العميل...' : 'Search order # or customer...'}
                  className="w-full rounded border border-slate-200 bg-white py-1 ps-8 pe-2.5 text-xs focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-auto">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-100 text-[11px] font-semibold text-slate-700 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-start">{isAr ? 'رقم الطلب' : 'Order #'}</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'العميل' : 'Customer'}</th>
                    <th className="px-3 py-2 text-center">{isAr ? 'الأصناف' : 'Items'}</th>
                    <th className="px-3 py-2 text-end">{isAr ? 'الإجمالي' : 'Total'}</th>
                    <th className="px-3 py-2 text-center">{isAr ? 'الحالة' : 'Status'}</th>
                    <th className="px-3 py-2 text-center">{isAr ? 'فتح' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredHistoryOrders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400">
                        {isAr ? 'لا توجد طلبات مبيعات' : 'No sales orders found'}
                      </td>
                    </tr>
                  ) : (
                    filteredHistoryOrders.map((order) => (
                      <tr key={order.id} className="hover:bg-blue-50/40">
                        <td className="px-3 py-2 font-mono font-semibold text-blue-700">
                          {order.orderNumber}
                          {order.convertedReceiptNumber && (
                            <div className="text-[10px] font-normal text-emerald-700">
                              → {order.convertedReceiptNumber}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{order.orderDate}</td>
                        <td className="px-3 py-2 font-medium">{order.customerName}</td>
                        <td className="px-3 py-2 text-center font-mono">{order.items.length}</td>
                        <td className="px-3 py-2 text-end font-mono font-semibold">
                          {currency} {order.total.toFixed(decimalPlaces)}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              STATUS_BADGES[order.status].cls
                            }`}
                          >
                            {isAr
                              ? STATUS_BADGES[order.status].ar
                              : STATUS_BADGES[order.status].en}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                loadOrderIntoSheet(order, true);
                                setHistoryModalOpen(false);
                              }}
                              className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              {isAr ? 'عرض' : 'Open'}
                            </button>
                            {(order.status === 'draft' || order.status === 'confirmed') && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await onUpdateOrderStatus(order.id, 'cancelled');
                                }}
                                title={isAr ? 'إلغاء الطلب' : 'Cancel Order'}
                                className="rounded p-1 text-rose-600 hover:bg-rose-50"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Convert to Sales Invoice Modal */}
      {convertModalOpen && activeOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {isAr ? 'تحويل الطلب إلى فاتورة مبيعات' : 'Convert Order to Sales Invoice'}
              </h3>
              <button type="button" onClick={() => setConvertModalOpen(false)}>
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              {isAr
                ? `سيتم إنشاء فاتورة مبيعات رسمية للطلب ${activeOrder.orderNumber} وخصم الكميات من المخزون.`
                : `Create a completed Sales Invoice for ${activeOrder.orderNumber} (${currency} ${activeOrder.total.toFixed(decimalPlaces)}) and deduct stock.`}
            </p>
            <div>
              <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                {isAr ? 'طريقة الدفع للفاتورة' : 'Invoice Payment Method'}
              </label>
              <select
                value={convertPaymentMethod}
                onChange={(e) => setConvertPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
              >
                {paymentMethods.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConvertModalOpen(false)}
                className="rounded-md border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmConvert}
                className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy
                  ? isAr
                    ? 'جارٍ التحويل...'
                    : 'Converting...'
                  : isAr
                    ? 'تأكيد وإصدار الفاتورة'
                    : 'Confirm & Create Invoice'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
