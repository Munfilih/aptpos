import React from 'react';
import { AlertCircle } from 'lucide-react';
import type { Product, Sale, SalesReturnVoucher } from '../../types/pos';
import { ReportTable } from './ReportShared';

export type GrossProfitGroupBy = 'PRODUCT' | 'CATEGORY' | 'BRAND';

export interface GrossProfitRow {
  key: string;
  label: string;
  secondaryLabel?: string;
  qtySold: number;
  qtyReturned: number;
  netQty: number;
  netSales: number;
  cogs: number;
  grossProfit: number;
  marginPct: number;
  isLoss: boolean;
}

export interface GrossProfitSummary {
  rows: GrossProfitRow[];
  totalNetQty: number;
  totalNetSales: number;
  totalCogs: number;
  totalGrossProfit: number;
  overallMarginPct: number;
  belowCostCount: number;
}

export function computeGrossProfitReport(params: {
  completedSales: Sale[];
  filteredReturns: SalesReturnVoucher[];
  products: Product[];
  groupBy: GrossProfitGroupBy;
}): GrossProfitSummary {
  const { completedSales, filteredReturns, products, groupBy } = params;

  const normalize = (v: string) => v.trim().toLocaleLowerCase();

  const productById = new Map<number, Product>();
  const productBySku = new Map<string, Product>();
  for (const p of products) {
    productById.set(p.id, p);
    if (p.sku) productBySku.set(normalize(p.sku), p);
  }

  // Build saleItem lookup for accurate return cost & tax allocation
  const saleItemMeta = new Map<
    number,
    {
      productId: number;
      sku: string;
      productName: string;
      unitsPerBase: number;
      unitCostForSoldUnit: number;
      taxRateRatio: number;
    }
  >();

  const buckets = new Map<
    string,
    {
      key: string;
      label: string;
      secondaryLabel?: string;
      qtySold: number;
      qtyReturned: number;
      grossSalesExclVat: number;
      returnsExclVat: number;
      soldCogs: number;
      returnedCogs: number;
    }
  >();

  const getBucketKeyAndLabel = (
    product: Product | undefined,
    fallbackSku: string,
    fallbackName: string
  ): { key: string; label: string; secondaryLabel?: string } => {
    if (groupBy === 'CATEGORY') {
      const cat = (product?.category || '').trim() || 'Uncategorized';
      return { key: `cat:${normalize(cat)}`, label: cat };
    }
    if (groupBy === 'BRAND') {
      const brand = (product?.brand || '').trim() || 'Unbranded';
      return { key: `brand:${normalize(brand)}`, label: brand };
    }
    const sku = product?.sku || fallbackSku || '';
    const name = product?.name || fallbackName || sku || 'Unknown Item';
    return {
      key: product ? `prod:${product.id}` : `sku:${normalize(sku || name)}`,
      label: name,
      secondaryLabel: sku || undefined,
    };
  };

  const ensureBucket = (info: { key: string; label: string; secondaryLabel?: string }) => {
    let bucket = buckets.get(info.key);
    if (!bucket) {
      bucket = {
        key: info.key,
        label: info.label,
        secondaryLabel: info.secondaryLabel,
        qtySold: 0,
        qtyReturned: 0,
        grossSalesExclVat: 0,
        returnsExclVat: 0,
        soldCogs: 0,
        returnedCogs: 0,
      };
      buckets.set(info.key, bucket);
    }
    return bucket;
  };

  for (const sale of completedSales) {
    // Proportion of invoice-level discount to apply across lines
    const lineTotalsSum = sale.items.reduce((sum, it) => sum + Number(it.lineTotal || 0), 0);
    const invoiceDiscount = Number(sale.discountAmount || 0);
    const saleTaxRatio = sale.total > 0 ? Number(sale.taxAmount || 0) / sale.total : 0;

    for (const item of sale.items) {
      const product =
        productById.get(item.productId) ||
        (item.sku ? productBySku.get(normalize(item.sku)) : undefined);
      const unitsPerBase = item.unitsPerBase && item.unitsPerBase > 0 ? item.unitsPerBase : 1;
      const qtyBase = Number(item.quantity || 0) * unitsPerBase;

      // Net line revenue excl. VAT
      const rawLineTotal = Number(item.lineTotal || 0);
      const lineTax =
        typeof item.taxAmount === 'number'
          ? item.taxAmount
          : sale.taxType === 'inclusive'
            ? rawLineTotal * saleTaxRatio
            : 0;
      const lineDiscountShare =
        lineTotalsSum > 0 && invoiceDiscount > 0
          ? (rawLineTotal / lineTotalsSum) * invoiceDiscount
          : 0;
      const lineNetExclVat = Math.max(
        0,
        (sale.taxType === 'inclusive' ? rawLineTotal - lineTax : rawLineTotal) - lineDiscountShare
      );

      // COGS for this line
      const unitCostForSoldUnit =
        item.unitCost && item.unitCost > 0
          ? item.unitCost
          : Number(product?.costPrice || 0) * unitsPerBase;
      const lineCogs = unitCostForSoldUnit * Number(item.quantity || 0);

      saleItemMeta.set(item.id, {
        productId: item.productId,
        sku: item.sku,
        productName: item.productName,
        unitsPerBase,
        unitCostForSoldUnit,
        taxRateRatio: rawLineTotal > 0 ? lineTax / rawLineTotal : saleTaxRatio,
      });

      const info = getBucketKeyAndLabel(product, item.sku, item.productName);
      const bucket = ensureBucket(info);
      bucket.qtySold += qtyBase;
      bucket.grossSalesExclVat += lineNetExclVat;
      bucket.soldCogs += lineCogs;
    }
  }

  for (const voucher of filteredReturns) {
    const voucherTaxRatio =
      voucher.refundAmount > 0 ? Number(voucher.taxRefundAmount || 0) / voucher.refundAmount : 0;

    for (const item of voucher.items) {
      const meta = saleItemMeta.get(item.saleItemId);
      const product =
        (meta ? productById.get(meta.productId) : undefined) ||
        (item.sku ? productBySku.get(normalize(item.sku)) : undefined);

      const unitsPerBase = meta?.unitsPerBase || 1;
      const qtyBase = Number(item.quantity || 0) * unitsPerBase;
      const refundExclVat = Math.max(
        0,
        Number(item.refundAmount || 0) * (1 - voucherTaxRatio)
      );
      const unitCostForSoldUnit =
        meta?.unitCostForSoldUnit ?? Number(product?.costPrice || 0) * unitsPerBase;
      const retCogs = unitCostForSoldUnit * Number(item.quantity || 0);

      const info = getBucketKeyAndLabel(product, item.sku, item.productName);
      const bucket = ensureBucket(info);
      bucket.qtyReturned += qtyBase;
      bucket.returnsExclVat += refundExclVat;
      bucket.returnedCogs += retCogs;
    }
  }

  const rows: GrossProfitRow[] = [];
  let totalNetQty = 0;
  let totalNetSales = 0;
  let totalCogs = 0;
  let belowCostCount = 0;

  for (const b of buckets.values()) {
    const netQty = b.qtySold - b.qtyReturned;
    const netSales = b.grossSalesExclVat - b.returnsExclVat;
    const cogs = Math.max(0, b.soldCogs - b.returnedCogs);
    const grossProfit = netSales - cogs;
    const marginPct = netSales > 0 ? (grossProfit / netSales) * 100 : 0;
    const isLoss = grossProfit < -0.005;

    if (isLoss) belowCostCount += 1;

    totalNetQty += netQty;
    totalNetSales += netSales;
    totalCogs += cogs;

    rows.push({
      key: b.key,
      label: b.label,
      secondaryLabel: b.secondaryLabel,
      qtySold: b.qtySold,
      qtyReturned: b.qtyReturned,
      netQty,
      netSales,
      cogs,
      grossProfit,
      marginPct,
      isLoss,
    });
  }

  rows.sort((a, b) => b.grossProfit - a.grossProfit || b.netSales - a.netSales);

  const totalGrossProfit = totalNetSales - totalCogs;
  const overallMarginPct = totalNetSales > 0 ? (totalGrossProfit / totalNetSales) * 100 : 0;

  return {
    rows,
    totalNetQty,
    totalNetSales,
    totalCogs,
    totalGrossProfit,
    overallMarginPct,
    belowCostCount,
  };
}

