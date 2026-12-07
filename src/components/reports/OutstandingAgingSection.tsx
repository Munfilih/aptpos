import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search, Users } from 'lucide-react';
import type { PurchaseEntry, Sale } from '../../types/pos';
import { getInvoiceDateTime } from '../../utils/dateFilters';
import {
  getPurchaseEffectiveBalanceDue,
  getPurchaseEffectivePaid,
  getSaleAppliedPayment,
  getSaleBalanceDue,
} from '../../utils/saleBalances';

export type AgingBucketKey = '0_30' | '31_60' | '61_90' | '90_PLUS';

export interface AgingDocumentLine {
  id: number;
  reference: string;
  date: Date;
  ageDays: number;
  bucket: AgingBucketKey;
  billTotal: number;
  paidAmount: number;
  balanceDue: number;
}

export interface AgingPartyRow {
  partyKey: string;
  partyName: string;
  documents: AgingDocumentLine[];
  b0_30: number;
  b31_60: number;
  b61_90: number;
  b90_plus: number;
  totalDue: number;
}

export interface AgingDataset {
  parties: AgingPartyRow[];
  totals: {
    b0_30: number;
    b31_60: number;
    b61_90: number;
    b90_plus: number;
    totalDue: number;
    documentsCount: number;
  };
}

function classifyBucket(ageDays: number): AgingBucketKey {
  if (ageDays <= 30) return '0_30';
  if (ageDays <= 60) return '31_60';
  if (ageDays <= 90) return '61_90';
  return '90_PLUS';
}

function buildAgingDatasetFromDocs(
  docs: Array<{
    id: number;
    partyName: string;
    reference: string;
    date: Date;
    billTotal: number;
    paidAmount: number;
    balanceDue: number;
  }>,
  asOfDate: Date
): AgingDataset {
  const map = new Map<string, AgingPartyRow>();
  const totals = {
    b0_30: 0,
    b31_60: 0,
    b61_90: 0,
    b90_plus: 0,
    totalDue: 0,
    documentsCount: 0,
  };

  for (const doc of docs) {
    if (doc.balanceDue <= 0.005) continue;
    const ageDays = Math.max(
      0,
      Math.floor((asOfDate.getTime() - doc.date.getTime()) / 86_400_000)
    );
    const bucket = classifyBucket(ageDays);
    const partyName = doc.partyName.trim() || 'Walk-in';
    const partyKey = partyName.toLowerCase();

    let party = map.get(partyKey);
    if (!party) {
      party = {
        partyKey,
        partyName,
        documents: [],
        b0_30: 0,
        b31_60: 0,
        b61_90: 0,
        b90_plus: 0,
        totalDue: 0,
      };
      map.set(partyKey, party);
    }

    party.documents.push({
      id: doc.id,
      reference: doc.reference,
      date: doc.date,
      ageDays,
      bucket,
      billTotal: doc.billTotal,
      paidAmount: doc.paidAmount,
      balanceDue: doc.balanceDue,
    });

    if (bucket === '0_30') {
      party.b0_30 += doc.balanceDue;
      totals.b0_30 += doc.balanceDue;
    } else if (bucket === '31_60') {
      party.b31_60 += doc.balanceDue;
      totals.b31_60 += doc.balanceDue;
    } else if (bucket === '61_90') {
      party.b61_90 += doc.balanceDue;
      totals.b61_90 += doc.balanceDue;
    } else {
      party.b90_plus += doc.balanceDue;
      totals.b90_plus += doc.balanceDue;
    }

    party.totalDue += doc.balanceDue;
    totals.totalDue += doc.balanceDue;
    totals.documentsCount += 1;
  }

  const parties = Array.from(map.values())
    .map((party) => ({
      ...party,
      documents: [...party.documents].sort((a, b) => b.ageDays - a.ageDays),
    }))
    .sort((a, b) => b.totalDue - a.totalDue);

  return { parties, totals };
}

/**
 * Computes Receivables (Customer) and Payables (Vendor) aging datasets.
 */
