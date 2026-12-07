import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx-js-style';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Boxes,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  History,
  Landmark,
  Layers,
  Percent,
  QrCode,
  Receipt,
  Scale,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import * as ZatcaModule from './ZatcaSubmissionsReport';
import { useLanguage } from '../i18n/LanguageContext';
import { AppDateInput } from './AppDateInput';
import {
  getInvoiceDateTime,
  matchesDateBounds,
  resolveDateBounds,
  toLocalDateKey,
  type DateFilter,
} from '../utils/dateFilters';
import { getPaymentMethods } from '../utils/paymentMethods';
import {
  getCashbookAccountImpacts,
  isCashbookOpeningBalanceInitial,
} from '../utils/cashbookAccounting';
import { getSaleAppliedPayment } from '../utils/saleBalances';
import { getPaymentAccountKind } from '../utils/cashbookAccounting';
import { CashbookView } from './reports/CashbookView';
import { DailySummarySection } from './reports/DailySummarySection';
import { DetailedSalesSection } from './reports/DetailedSalesSection';
import { VatReturnSection, computeVatReturnSummary } from './reports/VatReturnSection';
import {
  OutstandingAgingSection,
  computeOutstandingAging,
} from './reports/OutstandingAgingSection';
import { FinancialStatementsSection } from './reports/FinancialStatementsSection';
import {
  GrossProfitSection,
  computeGrossProfitReport,
  type GrossProfitGroupBy,
} from './reports/GrossProfitSection';
import {
  LowStockSection,
  StockMovementSection,
  StockValuationSection,
  computeLowStock,
  computeStockMovement,
  computeStockValuation,
} from './reports/InventoryReportsSection';
import { MonthwiseSummarySection } from './reports/MonthwiseSummarySection';
import { buildFinancialStatements } from './reports/financialStatements';
import {
  ReportTable,
  SummaryMetricStrip,
} from './reports/ReportShared';
import {
  buildBankMovements,
  buildCashierBreakdown,
  buildCashMovements,
  buildDailyCashRows,
  buildDatewiseRows,
  buildMonthwiseRows,
  buildPaymentBreakdown,
  buildProductBreakdown,
  buildPurchaseVendorRows,
  buildTaxRows,
  dateKeyFor,
  formatMonthLabel,
  formatPeriodDate,
  getBankBalanceBeforeDate,
  getDateFilterLabel,
  isDateInBounds,
  shiftDateKey,
} from './reports/reportCalculations';
import {
  createReportWorkbook,
  exportReportPdf,
} from './reports/reportExports';
import {
  buildFormalReportHtml,
  printFormalReportHtml,
  type PrintDocumentInput,
} from './reports/reportPrintDocument';
import type {
  CashbookTab,
  LedgerLine,
  ReportCategoryId,
  ReportMetric,
  ReportTab,
  ReportsViewProps,
} from './reports/types';

export type { CashbookTab, ReportTab } from './reports/types';

const { ZatcaSubmissionsReport } = ZatcaModule;

interface ReportNavItem {
  id: ReportTab;
  category: ReportCategoryId;
  label: string;
  labelAr: string;
  description: string;
  descriptionAr: string;
  icon: typeof BarChart3;
}

const REPORT_CATEGORIES: Array<{
  id: ReportCategoryId;
  label: string;
  labelAr: string;
}> = [
  { id: 'OVERVIEW', label: 'Summary', labelAr: 'الملخص' },
  { id: 'SALES', label: 'Sales & Analytics', labelAr: 'المبيعات والتحليلات' },
  { id: 'PURCHASES', label: 'Purchases', labelAr: 'المشتريات' },
  { id: 'INVENTORY', label: 'Inventory', labelAr: 'المخزون' },
  { id: 'TAX', label: 'Tax & Compliance', labelAr: 'الضرائب والامتثال' },
  { id: 'ACCOUNTING', label: 'Accounting', labelAr: 'المحاسبة' },
];

const REPORT_NAV_ITEMS: ReportNavItem[] = [
  {
    id: 'DAILY_SUMMARY',
    category: 'OVERVIEW',
    label: 'Daily Summary',
    labelAr: 'الملخص اليومي',
    description: 'All daily transactions, cash flow & balances',
    descriptionAr: 'جميع معاملات اليوم وحركة النقد والأرصدة',
    icon: CalendarDays,
  },
  {
    id: 'MONTHWISE_SUMMARY',
    category: 'OVERVIEW',
    label: 'Monthly Summary',
    labelAr: 'الملخص الشهري',
    description: 'Monthly totals with detail drill-down',
    descriptionAr: 'الإجماليات الشهرية مع التفاصيل',
    icon: TrendingUp,
  },
  {
    id: 'DETAILED_SALES',
    category: 'SALES',
    label: 'Detailed Sales',
    labelAr: 'تفاصيل المبيعات',
    description: 'Invoice register with payment & customer filters',
    descriptionAr: 'سجل الفواتير مع فلاتر الدفع والعملاء',
    icon: FileText,
  },
  {
    id: 'SALES_BREAKDOWN',
    category: 'SALES',
    label: 'Sales Breakdown',
    labelAr: 'تحليل المبيعات',
    description: 'By payment method, cashier & product',
    descriptionAr: 'حسب طريقة الدفع والكاشير والصنف',
    icon: Layers,
  },
  {
    id: 'GROSS_PROFIT_MARGIN',
    category: 'SALES',
    label: 'Gross Profit & Margin',
    labelAr: 'مجمل الربح والهامش',
    description: 'Net sales vs. COGS & margin % by item',
    descriptionAr: 'صافي المبيعات مقابل التكلفة ونسبة الهامش',
    icon: Percent,
  },
  {
    id: 'PURCHASE_SUMMARY',
    category: 'PURCHASES',
    label: 'Purchase Summary',
    labelAr: 'ملخص المشتريات',
    description: 'Purchase invoices & vendor balances',
    descriptionAr: 'فواتير المشتريات وأرصدة الموردين',
    icon: ShoppingBag,
  },
  {
    id: 'STOCK_VALUATION',
    category: 'INVENTORY',
    label: 'Stock Valuation',
    labelAr: 'تقييم المخزون',
    description: 'On-hand qty, cost value & retail value',
    descriptionAr: 'الكميات المتوفرة وقيمتها بالتكلفة والبيع',
    icon: Boxes,
  },
  {
    id: 'LOW_STOCK',
    category: 'INVENTORY',
    label: 'Low Stock & Reorder',
    labelAr: 'المخزون المنخفض والطلب',
    description: 'Items at/below reorder level & last supplier',
    descriptionAr: 'الأصناف المنخفضة والنافدة وآخر مورد',
    icon: AlertTriangle,
  },
  {
    id: 'STOCK_MOVEMENT',
    category: 'INVENTORY',
    label: 'Item Stock Card',
    labelAr: 'بطاقة حركة الصنف',
    description: 'Chronological IN/OUT bin card per item',
    descriptionAr: 'حركة الوارد والصادر والرصيد التراكمي للصنف',
    icon: History,
  },
  {
    id: 'TAX',
    category: 'TAX',
    label: 'Tax Invoice Register',
    labelAr: 'سجل فواتير الضريبة',
    description: 'Daily VAT collected, refunded & net',
    descriptionAr: 'الضريبة اليومية المحصلة والمستردة والصافي',
    icon: Receipt,
  },
  {
    id: 'VAT_RETURN',
    category: 'TAX',
    label: 'VAT Return',
    labelAr: 'الإقرار الضريبي (VAT)',
    description: 'Output VAT, input VAT & net payable',
    descriptionAr: 'ضريبة المخرجات والمدخلات وصافي المستحق',
    icon: Scale,
  },
  {
    id: 'ZATCA_SUBMISSIONS',
    category: 'TAX',
    label: 'ZATCA Submissions',
    labelAr: 'إرسالات فاتورة (ZATCA)',
    description: 'Phase 2 e-invoice clearance & logs',
    descriptionAr: 'حالة إرسال الفواتير الإلكترونية',
    icon: QrCode,
  },
  {
    id: 'OUTSTANDING_AGING',
    category: 'ACCOUNTING',
    label: 'Outstanding & Aging',
    labelAr: 'الذمم وأعمار الديون',
    description: 'Receivables & payables aging (0–30–60–90+)',
    descriptionAr: 'تحليل أعمار ذمم العملاء والموردين',
    icon: BarChart3,
  },
  {
    id: 'TRIAL_BALANCE',
    category: 'ACCOUNTING',
    label: 'Trial Balance',
    labelAr: 'ميزان المراجعة',
    description: 'Debit & credit balances across accounts',
    descriptionAr: 'الأرصدة المدينة والدائنة للحسابات',
    icon: Scale,
  },
  {
    id: 'PROFIT_AND_LOSS',
    category: 'ACCOUNTING',
    label: 'Profit & Loss A/c',
    labelAr: 'قائمة الدخل (الأرباح والخسائر)',
    description: 'Revenue, COGS, expenses & net profit',
    descriptionAr: 'الإيرادات والتكلفة والمصروفات وصافي الربح',
    icon: TrendingUp,
  },
  {
    id: 'BALANCE_SHEET',
    category: 'ACCOUNTING',
    label: 'Balance Sheet',
    labelAr: 'الميزانية العمومية',
    description: 'Assets, liabilities & owner’s equity',
    descriptionAr: 'الأصول والالتزامات وحقوق الملكية',
    icon: Landmark,
  },
  {
    id: 'LEDGER',
    category: 'ACCOUNTING',
    label: 'Account Ledger',
    labelAr: 'دفتر الحسابات',
    description: 'Customer, vendor, cash & bank statements',
    descriptionAr: 'كشوف حسابات العملاء والموردين والنقدية',
    icon: BookOpen,
  },
];

