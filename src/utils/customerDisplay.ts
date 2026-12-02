import type {
  AppScreenMode,
  ScreenSaverImageItem,
  ScreenSaverTransitionEffect,
  StoreSettings,
} from '../types/pos';

export type { ScreenSaverImageItem, ScreenSaverTransitionEffect };

export const BROWSER_CUSTOMER_DISPLAY_ENABLED_KEY = 'aptpos.customer-display.enabled';

export const VALID_SCREEN_SAVER_TRANSITIONS: ScreenSaverTransitionEffect[] = [
  'fade',
  'zoom-in',
  'zoom-out',
  'slide-left',
  'slide-right',
  'slide-up',
  'blur',
  'flip',
];

export interface CustomerDisplayScreenSaverConfig {
  enabled: boolean;
  timeoutSec: number;
  slideDurationSec: number;
  images: ScreenSaverImageItem[];
}

export function getScreenSaverConfigFromSettings(
  settings?: Partial<StoreSettings> | null
): CustomerDisplayScreenSaverConfig {
  const rawTimeout = Number(settings?.customerDisplayScreenSaverTimeoutSec);
  const timeoutSec =
    Number.isFinite(rawTimeout) && rawTimeout >= 1 ? Math.min(3600, Math.round(rawTimeout)) : 15;
  const rawDuration = Number(settings?.customerDisplayScreenSaverSlideDurationSec);
  const slideDurationSec =
    Number.isFinite(rawDuration) && rawDuration >= 2 ? Math.min(300, Math.round(rawDuration)) : 6;
  const images = Array.isArray(settings?.customerDisplayScreenSaverImages)
    ? settings!.customerDisplayScreenSaverImages.filter(
        (item): item is ScreenSaverImageItem =>
          Boolean(item && typeof item.imageDataUrl === 'string' && item.imageDataUrl.length > 0)
      )
    : [];

  return {
    enabled: Boolean(settings?.customerDisplayScreenSaverEnabled),
    timeoutSec,
    slideDurationSec,
    images,
  };
}

export interface CustomerDisplayLine {
  id: string;
  name: string;
  nameAr?: string;
  category?: string;
  flavor?: string;
  description?: string;
  imageData?: string;
  quantity: number;
  unitName: string;
  unitPrice?: number;
  lineTotal: number;
  barcode?: string;
}

export interface CustomerDisplaySaleNotice {
  invoiceNumber: string;
  total: number;
  currencySymbol: string;
  change: number;
  tendered: number;
  paymentMethod: string;
  timestamp: string;
}

export type CustomerDisplayStatus = 'idle' | 'active' | 'completing' | 'saving' | 'completed';

export interface CustomerDisplaySnapshot {
  storeName: string;
  storeNameAr?: string;
  storeLogoDataUrl?: string;
  storeAddress?: string;
  storePhone?: string;
  receiptFooter?: string;
  receiptFooterAr?: string;
  taxRate?: number;
  currencySymbol: string;
  customerName?: string;
  showProductImages?: boolean;
  ticketPreviewEnabled?: boolean;
  lines: CustomerDisplayLine[];
  grossTotal?: number;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  itemCount?: number;
  totalUnits?: number;
  paymentMethod?: string;
  tenderedAmount?: number;
  changeAmount?: number;
  status?: CustomerDisplayStatus;
  completedNotice?: CustomerDisplaySaleNotice | null;
  screenSaver?: CustomerDisplayScreenSaverConfig;
}

export type CustomerDisplayMessage =
  | { type: 'request' }
  | {
      type: 'auth-status';
      isAuthenticated: boolean;
      appScreenMode?: AppScreenMode;
      receiptModalOpen?: boolean;
    }
  | { type: 'snapshot'; snapshot: CustomerDisplaySnapshot }
  | { type: 'sale-completed'; notice: CustomerDisplaySaleNotice }
  | { type: 'ticket-opened' }
  | {
      type: 'settings-updated';
      storeName?: string;
      storeNameAr?: string;
      storeLogoDataUrl?: string;
      currencySymbol?: string;
      taxRate?: number;
      ticketPreviewEnabled?: boolean;
      screenSaver: CustomerDisplayScreenSaverConfig;
    };

export const CUSTOMER_DISPLAY_CHANNEL = 'aptpos-customer-display';

export function postCustomerDisplayMessage(message: CustomerDisplayMessage): void {
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
    channel.postMessage(message);
    channel.close();
  } catch {
    // BroadcastChannel optional failure safety
  }
}
