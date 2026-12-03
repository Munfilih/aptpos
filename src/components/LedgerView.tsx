import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpDown, Download, FileText, Search } from 'lucide-react';
import * as XLSX from 'xlsx';
import { AppDateInput } from './AppDateInput';
import type { CashbookEntry, CashbookOpeningBalance, Customer, LedgerOpeningBalance, PaperWidth, PurchaseEntry, Sale, SalesReturnVoucher, StoreSettings, Vendor } from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { createPrintTemplateJob, printTemplateJob } from '../printTemplates/render';
import { getPrintDocumentFormat, resolvePrintTemplate } from '../printTemplates/catalog';
import type { PrintDocumentData } from '../printTemplates/types';
import {
  getCashbookAccountImpacts,
  getPaymentAccountKind,
  isCashbookOpeningBalanceInitial,
} from '../utils/cashbookAccounting';
import { getInvoiceDateTime, toLocalDateKey } from '../utils/dateFilters';
import { getSaleAppliedPayment } from '../utils/saleBalances';

interface LedgerViewProps {
  customers: Customer[];
  vendors: Vendor[];
  sales: Sale[];
  purchases: PurchaseEntry[];
  returnVouchers: SalesReturnVoucher[];
  cashbookEntries: CashbookEntry[];
  cashbookOpeningBalance: CashbookOpeningBalance | null;
  ledgerOpeningBalances: LedgerOpeningBalance[];
  bankAccountNames?: string[];
  settings: StoreSettings;
  initialCustomerId?: number | null;
  onInitialCustomerSelectionHandled?: () => void;
}

interface LedgerRow {
  accountKey: string;
  party: string;
  accountType: 'Customer' | 'Vendor' | 'Cash' | 'Bank';
  transactions: number;
  debit: number;
  credit: number;
  balance: number;
  customerId?: number;
}

