export type ProductCategory = string;

export type ThemeMode = 'light' | 'medium' | 'dark';

export const APP_VERSIONS = ['Soft', 'Silver', 'Standard'] as const;
export type AppVersion = (typeof APP_VERSIONS)[number];

export type SettingsSectionId =
  | 'general'
  | 'rpos'
  | 'business'
  | 'billing'
  | 'voucher-numbers'
  | 'zatca'
  | 'zatca-settings'
  | 'print'
  | 'customers'
  | 'payment'
  | 'users'
  | 'database'
  | 'network'
  | 'registration'
  | 'updates';

export type TerminalMode = 'standalone' | 'primary-server' | 'client';

export interface TerminalConfig {
  mode: TerminalMode;
  terminalName: string;
  serverHost: string;
  serverPort: number;
}

export interface LinkedTerminal {
  clientSystemCode: string;
  terminalName: string;
  status: 'active' | 'blocked' | 'pending';
  activatedAt: string;
  lastSeenAt: string | null;
  lastIp: string;
  screenMode: string;
  shellVersion: string;
  licenseType?: 'registered' | 'demo';
  expiresAt?: string | null;
}

export interface LanDiscoveredServer {
  host: string;
  port: number;
  storeName: string;
  primarySystemCode: string;
  serverVersion: string;
  hostname: string;
}

export interface NetworkServerInfo {
  mode: TerminalMode;
  port: number;
  httpsPort?: number;
  host: string;
  hostname: string;
  primarySystemCode: string;
  storeName: string;
  serverVersion: string;
  dbEngine: string;
  lanAddresses: Array<{
    interfaceName: string;
    address: string;
    cidr: string | null;
    mac: string;
  }>;
}

export const APP_COMPONENTS = [
  { id: 'register', label: 'Counter', labelAr: 'نقطة البيع' },
  { id: 'inventory', label: 'Inventory', labelAr: 'المخزون' },
  { id: 'purchases', label: 'Purchases', labelAr: 'المشتريات' },
  { id: 'purchase-history', label: 'Purchase History', labelAr: 'سجل المشتريات' },
  { id: 'purchase-return-register', label: 'Purchase Returns', labelAr: 'مرتجعات المشتريات' },
  { id: 'purchase-return-history', label: 'Purchase Return History', labelAr: 'سجل مرتجعات المشتريات' },
  { id: 'sales-order', label: 'Sales Order', labelAr: 'طلب مبيعات' },
  { id: 'sales-quotation', label: 'Sales Quotation', labelAr: 'عرض سعر' },
  { id: 'purchase-order', label: 'Purchase Order', labelAr: 'أمر شراء' },
  { id: 'purchase-quotation', label: 'Purchase Quotation', labelAr: 'عرض سعر شراء' },
  { id: 'goods-delivery', label: 'Goods Delivery', labelAr: 'تسليم البضائع' },
  { id: 'goods-receipt', label: 'Goods Receipt', labelAr: 'استلام البضائع' },
  { id: 'customers', label: 'Customers', labelAr: 'العملاء' },
  { id: 'vendors', label: 'Vendors', labelAr: 'الموردون' },
  { id: 'sales', label: 'Sales', labelAr: 'المبيعات' },
  { id: 'return-register', label: 'Sales Returns', labelAr: 'مرتجعات المبيعات' },
  { id: 'return-history', label: 'Sales Return History', labelAr: 'سجل مرتجعات المبيعات' },
  { id: 'accounts', label: 'Accounts & Cash Book', labelAr: 'الحسابات ودفتر النقدية' },
  { id: 'reports', label: 'Reports', labelAr: 'التقارير' },
  { id: 'organization-hr', label: 'HR', labelAr: 'الموارد البشرية' },
  { id: 'salary-process', label: 'Salary Process', labelAr: 'معالجة الرواتب' },
  { id: 'shift', label: 'Shift', labelAr: 'الوردية' },
  { id: 'files', label: 'Files', labelAr: 'الملفات' },
  { id: 'settings', label: 'Settings', labelAr: 'الإعدادات' },
] as const;

export type AppComponentId = (typeof APP_COMPONENTS)[number]['id'];
export type VersionComponentPolicies = Partial<Record<AppVersion, AppComponentId[]>>;

export type InventoryOptionType = 'category' | 'brand' | 'taxRate' | 'unit';

export interface InventoryOption {
  id: number;
  type: InventoryOptionType;
  value: string;
  imageData?: string;
  isDefault?: boolean;
  hideFromCatalogue?: boolean;
  sortOrder?: number;
}

export interface ProductMultiUnit {
  id: string;
  name: string;
  barcode: string;
  unitsPerBase: number;
  price: number | null;
}

export interface ProductAdditionalBarcode {
  barcode: string;
  unitId: string | null;
}

export type UserRole = 'admin' | 'cashier' | 'custom';

export type TaxType = 'inclusive' | 'exclusive';

export interface FastMovingTabConfig {
  name: string;
  productIds: Array<number | null>;
}

export type AppScreenMode = 'pos' | 'rpos' | 'erp' | 'flyerp';
export type AppMenuType = 'launcher' | 'sidebar-flyerp';

