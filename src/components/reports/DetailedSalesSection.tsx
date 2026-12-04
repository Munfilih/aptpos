import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';
import type { Sale } from '../../types/pos';
import { getInvoiceDateTime } from '../../utils/dateFilters';
import { formatWarrantyPrintLine } from '../../utils/warranty';

interface DetailedSalesSectionProps {
  sales: Sale[];
  currency: string;
  isRtl: boolean;
  paymentFilter: string;
  onPaymentFilterChange: (value: string) => void;
  paymentOptions: string[];
  customerFilter: string;
  onCustomerFilterChange: (value: string) => void;
  customerOptions: string[];
}

export const DetailedSalesSection: React.FC<DetailedSalesSectionProps> = ({
  sales,
  currency,
  isRtl,
  paymentFilter,
  onPaymentFilterChange,
  paymentOptions,
  customerFilter,
  onCustomerFilterChange,
  customerOptions,
}) => {
  const [cashierFilter, setCashierFilter] = useState('ALL');
  const [returnFilter, setReturnFilter] = useState<'ALL' | 'NONE' | 'PARTIAL' | 'FULL'>('ALL');
  const [expandedSaleId, setExpandedSaleId] = useState<number | null>(null);

  const cashierOptions = useMemo(
    () =>
      Array.from(
        new Set(sales.map((sale) => sale.cashierName).filter((name) => Boolean(name?.trim())))
      ).sort((a, b) => a.localeCompare(b)),
    [sales]
  );

  const visibleSales = useMemo(
    () =>
      sales.filter((sale) => {
        if (cashierFilter !== 'ALL' && sale.cashierName !== cashierFilter) return false;
        if (returnFilter === 'NONE' && (sale.returnStatus === 'PARTIAL' || sale.returnStatus === 'FULL')) {
          return false;
        }
        if (returnFilter === 'PARTIAL' && sale.returnStatus !== 'PARTIAL') return false;
        if (returnFilter === 'FULL' && sale.returnStatus !== 'FULL') return false;
        return true;
      }),
    [sales, cashierFilter, returnFilter]
  );

  const summary = useMemo(() => {
    let itemsCount = 0;
    let subtotal = 0;
    let discount = 0;
    let tax = 0;
    let total = 0;
    let returned = 0;
    for (const sale of visibleSales) {
      itemsCount += sale.items.reduce((sum, item) => sum + item.quantity, 0);
      subtotal += sale.subtotal;
      discount += sale.discountAmount;
      tax += sale.taxAmount;
      total += sale.total;
      returned += sale.returnedTotal ?? 0;
    }
    return {
      count: visibleSales.length,
      itemsCount,
      subtotal,
      discount,
      tax,
      total,
      returned,
      netTotal: total - returned,
    };
  }, [visibleSales]);

  const hasActiveFilters =
    paymentFilter !== 'ALL' ||
    customerFilter !== 'ALL' ||
    cashierFilter !== 'ALL' ||
    returnFilter !== 'ALL';

  const toggleExpand = (saleId: number) => {
    setExpandedSaleId((current) => (current === saleId ? null : saleId));
  };

  const returnBadge = (status?: Sale['returnStatus']) => {
    if (status === 'FULL') {
      return (
        <span className="inline-flex rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
          {isRtl ? 'كامل' : 'Full'}
        </span>
      );
    }
    if (status === 'PARTIAL') {
      return (
        <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
          {isRtl ? 'جزئي' : 'Partial'}
        </span>
      );
    }
    return (
      <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
        {isRtl ? 'مكتمل' : 'Completed'}
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <section
        aria-label={isRtl ? 'تصفية تفاصيل المبيعات' : 'Detailed sales filters'}
        className="no-print rounded-xl border border-slate-200 bg-white p-3 shadow-xs"
      >
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-[11px] font-semibold text-slate-700">
            <span>{isRtl ? 'طريقة الدفع' : 'Payment Type'}</span>
            <select
              value={paymentFilter}
              onChange={(event) => onPaymentFilterChange(event.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-normal text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">{isRtl ? 'كل طرق الدفع' : 'All payment types'}</option>
              {paymentOptions.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[11px] font-semibold text-slate-700">
            <span>{isRtl ? 'العميل' : 'Customer'}</span>
            <select
              value={customerFilter}
              onChange={(event) => onCustomerFilterChange(event.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-normal text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">{isRtl ? 'كل العملاء' : 'All customers'}</option>
              {customerOptions.map((customer) => (
                <option key={customer} value={customer}>
                  {customer}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[11px] font-semibold text-slate-700">
            <span>{isRtl ? 'الكاشير' : 'Cashier'}</span>
            <select
              value={cashierFilter}
              onChange={(event) => setCashierFilter(event.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-normal text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">{isRtl ? 'كل الكاشيرية' : 'All cashiers'}</option>
              {cashierOptions.map((cashier) => (
                <option key={cashier} value={cashier}>
                  {cashier}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[11px] font-semibold text-slate-700">
            <span>{isRtl ? 'حالة المرتجع' : 'Return Status'}</span>
            <select
              value={returnFilter}
              onChange={(event) =>
                setReturnFilter(event.target.value as 'ALL' | 'NONE' | 'PARTIAL' | 'FULL')
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-normal text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">{isRtl ? 'الكل' : 'All statuses'}</option>
              <option value="NONE">{isRtl ? 'بدون مرتجع' : 'No returns'}</option>
              <option value="PARTIAL">{isRtl ? 'مرتجع جزئي' : 'Partial return'}</option>
              <option value="FULL">{isRtl ? 'مرتجع كامل' : 'Full return'}</option>
            </select>
          </label>
        </div>
        {hasActiveFilters && (
          <div className="mt-2.5 flex justify-end border-t border-slate-100 pt-2">
            <button
              type="button"
              onClick={() => {
                onPaymentFilterChange('ALL');
                onCustomerFilterChange('ALL');
                setCashierFilter('ALL');
                setReturnFilter('ALL');
              }}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{isRtl ? 'إعادة ضبط الفلاتر' : 'Reset filters'}</span>
            </button>
          </div>
        )}
      </section>

      {/* Sales Table & Mobile Cards */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
          <h2 className="text-xs font-bold text-slate-900">
            {isRtl ? 'سجل معاملات المبيعات' : 'Sales Transactions'}
          </h2>
          <span className="text-[11px] text-slate-500">
            {isRtl
              ? 'اضغط على أي فاتورة لعرض الأصناف'
              : 'Click any invoice to view line items'}
          </span>
        </div>

        {visibleSales.length === 0 ? (
          <div className="px-4 py-12 text-center text-xs text-slate-500">
            {isRtl ? 'لا توجد مبيعات مطابقة للتصفية الحالية.' : 'No sales match the current filters.'}
          </div>
        ) : (
          <>
            {/* Mobile Cards (< md) */}
            <div className="divide-y divide-slate-100 md:hidden">
              {visibleSales.map((sale) => {
                const expanded = expandedSaleId === sale.id;
                const dateStr = getInvoiceDateTime(sale.invoiceDate, sale.createdAt).toLocaleString(
                  isRtl ? 'ar-SA' : 'en-GB'
                );
                return (
                  <div key={sale.id} className="p-3 text-xs">
                    <button
                      type="button"
                      onClick={() => toggleExpand(sale.id)}
                      className="flex w-full items-start justify-between gap-2 text-start"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900">
                            {sale.receiptNumber}
                          </span>
                          {returnBadge(sale.returnStatus)}
                        </div>
                        <div className="mt-0.5 truncate text-slate-700">{sale.customerName}</div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {dateStr} · {sale.paymentMethod} · {sale.cashierName}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono font-bold tabular-nums text-slate-900">
                          {currency}{sale.total.toFixed(2)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {sale.items.length} {isRtl ? 'أصناف' : 'items'}
                        </div>
                      </div>
                    </button>
                    {expanded && (
                      <div className="mt-2.5 space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                        {sale.items.map((item) => {
                          const warrantyLine = formatWarrantyPrintLine(item, isRtl);
                          return (
                            <div key={item.id} className="flex items-start justify-between gap-2 text-[11px]">
                              <div className="min-w-0">
                                <div className="font-medium text-slate-800">
                                  {isRtl ? item.nameAr || item.productName : item.productName}
                                </div>
                                <div className="font-mono text-[10px] text-slate-500">
                                  {item.quantity} × {currency}{item.unitPrice.toFixed(2)}
                                </div>
                                {warrantyLine && (
                                  <div className="text-[10px] text-emerald-700">{warrantyLine}</div>
                                )}
                              </div>
                              <span className="shrink-0 font-mono font-semibold tabular-nums text-slate-900">
                                {currency}{item.lineTotal.toFixed(2)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden md:block entry-grid-scroll overflow-x-auto">
              <table className={`w-full border-collapse text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="w-8 px-2 py-2.5" />
                    <th className="px-3 py-2.5">{isRtl ? 'الفاتورة' : 'Invoice'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'التاريخ والوقت' : 'Date / Time'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'العميل' : 'Customer'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'الدفع' : 'Payment'}</th>
                    <th className="px-3 py-2.5">{isRtl ? 'الكاشير' : 'Cashier'}</th>
                    <th className="px-3 py-2.5 text-right">{isRtl ? 'الفرعي' : 'Subtotal'}</th>
                    <th className="px-3 py-2.5 text-right">{isRtl ? 'الخصم' : 'Discount'}</th>
                    <th className="px-3 py-2.5 text-right">{isRtl ? 'الضريبة' : 'VAT'}</th>
                    <th className="px-3 py-2.5 text-right">{isRtl ? 'الإجمالي' : 'Total'}</th>
                    <th className="px-3 py-2.5 text-center">{isRtl ? 'الحالة' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleSales.map((sale) => {
                    const expanded = expandedSaleId === sale.id;
                    return (
                      <React.Fragment key={sale.id}>
                        <tr
                          onClick={() => toggleExpand(sale.id)}
                          className="cursor-pointer transition-colors hover:bg-slate-50"
                        >
                          <td className="px-2 py-2.5 text-center text-slate-400">
                            {expanded ? (
                              <ChevronDown className="inline h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className={`inline h-3.5 w-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono font-semibold text-slate-900">
                            {sale.receiptNumber}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                            {getInvoiceDateTime(sale.invoiceDate, sale.createdAt).toLocaleString(
                              isRtl ? 'ar-SA' : 'en-GB'
                            )}
                          </td>
                          <td className="max-w-[180px] truncate px-3 py-2.5 text-slate-800" title={sale.customerName}>
                            {sale.customerName}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-slate-700">
                            {sale.paymentMethod}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                            {sale.cashierName}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                            {currency}{sale.subtotal.toFixed(2)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-amber-700">
                            {sale.discountAmount > 0 ? `-${currency}${sale.discountAmount.toFixed(2)}` : '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                            {currency}{sale.taxAmount.toFixed(2)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900">
                            {currency}{sale.total.toFixed(2)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-center">
                            {returnBadge(sale.returnStatus)}
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="bg-slate-50/80">
                            <td colSpan={11} className="px-6 py-3">
                              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                                <table className={`w-full border-collapse text-[11px] ${isRtl ? 'text-right' : 'text-left'}`}>
                                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                                    <tr>
                                      <th className="px-3 py-1.5 font-semibold">{isRtl ? 'الرمز' : 'SKU'}</th>
                                      <th className="px-3 py-1.5 font-semibold">{isRtl ? 'الصنف' : 'Product'}</th>
                                      <th className="px-3 py-1.5 text-right font-semibold">{isRtl ? 'الكمية' : 'Qty'}</th>
                                      <th className="px-3 py-1.5 text-right font-semibold">{isRtl ? 'السعر' : 'Unit Price'}</th>
                                      <th className="px-3 py-1.5 text-right font-semibold">{isRtl ? 'الضريبة' : 'VAT'}</th>
                                      <th className="px-3 py-1.5 text-right font-semibold">{isRtl ? 'الإجمالي' : 'Line Total'}</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {sale.items.map((item) => {
                                      const warrantyLine = formatWarrantyPrintLine(item, isRtl);
                                      return (
                                        <tr key={item.id}>
                                          <td className="whitespace-nowrap px-3 py-1.5 font-mono text-slate-500">{item.sku}</td>
                                          <td className="px-3 py-1.5 text-slate-800">
                                            <div>{isRtl ? item.nameAr || item.productName : item.productName}</div>
                                            {warrantyLine && (
                                              <div className="text-[10px] text-emerald-700">{warrantyLine}</div>
                                            )}
                                          </td>
                                          <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono tabular-nums">
                                            {item.quantity} {item.unitName || ''}
                                          </td>
                                          <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono tabular-nums">
                                            {currency}{item.unitPrice.toFixed(2)}
                                          </td>
                                          <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono tabular-nums">
                                            {currency}{(item.taxAmount ?? 0).toFixed(2)}
                                          </td>
                                          <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono font-semibold tabular-nums">
                                            {currency}{item.lineTotal.toFixed(2)}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-mono text-xs font-bold text-slate-900">
                  <tr>
                    <td colSpan={6} className="px-3 py-2.5 font-sans">
                      {isRtl ? `الإجمالي (${summary.count} فاتورة)` : `Total (${summary.count} invoices)`}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                      {currency}{summary.subtotal.toFixed(2)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-amber-700">
                      -{currency}{summary.discount.toFixed(2)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                      {currency}{summary.tax.toFixed(2)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                      {currency}{summary.total.toFixed(2)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
