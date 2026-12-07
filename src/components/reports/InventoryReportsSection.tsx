import React, { useMemo } from 'react';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Package, Search } from 'lucide-react';
import type {
  GoodsReceipt,
  Product,
  PurchaseEntry,
  PurchaseReturnVoucher,
  RepackingVoucher,
  ScrapBuyingVoucher,
  Sale,
  SalesReturnVoucher,
} from '../../types/pos';
import { dateKeyFor } from './reportCalculations';
import { ReportTable } from './ReportShared';

export interface StockValuationRow {
  productId: number;
  sku: string;
  name: string;
  nameAr?: string;
  category: string;
  brand: string;
  unit: string;
  reportUnitLabel: string | null;
  stockQty: number;
  unitCost: number;
  retailPrice: number;
  costValue: number;
  retailValue: number;
  potentialMargin: number;
  marginPct: number;
  reorderLevel: number;
}

export interface StockValuationSummary {
  rows: StockValuationRow[];
  totalSkus: number;
  totalUnits: number;
  totalCostValue: number;
  totalRetailValue: number;
  totalPotentialMargin: number;
  outOfStockCount: number;
  lowStockCount: number;
}

export interface LowStockRow {
  productId: number;
  sku: string;
  name: string;
  nameAr?: string;
  category: string;
  brand: string;
  unit: string;
  stockQty: number;
  reorderLevel: number;
  suggestedReorderQty: number;
  lastSupplier: string;
  lastPurchaseCost: number;
  estimatedReorderCost: number;
  status: 'OUT' | 'LOW';
}

export interface LowStockSummary {
  rows: LowStockRow[];
  outOfStockCount: number;
  lowStockCount: number;
  totalSuggestedQty: number;
  totalEstimatedCost: number;
}

export type StockMovementType =
  | 'PURCHASE'
  | 'GRN'
  | 'SALE'
  | 'SALES_RETURN'
  | 'PURCHASE_RETURN'
  | 'REPACK_IN'
  | 'REPACK_OUT';

export interface StockMovementRow {
  id: string;
  date: string;
  sortKey: string;
  type: StockMovementType;
  documentNumber: string;
  party: string;
  qtyIn: number;
  qtyOut: number;
  runningBalance: number;
  unitCost?: number;
}

export interface StockMovementSummary {
  product: Product | null;
  openingQty: number;
  totalIn: number;
  totalOut: number;
  closingQty: number;
  currentStock: number;
  rows: StockMovementRow[];
}

function formatQty(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return Number(value.toFixed(3)).toString();
}

function getReportUnitDisplay(product: Product): string | null {
  if (!product.defaultReportUnitId || !product.multiUnits?.length) return null;
  const mu = product.multiUnits.find((u) => u.id === product.defaultReportUnitId);
  if (!mu || !mu.unitsPerBase || mu.unitsPerBase <= 0) return null;
  const converted = product.stock / mu.unitsPerBase;
  return `${formatQty(converted)} ${mu.name}`;
}

export function computeStockValuation(
  products: Product[],
  options?: {
    category?: string;
    brand?: string;
    search?: string;
    stockFilter?: 'ALL' | 'IN_STOCK' | 'OUT_OF_STOCK';
  }
): StockValuationSummary {
  const category = (options?.category || 'ALL').trim();
  const brand = (options?.brand || 'ALL').trim();
  const search = (options?.search || '').trim().toLocaleLowerCase();
  const stockFilter = options?.stockFilter || 'ALL';

  const rows: StockValuationRow[] = [];
  let totalUnits = 0;
  let totalCostValue = 0;
  let totalRetailValue = 0;
  let outOfStockCount = 0;
  let lowStockCount = 0;

  for (const product of products) {
    if (product.isActive === false || product.mergedIntoProductId) continue;

    const prodCategory = (product.category || '').trim() || 'Uncategorized';
    const prodBrand = (product.brand || '').trim() || '—';

    if (category !== 'ALL' && prodCategory !== category) continue;
    if (brand !== 'ALL' && prodBrand !== brand) continue;

    const stockQty = Number(product.stock || 0);
    if (stockFilter === 'IN_STOCK' && stockQty <= 0) continue;
    if (stockFilter === 'OUT_OF_STOCK' && stockQty > 0) continue;

    if (search) {
      const hay = `${product.sku} ${product.barcode} ${product.name} ${product.nameAr || ''} ${prodCategory} ${prodBrand}`.toLocaleLowerCase();
      if (!hay.includes(search)) continue;
    }

    const unitCost = Number(product.costPrice || 0);
    const retailPrice = Number(product.retailPrice || 0);
    const costValue = stockQty * unitCost;
    const retailValue = stockQty * retailPrice;
    const potentialMargin = retailValue - costValue;
    const marginPct = retailValue !== 0 ? (potentialMargin / retailValue) * 100 : 0;

    if (stockQty <= 0) {
      outOfStockCount += 1;
    } else if (stockQty <= Number(product.reorderLevel || 0)) {
      lowStockCount += 1;
    }

    totalUnits += stockQty;
    totalCostValue += costValue;
    totalRetailValue += retailValue;

    rows.push({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      nameAr: product.nameAr,
      category: prodCategory,
      brand: prodBrand,
      unit: product.unit || 'pcs',
      reportUnitLabel: getReportUnitDisplay(product),
      stockQty,
      unitCost,
      retailPrice,
      costValue,
      retailValue,
      potentialMargin,
      marginPct,
      reorderLevel: Number(product.reorderLevel || 0),
    });
  }

  rows.sort((a, b) => b.costValue - a.costValue || a.name.localeCompare(b.name));

  return {
    rows,
    totalSkus: rows.length,
    totalUnits,
    totalCostValue,
    totalRetailValue,
    totalPotentialMargin: totalRetailValue - totalCostValue,
    outOfStockCount,
    lowStockCount,
  };
}

