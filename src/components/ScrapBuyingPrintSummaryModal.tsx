import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Banknote,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Printer,
  Scale,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { ScrapBuyingVoucher, StoreSettings } from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { getPrintDocumentFormat, resolvePrintTemplate } from '../printTemplates/catalog';
import { createPrintTemplateJob, printTemplateJob } from '../printTemplates/render';
import type { PrintDocumentData, PrintTemplateJob } from '../printTemplates/types';
import {
  OneTimeTemplateModal,
  type OneTimeDocumentOverride,
  type OneTimeSaleDocument,
} from './OneTimeTemplateModal';

interface ScrapBuyingPrintSummaryModalProps {
  voucher: ScrapBuyingVoucher;
  settings: StoreSettings;
  onClose: () => void;
}

export const ScrapBuyingPrintSummaryModal: React.FC<ScrapBuyingPrintSummaryModalProps> = ({
  voucher,
  settings,
  onClose,
}) => {
  const { isRtl } = useLanguage();
  const text = (english: string, arabic: string) => (isRtl ? arabic : english);
  const doneButtonRef = useRef<HTMLButtonElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [activeAction, setActiveAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [oneTimeOverrides, setOneTimeOverrides] = useState<
    Partial<Record<OneTimeSaleDocument, OneTimeDocumentOverride>>
  >({});

  const defaultFormatFallback = 'A4';
  const currency = settings.currencySymbol || 'SAR';
  const decimals = settings.decimalPoints ?? 2;
  const fmtMoney = (v: number) => `${currency} ${Number(v || 0).toFixed(decimals)}`;

  const summarizeByUnit = (entries: Array<{ qty: number; unit: string }>): string => {
    const map = new Map<string, number>();
    for (const e of entries) {
      if (!e.qty) continue;
      const u = (e.unit || 'Kg').trim() || 'Kg';
      map.set(u, (map.get(u) || 0) + e.qty);
    }
    if (map.size === 0) return '0';
    return Array.from(map.entries())
      .map(([u, q]) => `${Number(q.toFixed(3))} ${u}`)
      .join(' · ');
  };

  const grossSummary = summarizeByUnit(
    voucher.items.map((i) => ({ qty: Number(i.grossWeight || 0), unit: i.unit || 'Kg' }))
  );
  const deductionSummary = summarizeByUnit(
    voucher.items.map((i) => ({ qty: Number(i.deductionWeight || 0), unit: i.unit || 'Kg' }))
  );
  const netSummary = summarizeByUnit(
    voucher.items.map((i) => ({ qty: Number(i.netWeight || 0), unit: i.unit || 'Kg' }))
  );
  const totalDeduction = voucher.items.reduce((s, i) => s + Number(i.deductionWeight || 0), 0);
  const balanceDue = Math.max(0, Number((voucher.subtotal - voucher.paidAmount).toFixed(2)));

  useEffect(() => {
    if (busy || showTemplateModal) return;
    const frame = window.requestAnimationFrame(() => doneButtonRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [voucher.id, busy, showTemplateModal]);

  const buildEffectiveSettings = (override?: OneTimeDocumentOverride): StoreSettings => {
    const resolvedOverride = override ?? oneTimeOverrides['purchase-invoice'];
    if (!resolvedOverride) return settings;
    return {
      ...settings,
      printDocumentFormats: {
        ...settings.printDocumentFormats,
        'purchase-invoice': resolvedOverride.format,
      },
      printDocumentProfiles: {
        ...settings.printDocumentProfiles,
        'purchase-invoice': {
          ...settings.printDocumentProfiles?.['purchase-invoice'],
          [resolvedOverride.format]: resolvedOverride.profile,
        },
      },
    };
  };

  const getDocumentPrintSummary = () => {
    const effective = buildEffectiveSettings();
    const format = getPrintDocumentFormat(effective, 'purchase-invoice', defaultFormatFallback);
    const profile = effective.printDocumentProfiles?.['purchase-invoice']?.[format];
    const template = resolvePrintTemplate('purchase-invoice', format, profile?.templateId);
    const enableEn = profile?.enableEnglish !== false;
    const enableAr = profile?.enableArabic !== false;
    const langLabel = enableEn && enableAr ? 'EN / AR' : enableAr ? 'AR' : 'EN';
    return `${template.label} · ${langLabel}`;
  };

  const createBuyingSlipJob = async (
    override?: OneTimeDocumentOverride
  ): Promise<PrintTemplateJob> => {
    const effective = buildEffectiveSettings(override);
    const format = getPrintDocumentFormat(effective, 'purchase-invoice', defaultFormatFallback);
    const profile = effective.printDocumentProfiles?.['purchase-invoice']?.[format];
    const templateId = profile?.templateId;
    const enableEn = profile?.enableEnglish !== false;
    const enableAr = profile?.enableArabic !== false;
    const bilingual = enableEn && enableAr;
    const loc = (en: string, ar: string) =>
      bilingual ? `${en} / ${ar}` : enableAr ? ar : en;

    const data: PrintDocumentData = {
      documentType: 'purchase-invoice',
      title: loc('Temporary Buying Invoice', 'فاتورة شراء مؤقتة'),
      number: voucher.voucherNumber,
      date: voucher.buyingDate,
      companyName: effective.storeName,
      companyNameAr: bilingual || enableAr ? effective.storeNameAr : undefined,
      companyAddress: effective.address,
      companyPhone: effective.phone,
      companyEmail: effective.email,
      companyTaxId: effective.taxId,
      companyCrNumber: effective.crNumber,
      companyLogo: profile?.logoDataUrl || effective.storeLogoDataUrl,
      multiLanguage: bilingual,
      fields: [
        { label: loc('Seller / Supplier', 'البائع / المورد'), value: voucher.vendorName || '—' },
        ...(voucher.sellerIdNumber
          ? [{ label: loc('ID / Iqama #', 'رقم الهوية / الإقامة'), value: voucher.sellerIdNumber }]
          : []),
        ...(voucher.sellerPhone
          ? [{ label: loc('Phone', 'الجوال'), value: voucher.sellerPhone }]
          : []),
        ...(voucher.vehiclePlate
          ? [{ label: loc('Vehicle Plate', 'رقم اللوحة'), value: voucher.vehiclePlate }]
          : []),
        ...(voucher.driverName
          ? [{ label: loc('Driver', 'السائق'), value: voucher.driverName }]
          : []),
        {
          label: loc('Status', 'الحالة'),
          value:
            voucher.status === 'invoiced'
              ? `${loc('FINALIZED', 'مفوتر')} (${voucher.linkedInvoiceNumber})`
              : voucher.status === 'cancelled'
                ? loc('CANCELLED', 'ملغي')
                : loc('TEMPORARY (PENDING OFFICIAL INVOICE)', 'مؤقت (بانتظار الفاتورة الرسمية)'),
        },
        ...(voucher.linkedPaymentReference
          ? [
              {
                label: loc('Payment Voucher', 'سند الصرف'),
                value: `${voucher.linkedPaymentReference} (${voucher.paymentType || 'CASH'})`,
              },
            ]
          : []),
        ...(voucher.notes ? [{ label: loc('Notes', 'ملاحظات'), value: voucher.notes }] : []),
      ],
      columns: [
        '#',
        loc('Item', 'الصنف'),
        loc('Gross Qty', 'الكمية القائمة'),
        loc('Deduct', 'الخصم'),
        loc('Net Qty', 'الصافي'),
        loc('Rate', 'السعر'),
        loc('Total', 'الإجمالي'),
      ],
      numericColumns: [0, 2, 3, 4, 5, 6],
      rows: voucher.items.map((item, idx) => ({
        values: [
          String(idx + 1),
          [
            item.productName,
            item.nameAr,
            item.deductionReason ? `${loc('Reason', 'السبب')}: ${item.deductionReason}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          `${Number(item.grossWeight.toFixed(3))} ${item.unit || 'Kg'}`,
          `${Number(item.deductionWeight.toFixed(3))} ${item.unit || 'Kg'}`,
          `${Number(item.netWeight.toFixed(3))} ${item.unit || 'Kg'}`,
          fmtMoney(item.rate),
          fmtMoney(item.lineTotal),
        ],
      })),
      totals: [
        { label: loc('Total Gross', 'إجمالي القائم'), value: grossSummary },
        ...(totalDeduction > 0
          ? [{ label: loc('Total Deduction', 'إجمالي الخصم'), value: `-${deductionSummary}` }]
          : []),
        { label: loc('Total Net', 'إجمالي الصافي'), value: netSummary },
        { label: loc('Subtotal', 'الإجمالي'), value: fmtMoney(voucher.subtotal) },
        ...(voucher.paidAmount > 0
          ? [
              {
                label: loc('Paid Now (Payment Voucher)', 'المدفوع الآن (سند صرف)'),
                value: fmtMoney(voucher.paidAmount),
              },
              {
                label: loc('Remaining Balance', 'المبلغ المتبقي'),
                value: fmtMoney(balanceDue),
              },
            ]
          : []),
      ],
      footer:
        profile?.footer ||
        loc(
          'Temporary Buying Invoice — Subject to Official Tax Invoice from Supplier. Seller Signature: __________________  Buyer Signature: __________________',
          'فاتورة شراء مؤقتة — لحين إصدار الفاتورة الضريبية الرسمية من المورد. توقيع البائع: __________________  توقيع المشتري: __________________'
        ),
      direction: enableAr && !bilingual ? 'rtl' : isRtl && !bilingual ? 'rtl' : 'ltr',
    };

    return createPrintTemplateJob(data, effective, format, templateId);
  };

  const createPaymentVoucherJob = async (
    override?: OneTimeDocumentOverride
  ): Promise<PrintTemplateJob> => {
    const effective = buildEffectiveSettings(override);
    const format = getPrintDocumentFormat(effective, 'purchase-invoice', defaultFormatFallback);
    const profile = effective.printDocumentProfiles?.['purchase-invoice']?.[format];
    const templateId = profile?.templateId;
    const enableEn = profile?.enableEnglish !== false;
    const enableAr = profile?.enableArabic !== false;
    const bilingual = enableEn && enableAr;
    const loc = (en: string, ar: string) =>
      bilingual ? `${en} / ${ar}` : enableAr ? ar : en;

    const pvRef = voucher.linkedPaymentReference || `PV-${voucher.voucherNumber}`;
    const data: PrintDocumentData = {
      documentType: 'purchase-invoice',
      title: loc('Payment Voucher', 'سند صرف نقدي / بنكي'),
      number: pvRef,
      date: voucher.buyingDate,
      companyName: effective.storeName,
      companyNameAr: bilingual || enableAr ? effective.storeNameAr : undefined,
      companyAddress: effective.address,
      companyPhone: effective.phone,
      companyEmail: effective.email,
      companyTaxId: effective.taxId,
      companyCrNumber: effective.crNumber,
      companyLogo: profile?.logoDataUrl || effective.storeLogoDataUrl,
      multiLanguage: bilingual,
      fields: [
        { label: loc('Paid To', 'يصرف إلى السيد / المؤسسة'), value: voucher.vendorName || '—' },
        ...(voucher.sellerIdNumber
          ? [{ label: loc('ID / Iqama #', 'رقم الهوية / الإقامة'), value: voucher.sellerIdNumber }]
          : []),
        ...(voucher.sellerPhone
          ? [{ label: loc('Phone', 'الجوال'), value: voucher.sellerPhone }]
          : []),
        {
          label: loc('Payment Mode', 'طريقة الدفع'),
          value:
            voucher.paymentType === 'BANK'
              ? loc('Bank Transfer', 'تحويل بنكي')
              : loc('Cash', 'نقدي'),
        },
        {
          label: loc('Against Buying Slip', 'مقابل فاتورة شراء مؤقتة'),
          value: voucher.voucherNumber,
        },
        ...(voucher.vehiclePlate
          ? [{ label: loc('Vehicle Plate', 'رقم اللوحة'), value: voucher.vehiclePlate }]
          : []),
      ],
      columns: ['#', loc('Particulars / Description', 'البيان'), loc('Net Qty', 'الصافي'), loc('Amount', 'المبلغ')],
      numericColumns: [0, 2, 3],
      rows: [
        {
          values: [
            '1',
            loc(
              `Advance / Payment against Temporary Buying Invoice ${voucher.voucherNumber} (${voucher.items.map((i) => i.productName).join(', ')})`,
              `دفعة / صرف مقابل فاتورة الشراء المؤقتة ${voucher.voucherNumber} (${voucher.items.map((i) => i.nameAr || i.productName).join('، ')})`
            ),
            netSummary,
            fmtMoney(voucher.paidAmount),
          ],
        },
      ],
      totals: [
        { label: loc('Buying Slip Total', 'إجمالي فاتورة الشراء'), value: fmtMoney(voucher.subtotal) },
        {
          label: loc('Amount Paid Now', 'المبلغ المصروف الآن'),
          value: fmtMoney(voucher.paidAmount),
        },
        { label: loc('Balance Remaining', 'الرصيد المتبقي'), value: fmtMoney(balanceDue) },
      ],
      footer:
        profile?.footer ||
        loc(
          'Receiver Signature: ______________________    Cashier / Approved By: ______________________',
          'توقيع المستلم: ______________________    المحاسب / المعتمد: ______________________'
        ),
      direction: enableAr && !bilingual ? 'rtl' : isRtl && !bilingual ? 'rtl' : 'ltr',
    };

    return createPrintTemplateJob(data, effective, format, templateId);
  };

  const runPrint = async (kind: 'slip' | 'pv', override?: OneTimeDocumentOverride) => {
    if (busy) return;
    setBusy(true);
    setActiveAction(`print-${kind}`);
    setError(null);
    setNotice(null);
    try {
      const job =
        kind === 'slip'
          ? await createBuyingSlipJob(override)
          : await createPaymentVoucherJob(override);
      const isElectronRuntime = Boolean(window.electronAPI?.isElectron);
      await printTemplateJob({ ...job, silent: isElectronRuntime });
      setNotice(
        kind === 'slip'
          ? text('Temporary Buying Invoice sent to printer.', 'تم إرسال فاتورة الشراء المؤقتة للطباعة.')
          : text('Payment Voucher sent to printer.', 'تم إرسال سند الصرف للطباعة.')
      );
    } catch (err) {
      setError((err as Error).message || text('Failed to print document.', 'تعذرت الطباعة.'));
    } finally {
      setBusy(false);
      setActiveAction(null);
    }
  };

  const runSavePdf = async (kind: 'slip' | 'pv') => {
    if (busy) return;
    setBusy(true);
    setActiveAction(`pdf-${kind}`);
    setError(null);
    setNotice(null);
    try {
      const job = kind === 'slip' ? await createBuyingSlipJob() : await createPaymentVoucherJob();
      const baseName =
        kind === 'slip'
          ? `TemporaryBuying_${voucher.voucherNumber}`
          : `PaymentVoucher_${voucher.linkedPaymentReference || voucher.voucherNumber}`;
      const safeBase = baseName.replace(/[^a-zA-Z0-9_-]+/g, '_');
      const fileName = `${safeBase}.pdf`;
      const titledHtml = job.html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeBase}</title>`);
      if (window.electronAPI?.isElectron) {
        const res = await window.electronAPI.exportDesignPdf({
          fileName,
          html: titledHtml,
          pageSize: job.pageSize,
        });
        if (res.canceled) {
          setNotice(null);
        } else {
          setNotice(text(`PDF saved as ${fileName}.`, `تم حفظ ملف PDF باسم ${fileName}.`));
        }
      } else {
        await printTemplateJob({ ...job, html: titledHtml, silent: false });
        setNotice(text('Opened print dialog to save as PDF.', 'تم فتح نافذة الطباعة لحفظ PDF.'));
      }
    } catch (err) {
      setError((err as Error).message || text('Failed to save PDF.', 'تعذر حفظ ملف PDF.'));
    } finally {
      setBusy(false);
      setActiveAction(null);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showTemplateModal) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'F12' || (e.altKey && e.key.toLowerCase() === 'p')) {
        e.preventDefault();
        void runPrint('slip');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const modalContent = (
    <div
      className="fixed inset-0 z-[135] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      dir={isRtl ? 'rtl' : 'ltr'}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/20">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-sm">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                {text('Temporary Buying Print Summary', 'ملخص طباعة الشراء المؤقت')}
                <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200">
                  {voucher.voucherNumber}
                </span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {voucher.vendorName}
                {voucher.vehiclePlate ? ` · ${text('Plate', 'اللوحة')}: ${voucher.vehiclePlate}` : ''}
                {voucher.sellerIdNumber ? ` · ${text('ID', 'الهوية')}: ${voucher.sellerIdNumber}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            title={text('Close (Esc)', 'إغلاق')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {text('Gross / Deduct', 'القائم / الخصم')}
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {grossSummary}
                {totalDeduction > 0 ? ` / -${deductionSummary}` : ''}
              </div>
            </div>
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-3">
              <div className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                {text('Net Qty', 'الصافي')}
              </div>
              <div className="text-sm font-bold text-amber-900 dark:text-amber-100 mt-0.5 tabular-nums">
                {netSummary}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {text('Total Amount', 'الإجمالي')}
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {fmtMoney(voucher.subtotal)}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3">
              <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                {text('Paid Now', 'المدفوع الآن')}
              </div>
              <div className="text-sm font-bold text-emerald-800 dark:text-emerald-200 mt-0.5 tabular-nums">
                {fmtMoney(voucher.paidAmount)}
              </div>
            </div>
          </div>

          {/* Items Preview */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2 text-start font-semibold">{text('Item', 'الصنف')}</th>
                  <th className="px-3 py-2 text-end font-semibold">{text('Gross', 'القائم')}</th>
                  <th className="px-3 py-2 text-end font-semibold">{text('Deduct', 'الخصم')}</th>
                  <th className="px-3 py-2 text-end font-semibold">{text('Net', 'الصافي')}</th>
                  <th className="px-3 py-2 text-end font-semibold">{text('Rate', 'السعر')}</th>
                  <th className="px-3 py-2 text-end font-semibold">{text('Total', 'الإجمالي')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {voucher.items.map((item) => (
                  <tr key={item.id} className="text-slate-800 dark:text-slate-200">
                    <td className="px-3 py-2">
                      <div className="font-medium">{isRtl && item.nameAr ? item.nameAr : item.productName}</div>
                      {item.deductionReason && (
                        <div className="text-[10px] text-amber-600 dark:text-amber-400">
                          {text('Deduction', 'سبب الخصم')}: {item.deductionReason}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-end tabular-nums">{Number(item.grossWeight.toFixed(3))}</td>
                    <td className="px-3 py-2 text-end tabular-nums text-rose-600 dark:text-rose-400">
                      {item.deductionWeight > 0 ? `-${Number(item.deductionWeight.toFixed(3))}` : '0'}
                    </td>
                    <td className="px-3 py-2 text-end tabular-nums font-semibold">
                      {Number(item.netWeight.toFixed(3))} {item.unit || 'Kg'}
                    </td>
                    <td className="px-3 py-2 text-end tabular-nums">{fmtMoney(item.rate)}</td>
                    <td className="px-3 py-2 text-end tabular-nums font-bold">{fmtMoney(item.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Template Row */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold">{text('Print Template:', 'قالب الطباعة:')}</span>{' '}
              <span className="text-slate-800 dark:text-slate-100">{getDocumentPrintSummary()}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowTemplateModal(true)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {text('Choose Template', 'اختيار القالب')}
            </button>
          </div>

          {/* Document Action Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* 1. Temporary Buying Invoice */}
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/40 dark:bg-amber-950/20 p-3.5 flex flex-col justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <FileText className="w-4.5 h-4.5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {text('Temporary Buying Invoice', 'فاتورة الشراء المؤقتة')}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {voucher.voucherNumber} · {text('Weighing & Deduction Slip', 'إيصال الوزن والخصم')}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void runPrint('slip')}
                  disabled={busy}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-sm disabled:opacity-50 transition-colors"
                >
                  {activeAction === 'print-slip' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Printer className="w-3.5 h-3.5" />
                  )}
                  {text('Print Slip (F12)', 'طباعة الفاتورة')}
                </button>
                <button
                  type="button"
                  onClick={() => void runSavePdf('slip')}
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-xs font-semibold border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 text-amber-800 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors"
                  title={text('Save as PDF', 'حفظ PDF')}
                >
                  {activeAction === 'pdf-slip' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  PDF
                </button>
              </div>
            </div>

            {/* 2. Payment Voucher */}
            <div
              className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 ${
                voucher.paidAmount > 0
                  ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 opacity-60'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <Banknote className="w-4.5 h-4.5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {text('Payment Voucher', 'سند الصرف')}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {voucher.paidAmount > 0
                      ? `${voucher.linkedPaymentReference || 'PV'} · ${voucher.paymentType || 'CASH'} · ${fmtMoney(voucher.paidAmount)}`
                      : text('No instant payment recorded', 'لم يتم تسجيل دفعة فورية')}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void runPrint('pv')}
                  disabled={busy || voucher.paidAmount <= 0}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm disabled:opacity-50 transition-colors"
                >
                  {activeAction === 'print-pv' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Printer className="w-3.5 h-3.5" />
                  )}
                  {text('Print Payment Voucher', 'طباعة سند الصرف')}
                </button>
                <button
                  type="button"
                  onClick={() => void runSavePdf('pv')}
                  disabled={busy || voucher.paidAmount <= 0}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-xs font-semibold border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-800 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors"
                  title={text('Save as PDF', 'حفظ PDF')}
                >
                  {activeAction === 'pdf-pv' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  PDF
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {notice}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 flex items-center justify-end gap-2">
          <button
            ref={doneButtonRef}
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 transition-opacity"
          >
            {text('Done', 'تم')}
          </button>
        </div>
      </div>

      {showTemplateModal && (
        <OneTimeTemplateModal
          settings={settings}
          defaultFormatFallback={defaultFormatFallback}
          documents={[
            {
              id: 'purchase-invoice',
              label: text('Temporary Buying Invoice / Payment Voucher', 'فاتورة الشراء المؤقتة / سند الصرف'),
            },
          ]}
          initialDocument="purchase-invoice"
          overrides={oneTimeOverrides}
          onBuildPreviewJob={(_docType, override) => createBuyingSlipJob(override)}
          onApply={setOneTimeOverrides}
          onClose={() => setShowTemplateModal(false)}
        />
      )}
    </div>
  );

  return createPortal(modalContent, document.body);
};
