import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  Coins,
  FileSpreadsheet,
  FolderTree,
  Landmark,
  Layers,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  BankAccount,
  CashbookEntry,
  CashbookOpeningBalance,
  ChartAccount,
  ChartAccountType,
  CreateChartAccountInput,
  Customer,
  LedgerOpeningBalance,
  Product,
  PurchaseEntry,
  PurchaseReturnVoucher,
  Sale,
  SalesReturnVoucher,
  StoreSettings,
  Vendor,
} from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { getCashbookAccountImpacts, getPaymentAccountKind } from '../utils/cashbookAccounting';
import { toLocalDateKey } from '../utils/dateFilters';
import { getSaleAppliedPayment } from '../utils/saleBalances';
import { dateKeyFor } from './reports/reportCalculations';
import { buildFinancialStatements } from './reports/financialStatements';

interface AccountsHubViewProps {
  section: 'overview' | 'chart';
  chartAccounts: ChartAccount[];
  bankAccounts: BankAccount[];
  customers: Customer[];
  vendors: Vendor[];
  products: Product[];
  sales: Sale[];
  returnVouchers: SalesReturnVoucher[];
  purchases: PurchaseEntry[];
  purchaseReturnVouchers: PurchaseReturnVoucher[];
  cashbookEntries: CashbookEntry[];
  cashbookOpeningBalance: CashbookOpeningBalance | null;
  ledgerOpeningBalances: LedgerOpeningBalance[];
  settings: StoreSettings;
  canManage: boolean;
  onRefreshChart: () => Promise<void>;
  onNavigate: (target: {
    tab: 'accounts' | 'banking' | 'customers' | 'vendors' | 'reports';
    subtab?: 'overview' | 'chart-of-accounts' | 'ledger' | 'opening-balance';
    openCashbook?: boolean;
  }) => void;
}

const SUB_TYPES_BY_TYPE: Record<ChartAccountType, string[]> = {
  ASSET: ['Cash & Bank', 'Current Asset', 'Fixed Asset', 'Other Asset'],
  LIABILITY: ['Current Liability', 'Long-Term Liability', 'Tax & Duties'],
  EQUITY: ['Equity', 'Retained Earnings', 'Owner Drawing'],
  INCOME: ['Operating Revenue', 'Other Income', 'Contra Revenue'],
  EXPENSE: ['Direct Cost', 'Operating Expense', 'Financial Expense', 'Admin Expense'],
};

const TYPE_META: Record<
  ChartAccountType,
  { label: string; labelAr: string; badgeClass: string; prefix: string }
> = {
  ASSET: {
    label: 'Asset',
    labelAr: 'أصول',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    prefix: '1',
  },
  LIABILITY: {
    label: 'Liability',
    labelAr: 'التزامات',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    prefix: '2',
  },
  EQUITY: {
    label: 'Equity',
    labelAr: 'حقوق ملكية',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
    prefix: '3',
  },
  INCOME: {
    label: 'Income',
    labelAr: 'إيرادات',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    prefix: '4',
  },
  EXPENSE: {
    label: 'Expense',
    labelAr: 'مصروفات',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    prefix: '6',
  },
};

