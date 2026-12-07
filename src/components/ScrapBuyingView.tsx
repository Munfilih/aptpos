import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  FileCheck2,
  History,
  Languages,
  Loader2,
  Plus,
  Printer,
  Scale,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import type {
  Product,
  ScrapBuyingStatus,
  ScrapBuyingVoucher,
  StoreSettings,
  Vendor,
} from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { translateEnglishToArabic } from '../utils/arabicTranslate';
import { ScrapBuyingPrintSummaryModal } from './ScrapBuyingPrintSummaryModal';

interface ScrapBuyingViewProps {
  products: Product[];
  vendors: Vendor[];
  scrapBuyings: ScrapBuyingVoucher[];
  settings: StoreSettings;
  currentUserName?: string;
  onRefresh: () => Promise<void> | void;
}

interface DraftLine {
  key: string;
  productId: number | '';
  itemQuery: string;
  unit: string;
  unitsPerBase: number;
  grossWeight: string;
  deductionValue: string;
  deductionMode: 'UNIT' | 'PERCENT';
  deductionReason: string;
  rate: string;
}

interface UnitOption {
  unit: string;
  unitsPerBase: number;
  defaultRate?: number;
}

const COMMON_UNITS = ['Kg', 'Ton', 'Pcs', 'Box', 'Bag', 'Drum', 'Ltr', 'Mtr'];

function getUnitOptionsForProduct(prod?: Product): UnitOption[] {
  if (!prod) {
    return COMMON_UNITS.map((u) => ({ unit: u, unitsPerBase: 1 }));
  }
  const baseUnit = (prod.unit || 'Kg').trim() || 'Kg';
  const baseRate = prod.costPrice > 0 ? prod.costPrice : prod.retailPrice;
  const options: UnitOption[] = [{ unit: baseUnit, unitsPerBase: 1, defaultRate: baseRate }];
  const seen = new Set<string>([baseUnit.toLowerCase()]);

  // Product's configured multi-units
  for (const mu of prod.multiUnits || []) {
    const name = (mu.name || '').trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    const upb = Number(mu.unitsPerBase) > 0 ? Number(mu.unitsPerBase) : 1;
    seen.add(name.toLowerCase());
    options.push({
      unit: name,
      unitsPerBase: upb,
      defaultRate:
        mu.price && mu.price > 0
          ? mu.price
          : baseRate > 0
            ? Number((baseRate * upb).toFixed(4))
            : 0,
    });
  }

  // Standard weight conversions when base unit is Kg, Ton, or g
  const baseLower = baseUnit.toLowerCase();
  if (baseLower === 'kg' || baseLower === 'kgs' || baseLower === 'kilogram') {
    if (!seen.has('ton')) {
      seen.add('ton');
      options.push({
        unit: 'Ton',
        unitsPerBase: 1000,
        defaultRate: baseRate > 0 ? Number((baseRate * 1000).toFixed(2)) : 0,
      });
    }
    if (!seen.has('g')) {
      seen.add('g');
      options.push({
        unit: 'g',
        unitsPerBase: 0.001,
        defaultRate: baseRate > 0 ? Number((baseRate * 0.001).toFixed(4)) : 0,
      });
    }
  } else if (baseLower === 'ton' || baseLower === 'tons' || baseLower === 'mt') {
    if (!seen.has('kg')) {
      seen.add('kg');
      options.push({
        unit: 'Kg',
        unitsPerBase: 0.001,
        defaultRate: baseRate > 0 ? Number((baseRate * 0.001).toFixed(4)) : 0,
      });
    }
  }

  return options;
}

function formatUnitSummary(entries: Array<{ qty: number; unit: string }>): string {
  const map = new Map<string, number>();
  for (const e of entries) {
    if (!e.qty || e.qty === 0) continue;
    const u = (e.unit || 'Kg').trim() || 'Kg';
    map.set(u, (map.get(u) || 0) + e.qty);
  }
  if (map.size === 0) return '0';
  return Array.from(map.entries())
    .map(([u, q]) => `${Number(q.toFixed(3))} ${u}`)
    .join(' · ');
}

const makeEmptyLine = (): DraftLine => ({
  key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  productId: '',
  itemQuery: '',
  unit: '',
  unitsPerBase: 1,
  grossWeight: '',
  deductionValue: '',
  deductionMode: 'UNIT',
  deductionReason: '',
  rate: '',
});

const todayIso = () => new Date().toISOString().slice(0, 10);

