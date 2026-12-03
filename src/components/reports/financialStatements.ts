import type {
  CashbookEntry,
  CashbookOpeningBalance,
  Customer,
  LedgerOpeningBalance,
  Product,
  PurchaseEntry,
  Sale,
  SalesReturnVoucher,
  Vendor,
} from '../../types/pos';
import {
  getCashbookAccountImpacts,
  getPaymentAccountKind,
} from '../../utils/cashbookAccounting';
import { toLocalDateKey } from '../../utils/dateFilters';
import { getSaleAppliedPayment } from '../../utils/saleBalances';
import { dateKeyFor } from './reportCalculations';

export interface FinancialStatementsInput {
  sales: Sale[];
  returnVouchers: SalesReturnVoucher[];
  purchases: PurchaseEntry[];
  completedSales: Sale[];
  filteredReturns: SalesReturnVoucher[];
  filteredPurchases: PurchaseEntry[];
  filteredCashbookEntries: CashbookEntry[];
  customers: Customer[];
  vendors: Vendor[];
  products: Product[];
  cashbookEntries: CashbookEntry[];
  cashbookOpeningBalance: CashbookOpeningBalance | null;
  ledgerOpeningBalances: LedgerOpeningBalance[];
  bankAccountNames?: readonly string[];
  asOfDate?: string;
}

export interface TrialBalanceRow {
  code: string;
  account: string;
  accountAr: string;
  group: 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense';
  groupAr: string;
  debit: number;
  credit: number;
}

export interface ExpenseLineItem {
  account: string;
  amount: number;
}

export interface ProfitAndLossData {
  grossSales: number;
  discounts: number;
  salesReturns: number;
  netSales: number;
  cogs: number;
  purchasesExclVat: number;
  grossProfit: number;
  grossMarginPct: number;
  otherIncome: ExpenseLineItem[];
  totalOtherIncome: number;
  operatingExpenses: ExpenseLineItem[];
  totalOperatingExpenses: number;
  netProfit: number;
  netMarginPct: number;
}

export interface BalanceSheetLine {
  label: string;
  labelAr: string;
  amount: number;
}

export interface BalanceSheetData {
  asOfDate: string;
  assets: BalanceSheetLine[];
  totalAssets: number;
  liabilities: BalanceSheetLine[];
  totalLiabilities: number;
  equity: BalanceSheetLine[];
  totalEquity: number;
  totalLiabilitiesAndEquity: number;
  isBalanced: boolean;
}

export interface FinancialStatementsBundle {
  profitAndLoss: ProfitAndLossData;
  balanceSheet: BalanceSheetData;
  trialBalance: {
    rows: TrialBalanceRow[];
    totalDebit: number;
    totalCredit: number;
    isBalanced: boolean;
  };
}

