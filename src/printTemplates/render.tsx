import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import QRCode from 'qrcode';
import type { Customer, InvoiceMarginsMm, PaperWidth, Sale, StoreSettings } from '../types/pos';
import { buildSalesInvoicePrintData, type PrintDataContext } from '../utils/voucherPrintData';
import { resolveInvoiceMarginsMm } from '../utils/thermalPrinting';
import { SAUDI_RIYAL_FONT_FACE_CSS } from '../utils/saudiRiyalFont';
import {
  PRINT_TEMPLATE_CATALOG,
  getDefaultPrintTemplate,
  getPrintDocumentFormat,
  resolvePrintTemplate,
} from './catalog';
import { DocumentTemplate } from './DocumentTemplate';
import { FlyErpInvoiceTemplate } from './FlyErpInvoiceTemplate';
import { QuotationTemplate } from './QuotationTemplate';
import { toVoucherDocumentData } from './VoucherTemplate';
import type {
  PrintDocumentData,
  PrintDocumentType,
  PrintTemplateDefinition,
  PrintTemplateJob,
} from './types';

const A4_PAGE_SIZE = { width: 210_000, height: 297_000 };
const A5_PAGE_SIZE = { width: 148_000, height: 210_000 };
const THERMAL_ROLL_HEIGHT_MICRONS = 3_276_000; // 3276mm max thermal roll height
const THERMAL_FALLBACK_HEIGHT_MICRONS = 297_000;
const THERMAL_MIN_HEIGHT_MICRONS = 60_000;
const SHEET_GOOGLE_FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Cairo:wght@500;600;700;800&family=Inter:wght@400;500;600;700;800;900&family=JetBrains+Mono:wght@500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap';

let cachedSheetFontCssPromise: Promise<string> | null = null;

function resolveSheetFontStyleTag(): Promise<string> {
  if (cachedSheetFontCssPromise) return cachedSheetFontCssPromise;
  if (typeof fetch !== 'function' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return Promise.resolve('');
  }
  cachedSheetFontCssPromise = (async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 500);
    try {
      const response = await fetch(SHEET_GOOGLE_FONTS_URL, { signal: controller.signal });
      if (!response.ok) return '';
      const css = await response.text();
      const safeCss = css.replace(/<\/style/gi, '<\\/style');
      return safeCss.trim() ? `<style>${safeCss}</style>` : '';
    } catch {
      return '';
    } finally {
      clearTimeout(timeout);
    }
  })();
  return cachedSheetFontCssPromise;
}

function isSheetFormat(format: PaperWidth): boolean {
  return format === 'A4' || format === 'A5' || format === 'Custom';
}

function usesBasicSystemFonts(documentType: PrintDocumentType): boolean {
  return documentType === 'sales-invoice' ||
    documentType === 'sales-return' ||
    documentType === 'purchase-invoice' ||
    documentType === 'purchase-return';
}

function resolveSheetDimensionsMm(
  format: PaperWidth,
  customWidthMm?: number,
  customHeightMm?: number
): { widthMm: number; heightMm: number } {
  if (format === 'A5') return { widthMm: 148, heightMm: 210 };
  if (format === 'Custom') {
    const widthMm = typeof customWidthMm === 'number' && Number.isFinite(customWidthMm)
      ? Math.min(420, Math.max(48, customWidthMm))
      : 210;
    const heightMm = typeof customHeightMm === 'number' && Number.isFinite(customHeightMm)
      ? Math.min(594, Math.max(60, customHeightMm))
      : 297;
    return { widthMm, heightMm };
  }
  return { widthMm: 210, heightMm: 297 };
}

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF]/;

function filterBilingualSegment(segment: string, enableEnglish: boolean, enableArabic: boolean): string {
  if (enableEnglish && enableArabic) return segment;
  if (!segment.includes(' / ')) return segment;
  const parts = segment.split(' / ').map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return segment;
  const hasArabic = parts.some((part) => ARABIC_CHAR_REGEX.test(part));
  const hasNonArabic = parts.some((part) => !ARABIC_CHAR_REGEX.test(part));
  if (!hasArabic || !hasNonArabic) return segment;
  if (enableArabic && !enableEnglish) {
    return parts.filter((part) => ARABIC_CHAR_REGEX.test(part)).join(' / ');
  }
  return parts.filter((part) => !ARABIC_CHAR_REGEX.test(part)).join(' / ');
}