export function computeOutstandingAging(
  sales: Sale[],
  purchases: PurchaseEntry[],
  asOfDate: Date = new Date()
): {
  receivables: AgingDataset;
  payables: AgingDataset;
} {
  const receivableDocs = sales
    .filter((sale) => sale.status === 'COMPLETED')
    .map((sale) => {
      const balanceDue = getSaleBalanceDue(sale);
      return {
        id: sale.id,
        partyName: sale.customerName || 'Walk-in Customer',
        reference: sale.receiptNumber,
        date: getInvoiceDateTime(sale.invoiceDate, sale.createdAt),
        billTotal: sale.total,
        paidAmount:
          getSaleAppliedPayment(sale) +
          (sale.returnedTotal ?? 0) +
          (sale.cashbookSettledAmount ?? 0),
        balanceDue,
      };
    });

  const payableDocs = purchases.map((purchase) => {
    const paidAmount = getPurchaseEffectivePaid(purchase);
    const balanceDue = getPurchaseEffectiveBalanceDue(purchase);
    const parsedDate = new Date(purchase.receivedDate || purchase.createdAt);
    return {
      id: purchase.id,
      partyName: purchase.vendorName || 'Vendor',
      reference: purchase.invoiceNumber || `PV-${purchase.id}`,
      date: Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate,
      billTotal: purchase.total,
      paidAmount,
      balanceDue,
    };
  });

  return {
    receivables: buildAgingDatasetFromDocs(receivableDocs, asOfDate),
    payables: buildAgingDatasetFromDocs(payableDocs, asOfDate),
  };
}

interface OutstandingAgingSectionProps {
  sales: Sale[];
  purchases: PurchaseEntry[];
  currency: string;
  isRtl: boolean;
}