export function buildFinancialStatements(
  input: FinancialStatementsInput
): FinancialStatementsBundle {
  const {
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
    bankAccountNames = [],
    asOfDate,
  } = input;

  const cutoff = asOfDate || toLocalDateKey(new Date());
  const normalize = (v: string) => v.trim().toLocaleLowerCase();
  const bankNameSet = new Set(bankAccountNames.map(normalize).filter(Boolean));

  // Map products for COGS & Inventory valuation
  const productById = new Map<number, Product>();
  const productBySku = new Map<string, Product>();
  for (const p of products) {
    productById.set(p.id, p);
    if (p.sku) productBySku.set(normalize(p.sku), p);
  }

  // 1. PROFIT & LOSS (Period-scoped)
  const grossSales = completedSales.reduce((sum, s) => sum + s.subtotal, 0);
  const discounts = completedSales.reduce((sum, s) => sum + s.discountAmount, 0);
  const salesReturns = filteredReturns.reduce(
    (sum, v) => sum + Math.max(0, v.refundAmount - v.taxRefundAmount),
    0
  );
  const netSales = grossSales - discounts - salesReturns;

  let soldCost = 0;
  for (const sale of completedSales) {
    for (const item of sale.items) {
      const prod =
        productById.get(item.productId) ||
        (item.sku ? productBySku.get(normalize(item.sku)) : undefined);
      const unitCost = prod?.costPrice ?? 0;
      soldCost += unitCost * item.quantity;
    }
  }
  let returnedCost = 0;
  for (const voucher of filteredReturns) {
    for (const item of voucher.items) {
      const prod = item.sku ? productBySku.get(normalize(item.sku)) : undefined;
      const unitCost = prod?.costPrice ?? 0;
      returnedCost += unitCost * item.quantity;
    }
  }
  const cogs = Math.max(0, soldCost - returnedCost);
  const purchasesExclVat = filteredPurchases.reduce(
    (sum, p) => sum + p.subtotal + p.shippingCost,
    0
  );
  const grossProfit = netSales - cogs;
  const grossMarginPct = netSales > 0 ? (grossProfit / netSales) * 100 : 0;

  // Identify customer/vendor names to separate party settlements from operating expenses/income
  const partyNames = new Set<string>();
  for (const c of customers) {
    if (c.name) partyNames.add(normalize(c.name));
    if (c.nameAr) partyNames.add(normalize(c.nameAr));
  }
  for (const v of vendors) {
    if (v.name) partyNames.add(normalize(v.name));
    if (v.nameAr) partyNames.add(normalize(v.nameAr));
  }

  const otherIncomeMap = new Map<string, number>();
  const expenseMap = new Map<string, number>();

  for (const entry of filteredCashbookEntries) {
    const categoryRaw = (entry.category || '').trim();
    const categoryNorm = normalize(categoryRaw);
    const isBankChargeCategory =
      categoryNorm === 'bank charges' ||
      categoryNorm === 'bank charge' ||
      categoryNorm === 'bank fee' ||
      categoryNorm === 'bank fees';
    const acctRaw = isBankChargeCategory
      ? categoryRaw || 'Bank Charges'
      : (entry.accountName || categoryRaw).trim();
    const acctNorm = normalize(acctRaw);
    if (
      !acctNorm ||
      acctNorm === 'cash' ||
      acctNorm === 'bank' ||
      acctNorm === 'bank account' ||
      acctNorm === 'bank accounts' ||
      bankNameSet.has(acctNorm) ||
      partyNames.has(acctNorm)
    ) {
      continue;
    }
    if (entry.direction === 'IN') {
      otherIncomeMap.set(acctRaw, (otherIncomeMap.get(acctRaw) || 0) + entry.amount);
    } else {
      expenseMap.set(acctRaw, (expenseMap.get(acctRaw) || 0) + entry.amount);
    }
  }

  const otherIncome: ExpenseLineItem[] = Array.from(otherIncomeMap, ([account, amount]) => ({
    account,
    amount,
  })).sort((a, b) => b.amount - a.amount);
  const operatingExpenses: ExpenseLineItem[] = Array.from(expenseMap, ([account, amount]) => ({
    account,
    amount,
  })).sort((a, b) => b.amount - a.amount);

  const totalOtherIncome = otherIncome.reduce((s, r) => s + r.amount, 0);
  const totalOperatingExpenses = operatingExpenses.reduce((s, r) => s + r.amount, 0);
  const netProfit = grossProfit + totalOtherIncome - totalOperatingExpenses;
  const netMarginPct = netSales > 0 ? (netProfit / netSales) * 100 : 0;

  // 2. BALANCE SHEET (Cumulative as of cutoff date)
  const openingByKey = new Map(ledgerOpeningBalances.map((b) => [b.accountKey, b]));

  const allCompletedSalesAsOf = sales.filter(
    (s) => s.status === 'COMPLETED' && dateKeyFor(s.invoiceDate || s.createdAt) <= cutoff
  );
  const allReturnsAsOf = returnVouchers.filter(
    (v) => dateKeyFor(v.createdAt) <= cutoff
  );
  const allPurchasesAsOf = purchases.filter(
    (p) => dateKeyFor(p.receivedDate || p.createdAt) <= cutoff
  );
  const allCashbookAsOf = cashbookEntries.filter((e) => e.entryDate <= cutoff);

  const effectiveCashOpening =
    cashbookOpeningBalance ||
    (() => {
      const b = openingByKey.get('CASH');
      return b ? { entryDate: b.entryDate, amount: b.amount } : null;
    })();
  const bankOpening = openingByKey.get('BANK');

  const openingCashApplies =
    Boolean(effectiveCashOpening) && effectiveCashOpening!.entryDate <= cutoff;
  const openingBankApplies =
    Boolean(bankOpening) && bankOpening!.entryDate <= cutoff;

  let cashBalance = openingCashApplies ? effectiveCashOpening!.amount : 0;
  let bankBalance = openingBankApplies ? bankOpening!.amount : 0;

  for (const s of allCompletedSalesAsOf) {
    const saleDate = dateKeyFor(s.invoiceDate || s.createdAt);
    const kind = getPaymentAccountKind(s.paymentMethod, bankAccountNames);
    const applied = getSaleAppliedPayment(s);
    if (kind === 'CASH') {
      if (!openingCashApplies || saleDate >= effectiveCashOpening!.entryDate) {
        cashBalance += applied;
      }
    } else if (kind === 'BANK') {
      if (!openingBankApplies || saleDate >= bankOpening!.entryDate) {
        bankBalance += applied;
      }
    }
  }
  for (const v of allReturnsAsOf) {
    const retDate = dateKeyFor(v.createdAt);
    const kind = getPaymentAccountKind(v.paymentMethod, bankAccountNames);
    if (kind === 'CASH') {
      if (!openingCashApplies || retDate >= effectiveCashOpening!.entryDate) {
        cashBalance -= v.refundAmount;
      }
    } else if (kind === 'BANK') {
      if (!openingBankApplies || retDate >= bankOpening!.entryDate) {
        bankBalance -= v.refundAmount;
      }
    }
  }
  for (const e of allCashbookAsOf) {
    const impacts = getCashbookAccountImpacts(e, bankAccountNames);
    if (!openingCashApplies || e.entryDate >= effectiveCashOpening!.entryDate) {
      cashBalance += impacts.CASH;
    }
    if (!openingBankApplies || e.entryDate >= bankOpening!.entryDate) {
      bankBalance += impacts.BANK;
    }
  }

  // Accounts Receivable (Customers)
  let accountsReceivable = 0;
  for (const c of customers) {
    const cSales = allCompletedSalesAsOf.filter(
      (s) =>
        s.customerId === c.id ||
        ((s.customerId === null || s.customerId === undefined) && s.customerName === c.name)
    );
    const cRefunds = allReturnsAsOf
      .filter((v) => cSales.some((s) => v.sourceInvoices.includes(s.receiptNumber)))
      .reduce((sum, v) => sum + v.refundAmount, 0);
    const cEntries = allCashbookAsOf.filter((e) => {
      const acct = normalize(e.accountName || e.category || '');
      return acct === normalize(c.name) || (c.nameAr ? acct === normalize(c.nameAr) : false);
    });
    const opening = openingByKey.get(`CUSTOMER:${c.id}`);
    const openAmt = opening && opening.entryDate <= cutoff ? opening.amount : 0;
    const totalDebits =
      openAmt +
      cSales.reduce((sum, s) => sum + Math.max(0, s.total), 0) +
      cEntries.filter((e) => e.direction === 'OUT').reduce((sum, e) => sum + e.amount, 0);
    const totalCredits =
      cRefunds +
      cSales.reduce((sum, s) => sum + getSaleAppliedPayment(s), 0) +
      cEntries.filter((e) => e.direction === 'IN').reduce((sum, e) => sum + e.amount, 0);
    const bal = totalDebits - totalCredits;
    if (bal > 0) accountsReceivable += bal;
  }

  // Accounts Payable (Vendors)
  let accountsPayable = 0;
  for (const v of vendors) {
    const vPurchases = allPurchasesAsOf.filter((p) => p.vendorId === v.id);
    const vEntries = allCashbookAsOf.filter((e) => {
      const acct = normalize(e.accountName || e.category || '');
      return acct === normalize(v.name) || (v.nameAr ? acct === normalize(v.nameAr) : false);
    });
    const opening = openingByKey.get(`VENDOR:${v.id}`);
    const openAmt = opening && opening.entryDate <= cutoff ? opening.amount : 0;
    const totalCredits =
      openAmt +
      vPurchases.reduce((sum, p) => sum + p.total, 0) +
      vEntries.filter((e) => e.direction === 'IN').reduce((sum, e) => sum + e.amount, 0);
    const totalDebits =
      vPurchases.reduce((sum, p) => sum + p.paidAmount, 0) +
      vEntries.filter((e) => e.direction === 'OUT').reduce((sum, e) => sum + e.amount, 0);
    const bal = totalCredits - totalDebits;
    if (bal > 0) accountsPayable += bal;
  }

  // Inventory Valuation at Cost
  const inventoryValue = products.reduce(
    (sum, p) => sum + Math.max(0, p.stock || 0) * Math.max(0, p.costPrice || 0),
    0
  );

  // Net VAT Position (Output VAT - Input VAT - Refunded VAT)
  const allOutputVat = allCompletedSalesAsOf.reduce((s, x) => s + x.taxAmount, 0);
  const allRefundedVat = allReturnsAsOf.reduce((s, x) => s + x.taxRefundAmount, 0);
  const allInputVat = allPurchasesAsOf.reduce((s, x) => s + x.taxAmount, 0);
  const netVatPosition = allOutputVat - allRefundedVat - allInputVat;

  const assets: BalanceSheetLine[] = [];
  const liabilities: BalanceSheetLine[] = [];

  if (cashBalance >= 0) {
    assets.push({ label: 'Cash in Hand', labelAr: 'النقد في الصندوق', amount: cashBalance });
  } else {
    liabilities.push({
      label: 'Cash Overdraft',
      labelAr: 'سحب على المكشوف (نقدي)',
      amount: Math.abs(cashBalance),
    });
  }

  if (bankBalance >= 0) {
    assets.push({ label: 'Bank & Card Accounts', labelAr: 'الأرصدة البنكية', amount: bankBalance });
  } else {
    liabilities.push({
      label: 'Bank Overdraft',
      labelAr: 'سحب على المكشوف (بنكي)',
      amount: Math.abs(bankBalance),
    });
  }

  assets.push({
    label: 'Accounts Receivable (Customers)',
    labelAr: 'ذمم العملاء المدينة',
    amount: accountsReceivable,
  });
  assets.push({
    label: 'Closing Inventory (at Cost)',
    labelAr: 'المخزون السلعي (بالتكلفة)',
    amount: inventoryValue,
  });

  if (netVatPosition < 0) {
    assets.push({
      label: 'Input VAT Receivable',
      labelAr: 'ضريبة مدخلات مستردة',
      amount: Math.abs(netVatPosition),
    });
  }

  liabilities.push({
    label: 'Accounts Payable (Vendors)',
    labelAr: 'ذمم الموردين الدائنة',
    amount: accountsPayable,
  });

  if (netVatPosition >= 0) {
    liabilities.push({
      label: 'Net VAT Payable',
      labelAr: 'صافي ضريبة القيمة المضافة المستحقة',
      amount: netVatPosition,
    });
  }

  const totalAssets = assets.reduce((s, a) => s + a.amount, 0);
  const totalLiabilities = liabilities.reduce((s, l) => s + l.amount, 0);
  const openingAndRetainedCapital = totalAssets - totalLiabilities - netProfit;

  const equity: BalanceSheetLine[] = [
    {
      label: 'Opening Capital & Retained Earnings',
      labelAr: 'رأس المال والأرباح المبقاة',
      amount: openingAndRetainedCapital,
    },
    {
      label: netProfit >= 0 ? 'Current Period Net Profit' : 'Current Period Net Loss',
      labelAr: netProfit >= 0 ? 'صافي ربح الفترة الحالية' : 'صافي خسارة الفترة الحالية',
      amount: netProfit,
    },
  ];
  const totalEquity = equity.reduce((s, e) => s + e.amount, 0);
  const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;

  // 3. TRIAL BALANCE (Assets + Expenses/COGS on Dr, Liabilities + Revenue + Equity on Cr)
  const tbRows: TrialBalanceRow[] = [];

  if (cashBalance !== 0) {
    tbRows.push({
      code: '1010',
      account: 'Cash in Hand',
      accountAr: 'النقد في الصندوق',
      group: cashBalance >= 0 ? 'Asset' : 'Liability',
      groupAr: cashBalance >= 0 ? 'أصول' : 'التزامات',
      debit: cashBalance >= 0 ? cashBalance : 0,
      credit: cashBalance < 0 ? Math.abs(cashBalance) : 0,
    });
  }
  if (bankBalance !== 0) {
    tbRows.push({
      code: '1020',
      account: 'Bank & Card Accounts',
      accountAr: 'الأرصدة البنكية',
      group: bankBalance >= 0 ? 'Asset' : 'Liability',
      groupAr: bankBalance >= 0 ? 'أصول' : 'التزامات',
      debit: bankBalance >= 0 ? bankBalance : 0,
      credit: bankBalance < 0 ? Math.abs(bankBalance) : 0,
    });
  }
  if (accountsReceivable > 0) {
    tbRows.push({
      code: '1100',
      account: 'Accounts Receivable (Customers)',
      accountAr: 'ذمم العملاء المدينة',
      group: 'Asset',
      groupAr: 'أصول',
      debit: accountsReceivable,
      credit: 0,
    });
  }
  if (inventoryValue > 0) {
    tbRows.push({
      code: '1200',
      account: 'Inventory (at Cost)',
      accountAr: 'المخزون السلعي',
      group: 'Asset',
      groupAr: 'أصول',
      debit: inventoryValue,
      credit: 0,
    });
  }
  if (accountsPayable > 0) {
    tbRows.push({
      code: '2010',
      account: 'Accounts Payable (Vendors)',
      accountAr: 'ذمم الموردين الدائنة',
      group: 'Liability',
      groupAr: 'التزامات',
      debit: 0,
      credit: accountsPayable,
    });
  }
  if (netVatPosition !== 0) {
    tbRows.push({
      code: '2100',
      account: netVatPosition >= 0 ? 'Net VAT Payable' : 'Input VAT Receivable',
      accountAr: netVatPosition >= 0 ? 'صافي الضريبة المستحقة' : 'ضريبة مدخلات مستردة',
      group: netVatPosition >= 0 ? 'Liability' : 'Asset',
      groupAr: netVatPosition >= 0 ? 'التزامات' : 'أصول',
      debit: netVatPosition < 0 ? Math.abs(netVatPosition) : 0,
      credit: netVatPosition >= 0 ? netVatPosition : 0,
    });
  }
  if (grossSales > 0) {
    tbRows.push({
      code: '4010',
      account: 'Sales Revenue (Gross)',
      accountAr: 'إيرادات المبيعات',
      group: 'Revenue',
      groupAr: 'إيرادات',
      debit: 0,
      credit: grossSales,
    });
  }
  if (discounts > 0) {
    tbRows.push({
      code: '4020',
      account: 'Sales Discounts Allowed',
      accountAr: 'الخصومات الممنوحة',
      group: 'Revenue',
      groupAr: 'إيرادات',
      debit: discounts,
      credit: 0,
    });
  }
  if (salesReturns > 0) {
    tbRows.push({
      code: '4030',
      account: 'Sales Returns',
      accountAr: 'مرتجعات المبيعات',
      group: 'Revenue',
      groupAr: 'إيرادات',
      debit: salesReturns,
      credit: 0,
    });
  }
  for (const inc of otherIncome) {
    tbRows.push({
      code: '4100',
      account: `Other Income — ${inc.account}`,
      accountAr: `إيرادات أخرى — ${inc.account}`,
      group: 'Revenue',
      groupAr: 'إيرادات',
      debit: 0,
      credit: inc.amount,
    });
  }
  if (cogs > 0) {
    tbRows.push({
      code: '5010',
      account: 'Cost of Goods Sold (COGS)',
      accountAr: 'تكلفة البضاعة المباعة',
      group: 'Expense',
      groupAr: 'مصروفات',
      debit: cogs,
      credit: 0,
    });
  }
  for (const exp of operatingExpenses) {
    tbRows.push({
      code: '5100',
      account: `Expense — ${exp.account}`,
      accountAr: `مصروف — ${exp.account}`,
      group: 'Expense',
      groupAr: 'مصروفات',
      debit: exp.amount,
      credit: 0,
    });
  }

  const rawDebit = tbRows.reduce((s, r) => s + r.debit, 0);
  const rawCredit = tbRows.reduce((s, r) => s + r.credit, 0);
  const capitalBalancing = rawDebit - rawCredit;
  if (Math.abs(capitalBalancing) > 0.005) {
    tbRows.push({
      code: '3010',
      account: 'Opening Capital & Retained Earnings',
      accountAr: 'رأس المال والأرباح المبقاة',
      group: 'Equity',
      groupAr: 'حقوق الملكية',
      debit: capitalBalancing < 0 ? Math.abs(capitalBalancing) : 0,
      credit: capitalBalancing > 0 ? capitalBalancing : 0,
    });
  }

  const totalDebit = tbRows.reduce((s, r) => s + r.debit, 0);
  const totalCredit = tbRows.reduce((s, r) => s + r.credit, 0);

  return {
    profitAndLoss: {
      grossSales,
      discounts,
      salesReturns,
      netSales,
      cogs,
      purchasesExclVat,
      grossProfit,
      grossMarginPct,
      otherIncome,
      totalOtherIncome,
      operatingExpenses,
      totalOperatingExpenses,
      netProfit,
      netMarginPct,
    },
    balanceSheet: {
      asOfDate: cutoff,
      assets,
      totalAssets,
      liabilities,
      totalLiabilities,
      equity,
      totalEquity,
      totalLiabilitiesAndEquity,
      isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.01,
    },
    trialBalance: {
      rows: tbRows,
      totalDebit,
      totalCredit,
      isBalanced: Math.abs(totalDebit - totalCredit) < 0.01,
    },
  };
}
