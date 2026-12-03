import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CreditCard,
  Info,
  ListOrdered,
  ShoppingBag,
  Wallet,
} from 'lucide-react';
import type {
  CashbookEntry,
  PurchaseEntry,
  Sale,
  SalesReturnVoucher,
} from '../../types/pos';
import { getInvoiceDateTime } from '../../utils/dateFilters';
import type { CashMovement, LedgerLine, PaymentBreakdownRow } from './types';

type DailyTxFilter = 'ALL' | 'SALE' | 'RETURN' | 'PURCHASE' | 'CASHBOOK';

interface DailySummarySectionProps {
  currency: string;
  isRtl: boolean;
  selectedDay: string;
  completedSales: Sale[];
  filteredReturns: SalesReturnVoucher[];
  filteredPurchases: PurchaseEntry[];
  filteredCashbookEntries: CashbookEntry[];
  paymentRows: PaymentBreakdownRow[];
  debitRows: LedgerLine[];
  creditRows: LedgerLine[];
  totalDebit: number;
  totalCredit: number;
  openingBalance: number;
  netBalance: number;
  closingBalance: number;
  bankMovements: CashMovement[];
  bankOpeningBalance: number;
  bankClosingBalance: number;
  openingBalanceAppliesToPeriod: boolean;
  salesTaxTotal: number;
  returnedTaxTotal: number;
}