export const OutstandingAgingSection: React.FC<OutstandingAgingSectionProps> = ({
  sales,
  purchases,
  currency,
  isRtl,
}) => {
  const [ledgerSide, setLedgerSide] = useState<'receivables' | 'payables'>('receivables');
  const [searchQuery, setSearchQuery] = useState('');
  const [bucketFilter, setBucketFilter] = useState<'ALL' | AgingBucketKey>('ALL');
  const [expandedPartyKey, setExpandedPartyKey] = useState<string | null>(null);

  const aging = useMemo(() => computeOutstandingAging(sales, purchases), [sales, purchases]);
  const dataset = ledgerSide === 'receivables' ? aging.receivables : aging.payables;

  const filteredParties = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dataset.parties.filter((party) => {
      if (bucketFilter === '0_30' && party.b0_30 <= 0.005) return false;
      if (bucketFilter === '31_60' && party.b31_60 <= 0.005) return false;
      if (bucketFilter === '61_90' && party.b61_90 <= 0.005) return false;
      if (bucketFilter === '90_PLUS' && party.b90_plus <= 0.005) return false;
      if (!q) return true;
      return (
        party.partyName.toLowerCase().includes(q) ||
        party.documents.some((doc) => doc.reference.toLowerCase().includes(q))
      );
    });
  }, [dataset.parties, searchQuery, bucketFilter]);

  const fmt = (val: number) => `${currency}${val.toFixed(2)}`;
  const pct = (part: number) =>
    dataset.totals.totalDue > 0 ? Math.round((part / dataset.totals.totalDue) * 100) : 0;

  const bucketBadge = (bucket: AgingBucketKey, ageDays: number) => {
    const styles: Record<AgingBucketKey, string> = {
      '0_30': 'border-emerald-200 bg-emerald-50 text-emerald-700',
      '31_60': 'border-sky-200 bg-sky-50 text-sky-700',
      '61_90': 'border-amber-200 bg-amber-50 text-amber-700',
      '90_PLUS': 'border-rose-200 bg-rose-50 text-rose-700',
    };
    return (
      <span className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${styles[bucket]}`}>
        {ageDays}d
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* Mode Switcher + Filters */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setLedgerSide('receivables');
              setExpandedPartyKey(null);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              ledgerSide === 'receivables'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {isRtl
              ? `ذمم العملاء (${aging.receivables.parties.length})`
              : `Receivables · Customers (${aging.receivables.parties.length})`}
          </button>
          <button
            type="button"
            onClick={() => {
              setLedgerSide('payables');
              setExpandedPartyKey(null);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              ledgerSide === 'payables'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {isRtl
              ? `ذمم الموردين (${aging.payables.parties.length})`
              : `Payables · Vendors (${aging.payables.parties.length})`}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px]">
            <Search
              className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 ${
                isRtl ? 'right-2.5' : 'left-2.5'
              }`}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={isRtl ? 'ابحث باسم الطرف أو الفاتورة...' : 'Search party or invoice #...'}
              className={`w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none ${
                isRtl ? 'pr-8 pl-2.5' : 'pl-8 pr-2.5'
              }`}
            />
          </div>
          <select
            value={bucketFilter}
            onChange={(event) => setBucketFilter(event.target.value as 'ALL' | AgingBucketKey)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="ALL">{isRtl ? 'كل الفترات' : 'All Aging Buckets'}</option>
            <option value="0_30">{isRtl ? '0–30 يوم (حالي)' : '0–30 Days (Current)'}</option>
            <option value="31_60">{isRtl ? '31–60 يوم' : '31–60 Days'}</option>
            <option value="61_90">{isRtl ? '61–90 يوم' : '61–90 Days'}</option>
            <option value="90_PLUS">{isRtl ? '+90 يوم (متأخر)' : '90+ Days (Overdue)'}</option>
          </select>
        </div>
      </section>

      {/* Aging Distribution Bar + Bucket Cards */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-800">
            {isRtl ? 'توزيع أعمار الديون' : 'Aging Distribution'}
          </span>
          <span className="font-mono text-xs font-bold text-slate-900">
            {isRtl ? 'الإجمالي المستحق:' : 'Total Outstanding:'} {fmt(dataset.totals.totalDue)}
          </span>
        </div>

        <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
          {dataset.totals.b0_30 > 0 && (
            <div
              style={{ width: `${pct(dataset.totals.b0_30)}%` }}
              className="bg-emerald-500"
              title={`0–30d: ${fmt(dataset.totals.b0_30)}`}
            />
          )}
          {dataset.totals.b31_60 > 0 && (
            <div
              style={{ width: `${pct(dataset.totals.b31_60)}%` }}
              className="bg-sky-500"
              title={`31–60d: ${fmt(dataset.totals.b31_60)}`}
            />
          )}
          {dataset.totals.b61_90 > 0 && (
            <div
              style={{ width: `${pct(dataset.totals.b61_90)}%` }}
              className="bg-amber-500"
              title={`61–90d: ${fmt(dataset.totals.b61_90)}`}
            />
          )}
          {dataset.totals.b90_plus > 0 && (
            <div
              style={{ width: `${pct(dataset.totals.b90_plus)}%` }}
              className="bg-rose-500"
              title={`90+d: ${fmt(dataset.totals.b90_plus)}`}
            />
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/50 p-2.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-800">
              <span>{isRtl ? '0–30 يوم' : '0–30 Days'}</span>
              <span className="font-mono">{pct(dataset.totals.b0_30)}%</span>
            </div>
            <div className="mt-1 font-mono text-sm font-bold tabular-nums text-emerald-950">
              {fmt(dataset.totals.b0_30)}
            </div>
          </div>
          <div className="rounded-lg border border-sky-200/80 bg-sky-50/50 p-2.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-sky-800">
              <span>{isRtl ? '31–60 يوم' : '31–60 Days'}</span>
              <span className="font-mono">{pct(dataset.totals.b31_60)}%</span>
            </div>
            <div className="mt-1 font-mono text-sm font-bold tabular-nums text-sky-950">
              {fmt(dataset.totals.b31_60)}
            </div>
          </div>
          <div className="rounded-lg border border-amber-200/80 bg-amber-50/50 p-2.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-amber-800">
              <span>{isRtl ? '61–90 يوم' : '61–90 Days'}</span>
              <span className="font-mono">{pct(dataset.totals.b61_90)}%</span>
            </div>
            <div className="mt-1 font-mono text-sm font-bold tabular-nums text-amber-950">
              {fmt(dataset.totals.b61_90)}
            </div>
          </div>
          <div className="rounded-lg border border-rose-200/80 bg-rose-50/50 p-2.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-rose-800">
              <span>{isRtl ? '+90 يوم' : '90+ Days'}</span>
              <span className="font-mono">{pct(dataset.totals.b90_plus)}%</span>
            </div>
            <div className="mt-1 font-mono text-sm font-bold tabular-nums text-rose-950">
              {fmt(dataset.totals.b90_plus)}
            </div>
          </div>
        </div>
      </section>

      {/* Party Aging Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-slate-500" />
            <h2 className="text-xs font-bold text-slate-900">
              {ledgerSide === 'receivables'
                ? isRtl
                  ? 'تفاصيل أعمار ذمم العملاء'
                  : 'Customer Receivables Aging'
                : isRtl
                  ? 'تفاصيل أعمار ذمم الموردين'
                  : 'Vendor Payables Aging'}
            </h2>
          </div>
          <span className="text-[11px] text-slate-500">
            {isRtl ? 'اضغط لعرض الفواتير المفتوحة' : 'Click a party to inspect open bills'}
          </span>
        </div>

        {filteredParties.length === 0 ? (
          <div className="px-4 py-12 text-center text-xs text-slate-500">
            {isRtl ? 'لا توجد أرصدة مستحقة مطابقة.' : 'No outstanding balances match the current filter.'}
          </div>
        ) : (
          <div className="entry-grid-scroll overflow-x-auto">
            <table className={`w-full border-collapse text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="w-8 px-2 py-2.5" />
                  <th className="px-3 py-2.5">
                    {ledgerSide === 'receivables'
                      ? isRtl
                        ? 'العميل'
                        : 'Customer'
                      : isRtl
                        ? 'المورد'
                        : 'Vendor'}
                  </th>
                  <th className="px-3 py-2.5 text-center">{isRtl ? 'الفواتير' : 'Bills'}</th>
                  <th className="px-3 py-2.5 text-right">{isRtl ? '0–30 يوم' : '0–30d'}</th>
                  <th className="px-3 py-2.5 text-right">{isRtl ? '31–60 يوم' : '31–60d'}</th>
                  <th className="px-3 py-2.5 text-right">{isRtl ? '61–90 يوم' : '61–90d'}</th>
                  <th className="px-3 py-2.5 text-right text-rose-700">{isRtl ? '+90 يوم' : '90+d'}</th>
                  <th className="px-3 py-2.5 text-right">{isRtl ? 'الإجمالي' : 'Total Due'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredParties.map((party) => {
                  const expanded = expandedPartyKey === party.partyKey;
                  return (
                    <React.Fragment key={party.partyKey}>
                      <tr
                        onClick={() =>
                          setExpandedPartyKey((cur) =>
                            cur === party.partyKey ? null : party.partyKey
                          )
                        }
                        className="cursor-pointer transition-colors hover:bg-slate-50"
                      >
                        <td className="px-2 py-2.5 text-center text-slate-400">
                          {expanded ? (
                            <ChevronDown className="inline h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight
                              className={`inline h-3.5 w-3.5 ${isRtl ? 'rotate-180' : ''}`}
                            />
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-900">
                          {party.partyName}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono text-slate-600">
                          {party.documents.length}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {party.b0_30 > 0 ? fmt(party.b0_30) : '—'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {party.b31_60 > 0 ? fmt(party.b31_60) : '—'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-amber-700">
                          {party.b61_90 > 0 ? fmt(party.b61_90) : '—'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-rose-700">
                          {party.b90_plus > 0 ? fmt(party.b90_plus) : '—'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900">
                          {fmt(party.totalDue)}
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={8} className="px-6 py-3">
                            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                              <table
                                className={`w-full border-collapse text-[11px] ${
                                  isRtl ? 'text-right' : 'text-left'
                                }`}
                              >
                                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                                  <tr>
                                    <th className="px-3 py-1.5 font-semibold">{isRtl ? 'المرجع' : 'Invoice #'}</th>
                                    <th className="px-3 py-1.5 font-semibold">{isRtl ? 'التاريخ' : 'Date'}</th>
                                    <th className="px-3 py-1.5 text-center font-semibold">{isRtl ? 'العمر' : 'Age'}</th>
                                    <th className="px-3 py-1.5 text-right font-semibold">{isRtl ? 'الإجمالي' : 'Bill Total'}</th>
                                    <th className="px-3 py-1.5 text-right font-semibold">{isRtl ? 'المدفوع' : 'Paid'}</th>
                                    <th className="px-3 py-1.5 text-right font-semibold">{isRtl ? 'المتبقي' : 'Balance Due'}</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {party.documents.map((doc) => (
                                    <tr key={doc.id}>
                                      <td className="whitespace-nowrap px-3 py-1.5 font-mono font-semibold text-slate-900">
                                        {doc.reference}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-1.5 text-slate-600">
                                        {doc.date.toLocaleDateString(isRtl ? 'ar-SA' : 'en-GB')}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-1.5 text-center">
                                        {bucketBadge(doc.bucket, doc.ageDays)}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono tabular-nums">
                                        {fmt(doc.billTotal)}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono tabular-nums text-emerald-700">
                                        {fmt(doc.paidAmount)}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                                        {fmt(doc.balanceDue)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-mono text-xs font-bold text-slate-900">
                <tr>
                  <td colSpan={2} className="px-3 py-2.5 font-sans">
                    {isRtl
                      ? `الإجمالي (${filteredParties.length} طرف)`
                      : `Total (${filteredParties.length} parties)`}
                  </td>
                  <td className="px-3 py-2.5 text-center">{dataset.totals.documentsCount}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                    {fmt(dataset.totals.b0_30)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                    {fmt(dataset.totals.b31_60)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-amber-700">
                    {fmt(dataset.totals.b61_90)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-rose-700">
                    {fmt(dataset.totals.b90_plus)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                    {fmt(dataset.totals.totalDue)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
