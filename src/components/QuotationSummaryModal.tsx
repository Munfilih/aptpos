import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Printer,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { Customer, SalesQuotation, StoreSettings } from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { getPrintDocumentFormat, resolvePrintTemplate } from '../printTemplates/catalog';
import {
  createPrintTemplateJob,
  createVoucherTemplateJob,
  printTemplateJob,
} from '../printTemplates/render';
import { toVoucherDocumentData } from '../printTemplates/VoucherTemplate';
import { buildSalesQuotationPrintData } from '../utils/voucherPrintData';
import type { PrintTemplateJob } from '../printTemplates/types';
import {
  OneTimeTemplateModal,
  type OneTimeDocumentOverride,
} from './OneTimeTemplateModal';

interface QuotationSummaryModalProps {
  quotation: SalesQuotation;
  settings: StoreSettings;
  customer?: Customer;
  onClose: () => void;
}

export const QuotationSummaryModal: React.FC<QuotationSummaryModalProps> = ({
  quotation,
  settings,
  customer,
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
    Partial<Record<'sales-quotation', OneTimeDocumentOverride>>
  >({});

  const defaultFormatFallback = settings.paperWidth || '80mm';

  useEffect(() => {
    if (busy || showTemplateModal) return;
    const frame = window.requestAnimationFrame(() => doneButtonRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [quotation.id, busy, showTemplateModal]);

  const buildEffectiveSettings = (override?: OneTimeDocumentOverride): StoreSettings => {
    const resolvedOverride = override ?? oneTimeOverrides['sales-quotation'];
    if (!resolvedOverride) return settings;
    return {
      ...settings,
      printDocumentFormats: {
        ...settings.printDocumentFormats,
        'sales-quotation': resolvedOverride.format,
      },
      printDocumentProfiles: {
        ...settings.printDocumentProfiles,
        'sales-quotation': {
          ...settings.printDocumentProfiles?.['sales-quotation'],
          [resolvedOverride.format]: resolvedOverride.profile,
        },
      },
    };
  };

  const getDocumentPrintSummary = () => {
    const effective = buildEffectiveSettings();
    const format = getPrintDocumentFormat(effective, 'sales-quotation', defaultFormatFallback);
    const profile = effective.printDocumentProfiles?.['sales-quotation']?.[format];
    const template = resolvePrintTemplate('sales-quotation', format, profile?.templateId);
    const enableEn = profile?.enableEnglish !== false;
    const enableAr = profile?.enableArabic !== false;
    const langLabel = enableEn && enableAr ? 'EN / AR' : enableAr ? 'AR' : 'EN';
    return `${template.label} · ${langLabel}`;
  };

  const createJobForQuotation = async (
    override?: OneTimeDocumentOverride
  ): Promise<PrintTemplateJob> => {
    const effective = buildEffectiveSettings(override);
    const format = getPrintDocumentFormat(effective, 'sales-quotation', defaultFormatFallback);
    const profile = effective.printDocumentProfiles?.['sales-quotation']?.[format];
    const templateId = profile?.templateId;

    if (quotation.id > 0) {
      return createVoucherTemplateJob(
        'sales-quotation',
        quotation.id,
        effective,
        format,
        isRtl,
        undefined,
        templateId
      );
    }

    const context = buildSalesQuotationPrintData(quotation, effective, customer);
    const enableEn = profile?.enableEnglish !== false;
    const enableAr = profile?.enableArabic !== false;
    const multiLanguage =
      enableEn && enableAr
        ? true
        : enableEn || enableAr
          ? false
          : Boolean(effective.multiLanguageInvoices);
    const docData = toVoucherDocumentData(
      'sales-quotation',
      context,
      enableAr && !enableEn ? true : enableEn && !enableAr ? false : isRtl,
      undefined,
      multiLanguage,
      {
        includeArabicCompanyName: Boolean(effective.storeNameAr),
        includePartyDetails: true,
      }
    );
    return createPrintTemplateJob(docData, effective, format, templateId);
  };

  const handleDirectPrint = async () => {
    if (busy) return;
    setBusy(true);
    setPrinting(true);
    setError(null);
    setNotice(null);
    try {
      const job = await createJobForQuotation();
      const printed = await printTemplateJob({ ...job, silent: false });
      setNotice(
        printed
          ? text('Print dialog opened for Sales Quotation.', 'تم فتح نافذة الطباعة لعرض السعر.')
          : text('Printing was cancelled.', 'تم إلغاء الطباعة.')
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : text('Could not print the sales quotation.', 'تعذرت طباعة عرض السعر.')
      );
    } finally {
      setPrinting(false);
      setBusy(false);
    }
  };

  const handleSavePdf = async () => {
    if (busy) return;
    setBusy(true);
    setSavingPdf(true);
    setError(null);
    setNotice(null);
    try {
      const job = await createJobForQuotation();
      const now = new Date();
      const currentDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const baseFileName = `${quotation.quotationNumber}_${currentDateStr}`;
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
            ? text('Print dialog opened. Choose Save as PDF.', 'تم فتح نافذة الطباعة. اختر حفظ كـ PDF.')
            : text('PDF saving was cancelled.', 'تم إلغاء حفظ ملف PDF.')
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : text('Could not save PDF for this quotation.', 'تعذر حفظ ملف PDF لعرض السعر.')
      );
    } finally {
      setSavingPdf(false);
      setBusy(false);
    }
  };

  const currency = settings.currencySymbol || 'SAR';
  const decimals = settings.decimalPoints ?? 2;

  return (
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quotation-summary-modal-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !busy && !showTemplateModal) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="quotation-summary-modal-title"
                  className="text-base font-bold text-slate-900"
                >
                  {text('Quotation Summary & Print', 'ملخص عرض السعر والطباعة')}
                </h2>
                <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-800">
                  {quotation.status}
                </span>
              </div>
              <p className="mt-0.5 font-mono text-xs text-slate-500">
                {quotation.quotationNumber} · {quotation.quotationDate}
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
                  {text('Customer', 'العميل')}
                </p>
                <p className="mt-0.5 truncate text-sm font-bold text-slate-900">
                  {quotation.customerName}
                </p>
                {(customer?.phone || quotation.customerPhone) && (
                  <p className="font-mono text-[11px] text-slate-500">
                    {customer?.phone || quotation.customerPhone}
                  </p>
                )}
              </div>
              <div className="shrink-0 text-end">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {text('Quotation Total', 'إجمالي عرض السعر')}
                </p>
                <p className="mt-0.5 font-mono text-xl font-bold tabular-nums text-emerald-700">
                  {currency} {quotation.total.toFixed(decimals)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 divide-y divide-slate-200 bg-white text-xs sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              <div className="px-3 py-2.5">
                <span className="block text-[10px] font-medium text-slate-500">
                  {text('Header', 'العنوان')}
                </span>
                <span className="mt-0.5 block truncate font-semibold text-slate-900">
                  {quotation.quotationHeader || 'Sales Quotation'}
                </span>
              </div>
              <div className="px-3 py-2.5">
                <span className="block text-[10px] font-medium text-slate-500">
                  {text('Valid Until', 'صالح حتى')}
                </span>
                <span className="mt-0.5 block font-mono font-semibold text-slate-900">
                  {quotation.validUntilDate || '—'}
                </span>
              </div>
              <div className="px-3 py-2.5">
                <span className="block text-[10px] font-medium text-slate-500">
                  {text('Items', 'الأصناف')}
                </span>
                <span className="mt-0.5 block font-mono font-semibold text-slate-900">
                  {quotation.items.length}
                </span>
              </div>
              <div className="px-3 py-2.5">
                <span className="block text-[10px] font-medium text-slate-500">
                  {text('Tax', 'الضريبة')}
                </span>
                <span className="mt-0.5 block font-mono font-semibold tabular-nums text-slate-900">
                  {currency} {quotation.taxAmount.toFixed(decimals)}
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
              disabled={busy}
              onClick={() => void handleDirectPrint()}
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
                  {quotation.quotationHeader || text('Sales Quotation', 'عرض سعر')}
                </span>
                <span className="mt-0.5 block truncate text-[10px] font-medium text-slate-400">
                  {getDocumentPrintSummary()}
                </span>
              </span>
              <Printer className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-emerald-700" />
            </button>
          </section>

          {error && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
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
            <span className="text-slate-300" aria-hidden="true">|</span>
            <button
              type="button"
              disabled={busy}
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
              id: 'sales-quotation',
              label: quotation.quotationHeader || text('Sales Quotation', 'عرض سعر'),
            },
          ]}
          initialDocument="sales-quotation"
          overrides={oneTimeOverrides}
          onBuildPreviewJob={(_docType, override) => createJobForQuotation(override)}
          onApply={(nextOverrides) =>
            setOneTimeOverrides({
              ...(nextOverrides['sales-quotation']
                ? { 'sales-quotation': nextOverrides['sales-quotation'] }
                : {}),
            })
          }
          onClose={() => setShowTemplateModal(false)}
        />
      )}
    </div>
  );
};
