import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Printer,
} from 'lucide-react';
import type { PurchaseEntry, Sale, SalesReturnVoucher } from '../../types/pos';
import { dateKeyFor, formatMonthLabel } from './reportCalculations';
import { ReportTable, SummaryMetricStrip } from './ReportShared';
import type {
  CashMovement,
  DatewiseActivityRow,
  MonthwiseActivityRow,
} from './types';

type MonthDetailTab = 'DAILY' | 'SALES' | 'RETURNS' | 'PURCHASES' | 'CASH';

interface MonthwiseSummarySectionProps {
  currency: string;
  isRtl: boolean;
  query: string;
  monthwiseRows: MonthwiseActivityRow[];
  selectedMonth: string | null;
  onSelectMonth: (month: string | null) => void;
  selectedMonthSummary: MonthwiseActivityRow | null;
  selectedMonthDailyActivity: DatewiseActivityRow[];
  selectedMonthSales: Sale[];
  selectedMonthReturns: SalesReturnVoucher[];
  selectedMonthPurchases: PurchaseEntry[];
  selectedMonthCashMovements: CashMovement[];
  exportingPdf: boolean;
  onExportExcel: () => void;
  onExportPdf: () => void;
  onPrint: () => void;
}

export const MonthwiseSummarySection: React.FC<MonthwiseSummarySectionProps> = ({
  currency,
  isRtl,
  query,
  monthwiseRows,
  selectedMonth,
  onSelectMonth,
  selectedMonthSummary,
  selectedMonthDailyActivity,
  selectedMonthSales,
  selectedMonthReturns,
  selectedMonthPurchases,
  selectedMonthCashMovements,
  exportingPdf,
  onExportExcel,
  onExportPdf,
  onPrint,
}) => {
  const [detailTab, setDetailTab] = useState<MonthDetailTab>('DAILY');

  const filteredMonths = monthwiseRows.filter(
    (row) =>
      !query.trim() ||
      row.month.includes(query.trim()) ||
      formatMonthLabel(row.month, isRtl)
        .toLowerCase()
        .includes(query.trim().toLowerCase())
  );

  if (selectedMonth && selectedMonthSummary) {
    const netTax =
      selectedMonthSummary.taxCollected - selectedMonthSummary.taxRefunded;
    const subTabs: Array<{ id: MonthDetailTab; label: string; count: number }> = [
      {
        id: 'DAILY',
        label: isRtl ? 'النشاط اليومي' : 'Daily Activity',
        count: selectedMonthDailyActivity.length,
      },
      {
        id: 'SALES',
        label: isRtl ? 'فواتير المبيعات' : 'Sales',
        count: selectedMonthSales.length,
      },
      {
        id: 'RETURNS',
        label: isRtl ? 'المرتجعات' : 'Returns',
        count: selectedMonthReturns.length,
      },
      {
        id: 'PURCHASES',
        label: isRtl ? 'المشتريات' : 'Purchases',
        count: selectedMonthPurchases.length,
      },
      {
        id: 'CASH',
        label: isRtl ? 'حركة النقد' : 'Cash Flow',
        count: selectedMonthCashMovements.length,
      },
    ];

    return (
      <section className="space-y-4">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              onSelectMonth(null);
              setDetailTab('DAILY');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {isRtl ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronLeft className="h-3.5 w-3.5" />
            )}
            <span>
              {isRtl ? 'العودة إلى الملخص الشهري' : 'Back to Monthly Summary'}
            </span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportExcel}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              disabled={exportingPdf}
              onClick={onExportPdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>
                {exportingPdf ? (isRtl ? 'جارٍ...' : 'Exporting...') : 'PDF'}
              </span>
            </button>
            <button
              type="button"
              onClick={onPrint}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{isRtl ? 'طباعة' : 'Print'}</span>
            </button>
          </div>
        </div>

        <SummaryMetricStrip
          ariaLabel={isRtl ? 'ملخص الشهر' : 'Monthly summary'}
          columns={4}
          metrics={[
            {
              label: isRtl ? 'الرصيد الافتتاحي' : 'Opening Balance',
              value: `${currency}${selectedMonthSummary.openingBalance.toFixed(2)}`,
            },
            {
              label: isRtl ? 'صافي المبيعات' : 'Net Sales',
              value: `${currency}${selectedMonthSummary.netSales.toFixed(2)}`,
              valueClassName: 'text-emerald-700',
            },
            {
              label: isRtl ? 'المشتريات' : 'Purchases',
              value: `${currency}${selectedMonthSummary.purchases.toFixed(2)}`,
            },
            {
              label: isRtl ? 'صافي الضريبة' : 'Net VAT',
              value: `${currency}${netTax.toFixed(2)}`,
              valueClassName: netTax >= 0 ? 'text-blue-700' : 'text-rose-700',
            },
          ]}
        />

        {/* Sub-navigation tabs inside month drill-down */}
        <div
          role="tablist"
          aria-label={isRtl ? 'تفاصيل الشهر' : 'Month detail sections'}
          className="no-print flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm"
        >
          {subTabs.map((tab) => {
            const active = detailTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setDetailTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                    active
                      ? 'bg-blue-600 text-blue-50'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {detailTab === 'DAILY' && (
          <ReportTable
            title={isRtl ? 'النشاط اليومي للشهر' : 'Daily Activity in Month'}
            isRtl={isRtl}
            headers={
              isRtl
                ? [
                    'التاريخ',
                    'المبيعات',
                    'الفواتير',
                    'المرتجعات',
                    'صافي المبيعات',
                    'المشتريات',
                    'النقد الداخل',
                    'النقد الخارج',
                  ]
                : [
                    'Date',
                    'Sales',
                    'Invoices',
                    'Returns',
                    'Net Sales',
                    'Purchases',
                    'Cash In',
                    'Cash Out',
                  ]
            }
            rows={selectedMonthDailyActivity.map((row) => [
              row.date,
              `${currency}${row.sales.toFixed(2)}`,
              row.transactions,
              `${currency}${row.returns.toFixed(2)}`,
              `${currency}${row.netSales.toFixed(2)}`,
              `${currency}${row.purchases.toFixed(2)}`,
              `${currency}${row.cashIn.toFixed(2)}`,
              `${currency}${row.cashOut.toFixed(2)}`,
            ])}
            minWidth="860px"
          />
        )}

        {detailTab === 'SALES' && (
          <ReportTable
            title={isRtl ? 'فواتير المبيعات في الشهر' : 'Sales Invoices in Month'}
            isRtl={isRtl}
            headers={
              isRtl
                ? ['الفاتورة', 'التاريخ', 'العميل', 'الدفع', 'الكاشير', 'الضريبة', 'الإجمالي']
                : ['Invoice', 'Date', 'Customer', 'Payment', 'Cashier', 'VAT', 'Total']
            }
            rows={selectedMonthSales.map((sale) => [
              sale.receiptNumber,
              sale.invoiceDate || dateKeyFor(sale.createdAt),
              sale.customerName,
              sale.paymentMethod,
              sale.cashierName,
              `${currency}${sale.taxAmount.toFixed(2)}`,
              `${currency}${sale.total.toFixed(2)}`,
            ])}
            minWidth="760px"
          />
        )}

        {detailTab === 'RETURNS' && (
          <ReportTable
            title={isRtl ? 'مرتجعات المبيعات في الشهر' : 'Sales Returns in Month'}
            isRtl={isRtl}
            headers={
              isRtl
                ? ['السند', 'التاريخ', 'الفواتير الأصلية', 'الدفع', 'الضريبة المستردة', 'المبلغ المسترد']
                : ['Voucher', 'Date', 'Source Invoices', 'Payment', 'VAT Refunded', 'Refund Amount']
            }
            rows={selectedMonthReturns.map((voucher) => [
              voucher.voucherNumber,
              dateKeyFor(voucher.createdAt),
              voucher.sourceInvoices.join(', '),
              voucher.paymentMethod,
              `${currency}${voucher.taxRefundAmount.toFixed(2)}`,
              `${currency}${voucher.refundAmount.toFixed(2)}`,
            ])}
            minWidth="700px"
          />
        )}

        {detailTab === 'PURCHASES' && (
          <ReportTable
            title={isRtl ? 'فواتير المشتريات في الشهر' : 'Purchase Invoices in Month'}
            isRtl={isRtl}
            headers={
              isRtl
                ? ['الفاتورة', 'التاريخ', 'المورد', 'الأصناف', 'الإجمالي', 'المدفوع', 'الحالة']
                : ['Invoice', 'Date', 'Vendor', 'Items', 'Total', 'Paid', 'Status']
            }
            rows={selectedMonthPurchases.map((purchase) => [
              purchase.invoiceNumber,
              purchase.receivedDate || dateKeyFor(purchase.createdAt),
              purchase.vendorName,
              purchase.items.length,
              `${currency}${purchase.total.toFixed(2)}`,
              `${currency}${purchase.paidAmount.toFixed(2)}`,
              purchase.paymentStatus,
            ])}
            minWidth="720px"
          />
        )}

        {detailTab === 'CASH' && (
          <ReportTable
            title={isRtl ? 'حركات النقد في الشهر' : 'Cash Movements in Month'}
            isRtl={isRtl}
            headers={
              isRtl
                ? ['التاريخ', 'الاتجاه', 'المصدر', 'البيان', 'المرجع', 'المبلغ']
                : ['Date', 'Direction', 'Source', 'Description', 'Reference', 'Amount']
            }
            rows={selectedMonthCashMovements.map((movement) => [
              movement.date,
              movement.direction === 'IN'
                ? isRtl
                  ? 'داخل'
                  : 'IN'
                : isRtl
                  ? 'خارج'
                  : 'OUT',
              movement.source,
              movement.description,
              movement.reference || '—',
              `${currency}${movement.amount.toFixed(2)}`,
            ])}
            minWidth="720px"
          />
        )}
      </section>
    );
  }

  const summaryTotals = filteredMonths.reduce(
    (acc, row) => ({
      netSales: acc.netSales + row.netSales,
      purchases: acc.purchases + row.purchases,
      cashIn: acc.cashIn + row.cashIn,
      cashOut: acc.cashOut + row.cashOut,
      netVat: acc.netVat + (row.taxCollected - row.taxRefunded),
    }),
    { netSales: 0, purchases: 0, cashIn: 0, cashOut: 0, netVat: 0 }
  );

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900">
            {isRtl ? 'الملخص المالي الشهري' : 'Monthly Financial Summary'}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {isRtl
              ? 'اضغط على "التفاصيل" لعرض النشاط اليومي والفواتير وحركة النقد للشهر'
              : 'Select "Details" on any month card to inspect daily activity, invoices, and cash flow'}
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 font-mono text-xs font-bold text-slate-700">
          {filteredMonths.length} {isRtl ? 'أشهر' : filteredMonths.length === 1 ? 'month' : 'months'}
        </span>
      </div>

      {filteredMonths.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-[11px] font-medium text-slate-500">
              {isRtl ? 'إجمالي صافي المبيعات' : 'Total Net Sales'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-extrabold text-emerald-700 tabular-nums">
              {currency} {summaryTotals.netSales.toFixed(2)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-[11px] font-medium text-slate-500">
              {isRtl ? 'إجمالي المشتريات' : 'Total Purchases'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-extrabold text-slate-900 tabular-nums">
              {currency} {summaryTotals.purchases.toFixed(2)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-[11px] font-medium text-slate-500">
              {isRtl ? 'صافي التدفق النقدي' : 'Net Cash Flow'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-extrabold text-blue-700 tabular-nums">
              {currency} {(summaryTotals.cashIn - summaryTotals.cashOut).toFixed(2)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-[11px] font-medium text-slate-500">
              {isRtl ? 'صافي الضريبة' : 'Total Net VAT'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-extrabold text-violet-700 tabular-nums">
              {currency} {summaryTotals.netVat.toFixed(2)}
            </p>
          </div>
        </div>
      )}

      {filteredMonths.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-12 text-center text-sm text-slate-500 shadow-sm">
          {isRtl ? 'لا توجد بيانات مالية شهرية في هذه الفترة.' : 'No monthly financial data for this period.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredMonths.map((row) => {
            const netVat = row.taxCollected - row.taxRefunded;
            return (
              <article
                key={row.month}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-blue-300 hover:shadow-md"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900">
                        {formatMonthLabel(row.month, isRtl)}
                      </h3>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {row.transactions} {isRtl ? 'فاتورة' : row.transactions === 1 ? 'invoice' : 'invoices'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDetailTab('DAILY');
                        onSelectMonth(row.month);
                      }}
                      className="rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 transition hover:bg-blue-100"
                    >
                      {isRtl ? 'التفاصيل' : 'Details'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3">
                    <div>
                      <p className="text-[10px] font-medium text-slate-500">
                        {isRtl ? 'صافي المبيعات' : 'Net Sales'}
                      </p>
                      <p className="mt-0.5 font-mono text-sm font-extrabold text-emerald-700 tabular-nums">
                        {currency} {row.netSales.toFixed(2)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-medium text-slate-500">
                        {isRtl ? 'الرصيد الافتتاحي' : 'Opening Bal.'}
                      </p>
                      <p className="mt-0.5 font-mono text-sm font-bold text-slate-800 tabular-nums">
                        {currency} {row.openingBalance.toFixed(2)}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                    <div>
                      <p className="text-[10px] font-medium text-slate-400">
                        {isRtl ? 'إجمالي المبيعات' : 'Gross Sales'}
                      </p>
                      <p className="font-mono font-semibold text-slate-800 tabular-nums">
                        {currency} {row.sales.toFixed(2)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-medium text-slate-400">
                        {isRtl ? 'المرتجعات' : 'Returns'}
                      </p>
                      <p className="font-mono font-semibold text-rose-700 tabular-nums">
                        {currency} {row.returns.toFixed(2)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-medium text-slate-400">
                        {isRtl ? 'المشتريات' : 'Purchases'}
                      </p>
                      <p className="font-mono font-semibold text-slate-800 tabular-nums">
                        {currency} {row.purchases.toFixed(2)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-medium text-slate-400">
                        {isRtl ? 'صافي الضريبة' : 'Net VAT'}
                      </p>
                      <p className="font-mono font-semibold text-violet-700 tabular-nums">
                        {currency} {netVat.toFixed(2)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-medium text-slate-400">
                        {isRtl ? 'النقد الداخل' : 'Cash In (+)'}
                      </p>
                      <p className="font-mono font-semibold text-emerald-700 tabular-nums">
                        +{currency} {row.cashIn.toFixed(2)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-medium text-slate-400">
                        {isRtl ? 'النقد الخارج' : 'Cash Out (-)'}
                      </p>
                      <p className="font-mono font-semibold text-rose-700 tabular-nums">
                        -{currency} {row.cashOut.toFixed(2)}
                      </p>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