function filterBilingualLine(line: string, enableEnglish: boolean, enableArabic: boolean): string {
  if (enableEnglish && enableArabic) return line;
  if (!line.includes(' / ')) return line;
  const colonIndex = line.indexOf(':');
  if (colonIndex > 0 && colonIndex < line.length - 1) {
    const rawLabel = line.slice(0, colonIndex).trim();
    const rawValue = line.slice(colonIndex + 1).trim();
    if (rawLabel && rawValue) {
      const filteredLabel = filterBilingualSegment(rawLabel, enableEnglish, enableArabic);
      const filteredValue = filterBilingualSegment(rawValue, enableEnglish, enableArabic);
      return `${filteredLabel}: ${filteredValue}`;
    }
  }
  return filterBilingualSegment(line, enableEnglish, enableArabic);
}

function filterBilingualText(value: string, enableEnglish: boolean, enableArabic: boolean): string {
  if (!value || (enableEnglish && enableArabic)) return value;
  const lines = value.split('\n');
  if (lines.length === 1) {
    return filterBilingualLine(value, enableEnglish, enableArabic);
  }
  const filteredLines = lines.map((line) => filterBilingualLine(line, enableEnglish, enableArabic));
  const hasArabicLine = filteredLines.some((line) => ARABIC_CHAR_REGEX.test(line));
  const hasNonArabicLine = filteredLines.some((line) => line.trim() && !ARABIC_CHAR_REGEX.test(line));
  if (hasArabicLine && hasNonArabicLine && lines.every((line) => !line.includes(' / '))) {
    const picked = enableArabic && !enableEnglish
      ? filteredLines.filter((line) => ARABIC_CHAR_REGEX.test(line))
      : filteredLines.filter((line) => !ARABIC_CHAR_REGEX.test(line));
    if (picked.length > 0) return picked.join('\n');
  }
  return filteredLines.join('\n');
}