export const ScrapBuyingView: React.FC<ScrapBuyingViewProps> = ({
  products,
  vendors,
  scrapBuyings,
  settings,
  currentUserName,
  onRefresh,
}) => {
  const { isRtl } = useLanguage();
  const text = (en: string, ar: string) => (isRtl ? ar : en);
  const currency = settings.currencySymbol || 'SAR';
  const decimals = settings.decimalPoints ?? 2;
  const fmtMoney = (v: number) => `${currency} ${Number(v || 0).toFixed(decimals)}`;

  const [activeSubTab, setActiveSubTab] = useState<'new' | 'history'>('new');

  // Form state
  const [sellerMode, setSellerMode] = useState<'vendor' | 'walkin'>('vendor');
  const [vendorId, setVendorId] = useState<number | ''>('');
  const [walkinName, setWalkinName] = useState('');
  const [sellerIdNumber, setSellerIdNumber] = useState('');
  const [sellerPhone, setSellerPhone] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [driverName, setDriverName] = useState('');
  const [buyingDate, setBuyingDate] = useState(todayIso);
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>(() => [makeEmptyLine(), makeEmptyLine(), makeEmptyLine()]);
  const cellRefs = useRef<Map<string, HTMLElement>>(new Map());
  const pendingFocusKeyRef = useRef<string | null>(null);

  // Searchable Item Combobox state (portaled so it never clips inside table overflow)
  const [openItemRow, setOpenItemRow] = useState<{
    key: string;
    rowIdx: number;
    rect: { top: number; left: number; width: number };
  } | null>(null);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const openDropdownForInput = (key: string, rowIdx: number, el: HTMLElement | null) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = Math.max(r.width, 320);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    setOpenItemRow({
      key,
      rowIdx,
      rect: {
        top: r.bottom + 2,
        left: Math.min(r.left, maxLeft),
        width,
      },
    });
    setActiveMatchIdx(0);
  };

  const activeSearchMatches = useMemo(() => {
    if (!openItemRow) return [];
    const targetLine = lines.find((l) => l.key === openItemRow.key);
    const q = (targetLine?.itemQuery || '').trim().toLowerCase();
    if (!q) return products.slice(0, 30);
    return products
      .filter((p) => {
        if (p.name.toLowerCase().includes(q)) return true;
        if (p.nameAr && p.nameAr.toLowerCase().includes(q)) return true;
        if (p.sku && p.sku.toLowerCase().includes(q)) return true;
        if (p.barcode && p.barcode.toLowerCase().includes(q)) return true;
        if (p.additionalBarcodes?.some((b) => b.barcode.toLowerCase().includes(q))) return true;
        return false;
      })
      .slice(0, 30);
  }, [openItemRow, lines, products]);

  const selectProductForRow = (lineKey: string, rowIdx: number, prod: Product) => {
    const label = isRtl && prod.nameAr ? prod.nameAr : prod.name;
    const baseUnit = (prod.unit || 'Kg').trim() || 'Kg';
    const defaultRate = prod.costPrice > 0 ? prod.costPrice : prod.retailPrice;
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== lineKey) return l;
        return {
          ...l,
          productId: prod.id,
          itemQuery: label,
          unit: baseUnit,
          unitsPerBase: 1,
          rate: l.rate || (defaultRate > 0 ? String(defaultRate) : ''),
        };
      })
    );
    setOpenItemRow(null);
    window.requestAnimationFrame(() => focusCell(rowIdx, 'gross'));
  };

  const handleUnitChange = (lineKey: string, nextUnit: string) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== lineKey) return l;
        const prod = typeof l.productId === 'number' ? productMap.get(l.productId) : undefined;
        const opts = getUnitOptionsForProduct(prod);
        const picked = opts.find((o) => o.unit === nextUnit);
        const nextUpb = picked ? picked.unitsPerBase : 1;
        const nextRate =
          picked && picked.defaultRate && picked.defaultRate > 0
            ? String(picked.defaultRate)
            : l.rate;
        return {
          ...l,
          unit: nextUnit,
          unitsPerBase: nextUpb,
          rate: nextRate,
        };
      })
    );
  };

  const registerCellRef = (rowIdx: number, col: string) => (el: HTMLElement | null) => {
    const id = `${rowIdx}:${col}`;
    if (el) {
      cellRefs.current.set(id, el);
    } else {
      cellRefs.current.delete(id);
    }
  };

  const focusCell = (rowIdx: number, col: string) => {
    const el = cellRefs.current.get(`${rowIdx}:${col}`);
    if (el) {
      el.focus();
      if (el instanceof HTMLInputElement) el.select();
    }
  };

  useEffect(() => {
    if (pendingFocusKeyRef.current) {
      const target = pendingFocusKeyRef.current;
      pendingFocusKeyRef.current = null;
      const [rStr, col] = target.split(':');
      focusCell(Number(rStr), col);
    }
  }, [lines.length]);

  const COL_ORDER = ['item', 'unit', 'gross', 'deduct', 'reason', 'rate'] as const;

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
    rowIdx: number,
    col: (typeof COL_ORDER)[number]
  ) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleSave();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const colIdx = COL_ORDER.indexOf(col);
      if (colIdx < COL_ORDER.length - 1) {
        focusCell(rowIdx, COL_ORDER[colIdx + 1]);
      } else if (rowIdx < lines.length - 1) {
        focusCell(rowIdx + 1, 'item');
      } else {
        pendingFocusKeyRef.current = `${rowIdx + 1}:item`;
        setLines((prev) => [...prev, makeEmptyLine()]);
      }
      return;
    }
    if (col !== 'item' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const nextRow = e.key === 'ArrowDown' ? rowIdx + 1 : rowIdx - 1;
      if (nextRow >= 0 && nextRow < lines.length) {
        focusCell(nextRow, col);
      } else if (e.key === 'ArrowDown' && nextRow === lines.length) {
        pendingFocusKeyRef.current = `${nextRow}:${col}`;
        setLines((prev) => [...prev, makeEmptyLine()]);
      }
    }
  };

  // Instant Payment Voucher state
  const [issuePaymentNow, setIssuePaymentNow] = useState(true);
  const [paymentType, setPaymentType] = useState<'CASH' | 'BANK'>('CASH');
  const [paidAmountText, setPaidAmountText] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Print modal state
  const [printVoucher, setPrintVoucher] = useState<ScrapBuyingVoucher | null>(null);

  // History tab state
  const [statusFilter, setStatusFilter] = useState<'all' | ScrapBuyingStatus>('temporary');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [cancellingId, setCancellingId] = useState<number | null>(null);

  // Finalize modal state
  const [finalizeIds, setFinalizeIds] = useState<number[] | null>(null);
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayIso);
  const [taxRateText, setTaxRateText] = useState('0');
  const [finalizeNotes, setFinalizeNotes] = useState('');
  const [finalizing, setFinalizing] = useState(false);
  const [finalizeError, setFinalizeError] = useState<string | null>(null);

  // Standard Vendor Creation modal state (matches VendorsView)
  const EMPTY_VENDOR_FORM = {
    name: '',
    nameAr: '',
    contactPerson: '',
    phone: '',
    email: '',
    taxNumber: '',
    crNumber: '',
    buildingNo: '',
    streetName: '',
    district: '',
    city: '',
    postalCode: '',
    country: 'Saudi Arabia',
    address: '',
    isCustomer: false,
  };
  const [showAddVendorModal, setShowAddVendorModal] = useState(false);
  const [vendorForm, setVendorForm] = useState(EMPTY_VENDOR_FORM);
  const [translatingVendorAr, setTranslatingVendorAr] = useState(false);
  const [savingVendor, setSavingVendor] = useState(false);
  const [vendorError, setVendorError] = useState<string | null>(null);

  const handleCreateVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    setVendorError(null);
    if (!vendorForm.name.trim()) {
      setVendorError(text('Company / Vendor name is required.', 'اسم الشركة / المورد مطلوب.'));
      return;
    }
    setSavingVendor(true);
    try {
      const res = await fetch('/api/vendors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: vendorForm.name.trim(),
          nameAr: vendorForm.nameAr.trim(),
          contactPerson: vendorForm.contactPerson.trim(),
          phone: vendorForm.phone.trim(),
          email: vendorForm.email.trim(),
          taxNumber: vendorForm.taxNumber.trim(),
          crNumber: vendorForm.crNumber.trim(),
          buildingNo: vendorForm.buildingNo.trim(),
          streetName: vendorForm.streetName.trim(),
          district: vendorForm.district.trim(),
          city: vendorForm.city.trim(),
          postalCode: vendorForm.postalCode.trim(),
          country: vendorForm.country.trim() || 'Saudi Arabia',
          address: vendorForm.address.trim(),
          isCustomer: vendorForm.isCustomer,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to add vendor.');
      }
      await onRefresh();
      setSellerMode('vendor');
      setVendorId(Number(data.id));
      if (data.phone) setSellerPhone(String(data.phone));
      setVendorForm(EMPTY_VENDOR_FORM);
      setShowAddVendorModal(false);
    } catch (err) {
      setVendorError((err as Error).message);
    } finally {
      setSavingVendor(false);
    }
  };

  const productMap = useMemo(() => {
    const map = new Map<number, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const computedLines = useMemo(() => {
    return lines.map((line) => {
      const gross = Math.max(0, Number(line.grossWeight) || 0);
      const rawDed = Math.max(0, Number(line.deductionValue) || 0);
      const deductionKg =
        line.deductionMode === 'PERCENT'
          ? Number(((gross * Math.min(rawDed, 100)) / 100).toFixed(4))
          : Number(rawDed.toFixed(4));
      const net = Math.max(0, Number((gross - deductionKg).toFixed(4)));
      const rate = Math.max(0, Number(line.rate) || 0);
      const total = Number((net * rate).toFixed(2));
      return {
        ...line,
        gross,
        deductionKg,
        net,
        rate,
        total,
      };
    });
  }, [lines]);

  const totals = useMemo(() => {
    const gross = computedLines.reduce((s, l) => s + l.gross, 0);
    const deduction = computedLines.reduce((s, l) => s + l.deductionKg, 0);
    const net = computedLines.reduce((s, l) => s + l.net, 0);
    const subtotal = Number(computedLines.reduce((s, l) => s + l.total, 0).toFixed(2));
    const paid = issuePaymentNow ? Math.max(0, Number(paidAmountText) || 0) : 0;
    const balance = Math.max(0, Number((subtotal - paid).toFixed(2)));
    return { gross, deduction, net, subtotal, paid, balance };
  }, [computedLines, issuePaymentNow, paidAmountText]);

  const handleVendorChange = (val: string) => {
    const id = val ? Number(val) : '';
    setVendorId(id);
    if (typeof id === 'number') {
      const found = vendors.find((v) => v.id === id);
      if (found && !sellerPhone) {
        setSellerPhone(found.phone || '');
      }
    }
  };

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.productId !== undefined && typeof patch.productId === 'number') {
          const prod = productMap.get(patch.productId);
          if (prod && !l.rate) {
            const defaultRate = prod.costPrice > 0 ? prod.costPrice : prod.retailPrice;
            if (defaultRate > 0) next.rate = String(defaultRate);
          }
        }
        return next;
      })
    );
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length <= 1 ? [makeEmptyLine()] : prev.filter((l) => l.key !== key)));
  };

  const resetForm = () => {
    setVendorId('');
    setWalkinName('');
    setSellerIdNumber('');
    setSellerPhone('');
    setVehiclePlate('');
    setDriverName('');
    setBuyingDate(todayIso());
    setNotes('');
    setLines([makeEmptyLine(), makeEmptyLine(), makeEmptyLine()]);
    setIssuePaymentNow(true);
    setPaymentType('CASH');
    setPaidAmountText('');
    setError(null);
  };

  const handleSave = async () => {
    setError(null);
    setSuccessMsg(null);

    const validItems = computedLines.filter(
      (l) => typeof l.productId === 'number' && l.productId > 0 && l.gross > 0
    );
    if (validItems.length === 0) {
      setError(
        text(
          'Add at least one item with a valid Gross Weight.',
          'أضف صنفاً واحداً على الأقل بوزن قائم صحيح.'
        )
      );
      return;
    }
    for (const item of validItems) {
      if (item.net <= 0) {
        setError(
          text(
            'Net Weight (Gross - Deduction) must be greater than zero on every line.',
            'يجب أن يكون الوزن الصافي (القائم - الخصم) أكبر من صفر في كل سطر.'
          )
        );
        return;
      }
    }

    const resolvedVendorName =
      sellerMode === 'vendor' && typeof vendorId === 'number'
        ? vendors.find((v) => v.id === vendorId)?.name || ''
        : walkinName.trim() || text('Walk-in Seller', 'بائع نقدي');

    setSubmitting(true);
    try {
      const res = await fetch('/api/scrap-buying', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buyingDate,
          vendorId: sellerMode === 'vendor' && typeof vendorId === 'number' ? vendorId : null,
          vendorName: resolvedVendorName,
          sellerIdNumber: sellerIdNumber.trim(),
          sellerPhone: sellerPhone.trim(),
          vehiclePlate: vehiclePlate.trim(),
          driverName: driverName.trim(),
          paidAmount: issuePaymentNow ? Math.max(0, Number(paidAmountText) || 0) : 0,
          paymentType,
          notes: notes.trim(),
          createdBy: currentUserName || 'Cashier',
          items: validItems.map((it) => ({
            productId: Number(it.productId),
            unit: it.unit || 'Kg',
            unitsPerBase: it.unitsPerBase > 0 ? it.unitsPerBase : 1,
            grossWeight: it.gross,
            deductionWeight: it.deductionKg,
            deductionReason: it.deductionReason.trim(),
            rate: it.rate,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save Temporary Buying Invoice.');
      }
      await onRefresh();
      resetForm();
      setPrintVoucher(data as ScrapBuyingVoucher);
      setSuccessMsg(
        text(
          `Saved Temporary Buying Invoice ${data.voucherNumber}. Stock updated.`,
          `تم حفظ فاتورة الشراء المؤقتة ${data.voucherNumber} وتحديث المخزون.`
        )
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  // History stats & filtering
  const pendingVouchers = useMemo(
    () => scrapBuyings.filter((v) => v.status === 'temporary'),
    [scrapBuyings]
  );
  const pendingTotalAmount = useMemo(
    () => pendingVouchers.reduce((s, v) => s + Number(v.subtotal || 0), 0),
    [pendingVouchers]
  );
  const pendingTotalNetKg = useMemo(
    () =>
      pendingVouchers.reduce(
        (s, v) => s + v.items.reduce((is, it) => is + Number(it.netWeight || 0), 0),
        0
      ),
    [pendingVouchers]
  );
  const invoicedCount = useMemo(
    () => scrapBuyings.filter((v) => v.status === 'invoiced').length,
    [scrapBuyings]
  );

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scrapBuyings.filter((v) => {
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      if (!q) return true;
      return (
        v.voucherNumber.toLowerCase().includes(q) ||
        v.vendorName.toLowerCase().includes(q) ||
        v.vehiclePlate.toLowerCase().includes(q) ||
        v.sellerIdNumber.toLowerCase().includes(q) ||
        v.linkedInvoiceNumber.toLowerCase().includes(q) ||
        v.items.some((i) => i.productName.toLowerCase().includes(q))
      );
    });
  }, [scrapBuyings, statusFilter, searchQuery]);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const openFinalizeModal = (ids: number[]) => {
    if (ids.length === 0) return;
    setFinalizeIds(ids);
    setSupplierInvoiceNumber('');
    setInvoiceDate(todayIso());
    setTaxRateText('0');
    setFinalizeNotes('');
    setFinalizeError(null);
  };

  const finalizePreview = useMemo(() => {
    if (!finalizeIds) return null;
    const list = scrapBuyings.filter((v) => finalizeIds.includes(v.id));
    const subtotal = Number(list.reduce((s, v) => s + Number(v.subtotal || 0), 0).toFixed(2));
    const paidViaPv = Number(list.reduce((s, v) => s + Number(v.paidAmount || 0), 0).toFixed(2));
    const netKg = list.reduce(
      (s, v) => s + v.items.reduce((is, it) => is + Number(it.netWeight || 0), 0),
      0
    );
    const taxRate = Math.max(0, Number(taxRateText) || 0);
    const taxAmount = Number(((subtotal * taxRate) / 100).toFixed(2));
    const grandTotal = Number((subtotal + taxAmount).toFixed(2));
    const balance = Math.max(0, Number((grandTotal - paidViaPv).toFixed(2)));
    return { list, subtotal, paidViaPv, netKg, taxRate, taxAmount, grandTotal, balance };
  }, [finalizeIds, scrapBuyings, taxRateText]);

  const handleConfirmFinalize = async () => {
    if (!finalizeIds || finalizeIds.length === 0) return;
    if (!supplierInvoiceNumber.trim()) {
      setFinalizeError(
        text('Please enter the Official Supplier Invoice Number.', 'يرجى إدخال رقم فاتورة المورد الرسمية.')
      );
      return;
    }
    setFinalizing(true);
    setFinalizeError(null);
    try {
      const res = await fetch('/api/scrap-buying/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voucherIds: finalizeIds,
          supplierInvoiceNumber: supplierInvoiceNumber.trim(),
          invoiceDate,
          taxRate: Math.max(0, Number(taxRateText) || 0),
          notes: finalizeNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to finalize official purchase invoice.');
      }
      await onRefresh();
      setFinalizeIds(null);
      setSelectedIds([]);
      setSuccessMsg(
        text(
          `Finalized into Official Purchase Invoice ${data.purchase?.invoiceNumber || supplierInvoiceNumber}. Linked Payment Vouchers auto-allocated.`,
          `تم الاعتماد في فاتورة المشتريات الرسمية ${data.purchase?.invoiceNumber || supplierInvoiceNumber} وترحيل سندات الصرف تلقائياً.`
        )
      );
    } catch (err) {
      setFinalizeError((err as Error).message);
    } finally {
      setFinalizing(false);
    }
  };

  const handleCancelVoucher = async (v: ScrapBuyingVoucher) => {
    const confirmed = window.confirm(
      text(
        `Cancel Temporary Buying Invoice ${v.voucherNumber}? This will reverse added stock and remove its linked Payment Voucher (if any).`,
        `هل تريد إلغاء فاتورة الشراء المؤقتة ${v.voucherNumber}؟ سيتم عكس المخزون وحذف سند الصرف المرتبط إن وجد.`
      )
    );
    if (!confirmed) return;
    setCancellingId(v.id);
    setError(null);
    try {
      const res = await fetch(`/api/scrap-buying/${v.id}/cancel`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to cancel voucher.');
      await onRefresh();
      setSelectedIds((prev) => prev.filter((x) => x !== v.id));
      setSuccessMsg(
        text(
          `Cancelled ${v.voucherNumber} and reversed stock.`,
          `تم إلغاء ${v.voucherNumber} وعكس المخزون.`
        )
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="h-full flex flex-col bg-slate-100 dark:bg-slate-950 overflow-hidden" dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Compact Top Bar */}
      <div className="px-4 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shadow-sm">
            <Scale className="w-4 h-4" />
          </div>
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-sm font-extrabold text-slate-900 dark:text-white tracking-tight">
              {text('Temporary Buying', 'الشراء المؤقت')}
            </h1>
          </div>
        </div>

        {/* Sub-tab Switcher */}
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveSubTab('new')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold transition-all ${
              activeSubTab === 'new'
                ? 'bg-white dark:bg-slate-700 text-amber-700 dark:text-amber-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            {text('New Buying Slip', 'فاتورة شراء مؤقتة جديدة')}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('history')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold transition-all ${
              activeSubTab === 'history'
                ? 'bg-white dark:bg-slate-700 text-amber-700 dark:text-amber-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            {text('Pending & History', 'المعلق والسجل')}
            {pendingVouchers.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-amber-500 text-white">
                {pendingVouchers.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Banners */}
      {(error || successMsg) && (
        <div className="px-4 pt-2 shrink-0 space-y-1.5">
          {error && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
              </span>
              <button type="button" onClick={() => setError(null)} className="p-0.5 hover:opacity-75">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {successMsg && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {successMsg}
              </span>
              <button type="button" onClick={() => setSuccessMsg(null)} className="p-0.5 hover:opacity-75">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Content */}
      {activeSubTab === 'new' ? (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Compact 1-Strip Document Header */}
          <div className="px-4 py-2 bg-slate-50 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-12 gap-2 items-end">
              {/* Seller / Supplier with compact inline toggle */}
              <div className="col-span-2 sm:col-span-4 lg:col-span-3">
                <div className="flex items-center justify-between mb-0.5">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {sellerMode === 'vendor'
                      ? text('Supplier', 'المورد')
                      : text('Walk-in Seller', 'البائع')}
                  </label>
                  <div className="inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setSellerMode('vendor')}
                      className={`px-1.5 py-0.5 flex items-center gap-0.5 ${
                        sellerMode === 'vendor'
                          ? 'bg-amber-600 text-white'
                          : 'bg-white dark:bg-slate-800 text-slate-500'
                      }`}
                    >
                      <UserCheck className="w-2.5 h-2.5" />
                      {text('Supplier', 'مورد')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSellerMode('walkin')}
                      className={`px-1.5 py-0.5 flex items-center gap-0.5 ${
                        sellerMode === 'walkin'
                          ? 'bg-amber-600 text-white'
                          : 'bg-white dark:bg-slate-800 text-slate-500'
                      }`}
                    >
                      <UserPlus className="w-2.5 h-2.5" />
                      {text('Walk-in', 'عابر')}
                    </button>
                  </div>
                </div>
                {sellerMode === 'vendor' ? (
                  <div className="flex items-center gap-1">
                    <select
                      value={vendorId}
                      onChange={(e) => handleVendorChange(e.target.value)}
                      className="flex-1 min-w-0 h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                    >
                      <option value="">{text('— Select Supplier —', '— اختر المورد —')}</option>
                      {vendors.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} {v.phone ? `(${v.phone})` : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setVendorError(null);
                        setShowAddVendorModal(true);
                      }}
                      className="h-8 px-2 rounded border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 inline-flex items-center justify-center shrink-0 transition-colors"
                      title={text('Add New Vendor', 'إضافة مورد جديد')}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <input
                    type="text"
                    value={walkinName}
                    onChange={(e) => setWalkinName(e.target.value)}
                    placeholder={text('Seller name...', 'اسم البائع...')}
                    className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                )}
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">
                  {text('ID / Iqama #', 'الهوية / الإقامة')}
                </label>
                <input
                  type="text"
                  value={sellerIdNumber}
                  onChange={(e) => setSellerIdNumber(e.target.value)}
                  placeholder="10xxxxxxxx"
                  className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">
                  {text('Phone', 'الجوال')}
                </label>
                <input
                  type="text"
                  value={sellerPhone}
                  onChange={(e) => setSellerPhone(e.target.value)}
                  placeholder="05xxxxxxxx"
                  className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div className="lg:col-span-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">
                  {text('Plate #', 'اللوحة')}
                </label>
                <input
                  type="text"
                  value={vehiclePlate}
                  onChange={(e) => setVehiclePlate(e.target.value)}
                  placeholder="ABC 1234"
                  className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">
                  {text('Date', 'التاريخ')}
                </label>
                <input
                  type="date"
                  value={buyingDate}
                  onChange={(e) => setBuyingDate(e.target.value)}
                  className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div className="col-span-2 sm:col-span-2 lg:col-span-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">
                  {text('Notes / Ticket #', 'ملاحظات / تذكرة')}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={text('Optional...', 'اختياري...')}
                  className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>
            </div>
          </div>

          <datalist id="scrap-deduction-reasons">
            <option value="Moisture / Dirt" />
            <option value="Plastic / Insulation" />
            <option value="Iron / Mixed Metal" />
            <option value="Container / Tare" />
            <option value="Oil / Rust" />
          </datalist>

          {/* Excel-Style Spreadsheet Table */}
          <div className="flex-1 overflow-auto bg-white dark:bg-slate-900">
            <table className="w-full border-collapse text-xs table-fixed min-w-[820px]">
              <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 select-none">
                <tr>
                  <th className="w-9 border border-slate-300 dark:border-slate-700 py-1.5 text-center font-mono text-[11px] font-bold">
                    #
                  </th>
                  <th className="w-[24%] border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-start font-bold uppercase text-[11px] tracking-wide">
                    {text('Item', 'الصنف')}
                  </th>
                  <th className="w-[8%] border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center font-bold uppercase text-[11px] tracking-wide">
                    {text('Unit', 'الوحدة')}
                  </th>
                  <th className="w-[10%] border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-end font-bold uppercase text-[11px] tracking-wide">
                    {text('Gross Qty', 'القائم')}
                  </th>
                  <th className="w-[13%] border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-end font-bold uppercase text-[11px] tracking-wide">
                    {text('Deduction', 'الخصم')}
                  </th>
                  <th className="w-[14%] border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-start font-bold uppercase text-[11px] tracking-wide">
                    {text('Reason', 'السبب')}
                  </th>
                  <th className="w-[10%] border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-end font-bold uppercase text-[11px] tracking-wide bg-amber-50/80 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">
                    {text('Net Qty', 'الصافي')}
                  </th>
                  <th className="w-[10%] border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-end font-bold uppercase text-[11px] tracking-wide">
                    {text('Rate', 'السعر')}
                  </th>
                  <th className="w-[11%] border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-end font-bold uppercase text-[11px] tracking-wide">
                    {text('Total', 'الإجمالي')}
                  </th>
                  <th className="w-8 border border-slate-300 dark:border-slate-700 py-1.5 text-center"></th>
                </tr>
              </thead>
              <tbody>
                {computedLines.map((line, rowIdx) => (
                  <tr
                    key={line.key}
                    className="group odd:bg-white even:bg-slate-50/40 dark:odd:bg-slate-900 dark:even:bg-slate-900/60 hover:bg-amber-50/30 dark:hover:bg-amber-950/15"
                  >
                    {/* Excel Row Header */}
                    <td className="border border-slate-200 dark:border-slate-700/80 bg-slate-100/80 dark:bg-slate-800/70 text-center font-mono text-[11px] text-slate-500 dark:text-slate-400 select-none">
                      {rowIdx + 1}
                    </td>

                    {/* Searchable Item Cell (plain Excel cell) */}
                    <td className="border border-slate-200 dark:border-slate-700/80 p-0">
                      <div className="relative flex items-center h-9">
                        <input
                          ref={registerCellRef(rowIdx, 'item')}
                          type="text"
                          value={line.itemQuery}
                          onFocus={(e) => openDropdownForInput(line.key, rowIdx, e.currentTarget)}
                          onBlur={() => {
                            window.setTimeout(() => {
                              setOpenItemRow((prev) => (prev?.key === line.key ? null : prev));
                            }, 120);
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateLine(line.key, {
                              itemQuery: val,
                              productId: '',
                            });
                            openDropdownForInput(line.key, rowIdx, e.currentTarget);
                          }}
                          onKeyDown={(e) => {
                            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                              e.preventDefault();
                              setOpenItemRow(null);
                              void handleSave();
                              return;
                            }
                            const isOpen = openItemRow?.key === line.key;
                            if (e.key === 'Escape' && isOpen) {
                              e.preventDefault();
                              setOpenItemRow(null);
                              return;
                            }
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              if (!isOpen) {
                                openDropdownForInput(line.key, rowIdx, e.currentTarget);
                              } else if (activeSearchMatches.length > 0) {
                                setActiveMatchIdx((i) => Math.min(i + 1, activeSearchMatches.length - 1));
                              }
                              return;
                            }
                            if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              if (isOpen && activeSearchMatches.length > 0) {
                                setActiveMatchIdx((i) => Math.max(i - 1, 0));
                              } else if (rowIdx > 0) {
                                focusCell(rowIdx - 1, 'item');
                              }
                              return;
                            }
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const q = line.itemQuery.trim().toLowerCase();
                              const exact = q
                                ? products.find(
                                    (p) =>
                                      (p.barcode && p.barcode.toLowerCase() === q) ||
                                      (p.sku && p.sku.toLowerCase() === q) ||
                                      p.additionalBarcodes?.some((b) => b.barcode.toLowerCase() === q)
                                  )
                                : undefined;
                              if (exact) {
                                selectProductForRow(line.key, rowIdx, exact);
                                return;
                              }
                              if (isOpen && activeSearchMatches.length > 0 && !line.productId) {
                                const picked = activeSearchMatches[activeMatchIdx] || activeSearchMatches[0];
                                if (picked) {
                                  selectProductForRow(line.key, rowIdx, picked);
                                  return;
                                }
                              }
                              setOpenItemRow(null);
                              focusCell(rowIdx, 'gross');
                            }
                          }}
                          className="w-full h-9 px-2 bg-transparent border-0 text-xs font-medium text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-inset focus:ring-amber-500 focus:bg-amber-50/50 dark:focus:bg-amber-950/30"
                        />
                        {line.itemQuery && (
                          <button
                            type="button"
                            tabIndex={-1}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              updateLine(line.key, { productId: '', itemQuery: '' });
                              focusCell(rowIdx, 'item');
                            }}
                            className="px-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                            title={text('Clear item', 'مسح الصنف')}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </td>

                    {/* Unit Cell */}
                    <td className="border border-slate-200 dark:border-slate-700/80 p-0">
                      <select
                        ref={registerCellRef(rowIdx, 'unit')}
                        value={line.unit}
                        onChange={(e) => handleUnitChange(line.key, e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'unit')}
                        className="w-full h-9 px-1.5 bg-transparent border-0 text-xs text-center font-bold text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-inset focus:ring-amber-500 focus:bg-amber-50/50 dark:focus:bg-amber-950/30"
                      >
                        {!line.unit && <option value="" className="bg-white dark:bg-slate-900"></option>}
                        {getUnitOptionsForProduct(
                          typeof line.productId === 'number'
                            ? productMap.get(line.productId)
                            : undefined
                        ).map((opt) => (
                          <option
                            key={opt.unit}
                            value={opt.unit}
                            className="bg-white dark:bg-slate-900"
                          >
                            {opt.unit}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* Gross Qty Cell */}
                    <td className="border border-slate-200 dark:border-slate-700/80 p-0">
                      <input
                        ref={registerCellRef(rowIdx, 'gross')}
                        type="number"
                        step="any"
                        min="0"
                        value={line.grossWeight}
                        onChange={(e) => updateLine(line.key, { grossWeight: e.target.value })}
                        onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'gross')}
                        className="w-full h-9 px-2 bg-transparent border-0 text-xs text-end font-semibold tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-inset focus:ring-amber-500 focus:bg-amber-50/50 dark:focus:bg-amber-950/30"
                      />
                    </td>

                    {/* Deduction Cell with inline Unit / % toggle */}
                    <td className="border border-slate-200 dark:border-slate-700/80 p-0">
                      <div className="flex items-center h-9">
                        <input
                          ref={registerCellRef(rowIdx, 'deduct')}
                          type="number"
                          step="any"
                          min="0"
                          value={line.deductionValue}
                          onChange={(e) => updateLine(line.key, { deductionValue: e.target.value })}
                          onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'deduct')}
                          className="w-full h-full px-2 bg-transparent border-0 text-xs text-end font-semibold tabular-nums text-rose-700 dark:text-rose-300 outline-none focus:ring-2 focus:ring-inset focus:ring-rose-500 focus:bg-rose-50/40 dark:focus:bg-rose-950/30"
                        />
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() =>
                            updateLine(line.key, {
                              deductionMode: line.deductionMode === 'UNIT' ? 'PERCENT' : 'UNIT',
                            })
                          }
                          className="h-full px-2 border-s border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[10px] font-extrabold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 shrink-0"
                          title={text('Switch Unit / %', 'تبديل الوحدة / %')}
                        >
                          {line.deductionMode === 'UNIT' ? line.unit || 'Qty' : '%'}
                        </button>
                      </div>
                    </td>

                    {/* Reason Cell */}
                    <td className="border border-slate-200 dark:border-slate-700/80 p-0">
                      <input
                        ref={registerCellRef(rowIdx, 'reason')}
                        type="text"
                        list="scrap-deduction-reasons"
                        value={line.deductionReason}
                        onChange={(e) => updateLine(line.key, { deductionReason: e.target.value })}
                        onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'reason')}
                        className="w-full h-9 px-2 bg-transparent border-0 text-xs text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-inset focus:ring-amber-500 focus:bg-amber-50/50 dark:focus:bg-amber-950/30"
                      />
                    </td>

                    {/* Net Weight (Calculated Formula Cell) */}
                    <td className="border border-slate-200 dark:border-slate-700/80 px-2 text-end font-extrabold tabular-nums bg-amber-50/50 dark:bg-amber-950/25 text-amber-800 dark:text-amber-200 select-all">
                      {line.gross > 0 ? Number(line.net.toFixed(3)) : ''}
                    </td>

                    {/* Rate Cell */}
                    <td className="border border-slate-200 dark:border-slate-700/80 p-0">
                      <input
                        ref={registerCellRef(rowIdx, 'rate')}
                        type="number"
                        step="any"
                        min="0"
                        value={line.rate}
                        onChange={(e) => updateLine(line.key, { rate: e.target.value })}
                        onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'rate')}
                        className="w-full h-9 px-2 bg-transparent border-0 text-xs text-end font-semibold tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-inset focus:ring-amber-500 focus:bg-amber-50/50 dark:focus:bg-amber-950/30"
                      />
                    </td>

                    {/* Line Total (Calculated Formula Cell) */}
                    <td className="border border-slate-200 dark:border-slate-700/80 px-2 text-end font-bold tabular-nums text-slate-900 dark:text-white bg-slate-50/60 dark:bg-slate-800/30">
                      {line.total > 0 ? fmtMoney(line.total) : ''}
                    </td>

                    {/* Delete Row */}
                    <td className="border border-slate-200 dark:border-slate-700/80 p-0 text-center">
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => removeLine(line.key)}
                        className="w-full h-9 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                        title={text('Delete Row', 'حذف السطر')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}

                {/* Add Row Strip inside Spreadsheet */}
                <tr>
                  <td
                    colSpan={10}
                    className="border border-slate-200 dark:border-slate-700/80 p-0 bg-slate-50/70 dark:bg-slate-900"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        pendingFocusKeyRef.current = `${lines.length}:item`;
                        setLines((prev) => [...prev, makeEmptyLine()]);
                      }}
                      className="w-full py-1.5 px-3 text-start text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {text('Add Row', 'إضافة سطر')}
                    </button>
                  </td>
                </tr>
              </tbody>

              {/* Excel Totals Footer Row */}
              <tfoot className="sticky bottom-0 z-10 bg-slate-100 dark:bg-slate-800 font-bold text-xs">
                <tr>
                  <td
                    colSpan={3}
                    className="border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-slate-700 dark:text-slate-200 uppercase text-[11px] tracking-wide"
                  >
                    {text('Totals', 'الإجمالي')} ({computedLines.filter((l) => l.gross > 0).length} {text('rows', 'سطور')})
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-2 text-end tabular-nums text-slate-800 dark:text-slate-100">
                    {formatUnitSummary(computedLines.map((l) => ({ qty: l.gross, unit: l.unit })))}
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-2 text-end tabular-nums text-rose-700 dark:text-rose-300">
                    {totals.deduction > 0
                      ? `-${formatUnitSummary(
                          computedLines.map((l) => ({ qty: l.deductionKg, unit: l.unit }))
                        )}`
                      : '0'}
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-2"></td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-2 text-end tabular-nums bg-amber-100/80 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 font-extrabold">
                    {formatUnitSummary(computedLines.map((l) => ({ qty: l.net, unit: l.unit })))}
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-2"></td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-2 text-end tabular-nums text-slate-900 dark:text-white font-extrabold">
                    {fmtMoney(totals.subtotal)}
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700"></td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Sticky Docked Bottom Payment & Action Bar */}
          <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-[0_-2px_10px_rgba(0,0,0,0.04)]">
            {/* Left: Instant Payment Voucher Controls */}
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={issuePaymentNow}
                  onChange={(e) => setIssuePaymentNow(e.target.checked)}
                  className="w-4 h-4 rounded accent-emerald-600"
                />
                <Banknote className="w-4 h-4 text-emerald-600" />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  {text('Pay Now (PV)', 'سند صرف الآن')}
                </span>
              </label>

              {issuePaymentNow && (
                <>
                  <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden text-[11px] font-bold">
                    {(['CASH', 'BANK'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setPaymentType(mode)}
                        className={`px-2.5 py-1 transition-colors ${
                          paymentType === mode
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {mode === 'CASH' ? text('Cash', 'نقدي') : text('Bank', 'بنكي')}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={paidAmountText}
                      onChange={(e) => setPaidAmountText(e.target.value)}
                      placeholder={text('Paid amount', 'المبلغ المدفوع')}
                      className="w-32 h-8 px-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/30 text-xs font-bold text-end tabular-nums text-emerald-800 dark:text-emerald-200 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                    {totals.subtotal > 0 && (
                      <button
                        type="button"
                        onClick={() => setPaidAmountText(String(totals.subtotal))}
                        className="h-8 px-2.5 rounded-lg text-[11px] font-bold bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-200 dark:hover:bg-emerald-800/60 transition-colors"
                      >
                        {text('Full', 'كامل')}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Right: Summary + Clear + Save & Print */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-3 text-xs">
                <div className="text-end">
                  <div className="text-[10px] uppercase font-bold text-slate-400">
                    {text('Balance', 'المتبقي')}
                  </div>
                  <div className="font-bold tabular-nums text-slate-700 dark:text-slate-200">
                    {fmtMoney(totals.balance)}
                  </div>
                </div>
                <div className="h-6 w-px bg-slate-200 dark:bg-slate-700" />
                <div className="text-end">
                  <div className="text-[10px] uppercase font-bold text-amber-600 dark:text-amber-400">
                    {text('Grand Total', 'الإجمالي')}
                  </div>
                  <div className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {fmtMoney(totals.subtotal)}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={resetForm}
                disabled={submitting}
                className="h-9 px-3 rounded-lg text-xs font-bold border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {text('Clear', 'مسح')}
              </button>

              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={submitting}
                className="h-9 px-4 rounded-lg text-xs font-extrabold bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white shadow-sm inline-flex items-center gap-1.5 disabled:opacity-50 transition-all"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Printer className="w-3.5 h-3.5" />
                )}
                {text('Save & Print', 'حفظ وطباعة')}
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Pending & History Tab */
        <div className="flex-1 overflow-y-auto p-4">
          <div className="max-w-7xl mx-auto space-y-3">
            {/* KPI Row */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-slate-900 p-3.5">
                <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  {text('Pending Official Invoice', 'بانتظار الفاتورة الرسمية')}
                </div>
                <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                  {pendingVouchers.length}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {text('Pending Net Weight', 'الوزن الصافي المعلق')}
                </div>
                <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                  {Number(pendingTotalNetKg.toFixed(2))} Kg
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {text('Pending Buying Value', 'قيمة الشراء المعلقة')}
                </div>
                <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                  {fmtMoney(pendingTotalAmount)}
                </div>
              </div>
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-white dark:bg-slate-900 p-3.5">
                <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  {text('Finalized Invoices', 'الفواتير المعتمدة')}
                </div>
                <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">
                  {invoicedCount}
                </div>
              </div>
            </div>

            {/* Filter & Bulk Finalize Toolbar */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['temporary', text('Pending (Temporary)', 'مؤقت (بانتظار الفاتورة)')],
                    ['invoiced', text('Finalized', 'مفوتر رسمياً')],
                    ['cancelled', text('Cancelled', 'ملغي')],
                    ['all', text('All', 'الكل')],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      statusFilter === key
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
                <div className="relative min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={text('Search TBI #, seller, plate...', 'بحث برقم السند، البائع، اللوحة...')}
                    className="w-full ps-8 pe-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                {selectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openFinalizeModal(selectedIds)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors shrink-0"
                  >
                    <FileCheck2 className="w-3.5 h-3.5" />
                    {text(`Finalize Selected (${selectedIds.length})`, `اعتماد المحدد (${selectedIds.length})`)}
                  </button>
                )}
              </div>
            </div>

            {/* Table */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2.5 w-9"></th>
                      <th className="px-3 py-2.5 text-start font-semibold">{text('Voucher #', 'رقم السند')}</th>
                      <th className="px-3 py-2.5 text-start font-semibold">{text('Date', 'التاريخ')}</th>
                      <th className="px-3 py-2.5 text-start font-semibold">{text('Seller / Plate', 'البائع / اللوحة')}</th>
                      <th className="px-3 py-2.5 text-end font-semibold">{text('Net Weight', 'الوزن الصافي')}</th>
                      <th className="px-3 py-2.5 text-end font-semibold">{text('Total', 'الإجمالي')}</th>
                      <th className="px-3 py-2.5 text-end font-semibold">{text('Paid (PV)', 'المدفوع')}</th>
                      <th className="px-3 py-2.5 text-center font-semibold">{text('Status', 'الحالة')}</th>
                      <th className="px-3 py-2.5 text-end font-semibold">{text('Actions', 'إجراءات')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredHistory.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                          {text('No temporary buying invoices found.', 'لا توجد فواتير شراء مؤقتة مطابقة.')}
                        </td>
                      </tr>
                    ) : (
                      filteredHistory.map((v) => {
                        const netKg = v.items.reduce((s, i) => s + Number(i.netWeight || 0), 0);
                        const isTemp = v.status === 'temporary';
                        const checked = selectedIds.includes(v.id);
                        return (
                          <tr
                            key={v.id}
                            className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                              checked ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''
                            }`}
                          >
                            <td className="px-3 py-2.5 text-center">
                              {isTemp && (
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSelect(v.id)}
                                  className="w-3.5 h-3.5 rounded accent-amber-600"
                                />
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-mono font-bold text-slate-900 dark:text-white">
                                {v.voucherNumber}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {v.items.length} {text('item(s)', 'صنف')}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300 tabular-nums">
                              {v.buyingDate}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-semibold text-slate-900 dark:text-white">
                                {v.vendorName}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {[v.vehiclePlate, v.sellerIdNumber].filter(Boolean).join(' · ') || '—'}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-end font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                              {formatUnitSummary(
                                v.items.map((i) => ({ qty: Number(i.netWeight || 0), unit: i.unit || 'Kg' }))
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-end font-bold text-slate-900 dark:text-white tabular-nums">
                              {fmtMoney(v.subtotal)}
                            </td>
                            <td className="px-3 py-2.5 text-end tabular-nums">
                              {v.paidAmount > 0 ? (
                                <div>
                                  <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                                    {fmtMoney(v.paidAmount)}
                                  </div>
                                  {v.linkedPaymentReference && (
                                    <div className="text-[10px] font-mono text-slate-500">
                                      {v.linkedPaymentReference}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              {v.status === 'temporary' ? (
                                <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200">
                                  {text('Temporary', 'مؤقت')}
                                </span>
                              ) : v.status === 'invoiced' ? (
                                <div>
                                  <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200">
                                    {text('Invoiced', 'مفوتر')}
                                  </span>
                                  {v.linkedInvoiceNumber && (
                                    <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                                      {v.linkedInvoiceNumber}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                                  {text('Cancelled', 'ملغي')}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setPrintVoucher(v)}
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  title={text('Print Summary', 'طباعة الملخص')}
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                                {isTemp && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => openFinalizeModal([v.id])}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
                                      title={text('Enter Official Supplier Invoice', 'اعتماد فاتورة المورد الرسمية')}
                                    >
                                      <FileCheck2 className="w-3.5 h-3.5" />
                                      {text('Finalize', 'اعتماد')}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleCancelVoucher(v)}
                                      disabled={cancellingId === v.id}
                                      className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                                      title={text('Cancel Temporary Slip', 'إلغاء الفاتورة المؤقتة')}
                                    >
                                      {cancellingId === v.id ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <XCircle className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Searchable Item Dropdown Portal */}
      {openItemRow &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              top: openItemRow.rect.top,
              left: openItemRow.rect.left,
              width: openItemRow.rect.width,
            }}
            dir={isRtl ? 'rtl' : 'ltr'}
            className="z-[115] max-h-64 overflow-y-auto rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl divide-y divide-slate-100 dark:divide-slate-800"
          >
            {activeSearchMatches.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-400">
                {text('No matching items found.', 'لا توجد أصناف مطابقة.')}
              </div>
            ) : (
              activeSearchMatches.map((prod, idx) => {
                const isActive = idx === activeMatchIdx;
                const defaultRate = prod.costPrice > 0 ? prod.costPrice : prod.retailPrice;
                return (
                  <button
                    key={prod.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectProductForRow(openItemRow.key, openItemRow.rowIdx, prod);
                    }}
                    onMouseEnter={() => setActiveMatchIdx(idx)}
                    className={`w-full px-3 py-2 text-start flex items-center justify-between gap-2 text-xs transition-colors ${
                      isActive
                        ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-950 dark:text-amber-100'
                        : 'text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">
                        {isRtl && prod.nameAr ? prod.nameAr : prod.name}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {[prod.sku, prod.barcode, isRtl ? prod.name : prod.nameAr]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                    <div className="text-end shrink-0 tabular-nums">
                      <div className="font-bold text-amber-700 dark:text-amber-300">
                        {fmtMoney(defaultRate)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {text('Stock', 'المخزون')}: {Number(Number(prod.stock || 0).toFixed(2))}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )}

      {/* Standard Add New Vendor / Supplier Modal (matches VendorsView) */}
      {showAddVendorModal &&
        createPortal(
          <div
            className="fixed inset-0 z-[125] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
            dir={isRtl ? 'rtl' : 'ltr'}
            onClick={(e) => {
              if (e.target === e.currentTarget && !savingVendor) setShowAddVendorModal(false);
            }}
          >
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-lg w-full overflow-hidden shadow-xl max-h-[90vh] flex flex-col">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  {text('Add New Vendor / Supplier', 'إضافة مورد جديد')}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAddVendorModal(false)}
                  disabled={savingVendor}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form
                onSubmit={handleCreateVendor}
                className="p-5 space-y-3.5 text-xs overflow-y-auto flex-1"
              >
                {vendorError && (
                  <div className="p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg text-red-800 dark:text-red-300">
                    {vendorError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {text('Company / Vendor Name (En) *', 'اسم الشركة / المورد (إنجليزي) *')}
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={vendorForm.name}
                      onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })}
                      placeholder="e.g., Almarai Distribution Co."
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label className="block font-medium text-slate-700 dark:text-slate-300">
                        {text('Vendor Name (Arabic)', 'اسم المورد (عربي)')}
                      </label>
                      <button
                        type="button"
                        disabled={translatingVendorAr || !vendorForm.name.trim()}
                        onClick={async () => {
                          setTranslatingVendorAr(true);
                          setVendorError(null);
                          try {
                            const translated = await translateEnglishToArabic(vendorForm.name);
                            setVendorForm((prev) => ({ ...prev, nameAr: translated }));
                          } catch (err) {
                            setVendorError(
                              err instanceof Error ? err.message : 'Arabic translation failed.'
                            );
                          } finally {
                            setTranslatingVendorAr(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50 disabled:opacity-45"
                      >
                        {translatingVendorAr ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Languages className="h-3 w-3" />
                        )}
                        <span>{text('Translate', 'ترجمة')}</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      dir="rtl"
                      value={vendorForm.nameAr}
                      onChange={(e) => setVendorForm({ ...vendorForm, nameAr: e.target.value })}
                      placeholder="شركة المراعي للتوزيع"
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                </div>

                {/* Saudi Tax & CR Details */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {text('VAT / Tax Number (15 digits, ZATCA)', 'الرقم الضريبي (15 رقم، هيئة الزكاة)')}
                    </label>
                    <input
                      type="text"
                      maxLength={15}
                      value={vendorForm.taxNumber}
                      onChange={(e) => setVendorForm({ ...vendorForm, taxNumber: e.target.value })}
                      placeholder="300123456700003"
                      className="w-full px-3 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {text('CR Number (10 digits)', 'السجل التجاري (10 أرقام)')}
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      value={vendorForm.crNumber}
                      onChange={(e) => setVendorForm({ ...vendorForm, crNumber: e.target.value })}
                      placeholder="Enter CR number"
                      className="w-full px-3 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {text('Contact Person', 'جهة الاتصال')}
                    </label>
                    <input
                      type="text"
                      value={vendorForm.contactPerson}
                      onChange={(e) =>
                        setVendorForm({ ...vendorForm, contactPerson: e.target.value })
                      }
                      placeholder="e.g., Sarah Jenkins"
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {text('Phone', 'الهاتف')}
                    </label>
                    <input
                      type="tel"
                      value={vendorForm.phone}
                      onChange={(e) => setVendorForm({ ...vendorForm, phone: e.target.value })}
                      placeholder="+966 11 555 0199"
                      className="w-full px-3 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {text('Email', 'البريد الإلكتروني')}
                    </label>
                    <input
                      type="email"
                      value={vendorForm.email}
                      onChange={(e) => setVendorForm({ ...vendorForm, email: e.target.value })}
                      placeholder="orders@supplier.sa"
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                </div>

                {/* Saudi National Address */}
                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {text('Building No', 'رقم المبنى')}
                    </label>
                    <input
                      type="text"
                      value={vendorForm.buildingNo}
                      onChange={(e) => setVendorForm({ ...vendorForm, buildingNo: e.target.value })}
                      placeholder="7890"
                      className="w-full px-2.5 py-1.5 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {text('Street', 'الشارع')}
                    </label>
                    <input
                      type="text"
                      value={vendorForm.streetName}
                      onChange={(e) => setVendorForm({ ...vendorForm, streetName: e.target.value })}
                      placeholder="Industrial Area St"
                      className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {text('District', 'الحي')}
                    </label>
                    <input
                      type="text"
                      value={vendorForm.district}
                      onChange={(e) => setVendorForm({ ...vendorForm, district: e.target.value })}
                      placeholder="2nd Industrial City"
                      className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {text('City', 'المدينة')}
                    </label>
                    <input
                      type="text"
                      value={vendorForm.city}
                      onChange={(e) => setVendorForm({ ...vendorForm, city: e.target.value })}
                      placeholder="Riyadh"
                      className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {text('Postal Code', 'الرمز البريدي')}
                    </label>
                    <input
                      type="text"
                      value={vendorForm.postalCode}
                      onChange={(e) => setVendorForm({ ...vendorForm, postalCode: e.target.value })}
                      placeholder="11564"
                      className="w-full px-2.5 py-1.5 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {text('Country', 'الدولة')}
                    </label>
                    <input
                      type="text"
                      value={vendorForm.country}
                      onChange={(e) => setVendorForm({ ...vendorForm, country: e.target.value })}
                      placeholder="Saudi Arabia"
                      className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {text('Full Address', 'العنوان الكامل')}
                  </label>
                  <input
                    type="text"
                    value={vendorForm.address}
                    onChange={(e) => setVendorForm({ ...vendorForm, address: e.target.value })}
                    placeholder="Street, District, City, KSA"
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-700"
                  />
                </div>

                <label className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={vendorForm.isCustomer}
                    onChange={(e) => setVendorForm({ ...vendorForm, isCustomer: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>
                    {text(
                      'Is a Customer (Display in Sales Entries)',
                      'هل هو عميل أيضاً؟ (يظهر في المبيعات)'
                    )}
                  </span>
                </label>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddVendorModal(false)}
                    disabled={savingVendor}
                    className="px-4 py-2 font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 rounded-lg"
                  >
                    {text('Cancel', 'إلغاء')}
                  </button>
                  <button
                    type="submit"
                    disabled={savingVendor}
                    className="px-4 py-2 font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
                  >
                    {savingVendor
                      ? text('Saving...', 'جاري الحفظ...')
                      : text('Create Vendor', 'إضافة المورد')}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Print Summary Modal */}
      {printVoucher && (
        <ScrapBuyingPrintSummaryModal
          voucher={printVoucher}
          settings={settings}
          onClose={() => setPrintVoucher(null)}
        />
      )}

      {/* Finalize with Official Supplier Invoice Modal */}
      {finalizeIds && finalizePreview &&
        createPortal(
          <div
            className="fixed inset-0 z-[125] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
            dir={isRtl ? 'rtl' : 'ltr'}
            onClick={(e) => {
              if (e.target === e.currentTarget && !finalizing) setFinalizeIds(null);
            }}
          >
            <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-emerald-50/70 dark:bg-emerald-950/30">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                    <FileCheck2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {text('Finalize with Official Supplier Invoice', 'اعتماد فاتورة المورد الرسمية')}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {finalizePreview.list.map((v) => v.voucherNumber).join(', ')} ·{' '}
                      {Number(finalizePreview.netKg.toFixed(3))} Kg
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFinalizeIds(null)}
                  disabled={finalizing}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-3.5 text-xs">
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 text-[11px] text-emerald-800 dark:text-emerald-200">
                  {text(
                    'Stock was already added on the Temporary Buying Invoice (no double stock). All linked Payment Vouchers will be auto-allocated to this Official Purchase Invoice (no double payment).',
                    'تمت إضافة المخزون مسبقاً في فاتورة الشراء المؤقتة (لن يتكرر المخزون). سيتم ربط سندات الصرف المدفوعة تلقائياً بهذه الفاتورة الرسمية (لن يتكرر الصرف).'
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {text('Official Supplier Invoice # *', 'رقم فاتورة المورد الرسمية *')}
                    </label>
                    <input
                      type="text"
                      value={supplierInvoiceNumber}
                      onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                      placeholder="INV-2026-001"
                      autoFocus
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {text('Invoice Date', 'تاريخ الفاتورة')}
                    </label>
                    <input
                      type="date"
                      value={invoiceDate}
                      onChange={(e) => setInvoiceDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {text('VAT Rate (%)', 'نسبة الضريبة (%)')}
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTaxRateText('0')}
                      className={`px-3 py-1.5 rounded-lg font-bold border ${
                        taxRateText === '0'
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      0% ({text('Reverse Charge / Exempt', 'احتساب عكسي / معفى')})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTaxRateText('15')}
                      className={`px-3 py-1.5 rounded-lg font-bold border ${
                        taxRateText === '15'
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      15% VAT
                    </button>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={taxRateText}
                      onChange={(e) => setTaxRateText(e.target.value)}
                      className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-end font-bold tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {text('Notes', 'ملاحظات')}
                  </label>
                  <input
                    type="text"
                    value={finalizeNotes}
                    onChange={(e) => setFinalizeNotes(e.target.value)}
                    placeholder={text('Optional remarks...', 'ملاحظات اختيارية...')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 space-y-1.5">
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>{text('Subtotal', 'المجموع الفرعي')}</span>
                    <span className="font-semibold tabular-nums">{fmtMoney(finalizePreview.subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>{text(`VAT (${finalizePreview.taxRate}%)`, `الضريبة (${finalizePreview.taxRate}%)`)}</span>
                    <span className="font-semibold tabular-nums">{fmtMoney(finalizePreview.taxAmount)}</span>
                  </div>
                  <div className="flex justify-between font-extrabold text-sm text-slate-900 dark:text-white pt-1 border-t border-slate-200 dark:border-slate-700">
                    <span>{text('Official Invoice Total', 'إجمالي الفاتورة الرسمية')}</span>
                    <span className="tabular-nums">{fmtMoney(finalizePreview.grandTotal)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-300 font-semibold">
                    <span>{text('Already Paid via Payment Vouchers', 'مدفوع مسبقاً بسندات الصرف')}</span>
                    <span className="tabular-nums">-{fmtMoney(finalizePreview.paidViaPv)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-slate-800 dark:text-slate-100">
                    <span>{text('Remaining Payable Balance', 'الرصيد المتبقي للمورد')}</span>
                    <span className="tabular-nums">{fmtMoney(finalizePreview.balance)}</span>
                  </div>
                </div>

                {finalizeError && (
                  <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                    {finalizeError}
                  </div>
                )}
              </div>

              <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFinalizeIds(null)}
                  disabled={finalizing}
                  className="px-4 py-2 rounded-xl text-xs font-bold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {text('Cancel', 'إلغاء')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmFinalize()}
                  disabled={finalizing}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm disabled:opacity-50"
                >
                  {finalizing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileCheck2 className="w-3.5 h-3.5" />
                  )}
                  {text('Create Official Purchase Invoice', 'إنشاء فاتورة المشتريات الرسمية')}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
