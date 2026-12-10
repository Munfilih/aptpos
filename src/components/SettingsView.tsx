import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EInvoiceSettingsSection } from './EInvoiceSettingsSection';
import { NetworkTerminalsSection } from './NetworkTerminalsSection';
import { VoucherNumberSettingsSection } from './VoucherNumberSettingsSection';
import {
  ALL_ACTION_LABELS,
  PERMISSION_MODULES,
  PERMISSION_MODULE_SECTIONS,
  formatPermissionSummary,
  getDefaultCashierPermissions,
  getFullAdminPermissions,
  makePermissionToken,
  normalizeToGranularPermissions,
  syncLegacyPermissionTokens,
  type PermissionAction,
  type PermissionModuleId,
} from '../utils/permissions';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Save,
  Store,
  Percent,
  Database,
  Download,
  Upload,
  AlertTriangle,
  RotateCcw,
  RefreshCw,
  Users,
  UserPlus,
  Shield,
  Trash2,
  Edit2,
  Eye,
  X,
  Plus,
  Lock,
  UserCheck,
  Monitor,
  Moon,
  FileText,
  Globe,
  Hash,
  LayoutGrid,
  Printer,
  QrCode,
  Search,
  Sun,
  Image as ImageIcon,
  Sparkles,
  Clock,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import type {
  AppScreenMode,
  AppVersion,
  BankAccount,
  DeliveryPlatform,
  PaperWidth,
  PrintDocumentType,
  ScreenSaverImageItem,
  ScreenSaverTransitionEffect,
  StoreSettings,
  SettingsSectionId,
  TaxType,
  ThemeMode,
  UserAccount,
  VersionComponentPolicies,
} from '../types/pos';
import { APP_COMPONENTS, APP_VERSIONS, DEFAULT_DELIVERY_PLATFORMS } from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';
import { BUILT_IN_PAYMENT_METHODS, getPaymentMethods } from '../utils/paymentMethods';
import { APP_SCREEN_MODE_STORAGE_KEY } from '../utils/appScreenMode';
import { shouldAutoFocusForDesktop } from '../utils/focusBehavior';
import {
  PRINT_DOCUMENT_OPTIONS,
  getPrintDocumentFormat,
  getPrintFormats,
  getPrintTemplates,
} from '../printTemplates/catalog';
import { resolveInvoiceMarginsMm } from '../utils/thermalPrinting';
import { translateEnglishToArabic } from '../utils/arabicTranslate';
import { BROWSER_CUSTOMER_DISPLAY_ENABLED_KEY } from '../utils/customerDisplay';
import { PrintPreviewFrame } from './PrintPreviewFrame';
import { createPrintTemplateJob, printTemplateJob } from '../printTemplates/render';
import type { PrintDocumentData, PrintTemplateJob } from '../printTemplates/types';
import QRCode from 'qrcode';
import type { UpdateStatus } from '../../electron/updateStatus';

let browserCustomerDisplayWindow: Window | null = null;

interface SettingsViewProps {
  settings: StoreSettings;
  bankAccounts: BankAccount[];
  appScreenMode: AppScreenMode;
  onAppScreenModeChange: (mode: AppScreenMode) => void;
  activeSection: SettingsSectionId;
  onActiveSectionChange: (section: SettingsSectionId) => void;
  showSectionNavigation?: boolean;
  printDocumentOnly?: PrintDocumentType;
  onClose?: () => void;
  isAdmin?: boolean;
  isAppAdmin: boolean;
  canRegisterSystem: boolean;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  iconOnlyLauncher: boolean;
  onIconOnlyLauncherChange: (enabled: boolean) => void;
  onSaveSettings: (updated: StoreSettings) => Promise<void>;
  onActivateVersion: (input: {
    appVersion: AppVersion;
    password: string;
  }) => Promise<void>;
  onActivateRegistrationKey: (registrationKey: string) => Promise<{
    username: string;
    appVersion: AppVersion;
  }>;
  onLoadVersionComponentPolicies: () => Promise<VersionComponentPolicies>;
  onResetDatabase?: (password: string, mode?: DatabaseResetMode) => Promise<void>;
  onRestoreDatabase?: (buffer: ArrayBuffer) => Promise<void>;
}

type DatabaseResetMode = 'factory' | 'products_and_vouchers';
type BackupMode = 'on-close' | 'manual' | 'scheduled';

const MIDDLE_EAST_CURRENCY_OPTIONS: ReadonlyArray<{
  value: string;
  label: string;
  labelAr: string;
}> = [
  { value: '\u20C1', label: 'Saudi Arabia — Saudi Riyal Symbol (\u20C1)', labelAr: 'السعودية — رمز الريال السعودي (\u20C1)' },
  { value: 'SAR', label: 'Saudi Arabia — SAR (Saudi Riyal)', labelAr: 'السعودية — SAR (ريال سعودي)' },
  { value: 'ر.س', label: 'Saudi Arabia — ر.س (Saudi Riyal Arabic)', labelAr: 'السعودية — ر.س (ريال سعودي)' },
  { value: 'AED', label: 'United Arab Emirates — AED (UAE Dirham)', labelAr: 'الإمارات — AED (درهم إماراتي)' },
  { value: 'QAR', label: 'Qatar — QAR (Qatari Riyal)', labelAr: 'قطر — QAR (ريال قطري)' },
  { value: 'KWD', label: 'Kuwait — KWD (Kuwaiti Dinar)', labelAr: 'الكويت — KWD (دينار كويتي)' },
  { value: 'BHD', label: 'Bahrain — BHD (Bahraini Dinar)', labelAr: 'البحرين — BHD (دينار بحريني)' },
  { value: 'OMR', label: 'Oman — OMR (Omani Rial)', labelAr: 'عُمان — OMR (ريال عماني)' },
  { value: 'YER', label: 'Yemen — YER (Yemeni Rial)', labelAr: 'اليمن — YER (ريال يمني)' },
  { value: 'JOD', label: 'Jordan — JOD (Jordanian Dinar)', labelAr: 'الأردن — JOD (دينار أردني)' },
  { value: 'IQD', label: 'Iraq — IQD (Iraqi Dinar)', labelAr: 'العراق — IQD (دينار عراقي)' },
  { value: 'SYP', label: 'Syria — SYP (Syrian Pound)', labelAr: 'سوريا — SYP (ليرة سورية)' },
  { value: 'LBP', label: 'Lebanon — LBP (Lebanese Pound)', labelAr: 'لبنان — LBP (ليرة لبنانية)' },
  { value: 'EGP', label: 'Egypt — EGP (Egyptian Pound)', labelAr: 'مصر — EGP (جنيه مصري)' },
  { value: 'TRY', label: 'Turkey — TRY (Turkish Lira)', labelAr: 'تركيا — TRY (ليرة تركية)' },
  { value: 'IRR', label: 'Iran — IRR (Iranian Rial)', labelAr: 'إيران — IRR (ريال إيراني)' },
  { value: 'ILS', label: 'Palestine — ILS (New Shekel)', labelAr: 'فلسطين — ILS (شيكل)' },
  { value: 'EUR', label: 'Cyprus — EUR (Euro)', labelAr: 'قبرص — EUR (يورو)' },
  { value: 'USD', label: 'United States — USD ($)', labelAr: 'الدولار الأمريكي — USD ($)' },
];
const MIDDLE_EAST_COUNTRIES: ReadonlyArray<{ value: string; labelAr: string }> = [
  { value: 'Bahrain', labelAr: 'البحرين' },
  { value: 'Cyprus', labelAr: 'قبرص' },
  { value: 'Egypt', labelAr: 'مصر' },
  { value: 'Iran', labelAr: 'إيران' },
  { value: 'Iraq', labelAr: 'العراق' },
  { value: 'Jordan', labelAr: 'الأردن' },
  { value: 'Kuwait', labelAr: 'الكويت' },
  { value: 'Lebanon', labelAr: 'لبنان' },
  { value: 'Oman', labelAr: 'عُمان' },
  { value: 'Palestine', labelAr: 'فلسطين' },
  { value: 'Qatar', labelAr: 'قطر' },
  { value: 'Saudi Arabia', labelAr: 'السعودية' },
  { value: 'Syria', labelAr: 'سوريا' },
  { value: 'Turkey', labelAr: 'تركيا' },
  { value: 'United Arab Emirates', labelAr: 'الإمارات العربية المتحدة' },
  { value: 'Yemen', labelAr: 'اليمن' },
];
type UpdateSettingsPanel = 'software' | 'version';
type CardDimensionField =
  | 'productCardWidthIn'
  | 'productCardHeightIn'
  | 'categoryCardWidthIn'
  | 'categoryCardHeightIn';

function formatRegistrationDate(value: string | null | undefined, locale: string): string {
  if (!value) return '—';
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return value;
  }
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

const CARD_DIMENSION_DEFAULTS: Record<CardDimensionField, number> = {
  productCardWidthIn: 2,
  productCardHeightIn: 3,
  categoryCardWidthIn: 2,
  categoryCardHeightIn: 3,
};

const MAX_STORE_LOGO_FILE_SIZE = 1_000_000;
const STORE_LOGO_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const SCREEN_SAVER_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
const MAX_SCREEN_SAVER_FILE_SIZE = 10_000_000;
const MAX_SCREEN_SAVER_IMAGES = 24;

const SCREEN_SAVER_TRANSITION_OPTIONS: Array<{
  value: ScreenSaverTransitionEffect;
  labelEn: string;
  labelAr: string;
}> = [
  { value: 'fade', labelEn: 'Fade (Crossfade)', labelAr: 'تلاشي ناعم (Fade)' },
  { value: 'zoom-in', labelEn: 'Zoom In (Cinema)', labelAr: 'تقريب سينمائي (Zoom In)' },
  { value: 'zoom-out', labelEn: 'Zoom Out', labelAr: 'تبعيد ناعم (Zoom Out)' },
  { value: 'slide-left', labelEn: 'Slide Left', labelAr: 'انزلاق لليسار (Slide Left)' },
  { value: 'slide-right', labelEn: 'Slide Right', labelAr: 'انزلاق لليمين (Slide Right)' },
  { value: 'slide-up', labelEn: 'Slide Up', labelAr: 'انزلاق للأعلى (Slide Up)' },
  { value: 'blur', labelEn: 'Blur Dissolve', labelAr: 'تلاشي ضبابي (Blur)' },
  { value: 'flip', labelEn: '3D Flip', labelAr: 'قلب ثلاثي الأبعاد (3D Flip)' },
];

async function buildSamplePrintDocumentData(
  currentForm: StoreSettings,
  docType: PrintDocumentType,
  label: string,
  isRtl: boolean
): Promise<PrintDocumentData> {
  const currency = currentForm.currencySymbol || 'SAR';
  const nowStr = new Date().toLocaleString(isRtl ? 'ar-SA' : 'en-GB');
  let qrDataUrl: string | undefined;
  if (
    currentForm.invoiceShowQrCode !== false &&
    (docType === 'sales-invoice' || docType === 'sales-return')
  ) {
    qrDataUrl = await QRCode.toDataURL('aptPOS-Sample-ZATCA-QR-Preview', {
      width: 220,
      margin: 1,
    });
  }

  const isKot = docType === 'kot';
  const enFooter = (currentForm.receiptFooter ?? '').trim() || 'Thank you for your business!';
  const arFooter = (currentForm.receiptFooterAr ?? '').trim();
  const resolvedFooter =
    currentForm.multiLanguageInvoices && arFooter
      ? `${enFooter}\n${arFooter}`
      : isRtl && arFooter
        ? arFooter
        : enFooter;

  return {
    documentType: docType,
    title:
      docType === 'sales-invoice'
        ? currentForm.multiLanguageInvoices
          ? 'Simplified Tax Invoice / فاتورة ضريبية مبسطة'
          : 'Simplified Tax Invoice'
        : docType === 'cash-receipt'
          ? 'Cash Receipt / إيصال نقدي'
          : docType === 'bank-receipt'
            ? 'Bank Receipt / إيصال بنكي'
            : docType === 'sales-return'
              ? currentForm.multiLanguageInvoices
                ? 'Sales Return / مرتجع مبيعات'
                : 'Sales Return'
              : docType === 'sales-quotation'
                ? currentForm.multiLanguageInvoices
                  ? 'Sales Quotation / عرض سعر'
                  : 'Sales Quotation'
                : docType === 'kot'
                  ? 'KOT'
                  : label,
    number:
      docType === 'sales-return'
        ? 'SR-2026-1001'
        : docType === 'sales-quotation'
          ? 'SQ-2026-1001'
          : docType === 'kot'
            ? 'KOT-1001'
            : 'RCP-2026-1001',
    date: nowStr,
    companyName: currentForm.storeName,
    companyNameAr: currentForm.storeNameAr,
    companyAddress: currentForm.address,
    companyPhone: currentForm.phone,
    companyTaxId: currentForm.taxId,
    companyCrNumber: currentForm.crNumber,
    companyLogo: currentForm.invoiceShowStoreLogo !== false ? currentForm.storeLogoDataUrl : undefined,
    logoSizeMm: currentForm.invoiceLogoSizeMm,
    qrDataUrl,
    qrSizeMm: currentForm.invoiceQrCodeSizeMm,
    multiLanguage: Boolean(currentForm.multiLanguageInvoices),
    direction: isRtl ? 'rtl' : 'ltr',
    fields: isKot
      ? [
          { label: 'Order', value: 'Dine-In · Table 4' },
          { label: 'Cashier', value: currentForm.cashierName || 'Cashier' },
        ]
      : [
          {
            label: currentForm.multiLanguageInvoices ? 'Customer / العميل' : 'Customer',
            value: currentForm.defaultCustomer || 'Walk-in Customer',
          },
          {
            label: currentForm.multiLanguageInvoices ? 'Payment / الدفع' : 'Payment',
            value: 'Cash',
          },
        ],
    columns: isKot ? ['Item', 'Qty'] : ['#', 'Item', 'Qty', 'Total'],
    numericColumns: isKot ? [1] : [2, 3],
    rows: isKot
      ? [
          { values: ['Chicken Shawarma Wrap\nشاورما دجاج\nNo garlic · Extra spicy', '2'] },
          { values: ['Fresh Orange Juice\nعصير برتقال طازج', '1'] },
        ]
      : [
          {
            values: [
              '1',
              currentForm.multiLanguageInvoices
                ? 'Premium Basmati Rice 10Kg\nأرز بسمتي فاخر 10 كجم'
                : 'Premium Basmati Rice 10Kg',
              '2',
              '40.00',
            ],
          },
          {
            values: [
              '2',
              currentForm.multiLanguageInvoices
                ? 'Extra Virgin Olive Oil 1L\nزيت زيتون بكر ممتاز 1 لتر'
                : 'Extra Virgin Olive Oil 1L',
              '1',
              '17.50',
            ],
          },
        ],
    totals: isKot
      ? []
      : [
          {
            label: currentForm.multiLanguageInvoices ? 'Subtotal / المجموع الفرعي' : 'Subtotal',
            value: `${currency} 50.00`,
          },
          {
            label: currentForm.multiLanguageInvoices
              ? `VAT (${currentForm.taxRate}%) / الضريبة`
              : `VAT (${currentForm.taxRate}%)`,
            value: `${currency} 7.50`,
          },
          {
            label: currentForm.multiLanguageInvoices ? 'Total / الإجمالي' : 'Total',
            value: `${currency} 57.50`,
          },
        ],
    footer: currentForm.invoiceShowFooter !== false ? resolvedFooter : undefined,
  };
}

function readImageDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('The selected logo could not be read.'));
    };
    reader.onerror = () => reject(reader.error || new Error('The selected logo could not be read.'));
    reader.onabort = () => reject(new Error('Reading the selected logo was cancelled.'));
    reader.readAsDataURL(file);
  });
}

