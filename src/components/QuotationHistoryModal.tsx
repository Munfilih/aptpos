import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  Printer,
  Receipt,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { SalesOrder, SalesQuotation, StoreSettings } from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';

interface QuotationHistoryModalProps {
  quotations: SalesQuotation[];
  salesOrders: SalesOrder[];
  settings: StoreSettings;
  isSalesQuotationMode: boolean;
  convertingQuotationId: number | null;
  onEdit?: (quotation: SalesQuotation) => void;
  onConvertToOrder?: (quotationId: number) => void;
  onLoadToSales?: (quotation: SalesQuotation) => void;
  onPrint: (quotation: SalesQuotation) => void;
  onDelete?: (quotationId: number) => void;
  onClose: () => void;
}

type HistoryFilter = 'all' | 'direct-sales' | 'via-order' | 'pending';

export const QuotationHistoryModal: React.FC<QuotationHistoryModalProps> = ({
  quotations,
  salesOrders,
  settings,
  isSalesQuotationMode,
  convertingQuotationId,
  onEdit,
  onConvertToOrder,
  onLoadToSales,
  onPrint,
  onDelete,
  onClose,
}) => {
  const { isRtl } = useLanguage();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<HistoryFilter>('all');

  const currency = settings.currencySymbol || 'SAR';
  const decimals = settings.decimalPoints ?? 2;
  const ArrowIcon = isRtl ? ArrowLeft : ArrowRight;

  const ordersByNumber = useMemo(() => {
    const map = new Map<string, SalesOrder>();
    for (const order of salesOrders) {
      map.set(order.orderNumber, order);
    }
    return map;
  }, [salesOrders]);

  const enriched = useMemo(() => {
    return quotations.map((q) => {
      const linkedOrder =
        q.status === 'accepted' && q.convertedReceiptNumber
          ? ordersByNumber.get(q.convertedReceiptNumber)
          : undefined;
      const routeType: 'direct-sales' | 'via-order' | 'pending' | 'cancelled' =
        q.status === 'accepted' || Boolean(linkedOrder)
          ? 'via-order'
          : q.status === 'invoiced' || Boolean(q.convertedSaleId)
            ? 'direct-sales'
            : q.status === 'cancelled'
              ? 'cancelled'
              : 'pending';
      return { quotation: q, linkedOrder, routeType };
    });
  }, [quotations, ordersByNumber]);

  const counts = useMemo(() => {
    let directSales = 0;
    let viaOrder = 0;
    let pending = 0;
    for (const item of enriched) {
      if (item.routeType === 'direct-sales') directSales += 1;
      else if (item.routeType === 'via-order') viaOrder += 1;
      else if (item.routeType === 'pending') pending += 1;
    }
    return { total: enriched.length, directSales, viaOrder, pending };
  }, [enriched]);

  const filtered = useMemo(() => {
    const qText = search.trim().toLowerCase();
    return enriched.filter(({ quotation, linkedOrder, routeType }) => {
      if (filter === 'direct-sales' && routeType !== 'direct-sales') return false;
      if (filter === 'via-order' && routeType !== 'via-order') return false;
      if (filter === 'pending' && routeType !== 'pending') return false;
      if (!qText) return true;
      return (
        quotation.quotationNumber.toLowerCase().includes(qText) ||
        quotation.quotationHeader.toLowerCase().includes(qText) ||
        quotation.customerName.toLowerCase().includes(qText) ||
        (quotation.customerPhone || '').toLowerCase().includes(qText) ||
        (quotation.convertedReceiptNumber || '').toLowerCase().includes(qText) ||
        (linkedOrder?.convertedReceiptNumber || '').toLowerCase().includes(qText)
      );
    });
  }, [enriched, filter, search]);

  return (
    <div
      className="fixed inset-0 z-[135] flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quotation-history-modal-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-3.5">
          <div>
            <h2 id="quotation-history-modal-title" className="text-sm font-bold text-slate-900">
              {isRtl ? 'سجل عروض الأسعار وخريطة المسار' : 'Quotations History & Route Map'}
            </h2>
            <p className="text-[11px] text-slate-500">
              {isRtl
                ? 'تتبع كل عرض سعر: التحويل المباشر للمبيعات أو عبر طلب مبيعات'
                : 'Track every quotation route: Direct to Sales or via Sales Order'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isRtl ? 'إغلاق' : 'Close'}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: isRtl ? 'الكل' : 'All', count: counts.total },
                { id: 'direct-sales', label: isRtl ? 'مباشر للمبيعات' : 'Direct to Sales', count: counts.directSales },
                { id: 'via-order', label: isRtl ? 'عبر طلب مبيعات' : 'Via Sales Order', count: counts.viaOrder },
                { id: 'pending', label: isRtl ? 'معلق' : 'Pending', count: counts.pending },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  filter === tab.id
                    ? 'border-blue-600 bg-blue-50 text-blue-800'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span>{tab.label}</span>
                <span className="rounded-full bg-white px-1.5 py-0.2 font-mono text-[10px] text-slate-700">
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isRtl
                  ? 'بحث برقم العرض، الطلب، الفاتورة، العميل...'
                  : 'Search quotation, order, invoice, customer...'
              }
              className="w-full rounded-md border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto bg-slate-50/50 p-4">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              {isRtl ? 'لا توجد عروض أسعار مطابقة' : 'No matching quotations found'}
            </div>
          ) : (
            filtered.map(({ quotation: q, linkedOrder, routeType }) => {
              const isPending = routeType === 'pending';
              const finalInvoiceNo =
                routeType === 'direct-sales'
                  ? q.convertedReceiptNumber
                  : linkedOrder?.convertedReceiptNumber;

              return (
                <div
                  key={q.id}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs transition-colors hover:border-slate-300"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-emerald-700">
                          {q.quotationNumber}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                          {q.quotationHeader || 'Sales Quotation'}
                        </span>
                        <span className="text-xs font-semibold text-slate-900">
                          {q.customerName}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {q.quotationDate}
                        {q.validUntilDate
                          ? ` · ${isRtl ? 'صالح حتى' : 'Valid until'} ${q.validUntilDate}`
                          : ''}
                        {' · '}
                        {q.items.length}{' '}
                        {isRtl ? 'صنف' : q.items.length === 1 ? 'item' : 'items'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 font-mono text-xs font-bold text-slate-900">
                        {currency} {q.total.toFixed(decimals)}
                      </span>
                      {isSalesQuotationMode && isPending && onEdit && (
                        <button
                          type="button"
                          onClick={() => onEdit(q)}
                          className="rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                        >
                          {isRtl ? 'تعديل' : 'Edit'}
                        </button>
                      )}
                      {isPending && onConvertToOrder && (
                        <button
                          type="button"
                          disabled={convertingQuotationId === q.id}
                          onClick={() => onConvertToOrder(q.id)}
                          className="rounded-md bg-violet-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-violet-800 disabled:opacity-50"
                        >
                          {isRtl ? 'تحويل لطلب' : 'To Sales Order'}
                        </button>
                      )}
                      {isPending && onLoadToSales && (
                        <button
                          type="button"
                          onClick={() => onLoadToSales(q)}
                          className="rounded-md bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-800"
                        >
                          {isRtl ? 'تحميل للمبيعات' : 'Load to Sales'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onPrint(q)}
                        title={isRtl ? 'طباعة' : 'Print'}
                        className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </button>
                      {onDelete && (
                        <button
                          type="button"
                          onClick={() => onDelete(q.id)}
                          title={isRtl ? 'حذف' : 'Delete'}
                          className="rounded-md border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Route Map */}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-[11px]">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 me-1">
                      {isRtl ? 'المسار:' : 'Route:'}
                    </span>

                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                      <FileText className="h-3 w-3" />
                      <span className="font-mono">{q.quotationNumber}</span>
                    </span>

                    {routeType === 'direct-sales' && (
                      <>
                        <ArrowIcon className="h-3.5 w-3.5 text-blue-500" />
                        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                          {isRtl ? 'مباشر للمبيعات' : 'Direct to Sales'}
                        </span>
                        <ArrowIcon className="h-3.5 w-3.5 text-blue-500" />
                        <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-semibold text-blue-900">
                          <Receipt className="h-3 w-3" />
                          <span className="font-mono">{finalInvoiceNo || 'Sales Invoice'}</span>
                        </span>
                      </>
                    )}

                    {routeType === 'via-order' && (
                      <>
                        <ArrowIcon className="h-3.5 w-3.5 text-violet-500" />
                        <span className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-2 py-0.5 font-semibold text-violet-900">
                          <ClipboardList className="h-3 w-3" />
                          <span>{isRtl ? 'طلب مبيعات' : 'Sales Order'}</span>
                          <span className="font-mono">
                            {linkedOrder?.orderNumber || q.convertedReceiptNumber || ''}
                          </span>
                        </span>
                        <ArrowIcon className="h-3.5 w-3.5 text-slate-400" />
                        {finalInvoiceNo ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-semibold text-blue-900">
                            <CheckCircle2 className="h-3 w-3 text-blue-700" />
                            <span className="font-mono">{finalInvoiceNo}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                            <Clock className="h-3 w-3" />
                            <span>{isRtl ? 'بانتظار الفوترة' : 'Awaiting Invoice'}</span>
                          </span>
                        )}
                      </>
                    )}

                    {routeType === 'pending' && (
                      <>
                        <ArrowIcon className="h-3.5 w-3.5 text-slate-400" />
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                          <Clock className="h-3 w-3" />
                          <span>
                            {q.status === 'draft'
                              ? (isRtl ? 'مسودة' : 'Draft')
                              : (isRtl ? 'معلق (لم يحول بعد)' : 'Pending Conversion')}
                          </span>
                        </span>
                      </>
                    )}

                    {routeType === 'cancelled' && (
                      <>
                        <ArrowIcon className="h-3.5 w-3.5 text-red-400" />
                        <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 font-medium text-red-700">
                          <XCircle className="h-3 w-3" />
                          <span>{isRtl ? 'ملغي' : 'Cancelled'}</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