export type PosScreenLayout = 'pos' | 'rpos';
export type CatalogCategoryDisplay = 'scroll' | 'wrap';

export interface UserSession {
  id?: number;
  username: string;
  role: UserRole;
  displayName: string;
  permissions?: string[];
  demoMode?: boolean;
  demoExpiresAt?: string;
  registeredSystem?: boolean;
  appVersion?: AppVersion;
  demoScreenType?: PosScreenLayout;
}

export interface DemoActivationResult {
  username: string;
  expiresAt: string;
  appVersion: AppVersion;
  screenType: PosScreenLayout;
  permissions: string[];
}

export interface UserAccount {
  id: number;
  username: string;
  role: UserRole;
  displayName: string;
  permissions: string[];
}

export type RegistrationRequestType = 'demo' | 'license';
export type RegistrationRequestStatus = 'pending' | 'approved' | 'rejected';
export type DemoAccessStatus =
  | 'never'
  | 'pending'
  | 'awaiting-activation'
  | 'deactivated'
  | 'previous-request'
  | 'active'
  | 'expired'
  | 'registered'
  | 'blocked';

export interface RegistrationRequest {
  id: number;
  requestType: RegistrationRequestType;
  systemCode: string;
  submittedKey: string;
  requestedBy: string;
  status: RegistrationRequestStatus;
  createdAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
}

export interface Customer {
  id: number;
  name: string;
  nameAr?: string;
  phone: string;
  email: string;
  address: string;
  buildingNo?: string;
  streetName?: string;
  district?: string;
  city?: string;
  postalCode?: string;
  country?: string;
  vatNumber?: string;
  crNumber?: string;
  creditLimit?: number;
  creditDays?: number;
  isVendor?: boolean;
  linkedVendorId?: number | null;
  notes: string;
  createdAt: string;
  totalSpent: number;
  ordersCount: number;
}

export interface Vendor {
  id: number;
  name: string;
  nameAr?: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  buildingNo?: string;
  streetName?: string;
  district?: string;
  city?: string;
  postalCode?: string;
  country?: string;
  taxNumber: string;
  crNumber?: string;
  isCustomer?: boolean;
  linkedCustomerId?: number | null;
  createdAt: string;
  totalPurchased: number;
  purchasesCount: number;
}

export interface ProductFlavor {
  name: string;
  price?: number | null;
}

export type WarrantyUnit = 'days' | 'months' | 'years';
export type WarrantyClaimStatus = 'open' | 'in_progress' | 'resolved' | 'replaced' | 'rejected';

export interface DeliveryPlatform {
  id: string;
  name: string;
  nameAr?: string;
  color: string;
  commissionPercent: number;
  commissionVatPercent: number;
  priceMarkupPercent: number;
  enabled: boolean;
}

export interface RestaurantFloor {
  id: number;
  name: string;
  nameAr?: string;
  sortOrder: number;
}

export interface RestaurantTable {
  id: number;
  floorId: number;
  code: string;
  name: string;
  seats: number;
  sortOrder: number;
  isActive: boolean;
}

export type RunningOrderStatus = 'NEW' | 'PREPARING' | 'READY' | 'SERVED';

export interface RunningOrderItem {
  lineId: string;
  productId: number;
  sku: string;
  name: string;
  nameAr?: string;
  quantity: number;
  unitPrice: number;
  unitId?: string;
  unitName?: string;
  unitsPerBase?: number;
  flavor?: string;
  description?: string;
  kotSentQuantity?: number;
}

