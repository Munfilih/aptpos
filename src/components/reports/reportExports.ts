import * as XLSX from 'xlsx-js-style';
import { computeVatReturnSummary } from './VatReturnSection';
import { computeOutstandingAging } from './OutstandingAgingSection';
import { getPrintDocumentFormat, resolvePrintTemplate } from '../../printTemplates/catalog';
import { createPrintTemplateJob, printTemplateJob } from '../../printTemplates/render';
import type { PrintDocumentData } from '../../printTemplates/types';
import type {
  CashbookEntry,
  PaperWidth,
  PurchaseEntry,
  Sale,
  SalesReturnVoucher,
  StoreSettings,
} from '../../types/pos';
import type { resolveDateBounds } from '../../utils/dateFilters';
import { dateKeyFor, formatMonthLabel } from './reportCalculations';
import {
  buildFormalReportHtml,
  printFormalReportHtml,
  type PrintDocumentInput,
} from './reportPrintDocument';
import type { FinancialStatementsBundle } from './financialStatements';
import type { GrossProfitGroupBy, GrossProfitSummary } from './GrossProfitSection';
import {
  movementTypeLabel,
  type LowStockSummary,
  type StockMovementSummary,
  type StockValuationSummary,
} from './InventoryReportsSection';
import type {
  CashierBreakdownRow,
  CashMovement,
  DatewiseActivityRow,
  LedgerLine,
  MonthwiseActivityRow,
  PaymentBreakdownRow,
  ProductBreakdownRow,
  PurchaseVendorRow,
  ReportTab,
  TaxSummaryRow,
} from './types';

export interface ExportWorkbookParams {
  activeReport: ReportTab;
  selectedMonth: string | null;
  isRtl: boolean;
  currency: string;
  settings: StoreSettings;
  reportTitle: string;
  reportPeriodLabel: string;
  filteredDetailedSales: Sale[];
  completedSales: Sale[];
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
  selectedMonthSales: Sale[];
  selectedMonthReturns: SalesReturnVoucher[];
  selectedMonthPurchases: PurchaseEntry[];
  selectedMonthCashMovements: CashMovement[];
  cashbookTotals: {
    cashSales: number;
    cashRefunds: number;
    manualIn: number;
    manualOut: number;
  };
  cashbookEntryTotals: { cashIn: number; cashOut: number };
  cashbookTransactions: Array<{
    date: string;
    direction: 'IN' | 'OUT';
    paymentType?: string;
    accountName?: string;
    category: string;
    description: string;
    reference: string;
    amount: number;
    createdBy: string;
  }>;
  debitRows: LedgerLine[];
  creditRows: LedgerLine[];
  totalDebit: number;
  totalCredit: number;
  ledgerClosingBalance: number;
  closingCashBalance: number | null;
  bankMovements: CashMovement[];
  bankOpeningBalance: number;
  bankClosingBalance: number;
  financialStatements: FinancialStatementsBundle;
  stockValuationSummary?: StockValuationSummary;
  lowStockSummary?: LowStockSummary;
  stockMovementSummary?: StockMovementSummary;
  grossProfitSummary?: GrossProfitSummary;
  grossProfitGroupBy?: GrossProfitGroupBy;
}

type CellValue = string | number | boolean | null | undefined;

interface SheetMeta {
  storeName: string;
  taxId?: string;
  reportTitle: string;
  periodLabel: string;
  currency: string;
  generatedAt: string;
}

function round2(value: number): number {
  return Number((value || 0).toFixed(2));
}

const THIN_BORDER = {
  top: { style: 'thin', color: { rgb: 'CBD5E1' } },
  bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
  right: { style: 'thin', color: { rgb: 'CBD5E1' } },
} as const;

const DIVIDER_RIGHT_BORDER = {
  ...THIN_BORDER,
  right: { style: 'medium', color: { rgb: '64748B' } },
} as const;

function applyCellStyle(
  ws: XLSX.WorkSheet,
  row: number,
  col: number,
  style: Record<string, unknown>
) {
  const addr = XLSX.utils.encode_cell({ r: row, c: col });
  if (!ws[addr]) {
    ws[addr] = { t: 's', v: '' };
  }
  (ws[addr] as XLSX.CellObject & { s?: Record<string, unknown> }).s = style;
}