export function computeLowStock(
  products: Product[],
  purchases: PurchaseEntry[],
  options?: {
    mode?: 'ALL' | 'OUT_ONLY';
    category?: string;
    search?: string;
  }
): LowStockSummary {
  const mode = options?.mode || 'ALL';
  const category = (options?.category || 'ALL').trim();
  const search = (options?.search || '').trim().toLocaleLowerCase();

  const lastPurchaseByProduct = new Map<
    number,
    { vendorName: string; unitCost: number; dateKey: string }
  >();
  const lastPurchaseBySku = new Map<
    string,
    { vendorName: string; unitCost: number; dateKey: string }
  >();

  const sortedPurchases = [...purchases].sort((a, b) =>
    (b.receivedDate || b.createdAt || '').localeCompare(a.receivedDate || a.createdAt || '')
  );

  for (const purchase of sortedPurchases) {
    const dk = dateKeyFor(purchase.receivedDate || purchase.createdAt);
    for (const item of purchase.items) {
      if (item.productId && !lastPurchaseByProduct.has(item.productId)) {
        lastPurchaseByProduct.set(item.productId, {
          vendorName: purchase.vendorName || '—',
          unitCost: Number(item.unitCost || 0),
          dateKey: dk,
        });
      }
      const skuKey = (item.sku || '').trim().toLocaleLowerCase();
      if (skuKey && !lastPurchaseBySku.has(skuKey)) {
        lastPurchaseBySku.set(skuKey, {
          vendorName: purchase.vendorName || '—',
          unitCost: Number(item.unitCost || 0),
          dateKey: dk,
        });
      }
    }
  }

  const rows: LowStockRow[] = [];
  let outOfStockCount = 0;
  let lowStockCount = 0;
  let totalSuggestedQty = 0;
  let totalEstimatedCost = 0;

  for (const product of products) {
    if (product.isActive === false || product.mergedIntoProductId) continue;

    const stockQty = Number(product.stock || 0);
    const reorderLevel = Number(product.reorderLevel || 0);
    const isOut = stockQty <= 0;
    const isLow = !isOut && reorderLevel > 0 && stockQty <= reorderLevel;

    if (mode === 'OUT_ONLY' && !isOut) continue;
    if (mode === 'ALL' && !isOut && !isLow) continue;

    const prodCategory = (product.category || '').trim() || 'Uncategorized';
    const prodBrand = (product.brand || '').trim() || '—';

    if (category !== 'ALL' && prodCategory !== category) continue;

    if (search) {
      const hay = `${product.sku} ${product.barcode} ${product.name} ${product.nameAr || ''} ${prodCategory} ${prodBrand}`.toLocaleLowerCase();
      if (!hay.includes(search)) continue;
    }

    const lastPurch =
      lastPurchaseByProduct.get(product.id) ||
      lastPurchaseBySku.get((product.sku || '').trim().toLocaleLowerCase());
    const lastPurchaseCost =
      lastPurch && lastPurch.unitCost > 0 ? lastPurch.unitCost : Number(product.costPrice || 0);
    const targetLevel = reorderLevel > 0 ? reorderLevel : 1;
    const suggestedReorderQty = Math.max(0, targetLevel - stockQty);
    const estimatedReorderCost = suggestedReorderQty * lastPurchaseCost;

    if (isOut) outOfStockCount += 1;
    else lowStockCount += 1;

    totalSuggestedQty += suggestedReorderQty;
    totalEstimatedCost += estimatedReorderCost;

    rows.push({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      nameAr: product.nameAr,
      category: prodCategory,
      brand: prodBrand,
      unit: product.unit || 'pcs',
      stockQty,
      reorderLevel,
      suggestedReorderQty,
      lastSupplier: lastPurch?.vendorName || '—',
      lastPurchaseCost,
      estimatedReorderCost,
      status: isOut ? 'OUT' : 'LOW',
    });
  }

  rows.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'OUT' ? -1 : 1;
    return b.suggestedReorderQty - a.suggestedReorderQty || a.name.localeCompare(b.name);
  });

  return {
    rows,
    outOfStockCount,
    lowStockCount,
    totalSuggestedQty,
    totalEstimatedCost,
  };
}