async function prepareScreenSaverImageDataUrl(file: File): Promise<string> {
  const rawDataUrl = await readImageDataUrl(file);
  if (file.type === 'image/gif') {
    if (file.size > 5_000_000) {
      throw new Error(`"${file.name}" exceeds 5 MB limit for animated GIFs.`);
    }
    return rawDataUrl;
  }

  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error(`"${file.name}" is not a valid image.`));
    image.src = rawDataUrl;
  });

  const maxW = 1920;
  const maxH = 1080;
  if (
    file.size <= 1_100_000 &&
    image.naturalWidth <= maxW &&
    image.naturalHeight <= maxH &&
    /^data:image\/(?:png|jpeg|webp);base64,/.test(rawDataUrl)
  ) {
    return rawDataUrl;
  }

  const scale = Math.min(1, maxW / image.naturalWidth, maxH / image.naturalHeight);
  const targetW = Math.max(1, Math.round(image.naturalWidth * scale));
  const targetH = Math.max(1, Math.round(image.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl;
  ctx.drawImage(image, 0, 0, targetW, targetH);

  let compressed = canvas.toDataURL('image/webp', 0.86);
  if (!compressed.startsWith('data:image/webp')) {
    compressed = canvas.toDataURL('image/jpeg', 0.86);
  }
  return compressed;
}

function resolveCardDimension(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function normalizeCardDimensionSettings(settings: StoreSettings): StoreSettings {
  return {
    ...settings,
    productCardWidthIn: resolveCardDimension(settings.productCardWidthIn, CARD_DIMENSION_DEFAULTS.productCardWidthIn),
    productCardHeightIn: resolveCardDimension(settings.productCardHeightIn, CARD_DIMENSION_DEFAULTS.productCardHeightIn),
    categoryCardWidthIn: resolveCardDimension(settings.categoryCardWidthIn, CARD_DIMENSION_DEFAULTS.categoryCardWidthIn),
    categoryCardHeightIn: resolveCardDimension(settings.categoryCardHeightIn, CARD_DIMENSION_DEFAULTS.categoryCardHeightIn),
  };
}

function getCardDimensionInputs(settings: StoreSettings): Record<CardDimensionField, string> {
  const normalizedSettings = normalizeCardDimensionSettings(settings);
  return {
    productCardWidthIn: String(normalizedSettings.productCardWidthIn),
    productCardHeightIn: String(normalizedSettings.productCardHeightIn),
    categoryCardWidthIn: String(normalizedSettings.categoryCardWidthIn),
    categoryCardHeightIn: String(normalizedSettings.categoryCardHeightIn),
  };
}

interface SettingsSectionTabsProps {
  activeSection: SettingsSectionId | null;
  appScreenMode: AppScreenMode;
  isAdmin?: boolean;
  isAppAdmin: boolean;
  zatcaPhase2Active?: boolean;
  onSelect: (section: SettingsSectionId) => void;
}

interface SettingsSectionItem {
  id: SettingsSectionId;
  label: string;
  labelAr: string;
  description: string;
  descriptionAr: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface SettingsGroupDef {
  id: string;
  label: string;
  labelAr: string;
  icon: React.ComponentType<{ className?: string }>;
  sections: SettingsSectionItem[];
}

function getSettingsGroups(
  t: { secDatabase: string; secUsersPerms: string },
  appScreenMode: AppScreenMode
): SettingsGroupDef[] {
  const groups: SettingsGroupDef[] = [
    {
      id: 'general',
      label: 'General',
      labelAr: 'عام',
      icon: Monitor,
      sections: [
        {
          id: 'general',
          label: 'General',
          labelAr: 'عام',
          description: 'Theme, language & menu layout',
          descriptionAr: 'المظهر واللغة وتخطيط القائمة',
          icon: Monitor,
        },
      ],
    },
    {
      id: 'business',
      label: 'Business',
      labelAr: 'الأعمال',
      icon: Store,
      sections: [
        {
          id: 'business',
          label: 'Business',
          labelAr: 'الأعمال',
          description: 'Store name, address, VAT & currency',
          descriptionAr: 'اسم المتجر والعنوان والضريبة والعملة',
          icon: Store,
        },
      ],
    },
    {
      id: 'sales',
      label: 'Sales & Checkout',
      labelAr: 'المبيعات والفوترة',
      icon: FileText,
      sections: [
        {
          id: 'billing',
          label: 'Billing',
          labelAr: 'الفوترة',
          description: 'Tax mode, rounding & invoice rules',
          descriptionAr: 'نوع الضريبة والتقريب وإعدادات الفاتورة',
          icon: Percent,
        },
        {
          id: 'voucher-numbers',
          label: 'Voucher Numbers',
          labelAr: 'أرقام الفواتير والسندات',
          description: 'Prefixes, starting numbers & padding',
          descriptionAr: 'البادئات وأرقام البداية والتنسيق',
          icon: Hash,
        },
        {
          id: 'print',
          label: 'Print',
          labelAr: 'الطباعة',
          description: 'Receipt & A4 templates, paper & logo',
          descriptionAr: 'قوالب الطباعة وحجم الورق والشعار',
          icon: Printer,
        },
        {
          id: 'customers',
          label: 'Customers',
          labelAr: 'العملاء',
          description: 'Default customer & account options',
          descriptionAr: 'العميل الافتراضي وخيارات الحسابات',
          icon: Users,
        },
        {
          id: 'payment',
          label: 'Payment',
          labelAr: 'الدفع',
          description: 'Payment methods & terminal options',
          descriptionAr: 'طرق الدفع وخيارات نقاط الدفع',
          icon: LayoutGrid,
        },
      ],
    },
    {
      id: 'einvoice',
      label: 'E-Invoicing',
      labelAr: 'الفوترة الإلكترونية',
      icon: QrCode,
      sections: [
        {
          id: 'zatca',
          label: 'E-Invoicing',
          labelAr: 'الفوترة الإلكترونية',
          description: 'Business details, ZATCA Phase 1 & 2',
          descriptionAr: 'بيانات المنشأة ومراحل الفوترة الإلكترونية',
          icon: QrCode,
        },
        {
          id: 'zatca-settings',
          label: 'Settings',
          labelAr: 'الإعدادات',
          description: 'Enable e-invoice, QR visibility & size',
          descriptionAr: 'تفعيل الفوترة الإلكترونية وإعدادات رمز QR',
          icon: Shield,
        },
      ],
    },
    {
      id: 'system',
      label: 'System & Data',
      labelAr: 'النظام والبيانات',
      icon: Database,
      sections: [
        {
          id: 'network',
          label: 'Network & Terminals',
          labelAr: 'الشبكة والأجهزة',
          description: 'Primary/client sync & LAN terminals',
          descriptionAr: 'ربط الأجهزة والشبكة المحلية',
          icon: Globe,
        },
        {
          id: 'database',
          label: t.secDatabase || 'Database',
          labelAr: t.secDatabase || 'قاعدة البيانات',
          description: 'Backup, restore & data tools',
          descriptionAr: 'النسخ الاحتياطي والاستعادة',
          icon: Database,
        },
        {
          id: 'updates',
          label: 'Updates',
          labelAr: 'التحديثات',
          description: 'Software updates & app version',
          descriptionAr: 'تحديثات البرنامج وإصدار التطبيق',
          icon: RefreshCw,
        },
      ],
    },
    {
      id: 'security',
      label: 'Users & License',
      labelAr: 'المستخدمون والترخيص',
      icon: Shield,
      sections: [
        {
          id: 'users',
          label: t.secUsersPerms || 'Users',
          labelAr: t.secUsersPerms || 'المستخدمون',
          description: 'Accounts, roles & permissions',
          descriptionAr: 'الحسابات والأدوار والصلاحيات',
          icon: UserCheck,
        },
        {
          id: 'registration',
          label: 'Registration',
          labelAr: 'التسجيل',
          description: 'License key, AMC & activation',
          descriptionAr: 'مفتاح الترخيص والصيانة والتفعيل',
          icon: Shield,
        },
      ],
    },
  ];
  if (appScreenMode === 'rpos') {
    groups.splice(1, 0, {
      id: 'rpos',
      label: 'RPOS Settings',
      labelAr: 'إعدادات RPOS',
      icon: LayoutGrid,
      sections: [
        {
          id: 'rpos',
          label: 'RPOS Settings',
          labelAr: 'إعدادات RPOS',
          description: 'Product cards, categories & checkout behavior',
          descriptionAr: 'بطاقات المنتجات والفئات وسلوك إتمام البيع',
          icon: LayoutGrid,
        },
      ],
    });
  }
  return groups;
}

const SETTINGS_GROUP_ACCENTS: Record<string, { chip: string; dot: string; ring: string }> = {
  general: { chip: 'bg-blue-100 text-blue-700', dot: 'bg-blue-500', ring: 'hover:border-blue-300' },
  rpos: { chip: 'bg-cyan-100 text-cyan-700', dot: 'bg-cyan-500', ring: 'hover:border-cyan-300' },
  business: { chip: 'bg-indigo-100 text-indigo-700', dot: 'bg-indigo-500', ring: 'hover:border-indigo-300' },
  sales: { chip: 'bg-emerald-100 text-emerald-700', dot: 'bg-emerald-500', ring: 'hover:border-emerald-300' },
  einvoice: { chip: 'bg-teal-100 text-teal-700', dot: 'bg-teal-500', ring: 'hover:border-teal-300' },
  system: { chip: 'bg-amber-100 text-amber-700', dot: 'bg-amber-500', ring: 'hover:border-amber-300' },
  security: { chip: 'bg-violet-100 text-violet-700', dot: 'bg-violet-500', ring: 'hover:border-violet-300' },
};
const DEFAULT_SETTINGS_ACCENT = SETTINGS_GROUP_ACCENTS.general;

export const SettingsSectionTabs: React.FC<SettingsSectionTabsProps> = ({
  activeSection,
  appScreenMode,
  isAdmin = false,
  isAppAdmin,
  onSelect,
}) => {
  const { t, isRtl } = useLanguage();
  const groups = getSettingsGroups(t, appScreenMode)
    .map((group) => ({
      ...group,
      sections: group.sections.filter((section) => isAppAdmin || isAdmin || section.id !== 'users'),
    }))
    .filter((group) => group.sections.length > 0);

  const eInvoiceGroup = groups.find((group) => group.id === 'einvoice');
  const settingsGroupsOnly = groups.filter((group) => group.id !== 'einvoice');

  const renderGroup = (group: SettingsGroupDef, showGroupHeader: boolean) => {
    const accent = SETTINGS_GROUP_ACCENTS[group.id] ?? DEFAULT_SETTINGS_ACCENT;
    return (
      <section key={group.id} aria-label={isRtl ? group.labelAr : group.label}>
        {showGroupHeader && (
          <div className="mb-2 flex items-center gap-2 px-0.5">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${accent.dot}`} />
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {isRtl ? group.labelAr : group.label}
            </h3>
            <span aria-hidden="true" className="h-px flex-1 bg-slate-200/80" />
          </div>
        )}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {group.sections.map((section) => {
            const SectionIcon = section.icon;
            const active = activeSection === section.id;
            const label = isRtl ? section.labelAr : section.label;
            return (
              <button
                key={section.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelect(section.id)}
                className={`group flex min-h-[68px] items-center gap-3 rounded-xl border bg-white/95 p-3 text-start shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                  active ? 'border-blue-400 ring-1 ring-blue-200' : `border-slate-200/90 ${accent.ring}`
                }`}
              >
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-105 ${accent.chip}`}
                >
                  <SectionIcon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-slate-900">{label}</span>
                  <span className="block truncate text-[11px] text-slate-500">
                    {isRtl ? section.descriptionAr : section.description}
                  </span>
                </span>
                <ChevronRight
                  className={`h-4 w-4 shrink-0 text-slate-300 group-hover:text-blue-600 ${
                    isRtl ? 'rotate-180' : ''
                  }`}
                />
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-5">
      {eInvoiceGroup && (
        <div className="rounded-2xl border border-teal-200/90 bg-teal-50/40 p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-teal-200/70 pb-2">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-100 text-teal-700">
                <QrCode className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-bold text-slate-900">
                {isRtl ? 'الفوترة الإلكترونية' : 'E-Invoicing'}
              </h2>
            </div>
            <span className="text-[11px] font-medium text-teal-700">
              {isRtl ? 'هيئة الزكاة والضريبة والجمارك (ZATCA)' : 'ZATCA Compliance'}
            </span>
          </div>
          {renderGroup(eInvoiceGroup, false)}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200/90 bg-white/70 p-4 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 pb-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
              <Store className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-bold text-slate-900">
              {isRtl ? 'الإعدادات' : 'Settings'}
            </h2>
          </div>
          <span className="text-[11px] font-medium text-slate-500">
            {isRtl ? 'إعدادات المتجر والنظام' : 'Store & System Configuration'}
          </span>
        </div>
        <div className="space-y-4">
          {settingsGroupsOnly.map((group) => renderGroup(group, true))}
        </div>
      </div>
    </div>
  );
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  bankAccounts,
  appScreenMode,
  onAppScreenModeChange,
  activeSection,
  onActiveSectionChange,
  showSectionNavigation = true,
  printDocumentOnly,
  onClose,
  isAdmin = false,
  isAppAdmin,
  canRegisterSystem,
  theme,
  onThemeChange,
  iconOnlyLauncher,
  onIconOnlyLauncherChange,
  onSaveSettings,
  onActivateVersion,
  onActivateRegistrationKey,
  onLoadVersionComponentPolicies,
  onResetDatabase,
  onRestoreDatabase,
}) => {
  const { t, language, setLanguage, isRtl } = useLanguage();
  const [form, setForm] = useState<StoreSettings>(() => normalizeCardDimensionSettings(settings));
  const [cardDimensionInputs, setCardDimensionInputs] = useState<Record<CardDimensionField, string>>(
    () => getCardDimensionInputs(settings)
  );
  useEffect(() => {
    const selectedAccount = bankAccounts.find(
      (account) => account.id === form.invoiceBankAccountId
    );
    if (!selectedAccount) return;
    setForm((current) => {
      if (
        current.invoiceBankAccountName === selectedAccount.name &&
        current.invoiceBankName === selectedAccount.bankName &&
        current.invoiceBankAccountNumber === selectedAccount.accountNumber
      ) {
        return current;
      }
      return {
        ...current,
        invoiceBankAccountName: selectedAccount.name,
        invoiceBankName: selectedAccount.bankName,
        invoiceBankAccountNumber: selectedAccount.accountNumber,
      };
    });
  }, [bankAccounts, form.invoiceBankAccountId]);
  const activeSettingsSection = activeSection;
  const selectedBusinessCountry =
    MIDDLE_EAST_COUNTRIES.find(
      (country) => country.value.toLowerCase() === (form.country || '').trim().toLowerCase()
    )?.value ?? form.country ?? '';
  const settingsViewRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [settingsSaveError, setSettingsSaveError] = useState<string | null>(null);
  const [isBusinessEditing, setIsBusinessEditing] = useState(false);
  const businessEditSnapshotRef = useRef<StoreSettings | null>(null);
  const [versionActivationOpen, setVersionActivationOpen] = useState(false);
  const [policyVersion, setPolicyVersion] = useState<AppVersion>(settings.appVersion || 'Standard');
  const [versionPolicies, setVersionPolicies] = useState<VersionComponentPolicies>({});
  const [versionPolicyLoading, setVersionPolicyLoading] = useState(false);
  const [versionPoliciesLoaded, setVersionPoliciesLoaded] = useState(false);
  const [versionPolicyLoadAttempt, setVersionPolicyLoadAttempt] = useState(0);
  const [versionPolicyError, setVersionPolicyError] = useState<string | null>(null);
  const [versionAdminPassword, setVersionAdminPassword] = useState('');
  const [versionActivationBusy, setVersionActivationBusy] = useState(false);
  const [versionActivationError, setVersionActivationError] = useState<string | null>(null);
  const [versionActivationNotice, setVersionActivationNotice] = useState(false);
  const [registrationKey, setRegistrationKey] = useState('');
  const [registrationKeyBusy, setRegistrationKeyBusy] = useState(false);
  const [registrationKeyError, setRegistrationKeyError] = useState<string | null>(null);
  const [registrationKeySuccess, setRegistrationKeySuccess] = useState<string | null>(null);
  const [systemCode, setSystemCode] = useState('');
  const [loadingSystemCode, setLoadingSystemCode] = useState(false);
  const [systemCodeError, setSystemCodeError] = useState<string | null>(null);
  const [systemCodeCopied, setSystemCodeCopied] = useState(false);
  const [newPaymentMethod, setNewPaymentMethod] = useState('');
  const [editingPaymentMethod, setEditingPaymentMethod] = useState<string | null>(null);
  const [paymentMethodError, setPaymentMethodError] = useState<string | null>(null);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetMode, setResetMode] = useState<DatabaseResetMode>('factory');
  const [resetAdminPassword, setResetAdminPassword] = useState('');
  const [isResetting, setIsResetting] = useState(false);
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ state: 'idle' });
  const [updateSettingsPanel, setUpdateSettingsPanel] = useState<UpdateSettingsPanel>('software');
  const [updateActionError, setUpdateActionError] = useState<string | null>(null);
  const [selectedScreenMode, setSelectedScreenMode] = useState<AppScreenMode>(appScreenMode);
  const [screenModeActionBusy, setScreenModeActionBusy] = useState(false);
  const [screenModeActionError, setScreenModeActionError] = useState<string | null>(null);
  const [screenModeApplied, setScreenModeApplied] = useState(false);
  const [customerDisplayEnabled, setCustomerDisplayEnabled] = useState(false);
  const [customerDisplayOpen, setCustomerDisplayOpen] = useState(false);
  const [customerDisplayBusy, setCustomerDisplayBusy] = useState(false);
  const [customerDisplayError, setCustomerDisplayError] = useState<string | null>(null);
  const [customerDisplayInfo, setCustomerDisplayInfo] = useState<{
    enabled?: boolean;
    isOpen?: boolean;
    hasSecondaryDisplay: boolean;
    secondaryDisplayResolution: string | null;
  } | null>(null);
  const customerDisplayInfoRequestId = useRef(0);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);
  const [backupDirectory, setBackupDirectory] = useState<string | null>(null);
  const [backupActionError, setBackupActionError] = useState<string | null>(null);
  const [backupActionNotice, setBackupActionNotice] = useState<string | null>(null);
  const [backupActionBusy, setBackupActionBusy] = useState(false);
  const [backupMode, setBackupMode] = useState<BackupMode>('on-close');
  const [scheduledBackupTime, setScheduledBackupTime] = useState('02:00');
  const [backupSettingsBusy, setBackupSettingsBusy] = useState(false);
  const [googleDriveStatus, setGoogleDriveStatus] = useState<{
    clientId: string;
    connected: boolean;
  } | null>(null);
  const [googleDriveClientId, setGoogleDriveClientId] = useState('');
  const [availablePrinters, setAvailablePrinters] = useState<Array<{ name: string; displayName: string }>>([]);
  const [loadingPrinters, setLoadingPrinters] = useState(false);
  const [voucherPreview, setVoucherPreview] = useState<{
    title: string;
    format: PaperWidth;
    job: PrintTemplateJob;
  } | null>(null);
  const [voucherPreviewLoading, setVoucherPreviewLoading] = useState<PrintDocumentType | null>(null);
  const [voucherPreviewPrinting, setVoucherPreviewPrinting] = useState(false);
  const [voucherPreviewError, setVoucherPreviewError] = useState<string | null>(null);
  const [expandedVoucher, setExpandedVoucher] = useState<PrintDocumentType | null>(
    printDocumentOnly ?? null
  );
  const [marginDrafts, setMarginDrafts] = useState<Record<string, string>>({});
  const [translatingStoreNameAr, setTranslatingStoreNameAr] = useState(false);
  const [livePreviewDocType, setLivePreviewDocType] = useState<PrintDocumentType>('sales-invoice');
  const [livePreviewState, setLivePreviewState] = useState<{
    format: PaperWidth;
    job: PrintTemplateJob | null;
    loading: boolean;
    error: string | null;
  }>({ format: '80mm', job: null, loading: false, error: null });
  const [livePreviewPrinting, setLivePreviewPrinting] = useState(false);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.getCustomerDisplayStatus) return;
    let active = true;
    const refreshInfo = () => {
      if (!api.getCustomerDisplayInfo) return;
      const requestId = ++customerDisplayInfoRequestId.current;
      void api
        .getCustomerDisplayInfo()
        .then((info) => {
          if (!active || requestId !== customerDisplayInfoRequestId.current || !info) return;
          setCustomerDisplayInfo(info);
          if (typeof info.enabled === 'boolean') setCustomerDisplayEnabled(info.enabled);
          if (typeof info.isOpen === 'boolean') setCustomerDisplayOpen(info.isOpen);
        })
        .catch(() => {});
    };
    const unsubscribe = api.onCustomerDisplayStatus((open) => {
      if (!active) return;
      setCustomerDisplayOpen(open);
      refreshInfo();
    });
    void api
      .getCustomerDisplayStatus()
      .then((open) => {
        if (active) setCustomerDisplayOpen(open);
      })
      .catch((error: unknown) => {
        if (active) {
          setCustomerDisplayError(
            error instanceof Error ? error.message : 'Could not read customer display status.'
          );
        }
      });
    refreshInfo();
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (window.electronAPI?.getCustomerDisplayStatus) return;

    const syncBrowserDisplayStatus = (enabled: boolean) => {
      setCustomerDisplayEnabled(enabled);
      setCustomerDisplayOpen(enabled);
      if (!enabled) browserCustomerDisplayWindow = null;
    };
    const syncFromStorage = () => {
      try {
        syncBrowserDisplayStatus(
          window.localStorage.getItem(BROWSER_CUSTOMER_DISPLAY_ENABLED_KEY) === 'true'
        );
      } catch (error) {
        setCustomerDisplayError(
          error instanceof Error ? error.message : 'Could not read customer display state.'
        );
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === BROWSER_CUSTOMER_DISPLAY_ENABLED_KEY) {
        syncBrowserDisplayStatus(event.newValue === 'true');
      }
    };

    syncFromStorage();
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const handlePreviewVoucher = async (
    docType: PrintDocumentType,
    label: string,
    format: PaperWidth,
    templateId: string
  ) => {
    setLivePreviewDocType(docType);
    setVoucherPreviewLoading(docType);
    setVoucherPreviewError(null);
    try {
      const sampleData = await buildSamplePrintDocumentData(form, docType, label, isRtl);
      const job = await createPrintTemplateJob(sampleData, form, format, templateId);
      setVoucherPreview({ title: `${label} (${format})`, format, job });
    } catch (err) {
      setVoucherPreviewError(err instanceof Error ? err.message : 'Failed to generate preview.');
    } finally {
      setVoucherPreviewLoading(null);
    }
  };

  useEffect(() => {
    if (activeSettingsSection !== 'print') return;
    let cancelled = false;
    const option =
      PRINT_DOCUMENT_OPTIONS.find((item) => item.id === livePreviewDocType) ??
      PRINT_DOCUMENT_OPTIONS[0];
    const activeFormat = getPrintDocumentFormat(
      form,
      option.id,
      appScreenMode === 'flyerp' && option.id === 'sales-invoice'
        ? 'A4'
        : form.paperWidth || '80mm'
    );
    const templates = getPrintTemplates(option.id, activeFormat);
    const configuredTemplateId = form.printDocumentProfiles?.[option.id]?.[activeFormat]?.templateId;
    const selectedTemplateId = templates.some((t) => t.id === configuredTemplateId)
      ? configuredTemplateId
      : templates[0]?.id;

    setLivePreviewState((prev) => ({
      ...prev,
      format: activeFormat,
      loading: true,
      error: null,
    }));

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const sampleData = await buildSamplePrintDocumentData(
            form,
            option.id,
            option.label,
            isRtl
          );
          const job = await createPrintTemplateJob(
            sampleData,
            form,
            activeFormat,
            selectedTemplateId
          );
          if (cancelled) return;
          setLivePreviewState({
            format: activeFormat,
            job,
            loading: false,
            error: null,
          });
        } catch (err) {
          if (cancelled) return;
          setLivePreviewState((prev) => ({
            ...prev,
            loading: false,
            error: err instanceof Error ? err.message : 'Failed to update live preview.',
          }));
        }
      })();
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeSettingsSection,
    livePreviewDocType,
    isRtl,
    form.paperWidth,
    form.printDocumentFormats,
    form.printDocumentProfiles,
    form.invoiceShowFooter,
    form.receiptFooter,
    form.receiptFooterAr,
    form.invoiceShowStoreLogo,
    form.invoiceLogoSizeMm,
    form.invoiceShowQrCode,
    form.invoiceQrCodeSizeMm,
    form.invoiceShowBankDetails,
    form.invoiceBankAccountId,
    form.invoiceBankAccountName,
    form.invoiceBankName,
    form.invoiceBankAccountNumber,
    form.invoiceBankSwiftBic,
    form.invoiceMarginsMm,
    form.multiLanguageInvoices,
    form.storeName,
    form.storeNameAr,
    form.address,
    form.stateProvince,
    form.phone,
    form.email,
    form.taxId,
    form.crNumber,
    form.storeLogoDataUrl,
    form.currencySymbol,
    form.taxRate,
    form.defaultCustomer,
    form.cashierName,
  ]);

  const loadPrinters = async () => {
    if (!window.electronAPI?.listPrinters) return;
    setLoadingPrinters(true);
    try {
      const printers = await window.electronAPI.listPrinters();
      setAvailablePrinters(Array.isArray(printers) ? printers : []);
    } catch {
      setAvailablePrinters([]);
    } finally {
      setLoadingPrinters(false);
    }
  };

  useEffect(() => {
    if (activeSettingsSection === 'print') {
      void loadPrinters();
    }
  }, [activeSettingsSection]);
  const [googleDriveBusy, setGoogleDriveBusy] = useState(false);
  const [expandedPermissionSection, setExpandedPermissionSection] = useState<string | null>('sales');
  const [googleDriveError, setGoogleDriveError] = useState<string | null>(null);
  const [googleDriveNotice, setGoogleDriveNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const storeLogoInputRef = useRef<HTMLInputElement>(null);
  const screenSaverInputRef = useRef<HTMLInputElement>(null);
  const [storeLogoError, setStoreLogoError] = useState<string | null>(null);
  const [screenSaverImageBusy, setScreenSaverImageBusy] = useState(false);
  const [screenSaverError, setScreenSaverError] = useState<string | null>(null);

  const handleAddScreenSaverImages = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const selectedFiles: File[] = input.files ? Array.from(input.files) : [];
    input.value = '';
    setScreenSaverError(null);
    if (selectedFiles.length === 0) return;

    const existingCount = (form.customerDisplayScreenSaverImages || []).length;
    if (existingCount >= MAX_SCREEN_SAVER_IMAGES) {
      setScreenSaverError(
        isRtl
          ? `الحد الأقصى لصور شاشة التوقف هو ${MAX_SCREEN_SAVER_IMAGES} صورة.`
          : `You can add up to ${MAX_SCREEN_SAVER_IMAGES} screen saver images.`
      );
      return;
    }

    const filesToProcess = selectedFiles.slice(0, MAX_SCREEN_SAVER_IMAGES - existingCount);
    setScreenSaverImageBusy(true);
    try {
      const newSlides: ScreenSaverImageItem[] = [];
      for (let i = 0; i < filesToProcess.length; i += 1) {
        const file = filesToProcess[i];
        if (!SCREEN_SAVER_MIME_TYPES.has(file.type)) {
          throw new Error(
            isRtl
              ? `الملف "${file.name}" غير مدعوم. اختر PNG أو JPEG أو WebP أو GIF.`
              : `"${file.name}" is not supported. Choose PNG, JPEG, WebP, or GIF images.`
          );
        }
        if (file.size > MAX_SCREEN_SAVER_FILE_SIZE) {
          throw new Error(
            isRtl
              ? `حجم الصورة "${file.name}" يتجاوز 10 ميجابايت.`
              : `"${file.name}" exceeds the 10 MB file size limit.`
          );
        }
        const dataUrl = await prepareScreenSaverImageDataUrl(file);
        const defaultTransitionOption =
          SCREEN_SAVER_TRANSITION_OPTIONS[
            (existingCount + i) % Math.min(4, SCREEN_SAVER_TRANSITION_OPTIONS.length)
          ];
        newSlides.push({
          id: `ss-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${i}`,
          imageDataUrl: dataUrl,
          name: file.name,
          transition: defaultTransitionOption?.value || 'fade',
        });
      }

      setForm((current) => ({
        ...current,
        customerDisplayScreenSaverImages: [
          ...(current.customerDisplayScreenSaverImages || []),
          ...newSlides,
        ],
      }));
    } catch (err) {
      setScreenSaverError(
        err instanceof Error ? err.message : 'Could not load one or more selected images.'
      );
    } finally {
      setScreenSaverImageBusy(false);
    }
  };

  const handleUpdateScreenSaverSlideTransition = (
    slideId: string,
    transition: ScreenSaverTransitionEffect
  ) => {
    setForm((current) => ({
      ...current,
      customerDisplayScreenSaverImages: (current.customerDisplayScreenSaverImages || []).map(
        (slide) => (slide.id === slideId ? { ...slide, transition } : slide)
      ),
    }));
  };

  const handleApplyTransitionToAllSlides = (transition: ScreenSaverTransitionEffect) => {
    setForm((current) => ({
      ...current,
      customerDisplayScreenSaverImages: (current.customerDisplayScreenSaverImages || []).map(
        (slide) => ({ ...slide, transition })
      ),
    }));
  };

  const handleMoveScreenSaverSlide = (index: number, direction: -1 | 1) => {
    setForm((current) => {
      const list = [...(current.customerDisplayScreenSaverImages || [])];
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= list.length) return current;
      const [moved] = list.splice(index, 1);
      list.splice(nextIndex, 0, moved);
      return {
        ...current,
        customerDisplayScreenSaverImages: list,
      };
    });
  };

  const handleRemoveScreenSaverSlide = (slideId: string) => {
    setForm((current) => ({
      ...current,
      customerDisplayScreenSaverImages: (current.customerDisplayScreenSaverImages || []).filter(
        (slide) => slide.id !== slideId
      ),
    }));
  };

  const handleClearScreenSaverSlides = () => {
    setForm((current) => ({
      ...current,
      customerDisplayScreenSaverImages: [],
    }));
  };

  useEffect(() => {
    setSelectedScreenMode(appScreenMode);
  }, [appScreenMode]);

  const handleStoreLogoChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    setStoreLogoError(null);
    if (!file) return;
    if (!STORE_LOGO_MIME_TYPES.has(file.type)) {
      setStoreLogoError(isRtl
        ? 'اختر صورة بصيغة PNG أو JPEG أو WebP.'
        : 'Choose a PNG, JPEG, or WebP image.');
      return;
    }
    if (file.size > MAX_STORE_LOGO_FILE_SIZE) {
      setStoreLogoError(isRtl
        ? 'يجب ألا يتجاوز حجم الشعار 1 ميجابايت.'
        : 'The logo must be 1 MB or smaller.');
      return;
    }

    try {
      const dataUrl = await readImageDataUrl(file);
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('The selected file is not a valid image.'));
        image.src = dataUrl;
      });
      if (
        image.naturalWidth > 4096 ||
        image.naturalHeight > 4096 ||
        image.naturalWidth * image.naturalHeight > 16_000_000
      ) {
        throw new Error('Choose a logo image no larger than 4096 × 4096 pixels.');
      }
      setForm((current) => ({ ...current, storeLogoDataUrl: dataUrl }));
    } catch (error) {
      setStoreLogoError(error instanceof Error ? error.message : 'The selected logo could not be loaded.');
    }
  };

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.getBackupConfiguration) return;
    let active = true;
    void api.getBackupConfiguration()
      .then((configuration) => {
        if (!active) return;
        setBackupDirectory(configuration.directory);
        setBackupMode(configuration.mode);
        setScheduledBackupTime(configuration.scheduledTime);
      })
      .catch((error: unknown) => {
        if (active) {
          setBackupActionError(error instanceof Error ? error.message : 'Could not load backup folder.');
        }
      });
    if (api.getGoogleDriveStatus) {
      void api.getGoogleDriveStatus()
        .then((status) => {
          if (!active) return;
          setGoogleDriveStatus(status);
          setGoogleDriveClientId(status.clientId);
        })
        .catch((error: unknown) => {
          if (active) {
            setGoogleDriveError(error instanceof Error ? error.message : 'Could not load Google Drive status.');
          }
        });
    }
    return () => {
      active = false;
    };
  }, []);

  const handleChooseBackupDirectory = async () => {
    const api = window.electronAPI;
    if (!api?.chooseBackupDirectory) return;
    setBackupActionBusy(true);
    setBackupActionError(null);
    setBackupActionNotice(null);
    try {
      const directory = await api.chooseBackupDirectory();
      if (directory) {
        setBackupDirectory(directory);
        setBackupActionNotice(isRtl ? 'تم تحديث مجلد النسخ الاحتياطي.' : 'Backup folder updated.');
      }
    } catch (error) {
      setBackupActionError(error instanceof Error ? error.message : 'Could not choose a backup folder.');
    } finally {
      setBackupActionBusy(false);
    }
  };

  const handleCreateBackup = async () => {
    const api = window.electronAPI;
    if (!api?.createDatabaseBackup) return;
    setBackupActionBusy(true);
    setBackupActionError(null);
    setBackupActionNotice(null);
    try {
      const { filePath, googleDriveUploaded } = await api.createDatabaseBackup();
      setBackupActionNotice(
        isRtl
          ? `تم حفظ النسخة الاحتياطية${googleDriveUploaded ? ' ورفعها إلى Google Drive' : ''}: ${filePath}`
          : `Backup saved to ${filePath}${googleDriveUploaded ? ' and uploaded to Google Drive' : ''}.`
      );
    } catch (error) {
      setBackupActionError(error instanceof Error ? error.message : 'Could not create the backup.');
    } finally {
      setBackupActionBusy(false);
    }
  };

  const handleSaveBackupConfiguration = async () => {
    const api = window.electronAPI;
    if (!api?.setBackupConfiguration) return;
    setBackupSettingsBusy(true);
    setBackupActionError(null);
    setBackupActionNotice(null);
    try {
      const configuration = await api.setBackupConfiguration({
        mode: backupMode,
        scheduledTime: scheduledBackupTime,
      });
      setBackupDirectory(configuration.directory);
      setBackupMode(configuration.mode);
      setScheduledBackupTime(configuration.scheduledTime);
      setBackupActionNotice(isRtl ? 'تم حفظ إعدادات النسخ الاحتياطي.' : 'Backup settings saved.');
    } catch (error) {
      setBackupActionError(error instanceof Error ? error.message : 'Could not save backup settings.');
    } finally {
      setBackupSettingsBusy(false);
    }
  };

  const handleConnectGoogleDrive = async () => {
    const api = window.electronAPI;
    if (!api?.connectGoogleDrive) return;
    setGoogleDriveBusy(true);
    setGoogleDriveError(null);
    setGoogleDriveNotice(null);
    try {
      const status = await api.connectGoogleDrive(googleDriveClientId);
      setGoogleDriveStatus(status);
      setGoogleDriveClientId(status.clientId);
      setGoogleDriveNotice(
        isRtl
          ? 'تم ربط Google Drive. ستُرفع إليه نسخة إضافية عند إنشاء النسخ الاحتياطية.'
          : 'Google Drive connected. Backups will also be uploaded there.'
      );
    } catch (error) {
      setGoogleDriveError(error instanceof Error ? error.message : 'Could not connect Google Drive.');
    } finally {
      setGoogleDriveBusy(false);
    }
  };

  const handleDisconnectGoogleDrive = async () => {
    const api = window.electronAPI;
    if (!api?.disconnectGoogleDrive) return;
    setGoogleDriveBusy(true);
    setGoogleDriveError(null);
    setGoogleDriveNotice(null);
    try {
      const status = await api.disconnectGoogleDrive();
      setGoogleDriveStatus(status);
      setGoogleDriveClientId(status.clientId);
      setGoogleDriveNotice(isRtl ? 'تم فصل Google Drive.' : 'Google Drive disconnected.');
    } catch (error) {
      setGoogleDriveError(error instanceof Error ? error.message : 'Could not disconnect Google Drive.');
    } finally {
      setGoogleDriveBusy(false);
    }
  };

  const handleCheckForUpdates = async () => {
    const api = window.electronAPI;
    if (!api?.checkForUpdates) return;
    setUpdateActionError(null);
    setUpdateStatus({ state: 'checking' });
    try {
      await api.checkForUpdates();
    } catch (error) {
      setUpdateActionError((error as Error).message || 'Could not check for updates.');
    }
  };

  const handleDownloadUpdate = async () => {
    const api = window.electronAPI;
    if (!api?.downloadUpdate) return;
    setUpdateActionError(null);
    try {
      await api.downloadUpdate();
    } catch (error) {
      setUpdateActionError((error as Error).message || 'Could not download the update.');
    }
  };

  const handleInstallUpdate = async () => {
    const api = window.electronAPI;
    if (!api?.installUpdate) return;
    setUpdateActionError(null);
    try {
      await api.installUpdate();
    } catch (error) {
      setUpdateActionError((error as Error).message || 'Could not install the update.');
    }
  };

  const handleSetDefaultScreenMode = async (mode: AppScreenMode) => {
    const api = window.electronAPI;
    setScreenModeActionBusy(true);
    setScreenModeActionError(null);
    setScreenModeApplied(false);
    onAppScreenModeChange(mode);
    try {
      if (api?.setDefaultScreenMode) {
        await api.setDefaultScreenMode(mode);
      } else {
        window.localStorage.setItem(APP_SCREEN_MODE_STORAGE_KEY, mode);
      }
      setScreenModeApplied(true);
    } catch (error) {
      setScreenModeApplied(false);
      setScreenModeActionError(
        error instanceof Error ? error.message : 'Could not save the default screen mode.'
      );
    } finally {
      setScreenModeActionBusy(false);
    }
  };

  const handleToggleCustomerDisplayEnabled = async () => {
    const api = window.electronAPI;
    customerDisplayInfoRequestId.current += 1;
    const nextEnabled = !customerDisplayEnabled;
    setCustomerDisplayBusy(true);
    setCustomerDisplayError(null);
    try {
      if (api?.setCustomerDisplayEnabled) {
        const info = await api.setCustomerDisplayEnabled(nextEnabled);
        setCustomerDisplayEnabled(info.enabled);
        setCustomerDisplayOpen(info.isOpen);
        setCustomerDisplayInfo(info);
      } else if (api?.setCustomerDisplayOpen) {
        const open = await api.setCustomerDisplayOpen(nextEnabled);
        setCustomerDisplayEnabled(nextEnabled);
        setCustomerDisplayOpen(open);
        if (api.getCustomerDisplayInfo) {
          const info = await api.getCustomerDisplayInfo().catch(() => null);
          if (info) setCustomerDisplayInfo(info);
        }
      } else if (nextEnabled) {
        const displayUrl = new URL(window.location.href);
        displayUrl.searchParams.set('customerDisplay', '1');
        const currentWindow = browserCustomerDisplayWindow;
        const displayWindow =
          currentWindow && !currentWindow.closed
            ? currentWindow
            : window.open(displayUrl.toString(), 'aptpos-customer-display');
        if (!displayWindow) {
          throw new Error('Allow pop-ups to open the customer display.');
        }
        window.localStorage.setItem(BROWSER_CUSTOMER_DISPLAY_ENABLED_KEY, 'true');
        browserCustomerDisplayWindow = displayWindow;
        setCustomerDisplayEnabled(true);
        setCustomerDisplayOpen(true);
      } else {
        window.localStorage.setItem(BROWSER_CUSTOMER_DISPLAY_ENABLED_KEY, 'false');
        const displayWindow =
          browserCustomerDisplayWindow && !browserCustomerDisplayWindow.closed
            ? browserCustomerDisplayWindow
            : window.open('', 'aptpos-customer-display');
        if (displayWindow && !displayWindow.closed) displayWindow.close();
        browserCustomerDisplayWindow = null;
        setCustomerDisplayEnabled(false);
        setCustomerDisplayOpen(false);
      }
    } catch (error) {
      setCustomerDisplayError(
        error instanceof Error ? error.message : 'Could not change customer display state.'
      );
    } finally {
      setCustomerDisplayBusy(false);
    }
  };

  const handleToggleCustomerDisplayPreview = async () => {
    const api = window.electronAPI;
    if (!api) return;
    setCustomerDisplayBusy(true);
    setCustomerDisplayError(null);
    try {
      const nextOpen = !customerDisplayOpen;
      const open = api.setCustomerDisplayPreviewOpen
        ? await api.setCustomerDisplayPreviewOpen(nextOpen)
        : await api.setCustomerDisplayOpen(nextOpen);
      setCustomerDisplayOpen(open);
      if (api.getCustomerDisplayInfo) {
        const info = await api.getCustomerDisplayInfo().catch(() => null);
        if (info) {
          setCustomerDisplayInfo(info);
          if (typeof info.enabled === 'boolean') setCustomerDisplayEnabled(info.enabled);
        }
      }
    } catch (error) {
      setCustomerDisplayError(
        error instanceof Error ? error.message : 'Could not change customer display preview state.'
      );
    } finally {
      setCustomerDisplayBusy(false);
    }
  };

  // User Management State
  const [usersList, setUsersList] = useState<UserAccount[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [userFormData, setUserFormData] = useState<{
    username: string;
    password: string;
    role: 'admin' | 'cashier' | 'custom';
    displayName: string;
    permissions: string[];
  }>({
    username: '',
    password: '',
    role: 'cashier',
    displayName: '',
    permissions: ['register', 'sales', 'reports'],
  });
  const [userFormSaving, setUserFormSaving] = useState(false);
  const [userFormError, setUserFormError] = useState<string | null>(null);
  const [userActionSuccess, setUserActionSuccess] = useState<string | null>(null);

  const fetchUsers = async () => {
    setUsersLoading(true);
    try {
      const res = await fetch('/api/users');
      if (res.ok) {
        const data = await res.json();
        setUsersList(data);
      }
    } catch (err) {
      console.error('Failed to load users:', err);
    } finally {
      setUsersLoading(false);
    }
  };

  const [zatcaPhase2Active, setZatcaPhase2Active] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void fetch('/api/zatca/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { hasProductionCsid?: boolean } | null) => {
        if (active && data) setZatcaPhase2Active(Boolean(data.hasProductionCsid));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const canManageUsers = isAppAdmin || isAdmin;

  useEffect(() => {
    if (canManageUsers) void fetchUsers();
  }, [canManageUsers]);

  useEffect(() => {
    if (!canManageUsers && activeSettingsSection === 'users') {
      onActiveSectionChange('general');
    }
  }, [activeSettingsSection, canManageUsers, onActiveSectionChange]);

  useEffect(() => {
    if (appScreenMode !== 'rpos' && activeSettingsSection === 'rpos') {
      onActiveSectionChange('general');
    }
  }, [activeSettingsSection, appScreenMode, onActiveSectionChange]);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.getUpdateStatus || !api.onUpdateStatus) return;

    let active = true;
    const unsubscribe = api.onUpdateStatus((status) => {
      if (active) setUpdateStatus(status);
    });
    void api.getUpdateStatus()
      .then((status) => {
        if (active) setUpdateStatus(status);
      })
      .catch((error: unknown) => {
        if (active) {
          setUpdateActionError((error as Error).message || 'Could not load update status.');
        }
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleOpenAddUser = () => {
    setEditingUser(null);
    setUserFormData({
      username: '',
      password: '',
      role: 'cashier',
      displayName: '',
      permissions: getDefaultCashierPermissions(),
    });
    setUserFormError(null);
    setUserModalOpen(true);
  };

  const handleOpenEditUser = (user: UserAccount) => {
    if (user.username.toLowerCase() === 'aptadmin') return;
    setEditingUser(user);
    setUserFormData({
      username: user.username,
      password: '', // Leave blank to keep existing password
      role: user.role,
      displayName: user.displayName,
      permissions:
        user.role === 'admin'
          ? getFullAdminPermissions()
          : normalizeToGranularPermissions(user.permissions),
    });
    setUserFormError(null);
    setUserModalOpen(true);
  };

  const handleDeleteUser = async (userId: number, username: string) => {
    if (username.toLowerCase() === 'aptadmin') {
      alert('The primary company admin account cannot be deleted.');
      return;
    }
    if (!window.confirm(`Are you sure you want to delete user account "${username}"?`)) {
      return;
    }
    try {
      const res = await fetch(`/api/users/${userId}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = await res.json();
        alert(err.error || 'Failed to delete user');
        return;
      }
      setUserActionSuccess(`User "${username}" was removed.`);
      setTimeout(() => setUserActionSuccess(null), 3000);
      await fetchUsers();
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingUser?.username.toLowerCase() === 'aptadmin') {
      setUserFormError('The primary company admin account cannot be edited.');
      return;
    }
    setUserFormSaving(true);
    setUserFormError(null);
    try {
      if (!userFormData.username.trim()) {
        throw new Error('Username is required.');
      }
      if (!editingUser && !userFormData.password.trim()) {
        throw new Error('Password is required for new accounts.');
      }

      const effectivePerms = userFormData.role === 'admin'
        ? getFullAdminPermissions()
        : syncLegacyPermissionTokens(userFormData.permissions.filter((p) => p.includes(':')));

      if (editingUser) {
        const payload: any = {
          username: userFormData.username.trim(),
          role: userFormData.role,
          displayName: userFormData.displayName.trim() || userFormData.username.trim(),
          permissions: effectivePerms,
        };
        if (userFormData.password.trim()) {
          payload.password = userFormData.password.trim();
        }
        const res = await fetch(`/api/users/${editingUser.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || 'Failed to update user');
        }
      } else {
        const payload = {
          username: userFormData.username.trim(),
          password: userFormData.password.trim(),
          role: userFormData.role,
          displayName: userFormData.displayName.trim() || userFormData.username.trim(),
          permissions: effectivePerms,
        };
        const res = await fetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || 'Failed to create user');
        }
      }

      setUserModalOpen(false);
      setEditingUser(null);
      setUserActionSuccess(editingUser ? 'User credentials updated successfully!' : 'New user created successfully!');
      setTimeout(() => setUserActionSuccess(null), 3500);
      await fetchUsers();
    } catch (err: any) {
      setUserFormError(err.message || 'An error occurred.');
    } finally {
      setUserFormSaving(false);
    }
  };

  // Synchronize form when external settings update
  useEffect(() => {
    const updatedSettings = normalizeCardDimensionSettings(settings);
    setForm(updatedSettings);
    setCardDimensionInputs(getCardDimensionInputs(updatedSettings));
  }, [settings]);

  const updateCardDimensionInput = (field: CardDimensionField, value: string) => {
    setCardDimensionInputs((current) => ({ ...current, [field]: value }));
    const parsedValue = Number(value);
    if (value.trim() && Number.isFinite(parsedValue) && parsedValue > 0) {
      setForm((current) => ({ ...current, [field]: parsedValue }));
    }
  };

  const normalizeCardDimensionInput = (field: CardDimensionField) => {
    const parsedValue = Number(cardDimensionInputs[field]);
    const value = Number.isFinite(parsedValue) && parsedValue > 0
      ? parsedValue
      : CARD_DIMENSION_DEFAULTS[field];
    setCardDimensionInputs((current) => ({ ...current, [field]: String(value) }));
    setForm((current) => ({ ...current, [field]: value }));
  };

  useEffect(() => {
    setPolicyVersion(settings.appVersion || 'Standard');
  }, [settings.appVersion]);

  useEffect(() => {
    if (activeSettingsSection !== 'updates' || updateSettingsPanel !== 'version') {
      setVersionPoliciesLoaded(false);
      return;
    }

    let active = true;
    setVersionPolicyLoading(true);
    setVersionPoliciesLoaded(false);
    setVersionPolicyError(null);
    void onLoadVersionComponentPolicies()
      .then((policies) => {
        if (!active) return;
        setVersionPolicies(policies);
        setVersionPoliciesLoaded(true);
      })
      .catch((error: unknown) => {
        if (active) {
          setVersionPolicyError(
            error instanceof Error ? error.message : 'Could not load Firebase version policies.'
          );
        }
      })
      .finally(() => {
        if (active) setVersionPolicyLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    activeSettingsSection,
    updateSettingsPanel,
    settings.registeredSystem,
    onLoadVersionComponentPolicies,
    versionPolicyLoadAttempt,
  ]);

  useLayoutEffect(() => {
    settingsViewRef.current?.querySelectorAll<HTMLElement>('.settings-content-scroll').forEach((pane) => {
      pane.scrollTop = 0;
    });
  }, [activeSettingsSection, updateSettingsPanel]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    setSettingsSaveError(null);
    try {
      const settingsToSave = { ...form };
      delete settingsToSave.versionComponentPolicies;
      if (activeSettingsSection !== 'voucher-numbers') {
        delete settingsToSave.voucherNumbering;
      }
      await onSaveSettings(settingsToSave);
      setSavedNotice(true);
      if (activeSettingsSection === 'business') {
        setIsBusinessEditing(false);
        businessEditSnapshotRef.current = null;
      }
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (error) {
      setSettingsSaveError(
        error instanceof Error ? error.message : 'Could not save version component policies.'
      );
    } finally {
      setSaving(false);
    }
  };

  const cancelBusinessEdit = () => {
    if (businessEditSnapshotRef.current) {
      setForm(businessEditSnapshotRef.current);
    }
    businessEditSnapshotRef.current = null;
    setIsBusinessEditing(false);
    setSettingsSaveError(null);
    setStoreLogoError(null);
  };

  const handleVersionActivation = async (event: React.FormEvent) => {
    event.preventDefault();
    setVersionActivationBusy(true);
    setVersionActivationError(null);
    try {
      const appVersion = policyVersion || 'Standard';
      await onActivateVersion({ appVersion, password: versionAdminPassword });
      setVersionActivationOpen(false);
      setVersionAdminPassword('');
      setVersionActivationNotice(true);
      setTimeout(() => setVersionActivationNotice(false), 3500);
    } catch (error) {
      setVersionActivationError(
        error instanceof Error ? error.message : 'Could not activate the selected version.'
      );
    } finally {
      setVersionActivationBusy(false);
    }
  };

  const handleRegistrationKeyActivation = async () => {
    setRegistrationKeyBusy(true);
    setRegistrationKeyError(null);
    setRegistrationKeySuccess(null);
    try {
      const result = await onActivateRegistrationKey(registrationKey.trim());
      setRegistrationKey('');
      setRegistrationKeySuccess(
        `Registered as ${result.appVersion}. Other local login accounts were removed, the primary aptadmin account was kept, and "${result.username}" is ready. Sign out and use the license account to continue.`
      );
    } catch (error) {
      setRegistrationKeyError(
        error instanceof Error ? error.message : 'Could not activate this registration key.'
      );
    } finally {
      setRegistrationKeyBusy(false);
    }
  };

  useEffect(() => {
    if (activeSettingsSection !== 'registration' || !canRegisterSystem || systemCode) {
      return;
    }
    let active = true;
    setLoadingSystemCode(true);
    setSystemCodeError(null);
    fetch('/api/registration/system-code')
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        const code = typeof data?.systemCode === 'string' ? data.systemCode : '';
        if (!response.ok || !code) {
          throw new Error(
            typeof data?.error === 'string'
              ? data.error
              : (isRtl ? 'تعذر تحميل رمز النظام.' : "Could not load this installation's system code.")
          );
        }
        if (active) setSystemCode(code);
      })
      .catch((error: unknown) => {
        if (active) {
          setSystemCodeError(
            error instanceof Error ? error.message : (isRtl ? 'تعذر تحميل رمز النظام.' : 'Could not load the system code.')
          );
        }
      })
      .finally(() => {
        if (active) setLoadingSystemCode(false);
      });

    return () => {
      active = false;
    };
  }, [activeSettingsSection, canRegisterSystem, isRtl, systemCode]);

  const handleCopySystemCode = async () => {
    if (!systemCode) return;
    try {
      await navigator.clipboard.writeText(systemCode);
      setSystemCodeCopied(true);
      setTimeout(() => setSystemCodeCopied(false), 2000);
    } catch {
      setSystemCodeCopied(false);
    }
  };

  const paymentMethods = getPaymentMethods(form.paymentMethods);

  const isBuiltInPaymentMethod = (method: string) =>
    BUILT_IN_PAYMENT_METHODS.some((builtInMethod) => builtInMethod.toLowerCase() === method.toLowerCase());

  const handleSavePaymentMethod = () => {
    const name = newPaymentMethod.trim();
    if (!name) {
      setPaymentMethodError(isRtl ? 'أدخل اسم طريقة الدفع.' : 'Enter a payment method name.');
      return;
    }
    if (paymentMethods.some((method) =>
      method.toLowerCase() !== editingPaymentMethod?.toLowerCase() &&
      method.toLowerCase() === name.toLowerCase()
    )) {
      setPaymentMethodError(isRtl ? 'طريقة الدفع موجودة بالفعل.' : 'That payment method already exists.');
      return;
    }

    setForm((current) => ({
      ...current,
      paymentMethods: editingPaymentMethod
        ? getPaymentMethods(current.paymentMethods).map((method) =>
          method === editingPaymentMethod ? name : method
        )
        : [...getPaymentMethods(current.paymentMethods), name],
    }));
    setNewPaymentMethod('');
    setEditingPaymentMethod(null);
    setPaymentMethodError(null);
  };

  const handleEditPaymentMethod = (method: string) => {
    if (isBuiltInPaymentMethod(method)) return;
    setEditingPaymentMethod(method);
    setNewPaymentMethod(method);
    setPaymentMethodError(null);
  };

  const handleDeletePaymentMethod = (method: string) => {
    if (isBuiltInPaymentMethod(method)) return;
    setForm((current) => ({
      ...current,
      paymentMethods: getPaymentMethods(current.paymentMethods).filter((configuredMethod) => configuredMethod !== method),
    }));
    if (editingPaymentMethod === method) {
      setEditingPaymentMethod(null);
      setNewPaymentMethod('');
    }
    setPaymentMethodError(null);
  };

  const handleCancelPaymentMethodEdit = () => {
    setEditingPaymentMethod(null);
    setNewPaymentMethod('');
    setPaymentMethodError(null);
  };

  const handleConfirmReset = async () => {
    if (!onResetDatabase) return;
    if (!resetAdminPassword.trim()) {
      setResetError(
        isRtl
          ? 'أدخل كلمة مرور مسؤول التطبيق لإعادة ضبط قاعدة البيانات.'
          : 'Enter the app admin password to reset the database.'
      );
      return;
    }
    setIsResetting(true);
    setResetError(null);
    try {
      await onResetDatabase(resetAdminPassword, resetMode);
      setShowResetModal(false);
      setResetAdminPassword('');
      setResetSuccessMessage(
        resetMode === 'products_and_vouchers'
          ? isRtl
            ? 'تم مسح المنتجات والسندات بنجاح مع الاحتفاظ ببيانات النشاط التجاري والإعدادات.'
            : 'Products and vouchers have been cleared. Your business details and settings were preserved.'
          : isRtl
            ? 'تمت إعادة ضبط قاعدة البيانات واستعادة البيانات الافتراضية بنجاح!'
            : 'Database has been reset and seed catalog successfully restored!'
      );
      setTimeout(() => setResetSuccessMessage(null), 5000);
    } catch (error) {
      setResetError(`Database reset failed: ${(error as Error).message}`);
    } finally {
      setIsResetting(false);
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onRestoreDatabase) return;
    setIsRestoring(true);
    setRestoreNotice(null);
    try {
      const buffer = await file.arrayBuffer();
      await onRestoreDatabase(buffer);
      setRestoreNotice('Database successfully restored from backup.');
      setTimeout(() => setRestoreNotice(null), 5000);
    } catch (err) {
      setRestoreNotice(`Restore failed: ${(err as Error).message}`);
    } finally {
      setIsRestoring(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const renderUpdatePanelTabs = () => (
    <div
      className="flex flex-wrap gap-2"
      role="tablist"
      aria-label={isRtl ? 'إعدادات التحديث والإصدار' : 'Update and version settings'}
    >
      {([
        { id: 'software', label: isRtl ? 'تحديثات البرنامج' : 'Software Updates' },
        { id: 'version', label: isRtl ? 'إصدار التطبيق' : 'App Version' },
      ] as const)
        .filter((panel) => isAppAdmin || panel.id !== 'version')
        .map((panel) => (
          <button
            key={panel.id}
            type="button"
            role="tab"
            aria-selected={updateSettingsPanel === panel.id}
            onClick={() => setUpdateSettingsPanel(panel.id)}
            className={`rounded-md border px-3 py-2 text-xs font-semibold ${
              updateSettingsPanel === panel.id
                ? 'border-blue-700 bg-blue-50 text-blue-800'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {panel.label}
          </button>
        ))}
    </div>
  );

  const [settingsNavSearch, setSettingsNavSearch] = useState('');
  const settingsGroups = getSettingsGroups(t, appScreenMode)
    .map((group) => ({
      ...group,
      sections: group.sections.filter((section) => isAppAdmin || isAdmin || section.id !== 'users'),
    }))
    .filter((group) => group.sections.length > 0);
  const activeSettingsGroupId =
    settingsGroups.find((group) =>
      group.sections.some((section) => section.id === activeSettingsSection)
    )?.id ?? 'general';
  const activeSectionMeta = settingsGroups
    .flatMap((group) => group.sections)
    .find((section) => section.id === activeSettingsSection);
  const [expandedSettingsGroups, setExpandedSettingsGroups] = useState<Record<string, boolean>>({
    [activeSettingsGroupId]: true,
  });

  useEffect(() => {
    setExpandedSettingsGroups({ [activeSettingsGroupId]: true });
  }, [activeSettingsGroupId]);

  const toggleSettingsGroup = (groupId: string) => {
    const willExpand = !expandedSettingsGroups[groupId];
    setExpandedSettingsGroups(willExpand ? { [groupId]: true } : {});
  };

  return (
    <div
      ref={settingsViewRef}
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`settings-view flex min-h-0 flex-1 overflow-clip ${
        showSectionNavigation ? 'flex-col lg:flex-row' : 'flex-col'
      }`}
    >
      {printDocumentOnly && (
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5">
          <h2 id="sales-invoice-print-settings-title" className="text-sm font-bold text-slate-900">
            {isRtl ? 'إعدادات طباعة فاتورة المبيعات' : 'Sales Invoice Print Settings'}
          </h2>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="submit"
              form="settings-form"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving
                ? (isRtl ? 'جارٍ الحفظ…' : 'Saving…')
                : (isRtl ? 'حفظ' : 'Save')}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={isRtl ? 'إغلاق' : 'Close'}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {isRtl ? 'إغلاق' : 'Close'}
            </button>
          </div>
        </header>
      )}
      {showSectionNavigation && (
        <>
          <aside
            aria-label={isRtl ? 'أقسام الإعدادات' : 'Settings directory'}
            className="no-print hidden w-64 shrink-0 flex-col border-e border-slate-200 bg-slate-50/90 lg:flex"
          >
            <div className="space-y-2.5 border-b border-slate-200 px-3.5 py-3">
              <div>
                <h1 className="text-sm font-extrabold tracking-tight text-slate-900">
                  {isRtl ? 'الإعدادات' : 'Settings'}
                </h1>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {isRtl ? 'إعدادات المتجر والنظام' : 'Store & system configuration'}
                </p>
              </div>
              <div className="relative">
                <Search
                  className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 ${
                    isRtl ? 'right-2.5' : 'left-2.5'
                  }`}
                />
                <input
                  type="text"
                  value={settingsNavSearch}
                  onChange={(event) => setSettingsNavSearch(event.target.value)}
                  placeholder={isRtl ? 'ابحث في الإعدادات...' : 'Search settings...'}
                  className={`w-full rounded-lg border border-slate-200 bg-white py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none ${
                    isRtl ? 'pr-8 pl-2.5' : 'pl-8 pr-2.5'
                  }`}
                />
              </div>
            </div>
            <nav className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3" role="tablist">
              {settingsGroups.map((group) => {
                const q = settingsNavSearch.trim().toLowerCase();
                const visibleSections = q
                  ? group.sections.filter(
                      (s) =>
                        s.label.toLowerCase().includes(q) ||
                        s.labelAr.toLowerCase().includes(q) ||
                        s.description.toLowerCase().includes(q) ||
                        s.descriptionAr.toLowerCase().includes(q)
                    )
                  : group.sections;
                if (visibleSections.length === 0) return null;
                const isExpanded = q ? true : Boolean(expandedSettingsGroups[group.id]);
                const isSingleSection = group.sections.length === 1;
                const hasActive = group.id === activeSettingsGroupId;
                const GroupIcon = group.icon;
                return (
                  <div key={group.id} className="rounded-xl border border-transparent">
                    <button
                      type="button"
                      role={isSingleSection ? 'tab' : undefined}
                      aria-selected={isSingleSection ? hasActive : undefined}
                      onClick={() =>
                        isSingleSection
                          ? onActiveSectionChange(group.sections[0].id)
                          : toggleSettingsGroup(group.id)
                      }
                      aria-expanded={isSingleSection ? undefined : isExpanded}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-bold transition-colors ${
                        hasActive
                          ? 'bg-blue-50/90 text-blue-900'
                          : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                            hasActive
                              ? 'bg-blue-700 text-white'
                              : 'bg-white text-slate-600 ring-1 ring-slate-200'
                          }`}
                        >
                          <GroupIcon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="truncate">{isRtl ? group.labelAr : group.label}</span>
                      </span>
                      {!isSingleSection && (
                        <ChevronDown
                          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
                            isExpanded ? 'rotate-180 text-slate-600' : ''
                          }`}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                    {isExpanded && !isSingleSection && (
                      <div className="mt-1 ms-3.5 space-y-0.5 border-s border-slate-200 ps-2.5 pb-1">
                        {visibleSections.map((section) => {
                          const SectionIcon = section.icon;
                          const active = activeSettingsSection === section.id;
                          return (
                            <button
                              key={section.id}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              onClick={() => onActiveSectionChange(section.id)}
                              className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-start transition ${
                                active
                                  ? 'border border-blue-200 bg-white text-blue-700 shadow-xs'
                                  : 'border border-transparent text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                              }`}
                            >
                              <SectionIcon
                                className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                  active ? 'text-blue-700' : 'text-slate-400'
                                }`}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-xs font-semibold">
                                  {isRtl ? section.labelAr : section.label}
                                </span>
                                <span className="block truncate text-[10px] text-slate-500">
                                  {isRtl ? section.descriptionAr : section.description}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          </aside>

          {/* Mobile / Tablet Compact Groupwise Selector */}
          <nav
            aria-label="Settings sections"
            role="tablist"
            className="no-print space-y-1.5 border-b border-slate-200 bg-slate-50 px-3 py-2 lg:hidden"
          >
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {settingsGroups.map((group) => {
                const isExpanded = Boolean(expandedSettingsGroups[group.id]);
                const isSingleSection = group.sections.length === 1;
                const hasActive = group.id === activeSettingsGroupId;
                const isActive = isSingleSection ? hasActive : isExpanded || hasActive;
                return (
                  <button
                    key={group.id}
                    type="button"
                    role={isSingleSection ? 'tab' : undefined}
                    aria-selected={isSingleSection ? hasActive : undefined}
                    aria-expanded={isSingleSection ? undefined : isExpanded}
                    onClick={() =>
                      isSingleSection
                        ? onActiveSectionChange(group.sections[0].id)
                        : toggleSettingsGroup(group.id)
                    }
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                      isActive
                        ? 'bg-blue-700 text-white shadow-xs'
                        : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>{isRtl ? group.labelAr : group.label}</span>
                    {!isSingleSection && (
                      <ChevronDown
                        className={`h-3 w-3 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
            {settingsGroups.some(
              (group) => group.sections.length > 1 && expandedSettingsGroups[group.id]
            ) && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {settingsGroups
                  .filter(
                    (group) => group.sections.length > 1 && expandedSettingsGroups[group.id]
                  )
                  .flatMap((group) => group.sections)
                  .map((section) => {
                    const SectionIcon = section.icon;
                    const active = activeSettingsSection === section.id;
                    return (
                      <button
                        key={section.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => onActiveSectionChange(section.id)}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                          active
                            ? 'bg-white text-blue-700 shadow-xs ring-1 ring-blue-200'
                            : 'text-slate-600 hover:bg-slate-200/60'
                        }`}
                      >
                        <SectionIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>{isRtl ? section.labelAr : section.label}</span>
                      </button>
                    );
                  })}
              </div>
            )}
          </nav>
        </>
      )}

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div className={`settings-content-scroll min-w-0 min-h-0 overflow-y-auto ${
        activeSettingsSection === 'updates' && updateSettingsPanel === 'software' ? 'hidden' : 'flex-1'
      }`}>
        <div
          className={`settings-content-inner ${
            printDocumentOnly
              ? 'flex min-h-full flex-col p-3 space-y-2'
              : activeSettingsSection === 'general'
                ? 'p-4 sm:p-6 space-y-0'
                : 'p-4 sm:p-6 space-y-4'
          } ${activeSettingsSection === 'general' ? 'settings-general-page' : ''} max-w-5xl mx-auto`}
          style={printDocumentOnly ? { paddingBottom: '0.75rem' } : undefined}
        >
          {activeSettingsSection === 'updates' && updateSettingsPanel === 'version' && renderUpdatePanelTabs()}
          {!printDocumentOnly &&
            activeSectionMeta &&
            activeSettingsSection !== 'general' &&
            activeSettingsSection !== 'business' && (
            <header className="flex items-center gap-3 border-b border-slate-200/80 pb-4">
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                  (SETTINGS_GROUP_ACCENTS[activeSettingsGroupId] ?? DEFAULT_SETTINGS_ACCENT).chip
                }`}
              >
                <activeSectionMeta.icon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h1 className="truncate text-lg font-extrabold tracking-tight text-slate-900">
                  {isRtl ? activeSectionMeta.labelAr : activeSectionMeta.label}
                </h1>
                <p className="truncate text-xs text-slate-500">
                  {isRtl ? activeSectionMeta.descriptionAr : activeSectionMeta.description}
                </p>
              </div>
            </header>
          )}
          {activeSettingsSection === 'general' && (
            <section className="settings-item-list settings-item-row settings-input-row">
              <div className="settings-item-copy">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  {theme === 'dark' ? <Moon className="h-4 w-4" /> : theme === 'medium' ? <Monitor className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
                  {isRtl ? 'المظهر' : 'Appearance'}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {isRtl ? 'اختر مظهراً فاتحاً أو متوسطاً أو داكناً للتطبيق.' : 'Choose a light, medium, or dark appearance for the app.'}
                </p>
              </div>
              <select
                value={theme}
                aria-label={isRtl ? 'المظهر' : 'Theme'}
                onChange={(event) => {
                  if (
                    event.target.value === 'light' ||
                    event.target.value === 'medium' ||
                    event.target.value === 'dark'
                  ) {
                    onThemeChange(event.target.value);
                  }
                }}
                className="settings-item-control rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="light">{isRtl ? 'فاتح' : 'Light'}</option>
                <option value="medium">{isRtl ? 'متوسط' : 'Medium'}</option>
                <option value="dark">{isRtl ? 'داكن' : 'Dark'}</option>
              </select>
            </section>
          )}

          {activeSettingsSection === 'general' && (
              <section className="settings-item-list settings-item-row settings-input-row">
                <div className="settings-item-copy">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Monitor className="h-4 w-4" />
                    {isRtl ? 'وضع شاشة المبيعات' : 'Sales Screen Mode'}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {window.electronAPI?.setDefaultScreenMode
                      ? isRtl
                        ? 'عند اختيار الوضع، يتغير رأس التطبيق وشعار شاشة تسجيل الدخول فوراً، ويُحفظ الاختيار لمرات التشغيل القادمة.'
                        : 'Selecting a mode immediately updates the app header, login branding, and app icon, and saves it for future launches.'
                      : isRtl
                        ? 'عند اختيار الوضع، يتغير رأس التطبيق وشعار شاشة تسجيل الدخول فوراً، ويُحفظ الاختيار في هذا المتصفح.'
                        : 'Selecting a mode immediately updates the app header and login branding, and saves it in this browser.'}
                  </p>
                </div>
                <div className="settings-item-control flex flex-col gap-2">
                  <select
                    value={selectedScreenMode}
                    aria-label={isRtl ? 'وضع شاشة المبيعات' : 'Sales Screen Mode'}
                    disabled={screenModeActionBusy}
                    onChange={(event) => {
                      if (
                        event.target.value === 'pos' ||
                        event.target.value === 'rpos' ||
                        event.target.value === 'erp' ||
                        event.target.value === 'flyerp'
                      ) {
                        setSelectedScreenMode(event.target.value);
                        setScreenModeActionError(null);
                        setScreenModeApplied(false);
                        void handleSetDefaultScreenMode(event.target.value);
                      }
                    }}
                    className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:opacity-60"
                  >
                    <option value="erp">aptERP</option>
                    <option value="flyerp">aptFlyERP</option>
                    <option value="pos">aptPOS</option>
                    <option value="rpos">aptRPOS</option>
                  </select>
                  <p className="min-h-4 text-xs" role="status" aria-live="polite">
                    {screenModeActionBusy
                      ? isRtl ? 'جارٍ حفظ الوضع...' : 'Saving selected mode...'
                      : screenModeApplied
                        ? isRtl ? 'تم حفظ الوضع' : 'Mode saved'
                        : ''}
                  </p>
                </div>
                {screenModeActionError && (
                  <p className="settings-item-copy text-xs text-red-700" role="alert">
                    {screenModeActionError}
                  </p>
                )}
              </section>
          )}

          {activeSettingsSection === 'general' && (
            <section className="settings-item-list settings-item-row settings-input-row">
              <div className="settings-item-copy">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Globe className="h-4 w-4" />
                  {t.languageSelect}
                </h2>
              </div>
              <select
                aria-label={t.languageSelect}
                value={language}
                onChange={(event) => {
                  const nextLanguage = event.currentTarget.value === 'ar' ? 'ar' : 'en';
                  setLanguage(nextLanguage);
                  setForm((current) => ({ ...current, appLanguage: nextLanguage }));
                }}
                className="settings-item-control rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="en">{t.english}</option>
                <option value="ar">{t.arabic}</option>
              </select>
            </section>
          )}

          {activeSettingsSection === 'general' && (
            <section className="settings-item-list settings-item-row settings-input-row">
              <div className="settings-item-copy">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <LayoutGrid className="h-4 w-4" />
                  {isRtl ? 'نوع القائمة' : 'Menu Type'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {isRtl
                    ? 'اختر طريقة عرض قائمة التنقل الرئيسية في التطبيق.'
                    : 'Choose how the main navigation menu is displayed.'}
                </p>
              </div>
              <select
                aria-label={isRtl ? 'نوع القائمة' : 'Menu Type'}
                value={form.menuType === 'sidebar-flyerp' ? 'sidebar-flyerp' : 'launcher'}
                onChange={(event) => {
                  const val = event.currentTarget.value;
                  const nextMenuType = val === 'sidebar-flyerp' ? 'sidebar-flyerp' : 'launcher';
                  setForm((current) => ({ ...current, menuType: nextMenuType }));
                }}
                className="settings-item-control rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="launcher">
                  {isRtl ? 'المشغّل (الافتراضي)' : 'Launcher (Current)'}
                </option>
                <option value="sidebar-flyerp">
                  {isRtl ? 'شريط جانبي (مثل flyERP)' : 'Side Bar (Like flyERP)'}
                </option>
              </select>
            </section>
          )}

          {activeSettingsSection === 'general' && (
            <section
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
              aria-label={isRtl ? 'شاشة العميل الثانية' : 'Second customer display'}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="flex gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                    <Monitor className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-bold text-slate-900">
                        {isRtl ? 'شاشة العميل الثانية (Second Customer Display)' : 'Second Customer Display'}
                      </h2>
                      {customerDisplayEnabled && window.electronAPI?.setCustomerDisplayOpen && (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            customerDisplayEnabled && customerDisplayOpen
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : customerDisplayEnabled
                                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${
                              customerDisplayEnabled && customerDisplayOpen
                                ? 'bg-emerald-500 animate-pulse'
                                : customerDisplayEnabled
                                  ? 'bg-blue-500'
                                  : 'bg-slate-400'
                            }`}
                          />
                          {customerDisplayEnabled && customerDisplayOpen
                            ? isRtl
                              ? 'مفتوحة وتعمل'
                              : 'Active & Running'
                            : customerDisplayEnabled
                              ? isRtl
                                ? 'مفعّلة تلقائياً'
                                : 'Turned On (Auto-Start)'
                              : isRtl
                                ? 'متوقفة'
                                : 'Turned Off'}
                        </span>
                      )}
                    </div>

                    {customerDisplayEnabled && (
                      <p className="mt-1 text-xs text-slate-500 max-w-lg leading-relaxed">
                        {isRtl
                          ? 'تعمل تلقائياً على الشاشة الثانية عند فتح aptPOS وتبقى مفعّلة حتى يتم إيقافها يدوياً.'
                          : 'Automatically turns on the second display when opening aptPOS and stays turned on until you manually turn it off.'}
                      </p>
                    )}

                    {customerDisplayEnabled && customerDisplayInfo && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                        {customerDisplayInfo.hasSecondaryDisplay ? (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 border border-emerald-200">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {isRtl
                              ? `تم اكتشاف شاشة ثانية (${customerDisplayInfo.secondaryDisplayResolution || 'متصلة'}) — وضع ملء الشاشة التلقائي جاهز`
                              : `Secondary screen detected (${customerDisplayInfo.secondaryDisplayResolution || 'ready'}) — Auto-fullscreen enabled`}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-sky-50 px-2.5 py-1 font-medium text-sky-800 border border-sky-200">
                            <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                            {isRtl
                              ? 'شاشة واحدة حالياً — ستعمل تلقائياً فور توصيل شاشة ثانية، أو افتح نافذة المعاينة'
                              : 'Single screen detected — Auto-starts when a 2nd screen is connected, or open Preview Window'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-col sm:items-end gap-2.5 shrink-0">
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-bold text-slate-700">
                        {customerDisplayEnabled
                          ? isRtl
                            ? 'مفعّل'
                            : 'Turned On'
                          : isRtl
                            ? 'متوقف'
                            : 'Turned Off'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        disabled={customerDisplayBusy}
                        aria-label={
                          isRtl
                            ? 'تفعيل شاشة العميل الثانية'
                            : 'Enable Second Customer Display'
                        }
                        aria-checked={customerDisplayEnabled}
                        onClick={() => void handleToggleCustomerDisplayEnabled()}
                        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                          customerDisplayEnabled ? 'bg-emerald-600' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                            isRtl ? 'right-0.5' : 'left-0.5'
                          } ${
                            customerDisplayEnabled
                              ? isRtl
                                ? '-translate-x-5'
                                : 'translate-x-5'
                              : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {window.electronAPI?.setCustomerDisplayOpen &&
                      customerDisplayEnabled &&
                      (!customerDisplayInfo?.hasSecondaryDisplay || !customerDisplayOpen) && (
                        <button
                          type="button"
                          onClick={() => void handleToggleCustomerDisplayPreview()}
                          disabled={customerDisplayBusy}
                          className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold shadow-2xs transition-all disabled:opacity-60 cursor-pointer ${
                            customerDisplayOpen
                              ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                              : 'border border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                          }`}
                        >
                          <Monitor className="h-3.5 w-3.5" />
                          {customerDisplayBusy
                            ? isRtl
                              ? 'جارٍ التحديث...'
                              : 'Updating...'
                            : customerDisplayOpen
                              ? isRtl
                                ? 'إغلاق نافذة المعاينة'
                                : 'Close Preview Window'
                              : isRtl
                                ? 'فتح شاشة العميل / معاينة'
                                : 'Open Preview Window'}
                        </button>
                      )}

                    {customerDisplayEnabled && (
                      <p className="text-[11px] text-slate-500 max-w-[240px] text-center sm:text-right" role="status">
                        {customerDisplayOpen
                          ? isRtl
                            ? 'الشاشة نشطة وتستقبل الطلبات فوراً.'
                            : 'Display is active and synced with POS.'
                          : isRtl
                            ? 'يبقى الإعداد قيد التشغيل تلقائياً عند فتح التطبيق.'
                            : 'Stays turned on across restarts until turned off.'}
                      </p>
                    )}
                </div>
              </div>

              {/* Screen Saver Settings for Second Customer Display */}
              {customerDisplayEnabled && (
                <div className="mt-4 border-t border-slate-100 pt-4">
                <div className="mb-4 flex items-center justify-between gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      {isRtl ? 'معاينة التذكرة' : 'Ticket preview'}
                    </h3>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                      {isRtl
                        ? 'عند الإيقاف، تُعرض الصور المحددة فقط على الشاشة الثانية.'
                        : 'When off, only the selected images appear on the second display.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-label={
                      isRtl
                        ? 'عرض معاينة التذكرة على الشاشة الثانية'
                        : 'Show ticket preview on second display'
                    }
                    aria-checked={form.customerDisplayTicketPreviewEnabled ?? true}
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        customerDisplayTicketPreviewEnabled:
                          !(current.customerDisplayTicketPreviewEnabled ?? true),
                      }))
                    }
                    className={`relative h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                      (form.customerDisplayTicketPreviewEnabled ?? true)
                        ? 'bg-indigo-600'
                        : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                        isRtl ? 'right-0.5' : 'left-0.5'
                      } ${
                        (form.customerDisplayTicketPreviewEnabled ?? true)
                          ? isRtl
                            ? '-translate-x-4'
                            : 'translate-x-4'
                          : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-2.5">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                      <Sparkles className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-xs font-bold text-slate-900">
                          {isRtl
                            ? 'إعدادات شاشة التوقف (Screen Saver Settings)'
                            : 'Screen Saver Settings'}
                        </h3>
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            form.customerDisplayScreenSaverEnabled
                              ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                              : 'bg-slate-100 text-slate-500 border border-slate-200'
                          }`}
                        >
                          {form.customerDisplayScreenSaverEnabled
                            ? isRtl
                              ? 'مفعّل'
                              : 'Enabled'
                            : isRtl
                              ? 'غير مفعّل'
                              : 'Disabled'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 leading-relaxed">
                        {isRtl
                          ? 'تشغيل عرض شرائح الصور الترويجية تلقائياً على شاشة العميل الثانية بعد مرور الثواني المحددة من إتمام الفاتورة.'
                          : 'Automatically launch a full-screen image slideshow on the Second Display after a specified number of seconds following bill completion.'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-label={
                      isRtl
                        ? 'تفعيل شاشة التوقف لشاشة العميل الثانية'
                        : 'Enable Second Display Screen Saver'
                    }
                    aria-checked={Boolean(form.customerDisplayScreenSaverEnabled)}
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        customerDisplayScreenSaverEnabled: !current.customerDisplayScreenSaverEnabled,
                      }))
                    }
                    className={`relative mt-1 h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                      form.customerDisplayScreenSaverEnabled ? 'bg-indigo-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                        isRtl ? 'right-0.5' : 'left-0.5'
                      } ${
                        form.customerDisplayScreenSaverEnabled
                          ? isRtl
                            ? '-translate-x-4'
                            : 'translate-x-4'
                          : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Timeout + Slide Duration Controls */}
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                  <div>
                    <label
                      htmlFor="screen-saver-timeout-sec"
                      className="flex items-center gap-1.5 text-xs font-semibold text-slate-800"
                    >
                      <Clock className="h-3.5 w-3.5 text-indigo-600" />
                      {isRtl
                        ? 'مهلة تشغيل شاشة التوقف (ثانية بعد إتمام الفاتورة)'
                        : 'Screen Saver Timeout (sec after bill completion)'}
                    </label>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <div className="relative flex items-center">
                        <input
                          id="screen-saver-timeout-sec"
                          type="number"
                          min={1}
                          max={3600}
                          step={1}
                          value={form.customerDisplayScreenSaverTimeoutSec ?? 15}
                          onChange={(e) => {
                            const raw = Number(e.target.value);
                            setForm((current) => ({
                              ...current,
                              customerDisplayScreenSaverTimeoutSec:
                                Number.isFinite(raw) && raw >= 1
                                  ? Math.min(3600, Math.round(raw))
                                  : 1,
                            }));
                          }}
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                        <span className="mx-1.5 text-[11px] font-medium text-slate-500">
                          {isRtl ? 'ثانية' : 'sec'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {[5, 10, 15, 30, 60].map((preset) => {
                          const isSelected =
                            (form.customerDisplayScreenSaverTimeoutSec ?? 15) === preset;
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                setForm((current) => ({
                                  ...current,
                                  customerDisplayScreenSaverTimeoutSec: preset,
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-indigo-600 text-white shadow-2xs'
                                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {preset}s
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="screen-saver-slide-duration-sec"
                      className="flex items-center gap-1.5 text-xs font-semibold text-slate-800"
                    >
                      <ImageIcon className="h-3.5 w-3.5 text-indigo-600" />
                      {isRtl
                        ? 'مدة عرض كل صورة عند تعدد الصور (بالثواني)'
                        : 'Slide Display Duration (sec per image)'}
                    </label>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <div className="relative flex items-center">
                        <input
                          id="screen-saver-slide-duration-sec"
                          type="number"
                          min={2}
                          max={300}
                          step={1}
                          value={form.customerDisplayScreenSaverSlideDurationSec ?? 6}
                          onChange={(e) => {
                            const raw = Number(e.target.value);
                            setForm((current) => ({
                              ...current,
                              customerDisplayScreenSaverSlideDurationSec:
                                Number.isFinite(raw) && raw >= 2
                                  ? Math.min(300, Math.round(raw))
                                  : 2,
                            }));
                          }}
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                        <span className="mx-1.5 text-[11px] font-medium text-slate-500">
                          {isRtl ? 'ثانية' : 'sec'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {[4, 6, 8, 12].map((preset) => {
                          const isSelected =
                            (form.customerDisplayScreenSaverSlideDurationSec ?? 6) === preset;
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                setForm((current) => ({
                                  ...current,
                                  customerDisplayScreenSaverSlideDurationSec: preset,
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-indigo-600 text-white shadow-2xs'
                                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {preset}s
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Choose Multiple Images & Per-Image Transition Effects */}
                <div className="mt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-800">
                        {isRtl ? 'صور شاشة التوقف وتأثيرات الانتقال' : 'Screen Saver Images & Transitions'}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                        {(form.customerDisplayScreenSaverImages || []).length}{' '}
                        {isRtl
                          ? 'صورة'
                          : (form.customerDisplayScreenSaverImages || []).length === 1
                            ? 'image'
                            : 'images'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={screenSaverInputRef}
                        type="file"
                        multiple
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={(event) => void handleAddScreenSaverImages(event)}
                        disabled={screenSaverImageBusy}
                        className="hidden"
                        aria-label={
                          isRtl ? 'اختيار صور شاشة التوقف' : 'Choose screen saver images'
                        }
                      />

                      {(form.customerDisplayScreenSaverImages || []).length > 1 && (
                        <select
                          defaultValue=""
                          aria-label={
                            isRtl
                              ? 'تطبيق تأثير انتقال على جميع الصور'
                              : 'Apply transition effect to all images'
                          }
                          onChange={(e) => {
                            const val = e.target.value as ScreenSaverTransitionEffect | '';
                            if (val) {
                              handleApplyTransitionToAllSlides(val);
                              e.target.value = '';
                            }
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:border-slate-300 focus:border-indigo-600 focus:outline-none"
                        >
                          <option value="" disabled>
                            {isRtl ? 'تطبيق انتقال على الكل...' : 'Set transition for all...'}
                          </option>
                          {SCREEN_SAVER_TRANSITION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {isRtl ? opt.labelAr : opt.labelEn}
                            </option>
                          ))}
                        </select>
                      )}

                      <button
                        type="button"
                        onClick={() => screenSaverInputRef.current?.click()}
                        disabled={screenSaverImageBusy}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-600 bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {screenSaverImageBusy
                          ? isRtl
                            ? 'جارٍ التحميل...'
                            : 'Loading...'
                          : (form.customerDisplayScreenSaverImages || []).length > 0
                            ? isRtl
                              ? 'إضافة المزيد من الصور'
                              : 'Choose / Add Images'
                            : isRtl
                              ? 'اختيار صور (متعددة)'
                              : 'Choose Images'}
                      </button>

                      {(form.customerDisplayScreenSaverImages || []).length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearScreenSaverSlides}
                          disabled={screenSaverImageBusy}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-red-50 hover:text-red-700 hover:border-red-200 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {isRtl ? 'مسح الكل' : 'Clear All'}
                        </button>
                      )}
                    </div>
                  </div>

                  {screenSaverError && (
                    <p
                      role="alert"
                      className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
                    >
                      {screenSaverError}
                    </p>
                  )}

                  {(form.customerDisplayScreenSaverImages || []).length === 0 ? (
                    <button
                      type="button"
                      onClick={() => screenSaverInputRef.current?.click()}
                      disabled={screenSaverImageBusy}
                      className="mt-3 flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center transition-colors hover:border-indigo-300 hover:bg-indigo-50/30 cursor-pointer"
                    >
                      <ImageIcon className="h-7 w-7 text-slate-400" />
                      <span className="mt-1.5 text-xs font-semibold text-slate-700">
                        {isRtl
                          ? 'اضغط لاختيار صورة واحدة أو عدة صور لشاشة التوقف'
                          : 'Click to choose one or multiple screen saver images'}
                      </span>
                      <span className="mt-0.5 text-[11px] text-slate-500">
                        {isRtl
                          ? 'يدعم PNG و JPEG و WebP و GIF — مع إمكانية تحديد تأثير انتقال خاص لكل صورة'
                          : 'Supports PNG, JPEG, WebP, and GIF — customize the transition effect for each image'}
                      </span>
                    </button>
                  ) : (
                    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {(form.customerDisplayScreenSaverImages || []).map((slide, index, allSlides) => (
                        <div
                          key={slide.id}
                          className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-2.5 shadow-2xs transition-colors hover:border-indigo-200"
                        >
                          <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-900">
                            <img
                              src={slide.imageDataUrl}
                              alt={slide.name || `Slide ${index + 1}`}
                              className="h-full w-full object-cover"
                            />
                            <span className="absolute top-1 left-1 rounded bg-slate-950/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                              #{index + 1}
                            </span>
                          </div>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-center justify-between gap-1">
                              <p
                                className="truncate text-xs font-semibold text-slate-800"
                                title={slide.name || `Slide ${index + 1}`}
                              >
                                {slide.name || `Image ${index + 1}`}
                              </p>
                              <div className="flex shrink-0 items-center gap-0.5">
                                {allSlides.length > 1 && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleMoveScreenSaverSlide(index, -1)}
                                      disabled={index === 0}
                                      title={isRtl ? 'تحريك لأعلى' : 'Move earlier'}
                                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                                    >
                                      <ArrowUp className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleMoveScreenSaverSlide(index, 1)}
                                      disabled={index === allSlides.length - 1}
                                      title={isRtl ? 'تحريك لأسفل' : 'Move later'}
                                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                                    >
                                      <ArrowDown className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveScreenSaverSlide(slide.id)}
                                  title={isRtl ? 'حذف الصورة' : 'Remove image'}
                                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <span className="shrink-0 text-[11px] font-medium text-slate-500">
                                {isRtl ? 'الانتقال:' : 'Transition:'}
                              </span>
                              <select
                                value={slide.transition || 'fade'}
                                aria-label={
                                  isRtl
                                    ? `تأثير الانتقال للصورة ${index + 1}`
                                    : `Transition effect for image ${index + 1}`
                                }
                                onChange={(e) =>
                                  handleUpdateScreenSaverSlideTransition(
                                    slide.id,
                                    e.target.value as ScreenSaverTransitionEffect
                                  )
                                }
                                className="min-w-0 flex-1 rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-800 focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-indigo-200"
                              >
                                {SCREEN_SAVER_TRANSITION_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {isRtl ? opt.labelAr : opt.labelEn}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                  )}

                  {form.customerDisplayScreenSaverEnabled &&
                    (form.customerDisplayScreenSaverImages || []).length === 0 && (
                      <p className="mt-2 text-[11px] font-medium text-amber-700">
                        {isRtl
                          ? 'ملاحظة: شاشة التوقف مفعّلة — يرجى اختيار صورة واحدة على الأقل ثم حفظ الإعدادات.'
                          : 'Note: Screen Saver is enabled — choose at least one image and click Save All Settings.'}
                      </p>
                    )}
                </div>
                </div>
              )}

              {customerDisplayError && (
                <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 flex items-center gap-2">
                  <span>{customerDisplayError}</span>
                </div>
              )}
            </section>
          )}

          {activeSettingsSection === 'rpos' && appScreenMode === 'rpos' && (
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    {isRtl ? 'أبعاد بطاقات الكتالوج' : 'Catalog Card Dimensions'}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {isRtl
                      ? 'حدد العرض والارتفاع بالبوصة لبطاقات المنتجات والتصنيفات.'
                      : 'Set product and category card width and height in inches.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setForm((current) => ({ ...current, ...CARD_DIMENSION_DEFAULTS }));
                    setCardDimensionInputs({
                      productCardWidthIn: String(CARD_DIMENSION_DEFAULTS.productCardWidthIn),
                      productCardHeightIn: String(CARD_DIMENSION_DEFAULTS.productCardHeightIn),
                      categoryCardWidthIn: String(CARD_DIMENSION_DEFAULTS.categoryCardWidthIn),
                      categoryCardHeightIn: String(CARD_DIMENSION_DEFAULTS.categoryCardHeightIn),
                    });
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {isRtl ? 'إعادة الافتراضي' : 'Reset defaults'}
                </button>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {([
                  {
                    title: isRtl ? 'بطاقات المنتجات' : 'Product Cards',
                    widthField: 'productCardWidthIn',
                    heightField: 'productCardHeightIn',
                  },
                  {
                    title: isRtl ? 'بطاقات التصنيفات' : 'Category Cards',
                    widthField: 'categoryCardWidthIn',
                    heightField: 'categoryCardHeightIn',
                  },
                ] as const).map((group) => {
                  const previewWidth = resolveCardDimension(
                    Number(cardDimensionInputs[group.widthField]),
                    CARD_DIMENSION_DEFAULTS[group.widthField]
                  );
                  const previewHeight = resolveCardDimension(
                    Number(cardDimensionInputs[group.heightField]),
                    CARD_DIMENSION_DEFAULTS[group.heightField]
                  );
                  const previewScale = 58 / Math.max(previewWidth, previewHeight);
                  return (
                    <div key={group.widthField} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <h3 className="text-xs font-semibold text-slate-800">{group.title}</h3>
                      <div className="mt-3 grid grid-cols-2 gap-3">
                        {([
                          {
                            field: group.widthField,
                            label: isRtl ? 'العرض' : 'Width',
                            ariaLabel: isRtl ? `${group.title} - العرض بالبوصة` : `${group.title} width in inches`,
                          },
                          {
                            field: group.heightField,
                            label: isRtl ? 'الارتفاع' : 'Height',
                            ariaLabel: isRtl ? `${group.title} - الارتفاع بالبوصة` : `${group.title} height in inches`,
                          },
                        ] as const).map((dimension) => (
                          <label key={dimension.field} className="block text-xs font-medium text-slate-700">
                            {dimension.label}
                            <span className="mt-1 flex items-center rounded-md border border-slate-300 bg-white focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-100">
                              <input
                                type="number"
                                min="0.1"
                                step="0.1"
                                inputMode="decimal"
                                aria-label={dimension.ariaLabel}
                                value={cardDimensionInputs[dimension.field]}
                                onChange={(event) => updateCardDimensionInput(dimension.field, event.target.value)}
                                onBlur={() => normalizeCardDimensionInput(dimension.field)}
                                className="min-w-0 flex-1 bg-transparent px-2.5 py-2 text-sm text-slate-900 focus:outline-none"
                              />
                              <span className="px-2 text-xs text-slate-500">in</span>
                            </span>
                          </label>
                        ))}
                      </div>
                      <div className="mt-3 flex items-center gap-3 rounded-md border border-slate-200 bg-white p-2">
                        <div
                          aria-hidden="true"
                          className="flex h-[72px] w-[72px] shrink-0 items-center justify-center"
                        >
                          <div
                            className="flex flex-col overflow-hidden rounded border border-blue-200 bg-white shadow-sm transition-[width,height]"
                            style={{
                              width: `${Math.max(10, previewWidth * previewScale)}px`,
                              height: `${Math.max(10, previewHeight * previewScale)}px`,
                            }}
                          >
                            <div className="min-h-0 flex-1 bg-blue-50" />
                            <div className="space-y-0.5 p-1">
                              <div className="h-1 rounded bg-slate-300" />
                              <div className="h-1 w-2/3 rounded bg-slate-200" />
                            </div>
                          </div>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            {isRtl ? 'معاينة مباشرة' : 'Live preview'}
                          </p>
                          <p className="mt-1 text-xs font-semibold text-slate-800">
                            {previewWidth} × {previewHeight} in
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-[11px] text-slate-500">
                {isRtl ? 'الأبعاد الافتراضية لكلا النوعين هي 2 × 3 بوصات.' : 'Both default to 2 × 3 inches.'}
              </p>
            </section>
          )}

          {/* Main Settings Form */}
          <form
            id="settings-form"
            onSubmit={handleSubmit}
            onKeyDown={(event) => {
              if (activeSettingsSection !== 'business' || event.key !== 'Enter') return;
              const target = event.target;
              if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;

              event.preventDefault();
              const fields = Array.from(
                event.currentTarget.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
                  'input:not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]):not([type="reset"]), select'
                )
              ).filter((field) => !field.disabled && field.getClientRects().length > 0);
              const currentIndex = fields.indexOf(target);
              if (currentIndex >= 0) fields[currentIndex + 1]?.focus();
            }}
            className={printDocumentOnly ? 'flex min-h-full flex-1 flex-col space-y-2 text-xs' : 'space-y-5 text-xs'}
          >
            {settingsSaveError && (
              <p className="text-xs text-red-600" role="alert">{settingsSaveError}</p>
            )}
            {activeSettingsSection === 'registration' && (
              <section className={settings.registeredSystem ? '' : 'rounded-xl border border-slate-200 bg-white p-4 shadow-xs'}>
                {!settings.registeredSystem && (
                  <>
                    <h2 className="text-sm font-semibold text-slate-900">
                      {isRtl ? 'تسجيل النظام' : 'Register this system'}
                    </h2>
                    <p className="mt-1 text-xs leading-5 text-slate-500">
                      {isRtl
                        ? 'شارك رمز النظام مع تطبيق المصادقة ثم أدخل مفتاح التسجيل لتفعيل هذا النظام.'
                        : 'Share the system code with the Auth app, then enter the registration key to activate this system.'}
                    </p>
                  </>
                )}
                {!settings.registeredSystem && (
                <div className="mt-4 max-w-md">
                  <label className="block text-xs font-medium text-slate-700">
                    {isRtl ? 'رمز النظام' : 'System Code'}
                  </label>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      aria-label={isRtl ? 'رمز النظام' : 'System Code'}
                      value={loadingSystemCode ? (isRtl ? 'جارٍ تحميل رمز النظام...' : 'Loading system code…') : systemCode}
                      className="w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-800 select-all focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopySystemCode()}
                      disabled={!systemCode || loadingSystemCode}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-xs hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                      title={isRtl ? 'نسخ رمز النظام' : 'Copy System Code'}
                    >
                      {systemCodeCopied ? (
                        <>
                          <Check className="h-4 w-4 text-emerald-600" />
                          <span>{isRtl ? 'تم النسخ' : 'Copied'}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4 text-slate-500" />
                          <span>{isRtl ? 'نسخ' : 'Copy'}</span>
                        </>
                      )}
                    </button>
                  </div>
                  {systemCodeError && (
                    <p className="mt-1 text-xs text-red-600" role="alert">{systemCodeError}</p>
                  )}
                  <p className="mt-1 text-[11px] leading-4 text-slate-500">
                    {isRtl
                      ? 'شارك هذا الرمز مع المسؤول لإنشاء مفتاح التسجيل الخاص بهذا الجهاز.'
                      : 'Share this code with your administrator to generate a registration key for this machine.'}
                  </p>
                </div>
                )}
                {settings.registeredSystem ? (
                  <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                    <p className="text-sm font-semibold text-emerald-900">
                      {isRtl ? 'هذا النظام مسجل' : 'This system is registered'}
                    </p>
                    <p className="mt-1 text-xs text-emerald-800">
                      {isRtl ? 'الإصدار:' : 'Version:'} {settings.appVersion || 'Standard'}
                    </p>
                    {settings.registrationDetails && (
                      <div className="mt-3 rounded-lg border border-emerald-200 bg-white/80 p-3">
                        <h3 className="text-xs font-semibold text-slate-900">
                          {isRtl ? 'تفاصيل تسجيل النشاط التجاري' : 'Business registration details'}
                        </h3>
                        <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
                          {[
                            [isRtl ? 'اسم النشاط التجاري' : 'Business name', settings.registrationDetails.businessName],
                            [isRtl ? 'العنوان' : 'Address', settings.registrationDetails.address],
                            [isRtl ? 'رقم الجوال' : 'Mobile number', settings.registrationDetails.mobileNumber],
                            [isRtl ? 'رمز النظام' : 'System code', settings.registrationDetails.systemCode],
                            [isRtl ? 'اسم المستخدم الأساسي' : 'Primary username', settings.registrationDetails.username],
                            [isRtl ? 'الإصدار' : 'Version', settings.registrationDetails.appVersion],
                            [
                              isRtl ? 'تاريخ بداية AMC' : 'AMC start date',
                              formatRegistrationDate(settings.registrationDetails.amcStartDate, isRtl ? 'ar' : 'en-GB'),
                            ],
                            [
                              isRtl ? 'تاريخ انتهاء AMC' : 'AMC expiry date',
                              settings.registrationDetails.amcEndDate
                                ? formatRegistrationDate(settings.registrationDetails.amcEndDate, isRtl ? 'ar' : 'en-GB')
                                : (isRtl ? 'بدون AMC' : 'No AMC'),
                            ],
                          ].map(([label, value]) => (
                            <div key={label} className="min-w-0">
                              <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</dt>
                              <dd className="mt-0.5 break-words text-xs font-medium text-slate-800">{value}</dd>
                            </div>
                          ))}
                          {settings.registrationDetails.licenseNumber?.trim() && (
                            <div className="min-w-0">
                              <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                                {isRtl ? 'رقم الترخيص' : 'License number'}
                              </dt>
                              <dd className="mt-0.5 break-words text-xs font-medium text-slate-800">
                                {settings.registrationDetails.licenseNumber}
                              </dd>
                            </div>
                          )}
                          {settings.registrationDetails.amcNotes?.trim() && (
                            <div className="min-w-0 sm:col-span-2">
                              <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                                {isRtl ? 'ملاحظات AMC' : 'AMC notes'}
                              </dt>
                              <dd className="mt-0.5 break-words text-xs font-medium text-slate-800">
                                {settings.registrationDetails.amcNotes}
                              </dd>
                            </div>
                          )}
                          <div className="min-w-0">
                            <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                              {isRtl ? 'كلمة المرور الأساسية' : 'Primary password'}
                            </dt>
                            <dd className="mt-0.5 text-xs font-medium text-slate-800">
                              {isRtl ? 'محفوظة بشكل آمن ولا تُعرض' : 'Protected on this device and not displayed'}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <label className="mt-4 block max-w-sm text-xs font-medium text-slate-700">
                      {isRtl ? 'مفتاح التسجيل' : 'Registration key'}
                      <input
                        value={registrationKey}
                        onChange={(event) => setRegistrationKey(event.target.value)}
                        autoComplete="off"
                        disabled={registrationKeyBusy}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                      />
                    </label>
                    <p className="mt-2 max-w-xl text-[11px] leading-4 text-amber-700" role="note">
                      {isRtl
                        ? 'عند التفعيل، ستُستبدل حسابات الدخول الأخرى بحساب الترخيص، مع الاحتفاظ بحساب aptadmin الأساسي.'
                        : 'Activation replaces other POS login accounts with the license account. The primary aptadmin account is kept.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleRegistrationKeyActivation()}
                      disabled={registrationKeyBusy || !registrationKey.trim()}
                      className="mt-4 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {registrationKeyBusy
                        ? (isRtl ? 'جارٍ التفعيل...' : 'Activating...')
                        : (isRtl ? 'تفعيل التسجيل' : 'Activate Registration')}
                    </button>
                  </>
                )}
                {registrationKeyError && (
                  <p className="mt-3 text-xs text-red-600" role="alert">{registrationKeyError}</p>
                )}
                {registrationKeySuccess && (
                  <p className="mt-3 text-xs text-emerald-700" role="status">{registrationKeySuccess}</p>
                )}
              </section>
            )}
            {isAppAdmin && activeSettingsSection === 'updates' && updateSettingsPanel === 'version' && (
              <div className="space-y-4">
                {settings.registeredSystem && (
                  <section className="rounded-xl border border-blue-200 bg-blue-50 p-4 shadow-xs">
                    <h2 className="text-sm font-semibold text-slate-900">
                      {isRtl ? 'الإصدار المُدار مركزياً' : 'Registered version'}
                    </h2>
                    <p className="mt-1 text-xs leading-5 text-slate-600">
                      {isRtl
                        ? `هذا النظام مسجل بإصدار ${settings.appVersion || 'Standard'}؛ يتم التحكم في المكونات المتاحة مركزياً وتُزامن عند فحص حالة الترخيص.`
                        : `This system is registered on ${settings.appVersion || 'Standard'}. Its component access is managed centrally and syncs during license checks.`}
                    </p>
                  </section>
                )}
                {!settings.registeredSystem && (
                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <h2 className="text-sm font-semibold text-slate-900">
                    {isRtl ? 'إصدار التطبيق' : 'Application Version'}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {isRtl
                      ? 'اختر إصدار التطبيق. يمكنك ضبط المكونات المتاحة للمستخدمين أدناه.'
                      : 'Choose the app version. Configure which components users can access below.'}
                  </p>
                  <label
                    htmlFor="app-version"
                    className="mt-4 block text-xs font-medium text-slate-700"
                  >
                    {isRtl ? 'إصدار التطبيق' : 'App version'}
                  </label>
                  <select
                    id="app-version"
                    value={policyVersion}
                    onChange={(event) => {
                      const appVersion = APP_VERSIONS.find(
                        (version) => version === event.target.value
                      );
                      if (appVersion) {
                        setPolicyVersion(appVersion);
                      }
                    }}
                    className="mt-1 w-full max-w-sm rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  >
                    {APP_VERSIONS.map((version) => (
                      <option key={version} value={version}>
                        {version}
                      </option>
                    ))}
                  </select>
                  <p className="mt-2 text-[11px] text-slate-500">
                    {isRtl
                      ? `الإصدار النشط حالياً: ${settings.appVersion || 'Standard'}. لن تُطبق التغييرات حتى التفعيل.`
                      : `Currently active: ${settings.appVersion || 'Standard'}. Changes take effect only after activation.`}
                  </p>
                </section>
                )}

                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <h2 className="text-sm font-semibold text-slate-900">
                    {isRtl ? 'إعدادات المكونات لكل إصدار' : 'Component access by version'}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {isRtl
                      ? 'سياسات المكونات للعرض فقط. تُدار التغييرات من بوابة aptPOS User Admin.'
                      : 'Component policies are read-only here. Manage changes from the aptPOS User Admin portal.'}
                  </p>
                  {versionPolicyLoading && (
                    <p className="mt-3 text-xs text-slate-500" role="status">
                      {isRtl ? 'جارٍ تحميل سياسات Firebase...' : 'Loading Firebase version policies...'}
                    </p>
                  )}
                  {versionPolicyError && (
                    <p className="mt-3 text-xs text-red-600" role="alert">{versionPolicyError}</p>
                  )}
                  {versionPolicyError && !versionPoliciesLoaded && (
                    <button
                      type="button"
                      onClick={() => setVersionPolicyLoadAttempt((attempt) => attempt + 1)}
                      disabled={versionPolicyLoading}
                      className="mt-2 rounded-md border border-blue-200 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50"
                    >
                      {isRtl ? 'إعادة المحاولة' : 'Retry loading policies'}
                    </button>
                  )}
                  {versionPoliciesLoaded && (
                    <>
                      <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label={isRtl ? 'إصدارات التطبيق' : 'App versions'}>
                        {APP_VERSIONS.map((version) => {
                          const allowedCount = versionPolicies[version]?.length ?? 0;
                          return (
                            <button
                              key={version}
                              type="button"
                              role="tab"
                              aria-selected={policyVersion === version}
                              onClick={() => setPolicyVersion(version)}
                              className={`rounded-md border px-3 py-2 text-xs font-semibold ${
                                policyVersion === version
                                  ? 'border-blue-700 bg-blue-50 text-blue-800'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              {version} · {allowedCount}/{APP_COMPONENTS.length}
                            </button>
                          );
                        })}
                      </div>
                      <h3 className="mt-4 text-xs font-semibold text-slate-700">
                        {policyVersion} {isRtl ? 'المكونات المسموح بها' : 'allowed components'}
                      </h3>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {isRtl
                          ? 'المكونات المحددة متاحة للمستخدمين. يبقى aptadmin قادراً على الوصول إلى جميع المكونات في الأنظمة غير المسجلة.'
                          : 'Checked components are available to users. aptadmin retains full access on non-registered systems.'}
                      </p>
                      <div className="settings-item-list mt-3">
                        {APP_COMPONENTS.map((component) => (
                          <label
                            key={component.id}
                            className="settings-item-row"
                          >
                            <span className="settings-item-copy text-sm font-medium text-slate-700">
                              {isRtl ? component.labelAr : component.label}
                            </span>
                            <input
                              type="checkbox"
                              checked={versionPolicies[policyVersion]?.includes(component.id) ?? false}
                              disabled
                              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                            />
                          </label>
                        ))}
                      </div>
                    </>
                  )}
                </section>
              </div>
            )}

            {/* General, billing, print, customer, and payment settings */}
            {(
              activeSettingsSection === 'general' ||
              activeSettingsSection === 'rpos' ||
              activeSettingsSection === 'billing' ||
              activeSettingsSection === 'print' ||
              activeSettingsSection === 'customers' ||
              activeSettingsSection === 'payment'
            ) && (
              <div
                className={
                  printDocumentOnly
                    ? 'flex flex-1 flex-col'
                    : activeSettingsSection === 'general'
                      ? 'space-y-0'
                      : 'space-y-4'
                }
              >
                {activeSettingsSection !== 'payment' && activeSettingsSection !== 'print' && (
                <div className="settings-item-list">
                  {activeSettingsSection === 'billing' && (
                  <label className="settings-item-row cursor-pointer">
                    <span className="settings-item-copy">
                      <span className="block text-sm font-semibold text-slate-700">
                        {isRtl ? 'السماح بتعديل تاريخ الفاتورة' : 'Allow Invoice Date Editing'}
                      </span>
                      <span className="mt-1 block text-xs text-slate-500">
                        {isRtl
                          ? 'السماح بتعديل التاريخ في شاشة aptERP.'
                          : 'Allow changing the invoice date in the aptERP sales-entry screen.'}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={isRtl ? 'السماح بتعديل تاريخ الفاتورة' : 'Allow Invoice Date Editing'}
                      checked={form.allowInvoiceDateEdit === true}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          allowInvoiceDateEdit: event.target.checked,
                        }))
                      }
                      className="peer sr-only"
                    />
                    <span className="relative h-5 w-9 shrink-0 rounded-full bg-slate-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-blue-600 peer-checked:after:translate-x-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-blue-600 rtl:peer-checked:after:-translate-x-4" />
                  </label>
                  )}

                  {activeSettingsSection === 'general' && (
                  <label className="settings-item-row cursor-pointer">
                    <span className="settings-item-copy">
                      <span className="block text-sm font-semibold text-slate-700">
                        {isRtl ? 'الأيقونات فقط' : 'Icon Only'}
                      </span>
                      <span className="mt-1 block text-xs text-slate-500">
                        {isRtl
                          ? 'إخفاء أسماء العناصر أسفل أيقونات المشغّل.'
                          : 'Hide the text labels below launcher icons.'}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={isRtl ? 'الأيقونات فقط' : 'Icon Only'}
                      checked={iconOnlyLauncher}
                      onChange={(event) => onIconOnlyLauncherChange(event.target.checked)}
                      className="peer sr-only"
                    />
                    <span className="relative h-5 w-9 shrink-0 rounded-full bg-slate-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-blue-600 peer-checked:after:translate-x-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-blue-600 rtl:peer-checked:after:-translate-x-4" />
                  </label>
                  )}
                  {activeSettingsSection === 'billing' && (
                  <label className="settings-item-row cursor-pointer">
                    <span className="settings-item-copy text-sm font-normal text-slate-700">
                      {isRtl ? 'سعر البيع شامل الضريبة' : 'Selling Price include tax'}
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={isRtl ? 'سعر البيع شامل الضريبة' : 'Selling Price include tax'}
                      checked={form.taxType === 'inclusive'}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          taxType: event.target.checked ? 'inclusive' : 'exclusive',
                        }))
                      }
                      className="peer sr-only"
                    />
                    <span className="relative h-5 w-9 shrink-0 rounded-full bg-slate-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-blue-600 peer-checked:after:translate-x-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-blue-600 rtl:peer-checked:after:-translate-x-4" />
                  </label>
                  )}
                  {activeSettingsSection === 'billing' && (
                  <div className="settings-item-row settings-input-row">
                    <label htmlFor="settings-currency-symbol" className="settings-item-copy text-sm font-semibold text-slate-700">
                      {isRtl ? 'رمز العملة' : 'Currency Symbol'}
                    </label>
                    <select
                      id="settings-currency-symbol"
                      value={form.currencySymbol}
                      onChange={(e) => setForm({ ...form, currencySymbol: e.target.value })}
                      className="settings-item-control rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    >
                      {form.currencySymbol &&
                        !MIDDLE_EAST_CURRENCY_OPTIONS.some((opt) => opt.value === form.currencySymbol) && (
                          <option value={form.currencySymbol}>{form.currencySymbol}</option>
                        )}
                      {MIDDLE_EAST_CURRENCY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {isRtl ? opt.labelAr : opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  )}
                  {activeSettingsSection === 'billing' && appScreenMode !== 'rpos' && (
                  <div className="settings-item-row settings-input-row">
                    <label htmlFor="pos-default-search-field" className="settings-item-copy">
                      <span className="block text-sm font-semibold text-slate-700">
                        {isRtl ? 'حقل البحث الافتراضي (نقطة البيع)' : 'Default Search Field (POS)'}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {isRtl
                          ? 'اختر كيفية بحث شريط المسح في شاشة POS (الباركود افتراضياً، أو الاسم، أو رمز الصنف، أو الكل شاملاً نسبة الضريبة).'
                          : 'Choose how the main POS search bar matches products (Barcode scanning by default, Name, SKU, or All product fields including tax %).'}
                      </span>
                    </label>
                    <select
                      id="pos-default-search-field"
                      value={form.posDefaultSearchField || 'barcode'}
                      onChange={(e) =>
                        setForm((current) => ({
                          ...current,
                          posDefaultSearchField: e.target.value as 'barcode' | 'name' | 'sku' | 'all',
                        }))
                      }
                      className="settings-item-control rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    >
                      <option value="barcode">
                        {isRtl ? 'مسح الباركود (افتراضي)' : 'Barcode Scanning (Default)'}
                      </option>
                      <option value="name">
                        {isRtl ? 'الاسم' : 'Name'}
                      </option>
                      <option value="sku">
                        {isRtl ? 'رمز الصنف (SKU)' : 'SKU'}
                      </option>
                      <option value="all">
                        {isRtl ? 'الكل (أي حقل للمنتج بما في ذلك الضريبة %)' : 'All (Any product field incl. tax %)'}
                      </option>
                    </select>
                  </div>
                  )}
                  {activeSettingsSection === 'billing' && (
                  <label className="settings-item-row cursor-pointer">
                    <span className="settings-item-copy">
                      <span className="block text-sm font-semibold text-slate-700">
                        {isRtl
                          ? 'تفعيل اختيار النكهة عند مسح الباركود'
                          : 'Enable Product Flavor on Barcode Scanning'}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {isRtl
                          ? 'عند التعطيل، لن تظهر نافذة اختيار النكهة عند إضافة المنتج عن طريق مسح الباركود.'
                          : 'When disabled, scanning a product barcode adds the item directly without opening the flavor picker.'}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={
                        isRtl
                          ? 'تفعيل اختيار النكهة عند مسح الباركود'
                          : 'Enable Product Flavor on Barcode Scanning'
                      }
                      checked={form.enableFlavorOnBarcodeScan === true}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          enableFlavorOnBarcodeScan: event.target.checked,
                        }))
                      }
                      className="peer sr-only"
                    />
                    <span className="relative h-5 w-9 shrink-0 rounded-full bg-slate-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-blue-600 peer-checked:after:translate-x-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-blue-600 rtl:peer-checked:after:-translate-x-4" />
                  </label>
                  )}
                  {activeSettingsSection === 'billing' && (
                  <>
                    <label className="settings-item-row cursor-pointer">
                      <span className="settings-item-copy">
                        <span className="block text-sm font-semibold text-slate-700">
                          {isRtl ? 'تفعيل وردية الصندوق' : 'Enable Counter Shift'}
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-500">
                          {isRtl
                            ? 'يتطلب فتح وردية الصندوق قبل إنشاء أي سند (بما في ذلك المبيعات، المرتجعات، المشتريات، والمدفوعات النقدية).'
                            : 'Require opening a counter shift before creating any vouchers (including sales, returns, purchases, and cash payments).'}
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label={isRtl ? 'تفعيل وردية الصندوق' : 'Enable Counter Shift'}
                        checked={form.enableCounterShift === true}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            enableCounterShift: event.target.checked,
                            ...(!event.target.checked ? { enableDailyCounterShift: false } : {}),
                          }))
                        }
                        className="peer sr-only"
                      />
                      <span className="relative h-5 w-9 shrink-0 rounded-full bg-slate-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-blue-600 peer-checked:after:translate-x-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-blue-600 rtl:peer-checked:after:-translate-x-4" />
                    </label>

                    {form.enableCounterShift === true && (
                      <>
                        <label className="settings-item-row cursor-pointer">
                          <span className="settings-item-copy">
                            <span className="block text-sm font-semibold text-slate-700">
                              {isRtl ? 'وردية الصندوق اليومية' : 'Daily Counter Shift'}
                            </span>
                            <span className="mt-0.5 block text-xs text-slate-500">
                              {isRtl
                                ? 'حساب جميع المعاملات تلقائياً حسب وقت الفتح والإغلاق اليومي دون الحاجة لفتح أو إغلاق الوردية يدوياً.'
                                : 'Automatically calculate all daily entries by shift opening and closing time without manual shift opening or closing balance.'}
                            </span>
                          </span>
                          <input
                            type="checkbox"
                            role="switch"
                            aria-label={isRtl ? 'وردية الصندوق اليومية' : 'Daily Counter Shift'}
                            checked={form.enableDailyCounterShift === true}
                            onChange={(event) =>
                              setForm((current) => ({
                                ...current,
                                enableDailyCounterShift: event.target.checked,
                              }))
                            }
                            className="peer sr-only"
                          />
                          <span className="relative h-5 w-9 shrink-0 rounded-full bg-slate-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-blue-600 peer-checked:after:translate-x-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-blue-600 rtl:peer-checked:after:-translate-x-4" />
                        </label>

                        {form.enableDailyCounterShift === true && (() => {
                          const openStr = form.dailyShiftOpenTime || '00:00';
                          const closeStr = form.dailyShiftCloseTime || '23:59';
                          const nextDay = form.dailyShiftCloseNextDay === true;
                          const [oH, oM] = openStr.split(':').map(Number);
                          const [cH, cM] = closeStr.split(':').map(Number);
                          const startMin = (oH || 0) * 60 + (oM || 0);
                          const endMin = (cH || 0) * 60 + (cM || 0) + (nextDay ? 1440 : 0);
                          const durationMin = endMin - startMin;
                          const validDuration = durationMin > 0;
                          const hours = validDuration ? Math.floor(durationMin / 60) : 0;
                          const mins = validDuration ? durationMin % 60 : 0;
                          return (
                            <div className="settings-item-row">
                              <div className="settings-item-copy">
                                <span className="block text-sm font-semibold text-slate-700">
                                  {isRtl ? 'وقت فتح وإغلاق الوردية اليومية' : 'Daily Shift Opening & Closing Time'}
                                </span>
                                <span className="mt-0.5 block text-xs text-slate-500">
                                  {isRtl
                                    ? 'يمكن للمستخدم إنشاء السندات فقط ضمن فترة الوردية المحددة.'
                                    : 'Users can only create vouchers within this shift time window.'}
                                </span>
                                <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                  <span>{isRtl ? 'مدة الوردية:' : 'Shift Duration:'}</span>
                                  {validDuration ? (
                                    <span className="font-mono">
                                      {hours}h {mins}m
                                    </span>
                                  ) : (
                                    <span className="text-red-600">
                                      {isRtl ? 'وقت الإغلاق قبل الفتح (فعّل اليوم التالي)' : 'Closing is before opening (enable Next Day)'}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-wrap items-end gap-3">
                                <label className="text-xs font-semibold text-slate-600">
                                  <span className="mb-1 block">{isRtl ? 'وقت الفتح' : 'Opening Time'}</span>
                                  <input
                                    type="time"
                                    value={openStr}
                                    onChange={(e) =>
                                      setForm((cur) => ({
                                        ...cur,
                                        dailyShiftOpenTime: e.target.value || '00:00',
                                      }))
                                    }
                                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                                  />
                                </label>
                                <label className="text-xs font-semibold text-slate-600">
                                  <span className="mb-1 block">{isRtl ? 'وقت الإغلاق' : 'Closing Time'}</span>
                                  <input
                                    type="time"
                                    value={closeStr}
                                    onChange={(e) =>
                                      setForm((cur) => ({
                                        ...cur,
                                        dailyShiftCloseTime: e.target.value || '23:59',
                                      }))
                                    }
                                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                                  />
                                </label>
                                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                                  <input
                                    type="checkbox"
                                    checked={nextDay}
                                    onChange={(e) =>
                                      setForm((cur) => ({
                                        ...cur,
                                        dailyShiftCloseNextDay: e.target.checked,
                                      }))
                                    }
                                    className="h-3.5 w-3.5 accent-emerald-700"
                                  />
                                  <span>{isRtl ? 'اليوم التالي' : 'Next Day'}</span>
                                </label>
                              </div>
                            </div>
                          );
                        })()}
                      </>
                    )}
                  </>
                  )}
                  {activeSettingsSection === 'customers' && (
                  <div className="settings-item-row settings-input-row">
                    <label className="settings-item-copy text-sm font-semibold text-slate-700">
                      Default Walk-in Customer Label
                    </label>
                    <input
                      type="text"
                      value={form.defaultCustomer}
                      onChange={(e) => setForm({ ...form, defaultCustomer: e.target.value })}
                      placeholder="Walk-in Customer"
                      className="settings-item-control border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                  )}
                  {activeSettingsSection === 'billing' && (
                  <div className="settings-item-row settings-input-row">
                    <label className="settings-item-copy text-sm font-semibold text-slate-700">
                      Active Cashier Shift Name
                    </label>
                    <input
                      type="text"
                      value={form.cashierName}
                      onChange={(e) => setForm({ ...form, cashierName: e.target.value })}
                      className="settings-item-control border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                  )}
                </div>
                )}

                {activeSettingsSection === 'payment' && (
                <section className="space-y-2">
                  <div className="px-1">
                    <h3 className="text-sm font-semibold text-slate-900">
                      {isRtl ? 'طرق الدفع' : 'Payment Methods'}
                    </h3>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {isRtl
                        ? 'أضف طرق دفع مخصصة لتظهر عند إتمام البيع.'
                        : 'Add custom payment methods to make them available at checkout.'}
                    </p>
                  </div>
                  <div className="settings-item-list settings-item-row">
                    <input
                      type="text"
                      maxLength={40}
                      value={newPaymentMethod}
                      onChange={(event) => {
                        setNewPaymentMethod(event.target.value);
                        setPaymentMethodError(null);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          handleSavePaymentMethod();
                        }
                      }}
                      placeholder={isRtl ? 'مثال: تحويل بنكي' : 'e.g. Bank Transfer'}
                      aria-label={
                        editingPaymentMethod
                          ? (isRtl ? 'تعديل اسم طريقة الدفع' : 'Edit payment method name')
                          : (isRtl ? 'اسم طريقة الدفع الجديدة' : 'New payment method name')
                      }
                      className="settings-item-control border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSavePaymentMethod}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      {editingPaymentMethod ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                      {editingPaymentMethod
                        ? (isRtl ? 'تحديث طريقة الدفع' : 'Update Payment Method')
                        : (isRtl ? 'إضافة طريقة دفع' : 'Add New Payment Method')}
                    </button>
                    {editingPaymentMethod && (
                      <button
                        type="button"
                        onClick={handleCancelPaymentMethodEdit}
                        aria-label={isRtl ? 'إلغاء تعديل طريقة الدفع' : 'Cancel payment method edit'}
                        className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  {paymentMethodError && (
                    <p role="alert" className="settings-item-row text-xs text-red-700">
                      {paymentMethodError}
                    </p>
                  )}
                  <div className="settings-item-list">
                    <div className="settings-item-row flex-wrap gap-2">
                      {paymentMethods.map((method) => {
                        const isBuiltIn = isBuiltInPaymentMethod(method);
                        return (
                          <div
                            key={method}
                            className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                          >
                            <span>{method}</span>
                            {isBuiltIn ? (
                              <span className="text-[10px] text-slate-400">
                                {isRtl ? 'افتراضي' : 'Default'}
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleEditPaymentMethod(method)}
                                  aria-label={`${isRtl ? 'تعديل' : 'Edit'} ${method}`}
                                  className="rounded-full p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                >
                                  <Edit2 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePaymentMethod(method)}
                                  aria-label={`${isRtl ? 'حذف' : 'Delete'} ${method}`}
                                  className="rounded-full p-1 text-slate-500 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <p className="settings-item-row text-[11px] text-slate-500">
                      {isRtl
                        ? 'احفظ الإعدادات لتطبيق التغييرات.'
                        : 'Save Settings to apply changes.'}
                    </p>
                  </div>
                </section>
                )}

                {/* Operational Toggles */}
                {(
                  activeSettingsSection === 'general' ||
                  activeSettingsSection === 'billing' ||
                  (activeSettingsSection === 'rpos' && appScreenMode === 'rpos')
                ) && (
                <section className={activeSettingsSection === 'general' ? '' : 'space-y-2'}>
                  {activeSettingsSection === 'billing' && (
                    <h3 className="px-1 text-sm font-semibold text-slate-900">
                      {isRtl ? 'إعدادات الفوترة' : 'Billing Options'}
                    </h3>
                  )}

                  <div className="settings-item-list">
                  {activeSettingsSection === 'billing' && (
                  <div className="settings-item-row settings-toggle-row">
                    <div className="settings-item-copy">
                      <span className="font-semibold text-slate-900 block">
                        Allow Negative Inventory Billing
                      </span>
                      <span className="text-[11px] text-slate-500">
                        When enabled, cashiers can complete sales even if SQLite stock count is zero or uncounted.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label="Allow Negative Inventory Billing"
                      aria-checked={form.allowNegativeStock}
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          allowNegativeStock: !current.allowNegativeStock,
                        }))
                      }
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                        form.allowNegativeStock ? 'bg-blue-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                          isRtl ? 'right-0.5' : 'left-0.5'
                        } ${
                          form.allowNegativeStock
                            ? isRtl
                              ? '-translate-x-4'
                              : 'translate-x-4'
                            : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  )}

                  {activeSettingsSection === 'billing' && (
                  <div className="settings-item-row settings-toggle-row">
                    <div className="settings-item-copy">
                      <span className="font-semibold text-slate-900 block">
                        Cash Rounding to Nearest 5 Cents (Swedish Rounding)
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Rounds checkout balance to $0.05 for countries eliminating 1-cent coins.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label="Cash Rounding to Nearest 5 Cents"
                      aria-checked={form.roundTotalToFiveCents}
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          roundTotalToFiveCents: !current.roundTotalToFiveCents,
                        }))
                      }
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                        form.roundTotalToFiveCents ? 'bg-blue-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                          isRtl ? 'right-0.5' : 'left-0.5'
                        } ${
                          form.roundTotalToFiveCents
                            ? isRtl
                              ? '-translate-x-4'
                              : 'translate-x-4'
                            : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  )}

                  {activeSettingsSection === 'rpos' && appScreenMode === 'rpos' && (
                  <div className="settings-item-row settings-input-row">
                    <label htmlFor="rpos-default-search-field" className="settings-item-copy">
                      <span className="block text-sm font-semibold text-slate-700">
                        {isRtl ? 'حقل البحث الافتراضي' : 'Default Search Field'}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {isRtl
                          ? 'اختر وضع حقل البحث في شاشة RPOS (الباركود أو جميع التفاصيل) مع إبقاء المؤشر نشطاً دائماً في الحقل.'
                          : 'Choose whether the RPOS search field scans barcodes or searches all product details. The field stays focused automatically.'}
                      </span>
                    </label>
                    <select
                      id="rpos-default-search-field"
                      value={form.rposDefaultSearchField || 'barcode'}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          rposDefaultSearchField: event.target.value === 'all' ? 'all' : 'barcode',
                        }))
                      }
                      className="settings-item-control rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    >
                      <option value="barcode">{isRtl ? 'الباركود (Barcode)' : 'Barcode'}</option>
                      <option value="all">{isRtl ? 'جميع التفاصيل (All Details)' : 'All Details'}</option>
                    </select>
                  </div>
                  )}

                  {activeSettingsSection === 'rpos' && appScreenMode === 'rpos' && (
                  <div className="settings-item-row settings-input-row">
                    <label htmlFor="rpos-category-layout" className="settings-item-copy">
                      <span className="block text-sm font-semibold text-slate-700">
                        {isRtl ? 'تخطيط الفئات' : 'Category layout'}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {isRtl
                          ? 'اختر طريقة عرض فئات المنتجات في شاشة البيع.'
                          : 'Choose how product categories are displayed on the sales screen.'}
                      </span>
                    </label>
                    <select
                      id="rpos-category-layout"
                      aria-label={isRtl ? 'تخطيط فئات كتالوج المنتجات' : 'Product catalogue category layout'}
                      value={form.catalogCategoryDisplay || 'scroll'}
                      onChange={(event) => {
                        const catalogCategoryDisplay =
                          event.target.value === 'wrap' ? 'wrap' : 'scroll';
                        setForm((current) => ({ ...current, catalogCategoryDisplay }));
                      }}
                      className="settings-item-control rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    >
                      <option value="scroll">
                        {isRtl ? 'تمرير أفقي (الحالي)' : 'Scroll horizontally (current)'}
                      </option>
                      <option value="wrap">
                        {isRtl ? 'عرض جميع الفئات في صفوف' : 'Wrap all categories'}
                      </option>
                    </select>
                  </div>
                  )}

                  {activeSettingsSection === 'rpos' && appScreenMode === 'rpos' && (
                  <div className="settings-item-row settings-input-row">
                    <label htmlFor="rpos-default-start-view" className="settings-item-copy">
                      <span className="block text-sm font-semibold text-slate-700">
                        {isRtl ? 'العرض الافتراضي في شاشة RPOS' : 'RPOS Default Start View'}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {isRtl
                          ? 'اختر ما إذا كانت شاشة RPOS تعرض المجموعات/التصنيفات أولاً أو المنتجات مباشرة.'
                          : 'Choose whether RPOS opens on Categories (Groups) first or directly on Items (Products).'}
                      </span>
                    </label>
                    <select
                      id="rpos-default-start-view"
                      value={form.rposDefaultCatalogView || 'categories'}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          rposDefaultCatalogView: event.target.value === 'items' ? 'items' : 'categories',
                        }))
                      }
                      className="settings-item-control rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    >
                      <option value="categories">{isRtl ? 'التصنيفات' : 'Categories'}</option>
                      <option value="items">{isRtl ? 'المنتجات' : 'Items'}</option>
                    </select>
                  </div>
                  )}

                  {activeSettingsSection === 'rpos' && appScreenMode === 'rpos' && (
                  <div className="settings-item-row settings-toggle-row">
                    <div className="settings-item-copy">
                      <span className="font-semibold text-slate-900 block">
                        {isRtl ? 'سؤال نوع الطلب عند الدفع' : 'Ask Order Type on Settlement'}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {isRtl
                          ? 'اعرض اختيار محلي (Dine In) أو سفري (Take Away) أو توصيل (Delivery) قبل إتمام الدفع.'
                          : 'Prompt for Dine In, Take Away, or Delivery before completing payment.'}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label={isRtl ? 'سؤال نوع الطلب عند الدفع' : 'Ask Order Type on Settlement'}
                      aria-checked={Boolean(form.enableRposOrderTypePrompt)}
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          enableRposOrderTypePrompt: !current.enableRposOrderTypePrompt,
                        }))
                      }
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                        form.enableRposOrderTypePrompt ? 'bg-blue-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                          isRtl ? 'right-0.5' : 'left-0.5'
                        } ${
                          form.enableRposOrderTypePrompt
                            ? isRtl
                              ? '-translate-x-4'
                              : 'translate-x-4'
                            : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  )}

                  {activeSettingsSection === 'rpos' && appScreenMode === 'rpos' && (
                  <div className="settings-item-row settings-toggle-row">
                    <div className="settings-item-copy">
                      <span className="font-semibold text-slate-900 block">
                        {isRtl ? 'تفعيل إدارة الطاولات (المطاعم)' : 'Enable Table Management (Dine-In Floors & Tables)'}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {isRtl
                          ? 'إدارة الصالات والطاولات، حفظ الطلبات المفتوحة على الطاولة، طباعة KOT للإضافات فقط، ونقل أو دمج الطاولات.'
                          : 'Manage dining floors & tables, save running bills to tables, print add-on Delta KOTs, and transfer or merge tables.'}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label="Enable Table Management"
                      aria-checked={Boolean(form.enableTableManagement)}
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          enableTableManagement: !current.enableTableManagement,
                        }))
                      }
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                        form.enableTableManagement ? 'bg-blue-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                          isRtl ? 'right-0.5' : 'left-0.5'
                        } ${
                          form.enableTableManagement
                            ? isRtl
                              ? '-translate-x-4'
                              : 'translate-x-4'
                            : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  )}

                  {activeSettingsSection === 'rpos' && appScreenMode === 'rpos' && (
                  <div className="settings-item-row settings-toggle-row">
                    <div className="settings-item-copy">
                      <span className="font-semibold text-slate-900 block">
                        {isRtl ? 'تفعيل إدارة الطلبات وشاشة المطبخ (KDS)' : 'Enable Order Management & Kitchen Board'}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {isRtl
                          ? 'متابعة الطلبات الحية (جديد ← قيد التحضير ← جاهز ← مكتمل) لجميع قنوات الطلب مع مؤقت زمني.'
                          : 'Track live orders (New → Preparing → Ready → Served) across Dine-In, Take Away, and Delivery apps with live timers.'}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label="Enable Order Management"
                      aria-checked={Boolean(form.enableOrderManagement)}
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          enableOrderManagement: !current.enableOrderManagement,
                        }))
                      }
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                        form.enableOrderManagement ? 'bg-blue-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                          isRtl ? 'right-0.5' : 'left-0.5'
                        } ${
                          form.enableOrderManagement
                            ? isRtl
                              ? '-translate-x-4'
                              : 'translate-x-4'
                            : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  )}

                  {activeSettingsSection === 'rpos' && appScreenMode === 'rpos' && (
                  <div className="space-y-3">
                    <div className="settings-item-row settings-toggle-row">
                      <div className="settings-item-copy">
                        <span className="font-semibold text-slate-900 block">
                          {isRtl
                            ? 'تفعيل منصات التوصيل (هنقرستيشن، كيتا، جاهز...)'
                            : 'Enable Delivery Platforms (HungerStation, Keeta, Jahez...)'}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {isRtl
                            ? 'إدارة طلبات تطبيقات التوصيل بأسعار مخصصة، رقم الطلب، تسوية مستقلة عن النقد والبطاقة، وتقرير العمولات وصافي التحويل.'
                            : 'Manage third-party delivery apps with dedicated channel buttons, platform order #, separate settlement from Cash/Card, custom pricing, and commission/payout tracking.'}
                        </span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-label="Enable Delivery Platforms"
                        aria-checked={Boolean(form.enableDeliveryPlatforms)}
                        onClick={() =>
                          setForm((current) => ({
                            ...current,
                            enableDeliveryPlatforms: !current.enableDeliveryPlatforms,
                            deliveryPlatforms:
                              current.deliveryPlatforms && current.deliveryPlatforms.length > 0
                                ? current.deliveryPlatforms
                                : DEFAULT_DELIVERY_PLATFORMS,
                          }))
                        }
                        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                          form.enableDeliveryPlatforms ? 'bg-blue-600' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                            isRtl ? 'right-0.5' : 'left-0.5'
                          } ${
                            form.enableDeliveryPlatforms
                              ? isRtl
                                ? '-translate-x-4'
                                : 'translate-x-4'
                              : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {form.enableDeliveryPlatforms && (() => {
                      const platforms: DeliveryPlatform[] =
                        form.deliveryPlatforms && form.deliveryPlatforms.length > 0
                          ? form.deliveryPlatforms
                          : DEFAULT_DELIVERY_PLATFORMS;
                      const updatePlatform = (
                        index: number,
                        patch: Partial<DeliveryPlatform>
                      ) => {
                        setForm((current) => {
                          const list =
                            current.deliveryPlatforms && current.deliveryPlatforms.length > 0
                              ? [...current.deliveryPlatforms]
                              : [...DEFAULT_DELIVERY_PLATFORMS];
                          list[index] = { ...list[index], ...patch };
                          return { ...current, deliveryPlatforms: list };
                        });
                      };
                      const removePlatform = (index: number) => {
                        setForm((current) => {
                          const list =
                            current.deliveryPlatforms && current.deliveryPlatforms.length > 0
                              ? [...current.deliveryPlatforms]
                              : [...DEFAULT_DELIVERY_PLATFORMS];
                          list.splice(index, 1);
                          return { ...current, deliveryPlatforms: list };
                        });
                      };
                      const addPlatform = () => {
                        const palette = ['#eab308', '#16a34a', '#dc2626', '#2563eb', '#9333ea', '#ea580c', '#0d9488'];
                        const nextColor = palette[platforms.length % palette.length];
                        const newPlatform: DeliveryPlatform = {
                          id: `platform-${Date.now()}`,
                          name: '',
                          nameAr: '',
                          color: nextColor,
                          commissionPercent: 20,
                          commissionVatPercent: 15,
                          priceMarkupPercent: 0,
                          enabled: true,
                        };
                        setForm((current) => ({
                          ...current,
                          deliveryPlatforms: [
                            ...(current.deliveryPlatforms && current.deliveryPlatforms.length > 0
                              ? current.deliveryPlatforms
                              : DEFAULT_DELIVERY_PLATFORMS),
                            newPlatform,
                          ],
                        }));
                      };
                      return (
                        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h4 className="text-xs font-bold text-slate-900">
                                {isRtl ? 'منصات التوصيل المفعّلة' : 'Configured Delivery Platforms'}
                              </h4>
                              <p className="text-[11px] text-slate-500">
                                {isRtl
                                  ? 'حدد نسبة العمولة والزيادة التلقائية للسعر لكل تطبيق. يمكنك أيضاً تحديد سعر مخصص لكل منتج من شاشة المخزون.'
                                  : 'Set each app’s commission %, VAT on commission, and optional menu markup %. You can also override prices per product in Inventory.'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={addPlatform}
                              className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 transition-colors"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>{isRtl ? 'إضافة منصة' : 'Add Platform'}</span>
                            </button>
                          </div>

                          <div className="space-y-2">
                            {platforms.map((platform, idx) => (
                              <div
                                key={platform.id}
                                className={`grid grid-cols-1 gap-2 rounded-xl border bg-white p-2.5 sm:grid-cols-12 sm:items-center ${
                                  platform.enabled ? 'border-slate-200' : 'border-slate-200/70 opacity-65'
                                }`}
                              >
                                <div className="flex items-center gap-2 sm:col-span-3">
                                  <input
                                    type="checkbox"
                                    checked={platform.enabled}
                                    onChange={(e) => updatePlatform(idx, { enabled: e.target.checked })}
                                    className="h-4 w-4 shrink-0 rounded accent-blue-700"
                                    title={isRtl ? 'تفعيل / تعطيل' : 'Enable / Disable'}
                                  />
                                  <input
                                    type="color"
                                    value={platform.color || '#3b82f6'}
                                    onChange={(e) => updatePlatform(idx, { color: e.target.value })}
                                    className="h-7 w-7 shrink-0 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                                    title={isRtl ? 'لون الشارة' : 'Badge Color'}
                                  />
                                  <input
                                    type="text"
                                    value={platform.name}
                                    onChange={(e) => updatePlatform(idx, { name: e.target.value })}
                                    placeholder={isRtl ? 'الاسم (إنجليزي)' : 'Platform name'}
                                    className="w-full min-w-0 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                                  />
                                </div>
                                <div className="sm:col-span-2">
                                  <input
                                    type="text"
                                    dir="rtl"
                                    value={platform.nameAr || ''}
                                    onChange={(e) => updatePlatform(idx, { nameAr: e.target.value })}
                                    placeholder="الاسم بالعربي"
                                    className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                                  />
                                </div>
                                <div className="grid grid-cols-3 gap-1.5 sm:col-span-6">
                                  <label className="block">
                                    <span className="block text-[9px] font-medium text-slate-500">
                                      {isRtl ? 'العمولة %' : 'Comm. %'}
                                    </span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      step="0.5"
                                      value={platform.commissionPercent}
                                      onChange={(e) =>
                                        updatePlatform(idx, {
                                          commissionPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                        })
                                      }
                                      className="w-full rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                                    />
                                  </label>
                                  <label className="block">
                                    <span className="block text-[9px] font-medium text-slate-500">
                                      {isRtl ? 'ضريبة العمولة %' : 'Comm. VAT %'}
                                    </span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      step="0.5"
                                      value={platform.commissionVatPercent}
                                      onChange={(e) =>
                                        updatePlatform(idx, {
                                          commissionVatPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                        })
                                      }
                                      className="w-full rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                                    />
                                  </label>
                                  <label className="block">
                                    <span className="block text-[9px] font-medium text-slate-500">
                                      {isRtl ? 'زيادة السعر %' : 'Markup %'}
                                    </span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={200}
                                      step="0.5"
                                      value={platform.priceMarkupPercent}
                                      onChange={(e) =>
                                        updatePlatform(idx, {
                                          priceMarkupPercent: Math.max(0, Math.min(200, Number(e.target.value) || 0)),
                                        })
                                      }
                                      className="w-full rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                                    />
                                  </label>
                                </div>
                                <div className="flex justify-end sm:col-span-1">
                                  <button
                                    type="button"
                                    onClick={() => removePlatform(idx)}
                                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                    title={isRtl ? 'حذف المنصة' : 'Remove platform'}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                  )}

                  {activeSettingsSection === 'general' && (
                  <div className="settings-item-row settings-toggle-row">
                    <div className="settings-item-copy">
                      <span className="font-semibold text-slate-900 block">
                        Audio Beep Feedback on Barcode Scan
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Synthesizes a short POS scan tone via Web Audio API whenever an item is added to the cart.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label="Audio Beep Feedback on Barcode Scan"
                      aria-checked={form.barcodeScanBeep}
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          barcodeScanBeep: !current.barcodeScanBeep,
                        }))
                      }
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                        form.barcodeScanBeep ? 'bg-blue-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                          isRtl ? 'right-0.5' : 'left-0.5'
                        } ${
                          form.barcodeScanBeep
                            ? isRtl
                              ? '-translate-x-4'
                              : 'translate-x-4'
                            : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  )}
                  </div>
                </section>
                )}

                {activeSettingsSection === 'billing' && (
                  <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                    <h3 className="text-sm font-semibold text-slate-900">
                      {isRtl ? 'ترقيم الفواتير' : 'Invoice Numbering'}
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-slate-600">
                      {isRtl
                        ? 'يتم إصدار أرقام فواتير المبيعات تلقائياً والتحقق من تفردها عند إتمام البيع.'
                        : 'Sales invoice numbers are issued automatically and checked for uniqueness when a sale is completed.'}
                    </p>
                  </section>
                )}

                {activeSettingsSection === 'print' && (
                  <div className={printDocumentOnly ? 'flex flex-1 flex-col gap-2' : 'space-y-4'}>
                    {/* Enable KOT & KOT Printer Selection */}
                    {!printDocumentOnly && (
                    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
                      <div className="flex items-center justify-between gap-4">
                        <label htmlFor="enable-kot-toggle" className="cursor-pointer">
                          <span className="block text-sm font-semibold text-slate-900">
                            {isRtl ? 'تفعيل طلب المطبخ (KOT)' : 'Enable KOT'}
                          </span>
                        </label>
                        <input
                          id="enable-kot-toggle"
                          type="checkbox"
                          checked={Boolean(form.enableKot)}
                          onChange={(e) => setForm((cur) => ({ ...cur, enableKot: e.target.checked }))}
                          className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
                        />
                      </div>

                      {form.enableKot && (
                        <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
                          <label htmlFor="kot-printer-select" className="text-xs font-semibold text-slate-700">
                            {isRtl ? 'طابعة KOT' : 'KOT Printer'}
                          </label>
                          <div className="flex items-center gap-2 sm:w-80">
                            <select
                              id="kot-printer-select"
                              value={form.kotPrinter || ''}
                              onChange={(e) => {
                                const printerName = e.target.value;
                                setForm((cur) => {
                                  const kotFormat = getPrintDocumentFormat(cur, 'kot', cur.paperWidth || '80mm');
                                  const existingKotProfile = cur.printDocumentProfiles?.kot?.[kotFormat];
                                  const kotTemplates = getPrintTemplates('kot', kotFormat);
                                  return {
                                    ...cur,
                                    kotPrinter: printerName || undefined,
                                    printDocumentProfiles: {
                                      ...cur.printDocumentProfiles,
                                      kot: {
                                        ...cur.printDocumentProfiles?.kot,
                                        [kotFormat]: {
                                          templateId: existingKotProfile?.templateId || kotTemplates[0]?.id || '',
                                          printerName: printerName || undefined,
                                          printerMode: printerName ? 'saved-printer' : 'system-default',
                                        },
                                      },
                                    },
                                  };
                                });
                              }}
                              className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-emerald-600"
                            >
                              <option value="">
                                {isRtl ? 'الطابعة الافتراضية للنظام' : 'System Default Printer'}
                              </option>
                              {availablePrinters.map((printer) => (
                                <option key={printer.name} value={printer.name}>
                                  {printer.displayName || printer.name}
                                </option>
                              ))}
                              {form.kotPrinter && !availablePrinters.some((p) => p.name === form.kotPrinter) && (
                                <option value={form.kotPrinter}>{form.kotPrinter}</option>
                              )}
                            </select>
                            {window.electronAPI?.listPrinters && (
                              <button
                                type="button"
                                onClick={() => void loadPrinters()}
                                disabled={loadingPrinters}
                                title={isRtl ? 'تحديث الطابعات' : 'Refresh printers'}
                                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                              >
                                <RefreshCw className={`h-3.5 w-3.5 ${loadingPrinters ? 'animate-spin' : ''}`} />
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-3">
                        <label htmlFor="enable-cash-receipt-toggle" className="cursor-pointer">
                          <span className="block text-sm font-semibold text-slate-900">
                            {isRtl ? 'تفعيل الإيصال النقدي / البنكي' : 'Enable Cash / Bank Receipt'}
                          </span>
                        </label>
                        <input
                          id="enable-cash-receipt-toggle"
                          type="checkbox"
                          checked={Boolean(form.enableCashReceipt)}
                          onChange={(e) => setForm((cur) => ({ ...cur, enableCashReceipt: e.target.checked }))}
                          className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
                        />
                      </div>
                    </section>
                    )}

                    {/* Voucher-wise Template, Printer & Preview */}
                    <section
                      className={
                        printDocumentOnly
                          ? 'flex flex-1 flex-col space-y-2'
                          : 'rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3'
                      }
                    >
                      {!printDocumentOnly && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                          <div className="flex items-center gap-2">
                            <Printer className="h-4 w-4 text-emerald-700" />
                            <h3 className="text-sm font-semibold text-slate-900">
                              {isRtl ? 'قوالب وطابعات السندات' : 'Voucher Templates & Printers'}
                            </h3>
                          </div>
                          {window.electronAPI?.listPrinters && (
                            <button
                              type="button"
                              onClick={() => void loadPrinters()}
                              disabled={loadingPrinters}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                            >
                              <RefreshCw className={`h-3.5 w-3.5 ${loadingPrinters ? 'animate-spin' : ''}`} />
                              {isRtl ? 'تحديث الطابعات' : 'Refresh Printers'}
                            </button>
                          )}
                        </div>
                      )}

                      {voucherPreviewError && (
                        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                          {voucherPreviewError}
                        </p>
                      )}

                      <div
                        className={
                          printDocumentOnly
                            ? 'flex flex-1 flex-col divide-y divide-slate-100'
                            : 'divide-y divide-slate-100'
                        }
                      >
                        {PRINT_DOCUMENT_OPTIONS.filter(
                          (option) =>
                            printDocumentOnly
                              ? option.id === printDocumentOnly
                              : (option.id !== 'kot' || Boolean(form.enableKot)) &&
                                ((option.id !== 'cash-receipt' && option.id !== 'bank-receipt') || Boolean(form.enableCashReceipt))
                        ).map((option) => {
                          const supportedFormats = getPrintFormats(option.id);
                          const defaultFallbackFormat: PaperWidth =
                            appScreenMode === 'flyerp' &&
                            (option.id === 'sales-invoice' || option.id === 'cash-receipt' || option.id === 'bank-receipt')
                              ? 'A4'
                              : form.paperWidth || '80mm';
                          const activeFormat = getPrintDocumentFormat(
                            form,
                            option.id,
                            defaultFallbackFormat
                          );
                          const templates = getPrintTemplates(option.id, activeFormat);
                          const currentProfile = form.printDocumentProfiles?.[option.id]?.[activeFormat];
                          const selectedTemplateId = templates.some((t) => t.id === currentProfile?.templateId)
                            ? currentProfile!.templateId
                            : (templates[0]?.id || '');
                          const selectedPrinter = currentProfile?.printerName || '';
                          const label = option.label;
                          const isPreviewLoading = voucherPreviewLoading === option.id;
                          const isExpanded = expandedVoucher === option.id;
                          const resolvedMargins = resolveInvoiceMarginsMm(
                            activeFormat,
                            currentProfile?.marginsMm ?? form.invoiceMarginsMm
                          );
                          const logoEnabled = currentProfile?.enableLogo !== undefined
                            ? currentProfile.enableLogo
                            : form.invoiceShowStoreLogo !== false;
                          const logoPreviewUrl = currentProfile?.logoDataUrl || form.storeLogoDataUrl;
                          const englishEnabled = currentProfile?.enableEnglish !== false;
                          const arabicEnabled = currentProfile?.enableArabic !== false;
                          const footerEn = currentProfile?.footer ?? '';
                          const footerAr = currentProfile?.footerAr ?? '';
                          const selectedInvoiceBankAccount = bankAccounts.find(
                            (account) => account.id === form.invoiceBankAccountId
                          );

                          const updateProfile = (patch: Partial<NonNullable<typeof currentProfile>>) => {
                            setForm((cur) => ({
                              ...cur,
                              printDocumentProfiles: {
                                ...cur.printDocumentProfiles,
                                [option.id]: {
                                  ...cur.printDocumentProfiles?.[option.id],
                                  [activeFormat]: {
                                    ...cur.printDocumentProfiles?.[option.id]?.[activeFormat],
                                    templateId:
                                      patch.templateId ??
                                      cur.printDocumentProfiles?.[option.id]?.[activeFormat]?.templateId ??
                                      selectedTemplateId,
                                    ...patch,
                                  },
                                },
                              },
                            }));
                          };

                          const handleProfileLogoPick = async (
                            event: React.ChangeEvent<HTMLInputElement>
                          ) => {
                            const input = event.currentTarget;
                            const file = input.files?.[0];
                            input.value = '';
                            if (!file) return;
                            if (!STORE_LOGO_MIME_TYPES.has(file.type)) {
                              setVoucherPreviewError(isRtl
                                ? 'اختر صورة بصيغة PNG أو JPEG أو WebP.'
                                : 'Choose a PNG, JPEG, or WebP image.');
                              return;
                            }
                            if (file.size > MAX_STORE_LOGO_FILE_SIZE) {
                              setVoucherPreviewError(isRtl
                                ? 'يجب ألا يتجاوز حجم الصورة 1 ميجابايت.'
                                : 'The image must be 1 MB or smaller.');
                              return;
                            }
                            try {
                              const dataUrl = await readImageDataUrl(file);
                              setVoucherPreviewError(null);
                              updateProfile({
                                logoDataUrl: dataUrl,
                                enableLogo: true,
                              });
                            } catch (err) {
                              setVoucherPreviewError(err instanceof Error ? err.message : 'Could not load image.');
                            }
                          };

                          return (
                            <div
                              key={option.id}
                              className={
                                printDocumentOnly
                                  ? 'flex flex-1 flex-col py-1'
                                  : 'py-2.5 first:pt-1 last:pb-1'
                              }
                            >
                              <div
                                className={
                                  printDocumentOnly
                                    ? 'grid grid-cols-2 items-center gap-2'
                                    : 'grid grid-cols-1 items-center gap-2.5 lg:grid-cols-[minmax(160px,1.1fr)_minmax(160px,1.2fr)_minmax(160px,1.2fr)_auto]'
                                }
                              >
                                <button
                                  type="button"
                                  onClick={() => setExpandedVoucher(isExpanded ? null : option.id)}
                                  aria-expanded={isExpanded}
                                  className="flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1.5 text-start transition-colors hover:bg-emerald-50/70"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="h-4 w-4 shrink-0 text-emerald-700" />
                                  ) : (
                                    <ChevronRight className={`h-4 w-4 shrink-0 text-slate-400 ${isRtl ? 'rotate-180' : ''}`} />
                                  )}
                                  <span className="truncate text-xs font-semibold text-slate-900">
                                    {label}
                                  </span>
                                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                                    {activeFormat}
                                  </span>
                                </button>

                                <select
                                  aria-label={`${label} template`}
                                  value={selectedTemplateId}
                                  onChange={(e) => updateProfile({ templateId: e.target.value })}
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-emerald-600"
                                >
                                  {templates.map((template) => (
                                    <option key={template.id} value={template.id}>
                                      {template.label}
                                    </option>
                                  ))}
                                </select>

                                <select
                                  aria-label={`${label} printer`}
                                  value={selectedPrinter}
                                  onChange={(e) => {
                                    const nextPrinter = e.target.value;
                                    setForm((cur) => ({
                                      ...cur,
                                      ...(option.id === 'kot' ? { kotPrinter: nextPrinter || undefined } : {}),
                                      printDocumentProfiles: {
                                        ...cur.printDocumentProfiles,
                                        [option.id]: {
                                          ...cur.printDocumentProfiles?.[option.id],
                                          [activeFormat]: {
                                            ...cur.printDocumentProfiles?.[option.id]?.[activeFormat],
                                            templateId: selectedTemplateId,
                                            printerName: nextPrinter || undefined,
                                            printerMode: nextPrinter ? 'saved-printer' : 'system-default',
                                          },
                                        },
                                      },
                                    }));
                                  }}
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-emerald-600"
                                >
                                  <option value="">
                                    {isRtl ? 'الطابعة الافتراضية' : 'System Default'}
                                  </option>
                                  {availablePrinters.map((printer) => (
                                    <option key={printer.name} value={printer.name}>
                                      {printer.displayName || printer.name}
                                    </option>
                                  ))}
                                  {selectedPrinter && !availablePrinters.some((p) => p.name === selectedPrinter) && (
                                    <option value={selectedPrinter}>{selectedPrinter}</option>
                                  )}
                                </select>

                                <button
                                  type="button"
                                  disabled={isPreviewLoading || !selectedTemplateId}
                                  onClick={() => void handlePreviewVoucher(option.id, label, activeFormat, selectedTemplateId)}
                                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                                >
                                  {isPreviewLoading ? (
                                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Eye className="h-3.5 w-3.5" />
                                  )}
                                  <span>{isRtl ? 'معاينة' : 'Preview'}</span>
                                </button>
                              </div>

                              {isExpanded && (
                                <div
                                  className={
                                    printDocumentOnly
                                      ? 'mt-2 flex flex-1 flex-col justify-between gap-3'
                                      : 'mt-3 rounded-xl border border-emerald-200/80 bg-emerald-50/30 p-3.5 space-y-4'
                                  }
                                >
                                  {/* Paper Type & Margins */}
                                  <div
                                    className={
                                      printDocumentOnly
                                        ? 'grid grid-cols-2 gap-3'
                                        : 'grid grid-cols-1 gap-4 md:grid-cols-2'
                                    }
                                  >
                                    <div
                                      className={
                                        printDocumentOnly
                                          ? 'space-y-2.5'
                                          : 'rounded-lg border border-slate-200 bg-white p-3 space-y-2.5'
                                      }
                                    >
                                      <label className="block text-xs font-semibold text-slate-900">
                                        {isRtl ? 'نوع الورق' : 'Paper Type'}
                                      </label>
                                      <select
                                        aria-label={`${label} paper type`}
                                        value={activeFormat}
                                        onChange={(e) => {
                                          const nextFormat = e.target.value as PaperWidth;
                                          setForm((cur) => ({
                                            ...cur,
                                            printDocumentFormats: {
                                              ...cur.printDocumentFormats,
                                              [option.id]: nextFormat,
                                            },
                                          }));
                                        }}
                                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-emerald-600"
                                      >
                                        {supportedFormats.map((fmt) => (
                                          <option key={fmt} value={fmt}>{fmt}</option>
                                        ))}
                                      </select>
                                      {activeFormat === 'Custom' && (
                                        <div className="grid grid-cols-2 gap-2 pt-1">
                                          <label className="block text-[11px] font-medium text-slate-600">
                                            {isRtl ? 'العرض (مم)' : 'Width (mm)'}
                                            <input
                                              type="number"
                                              min={48}
                                              max={420}
                                              value={currentProfile?.customWidthMm ?? 210}
                                              onChange={(e) => updateProfile({
                                                customWidthMm: Math.min(420, Math.max(48, Number(e.target.value) || 210)),
                                              })}
                                              className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-emerald-600"
                                            />
                                          </label>
                                          <label className="block text-[11px] font-medium text-slate-600">
                                            {isRtl ? 'الارتفاع (مم)' : 'Height (mm)'}
                                            <input
                                              type="number"
                                              min={60}
                                              max={594}
                                              value={currentProfile?.customHeightMm ?? 297}
                                              onChange={(e) => updateProfile({
                                                customHeightMm: Math.min(594, Math.max(60, Number(e.target.value) || 297)),
                                              })}
                                              className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-emerald-600"
                                            />
                                          </label>
                                        </div>
                                      )}
                                    </div>

                                    <div
                                      className={
                                        printDocumentOnly
                                          ? 'space-y-2.5'
                                          : 'rounded-lg border border-slate-200 bg-white p-3 space-y-2.5'
                                      }
                                    >
                                      <span className="block text-xs font-semibold text-slate-900">
                                        {isRtl ? 'الهوامش (مم)' : 'Margins (mm)'}
                                      </span>
                                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                        {([
                                          { key: 'top' as const, label: isRtl ? 'أعلى' : 'Top' },
                                          { key: 'right' as const, label: isRtl ? 'يمين' : 'Right' },
                                          { key: 'bottom' as const, label: isRtl ? 'أسفل' : 'Bottom' },
                                          { key: 'left' as const, label: isRtl ? 'يسار' : 'Left' },
                                        ]).map((side) => {
                                          const draftKey = `${option.id}:${activeFormat}:${side.key}`;
                                          const inputValue = marginDrafts[draftKey] ?? String(resolvedMargins[side.key]);
                                          return (
                                            <label key={side.key} className="block text-[11px] font-medium text-slate-600">
                                              {side.label}
                                              <input
                                                type="text"
                                                inputMode="decimal"
                                                value={inputValue}
                                                onChange={(e) => {
                                                  const raw = e.target.value;
                                                  if (!/^\d*\.?\d*$/.test(raw)) return;
                                                  setMarginDrafts((prev) => ({ ...prev, [draftKey]: raw }));
                                                  if (raw === '' || raw === '.') return;
                                                  const parsed = Number(raw);
                                                  if (!Number.isFinite(parsed)) return;
                                                  updateProfile({
                                                    marginsMm: {
                                                      ...resolvedMargins,
                                                      [side.key]: Math.min(100, Math.max(0, parsed)),
                                                    },
                                                  });
                                                }}
                                                onBlur={() => {
                                                  const raw = marginDrafts[draftKey];
                                                  if (raw !== undefined) {
                                                    const parsed = Number(raw);
                                                    const normalized = raw.trim() === '' || !Number.isFinite(parsed)
                                                      ? 0
                                                      : Math.min(100, Math.max(0, parsed));
                                                    updateProfile({
                                                      marginsMm: {
                                                        ...resolvedMargins,
                                                        [side.key]: normalized,
                                                      },
                                                    });
                                                    setMarginDrafts((prev) => {
                                                      const next = { ...prev };
                                                      delete next[draftKey];
                                                      return next;
                                                    });
                                                  }
                                                }}
                                                className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs text-slate-900 outline-none focus:border-emerald-600"
                                              />
                                            </label>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  </div>

                                  {/* Enable Logo & Choose Logo / Print Languages */}
                                  <div
                                    className={
                                      printDocumentOnly
                                        ? 'grid grid-cols-2 gap-3'
                                        : 'grid grid-cols-1 gap-4 md:grid-cols-2'
                                    }
                                  >
                                    <div
                                      className={
                                        printDocumentOnly
                                          ? 'space-y-2.5'
                                          : 'rounded-lg border border-slate-200 bg-white p-3 space-y-2.5'
                                      }
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <label
                                          htmlFor={`enable-logo-${option.id}`}
                                          className="cursor-pointer text-xs font-semibold text-slate-900"
                                        >
                                          {isRtl ? 'تفعيل الشعار' : 'Enable Logo'}
                                        </label>
                                        <input
                                          id={`enable-logo-${option.id}`}
                                          type="checkbox"
                                          checked={logoEnabled}
                                          onChange={(e) => updateProfile({ enableLogo: e.target.checked })}
                                          className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
                                        />
                                      </div>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                                          <Upload className="h-3.5 w-3.5" />
                                          <span>{isRtl ? 'اختيار الشعار' : 'Choose Logo'}</span>
                                          <input
                                            type="file"
                                            accept="image/png,image/jpeg,image/webp"
                                            className="sr-only"
                                            onChange={(e) => void handleProfileLogoPick(e)}
                                          />
                                        </label>
                                        {currentProfile?.logoDataUrl && (
                                          <button
                                            type="button"
                                            onClick={() => updateProfile({ logoDataUrl: undefined })}
                                            className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                                          >
                                            {isRtl ? 'إزالة' : 'Remove'}
                                          </button>
                                        )}
                                        {logoEnabled && logoPreviewUrl && (
                                          <img
                                            src={logoPreviewUrl}
                                            alt=""
                                            className="h-9 max-w-[110px] rounded border border-slate-200 bg-white object-contain p-0.5"
                                          />
                                        )}
                                      </div>
                                    </div>

                                    <div
                                      className={
                                        printDocumentOnly
                                          ? 'space-y-2.5'
                                          : 'rounded-lg border border-slate-200 bg-white p-3 space-y-2.5'
                                      }
                                    >
                                      <span className="block text-xs font-semibold text-slate-900">
                                        {isRtl ? 'لغة الطباعة' : 'Print Languages'}
                                      </span>
                                      <div className="space-y-2">
                                        <label
                                          htmlFor={`enable-english-${option.id}`}
                                          className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-slate-700"
                                        >
                                          <span>{isRtl ? 'تفعيل الإنجليزية' : 'Enable English'}</span>
                                          <input
                                            id={`enable-english-${option.id}`}
                                            type="checkbox"
                                            checked={englishEnabled}
                                            onChange={(e) => {
                                              const nextEnglish = e.target.checked;
                                              updateProfile({
                                                enableEnglish: nextEnglish,
                                                ...(!nextEnglish && !arabicEnabled ? { enableArabic: true } : {}),
                                              });
                                            }}
                                            className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
                                          />
                                        </label>
                                        <label
                                          htmlFor={`enable-arabic-${option.id}`}
                                          className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-slate-700"
                                        >
                                          <span>{isRtl ? 'تفعيل العربية' : 'Enable Arabic'}</span>
                                          <input
                                            id={`enable-arabic-${option.id}`}
                                            type="checkbox"
                                            checked={arabicEnabled}
                                            onChange={(e) => {
                                              const nextArabic = e.target.checked;
                                              updateProfile({
                                                enableArabic: nextArabic,
                                                ...(!nextArabic && !englishEnabled ? { enableEnglish: true } : {}),
                                              });
                                            }}
                                            className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
                                          />
                                        </label>
                                      </div>
                                    </div>
                                  </div>

                                  {/* Invoice Footer */}
                                  <div
                                    className={
                                      printDocumentOnly
                                        ? 'space-y-2.5'
                                        : 'rounded-lg border border-slate-200 bg-white p-3 space-y-2.5'
                                    }
                                  >
                                    <span className="block text-xs font-semibold text-slate-900">
                                      {isRtl ? 'تذييل الفاتورة' : 'Invoice Footer'}
                                    </span>
                                    <div
                                      className={
                                        printDocumentOnly
                                          ? 'grid grid-cols-2 gap-2'
                                          : 'grid grid-cols-1 gap-2.5 sm:grid-cols-2'
                                      }
                                    >
                                      <input
                                        type="text"
                                        value={footerEn}
                                        onChange={(e) => updateProfile({ footer: e.target.value })}
                                        placeholder={isRtl ? 'تذييل بالإنجليزية...' : 'Footer text (English)...'}
                                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-emerald-600"
                                      />
                                      <input
                                        type="text"
                                        dir="rtl"
                                        value={footerAr}
                                        onChange={(e) => updateProfile({ footerAr: e.target.value })}
                                        placeholder={isRtl ? 'تذييل بالعربية...' : 'Footer text (Arabic)...'}
                                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-emerald-600"
                                      />
                                    </div>
                                  </div>

                                  {option.id === 'sales-invoice' && (
                                    <section
                                      className={
                                        printDocumentOnly
                                          ? 'space-y-2.5'
                                          : 'rounded-lg border border-slate-200 bg-white p-3 space-y-2.5'
                                      }
                                    >
                                      <div className="flex items-start justify-between gap-3">
                                        <div>
                                          <span className="block text-xs font-semibold text-slate-900">
                                            {isRtl ? 'التفاصيل البنكية' : 'Bank Details'}
                                          </span>
                                          <p className="mt-1 text-[11px] text-slate-500">
                                            {isRtl
                                              ? 'تظهر في فواتير المبيعات A4 عند تفعيلها، وفقط للحقول المعبأة.'
                                              : 'Printed on A4 sales invoices when enabled; empty fields are omitted.'}
                                          </p>
                                        </div>
                                        <label
                                          htmlFor="invoice-bank-details-enabled"
                                          className="flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium text-slate-700"
                                        >
                                          <span>{isRtl ? 'إظهار في الفاتورة' : 'Show on invoices'}</span>
                                          <input
                                            id="invoice-bank-details-enabled"
                                            type="checkbox"
                                            checked={form.invoiceShowBankDetails === true}
                                            onChange={(event) =>
                                              setForm((cur) => ({
                                                ...cur,
                                                invoiceShowBankDetails: event.target.checked,
                                              }))
                                            }
                                            className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
                                          />
                                        </label>
                                      </div>
                                      {form.invoiceShowBankDetails === true && (
                                        <div className="space-y-2.5">
                                          <label className="block text-[11px] font-medium text-slate-600">
                                            {isRtl ? 'اختيار حساب من قسم الحسابات البنكية' : 'Select an account from Banking'}
                                            <select
                                              aria-label={isRtl ? 'الحساب البنكي للفاتورة' : 'Invoice bank account'}
                                              value={form.invoiceBankAccountId == null
                                                ? ''
                                                : String(form.invoiceBankAccountId)}
                                              onChange={(event) => {
                                                const selectedAccount = bankAccounts.find(
                                                  (account) => String(account.id) === event.target.value
                                                );
                                                setForm((cur) => ({
                                                  ...cur,
                                                  invoiceBankAccountId: selectedAccount?.id ?? null,
                                                  ...(selectedAccount
                                                    ? {
                                                        invoiceBankAccountName: selectedAccount.name,
                                                        invoiceBankName: selectedAccount.bankName,
                                                        invoiceBankAccountNumber: selectedAccount.accountNumber,
                                                      }
                                                    : {}),
                                                }));
                                              }}
                                              className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-emerald-600"
                                            >
                                              <option value="">
                                                {isRtl ? 'إدخال التفاصيل يدويًا' : 'Enter details manually'}
                                              </option>
                                              {form.invoiceBankAccountId != null && !selectedInvoiceBankAccount && (
                                                <option value={String(form.invoiceBankAccountId)} disabled>
                                                  {isRtl
                                                    ? 'الحساب المحفوظ غير متاح'
                                                    : 'Previously selected account unavailable'}
                                                </option>
                                              )}
                                              {bankAccounts.map((account) => (
                                                <option key={account.id} value={String(account.id)}>
                                                  {[
                                                    account.name,
                                                    account.bankName,
                                                    account.accountNumber,
                                                  ].filter(Boolean).join(' · ')}
                                                </option>
                                              ))}
                                            </select>
                                          </label>
                                          {bankAccounts.length === 0 && (
                                            <p className="text-[11px] text-slate-500">
                                              {isRtl
                                                ? 'لا توجد حسابات بنكية. أضف حسابًا من قسم الحسابات البنكية أو أدخل التفاصيل يدويًا.'
                                                : 'No bank accounts found. Add one in Banking or enter the details manually.'}
                                            </p>
                                          )}
                                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                            <label className="block text-[11px] font-medium text-slate-600">
                                              {isRtl ? 'اسم الحساب' : 'Account name'}
                                              <input
                                                type="text"
                                                maxLength={120}
                                                autoComplete="off"
                                                readOnly={Boolean(selectedInvoiceBankAccount)}
                                                value={form.invoiceBankAccountName || ''}
                                                onChange={(event) =>
                                                  setForm((cur) => ({
                                                    ...cur,
                                                    invoiceBankAccountName: event.target.value,
                                                  }))
                                                }
                                                className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-emerald-600 read-only:bg-slate-50"
                                              />
                                            </label>
                                            <label className="block text-[11px] font-medium text-slate-600">
                                              {isRtl ? 'اسم البنك' : 'Bank name'}
                                              <input
                                                type="text"
                                                maxLength={120}
                                                autoComplete="off"
                                                readOnly={Boolean(selectedInvoiceBankAccount)}
                                                value={form.invoiceBankName || ''}
                                                onChange={(event) =>
                                                  setForm((cur) => ({
                                                    ...cur,
                                                    invoiceBankName: event.target.value,
                                                  }))
                                                }
                                                className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-emerald-600 read-only:bg-slate-50"
                                              />
                                            </label>
                                            <label className="block text-[11px] font-medium text-slate-600">
                                              {isRtl ? 'رقم الحساب / الآيبان' : 'Account number / IBAN'}
                                              <input
                                                type="text"
                                                dir="ltr"
                                                maxLength={50}
                                                autoComplete="off"
                                                readOnly={Boolean(selectedInvoiceBankAccount)}
                                                value={form.invoiceBankAccountNumber || ''}
                                                onChange={(event) =>
                                                  setForm((cur) => ({
                                                    ...cur,
                                                    invoiceBankAccountNumber: event.target.value,
                                                  }))
                                                }
                                                className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-emerald-600 read-only:bg-slate-50"
                                              />
                                            </label>
                                            <label className="block text-[11px] font-medium text-slate-600">
                                              {isRtl ? 'رمز سويفت / BIC (اختياري)' : 'SWIFT/BIC (optional)'}
                                              <input
                                                type="text"
                                                dir="ltr"
                                                maxLength={11}
                                                autoComplete="off"
                                                value={form.invoiceBankSwiftBic || ''}
                                                onChange={(event) =>
                                                  setForm((cur) => ({
                                                    ...cur,
                                                    invoiceBankSwiftBic: event.target.value,
                                                  }))
                                                }
                                                className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-emerald-600"
                                              />
                                            </label>
                                          </div>
                                        </div>
                                      )}
                                    </section>
                                  )}

                                  {/* Save Button */}
                                  {!printDocumentOnly && (
                                  <div className="flex items-center justify-end gap-2">
                                    {savedNotice && (
                                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                        <Check className="h-3.5 w-3.5" />
                                        {isRtl ? 'تم الحفظ' : 'Saved'}
                                      </span>
                                    )}
                                    <button
                                      type="submit"
                                      disabled={saving}
                                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-800 disabled:opacity-60"
                                    >
                                      <Save className="h-3.5 w-3.5" />
                                      {saving
                                        ? (isRtl ? 'جارٍ الحفظ…' : 'Saving…')
                                        : (isRtl ? 'حفظ' : 'Save')}
                                    </button>
                                  </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>

                    {voucherPreview && (
                      <div
                        className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6"
                        role="dialog"
                        aria-modal="true"
                        onClick={(event) => {
                          if (event.target === event.currentTarget) setVoucherPreview(null);
                        }}
                      >
                        <div className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
                          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
                            <h3 className="text-sm font-bold text-slate-900">
                              {voucherPreview.title}
                            </h3>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={voucherPreviewPrinting}
                                onClick={async () => {
                                  setVoucherPreviewPrinting(true);
                                  try {
                                    await printTemplateJob({ ...voucherPreview.job, silent: false });
                                  } finally {
                                    setVoucherPreviewPrinting(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                <Printer className="h-3.5 w-3.5" />
                                {isRtl ? 'طباعة' : 'Print'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setVoucherPreview(null)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                                aria-label={isRtl ? 'إغلاق' : 'Close'}
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                          <div className="min-h-0 flex-1 overflow-auto bg-slate-200/80 p-5">
                            <div className="mx-auto flex justify-center">
                              <PrintPreviewFrame
                                job={voucherPreview.job}
                                title={voucherPreview.title}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {(activeSettingsSection === 'zatca' || activeSettingsSection === 'zatca-settings') && (
              <EInvoiceSettingsSection
                part={activeSettingsSection === 'zatca-settings' ? 'settings' : 'einvoice'}
                form={form}
                setForm={setForm}
                isRtl={isRtl}
                zatcaPhase2Active={Boolean(zatcaPhase2Active)}
                onOpenBusiness={() => onActiveSectionChange('business')}
                onZatcaStatusChange={setZatcaPhase2Active}
              />
            )}

            {activeSettingsSection === 'voucher-numbers' && (
              <VoucherNumberSettingsSection form={form} setForm={setForm} isRtl={isRtl} />
            )}

            {activeSettingsSection === 'business' && !isBusinessEditing && (
              <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                      <Store className="h-4 w-4 text-blue-700" />
                      {isRtl ? 'ملخص بيانات النشاط التجاري' : 'Business Details Summary'}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      {isRtl
                        ? 'مراجعة بيانات النشاط التجاري المحفوظة.'
                        : 'Review your saved business profile and contact details.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      businessEditSnapshotRef.current = form;
                      setSettingsSaveError(null);
                      setIsBusinessEditing(true);
                    }}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                    {isRtl
                      ? settings.storeName || settings.crNumber
                        ? 'تعديل بيانات النشاط'
                        : 'إعداد بيانات النشاط'
                      : settings.storeName || settings.crNumber
                        ? 'Edit Business Details'
                        : 'Set Up Business Details'}
                  </button>
                </div>

                <div className="flex flex-col gap-4 border-t border-slate-200 pt-4 sm:flex-row">
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-2">
                    {settings.storeLogoDataUrl ? (
                      <img
                        src={settings.storeLogoDataUrl}
                        alt={isRtl ? 'شعار المتجر' : 'Store logo'}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <Store className="h-8 w-8 text-slate-300" aria-hidden="true" />
                    )}
                  </div>
                  <dl className="grid min-w-0 flex-1 grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                    {([
                      [isRtl ? 'اسم المتجر (English)' : 'Store Name (English)', settings.storeName],
                      [isRtl ? 'اسم المتجر بالعربية' : 'Store Name (Arabic)', settings.storeNameAr],
                      [isRtl ? 'رقم السجل التجاري' : 'CR Number', settings.crNumber],
                      [isRtl ? 'الرقم الضريبي' : 'VAT Number', settings.taxId],
                      [isRtl ? 'رقم المبنى' : 'Building Number', settings.buildingNo],
                      [isRtl ? 'الرقم الإضافي' : 'Additional Number', settings.additionalNo],
                      [isRtl ? 'الشارع' : 'Street', settings.streetName],
                      [isRtl ? 'الحي' : 'District', settings.district],
                      [isRtl ? 'المدينة' : 'City', settings.city],
                      [isRtl ? 'المنطقة / المحافظة' : 'State / Province', settings.stateProvince],
                      [isRtl ? 'الرمز البريدي' : 'Postal Code', settings.postalCode],
                      [isRtl ? 'الدولة' : 'Country', settings.country],
                      [isRtl ? 'رقم الهاتف' : 'Phone Number', settings.phone],
                      [isRtl ? 'البريد الإلكتروني' : 'Email Address', settings.email],
                    ] as const)
                      .filter(([, value]) => typeof value === 'string' && value.trim().length > 0)
                      .map(([label, value]) => (
                        <div key={label} className="min-w-0">
                          <dt className="text-[11px] font-medium text-slate-500">{label}</dt>
                          <dd className="mt-0.5 break-words text-sm font-medium text-slate-900">{value}</dd>
                        </div>
                      ))}
                  </dl>
                </div>
              </section>
            )}

            {activeSettingsSection === 'business' && isBusinessEditing && (
              <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/50 p-3 sm:p-6">
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="business-edit-title"
                  className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
                >
                <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
                  <div>
                    <h2 id="business-edit-title" className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                      <Store className="h-4 w-4 text-blue-700" />
                      <span>{isRtl ? 'تعديل بيانات النشاط التجاري' : 'Edit Business Details'}</span>
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Business identity, contact details, and receipt branding for your store.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={cancelBusinessEdit}
                    className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {isRtl ? 'إلغاء' : 'Cancel'}
                  </button>
                </div>

                {settingsSaveError && (
                  <p className="mx-5 mt-3 text-xs text-red-600" role="alert">
                    {settingsSaveError}
                  </p>
                )}

                <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
                <div className="business-edit-fields">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-2">
                      {form.storeLogoDataUrl ? (
                        <img
                          src={form.storeLogoDataUrl}
                          alt={isRtl ? 'شعار المتجر' : 'Store logo'}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <Store className="h-8 w-8 text-slate-300" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-700">
                        {isRtl ? 'شعار المتجر' : 'Store Logo'}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                        {isRtl
                          ? 'يظهر الشعار في معاينة وطباعة الفواتير وطلبات المطبخ. PNG أو JPEG أو WebP، بحد أقصى 1 ميجابايت.'
                          : 'Shown on invoice and KOT previews and prints. PNG, JPEG, or WebP; maximum 1 MB.'}
                      </p>
                      <input
                        ref={storeLogoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(event) => void handleStoreLogoChange(event)}
                        className="hidden"
                        aria-label={isRtl ? 'اختيار شعار المتجر' : 'Choose store logo'}
                      />
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => storeLogoInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          {isRtl ? 'رفع الشعار' : 'Upload logo'}
                        </button>
                        {form.storeLogoDataUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setForm((current) => ({ ...current, storeLogoDataUrl: '' }));
                              setStoreLogoError(null);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {isRtl ? 'إزالة الشعار' : 'Remove logo'}
                          </button>
                        )}
                      </div>
                      {storeLogoError && (
                        <p role="alert" className="mt-2 text-xs font-medium text-red-700">
                          {storeLogoError}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="font-medium text-slate-700">
                        {isRtl ? 'حجم الشعار في الطباعة (مم)' : 'Logo Size on Prints (mm)'}
                      </label>
                      <span className="font-mono text-xs font-bold text-emerald-700">
                        {form.invoiceLogoSizeMm ?? 34} mm
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={12}
                        max={60}
                        step={1}
                        value={form.invoiceLogoSizeMm ?? 34}
                        onChange={(e) =>
                          setForm((cur) => ({ ...cur, invoiceLogoSizeMm: Number(e.target.value) }))
                        }
                        className="flex-1 accent-emerald-700"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(form.invoiceLogoSizeMm ?? 34)}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (!/^\d*$/.test(raw)) return;
                          if (raw === '') return;
                          const parsed = Number(raw);
                          if (Number.isFinite(parsed)) {
                            setForm((cur) => ({
                              ...cur,
                              invoiceLogoSizeMm: Math.min(60, Math.max(12, parsed)),
                            }));
                          }
                        }}
                        className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Store Name (English)</label>
                    <input
                      type="text"
                      value={form.storeName}
                      onChange={(e) => setForm({ ...form, storeName: e.target.value })}
                      placeholder="Enter store name"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label className="block font-medium text-slate-700">
                        Store Name (Arabic) / اسم المتجر بالعربية
                      </label>
                      <button
                        type="button"
                        disabled={translatingStoreNameAr || !form.storeName.trim()}
                        onClick={async () => {
                          setTranslatingStoreNameAr(true);
                          try {
                            const translated = await translateEnglishToArabic(form.storeName);
                            setForm((cur) => ({ ...cur, storeNameAr: translated }));
                          } catch {
                            // Ignore transient translation error
                          } finally {
                            setTranslatingStoreNameAr(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-45"
                      >
                        <Globe className={`h-3 w-3 ${translatingStoreNameAr ? 'animate-spin' : ''}`} />
                        <span>{isRtl ? 'ترجمة للعربية' : 'Translate to Arabic'}</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      dir="rtl"
                      value={form.storeNameAr || ''}
                      onChange={(e) => setForm({ ...form, storeNameAr: e.target.value })}
                      placeholder="أدخل اسم المتجر"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      CR Number / رقم السجل التجاري (10 digits)
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      value={form.crNumber || ''}
                      onChange={(e) => setForm({ ...form, crNumber: e.target.value })}
                      placeholder="Enter CR number"
                      className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      VAT Number / الرقم الضريبي (15 digits, ZATCA)
                    </label>
                    <input
                      type="text"
                      maxLength={15}
                      value={form.taxId}
                      onChange={(e) => setForm({ ...form, taxId: e.target.value })}
                      placeholder="Enter VAT number"
                      className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Building No / رقم المبنى</label>
                    <input
                      type="text"
                      value={form.buildingNo || ''}
                      onChange={(e) => setForm({ ...form, buildingNo: e.target.value })}
                      placeholder="Enter building number"
                      className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Additional Number / الرقم الإضافي</label>
                    <input
                      type="text"
                      value={form.additionalNo || ''}
                      onChange={(e) => setForm({ ...form, additionalNo: e.target.value })}
                      placeholder="Enter additional number"
                      className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Street Name / اسم الشارع</label>
                    <input
                      type="text"
                      value={form.streetName || ''}
                      onChange={(e) => setForm({ ...form, streetName: e.target.value })}
                      placeholder="Enter street name"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">District / الحي</label>
                    <input
                      type="text"
                      value={form.district || ''}
                      onChange={(e) => setForm({ ...form, district: e.target.value })}
                      placeholder="Enter district"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">City / المدينة</label>
                    <input
                      type="text"
                      value={form.city || ''}
                      onChange={(e) => setForm({ ...form, city: e.target.value })}
                      placeholder="Enter city"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      State / Province / الولاية أو المنطقة
                    </label>
                    <input
                      type="text"
                      value={form.stateProvince || ''}
                      onChange={(e) => setForm({ ...form, stateProvince: e.target.value })}
                      placeholder="Enter state or province"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Postal Code / الرمز البريدي</label>
                    <input
                      type="text"
                      maxLength={5}
                      value={form.postalCode || ''}
                      onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                      placeholder="Enter postal code"
                      className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label htmlFor="business-country" className="block font-medium text-slate-700 mb-1">
                      Country / الدولة
                    </label>
                    <select
                      id="business-country"
                      value={selectedBusinessCountry}
                      onChange={(e) => setForm({ ...form, country: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:outline-none focus:border-blue-700"
                    >
                      {!MIDDLE_EAST_COUNTRIES.some(
                        (country) =>
                          country.value.toLowerCase() === (form.country || '').trim().toLowerCase()
                      ) && form.country?.trim() && (
                        <option value={form.country}>{form.country}</option>
                      )}
                      <option value="" disabled>
                        {isRtl ? 'اختر الدولة' : 'Select country'}
                      </option>
                      {MIDDLE_EAST_COUNTRIES.map((country) => (
                        <option key={country.value} value={country.value}>
                          {isRtl ? country.labelAr : country.value}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Phone Number / رقم الهاتف</label>
                    <input
                      type="text"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="Enter phone number"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Email Address / البريد الإلكتروني
                    </label>
                    <input
                      type="email"
                      autoComplete="email"
                      value={form.email || ''}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="Enter email address"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Receipt Footer Notice (English)
                    </label>
                    <textarea
                      rows={2}
                      value={form.receiptFooter}
                      onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
                      placeholder="Thank you for your business!"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Receipt Footer Notice (Arabic) / تذييل الفاتورة بالعربية
                    </label>
                    <textarea
                      rows={2}
                      dir="rtl"
                      value={form.receiptFooterAr || ''}
                      onChange={(e) => setForm({ ...form, receiptFooterAr: e.target.value })}
                      placeholder="شكراً لتسوقكم معنا! البضاعة المباعة ترد خلال 7 أيام."
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>
                </div>
              </div>
                <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 px-5 py-4">
                  <button
                    type="button"
                    onClick={cancelBusinessEdit}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {isRtl ? 'إلغاء' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    form="settings-form"
                    disabled={saving}
                    className="settings-save-button"
                  >
                    {saving
                      ? (isRtl ? 'جارٍ الحفظ...' : 'Saving...')
                      : (isRtl ? 'حفظ بيانات النشاط' : 'Save Business Details')}
                  </button>
                </div>
                </div>
              </div>
            )}

            {/* SECTION: NETWORK & MULTI-TERMINAL LAN */}
            {activeSettingsSection === 'network' && <NetworkTerminalsSection />}

            {/* SECTION 5: DATABASE MAINTENANCE, BACKUP & RESTORE */}
            {activeSettingsSection === 'database' && (
              <div className="space-y-4">
                <div className="px-1">
                  <h2 className="text-[15px] font-semibold text-[#1f1f1f] flex items-center gap-2">
                    <Database className="w-4 h-4 text-[#0f6cbd]" />
                    <span>Database & Backup</span>
                  </h2>
                  <p className="text-xs text-[#666] mt-1">
                    Manage your local SQLite POS storage, create backups, restore archives, or reset to defaults.
                  </p>
                </div>

                {restoreNotice && (
                  <div
                    className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                      restoreNotice.includes('failed')
                        ? 'bg-red-50 border-red-200 text-red-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{restoreNotice}</span>
                  </div>
                )}

                {resetSuccessMessage && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center gap-2">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{resetSuccessMessage}</span>
                  </div>
                )}

                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        {isRtl ? 'جدولة النسخ الاحتياطي' : 'Backup Schedule'}
                      </h3>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {isRtl
                          ? 'اختر وقت إنشاء النسخ الاحتياطية وسلوك الإغلاق.'
                          : 'Choose when backups are created and how closing behaves.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveBackupConfiguration}
                      disabled={backupSettingsBusy || !window.electronAPI?.setBackupConfiguration}
                      className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {backupSettingsBusy
                        ? (isRtl ? 'جارٍ الحفظ...' : 'Saving...')
                        : (isRtl ? 'حفظ إعدادات النسخ' : 'Save Backup Settings')}
                    </button>
                  </div>
                  <div className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-3">
                    {([
                      {
                        value: 'on-close',
                        title: isRtl ? 'عند الإغلاق' : 'On Close',
                        description: isRtl
                          ? 'اسأل قبل الإغلاق لإنشاء نسخة احتياطية.'
                          : 'Ask to create a backup when closing.',
                      },
                      {
                        value: 'manual',
                        title: isRtl ? 'يدوي' : 'Manual',
                        description: isRtl
                          ? 'أنشئ النسخ الاحتياطية يدوياً فقط، دون سؤال عند الإغلاق.'
                          : 'Back up only when requested; no prompt on close.',
                      },
                      {
                        value: 'scheduled',
                        title: isRtl ? 'مجدول' : 'Scheduled',
                        description: isRtl
                          ? 'أنشئ نسخة يومياً في الوقت المحدد أثناء تشغيل التطبيق.'
                          : 'Back up daily at the selected time while the app is running.',
                      },
                    ] satisfies Array<{ value: BackupMode; title: string; description: string }>).map((option) => (
                      <label
                        key={option.value}
                        className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${
                          backupMode === option.value
                            ? 'border-blue-300 bg-blue-50'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        } ${!window.electronAPI?.setBackupConfiguration ? 'pointer-events-none opacity-50' : ''}`}
                      >
                        <input
                          type="radio"
                          name="backup-mode"
                          value={option.value}
                          checked={backupMode === option.value}
                          disabled={!window.electronAPI?.setBackupConfiguration || backupSettingsBusy}
                          onChange={() => setBackupMode(option.value)}
                          className="mt-0.5 accent-blue-700"
                        />
                        <span className="min-w-0">
                          <span className="block text-xs font-semibold text-slate-900">{option.title}</span>
                          <span className="mt-1 block text-[10px] leading-relaxed text-slate-600">
                            {option.description}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {backupMode === 'scheduled' && (
                    <label className="mt-4 flex items-center gap-3 text-xs font-semibold text-slate-700">
                      {isRtl ? 'وقت النسخ اليومي' : 'Daily backup time'}
                      <input
                        type="time"
                        value={scheduledBackupTime}
                        onChange={(event) => setScheduledBackupTime(event.target.value)}
                        disabled={!window.electronAPI?.setBackupConfiguration || backupSettingsBusy}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
                      />
                    </label>
                  )}
                  {!window.electronAPI?.isElectron && (
                    <p className="mt-3 text-[10px] text-slate-500">
                      {isRtl
                        ? 'إعدادات الجدولة متاحة في تطبيق سطح المكتب فقط.'
                        : 'Backup scheduling is available in the installed desktop app only.'}
                    </p>
                  )}
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <Database className="h-4 w-4 text-blue-700" />
                        {isRtl ? 'مجلد النسخ الاحتياطي' : 'Backup Folder'}
                      </h3>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {isRtl
                          ? 'تُحفظ النسخ التي تُنشأ عند إغلاق aptPOS في هذا المجلد.'
                          : 'Backups created when closing aptPOS are saved here.'}
                      </p>
                      <p className="mt-2 break-all rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                        {backupDirectory || (window.electronAPI?.isElectron ? 'Loading...' : 'Desktop app only')}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col gap-2 sm:w-44">
                      <button
                        type="button"
                        onClick={handleChooseBackupDirectory}
                        disabled={backupActionBusy || !window.electronAPI?.chooseBackupDirectory}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isRtl ? 'اختيار مجلد' : 'Choose Folder'}
                      </button>
                      <button
                        type="button"
                        onClick={handleCreateBackup}
                        disabled={backupActionBusy || !window.electronAPI?.createDatabaseBackup}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {backupActionBusy ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        {isRtl ? 'إنشاء نسخة الآن' : 'Back Up Now'}
                      </button>
                    </div>
                  </div>
                  {backupActionError && (
                    <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                      {backupActionError}
                    </p>
                  )}
                  {backupActionNotice && (
                    <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                      {backupActionNotice}
                    </p>
                  )}
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Globe className="h-4 w-4 text-blue-700" />
                        <h3 className="text-sm font-semibold text-slate-900">Google Drive</h3>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          googleDriveStatus?.connected
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}>
                          {googleDriveStatus?.connected
                            ? (isRtl ? 'متصل' : 'Connected')
                            : (isRtl ? 'غير متصل' : 'Not connected')}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {isRtl
                          ? 'عند الاتصال، تُرفع نسخة إضافية إلى Google Drive مع حفظ النسخة المحلية.'
                          : 'When connected, backups are uploaded to Google Drive in addition to the local folder.'}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={googleDriveClientId}
                      onChange={(event) => setGoogleDriveClientId(event.target.value)}
                      disabled={googleDriveBusy || googleDriveStatus?.connected}
                      aria-label={isRtl ? 'معرّف عميل Google OAuth' : 'Google OAuth Desktop app Client ID'}
                      placeholder="Google OAuth Desktop app Client ID"
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
                    />
                    <button
                      type="button"
                      onClick={googleDriveStatus?.connected
                        ? handleDisconnectGoogleDrive
                        : handleConnectGoogleDrive}
                      disabled={
                        googleDriveBusy ||
                        (googleDriveStatus?.connected
                          ? !window.electronAPI?.disconnectGoogleDrive
                          : !googleDriveClientId.trim() || !window.electronAPI?.connectGoogleDrive)
                      }
                      className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${
                        googleDriveStatus?.connected
                          ? 'bg-slate-700 hover:bg-slate-800'
                          : 'bg-blue-700 hover:bg-blue-800'
                      }`}
                    >
                      {googleDriveBusy
                        ? (isRtl ? 'جارٍ الاتصال...' : 'Connecting...')
                        : googleDriveStatus?.connected
                          ? (isRtl ? 'فصل الحساب' : 'Disconnect')
                          : (isRtl ? 'ربط Google Drive' : 'Connect Google Drive')}
                    </button>
                  </div>
                  <p className="mt-2 text-[10px] text-slate-500">
                    {isRtl ? 'يتطلب معرّف عميل OAuth لتطبيق سطح المكتب.' : 'Requires a Google OAuth Desktop app Client ID.'}{' '}
                    <a
                      href="https://console.cloud.google.com/apis/credentials"
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-blue-700 hover:text-blue-800"
                    >
                      {isRtl ? 'إعداد بيانات الاعتماد' : 'Set up credentials'}
                    </a>
                  </p>
                  {googleDriveError && (
                    <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                      {googleDriveError}
                    </p>
                  )}
                  {googleDriveNotice && (
                    <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                      {googleDriveNotice}
                    </p>
                  )}
                </section>

                {/* Backup & Restore Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Download Backup */}
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-slate-900 font-semibold mb-1">
                        <Download className="w-4 h-4 text-blue-700" />
                        <span>Export Database Backup</span>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        Download a snapshot copy of your current SQLite database (`pos.sqlite`) including all products, sales history, customers, and configuration.
                      </p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-200/70">
                      <a
                        href="/api/database/backup"
                        download="aptpos-backup.sqlite"
                        className="inline-flex items-center justify-center gap-1.5 w-full px-3 py-2 bg-white border border-slate-300 hover:border-slate-400 text-slate-700 font-semibold rounded-lg shadow-2xs hover:bg-slate-50 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download SQLite Backup</span>
                      </a>
                    </div>
                  </div>

                  {/* Restore from Backup */}
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-slate-900 font-semibold mb-1">
                        <Upload className="w-4 h-4 text-purple-700" />
                        <span>Restore from Backup</span>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        Upload an existing `.sqlite` backup file to overwrite and replace current store data with the archived records.
                      </p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-200/70">
                      <input
                        type="file"
                        ref={fileInputRef}
                        accept=".sqlite,.db"
                        onChange={handleRestoreFile}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={isRestoring}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center justify-center gap-1.5 w-full px-3 py-2 bg-white border border-purple-300 hover:border-purple-400 text-purple-700 font-semibold rounded-lg shadow-2xs hover:bg-purple-50 transition-colors disabled:opacity-50"
                      >
                        {isRestoring ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>Restoring Database...</span>
                          </>
                        ) : (
                          <>
                            <Upload className="w-3.5 h-3.5" />
                            <span>Select Backup File (.sqlite)</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Reset Products & Vouchers (Keep Business Details & Settings) */}
                <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-xl space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="p-2 bg-amber-100 text-amber-800 rounded-lg shrink-0 mt-0.5">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-amber-950">
                        {isRtl
                          ? 'إعادة ضبط المنتجات والسندات (مع الاحتفاظ ببيانات النشاط والإعدادات)'
                          : 'Reset Products & Vouchers (Keep Business Details & Settings)'}
                      </h3>
                      <p className="text-[11px] text-amber-800 mt-1 leading-relaxed">
                        {isRtl
                          ? 'يمسح جميع المنتجات والسندات (فواتير المبيعات، المسودات، المرتجعات، الطلبات، عروض الأسعار، المشتريات، مرتجعات المشتريات، سندات الصندوق، الورديات، ومطالبات الضمان) دون مسح بيانات النشاط التجاري أو الإعدادات أو المستخدمين أو العملاء والموردين.'
                          : 'Clears all products and vouchers (sales invoices, drafts, returns, orders, quotations, purchases, purchase returns, cashbook vouchers, shifts, and warranty claims) while preserving your business details, settings, users, customers, vendors, and accounts.'}
                      </p>
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setResetMode('products_and_vouchers');
                        setResetError(null);
                        setResetAdminPassword('');
                        setShowResetModal(true);
                      }}
                      className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-sm transition-colors flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>
                        {isRtl ? 'مسح المنتجات والسندات...' : 'Clear Products & Vouchers...'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Danger Zone: Reset Database */}
                <div className="p-4 bg-red-50/60 border border-red-200 rounded-xl space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="p-2 bg-red-100 text-red-700 rounded-lg shrink-0 mt-0.5">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-red-900">
                        Reset Database to Factory Defaults
                      </h3>
                      <p className="text-[11px] text-red-700 mt-1 leading-relaxed">
                        Wipes all transactions, inventory modifications, purchase orders, customer and vendor ledger balances, and resets the terminal back to fresh sample seed data.
                      </p>
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setResetMode('factory');
                        setResetError(null);
                        setResetAdminPassword('');
                        setShowResetModal(true);
                      }}
                      className="px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg shadow-sm transition-colors flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Database...</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* SECTION: USERS & PERMISSIONS */}
            {canManageUsers && activeSettingsSection === 'users' && (
              <div className="space-y-4">
                <div className="px-1">
                  <h2 className="text-[15px] font-semibold text-[#1f1f1f] flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#0f6cbd]" />
                    <span>Users & Permissions</span>
                  </h2>
                  <p className="text-xs text-[#666] mt-1">
                    Manage staff accounts and assign access to the POS modules they need.
                  </p>
                </div>

                {/* Success banner */}
                {userActionSuccess && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center gap-2">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{userActionSuccess}</span>
                  </div>
                )}

                {settings.registeredSystem && settings.registrationDetails && (
                  (() => {
                    const registeredUser = usersList.find(
                      (user) => user.username === settings.registrationDetails?.username
                    );
                    return registeredUser ? (
                      <div className="flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                            <Shield className="h-4 w-4" />
                          </div>
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                              {isRtl ? 'مستخدم التسجيل الرئيسي' : 'Registered primary account'}
                            </p>
                            <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                              {registeredUser.username}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-600">
                              {registeredUser.displayName} · {registeredUser.role}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenEditUser(registeredUser)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 shadow-xs hover:bg-emerald-100"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                          {isRtl ? 'إدارة بيانات المستخدم' : 'Manage account'}
                        </button>
                      </div>
                    ) : null;
                  })()
                )}

                {/* User list */}
                <div className="settings-item-list">
                  {(() => {
                    const visibleUsersList = isAppAdmin
                      ? usersList
                      : usersList.filter((u) => u.username.toLowerCase() !== 'aptadmin');
                    if (usersLoading) {
                      return <div className="py-8 text-center text-slate-400 text-xs">Loading accounts…</div>;
                    }
                    if (visibleUsersList.length === 0) {
                      return (
                        <div className="py-8 text-center text-slate-400 text-xs border border-dashed border-slate-200 rounded-lg">
                          No user accounts found.
                        </div>
                      );
                    }
                    return visibleUsersList.map((u) => {
                      const isAdminUser = u.role === 'admin';
                      const isPrimaryAdmin = u.username.toLowerCase() === 'aptadmin';
                      const isRegisteredPrimary =
                        settings.registeredSystem &&
                        settings.registrationDetails?.username === u.username;
                      return (
                        <div
                          key={u.id}
                          className="settings-item-row"
                        >
                            <div className="settings-item-copy flex items-center gap-3">
                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${isAdminUser ? 'bg-blue-100 text-blue-700' : 'bg-slate-200 text-slate-600'}`}>
                              {isAdminUser ? <Shield className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-semibold text-slate-900 font-mono text-xs">{u.username}</span>
                                <span className={`inline-block px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full ${
                                  u.role === 'admin'
                                    ? 'bg-blue-100 text-blue-700'
                                    : u.role === 'cashier'
                                    ? 'bg-amber-100 text-amber-700'
                                    : 'bg-purple-100 text-purple-700'
                                }`}>
                                  {u.role}
                                </span>
                                {isRegisteredPrimary && (
                                  <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                                    {isRtl ? 'مستخدم التسجيل' : 'Registered'}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                {u.displayName}
                                <span className="ml-1.5 text-slate-400">
                                  · {u.role === 'admin'
                                    ? (isRtl ? 'صلاحيات كاملة' : 'Full Access')
                                    : formatPermissionSummary(u.permissions, isRtl)}
                                </span>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 ml-2">
                            <button
                              type="button"
                              onClick={() => handleOpenEditUser(u)}
                              disabled={isPrimaryAdmin}
                              aria-label={isPrimaryAdmin ? 'Primary company admin cannot be edited' : `Edit ${u.username}`}
                              className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                              title={isPrimaryAdmin ? 'Primary company admin cannot be edited' : 'Edit user'}
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            {!isPrimaryAdmin && !isRegisteredPrimary && (
                              <button
                                type="button"
                                onClick={() => handleDeleteUser(u.id, u.username)}
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                title="Delete user"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>

                {/* Add new user button */}
                <button
                  type="button"
                  onClick={handleOpenAddUser}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shadow-sm transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add New Staff Account</span>
                </button>

                {/* Permissions legend */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-500 space-y-1">
                  <div className="font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                    <Lock className="w-3 h-3" /> Permission Modules
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-0.5">
                    <span><span className="font-medium text-slate-700">register</span> — POS Register (checkout)</span>
                    <span><span className="font-medium text-slate-700">sales</span> — Sales history</span>
                    <span><span className="font-medium text-slate-700">inventory</span> — Product catalog & stock</span>
                    <span><span className="font-medium text-slate-700">purchases</span> — Purchase orders</span>
                    <span><span className="font-medium text-slate-700">customers</span> — Customer ledger</span>
                    <span><span className="font-medium text-slate-700">vendors</span> — Vendor accounts</span>
                    <span><span className="font-medium text-slate-700">accounts</span> — Cashbook access</span>
                    <span><span className="font-medium text-slate-700">reports</span> — Business reports</span>
                    <span><span className="font-medium text-slate-700">settings</span> — System settings</span>
                  </div>
                </div>
              </div>
            )}

          </form>



        </div>{/* /max-w-3xl */}
      </div>{/* /main content */}

      {/* Reset Database Confirmation Modal */}
      {showResetModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  resetMode === 'products_and_vouchers'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-red-100 text-red-700'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {resetMode === 'products_and_vouchers'
                    ? isRtl
                      ? 'تأكيد مسح المنتجات والسندات'
                      : 'Confirm Clear Products & Vouchers'
                    : isRtl
                      ? 'تأكيد إعادة ضبط قاعدة البيانات'
                      : 'Confirm Database Reset'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isRtl ? 'لا يمكن التراجع عن هذا الإجراء.' : 'This action cannot be undone.'}
                </p>
              </div>
            </div>

            {resetMode === 'products_and_vouchers' ? (
              <p className="text-xs text-amber-950 leading-relaxed bg-amber-50 p-3 rounded-lg border border-amber-200">
                {isRtl
                  ? 'سيتم حذف جميع المنتجات وجميع السندات (المبيعات، المسودات، المرتجعات، الطلبات، عروض الأسعار، المشتريات، مرتجعات المشتريات، سندات الصندوق، الورديات، ومطالبات الضمان). ستبقى بيانات النشاط التجاري والإعدادات والمستخدمون والعملاء والموردون كما هي.'
                  : 'All products and vouchers (sales, drafts, returns, orders, quotations, purchases, purchase returns, cashbook vouchers, shifts, and warranty claims) will be permanently deleted. Your business details, settings, users, customers, vendors, and accounts will remain intact.'}
              </p>
            ) : (
              <p className="text-xs text-slate-600 leading-relaxed bg-red-50 p-3 rounded-lg border border-red-100">
                Are you sure you want to completely reset the database? All sales transactions, inventory records, purchase orders, and customers will be cleared and restored to default factory seed data.
              </p>
            )}

            <label htmlFor="reset-admin-password" className="block text-xs font-semibold text-slate-700">
              {isRtl ? 'كلمة مرور مسؤول التطبيق' : 'App admin password'}
              <input
                id="reset-admin-password"
                type="password"
                autoComplete="current-password"
                autoFocus={shouldAutoFocusForDesktop()}
                required
                value={resetAdminPassword}
                onChange={(event) => setResetAdminPassword(event.target.value)}
                disabled={isResetting}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100"
              />
            </label>

            {resetError && (
              <p role="alert" className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3">
                {resetError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isResetting}
                onClick={() => {
                  setShowResetModal(false);
                  setResetAdminPassword('');
                }}
                className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isResetting || !resetAdminPassword.trim()}
                onClick={handleConfirmReset}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-lg shadow-sm transition-colors flex items-center gap-1.5 disabled:opacity-50 ${
                  resetMode === 'products_and_vouchers'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {isResetting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{isRtl ? 'جاري التنفيذ...' : 'Resetting...'}</span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>
                      {resetMode === 'products_and_vouchers'
                        ? isRtl
                          ? 'نعم، مسح المنتجات والسندات'
                          : 'Yes, Clear Products & Vouchers'
                        : isRtl
                          ? 'نعم، إعادة ضبط قاعدة البيانات'
                          : 'Yes, Reset Database'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeSettingsSection === 'updates' && updateSettingsPanel === 'software' && (
        <div className="settings-content-scroll flex-1 min-h-0 overflow-y-auto">
          <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
          {renderUpdatePanelTabs()}
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <RefreshCw className="h-5 w-5" />
            </span>
            <h2 className="text-lg font-semibold text-slate-900">
              {isRtl ? 'تحديثات aptPOS' : 'Software Updates'}
            </h2>
          </div>
          {!window.electronAPI?.checkForUpdates ? (
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-5 text-slate-600 shadow-sm" role="status">
              <Monitor className="h-5 w-5 shrink-0 text-slate-400" />
              <p className="text-sm">
                {isRtl
                  ? 'التحقق من التحديثات متاح في تطبيق سطح المكتب فقط.'
                  : 'Update checks are available in the installed desktop app only.'}
              </p>
            </div>
          ) : (
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                    updateStatus.state === 'error' || updateActionError
                      ? 'bg-red-50 text-red-600'
                      : updateStatus.state === 'up-to-date' || updateStatus.state === 'downloaded'
                        ? 'bg-emerald-50 text-emerald-600'
                        : 'bg-blue-50 text-blue-700'
                  }`}>
                    {updateStatus.state === 'error' || updateActionError
                      ? <AlertTriangle className="h-5 w-5" />
                      : updateStatus.state === 'up-to-date' || updateStatus.state === 'downloaded'
                        ? <Check className="h-5 w-5" />
                        : <RefreshCw className={`h-5 w-5 ${updateStatus.state === 'checking' || updateStatus.state === 'backing-up' ? 'animate-spin' : ''}`} />}
                  </span>
                  <div className="min-w-0">
                    <p className={`text-sm font-semibold ${
                      updateStatus.state === 'error' || updateActionError
                        ? 'text-red-700'
                        : updateStatus.state === 'up-to-date' || updateStatus.state === 'downloaded'
                          ? 'text-emerald-700'
                          : 'text-slate-900'
                    }`} role="status">
                      {updateActionError || (() => {
                        switch (updateStatus.state) {
                          case 'idle':
                            return isRtl ? 'جاهز للتحقق' : 'Ready to check';
                          case 'checking':
                            return isRtl ? 'جارٍ التحقق من التحديثات...' : 'Checking for updates...';
                          case 'available':
                            return isRtl
                              ? `يتوفر الإصدار ${updateStatus.version}. أكّد التنزيل للمتابعة.`
                              : `Version ${updateStatus.version} is available. Confirm to download.`;
                          case 'downloading':
                            return isRtl
                              ? `جارٍ تنزيل الإصدار ${updateStatus.version}...`
                              : `Downloading version ${updateStatus.version}...`;
                          case 'downloaded':
                            return isRtl
                              ? `الإصدار ${updateStatus.version} جاهز للتثبيت.`
                              : `Version ${updateStatus.version} is ready to install.`;
                          case 'backing-up':
                            return isRtl
                              ? `جارٍ إنشاء نسخة احتياطية قبل تثبيت الإصدار ${updateStatus.version}...`
                              : `Creating a backup before installing version ${updateStatus.version}...`;
                          case 'up-to-date':
                            return isRtl
                              ? `التطبيق محدّث بالفعل (${updateStatus.version}).`
                              : `aptPOS is up to date (${updateStatus.version}).`;
                          case 'installing':
                            return isRtl
                              ? 'جارٍ تثبيت التحديث وإعادة تشغيل aptPOS...'
                              : 'Installing the update and restarting aptPOS...';
                          case 'error':
                            return updateStatus.message;
                          default:
                            return '';
                        }
                      })()}
                    </p>
                    {updateStatus.state === 'available' ||
                    updateStatus.state === 'downloading' ||
                    updateStatus.state === 'backing-up' ||
                    updateStatus.state === 'downloaded' ? (
                      <p className="mt-1 text-xs text-slate-500">
                        {isRtl ? `الإصدار ${updateStatus.version}` : `Version ${updateStatus.version}`}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={handleCheckForUpdates}
                    disabled={
                      updateStatus.state === 'checking' ||
                      updateStatus.state === 'available' ||
                      updateStatus.state === 'downloading' ||
                      updateStatus.state === 'backing-up' ||
                      updateStatus.state === 'installing' ||
                      updateStatus.state === 'downloaded'
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${updateStatus.state === 'checking' ? 'animate-spin' : ''}`} />
                    {isRtl ? 'تحقق من التحديثات' : 'Check for Updates'}
                  </button>
                  {updateStatus.state === 'available' && (
                    <button
                      type="button"
                      onClick={handleDownloadUpdate}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {isRtl ? 'تنزيل التحديث' : 'Download Update'}
                    </button>
                  )}
                  {updateStatus.state === 'downloaded' && (
                    <button
                      type="button"
                      onClick={handleInstallUpdate}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {isRtl ? 'تثبيت وإعادة التشغيل' : 'Install & Restart'}
                    </button>
                  )}
                </div>
              </div>

              {updateStatus.state === 'downloading' && (
                <div className="border-t border-slate-100 px-5 py-4">
                  <div className="mb-2 flex justify-between text-xs font-medium text-slate-600">
                    <span>{isRtl ? 'تنزيل التحديث' : 'Downloading update'}</span>
                    <span>{Math.round(updateStatus.percent)}%</span>
                  </div>
                  <div
                    className="h-2 overflow-hidden rounded-full bg-slate-100"
                    role="progressbar"
                    aria-label={isRtl ? 'تقدم تنزيل التحديث' : 'Update download progress'}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(updateStatus.percent)}
                  >
                    <div
                      className="h-full rounded-full bg-blue-600 transition-[width]"
                      style={{ width: `${updateStatus.percent}%` }}
                    />
                  </div>
                </div>
              )}

              {(updateStatus.state === 'available' ||
                updateStatus.state === 'downloading' ||
                updateStatus.state === 'backing-up' ||
                updateStatus.state === 'downloaded') && (
                <div className="border-t border-slate-100 px-5 py-4">
                  {updateStatus.releaseNotes && (
                    <>
                      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {isRtl ? `ملاحظات الإصدار ${updateStatus.version}` : `Release notes · ${updateStatus.version}`}
                      </h3>
                      <div className="max-h-64 overflow-y-auto rounded-lg bg-slate-50 p-4">
                        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">
                          {updateStatus.releaseNotes}
                        </p>
                      </div>
                    </>
                  )}
                </div>
              )}
            </section>
          )}
          </div>
        </div>
      )}

      {/* ===== User Add/Edit Modal ===== */}
      {userModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
        >
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-y-auto">
            {/* Header */}
            <div className="flex items-center justify-between p-5 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                  {editingUser ? <Edit2 className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {editingUser ? `Edit — ${editingUser.username}` : 'Create New Staff Account'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {editingUser ? 'Update credentials and access permissions.' : 'Set up login credentials and access control.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveUser} className="p-5 space-y-4 text-xs">
              {userFormError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{userFormError}</span>
                </div>
              )}

              {/* Username + Display Name */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-semibold text-slate-700">
                    Username <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    autoComplete="off"
                    required
                    value={userFormData.username}
                    onChange={(e) => setUserFormData({ ...userFormData, username: e.target.value })}
                    disabled={editingUser?.username.toLowerCase() === 'aptadmin'}
                    placeholder="e.g. john_cashier"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-semibold text-slate-700">Display Name</label>
                  <input
                    type="text"
                    autoComplete="off"
                    value={userFormData.displayName}
                    onChange={(e) => setUserFormData({ ...userFormData, displayName: e.target.value })}
                    placeholder="e.g. John (Front Desk)"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Password */}
              <div className="space-y-1">
                <label className="block font-semibold text-slate-700">
                  Password {editingUser ? <span className="text-slate-400 font-normal">(leave blank to keep current)</span> : <span className="text-red-500">*</span>}
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={userFormData.password}
                  onChange={(e) => setUserFormData({ ...userFormData, password: e.target.value })}
                  placeholder={editingUser ? '••••••••' : 'Enter password'}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>

              {/* Role */}
              <div className="space-y-1">
                <label className="block font-semibold text-slate-700">Role</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['admin', 'cashier', 'custom'] as const).map((role) => (
                    <button
                      key={role}
                      type="button"
                      disabled={editingUser?.username.toLowerCase() === 'aptadmin'}
                      onClick={() => setUserFormData({
                        ...userFormData,
                        role,
                        permissions: role === 'admin'
                          ? getFullAdminPermissions()
                          : role === 'cashier'
                          ? getDefaultCashierPermissions()
                          : userFormData.permissions,
                      })}
                      className={`py-2 px-3 rounded-lg border text-xs font-semibold capitalize transition-all ${
                        userFormData.role === role
                          ? role === 'admin'
                            ? 'bg-blue-700 text-white border-blue-700'
                            : role === 'cashier'
                            ? 'bg-amber-500 text-white border-amber-500'
                            : 'bg-purple-600 text-white border-purple-600'
                          : 'bg-white text-slate-600 border-slate-300 hover:border-slate-400'
                      } disabled:opacity-60`}
                    >
                      {role}
                    </button>
                  ))}
                </div>
              </div>

              {/* Granular Module × Action Access Control Matrix (for custom / cashier roles) */}
              {userFormData.role !== 'admin' && (() => {
                const actionColumns: PermissionAction[] = ['view', 'add', 'edit', 'delete', 'print'];
                const toggleModuleAll = (moduleId: PermissionModuleId, actions: PermissionAction[], enable: boolean) => {
                  const prefix = `${moduleId}:`;
                  const withoutModule = userFormData.permissions.filter((p) => !p.startsWith(prefix));
                  const nextGranular = enable
                    ? [...withoutModule, ...actions.map((a) => makePermissionToken(moduleId, a))]
                    : withoutModule;
                  setUserFormData({
                    ...userFormData,
                    permissions: syncLegacyPermissionTokens(nextGranular),
                  });
                };

                const toggleSingleAction = (
                  moduleId: PermissionModuleId,
                  action: PermissionAction,
                  currentlyChecked: boolean
                ) => {
                  const token = makePermissionToken(moduleId, action);
                  const viewToken = makePermissionToken(moduleId, 'view');
                  let nextGranular = userFormData.permissions.filter((p) => p.includes(':'));
                  if (currentlyChecked) {
                    if (action === 'view') {
                      // Turning off View disables the entire module
                      nextGranular = nextGranular.filter((p) => !p.startsWith(`${moduleId}:`));
                    } else {
                      nextGranular = nextGranular.filter((p) => p !== token);
                    }
                  } else {
                    nextGranular = [...new Set([...nextGranular, token, viewToken])];
                  }
                  setUserFormData({
                    ...userFormData,
                    permissions: syncLegacyPermissionTokens(nextGranular),
                  });
                };

                const toggleSectionAll = (
                  sectionModules: typeof PERMISSION_MODULES,
                  enable: boolean
                ) => {
                  const sectionIds = new Set(sectionModules.map((m) => m.id));
                  const filtered = userFormData.permissions.filter((p) => {
                    if (!p.includes(':')) return false;
                    const [modId] = p.split(':') as [PermissionModuleId, PermissionAction];
                    return !sectionIds.has(modId);
                  });
                  const added = enable
                    ? sectionModules.flatMap((m) => m.actions.map((a) => makePermissionToken(m.id, a)))
                    : [];
                  setUserFormData({
                    ...userFormData,
                    permissions: syncLegacyPermissionTokens([...filtered, ...added]),
                  });
                };

                return (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="block font-semibold text-slate-700">
                        {isRtl ? 'صلاحيات الوصول لكل قسم' : 'Module Access Control'}
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {expandedPermissionSection !== null && (
                          <button
                            type="button"
                            onClick={() => setExpandedPermissionSection(null)}
                            className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                          >
                            {isRtl ? 'طي الكل' : 'Collapse'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setUserFormData({
                              ...userFormData,
                              permissions: getFullAdminPermissions(),
                            })
                          }
                          className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                        >
                          {isRtl ? 'تفعيل الكل' : 'Enable All'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setUserFormData({
                              ...userFormData,
                              permissions: syncLegacyPermissionTokens(
                                PERMISSION_MODULES.map((m) => makePermissionToken(m.id, 'view'))
                              ),
                            })
                          }
                          className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                        >
                          {isRtl ? 'عرض فقط' : 'View Only'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setUserFormData({
                              ...userFormData,
                              permissions: [],
                            })
                          }
                          className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          {isRtl ? 'مسح الكل' : 'Clear All'}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {PERMISSION_MODULE_SECTIONS.map((section) => {
                        const sectionModules = section.moduleIds
                          .map((id) => PERMISSION_MODULES.find((m) => m.id === id))
                          .filter((m): m is (typeof PERMISSION_MODULES)[number] => Boolean(m));
                        const isCollapsed = expandedPermissionSection !== section.id;
                        const totalSectionActions = sectionModules.reduce(
                          (sum, m) => sum + m.actions.length,
                          0
                        );
                        const enabledSectionActions = sectionModules.reduce(
                          (sum, m) =>
                            sum +
                            m.actions.filter((a) =>
                              userFormData.permissions.includes(makePermissionToken(m.id, a))
                            ).length,
                          0
                        );
                        const enabledModulesCount = sectionModules.filter((m) =>
                          m.actions.some((a) =>
                            userFormData.permissions.includes(makePermissionToken(m.id, a))
                          )
                        ).length;
                        const sectionAllEnabled =
                          totalSectionActions > 0 && enabledSectionActions === totalSectionActions;
                        const sectionPartial =
                          enabledSectionActions > 0 && !sectionAllEnabled;

                        return (
                          <div
                            key={section.id}
                            className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                          >
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() =>
                                setExpandedPermissionSection((prev) =>
                                  prev === section.id ? null : section.id
                                )
                              }
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  setExpandedPermissionSection((prev) =>
                                    prev === section.id ? null : section.id
                                  );
                                }
                              }}
                              className="flex cursor-pointer items-center justify-between gap-2 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 select-none"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {isCollapsed ? (
                                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                )}
                                <input
                                  type="checkbox"
                                  checked={sectionAllEnabled}
                                  ref={(el) => {
                                    if (el) el.indeterminate = sectionPartial;
                                  }}
                                  onClick={(event) => event.stopPropagation()}
                                  onChange={() => toggleSectionAll(sectionModules, !sectionAllEnabled)}
                                  aria-label={isRtl ? section.labelAr : section.label}
                                  className="h-3.5 w-3.5 shrink-0 accent-blue-700"
                                />
                                <span className="truncate font-bold text-slate-800">
                                  {isRtl ? section.labelAr : section.label}
                                </span>
                              </div>
                              <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 border border-slate-200">
                                {enabledModulesCount}/{sectionModules.length}
                              </span>
                            </div>
                            {!isCollapsed && (
                              <div className="overflow-x-auto border-t border-slate-200">
                                <table className="w-full text-start text-[11px]">
                                  <thead className="border-b border-slate-200 bg-slate-50/60 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                    <tr>
                                      <th className="px-3 py-1.5 text-start">
                                        {isRtl ? 'القسم' : 'Module'}
                                      </th>
                                      {actionColumns.map((col) => (
                                        <th key={col} className="px-2 py-1.5 text-center">
                                          {isRtl ? ALL_ACTION_LABELS[col].ar : ALL_ACTION_LABELS[col].en}
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {sectionModules.map((mod) => {
                                      const enabledCount = mod.actions.filter((a) =>
                                        userFormData.permissions.includes(makePermissionToken(mod.id, a))
                                      ).length;
                                      const allEnabled = enabledCount === mod.actions.length;
                                      const partial = enabledCount > 0 && !allEnabled;
                                      return (
                                        <tr
                                          key={mod.id}
                                          className={`transition-colors ${
                                            enabledCount > 0 ? 'bg-blue-50/25' : 'hover:bg-slate-50'
                                          }`}
                                        >
                                          <td className="px-3 py-2">
                                            <label className="flex cursor-pointer items-center gap-2 select-none">
                                              <input
                                                type="checkbox"
                                                checked={allEnabled}
                                                ref={(el) => {
                                                  if (el) el.indeterminate = partial;
                                                }}
                                                onChange={() => toggleModuleAll(mod.id, mod.actions, !allEnabled)}
                                                className="h-3.5 w-3.5 accent-blue-700"
                                              />
                                              <div className="min-w-0">
                                                <div className="flex items-center gap-1.5">
                                                  <span className="font-semibold text-slate-800">
                                                    {isRtl ? mod.labelAr : mod.label}
                                                  </span>
                                                  {allEnabled && (
                                                    <span className="rounded bg-emerald-100 px-1 py-0.2 text-[9px] font-bold text-emerald-700">
                                                      {isRtl ? 'كامل' : 'Full'}
                                                    </span>
                                                  )}
                                                  {partial && (
                                                    <span className="rounded bg-amber-100 px-1 py-0.2 text-[9px] font-bold text-amber-800">
                                                      {isRtl ? 'جزئي' : 'Partial'}
                                                    </span>
                                                  )}
                                                </div>
                                              </div>
                                            </label>
                                          </td>
                                          {actionColumns.map((col) => {
                                            const supported = mod.actions.includes(col);
                                            if (!supported) {
                                              return (
                                                <td key={col} className="px-2 py-2 text-center text-slate-300">
                                                  —
                                                </td>
                                              );
                                            }
                                            const checked = userFormData.permissions.includes(
                                              makePermissionToken(mod.id, col)
                                            );
                                            return (
                                              <td key={col} className="px-2 py-2 text-center">
                                                <input
                                                  type="checkbox"
                                                  checked={checked}
                                                  aria-label={`${mod.label} ${col}`}
                                                  onChange={() => toggleSingleAction(mod.id, col, checked)}
                                                  className="h-3.5 w-3.5 cursor-pointer accent-blue-700"
                                                />
                                              </td>
                                            );
                                          })}
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {isRtl
                        ? 'فعّل القسم بالكامل أو اختر صلاحيات جزئية (عرض، إضافة، تعديل، حذف، طباعة) لكل قسم.'
                        : 'Toggle a module to grant/revoke full access, or pick individual View, Add, Edit, Delete, and Print actions.'}
                    </p>
                  </div>
                );
              })()}

              {/* Footer */}
              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={userFormSaving}
                  onClick={() => setUserModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={userFormSaving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shadow-sm transition-colors flex items-center gap-1.5 disabled:opacity-50"
                >
                  {userFormSaving ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving…</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>{editingUser ? 'Save Changes' : 'Create Account'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}


      {versionActivationOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !versionActivationBusy) {
              setVersionActivationOpen(false);
              setVersionAdminPassword('');
              setVersionActivationError(null);
            }
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="version-activation-title"
            onSubmit={handleVersionActivation}
            className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <span className="rounded-lg bg-blue-50 p-2 text-blue-700">
                <Lock className="h-4 w-4" />
              </span>
              <div>
                <h2 id="version-activation-title" className="text-sm font-bold text-slate-900">
                  {isRtl ? 'تأكيد تفعيل الإصدار' : 'Confirm Version Activation'}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {isRtl
                    ? `أدخل كلمة مرور aptadmin لتفعيل ${policyVersion || 'Standard'} وتطبيق خيارات المكونات.`
                    : `Enter the aptadmin password to activate ${policyVersion || 'Standard'} and apply its component access settings.`}
                </p>
              </div>
            </div>
            <label htmlFor="version-admin-password" className="block text-xs font-semibold text-slate-700">
              {isRtl ? 'كلمة مرور مسؤول التطبيق' : 'App admin password'}
            </label>
            <input
              id="version-admin-password"
              type="password"
              autoComplete="current-password"
              autoFocus={shouldAutoFocusForDesktop()}
              required
              value={versionAdminPassword}
              onChange={(event) => setVersionAdminPassword(event.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
            {versionActivationError && (
              <p role="alert" className="text-xs font-medium text-rose-700">
                {versionActivationError}
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={versionActivationBusy}
                onClick={() => {
                  setVersionActivationOpen(false);
                  setVersionAdminPassword('');
                  setVersionActivationError(null);
                }}
                className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={versionActivationBusy || !versionAdminPassword}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {versionActivationBusy
                  ? isRtl ? 'جارٍ التفعيل...' : 'Activating...'
                  : isRtl ? 'تفعيل الإصدار' : 'Activate Version'}
              </button>
            </div>
          </form>
        </div>
      )}
      {!printDocumentOnly && (
      <div className="settings-floating-save">
          {savedNotice && (
            <span className="settings-save-notice" role="status">
              <Check className="h-4 w-4" />
              {isRtl ? 'تم حفظ الإعدادات' : 'Settings saved'}
            </span>
          )}
          {versionActivationNotice && (
            <span className="settings-save-notice" role="status">
              <Check className="h-4 w-4" />
              {isRtl ? 'تم تفعيل الإصدار' : 'Version activated'}
            </span>
          )}
          {activeSettingsSection === 'registration' ||
          activeSettingsSection === 'business'
            ? null
            : activeSettingsSection === 'updates' && updateSettingsPanel === 'version' ? (
            <>
              {!settings.registeredSystem && (policyVersion === 'Soft' || policyVersion === 'Silver') && (
                <button
                  type="button"
                  disabled={versionActivationBusy || !versionPoliciesLoaded}
                  onClick={() => {
                    setVersionActivationError(null);
                    setVersionAdminPassword('');
                    setVersionActivationOpen(true);
                  }}
                  className="settings-save-button"
                >
                  {isRtl ? 'تفعيل الإصدار' : `Activate ${policyVersion}`}
                </button>
              )}
            </>
          ) : (
            <button
              type="submit"
              form="settings-form"
              disabled={saving}
              className="settings-save-button"
            >
              {saving
                ? 'Saving...'
                : printDocumentOnly
                  ? isRtl
                    ? 'حفظ إعدادات فاتورة المبيعات'
                    : 'Save Sales Invoice Settings'
                  : isRtl
                    ? 'حفظ الإعدادات'
                    : 'Save All Settings'}
            </button>
          )}
      </div>
      )}
      </div>
    </div>
  );
};
