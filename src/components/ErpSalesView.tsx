import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, FileText, Loader2, Plus, Printer, Save, Search, Trash2, X } from 'lucide-react';
import type { Customer, Product, Sale, StoreSettings } from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { calculateSalesTax } from '../utils/salesTax';
import { shouldAutoFocusForDesktop } from '../utils/focusBehavior';
import { matchesSearchTerms } from '../utils/searchTerms';
import { getPrintDocumentFormat } from '../printTemplates/catalog';
import { createVoucherTemplateJob, printTemplateJob } from '../printTemplates/render';
import { AppDateInput } from './AppDateInput';
import { CustomerFormModal } from './CustomerFormModal';
import {
  createEmptyErpRow,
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
  settings: StoreSettings;
  ticket: ErpTicketTab;
  onUpdateTicket: (updater: (current: ErpTicketTab) => ErpTicketTab) => void;
  onClearTicket: () => void;
  onCompleteTicket: () => void;
  onLoadDraft?: (draft: Sale) => void;
  onDeleteDraft?: (saleId: number) => Promise<void>;
  onSaleCompleted: (sale: Sale, queuedOffline: boolean) => void;
  onInvoiceTypeChange?: (type: 'B2B' | 'B2C') => void;
  onCustomerCreated?: (customer: Customer) => void;
}

type GridField = 'barcode' | 'productSearch' | 'quantity' | 'unitPrice';

const getProductForBarcode = (products: Product[], barcode: string) => {
  const query = barcode.trim().toLocaleLowerCase();
  if (!query) return undefined;

  for (const product of products) {
    if (product.barcode.toLocaleLowerCase() === query) {
      return { product, unitId: '' };
    }

    const multiUnit = product.multiUnits?.find(
      (unit) => unit.barcode.toLocaleLowerCase() === query
    );
    if (multiUnit) return { product, unitId: multiUnit.id };

    const additionalBarcode = product.additionalBarcodes?.find(
      (entry) => entry.barcode.toLocaleLowerCase() === query
    );
    if (additionalBarcode) {
      return { product, unitId: additionalBarcode.unitId || '' };
    }
  }

  return undefined;
};

