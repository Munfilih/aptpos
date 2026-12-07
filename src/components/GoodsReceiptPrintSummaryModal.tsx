import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Printer,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { GoodsReceipt, StoreSettings } from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { getPrintDocumentFormat, resolvePrintTemplate } from '../printTemplates/catalog';
import { createPrintTemplateJob, printTemplateJob } from '../printTemplates/render';
import type { PrintDocumentData, PrintTemplateJob } from '../printTemplates/types';
import {
  OneTimeTemplateModal,
  type OneTimeDocumentOverride,
  type OneTimeSaleDocument,
} from './OneTimeTemplateModal';

interface GoodsReceiptPrintSummaryModalProps {
  grn: GoodsReceipt;
  settings: StoreSettings;
  onClose: () => void;
}

export const GoodsReceiptPrintSummaryModal: React.FC<GoodsReceiptPrintSummaryModalProps> = ({
  grn,
  settings,
  onClose,
}) => {
  const { isRtl } = useLanguage();
  const text = (english: string, arabic: string) => (isRtl ? arabic : english);
  const doneButtonRef = useRef<HTMLButtonElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [savingPdf, setSavingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [oneTimeOverrides, setOneTimeOverrides] = useState<
    Partial<Record<OneTimeSaleDocument, OneTimeDocumentOverride>>
  >({});

  const defaultFormatFallback = 'A4';

  useEffect(() => {
    if (busy || showTemplateModal) return;
    const frame = window.requestAnimationFrame(() => doneButtonRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [grn.id, busy, showTemplateModal]);

  const buildEffectiveSettings = (override?: OneTimeDocumentOverride): StoreSettings => {
    const resolvedOverride = override ?? oneTimeOverrides['goods-receipt'];
    if (!resolvedOverride) return settings;
    return {
      ...settings,
      printDocumentFormats: {
        ...settings.printDocumentFormats,
        'goods-receipt': resolvedOverride.format,
      },
      printDocumentProfiles: {
        ...settings.printDocumentProfiles,
        'goods-receipt': {
          ...settings.printDocumentProfiles?.['goods-receipt'],
          [resolvedOverride.format]: resolvedOverride.profile,
        },
      },
    };
  };

  const getDocumentPrintSummary = () => {
    const effective = buildEffectiveSettings();
    const format = getPrintDocumentFormat(effective, 'goods-receipt', defaultFormatFallback);
    const profile = effective.printDocumentProfiles?.['goods-receipt']?.[format];
    const template = resolvePrintTemplate('goods-receipt', format, profile?.templateId);
    const enableEn = profile?.enableEnglish !== false;
    const enableAr = profile?.enableArabic !== false;
    const langLabel = enableEn && enableAr ? 'EN / AR' : enableAr ? 'AR' : 'EN';
    return `${template.label} · ${langLabel}`;
  };

  const totalOrdered = grn.items.reduce((sum, i) => sum + Number(i.orderedQty || 0), 0);
  const totalReceived = grn.items.reduce((sum, i) => sum + Number(i.receivedQty || 0), 0);
  const totalDamaged = grn.items.reduce((sum, i) => sum + Number(i.damagedQty || 0), 0);
  const totalValue = grn.items.reduce(
    (sum, i) => sum + Number(i.receivedQty || 0) * Number(i.unitCost || 0),
    0
  );

  const createGrnJob = async (
    override?: OneTimeDocumentOverride
  ): Promise<PrintTemplateJob> => {
    const effective = buildEffectiveSettings(override);
    const format = getPrintDocumentFormat(effective, 'goods-receipt', defaultFormatFallback);
    const profile = effective.printDocumentProfiles?.['goods-receipt']?.[format];
    const templateId = profile?.templateId;
    const enableEn = profile?.enableEnglish !== false;
    const enableAr = profile?.enableArabic !== false;
    const bilingual = enableEn && enableAr;
    const loc = (en: string, ar: string) =>
      bilingual ? `${en} / ${ar}` : enableAr ? ar : en;

    const data: PrintDocumentData = {
      documentType: 'goods-receipt',
      title: loc('Goods Receipt Note (GRN)', 'سند استلام بضائع (GRN)'),
      number: grn.grnNumber,
      date: grn.receiptDate,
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
        { label: loc('Supplier', 'المورد'), value: grn.vendorName || '—' },
        ...(grn.deliveryNoteNumber
          ? [{ label: loc('Delivery Note', 'رقم التسليم'), value: grn.deliveryNoteNumber }]
          : []),
        ...(grn.referenceNumber
          ? [{ label: loc('Reference', 'المرجع'), value: grn.referenceNumber }]
          : []),
        { label: loc('Received By', 'المستلم'), value: grn.receivedBy || '—' },
        { label: loc('Status', 'الحالة'), value: grn.status.toUpperCase() },
        ...(grn.linkedInvoiceNumber
          ? [{ label: loc('Purchase Invoice', 'فاتورة المشتريات'), value: grn.linkedInvoiceNumber }]
          : []),
        ...(grn.notes ? [{ label: loc('Notes', 'ملاحظات'), value: grn.notes }] : []),
      ],
      columns: [
        '#',
        loc('Item', 'الصنف'),
        loc('Unit', 'الوحدة'),
        loc('Ordered', 'المطلوب'),
        loc('Received', 'المستلم'),
        loc('Damaged', 'التالف'),
        loc('Batch & Expiry', 'التشغيلة والانتهاء'),
      ],
      numericColumns: [0, 3, 4, 5],
      rows: grn.items.map((item, idx) => ({
        values: [
          String(idx + 1),
          [item.productName, item.nameAr, item.remarks].filter(Boolean).join('\n'),
          item.unitName || 'Pcs',
          item.orderedQty > 0 ? String(item.orderedQty) : '—',
          String(item.receivedQty),
          item.damagedQty > 0 ? String(item.damagedQty) : '0',
          [item.batchNumber, item.expiryDate].filter(Boolean).join(' · ') || '—',
        ],
      })),
      totals: [
        { label: loc('Total Lines', 'عدد الأصناف'), value: String(grn.items.length) },
        ...(totalOrdered > 0
          ? [{ label: loc('Total Ordered', 'إجمالي المطلوب'), value: String(Number(totalOrdered.toFixed(3))) }]
          : []),
        { label: loc('Total Received', 'إجمالي المستلم'), value: String(Number(totalReceived.toFixed(3))) },
        ...(totalDamaged > 0
          ? [{ label: loc('Total Damaged', 'إجمالي التالف'), value: String(Number(totalDamaged.toFixed(3))) }]
          : []),
      ],
      footer:
        profile?.footer ||
        'Received By: ____________________    Checked By: ____________________    Driver: ____________________',
      direction: enableAr && !bilingual ? 'rtl' : isRtl && !bilingual ? 'rtl' : 'ltr',
    };
    return createPrintTemplateJob(data, effective, format, templateId);
  };

  const handleDirectPrint = () => {
    if (printing || busy) return;
    setError(null);
    setNotice(null);
    setPrinting(true);
    const isElectronRuntime = Boolean(window.electronAPI?.isElectron);
    void createGrnJob()
      .then((job) => printTemplateJob({ ...job, silent: isElectronRuntime }))
      .catch((printError) => {
        console.error('GRN print failed:', printError);
        setError(
          printError instanceof Error
            ? printError.message
            : text('Could not print Goods Receipt.', 'تعذرت طباعة سند الاستلام.')
        );
      })
      .finally(() => {
        setPrinting(false);
      });
  };

  const handleSavePdf = async () => {
    if (busy || printing) return;
    setBusy(true);
    setSavingPdf(true);
    setError(null);
    setNotice(null);
    try {
      const job = await createGrnJob();
      const now = new Date();
      const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const safeNo = (grn.grnNumber || `GRN-${grn.id}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
      const baseFileName = `${safeNo}_${dateStr}`;
      const fileName = `${baseFileName}.pdf`;
      const titledHtml = job.html.replace(
        /<title>[\s\S]*?<\/title>/i,
        `<title>${baseFileName}</title>`
      );
      if (window.electronAPI?.isElectron) {
        const result = await window.electronAPI.exportDesignPdf({
          fileName,
          html: titledHtml,
          pageSize: job.pageSize,
        });
        if (result.canceled) {
          setNotice(text('PDF saving was cancelled.', 'تم إلغاء حفظ ملف PDF.'));
        } else {
          setNotice(text(`PDF saved as ${fileName}.`, `تم حفظ ملف PDF باسم ${fileName}.`));
        }
      } else {
        const printed = await printTemplateJob({ ...job, html: titledHtml, silent: false });
        setNotice(
          printed
            ? text(
                `Choose Save as PDF. File name: ${fileName}`,
                `اختر حفظ كملف PDF. اسم الملف: ${fileName}`
              )
            : text('PDF saving was cancelled.', 'تم إلغاء حفظ ملف PDF.')
        );
      }
    } catch (pdfError) {
      setError(
        pdfError instanceof Error
          ? pdfError.message
          : text('Could not save this document as PDF.', 'تعذر حفظ المستند بصيغة PDF.')
      );
    } finally {
      setBusy(false);
      setSavingPdf(false);
    }
  };

  const handleDirectPrintRef = useRef(handleDirectPrint);
  handleDirectPrintRef.current = handleDirectPrint;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'F12' ||
        (event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          (event.key.toLowerCase() === 'p' || event.code === 'KeyP'))
      ) {
        if (busy || printing || showTemplateModal) return;
        event.preventDefault();
        event.stopPropagation();
        handleDirectPrintRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [busy, printing, showTemplateModal]);

  const currency = settings.currencySymbol || 'SAR';
  const decimals = settings.decimalPoints ?? 2;

  const statusBadgeClass =
    grn.status === 'invoiced'
      ? 'border-blue-200 bg-blue-50 text-blue-800'
      : grn.status === 'received'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
        : grn.status === 'cancelled'
          ? 'border-rose-200 bg-rose-50 text-rose-700'
          : 'border-amber-200 bg-amber-50 text-amber-800';

  const statusLabel =
    grn.status === 'invoiced'
      ? text('Invoiced', 'مفوتر')
      : grn.status === 'received'
        ? text('Received', 'مستلم')
        : grn.status === 'cancelled'
          ? text('Cancelled', 'ملغى')
          : text('Draft', 'مسودة');

  return createPortal(
    <div
      className="fixed inset-0 z-[135] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="grn-print-summary-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !busy && !showTemplateModal) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="flex max-h-[calc(100dvh-2rem)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-emerald-50/50 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-white text-emerald-700 shadow-xs">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="grn-print-summary-title"
                  className="truncate text-base font-bold text-slate-900"
                >
                  {text('Goods Receipt Summary & Print', 'ملخص سند استلام البضائع والطباعة')}
                </h2>
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass}`}
                >
                  {statusLabel}
                </span>
              </div>
              <p className="mt-0.5 font-mono text-xs text-slate-500">
                {grn.grnNumber} · {grn.receiptDate}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label={text('Close', 'إغلاق')}
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-white hover:text-slate-800 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-emerald-50/40 px-4 py-3">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {text('Supplier', 'المورد')}
                </p>
                <p className="mt-0.5 truncate text-sm font-bold text-slate-900">
                  {grn.vendorName || '—'}
                </p>
                {grn.deliveryNoteNumber && (
                  <p className="font-mono text-[11px] text-slate-500">
                    {text('Delivery Note:', 'رقم التسليم:')} {grn.deliveryNoteNumber}
                  </p>
                )}
              </div>
              <div className="shrink-0 text-end">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {text('Est. Value', 'القيمة التقديرية')}
                </p>
                <p className="mt-0.5 font-mono text-xl font-bold tabular-nums text-emerald-700">
                  {currency} {totalValue.toFixed(decimals)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 divide-y divide-slate-200 bg-white text-xs sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              <div className="px-3 py-2.5">
                <span className="block text-[10px] font-medium text-slate-500">
                  {text('Lines', 'الأصناف')}
                </span>
                <span className="mt-0.5 block font-mono font-semibold text-slate-900">
                  {grn.items.length}
                </span>
              </div>
              <div className="px-3 py-2.5">
                <span className="block text-[10px] font-medium text-slate-500">
                  {text('Received Qty', 'الكمية المستلمة')}
                </span>
                <span className="mt-0.5 block font-mono font-semibold tabular-nums text-emerald-700">
                  {Number(totalReceived.toFixed(3))}
                </span>
              </div>
              <div className="px-3 py-2.5">
                <span className="block text-[10px] font-medium text-slate-500">
                  {text('Damaged Qty', 'التالف')}
                </span>
                <span
                  className={`mt-0.5 block font-mono font-semibold tabular-nums ${
                    totalDamaged > 0 ? 'text-rose-600' : 'text-slate-400'
                  }`}
                >
                  {Number(totalDamaged.toFixed(3))}
                </span>
              </div>
              <div className="px-3 py-2.5">
                <span className="block text-[10px] font-medium text-slate-500">
                  {text('Received By', 'المستلم')}
                </span>
                <span className="mt-0.5 block truncate font-semibold text-slate-900">
                  {grn.receivedBy || '—'}
                </span>
              </div>
            </div>
          </section>

          <section className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {text('Documents & Output', 'المستندات والطباعة')}
            </p>
            <button
              type="button"
              disabled={busy || printing}
              onClick={handleDirectPrint}
              className="group flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-start transition-colors hover:border-emerald-400 hover:bg-emerald-50/50 disabled:opacity-60"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700">
                {printing ? (
                  <Loader2 className="h-4.5 w-4.5 animate-spin" />
                ) : (
                  <FileText className="h-4.5 w-4.5" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-slate-900">
                  {text('Goods Receipt Note (GRN)', 'سند استلام بضائع (GRN)')}
                </span>
                <span className="mt-0.5 block truncate text-[10px] font-medium text-slate-400">
                  {getDocumentPrintSummary()}
                </span>
              </span>
              <Printer className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-emerald-700" />
            </button>
          </section>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {error}
            </p>
          )}
          {notice && (
            <p
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
            >
              {notice}
            </p>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowTemplateModal(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 underline-offset-4 hover:text-emerald-800 hover:underline disabled:opacity-50"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{text('Choose Templates', 'اختيار القوالب')}</span>
              {Object.keys(oneTimeOverrides).length > 0 && (
                <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 no-underline">
                  {text('Custom', 'مخصص')}
                </span>
              )}
            </button>
            <span className="text-slate-300" aria-hidden="true">
              |
            </span>
            <button
              type="button"
              disabled={busy || printing}
              onClick={() => void handleSavePdf()}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 underline-offset-4 hover:text-emerald-800 hover:underline disabled:opacity-50"
            >
              {savingPdf ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>{text('Save as PDF', 'حفظ كـ PDF')}</span>
            </button>
          </div>
          <button
            type="button"
            ref={doneButtonRef}
            disabled={busy}
            onClick={onClose}
            className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 disabled:opacity-50"
          >
            {text('Done', 'تم')}
          </button>
        </footer>
      </div>

      {showTemplateModal && (
        <OneTimeTemplateModal
          settings={settings}
          defaultFormatFallback={defaultFormatFallback}
          documents={[
            {
              id: 'goods-receipt',
              label: text('Goods Receipt Note (GRN)', 'سند استلام بضائع (GRN)'),
            },
          ]}
          initialDocument="goods-receipt"
          overrides={oneTimeOverrides}
          onBuildPreviewJob={(_docType, override) => createGrnJob(override)}
          onApply={setOneTimeOverrides}
          onClose={() => setShowTemplateModal(false)}
        />
      )}
    </div>,
    document.body
  );
};