function buildFormattedSheet(
  meta: SheetMeta,
  headers: string[],
  rows: CellValue[][],
  totalsRow?: CellValue[]
): XLSX.WorkSheet {
  const colCount = Math.max(headers.length, 4);
  const aoa: CellValue[][] = [
    [meta.storeName, ...Array(colCount - 1).fill('')],
    [
      `${meta.reportTitle} — ${meta.periodLabel}`,
      ...Array(colCount - 1).fill(''),
    ],
    [
      [
        meta.taxId ? `Tax ID: ${meta.taxId}` : null,
        `Currency: ${meta.currency.trim()}`,
        `Generated: ${meta.generatedAt}`,
      ]
        .filter(Boolean)
        .join('  |  '),
      ...Array(colCount - 1).fill(''),
    ],
    [],
    headers,
    ...rows,
  ];

  if (totalsRow && totalsRow.length > 0) {
    aoa.push(totalsRow);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: colCount - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: colCount - 1 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: colCount - 1 } },
  ];

  for (let c = 0; c < colCount; c += 1) {
    applyCellStyle(ws, 0, c, {
      fill: { fgColor: { rgb: '1E293B' } },
      font: { bold: true, sz: 13, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center' },
    });
    applyCellStyle(ws, 1, c, {
      fill: { fgColor: { rgb: '334155' } },
      font: { bold: true, sz: 10, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center' },
    });
    applyCellStyle(ws, 2, c, {
      fill: { fgColor: { rgb: 'F1F5F9' } },
      font: { sz: 9, color: { rgb: '475569' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: { bottom: { style: 'thin', color: { rgb: 'CBD5E1' } } },
    });
    applyCellStyle(ws, 4, c, {
      fill: { fgColor: { rgb: '1D4ED8' } },
      font: { bold: true, sz: 10, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'left', vertical: 'center' },
      border: THIN_BORDER,
    });
  }

  for (let r = 5; r < aoa.length; r += 1) {
    const isTotal = Boolean(totalsRow && totalsRow.length > 0 && r === aoa.length - 1);
    const zebra = (r - 5) % 2 === 1;
    for (let c = 0; c < colCount; c += 1) {
      const val = aoa[r]?.[c];
      const isNum = typeof val === 'number';
      applyCellStyle(ws, r, c, {
        fill: { fgColor: { rgb: isTotal ? 'E2E8F0' : zebra ? 'F8FAFC' : 'FFFFFF' } },
        font: { bold: isTotal, sz: 10, color: { rgb: '0F172A' } },
        alignment: { horizontal: isNum ? 'right' : 'left', vertical: 'center' },
        ...(isNum ? { numFmt: Number.isInteger(val) ? '#,##0' : '#,##0.00' } : {}),
        border: THIN_BORDER,
      });
    }
  }

  const dataRows = [headers, ...rows, ...(totalsRow ? [totalsRow] : [])];
  ws['!cols'] = Array.from({ length: colCount }, (_, colIdx) => {
    let maxLen = 10;
    for (const row of dataRows) {
      const val = row[colIdx];
      const len = val === null || val === undefined ? 0 : String(val).length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(Math.max(maxLen + 4, 14), 42) };
  });

  return ws;
}

function buildDailySummaryDoubleSidedSheet(
  meta: SheetMeta,
  params: {
    completedSalesCount: number;
    salesTotal: number;
    salesTaxTotal: number;
    returnsCount: number;
    returnsTotal: number;
    returnedTaxTotal: number;
    netSalesTotal: number;
    purchasesCount: number;
    purchasesTotal: number;
    cashbookTotals: ExportWorkbookParams['cashbookTotals'];
    closingCashBalance: number | null;
    bankOpeningBalance: number;
    bankClosingBalance: number;
    paymentRows: ExportWorkbookParams['paymentRows'];
  }
): XLSX.WorkSheet {
  const {
    completedSalesCount,
    salesTotal,
    salesTaxTotal,
    returnsCount,
    returnsTotal,
    returnedTaxTotal,
    netSalesTotal,
    purchasesCount,
    purchasesTotal,
    cashbookTotals,
    closingCashBalance,
    bankOpeningBalance,
    bankClosingBalance,
    paymentRows,
  } = params;

  const cashOpeningBalance =
    closingCashBalance === null
      ? null
      : round2(
          closingCashBalance -
            cashbookTotals.cashSales -
            cashbookTotals.manualIn +
            cashbookTotals.cashRefunds +
            cashbookTotals.manualOut
        );

  const aoa: CellValue[][] = [
    [meta.storeName, '', '', ''],
    [`${meta.reportTitle} — ${meta.periodLabel}`, '', '', ''],
    [
      [
        meta.taxId ? `Tax ID: ${meta.taxId}` : null,
        `Currency: ${meta.currency.trim()}`,
        `Generated: ${meta.generatedAt}`,
      ]
        .filter(Boolean)
        .join('  |  '),
      '',
      '',
      '',
    ],
    [],
    ['OPENING BALANCES', '', '', ''],
    [
      'Cash Opening Balance',
      cashOpeningBalance === null ? '—' : cashOpeningBalance,
      'Bank Opening Balance',
      round2(bankOpeningBalance),
    ],
    [],
    ['INFLOWS / RECEIPTS (DR)', 'Amount', 'OUTFLOWS / PAYMENTS (CR)', 'Amount'],
    [
      `Gross Sales (${completedSalesCount})`,
      round2(salesTotal),
      `Sales Returns (${returnsCount})`,
      round2(returnsTotal),
    ],
    ['Cash Sales', round2(cashbookTotals.cashSales), 'Cash Refunds', round2(cashbookTotals.cashRefunds)],
    ['Manual Cash In', round2(cashbookTotals.manualIn), 'Manual Cash Out', round2(cashbookTotals.manualOut)],
    ['Tax Collected (VAT)', round2(salesTaxTotal), 'Tax Refunded (VAT)', round2(returnedTaxTotal)],
    ['Net Sales', round2(netSalesTotal), `Purchases (${purchasesCount})`, round2(purchasesTotal)],
    [],
    ['CLOSING BALANCES', '', '', ''],
    [
      'Cash Closing Balance',
      closingCashBalance === null ? '—' : round2(closingCashBalance),
      'Bank Closing Balance',
      round2(bankClosingBalance),
    ],
  ];

  const paymentHeaderRowIndex = aoa.length + 1;
  if (paymentRows.length > 0) {
    aoa.push([]);
    aoa.push(['PAYMENT METHODS', 'Transactions', 'Sales Total', '']);
    for (const row of paymentRows) {
      aoa.push([row.method, row.transactions, round2(row.total), '']);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 3 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 3 } },
    { s: { r: 4, c: 0 }, e: { r: 4, c: 3 } },
    { s: { r: 14, c: 0 }, e: { r: 14, c: 3 } },
  ];

  for (let c = 0; c < 4; c += 1) {
    applyCellStyle(ws, 0, c, {
      fill: { fgColor: { rgb: '1E293B' } },
      font: { bold: true, sz: 14, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center' },
    });
    applyCellStyle(ws, 1, c, {
      fill: { fgColor: { rgb: '334155' } },
      font: { bold: true, sz: 11, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center' },
    });
    applyCellStyle(ws, 2, c, {
      fill: { fgColor: { rgb: 'F1F5F9' } },
      font: { sz: 9, color: { rgb: '475569' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: { bottom: { style: 'thin', color: { rgb: 'CBD5E1' } } },
    });
    applyCellStyle(ws, 4, c, {
      fill: { fgColor: { rgb: '1D4ED8' } },
      font: { bold: true, sz: 10, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: THIN_BORDER,
    });
    applyCellStyle(ws, 14, c, {
      fill: { fgColor: { rgb: '0F766E' } },
      font: { bold: true, sz: 10, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: THIN_BORDER,
    });
  }

  // Opening Balances row (r = 5) & Closing Balances row (r = 15)
  for (const [rowIdx, bgHex] of [[5, 'EFF6FF'], [15, 'F0FDFA']] as const) {
    for (let c = 0; c < 4; c += 1) {
      const val = aoa[rowIdx][c];
      const isNum = typeof val === 'number';
      applyCellStyle(ws, rowIdx, c, {
        fill: { fgColor: { rgb: bgHex } },
        font: { bold: true, sz: 10, color: { rgb: '0F172A' } },
        alignment: { horizontal: isNum ? 'right' : 'left', vertical: 'center' },
        ...(isNum ? { numFmt: '#,##0.00' } : {}),
        border: c === 1 ? DIVIDER_RIGHT_BORDER : THIN_BORDER,
      });
    }
  }

  // Double-sided table header (r = 7)
  for (let c = 0; c < 4; c += 1) {
    const isLeft = c < 2;
    applyCellStyle(ws, 7, c, {
      fill: { fgColor: { rgb: isLeft ? '047857' : 'BE123C' } },
      font: { bold: true, sz: 10, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: c % 2 === 1 ? 'right' : 'left', vertical: 'center' },
      border: c === 1 ? DIVIDER_RIGHT_BORDER : THIN_BORDER,
    });
  }

  // Double-sided table body (r = 8..12)
  for (let r = 8; r <= 12; r += 1) {
    const isHighlight = r === 12;
    const bgHex = isHighlight ? 'E2E8F0' : (r - 8) % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
    for (let c = 0; c < 4; c += 1) {
      const val = aoa[r][c];
      const isNum = typeof val === 'number';
      applyCellStyle(ws, r, c, {
        fill: { fgColor: { rgb: bgHex } },
        font: { bold: isHighlight, sz: 10, color: { rgb: '0F172A' } },
        alignment: { horizontal: isNum ? 'right' : 'left', vertical: 'center' },
        ...(isNum ? { numFmt: '#,##0.00' } : {}),
        border: c === 1 ? DIVIDER_RIGHT_BORDER : THIN_BORDER,
      });
    }
  }

  // Payment methods section
  if (paymentRows.length > 0) {
    for (let c = 0; c < 3; c += 1) {
      applyCellStyle(ws, paymentHeaderRowIndex, c, {
        fill: { fgColor: { rgb: '334155' } },
        font: { bold: true, sz: 10, color: { rgb: 'FFFFFF' } },
        alignment: { horizontal: c === 0 ? 'left' : 'right', vertical: 'center' },
        border: THIN_BORDER,
      });
    }
    for (let r = paymentHeaderRowIndex + 1; r < aoa.length; r += 1) {
      const bgHex = (r - paymentHeaderRowIndex) % 2 === 0 ? 'F8FAFC' : 'FFFFFF';
      for (let c = 0; c < 3; c += 1) {
        const val = aoa[r][c];
        const isNum = typeof val === 'number';
        applyCellStyle(ws, r, c, {
          fill: { fgColor: { rgb: bgHex } },
          font: { sz: 10, color: { rgb: '0F172A' } },
          alignment: { horizontal: isNum ? 'right' : 'left', vertical: 'center' },
          ...(isNum ? { numFmt: c === 1 ? '#,##0' : '#,##0.00' } : {}),
          border: THIN_BORDER,
        });
      }
    }
  }

  ws['!cols'] = [
    { wch: 28 },
    { wch: 18 },
    { wch: 28 },
    { wch: 18 },
  ];

  ws['!rows'] = [
    { hpt: 28 },
    { hpt: 22 },
    { hpt: 18 },
    { hpt: 10 },
    { hpt: 22 },
    { hpt: 22 },
    { hpt: 10 },
    { hpt: 22 },
    { hpt: 20 },
    { hpt: 20 },
    { hpt: 20 },
    { hpt: 20 },
    { hpt: 22 },
    { hpt: 10 },
    { hpt: 22 },
    { hpt: 22 },
  ];

  ws['!pageSetup'] = {
    orientation: 'landscape',
    fitToWidth: 1,
    fitToHeight: 1,
  };

  return ws;
}

export const describeMonthlyActivityText = (
  row: MonthwiseActivityRow,
  currency: string,
  isRtl: boolean
) =>
  isRtl
    ? [
        `المبيعات: ${row.transactions} فاتورة · ${currency}${row.sales.toFixed(2)}`,
        `المرتجعات: ${row.returnVouchers} سند · ${currency}${row.returns.toFixed(2)}`,
        `المشتريات: ${row.purchaseInvoices} فاتورة · ${currency}${row.purchases.toFixed(2)}`,
        `الداخل: ${row.cashInTransactions} حركة · ${currency}${row.cashIn.toFixed(2)}`,
        `الخارج: ${row.cashOutTransactions} حركة · ${currency}${row.cashOut.toFixed(2)}`,
        `الضريبة: +${currency}${row.taxCollected.toFixed(2)} / -${currency}${row.taxRefunded.toFixed(2)}`,
      ].join(' | ')
    : [
        `Sales: ${row.transactions} inv · ${currency}${row.sales.toFixed(2)}`,
        `Returns: ${row.returnVouchers} vch · ${currency}${row.returns.toFixed(2)}`,
        `Purchases: ${row.purchaseInvoices} inv · ${currency}${row.purchases.toFixed(2)}`,
        `Cash in: ${row.cashInTransactions} tx · ${currency}${row.cashIn.toFixed(2)}`,
        `Cash out: ${row.cashOutTransactions} tx · ${currency}${row.cashOut.toFixed(2)}`,
        `Tax: +${currency}${row.taxCollected.toFixed(2)} / -${currency}${row.taxRefunded.toFixed(2)}`,
      ].join(' | ');

export function createReportWorkbook(params: ExportWorkbookParams): XLSX.WorkBook {
  const {
    activeReport,
    selectedMonth,
    isRtl,
    currency,
    settings,
    reportTitle,
    reportPeriodLabel,
    filteredDetailedSales,
    completedSales,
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
    selectedMonthSales,
    selectedMonthReturns,
    selectedMonthPurchases,
    selectedMonthCashMovements,
    cashbookTotals,
    cashbookEntryTotals,
    cashbookTransactions,
    debitRows,
    creditRows,
    totalDebit,
    totalCredit,
    ledgerClosingBalance,
    closingCashBalance,
    bankMovements,
    bankOpeningBalance,
    bankClosingBalance,
    financialStatements,
    stockValuationSummary,
    lowStockSummary,
    stockMovementSummary,
    grossProfitSummary,
    grossProfitGroupBy = 'PRODUCT',
  } = params;

  const meta: SheetMeta = {
    storeName: settings.storeName || 'aptPOS',
    taxId: settings.taxId || undefined,
    reportTitle,
    periodLabel: reportPeriodLabel,
    currency: settings.currencySymbol || currency,
    generatedAt: new Date().toLocaleString(isRtl ? 'ar-SA' : 'en-GB'),
  };

  const workbook = XLSX.utils.book_new();

  if (activeReport === 'DETAILED_SALES') {
    const subtotalSum = filteredDetailedSales.reduce((s, r) => s + r.subtotal, 0);
    const discountSum = filteredDetailedSales.reduce((s, r) => s + r.discountAmount, 0);
    const taxSum = filteredDetailedSales.reduce((s, r) => s + r.taxAmount, 0);
    const totalSum = filteredDetailedSales.reduce((s, r) => s + r.total, 0);
    const tenderedSum = filteredDetailedSales.reduce((s, r) => s + r.amountTendered, 0);
    const changeSum = filteredDetailedSales.reduce((s, r) => s + r.changeDue, 0);

    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        [
          'Invoice',
          'Date',
          'Customer',
          'Payment Method',
          'Cashier',
          'Subtotal',
          'Discount',
          'VAT',
          'Total',
          'Amount Tendered',
          'Change Due',
          'Return Status',
        ],
        filteredDetailedSales.map((sale) => [
          sale.receiptNumber,
          sale.invoiceDate || sale.createdAt,
          sale.customerName,
          sale.paymentMethod,
          sale.cashierName,
          round2(sale.subtotal),
          round2(sale.discountAmount),
          round2(sale.taxAmount),
          round2(sale.total),
          round2(sale.amountTendered),
          round2(sale.changeDue),
          sale.returnStatus || 'None',
        ]),
        [
          'TOTAL',
          `${filteredDetailedSales.length} invoices`,
          '',
          '',
          '',
          round2(subtotalSum),
          round2(discountSum),
          round2(taxSum),
          round2(totalSum),
          round2(tenderedSum),
          round2(changeSum),
          '',
        ]
      ),
      'Detailed sales'
    );
  } else if (activeReport === 'SALES_BREAKDOWN') {
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Metric', 'Value'],
        [
          ['Completed sales', completedSales.length],
          ['Gross sales', round2(salesTotal)],
          ['Discounts', round2(discountsTotal)],
          ['Tax collected', round2(salesTaxTotal)],
          ['Returns', round2(returnsTotal)],
          ['Net sales', round2(netSalesTotal)],
        ]
      ),
      'Sales summary'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Payment Method', 'Transactions', 'Sales', 'Tax'],
        paymentRows.map((row) => [
          row.method,
          row.transactions,
          round2(row.total),
          round2(row.tax),
        ]),
        [
          'TOTAL',
          paymentRows.reduce((s, r) => s + r.transactions, 0),
          round2(paymentRows.reduce((s, r) => s + r.total, 0)),
          round2(paymentRows.reduce((s, r) => s + r.tax, 0)),
        ]
      ),
      'By payment'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Cashier', 'Transactions', 'Sales', 'Tax'],
        cashierRows.map((row) => [
          row.cashier,
          row.transactions,
          round2(row.total),
          round2(row.tax),
        ]),
        [
          'TOTAL',
          cashierRows.reduce((s, r) => s + r.transactions, 0),
          round2(cashierRows.reduce((s, r) => s + r.total, 0)),
          round2(cashierRows.reduce((s, r) => s + r.tax, 0)),
        ]
      ),
      'By cashier'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['SKU', 'Product', 'Quantity Sold', 'Quantity Returned', 'Gross Sales', 'Refunds'],
        productRows.map((row) => [
          row.sku,
          row.product,
          row.sold,
          row.returned,
          round2(row.gross),
          round2(row.refund),
        ]),
        [
          'TOTAL',
          `${productRows.length} products`,
          productRows.reduce((s, r) => s + r.sold, 0),
          productRows.reduce((s, r) => s + r.returned, 0),
          round2(productRows.reduce((s, r) => s + r.gross, 0)),
          round2(productRows.reduce((s, r) => s + r.refund, 0)),
        ]
      ),
      'By product'
    );
  } else if (activeReport === 'PURCHASE_SUMMARY') {
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        [
          'Invoice',
          'Date',
          'Vendor',
          'Items',
          'Subtotal',
          'VAT',
          'Shipping',
          'Total',
          'Paid',
          'Balance Due',
          'Status',
        ],
        filteredPurchaseList.map((purchase) => [
          purchase.invoiceNumber,
          purchase.receivedDate || dateKeyFor(purchase.createdAt),
          purchase.vendorName,
          purchase.items.length,
          round2(purchase.subtotal),
          round2(purchase.taxAmount),
          round2(purchase.shippingCost),
          round2(purchase.total),
          round2(purchase.paidAmount),
          round2(Math.max(0, purchase.total - purchase.paidAmount)),
          purchase.paymentStatus,
        ]),
        [
          'TOTAL',
          `${filteredPurchaseList.length} invoices`,
          '',
          filteredPurchaseList.reduce((s, p) => s + p.items.length, 0),
          round2(filteredPurchaseList.reduce((s, p) => s + p.subtotal, 0)),
          round2(filteredPurchaseList.reduce((s, p) => s + p.taxAmount, 0)),
          round2(filteredPurchaseList.reduce((s, p) => s + p.shippingCost, 0)),
          round2(filteredPurchaseList.reduce((s, p) => s + p.total, 0)),
          round2(filteredPurchaseList.reduce((s, p) => s + p.paidAmount, 0)),
          round2(
            filteredPurchaseList.reduce(
              (s, p) => s + Math.max(0, p.total - p.paidAmount),
              0
            )
          ),
          '',
        ]
      ),
      'Purchase invoices'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Vendor', 'Invoices', 'Subtotal', 'VAT', 'Total', 'Paid', 'Balance Due'],
        purchaseVendorRows.map((row) => [
          row.vendor,
          row.invoices,
          round2(row.subtotal),
          round2(row.tax),
          round2(row.total),
          round2(row.paid),
          round2(row.balanceDue),
        ]),
        [
          'TOTAL',
          purchaseVendorRows.reduce((s, r) => s + r.invoices, 0),
          round2(purchaseVendorRows.reduce((s, r) => s + r.subtotal, 0)),
          round2(purchaseVendorRows.reduce((s, r) => s + r.tax, 0)),
          round2(purchaseVendorRows.reduce((s, r) => s + r.total, 0)),
          round2(purchaseVendorRows.reduce((s, r) => s + r.paid, 0)),
          round2(purchaseVendorRows.reduce((s, r) => s + r.balanceDue, 0)),
        ]
      ),
      'By vendor'
    );
  } else if (activeReport === 'VAT_RETURN') {
    const vat = computeVatReturnSummary(completedSales, filteredReturns, filteredPurchases);
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Section', 'Description', 'Taxable / Base Amount', 'VAT Amount'],
        [
          ['Output VAT', 'Standard-rated Sales', round2(vat.standardSalesAmount), round2(vat.standardSalesVat)],
          ['Output VAT', 'Zero-rated / Exempt Sales', round2(vat.zeroRatedSalesAmount), 0],
          ['Output VAT', 'Less: Sales Returns / Credit Notes', round2(-vat.salesReturnsAmount), round2(-vat.salesReturnsVat)],
          ['Output VAT', 'Total Output VAT', round2(vat.netOutputBase), round2(vat.netOutputVat)],
          ['Input VAT', 'Standard-rated Purchases', round2(vat.standardPurchasesAmount), round2(vat.standardPurchasesVat)],
          ['Input VAT', 'Zero-rated / Exempt Purchases', round2(vat.zeroRatedPurchasesAmount), 0],
          ['Input VAT', 'Total Input VAT', round2(vat.netInputBase), round2(vat.netInputVat)],
        ],
        ['Summary', vat.netVatDue >= 0 ? 'NET VAT PAYABLE' : 'NET VAT RECOVERABLE', '', round2(vat.netVatDue)]
      ),
      'VAT return'
    );
  } else if (activeReport === 'TAX') {
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Date', 'Tax Collected', 'Tax Refunded', 'Net Tax'],
        visibleTaxRows.map((row) => [
          row.date,
          round2(row.collected),
          round2(row.refunded),
          round2(row.net),
        ]),
        [
          'TOTAL',
          round2(visibleTaxRows.reduce((s, r) => s + r.collected, 0)),
          round2(visibleTaxRows.reduce((s, r) => s + r.refunded, 0)),
          round2(visibleTaxRows.reduce((s, r) => s + r.net, 0)),
        ]
      ),
      'Daily tax'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Metric', 'Value'],
        [
          ['Tax collected', round2(salesTaxTotal)],
          ['Tax refunded', round2(returnedTaxTotal)],
          ['Net tax payable', round2(salesTaxTotal - returnedTaxTotal)],
        ]
      ),
      'Tax summary'
    );
  } else if (activeReport === 'CASHBOOK') {
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Metric', 'Value'],
        [
          ['Cash In', round2(cashbookEntryTotals.cashIn)],
          ['Cash Out', round2(cashbookEntryTotals.cashOut)],
          ['Transactions', cashbookTransactions.length],
        ]
      ),
      'Cashbook summary'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        [
          'Date',
          'Direction',
          'Payment Type',
          'Account',
          'Remarks',
          'Reference',
          'Amount',
          'Entered By',
        ],
        cashbookTransactions.map((transaction) => [
          transaction.date,
          transaction.direction === 'IN' ? 'Cash In' : 'Cash Out',
          transaction.paymentType || '',
          transaction.accountName || transaction.category,
          transaction.description,
          transaction.reference,
          round2(transaction.amount),
          transaction.createdBy,
        ])
      ),
      'Transactions'
    );
  } else if (
    activeReport === 'MONTHWISE_SUMMARY' &&
    selectedMonth &&
    selectedMonthSummary
  ) {
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        [
          'Month',
          'Opening Balance',
          'Transactions',
          'Sales',
          'Returns',
          'Net Sales',
          'Purchase Invoices',
          'Purchase Value',
          'Cash In',
          'Cash Out',
          'Tax Collected',
          'Tax Refunded',
        ],
        [
          [
            formatMonthLabel(selectedMonth, isRtl),
            round2(selectedMonthSummary.openingBalance),
            selectedMonthSummary.transactions,
            round2(selectedMonthSummary.sales),
            round2(selectedMonthSummary.returns),
            round2(selectedMonthSummary.netSales),
            selectedMonthSummary.purchaseInvoices,
            round2(selectedMonthSummary.purchases),
            round2(selectedMonthSummary.cashIn),
            round2(selectedMonthSummary.cashOut),
            round2(selectedMonthSummary.taxCollected),
            round2(selectedMonthSummary.taxRefunded),
          ],
        ]
      ),
      'Monthly detail'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        [
          'Date',
          'Transactions',
          'Sales',
          'Returns',
          'Net Sales',
          'Purchase Invoices',
          'Purchase Value',
          'Cash In',
          'Cash Out',
          'Tax Collected',
          'Tax Refunded',
        ],
        selectedMonthDailyActivity.map((row) => [
          row.date,
          row.transactions,
          round2(row.sales),
          round2(row.returns),
          round2(row.netSales),
          row.purchaseInvoices,
          round2(row.purchases),
          round2(row.cashIn),
          round2(row.cashOut),
          round2(row.taxCollected),
          round2(row.taxRefunded),
        ])
      ),
      'Daily activity'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        [
          'Invoice',
          'Date',
          'Customer',
          'Payment',
          'Cashier',
          'Subtotal',
          'Discount',
          'Tax',
          'Total',
          'Paid',
          'Change Due',
          'Return Status',
        ],
        selectedMonthSales.map((sale) => [
          sale.receiptNumber,
          sale.invoiceDate || sale.createdAt,
          sale.customerName,
          sale.paymentMethod,
          sale.cashierName,
          round2(sale.subtotal),
          round2(sale.discountAmount),
          round2(sale.taxAmount),
          round2(sale.total),
          round2(sale.amountTendered),
          round2(sale.changeDue),
          sale.returnStatus || 'None',
        ])
      ),
      'Sales invoices'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        [
          'Voucher',
          'Date',
          'Source Invoices',
          'Payment',
          'Refund',
          'Tax Refunded',
          'Cashier',
        ],
        selectedMonthReturns.map((voucher) => [
          voucher.voucherNumber,
          dateKeyFor(voucher.createdAt),
          voucher.sourceInvoices.join(', '),
          voucher.paymentMethod,
          round2(voucher.refundAmount),
          round2(voucher.taxRefundAmount),
          voucher.cashierName,
        ])
      ),
      'Sales returns'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        [
          'Invoice',
          'Date',
          'Vendor',
          'Items',
          'Subtotal',
          'Tax',
          'Shipping',
          'Total',
          'Paid',
          'Status',
        ],
        selectedMonthPurchases.map((purchase) => [
          purchase.invoiceNumber,
          purchase.receivedDate || dateKeyFor(purchase.createdAt),
          purchase.vendorName,
          purchase.items.length,
          round2(purchase.subtotal),
          round2(purchase.taxAmount),
          round2(purchase.shippingCost),
          round2(purchase.total),
          round2(purchase.paidAmount),
          purchase.paymentStatus,
        ])
      ),
      'Purchases'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Date', 'Direction', 'Source', 'Description', 'Reference', 'Amount', 'Entered By'],
        selectedMonthCashMovements.map((movement) => [
          movement.date,
          movement.direction,
          movement.source,
          movement.description,
          movement.reference,
          round2(movement.amount),
          movement.createdBy,
        ])
      ),
      'Cash movements'
    );
  } else if (activeReport === 'MONTHWISE_SUMMARY') {
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        [
          'Month',
          'Opening Balance',
          'Business Activity',
          'Transactions',
          'Sales',
          'Returns',
          'Net Sales',
          'Purchase Invoices',
          'Purchase Value',
          'Cash In',
          'Cash Out',
          'Tax Collected',
          'Tax Refunded',
        ],
        monthwiseRows.map((row) => [
          formatMonthLabel(row.month, isRtl),
          round2(row.openingBalance),
          describeMonthlyActivityText(row, currency, isRtl),
          row.transactions,
          round2(row.sales),
          round2(row.returns),
          round2(row.netSales),
          row.purchaseInvoices,
          round2(row.purchases),
          round2(row.cashIn),
          round2(row.cashOut),
          round2(row.taxCollected),
          round2(row.taxRefunded),
        ]),
        [
          'TOTAL',
          '',
          '',
          monthwiseRows.reduce((s, r) => s + r.transactions, 0),
          round2(monthwiseRows.reduce((s, r) => s + r.sales, 0)),
          round2(monthwiseRows.reduce((s, r) => s + r.returns, 0)),
          round2(monthwiseRows.reduce((s, r) => s + r.netSales, 0)),
          monthwiseRows.reduce((s, r) => s + r.purchaseInvoices, 0),
          round2(monthwiseRows.reduce((s, r) => s + r.purchases, 0)),
          round2(monthwiseRows.reduce((s, r) => s + r.cashIn, 0)),
          round2(monthwiseRows.reduce((s, r) => s + r.cashOut, 0)),
          round2(monthwiseRows.reduce((s, r) => s + r.taxCollected, 0)),
          round2(monthwiseRows.reduce((s, r) => s + r.taxRefunded, 0)),
        ]
      ),
      'Monthly activity'
    );
  } else if (activeReport === 'OUTSTANDING_AGING') {
    const aging = computeOutstandingAging(params.completedSales, params.filteredPurchases);
    const appendAgingSheet = (title: string, dataset: typeof aging.receivables) => {
      XLSX.utils.book_append_sheet(
        workbook,
        buildFormattedSheet(
          meta,
          ['Party', 'Open Bills', '0–30 Days', '31–60 Days', '61–90 Days', '90+ Days', 'Total Due'],
          dataset.parties.map((p) => [
            p.partyName,
            p.documents.length,
            round2(p.b0_30),
            round2(p.b31_60),
            round2(p.b61_90),
            round2(p.b90_plus),
            round2(p.totalDue),
          ]),
          [
            'TOTAL',
            dataset.totals.documentsCount,
            round2(dataset.totals.b0_30),
            round2(dataset.totals.b31_60),
            round2(dataset.totals.b61_90),
            round2(dataset.totals.b90_plus),
            round2(dataset.totals.totalDue),
          ]
        ),
        title
      );
    };
    appendAgingSheet('Receivables aging', aging.receivables);
    appendAgingSheet('Payables aging', aging.payables);
  } else if (activeReport === 'TRIAL_BALANCE') {
    const tb = financialStatements.trialBalance;
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Code', 'Account', 'Category', 'Debit (Dr)', 'Credit (Cr)'],
        tb.rows.map((r) => [
          r.code,
          r.account,
          r.group,
          r.debit > 0 ? round2(r.debit) : '',
          r.credit > 0 ? round2(r.credit) : '',
        ]),
        ['', 'TOTAL', '', round2(tb.totalDebit), round2(tb.totalCredit)]
      ),
      'Trial balance'
    );
  } else if (activeReport === 'PROFIT_AND_LOSS') {
    const pl = financialStatements.profitAndLoss;
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Section', 'Particulars', 'Amount'],
        [
          ['Revenue', 'Gross Sales (excl. VAT)', round2(pl.grossSales)],
          ['Revenue', 'Less: Discounts Allowed', round2(-pl.discounts)],
          ['Revenue', 'Less: Sales Returns (excl. VAT)', round2(-pl.salesReturns)],
          ['Revenue', 'Net Sales Revenue', round2(pl.netSales)],
          ['COGS', 'Cost of Goods Sold (COGS)', round2(pl.cogs)],
          ['COGS', 'Gross Profit', round2(pl.grossProfit)],
          ...pl.otherIncome.map((i) => ['Other Income', i.account, round2(i.amount)]),
          ['Other Income', 'Total Other Income', round2(pl.totalOtherIncome)],
          ...pl.operatingExpenses.map((e) => ['Operating Expense', e.account, round2(e.amount)]),
          ['Operating Expense', 'Total Operating Expenses', round2(pl.totalOperatingExpenses)],
          ['Result', 'NET PROFIT / (LOSS)', round2(pl.netProfit)],
        ]
      ),
      'Profit and loss'
    );
  } else if (activeReport === 'BALANCE_SHEET') {
    const bs = financialStatements.balanceSheet;
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Section', 'Account', 'Amount'],
        [
          ...bs.assets.map((a) => ['Assets', a.label, round2(a.amount)]),
          ['Assets', 'TOTAL ASSETS', round2(bs.totalAssets)],
          ['', '', ''],
          ...bs.liabilities.map((l) => ['Liabilities', l.label, round2(l.amount)]),
          ['Liabilities', 'Total Liabilities', round2(bs.totalLiabilities)],
          ...bs.equity.map((e) => ["Owner's Equity", e.label, round2(e.amount)]),
          ["Owner's Equity", 'Total Equity', round2(bs.totalEquity)],
          ['Total', 'TOTAL LIABILITIES & EQUITY', round2(bs.totalLiabilitiesAndEquity)],
        ]
      ),
      'Balance sheet'
    );
  } else if (activeReport === 'STOCK_VALUATION' && stockValuationSummary) {
    const s = stockValuationSummary;
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        [
          'SKU',
          'Product',
          'Category',
          'Brand',
          'Unit',
          'Stock Qty',
          'Unit Cost',
          'Retail Price',
          'Cost Value',
          'Retail Value',
          'Est. Margin',
          'Margin %',
        ],
        s.rows.map((r) => [
          r.sku || '—',
          r.name,
          r.category,
          r.brand,
          r.unit,
          round2(r.stockQty),
          round2(r.unitCost),
          round2(r.retailPrice),
          round2(r.costValue),
          round2(r.retailValue),
          round2(r.potentialMargin),
          `${r.marginPct.toFixed(1)}%`,
        ]),
        [
          'TOTAL',
          `${s.totalSkus} SKUs`,
          '',
          '',
          '',
          round2(s.totalUnits),
          '',
          '',
          round2(s.totalCostValue),
          round2(s.totalRetailValue),
          round2(s.totalPotentialMargin),
          '',
        ]
      ),
      'Stock valuation'
    );
  } else if (activeReport === 'LOW_STOCK' && lowStockSummary) {
    const s = lowStockSummary;
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        [
          'Status',
          'SKU',
          'Product',
          'Category',
          'Unit',
          'Current Stock',
          'Reorder Level',
          'Suggested Qty',
          'Last Supplier',
          'Last Cost',
          'Est. Reorder Cost',
        ],
        s.rows.map((r) => [
          r.status,
          r.sku || '—',
          r.name,
          r.category,
          r.unit,
          round2(r.stockQty),
          round2(r.reorderLevel),
          round2(r.suggestedReorderQty),
          r.lastSupplier,
          round2(r.lastPurchaseCost),
          round2(r.estimatedReorderCost),
        ]),
        [
          'TOTAL',
          '',
          `${s.rows.length} items`,
          '',
          '',
          '',
          '',
          round2(s.totalSuggestedQty),
          '',
          '',
          round2(s.totalEstimatedCost),
        ]
      ),
      'Low stock reorder'
    );
  } else if (activeReport === 'STOCK_MOVEMENT' && stockMovementSummary) {
    const s = stockMovementSummary;
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Date', 'Type', 'Document #', 'Party / Reference', 'Qty In', 'Qty Out', 'Running Balance'],
        [
          ['', 'Opening Balance', '', s.product?.name || '', '', '', round2(s.openingQty)],
          ...s.rows.map((r) => [
            r.date,
            movementTypeLabel(r.type, isRtl),
            r.documentNumber,
            r.party,
            r.qtyIn > 0 ? round2(r.qtyIn) : '',
            r.qtyOut > 0 ? round2(r.qtyOut) : '',
            round2(r.runningBalance),
          ]),
        ],
        [
          'TOTAL / CLOSING',
          '',
          '',
          '',
          round2(s.totalIn),
          round2(s.totalOut),
          round2(s.closingQty),
        ]
      ),
      'Item stock card'
    );
  } else if (activeReport === 'GROSS_PROFIT_MARGIN' && grossProfitSummary) {
    const s = grossProfitSummary;
    const headers =
      grossProfitGroupBy === 'PRODUCT'
        ? ['Product', 'SKU', 'Net Qty', 'Net Sales (Excl. VAT)', 'COGS', 'Gross Profit', 'Margin %']
        : [
            grossProfitGroupBy === 'CATEGORY' ? 'Category' : 'Brand',
            'Net Qty',
            'Net Sales (Excl. VAT)',
            'COGS',
            'Gross Profit',
            'Margin %',
          ];
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        headers,
        s.rows.map((r) =>
          grossProfitGroupBy === 'PRODUCT'
            ? [
                r.label,
                r.secondaryLabel || '—',
                round2(r.netQty),
                round2(r.netSales),
                round2(r.cogs),
                round2(r.grossProfit),
                `${r.marginPct.toFixed(1)}%`,
              ]
            : [
                r.label,
                round2(r.netQty),
                round2(r.netSales),
                round2(r.cogs),
                round2(r.grossProfit),
                `${r.marginPct.toFixed(1)}%`,
              ]
        ),
        grossProfitGroupBy === 'PRODUCT'
          ? [
              'TOTAL',
              '',
              round2(s.totalNetQty),
              round2(s.totalNetSales),
              round2(s.totalCogs),
              round2(s.totalGrossProfit),
              `${s.overallMarginPct.toFixed(1)}%`,
            ]
          : [
              'TOTAL',
              round2(s.totalNetQty),
              round2(s.totalNetSales),
              round2(s.totalCogs),
              round2(s.totalGrossProfit),
              `${s.overallMarginPct.toFixed(1)}%`,
            ]
      ),
      'Gross profit margin'
    );
  } else if (activeReport === 'DAILY_SUMMARY') {
    const purchasesTotal = filteredPurchases.reduce((sum, purchase) => sum + purchase.total, 0);
    XLSX.utils.book_append_sheet(
      workbook,
      buildDailySummaryDoubleSidedSheet(meta, {
        completedSalesCount: completedSales.length,
        salesTotal,
        salesTaxTotal,
        returnsCount: filteredReturns.length,
        returnsTotal,
        returnedTaxTotal,
        netSalesTotal,
        purchasesCount: filteredPurchases.length,
        purchasesTotal,
        cashbookTotals,
        closingCashBalance,
        bankOpeningBalance,
        bankClosingBalance,
        paymentRows,
      }),
      'Daily summary'
    );
  } else {
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Business Activity', 'Value'],
        [
          ['Completed sales', completedSales.length],
          ['Gross sales', round2(salesTotal)],
          ['Returns', round2(returnsTotal)],
          ['Net sales', round2(netSalesTotal)],
          ['Tax collected', round2(salesTaxTotal)],
          ['Tax refunded', round2(returnedTaxTotal)],
          ['Purchase invoices', filteredPurchases.length],
          [
            'Purchase value (not cash paid)',
            round2(filteredPurchases.reduce((sum, purchase) => sum + purchase.total, 0)),
          ],
          ['Cash sales', round2(cashbookTotals.cashSales)],
          ['Cash refunds', round2(cashbookTotals.cashRefunds)],
          ['Manual cash in', round2(cashbookTotals.manualIn)],
          ['Manual cash out', round2(cashbookTotals.manualOut)],
          [
            'Closing cash balance',
            closingCashBalance === null ? '' : round2(closingCashBalance),
          ],
        ]
      ),
      'Daily summary'
    );

    const ledgerRowCount = Math.max(debitRows.length, creditRows.length);
    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        [
          'Debit Date',
          'Debit Particulars',
          'Debit Amount',
          'Credit Date',
          'Credit Particulars',
          'Credit Amount',
        ],
        Array.from({ length: ledgerRowCount }, (_, index) => {
          const debit = debitRows[index];
          const credit = creditRows[index];
          return [
            debit?.date || '',
            debit?.particulars || '',
            debit ? round2(debit.amount) : '',
            credit?.date || '',
            credit?.particulars || '',
            credit ? round2(credit.amount) : '',
          ];
        }),
        [
          '',
          'Total Debit',
          round2(totalDebit),
          'Closing Balance',
          'Total Credit',
          round2(totalCredit),
        ]
      ),
      'Debit-credit ledger'
    );

    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Payment Method', 'Transactions', 'Sales', 'Tax'],
        paymentRows.map((row) => [
          row.method,
          row.transactions,
          round2(row.total),
          round2(row.tax),
        ]),
        [
          'TOTAL',
          paymentRows.reduce((s, r) => s + r.transactions, 0),
          round2(paymentRows.reduce((s, r) => s + r.total, 0)),
          round2(paymentRows.reduce((s, r) => s + r.tax, 0)),
        ]
      ),
      'Sales by payment'
    );

    const dailyTxRows: CellValue[][] = [
      ...completedSales.map((s) => [
        s.receiptNumber,
        'Sale',
        s.customerName || 'Walk-in',
        s.paymentMethod,
        `${s.items.length} items · ${s.cashierName}`,
        round2(s.total),
      ]),
      ...filteredReturns.map((v) => [
        v.voucherNumber,
        'Return',
        v.sourceInvoices.join(', ') || '—',
        v.paymentMethod,
        `${v.items.length} items · ${v.cashierName}`,
        round2(-v.refundAmount),
      ]),
      ...filteredPurchases.map((p) => [
        p.invoiceNumber,
        'Purchase',
        p.vendorName,
        p.paymentStatus,
        `${p.items.length} items · Paid ${round2(p.paidAmount)}`,
        round2(p.total),
      ]),
      ...filteredCashbookEntries.map((e) => [
        e.reference || `#${e.id}`,
        e.direction === 'IN' ? 'Cashbook Receipt' : 'Cashbook Payment',
        e.accountName || e.category,
        e.paymentType || 'CASH',
        e.description || e.createdBy,
        round2(e.direction === 'IN' ? e.amount : -e.amount),
      ]),
    ];

    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Reference', 'Type', 'Party / Account', 'Method / Status', 'Details', 'Amount'],
        dailyTxRows
      ),
      'All transactions'
    );

    XLSX.utils.book_append_sheet(
      workbook,
      buildFormattedSheet(
        meta,
        ['Reference', 'Source', 'Particulars', 'Direction', 'Amount'],
        [
          ['', 'Opening', 'Bank Opening Balance', '', round2(bankOpeningBalance)],
          ...bankMovements.map((m) => [
            m.reference || '—',
            m.source,
            m.description,
            m.direction === 'IN' ? 'Deposit (+)' : 'Withdrawal (-)',
            round2(m.direction === 'IN' ? m.amount : -m.amount),
          ]),
        ],
        ['', 'Closing', 'Bank Closing Balance', '', round2(bankClosingBalance)]
      ),
      'Bank transactions'
    );
  }

  return workbook;
}

