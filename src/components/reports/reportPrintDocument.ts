import type {
  CashbookEntry,
  PurchaseEntry,
  Sale,
  SalesReturnVoucher,
  StoreSettings,
} from '../../types/pos';
import type { FinancialStatementsBundle } from './financialStatements';
import type { GrossProfitGroupBy, GrossProfitSummary } from './GrossProfitSection';
import {
  movementTypeLabel,
  type LowStockSummary,
  type StockMovementSummary,
  type StockValuationSummary,
} from './InventoryReportsSection';
import { dateKeyFor, formatMonthLabel } from './reportCalculations';
import type {
  CashierBreakdownRow,
  DatewiseActivityRow,
  LedgerLine,
  MonthwiseActivityRow,
  PaymentBreakdownRow,
  ProductBreakdownRow,
  PurchaseVendorRow,
  ReportTab,
  TaxSummaryRow,
} from './types';

export interface PrintDocumentInput {
  activeReport: ReportTab;
  selectedMonth: string | null;
  isRtl: boolean;
  currency: string;
  settings: StoreSettings;
  reportTitle: string;
  reportPeriodLabel: string;
  salesPaymentFilter: string;
  salesCustomerFilter: string;
  purchaseVendorFilter: string;
  completedSales: Sale[];
  filteredDetailedSales: Sale[];
  filteredReturns: SalesReturnVoucher[];
  filteredPurchases: PurchaseEntry[];
  filteredCashbookEntries: CashbookEntry[];
  filteredPurchaseList: PurchaseEntry[];
  purchaseVendorRows: PurchaseVendorRow[];
  salesTotal: number;
  discountsTotal: number;
  salesTaxTotal: number;
  returnsTotal: number;
  returnedTaxTotal: number;
  netSalesTotal: number;
  paymentRows: PaymentBreakdownRow[];
  cashierRows: CashierBreakdownRow[];
  productRows: ProductBreakdownRow[];
  visibleTaxRows: TaxSummaryRow[];
  datewiseRows: DatewiseActivityRow[];
  monthwiseRows: MonthwiseActivityRow[];
  selectedMonthSummary: MonthwiseActivityRow | null;
  selectedMonthDailyActivity: DatewiseActivityRow[];
  debitRows: LedgerLine[];
  creditRows: LedgerLine[];
  totalDebit: number;
  totalCredit: number;
  ledgerOpeningBalance: number;
  ledgerNetBalance: number;
  ledgerClosingBalance: number;
  bankMovements: import('./types').CashMovement[];
  bankOpeningBalance: number;
  bankClosingBalance: number;
  financialStatements: FinancialStatementsBundle;
  stockValuationSummary?: StockValuationSummary;
  lowStockSummary?: LowStockSummary;
  stockMovementSummary?: StockMovementSummary;
  grossProfitSummary?: GrossProfitSummary;
  grossProfitGroupBy?: GrossProfitGroupBy;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtMoney(currency: string, value: number): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}${escapeHtml(currency)}${Math.abs(value || 0).toFixed(2)}`;
}

function renderTable(
  title: string,
  headers: Array<{ label: string; align?: 'left' | 'right' | 'center' }>,
  rows: Array<Array<{ value: string; align?: 'left' | 'right' | 'center'; bold?: boolean }>>,
  totalsRow?: Array<{ value: string; align?: 'left' | 'right' | 'center' }>,
  emptyText = 'No records for this period.'
): string {
  const ths = headers
    .map(
      (h) =>
        `<th class="${h.align === 'right' ? 'num' : h.align === 'center' ? 'ctr' : ''}">${escapeHtml(h.label)}</th>`
    )
    .join('');

  const body =
    rows.length > 0
      ? rows
          .map(
            (row) =>
              `<tr>${row
                .map(
                  (cell) =>
                    `<td class="${cell.align === 'right' ? 'num' : cell.align === 'center' ? 'ctr' : ''}${cell.bold ? ' bold' : ''}">${escapeHtml(cell.value)}</td>`
                )
                .join('')}</tr>`
          )
          .join('')
      : `<tr><td colspan="${headers.length}" class="empty">${escapeHtml(emptyText)}</td></tr>`;

  const tfoot = totalsRow
    ? `<tfoot><tr>${totalsRow
        .map(
          (cell) =>
            `<td class="${cell.align === 'right' ? 'num' : cell.align === 'center' ? 'ctr' : ''}">${escapeHtml(cell.value)}</td>`
        )
        .join('')}</tr></tfoot>`
    : '';

  return `
    <section class="stmt-section">
      <h2 class="section-title">${escapeHtml(title)}</h2>
      <table class="ledger-table">
        <thead><tr>${ths}</tr></thead>
        <tbody>${body}</tbody>
        ${tfoot}
      </table>
    </section>
  `;
}

export function buildFormalReportHtml(input: PrintDocumentInput): {
  html: string;
  landscape: boolean;
} {
  const {
    activeReport,
    selectedMonth,
    isRtl,
    currency,
    settings,
    reportTitle,
    reportPeriodLabel,
    salesPaymentFilter,
    salesCustomerFilter,
    purchaseVendorFilter,
    completedSales,
    filteredDetailedSales,
    filteredReturns,
    filteredPurchases,
    filteredCashbookEntries,
    filteredPurchaseList,
    purchaseVendorRows,
    salesTotal,
    discountsTotal,
    salesTaxTotal,
    returnsTotal,
    returnedTaxTotal,
    netSalesTotal,
    paymentRows,
    cashierRows,
    productRows,
    visibleTaxRows,
    datewiseRows,
    monthwiseRows,
    selectedMonthSummary,
    selectedMonthDailyActivity,
    debitRows,
    creditRows,
    totalDebit,
    totalCredit,
    ledgerOpeningBalance,
    ledgerNetBalance,
    ledgerClosingBalance,
    bankMovements,
    bankOpeningBalance,
    bankClosingBalance,
    financialStatements,
    stockValuationSummary,
    lowStockSummary,
    stockMovementSummary,
    grossProfitSummary,
    grossProfitGroupBy = 'PRODUCT',
  } = input;

  const landscape =
    activeReport === 'DETAILED_SALES' ||
    activeReport === 'PURCHASE_SUMMARY' ||
    activeReport === 'STOCK_VALUATION' ||
    activeReport === 'LOW_STOCK' ||
    (activeReport === 'MONTHWISE_SUMMARY' && !selectedMonth);

  const dir = isRtl ? 'rtl' : 'ltr';
  const generatedAt = new Date().toLocaleString(isRtl ? 'ar-SA' : 'en-GB');
  const emptyText = isRtl ? 'لا توجد سجلات لهذه الفترة.' : 'No records for this period.';

  let bodyHtml = '';

  if (activeReport === 'DAILY_SUMMARY') {
    const purchaseTotal = filteredPurchases.reduce((s, p) => s + p.total, 0);
    const purchasePaid = filteredPurchases.reduce((s, p) => s + p.paidAmount, 0);
    const netTax = salesTaxTotal - returnedTaxTotal;

    const maxLedgerRows = Math.max(debitRows.length, creditRows.length, 1);
    const sideBySideRows = Array.from({ length: maxLedgerRows }, (_, idx) => {
      const d = debitRows[idx];
      const c = creditRows[idx];
      return `
        <tr>
          <td>${d ? escapeHtml(d.particulars) : ''}</td>
          <td class="num">${d ? fmtMoney(currency, d.amount) : ''}</td>
          <td class="divider-col"></td>
          <td>${c ? escapeHtml(c.particulars) : ''}</td>
          <td class="num">${c ? fmtMoney(currency, c.amount) : ''}</td>
        </tr>
      `;
    }).join('');

    bodyHtml = `
      <section class="stmt-section">
        <h2 class="section-title">${isRtl ? 'أولاً: بيان المركز النقدي (حركة الصندوق)' : 'I. Statement of Cash Position'}</h2>
        <table class="ledger-table balance-table">
          <thead>
            <tr>
              <th style="width:33%">${isRtl ? 'مدين — النقد الداخل (المقبوضات)' : 'DEBIT — Cash Inflows (Receipts)'}</th>
              <th class="num" style="width:15%">${isRtl ? 'المبلغ' : 'Amount'}</th>
              <th class="divider-col" style="width:4%"></th>
              <th style="width:33%">${isRtl ? 'دائن — النقد الخارج (المدفوعات)' : 'CREDIT — Cash Outflows (Payments)'}</th>
              <th class="num" style="width:15%">${isRtl ? 'المبلغ' : 'Amount'}</th>
            </tr>
          </thead>
          <tbody>
            <tr class="opening-row">
              <td class="bold">${isRtl ? 'الرصيد النقدي الافتتاحي' : 'Opening Cash Balance'}</td>
              <td class="num bold">${fmtMoney(currency, ledgerOpeningBalance)}</td>
              <td class="divider-col"></td>
              <td></td>
              <td></td>
            </tr>
            ${sideBySideRows}
          </tbody>
          <tfoot>
            <tr>
              <td>${isRtl ? 'إجمالي النقد الداخل' : 'Total Cash Inflows (Debit)'}</td>
              <td class="num">${fmtMoney(currency, totalDebit)}</td>
              <td class="divider-col"></td>
              <td>${isRtl ? 'إجمالي النقد الخارج' : 'Total Cash Outflows (Credit)'}</td>
              <td class="num">${fmtMoney(currency, totalCredit)}</td>
            </tr>
            <tr class="grand-total-row">
              <td>${isRtl ? 'صافي حركة اليوم (+/-)' : 'Net Cash Movement (+/-)'}</td>
              <td class="num">${ledgerNetBalance >= 0 ? '+' : ''}${fmtMoney(currency, ledgerNetBalance)}</td>
              <td class="divider-col"></td>
              <td>${isRtl ? 'الرصيد النقدي الختامي' : 'CLOSING CASH BALANCE'}</td>
              <td class="num double-underline">${fmtMoney(currency, ledgerClosingBalance)}</td>
            </tr>
          </tfoot>
        </table>
      </section>

      <section class="stmt-section two-col">
        <div>
          <h2 class="section-title">${isRtl ? 'ثانياً: ملخص المبيعات والعمليات' : 'II. Trading & Tax Summary'}</h2>
          <table class="ledger-table">
            <thead>
              <tr>
                <th>${isRtl ? 'البند' : 'Particulars'}</th>
                <th class="num">${isRtl ? 'القيمة' : 'Amount'}</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>${isRtl ? `إجمالي المبيعات (${completedSales.length} فاتورة)` : `Gross Sales (${completedSales.length} invoices)`}</td><td class="num">${fmtMoney(currency, salesTotal)}</td></tr>
              <tr><td>${isRtl ? 'الخصومات الممنوحة' : 'Less: Discounts'}</td><td class="num">${fmtMoney(currency, discountsTotal)}</td></tr>
              <tr><td>${isRtl ? `مرتجعات المبيعات (${filteredReturns.length} سند)` : `Less: Sales Returns (${filteredReturns.length} vouchers)`}</td><td class="num">${fmtMoney(currency, returnsTotal)}</td></tr>
              <tr class="subtotal-row"><td class="bold">${isRtl ? 'صافي المبيعات' : 'Net Sales Revenue'}</td><td class="num bold">${fmtMoney(currency, netSalesTotal)}</td></tr>
              <tr><td>${isRtl ? 'ضريبة المبيعات المحصلة' : 'Output VAT Collected'}</td><td class="num">${fmtMoney(currency, salesTaxTotal)}</td></tr>
              <tr><td>${isRtl ? 'ضريبة المرتجعات' : 'Less: VAT Refunded'}</td><td class="num">${fmtMoney(currency, returnedTaxTotal)}</td></tr>
              <tr class="subtotal-row"><td class="bold">${isRtl ? 'صافي الضريبة لليوم' : 'Net VAT Payable'}</td><td class="num bold">${fmtMoney(currency, netTax)}</td></tr>
              <tr><td>${isRtl ? `فواتير المشتريات (${filteredPurchases.length})` : `Purchases Invoiced (${filteredPurchases.length})`}</td><td class="num">${fmtMoney(currency, purchaseTotal)}</td></tr>
              <tr><td>${isRtl ? 'المدفوع للموردين' : 'Purchases Paid'}</td><td class="num">${fmtMoney(currency, purchasePaid)}</td></tr>
            </tbody>
          </table>
        </div>

        <div>
          <h2 class="section-title">${isRtl ? 'ثالثاً: المبيعات حسب طريقة الدفع' : 'III. Sales by Payment Method'}</h2>
          <table class="ledger-table">
            <thead>
              <tr>
                <th>${isRtl ? 'الطريقة' : 'Method'}</th>
                <th class="ctr">${isRtl ? 'الفواتير' : 'Count'}</th>
                <th class="num">${isRtl ? 'الضريبة' : 'VAT'}</th>
                <th class="num">${isRtl ? 'الإجمالي' : 'Total'}</th>
              </tr>
            </thead>
            <tbody>
              ${
                paymentRows.length > 0
                  ? paymentRows
                      .map(
                        (r) =>
                          `<tr><td class="bold">${escapeHtml(r.method)}</td><td class="ctr">${r.transactions}</td><td class="num">${fmtMoney(currency, r.tax)}</td><td class="num bold">${fmtMoney(currency, r.total)}</td></tr>`
                      )
                      .join('')
                  : `<tr><td colspan="4" class="empty">${escapeHtml(emptyText)}</td></tr>`
              }
            </tbody>
            <tfoot>
              <tr>
                <td>${isRtl ? 'الإجمالي' : 'TOTAL'}</td>
                <td class="ctr">${paymentRows.reduce((s, r) => s + r.transactions, 0)}</td>
                <td class="num">${fmtMoney(currency, paymentRows.reduce((s, r) => s + r.tax, 0))}</td>
                <td class="num double-underline">${fmtMoney(currency, paymentRows.reduce((s, r) => s + r.total, 0))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      ${renderTable(
        isRtl ? 'رابعاً: تفاصيل حركة البنك' : 'IV. Bank Account Statement',
        [
          { label: isRtl ? 'المرجع' : 'Reference' },
          { label: isRtl ? 'المصدر' : 'Source' },
          { label: isRtl ? 'البيان' : 'Particulars' },
          { label: isRtl ? 'النوع' : 'Type', align: 'center' },
          { label: isRtl ? 'المبلغ' : 'Amount', align: 'right' },
        ],
        [
          [
            { value: 'OPENING', bold: true },
            { value: isRtl ? 'رصيد' : 'Opening' },
            { value: isRtl ? 'رصيد البنك الافتتاحي' : 'Bank Opening Balance', bold: true },
            { value: '—', align: 'center' },
            { value: fmtMoney(currency, bankOpeningBalance), align: 'right', bold: true },
          ],
          ...bankMovements.map((m) => [
            { value: m.reference || '—', bold: true },
            { value: m.source },
            { value: m.description },
            {
              value:
                m.direction === 'IN'
                  ? isRtl
                    ? 'وارد (+)'
                    : 'Deposit (+)'
                  : isRtl
                    ? 'صادر (-)'
                    : 'Withdrawal (-)',
              align: 'center' as const,
            },
            {
              value: fmtMoney(currency, m.direction === 'IN' ? m.amount : -m.amount),
              align: 'right' as const,
              bold: true,
            },
          ]),
        ],
        [
          { value: '' },
          { value: '' },
          { value: isRtl ? 'رصيد البنك الختامي' : 'BANK CLOSING BALANCE' },
          { value: '' },
          { value: fmtMoney(currency, bankClosingBalance), align: 'right' },
        ],
        emptyText
      )}

      ${renderTable(
        isRtl ? 'خامساً: جميع معاملات اليوم' : 'V. Daily Transactions Register',
        [
          { label: isRtl ? 'المرجع' : 'Reference' },
          { label: isRtl ? 'النوع' : 'Type' },
          { label: isRtl ? 'الطرف / الحساب' : 'Party / Account' },
          { label: isRtl ? 'الدفع / الحالة' : 'Method / Status' },
          { label: isRtl ? 'التفاصيل' : 'Details' },
          { label: isRtl ? 'المبلغ' : 'Amount', align: 'right' },
        ],
        [
          ...completedSales.map((s) => [
            { value: s.receiptNumber, bold: true },
            { value: isRtl ? 'بيع' : 'Sale' },
            { value: s.customerName || (isRtl ? 'عميل نقدي' : 'Walk-in') },
            { value: s.paymentMethod },
            { value: `${s.items.length} ${isRtl ? 'أصناف' : 'items'} · ${s.cashierName}` },
            { value: fmtMoney(currency, s.total), align: 'right' as const, bold: true },
          ]),
          ...filteredReturns.map((v) => [
            { value: v.voucherNumber, bold: true },
            { value: isRtl ? 'مرتجع' : 'Return' },
            { value: v.sourceInvoices.join(', ') || '—' },
            { value: v.paymentMethod },
            { value: `${v.items.length} ${isRtl ? 'أصناف' : 'items'} · ${v.cashierName}` },
            { value: fmtMoney(currency, -v.refundAmount), align: 'right' as const },
          ]),
          ...filteredPurchases.map((p) => [
            { value: p.invoiceNumber, bold: true },
            { value: isRtl ? 'مشتريات' : 'Purchase' },
            { value: p.vendorName },
            { value: p.paymentStatus },
            { value: `${p.items.length} ${isRtl ? 'أصناف' : 'items'}` },
            { value: fmtMoney(currency, p.total), align: 'right' as const },
          ]),
          ...filteredCashbookEntries.map((e) => [
            { value: e.reference || `#${e.id}`, bold: true },
            { value: e.direction === 'IN' ? (isRtl ? 'إيصال' : 'Receipt') : (isRtl ? 'دفعة' : 'Payment') },
            { value: e.accountName || e.category },
            { value: e.paymentType || 'CASH' },
            { value: e.description || e.createdBy },
            { value: fmtMoney(currency, e.direction === 'IN' ? e.amount : -e.amount), align: 'right' as const },
          ]),
        ],
        undefined,
        emptyText
      )}
    `;
  } else if (activeReport === 'DETAILED_SALES') {
    const filterNote = `${isRtl ? 'طريقة الدفع' : 'Payment'}: ${salesPaymentFilter} | ${isRtl ? 'العميل' : 'Customer'}: ${salesCustomerFilter}`;
    bodyHtml = `
      <p class="filter-line">${escapeHtml(filterNote)}</p>
      ${renderTable(
        isRtl ? 'سجل فواتير المبيعات التفصيلي' : 'Detailed Sales Register',
        [
          { label: isRtl ? 'الفاتورة' : 'Invoice' },
          { label: isRtl ? 'التاريخ' : 'Date' },
          { label: isRtl ? 'العميل' : 'Customer' },
          { label: isRtl ? 'الدفع' : 'Payment' },
          { label: isRtl ? 'الكاشير' : 'Cashier' },
          { label: isRtl ? 'المجموع الفرعي' : 'Subtotal', align: 'right' },
          { label: isRtl ? 'الخصم' : 'Discount', align: 'right' },
          { label: isRtl ? 'الضريبة' : 'VAT', align: 'right' },
          { label: isRtl ? 'الإجمالي' : 'Total', align: 'right' },
          { label: isRtl ? 'المدفوع' : 'Tendered', align: 'right' },
        ],
        filteredDetailedSales.map((s) => [
          { value: s.receiptNumber, bold: true },
          { value: s.invoiceDate || dateKeyFor(s.createdAt) },
          { value: s.customerName },
          { value: s.paymentMethod },
          { value: s.cashierName },
          { value: fmtMoney(currency, s.subtotal), align: 'right' },
          { value: fmtMoney(currency, s.discountAmount), align: 'right' },
          { value: fmtMoney(currency, s.taxAmount), align: 'right' },
          { value: fmtMoney(currency, s.total), align: 'right', bold: true },
          { value: fmtMoney(currency, s.amountTendered), align: 'right' },
        ]),
        [
          { value: isRtl ? 'الإجمالي' : 'TOTAL' },
          { value: `${filteredDetailedSales.length}` },
          { value: '' },
          { value: '' },
          { value: '' },
          { value: fmtMoney(currency, filteredDetailedSales.reduce((a, b) => a + b.subtotal, 0)), align: 'right' },
          { value: fmtMoney(currency, filteredDetailedSales.reduce((a, b) => a + b.discountAmount, 0)), align: 'right' },
          { value: fmtMoney(currency, filteredDetailedSales.reduce((a, b) => a + b.taxAmount, 0)), align: 'right' },
          { value: fmtMoney(currency, filteredDetailedSales.reduce((a, b) => a + b.total, 0)), align: 'right' },
          { value: fmtMoney(currency, filteredDetailedSales.reduce((a, b) => a + b.amountTendered, 0)), align: 'right' },
        ],
        emptyText
      )}
    `;
  } else if (activeReport === 'SALES_BREAKDOWN') {
    bodyHtml = `
      ${renderTable(
        isRtl ? 'أولاً: المبيعات حسب طريقة الدفع' : 'I. Sales by Payment Method',
        [
          { label: isRtl ? 'الطريقة' : 'Payment Method' },
          { label: isRtl ? 'المعاملات' : 'Transactions', align: 'center' },
          { label: isRtl ? 'الضريبة' : 'VAT', align: 'right' },
          { label: isRtl ? 'الإجمالي' : 'Total Sales', align: 'right' },
        ],
        paymentRows.map((r) => [
          { value: r.method, bold: true },
          { value: String(r.transactions), align: 'center' },
          { value: fmtMoney(currency, r.tax), align: 'right' },
          { value: fmtMoney(currency, r.total), align: 'right', bold: true },
        ]),
        [
          { value: isRtl ? 'الإجمالي' : 'TOTAL' },
          { value: String(paymentRows.reduce((s, r) => s + r.transactions, 0)), align: 'center' },
          { value: fmtMoney(currency, paymentRows.reduce((s, r) => s + r.tax, 0)), align: 'right' },
          { value: fmtMoney(currency, paymentRows.reduce((s, r) => s + r.total, 0)), align: 'right' },
        ],
        emptyText
      )}
      ${renderTable(
        isRtl ? 'ثانياً: المبيعات حسب الكاشير' : 'II. Sales by Cashier',
        [
          { label: isRtl ? 'الكاشير' : 'Cashier' },
          { label: isRtl ? 'المعاملات' : 'Transactions', align: 'center' },
          { label: isRtl ? 'الضريبة' : 'VAT', align: 'right' },
          { label: isRtl ? 'الإجمالي' : 'Total Sales', align: 'right' },
        ],
        cashierRows.map((r) => [
          { value: r.cashier, bold: true },
          { value: String(r.transactions), align: 'center' },
          { value: fmtMoney(currency, r.tax), align: 'right' },
          { value: fmtMoney(currency, r.total), align: 'right', bold: true },
        ]),
        [
          { value: isRtl ? 'الإجمالي' : 'TOTAL' },
          { value: String(cashierRows.reduce((s, r) => s + r.transactions, 0)), align: 'center' },
          { value: fmtMoney(currency, cashierRows.reduce((s, r) => s + r.tax, 0)), align: 'right' },
          { value: fmtMoney(currency, cashierRows.reduce((s, r) => s + r.total, 0)), align: 'right' },
        ],
        emptyText
      )}
      ${renderTable(
        isRtl ? 'ثالثاً: المبيعات حسب الصنف' : 'III. Sales by Product',
        [
          { label: 'SKU' },
          { label: isRtl ? 'الصنف' : 'Product' },
          { label: isRtl ? 'المباع' : 'Qty Sold', align: 'center' },
          { label: isRtl ? 'المرتجع' : 'Qty Returned', align: 'center' },
          { label: isRtl ? 'إجمالي المبيعات' : 'Gross Sales', align: 'right' },
          { label: isRtl ? 'المرتجعات' : 'Refunds', align: 'right' },
        ],
        productRows.map((r) => [
          { value: r.sku },
          { value: r.product, bold: true },
          { value: String(r.sold), align: 'center' },
          { value: String(r.returned), align: 'center' },
          { value: fmtMoney(currency, r.gross), align: 'right', bold: true },
          { value: fmtMoney(currency, r.refund), align: 'right' },
        ]),
        [
          { value: isRtl ? 'الإجمالي' : 'TOTAL' },
          { value: `${productRows.length}` },
          { value: String(productRows.reduce((s, r) => s + r.sold, 0)), align: 'center' },
          { value: String(productRows.reduce((s, r) => s + r.returned, 0)), align: 'center' },
          { value: fmtMoney(currency, productRows.reduce((s, r) => s + r.gross, 0)), align: 'right' },
          { value: fmtMoney(currency, productRows.reduce((s, r) => s + r.refund, 0)), align: 'right' },
        ],
        emptyText
      )}
    `;
  } else if (activeReport === 'PURCHASE_SUMMARY') {
    bodyHtml = `
      <p class="filter-line">${escapeHtml(`${isRtl ? 'المورد' : 'Vendor'}: ${purchaseVendorFilter}`)}</p>
      ${renderTable(
        isRtl ? 'أولاً: فواتير المشتريات' : 'I. Purchase Invoices Register',
        [
          { label: isRtl ? 'الفاتورة' : 'Invoice' },
          { label: isRtl ? 'التاريخ' : 'Date' },
          { label: isRtl ? 'المورد' : 'Vendor' },
          { label: isRtl ? 'المجموع الفرعي' : 'Subtotal', align: 'right' },
          { label: isRtl ? 'الضريبة' : 'VAT', align: 'right' },
          { label: isRtl ? 'الإجمالي' : 'Total', align: 'right' },
          { label: isRtl ? 'المدفوع' : 'Paid', align: 'right' },
          { label: isRtl ? 'المتبقي' : 'Balance Due', align: 'right' },
          { label: isRtl ? 'الحالة' : 'Status', align: 'center' },
        ],
        filteredPurchaseList.map((p) => [
          { value: p.invoiceNumber, bold: true },
          { value: p.receivedDate || dateKeyFor(p.createdAt) },
          { value: p.vendorName },
          { value: fmtMoney(currency, p.subtotal), align: 'right' },
          { value: fmtMoney(currency, p.taxAmount), align: 'right' },
          { value: fmtMoney(currency, p.total), align: 'right', bold: true },
          { value: fmtMoney(currency, p.paidAmount), align: 'right' },
          { value: fmtMoney(currency, Math.max(0, p.total - p.paidAmount)), align: 'right' },
          { value: p.paymentStatus, align: 'center' },
        ]),
        [
          { value: isRtl ? 'الإجمالي' : 'TOTAL' },
          { value: `${filteredPurchaseList.length}` },
          { value: '' },
          { value: fmtMoney(currency, filteredPurchaseList.reduce((s, p) => s + p.subtotal, 0)), align: 'right' },
          { value: fmtMoney(currency, filteredPurchaseList.reduce((s, p) => s + p.taxAmount, 0)), align: 'right' },
          { value: fmtMoney(currency, filteredPurchaseList.reduce((s, p) => s + p.total, 0)), align: 'right' },
          { value: fmtMoney(currency, filteredPurchaseList.reduce((s, p) => s + p.paidAmount, 0)), align: 'right' },
          { value: fmtMoney(currency, filteredPurchaseList.reduce((s, p) => s + Math.max(0, p.total - p.paidAmount), 0)), align: 'right' },
          { value: '' },
        ],
        emptyText
      )}
      ${renderTable(
        isRtl ? 'ثانياً: ملخص الموردين' : 'II. Vendor Payables Summary',
        [
          { label: isRtl ? 'المورد' : 'Vendor' },
          { label: isRtl ? 'الفواتير' : 'Invoices', align: 'center' },
          { label: isRtl ? 'المجموع الفرعي' : 'Subtotal', align: 'right' },
          { label: isRtl ? 'الضريبة' : 'VAT', align: 'right' },
          { label: isRtl ? 'الإجمالي' : 'Total', align: 'right' },
          { label: isRtl ? 'المدفوع' : 'Paid', align: 'right' },
          { label: isRtl ? 'المتبقي' : 'Balance Due', align: 'right' },
        ],
        purchaseVendorRows.map((r) => [
          { value: r.vendor, bold: true },
          { value: String(r.invoices), align: 'center' },
          { value: fmtMoney(currency, r.subtotal), align: 'right' },
          { value: fmtMoney(currency, r.tax), align: 'right' },
          { value: fmtMoney(currency, r.total), align: 'right', bold: true },
          { value: fmtMoney(currency, r.paid), align: 'right' },
          { value: fmtMoney(currency, r.balanceDue), align: 'right', bold: true },
        ]),
        [
          { value: isRtl ? 'الإجمالي' : 'TOTAL' },
          { value: String(purchaseVendorRows.reduce((s, r) => s + r.invoices, 0)), align: 'center' },
          { value: fmtMoney(currency, purchaseVendorRows.reduce((s, r) => s + r.subtotal, 0)), align: 'right' },
          { value: fmtMoney(currency, purchaseVendorRows.reduce((s, r) => s + r.tax, 0)), align: 'right' },
          { value: fmtMoney(currency, purchaseVendorRows.reduce((s, r) => s + r.total, 0)), align: 'right' },
          { value: fmtMoney(currency, purchaseVendorRows.reduce((s, r) => s + r.paid, 0)), align: 'right' },
          { value: fmtMoney(currency, purchaseVendorRows.reduce((s, r) => s + r.balanceDue, 0)), align: 'right' },
        ],
        emptyText
      )}
    `;
  } else if (activeReport === 'MONTHWISE_SUMMARY' && selectedMonth && selectedMonthSummary) {
    bodyHtml = `
      ${renderTable(
        `${isRtl ? 'ملخص شهر' : 'Monthly Position'}: ${formatMonthLabel(selectedMonth, isRtl)}`,
        [
          { label: isRtl ? 'البند' : 'Particulars' },
          { label: isRtl ? 'المبلغ' : 'Amount', align: 'right' },
        ],
        [
          [{ value: isRtl ? 'الرصيد الافتتاحي' : 'Opening Cash Balance' }, { value: fmtMoney(currency, selectedMonthSummary.openingBalance), align: 'right' }],
          [{ value: isRtl ? `إجمالي المبيعات (${selectedMonthSummary.transactions})` : `Gross Sales (${selectedMonthSummary.transactions})` }, { value: fmtMoney(currency, selectedMonthSummary.sales), align: 'right' }],
          [{ value: isRtl ? 'المرتجعات' : 'Sales Returns' }, { value: fmtMoney(currency, selectedMonthSummary.returns), align: 'right' }],
          [{ value: isRtl ? 'صافي المبيعات' : 'Net Sales', bold: true }, { value: fmtMoney(currency, selectedMonthSummary.netSales), align: 'right', bold: true }],
          [{ value: isRtl ? 'المشتريات' : 'Purchases' }, { value: fmtMoney(currency, selectedMonthSummary.purchases), align: 'right' }],
          [{ value: isRtl ? 'النقد الداخل' : 'Cash In' }, { value: fmtMoney(currency, selectedMonthSummary.cashIn), align: 'right' }],
          [{ value: isRtl ? 'النقد الخارج' : 'Cash Out' }, { value: fmtMoney(currency, selectedMonthSummary.cashOut), align: 'right' }],
          [{ value: isRtl ? 'صافي الضريبة' : 'Net VAT', bold: true }, { value: fmtMoney(currency, selectedMonthSummary.taxCollected - selectedMonthSummary.taxRefunded), align: 'right', bold: true }],
        ]
      )}
      ${renderTable(
        isRtl ? 'النشاط اليومي للشهر' : 'Daily Activity Breakdown',
        [
          { label: isRtl ? 'التاريخ' : 'Date' },
          { label: isRtl ? 'المبيعات' : 'Sales', align: 'right' },
          { label: isRtl ? 'المرتجعات' : 'Returns', align: 'right' },
          { label: isRtl ? 'صافي المبيعات' : 'Net Sales', align: 'right' },
          { label: isRtl ? 'المشتريات' : 'Purchases', align: 'right' },
          { label: isRtl ? 'النقد الداخل' : 'Cash In', align: 'right' },
          { label: isRtl ? 'النقد الخارج' : 'Cash Out', align: 'right' },
        ],
        selectedMonthDailyActivity.map((r) => [
          { value: r.date, bold: true },
          { value: fmtMoney(currency, r.sales), align: 'right' },
          { value: fmtMoney(currency, r.returns), align: 'right' },
          { value: fmtMoney(currency, r.netSales), align: 'right', bold: true },
          { value: fmtMoney(currency, r.purchases), align: 'right' },
          { value: fmtMoney(currency, r.cashIn), align: 'right' },
          { value: fmtMoney(currency, r.cashOut), align: 'right' },
        ]),
        undefined,
        emptyText
      )}
    `;
  } else if (activeReport === 'MONTHWISE_SUMMARY') {
    bodyHtml = renderTable(
      isRtl ? 'بيان الملخص الشهري' : 'Monthly Financial Summary Statement',
      [
        { label: isRtl ? 'الشهر' : 'Month' },
        { label: isRtl ? 'الرصيد الافتتاحي' : 'Opening Bal.', align: 'right' },
        { label: isRtl ? 'الفواتير' : 'Inv', align: 'center' },
        { label: isRtl ? 'المبيعات' : 'Sales', align: 'right' },
        { label: isRtl ? 'المرتجعات' : 'Returns', align: 'right' },
        { label: isRtl ? 'صافي المبيعات' : 'Net Sales', align: 'right' },
        { label: isRtl ? 'المشتريات' : 'Purchases', align: 'right' },
        { label: isRtl ? 'صافي الضريبة' : 'Net VAT', align: 'right' },
      ],
      monthwiseRows.map((r) => [
        { value: formatMonthLabel(r.month, isRtl), bold: true },
        { value: fmtMoney(currency, r.openingBalance), align: 'right' },
        { value: String(r.transactions), align: 'center' },
        { value: fmtMoney(currency, r.sales), align: 'right' },
        { value: fmtMoney(currency, r.returns), align: 'right' },
        { value: fmtMoney(currency, r.netSales), align: 'right', bold: true },
        { value: fmtMoney(currency, r.purchases), align: 'right' },
        { value: fmtMoney(currency, r.taxCollected - r.taxRefunded), align: 'right' },
      ]),
      [
        { value: isRtl ? 'الإجمالي' : 'TOTAL' },
        { value: '' },
        { value: String(monthwiseRows.reduce((s, r) => s + r.transactions, 0)), align: 'center' },
        { value: fmtMoney(currency, monthwiseRows.reduce((s, r) => s + r.sales, 0)), align: 'right' },
        { value: fmtMoney(currency, monthwiseRows.reduce((s, r) => s + r.returns, 0)), align: 'right' },
        { value: fmtMoney(currency, monthwiseRows.reduce((s, r) => s + r.netSales, 0)), align: 'right' },
        { value: fmtMoney(currency, monthwiseRows.reduce((s, r) => s + r.purchases, 0)), align: 'right' },
        { value: fmtMoney(currency, monthwiseRows.reduce((s, r) => s + (r.taxCollected - r.taxRefunded), 0)), align: 'right' },
      ],
      emptyText
    );
  } else if (activeReport === 'TAX') {
    bodyHtml = `
      ${renderTable(
        isRtl ? 'ملخص الضريبة' : 'VAT Summary',
        [
          { label: isRtl ? 'البند' : 'Particulars' },
          { label: isRtl ? 'المبلغ' : 'Amount', align: 'right' },
        ],
        [
          [{ value: isRtl ? 'ضريبة المبيعات المحصلة' : 'Output VAT Collected' }, { value: fmtMoney(currency, salesTaxTotal), align: 'right' }],
          [{ value: isRtl ? 'ضريبة المرتجعات' : 'Less: VAT Refunded' }, { value: fmtMoney(currency, returnedTaxTotal), align: 'right' }],
          [{ value: isRtl ? 'صافي الضريبة المستحقة' : 'Net VAT Payable', bold: true }, { value: fmtMoney(currency, salesTaxTotal - returnedTaxTotal), align: 'right', bold: true }],
        ]
      )}
      ${renderTable(
        isRtl ? 'تفصيل الضريبة اليومي' : 'Daily VAT Breakdown',
        [
          { label: isRtl ? 'التاريخ' : 'Date' },
          { label: isRtl ? 'ضريبة محصلة' : 'Tax Collected', align: 'right' },
          { label: isRtl ? 'ضريبة مستردة' : 'Tax Refunded', align: 'right' },
          { label: isRtl ? 'صافي الضريبة' : 'Net Tax', align: 'right' },
        ],
        visibleTaxRows.map((r) => [
          { value: r.date, bold: true },
          { value: fmtMoney(currency, r.collected), align: 'right' },
          { value: fmtMoney(currency, r.refunded), align: 'right' },
          { value: fmtMoney(currency, r.net), align: 'right', bold: true },
        ]),
        [
          { value: isRtl ? 'الإجمالي' : 'TOTAL' },
          { value: fmtMoney(currency, visibleTaxRows.reduce((s, r) => s + r.collected, 0)), align: 'right' },
          { value: fmtMoney(currency, visibleTaxRows.reduce((s, r) => s + r.refunded, 0)), align: 'right' },
          { value: fmtMoney(currency, visibleTaxRows.reduce((s, r) => s + r.net, 0)), align: 'right' },
        ],
        emptyText
      )}
    `;
  } else if (activeReport === 'TRIAL_BALANCE') {
    const tb = financialStatements.trialBalance;
    bodyHtml = renderTable(
      isRtl ? 'ميزان المراجعة' : 'Trial Balance',
      [
        { label: isRtl ? 'الرمز' : 'Code' },
        { label: isRtl ? 'الحساب' : 'Account' },
        { label: isRtl ? 'التصنيف' : 'Category' },
        { label: isRtl ? 'مدين (Dr)' : 'Debit (Dr)', align: 'right' },
        { label: isRtl ? 'دائن (Cr)' : 'Credit (Cr)', align: 'right' },
      ],
      tb.rows.map((r) => [
        { value: r.code },
        { value: isRtl ? r.accountAr : r.account, bold: true },
        { value: isRtl ? r.groupAr : r.group },
        { value: r.debit > 0 ? fmtMoney(currency, r.debit) : '—', align: 'right' },
        { value: r.credit > 0 ? fmtMoney(currency, r.credit) : '—', align: 'right' },
      ]),
      [
        { value: '' },
        { value: isRtl ? 'الإجمالي' : 'TOTAL' },
        { value: tb.isBalanced ? (isRtl ? 'متوازن' : 'Balanced') : '' },
        { value: fmtMoney(currency, tb.totalDebit), align: 'right' },
        { value: fmtMoney(currency, tb.totalCredit), align: 'right' },
      ],
      emptyText
    );
  } else if (activeReport === 'PROFIT_AND_LOSS') {
    const pl = financialStatements.profitAndLoss;
    const rows: Array<Array<{ value: string; align?: 'left' | 'right' | 'center'; bold?: boolean }>> = [
      [{ value: isRtl ? 'إجمالي المبيعات (بدون ضريبة)' : 'Gross Sales (excl. VAT)' }, { value: fmtMoney(currency, pl.grossSales), align: 'right' }],
      [{ value: isRtl ? '(-) الخصومات الممنوحة' : 'Less: Discounts Allowed' }, { value: `(${fmtMoney(currency, pl.discounts)})`, align: 'right' }],
      [{ value: isRtl ? '(-) مرتجعات المبيعات (بدون ضريبة)' : 'Less: Sales Returns (excl. VAT)' }, { value: `(${fmtMoney(currency, pl.salesReturns)})`, align: 'right' }],
      [{ value: isRtl ? 'صافي إيرادات المبيعات' : 'Net Sales Revenue', bold: true }, { value: fmtMoney(currency, pl.netSales), align: 'right', bold: true }],
      [{ value: isRtl ? '(-) تكلفة البضاعة المباعة' : 'Less: Cost of Goods Sold (COGS)' }, { value: `(${fmtMoney(currency, pl.cogs)})`, align: 'right' }],
      [{ value: `${isRtl ? 'إجمالي الربح' : 'GROSS PROFIT'} (${pl.grossMarginPct.toFixed(1)}%)`, bold: true }, { value: fmtMoney(currency, pl.grossProfit), align: 'right', bold: true }],
      ...pl.otherIncome.map((i) => [
        { value: `${isRtl ? '(+) إيرادات أخرى:' : 'Add: Other Income —'} ${i.account}` },
        { value: fmtMoney(currency, i.amount), align: 'right' as const },
      ]),
      ...pl.operatingExpenses.map((e) => [
        { value: `${isRtl ? '(-) مصروف:' : 'Less: Operating Expense —'} ${e.account}` },
        { value: `(${fmtMoney(currency, e.amount)})`, align: 'right' as const },
      ]),
      [{ value: isRtl ? 'إجمالي المصروفات التشغيلية' : 'Total Operating Expenses', bold: true }, { value: `(${fmtMoney(currency, pl.totalOperatingExpenses)})`, align: 'right', bold: true }],
    ];
    bodyHtml = renderTable(
      isRtl ? 'قائمة الدخل (الأرباح والخسائر)' : 'Profit & Loss Account (Income Statement)',
      [
        { label: isRtl ? 'البيان' : 'Particulars' },
        { label: isRtl ? 'المبلغ' : 'Amount', align: 'right' },
      ],
      rows,
      [
        { value: `${pl.netProfit >= 0 ? (isRtl ? 'صافي الربح' : 'NET PROFIT') : (isRtl ? 'صافي الخسارة' : 'NET LOSS')} (${pl.netMarginPct.toFixed(1)}%)` },
        { value: fmtMoney(currency, pl.netProfit), align: 'right' },
      ],
      emptyText
    );
  } else if (activeReport === 'BALANCE_SHEET') {
    const bs = financialStatements.balanceSheet;
    bodyHtml = `
      <p class="filter-line">${escapeHtml(`${isRtl ? 'كما في تاريخ:' : 'Statement of Financial Position as of'} ${bs.asOfDate}`)}</p>
      <section class="stmt-section two-col">
        <div>
          ${renderTable(
            isRtl ? 'الأصول (الموجودات)' : 'ASSETS',
            [
              { label: isRtl ? 'الأصل' : 'Asset Account' },
              { label: isRtl ? 'المبلغ' : 'Amount', align: 'right' },
            ],
            bs.assets.map((a) => [
              { value: isRtl ? a.labelAr : a.label, bold: true },
              { value: fmtMoney(currency, a.amount), align: 'right', bold: true },
            ]),
            [
              { value: isRtl ? 'إجمالي الأصول' : 'TOTAL ASSETS' },
              { value: fmtMoney(currency, bs.totalAssets), align: 'right' },
            ],
            emptyText
          )}
        </div>
        <div>
          ${renderTable(
            isRtl ? 'الالتزامات وحقوق الملكية' : "LIABILITIES & OWNER'S EQUITY",
            [
              { label: isRtl ? 'الحساب' : 'Account' },
              { label: isRtl ? 'المبلغ' : 'Amount', align: 'right' },
            ],
            [
              ...bs.liabilities.map((l) => [
                { value: isRtl ? l.labelAr : l.label },
                { value: fmtMoney(currency, l.amount), align: 'right' as const },
              ]),
              [
                { value: isRtl ? 'إجمالي الالتزامات' : 'Total Liabilities', bold: true },
                { value: fmtMoney(currency, bs.totalLiabilities), align: 'right' as const, bold: true },
              ],
              ...bs.equity.map((e) => [
                { value: isRtl ? e.labelAr : e.label },
                { value: fmtMoney(currency, e.amount), align: 'right' as const },
              ]),
              [
                { value: isRtl ? 'إجمالي حقوق الملكية' : 'Total Equity', bold: true },
                { value: fmtMoney(currency, bs.totalEquity), align: 'right' as const, bold: true },
              ],
            ],
            [
              { value: isRtl ? 'إجمالي الالتزامات وحقوق الملكية' : 'TOTAL LIABILITIES & EQUITY' },
              { value: fmtMoney(currency, bs.totalLiabilitiesAndEquity), align: 'right' },
            ],
            emptyText
          )}
        </div>
      </section>
    `;
  } else if (activeReport === 'STOCK_VALUATION' && stockValuationSummary) {
    const s = stockValuationSummary;
    bodyHtml = renderTable(
      isRtl ? 'تقييم المخزون والكميات المتوفرة' : 'Stock Valuation & On-Hand Inventory',
      [
        { label: isRtl ? 'الرمز' : 'SKU' },
        { label: isRtl ? 'الصنف' : 'Product' },
        { label: isRtl ? 'التصنيف' : 'Category' },
        { label: isRtl ? 'الكمية' : 'Stock Qty', align: 'right' },
        { label: isRtl ? 'التكلفة' : 'Unit Cost', align: 'right' },
        { label: isRtl ? 'سعر البيع' : 'Retail Price', align: 'right' },
        { label: isRtl ? 'قيمة التكلفة' : 'Cost Value', align: 'right' },
        { label: isRtl ? 'قيمة البيع' : 'Retail Value', align: 'right' },
        { label: isRtl ? 'الهامش المتوقع' : 'Est. Margin', align: 'right' },
      ],
      s.rows.map((r) => [
        { value: r.sku || '—' },
        { value: isRtl && r.nameAr ? r.nameAr : r.name, bold: true },
        { value: r.category },
        { value: `${Number.isInteger(r.stockQty) ? r.stockQty : r.stockQty.toFixed(2)} ${r.unit}`, align: 'right' },
        { value: fmtMoney(currency, r.unitCost), align: 'right' },
        { value: fmtMoney(currency, r.retailPrice), align: 'right' },
        { value: fmtMoney(currency, r.costValue), align: 'right', bold: true },
        { value: fmtMoney(currency, r.retailValue), align: 'right' },
        { value: `${fmtMoney(currency, r.potentialMargin)} (${r.marginPct.toFixed(1)}%)`, align: 'right' },
      ]),
      [
        { value: isRtl ? 'الإجمالي' : 'TOTAL' },
        { value: `${s.totalSkus} ${isRtl ? 'صنف' : 'SKUs'}` },
        { value: '' },
        { value: Number.isInteger(s.totalUnits) ? String(s.totalUnits) : s.totalUnits.toFixed(2), align: 'right' },
        { value: '' },
        { value: '' },
        { value: fmtMoney(currency, s.totalCostValue), align: 'right' },
        { value: fmtMoney(currency, s.totalRetailValue), align: 'right' },
        { value: fmtMoney(currency, s.totalPotentialMargin), align: 'right' },
      ],
      emptyText
    );
  } else if (activeReport === 'LOW_STOCK' && lowStockSummary) {
    const s = lowStockSummary;
    bodyHtml = renderTable(
      isRtl ? 'تقرير المخزون المنخفض وإعادة الطلب' : 'Low Stock & Reorder Report',
      [
        { label: isRtl ? 'الحالة' : 'Status', align: 'center' },
        { label: isRtl ? 'الرمز' : 'SKU' },
        { label: isRtl ? 'الصنف' : 'Product' },
        { label: isRtl ? 'التصنيف' : 'Category' },
        { label: isRtl ? 'المخزون' : 'Stock', align: 'right' },
        { label: isRtl ? 'حد الطلب' : 'Reorder Lvl', align: 'right' },
        { label: isRtl ? 'المقترح' : 'Suggested Qty', align: 'right' },
        { label: isRtl ? 'آخر مورد' : 'Last Supplier' },
        { label: isRtl ? 'التكلفة التقديرية' : 'Est. Cost', align: 'right' },
      ],
      s.rows.map((r) => [
        { value: r.status === 'OUT' ? (isRtl ? 'نفد' : 'OUT') : (isRtl ? 'منخفض' : 'LOW'), align: 'center', bold: true },
        { value: r.sku || '—' },
        { value: isRtl && r.nameAr ? r.nameAr : r.name, bold: true },
        { value: r.category },
        { value: `${r.stockQty} ${r.unit}`, align: 'right' },
        { value: `${r.reorderLevel} ${r.unit}`, align: 'right' },
        { value: `${r.suggestedReorderQty} ${r.unit}`, align: 'right', bold: true },
        { value: r.lastSupplier },
        { value: fmtMoney(currency, r.estimatedReorderCost), align: 'right', bold: true },
      ]),
      [
        { value: isRtl ? 'الإجمالي' : 'TOTAL' },
        { value: '' },
        { value: `${s.rows.length} ${isRtl ? 'صنف' : 'items'}` },
        { value: '' },
        { value: '' },
        { value: '' },
        { value: String(s.totalSuggestedQty), align: 'right' },
        { value: '' },
        { value: fmtMoney(currency, s.totalEstimatedCost), align: 'right' },
      ],
      emptyText
    );
  } else if (activeReport === 'STOCK_MOVEMENT' && stockMovementSummary) {
    const s = stockMovementSummary;
    const unit = s.product?.unit || 'pcs';
    const prodLabel = s.product
      ? `${s.product.sku ? `[${s.product.sku}] ` : ''}${isRtl && s.product.nameAr ? s.product.nameAr : s.product.name}`
      : isRtl
        ? 'لم يتم اختيار صنف'
        : 'No product selected';
    bodyHtml = `
      <p class="filter-line">
        <strong>${isRtl ? 'الصنف:' : 'Product:'}</strong> ${escapeHtml(prodLabel)}
        &nbsp;·&nbsp;
        <strong>${isRtl ? 'الرصيد الافتتاحي:' : 'Opening:'}</strong> ${s.openingQty} ${escapeHtml(unit)}
        &nbsp;·&nbsp;
        <strong>${isRtl ? 'الرصيد الختامي:' : 'Closing:'}</strong> ${s.closingQty} ${escapeHtml(unit)}
      </p>
      ${renderTable(
        isRtl ? 'بطاقة حركة الصنف' : 'Item Stock Card / Bin Card',
        [
          { label: isRtl ? 'التاريخ' : 'Date' },
          { label: isRtl ? 'النوع' : 'Type' },
          { label: isRtl ? 'رقم المستند' : 'Document #' },
          { label: isRtl ? 'الطرف / البيان' : 'Party / Reference' },
          { label: isRtl ? 'وارد (+)' : 'Qty In', align: 'right' },
          { label: isRtl ? 'صادر (-)' : 'Qty Out', align: 'right' },
          { label: isRtl ? 'الرصيد' : 'Balance', align: 'right' },
        ],
        s.rows.map((r) => [
          { value: r.date },
          { value: movementTypeLabel(r.type, isRtl), bold: true },
          { value: r.documentNumber },
          { value: r.party },
          { value: r.qtyIn > 0 ? `+${r.qtyIn}` : '—', align: 'right' },
          { value: r.qtyOut > 0 ? `-${r.qtyOut}` : '—', align: 'right' },
          { value: `${r.runningBalance} ${unit}`, align: 'right', bold: true },
        ]),
        [
          { value: isRtl ? 'الإجمالي' : 'TOTAL' },
          { value: '' },
          { value: '' },
          { value: '' },
          { value: `+${s.totalIn}`, align: 'right' },
          { value: `-${s.totalOut}`, align: 'right' },
          { value: `${s.closingQty} ${unit}`, align: 'right' },
        ],
        emptyText
      )}
    `;
  } else if (activeReport === 'GROSS_PROFIT_MARGIN' && grossProfitSummary) {
    const s = grossProfitSummary;
    const groupLabel =
      grossProfitGroupBy === 'CATEGORY'
        ? isRtl
          ? 'التصنيف'
          : 'Category'
        : grossProfitGroupBy === 'BRAND'
          ? isRtl
            ? 'العلامة'
            : 'Brand'
          : isRtl
            ? 'الصنف'
            : 'Product';
    bodyHtml = renderTable(
      isRtl ? 'تحليل مجمل الربح والهامش' : 'Gross Profit & Margin Analysis',
      [
        { label: groupLabel },
        ...(grossProfitGroupBy === 'PRODUCT' ? [{ label: isRtl ? 'الرمز' : 'SKU' }] : []),
        { label: isRtl ? 'الكمية' : 'Net Qty', align: 'right' },
        { label: isRtl ? 'صافي المبيعات' : 'Net Sales (Excl. VAT)', align: 'right' },
        { label: isRtl ? 'التكلفة (COGS)' : 'COGS', align: 'right' },
        { label: isRtl ? 'مجمل الربح' : 'Gross Profit', align: 'right' },
        { label: isRtl ? 'الهامش %' : 'Margin %', align: 'right' },
      ],
      s.rows.map((r) => [
        { value: r.label, bold: true },
        ...(grossProfitGroupBy === 'PRODUCT' ? [{ value: r.secondaryLabel || '—' }] : []),
        { value: Number.isInteger(r.netQty) ? String(r.netQty) : r.netQty.toFixed(2), align: 'right' },
        { value: fmtMoney(currency, r.netSales), align: 'right' },
        { value: fmtMoney(currency, r.cogs), align: 'right' },
        { value: fmtMoney(currency, r.grossProfit), align: 'right', bold: true },
        { value: `${r.marginPct.toFixed(1)}%`, align: 'right' },
      ]),
      [
        { value: isRtl ? 'الإجمالي' : 'TOTAL' },
        ...(grossProfitGroupBy === 'PRODUCT' ? [{ value: '' }] : []),
        { value: Number.isInteger(s.totalNetQty) ? String(s.totalNetQty) : s.totalNetQty.toFixed(2), align: 'right' },
        { value: fmtMoney(currency, s.totalNetSales), align: 'right' },
        { value: fmtMoney(currency, s.totalCogs), align: 'right' },
        { value: fmtMoney(currency, s.totalGrossProfit), align: 'right' },
        { value: `${s.overallMarginPct.toFixed(1)}%`, align: 'right' },
      ],
      emptyText
    );
  }

  const signatureBlock =
    activeReport === 'DAILY_SUMMARY'
      ? `
        <div class="signatures">
          <div class="sig-box"><span>${isRtl ? 'أعد بواسطة (الكاشير)' : 'Prepared By (Cashier)'}</span></div>
          <div class="sig-box"><span>${isRtl ? 'روجع بواسطة (المحاسب)' : 'Reviewed By (Accountant)'}</span></div>
          <div class="sig-box"><span>${isRtl ? 'اعتماد الإدارة' : 'Manager Approval'}</span></div>
        </div>
      `
      : '';

  const html = `<!DOCTYPE html>
<html lang="${isRtl ? 'ar' : 'en'}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(reportTitle)}</title>
  <style>
    @page {
      size: A4 ${landscape ? 'landscape' : 'portrait'};
      margin: 14mm 12mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: "Segoe UI", Tahoma, Arial, sans-serif;
      font-size: 10.5px;
      line-height: 1.45;
    }
    .letterhead {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 10px;
      margin-bottom: 14px;
    }
    .lh-left {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .lh-logo {
      width: 48px;
      height: 48px;
      object-fit: contain;
      border: 1px solid #cbd5e1;
      padding: 2px;
    }
    .company-name {
      font-size: 15px;
      font-weight: 800;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      margin: 0;
    }
    .company-sub {
      font-size: 10px;
      color: #475569;
      margin: 2px 0 0;
    }
    .report-title {
      font-size: 17px;
      font-weight: 800;
      margin: 6px 0 2px;
      color: #0f172a;
    }
    .period-line {
      font-size: 11px;
      font-weight: 600;
      color: #1e293b;
      margin: 0;
    }
    .lh-right {
      text-align: ${isRtl ? 'left' : 'right'};
      font-size: 9.5px;
      color: #475569;
    }
    .lh-right p { margin: 1px 0; }
    .filter-line {
      font-size: 10px;
      color: #334155;
      margin: 0 0 10px;
      padding: 4px 8px;
      background: #f8fafc;
      border-inline-start: 3px solid #0f172a;
    }
    .stmt-section {
      margin-bottom: 16px;
      break-inside: avoid;
    }
    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
    }
    .section-title {
      font-size: 11.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #0f172a;
      border-bottom: 1px solid #0f172a;
      padding-bottom: 4px;
      margin: 0 0 6px;
    }
    .ledger-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.5px;
    }
    .ledger-table thead { display: table-header-group; }
    .ledger-table th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
      text-align: ${isRtl ? 'right' : 'left'};
      padding: 6px 7px;
      border-top: 1px solid #0f172a;
      border-bottom: 1px solid #0f172a;
      white-space: nowrap;
    }
    .ledger-table td {
      padding: 5px 7px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
    }
    .ledger-table tbody tr:nth-child(even) {
      background: #fafbfc;
    }
    .ledger-table tfoot td {
      font-weight: 800;
      background: #f1f5f9;
      border-top: 1.5px solid #0f172a;
      border-bottom: 1.5px solid #0f172a;
      padding: 6px 7px;
    }
    .ledger-table .grand-total-row td {
      background: #e2e8f0;
      border-top: 1.5px solid #0f172a;
      border-bottom: 3px double #0f172a;
    }
    .ledger-table .opening-row td {
      background: #f8fafc;
      border-bottom: 1px solid #cbd5e1;
    }
    .ledger-table .subtotal-row td {
      background: #f8fafc;
      border-top: 1px solid #94a3b8;
      border-bottom: 1px solid #94a3b8;
    }
    .ledger-table .divider-col {
      background: #ffffff !important;
      border-top: none !important;
      border-bottom: none !important;
      width: 14px;
      padding: 0 !important;
    }
    .num {
      text-align: ${isRtl ? 'left' : 'right'} !important;
      font-family: "Consolas", "Courier New", monospace;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .ctr { text-align: center !important; }
    .bold { font-weight: 700; }
    .double-underline {
      border-bottom: 3px double #0f172a !important;
    }
    .empty {
      text-align: center;
      padding: 16px;
      color: #64748b;
    }
    .signatures {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 28px;
      margin-top: 28px;
      break-inside: avoid;
    }
    .sig-box {
      border-top: 1px solid #334155;
      padding-top: 5px;
      font-size: 9.5px;
      font-weight: 600;
      color: #334155;
      text-align: center;
    }
    .doc-footer {
      margin-top: 18px;
      padding-top: 6px;
      border-top: 1px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      font-size: 8.5px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <header class="letterhead">
    <div class="lh-left">
      ${settings.storeLogoDataUrl ? `<img class="lh-logo" src="${escapeHtml(settings.storeLogoDataUrl)}" alt="Logo" />` : ''}
      <div>
        <p class="company-name">${escapeHtml(settings.storeName || 'aptPOS')}${settings.storeNameAr ? ` · ${escapeHtml(settings.storeNameAr)}` : ''}</p>
        ${settings.address ? `<p class="company-sub">${escapeHtml(settings.address)}</p>` : ''}
        <h1 class="report-title">${escapeHtml(reportTitle)}</h1>
        <p class="period-line">${isRtl ? 'الفترة:' : 'Period:'} ${escapeHtml(reportPeriodLabel)}</p>
      </div>
    </div>
    <div class="lh-right">
      ${settings.taxId ? `<p><strong>${isRtl ? 'الرقم الضريبي:' : 'VAT / Tax ID:'}</strong> ${escapeHtml(settings.taxId)}</p>` : ''}
      ${settings.phone ? `<p>${isRtl ? 'الهاتف:' : 'Tel:'} ${escapeHtml(settings.phone)}</p>` : ''}
      <p>${isRtl ? 'العملة:' : 'Currency:'} ${escapeHtml(settings.currencySymbol || currency)}</p>
      <p>${isRtl ? 'تاريخ الإنشاء:' : 'Generated:'} ${escapeHtml(generatedAt)}</p>
    </div>
  </header>

  ${bodyHtml}
  ${signatureBlock}

  <footer class="doc-footer">
    <span>${escapeHtml(settings.storeName || 'aptPOS')} — ${isRtl ? 'بيان مالي وإداري رسمي' : 'Official Financial & Management Statement'}</span>
    <span>${isRtl ? 'تم الإنشاء بواسطة النظام' : 'System Generated'} · ${escapeHtml(generatedAt)}</span>
  </footer>
</body>
</html>`;

  return { html, landscape };
}

export function printFormalReportHtml(html: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    iframe.remove();
    window.print();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const cleanup = () => {
    setTimeout(() => iframe.remove(), 500);
  };

  iframe.contentWindow.onafterprint = cleanup;
  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
  }, 150);
}