function resolveProfileLanguages(profile?: { enableEnglish?: boolean; enableArabic?: boolean }) {
  let enableEnglish = profile?.enableEnglish !== false;
  let enableArabic = profile?.enableArabic !== false;
  if (!enableEnglish && !enableArabic) {
    enableEnglish = true;
  }
  return {
    enableEnglish,
    enableArabic,
    multiLanguage: enableEnglish && enableArabic,
    direction: (enableArabic && !enableEnglish ? 'rtl' : 'ltr') as 'ltr' | 'rtl',
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function documentHtml(
  data: PrintDocumentData,
  template: PrintTemplateDefinition,
  pageHeightMm: number,
  margins: InvoiceMarginsMm,
  pageWidthMmOverride?: number,
  sheetFontStyleTag = ''
): string {
  const sheet = isSheetFormat(template.format);
  const widthMm = sheet
    ? (pageWidthMmOverride ?? (template.format === 'A5' ? 148 : 210))
    : Number.parseInt(template.format, 10);
  const pageSize = template.format === 'A4'
    ? 'A4 portrait'
    : template.format === 'A5'
      ? 'A5 portrait'
      : `${widthMm}mm ${pageHeightMm}mm`;
  const isFlyErpSheet = template.variant === 'flyerp' && sheet;
  const pageTopMarginMm = margins.top;
  const pageBottomMarginMm = margins.bottom;
  const pageNumberLabel = data.multiLanguage
    ? '"Page " counter(page) " / " counter(pages)'
    : data.direction === 'rtl'
      ? '"صفحة " counter(page) " من " counter(pages)'
      : '"Page " counter(page) " of " counter(pages)';
  const pageFooterRules = isFlyErpSheet
    ? `@bottom-center { content: ${pageNumberLabel}; font-family: "Cairo", "Plus Jakarta Sans", "Segoe UI", Arial, sans-serif; font-size: 8.5pt; font-weight: 700; color: #64748b; text-align: center; vertical-align: bottom; padding-bottom: 3mm; }`
    : '';
  const markup = renderToStaticMarkup(
    template.variant === 'flyerp'
      ? <FlyErpInvoiceTemplate data={data} />
      : template.variant === 'quotation'
        ? <QuotationTemplate data={data} format={template.format} />
        : <DocumentTemplate data={data} format={template.format} variant={template.variant} />
  );
  const documentTitle = data.number || data.title;
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(documentTitle)}</title>
    ${sheetFontStyleTag}
    <style>
      ${SAUDI_RIYAL_FONT_FACE_CSS}
      @page { size: ${pageSize}; margin: ${pageTopMarginMm}mm ${margins.right}mm ${pageBottomMarginMm}mm ${margins.left}mm; ${pageFooterRules} }
      *, *::before, *::after { box-sizing: border-box; }
      html { margin: 0; padding: 0; width: ${widthMm}mm; min-height: ${sheet ? `${pageHeightMm}mm` : '0'}; background: #fff; overflow-x: hidden; }
      body {
        margin: 0;
        padding: ${pageTopMarginMm}mm ${margins.right}mm ${pageBottomMarginMm}mm ${margins.left}mm;
        width: ${widthMm}mm;
        min-height: ${sheet ? `${pageHeightMm}mm` : '0'};
        background: #fff;
        color: ${sheet ? '#111827' : '#000000'};
        ${sheet ? 'font-family: "SaudiRiyalSymbol", "Cairo", "Plus Jakarta Sans", "Segoe UI", Arial, sans-serif;' : 'font-family: "SaudiRiyalSymbol", "Plus Jakarta Sans", "Cairo", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; font-weight: 400; -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision;'}
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      ${sheet ? '' : 'img[alt*="QR"] { image-rendering: pixelated; }'}
      [data-print-document] {
        width: 100% !important;
        max-width: 100% !important;
        margin: 0 !important;
      }
      @media print {
        html, body { width: auto; min-height: 0; padding: 0 !important; overflow: visible; }
        [data-print-document] {
          width: 100% !important;
          max-width: 100% !important;
          margin: 0 auto !important;
          break-inside: auto;
          page-break-inside: auto;
        }
        table thead { display: table-header-group; }
        table tr { break-inside: avoid; page-break-inside: avoid; }
      }
      img { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    </style>
  </head>
  <body>${markup}</body>
</html>`;
}

function raceTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => {
      window.setTimeout(() => resolve(fallback), ms);
    }),
  ]);
}

async function measureThermalHeight(
  html: string,
  verticalMarginsMm: number,
  pageWidthMicrons = 80_000
): Promise<number> {
  // Always keep thermal page height strictly greater than page width so neither
  // Chromium printToPDF nor Windows/SumatraPDF auto-rotates short receipts/KOTs to Landscape.
  const minPortraitHeightMicrons = Math.max(THERMAL_MIN_HEIGHT_MICRONS, pageWidthMicrons + 22_000);
  if (typeof document === 'undefined' || !document.body) {
    return Math.max(minPortraitHeightMicrons, THERMAL_FALLBACK_HEIGHT_MICRONS);
  }
  const frame = document.createElement('iframe');
  frame.title = 'Print template measurement';
  frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: '100mm',
    height: '1200mm',
    border: '0',
    visibility: 'hidden',
    pointerEvents: 'none',
  });
  document.body.appendChild(frame);

  try {
    const loaded = new Promise<boolean>((resolve, reject) => {
      frame.onload = () => resolve(true);
      frame.onerror = () => reject(new Error('Could not render the print template for measurement.'));
    });
    frame.srcdoc = html.replace(/@page \{ size: [^;]+;/, '@page { size: 100mm 1200mm;');
    const didLoad = await raceTimeout(loaded, 500, false);
    if (!didLoad) return THERMAL_FALLBACK_HEIGHT_MICRONS;

    const frameDocument = frame.contentDocument;
    if (!frameDocument) return THERMAL_FALLBACK_HEIGHT_MICRONS;

    if (frameDocument.fonts?.ready) {
      await raceTimeout(frameDocument.fonts.ready.then(() => undefined), 60, undefined);
    }
    const pendingImages = Array.from(frameDocument.images || []).map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
          })
    );
    if (pendingImages.length > 0) {
      await raceTimeout(Promise.all(pendingImages).then(() => undefined), 250, undefined);
    }

    const documentElement = frameDocument.querySelector<HTMLElement>('[data-print-document]');
    if (!documentElement) return THERMAL_FALLBACK_HEIGHT_MICRONS;
    const heightPx = documentElement.getBoundingClientRect().height;
    if (!Number.isFinite(heightPx) || heightPx <= 0) {
      return THERMAL_FALLBACK_HEIGHT_MICRONS;
    }
    const measuredMicrons =
      Math.ceil((heightPx * 25_400) / 96) + Math.ceil(verticalMarginsMm * 1000) + 8_000;
    return Math.min(THERMAL_ROLL_HEIGHT_MICRONS, Math.max(minPortraitHeightMicrons, measuredMicrons));
  } catch {
    return THERMAL_FALLBACK_HEIGHT_MICRONS;
  } finally {
    frame.remove();
  }
}

export async function createPrintTemplateJob(
  data: PrintDocumentData,
  settings: StoreSettings,
  format: PaperWidth,
  requestedTemplateId?: string
): Promise<PrintTemplateJob> {
  const configuredProfile = settings.printDocumentProfiles?.[data.documentType]?.[format];
  const resolvedTemplateId = requestedTemplateId || configuredProfile?.templateId;
  const template = resolvePrintTemplate(data.documentType, format, resolvedTemplateId);
  const lang = resolveProfileLanguages(configuredProfile);
  const logoEnabled = configuredProfile?.enableLogo !== undefined
    ? configuredProfile.enableLogo
    : settings.invoiceShowStoreLogo !== false;
  const resolvedLogo = logoEnabled
    ? (configuredProfile?.logoDataUrl || data.companyLogo || settings.storeLogoDataUrl)
    : undefined;
  const profileFooterParts = [
    lang.enableEnglish ? configuredProfile?.footer : undefined,
    lang.enableArabic ? configuredProfile?.footerAr : undefined,
  ].filter((part): part is string => Boolean(part?.trim()));
  const rawFooter = profileFooterParts.length > 0
    ? profileFooterParts.join('\n')
    : settings.invoiceShowFooter === false
      ? undefined
      : data.footer;
  const resolvedFooter = rawFooter
    ? filterBilingualText(rawFooter, lang.enableEnglish, lang.enableArabic)
    : undefined;
  const bankDetails =
    template.format === 'A4' &&
    data.documentType === 'sales-invoice' &&
    settings.invoiceShowBankDetails === true
      ? [
          {
            label: 'Account name / اسم الحساب',
            value: settings.invoiceBankAccountName?.trim() || '',
          },
          {
            label: 'Bank / البنك',
            value: settings.invoiceBankName?.trim() || '',
          },
          {
            label: 'Account number / IBAN / رقم الحساب / الآيبان',
            value: settings.invoiceBankAccountNumber?.trim() || '',
          },
          {
            label: 'SWIFT/BIC / سويفت',
            value: settings.invoiceBankSwiftBic?.trim() || '',
          },
        ]
          .filter((detail) => detail.value.length > 0)
          .map((detail) => ({
            ...detail,
            label: filterBilingualText(detail.label, lang.enableEnglish, lang.enableArabic),
          }))
      : [];
  const resolvedData: PrintDocumentData = {
    ...data,
    companyAddress: settings.address || data.companyAddress,
    companyBuildingNo: settings.buildingNo || data.companyBuildingNo,
    companyAdditionalNo: settings.additionalNo || data.companyAdditionalNo,
    companyStreetName: settings.streetName || data.companyStreetName,
    companyDistrict: settings.district || data.companyDistrict,
    companyCity: settings.city || data.companyCity,
    companyStateProvince: settings.stateProvince || data.companyStateProvince,
    companyPostalCode: settings.postalCode || data.companyPostalCode,
    companyCountry: settings.country || data.companyCountry,
    title: filterBilingualText(data.title, lang.enableEnglish, lang.enableArabic),
    multiLanguage: lang.multiLanguage,
    enableEnglish: lang.enableEnglish,
    enableArabic: lang.enableArabic,
    direction: lang.direction,
    companyNameAr:
      lang.enableArabic ||
      (format === 'A4' &&
        lang.enableEnglish &&
        (data.documentType === 'sales-invoice' || data.documentType === 'purchase-invoice'))
        ? data.companyNameAr
        : undefined,
    logoSizeMm: data.logoSizeMm ?? settings.invoiceLogoSizeMm,
    qrSizeMm: data.qrSizeMm ?? settings.invoiceQrCodeSizeMm,
    companyLogo: resolvedLogo,
    qrDataUrl: settings.invoiceShowQrCode === false ? undefined : data.qrDataUrl,
    columns: data.columns.map((column) =>
      filterBilingualText(column, lang.enableEnglish, lang.enableArabic)
    ),
    fields: data.fields.map((field) => ({
      label: filterBilingualText(field.label, lang.enableEnglish, lang.enableArabic),
      value: filterBilingualText(field.value, lang.enableEnglish, lang.enableArabic),
    })),
    bankDetails: bankDetails.length > 0 ? bankDetails : undefined,
    rows: data.rows.map((row) => ({
      ...row,
      values: row.values.map((cell) =>
        filterBilingualText(cell, lang.enableEnglish, lang.enableArabic)
      ),
    })),
    totals: data.totals.map((total) => ({
      label: filterBilingualText(total.label, lang.enableEnglish, lang.enableArabic),
      value: total.value,
    })),
    footer: resolvedFooter,
  };
  const fallbackProfileFormat = getPrintDocumentFormat(settings, data.documentType, format);
  const fallbackProfile = fallbackProfileFormat !== format
    ? settings.printDocumentProfiles?.[data.documentType]?.[fallbackProfileFormat]
    : undefined;
  const margins = resolveInvoiceMarginsMm(
    template.format,
    configuredProfile?.marginsMm ?? fallbackProfile?.marginsMm ?? settings.invoiceMarginsMm
  );
  const sheet = isSheetFormat(template.format);
  const sheetDims = sheet
    ? resolveSheetDimensionsMm(template.format, configuredProfile?.customWidthMm, configuredProfile?.customHeightMm)
    : undefined;
  // Load cached app fonts (Plus Jakarta Sans + Cairo) for both sheet and thermal templates
  // so receipts and KOTs match the app typography cleanly with instant offline fallback.
  const sheetFontStyleTag = !usesBasicSystemFonts(data.documentType)
    ? await resolveSheetFontStyleTag()
    : '';
  const initialPageSize = template.format === 'A4'
    ? A4_PAGE_SIZE
    : template.format === 'A5'
      ? A5_PAGE_SIZE
      : sheetDims
        ? { width: Math.round(sheetDims.widthMm * 1000), height: Math.round(sheetDims.heightMm * 1000) }
        : {
            width: Number.parseInt(template.format, 10) * 1000,
            height: THERMAL_FALLBACK_HEIGHT_MICRONS,
          };
  const initialHtml = documentHtml(
    resolvedData,
    template,
    initialPageSize.height / 1000,
    margins,
    sheetDims?.widthMm,
    sheetFontStyleTag
  );
  const pageSize = sheet
    ? initialPageSize
    : {
        width: initialPageSize.width,
        height: await measureThermalHeight(
          initialHtml,
          margins.top + margins.bottom,
          initialPageSize.width
        ),
      };
  const pageHeightMm = pageSize.height / 1000;
  const html = sheet
    ? initialHtml
    : initialHtml.replace(
        /@page \{ size: [^;]+;/,
        `@page { size: ${pageSize.width / 1000}mm ${pageHeightMm}mm;`
      );
  const rawPrinterName =
    configuredProfile?.printerName ||
    (data.documentType === 'kot' ? settings.kotPrinter : settings.defaultPrinter) ||
    '';
  const printerName =
    rawPrinterName.trim() && !/^(system default|default)\b/i.test(rawPrinterName.trim())
      ? rawPrinterName.trim()
      : undefined;
  return {
    template,
    html,
    pageSize,
    ...(printerName ? { printerName } : {}),
    silent: true,
  };
}

export function resolveInvoiceQrCodeSizeMm(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(50, Math.max(15, value))
    : 30;
}

export async function createVoucherTemplateJob(
  documentType: Extract<PrintDocumentType, 'sales-invoice' | 'sales-quotation' | 'sales-return' | 'purchase-invoice' | 'purchase-return'>,
  voucherId: number,
  settings: StoreSettings,
  format: PaperWidth,
  isRtl = false,
  qrDataUrl?: string,
  requestedTemplateId?: string,
  customerAccount?: {
    balance: number;
  }
): Promise<PrintTemplateJob> {
  const printFormat = getPrintDocumentFormat(settings, documentType, format);
  const response = await fetch(`/api/print-data/${documentType}/${voucherId}`, { cache: 'no-store' });
  if (!response.ok) {
    let message = `Print data request failed with HTTP ${response.status}.`;
    try {
      const body = await response.json() as { error?: unknown };
      if (typeof body.error === 'string') message = body.error;
    } catch {
      // Keep the HTTP failure explicit when the response is not JSON.
    }
    throw new Error(message);
  }
  const payload = await response.json() as {
    voucherType?: string;
    context?: PrintDataContext;
  };
  if (payload.voucherType !== documentType || !payload.context || !Array.isArray(payload.context.items)) {
    throw new Error('The voucher print data response was invalid.');
  }
  const configuredTemplateId = settings.printDocumentProfiles?.[documentType]?.[printFormat]?.templateId;
  const template = resolvePrintTemplate(documentType, printFormat, requestedTemplateId || configuredTemplateId);
  const printContext = template.variant === 'flyerp' && documentType === 'sales-invoice'
    ? {
        ...payload.context,
        company: {
          ...payload.context.company,
          storeName: settings.storeName,
          storeNameAr: settings.storeNameAr,
          address: settings.address,
          buildingNo: settings.buildingNo,
          streetName: settings.streetName,
          district: settings.district,
          city: settings.city,
          stateProvince: settings.stateProvince,
          postalCode: settings.postalCode,
          country: settings.country,
          phone: settings.phone,
          email: settings.email,
          taxId: settings.taxId,
          crNumber: settings.crNumber,
          currencySymbol: settings.currencySymbol,
          decimalPoints: settings.decimalPoints ?? 2,
          logo: settings.storeLogoDataUrl,
          receiptFooter: settings.receiptFooter,
          receiptFooterAr: settings.receiptFooterAr,
        },
      }
    : payload.context;
  const showQr = (documentType === 'sales-invoice' || documentType === 'sales-return') && settings.invoiceShowQrCode !== false;
  const phase2QrPayload = payload.context.voucher.eInvoiceQrCodePhase2;
  const qrPayload =
    settings.zatcaPhase === '2' && typeof phase2QrPayload === 'string' && phase2QrPayload.trim()
      ? phase2QrPayload
      : payload.context.voucher.eInvoiceQrCodePhase1;
  const resolvedQrDataUrl = showQr
    ? qrDataUrl || (
        typeof qrPayload === 'string' && qrPayload.trim()
          ? await QRCode.toDataURL(qrPayload, {
              errorCorrectionLevel: 'M',
              margin: 1,
              width: 320,
              color: { dark: '#000000', light: '#ffffff' },
            })
          : undefined
      )
    : undefined;
  const configuredProfile = settings.printDocumentProfiles?.[documentType]?.[printFormat];
  const lang = resolveProfileLanguages(configuredProfile);
  const data = toVoucherDocumentData(
    documentType,
    printContext,
    lang.direction === 'rtl',
    resolvedQrDataUrl,
    lang.multiLanguage,
    {
      includeArabicCompanyName: lang.enableArabic,
      includePartyDetails:
        template.variant === 'flyerp' ||
        printFormat === '80mm' ||
        printFormat === '58mm' ||
        printFormat === 'A4' ||
        printFormat === 'A5' ||
        printFormat === 'Custom',
      isFlyErp: template.variant === 'flyerp',
      pendingBalance: template.variant === 'flyerp' ? customerAccount?.balance : undefined,
    }
  );
  data.qrSizeMm = resolveInvoiceQrCodeSizeMm(settings.invoiceQrCodeSizeMm);
  data.logoSizeMm = settings.invoiceLogoSizeMm;
  return createPrintTemplateJob(data, settings, printFormat, template.id);
}

export async function createSalesInvoiceTemplateJobFast(
  sale: Sale,
  settings: StoreSettings,
  format: PaperWidth,
  isRtl = false,
  customer?: Customer,
  qrDataUrl?: string,
  requestedTemplateId?: string,
  customerAccount?: { balance: number }
): Promise<PrintTemplateJob> {
  if (settings.zatcaPhase === '2') {
    return createVoucherTemplateJob(
      'sales-invoice',
      sale.id,
      settings,
      format,
      isRtl,
      qrDataUrl,
      requestedTemplateId,
      customerAccount
    );
  }
  const printFormat = getPrintDocumentFormat(settings, 'sales-invoice', format);
  const configuredTemplateId =
    settings.printDocumentProfiles?.['sales-invoice']?.[printFormat]?.templateId;
  const template = resolvePrintTemplate(
    'sales-invoice',
    printFormat,
    requestedTemplateId || configuredTemplateId
  );
  const printContext = buildSalesInvoicePrintData(sale, settings, customer);
  const showQr = settings.invoiceShowQrCode !== false;
  const qrPayload = printContext.voucher.eInvoiceQrCodePhase1;
  const resolvedQrDataUrl = showQr
    ? qrDataUrl ||
      (typeof qrPayload === 'string' && qrPayload.trim()
        ? await QRCode.toDataURL(qrPayload, {
            errorCorrectionLevel: 'M',
            margin: 1,
            width: 320,
            color: { dark: '#000000', light: '#ffffff' },
          })
        : undefined)
    : undefined;
  const configuredProfile =
    settings.printDocumentProfiles?.['sales-invoice']?.[printFormat];
  const lang = resolveProfileLanguages(configuredProfile);
  const data = toVoucherDocumentData(
    'sales-invoice',
    printContext,
    lang.direction === 'rtl',
    resolvedQrDataUrl,
    lang.multiLanguage,
    {
      includeArabicCompanyName: lang.enableArabic,
      includePartyDetails:
        template.variant === 'flyerp' ||
        printFormat === '80mm' ||
        printFormat === '58mm' ||
        printFormat === 'A4' ||
        printFormat === 'A5' ||
        printFormat === 'Custom',
      isFlyErp: template.variant === 'flyerp',
      pendingBalance: template.variant === 'flyerp' ? customerAccount?.balance : undefined,
    }
  );
  data.qrSizeMm = resolveInvoiceQrCodeSizeMm(settings.invoiceQrCodeSizeMm);
  data.logoSizeMm = settings.invoiceLogoSizeMm;
  if (sale.deliveryPlatformName) {
    data.deliveryPlatformBanner = sale.deliveryOrderRef
      ? `${sale.deliveryPlatformName} #${sale.deliveryOrderRef.replace(/^#/, '')}`
      : sale.deliveryPlatformName;
  }
  return createPrintTemplateJob(data, settings, printFormat, template.id);
}

export async function printTemplateJob(job: PrintTemplateJob): Promise<boolean> {
  if (window.electronAPI?.isElectron) {
    const result = await window.electronAPI.printReceipt({
      silent: job.silent,
      printerName: job.printerName,
      pageSize: job.pageSize,
      html: job.html,
      exactPageSize: job.exactPageSize,
      orientation: job.orientation,
    });
    const reason = result.error?.toLowerCase();
    if (!result.ok && reason !== 'cancelled' && reason !== 'canceled') {
      throw new Error(result.error || 'The document could not be printed.');
    }
    return result.ok;
  }

  const frame = document.createElement('iframe');
  frame.title = 'Print document';
  Object.assign(frame.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: '1px',
    height: '1px',
    border: '0',
    opacity: '0',
    pointerEvents: 'none',
  });
  document.body.appendChild(frame);
  const printed = new Promise<boolean>((resolve, reject) => {
    let settled = false;
    const loadTimeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      frame.remove();
      reject(new Error('Timed out while preparing the print document.'));
    }, 10_000);

    frame.addEventListener(
      'error',
      () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(loadTimeout);
        frame.remove();
        reject(new Error('Could not load the print document.'));
      },
      { once: true }
    );

    frame.addEventListener(
      'load',
      () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(loadTimeout);
        window.setTimeout(() => {
          try {
            const printWindow = frame.contentWindow;
            if (!printWindow) throw new Error('The print window is unavailable.');
            const cleanup = () => frame.remove();
            printWindow.addEventListener('afterprint', cleanup, { once: true });
            window.setTimeout(cleanup, 60_000);
            printWindow.focus();
            printWindow.print();
            resolve(true);
          } catch (error) {
            frame.remove();
            reject(error);
          }
        }, 0);
      },
      { once: true }
    );
  });
  frame.srcdoc = job.html;
  return printed;
}

export function getDefaultTemplateId(documentType: PrintDocumentType, format: PaperWidth): string {
  return getDefaultPrintTemplate(documentType, format).id;
}

export function getAvailableTemplateIds(): string[] {
  return PRINT_TEMPLATE_CATALOG.map((template) => template.id);
}
