import type React from 'react';
import type {
  CashbookBillAllocationInput,
  CashbookEntry,
  CashbookOpeningBalance,
  CreateCashbookEntryInput,
  Customer,
  GoodsReceipt,
  LedgerOpeningBalance,
  Product,
  PurchaseEntry,
  PurchaseReturnVoucher,
  RepackingVoucher,
  ScrapBuyingVoucher,
  Sale,
  SalesReturnVoucher,
  StoreSettings,
  Vendor,
} from '../../types/pos';

export type ReportTab =
  | 'DAILY_SUMMARY'
  | 'MONTHWISE_SUMMARY'
  | 'DETAILED_SALES'
  | 'SALES_BREAKDOWN'
  | 'GROSS_PROFIT_MARGIN'
  | 'PURCHASE_SUMMARY'
  | 'STOCK_VALUATION'
  | 'LOW_STOCK'
  | 'STOCK_MOVEMENT'
  | 'TAX'
  | 'VAT_RETURN'
  | 'ZATCA_SUBMISSIONS'
  | 'TRIAL_BALANCE'
  | 'PROFIT_AND_LOSS'
  | 'BALANCE_SHEET'
  | 'OUTSTANDING_AGING'
  | 'LEDGER'
  | 'CASHBOOK';

export type ReportCategoryId =
  | 'OVERVIEW'
  | 'SALES'
  | 'PURCHASES'
  | 'INVENTORY'
  | 'TAX'
  | 'ACCOUNTING';

export type CashbookTab = 'PAYMENT' | 'RECEIPT' | 'HISTORY';

export interface ReportsViewProps {
  mode: 'reports' | 'cashbook';
  sales: Sale[];
  returnVouchers: SalesReturnVoucher[];
  purchases: PurchaseEntry[];
  purchaseReturnVouchers?: PurchaseReturnVoucher[];
  goodsReceipts?: GoodsReceipt[];
  repackings?: RepackingVoucher[];
  scrapBuyings?: ScrapBuyingVoucher[];
  customers?: Customer[];
  vendors?: Vendor[];
  products?: Product[];
  ledgerOpeningBalances?: LedgerOpeningBalance[];
  cashbookEntries: CashbookEntry[];
  cashbookOpeningBalance: CashbookOpeningBalance | null;
  canManageCashbook: boolean;
  accountOptions?: string[];
  bankAccountNames?: string[];
  onCreateCashbookEntry: (
    input: Omit<CreateCashbookEntryInput, 'createdBy'>
  ) => Promise<void>;
  onUpdateCashbookEntry?: (
    entryId: number,
    input: Omit<CreateCashbookEntryInput, 'createdBy'>
  ) => Promise<void>;
  onDeleteCashbookEntry?: (entryId: number) => Promise<void>;
  onAdjustCashbookAllocations?: (
    entryId: number,
    allocations: CashbookBillAllocationInput[]
  ) => Promise<void>;
  initialSettlementTarget?: {
    direction: 'IN' | 'OUT';
    partyName: string;
    voucherType: 'SALE' | 'PURCHASE';
    voucherId: number;
    voucherNumber: string;
    balanceDue: number;
  } | null;
  onInitialSettlementHandled?: () => void;
  cashbookTab?: CashbookTab;
  onCashbookTabChange?: (tab: CashbookTab) => void;
  showCashbookTabs?: boolean;
  initialReport?: ReportTab;
  ledgerView?: React.ReactNode;
  settings: StoreSettings;
}

export interface CashMovement {
  date: string;
  direction: 'IN' | 'OUT';
  source: string;
  description: string;
  reference: string;
  amount: number;
  createdBy: string;
}

export interface DailyCashSummary {
  date: string;
  cashSales: number;
  cashRefunds: number;
  manualIn: number;
  manualOut: number;
  netBalance: number;
  openingBalance: number | null;
  closingBalance: number | null;
}

export interface LedgerLine {
  date: string;
  particulars: string;
  amount: number;
}

export interface PaymentBreakdownRow {
  method: string;
  transactions: number;
  total: number;
  tax: number;
}

export interface CashierBreakdownRow {
  cashier: string;
  transactions: number;
  total: number;
  tax: number;
}

export interface ProductBreakdownRow {
  sku: string;
  product: string;
  sold: number;
  returned: number;
  gross: number;
  refund: number;
}

export interface TaxSummaryRow {
  date: string;
  collected: number;
  refunded: number;
  net: number;
}

export interface DatewiseActivityRow {
  date: string;
  sales: number;
  transactions: number;
  returns: number;
  returnVouchers: number;
  purchases: number;
  purchaseInvoices: number;
  cashIn: number;
  cashOut: number;
  taxCollected: number;
  taxRefunded: number;
  cashInTransactions: number;
  cashOutTransactions: number;
  netSales: number;
}

export interface MonthwiseActivityRow {
  month: string;
  sales: number;
  transactions: number;
  returns: number;
  returnVouchers: number;
  purchases: number;
  purchaseInvoices: number;
  cashIn: number;
  cashOut: number;
  taxCollected: number;
  taxRefunded: number;
  cashInTransactions: number;
  cashOutTransactions: number;
  openingBalance: number;
  netSales: number;
}

export interface PurchaseVendorRow {
  vendor: string;
  invoices: number;
  subtotal: number;
  tax: number;
  total: number;
  paid: number;
  balanceDue: number;
}

export interface ReportMetric {
  label: string;
  value: string;
  valueClassName?: string;
}

export interface AccountBalanceOption {
  amount: number;
  label: string;
}
