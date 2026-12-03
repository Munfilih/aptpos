import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Check,
  ChevronDown,
  CreditCard,
  FileSpreadsheet,
  Landmark,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  BankAccount,
  BankStatementEntry,
  BankTerminal,
  CashbookEntry,
  CreateBankAccountInput,
  CreateBankStatementEntryInput,
  CreateBankTerminalInput,
  CreateCashbookEntryInput,
  Customer,
  LedgerOpeningBalance,
  Sale,
  SalesReturnVoucher,
  StoreSettings,
  TerminalSettlement,
  CreateTerminalSettlementInput,
  Vendor,
} from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import {
  getCashbookAccountImpacts,
  getPaymentAccountKind,
  isCardTerminalPayment,
} from '../utils/cashbookAccounting';
import { toLocalDateKey } from '../utils/dateFilters';
import { getSaleAppliedPayment } from '../utils/saleBalances';
import { AppDateInput } from './AppDateInput';
import { dateKeyFor } from './reports/reportCalculations';

type BankingTab = 'overview' | 'daily-summary' | 'statement' | 'terminals' | 'management';

interface BankingViewProps {
  cashbookEntries: CashbookEntry[];
  sales?: Sale[];
  returnVouchers?: SalesReturnVoucher[];
  ledgerOpeningBalances?: LedgerOpeningBalance[];
  customers?: Customer[];
  vendors?: Vendor[];
  settings: StoreSettings;
  canManage: boolean;
  onCreateCashbookEntry?: (
    input: Omit<CreateCashbookEntryInput, 'createdBy'>
  ) => Promise<CashbookEntry | void>;
  onRefreshAppData: () => Promise<void>;
}

interface BankMatchCandidate {
  id: number;
  date: string;
  direction: 'IN' | 'OUT';
  amount: number;
  reference: string;
  description: string;
  accountName: string;
}

function isBankAccount(value: unknown): value is BankAccount {
  if (!value || typeof value !== 'object') return false;
  const account = value as Record<string, unknown>;
  return (
    typeof account.id === 'number' &&
    typeof account.name === 'string' &&
    typeof account.bankName === 'string' &&
    typeof account.accountNumber === 'string' &&
    typeof account.createdAt === 'string'
  );
}

function isBankStatementEntry(value: unknown): value is BankStatementEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'number' &&
    typeof entry.bankAccountId === 'number' &&
    typeof entry.transactionDate === 'string' &&
    (entry.direction === 'IN' || entry.direction === 'OUT') &&
    typeof entry.amount === 'number' &&
    typeof entry.description === 'string' &&
    typeof entry.reference === 'string' &&
    (entry.matchedCashbookEntryId === null ||
      typeof entry.matchedCashbookEntryId === 'number') &&
    typeof entry.createdAt === 'string'
  );
}

function isBankTerminal(value: unknown): value is BankTerminal {
  if (!value || typeof value !== 'object') return false;
  const terminal = value as Record<string, unknown>;
  return (
    typeof terminal.id === 'number' &&
    typeof terminal.name === 'string' &&
    typeof terminal.terminalId === 'string' &&
    typeof terminal.bankName === 'string' &&
    (terminal.bankAccountId === null || typeof terminal.bankAccountId === 'number') &&
    (terminal.status === 'active' || terminal.status === 'inactive') &&
    typeof terminal.createdAt === 'string'
  );
}

