import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  FileCheck2,
  History,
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
  grossWeight: string;
  deductionValue: string;
  deductionMode: 'KG' | 'PERCENT';
  deductionReason: string;
  rate: string;
}

const makeEmptyLine = (): DraftLine => ({
  key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  productId: '',
  grossWeight: '',
  deductionValue: '0',
  deductionMode: 'KG',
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
  const [lines, setLines] = useState<DraftLine[]>([makeEmptyLine()]);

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
    setLines([makeEmptyLine()]);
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
    <div className="h-full flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden" dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Top Header Bar */}
      <div className="px-5 py-3.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shadow-sm">
            <Scale className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white leading-tight">
              {text('Temporary Buying', 'الشراء المؤقت')}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {text(
                'Gross − Deduction = Net Weight · Temporary Buying Invoice + Payment Voucher → Official Purchase Invoice',
                'الوزن القائم − الخصم = الوزن الصافي · فاتورة شراء مؤقتة + سند صرف ← فاتورة مشتريات رسمية'
              )}
            </p>
          </div>
        </div>

        {/* Sub-tab Switcher */}
        <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveSubTab('new')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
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
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
              activeSubTab === 'history'
                ? 'bg-white dark:bg-slate-700 text-amber-700 dark:text-amber-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            {text('Pending & History', 'المعلق والسجل')}
            {pendingVouchers.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-500 text-white">
                {pendingVouchers.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Banners */}
      {(error || successMsg) && (
        <div className="px-5 pt-3 shrink-0 space-y-2">
          {error && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
              </span>
              <button type="button" onClick={() => setError(null)} className="p-0.5 hover:opacity-75">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {successMsg && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {successMsg}
              </span>
              <button type="button" onClick={() => setSuccessMsg(null)} className="p-0.5 hover:opacity-75">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-5">
        {activeSubTab === 'new' ? (
          <div className="max-w-6xl mx-auto space-y-4">
            {/* Seller & Vehicle Info Card */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {text('1. Seller / Supplier & Vehicle Details', '1. بيانات البائع / المورد والمركبة')}
                </h2>
                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setSellerMode('vendor')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                      sellerMode === 'vendor'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    {text('Supplier', 'مورد مسجل')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSellerMode('walkin')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                      sellerMode === 'walkin'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {text('Walk-in Seller', 'بائع عابر')}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <div className="lg:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {sellerMode === 'vendor'
                      ? text('Supplier Account', 'حساب المورد')
                      : text('Seller Name', 'اسم البائع')}
                  </label>
                  {sellerMode === 'vendor' ? (
                    <select
                      value={vendorId}
                      onChange={(e) => handleVendorChange(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                    >
                      <option value="">{text('— Select Supplier —', '— اختر المورد —')}</option>
                      {vendors.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} {v.phone ? `(${v.phone})` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={walkinName}
                      onChange={(e) => setWalkinName(e.target.value)}
                      placeholder={text('e.g. Mohammed Ali', 'مثال: محمد علي')}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {text('ID / Iqama #', 'رقم الهوية / الإقامة')}
                  </label>
                  <input
                    type="text"
                    value={sellerIdNumber}
                    onChange={(e) => setSellerIdNumber(e.target.value)}
                    placeholder="10xxxxxxxx"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {text('Phone', 'الجوال')}
                  </label>
                  <input
                    type="text"
                    value={sellerPhone}
                    onChange={(e) => setSellerPhone(e.target.value)}
                    placeholder="05xxxxxxxx"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {text('Vehicle Plate #', 'رقم اللوحة')}
                  </label>
                  <input
                    type="text"
                    value={vehiclePlate}
                    onChange={(e) => setVehiclePlate(e.target.value)}
                    placeholder="ABC 1234"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {text('Buying Date', 'تاريخ الشراء')}
                  </label>
                  <input
                    type="date"
                    value={buyingDate}
                    onChange={(e) => setBuyingDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Weighing & Deduction Grid */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {text('2. Weighbridge & Deduction Lines (Gross − Deduction = Net)', '2. جدول الوزن والخصم (القائم − الخصم = الصافي)')}
                </h2>
                <button
                  type="button"
                  onClick={() => setLines((prev) => [...prev, makeEmptyLine()])}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {text('Add Item Line', 'إضافة صنف')}
                </button>
              </div>

              <datalist id="scrap-deduction-reasons">
                <option value="Moisture / Dirt" />
                <option value="Plastic / Insulation" />
                <option value="Iron / Mixed Metal" />
                <option value="Container / Tare" />
                <option value="Oil / Rust" />
              </datalist>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2.5 text-start font-semibold min-w-[200px]">
                        {text('Item', 'الصنف')}
                      </th>
                      <th className="px-2 py-2.5 text-end font-semibold w-28">
                        {text('Gross (Kg)', 'الوزن القائم')}
                      </th>
                      <th className="px-2 py-2.5 text-end font-semibold w-36">
                        {text('Deduction', 'الخصم')}
                      </th>
                      <th className="px-2 py-2.5 text-start font-semibold min-w-[140px]">
                        {text('Reason', 'سبب الخصم')}
                      </th>
                      <th className="px-2 py-2.5 text-end font-semibold w-28">
                        {text('Net (Kg)', 'الصافي')}
                      </th>
                      <th className="px-2 py-2.5 text-end font-semibold w-28">
                        {text('Rate / Kg', 'السعر / كجم')}
                      </th>
                      <th className="px-3 py-2.5 text-end font-semibold w-32">
                        {text('Line Total', 'الإجمالي')}
                      </th>
                      <th className="px-2 py-2.5 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {computedLines.map((line) => (
                      <tr key={line.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-3 py-2">
                          <select
                            value={line.productId}
                            onChange={(e) =>
                              updateLine(line.key, {
                                productId: e.target.value ? Number(e.target.value) : '',
                              })
                            }
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                          >
                            <option value="">{text('Select Item...', 'اختر الصنف...')}</option>
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {isRtl && p.nameAr ? `${p.nameAr} (${p.name})` : p.name}
                                {p.sku ? ` · ${p.sku}` : ''}
                              </option>
                            ))}
                          </select>
                        </td>

                        <td className="px-2 py-2">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={line.grossWeight}
                            onChange={(e) => updateLine(line.key, { grossWeight: e.target.value })}
                            placeholder="100.25"
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-end font-semibold tabular-nums text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                          />
                        </td>

                        <td className="px-2 py-2">
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={line.deductionValue}
                              onChange={(e) =>
                                updateLine(line.key, { deductionValue: e.target.value })
                              }
                              placeholder="5.25"
                              className="w-full px-2 py-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 text-xs text-end font-semibold tabular-nums text-rose-700 dark:text-rose-300 focus:ring-2 focus:ring-rose-500 outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateLine(line.key, {
                                  deductionMode: line.deductionMode === 'KG' ? 'PERCENT' : 'KG',
                                })
                              }
                              className="px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-[10px] font-extrabold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 shrink-0"
                              title={text('Switch between Kg and % deduction', 'التبديل بين كجم و نسبة %')}
                            >
                              {line.deductionMode === 'KG' ? 'Kg' : '%'}
                            </button>
                          </div>
                          {line.deductionMode === 'PERCENT' && line.deductionKg > 0 && (
                            <div className="text-[10px] text-end text-rose-500 mt-0.5 tabular-nums">
                              -{Number(line.deductionKg.toFixed(3))} Kg
                            </div>
                          )}
                        </td>

                        <td className="px-2 py-2">
                          <input
                            type="text"
                            list="scrap-deduction-reasons"
                            value={line.deductionReason}
                            onChange={(e) =>
                              updateLine(line.key, { deductionReason: e.target.value })
                            }
                            placeholder={text('Dirt / Moisture...', 'أتربة / رطوبة...')}
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-amber-500 outline-none"
                          />
                        </td>

                        <td className="px-2 py-2 text-end">
                          <div className="px-2.5 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 font-extrabold text-amber-800 dark:text-amber-200 tabular-nums">
                            {Number(line.net.toFixed(3))}
                          </div>
                        </td>

                        <td className="px-2 py-2">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={line.rate}
                            onChange={(e) => updateLine(line.key, { rate: e.target.value })}
                            placeholder="0.00"
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-end font-semibold tabular-nums text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                          />
                        </td>

                        <td className="px-3 py-2 text-end font-bold text-slate-900 dark:text-white tabular-nums">
                          {fmtMoney(line.total)}
                        </td>

                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeLine(line.key)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                            title={text('Remove Line', 'حذف السطر')}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Instant Payment Voucher & Totals Card */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Payment Voucher Panel */}
              <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={issuePaymentNow}
                      onChange={(e) => setIssuePaymentNow(e.target.checked)}
                      className="w-4 h-4 rounded accent-emerald-600"
                    />
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <Banknote className="w-4 h-4 text-emerald-600" />
                      {text('Issue Payment Voucher Now (Cash / Bank)', 'إصدار سند صرف الآن (نقدي / بنكي)')}
                    </span>
                  </label>
                  {issuePaymentNow && totals.subtotal > 0 && (
                    <button
                      type="button"
                      onClick={() => setPaidAmountText(String(totals.subtotal))}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 transition-colors"
                    >
                      {text('Pay Full Amount', 'دفع كامل المبلغ')} ({fmtMoney(totals.subtotal)})
                    </button>
                  )}
                </div>

                {issuePaymentNow && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        {text('Payment Mode', 'طريقة الدفع')}
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {(['CASH', 'BANK'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setPaymentType(mode)}
                            className={`py-2 rounded-xl text-xs font-bold border transition-all ${
                              paymentType === mode
                                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {mode === 'CASH' ? text('Cash', 'نقدي') : text('Bank', 'بنكي')}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        {text('Amount Paid Now', 'المبلغ المدفوع الآن')}
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={paidAmountText}
                        onChange={(e) => setPaidAmountText(e.target.value)}
                        placeholder="0.00"
                        className="w-full px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-800 text-sm font-bold text-end tabular-nums text-emerald-700 dark:text-emerald-300 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {text('Notes / Weighbridge Ticket #', 'ملاحظات / رقم تذكرة الميزان')}
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={text('Optional remarks...', 'ملاحظات اختيارية...')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>
              </div>

              {/* Totals & Save CTA */}
              <div className="lg:col-span-5 rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-gradient-to-br from-amber-50/80 to-orange-50/50 dark:from-amber-950/30 dark:to-slate-900 p-4 shadow-sm flex flex-col justify-between gap-3">
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>{text('Total Gross Weight', 'إجمالي الوزن القائم')}</span>
                    <span className="font-semibold tabular-nums">{Number(totals.gross.toFixed(3))} Kg</span>
                  </div>
                  <div className="flex justify-between text-rose-600 dark:text-rose-400">
                    <span>{text('Total Deduction', 'إجمالي الخصم')}</span>
                    <span className="font-semibold tabular-nums">-{Number(totals.deduction.toFixed(3))} Kg</span>
                  </div>
                  <div className="flex justify-between text-amber-800 dark:text-amber-300 font-bold text-sm pt-1 border-t border-amber-200/70 dark:border-amber-800/50">
                    <span>{text('Total Net Weight', 'إجمالي الوزن الصافي')}</span>
                    <span className="tabular-nums">{Number(totals.net.toFixed(3))} Kg</span>
                  </div>
                  <div className="flex justify-between text-slate-900 dark:text-white font-extrabold text-base pt-1">
                    <span>{text('Subtotal', 'الإجمالي')}</span>
                    <span className="tabular-nums">{fmtMoney(totals.subtotal)}</span>
                  </div>
                  {totals.paid > 0 && (
                    <>
                      <div className="flex justify-between text-emerald-700 dark:text-emerald-300 font-semibold">
                        <span>{text('Paid Now (Payment Voucher)', 'المدفوع الآن (سند صرف)')}</span>
                        <span className="tabular-nums">{fmtMoney(totals.paid)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                        <span>{text('Balance Pending', 'المتبقي')}</span>
                        <span className="tabular-nums font-semibold">{fmtMoney(totals.balance)}</span>
                      </div>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void handleSave()}
                  disabled={submitting}
                  className="w-full py-3 rounded-xl text-sm font-extrabold bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white shadow-md flex items-center justify-center gap-2 disabled:opacity-50 transition-all"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Printer className="w-4 h-4" />
                  )}
                  {text('Save Temporary Invoice & Print', 'حفظ الفاتورة المؤقتة والطباعة')}
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Pending & History Tab */
          <div className="max-w-6xl mx-auto space-y-4">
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
                              {Number(netKg.toFixed(3))} Kg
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
        )}
      </div>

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
