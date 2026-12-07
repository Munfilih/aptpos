import React, { useMemo, useState } from 'react';
import { Check, Loader2, Sparkles, X } from 'lucide-react';
import type {
  CashbookBillAllocationInput,
  CashbookEntry,
  Customer,
  PurchaseEntry,
  PurchaseReturnVoucher,
  Sale,
  Vendor,
} from '../../types/pos';
import {
  getPurchaseEffectiveBalanceDue,
  getPurchaseEffectivePaid,
  getSaleAppliedPayment,
  getSaleBalanceDue,
} from '../../utils/saleBalances';
import { dateKeyFor } from './reportCalculations';

export interface PendingBillOption {
  voucherType: 'SALE' | 'PURCHASE';
  voucherId: number;
  voucherNumber: string;
  date: string;
  total: number;
  paidAmount: number;
  balanceDue: number;
}

export function getPendingBillsForParty(params: {
  direction: 'IN' | 'OUT';
  partyName: string;
  customers: Customer[];
  vendors: Vendor[];
  sales: Sale[];
  purchases: PurchaseEntry[];
  purchaseReturnVouchers?: PurchaseReturnVoucher[];
  existingEntryAllocations?: Array<{ voucherType: 'SALE' | 'PURCHASE'; voucherId: number; allocatedAmount: number }>;
}): PendingBillOption[] {
  const {
    direction,
    partyName,
    customers,
    vendors,
    sales,
    purchases,
    purchaseReturnVouchers = [],
    existingEntryAllocations = [],
  } = params;

  const normalize = (v: string) => v.trim().toLocaleLowerCase();
  const target = normalize(partyName);
  if (!target) return [];

  const ownAllocByKey = new Map<string, number>();
  for (const a of existingEntryAllocations) {
    const key = `${a.voucherType}:${a.voucherId}`;
    ownAllocByKey.set(key, (ownAllocByKey.get(key) || 0) + a.allocatedAmount);
  }

  if (direction === 'IN') {
    const customer = customers.find(
      (c) => normalize(c.name) === target || normalize(c.nameAr || '') === target
    );
    const bills: PendingBillOption[] = [];
    for (const sale of sales) {
      if (sale.status !== 'COMPLETED') continue;
      const matches = customer
        ? sale.customerId === customer.id ||
          ((sale.customerId === null || sale.customerId === undefined) &&
            normalize(sale.customerName) === normalize(customer.name))
        : normalize(sale.customerName) === target;
      if (!matches) continue;

      const ownAlloc = ownAllocByKey.get(`SALE:${sale.id}`) || 0;
      const baseDue = getSaleBalanceDue(sale);
      const effectiveDue = Number((baseDue + ownAlloc).toFixed(2));
      if (effectiveDue <= 0.005) continue;

      const effectivePaid = Number(
        Math.max(
          0,
          getSaleAppliedPayment(sale) + (sale.cashbookSettledAmount || 0) - ownAlloc
        ).toFixed(2)
      );
      bills.push({
        voucherType: 'SALE',
        voucherId: sale.id,
        voucherNumber: sale.receiptNumber,
        date: sale.invoiceDate || dateKeyFor(sale.createdAt),
        total: sale.total,
        paidAmount: effectivePaid,
        balanceDue: effectiveDue,
      });
    }
    return bills.sort((a, b) => a.date.localeCompare(b.date) || a.voucherId - b.voucherId);
  }

  // direction === 'OUT' -> Vendor Purchases
  const vendor = vendors.find(
    (v) => normalize(v.name) === target || normalize(v.nameAr || '') === target
  );
  const returnsByPurchase = new Map<number, number>();
  for (const ret of purchaseReturnVouchers) {
    returnsByPurchase.set(
      ret.purchaseId,
      (returnsByPurchase.get(ret.purchaseId) || 0) + Number(ret.total || 0)
    );
  }

  const bills: PendingBillOption[] = [];
  for (const purchase of purchases) {
    const matches = vendor
      ? purchase.vendorId === vendor.id || normalize(purchase.vendorName) === normalize(vendor.name)
      : normalize(purchase.vendorName) === target;
    if (!matches) continue;

    const ownAlloc = ownAllocByKey.get(`PURCHASE:${purchase.id}`) || 0;
    const retTotal = returnsByPurchase.get(purchase.id) || 0;
    const baseDue = getPurchaseEffectiveBalanceDue(purchase, retTotal);
    const effectiveDue = Number((baseDue + ownAlloc).toFixed(2));
    if (effectiveDue <= 0.005) continue;

    const effectivePaid = Number(
      Math.max(0, getPurchaseEffectivePaid(purchase) - ownAlloc).toFixed(2)
    );
    bills.push({
      voucherType: 'PURCHASE',
      voucherId: purchase.id,
      voucherNumber: purchase.invoiceNumber,
      date: purchase.receivedDate || dateKeyFor(purchase.createdAt),
      total: purchase.total,
      paidAmount: effectivePaid,
      balanceDue: effectiveDue,
    });
  }
  return bills.sort((a, b) => a.date.localeCompare(b.date) || a.voucherId - b.voucherId);
}