async function requestJson(url: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });
  const body = await response.text();
  let payload: unknown;
  try {
    payload = body ? JSON.parse(body) : undefined;
  } catch {
    payload = undefined;
  }
  if (!response.ok) {
    const message =
      typeof payload === 'object' &&
      payload !== null &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : `Banking request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }
  if (payload === undefined) throw new Error('Banking request returned an empty response.');
  return payload;
}

function parseExcelDateValue(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const utcDays = Math.floor(raw - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const str = String(raw ?? '').trim();
  if (!str) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(str);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? '' : toLocalDateKey(parsed);
}

export const BankingView: React.FC<BankingViewProps> = ({
  cashbookEntries,
  sales = [],
  returnVouchers = [],
  ledgerOpeningBalances = [],
  customers = [],
  vendors = [],
  settings,
  canManage,
  onCreateCashbookEntry,
  onRefreshAppData,
}) => {
  const { isRtl } = useLanguage();
  const [activeTab, setActiveTab] = useState<BankingTab>('overview');
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [statementEntries, setStatementEntries] = useState<BankStatementEntry[]>([]);
  const [terminals, setTerminals] = useState<BankTerminal[]>([]);
  const [terminalSettlements, setTerminalSettlements] = useState<TerminalSettlement[]>([]);
  const [settlementFormOpen, setSettlementFormOpen] = useState(false);
  const [confirmDeleteSettlementId, setConfirmDeleteSettlementId] = useState<number | null>(null);
  const [creditFeeOverrides, setCreditFeeOverrides] = useState<Record<number, string>>({});
  const [settlementDraft, setSettlementDraft] = useState<CreateTerminalSettlementInput>({
    settlementDate: toLocalDateKey(new Date()),
    terminalId: null,
    bankAccountId: null,
    madaAmount: 0,
    visaAmount: 0,
    mastercardAmount: 0,
    otherAmount: 0,
    feeAmount: 0,
    reference: '',
    notes: '',
  });
  const [selectedAccountId, setSelectedAccountId] = useState<number>(0);
  const [summaryDate, setSummaryDate] = useState(toLocalDateKey(new Date()));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingAccountId, setEditingAccountId] = useState<number | null>(null);
  const [editingTerminalId, setEditingTerminalId] = useState<number | null>(null);
  const [accountFormOpen, setAccountFormOpen] = useState(false);
  const [terminalFormOpen, setTerminalFormOpen] = useState(false);
  const [confirmDeleteAccountId, setConfirmDeleteAccountId] = useState<number | null>(null);
  const [confirmDeleteTerminalId, setConfirmDeleteTerminalId] = useState<number | null>(null);
  const [confirmDeleteStatementId, setConfirmDeleteStatementId] = useState<number | null>(null);
  const [stmtDateFrom, setStmtDateFrom] = useState<string>('');
  const [stmtDateTo, setStmtDateTo] = useState<string>('');
  const [stmtSearch, setStmtSearch] = useState<string>('');
  const [stmtFilter, setStmtFilter] = useState<'all' | 'in' | 'out'>('all');
  const [stmtChronological, setStmtChronological] = useState<boolean>(false);
  const [terminalTxModalOpen, setTerminalTxModalOpen] = useState<boolean>(false);
  const [selectedPendingSlipId, setSelectedPendingSlipId] = useState<'custom' | number>('custom');
  const [terminalTxDate, setTerminalTxDate] = useState<string>(toLocalDateKey(new Date()));
  const [terminalTxBankAccountId, setTerminalTxBankAccountId] = useState<number>(0);
  const [terminalTxAmount, setTerminalTxAmount] = useState<string>('');
  const [terminalTxBankCharge, setTerminalTxBankCharge] = useState<string>('');
  const [terminalTxReference, setTerminalTxReference] = useState<string>('');
  const [terminalTxNotes, setTerminalTxNotes] = useState<string>('');
  const [pendingSlipSearch, setPendingSlipSearch] = useState<string>('');
  const importInputRef = useRef<HTMLInputElement>(null);

  const [terminalDraft, setTerminalDraft] = useState<CreateBankTerminalInput>({
    name: '',
    terminalId: '',
    bankName: '',
    bankAccountId: null,
    status: 'active',
  });
  const [accountDraft, setAccountDraft] = useState<CreateBankAccountInput>({
    name: '',
    bankName: '',
    accountNumber: '',
  });
  const [statementDraft, setStatementDraft] = useState<CreateBankStatementEntryInput>({
    bankAccountId: 0,
    transactionDate: toLocalDateKey(new Date()),
    direction: 'IN',
    amount: 0,
    description: '',
    reference: '',
  });
  const [statementAmount, setStatementAmount] = useState('');
  const [statementLedger, setStatementLedger] = useState('');
  const [ledgerDropdownOpen, setLedgerDropdownOpen] = useState(false);
  const [ledgerHighlightIndex, setLedgerHighlightIndex] = useState(0);
  const [postToLedger, setPostToLedger] = useState(false);
  const ledgerPickerRef = useRef<HTMLDivElement>(null);
  const currency = isRtl ? 'ر.س' : settings.currencySymbol || 'SAR';
  const activeAccount = accounts.find((account) => account.id === selectedAccountId) || null;
  const bankAccountNames = useMemo(() => accounts.map((a) => a.name), [accounts]);
  const ledgerAccountOptions = useMemo(() => {
    const activeNorm = activeAccount?.name.trim().toLocaleLowerCase() || '';
    const baseLedgers = ['Cash'];
    const otherBanks = accounts
      .filter((a) => a.id !== selectedAccountId)
      .map((a) => a.name.trim())
      .filter(Boolean);
    const customerLedgers = customers
      .map((c) => (isRtl ? c.nameAr || c.name : c.name).trim())
      .filter(Boolean);
    const vendorLedgers = vendors
      .map((v) => (isRtl ? v.nameAr || v.name : v.name).trim())
      .filter(Boolean);
    const fromCashbook = cashbookEntries
      .flatMap((e) => [e.accountName, e.category])
      .map((s) => (s || '').trim())
      .filter((s) => Boolean(s) && s.toLocaleLowerCase() !== activeNorm);

    return Array.from(
      new Set([
        ...baseLedgers,
        ...otherBanks,
        ...customerLedgers,
        ...vendorLedgers,
        ...fromCashbook,
      ])
    );
  }, [accounts, activeAccount, cashbookEntries, customers, isRtl, selectedAccountId, vendors]);

  const filteredLedgerOptions = useMemo(() => {
    const query = statementLedger.trim().toLocaleLowerCase();
    return query
      ? ledgerAccountOptions.filter((opt) => opt.toLocaleLowerCase().includes(query))
      : ledgerAccountOptions;
  }, [ledgerAccountOptions, statementLedger]);

  const loadData = useCallback(async (silent = false): Promise<boolean> => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [accountsPayload, statementsPayload, terminalsPayload, settlementsPayload] = await Promise.all([
        requestJson('/api/banking/accounts'),
        requestJson('/api/banking/statements'),
        requestJson('/api/banking/terminals'),
        requestJson('/api/banking/terminal-settlements'),
      ]);
      if (
        !Array.isArray(accountsPayload) ||
        !accountsPayload.every(isBankAccount) ||
        !Array.isArray(statementsPayload) ||
        !statementsPayload.every(isBankStatementEntry) ||
        !Array.isArray(terminalsPayload) ||
        !terminalsPayload.every(isBankTerminal)
      ) {
        throw new Error('Banking or terminal API returned data in an invalid format.');
      }
      setAccounts(accountsPayload);
      setStatementEntries(statementsPayload);
      setTerminals(terminalsPayload);
      setTerminalSettlements(Array.isArray(settlementsPayload) ? (settlementsPayload as TerminalSettlement[]) : []);
      setSelectedAccountId((current) =>
        accountsPayload.some((account) => account.id === current)
          ? current
          : accountsPayload[0]?.id || 0
      );
      return true;
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load banking data.');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    setStatementDraft((current) => ({ ...current, bankAccountId: selectedAccountId }));
    setConfirmDeleteStatementId(null);
  }, [selectedAccountId]);

  useEffect(() => {
    if (!ledgerDropdownOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (ledgerPickerRef.current && !ledgerPickerRef.current.contains(event.target as Node)) {
        setLedgerDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [ledgerDropdownOpen]);

  const formatMoney = (value: number) =>
    `${value < 0 ? '-' : ''}${currency} ${Math.abs(Number(value || 0)).toFixed(2)}`;

  // Book Bank Balance (Opening + Bank Sales - Bank Refunds + Cashbook Bank Impacts)
  const bookBankBalance = useMemo(() => {
    const todayKey = toLocalDateKey(new Date());
    const bankOpenings = ledgerOpeningBalances.filter(
      (b) => b.accountKey === 'BANK' || b.accountKey.startsWith('BANK:')
    );
    const bankOpening =
      bankOpenings.length > 0
        ? {
            entryDate: bankOpenings.reduce(
              (min, b) => (b.entryDate < min ? b.entryDate : min),
              bankOpenings[0].entryDate
            ),
            amount: bankOpenings.reduce((sum, b) => sum + b.amount, 0),
          }
        : null;
    const openingApplies = Boolean(bankOpening && bankOpening.entryDate <= todayKey);
    let balance = openingApplies && bankOpening ? bankOpening.amount : 0;

    for (const s of sales) {
      if (
        s.status === 'COMPLETED' &&
        getPaymentAccountKind(s.paymentMethod, bankAccountNames) === 'BANK'
      ) {
        if (!openingApplies || !bankOpening || dateKeyFor(s.invoiceDate || s.createdAt) >= bankOpening.entryDate) {
          balance += getSaleAppliedPayment(s);
        }
      }
    }
    for (const v of returnVouchers) {
      if (getPaymentAccountKind(v.paymentMethod, bankAccountNames) === 'BANK') {
        if (!openingApplies || !bankOpening || dateKeyFor(v.createdAt) >= bankOpening.entryDate) {
          balance -= v.refundAmount;
        }
      }
    }
    for (const e of cashbookEntries) {
      if (!openingApplies || !bankOpening || e.entryDate >= bankOpening.entryDate) {
        balance += getCashbookAccountImpacts(e, bankAccountNames).BANK;
      }
    }
    return balance;
  }, [bankAccountNames, cashbookEntries, ledgerOpeningBalances, returnVouchers, sales]);

  // Statement entries for selected account with running balance
  const filteredStatements = useMemo(
    () =>
      statementEntries
        .filter((entry) => entry.bankAccountId === selectedAccountId)
        .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate) || a.id - b.id),
    [selectedAccountId, statementEntries]
  );

  const statementWithRunningBalance = useMemo(() => {
    let running = 0;
    const rows = filteredStatements.map((entry) => {
      running += entry.direction === 'IN' ? entry.amount : -entry.amount;
      return { entry, runningBalance: running };
    });
    return { rows: rows.reverse(), totalBalance: running };
  }, [filteredStatements]);

  const selectedAccountOpening = useMemo(() => {
    if (!selectedAccountId) return null;
    const specific = ledgerOpeningBalances.find(
      (b) => b.accountKey === `BANK:${selectedAccountId}`
    );
    if (specific) return specific;
    if (accounts.length <= 1) {
      return ledgerOpeningBalances.find((b) => b.accountKey === 'BANK') || null;
    }
    return null;
  }, [accounts.length, ledgerOpeningBalances, selectedAccountId]);

  const statementPeriodData = useMemo(() => {
    const todayKey = toLocalDateKey(new Date());
    const openingApplies = Boolean(
      selectedAccountOpening &&
        selectedAccountOpening.entryDate <= (stmtDateTo || todayKey)
    );
    const baseOpeningAmt = openingApplies && selectedAccountOpening ? selectedAccountOpening.amount : 0;
    const openDate = openingApplies && selectedAccountOpening ? selectedAccountOpening.entryDate : '';

    const priorStatementsNet = stmtDateFrom
      ? filteredStatements.reduce((sum, e) => {
          if (e.transactionDate >= stmtDateFrom) return sum;
          if (openDate && e.transactionDate < openDate) return sum;
          return sum + (e.direction === 'IN' ? e.amount : -e.amount);
        }, 0)
      : 0;
    const openingBalance = baseOpeningAmt + priorStatementsNet;

    const periodEntries = filteredStatements.filter((e) => {
      if (openDate && e.transactionDate < openDate) return false;
      if (stmtDateFrom && e.transactionDate < stmtDateFrom) return false;
      if (stmtDateTo && e.transactionDate > stmtDateTo) return false;
      return true;
    });

    let running = openingBalance;
    let periodCredits = 0;
    let periodDebits = 0;

    const rowsWithBalance = periodEntries.map((entry) => {
      if (entry.direction === 'IN') {
        periodCredits += entry.amount;
        running += entry.amount;
      } else {
        periodDebits += entry.amount;
        running -= entry.amount;
      }
      return { entry, runningBalance: running };
    });

    const q = stmtSearch.trim().toLocaleLowerCase();
    const filteredRows = rowsWithBalance.filter(({ entry }) => {
      if (stmtFilter === 'in' && entry.direction !== 'IN') return false;
      if (stmtFilter === 'out' && entry.direction !== 'OUT') return false;
      if (q) {
        const hay = `${entry.transactionDate} ${entry.reference} ${entry.description} ${entry.amount.toFixed(2)}`.toLocaleLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return {
      openingBalance,
      closingBalance: running,
      periodCredits,
      periodDebits,
      periodCount: periodEntries.length,
      visibleRows: stmtChronological ? filteredRows : [...filteredRows].reverse(),
    };
  }, [
    filteredStatements,
    selectedAccountOpening,
    stmtChronological,
    stmtDateFrom,
    stmtDateTo,
    stmtFilter,
    stmtSearch,
  ]);

  const statementTotals = useMemo(
    () =>
      filteredStatements.reduce(
        (acc, e) => {
          if (e.direction === 'IN') acc.deposits += e.amount;
          else acc.withdrawals += e.amount;
          if (!e.matchedCashbookEntryId) acc.unmatched += 1;
          return acc;
        },
        { deposits: 0, withdrawals: 0, unmatched: 0 }
      ),
    [filteredStatements]
  );

  // Per-account stats for Overview cards
  const accountCardsData = useMemo(() => {
    const todayKey = toLocalDateKey(new Date());
    return accounts.map((account) => {
      const acctOpening =
        ledgerOpeningBalances.find((b) => b.accountKey === `BANK:${account.id}`) ||
        (accounts.length <= 1 ? ledgerOpeningBalances.find((b) => b.accountKey === 'BANK') : undefined);
      const openingApplies = Boolean(acctOpening && acctOpening.entryDate <= todayKey);
      const acctStatements = statementEntries.filter((e) => e.bankAccountId === account.id);
      const stmtBalance =
        (openingApplies && acctOpening ? acctOpening.amount : 0) +
        acctStatements.reduce((sum, e) => {
          if (openingApplies && acctOpening && e.transactionDate < acctOpening.entryDate) return sum;
          return sum + (e.direction === 'IN' ? e.amount : -e.amount);
        }, 0);
      const unreconciled = acctStatements.filter((e) => !e.matchedCashbookEntryId).length;
      const linkedTerminals = terminals.filter((t) => t.bankAccountId === account.id);
      const normName = account.name.trim().toLocaleLowerCase();
      const cashbookNet = cashbookEntries.reduce((sum, e) => {
        const acct = (e.accountName || e.category || '').trim().toLocaleLowerCase();
        if (acct !== normName) return sum;
        return sum + getCashbookAccountImpacts(e, bankAccountNames).BANK;
      }, 0);
      return {
        account,
        stmtCount: acctStatements.length,
        stmtBalance,
        unreconciled,
        linkedTerminals,
        cashbookNet,
      };
    });
  }, [accounts, bankAccountNames, cashbookEntries, ledgerOpeningBalances, statementEntries, terminals]);

  const totalStatementBalanceAllAccounts = useMemo(
    () => accountCardsData.reduce((s, c) => s + c.stmtBalance, 0),
    [accountCardsData]
  );

  // Terminal Balance (Card Sales - Card Refunds, tracked until Credited to Bank)
  const terminalSummary = useMemo(() => {
    let cardSalesTotal = 0;
    for (const s of sales) {
      if (s.status === 'COMPLETED' && isCardTerminalPayment(s.paymentMethod)) {
        cardSalesTotal += getSaleAppliedPayment(s);
      }
    }
    let cardRefundsTotal = 0;
    for (const v of returnVouchers) {
      if (isCardTerminalPayment(v.paymentMethod)) {
        cardRefundsTotal += v.refundAmount;
      }
    }
    const pendingGross = terminalSettlements
      .filter((s) => s.status === 'PENDING')
      .reduce((sum, s) => sum + s.grossAmount, 0);
    const creditedGross = terminalSettlements
      .filter((s) => s.status === 'CREDITED')
      .reduce((sum, s) => sum + s.grossAmount, 0);
    const netCardSales = cardSalesTotal - cardRefundsTotal;
    const totalTerminalBalance = netCardSales - creditedGross;
    const unreconciledBalance = netCardSales - pendingGross - creditedGross;
    return {
      cardSalesTotal,
      cardRefundsTotal,
      netCardSales,
      pendingGross,
      creditedGross,
      totalTerminalBalance,
      unreconciledBalance,
    };
  }, [returnVouchers, sales, terminalSettlements]);

  // Daily Bank Activity (both Book + Statement for summaryDate)
  const dailyBookActivity = useMemo(() => {
    const items: Array<{
      id: string;
      reference: string;
      source: string;
      particulars: string;
      direction: 'IN' | 'OUT';
      amount: number;
    }> = [];
    for (const s of sales) {
      if (
        s.status === 'COMPLETED' &&
        dateKeyFor(s.invoiceDate || s.createdAt) === summaryDate &&
        getPaymentAccountKind(s.paymentMethod, bankAccountNames) === 'BANK'
      ) {
        const amt = getSaleAppliedPayment(s);
        if (amt > 0) {
          items.push({
            id: `sale-${s.id}`,
            reference: s.receiptNumber,
            source: isRtl ? 'مبيعات بنكية' : 'Bank Sale',
            particulars: `${s.customerName || 'Walk-in'} (${s.paymentMethod})`,
            direction: 'IN',
            amount: amt,
          });
        }
      }
    }
    for (const v of returnVouchers) {
      if (
        dateKeyFor(v.createdAt) === summaryDate &&
        getPaymentAccountKind(v.paymentMethod, bankAccountNames) === 'BANK' &&
        v.refundAmount > 0
      ) {
        items.push({
          id: `ret-${v.id}`,
          reference: v.voucherNumber,
          source: isRtl ? 'مرتجع بنكي' : 'Bank Refund',
          particulars: v.sourceInvoices.join(', ') || '—',
          direction: 'OUT',
          amount: v.refundAmount,
        });
      }
    }
    for (const e of cashbookEntries) {
      if (e.entryDate !== summaryDate) continue;
      const bankImpact = getCashbookAccountImpacts(e, bankAccountNames).BANK;
      if (bankImpact === 0) continue;
      items.push({
        id: `cb-${e.id}`,
        reference: e.reference || `#${e.id}`,
        source: isRtl ? 'المدفوعات والمقبوضات' : 'Payment & Receipts',
        particulars: `${e.accountName || e.category}${e.description ? ` · ${e.description}` : ''}`,
        direction: bankImpact > 0 ? 'IN' : 'OUT',
        amount: Math.abs(bankImpact),
      });
    }
    return items;
  }, [bankAccountNames, cashbookEntries, isRtl, returnVouchers, sales, summaryDate]);

  const dailyStatements = useMemo(
    () => statementEntries.filter((entry) => entry.transactionDate === summaryDate),
    [summaryDate, statementEntries]
  );

  const dailyBookTotals = useMemo(
    () =>
      dailyBookActivity.reduce(
        (t, item) => ({
          in: t.in + (item.direction === 'IN' ? item.amount : 0),
          out: t.out + (item.direction === 'OUT' ? item.amount : 0),
        }),
        { in: 0, out: 0 }
      ),
    [dailyBookActivity]
  );

  const dailyStatementTotals = useMemo(
    () =>
      dailyStatements.reduce(
        (t, e) => ({
          in: t.in + (e.direction === 'IN' ? e.amount : 0),
          out: t.out + (e.direction === 'OUT' ? e.amount : 0),
        }),
        { in: 0, out: 0 }
      ),
    [dailyStatements]
  );

  const performRequest = async (
    action: () => Promise<unknown>,
    successMessage: string
  ): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      if (!(await loadData(true))) return false;
      setNotice(successMessage);
      return true;
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Banking action failed.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveAccount = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const method = editingAccountId ? 'PUT' : 'POST';
    const url = editingAccountId
      ? `/api/banking/accounts/${editingAccountId}`
      : '/api/banking/accounts';
    const saved = await performRequest(
      () =>
        requestJson(url, {
          method,
          body: JSON.stringify({
            name: accountDraft.name.trim(),
            bankName: accountDraft.bankName.trim(),
            accountNumber: accountDraft.accountNumber.trim(),
          }),
        }),
      isRtl ? 'تم حفظ الحساب البنكي.' : 'Bank account saved.'
    );
    if (!saved) return;
    setAccountDraft({ name: '', bankName: '', accountNumber: '' });
    setEditingAccountId(null);
    setAccountFormOpen(false);
    try {
      await onRefreshAppData();
    } catch (refreshError) {
      setError(
        refreshError instanceof Error
          ? refreshError.message
          : 'Failed to refresh account transactions.'
      );
    }
  };

  const startEditingAccount = (account: BankAccount) => {
    setEditingAccountId(account.id);
    setAccountFormOpen(true);
    setAccountDraft({
      name: account.name,
      bankName: account.bankName,
      accountNumber: account.accountNumber,
    });
    setActiveTab('management');
  };

  const saveTerminal = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const method = editingTerminalId ? 'PUT' : 'POST';
    const url = editingTerminalId
      ? `/api/banking/terminals/${editingTerminalId}`
      : '/api/banking/terminals';
    const saved = await performRequest(
      () => requestJson(url, { method, body: JSON.stringify(terminalDraft) }),
      isRtl ? 'تم حفظ جهاز البنك.' : 'Bank terminal saved.'
    );
    if (!saved) return;
    setEditingTerminalId(null);
    setTerminalDraft({
      name: '',
      terminalId: '',
      bankName: '',
      bankAccountId: null,
      status: 'active',
    });
    setTerminalFormOpen(false);
  };

  const startEditingTerminal = (terminal: BankTerminal) => {
    setEditingTerminalId(terminal.id);
    setTerminalFormOpen(true);
    setTerminalDraft({
      name: terminal.name,
      terminalId: terminal.terminalId,
      bankName: terminal.bankName,
      bankAccountId: terminal.bankAccountId,
      status: terminal.status,
    });
    setActiveTab('management');
  };

  const deleteTerminal = async (terminal: BankTerminal) => {
    const deleted = await performRequest(
      () => requestJson(`/api/banking/terminals/${terminal.id}`, { method: 'DELETE' }),
      isRtl ? 'تم حذف جهاز البنك.' : 'Bank terminal deleted.'
    );
    setConfirmDeleteTerminalId(null);
    if (deleted && editingTerminalId === terminal.id) {
      setEditingTerminalId(null);
      setTerminalDraft({
        name: '',
        terminalId: '',
        bankName: '',
        bankAccountId: null,
        status: 'active',
      });
      setTerminalFormOpen(false);
    }
  };

  const handleCreateSettlement = async (creditImmediately: boolean) => {
    const saved = await performRequest(
      () =>
        requestJson('/api/banking/terminal-settlements', {
          method: 'POST',
          body: JSON.stringify({
            ...settlementDraft,
            creditImmediately,
            creditedDate: settlementDraft.settlementDate,
          }),
        }),
      creditImmediately
        ? isRtl
          ? 'تم تسجيل التسوية وترحيلها للبنك.'
          : 'Terminal settlement recorded and credited to bank.'
        : isRtl
          ? 'تم حفظ تسوية الجهاز (بانتظار الإيداع البنكي).'
          : 'Machine reconciliation saved (pending bank credit).'
    );
    if (!saved) return;
    setSettlementFormOpen(false);
    setSettlementDraft((prev) => ({
      ...prev,
      madaAmount: 0,
      visaAmount: 0,
      mastercardAmount: 0,
      otherAmount: 0,
      feeAmount: 0,
      reference: '',
      notes: '',
    }));
    if (creditImmediately) {
      await onRefreshAppData();
    }
  };

  const handleCreditSettlement = async (settlement: TerminalSettlement) => {
    const overrideRaw = creditFeeOverrides[settlement.id];
    const feeAmount =
      overrideRaw !== undefined && overrideRaw !== ''
        ? Math.max(0, Number(overrideRaw))
        : settlement.feeAmount;
    const credited = await performRequest(
      () =>
        requestJson(`/api/banking/terminal-settlements/${settlement.id}/credit`, {
          method: 'POST',
          body: JSON.stringify({
            bankAccountId: settlement.bankAccountId || selectedAccountId || accounts[0]?.id,
            creditedDate: toLocalDateKey(new Date()),
            feeAmount,
          }),
        }),
      isRtl
        ? 'تم التحقق وترحيل صافي المبلغ إلى الحساب البنكي.'
        : 'Verified and credited net amount to Bank Balance & Statement.'
    );
    if (credited) {
      await onRefreshAppData();
    }
  };

  const pendingTerminalSlips = useMemo(
    () => terminalSettlements.filter((s) => s.status === 'PENDING'),
    [terminalSettlements]
  );

  const openTerminalTxModal = () => {
    const firstPending = pendingTerminalSlips[0];
    if (firstPending) {
      setSelectedPendingSlipId(firstPending.id);
      setTerminalTxAmount(firstPending.grossAmount.toFixed(2));
      setTerminalTxBankAccountId(firstPending.bankAccountId || selectedAccountId || accounts[0]?.id || 0);
      setTerminalTxReference(firstPending.reference || '');
      setTerminalTxNotes(firstPending.notes || '');
    } else {
      setSelectedPendingSlipId('custom');
      setTerminalTxAmount('');
      setTerminalTxBankAccountId(selectedAccountId || accounts[0]?.id || 0);
      setTerminalTxReference('');
      setTerminalTxNotes('');
    }
    setTerminalTxDate(toLocalDateKey(new Date()));
    setTerminalTxBankCharge('');
    setPendingSlipSearch('');
    setTerminalTxModalOpen(true);
  };

  const handleSubmitTerminalTransaction = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = Number(terminalTxAmount || 0);
    const feeAmount = Math.max(0, Number(terminalTxBankCharge || 0));
    const bankAccountId = terminalTxBankAccountId || selectedAccountId;
    if (!bankAccountId) {
      setError(isRtl ? 'اختر الحساب البنكي المستلم.' : 'Please select a target bank account.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(isRtl ? 'المبلغ يجب أن يكون أكبر من صفر.' : 'Amount must be greater than zero.');
      return;
    }
    if (amount - feeAmount <= 0) {
      setError(
        isRtl
          ? 'صافي المبلغ بعد رسوم البنك يجب أن يكون أكبر من صفر.'
          : 'Amount after bank charge must be greater than zero.'
      );
      return;
    }

    const ok = await performRequest(
      () =>
        selectedPendingSlipId === 'custom'
          ? requestJson('/api/banking/terminal-settlements/credit-custom', {
              method: 'POST',
              body: JSON.stringify({
                bankAccountId,
                creditedDate: terminalTxDate,
                amount,
                feeAmount,
                reference: terminalTxReference.trim(),
                notes: terminalTxNotes.trim(),
              }),
            })
          : requestJson(`/api/banking/terminal-settlements/${selectedPendingSlipId}/credit`, {
              method: 'POST',
              body: JSON.stringify({
                bankAccountId,
                creditedDate: terminalTxDate,
                customAmount: amount,
                feeAmount,
              }),
            }),
      isRtl
        ? 'تمت إضافة حركة جهاز الدفع إلى كشف الحساب.'
        : 'Terminal transaction credited to Bank Statement.'
    );
    if (!ok) return;
    if (bankAccountId !== selectedAccountId) {
      setSelectedAccountId(bankAccountId);
    }
    setTerminalTxModalOpen(false);
    await onRefreshAppData();
  };

  const handleDeleteSettlement = async (settlement: TerminalSettlement) => {
    const deleted = await performRequest(
      () => requestJson(`/api/banking/terminal-settlements/${settlement.id}`, { method: 'DELETE' }),
      isRtl ? 'تم حذف سجل التسوية.' : 'Settlement record deleted.'
    );
    if (deleted) {
      setConfirmDeleteSettlementId(null);
      await onRefreshAppData();
    }
  };

  const addStatementEntry = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedAccountId || !activeAccount) return;
    const parsedAmt = Number(statementAmount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setError(isRtl ? 'يجب أن يكون المبلغ أكبر من صفر.' : 'Amount must be greater than 0.00.');
      return;
    }
    const ledgerName = statementLedger.trim();
    const rawDesc = statementDraft.description.trim();
    const finalDescription = ledgerName
      ? rawDesc
        ? `[${ledgerName}] ${rawDesc}`
        : ledgerName
      : rawDesc;

    let createdStatementId: number | null = null;
    const saved = await performRequest(
      async () => {
        const res = (await requestJson('/api/banking/statements', {
          method: 'POST',
          body: JSON.stringify({
            ...statementDraft,
            bankAccountId: selectedAccountId,
            amount: parsedAmt,
            description: finalDescription,
            reference: statementDraft.reference.trim(),
          }),
        })) as BankStatementEntry;
        createdStatementId = res?.id ?? null;
        return res;
      },
      isRtl ? 'تمت إضافة حركة كشف الحساب.' : 'Statement transaction added.'
    );
    if (!saved) return;

    if (postToLedger && onCreateCashbookEntry) {
      try {
        const createdCashbook = await onCreateCashbookEntry({
          entryDate: statementDraft.transactionDate,
          direction: statementDraft.direction,
          category: ledgerName || activeAccount.name,
          paymentType: 'BANK',
          accountName: ledgerName || activeAccount.name,
          description:
            rawDesc ||
            (ledgerName
              ? `${ledgerName} (${activeAccount.name})`
              : statementDraft.direction === 'IN'
                ? 'Bank deposit'
                : 'Bank withdrawal'),
          amount: parsedAmt,
          reference: statementDraft.reference.trim(),
        });
        if (createdStatementId && createdCashbook && typeof createdCashbook.id === 'number') {
          await requestJson(`/api/banking/statements/${createdStatementId}/match`, {
            method: 'POST',
            body: JSON.stringify({ cashbookEntryId: createdCashbook.id }),
          });
          await loadData(true);
        }
        await onRefreshAppData();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Statement added, but failed to post to ledger.');
      }
    }

    setStatementAmount('');
    setStatementLedger('');
    setStatementDraft((current) => ({ ...current, description: '', reference: '' }));
  };

  const handleImportStatementFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !selectedAccountId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
      if (rows.length === 0) {
        throw new Error(isRtl ? 'الملف فارغ.' : 'The selected file contains no rows.');
      }

      let importedCount = 0;
      for (const row of rows) {
        const normalizedEntries = Object.entries(row).map(([k, v]) => [
          k.trim().toLowerCase(),
          v,
        ] as const);
        const findCol = (patterns: string[]) =>
          normalizedEntries.find(([k]) => patterns.some((p) => k.includes(p)))?.[1];

        const txDate = parseExcelDateValue(
          findCol(['date', 'تاريخ'])
        );
        if (!txDate) continue;

        const parseImportNumber = (val: unknown) => {
          if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
          const cleaned = String(val ?? '')
            .replace(/,/g, '')
            .replace(/[^\d.-]/g, '');
          const n = Number(cleaned);
          return Number.isFinite(n) ? n : 0;
        };

        const creditRaw = parseImportNumber(
          findCol(['credit', 'deposit', 'paid in', 'money in', 'إيداع', 'دائن'])
        );
        const debitRaw = parseImportNumber(
          findCol(['debit', 'withdraw', 'paid out', 'money out', 'سحب', 'مدين'])
        );
        const amountRaw = parseImportNumber(findCol(['amount', 'المبلغ']));
        const dirText = String(findCol(['direction', 'type', 'نوع', 'الحركة']) || '').toUpperCase();

        let direction: 'IN' | 'OUT' = 'IN';
        let amount = 0;
        if (creditRaw > 0) {
          direction = 'IN';
          amount = creditRaw;
        } else if (debitRaw > 0) {
          direction = 'OUT';
          amount = debitRaw;
        } else if (amountRaw !== 0) {
          direction =
            amountRaw < 0 || dirText.includes('OUT') || dirText.includes('DR') || dirText.includes('WITHDRAW')
              ? 'OUT'
              : 'IN';
          amount = Math.abs(amountRaw);
        }
        if (!Number.isFinite(amount) || amount <= 0) continue;

        const description = String(findCol(['desc', 'particular', 'narration', 'بيان', 'وصف']) || '').trim();
        const reference = String(findCol(['ref', 'cheque', 'مرجع']) || '').trim();

        await requestJson('/api/banking/statements', {
          method: 'POST',
          body: JSON.stringify({
            bankAccountId: selectedAccountId,
            transactionDate: txDate,
            direction,
            amount: Number(amount.toFixed(2)),
            description,
            reference,
          }),
        });
        importedCount += 1;
      }

      await loadData();
      setNotice(
        isRtl
          ? `تم استيراد ${importedCount} حركة إلى كشف الحساب.`
          : `Imported ${importedCount} statement transactions.`
      );
    } catch (importErr) {
      setError(
        importErr instanceof Error ? importErr.message : 'Failed to import bank statement.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleExportStatementExcel = () => {
    if (!activeAccount) return;
    const wb = XLSX.utils.book_new();
    const exportRows = statementPeriodData.visibleRows.map(({ entry, runningBalance }) => ({
      Date: entry.transactionDate,
      Reference: entry.reference || '',
      Description: entry.description || '',
      Debit: entry.direction === 'OUT' ? Number(entry.amount.toFixed(2)) : 0,
      Credit: entry.direction === 'IN' ? Number(entry.amount.toFixed(2)) : 0,
      'Running Balance': Number(runningBalance.toFixed(2)),
    }));
    const ws = XLSX.utils.json_to_sheet(exportRows);
    XLSX.utils.book_append_sheet(wb, ws, 'Bank Statement');
    XLSX.writeFile(
      wb,
      `bank-statement-${activeAccount.name.toLowerCase().replace(/\s+/g, '-')}-${toLocalDateKey(new Date())}.xlsx`
    );
  };

  const deleteStatementEntry = async (entry: BankStatementEntry) => {
    const deleted = await performRequest(
      () => requestJson(`/api/banking/statements/${entry.id}`, { method: 'DELETE' }),
      isRtl ? 'تم حذف حركة الكشف.' : 'Statement transaction deleted.'
    );
    if (deleted) {
      await onRefreshAppData();
    }
  };

  const deleteAccount = async (account: BankAccount) => {
    const deleted = await performRequest(
      () => requestJson(`/api/banking/accounts/${account.id}`, { method: 'DELETE' }),
      isRtl ? 'تم حذف الحساب البنكي.' : 'Bank account deleted.'
    );
    setConfirmDeleteAccountId(null);
    if (!deleted) return;
    try {
      await onRefreshAppData();
    } catch (refreshError) {
      setError(
        refreshError instanceof Error
          ? refreshError.message
          : 'Failed to refresh bank accounts.'
      );
    }
  };

  const tabs: Array<{ id: BankingTab; label: string; labelAr: string }> = [
    { id: 'overview', label: 'Overview', labelAr: 'نظرة عامة' },
    { id: 'statement', label: 'Bank Statement', labelAr: 'كشف الحساب' },
    { id: 'daily-summary', label: 'Daily Bank Activity', labelAr: 'النشاط البنكي اليومي' },
    { id: 'terminals', label: 'POS Terminals', labelAr: 'أجهزة نقاط البيع' },
    { id: 'management', label: 'Setup & Accounts', labelAr: 'إعداد الحسابات والأجهزة' },
  ];

  const activeTerminalsCount = terminals.filter((t) => t.status === 'active').length;

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="settings-view flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-50"
    >
      <nav
        className="settings-section-navigation"
        role="tablist"
        aria-label={isRtl ? 'أقسام الخدمات المصرفية' : 'Banking sections'}
      >
        <div className="settings-section-tabs">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`settings-section-tab${activeTab === tab.id ? ' is-active' : ''}`}
            >
              {isRtl ? tab.labelAr : tab.label}
            </button>
          ))}
        </div>
      </nav>

      {activeTab === 'statement' && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5 sm:px-6">
          <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
            {isRtl ? 'كشف الحساب البنكي' : 'Bank Statement'}
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <select
              id="banking-account-select"
              aria-label={isRtl ? 'الحساب البنكي' : 'Bank account'}
              value={selectedAccountId || ''}
              onChange={(event) => setSelectedAccountId(Number(event.target.value))}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
            >
              <option value="">{isRtl ? 'اختر حساباً' : 'Select bank account'}</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>

            {activeAccount && (
              <>
                {canManage && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={openTerminalTxModal}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-blue-800 disabled:opacity-50"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'إضافة حركة جهاز دفع' : 'Add Terminal Transaction'}</span>
                      {pendingTerminalSlips.length > 0 && (
                        <span className="rounded-full bg-amber-400 px-1.5 py-0.2 text-[10px] font-extrabold text-slate-900">
                          {pendingTerminalSlips.length}
                        </span>
                      )}
                    </button>
                    <input
                      ref={importInputRef}
                      type="file"
                      accept=".csv,.xlsx,.xls"
                      onChange={handleImportStatementFile}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => importInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'استيراد CSV/Excel' : 'Import CSV/Excel'}</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleExportStatementExcel}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Excel</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {(error || notice) && (
        <div className="px-4 pt-3 sm:px-6">
          {error && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800"
            >
              {error}
            </p>
          )}
          {notice && (
            <p
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800"
            >
              {notice}
            </p>
          )}
        </div>
      )}

      <div className="settings-content-scroll min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        {loading ? (
          <p className="py-12 text-center text-sm text-slate-500">
            {isRtl ? 'جارٍ تحميل البيانات...' : 'Loading banking data...'}
          </p>
        ) : activeTab === 'overview' ? (
          /* 1. OVERVIEW HUB */
          <div className="mx-auto max-w-6xl space-y-5">
            <section className="grid grid-cols-2 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm sm:grid-cols-5 sm:divide-x sm:divide-y-0 rtl:sm:divide-x-reverse">
              <article className="px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'الرصيد الدفتري للبنك' : 'Book Bank Balance'}
                </p>
                <p className="mt-0.5 font-mono text-base font-bold text-blue-700 tabular-nums">
                  {formatMoney(bookBankBalance)}
                </p>
              </article>
              <article className="px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'رصيد كشوف الحساب' : 'Statement Balance'}
                </p>
                <p className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                  {formatMoney(totalStatementBalanceAllAccounts)}
                </p>
              </article>
              <article className="px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'رصيد أجهزة الدفع (غير مودع)' : 'Terminal Balance'}
                </p>
                <p className="mt-0.5 font-mono text-base font-bold text-amber-700 tabular-nums">
                  {formatMoney(terminalSummary.totalTerminalBalance)}
                </p>
              </article>
              <article className="px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'الحسابات البنكية' : 'Bank Accounts'}
                </p>
                <p className="mt-0.5 font-mono text-base font-bold text-slate-900">
                  {accounts.length}
                </p>
              </article>
              <article className="px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'الأجهزة النشطة' : 'Active Terminals'}
                </p>
                <p className="mt-0.5 font-mono text-base font-bold text-emerald-700">
                  {activeTerminalsCount} / {terminals.length}
                </p>
              </article>
            </section>

            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-slate-900">
                {isRtl ? 'الحسابات البنكية المرتبطة' : 'Connected Bank Accounts'}
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadData()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{isRtl ? 'تحديث' : 'Refresh'}</span>
                </button>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingAccountId(null);
                      setAccountDraft({ name: '', bankName: '', accountNumber: '' });
                      setAccountFormOpen(true);
                      setActiveTab('management');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{isRtl ? 'إضافة حساب بنكي' : 'Add Bank Account'}</span>
                  </button>
                )}
              </div>
            </div>

            {accountCardsData.length > 0 ? (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {accountCardsData.map(
                  ({
                    account,
                    stmtCount,
                    stmtBalance,
                    linkedTerminals,
                    cashbookNet,
                  }) => (
                    <article
                      key={account.id}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-blue-300"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                              <Landmark className="h-4.5 w-4.5" />
                            </div>
                            <div>
                              <h3 className="text-sm font-extrabold text-slate-900">
                                {account.name}
                              </h3>
                              <p className="text-[11px] text-slate-500">
                                {account.bankName || (isRtl ? 'بنك غير محدد' : 'Bank')}{' '}
                                {account.accountNumber ? `· ${account.accountNumber}` : ''}
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-2.5 text-xs">
                          <div>
                            <p className="text-[10px] font-medium text-slate-500">
                              {isRtl ? 'رصيد الكشف' : 'Statement Bal.'}
                            </p>
                            <p className="font-mono font-bold text-slate-900 tabular-nums">
                              {formatMoney(stmtBalance)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] font-medium text-slate-500">
                              {isRtl ? 'صافي الدفتر' : 'Cashbook Net'}
                            </p>
                            <p className="font-mono font-bold text-blue-700 tabular-nums">
                              {formatMoney(cashbookNet)}
                            </p>
                          </div>
                        </div>

                        <p className="text-[11px] text-slate-500">
                          {linkedTerminals.length}{' '}
                          {isRtl ? 'أجهزة مرتبطة' : 'linked POS terminals'} · {stmtCount}{' '}
                          {isRtl ? 'حركة كشف' : 'statement lines'}
                        </p>
                      </div>

                      <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAccountId(account.id);
                            setActiveTab('statement');
                          }}
                          className="flex-1 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
                        >
                          {isRtl ? 'فتح كشف الحساب' : 'Open Bank Statement'}
                        </button>
                      </div>
                    </article>
                  )
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
                <Landmark className="mx-auto h-8 w-8 text-slate-400" />
                <h3 className="mt-2 text-sm font-bold text-slate-900">
                  {isRtl ? 'لم يتم إعداد حسابات بنكية بعد' : 'No Bank Accounts Configured'}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  {isRtl
                    ? 'أضف حساباتك البنكية وأجهزة مدى/نقاط البيع لإدارة الكشوف والتسوية.'
                    : 'Add your business bank accounts and POS terminals to track deposits, statements, and reconciliation.'}
                </p>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      setAccountFormOpen(true);
                      setActiveTab('management');
                    }}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{isRtl ? 'إضافة أول حساب بنكي' : 'Add First Bank Account'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        ) : activeTab === 'terminals' ? (
          /* 2. POS TERMINALS & TERMINAL SETTLEMENTS */
          <div className="mx-auto max-w-6xl space-y-5">
            {/* Terminal Balance Strip */}
            <section className="grid grid-cols-2 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm sm:grid-cols-4 sm:divide-x sm:divide-y-0 rtl:sm:divide-x-reverse">
              <div className="px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'صافي مبيعات البطاقات' : 'Net POS Card Sales'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {formatMoney(terminalSummary.netCardSales)}
                </p>
              </div>
              <div className="px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'بانتظار الإيداع البنكي' : 'Pending Bank Credit'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-amber-700 tabular-nums">
                  {formatMoney(terminalSummary.pendingGross)}
                </p>
              </div>
              <div className="px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'تم ترحيله للبنك' : 'Credited to Bank'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-emerald-700 tabular-nums">
                  {formatMoney(terminalSummary.creditedGross)}
                </p>
              </div>
              <div className="bg-amber-50/50 px-4 py-3">
                <p className="text-[11px] font-semibold text-amber-800">
                  {isRtl ? 'رصيد الأجهزة المتبقي' : 'Terminal Balance (Uncredited)'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-extrabold text-amber-900 tabular-nums">
                  {formatMoney(terminalSummary.totalTerminalBalance)}
                </p>
              </div>
            </section>

            {/* Terminal Machine Reconcile / Settlement Section */}
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    {isRtl ? 'تسوية أجهزة الدفع وإيداع البنك' : 'Terminal Machine Reconcile & Bank Settlements'}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {isRtl
                      ? 'سجّل تقارير إغلاق أجهزة الدفع (مدى، فيزا، ماستركارد، الخليج) ثم اعتمد ترحيلها لحساب البنك عند نزولها في الكشف.'
                      : 'Record machine close slips (Mada, Visa, Mastercard, GCC) as Pending, then Credit to Bank once verified on your bank statement.'}
                  </p>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      setSettlementDraft((prev) => ({
                        ...prev,
                        terminalId: prev.terminalId ?? terminals[0]?.id ?? null,
                        bankAccountId:
                          prev.bankAccountId ??
                          terminals[0]?.bankAccountId ??
                          accounts[0]?.id ??
                          null,
                      }));
                      setSettlementFormOpen((prev) => !prev);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${
                      settlementFormOpen
                        ? 'bg-slate-200 text-slate-800'
                        : 'bg-blue-700 text-white hover:bg-blue-800'
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{isRtl ? 'تسجيل تسوية جهاز' : 'Record Machine Reconcile'}</span>
                  </button>
                )}
              </div>

              {canManage && settlementFormOpen && (() => {
                const amountCredit =
                  Number(settlementDraft.madaAmount || 0) +
                  Number(settlementDraft.visaAmount || 0) +
                  Number(settlementDraft.mastercardAmount || 0) +
                  Number(settlementDraft.otherAmount || 0);
                const bankChargeDebit = Math.max(0, Number(settlementDraft.feeAmount || 0));
                const netBank = amountCredit - bankChargeDebit;
                return (
                  <div className="space-y-3 border-b border-slate-200 bg-blue-50/30 p-4">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <label className="space-y-1 text-xs font-semibold text-slate-600">
                        {isRtl ? 'تاريخ التسوية' : 'Settlement Date'}
                        <AppDateInput
                          value={settlementDraft.settlementDate}
                          onChange={(d) =>
                            setSettlementDraft({ ...settlementDraft, settlementDate: d })
                          }
                          className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-normal"
                        />
                      </label>
                      <label className="space-y-1 text-xs font-semibold text-slate-600">
                        {isRtl ? 'جهاز الدفع' : 'POS Terminal'}
                        <select
                          value={settlementDraft.terminalId ?? ''}
                          onChange={(e) => {
                            const tId = e.target.value ? Number(e.target.value) : null;
                            const term = terminals.find((t) => t.id === tId);
                            setSettlementDraft((prev) => ({
                              ...prev,
                              terminalId: tId,
                              bankAccountId: term?.bankAccountId ?? prev.bankAccountId,
                            }));
                          }}
                          className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
                        >
                          <option value="">{isRtl ? 'اختر الجهاز...' : 'Select terminal...'}</option>
                          {terminals.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({t.terminalId})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1 text-xs font-semibold text-slate-600">
                        {isRtl ? 'الحساب البنكي المستلم' : 'Target Bank Account'}
                        <select
                          value={settlementDraft.bankAccountId ?? ''}
                          onChange={(e) =>
                            setSettlementDraft({
                              ...settlementDraft,
                              bankAccountId: e.target.value ? Number(e.target.value) : null,
                            })
                          }
                          className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
                        >
                          <option value="">{isRtl ? 'اختر الحساب...' : 'Select bank account...'}</option>
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1 text-xs font-semibold text-slate-600">
                        {isRtl ? 'رقم الدفعة / المرجع' : 'Batch / Slip Ref'}
                        <input
                          value={settlementDraft.reference}
                          onChange={(e) =>
                            setSettlementDraft({ ...settlementDraft, reference: e.target.value })
                          }
                          placeholder={isRtl ? 'رقم الإغلاق / المرجع' : 'Batch # / Ref'}
                          className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-normal"
                        />
                      </label>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {(
                        [
                          { key: 'madaAmount', label: isRtl ? 'مدى (Mada)' : 'Mada' },
                          { key: 'visaAmount', label: isRtl ? 'فيزا (Visa)' : 'Visa' },
                          { key: 'mastercardAmount', label: isRtl ? 'ماستركارد (MC)' : 'Mastercard' },
                          { key: 'otherAmount', label: isRtl ? 'الخليج / أخرى (GCC)' : 'GCC / Other' },
                        ] as const
                      ).map((field) => (
                        <label key={field.key} className="space-y-1 text-xs font-semibold text-slate-600">
                          {field.label}
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={settlementDraft[field.key] || ''}
                            onChange={(e) =>
                              setSettlementDraft({
                                ...settlementDraft,
                                [field.key]: Number(e.target.value || 0),
                              })
                            }
                            placeholder="0.00"
                            className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs font-bold"
                          />
                        </label>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="text-xs text-slate-600">
                        {isRtl ? 'إجمالي إيصال الجهاز (معلق):' : 'Daily Slip Total (Pending):'}{' '}
                        <strong className="font-mono text-slate-900">{formatMoney(amountCredit)}</strong>
                      </div>
                      <button
                        type="button"
                        disabled={busy || amountCredit <= 0}
                        onClick={() => void handleCreateSettlement(false)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{isRtl ? 'حفظ الإيصال (معلق)' : 'Save Pending Slip'}</span>
                      </button>
                    </div>
                  </div>
                );
              })()}

              <div className="overflow-x-auto">
                <table className={`w-full min-w-[820px] text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                  <thead className="bg-slate-50 text-[10px] font-semibold uppercase text-slate-500">
                    <tr className="border-b border-slate-200">
                      <th className="px-4 py-2.5">{isRtl ? 'التاريخ' : 'Date'}</th>
                      <th className="px-4 py-2.5">{isRtl ? 'الجهاز / المرجع' : 'Terminal / Batch'}</th>
                      <th className="px-4 py-2.5">{isRtl ? 'تفصيل البطاقات' : 'Card Breakdown'}</th>
                      <th className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{isRtl ? 'دائن (المبلغ)' : 'Credit (Amount)'}</th>
                      <th className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{isRtl ? 'مدين (رسوم البنك)' : 'Debit (Bank Chg)'}</th>
                      <th className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{isRtl ? 'الصافي بالبنك' : 'Net Bank'}</th>
                      <th className="px-4 py-2.5">{isRtl ? 'الحالة' : 'Status'}</th>
                      <th className="px-4 py-2.5 text-end">{isRtl ? 'إجراء' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {terminalSettlements.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">
                          {s.settlementDate}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-800">{s.terminalName || 'POS Terminal'}</div>
                          <div className="text-[11px] text-slate-500">
                            {s.bankAccountName || '—'} {s.reference ? `· #${s.reference}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                          {[
                            s.madaAmount > 0 ? `Mada ${s.madaAmount.toFixed(2)}` : '',
                            s.visaAmount > 0 ? `Visa ${s.visaAmount.toFixed(2)}` : '',
                            s.mastercardAmount > 0 ? `MC ${s.mastercardAmount.toFixed(2)}` : '',
                            s.otherAmount > 0 ? `GCC ${s.otherAmount.toFixed(2)}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </td>
                        <td className={`whitespace-nowrap px-4 py-2.5 font-mono ${isRtl ? 'text-left' : 'text-right'}`}>
                          {formatMoney(s.grossAmount)}
                        </td>
                        <td className={`whitespace-nowrap px-4 py-2.5 font-mono text-rose-700 ${isRtl ? 'text-left' : 'text-right'}`}>
                          {s.feeAmount > 0 ? formatMoney(s.feeAmount) : '—'}
                        </td>
                        <td className={`whitespace-nowrap px-4 py-2.5 font-mono font-bold text-slate-900 ${isRtl ? 'text-left' : 'text-right'}`}>
                          {formatMoney(s.netAmount)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          {s.status === 'CREDITED' ? (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                              {isRtl ? 'مودع بالبنك' : `Credited (${s.creditedDate || ''})`}
                            </span>
                          ) : (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              {isRtl ? 'بانتظار البنك' : 'Pending Bank'}
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-end">
                          {canManage && (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {confirmDeleteSettlementId === s.id ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleDeleteSettlement(s)}
                                    className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-bold text-white"
                                  >
                                    {isRtl ? 'تأكيد' : 'Confirm'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteSettlementId(null)}
                                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600"
                                  >
                                    {isRtl ? 'إلغاء' : 'Cancel'}
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setConfirmDeleteSettlementId(s.id)}
                                  className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                    {terminalSettlements.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                          {isRtl
                            ? 'لا توجد تسويات أجهزة مسجلة بعد.'
                            : 'No terminal machine settlements recorded yet.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* POS Terminals List */}
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-blue-700" />
                <h2 className="text-sm font-bold text-slate-900">
                  {isRtl ? 'أجهزة البنك الحالية' : 'POS Bank Terminals'}
                </h2>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                  {terminals.length}
                </span>
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingTerminalId(null);
                    setTerminalDraft({
                      name: '',
                      terminalId: '',
                      bankName: '',
                      bankAccountId: accounts[0]?.id ?? null,
                      status: 'active',
                    });
                    setTerminalFormOpen(true);
                    setActiveTab('management');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isRtl ? 'إضافة جهاز' : 'Add Terminal'}</span>
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className={`w-full min-w-[720px] text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr className="border-b border-slate-200">
                    {[
                      isRtl ? 'اسم الجهاز' : 'Terminal',
                      isRtl ? 'رقم الجهاز' : 'Terminal ID',
                      isRtl ? 'البنك' : 'Bank',
                      isRtl ? 'الحساب البنكي' : 'Linked Account',
                      isRtl ? 'الحالة' : 'Status',
                    ].map((heading) => (
                      <th key={heading} className="px-4 py-2.5 font-semibold">
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {terminals.map((terminal) => (
                    <tr key={terminal.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-semibold text-slate-800">{terminal.name}</td>
                      <td className="px-4 py-3 font-mono text-slate-600">{terminal.terminalId}</td>
                      <td className="px-4 py-3 text-slate-600">{terminal.bankName || '—'}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {accounts.find((account) => account.id === terminal.bankAccountId)?.name || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            terminal.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {terminal.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {terminals.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                        {isRtl ? 'لا توجد أجهزة بنكية مضافة.' : 'No bank terminals have been added.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            </section>
          </div>
        ) : activeTab === 'daily-summary' ? (
          /* 3. DAILY BANK ACTIVITY (Book + Statement) */
          <div className="mx-auto max-w-6xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {isRtl ? 'النشاط البنكي اليومي' : 'Daily Bank Activity'}
                </h2>
                <p className="text-[11px] text-slate-500">
                  {isRtl
                    ? 'حركات الدفتر (المبيعات والتحويلات) مقارنة بكشف الحساب البنكي'
                    : 'POS & Payment/Receipts bank activity alongside bank statement lines'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <AppDateInput
                  value={summaryDate}
                  onChange={(d) => {
                    if (d) setSummaryDate(d);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
                {summaryDate !== toLocalDateKey(new Date()) && (
                  <button
                    type="button"
                    onClick={() => setSummaryDate(toLocalDateKey(new Date()))}
                    className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700"
                  >
                    {isRtl ? 'اليوم' : 'Today'}
                  </button>
                )}
              </div>
            </div>

            <section className="grid grid-cols-2 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm sm:grid-cols-4 sm:divide-x sm:divide-y-0 rtl:sm:divide-x-reverse">
              <div className="px-4 py-2.5">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'إيداعات الدفتر' : 'Book Deposits (+)'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-emerald-700">
                  {formatMoney(dailyBookTotals.in)}
                </p>
              </div>
              <div className="px-4 py-2.5">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'سحوبات الدفتر' : 'Book Withdrawals (-)'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-rose-700">
                  {formatMoney(dailyBookTotals.out)}
                </p>
              </div>
              <div className="px-4 py-2.5">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'إيداعات الكشف' : 'Statement In (+)'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-emerald-700">
                  {formatMoney(dailyStatementTotals.in)}
                </p>
              </div>
              <div className="px-4 py-2.5">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'سحوبات الكشف' : 'Statement Out (-)'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-rose-700">
                  {formatMoney(dailyStatementTotals.out)}
                </p>
              </div>
            </section>

            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-4 py-3">
                <h3 className="text-sm font-bold text-slate-900">
                  {isRtl ? 'حركات البنك في الدفتر (POS والمدفوعات)' : 'Book Bank Transactions (POS & Payment/Receipts)'}
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className={`w-full min-w-[640px] text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                  <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr className="border-b border-slate-200">
                      <th className="px-4 py-2.5">{isRtl ? 'المرجع' : 'Reference'}</th>
                      <th className="px-4 py-2.5">{isRtl ? 'المصدر' : 'Source'}</th>
                      <th className="px-4 py-2.5">{isRtl ? 'البيان' : 'Particulars'}</th>
                      <th className="px-4 py-2.5">{isRtl ? 'الحركة' : 'Type'}</th>
                      <th className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                        {isRtl ? 'المبلغ' : 'Amount'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dailyBookActivity.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-700">
                          {item.reference}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{item.source}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-700">{item.particulars}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              item.direction === 'IN'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {item.direction === 'IN' ? (isRtl ? 'وارد' : 'In') : isRtl ? 'صادر' : 'Out'}
                          </span>
                        </td>
                        <td
                          className={`px-4 py-2.5 font-mono font-bold tabular-nums ${
                            isRtl ? 'text-left' : 'text-right'
                          } ${item.direction === 'IN' ? 'text-emerald-700' : 'text-rose-700'}`}
                        >
                          {item.direction === 'IN' ? '+' : '-'}
                          {formatMoney(item.amount)}
                        </td>
                      </tr>
                    ))}
                    {dailyBookActivity.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          {isRtl
                            ? 'لا توجد حركات بنكية مسجلة في الدفتر لهذا التاريخ.'
                            : 'No book bank transactions recorded for this date.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-4 py-3">
                <h3 className="text-sm font-bold text-slate-900">
                  {isRtl ? 'حركات كشف الحساب البنكي' : 'Imported / Recorded Statement Lines'}
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className={`w-full min-w-[640px] text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                  <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr className="border-b border-slate-200">
                      <th className="px-4 py-2.5">{isRtl ? 'الحساب' : 'Account'}</th>
                      <th className="px-4 py-2.5">{isRtl ? 'المرجع' : 'Reference'}</th>
                      <th className="px-4 py-2.5">{isRtl ? 'الوصف' : 'Description'}</th>
                      <th className="px-4 py-2.5">{isRtl ? 'الحركة' : 'Type'}</th>
                      <th className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                        {isRtl ? 'المبلغ' : 'Amount'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dailyStatements.map((entry) => (
                      <tr key={entry.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-semibold text-slate-700">
                          {accounts.find((a) => a.id === entry.bankAccountId)?.name || '—'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">
                          {entry.reference || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{entry.description || '—'}</td>
                        <td className="px-4 py-2.5">
                          {entry.direction === 'IN' ? (isRtl ? 'وارد' : 'In') : isRtl ? 'صادر' : 'Out'}
                        </td>
                        <td
                          className={`px-4 py-2.5 font-mono font-bold tabular-nums ${
                            isRtl ? 'text-left' : 'text-right'
                          } ${entry.direction === 'IN' ? 'text-emerald-700' : 'text-rose-700'}`}
                        >
                          {formatMoney(entry.amount)}
                        </td>
                      </tr>
                    ))}
                    {dailyStatements.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          {isRtl
                            ? 'لا توجد حركات كشف حساب في هذا التاريخ.'
                            : 'No bank statement lines for this date.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : activeTab === 'management' ? (
          /* 4. SETUP & ACCOUNTS */
          <div className="mx-auto max-w-7xl space-y-5">
            <div className={`grid gap-5 ${canManage && accountFormOpen ? 'lg:grid-cols-2' : ''}`}>
              {canManage && accountFormOpen && (
                <form
                  onSubmit={saveAccount}
                  className="h-fit space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900">
                      {editingAccountId
                        ? isRtl
                          ? 'تعديل حساب بنكي'
                          : 'Edit Bank Account'
                        : isRtl
                          ? 'إضافة حساب بنكي'
                          : 'Add Bank Account'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAccountId(null);
                        setAccountDraft({ name: '', bankName: '', accountNumber: '' });
                        setAccountFormOpen(false);
                      }}
                      className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                      aria-label={isRtl ? 'إغلاق النموذج' : 'Close form'}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <label className="block space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'اسم الحساب' : 'Account name'}
                    <input
                      required
                      value={accountDraft.name}
                      onChange={(event) =>
                        setAccountDraft({ ...accountDraft, name: event.target.value })
                      }
                      placeholder="e.g. Al Rajhi Main"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'اسم البنك' : 'Bank name'}
                    <input
                      value={accountDraft.bankName}
                      onChange={(event) =>
                        setAccountDraft({ ...accountDraft, bankName: event.target.value })
                      }
                      placeholder="e.g. Al Rajhi Bank"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'رقم الحساب / الآيبان' : 'Account number / IBAN'}
                    <input
                      value={accountDraft.accountNumber}
                      onChange={(event) =>
                        setAccountDraft({ ...accountDraft, accountNumber: event.target.value })
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm font-normal"
                    />
                  </label>
                  <button
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    {isRtl ? 'حفظ الحساب' : 'Save Account'}
                  </button>
                </form>
              )}

              <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-blue-700" />
                    <h2 className="text-sm font-bold text-slate-900">
                      {isRtl ? 'الحسابات البنكية' : 'Bank Accounts'} ({accounts.length})
                    </h2>
                  </div>
                  {canManage && !accountFormOpen && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAccountId(null);
                        setAccountDraft({ name: '', bankName: '', accountNumber: '' });
                        setAccountFormOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {isRtl ? 'إضافة حساب' : 'Add Account'}
                    </button>
                  )}
                </div>
                {accounts.length ? (
                  <ul className="divide-y divide-slate-100">
                    {accounts.map((account) => (
                      <li key={account.id} className="px-4 py-3">
                        <div className="flex items-center justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => setSelectedAccountId(account.id)}
                            className="min-w-0 flex-1 text-start"
                          >
                            <span className="block truncate text-sm font-bold text-slate-800">
                              {account.name}
                            </span>
                            <span className="block truncate text-xs text-slate-500">
                              {[account.bankName, account.accountNumber]
                                .filter(Boolean)
                                .join(' · ') ||
                                (isRtl ? 'تفاصيل غير مضافة' : 'No additional details')}
                            </span>
                          </button>
                          {canManage && (
                            <div className="flex shrink-0 gap-1">
                              <button
                                type="button"
                                onClick={() => startEditingAccount(account)}
                                className="rounded-lg p-2 text-slate-500 hover:bg-blue-50 hover:text-blue-700"
                                aria-label={isRtl ? 'تعديل الحساب' : 'Edit account'}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteAccountId(account.id)}
                                className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                                aria-label={isRtl ? 'حذف الحساب' : 'Delete account'}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          )}
                        </div>
                        {confirmDeleteAccountId === account.id && (
                          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-xs">
                            <span className="font-semibold text-rose-700">
                              {isRtl ? 'تأكيد حذف هذا الحساب؟' : 'Delete this bank account?'}
                            </span>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAccountId(null)}
                                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600"
                              >
                                {isRtl ? 'إلغاء' : 'Cancel'}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void deleteAccount(account)}
                                className="rounded-md bg-rose-600 px-2.5 py-1 font-bold text-white"
                              >
                                {isRtl ? 'حذف' : 'Delete'}
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-4 py-10 text-center text-sm text-slate-500">
                    {isRtl ? 'لا توجد حسابات بنكية بعد.' : 'No bank accounts yet.'}
                  </p>
                )}
              </section>
            </div>

            <div className={`grid gap-5 ${canManage && terminalFormOpen ? 'lg:grid-cols-2' : ''}`}>
              {canManage && terminalFormOpen && (
                <form
                  onSubmit={saveTerminal}
                  className="h-fit space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900">
                      {editingTerminalId
                        ? isRtl
                          ? 'تعديل جهاز بنكي'
                          : 'Edit Bank Terminal'
                        : isRtl
                          ? 'إضافة جهاز بنكي'
                          : 'Add Bank Terminal'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTerminalId(null);
                        setTerminalDraft({
                          name: '',
                          terminalId: '',
                          bankName: '',
                          bankAccountId: null,
                          status: 'active',
                        });
                        setTerminalFormOpen(false);
                      }}
                      className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                      aria-label={isRtl ? 'إغلاق النموذج' : 'Close form'}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <label className="block space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'اسم الجهاز' : 'Terminal Name'}
                    <input
                      required
                      value={terminalDraft.name}
                      onChange={(event) =>
                        setTerminalDraft({ ...terminalDraft, name: event.target.value })
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'رقم الجهاز البنكي' : 'Bank Terminal ID'}
                    <input
                      required
                      value={terminalDraft.terminalId}
                      onChange={(event) =>
                        setTerminalDraft({ ...terminalDraft, terminalId: event.target.value })
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm font-normal"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'البنك' : 'Bank'}
                    <input
                      value={terminalDraft.bankName}
                      onChange={(event) =>
                        setTerminalDraft({ ...terminalDraft, bankName: event.target.value })
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'الحساب البنكي المرتبط' : 'Linked Bank Account'}
                    <select
                      value={terminalDraft.bankAccountId ?? ''}
                      onChange={(event) =>
                        setTerminalDraft({
                          ...terminalDraft,
                          bankAccountId: event.target.value ? Number(event.target.value) : null,
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal"
                    >
                      <option value="">
                        {isRtl ? 'بدون حساب مرتبط' : 'No linked account'}
                      </option>
                      {accounts.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'الحالة' : 'Status'}
                    <select
                      value={terminalDraft.status}
                      onChange={(event) =>
                        setTerminalDraft({
                          ...terminalDraft,
                          status: event.target.value as BankTerminal['status'],
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal"
                    >
                      <option value="active">{isRtl ? 'نشط' : 'Active'}</option>
                      <option value="inactive">{isRtl ? 'غير نشط' : 'Inactive'}</option>
                    </select>
                  </label>
                  <button
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    {isRtl ? 'حفظ الجهاز البنكي' : 'Save Bank Terminal'}
                  </button>
                </form>
              )}

              <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-blue-700" />
                    <h2 className="text-sm font-bold text-slate-900">
                      {isRtl ? 'أجهزة البنك' : 'Bank Terminals'} ({terminals.length})
                    </h2>
                  </div>
                  {canManage && !terminalFormOpen && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTerminalId(null);
                        setTerminalDraft({
                          name: '',
                          terminalId: '',
                          bankName: '',
                          bankAccountId: accounts[0]?.id ?? null,
                          status: 'active',
                        });
                        setTerminalFormOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {isRtl ? 'إضافة جهاز' : 'Add Terminal'}
                    </button>
                  )}
                </div>
                {terminals.length ? (
                  <ul className="divide-y divide-slate-100">
                    {terminals.map((terminal) => (
                      <li key={terminal.id} className="px-4 py-3">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <span className="block truncate text-sm font-bold text-slate-800">
                              {terminal.name}
                            </span>
                            <span className="block truncate text-xs text-slate-500">
                              {terminal.terminalId} ·{' '}
                              {terminal.bankName || (isRtl ? 'بدون بنك محدد' : 'Bank not specified')}{' '}
                              · {terminal.status}
                            </span>
                          </div>
                          {canManage && (
                            <div className="flex shrink-0 gap-1">
                              <button
                                type="button"
                                onClick={() => startEditingTerminal(terminal)}
                                className="rounded-lg p-2 text-slate-500 hover:bg-blue-50 hover:text-blue-700"
                                aria-label={isRtl ? 'تعديل الجهاز' : 'Edit terminal'}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteTerminalId(terminal.id)}
                                className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                                aria-label={isRtl ? 'حذف الجهاز' : 'Delete terminal'}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          )}
                        </div>
                        {confirmDeleteTerminalId === terminal.id && (
                          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-xs">
                            <span className="font-semibold text-rose-700">
                              {isRtl ? 'تأكيد حذف هذا الجهاز؟' : 'Delete this terminal?'}
                            </span>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTerminalId(null)}
                                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600"
                              >
                                {isRtl ? 'إلغاء' : 'Cancel'}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void deleteTerminal(terminal)}
                                className="rounded-md bg-rose-600 px-2.5 py-1 font-bold text-white"
                              >
                                {isRtl ? 'حذف' : 'Delete'}
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-4 py-10 text-center text-sm text-slate-500">
                    {isRtl ? 'لا توجد أجهزة بنكية مضافة.' : 'No bank terminals have been added.'}
                  </p>
                )}
              </section>
            </div>
          </div>
        ) : !activeAccount ? (
          <div className="mx-auto max-w-xl rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-900">
            {isRtl
              ? 'أضف حساباً بنكياً أولاً لإدارة كشوف الحساب والتسوية.'
              : 'Add a bank account first to manage statements and reconciliation.'}
          </div>
        ) : (
          /* 5. BANK STATEMENT LEDGER WITH OPENING/CLOSING BALANCE, DEBIT/CREDIT & PERIOD FILTERS */
          <div className="mx-auto max-w-6xl space-y-4">
            {/* Accounting Equation KPI Strip: Opening + Credits - Debits = Closing */}
            <section className="grid grid-cols-2 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm sm:grid-cols-4 sm:divide-x sm:divide-y-0 rtl:sm:divide-x-reverse">
              <div className="px-4 py-2.5">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'الرصيد الافتتاحي (B/F)' : 'Opening Balance (B/F)'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-slate-800">
                  {formatMoney(statementPeriodData.openingBalance)}
                </p>
              </div>
              <div className="px-4 py-2.5">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'إجمالي الإيداعات (+)' : 'Period Credits (+)'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-emerald-700">
                  {formatMoney(statementPeriodData.periodCredits)}
                </p>
              </div>
              <div className="px-4 py-2.5">
                <p className="text-[11px] font-medium text-slate-500">
                  {isRtl ? 'إجمالي السحوبات (-)' : 'Period Debits (-)'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-rose-700">
                  {formatMoney(statementPeriodData.periodDebits)}
                </p>
              </div>
              <div className="bg-blue-50/40 px-4 py-2.5">
                <p className="text-[11px] font-medium text-blue-700">
                  {isRtl ? 'الرصيد الختامي (C/F)' : 'Closing Balance (C/F)'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-extrabold text-blue-800">
                  {formatMoney(statementPeriodData.closingBalance)}
                </p>
              </div>
            </section>

            {/* Period Filter, Search & Actions Toolbar */}
            <section className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500">
                    {isRtl ? 'من' : 'From'}
                  </span>
                  <AppDateInput
                    value={stmtDateFrom}
                    onChange={setStmtDateFrom}
                    className="h-8 rounded-lg border border-slate-200 px-2.5 text-xs"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500">
                    {isRtl ? 'إلى' : 'To'}
                  </span>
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
                      const first = new Date(now.getFullYear(), now.getMonth(), 1);
                      setStmtDateFrom(toLocalDateKey(first));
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
                    placeholder={isRtl ? 'بحث بالبيان أو المرجع...' : 'Search ref / description...'}
                    className="h-8 w-44 rounded-lg border border-slate-200 bg-slate-50 pr-2.5 pl-8 text-xs focus:border-blue-500 focus:bg-white focus:outline-none rtl:pr-8 rtl:pl-2.5"
                  />
                </div>
                <select
                  value={stmtFilter}
                  onChange={(e) =>
                    setStmtFilter(e.target.value as 'all' | 'in' | 'out')
                  }
                  className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
                >
                  <option value="all">{isRtl ? 'كل الحركات' : 'All Entries'}</option>
                  <option value="in">{isRtl ? 'إيداع فقط (Credit)' : 'Credits Only (+)'}</option>
                  <option value="out">{isRtl ? 'سحب فقط (Debit)' : 'Debits Only (-)'}</option>
                </select>
                <button
                  type="button"
                  onClick={() => setStmtChronological((prev) => !prev)}
                  className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  title={isRtl ? 'تغيير الترتيب' : 'Toggle sort order'}
                >
                  {stmtChronological
                    ? isRtl
                      ? 'الأقدم أولاً'
                      : 'Oldest First'
                    : isRtl
                      ? 'الأحدث أولاً'
                      : 'Newest First'}
                </button>
              </div>
            </section>

            {/* Manual Statement Line Entry Form (Always Consistent) */}
            {canManage && (
              <form
                onSubmit={addStatementEntry}
                className="space-y-3 rounded-2xl border border-blue-200 bg-blue-50/30 p-4 shadow-sm"
              >
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                  <label className="space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'التاريخ' : 'Date'}
                    <AppDateInput
                      required
                      value={statementDraft.transactionDate}
                      onChange={(d) =>
                        setStatementDraft({ ...statementDraft, transactionDate: d })
                      }
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-normal"
                    />
                  </label>
                  <div ref={ledgerPickerRef} className="relative space-y-1 text-xs font-semibold text-slate-600">
                    <span>{isRtl ? 'حساب الأستاذ (Ledger)' : 'Ledger Account'}</span>
                    <div className="relative">
                      <input
                        type="text"
                        value={statementLedger}
                        onFocus={() => {
                          setLedgerDropdownOpen(true);
                          setLedgerHighlightIndex(0);
                        }}
                        onClick={() => setLedgerDropdownOpen(true)}
                        onChange={(event) => {
                          setStatementLedger(event.target.value);
                          setLedgerDropdownOpen(true);
                          setLedgerHighlightIndex(0);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'ArrowDown') {
                            event.preventDefault();
                            if (!ledgerDropdownOpen) {
                              setLedgerDropdownOpen(true);
                              setLedgerHighlightIndex(0);
                            } else if (filteredLedgerOptions.length > 0) {
                              setLedgerHighlightIndex((prev) =>
                                prev + 1 < filteredLedgerOptions.length ? prev + 1 : 0
                              );
                            }
                          } else if (event.key === 'ArrowUp') {
                            event.preventDefault();
                            if (!ledgerDropdownOpen) {
                              setLedgerDropdownOpen(true);
                              setLedgerHighlightIndex(Math.max(0, filteredLedgerOptions.length - 1));
                            } else if (filteredLedgerOptions.length > 0) {
                              setLedgerHighlightIndex((prev) =>
                                prev - 1 >= 0 ? prev - 1 : filteredLedgerOptions.length - 1
                              );
                            }
                          } else if (event.key === 'Enter' && ledgerDropdownOpen) {
                            event.preventDefault();
                            const chosen = filteredLedgerOptions[ledgerHighlightIndex];
                            if (chosen) {
                              setStatementLedger(chosen);
                            }
                            setLedgerDropdownOpen(false);
                          } else if (event.key === 'Escape') {
                            setLedgerDropdownOpen(false);
                          }
                        }}
                        placeholder={isRtl ? 'اختر أو اكتب الحساب...' : 'Select or type ledger...'}
                        className="h-9 w-full rounded-xl border border-slate-200 bg-white pr-12 pl-3 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none rtl:pr-3 rtl:pl-12"
                      />
                      <div className="absolute inset-y-0 right-1.5 flex items-center gap-0.5 rtl:right-auto rtl:left-1.5">
                        {statementLedger && (
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setStatementLedger('');
                              setLedgerDropdownOpen(true);
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            aria-label={isRtl ? 'مسح' : 'Clear ledger'}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setLedgerDropdownOpen((prev) => !prev);
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          aria-label={isRtl ? 'عرض القائمة' : 'Toggle ledger list'}
                        >
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${
                              ledgerDropdownOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                    {ledgerDropdownOpen && (() => {
                      const query = statementLedger.trim().toLocaleLowerCase();
                      const exactMatch = ledgerAccountOptions.some(
                        (opt) => opt.toLocaleLowerCase() === query
                      );
                      return (
                        <div className="absolute left-0 z-30 mt-1 max-h-64 min-w-[280px] w-max max-w-[min(440px,85vw)] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl rtl:right-0 rtl:left-auto">
                          {filteredLedgerOptions.map((opt, idx) => {
                            const isSelected = opt.toLocaleLowerCase() === query;
                            const isHighlighted = idx === ledgerHighlightIndex;
                            return (
                              <button
                                key={opt}
                                type="button"
                                onMouseEnter={() => setLedgerHighlightIndex(idx)}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  setStatementLedger(opt);
                                  setLedgerDropdownOpen(false);
                                }}
                                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors rtl:text-right ${
                                  isHighlighted
                                    ? 'bg-blue-100 font-bold text-blue-800'
                                    : isSelected
                                      ? 'bg-blue-50 font-bold text-blue-700'
                                      : 'font-medium text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <span className="whitespace-normal break-words">{opt}</span>
                                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-blue-600" />}
                              </button>
                            );
                          })}
                          {query && !exactMatch && (
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setLedgerDropdownOpen(false);
                              }}
                              className="flex w-full items-center gap-1.5 border-t border-slate-100 px-3 py-1.5 text-left text-xs font-semibold text-blue-700 hover:bg-blue-50 rtl:text-right"
                            >
                              <Plus className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">
                                {isRtl ? `استخدام "${statementLedger.trim()}"` : `Use "${statementLedger.trim()}"`}
                              </span>
                            </button>
                          )}
                          {filteredLedgerOptions.length === 0 && !query && (
                            <p className="px-3 py-2 text-center text-[11px] text-slate-400">
                              {isRtl ? 'لا توجد حسابات' : 'No ledger accounts'}
                            </p>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                  <label className="space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'الحركة' : 'Type'}
                    <select
                      value={statementDraft.direction}
                      onChange={(event) =>
                        setStatementDraft({
                          ...statementDraft,
                          direction: event.target.value as 'IN' | 'OUT',
                        })
                      }
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
                    >
                      <option value="IN">{isRtl ? 'دائن / إيداع (+)' : 'Credit / Deposit (+)'}</option>
                      <option value="OUT">{isRtl ? 'مدين / سحب (-)' : 'Debit / Withdrawal (-)'}</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'المبلغ' : 'Amount'}
                    <input
                      required
                      min="0.01"
                      step="0.01"
                      type="number"
                      value={statementAmount}
                      onKeyDown={(e) => {
                        if (['e', 'E', '+', '-'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(event) => setStatementAmount(event.target.value)}
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs font-bold"
                      placeholder="0.00"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'المرجع' : 'Reference'}
                    <input
                      value={statementDraft.reference}
                      onChange={(event) =>
                        setStatementDraft({ ...statementDraft, reference: event.target.value })
                      }
                      placeholder={isRtl ? 'رقم المرجع / الشيك' : 'Ref / Cheque #'}
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-normal"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-600">
                    {isRtl ? 'البيان' : 'Description'}
                    <input
                      value={statementDraft.description}
                      onChange={(event) =>
                        setStatementDraft({ ...statementDraft, description: event.target.value })
                      }
                      placeholder={isRtl ? 'وصف الحركة البنكية' : 'Narration / Particulars'}
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-normal"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {onCreateCashbookEntry ? (
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={postToLedger}
                        onChange={(e) => setPostToLedger(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                      <span>
                        {isRtl
                          ? 'ترحيل تلقائياً إلى حساب الأستاذ / المدفوعات والمقبوضات'
                          : 'Also post directly to Ledger / Payment & Receipts'}
                      </span>
                    </label>
                  ) : (
                    <span />
                  )}
                  <button
                    disabled={busy || !selectedAccountId || !(Number(statementAmount) > 0)}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {isRtl ? 'حفظ الحركة' : 'Post Line'}
                  </button>
                </div>
              </form>
            )}

            {/* Standard Bank Ledger Table (Debit | Credit | Running Balance) */}
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    {activeAccount.name}
                    {activeAccount.bankName ? ` · ${activeAccount.bankName}` : ''}
                  </h2>
                  {activeAccount.accountNumber && (
                    <p className="font-mono text-[11px] text-slate-500">
                      {isRtl ? 'رقم الحساب:' : 'A/C:'} {activeAccount.accountNumber}
                    </p>
                  )}
                </div>
                <p className="text-xs font-medium text-slate-500">
                  {statementPeriodData.visibleRows.length} / {statementPeriodData.periodCount}{' '}
                  {isRtl ? 'حركة في الفترة' : 'entries in period'}
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className={`w-full min-w-[860px] text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                  <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr className="border-b border-slate-200">
                      <th className="px-4 py-2.5">{isRtl ? 'التاريخ' : 'Date'}</th>
                      <th className="px-4 py-2.5">{isRtl ? 'المرجع' : 'Reference'}</th>
                      <th className="px-4 py-2.5">{isRtl ? 'البيان' : 'Description'}</th>
                      <th className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                        {isRtl ? 'مدين / سحب' : 'Debit (-)'}
                      </th>
                      <th className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                        {isRtl ? 'دائن / إيداع' : 'Credit (+)'}
                      </th>
                      <th className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                        {isRtl ? 'الرصيد' : 'Balance'}
                      </th>
                      <th className="px-4 py-2.5 text-end">{isRtl ? 'إجراء' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stmtChronological && (stmtDateFrom || selectedAccountOpening) && (
                      <tr className="bg-slate-50/80 font-semibold text-slate-700">
                        <td className="px-4 py-2 font-mono text-[11px] text-slate-500">
                          {stmtDateFrom || selectedAccountOpening?.entryDate || '—'}
                        </td>
                        <td className="px-4 py-2 text-[11px] text-slate-400">B/F</td>
                        <td className="px-4 py-2" colSpan={3}>
                          {isRtl ? 'الرصيد الافتتاحي المرحّل' : 'Opening Balance Brought Forward'}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-2 font-mono font-bold tabular-nums ${
                            isRtl ? 'text-left' : 'text-right'
                          }`}
                        >
                          {formatMoney(statementPeriodData.openingBalance)}
                        </td>
                        <td></td>
                      </tr>
                    )}

                    {statementPeriodData.visibleRows.map(({ entry, runningBalance }) => (
                      <tr key={entry.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">
                          {entry.transactionDate}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700">
                          {entry.reference || '—'}
                        </td>
                        <td className="max-w-[260px] truncate px-4 py-2.5 text-slate-700">
                          {entry.description || '—'}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-2.5 font-mono font-semibold tabular-nums ${
                            isRtl ? 'text-left' : 'text-right'
                          } ${entry.direction === 'OUT' ? 'text-rose-700' : 'text-slate-300'}`}
                        >
                          {entry.direction === 'OUT' ? formatMoney(entry.amount) : '—'}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-2.5 font-mono font-semibold tabular-nums ${
                            isRtl ? 'text-left' : 'text-right'
                          } ${entry.direction === 'IN' ? 'text-emerald-700' : 'text-slate-300'}`}
                        >
                          {entry.direction === 'IN' ? formatMoney(entry.amount) : '—'}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-2.5 font-mono font-bold text-slate-900 tabular-nums ${
                            isRtl ? 'text-left' : 'text-right'
                          }`}
                        >
                          {formatMoney(runningBalance)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-end">
                          {canManage && (
                            <div className="inline-flex items-center justify-end gap-1">
                              {confirmDeleteStatementId === entry.id ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setConfirmDeleteStatementId(null);
                                      void deleteStatementEntry(entry);
                                    }}
                                    className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-red-700 disabled:opacity-50"
                                  >
                                    {isRtl ? 'تأكيد' : 'Confirm'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteStatementId(null)}
                                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
                                  >
                                    {isRtl ? 'إلغاء' : 'Cancel'}
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setConfirmDeleteStatementId(entry.id)}
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                                  aria-label={isRtl ? 'حذف الحركة' : 'Delete statement transaction'}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}

                    {!stmtChronological && (stmtDateFrom || selectedAccountOpening) && (
                      <tr className="bg-slate-50/80 font-semibold text-slate-700">
                        <td className="px-4 py-2 font-mono text-[11px] text-slate-500">
                          {stmtDateFrom || selectedAccountOpening?.entryDate || '—'}
                        </td>
                        <td className="px-4 py-2 text-[11px] text-slate-400">B/F</td>
                        <td className="px-4 py-2" colSpan={3}>
                          {isRtl ? 'الرصيد الافتتاحي المرحّل' : 'Opening Balance Brought Forward'}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-2 font-mono font-bold tabular-nums ${
                            isRtl ? 'text-left' : 'text-right'
                          }`}
                        >
                          {formatMoney(statementPeriodData.openingBalance)}
                        </td>
                        <td></td>
                      </tr>
                    )}

                    {statementPeriodData.visibleRows.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                          {filteredStatements.length === 0
                            ? isRtl
                              ? 'لا توجد حركات كشف لهذا الحساب. أضف يدوياً أو استورد ملف CSV/Excel.'
                              : 'No statement transactions for this account. Click Add Line or import a CSV/Excel statement.'
                            : isRtl
                              ? 'لا توجد حركات تطابق معايير البحث أو الفترة.'
                              : 'No statement entries match the selected period or filter.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {statementPeriodData.periodCount > 0 && (
                    <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-800">
                      <tr>
                        <td className="px-4 py-2.5" colSpan={3}>
                          {isRtl ? 'إجماليات الفترة والرصيد الختامي (C/F)' : 'Period Totals & Closing Balance (C/F)'}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-2.5 font-mono font-bold text-rose-700 tabular-nums ${
                            isRtl ? 'text-left' : 'text-right'
                          }`}
                        >
                          {formatMoney(statementPeriodData.periodDebits)}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-2.5 font-mono font-bold text-emerald-700 tabular-nums ${
                            isRtl ? 'text-left' : 'text-right'
                          }`}
                        >
                          {formatMoney(statementPeriodData.periodCredits)}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-2.5 font-mono font-extrabold text-blue-800 tabular-nums ${
                            isRtl ? 'text-left' : 'text-right'
                          }`}
                        >
                          {formatMoney(statementPeriodData.closingBalance)}
                        </td>
                        <td></td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Add Terminal Transaction Modal (Choose Pending Slip or Custom Amount + Bank Charge) */}
      {terminalTxModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-700 text-white">
                  <CreditCard className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">
                    {isRtl ? 'إضافة حركة جهاز دفع إلى كشف الحساب' : 'Add Terminal Transaction to Statement'}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {isRtl
                      ? 'اختر من الإيصالات المعلقة أو أدخل مبلغاً مخصصاً مع رسوم البنك.'
                      : 'Choose a pending daily machine slip or enter a custom amount with Bank Charge.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTerminalTxModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitTerminalTransaction} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              {/* Pending Slips Picker */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    {isRtl ? 'مصدر الحركة' : 'Select Pending Machine Slip or Custom'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPendingSlipId('custom');
                      setTerminalTxAmount('');
                      setTerminalTxReference('');
                    }}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                      selectedPendingSlipId === 'custom'
                        ? 'bg-blue-700 text-white'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {isRtl ? 'مبلغ مخصص (Custom)' : 'Custom Amount'}
                  </button>
                </div>

                {pendingTerminalSlips.length > 0 ? (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 rtl:right-2.5 rtl:left-auto" />
                      <input
                        type="text"
                        value={pendingSlipSearch}
                        onChange={(e) => setPendingSlipSearch(e.target.value)}
                        placeholder={
                          isRtl
                            ? 'بحث في الإيصالات المعلقة (التاريخ، الجهاز، المرجع، المبلغ)...'
                            : 'Search pending slips (date, terminal, ref, amount)...'
                        }
                        className="h-8 w-full rounded-xl border border-slate-200 bg-slate-50 pr-3 pl-8 text-xs focus:border-blue-500 focus:bg-white focus:outline-none rtl:pr-8 rtl:pl-3"
                      />
                    </div>
                    {(() => {
                      const q = pendingSlipSearch.trim().toLocaleLowerCase();
                      const filteredSlips = q
                        ? pendingTerminalSlips.filter((slip) =>
                            `${slip.settlementDate} ${slip.terminalName} ${slip.bankAccountName} ${slip.reference} ${slip.grossAmount.toFixed(2)}`
                              .toLocaleLowerCase()
                              .includes(q)
                          )
                        : pendingTerminalSlips;
                      return filteredSlips.length > 0 ? (
                        <div className="max-h-44 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                          {filteredSlips.map((slip) => {
                            const active = selectedPendingSlipId === slip.id;
                            return (
                              <button
                                key={slip.id}
                                type="button"
                                onClick={() => {
                                  setSelectedPendingSlipId(slip.id);
                                  setTerminalTxAmount(slip.grossAmount.toFixed(2));
                                  if (slip.bankAccountId) setTerminalTxBankAccountId(slip.bankAccountId);
                                  setTerminalTxReference(slip.reference || '');
                                  setTerminalTxNotes(slip.notes || '');
                                }}
                                className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs transition rtl:text-right ${
                                  active ? 'bg-blue-50/90' : 'bg-white hover:bg-slate-50'
                                }`}
                              >
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-900">
                                    <span className="font-mono text-slate-500">{slip.settlementDate}</span> ·{' '}
                                    {slip.terminalName || 'POS Terminal'}
                                    {slip.reference ? ` · #${slip.reference}` : ''}
                                  </p>
                                  <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                                    {[
                                      slip.madaAmount > 0 ? `Mada ${slip.madaAmount.toFixed(2)}` : '',
                                      slip.visaAmount > 0 ? `Visa ${slip.visaAmount.toFixed(2)}` : '',
                                      slip.mastercardAmount > 0 ? `MC ${slip.mastercardAmount.toFixed(2)}` : '',
                                      slip.otherAmount > 0 ? `GCC ${slip.otherAmount.toFixed(2)}` : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <span className="font-mono text-xs font-extrabold text-emerald-700">
                                    {formatMoney(slip.grossAmount)}
                                  </span>
                                  {active && <Check className="h-4 w-4 text-blue-700" />}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-3 text-center text-xs text-slate-500">
                          {isRtl ? 'لا توجد إيصالات معلقة مطابقة للبحث.' : 'No pending slips match your search.'}
                        </p>
                      );
                    })()}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-500">
                    {isRtl
                      ? 'لا توجد إيصالات أجهزة معلقة؛ يمكنك إدخال مبلغ مخصص أدناه.'
                      : 'No pending terminal slips found. Enter a custom amount below.'}
                  </p>
                )}
              </div>

              {/* Amount, Bank Charge, Account, Date */}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  {isRtl ? 'تاريخ الإيداع بالبنك' : 'Credited Date'}
                  <AppDateInput
                    required
                    value={terminalTxDate}
                    onChange={setTerminalTxDate}
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs font-normal"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  {isRtl ? 'الحساب البنكي' : 'Bank Account'}
                  <select
                    required
                    value={terminalTxBankAccountId || ''}
                    onChange={(e) => setTerminalTxBankAccountId(Number(e.target.value))}
                    className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
                  >
                    <option value="">{isRtl ? 'اختر الحساب...' : 'Select bank account...'}</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  {isRtl ? 'المبلغ (دائن +)' : 'Amount (Credit +)'}
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={terminalTxAmount}
                    onChange={(e) => setTerminalTxAmount(e.target.value)}
                    placeholder="0.00"
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs font-bold text-emerald-700"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  {isRtl ? 'رسوم البنك (مدين -)' : 'Bank Charge (Debit -)'}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={terminalTxBankCharge}
                    onChange={(e) => setTerminalTxBankCharge(e.target.value)}
                    placeholder="0.00"
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs font-bold text-rose-700"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  {isRtl ? 'المرجع / رقم الإيصال' : 'Reference / Slip #'}
                  <input
                    type="text"
                    value={terminalTxReference}
                    onChange={(e) => setTerminalTxReference(e.target.value)}
                    placeholder={isRtl ? 'اختياري' : 'Optional ref'}
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs font-normal"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  {isRtl ? 'ملاحظات' : 'Notes'}
                  <input
                    type="text"
                    value={terminalTxNotes}
                    onChange={(e) => setTerminalTxNotes(e.target.value)}
                    placeholder={isRtl ? 'اختياري' : 'Optional notes'}
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs font-normal"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <span>
                    {isRtl ? 'دائن:' : 'Credit:'}{' '}
                    <strong className="font-mono text-emerald-700">
                      +{formatMoney(Number(terminalTxAmount || 0))}
                    </strong>
                  </span>
                  <span>
                    {isRtl ? 'مدين (رسوم):' : 'Debit (Charge):'}{' '}
                    <strong className="font-mono text-rose-700">
                      -{formatMoney(Number(terminalTxBankCharge || 0))}
                    </strong>
                  </span>
                  <span>
                    {isRtl ? 'الصافي:' : 'Net:'}{' '}
                    <strong className="font-mono text-slate-900">
                      {formatMoney(Number(terminalTxAmount || 0) - Number(terminalTxBankCharge || 0))}
                    </strong>
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setTerminalTxModalOpen(false)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={busy || !(Number(terminalTxAmount) > 0)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{isRtl ? 'إضافة إلى كشف الحساب' : 'Credit to Bank Statement'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