export interface RunningOrder {
  id: number;
  orderNumber: string;
  tableId: number | null;
  tableCode?: string;
  tableName?: string;
  floorName?: string;
  orderType: 'dine_in' | 'take_away' | 'delivery';
  deliveryPlatformId?: string;
  deliveryPlatformName?: string;
  deliveryOrderRef?: string;
  customerName: string;
  waiterName: string;
  status: RunningOrderStatus;
  notes?: string;
  items: RunningOrderItem[];
  subtotal: number;
  taxAmount: number;
  total: number;
  billPrinted: boolean;
  kotPrintedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_DELIVERY_PLATFORMS: DeliveryPlatform[] = [
  {
    id: 'hungerstation',
    name: 'HungerStation',
    nameAr: 'هنقرستيشن',
    color: '#eab308',
    commissionPercent: 22,
    commissionVatPercent: 15,
    priceMarkupPercent: 0,
    enabled: true,
  },
  {
    id: 'keeta',
    name: 'Keeta',
    nameAr: 'كيتا',
    color: '#16a34a',
    commissionPercent: 20,
    commissionVatPercent: 15,
    priceMarkupPercent: 0,
    enabled: true,
  },
  {
    id: 'jahez',
    name: 'Jahez',
    nameAr: 'جاهز',
    color: '#dc2626',
    commissionPercent: 20,
    commissionVatPercent: 15,
    priceMarkupPercent: 0,
    enabled: true,
  },
  {
    id: 'toyou',
    name: 'ToYou',
    nameAr: 'تويو',
    color: '#2563eb',
    commissionPercent: 20,
    commissionVatPercent: 15,
    priceMarkupPercent: 0,
    enabled: false,
  },
];

export interface Product {
  id: number;
  sku: string;
  barcode: string;
  name: string;
  nameAr?: string;
  category: string;
  brand?: string;
  costPrice: number;
  retailPrice: number;
  taxRate?: number; // Tax percentage (e.g. 15%)
  imageData?: string;
  imagePath?: string;
  requiresItinerary?: boolean;
  enableFlavors?: boolean;
  flavors?: ProductFlavor[];
  warrantyEnabled?: boolean;
  warrantyDuration?: number;
  warrantyUnit?: WarrantyUnit;
  warrantyTerms?: string;
  fastMoving?: boolean;
  stock: number;
  reorderLevel: number;
  unit: string;
  multiUnits?: ProductMultiUnit[];
  defaultSalesUnitId?: string;
  defaultPurchaseUnitId?: string;
  defaultReportUnitId?: string;
  additionalBarcodes?: ProductAdditionalBarcode[];
  isActive?: boolean;
  mergedIntoProductId?: number | null;
  showInSales?: boolean;
  showInPurchase?: boolean;
  platformPrices?: Record<string, number>;
  updatedAt: string;
}

export interface CartItem {
  product: Product;
  description?: string;
  quantity: number;
  unitId?: string;
  unitName?: string;
  baseUnit?: string;
  unitsPerBase?: number;
  lineId?: string;
  scannedBarcode?: string;
  flavor?: string;
  serialNumber?: string;
  warrantyDuration?: number;
  warrantyUnit?: WarrantyUnit;
}

export type PaymentMethod = 'Cash' | 'Card' | 'Split' | (string & {});

export interface SaleItem {
  id: number;
  saleId: number;
  productId: number;
  sku: string;
  productName: string;
  nameAr?: string;
  description?: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  unitId?: string;
  unitName?: string;
  baseUnit?: string;
  unitsPerBase?: number;
  unitCost?: number;
  returnedQuantity?: number;
  taxRate?: number;
  taxAmount?: number;
  discountAmount?: number;
  warrantyDuration?: number;
  warrantyUnit?: WarrantyUnit;
  warrantyExpiresAt?: string;
  warrantyTerms?: string;
  serialNumber?: string;
}

export interface WarrantyClaim {
  id: number;
  claimNumber: string;
  saleId: number;
  saleItemId: number;
  receiptNumber: string;
  productId: number;
  productName: string;
  productNameAr?: string;
  sku: string;
  serialNumber?: string;
  customerId?: number;
  customerName: string;
  customerPhone?: string;
  warrantyDuration?: number;
  warrantyUnit?: WarrantyUnit;
  warrantyExpiresAt?: string;
  issueDescription: string;
  resolutionNotes?: string;
  status: WarrantyClaimStatus;
  claimDate: string;
  resolvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Sale {
  id: number;
  appScreenMode?: AppScreenMode;
  receiptNumber: string;
  kotNumber?: string;
  createdAt: string;
  invoiceDate?: string;
  cashierName: string;
  employeeName?: string;
  orderType?: 'dine_in' | 'take_away' | 'delivery' | '';
  deliveryPlatformId?: string;
  deliveryPlatformName?: string;
  deliveryOrderRef?: string;
  deliveryCommissionPercent?: number;
  deliveryCommissionAmount?: number;
  deliveryCommissionVatAmount?: number;
  tableName?: string;
  waiterName?: string;
  customerName: string;
  customerId?: number | null;
  subtotal: number;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  discountAmount: number;
  taxType?: TaxType;
  taxRate: number;
  taxAmount: number;
  total: number;
  paymentMethod: PaymentMethod;
  amountTendered: number;
  changeDue: number;
  status: 'COMPLETED' | 'VOIDED' | 'DRAFT';
  returnStatus?: 'PARTIAL' | 'FULL';
  returnedTotal?: number;
  returnedTaxAmount?: number;
  returnPaymentMethods?: PaymentMethod[];
  cashbookSettledAmount?: number;
  items: SaleItem[];
}

export interface CreateSaleReturnInput {
  cashierName: string;
  paymentMethod: PaymentMethod;
  items: Array<{
    saleItemId: number;
    quantity: number;
  }>;
}

export interface CreateSalesReturnVoucherInput {
  cashierName: string;
  employeeName?: string;
  paymentMethod: PaymentMethod;
  sales: Array<{
    saleId: number;
    items: Array<{
      saleItemId: number;
      quantity: number;
    }>;
  }>;
}

export interface SalesReturnVoucherItem {
  saleId: number;
  receiptNumber: string;
  saleItemId: number;
  productName: string;
  nameAr?: string;
  sku: string;
  quantity: number;
  unitName?: string;
  refundAmount: number;
}

export interface SalesReturnVoucher {
  id: number;
  voucherNumber: string;
  createdAt: string;
  cashierName: string;
  employeeName?: string;
  paymentMethod: PaymentMethod;
  refundAmount: number;
  taxRefundAmount: number;
  sourceInvoices: string[];
  items: SalesReturnVoucherItem[];
}

export type SalesOrderStatus =
  | 'draft'
  | 'confirmed'
  | 'partially_invoiced'
  | 'invoiced'
  | 'cancelled';

export type SalesQuotationStatus =
  | 'draft'
  | 'sent'
  | 'accepted'
  | 'invoiced'
  | 'cancelled';

export interface SalesQuotationItem {
  id: number;
  quotationId: number;
  productId: number;
  sku: string;
  productName: string;
  nameAr?: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  taxAmount: number;
  lineTotal: number;
  unitName?: string;
}

export type QuotationListMarkerType = 'none' | 'alpha' | 'number' | 'bullet';
export type QuotationSectionPlacement = 'before' | 'after';

export interface QuotationSubSection {
  id: string;
  subHeading: string;
  description: string;
}

export interface QuotationExtraSection {
  id: string;
  placement: QuotationSectionPlacement;
  heading: string;
  description: string;
  headingType: QuotationListMarkerType;
  subHeadingType: QuotationListMarkerType;
  subSections: QuotationSubSection[];
}

export interface SalesQuotation {
  id: number;
  quotationNumber: string;
  quotationHeader: string;
  createdAt: string;
  updatedAt: string;
  quotationDate: string;
  validUntilDate?: string;
  status: SalesQuotationStatus;
  customerId?: number;
  customerName: string;
  customerPhone?: string;
  customerTaxNumber?: string;
  invoiceType: 'b2c' | 'b2b';
  taxType: 'inclusive' | 'exclusive';
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  paymentMethod: PaymentMethod;
  notes?: string;
  cashierName: string;
  employeeName?: string;
  convertedSaleId?: number;
  convertedReceiptNumber?: string;
  extraDetails?: QuotationExtraSection[];
  items: SalesQuotationItem[];
}

export interface CreateSalesQuotationItemInput {
  productId: number;
  sku: string;
  productName: string;
  nameAr?: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  taxAmount: number;
  lineTotal: number;
  unitName?: string;
}

export interface CreateSalesQuotationInput {
  quotationHeader?: string;
  quotationDate: string;
  validUntilDate?: string;
  status: 'draft' | 'sent';
  customerId?: number;
  customerName: string;
  customerPhone?: string;
  customerTaxNumber?: string;
  invoiceType: 'b2c' | 'b2b';
  taxType: 'inclusive' | 'exclusive';
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  paymentMethod: PaymentMethod;
  notes?: string;
  cashierName: string;
  employeeName?: string;
  extraDetails?: QuotationExtraSection[];
  items: CreateSalesQuotationItemInput[];
}

export interface SalesOrderItem {
  id: number;
  orderId: number;
  productId: number;
  sku: string;
  productName: string;
  nameAr?: string;
  quantity: number;
  invoicedQuantity: number;
  unitPrice: number;
  discountAmount: number;
  taxAmount: number;
  lineTotal: number;
  unitName?: string;
}

export interface SalesOrder {
  id: number;
  orderNumber: string;
  createdAt: string;
  updatedAt: string;
  orderDate: string;
  expectedDeliveryDate?: string;
  status: SalesOrderStatus;
  customerId?: number;
  customerName: string;
  customerPhone?: string;
  customerTaxNumber?: string;
  invoiceType: 'b2c' | 'b2b';
  taxType: 'inclusive' | 'exclusive';
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  advancePaid: number;
  paymentMethod: PaymentMethod;
  notes?: string;
  cashierName: string;
  employeeName?: string;
  convertedSaleId?: number;
  convertedReceiptNumber?: string;
  items: SalesOrderItem[];
}

export interface CreateSalesOrderItemInput {
  productId: number;
  sku: string;
  productName: string;
  nameAr?: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  taxAmount: number;
  lineTotal: number;
  unitName?: string;
}

export interface CreateSalesOrderInput {
  orderDate: string;
  expectedDeliveryDate?: string;
  status: 'draft' | 'confirmed';
  customerId?: number;
  customerName: string;
  customerPhone?: string;
  customerTaxNumber?: string;
  invoiceType: 'b2c' | 'b2b';
  taxType: 'inclusive' | 'exclusive';
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  advancePaid: number;
  paymentMethod: PaymentMethod;
  notes?: string;
  cashierName: string;
  employeeName?: string;
  items: CreateSalesOrderItemInput[];
}

export interface PurchaseItem {
  id: number;
  purchaseId: number;
  productId: number;
  sku: string;
  productName: string;
  quantity: number;
  unitCost: number;
  lineTotal: number;
}

export interface PurchaseEntry {
  id: number;
  invoiceNumber: string;
  vendorId: number;
  vendorName: string;
  createdAt: string;
  receivedDate: string;
  subtotal: number;
  taxAmount: number;
  shippingCost: number;
  total: number;
  paidAmount: number;
  cashbookSettledAmount?: number;
  paymentStatus: 'PAID' | 'PENDING' | 'PARTIAL';
  notes: string;
  employeeName?: string;
  items: PurchaseItem[];
}

export interface PurchaseReturnItem {
  id: number;
  voucherId: number;
  purchaseItemId: number;
  productId: number;
  sku: string;
  productName: string;
  quantity: number;
  unitCost: number;
  lineTotal: number;
}

export interface PurchaseReturnVoucher {
  id: number;
  voucherNumber: string;
  purchaseId: number;
  invoiceNumber: string;
  vendorId: number;
  vendorName: string;
  createdAt: string;
  subtotal: number;
  taxAmount: number;
  total: number;
  notes: string;
  employeeName?: string;
  items: PurchaseReturnItem[];
}

export interface CreatePurchaseReturnInput {
  purchaseId: number;
  items: Array<{
    purchaseItemId: number;
    quantity: number;
  }>;
  notes?: string;
  employeeName?: string;
}

export type GoodsReceiptStatus = 'draft' | 'received' | 'invoiced' | 'cancelled';

export interface GoodsReceiptItem {
  id: number;
  goodsReceiptId: number;
  productId: number;
  sku: string;
  barcode: string;
  productName: string;
  nameAr?: string;
  unitId?: string;
  unitName: string;
  unitsPerBase: number;
  orderedQty: number;
  receivedQty: number;
  damagedQty: number;
  unitCost: number;
  batchNumber?: string;
  expiryDate?: string;
  remarks?: string;
}

export interface GoodsReceipt {
  id: number;
  grnNumber: string;
  receiptDate: string;
  vendorId?: number | null;
  vendorName: string;
  deliveryNoteNumber: string;
  referenceNumber: string;
  receivedBy: string;
  status: GoodsReceiptStatus;
  notes: string;
  linkedPurchaseId?: number | null;
  linkedInvoiceNumber?: string;
  createdAt: string;
  updatedAt: string;
  items: GoodsReceiptItem[];
}

export interface CreateGoodsReceiptItemInput {
  productId: number;
  sku?: string;
  barcode?: string;
  productName?: string;
  nameAr?: string;
  unitId?: string;
  unitName?: string;
  unitsPerBase?: number;
  orderedQty?: number;
  receivedQty: number;
  damagedQty?: number;
  unitCost?: number;
  batchNumber?: string;
  expiryDate?: string;
  remarks?: string;
}

export interface CreateGoodsReceiptInput {
  receiptDate: string;
  vendorId?: number | null;
  vendorName?: string;
  deliveryNoteNumber?: string;
  referenceNumber?: string;
  receivedBy?: string;
  status: 'draft' | 'received';
  notes?: string;
  items: CreateGoodsReceiptItemInput[];
}

export type RepackingStatus = 'completed' | 'cancelled';

export interface RepackingOutputItem {
  id: number;
  repackingId: number;
  productId: number;
  sku: string;
  barcode: string;
  productName: string;
  nameAr?: string;
  unitId?: string;
  unitName?: string;
  unitsPerBase?: number;
  packWeight: number;
  packCount: number;
  totalWeight: number;
  allocatedUnitCost: number;
  retailPrice: number;
}

export interface RepackingVoucher {
  id: number;
  voucherNumber: string;
  repackDate: string;
  sourceProductId: number;
  sourceSku: string;
  sourceProductName: string;
  sourceUnit: string;
  sourceQty: number;
  measurePerUnit: number;
  measureUnit: string;
  sourceUnitCost: number;
  wastageQty: number;
  packingCost: number;
  packingDate: string;
  expiryDate: string;
  batchNumber: string;
  status: RepackingStatus;
  notes: string;
  createdBy: string;
  createdAt: string;
  items: RepackingOutputItem[];
}

export interface CreateRepackingOutputItemInput {
  productId?: number;
  unitId?: string;
  unitName?: string;
  barcode?: string;
  packWeight: number;
  packCount: number;
  retailPrice?: number;
}

export interface CreateRepackingInput {
  repackDate: string;
  sourceProductId: number;
  sourceQty: number;
  measurePerUnit?: number;
  measureUnit?: string;
  wastageQty?: number;
  packingCost?: number;
  packingDate?: string;
  expiryDate?: string;
  batchNumber?: string;
  notes?: string;
  createdBy?: string;
  updateOutputCostPrices?: boolean;
  items: CreateRepackingOutputItemInput[];
}

export type ScrapBuyingStatus = 'temporary' | 'invoiced' | 'cancelled';

export interface ScrapBuyingItem {
  id: number;
  voucherId: number;
  productId: number;
  sku: string;
  productName: string;
  nameAr?: string;
  unit: string;
  unitsPerBase: number;
  grossWeight: number;
  deductionWeight: number;
  deductionReason: string;
  netWeight: number;
  rate: number;
  lineTotal: number;
}

export interface ScrapBuyingVoucher {
  id: number;
  voucherNumber: string;
  buyingDate: string;
  vendorId?: number | null;
  vendorName: string;
  sellerIdNumber: string;
  sellerPhone: string;
  vehiclePlate: string;
  driverName: string;
  subtotal: number;
  paidAmount: number;
  paymentType?: 'CASH' | 'BANK' | null;
  linkedPaymentEntryId?: number | null;
  linkedPaymentReference: string;
  status: ScrapBuyingStatus;
  linkedPurchaseId?: number | null;
  linkedInvoiceNumber: string;
  notes: string;
  createdBy: string;
  createdAt: string;
  items: ScrapBuyingItem[];
}

export interface CreateScrapBuyingItemInput {
  productId: number;
  unit?: string;
  unitsPerBase?: number;
  grossWeight: number;
  deductionWeight?: number;
  deductionReason?: string;
  rate: number;
}

export interface CreateScrapBuyingInput {
  buyingDate: string;
  vendorId?: number | null;
  vendorName?: string;
  sellerIdNumber?: string;
  sellerPhone?: string;
  vehiclePlate?: string;
  driverName?: string;
  paidAmount?: number;
  paymentType?: 'CASH' | 'BANK';
  notes?: string;
  createdBy?: string;
  items: CreateScrapBuyingItemInput[];
}

export interface FinalizeScrapBuyingInput {
  voucherIds: number[];
  supplierInvoiceNumber: string;
  invoiceDate?: string;
  taxRate?: number;
  notes?: string;
}

export type CashbookSettlementType = 'ON_ACCOUNT' | 'AGAINST_REF' | 'ADVANCE';

export interface CashbookBillAllocation {
  id: number;
  cashbookEntryId: number;
  voucherType: 'SALE' | 'PURCHASE';
  voucherId: number;
  voucherNumber: string;
  allocatedAmount: number;
  createdAt: string;
}

export interface CashbookBillAllocationInput {
  voucherType: 'SALE' | 'PURCHASE';
  voucherId: number;
  voucherNumber: string;
  allocatedAmount: number;
}

export interface CashbookEntry {
  id: number;
  entryDate: string;
  direction: 'IN' | 'OUT';
  category: string;
  paymentType?: 'CASH' | 'BANK';
  accountName?: string;
  description: string;
  amount: number;
  reference: string;
  employeeName?: string;
  settlementType?: CashbookSettlementType;
  allocations?: CashbookBillAllocation[];
  createdBy: string;
  createdAt: string;
}

export interface CashbookOpeningBalance {
  entryDate: string;
  amount: number;
}

export interface BankAccount {
  id: number;
  name: string;
  bankName: string;
  accountNumber: string;
  createdAt: string;
}

export interface CreateBankAccountInput {
  name: string;
  bankName: string;
  accountNumber: string;
}

export interface LedgerOpeningBalance {
  accountKey: string;
  entryDate: string;
  amount: number;
}

export type ChartAccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';

export interface ChartAccount {
  id: number;
  code: string;
  name: string;
  nameAr: string;
  accountType: ChartAccountType;
  subType: string;
  parentId: number | null;
  normalBalance: 'DEBIT' | 'CREDIT';
  description: string;
  isSystem: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface CreateChartAccountInput {
  code: string;
  name: string;
  nameAr: string;
  accountType: ChartAccountType;
  subType: string;
  parentId: number | null;
  normalBalance: 'DEBIT' | 'CREDIT';
  description: string;
  isActive: boolean;
}

export interface BankTerminal {
  id: number;
  name: string;
  terminalId: string;
  bankName: string;
  bankAccountId: number | null;
  status: 'active' | 'inactive';
  createdAt: string;
}

export interface CreateBankTerminalInput {
  name: string;
  terminalId: string;
  bankName: string;
  bankAccountId: number | null;
  status: BankTerminal['status'];
}

export interface TerminalSettlement {
  id: number;
  settlementDate: string;
  terminalId: number | null;
  terminalName: string;
  bankAccountId: number | null;
  bankAccountName: string;
  madaAmount: number;
  visaAmount: number;
  mastercardAmount: number;
  otherAmount: number;
  grossAmount: number;
  feeAmount: number;
  netAmount: number;
  reference: string;
  notes: string;
  status: 'PENDING' | 'CREDITED';
  creditedDate: string | null;
  cashbookEntryId: number | null;
  statementEntryId: number | null;
  createdAt: string;
}

export interface CreateTerminalSettlementInput {
  settlementDate: string;
  terminalId: number | null;
  bankAccountId: number | null;
  madaAmount: number;
  visaAmount: number;
  mastercardAmount: number;
  otherAmount: number;
  feeAmount: number;
  reference: string;
  notes: string;
  creditImmediately?: boolean;
  creditedDate?: string;
}

export interface BankStatementEntry {
  id: number;
  bankAccountId: number;
  transactionDate: string;
  direction: 'IN' | 'OUT';
  amount: number;
  description: string;
  reference: string;
  matchedCashbookEntryId: number | null;
  createdAt: string;
}

export interface CreateBankStatementEntryInput {
  bankAccountId: number;
  transactionDate: string;
  direction: 'IN' | 'OUT';
  amount: number;
  description: string;
  reference: string;
}

export interface CashierShift {
  id: number;
  cashierUsername: string;
  cashierName: string;
  openedAt: string;
  openingCash: number;
  closedAt: string | null;
  closingCash: number | null;
}

export interface ShiftPaymentSummary {
  paymentMethod: string;
  count: number;
  amount: number;
}

export interface ShiftBankAccountSummary {
  accountName: string;
  count: number;
  moneyIn: number;
  moneyOut: number;
}

export interface CashierShiftReport {
  shiftId: number;
  from: string;
  to: string;
  transactionCount: number;
  sales: {
    count: number;
    amount: number;
    byPaymentMethod: ShiftPaymentSummary[];
  };
  returns: {
    count: number;
    amount: number;
    byPaymentMethod: ShiftPaymentSummary[];
  };
  cashbook: {
    count: number;
    countIn: number;
    countOut: number;
    moneyIn: number;
    moneyOut: number;
  };
  bank: {
    count: number;
    countIn: number;
    countOut: number;
    moneyIn: number;
    moneyOut: number;
    byAccount: ShiftBankAccountSummary[];
  };
}

export interface CreateCashbookEntryInput {
  entryDate: string;
  direction: 'IN' | 'OUT';
  category: string;
  paymentType?: 'CASH' | 'BANK';
  accountName?: string;
  description: string;
  amount: number;
  reference?: string;
  employeeName?: string;
  settlementType?: CashbookSettlementType;
  allocations?: CashbookBillAllocationInput[];
  createdBy: string;
}

export type PaperWidth = '80mm' | '58mm' | 'A4' | 'A5' | 'Custom';

export type PrintDocumentType =
  | 'sales-invoice'
  | 'sales-quotation'
  | 'cash-receipt'
  | 'bank-receipt'
  | 'sales-return'
  | 'purchase-invoice'
  | 'purchase-return'
  | 'goods-receipt'
  | 'kot'
  | 'ledger-statement'
  | 'shift-report'
  | 'saudi-vat-report';

export interface PrintDocumentProfile {
  templateId: string;
  printerName?: string;
  printerMode?: 'system-default' | 'saved-printer' | 'choose-at-print-time';
  marginsMm?: Partial<InvoiceMarginsMm>;
  customWidthMm?: number;
  customHeightMm?: number;
  enableLogo?: boolean;
  logoDataUrl?: string;
  enableEnglish?: boolean;
  enableArabic?: boolean;
  footer?: string;
  footerAr?: string;
}

export interface InvoiceMarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface InvoiceTemplateSettings {
  defaultPrinter?: string;
  printerMode?: 'system-default' | 'saved-printer' | 'choose-at-print-time';
  invoiceMarginsMm?: Partial<InvoiceMarginsMm>;
  invoiceShowProductName?: boolean;
  invoiceShowProductNameAr?: boolean;
  invoiceShowBarcode?: boolean;
  invoiceShowCustomerInfo?: boolean;
  invoiceShowCashierName?: boolean;
  invoiceShowTaxDetails?: boolean;
  invoiceShowStoreAddress?: boolean;
  invoiceShowStoreLogo?: boolean;
  invoiceShowReceiptBarcode?: boolean;
  invoiceShowFooter?: boolean;
  invoiceShowQrCode?: boolean;
}

export interface RegistrationDetails {
  businessName: string;
  address: string;
  mobileNumber: string;
  licenseNumber?: string;
  systemCode: string;
  username: string;
  appVersion: AppVersion;
  amcStartDate?: string | null;
  amcEndDate?: string | null;
  amcNotes?: string;
}

export type ScreenSaverTransitionEffect =
  | 'fade'
  | 'zoom-in'
  | 'zoom-out'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'blur'
  | 'flip';

export interface ScreenSaverImageItem {
  id: string;
  imageDataUrl: string;
  name?: string;
  transition: ScreenSaverTransitionEffect;
}

export type VoucherNumberType =
  | 'salesInvoice'
  | 'salesDraft'
  | 'salesReturn'
  | 'purchase'
  | 'purchaseReturn'
  | 'goodsReceipt'
  | 'repacking'
  | 'scrapBuying'
  | 'salesOrder'
  | 'salesQuotation'
  | 'warrantyClaim'
  | 'cashbookReceipt'
  | 'cashbookPayment';

export interface VoucherNumberRule {
  prefix: string;
  nextNumber: number;
  padding: number;
  includeYear: boolean;
}

export type VoucherNumberSettings = Partial<Record<VoucherNumberType, Partial<VoucherNumberRule>>>;

export interface StoreSettings {
  storeName: string;
  storeNameAr?: string; // اسم المتجر / الشركة بالعربية
  storeLogoDataUrl?: string;
  launcherBackgroundDataUrl?: string;
  crNumber?: string; // السجل التجاري (Commercial Registration)
  address: string;
  buildingNo?: string; // رقم المبنى (Building No.)
  additionalNo?: string; // الرقم الإضافي (Additional Number)
  streetName?: string; // اسم الشارع (Street Name)
  district?: string; // الحي (District)
  city?: string; // المدينة (City - Riyadh, Jeddah, etc.)
  stateProvince?: string; // State or province
  postalCode?: string; // الرمز البريدي (Postal Code)
  country?: string; // الدولة (Country - Saudi Arabia)
  phone: string;
  email?: string;
  taxId: string; // الرقم الضريبي (Saudi VAT ID - 15 digits)
  taxRate: number; // ضريبة القيمة المضافة (Saudi standard 15%)
  taxType: TaxType; // 'inclusive' (tax included in retail price) or 'exclusive' (tax added on top)
  currencySymbol: string; // SAR or ر.س
  receiptFooter: string;
  receiptFooterAr?: string; // تذييل الفاتورة بالعربية
  paperWidth: PaperWidth;
  printerOnline: boolean;
  cashierName: string;

