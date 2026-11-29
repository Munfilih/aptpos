export interface CustomerDisplayLine {
  id: string;
  name: string;
  nameAr?: string;
  quantity: number;
  unitName: string;
  lineTotal: number;
}

export interface CustomerDisplaySnapshot {
  storeName: string;
  storeNameAr?: string;
  storeLogoDataUrl?: string;
  currencySymbol: string;
  lines: CustomerDisplayLine[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
}

export type CustomerDisplayMessage =
  | { type: 'request' }
  | { type: 'snapshot'; snapshot: CustomerDisplaySnapshot };

export const CUSTOMER_DISPLAY_CHANNEL = 'aptpos-customer-display';