export const DailySummarySection: React.FC<DailySummarySectionProps> = ({
  currency,
  isRtl,
  completedSales,
  filteredReturns,
  filteredPurchases,
  filteredCashbookEntries,
  paymentRows,
  debitRows,
  creditRows,
  totalDebit,
  totalCredit,
  openingBalance,
  netBalance,
  closingBalance,
  bankMovements,
  bankOpeningBalance,
  bankClosingBalance,
  openingBalanceAppliesToPeriod,
  salesTaxTotal,
  returnedTaxTotal,
}) => {
  const [txFilter, setTxFilter] = useState<DailyTxFilter>('ALL');

  const purchaseTotal = filteredPurchases.reduce((sum, p) => sum + p.total, 0);
  const purchasePaid = filteredPurchases.reduce((sum, p) => sum + p.paidAmount, 0);
  const netTax = salesTaxTotal - returnedTaxTotal;
  const bankInTotal = bankMovements
    .filter((m) => m.direction === 'IN')
    .reduce((sum, m) => sum + m.amount, 0);
  const bankOutTotal = bankMovements
    .filter((m) => m.direction === 'OUT')
    .reduce((sum, m) => sum + m.amount, 0);
  const bankNetBalance = bankInTotal - bankOutTotal;

  const allTransactions = useMemo(() => {
    const items: Array<{
      id: string;
      kind: Exclude<DailyTxFilter, 'ALL'>;
      sortTime: string;
      reference: string;
      typeLabel: string;
      badgeClass: string;
      party: string;
      method: string;
      details: string;
      amount: number;
      amountClass: string;
    }> = [];

    for (const sale of completedSales) {
      const dt = getInvoiceDateTime(sale.invoiceDate, sale.createdAt);
      items.push({
        id: `sale-${sale.id}`,
        kind: 'SALE',
        sortTime: dt.toISOString(),
        reference: sale.receiptNumber,
        typeLabel: isRtl ? 'فاتورة بيع' : 'Sale',
        badgeClass: 'bg-emerald-50 text-emerald-700',
        party: sale.customerName || (isRtl ? 'عميل نقدي' : 'Walk-in'),
        method: sale.paymentMethod,
        details: `${sale.items.length} ${isRtl ? 'أصناف' : 'items'} · ${sale.cashierName}`,
        amount: sale.total,
        amountClass: 'text-emerald-700',
      });
    }

    for (const voucher of filteredReturns) {
      items.push({
        id: `ret-${voucher.id}`,
        kind: 'RETURN',
        sortTime: voucher.createdAt,
        reference: voucher.voucherNumber,
        typeLabel: isRtl ? 'مرتجع مبيعات' : 'Return',
        badgeClass: 'bg-rose-50 text-rose-700',
        party: voucher.sourceInvoices.join(', ') || '—',
        method: voucher.paymentMethod,
        details: `${voucher.items.length} ${isRtl ? 'أصناف' : 'items'} · ${voucher.cashierName}`,
        amount: -voucher.refundAmount,
        amountClass: 'text-rose-700',
      });
    }

    for (const purchase of filteredPurchases) {
      items.push({
        id: `pur-${purchase.id}`,
        kind: 'PURCHASE',
        sortTime: purchase.createdAt || `${purchase.receivedDate}T12:00:00`,
        reference: purchase.invoiceNumber,
        typeLabel: isRtl ? 'مشتريات' : 'Purchase',
        badgeClass: 'bg-amber-50 text-amber-800',
        party: purchase.vendorName,
        method: purchase.paymentStatus,
        details: `${purchase.items.length} ${isRtl ? 'أصناف' : 'items'} · ${isRtl ? 'مدفوع' : 'Paid'}: ${currency}${purchase.paidAmount.toFixed(2)}`,
        amount: purchase.total,
        amountClass: 'text-slate-900',
      });
    }

    for (const entry of filteredCashbookEntries) {
      items.push({
        id: `cb-${entry.id}`,
        kind: 'CASHBOOK',
        sortTime: entry.createdAt || `${entry.entryDate}T12:00:00`,
        reference: entry.reference || `#${entry.id}`,
        typeLabel:
          entry.direction === 'IN'
            ? isRtl
              ? 'إيصال نقدي'
              : 'Receipt'
            : isRtl
              ? 'دفعة نقدية'
              : 'Payment',
        badgeClass:
          entry.direction === 'IN'
            ? 'bg-blue-50 text-blue-700'
            : 'bg-purple-50 text-purple-700',
        party: entry.accountName || entry.category,
        method: entry.paymentType || 'CASH',
        details: entry.description || entry.createdBy,
        amount: entry.direction === 'IN' ? entry.amount : -entry.amount,
        amountClass: entry.direction === 'IN' ? 'text-emerald-700' : 'text-rose-700',
      });
    }

    return items.sort((a, b) => b.sortTime.localeCompare(a.sortTime));
  }, [
    completedSales,
    currency,
    filteredCashbookEntries,
    filteredPurchases,
    filteredReturns,
    isRtl,
  ]);

  const visibleTransactions = useMemo(
    () =>
      txFilter === 'ALL'
        ? allTransactions
        : allTransactions.filter((t) => t.kind === txFilter),
    [allTransactions, txFilter]
  );

  const cashSides = [
    {
      key: 'debit',
      title: isRtl ? 'مدين — النقد الداخل' : 'Cash In (Debit)',
      totalLabel: isRtl ? 'إجمالي النقد الداخل' : 'Total Cash In',
      rows: debitRows,
      total: totalDebit,
      icon: ArrowDownLeft,
      headerClass: 'bg-emerald-50/90 text-emerald-900 border-b border-emerald-100',
      iconClass: 'bg-emerald-600 text-white',
      amountClass: 'text-emerald-700',
      footerClass: 'bg-emerald-50/70 text-emerald-900',
    },
    {
      key: 'credit',
      title: isRtl ? 'دائن — النقد الخارج' : 'Cash Out (Credit)',
      totalLabel: isRtl ? 'إجمالي النقد الخارج' : 'Total Cash Out',
      rows: creditRows,
      total: totalCredit,
      icon: ArrowUpRight,
      headerClass: 'bg-rose-50/90 text-rose-900 border-b border-rose-100',
      iconClass: 'bg-rose-600 text-white',
      amountClass: 'text-rose-700',
      footerClass: 'bg-rose-50/70 text-rose-900',
    },
  ];

  const txFilterOptions: Array<{ id: DailyTxFilter; label: string; count: number }> = [
    { id: 'ALL', label: isRtl ? 'الكل' : 'All', count: allTransactions.length },
    { id: 'SALE', label: isRtl ? 'المبيعات' : 'Sales', count: completedSales.length },
    { id: 'RETURN', label: isRtl ? 'المرتجعات' : 'Returns', count: filteredReturns.length },
    { id: 'PURCHASE', label: isRtl ? 'المشتريات' : 'Purchases', count: filteredPurchases.length },
    { id: 'CASHBOOK', label: isRtl ? 'المدفوعات والمقبوضات' : 'Payment & Receipts', count: filteredCashbookEntries.length },
  ];

  return (
    <div className="space-y-4">
      {/* 1. Cash Reconciliation Equation Bar */}
      <section
        aria-label={isRtl ? 'مطابقة الصندوق اليومية' : 'Daily cash reconciliation'}
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2">
          <div className="flex items-center gap-2">
            <Wallet className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
            <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
              {isRtl ? 'ملخص حركة الصندوق النقدي' : 'Cash Drawer Reconciliation'}
            </h3>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
              netBalance > 0
                ? 'bg-emerald-50 text-emerald-700'
                : netBalance < 0
                  ? 'bg-rose-50 text-rose-700'
                  : 'bg-slate-100 text-slate-600'
            }`}
          >
            {isRtl ? 'صافي اليوم:' : 'Day Net:'}{' '}
            {netBalance >= 0 ? '+' : '-'}
            {currency}
            {Math.abs(netBalance).toFixed(2)}
          </span>
        </div>

        <div className="grid grid-cols-2 divide-y divide-slate-100 sm:grid-cols-4 sm:divide-x sm:divide-y-0 rtl:sm:divide-x-reverse">
          <div className="px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">
              {isRtl ? 'الرصيد الافتتاحي' : 'Opening Balance'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900 lg:text-base">
              {currency}
              {openingBalance.toFixed(2)}
            </p>
          </div>
          <div className="px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">
              {isRtl ? '(+) النقد الداخل' : '(+) Cash In'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-emerald-700 lg:text-base">
              +{currency}
              {totalDebit.toFixed(2)}
            </p>
          </div>
          <div className="px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">
              {isRtl ? '(-) النقد الخارج' : '(-) Cash Out'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-rose-700 lg:text-base">
              -{currency}
              {totalCredit.toFixed(2)}
            </p>
          </div>
          <div className="bg-blue-50/40 px-3.5 py-2.5">
            <p className="text-[11px] font-semibold text-blue-700">
              {isRtl ? '(=) الرصيد الختامي' : '(=) Closing Balance'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-blue-800 lg:text-base">
              {currency}
              {closingBalance.toFixed(2)}
            </p>
          </div>
        </div>
      </section>

      {/* 2. Debit & Credit Cash Movements */}
      <section className="grid gap-4 lg:grid-cols-2">
        {cashSides.map((side) => {
          const Icon = side.icon;
          return (
            <div
              key={side.key}
              className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
            >
              <div className={`flex items-center justify-between px-4 py-3 ${side.headerClass}`}>
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-lg ${side.iconClass}`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <h3 className="text-sm font-extrabold tracking-tight">{side.title}</h3>
                </div>
                <span className="rounded-full bg-white/80 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                  {side.rows.length}{' '}
                  {isRtl ? 'بند' : side.rows.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              <div className="flex-1 overflow-x-auto">
                <table
                  className={`w-full border-collapse text-xs ${
                    isRtl ? 'text-right' : 'text-left'
                  }`}
                >
                  <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr className="border-b border-slate-200">
                      <th className="px-4 py-2.5">{isRtl ? 'البيان' : 'Particulars'}</th>
                      <th
                        className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}
                      >
                        {isRtl ? 'المبلغ' : 'Amount'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {side.rows.length > 0 ? (
                      side.rows.map((row, index) => (
                        <tr
                          key={`${row.date}-${row.particulars}-${index}`}
                          className="hover:bg-slate-50/70"
                        >
                          <td className="px-4 py-2.5 font-medium text-slate-700">
                            {row.particulars}
                          </td>
                          <td
                            className={`whitespace-nowrap px-4 py-2.5 font-mono font-bold tabular-nums ${
                              isRtl ? 'text-left' : 'text-right'
                            } ${side.amountClass}`}
                          >
                            {currency}
                            {row.amount.toFixed(2)}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={2}
                          className="px-4 py-8 text-center text-xs text-slate-400"
                        >
                          {isRtl
                            ? 'لا توجد حركات مسجلة لهذا اليوم.'
                            : 'No cash movements recorded for this day.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div
                className={`flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs font-extrabold ${side.footerClass}`}
              >
                <span>{side.totalLabel}</span>
                <span className="font-mono text-sm tabular-nums">
                  {currency}
                  {side.total.toFixed(2)}
                </span>
              </div>
            </div>
          );
        })}
      </section>

      {/* 2b. Bank Account Reconciliation & Transaction Details */}
      <section
        aria-label={isRtl ? 'تفاصيل حركة البنك' : 'Daily bank transactions'}
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2">
          <div className="flex items-center gap-2">
            <Building2 className="h-3.5 w-3.5 text-indigo-700" aria-hidden="true" />
            <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
              {isRtl ? 'تفاصيل حركة البنك والمصارف' : 'Bank Account Summary & Transactions'}
            </h3>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
              bankNetBalance > 0
                ? 'bg-emerald-50 text-emerald-700'
                : bankNetBalance < 0
                  ? 'bg-rose-50 text-rose-700'
                  : 'bg-slate-100 text-slate-600'
            }`}
          >
            {isRtl ? 'صافي البنك:' : 'Bank Net:'}{' '}
            {bankNetBalance >= 0 ? '+' : '-'}
            {currency}
            {Math.abs(bankNetBalance).toFixed(2)}
          </span>
        </div>

        <div className="grid grid-cols-2 divide-y divide-slate-100 border-b border-slate-100 sm:grid-cols-4 sm:divide-x sm:divide-y-0 rtl:sm:divide-x-reverse">
          <div className="px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">
              {isRtl ? 'رصيد البنك الافتتاحي' : 'Bank Opening'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900">
              {currency}
              {bankOpeningBalance.toFixed(2)}
            </p>
          </div>
          <div className="px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">
              {isRtl ? '(+) إيداعات / وارد بنك' : '(+) Bank In'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-emerald-700">
              +{currency}
              {bankInTotal.toFixed(2)}
            </p>
          </div>
          <div className="px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">
              {isRtl ? '(-) سحوبات / مدفوعات بنك' : '(-) Bank Out'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-rose-700">
              -{currency}
              {bankOutTotal.toFixed(2)}
            </p>
          </div>
          <div className="bg-indigo-50/40 px-3.5 py-2.5">
            <p className="text-[11px] font-semibold text-indigo-700">
              {isRtl ? '(=) رصيد البنك الختامي' : '(=) Bank Closing'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-indigo-900">
              {currency}
              {bankClosingBalance.toFixed(2)}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table
            className={`w-full min-w-[600px] border-collapse text-xs ${
              isRtl ? 'text-right' : 'text-left'
            }`}
          >
            <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="px-4 py-2">{isRtl ? 'المرجع' : 'Reference'}</th>
                <th className="px-4 py-2">{isRtl ? 'المصدر' : 'Source'}</th>
                <th className="px-4 py-2">{isRtl ? 'البيان' : 'Particulars'}</th>
                <th className="px-4 py-2">{isRtl ? 'الاتجاه' : 'Type'}</th>
                <th className={`px-4 py-2 ${isRtl ? 'text-left' : 'text-right'}`}>
                  {isRtl ? 'المبلغ' : 'Amount'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bankMovements.length > 0 ? (
                bankMovements.map((m, idx) => (
                  <tr key={`${m.reference}-${idx}`} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-4 py-2 font-mono font-semibold text-slate-700">
                      {m.reference || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-slate-600">{m.source}</td>
                    <td className="px-4 py-2 font-medium text-slate-700">{m.description}</td>
                    <td className="whitespace-nowrap px-4 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          m.direction === 'IN'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {m.direction === 'IN'
                          ? isRtl
                            ? 'وارد (+)'
                            : 'Deposit (+)'
                          : isRtl
                            ? 'صادر (-)'
                            : 'Withdrawal (-)'}
                      </span>
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-2 font-mono font-bold tabular-nums ${
                        isRtl ? 'text-left' : 'text-right'
                      } ${m.direction === 'IN' ? 'text-emerald-700' : 'text-rose-700'}`}
                    >
                      {m.direction === 'IN' ? '+' : '-'}
                      {currency}
                      {m.amount.toFixed(2)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-400">
                    {isRtl
                      ? 'لا توجد حركات بنكية مسجلة في هذا اليوم.'
                      : 'No bank transactions recorded for this day.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Payment Method Breakdown & Daily Operations Snapshot */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-900">
                {isRtl ? 'المبيعات حسب طريقة الدفع' : 'Sales by Payment Method'}
              </h3>
            </div>
            <span className="text-[11px] font-medium text-slate-500">
              {completedSales.length} {isRtl ? 'فاتورة' : 'invoices'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table
              className={`w-full border-collapse text-xs ${
                isRtl ? 'text-right' : 'text-left'
              }`}
            >
              <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <tr className="border-b border-slate-200">
                  <th className="px-4 py-2.5">{isRtl ? 'الطريقة' : 'Method'}</th>
                  <th className="px-4 py-2.5">{isRtl ? 'العدد' : 'Count'}</th>
                  <th className="px-4 py-2.5">{isRtl ? 'الضريبة' : 'VAT'}</th>
                  <th
                    className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}
                  >
                    {isRtl ? 'الإجمالي' : 'Total'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paymentRows.length > 0 ? (
                  paymentRows.map((row) => (
                    <tr key={row.method} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-semibold text-slate-800">
                        {row.method}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">
                        {row.transactions}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                        {currency}
                        {row.tax.toFixed(2)}
                      </td>
                      <td
                        className={`px-4 py-2.5 font-mono font-bold text-slate-900 tabular-nums ${
                          isRtl ? 'text-left' : 'text-right'
                        }`}
                      >
                        {currency}
                        {row.total.toFixed(2)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-8 text-center text-xs text-slate-400"
                    >
                      {isRtl
                        ? 'لا توجد مبيعات في هذا اليوم.'
                        : 'No sales recorded for this day.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
            <ShoppingBag className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <h3 className="text-sm font-bold text-slate-900">
              {isRtl ? 'ملخص المشتريات والضرائب' : 'Purchases, Returns & VAT'}
            </h3>
          </div>
          <dl className="grid grid-cols-2 gap-3 p-4">
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <dt className="text-[11px] font-medium text-slate-500">
                {isRtl ? 'فواتير المشتريات' : 'Purchases'}
              </dt>
              <dd className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                {currency}
                {purchaseTotal.toFixed(2)}
              </dd>
              <dd className="mt-0.5 text-[10px] text-slate-500">
                {filteredPurchases.length}{' '}
                {isRtl ? 'فاتورة' : 'invoices'} ·{' '}
                {isRtl ? 'مدفوع' : 'Paid'}: {currency}
                {purchasePaid.toFixed(2)}
              </dd>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <dt className="text-[11px] font-medium text-slate-500">
                {isRtl ? 'سندات المرتجعات' : 'Return Vouchers'}
              </dt>
              <dd className="mt-1 font-mono text-sm font-bold text-rose-700 tabular-nums">
                {filteredReturns.length}{' '}
                {isRtl ? 'سند' : filteredReturns.length === 1 ? 'voucher' : 'vouchers'}
              </dd>
              <dd className="mt-0.5 text-[10px] text-slate-500">
                {isRtl ? 'ضريبة مستردة' : 'Tax refunded'}: {currency}
                {returnedTaxTotal.toFixed(2)}
              </dd>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <dt className="text-[11px] font-medium text-slate-500">
                {isRtl ? 'ضريبة المبيعات المحصلة' : 'Output VAT Collected'}
              </dt>
              <dd className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                {currency}
                {salesTaxTotal.toFixed(2)}
              </dd>
            </div>

            <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3">
              <dt className="text-[11px] font-semibold text-blue-700">
                {isRtl ? 'صافي الضريبة لليوم' : 'Net VAT for Day'}
              </dt>
              <dd className="mt-1 font-mono text-sm font-extrabold text-blue-800 tabular-nums">
                {currency}
                {netTax.toFixed(2)}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* 4. All Transactions for Selected Day */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <ListOrdered className="h-4 w-4 text-blue-700" aria-hidden="true" />
            <h3 className="text-sm font-bold text-slate-900">
              {isRtl ? 'جميع معاملات اليوم' : 'All Transactions'}
            </h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
              {visibleTransactions.length}
            </span>
          </div>

          <div className="no-print flex flex-wrap items-center gap-1">
            {txFilterOptions.map((opt) => {
              const active = txFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTxFilter(opt.id)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    active
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className="font-mono text-[10px] opacity-80">({opt.count})</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table
            className={`w-full min-w-[720px] border-collapse text-xs ${
              isRtl ? 'text-right' : 'text-left'
            }`}
          >
            <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="px-3.5 py-2.5">{isRtl ? 'المرجع' : 'Reference'}</th>
                <th className="px-3.5 py-2.5">{isRtl ? 'النوع' : 'Type'}</th>
                <th className="px-3.5 py-2.5">{isRtl ? 'الطرف / الحساب' : 'Party / Account'}</th>
                <th className="px-3.5 py-2.5">{isRtl ? 'الدفع / الحالة' : 'Method / Status'}</th>
                <th className="px-3.5 py-2.5">{isRtl ? 'التفاصيل' : 'Details'}</th>
                <th className={`px-3.5 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                  {isRtl ? 'المبلغ' : 'Amount'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleTransactions.length > 0 ? (
                visibleTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/80">
                    <td className="whitespace-nowrap px-3.5 py-2.5 font-mono font-semibold text-slate-800">
                      {tx.reference}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${tx.badgeClass}`}
                      >
                        {tx.typeLabel}
                      </span>
                    </td>
                    <td className="max-w-[200px] truncate px-3.5 py-2.5 font-medium text-slate-700">
                      {tx.party}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-slate-600">
                      {tx.method}
                    </td>
                    <td className="max-w-[240px] truncate px-3.5 py-2.5 text-slate-500">
                      {tx.details}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3.5 py-2.5 font-mono font-bold tabular-nums ${
                        isRtl ? 'text-left' : 'text-right'
                      } ${tx.amountClass}`}
                    >
                      {tx.amount < 0 ? '-' : ''}
                      {currency}
                      {Math.abs(tx.amount).toFixed(2)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-xs text-slate-400">
                    {isRtl
                      ? 'لا توجد معاملات مسجلة في هذا اليوم.'
                      : 'No transactions recorded for this day.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. Subtle Accounting Note */}
      <p className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-600">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
        <span>
          {!openingBalanceAppliesToPeriod &&
            (isRtl
              ? 'لا ينطبق رصيد افتتاحي على هذا التاريخ؛ يتم احتساب الرصيد الافتتاحي والختامي تراكمياً من أول معاملة. '
              : 'No opening balance applies to this date; opening and closing balances are calculated cumulatively from the first transaction date. ')}
          {isRtl
            ? 'تُستبعد المشتريات من حركة الصندوق النقدي لعدم تسجيل توزيعات الدفع هنا، كما تُستبعد مبيعات الدفع المختلط حتى تسجيل مبالغ كل وسيلة.'
            : 'Purchases are excluded from cash drawer totals because payment allocations are not recorded here. Split-tender sales are also excluded until tender amounts are tracked.'}
        </span>
      </p>
    </div>
  );
};
