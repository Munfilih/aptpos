import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Barcode, GitMerge, Loader2, Search, X } from 'lucide-react';
import type { Product } from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { matchesSearchTerms } from '../utils/searchTerms';

interface ProductMergeModalProps {
  sourceProduct: Product;
  activeProducts: Product[];
  unitOptions: string[];
  currencySymbol: string;
  onClose: () => void;
  onMerged: (result: { source: Product; target: Product }) => Promise<void> | void;
}

export const ProductMergeModal: React.FC<ProductMergeModalProps> = ({
  sourceProduct,
  activeProducts,
  unitOptions,
  currencySymbol,
  onClose,
  onMerged,
}) => {
  const { isRtl } = useLanguage();
  const [targetProductId, setTargetProductId] = useState<number | null>(null);
  const [barcodeScanInput, setBarcodeScanInput] = useState('');
  const [barcodeScanError, setBarcodeScanError] = useState<string | null>(null);
  const [targetSearch, setTargetSearch] = useState('');
  const [targetDropdownOpen, setTargetDropdownOpen] = useState(false);
  const [mode, setMode] = useState<'multi_unit' | 'base_unit'>('multi_unit');
  const availableUnitNames = useMemo(() => {
    const merged = [...unitOptions];
    const srcUnit = (sourceProduct.unit || '').trim();
    if (srcUnit && !merged.some((u) => u.toLowerCase() === srcUnit.toLowerCase())) {
      merged.push(srcUnit);
    }
    return merged;
  }, [unitOptions, sourceProduct.unit]);
  const [unitName, setUnitName] = useState(() => {
    const srcUnit = (sourceProduct.unit || '').trim();
    if (srcUnit && !['ea', 'pcs', 'pc', 'piece'].includes(srcUnit.toLowerCase())) {
      const exact = unitOptions.find((u) => u.toLowerCase() === srcUnit.toLowerCase());
      return exact || srcUnit;
    }
    const preferred = unitOptions.find((u) =>
      ['box', 'pack', 'carton', 'ctn', 'case', 'pkt'].includes(u.toLowerCase())
    );
    return preferred || unitOptions[0] || 'box';
  });
  const [unitsPerBase, setUnitsPerBase] = useState('12');
  const [unitPrice, setUnitPrice] = useState(
    sourceProduct.retailPrice > 0 ? String(sourceProduct.retailPrice) : ''
  );
  const [transferStock, setTransferStock] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const candidateTargets = useMemo(
    () => activeProducts.filter((p) => p.id !== sourceProduct.id && p.isActive !== false),
    [activeProducts, sourceProduct.id]
  );

  const selectedTarget = useMemo(
    () => candidateTargets.find((p) => p.id === targetProductId) || null,
    [candidateTargets, targetProductId]
  );

  const filteredTargets = useMemo(() => {
    const query = targetSearch.trim();
    if (!query) return candidateTargets.slice(0, 50);
    return candidateTargets
      .filter((p) => matchesSearchTerms(query, [p.name, p.nameAr, p.sku, p.barcode, p.category]))
      .slice(0, 50);
  }, [candidateTargets, targetSearch]);

  const parsedUnitsPerBase = Math.max(0, Math.round(Number(unitsPerBase) || 0));
  const stockDelta =
    !transferStock
      ? 0
      : mode === 'multi_unit'
        ? Math.round((sourceProduct.stock || 0) * parsedUnitsPerBase)
        : Math.round(sourceProduct.stock || 0);

  const sourceTaxRate = sourceProduct.taxRate ?? 15;
  const targetTaxRate = selectedTarget ? (selectedTarget.taxRate ?? 15) : sourceTaxRate;
  const hasTaxMismatch = Boolean(selectedTarget && sourceTaxRate !== targetTaxRate);

  const handleDirectBarcodeScan = () => {
    const code = barcodeScanInput.trim();
    if (!code) return;
    const normalized = code.toLowerCase();

    const matchesProductCode = (p: Product) => {
      if ((p.barcode || '').trim().toLowerCase() === normalized) return true;
      if ((p.sku || '').trim().toLowerCase() === normalized) return true;
      if ((p.multiUnits || []).some((u) => (u.barcode || '').trim().toLowerCase() === normalized)) {
        return true;
      }
      if ((p.additionalBarcodes || []).some((a) => (a.barcode || '').trim().toLowerCase() === normalized)) {
        return true;
      }
      return false;
    };

    if (matchesProductCode(sourceProduct)) {
      setBarcodeScanError(
        isRtl ? 'لا يمكن دمج المنتج مع نفسه.' : 'Cannot merge a product into itself.'
      );
      setBarcodeScanInput('');
      return;
    }

    const matched = candidateTargets.find(matchesProductCode);
    if (!matched) {
      setBarcodeScanError(
        isRtl
          ? `لم يتم العثور على منتج نشط للباركود "${code}".`
          : `No active product found for barcode "${code}".`
      );
      setBarcodeScanInput('');
      return;
    }

    setTargetProductId(matched.id);
    setTargetSearch('');
    setTargetDropdownOpen(false);
    setBarcodeScanError(null);
    setBarcodeScanInput('');
  };

  const canSubmit =
    Boolean(selectedTarget) &&
    !submitting &&
    (mode === 'base_unit' || (unitName.trim().length > 0 && parsedUnitsPerBase >= 2));

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedTarget) {
      setError(isRtl ? 'يرجى اختيار المنتج الهدف.' : 'Please select a target product.');
      return;
    }
    if (mode === 'multi_unit') {
      if (!unitName.trim()) {
        setError(isRtl ? 'يرجى إدخال اسم الوحدة.' : 'Please enter a unit name (e.g. Box, Carton).');
        return;
      }
      if (parsedUnitsPerBase < 2) {
        setError(isRtl ? 'يجب أن يكون عدد الوحدات 2 على الأقل.' : 'Units per base must be at least 2.');
        return;
      }
    }

    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/products/${sourceProduct.id}/merge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetProductId: selectedTarget.id,
          mode,
          unitName: mode === 'multi_unit' ? unitName.trim() : undefined,
          unitsPerBase: mode === 'multi_unit' ? parsedUnitsPerBase : undefined,
          price:
            mode === 'multi_unit'
              ? unitPrice.trim() === ''
                ? null
                : Number(unitPrice)
              : undefined,
          transferStock,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.error || `Merge failed (HTTP ${response.status}).`);
      }
      await onMerged(data as { source: Product; target: Product });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to merge product.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="merge-product-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
              <GitMerge className="h-4 w-4" />
            </div>
            <div>
              <h3 id="merge-product-modal-title" className="text-sm font-bold text-slate-900">
                {isRtl ? 'دمج المنتج مع منتج آخر' : 'Merge Product into Another Item'}
              </h3>
              <p className="text-[11px] text-slate-500">
                {isRtl
                  ? 'سيتم تعطيل هذا المنتج ونقل الباركود تلقائياً إلى المنتج الهدف.'
                  : 'Deactivates this item and moves its barcode(s) to the target product.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
            aria-label={isRtl ? 'إغلاق' : 'Close'}
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Source Product Summary */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {isRtl ? 'المنتج المصدر (سيصبح غير نشط)' : 'Source Product (Will Be Marked Inactive)'}
            </div>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
              <div className="font-semibold text-sm text-slate-900">
                {isRtl ? sourceProduct.nameAr || sourceProduct.name : sourceProduct.name}
              </div>
              <div className="text-xs font-semibold text-blue-700">
                {currencySymbol} {sourceProduct.retailPrice.toFixed(2)}
              </div>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
              <span>SKU: <strong>{sourceProduct.sku}</strong></span>
              <span>
                {isRtl ? 'الباركود' : 'Barcode'}:{' '}
                <strong>{sourceProduct.barcode || (isRtl ? 'لا يوجد' : 'None')}</strong>
              </span>
              <span>
                {isRtl ? 'المخزون' : 'Stock'}: <strong>{sourceProduct.stock} {sourceProduct.unit}</strong>
              </span>
              <span>VAT: <strong>{sourceTaxRate}%</strong></span>
            </div>
          </div>

          {/* Target Product: Direct Barcode Scan + Search */}
          <div className="space-y-2">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[0.85fr_1.35fr]">
              <div>
                <label htmlFor="merge-target-barcode" className="mb-1 block text-xs font-semibold text-slate-700">
                  {isRtl ? 'مسح الباركود المباشر' : 'Direct Barcode Scan'}
                </label>
                <div className="relative">
                  <Barcode
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 ${
                      isRtl ? 'right-3' : 'left-3'
                    }`}
                  />
                  <input
                    id="merge-target-barcode"
                    type="text"
                    autoFocus
                    autoComplete="off"
                    value={barcodeScanInput}
                    onChange={(e) => {
                      setBarcodeScanInput(e.target.value);
                      if (barcodeScanError) setBarcodeScanError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        handleDirectBarcodeScan();
                      }
                    }}
                    placeholder={isRtl ? 'امسح الباركود واضغط Enter...' : 'Scan barcode + Enter...'}
                    className={`h-9 w-full rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-200 ${
                      isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="merge-target-search" className="mb-1 block text-xs font-semibold text-slate-700">
                  {isRtl ? 'بحث عن المنتج الهدف' : 'Search Target Product'}
                </label>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 ${
                      isRtl ? 'right-3' : 'left-3'
                    }`}
                  />
                  <input
                    id="merge-target-search"
                    type="text"
                    role="combobox"
                    aria-expanded={targetDropdownOpen}
                    autoComplete="off"
                    value={
                      targetDropdownOpen
                        ? targetSearch
                        : selectedTarget
                          ? `${isRtl ? selectedTarget.nameAr || selectedTarget.name : selectedTarget.name} (${selectedTarget.sku})`
                          : ''
                    }
                    placeholder={
                      targetDropdownOpen && selectedTarget
                        ? (isRtl ? selectedTarget.nameAr || selectedTarget.name : selectedTarget.name)
                        : (isRtl ? 'ابحث بالاسم أو SKU...' : 'Search by name, SKU, or category...')
                    }
                    onFocus={() => {
                      setTargetSearch('');
                      setTargetDropdownOpen(true);
                    }}
                    onClick={() => {
                      if (!targetDropdownOpen) {
                        setTargetSearch('');
                        setTargetDropdownOpen(true);
                      }
                    }}
                    onBlur={() => window.setTimeout(() => setTargetDropdownOpen(false), 150)}
                    onChange={(e) => {
                      setTargetSearch(e.target.value);
                      setTargetDropdownOpen(true);
                    }}
                    className={`h-9 w-full rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-200 ${
                      isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'
                    }`}
                  />
                  {targetDropdownOpen && (
                    <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-52 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-xl">
                      {filteredTargets.length === 0 ? (
                        <p className="px-3 py-2 text-xs text-slate-500">
                          {isRtl ? 'لا توجد منتجات مطابقة.' : 'No matching active products.'}
                        </p>
                      ) : (
                        filteredTargets.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setTargetProductId(item.id);
                              setTargetSearch('');
                              setTargetDropdownOpen(false);
                              setBarcodeScanError(null);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                              item.id === targetProductId
                                ? 'bg-blue-50 text-blue-900'
                                : 'text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold">
                                {isRtl ? item.nameAr || item.name : item.name}
                              </div>
                              <div className="truncate text-[10px] text-slate-500">
                                SKU: {item.sku}
                                {item.barcode ? ` · ${item.barcode}` : ''} · {isRtl ? 'المخزون' : 'Stock'}: {item.stock} {item.unit}
                              </div>
                            </div>
                            <span className="shrink-0 font-semibold text-blue-700">
                              {currencySymbol} {item.retailPrice.toFixed(2)}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {barcodeScanError && (
              <p role="alert" className="text-[11px] font-medium text-red-700">
                {barcodeScanError}
              </p>
            )}

            {/* Selected Target Product Info & Available Stock */}
            {selectedTarget && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                    {isRtl ? 'المنتج الهدف المختار' : 'Selected Target Product'}
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      selectedTarget.stock <= 0
                        ? 'bg-rose-100 text-rose-800'
                        : selectedTarget.stock <= selectedTarget.reorderLevel
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {isRtl ? 'المخزون المتاح' : 'Available Stock'}: {selectedTarget.stock} {selectedTarget.unit}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                  <div className="text-sm font-semibold text-slate-900">
                    {isRtl ? selectedTarget.nameAr || selectedTarget.name : selectedTarget.name}
                    {selectedTarget.nameAr && !isRtl && (
                      <span className="ml-2 text-xs font-normal text-slate-500" dir="rtl">
                        {selectedTarget.nameAr}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-blue-700">
                    {currencySymbol} {selectedTarget.retailPrice.toFixed(2)} / {selectedTarget.unit}
                  </div>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                  <span>SKU: <strong>{selectedTarget.sku}</strong></span>
                  <span>
                    {isRtl ? 'الباركود' : 'Barcode'}:{' '}
                    <strong>{selectedTarget.barcode || (isRtl ? 'لا يوجد' : 'None')}</strong>
                  </span>
                  <span>VAT: <strong>{targetTaxRate}%</strong></span>
                  {(selectedTarget.multiUnits?.length ?? 0) > 0 && (
                    <span>
                      {isRtl ? 'الوحدات المتعددة' : 'Multi-Units'}:{' '}
                      <strong>
                        {selectedTarget.multiUnits!.map((u) => `${u.name} (${u.unitsPerBase})`).join(', ')}
                      </strong>
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Merge Mode Selection */}
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">
              {isRtl ? 'طريقة الدمج' : 'Merge As'}
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('multi_unit')}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  mode === 'multi_unit'
                    ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-200'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-bold text-slate-900">
                  {isRtl ? 'وحدة متعددة (كرتون / علبة)' : 'Multi-Unit (Box / Pack / Carton)'}
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {isRtl
                    ? 'إضافة باركود المصدر كوحدة متعددة للمنتج الهدف.'
                    : 'Moves barcode to target as a new multi-unit with conversion factor.'}
                </p>
              </button>
              <button
                type="button"
                onClick={() => setMode('base_unit')}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  mode === 'base_unit'
                    ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-200'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-bold text-slate-900">
                  {isRtl ? 'وحدة أساسية (باركود إضافي)' : 'Base Unit (1:1 Alias Barcode)'}
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {isRtl
                    ? 'إضافة باركود المصدر كباركود بديل للوحدة الأساسية.'
                    : 'Moves barcode to target as an additional base-unit barcode.'}
                </p>
              </button>
            </div>
          </div>

          {/* Multi-Unit Configuration */}
          {mode === 'multi_unit' && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-3">
              <div>
                <label htmlFor="merge-unit-name" className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {isRtl ? 'اسم الوحدة' : 'Unit Name'}
                </label>
                <select
                  id="merge-unit-name"
                  required
                  value={unitName}
                  onChange={(e) => setUnitName(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                >
                  <option value="">{isRtl ? 'اختر وحدة...' : 'Select unit...'}</option>
                  {unitName && !availableUnitNames.includes(unitName) && (
                    <option value={unitName}>{unitName}</option>
                  )}
                  {availableUnitNames.map((unitOption) => (
                    <option key={unitOption} value={unitOption}>
                      {unitOption}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="merge-units-per-base" className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {isRtl
                    ? `الكمية لكل ${unitName || 'وحدة'}`
                    : `Base Units per ${unitName || 'Unit'}`}
                </label>
                <input
                  id="merge-units-per-base"
                  type="number"
                  min={2}
                  step={1}
                  required
                  value={unitsPerBase}
                  onChange={(e) => setUnitsPerBase(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="merge-unit-price" className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {isRtl ? `سعر الوحدة (${currencySymbol})` : `Unit Price (${currencySymbol})`}
                </label>
                <input
                  id="merge-unit-price"
                  type="number"
                  min={0}
                  step="0.01"
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value)}
                  placeholder={sourceProduct.retailPrice.toFixed(2)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Auto-Carried Sub-Units Preview */}
          {(sourceProduct.multiUnits?.length ?? 0) > 0 && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-xs text-indigo-950">
              <div className="font-bold">
                {isRtl
                  ? `سيتم نقل ${sourceProduct.multiUnits!.length} وحدة متعددة تلقائياً إلى المنتج الهدف:`
                  : `${sourceProduct.multiUnits!.length} existing multi-unit(s) will be auto-carried to Target:`}
              </div>
              <ul className="mt-1.5 space-y-1 text-[11px] text-indigo-900">
                {sourceProduct.multiUnits!.map((sub) => {
                  const scaledUnits =
                    mode === 'multi_unit'
                      ? Math.max(2, Math.round(sub.unitsPerBase * Math.max(1, parsedUnitsPerBase)))
                      : sub.unitsPerBase;
                  return (
                    <li key={sub.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white/80 px-2.5 py-1">
                      <span className="font-semibold">
                        {sub.name}
                        {sub.barcode ? ` (${sub.barcode})` : ''}
                      </span>
                      <span>
                        {mode === 'multi_unit'
                          ? `${sub.unitsPerBase} × ${parsedUnitsPerBase || '?'} = ${scaledUnits} ${selectedTarget?.unit || (isRtl ? 'وحدة أساسية' : 'base')}`
                          : `${scaledUnits} ${selectedTarget?.unit || (isRtl ? 'وحدة أساسية' : 'base')}`}
                        {sub.price !== null && sub.price !== undefined
                          ? ` · ${currencySymbol} ${sub.price.toFixed(2)}`
                          : ''}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Stock Transfer Option */}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3">
            <input
              type="checkbox"
              checked={transferStock}
              onChange={(e) => setTransferStock(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-blue-700"
            />
            <div className="min-w-0 text-xs">
              <div className="font-semibold text-slate-900">
                {isRtl ? 'نقل المخزون المتبقي إلى المنتج الهدف' : 'Transfer remaining stock to target product'}
              </div>
              {selectedTarget && (
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                  <span>
                    {selectedTarget.stock} {selectedTarget.unit}
                  </span>
                  <ArrowRight className="h-3 w-3 text-slate-400" />
                  <strong className="text-emerald-700">
                    {selectedTarget.stock + stockDelta} {selectedTarget.unit}
                  </strong>
                  {transferStock && stockDelta !== 0 && (
                    <span className="text-slate-500">
                      ({mode === 'multi_unit'
                        ? `+${sourceProduct.stock} × ${parsedUnitsPerBase}`
                        : `+${sourceProduct.stock}`})
                    </span>
                  )}
                </div>
              )}
            </div>
          </label>

          {/* VAT Mismatch Warning */}
          {hasTaxMismatch && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                {isRtl
                  ? `تنبيه: نسبة الضريبة تختلف بين المنتج المصدر (${sourceTaxRate}%) والمنتج الهدف (${targetTaxRate}%). عند مسح الباركود مستقبلاً سيتم تطبيق ضريبة المنتج الهدف (${targetTaxRate}%).`
                  : `VAT mismatch: Source is ${sourceTaxRate}% while Target is ${targetTaxRate}%. Future scans of this barcode will use the target product's ${targetTaxRate}% VAT rate.`}
              </span>
            </div>
          )}

          {/* Audit safety note */}
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
            {isRtl
              ? 'ستبقى جميع الفواتير والمشتريات السابقة وسجلات ZATCA كما هي دون تعديل. سيتم فقط تعطيل المنتج المصدر ونقل الباركود إلى المنتج الهدف.'
              : 'All historical sales, purchases, and ZATCA records remain untouched. Only the barcode(s) are moved to the target product and the source item is marked inactive.'}
          </p>

          {error && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {error}
            </p>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            {isRtl ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{isRtl ? 'جاري الدمج...' : 'Merging...'}</span>
              </>
            ) : (
              <>
                <GitMerge className="h-3.5 w-3.5" />
                <span>{isRtl ? 'تأكيد الدمج' : 'Merge Product'}</span>
              </>
            )}
          </button>
        </footer>
      </form>
    </div>
  );
};