export function computeStockMovement(params: {
  product: Product | null;
  sales: Sale[];
  returnVouchers: SalesReturnVoucher[];
  purchases: PurchaseEntry[];
  purchaseReturnVouchers: PurchaseReturnVoucher[];
  goodsReceipts: GoodsReceipt[];
  repackings?: RepackingVoucher[];
  scrapBuyings?: ScrapBuyingVoucher[];
  startDate: string;
  endDate: string;
}): StockMovementSummary {
  const {
    product,
    sales,
    returnVouchers,
    purchases,
    purchaseReturnVouchers,
    goodsReceipts,
    repackings = [],
    scrapBuyings = [],
    startDate,
    endDate,
  } = params;

  if (!product) {
    return {
      product: null,
      openingQty: 0,
      totalIn: 0,
      totalOut: 0,
      closingQty: 0,
      currentStock: 0,
      rows: [],
    };
  }

  const normalizedSku = (product.sku || '').trim().toLocaleLowerCase();

  // Map saleItemId -> { productId, sku, unitsPerBase } to resolve Sales Return items accurately
  const saleItemLookup = new Map<
    number,
    { productId: number; sku: string; unitsPerBase: number }
  >();
  for (const sale of sales) {
    for (const item of sale.items) {
      saleItemLookup.set(item.id, {
        productId: item.productId,
        sku: (item.sku || '').trim().toLocaleLowerCase(),
        unitsPerBase: item.unitsPerBase && item.unitsPerBase > 0 ? item.unitsPerBase : 1,
      });
    }
  }

  // Avoid double-counting purchases that were converted from already-received GRNs
  const invoicedGrnPurchaseIds = new Set<number>();
  for (const grn of goodsReceipts) {
    if (grn.status === 'invoiced' && grn.linkedPurchaseId) {
      invoicedGrnPurchaseIds.add(grn.linkedPurchaseId);
    }
  }

  const allMovements: Array<Omit<StockMovementRow, 'runningBalance'>> = [];

  // 1. Goods Receipts (received or invoiced) -> IN
  for (const grn of goodsReceipts) {
    if (grn.status !== 'received' && grn.status !== 'invoiced') continue;
    const dk = dateKeyFor(grn.receiptDate || grn.createdAt);
    for (const item of grn.items) {
      const matches =
        item.productId === product.id ||
        (normalizedSku !== '' && (item.sku || '').trim().toLocaleLowerCase() === normalizedSku);
      if (!matches) continue;
      const qtyIn = Number(item.receivedQty || 0) * (item.unitsPerBase && item.unitsPerBase > 0 ? item.unitsPerBase : 1);
      if (qtyIn <= 0) continue;
      allMovements.push({
        id: `grn-${grn.id}-${item.id}`,
        date: dk,
        sortKey: `${dk}|1|${grn.createdAt}|${grn.id}`,
        type: 'GRN',
        documentNumber: grn.grnNumber,
        party: grn.vendorName || '—',
        qtyIn,
        qtyOut: 0,
        unitCost: Number(item.unitCost || 0),
      });
    }
  }

  // 1b. Temporary Scrap Buying Invoices (un-invoiced) -> IN
  for (const sb of scrapBuyings) {
    if (sb.status !== 'temporary') continue;
    const dk = dateKeyFor(sb.buyingDate || sb.createdAt);
    for (const item of sb.items) {
      const matches =
        item.productId === product.id ||
        (normalizedSku !== '' && (item.sku || '').trim().toLocaleLowerCase() === normalizedSku);
      if (!matches) continue;
      const upb = item.unitsPerBase && item.unitsPerBase > 0 ? item.unitsPerBase : 1;
      const qtyIn = Number(item.netWeight || 0) * upb;
      if (qtyIn <= 0) continue;
      allMovements.push({
        id: `scrap-${sb.id}-${item.id}`,
        date: dk,
        sortKey: `${dk}|1b|${sb.createdAt}|${sb.id}`,
        type: 'PURCHASE',
        documentNumber: sb.voucherNumber,
        party: sb.vendorName || '—',
        qtyIn,
        qtyOut: 0,
        unitCost: Number(item.rate || 0) / upb,
      });
    }
  }

  // 2. Purchases (not already counted via an invoiced GRN) -> IN
  for (const purchase of purchases) {
    if (invoicedGrnPurchaseIds.has(purchase.id)) continue;
    const dk = dateKeyFor(purchase.receivedDate || purchase.createdAt);
    for (const item of purchase.items) {
      const matches =
        item.productId === product.id ||
        (normalizedSku !== '' && (item.sku || '').trim().toLocaleLowerCase() === normalizedSku);
      if (!matches) continue;
      const qtyIn = Number(item.quantity || 0);
      if (qtyIn <= 0) continue;
      allMovements.push({
        id: `pur-${purchase.id}-${item.id}`,
        date: dk,
        sortKey: `${dk}|2|${purchase.createdAt}|${purchase.id}`,
        type: 'PURCHASE',
        documentNumber: purchase.invoiceNumber,
        party: purchase.vendorName || '—',
        qtyIn,
        qtyOut: 0,
        unitCost: Number(item.unitCost || 0),
      });
    }
  }

  // 3. Sales (COMPLETED) -> OUT
  for (const sale of sales) {
    if (sale.status !== 'COMPLETED') continue;
    const dk = dateKeyFor(sale.invoiceDate || sale.createdAt);
    for (const item of sale.items) {
      const matches =
        item.productId === product.id ||
        (normalizedSku !== '' && (item.sku || '').trim().toLocaleLowerCase() === normalizedSku);
      if (!matches) continue;
      const unitsPerBase = item.unitsPerBase && item.unitsPerBase > 0 ? item.unitsPerBase : 1;
      const qtyOut = Number(item.quantity || 0) * unitsPerBase;
      if (qtyOut <= 0) continue;
      allMovements.push({
        id: `sale-${sale.id}-${item.id}`,
        date: dk,
        sortKey: `${dk}|3|${sale.createdAt}|${sale.id}`,
        type: 'SALE',
        documentNumber: sale.receiptNumber,
        party: sale.customerName || 'Walk-in',
        qtyIn: 0,
        qtyOut,
      });
    }
  }

  // 4. Sales Returns -> IN
  for (const voucher of returnVouchers) {
    const dk = dateKeyFor(voucher.createdAt);
    for (let idx = 0; idx < voucher.items.length; idx += 1) {
      const item = voucher.items[idx];
      const linked = saleItemLookup.get(item.saleItemId);
      const matches =
        (linked && linked.productId === product.id) ||
        (normalizedSku !== '' && (item.sku || '').trim().toLocaleLowerCase() === normalizedSku);
      if (!matches) continue;
      const unitsPerBase = linked?.unitsPerBase || 1;
      const qtyIn = Number(item.quantity || 0) * unitsPerBase;
      if (qtyIn <= 0) continue;
      allMovements.push({
        id: `sret-${voucher.id}-${idx}`,
        date: dk,
        sortKey: `${dk}|4|${voucher.createdAt}|${voucher.id}`,
        type: 'SALES_RETURN',
        documentNumber: voucher.voucherNumber,
        party: item.receiptNumber ? `Ref: ${item.receiptNumber}` : voucher.cashierName || '—',
        qtyIn,
        qtyOut: 0,
      });
    }
  }

  // 5. Purchase Returns -> OUT
  for (const voucher of purchaseReturnVouchers) {
    const dk = dateKeyFor(voucher.createdAt);
    for (const item of voucher.items) {
      const matches =
        item.productId === product.id ||
        (normalizedSku !== '' && (item.sku || '').trim().toLocaleLowerCase() === normalizedSku);
      if (!matches) continue;
      const qtyOut = Number(item.quantity || 0);
      if (qtyOut <= 0) continue;
      allMovements.push({
        id: `pret-${voucher.id}-${item.id}`,
        date: dk,
        sortKey: `${dk}|5|${voucher.createdAt}|${voucher.id}`,
        type: 'PURCHASE_RETURN',
        documentNumber: voucher.voucherNumber,
        party: voucher.vendorName || '—',
        qtyIn: 0,
        qtyOut,
        unitCost: Number(item.unitCost || 0),
      });
    }
  }

  // 6. Repacking Vouchers (completed)
  for (const rpk of repackings) {
    if (rpk.status === 'cancelled') continue;
    const dk = dateKeyFor(rpk.repackDate || rpk.createdAt);
    const isSameProductMultiUnit = rpk.items.every(
      (item) => item.productId === rpk.sourceProductId
    );
    if (isSameProductMultiUnit) {
      // Only wastage reduces stock on the product (packed multi-units remain in product stock)
      if (
        rpk.wastageQty > 0 &&
        (rpk.sourceProductId === product.id ||
          (normalizedSku !== '' && (rpk.sourceSku || '').trim().toLocaleLowerCase() === normalizedSku))
      ) {
        const wastageBase = Number((rpk.wastageQty / (rpk.measurePerUnit || 1)).toFixed(4));
        if (wastageBase > 0) {
          allMovements.push({
            id: `rpk-waste-${rpk.id}`,
            date: dk,
            sortKey: `${dk}|6|${rpk.createdAt}|${rpk.id}`,
            type: 'REPACK_OUT',
            documentNumber: rpk.voucherNumber,
            party: `Repack wastage (${rpk.wastageQty} ${rpk.measureUnit || rpk.sourceUnit})`,
            qtyIn: 0,
            qtyOut: wastageBase,
            unitCost: rpk.sourceUnitCost,
          });
        }
      }
      continue;
    }
    if (
      rpk.sourceProductId === product.id ||
      (normalizedSku !== '' && (rpk.sourceSku || '').trim().toLocaleLowerCase() === normalizedSku)
    ) {
      if (rpk.sourceQty > 0) {
        allMovements.push({
          id: `rpk-out-${rpk.id}`,
          date: dk,
          sortKey: `${dk}|6|${rpk.createdAt}|${rpk.id}`,
          type: 'REPACK_OUT',
          documentNumber: rpk.voucherNumber,
          party: `${rpk.items.length} pack SKU(s)`,
          qtyIn: 0,
          qtyOut: rpk.sourceQty,
          unitCost: rpk.sourceUnitCost,
        });
      }
    }
    for (const outItem of rpk.items) {
      const matches =
        outItem.productId === product.id ||
        (normalizedSku !== '' && (outItem.sku || '').trim().toLocaleLowerCase() === normalizedSku);
      if (!matches || outItem.packCount <= 0) continue;
      allMovements.push({
        id: `rpk-in-${rpk.id}-${outItem.id}`,
        date: dk,
        sortKey: `${dk}|7|${rpk.createdAt}|${rpk.id}`,
        type: 'REPACK_IN',
        documentNumber: rpk.voucherNumber,
        party: rpk.sourceProductName || '—',
        qtyIn: outItem.packCount,
        qtyOut: 0,
        unitCost: outItem.allocatedUnitCost,
      });
    }
  }

  allMovements.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  // Derive historical opening balance anchored to product.stock
  const currentStock = Number(product.stock || 0);
  const netAll = allMovements.reduce((sum, m) => sum + m.qtyIn - m.qtyOut, 0);
  const baseInitialStock = currentStock - netAll;

  let openingQty = baseInitialStock;
  const periodMovements: Array<Omit<StockMovementRow, 'runningBalance'>> = [];

  for (const m of allMovements) {
    if (startDate && m.date < startDate) {
      openingQty += m.qtyIn - m.qtyOut;
    } else if (!endDate || m.date <= endDate) {
      periodMovements.push(m);
    }
  }

  let running = openingQty;
  let totalIn = 0;
  let totalOut = 0;
  const rows: StockMovementRow[] = periodMovements.map((m) => {
    running += m.qtyIn - m.qtyOut;
    totalIn += m.qtyIn;
    totalOut += m.qtyOut;
    return {
      ...m,
      runningBalance: running,
    };
  });

  return {
    product,
    openingQty,
    totalIn,
    totalOut,
    closingQty: running,
    currentStock,
    rows,
  };
}

