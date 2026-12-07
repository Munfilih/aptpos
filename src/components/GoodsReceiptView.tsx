import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Edit2,
  FileText,
  History,
  Loader2,
  Package,
  Printer,
  Save,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CreateGoodsReceiptInput,
  GoodsReceipt,
  Product,
  StoreSettings,
  Vendor,
} from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { matchesSearchTerms, tokenizeSearchTerms } from '../utils/searchTerms';
import { formatVoucherNumber, resolveVoucherNumberRule } from '../utils/voucherNumbering';
import { formatUnitConversionDetail } from '../utils/unitConversion';
import { shouldAutoFocusForDesktop } from '../utils/focusBehavior';
import { AppDateInput } from './AppDateInput';
import { GoodsReceiptPrintSummaryModal } from './GoodsReceiptPrintSummaryModal';

interface GoodsReceiptViewProps {
  products: Product[];
  vendors: Vendor[];
  goodsReceipts: GoodsReceipt[];
  settings: StoreSettings;
  receivedByName: string;
  canConvertToPurchase?: boolean;
  onSaveGoodsReceipt: (
    input: CreateGoodsReceiptInput,
    editingId?: number
  ) => Promise<GoodsReceipt>;
  onCancelGoodsReceipt: (id: number) => Promise<GoodsReceipt>;
  onDeleteGoodsReceipt: (id: number) => Promise<void>;
  onLoadGoodsReceiptsToPurchase?: (receipts: GoodsReceipt[]) => void;
}

interface GrnRow {
  id: number;
  productId: number | null;
  barcode: string;
  productSearch: string;
  unitId: string;
  orderedQty: string;
  receivedQty: string;
  damagedQty: string;
  batchNumber: string;
  expiryDate: string;
  remarks: string;
}

const INITIAL_ROW_COUNT = 25;

const getTodayIso = (): string => {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
};

const createEmptyGrnRow = (id: number): GrnRow => ({
  id,
  productId: null,
  barcode: '',
  productSearch: '',
  unitId: '',
  orderedQty: '',
  receivedQty: '1',
  damagedQty: '0',
  batchNumber: '',
  expiryDate: '',
  remarks: '',
});

const ensureGrnRowCapacity = (
  rows: GrnRow[],
  nextRowId: number,
  minimum = INITIAL_ROW_COUNT
): { rows: GrnRow[]; nextRowId: number } => {
  const maxId = rows.reduce((max, r) => Math.max(max, r.id), 0);
  let nextId = Math.max(nextRowId, maxId + 1);
  const padded = rows.length >= minimum ? rows : [...rows];
  while (padded.length < minimum) {
    padded.push(createEmptyGrnRow(nextId));
    nextId += 1;
  }
  return { rows: padded, nextRowId: nextId };
};