interface BillAllocationPanelProps {
  bills: PendingBillOption[];
  allocations: Record<number, number>;
  onChangeAllocations: (next: Record<number, number>, autoAmount?: number) => void;
  voucherAmount: number;
  currency: string;
  isRtl: boolean;
  syncVoucherAmountOnSelect?: boolean;
  maxTotalAmount?: number;
}

export const BillAllocationPanel: React.FC<BillAllocationPanelProps> = ({
  bills,
  allocations,
  onChangeAllocations,
  voucherAmount,
  currency,
  isRtl,
  syncVoucherAmountOnSelect = false,
  maxTotalAmount,
}) => {
  const totalAllocated = useMemo(
    () =>
      Number(
        Object.values(allocations)
          .reduce((sum, val) => sum + (Number.isFinite(val) && val > 0 ? val : 0), 0)
          .toFixed(2)
      ),
    [allocations]
  );

  const effectiveLimit = maxTotalAmount ?? voucherAmount;
  const remaining = Number((effectiveLimit - totalAllocated).toFixed(2));

  const handleToggleBill = (bill: PendingBillOption) => {
    const current = allocations[bill.voucherId] || 0;
    const next = { ...allocations };
    if (current > 0) {
      delete next[bill.voucherId];
    } else {
      let toAllocate = bill.balanceDue;
      if (maxTotalAmount !== undefined) {
        const avail = Math.max(0, Number((maxTotalAmount - totalAllocated).toFixed(2)));
        toAllocate = Math.min(bill.balanceDue, avail);
      }
      if (toAllocate > 0) {
        next[bill.voucherId] = Number(toAllocate.toFixed(2));
      }
    }
    const nextSum = Number(
      Object.values(next)
        .reduce((s, v) => s + (v > 0 ? v : 0), 0)
        .toFixed(2)
    );
    onChangeAllocations(next, syncVoucherAmountOnSelect ? nextSum : undefined);
  };

  const handleAmountChange = (bill: PendingBillOption, raw: string) => {
    const parsed = Number(raw);
    const next = { ...allocations };
    if (!raw.trim() || !Number.isFinite(parsed) || parsed <= 0) {
      delete next[bill.voucherId];
    } else {
      const clamped = Math.min(bill.balanceDue, Number(parsed.toFixed(2)));
      next[bill.voucherId] = clamped;
    }
    const nextSum = Number(
      Object.values(next)
        .reduce((s, v) => s + (v > 0 ? v : 0), 0)
        .toFixed(2)
    );
    onChangeAllocations(next, syncVoucherAmountOnSelect ? nextSum : undefined);
  };

  const handleAutoAllocateFifo = () => {
    let pool = effectiveLimit > 0 ? effectiveLimit : bills.reduce((s, b) => s + b.balanceDue, 0);
    const next: Record<number, number> = {};
    for (const bill of bills) {
      if (pool <= 0.005) break;
      const alloc = Math.min(bill.balanceDue, Number(pool.toFixed(2)));
      if (alloc > 0) {
        next[bill.voucherId] = Number(alloc.toFixed(2));
        pool = Number((pool - alloc).toFixed(2));
      }
    }
    const nextSum = Number(
      Object.values(next)
        .reduce((s, v) => s + (v > 0 ? v : 0), 0)
        .toFixed(2)
    );
    onChangeAllocations(next, syncVoucherAmountOnSelect && effectiveLimit <= 0 ? nextSum : undefined);
  };

  const handleClearAll = () => {
    onChangeAllocations({}, syncVoucherAmountOnSelect ? 0 : undefined);
  };

  if (bills.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-4 text-center text-xs text-slate-500">
        {isRtl
          ? 'لا توجد فواتير مستحقة لهذا الحساب حالياً.'
          : 'No pending unpaid invoices found for this party.'}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
        <span className="text-[11px] font-bold text-slate-700">
          {isRtl
            ? `الفواتير المستحقة (${bills.length})`
            : `Pending Bills (${bills.length})`}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleAutoAllocateFifo}
            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
          >
            <Sparkles className="h-3 w-3" />
            <span>{isRtl ? 'توزيع تلقائي (الأقدم)' : 'Auto-Allocate (Oldest)'}</span>
          </button>
          {totalAllocated > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
            >
              {isRtl ? 'مسح' : 'Clear'}
            </button>
          )}
        </div>
      </div>

      <div className="max-h-52 overflow-y-auto">
        <table className={`w-full border-collapse text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
          <thead className="sticky top-0 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            <tr className="border-b border-slate-200">
              <th className="w-8 px-2.5 py-2 text-center"></th>
              <th className="px-2.5 py-2">{isRtl ? 'الفاتورة' : 'Voucher #'}</th>
              <th className="px-2.5 py-2">{isRtl ? 'التاريخ' : 'Date'}</th>
              <th className={`px-2.5 py-2 ${isRtl ? 'text-left' : 'text-right'}`}>
                {isRtl ? 'المتبقي' : 'Balance'}
              </th>
              <th className={`w-32 px-2.5 py-2 ${isRtl ? 'text-left' : 'text-right'}`}>
                {isRtl ? 'المبلغ المخصص' : 'Allocate'}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {bills.map((bill) => {
              const allocVal = allocations[bill.voucherId] || 0;
              const checked = allocVal > 0;
              return (
                <tr
                  key={`${bill.voucherType}-${bill.voucherId}`}
                  className={checked ? 'bg-blue-50/40' : 'hover:bg-slate-50'}
                >
                  <td className="px-2.5 py-2 text-center">
                    <button
                      type="button"
                      onClick={() => handleToggleBill(bill)}
                      className={`inline-flex h-4 w-4 items-center justify-center rounded border transition ${
                        checked
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 bg-white hover:border-blue-400'
                      }`}
                      aria-label={isRtl ? 'تحديد الفاتورة' : 'Select bill'}
                    >
                      {checked && <Check className="h-3 w-3" />}
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2 font-mono font-semibold text-slate-800">
                    {bill.voucherNumber}
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2 font-mono text-[11px] text-slate-500">
                    {bill.date}
                  </td>
                  <td
                    className={`whitespace-nowrap px-2.5 py-2 font-mono font-semibold tabular-nums text-amber-700 ${
                      isRtl ? 'text-left' : 'text-right'
                    }`}
                  >
                    {currency}
                    {bill.balanceDue.toFixed(2)}
                  </td>
                  <td className="px-2.5 py-1.5">
                    <input
                      type="number"
                      min="0"
                      max={bill.balanceDue}
                      step="0.01"
                      value={allocVal > 0 ? allocVal : ''}
                      onChange={(e) => handleAmountChange(bill, e.target.value)}
                      placeholder="0.00"
                      className="h-7 w-full rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/80 px-3 py-2 text-[11px]">
        <span className="font-semibold text-slate-700">
          {isRtl ? 'المخصص للفواتير:' : 'Allocated:'}{' '}
          <strong className="font-mono text-blue-700">
            {currency}
            {totalAllocated.toFixed(2)}
          </strong>
        </span>
        {effectiveLimit > 0 && (
          <span
            className={`font-semibold ${
              remaining < -0.005
                ? 'text-rose-700'
                : remaining > 0.005
                  ? 'text-emerald-700'
                  : 'text-slate-600'
            }`}
          >
            {remaining < -0.005
              ? isRtl
                ? `يتجاوز مبلغ السند بمقدار ${currency}${Math.abs(remaining).toFixed(2)}`
                : `Exceeds voucher by ${currency}${Math.abs(remaining).toFixed(2)}`
              : remaining > 0.005
                ? isRtl
                  ? `متبقي على الحساب / دفعة مقدمة: ${currency}${remaining.toFixed(2)}`
                  : `Unallocated / Advance: ${currency}${remaining.toFixed(2)}`
                : isRtl
                  ? 'تم التخصيص بالكامل'
                  : 'Fully allocated'}
          </span>
        )}
      </div>
    </div>
  );
};

interface AdvanceAdjustModalProps {
  entry: CashbookEntry;
  customers: Customer[];
  vendors: Vendor[];
  sales: Sale[];
  purchases: PurchaseEntry[];
  purchaseReturnVouchers?: PurchaseReturnVoucher[];
  currency: string;
  isRtl: boolean;
  onSave: (entryId: number, allocations: CashbookBillAllocationInput[]) => Promise<void>;
  onClose: () => void;
}

export const AdvanceAdjustModal: React.FC<AdvanceAdjustModalProps> = ({
  entry,
  customers,
  vendors,
  sales,
  purchases,
  purchaseReturnVouchers = [],
  currency,
  isRtl,
  onSave,
  onClose,
}) => {
  const partyName = entry.accountName || entry.category || '';
  const bills = useMemo(
    () =>
      getPendingBillsForParty({
        direction: entry.direction,
        partyName,
        customers,
        vendors,
        sales,
        purchases,
        purchaseReturnVouchers,
        existingEntryAllocations: entry.allocations || [],
      }),
    [entry, partyName, customers, vendors, sales, purchases, purchaseReturnVouchers]
  );

  const [allocMap, setAllocMap] = useState<Record<number, number>>(() => {
    const initial: Record<number, number> = {};
    for (const a of entry.allocations || []) {
      initial[a.voucherId] = a.allocatedAmount;
    }
    return initial;
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalAllocated = Object.values(allocMap).reduce(
    (sum, v) => sum + (Number.isFinite(v) && v > 0 ? v : 0),
    0
  );

  const handleSave = async () => {
    if (totalAllocated > entry.amount + 0.01) {
      setError(
        isRtl
          ? 'إجمالي المبلغ المخصص يتجاوز قيمة السند.'
          : 'Total allocated amount exceeds the voucher amount.'
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload: CashbookBillAllocationInput[] = bills
        .filter((b) => (allocMap[b.voucherId] || 0) > 0)
        .map((b) => ({
          voucherType: b.voucherType,
          voucherId: b.voucherId,
          voucherNumber: b.voucherNumber,
          allocatedAmount: Number((allocMap[b.voucherId] || 0).toFixed(2)),
        }));
      await onSave(entry.id, payload);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to adjust allocations.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-slate-950/55 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <section
        dir={isRtl ? 'rtl' : 'ltr'}
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">
              {isRtl ? 'تسوية الدفعة المقدمة مقابل الفواتير' : 'Adjust Voucher Against Bills'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {partyName} · <span className="font-mono">{entry.reference || `#${entry.id}`}</span> ·{' '}
              <strong className="font-mono text-slate-800">
                {currency}
                {entry.amount.toFixed(2)}
              </strong>
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="space-y-3 p-5">
          <BillAllocationPanel
            bills={bills}
            allocations={allocMap}
            onChangeAllocations={(next) => setAllocMap(next)}
            voucherAmount={entry.amount}
            maxTotalAmount={entry.amount}
            currency={currency}
            isRtl={isRtl}
          />
          {error && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
          >
            {isRtl ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={saving || totalAllocated > entry.amount + 0.01}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-5 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{isRtl ? 'حفظ التسوية' : 'Save Adjustments'}</span>
          </button>
        </footer>
      </section>
    </div>
  );
};
