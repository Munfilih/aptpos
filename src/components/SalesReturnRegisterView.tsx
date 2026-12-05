import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  CheckSquare,
  CreditCard,
  History,
  Minus,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  CreateSalesReturnVoucherInput,
  Customer,
  PaymentMethod,
  Sale,
  SalesReturnVoucher,
  StoreSettings,
} from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { calculateSaleReturnRefund } from '../utils/saleReturns';
import { getPaymentMethods } from '../utils/paymentMethods';
import { formatWarrantyPrintLine } from '../utils/warranty';

interface SalesReturnRegisterViewProps {
  initialSales: Sale[];
  sales: Sale[];
  customers?: Customer[];
  settings: StoreSettings;
  cashierName: string;
  editingVoucher?: SalesReturnVoucher;
  onCancel: () => void;
  onOpenReturnHistory: () => void;
  onInvoiceTypeChange?: (type: 'B2B' | 'B2C') => void;
  onProcessVoucher: (
    input: Omit<CreateSalesReturnVoucherInput, 'cashierName'>
  ) => Promise<SalesReturnVoucher>;
  onUpdateVoucher?: (
    voucherId: number,
    input: Omit<CreateSalesReturnVoucherInput, 'cashierName'>
  ) => Promise<SalesReturnVoucher>;
}

function getDefaultQuantities(sales: Sale[]): Record<number, number> {
  return Object.fromEntries(
    sales.flatMap((sale) =>
      sale.items.map((item) => [
        item.id,
        Math.max(0, item.quantity - (item.returnedQuantity || 0)),
      ])
    )
  );
}

function getInitialQuantities(
  sales: Sale[],
  editingVoucher?: SalesReturnVoucher
): Record<number, number> {
  if (!editingVoucher) return getDefaultQuantities(sales);
  return Object.fromEntries(
    sales.flatMap((sale) =>
      sale.items.map((item) => [
        item.id,
        editingVoucher.items.find(
          (voucherItem) => voucherItem.saleId === sale.id && voucherItem.saleItemId === item.id
        )?.quantity || 0,
      ])
    )
  );
}

function getSaleWithoutVoucher(sale: Sale, voucher?: SalesReturnVoucher): Sale {
  if (!voucher) return sale;
  const voucherItems = voucher.items.filter((item) => item.saleId === sale.id);
  const voucherQuantities = new Map(voucherItems.map((item) => [item.saleItemId, item.quantity]));
  const voucherRefund = voucherItems.reduce((sum, item) => sum + item.refundAmount, 0);
  return {
    ...sale,
    returnedTotal: Math.max(0, (sale.returnedTotal || 0) - voucherRefund),
    items: sale.items.map((item) => ({
      ...item,
      returnedQuantity: Math.max(
        0,
        (item.returnedQuantity || 0) - (voucherQuantities.get(item.id) || 0)
      ),
    })),
  };
}