export const GoodsReceiptView: React.FC<GoodsReceiptViewProps> = ({
  products,
  vendors,
  goodsReceipts,
  settings,
  receivedByName,
  canConvertToPurchase = false,
  onSaveGoodsReceipt,
  onCancelGoodsReceipt,
  onDeleteGoodsReceipt,
  onLoadGoodsReceiptsToPurchase,
}) => {
  const { isRtl } = useLanguage();
  const text = (en: string, ar: string) => (isRtl ? ar : en);

  const initialCapacity = useMemo(() => ensureGrnRowCapacity([createEmptyGrnRow(1)], 2), []);
  const [editingGrnId, setEditingGrnId] = useState<number | null>(null);
  const [editingGrnNumber, setEditingGrnNumber] = useState<string | null>(null);
  const [editingGrnStatus, setEditingGrnStatus] = useState<GoodsReceipt['status'] | null>(null);
  const [vendorId, setVendorId] = useState<number | null>(null);
  const [vendorSearch, setVendorSearch] = useState('');
  const [vendorDropdownOpen, setVendorDropdownOpen] = useState(false);
  const [receiptDate, setReceiptDate] = useState(getTodayIso);
  const [deliveryNoteNumber, setDeliveryNoteNumber] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [receivedBy, setReceivedBy] = useState(receivedByName || '');
  const [notes, setNotes] = useState('');
  const [autoIncrementOnScan, setAutoIncrementOnScan] = useState(true);
  const [rows, setRows] = useState<GrnRow[]>(initialCapacity.rows);
  const [nextRowId, setNextRowId] = useState<number>(initialCapacity.nextRowId);

  const [productSearchOpenRowId, setProductSearchOpenRowId] = useState<number | null>(null);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [savingAsDraft, setSavingAsDraft] = useState(false);
  const [printingId] = useState<number | null>(null);
  const [printSummaryGrn, setPrintSummaryGrn] = useState<GoodsReceipt | null>(null);
  const [busyActionId, setBusyActionId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastSavedGrn, setLastSavedGrn] = useState<GoodsReceipt | null>(null);

  const [pendingModalOpen, setPendingModalOpen] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [modalSearch, setModalSearch] = useState('');
  const [selectedGrnIds, setSelectedGrnIds] = useState<number[]>([]);

  const barcodeRefs = useRef(new Map<number, HTMLInputElement>());
  const searchRefs = useRef(new Map<number, HTMLInputElement>());
  const receivedQtyRefs = useRef(new Map<number, HTMLInputElement>());
  const searchBlurTimerRef = useRef<number | null>(null);

  const upcomingGrnNumber = useMemo(() => {
    const rule = resolveVoucherNumberRule(settings.voucherNumbering, 'goodsReceipt');
    return formatVoucherNumber(rule, rule.nextNumber);
  }, [settings.voucherNumbering]);

  const productsById = useMemo(() => {
    const map = new Map<number, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const productsByBarcode = useMemo(() => {
    const map = new Map<string, { product: Product; unitId: string }>();
    const add = (code: string | undefined, product: Product, unitId: string) => {
      if (!code) return;
      const key = code.trim().toLocaleLowerCase();
      if (key && !map.has(key)) map.set(key, { product, unitId });
    };
    for (const p of products) {
      add(p.barcode, p, '');
      for (const u of p.multiUnits || []) add(u.barcode, p, u.id);
      for (const a of p.additionalBarcodes || []) add(a.barcode, p, a.unitId || '');
    }
    return map;
  }, [products]);

  const productSearchIndex = useMemo(
    () =>
      products.map((product) => ({
        product,
        searchable: tokenizeSearchTerms(
          [product.name, product.nameAr, product.sku, product.barcode, product.category, product.brand]
            .filter(Boolean)
            .join(' ')
        ).join(' '),
      })),
    [products]
  );

  const findProductMatches = useCallback(
    (query: string): Product[] => {
      const terms = tokenizeSearchTerms(query.trim());
      if (terms.length === 0) return [];
      const matches: Product[] = [];
      for (const entry of productSearchIndex) {
        if (terms.every((term) => entry.searchable.includes(term))) {
          matches.push(entry.product);
          if (matches.length >= 15) break;
        }
      }
      return matches;
    },
    [productSearchIndex]
  );

  const selectedVendor = useMemo(
    () => vendors.find((v) => v.id === vendorId) || null,
    [vendors, vendorId]
  );

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLocaleLowerCase();
    if (!q) return vendors.slice(0, 30);
    return vendors
      .filter((v) =>
        [v.name, v.phone, v.email, v.taxNumber].filter(Boolean).join(' ').toLocaleLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [vendors, vendorSearch]);

  const firstEmptyRowIndex = useMemo(() => rows.findIndex((r) => r.productId === null), [rows]);

  const pendingReceipts = useMemo(
    () => goodsReceipts.filter((g) => g.status === 'draft' || g.status === 'received'),
    [goodsReceipts]
  );
  const pastReceipts = useMemo(
    () => goodsReceipts.filter((g) => g.status === 'invoiced' || g.status === 'cancelled'),
    [goodsReceipts]
  );

  const getUnitDetails = (product: Product, unitId: string) => {
    const unit = product.multiUnits?.find((u) => u.id === unitId);
    return {
      name: unit?.name || product.unit || 'Pcs',
      factor: unit?.unitsPerBase || 1,
      barcode: unit?.barcode || product.barcode || product.sku || '',
    };
  };

  const focusBarcode = (rowId: number) => {
    window.requestAnimationFrame(() => {
      const el = barcodeRefs.current.get(rowId) || searchRefs.current.get(rowId);
      el?.focus();
    });
  };

  useEffect(() => {
    if (shouldAutoFocusForDesktop() && rows[0]) {
      focusBarcode(rows[0].id);
    }
    return () => {
      if (searchBlurTimerRef.current !== null) window.clearTimeout(searchBlurTimerRef.current);
    };
  }, []);

  const updateRow = (rowId: number, patch: Partial<GrnRow>) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, ...patch } : r)));
  };

  const resetForm = useCallback(() => {
    const fresh = ensureGrnRowCapacity([createEmptyGrnRow(1)], 2);
    setEditingGrnId(null);
    setEditingGrnNumber(null);
    setEditingGrnStatus(null);
    setVendorId(null);
    setVendorSearch('');
    setReceiptDate(getTodayIso());
    setDeliveryNoteNumber('');
    setReferenceNumber('');
    setReceivedBy(receivedByName || '');
    setNotes('');
    setRows(fresh.rows);
    setNextRowId(fresh.nextRowId);
    setProductSearchOpenRowId(null);
    setError(null);
    focusBarcode(1);
  }, [receivedByName]);

  const selectProductForRow = (
    row: GrnRow,
    product: Product,
    unitId = '',
    fromBarcodeScan = false
  ) => {
    const resolvedUnitId =
      !unitId &&
      !fromBarcodeScan &&
      product.defaultPurchaseUnitId &&
      product.multiUnits?.some((u) => u.id === product.defaultPurchaseUnitId)
        ? product.defaultPurchaseUnitId
        : unitId;
    const unit = getUnitDetails(product, resolvedUnitId);

    if (fromBarcodeScan && autoIncrementOnScan) {
      const duplicate = rows.find(
        (r) => r.id !== row.id && r.productId === product.id && r.unitId === resolvedUnitId
      );
      if (duplicate) {
        const currentQty = Number(duplicate.receivedQty) || 0;
        setRows((prev) =>
          prev.map((r) => {
            if (r.id === duplicate.id) return { ...r, receivedQty: String(currentQty + 1) };
            if (r.id === row.id) return createEmptyGrnRow(row.id);
            return r;
          })
        );
        setProductSearchOpenRowId(null);
        setError(null);
        focusBarcode(row.id);
        return;
      }
    }

    setRows((prev) => {
      const updated = prev.map((r) =>
        r.id === row.id
          ? {
              ...r,
              productId: product.id,
              barcode: unit.barcode,
              productSearch: isRtl ? product.nameAr || product.name : product.name,
              unitId: resolvedUnitId,
              receivedQty: r.receivedQty && Number(r.receivedQty) > 0 ? r.receivedQty : '1',
            }
          : r
      );
      const hasBlank = updated.some((r) => r.productId === null);
      if (!hasBlank) {
        const next = ensureGrnRowCapacity(updated, nextRowId, updated.length + 5);
        setNextRowId(next.nextRowId);
        return next.rows;
      }
      return updated;
    });
    setProductSearchOpenRowId(null);
    setError(null);

    if (fromBarcodeScan && autoIncrementOnScan) {
      const idx = rows.findIndex((r) => r.id === row.id);
      const nextRow = rows[idx + 1];
      if (nextRow) focusBarcode(nextRow.id);
    } else {
      window.requestAnimationFrame(() => {
        const qtyEl = receivedQtyRefs.current.get(row.id);
        qtyEl?.focus();
        qtyEl?.select();
      });
    }
  };

  const summary = useMemo(() => {
    let lineCount = 0;
    let totalReceived = 0;
    let totalBaseUnits = 0;
    let totalDamaged = 0;
    for (const row of rows) {
      if (row.productId === null) continue;
      const product = productsById.get(row.productId);
      const factor = product ? getUnitDetails(product, row.unitId).factor : 1;
      const recv = Math.max(0, Number(row.receivedQty) || 0);
      const dmg = Math.max(0, Number(row.damagedQty) || 0);
      lineCount += 1;
      totalReceived += recv;
      totalBaseUnits += recv * factor;
      totalDamaged += dmg;
    }
    return {
      lineCount,
      totalReceived: Number(totalReceived.toFixed(3)),
      totalBaseUnits: Number(totalBaseUnits.toFixed(3)),
      totalDamaged: Number(totalDamaged.toFixed(3)),
    };
  }, [rows, productsById]);

  const handleSubmit = useCallback(
    async (asDraft: boolean) => {
      if (saving) return;
      setError(null);
      setNotice(null);

      const incomplete = rows.some(
        (r) => r.productId === null && (r.barcode.trim() !== '' || r.productSearch.trim() !== '')
      );
      if (incomplete) {
        setError(
          text(
            'Select a product for every incomplete line or clear it before saving.',
            'اختر صنفاً لكل سطر غير مكتمل أو امسحه قبل الحفظ.'
          )
        );
        return;
      }

      const billable = rows.filter((r) => r.productId !== null);
      if (billable.length === 0) {
        setError(text('Add at least one item to the goods receipt.', 'أضف صنفاً واحداً على الأقل لاستلام البضائع.'));
        return;
      }

      for (const r of billable) {
        const recv = Number(r.receivedQty);
        const dmg = Number(r.damagedQty || 0);
        if (!Number.isFinite(recv) || recv < 0 || !Number.isFinite(dmg) || dmg < 0 || (recv === 0 && dmg === 0)) {
          setError(
            text(
              'Each line must have a valid received or damaged quantity.',
              'يجب إدخال كمية مستلمة أو تالفة صالحة لكل سطر.'
            )
          );
          return;
        }
      }

      setSaving(true);
      setSavingAsDraft(asDraft);
      try {
        const input: CreateGoodsReceiptInput = {
          receiptDate: receiptDate || getTodayIso(),
          vendorId: selectedVendor ? selectedVendor.id : null,
          vendorName: selectedVendor ? selectedVendor.name : vendorSearch.trim(),
          deliveryNoteNumber: deliveryNoteNumber.trim(),
          referenceNumber: referenceNumber.trim(),
          receivedBy: receivedBy.trim() || receivedByName || 'System',
          status: asDraft ? 'draft' : 'received',
          notes: notes.trim(),
          items: billable.map((r) => {
            const product = productsById.get(r.productId!);
            const unit = product ? getUnitDetails(product, r.unitId) : null;
            return {
              productId: r.productId!,
              sku: product?.sku || '',
              barcode: r.barcode || unit?.barcode || '',
              productName: product?.name || r.productSearch,
              nameAr: product?.nameAr,
              unitId: r.unitId || undefined,
              unitName: unit?.name || product?.unit || 'Pcs',
              unitsPerBase: unit?.factor || 1,
              orderedQty: Math.max(0, Number(r.orderedQty) || 0),
              receivedQty: Math.max(0, Number(r.receivedQty) || 0),
              damagedQty: Math.max(0, Number(r.damagedQty) || 0),
              batchNumber: r.batchNumber.trim() || undefined,
              expiryDate: r.expiryDate.trim() || undefined,
              remarks: r.remarks.trim() || undefined,
            };
          }),
        };

        const saved = await onSaveGoodsReceipt(input, editingGrnId ?? undefined);
        setLastSavedGrn(saved);
        resetForm();
        setNotice(
          asDraft
            ? text(`Saved GRN draft ${saved.grnNumber}.`, `تم حفظ مسودة استلام البضائع ${saved.grnNumber}.`)
            : text(
                `Confirmed ${saved.grnNumber} — stock updated for ${saved.items.length} item(s).`,
                `تم اعتماد ${saved.grnNumber} وتحديث المخزون لعدد ${saved.items.length} صنف.`
              )
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : text('Could not save goods receipt.', 'تعذر حفظ استلام البضائع.'));
      } finally {
        setSaving(false);
        setSavingAsDraft(false);
      }
    },
    [
      saving,
      rows,
      receiptDate,
      selectedVendor,
      vendorSearch,
      deliveryNoteNumber,
      referenceNumber,
      receivedBy,
      receivedByName,
      notes,
      productsById,
      onSaveGoodsReceipt,
      editingGrnId,
      resetForm,
    ]
  );

  const handleSubmitRef = useRef(handleSubmit);
  handleSubmitRef.current = handleSubmit;

  useEffect(() => {
    if (pendingModalOpen || historyModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 's') {
        event.preventDefault();
        void handleSubmitRef.current(false);
      } else if (key === 'd') {
        event.preventDefault();
        void handleSubmitRef.current(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingModalOpen, historyModalOpen]);

  const loadGrnForEdit = (grn: GoodsReceipt) => {
    const loadedRows: GrnRow[] = grn.items.map((item, idx) => ({
      id: idx + 1,
      productId: item.productId,
      barcode: item.barcode || item.sku || '',
      productSearch: isRtl ? item.nameAr || item.productName : item.productName,
      unitId: item.unitId || '',
      orderedQty: item.orderedQty > 0 ? String(item.orderedQty) : '',
      receivedQty: String(item.receivedQty),
      damagedQty: String(item.damagedQty || 0),
      batchNumber: item.batchNumber || '',
      expiryDate: item.expiryDate || '',
      remarks: item.remarks || '',
    }));
    const capacity = ensureGrnRowCapacity(
      loadedRows.length > 0 ? loadedRows : [createEmptyGrnRow(1)],
      loadedRows.length + 1
    );
    setEditingGrnId(grn.id);
    setEditingGrnNumber(grn.grnNumber);
    setEditingGrnStatus(grn.status);
    setVendorId(grn.vendorId ?? null);
    setVendorSearch(grn.vendorName || '');
    setReceiptDate(grn.receiptDate || getTodayIso());
    setDeliveryNoteNumber(grn.deliveryNoteNumber || '');
    setReferenceNumber(grn.referenceNumber || '');
    setReceivedBy(grn.receivedBy || receivedByName || '');
    setNotes(grn.notes || '');
    setRows(capacity.rows);
    setNextRowId(capacity.nextRowId);
    setError(null);
    setNotice(null);
    setPendingModalOpen(false);
  };

  const handlePrintGrn = (grn: GoodsReceipt) => {
    setError(null);
    setPrintSummaryGrn(grn);
  };

  const handleConvertSelected = (receiptsToConvert: GoodsReceipt[]) => {
    if (!onLoadGoodsReceiptsToPurchase || receiptsToConvert.length === 0) return;
    const onlyReceived = receiptsToConvert.filter((g) => g.status === 'received');
    if (onlyReceived.length === 0) {
      setError(
        text(
          'Only confirmed (Received) goods receipts can be converted to a Purchase Invoice.',
          'يمكن تحويل سندات الاستلام المعتمدة فقط إلى فاتورة مشتريات.'
        )
      );
      return;
    }
    const vendorIds = new Set(onlyReceived.map((g) => g.vendorId ?? -1));
    if (vendorIds.size > 1) {
      setError(
        text(
          'Select goods receipts from the same supplier to combine into one Purchase Invoice.',
          'اختر سندات استلام من نفس المورد لدمجها في فاتورة مشتريات واحدة.'
        )
      );
      return;
    }
    setSelectedGrnIds([]);
    setPendingModalOpen(false);
    onLoadGoodsReceiptsToPurchase(onlyReceived);
  };

  const renderStatusBadge = (status: GoodsReceipt['status']) => {
    const styles: Record<GoodsReceipt['status'], string> = {
      draft: 'border-amber-200 bg-amber-50 text-amber-800',
      received: 'border-emerald-200 bg-emerald-50 text-emerald-800',
      invoiced: 'border-blue-200 bg-blue-50 text-blue-800',
      cancelled: 'border-red-200 bg-red-50 text-red-700',
    };
    const labels: Record<GoodsReceipt['status'], string> = {
      draft: text('Draft', 'مسودة'),
      received: text('Received', 'مستلم'),
      invoiced: text('Invoiced', 'مفوتر'),
      cancelled: text('Cancelled', 'ملغي'),
    };
    return (
      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${styles[status]}`}>
        {labels[status]}
      </span>
    );
  };

  return (
    <section
      dir={isRtl ? 'rtl' : 'ltr'}
      className="entry-grid-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-x-auto overflow-y-hidden bg-slate-100/70 text-slate-900"
    >
      <div className="mx-auto flex min-h-0 min-w-0 w-full max-w-[1440px] flex-1 flex-col border-x border-slate-200 bg-white">
        {/* Header */}
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700">
              <Package className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold text-slate-900">
                  {text('Goods Receipt Note (GRN)', 'استلام البضائع (GRN)')}
                </h1>
                <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800">
                  {editingGrnNumber || upcomingGrnNumber}
                </span>
                {editingGrnStatus && renderStatusBadge(editingGrnStatus)}
              </div>
              <p className="text-[11px] text-slate-500">
                {text(
                  'Receive supplier deliveries into stock · Confirm Alt+S · Draft Alt+D',
                  'استلام بضائع الموردين وإضافتها للمخزون · اعتماد Alt+S · مسودة Alt+D'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700">
              <input
                type="checkbox"
                checked={autoIncrementOnScan}
                onChange={(e) => setAutoIncrementOnScan(e.target.checked)}
                className="accent-emerald-700"
              />
              <span>{text('Auto-increment scan', 'زيادة تلقائية بالمسح')}</span>
            </label>
            <button
              type="button"
              onClick={() => {
                setModalSearch('');
                setPendingModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span>{text('Pending GRNs', 'الاستلامات المعلقة')}</span>
              {pendingReceipts.length > 0 && (
                <span className="rounded-full bg-emerald-200/80 px-1.5 font-mono text-[10px] font-bold text-emerald-950">
                  {pendingReceipts.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setModalSearch('');
                setHistoryModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <History className="h-3.5 w-3.5" />
              <span>{text('History', 'السجل')}</span>
              {pastReceipts.length > 0 && (
                <span className="rounded-full bg-slate-200 px-1.5 font-mono text-[10px] font-bold text-slate-800">
                  {pastReceipts.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                if (
                  summary.lineCount > 0 &&
                  !window.confirm(text('Clear current goods receipt?', 'هل تريد مسح سند الاستلام الحالي؟'))
                ) {
                  return;
                }
                resetForm();
                setNotice(null);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{text('Clear', 'مسح')}</span>
            </button>
          </div>
        </header>

        {/* Document Details */}
        <div className="grid shrink-0 grid-cols-1 gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {/* Vendor */}
          <div className="relative min-w-0 lg:col-span-2">
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              {text('Supplier / Vendor', 'المورد')}
            </label>
            <div className="relative">
              <Search
                className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 ${
                  isRtl ? 'right-2.5' : 'left-2.5'
                }`}
              />
              <input
                type="text"
                value={vendorDropdownOpen ? vendorSearch : selectedVendor?.name || vendorSearch}
                onFocus={() => {
                  setVendorDropdownOpen(true);
                  if (selectedVendor) setVendorSearch('');
                }}
                onBlur={() => window.setTimeout(() => setVendorDropdownOpen(false), 140)}
                onChange={(e) => {
                  setVendorId(null);
                  setVendorSearch(e.target.value);
                  setVendorDropdownOpen(true);
                }}
                placeholder={text('Search supplier by name or phone...', 'ابحث عن المورد بالاسم أو الهاتف...')}
                className={`w-full rounded border border-slate-200 bg-white py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none ${
                  isRtl ? 'pr-8 pl-7' : 'pl-8 pr-7'
                }`}
              />
              {(vendorId !== null || vendorSearch) && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setVendorId(null);
                    setVendorSearch('');
                  }}
                  className={`absolute top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 ${
                    isRtl ? 'left-2' : 'right-2'
                  }`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              {vendorDropdownOpen && (
                <div className="absolute inset-x-0 top-full z-30 mt-0.5 max-h-56 overflow-y-auto rounded border border-slate-200 bg-white shadow-lg">
                  {filteredVendors.length > 0 ? (
                    filteredVendors.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setVendorId(v.id);
                          setVendorSearch(v.name);
                          setVendorDropdownOpen(false);
                        }}
                        className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-start text-xs last:border-0 hover:bg-emerald-50"
                      >
                        <span className="truncate font-medium text-slate-900">{v.name}</span>
                        {v.phone && <span className="shrink-0 font-mono text-[10px] text-slate-500">{v.phone}</span>}
                      </button>
                    ))
                  ) : (
                    <div className="px-3 py-2 text-xs text-slate-500">
                      {text('No matching suppliers', 'لا يوجد موردون مطابقون')}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Receipt Date */}
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              {text('Receipt Date', 'تاريخ الاستلام')}
            </label>
            <AppDateInput
              value={receiptDate}
              onChange={setReceiptDate}
              className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>

          {/* Delivery Note */}
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              {text('Delivery Note / DO #', 'رقم إشعار التسليم')}
            </label>
            <input
              type="text"
              value={deliveryNoteNumber}
              onChange={(e) => setDeliveryNoteNumber(e.target.value)}
              placeholder={text('e.g. DO-1042', 'مثال: DO-1042')}
              className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-700 focus:outline-none"
            />
          </div>

          {/* Received By */}
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              {text('Received By', 'المستلم')}
            </label>
            <input
              type="text"
              value={receivedBy}
              onChange={(e) => setReceivedBy(e.target.value)}
              placeholder={text('Warehouse staff name', 'اسم موظف المستودع')}
              className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-700 focus:outline-none"
            />
          </div>
        </div>

        {/* Alerts */}
        {error && (
          <div role="alert" className="flex shrink-0 items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </span>
            <button type="button" onClick={() => setError(null)} className="text-red-700 hover:text-red-900">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {notice && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-900">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{notice}</span>
            </span>
            <div className="flex items-center gap-2">
              {lastSavedGrn && (
                <button
                  type="button"
                  disabled={printingId === lastSavedGrn.id}
                  onClick={() => void handlePrintGrn(lastSavedGrn)}
                  className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <Printer className="h-3 w-3" />
                  <span>{text('Print GRN', 'طباعة السند')}</span>
                </button>
              )}
              {lastSavedGrn &&
                lastSavedGrn.status === 'received' &&
                canConvertToPurchase &&
                onLoadGoodsReceiptsToPurchase && (
                  <button
                    type="button"
                    onClick={() => handleConvertSelected([lastSavedGrn])}
                    className="inline-flex items-center gap-1 rounded bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-800"
                  >
                    <FileText className="h-3 w-3" />
                    <span>{text('Convert to Purchase', 'تحويل لمشتريات')}</span>
                  </button>
                )}
              <button type="button" onClick={() => setNotice(null)} className="text-emerald-700 hover:text-emerald-950">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Receiving Grid */}
        <div className="entry-grid-scroll min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain bg-white">
          <table className={`w-full min-w-[1100px] table-fixed border-collapse ${isRtl ? 'text-right' : 'text-left'}`}>
            <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="w-10 border-b border-e border-slate-300 px-2 py-2 text-center">#</th>
                <th className="w-32 border-b border-e border-slate-300 px-2 py-2">{text('Barcode', 'الباركود')}</th>
                <th className="w-64 border-b border-e border-slate-300 px-2 py-2">{text('Item Name', 'اسم الصنف')}</th>
                <th className="w-24 border-b border-e border-slate-300 px-2 py-2">{text('Unit', 'الوحدة')}</th>
                <th className="w-20 border-b border-e border-slate-300 px-2 py-2 text-right">{text('Ordered', 'المطلوب')}</th>
                <th className="w-24 border-b border-e border-slate-300 px-2 py-2 text-right">{text('Received', 'المستلم')}</th>
                <th className="w-20 border-b border-e border-slate-300 px-2 py-2 text-right">{text('Damaged', 'التالف')}</th>
                <th className="w-28 border-b border-e border-slate-300 px-2 py-2">{text('Batch / Lot', 'رقم التشغيلة')}</th>
                <th className="w-32 border-b border-e border-slate-300 px-2 py-2">{text('Expiry Date', 'تاريخ الانتهاء')}</th>
                <th className="w-36 border-b border-e border-slate-300 px-2 py-2">{text('Remarks', 'ملاحظات')}</th>
                <th className="w-10 border-b border-slate-300 px-1 py-2 text-center">{text('Del', 'حذف')}</th>
              </tr>
            </thead>
            <tbody className="text-xs">
              {rows.map((row, index) => {
                const product = row.productId !== null ? productsById.get(row.productId) : undefined;
                const selectedUnit = product?.multiUnits?.find((u) => u.id === row.unitId);
                const unitConversion =
                  product && selectedUnit
                    ? formatUnitConversionDetail(selectedUnit.name, selectedUnit.unitsPerBase, product.unit)
                    : '';
                const isRowLockedBlank =
                  !product &&
                  row.productId === null &&
                  index !== firstEmptyRowIndex &&
                  !row.barcode.trim() &&
                  !row.productSearch.trim();
                const matches =
                  productSearchOpenRowId === row.id ? findProductMatches(row.productSearch) : [];

                return (
                  <tr
                    key={row.id}
                    className="hover:bg-slate-50/70"
                    onPointerDown={(event) => {
                      if (!isRowLockedBlank || firstEmptyRowIndex < 0) return;
                      const firstRow = rows[firstEmptyRowIndex];
                      if (!firstRow) return;
                      const clickedCol =
                        event.target instanceof Element
                          ? event.target.closest<HTMLElement>('td[data-grn-col]')?.dataset.grnCol
                          : undefined;
                      event.preventDefault();
                      window.requestAnimationFrame(() => {
                        const target =
                          clickedCol === 'name'
                            ? searchRefs.current.get(firstRow.id)
                            : barcodeRefs.current.get(firstRow.id) || searchRefs.current.get(firstRow.id);
                        target?.focus();
                      });
                    }}
                  >
                    <td className="border-b border-e border-slate-200 px-1 py-1.5 text-center font-mono text-[10px] text-slate-400">
                      {index + 1}
                    </td>

                    {/* Barcode */}
                    <td data-grn-col="barcode" className="border-b border-e border-slate-200 p-0">
                      <input
                        ref={(el) => {
                          if (el) barcodeRefs.current.set(row.id, el);
                          else barcodeRefs.current.delete(row.id);
                        }}
                        type="text"
                        disabled={isRowLockedBlank}
                        value={row.barcode}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) =>
                          updateRow(row.id, {
                            productId: null,
                            barcode: e.target.value,
                            productSearch: '',
                            unitId: '',
                          })
                        }
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          const key = e.currentTarget.value.trim().toLocaleLowerCase();
                          const match = key ? productsByBarcode.get(key) : undefined;
                          if (match) {
                            selectProductForRow(row, match.product, match.unitId, true);
                          } else {
                            searchRefs.current.get(row.id)?.focus();
                          }
                        }}
                        className="w-full border-0 bg-transparent px-2 py-2 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-emerald-600 disabled:bg-slate-50/50"
                      />
                    </td>

                    {/* Item Name */}
                    <td data-grn-col="name" className="border-b border-e border-slate-200 p-0">
                      <div className="relative">
                        <input
                          ref={(el) => {
                            if (el) searchRefs.current.set(row.id, el);
                            else searchRefs.current.delete(row.id);
                          }}
                          type="text"
                          disabled={isRowLockedBlank}
                          value={row.productSearch}
                          onFocus={() => {
                            if (searchBlurTimerRef.current !== null) {
                              window.clearTimeout(searchBlurTimerRef.current);
                              searchBlurTimerRef.current = null;
                            }
                            if (row.productId === null && row.productSearch.trim()) {
                              setProductSearchOpenRowId(row.id);
                              setActiveSuggestionIndex(0);
                            }
                          }}
                          onBlur={() => {
                            searchBlurTimerRef.current = window.setTimeout(() => {
                              setProductSearchOpenRowId((cur) => (cur === row.id ? null : cur));
                            }, 120);
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateRow(row.id, {
                              productId: null,
                              barcode: '',
                              productSearch: val,
                              unitId: '',
                            });
                            setProductSearchOpenRowId(val.trim() ? row.id : null);
                            setActiveSuggestionIndex(0);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowDown' && matches.length > 0) {
                              e.preventDefault();
                              setActiveSuggestionIndex((cur) => Math.min(cur + 1, matches.length - 1));
                            } else if (e.key === 'ArrowUp' && matches.length > 0) {
                              e.preventDefault();
                              setActiveSuggestionIndex((cur) => Math.max(0, cur - 1));
                            } else if (e.key === 'Enter') {
                              e.preventDefault();
                              const currentMatches = findProductMatches(e.currentTarget.value);
                              if (currentMatches.length > 0) {
                                selectProductForRow(
                                  row,
                                  currentMatches[Math.min(activeSuggestionIndex, currentMatches.length - 1)]
                                );
                              }
                            } else if (e.key === 'Escape') {
                              setProductSearchOpenRowId(null);
                            }
                          }}
                          className="w-full border-0 bg-transparent px-2 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-emerald-600 disabled:bg-slate-50/50"
                        />
                        {unitConversion && (
                          <div className="px-2 pb-1 text-[10px] font-semibold text-emerald-700">
                            {unitConversion}
                          </div>
                        )}
                        {productSearchOpenRowId === row.id && matches.length > 0 && (
                          <div className="absolute left-0 top-full z-30 max-h-64 w-[min(460px,85vw)] overflow-y-auto rounded-b-md border border-slate-200 bg-white shadow-xl">
                            {matches.map((entry, optIdx) => (
                              <button
                                key={entry.id}
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onMouseEnter={() => setActiveSuggestionIndex(optIdx)}
                                onClick={() => selectProductForRow(row, entry)}
                                className={`flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-start text-xs last:border-0 ${
                                  optIdx === activeSuggestionIndex
                                    ? 'bg-emerald-700 text-white'
                                    : 'hover:bg-slate-100'
                                }`}
                              >
                                <span className="min-w-0 flex-1 truncate font-semibold">
                                  {isRtl ? entry.nameAr || entry.name : entry.name}
                                </span>
                                <span className="shrink-0 font-mono text-[10px] opacity-80">
                                  {text('Stock', 'المخزون')}: {entry.stock} {entry.unit}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Unit */}
                    <td className="border-b border-e border-slate-200 p-0">
                      <select
                        disabled={!product}
                        value={row.unitId}
                        onChange={(e) => {
                          if (!product) return;
                          const unit = getUnitDetails(product, e.target.value);
                          updateRow(row.id, { unitId: e.target.value, barcode: unit.barcode });
                        }}
                        className="w-full border-0 bg-transparent px-1.5 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-emerald-600 disabled:text-slate-400"
                      >
                        {product && <option value="">{product.unit}</option>}
                        {product?.multiUnits?.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                        {!product && <option value="" />}
                      </select>
                    </td>

                    {/* Ordered Qty */}
                    <td className="border-b border-e border-slate-200 p-0">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        disabled={!product}
                        value={row.orderedQty}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => updateRow(row.id, { orderedQty: e.target.value })}
                        className="w-full border-0 bg-transparent px-2 py-2 text-right font-mono text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-emerald-600 disabled:text-slate-400"
                      />
                    </td>

                    {/* Received Qty */}
                    <td className="border-b border-e border-slate-200 p-0">
                      <input
                        ref={(el) => {
                          if (el) receivedQtyRefs.current.set(row.id, el);
                          else receivedQtyRefs.current.delete(row.id);
                        }}
                        type="number"
                        min="0"
                        step="any"
                        disabled={!product}
                        value={product ? row.receivedQty : ''}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => updateRow(row.id, { receivedQty: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const nextRow = rows[index + 1];
                            if (nextRow) focusBarcode(nextRow.id);
                          }
                        }}
                        className="w-full border-0 bg-transparent px-2 py-2 text-right font-mono text-xs font-semibold text-emerald-800 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-emerald-600 disabled:text-slate-400"
                      />
                    </td>

                    {/* Damaged Qty */}
                    <td className="border-b border-e border-slate-200 p-0">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        disabled={!product}
                        value={product ? row.damagedQty : ''}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => updateRow(row.id, { damagedQty: e.target.value })}
                        className="w-full border-0 bg-transparent px-2 py-2 text-right font-mono text-xs text-red-700 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-emerald-600 disabled:text-slate-400"
                      />
                    </td>

                    {/* Batch */}
                    <td className="border-b border-e border-slate-200 p-0">
                      <input
                        type="text"
                        disabled={!product}
                        value={row.batchNumber}
                        onChange={(e) => updateRow(row.id, { batchNumber: e.target.value })}
                        className="w-full border-0 bg-transparent px-2 py-2 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-emerald-600 disabled:text-slate-400"
                      />
                    </td>

                    {/* Expiry Date */}
                    <td className="border-b border-e border-slate-200 p-0">
                      <input
                        type="date"
                        disabled={!product}
                        value={row.expiryDate}
                        onChange={(e) => updateRow(row.id, { expiryDate: e.target.value })}
                        className="w-full border-0 bg-transparent px-1.5 py-2 font-mono text-[11px] focus:outline-none focus:ring-1 focus:ring-inset focus:ring-emerald-600 disabled:text-slate-400"
                      />
                    </td>

                    {/* Remarks */}
                    <td className="border-b border-e border-slate-200 p-0">
                      <input
                        type="text"
                        disabled={!product}
                        value={row.remarks}
                        onChange={(e) => updateRow(row.id, { remarks: e.target.value })}
                        className="w-full border-0 bg-transparent px-2 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-inset focus:ring-emerald-600 disabled:text-slate-400"
                      />
                    </td>

                    {/* Delete */}
                    <td className="border-b border-slate-200 px-1 py-1 text-center">
                      {row.productId !== null && (
                        <button
                          type="button"
                          onClick={() =>
                            setRows((prev) => {
                              const filtered = prev.filter((r) => r.id !== row.id);
                              return ensureGrnRowCapacity(filtered, nextRowId).rows;
                            })
                          }
                          aria-label={text('Remove line', 'حذف السطر')}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <footer className="sticky bottom-0 z-20 flex shrink-0 flex-wrap items-center justify-between gap-4 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-8px_16px_-12px_rgba(15,23,42,0.2)]">
          <div className="flex flex-1 flex-wrap items-center gap-3 min-w-[260px]">
            <input
              type="text"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              placeholder={text('Vehicle / Ref # (optional)', 'رقم المركبة / المرجع (اختياري)')}
              className="w-44 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-700 focus:outline-none"
            />
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={text('Receiving notes...', 'ملاحظات الاستلام...')}
              className="min-w-[180px] flex-1 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-700 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-4 text-xs">
              <div>
                <span className="text-slate-500">{text('Lines', 'الأصناف')}: </span>
                <strong className="font-mono text-slate-900">{summary.lineCount}</strong>
              </div>
              <div>
                <span className="text-slate-500">{text('Received', 'المستلم')}: </span>
                <strong className="font-mono text-emerald-700">{summary.totalReceived}</strong>
                {summary.totalBaseUnits !== summary.totalReceived && (
                  <span className="ms-1 font-mono text-[10px] text-slate-500">
                    ({summary.totalBaseUnits} {text('base', 'أساسي')})
                  </span>
                )}
              </div>
              {summary.totalDamaged > 0 && (
                <div>
                  <span className="text-slate-500">{text('Damaged', 'التالف')}: </span>
                  <strong className="font-mono text-red-700">{summary.totalDamaged}</strong>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              {(!editingGrnId || editingGrnStatus === 'draft') && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSubmit(true)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>
                    {saving && savingAsDraft
                      ? text('Saving…', 'جارٍ الحفظ…')
                      : text('Save Draft (Alt+D)', 'حفظ مسودة (Alt+D)')}
                  </span>
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSubmit(false)}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>
                  {saving && !savingAsDraft
                    ? text('Saving…', 'جارٍ الحفظ…')
                    : editingGrnId
                      ? text('Update & Receive Stock (Alt+S)', 'تحديث واعتماد المخزون (Alt+S)')
                      : text('Confirm & Receive Stock (Alt+S)', 'اعتماد وإضافة للمخزون (Alt+S)')}
                </span>
              </button>
            </div>
          </div>
        </footer>
      </div>

      {/* Pending GRNs Modal */}
      {pendingModalOpen &&
        createPortal(
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/40 p-3"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setPendingModalOpen(false);
            }}
          >
            <div className="flex max-h-[84dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
              <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    {text('Pending Goods Receipts', 'سندات استلام البضائع المعلقة')}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {text(
                      'Edit drafts, print GRNs, or convert received GRNs into a Purchase Invoice.',
                      'عدّل المسودات، اطبع سند الاستلام، أو حوّل السندات المستلمة إلى فاتورة مشتريات.'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingModalOpen(false)}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </header>

              <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                <input
                  type="text"
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  placeholder={text('Search by GRN #, supplier, or DO #...', 'بحث برقم السند أو المورد أو رقم التسليم...')}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {pendingReceipts
                  .filter((g) =>
                    !modalSearch.trim()
                      ? true
                      : matchesSearchTerms(modalSearch, [g.grnNumber, g.vendorName, g.deliveryNoteNumber, g.receivedBy])
                  )
                  .map((grn) => {
                    const isSelected = selectedGrnIds.includes(grn.id);
                    return (
                      <div
                        key={grn.id}
                        className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 ${
                          isSelected ? 'border-emerald-400 bg-emerald-50/50' : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          {grn.status === 'received' && canConvertToPurchase && onLoadGoodsReceiptsToPurchase && (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) =>
                                setSelectedGrnIds((prev) =>
                                  e.target.checked ? [...prev, grn.id] : prev.filter((id) => id !== grn.id)
                                )
                              }
                              className="h-4 w-4 accent-emerald-700"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-emerald-800">{grn.grnNumber}</span>
                              {renderStatusBadge(grn.status)}
                              <span className="text-[11px] text-slate-500">{grn.receiptDate}</span>
                              {grn.deliveryNoteNumber && (
                                <span className="font-mono text-[10px] text-slate-500">DO: {grn.deliveryNoteNumber}</span>
                              )}
                            </div>
                            <div className="mt-0.5 text-xs font-semibold text-slate-900">
                              {grn.vendorName || text('No supplier', 'بدون مورد')}
                              <span className="mx-1.5 text-slate-300">·</span>
                              <span className="font-normal text-slate-500">
                                {grn.items.length} {text('items', 'أصناف')}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => loadGrnForEdit(grn)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Edit2 className="h-3 w-3" />
                            <span>{text('Edit', 'تعديل')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={printingId === grn.id}
                            onClick={() => void handlePrintGrn(grn)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {printingId === grn.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Printer className="h-3 w-3" />
                            )}
                            <span>{text('Print', 'طباعة')}</span>
                          </button>
                          {grn.status === 'received' && canConvertToPurchase && onLoadGoodsReceiptsToPurchase && (
                            <button
                              type="button"
                              onClick={() => handleConvertSelected([grn])}
                              className="inline-flex items-center gap-1 rounded bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-800"
                            >
                              <FileText className="h-3 w-3" />
                              <span>{text('To Purchase', 'لفاتورة مشتريات')}</span>
                            </button>
                          )}
                          {grn.status === 'received' && (
                            <button
                              type="button"
                              disabled={busyActionId === grn.id}
                              onClick={async () => {
                                if (
                                  !window.confirm(
                                    text(
                                      `Cancel ${grn.grnNumber} and reverse its added stock?`,
                                      `إلغاء ${grn.grnNumber} وعكس المخزون المضاف؟`
                                    )
                                  )
                                ) {
                                  return;
                                }
                                setBusyActionId(grn.id);
                                try {
                                  await onCancelGoodsReceipt(grn.id);
                                  setSelectedGrnIds((prev) => prev.filter((id) => id !== grn.id));
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Failed to cancel GRN.');
                                } finally {
                                  setBusyActionId(null);
                                }
                              }}
                              title={text('Cancel & reverse stock', 'إلغاء وعكس المخزون')}
                              className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                            >
                              <XCircle className="h-3 w-3" />
                              <span>{text('Cancel', 'إلغاء')}</span>
                            </button>
                          )}
                          {grn.status === 'draft' && (
                            <button
                              type="button"
                              disabled={busyActionId === grn.id}
                              onClick={async () => {
                                if (
                                  !window.confirm(
                                    text(`Delete draft ${grn.grnNumber}?`, `حذف المسودة ${grn.grnNumber}؟`)
                                  )
                                ) {
                                  return;
                                }
                                setBusyActionId(grn.id);
                                try {
                                  await onDeleteGoodsReceipt(grn.id);
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Failed to delete GRN.');
                                } finally {
                                  setBusyActionId(null);
                                }
                              }}
                              className="rounded border border-red-200 bg-red-50 p-1 text-red-700 hover:bg-red-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                {pendingReceipts.length === 0 && (
                  <div className="py-12 text-center text-xs text-slate-400">
                    {text('No pending goods receipts.', 'لا توجد سندات استلام معلقة.')}
                  </div>
                )}
              </div>

              {selectedGrnIds.length > 0 && canConvertToPurchase && onLoadGoodsReceiptsToPurchase && (
                <footer className="flex items-center justify-between border-t border-slate-200 bg-emerald-50/70 px-4 py-3">
                  <span className="text-xs font-semibold text-emerald-950">
                    {selectedGrnIds.length} {text('selected', 'محدد')}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleConvertSelected(pendingReceipts.filter((g) => selectedGrnIds.includes(g.id)))
                    }
                    className="rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                  >
                    {text(
                      `Convert ${selectedGrnIds.length} GRN(s) to Purchase Invoice`,
                      `تحويل ${selectedGrnIds.length} سند إلى فاتورة مشتريات`
                    )}
                  </button>
                </footer>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* History GRNs Modal */}
      {historyModalOpen &&
        createPortal(
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/40 p-3"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setHistoryModalOpen(false);
            }}
          >
            <div className="flex max-h-[84dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
              <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-bold text-slate-900">
                  {text('Goods Receipt History', 'سجل استلام البضائع')}
                </h2>
                <button
                  type="button"
                  onClick={() => setHistoryModalOpen(false)}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </header>
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                <input
                  type="text"
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  placeholder={text('Search by GRN #, supplier, or invoice #...', 'بحث برقم السند أو المورد أو الفاتورة...')}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {pastReceipts
                  .filter((g) =>
                    !modalSearch.trim()
                      ? true
                      : matchesSearchTerms(modalSearch, [
                          g.grnNumber,
                          g.vendorName,
                          g.deliveryNoteNumber,
                          g.linkedInvoiceNumber,
                        ])
                  )
                  .map((grn) => (
                    <div
                      key={grn.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900">{grn.grnNumber}</span>
                          {renderStatusBadge(grn.status)}
                          <span className="text-[11px] text-slate-500">{grn.receiptDate}</span>
                          {grn.linkedInvoiceNumber && (
                            <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-800">
                              {text('Invoice', 'فاتورة')}: {grn.linkedInvoiceNumber}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-700">
                          {grn.vendorName || '—'} · {grn.items.length} {text('items', 'أصناف')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={printingId === grn.id}
                          onClick={() => void handlePrintGrn(grn)}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Printer className="h-3 w-3" />
                          <span>{text('Print', 'طباعة')}</span>
                        </button>
                        {grn.status === 'cancelled' && (
                          <button
                            type="button"
                            disabled={busyActionId === grn.id}
                            onClick={async () => {
                              if (!window.confirm(text(`Delete ${grn.grnNumber}?`, `حذف ${grn.grnNumber}؟`))) return;
                              setBusyActionId(grn.id);
                              try {
                                await onDeleteGoodsReceipt(grn.id);
                              } finally {
                                setBusyActionId(null);
                              }
                            }}
                            className="rounded border border-red-200 bg-red-50 p-1 text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                {pastReceipts.length === 0 && (
                  <div className="py-12 text-center text-xs text-slate-400">
                    {text('No invoiced or cancelled goods receipts yet.', 'لا توجد سندات مفوترة أو ملغاة بعد.')}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {printSummaryGrn && (
        <GoodsReceiptPrintSummaryModal
          grn={printSummaryGrn}
          settings={settings}
          onClose={() => setPrintSummaryGrn(null)}
        />
      )}
    </section>
  );
};