export async function exportReportPdf(params: {
  activeReport: ReportTab;
  selectedMonth: string | null;
  isRtl: boolean;
  currency: string;
  settings: StoreSettings;
  reportPeriodLabel: string;
  dateBounds: ReturnType<typeof resolveDateBounds>;
  visibleTaxRows: TaxSummaryRow[];
  salesTaxTotal: number;
  returnedTaxTotal: number;
  printInput: PrintDocumentInput;
}): Promise<void> {
  const {
    activeReport,
    selectedMonth,
    isRtl,
    currency,
    settings,
    reportPeriodLabel,
    dateBounds,
    visibleTaxRows,
    salesTaxTotal,
    returnedTaxTotal,
    printInput,
  } = params;

  if (activeReport === 'TAX') {
    const format: PaperWidth = getPrintDocumentFormat(settings, 'saudi-vat-report', 'A4');
    const template = resolvePrintTemplate(
      'saudi-vat-report',
      format,
      settings.printDocumentProfiles?.['saudi-vat-report']?.[format]?.templateId
    );
    const data: PrintDocumentData = {
      documentType: 'saudi-vat-report',
      title: isRtl ? 'ملخص ضريبة القيمة المضافة' : 'Saudi VAT Summary',
      date: reportPeriodLabel,
      companyName: settings.storeName,
      companyNameAr: settings.storeNameAr,
      companyAddress: settings.address,
      companyPhone: settings.phone,
      companyTaxId: settings.taxId,
      companyLogo: settings.storeLogoDataUrl,
      fields: [
        { label: isRtl ? 'الفترة' : 'Reporting period', value: reportPeriodLabel },
        { label: isRtl ? 'العملة' : 'Currency', value: settings.currencySymbol },
      ],
      columns: [
        isRtl ? 'التاريخ' : 'Date',
        isRtl ? 'ضريبة محصلة' : 'Tax collected',
        isRtl ? 'ضريبة مستردة' : 'Tax refunded',
        isRtl ? 'صافي الضريبة' : 'Net tax',
      ],
      rows: visibleTaxRows.map((row) => ({
        values: [
          row.date,
          `${currency}${row.collected.toFixed(2)}`,
          `${currency}${row.refunded.toFixed(2)}`,
          `${currency}${row.net.toFixed(2)}`,
        ],
      })),
      totals: [
        {
          label: isRtl ? 'ضريبة المبيعات المحصلة' : 'Tax collected',
          value: `${currency}${salesTaxTotal.toFixed(2)}`,
        },
        {
          label: isRtl ? 'ضريبة المرتجعات' : 'Tax refunded',
          value: `${currency}${returnedTaxTotal.toFixed(2)}`,
        },
        {
          label: isRtl ? 'صافي الضريبة' : 'Net tax',
          value: `${currency}${(salesTaxTotal - returnedTaxTotal).toFixed(2)}`,
        },
      ],
      footer: isRtl
        ? 'تقرير إداري من بيانات النظام، وليس نموذج إقرار ضريبي رسمي.'
        : 'Management report from recorded POS data; not an official VAT return filing.',
      direction: isRtl ? 'rtl' : 'ltr',
    };
    const job = await createPrintTemplateJob(data, settings, format, template.id);
    await printTemplateJob(job);
    return;
  }

  const reportFilePeriod =
    selectedMonth && activeReport === 'MONTHWISE_SUMMARY'
      ? selectedMonth
      : dateBounds.start && dateBounds.end
        ? dateBounds.start === dateBounds.end
          ? dateBounds.start
          : `${dateBounds.start}-to-${dateBounds.end}`
        : new Date().toISOString().slice(0, 10);
  const fileName =
    selectedMonth && activeReport === 'MONTHWISE_SUMMARY'
      ? `monthly-detail-report-${reportFilePeriod}.pdf`
      : `${activeReport.toLowerCase()}-report-${reportFilePeriod}.pdf`;

  const { html, landscape } = buildFormalReportHtml(printInput);

  if (window.electronAPI?.exportDesignPdf) {
    await window.electronAPI.exportDesignPdf({
      fileName,
      html,
      pageSize: landscape
        ? { width: 297000, height: 210000 }
        : { width: 210000, height: 297000 },
    });
    return;
  }

  printFormalReportHtml(html);
}
