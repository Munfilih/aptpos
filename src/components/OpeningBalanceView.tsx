import React, { useMemo, useState } from 'react';
import { Pencil, Plus, X } from 'lucide-react';
import type {
  BankAccount,
  CashbookOpeningBalance,
  Customer,
  LedgerOpeningBalance,
  Vendor,
} from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { toLocalDateKey } from '../utils/dateFilters';

interface OpeningBalanceViewProps {
  bankAccounts?: BankAccount[];
  customers: Customer[];
  vendors: Vendor[];
  openingBalances: LedgerOpeningBalance[];
  cashbookOpeningBalance: CashbookOpeningBalance | null;
  currency: string;
  canManage: boolean;
  onRefresh: () => Promise<void>;
}

interface LedgerAccountOption {
  accountKey: string;
  name: string;
  type: string;
}

export const OpeningBalanceView: React.FC<OpeningBalanceViewProps> = ({
  bankAccounts = [],
  customers,
  vendors,
  openingBalances,
  cashbookOpeningBalance,
  currency,
  canManage,
  onRefresh,
}) => {
  const { isRtl } = useLanguage();
  const [editingAccountKey, setEditingAccountKey] = useState<string | null>(null);
  const [entryDate, setEntryDate] = useState(toLocalDateKey(new Date()));
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const accounts = useMemo<LedgerAccountOption[]>(() => [
    { accountKey: 'CASH', name: isRtl ? 'النقد' : 'Cash', type: isRtl ? 'نقد' : 'Cash' },
    ...(bankAccounts.length === 0
      ? [{ accountKey: 'BANK', name: isRtl ? 'البنك' : 'Bank', type: isRtl ? 'بنك' : 'Bank' }]
      : bankAccounts.map((bank) => ({
          accountKey: `BANK:${bank.id}`,
          name: bank.name,
          type: isRtl ? 'حساب بنكي' : 'Bank Account',
        }))),
    ...customers.map((customer) => ({
      accountKey: `CUSTOMER:${customer.id}`,
      name: isRtl ? customer.nameAr || customer.name : customer.name,
      type: isRtl ? 'عميل' : 'Customer',
    })),
    ...vendors.map((vendor) => ({
      accountKey: `VENDOR:${vendor.id}`,
      name: isRtl ? vendor.nameAr || vendor.name : vendor.name,
      type: isRtl ? 'مورد' : 'Vendor',
    })),
  ], [bankAccounts, customers, isRtl, vendors]);

  const openingBalanceByKey = useMemo(
    () => new Map(openingBalances.map((openingBalance) => [openingBalance.accountKey, openingBalance])),
    [openingBalances]
  );

  const getOpeningBalance = (accountKey: string): LedgerOpeningBalance | CashbookOpeningBalance | null =>
    openingBalanceByKey.get(accountKey) ||
    (accountKey === 'CASH' ? cashbookOpeningBalance : null);

  const startEditing = (accountKey: string) => {
    const openingBalance = getOpeningBalance(accountKey);
    setEditingAccountKey(accountKey);
    setEntryDate(openingBalance?.entryDate || toLocalDateKey(new Date()));
    setAmount(openingBalance ? String(openingBalance.amount) : '');
    setError(null);
    setNotice(null);
  };

  const saveOpeningBalance = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingAccountKey || amount.trim() === '') return;
    const openingAmount = Number(amount);
    if (!Number.isFinite(openingAmount) || openingAmount < 0) {
      setError(isRtl ? 'يجب ألا يكون الرصيد الافتتاحي سالباً.' : 'Opening balance cannot be negative.');
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/ledger/opening-balances', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountKey: editingAccountKey,
          entryDate,
          amount: openingAmount,
        }),
      });
      const responseBody = await response.text();
      let payload: unknown;
      try {
        payload = responseBody ? JSON.parse(responseBody) : undefined;
      } catch {
        payload = undefined;
      }
      if (!response.ok) {
        const message = typeof payload === 'object' && payload !== null &&
          'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : `Opening balance request failed (HTTP ${response.status}). Restart the local POS server to load the latest API route.`;
        throw new Error(message);
      }
      if (payload === undefined) {
        throw new Error('Opening balance request returned an empty or invalid response. Restart the local POS server to load the latest API route.');
      }
      await onRefresh();
      setEditingAccountKey(null);
      setAmount('');
      setNotice(isRtl ? 'تم حفظ الرصيد الافتتاحي.' : 'Opening balance saved.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Opening balance could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-3 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <header>
          <h1 className="text-lg font-bold text-slate-900">
            {isRtl ? 'الأرصدة الافتتاحية' : 'Opening Balances'}
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            {isRtl ? 'تعيين الرصيد الافتتاحي لكل حساب في دفتر الحسابات.' : 'Set the opening balance for each account in the ledger.'}
          </p>
        </header>

        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}

        <div className={`grid gap-4 ${editingAccountKey ? 'lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,0.7fr)]' : ''}`}>
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-4 py-3">
              <h2 className="text-sm font-bold text-slate-900">
                {isRtl ? 'حسابات دفتر الأستاذ' : 'Ledger Accounts'} <span className="text-xs font-medium text-slate-500">({accounts.length})</span>
              </h2>
            </div>
            {accounts.length ? (
              <ul className="divide-y divide-slate-100">
                {accounts.map((account) => {
                  const openingBalance = getOpeningBalance(account.accountKey);
                  return (
                    <li key={account.accountKey} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-slate-800">{account.name}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {account.type} · {openingBalance
                            ? `${openingBalance.entryDate} · ${currency} ${openingBalance.amount.toFixed(2)}`
                            : (isRtl ? 'لم يتم تحديد رصيد افتتاحي' : 'No opening balance set')}
                        </span>
                      </div>
                      {canManage && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => startEditing(account.accountKey)}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {openingBalance ? <Pencil className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                          {openingBalance
                            ? (isRtl ? 'تعديل' : 'Edit')
                            : (isRtl ? 'تعيين الرصيد' : 'Set Balance')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-4 py-10 text-center text-sm text-slate-500">
                {isRtl ? 'لا توجد حسابات في دفتر الأستاذ.' : 'There are no ledger accounts to configure.'}
              </p>
            )}
          </section>

          {canManage && editingAccountKey && (
            <form onSubmit={saveOpeningBalance} className="h-fit space-y-3 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">
                  {accounts.find((account) => account.accountKey === editingAccountKey)?.name}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingAccountKey(null)}
                  className="rounded p-1 text-slate-500 hover:bg-slate-100"
                  aria-label={isRtl ? 'إغلاق النموذج' : 'Close form'}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <label className="block space-y-1 text-xs font-medium text-slate-600">
                {isRtl ? 'التاريخ الفعلي' : 'Effective date'}
                <input required type="date" value={entryDate} onChange={(event) => setEntryDate(event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
              </label>
              <label className="block space-y-1 text-xs font-medium text-slate-600">
                {isRtl ? 'المبلغ' : 'Amount'}
                <input required min="0" step="0.01" type="number" value={amount} onChange={(event) => setAmount(event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="0.00" />
              </label>
              <button disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
                <Plus className="h-4 w-4" />
                {isRtl ? 'حفظ الرصيد الافتتاحي' : 'Save Opening Balance'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