export const AccountsHubView: React.FC<AccountsHubViewProps> = ({
  section,
  chartAccounts,
  bankAccounts,
  customers,
  vendors,
  products,
  sales,
  returnVouchers,
  purchases,
  purchaseReturnVouchers,
  cashbookEntries,
  cashbookOpeningBalance,
  ledgerOpeningBalances,
  settings,
  canManage,
  onRefreshChart,
  onNavigate,
}) => {
  const { isRtl } = useLanguage();
  const currency = isRtl ? 'ر.س' : settings.currencySymbol || 'SAR';
  const bankAccountNames = useMemo(() => bankAccounts.map((b) => b.name), [bankAccounts]);

  const [typeFilter, setTypeFilter] = useState<'ALL' | ChartAccountType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [draft, setDraft] = useState<CreateChartAccountInput>({
    code: '',
    name: '',
    nameAr: '',
    accountType: 'EXPENSE',
    subType: 'Operating Expense',
    parentId: null,
    normalBalance: 'DEBIT',
    description: '',
    isActive: true,
  });

  const formatMoney = (val: number) =>
    `${val < 0 ? '-' : ''}${currency} ${Math.abs(Number(val || 0)).toFixed(2)}`;

  const suggestNextCode = (accountType: ChartAccountType) => {
    const prefix = TYPE_META[accountType].prefix;
    const numericCodes = chartAccounts
      .map((a) => Number(a.code))
      .filter((n) => Number.isFinite(n) && String(n).startsWith(prefix));
    if (numericCodes.length === 0) return `${prefix}010`;
    return String(Math.max(...numericCodes) + 10);
  };

  // Live financial summary & per-account balances (using the exact same engine as Balance Sheet)
  const financialSnapshot = useMemo(() => {
    const todayKey = toLocalDateKey(new Date());
    const completedSales = sales.filter((s) => s.status === 'COMPLETED');
    const bundle = buildFinancialStatements({
      sales,
      returnVouchers,
      purchases,
      completedSales,
      filteredReturns: returnVouchers,
      filteredPurchases: purchases,
      filteredCashbookEntries: cashbookEntries,
      customers,
      vendors,
      products,
      cashbookEntries,
      cashbookOpeningBalance,
      ledgerOpeningBalances,
      bankAccountNames,
      asOfDate: todayKey,
    });

    const bs = bundle.balanceSheet;
    const findLine = (lines: typeof bs.assets, label: string) =>
      lines.find((l) => l.label === label)?.amount ?? 0;

    const cashInHand =
      findLine(bs.assets, 'Cash in Hand') - findLine(bs.liabilities, 'Cash Overdraft');
    const bankBalance =
      findLine(bs.assets, 'Bank & Card Accounts') - findLine(bs.liabilities, 'Bank Overdraft');
    const receivables = findLine(bs.assets, 'Accounts Receivable (Customers)');
    const inventoryValue = findLine(bs.assets, 'Closing Inventory (at Cost)');
    const payables = findLine(bs.liabilities, 'Accounts Payable (Vendors)');
    const totalTax =
      findLine(bs.liabilities, 'Net VAT Payable') - findLine(bs.assets, 'Input VAT Receivable');

    const totalAssets = bs.totalAssets;
    const totalLiabilities = bs.totalLiabilities;
    const netEquity = bs.totalEquity;

    const ownerCapital = findLine(bs.equity, 'Opening Capital & Retained Earnings');
    const retainedEarnings = netEquity - ownerCapital;

    const totalSales = completedSales.reduce((s, x) => s + x.total, 0);
    const totalSalesReturns = returnVouchers.reduce((s, v) => s + v.refundAmount, 0);
    const totalPurchases = purchases.reduce((s, p) => s + p.total, 0);
    const totalPurchaseReturns = purchaseReturnVouchers.reduce((s, v) => s + v.total, 0);

    return {
      cashInHand,
      bankBalance,
      receivables,
      inventoryValue,
      payables,
      totalTax,
      totalAssets,
      totalLiabilities,
      netEquity,
      ownerCapital,
      retainedEarnings,
      totalSales,
      totalSalesReturns,
      cogs: Math.max(0, totalPurchases - totalPurchaseReturns),
    };
  }, [
    bankAccountNames,
    cashbookEntries,
    cashbookOpeningBalance,
    customers,
    ledgerOpeningBalances,
    products,
    purchaseReturnVouchers,
    purchases,
    returnVouchers,
    sales,
    vendors,
  ]);

  const getAccountLiveBalance = (account: ChartAccount): number => {
    const normName = account.name.trim().toLocaleLowerCase();
    if (account.code === '1010' || normName === 'cash in hand') return financialSnapshot.cashInHand;
    if (account.code === '1020' || normName === 'bank accounts') return financialSnapshot.bankBalance;
    if (account.code === '1100' || normName === 'accounts receivable') return financialSnapshot.receivables;
    if (account.code === '1200' || normName === 'inventory') return financialSnapshot.inventoryValue;
    if (account.code === '2010' || normName === 'accounts payable') return financialSnapshot.payables;
    if (account.code === '2100' || normName.includes('vat')) return financialSnapshot.totalTax;
    if (account.code === '3010' || normName === 'owner capital') return financialSnapshot.ownerCapital;
    if (account.code === '3020' || normName === 'retained earnings') return financialSnapshot.retainedEarnings;
    if (account.code === '4010' || normName === 'sales revenue') return financialSnapshot.totalSales;
    if (account.code === '4020' || normName === 'sales returns') return financialSnapshot.totalSalesReturns;
    if (account.code === '5010' || normName === 'cost of goods sold') return financialSnapshot.cogs;

    // Match cashbook entries posted to this ledger head
    return cashbookEntries.reduce((sum, e) => {
      const target = (e.accountName || e.category || '').trim().toLocaleLowerCase();
      if (target !== normName && target !== account.code.toLocaleLowerCase()) return sum;
      if (account.normalBalance === 'DEBIT') {
        return sum + (e.direction === 'OUT' ? e.amount : -e.amount);
      }
      return sum + (e.direction === 'IN' ? e.amount : -e.amount);
    }, 0);
  };

  const chartWithBalances = useMemo(
    () =>
      chartAccounts.map((account) => ({
        account,
        balance: getAccountLiveBalance(account),
      })),
    [chartAccounts, cashbookEntries, financialSnapshot]
  );

  const filteredChartRows = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase();
    return chartWithBalances.filter(({ account }) => {
      if (!showInactive && !account.isActive) return false;
      if (typeFilter !== 'ALL' && account.accountType !== typeFilter) return false;
      if (q) {
        const hay = `${account.code} ${account.name} ${account.nameAr} ${account.subType} ${account.description}`.toLocaleLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [chartWithBalances, searchQuery, showInactive, typeFilter]);

  const typeTotals = useMemo(() => {
    const totals: Record<ChartAccountType, { count: number; balance: number }> = {
      ASSET: { count: 0, balance: 0 },
      LIABILITY: { count: 0, balance: 0 },
      EQUITY: { count: 0, balance: 0 },
      INCOME: { count: 0, balance: 0 },
      EXPENSE: { count: 0, balance: 0 },
    };
    for (const { account, balance } of chartWithBalances) {
      if (!account.isActive) continue;
      totals[account.accountType].count += 1;
      totals[account.accountType].balance += balance;
    }
    return totals;
  }, [chartWithBalances]);

  const openCreateForm = () => {
    setEditingId(null);
    setDraft({
      code: suggestNextCode('EXPENSE'),
      name: '',
      nameAr: '',
      accountType: 'EXPENSE',
      subType: SUB_TYPES_BY_TYPE.EXPENSE[0],
      parentId: null,
      normalBalance: 'DEBIT',
      description: '',
      isActive: true,
    });
    setFormOpen(true);
    setError(null);
    setNotice(null);
  };

  const openEditForm = (account: ChartAccount) => {
    setEditingId(account.id);
    setDraft({
      code: account.code,
      name: account.name,
      nameAr: account.nameAr,
      accountType: account.accountType,
      subType: account.subType || SUB_TYPES_BY_TYPE[account.accountType][0],
      parentId: account.parentId,
      normalBalance: account.normalBalance,
      description: account.description,
      isActive: account.isActive,
    });
    setFormOpen(true);
    setError(null);
    setNotice(null);
  };

  const handleSaveAccount = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const url = editingId ? `/api/accounts/chart/${editingId}` : '/api/accounts/chart';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to save account.');
      await onRefreshChart();
      setFormOpen(false);
      setEditingId(null);
      setNotice(
        isRtl
          ? 'تم حفظ الحساب في دليل الحسابات.'
          : editingId
            ? 'Account updated in Chart of Accounts.'
            : 'Account added to Chart of Accounts.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save account.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (account: ChartAccount) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/accounts/chart/${account.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: account.code,
          name: account.name,
          nameAr: account.nameAr,
          accountType: account.accountType,
          subType: account.subType,
          parentId: account.parentId,
          normalBalance: account.normalBalance,
          description: account.description,
          isActive: !account.isActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to update account status.');
      await onRefreshChart();
      setNotice(
        account.isActive
          ? isRtl
            ? 'تم تعطيل الحساب.'
            : 'Account deactivated.'
          : isRtl
            ? 'تم تفعيل الحساب.'
            : 'Account activated.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update account.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (account: ChartAccount) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/accounts/chart/${account.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to delete account.');
      setConfirmDeleteId(null);
      await onRefreshChart();
      setNotice(isRtl ? 'تم حذف الحساب.' : 'Account deleted from Chart of Accounts.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete account.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportChartExcel = () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(
      filteredChartRows.map(({ account, balance }) => ({
        Code: account.code,
        Name: account.name,
        'Arabic Name': account.nameAr,
        Type: account.accountType,
        'Sub-Type': account.subType,
        'Normal Balance': account.normalBalance,
        Balance: Number(balance.toFixed(2)),
        Status: account.isActive ? 'Active' : 'Inactive',
        Description: account.description,
      }))
    );
    XLSX.utils.book_append_sheet(wb, ws, 'Chart of Accounts');
    XLSX.writeFile(wb, `chart-of-accounts-${toLocalDateKey(new Date())}.xlsx`);
  };

  const recentCashbook = useMemo(
    () =>
      [...cashbookEntries]
        .sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.id - a.id)
        .slice(0, 8),
    [cashbookEntries]
  );

  if (section === 'overview') {
    return (
      <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-extrabold text-slate-900">
              {isRtl ? 'مركز الحسابات والمالية' : 'Accounts & Finance Overview'}
            </h1>
            <p className="text-xs text-slate-500">
              {isRtl
                ? 'ملخص الأصول والالتزامات ودليل الحسابات وحركة الصندوق والبنك.'
                : 'Live summary of assets, liabilities, equity, chart of accounts, and recent ledger activity.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate({ tab: 'accounts', openCashbook: true })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-800"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>{isRtl ? 'المدفوعات والمقبوضات' : 'Payment & Receipts'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ tab: 'accounts', subtab: 'chart-of-accounts' })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <FolderTree className="h-3.5 w-3.5" />
              <span>{isRtl ? 'دليل الحسابات' : 'Chart of Accounts'}</span>
            </button>
          </div>
        </div>

        {/* 5-Card Executive KPI Strip */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-[11px] font-semibold text-slate-500">
              {isRtl ? 'إجمالي الأصول' : 'Total Assets'}
            </p>
            <p className="mt-1 font-mono text-lg font-extrabold text-blue-700">
              {formatMoney(financialSnapshot.totalAssets)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {isRtl ? 'النقد + البنك + الذمم + المخزون' : 'Cash + Bank + AR + Stock'}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-[11px] font-semibold text-slate-500">
              {isRtl ? 'إجمالي الالتزامات' : 'Total Liabilities'}
            </p>
            <p className="mt-1 font-mono text-lg font-extrabold text-amber-700">
              {formatMoney(financialSnapshot.totalLiabilities)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {isRtl ? 'ذمم الموردين + الضريبة' : 'Payables + VAT Payable'}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-[11px] font-semibold text-slate-500">
              {isRtl ? 'صافي حقوق الملكية' : 'Net Equity'}
            </p>
            <p className="mt-1 font-mono text-lg font-extrabold text-violet-700">
              {formatMoney(financialSnapshot.netEquity)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {isRtl ? 'الأصول − الالتزامات' : 'Assets − Liabilities'}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-[11px] font-semibold text-slate-500">
              {isRtl ? 'السيولة (نقد + بنك)' : 'Cash & Bank Liquidity'}
            </p>
            <p className="mt-1 font-mono text-lg font-extrabold text-emerald-700">
              {formatMoney(financialSnapshot.cashInHand + financialSnapshot.bankBalance)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {isRtl ? 'صندوق:' : 'Cash:'} {formatMoney(financialSnapshot.cashInHand)}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-[11px] font-semibold text-slate-500">
              {isRtl ? 'العملاء / الموردون' : 'AR vs AP'}
            </p>
            <p className="mt-1 font-mono text-sm font-bold text-slate-900">
              AR: <span className="text-emerald-700">{formatMoney(financialSnapshot.receivables)}</span>
            </p>
            <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
              AP: <span className="text-rose-700">{formatMoney(financialSnapshot.payables)}</span>
            </p>
          </div>
        </section>

        {/* Quick Navigation Modules */}
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              title: isRtl ? 'دليل الحسابات' : 'Chart of Accounts',
              desc: isRtl
                ? `${chartAccounts.length} حساب نشط ومهيكل حسب الأصول والالتزامات والإيرادات والمصروفات.`
                : `${chartAccounts.length} structured accounts across Assets, Liabilities, Equity, Income & Expenses.`,
              icon: FolderTree,
              color: 'bg-blue-50 text-blue-700',
              onClick: () => onNavigate({ tab: 'accounts', subtab: 'chart-of-accounts' }),
            },
            {
              title: isRtl ? 'دفتر الأستاذ (Ledger)' : 'General & Party Ledger',
              desc: isRtl
                ? 'استعراض كشوفات حساب النقد والبنك والعملاء والموردين.'
                : 'Inspect full transaction history and running balances for Cash, Bank, Customers & Vendors.',
              icon: BookOpen,
              color: 'bg-indigo-50 text-indigo-700',
              onClick: () => onNavigate({ tab: 'accounts', subtab: 'ledger' }),
            },
            {
              title: isRtl ? 'الرصيد الافتتاحي' : 'Opening Balances',
              desc: isRtl
                ? 'تعيين الأرصدة الافتتاحية للصندوق والبنوك والعملاء والموردين.'
                : 'Configure opening balances for Cash, Bank accounts, Customers, and Vendors.',
              icon: Coins,
              color: 'bg-amber-50 text-amber-700',
              onClick: () => onNavigate({ tab: 'accounts', subtab: 'opening-balance' }),
            },
            {
              title: isRtl ? 'العملاء والذمم المدينة' : 'Customers (Receivables)',
              desc: isRtl
                ? `${customers.length} عميل مسجل · إجمالي الذمم ${formatMoney(financialSnapshot.receivables)}`
                : `${customers.length} customers · Outstanding receivables ${formatMoney(financialSnapshot.receivables)}`,
              icon: Users,
              color: 'bg-emerald-50 text-emerald-700',
              onClick: () => onNavigate({ tab: 'customers' }),
            },
            {
              title: isRtl ? 'الموردون والذمم الدائنة' : 'Vendors (Payables)',
              desc: isRtl
                ? `${vendors.length} مورد مسجل · إجمالي المستحقات ${formatMoney(financialSnapshot.payables)}`
                : `${vendors.length} vendors · Outstanding payables ${formatMoney(financialSnapshot.payables)}`,
              icon: Layers,
              color: 'bg-rose-50 text-rose-700',
              onClick: () => onNavigate({ tab: 'vendors' }),
            },
            {
              title: isRtl ? 'الخدمات المصرفية والتسوية' : 'Banking & Reconciliation',
              desc: isRtl
                ? `${bankAccounts.length} حساب بنكي · رصيد البنك ${formatMoney(financialSnapshot.bankBalance)}`
                : `${bankAccounts.length} bank accounts · Book balance ${formatMoney(financialSnapshot.bankBalance)}`,
              icon: Landmark,
              color: 'bg-cyan-50 text-cyan-700',
              onClick: () => onNavigate({ tab: 'banking' }),
            },
          ].map((card) => (
            <button
              key={card.title}
              type="button"
              onClick={card.onClick}
              className="flex items-start gap-3.5 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-blue-300 hover:shadow-md rtl:text-right"
            >
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${card.color}`}>
                <card.icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">{card.title}</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{card.desc}</p>
              </div>
            </button>
          ))}
        </section>

        {/* Account Groups & Recent Cashbook Activity */}
        <div className="grid gap-5 lg:grid-cols-3">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
              <TrendingUp className="h-4 w-4 text-blue-600" />
              <span>{isRtl ? 'ملخص مجموعات الحسابات' : 'Chart Group Summary'}</span>
            </h2>
            <div className="space-y-2.5">
              {(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as ChartAccountType[]).map(
                (type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      setTypeFilter(type);
                      onNavigate({ tab: 'accounts', subtab: 'chart-of-accounts' });
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-xs transition hover:border-blue-200 hover:bg-blue-50/40"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${TYPE_META[type].badgeClass}`}
                      >
                        {isRtl ? TYPE_META[type].labelAr : TYPE_META[type].label}
                      </span>
                      <span className="text-slate-500">({typeTotals[type].count})</span>
                    </div>
                    <span className="font-mono font-bold text-slate-800">
                      {formatMoney(typeTotals[type].balance)}
                    </span>
                  </button>
                )
              )}
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h2 className="text-sm font-bold text-slate-900">
                {isRtl ? 'أحدث حركات المدفوعات والمقبوضات' : 'Recent Payment & Receipt Vouchers'}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate({ tab: 'accounts', openCashbook: true })}
                className="text-xs font-bold text-blue-700 hover:underline"
              >
                {isRtl ? 'عرض الكل' : 'Open Cashbook'}
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className={`w-full text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase text-slate-500">
                  <tr className="border-b border-slate-200">
                    <th className="px-4 py-2">{isRtl ? 'التاريخ' : 'Date'}</th>
                    <th className="px-4 py-2">{isRtl ? 'الحساب' : 'Account'}</th>
                    <th className="px-4 py-2">{isRtl ? 'البيان' : 'Description'}</th>
                    <th className="px-4 py-2">{isRtl ? 'النوع' : 'Type'}</th>
                    <th className={`px-4 py-2 ${isRtl ? 'text-left' : 'text-right'}`}>
                      {isRtl ? 'المبلغ' : 'Amount'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentCashbook.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-2 font-mono text-slate-600">
                        {entry.entryDate}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 font-semibold text-slate-800">
                        {entry.accountName || entry.category}
                      </td>
                      <td className="max-w-[220px] truncate px-4 py-2 text-slate-600">
                        {entry.description || entry.reference || '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            entry.direction === 'IN'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {entry.direction === 'IN' ? (
                            <ArrowDownLeft className="h-3 w-3" />
                          ) : (
                            <ArrowUpRight className="h-3 w-3" />
                          )}
                          {entry.direction === 'IN'
                            ? isRtl
                              ? 'قبض'
                              : 'Receipt'
                            : isRtl
                              ? 'صرف'
                              : 'Payment'}
                        </span>
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-2 font-mono font-bold tabular-nums ${
                          isRtl ? 'text-left' : 'text-right'
                        } ${entry.direction === 'IN' ? 'text-emerald-700' : 'text-rose-700'}`}
                      >
                        {formatMoney(entry.amount)}
                      </td>
                    </tr>
                  ))}
                  {recentCashbook.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                        {isRtl ? 'لا توجد حركات نقدية بعد.' : 'No payment or receipt vouchers recorded yet.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    );
  }

  /* CHART OF ACCOUNTS & MANAGE ACCOUNTS */
  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900">
            {isRtl ? 'دليل الحسابات وإدارة الحسابات' : 'Chart of Accounts & Manage Accounts'}
          </h1>
          <p className="text-xs text-slate-500">
            {isRtl
              ? 'إضافة وتعديل وتفعيل الحسابات المالية مع عرض الأرصدة الحية.'
              : 'Create, edit, organize, and activate financial accounts with live system balances.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportChartExcel}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Excel</span>
          </button>
          {canManage && (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isRtl ? 'حساب جديد' : 'New Account'}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {/* Account Type Filter Pills with Totals */}
      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <button
          type="button"
          onClick={() => setTypeFilter('ALL')}
          className={`rounded-xl border px-3 py-2.5 text-left transition rtl:text-right ${
            typeFilter === 'ALL'
              ? 'border-blue-600 bg-blue-50/70 shadow-sm'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <p className="text-[11px] font-semibold text-slate-500">{isRtl ? 'كل الحسابات' : 'All Accounts'}</p>
          <p className="mt-0.5 font-mono text-sm font-extrabold text-slate-900">
            {chartAccounts.filter((a) => showInactive || a.isActive).length}
          </p>
        </button>
        {(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as ChartAccountType[]).map((type) => (
          <button
            key={type}
            type="button"
            onClick={() => setTypeFilter(type)}
            className={`rounded-xl border px-3 py-2.5 text-left transition rtl:text-right ${
              typeFilter === type
                ? 'border-blue-600 bg-blue-50/70 shadow-sm'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] font-semibold text-slate-500">
              {isRtl ? TYPE_META[type].labelAr : TYPE_META[type].label} ({typeTotals[type].count})
            </p>
            <p className="mt-0.5 truncate font-mono text-xs font-extrabold text-slate-900">
              {formatMoney(typeTotals[type].balance)}
            </p>
          </button>
        ))}
      </section>

      {/* Add / Edit Account Form */}
      {canManage && formOpen && (
        <form
          onSubmit={handleSaveAccount}
          className="space-y-3 rounded-2xl border border-blue-200 bg-blue-50/30 p-4 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              {editingId
                ? isRtl
                  ? 'تعديل الحساب'
                  : 'Edit Account'
                : isRtl
                  ? 'إضافة حساب جديد'
                  : 'Create New Account'}
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              {isRtl ? 'رمز الحساب' : 'Account Code'}
              <input
                required
                value={draft.code}
                onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                placeholder="e.g. 6050"
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs font-bold"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              {isRtl ? 'اسم الحساب (EN)' : 'Account Name'}
              <input
                required
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="e.g. Marketing Expense"
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              {isRtl ? 'الاسم بالعربية' : 'Arabic Name'}
              <input
                value={draft.nameAr}
                onChange={(e) => setDraft({ ...draft, nameAr: e.target.value })}
                placeholder="مثال: مصاريف التسويق"
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-normal"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              {isRtl ? 'نوع الحساب' : 'Account Type'}
              <select
                value={draft.accountType}
                onChange={(e) => {
                  const nextType = e.target.value as ChartAccountType;
                  setDraft((prev) => ({
                    ...prev,
                    accountType: nextType,
                    subType: SUB_TYPES_BY_TYPE[nextType][0],
                    normalBalance:
                      nextType === 'ASSET' || nextType === 'EXPENSE' ? 'DEBIT' : 'CREDIT',
                    code: editingId ? prev.code : suggestNextCode(nextType),
                  }));
                }}
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
              >
                {(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as ChartAccountType[]).map(
                  (t) => (
                    <option key={t} value={t}>
                      {isRtl ? TYPE_META[t].labelAr : TYPE_META[t].label}
                    </option>
                  )
                )}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              {isRtl ? 'التصنيف الفرعي' : 'Sub-Type'}
              <select
                value={draft.subType}
                onChange={(e) => setDraft({ ...draft, subType: e.target.value })}
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-normal"
              >
                {SUB_TYPES_BY_TYPE[draft.accountType].map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              {isRtl ? 'الحساب الرئيسي' : 'Parent Account'}
              <select
                value={draft.parentId ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    parentId: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-normal"
              >
                <option value="">{isRtl ? 'بدون (حساب رئيسي)' : 'None (Top-Level)'}</option>
                {chartAccounts
                  .filter((a) => a.id !== editingId && a.accountType === draft.accountType)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} · {a.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              {isRtl ? 'الطبيعة المحاسبية' : 'Normal Balance'}
              <select
                value={draft.normalBalance}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    normalBalance: e.target.value === 'CREDIT' ? 'CREDIT' : 'DEBIT',
                  })
                }
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
              >
                <option value="DEBIT">{isRtl ? 'مدين (Debit)' : 'Debit (DR)'}</option>
                <option value="CREDIT">{isRtl ? 'دائن (Credit)' : 'Credit (CR)'}</option>
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              {isRtl ? 'الوصف' : 'Description'}
              <input
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                placeholder={isRtl ? 'ملاحظات اختيارية' : 'Optional notes'}
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-normal"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={draft.isActive}
                onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>{isRtl ? 'الحساب نشط' : 'Account is Active'}</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{isRtl ? 'حفظ الحساب' : 'Save Account'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Search & Filter Toolbar + Chart Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 rtl:right-2.5 rtl:left-auto" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isRtl ? 'بحث بالرمز أو الاسم...' : 'Search by code, name, sub-type...'}
              className="h-8 w-64 rounded-lg border border-slate-200 bg-slate-50 pr-3 pl-8 text-xs focus:border-blue-500 focus:bg-white focus:outline-none rtl:pr-8 rtl:pl-3"
            />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>{isRtl ? 'عرض الحسابات المعطلة' : 'Show Inactive Accounts'}</span>
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className={`w-full min-w-[880px] text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
            <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="px-4 py-2.5">{isRtl ? 'الرمز' : 'Code'}</th>
                <th className="px-4 py-2.5">{isRtl ? 'اسم الحساب' : 'Account Name'}</th>
                <th className="px-4 py-2.5">{isRtl ? 'النوع' : 'Type'}</th>
                <th className="px-4 py-2.5">{isRtl ? 'التصنيف' : 'Sub-Type'}</th>
                <th className="px-4 py-2.5">{isRtl ? 'الطبيعة' : 'Normal'}</th>
                <th className={`px-4 py-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                  {isRtl ? 'الرصيد الحالي' : 'Balance'}
                </th>
                <th className="px-4 py-2.5">{isRtl ? 'الحالة' : 'Status'}</th>
                {canManage && (
                  <th className="px-4 py-2.5 text-end">{isRtl ? 'إدارة' : 'Manage'}</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredChartRows.map(({ account, balance }) => {
                const parent = account.parentId
                  ? chartAccounts.find((p) => p.id === account.parentId)
                  : null;
                return (
                  <tr
                    key={account.id}
                    className={`hover:bg-slate-50/70 ${!account.isActive ? 'opacity-60' : ''}`}
                  >
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono font-bold text-slate-800">
                      {account.code}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {parent && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                            ↳ {parent.code}
                          </span>
                        )}
                        <span className="font-semibold text-slate-900">
                          {isRtl ? account.nameAr || account.name : account.name}
                        </span>
                        {account.isSystem && (
                          <span
                            className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600"
                            title={isRtl ? 'حساب نظام أساسي' : 'System default account'}
                          >
                            <Lock className="h-2.5 w-2.5" />
                            {isRtl ? 'أساسي' : 'System'}
                          </span>
                        )}
                      </div>
                      {account.description && (
                        <p className="mt-0.5 text-[11px] text-slate-400">{account.description}</p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          TYPE_META[account.accountType].badgeClass
                        }`}
                      >
                        {isRtl
                          ? TYPE_META[account.accountType].labelAr
                          : TYPE_META[account.accountType].label}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                      {account.subType || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] font-bold text-slate-600">
                      {account.normalBalance === 'DEBIT' ? 'DR' : 'CR'}
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-2.5 font-mono font-bold tabular-nums ${
                        isRtl ? 'text-left' : 'text-right'
                      } text-slate-900`}
                    >
                      {formatMoney(balance)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <button
                        type="button"
                        disabled={!canManage || busy}
                        onClick={() => void handleToggleActive(account)}
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold transition ${
                          account.isActive
                            ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        } disabled:cursor-default`}
                      >
                        {account.isActive
                          ? isRtl
                            ? 'نشط'
                            : 'Active'
                          : isRtl
                            ? 'معطل'
                            : 'Inactive'}
                      </button>
                    </td>
                    {canManage && (
                      <td className="whitespace-nowrap px-4 py-2.5 text-end">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openEditForm(account)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-blue-50 hover:text-blue-700"
                            title={isRtl ? 'تعديل' : 'Edit account'}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {!account.isSystem &&
                            (confirmDeleteId === account.id ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleDeleteAccount(account)}
                                  className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-red-700"
                                >
                                  {isRtl ? 'تأكيد' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600"
                                >
                                  {isRtl ? 'إلغاء' : 'Cancel'}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteId(account.id)}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                                title={isRtl ? 'حذف' : 'Delete account'}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ))}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
              {filteredChartRows.length === 0 && (
                <tr>
                  <td colSpan={canManage ? 8 : 7} className="px-4 py-10 text-center text-slate-400">
                    {isRtl ? 'لا توجد حسابات مطابقة للبحث.' : 'No accounts match the current filter.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