export const SalesReturnRegisterView: React.FC<SalesReturnRegisterViewProps> = ({
  initialSales,
  sales,
  customers = [],
  settings,
  cashierName,
  editingVoucher,
  onCancel,
  onOpenReturnHistory,
  onInvoiceTypeChange,
  onProcessVoucher,
  onUpdateVoucher,
}) => {
  const { isRtl } = useLanguage();
  const [selectedSales, setSelectedSales] = useState(initialSales);

  useEffect(() => {
    const primarySale = selectedSales[0];
    const matched = primarySale
      ? customers.find((c) => c.id === primarySale.customerId) ||
        customers.find((c) => c.name.trim() === primarySale.customerName.trim())
      : undefined;
    const isB2B = Boolean(matched?.vatNumber && /^\d{15}$/.test(matched.vatNumber.trim()));
    onInvoiceTypeChange?.(isB2B ? 'B2B' : 'B2C');
  }, [selectedSales, customers, onInvoiceTypeChange]);

  const [returnQuantities, setReturnQuantities] = useState(() =>
    getInitialQuantities(initialSales, editingVoucher)
  );
  const [refundPaymentMethod, setRefundPaymentMethod] = useState<PaymentMethod>(
    editingVoucher?.paymentMethod || initialSales[0]?.paymentMethod || 'Cash'
  );
  const [employeeName, setEmployeeName] = useState<string>(
    editingVoucher?.employeeName || ''
  );
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileTab, setMobileTab] = useState<'table' | 'checkout'>('table');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currency = isRtl ? 'ر.س ' : settings.currencySymbol || 'SAR ';
  const paymentMethods = getPaymentMethods(settings.paymentMethods);
  const selectedIds = new Set(selectedSales.map((sale) => sale.id));

  const matchingSales = useMemo(() => {
    const query = invoiceSearch.trim().toLowerCase();
    return sales
      .filter(
        (sale) =>
          sale.status === 'COMPLETED' &&
          (sale.returnStatus !== 'FULL' ||
            editingVoucher?.items.some((item) => item.saleId === sale.id)) &&
          !selectedIds.has(sale.id) &&
          (!query ||
            sale.receiptNumber.toLowerCase().includes(query) ||
            sale.customerName.toLowerCase().includes(query) ||
            sale.items.some((item) => (item.serialNumber || '').toLowerCase().includes(query)))
      )
      .slice(0, 6);
  }, [sales, invoiceSearch, selectedSales, editingVoucher]);

  const voucherLines = useMemo(
    () =>
      selectedSales.flatMap((sale) => {
        const saleWithoutVoucher = getSaleWithoutVoucher(sale, editingVoucher);
        return saleWithoutVoucher.items
          .map((item) => ({
            remaining: Math.max(0, item.quantity - (item.returnedQuantity || 0)),
            quantity: returnQuantities[item.id] ?? 0,
          }))
          .filter((line) => line.quantity > 0);
      }),
    [selectedSales, returnQuantities, editingVoucher]
  );

  const refundBreakdown = useMemo(() => {
    let total = 0;
    let tax = 0;
    for (const sale of selectedSales) {
      const saleWithoutVoucher = getSaleWithoutVoucher(sale, editingVoucher);
      const items = sale.items
        .map((item) => ({
          saleItemId: item.id,
          quantity: returnQuantities[item.id] ?? 0,
        }))
        .filter((item) => item.quantity > 0);
      const calc = calculateSaleReturnRefund(
        saleWithoutVoucher,
        items,
        saleWithoutVoucher.returnedTotal || 0
      );
      total += calc.total;
      const ratio = saleWithoutVoucher.total > 0 ? calc.total / saleWithoutVoucher.total : 0;
      tax += Number(((saleWithoutVoucher.taxAmount || 0) * ratio).toFixed(2));
    }
    return {
      subtotal: Math.max(0, Number((total - tax).toFixed(2))),
      tax: Number(tax.toFixed(2)),
      total: Number(total.toFixed(2)),
    };
  }, [selectedSales, returnQuantities, editingVoucher]);

  const voucherTotal = refundBreakdown.total;

  const addInvoice = (sale: Sale) => {
    setSelectedSales((current) => [...current, sale]);
    setReturnQuantities((current) => ({
      ...current,
      ...(editingVoucher?.items.some((item) => item.saleId === sale.id)
        ? getInitialQuantities([sale], editingVoucher)
        : getDefaultQuantities([sale])),
    }));
    setInvoiceSearch('');
    setSearchFocused(false);
    setError(null);
  };

  const removeInvoice = (saleId: number) => {
    setSelectedSales((current) => current.filter((sale) => sale.id !== saleId));
  };

  const setAllForSale = (sale: Sale, fillMax: boolean) => {
    const saleWithoutVoucher = getSaleWithoutVoucher(sale, editingVoucher);
    setReturnQuantities((current) => {
      const next = { ...current };
      for (const item of saleWithoutVoucher.items) {
        next[item.id] = fillMax ? Math.max(0, item.quantity - (item.returnedQuantity || 0)) : 0;
      }
      return next;
    });
  };

  const handleProcess = async () => {
    if (voucherLines.length === 0) return;
    setIsProcessing(true);
    setError(null);
    try {
      const input = {
        paymentMethod: refundPaymentMethod,
        employeeName: employeeName.trim() || undefined,
        sales: selectedSales
          .map((sale) => ({
            saleId: sale.id,
            items: sale.items
              .map((item) => ({
                saleItemId: item.id,
                quantity: returnQuantities[item.id] ?? 0,
              }))
              .filter((item) => item.quantity > 0),
          }))
          .filter((sale) => sale.items.length > 0),
      };
      if (editingVoucher) {
        if (!onUpdateVoucher) throw new Error('Editing return vouchers is not available.');
        await onUpdateVoucher(editingVoucher.id, input);
      } else {
        await onProcessVoucher(input);
        setSelectedSales([]);
        setReturnQuantities({});
        setInvoiceSearch('');
      }
    } catch (processError) {
      setError(
        processError instanceof Error ? processError.message : 'Failed to process return voucher.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-100"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2.5 shadow-xs sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white shadow-xs">
              <RotateCcw className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm font-bold tracking-tight text-slate-900">
                  {editingVoucher
                    ? isRtl
                      ? 'تعديل مرتجع المبيعات'
                      : 'Edit Sales Return'
                    : isRtl
                      ? 'مرتجع المبيعات / إشعار دائن'
                      : 'Sales Return / Credit Note'}
                </h1>
                {editingVoucher && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                    {editingVoucher.voucherNumber}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                {isRtl
                  ? 'ابحث عن الفاتورة وحدد الكميات المرتجعة لحساب الاسترداد والضريبة تلقائياً.'
                  : 'Select invoices, adjust return quantities, and issue a credit note.'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenReturnHistory}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-blue-500 hover:bg-blue-50 hover:text-blue-700"
            >
              <History className="h-4 w-4" />
              <span className="hidden sm:inline">
                {isRtl ? 'سجل المرتجعات' : 'Return History'}
              </span>
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className={`h-4 w-4 ${isRtl ? 'rotate-180' : ''}`} />
              <span className="hidden sm:inline">
                {editingVoucher
                  ? isRtl
                    ? 'إلغاء التعديل'
                    : 'Cancel Edit'
                  : isRtl
                    ? 'رجوع'
                    : 'Back'}
              </span>
            </button>
          </div>
        </header>

        {/* Mobile Tabs */}
        <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-white p-2 min-[900px]:hidden">
          <button
            type="button"
            onClick={() => setMobileTab('table')}
            className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
              mobileTab === 'table'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {isRtl
              ? `الأصناف (${voucherLines.length})`
              : `Return Items (${voucherLines.length})`}
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('checkout')}
            className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
              mobileTab === 'checkout'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {isRtl
              ? `التسوية · ${currency}${voucherTotal.toFixed(2)}`
              : `Settlement · ${currency}${voucherTotal.toFixed(2)}`}
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden min-[900px]:flex-row">
          {/* Left Pane: Invoice Picker & Return Grid */}
          <main
            className={`min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-e border-slate-200 bg-slate-50 ${
              mobileTab === 'table' ? 'flex' : 'hidden min-[900px]:flex'
            }`}
          >
            {/* Invoice Lookup Bar */}
            <div className="shrink-0 border-b border-slate-200 bg-white p-3 sm:px-4">
              <div className="relative">
                <Search
                  className={`pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 ${
                    isRtl ? 'right-3' : 'left-3'
                  }`}
                />
                <input
                  type="search"
                  value={invoiceSearch}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                  onChange={(event) => setInvoiceSearch(event.target.value)}
                  placeholder={
                    isRtl
                      ? 'ابحث برقم الفاتورة، اسم العميل، أو الرقم التسلسلي لإضافة فاتورة...'
                      : 'Search by invoice #, customer name, or serial / IMEI to add invoice...'
                  }
                  className={`w-full rounded-xl border border-slate-300 bg-slate-50 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 ${
                    isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'
                  }`}
                />
              </div>

              {(invoiceSearch.trim() || (searchFocused && selectedSales.length === 0)) && (
                <div className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  {matchingSales.length > 0 ? (
                    matchingSales.map((sale) => (
                      <div
                        key={sale.id}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-slate-900">
                              {sale.receiptNumber}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              {new Date(sale.createdAt).toLocaleDateString(
                                isRtl ? 'ar-SA' : 'en-GB'
                              )}
                            </span>
                          </div>
                          <p className="truncate text-xs text-slate-600">
                            {sale.customerName} · {sale.items.length}{' '}
                            {isRtl ? 'أصناف' : 'items'} ·{' '}
                            <span className="font-mono font-semibold text-slate-900">
                              {currency}
                              {sale.total.toFixed(2)}
                            </span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            addInvoice(sale);
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>{isRtl ? 'إضافة' : 'Add'}</span>
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="px-3 py-3 text-xs text-slate-500">
                      {isRtl ? 'لا توجد فواتير قابلة للإرجاع.' : 'No eligible invoices found.'}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Selected Invoices & Line Items */}
            <div className="entry-grid-scroll min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3 sm:p-4">
              {selectedSales.length === 0 ? (
                <div className="flex h-full min-h-[300px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 p-6 text-center">
                  <Receipt className="h-10 w-10 text-slate-300" />
                  <p className="mt-2 text-sm font-semibold text-slate-700">
                    {isRtl ? 'لم يتم اختيار أي فاتورة بعد' : 'No invoice selected'}
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-slate-500">
                    {isRtl
                      ? 'استخدم شريط البحث بالأعلى لاختيار فاتورة مبيعات وبدء تسجيل المرتجع.'
                      : 'Use the search bar above to pick a completed sales invoice and select items to return.'}
                  </p>
                </div>
              ) : (
                selectedSales.map((sale) => {
                  const saleWithoutVoucher = getSaleWithoutVoucher(sale, editingVoucher);
                  return (
                    <article
                      key={sale.id}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
                    >
                      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-2.5 sm:px-4">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-bold text-slate-900">
                              {sale.receiptNumber}
                            </span>
                            <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              {sale.paymentMethod}
                            </span>
                          </div>
                          <p className="truncate text-xs text-slate-500">
                            {sale.customerName} ·{' '}
                            {new Date(sale.createdAt).toLocaleDateString(
                              isRtl ? 'ar-SA' : 'en-GB'
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setAllForSale(sale, true)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <CheckSquare className="h-3 w-3 text-emerald-600" />
                            <span>{isRtl ? 'إرجاع الكل' : 'Return All'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAllForSale(sale, false)}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                          >
                            {isRtl ? 'تصفير' : 'Zero'}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeInvoice(sale.id)}
                            aria-label={`${isRtl ? 'إزالة الفاتورة' : 'Remove invoice'} ${sale.receiptNumber}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </header>

                      {/* Line Items Table */}
                      <div className="overflow-x-auto">
                        <table
                          className={`w-full border-collapse text-xs ${
                            isRtl ? 'text-right' : 'text-left'
                          }`}
                        >
                          <thead className="border-b border-slate-200 bg-slate-50/50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            <tr>
                              <th className="px-3 py-2 sm:px-4">{isRtl ? 'الصنف' : 'Item'}</th>
                              <th className="px-2 py-2 text-center">{isRtl ? 'المباع' : 'Sold'}</th>
                              <th className="px-2 py-2 text-center">{isRtl ? 'المتبقي' : 'Avail'}</th>
                              <th className="px-2 py-2 text-center">{isRtl ? 'كمية الإرجاع' : 'Return Qty'}</th>
                              <th className="px-3 py-2 text-right sm:px-4">{isRtl ? 'المسترد' : 'Refund'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {saleWithoutVoucher.items.map((item) => {
                              const remaining = Math.max(
                                0,
                                item.quantity - (item.returnedQuantity || 0)
                              );
                              const quantity = returnQuantities[item.id] ?? 0;
                              const lineRefund = calculateSaleReturnRefund(
                                saleWithoutVoucher,
                                [{ saleItemId: item.id, quantity }],
                                saleWithoutVoucher.returnedTotal || 0
                              ).total;
                              const warrantyLine = formatWarrantyPrintLine(item, isRtl);

                              return (
                                <tr key={item.id} className={quantity > 0 ? 'bg-rose-50/25' : ''}>
                                  <td className="px-3 py-2.5 sm:px-4">
                                    <div className="font-semibold text-slate-900">
                                      {isRtl ? item.nameAr || item.productName : item.productName}
                                    </div>
                                    <div className="font-mono text-[10px] text-slate-400">
                                      {item.sku} · {currency}{item.unitPrice.toFixed(2)}
                                      {(item.returnedQuantity || 0) > 0 &&
                                        ` · ${isRtl ? 'مرتجع سابقاً' : 'Prev ret'}: ${item.returnedQuantity}`}
                                    </div>
                                    {warrantyLine && (
                                      <div className="text-[10px] text-emerald-700">{warrantyLine}</div>
                                    )}
                                  </td>
                                  <td className="whitespace-nowrap px-2 py-2.5 text-center font-mono text-slate-600">
                                    {item.quantity}
                                  </td>
                                  <td className="whitespace-nowrap px-2 py-2.5 text-center font-mono font-semibold text-slate-800">
                                    {remaining}
                                  </td>
                                  <td className="px-2 py-2.5">
                                    <div className="mx-auto flex w-fit items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={remaining === 0 || quantity <= 0}
                                        onClick={() =>
                                          setReturnQuantities((current) => ({
                                            ...current,
                                            [item.id]: Math.max(0, quantity - 1),
                                          }))
                                        }
                                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                                        aria-label="Decrease return quantity"
                                      >
                                        <Minus className="h-3 w-3" />
                                      </button>
                                      <input
                                        type="number"
                                        min={0}
                                        max={remaining}
                                        step={1}
                                        value={quantity}
                                        disabled={remaining === 0}
                                        onChange={(event) => {
                                          const next = Math.min(
                                            remaining,
                                            Math.max(0, Math.floor(Number(event.target.value) || 0))
                                          );
                                          setReturnQuantities((current) => ({
                                            ...current,
                                            [item.id]: next,
                                          }));
                                        }}
                                        className="h-7 w-14 rounded-md border border-slate-300 bg-white text-center font-mono text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                                      />
                                      <button
                                        type="button"
                                        disabled={remaining === 0 || quantity >= remaining}
                                        onClick={() =>
                                          setReturnQuantities((current) => ({
                                            ...current,
                                            [item.id]: Math.min(remaining, quantity + 1),
                                          }))
                                        }
                                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                                        aria-label="Increase return quantity"
                                      >
                                        <Plus className="h-3 w-3" />
                                      </button>
                                    </div>
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900 sm:px-4">
                                    {currency}
                                    {lineRefund.toFixed(2)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </main>

          {/* Right Pane: Settlement */}
          <aside
            className={`z-10 flex min-h-0 w-full shrink-0 flex-col border-s border-slate-200 bg-white ${
              mobileTab === 'checkout' ? 'flex' : 'hidden min-[900px]:flex'
            } min-[900px]:w-[340px] xl:w-[380px]`}
          >
            <header className="shrink-0 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h2 className="text-sm font-bold text-slate-900">
                {isRtl ? 'تسوية المرتجع' : 'Return Settlement'}
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {selectedSales.length} {isRtl ? 'فواتير' : 'invoices'} · {voucherLines.length}{' '}
                {isRtl ? 'أصناف محددة' : 'items selected'}
              </p>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              <section className="space-y-1.5">
                <label htmlFor="sales-return-employee" className="block text-xs font-semibold text-slate-700">
                  {isRtl ? 'الموظف' : 'Employee'}
                </label>
                <input
                  id="sales-return-employee"
                  type="text"
                  value={employeeName}
                  onChange={(event) => setEmployeeName(event.target.value)}
                  placeholder={isRtl ? 'اسم الموظف...' : 'Employee name...'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-700">
                  {isRtl ? 'طريقة رد المبلغ' : 'Refund Payment Method'}
                </h3>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 min-[900px]:grid-cols-2">
                  {paymentMethods.map((method) => {
                    const selected = refundPaymentMethod === method;
                    return (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setRefundPaymentMethod(method)}
                        aria-pressed={selected}
                        className={`flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-bold transition-colors ${
                          selected
                            ? 'border-blue-700 bg-blue-700 text-white shadow-xs'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {method === 'Cash' ? (
                          <Banknote className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <CreditCard className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="truncate">
                          {method === 'Cash'
                            ? isRtl
                              ? 'نقداً'
                              : 'Cash'
                            : method === 'Card'
                              ? isRtl
                                ? 'بطاقة'
                                : 'Card'
                              : method === 'Split'
                                ? isRtl
                                  ? 'مجزأ'
                                  : 'Split'
                                : method}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500">
                  {editingVoucher
                    ? `${isRtl ? 'الكاشير الأصلي:' : 'Original cashier:'} ${editingVoucher.cashierName}`
                    : isRtl
                      ? `الكاشير: ${cashierName}`
                      : `Cashier: ${cashierName}`}
                </p>
              </section>

              <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>{isRtl ? 'الكمية المرتجعة' : 'Returned Quantity'}</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {voucherLines.reduce((sum, line) => sum + line.quantity, 0)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>{isRtl ? 'المبلغ قبل الضريبة' : 'Subtotal (Excl. VAT)'}</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {currency}
                    {refundBreakdown.subtotal.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>{isRtl ? 'ضريبة القيمة المضافة' : 'VAT Refunded'}</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {currency}
                    {refundBreakdown.tax.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between border-t border-slate-200 pt-2.5">
                  <span className="font-bold text-slate-900">
                    {isRtl ? 'إجمالي المبلغ المسترد' : 'Total Refund'}
                  </span>
                  <strong className="font-mono text-xl font-black text-rose-700">
                    {currency}
                    {voucherTotal.toFixed(2)}
                  </strong>
                </div>
              </section>

              {error && (
                <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                  {error}
                </p>
              )}
            </div>

            <footer className="shrink-0 border-t border-slate-200 bg-white p-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={onCancel}
                  className="flex h-12 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={isProcessing || voucherLines.length === 0}
                  onClick={() => {
                    setError(null);
                    setIsConfirmOpen(true);
                  }}
                  className="flex h-12 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 text-xs font-bold text-white shadow-xs transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>
                    {isProcessing
                      ? editingVoucher
                        ? isRtl
                          ? 'جارٍ الحفظ...'
                          : 'Saving...'
                        : isRtl
                          ? 'جارٍ المعالجة...'
                          : 'Processing...'
                      : editingVoucher
                        ? isRtl
                          ? 'حفظ التعديلات'
                          : 'Save Changes'
                        : isRtl
                          ? 'إصدار سند المرتجع'
                          : 'Issue Return'}
                  </span>
                </button>
              </div>
            </footer>
          </aside>
        </div>
      </div>

      {isConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-sales-return-title"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h2 id="confirm-sales-return-title" className="text-base font-bold text-slate-900">
                  {editingVoucher
                    ? isRtl
                      ? 'تأكيد حفظ التعديلات'
                      : 'Confirm Return Changes'
                    : isRtl
                      ? 'تأكيد مرتجع المبيعات'
                      : 'Confirm Sales Return'}
                </h2>
                <p className="text-xs text-slate-500">
                  {isRtl
                    ? 'يرجى مراجعة تفاصيل الإرجاع قبل المتابعة.'
                    : 'Review the return details before continuing.'}
                </p>
              </div>
            </div>
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
              <div className="flex justify-between gap-3">
                <span>{isRtl ? 'الفواتير' : 'Invoices'}</span>
                <strong>{selectedSales.length}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span>{isRtl ? 'الكمية المرتجعة' : 'Returned Quantity'}</span>
                <strong>{voucherLines.reduce((sum, line) => sum + line.quantity, 0)}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span>{isRtl ? 'طريقة رد المبلغ' : 'Refund Method'}</span>
                <strong>{refundPaymentMethod}</strong>
              </div>
              <div className="flex justify-between gap-3 border-t border-slate-200 pt-2 text-sm">
                <span className="font-semibold">{isRtl ? 'إجمالي المبلغ' : 'Total Refund'}</span>
                <strong className="font-mono text-rose-700">
                  {currency}
                  {voucherTotal.toFixed(2)}
                </strong>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => setIsConfirmOpen(false)}
                className="rounded-lg px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => {
                  setIsConfirmOpen(false);
                  void handleProcess();
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {isProcessing
                  ? isRtl
                    ? 'جارٍ الحفظ...'
                    : 'Saving...'
                  : isRtl
                    ? 'تأكيد وحفظ'
                    : 'Confirm & Issue'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
