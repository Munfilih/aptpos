import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Boxes,
  CheckCircle2,
  History,
  Loader2,
  PackagePlus,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CreateRepackingInput,
  Product,
  ProductMultiUnit,
  RepackingVoucher,
  StoreSettings,
} from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { toLocalDateKey } from '../utils/dateFilters';
import { matchesSearchTerms } from '../utils/searchTerms';
import { AppDateInput } from './AppDateInput';

export interface RepackingBarcodePrefillItem {
  productId: number;
  unitId?: string;
  unitName?: string;
  unitsPerBase?: number;
  barcodeValue?: string;
  price?: number;
  copies: number;
  packingDate: string;
  expiryDate: string;
}

interface RepackingViewProps {
  products: Product[];
  repackings: RepackingVoucher[];
  settings: StoreSettings;
  currentUserName: string;
  onCreateRepacking: (input: CreateRepackingInput) => Promise<RepackingVoucher>;
  onCancelRepacking: (id: number) => Promise<RepackingVoucher>;
  onPrintLabels: (items: RepackingBarcodePrefillItem[]) => void;
}

interface OutputPackRow {
  rowId: number;
  packWeight: string;
  unitName: string;
  packCount: string;
  retailPrice: string;
  priceEdited: boolean;
}

const MEASURE_UNITS = ['Kg', 'Litre', 'g', 'ml', 'Pcs'] as const;

function addDaysIso(baseIso: string, days: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(baseIso)
    ? new Date(`${baseIso}T00:00:00`)
    : new Date();
  base.setDate(base.getDate() + days);
  return toLocalDateKey(base);
}

function detectMeasureFromProduct(product: Product): { measure: number; unit: string } {
  const name = `${product.name || ''} ${product.nameAr || ''}`;
  const match = name.match(/(\d+(?:\.\d+)?)\s*(kg|kgs|kilogram|l|ltr|litre|liter|g|gm|gram|ml)\b/i);
  if (match) {
    const num = Number(match[1]);
    const rawUnit = match[2].toLowerCase();
    const unit =
      rawUnit.startsWith('k')
        ? 'Kg'
        : rawUnit === 'l' || rawUnit.startsWith('lt') || rawUnit.startsWith('li')
          ? 'Litre'
          : rawUnit === 'ml'
            ? 'ml'
            : 'g';
    if (Number.isFinite(num) && num > 0) {
      return { measure: num, unit };
    }
  }
  const u = (product.unit || '').trim();
  if (/^kg/i.test(u)) return { measure: 1, unit: 'Kg' };
  if (/^(l|ltr|lit)/i.test(u)) return { measure: 1, unit: 'Litre' };
  if (/^ml/i.test(u)) return { measure: 1, unit: 'ml' };
  if (/^g/i.test(u)) return { measure: 1, unit: 'g' };
  return { measure: 1, unit: 'Kg' };
}

function findMatchingMultiUnit(
  multiUnits: ProductMultiUnit[] | undefined,
  packLabel: string,
  unitsPerBase: number
): ProductMultiUnit | undefined {
  if (!multiUnits || multiUnits.length === 0) return undefined;
  const norm = (s: string) => s.trim().toLocaleLowerCase();
  return multiUnits.find(
    (u) =>
      norm(u.name) === norm(packLabel) ||
      (unitsPerBase > 0 && Math.abs((Number(u.unitsPerBase) || 0) - unitsPerBase) < 0.00001)
  );
}

interface SearchableProductComboboxProps {
  products: Product[];
  value: number | '';
  onChange: (productId: number | '') => void;
  placeholder: string;
  currency: string;
  decimals: number;
  isRtl: boolean;
}