export const ReportsView: React.FC<ReportsViewProps> = (props) => {
  if (props.mode === 'cashbook') {
    return <CashbookView {...props} />;
  }

  return <ReportsWorkspace {...props} />;
};

const ReportsWorkspace: React.FC<ReportsViewProps> = ({
  sales,
  returnVouchers,
  purchases,
  purchaseReturnVouchers = [],
  goodsReceipts = [],
  repackings = [],
  scrapBuyings = [],
  customers = [],
  vendors = [],
  products = [],
  ledgerOpeningBalances = [],
  bankAccountNames = [],
  cashbookEntries,
  cashbookOpeningBalance,
  initialReport,
  ledgerView,
  settings,
}) => {
  const { isRtl } = useLanguage();
  const currency = isRtl ? 'ر.س ' : settings.currencySymbol || 'SAR ';

  const [activeReport, setActiveReport] = useState<ReportTab>(
    initialReport ?? 'DAILY_SUMMARY'
  );
  const activeCategoryId =
    REPORT_NAV_ITEMS.find((item) => item.id === activeReport)?.category ?? 'OVERVIEW';
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({
    [activeCategoryId]: true,
  });

  useEffect(() => {
    setExpandedCategories({ [activeCategoryId]: true });
  }, [activeCategoryId]);

  const toggleCategory = (categoryId: string) => {
    const willExpand = !expandedCategories[categoryId];
    setExpandedCategories(willExpand ? { [categoryId]: true } : {});
  };
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);

  useEffect(() => {
    if (initialReport) {
      setActiveReport(initialReport);
      setSelectedMonth(null);
      setQuery('');
    }
  }, [initialReport]);

  const [dateFilter, setDateFilter] = useState<DateFilter>('TODAY');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedDay, setSelectedDay] = useState(toLocalDateKey(new Date()));
  const [salesPaymentFilter, setSalesPaymentFilter] = useState('ALL');
  const [salesCustomerFilter, setSalesCustomerFilter] = useState('ALL');
  const [purchaseVendorFilter, setPurchaseVendorFilter] = useState('ALL');
  const [stockCategoryFilter, setStockCategoryFilter] = useState('ALL');
  const [stockBrandFilter, setStockBrandFilter] = useState('ALL');
  const [stockStatusFilter, setStockStatusFilter] = useState<'ALL' | 'IN_STOCK' | 'OUT_OF_STOCK'>('ALL');
  const [stockSearch, setStockSearch] = useState('');
  const [lowStockMode, setLowStockMode] = useState<'ALL' | 'OUT_ONLY'>('ALL');
  const [lowStockCategoryFilter, setLowStockCategoryFilter] = useState('ALL');
  const [lowStockSearch, setLowStockSearch] = useState('');
  const [stockCardProductId, setStockCardProductId] = useState<number | null>(null);
  const [grossProfitGroupBy, setGrossProfitGroupBy] = useState<GrossProfitGroupBy>('PRODUCT');
  const [query, setQuery] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const selectReport = (reportId: ReportTab) => {
    setActiveReport(reportId);
    setSelectedMonth(null);
    setQuery('');
    if (reportId === 'MONTHWISE_SUMMARY' || reportId === 'STOCK_MOVEMENT') {
      setDateFilter('ALL');
      setDateFrom('');
      setDateTo('');
    }
  };

  const effectiveCashOpeningBalance = useMemo(() => {
    if (cashbookOpeningBalance) return cashbookOpeningBalance;
    const ledgerCash = ledgerOpeningBalances.find((b) => b.accountKey === 'CASH');
    return ledgerCash
      ? { entryDate: ledgerCash.entryDate, amount: ledgerCash.amount, updatedAt: '' }
      : null;
  }, [cashbookOpeningBalance, ledgerOpeningBalances]);

  const firstCashActivityDate = useMemo(
    () =>
      [
        ...sales
          .filter(
            (sale) =>
              sale.status === 'COMPLETED' &&
              getPaymentAccountKind(sale.paymentMethod, bankAccountNames) === 'CASH' &&
              getSaleAppliedPayment(sale) > 0
          )
          .map((sale) => dateKeyFor(sale.invoiceDate || sale.createdAt)),
        ...returnVouchers
          .filter((voucher) => getPaymentAccountKind(voucher.paymentMethod, bankAccountNames) === 'CASH')
          .map((voucher) => dateKeyFor(voucher.createdAt)),
        ...cashbookEntries
          .filter((entry) => getCashbookAccountImpacts(entry, bankAccountNames).CASH !== 0)
          .map((entry) => entry.entryDate),
      ]
        .filter(Boolean)
        .sort()[0] || null,
    [bankAccountNames, cashbookEntries, returnVouchers, sales]
  );

  const openingBalanceIsInitial = isCashbookOpeningBalanceInitial(
    effectiveCashOpeningBalance,
    firstCashActivityDate ? [firstCashActivityDate] : []
  );

  const isSingleDaySummary = activeReport === 'DAILY_SUMMARY';
  const dateBounds = useMemo(
    () =>
      isSingleDaySummary
        ? { start: selectedDay, end: selectedDay }
        : resolveDateBounds(dateFilter, dateFrom, dateTo),
    [dateFilter, dateFrom, dateTo, isSingleDaySummary, selectedDay]
  );

  const completedSales = useMemo(
    () =>
      sales.filter(
        (sale) =>
          sale.status === 'COMPLETED' &&
          matchesDateBounds(sale.invoiceDate || sale.createdAt, dateBounds)
      ),
    [sales, dateBounds]
  );

  const detailedSalesPaymentOptions = useMemo(
    () =>
      getPaymentMethods([
        ...(settings.paymentMethods || []),
        ...sales.map((sale) => sale.paymentMethod),
      ]),
    [sales, settings.paymentMethods]
  );

  const detailedSalesCustomerOptions = useMemo(
    () =>
      Array.from(
        new Set(
          sales
            .filter((sale) => sale.status === 'COMPLETED')
            .map((sale) => sale.customerName)
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b)),
    [sales]
  );

  const filteredDetailedSales = useMemo(() => {
    const search = query.trim().toLowerCase();
    return completedSales.filter(
      (sale) =>
        (salesPaymentFilter === 'ALL' || sale.paymentMethod === salesPaymentFilter) &&
        (salesCustomerFilter === 'ALL' || sale.customerName === salesCustomerFilter) &&
        (!search ||
          [sale.receiptNumber, sale.customerName, sale.cashierName, sale.paymentMethod].some(
            (v) => v.toLowerCase().includes(search)
          ))
    );
  }, [completedSales, salesPaymentFilter, salesCustomerFilter, query]);

  const detailedSalesTotals = useMemo(
    () =>
      filteredDetailedSales.reduce(
        (totals, sale) => ({
          total: totals.total + sale.total,
          discount: totals.discount + sale.discountAmount,
          tax: totals.tax + sale.taxAmount,
        }),
        { total: 0, discount: 0, tax: 0 }
      ),
    [filteredDetailedSales]
  );

  const filteredReturns = useMemo(
    () =>
      returnVouchers.filter((voucher) =>
        isDateInBounds(dateKeyFor(voucher.createdAt), dateBounds)
      ),
    [returnVouchers, dateBounds]
  );

  const filteredPurchases = useMemo(
    () =>
      purchases.filter((purchase) =>
        isDateInBounds(dateKeyFor(purchase.receivedDate || purchase.createdAt), dateBounds)
      ),
    [purchases, dateBounds]
  );

  const purchaseVendorOptions = useMemo(
    () =>
      Array.from(
        new Set(purchases.map((purchase) => purchase.vendorName).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b)),
    [purchases]
  );

  const filteredPurchaseList = useMemo(() => {
    const search = query.trim().toLowerCase();
    return filteredPurchases.filter(
      (purchase) =>
        (purchaseVendorFilter === 'ALL' || purchase.vendorName === purchaseVendorFilter) &&
        (!search ||
          [purchase.invoiceNumber, purchase.vendorName, purchase.paymentStatus].some((v) =>
            v.toLowerCase().includes(search)
          ))
    );
  }, [filteredPurchases, purchaseVendorFilter, query]);

  const purchaseVendorRows = useMemo(
    () => buildPurchaseVendorRows(filteredPurchaseList),
    [filteredPurchaseList]
  );

  const purchaseTotals = useMemo(
    () =>
      filteredPurchaseList.reduce(
        (totals, purchase) => ({
          total: totals.total + purchase.total,
          tax: totals.tax + purchase.taxAmount,
          paid: totals.paid + purchase.paidAmount,
          balanceDue:
            totals.balanceDue + Math.max(0, purchase.total - purchase.paidAmount),
        }),
        { total: 0, tax: 0, paid: 0, balanceDue: 0 }
      ),
    [filteredPurchaseList]
  );

  const filteredCashbookEntries = useMemo(
    () => cashbookEntries.filter((entry) => isDateInBounds(entry.entryDate, dateBounds)),
    [cashbookEntries, dateBounds]
  );

  const cashMovements = useMemo(
    () =>
      buildCashMovements(
        completedSales,
        filteredReturns,
        filteredCashbookEntries,
        bankAccountNames
      ),
    [bankAccountNames, completedSales, filteredReturns, filteredCashbookEntries]
  );

  const bankMovements = useMemo(
    () =>
      buildBankMovements(
        completedSales,
        filteredReturns,
        filteredCashbookEntries,
        bankAccountNames
      ),
    [bankAccountNames, completedSales, filteredReturns, filteredCashbookEntries]
  );

  const configuredBankOpening = useMemo(() => {
    const bankOpenings = ledgerOpeningBalances.filter(
      (item) => item.accountKey === 'BANK' || item.accountKey.startsWith('BANK:')
    );
    if (bankOpenings.length === 0) return null;
    const earliestDate = bankOpenings.reduce(
      (min, item) => (item.entryDate < min ? item.entryDate : min),
      bankOpenings[0].entryDate
    );
    const totalAmount = bankOpenings.reduce((sum, item) => sum + item.amount, 0);
    return { entryDate: earliestDate, amount: totalAmount };
  }, [ledgerOpeningBalances]);

  const dailyBankOpeningBalance = useMemo(
    () =>
      getBankBalanceBeforeDate(
        selectedDay,
        sales,
        returnVouchers,
        cashbookEntries,
        configuredBankOpening,
        bankAccountNames
      ),
    [
      bankAccountNames,
      cashbookEntries,
      configuredBankOpening,
      returnVouchers,
      sales,
      selectedDay,
    ]
  );

  const dailyBankNet = useMemo(
    () =>
      bankMovements.reduce(
        (sum, m) => sum + (m.direction === 'IN' ? m.amount : -m.amount),
        0
      ),
    [bankMovements]
  );
  const dailyBankClosingBalance = dailyBankOpeningBalance + dailyBankNet;

  const dailyCashRows = useMemo(
    () =>
      buildDailyCashRows(
        completedSales,
        filteredReturns,
        filteredCashbookEntries,
        cashMovements,
        dateBounds,
        sales,
        returnVouchers,
        cashbookEntries,
        effectiveCashOpeningBalance,
        openingBalanceIsInitial,
        bankAccountNames
      ),
    [
      bankAccountNames,
      completedSales,
      filteredReturns,
      filteredCashbookEntries,
      cashMovements,
      dateBounds,
      sales,
      returnVouchers,
      cashbookEntries,
      effectiveCashOpeningBalance,
      openingBalanceIsInitial,
    ]
  );

  const salesTotal = completedSales.reduce((sum, sale) => sum + sale.total, 0);
  const discountsTotal = completedSales.reduce(
    (sum, sale) => sum + sale.discountAmount,
    0
  );
  const salesTaxTotal = completedSales.reduce((sum, sale) => sum + sale.taxAmount, 0);
  const returnsTotal = filteredReturns.reduce(
    (sum, voucher) => sum + voucher.refundAmount,
    0
  );
  const returnedTaxTotal = filteredReturns.reduce(
    (sum, voucher) => sum + voucher.taxRefundAmount,
    0
  );
  const netSalesTotal = salesTotal - returnsTotal;

  const paymentRows = useMemo(
    () => buildPaymentBreakdown(completedSales),
    [completedSales]
  );
  const deliveryPlatformRows = useMemo(() => {
    const map = new Map<
      string,
      {
        platform: string;
        orders: number;
        gross: number;
        commission: number;
        commissionVat: number;
        netPayout: number;
      }
    >();
    for (const sale of completedSales) {
      if (!sale.deliveryPlatformId && !sale.deliveryPlatformName) continue;
      const key = sale.deliveryPlatformName || sale.deliveryPlatformId || 'Delivery App';
      const entry = map.get(key) || {
        platform: key,
        orders: 0,
        gross: 0,
        commission: 0,
        commissionVat: 0,
        netPayout: 0,
      };
      const gross = Number(sale.total || 0);
      const commission = Number(sale.deliveryCommissionAmount || 0);
      const commissionVat = Number(sale.deliveryCommissionVatAmount || 0);
      entry.orders += 1;
      entry.gross += gross;
      entry.commission += commission;
      entry.commissionVat += commissionVat;
      entry.netPayout += gross - commission - commissionVat;
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.gross - a.gross);
  }, [completedSales]);
  const cashierRows = useMemo(
    () => buildCashierBreakdown(completedSales),
    [completedSales]
  );
  const productRows = useMemo(
    () => buildProductBreakdown(completedSales, filteredReturns),
    [completedSales, filteredReturns]
  );
  const taxRows = useMemo(
    () => buildTaxRows(completedSales, filteredReturns),
    [completedSales, filteredReturns]
  );
  const visibleTaxRows = useMemo(
    () => taxRows.filter((row) => !query.trim() || row.date.includes(query.trim())),
    [taxRows, query]
  );

  const cashbookTotals = useMemo(
    () => ({
      cashSales: cashMovements
        .filter((movement) => movement.source === 'Cash sale')
        .reduce((sum, movement) => sum + movement.amount, 0),
      cashRefunds: cashMovements
        .filter((movement) => movement.source === 'Cash refund')
        .reduce((sum, movement) => sum + movement.amount, 0),
      manualIn: cashMovements
        .filter((movement) => movement.source === 'Manual' && movement.direction === 'IN')
        .reduce((sum, movement) => sum + movement.amount, 0),
      manualOut: cashMovements
        .filter((movement) => movement.source === 'Manual' && movement.direction === 'OUT')
        .reduce((sum, movement) => sum + movement.amount, 0),
    }),
    [cashMovements]
  );

  const datewiseRows = useMemo(
    () =>
      buildDatewiseRows(
        completedSales,
        filteredReturns,
        filteredPurchases,
        cashMovements
      ),
    [completedSales, filteredReturns, filteredPurchases, cashMovements]
  );

  const monthwiseRows = useMemo(
    () =>
      buildMonthwiseRows(
        datewiseRows,
        sales,
        returnVouchers,
        cashbookEntries,
        effectiveCashOpeningBalance,
        openingBalanceIsInitial,
        bankAccountNames
      ),
    [
      bankAccountNames,
      datewiseRows,
      sales,
      returnVouchers,
      cashbookEntries,
      effectiveCashOpeningBalance,
      openingBalanceIsInitial,
    ]
  );

  const selectedMonthSummary = selectedMonth
    ? monthwiseRows.find((row) => row.month === selectedMonth) || null
    : null;
  const selectedMonthDailyActivity = selectedMonth
    ? datewiseRows.filter((row) => row.date.startsWith(selectedMonth))
    : [];
  const selectedMonthSales = selectedMonth
    ? completedSales.filter((sale) =>
        dateKeyFor(sale.invoiceDate || sale.createdAt).startsWith(selectedMonth)
      )
    : [];
  const selectedMonthReturns = selectedMonth
    ? filteredReturns.filter((voucher) =>
        dateKeyFor(voucher.createdAt).startsWith(selectedMonth)
      )
    : [];
  const selectedMonthPurchases = selectedMonth
    ? filteredPurchases.filter((purchase) =>
        dateKeyFor(purchase.receivedDate || purchase.createdAt).startsWith(selectedMonth)
      )
    : [];
  const selectedMonthCashMovements = selectedMonth
    ? cashMovements.filter((movement) => movement.date.startsWith(selectedMonth))
    : [];

  const ledgerStart =
    dailyCashRows.find((row) => row.date === effectiveCashOpeningBalance?.entryDate) ||
    dailyCashRows.find((row) => row.openingBalance !== null);
  const ledgerMovements = ledgerStart
    ? cashMovements.filter((movement) => movement.date >= ledgerStart.date)
    : cashMovements;

  const groupedCashMovements = (
    source: 'Cash sale' | 'Cash refund',
    particulars: string
  ) => {
    const totals = new Map<string, number>();
    for (const movement of ledgerMovements) {
      if (movement.source === source) {
        totals.set(movement.date, (totals.get(movement.date) || 0) + movement.amount);
      }
    }
    return Array.from(totals, ([date, amount]) => ({ date, particulars, amount }));
  };

  const debitRows: LedgerLine[] = [
    ...groupedCashMovements('Cash sale', isRtl ? 'مبيعات نقدية' : 'Sales'),
    ...ledgerMovements
      .filter((movement) => movement.source === 'Manual' && movement.direction === 'IN')
      .map((movement) => ({
        date: movement.date,
        particulars: movement.description,
        amount: movement.amount,
      })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const creditRows: LedgerLine[] = ledgerMovements
    .filter((movement) => movement.source === 'Manual' && movement.direction === 'OUT')
    .map((movement) => ({
      date: movement.date,
      particulars: movement.description,
      amount: movement.amount,
    }))
    .concat(groupedCashMovements('Cash refund', isRtl ? 'مرتجعات مبيعات' : 'Sales Returns'))
    .sort((a, b) => a.date.localeCompare(b.date));

  const totalDebit = debitRows.reduce((sum, row) => sum + row.amount, 0);
  const totalCredit = creditRows.reduce((sum, row) => sum + row.amount, 0);
  const ledgerOpeningBalance = ledgerStart?.openingBalance ?? 0;
  const ledgerNetBalance = totalDebit - totalCredit;
  const ledgerClosingBalance = ledgerOpeningBalance + ledgerNetBalance;
  const ledgerNetBalanceLabel =
    selectedDay === toLocalDateKey(new Date())
      ? isRtl
        ? 'صافي حركة اليوم (+/-)'
        : "Today's Net Balance (+/-)"
      : isRtl
        ? `صافي حركة ${selectedDay} (+/-)`
        : `${selectedDay} Net Balance (+/-)`;
  const closingCashBalance = dailyCashRows.length
    ? dailyCashRows[dailyCashRows.length - 1].closingBalance ?? ledgerClosingBalance
    : ledgerClosingBalance;
  const openingBalanceAppliesToPeriod = Boolean(
    openingBalanceIsInitial &&
      effectiveCashOpeningBalance &&
      effectiveCashOpeningBalance.entryDate <= (dateBounds.end || toLocalDateKey(new Date()))
  );

  const financialStatements = useMemo(
    () =>
      buildFinancialStatements({
        sales,
        returnVouchers,
        purchases,
        completedSales,
        filteredReturns,
        filteredPurchases,
        filteredCashbookEntries,
        customers,
        vendors,
        products,
        cashbookEntries,
        cashbookOpeningBalance,
        ledgerOpeningBalances,
        bankAccountNames,
        asOfDate: dateBounds.end || toLocalDateKey(new Date()),
      }),
    [
      bankAccountNames,
      sales,
      returnVouchers,
      purchases,
      completedSales,
      filteredReturns,
      filteredPurchases,
      filteredCashbookEntries,
      customers,
      vendors,
      products,
      cashbookEntries,
      cashbookOpeningBalance,
      ledgerOpeningBalances,
      dateBounds.end,
    ]
  );

  const activeNavItem =
    REPORT_NAV_ITEMS.find((item) => item.id === activeReport) || REPORT_NAV_ITEMS[0];
  const activeCategory = REPORT_CATEGORIES.find(
    (cat) => cat.id === activeNavItem.category
  );

  const reportTitle =
    selectedMonth && activeReport === 'MONTHWISE_SUMMARY'
      ? `${isRtl ? 'التقرير التفصيلي لشهر' : 'Monthly detail report'}: ${formatMonthLabel(selectedMonth, isRtl)}`
      : isRtl
        ? activeNavItem.labelAr
        : activeNavItem.label;

  const reportPeriodLabel =
    activeReport === 'STOCK_VALUATION' || activeReport === 'LOW_STOCK'
      ? `${isRtl ? 'اعتباراً من' : 'As of'} ${formatPeriodDate(toLocalDateKey(new Date()), isRtl)}`
      : selectedMonth && activeReport === 'MONTHWISE_SUMMARY'
        ? formatMonthLabel(selectedMonth, isRtl)
        : dateBounds.start && dateBounds.end
          ? dateBounds.start === dateBounds.end
            ? formatPeriodDate(dateBounds.start, isRtl)
            : `${formatPeriodDate(dateBounds.start, isRtl)} – ${formatPeriodDate(dateBounds.end, isRtl)}`
          : dateBounds.start
            ? `${isRtl ? 'من' : 'From'} ${formatPeriodDate(dateBounds.start, isRtl)}`
            : dateBounds.end
              ? `${isRtl ? 'حتى' : 'Through'} ${formatPeriodDate(dateBounds.end, isRtl)}`
              : isRtl
                ? 'كل التواريخ'
                : 'All dates';

  const stockValuationSummary = useMemo(
    () =>
      computeStockValuation(products, {
        category: stockCategoryFilter,
        brand: stockBrandFilter,
        search: stockSearch,
        stockFilter: stockStatusFilter,
      }),
    [products, stockCategoryFilter, stockBrandFilter, stockSearch, stockStatusFilter]
  );

  const lowStockSummary = useMemo(
    () =>
      computeLowStock(products, purchases, {
        mode: lowStockMode,
        category: lowStockCategoryFilter,
        search: lowStockSearch,
      }),
    [products, purchases, lowStockMode, lowStockCategoryFilter, lowStockSearch]
  );

  const selectedStockCardProduct = useMemo(
    () =>
      stockCardProductId === null
        ? null
        : products.find((p) => p.id === stockCardProductId) ?? null,
    [products, stockCardProductId]
  );

  const stockMovementSummary = useMemo(
    () =>
      computeStockMovement({
        product: selectedStockCardProduct,
        sales,
        returnVouchers,
        purchases,
        purchaseReturnVouchers,
        goodsReceipts,
        repackings,
        scrapBuyings,
        startDate: dateBounds.start || '',
        endDate: dateBounds.end || '',
      }),
    [
      selectedStockCardProduct,
      sales,
      returnVouchers,
      purchases,
      purchaseReturnVouchers,
      goodsReceipts,
      repackings,
      scrapBuyings,
      dateBounds.start,
      dateBounds.end,
    ]
  );

  const grossProfitSummary = useMemo(
    () =>
      computeGrossProfitReport({
        completedSales,
        filteredReturns,
        products,
        groupBy: grossProfitGroupBy,
      }),
    [completedSales, filteredReturns, products, grossProfitGroupBy]
  );

  const handleExportExcel = () => {
    setExportError(null);
    try {
      const workbook = createReportWorkbook({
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
        cashbookEntryTotals: { cashIn: 0, cashOut: 0 },
        cashbookTransactions: [],
        debitRows,
        creditRows,
        totalDebit,
        totalCredit,
        ledgerClosingBalance,
        closingCashBalance,
        bankMovements,
        bankOpeningBalance: dailyBankOpeningBalance,
        bankClosingBalance: dailyBankClosingBalance,
        financialStatements,
        stockValuationSummary,
        lowStockSummary,
        stockMovementSummary,
        grossProfitSummary,
        grossProfitGroupBy,
      });
      XLSX.writeFile(
        workbook,
        selectedMonth && activeReport === 'MONTHWISE_SUMMARY'
          ? `monthly-detail-report-${selectedMonth}.xlsx`
          : `${activeReport.toLowerCase()}-report-${new Date().toISOString().slice(0, 10)}.xlsx`
      );
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : 'Failed to export report to Excel.'
      );
    }
  };

  const buildPrintInput = (): PrintDocumentInput => ({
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
    bankOpeningBalance: dailyBankOpeningBalance,
    bankClosingBalance: dailyBankClosingBalance,
    financialStatements,
    stockValuationSummary,
    lowStockSummary,
    stockMovementSummary,
    grossProfitSummary,
    grossProfitGroupBy,
  });

  const handlePrintReport = () => {
    setExportError(null);
    const { html } = buildFormalReportHtml(buildPrintInput());
    printFormalReportHtml(html);
  };

  const handleExportPdf = async () => {
    setExportError(null);
    setExportingPdf(true);
    try {
      await exportReportPdf({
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
        printInput: buildPrintInput(),
      });
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : 'Failed to export report PDF.'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const summaryMetrics: ReportMetric[] = useMemo(() => {
    if (activeReport === 'DETAILED_SALES') {
      return [
        {
          label: isRtl ? 'عدد الفواتير' : 'Invoices',
          value: String(filteredDetailedSales.length),
        },
        {
          label: isRtl ? 'إجمالي المبيعات' : 'Sales total',
          value: `${currency}${detailedSalesTotals.total.toFixed(2)}`,
        },
        {
          label: isRtl ? 'الخصومات' : 'Discounts',
          value: `${currency}${detailedSalesTotals.discount.toFixed(2)}`,
        },
        {
          label: isRtl ? 'ضريبة القيمة المضافة' : 'VAT',
          value: `${currency}${detailedSalesTotals.tax.toFixed(2)}`,
        },
      ];
    }
    if (activeReport === 'SALES_BREAKDOWN') {
      return [
        {
          label: isRtl ? 'إجمالي المبيعات' : 'Gross sales',
          value: `${currency}${salesTotal.toFixed(2)}`,
        },
        {
          label: isRtl ? 'الخصومات' : 'Discounts',
          value: `${currency}${discountsTotal.toFixed(2)}`,
        },
        {
          label: isRtl ? 'المرتجعات' : 'Refunds',
          value: `${currency}${returnsTotal.toFixed(2)}`,
          valueClassName: 'text-rose-700',
        },
        {
          label: isRtl ? 'صافي المبيعات' : 'Net sales',
          value: `${currency}${netSalesTotal.toFixed(2)}`,
          valueClassName: 'text-emerald-700',
        },
      ];
    }
    if (activeReport === 'GROSS_PROFIT_MARGIN') {
      const gp = grossProfitSummary;
      return [
        {
          label: isRtl ? 'صافي المبيعات (بدون ضريبة)' : 'Net sales (excl. VAT)',
          value: `${currency}${gp.totalNetSales.toFixed(2)}`,
        },
        {
          label: isRtl ? 'تكلفة البضاعة (COGS)' : 'Total COGS',
          value: `${currency}${gp.totalCogs.toFixed(2)}`,
        },
        {
          label: isRtl ? 'مجمل الربح' : 'Gross profit',
          value: `${gp.totalGrossProfit < 0 ? '-' : ''}${currency}${Math.abs(gp.totalGrossProfit).toFixed(2)}`,
          valueClassName: gp.totalGrossProfit >= 0 ? 'text-emerald-700' : 'text-rose-700',
        },
        {
          label: isRtl ? 'هامش الربح الإجمالي' : 'Overall margin',
          value: `${gp.overallMarginPct.toFixed(1)}%`,
          valueClassName: gp.overallMarginPct >= 0 ? 'text-blue-700' : 'text-rose-700',
        },
      ];
    }
    if (activeReport === 'STOCK_VALUATION') {
      const sv = stockValuationSummary;
      return [
        {
          label: isRtl ? 'الأصناف / الوحدات' : 'SKUs / Units',
          value: `${sv.totalSkus} / ${Number.isInteger(sv.totalUnits) ? sv.totalUnits : sv.totalUnits.toFixed(1)}`,
        },
        {
          label: isRtl ? 'قيمة المخزون بالتكلفة' : 'Value at cost',
          value: `${currency}${sv.totalCostValue.toFixed(2)}`,
          valueClassName: 'text-slate-900',
        },
        {
          label: isRtl ? 'قيمة المخزون بسعر البيع' : 'Value at retail',
          value: `${currency}${sv.totalRetailValue.toFixed(2)}`,
          valueClassName: 'text-blue-700',
        },
        {
          label: isRtl ? 'الهامش المتوقع' : 'Potential margin',
          value: `${currency}${sv.totalPotentialMargin.toFixed(2)}`,
          valueClassName: sv.totalPotentialMargin >= 0 ? 'text-emerald-700' : 'text-rose-700',
        },
      ];
    }
    if (activeReport === 'LOW_STOCK') {
      const ls = lowStockSummary;
      return [
        {
          label: isRtl ? 'أصناف نفدت تماماً' : 'Out of stock',
          value: String(ls.outOfStockCount),
          valueClassName: ls.outOfStockCount > 0 ? 'text-rose-700' : 'text-slate-900',
        },
        {
          label: isRtl ? 'أصناف منخفضة' : 'Low stock',
          value: String(ls.lowStockCount),
          valueClassName: ls.lowStockCount > 0 ? 'text-amber-700' : 'text-slate-900',
        },
        {
          label: isRtl ? 'إجمالي الكمية المقترحة' : 'Suggested reorder qty',
          value: Number.isInteger(ls.totalSuggestedQty)
            ? String(ls.totalSuggestedQty)
            : ls.totalSuggestedQty.toFixed(1),
          valueClassName: 'text-blue-700',
        },
        {
          label: isRtl ? 'التكلفة التقديرية للطلب' : 'Est. reorder cost',
          value: `${currency}${ls.totalEstimatedCost.toFixed(2)}`,
        },
      ];
    }
    if (activeReport === 'STOCK_MOVEMENT') {
      const sm = stockMovementSummary;
      const u = sm.product?.unit || 'pcs';
      return [
        {
          label: isRtl ? 'الرصيد الافتتاحي' : 'Opening stock',
          value: sm.product ? `${sm.openingQty} ${u}` : '—',
        },
        {
          label: isRtl ? 'إجمالي الوارد (+)' : 'Total In (+)',
          value: sm.product ? `+${sm.totalIn} ${u}` : '—',
          valueClassName: 'text-emerald-700',
        },
        {
          label: isRtl ? 'إجمالي الصادر (-)' : 'Total Out (-)',
          value: sm.product ? `-${sm.totalOut} ${u}` : '—',
          valueClassName: 'text-rose-700',
        },
        {
          label: isRtl ? 'الرصيد الختامي' : 'Closing stock',
          value: sm.product ? `${sm.closingQty} ${u}` : '—',
          valueClassName: 'text-blue-700',
        },
      ];
    }
    if (activeReport === 'PURCHASE_SUMMARY') {
      return [
        {
          label: isRtl ? 'فواتير المشتريات' : 'Purchase invoices',
          value: String(filteredPurchaseList.length),
        },
        {
          label: isRtl ? 'إجمالي المشتريات' : 'Total purchases',
          value: `${currency}${purchaseTotals.total.toFixed(2)}`,
        },
        {
          label: isRtl ? 'المبلغ المدفوع' : 'Paid amount',
          value: `${currency}${purchaseTotals.paid.toFixed(2)}`,
          valueClassName: 'text-emerald-700',
        },
        {
          label: isRtl ? 'المتبقي للموردين' : 'Balance due',
          value: `${currency}${purchaseTotals.balanceDue.toFixed(2)}`,
          valueClassName:
            purchaseTotals.balanceDue > 0 ? 'text-amber-700' : 'text-slate-900',
        },
      ];
    }
    if (activeReport === 'VAT_RETURN') {
      const vat = computeVatReturnSummary(completedSales, filteredReturns, filteredPurchases);
      return [
        {
          label: isRtl ? 'ضريبة المخرجات' : 'Output VAT (Sales)',
          value: `${currency}${vat.netOutputVat.toFixed(2)}`,
        },
        {
          label: isRtl ? 'ضريبة المدخلات' : 'Input VAT (Purchases)',
          value: `${currency}${vat.netInputVat.toFixed(2)}`,
          valueClassName: 'text-emerald-700',
        },
        {
          label: vat.netVatDue >= 0
            ? (isRtl ? 'صافي الضريبة المستحقة' : 'Net VAT payable')
            : (isRtl ? 'رصيد ضريبي مسترد' : 'Net VAT credit'),
          value: `${currency}${vat.netVatDue.toFixed(2)}`,
          valueClassName: vat.netVatDue >= 0 ? 'text-blue-700' : 'text-emerald-700',
        },
      ];
    }
    if (activeReport === 'TAX') {
      const netTax = salesTaxTotal - returnedTaxTotal;
      return [
        {
          label: isRtl ? 'ضريبة المبيعات المحصلة' : 'Sales tax collected',
          value: `${currency}${salesTaxTotal.toFixed(2)}`,
        },
        {
          label: isRtl ? 'ضريبة المرتجعات' : 'Tax refunded',
          value: `${currency}${returnedTaxTotal.toFixed(2)}`,
          valueClassName: 'text-rose-700',
        },
        {
          label: isRtl ? 'صافي الضريبة المستحقة' : 'Net tax payable',
          value: `${currency}${netTax.toFixed(2)}`,
          valueClassName: netTax >= 0 ? 'text-blue-700' : 'text-rose-700',
        },
      ];
    }
    if (activeReport === 'OUTSTANDING_AGING') {
      const aging = computeOutstandingAging(sales, purchases);
      const totalOverdue90 = aging.receivables.totals.b90_plus + aging.payables.totals.b90_plus;
      return [
        {
          label: isRtl ? 'ذمم العملاء (المستحقة)' : 'Receivables (Customers)',
          value: `${currency}${aging.receivables.totals.totalDue.toFixed(2)}`,
          valueClassName: 'text-blue-700',
        },
        {
          label: isRtl ? 'ذمم الموردين (المستحقة)' : 'Payables (Vendors)',
          value: `${currency}${aging.payables.totals.totalDue.toFixed(2)}`,
          valueClassName: 'text-amber-700',
        },
        {
          label: isRtl ? 'متأخرات +90 يوم' : 'Overdue 90+ Days',
          value: `${currency}${totalOverdue90.toFixed(2)}`,
          valueClassName: totalOverdue90 > 0 ? 'text-rose-700' : 'text-slate-900',
        },
      ];
    }
    if (activeReport === 'TRIAL_BALANCE') {
      const tb = financialStatements.trialBalance;
      return [
        {
          label: isRtl ? 'عدد الحسابات' : 'Active accounts',
          value: String(tb.rows.length),
        },
        {
          label: isRtl ? 'إجمالي المدين' : 'Total Debit (Dr)',
          value: `${currency}${tb.totalDebit.toFixed(2)}`,
        },
        {
          label: isRtl ? 'إجمالي الدائن' : 'Total Credit (Cr)',
          value: `${currency}${tb.totalCredit.toFixed(2)}`,
        },
        {
          label: isRtl ? 'حالة التوازن' : 'Status',
          value: tb.isBalanced
            ? isRtl
              ? 'متوازن'
              : 'Balanced'
            : isRtl
              ? 'غير متوازن'
              : 'Unbalanced',
          valueClassName: tb.isBalanced ? 'text-emerald-700' : 'text-amber-700',
        },
      ];
    }
    if (activeReport === 'PROFIT_AND_LOSS') {
      const pl = financialStatements.profitAndLoss;
      return [
        {
          label: isRtl ? 'صافي المبيعات' : 'Net sales (excl. VAT)',
          value: `${currency}${pl.netSales.toFixed(2)}`,
        },
        {
          label: isRtl ? 'إجمالي الربح' : 'Gross profit',
          value: `${currency}${pl.grossProfit.toFixed(2)}`,
          valueClassName: pl.grossProfit >= 0 ? 'text-emerald-700' : 'text-rose-700',
        },
        {
          label: isRtl ? 'المصروفات التشغيلية' : 'Operating expenses',
          value: `${currency}${pl.totalOperatingExpenses.toFixed(2)}`,
          valueClassName: 'text-rose-700',
        },
        {
          label: isRtl ? 'صافي الربح / الخسارة' : 'Net profit / (loss)',
          value: `${currency}${pl.netProfit.toFixed(2)}`,
          valueClassName: pl.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700',
        },
      ];
    }
    if (activeReport === 'BALANCE_SHEET') {
      const bs = financialStatements.balanceSheet;
      return [
        {
          label: isRtl ? 'إجمالي الأصول' : 'Total Assets',
          value: `${currency}${bs.totalAssets.toFixed(2)}`,
          valueClassName: 'text-blue-700',
        },
        {
          label: isRtl ? 'إجمالي الالتزامات' : 'Total Liabilities',
          value: `${currency}${bs.totalLiabilities.toFixed(2)}`,
        },
        {
          label: isRtl ? 'إجمالي حقوق الملكية' : "Total Owner's Equity",
          value: `${currency}${bs.totalEquity.toFixed(2)}`,
          valueClassName: 'text-emerald-700',
        },
        {
          label: isRtl ? 'الالتزامات + الملكية' : 'Liabilities + Equity',
          value: `${currency}${bs.totalLiabilitiesAndEquity.toFixed(2)}`,
        },
      ];
    }
    return [
      {
        label: isRtl ? 'إجمالي المبيعات' : 'Gross sales',
        value: `${currency}${salesTotal.toFixed(2)}`,
      },
      {
        label: isRtl ? 'عدد الفواتير' : 'Sales invoices',
        value: String(completedSales.length),
      },
      {
        label: isRtl ? 'المبالغ المستردة' : 'Refunds',
        value: `${currency}${returnsTotal.toFixed(2)}`,
        valueClassName: 'text-rose-700',
      },
      {
        label: isRtl ? 'صافي المبيعات' : 'Net sales',
        value: `${currency}${netSalesTotal.toFixed(2)}`,
        valueClassName: 'text-emerald-700',
      },
    ];
  }, [
    activeReport,
    completedSales.length,
    currency,
    detailedSalesTotals,
    discountsTotal,
    filteredDetailedSales.length,
    filteredPurchaseList.length,
    isRtl,
    netSalesTotal,
    purchaseTotals,
    returnedTaxTotal,
    returnsTotal,
    salesTaxTotal,
    salesTotal,
    financialStatements,
    grossProfitSummary,
    stockValuationSummary,
    lowStockSummary,
    stockMovementSummary,
  ]);

  const isZatcaTab = activeReport === 'ZATCA_SUBMISSIONS';
  const isLedgerTab = activeReport === 'LEDGER';
  const isLiveSnapshotTab =
    activeReport === 'STOCK_VALUATION' || activeReport === 'LOW_STOCK';
  const showSearchInput =
    activeReport === 'TAX' ||
    activeReport === 'MONTHWISE_SUMMARY' ||
    activeReport === 'DETAILED_SALES' ||
    activeReport === 'PURCHASE_SUMMARY';

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="settings-view flex h-full min-h-0 flex-1 flex-col overflow-hidden lg:flex-row"
    >
      {/* Structured Categorized Report Sidebar (Desktop) */}
      <aside
        aria-label={isRtl ? 'دليل التقارير' : 'Report directory'}
        className="no-print hidden w-64 shrink-0 flex-col border-e border-slate-200 bg-slate-50/90 lg:flex"
      >
        <div className="border-b border-slate-200 px-4 py-3.5">
          <h1 className="text-sm font-extrabold tracking-tight text-slate-900">
            {isRtl ? 'مركز التقارير' : 'Reports Center'}
          </h1>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {isRtl
              ? 'تقارير مالية وتشغيلية منظمة'
              : 'Organized financial & operational reports'}
          </p>
        </div>
        <nav className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
          {REPORT_CATEGORIES.map((category) => {
            const items = REPORT_NAV_ITEMS.filter(
              (item) => item.category === category.id
            );
            const isExpanded = Boolean(expandedCategories[category.id]);
            const hasActiveItem = category.id === activeCategoryId;
            const CategoryIcon = items[0]?.icon ?? BarChart3;
            return (
              <div key={category.id} className="rounded-xl border border-transparent">
                <button
                  type="button"
                  onClick={() => {
                    if (items.length === 1) {
                      selectReport(items[0].id);
                      return;
                    }
                    toggleCategory(category.id);
                  }}
                  aria-expanded={isExpanded}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-bold transition-colors ${
                    hasActiveItem
                      ? 'bg-blue-50/90 text-blue-900'
                      : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                        hasActiveItem
                          ? 'bg-blue-700 text-white'
                          : 'bg-white text-slate-600 ring-1 ring-slate-200'
                      }`}
                    >
                      <CategoryIcon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="truncate">
                      {isRtl ? category.labelAr : category.label}
                    </span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
                      isExpanded ? 'rotate-180 text-slate-600' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {isExpanded && (
                  <div className="mt-1 ms-3.5 space-y-0.5 border-s border-slate-200 ps-2.5 pb-1">
                    {items.map((item) => {
                      const Icon = item.icon;
                      const active = activeReport === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-current={active ? 'page' : undefined}
                          onClick={() => selectReport(item.id)}
                          className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-start transition ${
                            active
                              ? 'border border-blue-200 bg-white text-blue-700 shadow-xs'
                              : 'border border-transparent text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                          }`}
                        >
                          <Icon
                            className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                              active ? 'text-blue-700' : 'text-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-semibold">
                              {isRtl ? item.labelAr : item.label}
                            </span>
                            <span className="block truncate text-[10px] text-slate-500">
                              {isRtl ? item.descriptionAr : item.description}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </aside>

      {/* Mobile / Tablet Compact Groupwise Report Selector */}
      <nav
        aria-label={isRtl ? 'أقسام التقارير' : 'Report sections'}
        className="no-print space-y-1.5 border-b border-slate-200 bg-slate-50 px-3 py-2 lg:hidden"
      >
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {REPORT_CATEGORIES.map((category) => {
            const isExpanded = Boolean(expandedCategories[category.id]);
            const hasActiveItem = category.id === activeCategoryId;
            return (
              <button
                key={category.id}
                type="button"
                aria-expanded={isExpanded}
                onClick={() => toggleCategory(category.id)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  isExpanded || hasActiveItem
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>{isRtl ? category.labelAr : category.label}</span>
                <ChevronDown
                  className={`h-3 w-3 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
        {REPORT_CATEGORIES.some((category) => expandedCategories[category.id]) && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {REPORT_NAV_ITEMS.filter((item) => expandedCategories[item.category]).map((item) => {
              const Icon = item.icon;
              const active = activeReport === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => selectReport(item.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-white text-blue-700 shadow-xs ring-1 ring-blue-200'
                      : 'text-slate-600 hover:bg-slate-200/60'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{isRtl ? item.labelAr : item.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </nav>

      {/* Main Report Workspace */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-50">
        {/* Sticky Top Report Toolbar */}
        <header className="no-print flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-white px-4 py-3 lg:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {activeCategory && (
                <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-blue-700">
                  {isRtl ? activeCategory.labelAr : activeCategory.label}
                </span>
              )}
              <h2 className="truncate text-base font-bold tracking-tight text-slate-900">
                {reportTitle}
              </h2>
              {!isZatcaTab && !isLedgerTab && !selectedMonth && (
                <span className="hidden rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600 sm:inline-block">
                  {reportPeriodLabel}
                </span>
              )}
            </div>
          </div>

          {!isZatcaTab && !isLedgerTab && !selectedMonth && (
            <div className="flex flex-wrap items-center gap-2">
              {isSingleDaySummary ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={isRtl ? 'اليوم السابق' : 'Previous day'}
                    title={isRtl ? 'اليوم السابق' : 'Previous day'}
                    onClick={() => setSelectedDay(shiftDateKey(selectedDay, -1))}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                  >
                    {isRtl ? (
                      <ChevronRight className="h-4 w-4" />
                    ) : (
                      <ChevronLeft className="h-4 w-4" />
                    )}
                  </button>
                  <AppDateInput
                    id="reports-summary-day"
                    value={selectedDay}
                    onChange={(nextDate) => {
                      if (nextDate) setSelectedDay(nextDate);
                    }}
                    className="min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    aria-label={isRtl ? 'اليوم التالي' : 'Next day'}
                    title={isRtl ? 'اليوم التالي' : 'Next day'}
                    onClick={() => setSelectedDay(shiftDateKey(selectedDay, 1))}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                  >
                    {isRtl ? (
                      <ChevronLeft className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </button>
                  {selectedDay !== toLocalDateKey(new Date()) && (
                    <button
                      type="button"
                      onClick={() => setSelectedDay(toLocalDateKey(new Date()))}
                      className="ms-1 inline-flex h-8 shrink-0 items-center rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      {isRtl ? 'اليوم' : 'Today'}
                    </button>
                  )}
                </div>
              ) : isLiveSnapshotTab ? (
                <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600">
                  {isRtl ? 'لقطة فورية للمخزون الحالي' : 'Live inventory snapshot'}
                </span>
              ) : (
                <>
                  <select
                    id="reports-date-filter"
                    value={dateFilter}
                    onChange={(event) => setDateFilter(event.target.value as DateFilter)}
                    aria-label={isRtl ? 'تصفية حسب التاريخ' : 'Filter by date'}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
                  >
                    {(
                      ['ALL', 'RANGE', 'TODAY', 'YESTERDAY', 'THIS_WEEK', 'THIS_MONTH'] as const
                    ).map((filter) => (
                      <option key={filter} value={filter}>
                        {getDateFilterLabel(filter, isRtl)}
                      </option>
                    ))}
                  </select>
                  {dateFilter === 'RANGE' && (
                    <>
                      <AppDateInput
                        id="reports-date-from"
                        value={dateFrom}
                        onChange={(nextDate) => {
                          setDateFrom(nextDate);
                          if (dateTo && nextDate && dateTo < nextDate) setDateTo('');
                        }}
                        className="min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <AppDateInput
                        id="reports-date-to"
                        min={dateFrom || undefined}
                        value={dateTo}
                        onChange={setDateTo}
                        className="min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </>
                  )}
                </>
              )}

              {showSearchInput && (
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={
                    activeReport === 'MONTHWISE_SUMMARY'
                      ? isRtl
                        ? 'بحث بالشهر...'
                        : 'Search month...'
                      : activeReport === 'DETAILED_SALES' ||
                          activeReport === 'PURCHASE_SUMMARY'
                        ? isRtl
                          ? 'بحث بالفاتورة أو الاسم...'
                          : 'Search invoice or party...'
                        : isRtl
                          ? 'بحث بالتاريخ...'
                          : 'Search date...'
                  }
                  className="w-40 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              )}

              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Excel</span>
              </button>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={handleExportPdf}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>
                  {exportingPdf ? (isRtl ? 'جارٍ...' : 'Exporting...') : 'PDF'}
                </span>
              </button>
            </div>
          )}
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-6">
          <div className="mx-auto max-w-[1360px] space-y-4">
            {exportError && (
              <p
                role="alert"
                className="no-print rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {exportError}
              </p>
            )}

            <main className="report-print-area space-y-4 rounded-2xl bg-slate-50 print:bg-white">
              {/* Print Heading */}
              <div className="report-print-heading hidden border-b-2 border-slate-800 pb-4 print:block">
                <div className="flex items-start justify-between gap-6">
                  <div className="flex items-start gap-4">
                    {settings.storeLogoDataUrl && (
                      <img
                        src={settings.storeLogoDataUrl}
                        alt={settings.storeName || 'Store logo'}
                        className="h-14 w-14 rounded-lg border border-slate-200 object-contain p-1"
                      />
                    )}
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-600">
                          {settings.storeName || 'aptPOS'}
                        </p>
                        {settings.storeNameAr && (
                          <span className="text-xs font-bold text-slate-500">
                            · {settings.storeNameAr}
                          </span>
                        )}
                      </div>
                      <h1 className="text-xl font-extrabold text-slate-950">
                        {reportTitle}
                      </h1>
                      <p className="text-xs font-semibold text-slate-700">
                        {isRtl ? 'الفترة' : 'Reporting Period'}: {reportPeriodLabel}
                      </p>
                      {activeReport === 'DETAILED_SALES' && (
                        <p className="text-[11px] text-slate-600">
                          {isRtl ? 'طريقة الدفع' : 'Payment'}:{' '}
                          {salesPaymentFilter === 'ALL'
                            ? isRtl
                              ? 'الكل'
                              : 'All'
                            : salesPaymentFilter}
                          {' · '}
                          {isRtl ? 'العميل' : 'Customer'}:{' '}
                          {salesCustomerFilter === 'ALL'
                            ? isRtl
                              ? 'الكل'
                              : 'All'
                            : salesCustomerFilter}
                        </p>
                      )}
                      {activeReport === 'PURCHASE_SUMMARY' && (
                        <p className="text-[11px] text-slate-600">
                          {isRtl ? 'المورد' : 'Vendor'}:{' '}
                          {purchaseVendorFilter === 'ALL'
                            ? isRtl
                              ? 'الكل'
                              : 'All'
                            : purchaseVendorFilter}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="space-y-0.5 text-end text-[11px] text-slate-600">
                    {activeCategory && (
                      <p className="font-bold uppercase tracking-wider text-blue-800">
                        {isRtl ? activeCategory.labelAr : activeCategory.label}
                      </p>
                    )}
                    {settings.address && <p>{settings.address}</p>}
                    {settings.phone && (
                      <p>
                        {isRtl ? 'الهاتف' : 'Tel'}: {settings.phone}
                      </p>
                    )}
                    {settings.taxId && (
                      <p className="font-semibold text-slate-800">
                        {isRtl ? 'الرقم الضريبي' : 'VAT / Tax ID'}: {settings.taxId}
                      </p>
                    )}
                    <p>
                      {isRtl ? 'العملة' : 'Currency'}: {settings.currencySymbol} ·{' '}
                      {isRtl ? 'تاريخ الطباعة' : 'Printed'}:{' '}
                      {new Date().toLocaleString(isRtl ? 'ar-SA' : 'en-GB')}
                    </p>
                  </div>
                </div>
              </div>

              {/* KPI Summary Strip */}
              {!isZatcaTab && !isLedgerTab && !selectedMonth && (
                <SummaryMetricStrip
                  ariaLabel={isRtl ? 'ملخص التقرير' : 'Report summary'}
                  columns={
                    activeReport === 'TAX' ||
                    activeReport === 'VAT_RETURN' ||
                    activeReport === 'OUTSTANDING_AGING'
                      ? 3
                      : 4
                  }
                  metrics={summaryMetrics}
                />
              )}

              {/* 1. DAILY SUMMARY */}
              {activeReport === 'DAILY_SUMMARY' && (
                <DailySummarySection
                  currency={currency}
                  isRtl={isRtl}
                  selectedDay={selectedDay}
                  completedSales={completedSales}
                  filteredReturns={filteredReturns}
                  filteredPurchases={filteredPurchases}
                  filteredCashbookEntries={filteredCashbookEntries}
                  paymentRows={paymentRows}
                  debitRows={debitRows}
                  creditRows={creditRows}
                  totalDebit={totalDebit}
                  totalCredit={totalCredit}
                  openingBalance={ledgerOpeningBalance}
                  netBalance={ledgerNetBalance}
                  closingBalance={ledgerClosingBalance}
                  bankMovements={bankMovements}
                  bankOpeningBalance={dailyBankOpeningBalance}
                  bankClosingBalance={dailyBankClosingBalance}
                  openingBalanceAppliesToPeriod={openingBalanceAppliesToPeriod}
                  salesTaxTotal={salesTaxTotal}
                  returnedTaxTotal={returnedTaxTotal}
                />
              )}

              {/* 2. ACCOUNT LEDGER */}
              {activeReport === 'LEDGER' && ledgerView}

              {/* 3. MONTHWISE SUMMARY */}
              {activeReport === 'MONTHWISE_SUMMARY' && (
                <MonthwiseSummarySection
                  currency={currency}
                  isRtl={isRtl}
                  query={query}
                  monthwiseRows={monthwiseRows}
                  selectedMonth={selectedMonth}
                  onSelectMonth={setSelectedMonth}
                  selectedMonthSummary={selectedMonthSummary}
                  selectedMonthDailyActivity={selectedMonthDailyActivity}
                  selectedMonthSales={selectedMonthSales}
                  selectedMonthReturns={selectedMonthReturns}
                  selectedMonthPurchases={selectedMonthPurchases}
                  selectedMonthCashMovements={selectedMonthCashMovements}
                  exportingPdf={exportingPdf}
                  onExportExcel={handleExportExcel}
                  onExportPdf={handleExportPdf}
                  onPrint={handlePrintReport}
                />
              )}

              {/* 4. DETAILED SALES */}
              {activeReport === 'DETAILED_SALES' && (
                <DetailedSalesSection
                  sales={filteredDetailedSales}
                  currency={currency}
                  isRtl={isRtl}
                  paymentFilter={salesPaymentFilter}
                  onPaymentFilterChange={setSalesPaymentFilter}
                  paymentOptions={detailedSalesPaymentOptions}
                  customerFilter={salesCustomerFilter}
                  onCustomerFilterChange={setSalesCustomerFilter}
                  customerOptions={detailedSalesCustomerOptions}
                />
              )}

              {/* 5. SALES BREAKDOWN (Payment, Cashier, Product) */}
              {activeReport === 'SALES_BREAKDOWN' && (
                <div className="space-y-4">
                  <section className="grid gap-4 xl:grid-cols-2">
                    <ReportTable
                      title={
                        isRtl
                          ? 'المبيعات حسب طريقة الدفع'
                          : 'Sales by payment method'
                      }
                      isRtl={isRtl}
                      headers={
                        isRtl
                          ? ['طريقة الدفع', 'المعاملات', 'المبيعات', 'الضريبة']
                          : ['Payment', 'Transactions', 'Sales', 'Tax']
                      }
                      rows={paymentRows.map((row) => [
                        row.method,
                        row.transactions,
                        `${currency}${row.total.toFixed(2)}`,
                        `${currency}${row.tax.toFixed(2)}`,
                      ])}
                    />
                    <ReportTable
                      title={isRtl ? 'المبيعات حسب الكاشير' : 'Sales by cashier'}
                      isRtl={isRtl}
                      headers={
                        isRtl
                          ? ['الكاشير', 'المعاملات', 'المبيعات', 'الضريبة']
                          : ['Cashier', 'Transactions', 'Sales', 'Tax']
                      }
                      rows={cashierRows.map((row) => [
                        row.cashier,
                        row.transactions,
                        `${currency}${row.total.toFixed(2)}`,
                        `${currency}${row.tax.toFixed(2)}`,
                      ])}
                    />
                  </section>
                  {deliveryPlatformRows.length > 0 && (
                    <ReportTable
                      title={
                        isRtl
                          ? 'منصات التوصيل — العمولات وصافي التحويل المتوقع'
                          : 'Delivery Platforms — Commission & Expected Payout'
                      }
                      isRtl={isRtl}
                      headers={
                        isRtl
                          ? ['المنصة', 'الطلبات', 'إجمالي المبيعات', 'العمولة', 'ضريبة العمولة', 'صافي التحويل المتوقع']
                          : ['Platform', 'Orders', 'Gross Sales', 'Commission', 'Comm. VAT', 'Net Expected Payout']
                      }
                      rows={deliveryPlatformRows.map((row) => [
                        row.platform,
                        row.orders,
                        `${currency}${row.gross.toFixed(2)}`,
                        `-${currency}${row.commission.toFixed(2)}`,
                        `-${currency}${row.commissionVat.toFixed(2)}`,
                        `${currency}${row.netPayout.toFixed(2)}`,
                      ])}
                      minWidth="700px"
                    />
                  )}
                  <ReportTable
                    title={isRtl ? 'المبيعات حسب الصنف' : 'Sales by product'}
                    isRtl={isRtl}
                    headers={
                      isRtl
                        ? [
                            'الرمز (SKU)',
                            'الصنف',
                            'الكمية المباعة',
                            'الكمية المرتجعة',
                            'إجمالي المبيعات',
                            'المرتجعات',
                          ]
                        : [
                            'SKU',
                            'Product',
                            'Qty sold',
                            'Qty returned',
                            'Gross sales',
                            'Refunds',
                          ]
                    }
                    rows={productRows.map((row) => [
                      row.sku,
                      row.product,
                      row.sold,
                      row.returned,
                      `${currency}${row.gross.toFixed(2)}`,
                      `${currency}${row.refund.toFixed(2)}`,
                    ])}
                    minWidth="760px"
                  />
                </div>
              )}

              {/* 5b. GROSS PROFIT & MARGIN */}
              {activeReport === 'GROSS_PROFIT_MARGIN' && (
                <GrossProfitSection
                  summary={grossProfitSummary}
                  groupBy={grossProfitGroupBy}
                  onGroupByChange={setGrossProfitGroupBy}
                  currency={currency}
                  isRtl={isRtl}
                />
              )}

              {/* 6. INVENTORY REPORTS */}
              {activeReport === 'STOCK_VALUATION' && (
                <StockValuationSection
                  products={products}
                  summary={stockValuationSummary}
                  categoryFilter={stockCategoryFilter}
                  onCategoryFilterChange={setStockCategoryFilter}
                  brandFilter={stockBrandFilter}
                  onBrandFilterChange={setStockBrandFilter}
                  stockFilter={stockStatusFilter}
                  onStockFilterChange={setStockStatusFilter}
                  search={stockSearch}
                  onSearchChange={setStockSearch}
                  currency={currency}
                  isRtl={isRtl}
                />
              )}

              {activeReport === 'LOW_STOCK' && (
                <LowStockSection
                  products={products}
                  summary={lowStockSummary}
                  mode={lowStockMode}
                  onModeChange={setLowStockMode}
                  categoryFilter={lowStockCategoryFilter}
                  onCategoryFilterChange={setLowStockCategoryFilter}
                  search={lowStockSearch}
                  onSearchChange={setLowStockSearch}
                  currency={currency}
                  isRtl={isRtl}
                />
              )}

              {activeReport === 'STOCK_MOVEMENT' && (
                <StockMovementSection
                  products={products}
                  selectedProductId={stockCardProductId}
                  onSelectProductId={setStockCardProductId}
                  summary={stockMovementSummary}
                  isRtl={isRtl}
                />
              )}

              {/* 7. PURCHASE SUMMARY */}
              {activeReport === 'PURCHASE_SUMMARY' && (
                <div className="space-y-4">
                  <section
                    aria-label={isRtl ? 'تصفية المشتريات' : 'Purchase filters'}
                    className="no-print flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3"
                  >
                    <label className="min-w-[220px] flex-1 space-y-1 text-xs font-semibold text-slate-700">
                      {isRtl ? 'المورد' : 'Vendor'}
                      <select
                        value={purchaseVendorFilter}
                        onChange={(event) => setPurchaseVendorFilter(event.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal"
                      >
                        <option value="ALL">
                          {isRtl ? 'كل الموردين' : 'All vendors'}
                        </option>
                        {purchaseVendorOptions.map((vendor) => (
                          <option key={vendor} value={vendor}>
                            {vendor}
                          </option>
                        ))}
                      </select>
                    </label>
                  </section>

                  <ReportTable
                    title={isRtl ? 'فواتير المشتريات' : 'Purchase invoices'}
                    isRtl={isRtl}
                    headers={
                      isRtl
                        ? [
                            'رقم الفاتورة',
                            'التاريخ',
                            'المورد',
                            'الأصناف',
                            'المجموع الفرعي',
                            'الضريبة',
                            'الشحن',
                            'الإجمالي',
                            'المدفوع',
                            'المتبقي',
                            'الحالة',
                          ]
                        : [
                            'Invoice',
                            'Date',
                            'Vendor',
                            'Items',
                            'Subtotal',
                            'VAT',
                            'Shipping',
                            'Total',
                            'Paid',
                            'Balance due',
                            'Status',
                          ]
                    }
                    rows={filteredPurchaseList.map((purchase) => {
                      const due = Math.max(0, purchase.total - purchase.paidAmount);
      return [
                        purchase.invoiceNumber,
                        purchase.receivedDate || dateKeyFor(purchase.createdAt),
                        purchase.vendorName,
                        purchase.items.length,
                        `${currency}${purchase.subtotal.toFixed(2)}`,
                        `${currency}${purchase.taxAmount.toFixed(2)}`,
                        `${currency}${purchase.shippingCost.toFixed(2)}`,
                        `${currency}${purchase.total.toFixed(2)}`,
                        `${currency}${purchase.paidAmount.toFixed(2)}`,
                        `${currency}${due.toFixed(2)}`,
                        purchase.paymentStatus,
                      ];
                    })}
                    minWidth="1120px"
                  />

                  <ReportTable
                    title={isRtl ? 'المشتريات حسب المورد' : 'Purchases by vendor'}
                    isRtl={isRtl}
                    headers={
                      isRtl
                        ? [
                            'المورد',
                            'الفواتير',
                            'المجموع الفرعي',
                            'الضريبة',
                            'الإجمالي',
                            'المدفوع',
                            'المتبقي',
                          ]
                        : [
                            'Vendor',
                            'Invoices',
                            'Subtotal',
                            'VAT',
                            'Total',
                            'Paid',
                            'Balance due',
                          ]
                    }
                    rows={purchaseVendorRows.map((row) => [
                      row.vendor,
                      row.invoices,
                      `${currency}${row.subtotal.toFixed(2)}`,
                      `${currency}${row.tax.toFixed(2)}`,
                      `${currency}${row.total.toFixed(2)}`,
                      `${currency}${row.paid.toFixed(2)}`,
                      `${currency}${row.balanceDue.toFixed(2)}`,
                    ])}
                    minWidth="760px"
                  />
                </div>
              )}

              {/* 8. VAT / TAX REPORT */}
              {activeReport === 'TAX' && (
                <div className="space-y-4">
                  <ReportTable
                    title={isRtl ? 'ملخص الضريبة اليومي' : 'Daily tax summary'}
                    isRtl={isRtl}
                    headers={
                      isRtl
                        ? ['التاريخ', 'الضريبة المحصلة', 'ضريبة المرتجعات', 'صافي الضريبة']
                        : ['Date', 'Tax collected', 'Tax refunded', 'Net tax']
                    }
                    rows={visibleTaxRows.map((row) => [
                      row.date,
                      `${currency}${row.collected.toFixed(2)}`,
                      `${currency}${row.refunded.toFixed(2)}`,
                      `${currency}${row.net.toFixed(2)}`,
                    ])}
                  />
                </div>
              )}

              {/* 8b. VAT RETURN */}
              {activeReport === 'VAT_RETURN' && (
                <VatReturnSection
                  sales={completedSales}
                  returns={filteredReturns}
                  purchases={filteredPurchases}
                  currency={currency}
                  isRtl={isRtl}
                />
              )}

              {/* 9. ZATCA SUBMISSIONS */}
              {activeReport === 'ZATCA_SUBMISSIONS' && (
                <ZatcaSubmissionsReport isRtl={isRtl} />
              )}

              {/* 10. OUTSTANDING & AGING */}
              {activeReport === 'OUTSTANDING_AGING' && (
                <OutstandingAgingSection
                  sales={sales}
                  purchases={purchases}
                  currency={currency}
                  isRtl={isRtl}
                />
              )}

              {/* 11. TRIAL BALANCE, PROFIT & LOSS, BALANCE SHEET */}
              {(activeReport === 'TRIAL_BALANCE' ||
                activeReport === 'PROFIT_AND_LOSS' ||
                activeReport === 'BALANCE_SHEET') && (
                <FinancialStatementsSection
                  activeReport={activeReport}
                  currency={currency}
                  isRtl={isRtl}
                  data={financialStatements}
                />
              )}

              {/* Print Footer */}
              <footer className="report-print-footer hidden text-[10px] text-slate-500 print:block">
                {activeReport === 'DAILY_SUMMARY' && (
                  <div className="mb-4 grid grid-cols-3 gap-8 pt-4 text-slate-700">
                    <div className="border-t border-slate-400 pt-1.5">
                      {isRtl ? 'أعد بواسطة (الكاشير)' : 'Prepared By (Cashier)'}
                    </div>
                    <div className="border-t border-slate-400 pt-1.5">
                      {isRtl ? 'روجع بواسطة (المحاسب)' : 'Reviewed By (Accountant)'}
                    </div>
                    <div className="border-t border-slate-400 pt-1.5">
                      {isRtl ? 'اعتماد الإدارة' : 'Manager Approval'}
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span>
                    {settings.storeName || 'aptPOS'} —{' '}
                    {isRtl ? 'تقرير إداري ومالي رسمي' : 'Management & Financial Report'}
                  </span>
                  <span>
                    {isRtl ? 'تم الإنشاء بواسطة النظام' : 'System Generated'} ·{' '}
                    {new Date().toLocaleString(isRtl ? 'ar-SA' : 'en-GB')}
                  </span>
                </div>
              </footer>
            </main>
          </div>
        </div>
      </div>
    </div>
  );
};