interface GrossProfitSectionProps {
  summary: GrossProfitSummary;
  groupBy: GrossProfitGroupBy;
  onGroupByChange: (value: GrossProfitGroupBy) => void;
  currency: string;
  isRtl: boolean;
}

export const GrossProfitSection: React.FC<GrossProfitSectionProps> = ({
  summary,
  groupBy,
  onGroupByChange,
  currency,
  isRtl,
}) => {
  const groupLabel =
    groupBy === 'CATEGORY'
      ? isRtl
        ? 'التصنيف'
        : 'Category'
      : groupBy === 'BRAND'
        ? isRtl
          ? 'العلامة التجارية'
          : 'Brand'
        : isRtl
          ? 'الصنف'
          : 'Product';

  const headers = [
    groupLabel,
    ...(groupBy === 'PRODUCT' ? [isRtl ? 'الرمز' : 'SKU'] : []),
    isRtl ? 'الكمية المباعة' : 'Net Qty',
    isRtl ? 'صافي المبيعات (بدون ضريبة)' : 'Net Sales (Excl. VAT)',
    isRtl ? 'تكلفة البضاعة (COGS)' : 'COGS',
    isRtl ? 'مجمل الربح' : 'Gross Profit',
    isRtl ? 'نسبة الهامش %' : 'Margin %',
  ];

  const rows = summary.rows.map((row) => [
    <div key="label" className="flex items-center gap-1.5">
      <span className="font-semibold text-slate-900">{row.label}</span>
      {row.isLoss && (
        <span
          title={isRtl ? 'بيع بأقل من التكلفة' : 'Sold below cost'}
          className="inline-flex items-center gap-0.5 rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700"
        >
          <AlertCircle className="h-3 w-3" />
          {isRtl ? 'خسارة' : 'Loss'}
        </span>
      )}
    </div>,
    ...(groupBy === 'PRODUCT'
      ? [
          <span key="sku" className="font-mono text-[11px] text-slate-500">
            {row.secondaryLabel || '—'}
          </span>,
        ]
      : []),
    Number.isInteger(row.netQty) ? String(row.netQty) : row.netQty.toFixed(2),
    `${currency}${row.netSales.toFixed(2)}`,
    `${currency}${row.cogs.toFixed(2)}`,
    `${row.grossProfit < 0 ? '-' : ''}${currency}${Math.abs(row.grossProfit).toFixed(2)}`,
    `${row.marginPct.toFixed(1)}%`,
  ]);

  const profitColIndex = groupBy === 'PRODUCT' ? 5 : 4;
  const marginColIndex = groupBy === 'PRODUCT' ? 6 : 5;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">
            {isRtl ? 'تجميع حسب:' : 'Group By:'}
          </span>
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
            {(
              [
                { id: 'PRODUCT', label: isRtl ? 'الصنف' : 'Product' },
                { id: 'CATEGORY', label: isRtl ? 'التصنيف' : 'Category' },
                { id: 'BRAND', label: isRtl ? 'العلامة' : 'Brand' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onGroupByChange(opt.id)}
                className={`rounded-md px-3 py-1 transition ${
                  groupBy === opt.id
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {summary.belowCostCount > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
            <AlertCircle className="h-3.5 w-3.5" />
            {isRtl
              ? `${summary.belowCostCount} بند بهامش سالب (بيع بأقل من التكلفة)`
              : `${summary.belowCostCount} row(s) with negative margin (below cost)`}
          </span>
        )}
      </div>

      <ReportTable
        title={isRtl ? 'تحليل مجمل الربح والهامش' : 'Gross Profit & Margin Analysis'}
        subtitle={
          isRtl
            ? 'مقارنة صافي المبيعات (بدون ضريبة) مع تكلفة البضاعة المباعة'
            : 'Net sales revenue (excl. VAT) compared against cost of goods sold (COGS)'
        }
        headers={headers}
        rows={rows}
        minWidth="760px"
        isRtl={isRtl}
        emptyMessage={
          isRtl
            ? 'لا توجد مبيعات مكتملة لحساب مجمل الربح في هذه الفترة.'
            : 'No completed sales in this period to compute gross profit.'
        }
        cellClassName={(rowIndex, cellIndex) => {
          const r = summary.rows[rowIndex];
          if (cellIndex === profitColIndex) {
            return `font-mono font-bold tabular-nums ${
              r && r.grossProfit < 0 ? 'text-rose-600' : 'text-emerald-700'
            }`;
          }
          if (cellIndex === marginColIndex) {
            return `font-mono font-semibold tabular-nums ${
              r && r.marginPct < 0
                ? 'text-rose-600'
                : r && r.marginPct < 15
                  ? 'text-amber-700'
                  : 'text-emerald-700'
            }`;
          }
          if (cellIndex >= (groupBy === 'PRODUCT' ? 2 : 1)) {
            return 'font-mono tabular-nums text-slate-700';
          }
          return 'text-slate-700';
        }}
      />
    </div>
  );
};