export const LedgerView: React.FC<LedgerViewProps> = ({
  customers,
  vendors,
  sales,
  purchases,
  returnVouchers,
  cashbookEntries,
  cashbookOpeningBalance,
  ledgerOpeningBalances,
  bankAccountNames = [],
  settings,
  initialCustomerId,
  onInitialCustomerSelectionHandled,
}) => {
  const { isRtl } = useLanguage();
  const [search, setSearch] = useState('');
  const [accountType, setAccountType] = useState<'ALL' | 'Customer' | 'Vendor' | 'Cash' | 'Bank'>('ALL');
  const [outstandingOnly, setOutstandingOnly] = useState(false);
  const [stmtDateFrom, setStmtDateFrom] = useState('');
  const [stmtDateTo, setStmtDateTo] = useState('');
  const [stmtSearch, setStmtSearch] = useState('');
  const [stmtChronological, setStmtChronological] = useState(true);
  const cashActivityDates = useMemo(
    () => [
      ...sales
        .filter((sale) =>
          sale.status === 'COMPLETED' &&
          getPaymentAccountKind(sale.paymentMethod) === 'CASH' &&
          getSaleAppliedPayment(sale) > 0
        )
        .map((sale) => toLocalDateKey(getInvoiceDateTime(sale.invoiceDate, sale.createdAt))),
      ...returnVouchers
        .filter((voucher) =>
          getPaymentAccountKind(voucher.paymentMethod) === 'CASH' && voucher.refundAmount > 0
        )
        .map((voucher) => toLocalDateKey(new Date(voucher.createdAt))),
      ...cashbookEntries
        .filter((entry) => getCashbookAccountImpacts(entry).CASH !== 0)
        .map((entry) => entry.entryDate),
    ],
    [cashbookEntries, returnVouchers, sales]
  );
  const openingBalanceIsInitial = isCashbookOpeningBalanceInitial(
    cashbookOpeningBalance,
    cashActivityDates
  );
  const ledgerOpeningBalanceByKey = useMemo(
    () => new Map(ledgerOpeningBalances.map((openingBalance) => [openingBalance.accountKey, openingBalance])),
    [ledgerOpeningBalances]
  );
  const todayKey = toLocalDateKey(new Date());
  const configuredCashOpeningBalance = ledgerOpeningBalanceByKey.get('CASH');
  const openingCashBalance = configuredCashOpeningBalance
    ? configuredCashOpeningBalance.entryDate <= todayKey ? configuredCashOpeningBalance.amount : 0
    : openingBalanceIsInitial && cashbookOpeningBalance && cashbookOpeningBalance.entryDate <= todayKey
      ? cashbookOpeningBalance.amount
      : 0;
  const configuredBankOpeningBalance = useMemo(() => {
    const bankOpenings = ledgerOpeningBalances.filter(
      (b) => b.accountKey === 'BANK' || b.accountKey.startsWith('BANK:')
    );
    if (bankOpenings.length === 0) return undefined;
    return {
      accountKey: 'BANK',
      entryDate: bankOpenings.reduce(
        (min, b) => (b.entryDate < min ? b.entryDate : min),
        bankOpenings[0].entryDate
      ),
      amount: bankOpenings.reduce((sum, b) => sum + b.amount, 0),
    };
  }, [ledgerOpeningBalances]);
  const openingBankBalance =
    configuredBankOpeningBalance && configuredBankOpeningBalance.entryDate <= todayKey
      ? configuredBankOpeningBalance.amount
      : 0;

  const rows = useMemo<LedgerRow[]>(() => {
    const normalizeName = (value: string | undefined) => value?.trim().toLocaleLowerCase() || '';
    const entriesForParty = (name: string, nameAr?: string) => {
      const aliases = new Set([normalizeName(name), normalizeName(nameAr)].filter(Boolean));
      return cashbookEntries.filter((entry) =>
        aliases.has(normalizeName(entry.accountName || entry.category))
      );
    };
    const customerRows = customers.map((customer) => {
      const customerSales = sales.filter((sale) =>
        sale.status === 'COMPLETED'
        && (sale.customerId === customer.id
          || ((sale.customerId === null || sale.customerId === undefined) && sale.customerName === customer.name))
      );
      const customerRefunds = returnVouchers
        .filter((voucher) => customerSales.some((sale) => voucher.sourceInvoices.includes(sale.receiptNumber)))
        .reduce((sum, voucher) => sum + voucher.refundAmount, 0);
      const debit = customerSales.reduce((sum, sale) => sum + Math.max(0, sale.total), 0);
      const paymentsReceived = customerSales.reduce(
        (sum, sale) => sum + getSaleAppliedPayment(sale),
        0
      );
      const customerEntries = entriesForParty(customer.name, customer.nameAr);
      const cashbookReceipts = customerEntries
        .filter((entry) => entry.direction === 'IN')
        .reduce((sum, entry) => sum + entry.amount, 0);
      const cashbookPayments = customerEntries
        .filter((entry) => entry.direction === 'OUT')
        .reduce((sum, entry) => sum + entry.amount, 0);
      const credit = customerRefunds + paymentsReceived + cashbookReceipts;
      const customerOpeningBalance = ledgerOpeningBalanceByKey.get(`CUSTOMER:${customer.id}`);
      const openingAmount = customerOpeningBalance && customerOpeningBalance.entryDate <= todayKey
        ? customerOpeningBalance.amount
        : 0;

      return {
        accountKey: `CUSTOMER:${customer.id}`,
        party: isRtl ? customer.nameAr || customer.name : customer.name,
        accountType: 'Customer' as const,
        transactions: customerSales.length + customerEntries.length + (openingAmount > 0 ? 1 : 0),
        debit: debit + cashbookPayments + openingAmount,
        credit,
        balance: debit + cashbookPayments + openingAmount - credit,
        customerId: customer.id,
      };
    });

    const vendorRows = vendors.map((vendor) => {
      const vendorPurchases = purchases.filter((purchase) => purchase.vendorId === vendor.id);
      const purchaseDebit = vendorPurchases.reduce((sum, purchase) => sum + purchase.total, 0);
      const purchaseCredit = vendorPurchases.reduce((sum, purchase) => sum + purchase.paidAmount, 0);
      const vendorEntries = entriesForParty(vendor.name, vendor.nameAr);
      const cashbookReceipts = vendorEntries
        .filter((entry) => entry.direction === 'IN')
        .reduce((sum, entry) => sum + entry.amount, 0);
      const cashbookPayments = vendorEntries
        .filter((entry) => entry.direction === 'OUT')
        .reduce((sum, entry) => sum + entry.amount, 0);
      const debit = purchaseDebit + cashbookReceipts;
      const credit = purchaseCredit + cashbookPayments;
      const vendorOpeningBalance = ledgerOpeningBalanceByKey.get(`VENDOR:${vendor.id}`);
      const openingAmount = vendorOpeningBalance && vendorOpeningBalance.entryDate <= todayKey
        ? vendorOpeningBalance.amount
        : 0;

      return {
        accountKey: `VENDOR:${vendor.id}`,
        party: isRtl ? vendor.nameAr || vendor.name : vendor.name,
        accountType: 'Vendor' as const,
        transactions: vendorPurchases.length + vendorEntries.length + (openingAmount > 0 ? 1 : 0),
        debit: debit + openingAmount,
        credit,
        balance: debit + openingAmount - credit,
      };
    });

    let cashDebit = 0;
    let cashCredit = 0;
    let bankDebit = 0;
    let bankCredit = 0;

    for (const entry of cashbookEntries) {
      const impacts = getCashbookAccountImpacts(entry, bankAccountNames);
      cashDebit += Math.max(0, impacts.CASH);
      cashCredit += Math.max(0, -impacts.CASH);
      bankDebit += Math.max(0, impacts.BANK);
      bankCredit += Math.max(0, -impacts.BANK);
    }

    const cashEntries = cashbookEntries.filter((entry) => {
      return getCashbookAccountImpacts(entry, bankAccountNames).CASH !== 0;
    });
    const bankEntries = cashbookEntries.filter((entry) => {
      return getCashbookAccountImpacts(entry, bankAccountNames).BANK !== 0;
    });
    const cashSales = sales.filter((sale) =>
      sale.status === 'COMPLETED' &&
      getPaymentAccountKind(sale.paymentMethod, bankAccountNames) === 'CASH' &&
      getSaleAppliedPayment(sale) > 0
    );
    const bankSales = sales.filter((sale) =>
      sale.status === 'COMPLETED' &&
      getPaymentAccountKind(sale.paymentMethod, bankAccountNames) === 'BANK' &&
      getSaleAppliedPayment(sale) > 0
    );
    const cashRefunds = returnVouchers.filter((voucher) =>
      getPaymentAccountKind(voucher.paymentMethod, bankAccountNames) === 'CASH' && voucher.refundAmount > 0
    );
    const bankRefunds = returnVouchers.filter((voucher) =>
      getPaymentAccountKind(voucher.paymentMethod, bankAccountNames) === 'BANK' && voucher.refundAmount > 0
    );
    cashDebit += openingCashBalance;
    cashDebit += cashSales.reduce((sum, sale) => sum + getSaleAppliedPayment(sale), 0);
    cashCredit += cashRefunds.reduce((sum, voucher) => sum + voucher.refundAmount, 0);
    bankDebit += bankSales.reduce((sum, sale) => sum + getSaleAppliedPayment(sale), 0);
    bankCredit += bankRefunds.reduce((sum, voucher) => sum + voucher.refundAmount, 0);
    bankDebit += openingBankBalance;
    const cashRow: LedgerRow = {
      accountKey: 'CASH',
      party: isRtl ? 'النقد' : 'Cash',
      accountType: 'Cash',
      transactions: cashEntries.length + cashSales.length + cashRefunds.length + (openingCashBalance > 0 ? 1 : 0),
      debit: cashDebit,
      credit: cashCredit,
      balance: 0,
    };
    cashRow.balance = cashRow.debit - cashRow.credit;
    const bankRow: LedgerRow = {
      accountKey: 'BANK',
      party: isRtl ? 'البنك' : 'Bank',
      accountType: 'Bank',
      transactions: bankEntries.length + bankSales.length + bankRefunds.length + (openingBankBalance > 0 ? 1 : 0),
      debit: bankDebit,
      credit: bankCredit,
      balance: 0,
    };
    bankRow.balance = bankRow.debit - bankRow.credit;

    return [cashRow, bankRow, ...customerRows, ...vendorRows];
  }, [
    cashbookEntries,
    customers,
    isRtl,
    ledgerOpeningBalanceByKey,
    openingCashBalance,
    openingBankBalance,
    todayKey,
    purchases,
    sales,
    returnVouchers,
    vendors,
  ]);
  const [selectedAccount, setSelectedAccount] = useState<LedgerRow | null>(null);

  useEffect(() => {
    if (!selectedAccount) return;
    const updatedAccount = rows.find((row) =>
      row.accountType === selectedAccount.accountType &&
      (selectedAccount.customerId !== undefined
        ? row.customerId === selectedAccount.customerId
        : row.party === selectedAccount.party)
    );
    if (updatedAccount && updatedAccount !== selectedAccount) {
      setSelectedAccount(updatedAccount);
    }
  }, [rows, selectedAccount]);

  useEffect(() => {
    if (initialCustomerId == null) return;
    const customerAccount = rows.find(
      (row) => row.accountType === 'Customer' && row.customerId === initialCustomerId
    );
    if (customerAccount) setSelectedAccount(customerAccount);
    onInitialCustomerSelectionHandled?.();
  }, [initialCustomerId, onInitialCustomerSelectionHandled, rows]);

  const filteredRows = rows.filter((row) =>
    (accountType === 'ALL' || row.accountType === accountType)
    && (!search || row.party.toLowerCase().includes(search.toLowerCase()))
    && (!outstandingOnly ||
      ((row.accountType === 'Customer' || row.accountType === 'Vendor') && row.balance > 0))
  );
  const totals = filteredRows.reduce(
    (sum, row) => ({
      debit: sum.debit + row.debit,
      credit: sum.credit + row.credit,
      balance: sum.balance + row.balance,
    }),
    { debit: 0, credit: 0, balance: 0 }
  );
  const currency = settings.currencySymbol || 'SAR';
  const balanceClass = (balance: number) =>
    balance < 0
      ? 'text-red-700'
      : balance > 0
        ? 'text-emerald-700'
        : 'text-blue-700';
  const customerRows = rows.filter((row) => row.accountType === 'Customer');
  const vendorRows = rows.filter((row) => row.accountType === 'Vendor');
  const receivables = customerRows.reduce((sum, row) => sum + Math.max(0, row.balance), 0);
  const payables = vendorRows.reduce((sum, row) => sum + Math.max(0, row.balance), 0);
  const cashBalance = rows.find((row) => row.accountType === 'Cash')?.balance ?? 0;
  const bankBalance = rows.find((row) => row.accountType === 'Bank')?.balance ?? 0;
  const topReceivables = customerRows
    .filter((row) => row.balance > 0)
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 5);
  const topPayables = vendorRows
    .filter((row) => row.balance > 0)
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 5);

  const selectedTransactions = useMemo(() => {
    if (!selectedAccount) return [];
    if (selectedAccount.accountType === 'Cash' || selectedAccount.accountType === 'Bank') {
      const manualTransactions = cashbookEntries
        .flatMap((entry) => {
          const selectedKind = selectedAccount.accountType === 'Cash' ? 'CASH' : 'BANK';
          const impact = getCashbookAccountImpacts(entry, bankAccountNames)[selectedKind];
          const debit = Math.max(0, impact);
          const credit = Math.max(0, -impact);
          if (debit === 0 && credit === 0) return [];
          return [{
            date: entry.entryDate,
            reference: entry.reference || '—',
            particulars: entry.description,
            debit,
            credit,
          }];
        })
        .sort((a, b) => b.date.localeCompare(a.date));
      if (selectedAccount.accountType === 'Bank') {
        const bankSaleTransactions = sales
          .filter((sale) =>
            sale.status === 'COMPLETED' &&
            getPaymentAccountKind(sale.paymentMethod, bankAccountNames) === 'BANK' &&
            getSaleAppliedPayment(sale) > 0
          )
          .map((sale) => ({
            date: sale.invoiceDate || new Date(sale.createdAt).toISOString().slice(0, 10),
            reference: sale.receiptNumber,
            particulars: 'Bank sale',
            debit: getSaleAppliedPayment(sale),
            credit: 0,
          }));
        const bankRefundTransactions = returnVouchers
          .filter((voucher) =>
            getPaymentAccountKind(voucher.paymentMethod, bankAccountNames) === 'BANK' && voucher.refundAmount > 0
          )
          .map((voucher) => ({
            date: new Date(voucher.createdAt).toISOString().slice(0, 10),
            reference: voucher.voucherNumber,
            particulars: 'Bank refund',
            debit: 0,
            credit: voucher.refundAmount,
          }));
        const bankOpeningTransaction = openingBankBalance > 0 && configuredBankOpeningBalance
          ? [{
              date: configuredBankOpeningBalance.entryDate,
              reference: 'OPENING',
              particulars: 'Opening balance',
              debit: openingBankBalance,
              credit: 0,
            }]
          : [];
        return [
          ...manualTransactions,
          ...bankSaleTransactions,
          ...bankRefundTransactions,
          ...bankOpeningTransaction,
        ].sort((a, b) => b.date.localeCompare(a.date));
      }
      const cashSaleTransactions = sales
        .filter((sale) =>
          sale.status === 'COMPLETED' &&
          getPaymentAccountKind(sale.paymentMethod, bankAccountNames) === 'CASH' &&
          getSaleAppliedPayment(sale) > 0
        )
        .map((sale) => ({
          date: sale.invoiceDate || new Date(sale.createdAt).toISOString().slice(0, 10),
          reference: sale.receiptNumber,
          particulars: 'Cash sale',
          debit: getSaleAppliedPayment(sale),
          credit: 0,
        }));
      const cashRefundTransactions = returnVouchers
        .filter((voucher) =>
          getPaymentAccountKind(voucher.paymentMethod, bankAccountNames) === 'CASH' && voucher.refundAmount > 0
        )
        .map((voucher) => ({
          date: new Date(voucher.createdAt).toISOString().slice(0, 10),
          reference: voucher.voucherNumber,
          particulars: 'Cash refund',
          debit: 0,
          credit: voucher.refundAmount,
        }));
      const cashOpeningDate = configuredCashOpeningBalance?.entryDate || cashbookOpeningBalance?.entryDate;
      const openingBalanceTransaction = openingCashBalance > 0 && cashOpeningDate
        ? [{
            date: cashOpeningDate,
            reference: 'OPENING',
            particulars: 'Opening balance',
            debit: openingCashBalance,
            credit: 0,
          }]
        : [];
      return [
        ...manualTransactions,
        ...cashSaleTransactions,
        ...cashRefundTransactions,
        ...openingBalanceTransaction,
      ]
        .sort((a, b) => b.date.localeCompare(a.date));
    }
    if (selectedAccount.accountType === 'Customer') {
      const customer = selectedAccount.customerId === undefined
        ? customers.find((item) => (isRtl ? item.nameAr || item.name : item.name) === selectedAccount.party)
        : customers.find((item) => item.id === selectedAccount.customerId);
      const customerSales = sales.filter((sale) =>
        sale.status === 'COMPLETED'
        && (customer
          ? sale.customerId === customer.id
            || ((sale.customerId === null || sale.customerId === undefined) && sale.customerName === customer.name)
          : sale.customerName === selectedAccount.party)
      );
      const customerNames = new Set(
        [selectedAccount.party, customer?.name, customer?.nameAr]
          .map((name) => name?.trim().toLocaleLowerCase())
          .filter((name): name is string => Boolean(name))
      );
      const customerCashbookTransactions = cashbookEntries
        .filter((entry) =>
          customerNames.has((entry.accountName || entry.category).trim().toLocaleLowerCase())
        )
        .map((entry) => ({
          date: entry.entryDate,
          reference: entry.reference || '—',
          particulars: entry.description || (entry.direction === 'IN' ? 'Payment received' : 'Refund paid'),
          debit: entry.direction === 'OUT' ? entry.amount : 0,
          credit: entry.direction === 'IN' ? entry.amount : 0,
        }));
      const customerOpeningBalance = ledgerOpeningBalanceByKey.get(selectedAccount.accountKey);
      return [
        ...(customerOpeningBalance && customerOpeningBalance.amount > 0 && customerOpeningBalance.entryDate <= todayKey
          ? [{
              date: customerOpeningBalance.entryDate,
              reference: 'OPENING',
              particulars: 'Opening balance',
              debit: customerOpeningBalance.amount,
              credit: 0,
            }]
          : []),
        ...customerSales
          .map((sale) => ({
            date: sale.invoiceDate || new Date(sale.createdAt).toISOString().slice(0, 10),
            reference: sale.receiptNumber,
            particulars: String(sale.paymentMethod).toUpperCase() === 'CREDIT'
              ? 'Credit sale'
              : 'Sales invoice',
            debit: sale.total,
            credit: 0,
          })),
        ...customerSales
          .map((sale) => ({
            date: sale.invoiceDate || new Date(sale.createdAt).toISOString().slice(0, 10),
            reference: sale.receiptNumber,
            particulars: 'Payment received',
            debit: 0,
            credit: getSaleAppliedPayment(sale),
          }))
          .filter((payment) => payment.credit > 0),
        ...returnVouchers
          .filter((voucher) => customerSales.some((sale) => voucher.sourceInvoices.includes(sale.receiptNumber)))
          .map((voucher) => ({
            date: new Date(voucher.createdAt).toISOString().slice(0, 10),
            reference: voucher.voucherNumber,
            particulars: 'Sales return',
            debit: 0,
            credit: voucher.refundAmount,
          })),
        ...customerCashbookTransactions,
      ].sort((a, b) => b.date.localeCompare(a.date));
    }
    const vendor = vendors.find((item) => (isRtl ? item.nameAr || item.name : item.name) === selectedAccount.party);
    const vendorNames = new Set(
      [selectedAccount.party, vendor?.name, vendor?.nameAr]
        .map((name) => name?.trim().toLocaleLowerCase())
        .filter((name): name is string => Boolean(name))
    );
    const vendorCashbookTransactions = cashbookEntries
      .filter((entry) =>
        vendorNames.has((entry.accountName || entry.category).trim().toLocaleLowerCase())
      )
      .map((entry) => ({
        date: entry.entryDate,
        reference: entry.reference || '—',
        particulars: entry.description || (entry.direction === 'IN' ? 'Receipt from vendor' : 'Payment'),
        debit: entry.direction === 'IN' ? entry.amount : 0,
        credit: entry.direction === 'OUT' ? entry.amount : 0,
      }));
    const purchaseTransactions = purchases
      .filter((purchase) => vendor && purchase.vendorId === vendor.id)
      .flatMap((purchase) => [
        {
          date: purchase.receivedDate || purchase.createdAt,
          reference: purchase.invoiceNumber,
          particulars: 'Purchase invoice',
          debit: purchase.total,
          credit: 0,
        },
        ...(purchase.paidAmount > 0
          ? [{
              date: purchase.receivedDate || purchase.createdAt,
              reference: purchase.invoiceNumber,
              particulars: 'Payment',
              debit: 0,
              credit: purchase.paidAmount,
            }]
          : []),
      ]);
    const vendorOpeningBalance = ledgerOpeningBalanceByKey.get(selectedAccount.accountKey);
    return [
      ...(vendorOpeningBalance && vendorOpeningBalance.amount > 0 && vendorOpeningBalance.entryDate <= todayKey
        ? [{
            date: vendorOpeningBalance.entryDate,
            reference: 'OPENING',
            particulars: 'Opening balance',
            debit: vendorOpeningBalance.amount,
            credit: 0,
          }]
        : []),
      ...purchaseTransactions,
      ...vendorCashbookTransactions,
    ].sort((a, b) => b.date.localeCompare(a.date));
  }, [
    cashbookEntries,
    cashbookOpeningBalance,
    customers,
    configuredBankOpeningBalance,
    configuredCashOpeningBalance,
    isRtl,
    ledgerOpeningBalanceByKey,
    openingBankBalance,
    openingCashBalance,
    purchases,
    sales,
    returnVouchers,
    selectedAccount,
    todayKey,
    vendors,
  ]);
  const selectedStatementData = useMemo(() => {
    if (!selectedAccount) {
      return {
        openingBalance: 0,
        periodDebit: 0,
        periodCredit: 0,
        closingBalance: 0,
        periodCount: 0,
        visibleRows: [] as Array<{ transaction: (typeof selectedTransactions)[number]; runningBalance: number }>,
      };
    }

    // Chronological order (oldest -> newest) for accurate B/F and running balance
    const chronological = [...selectedTransactions].reverse();
    const openingBalance = stmtDateFrom
      ? chronological.reduce(
          (sum, tx) => (tx.date < stmtDateFrom ? sum + (tx.debit - tx.credit) : sum),
          0
        )
      : 0;

    const periodEntries = chronological.filter((tx) => {
      if (stmtDateFrom && tx.date < stmtDateFrom) return false;
      if (stmtDateTo && tx.date > stmtDateTo) return false;
      return true;
    });

    let running = openingBalance;
    let periodDebit = 0;
    let periodCredit = 0;

    const rowsWithBalance = periodEntries.map((transaction) => {
      periodDebit += transaction.debit;
      periodCredit += transaction.credit;
      running = Number((running + (transaction.debit - transaction.credit)).toFixed(2));
      return { transaction, runningBalance: running };
    });

    const q = stmtSearch.trim().toLocaleLowerCase();
    const filtered = q
      ? rowsWithBalance.filter(({ transaction }) =>
          `${transaction.date} ${transaction.reference} ${transaction.particulars}`
            .toLocaleLowerCase()
            .includes(q)
        )
      : rowsWithBalance;

    return {
      openingBalance: Number(openingBalance.toFixed(2)),
      periodDebit: Number(periodDebit.toFixed(2)),
      periodCredit: Number(periodCredit.toFixed(2)),
      closingBalance: Number(running.toFixed(2)),
      periodCount: periodEntries.length,
      visibleRows: stmtChronological ? filtered : [...filtered].reverse(),
    };
  }, [selectedAccount, selectedTransactions, stmtChronological, stmtDateFrom, stmtDateTo, stmtSearch]);

  const exportExcel = () => {
    const workbook = XLSX.utils.book_new();
    const periodLabel =
      stmtDateFrom || stmtDateTo
        ? `${stmtDateFrom || 'Start'} to ${stmtDateTo || 'Today'}`
        : 'All Dates';

    if (selectedAccount) {
      const sheetRows: Array<Array<string | number>> = [
        [settings.storeName || 'Ledger Statement'],
        [`Account Ledger Statement — ${selectedAccount.party} (${selectedAccount.accountType})`],
        [`Period: ${periodLabel}`, '', `Generated: ${toLocalDateKey(new Date())}`],
        [],
        ['Date', 'Reference', 'Particulars', 'Debit', 'Credit', 'Balance'],
      ];

      if (stmtDateFrom) {
        sheetRows.push([
          stmtDateFrom,
          'B/F',
          'Opening Balance Brought Forward',
          '',
          '',
          selectedStatementData.openingBalance,
        ]);
      }

      for (const { transaction, runningBalance } of selectedStatementData.visibleRows) {
        sheetRows.push([
          transaction.date,
          transaction.reference,
          transaction.particulars,
          Number(transaction.debit.toFixed(2)),
          Number(transaction.credit.toFixed(2)),
          Number(runningBalance.toFixed(2)),
        ]);
      }

      sheetRows.push([]);
      sheetRows.push([
        '',
        'C/F',
        'Period Totals & Closing Balance',
        selectedStatementData.periodDebit,
        selectedStatementData.periodCredit,
        selectedStatementData.closingBalance,
      ]);

      const ws = XLSX.utils.aoa_to_sheet(sheetRows);
      ws['!cols'] = [
        { wch: 13 },
        { wch: 18 },
        { wch: 36 },
        { wch: 14 },
        { wch: 14 },
        { wch: 16 },
      ];
      XLSX.utils.book_append_sheet(workbook, ws, 'Account Statement');
      XLSX.writeFile(
        workbook,
        `${selectedAccount.party.replace(/[^a-z0-9]+/gi, '-')}-statement-${toLocalDateKey(new Date())}.xlsx`
      );
      return;
    }

    const summaryRows: Array<Array<string | number>> = [
      [settings.storeName || 'Ledger Summary'],
      ['General & Party Ledger Summary'],
      [`Filter: ${accountType}`, '', `Generated: ${toLocalDateKey(new Date())}`],
      [],
      ['Account', 'Type', 'Transactions', 'Debit', 'Credit', 'Balance'],
      ...filteredRows.map((row) => [
        row.party,
        row.accountType,
        row.transactions,
        Number(row.debit.toFixed(2)),
        Number(row.credit.toFixed(2)),
        Number(row.balance.toFixed(2)),
      ]),
      [],
      [
        'Grand Total',
        `${filteredRows.length} accounts`,
        filteredRows.reduce((s, r) => s + r.transactions, 0),
        Number(totals.debit.toFixed(2)),
        Number(totals.credit.toFixed(2)),
        Number(totals.balance.toFixed(2)),
      ],
    ];
    const ws = XLSX.utils.aoa_to_sheet(summaryRows);
    ws['!cols'] = [
      { wch: 28 },
      { wch: 14 },
      { wch: 14 },
      { wch: 15 },
      { wch: 15 },
      { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(workbook, ws, 'Ledger Summary');
    XLSX.writeFile(workbook, `ledger-summary-${toLocalDateKey(new Date())}.xlsx`);
  };

  const exportPdf = async () => {
    try {
      const format: PaperWidth = getPrintDocumentFormat(
        settings,
        'ledger-statement',
        settings.paperWidth === 'A4' ? 'A4' : '80mm'
      );
      const template = resolvePrintTemplate(
        'ledger-statement',
        format,
        settings.printDocumentProfiles?.['ledger-statement']?.[format]?.templateId
      );
      const fmtMoney = (val: number) =>
        `${val < 0 ? '-' : ''}${currency} ${Math.abs(val).toFixed(2)}`;
      const periodLabel =
        stmtDateFrom || stmtDateTo
          ? `${stmtDateFrom || (isRtl ? 'البداية' : 'Start')} — ${stmtDateTo || (isRtl ? 'اليوم' : 'Today')}`
          : isRtl
            ? 'جميع التواريخ'
            : 'All Dates';
      let data: PrintDocumentData;

      if (selectedAccount) {
        const rows: PrintDocumentData['rows'] = [];
        if (stmtDateFrom) {
          rows.push({
            values: [
              stmtDateFrom,
              'B/F',
              isRtl ? 'الرصيد الافتتاحي المرحّل' : 'Opening Balance B/F',
              '—',
              '—',
              fmtMoney(selectedStatementData.openingBalance),
            ],
          });
        }
        for (const { transaction, runningBalance } of selectedStatementData.visibleRows) {
          rows.push({
            values: [
              transaction.date,
              transaction.reference,
              transaction.particulars,
              transaction.debit > 0 ? fmtMoney(transaction.debit) : '—',
              transaction.credit > 0 ? fmtMoney(transaction.credit) : '—',
              fmtMoney(runningBalance),
            ],
          });
        }
        data = {
          documentType: 'ledger-statement',
          title: isRtl
            ? `كشف حساب: ${selectedAccount.party}`
            : `Account Statement — ${selectedAccount.party}`,
          companyName: settings.storeName,
          companyNameAr: settings.storeNameAr,
          companyAddress: settings.address,
          companyPhone: settings.phone,
          companyTaxId: settings.taxId,
          companyLogo: settings.storeLogoDataUrl,
          fields: [
            { label: isRtl ? 'الحساب' : 'Account', value: selectedAccount.party },
            { label: isRtl ? 'النوع' : 'Account Type', value: selectedAccount.accountType },
            { label: isRtl ? 'الفترة' : 'Period', value: periodLabel },
            { label: isRtl ? 'تاريخ الطباعة' : 'Printed On', value: toLocalDateKey(new Date()) },
          ],
          columns: isRtl
            ? ['التاريخ', 'المرجع', 'البيان', 'مدين', 'دائن', 'الرصيد']
            : ['Date', 'Reference', 'Particulars', 'Debit', 'Credit', 'Balance'],
          rows,
          totals: [
            ...(stmtDateFrom
              ? [
                  {
                    label: isRtl ? 'الرصيد الافتتاحي (B/F)' : 'Opening Balance (B/F)',
                    value: fmtMoney(selectedStatementData.openingBalance),
                  },
                ]
              : []),
            { label: isRtl ? 'إجمالي المدين' : 'Total Debit', value: fmtMoney(selectedStatementData.periodDebit) },
            { label: isRtl ? 'إجمالي الدائن' : 'Total Credit', value: fmtMoney(selectedStatementData.periodCredit) },
            { label: isRtl ? 'الرصيد الختامي (C/F)' : 'Closing Balance (C/F)', value: fmtMoney(selectedStatementData.closingBalance) },
          ],
          direction: isRtl ? 'rtl' : 'ltr',
        };
      } else {
        data = {
          documentType: 'ledger-statement',
          title: isRtl ? 'ملخص دفتر الأستاذ' : 'General & Party Ledger Summary',
          companyName: settings.storeName,
          companyNameAr: settings.storeNameAr,
          companyAddress: settings.address,
          companyPhone: settings.phone,
          companyTaxId: settings.taxId,
          companyLogo: settings.storeLogoDataUrl,
          fields: [
            { label: isRtl ? 'التصنيف' : 'Filter', value: accountType },
            { label: isRtl ? 'عدد الحسابات' : 'Accounts', value: String(filteredRows.length) },
            { label: isRtl ? 'تاريخ الطباعة' : 'Printed On', value: toLocalDateKey(new Date()) },
          ],
          columns: isRtl
            ? ['الحساب', 'النوع', 'الحركات', 'مدين', 'دائن', 'الرصيد']
            : ['Account', 'Type', 'Entries', 'Debit', 'Credit', 'Balance'],
          rows: filteredRows.map((row) => ({
            values: [
              row.party,
              row.accountType,
              String(row.transactions),
              fmtMoney(row.debit),
              fmtMoney(row.credit),
              fmtMoney(row.balance),
            ],
          })),
          totals: [
            { label: isRtl ? 'إجمالي المدين' : 'Total Debit', value: fmtMoney(totals.debit) },
            { label: isRtl ? 'إجمالي الدائن' : 'Total Credit', value: fmtMoney(totals.credit) },
            { label: isRtl ? 'صافي الرصيد' : 'Net Balance', value: fmtMoney(totals.balance) },
          ],
          direction: isRtl ? 'rtl' : 'ltr',
        };
      }

      const job = await createPrintTemplateJob(data, settings, format, template.id);
      await printTemplateJob(job);
    } catch (error) {
      console.error('Failed to print ledger statement:', error);
      window.alert(error instanceof Error ? error.message : 'Ledger statement could not be printed.');
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-3 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              {isRtl ? 'دفتر الحسابات' : 'Ledger'}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              {isRtl ? 'أرصدة العملاء والموردين والحركات المالية' : 'Customer and vendor account balances'}
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={exportExcel} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              <Download className="h-3.5 w-3.5" />
              {isRtl ? 'تصدير Excel' : 'Export Excel'}
            </button>
            <button type="button" onClick={exportPdf} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
              <FileText className="h-3.5 w-3.5" />
              {isRtl ? 'تصدير PDF' : 'Export PDF'}
            </button>
          </div>
        </header>

        {selectedAccount ? (
          <div className="space-y-4">
            <section className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAccount(null);
                    setStmtSearch('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                  <span>{isRtl ? 'رجوع' : 'Back'}</span>
                </button>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-extrabold text-slate-900">{selectedAccount.party}</h2>
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                      {selectedAccount.accountType}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {selectedStatementData.visibleRows.length} / {selectedStatementData.periodCount}{' '}
                    {isRtl ? 'حركة في الفترة' : 'entries in period'}
                  </p>
                </div>
              </div>
            </section>

            {/* 4-Card Period Accounting Summary */}
            <section className="grid grid-cols-2 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm sm:grid-cols-4 sm:divide-x sm:divide-y-0 rtl:sm:divide-x-reverse">
              <div className="px-4 py-2.5">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'الرصيد الافتتاحي (B/F)' : 'Opening Balance (B/F)'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-slate-800">
                  {currency} {selectedStatementData.openingBalance.toFixed(2)}
                </p>
              </div>
              <div className="px-4 py-2.5">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'إجمالي المدين' : 'Period Debit'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                  {currency} {selectedStatementData.periodDebit.toFixed(2)}
                </p>
              </div>
              <div className="px-4 py-2.5">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'إجمالي الدائن' : 'Period Credit'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-emerald-700">
                  {currency} {selectedStatementData.periodCredit.toFixed(2)}
                </p>
              </div>
              <div className="bg-blue-50/40 px-4 py-2.5">
                <p className="text-[11px] font-medium text-blue-700">
                  {isRtl ? 'الرصيد الختامي (C/F)' : 'Closing Balance (C/F)'}
                </p>
                <p className={`mt-0.5 font-mono text-sm font-extrabold ${balanceClass(selectedStatementData.closingBalance)}`}>
                  {currency} {selectedStatementData.closingBalance.toFixed(2)}
                </p>
              </div>
            </section>

            {/* Period Filter & Search Toolbar */}
            <section className="no-print flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500">{isRtl ? 'من' : 'From'}</span>
                  <AppDateInput
                    value={stmtDateFrom}
                    onChange={setStmtDateFrom}
                    className="h-8 rounded-lg border border-slate-200 px-2.5 text-xs"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500">{isRtl ? 'إلى' : 'To'}</span>
                  <AppDateInput
                    value={stmtDateTo}
                    onChange={setStmtDateTo}
                    className="h-8 rounded-lg border border-slate-200 px-2.5 text-xs"
                  />
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      setStmtDateFrom(toLocalDateKey(new Date(now.getFullYear(), now.getMonth(), 1)));
                      setStmtDateTo(toLocalDateKey(now));
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    {isRtl ? 'هذا الشهر' : 'This Month'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      const past = new Date(now);
                      past.setDate(past.getDate() - 30);
                      setStmtDateFrom(toLocalDateKey(past));
                      setStmtDateTo(toLocalDateKey(now));
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    {isRtl ? '30 يوم' : '30D'}
                  </button>
                  {(stmtDateFrom || stmtDateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setStmtDateFrom('');
                        setStmtDateTo('');
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      {isRtl ? 'الكل' : 'All'}
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 rtl:right-2.5 rtl:left-auto" />
                  <input
                    type="text"
                    value={stmtSearch}
                    onChange={(e) => setStmtSearch(e.target.value)}
                    placeholder={isRtl ? 'بحث بالمرجع أو البيان...' : 'Search ref / particulars...'}
                    className="h-8 w-48 rounded-lg border border-slate-200 bg-slate-50 pr-2.5 pl-8 text-xs focus:border-blue-500 focus:bg-white focus:outline-none rtl:pr-8 rtl:pl-2.5"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setStmtChronological((prev) => !prev)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowUpDown className="h-3.5 w-3.5" />
                  <span>
                    {stmtChronological
                      ? isRtl
                        ? 'الأقدم أولاً'
                        : 'Oldest First'
                      : isRtl
                        ? 'الأحدث أولاً'
                        : 'Newest First'}
                  </span>
                </button>
              </div>
            </section>

            {/* Statement Ledger Table */}
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className={`w-full min-w-[700px] text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                  <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr className="border-b border-slate-200">
                      <th className="px-4 py-3">{isRtl ? 'التاريخ' : 'Date'}</th>
                      <th className="px-4 py-3">{isRtl ? 'المرجع' : 'Reference'}</th>
                      <th className="px-4 py-3">{isRtl ? 'البيان' : 'Particulars'}</th>
                      <th className={`px-4 py-3 ${isRtl ? 'text-left' : 'text-right'}`}>{isRtl ? 'مدين' : 'Debit'}</th>
                      <th className={`px-4 py-3 ${isRtl ? 'text-left' : 'text-right'}`}>{isRtl ? 'دائن' : 'Credit'}</th>
                      <th className={`px-4 py-3 ${isRtl ? 'text-left' : 'text-right'}`}>{isRtl ? 'الرصيد' : 'Balance'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stmtChronological && stmtDateFrom && (
                      <tr className="bg-slate-50/80 font-semibold text-slate-700">
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">{stmtDateFrom}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400">B/F</td>
                        <td className="px-4 py-2.5" colSpan={3}>
                          {isRtl ? 'الرصيد الافتتاحي المرحّل' : 'Opening Balance Brought Forward'}
                        </td>
                        <td className={`px-4 py-2.5 font-mono font-bold ${isRtl ? 'text-left' : 'text-right'} ${balanceClass(selectedStatementData.openingBalance)}`}>
                          {currency} {selectedStatementData.openingBalance.toFixed(2)}
                        </td>
                      </tr>
                    )}
                    {selectedStatementData.visibleRows.map(({ transaction, runningBalance }, index) => (
                      <tr key={`${transaction.date}-${transaction.reference}-${index}`} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">{transaction.date}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700">{transaction.reference}</td>
                        <td className="px-4 py-2.5 text-slate-700">{transaction.particulars}</td>
                        <td className={`whitespace-nowrap px-4 py-2.5 font-mono ${isRtl ? 'text-left' : 'text-right'} ${transaction.debit > 0 ? 'text-slate-900 font-semibold' : 'text-slate-300'}`}>
                          {transaction.debit > 0 ? `${currency} ${transaction.debit.toFixed(2)}` : '—'}
                        </td>
                        <td className={`whitespace-nowrap px-4 py-2.5 font-mono ${isRtl ? 'text-left' : 'text-right'} ${transaction.credit > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-300'}`}>
                          {transaction.credit > 0 ? `${currency} ${transaction.credit.toFixed(2)}` : '—'}
                        </td>
                        <td className={`whitespace-nowrap px-4 py-2.5 font-mono font-bold ${isRtl ? 'text-left' : 'text-right'} ${balanceClass(runningBalance)}`}>
                          {currency} {runningBalance.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                    {!stmtChronological && stmtDateFrom && (
                      <tr className="bg-slate-50/80 font-semibold text-slate-700">
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">{stmtDateFrom}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400">B/F</td>
                        <td className="px-4 py-2.5" colSpan={3}>
                          {isRtl ? 'الرصيد الافتتاحي المرحّل' : 'Opening Balance Brought Forward'}
                        </td>
                        <td className={`px-4 py-2.5 font-mono font-bold ${isRtl ? 'text-left' : 'text-right'} ${balanceClass(selectedStatementData.openingBalance)}`}>
                          {currency} {selectedStatementData.openingBalance.toFixed(2)}
                        </td>
                      </tr>
                    )}
                    {selectedStatementData.visibleRows.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                          {isRtl ? 'لا توجد حركات لهذا الحساب في الفترة المحددة' : 'No transactions for this account in the selected period'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {selectedStatementData.periodCount > 0 && (
                    <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-800">
                      <tr>
                        <td className="px-4 py-2.5" colSpan={3}>
                          {isRtl ? 'إجماليات الفترة والرصيد الختامي (C/F)' : 'Period Totals & Closing Balance (C/F)'}
                        </td>
                        <td className={`whitespace-nowrap px-4 py-2.5 font-mono font-bold ${isRtl ? 'text-left' : 'text-right'}`}>
                          {currency} {selectedStatementData.periodDebit.toFixed(2)}
                        </td>
                        <td className={`whitespace-nowrap px-4 py-2.5 font-mono font-bold text-emerald-700 ${isRtl ? 'text-left' : 'text-right'}`}>
                          {currency} {selectedStatementData.periodCredit.toFixed(2)}
                        </td>
                        <td className={`whitespace-nowrap px-4 py-2.5 font-mono font-extrabold ${isRtl ? 'text-left' : 'text-right'} ${balanceClass(selectedStatementData.closingBalance)}`}>
                          {currency} {selectedStatementData.closingBalance.toFixed(2)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </section>
          </div>
        ) : (
          <>
        <section className="no-print space-y-3">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[
              {
                label: isRtl ? 'ذمم العملاء المدينة' : 'Customer receivables',
                value: receivables,
                detail: `${customerRows.filter((row) => row.balance > 0).length} ${isRtl ? 'حسابات مستحقة' : 'accounts due'}`,
                color: 'text-amber-700',
              },
              {
                label: isRtl ? 'ذمم الموردين الدائنة' : 'Vendor payables',
                value: payables,
                detail: `${vendorRows.filter((row) => row.balance > 0).length} ${isRtl ? 'حسابات مستحقة' : 'accounts due'}`,
                color: 'text-violet-700',
              },
              {
                label: isRtl ? 'النقد' : 'Cash',
                value: cashBalance,
                detail: isRtl ? 'الرصيد الدفتري' : 'Book balance',
                color: balanceClass(cashBalance),
              },
              {
                label: isRtl ? 'البنك' : 'Bank',
                value: bankBalance,
                detail: isRtl ? 'الرصيد الدفتري' : 'Book balance',
                color: balanceClass(bankBalance),
              },
            ].map((card) => (
              <article key={card.label} className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
                <p className="text-[11px] font-medium text-slate-500">{card.label}</p>
                <p className={`mt-1 truncate font-mono text-base font-bold tabular-nums sm:text-xl ${card.color}`}>
                  {currency}{card.value.toFixed(2)}
                </p>
                <p className="mt-1 text-[10px] text-slate-400">{card.detail}</p>
              </article>
            ))}
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            {([
              {
                title: isRtl ? 'أعلى أرصدة العملاء' : 'Top customer receivables',
                rows: topReceivables,
                empty: isRtl ? 'لا توجد ذمم مدينة مستحقة' : 'No customer balances due',
              },
              {
                title: isRtl ? 'أعلى أرصدة الموردين' : 'Top vendor payables',
                rows: topPayables,
                empty: isRtl ? 'لا توجد ذمم دائنة مستحقة' : 'No vendor balances due',
              },
            ]).map((group) => (
              <section key={group.title} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <h2 className="border-b border-slate-100 px-4 py-3 text-xs font-bold text-slate-800">
                  {group.title}
                </h2>
                {group.rows.length ? (
                  <div className="divide-y divide-slate-100">
                    {group.rows.map((row) => (
                      <button
                        key={`${row.accountType}-${row.party}`}
                        type="button"
                        onClick={() => setSelectedAccount(row)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition hover:bg-slate-50"
                      >
                        <span className="min-w-0 truncate text-xs font-medium text-slate-700">
                          {row.party}
                        </span>
                        <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-slate-900">
                          {currency}{row.balance.toFixed(2)}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="px-4 py-5 text-xs text-slate-500">{group.empty}</p>
                )}
              </section>
            ))}
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="no-print flex flex-col gap-2 border-b border-slate-200 p-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={isRtl ? 'بحث بالحساب...' : 'Search account...'} className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs" />
            </div>
            <select value={accountType} onChange={(event) => setAccountType(event.target.value as typeof accountType)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">
              <option value="ALL">{isRtl ? 'جميع الحسابات' : 'All accounts'}</option>
              <option value="Cash">{isRtl ? 'النقد' : 'Cash'}</option>
              <option value="Bank">{isRtl ? 'البنك' : 'Bank'}</option>
              <option value="Customer">{isRtl ? 'عملاء' : 'Customers'}</option>
              <option value="Vendor">{isRtl ? 'موردون' : 'Vendors'}</option>
            </select>
            <label className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                checked={outstandingOnly}
                onChange={(event) => setOutstandingOnly(event.target.checked)}
                className="rounded border-slate-300 text-blue-700 focus:ring-blue-700"
              />
              {isRtl ? 'الأرصدة المستحقة فقط' : 'Outstanding only'}
            </label>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">{isRtl ? 'الحساب' : 'Account'}</th>
                  <th className="px-4 py-3 font-semibold">{isRtl ? 'النوع' : 'Type'}</th>
                  <th className="px-4 py-3 text-center font-semibold">{isRtl ? 'الحركات' : 'Transactions'}</th>
                  <th className="px-4 py-3 text-right font-semibold">{isRtl ? 'مدين' : 'Debit'}</th>
                  <th className="px-4 py-3 text-right font-semibold">{isRtl ? 'دائن' : 'Credit'}</th>
                  <th className="px-4 py-3 text-right font-semibold">{isRtl ? 'الرصيد' : 'Balance'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row) => (
                  <tr
                    key={`${row.accountType}-${row.party}`}
                    onClick={() => setSelectedAccount(row)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedAccount(row);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    className="cursor-pointer hover:bg-slate-50 focus:bg-blue-50 focus:outline-none"
                    title={isRtl ? 'اضغط لفتح دفتر الحساب' : 'Click to open account ledger'}
                  >
                    <td className="px-4 py-3 font-semibold text-slate-800">{row.party}</td>
                    <td className="px-4 py-3 text-slate-600">{row.accountType}</td>
                    <td className="px-4 py-3 text-center text-slate-600">{row.transactions}</td>
                    <td className="px-4 py-3 text-right font-mono">{currency}{row.debit.toFixed(2)}</td>
                    <td className="px-4 py-3 text-right font-mono text-emerald-700">{currency}{row.credit.toFixed(2)}</td>
                    <td className={`px-4 py-3 text-right font-mono font-bold ${balanceClass(row.balance)}`}>{currency}{row.balance.toFixed(2)}</td>
                  </tr>
                ))}
                {filteredRows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                      {isRtl ? 'لا توجد حسابات مطابقة' : 'No matching accounts'}
                    </td>
                  </tr>
                )}
              </tbody>
              {filteredRows.length > 0 && (
                <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-800">
                  <tr>
                    <td className="px-4 py-3" colSpan={2}>
                      {isRtl ? 'الإجمالي' : 'Grand Total'} ({filteredRows.length})
                    </td>
                    <td className="px-4 py-3 text-center font-mono">
                      {filteredRows.reduce((s, r) => s + r.transactions, 0)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      {currency} {totals.debit.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-emerald-700">
                      {currency} {totals.credit.toFixed(2)}
                    </td>
                    <td className={`px-4 py-3 text-right font-mono font-bold ${balanceClass(totals.balance)}`}>
                      {currency} {totals.balance.toFixed(2)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
          </>
        )}
      </div>
    </div>
  );
};