  // POS Screen & Layout Models
  posScreenLayout: PosScreenLayout;
  customerDisplayShowProductImages?: boolean;
  customerDisplayTicketPreviewEnabled?: boolean;
  customerDisplayScreenSaverEnabled?: boolean;
  customerDisplayScreenSaverTimeoutSec?: number;
  customerDisplayScreenSaverSlideDurationSec?: number;
  customerDisplayScreenSaverImages?: ScreenSaverImageItem[];
  productCardWidthIn?: number;
  productCardHeightIn?: number;
  categoryCardWidthIn?: number;
  categoryCardHeightIn?: number;
  catalogCategoryDisplay?: CatalogCategoryDisplay;

  // Operational & Sales Settings
  menuType?: AppMenuType;
  barcodeScanBeep: boolean;
  allowNegativeStock: boolean;
  enableDeliveryPlatforms?: boolean;
  deliveryPlatforms?: DeliveryPlatform[];
  enableTableManagement?: boolean;
  enableOrderManagement?: boolean;
  roundTotalToFiveCents: boolean;
  autoPrintReceiptOnSale: boolean;
  defaultReceiptAction?: 'print' | 'done'; // Default completion action: 'print' (Print & New Sale) or 'done' (Done without print & New Sale)
  decimalPoints?: number; // Number of decimal places for price & quantity display (default: 2)
  receiptBarcodeEnabled: boolean;
  enableStockAlertsOnCheckout: boolean;
  defaultCustomer: string;
  allowInvoiceDateEdit?: boolean;
  paymentMethods?: string[];
  kotPrinter?: string;
  enableKot?: boolean;
  enableCashReceipt?: boolean;
  posDefaultSearchField?: 'barcode' | 'name' | 'sku' | 'all';
  rposDefaultSearchField?: 'barcode' | 'all';
  rposDefaultCatalogView?: 'categories' | 'items';
  enableRposOrderTypePrompt?: boolean;
  fastMovingMode?: 'frequent' | 'manual';
  fastMovingTabs?: FastMovingTabConfig[];
  fastMovingShowImages?: boolean;
  enableProductImage?: boolean;
  enableFlavorOnBarcodeScan?: boolean;
  enableCounterShift?: boolean;
  enableDailyCounterShift?: boolean;
  dailyShiftOpenTime?: string;
  dailyShiftCloseTime?: string;
  dailyShiftCloseNextDay?: boolean;
  zatcaPhase?: '1' | '2';
  enableZatcaEinvoice?: boolean;
  voucherNumbering?: VoucherNumberSettings;