export function movementTypeLabel(type: StockMovementType, isRtl: boolean): string {
  switch (type) {
    case 'PURCHASE':
      return isRtl ? 'مشتريات' : 'Purchase';
    case 'GRN':
      return isRtl ? 'سند استلام (GRN)' : 'Goods Receipt';
    case 'SALE':
      return isRtl ? 'مبيعات' : 'Sale';
    case 'SALES_RETURN':
      return isRtl ? 'مرتجع مبيعات' : 'Sales Return';
    case 'PURCHASE_RETURN':
      return isRtl ? 'مرتجع مشتريات' : 'Purchase Return';
    case 'REPACK_IN':
      return isRtl ? 'إعادة تعبئة (وارد)' : 'Repack In';
    case 'REPACK_OUT':
      return isRtl ? 'إعادة تعبئة (صادر)' : 'Repack Out';
  }
}

interface StockValuationSectionProps {
  products: Product[];
  summary: StockValuationSummary;
  categoryFilter: string;
  onCategoryFilterChange: (value: string) => void;
  brandFilter: string;
  onBrandFilterChange: (value: string) => void;
  stockFilter: 'ALL' | 'IN_STOCK' | 'OUT_OF_STOCK';
  onStockFilterChange: (value: 'ALL' | 'IN_STOCK' | 'OUT_OF_STOCK') => void;
  search: string;
  onSearchChange: (value: string) => void;
  currency: string;
  isRtl: boolean;
}

