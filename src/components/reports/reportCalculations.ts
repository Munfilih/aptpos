import type {
  CashbookEntry,
  CashbookOpeningBalance,
  PurchaseEntry,
  Sale,
  SalesReturnVoucher,
} from '../../types/pos';
import {
  getCashbookAccountImpacts,
  getPaymentAccountKind,
} from '../../utils/cashbookAccounting';
import {
  resolveDateBounds,
  toLocalDateKey,
  type DateFilter,
} from '../../utils/dateFilters';
import { getSaleAppliedPayment } from '../../utils/saleBalances';
import type {
  CashierBreakdownRow,
  CashMovement,
  DailyCashSummary,
  DatewiseActivityRow,
  MonthwiseActivityRow,
  PaymentBreakdownRow,
  ProductBreakdownRow,
  PurchaseVendorRow,
  TaxSummaryRow,
} from './types';

export const dateKeyFor = (value: string) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : toLocalDateKey(date);
};

export const isDateInBounds = (
  date: string,
  bounds: ReturnType<typeof resolveDateBounds>
) => Boolean(date) && (!bounds.start || date >= bounds.start) && (!bounds.end || date <= bounds.end);

export const shiftDateKey = (dateKey: string, days: number) => {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const formatPeriodDate = (dateKey: string, isRtl: boolean) =>
  new Date(`${dateKey}T12:00:00`).toLocaleDateString(isRtl ? 'ar-SA' : 'en-GB', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

export const formatMonthLabel = (monthKey: string, isRtl: boolean) => {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(isRtl ? 'ar-SA' : 'en-GB', {
    year: 'numeric',
    month: 'long',
  });
};

export const getDateFilterLabel = (filter: DateFilter, isRtl: boolean) => {
  const labels: Record<DateFilter, string> = isRtl
    ? {
        ALL: 'كل التواريخ',
        RANGE: 'نطاق تاريخ',
        TODAY: 'اليوم',
        YESTERDAY: 'أمس',
        THIS_WEEK: 'هذا الأسبوع',
        THIS_MONTH: 'هذا الشهر',
      }
    : {
        ALL: 'Any date',
        RANGE: 'Date Range',
        TODAY: 'Today',
        YESTERDAY: 'Yesterday',
        THIS_WEEK: 'This Week',
        THIS_MONTH: 'This Month',
      };
  return labels[filter];
};

export const getCashBalanceBeforeDate = (
  targetDate: string,
  sales: Sale[],
  returnVouchers: SalesReturnVoucher[],
  cashbookEntries: CashbookEntry[],
  openingBalance: CashbookOpeningBalance | null,
  openingBalanceIsInitial: boolean,
  bankAccountNames?: readonly string[]
) => {
  const priorCashNet = (notBeforeDate?: string) => {
    const isInPriorPeriod = (date: string) =>
      Boolean(date) && date < targetDate && (!notBeforeDate || date >= notBeforeDate);
    const priorCashSales = sales
      .filter((sale) => {
        const date = dateKeyFor(sale.invoiceDate || sale.createdAt);
        return (
          sale.status === 'COMPLETED' &&
          getPaymentAccountKind(sale.paymentMethod, bankAccountNames) === 'CASH' &&
          getSaleAppliedPayment(sale) > 0 &&
          isInPriorPeriod(date)
        );
      })
      .reduce((sum, sale) => sum + getSaleAppliedPayment(sale), 0);
    const priorCashRefunds = returnVouchers
      .filter((voucher) => {
        const date = dateKeyFor(voucher.createdAt);
        return (
          getPaymentAccountKind(voucher.paymentMethod, bankAccountNames) === 'CASH' &&
          isInPriorPeriod(date)
        );
      })
      .reduce((sum, voucher) => sum + voucher.refundAmount, 0);
    const priorManualNet = cashbookEntries
      .filter((entry) => isInPriorPeriod(entry.entryDate))
      .reduce(
        (sum, entry) => sum + getCashbookAccountImpacts(entry, bankAccountNames).CASH,
        0
      );
    return priorCashSales - priorCashRefunds + priorManualNet;
  };

  const balanceStart = openingBalanceIsInitial ? openingBalance?.entryDate : undefined;
  return openingBalance && balanceStart === targetDate
    ? openingBalance.amount
    : openingBalance && balanceStart && balanceStart < targetDate
      ? openingBalance.amount + priorCashNet(balanceStart)
      : priorCashNet();
};

export const getBankBalanceBeforeDate = (
  targetDate: string,
  sales: Sale[],
  returnVouchers: SalesReturnVoucher[],
  cashbookEntries: CashbookEntry[],
  bankOpeningBalance: { entryDate: string; amount: number } | null,
  bankAccountNames?: readonly string[]
) => {
  const priorBankNet = (notBeforeDate?: string) => {
    const isInPriorPeriod = (date: string) =>
      Boolean(date) && date < targetDate && (!notBeforeDate || date >= notBeforeDate);
    const priorBankSales = sales
      .filter((sale) => {
        const date = dateKeyFor(sale.invoiceDate || sale.createdAt);
        return (
          sale.status === 'COMPLETED' &&
          getPaymentAccountKind(sale.paymentMethod, bankAccountNames) === 'BANK' &&
          getSaleAppliedPayment(sale) > 0 &&
          isInPriorPeriod(date)
        );
      })
      .reduce((sum, sale) => sum + getSaleAppliedPayment(sale), 0);
    const priorBankRefunds = returnVouchers
      .filter((voucher) => {
        const date = dateKeyFor(voucher.createdAt);
        return (
          getPaymentAccountKind(voucher.paymentMethod, bankAccountNames) === 'BANK' &&
          isInPriorPeriod(date)
        );
      })
      .reduce((sum, voucher) => sum + voucher.refundAmount, 0);
    const priorManualNet = cashbookEntries
      .filter((entry) => isInPriorPeriod(entry.entryDate))
      .reduce(
        (sum, entry) => sum + getCashbookAccountImpacts(entry, bankAccountNames).BANK,
        0
      );
    return priorBankSales - priorBankRefunds + priorManualNet;
  };

  const balanceStart = bankOpeningBalance?.entryDate;
  return bankOpeningBalance && balanceStart === targetDate
    ? bankOpeningBalance.amount
    : bankOpeningBalance && balanceStart && balanceStart < targetDate
      ? bankOpeningBalance.amount + priorBankNet(balanceStart)
      : priorBankNet();
};

export const buildBankMovements = (
  completedSales: Sale[],
  filteredReturns: SalesReturnVoucher[],
  filteredCashbookEntries: CashbookEntry[],
  bankAccountNames?: readonly string[]
): CashMovement[] => {
  const movements: CashMovement[] = [];
  for (const sale of completedSales) {
    if (getPaymentAccountKind(sale.paymentMethod, bankAccountNames) === 'BANK') {
      const amountReceived = getSaleAppliedPayment(sale);
      if (amountReceived <= 0) continue;
      movements.push({
        date: dateKeyFor(sale.invoiceDate || sale.createdAt),
        direction: 'IN',
        source: 'Bank sale',
        description:
          amountReceived < sale.total
            ? `Partial bank payment ${sale.receiptNumber}`
            : `Bank sale ${sale.receiptNumber}`,
        reference: sale.receiptNumber,
        amount: amountReceived,
        createdBy: sale.cashierName,
      });
    }
  }
  for (const voucher of filteredReturns) {
    if (getPaymentAccountKind(voucher.paymentMethod, bankAccountNames) === 'BANK') {
      movements.push({
        date: dateKeyFor(voucher.createdAt),
        direction: 'OUT',
        source: 'Bank refund',
        description: `Bank refund ${voucher.voucherNumber}`,
        reference: voucher.voucherNumber,
        amount: voucher.refundAmount,
        createdBy: voucher.cashierName,
      });
    }
  }
  for (const entry of filteredCashbookEntries) {
    const bankImpact = getCashbookAccountImpacts(entry, bankAccountNames).BANK;
    if (bankImpact === 0) continue;
    const label = entry.accountName || entry.category;
    movements.push({
      date: entry.entryDate,
      direction: bankImpact > 0 ? 'IN' : 'OUT',
      source: 'Manual',
      description: entry.description ? `${label}: ${entry.description}` : label,
      reference: entry.reference || `#${entry.id}`,
      amount: Math.abs(bankImpact),
      createdBy: entry.createdBy,
    });
  }
  return movements.sort((a, b) => b.date.localeCompare(a.date));
};

export const buildCashMovements = (
  completedSales: Sale[],
  filteredReturns: SalesReturnVoucher[],
  filteredCashbookEntries: CashbookEntry[],
  bankAccountNames?: readonly string[]
): CashMovement[] => {
  const movements: CashMovement[] = [];
  for (const sale of completedSales) {
    if (getPaymentAccountKind(sale.paymentMethod, bankAccountNames) === 'CASH') {
      const amountReceived = getSaleAppliedPayment(sale);
      if (amountReceived <= 0) continue;
      movements.push({
        date: dateKeyFor(sale.invoiceDate || sale.createdAt),
        direction: 'IN',
        source: 'Cash sale',
        description:
          amountReceived < sale.total
            ? `Partial cash payment ${sale.receiptNumber}`
            : `Cash sale ${sale.receiptNumber}`,
        reference: sale.receiptNumber,
        amount: amountReceived,
        createdBy: sale.cashierName,
      });
    }
  }
  for (const voucher of filteredReturns) {
    if (getPaymentAccountKind(voucher.paymentMethod, bankAccountNames) === 'CASH') {
      movements.push({
        date: dateKeyFor(voucher.createdAt),
        direction: 'OUT',
        source: 'Cash refund',
        description: `Refund ${voucher.voucherNumber}`,
        reference: voucher.voucherNumber,
        amount: voucher.refundAmount,
        createdBy: voucher.cashierName,
      });
    }
  }
  for (const entry of filteredCashbookEntries) {
    const cashImpact = getCashbookAccountImpacts(entry, bankAccountNames).CASH;
    if (cashImpact === 0) continue;
    movements.push({
      date: entry.entryDate,
      direction: cashImpact > 0 ? 'IN' : 'OUT',
      source: 'Manual',
      description: entry.description
        ? `${entry.accountName || entry.category}: ${entry.description}`
        : entry.accountName || entry.category,
      reference: entry.reference,
      amount: Math.abs(cashImpact),
      createdBy: entry.createdBy,
    });
  }
  return movements.sort((a, b) => b.date.localeCompare(a.date));
};

export const buildDailyCashRows = (
  completedSales: Sale[],
  filteredReturns: SalesReturnVoucher[],
  filteredCashbookEntries: CashbookEntry[],
  cashMovements: CashMovement[],
  dateBounds: ReturnType<typeof resolveDateBounds>,
  sales: Sale[],
  returnVouchers: SalesReturnVoucher[],
  cashbookEntries: CashbookEntry[],
  cashbookOpeningBalance: CashbookOpeningBalance | null,
  openingBalanceIsInitial: boolean,
  bankAccountNames?: readonly string[]
): DailyCashSummary[] => {
  const eventKeys = [
    ...completedSales.map((sale) => dateKeyFor(sale.invoiceDate || sale.createdAt)),
    ...filteredReturns.map((voucher) => dateKeyFor(voucher.createdAt)),
    ...filteredCashbookEntries.map((entry) => entry.entryDate),
  ].filter(Boolean);
  const today = toLocalDateKey(new Date());
  const balanceStart = openingBalanceIsInitial ? cashbookOpeningBalance?.entryDate : undefined;
  const dataStart = [...eventKeys, balanceStart || ''].filter(Boolean).sort()[0] || today;
  const start = dateBounds.start || dataStart;
  const end = dateBounds.end || today;
  if (start > end) return [];

  const movementByDate = new Map<string, CashMovement[]>();
  for (const movement of cashMovements) {
    const current = movementByDate.get(movement.date) || [];
    current.push(movement);
    movementByDate.set(movement.date, current);
  }

  let runningBalance = getCashBalanceBeforeDate(
    start,
    sales,
    returnVouchers,
    cashbookEntries,
    cashbookOpeningBalance,
    openingBalanceIsInitial,
    bankAccountNames
  );
  const output: DailyCashSummary[] = [];
  const dayCount = Math.min(
    20000,
    Math.max(
      0,
      Math.round(
        (new Date(`${end}T00:00:00.000Z`).getTime() -
          new Date(`${start}T00:00:00.000Z`).getTime()) /
          86400000
      ) + 1
    )
  );

  for (let offset = 0; offset < dayCount; offset += 1) {
    const date = shiftDateKey(start, offset);
    const rows = movementByDate.get(date) || [];
    const cashSales = rows
      .filter((row) => row.source === 'Cash sale')
      .reduce((sum, row) => sum + row.amount, 0);
    const cashRefunds = rows
      .filter((row) => row.source === 'Cash refund')
      .reduce((sum, row) => sum + row.amount, 0);
    const manualIn = rows
      .filter((row) => row.source === 'Manual' && row.direction === 'IN')
      .reduce((sum, row) => sum + row.amount, 0);
    const manualOut = rows
      .filter((row) => row.source === 'Manual' && row.direction === 'OUT')
      .reduce((sum, row) => sum + row.amount, 0);
    const netBalance = cashSales - cashRefunds + manualIn - manualOut;

    if (balanceStart && date === balanceStart) {
      runningBalance = cashbookOpeningBalance?.amount ?? 0;
    }
    const openingBalance = runningBalance;
    runningBalance += netBalance;
    const closingBalance = runningBalance;

    output.push({
      date,
      cashSales,
      cashRefunds,
      manualIn,
      manualOut,
      netBalance,
      openingBalance,
      closingBalance,
    });
  }
  return output;
};

export const buildPaymentBreakdown = (completedSales: Sale[]): PaymentBreakdownRow[] => {
  const groups = new Map<string, { transactions: number; total: number; tax: number }>();
  for (const sale of completedSales) {
    const current = groups.get(sale.paymentMethod) || { transactions: 0, total: 0, tax: 0 };
    current.transactions += 1;
    current.total += sale.total;
    current.tax += sale.taxAmount;
    groups.set(sale.paymentMethod, current);
  }
  return Array.from(groups, ([method, values]) => ({ method, ...values })).sort(
    (a, b) => b.total - a.total
  );
};

export const buildCashierBreakdown = (completedSales: Sale[]): CashierBreakdownRow[] => {
  const groups = new Map<string, { transactions: number; total: number; tax: number }>();
  for (const sale of completedSales) {
    const current = groups.get(sale.cashierName) || { transactions: 0, total: 0, tax: 0 };
    current.transactions += 1;
    current.total += sale.total;
    current.tax += sale.taxAmount;
    groups.set(sale.cashierName, current);
  }
  return Array.from(groups, ([cashier, values]) => ({ cashier, ...values })).sort(
    (a, b) => b.total - a.total
  );
};

export const buildProductBreakdown = (
  completedSales: Sale[],
  filteredReturns: SalesReturnVoucher[]
): ProductBreakdownRow[] => {
  const groups = new Map<string, ProductBreakdownRow>();
  for (const sale of completedSales) {
    for (const item of sale.items) {
      const key = `${item.sku}:${item.productName}`;
      const current = groups.get(key) || {
        sku: item.sku,
        product: item.productName,
        sold: 0,
        returned: 0,
        gross: 0,
        refund: 0,
      };
      current.sold += item.quantity;
      current.gross += item.lineTotal;
      groups.set(key, current);
    }
  }
  for (const voucher of filteredReturns) {
    for (const item of voucher.items) {
      const key = `${item.sku}:${item.productName}`;
      const current = groups.get(key) || {
        sku: item.sku,
        product: item.productName,
        sold: 0,
        returned: 0,
        gross: 0,
        refund: 0,
      };
      current.returned += item.quantity;
      current.refund += item.refundAmount;
      groups.set(key, current);
    }
  }
  return Array.from(groups.values()).sort((a, b) => b.gross - a.gross);
};

export const buildTaxRows = (
  completedSales: Sale[],
  filteredReturns: SalesReturnVoucher[]
): TaxSummaryRow[] => {
  const days = new Map<string, { collected: number; refunded: number }>();
  for (const sale of completedSales) {
    const day = dateKeyFor(sale.invoiceDate || sale.createdAt);
    const row = days.get(day) || { collected: 0, refunded: 0 };
    row.collected += sale.taxAmount;
    days.set(day, row);
  }
  for (const voucher of filteredReturns) {
    const day = toLocalDateKey(new Date(voucher.createdAt));
    const row = days.get(day) || { collected: 0, refunded: 0 };
    row.refunded += voucher.taxRefundAmount;
    days.set(day, row);
  }
  return Array.from(days, ([date, amounts]) => ({
    date,
    ...amounts,
    net: amounts.collected - amounts.refunded,
  })).sort((a, b) => b.date.localeCompare(a.date));
};

export const buildDatewiseRows = (
  completedSales: Sale[],
  filteredReturns: SalesReturnVoucher[],
  filteredPurchases: PurchaseEntry[],
  cashMovements: CashMovement[]
): DatewiseActivityRow[] => {
  const days = new Map<
    string,
    Omit<DatewiseActivityRow, 'date' | 'netSales'>
  >();
  const getDay = (date: string) => {
    const current = days.get(date) || {
      sales: 0,
      transactions: 0,
      returns: 0,
      returnVouchers: 0,
      purchases: 0,
      purchaseInvoices: 0,
      cashIn: 0,
      cashOut: 0,
      taxCollected: 0,
      taxRefunded: 0,
      cashInTransactions: 0,
      cashOutTransactions: 0,
    };
    days.set(date, current);
    return current;
  };

  for (const sale of completedSales) {
    const day = getDay(dateKeyFor(sale.invoiceDate || sale.createdAt));
    day.sales += sale.total;
    day.transactions += 1;
    day.taxCollected += sale.taxAmount;
  }
  for (const voucher of filteredReturns) {
    const day = getDay(dateKeyFor(voucher.createdAt));
    day.returns += voucher.refundAmount;
    day.returnVouchers += 1;
    day.taxRefunded += voucher.taxRefundAmount;
  }
  for (const purchase of filteredPurchases) {
    const day = getDay(dateKeyFor(purchase.receivedDate || purchase.createdAt));
    day.purchases += purchase.total;
    day.purchaseInvoices += 1;
  }
  for (const movement of cashMovements) {
    const day = getDay(movement.date);
    if (movement.direction === 'IN') {
      day.cashIn += movement.amount;
      day.cashInTransactions += 1;
    } else {
      day.cashOut += movement.amount;
      day.cashOutTransactions += 1;
    }
  }
  return Array.from(days, ([date, totals]) => ({
    date,
    ...totals,
    netSales: totals.sales - totals.returns,
  })).sort((a, b) => b.date.localeCompare(a.date));
};

export const buildMonthwiseRows = (
  datewiseRows: DatewiseActivityRow[],
  sales: Sale[],
  returnVouchers: SalesReturnVoucher[],
  cashbookEntries: CashbookEntry[],
  cashbookOpeningBalance: CashbookOpeningBalance | null,
  openingBalanceIsInitial: boolean,
  bankAccountNames?: readonly string[]
): MonthwiseActivityRow[] => {
  const months = new Map<
    string,
    Omit<MonthwiseActivityRow, 'month' | 'openingBalance' | 'netSales'>
  >();
  for (const row of datewiseRows) {
    const month = row.date.slice(0, 7);
    const totals = months.get(month) || {
      sales: 0,
      transactions: 0,
      returns: 0,
      purchases: 0,
      purchaseInvoices: 0,
      cashIn: 0,
      cashOut: 0,
      taxCollected: 0,
      taxRefunded: 0,
      returnVouchers: 0,
      cashInTransactions: 0,
      cashOutTransactions: 0,
    };
    totals.sales += row.sales;
    totals.transactions += row.transactions;
    totals.returns += row.returns;
    totals.returnVouchers += row.returnVouchers;
    totals.purchases += row.purchases;
    totals.purchaseInvoices += row.purchaseInvoices;
    totals.cashIn += row.cashIn;
    totals.cashOut += row.cashOut;
    totals.cashInTransactions += row.cashInTransactions;
    totals.cashOutTransactions += row.cashOutTransactions;
    totals.taxCollected += row.taxCollected;
    totals.taxRefunded += row.taxRefunded;
    months.set(month, totals);
  }
  return Array.from(months, ([month, totals]) => ({
    month,
    ...totals,
    openingBalance: getCashBalanceBeforeDate(
      `${month}-01`,
      sales,
      returnVouchers,
      cashbookEntries,
      cashbookOpeningBalance,
      openingBalanceIsInitial,
      bankAccountNames
    ),
    netSales: totals.sales - totals.returns,
  })).sort((a, b) => b.month.localeCompare(a.month));
};

export const buildPurchaseVendorRows = (
  purchases: PurchaseEntry[]
): PurchaseVendorRow[] => {
  const groups = new Map<string, PurchaseVendorRow>();
  for (const purchase of purchases) {
    const vendor = purchase.vendorName || 'Unknown Vendor';
    const current = groups.get(vendor) || {
      vendor,
      invoices: 0,
      subtotal: 0,
      tax: 0,
      total: 0,
      paid: 0,
      balanceDue: 0,
    };
    current.invoices += 1;
    current.subtotal += purchase.subtotal;
    current.tax += purchase.taxAmount;
    current.total += purchase.total;
    current.paid += purchase.paidAmount;
    current.balanceDue += Math.max(0, purchase.total - purchase.paidAmount);
    groups.set(vendor, current);
  }
  return Array.from(groups.values()).sort((a, b) => b.total - a.total);
};
