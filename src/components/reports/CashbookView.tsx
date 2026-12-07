import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CreditCard,
  Eye,
  History,
  RotateCcw,
  Search,
  User,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CashbookBillAllocationInput,
  CashbookEntry,
  CashbookSettlementType,
  CreateCashbookEntryInput,
} from '../../types/pos';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  getCashbookAccountImpacts,
  getPaymentAccountKind,
} from '../../utils/cashbookAccounting';
import { toLocalDateKey } from '../../utils/dateFilters';
import { getSaleAppliedPayment } from '../../utils/saleBalances';
import { AppDateInput } from '../AppDateInput';
import {
  AdvanceAdjustModal,
  BillAllocationPanel,
  getPendingBillsForParty,
} from './BillAllocationPanel';
import { SummaryMetricStrip } from './ReportShared';
import { dateKeyFor } from './reportCalculations';
import type { AccountBalanceOption, CashbookTab, ReportsViewProps } from './types';

interface SearchableAccountInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  options: string[];
  balances: ReadonlyMap<string, AccountBalanceOption>;
  currency: string;
  value: string;
  onChange: (value: string) => void;
}

const SearchableAccountInput: React.FC<SearchableAccountInputProps> = ({
  options,
  balances,
  currency,
  value,
  onChange,
  className = '',
  ...inputProps
}) => {
  const listId = useId();
  const listboxRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const filteredOptions = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    if (!query) return options;
    return options.filter((option) => option.toLocaleLowerCase().includes(query));
  }, [options, searchQuery]);

  useEffect(() => {
    if (!isOpen || activeIndex < 0 || !listboxRef.current) return;
    const activeEl = listboxRef.current.children[activeIndex] as HTMLElement | undefined;
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  const openSearch = () => {
    setSearchQuery('');
    setIsOpen(true);
    const exactIdx = options.findIndex(
      (opt) => opt.trim().toLocaleLowerCase() === value.trim().toLocaleLowerCase()
    );
    setActiveIndex(exactIdx >= 0 ? exactIdx : options.length > 0 ? 0 : -1);
  };

  const selectOption = (option: string) => {
    onChange(option);
    setSearchQuery('');
    setIsOpen(false);
    setActiveIndex(-1);
  };

  return (
    <div className="relative w-full">
      <input
        {...inputProps}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-activedescendant={
          isOpen && activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined
        }
        autoComplete="off"
        value={isOpen ? searchQuery : value}
        placeholder={isOpen && value ? value : inputProps.placeholder}
        onFocus={openSearch}
        onClick={() => {
          if (!isOpen) openSearch();
        }}
        onBlur={() => {
          setIsOpen(false);
          setSearchQuery('');
        }}
        onChange={(event) => {
          const nextQuery = event.target.value;
          setSearchQuery(nextQuery);
          setIsOpen(true);
          const query = nextQuery.trim().toLocaleLowerCase();
          const nextMatches = query
            ? options.filter((option) => option.toLocaleLowerCase().includes(query))
            : options;
          setActiveIndex(nextMatches.length > 0 ? 0 : -1);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (!isOpen) {
              openSearch();
              return;
            }
            setActiveIndex((current) => Math.min(current + 1, filteredOptions.length - 1));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActiveIndex((current) => Math.max(current - 1, 0));
          } else if (event.key === 'Escape') {
            setIsOpen(false);
            setSearchQuery('');
            setActiveIndex(-1);
          } else if (
            event.key === 'Enter' &&
            isOpen &&
            activeIndex >= 0 &&
            filteredOptions[activeIndex]
          ) {
            event.preventDefault();
            event.stopPropagation();
            selectOption(filteredOptions[activeIndex]);
          }
        }}
        className={className}
      />
      {isOpen && (
        <div
          ref={listboxRef}
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
        >
          {filteredOptions.length > 0 ? (
            filteredOptions.map((option, index) => {
              const balanceSummary = balances.get(option.trim().toLocaleLowerCase());
              const balance = balanceSummary?.amount ?? 0;
              return (
                <button
                  key={option}
                  id={`${listId}-option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={activeIndex === index}
                  tabIndex={-1}
                  onPointerDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectOption(option)}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-start text-xs font-medium transition-colors ${
                    activeIndex === index
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate font-semibold">{option}</span>
                  <span
                    className={`shrink-0 font-mono text-[11px] tabular-nums ${
                      activeIndex === index
                        ? 'text-blue-100'
                        : balance < 0
                          ? 'text-rose-700'
                          : 'text-slate-500'
                    }`}
                  >
                    {balanceSummary?.label && (
                      <span className="me-1.5 opacity-75">{balanceSummary.label}</span>
                    )}
                    {balance < 0 ? '-' : ''}
                    {currency}
                    {Math.abs(balance).toFixed(2)}
                  </span>
                </button>
              );
            })
          ) : (
            <p className="px-3 py-2 text-xs text-slate-500">No matching accounts</p>
          )}
        </div>
      )}
    </div>
  );
};

export const CashbookView: React.FC<Omit<ReportsViewProps, 'mode'>> = ({
  sales,
  returnVouchers,
  purchases,
  purchaseReturnVouchers = [],
  customers = [],
  vendors = [],
  ledgerOpeningBalances = [],
  cashbookEntries,
  cashbookOpeningBalance,
  canManageCashbook,
  accountOptions = [],
  bankAccountNames = [],
  onCreateCashbookEntry,
  onUpdateCashbookEntry,
  onDeleteCashbookEntry,
  onAdjustCashbookAllocations,
  initialSettlementTarget,
  onInitialSettlementHandled,
  cashbookTab,
  onCashbookTabChange,
  showCashbookTabs = true,
  settings,
}) => {
  const { isRtl } = useLanguage();
  const currency = isRtl ? 'ر.س ' : settings.currencySymbol || 'SAR ';

  const [internalCashbookTab, setInternalCashbookTab] = useState<CashbookTab>('RECEIPT');
  const activeCashbookTab = cashbookTab ?? internalCashbookTab;

  const [entryDate, setEntryDate] = useState(toLocalDateKey(new Date()));
  const [entryDirection, setEntryDirection] = useState<'IN' | 'OUT'>('IN');
  const [entryPaymentType, setEntryPaymentType] = useState<'CASH' | 'BANK'>('CASH');
  const [entryAccount, setEntryAccount] = useState('');
  const [entryDescription, setEntryDescription] = useState('');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryReference, setEntryReference] = useState('');
  const [entryEmployeeName, setEntryEmployeeName] = useState('');
  const [settlementType, setSettlementType] = useState<CashbookSettlementType>('ON_ACCOUNT');
  const [billAllocations, setBillAllocations] = useState<Record<number, number>>({});
  const [adjustingEntry, setAdjustingEntry] = useState<CashbookEntry | null>(null);
  const [cashbookError, setCashbookError] = useState<string | null>(null);
  const [savingCashbook, setSavingCashbook] = useState(false);

  const [query, setQuery] = useState('');
  const [historyDirectionFilter, setHistoryDirectionFilter] = useState<'ALL' | 'IN' | 'OUT'>('ALL');
  const [historyPaymentFilter, setHistoryPaymentFilter] = useState<'ALL' | 'CASH' | 'BANK'>('ALL');

  const [selectedHistoryEntry, setSelectedHistoryEntry] = useState<
    (typeof cashbookEntries)[number] | null
  >(null);
  const [historyDraft, setHistoryDraft] = useState<Omit<
    CreateCashbookEntryInput,
    'createdBy'
  > | null>(null);
  const [historyAmountText, setHistoryAmountText] = useState('');
  const [historyActionError, setHistoryActionError] = useState<string | null>(null);
  const [historyActionBusy, setHistoryActionBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    setEntryDirection(activeCashbookTab === 'PAYMENT' ? 'OUT' : 'IN');
    setBillAllocations({});
    setCashbookError(null);
  }, [activeCashbookTab]);

  useEffect(() => {
    if (!initialSettlementTarget) return;
    const nextTab: CashbookTab = initialSettlementTarget.direction === 'OUT' ? 'PAYMENT' : 'RECEIPT';
    if (onCashbookTabChange) {
      onCashbookTabChange(nextTab);
    } else {
      setInternalCashbookTab(nextTab);
    }
    setEntryDirection(initialSettlementTarget.direction);
    setEntryAccount(initialSettlementTarget.partyName);
    setSettlementType('AGAINST_REF');
    setBillAllocations({ [initialSettlementTarget.voucherId]: initialSettlementTarget.balanceDue });
    setEntryAmount(initialSettlementTarget.balanceDue.toFixed(2));
    setEntryDescription(
      initialSettlementTarget.direction === 'IN'
        ? isRtl
          ? `قبض مقابل فاتورة ${initialSettlementTarget.voucherNumber}`
          : `Receipt against ${initialSettlementTarget.voucherNumber}`
        : isRtl
          ? `دفع مقابل فاتورة ${initialSettlementTarget.voucherNumber}`
          : `Payment against ${initialSettlementTarget.voucherNumber}`
    );
    setCashbookError(null);
    onInitialSettlementHandled?.();
  }, [initialSettlementTarget, isRtl, onCashbookTabChange, onInitialSettlementHandled]);

  const pendingPartyBills = useMemo(
    () =>
      getPendingBillsForParty({
        direction: entryDirection,
        partyName: entryAccount,
        customers,
        vendors,
        sales,
        purchases,
        purchaseReturnVouchers,
      }),
    [entryDirection, entryAccount, customers, vendors, sales, purchases, purchaseReturnVouchers]
  );

  const selectableAccounts = useMemo(
    () =>
      Array.from(
        new Set(
          accountOptions.length > 0
            ? ['Cash', ...accountOptions]
            : ['Cash', 'Bank']
        )
      ),
    [accountOptions]
  );

  const accountBalances = useMemo(() => {
    const normalize = (value: string) => value.trim().toLocaleLowerCase();
    const balances = new Map<string, AccountBalanceOption>();
    const bankNameSet = new Set(bankAccountNames.map(normalize).filter(Boolean));
    const todayKey = toLocalDateKey(new Date());
    const openingByKey = new Map(ledgerOpeningBalances.map((b) => [b.accountKey, b]));
    const configuredCashOpening = openingByKey.get('CASH') || cashbookOpeningBalance;
    const configuredBankOpening = openingByKey.get('BANK') || null;
    const cashOpeningApplies =
      Boolean(configuredCashOpening) && configuredCashOpening!.entryDate <= todayKey;
    const bankOpeningApplies =
      Boolean(configuredBankOpening) && configuredBankOpening!.entryDate <= todayKey;

    for (const account of selectableAccounts) {
      const accountName = normalize(account);
      const customer = customers.find(
        (item) =>
          normalize(item.name) === accountName ||
          normalize(item.nameAr || '') === accountName
      );
      const vendor = vendors.find(
        (item) =>
          normalize(item.name) === accountName ||
          normalize(item.nameAr || '') === accountName
      );
      const matchingSales = sales.filter(
        (sale) =>
          sale.status === 'COMPLETED' &&
          (customer
            ? sale.customerId === customer.id ||
              ((sale.customerId === null || sale.customerId === undefined) &&
                sale.customerName === customer.name)
            : normalize(sale.customerName) === accountName)
      );
      const matchingReturns = returnVouchers.filter((voucher) =>
        matchingSales.some((sale) => voucher.sourceInvoices.includes(sale.receiptNumber))
      );
      const matchingPurchases = purchases.filter((purchase) =>
        vendor
          ? purchase.vendorId === vendor.id
          : normalize(purchase.vendorName) === accountName
      );
      const matchingEntries = cashbookEntries.filter(
        (entry) => normalize(entry.accountName || entry.category) === accountName
      );
      const isCash = accountName === 'cash';
      const isBank =
        accountName === 'bank' ||
        accountName.includes('bank') ||
        bankNameSet.has(accountName);
      let balance = 0;

      if (customer || matchingSales.length > 0) {
        balance =
          matchingSales.reduce((sum, sale) => sum + sale.total - getSaleAppliedPayment(sale), 0) -
          matchingReturns.reduce((sum, voucher) => sum + voucher.refundAmount, 0) +
          matchingEntries.reduce(
            (sum, entry) => sum + (entry.direction === 'IN' ? -entry.amount : entry.amount),
            0
          );
      } else if (vendor || matchingPurchases.length > 0) {
        balance =
          matchingPurchases.reduce(
            (sum, purchase) => sum + purchase.total - purchase.paidAmount,
            0
          ) +
          matchingEntries.reduce(
            (sum, entry) => sum + (entry.direction === 'IN' ? entry.amount : -entry.amount),
            0
          );
      } else if (isCash || isBank) {
        const selectedKind = isCash ? 'CASH' : 'BANK';
        const openingRecord = isCash ? configuredCashOpening : configuredBankOpening;
        const openingApplies = isCash ? cashOpeningApplies : bankOpeningApplies;

        if (openingApplies && openingRecord) {
          balance += openingRecord.amount;
        }

        for (const entry of cashbookEntries) {
          if (!openingApplies || !openingRecord || entry.entryDate >= openingRecord.entryDate) {
            balance += getCashbookAccountImpacts(entry, bankAccountNames)[selectedKind];
          }
        }
        balance += sales
          .filter((sale) => {
            if (
              sale.status !== 'COMPLETED' ||
              getPaymentAccountKind(sale.paymentMethod, bankAccountNames) !== selectedKind
            ) {
              return false;
            }
            if (!openingApplies || !openingRecord) return true;
            return dateKeyFor(sale.invoiceDate || sale.createdAt) >= openingRecord.entryDate;
          })
          .reduce((sum, sale) => sum + getSaleAppliedPayment(sale), 0);
        balance -= returnVouchers
          .filter((voucher) => {
            if (getPaymentAccountKind(voucher.paymentMethod, bankAccountNames) !== selectedKind) {
              return false;
            }
            if (!openingApplies || !openingRecord) return true;
            return dateKeyFor(voucher.createdAt) >= openingRecord.entryDate;
          })
          .reduce((sum, voucher) => sum + voucher.refundAmount, 0);
      } else {
        balance = matchingEntries.reduce(
          (sum, entry) => sum + (entry.direction === 'IN' ? entry.amount : -entry.amount),
          0
        );
      }

      const label =
        customer || matchingSales.length > 0
          ? isRtl
            ? 'ذمم مدينة'
            : 'Receivable'
          : vendor || matchingPurchases.length > 0
            ? isRtl
              ? 'ذمم دائنة'
              : 'Payable'
            : isRtl
              ? 'الرصيد الحالي'
              : 'Current balance';
      balances.set(accountName, { amount: balance, label });
    }

    return balances;
  }, [
    bankAccountNames,
    cashbookEntries,
    cashbookOpeningBalance,
    customers,
    isRtl,
    ledgerOpeningBalances,
    purchases,
    returnVouchers,
    sales,
    selectableAccounts,
    vendors,
  ]);

  const contraPaymentAccount = getPaymentAccountKind(entryPaymentType, bankAccountNames);
  const contraOffsetAccount = getPaymentAccountKind(entryAccount, bankAccountNames);
  const contraIncreasingAccount =
    entryDirection === 'OUT' ? contraOffsetAccount : contraPaymentAccount;
  const contraDecreasingAccount =
    entryDirection === 'OUT' ? contraPaymentAccount : contraOffsetAccount;
  const contraAccountLabel = (kind: 'CASH' | 'BANK' | null) =>
    kind === 'CASH' ? 'Cash' : 'Bank';
  const contraHint =
    contraPaymentAccount &&
    contraOffsetAccount &&
    contraPaymentAccount !== contraOffsetAccount
      ? isRtl
        ? `قيد تحويل: يزيد ${contraAccountLabel(contraIncreasingAccount)} وينخفض ${contraAccountLabel(contraDecreasingAccount)}.`
        : `Contra entry: ${contraAccountLabel(contraIncreasingAccount)} increases; ${contraAccountLabel(contraDecreasingAccount)} decreases.`
      : null;

  const sameAccountWarning =
    contraPaymentAccount &&
    contraOffsetAccount &&
    contraPaymentAccount === contraOffsetAccount
      ? isRtl
        ? `تنبيه: وسيلة الدفع والحساب كلاهما ${contraAccountLabel(contraPaymentAccount)}. للتحويل بين النقد والبنك، اختر الحساب الآخر.`
        : `Note: Both payment mode and account are ${contraAccountLabel(contraPaymentAccount)}. For a transfer, select the other account.`
      : null;

  const selectedAccountSummary = useMemo(() => {
    const normalize = (value: string) => value.trim().toLocaleLowerCase();
    const accountName = normalize(entryAccount);
    const customer = customers.find(
      (item) =>
        normalize(item.name) === accountName ||
        normalize(item.nameAr || '') === accountName
    );
    const vendor = vendors.find(
      (item) =>
        normalize(item.name) === accountName ||
        normalize(item.nameAr || '') === accountName
    );
    const matchingSales = sales.filter(
      (sale) =>
        sale.status === 'COMPLETED' &&
        (customer
          ? sale.customerId === customer.id ||
            ((sale.customerId === null || sale.customerId === undefined) &&
              sale.customerName === customer.name)
          : normalize(sale.customerName) === accountName)
    );
    const matchingReturns = returnVouchers.filter((voucher) =>
      matchingSales.some((sale) => voucher.sourceInvoices.includes(sale.receiptNumber))
    );
    const matchingPurchases = purchases.filter((purchase) =>
      vendor
        ? purchase.vendorId === vendor.id
        : normalize(purchase.vendorName) === accountName
    );
    const matchingEntries = cashbookEntries.filter(
      (entry) => normalize(entry.accountName || entry.category) === accountName
    );
    const activities = [
      ...matchingEntries.map((entry) => ({
        date: entry.entryDate,
        reference: entry.reference,
        label: entry.description || (entry.direction === 'IN' ? 'Receipt' : 'Payment'),
        amount: entry.amount,
      })),
      ...matchingSales.map((sale) => ({
        date: sale.invoiceDate || dateKeyFor(sale.createdAt),
        reference: sale.receiptNumber,
        label: 'Sales invoice',
        amount: sale.total,
      })),
      ...matchingReturns.map((voucher) => ({
        date: dateKeyFor(voucher.createdAt),
        reference: voucher.voucherNumber,
        label: 'Sales return',
        amount: voucher.refundAmount,
      })),
      ...matchingPurchases.map((purchase) => ({
        date: purchase.receivedDate || dateKeyFor(purchase.createdAt),
        reference: purchase.invoiceNumber,
        label: 'Purchase invoice',
        amount: purchase.total,
      })),
    ].sort((a, b) => dateKeyFor(b.date).localeCompare(dateKeyFor(a.date)));

    const accountType =
      accountName === 'cash'
        ? 'Cash'
        : accountName === 'bank'
          ? 'Bank'
          : customer
            ? 'Customer'
            : vendor
              ? 'Vendor'
              : 'Account';
    const accountDetails = customer
      ? [customer.phone, customer.address].filter(Boolean).join(' · ')
      : vendor
        ? [vendor.phone, vendor.address].filter(Boolean).join(' · ')
        : `${accountType} · ${matchingEntries.length} ${isRtl ? 'معاملة' : 'transactions'}`;
    return {
      accountType,
      accountDetails,
      pendingBalance: accountBalances.get(accountName)?.amount ?? 0,
      balanceLabel:
        accountBalances.get(accountName)?.label ??
        (isRtl ? 'الرصيد الحالي' : 'Current balance'),
      lastTransaction: activities[0] || null,
    };
  }, [
    accountBalances,
    cashbookEntries,
    customers,
    entryAccount,
    isRtl,
    purchases,
    returnVouchers,
    sales,
    vendors,
  ]);

  const cashbookTransactions = useMemo(
    () =>
      [...cashbookEntries]
        .map((entry) => ({
          id: entry.id,
          date: entry.entryDate,
          createdAt: entry.createdAt,
          direction: entry.direction,
          category: entry.category,
          paymentType: entry.paymentType,
          accountName: entry.accountName,
          description: entry.description,
          reference: entry.reference,
          amount: entry.amount,
          settlementType: entry.settlementType || 'ON_ACCOUNT',
          allocations: entry.allocations || [],
          createdBy: entry.createdBy,
        }))
        .sort((a, b) => b.date.localeCompare(a.date)),
    [cashbookEntries]
  );

  const cashbookEntryTotals = useMemo(
    () =>
      cashbookTransactions.reduce(
        (totals, transaction) => {
          const cashImpact = getCashbookAccountImpacts(transaction, bankAccountNames).CASH;
          if (cashImpact > 0) totals.cashIn += cashImpact;
          else totals.cashOut -= cashImpact;
          return totals;
        },
        { cashIn: 0, cashOut: 0 }
      ),
    [bankAccountNames, cashbookTransactions]
  );

  const visibleCashbookTransactions = useMemo(() => {
    const search = query.trim().toLowerCase();
    return cashbookTransactions.filter((transaction) => {
      if (
        historyDirectionFilter !== 'ALL' &&
        transaction.direction !== historyDirectionFilter
      ) {
        return false;
      }
      const pType = (
        transaction.paymentType ||
        (transaction.category === 'BANK' ? 'BANK' : 'CASH')
      ).toUpperCase();
      if (historyPaymentFilter !== 'ALL' && pType !== historyPaymentFilter) {
        return false;
      }
      if (!search) return true;
      return [
        transaction.date,
        transaction.direction,
        transaction.category === 'CASH'
          ? 'Cash'
          : transaction.category === 'BANK'
            ? 'Bank'
            : transaction.category,
        transaction.accountName || '',
        transaction.description,
        transaction.reference,
        transaction.createdBy,
      ].some((value) => value.toLowerCase().includes(search));
    });
  }, [cashbookTransactions, historyDirectionFilter, historyPaymentFilter, query]);

  const resetForm = () => {
    setEntryPaymentType('CASH');
    setEntryAccount('');
    setEntryDescription('');
    setEntryAmount('');
    setEntryReference('');
    setEntryEmployeeName('');
    setSettlementType('ON_ACCOUNT');
    setBillAllocations({});
    setCashbookError(null);
  };

  const handleCreateEntry = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCashbookError(null);
    const trimmedAccount = entryAccount.trim();
    const parsedAmount = Number(entryAmount);
    if (!entryDate) {
      setCashbookError(isRtl ? 'يرجى اختيار التاريخ.' : 'Please select a valid date.');
      return;
    }
    if (!trimmedAccount) {
      setCashbookError(isRtl ? 'يرجى اختيار الحساب.' : 'Please select or enter an account.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setCashbookError(
        isRtl ? 'يجب أن يكون المبلغ أكبر من صفر.' : 'Amount must be greater than 0.00.'
      );
      return;
    }
    const allocationsPayload: CashbookBillAllocationInput[] =
      settlementType === 'AGAINST_REF'
        ? pendingPartyBills
            .filter((b) => (billAllocations[b.voucherId] || 0) > 0)
            .map((b) => ({
              voucherType: b.voucherType,
              voucherId: b.voucherId,
              voucherNumber: b.voucherNumber,
              allocatedAmount: Number((billAllocations[b.voucherId] || 0).toFixed(2)),
            }))
        : [];
    const totalAllocated = allocationsPayload.reduce((sum, a) => sum + a.allocatedAmount, 0);
    if (totalAllocated > parsedAmount + 0.01) {
      setCashbookError(
        isRtl
          ? 'إجمالي المبلغ المخصص للفواتير يتجاوز مبلغ السند.'
          : 'Total allocated to bills cannot exceed the voucher amount.'
      );
      return;
    }
    setSavingCashbook(true);
    try {
      await onCreateCashbookEntry({
        entryDate,
        direction: entryDirection,
        category: trimmedAccount,
        paymentType: entryPaymentType,
        accountName: trimmedAccount,
        description: entryDescription.trim(),
        amount: parsedAmount,
        reference: entryReference.trim(),
        employeeName: entryEmployeeName.trim() || undefined,
        settlementType,
        allocations: allocationsPayload,
      });
      resetForm();
    } catch (error) {
      setCashbookError(
        error instanceof Error ? error.message : 'Failed to save cashbook entry.'
      );
    } finally {
      setSavingCashbook(false);
    }
  };

  const beginEditingHistoryEntry = () => {
    if (!selectedHistoryEntry) return;
    setHistoryActionError(null);
    setHistoryAmountText(String(selectedHistoryEntry.amount));
    setHistoryDraft({
      entryDate: selectedHistoryEntry.entryDate,
      direction: selectedHistoryEntry.direction,
      category: selectedHistoryEntry.category,
      paymentType: selectedHistoryEntry.paymentType || 'CASH',
      accountName: selectedHistoryEntry.accountName || selectedHistoryEntry.category,
      description: selectedHistoryEntry.description,
      amount: selectedHistoryEntry.amount,
      reference: selectedHistoryEntry.reference,
    });
  };

  const handleUpdateHistoryEntry = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedHistoryEntry || !historyDraft || !onUpdateCashbookEntry) return;
    const trimmedAccount = (historyDraft.accountName || historyDraft.category || '').trim();
    const parsedAmount = Number(historyAmountText);
    if (!historyDraft.entryDate) {
      setHistoryActionError(isRtl ? 'يرجى اختيار التاريخ.' : 'Please select a valid date.');
      return;
    }
    if (!trimmedAccount) {
      setHistoryActionError(isRtl ? 'يرجى اختيار الحساب.' : 'Please select or enter an account.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setHistoryActionError(
        isRtl ? 'يجب أن يكون المبلغ أكبر من صفر.' : 'Amount must be greater than 0.00.'
      );
      return;
    }
    setHistoryActionBusy(true);
    setHistoryActionError(null);
    try {
      await onUpdateCashbookEntry(selectedHistoryEntry.id, {
        ...historyDraft,
        accountName: trimmedAccount,
        category: trimmedAccount,
        description: historyDraft.description.trim(),
        reference: (historyDraft.reference || '').trim(),
        amount: parsedAmount,
      });
      setSelectedHistoryEntry(null);
      setHistoryDraft(null);
    } catch (error) {
      setHistoryActionError(
        error instanceof Error ? error.message : 'Failed to update cashbook transaction.'
      );
    } finally {
      setHistoryActionBusy(false);
    }
  };

  const handleDeleteHistoryEntry = async () => {
    if (!selectedHistoryEntry || !onDeleteCashbookEntry) return;
    setHistoryActionBusy(true);
    setHistoryActionError(null);
    try {
      await onDeleteCashbookEntry(selectedHistoryEntry.id);
      setSelectedHistoryEntry(null);
      setHistoryDraft(null);
      setConfirmingDelete(false);
    } catch (error) {
      setHistoryActionError(
        error instanceof Error ? error.message : 'Failed to delete cashbook transaction.'
      );
    } finally {
      setHistoryActionBusy(false);
    }
  };

  const openHistoryEntry = (entryId: number) => {
    const entry = cashbookEntries.find((item) => item.id === entryId);
    if (!entry) return;
    setSelectedHistoryEntry(entry);
    setHistoryDraft(null);
    setHistoryActionError(null);
    setConfirmingDelete(false);
  };

  const cashInHandBalance = accountBalances.get('cash')?.amount ?? 0;
  const bankBalanceTotal =
    accountBalances.get('bank')?.amount ??
    (bankAccountNames[0]
      ? accountBalances.get(bankAccountNames[0].trim().toLocaleLowerCase())?.amount
      : undefined) ??
    0;
  const AccountIcon =
    selectedAccountSummary.accountType === 'Customer'
      ? User
      : selectedAccountSummary.accountType === 'Vendor'
        ? Building2
        : selectedAccountSummary.accountType === 'Bank'
          ? CreditCard
          : Wallet;

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="flex-1 min-h-0 overflow-y-auto bg-slate-50/90 p-3 lg:p-6"
    >
      <div className="mx-auto max-w-[1160px] space-y-4">
        {/* Modern Header & Segmented Tab Switcher */}
        {showCashbookTabs && (
          <header className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <Wallet className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-sm font-extrabold tracking-tight text-slate-900">
                  {isRtl ? 'المدفوعات والمقبوضات' : 'Payment & Receipts'}
                </h1>
                <p className="text-[11px] text-slate-500">
                  {isRtl
                    ? 'إدارة سندات القبض والصرف والتحويلات النقدية والبنكية'
                    : 'Record receipts, payments, and bank/cash transfers'}
                </p>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Cashbook"
              className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1"
            >
              {(
                [
                  {
                    id: 'RECEIPT' as const,
                    label: isRtl ? 'سند قبض' : 'Receipt (In)',
                    icon: ArrowDownLeft,
                    activeClass: 'bg-white text-emerald-700 shadow-xs ring-1 ring-slate-200',
                  },
                  {
                    id: 'PAYMENT' as const,
                    label: isRtl ? 'سند صرف' : 'Payment (Out)',
                    icon: ArrowUpRight,
                    activeClass: 'bg-white text-rose-700 shadow-xs ring-1 ring-slate-200',
                  },
                  {
                    id: 'HISTORY' as const,
                    label: isRtl ? 'السجل' : 'Transactions',
                    icon: History,
                    count: cashbookTransactions.length,
                    activeClass: 'bg-white text-blue-700 shadow-xs ring-1 ring-slate-200',
                  },
                ]
              ).map((tab) => {
                const active = activeCashbookTab === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setInternalCashbookTab(tab.id);
                      onCashbookTabChange?.(tab.id);
                      setEntryDirection(tab.id === 'PAYMENT' ? 'OUT' : 'IN');
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? tab.activeClass
                        : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                    {typeof tab.count === 'number' && (
                      <span className="rounded-full bg-slate-200/80 px-1.5 py-0.2 font-mono text-[10px] text-slate-700">
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </header>
        )}

        {/* Compact 4-Column Summary Strip (Always Visible) */}
        <SummaryMetricStrip
          ariaLabel={isRtl ? 'ملخص المدفوعات والمقبوضات' : 'Payment & Receipts summary'}
          columns={4}
          metrics={[
            {
              label: isRtl ? 'النقد في الصندوق' : 'Cash in Hand',
              value: `${cashInHandBalance < 0 ? '-' : ''}${currency}${Math.abs(cashInHandBalance).toFixed(2)}`,
              valueClassName: cashInHandBalance >= 0 ? 'text-blue-700' : 'text-rose-700',
            },
            {
              label: isRtl ? 'رصيد البنك' : 'Bank Balance',
              value: `${bankBalanceTotal < 0 ? '-' : ''}${currency}${Math.abs(bankBalanceTotal).toFixed(2)}`,
              valueClassName: bankBalanceTotal >= 0 ? 'text-slate-900' : 'text-rose-700',
            },
            {
              label: isRtl ? 'المقبوضات النقدية' : 'Cash In',
              value: `${currency}${cashbookEntryTotals.cashIn.toFixed(2)}`,
              valueClassName: 'text-emerald-700',
            },
            {
              label: isRtl ? 'المدفوعات النقدية' : 'Cash Out',
              value: `${currency}${cashbookEntryTotals.cashOut.toFixed(2)}`,
              valueClassName: 'text-rose-700',
            },
          ]}
        />

        {/* PAYMENT / RECEIPT 2-COLUMN WORKSPACE */}
        {(activeCashbookTab === 'PAYMENT' || activeCashbookTab === 'RECEIPT') &&
          canManageCashbook && (
            <div className="no-print grid gap-4 lg:grid-cols-12">
              {/* Left: Voucher Form */}
              <form
                onSubmit={handleCreateEntry}
                onKeyDown={(event) => {
                  if (
                    event.key !== 'Enter' ||
                    event.nativeEvent.isComposing ||
                    !(event.target instanceof HTMLElement) ||
                    !event.target.matches('input, select, textarea')
                  ) {
                    return;
                  }
                  const fields = Array.from(
                    event.currentTarget.querySelectorAll<HTMLElement>(
                      'input:not([type="hidden"]):not([tabindex="-1"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), button[type="submit"]:not(:disabled)'
                    )
                  ).filter((field) => field.getClientRects().length > 0);
                  const currentIndex = fields.indexOf(event.target);
                  if (currentIndex < 0 || currentIndex >= fields.length - 1) return;
                  event.preventDefault();
                  fields[currentIndex + 1].focus();
                }}
                className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-8"
              >
                <div
                  className={`flex items-center justify-between border-b px-5 py-3.5 ${
                    activeCashbookTab === 'PAYMENT'
                      ? 'border-rose-100 bg-rose-50/70'
                      : 'border-emerald-100 bg-emerald-50/70'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-xl shadow-xs ${
                        activeCashbookTab === 'PAYMENT'
                          ? 'bg-rose-600 text-white'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {activeCashbookTab === 'PAYMENT' ? (
                        <ArrowUpRight className="h-4.5 w-4.5" />
                      ) : (
                        <ArrowDownLeft className="h-4.5 w-4.5" />
                      )}
                    </div>
                    <div>
                      <h2 className="text-sm font-extrabold text-slate-900">
                        {activeCashbookTab === 'PAYMENT'
                          ? isRtl
                            ? 'إنشاء سند صرف جديد'
                            : 'New Payment Voucher'
                          : isRtl
                            ? 'إنشاء سند قبض جديد'
                            : 'New Receipt Voucher'}
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        {activeCashbookTab === 'PAYMENT'
                          ? isRtl
                            ? 'تسجيل المبالغ المدفوعة للموردين أو المصروفات'
                            : 'Record money paid out to vendors or expenses'
                          : isRtl
                            ? 'تسجيل المبالغ المستلمة من العملاء أو الإيرادات'
                            : 'Record money received from customers or other income'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 p-5 sm:grid-cols-2">
                  <label className="space-y-1.5 text-xs font-semibold text-slate-700">
                    <span>{isRtl ? 'التاريخ' : 'Voucher Date'}</span>
                    <AppDateInput
                      required
                      value={entryDate}
                      onChange={setEntryDate}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-sm font-normal focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </label>

                  <div className="space-y-1.5 text-xs font-semibold text-slate-700">
                    <span>{isRtl ? 'وسيلة الدفع' : 'Payment Mode'}</span>
                    <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100 p-1">
                      {(
                        [
                          { id: 'CASH' as const, label: isRtl ? 'نقداً (Cash)' : 'Cash' },
                          { id: 'BANK' as const, label: isRtl ? 'بنك (Bank)' : 'Bank' },
                        ]
                      ).map((mode) => {
                        const selected = entryPaymentType === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => setEntryPaymentType(mode.id)}
                            className={`h-8 rounded-lg text-xs font-bold transition ${
                              selected
                                ? 'bg-white text-blue-700 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {mode.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <label className="space-y-1.5 text-xs font-semibold text-slate-700">
                    <span>{isRtl ? 'الموظف (اختياري)' : 'Employee (optional)'}</span>
                    <input
                      value={entryEmployeeName}
                      onChange={(event) => setEntryEmployeeName(event.target.value)}
                      placeholder={isRtl ? 'اسم الموظف' : 'Employee name'}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-sm font-normal focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1.5 text-xs font-semibold text-slate-700 sm:col-span-2">
                    <span>{isRtl ? 'الحساب / الطرف' : 'Account / Party'}</span>
                    <SearchableAccountInput
                      value={entryAccount}
                      onChange={setEntryAccount}
                      options={selectableAccounts}
                      balances={accountBalances}
                      currency={currency}
                      required
                      placeholder={
                        isRtl
                          ? 'ابحث عن عميل، مورد، أو حساب مصروف...'
                          : 'Search customer, vendor, Cash, Bank, or expense account...'
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-sm font-normal transition-colors focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                    {contraHint && (
                      <p className="rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-700">
                        {contraHint}
                      </p>
                    )}
                    {sameAccountWarning && (
                      <p className="rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">
                        {sameAccountWarning}
                      </p>
                    )}
                  </label>

                  <label className="space-y-1.5 text-xs font-semibold text-slate-700">
                    <span>
                      {isRtl ? 'المبلغ' : 'Amount'} ({currency.trim()})
                    </span>
                    <input
                      required
                      min="0.01"
                      step="0.01"
                      type="number"
                      value={entryAmount}
                      onKeyDown={(event) => {
                        if (['e', 'E', '+', '-'].includes(event.key)) {
                          event.preventDefault();
                        }
                      }}
                      onChange={(event) => setEntryAmount(event.target.value)}
                      placeholder="0.00"
                      className="cashbook-amount-input h-10 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 font-mono text-sm font-bold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1.5 text-xs font-semibold text-slate-700">
                    <span>{isRtl ? 'المرجع (اختياري)' : 'Reference (optional)'}</span>
                    <input
                      value={entryReference}
                      onChange={(event) => setEntryReference(event.target.value)}
                      placeholder={
                        isRtl ? 'رقم الفاتورة أو السند' : 'Invoice or voucher no.'
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-sm font-normal focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1.5 text-xs font-semibold text-slate-700">
                    <span>{isRtl ? 'الموظف (اختياري)' : 'Employee (optional)'}</span>
                    <input
                      value={entryEmployeeName}
                      onChange={(event) => setEntryEmployeeName(event.target.value)}
                      placeholder={isRtl ? 'اسم الموظف' : 'Employee name'}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-sm font-normal focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1.5 text-xs font-semibold text-slate-700 sm:col-span-2">
                    <span>{isRtl ? 'البيان / الملاحظات' : 'Remarks / Description'}</span>
                    <input
                      value={entryDescription}
                      onChange={(event) => setEntryDescription(event.target.value)}
                      placeholder={
                        isRtl ? 'سبب الدفعة أو الإيصال' : 'Reason for payment or receipt'
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-sm font-normal focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </label>

                  {entryAccount.trim() && (
                    <div className="space-y-2.5 sm:col-span-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700">
                          {isRtl ? 'نوع التسوية' : 'Settlement Type'}
                        </span>
                        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
                          {(
                            [
                              { id: 'ON_ACCOUNT', label: isRtl ? 'على الحساب' : 'On Account' },
                              {
                                id: 'AGAINST_REF',
                                label:
                                  pendingPartyBills.length > 0
                                    ? isRtl
                                      ? `مقابل فاتورة (${pendingPartyBills.length})`
                                      : `Against Voucher (${pendingPartyBills.length})`
                                    : isRtl
                                      ? 'مقابل فاتورة'
                                      : 'Against Voucher',
                              },
                              {
                                id: 'ADVANCE',
                                label:
                                  entryDirection === 'IN'
                                    ? isRtl
                                      ? 'دفعة مقدمة (مبيعات)'
                                      : 'Advance (Upcoming Sale)'
                                    : isRtl
                                      ? 'دفعة مقدمة (مشتريات)'
                                      : 'Advance (Upcoming Purchase)',
                              },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setSettlementType(opt.id);
                                if (opt.id !== 'AGAINST_REF') {
                                  setBillAllocations({});
                                }
                              }}
                              className={`rounded-lg px-2.5 py-1 transition ${
                                settlementType === opt.id
                                  ? 'bg-blue-700 text-white shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {settlementType === 'AGAINST_REF' && (
                        <BillAllocationPanel
                          bills={pendingPartyBills}
                          allocations={billAllocations}
                          onChangeAllocations={(next, autoAmount) => {
                            setBillAllocations(next);
                            if (autoAmount !== undefined && autoAmount > 0) {
                              setEntryAmount(autoAmount.toFixed(2));
                            }
                            const selectedNumbers = pendingPartyBills
                              .filter((b) => (next[b.voucherId] || 0) > 0)
                              .map((b) => b.voucherNumber);
                            if (
                              selectedNumbers.length > 0 &&
                              (!entryDescription.trim() ||
                                entryDescription.startsWith('Receipt against ') ||
                                entryDescription.startsWith('Payment against ') ||
                                entryDescription.startsWith('قبض مقابل ') ||
                                entryDescription.startsWith('دفع مقابل '))
                            ) {
                              setEntryDescription(
                                entryDirection === 'IN'
                                  ? isRtl
                                    ? `قبض مقابل ${selectedNumbers.join(', ')}`
                                    : `Receipt against ${selectedNumbers.join(', ')}`
                                  : isRtl
                                    ? `دفع مقابل ${selectedNumbers.join(', ')}`
                                    : `Payment against ${selectedNumbers.join(', ')}`
                              );
                            }
                          }}
                          voucherAmount={Number(entryAmount) || 0}
                          currency={currency}
                          isRtl={isRtl}
                          syncVoucherAmountOnSelect
                        />
                      )}

                      {settlementType === 'ADVANCE' && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
                          {entryDirection === 'IN'
                            ? isRtl
                              ? 'سيتم تسجيل هذا المبلغ كدفعة مقدمة من العميل لمبيعات قادمة، ويمكن تسويته لاحقاً مقابل الفاتورة من سجل المعاملات.'
                              : 'Recorded as Customer Advance for upcoming Sales. You can adjust it against future Sales Invoices anytime from History.'
                            : isRtl
                              ? 'سيتم تسجيل هذا المبلغ كدفعة مقدمة للمورد لمشتريات قادمة، ويمكن تسويته لاحقاً مقابل الفاتورة من سجل المعاملات.'
                              : 'Recorded as Vendor Advance for upcoming Purchases. You can adjust it against future Purchase Invoices anytime from History.'}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="mt-auto flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-5 py-3">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{isRtl ? 'مسح' : 'Clear'}</span>
                  </button>
                  <button
                    type="submit"
                    disabled={
                      savingCashbook ||
                      !entryDate ||
                      !entryAccount.trim() ||
                      !(Number(entryAmount) > 0)
                    }
                    className={`inline-flex h-10 items-center justify-center gap-2 rounded-xl px-6 text-xs font-bold text-white shadow-xs transition disabled:opacity-50 ${
                      activeCashbookTab === 'PAYMENT'
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    {savingCashbook
                      ? isRtl
                        ? 'جارٍ الحفظ...'
                        : 'Saving...'
                      : activeCashbookTab === 'PAYMENT'
                        ? isRtl
                          ? 'حفظ سند الصرف'
                          : 'Save Payment'
                        : isRtl
                          ? 'حفظ سند القبض'
                          : 'Save Receipt'}
                  </button>
                </div>
              </form>

              {/* Right: Live Account Context Panel */}
              <aside
                aria-label={isRtl ? 'تفاصيل الحساب' : 'Selected account details'}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-4"
              >
                <div className="space-y-4">
                  <div className="flex items-center gap-3 border-b border-slate-100 pb-3.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                      <AccountIcon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {isRtl ? 'الحساب المحدد' : 'Account Snapshot'}
                      </p>
                      <p className="truncate text-sm font-extrabold text-slate-900">
                        {entryAccount || (isRtl ? 'لم يتم اختيار حساب' : 'No account selected')}
                      </p>
                      {entryAccount && (
                        <p className="truncate text-[11px] text-slate-500">
                          {selectedAccountSummary.accountType}
                          {selectedAccountSummary.accountDetails
                            ? ` · ${selectedAccountSummary.accountDetails}`
                            : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
                    <p className="text-[11px] font-semibold text-slate-500">
                      {selectedAccountSummary.balanceLabel}
                    </p>
                    <p
                      className={`mt-1 font-mono text-2xl font-extrabold tabular-nums ${
                        selectedAccountSummary.pendingBalance > 0
                          ? 'text-amber-700'
                          : selectedAccountSummary.pendingBalance < 0
                            ? 'text-rose-700'
                            : 'text-slate-900'
                      }`}
                    >
                      {selectedAccountSummary.pendingBalance < 0 ? '-' : ''}
                      {currency}
                      {Math.abs(selectedAccountSummary.pendingBalance).toFixed(2)}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {isRtl ? 'آخر معاملة' : 'Last Activity'}
                    </p>
                    {selectedAccountSummary.lastTransaction ? (
                      <div className="mt-1.5 space-y-0.5">
                        <p className="truncate text-xs font-bold text-slate-800">
                          {selectedAccountSummary.lastTransaction.label}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {selectedAccountSummary.lastTransaction.date}
                          {selectedAccountSummary.lastTransaction.reference
                            ? ` · ${selectedAccountSummary.lastTransaction.reference}`
                            : ''}
                        </p>
                        <p className="font-mono text-sm font-bold text-slate-900">
                          {currency}
                          {selectedAccountSummary.lastTransaction.amount.toFixed(2)}
                        </p>
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-slate-400">
                        {isRtl
                          ? 'لا توجد معاملات سابقة لهذا الحساب.'
                          : 'No previous transactions for this account.'}
                      </p>
                    )}
                  </div>
                </div>

                <p className="mt-4 text-[11px] leading-relaxed text-slate-400">
                  {isRtl
                    ? 'اضغط Enter للانتقال السريع بين الحقول.'
                    : 'Tip: Press Enter to move quickly between form fields.'}
                </p>
              </aside>
            </div>
          )}

        {cashbookError && (
          <p role="alert" className="no-print rounded-xl bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
            {cashbookError}
          </p>
        )}

        {/* TRANSACTIONS HISTORY TABLE */}
        {activeCashbookTab === 'HISTORY' && (
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  {isRtl ? 'سجل المعاملات' : 'Transactions History'}
                </h2>
                <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                  {visibleCashbookTransactions.length}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Direction Filter Pills */}
                <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                  {(
                    [
                      { id: 'ALL' as const, label: isRtl ? 'الكل' : 'All' },
                      { id: 'IN' as const, label: isRtl ? 'قبض' : 'Receipts' },
                      { id: 'OUT' as const, label: isRtl ? 'صرف' : 'Payments' },
                    ]
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setHistoryDirectionFilter(f.id)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                        historyDirectionFilter === f.id
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Payment Mode Filter */}
                <select
                  value={historyPaymentFilter}
                  onChange={(e) =>
                    setHistoryPaymentFilter(e.target.value as 'ALL' | 'CASH' | 'BANK')
                  }
                  aria-label={isRtl ? 'وسيلة الدفع' : 'Payment mode'}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                >
                  <option value="ALL">{isRtl ? 'نقدي وبنكي' : 'Cash & Bank'}</option>
                  <option value="CASH">{isRtl ? 'نقدي فقط' : 'Cash Only'}</option>
                  <option value="BANK">{isRtl ? 'بنكي فقط' : 'Bank Only'}</option>
                </select>

                <div className="relative">
                  <Search
                    className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={isRtl ? 'بحث...' : 'Search account, ref...'}
                    className="w-48 rounded-lg border border-slate-200 bg-white py-1.5 pe-3 ps-8 text-xs focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
            </header>

            <div className="overflow-x-auto">
              <table
                className={`w-full min-w-[740px] border-collapse text-xs ${
                  isRtl ? 'text-right' : 'text-left'
                }`}
              >
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr className="border-b border-slate-200">
                    <th className="px-4 py-2.5">{isRtl ? 'التاريخ' : 'Date'}</th>
                    <th className="px-4 py-2.5">{isRtl ? 'النوع' : 'Type'}</th>
                    <th className="px-4 py-2.5">{isRtl ? 'الحساب' : 'Account'}</th>
                    <th className="px-4 py-2.5">{isRtl ? 'الوسيلة' : 'Mode'}</th>
                    <th className="px-4 py-2.5">{isRtl ? 'البيان والمرجع' : 'Remarks & Ref'}</th>
                    <th className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                      {isRtl ? 'المبلغ' : 'Amount'}
                    </th>
                    <th className="px-4 py-2.5 text-center">{isRtl ? 'عرض' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleCashbookTransactions.length > 0 ? (
                    visibleCashbookTransactions.map((transaction) => (
                      <tr
                        key={transaction.id}
                        tabIndex={0}
                        onDoubleClick={() => openHistoryEntry(transaction.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            openHistoryEntry(transaction.id);
                          }
                        }}
                        className="cursor-pointer transition hover:bg-slate-50 focus-visible:bg-blue-50 focus-visible:outline-none"
                      >
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">
                          {transaction.date}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              transaction.direction === 'IN'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {transaction.direction === 'IN'
                              ? isRtl
                                ? 'قبض'
                                : 'Receipt'
                              : isRtl
                                ? 'صرف'
                                : 'Payment'}
                          </span>
                        </td>
                        <td className="max-w-[180px] truncate px-4 py-2.5 font-semibold text-slate-800">
                          {transaction.accountName || transaction.category}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                          {transaction.paymentType ||
                            (transaction.category === 'CASH' || transaction.category === 'BANK'
                              ? transaction.category
                              : 'CASH')}
                        </td>
                        <td className="max-w-[280px] px-4 py-2.5 text-slate-500">
                          <div className="truncate">
                            {transaction.description || '—'}
                            {transaction.reference ? ` · ${transaction.reference}` : ''}
                          </div>
                          {(transaction.settlementType === 'ADVANCE' ||
                            transaction.allocations.length > 0) && (
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              {transaction.settlementType === 'ADVANCE' && (() => {
                                const allocated = transaction.allocations.reduce(
                                  (sum, a) => sum + a.allocatedAmount,
                                  0
                                );
                                const rem = Math.max(0, Number((transaction.amount - allocated).toFixed(2)));
                                return (
                                  <span
                                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                      rem > 0.005
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-emerald-100 text-emerald-800'
                                    }`}
                                  >
                                    {rem > 0.005
                                      ? isRtl
                                        ? `دفعة مقدمة · متبقي ${currency}${rem.toFixed(2)}`
                                        : `Advance · Rem ${currency}${rem.toFixed(2)}`
                                      : isRtl
                                        ? 'دفعة مقدمة · تمت التسوية'
                                        : 'Advance · Adjusted'}
                                  </span>
                                );
                              })()}
                              {transaction.allocations.map((a) => (
                                <span
                                  key={a.id}
                                  className="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-700"
                                >
                                  {a.voucherNumber} ({currency}{a.allocatedAmount.toFixed(2)})
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-2.5 font-mono font-bold tabular-nums ${
                            isRtl ? 'text-left' : 'text-right'
                          } ${
                            transaction.direction === 'IN'
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {transaction.direction === 'OUT' ? '-' : '+'}
                          {currency}
                          {transaction.amount.toFixed(2)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            {onAdjustCashbookAllocations &&
                              (() => {
                                const fullEntry = cashbookEntries.find((e) => e.id === transaction.id);
                                if (!fullEntry) return null;
                                const allocated = (fullEntry.allocations || []).reduce(
                                  (sum, a) => sum + a.allocatedAmount,
                                  0
                                );
                                const hasRemaining = fullEntry.amount - allocated > 0.005;
                                if (fullEntry.settlementType !== 'ADVANCE' && !hasRemaining) {
                                  return null;
                                }
                                return (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setAdjustingEntry(fullEntry);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                                  >
                                    {isRtl ? 'تسوية' : 'Adjust'}
                                  </button>
                                );
                              })()}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openHistoryEntry(transaction.id);
                              }}
                              aria-label={isRtl ? 'عرض التفاصيل' : 'View details'}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Eye className="h-3 w-3" />
                              <span>{isRtl ? 'تفاصيل' : 'View'}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={7} className="px-4 py-12 text-center text-sm text-slate-400">
                        {isRtl
                          ? 'لا توجد معاملات مطابقة في المدفوعات والمقبوضات.'
                          : 'No payment & receipt transactions match the current filters.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* TRANSACTION DETAIL / EDIT MODAL */}
        {activeCashbookTab === 'HISTORY' && selectedHistoryEntry && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-3 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cashbook-history-entry-title"
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !historyActionBusy) {
                event.stopPropagation();
                if (confirmingDelete) {
                  setConfirmingDelete(false);
                } else if (historyDraft) {
                  setHistoryDraft(null);
                  setHistoryActionError(null);
                } else {
                  setSelectedHistoryEntry(null);
                }
              }
            }}
            onClick={(event) => {
              if (event.target === event.currentTarget && !historyActionBusy) {
                setSelectedHistoryEntry(null);
                setHistoryDraft(null);
                setConfirmingDelete(false);
              }
            }}
          >
            <section className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
              <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
                <div className="min-w-0">
                  <h2
                    id="cashbook-history-entry-title"
                    className="truncate text-sm font-extrabold text-slate-900"
                  >
                    {historyDraft
                      ? historyDraft.direction === 'IN'
                        ? isRtl
                          ? 'تعديل سند القبض'
                          : 'Edit Receipt Voucher'
                        : isRtl
                          ? 'تعديل سند الصرف'
                          : 'Edit Payment Voucher'
                      : selectedHistoryEntry.direction === 'IN'
                        ? isRtl
                          ? 'تفاصيل سند القبض'
                          : 'Receipt Voucher Details'
                        : isRtl
                          ? 'تفاصيل سند الصرف'
                          : 'Payment Voucher Details'}
                  </h2>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                    {selectedHistoryEntry.reference || selectedHistoryEntry.entryDate}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={historyActionBusy}
                  onClick={() => {
                    setSelectedHistoryEntry(null);
                    setHistoryDraft(null);
                    setConfirmingDelete(false);
                  }}
                  aria-label={isRtl ? 'إغلاق' : 'Close'}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </header>
              {historyActionError && (
                <p
                  role="alert"
                  className="mx-5 mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700"
                >
                  {historyActionError}
                </p>
              )}
              {historyDraft ? (
                <form
                  onSubmit={handleUpdateHistoryEntry}
                  className="grid gap-3 p-5 sm:grid-cols-2"
                >
                  <label className="space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'التاريخ' : 'Date'}
                    <AppDateInput
                      required
                      value={historyDraft.entryDate}
                      onChange={(nextDate) =>
                        setHistoryDraft((current) =>
                          current ? { ...current, entryDate: nextDate } : current
                        )
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'الاتجاه' : 'Direction'}
                    <select
                      value={historyDraft.direction}
                      onChange={(event) =>
                        setHistoryDraft((current) =>
                          current
                            ? {
                                ...current,
                                direction: event.target.value as 'IN' | 'OUT',
                              }
                            : current
                        )
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal"
                    >
                      <option value="IN">{isRtl ? 'قبض' : 'Receipt'}</option>
                      <option value="OUT">{isRtl ? 'صرف' : 'Payment'}</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'نوع الدفع' : 'Payment type'}
                    <select
                      value={historyDraft.paymentType || 'CASH'}
                      onChange={(event) =>
                        setHistoryDraft((current) =>
                          current
                            ? {
                                ...current,
                                paymentType: event.target.value as 'CASH' | 'BANK',
                              }
                            : current
                        )
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal"
                    >
                      <option value="CASH">{isRtl ? 'نقداً' : 'Cash'}</option>
                      <option value="BANK">{isRtl ? 'بنك' : 'Bank'}</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'المبلغ' : 'Amount'}
                    <input
                      required
                      min="0.01"
                      step="0.01"
                      type="number"
                      value={historyAmountText}
                      onKeyDown={(event) => {
                        if (['e', 'E', '+', '-'].includes(event.key)) {
                          event.preventDefault();
                        }
                      }}
                      onChange={(event) => setHistoryAmountText(event.target.value)}
                      className="cashbook-amount-input h-10 w-full rounded-xl border border-slate-200 px-3 font-mono text-sm font-bold"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-600 sm:col-span-2">
                    {isRtl ? 'الحساب' : 'Account'}
                    <SearchableAccountInput
                      value={historyDraft.accountName || historyDraft.category}
                      onChange={(value) =>
                        setHistoryDraft((current) =>
                          current
                            ? { ...current, accountName: value, category: value }
                            : current
                        )
                      }
                      options={selectableAccounts}
                      balances={accountBalances}
                      currency={currency}
                      required
                      className="h-10 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal focus:border-blue-600 focus:outline-none"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-600 sm:col-span-2">
                    {isRtl ? 'البيان (اختياري)' : 'Remarks (optional)'}
                    <input
                      value={historyDraft.description}
                      onChange={(event) =>
                        setHistoryDraft((current) =>
                          current ? { ...current, description: event.target.value } : current
                        )
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-600 sm:col-span-2">
                    {isRtl ? 'المرجع (اختياري)' : 'Reference (optional)'}
                    <input
                      value={historyDraft.reference || ''}
                      onChange={(event) =>
                        setHistoryDraft((current) =>
                          current ? { ...current, reference: event.target.value } : current
                        )
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal"
                    />
                  </label>
                  <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 sm:col-span-2">
                    <button
                      type="button"
                      disabled={historyActionBusy}
                      onClick={() => setHistoryDraft(null)}
                      className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      {isRtl ? 'إلغاء' : 'Cancel'}
                    </button>
                    <button
                      type="submit"
                      disabled={historyActionBusy}
                      className="rounded-xl bg-blue-700 px-5 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                    >
                      {historyActionBusy
                        ? isRtl
                          ? 'جارٍ الحفظ...'
                          : 'Saving...'
                        : isRtl
                          ? 'حفظ التعديلات'
                          : 'Save changes'}
                    </button>
                  </div>
                </form>
              ) : (
                <dl className="grid gap-x-6 gap-y-4 p-5 sm:grid-cols-2">
                  {[
                    [isRtl ? 'التاريخ' : 'Date', selectedHistoryEntry.entryDate],
                    [
                      isRtl ? 'النوع' : 'Type',
                      selectedHistoryEntry.direction === 'IN'
                        ? isRtl
                          ? 'سند قبض'
                          : 'Receipt'
                        : isRtl
                          ? 'سند صرف'
                          : 'Payment',
                    ],
                    [
                      isRtl ? 'وسيلة الدفع' : 'Payment mode',
                      selectedHistoryEntry.paymentType || '—',
                    ],
                    [
                      isRtl ? 'الحساب' : 'Account',
                      selectedHistoryEntry.accountName || selectedHistoryEntry.category,
                    ],
                    [
                      isRtl ? 'المبلغ' : 'Amount',
                      `${currency}${selectedHistoryEntry.amount.toFixed(2)}`,
                    ],
                    [
                      isRtl ? 'المرجع' : 'Reference',
                      selectedHistoryEntry.reference || '—',
                    ],
                    [
                      isRtl ? 'البيان' : 'Remarks',
                      selectedHistoryEntry.description || '—',
                    ],
                    [isRtl ? 'أدخل بواسطة' : 'Entered by', selectedHistoryEntry.createdBy],
                  ].map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {label}
                      </dt>
                      <dd className="mt-1 break-words text-sm font-semibold text-slate-800">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              {canManageCashbook && !historyDraft && (
                <footer className="border-t border-slate-200 bg-slate-50 px-5 py-3">
                  {confirmingDelete ? (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs font-semibold text-rose-700">
                        {isRtl
                          ? 'تأكيد حذف هذه المعاملة نهائياً؟'
                          : 'Permanently delete this transaction?'}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={historyActionBusy}
                          onClick={() => setConfirmingDelete(false)}
                          className="rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                        >
                          {isRtl ? 'إلغاء' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          disabled={historyActionBusy}
                          onClick={() => void handleDeleteHistoryEntry()}
                          className="rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          {historyActionBusy
                            ? isRtl
                              ? 'جارٍ الحذف...'
                              : 'Deleting...'
                            : isRtl
                              ? 'تأكيد الحذف'
                              : 'Confirm Delete'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap justify-between gap-2">
                      <button
                        type="button"
                        disabled={historyActionBusy || !onDeleteCashbookEntry}
                        onClick={() => setConfirmingDelete(true)}
                        className="rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        {isRtl ? 'حذف المعاملة' : 'Delete transaction'}
                      </button>
                      <button
                        type="button"
                        disabled={historyActionBusy || !onUpdateCashbookEntry}
                        onClick={beginEditingHistoryEntry}
                        className="rounded-xl bg-blue-700 px-5 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                      >
                        {isRtl ? 'تعديل' : 'Edit'}
                      </button>
                    </div>
                  )}
                </footer>
              )}
            </section>
          </div>
        )}
        {/* ADVANCE / VOUCHER ADJUSTMENT MODAL */}
        {adjustingEntry && onAdjustCashbookAllocations && (
          <AdvanceAdjustModal
            entry={adjustingEntry}
            customers={customers}
            vendors={vendors}
            sales={sales}
            purchases={purchases}
            purchaseReturnVouchers={purchaseReturnVouchers}
            currency={currency}
            isRtl={isRtl}
            onSave={onAdjustCashbookAllocations}
            onClose={() => setAdjustingEntry(null)}
          />
        )}
      </div>
    </div>
  );
};