export const StockValuationSection: React.FC<StockValuationSectionProps> = ({
  products,
  summary,
  categoryFilter,
  onCategoryFilterChange,
  brandFilter,
  onBrandFilterChange,
  stockFilter,
  onStockFilterChange,
  search,
  onSearchChange,
  currency,
  isRtl,
}) => {
  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.isActive === false || p.mergedIntoProductId) continue;
      set.add((p.category || '').trim() || 'Uncategorized');
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const brands = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.isActive === false || p.mergedIntoProductId) continue;
      const b = (p.brand || '').trim();
      if (b) set.add(b);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const headers = [
    isRtl ? 'الرمز' : 'SKU',
    isRtl ? 'الصنف' : 'Product',
    isRtl ? 'التصنيف' : 'Category',
    isRtl ? 'العلامة' : 'Brand',
    isRtl ? 'الكمية المتوفرة' : 'Stock Qty',
    isRtl ? 'سعر التكلفة' : 'Unit Cost',
    isRtl ? 'سعر البيع' : 'Retail Price',
    isRtl ? 'قيمة التكلفة' : 'Cost Value',
    isRtl ? 'قيمة البيع' : 'Retail Value',
    isRtl ? 'الهامش المتوقع' : 'Est. Margin',
  ];

  const rows = summary.rows.map((row) => [
    <span key="sku" className="font-mono text-[11px] text-slate-600">
      {row.sku || '—'}
    </span>,
    <div key="name" className="min-w-[140px]">
      <div className="font-semibold text-slate-900">
        {isRtl && row.nameAr ? row.nameAr : row.name}
      </div>
      {isRtl && row.nameAr && row.name !== row.nameAr && (
        <div className="text-[10px] text-slate-400">{row.name}</div>
      )}
    </div>,
    row.category,
    row.brand,
    <div key="qty" className="font-mono font-semibold tabular-nums">
      <span
        className={
          row.stockQty <= 0
            ? 'text-rose-600'
            : row.reorderLevel > 0 && row.stockQty <= row.reorderLevel
              ? 'text-amber-600'
              : 'text-slate-900'
        }
      >
        {formatQty(row.stockQty)} {row.unit}
      </span>
      {row.reportUnitLabel && (
        <span className="ml-1.5 text-[10px] font-normal text-slate-400">
          ({row.reportUnitLabel})
        </span>
      )}
    </div>,
    `${currency}${row.unitCost.toFixed(2)}`,
    `${currency}${row.retailPrice.toFixed(2)}`,
    `${currency}${row.costValue.toFixed(2)}`,
    `${currency}${row.retailValue.toFixed(2)}`,
    `${currency}${row.potentialMargin.toFixed(2)} (${row.marginPct.toFixed(1)}%)`,
  ]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={isRtl ? 'بحث بالاسم أو الرمز أو الباركود...' : 'Search by name, SKU, or barcode...'}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => onCategoryFilterChange(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-blue-500"
        >
          <option value="ALL">{isRtl ? 'كل التصنيفات' : 'All Categories'}</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
        {brands.length > 0 && (
          <select
            value={brandFilter}
            onChange={(e) => onBrandFilterChange(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-blue-500"
          >
            <option value="ALL">{isRtl ? 'كل العلامات' : 'All Brands'}</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        )}
        <select
          value={stockFilter}
          onChange={(e) =>
            onStockFilterChange(e.target.value as 'ALL' | 'IN_STOCK' | 'OUT_OF_STOCK')
          }
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-blue-500"
        >
          <option value="ALL">{isRtl ? 'كل الأصناف' : 'All Stock Status'}</option>
          <option value="IN_STOCK">{isRtl ? 'متوفر فقط (> 0)' : 'In Stock Only (> 0)'}</option>
          <option value="OUT_OF_STOCK">{isRtl ? 'نفد المخزون (≤ 0)' : 'Out of Stock (≤ 0)'}</option>
        </select>
      </div>

      <ReportTable
        title={isRtl ? 'تقييم المخزون والكميات المتوفرة' : 'Stock Valuation & On-Hand Inventory'}
        subtitle={
          isRtl
            ? `تقييم فوري للمخزون بسعر التكلفة وسعر البيع (${summary.totalSkus} صنف)`
            : `Live inventory valuation at cost and retail (${summary.totalSkus} SKUs)`
        }
        headers={headers}
        rows={rows}
        minWidth="940px"
        isRtl={isRtl}
        emptyMessage={
          isRtl ? 'لا توجد أصناف مطابقة لمعايير التصفية.' : 'No products match the selected filters.'
        }
        cellClassName={(rowIndex, cellIndex) => {
          if (cellIndex === 7) return 'font-mono font-bold tabular-nums text-slate-900';
          if (cellIndex === 8) return 'font-mono font-semibold tabular-nums text-blue-700';
          if (cellIndex === 9) {
            const r = summary.rows[rowIndex];
            return `font-mono font-semibold tabular-nums ${
              r && r.potentialMargin < 0 ? 'text-rose-600' : 'text-emerald-700'
            }`;
          }
          if (cellIndex >= 5) return 'font-mono tabular-nums text-slate-700';
          return 'text-slate-700';
        }}
      />
    </div>
  );
};

interface LowStockSectionProps {
  products: Product[];
  summary: LowStockSummary;
  mode: 'ALL' | 'OUT_ONLY';
  onModeChange: (value: 'ALL' | 'OUT_ONLY') => void;
  categoryFilter: string;
  onCategoryFilterChange: (value: string) => void;
  search: string;
  onSearchChange: (value: string) => void;
  currency: string;
  isRtl: boolean;
}

export const LowStockSection: React.FC<LowStockSectionProps> = ({
  products,
  summary,
  mode,
  onModeChange,
  categoryFilter,
  onCategoryFilterChange,
  search,
  onSearchChange,
  currency,
  isRtl,
}) => {
  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.isActive === false || p.mergedIntoProductId) continue;
      set.add((p.category || '').trim() || 'Uncategorized');
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const headers = [
    isRtl ? 'الحالة' : 'Status',
    isRtl ? 'الرمز' : 'SKU',
    isRtl ? 'الصنف' : 'Product',
    isRtl ? 'التصنيف' : 'Category',
    isRtl ? 'المخزون الحالي' : 'Current Stock',
    isRtl ? 'حد إعادة الطلب' : 'Reorder Level',
    isRtl ? 'الكمية المقترحة' : 'Suggested Qty',
    isRtl ? 'آخر مورد' : 'Last Supplier',
    isRtl ? 'آخر تكلفة' : 'Last Cost',
    isRtl ? 'التكلفة التقديرية' : 'Est. Reorder Cost',
  ];

  const rows = summary.rows.map((row) => [
    <span
      key="status"
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
        row.status === 'OUT'
          ? 'bg-rose-100 text-rose-700'
          : 'bg-amber-100 text-amber-800'
      }`}
    >
      <AlertTriangle className="h-3 w-3" />
      {row.status === 'OUT'
        ? isRtl
          ? 'نفد'
          : 'OUT'
        : isRtl
          ? 'منخفض'
          : 'LOW'}
    </span>,
    <span key="sku" className="font-mono text-[11px] text-slate-600">
      {row.sku || '—'}
    </span>,
    <span key="name" className="font-semibold text-slate-900">
      {isRtl && row.nameAr ? row.nameAr : row.name}
    </span>,
    row.category,
    `${formatQty(row.stockQty)} ${row.unit}`,
    `${formatQty(row.reorderLevel)} ${row.unit}`,
    `${formatQty(row.suggestedReorderQty)} ${row.unit}`,
    row.lastSupplier,
    `${currency}${row.lastPurchaseCost.toFixed(2)}`,
    `${currency}${row.estimatedReorderCost.toFixed(2)}`,
  ]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={isRtl ? 'بحث في الأصناف المنخفضة...' : 'Search low-stock items...'}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => onCategoryFilterChange(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-blue-500"
        >
          <option value="ALL">{isRtl ? 'كل التصنيفات' : 'All Categories'}</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
        <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => onModeChange('ALL')}
            className={`rounded-md px-2.5 py-1 transition ${
              mode === 'ALL' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {isRtl ? 'الكل (منخفض + نافد)' : 'All Low & Out'}
          </button>
          <button
            type="button"
            onClick={() => onModeChange('OUT_ONLY')}
            className={`rounded-md px-2.5 py-1 transition ${
              mode === 'OUT_ONLY'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {isRtl ? 'النافد فقط' : 'Out of Stock Only'}
          </button>
        </div>
      </div>

      <ReportTable
        title={isRtl ? 'تقرير المخزون المنخفض وإعادة الطلب' : 'Low Stock & Reorder Report'}
        subtitle={
          isRtl
            ? 'الأصناف التي وصلت إلى حد إعادة الطلب أو نفدت من المخزون'
            : 'Products at or below their reorder level, prioritized for purchasing'
        }
        headers={headers}
        rows={rows}
        minWidth="920px"
        isRtl={isRtl}
        emptyMessage={
          isRtl
            ? 'رائع! لا توجد أصناف منخفضة أو نافدة حالياً.'
            : 'All stock levels are healthy — no items below reorder level.'
        }
        cellClassName={(rowIndex, cellIndex) => {
          const r = summary.rows[rowIndex];
          if (cellIndex === 4) {
            return `font-mono font-bold tabular-nums ${
              r?.status === 'OUT' ? 'text-rose-600' : 'text-amber-700'
            }`;
          }
          if (cellIndex === 6) return 'font-mono font-bold tabular-nums text-blue-700';
          if (cellIndex === 9) return 'font-mono font-bold tabular-nums text-slate-900';
          if (cellIndex === 5 || cellIndex === 8) return 'font-mono tabular-nums text-slate-700';
          return 'text-slate-700';
        }}
      />
    </div>
  );
};

interface StockMovementSectionProps {
  products: Product[];
  selectedProductId: number | null;
  onSelectProductId: (id: number | null) => void;
  summary: StockMovementSummary;
  isRtl: boolean;
}

export const StockMovementSection: React.FC<StockMovementSectionProps> = ({
  products,
  selectedProductId,
  onSelectProductId,
  summary,
  isRtl,
}) => {
  const activeProducts = useMemo(
    () =>
      products
        .filter((p) => p.isActive !== false && !p.mergedIntoProductId)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [products]
  );

  const unit = summary.product?.unit || 'pcs';

  const headers = [
    isRtl ? 'التاريخ' : 'Date',
    isRtl ? 'نوع الحركة' : 'Movement Type',
    isRtl ? 'رقم المستند' : 'Document #',
    isRtl ? 'الطرف / البيان' : 'Party / Reference',
    isRtl ? 'وارد (+)' : 'Qty In (+)',
    isRtl ? 'صادر (-)' : 'Qty Out (-)',
    isRtl ? 'الرصيد التراكمي' : 'Running Balance',
  ];

  const rows = summary.rows.map((row) => [
    row.date,
    <span
      key="type"
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
        row.qtyIn > 0
          ? 'bg-emerald-50 text-emerald-700'
          : 'bg-rose-50 text-rose-700'
      }`}
    >
      {row.qtyIn > 0 ? (
        <ArrowDownLeft className="h-3 w-3" />
      ) : (
        <ArrowUpRight className="h-3 w-3" />
      )}
      {movementTypeLabel(row.type, isRtl)}
    </span>,
    <span key="doc" className="font-mono text-[11px] font-semibold text-slate-800">
      {row.documentNumber}
    </span>,
    row.party,
    row.qtyIn > 0 ? `+${formatQty(row.qtyIn)} ${unit}` : '—',
    row.qtyOut > 0 ? `-${formatQty(row.qtyOut)} ${unit}` : '—',
    `${formatQty(row.runningBalance)} ${unit}`,
  ]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex min-w-[260px] flex-1 items-center gap-2">
          <Package className="h-4 w-4 shrink-0 text-blue-600" />
          <label className="text-xs font-semibold text-slate-700 whitespace-nowrap">
            {isRtl ? 'اختر الصنف:' : 'Select Product:'}
          </label>
          <select
            value={selectedProductId ?? ''}
            onChange={(e) =>
              onSelectProductId(e.target.value ? Number(e.target.value) : null)
            }
            className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
          >
            <option value="">
              {isRtl ? '— اختر صنفاً لعرض بطاقة الصنف —' : '— Choose a product to inspect bin card —'}
            </option>
            {activeProducts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku ? `[${p.sku}] ` : ''}
                {isRtl && p.nameAr ? p.nameAr : p.name} ({formatQty(p.stock)} {p.unit})
              </option>
            ))}
          </select>
        </div>

        {summary.product && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono font-semibold text-slate-700">
              {isRtl ? 'رصيد افتتاحي:' : 'Opening:'} {formatQty(summary.openingQty)} {unit}
            </span>
            <span className="rounded-lg bg-blue-50 px-2.5 py-1 font-mono font-bold text-blue-700">
              {isRtl ? 'رصيد ختامي:' : 'Closing:'} {formatQty(summary.closingQty)} {unit}
            </span>
          </div>
        )}
      </div>

      {summary.product ? (
        <ReportTable
          title={
            isRtl
              ? `بطاقة حركة الصنف — ${summary.product.nameAr || summary.product.name}`
              : `Item Stock Card — ${summary.product.name}`
          }
          subtitle={
            isRtl
              ? `الرمز: ${summary.product.sku || '—'} | الرصيد الحالي في النظام: ${formatQty(summary.currentStock)} ${unit}`
              : `SKU: ${summary.product.sku || '—'} | Live System Stock: ${formatQty(summary.currentStock)} ${unit}`
          }
          headers={headers}
          rows={rows}
          minWidth="780px"
          isRtl={isRtl}
          emptyMessage={
            isRtl
              ? 'لا توجد حركات مخزون لهذا الصنف في الفترة المحددة.'
              : 'No stock movements recorded for this product in the selected period.'
          }
          cellClassName={(_, cellIndex) => {
            if (cellIndex === 4) return 'font-mono font-semibold tabular-nums text-emerald-700';
            if (cellIndex === 5) return 'font-mono font-semibold tabular-nums text-rose-600';
            if (cellIndex === 6) return 'font-mono font-bold tabular-nums text-slate-900';
            return 'text-slate-700';
          }}
        />
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <Package className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">
            {isRtl
              ? 'اختر صنفاً من القائمة أعلاه لعرض بطاقة حركة المخزون'
              : 'Select a product above to view its chronological Stock Card'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {isRtl
              ? 'يتتبع هذا التقرير المشتريات وسندات الاستلام والمبيعات والمرتجعات مع الرصيد التراكمي.'
              : 'Tracks Purchases, Goods Receipts, Sales, Sales Returns, and Purchase Returns with running balance.'}
          </p>
        </div>
      )}
    </div>
  );
};