const SearchableProductCombobox: React.FC<SearchableProductComboboxProps> = ({
  products,
  value,
  onChange,
  placeholder,
  currency,
  decimals,
  isRtl,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const selectedProduct = useMemo(
    () => (value === '' ? null : products.find((p) => p.id === value) ?? null),
    [products, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return products.slice(0, 60);
    return products
      .filter((p) =>
        matchesSearchTerms(q, [
          p.name,
          p.nameAr || '',
          p.sku || '',
          p.barcode || '',
          p.category || '',
          p.brand || '',
          ...(p.additionalBarcodes || []).map((b) => b.barcode),
        ])
      )
      .slice(0, 60);
  }, [products, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, isOpen]);

  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeEl = listRef.current.children[activeIndex] as HTMLElement | undefined;
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [isOpen]);

  const displayLabel = selectedProduct
    ? `${selectedProduct.sku ? `[${selectedProduct.sku}] ` : ''}${
        isRtl && selectedProduct.nameAr ? selectedProduct.nameAr : selectedProduct.name
      }`
    : '';

  const selectProduct = (p: Product) => {
    onChange(p.id);
    setIsOpen(false);
    setQuery('');
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute start-2.5 h-3.5 w-3.5 text-slate-400" />
        <input
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          autoComplete="off"
          value={isOpen ? query : displayLabel}
          placeholder={isOpen && displayLabel ? displayLabel : placeholder}
          onFocus={() => {
            setQuery('');
            setIsOpen(true);
          }}
          onClick={() => {
            if (!isOpen) {
              setQuery('');
              setIsOpen(true);
            }
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (!isOpen) {
                setIsOpen(true);
                return;
              }
              setActiveIndex((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter' && isOpen) {
              e.preventDefault();
              if (filtered[activeIndex]) {
                selectProduct(filtered[activeIndex]);
              }
            } else if (e.key === 'Escape') {
              setIsOpen(false);
              setQuery('');
            }
          }}
          className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 ps-8 pe-7 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
        />
        {selectedProduct && !isOpen && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
              setQuery('');
            }}
            className="absolute end-2 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
            aria-label={isRtl ? 'مسح' : 'Clear'}
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>

      {isOpen && (
        <div
          ref={listRef}
          role="listbox"
          className="absolute inset-x-0 top-full z-[90] mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl"
        >
          {filtered.length > 0 ? (
            filtered.map((p, idx) => (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => selectProduct(p)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-start text-xs transition-colors ${
                  idx === activeIndex
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-800 hover:bg-slate-100'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">
                    {isRtl && p.nameAr ? p.nameAr : p.name}
                  </div>
                  <div
                    className={`truncate font-mono text-[10px] ${
                      idx === activeIndex ? 'text-blue-100' : 'text-slate-400'
                    }`}
                  >
                    {p.sku || p.barcode || `#${p.id}`}
                    {p.multiUnits && p.multiUnits.length > 0
                      ? ` · ${p.multiUnits.length} ${isRtl ? 'وحدات' : 'multi-units'}`
                      : ''}
                  </div>
                </div>
                <div
                  className={`shrink-0 text-end font-mono text-[10px] ${
                    idx === activeIndex ? 'text-blue-100' : 'text-slate-500'
                  }`}
                >
                  <div className="font-bold">
                    {p.stock} {p.unit}
                  </div>
                  <div>
                    {currency} {p.costPrice.toFixed(decimals)}
                  </div>
                </div>
              </button>
            ))
          ) : (
            <div className="px-3 py-4 text-center text-xs text-slate-400">
              {isRtl ? 'لا توجد أصناف مطابقة.' : 'No matching products.'}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const RepackingView: React.FC<RepackingViewProps> = ({
  products,
  repackings,
  settings,
  currentUserName,
  onCreateRepacking,
  onCancelRepacking,
  onPrintLabels,
}) => {
  const { isRtl } = useLanguage();
  const text = (en: string, ar: string) => (isRtl ? ar : en);
  const currency = settings.currencySymbol || 'SAR';
  const decimals = settings.decimalPoints ?? 2;

  const activeProducts = useMemo(
    () =>
      products
        .filter((p) => p.isActive !== false && !p.mergedIntoProductId)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [products]
  );

  const [activeTab, setActiveTab] = useState<'new' | 'history'>('new');
  const today = toLocalDateKey(new Date());

  const [sourceProductId, setSourceProductId] = useState<number | ''>('');
  const [sourceQtyText, setSourceQtyText] = useState('1');
  const [measurePerUnitText, setMeasurePerUnitText] = useState('40');
  const [measureUnit, setMeasureUnit] = useState<string>('Kg');
  const [wastageQtyText, setWastageQtyText] = useState('0');
  const [packingCostText, setPackingCostText] = useState('0');
  const [repackDate, setRepackDate] = useState(today);
  const [packingDate, setPackingDate] = useState(today);
  const [expiryDate, setExpiryDate] = useState(() => addDaysIso(today, 90));
  const [batchNumber, setBatchNumber] = useState('');
  const [notes, setNotes] = useState('');

  const [rows, setRows] = useState<OutputPackRow[]>([
    { rowId: 1, packWeight: '1', unitName: '1 Kg', packCount: '10', retailPrice: '', priceEdited: false },
  ]);
  const [nextRowId, setNextRowId] = useState(2);

  const [saving, setSaving] = useState(false);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successVoucher, setSuccessVoucher] = useState<RepackingVoucher | null>(null);

  const sourceProduct = useMemo(
    () =>
      sourceProductId === ''
        ? null
        : activeProducts.find((p) => p.id === sourceProductId) ?? null,
    [activeProducts, sourceProductId]
  );

  const handleSelectSourceProduct = (nextId: number | '') => {
    setSourceProductId(nextId);
    if (nextId === '') return;
    const prod = activeProducts.find((p) => p.id === nextId);
    if (!prod) return;
    const detected = detectMeasureFromProduct(prod);
    setSourceQtyText('1');
    setMeasurePerUnitText(String(detected.measure));
    setMeasureUnit(detected.unit);
    setRows([
      {
        rowId: 1,
        packWeight: '1',
        unitName: `1 ${detected.unit}`,
        packCount: String(Math.max(1, Math.min(10, Math.floor(detected.measure)))),
        retailPrice: '',
        priceEdited: false,
      },
    ]);
    setNextRowId(2);
  };

  const sourceQty = Math.max(0, Number(sourceQtyText) || 0);
  const measurePerUnit = Math.max(0.0001, Number(measurePerUnitText) || 1);
  const totalAvailableMeasure = Number((sourceQty * measurePerUnit).toFixed(4));
  const wastageQty = Math.max(0, Number(wastageQtyText) || 0);
  const packingCost = Math.max(0, Number(packingCostText) || 0);
  const sourceUnitCost = sourceProduct?.costPrice ?? 0;
  const sourceRetailPrice = sourceProduct?.retailPrice ?? 0;
  const sourceBaseUnit = sourceProduct?.unit || 'Bag';

  const totalOutputWeight = useMemo(
    () =>
      Number(
        rows
          .reduce((sum, r) => {
            const w = Math.max(0, Number(r.packWeight) || 0);
            const c = Math.max(0, Math.floor(Number(r.packCount) || 0));
            return sum + w * c;
          }, 0)
          .toFixed(4)
      ),
    [rows]
  );

  const totalPacks = useMemo(
    () => rows.reduce((sum, r) => sum + Math.max(0, Math.floor(Number(r.packCount) || 0)), 0),
    [rows]
  );

  const unallocatedMeasure = Number((totalAvailableMeasure - totalOutputWeight - wastageQty).toFixed(4));
  const isOverPacked = unallocatedMeasure < -0.001;
  const totalProductionCost = sourceQty * sourceUnitCost + packingCost;
  const costPerUnitMeasure =
    totalOutputWeight > 0
      ? totalProductionCost / totalOutputWeight
      : totalAvailableMeasure > 0
        ? totalProductionCost / totalAvailableMeasure
        : 0;

  const getSuggestedPrice = (packWeight: number, existingMu?: ProductMultiUnit): number => {
    if (existingMu && existingMu.price !== null && existingMu.price !== undefined) {
      return Number(existingMu.price);
    }
    const unitsPerBase = packWeight / measurePerUnit;
    if (sourceRetailPrice > 0) {
      return Number((sourceRetailPrice * unitsPerBase).toFixed(decimals));
    }
    return Number((costPerUnitMeasure * packWeight * 1.25).toFixed(decimals));
  };

  const handleAddPackPreset = (weight: number) => {
    const label = `${weight} ${measureUnit}`;
    const defaultCount =
      unallocatedMeasure >= weight
        ? Math.max(1, Math.floor(unallocatedMeasure / weight))
        : 1;
    setRows((prev) => [
      ...prev,
      {
        rowId: nextRowId,
        packWeight: String(weight),
        unitName: label,
        packCount: String(defaultCount),
        retailPrice: '',
        priceEdited: false,
      },
    ]);
    setNextRowId((n) => n + 1);
  };

  const handleRemoveRow = (rowId: number) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.rowId !== rowId) : prev));
  };

  const resetForm = () => {
    setSourceProductId('');
    setSourceQtyText('1');
    setMeasurePerUnitText('40');
    setMeasureUnit('Kg');
    setWastageQtyText('0');
    setPackingCostText('0');
    setBatchNumber('');
    setNotes('');
    setRows([
      { rowId: 1, packWeight: '1', unitName: '1 Kg', packCount: '10', retailPrice: '', priceEdited: false },
    ]);
    setNextRowId(2);
    setError(null);
  };

  const triggerLabelsForVoucher = (voucher: RepackingVoucher) => {
    const items: RepackingBarcodePrefillItem[] = voucher.items.map((it) => ({
      productId: it.productId,
      unitId: it.unitId,
      unitName: it.unitName || `${it.packWeight} ${voucher.measureUnit || 'Kg'}`,
      unitsPerBase: it.unitsPerBase || Number((it.packWeight / (voucher.measurePerUnit || 1)).toFixed(6)),
      barcodeValue: it.barcode,
      price: it.retailPrice,
      copies: it.packCount,
      packingDate: voucher.packingDate || voucher.repackDate,
      expiryDate: voucher.expiryDate || '',
    }));
    onPrintLabels(items);
  };

  const handleSave = async (andPrintLabels: boolean) => {
    setError(null);
    setSuccessVoucher(null);

    if (sourceProductId === '' || !sourceProduct) {
      setError(text('Select a product to repack.', 'يرجى اختيار الصنف المراد إعادة تعبئته.'));
      return;
    }
    if (sourceQty <= 0 || measurePerUnit <= 0) {
      setError(text('Enter valid quantity and content measure.', 'أدخل كمية وحجم تعبئة صحيحين.'));
      return;
    }
    const validItems = rows
      .filter((r) => Number(r.packWeight) > 0 && Math.floor(Number(r.packCount)) > 0)
      .map((r) => {
        const w = Number(r.packWeight);
        const label = (r.unitName || `${w} ${measureUnit}`).trim();
        const upb = Number((w / measurePerUnit).toFixed(6));
        const existingMu = findMatchingMultiUnit(sourceProduct.multiUnits, label, upb);
        const resolvedPrice =
          r.priceEdited && r.retailPrice.trim() !== '' && Number.isFinite(Number(r.retailPrice))
            ? Number(r.retailPrice)
            : getSuggestedPrice(w, existingMu);
        return {
          productId: sourceProduct.id,
          unitId: existingMu?.id,
          unitName: label,
          packWeight: w,
          packCount: Math.floor(Number(r.packCount)),
          retailPrice: resolvedPrice,
        };
      });

    if (validItems.length === 0) {
      setError(text('Add at least one valid pack size.', 'أضف مقاس عبوة واحد على الأقل.'));
      return;
    }
    if (isOverPacked) {
      setError(
        text(
          'Total packed weight + wastage cannot exceed available bulk content.',
          'إجمالي وزن العبوات + الهدر لا يمكن أن يتجاوز الكمية المتاحة.'
        )
      );
      return;
    }

    setSaving(true);
    try {
      const created = await onCreateRepacking({
        repackDate,
        sourceProductId: sourceProduct.id,
        sourceQty,
        measurePerUnit,
        measureUnit,
        wastageQty,
        packingCost,
        packingDate,
        expiryDate,
        batchNumber: batchNumber.trim() || undefined,
        notes: notes.trim() || undefined,
        createdBy: currentUserName,
        items: validItems,
      });
      setSuccessVoucher(created);
      resetForm();
      if (andPrintLabels) {
        triggerLabelsForVoucher(created);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save repacking voucher.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelVoucher = async (voucher: RepackingVoucher) => {
    if (voucher.status === 'cancelled' || cancellingId !== null) return;
    setCancellingId(voucher.id);
    setError(null);
    try {
      await onCancelRepacking(voucher.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel repacking voucher.');
    } finally {
      setCancellingId(null);
    }
  };

  const quickPresets =
    measureUnit === 'g' || measureUnit === 'ml'
      ? [100, 250, 500, 1000]
      : [0.5, 1, 2, 5];

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-slate-50"
    >
      {/* Top Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3.5">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-700 text-white shadow-xs">
            <Boxes className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-base font-extrabold text-slate-900">
              {text('Repacking & Multi-Unit Labeling', 'إعادة التعبئة والملصقات (متعدد الوحدات)')}
            </h1>
            <p className="text-xs text-slate-500">
              {text(
                'Pick bulk item (e.g. Basmati 40kg), set 40 Kg, split into 1Kg / 2Kg / 5Kg packs — Multi-Units & Barcodes auto-created!',
                'اختر صنف الجملة (مثل بسمتي 40 كجم)، حدد 40 كجم، قسّمها إلى عبوات 1 / 2 / 5 كجم مع إنشاء الوحدات والباركود تلقائياً'
              )}
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveTab('new')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition ${
              activeTab === 'new'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <PackagePlus className="h-3.5 w-3.5" />
            <span>{text('New Repack', 'إعادة تعبئة جديدة')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition ${
              activeTab === 'history'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>
              {text('History', 'السجل')} ({repackings.length})
            </span>
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-6">
        <div className="mx-auto max-w-[1280px] space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successVoucher && activeTab === 'new' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>
                  {text(
                    `Repacking ${successVoucher.voucherNumber} saved! Multi-units & barcodes are ready on ${successVoucher.sourceProductName}.`,
                    `تم حفظ سند إعادة التعبئة ${successVoucher.voucherNumber} وتجهيز الوحدات المتعددة والباركود على ${successVoucher.sourceProductName}.`
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => triggerLabelsForVoucher(successVoucher)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
              >
                <Barcode className="h-3.5 w-3.5" />
                <span>{text('Print Pack Labels', 'طباعة ملصقات العبوات')}</span>
              </button>
            </div>
          )}

          {activeTab === 'new' ? (
            <div className="space-y-4">
              {/* 1. BULK ITEM & MEASURE */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="mb-3 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  {text('1. Select Item & Bulk Content', '1. اختر الصنف وحجم التعبئة')}
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12">
                  <div className="space-y-1 text-xs font-semibold text-slate-700 sm:col-span-2 lg:col-span-5">
                    <span>{text('Item to Repack *', 'الصنف المراد إعادة تعبئته *')}</span>
                    <SearchableProductCombobox
                      products={activeProducts}
                      value={sourceProductId}
                      onChange={handleSelectSourceProduct}
                      placeholder={text(
                        'Search item (e.g. Basmati 40kg)...',
                        'ابحث عن الصنف (مثلاً بسمتي 40 كجم)...'
                      )}
                      currency={currency}
                      decimals={decimals}
                      isRtl={isRtl}
                    />
                  </div>

                  <label className="space-y-1 text-xs font-semibold text-slate-700 lg:col-span-2">
                    <span>
                      {text(`Qty (${sourceBaseUnit}) *`, `الكمية (${sourceBaseUnit}) *`)}
                    </span>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={sourceQtyText}
                      onChange={(e) => setSourceQtyText(e.target.value)}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-sm font-bold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1 text-xs font-semibold text-slate-700 lg:col-span-2">
                    <span>{text('Count / Content *', 'الوزن / السعة *')}</span>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={measurePerUnitText}
                      onChange={(e) => setMeasurePerUnitText(e.target.value)}
                      placeholder="40"
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-sm font-bold text-blue-700 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1 text-xs font-semibold text-slate-700 lg:col-span-1">
                    <span>{text('Unit', 'الوحدة')}</span>
                    <select
                      value={measureUnit}
                      onChange={(e) => {
                        const nextU = e.target.value;
                        setMeasureUnit(nextU);
                        setRows((prev) =>
                          prev.map((r) => ({
                            ...r,
                            unitName: `${r.packWeight} ${nextU}`,
                          }))
                        );
                      }}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-2 text-xs font-bold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    >
                      {MEASURE_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1 text-xs font-semibold text-slate-700 lg:col-span-2">
                    <span>{text(`Wastage (${measureUnit})`, `الهدر (${measureUnit})`)}</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={wastageQtyText}
                      onChange={(e) => setWastageQtyText(e.target.value)}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-semibold text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </label>
                </div>

                {sourceProduct && (
                  <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-blue-50/70 px-3.5 py-2 text-xs text-blue-900">
                    <span>
                      {text('Total to Split:', 'الإجمالي للتقسيم:')}{' '}
                      <strong className="font-mono">
                        {sourceQty} {sourceBaseUnit} × {measurePerUnit} {measureUnit} ={' '}
                        {totalAvailableMeasure.toFixed(2)} {measureUnit}
                      </strong>
                    </span>
                    <span className="text-blue-300">|</span>
                    <span>
                      {text('Available Stock:', 'الرصيد المتوفر:')}{' '}
                      <strong className="font-mono">
                        {sourceProduct.stock} {sourceBaseUnit}
                      </strong>
                    </span>
                    <span className="text-blue-300">|</span>
                    <span>
                      {text('Existing Multi-Units:', 'الوحدات المتعددة الحالية:')}{' '}
                      <strong className="font-mono">
                        {sourceProduct.multiUnits && sourceProduct.multiUnits.length > 0
                          ? sourceProduct.multiUnits.map((u) => u.name).join(', ')
                          : text('None (will auto-create)', 'لا توجد (سيتم إنشاؤها تلقائياً)')}
                      </strong>
                    </span>
                  </div>
                )}

                {/* Dates & Packing Cost */}
                <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-5">
                  <label className="space-y-1 text-xs font-semibold text-slate-700">
                    <span>{text('Repack Date', 'تاريخ التعبئة')}</span>
                    <AppDateInput
                      value={repackDate}
                      onChange={setRepackDate}
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-700">
                    <span>{text('Packing Date (PKD)', 'تاريخ الإنتاج (PKD)')}</span>
                    <AppDateInput
                      value={packingDate}
                      onChange={setPackingDate}
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs"
                    />
                  </label>
                  <div className="space-y-1 text-xs font-semibold text-slate-700">
                    <div className="flex items-center justify-between">
                      <span>{text('Expiry Date (EXP)', 'تاريخ الانتهاء (EXP)')}</span>
                      <div className="flex items-center gap-1">
                        {[
                          { label: '+30d', days: 30 },
                          { label: '+90d', days: 90 },
                          { label: '+1Y', days: 365 },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setExpiryDate(addDaysIso(packingDate || today, preset.days))}
                            className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 hover:bg-blue-100 hover:text-blue-700"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <AppDateInput
                      value={expiryDate}
                      onChange={setExpiryDate}
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs"
                    />
                  </div>
                  <label className="space-y-1 text-xs font-semibold text-slate-700">
                    <span>{text('Packing Cost (optional)', 'تكلفة التغليف (اختياري)')}</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={packingCostText}
                      onChange={(e) => setPackingCostText(e.target.value)}
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-700">
                    <span>{text('Batch # (optional)', 'رقم التشغيلة (اختياري)')}</span>
                    <input
                      type="text"
                      value={batchNumber}
                      onChange={(e) => setBatchNumber(e.target.value)}
                      placeholder="B-2026-01"
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs"
                    />
                  </label>
                </div>
              </section>

              {/* 2. OUTPUT PACKS (AUTO MULTI-UNIT) */}
              <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-2xl border-b border-slate-200 bg-slate-50/70 px-5 py-3">
                  <div>
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                      {text('2. Output Pack Sizes (Auto Multi-Unit)', '2. مقاسات العبوات الناتجة (وحدات متعددة تلقائية)')}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {quickPresets.map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => handleAddPackPreset(w)}
                        className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
                      >
                        + {w} {measureUnit}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => handleAddPackPreset(1)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      <Plus className="h-3 w-3" />
                      <span>{text('Custom Row', 'صف مخصص')}</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className={`w-full border-collapse text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                    <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                      <tr className="border-b border-slate-200">
                        <th className="w-28 px-4 py-2.5">{text(`Pack Size (${measureUnit})`, `حجم العبوة (${measureUnit})`)}</th>
                        <th className="px-3 py-2.5">{text('Multi-Unit Label', 'اسم الوحدة المتعددة')}</th>
                        <th className="px-3 py-2.5">{text('Multi-Unit Status', 'حالة الوحدة')}</th>
                        <th className="w-28 px-3 py-2.5">{text('No. of Packs', 'عدد العبوات')}</th>
                        <th className="w-28 px-3 py-2.5">{text(`Total (${measureUnit})`, `الإجمالي (${measureUnit})`)}</th>
                        <th className="w-28 px-3 py-2.5">{text('Est. Cost', 'التكلفة')}</th>
                        <th className="w-32 px-3 py-2.5">{text(`Retail Price (${currency})`, `سعر البيع (${currency})`)}</th>
                        <th className="w-12 px-2 py-2.5 text-center"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.map((row) => {
                        const w = Math.max(0, Number(row.packWeight) || 0);
                        const c = Math.max(0, Math.floor(Number(row.packCount) || 0));
                        const rowTotal = w * c;
                        const upb = w > 0 ? Number((w / measurePerUnit).toFixed(6)) : 0;
                        const label = (row.unitName || `${w} ${measureUnit}`).trim();
                        const existingMu = findMatchingMultiUnit(
                          sourceProduct?.multiUnits,
                          label,
                          upb
                        );
                        const estCost = costPerUnitMeasure * w;
                        const suggestedPrice = getSuggestedPrice(w, existingMu);
                        const displayedPrice = row.priceEdited
                          ? row.retailPrice
                          : suggestedPrice > 0
                            ? suggestedPrice.toFixed(decimals)
                            : '';

                        return (
                          <tr key={row.rowId} className="hover:bg-slate-50/70">
                            <td className="px-4 py-2">
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={row.packWeight}
                                onChange={(e) => {
                                  const nextW = e.target.value;
                                  setRows((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? {
                                            ...r,
                                            packWeight: nextW,
                                            unitName: `${nextW} ${measureUnit}`,
                                            priceEdited: false,
                                          }
                                        : r
                                    )
                                  );
                                }}
                                className="h-9 w-full rounded-lg border border-slate-200 px-2.5 font-mono text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                value={row.unitName}
                                onChange={(e) =>
                                  setRows((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, unitName: e.target.value } : r
                                    )
                                  )
                                }
                                className="h-9 w-full min-w-[120px] rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-none"
                              />
                            </td>
                            <td className="whitespace-nowrap px-3 py-2">
                              {existingMu ? (
                                <div>
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                    <CheckCircle2 className="h-3 w-3" />
                                    {text('Existing Multi-Unit', 'وحدة موجودة')}
                                  </span>
                                  <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                                    {existingMu.barcode}
                                  </div>
                                </div>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                                  <Sparkles className="h-3 w-3" />
                                  {text('Will Auto-Create', 'إنشاء تلقائي')}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min="1"
                                step="1"
                                value={row.packCount}
                                onChange={(e) =>
                                  setRows((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, packCount: e.target.value } : r
                                    )
                                  )
                                }
                                className="h-9 w-full rounded-lg border border-slate-200 px-2.5 font-mono text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                              />
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono font-bold text-slate-800">
                              {rowTotal.toFixed(2)} {measureUnit}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-slate-600">
                              {currency} {estCost.toFixed(decimals)}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={displayedPrice}
                                onChange={(e) =>
                                  setRows((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? { ...r, retailPrice: e.target.value, priceEdited: true }
                                        : r
                                    )
                                  )
                                }
                                className="h-9 w-full rounded-lg border border-slate-200 px-2.5 font-mono text-xs font-bold text-emerald-700 focus:border-blue-600 focus:outline-none"
                              />
                            </td>
                            <td className="px-2 py-2 text-center">
                              <button
                                type="button"
                                onClick={() => handleRemoveRow(row.rowId)}
                                disabled={rows.length <= 1}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                                aria-label={text('Remove row', 'حذف الصف')}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Weight Balance Strip */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4 font-mono">
                    <span className="text-slate-600">
                      {text('Available:', 'المتاح:')}{' '}
                      <strong className="text-slate-900">
                        {totalAvailableMeasure.toFixed(2)} {measureUnit}
                      </strong>
                    </span>
                    <span className="text-slate-600">
                      {text('Packed:', 'المعبأ:')}{' '}
                      <strong className="text-blue-700">
                        {totalOutputWeight.toFixed(2)} {measureUnit} ({totalPacks} {text('packs', 'عبوة')})
                      </strong>
                    </span>
                    <span className="text-slate-600">
                      {text('Wastage:', 'الهدر:')}{' '}
                      <strong className="text-amber-700">
                        {wastageQty.toFixed(2)} {measureUnit}
                      </strong>
                    </span>
                    <span
                      className={`font-bold ${
                        isOverPacked
                          ? 'text-rose-600'
                          : Math.abs(unallocatedMeasure) <= 0.001
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {isOverPacked
                        ? `${text('Over by', 'زيادة بمقدار')} ${Math.abs(unallocatedMeasure).toFixed(2)} ${measureUnit}`
                        : Math.abs(unallocatedMeasure) <= 0.001
                          ? text('Balanced ✓', 'متوازن ✓')
                          : `${text('Remaining:', 'متبقي:')} ${unallocatedMeasure.toFixed(2)} ${measureUnit}`}
                    </span>
                  </div>

                  {unallocatedMeasure > 0.001 && totalAvailableMeasure > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setWastageQtyText(String(Number((wastageQty + unallocatedMeasure).toFixed(3))))
                      }
                      className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                    >
                      {text('Move remainder to Wastage', 'نقل المتبقي إلى الهدر')}
                    </button>
                  )}
                </div>

                {/* Footer Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-2xl border-t border-slate-200 bg-white px-5 py-3.5">
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={text('Notes (optional)...', 'ملاحظات (اختياري)...')}
                    className="h-9 w-64 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:border-blue-600 focus:bg-white focus:outline-none"
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={resetForm}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>{text('Clear', 'مسح')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving || isOverPacked}
                      onClick={() => void handleSave(false)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                    >
                      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                      <span>{text('Save Repack', 'حفظ التعبئة')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving || isOverPacked}
                      onClick={() => void handleSave(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-blue-800 disabled:opacity-50"
                    >
                      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Barcode className="h-3.5 w-3.5" />}
                      <span>{text('Save & Print Labels', 'حفظ وطباعة الملصقات')}</span>
                    </button>
                  </div>
                </div>
              </section>
            </div>
          ) : (
            /* HISTORY TAB */
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className={`w-full border-collapse text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                  <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    <tr className="border-b border-slate-200">
                      <th className="px-4 py-3">{text('Voucher #', 'رقم السند')}</th>
                      <th className="px-4 py-3">{text('Date', 'التاريخ')}</th>
                      <th className="px-4 py-3">{text('Item & Bulk Content', 'الصنف والكمية')}</th>
                      <th className="px-4 py-3">{text('Multi-Unit Packs', 'عبوات الوحدات المتعددة')}</th>
                      <th className="px-4 py-3">{text('PKD / EXP', 'الإنتاج / الانتهاء')}</th>
                      <th className="px-4 py-3 text-center">{text('Status', 'الحالة')}</th>
                      <th className="px-4 py-3 text-center">{text('Actions', 'الإجراءات')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {repackings.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-12 text-center text-slate-400">
                          {text('No repacking vouchers recorded yet.', 'لا توجد عمليات إعادة تعبئة مسجلة بعد.')}
                        </td>
                      </tr>
                    ) : (
                      repackings.map((v) => (
                        <tr key={v.id} className="hover:bg-slate-50/70">
                          <td className="whitespace-nowrap px-4 py-3 font-mono font-bold text-slate-900">
                            {v.voucherNumber}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-600">
                            {v.repackDate}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">{v.sourceProductName}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {v.sourceQty} {v.sourceUnit} × {v.measurePerUnit || 1} {v.measureUnit || v.sourceUnit}
                              {v.wastageQty > 0 ? ` · ${text('Waste', 'هدر')}: ${v.wastageQty} ${v.measureUnit || v.sourceUnit}` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-1">
                              {v.items.map((it) => (
                                <span
                                  key={it.id}
                                  className="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800"
                                >
                                  {it.unitName || `${it.packWeight} ${v.measureUnit || 'Kg'}`} × {it.packCount}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-slate-600">
                            <div>PKD: {v.packingDate || '—'}</div>
                            <div>EXP: {v.expiryDate || '—'}</div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-center">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                v.status === 'cancelled'
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {v.status === 'cancelled'
                                ? text('Cancelled', 'ملغى')
                                : text('Completed', 'مكتمل')}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-center">
                            <div className="inline-flex items-center gap-1.5">
                              {v.status !== 'cancelled' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => triggerLabelsForVoucher(v)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
                                  >
                                    <Barcode className="h-3 w-3" />
                                    <span>{text('Labels', 'ملصقات')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={cancellingId === v.id}
                                    onClick={() => void handleCancelVoucher(v)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                                  >
                                    {cancellingId === v.id && <Loader2 className="h-3 w-3 animate-spin" />}
                                    <span>{text('Cancel', 'إلغاء')}</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