export const ErpSalesView: React.FC<ErpSalesViewProps> = ({
  products,
  customers,
  sales,
  settings,
  ticket,
  onUpdateTicket,
  onClearTicket,
  onCompleteTicket,
  onLoadDraft,
  onDeleteDraft,
  onSaleCompleted,
  onInvoiceTypeChange,
  onCustomerCreated,
}) => {
  const { isRtl } = useLanguage();
  const currency = settings.currencySymbol || 'SAR';
  const decimalPlaces = settings.decimalPoints ?? 2;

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
  const setPaymentMethod = (nextMethod: 'Cash' | 'Card' | 'Credit') => {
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
  const setNotes = (nextNotes: string) => {
    onUpdateTicket((current) => ({ ...current, notes: nextNotes }));
  };
  const setRows = (updater: (currentRows: ErpSaleRow[]) => ErpSaleRow[]) => {
    onUpdateTicket((current) => ({ ...current, rows: updater(current.rows) }));
  };

  const [customerSearch, setCustomerSearch] = useState('');
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [productSearchOpenRowId, setProductSearchOpenRowId] = useState<number | null>(null);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingAsDraft, setSavingAsDraft] = useState(false);
  const [draftsModalOpen, setDraftsModalOpen] = useState(false);
  const [draftsSearch, setDraftsSearch] = useState('');
  const [printingDraftId, setPrintingDraftId] = useState<number | null>(null);
  const [deletingDraftId, setDeletingDraftId] = useState<number | null>(null);

  const draftSales = useMemo(
    () =>
      sales
        .filter((sale) => sale.status === 'DRAFT' && sale.appScreenMode !== 'flyerp')
        .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt)),
    [sales]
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
  const submitInvoiceRef = useRef<((asDraft: boolean) => Promise<void>) | null>(null);
  const cellRefs = useRef(new Map<number, Partial<Record<GridField, HTMLInputElement>>>());

  const setCellRef = (rowId: number, field: GridField, el: HTMLInputElement | null) => {
    const entry = cellRefs.current.get(rowId) || {};
    if (el) entry[field] = el;
    else delete entry[field];
    if (Object.keys(entry).length > 0) cellRefs.current.set(rowId, entry);
    else cellRefs.current.delete(rowId);
  };

  const focusCell = (rowId: number, field: GridField, select = true) => {
    window.requestAnimationFrame(() => {
      const target = cellRefs.current.get(rowId)?.[field];
      if (!target) return;
      target.focus();
      if (select) target.select();
    });
  };

  useEffect(() => {
    setCustomerSearch('');
    setCustomerSearchOpen(false);
    setProductSearchOpenRowId(null);
    setError(null);
    if (!shouldAutoFocusForDesktop()) return;
    const targetRow = rows.find((row) => row.productId === null) || rows[rows.length - 1];
    if (targetRow) focusCell(targetRow.id, 'productSearch', false);
  }, [ticket.id]);

  useEffect(() => {
    if (customerModalOpen || draftsModalOpen) return;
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
  }, [customerModalOpen, draftsModalOpen]);

  const customer = customers.find((entry) => entry.id === customerId);
  useEffect(() => {
    const isB2B = Boolean(customer?.vatNumber && /^\d{15}$/.test(customer.vatNumber.trim()));
    onInvoiceTypeChange?.(isB2B ? 'B2B' : 'B2C');
  }, [customer, onInvoiceTypeChange]);

  useEffect(() => {
    if (customerModalOpen || draftsModalOpen) return;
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
      const targetRow = rows.find((r) => r.productId === null) || rows[rows.length - 1];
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
        if (input) {
          input.focus();
          const len = input.value.length;
          input.setSelectionRange(len, len);
        }
      });
    };
    window.addEventListener('keydown', handleGlobalType);
    return () => window.removeEventListener('keydown', handleGlobalType);
  }, [customerModalOpen, draftsModalOpen, rows]);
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

  const rowDetails = useMemo(() => rows.map((row) => {
    const product = products.find((entry) => entry.id === row.productId);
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
      settings.taxType
    );
    const unit = product ? getUnitDetails(product, row.unitId) : null;
    const stockInUnit = product && unit ? product.stock / unit.factor : 0;
    const costInUnit = product && unit && product.costPrice > 0 ? product.costPrice * unit.factor : 0;

    return {
      product,
      subtotal: tax.subtotal,
      taxAmount: tax.taxAmount,
      total: tax.total,
      stockInUnit,
      unitName: unit?.name || '',
      exceedsStock: Boolean(validLine && quantity > stockInUnit),
      belowCost: Boolean(validLine && costInUnit > 0 && unitPrice < costInUnit),
    };
  }), [products, rows, settings.taxRate, settings.taxType]);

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
    const tax = calculateSalesTax(grossItems, discountAmount, settings.taxType);
    const total = settings.roundTotalToFiveCents
      ? Number((Math.round(tax.total * 20) / 20).toFixed(2))
      : tax.total;
    const lineCount = grossItems.length;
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
      lineCount,
      totalUnits,
    };
  }, [discountType, discountValue, rowDetails, rows, settings.roundTotalToFiveCents, settings.taxRate, settings.taxType]);

  const tenderedAmount = paymentMethod === 'Cash'
    ? (cashTendered.trim() === '' ? totals.total : Number(cashTendered))
    : totals.total;
  const changeAmount = paymentMethod === 'Cash' && Number.isFinite(tenderedAmount)
    ? Math.max(0, Number((tenderedAmount - totals.total).toFixed(2)))
    : 0;

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    let active = true;
    const channel = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
    const lines = rows.flatMap((row, index) => {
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
    });
    const isSavingFinal = saving && !savingAsDraft;
    const status = isSavingFinal
      ? ('saving' as const)
      : lines.length > 0
        ? ('active' as const)
        : ('idle' as const);

    const publishSnapshot = () => {
      if (!active) return;
      channel.postMessage({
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
          lines,
          grossTotal: totals.grossTotal,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.tax,
          total: totals.total,
          itemCount: lines.length,
          totalUnits: totals.totalUnits,
          paymentMethod,
          tenderedAmount: isSavingFinal && Number.isFinite(tenderedAmount) ? tenderedAmount : undefined,
          changeAmount: isSavingFinal ? changeAmount : undefined,
          status,
          screenSaver: getScreenSaverConfigFromSettings(settings),
        },
      } satisfies CustomerDisplayMessage);
    };

    const handleMessage = (event: MessageEvent<CustomerDisplayMessage>) => {
      if (event.data?.type === 'request') publishSnapshot();
    };
    channel.addEventListener('message', handleMessage);
    publishSnapshot();
    return () => {
      active = false;
      channel.removeEventListener('message', handleMessage);
      channel.close();
    };
  }, [
    changeAmount,
    customer?.name,
    paymentMethod,
    rowDetails,
    rows,
    saving,
    savingAsDraft,
    settings,
    tenderedAmount,
    ticket.id,
    totals,
  ]);

  const addRow = (focusField: GridField = 'productSearch') => {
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

  const selectProduct = (row: ErpSaleRow, product: Product, unitId = '') => {
    const unit = getUnitDetails(product, unitId);
    const selectedUnit = product.multiUnits?.find((entry) => entry.id === unitId);
    updateRow(row.id, {
      productId: product.id,
      productSearch: isRtl ? product.nameAr || product.name : product.name,
      barcode: selectedUnit?.barcode || product.barcode,
      unitId,
      unitPrice: String(unit.price),
    });
    setProductSearchOpenRowId(null);
    setError(null);
    focusCell(row.id, 'quantity');
  };

  const clearDraft = () => {
    setCustomerSearch('');
    setCustomerSearchOpen(false);
    setProductSearchOpenRowId(null);
    setError(null);
    onClearTicket();
    focusCell(1, 'productSearch', false);
  };

  const submitInvoice = async (asDraft: boolean) => {
    if (saving) return;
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

    setSaving(true);
    setSavingAsDraft(asDraft);
    try {
      const endpoint = ticket.editingSaleId
        ? `/api/sales/${ticket.editingSaleId}/invoice`
        : '/api/sales';
      const method = ticket.editingSaleId ? 'PUT' : 'POST';
      const response = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appScreenMode: 'erp',
          status: asDraft ? 'DRAFT' : 'COMPLETED',
          customerId: customer ? customer.id : null,
          customerName: customer?.name || settings.defaultCustomer,
          ...(settings.allowInvoiceDateEdit ? { invoiceDate } : {}),
          discountType,
          discountValue: Math.max(0, Number(discountValue) || 0),
          paymentMethod,
          amountTendered:
            paymentMethod === 'Credit'
              ? 0
              : paymentMethod === 'Cash'
                ? Math.max(totals.total, Number(cashTendered || totals.total))
                : totals.total,
          items: billableRows.map((row) => ({
            productId: row.productId,
            quantity: Number(row.quantity),
            ...(row.unitId ? { unitId: row.unitId } : {}),
            unitPrice: Number(row.unitPrice),
            description: row.remark.trim() || notes.trim(),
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

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitInvoice(false);
  };

  const handlePrintDraft = async (draft: Sale) => {
    setPrintingDraftId(draft.id);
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
        draft.id,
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
          : isRtl
            ? 'تعذرت طباعة مسودة المبيعات.'
            : 'Could not print sales draft.'
      );
    } finally {
      setPrintingDraftId(null);
    }
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-100/70 text-slate-900">
      <div className="mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 flex-col border-x border-slate-200 bg-white">
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold text-slate-900">
                  {isRtl ? 'فاتورة مبيعات' : 'Sales Invoice Entry'}
                </h1>
                <span className="inline-flex items-center rounded-md border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-800">
                  {isRtl ? `فاتورة #${ticket.tabNumber}` : ticket.label}
                </span>
                {ticket.editingReceiptNumber && (
                  <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-800">
                    {isRtl ? `مسودة ${ticket.editingReceiptNumber}` : `Draft ${ticket.editingReceiptNumber}`}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                {isRtl
                  ? 'aptERP · المبيعات · حفظ Alt+S · مسودة Alt+D'
                  : 'aptERP · Sales · Save Alt+S · Draft Alt+D'}
              </p>
            </div>
            <span className="hidden rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-mono text-[11px] font-medium text-slate-600 sm:inline-flex">
              {totals.lineCount} {isRtl ? 'أصناف' : 'lines'} · {totals.totalUnits} {isRtl ? 'وحدة' : 'qty'}
            </span>
          </div>
          <div className="flex items-center gap-2">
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
            <button
              type="button"
              onClick={() => addRow('productSearch')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {isRtl ? 'إضافة سطر' : 'Add Line'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={clearDraft}
              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {isRtl ? 'مسح' : 'Clear'}
            </button>
          </div>
        </header>

        <form ref={formRef} onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="grid shrink-0 grid-cols-1 gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 sm:grid-cols-2 lg:grid-cols-4">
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
                    onBlur={() => window.setTimeout(() => setCustomerSearchOpen(false), 120)}
                    onChange={(event) => {
                      setCustomerId(null);
                      setCustomerSearch(event.target.value);
                      setCustomerSearchOpen(true);
                    }}
                    placeholder={isRtl ? 'عميل نقدي أو ابحث بالاسم / الهاتف...' : 'Walk-in customer or search name / phone...'}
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
                      <button
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          setCustomerId(null);
                          setCustomerSearch('');
                          setCustomerSearchOpen(false);
                        }}
                        className="block w-full border-b border-slate-100 px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-blue-50"
                      >
                        {isRtl ? 'عميل نقدي (بدون حساب)' : 'Walk-in Customer (no account)'}
                      </button>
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
                {isRtl ? 'تاريخ الفاتورة' : 'Invoice Date'}
              </label>
              <AppDateInput
                id="erp-sale-date"
                value={invoiceDate}
                disabled={!settings.allowInvoiceDateEdit}
                onChange={setInvoiceDate}
                className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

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
          </div>

          {error && (
            <div role="alert" className="flex shrink-0 items-start gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-auto overscroll-contain bg-white">
            <table className={`w-full min-w-[1160px] table-fixed border-collapse ${isRtl ? 'text-right' : 'text-left'}`}>
              <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="w-12 border-b border-e border-slate-300 px-1 py-2 text-center">{isRtl ? 'رقم' : 'Sl'}</th>
                  <th className="w-36 border-b border-e border-slate-300 px-2 py-2">{isRtl ? 'الباركود' : 'Barcode'}</th>
                  <th className="w-64 border-b border-e border-slate-300 px-2 py-2">{isRtl ? 'اسم الصنف' : 'Item Name'}</th>
                  <th className="w-24 border-b border-e border-slate-300 px-2 py-2 text-right">{isRtl ? 'الكمية' : 'Qty'}</th>
                  <th className="w-24 border-b border-e border-slate-300 px-2 py-2">{isRtl ? 'الوحدة' : 'Unit'}</th>
                  <th className="w-28 border-b border-e border-slate-300 px-2 py-2 text-right">{isRtl ? 'السعر' : 'Rate'}</th>
                  <th className="w-28 border-b border-e border-slate-300 px-2 py-2 text-right">{isRtl ? 'الفرعي' : 'Subtotal'}</th>
                  <th className="w-16 border-b border-e border-slate-300 px-2 py-2 text-right">{isRtl ? 'ض%' : 'Tax%'}</th>
                  <th className="w-24 border-b border-e border-slate-300 px-2 py-2 text-right">{isRtl ? 'الضريبة' : 'Tax'}</th>
                  <th className="w-20 border-b border-e border-slate-300 px-2 py-2 text-right">{isRtl ? 'المخزون' : 'Stock'}</th>
                  <th className="w-28 border-b border-e border-slate-300 px-2 py-2 text-right">{isRtl ? 'الإجمالي' : 'Total'}</th>
                  <th className="w-12 border-b border-slate-300 px-1 py-2 text-center">{isRtl ? 'حذف' : 'Del'}</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {rows.map((row, index) => {
                  const detail = rowDetails[index];
                  const product = detail.product;
                  const selectedUnit = product?.multiUnits?.find((unit) => unit.id === row.unitId);
                  const query = row.productSearch.trim();
                  const matchingProducts = query
                    ? products.filter((entry) =>
                      matchesSearchTerms(query, [
                        entry.name,
                        entry.nameAr,
                        entry.sku,
                        entry.barcode,
                        entry.category,
                        entry.brand,
                      ])
                    ).slice(0, 15)
                    : [];
                  const barcodeMatch = getProductForBarcode(products, row.barcode);
                  const taxRate = product?.taxRate ?? settings.taxRate;

                  return (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="border-b border-e border-slate-200 px-1 py-1 text-center font-mono text-[10px] text-slate-400">
                        {index + 1}
                      </td>
                      <td className="border-b border-e border-slate-200 p-0">
                        <input
                          ref={(el) => setCellRef(row.id, 'barcode', el)}
                          data-erp-first-barcode={index === 0 ? 'true' : undefined}
                          type="text"
                          value={row.barcode}
                          onFocus={(event) => event.currentTarget.select()}
                          onChange={(event) => updateRow(row.id, {
                            productId: null,
                            barcode: event.target.value,
                            productSearch: '',
                            unitId: '',
                            unitPrice: '',
                          })}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              if (barcodeMatch) {
                                selectProduct(row, barcodeMatch.product, barcodeMatch.unitId);
                              } else {
                                focusCell(row.id, 'productSearch', false);
                              }
                            }
                          }}
                          aria-label={isRtl ? 'الباركود' : 'Barcode'}
                          className="w-full border-0 bg-transparent px-2 py-2 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-blue-600"
                        />
                      </td>
                      <td className="border-b border-e border-slate-200 p-0">
                        <div className="relative">
                          <input
                            ref={(el) => setCellRef(row.id, 'productSearch', el)}
                            type="text"
                            value={row.productSearch}
                            onFocus={() => {
                              if (row.productSearch.trim()) {
                                setProductSearchOpenRowId(row.id);
                                setActiveSuggestionIndex(0);
                              }
                            }}
                            onBlur={() => window.setTimeout(() => setProductSearchOpenRowId((cur) => (cur === row.id ? null : cur)), 120)}
                            onChange={(event) => {
                              const nextValue = event.target.value;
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
                            onKeyDown={(event) => {
                              if (event.key === 'ArrowDown' && matchingProducts.length > 0) {
                                event.preventDefault();
                                setProductSearchOpenRowId(row.id);
                                setActiveSuggestionIndex((cur) => Math.min(cur + 1, matchingProducts.length - 1));
                              } else if (event.key === 'ArrowUp' && matchingProducts.length > 0) {
                                event.preventDefault();
                                setActiveSuggestionIndex((cur) => Math.max(0, cur - 1));
                              } else if (event.key === 'Enter' && matchingProducts.length > 0) {
                                event.preventDefault();
                                selectProduct(row, matchingProducts[Math.min(activeSuggestionIndex, matchingProducts.length - 1)]);
                              } else if (event.key === 'Escape') {
                                setProductSearchOpenRowId(null);
                              }
                            }}
                            placeholder={isRtl ? 'ابحث عن صنف...' : 'Search item...'}
                            aria-label={isRtl ? 'اسم الصنف' : 'Product name'}
                            className="w-full border-0 bg-transparent px-2 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-blue-600"
                          />
                          {productSearchOpenRowId === row.id && matchingProducts.length > 0 && (
                            <div className="absolute left-0 top-full z-20 max-h-72 w-[min(560px,90vw)] min-w-[440px] overflow-y-auto rounded-b-md border border-slate-200 bg-white shadow-xl">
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
                      <td className={`border-b border-e border-slate-200 p-0 ${detail.exceedsStock ? 'bg-amber-50' : ''}`}>
                        <input
                          ref={(el) => setCellRef(row.id, 'quantity', el)}
                          type="number"
                          min={selectedUnit ? '1' : '0.001'}
                          step={selectedUnit ? '1' : 'any'}
                          value={row.quantity}
                          onFocus={(event) => event.currentTarget.select()}
                          onChange={(event) => updateRow(row.id, { quantity: event.target.value })}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              focusCell(row.id, 'unitPrice');
                            }
                          }}
                          className="w-full border-0 bg-transparent px-2 py-2 text-right font-mono text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-blue-600"
                        />
                      </td>
                      <td className="border-b border-e border-slate-200 p-0">
                        <select
                          disabled={!product}
                          value={row.unitId}
                          onChange={(event) => {
                            if (!product) return;
                            const unit = getUnitDetails(product, event.target.value);
                            const selected = product.multiUnits?.find((entry) => entry.id === event.target.value);
                            updateRow(row.id, {
                              unitId: event.target.value,
                              barcode: selected?.barcode || product.barcode,
                              unitPrice: String(unit.price),
                            });
                          }}
                          className="w-full border-0 bg-transparent px-1.5 py-2 text-xs disabled:text-slate-400 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-blue-600"
                        >
                          {product && <option value="">{product.unit}</option>}
                          {product?.multiUnits?.map((unit) => (
                            <option key={unit.id} value={unit.id}>{unit.name}</option>
                          ))}
                          {!product && <option value="">—</option>}
                        </select>
                      </td>
                      <td className={`border-b border-e border-slate-200 p-0 ${detail.belowCost ? 'bg-red-50' : ''}`}>
                        <input
                          ref={(el) => setCellRef(row.id, 'unitPrice', el)}
                          type="number"
                          min="0"
                          step="0.01"
                          value={row.unitPrice}
                          onFocus={(event) => event.currentTarget.select()}
                          onChange={(event) => updateRow(row.id, { unitPrice: event.target.value })}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              const nextRow = rows[index + 1];
                              if (nextRow) {
                                focusCell(nextRow.id, 'productSearch', false);
                              } else {
                                addRow('productSearch');
                              }
                            }
                          }}
                          title={detail.belowCost ? (isRtl ? 'أقل من سعر التكلفة' : 'Below cost price') : undefined}
                          className="w-full border-0 bg-transparent px-2 py-2 text-right font-mono text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-blue-600"
                        />
                      </td>
                      <td className="border-b border-e border-slate-200 px-2 py-2 text-right font-mono tabular-nums text-slate-700">
                        {product ? detail.subtotal.toFixed(decimalPlaces) : '—'}
                      </td>
                      <td className="border-b border-e border-slate-200 px-2 py-2 text-right font-mono tabular-nums text-slate-600">
                        {product ? `${taxRate}%` : '—'}
                      </td>
                      <td className="border-b border-e border-slate-200 px-2 py-2 text-right font-mono tabular-nums text-slate-700">
                        {product ? detail.taxAmount.toFixed(decimalPlaces) : '—'}
                      </td>
                      <td className={`border-b border-e border-slate-200 px-2 py-2 text-right font-mono tabular-nums ${detail.exceedsStock ? 'font-semibold text-amber-700' : 'text-slate-600'}`}>
                        {product ? detail.stockInUnit.toFixed(decimalPlaces) : '—'}
                      </td>
                      <td className="border-b border-e border-slate-200 px-2 py-2 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {product ? detail.total.toFixed(decimalPlaces) : '—'}
                      </td>
                      <td className="border-b border-slate-200 px-1 py-1 text-center">
                        <button
                          type="button"
                          disabled={rows.length === 1}
                          onClick={() => setRows((current) => current.filter((entry) => entry.id !== row.id))}
                          aria-label={isRtl ? 'حذف الصنف' : 'Remove product'}
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <footer className="sticky bottom-0 z-20 grid min-w-0 shrink-0 grid-cols-1 gap-x-6 gap-y-3 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-8px_16px_-12px_rgba(15,23,42,0.25)] backdrop-blur lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.75fr)]">
            <div className="grid min-w-0 grid-cols-1 items-end gap-3 sm:grid-cols-3">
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
                    value={discountValue}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => setDiscountValue(event.target.value)}
                    className="w-full min-w-0 rounded border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                  <select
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

              {paymentMethod === 'Cash' && (
                <div>
                  <label htmlFor="erp-sale-tendered" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                    {isRtl ? 'المبلغ المستلم' : 'Amount Tendered'}
                  </label>
                  <input
                    id="erp-sale-tendered"
                    type="number"
                    min="0"
                    step="0.01"
                    value={cashTendered}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => setCashTendered(event.target.value)}
                    placeholder={totals.total.toFixed(decimalPlaces)}
                    className="w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
              )}

              <div className={paymentMethod === 'Cash' ? '' : 'sm:col-span-2'}>
                <label htmlFor="erp-sale-notes" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                  {isRtl ? 'ملاحظات / مرجع' : 'Notes / Reference'}
                </label>
                <input
                  id="erp-sale-notes"
                  type="text"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder={isRtl ? 'ملاحظات الفاتورة الاختيارية...' : 'Optional invoice notes...'}
                  className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-col justify-between gap-2 border-t border-slate-200 pt-2 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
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
                  {changeAmount > 0 && (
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

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_1fr]">
                <button
                  type="button"
                  disabled={saving || products.length === 0}
                  onClick={() => void submitInvoice(true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 shadow-xs hover:bg-amber-100 focus:outline-none focus:ring-2 focus:ring-amber-200 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FileText className="h-3.5 w-3.5 shrink-0" />
                  {saving && savingAsDraft
                    ? (isRtl ? 'جارٍ الحفظ…' : 'Saving…')
                    : ticket.editingSaleId
                      ? (isRtl ? 'تحديث المسودة' : 'Update Draft')
                      : (isRtl ? 'حفظ كمسودة' : 'Save as Draft')}
                </button>
                <button
                  type="submit"
                  disabled={saving || products.length === 0}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Save className="h-4 w-4 shrink-0" />
                  {saving && !savingAsDraft
                    ? (isRtl ? 'جارٍ الحفظ…' : 'Saving…')
                    : ticket.editingSaleId
                      ? (isRtl ? 'إتمام وحفظ الفاتورة (Alt+S)' : 'Complete Invoice (Alt+S)')
                      : (isRtl ? 'حفظ الفاتورة (Alt+S)' : 'Save Invoice (Alt+S)')}
                </button>
              </div>
            </div>
          </footer>
        </form>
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
              className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-3 sm:p-5"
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
                                disabled={printingDraftId === draft.id}
                                onClick={() => void handlePrintDraft(draft)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-40"
                                title={isRtl ? 'طباعة مسودة المبيعات' : 'Print Sales Draft'}
                              >
                                {printingDraftId === draft.id ? (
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
      </div>
    </section>
  );
};