  // Application language
  appLanguage?: 'en' | 'ar';
  multiLanguageInvoices?: boolean;
  defaultPrinter?: string;
  invoiceShowProductName?: boolean;
  invoiceShowProductNameAr?: boolean;
  invoiceShowBarcode?: boolean;
  invoiceShowCustomerInfo?: boolean;
  invoiceShowCashierName?: boolean;
  invoiceShowTaxDetails?: boolean;
  invoiceShowStoreAddress?: boolean;
  invoiceShowStoreLogo?: boolean;
  invoiceLogoSizeMm?: number;
  invoiceShowReceiptBarcode?: boolean;
  invoiceShowFooter?: boolean;
  invoiceShowQrCode?: boolean;
  invoiceQrCodeSizeMm?: number;
  invoiceShowBankDetails?: boolean;
  invoiceBankAccountId?: number | null;
  invoiceBankAccountName?: string;
  invoiceBankName?: string;
  invoiceBankAccountNumber?: string;
  invoiceBankSwiftBic?: string;
  invoiceMarginsMm?: Partial<InvoiceMarginsMm>;
  invoiceTemplates?: Partial<Record<PaperWidth, InvoiceTemplateSettings>>;
  printDocumentFormats?: Partial<Record<PrintDocumentType, PaperWidth>>;
  printDocumentProfiles?: Partial<
    Record<PrintDocumentType, Partial<Record<PaperWidth, PrintDocumentProfile>>>
  >;
  appVersion?: AppVersion;
  disabledAppComponents?: AppComponentId[];
  versionComponentPolicies?: VersionComponentPolicies;
  demoUsername?: string;
  registeredSystem?: boolean;
  systemCodeBlocked?: boolean;
  registrationDetails?: RegistrationDetails;
}

export interface PrintJob {
  id: number;
  saleId: number;
  receiptNumber: string;
  createdAt: string;
  total: number;
  status: 'QUEUED' | 'PRINTED';
}
