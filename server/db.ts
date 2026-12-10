import fs from 'fs';
import path from 'path';
import { randomBytes } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  openSqliteDatabase,
  openSqliteFromBuffer,
  type CompatibleDatabase,
} from './sqliteAdapter';

type Database = CompatibleDatabase;
import { DEFAULT_DELIVERY_PLATFORMS } from '../src/types/pos';
import type {
  Customer,
  DeliveryPlatform,
  RestaurantFloor,
  RestaurantTable,
  RunningOrder,
  RunningOrderItem,
  RunningOrderStatus,
  CashbookBillAllocation,
  CashbookBillAllocationInput,
  CashbookEntry,
  CashbookOpeningBalance,
  CashbookSettlementType,
  CashierShift,
  CashierShiftReport,
  BankAccount,
  ChartAccount,
  ChartAccountType,
  CreateChartAccountInput,
  LedgerOpeningBalance,
  BankTerminal,
  BankStatementEntry,
  CreateBankAccountInput,
  CreateBankTerminalInput,
  CreateBankStatementEntryInput,
  CreateCashbookEntryInput,
  CreateTerminalSettlementInput,
  TerminalSettlement,
  AppComponentId,
  AppScreenMode,
  InventoryOption,
  InventoryOptionType,
  ProductAdditionalBarcode,
  CreateSaleReturnInput,
  PaymentMethod,
  PrintJob,
  Product,
  ProductCategory,
  ProductFlavor,
  ProductMultiUnit,
  RegistrationRequest,
  RegistrationDetails,
  RegistrationRequestStatus,
  RegistrationRequestType,
  PurchaseReturnVoucher,
  PurchaseReturnItem,
  PurchaseEntry,
  PurchaseItem,
  CreatePurchaseReturnInput,
  GoodsReceipt,
  GoodsReceiptItem,
  GoodsReceiptStatus,
  CreateGoodsReceiptInput,
  RepackingVoucher,
  RepackingOutputItem,
  RepackingStatus,
  CreateRepackingInput,
  ScrapBuyingVoucher,
  ScrapBuyingItem,
  ScrapBuyingStatus,
  CreateScrapBuyingInput,
  FinalizeScrapBuyingInput,
  Sale,
  SaleItem,
  SalesOrder,
  SalesOrderItem,
  SalesOrderStatus,
  CreateSalesOrderInput,
  SalesQuotation,
  SalesQuotationItem,
  SalesQuotationStatus,
  CreateSalesQuotationInput,
  SalesReturnVoucher,
  CreateSalesReturnVoucherInput,
  WarrantyClaim,
  WarrantyClaimStatus,
  WarrantyUnit,
  ScreenSaverImageItem,
  ScreenSaverTransitionEffect,
  StoreSettings,
  UserAccount,
  UserSession,
  Vendor,
  VoucherNumberSettings,
  VoucherNumberType,
} from '../src/types/pos';
import { APP_COMPONENTS, APP_VERSIONS } from '../src/types/pos';
import { parseVersionComponentPolicies } from '../src/utils/versionComponentPolicies';
import { formatVoucherNumber, resolveVoucherNumberRule } from '../src/utils/voucherNumbering';
import { calculateSaleReturnRefund } from '../src/utils/saleReturns';
import { calculateSalesTax } from '../src/utils/salesTax';
import { isFlyErpServiceCategory } from '../src/utils/flyErpServices';
import { getKotNumberFromInvoice } from '../src/utils/documentNumbers';
import { getCashbookAccountImpacts } from '../src/utils/cashbookAccounting';
import { createFallbackSystemCode, readPersistentSystemCode } from './systemIdentity';

const DATA_DIR = process.env.POS_DATA_DIR || path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'pos.sqlite');
const DEFAULT_POS_ADMIN_USERNAME = 'aptadmin';
const DEFAULT_POS_ADMIN_PASSWORD = 'aptpwd123';

let db: Database | null = null;

function saveDatabase(): void {
  if (!db) return;
  // Native SQLite WAL commits directly to disk on every statement/transaction.
  if (db.isWalMode) return;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

export function getDbEngine(): 'node-sqlite-wal' | 'sql.js' | 'uninitialized' {
  return db ? db.engine : 'uninitialized';
}

export function closeDb(): void {
  if (!db) return;
  try {
    db.close();
  } finally {
    db = null;
  }
}

export async function getDb(): Promise<Database> {
  if (db) return db;

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  // If the target DB doesn't exist, try copying from template if available
  if (!fs.existsSync(DB_PATH)) {
    const templateCandidates = [
      process.env.POS_TEMPLATE_DB,
      path.resolve(process.cwd(), 'data', 'pos.sqlite'),
    ].filter(Boolean) as string[];

    for (const tpl of templateCandidates) {
      if (fs.existsSync(tpl) && tpl !== DB_PATH) {
        try {
          fs.copyFileSync(tpl, DB_PATH);
          break;
        } catch {
          // Continue to fallback
        }
      }
    }
  }

  db = await openSqliteDatabase(DB_PATH);
  console.log(`[aptPOS DB] Opened ${DB_PATH} (${db.engine})`);

  initSchema(db);
  seedInitialData(db);
  seedInventoryOptions(db);
  saveDatabase();
  return db;
}

function migrateOptionalProductBarcodes(database: Database): void {
  const hasProductItinerary = database
    .exec('PRAGMA table_info(products)')[0]?.values
    .some((row) => String(row[1]) === 'requires_itinerary') || false;
  const indexes = database.exec('PRAGMA index_list(products)')[0]?.values ?? [];
  const hasLegacyBarcodeConstraint = indexes.some((index) => {
    if (Number(index[2]) !== 1 || Number(index[4]) === 1) return false;
    const indexName = String(index[1]).replace(/"/g, '""');
    const columns = database.exec(`PRAGMA index_info("${indexName}")`)[0]?.values ?? [];
    return columns.some((column) => String(column[2]) === 'barcode');
  });

  if (hasLegacyBarcodeConstraint) {
    const foreignKeysEnabled =
      Number(database.exec('PRAGMA foreign_keys')[0]?.values[0]?.[0] ?? 0) === 1;
    database.run('PRAGMA foreign_keys = OFF');
    database.run('BEGIN IMMEDIATE');
    try {
      database.run(`
        CREATE TABLE products_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sku TEXT UNIQUE NOT NULL,
          barcode TEXT NOT NULL DEFAULT '',
          name TEXT NOT NULL,
          name_ar TEXT NOT NULL DEFAULT '',
          category TEXT NOT NULL,
          brand TEXT NOT NULL DEFAULT '',
          image_data TEXT NOT NULL DEFAULT '',
          image_path TEXT NOT NULL DEFAULT '',
          cost_price REAL NOT NULL DEFAULT 0,
          retail_price REAL NOT NULL DEFAULT 0,
          requires_itinerary INTEGER NOT NULL DEFAULT 0,
          stock INTEGER NOT NULL DEFAULT 0,
          reorder_level INTEGER NOT NULL DEFAULT 5,
          unit TEXT NOT NULL DEFAULT 'ea',
          multi_units TEXT NOT NULL DEFAULT '[]',
          updated_at TEXT NOT NULL,
          tax_rate REAL DEFAULT 15
        )
      `);
      database.run(`
        INSERT INTO products_new (
          id, sku, barcode, name, name_ar, category, brand, image_data, image_path,
          cost_price, retail_price, stock, reorder_level, unit, multi_units, updated_at, tax_rate,
          requires_itinerary
        )
        SELECT
          id, sku, barcode, name, name_ar, category, brand, image_data, image_path,
          cost_price, retail_price, stock, reorder_level, unit, multi_units, updated_at, tax_rate,
          ${hasProductItinerary ? 'requires_itinerary' : '0'}
        FROM products
      `);
      database.run('DROP TABLE products');
      database.run('ALTER TABLE products_new RENAME TO products');
      database.run('COMMIT');
    } catch (error) {
      database.run('ROLLBACK');
      throw error;
    } finally {
      database.run(`PRAGMA foreign_keys = ${foreignKeysEnabled ? 'ON' : 'OFF'}`);
    }
  }

  database.run(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_products_nonempty_barcode_unique
     ON products(barcode) WHERE TRIM(barcode) <> ''`
  );
  database.run('CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode)');
  database.run('CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku)');
  database.run(
    'CREATE INDEX IF NOT EXISTS idx_products_normalized_sku ON products(LOWER(TRIM(sku)))'
  );
  database.run(
    'CREATE INDEX IF NOT EXISTS idx_products_normalized_barcode ON products(LOWER(TRIM(barcode)))'
  );
}

function initSchema(database: Database): void {
  const hasColumn = (table: string, column: string) =>
    database.exec(`PRAGMA table_info(${table})`)[0]?.values.some(
      (row) => String(row[1]) === column
    ) || false;
  const hadProductTaxRate = hasColumn('products', 'tax_rate');
  const hadSaleItemTaxRate = hasColumn('sale_items', 'tax_rate');
  const hadSaleItemTaxAmount = hasColumn('sale_items', 'tax_amount');
  const hadSaleItemDiscountAmount = hasColumn('sale_items', 'discount_amount');

  database.run(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT UNIQUE NOT NULL,
      barcode TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      brand TEXT NOT NULL DEFAULT '',
      image_data TEXT NOT NULL DEFAULT '',
      image_path TEXT NOT NULL DEFAULT '',
      cost_price REAL NOT NULL DEFAULT 0,
      retail_price REAL NOT NULL DEFAULT 0,
      requires_itinerary INTEGER NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 0,
      reorder_level INTEGER NOT NULL DEFAULT 5,
      unit TEXT NOT NULL DEFAULT 'ea',
      multi_units TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS product_barcodes (
      barcode TEXT PRIMARY KEY COLLATE NOCASE,
      product_id INTEGER NOT NULL,
      unit_id TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL CHECK (kind IN ('unit', 'alias')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_number TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL,
      cashier_name TEXT NOT NULL,
      customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer / عميل نقدي',
      subtotal REAL NOT NULL,
      discount_type TEXT NOT NULL DEFAULT 'fixed',
      discount_value REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      tax_rate REAL NOT NULL DEFAULT 15.0,
      tax_type TEXT,
      tax_amount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL,
      payment_method TEXT NOT NULL,
      amount_tendered REAL NOT NULL,
      change_due REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'COMPLETED',
      app_screen_mode TEXT NOT NULL DEFAULT 'pos'
    );

    CREATE TABLE IF NOT EXISTS issued_invoice_numbers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales_drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      draft_number TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL,
      cashier_name TEXT NOT NULL,
      customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer / عميل نقدي',
      customer_id INTEGER,
      invoice_date TEXT,
      subtotal REAL NOT NULL,
      discount_type TEXT NOT NULL DEFAULT 'fixed',
      discount_value REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      tax_rate REAL NOT NULL DEFAULT 15.0,
      tax_type TEXT,
      tax_amount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL,
      payment_method TEXT NOT NULL,
      amount_tendered REAL NOT NULL,
      change_due REAL NOT NULL DEFAULT 0,
      app_screen_mode TEXT NOT NULL DEFAULT 'erp'
    );

    CREATE TABLE IF NOT EXISTS sales_draft_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      draft_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      sku TEXT NOT NULL,
      product_name TEXT NOT NULL,
      name_ar TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      line_total REAL NOT NULL,
      unit_id TEXT NOT NULL DEFAULT '',
      unit_name TEXT NOT NULL DEFAULT '',
      units_per_base INTEGER NOT NULL DEFAULT 1,
      tax_rate REAL,
      tax_amount REAL,
      discount_amount REAL,
      unit_cost REAL,
      warranty_duration INTEGER,
      warranty_unit TEXT DEFAULT '',
      warranty_expires_at TEXT DEFAULT '',
      warranty_terms TEXT DEFAULT '',
      serial_number TEXT DEFAULT '',
      FOREIGN KEY (draft_id) REFERENCES sales_drafts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      sku TEXT NOT NULL,
      product_name TEXT NOT NULL,
      name_ar TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      line_total REAL NOT NULL,
      unit_id TEXT NOT NULL DEFAULT '',
      unit_name TEXT NOT NULL DEFAULT '',
      units_per_base INTEGER NOT NULL DEFAULT 1,
      tax_rate REAL,
      tax_amount REAL,
      discount_amount REAL,
      unit_cost REAL,
      FOREIGN KEY (sale_id) REFERENCES sales(id)
    );

    CREATE TABLE IF NOT EXISTS sales_return_vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_number TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL,
      cashier_name TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      refund_amount REAL NOT NULL DEFAULT 0,
      tax_refund_amount REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS sale_returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL,
      voucher_id INTEGER,
      created_at TEXT NOT NULL,
      cashier_name TEXT NOT NULL,
      refund_amount REAL NOT NULL DEFAULT 0,
      tax_refund_amount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL,
      FOREIGN KEY (sale_id) REFERENCES sales(id)
    );

    CREATE TABLE IF NOT EXISTS sale_return_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      return_id INTEGER NOT NULL,
      sale_item_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      returned_quantity INTEGER NOT NULL,
      refund_amount REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (return_id) REFERENCES sale_returns(id),
      FOREIGN KEY (sale_item_id) REFERENCES sale_items(id)
    );

    CREATE TABLE IF NOT EXISTS sales_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      order_date TEXT NOT NULL,
      expected_delivery_date TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      customer_id INTEGER,
      customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer',
      customer_phone TEXT,
      customer_tax_number TEXT,
      invoice_type TEXT NOT NULL DEFAULT 'b2c',
      tax_type TEXT NOT NULL DEFAULT 'inclusive',
      subtotal REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      advance_paid REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      notes TEXT,
      cashier_name TEXT NOT NULL DEFAULT 'System',
      converted_sale_id INTEGER,
      converted_receipt_number TEXT,
      extra_details_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS sales_order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      sku TEXT NOT NULL,
      product_name TEXT NOT NULL,
      name_ar TEXT,
      quantity REAL NOT NULL DEFAULT 1,
      invoiced_quantity REAL NOT NULL DEFAULT 0,
      unit_price REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      unit_name TEXT,
      FOREIGN KEY (order_id) REFERENCES sales_orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sales_quotations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quotation_number TEXT UNIQUE NOT NULL,
      quotation_header TEXT NOT NULL DEFAULT 'Sales Quotation',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      quotation_date TEXT NOT NULL,
      valid_until_date TEXT,
      status TEXT NOT NULL DEFAULT 'sent',
      customer_id INTEGER,
      customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer',
      customer_phone TEXT,
      customer_tax_number TEXT,
      invoice_type TEXT NOT NULL DEFAULT 'b2c',
      tax_type TEXT NOT NULL DEFAULT 'inclusive',
      subtotal REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'Cash',
      notes TEXT,
      cashier_name TEXT NOT NULL DEFAULT 'System',
      converted_sale_id INTEGER,
      converted_receipt_number TEXT,
      extra_details_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS sales_quotation_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quotation_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      sku TEXT NOT NULL,
      product_name TEXT NOT NULL,
      name_ar TEXT,
      quantity REAL NOT NULL DEFAULT 1,
      unit_price REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      unit_name TEXT,
      FOREIGN KEY (quotation_id) REFERENCES sales_quotations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS goods_receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      grn_number TEXT UNIQUE NOT NULL,
      receipt_date TEXT NOT NULL,
      vendor_id INTEGER,
      vendor_name TEXT NOT NULL DEFAULT '',
      delivery_note_number TEXT NOT NULL DEFAULT '',
      reference_number TEXT NOT NULL DEFAULT '',
      received_by TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'received',
      notes TEXT NOT NULL DEFAULT '',
      linked_purchase_id INTEGER,
      linked_invoice_number TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS goods_receipt_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      goods_receipt_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      sku TEXT NOT NULL DEFAULT '',
      barcode TEXT NOT NULL DEFAULT '',
      product_name TEXT NOT NULL DEFAULT '',
      name_ar TEXT,
      unit_id TEXT,
      unit_name TEXT NOT NULL DEFAULT 'Pcs',
      units_per_base REAL NOT NULL DEFAULT 1,
      ordered_qty REAL NOT NULL DEFAULT 0,
      received_qty REAL NOT NULL DEFAULT 0,
      damaged_qty REAL NOT NULL DEFAULT 0,
      unit_cost REAL NOT NULL DEFAULT 0,
      batch_number TEXT NOT NULL DEFAULT '',
      expiry_date TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (goods_receipt_id) REFERENCES goods_receipts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS repacking_vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_number TEXT UNIQUE NOT NULL,
      repack_date TEXT NOT NULL,
      source_product_id INTEGER NOT NULL,
      source_sku TEXT NOT NULL DEFAULT '',
      source_product_name TEXT NOT NULL DEFAULT '',
      source_unit TEXT NOT NULL DEFAULT 'Kg',
      source_qty REAL NOT NULL,
      measure_per_unit REAL NOT NULL DEFAULT 1,
      measure_unit TEXT NOT NULL DEFAULT 'Kg',
      source_unit_cost REAL NOT NULL DEFAULT 0,
      wastage_qty REAL NOT NULL DEFAULT 0,
      packing_cost REAL NOT NULL DEFAULT 0,
      packing_date TEXT NOT NULL DEFAULT '',
      expiry_date TEXT NOT NULL DEFAULT '',
      batch_number TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'completed',
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS repacking_output_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      repacking_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      sku TEXT NOT NULL DEFAULT '',
      barcode TEXT NOT NULL DEFAULT '',
      product_name TEXT NOT NULL DEFAULT '',
      name_ar TEXT,
      unit_id TEXT,
      unit_name TEXT NOT NULL DEFAULT '',
      units_per_base REAL NOT NULL DEFAULT 1,
      pack_weight REAL NOT NULL,
      pack_count INTEGER NOT NULL,
      total_weight REAL NOT NULL,
      allocated_unit_cost REAL NOT NULL DEFAULT 0,
      retail_price REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (repacking_id) REFERENCES repacking_vouchers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS scrap_buying_vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_number TEXT NOT NULL UNIQUE,
      buying_date TEXT NOT NULL,
      vendor_id INTEGER,
      vendor_name TEXT NOT NULL DEFAULT '',
      seller_id_number TEXT NOT NULL DEFAULT '',
      seller_phone TEXT NOT NULL DEFAULT '',
      vehicle_plate TEXT NOT NULL DEFAULT '',
      driver_name TEXT NOT NULL DEFAULT '',
      total_gross_weight REAL NOT NULL DEFAULT 0,
      total_deduction_weight REAL NOT NULL DEFAULT 0,
      total_net_weight REAL NOT NULL DEFAULT 0,
      subtotal REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      payment_type TEXT NOT NULL DEFAULT 'CASH',
      linked_payment_entry_id INTEGER,
      linked_payment_reference TEXT,
      status TEXT NOT NULL DEFAULT 'temporary',
      linked_purchase_id INTEGER,
      linked_invoice_number TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scrap_buying_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scrap_buying_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      sku TEXT NOT NULL DEFAULT '',
      product_name TEXT NOT NULL DEFAULT '',
      name_ar TEXT,
      unit TEXT NOT NULL DEFAULT 'Kg',
      units_per_base REAL NOT NULL DEFAULT 1,
      gross_weight REAL NOT NULL,
      deduction_weight REAL NOT NULL DEFAULT 0,
      deduction_reason TEXT NOT NULL DEFAULT '',
      net_weight REAL NOT NULL,
      rate REAL NOT NULL,
      line_total REAL NOT NULL,
      FOREIGN KEY (scrap_buying_id) REFERENCES scrap_buying_vouchers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_installation (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      system_code TEXT NOT NULL UNIQUE,
      hardware_fingerprint TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS registration_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_type TEXT NOT NULL CHECK (request_type IN ('demo', 'license')),
      system_code TEXT NOT NULL,
      submitted_key TEXT NOT NULL,
      requested_by TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),
      created_at TEXT NOT NULL,
      reviewed_at TEXT,
      reviewed_by TEXT
    );

    CREATE TABLE IF NOT EXISTS demo_access (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      system_code TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      activated_at TEXT NOT NULL,
      offline_grace_started_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_registration_requests_status_created
      ON registration_requests(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS inventory_options (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK (type IN ('category', 'brand', 'taxRate', 'unit')),
      value TEXT NOT NULL,
      image_data TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      UNIQUE(type, value)
    );

    CREATE TABLE IF NOT EXISTS cashbook_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_date TEXT NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('IN', 'OUT')),
      category TEXT NOT NULL,
      payment_type TEXT,
      account_name TEXT,
      description TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      reference TEXT NOT NULL DEFAULT '',
      settlement_type TEXT NOT NULL DEFAULT 'ON_ACCOUNT',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cashbook_bill_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cashbook_entry_id INTEGER NOT NULL,
      voucher_type TEXT NOT NULL CHECK (voucher_type IN ('SALE', 'PURCHASE')),
      voucher_id INTEGER NOT NULL,
      voucher_number TEXT NOT NULL DEFAULT '',
      allocated_amount REAL NOT NULL CHECK (allocated_amount > 0),
      created_at TEXT NOT NULL,
      FOREIGN KEY (cashbook_entry_id) REFERENCES cashbook_entries(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_cba_entry ON cashbook_bill_allocations(cashbook_entry_id);
    CREATE INDEX IF NOT EXISTS idx_cba_voucher ON cashbook_bill_allocations(voucher_type, voucher_id);

    CREATE TABLE IF NOT EXISTS bank_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      bank_name TEXT NOT NULL DEFAULT '',
      account_number TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ledger_opening_balances (
      account_key TEXT PRIMARY KEY,
      entry_date TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount >= 0)
    );

    CREATE TABLE IF NOT EXISTS bank_terminals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      terminal_id TEXT NOT NULL COLLATE NOCASE UNIQUE,
      bank_name TEXT NOT NULL DEFAULT '',
      bank_account_id INTEGER,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      created_at TEXT NOT NULL,
      FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS bank_statement_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bank_account_id INTEGER NOT NULL,
      transaction_date TEXT NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('IN', 'OUT')),
      amount REAL NOT NULL CHECK (amount > 0),
      description TEXT NOT NULL DEFAULT '',
      reference TEXT NOT NULL DEFAULT '',
      matched_cashbook_entry_id INTEGER UNIQUE,
      created_at TEXT NOT NULL,
      FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id),
      FOREIGN KEY (matched_cashbook_entry_id) REFERENCES cashbook_entries(id)
    );

    CREATE INDEX IF NOT EXISTS idx_bank_statement_account_date
      ON bank_statement_entries(bank_account_id, transaction_date DESC, id DESC);

    CREATE TABLE IF NOT EXISTS chart_of_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL COLLATE NOCASE,
      name_ar TEXT NOT NULL DEFAULT '',
      account_type TEXT NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE')),
      sub_type TEXT NOT NULL DEFAULT '',
      parent_id INTEGER,
      normal_balance TEXT NOT NULL CHECK (normal_balance IN ('DEBIT', 'CREDIT')),
      description TEXT NOT NULL DEFAULT '',
      is_system INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (parent_id) REFERENCES chart_of_accounts(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS pos_terminal_settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      settlement_date TEXT NOT NULL,
      terminal_id INTEGER,
      terminal_name TEXT NOT NULL DEFAULT '',
      bank_account_id INTEGER,
      bank_account_name TEXT NOT NULL DEFAULT '',
      mada_amount REAL NOT NULL DEFAULT 0,
      visa_amount REAL NOT NULL DEFAULT 0,
      mastercard_amount REAL NOT NULL DEFAULT 0,
      other_amount REAL NOT NULL DEFAULT 0,
      gross_amount REAL NOT NULL CHECK (gross_amount > 0),
      fee_amount REAL NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),
      net_amount REAL NOT NULL CHECK (net_amount > 0),
      reference TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CREDITED')),
      credited_date TEXT,
      cashbook_entry_id INTEGER,
      statement_entry_id INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (terminal_id) REFERENCES bank_terminals(id) ON DELETE SET NULL,
      FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS cashbook_opening_balance (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      entry_date TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount >= 0)
    );

    CREATE TABLE IF NOT EXISTS cashier_shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cashier_username TEXT NOT NULL COLLATE NOCASE,
      cashier_name TEXT NOT NULL,
      opened_at TEXT NOT NULL,
      opening_cash REAL NOT NULL CHECK (opening_cash >= 0),
      closed_at TEXT,
      closing_cash REAL CHECK (closing_cash IS NULL OR closing_cash >= 0)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_cashier_shifts_one_open_per_cashier
      ON cashier_shifts(cashier_username) WHERE closed_at IS NULL;

    CREATE TABLE IF NOT EXISTS print_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL,
      receipt_number TEXT NOT NULL,
      created_at TEXT NOT NULL,
      total REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'QUEUED'
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT NOT NULL,
      display_name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      building_no TEXT NOT NULL DEFAULT '',
      street_name TEXT NOT NULL DEFAULT '',
      district TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      postal_code TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT 'Saudi Arabia',
      vat_number TEXT NOT NULL DEFAULT '',
      cr_number TEXT NOT NULL DEFAULT '',
      credit_limit REAL NOT NULL DEFAULT 0,
      credit_days INTEGER NOT NULL DEFAULT 0,
      is_vendor INTEGER NOT NULL DEFAULT 0,
      linked_vendor_id INTEGER,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vendors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL DEFAULT '',
      contact_person TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      building_no TEXT NOT NULL DEFAULT '',
      street_name TEXT NOT NULL DEFAULT '',
      district TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      postal_code TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT 'Saudi Arabia',
      tax_number TEXT NOT NULL DEFAULT '',
      cr_number TEXT NOT NULL DEFAULT '',
      is_customer INTEGER NOT NULL DEFAULT 0,
      linked_customer_id INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT UNIQUE NOT NULL,
      vendor_id INTEGER NOT NULL,
      vendor_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      received_date TEXT NOT NULL,
      subtotal REAL NOT NULL,
      tax_amount REAL NOT NULL DEFAULT 0,
      shipping_cost REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL,
      payment_status TEXT NOT NULL DEFAULT 'PAID',
      notes TEXT NOT NULL DEFAULT '',
      paid_amount REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (vendor_id) REFERENCES vendors(id)
    );

    CREATE TABLE IF NOT EXISTS purchase_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      sku TEXT NOT NULL,
      product_name TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_cost REAL NOT NULL,
      line_total REAL NOT NULL,
      FOREIGN KEY (purchase_id) REFERENCES purchases(id)
    );

    CREATE TABLE IF NOT EXISTS purchase_return_vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_number TEXT UNIQUE NOT NULL,
      purchase_id INTEGER NOT NULL,
      invoice_number TEXT NOT NULL,
      vendor_id INTEGER NOT NULL,
      vendor_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      subtotal REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (purchase_id) REFERENCES purchases(id)
    );

    CREATE TABLE IF NOT EXISTS purchase_return_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_id INTEGER NOT NULL,
      purchase_item_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      sku TEXT NOT NULL,
      product_name TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit_cost REAL NOT NULL,
      line_total REAL NOT NULL,
      FOREIGN KEY (voucher_id) REFERENCES purchase_return_vouchers(id),
      FOREIGN KEY (purchase_item_id) REFERENCES purchase_items(id)
    );

    CREATE TABLE IF NOT EXISTS zatca_device_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      egs_uuid TEXT NOT NULL,
      environment TEXT NOT NULL DEFAULT 'sandbox',
      business_category TEXT NOT NULL DEFAULT 'Retail',
      private_key_enc TEXT NOT NULL DEFAULT '',
      public_key_pem TEXT NOT NULL DEFAULT '',
      csr_base64 TEXT NOT NULL DEFAULT '',
      compliance_csid TEXT NOT NULL DEFAULT '',
      compliance_secret_enc TEXT NOT NULL DEFAULT '',
      compliance_request_id TEXT NOT NULL DEFAULT '',
      compliance_checks_passed INTEGER NOT NULL DEFAULT 0,
      production_csid TEXT NOT NULL DEFAULT '',
      production_secret_enc TEXT NOT NULL DEFAULT '',
      certificate_expires_at TEXT,
      last_icv INTEGER NOT NULL DEFAULT 0,
      last_pih TEXT NOT NULL DEFAULT 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==',
      onboarded_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS zatca_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_type TEXT NOT NULL,
      document_id INTEGER NOT NULL,
      invoice_number TEXT NOT NULL,
      uuid TEXT NOT NULL UNIQUE,
      invoice_type_code TEXT NOT NULL,
      invoice_subtype TEXT NOT NULL,
      icv INTEGER NOT NULL,
      pih TEXT NOT NULL,
      invoice_hash TEXT NOT NULL,
      xml_signed TEXT NOT NULL,
      xml_cleared TEXT NOT NULL DEFAULT '',
      qr_phase2 TEXT NOT NULL DEFAULT '',
      submission_status TEXT NOT NULL DEFAULT 'PENDING',
      zatca_warnings_json TEXT NOT NULL DEFAULT '[]',
      zatca_errors_json TEXT NOT NULL DEFAULT '[]',
      retry_count INTEGER NOT NULL DEFAULT 0,
      submitted_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (document_type, document_id)
    );

    CREATE TABLE IF NOT EXISTS linked_terminals (
      client_system_code TEXT PRIMARY KEY,
      terminal_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      activation_key_hash TEXT NOT NULL DEFAULT '',
      activated_at TEXT NOT NULL,
      last_seen_at TEXT,
      last_ip TEXT NOT NULL DEFAULT '',
      screen_mode TEXT NOT NULL DEFAULT 'pos',
      shell_version TEXT NOT NULL DEFAULT '',
      license_type TEXT NOT NULL DEFAULT 'registered',
      expires_at TEXT
    );
  `);

  // Safe migrations for newly added columns if table already exists
  const migrations = [
    'ALTER TABLE linked_terminals ADD COLUMN license_type TEXT NOT NULL DEFAULT "registered"',
    'ALTER TABLE linked_terminals ADD COLUMN expires_at TEXT',
    'ALTER TABLE products ADD COLUMN name_ar TEXT DEFAULT ""',
    'ALTER TABLE products ADD COLUMN brand TEXT DEFAULT ""',
    'ALTER TABLE products ADD COLUMN image_data TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE products ADD COLUMN image_path TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE products ADD COLUMN multi_units TEXT NOT NULL DEFAULT "[]"',
    'ALTER TABLE customers ADD COLUMN name_ar TEXT DEFAULT ""',
    'ALTER TABLE customers ADD COLUMN building_no TEXT DEFAULT ""',
    'ALTER TABLE customers ADD COLUMN street_name TEXT DEFAULT ""',
    'ALTER TABLE customers ADD COLUMN district TEXT DEFAULT ""',
    'ALTER TABLE customers ADD COLUMN city TEXT DEFAULT ""',
    'ALTER TABLE customers ADD COLUMN postal_code TEXT DEFAULT ""',
    'ALTER TABLE customers ADD COLUMN country TEXT DEFAULT "Saudi Arabia"',
    'ALTER TABLE customers ADD COLUMN vat_number TEXT DEFAULT ""',
    'ALTER TABLE customers ADD COLUMN cr_number TEXT DEFAULT ""',
    'ALTER TABLE customers ADD COLUMN credit_limit REAL DEFAULT 0',
    'ALTER TABLE customers ADD COLUMN credit_days INTEGER DEFAULT 0',
    'ALTER TABLE customers ADD COLUMN is_vendor INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE customers ADD COLUMN linked_vendor_id INTEGER',
    'ALTER TABLE vendors ADD COLUMN name_ar TEXT DEFAULT ""',
    'ALTER TABLE vendors ADD COLUMN building_no TEXT DEFAULT ""',
    'ALTER TABLE vendors ADD COLUMN street_name TEXT DEFAULT ""',
    'ALTER TABLE vendors ADD COLUMN district TEXT DEFAULT ""',
    'ALTER TABLE vendors ADD COLUMN city TEXT DEFAULT ""',
    'ALTER TABLE vendors ADD COLUMN postal_code TEXT DEFAULT ""',
    'ALTER TABLE vendors ADD COLUMN country TEXT DEFAULT "Saudi Arabia"',
    'ALTER TABLE vendors ADD COLUMN cr_number TEXT DEFAULT ""',
    'ALTER TABLE vendors ADD COLUMN is_customer INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE vendors ADD COLUMN linked_customer_id INTEGER',
    'ALTER TABLE sales_quotations ADD COLUMN extra_details_json TEXT NOT NULL DEFAULT "[]"',
    'ALTER TABLE sales ADD COLUMN employee_name TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE sales_drafts ADD COLUMN employee_name TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE sales_orders ADD COLUMN employee_name TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE sales_quotations ADD COLUMN employee_name TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE purchases ADD COLUMN employee_name TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE sales_return_vouchers ADD COLUMN employee_name TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE scrap_buying_items ADD COLUMN units_per_base REAL NOT NULL DEFAULT 1',
    'ALTER TABLE purchase_return_vouchers ADD COLUMN employee_name TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE cashbook_entries ADD COLUMN employee_name TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE sale_items ADD COLUMN name_ar TEXT DEFAULT ""',
    'ALTER TABLE sale_items ADD COLUMN description TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE sale_items ADD COLUMN unit_id TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE sale_items ADD COLUMN unit_name TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE sale_items ADD COLUMN units_per_base INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE sale_items ADD COLUMN tax_rate REAL',
    'ALTER TABLE sale_items ADD COLUMN tax_amount REAL',
    'ALTER TABLE sale_items ADD COLUMN discount_amount REAL',
    'ALTER TABLE sale_items ADD COLUMN unit_cost REAL',
    'ALTER TABLE sales ADD COLUMN tax_type TEXT',
    'ALTER TABLE sales ADD COLUMN customer_id INTEGER',
    'ALTER TABLE sales ADD COLUMN invoice_date TEXT',
    'ALTER TABLE sales ADD COLUMN app_screen_mode TEXT NOT NULL DEFAULT "pos"',
    'ALTER TABLE sales ADD COLUMN order_type TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE sales ADD COLUMN delivery_platform_id TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE sales ADD COLUMN delivery_platform_name TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE sales ADD COLUMN delivery_order_ref TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE sales ADD COLUMN delivery_commission_percent REAL NOT NULL DEFAULT 0',
    'ALTER TABLE sales ADD COLUMN delivery_commission_amount REAL NOT NULL DEFAULT 0',
    'ALTER TABLE sales ADD COLUMN delivery_commission_vat_amount REAL NOT NULL DEFAULT 0',
    'ALTER TABLE sales ADD COLUMN table_name TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE sales ADD COLUMN waiter_name TEXT NOT NULL DEFAULT ""',
    `CREATE TABLE IF NOT EXISTS restaurant_floors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS restaurant_tables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      floor_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      seats INTEGER NOT NULL DEFAULT 4,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    )`,
    `CREATE TABLE IF NOT EXISTS running_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL,
      table_id INTEGER,
      order_type TEXT NOT NULL DEFAULT 'dine_in',
      delivery_platform_id TEXT NOT NULL DEFAULT '',
      delivery_platform_name TEXT NOT NULL DEFAULT '',
      delivery_order_ref TEXT NOT NULL DEFAULT '',
      customer_name TEXT NOT NULL DEFAULT '',
      waiter_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'NEW',
      notes TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL DEFAULT '[]',
      subtotal REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      bill_printed INTEGER NOT NULL DEFAULT 0,
      kot_printed_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_sale_id INTEGER
    )`,
    'ALTER TABLE inventory_options ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE inventory_options ADD COLUMN hide_from_catalogue INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE inventory_options ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE sale_returns ADD COLUMN voucher_id INTEGER',
    'ALTER TABLE sale_returns ADD COLUMN tax_refund_amount REAL NOT NULL DEFAULT 0',
    'ALTER TABLE cashbook_entries ADD COLUMN payment_type TEXT',
    'ALTER TABLE cashbook_entries ADD COLUMN account_name TEXT',
    'ALTER TABLE cashbook_entries ADD COLUMN settlement_type TEXT NOT NULL DEFAULT "ON_ACCOUNT"',
    'ALTER TABLE repacking_vouchers ADD COLUMN measure_per_unit REAL NOT NULL DEFAULT 1',
    'ALTER TABLE repacking_vouchers ADD COLUMN measure_unit TEXT NOT NULL DEFAULT "Kg"',
    'ALTER TABLE repacking_output_items ADD COLUMN unit_id TEXT',
    'ALTER TABLE repacking_output_items ADD COLUMN unit_name TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE repacking_output_items ADD COLUMN units_per_base REAL NOT NULL DEFAULT 1',
    'ALTER TABLE products ADD COLUMN tax_rate REAL DEFAULT 15',
    'ALTER TABLE products ADD COLUMN requires_itinerary INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE products ADD COLUMN enable_flavors INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE products ADD COLUMN flavors TEXT NOT NULL DEFAULT "[]"',
    'ALTER TABLE products ADD COLUMN warranty_enabled INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE products ADD COLUMN warranty_duration INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE products ADD COLUMN warranty_unit TEXT NOT NULL DEFAULT "months"',
    'ALTER TABLE products ADD COLUMN warranty_terms TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE products ADD COLUMN fast_moving INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE products ADD COLUMN default_sales_unit_id TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE products ADD COLUMN default_purchase_unit_id TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE products ADD COLUMN default_report_unit_id TEXT NOT NULL DEFAULT ""',
    'ALTER TABLE products ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE products ADD COLUMN merged_into_product_id INTEGER',
    'ALTER TABLE products ADD COLUMN show_in_sales INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE products ADD COLUMN show_in_purchase INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE products ADD COLUMN platform_prices TEXT NOT NULL DEFAULT "{}"',
    'ALTER TABLE sale_items ADD COLUMN warranty_duration INTEGER',
    'ALTER TABLE sale_items ADD COLUMN warranty_unit TEXT DEFAULT ""',
    'ALTER TABLE sale_items ADD COLUMN warranty_expires_at TEXT DEFAULT ""',
    'ALTER TABLE sale_items ADD COLUMN warranty_terms TEXT DEFAULT ""',
    'ALTER TABLE sale_items ADD COLUMN serial_number TEXT DEFAULT ""',
    `CREATE TABLE IF NOT EXISTS warranty_claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      claim_number TEXT NOT NULL UNIQUE,
      sale_id INTEGER NOT NULL,
      sale_item_id INTEGER NOT NULL,
      receipt_number TEXT NOT NULL DEFAULT '',
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      product_name_ar TEXT DEFAULT '',
      sku TEXT NOT NULL DEFAULT '',
      serial_number TEXT DEFAULT '',
      customer_id INTEGER,
      customer_name TEXT NOT NULL DEFAULT '',
      customer_phone TEXT DEFAULT '',
      warranty_duration INTEGER,
      warranty_unit TEXT DEFAULT '',
      warranty_expires_at TEXT DEFAULT '',
      issue_description TEXT NOT NULL,
      resolution_notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      claim_date TEXT NOT NULL,
      resolved_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    'ALTER TABLE users ADD COLUMN permissions TEXT DEFAULT ""',
    'ALTER TABLE purchases ADD COLUMN paid_amount REAL NOT NULL DEFAULT 0',
    'CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode)',
    'CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku)',
    'CREATE INDEX IF NOT EXISTS idx_products_normalized_sku ON products(LOWER(TRIM(sku)))',
    'CREATE INDEX IF NOT EXISTS idx_products_normalized_barcode ON products(LOWER(TRIM(barcode)))',
    'CREATE INDEX IF NOT EXISTS idx_product_barcodes_normalized_barcode ON product_barcodes(LOWER(TRIM(barcode)))',
    'CREATE INDEX IF NOT EXISTS idx_products_name ON products(name)',
    'CREATE INDEX IF NOT EXISTS idx_product_barcodes_product_id ON product_barcodes(product_id)',
    'CREATE INDEX IF NOT EXISTS idx_sale_items_sale_id ON sale_items(sale_id)',
    'CREATE INDEX IF NOT EXISTS idx_sale_returns_sale_id ON sale_returns(sale_id)',
    'CREATE INDEX IF NOT EXISTS idx_sale_returns_voucher_id ON sale_returns(voucher_id)',
    'CREATE INDEX IF NOT EXISTS idx_purchase_return_vouchers_purchase_id ON purchase_return_vouchers(purchase_id)',
    'CREATE INDEX IF NOT EXISTS idx_purchase_return_items_voucher_id ON purchase_return_items(voucher_id)',
    'CREATE INDEX IF NOT EXISTS idx_purchase_return_items_purchase_item_id ON purchase_return_items(purchase_item_id)',
    'CREATE INDEX IF NOT EXISTS idx_sales_created_status ON sales(created_at DESC, status)',
    'CREATE INDEX IF NOT EXISTS idx_sales_invoice_date ON sales(invoice_date DESC, id DESC)',
    'CREATE INDEX IF NOT EXISTS idx_sale_items_sale_product ON sale_items(sale_id, product_id)',
    'CREATE INDEX IF NOT EXISTS idx_zatca_invoices_status_created ON zatca_invoices(submission_status, created_at)',
    'CREATE INDEX IF NOT EXISTS idx_cashbook_date ON cashbook_entries(entry_date DESC)',
    'CREATE INDEX IF NOT EXISTS idx_purchases_created ON purchases(created_at DESC)',
    'DROP INDEX IF EXISTS idx_sales_order_number',
  ];

  for (const m of migrations) {
    try {
      database.run(m);
    } catch {
      // Column already exists
    }
  }

  if (!hasColumn('demo_access', 'offline_grace_started_at')) {
    database.run('ALTER TABLE demo_access ADD COLUMN offline_grace_started_at TEXT');
  }

  const hasHardwareFingerprint = database.exec('PRAGMA table_info(app_installation)')[0]?.values
    .some((row) => String(row[1]) === 'hardware_fingerprint') ?? false;
  if (!hasHardwareFingerprint) {
    database.run(
      "ALTER TABLE app_installation ADD COLUMN hardware_fingerprint TEXT NOT NULL DEFAULT ''"
    );
  }

  database.run(
    "UPDATE purchases SET paid_amount = total WHERE payment_status = 'PAID' AND paid_amount = 0"
  );

  migrateOptionalProductBarcodes(database);

  if (!hadProductTaxRate) {
    const configuredTaxRate = Number(
      database.exec("SELECT value FROM settings WHERE key = 'taxRate'")[0]?.values[0]?.[0]
    );
    const legacyTaxRate = Number.isFinite(configuredTaxRate) &&
      configuredTaxRate >= 0 && configuredTaxRate <= 100
      ? configuredTaxRate
      : 15;
    database.run('UPDATE products SET tax_rate = ?', [legacyTaxRate]);
  }
  if (!hadSaleItemTaxRate) {
    database.run(
      `UPDATE sale_items
       SET tax_rate = COALESCE(
         (SELECT CASE WHEN products.tax_rate = 0 THEN 0 END
          FROM products WHERE products.id = sale_items.product_id),
         (SELECT tax_rate FROM sales WHERE sales.id = sale_items.sale_id),
         15
       )`
    );
  }
  const zeroVatRepair = database.exec(
    "SELECT value FROM settings WHERE key = 'zeroVatLineTaxRepairV1'"
  )[0]?.values[0]?.[0];
  if (String(zeroVatRepair ?? '') !== '1') {
    database.run(
      `UPDATE sale_items
       SET tax_rate = 0
       WHERE tax_rate = COALESCE(
         (SELECT tax_rate FROM sales WHERE sales.id = sale_items.sale_id),
         15
       )
       AND EXISTS (
         SELECT 1 FROM sales
         WHERE sales.id = sale_items.sale_id AND sales.tax_type IS NULL
       )
       AND EXISTS (
         SELECT 1 FROM products
         WHERE products.id = sale_items.product_id AND products.tax_rate = 0
       )`
    );
    database.run(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('zeroVatLineTaxRepairV1', '1')"
    );
  }
  if (!hadSaleItemTaxAmount) {
    database.run(
      `UPDATE sale_items
       SET tax_amount = CASE
         WHEN (SELECT tax_rate FROM sales WHERE sales.id = sale_items.sale_id) > 0
         THEN ROUND(
           (SELECT tax_amount FROM sales WHERE sales.id = sale_items.sale_id) *
           line_total /
           MAX(1, (SELECT SUM(line_total) FROM sale_items AS sale_gross WHERE sale_gross.sale_id = sale_items.sale_id)),
           2
         )
         ELSE 0
       END`
    );
  }
  if (!hadSaleItemDiscountAmount) {
    database.run(
      `UPDATE sale_items
       SET discount_amount = ROUND(
         (SELECT discount_amount FROM sales WHERE sales.id = sale_items.sale_id) *
         line_total /
         MAX(1, (SELECT SUM(line_total) FROM sale_items AS sale_gross WHERE sale_gross.sale_id = sale_items.sale_id)),
         2
       )`
    );
  }

  const legacyDraftRes = database.exec("SELECT id FROM sales WHERE status = 'DRAFT'");
  const legacyDraftIds = (legacyDraftRes[0]?.values || []).map((row) => Number(row[0]));
  if (legacyDraftIds.length > 0) {
    database.run('BEGIN');
    try {
      for (const legacyId of legacyDraftIds) {
        const sRes = database.exec(
          `SELECT receipt_number, created_at, cashier_name, customer_name, customer_id, invoice_date,
                  subtotal, discount_type, discount_value, discount_amount, tax_rate, tax_type,
                  tax_amount, total, payment_method, amount_tendered, change_due, app_screen_mode
           FROM sales WHERE id = ?`,
          [legacyId]
        );
        const sRow = sRes[0]?.values[0];
        if (!sRow) continue;
        const draftNumber = String(sRow[0] || `DRF-${legacyId}`);
        database.run(
          `INSERT OR IGNORE INTO sales_drafts (
             draft_number, created_at, cashier_name, customer_name, customer_id, invoice_date,
             subtotal, discount_type, discount_value, discount_amount, tax_rate, tax_type,
             tax_amount, total, payment_method, amount_tendered, change_due, app_screen_mode
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          sRow as (string | number | null)[]
        );
        const newDraftId = Number(database.exec('SELECT last_insert_rowid()')[0]?.values[0]?.[0] || 0);
        if (newDraftId > 0) {
          const itemRows = database.exec(
            `SELECT product_id, sku, product_name, name_ar, description, quantity, unit_price, line_total,
                    unit_id, unit_name, units_per_base, tax_rate, tax_amount, discount_amount, unit_cost,
                    warranty_duration, warranty_unit, warranty_expires_at, warranty_terms, serial_number
             FROM sale_items WHERE sale_id = ? ORDER BY id ASC`,
            [legacyId]
          )[0]?.values || [];
          for (const itemRow of itemRows) {
            database.run(
              `INSERT INTO sales_draft_items (
                 draft_id, product_id, sku, product_name, name_ar, description, quantity, unit_price, line_total,
                 unit_id, unit_name, units_per_base, tax_rate, tax_amount, discount_amount, unit_cost,
                 warranty_duration, warranty_unit, warranty_expires_at, warranty_terms, serial_number
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [newDraftId, ...(itemRow as (string | number | null)[])]
            );
          }
        }
        database.run('DELETE FROM sale_items WHERE sale_id = ?', [legacyId]);
        database.run('DELETE FROM sales WHERE id = ?', [legacyId]);
        database.run('DELETE FROM issued_invoice_numbers WHERE invoice_number = ?', [draftNumber]);
      }
      database.run('COMMIT');
    } catch {
      database.run('ROLLBACK');
    }
  }

  database.run(
    `INSERT OR IGNORE INTO issued_invoice_numbers (invoice_number, created_at)
     SELECT receipt_number, created_at FROM sales WHERE receipt_number <> '' AND status != 'DRAFT'`
  );
  database.run("DELETE FROM settings WHERE key = 'documentPrefixes'");
  migrateLegacySaleReturns(database);
}

function seedInventoryOptions(database: Database): void {
  const configuredTaxRate = database.exec(
    "SELECT value FROM settings WHERE key = 'taxRate'"
  )[0]?.values[0]?.[0];
  const defaultTaxRate = Number(configuredTaxRate);
  const validDefaultTaxRate = Number.isFinite(defaultTaxRate) && defaultTaxRate >= 0 && defaultTaxRate <= 100
    ? defaultTaxRate
    : 15;
  const defaults: Array<[InventoryOptionType, string]> = [
    ...['ea', 'pcs', 'box', 'pack', 'btl', 'kg', 'g', 'L', 'ml'].map(
      (value) => ['unit', value] as [InventoryOptionType, string]
    ),
    ['taxRate', String(validDefaultTaxRate)],
  ];

  const insert = database.prepare(
    'INSERT OR IGNORE INTO inventory_options (type, value) VALUES (?, ?)'
  );
  for (const type of ['category', 'unit', 'taxRate'] as InventoryOptionType[]) {
    const count = database.exec(
      'SELECT COUNT(*) FROM inventory_options WHERE type = ?',
      [type]
    );
    if (Number(count[0]?.values[0]?.[0] || 0) > 0) continue;
    for (const [defaultType, value] of defaults) {
      if (defaultType === type) insert.run([type, value]);
    }
  }

  const productOptions = database.exec(`
    SELECT 'category', category FROM products WHERE TRIM(category) <> ''
    UNION SELECT 'brand', brand FROM products WHERE TRIM(brand) <> ''
    UNION SELECT 'unit', unit FROM products WHERE TRIM(unit) <> ''
    UNION SELECT 'taxRate', CAST(tax_rate AS TEXT) FROM products
  `);
  const options = [...(productOptions[0]?.values || []).map(
    (row) => [String(row[0]) as InventoryOptionType, String(row[1])] as [InventoryOptionType, string]
  )];
  for (const [type, value] of options) {
    const normalizedValue = type === 'taxRate' ? String(Number(value)) : value.trim();
    if (normalizedValue) insert.run([type, normalizedValue]);
  }
  const configuredRate = String(validDefaultTaxRate);
  const defaultOption = database.exec(
    `SELECT id FROM inventory_options
     WHERE type = 'taxRate' AND is_default = 1 ORDER BY id LIMIT 1`
  )[0]?.values[0]?.[0];
  const matchingOption = database.exec(
    `SELECT id FROM inventory_options
     WHERE type = 'taxRate' AND value = ? ORDER BY id LIMIT 1`,
    [configuredRate]
  )[0]?.values[0]?.[0];
  const fallbackOption = database.exec(
    `SELECT id FROM inventory_options WHERE type = 'taxRate' ORDER BY id LIMIT 1`
  )[0]?.values[0]?.[0];
  const selectedOption = defaultOption ?? matchingOption ?? fallbackOption;
  if (selectedOption !== undefined) {
    database.run(
      `UPDATE inventory_options SET is_default = CASE WHEN id = ? THEN 1 ELSE 0 END
       WHERE type = 'taxRate'`,
      [selectedOption]
    );
  }
  const defaultUnitOption = database.exec(
    `SELECT id FROM inventory_options
     WHERE type = 'unit' AND is_default = 1 ORDER BY id LIMIT 1`
  )[0]?.values[0]?.[0];
  const preferredUnitOption = database.exec(
    `SELECT id FROM inventory_options
     WHERE type = 'unit' AND LOWER(value) = 'ea' ORDER BY id LIMIT 1`
  )[0]?.values[0]?.[0];
  const fallbackUnitOption = database.exec(
    `SELECT id FROM inventory_options WHERE type = 'unit' ORDER BY id LIMIT 1`
  )[0]?.values[0]?.[0];
  const selectedUnitOption =
    defaultUnitOption ?? preferredUnitOption ?? fallbackUnitOption;
  if (selectedUnitOption !== undefined) {
    database.run(
      `UPDATE inventory_options SET is_default = CASE WHEN id = ? THEN 1 ELSE 0 END
       WHERE type = 'unit'`,
      [selectedUnitOption]
    );
  }
  insert.free();
}

function migrateLegacySaleReturns(database: Database): void {
  const legacyReturns = database.exec(
    `SELECT r.id, r.sale_id, r.created_at, r.cashier_name, r.refund_amount,
            r.payment_method, s.total, s.tax_amount
     FROM sale_returns r
     LEFT JOIN sales s ON s.id = r.sale_id
     WHERE r.voucher_id IS NULL
     ORDER BY r.id ASC`
  );
  const returnedTaxBySale = new Map<number, number>();
  for (const row of legacyReturns[0]?.values || []) {
    const returnId = Number(row[0]);
    const saleId = Number(row[1]);
    const createdAt = String(row[2]);
    const cashierName = String(row[3]);
    const refundAmount = Number(row[4]);
    const paymentMethod = String(row[5]);
    const saleTotal = Number(row[6] || 0);
    const saleTax = Number(row[7] || 0);
    const year = new Date(createdAt).getFullYear() || new Date().getFullYear();
    const alreadyRefundedTax = returnedTaxBySale.get(saleId) || 0;
    const taxRefund = saleTotal > 0
      ? Number(
          Math.min(
            Math.max(0, saleTax - alreadyRefundedTax),
            (saleTax * refundAmount) / saleTotal
          ).toFixed(2)
        )
      : 0;
    returnedTaxBySale.set(saleId, alreadyRefundedTax + taxRefund);
    const voucherNumber = `SR-${year}-M${String(returnId).padStart(6, '0')}`;

    database.run(
      `INSERT INTO sales_return_vouchers
         (voucher_number, created_at, cashier_name, payment_method, refund_amount, tax_refund_amount)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [voucherNumber, createdAt, cashierName, paymentMethod, refundAmount, taxRefund]
    );
    const voucherId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
    database.run(
      'UPDATE sale_returns SET voucher_id = ?, tax_refund_amount = ? WHERE id = ?',
      [voucherId, taxRefund, returnId]
    );
  }
}

function seedInitialData(database: Database): void {
  const settingsCountRes = database.exec('SELECT COUNT(*) as cnt FROM settings');
  const settingsCount = Number(settingsCountRes[0]?.values[0]?.[0] ?? 0);

  if (settingsCount === 0) {
    const defaultSettings: Record<string, string> = {
      taxRate: '15.0',
      taxType: 'inclusive',
      currencySymbol: 'SAR',
      receiptFooter: 'Thank you for your business!',
      receiptFooterAr: 'شكراً لتسوقكم معنا!',
      paperWidth: '80mm',
      printerOnline: 'true',
      cashierName: 'Cashier / الكاشير',
      defaultCustomer: 'Walk-in Customer / عميل نقدي',
    };

    const stmt = database.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries(defaultSettings)) {
      stmt.run([k, v]);
    }
    stmt.free();
  }

  const businessDefaultsMigration = database.exec(
    "SELECT value FROM settings WHERE key = 'businessDetailsDefaultsRemovedV1'"
  );
  if (String(businessDefaultsMigration[0]?.values[0]?.[0] ?? '') !== '1') {
    const legacyBusinessDefaults: Record<string, string> = {
      storeName: 'aptPOS Retail',
      storeNameAr: 'ابت بوس للتجزئة',
      crNumber: '1010123456',
      taxId: '310123456700003',
      address: 'King Fahd Road, Al Olaya, Riyadh, Saudi Arabia',
      buildingNo: '1234',
      streetName: 'King Fahd Rd',
      district: 'Al Olaya',
      city: 'Riyadh',
      postalCode: '12211',
      country: 'Saudi Arabia',
      phone: '+966 11 234 5678',
    };
    const clearLegacyBusinessDefaults = database.prepare(
      'UPDATE settings SET value = ? WHERE key = ? AND value = ?'
    );
    try {
      for (const [key, value] of Object.entries(legacyBusinessDefaults)) {
        clearLegacyBusinessDefaults.run(['', key, value]);
      }
    } finally {
      clearLegacyBusinessDefaults.free();
    }
    database.run(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('businessDetailsDefaultsRemovedV1', '1')"
    );
  }

  const usersCountRes = database.exec('SELECT COUNT(*) as cnt FROM users');
  const usersCount = Number(usersCountRes[0]?.values[0]?.[0] ?? 0);

  if (usersCount === 0) {
    const userStmt = database.prepare(
      'INSERT INTO users (username, password, role, display_name, permissions) VALUES (?, ?, ?, ?, ?)'
    );
    userStmt.run([
      DEFAULT_POS_ADMIN_USERNAME,
      DEFAULT_POS_ADMIN_PASSWORD,
      'admin',
      'Company Admin / مدير الشركة',
      'register,inventory,purchases,customers,vendors,accounts,reports,sales,edit-sales,sales-return,manage-sales-returns,delete-sales,settings',
    ]);
    userStmt.free();
  }

  const customersCountRes = database.exec('SELECT COUNT(*) as cnt FROM customers');
  const customersCount = Number(customersCountRes[0]?.values[0]?.[0] ?? 0);
  if (customersCount === 0) {
    const custStmt = database.prepare(
      `INSERT INTO customers (
        name, name_ar, phone, email, address,
        building_no, street_name, district, city, postal_code, country,
        vat_number, cr_number, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const now = new Date().toISOString();
    custStmt.run([
      'Walk-in Customer',
      'عميل نقدي',
      '',
      '',
      'Riyadh, Saudi Arabia',
      '1234',
      'King Fahd Rd',
      'Al Olaya',
      'Riyadh',
      '12211',
      'Saudi Arabia',
      '',
      '',
      'Default retail walk-in customer',
      now,
    ]);
    custStmt.free();
  }

  // NOTE: Zero dummy products, zero dummy sales, zero dummy purchases, and zero dummy vendors
  // are seeded. The database is completely clean for the business owner to import or create their products.
}


function ensureUniqueMultiUnitName(
  rawName: string,
  unitsPerBase: number,
  usedNamesLower: Set<string>
): string {
  const base = rawName.trim().slice(0, 85) || 'Unit';
  if (!usedNamesLower.has(base.toLocaleLowerCase())) {
    usedNamesLower.add(base.toLocaleLowerCase());
    return base;
  }
  const withFactor = `${base} (${unitsPerBase})`.slice(0, 100);
  if (!usedNamesLower.has(withFactor.toLocaleLowerCase())) {
    usedNamesLower.add(withFactor.toLocaleLowerCase());
    return withFactor;
  }
  let suffix = 2;
  while (suffix < 1000) {
    const candidate = `${base} (${unitsPerBase}) #${suffix}`.slice(0, 100);
    if (!usedNamesLower.has(candidate.toLocaleLowerCase())) {
      usedNamesLower.add(candidate.toLocaleLowerCase());
      return candidate;
    }
    suffix++;
  }
  const fallback = `${base}-${Date.now()}`.slice(0, 100);
  usedNamesLower.add(fallback.toLocaleLowerCase());
  return fallback;
}

function normalizeProductMultiUnits(
  value: unknown,
  options?: { lenient?: boolean }
): ProductMultiUnit[] {
  const lenient = options?.lenient === true;
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    if (lenient) return [];
    throw new Error('Multi-unit details must be a list.');
  }

  const ids = new Set<string>();
  const names = new Set<string>();
  const result: ProductMultiUnit[] = [];
  for (let index = 0; index < value.length; index++) {
    const entry = value[index];
    if (typeof entry !== 'object' || entry === null) {
      if (lenient) continue;
      throw new Error(`Multi-unit row ${index + 1} is invalid.`);
    }
    const record = entry as Record<string, unknown>;
    let id = typeof record.id === 'string' ? record.id.trim() : '';
    let name = typeof record.name === 'string' ? record.name.trim() : '';
    const barcode = typeof record.barcode === 'string' ? record.barcode.trim() : '';
    const unitsPerBase = Number(record.unitsPerBase);
    const price = record.price === null || record.price === undefined || record.price === ''
      ? null
      : Number(record.price);

    if (!Number.isFinite(unitsPerBase) || unitsPerBase <= 0) {
      if (lenient) continue;
      throw new Error(`Multi-unit row ${index + 1} must have a conversion factor greater than zero.`);
    }
    if (!id || id.length > 100 || ids.has(id)) {
      if (lenient) {
        id = `unit-${index + 1}-${Math.random().toString(36).slice(2, 6)}`;
      } else {
        throw new Error(`Multi-unit row ${index + 1} needs a unique ID.`);
      }
    }
    if (!name || name.length > 100 || names.has(name.toLocaleLowerCase())) {
      if (lenient) {
        name = ensureUniqueMultiUnitName(name || `Unit ${index + 1}`, unitsPerBase, names);
      } else {
        throw new Error(`Multi-unit row ${index + 1} needs a unique name.`);
      }
    } else {
      names.add(name.toLocaleLowerCase());
    }
    if (barcode.length > 255) {
      if (lenient) continue;
      throw new Error(`Multi-unit barcode in row ${index + 1} is too long.`);
    }
    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      if (lenient) continue;
      throw new Error(`Multi-unit price in row ${index + 1} must be zero or greater.`);
    }
    ids.add(id);
    result.push({ id, name, barcode, unitsPerBase: Number(unitsPerBase.toFixed(6)), price });
  }
  return result;
}

function normalizeProductAdditionalBarcodes(
  value: unknown,
  multiUnits: ProductMultiUnit[]
): ProductAdditionalBarcode[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error('Additional barcodes must be a list.');
  const unitIds = new Set(multiUnits.map((unit) => unit.id));
  return value.flatMap((entry, index) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new Error(`Additional barcode row ${index + 1} is invalid.`);
    }
    const record = entry as Record<string, unknown>;
    const barcode = typeof record.barcode === 'string' ? record.barcode.trim() : '';
    const unitId = typeof record.unitId === 'string' && record.unitId.trim()
      ? record.unitId.trim()
      : null;
    if (!barcode) return [];
    if (barcode.length > 255) {
      throw new Error(`Additional barcode in row ${index + 1} is too long.`);
    }
    if (unitId && !unitIds.has(unitId)) {
      throw new Error(`Additional barcode row ${index + 1} refers to an unknown multi-unit.`);
    }
    return [{ barcode, unitId }];
  });
}

function validateProductSku(
  database: Database,
  productId: number | null,
  sku: string
): void {
  const normalizedSku = sku.trim();
  if (!normalizedSku) throw new Error('SKU is required.');

  const conflict = database.exec(
    `SELECT id FROM products
     WHERE LOWER(TRIM(sku)) = LOWER(?) AND (? IS NULL OR id <> ?)
     LIMIT 1`,
    [normalizedSku, productId, productId]
  );
  if (conflict[0]?.values.length) {
    throw new Error(`SKU ${normalizedSku} is already assigned to another product.`);
  }

  const barcodeConflict = database.exec(
    `SELECT id FROM products
     WHERE LOWER(TRIM(barcode)) = LOWER(?) AND (? IS NULL OR id <> ?)
     UNION ALL
     SELECT product_id AS id FROM product_barcodes
     WHERE LOWER(TRIM(barcode)) = LOWER(?) AND (? IS NULL OR product_id <> ?)
     LIMIT 1`,
    [normalizedSku, productId, productId, normalizedSku, productId, productId]
  );
  if (barcodeConflict[0]?.values.length) {
    throw new Error(`SKU ${normalizedSku} is already used as a barcode by another product.`);
  }
}

function validateProductBarcodes(
  database: Database,
  productId: number | null,
  baseBarcode: string,
  multiUnits: ProductMultiUnit[],
  additionalBarcodes: ProductAdditionalBarcode[]
): void {
  const entries = [
    { barcode: baseBarcode.trim(), label: 'Base-unit barcode' },
    ...multiUnits
      .filter((unit) => unit.barcode)
      .map((unit) => ({ barcode: unit.barcode, label: `Barcode for ${unit.name}` })),
    ...additionalBarcodes.map((entry) => ({ barcode: entry.barcode, label: 'Additional barcode' })),
  ];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry.barcode) continue;
    const normalized = entry.barcode.toLocaleLowerCase();
    if (seen.has(normalized)) {
      throw new Error(`${entry.label} duplicates another barcode on this product.`);
    }
    seen.add(normalized);

    const primaryConflict = database.exec(
      `SELECT id FROM products
       WHERE LOWER(TRIM(barcode)) = LOWER(?) AND (? IS NULL OR id <> ?)
       LIMIT 1`,
      [entry.barcode, productId, productId]
    );
    const additionalConflict = database.exec(
      `SELECT product_id FROM product_barcodes
       WHERE barcode = ? AND (? IS NULL OR product_id <> ?)
       LIMIT 1`,
      [entry.barcode, productId, productId]
    );
    if (primaryConflict[0]?.values.length || additionalConflict[0]?.values.length) {
      throw new Error(`Barcode ${entry.barcode} is already assigned to another product.`);
    }

    const skuConflict = database.exec(
      `SELECT id FROM products
       WHERE LOWER(TRIM(sku)) = LOWER(?) AND (? IS NULL OR id <> ?)
       LIMIT 1`,
      [entry.barcode, productId, productId]
    );
    if (skuConflict[0]?.values.length) {
      throw new Error(`Barcode ${entry.barcode} is already assigned as a SKU to another product.`);
    }
  }
}

function syncProductBarcodes(
  database: Database,
  productId: number,
  multiUnits: ProductMultiUnit[],
  additionalBarcodes: ProductAdditionalBarcode[]
): void {
  database.run('DELETE FROM product_barcodes WHERE product_id = ?', [productId]);
  const entries = [
    ...multiUnits
      .filter((unit) => unit.barcode)
      .map((unit) => ({ barcode: unit.barcode, unitId: unit.id, kind: 'unit' as const })),
    ...additionalBarcodes.map((entry) => ({
      barcode: entry.barcode,
      unitId: entry.unitId || '',
      kind: 'alias' as const,
    })),
  ];
  for (const entry of entries) {
    database.run(
      'INSERT INTO product_barcodes (barcode, product_id, unit_id, kind) VALUES (?, ?, ?, ?)',
      [entry.barcode, productId, entry.unitId, entry.kind]
    );
  }
}

function loadProductAdditionalBarcodes(
  database: Database,
  productId: number
): ProductAdditionalBarcode[] {
  const result = database.exec(
    `SELECT barcode, unit_id FROM product_barcodes
     WHERE product_id = ? AND kind = 'alias' ORDER BY rowid`,
    [productId]
  );
  return (result[0]?.values || []).map((row) => ({
    barcode: String(row[0]),
    unitId: String(row[1] || '') || null,
  }));
}

function attachProductAdditionalBarcodes(database: Database, products: Product[]): Product[] {
  const result = database.exec(
    `SELECT product_id, barcode, unit_id FROM product_barcodes
     WHERE kind = 'alias' ORDER BY rowid`
  );
  const aliasesByProduct = new Map<number, ProductAdditionalBarcode[]>();
  for (const row of result[0]?.values || []) {
    const productId = Number(row[0]);
    const aliases = aliasesByProduct.get(productId) || [];
    aliases.push({ barcode: String(row[1]), unitId: String(row[2] || '') || null });
    aliasesByProduct.set(productId, aliases);
  }
  return products.map((product) => ({
    ...product,
    additionalBarcodes: aliasesByProduct.get(product.id) || [],
  }));
}

function normalizeProductFlavors(value: unknown): ProductFlavor[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: ProductFlavor[] = [];
  for (const entry of value) {
    let rawName = '';
    let rawPrice: unknown = null;
    if (typeof entry === 'string') {
      rawName = entry;
    } else if (typeof entry === 'object' && entry !== null && 'name' in entry) {
      rawName = typeof entry.name === 'string' ? entry.name : '';
      rawPrice = 'price' in entry ? entry.price : null;
    } else {
      continue;
    }
    const trimmed = rawName.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    let parsedPrice: number | null = null;
    if (rawPrice !== undefined && rawPrice !== null && rawPrice !== '') {
      const num = Number(rawPrice);
      if (Number.isFinite(num) && num >= 0) {
        parsedPrice = Number(num.toFixed(2));
      }
    }
    result.push({
      name: trimmed,
      price: parsedPrice,
    });
  }
  return result;
}

function normalizeWarrantyUnit(value: unknown): WarrantyUnit {
  return value === 'days' || value === 'years' ? value : 'months';
}

function computeWarrantyExpiry(
  baseIso: string,
  duration?: number,
  unit?: WarrantyUnit
): string {
  const numericDuration = Number(duration);
  if (!Number.isFinite(numericDuration) || numericDuration <= 0) return '';
  const date = new Date(baseIso);
  if (Number.isNaN(date.getTime())) return '';
  const resolvedUnit = normalizeWarrantyUnit(unit);
  if (resolvedUnit === 'days') {
    date.setDate(date.getDate() + Math.round(numericDuration));
  } else if (resolvedUnit === 'years') {
    date.setFullYear(date.getFullYear() + Math.round(numericDuration));
  } else {
    date.setMonth(date.getMonth() + Math.round(numericDuration));
  }
  return date.toISOString();
}

function mapProductRow(row: unknown[]): Product {
  let multiUnits: ProductMultiUnit[] = [];
  try {
    multiUnits = normalizeProductMultiUnits(
      JSON.parse(String(row[16] || '[]')) as unknown,
      { lenient: true }
    );
  } catch {
    multiUnits = [];
  }
  let flavors: ProductFlavor[] = [];
  try {
    flavors = normalizeProductFlavors(JSON.parse(String(row[19] || '[]')) as unknown);
  } catch {
    flavors = [];
  }
  return {
    id: Number(row[0]),
    sku: String(row[1]),
    barcode: String(row[2]),
    name: String(row[3]),
    nameAr: row[4] ? String(row[4]) : '',
    category: String(row[5]) as ProductCategory,
    costPrice: Number(row[6]),
    retailPrice: Number(row[7]),
    stock: Number(row[8]),
    reorderLevel: Number(row[9]),
    unit: String(row[10]),
    updatedAt: String(row[11]),
    taxRate: row[12] !== undefined && row[12] !== null ? Number(row[12]) : 15,
    brand: row[13] ? String(row[13]) : '',
    imageData: row[14] ? String(row[14]) : '',
    imagePath: row[15] ? String(row[15]) : '',
    requiresItinerary: Number(row[17]) === 1,
    enableFlavors: Number(row[18]) === 1,
    flavors,
    warrantyEnabled: Number(row[20]) === 1,
    warrantyDuration: row[21] !== undefined && row[21] !== null ? Number(row[21]) : 0,
    warrantyUnit: normalizeWarrantyUnit(row[22]),
    warrantyTerms: row[23] ? String(row[23]) : '',
    fastMoving: Number(row[24]) === 1,
    multiUnits,
    defaultSalesUnitId: row[25] ? String(row[25]) : '',
    defaultPurchaseUnitId: row[26] ? String(row[26]) : '',
    defaultReportUnitId: row[27] ? String(row[27]) : '',
    isActive: row[28] === undefined || row[28] === null ? true : Number(row[28]) !== 0,
    mergedIntoProductId: row[29] !== undefined && row[29] !== null ? Number(row[29]) : null,
    showInSales: row[30] === undefined || row[30] === null ? true : Number(row[30]) !== 0,
    showInPurchase: row[31] === undefined || row[31] === null ? true : Number(row[31]) !== 0,
    platformPrices: (() => {
      if (!row[32] || typeof row[32] !== 'string') return undefined;
      try {
        const parsed = JSON.parse(row[32]);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const out: Record<string, number> = {};
          for (const [k, v] of Object.entries(parsed)) {
            const num = Number(v);
            if (k && Number.isFinite(num) && num >= 0) out[k] = Number(num.toFixed(2));
          }
          return Object.keys(out).length > 0 ? out : undefined;
        }
      } catch {
        // ignore invalid JSON
      }
      return undefined;
    })(),
    additionalBarcodes: [],
  };
}

function normalizePlatformPrices(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const cleanKey = key.trim();
    if (!cleanKey) continue;
    if (raw === '' || raw === null || raw === undefined) continue;
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 0) {
      out[cleanKey] = Number(num.toFixed(2));
    }
  }
  return out;
}

function normalizeDefaultUnitId(
  value: unknown,
  multiUnits: ProductMultiUnit[]
): string {
  const id = typeof value === 'string' ? value.trim() : '';
  if (!id) return '';
  return multiUnits.some((unit) => unit.id === id) ? id : '';
}

function normalizeProductImageData(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (
    typeof value !== 'string' ||
    value.length > 2_100_000 ||
    !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
  ) {
    throw new Error('Product image must be a JPEG, PNG, or WebP image smaller than 1.5 MB.');
  }
  return value;
}

function normalizeProductImagePath(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.length > 4096 || !path.isAbsolute(value)) {
    throw new Error('Product image path must be an absolute local path.');
  }
  return value;
}

export async function listProducts(filters?: {
  search?: string;
  category?: string;
  stockStatus?: string;
}): Promise<Product[]> {
  const database = await getDb();
  const res = database.exec(
    `SELECT id, sku, barcode, name, name_ar, category, cost_price, retail_price, stock, reorder_level, unit, updated_at, tax_rate, brand, image_data, image_path, multi_units, requires_itinerary, enable_flavors, flavors, warranty_enabled, warranty_duration, warranty_unit, warranty_terms, fast_moving, default_sales_unit_id, default_purchase_unit_id, default_report_unit_id, is_active, merged_into_product_id, show_in_sales, show_in_purchase, platform_prices
     FROM products ORDER BY name ASC`
  );
  if (!res[0]) return [];

  let products = attachProductAdditionalBarcodes(
    database,
    res[0].values.map(mapProductRow)
  );

  if (filters?.category && filters.category !== 'All') {
    products = products.filter((p) => p.category === filters.category);
  }

  if (filters?.stockStatus === 'low') {
    products = products.filter((p) => p.stock > 0 && p.stock <= p.reorderLevel);
  } else if (filters?.stockStatus === 'out') {
    products = products.filter((p) => p.stock <= 0);
  }

  if (filters?.search && filters.search.trim() !== '') {
    const q = filters.search.trim().toLowerCase();
    products = products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.nameAr && p.nameAr.toLowerCase().includes(q)) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
    );
  }

  return products;
}

function normalizeInventoryOptionValue(type: InventoryOptionType, value: unknown): string {
  if (type === 'taxRate') {
    if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) {
      throw new Error('Tax rate is required.');
    }
    const rate = Number(value);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      throw new Error('Tax rate must be a number between 0 and 100.');
    }
    return String(rate);
  }
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) {
    throw new Error('Name must contain 1 to 100 characters.');
  }
  return value.trim();
}

function normalizeCategoryImageData(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (
    typeof value !== 'string' ||
    value.length > 2_000_000 ||
    !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
  ) {
    throw new Error('Category image must be a JPEG, PNG, or WebP image smaller than 1.5 MB.');
  }
  return value;
}

function isInventoryOptionType(value: unknown): value is InventoryOptionType {
  return value === 'category' || value === 'brand' || value === 'taxRate' || value === 'unit';
}

export async function listInventoryOptions(): Promise<InventoryOption[]> {
  const database = await getDb();
  const productOptions = database.exec(`
    SELECT 'category', category FROM products WHERE TRIM(category) <> ''
    UNION SELECT 'brand', brand FROM products WHERE TRIM(brand) <> ''
    UNION SELECT 'unit', unit FROM products WHERE TRIM(unit) <> ''
    UNION SELECT 'taxRate', CAST(tax_rate AS TEXT) FROM products
  `);
  const usedOptions = productOptions[0]?.values || [];
  const insert = database.prepare(
    'INSERT OR IGNORE INTO inventory_options (type, value) VALUES (?, ?)'
  );
  let addedProductOption = false;
  for (const row of usedOptions) {
    const type = String(row[0]) as InventoryOptionType;
    const value = type === 'taxRate' ? String(Number(row[1])) : String(row[1]).trim();
    if (
      value &&
      !database.exec(
        'SELECT 1 FROM inventory_options WHERE type = ? AND value = ?',
        [type, value]
      )[0]?.values.length
    ) {
      insert.run([type, value]);
      addedProductOption = true;
    }
  }
  insert.free();
  const result = database.exec(
    `SELECT id, type, value, image_data, is_default, hide_from_catalogue, sort_order
     FROM inventory_options
     ORDER BY type, CASE WHEN sort_order > 0 THEN 0 ELSE 1 END, sort_order ASC, value COLLATE NOCASE`
  );
  if (addedProductOption) saveDatabase();
  return (result[0]?.values || []).map((row) => ({
    id: Number(row[0]),
    type: String(row[1]) as InventoryOptionType,
    value: String(row[2]),
    imageData: String(row[3] || ''),
    isDefault: Boolean(row[4]),
    hideFromCatalogue: Boolean(row[5]),
    sortOrder: Number(row[6] || 0),
  }));
}

export async function reorderInventoryOptions(
  type: unknown,
  orderedIds: unknown
): Promise<InventoryOption[]> {
  if (!isInventoryOptionType(type)) throw new Error('Invalid inventory option type.');
  if (!Array.isArray(orderedIds)) throw new Error('orderedIds must be an array.');
  const database = await getDb();
  database.run('BEGIN TRANSACTION');
  try {
    orderedIds.forEach((rawId, idx) => {
      const id = Number(rawId);
      if (Number.isInteger(id) && id > 0) {
        database.run(
          'UPDATE inventory_options SET sort_order = ? WHERE id = ? AND type = ?',
          [idx + 1, id, type]
        );
      }
    });
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }
  saveDatabase();
  return listInventoryOptions();
}

export async function createInventoryOption(input: {
  type: unknown;
  value: unknown;
  imageData?: unknown;
  hideFromCatalogue?: unknown;
}): Promise<InventoryOption> {
  const database = await getDb();
  if (!isInventoryOptionType(input.type)) throw new Error('Invalid inventory option type.');
  const value = normalizeInventoryOptionValue(input.type, input.value);
  const imageData = input.type === 'category'
    ? normalizeCategoryImageData(input.imageData)
    : '';
  const hideFromCatalogue = input.type === 'category' && input.hideFromCatalogue === true;
  const duplicate = database.exec(
    'SELECT id FROM inventory_options WHERE type = ? AND LOWER(value) = LOWER(?)',
    [input.type, value]
  );
  if (duplicate[0]?.values.length) {
    throw new Error('An option with this value already exists.');
  }
  database.run(
    'INSERT INTO inventory_options (type, value, image_data, hide_from_catalogue) VALUES (?, ?, ?, ?)',
    [input.type, value, imageData, hideFromCatalogue ? 1 : 0]
  );
  const id = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  saveDatabase();
  return { id, type: input.type, value, imageData, isDefault: false, hideFromCatalogue };
}

export async function updateInventoryOption(
  id: number,
  input: { value: unknown; imageData?: unknown; isDefault?: unknown; hideFromCatalogue?: unknown }
): Promise<InventoryOption | null> {
  const database = await getDb();
  const result = database.exec(
    'SELECT type, value, image_data, is_default, hide_from_catalogue FROM inventory_options WHERE id = ?',
    [id]
  );
  const row = result[0]?.values[0];
  if (!row) return null;

  const type = String(row[0]) as InventoryOptionType;
  const oldValue = String(row[1]);
  const value = normalizeInventoryOptionValue(type, input.value);
  const imageData = type === 'category'
    ? normalizeCategoryImageData(input.imageData)
    : String(row[2] || '');
  const hideFromCatalogue = type === 'category'
    ? (input.hideFromCatalogue !== undefined ? Boolean(input.hideFromCatalogue) : Boolean(row[4]))
    : false;
  const duplicate = database.exec(
    'SELECT id FROM inventory_options WHERE type = ? AND LOWER(value) = LOWER(?) AND id <> ?',
    [type, value, id]
  );
  if (duplicate[0]?.values.length) {
    throw new Error('An option with this value already exists.');
  }

  if (value !== oldValue) {
    if (type === 'category') {
      database.run('UPDATE products SET category = ? WHERE category = ?', [value, oldValue]);
    } else if (type === 'brand') {
      database.run('UPDATE products SET brand = ? WHERE brand = ?', [value, oldValue]);
    } else if (type === 'unit') {
      database.run('UPDATE products SET unit = ? WHERE unit = ?', [value, oldValue]);
    } else {
      database.run(
        'UPDATE products SET tax_rate = ? WHERE ABS(tax_rate - ?) < 0.000001',
        [Number(value), Number(oldValue)]
      );
    }
  }
  const supportsDefault = type === 'taxRate' || type === 'unit' || type === 'category';
  if (supportsDefault && input.isDefault === true) {
    database.run('UPDATE inventory_options SET is_default = 0 WHERE type = ?', [type]);
  }
  database.run(
    `UPDATE inventory_options
     SET value = ?, image_data = ?, hide_from_catalogue = ?, is_default = CASE
       WHEN type IN ('taxRate', 'unit', 'category') AND ? = 1 THEN 1 ELSE is_default END
     WHERE id = ?`,
    [
      value,
      imageData,
      hideFromCatalogue ? 1 : 0,
      supportsDefault && (input.isDefault === true || Boolean(row[3])) ? 1 : 0,
      id,
    ]
  );
  saveDatabase();
  return {
    id,
    type,
    value,
    imageData,
    isDefault: supportsDefault && (input.isDefault === true || Boolean(row[3])),
    hideFromCatalogue,
  };
}

export async function deleteInventoryOption(id: number): Promise<void> {
  const database = await getDb();
  const result = database.exec(
    'SELECT type, value, is_default FROM inventory_options WHERE id = ?',
    [id]
  );
  const row = result[0]?.values[0];
  if (!row) throw new Error('Inventory option not found.');
  const type = String(row[0]) as InventoryOptionType;
  const value = String(row[1]);
  if ((type === 'taxRate' || type === 'unit') && Boolean(row[2])) {
    const optionName = type === 'taxRate' ? 'tax rate' : 'unit';
    throw new Error(`The default ${optionName} cannot be deleted. Choose another default first.`);
  }
  const productField: Record<InventoryOptionType, string> = {
    category: 'category',
    brand: 'brand',
    taxRate: 'tax_rate',
    unit: 'unit',
  };
  const usage = database.exec(
    `SELECT COUNT(*) FROM products WHERE ${productField[type]} = ?`,
    [type === 'taxRate' ? Number(value) : value]
  );
  if (Number(usage[0]?.values[0]?.[0] || 0) > 0) {
    throw new Error('This option is used by products and cannot be deleted.');
  }
  const remaining = database.exec(
    'SELECT COUNT(*) FROM inventory_options WHERE type = ?',
    [type]
  );
  if (type !== 'brand' && Number(remaining[0]?.values[0]?.[0] || 0) <= 1) {
    throw new Error('Keep at least one option of this type.');
  }
  database.run('DELETE FROM inventory_options WHERE id = ?', [id]);
  saveDatabase();
}

function getDefaultInventoryTaxRate(database: Database): number {
  const configuredRate = Number(
    database.exec(
      `SELECT value FROM inventory_options
       WHERE type = 'taxRate' AND is_default = 1 LIMIT 1`
    )[0]?.values[0]?.[0]
  );
  return Number.isFinite(configuredRate) ? configuredRate : 15;
}

export async function createProduct(
  input: Omit<Product, 'id' | 'updatedAt'>
): Promise<Product> {
  if (
    input.requiresItinerary !== undefined &&
    typeof input.requiresItinerary !== 'boolean'
  ) {
    throw new Error('Itinerary fields setting must be a boolean.');
  }
  const database = await getDb();
  const now = new Date().toISOString();
  const multiUnits = normalizeProductMultiUnits(input.multiUnits);
  const additionalBarcodes = normalizeProductAdditionalBarcodes(
    input.additionalBarcodes,
    multiUnits
  );
  const barcode = input.barcode.trim();
  validateProductSku(database, null, input.sku);
  validateProductBarcodes(database, null, barcode, multiUnits, additionalBarcodes);

  database.run('BEGIN TRANSACTION');
  let newId: number;
  try {
    database.run(
      `INSERT INTO products (sku, barcode, name, name_ar, category, cost_price, retail_price, tax_rate, stock, reorder_level, unit, updated_at, brand, image_data, image_path, multi_units, requires_itinerary, enable_flavors, flavors, warranty_enabled, warranty_duration, warranty_unit, warranty_terms, fast_moving, default_sales_unit_id, default_purchase_unit_id, default_report_unit_id, show_in_sales, show_in_purchase, platform_prices)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.sku.trim(),
        barcode,
        input.name.trim(),
        (input.nameAr || '').trim(),
        input.category,
        Number(input.costPrice),
        Number(input.retailPrice),
        input.taxRate !== undefined ? Number(input.taxRate) : getDefaultInventoryTaxRate(database),
        Number(input.stock),
        Number(input.reorderLevel),
        input.unit.trim() || 'ea',
        now,
        input.brand || '',
        normalizeProductImageData(input.imageData),
        normalizeProductImagePath(input.imagePath),
        JSON.stringify(multiUnits),
        input.requiresItinerary === true ? 1 : 0,
        input.enableFlavors === true ? 1 : 0,
        JSON.stringify(normalizeProductFlavors(input.flavors)),
        input.warrantyEnabled === true ? 1 : 0,
        input.warrantyEnabled === true ? Math.max(0, Math.round(Number(input.warrantyDuration) || 0)) : 0,
        normalizeWarrantyUnit(input.warrantyUnit),
        (input.warrantyTerms || '').trim(),
        input.fastMoving === true ? 1 : 0,
        normalizeDefaultUnitId(input.defaultSalesUnitId, multiUnits),
        normalizeDefaultUnitId(input.defaultPurchaseUnitId, multiUnits),
        normalizeDefaultUnitId(input.defaultReportUnitId, multiUnits),
        input.showInSales === false ? 0 : 1,
        input.showInPurchase === false ? 0 : 1,
        JSON.stringify(normalizePlatformPrices(input.platformPrices)),
      ]
    );
    newId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
    syncProductBarcodes(database, newId, multiUnits, additionalBarcodes);
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }
  saveDatabase();

  const created = database.exec(
    `SELECT id, sku, barcode, name, name_ar, category, cost_price, retail_price, stock, reorder_level, unit, updated_at, tax_rate, brand, image_data, image_path, multi_units, requires_itinerary, enable_flavors, flavors, warranty_enabled, warranty_duration, warranty_unit, warranty_terms, fast_moving, default_sales_unit_id, default_purchase_unit_id, default_report_unit_id, is_active, merged_into_product_id, show_in_sales, show_in_purchase, platform_prices
     FROM products WHERE id = ?`,
    [newId]
  );
  return {
    ...mapProductRow(created[0].values[0]),
    additionalBarcodes: loadProductAdditionalBarcodes(database, newId),
  };
}

export async function updateProduct(
  id: number,
  input: Partial<Omit<Product, 'id' | 'updatedAt'>>
): Promise<Product | null> {
  if (
    input.requiresItinerary !== undefined &&
    typeof input.requiresItinerary !== 'boolean'
  ) {
    throw new Error('Itinerary fields setting must be a boolean.');
  }
  const database = await getDb();
  const existingRes = database.exec(
    `SELECT id, sku, barcode, name, name_ar, category, cost_price, retail_price, stock, reorder_level, unit, updated_at, tax_rate, brand, image_data, image_path, multi_units, requires_itinerary, enable_flavors, flavors, warranty_enabled, warranty_duration, warranty_unit, warranty_terms, fast_moving, default_sales_unit_id, default_purchase_unit_id, default_report_unit_id, is_active, merged_into_product_id, show_in_sales, show_in_purchase, platform_prices
     FROM products WHERE id = ?`,
    [id]
  );
  if (!existingRes[0]?.values[0]) return null;

  const current = {
    ...mapProductRow(existingRes[0].values[0]),
    additionalBarcodes: loadProductAdditionalBarcodes(database, id),
  };
  const multiUnits = input.multiUnits !== undefined
    ? normalizeProductMultiUnits(input.multiUnits)
    : current.multiUnits || [];
  const additionalBarcodes = input.additionalBarcodes !== undefined
    ? normalizeProductAdditionalBarcodes(input.additionalBarcodes, multiUnits)
    : normalizeProductAdditionalBarcodes(current.additionalBarcodes, multiUnits);
  const barcode = input.barcode !== undefined ? input.barcode.trim() : current.barcode;
  validateProductSku(
    database,
    id,
    input.sku !== undefined ? input.sku : current.sku
  );
  validateProductBarcodes(database, id, barcode, multiUnits, additionalBarcodes);
  const now = new Date().toISOString();

  database.run('BEGIN TRANSACTION');
  try {
    database.run(
      `UPDATE products
       SET sku = ?, barcode = ?, name = ?, name_ar = ?, category = ?, cost_price = ?, retail_price = ?, tax_rate = ?, stock = ?, reorder_level = ?, unit = ?, updated_at = ?, brand = ?, image_data = ?, image_path = ?, multi_units = ?, requires_itinerary = ?, enable_flavors = ?, flavors = ?, warranty_enabled = ?, warranty_duration = ?, warranty_unit = ?, warranty_terms = ?, fast_moving = ?, default_sales_unit_id = ?, default_purchase_unit_id = ?, default_report_unit_id = ?, show_in_sales = ?, show_in_purchase = ?, platform_prices = ?
       WHERE id = ?`,
      [
        input.sku !== undefined ? input.sku.trim() : current.sku,
        barcode,
        input.name !== undefined ? input.name.trim() : current.name,
        input.nameAr !== undefined ? input.nameAr.trim() : (current.nameAr || ''),
        input.category !== undefined ? input.category : current.category,
        input.costPrice !== undefined ? Number(input.costPrice) : current.costPrice,
        input.retailPrice !== undefined ? Number(input.retailPrice) : current.retailPrice,
        input.taxRate !== undefined
          ? Number(input.taxRate)
          : (current.taxRate ?? getDefaultInventoryTaxRate(database)),
        input.stock !== undefined ? Number(input.stock) : current.stock,
        input.reorderLevel !== undefined ? Number(input.reorderLevel) : current.reorderLevel,
        input.unit !== undefined ? input.unit.trim() : current.unit,
        now,
        input.brand !== undefined ? input.brand.trim() : (current.brand || ''),
        input.imageData !== undefined ? normalizeProductImageData(input.imageData) : current.imageData || '',
        input.imagePath !== undefined ? normalizeProductImagePath(input.imagePath) : current.imagePath || '',
        JSON.stringify(multiUnits),
        input.requiresItinerary !== undefined
          ? (input.requiresItinerary ? 1 : 0)
          : current.requiresItinerary ? 1 : 0,
        input.enableFlavors !== undefined
          ? (input.enableFlavors ? 1 : 0)
          : current.enableFlavors ? 1 : 0,
        JSON.stringify(
          input.flavors !== undefined
            ? normalizeProductFlavors(input.flavors)
            : current.flavors || []
        ),
        input.warrantyEnabled !== undefined
          ? (input.warrantyEnabled ? 1 : 0)
          : current.warrantyEnabled ? 1 : 0,
        input.warrantyDuration !== undefined
          ? Math.max(0, Math.round(Number(input.warrantyDuration) || 0))
          : (current.warrantyDuration ?? 0),
        input.warrantyUnit !== undefined
          ? normalizeWarrantyUnit(input.warrantyUnit)
          : normalizeWarrantyUnit(current.warrantyUnit),
        input.warrantyTerms !== undefined
          ? input.warrantyTerms.trim()
          : (current.warrantyTerms || ''),
        input.fastMoving !== undefined
          ? (input.fastMoving ? 1 : 0)
          : current.fastMoving ? 1 : 0,
        normalizeDefaultUnitId(
          input.defaultSalesUnitId !== undefined ? input.defaultSalesUnitId : current.defaultSalesUnitId,
          multiUnits
        ),
        normalizeDefaultUnitId(
          input.defaultPurchaseUnitId !== undefined ? input.defaultPurchaseUnitId : current.defaultPurchaseUnitId,
          multiUnits
        ),
        normalizeDefaultUnitId(
          input.defaultReportUnitId !== undefined ? input.defaultReportUnitId : current.defaultReportUnitId,
          multiUnits
        ),
        input.showInSales !== undefined
          ? (input.showInSales ? 1 : 0)
          : (current.showInSales === false ? 0 : 1),
        input.showInPurchase !== undefined
          ? (input.showInPurchase ? 1 : 0)
          : (current.showInPurchase === false ? 0 : 1),
        JSON.stringify(
          input.platformPrices !== undefined
            ? normalizePlatformPrices(input.platformPrices)
            : (current.platformPrices || {})
        ),
        id,
      ]
    );
    syncProductBarcodes(database, id, multiUnits, additionalBarcodes);
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }

  saveDatabase();

  const updatedRes = database.exec(
    `SELECT id, sku, barcode, name, name_ar, category, cost_price, retail_price, stock, reorder_level, unit, updated_at, tax_rate, brand, image_data, image_path, multi_units, requires_itinerary, enable_flavors, flavors, warranty_enabled, warranty_duration, warranty_unit, warranty_terms, fast_moving, default_sales_unit_id, default_purchase_unit_id, default_report_unit_id, is_active, merged_into_product_id, show_in_sales, show_in_purchase, platform_prices
     FROM products WHERE id = ?`,
    [id]
  );
  return {
    ...mapProductRow(updatedRes[0].values[0]),
    additionalBarcodes: loadProductAdditionalBarcodes(database, id),
  };
}

export async function adjustProductStock(
  id: number,
  delta: number
): Promise<Product | null> {
  const database = await getDb();
  const existingRes = database.exec(
    `SELECT id, sku, barcode, name, name_ar, category, cost_price, retail_price, stock, reorder_level, unit, updated_at, tax_rate, brand, image_data
     FROM products WHERE id = ?`,
    [id]
  );
  if (!existingRes[0]?.values[0]) return null;

  const current = mapProductRow(existingRes[0].values[0]);
  const nextStock = Math.max(0, current.stock + delta);
  return updateProduct(id, { stock: nextStock });
}

export async function deleteProduct(id: number): Promise<boolean> {
  const database = await getDb();
  if (!Number.isInteger(id) || id <= 0) return false;

  const productRes = database.exec('SELECT 1 FROM products WHERE id = ?', [id]);
  if (!productRes[0]?.values.length) return false;

  const transactionRes = database.exec(
    `SELECT 1 FROM sale_items WHERE product_id = ?
     UNION ALL
     SELECT 1 FROM purchase_items WHERE product_id = ?
     LIMIT 1`,
    [id, id]
  );
  if (transactionRes[0]?.values.length) {
    throw new Error('Cannot delete a product with transaction history.');
  }

  database.run('BEGIN TRANSACTION');
  try {
    database.run('DELETE FROM product_barcodes WHERE product_id = ?', [id]);
    database.run('DELETE FROM products WHERE id = ?', [id]);
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }
  saveDatabase();
  return true;
}

export interface MergeProductInput {
  targetProductId: number;
  mode: 'base_unit' | 'multi_unit';
  unitName?: string;
  unitsPerBase?: number;
  price?: number | null;
  transferStock?: boolean;
}

export async function mergeProduct(
  sourceId: number,
  input: MergeProductInput
): Promise<{ source: Product; target: Product }> {
  const database = await getDb();
  const targetId = Number(input.targetProductId);
  if (!Number.isInteger(sourceId) || sourceId <= 0 || !Number.isInteger(targetId) || targetId <= 0) {
    throw new Error('Invalid source or target product ID.');
  }
  if (sourceId === targetId) {
    throw new Error('A product cannot be merged into itself.');
  }

  const selectCols = `id, sku, barcode, name, name_ar, category, cost_price, retail_price, stock, reorder_level, unit, updated_at, tax_rate, brand, image_data, image_path, multi_units, requires_itinerary, enable_flavors, flavors, warranty_enabled, warranty_duration, warranty_unit, warranty_terms, fast_moving, default_sales_unit_id, default_purchase_unit_id, default_report_unit_id, is_active, merged_into_product_id`;
  const loadById = (id: number): Product | null => {
    const res = database.exec(`SELECT ${selectCols} FROM products WHERE id = ?`, [id]);
    if (!res[0]?.values.length) return null;
    return {
      ...mapProductRow(res[0].values[0]),
      additionalBarcodes: loadProductAdditionalBarcodes(database, id),
    };
  };

  const source = loadById(sourceId);
  if (!source) throw new Error('Source product not found.');
  if (source.isActive === false) {
    throw new Error('Source product is already inactive / merged.');
  }

  const target = loadById(targetId);
  if (!target) throw new Error('Target product not found.');
  if (target.isActive === false) {
    throw new Error('Cannot merge into an inactive product.');
  }

  const mode = input.mode === 'base_unit' ? 'base_unit' : 'multi_unit';
  const transferStock = input.transferStock !== false;
  const now = new Date().toISOString();

  const existingTargetMultiUnits: ProductMultiUnit[] = [...(target.multiUnits || [])];
  const existingTargetAliases: ProductAdditionalBarcode[] = [...(target.additionalBarcodes || [])];
  const usedBarcodesLower = new Set<string>();
  const addUsed = (bc: string | undefined | null) => {
    const trimmed = String(bc || '').trim().toLowerCase();
    if (trimmed) usedBarcodesLower.add(trimmed);
  };
  addUsed(target.barcode);
  existingTargetMultiUnits.forEach((u) => addUsed(u.barcode));
  existingTargetAliases.forEach((a) => addUsed(a.barcode));

  const sourcePrimaryBarcode = String(source.barcode || '').trim();
  const sourceAdditionalBarcodes = (source.additionalBarcodes || [])
    .map((a) => ({
      barcode: String(a.barcode || '').trim(),
      unitId: a.unitId ? String(a.unitId).trim() : null,
    }))
    .filter((a) => a.barcode.length > 0);
  const sourceMultiUnits: ProductMultiUnit[] = [...(source.multiUnits || [])];

  let nextTargetMultiUnits = [...existingTargetMultiUnits];
  const nextTargetAliases = [...existingTargetAliases];
  const usedUnitNamesLower = new Set(
    existingTargetMultiUnits.map((u) => u.name.trim().toLocaleLowerCase())
  );
  let stockDelta = 0;

  const carryOverSourceMultiUnits = (scaleFactor: number): Map<string, string> => {
    const idMap = new Map<string, string>();
    sourceMultiUnits.forEach((subUnit, index) => {
      const carriedId = `unit-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`;
      idMap.set(subUnit.id, carriedId);
      const rawSubBarcode = String(subUnit.barcode || '').trim();
      const carriedBarcode =
        rawSubBarcode && !usedBarcodesLower.has(rawSubBarcode.toLowerCase())
          ? rawSubBarcode
          : '';
      if (carriedBarcode) addUsed(carriedBarcode);
      const scaledUnits = Math.max(2, Math.round((subUnit.unitsPerBase || 2) * scaleFactor));
      const uniqueSubName = ensureUniqueMultiUnitName(subUnit.name, scaledUnits, usedUnitNamesLower);
      nextTargetMultiUnits.push({
        id: carriedId,
        name: uniqueSubName,
        barcode: carriedBarcode,
        unitsPerBase: scaledUnits,
        price: subUnit.price ?? null,
      });
    });
    return idMap;
  };

  if (mode === 'multi_unit') {
    const unitName = String(input.unitName || source.unit || '').trim();
    if (!unitName) {
      throw new Error('Unit name is required when merging as a multi-unit.');
    }
    const unitsPerBase = Math.round(Number(input.unitsPerBase));
    if (!Number.isFinite(unitsPerBase) || unitsPerBase < 2) {
      throw new Error('Units per base must be a whole number of at least 2.');
    }
    const rawPrice = input.price === undefined ? source.retailPrice : input.price;
    const unitPrice =
      rawPrice === null || rawPrice === undefined || rawPrice === ('' as unknown)
        ? null
        : Number(rawPrice);
    if (unitPrice !== null && (!Number.isFinite(unitPrice) || unitPrice < 0)) {
      throw new Error('Unit price must be a valid non-negative number.');
    }

    const newUnitId = `unit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const primaryForUnit =
      sourcePrimaryBarcode && !usedBarcodesLower.has(sourcePrimaryBarcode.toLowerCase())
        ? sourcePrimaryBarcode
        : '';
    if (primaryForUnit) addUsed(primaryForUnit);

    const uniqueUnitName = ensureUniqueMultiUnitName(unitName, unitsPerBase, usedUnitNamesLower);
    const newUnit: ProductMultiUnit = {
      id: newUnitId,
      name: uniqueUnitName,
      barcode: primaryForUnit,
      unitsPerBase,
      price: unitPrice,
    };
    nextTargetMultiUnits = [...nextTargetMultiUnits, newUnit];

    // Auto-carry and scale any existing sub-units from source product
    const carriedUnitIdMap = carryOverSourceMultiUnits(unitsPerBase);

    for (const extra of sourceAdditionalBarcodes) {
      const lower = extra.barcode.toLowerCase();
      if (!usedBarcodesLower.has(lower)) {
        usedBarcodesLower.add(lower);
        const mappedUnitId = extra.unitId
          ? carriedUnitIdMap.get(extra.unitId) || newUnitId
          : newUnitId;
        nextTargetAliases.push({ barcode: extra.barcode, unitId: mappedUnitId });
      }
    }

    stockDelta = transferStock ? Math.round((source.stock || 0) * unitsPerBase) : 0;
  } else {
    // Auto-carry any existing sub-units from source product at 1:1 scale
    const carriedUnitIdMap = carryOverSourceMultiUnits(1);

    if (sourcePrimaryBarcode) {
      const lower = sourcePrimaryBarcode.toLowerCase();
      if (!usedBarcodesLower.has(lower)) {
        usedBarcodesLower.add(lower);
        nextTargetAliases.push({ barcode: sourcePrimaryBarcode, unitId: null });
      }
    }
    for (const extra of sourceAdditionalBarcodes) {
      const lower = extra.barcode.toLowerCase();
      if (!usedBarcodesLower.has(lower)) {
        usedBarcodesLower.add(lower);
        const mappedUnitId = extra.unitId
          ? carriedUnitIdMap.get(extra.unitId) || null
          : null;
        nextTargetAliases.push({ barcode: extra.barcode, unitId: mappedUnitId });
      }
    }
    stockDelta = transferStock ? Math.round(source.stock || 0) : 0;
  }

  const nextTargetStock = Math.round((target.stock || 0) + stockDelta);
  const nextSourceStock = transferStock ? 0 : source.stock;

  database.run('BEGIN IMMEDIATE');
  try {
    // 1. Clear source barcodes first so moving them to target never collides on PRIMARY KEY
    database.run('DELETE FROM product_barcodes WHERE product_id = ?', [sourceId]);
    database.run(
      `UPDATE products
       SET barcode = '',
           is_active = 0,
           merged_into_product_id = ?,
           stock = ?,
           multi_units = '[]',
           updated_at = ?
       WHERE id = ?`,
      [targetId, nextSourceStock, now, sourceId]
    );

    // 2. Update target product with new multi-unit / aliases / stock
    database.run(
      `UPDATE products
       SET multi_units = ?,
           stock = ?,
           updated_at = ?
       WHERE id = ?`,
      [JSON.stringify(nextTargetMultiUnits), nextTargetStock, now, targetId]
    );
    syncProductBarcodes(database, targetId, nextTargetMultiUnits, nextTargetAliases);

    // 3. Clean up any Fast Moving tab slots referencing the deactivated source product
    const fmRes = database.exec("SELECT value FROM settings WHERE key = 'fastMovingTabs'");
    const fmRaw = fmRes[0]?.values[0]?.[0];
    if (typeof fmRaw === 'string' && fmRaw.trim()) {
      try {
        const tabs = JSON.parse(fmRaw) as Array<{ name?: string; productIds?: Array<number | null> }>;
        if (Array.isArray(tabs)) {
          let changed = false;
          const updatedTabs = tabs.map((tab) => {
            if (!Array.isArray(tab.productIds)) return tab;
            const hasTarget = tab.productIds.includes(targetId);
            const nextIds = tab.productIds.map((pid) => {
              if (pid !== sourceId) return pid;
              changed = true;
              return hasTarget ? null : targetId;
            });
            return { ...tab, productIds: nextIds };
          });
          if (changed) {
            database.run(
              "INSERT OR REPLACE INTO settings (key, value) VALUES ('fastMovingTabs', ?)",
              [JSON.stringify(updatedTabs)]
            );
          }
        }
      } catch {
        // Ignore malformed fastMovingTabs JSON
      }
    }

    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }

  saveDatabase();
  const updatedSource = loadById(sourceId);
  const updatedTarget = loadById(targetId);
  if (!updatedSource || !updatedTarget) {
    throw new Error('Failed to load updated products after merge.');
  }
  return { source: updatedSource, target: updatedTarget };
}

function parseRegistrationDetails(value: unknown): RegistrationDetails | undefined {
  if (value === undefined || value === null) return undefined;
  if (
    typeof value !== 'object' ||
    !('businessName' in value) ||
    typeof value.businessName !== 'string' ||
    !('address' in value) ||
    typeof value.address !== 'string' ||
    !('mobileNumber' in value) ||
    typeof value.mobileNumber !== 'string' ||
    !('systemCode' in value) ||
    typeof value.systemCode !== 'string' ||
    !('username' in value) ||
    typeof value.username !== 'string' ||
    !('appVersion' in value) ||
    !APP_VERSIONS.some((version) => version === value.appVersion)
  ) {
    throw new Error('Stored registration details are invalid.');
  }
  const details = value as Record<string, unknown>;
  if (details.licenseNumber !== undefined && typeof details.licenseNumber !== 'string') {
    throw new Error('Stored registration license number is invalid.');
  }
  const parseAmcDate = (date: unknown, field: string): string | null | undefined => {
    if (date === undefined || date === null) return date;
    const parsedDate = typeof date === 'string' ? new Date(`${date}T00:00:00.000Z`) : null;
    if (
      typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !parsedDate ||
      !Number.isFinite(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date
    ) {
      throw new Error(`Stored AMC ${field} date is invalid.`);
    }
    return date;
  };
  const amcStartDate = parseAmcDate(details.amcStartDate, 'start');
  const amcEndDate = parseAmcDate(details.amcEndDate, 'end');
  if (
    (amcStartDate === undefined) !== (amcEndDate === undefined) ||
    (amcStartDate === null) !== (amcEndDate === null)
  ) {
    throw new Error('Stored registration details have incomplete AMC dates.');
  }
  if (amcStartDate && amcEndDate && amcStartDate > amcEndDate) {
    throw new Error('Stored registration details have an AMC end date before its start date.');
  }
  if (details.amcNotes !== undefined && typeof details.amcNotes !== 'string') {
    throw new Error('Stored AMC notes are invalid.');
  }
  return {
    businessName: value.businessName,
    address: value.address,
    mobileNumber: value.mobileNumber,
    ...(typeof details.licenseNumber === 'string' ? { licenseNumber: details.licenseNumber } : {}),
    systemCode: value.systemCode,
    username: value.username,
    appVersion: value.appVersion as RegistrationDetails['appVersion'],
    ...(amcStartDate !== undefined ? { amcStartDate } : {}),
    ...(amcEndDate !== undefined ? { amcEndDate } : {}),
    ...(typeof details.amcNotes === 'string' ? { amcNotes: details.amcNotes } : {}),
  };
}

export async function getSettings(): Promise<StoreSettings> {
  const database = await getDb();
  const res = database.exec('SELECT key, value FROM settings');
  const map: Record<string, string> = {};
  if (res[0]) {
    for (const row of res[0].values) {
      map[String(row[0])] = String(row[1]);
    }
  }
  const positiveDimension = (key: string, fallback: number): number => {
    const value = Number(map[key]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };

  const parsedPaymentMethods: unknown = map.paymentMethods
    ? JSON.parse(map.paymentMethods)
    : undefined;
  const configuredPaymentMethods = Array.isArray(parsedPaymentMethods)
    ? parsedPaymentMethods.filter(
        (method): method is string => typeof method === 'string' && method.trim().length > 0
      )
    : [];
  const parsedDisabledComponents: unknown = map.disabledAppComponents
    ? JSON.parse(map.disabledAppComponents)
    : [];
  const disabledAppComponents: AppComponentId[] = Array.isArray(parsedDisabledComponents)
    ? parsedDisabledComponents.filter((component): component is AppComponentId =>
        typeof component === 'string' &&
        APP_COMPONENTS.some((knownComponent) => knownComponent.id === component)
      )
    : [];
  const parsedVersionComponentPolicies: unknown = map.versionComponentPolicies
    ? JSON.parse(map.versionComponentPolicies)
    : {};
  const parsedRegistrationDetails: unknown = map.registrationDetails
    ? JSON.parse(map.registrationDetails)
    : undefined;
  const registrationDetails = parseRegistrationDetails(parsedRegistrationDetails);
  const versionComponentPolicies =
    parseVersionComponentPolicies(parsedVersionComponentPolicies) || {};
  const appVersion =
      APP_VERSIONS.find((version) => version === map.appVersion) || 'Standard';
  const paymentMethods: string[] = [];
  const seenPaymentMethods = new Set<string>();
  for (const method of ['Cash', 'Card', 'Split', ...configuredPaymentMethods]) {
    const name = method.trim();
    const key = name.toLowerCase();
    if (!seenPaymentMethods.has(key)) {
      paymentMethods.push(name);
      seenPaymentMethods.add(key);
    }
  }

  return {
    storeName: map.storeName || '',
    storeNameAr: map.storeNameAr || '',
    storeLogoDataUrl: map.storeLogoDataUrl || undefined,
    launcherBackgroundDataUrl: map.launcherBackgroundDataUrl || undefined,
    crNumber: map.crNumber || '',
    address: map.address || '',
    buildingNo: map.buildingNo || '',
    additionalNo: map.additionalNo || '',
    streetName: map.streetName || '',
    district: map.district || '',
    city: map.city || '',
    stateProvince: map.stateProvince || '',
    postalCode: map.postalCode || '',
    country: map.country || '',
    phone: map.phone || '',
    email: map.email || '',
    taxId: map.taxId || '',
    taxRate: Number(map.taxRate ?? 15.0),
    taxType: (map.taxType === 'exclusive' ? 'exclusive' : 'inclusive') as 'inclusive' | 'exclusive',
    currencySymbol: map.currencySymbol || 'SAR',
    receiptFooter: map.receiptFooter || 'Thank you for your business!',
    receiptFooterAr: map.receiptFooterAr || 'شكراً لتسوقكم معنا!',
    paperWidth: (map.paperWidth === 'A4' ? 'A4' : map.paperWidth === '58mm' ? '58mm' : '80mm') as any,
    printerOnline: map.printerOnline !== 'false',
    cashierName: map.cashierName || 'Cashier / الكاشير',
    posScreenLayout: map.posScreenLayout === 'rpos' ? 'rpos' : 'pos',
    customerDisplayShowProductImages: map.customerDisplayShowProductImages !== 'false',
    customerDisplayTicketPreviewEnabled: map.customerDisplayTicketPreviewEnabled !== 'false',
    customerDisplayScreenSaverEnabled: map.customerDisplayScreenSaverEnabled === 'true',
    customerDisplayScreenSaverTimeoutSec: (() => {
      const val = Number(map.customerDisplayScreenSaverTimeoutSec);
      return Number.isFinite(val) && val >= 1 ? Math.min(3600, Math.round(val)) : 15;
    })(),
    customerDisplayScreenSaverSlideDurationSec: (() => {
      const val = Number(map.customerDisplayScreenSaverSlideDurationSec);
      return Number.isFinite(val) && val >= 2 ? Math.min(300, Math.round(val)) : 6;
    })(),
    customerDisplayScreenSaverImages: (() => {
      if (!map.customerDisplayScreenSaverImages) return [];
      try {
        const parsed = JSON.parse(map.customerDisplayScreenSaverImages);
        if (!Array.isArray(parsed)) return [];
        const validTransitions = new Set<ScreenSaverTransitionEffect>([
          'fade',
          'zoom-in',
          'zoom-out',
          'slide-left',
          'slide-right',
          'slide-up',
          'blur',
          'flip',
        ]);
        return parsed
          .filter(
            (item): item is Record<string, unknown> =>
              typeof item === 'object' &&
              item !== null &&
              typeof item.imageDataUrl === 'string' &&
              item.imageDataUrl.startsWith('data:image/')
          )
          .slice(0, 24)
          .map(
            (item, idx): ScreenSaverImageItem => ({
              id: typeof item.id === 'string' && item.id ? item.id : `ss-${idx + 1}`,
              imageDataUrl: item.imageDataUrl as string,
              name: typeof item.name === 'string' ? item.name.slice(0, 120) : undefined,
              transition: validTransitions.has(item.transition as ScreenSaverTransitionEffect)
                ? (item.transition as ScreenSaverTransitionEffect)
                : 'fade',
            })
          );
      } catch {
        return [];
      }
    })(),
    allowInvoiceDateEdit: map.allowInvoiceDateEdit === 'true',
    productCardWidthIn: positiveDimension('productCardWidthIn', 2),
    productCardHeightIn: positiveDimension('productCardHeightIn', 3),
    categoryCardWidthIn: positiveDimension('categoryCardWidthIn', 2),
    categoryCardHeightIn: positiveDimension('categoryCardHeightIn', 3),
    catalogCategoryDisplay: map.catalogCategoryDisplay === 'wrap' ? 'wrap' : 'scroll',
    barcodeScanBeep: map.barcodeScanBeep !== 'false',
    menuType: (
      map.menuType === 'launcher' || map.menuType === 'sidebar-flyerp'
        ? map.menuType
        : map.menuType === 'sidebar-icons'
          ? 'sidebar-flyerp'
          : undefined
    ) as 'launcher' | 'sidebar-flyerp' | undefined,
    allowNegativeStock: map.allowNegativeStock !== 'false',
    enableDeliveryPlatforms: map.enableDeliveryPlatforms === 'true',
    enableTableManagement: map.enableTableManagement === 'true',
    enableOrderManagement: map.enableOrderManagement === 'true',
    deliveryPlatforms: (() => {
      if (!map.deliveryPlatforms) return DEFAULT_DELIVERY_PLATFORMS;
      try {
        const parsed = JSON.parse(map.deliveryPlatforms);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((item): item is DeliveryPlatform => Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.name === 'string'))
            .map((item) => ({
              id: String(item.id).trim(),
              name: String(item.name).trim(),
              nameAr: item.nameAr ? String(item.nameAr).trim() : '',
              color: typeof item.color === 'string' && item.color.trim() ? item.color.trim() : '#3b82f6',
              commissionPercent: Math.max(0, Math.min(100, Number(item.commissionPercent) || 0)),
              commissionVatPercent: Math.max(0, Math.min(100, Number(item.commissionVatPercent ?? 15) || 0)),
              priceMarkupPercent: Math.max(0, Math.min(200, Number(item.priceMarkupPercent) || 0)),
              enabled: item.enabled !== false,
            }));
        }
      } catch {
        // fallback to defaults
      }
      return DEFAULT_DELIVERY_PLATFORMS;
    })(),
    roundTotalToFiveCents: map.roundTotalToFiveCents === 'true',
    autoPrintReceiptOnSale: map.autoPrintReceiptOnSale !== 'false',
    defaultReceiptAction: (map.defaultReceiptAction === 'done' ? 'done' : 'print') as 'print' | 'done',
    decimalPoints: map.decimalPoints !== undefined ? Number(map.decimalPoints) : 2,
    receiptBarcodeEnabled: map.receiptBarcodeEnabled !== 'false',
    enableStockAlertsOnCheckout: map.enableStockAlertsOnCheckout !== 'false',
    defaultCustomer: map.defaultCustomer || 'Walk-in Customer / عميل نقدي',
    paymentMethods,
    kotPrinter: map.kotPrinter && !/^system default/i.test(map.kotPrinter.trim()) ? map.kotPrinter.trim() : '',
    enableKot: map.enableKot === 'true',
    enableCashReceipt: map.enableCashReceipt === 'true',
    posDefaultSearchField: (
      map.posDefaultSearchField === 'name' ||
      map.posDefaultSearchField === 'sku' ||
      map.posDefaultSearchField === 'all'
        ? map.posDefaultSearchField
        : 'barcode'
    ) as 'barcode' | 'name' | 'sku' | 'all',
    rposDefaultSearchField: (
      map.rposDefaultSearchField === 'all' ? 'all' : 'barcode'
    ) as 'barcode' | 'all',
    enableProductImage: map.enableProductImage === 'true',
    enableFlavorOnBarcodeScan: map.enableFlavorOnBarcodeScan === 'true',
    enableCounterShift: map.enableCounterShift === 'true',
    enableDailyCounterShift: map.enableDailyCounterShift === 'true',
    dailyShiftOpenTime: /^\d{2}:\d{2}$/.test(String(map.dailyShiftOpenTime || ''))
      ? String(map.dailyShiftOpenTime)
      : '00:00',
    dailyShiftCloseTime: /^\d{2}:\d{2}$/.test(String(map.dailyShiftCloseTime || ''))
      ? String(map.dailyShiftCloseTime)
      : '23:59',
    dailyShiftCloseNextDay: map.dailyShiftCloseNextDay === 'true',
    zatcaPhase: (map.zatcaPhase === '2' ? '2' : '1') as '1' | '2',
    enableZatcaEinvoice: map.enableZatcaEinvoice === 'true',
    appLanguage: (map.appLanguage === 'ar' ? 'ar' : 'en') as 'en' | 'ar',
    multiLanguageInvoices: map.multiLanguageInvoices === 'true',
    defaultPrinter: map.defaultPrinter && !/^system default/i.test(map.defaultPrinter.trim()) ? map.defaultPrinter.trim() : '',
    invoiceShowProductName: map.invoiceShowProductName !== 'false',
    invoiceShowProductNameAr: map.invoiceShowProductNameAr !== 'false',
    invoiceShowBarcode: map.invoiceShowBarcode === 'true',
    invoiceShowCustomerInfo: map.invoiceShowCustomerInfo !== 'false',
    invoiceShowCashierName: map.invoiceShowCashierName !== 'false',
    invoiceShowTaxDetails: map.invoiceShowTaxDetails !== 'false',
    invoiceShowStoreAddress: map.invoiceShowStoreAddress !== 'false',
    invoiceShowStoreLogo: map.invoiceShowStoreLogo !== 'false',
    invoiceLogoSizeMm:
      map.invoiceLogoSizeMm !== undefined && Number.isFinite(Number(map.invoiceLogoSizeMm))
        ? Number(map.invoiceLogoSizeMm)
        : undefined,
    invoiceShowReceiptBarcode: map.invoiceShowReceiptBarcode !== 'false',
    invoiceShowFooter: map.invoiceShowFooter !== 'false',
    invoiceShowQrCode: map.invoiceShowQrCode !== 'false',
    invoiceQrCodeSizeMm:
      map.invoiceQrCodeSizeMm !== undefined && Number.isFinite(Number(map.invoiceQrCodeSizeMm))
        ? Number(map.invoiceQrCodeSizeMm)
        : undefined,
    invoiceShowBankDetails: map.invoiceShowBankDetails === 'true',
    invoiceBankAccountId: (() => {
      const id = Number(map.invoiceBankAccountId);
      return Number.isSafeInteger(id) && id > 0 ? id : null;
    })(),
    invoiceBankAccountName: map.invoiceBankAccountName || '',
    invoiceBankName: map.invoiceBankName || '',
    invoiceBankAccountNumber: map.invoiceBankAccountNumber || '',
    invoiceBankSwiftBic: map.invoiceBankSwiftBic || '',
    invoiceMarginsMm: (() => {
      if (!map.invoiceMarginsMm) return undefined;
      try { return JSON.parse(map.invoiceMarginsMm); } catch { return undefined; }
    })(),
    invoiceTemplates: (() => {
      if (!map.invoiceTemplates) return undefined;
      try { return JSON.parse(map.invoiceTemplates); } catch { return undefined; }
    })(),
    printDocumentFormats: (() => {
      if (!map.printDocumentFormats) return undefined;
      try { return JSON.parse(map.printDocumentFormats); } catch { return undefined; }
    })(),
    printDocumentProfiles: (() => {
      if (!map.printDocumentProfiles) return undefined;
      try { return JSON.parse(map.printDocumentProfiles); } catch { return undefined; }
    })(),
    fastMovingMode: map.fastMovingMode === 'manual' ? 'manual' : 'frequent',
    rposDefaultCatalogView: map.rposDefaultCatalogView === 'items' ? 'items' : 'categories',
    enableRposOrderTypePrompt: map.enableRposOrderTypePrompt === 'true',
    fastMovingTabs: (() => {
      if (!map.fastMovingTabs) return undefined;
      try { return JSON.parse(map.fastMovingTabs); } catch { return undefined; }
    })(),
    fastMovingShowImages: map.fastMovingShowImages === 'true',
    voucherNumbering: (() => {
      let parsed: VoucherNumberSettings | undefined;
      if (map.voucherNumbering) {
        try { parsed = JSON.parse(map.voucherNumbering) as VoucherNumberSettings; } catch { parsed = undefined; }
      }
      const synced: VoucherNumberSettings = { ...(parsed || {}) };
      const currentYear = new Date().getFullYear();
      for (const type of Object.keys(VOUCHER_TABLE_SOURCE) as VoucherNumberType[]) {
        const rule = resolveVoucherNumberRule(parsed, type);
        const lastDbSeq = getLastVoucherSequenceFromDb(database, type, rule, currentYear);
        synced[type] = {
          ...rule,
          nextNumber: Math.max(rule.nextNumber, lastDbSeq + 1),
        };
      }
      return synced;
    })(),
    appVersion,
    disabledAppComponents,
    versionComponentPolicies,
    demoUsername: map.demoUsername || undefined,
    registeredSystem: map.registeredSystem === 'true',
    systemCodeBlocked: map.systemCodeBlocked === 'true',
    registrationDetails,
  };
}

function ensureDeliveryPlatformCustomer(
  database: Database,
  platformName: string,
  platformNameAr?: string
): { id: number; name: string } | null {
  const trimmedName = platformName.trim();
  if (!trimmedName) return null;
  const existing = database.exec(
    'SELECT id, name FROM customers WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1',
    [trimmedName]
  );
  if (existing[0]?.values[0]) {
    return {
      id: Number(existing[0].values[0][0]),
      name: String(existing[0].values[0][1]),
    };
  }
  const now = new Date().toISOString();
  database.run(
    `INSERT INTO customers (
      name, name_ar, phone, email, address,
      building_no, street_name, district, city, postal_code, country,
      vat_number, cr_number, credit_limit, credit_days, is_vendor, notes, created_at
    ) VALUES (?, ?, '', '', '', '', '', '', '', '', 'Saudi Arabia', '', '', 0, 0, 0, ?, ?)`,
    [
      trimmedName,
      (platformNameAr || '').trim(),
      'Delivery Platform Receivable Ledger',
      now,
    ]
  );
  const newId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  return { id: newId, name: trimmedName };
}

export async function updateSettings(
  partial: Partial<StoreSettings>
): Promise<StoreSettings> {
  if (partial.storeLogoDataUrl !== undefined) {
    const logo = partial.storeLogoDataUrl;
    if (
      typeof logo !== 'string' ||
      (logo !== '' &&
        (logo.length > 1_400_000 ||
          !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(logo)))
    ) {
      throw new Error('Store logo must be a PNG, JPEG, or WebP image no larger than 1 MB.');
    }
  }
  if (partial.launcherBackgroundDataUrl !== undefined) {
    const background = partial.launcherBackgroundDataUrl;
    if (
      typeof background !== 'string' ||
      (background !== '' &&
        (background.length > 6_700_000 ||
          !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(background)))
    ) {
      throw new Error('Launcher background must be a PNG, JPEG, or WebP image no larger than 5 MB.');
    }
  }
  if (partial.customerDisplayScreenSaverImages !== undefined) {
    if (!Array.isArray(partial.customerDisplayScreenSaverImages)) {
      throw new Error('Screen saver images must be a list.');
    }
    if (partial.customerDisplayScreenSaverImages.length > 24) {
      throw new Error('You can configure up to 24 screen saver images.');
    }
    for (const slide of partial.customerDisplayScreenSaverImages) {
      if (
        !slide ||
        typeof slide.imageDataUrl !== 'string' ||
        slide.imageDataUrl.length > 7_000_000 ||
        !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(slide.imageDataUrl)
      ) {
        throw new Error(
          'Each screen saver image must be a valid PNG, JPEG, WebP, or GIF image (max 5 MB per image).'
        );
      }
    }
  }

  const database = await getDb();
  const stmt = database.prepare(
    'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)'
  );

  for (const [k, v] of Object.entries(partial)) {
    if (v !== undefined) {
      stmt.run([k, typeof v === 'object' ? JSON.stringify(v) : String(v)]);
    }
  }
  stmt.free();

  if (partial.enableDeliveryPlatforms === true || partial.deliveryPlatforms !== undefined) {
    const enabledRes = database.exec(
      "SELECT value FROM settings WHERE key = 'enableDeliveryPlatforms'"
    );
    const isEnabled =
      partial.enableDeliveryPlatforms !== undefined
        ? partial.enableDeliveryPlatforms === true
        : String(enabledRes[0]?.values[0]?.[0] || '') === 'true';
    if (isEnabled) {
      let platformsToEnsure: DeliveryPlatform[] = [];
      if (Array.isArray(partial.deliveryPlatforms)) {
        platformsToEnsure = partial.deliveryPlatforms;
      } else {
        const storedRes = database.exec(
          "SELECT value FROM settings WHERE key = 'deliveryPlatforms'"
        );
        const raw = storedRes[0]?.values[0]?.[0];
        if (typeof raw === 'string' && raw.trim()) {
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) platformsToEnsure = parsed as DeliveryPlatform[];
          } catch {
            platformsToEnsure = DEFAULT_DELIVERY_PLATFORMS;
          }
        } else {
          platformsToEnsure = DEFAULT_DELIVERY_PLATFORMS;
        }
      }
      for (const platform of platformsToEnsure) {
        if (platform && typeof platform.name === 'string' && platform.name.trim()) {
          ensureDeliveryPlatformCustomer(database, platform.name, platform.nameAr);
        }
      }
    }
  }

  saveDatabase();
  return getSettings();
}

export async function clearRegisteredSystemSettings(): Promise<void> {
  const database = await getDb();
  database.run(
    "DELETE FROM settings WHERE key IN ('registeredSystem', 'registrationDetails')"
  );
  database.run(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('registeredSystem', 'false')"
  );
  saveDatabase();
}

const VOUCHER_TABLE_SOURCE: Record<
  VoucherNumberType,
  { table: string; column: string; where?: string }
> = {
  salesInvoice: { table: 'sales', column: 'receipt_number', where: "WHERE status != 'DRAFT'" },
  salesDraft: { table: 'sales_drafts', column: 'draft_number' },
  salesReturn: { table: 'sales_return_vouchers', column: 'voucher_number' },
  purchase: { table: 'purchases', column: 'invoice_number' },
  purchaseReturn: { table: 'purchase_return_vouchers', column: 'voucher_number' },
  goodsReceipt: { table: 'goods_receipts', column: 'grn_number' },
  repacking: { table: 'repacking_vouchers', column: 'voucher_number' },
  scrapBuying: { table: 'scrap_buying_vouchers', column: 'voucher_number' },
  salesOrder: { table: 'sales_orders', column: 'order_number' },
  salesQuotation: { table: 'sales_quotations', column: 'quotation_number' },
  warrantyClaim: { table: 'warranty_claims', column: 'claim_number' },
  cashbookReceipt: { table: 'cashbook_entries', column: 'reference', where: "WHERE direction = 'IN'" },
  cashbookPayment: { table: 'cashbook_entries', column: 'reference', where: "WHERE direction = 'OUT'" },
};

function getLastVoucherSequenceFromDb(
  database: Database,
  type: VoucherNumberType,
  rule: { prefix: string; includeYear: boolean },
  year: number = new Date().getFullYear()
): number {
  const source = VOUCHER_TABLE_SOURCE[type];
  if (!source) return 0;
  let rows: unknown[][] = [];
  try {
    rows = database.exec(
      `SELECT ${source.column} FROM ${source.table} ${source.where || ''}`
    )[0]?.values || [];
  } catch {
    return 0;
  }
  const expectedPrefix = `${rule.prefix}${rule.includeYear ? `${year}-` : ''}`;
  let maxSeq = 0;
  for (const row of rows) {
    const val = String(row[0] || '').trim();
    if (!val || !val.startsWith(expectedPrefix)) continue;
    const remainder = val.slice(expectedPrefix.length);
    if (!/^\d+$/.test(remainder)) continue;
    const parsed = Number(remainder);
    if (Number.isFinite(parsed) && parsed > maxSeq) {
      maxSeq = parsed;
    }
  }
  return maxSeq;
}

function allocateNextVoucherNumber(
  database: Database,
  type: VoucherNumberType,
  hasCollision: (candidate: string) => boolean,
  year: number = new Date().getFullYear()
): string {
  const row = database.exec("SELECT value FROM settings WHERE key = 'voucherNumbering'");
  let current: VoucherNumberSettings | undefined;
  const raw = row[0]?.values[0]?.[0];
  if (typeof raw === 'string' && raw.trim()) {
    try {
      current = JSON.parse(raw) as VoucherNumberSettings;
    } catch {
      current = undefined;
    }
  }
  const rule = resolveVoucherNumberRule(current, type);
  const lastDbSeq = getLastVoucherSequenceFromDb(database, type, rule, year);
  let seq = Math.max(rule.nextNumber, lastDbSeq + 1);
  let candidate: string;
  while (true) {
    candidate = formatVoucherNumber(rule, seq, year);
    if (!hasCollision(candidate)) break;
    seq += 1;
  }
  const nextSettings: VoucherNumberSettings = {
    ...(current || {}),
    [type]: {
      ...rule,
      nextNumber: seq + 1,
    },
  };
  database.run(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('voucherNumbering', ?)",
    [JSON.stringify(nextSettings)]
  );
  return candidate;
}

function rollbackLastVoucherNumberIfMatched(
  database: Database,
  type: VoucherNumberType,
  deletedNumber: string,
  year: number = new Date().getFullYear()
): void {
  if (!deletedNumber) return;
  const row = database.exec("SELECT value FROM settings WHERE key = 'voucherNumbering'");
  let current: VoucherNumberSettings | undefined;
  const raw = row[0]?.values[0]?.[0];
  if (typeof raw === 'string' && raw.trim()) {
    try {
      current = JSON.parse(raw) as VoucherNumberSettings;
    } catch {
      current = undefined;
    }
  }
  const rule = resolveVoucherNumberRule(current, type);
  if (rule.nextNumber <= 1) return;
  const prevSeq = rule.nextNumber - 1;
  const expectedPrevNumber = formatVoucherNumber(rule, prevSeq, year);
  if (deletedNumber !== expectedPrevNumber) return;

  const nextSettings: VoucherNumberSettings = {
    ...(current || {}),
    [type]: {
      ...rule,
      nextNumber: prevSeq,
    },
  };
  database.run(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('voucherNumbering', ?)",
    [JSON.stringify(nextSettings)]
  );
}

export async function createInvoiceNumber(): Promise<string> {
  const database = await getDb();
  const now = new Date();
  database.run('INSERT INTO issued_invoice_numbers (created_at) VALUES (?)', [now.toISOString()]);
  const id = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  const year = now.getFullYear();
  const invoiceNumber = allocateNextVoucherNumber(
    database,
    'salesInvoice',
    (candidate) => {
      const existing = database.exec(
        `SELECT 1
         FROM issued_invoice_numbers
         WHERE id <> ? AND invoice_number = ?
         UNION ALL
         SELECT 1 FROM sales WHERE receipt_number = ?
         LIMIT 1`,
        [id, candidate, candidate]
      );
      return Boolean(existing[0]?.values.length);
    },
    year
  );
  database.run(
    'UPDATE issued_invoice_numbers SET invoice_number = ? WHERE id = ?',
    [invoiceNumber, id]
  );
  saveDatabase();
  return invoiceNumber;
}

export async function createDraftNumber(): Promise<string> {
  const database = await getDb();
  const now = new Date();
  const draftNumber = allocateNextVoucherNumber(
    database,
    'salesDraft',
    (candidate) => {
      const existing = database.exec(
        'SELECT 1 FROM sales_drafts WHERE draft_number = ? LIMIT 1',
        [candidate]
      );
      return Boolean(existing[0]?.values.length);
    },
    now.getFullYear()
  );
  saveDatabase();
  return draftNumber;
}

export async function listSales(): Promise<Sale[]> {
  const database = await getDb();
  const salesRes = database.exec(
    `SELECT id, receipt_number, created_at, cashier_name, customer_name,
            subtotal, discount_type, discount_value, discount_amount,
            tax_rate, tax_amount, total, payment_method,
            amount_tendered, change_due, status, tax_type, customer_id, invoice_date,
            app_screen_mode, employee_name, order_type,
            delivery_platform_id, delivery_platform_name, delivery_order_ref,
            delivery_commission_percent, delivery_commission_amount, delivery_commission_vat_amount,
            table_name, waiter_name
     FROM sales ORDER BY id DESC`
  );

  if (!salesRes[0]) return [];

  const itemsRes = database.exec(
    `SELECT si.id, si.sale_id, si.product_id, si.sku, si.product_name, si.quantity,
            si.unit_price, si.line_total, si.name_ar, si.unit_id, si.unit_name,
            si.units_per_base, si.tax_rate, si.tax_amount, si.discount_amount,
            p.tax_rate AS product_tax_rate, si.description, si.unit_cost,
            si.warranty_duration, si.warranty_unit, si.warranty_expires_at, si.warranty_terms, si.serial_number, p.unit AS base_unit
     FROM sale_items si
     LEFT JOIN products p ON p.id = si.product_id
     ORDER BY si.id ASC`
  );

  const itemsBySale = new Map<number, SaleItem[]>();
  if (itemsRes[0]) {
    for (const row of itemsRes[0].values) {
      const item: SaleItem = {
        id: Number(row[0]),
        saleId: Number(row[1]),
        productId: Number(row[2]),
        sku: String(row[3]),
        productName: String(row[4]),
        description: row[16] ? String(row[16]) : undefined,
        quantity: Number(row[5]),
        unitPrice: Number(row[6]),
        lineTotal: Number(row[7]),
        nameAr: row[8] ? String(row[8]) : undefined,
        unitId: row[9] ? String(row[9]) : undefined,
        unitName: row[10] ? String(row[10]) : undefined,
        unitsPerBase: Number(row[11] || 1),
        taxRate: row[12] !== null && row[12] !== undefined
          ? Number(row[12])
          : row[15] !== null && row[15] !== undefined
            ? Number(row[15])
            : undefined,
        taxAmount: row[13] === null || row[13] === undefined ? undefined : Number(row[13]),
        discountAmount: row[14] === null || row[14] === undefined ? undefined : Number(row[14]),
        unitCost: row[17] === null || row[17] === undefined ? undefined : Number(row[17]),
        warrantyDuration: row[18] !== null && row[18] !== undefined ? Number(row[18]) : undefined,
        warrantyUnit: row[19] ? normalizeWarrantyUnit(row[19]) : undefined,
        warrantyExpiresAt: row[20] ? String(row[20]) : undefined,
        warrantyTerms: row[21] ? String(row[21]) : undefined,
        serialNumber: row[22] ? String(row[22]) : undefined,
        baseUnit: row[23] ? String(row[23]) : undefined,
      };
      const list = itemsBySale.get(item.saleId) || [];
      list.push(item);
      itemsBySale.set(item.saleId, list);
    }
  }

  const returnedQuantitiesRes = database.exec(
    `SELECT sale_item_id, SUM(returned_quantity)
     FROM sale_return_items GROUP BY sale_item_id`
  );
  const returnedQuantities = new Map<number, number>();
  for (const row of returnedQuantitiesRes[0]?.values || []) {
    returnedQuantities.set(Number(row[0]), Number(row[1]));
  }
  for (const items of itemsBySale.values()) {
    for (const item of items) {
      item.returnedQuantity = returnedQuantities.get(item.id) || 0;
    }
  }

  const returnTotalsRes = database.exec(
    `SELECT sale_id, SUM(refund_amount), SUM(tax_refund_amount)
     FROM sale_returns GROUP BY sale_id`
  );
  const returnTotals = new Map<number, number>();
  const returnTaxTotals = new Map<number, number>();
  for (const row of returnTotalsRes[0]?.values || []) {
    returnTotals.set(Number(row[0]), Number(row[1]));
    returnTaxTotals.set(Number(row[0]), Number(row[2]));
  }

  const returnPaymentsRes = database.exec(
    `SELECT DISTINCT sale_id, payment_method FROM sale_returns`
  );
  const returnPaymentMethods = new Map<number, PaymentMethod[]>();
  for (const row of returnPaymentsRes[0]?.values || []) {
    const saleId = Number(row[0]);
    const method = String(row[1] || '').trim();
    if (!method) continue;
    const methods = returnPaymentMethods.get(saleId) || [];
    methods.push(method);
    returnPaymentMethods.set(saleId, methods);
  }

  const saleAllocRes = database.exec(
    `SELECT voucher_id, COALESCE(SUM(allocated_amount), 0)
     FROM cashbook_bill_allocations WHERE voucher_type = 'SALE' GROUP BY voucher_id`
  );
  const saleSettledTotals = new Map<number, number>();
  for (const row of saleAllocRes[0]?.values || []) {
    saleSettledTotals.set(Number(row[0]), Number(row[1]));
  }

  return salesRes[0].values.map((row) => {
    const id = Number(row[0]);
    const items = itemsBySale.get(id) || [];
    const returnedQuantity = items.reduce((sum, item) => sum + (item.returnedQuantity || 0), 0);
    const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
    return {
      id,
      receiptNumber: String(row[1]),
      createdAt: String(row[2]),
      cashierName: String(row[3]),
      employeeName: row[20] ? String(row[20]) : undefined,
      orderType:
        row[21] === 'dine_in' || row[21] === 'take_away' || row[21] === 'delivery'
          ? row[21]
          : undefined,
      deliveryPlatformId: row[22] ? String(row[22]) : undefined,
      deliveryPlatformName: row[23] ? String(row[23]) : undefined,
      deliveryOrderRef: row[24] ? String(row[24]) : undefined,
      deliveryCommissionPercent: row[25] ? Number(row[25]) : undefined,
      deliveryCommissionAmount: row[26] ? Number(row[26]) : undefined,
      deliveryCommissionVatAmount: row[27] ? Number(row[27]) : undefined,
      tableName: row[28] ? String(row[28]) : undefined,
      waiterName: row[29] ? String(row[29]) : undefined,
      customerName: String(row[4]),
      customerId: row[17] === null || row[17] === undefined ? null : Number(row[17]),
      invoiceDate: String(row[18] || String(row[2]).slice(0, 10)),
      appScreenMode: row[19] === 'rpos' || row[19] === 'erp' || row[19] === 'flyerp'
        ? row[19]
        : 'pos',
      subtotal: Number(row[5]),
      discountType: String(row[6]) === 'percent' ? 'percent' : 'fixed',
      discountValue: Number(row[7]),
      discountAmount: Number(row[8]),
      taxRate: Number(row[9]),
      taxType: row[16] === 'inclusive' || row[16] === 'exclusive'
        ? String(row[16]) as 'inclusive' | 'exclusive'
        : undefined,
      taxAmount: Number(row[10]),
      total: Number(row[11]),
      paymentMethod: String(row[12]) as PaymentMethod,
      amountTendered: Number(row[13]),
      changeDue: Number(row[14]),
      status: String(row[15]) === 'VOIDED' ? 'VOIDED' : String(row[15]) === 'DRAFT' ? 'DRAFT' : 'COMPLETED',
      kotNumber: getKotNumberFromInvoice(String(row[1])),
      returnStatus:
        returnedQuantity === 0
          ? undefined
          : returnedQuantity >= totalQuantity
            ? 'FULL'
            : 'PARTIAL',
      returnedTotal: returnTotals.get(id) || 0,
      returnedTaxAmount: returnTaxTotals.get(id) || 0,
      returnPaymentMethods: returnPaymentMethods.get(id) || [],
      cashbookSettledAmount: saleSettledTotals.get(id) || 0,
      items,
    };
  });
}

export async function getSaleById(saleId: number): Promise<Sale | undefined> {
  const database = await getDb();
  const salesRes = database.exec(
    `SELECT id, receipt_number, created_at, cashier_name, customer_name,
            subtotal, discount_type, discount_value, discount_amount,
            tax_rate, tax_amount, total, payment_method,
            amount_tendered, change_due, status, tax_type, customer_id, invoice_date,
            app_screen_mode, employee_name, order_type
     FROM sales WHERE id = ? LIMIT 1`,
    [saleId]
  );
  const row = salesRes[0]?.values?.[0];
  if (!row) return undefined;

  const itemsRes = database.exec(
    `SELECT si.id, si.sale_id, si.product_id, si.sku, si.product_name, si.quantity,
            si.unit_price, si.line_total, si.name_ar, si.unit_id, si.unit_name,
            si.units_per_base, si.tax_rate, si.tax_amount, si.discount_amount,
            p.tax_rate AS product_tax_rate, si.description, si.unit_cost,
            si.warranty_duration, si.warranty_unit, si.warranty_expires_at, si.warranty_terms, si.serial_number, p.unit AS base_unit
     FROM sale_items si
     LEFT JOIN products p ON p.id = si.product_id
     WHERE si.sale_id = ?
     ORDER BY si.id ASC`,
    [saleId]
  );

  const returnedQuantitiesRes = database.exec(
    `SELECT sri.sale_item_id, SUM(sri.returned_quantity)
     FROM sale_return_items sri
     INNER JOIN sale_items si ON si.id = sri.sale_item_id
     WHERE si.sale_id = ?
     GROUP BY sri.sale_item_id`,
    [saleId]
  );
  const returnedQuantities = new Map<number, number>();
  for (const rRow of returnedQuantitiesRes[0]?.values || []) {
    returnedQuantities.set(Number(rRow[0]), Number(rRow[1]));
  }

  const items: SaleItem[] = (itemsRes[0]?.values || []).map((iRow) => {
    const itemId = Number(iRow[0]);
    return {
      id: itemId,
      saleId: Number(iRow[1]),
      productId: Number(iRow[2]),
      sku: String(iRow[3]),
      productName: String(iRow[4]),
      description: iRow[16] ? String(iRow[16]) : undefined,
      quantity: Number(iRow[5]),
      unitPrice: Number(iRow[6]),
      lineTotal: Number(iRow[7]),
      nameAr: iRow[8] ? String(iRow[8]) : undefined,
      unitId: iRow[9] ? String(iRow[9]) : undefined,
      unitName: iRow[10] ? String(iRow[10]) : undefined,
      unitsPerBase: Number(iRow[11] || 1),
      taxRate:
        iRow[12] !== null && iRow[12] !== undefined
          ? Number(iRow[12])
          : iRow[15] !== null && iRow[15] !== undefined
            ? Number(iRow[15])
            : undefined,
      taxAmount: iRow[13] === null || iRow[13] === undefined ? undefined : Number(iRow[13]),
      discountAmount: iRow[14] === null || iRow[14] === undefined ? undefined : Number(iRow[14]),
      unitCost: iRow[17] === null || iRow[17] === undefined ? undefined : Number(iRow[17]),
      warrantyDuration: iRow[18] !== null && iRow[18] !== undefined ? Number(iRow[18]) : undefined,
      warrantyUnit: iRow[19] ? normalizeWarrantyUnit(iRow[19]) : undefined,
      warrantyExpiresAt: iRow[20] ? String(iRow[20]) : undefined,
      warrantyTerms: iRow[21] ? String(iRow[21]) : undefined,
      serialNumber: iRow[22] ? String(iRow[22]) : undefined,
      baseUnit: iRow[23] ? String(iRow[23]) : undefined,
      returnedQuantity: returnedQuantities.get(itemId) || 0,
    };
  });

  const returnTotalsRes = database.exec(
    `SELECT SUM(refund_amount), SUM(tax_refund_amount)
     FROM sale_returns WHERE sale_id = ?`,
    [saleId]
  );
  const returnedTotal = Number(returnTotalsRes[0]?.values?.[0]?.[0] || 0);
  const returnedTaxAmount = Number(returnTotalsRes[0]?.values?.[0]?.[1] || 0);

  const returnPaymentsRes = database.exec(
    `SELECT DISTINCT payment_method FROM sale_returns WHERE sale_id = ?`,
    [saleId]
  );
  const returnPaymentMethods: PaymentMethod[] = (returnPaymentsRes[0]?.values || [])
    .map((pRow) => String(pRow[0] || '').trim())
    .filter(Boolean);

  const returnedQuantity = items.reduce((sum, item) => sum + (item.returnedQuantity || 0), 0);
  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);

  return {
    id: Number(row[0]),
    receiptNumber: String(row[1]),
    createdAt: String(row[2]),
    cashierName: String(row[3]),
    employeeName: row[20] ? String(row[20]) : undefined,
    orderType:
      row[21] === 'dine_in' || row[21] === 'take_away' || row[21] === 'delivery'
        ? row[21]
        : undefined,
    customerName: String(row[4]),
    customerId: row[17] === null || row[17] === undefined ? null : Number(row[17]),
    invoiceDate: String(row[18] || String(row[2]).slice(0, 10)),
    appScreenMode:
      row[19] === 'rpos' || row[19] === 'erp' || row[19] === 'flyerp' ? row[19] : 'pos',
    subtotal: Number(row[5]),
    discountType: String(row[6]) === 'percent' ? 'percent' : 'fixed',
    discountValue: Number(row[7]),
    discountAmount: Number(row[8]),
    taxRate: Number(row[9]),
    taxType:
      row[16] === 'inclusive' || row[16] === 'exclusive'
        ? (String(row[16]) as 'inclusive' | 'exclusive')
        : undefined,
    taxAmount: Number(row[10]),
    total: Number(row[11]),
    paymentMethod: String(row[12]) as PaymentMethod,
    amountTendered: Number(row[13]),
    changeDue: Number(row[14]),
    status:
      String(row[15]) === 'VOIDED'
        ? 'VOIDED'
        : String(row[15]) === 'DRAFT'
          ? 'DRAFT'
          : 'COMPLETED',
    kotNumber: getKotNumberFromInvoice(String(row[1])),
    returnStatus:
      returnedQuantity === 0
        ? undefined
        : returnedQuantity >= totalQuantity
          ? 'FULL'
          : 'PARTIAL',
    returnedTotal,
    returnedTaxAmount,
    returnPaymentMethods,
    items,
  };
}

export interface CreateSaleInput {
  customerName?: string;
  customerId?: number | null;
  appScreenMode?: AppScreenMode;
  taxType?: 'inclusive' | 'exclusive';
  invoiceDate?: string;
  invoiceNumber?: string;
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
  runningOrderId?: number | null;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  paymentMethod: PaymentMethod;
  amountTendered: number;
  status?: 'COMPLETED' | 'DRAFT';
  items: Array<{
    productId: number;
    quantity: number;
    unitId?: string;
    unitPrice?: number;
    description?: string;
    flavor?: string;
    serialNumber?: string;
    warrantyDuration?: number;
    warrantyUnit?: WarrantyUnit;
  }>;
}

export async function listSalesDrafts(): Promise<Sale[]> {
  const database = await getDb();
  const draftsRes = database.exec(
    `SELECT id, draft_number, created_at, cashier_name, customer_name,
            subtotal, discount_type, discount_value, discount_amount,
            tax_rate, tax_amount, total, payment_method,
            amount_tendered, change_due, tax_type, customer_id, invoice_date,
            app_screen_mode, employee_name
     FROM sales_drafts ORDER BY id DESC`
  );
  if (!draftsRes[0]) return [];

  const itemsRes = database.exec(
    `SELECT di.id, di.draft_id, di.product_id, di.sku, di.product_name, di.quantity,
            di.unit_price, di.line_total, di.name_ar, di.unit_id, di.unit_name,
            di.units_per_base, di.tax_rate, di.tax_amount, di.discount_amount,
            p.tax_rate AS product_tax_rate, di.description, di.unit_cost,
            di.warranty_duration, di.warranty_unit, di.warranty_expires_at, di.warranty_terms, di.serial_number
     FROM sales_draft_items di
     LEFT JOIN products p ON p.id = di.product_id
     ORDER BY di.id ASC`
  );
  const itemsByDraft = new Map<number, SaleItem[]>();
  if (itemsRes[0]) {
    for (const row of itemsRes[0].values) {
      const item: SaleItem = {
        id: Number(row[0]),
        saleId: Number(row[1]),
        productId: Number(row[2]),
        sku: String(row[3]),
        productName: String(row[4]),
        description: row[16] ? String(row[16]) : undefined,
        quantity: Number(row[5]),
        unitPrice: Number(row[6]),
        lineTotal: Number(row[7]),
        nameAr: row[8] ? String(row[8]) : undefined,
        unitId: row[9] ? String(row[9]) : undefined,
        unitName: row[10] ? String(row[10]) : undefined,
        unitsPerBase: Number(row[11] || 1),
        taxRate: row[12] !== null && row[12] !== undefined
          ? Number(row[12])
          : row[15] !== null && row[15] !== undefined
            ? Number(row[15])
            : undefined,
        taxAmount: row[13] === null || row[13] === undefined ? undefined : Number(row[13]),
        discountAmount: row[14] === null || row[14] === undefined ? undefined : Number(row[14]),
        unitCost: row[17] === null || row[17] === undefined ? undefined : Number(row[17]),
        warrantyDuration: row[18] !== null && row[18] !== undefined ? Number(row[18]) : undefined,
        warrantyUnit: row[19] ? normalizeWarrantyUnit(row[19]) : undefined,
        warrantyExpiresAt: row[20] ? String(row[20]) : undefined,
        warrantyTerms: row[21] ? String(row[21]) : undefined,
        serialNumber: row[22] ? String(row[22]) : undefined,
      };
      const list = itemsByDraft.get(item.saleId) || [];
      list.push(item);
      itemsByDraft.set(item.saleId, list);
    }
  }

  return draftsRes[0].values.map((row) => {
    const draftId = Number(row[0]);
    const createdAt = String(row[2]);
    return {
      id: draftId,
      receiptNumber: String(row[1]),
      createdAt,
      invoiceDate: row[17] ? String(row[17]) : createdAt.slice(0, 10),
      cashierName: String(row[3]),
      employeeName: row[19] ? String(row[19]) : undefined,
      customerName: String(row[4]),
      customerId: row[16] === null || row[16] === undefined ? undefined : Number(row[16]),
      subtotal: Number(row[5]),
      discountType: row[6] === 'percent' ? 'percent' : 'fixed',
      discountValue: Number(row[7]),
      discountAmount: Number(row[8]),
      taxRate: Number(row[9]),
      taxType: row[15] === 'exclusive' ? 'exclusive' : row[15] === 'inclusive' ? 'inclusive' : undefined,
      taxAmount: Number(row[10]),
      total: Number(row[11]),
      paymentMethod: String(row[12]) as PaymentMethod,
      amountTendered: Number(row[13]),
      changeDue: Number(row[14]),
      status: 'DRAFT',
      appScreenMode:
        row[18] === 'rpos' || row[18] === 'erp' || row[18] === 'flyerp'
          ? row[18]
          : 'erp',
      items: itemsByDraft.get(draftId) || [],
    };
  });
}

export async function createSalesDraft(input: CreateSaleInput): Promise<{
  sale: Sale;
  queuedOfflinePrint: boolean;
}> {
  const database = await getDb();
  const settings = await getSettings();
  const appScreenMode = input.appScreenMode || 'erp';
  const saleTaxType = input.taxType ?? settings.taxType;
  if (!input.items || input.items.length === 0) {
    throw new Error('Draft cannot be empty.');
  }

  const resolvedItems: Array<{
    product: Product;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    unitId: string;
    unitName: string;
    unitsPerBase: number;
    taxRate: number;
    description: string;
    serialNumber: string;
    warrantyDuration: number | undefined;
    warrantyUnit: WarrantyUnit | undefined;
    warrantyTerms: string;
  }> = [];

  for (const item of input.items) {
    const prodRes = database.exec(
      `SELECT id, sku, barcode, name, name_ar, category, cost_price, retail_price, stock, reorder_level, unit, updated_at, tax_rate, brand, image_data, image_path, multi_units, requires_itinerary, enable_flavors, flavors, warranty_enabled, warranty_duration, warranty_unit, warranty_terms, fast_moving, default_sales_unit_id, default_purchase_unit_id, default_report_unit_id
       FROM products WHERE id = ?`,
      [item.productId]
    );
    if (!prodRes[0]?.values[0]) throw new Error(`Product #${item.productId} no longer exists.`);
    const product = mapProductRow(prodRes[0].values[0]);
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new Error(`Invalid quantity for ${product.name}.`);
    }
    const selectedUnit = item.unitId
      ? product.multiUnits?.find((entry) => entry.id === item.unitId)
      : undefined;
    const unitsPerBase = selectedUnit ? selectedUnit.unitsPerBase : 1;
    const unitPrice = item.unitPrice !== undefined ? Number(item.unitPrice) : product.retailPrice;
    const lineTotal = Number((unitPrice * quantity).toFixed(2));
    resolvedItems.push({
      product,
      quantity,
      unitPrice,
      lineTotal,
      unitId: selectedUnit ? selectedUnit.id : '',
      unitName: selectedUnit ? selectedUnit.name : (product.unit || ''),
      unitsPerBase,
      taxRate: product.taxRate ?? getDefaultInventoryTaxRate(database),
      description: item.description ?? '',
      serialNumber: typeof item.serialNumber === 'string' ? item.serialNumber.trim() : '',
      warrantyDuration: product.warrantyEnabled ? product.warrantyDuration : undefined,
      warrantyUnit: product.warrantyEnabled ? product.warrantyUnit : undefined,
      warrantyTerms: product.warrantyEnabled ? (product.warrantyTerms || '') : '',
    });
  }

  const grossTotal = Number(resolvedItems.reduce((s, i) => s + i.lineTotal, 0).toFixed(2));
  const discountValue = Number(input.discountValue || 0);
  const discountAmount = discountValue > 0
    ? input.discountType === 'percent'
      ? Number(((grossTotal * Math.min(100, discountValue)) / 100).toFixed(2))
      : Number(Math.min(grossTotal, discountValue).toFixed(2))
    : 0;
  const taxBreakdown = calculateSalesTax(
    resolvedItems.map((i) => ({ amount: i.lineTotal, taxRate: i.taxRate })),
    discountAmount,
    saleTaxType
  );
  const { subtotal, taxAmount } = taxBreakdown;
  const totalTaxRates = [...new Set(resolvedItems.map((i) => i.taxRate))];
  const saleTaxRate = totalTaxRates.length === 1 ? totalTaxRates[0] : 0;
  const total = settings.roundTotalToFiveCents
    ? Number((Math.round(taxBreakdown.total * 20) / 20).toFixed(2))
    : taxBreakdown.total;

  const now = new Date().toISOString();
  const invoiceDate = input.invoiceDate || now.slice(0, 10);
  const customerName = (input.customerName || '').trim() || settings.defaultCustomer;
  const customerId = input.customerId ?? null;
  const draftNumber = await createDraftNumber();
  const amountTendered = input.paymentMethod.toUpperCase() === 'CREDIT'
    ? 0
    : Number(input.amountTendered ?? total);
  const changeDue = input.paymentMethod === 'Cash'
    ? Number(Math.max(0, amountTendered - total).toFixed(2))
    : 0;

  database.run(
    `INSERT INTO sales_drafts (
       draft_number, created_at, cashier_name, customer_name, customer_id, invoice_date,
       subtotal, discount_type, discount_value, discount_amount, tax_rate, tax_type,
       tax_amount, total, payment_method, amount_tendered, change_due, app_screen_mode, employee_name
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      draftNumber,
      now,
      settings.cashierName,
      customerName,
      customerId,
      invoiceDate,
      subtotal,
      input.discountType,
      discountValue,
      discountAmount,
      saleTaxRate,
      saleTaxType,
      taxAmount,
      total,
      input.paymentMethod || 'Cash',
      amountTendered,
      changeDue,
      appScreenMode,
      (input.employeeName || '').trim(),
    ]
  );
  const draftId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  for (const [idx, item] of resolvedItems.entries()) {
    const taxLine = taxBreakdown.lines[idx];
    database.run(
      `INSERT INTO sales_draft_items (
         draft_id, product_id, sku, product_name, name_ar, description, quantity, unit_price, line_total,
         unit_id, unit_name, units_per_base, tax_rate, tax_amount, discount_amount, unit_cost,
         warranty_duration, warranty_unit, warranty_expires_at, warranty_terms, serial_number
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        draftId,
        item.product.id,
        item.product.sku,
        item.product.name,
        item.product.nameAr || '',
        item.description,
        item.quantity,
        item.unitPrice,
        item.lineTotal,
        item.unitId,
        item.unitName,
        item.unitsPerBase,
        item.taxRate,
        taxLine.taxAmount,
        taxLine.discountAmount,
        item.product.costPrice,
        item.warrantyDuration ?? null,
        item.warrantyUnit ?? '',
        '',
        item.warrantyTerms,
        item.serialNumber,
      ]
    );
  }
  saveDatabase();
  const created = (await listSalesDrafts()).find((d) => d.id === draftId);
  if (!created) throw new Error('Draft was saved but could not be loaded.');
  return { sale: created, queuedOfflinePrint: false };
}

export async function updateSalesDraft(
  draftId: number,
  input: CreateSaleInput
): Promise<{ sale: Sale; queuedOfflinePrint: boolean } | null> {
  const database = await getDb();
  const drafts = await listSalesDrafts();
  const target = drafts.find((d) => d.id === draftId);
  if (!target) return null;

  if (input.status !== 'DRAFT') {
    // Promote draft into a permanent Sales Invoice in `sales` (never reusing the draft number)
    const result = await createSale({
      ...input,
      status: 'COMPLETED',
      invoiceNumber: undefined,
    });
    database.run('DELETE FROM sales_draft_items WHERE draft_id = ?', [draftId]);
    database.run('DELETE FROM sales_drafts WHERE id = ?', [draftId]);
    rollbackLastVoucherNumberIfMatched(
      database,
      'salesDraft',
      target.receiptNumber,
      new Date(target.createdAt).getFullYear()
    );
    saveDatabase();
    return result;
  }

  // Updating draft in place: replace with updated draft values while keeping draftNumber
  const updated = await createSalesDraft({
    ...input,
    status: 'DRAFT',
  });
  database.run('DELETE FROM sales_draft_items WHERE draft_id = ?', [draftId]);
  database.run('DELETE FROM sales_drafts WHERE id = ?', [draftId]);
  database.run('UPDATE sales_drafts SET draft_number = ? WHERE id = ?', [
    target.receiptNumber,
    updated.sale.id,
  ]);
  rollbackLastVoucherNumberIfMatched(
    database,
    'salesDraft',
    updated.sale.receiptNumber,
    new Date(updated.sale.createdAt).getFullYear()
  );
  saveDatabase();
  const reloaded = (await listSalesDrafts()).find((d) => d.id === updated.sale.id);
  return reloaded ? { sale: reloaded, queuedOfflinePrint: false } : updated;
}

export async function deleteSalesDraft(draftId: number): Promise<boolean> {
  const database = await getDb();
  const drafts = await listSalesDrafts();
  const target = drafts.find((d) => d.id === draftId);
  if (!target) return false;
  database.run('DELETE FROM sales_draft_items WHERE draft_id = ?', [draftId]);
  database.run('DELETE FROM sales_drafts WHERE id = ?', [draftId]);
  rollbackLastVoucherNumberIfMatched(
    database,
    'salesDraft',
    target.receiptNumber,
    new Date(target.createdAt).getFullYear()
  );
  saveDatabase();
  return true;
}

export async function createSale(input: CreateSaleInput): Promise<{
  sale: Sale;
  queuedOfflinePrint: boolean;
}> {
  if (input.status === 'DRAFT') {
    return createSalesDraft(input);
  }
  const database = await getDb();
  const settings = await getSettings();
  const saleStatus = 'COMPLETED' as const;
  const appScreenMode = input.appScreenMode || 'pos';
  const tracksInventory = appScreenMode !== 'flyerp';
  if (input.taxType !== undefined && input.taxType !== 'inclusive' && input.taxType !== 'exclusive') {
    throw new Error('Invoice tax type must be inclusive or exclusive.');
  }
  const saleTaxType = input.taxType ?? settings.taxType;

  if (!input.items || input.items.length === 0) {
    throw new Error('Cart cannot be empty.');
  }
  if (typeof input.paymentMethod !== 'string' || !input.paymentMethod.trim()) {
    throw new Error('Payment method is required.');
  }

  const resolvedItems: Array<{
    product: Product;
    quantity: number;
    unitPrice: number;
    unitCost: number;
    lineTotal: number;
    unitId: string;
    unitName: string;
    unitsPerBase: number;
    taxRate: number;
    description: string;
    serialNumber: string;
    warrantyDuration?: number;
    warrantyUnit?: WarrantyUnit;
    warrantyTerms: string;
  }> = [];

  for (const reqItem of input.items) {
    if (reqItem.description !== undefined && typeof reqItem.description !== 'string') {
      throw new Error('Product description must be text.');
    }
    const prodRes = database.exec(
      `SELECT id, sku, barcode, name, name_ar, category, cost_price, retail_price, stock, reorder_level, unit, updated_at, tax_rate, brand, image_data, image_path, multi_units, requires_itinerary, enable_flavors, flavors, warranty_enabled, warranty_duration, warranty_unit, warranty_terms, fast_moving, default_sales_unit_id, default_purchase_unit_id, default_report_unit_id
       FROM products WHERE id = ?`,
      [reqItem.productId]
    );
    if (!prodRes[0]?.values[0]) {
      throw new Error(`Product #${reqItem.productId} not found.`);
    }
    const product = mapProductRow(prodRes[0].values[0]);
    if (appScreenMode === 'flyerp' && !isFlyErpServiceCategory(product.category)) {
      throw new Error('flyERP invoices can only include products in the Travel Service category.');
    }
    if (!Number.isFinite(reqItem.quantity) || reqItem.quantity <= 0) {
      throw new Error(`Invalid quantity for ${product.name}.`);
    }
    const multiUnit = reqItem.unitId
      ? product.multiUnits?.find((unit) => unit.id === reqItem.unitId)
      : undefined;
    if (reqItem.unitId && !multiUnit) {
      throw new Error(`The selected unit is not configured for ${product.name}.`);
    }
    if (multiUnit && !Number.isInteger(reqItem.quantity)) {
      throw new Error(`Quantity for ${multiUnit.name} must be a whole number.`);
    }
    const unitsPerBase = multiUnit?.unitsPerBase ?? 1;
    const defaultUnitPrice = multiUnit
      ? multiUnit.price ?? product.retailPrice * unitsPerBase
      : product.retailPrice;
    const unitPrice =
      reqItem.unitPrice !== undefined && reqItem.unitPrice >= 0
        ? Number(reqItem.unitPrice)
        : defaultUnitPrice;
    const lineTotal = Number((unitPrice * reqItem.quantity).toFixed(2));
    const flavor = typeof reqItem.flavor === 'string' ? reqItem.flavor.trim() : '';
    const productForSale: Product = flavor
      ? {
          ...product,
          name: `${product.name} ${flavor}`,
          nameAr: product.nameAr ? `${product.nameAr} ${flavor}` : '',
        }
      : product;
    const warrantyDuration =
      reqItem.warrantyDuration !== undefined && Number(reqItem.warrantyDuration) > 0
        ? Math.round(Number(reqItem.warrantyDuration))
        : product.warrantyEnabled && (product.warrantyDuration ?? 0) > 0
          ? product.warrantyDuration
          : undefined;
    const warrantyUnit =
      warrantyDuration !== undefined
        ? normalizeWarrantyUnit(reqItem.warrantyUnit ?? product.warrantyUnit)
        : undefined;
    resolvedItems.push({
      product: productForSale,
      quantity: reqItem.quantity,
      unitPrice,
      unitCost: Number((product.costPrice * unitsPerBase).toFixed(2)),
      lineTotal,
      unitId: multiUnit?.id || '',
      unitName: multiUnit?.name || product.unit,
      unitsPerBase,
      taxRate: product.taxRate ?? getDefaultInventoryTaxRate(database),
      description: reqItem.description ?? '',
      serialNumber: typeof reqItem.serialNumber === 'string' ? reqItem.serialNumber.trim() : '',
      warrantyDuration,
      warrantyUnit,
      warrantyTerms: warrantyDuration !== undefined ? (product.warrantyTerms || '') : '',
    });
  }

  const grossTotal = Number(
    resolvedItems.reduce((acc, item) => acc + item.lineTotal, 0).toFixed(2)
  );

  let discountAmount = 0;
  if (input.discountValue > 0) {
    if (input.discountType === 'percent') {
      discountAmount = Number(
        ((grossTotal * Math.min(100, input.discountValue)) / 100).toFixed(2)
      );
    } else {
      discountAmount = Number(Math.min(grossTotal, input.discountValue).toFixed(2));
    }
  }

  const taxBreakdown = calculateSalesTax(
    resolvedItems.map((item) => ({ amount: item.lineTotal, taxRate: item.taxRate })),
    discountAmount,
    saleTaxType
  );
  const { subtotal, taxAmount } = taxBreakdown;
  const totalTaxRates = [...new Set(resolvedItems.map((item) => item.taxRate))];
  const saleTaxRate = totalTaxRates.length === 1 ? totalTaxRates[0] : 0;
  let total = taxBreakdown.total;

  if (settings.roundTotalToFiveCents) {
    total = Number((Math.round(total * 20) / 20).toFixed(2));
  }

  const createdAt = new Date();
  const now = createdAt.toISOString();
  const todayDate = [
    createdAt.getFullYear(),
    String(createdAt.getMonth() + 1).padStart(2, '0'),
    String(createdAt.getDate()).padStart(2, '0'),
  ].join('-');
  const invoiceDate = input.invoiceDate ?? todayDate;
  if (input.invoiceDate !== undefined) {
    if (input.appScreenMode !== 'erp' && input.appScreenMode !== 'flyerp') {
      throw new Error('Invoice date can only be edited in aptERP or aptFlyERP.');
    }
    if (!settings.allowInvoiceDateEdit) {
      throw new Error('Invoice date editing is disabled in Settings → Vouchers.');
    }
    const parsedDate = new Date(`${input.invoiceDate}T00:00:00.000Z`);
    if (
      typeof input.invoiceDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(input.invoiceDate) ||
      !Number.isFinite(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== input.invoiceDate
    ) {
      throw new Error('Invoice date must be a valid calendar date.');
    }
  }
  let customerId: number | null = null;
  let customerName = (input.customerName || '').trim() || 'Walk-in Customer';
  const deliveryPlatformId = (input.deliveryPlatformId || '').trim();
  const matchedPlatform = deliveryPlatformId
    ? (settings.deliveryPlatforms || []).find((p) => p.id === deliveryPlatformId)
    : undefined;
  const deliveryPlatformName =
    (input.deliveryPlatformName || '').trim() || matchedPlatform?.name || '';
  const deliveryOrderRef = (input.deliveryOrderRef || '').trim();
  const isDeliveryPlatformReceivable = Boolean(
    deliveryPlatformName &&
    input.paymentMethod.trim().toLowerCase() === deliveryPlatformName.trim().toLowerCase()
  );

  if (isDeliveryPlatformReceivable) {
    const platformCustomer = ensureDeliveryPlatformCustomer(
      database,
      deliveryPlatformName,
      matchedPlatform?.nameAr
    );
    if (platformCustomer) {
      customerId = platformCustomer.id;
      customerName = platformCustomer.name;
    }
  } else if (input.customerId !== undefined && input.customerId !== null) {
    if (!Number.isInteger(input.customerId) || input.customerId <= 0) {
      throw new Error('Selected customer is invalid.');
    }
    const customerRes = database.exec(
      'SELECT id, name FROM customers WHERE id = ?',
      [input.customerId]
    );
    if (!customerRes[0]?.values[0]) {
      throw new Error('Selected customer was not found.');
    }
    customerId = Number(customerRes[0].values[0][0]);
    customerName = String(customerRes[0].values[0][1]);
  }
  const isCreditInvoice =
    input.paymentMethod.toUpperCase() === 'CREDIT' || isDeliveryPlatformReceivable;
  if (isCreditInvoice && customerId === null) {
    throw new Error('Select a customer for a credit invoice.');
  }
  const cashReceivedAmount = Number(input.amountTendered ?? total);
  if (
    input.paymentMethod === 'Cash' &&
    (!Number.isFinite(cashReceivedAmount) || cashReceivedAmount < 0)
  ) {
    throw new Error('Cash received amount must be a non-negative number.');
  }
  const amountTendered =
    isCreditInvoice
      ? 0
      : input.paymentMethod === 'Cash'
      ? cashReceivedAmount
      : total;
  if (amountTendered < total && customerId === null) {
    throw new Error('Select a customer for an invoice with an outstanding balance.');
  }
  const changeDue =
    isCreditInvoice
      ? 0
      : input.paymentMethod === 'Cash'
      ? Number(Math.max(0, amountTendered - total).toFixed(2))
      : 0;

  const requestedInvoiceNumber =
    typeof input.invoiceNumber === 'string' ? input.invoiceNumber.trim() : '';
  const discountValue = Number(input.discountValue || 0);
  let receiptNumber = requestedInvoiceNumber;
  if (receiptNumber) {
    const issuedNumber = database.exec(
      'SELECT id FROM issued_invoice_numbers WHERE invoice_number = ?',
      [receiptNumber]
    );
    if (!issuedNumber[0]?.values[0]) {
      throw new Error('The invoice number is invalid or has not been issued.');
    }
    const existingSale = database.exec(
      `SELECT id, customer_name, subtotal, discount_type, discount_value, discount_amount,
              tax_rate, tax_amount, total, payment_method, amount_tendered, change_due, status, tax_type,
              customer_id, invoice_date, created_at, app_screen_mode
       FROM sales WHERE receipt_number = ?`,
      [receiptNumber]
    );
    if (existingSale[0]?.values[0]) {
      const row = existingSale[0].values[0];
      const saleId = Number(row[0]);
      const existingItems = database.exec(
        'SELECT product_id, quantity, unit_price, unit_id, units_per_base, tax_rate, description FROM sale_items WHERE sale_id = ? ORDER BY id ASC',
        [saleId]
      )[0]?.values || [];
      const sameItems =
        existingItems.length === resolvedItems.length &&
        resolvedItems.every((item, index) => {
          const existingItem = existingItems[index];
          return (
            Number(existingItem[0]) === item.product.id &&
            Number(existingItem[1]) === item.quantity &&
            Math.abs(Number(existingItem[2]) - item.unitPrice) < 0.005 &&
            String(existingItem[3] || '') === item.unitId &&
            Number(existingItem[4] || 1) === item.unitsPerBase &&
            Number(existingItem[5]) === item.taxRate &&
            String(existingItem[6] || '') === item.description
          );
        });
      const sameRequest =
        String(row[1]) === customerName &&
        Number(row[2]) === subtotal &&
        String(row[3]) === input.discountType &&
        Number(row[4]) === discountValue &&
        Number(row[5]) === discountAmount &&
        Number(row[6]) === saleTaxRate &&
        Number(row[7]) === taxAmount &&
        Number(row[8]) === total &&
        String(row[9]) === input.paymentMethod &&
        Number(row[10]) === amountTendered &&
        Number(row[11]) === changeDue &&
        String(row[12]) === 'COMPLETED' &&
        String(row[13]) === saleTaxType &&
        (row[14] === null || row[14] === undefined ? null : Number(row[14])) === customerId &&
        String(row[15] || String(row[16]).slice(0, 10)) === invoiceDate &&
        String(row[17] || 'pos') === appScreenMode &&
        sameItems;
      if (sameRequest) {
        const sale = (await listSales()).find((entry) => entry.id === saleId);
        if (!sale) {
          throw new Error(`Invoice ${receiptNumber} was saved, but could not be loaded.`);
        }
        return { sale, queuedOfflinePrint: false };
      }
      throw new Error('This invoice number has already been used. Please issue a new invoice number and try again.');
    }
  }

  if (tracksInventory && !settings.allowNegativeStock) {
    const requestedBaseUnits = new Map<number, number>();
    for (const item of resolvedItems) {
      requestedBaseUnits.set(
        item.product.id,
        (requestedBaseUnits.get(item.product.id) || 0) + item.quantity * item.unitsPerBase
      );
    }
    for (const [productId, requestedUnits] of requestedBaseUnits) {
      const product = resolvedItems.find((item) => item.product.id === productId)?.product;
      if (product && product.stock < requestedUnits) {
        throw new Error(
          `Insufficient stock for ${product.name} (${product.stock} base units available).`
        );
      }
    }
  }

  if (!receiptNumber) {
    receiptNumber = await createInvoiceNumber();
  }
  const kotNumber = getKotNumberFromInvoice(receiptNumber);

  const normalizedOrderType: 'dine_in' | 'take_away' | 'delivery' | '' =
    input.orderType === 'dine_in' ||
    input.orderType === 'take_away' ||
    input.orderType === 'delivery'
      ? input.orderType
      : '';

  const deliveryCommissionPercent = deliveryPlatformId
    ? Math.max(
        0,
        Math.min(
          100,
          Number(
            input.deliveryCommissionPercent !== undefined
              ? input.deliveryCommissionPercent
              : (matchedPlatform?.commissionPercent ?? 0)
          ) || 0
        )
      )
    : 0;
  const deliveryCommissionVatPct = matchedPlatform?.commissionVatPercent ?? 15;
  const deliveryCommissionAmount = deliveryPlatformId
    ? Number(((total * deliveryCommissionPercent) / 100).toFixed(2))
    : 0;
  const deliveryCommissionVatAmount = deliveryPlatformId
    ? Number(((deliveryCommissionAmount * deliveryCommissionVatPct) / 100).toFixed(2))
    : 0;

  const tableName = (input.tableName || '').trim();
  const waiterName = (input.waiterName || '').trim();

  database.run(
    `INSERT INTO sales (
      receipt_number, created_at, cashier_name, customer_name, customer_id, invoice_date,
      subtotal, discount_type, discount_value, discount_amount,
      tax_rate, tax_type, tax_amount, total, payment_method,
      amount_tendered, change_due, status, app_screen_mode, employee_name, order_type,
      delivery_platform_id, delivery_platform_name, delivery_order_ref,
      delivery_commission_percent, delivery_commission_amount, delivery_commission_vat_amount,
      table_name, waiter_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      receiptNumber,
      now,
      settings.cashierName,
      customerName,
      customerId,
      invoiceDate,
      subtotal,
      input.discountType,
      discountValue,
      discountAmount,
      saleTaxRate,
      saleTaxType,
      taxAmount,
      total,
      input.paymentMethod,
      amountTendered,
      changeDue,
      saleStatus,
      appScreenMode,
      (input.employeeName || '').trim(),
      normalizedOrderType,
      deliveryPlatformId,
      deliveryPlatformName,
      deliveryOrderRef,
      deliveryCommissionPercent,
      deliveryCommissionAmount,
      deliveryCommissionVatAmount,
      tableName,
      waiterName,
    ]
  );

  const idRes = database.exec('SELECT last_insert_rowid()');
  const saleId = Number(idRes[0].values[0][0]);
  if (input.runningOrderId && Number.isInteger(input.runningOrderId) && input.runningOrderId > 0) {
    database.run(
      `UPDATE running_orders SET completed_sale_id = ?, status = 'SERVED', updated_at = ? WHERE id = ?`,
      [saleId, now, input.runningOrderId]
    );
  }

  const saleItems: SaleItem[] = [];
  const warrantyBaseDate = invoiceDate || now;
  for (const [itemIndex, item] of resolvedItems.entries()) {
    const taxLine = taxBreakdown.lines[itemIndex];
    const warrantyExpiresAt = item.warrantyDuration
      ? computeWarrantyExpiry(warrantyBaseDate, item.warrantyDuration, item.warrantyUnit)
      : '';
    database.run(
      `INSERT INTO sale_items (
         sale_id, product_id, sku, product_name, quantity, unit_price, line_total, name_ar, description,
         unit_id, unit_name, units_per_base, tax_rate, tax_amount, discount_amount, unit_cost,
         warranty_duration, warranty_unit, warranty_expires_at, warranty_terms, serial_number
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        saleId,
        item.product.id,
        item.product.sku,
        item.product.name,
        item.quantity,
        item.unitPrice,
        item.lineTotal,
        item.product.nameAr ?? '',
        item.description,
        item.unitId,
        item.unitName,
        item.unitsPerBase,
        item.taxRate,
        taxLine.taxAmount,
        taxLine.discountAmount,
        item.unitCost,
        item.warrantyDuration ?? null,
        item.warrantyUnit ?? '',
        warrantyExpiresAt,
        item.warrantyTerms,
        item.serialNumber,
      ]
    );
    const itemIdRes = database.exec('SELECT last_insert_rowid()');
    saleItems.push({
      id: Number(itemIdRes[0].values[0][0]),
      saleId,
      productId: item.product.id,
      sku: item.product.sku,
      productName: item.product.name,
      nameAr: item.product.nameAr,
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: item.lineTotal,
      unitCost: item.unitCost,
      unitId: item.unitId || undefined,
      unitName: item.unitName,
      baseUnit: item.product.unit,
      unitsPerBase: item.unitsPerBase,
      taxRate: item.taxRate,
      taxAmount: taxLine.taxAmount,
      discountAmount: taxLine.discountAmount,
      warrantyDuration: item.warrantyDuration,
      warrantyUnit: item.warrantyUnit,
      warrantyExpiresAt: warrantyExpiresAt || undefined,
      warrantyTerms: item.warrantyTerms || undefined,
      serialNumber: item.serialNumber || undefined,
    });

    if (tracksInventory) {
      database.run('UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?', [
        item.quantity * item.unitsPerBase,
        now,
        item.product.id,
      ]);
    }
  }

  let queuedOfflinePrint = false;
  if (!settings.printerOnline && saleStatus === 'COMPLETED') {
    database.run(
      `INSERT INTO print_queue (sale_id, receipt_number, created_at, total, status)
       VALUES (?, ?, ?, ?, 'QUEUED')`,
      [saleId, receiptNumber, now, total]
    );
    queuedOfflinePrint = true;
  }

  saveDatabase();

  const sale: Sale = {
    id: saleId,
    appScreenMode,
    receiptNumber,
    kotNumber,
    createdAt: now,
    cashierName: settings.cashierName,
    orderType: normalizedOrderType || undefined,
    deliveryPlatformId: deliveryPlatformId || undefined,
    deliveryPlatformName: deliveryPlatformName || undefined,
    deliveryOrderRef: deliveryOrderRef || undefined,
    deliveryCommissionPercent: deliveryCommissionPercent || undefined,
    deliveryCommissionAmount: deliveryCommissionAmount || undefined,
    deliveryCommissionVatAmount: deliveryCommissionVatAmount || undefined,
    tableName: tableName || undefined,
    waiterName: waiterName || undefined,
    customerName,
    customerId,
    invoiceDate,
    subtotal,
    discountType: input.discountType,
    discountValue,
    discountAmount,
    taxType: saleTaxType,
    taxRate: saleTaxRate,
    taxAmount,
    total,
    paymentMethod: input.paymentMethod,
    amountTendered,
    changeDue,
    status: saleStatus,
    items: saleItems,
  };

  return { sale, queuedOfflinePrint };
}

export async function voidSale(saleId: number): Promise<Sale | null> {
  const database = await getDb();
  const sales = await listSales();
  const target = sales.find((s) => s.id === saleId);
  if (!target) return null;
  const currentSettings = await getSettings();
  if (currentSettings.enableZatcaEinvoice === true && target.status !== 'DRAFT') {
    throw new Error('ZATCA E-Invoicing is enabled. Sales invoices cannot be edited.');
  }
  if (target.status === 'VOIDED') return target;
  if (target.returnStatus) throw new Error('Sales with returns cannot be voided.');

  const now = new Date().toISOString();
  database.run("UPDATE sales SET status = 'VOIDED' WHERE id = ?", [saleId]);

  if (target.appScreenMode !== 'flyerp') {
    for (const item of target.items) {
      database.run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [
        item.quantity * (item.unitsPerBase || 1),
        now,
        item.productId,
      ]);
    }
  }

  saveDatabase();
  const updated = await listSales();
  return updated.find((s) => s.id === saleId) || null;
}

export async function listSalesReturnVouchers(): Promise<SalesReturnVoucher[]> {
  const database = await getDb();
  const vouchersRes = database.exec(
    `SELECT id, voucher_number, created_at, cashier_name, payment_method,
            refund_amount, tax_refund_amount, employee_name
     FROM sales_return_vouchers ORDER BY id DESC`
  );
  if (!vouchersRes[0]) return [];

  const itemsRes = database.exec(
    `SELECT r.voucher_id, s.id AS sale_id, s.receipt_number, si.id AS sale_item_id, si.product_name, si.name_ar,
            si.sku, ri.returned_quantity, ri.refund_amount, si.unit_name
     FROM sale_returns r
     JOIN sales s ON s.id = r.sale_id
     JOIN sale_return_items ri ON ri.return_id = r.id
     JOIN sale_items si ON si.id = ri.sale_item_id
     ORDER BY r.id DESC, ri.id ASC`
  );
  const itemsByVoucher = new Map<number, SalesReturnVoucher['items']>();
  const invoicesByVoucher = new Map<number, string[]>();
  for (const row of itemsRes[0]?.values || []) {
    const voucherId = Number(row[0]);
    const receiptNumber = String(row[2]);
    const items = itemsByVoucher.get(voucherId) || [];
    items.push({
      saleId: Number(row[1]),
      receiptNumber,
      saleItemId: Number(row[3]),
      productName: String(row[4]),
      nameAr: row[5] ? String(row[5]) : undefined,
      sku: String(row[6]),
      quantity: Number(row[7]),
      refundAmount: Number(row[8]),
      unitName: row[9] ? String(row[9]) : undefined,
    });
    itemsByVoucher.set(voucherId, items);
    const invoices = invoicesByVoucher.get(voucherId) || [];
    if (!invoices.includes(receiptNumber)) invoices.push(receiptNumber);
    invoicesByVoucher.set(voucherId, invoices);
  }

  return vouchersRes[0].values.map((row) => ({
    id: Number(row[0]),
    voucherNumber: String(row[1]),
    createdAt: String(row[2]),
    cashierName: String(row[3]),
    employeeName: row[7] ? String(row[7]) : undefined,
    paymentMethod: String(row[4]) as PaymentMethod,
    refundAmount: Number(row[5]),
    taxRefundAmount: Number(row[6]),
    sourceInvoices: invoicesByVoucher.get(Number(row[0])) || [],
    items: itemsByVoucher.get(Number(row[0])) || [],
  }));
}

interface ValidatedSalesReturn {
  sale: Sale;
  requestedItems: Array<{ saleItemId: number; quantity: number }>;
  refund: ReturnType<typeof calculateSaleReturnRefund>;
  taxRefundAmount: number;
}

function validateSalesReturnEntries(
  requestedSales: CreateSalesReturnVoucherInput['sales'],
  allSales: Sale[]
): ValidatedSalesReturn[] {
  if (!Array.isArray(requestedSales) || requestedSales.length === 0) {
    throw new Error('Add at least one sales invoice to this return voucher.');
  }

  const selectedSaleIds = new Set<number>();
  const validatedSales: ValidatedSalesReturn[] = [];

  for (const requestedSale of requestedSales) {
    if (!Number.isInteger(requestedSale.saleId) || requestedSale.saleId <= 0) {
      throw new Error('Invalid sales invoice ID.');
    }
    if (selectedSaleIds.has(requestedSale.saleId)) {
      throw new Error('Each sales invoice can only be added once to a return voucher.');
    }
    selectedSaleIds.add(requestedSale.saleId);
    const sale = allSales.find((entry) => entry.id === requestedSale.saleId);
    if (!sale) throw new Error(`Sales invoice #${requestedSale.saleId} was not found.`);
    if (sale.status !== 'COMPLETED') {
      throw new Error(`${sale.receiptNumber} is not a completed sale.`);
    }
    if (!Array.isArray(requestedSale.items) || requestedSale.items.length === 0) {
      throw new Error(`Select at least one item from ${sale.receiptNumber}.`);
    }

    const requestedByItem = new Map<number, number>();
    for (const requested of requestedSale.items) {
      if (
        !Number.isInteger(requested.saleItemId) ||
        requested.saleItemId <= 0 ||
        !Number.isInteger(requested.quantity) ||
        requested.quantity <= 0
      ) {
        throw new Error('Return quantities must be positive whole numbers.');
      }
      if (requestedByItem.has(requested.saleItemId)) {
        throw new Error('Each sale item can only be listed once per return.');
      }

      const item = sale.items.find((saleItem) => saleItem.id === requested.saleItemId);
      if (!item) throw new Error(`A selected item does not belong to ${sale.receiptNumber}.`);
      const remaining = item.quantity - (item.returnedQuantity || 0);
      if (requested.quantity > remaining) {
        throw new Error(`Only ${remaining} of ${item.productName} can still be returned.`);
      }
      requestedByItem.set(requested.saleItemId, requested.quantity);
    }

    const requestedItems = Array.from(requestedByItem, ([saleItemId, quantity]) => ({
      saleItemId,
      quantity,
    }));
    const refund = calculateSaleReturnRefund(sale, requestedItems, sale.returnedTotal || 0);
    const completesSale = sale.items.every((item) => {
      const requestedQuantity = requestedByItem.get(item.id) || 0;
      return (item.returnedQuantity || 0) + requestedQuantity >= item.quantity;
    });
    const remainingTax = Math.max(0, sale.taxAmount - (sale.returnedTaxAmount || 0));
    const hasItemTaxBreakdown = requestedItems.every((requested) =>
      sale.items.find((item) => item.id === requested.saleItemId)?.taxAmount !== undefined
    );
    const estimatedTaxRefund = hasItemTaxBreakdown
      ? Number(requestedItems.reduce((sum, requested) => {
          const item = sale.items.find((entry) => entry.id === requested.saleItemId);
          return sum + (item && item.quantity > 0
            ? (item.taxAmount! * requested.quantity) / item.quantity
            : 0);
        }, 0).toFixed(2))
      : sale.total > 0
        ? Number(((sale.taxAmount * refund.total) / sale.total).toFixed(2))
        : 0;
    const taxRefundAmount = Number(
      Math.min(remainingTax, completesSale ? remainingTax : estimatedTaxRefund).toFixed(2)
    );
    validatedSales.push({ sale, requestedItems, refund, taxRefundAmount });
  }

  return validatedSales;
}

export async function createSalesReturnVoucher(
  input: CreateSalesReturnVoucherInput
): Promise<{ voucher: SalesReturnVoucher; sales: Sale[] } | null> {
  if (!input || typeof input !== 'object') throw new Error('Return details are required.');
  if (typeof input.cashierName !== 'string' || !input.cashierName.trim()) {
    throw new Error('Cashier name is required.');
  }
  const settings = await getSettings();
  const allowedPaymentMethods = settings.paymentMethods || ['Cash', 'Card', 'Split'];
  if (!allowedPaymentMethods.includes(input.paymentMethod)) {
    throw new Error('Invalid refund payment method.');
  }

  const database = await getDb();
  const allSales = await listSales();
  const validatedSales = validateSalesReturnEntries(input.sales, allSales);
  const now = new Date().toISOString();
  const totalRefund = Number(
    validatedSales.reduce((sum, entry) => sum + entry.refund.total, 0).toFixed(2)
  );
  const totalTaxRefund = Number(
    validatedSales.reduce((sum, entry) => sum + entry.taxRefundAmount, 0).toFixed(2)
  );
  const year = new Date(now).getFullYear();
  const voucherPrefix = 'SR-';
  let voucherNumber = '';

  database.run('BEGIN');
  try {
    database.run(
      `INSERT INTO sales_return_vouchers
         (voucher_number, created_at, cashier_name, payment_method, refund_amount, tax_refund_amount, employee_name)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [`${voucherPrefix}${year}-${Date.now()}`, now, input.cashierName.trim(), input.paymentMethod, totalRefund, totalTaxRefund, (input.employeeName || '').trim()]
    );
    const voucherId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
    voucherNumber = allocateNextVoucherNumber(
      database,
      'salesReturn',
      (candidate) => {
        const existing = database.exec(
          'SELECT 1 FROM sales_return_vouchers WHERE id <> ? AND voucher_number = ? LIMIT 1',
          [voucherId, candidate]
        );
        return Boolean(existing[0]?.values.length);
      },
      year
    );
    database.run('UPDATE sales_return_vouchers SET voucher_number = ? WHERE id = ?', [
      voucherNumber,
      voucherId,
    ]);

    for (const entry of validatedSales) {
      database.run(
        `INSERT INTO sale_returns
           (sale_id, voucher_id, created_at, cashier_name, refund_amount, tax_refund_amount, payment_method)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.sale.id,
          voucherId,
          now,
          input.cashierName.trim(),
          entry.refund.total,
          entry.taxRefundAmount,
          input.paymentMethod,
        ]
      );
      const returnId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
      const allocationByItem = new Map(
        entry.refund.allocations.map((allocation) => [allocation.saleItemId, allocation])
      );

      for (const requested of entry.requestedItems) {
        const item = entry.sale.items.find((saleItem) => saleItem.id === requested.saleItemId);
        const allocation = allocationByItem.get(requested.saleItemId);
        if (!item || !allocation) throw new Error('Could not calculate the item refund.');

        database.run(
          `INSERT INTO sale_return_items
             (return_id, sale_item_id, product_id, returned_quantity, refund_amount)
           VALUES (?, ?, ?, ?, ?)`,
          [returnId, item.id, item.productId, requested.quantity, allocation.refundAmount]
        );
        if (entry.sale.appScreenMode !== 'flyerp') {
          database.run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [
            requested.quantity * (item.unitsPerBase || 1),
            now,
            item.productId,
          ]);
        }
      }
    }
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }

  saveDatabase();
  const voucher = (await listSalesReturnVouchers()).find((entry) => entry.voucherNumber === voucherNumber);
  if (!voucher) throw new Error('Return voucher was saved, but could not be loaded.');
  const updatedSales = await listSales();
  return { voucher, sales: updatedSales };
}

export async function updateSalesReturnVoucher(
  voucherId: number,
  input: Pick<CreateSalesReturnVoucherInput, 'paymentMethod' | 'sales'>
): Promise<{ voucher: SalesReturnVoucher; sales: Sale[] } | null> {
  if (!Number.isInteger(voucherId) || voucherId <= 0) {
    throw new Error('Invalid return voucher ID.');
  }
  if (!input) {
    throw new Error('Invalid refund payment method.');
  }
  const currentSettings = await getSettings();
  if (currentSettings.enableZatcaEinvoice === true) {
    throw new Error('ZATCA E-Invoicing is enabled. Sales Return vouchers cannot be edited.');
  }
  const allowedPaymentMethods = currentSettings.paymentMethods || ['Cash', 'Card', 'Split'];
  if (!allowedPaymentMethods.includes(input.paymentMethod)) {
    throw new Error('Invalid refund payment method.');
  }

  const database = await getDb();
  const existingVoucher = (await listSalesReturnVouchers()).find((voucher) => voucher.id === voucherId);
  if (!existingVoucher) return null;

  const returnRows = database.exec(
    `SELECT sale_id, refund_amount, tax_refund_amount
     FROM sale_returns WHERE voucher_id = ?`,
    [voucherId]
  )[0]?.values || [];
  const refundBySale = new Map<number, number>();
  const taxRefundBySale = new Map<number, number>();
  for (const row of returnRows) {
    const saleId = Number(row[0]);
    refundBySale.set(saleId, (refundBySale.get(saleId) || 0) + Number(row[1]));
    taxRefundBySale.set(saleId, (taxRefundBySale.get(saleId) || 0) + Number(row[2]));
  }

  const quantitiesByItem = new Map<number, number>();
  for (const item of existingVoucher.items) {
    quantitiesByItem.set(
      item.saleItemId,
      (quantitiesByItem.get(item.saleItemId) || 0) + item.quantity
    );
  }

  const allSales = await listSales();
  const salesWithoutVoucher = allSales.map((sale) => ({
    ...sale,
    returnedTotal: Math.max(0, (sale.returnedTotal || 0) - (refundBySale.get(sale.id) || 0)),
    returnedTaxAmount: Math.max(
      0,
      (sale.returnedTaxAmount || 0) - (taxRefundBySale.get(sale.id) || 0)
    ),
    items: sale.items.map((item) => ({
      ...item,
      returnedQuantity: Math.max(
        0,
        (item.returnedQuantity || 0) - (quantitiesByItem.get(item.id) || 0)
      ),
    })),
  }));
  const validatedSales = validateSalesReturnEntries(input.sales, salesWithoutVoucher);

  const saleItemsById = new Map(
    allSales.flatMap((sale) => sale.items.map((item) => [item.id, item] as const))
  );
  const stockChanges = new Map<number, number>();
  const previousStockRows = database.exec(
    `SELECT ri.product_id, SUM(ri.returned_quantity * si.units_per_base)
     FROM sale_return_items ri
     JOIN sale_items si ON si.id = ri.sale_item_id
     JOIN sale_returns sr ON sr.id = ri.return_id
     JOIN sales s ON s.id = sr.sale_id
     WHERE sr.voucher_id = ? AND s.app_screen_mode != 'flyerp'
     GROUP BY ri.product_id`,
    [voucherId]
  )[0]?.values || [];
  for (const row of previousStockRows) {
    const productId = Number(row[0]);
    stockChanges.set(
      productId,
      (stockChanges.get(productId) || 0) - Number(row[1])
    );
  }
  for (const entry of validatedSales) {
    if (entry.sale.appScreenMode === 'flyerp') continue;
    for (const requested of entry.requestedItems) {
      const saleItem = saleItemsById.get(requested.saleItemId);
      if (!saleItem) throw new Error(`Could not find returned item ${requested.saleItemId}.`);
      stockChanges.set(
        saleItem.productId,
        (stockChanges.get(saleItem.productId) || 0) +
          requested.quantity * (saleItem.unitsPerBase || 1)
      );
    }
  }

  const now = new Date().toISOString();
  for (const [productId, delta] of stockChanges) {
    if (delta === 0) continue;
    const productRes = database.exec('SELECT stock FROM products WHERE id = ?', [productId]);
    const stock = productRes[0]?.values[0] ? Number(productRes[0].values[0][0]) : null;
    if (stock === null) throw new Error('A returned product no longer exists.');
    if (delta < 0 && stock + delta < 0) {
      throw new Error('Cannot reduce this return because some returned stock is no longer available.');
    }
  }

  const totalRefund = Number(
    validatedSales.reduce((sum, entry) => sum + entry.refund.total, 0).toFixed(2)
  );
  const totalTaxRefund = Number(
    validatedSales.reduce((sum, entry) => sum + entry.taxRefundAmount, 0).toFixed(2)
  );

  database.run('BEGIN');
  try {
    database.run(
      'DELETE FROM sale_return_items WHERE return_id IN (SELECT id FROM sale_returns WHERE voucher_id = ?)',
      [voucherId]
    );
    database.run('DELETE FROM sale_returns WHERE voucher_id = ?', [voucherId]);

    for (const entry of validatedSales) {
      database.run(
        `INSERT INTO sale_returns
           (sale_id, voucher_id, created_at, cashier_name, refund_amount, tax_refund_amount, payment_method)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.sale.id,
          voucherId,
          existingVoucher.createdAt,
          existingVoucher.cashierName,
          entry.refund.total,
          entry.taxRefundAmount,
          input.paymentMethod,
        ]
      );
      const returnId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
      const allocationByItem = new Map(
        entry.refund.allocations.map((allocation) => [allocation.saleItemId, allocation])
      );
      for (const requested of entry.requestedItems) {
        const saleItem = entry.sale.items.find((item) => item.id === requested.saleItemId);
        const allocation = allocationByItem.get(requested.saleItemId);
        if (!saleItem || !allocation) throw new Error('Could not calculate the item refund.');
        database.run(
          `INSERT INTO sale_return_items
             (return_id, sale_item_id, product_id, returned_quantity, refund_amount)
           VALUES (?, ?, ?, ?, ?)`,
          [
            returnId,
            saleItem.id,
            saleItem.productId,
            requested.quantity,
            allocation.refundAmount,
          ]
        );
      }
    }

    for (const [productId, delta] of stockChanges) {
      if (delta !== 0) {
        database.run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [
          delta,
          now,
          productId,
        ]);
      }
    }
    database.run(
      `UPDATE sales_return_vouchers
       SET payment_method = ?, refund_amount = ?, tax_refund_amount = ?
       WHERE id = ?`,
      [input.paymentMethod, totalRefund, totalTaxRefund, voucherId]
    );
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }

  saveDatabase();
  const voucher = (await listSalesReturnVouchers()).find((entry) => entry.id === voucherId);
  if (!voucher) throw new Error('Return voucher was updated, but could not be loaded.');
  return { voucher, sales: await listSales() };
}

export async function deleteSalesReturnVoucher(voucherId: number): Promise<boolean> {
  if (!Number.isInteger(voucherId) || voucherId <= 0) {
    throw new Error('Invalid return voucher ID.');
  }

  const currentSettings = await getSettings();
  if (currentSettings.enableZatcaEinvoice === true) {
    throw new Error('ZATCA E-Invoicing is enabled. Sales Return vouchers cannot be deleted.');
  }

  const database = await getDb();
  const voucherRes = database.exec('SELECT id, voucher_number, created_at FROM sales_return_vouchers WHERE id = ?', [voucherId]);
  const voucherRow = voucherRes[0]?.values[0];
  if (!voucherRow) return false;
  const deletedVoucherNumber = String(voucherRow[1] || '');
  const deletedVoucherYear = voucherRow[2] ? new Date(String(voucherRow[2])).getFullYear() : new Date().getFullYear();

  const returnedItems = database.exec(
    `SELECT ri.product_id, SUM(ri.returned_quantity * si.units_per_base)
     FROM sale_return_items ri
     JOIN sale_items si ON si.id = ri.sale_item_id
     JOIN sale_returns sr ON sr.id = ri.return_id
     JOIN sales s ON s.id = sr.sale_id
     WHERE sr.voucher_id = ? AND s.app_screen_mode != 'flyerp'
     GROUP BY ri.product_id`,
    [voucherId]
  )[0]?.values || [];
  const now = new Date().toISOString();

  database.run('BEGIN');
  try {
    for (const row of returnedItems) {
      const productId = Number(row[0]);
      const quantity = Number(row[1]);
      const productRes = database.exec('SELECT stock FROM products WHERE id = ?', [productId]);
      const stock = productRes[0]?.values[0] ? Number(productRes[0].values[0][0]) : null;
      if (stock === null) throw new Error('A returned product no longer exists.');
      if (stock < quantity) {
        throw new Error('Cannot delete this return because some returned stock is no longer available.');
      }
      database.run('UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?', [
        quantity,
        now,
        productId,
      ]);
    }
    database.run(
      'DELETE FROM sale_return_items WHERE return_id IN (SELECT id FROM sale_returns WHERE voucher_id = ?)',
      [voucherId]
    );
    database.run('DELETE FROM sale_returns WHERE voucher_id = ?', [voucherId]);
    database.run('DELETE FROM sales_return_vouchers WHERE id = ?', [voucherId]);
    rollbackLastVoucherNumberIfMatched(database, 'salesReturn', deletedVoucherNumber, deletedVoucherYear);
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }

  saveDatabase();
  return true;
}

export async function createSaleReturn(
  saleId: number,
  input: CreateSaleReturnInput
): Promise<{ sale: Sale; refundAmount: number } | null> {
  if (!Number.isInteger(saleId) || saleId <= 0) throw new Error('Invalid sale ID.');
  const result = await createSalesReturnVoucher({
    cashierName: input.cashierName,
    paymentMethod: input.paymentMethod,
    sales: [{ saleId, items: input.items }],
  });
  if (!result) return null;
  const sale = result.sales.find((entry) => entry.id === saleId);
  if (!sale) throw new Error('Return was saved, but the updated sale could not be loaded.');
  return { sale, refundAmount: result.voucher.refundAmount };
}

function isValidCashbookDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function normalizeCashbookSettlementType(
  raw: unknown,
  allocationsCount: number
): CashbookSettlementType {
  if (raw === 'ADVANCE') return 'ADVANCE';
  if (raw === 'AGAINST_REF') return 'AGAINST_REF';
  if (raw === 'ON_ACCOUNT') return allocationsCount > 0 ? 'AGAINST_REF' : 'ON_ACCOUNT';
  return allocationsCount > 0 ? 'AGAINST_REF' : 'ON_ACCOUNT';
}

function getCashbookAllocationsByEntry(
  database: Database
): Map<number, CashbookBillAllocation[]> {
  const res = database.exec(
    `SELECT id, cashbook_entry_id, voucher_type, voucher_id, voucher_number, allocated_amount, created_at
     FROM cashbook_bill_allocations ORDER BY id ASC`
  );
  const map = new Map<number, CashbookBillAllocation[]>();
  for (const row of res[0]?.values || []) {
    const entryId = Number(row[1]);
    const list = map.get(entryId) || [];
    list.push({
      id: Number(row[0]),
      cashbookEntryId: entryId,
      voucherType: String(row[2]) === 'PURCHASE' ? 'PURCHASE' : 'SALE',
      voucherId: Number(row[3]),
      voucherNumber: String(row[4] || ''),
      allocatedAmount: Number(row[5]),
      createdAt: String(row[6]),
    });
    map.set(entryId, list);
  }
  return map;
}

function validateAndReplaceCashbookAllocations(
  database: Database,
  entryId: number,
  direction: 'IN' | 'OUT',
  entryAmount: number,
  rawAllocations: CashbookBillAllocationInput[] | undefined,
  createdAt: string
): CashbookBillAllocation[] {
  const expectedType: 'SALE' | 'PURCHASE' = direction === 'IN' ? 'SALE' : 'PURCHASE';
  const cleaned = (Array.isArray(rawAllocations) ? rawAllocations : [])
    .map((item) => ({
      voucherType: item.voucherType === 'PURCHASE' ? ('PURCHASE' as const) : ('SALE' as const),
      voucherId: Number(item.voucherId),
      voucherNumber: String(item.voucherNumber || '').trim(),
      allocatedAmount: Number(Number(item.allocatedAmount || 0).toFixed(2)),
    }))
    .filter((item) => Number.isInteger(item.voucherId) && item.voucherId > 0 && item.allocatedAmount > 0);

  // Merge duplicates for the same voucherId
  const merged = new Map<string, typeof cleaned[number]>();
  for (const item of cleaned) {
    if (item.voucherType !== expectedType) {
      throw new Error(
        direction === 'IN'
          ? 'Receipt entries can only be allocated against Sales Invoices.'
          : 'Payment entries can only be allocated against Purchase Invoices.'
      );
    }
    const key = `${item.voucherType}:${item.voucherId}`;
    const prev = merged.get(key);
    if (prev) {
      prev.allocatedAmount = Number((prev.allocatedAmount + item.allocatedAmount).toFixed(2));
    } else {
      merged.set(key, { ...item });
    }
  }

  const finalItems = Array.from(merged.values());
  const totalAllocated = finalItems.reduce((sum, item) => sum + item.allocatedAmount, 0);
  if (totalAllocated > entryAmount + 0.01) {
    throw new Error(
      `Total allocated amount (${totalAllocated.toFixed(2)}) cannot exceed voucher amount (${entryAmount.toFixed(2)}).`
    );
  }

  database.run('DELETE FROM cashbook_bill_allocations WHERE cashbook_entry_id = ?', [entryId]);

  const saved: CashbookBillAllocation[] = [];
  for (const item of finalItems) {
    database.run(
      `INSERT INTO cashbook_bill_allocations
         (cashbook_entry_id, voucher_type, voucher_id, voucher_number, allocated_amount, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        entryId,
        item.voucherType,
        item.voucherId,
        item.voucherNumber,
        item.allocatedAmount,
        createdAt,
      ]
    );
    const allocId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
    saved.push({
      id: allocId,
      cashbookEntryId: entryId,
      voucherType: item.voucherType,
      voucherId: item.voucherId,
      voucherNumber: item.voucherNumber,
      allocatedAmount: item.allocatedAmount,
      createdAt,
    });
  }
  return saved;
}

export async function getCashbookData(): Promise<{
  entries: CashbookEntry[];
  openingBalance: CashbookOpeningBalance | null;
}> {
  const database = await getDb();
  const entriesRes = database.exec(
    `SELECT id, entry_date, direction, category, payment_type, account_name, description, amount, reference, created_by, created_at, employee_name, settlement_type
     FROM cashbook_entries ORDER BY entry_date DESC, id DESC`
  );
  const openingRes = database.exec(
    'SELECT entry_date, amount FROM cashbook_opening_balance WHERE id = 1'
  );
  const allocationsByEntry = getCashbookAllocationsByEntry(database);
  return {
    entries: (entriesRes[0]?.values || []).map((row) => {
      const id = Number(row[0]);
      const allocations = allocationsByEntry.get(id) || [];
      return {
        id,
        entryDate: String(row[1]),
        direction: String(row[2]) as 'IN' | 'OUT',
        category: String(row[3]),
        paymentType: row[4] ? (String(row[4]).toUpperCase() as 'CASH' | 'BANK') : undefined,
        accountName: row[5] ? String(row[5]) : undefined,
        description: String(row[6]),
        amount: Number(row[7]),
        reference: String(row[8]),
        createdBy: String(row[9]),
        createdAt: String(row[10]),
        employeeName: row[11] ? String(row[11]) : undefined,
        settlementType: normalizeCashbookSettlementType(row[12], allocations.length),
        allocations,
      };
    }),
    openingBalance: openingRes[0]?.values[0]
      ? {
          entryDate: String(openingRes[0].values[0][0]),
          amount: Number(openingRes[0].values[0][1]),
        }
      : null,
  };
}

function validateCashbookEntryInput(input: CreateCashbookEntryInput): number {
  if (!input || !isValidCashbookDate(input.entryDate)) {
    throw new Error('A valid cashbook entry date is required.');
  }
  if (input.direction !== 'IN' && input.direction !== 'OUT') {
    throw new Error('Cashbook entry direction must be IN or OUT.');
  }
  if (typeof input.category !== 'string' || !input.category.trim()) {
    throw new Error('Cashbook category is required.');
  }
  if (typeof input.description !== 'string') {
    throw new Error('Cashbook description must be text.');
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Cashbook amount must be greater than zero.');
  }
  const amount = Number(input.amount.toFixed(2));
  if (amount <= 0) {
    throw new Error('Cashbook amount must be at least 0.01.');
  }
  if (input.reference !== undefined && typeof input.reference !== 'string') {
    throw new Error('Cashbook reference must be text.');
  }
  if (typeof input.createdBy !== 'string' || !input.createdBy.trim()) {
    throw new Error('Cashbook user is required.');
  }
  return amount;
}

export async function createCashbookEntry(
  input: CreateCashbookEntryInput
): Promise<CashbookEntry> {
  const amount = validateCashbookEntryInput(input);
  const database = await getDb();
  const createdAt = new Date().toISOString();
  let reference = (input.reference || '').trim();
  if (!reference) {
    const voucherType: VoucherNumberType = input.direction === 'IN' ? 'cashbookReceipt' : 'cashbookPayment';
    reference = allocateNextVoucherNumber(
      database,
      voucherType,
      (candidate) => {
        const existing = database.exec(
          'SELECT 1 FROM cashbook_entries WHERE direction = ? AND reference = ? LIMIT 1',
          [input.direction, candidate]
        );
        return Boolean(existing[0]?.values.length);
      },
      new Date(createdAt).getFullYear()
    );
  }
  const settlementType = normalizeCashbookSettlementType(
    input.settlementType,
    Array.isArray(input.allocations) ? input.allocations.length : 0
  );
  database.run(
    `INSERT INTO cashbook_entries
       (entry_date, direction, category, payment_type, account_name, description, amount, reference, created_by, created_at, employee_name, settlement_type)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.entryDate,
      input.direction,
      input.category.trim(),
      input.paymentType || null,
      input.accountName || null,
      input.description.trim(),
      amount,
      reference,
      input.createdBy.trim(),
      createdAt,
      (input.employeeName || '').trim(),
      settlementType,
    ]
  );
  const id = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  const allocations = validateAndReplaceCashbookAllocations(
    database,
    id,
    input.direction,
    amount,
    input.allocations,
    createdAt
  );
  saveDatabase();
  return {
    id,
    entryDate: input.entryDate,
    direction: input.direction,
    category: input.category.trim(),
    paymentType: input.paymentType,
    accountName: input.accountName,
    description: input.description.trim(),
    amount,
    reference,
    employeeName: (input.employeeName || '').trim() || undefined,
    settlementType,
    allocations,
    createdBy: input.createdBy.trim(),
    createdAt,
  };
}

export async function updateCashbookEntry(
  entryId: number,
  input: Omit<CreateCashbookEntryInput, 'createdBy'>
): Promise<CashbookEntry | null> {
  if (!Number.isInteger(entryId) || entryId <= 0) {
    throw new Error('Invalid cashbook entry ID.');
  }
  const data = await getCashbookData();
  const existing = data.entries.find((entry) => entry.id === entryId);
  if (!existing) return null;

  const amount = validateCashbookEntryInput({
    ...input,
    createdBy: existing.createdBy,
  });
  const nextAllocationsInput =
    input.allocations !== undefined
      ? input.allocations
      : (existing.allocations || []).map((a) => ({
          voucherType: a.voucherType,
          voucherId: a.voucherId,
          voucherNumber: a.voucherNumber,
          allocatedAmount: a.allocatedAmount,
        }));
  const settlementType = normalizeCashbookSettlementType(
    input.settlementType ?? existing.settlementType,
    nextAllocationsInput.length
  );
  const database = await getDb();
  database.run(
    `UPDATE cashbook_entries
     SET entry_date = ?, direction = ?, category = ?, payment_type = ?, account_name = ?,
         description = ?, amount = ?, reference = ?, settlement_type = ?
     WHERE id = ?`,
    [
      input.entryDate,
      input.direction,
      input.category.trim(),
      input.paymentType || null,
      input.accountName || null,
      input.description.trim(),
      amount,
      (input.reference || '').trim(),
      settlementType,
      entryId,
    ]
  );
  const allocations = validateAndReplaceCashbookAllocations(
    database,
    entryId,
    input.direction,
    amount,
    nextAllocationsInput,
    new Date().toISOString()
  );
  saveDatabase();
  return {
    ...existing,
    ...input,
    category: input.category.trim(),
    description: input.description.trim(),
    amount,
    reference: (input.reference || '').trim(),
    settlementType,
    allocations,
  };
}

export async function adjustCashbookEntryAllocations(
  entryId: number,
  allocationsInput: CashbookBillAllocationInput[]
): Promise<CashbookEntry | null> {
  if (!Number.isInteger(entryId) || entryId <= 0) {
    throw new Error('Invalid cashbook entry ID.');
  }
  const data = await getCashbookData();
  const existing = data.entries.find((entry) => entry.id === entryId);
  if (!existing) return null;

  const database = await getDb();
  const allocations = validateAndReplaceCashbookAllocations(
    database,
    entryId,
    existing.direction,
    existing.amount,
    allocationsInput,
    new Date().toISOString()
  );
  saveDatabase();
  return {
    ...existing,
    allocations,
  };
}

export async function deleteCashbookEntry(entryId: number): Promise<boolean> {
  if (!Number.isInteger(entryId) || entryId <= 0) {
    throw new Error('Invalid cashbook entry ID.');
  }
  const database = await getDb();
  const existing = database.exec(
    'SELECT id, created_by, created_at, direction, reference FROM cashbook_entries WHERE id = ?',
    [entryId]
  );
  const row = existing[0]?.values[0];
  if (!row) return false;
  const createdBy = String(row[1] || '');
  const createdAt = String(row[2] || '');
  const direction = String(row[3] || '');
  const deletedReference = String(row[4] || '');

  // If this cashbook entry came from a Terminal Settlement credit, revert the settlement back to PENDING
  // and remove all linked statement & cashbook entries from that credit batch.
  let settlementRow = database.exec(
    'SELECT id, cashbook_entry_id, statement_entry_id FROM pos_terminal_settlements WHERE cashbook_entry_id = ?',
    [entryId]
  )[0]?.values[0];
  if (!settlementRow && createdBy === 'Terminal Settlement' && createdAt) {
    settlementRow = database.exec(
      `SELECT p.id, p.cashbook_entry_id, p.statement_entry_id
       FROM pos_terminal_settlements p
       JOIN cashbook_entries c ON c.id = p.cashbook_entry_id
       WHERE c.created_at = ? AND c.created_by = 'Terminal Settlement'`,
      [createdAt]
    )[0]?.values[0];
  }

  if (settlementRow) {
    const settlementId = Number(settlementRow[0]);
    const mainCashbookId = settlementRow[1] ? Number(settlementRow[1]) : null;
    const mainStatementId = settlementRow[2] ? Number(settlementRow[2]) : null;
    const batchCreatedAt =
      (mainCashbookId
        ? String(
            database.exec('SELECT created_at FROM cashbook_entries WHERE id = ?', [mainCashbookId])[0]
              ?.values[0]?.[0] || createdAt
          )
        : createdAt) || '';

    database.run(
      `UPDATE pos_terminal_settlements
       SET status = 'PENDING', credited_date = NULL, cashbook_entry_id = NULL, statement_entry_id = NULL
       WHERE id = ?`,
      [settlementId]
    );
    if (mainStatementId) {
      database.run('DELETE FROM bank_statement_entries WHERE id = ?', [mainStatementId]);
    }
    if (batchCreatedAt) {
      database.run(
        `DELETE FROM bank_statement_entries
         WHERE matched_cashbook_entry_id IN (
           SELECT id FROM cashbook_entries WHERE created_at = ? AND created_by = 'Terminal Settlement'
         )`,
        [batchCreatedAt]
      );
      database.run(
        `DELETE FROM cashbook_entries WHERE created_at = ? AND created_by = 'Terminal Settlement'`,
        [batchCreatedAt]
      );
    }
  }

  database.run('DELETE FROM cashbook_bill_allocations WHERE cashbook_entry_id = ?', [entryId]);
  database.run('DELETE FROM bank_statement_entries WHERE matched_cashbook_entry_id = ?', [entryId]);
  database.run('DELETE FROM cashbook_entries WHERE id = ?', [entryId]);
  if (deletedReference && (direction === 'IN' || direction === 'OUT')) {
    rollbackLastVoucherNumberIfMatched(
      database,
      direction === 'IN' ? 'cashbookReceipt' : 'cashbookPayment',
      deletedReference,
      createdAt ? new Date(createdAt).getFullYear() : new Date().getFullYear()
    );
  }
  saveDatabase();
  return true;
}

export async function setCashbookOpeningBalance(
  openingBalance: CashbookOpeningBalance
): Promise<CashbookOpeningBalance> {
  if (!openingBalance || !isValidCashbookDate(openingBalance.entryDate)) {
    throw new Error('A valid opening balance date is required.');
  }
  if (!Number.isFinite(openingBalance.amount) || openingBalance.amount < 0) {
    throw new Error('Opening balance cannot be negative.');
  }

  const database = await getDb();
  const amount = Number(openingBalance.amount.toFixed(2));
  database.run(
    `INSERT INTO cashbook_opening_balance (id, entry_date, amount)
     VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET entry_date = excluded.entry_date, amount = excluded.amount`,
    [openingBalance.entryDate, amount]
  );
  saveDatabase();
  return { entryDate: openingBalance.entryDate, amount };
}

function mapBankAccount(row: unknown[]): BankAccount {
  return {
    id: Number(row[0]),
    name: String(row[1]),
    bankName: String(row[2] || ''),
    accountNumber: String(row[3] || ''),
    createdAt: String(row[4]),
  };
}

function validateBankAccountInput(input: CreateBankAccountInput): CreateBankAccountInput {
  if (!input || typeof input.name !== 'string' || !input.name.trim()) {
    throw new Error('A bank account name is required.');
  }
  if (typeof input.bankName !== 'string' || typeof input.accountNumber !== 'string') {
    throw new Error('Bank name and account number must be text.');
  }
  return {
    name: input.name.trim(),
    bankName: input.bankName.trim(),
    accountNumber: input.accountNumber.trim(),
  };
}

export async function listBankAccounts(): Promise<BankAccount[]> {
  const database = await getDb();
  const result = database.exec(
    `SELECT id, name, bank_name, account_number, created_at
     FROM bank_accounts ORDER BY name COLLATE NOCASE, id`
  );
  return (result[0]?.values || []).map(mapBankAccount);
}

export async function createBankAccount(input: CreateBankAccountInput): Promise<BankAccount> {
  const account = validateBankAccountInput(input);
  const database = await getDb();
  const createdAt = new Date().toISOString();
  database.run(
    `INSERT INTO bank_accounts (name, bank_name, account_number, created_at)
     VALUES (?, ?, ?, ?)`,
    [account.name, account.bankName, account.accountNumber, createdAt]
  );
  const id = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  saveDatabase();
  return { id, ...account, createdAt };
}

export async function updateBankAccount(
  accountId: number,
  input: CreateBankAccountInput
): Promise<BankAccount | null> {
  if (!Number.isInteger(accountId) || accountId <= 0) {
    throw new Error('Invalid bank account ID.');
  }
  const account = validateBankAccountInput(input);
  const database = await getDb();
  const existingResult = database.exec(
    'SELECT id, name, bank_name, account_number, created_at FROM bank_accounts WHERE id = ?',
    [accountId]
  );
  const existingRow = existingResult[0]?.values[0];
  if (!existingRow) return null;
  const existingName = String(existingRow[1]);
  database.run(
    `UPDATE bank_accounts SET name = ?, bank_name = ?, account_number = ? WHERE id = ?`,
    [account.name, account.bankName, account.accountNumber, accountId]
  );
  if (existingName !== account.name) {
    database.run(
      `UPDATE cashbook_entries SET account_name = ?
       WHERE payment_type = 'BANK' AND account_name = ?`,
      [account.name, existingName]
    );
  }
  saveDatabase();
  return {
    id: accountId,
    ...account,
    createdAt: String(existingRow[4]),
  };
}

export async function deleteBankAccount(accountId: number): Promise<boolean> {
  if (!Number.isInteger(accountId) || accountId <= 0) {
    throw new Error('Invalid bank account ID.');
  }
  const database = await getDb();
  const accountResult = database.exec(
    'SELECT name FROM bank_accounts WHERE id = ?',
    [accountId]
  );
  const accountName = accountResult[0]?.values[0]?.[0];
  if (accountName === undefined) return false;
  const hasStatementEntries = database.exec(
    'SELECT id FROM bank_statement_entries WHERE bank_account_id = ? LIMIT 1',
    [accountId]
  )[0]?.values.length;
  const hasCashbookEntries = database.exec(
    `SELECT id FROM cashbook_entries
     WHERE payment_type = 'BANK' AND LOWER(TRIM(COALESCE(account_name, category))) = LOWER(TRIM(?))
     LIMIT 1`,
    [String(accountName)]
  )[0]?.values.length;
  if (hasStatementEntries || hasCashbookEntries) {
    throw new Error('This bank account has transactions and cannot be deleted.');
  }
  database.run('UPDATE bank_terminals SET bank_account_id = NULL WHERE bank_account_id = ?', [accountId]);
  database.run('DELETE FROM bank_accounts WHERE id = ?', [accountId]);
  saveDatabase();
  return true;
}

function mapTerminalSettlement(row: unknown[]): TerminalSettlement {
  return {
    id: Number(row[0]),
    settlementDate: String(row[1]),
    terminalId: row[2] === null || row[2] === undefined ? null : Number(row[2]),
    terminalName: String(row[3] || ''),
    bankAccountId: row[4] === null || row[4] === undefined ? null : Number(row[4]),
    bankAccountName: String(row[5] || ''),
    madaAmount: Number(row[6] || 0),
    visaAmount: Number(row[7] || 0),
    mastercardAmount: Number(row[8] || 0),
    otherAmount: Number(row[9] || 0),
    grossAmount: Number(row[10] || 0),
    feeAmount: Number(row[11] || 0),
    netAmount: Number(row[12] || 0),
    reference: String(row[13] || ''),
    notes: String(row[14] || ''),
    status: String(row[15]) === 'CREDITED' ? 'CREDITED' : 'PENDING',
    creditedDate: row[16] === null || row[16] === undefined ? null : String(row[16]),
    cashbookEntryId: row[17] === null || row[17] === undefined ? null : Number(row[17]),
    statementEntryId: row[18] === null || row[18] === undefined ? null : Number(row[18]),
    createdAt: String(row[19]),
  };
}

export async function listTerminalSettlements(): Promise<TerminalSettlement[]> {
  const database = await getDb();
  const result = database.exec(
    `SELECT id, settlement_date, terminal_id, terminal_name, bank_account_id, bank_account_name,
            mada_amount, visa_amount, mastercard_amount, other_amount, gross_amount, fee_amount,
            net_amount, reference, notes, status, credited_date, cashbook_entry_id, statement_entry_id, created_at
     FROM pos_terminal_settlements
     ORDER BY settlement_date DESC, id DESC`
  );
  return (result[0]?.values || []).map(mapTerminalSettlement);
}

export async function createTerminalSettlement(
  input: CreateTerminalSettlementInput
): Promise<TerminalSettlement> {
  if (!input || !isValidCashbookDate(input.settlementDate)) {
    throw new Error('A valid settlement date is required.');
  }
  const madaAmount = Math.max(0, Number(Number(input.madaAmount || 0).toFixed(2)));
  const visaAmount = Math.max(0, Number(Number(input.visaAmount || 0).toFixed(2)));
  const mastercardAmount = Math.max(0, Number(Number(input.mastercardAmount || 0).toFixed(2)));
  const otherAmount = Math.max(0, Number(Number(input.otherAmount || 0).toFixed(2)));
  const grossAmount = Number((madaAmount + visaAmount + mastercardAmount + otherAmount).toFixed(2));
  if (!Number.isFinite(grossAmount) || grossAmount <= 0) {
    throw new Error('Total card settlement amount must be greater than zero.');
  }
  const feeAmount = Math.max(0, Number(Number(input.feeAmount || 0).toFixed(2)));
  const netAmount = Number((grossAmount - feeAmount).toFixed(2));
  if (!Number.isFinite(netAmount) || netAmount <= 0) {
    throw new Error('Net amount must be greater than zero after bank charge.');
  }

  const database = await getDb();
  let terminalName = '';
  if (input.terminalId !== null && input.terminalId !== undefined) {
    const tRow = database.exec('SELECT name FROM bank_terminals WHERE id = ?', [Number(input.terminalId)]);
    if (!tRow[0]?.values.length) throw new Error('Selected POS terminal not found.');
    terminalName = String(tRow[0].values[0][0] || '');
  }

  let bankAccountName = '';
  if (input.bankAccountId !== null && input.bankAccountId !== undefined) {
    const bRow = database.exec('SELECT name FROM bank_accounts WHERE id = ?', [Number(input.bankAccountId)]);
    if (!bRow[0]?.values.length) throw new Error('Selected bank account not found.');
    bankAccountName = String(bRow[0].values[0][0] || '');
  }

  const createdAt = new Date().toISOString();
  const reference = String(input.reference || '').trim();
  const notes = String(input.notes || '').trim();

  database.run(
    `INSERT INTO pos_terminal_settlements
       (settlement_date, terminal_id, terminal_name, bank_account_id, bank_account_name,
        mada_amount, visa_amount, mastercard_amount, other_amount, gross_amount, fee_amount,
        net_amount, reference, notes, status, credited_date, cashbook_entry_id, statement_entry_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', NULL, NULL, NULL, ?)`,
    [
      input.settlementDate,
      input.terminalId ?? null,
      terminalName,
      input.bankAccountId ?? null,
      bankAccountName,
      madaAmount,
      visaAmount,
      mastercardAmount,
      otherAmount,
      grossAmount,
      feeAmount,
      netAmount,
      reference,
      notes,
      createdAt,
    ]
  );
  const id = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  saveDatabase();

  if (input.creditImmediately) {
    if (!input.bankAccountId) {
      throw new Error('Select a Bank Account to credit immediately.');
    }
    const credited = await creditTerminalSettlement(id, {
      bankAccountId: input.bankAccountId,
      creditedDate: input.creditedDate && isValidCashbookDate(input.creditedDate)
        ? input.creditedDate
        : input.settlementDate,
    });
    if (credited) return credited;
  }

  const row = database.exec(
    `SELECT id, settlement_date, terminal_id, terminal_name, bank_account_id, bank_account_name,
            mada_amount, visa_amount, mastercard_amount, other_amount, gross_amount, fee_amount,
            net_amount, reference, notes, status, credited_date, cashbook_entry_id, statement_entry_id, created_at
     FROM pos_terminal_settlements WHERE id = ?`,
    [id]
  );
  return mapTerminalSettlement(row[0].values[0]);
}

export async function creditTerminalSettlement(
  settlementId: number,
  options: { bankAccountId?: number; creditedDate?: string; feeAmount?: number; customAmount?: number }
): Promise<TerminalSettlement | null> {
  if (!Number.isInteger(settlementId) || settlementId <= 0) {
    throw new Error('Invalid settlement ID.');
  }
  const database = await getDb();
  const existing = database.exec(
    `SELECT id, settlement_date, terminal_id, terminal_name, bank_account_id, bank_account_name,
            mada_amount, visa_amount, mastercard_amount, other_amount, gross_amount, fee_amount,
            net_amount, reference, notes, status, credited_date, cashbook_entry_id, statement_entry_id, created_at
     FROM pos_terminal_settlements WHERE id = ?`,
    [settlementId]
  );
  const row = existing[0]?.values[0];
  if (!row) return null;
  const current = mapTerminalSettlement(row);
  if (current.status === 'CREDITED') {
    throw new Error('This terminal settlement is already credited to bank.');
  }

  const targetBankAccountId = Number(options.bankAccountId || current.bankAccountId || 0);
  if (!Number.isInteger(targetBankAccountId) || targetBankAccountId <= 0) {
    throw new Error('Please select a target Bank Account before crediting.');
  }
  const bRow = database.exec('SELECT name FROM bank_accounts WHERE id = ?', [targetBankAccountId]);
  if (!bRow[0]?.values.length) throw new Error('Target bank account not found.');
  const bankAccountName = String(bRow[0].values[0][0]);

  const creditedDate =
    options.creditedDate && isValidCashbookDate(options.creditedDate)
      ? options.creditedDate
      : current.settlementDate;
  const finalFeeAmount =
    options.feeAmount !== undefined && Number.isFinite(Number(options.feeAmount))
      ? Math.max(0, Number(Number(options.feeAmount).toFixed(2)))
      : current.feeAmount;
  const slipGross = Number(
    (current.madaAmount + current.visaAmount + current.mastercardAmount + current.otherAmount).toFixed(2)
  );
  const finalGrossAmount =
    options.customAmount !== undefined &&
    Number.isFinite(Number(options.customAmount)) &&
    Number(options.customAmount) > 0
      ? Number(Number(options.customAmount).toFixed(2))
      : slipGross;
  const finalNetAmount = Number((finalGrossAmount - finalFeeAmount).toFixed(2));
  if (!Number.isFinite(finalNetAmount) || finalNetAmount <= 0) {
    throw new Error('Net amount must be greater than zero after bank charge.');
  }
  const createdAt = new Date().toISOString();
  const descParts = [
    'POS Terminal Settlement',
    current.terminalName ? `(${current.terminalName})` : '',
    `Mada:${current.madaAmount.toFixed(2)} Visa:${current.visaAmount.toFixed(2)} MC:${current.mastercardAmount.toFixed(2)} Other:${current.otherAmount.toFixed(2)}`,
  ].filter(Boolean);
  const description = descParts.join(' · ');

  // 1. Credit (IN) the entered card Amount to Cashbook & Bank Statement
  database.run(
    `INSERT INTO cashbook_entries
       (entry_date, direction, category, payment_type, account_name, description, amount, reference, created_by, created_at)
     VALUES (?, 'IN', 'POS Terminal Settlement', 'BANK', ?, ?, ?, ?, 'Terminal Settlement', ?)`,
    [creditedDate, bankAccountName, description, finalGrossAmount, current.reference, createdAt]
  );
  const cashbookEntryId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);

  database.run(
    `INSERT INTO bank_statement_entries
       (bank_account_id, transaction_date, direction, amount, description, reference, matched_cashbook_entry_id, created_at)
     VALUES (?, ?, 'IN', ?, ?, ?, ?, ?)`,
    [
      targetBankAccountId,
      creditedDate,
      finalGrossAmount,
      description,
      current.reference,
      cashbookEntryId,
      createdAt,
    ]
  );
  const statementEntryId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);

  // 2. Debit (OUT) the Bank Charge from Cashbook & Bank Statement
  if (finalFeeAmount > 0) {
    const feeDesc = `Bank Charge · ${current.terminalName || 'POS Terminal Settlement'}`;
    database.run(
      `INSERT INTO cashbook_entries
         (entry_date, direction, category, payment_type, account_name, description, amount, reference, created_by, created_at)
       VALUES (?, 'OUT', 'Bank Charges', ?, 'Bank Charges', ?, ?, ?, 'Terminal Settlement', ?)`,
      [creditedDate, bankAccountName, feeDesc, finalFeeAmount, current.reference, createdAt]
    );
    const feeCashbookId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);

    database.run(
      `INSERT INTO bank_statement_entries
         (bank_account_id, transaction_date, direction, amount, description, reference, matched_cashbook_entry_id, created_at)
       VALUES (?, ?, 'OUT', ?, ?, ?, ?, ?)`,
      [
        targetBankAccountId,
        creditedDate,
        finalFeeAmount,
        feeDesc,
        current.reference,
        feeCashbookId,
        createdAt,
      ]
    );
  }

  database.run(
    `UPDATE pos_terminal_settlements
     SET bank_account_id = ?, bank_account_name = ?, gross_amount = ?, fee_amount = ?, net_amount = ?, status = 'CREDITED',
         credited_date = ?, cashbook_entry_id = ?, statement_entry_id = ?
     WHERE id = ?`,
    [
      targetBankAccountId,
      bankAccountName,
      finalGrossAmount,
      finalFeeAmount,
      finalNetAmount,
      creditedDate,
      cashbookEntryId,
      statementEntryId,
      settlementId,
    ]
  );
  saveDatabase();

  const updated = database.exec(
    `SELECT id, settlement_date, terminal_id, terminal_name, bank_account_id, bank_account_name,
            mada_amount, visa_amount, mastercard_amount, other_amount, gross_amount, fee_amount,
            net_amount, reference, notes, status, credited_date, cashbook_entry_id, statement_entry_id, created_at
     FROM pos_terminal_settlements WHERE id = ?`,
    [settlementId]
  );
  return mapTerminalSettlement(updated[0].values[0]);
}

export async function createCustomTerminalCredit(input: {
  bankAccountId: number;
  creditedDate: string;
  amount: number;
  feeAmount?: number;
  terminalId?: number | null;
  reference?: string;
  notes?: string;
}): Promise<TerminalSettlement> {
  const amount = Number(Number(input.amount || 0).toFixed(2));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Credited amount must be greater than zero.');
  }
  const feeAmount = Math.max(0, Number(Number(input.feeAmount || 0).toFixed(2)));
  if (amount - feeAmount <= 0) {
    throw new Error('Net amount must be greater than zero after bank charge.');
  }
  const created = await createTerminalSettlement({
    settlementDate: input.creditedDate,
    terminalId: input.terminalId ?? null,
    bankAccountId: input.bankAccountId,
    madaAmount: amount,
    visaAmount: 0,
    mastercardAmount: 0,
    otherAmount: 0,
    feeAmount,
    reference: input.reference || '',
    notes: input.notes || 'Custom terminal transaction',
    creditImmediately: true,
    creditedDate: input.creditedDate,
  });
  return created;
}

export async function deleteTerminalSettlement(settlementId: number): Promise<boolean> {
  if (!Number.isInteger(settlementId) || settlementId <= 0) {
    throw new Error('Invalid settlement ID.');
  }
  const database = await getDb();
  const existing = database.exec(
    'SELECT cashbook_entry_id, statement_entry_id FROM pos_terminal_settlements WHERE id = ?',
    [settlementId]
  );
  const row = existing[0]?.values[0];
  if (!row) return false;
  const cashbookId = row[0] === null || row[0] === undefined ? null : Number(row[0]);
  const statementId = row[1] === null || row[1] === undefined ? null : Number(row[1]);
  const batchCreatedAt = cashbookId
    ? String(
        database.exec('SELECT created_at FROM cashbook_entries WHERE id = ?', [cashbookId])[0]
          ?.values[0]?.[0] || ''
      )
    : '';
  if (statementId) {
    database.run('DELETE FROM bank_statement_entries WHERE id = ?', [statementId]);
  }
  if (batchCreatedAt) {
    database.run(
      `DELETE FROM bank_statement_entries
       WHERE matched_cashbook_entry_id IN (
         SELECT id FROM cashbook_entries WHERE created_at = ? AND created_by = 'Terminal Settlement'
       )`,
      [batchCreatedAt]
    );
    database.run(
      `DELETE FROM cashbook_entries WHERE created_at = ? AND created_by = 'Terminal Settlement'`,
      [batchCreatedAt]
    );
  }
  if (cashbookId) {
    database.run('DELETE FROM bank_statement_entries WHERE matched_cashbook_entry_id = ?', [cashbookId]);
    database.run('DELETE FROM cashbook_entries WHERE id = ?', [cashbookId]);
  }
  database.run('DELETE FROM pos_terminal_settlements WHERE id = ?', [settlementId]);
  saveDatabase();
  return true;
}

const DEFAULT_CHART_ACCOUNTS: Array<{
  code: string;
  name: string;
  nameAr: string;
  accountType: ChartAccountType;
  subType: string;
  normalBalance: 'DEBIT' | 'CREDIT';
  description: string;
  isSystem: number;
}> = [
  { code: '1010', name: 'Cash in Hand', nameAr: 'النقد في الصندوق', accountType: 'ASSET', subType: 'Cash & Bank', normalBalance: 'DEBIT', description: 'Physical cash drawer and petty cash', isSystem: 1 },
  { code: '1020', name: 'Bank Accounts', nameAr: 'الحسابات البنكية', accountType: 'ASSET', subType: 'Cash & Bank', normalBalance: 'DEBIT', description: 'Connected business bank accounts', isSystem: 1 },
  { code: '1100', name: 'Accounts Receivable', nameAr: 'ذمم العملاء المدينة', accountType: 'ASSET', subType: 'Current Asset', normalBalance: 'DEBIT', description: 'Amounts owed by credit customers', isSystem: 1 },
  { code: '1200', name: 'Inventory', nameAr: 'المخزون', accountType: 'ASSET', subType: 'Current Asset', normalBalance: 'DEBIT', description: 'Stock on hand valued at cost', isSystem: 1 },
  { code: '2010', name: 'Accounts Payable', nameAr: 'ذمم الموردين الدائنة', accountType: 'LIABILITY', subType: 'Current Liability', normalBalance: 'CREDIT', description: 'Amounts owed to suppliers/vendors', isSystem: 1 },
  { code: '2100', name: 'VAT / Tax Payable', nameAr: 'ضريبة القيمة المضافة المستحقة', accountType: 'LIABILITY', subType: 'Current Liability', normalBalance: 'CREDIT', description: 'Output VAT less input VAT', isSystem: 1 },
  { code: '3010', name: 'Owner Capital', nameAr: 'رأس المال', accountType: 'EQUITY', subType: 'Equity', normalBalance: 'CREDIT', description: 'Owner equity and opening capital', isSystem: 1 },
  { code: '3020', name: 'Retained Earnings', nameAr: 'الأرباح المبقاة', accountType: 'EQUITY', subType: 'Equity', normalBalance: 'CREDIT', description: 'Accumulated net profit/loss', isSystem: 1 },
  { code: '4010', name: 'Sales Revenue', nameAr: 'إيرادات المبيعات', accountType: 'INCOME', subType: 'Operating Revenue', normalBalance: 'CREDIT', description: 'POS and invoice sales revenue', isSystem: 1 },
  { code: '4020', name: 'Sales Returns', nameAr: 'مرتجعات المبيعات', accountType: 'INCOME', subType: 'Contra Revenue', normalBalance: 'DEBIT', description: 'Customer sales returns and credit notes', isSystem: 1 },
  { code: '5010', name: 'Cost of Goods Sold', nameAr: 'تكلفة البضاعة المباعة', accountType: 'EXPENSE', subType: 'Direct Cost', normalBalance: 'DEBIT', description: 'Direct cost of inventory sold / purchases', isSystem: 1 },
  { code: '6010', name: 'Rent & Utilities', nameAr: 'الإيجار والمرافق', accountType: 'EXPENSE', subType: 'Operating Expense', normalBalance: 'DEBIT', description: 'Store rent, electricity, water, internet', isSystem: 0 },
  { code: '6020', name: 'Salaries & Wages', nameAr: 'الرواتب والأجور', accountType: 'EXPENSE', subType: 'Operating Expense', normalBalance: 'DEBIT', description: 'Staff payroll and allowances', isSystem: 0 },
  { code: '6030', name: 'Bank Charges', nameAr: 'رسوم بنكية', accountType: 'EXPENSE', subType: 'Financial Expense', normalBalance: 'DEBIT', description: 'Bank fees, POS terminal charges, transfer fees', isSystem: 0 },
  { code: '6040', name: 'General & Admin Expenses', nameAr: 'مصاريف إدارية وعمومية', accountType: 'EXPENSE', subType: 'Operating Expense', normalBalance: 'DEBIT', description: 'Office supplies, maintenance, miscellaneous', isSystem: 0 },
];

function mapChartAccount(row: unknown[]): ChartAccount {
  return {
    id: Number(row[0]),
    code: String(row[1]),
    name: String(row[2]),
    nameAr: String(row[3] || ''),
    accountType: String(row[4]) as ChartAccountType,
    subType: String(row[5] || ''),
    parentId: row[6] === null || row[6] === undefined ? null : Number(row[6]),
    normalBalance: String(row[7]) === 'CREDIT' ? 'CREDIT' : 'DEBIT',
    description: String(row[8] || ''),
    isSystem: Number(row[9]) === 1,
    isActive: Number(row[10]) !== 0,
    createdAt: String(row[11]),
  };
}

function validateChartAccountInput(input: CreateChartAccountInput): CreateChartAccountInput {
  const code = String(input?.code || '').trim();
  const name = String(input?.name || '').trim();
  if (!code) throw new Error('Account code is required.');
  if (!name) throw new Error('Account name is required.');
  const validTypes: ChartAccountType[] = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'];
  if (!validTypes.includes(input.accountType)) {
    throw new Error('Invalid account type.');
  }
  const normalBalance =
    input.normalBalance === 'CREDIT' || input.normalBalance === 'DEBIT'
      ? input.normalBalance
      : input.accountType === 'ASSET' || input.accountType === 'EXPENSE'
        ? 'DEBIT'
        : 'CREDIT';
  return {
    code,
    name,
    nameAr: String(input.nameAr || '').trim(),
    accountType: input.accountType,
    subType: String(input.subType || '').trim(),
    parentId:
      input.parentId !== null && input.parentId !== undefined && Number(input.parentId) > 0
        ? Number(input.parentId)
        : null,
    normalBalance,
    description: String(input.description || '').trim(),
    isActive: input.isActive !== false,
  };
}

function seedDefaultChartAccountsIfEmpty(database: Awaited<ReturnType<typeof getDb>>): void {
  const countRow = database.exec('SELECT COUNT(*) FROM chart_of_accounts');
  const count = Number(countRow[0]?.values[0]?.[0] || 0);
  if (count > 0) return;
  const createdAt = new Date().toISOString();
  for (const item of DEFAULT_CHART_ACCOUNTS) {
    database.run(
      `INSERT INTO chart_of_accounts
         (code, name, name_ar, account_type, sub_type, parent_id, normal_balance, description, is_system, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, 1, ?)`,
      [
        item.code,
        item.name,
        item.nameAr,
        item.accountType,
        item.subType,
        item.normalBalance,
        item.description,
        item.isSystem,
        createdAt,
      ]
    );
  }
  saveDatabase();
}

export async function listChartAccounts(): Promise<ChartAccount[]> {
  const database = await getDb();
  seedDefaultChartAccountsIfEmpty(database);
  const result = database.exec(
    `SELECT id, code, name, name_ar, account_type, sub_type, parent_id, normal_balance,
            description, is_system, is_active, created_at
     FROM chart_of_accounts
     ORDER BY code COLLATE NOCASE, id`
  );
  return (result[0]?.values || []).map(mapChartAccount);
}

export async function createChartAccount(input: CreateChartAccountInput): Promise<ChartAccount> {
  const data = validateChartAccountInput(input);
  const database = await getDb();
  seedDefaultChartAccountsIfEmpty(database);
  const dupCode = database.exec('SELECT id FROM chart_of_accounts WHERE code = ?', [data.code]);
  if (dupCode[0]?.values.length) {
    throw new Error(`Account code "${data.code}" already exists.`);
  }
  if (data.parentId !== null) {
    const parent = database.exec('SELECT id FROM chart_of_accounts WHERE id = ?', [data.parentId]);
    if (!parent[0]?.values.length) throw new Error('Parent account not found.');
  }
  const createdAt = new Date().toISOString();
  database.run(
    `INSERT INTO chart_of_accounts
       (code, name, name_ar, account_type, sub_type, parent_id, normal_balance, description, is_system, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      data.code,
      data.name,
      data.nameAr,
      data.accountType,
      data.subType,
      data.parentId,
      data.normalBalance,
      data.description,
      data.isActive ? 1 : 0,
      createdAt,
    ]
  );
  const id = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  saveDatabase();
  return {
    id,
    ...data,
    isSystem: false,
    createdAt,
  };
}

export async function updateChartAccount(
  accountId: number,
  input: CreateChartAccountInput
): Promise<ChartAccount | null> {
  if (!Number.isInteger(accountId) || accountId <= 0) {
    throw new Error('Invalid chart account ID.');
  }
  const data = validateChartAccountInput(input);
  const database = await getDb();
  const existing = database.exec(
    'SELECT id, is_system, created_at FROM chart_of_accounts WHERE id = ?',
    [accountId]
  );
  const row = existing[0]?.values[0];
  if (!row) return null;
  const dupCode = database.exec(
    'SELECT id FROM chart_of_accounts WHERE code = ? AND id != ?',
    [data.code, accountId]
  );
  if (dupCode[0]?.values.length) {
    throw new Error(`Account code "${data.code}" already exists.`);
  }
  if (data.parentId !== null) {
    if (data.parentId === accountId) {
      throw new Error('An account cannot be its own parent.');
    }
    const parent = database.exec('SELECT id FROM chart_of_accounts WHERE id = ?', [data.parentId]);
    if (!parent[0]?.values.length) throw new Error('Parent account not found.');
  }
  database.run(
    `UPDATE chart_of_accounts
     SET code = ?, name = ?, name_ar = ?, account_type = ?, sub_type = ?,
         parent_id = ?, normal_balance = ?, description = ?, is_active = ?
     WHERE id = ?`,
    [
      data.code,
      data.name,
      data.nameAr,
      data.accountType,
      data.subType,
      data.parentId,
      data.normalBalance,
      data.description,
      data.isActive ? 1 : 0,
      accountId,
    ]
  );
  saveDatabase();
  return {
    id: accountId,
    ...data,
    isSystem: Number(row[1]) === 1,
    createdAt: String(row[2]),
  };
}

export async function deleteChartAccount(accountId: number): Promise<boolean> {
  if (!Number.isInteger(accountId) || accountId <= 0) {
    throw new Error('Invalid chart account ID.');
  }
  const database = await getDb();
  const existing = database.exec(
    'SELECT id, is_system FROM chart_of_accounts WHERE id = ?',
    [accountId]
  );
  const row = existing[0]?.values[0];
  if (!row) return false;
  if (Number(row[1]) === 1) {
    throw new Error('System default accounts cannot be deleted. You can deactivate or rename them instead.');
  }
  database.run('UPDATE chart_of_accounts SET parent_id = NULL WHERE parent_id = ?', [accountId]);
  database.run('DELETE FROM chart_of_accounts WHERE id = ?', [accountId]);
  saveDatabase();
  return true;
}

export async function listLedgerOpeningBalances(): Promise<LedgerOpeningBalance[]> {
  const database = await getDb();
  const result = database.exec(
    `SELECT account_key, entry_date, amount
     FROM ledger_opening_balances
     ORDER BY account_key`
  );
  return (result[0]?.values || []).map((row) => ({
    accountKey: String(row[0]),
    entryDate: String(row[1]),
    amount: Number(row[2]),
  }));
}

export async function setLedgerOpeningBalance(
  openingBalance: LedgerOpeningBalance
): Promise<LedgerOpeningBalance> {
  if (
    !openingBalance ||
    typeof openingBalance.accountKey !== 'string'
  ) {
    throw new Error('A valid ledger account is required.');
  }
  if (!isValidCashbookDate(openingBalance.entryDate)) {
    throw new Error('A valid opening balance date is required.');
  }
  if (!Number.isFinite(openingBalance.amount) || openingBalance.amount < 0) {
    throw new Error('Opening balance cannot be negative.');
  }

  const database = await getDb();
  const accountKey = openingBalance.accountKey.trim().toUpperCase();
  const bankMatch = /^BANK:([1-9]\d*)$/.exec(accountKey);
  const customerMatch = /^CUSTOMER:([1-9]\d*)$/.exec(accountKey);
  const vendorMatch = /^VENDOR:([1-9]\d*)$/.exec(accountKey);
  if (accountKey !== 'CASH' && accountKey !== 'BANK' && !bankMatch && !customerMatch && !vendorMatch) {
    throw new Error('A valid ledger account is required.');
  }
  if (bankMatch || customerMatch || vendorMatch) {
    const table = bankMatch ? 'bank_accounts' : customerMatch ? 'customers' : 'vendors';
    const id = Number((bankMatch || customerMatch || vendorMatch)?.[1]);
    const account = database.exec(`SELECT id FROM ${table} WHERE id = ?`, [id]);
    if (!account[0]?.values.length) throw new Error('Ledger account not found.');
  }
  const amount = Number(openingBalance.amount.toFixed(2));
  database.run(
    `INSERT INTO ledger_opening_balances (account_key, entry_date, amount)
     VALUES (?, ?, ?)
     ON CONFLICT(account_key) DO UPDATE
       SET entry_date = excluded.entry_date, amount = excluded.amount`,
    [accountKey, openingBalance.entryDate, amount]
  );
  saveDatabase();
  return {
    accountKey,
    entryDate: openingBalance.entryDate,
    amount,
  };
}

function mapBankTerminal(row: unknown[]): BankTerminal {
  return {
    id: Number(row[0]),
    name: String(row[1]),
    terminalId: String(row[2]),
    bankName: String(row[3] || ''),
    bankAccountId: row[4] === null ? null : Number(row[4]),
    status: String(row[5]) === 'inactive' ? 'inactive' : 'active',
    createdAt: String(row[6]),
  };
}

function validateBankTerminalInput(input: CreateBankTerminalInput): CreateBankTerminalInput {
  if (!input || typeof input.name !== 'string' || !input.name.trim()) {
    throw new Error('A bank terminal name is required.');
  }
  if (!input || typeof input.terminalId !== 'string' || !input.terminalId.trim()) {
    throw new Error('A bank terminal ID is required.');
  }
  if (typeof input.bankName !== 'string') {
    throw new Error('Bank name must be text.');
  }
  if (
    input.bankAccountId !== null &&
    (!Number.isInteger(input.bankAccountId) || input.bankAccountId <= 0)
  ) {
    throw new Error('Invalid linked bank account.');
  }
  if (input.status !== 'active' && input.status !== 'inactive') {
    throw new Error('Invalid bank terminal status.');
  }
  return {
    name: input.name.trim(),
    terminalId: input.terminalId.trim(),
    bankName: input.bankName.trim(),
    bankAccountId: input.bankAccountId,
    status: input.status,
  };
}

export async function listBankTerminals(): Promise<BankTerminal[]> {
  const database = await getDb();
  const result = database.exec(
    `SELECT id, name, terminal_id, bank_name, bank_account_id, status, created_at
     FROM bank_terminals ORDER BY name COLLATE NOCASE, id`
  );
  return (result[0]?.values || []).map(mapBankTerminal);
}

export async function createBankTerminal(input: CreateBankTerminalInput): Promise<BankTerminal> {
  const terminal = validateBankTerminalInput(input);
  const database = await getDb();
  if (terminal.bankAccountId !== null) {
    const account = database.exec('SELECT id FROM bank_accounts WHERE id = ?', [terminal.bankAccountId]);
    if (!account[0]?.values.length) throw new Error('Linked bank account not found.');
  }
  const createdAt = new Date().toISOString();
  database.run(
    `INSERT INTO bank_terminals
       (name, terminal_id, bank_name, bank_account_id, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [terminal.name, terminal.terminalId, terminal.bankName, terminal.bankAccountId, terminal.status, createdAt]
  );
  const id = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  saveDatabase();
  return { id, ...terminal, createdAt };
}

export async function updateBankTerminal(
  terminalId: number,
  input: CreateBankTerminalInput
): Promise<BankTerminal | null> {
  if (!Number.isInteger(terminalId) || terminalId <= 0) {
    throw new Error('Invalid bank terminal ID.');
  }
  const terminal = validateBankTerminalInput(input);
  const database = await getDb();
  const existing = database.exec(
    'SELECT created_at FROM bank_terminals WHERE id = ?',
    [terminalId]
  )[0]?.values[0];
  if (!existing) return null;
  if (terminal.bankAccountId !== null) {
    const account = database.exec('SELECT id FROM bank_accounts WHERE id = ?', [terminal.bankAccountId]);
    if (!account[0]?.values.length) throw new Error('Linked bank account not found.');
  }
  database.run(
    `UPDATE bank_terminals
     SET name = ?, terminal_id = ?, bank_name = ?, bank_account_id = ?, status = ?
     WHERE id = ?`,
    [terminal.name, terminal.terminalId, terminal.bankName, terminal.bankAccountId, terminal.status, terminalId]
  );
  saveDatabase();
  return { id: terminalId, ...terminal, createdAt: String(existing[0]) };
}

export async function deleteBankTerminal(terminalId: number): Promise<boolean> {
  if (!Number.isInteger(terminalId) || terminalId <= 0) {
    throw new Error('Invalid bank terminal ID.');
  }
  const database = await getDb();
  const existing = database.exec('SELECT id FROM bank_terminals WHERE id = ?', [terminalId]);
  if (!existing[0]?.values.length) return false;
  database.run('DELETE FROM bank_terminals WHERE id = ?', [terminalId]);
  saveDatabase();
  return true;
}

function mapBankStatementEntry(row: unknown[]): BankStatementEntry {
  return {
    id: Number(row[0]),
    bankAccountId: Number(row[1]),
    transactionDate: String(row[2]),
    direction: String(row[3]) as 'IN' | 'OUT',
    amount: Number(row[4]),
    description: String(row[5] || ''),
    reference: String(row[6] || ''),
    matchedCashbookEntryId: row[7] === null ? null : Number(row[7]),
    createdAt: String(row[8]),
  };
}

function validateBankStatementEntryInput(
  input: CreateBankStatementEntryInput
): CreateBankStatementEntryInput {
  if (!input || !Number.isInteger(input.bankAccountId) || input.bankAccountId <= 0) {
    throw new Error('A valid bank account is required.');
  }
  if (!isValidCashbookDate(input.transactionDate)) {
    throw new Error('A valid statement transaction date is required.');
  }
  if (input.direction !== 'IN' && input.direction !== 'OUT') {
    throw new Error('Statement direction must be IN or OUT.');
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Statement amount must be greater than zero.');
  }
  if (typeof input.description !== 'string' || typeof input.reference !== 'string') {
    throw new Error('Statement description and reference must be text.');
  }
  return {
    ...input,
    amount: Number(input.amount.toFixed(2)),
    description: input.description.trim(),
    reference: input.reference.trim(),
  };
}

export async function listBankStatementEntries(
  bankAccountId?: number
): Promise<BankStatementEntry[]> {
  const database = await getDb();
  if (bankAccountId !== undefined) {
    if (!Number.isInteger(bankAccountId) || bankAccountId <= 0) {
      throw new Error('Invalid bank account ID.');
    }
    const result = database.exec(
      `SELECT id, bank_account_id, transaction_date, direction, amount, description,
              reference, matched_cashbook_entry_id, created_at
       FROM bank_statement_entries WHERE bank_account_id = ?
       ORDER BY transaction_date DESC, id DESC`,
      [bankAccountId]
    );
    return (result[0]?.values || []).map(mapBankStatementEntry);
  }
  const result = database.exec(
    `SELECT id, bank_account_id, transaction_date, direction, amount, description,
            reference, matched_cashbook_entry_id, created_at
     FROM bank_statement_entries ORDER BY transaction_date DESC, id DESC`
  );
  return (result[0]?.values || []).map(mapBankStatementEntry);
}

export async function createBankStatementEntry(
  input: CreateBankStatementEntryInput
): Promise<BankStatementEntry> {
  const entry = validateBankStatementEntryInput(input);
  const database = await getDb();
  const account = database.exec('SELECT id FROM bank_accounts WHERE id = ?', [entry.bankAccountId]);
  if (!account[0]?.values.length) throw new Error('Bank account not found.');
  const createdAt = new Date().toISOString();
  database.run(
    `INSERT INTO bank_statement_entries
       (bank_account_id, transaction_date, direction, amount, description, reference, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.bankAccountId,
      entry.transactionDate,
      entry.direction,
      entry.amount,
      entry.description,
      entry.reference,
      createdAt,
    ]
  );
  const id = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  saveDatabase();
  return { id, ...entry, matchedCashbookEntryId: null, createdAt };
}

export async function deleteBankStatementEntry(statementEntryId: number): Promise<boolean> {
  if (!Number.isInteger(statementEntryId) || statementEntryId <= 0) {
    throw new Error('Invalid statement entry ID.');
  }
  const database = await getDb();
  const result = database.exec(
    'SELECT matched_cashbook_entry_id, created_at FROM bank_statement_entries WHERE id = ?',
    [statementEntryId]
  );
  const row = result[0]?.values[0];
  if (!row) return false;
  const matchedCashbookId = row[0] === null || row[0] === undefined ? null : Number(row[0]);
  const stmtCreatedAt = String(row[1] || '');

  // Check if this statement entry belongs to a Terminal Settlement (either main credit or sibling Bank Charge)
  let settlementRow = database.exec(
    'SELECT id, cashbook_entry_id, statement_entry_id FROM pos_terminal_settlements WHERE statement_entry_id = ?',
    [statementEntryId]
  )[0]?.values[0];
  if (!settlementRow && matchedCashbookId) {
    const cbInfo = database.exec(
      'SELECT created_by, created_at FROM cashbook_entries WHERE id = ?',
      [matchedCashbookId]
    )[0]?.values[0];
    if (cbInfo && String(cbInfo[0] || '') === 'Terminal Settlement') {
      const batchTs = String(cbInfo[1] || stmtCreatedAt);
      settlementRow = database.exec(
        `SELECT p.id, p.cashbook_entry_id, p.statement_entry_id
         FROM pos_terminal_settlements p
         JOIN cashbook_entries c ON c.id = p.cashbook_entry_id
         WHERE c.created_at = ? AND c.created_by = 'Terminal Settlement'`,
        [batchTs]
      )[0]?.values[0];
    }
  }

  if (settlementRow) {
    const settlementId = Number(settlementRow[0]);
    const mainCashbookId = settlementRow[1] ? Number(settlementRow[1]) : null;
    const mainStatementId = settlementRow[2] ? Number(settlementRow[2]) : null;
    const batchCreatedAt =
      (mainCashbookId
        ? String(
            database.exec('SELECT created_at FROM cashbook_entries WHERE id = ?', [mainCashbookId])[0]
              ?.values[0]?.[0] || stmtCreatedAt
          )
        : stmtCreatedAt) || '';

    // Revert terminal slip back to PENDING so it remains pending in POS Terminals
    database.run(
      `UPDATE pos_terminal_settlements
       SET status = 'PENDING', credited_date = NULL, cashbook_entry_id = NULL, statement_entry_id = NULL
       WHERE id = ?`,
      [settlementId]
    );
    if (mainStatementId) {
      database.run('DELETE FROM bank_statement_entries WHERE id = ?', [mainStatementId]);
    }
    if (batchCreatedAt) {
      database.run(
        `DELETE FROM bank_statement_entries
         WHERE matched_cashbook_entry_id IN (
           SELECT id FROM cashbook_entries WHERE created_at = ? AND created_by = 'Terminal Settlement'
         )`,
        [batchCreatedAt]
      );
      database.run(
        `DELETE FROM cashbook_entries WHERE created_at = ? AND created_by = 'Terminal Settlement'`,
        [batchCreatedAt]
      );
    }
  } else if (matchedCashbookId) {
    database.run(
      'UPDATE bank_statement_entries SET matched_cashbook_entry_id = NULL WHERE matched_cashbook_entry_id = ?',
      [matchedCashbookId]
    );
    database.run('DELETE FROM cashbook_entries WHERE id = ?', [matchedCashbookId]);
  }

  database.run('DELETE FROM bank_statement_entries WHERE id = ?', [statementEntryId]);
  saveDatabase();
  return true;
}

export async function matchBankStatementEntry(
  statementEntryId: number,
  cashbookEntryId: number
): Promise<BankStatementEntry | null> {
  if (!Number.isInteger(statementEntryId) || statementEntryId <= 0) {
    throw new Error('Invalid statement entry ID.');
  }
  if (!Number.isInteger(cashbookEntryId) || cashbookEntryId <= 0) {
    throw new Error('Invalid cashbook entry ID.');
  }
  const database = await getDb();
  const statementResult = database.exec(
    `SELECT bank_account_id, transaction_date, direction, amount, matched_cashbook_entry_id
     FROM bank_statement_entries WHERE id = ?`,
    [statementEntryId]
  );
  const statement = statementResult[0]?.values[0];
  if (!statement) return null;
  if (statement[4] !== null) throw new Error('This statement entry is already reconciled.');
  const accountResult = database.exec(
    'SELECT name FROM bank_accounts WHERE id = ?',
    [Number(statement[0])]
  );
  const accountName = accountResult[0]?.values[0]?.[0];
  if (accountName === undefined) throw new Error('Bank account not found.');
  const allBankAccounts = database.exec('SELECT name FROM bank_accounts');
  const bankAccountNames = (allBankAccounts[0]?.values || []).map((row) => String(row[0] || ''));
  const cashbookResult = database.exec(
    `SELECT id, entry_date, direction, category, payment_type, account_name, amount
     FROM cashbook_entries WHERE id = ?`,
    [cashbookEntryId]
  );
  const cashbook = cashbookResult[0]?.values[0];
  if (!cashbook) throw new Error('Cashbook entry not found.');
  const accountEntryName = String(cashbook[5] || cashbook[3]).trim().toLocaleLowerCase();
  const activeAccountNorm = String(accountName).trim().toLocaleLowerCase();
  const belongsToOtherBankAccount = bankAccountNames.some(
    (name) => name.trim().toLocaleLowerCase() === accountEntryName && accountEntryName !== activeAccountNorm
  );
  const impact = getCashbookAccountImpacts(
    {
      direction: String(cashbook[2]) as 'IN' | 'OUT',
      category: String(cashbook[3]),
      paymentType: cashbook[4] ? String(cashbook[4]) as 'CASH' | 'BANK' : undefined,
      accountName: cashbook[5] ? String(cashbook[5]) : undefined,
      amount: Number(cashbook[6]),
    },
    bankAccountNames
  ).BANK;
  const transactionDirection = impact > 0 ? 'IN' : 'OUT';
  if (
    belongsToOtherBankAccount ||
    impact === 0 ||
    transactionDirection !== String(statement[2]) ||
    Math.round(Math.abs(impact) * 100) !== Math.round(Number(statement[3]) * 100)
  ) {
    throw new Error('The selected cashbook transaction does not match this statement row.');
  }
  const alreadyMatched = database.exec(
    'SELECT id FROM bank_statement_entries WHERE matched_cashbook_entry_id = ? AND id != ?',
    [cashbookEntryId, statementEntryId]
  );
  if (alreadyMatched[0]?.values.length) {
    throw new Error('This cashbook transaction is already reconciled.');
  }
  database.run(
    'UPDATE bank_statement_entries SET matched_cashbook_entry_id = ? WHERE id = ?',
    [cashbookEntryId, statementEntryId]
  );
  saveDatabase();
  const updated = database.exec(
    `SELECT id, bank_account_id, transaction_date, direction, amount, description,
            reference, matched_cashbook_entry_id, created_at
     FROM bank_statement_entries WHERE id = ?`,
    [statementEntryId]
  );
  return updated[0]?.values[0] ? mapBankStatementEntry(updated[0].values[0]) : null;
}

export async function unmatchBankStatementEntry(statementEntryId: number): Promise<boolean> {
  if (!Number.isInteger(statementEntryId) || statementEntryId <= 0) {
    throw new Error('Invalid statement entry ID.');
  }
  const database = await getDb();
  const result = database.exec(
    'UPDATE bank_statement_entries SET matched_cashbook_entry_id = NULL WHERE id = ?',
    [statementEntryId]
  );
  if (result.length === 0) {
    const existing = database.exec(
      'SELECT id FROM bank_statement_entries WHERE id = ?',
      [statementEntryId]
    );
    if (!existing[0]?.values.length) return false;
  }
  saveDatabase();
  return true;
}

function mapCashierShift(row: unknown[]): CashierShift {
  return {
    id: Number(row[0]),
    cashierUsername: String(row[1]),
    cashierName: String(row[2]),
    openedAt: String(row[3]),
    openingCash: Number(row[4]),
    closedAt: row[5] === null ? null : String(row[5]),
    closingCash: row[6] === null ? null : Number(row[6]),
  };
}

export async function listCashierShifts(
  cashierUsername: unknown
): Promise<{ active: CashierShift | null; history: CashierShift[] }> {
  if (typeof cashierUsername !== 'string' || !cashierUsername.trim()) {
    throw new Error('Cashier username is required.');
  }
  const username = cashierUsername.trim();
  const database = await getDb();
  const result = database.exec(
    `SELECT id, cashier_username, cashier_name, opened_at, opening_cash, closed_at, closing_cash
     FROM cashier_shifts
     WHERE cashier_username = ?
     ORDER BY id DESC
     LIMIT 21`,
    [username]
  );
  const shifts = (result[0]?.values || []).map(mapCashierShift);
  const active = shifts.find((shift) => shift.closedAt === null) || null;
  return {
    active,
    history: shifts.filter((shift) => shift.closedAt !== null).slice(0, 20),
  };
}

export async function assertCounterShiftOpen(): Promise<void> {
  const settings = await getSettings();
  if (settings.enableCounterShift !== true) {
    return;
  }
  if (settings.enableDailyCounterShift === true) {
    const openTime = settings.dailyShiftOpenTime || '00:00';
    const closeTime = settings.dailyShiftCloseTime || '23:59';
    const closeNextDay = settings.dailyShiftCloseNextDay === true;
    const [openH, openM] = openTime.split(':').map(Number);
    const [closeH, closeM] = closeTime.split(':').map(Number);
    const openMin = (openH || 0) * 60 + (openM || 0);
    const closeMin = (closeH || 0) * 60 + (closeM || 0);
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();

    const isWithinShift = closeNextDay
      ? nowMin >= openMin || nowMin <= closeMin
      : nowMin >= openMin && nowMin <= closeMin;

    if (!isWithinShift) {
      const windowLabel = closeNextDay
        ? `${openTime} – ${closeTime} (Next Day)`
        : `${openTime} – ${closeTime}`;
      throw new Error(
        `Counter shift is closed right now. Vouchers can only be created within shift hours (${windowLabel}).`
      );
    }
    return;
  }
  const database = await getDb();
  const openShift = database.exec(
    `SELECT id FROM cashier_shifts WHERE closed_at IS NULL LIMIT 1`
  );
  if (!openShift[0]?.values?.length) {
    throw new Error(
      'Counter shift is closed. Please open the counter shift before creating any vouchers.'
    );
  }
}

async function buildShiftReportForRange(
  shiftId: number,
  from: string,
  to: string,
  dateRange?: { startDate: string; endDate: string }
): Promise<CashierShiftReport> {
  const database = await getDb();
  const range = [from, to];
  const salesResult = dateRange
    ? database.exec(
        `SELECT payment_method, COUNT(*), COALESCE(SUM(total), 0)
         FROM sales
         WHERE status = 'COMPLETED'
           AND COALESCE(invoice_date, substr(created_at, 1, 10)) >= ?
           AND COALESCE(invoice_date, substr(created_at, 1, 10)) <= ?
         GROUP BY payment_method ORDER BY payment_method`,
        [dateRange.startDate, dateRange.endDate]
      )
    : database.exec(
        `SELECT payment_method, COUNT(*), COALESCE(SUM(total), 0)
         FROM sales
         WHERE status = 'COMPLETED' AND created_at >= ? AND created_at <= ?
         GROUP BY payment_method ORDER BY payment_method`,
        range
      );
  const returnsResult = database.exec(
    `SELECT payment_method, COUNT(*), COALESCE(SUM(refund_amount), 0)
     FROM sales_return_vouchers
     WHERE created_at >= ? AND created_at <= ?
     GROUP BY payment_method ORDER BY payment_method`,
    range
  );
  const cashbookEntriesResult = dateRange
    ? database.exec(
        `SELECT direction, category, payment_type, account_name, amount
         FROM cashbook_entries
         WHERE entry_date >= ? AND entry_date <= ?`,
        [dateRange.startDate, dateRange.endDate]
      )
    : database.exec(
        `SELECT direction, category, payment_type, account_name, amount
         FROM cashbook_entries
         WHERE created_at >= ? AND created_at <= ?`,
        range
      );

  const toPaymentSummary = (rows: unknown[][]) =>
    rows.map((row) => ({
      paymentMethod: String(row[0] || 'Unknown'),
      count: Number(row[1]),
      amount: Number(row[2]),
    }));
  const salesByPaymentMethod = toPaymentSummary(salesResult[0]?.values || []);
  const returnsByPaymentMethod = toPaymentSummary(returnsResult[0]?.values || []);
  const salesCount = salesByPaymentMethod.reduce((sum, item) => sum + item.count, 0);
  const salesAmount = salesByPaymentMethod.reduce((sum, item) => sum + item.amount, 0);
  const returnsCount = returnsByPaymentMethod.reduce((sum, item) => sum + item.count, 0);
  const returnsAmount = returnsByPaymentMethod.reduce((sum, item) => sum + item.amount, 0);
  const cashbookEntries = (cashbookEntriesResult[0]?.values || []).map((row) => ({
    direction: String(row[0]) as 'IN' | 'OUT',
    category: String(row[1] || ''),
    paymentType: row[2] ? String(row[2]).toUpperCase() as 'CASH' | 'BANK' : undefined,
    accountName: row[3] ? String(row[3]) : undefined,
    amount: Number(row[4]),
  }));
  const cashbook = {
    count: cashbookEntries.length,
    countIn: 0,
    countOut: 0,
    moneyIn: 0,
    moneyOut: 0,
  };
  const bank = {
    count: 0,
    countIn: 0,
    countOut: 0,
    moneyIn: 0,
    moneyOut: 0,
  };
  const bankAccounts = new Map<string, {
    count: number;
    moneyIn: number;
    moneyOut: number;
  }>();
  for (const entry of cashbookEntries) {
    const impacts = getCashbookAccountImpacts(entry);
    if (impacts.CASH > 0) {
      cashbook.countIn += 1;
      cashbook.moneyIn += impacts.CASH;
    } else if (impacts.CASH < 0) {
      cashbook.countOut += 1;
      cashbook.moneyOut -= impacts.CASH;
    }

    if (impacts.BANK === 0) continue;
    const isBankIn = impacts.BANK > 0;
    bank.count += 1;
    if (isBankIn) {
      bank.countIn += 1;
      bank.moneyIn += impacts.BANK;
    } else {
      bank.countOut += 1;
      bank.moneyOut -= impacts.BANK;
    }

    const accountName = entry.accountName?.trim() || entry.category || 'Unspecified account';
    const account = bankAccounts.get(accountName) || { count: 0, moneyIn: 0, moneyOut: 0 };
    account.count += 1;
    if (isBankIn) account.moneyIn += impacts.BANK;
    else account.moneyOut -= impacts.BANK;
    bankAccounts.set(accountName, account);
  }

  return {
    shiftId,
    from,
    to,
    transactionCount: salesCount + returnsCount + cashbook.count,
    sales: {
      count: salesCount,
      amount: salesAmount,
      byPaymentMethod: salesByPaymentMethod,
    },
    returns: {
      count: returnsCount,
      amount: returnsAmount,
      byPaymentMethod: returnsByPaymentMethod,
    },
    cashbook: {
      ...cashbook,
    },
    bank: {
      ...bank,
      byAccount: Array.from(bankAccounts, ([accountName, account]) => ({
        accountName,
        ...account,
      })).sort((left, right) => left.accountName.localeCompare(right.accountName)),
    },
  };
}

export async function getDailyCounterShiftReport(
  dateParam?: unknown
): Promise<CashierShiftReport> {
  const settings = await getSettings();
  const openTime = settings.dailyShiftOpenTime || '00:00';
  const closeTime = settings.dailyShiftCloseTime || '23:59';
  const closeNextDay = settings.dailyShiftCloseNextDay === true;

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const dateStr =
    typeof dateParam === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateParam.trim())
      ? dateParam.trim()
      : todayStr;

  const [year, month, day] = dateStr.split('-').map(Number);
  const [openHour, openMin] = openTime.split(':').map(Number);
  const [closeHour, closeMin] = closeTime.split(':').map(Number);

  const fromDate = new Date(year, month - 1, day, openHour || 0, openMin || 0, 0, 0);
  const toDate = new Date(year, month - 1, day, closeHour || 23, closeMin || 59, 59, 999);
  if (closeNextDay) {
    toDate.setDate(toDate.getDate() + 1);
  }

  const endDate = new Date(toDate);
  const startDateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const endDateKey = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}-${String(endDate.getDate()).padStart(2, '0')}`;

  return buildShiftReportForRange(
    0,
    fromDate.toISOString(),
    toDate.toISOString(),
    { startDate: startDateKey, endDate: endDateKey }
  );
}

export async function getCashierShiftReport(
  shiftId: unknown,
  cashierUsername: unknown
): Promise<CashierShiftReport> {
  if (typeof shiftId !== 'number' || !Number.isInteger(shiftId) || shiftId <= 0) {
    throw new Error('A valid shift is required.');
  }
  if (typeof cashierUsername !== 'string' || !cashierUsername.trim()) {
    throw new Error('Cashier username is required.');
  }

  const database = await getDb();
  const shiftResult = database.exec(
    `SELECT id, opened_at, closed_at
     FROM cashier_shifts
     WHERE id = ? AND lower(cashier_username) = lower(?)`,
    [shiftId, cashierUsername.trim()]
  );
  const shift = shiftResult[0]?.values[0];
  if (!shift) throw new Error('Shift not found for this cashier.');

  const from = String(shift[1]);
  const to = shift[2] === null ? new Date().toISOString() : String(shift[2]);
  return buildShiftReportForRange(shiftId, from, to);
}

export async function openCashierShift(input: {
  cashierUsername: unknown;
  cashierName: unknown;
  openingCash: unknown;
}): Promise<CashierShift> {
  if (!input || typeof input.cashierUsername !== 'string' || !input.cashierUsername.trim()) {
    throw new Error('Cashier username is required.');
  }
  if (typeof input.cashierName !== 'string' || !input.cashierName.trim()) {
    throw new Error('Cashier name is required.');
  }
  if (
    typeof input.openingCash !== 'number' ||
    !Number.isFinite(input.openingCash) ||
    input.openingCash < 0
  ) {
    throw new Error('Opening cash must be a non-negative amount.');
  }
  const cashierUsername = input.cashierUsername.trim();
  const cashierName = input.cashierName.trim();
  const openingCash = Number(input.openingCash.toFixed(2));
  const openedAt = new Date().toISOString();
  const database = await getDb();

  database.run('BEGIN IMMEDIATE');
  let id: number;
  try {
    const active = database.exec(
      'SELECT id FROM cashier_shifts WHERE cashier_username = ? AND closed_at IS NULL',
      [cashierUsername]
    )[0]?.values[0];
    if (active) throw new Error('This cashier already has an open shift.');
    database.run(
      `INSERT INTO cashier_shifts (cashier_username, cashier_name, opened_at, opening_cash)
       VALUES (?, ?, ?, ?)`,
      [cashierUsername, cashierName, openedAt, openingCash]
    );
    id = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }
  saveDatabase();
  return {
    id,
    cashierUsername,
    cashierName,
    openedAt,
    openingCash,
    closedAt: null,
    closingCash: null,
  };
}

export async function closeCashierShift(input: {
  id: unknown;
  cashierUsername: unknown;
  closingCash: unknown;
}): Promise<CashierShift> {
  if (
    !input ||
    typeof input.id !== 'number' ||
    !Number.isInteger(input.id) ||
    input.id <= 0
  ) {
    throw new Error('A valid shift is required.');
  }
  if (typeof input.cashierUsername !== 'string' || !input.cashierUsername.trim()) {
    throw new Error('Cashier username is required.');
  }
  if (
    typeof input.closingCash !== 'number' ||
    !Number.isFinite(input.closingCash) ||
    input.closingCash < 0
  ) {
    throw new Error('Closing cash must be a non-negative amount.');
  }
  const database = await getDb();
  const result = database.exec(
    `SELECT id, cashier_username, cashier_name, opened_at, opening_cash, closed_at, closing_cash
     FROM cashier_shifts WHERE id = ?`,
    [Number(input.id)]
  );
  const row = result[0]?.values[0];
  if (!row) throw new Error('Shift not found.');
  if (String(row[1]).toLowerCase() !== input.cashierUsername.trim().toLowerCase()) {
    throw new Error('This shift belongs to another cashier.');
  }
  if (row[5] !== null) throw new Error('This shift is already closed.');

  const closedAt = new Date().toISOString();
  const closingCash = Number(input.closingCash.toFixed(2));
  database.run(
    'UPDATE cashier_shifts SET closed_at = ?, closing_cash = ? WHERE id = ? AND closed_at IS NULL',
    [closedAt, closingCash, Number(input.id)]
  );
  saveDatabase();
  return mapCashierShift([
    row[0],
    row[1],
    row[2],
    row[3],
    row[4],
    closedAt,
    closingCash,
  ]);
}

export async function listPrintQueue(): Promise<PrintJob[]> {
  const database = await getDb();
  const res = database.exec(
    `SELECT id, sale_id, receipt_number, created_at, total, status
     FROM print_queue WHERE status = 'QUEUED' ORDER BY id ASC`
  );
  if (!res[0]) return [];
  return res[0].values.map((row) => ({
    id: Number(row[0]),
    saleId: Number(row[1]),
    receiptNumber: String(row[2]),
    createdAt: String(row[3]),
    total: Number(row[4]),
    status: String(row[5]) as 'QUEUED' | 'PRINTED',
  }));
}

export async function markPrintQueueJobPrinted(id: number): Promise<boolean> {
  const database = await getDb();
  database.run(
    "UPDATE print_queue SET status = 'PRINTED' WHERE id = ? AND status = 'QUEUED'",
    [id]
  );
  const updated = Number(database.exec('SELECT changes()')[0]?.values[0]?.[0] || 0) > 0;
  if (updated) saveDatabase();
  return updated;
}

function getSystemCode(database: Database): string {
  const existing = database.exec(
    'SELECT system_code FROM app_installation WHERE id = 1'
  );
  const current = existing[0]?.values[0];
  const currentSystemCode = String(current?.[0] || '').trim().toUpperCase();
  const configuredSystemCode = String(process.env.POS_SYSTEM_CODE || '').trim().toUpperCase();
  const configuredSystemCodeIsValid = /^\d{12}$/.test(configuredSystemCode);
  const persistentSystemCode = configuredSystemCodeIsValid
    ? null
    : readPersistentSystemCode(DATA_DIR);
  const preferredSystemCode = configuredSystemCodeIsValid
    ? configuredSystemCode
    : persistentSystemCode || '';
  const preferConfiguredSystemCode =
    (process.env.POS_SYSTEM_CODE_AUTHORITATIVE === 'true' && configuredSystemCodeIsValid) ||
    (!configuredSystemCodeIsValid && Boolean(persistentSystemCode));

  if (
    current &&
    /^\d{12}$/.test(currentSystemCode) &&
    (!preferConfiguredSystemCode || currentSystemCode === preferredSystemCode)
  ) {
    return currentSystemCode;
  }
  const systemCode = preferredSystemCode || createFallbackSystemCode();
  if (current) {
    database.run(
      'UPDATE app_installation SET system_code = ? WHERE id = 1',
      [systemCode]
    );
  } else {
    database.run(
      'INSERT INTO app_installation (id, system_code) VALUES (1, ?)',
      [systemCode]
    );
  }
  saveDatabase();
  return systemCode;
}

function mapRegistrationRequest(row: unknown[]): RegistrationRequest {
  return {
    id: Number(row[0]),
    requestType: String(row[1]) as RegistrationRequestType,
    systemCode: String(row[2]),
    submittedKey: String(row[3]),
    requestedBy: String(row[4]),
    status: String(row[5]) as RegistrationRequestStatus,
    createdAt: String(row[6]),
    reviewedAt: row[7] === null ? null : String(row[7]),
    reviewedBy: row[8] === null ? null : String(row[8]),
  };
}

export async function getRegistrationSystemCode(): Promise<string> {
  return getSystemCode(await getDb());
}

export async function getDemoAccess(): Promise<{
  status: 'never' | 'active' | 'expired';
  expiresAt: string | null;
}> {
  const database = await getDb();
  const result = database.exec(
    'SELECT system_code, expires_at FROM demo_access WHERE id = 1'
  );
  const row = result[0]?.values[0];
  if (!row || String(row[0]) !== getSystemCode(database)) {
    return { status: 'never', expiresAt: null };
  }

  const expiresAt = String(row[1]);
  const expirationTime = Date.parse(expiresAt);
  if (!Number.isFinite(expirationTime)) {
    throw new Error('The saved demo expiration date is invalid.');
  }

  return {
    status: expirationTime > Date.now() ? 'active' : 'expired',
    expiresAt,
  };
}

export async function saveDemoAccess(expiresAt: string): Promise<void> {
  const expirationTime = Date.parse(expiresAt);
  if (!Number.isFinite(expirationTime) || expirationTime <= Date.now()) {
    throw new Error('The demo activation service returned an invalid or expired date.');
  }

  const database = await getDb();
  const systemCode = getSystemCode(database);
  database.run(
    `INSERT INTO demo_access (id, system_code, expires_at, activated_at, offline_grace_started_at)
     VALUES (1, ?, ?, ?, NULL)
     ON CONFLICT(id) DO UPDATE SET
       system_code = excluded.system_code,
       expires_at = excluded.expires_at,
       activated_at = excluded.activated_at,
       offline_grace_started_at = NULL`,
    [systemCode, new Date(expirationTime).toISOString(), new Date().toISOString()]
  );
  saveDatabase();
}

export async function syncDemoAccessStatus(expiresAt: string): Promise<void> {
  const expirationTime = Date.parse(expiresAt);
  if (!Number.isFinite(expirationTime)) {
    throw new Error('The demo status service returned an invalid expiration date.');
  }

  const database = await getDb();
  database.run(
    `INSERT INTO demo_access (id, system_code, expires_at, activated_at, offline_grace_started_at)
     VALUES (1, ?, ?, ?, NULL)
     ON CONFLICT(id) DO UPDATE SET
       system_code = excluded.system_code,
       expires_at = excluded.expires_at,
       offline_grace_started_at = NULL`,
    [
      getSystemCode(database),
      new Date(expirationTime).toISOString(),
      new Date().toISOString(),
    ]
  );
  saveDatabase();
}

export async function clearDemoAccess(): Promise<void> {
  const database = await getDb();
  database.run('DELETE FROM demo_access WHERE id = 1');
  saveDatabase();
}

export async function beginDemoOfflineGrace(): Promise<string> {
  const database = await getDb();
  const result = database.exec(
    'SELECT offline_grace_started_at FROM demo_access WHERE id = 1'
  );
  const storedValue = result[0]?.values[0]?.[0];
  if (typeof storedValue === 'string' && storedValue) {
    if (!Number.isFinite(Date.parse(storedValue))) {
      throw new Error('The saved demo offline-grace timestamp is invalid.');
    }
    return storedValue;
  }

  const startedAt = new Date().toISOString();
  database.run(
    'UPDATE demo_access SET offline_grace_started_at = ? WHERE id = 1',
    [startedAt]
  );
  saveDatabase();
  return startedAt;
}

function storedDemoAccess(database: Database): {
  expiresAt: string;
  activatedAt: string;
  offlineGraceStartedAt: string | null;
} | null {
  const result = database.exec(
    'SELECT expires_at, activated_at, offline_grace_started_at FROM demo_access WHERE id = 1'
  );
  const row = result[0]?.values[0];
  if (!row) return null;
  return {
    expiresAt: String(row[0]),
    activatedAt: String(row[1]),
    offlineGraceStartedAt: row[2] == null ? null : String(row[2]),
  };
}

function restoreDemoAccess(database: Database, access: {
  expiresAt: string;
  activatedAt: string;
  offlineGraceStartedAt: string | null;
} | null, systemCode: string): void {
  if (!access) return;
  const expirationTime = Date.parse(access.expiresAt);
  const activatedTime = Date.parse(access.activatedAt);
  const offlineGraceStartedTime = access.offlineGraceStartedAt === null
    ? null
    : Date.parse(access.offlineGraceStartedAt);
  if (
    !Number.isFinite(expirationTime) ||
    !Number.isFinite(activatedTime) ||
    (offlineGraceStartedTime !== null && !Number.isFinite(offlineGraceStartedTime))
  ) {
    throw new Error('The saved demo activation record is invalid.');
  }
  database.run(
    `INSERT OR REPLACE INTO demo_access
       (id, system_code, expires_at, activated_at, offline_grace_started_at)
     VALUES (1, ?, ?, ?, ?)`,
    [
      systemCode,
      new Date(expirationTime).toISOString(),
      new Date(activatedTime).toISOString(),
      offlineGraceStartedTime === null ? null : new Date(offlineGraceStartedTime).toISOString(),
    ]
  );
}

export async function createRegistrationRequest(input: {
  requestType: RegistrationRequestType;
  systemCode: string;
  submittedKey: string;
  requestedBy: string;
}): Promise<RegistrationRequest> {
  const database = await getDb();
  const systemCode = input.systemCode.trim().toUpperCase();
  const submittedKey = input.submittedKey.trim();
  const requestedBy = input.requestedBy.trim();

  if (input.requestType !== 'demo' && input.requestType !== 'license') {
    throw new Error('Choose a valid registration request type.');
  }
  if (systemCode !== getSystemCode(database)) {
    throw new Error('The system code does not match this aptPOS installation.');
  }
  if (!submittedKey || submittedKey.length > 256) {
    throw new Error('Enter a valid activation key.');
  }
  if (!requestedBy || requestedBy.length > 100) {
    throw new Error('The signed-in username is invalid.');
  }

  const pendingRequest = database.exec(
    `SELECT id FROM registration_requests
     WHERE request_type = ? AND system_code = ? AND status = 'pending'
     LIMIT 1`,
    [input.requestType, systemCode]
  );
  if (pendingRequest[0]?.values[0]) {
    throw new Error('A request of this type is already pending for this system.');
  }

  database.run(
    `INSERT INTO registration_requests (
      request_type, system_code, submitted_key, requested_by, status, created_at
    ) VALUES (?, ?, ?, ?, 'pending', ?)`,
    [input.requestType, systemCode, submittedKey, requestedBy, new Date().toISOString()]
  );
  const idResult = database.exec('SELECT last_insert_rowid()');
  const id = Number(idResult[0]?.values[0]?.[0]);
  saveDatabase();

  const created = database.exec(
    `SELECT id, request_type, system_code, submitted_key, requested_by, status,
            created_at, reviewed_at, reviewed_by
     FROM registration_requests WHERE id = ?`,
    [id]
  );
  if (!created[0]?.values[0]) throw new Error('The registration request could not be saved.');
  return mapRegistrationRequest(created[0].values[0]);
}

export async function listRegistrationRequests(): Promise<RegistrationRequest[]> {
  const database = await getDb();
  const result = database.exec(
    `SELECT id, request_type, system_code, submitted_key, requested_by, status,
            created_at, reviewed_at, reviewed_by
     FROM registration_requests
     ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, id DESC`
  );
  return result[0]?.values.map(mapRegistrationRequest) ?? [];
}

export async function reviewRegistrationRequest(
  id: number,
  status: Exclude<RegistrationRequestStatus, 'pending'>
): Promise<RegistrationRequest | null> {
  const database = await getDb();
  database.run(
    `UPDATE registration_requests
     SET status = ?, reviewed_at = ?, reviewed_by = 'aptadmin'
     WHERE id = ? AND status = 'pending'`,
    [status, new Date().toISOString(), id]
  );
  const updatedRows = Number(database.exec('SELECT changes()')[0]?.values[0]?.[0] ?? 0);
  if (updatedRows === 0) return null;
  saveDatabase();

  const result = database.exec(
    `SELECT id, request_type, system_code, submitted_key, requested_by, status,
            created_at, reviewed_at, reviewed_by
     FROM registration_requests WHERE id = ?`,
    [id]
  );
  return result[0]?.values[0] ? mapRegistrationRequest(result[0].values[0]) : null;
}

export async function authenticateUser(
  username: string,
  password: string
): Promise<UserSession | null> {
  const database = await getDb();
  const trimmed = username.trim();
  const res = database.exec(
    'SELECT id, username, password, role, display_name, permissions FROM users WHERE username = ?',
    [trimmed]
  );

  if (!res[0] || !res[0].values[0]) {
    return null;
  }

  const row = res[0].values[0];
  const storedPassword = String(row[2]);
  if (storedPassword !== password) {
    return null;
  }

  const role = String(row[3]) as 'admin' | 'cashier' | 'custom';
  const permissions = row[5] !== null && row[5] !== undefined
    ? String(row[5]).split(',').filter(Boolean)
    : (role === 'admin'
        ? ['register', 'inventory', 'purchases', 'customers', 'vendors', 'accounts', 'reports', 'sales', 'edit-sales', 'sales-return', 'manage-sales-returns', 'delete-sales', 'settings']
        : ['register', 'sales']);

  return {
    id: Number(row[0]),
    username: String(row[1]),
    role,
    displayName: String(row[4]),
    permissions,
  };
}

export async function hasDefaultAdminCredentials(): Promise<boolean> {
  const database = await getDb();
  const result = database.exec(
    'SELECT 1 FROM users WHERE lower(username) = ? AND password = ? LIMIT 1',
    [DEFAULT_POS_ADMIN_USERNAME, DEFAULT_POS_ADMIN_PASSWORD]
  );
  return Boolean(result[0]?.values[0]);
}

export async function listUsers(): Promise<UserAccount[]> {
  const database = await getDb();
  const res = database.exec(
    'SELECT id, username, role, display_name, permissions FROM users ORDER BY id ASC'
  );
  if (!res[0]) return [];

  return res[0].values.map((row) => {
    const role = String(row[2]) as 'admin' | 'cashier' | 'custom';
    const permissions = row[4] !== null && row[4] !== undefined
      ? String(row[4]).split(',').filter(Boolean)
      : (role === 'admin'
          ? ['register', 'inventory', 'purchases', 'customers', 'vendors', 'accounts', 'reports', 'sales', 'edit-sales', 'sales-return', 'manage-sales-returns', 'delete-sales', 'settings']
          : ['register', 'sales']);

    return {
      id: Number(row[0]),
      username: String(row[1]),
      role,
      displayName: String(row[3]),
      permissions,
    };
  });
}

export async function createUser(input: {
  username: string;
  password: string;
  role?: 'admin' | 'cashier' | 'custom';
  displayName?: string;
  permissions?: string[];
}): Promise<UserAccount> {
  const database = await getDb();
  const username = input.username.trim();
  if (!username || !input.password) {
    throw new Error('Username and password are required.');
  }

  const existing = database.exec('SELECT id FROM users WHERE username = ?', [username]);
  if (existing[0]?.values[0]) {
    throw new Error(`Username "${username}" already exists.`);
  }

  const role = input.role || 'cashier';
  const displayName = input.displayName?.trim() || username;
  const permissions = Array.isArray(input.permissions)
    ? input.permissions
    : (role === 'admin'
        ? ['register', 'inventory', 'purchases', 'customers', 'vendors', 'accounts', 'reports', 'sales', 'edit-sales', 'sales-return', 'manage-sales-returns', 'delete-sales', 'settings']
        : ['register', 'sales']);

  const permsStr = permissions.join(',');

  database.run(
    'INSERT INTO users (username, password, role, display_name, permissions) VALUES (?, ?, ?, ?, ?)',
    [username, input.password, role, displayName, permsStr]
  );
  saveDatabase();

  const idRes = database.exec('SELECT last_insert_rowid()');
  const id = Number(idRes[0].values[0][0]);

  return {
    id,
    username,
    role,
    displayName,
    permissions,
  };
}

export async function replaceUsersWithRegisteredAdmin(input: {
  username: string;
  password: string;
}): Promise<void> {
  const username = input.username.trim();
  if (!username || !input.password) {
    throw new Error('Registered username and password are required.');
  }
  if (username.toLowerCase() === DEFAULT_POS_ADMIN_USERNAME) {
    throw new Error('The registered account cannot replace the primary aptadmin account.');
  }

  const database = await getDb();
  const primaryAdmin = database.exec(
    'SELECT id FROM users WHERE username = ?',
    [DEFAULT_POS_ADMIN_USERNAME]
  );
  if (!primaryAdmin[0]?.values[0]) {
    throw new Error('The primary aptadmin account is missing; local user credentials were not changed.');
  }

  database.run('BEGIN TRANSACTION');
  try {
    database.run('DELETE FROM users WHERE username != ?', [DEFAULT_POS_ADMIN_USERNAME]);
    database.run(
      'INSERT INTO users (username, password, role, display_name, permissions) VALUES (?, ?, ?, ?, ?)',
      [
        username,
        input.password,
        'admin',
        username,
        'register,inventory,purchases,customers,vendors,accounts,reports,sales,edit-sales,sales-return,manage-sales-returns,delete-sales,settings',
      ]
    );
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }
  saveDatabase();
}

export async function updateUser(
  id: number,
  input: {
    username?: string;
    password?: string;
    role?: 'admin' | 'cashier' | 'custom';
    displayName?: string;
    permissions?: string[];
  }
): Promise<UserAccount | null> {
  const database = await getDb();
  const existingRes = database.exec(
    'SELECT id, username, password, role, display_name, permissions FROM users WHERE id = ?',
    [id]
  );
  if (!existingRes[0]?.values[0]) return null;
  const current = existingRes[0].values[0];
  if (String(current[1]).toLowerCase() === 'aptadmin') {
    throw new Error('The primary company admin account cannot be edited.');
  }

  const username = input.username !== undefined ? input.username.trim() : String(current[1]);
  if (input.username !== undefined) {
    const dupCheck = database.exec('SELECT id FROM users WHERE username = ? AND id != ?', [username, id]);
    if (dupCheck[0]?.values[0]) {
      throw new Error(`Username "${username}" is already taken by another account.`);
    }
  }

  const password = input.password && input.password.trim() !== '' ? input.password : String(current[2]);
  const role = (input.role !== undefined ? input.role : String(current[3])) as 'admin' | 'cashier' | 'custom';
  const displayName = input.displayName !== undefined ? input.displayName.trim() : String(current[4]);

  const permissions = input.permissions !== undefined
    ? input.permissions
    : (current[5] !== null && current[5] !== undefined
        ? String(current[5]).split(',').filter(Boolean)
        : (role === 'admin'
            ? ['register', 'inventory', 'purchases', 'customers', 'vendors', 'accounts', 'reports', 'sales', 'edit-sales', 'sales-return', 'manage-sales-returns', 'delete-sales', 'settings']
            : ['register', 'sales']));

  const permsStr = permissions.join(',');

  database.run(
    'UPDATE users SET username = ?, password = ?, role = ?, display_name = ?, permissions = ? WHERE id = ?',
    [username, password, role, displayName, permsStr, id]
  );
  saveDatabase();

  return {
    id,
    username,
    role,
    displayName,
    permissions,
  };
}

export async function deleteUser(id: number): Promise<boolean> {
  const database = await getDb();
  const res = database.exec('SELECT username, role FROM users WHERE id = ?', [id]);
  if (res[0]?.values[0]) {
    const username = String(res[0].values[0][0]);
    const role = String(res[0].values[0][1]);
    const countRes = database.exec('SELECT COUNT(*) FROM users WHERE role = "admin"');
    const adminCount = Number(countRes[0]?.values[0]?.[0] ?? 0);

    if (username.toLowerCase() === 'aptadmin') {
      throw new Error('Cannot delete primary company admin account "aptadmin".');
    }
    if (adminCount <= 1 && role === 'admin') {
      throw new Error('Cannot delete the only remaining admin account.');
    }
  }

  database.run('DELETE FROM users WHERE id = ?', [id]);
  saveDatabase();
  return true;
}

export async function removeBlockedSystemCredentials(): Promise<number> {
  const database = await getDb();
  const result = database.exec(
    'SELECT COUNT(*) FROM users WHERE lower(username) != ?',
    ['aptadmin']
  );
  const removedCount = Number(result[0]?.values[0]?.[0] ?? 0);
  database.run(
    'DELETE FROM users WHERE lower(username) != ?',
    ['aptadmin']
  );
  database.run(
    "DELETE FROM settings WHERE key IN ('registeredSystem', 'appVersion', 'disabledAppComponents', 'versionComponentPolicies', 'registrationDetails')"
  );
  saveDatabase();
  return removedCount;
}

// ----------------- CUSTOMERS -----------------
type DatabaseHandle = Awaited<ReturnType<typeof getDb>>;

function syncLinkedVendorForCustomer(database: DatabaseHandle, customerId: number): number | null {
  const res = database.exec(
    `SELECT id, name, name_ar, phone, email, address, building_no, street_name, district, city, postal_code, country, vat_number, cr_number, is_vendor, linked_vendor_id
     FROM customers WHERE id = ?`,
    [customerId]
  );
  const row = res[0]?.values[0];
  if (!row) return null;

  const isVendor = Number(row[14] || 0) === 1;
  const existingLinkedVendorId = row[15] != null ? Number(row[15]) : null;

  if (isVendor) {
    let validVendorId: number | null = null;
    if (existingLinkedVendorId !== null) {
      const check = database.exec('SELECT id FROM vendors WHERE id = ?', [existingLinkedVendorId]);
      if (check[0]?.values[0]) {
        validVendorId = existingLinkedVendorId;
      }
    }

    if (validVendorId !== null) {
      database.run(
        `UPDATE vendors
         SET name = ?, name_ar = ?, phone = ?, email = ?, address = ?,
             building_no = ?, street_name = ?, district = ?, city = ?, postal_code = ?, country = ?,
             tax_number = ?, cr_number = ?, is_customer = 1, linked_customer_id = ?
         WHERE id = ?`,
        [
          String(row[1]),
          String(row[2] || ''),
          String(row[3] || ''),
          String(row[4] || ''),
          String(row[5] || ''),
          String(row[6] || ''),
          String(row[7] || ''),
          String(row[8] || ''),
          String(row[9] || ''),
          String(row[10] || ''),
          String(row[11] || 'Saudi Arabia'),
          String(row[12] || ''),
          String(row[13] || ''),
          customerId,
          validVendorId,
        ]
      );
      return validVendorId;
    }

    const now = new Date().toISOString();
    database.run(
      `INSERT INTO vendors (
        name, name_ar, contact_person, phone, email, address,
        building_no, street_name, district, city, postal_code, country,
        tax_number, cr_number, is_customer, linked_customer_id, created_at
      ) VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        String(row[1]),
        String(row[2] || ''),
        String(row[3] || ''),
        String(row[4] || ''),
        String(row[5] || ''),
        String(row[6] || ''),
        String(row[7] || ''),
        String(row[8] || ''),
        String(row[9] || ''),
        String(row[10] || ''),
        String(row[11] || 'Saudi Arabia'),
        String(row[12] || ''),
        String(row[13] || ''),
        customerId,
        now,
      ]
    );
    const idRes = database.exec('SELECT last_insert_rowid()');
    const newVendorId = Number(idRes[0].values[0][0]);
    database.run('UPDATE customers SET linked_vendor_id = ? WHERE id = ?', [newVendorId, customerId]);
    return newVendorId;
  }

  if (existingLinkedVendorId !== null) {
    const hasPurchases = database.exec('SELECT 1 FROM purchases WHERE vendor_id = ? LIMIT 1', [existingLinkedVendorId]);
    if (!hasPurchases[0]?.values[0]) {
      database.run('DELETE FROM ledger_opening_balances WHERE account_key = ?', [`VENDOR:${existingLinkedVendorId}`]);
      database.run('DELETE FROM vendors WHERE id = ?', [existingLinkedVendorId]);
    } else {
      database.run('UPDATE vendors SET is_customer = 0, linked_customer_id = NULL WHERE id = ?', [existingLinkedVendorId]);
    }
    database.run('UPDATE customers SET linked_vendor_id = NULL WHERE id = ?', [customerId]);
  }
  return null;
}

function syncLinkedCustomerForVendor(database: DatabaseHandle, vendorId: number): number | null {
  const res = database.exec(
    `SELECT id, name, name_ar, phone, email, address, building_no, street_name, district, city, postal_code, country, tax_number, cr_number, is_customer, linked_customer_id
     FROM vendors WHERE id = ?`,
    [vendorId]
  );
  const row = res[0]?.values[0];
  if (!row) return null;

  const isCustomer = Number(row[14] || 0) === 1;
  const existingLinkedCustomerId = row[15] != null ? Number(row[15]) : null;

  if (isCustomer) {
    let validCustomerId: number | null = null;
    if (existingLinkedCustomerId !== null) {
      const check = database.exec('SELECT id FROM customers WHERE id = ?', [existingLinkedCustomerId]);
      if (check[0]?.values[0]) {
        validCustomerId = existingLinkedCustomerId;
      }
    }

    if (validCustomerId !== null) {
      database.run(
        `UPDATE customers
         SET name = ?, name_ar = ?, phone = ?, email = ?, address = ?,
             building_no = ?, street_name = ?, district = ?, city = ?, postal_code = ?, country = ?,
             vat_number = ?, cr_number = ?, is_vendor = 1, linked_vendor_id = ?
         WHERE id = ?`,
        [
          String(row[1]),
          String(row[2] || ''),
          String(row[3] || ''),
          String(row[4] || ''),
          String(row[5] || ''),
          String(row[6] || ''),
          String(row[7] || ''),
          String(row[8] || ''),
          String(row[9] || ''),
          String(row[10] || ''),
          String(row[11] || 'Saudi Arabia'),
          String(row[12] || ''),
          String(row[13] || ''),
          vendorId,
          validCustomerId,
        ]
      );
      return validCustomerId;
    }

    const now = new Date().toISOString();
    database.run(
      `INSERT INTO customers (
        name, name_ar, phone, email, address,
        building_no, street_name, district, city, postal_code, country,
        vat_number, cr_number, credit_limit, credit_days, is_vendor, linked_vendor_id, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?, '', ?)`,
      [
        String(row[1]),
        String(row[2] || ''),
        String(row[3] || ''),
        String(row[4] || ''),
        String(row[5] || ''),
        String(row[6] || ''),
        String(row[7] || ''),
        String(row[8] || ''),
        String(row[9] || ''),
        String(row[10] || ''),
        String(row[11] || 'Saudi Arabia'),
        String(row[12] || ''),
        String(row[13] || ''),
        vendorId,
        now,
      ]
    );
    const idRes = database.exec('SELECT last_insert_rowid()');
    const newCustomerId = Number(idRes[0].values[0][0]);
    database.run('UPDATE vendors SET linked_customer_id = ? WHERE id = ?', [newCustomerId, vendorId]);
    return newCustomerId;
  }

  if (existingLinkedCustomerId !== null) {
    const hasSales = database.exec(
      `SELECT 1 FROM sales WHERE customer_id = ?
       UNION ALL SELECT 1 FROM sales_drafts WHERE customer_id = ?
       UNION ALL SELECT 1 FROM sales_orders WHERE customer_id = ?
       LIMIT 1`,
      [existingLinkedCustomerId, existingLinkedCustomerId, existingLinkedCustomerId]
    );
    if (!hasSales[0]?.values[0]) {
      database.run('DELETE FROM ledger_opening_balances WHERE account_key = ?', [`CUSTOMER:${existingLinkedCustomerId}`]);
      database.run('DELETE FROM customers WHERE id = ?', [existingLinkedCustomerId]);
    } else {
      database.run('UPDATE customers SET is_vendor = 0, linked_vendor_id = NULL WHERE id = ?', [existingLinkedCustomerId]);
    }
    database.run('UPDATE vendors SET linked_customer_id = NULL WHERE id = ?', [vendorId]);
  }
  return null;
}

export async function listCustomers(search?: string): Promise<Customer[]> {
  const database = await getDb();
  const res = database.exec(
    `SELECT id, name, name_ar, phone, email, address, building_no, street_name, district, city, postal_code, country, vat_number, cr_number, notes, created_at, credit_limit, credit_days, is_vendor, linked_vendor_id FROM customers ORDER BY name ASC`
  );
  if (!res[0]) return [];

  // Calculate total spent and orders count from sales table
  const salesRes = database.exec(
    `SELECT customer_name, total FROM sales WHERE status = 'COMPLETED'`
  );
  const spendingByCustomer = new Map<string, { total: number; count: number }>();
  if (salesRes[0]) {
    for (const r of salesRes[0].values) {
      const cName = String(r[0]);
      const tot = Number(r[1]);
      const cur = spendingByCustomer.get(cName) || { total: 0, count: 0 };
      spendingByCustomer.set(cName, { total: cur.total + tot, count: cur.count + 1 });
    }
  }

  let customers: Customer[] = res[0].values.map((r) => {
    const name = String(r[1]);
    const spentInfo = spendingByCustomer.get(name) || { total: 0, count: 0 };
    return {
      id: Number(r[0]),
      name,
      nameAr: String(r[2] || ''),
      phone: String(r[3] || ''),
      email: String(r[4] || ''),
      address: String(r[5] || ''),
      buildingNo: String(r[6] || ''),
      streetName: String(r[7] || ''),
      district: String(r[8] || ''),
      city: String(r[9] || ''),
      postalCode: String(r[10] || ''),
      country: String(r[11] || 'Saudi Arabia'),
      vatNumber: String(r[12] || ''),
      crNumber: String(r[13] || ''),
      notes: String(r[14] || ''),
      createdAt: String(r[15]),
      creditLimit: Number(r[16] || 0),
      creditDays: Number(r[17] || 0),
      isVendor: Number(r[18] || 0) === 1,
      linkedVendorId: r[19] != null ? Number(r[19]) : null,
      totalSpent: Number(spentInfo.total.toFixed(2)),
      ordersCount: spentInfo.count,
    };
  });

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    customers = customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.nameAr && c.nameAr.toLowerCase().includes(q)) ||
        c.phone.toLowerCase().includes(q) ||
        (c.vatNumber && c.vatNumber.toLowerCase().includes(q)) ||
        (c.crNumber && c.crNumber.toLowerCase().includes(q)) ||
        c.email.toLowerCase().includes(q)
    );
  }

  return customers;
}

export async function createCustomer(input: {
  name: string;
  nameAr?: string;
  phone?: string;
  email?: string;
  address?: string;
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
  notes?: string;
}): Promise<Customer> {
  const database = await getDb();
  const now = new Date().toISOString();
  const creditLimit = Math.max(0, Number(input.creditLimit) || 0);
  const creditDays = Math.max(0, Math.floor(Number(input.creditDays) || 0));
  const isVendor = Boolean(input.isVendor);
  database.run(
    `INSERT INTO customers (
      name, name_ar, phone, email, address,
      building_no, street_name, district, city, postal_code, country,
      vat_number, cr_number, credit_limit, credit_days, is_vendor, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.name.trim(),
      (input.nameAr || '').trim(),
      (input.phone || '').trim(),
      (input.email || '').trim(),
      (input.address || '').trim(),
      (input.buildingNo || '').trim(),
      (input.streetName || '').trim(),
      (input.district || '').trim(),
      (input.city || '').trim(),
      (input.postalCode || '').trim(),
      (input.country || 'Saudi Arabia').trim(),
      (input.vatNumber || '').trim(),
      (input.crNumber || '').trim(),
      creditLimit,
      creditDays,
      isVendor ? 1 : 0,
      (input.notes || '').trim(),
      now,
    ]
  );
  const idRes = database.exec('SELECT last_insert_rowid()');
  const id = Number(idRes[0].values[0][0]);
  const linkedVendorId = syncLinkedVendorForCustomer(database, id);
  saveDatabase();
  return {
    id,
    name: input.name.trim(),
    nameAr: (input.nameAr || '').trim(),
    phone: (input.phone || '').trim(),
    email: (input.email || '').trim(),
    address: (input.address || '').trim(),
    buildingNo: (input.buildingNo || '').trim(),
    streetName: (input.streetName || '').trim(),
    district: (input.district || '').trim(),
    city: (input.city || '').trim(),
    postalCode: (input.postalCode || '').trim(),
    country: (input.country || 'Saudi Arabia').trim(),
    vatNumber: (input.vatNumber || '').trim(),
    crNumber: (input.crNumber || '').trim(),
    creditLimit,
    creditDays,
    isVendor,
    linkedVendorId,
    notes: (input.notes || '').trim(),
    createdAt: now,
    totalSpent: 0,
    ordersCount: 0,
  };
}

export async function updateCustomer(
  id: number,
  input: {
    name?: string;
    nameAr?: string;
    phone?: string;
    email?: string;
    address?: string;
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
    notes?: string;
  }
): Promise<Customer | null> {
  const database = await getDb();
  const existingRes = database.exec(
    `SELECT id, name, name_ar, phone, email, address, building_no, street_name, district, city, postal_code, country, vat_number, cr_number, notes, created_at, credit_limit, credit_days, is_vendor FROM customers WHERE id = ?`,
    [id]
  );
  if (!existingRes[0]?.values[0]) return null;
  const current = existingRes[0].values[0];

  database.run(
    `UPDATE customers
     SET name = ?, name_ar = ?, phone = ?, email = ?, address = ?,
         building_no = ?, street_name = ?, district = ?, city = ?, postal_code = ?, country = ?,
         vat_number = ?, cr_number = ?, credit_limit = ?, credit_days = ?, is_vendor = ?, notes = ?
     WHERE id = ?`,
    [
      input.name !== undefined ? input.name.trim() : String(current[1]),
      input.nameAr !== undefined ? input.nameAr.trim() : String(current[2] || ''),
      input.phone !== undefined ? input.phone.trim() : String(current[3] || ''),
      input.email !== undefined ? input.email.trim() : String(current[4] || ''),
      input.address !== undefined ? input.address.trim() : String(current[5] || ''),
      input.buildingNo !== undefined ? input.buildingNo.trim() : String(current[6] || ''),
      input.streetName !== undefined ? input.streetName.trim() : String(current[7] || ''),
      input.district !== undefined ? input.district.trim() : String(current[8] || ''),
      input.city !== undefined ? input.city.trim() : String(current[9] || ''),
      input.postalCode !== undefined ? input.postalCode.trim() : String(current[10] || ''),
      input.country !== undefined ? input.country.trim() : String(current[11] || 'Saudi Arabia'),
      input.vatNumber !== undefined ? input.vatNumber.trim() : String(current[12] || ''),
      input.crNumber !== undefined ? input.crNumber.trim() : String(current[13] || ''),
      input.creditLimit !== undefined ? Math.max(0, Number(input.creditLimit) || 0) : Number(current[16] || 0),
      input.creditDays !== undefined ? Math.max(0, Math.floor(Number(input.creditDays) || 0)) : Number(current[17] || 0),
      input.isVendor !== undefined ? (input.isVendor ? 1 : 0) : Number(current[18] || 0),
      input.notes !== undefined ? input.notes.trim() : String(current[14] || ''),
      id,
    ]
  );
  syncLinkedVendorForCustomer(database, id);
  saveDatabase();
  const all = await listCustomers();
  return all.find((c) => c.id === id) || null;
}

export async function deleteCustomer(id: number): Promise<boolean> {
  const database = await getDb();
  database.run('UPDATE vendors SET linked_customer_id = NULL WHERE linked_customer_id = ?', [id]);
  database.run('DELETE FROM ledger_opening_balances WHERE account_key = ?', [`CUSTOMER:${id}`]);
  database.run('DELETE FROM customers WHERE id = ?', [id]);
  saveDatabase();
  return true;
}

// ----------------- VENDORS -----------------
export async function listVendors(search?: string): Promise<Vendor[]> {
  const database = await getDb();
  const res = database.exec(
    `SELECT id, name, name_ar, contact_person, phone, email, address, building_no, street_name, district, city, postal_code, country, tax_number, cr_number, created_at, is_customer, linked_customer_id FROM vendors ORDER BY name ASC`
  );
  if (!res[0]) return [];

  // Aggregate purchases
  const purchRes = database.exec(`SELECT id, vendor_id, total FROM purchases`);
  const purchaseReturnRes = database.exec(
    'SELECT purchase_id, SUM(total) FROM purchase_return_vouchers GROUP BY purchase_id'
  );
  const purchaseReturnsByPurchase = new Map<number, number>();
  for (const row of purchaseReturnRes[0]?.values || []) {
    purchaseReturnsByPurchase.set(Number(row[0]), Number(row[1]));
  }
  const purchasesByVendor = new Map<number, { total: number; count: number }>();
  if (purchRes[0]) {
    for (const r of purchRes[0].values) {
      const purchaseId = Number(r[0]);
      const vId = Number(r[1]);
      const tot = Math.max(0, Number(r[2]) - (purchaseReturnsByPurchase.get(purchaseId) || 0));
      const cur = purchasesByVendor.get(vId) || { total: 0, count: 0 };
      purchasesByVendor.set(vId, { total: cur.total + tot, count: cur.count + 1 });
    }
  }

  let vendors: Vendor[] = res[0].values.map((r) => {
    const id = Number(r[0]);
    const purchInfo = purchasesByVendor.get(id) || { total: 0, count: 0 };
    return {
      id,
      name: String(r[1]),
      nameAr: String(r[2] || ''),
      contactPerson: String(r[3] || ''),
      phone: String(r[4] || ''),
      email: String(r[5] || ''),
      address: String(r[6] || ''),
      buildingNo: String(r[7] || ''),
      streetName: String(r[8] || ''),
      district: String(r[9] || ''),
      city: String(r[10] || ''),
      postalCode: String(r[11] || ''),
      country: String(r[12] || 'Saudi Arabia'),
      taxNumber: String(r[13] || ''),
      crNumber: String(r[14] || ''),
      createdAt: String(r[15]),
      isCustomer: Number(r[16] || 0) === 1,
      linkedCustomerId: r[17] != null ? Number(r[17]) : null,
      totalPurchased: Number(purchInfo.total.toFixed(2)),
      purchasesCount: purchInfo.count,
    };
  });

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    vendors = vendors.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        (v.nameAr && v.nameAr.toLowerCase().includes(q)) ||
        v.contactPerson.toLowerCase().includes(q) ||
        v.phone.toLowerCase().includes(q) ||
        (v.taxNumber && v.taxNumber.toLowerCase().includes(q)) ||
        (v.crNumber && v.crNumber.toLowerCase().includes(q)) ||
        v.email.toLowerCase().includes(q)
    );
  }

  return vendors;
}

export async function createVendor(input: {
  name: string;
  nameAr?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  buildingNo?: string;
  streetName?: string;
  district?: string;
  city?: string;
  postalCode?: string;
  country?: string;
  taxNumber?: string;
  crNumber?: string;
  isCustomer?: boolean;
}): Promise<Vendor> {
  const database = await getDb();
  const now = new Date().toISOString();
  const isCustomer = Boolean(input.isCustomer);
  database.run(
    `INSERT INTO vendors (
      name, name_ar, contact_person, phone, email, address,
      building_no, street_name, district, city, postal_code, country,
      tax_number, cr_number, is_customer, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.name.trim(),
      (input.nameAr || '').trim(),
      (input.contactPerson || '').trim(),
      (input.phone || '').trim(),
      (input.email || '').trim(),
      (input.address || '').trim(),
      (input.buildingNo || '').trim(),
      (input.streetName || '').trim(),
      (input.district || '').trim(),
      (input.city || '').trim(),
      (input.postalCode || '').trim(),
      (input.country || 'Saudi Arabia').trim(),
      (input.taxNumber || '').trim(),
      (input.crNumber || '').trim(),
      isCustomer ? 1 : 0,
      now,
    ]
  );
  const idRes = database.exec('SELECT last_insert_rowid()');
  const id = Number(idRes[0].values[0][0]);
  const linkedCustomerId = syncLinkedCustomerForVendor(database, id);
  saveDatabase();
  return {
    id,
    name: input.name.trim(),
    nameAr: (input.nameAr || '').trim(),
    contactPerson: (input.contactPerson || '').trim(),
    phone: (input.phone || '').trim(),
    email: (input.email || '').trim(),
    address: (input.address || '').trim(),
    buildingNo: (input.buildingNo || '').trim(),
    streetName: (input.streetName || '').trim(),
    district: (input.district || '').trim(),
    city: (input.city || '').trim(),
    postalCode: (input.postalCode || '').trim(),
    country: (input.country || 'Saudi Arabia').trim(),
    taxNumber: (input.taxNumber || '').trim(),
    crNumber: (input.crNumber || '').trim(),
    isCustomer,
    linkedCustomerId,
    createdAt: now,
    totalPurchased: 0,
    purchasesCount: 0,
  };
}

export async function updateVendor(
  id: number,
  input: {
    name?: string;
    nameAr?: string;
    contactPerson?: string;
    phone?: string;
    email?: string;
    address?: string;
    buildingNo?: string;
    streetName?: string;
    district?: string;
    city?: string;
    postalCode?: string;
    country?: string;
    taxNumber?: string;
    crNumber?: string;
    isCustomer?: boolean;
  }
): Promise<Vendor | null> {
  const database = await getDb();
  const existingRes = database.exec(
    `SELECT id, name, name_ar, contact_person, phone, email, address, building_no, street_name, district, city, postal_code, country, tax_number, cr_number, created_at, is_customer FROM vendors WHERE id = ?`,
    [id]
  );
  if (!existingRes[0]?.values[0]) return null;
  const current = existingRes[0].values[0];

  database.run(
    `UPDATE vendors
     SET name = ?, name_ar = ?, contact_person = ?, phone = ?, email = ?, address = ?,
         building_no = ?, street_name = ?, district = ?, city = ?, postal_code = ?, country = ?,
         tax_number = ?, cr_number = ?, is_customer = ?
     WHERE id = ?`,
    [
      input.name !== undefined ? input.name.trim() : String(current[1]),
      input.nameAr !== undefined ? input.nameAr.trim() : String(current[2] || ''),
      input.contactPerson !== undefined ? input.contactPerson.trim() : String(current[3] || ''),
      input.phone !== undefined ? input.phone.trim() : String(current[4] || ''),
      input.email !== undefined ? input.email.trim() : String(current[5] || ''),
      input.address !== undefined ? input.address.trim() : String(current[6] || ''),
      input.buildingNo !== undefined ? input.buildingNo.trim() : String(current[7] || ''),
      input.streetName !== undefined ? input.streetName.trim() : String(current[8] || ''),
      input.district !== undefined ? input.district.trim() : String(current[9] || ''),
      input.city !== undefined ? input.city.trim() : String(current[10] || ''),
      input.postalCode !== undefined ? input.postalCode.trim() : String(current[11] || ''),
      input.country !== undefined ? input.country.trim() : String(current[12] || 'Saudi Arabia'),
      input.taxNumber !== undefined ? input.taxNumber.trim() : String(current[13] || ''),
      input.crNumber !== undefined ? input.crNumber.trim() : String(current[14] || ''),
      input.isCustomer !== undefined ? (input.isCustomer ? 1 : 0) : Number(current[16] || 0),
      id,
    ]
  );
  syncLinkedCustomerForVendor(database, id);
  saveDatabase();
  const all = await listVendors();
  return all.find((v) => v.id === id) || null;
}

export async function deleteVendor(id: number): Promise<boolean> {
  const database = await getDb();
  database.run('UPDATE customers SET linked_vendor_id = NULL WHERE linked_vendor_id = ?', [id]);
  database.run('DELETE FROM ledger_opening_balances WHERE account_key = ?', [`VENDOR:${id}`]);
  database.run('DELETE FROM vendors WHERE id = ?', [id]);
  saveDatabase();
  return true;
}

// ----------------- PURCHASE ENTRY -----------------
export async function listPurchases(): Promise<PurchaseEntry[]> {
  const database = await getDb();
  const res = database.exec(
    `SELECT id, invoice_number, vendor_id, vendor_name, created_at, received_date, subtotal, tax_amount, shipping_cost, total, payment_status, notes, paid_amount, employee_name
     FROM purchases ORDER BY id DESC`
  );
  if (!res[0]) return [];

  const itemsRes = database.exec(
    `SELECT id, purchase_id, product_id, sku, product_name, quantity, unit_cost, line_total
     FROM purchase_items ORDER BY id ASC`
  );
  const itemsByPurchase = new Map<number, PurchaseItem[]>();
  if (itemsRes[0]) {
    for (const row of itemsRes[0].values) {
      const item: PurchaseItem = {
        id: Number(row[0]),
        purchaseId: Number(row[1]),
        productId: Number(row[2]),
        sku: String(row[3]),
        productName: String(row[4]),
        quantity: Number(row[5]),
        unitCost: Number(row[6]),
        lineTotal: Number(row[7]),
      };
      const list = itemsByPurchase.get(item.purchaseId) || [];
      list.push(item);
      itemsByPurchase.set(item.purchaseId, list);
    }
  }

  const purchaseAllocRes = database.exec(
    `SELECT voucher_id, COALESCE(SUM(allocated_amount), 0)
     FROM cashbook_bill_allocations WHERE voucher_type = 'PURCHASE' GROUP BY voucher_id`
  );
  const purchaseSettledTotals = new Map<number, number>();
  for (const row of purchaseAllocRes[0]?.values || []) {
    purchaseSettledTotals.set(Number(row[0]), Number(row[1]));
  }

  return res[0].values.map((row) => {
    const id = Number(row[0]);
    return {
      id,
      invoiceNumber: String(row[1]),
      vendorId: Number(row[2]),
      vendorName: String(row[3]),
      createdAt: String(row[4]),
      receivedDate: String(row[5]),
      subtotal: Number(row[6]),
      taxAmount: Number(row[7]),
      shippingCost: Number(row[8]),
      total: Number(row[9]),
      paymentStatus: String(row[10]) as 'PAID' | 'PENDING' | 'PARTIAL',
      notes: String(row[11] || ''),
      paidAmount: Number(row[12] ?? (String(row[10]) === 'PAID' ? row[9] : 0)),
      cashbookSettledAmount: purchaseSettledTotals.get(id) || 0,
      employeeName: row[13] ? String(row[13]) : undefined,
      items: itemsByPurchase.get(id) || [],
    };
  });
}

export interface CreatePurchaseInput {
  invoiceNumber: string;
  vendorId: number;
  receivedDate?: string;
  taxAmount?: number;
  shippingCost?: number;
  paymentStatus?: 'PAID' | 'PENDING' | 'PARTIAL';
  paidAmount?: number;
  notes?: string;
  employeeName?: string;
  updateCostPrices?: boolean;
  sourceGoodsReceiptIds?: number[];
  items: Array<{
    productId: number;
    quantity: number;
    unitCost: number;
  }>;
}

function getPurchasePaymentStatus(
  paidAmount: number,
  total: number,
  preferredStatus?: 'PAID' | 'PENDING' | 'PARTIAL'
): 'PAID' | 'PENDING' | 'PARTIAL' {
  if ((total > 0 && paidAmount >= total) || (total === 0 && preferredStatus === 'PAID')) {
    return 'PAID';
  }
  if (paidAmount > 0 || preferredStatus === 'PARTIAL') return 'PARTIAL';
  return 'PENDING';
}

export async function createPurchaseEntry(
  input: CreatePurchaseInput
): Promise<PurchaseEntry> {
  const database = await getDb();
  if (!input.items || input.items.length === 0) {
    throw new Error('Purchase entry must contain at least one item.');
  }

  // Look up vendor
  const vendorRes = database.exec('SELECT id, name FROM vendors WHERE id = ?', [
    input.vendorId,
  ]);
  if (!vendorRes[0]?.values[0]) {
    throw new Error('Vendor not found.');
  }
  const vendorName = String(vendorRes[0].values[0][1]);

  const resolvedItems: Array<{
    productId: number;
    sku: string;
    productName: string;
    quantity: number;
    unitCost: number;
    lineTotal: number;
  }> = [];

  for (const item of input.items) {
    const prodRes = database.exec(
      'SELECT id, sku, name, cost_price FROM products WHERE id = ?',
      [item.productId]
    );
    if (!prodRes[0]?.values[0]) {
      throw new Error(`Product #${item.productId} not found.`);
    }
    const sku = String(prodRes[0].values[0][1]);
    const name = String(prodRes[0].values[0][2]);
    const qty = Number(item.quantity);
    const cost = Number(item.unitCost);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error('Purchase item quantity must be greater than zero.');
    }
    if (!Number.isFinite(cost) || cost < 0) {
      throw new Error('Purchase item cost must be zero or greater.');
    }
    const lineTotal = Number((qty * cost).toFixed(2));
    resolvedItems.push({
      productId: item.productId,
      sku,
      productName: name,
      quantity: qty,
      unitCost: cost,
      lineTotal,
    });
  }

  const subtotal = Number(
    resolvedItems.reduce((acc, it) => acc + it.lineTotal, 0).toFixed(2)
  );
  const tax = Number(Number(input.taxAmount || 0).toFixed(2));
  const shipping = Number(Number(input.shippingCost || 0).toFixed(2));
  const total = Number((subtotal + tax + shipping).toFixed(2));
  const paidAmount = input.paidAmount === undefined
    ? (input.paymentStatus === undefined || input.paymentStatus === 'PAID' ? total : 0)
    : Number(input.paidAmount);
  if (!Number.isFinite(paidAmount) || paidAmount < 0 || paidAmount > total) {
    throw new Error('Paid amount must be between zero and the purchase total.');
  }
  const paymentStatus = input.paidAmount === undefined
    ? (input.paymentStatus || 'PAID')
    : getPurchasePaymentStatus(paidAmount, total, input.paymentStatus);
  const now = new Date().toISOString();
  const receivedDate = input.receivedDate || now.slice(0, 10);
  let resolvedInvoiceNumber = (input.invoiceNumber || '').trim();
  if (!resolvedInvoiceNumber) {
    resolvedInvoiceNumber = allocateNextVoucherNumber(
      database,
      'purchase',
      (candidate) => {
        const existing = database.exec(
          'SELECT 1 FROM purchases WHERE invoice_number = ? LIMIT 1',
          [candidate]
        );
        return Boolean(existing[0]?.values.length);
      },
      new Date(now).getFullYear()
    );
  }

  database.run(
    `INSERT INTO purchases (
      invoice_number, vendor_id, vendor_name, created_at, received_date,
      subtotal, tax_amount, shipping_cost, total, payment_status, notes, paid_amount, employee_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      resolvedInvoiceNumber,
      input.vendorId,
      vendorName,
      now,
      receivedDate,
      subtotal,
      tax,
      shipping,
      total,
      paymentStatus,
      (input.notes || '').trim(),
      paidAmount,
      (input.employeeName || '').trim(),
    ]
  );

  const purchIdRes = database.exec('SELECT last_insert_rowid()');
  const purchaseId = Number(purchIdRes[0].values[0][0]);

  const sourceGrnIds = Array.from(
    new Set(
      (input.sourceGoodsReceiptIds || [])
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id) && id > 0)
    )
  );
  const alreadyReceivedBaseQty = new Map<number, number>();
  for (const grnId of sourceGrnIds) {
    const grnRes = database.exec('SELECT status FROM goods_receipts WHERE id = ?', [grnId]);
    if (!grnRes[0]?.values[0]) {
      throw new Error(`Goods receipt #${grnId} not found.`);
    }
    const grnStatus = String(grnRes[0].values[0][0]);
    if (grnStatus !== 'received') {
      throw new Error(`Goods receipt #${grnId} is not in received status.`);
    }
    const grnItemsRes = database.exec(
      'SELECT product_id, received_qty, units_per_base FROM goods_receipt_items WHERE goods_receipt_id = ?',
      [grnId]
    );
    for (const row of grnItemsRes[0]?.values || []) {
      const pid = Number(row[0]);
      const baseQty = Number(row[1] || 0) * (Number(row[2] || 1) || 1);
      alreadyReceivedBaseQty.set(pid, (alreadyReceivedBaseQty.get(pid) || 0) + baseQty);
    }
  }

  const purchaseItems: PurchaseItem[] = [];
  for (const it of resolvedItems) {
    database.run(
      `INSERT INTO purchase_items (purchase_id, product_id, sku, product_name, quantity, unit_cost, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [purchaseId, it.productId, it.sku, it.productName, it.quantity, it.unitCost, it.lineTotal]
    );
    const itemIdRes = database.exec('SELECT last_insert_rowid()');
    purchaseItems.push({
      id: Number(itemIdRes[0].values[0][0]),
      purchaseId,
      productId: it.productId,
      sku: it.sku,
      productName: it.productName,
      quantity: it.quantity,
      unitCost: it.unitCost,
      lineTotal: it.lineTotal,
    });

    // Avoid double-adding stock for quantities already received via linked Goods Receipts
    const grnCovered = alreadyReceivedBaseQty.get(it.productId) || 0;
    const stockDelta = Math.max(0, Number((it.quantity - grnCovered).toFixed(6)));
    if (grnCovered > 0) {
      alreadyReceivedBaseQty.set(it.productId, Math.max(0, Number((grnCovered - it.quantity).toFixed(6))));
    }

    if (input.updateCostPrices) {
      database.run(
        'UPDATE products SET stock = stock + ?, cost_price = ?, updated_at = ? WHERE id = ?',
        [stockDelta, it.unitCost, now, it.productId]
      );
    } else if (stockDelta > 0) {
      database.run(
        'UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?',
        [stockDelta, now, it.productId]
      );
    }
  }

  for (const grnId of sourceGrnIds) {
    database.run(
      `UPDATE goods_receipts
       SET status = 'invoiced',
           linked_purchase_id = ?,
           linked_invoice_number = ?,
           updated_at = ?
       WHERE id = ?`,
      [purchaseId, resolvedInvoiceNumber, now, grnId]
    );
  }

  saveDatabase();

  return {
    id: purchaseId,
    invoiceNumber: resolvedInvoiceNumber,
    vendorId: input.vendorId,
    vendorName,
    createdAt: now,
    receivedDate,
    subtotal,
    taxAmount: tax,
    shippingCost: shipping,
    total,
    paymentStatus,
    paidAmount,
    notes: (input.notes || '').trim(),
    items: purchaseItems,
  };
}

export async function listPurchaseReturnVouchers(): Promise<PurchaseReturnVoucher[]> {
  const database = await getDb();
  const vouchersRes = database.exec(
    `SELECT id, voucher_number, purchase_id, invoice_number, vendor_id, vendor_name,
            created_at, subtotal, tax_amount, total, notes, employee_name
     FROM purchase_return_vouchers ORDER BY id DESC`
  );
  if (!vouchersRes[0]) return [];

  const itemsRes = database.exec(
    `SELECT id, voucher_id, purchase_item_id, product_id, sku, product_name,
            quantity, unit_cost, line_total
     FROM purchase_return_items ORDER BY id ASC`
  );
  const itemsByVoucher = new Map<number, PurchaseReturnItem[]>();
  for (const row of itemsRes[0]?.values || []) {
    const item: PurchaseReturnItem = {
      id: Number(row[0]),
      voucherId: Number(row[1]),
      purchaseItemId: Number(row[2]),
      productId: Number(row[3]),
      sku: String(row[4]),
      productName: String(row[5]),
      quantity: Number(row[6]),
      unitCost: Number(row[7]),
      lineTotal: Number(row[8]),
    };
    const items = itemsByVoucher.get(item.voucherId) || [];
    items.push(item);
    itemsByVoucher.set(item.voucherId, items);
  }

  return vouchersRes[0].values.map((row) => {
    const id = Number(row[0]);
    return {
      id,
      voucherNumber: String(row[1]),
      purchaseId: Number(row[2]),
      invoiceNumber: String(row[3]),
      vendorId: Number(row[4]),
      vendorName: String(row[5]),
      createdAt: String(row[6]),
      subtotal: Number(row[7]),
      taxAmount: Number(row[8]),
      total: Number(row[9]),
      notes: String(row[10] || ''),
      employeeName: row[11] ? String(row[11]) : undefined,
      items: itemsByVoucher.get(id) || [],
    };
  });
}

export async function createPurchaseReturnVoucher(
  input: CreatePurchaseReturnInput
): Promise<PurchaseReturnVoucher> {
  const purchaseId = Number(input.purchaseId);
  if (!Number.isInteger(purchaseId) || purchaseId <= 0) {
    throw new Error('A valid purchase invoice is required.');
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('Purchase return must contain at least one item.');
  }

  const database = await getDb();
  const now = new Date().toISOString();
  const year = now.slice(0, 4);
  const requestedItems = new Map<number, number>();
  for (const item of input.items) {
    const purchaseItemId = Number(item.purchaseItemId);
    const quantity = Number(item.quantity);
    if (!Number.isInteger(purchaseItemId) || purchaseItemId <= 0) {
      throw new Error('Purchase return contains an invalid purchase item.');
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new Error('Return quantity must be greater than zero.');
    }
    if (requestedItems.has(purchaseItemId)) {
      throw new Error('Purchase return contains the same item more than once.');
    }
    requestedItems.set(purchaseItemId, quantity);
  }

  let voucherId = 0;
  database.run('BEGIN IMMEDIATE');
  try {
    const purchaseRes = database.exec(
      `SELECT id, invoice_number, vendor_id, vendor_name, subtotal, tax_amount
       FROM purchases WHERE id = ?`,
      [purchaseId]
    );
    const purchaseRow = purchaseRes[0]?.values[0];
    if (!purchaseRow) throw new Error('Purchase invoice not found.');

    const purchaseItemsRes = database.exec(
      `SELECT id, product_id, sku, product_name, quantity, unit_cost
       FROM purchase_items WHERE purchase_id = ?`,
      [purchaseId]
    );
    const sourceItems = new Map<number, {
      productId: number;
      sku: string;
      productName: string;
      quantity: number;
      unitCost: number;
    }>();
    for (const row of purchaseItemsRes[0]?.values || []) {
      sourceItems.set(Number(row[0]), {
        productId: Number(row[1]),
        sku: String(row[2]),
        productName: String(row[3]),
        quantity: Number(row[4]),
        unitCost: Number(row[5]),
      });
    }
    const previouslyReturned = new Map<number, number>();
    const returnedRes = database.exec(
      `SELECT purchase_return_items.purchase_item_id, SUM(purchase_return_items.quantity)
       FROM purchase_return_items
       JOIN purchase_return_vouchers
         ON purchase_return_vouchers.id = purchase_return_items.voucher_id
       WHERE purchase_return_vouchers.purchase_id = ?
       GROUP BY purchase_return_items.purchase_item_id`,
      [purchaseId]
    );
    for (const row of returnedRes[0]?.values || []) {
      previouslyReturned.set(Number(row[0]), Number(row[1]));
    }

    const resolvedItems: Array<PurchaseReturnItem & { productId: number }> = [];
    for (const [purchaseItemId, quantity] of requestedItems) {
      const sourceItem = sourceItems.get(purchaseItemId);
      if (!sourceItem) throw new Error('A returned item does not belong to this purchase invoice.');
      const remaining = sourceItem.quantity - (previouslyReturned.get(purchaseItemId) || 0);
      if (quantity > remaining + 0.000001) {
        throw new Error(`Return quantity exceeds the remaining quantity for ${sourceItem.productName}.`);
      }
      const productRes = database.exec('SELECT stock FROM products WHERE id = ?', [
        sourceItem.productId,
      ]);
      const stock = productRes[0]?.values[0] ? Number(productRes[0].values[0][0]) : null;
      if (stock === null) throw new Error(`Product #${sourceItem.productId} no longer exists.`);
      if (stock + 0.000001 < quantity) {
        throw new Error(`Cannot return ${sourceItem.productName}; there is not enough stock on hand.`);
      }
      resolvedItems.push({
        id: 0,
        voucherId: 0,
        purchaseItemId,
        productId: sourceItem.productId,
        sku: sourceItem.sku,
        productName: sourceItem.productName,
        quantity,
        unitCost: sourceItem.unitCost,
        lineTotal: Number((quantity * sourceItem.unitCost).toFixed(2)),
      });
    }

    const subtotal = Number(
      resolvedItems.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2)
    );
    const sourceSubtotal = Number(purchaseRow[4]);
    const sourceTax = Number(purchaseRow[5]);
    const previousTaxRes = database.exec(
      'SELECT COALESCE(SUM(tax_amount), 0) FROM purchase_return_vouchers WHERE purchase_id = ?',
      [purchaseId]
    );
    const remainingTax = Math.max(
      0,
      sourceTax - Number(previousTaxRes[0]?.values[0]?.[0] || 0)
    );
    const taxAmount = sourceSubtotal > 0
      ? Math.min(remainingTax, Number((sourceTax * subtotal / sourceSubtotal).toFixed(2)))
      : 0;
    const total = Number((subtotal + taxAmount).toFixed(2));
    const voucherNumberSeed = `PR-${year}-${Date.now()}`;
    database.run(
      `INSERT INTO purchase_return_vouchers (
        voucher_number, purchase_id, invoice_number, vendor_id, vendor_name,
        created_at, subtotal, tax_amount, total, notes, employee_name
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        voucherNumberSeed,
        purchaseId,
        String(purchaseRow[1]),
        Number(purchaseRow[2]),
        String(purchaseRow[3]),
        now,
        subtotal,
        taxAmount,
        total,
        (input.notes || '').trim(),
        (input.employeeName || '').trim(),
      ]
    );
    voucherId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
    const voucherNumber = allocateNextVoucherNumber(
      database,
      'purchaseReturn',
      (candidate) => {
        const existing = database.exec(
          'SELECT 1 FROM purchase_return_vouchers WHERE id <> ? AND voucher_number = ? LIMIT 1',
          [voucherId, candidate]
        );
        return Boolean(existing[0]?.values.length);
      },
      Number(year)
    );
    database.run('UPDATE purchase_return_vouchers SET voucher_number = ? WHERE id = ?', [
      voucherNumber,
      voucherId,
    ]);

    for (const item of resolvedItems) {
      database.run(
        `INSERT INTO purchase_return_items (
          voucher_id, purchase_item_id, product_id, sku, product_name,
          quantity, unit_cost, line_total
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          voucherId,
          item.purchaseItemId,
          item.productId,
          item.sku,
          item.productName,
          item.quantity,
          item.unitCost,
          item.lineTotal,
        ]
      );
      database.run(
        'UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?',
        [item.quantity, now, item.productId]
      );
    }
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }

  saveDatabase();
  const voucher = (await listPurchaseReturnVouchers()).find((entry) => entry.id === voucherId);
  if (!voucher) throw new Error('Purchase return was saved, but could not be loaded.');
  return voucher;
}

export async function deletePurchaseReturnVoucher(voucherId: number): Promise<boolean> {
  if (!Number.isInteger(voucherId) || voucherId <= 0) {
    throw new Error('Invalid purchase return voucher ID.');
  }
  const database = await getDb();
  const voucherRes = database.exec(
    'SELECT id, voucher_number, created_at FROM purchase_return_vouchers WHERE id = ?',
    [voucherId]
  );
  const voucherRow = voucherRes[0]?.values[0];
  if (!voucherRow) return false;
  const deletedVoucherNumber = String(voucherRow[1] || '');
  const deletedVoucherYear = voucherRow[2] ? new Date(String(voucherRow[2])).getFullYear() : new Date().getFullYear();
  const now = new Date().toISOString();

  database.run('BEGIN IMMEDIATE');
  try {
    const returnedItems = database.exec(
      `SELECT product_id, SUM(quantity)
       FROM purchase_return_items WHERE voucher_id = ? GROUP BY product_id`,
      [voucherId]
    )[0]?.values || [];
    for (const row of returnedItems) {
      const productId = Number(row[0]);
      const quantity = Number(row[1]);
      const productRes = database.exec('SELECT id FROM products WHERE id = ?', [productId]);
      if (!productRes[0]?.values[0]) throw new Error('A returned product no longer exists.');
      database.run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [
        quantity,
        now,
        productId,
      ]);
    }
    database.run('DELETE FROM purchase_return_items WHERE voucher_id = ?', [voucherId]);
    database.run('DELETE FROM purchase_return_vouchers WHERE id = ?', [voucherId]);
    rollbackLastVoucherNumberIfMatched(database, 'purchaseReturn', deletedVoucherNumber, deletedVoucherYear);
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }

  saveDatabase();
  return true;
}

export async function deleteSale(saleId: number): Promise<boolean> {
  const database = await getDb();
  const sales = await listSales();
  const target = sales.find((s) => s.id === saleId);
  if (!target) return false;
  const currentSettings = await getSettings();
  if (currentSettings.enableZatcaEinvoice === true && target.status !== 'DRAFT') {
    throw new Error('ZATCA E-Invoicing is enabled. Sales vouchers cannot be deleted.');
  }
  const returnRes = database.exec(
    'SELECT 1 FROM sale_returns WHERE sale_id = ? LIMIT 1',
    [saleId]
  );
  if (returnRes[0]?.values.length) {
    throw new Error('Sales with returns cannot be deleted.');
  }

  const affectedVouchers = database.exec(
    'SELECT DISTINCT voucher_id FROM sale_returns WHERE sale_id = ? AND voucher_id IS NOT NULL',
    [saleId]
  )[0]?.values.map((row) => Number(row[0])) || [];
  const now = new Date().toISOString();

  database.run('BEGIN');
  try {
    if (target.status === 'COMPLETED' && target.appScreenMode !== 'flyerp') {
      for (const item of target.items) {
        const remainingQuantity = item.quantity - (item.returnedQuantity || 0);
        if (remainingQuantity <= 0) continue;
        database.run(
          'UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?',
          [remainingQuantity * (item.unitsPerBase || 1), now, item.productId]
        );
      }
    }

    database.run(
      'DELETE FROM sale_return_items WHERE return_id IN (SELECT id FROM sale_returns WHERE sale_id = ?)',
      [saleId]
    );
    database.run('DELETE FROM sale_returns WHERE sale_id = ?', [saleId]);
    for (const voucherId of affectedVouchers) {
      database.run(
        `UPDATE sales_return_vouchers
         SET refund_amount = (
               SELECT COALESCE(SUM(refund_amount), 0) FROM sale_returns WHERE voucher_id = ?
             ),
             tax_refund_amount = (
               SELECT COALESCE(SUM(tax_refund_amount), 0) FROM sale_returns WHERE voucher_id = ?
             )
         WHERE id = ?`,
        [voucherId, voucherId, voucherId]
      );
    }
    database.run(
      `DELETE FROM sales_return_vouchers
       WHERE NOT EXISTS (SELECT 1 FROM sale_returns WHERE voucher_id = sales_return_vouchers.id)`
    );
    database.run('DELETE FROM sale_items WHERE sale_id = ?', [saleId]);
    database.run('DELETE FROM print_queue WHERE sale_id = ?', [saleId]);
    database.run('DELETE FROM sales WHERE id = ?', [saleId]);
    if (target.status === 'DRAFT') {
      rollbackLastVoucherNumberIfMatched(
        database,
        'salesDraft',
        target.receiptNumber,
        new Date(target.createdAt).getFullYear()
      );
    } else {
      database.run('DELETE FROM issued_invoice_numbers WHERE invoice_number = ?', [target.receiptNumber]);
      rollbackLastVoucherNumberIfMatched(
        database,
        'salesInvoice',
        target.receiptNumber,
        new Date(target.createdAt).getFullYear()
      );
    }
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }

  saveDatabase();
  return true;
}

export async function updateSale(
  saleId: number,
  input: {
    customerName?: string;
    customerId?: number | null;
    cashierName?: string;
    employeeName?: string;
    paymentMethod?: PaymentMethod;
    status?: 'COMPLETED' | 'VOIDED';
  }
): Promise<Sale | null> {
  const database = await getDb();
  const sales = await listSales();
  const target = sales.find((s) => s.id === saleId);
  if (!target) return null;
  const currentSettings = await getSettings();
  if (currentSettings.enableZatcaEinvoice === true && target.status !== 'DRAFT') {
    throw new Error('ZATCA E-Invoicing is enabled. Sales invoices cannot be edited.');
  }
  if (target.returnStatus && input.status === 'VOIDED') {
    throw new Error('Sales with returns cannot be voided.');
  }

  let newCustomerName = input.customerName !== undefined ? input.customerName : target.customerName;
  let newCustomerId =
    input.customerId !== undefined
      ? input.customerId
      : input.customerName !== undefined
        ? null
        : target.customerId ?? null;
  if (newCustomerId !== null) {
    if (!Number.isInteger(newCustomerId) || newCustomerId <= 0) {
      throw new Error('Selected customer is invalid.');
    }
    const customerRes = database.exec(
      'SELECT id, name FROM customers WHERE id = ?',
      [newCustomerId]
    );
    if (!customerRes[0]?.values[0]) {
      throw new Error('Selected customer was not found.');
    }
    newCustomerId = Number(customerRes[0].values[0][0]);
    if (input.customerId !== undefined) {
      newCustomerName = String(customerRes[0].values[0][1]);
    }
  }
  const newCashierName = input.cashierName !== undefined ? input.cashierName : target.cashierName;
  const newPaymentMethod = input.paymentMethod !== undefined ? input.paymentMethod : target.paymentMethod;
  const newStatus = input.status !== undefined ? input.status : target.status;

  // If status is transitioning from COMPLETED to VOIDED or vice versa, handle inventory
  if (
    target.appScreenMode !== 'flyerp' &&
    target.status === 'COMPLETED' &&
    newStatus === 'VOIDED'
  ) {
    const now = new Date().toISOString();
    for (const item of target.items) {
      database.run(
        'UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?',
        [item.quantity * (item.unitsPerBase || 1), now, item.productId]
      );
    }
  } else if (
    target.appScreenMode !== 'flyerp' &&
    target.status === 'VOIDED' &&
    newStatus === 'COMPLETED'
  ) {
    const now = new Date().toISOString();
    for (const item of target.items) {
      database.run(
        'UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?',
        [item.quantity * (item.unitsPerBase || 1), now, item.productId]
      );
    }
  }

  database.run(
    `UPDATE sales
     SET customer_name = ?, customer_id = ?, cashier_name = ?, payment_method = ?, status = ?
     WHERE id = ?`,
    [newCustomerName, newCustomerId, newCashierName, newPaymentMethod, newStatus, saleId]
  );

  saveDatabase();
  const updatedSales = await listSales();
  return updatedSales.find((s) => s.id === saleId) || null;
}

export async function updateSaleInvoice(
  saleId: number,
  input: CreateSaleInput
): Promise<{ sale: Sale; queuedOfflinePrint: boolean } | null> {
  const database = await getDb();
  const target = (await listSales()).find((sale) => sale.id === saleId);
  if (!target) return null;
  if (target.status === 'VOIDED') throw new Error('Voided invoices cannot be edited.');
  if (target.returnStatus) throw new Error('Invoices with returns cannot be edited.');
  if (!input.items?.length) throw new Error('Invoice cannot be empty.');

  const settings = await getSettings();
  const nextStatus: 'COMPLETED' | 'DRAFT' = input.status === 'DRAFT' ? 'DRAFT' : 'COMPLETED';
  const appScreenMode = input.appScreenMode ?? target.appScreenMode ?? 'pos';
  const tracksInventory = appScreenMode !== 'flyerp' && nextStatus === 'COMPLETED';
  const targetTracksInventory = target.appScreenMode !== 'flyerp' && target.status === 'COMPLETED';
  if (input.taxType !== undefined && input.taxType !== 'inclusive' && input.taxType !== 'exclusive') {
    throw new Error('Invoice tax type must be inclusive or exclusive.');
  }
  const saleTaxType = input.taxType ?? settings.taxType;
  const existingInvoiceDate = target.invoiceDate || target.createdAt.slice(0, 10);
  let invoiceDate = existingInvoiceDate;
  if (input.invoiceDate !== undefined) {
    const parsedDate = new Date(`${input.invoiceDate}T00:00:00.000Z`);
    if (
      typeof input.invoiceDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(input.invoiceDate) ||
      !Number.isFinite(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== input.invoiceDate
    ) {
      throw new Error('Invoice date must be a valid calendar date.');
    }
    if (input.invoiceDate !== existingInvoiceDate) {
      if (appScreenMode !== 'erp' && appScreenMode !== 'flyerp') {
        throw new Error('Invoice date can only be edited in aptERP or aptFlyERP.');
      }
      if (!settings.allowInvoiceDateEdit) {
        throw new Error('Invoice date editing is disabled in Settings → Vouchers.');
      }
      invoiceDate = input.invoiceDate;
    }
  }
  let customerName = (input.customerName || '').trim() || target.customerName;
  let customerId =
    input.customerId !== undefined
      ? input.customerId
      : input.customerName !== undefined && input.customerName.trim() !== target.customerName
        ? null
        : target.customerId ?? null;
  if (customerId !== null) {
    if (!Number.isInteger(customerId) || customerId <= 0) {
      throw new Error('Selected customer is invalid.');
    }
    const customerRes = database.exec(
      'SELECT id, name FROM customers WHERE id = ?',
      [customerId]
    );
    if (!customerRes[0]?.values[0]) {
      throw new Error('Selected customer was not found.');
    }
    customerId = Number(customerRes[0].values[0][0]);
    if (input.customerId !== undefined) {
      customerName = String(customerRes[0].values[0][1]);
    }
  }
  if (input.paymentMethod.toUpperCase() === 'CREDIT' && customerId === null) {
    throw new Error('Select a customer for a credit invoice.');
  }
  const previousQuantities = new Map<number, number>();
  for (const item of target.items) {
    previousQuantities.set(
      item.productId,
      (previousQuantities.get(item.productId) || 0) +
        item.quantity * (item.unitsPerBase || 1)
    );
  }

  const resolvedItems: Array<{
    product: Product;
    quantity: number;
    unitPrice: number;
    unitCost: number;
    lineTotal: number;
    unitId: string;
    unitName: string;
    unitsPerBase: number;
    taxRate: number;
    description: string;
    serialNumber: string;
    warrantyDuration?: number;
    warrantyUnit?: WarrantyUnit;
    warrantyTerms: string;
  }> = [];
  const requestedQuantities = new Map<number, number>();
  const availableStocks = new Map<number, number>();

  for (const item of input.items) {
    if (item.description !== undefined && typeof item.description !== 'string') {
      throw new Error('Product description must be text.');
    }
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      throw new Error('Invoice item quantities must be positive numbers.');
    }

    const productResult = database.exec(
      `SELECT id, sku, barcode, name, name_ar, category, cost_price, retail_price, stock, reorder_level, unit, updated_at, tax_rate, brand, image_data, image_path, multi_units, requires_itinerary, enable_flavors, flavors, warranty_enabled, warranty_duration, warranty_unit, warranty_terms, fast_moving, default_sales_unit_id, default_purchase_unit_id, default_report_unit_id
       FROM products WHERE id = ?`,
      [item.productId]
    );
    if (!productResult[0]?.values[0]) {
      throw new Error(`Product #${item.productId} not found.`);
    }

    const product = mapProductRow(productResult[0].values[0]);
    if (appScreenMode === 'flyerp' && !isFlyErpServiceCategory(product.category)) {
      throw new Error('flyERP invoices can only include products in the Travel Service category.');
    }
    const multiUnit = item.unitId
      ? product.multiUnits?.find((unit) => unit.id === item.unitId)
      : undefined;
    if (item.unitId && !multiUnit) {
      throw new Error(`The selected unit is not configured for ${product.name}.`);
    }
    if (multiUnit && !Number.isInteger(item.quantity)) {
      throw new Error(`Quantity for ${multiUnit.name} must be a whole number.`);
    }
    const unitsPerBase = multiUnit?.unitsPerBase ?? 1;
    const defaultUnitPrice = multiUnit
      ? multiUnit.price ?? product.retailPrice * unitsPerBase
      : product.retailPrice;
    const unitPrice =
      item.unitPrice !== undefined && Number.isFinite(item.unitPrice) && item.unitPrice >= 0
        ? Number(item.unitPrice)
        : defaultUnitPrice;
    const warrantyDuration =
      item.warrantyDuration !== undefined && Number(item.warrantyDuration) > 0
        ? Math.round(Number(item.warrantyDuration))
        : product.warrantyEnabled && (product.warrantyDuration ?? 0) > 0
          ? product.warrantyDuration
          : undefined;
    const warrantyUnit =
      warrantyDuration !== undefined
        ? normalizeWarrantyUnit(item.warrantyUnit ?? product.warrantyUnit)
        : undefined;
    resolvedItems.push({
      product,
      quantity: item.quantity,
      unitPrice,
      unitCost: Number((product.costPrice * unitsPerBase).toFixed(2)),
      lineTotal: Number((unitPrice * item.quantity).toFixed(2)),
      unitId: multiUnit?.id || '',
      unitName: multiUnit?.name || product.unit,
      unitsPerBase,
      taxRate: product.taxRate ?? getDefaultInventoryTaxRate(database),
      description: item.description ?? '',
      serialNumber: typeof item.serialNumber === 'string' ? item.serialNumber.trim() : '',
      warrantyDuration,
      warrantyUnit,
      warrantyTerms: warrantyDuration !== undefined ? (product.warrantyTerms || '') : '',
    });
    requestedQuantities.set(
      product.id,
      (requestedQuantities.get(product.id) || 0) + item.quantity * unitsPerBase
    );
    availableStocks.set(
      product.id,
      product.stock + (targetTracksInventory ? previousQuantities.get(product.id) || 0 : 0)
    );
  }

  if (tracksInventory && !settings.allowNegativeStock) {
    for (const [productId, requestedQuantity] of requestedQuantities) {
      const availableStock = availableStocks.get(productId) || 0;
      if (requestedQuantity > availableStock) {
        const product = resolvedItems.find((item) => item.product.id === productId)?.product;
        throw new Error(
          `Insufficient stock for ${product?.name || `Product #${productId}`} (${availableStock} base units available).`
        );
      }
    }
  }

  const grossTotal = Number(
    resolvedItems.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2)
  );
  const discountValue = Math.max(0, Number(input.discountValue) || 0);
  const discountAmount = discountValue > 0
    ? input.discountType === 'percent'
      ? Number(((grossTotal * Math.min(100, discountValue)) / 100).toFixed(2))
      : Number(Math.min(grossTotal, discountValue).toFixed(2))
    : 0;
  const taxBreakdown = calculateSalesTax(
    resolvedItems.map((item) => ({ amount: item.lineTotal, taxRate: item.taxRate })),
    discountAmount,
    saleTaxType
  );
  const { subtotal, taxAmount } = taxBreakdown;
  const totalTaxRates = [...new Set(resolvedItems.map((item) => item.taxRate))];
  const saleTaxRate = totalTaxRates.length === 1 ? totalTaxRates[0] : 0;
  let total = taxBreakdown.total;
  if (settings.roundTotalToFiveCents) {
    total = Number((Math.round(total * 20) / 20).toFixed(2));
  }

  const isCreditInvoice = input.paymentMethod.toUpperCase() === 'CREDIT';
  const cashReceivedAmount = Number(input.amountTendered ?? total);
  if (
    input.paymentMethod === 'Cash' &&
    (!Number.isFinite(cashReceivedAmount) || cashReceivedAmount < 0)
  ) {
    throw new Error('Cash received amount must be a non-negative number.');
  }
  const amountTendered = isCreditInvoice
    ? 0
    : input.paymentMethod === 'Cash'
      ? cashReceivedAmount
      : total;
  if (amountTendered < total && customerId === null) {
    throw new Error('Select a customer for an invoice with an outstanding balance.');
  }
  const changeDue = isCreditInvoice
    ? 0
    : input.paymentMethod === 'Cash'
      ? Number(Math.max(0, amountTendered - total).toFixed(2))
      : 0;
  const now = new Date().toISOString();
  let queuedOfflinePrint = false;

  database.run('BEGIN TRANSACTION');
  try {
    if (targetTracksInventory) {
      for (const item of target.items) {
        database.run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [
          item.quantity * (item.unitsPerBase || 1),
          now,
          item.productId,
        ]);
      }
    }
    if (tracksInventory) {
      for (const item of resolvedItems) {
        database.run('UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?', [
          item.quantity * item.unitsPerBase,
          now,
          item.product.id,
        ]);
      }
    }

    database.run('DELETE FROM sale_items WHERE sale_id = ?', [saleId]);
    const warrantyBaseDate = invoiceDate || target.createdAt;
    for (const [itemIndex, item] of resolvedItems.entries()) {
      const taxLine = taxBreakdown.lines[itemIndex];
      const warrantyExpiresAt = item.warrantyDuration
        ? computeWarrantyExpiry(warrantyBaseDate, item.warrantyDuration, item.warrantyUnit)
        : '';
      database.run(
        `INSERT INTO sale_items (
           sale_id, product_id, sku, product_name, quantity, unit_price, line_total, name_ar, description,
           unit_id, unit_name, units_per_base, tax_rate, tax_amount, discount_amount, unit_cost,
           warranty_duration, warranty_unit, warranty_expires_at, warranty_terms, serial_number
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          saleId,
          item.product.id,
          item.product.sku,
          item.product.name,
          item.quantity,
          item.unitPrice,
          item.lineTotal,
          item.product.nameAr || '',
          item.description,
          item.unitId,
          item.unitName,
          item.unitsPerBase,
          item.taxRate,
          taxLine.taxAmount,
          taxLine.discountAmount,
          item.unitCost,
          item.warrantyDuration ?? null,
          item.warrantyUnit ?? '',
          warrantyExpiresAt,
          item.warrantyTerms,
          item.serialNumber,
        ]
      );
    }

    const nextReceiptNumber =
      target.status === 'DRAFT' && nextStatus === 'COMPLETED'
        ? await createInvoiceNumber()
        : target.receiptNumber;

    database.run(
      `UPDATE sales
       SET receipt_number = ?, cashier_name = ?, customer_name = ?, customer_id = ?, invoice_date = ?, subtotal = ?, discount_type = ?, discount_value = ?,
           discount_amount = ?, tax_rate = ?, tax_type = ?, tax_amount = ?, total = ?, payment_method = ?,
           amount_tendered = ?, change_due = ?, status = ?, app_screen_mode = ?, employee_name = ?
       WHERE id = ?`,
      [
        nextReceiptNumber,
        target.cashierName,
        customerName,
        customerId,
        invoiceDate,
        subtotal,
        input.discountType,
        discountValue,
        discountAmount,
        saleTaxRate,
        saleTaxType,
        taxAmount,
        total,
        input.paymentMethod,
        amountTendered,
        changeDue,
        nextStatus,
        appScreenMode,
        input.employeeName !== undefined ? input.employeeName.trim() : (target.employeeName || ''),
        saleId,
      ]
    );

    if (nextStatus === 'COMPLETED') {
      const pendingPrints = database.exec(
        `SELECT id FROM print_queue WHERE sale_id = ? AND status = 'QUEUED'`,
        [saleId]
      );
      if (pendingPrints[0]?.values.length) {
        database.run(
          `UPDATE print_queue SET created_at = ?, total = ? WHERE sale_id = ? AND status = 'QUEUED'`,
          [now, total, saleId]
        );
        queuedOfflinePrint = true;
      } else if (!settings.printerOnline) {
        database.run(
          `INSERT INTO print_queue (sale_id, receipt_number, created_at, total, status)
           VALUES (?, ?, ?, ?, 'QUEUED')`,
          [saleId, target.receiptNumber, now, total]
        );
        queuedOfflinePrint = true;
      }
    }
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }

  saveDatabase();
  const updatedSale = (await listSales()).find((sale) => sale.id === saleId);
  if (!updatedSale) throw new Error(`Updated invoice ${target.receiptNumber} could not be loaded.`);
  return { sale: updatedSale, queuedOfflinePrint };
}

export async function deletePurchase(purchaseId: number): Promise<boolean> {
  const database = await getDb();
  const purchases = await listPurchases();
  const target = purchases.find((p) => p.id === purchaseId);
  if (!target) return false;
  const returnRes = database.exec(
    'SELECT 1 FROM purchase_return_vouchers WHERE purchase_id = ? LIMIT 1',
    [purchaseId]
  );
  if (returnRes[0]?.values.length) {
    throw new Error('Purchase invoices with returns cannot be deleted.');
  }

  const now = new Date().toISOString();
  // Reverse inventory increase: subtract quantities received
  for (const item of target.items) {
    database.run(
      'UPDATE products SET stock = MAX(0, stock - ?), updated_at = ? WHERE id = ?',
      [item.quantity, now, item.productId]
    );
  }

  database.run('DELETE FROM purchase_items WHERE purchase_id = ?', [purchaseId]);
  database.run('DELETE FROM purchases WHERE id = ?', [purchaseId]);
  rollbackLastVoucherNumberIfMatched(
    database,
    'purchase',
    target.invoiceNumber,
    new Date(target.createdAt).getFullYear()
  );

  saveDatabase();
  return true;
}

export async function updatePurchase(
  purchaseId: number,
  input: {
    invoiceNumber?: string;
    vendorId?: number;
    receivedDate?: string;
    paymentStatus?: 'PAID' | 'PENDING' | 'PARTIAL';
    paidAmount?: number;
    notes?: string;
    taxAmount?: number;
    shippingCost?: number;
    updateCostPrices?: boolean;
    items?: Array<{
      productId: number;
      quantity: number;
      unitCost: number;
    }>;
  }
): Promise<PurchaseEntry | null> {
  const database = await getDb();
  const purchases = await listPurchases();
  const target = purchases.find((p) => p.id === purchaseId);
  if (!target) return null;
  const returnRes = database.exec(
    'SELECT 1 FROM purchase_return_vouchers WHERE purchase_id = ? LIMIT 1',
    [purchaseId]
  );
  if (returnRes[0]?.values.length) {
    throw new Error('Purchase invoices with returns cannot be edited.');
  }

  const vendorId = input.vendorId === undefined ? target.vendorId : Number(input.vendorId);
  const vendorRes = database.exec('SELECT name FROM vendors WHERE id = ?', [vendorId]);
  if (!vendorRes[0]?.values[0]) {
    throw new Error('Vendor not found.');
  }
  const vendorName = String(vendorRes[0].values[0][0]);

  const invoiceNumber = input.invoiceNumber !== undefined ? input.invoiceNumber.trim() : target.invoiceNumber;
  const receivedDate = input.receivedDate !== undefined ? input.receivedDate : target.receivedDate;
  const requestedPaymentStatus =
    input.paymentStatus !== undefined ? input.paymentStatus : target.paymentStatus;
  const notes = input.notes !== undefined ? input.notes.trim() : target.notes;
  if (!invoiceNumber) throw new Error('Invoice number is required.');

  const resolvedItems: Array<{
    productId: number;
    sku: string;
    productName: string;
    quantity: number;
    unitCost: number;
    lineTotal: number;
  }> | undefined = input.items?.map((item) => {
    const productId = Number(item.productId);
    const quantity = Number(item.quantity);
    const unitCost = Number(item.unitCost);
    if (!Number.isInteger(productId) || productId <= 0) {
      throw new Error('Purchase item has an invalid product.');
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new Error('Purchase item quantity must be greater than zero.');
    }
    if (!Number.isFinite(unitCost) || unitCost < 0) {
      throw new Error('Purchase item cost must be zero or greater.');
    }
    const productRes = database.exec(
      'SELECT sku, name FROM products WHERE id = ?',
      [productId]
    );
    if (!productRes[0]?.values[0]) {
      throw new Error(`Product #${productId} not found.`);
    }
    return {
      productId,
      sku: String(productRes[0].values[0][0]),
      productName: String(productRes[0].values[0][1]),
      quantity,
      unitCost,
      lineTotal: Number((quantity * unitCost).toFixed(2)),
    };
  });
  if (resolvedItems && resolvedItems.length === 0) {
    throw new Error('Purchase entry must contain at least one item.');
  }

  const subtotal = resolvedItems
    ? Number(resolvedItems.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2))
    : target.subtotal;
  const taxAmount = input.taxAmount === undefined ? target.taxAmount : Number(input.taxAmount);
  const shippingCost = input.shippingCost === undefined ? target.shippingCost : Number(input.shippingCost);
  if (!Number.isFinite(taxAmount) || taxAmount < 0) {
    throw new Error('Tax amount must be zero or greater.');
  }
  if (!Number.isFinite(shippingCost) || shippingCost < 0) {
    throw new Error('Shipping cost must be zero or greater.');
  }
  const total = Number((subtotal + taxAmount + shippingCost).toFixed(2));
  const paidAmount = input.paidAmount !== undefined
    ? Number(input.paidAmount)
    : requestedPaymentStatus === 'PAID'
      ? total
      : requestedPaymentStatus === 'PENDING'
        ? 0
        : target.paymentStatus === 'PARTIAL'
          ? Math.min(target.paidAmount, total)
          : 0;
  if (!Number.isFinite(paidAmount) || paidAmount < 0 || paidAmount > total) {
    throw new Error('Paid amount must be between zero and the purchase total.');
  }
  const paymentStatus = input.paidAmount === undefined
    ? requestedPaymentStatus
    : getPurchasePaymentStatus(paidAmount, total, input.paymentStatus);

  const now = new Date().toISOString();
  database.run('BEGIN IMMEDIATE');
  try {
    if (resolvedItems) {
      const stockDeltas = new Map<number, number>();
      const latestCosts = new Map<number, number>();
      for (const item of target.items) {
        stockDeltas.set(
          item.productId,
          (stockDeltas.get(item.productId) || 0) - item.quantity
        );
      }
      for (const item of resolvedItems) {
        stockDeltas.set(
          item.productId,
          (stockDeltas.get(item.productId) || 0) + item.quantity
        );
        latestCosts.set(item.productId, item.unitCost);
      }

      for (const [productId, delta] of stockDeltas) {
        const productRes = database.exec('SELECT stock FROM products WHERE id = ?', [productId]);
        if (!productRes[0]?.values[0]) {
          throw new Error(`Product #${productId} not found.`);
        }
        const stock = Number(productRes[0].values[0][0]);
        const nextStock = stock + delta;
        if (nextStock < -0.000001) {
          throw new Error(`Cannot reduce product #${productId} stock below zero while editing this purchase.`);
        }
        const safeStock = Math.max(0, nextStock);
        const nextCost = latestCosts.get(productId);
        if (input.updateCostPrices && nextCost !== undefined) {
          database.run(
            'UPDATE products SET stock = ?, cost_price = ?, updated_at = ? WHERE id = ?',
            [safeStock, nextCost, now, productId]
          );
        } else {
          database.run(
            'UPDATE products SET stock = ?, updated_at = ? WHERE id = ?',
            [safeStock, now, productId]
          );
        }
      }

      database.run('DELETE FROM purchase_items WHERE purchase_id = ?', [purchaseId]);
      for (const item of resolvedItems) {
        database.run(
          `INSERT INTO purchase_items (purchase_id, product_id, sku, product_name, quantity, unit_cost, line_total)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            purchaseId,
            item.productId,
            item.sku,
            item.productName,
            item.quantity,
            item.unitCost,
            item.lineTotal,
          ]
        );
      }
    }

    database.run(
      `UPDATE purchases
       SET invoice_number = ?, vendor_id = ?, vendor_name = ?, received_date = ?,
           subtotal = ?, tax_amount = ?, shipping_cost = ?, total = ?, payment_status = ?, notes = ?, paid_amount = ?
       WHERE id = ?`,
      [
        invoiceNumber,
        vendorId,
        vendorName,
        receivedDate,
        subtotal,
        taxAmount,
        shippingCost,
        total,
        paymentStatus,
        notes,
        paidAmount,
        purchaseId,
      ]
    );
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }

  saveDatabase();
  const updatedPurchases = await listPurchases();
  return updatedPurchases.find((p) => p.id === purchaseId) || null;
}

export async function resetProductsAndVouchers(): Promise<boolean> {
  const database = await getDb();
  const tablesToClear = [
    // Products
    'product_barcodes',
    'products',
    // Sales & related vouchers
    'sale_return_items',
    'sale_returns',
    'sales_return_vouchers',
    'warranty_claims',
    'print_queue',
    'zatca_invoices',
    'sale_items',
    'sales',
    'issued_invoice_numbers',
    'sales_draft_items',
    'sales_drafts',
    'sales_order_items',
    'sales_orders',
    'sales_quotation_items',
    'sales_quotations',
    // Purchases & purchase return vouchers
    'purchase_return_items',
    'purchase_return_vouchers',
    'purchase_items',
    'purchases',
    // Cashbook, settlement & shift vouchers
    'pos_terminal_settlements',
    'bank_statement_entries',
    'cashbook_entries',
    'cashier_shifts',
  ];

  const existingTables = new Set(
    (
      database.exec(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
      )[0]?.values ?? []
    ).map((row) => String(row[0]))
  );

  database.run('PRAGMA foreign_keys = OFF');
  let transactionStarted = false;
  try {
    database.run('BEGIN IMMEDIATE');
    transactionStarted = true;

    const clearedTables: string[] = [];
    for (const table of tablesToClear) {
      if (!existingTables.has(table)) continue;
      const quoted = `"${table.replace(/"/g, '""')}"`;
      database.run(`DELETE FROM ${quoted}`);
      clearedTables.push(table);
    }

    if (clearedTables.length > 0) {
      const placeholders = clearedTables.map(() => '?').join(', ');
      database.run(
        `DELETE FROM sqlite_sequence WHERE name IN (${placeholders})`,
        clearedTables
      );
    }

    database.run('COMMIT');
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) database.run('ROLLBACK');
    throw error;
  } finally {
    database.run('PRAGMA foreign_keys = ON');
  }

  saveDatabase();
  return true;
}

export async function resetDatabase(): Promise<boolean> {
  const database = await getDb();
  const demoAccess = storedDemoAccess(database);
  const systemCode = getSystemCode(database);
  const preservedRegistrationKeys = [
    'registeredSystem',
    'registrationDetails',
    'appVersion',
    'disabledAppComponents',
    'versionComponentPolicies',
    'systemCodeBlocked',
    'demoUsername',
  ];
  const preservedRegistrationSettings: Array<[string, string]> = [];
  const regRes = database.exec(
    `SELECT key, value FROM settings WHERE key IN (${preservedRegistrationKeys.map(() => '?').join(', ')})`,
    preservedRegistrationKeys
  );
  if (regRes[0]?.values) {
    for (const row of regRes[0].values) {
      if (row[0] !== undefined && row[1] !== undefined) {
        preservedRegistrationSettings.push([String(row[0]), String(row[1])]);
      }
    }
  }
  const preservedUsers: Array<[string, string, string, string, string]> = [];
  const usersRes = database.exec(
    'SELECT username, password, role, display_name, permissions FROM users'
  );
  if (usersRes[0]?.values) {
    for (const row of usersRes[0].values) {
      if (row[0] !== undefined && row[1] !== undefined) {
        preservedUsers.push([
          String(row[0]),
          String(row[1]),
          String(row[2] ?? 'cashier'),
          String(row[3] ?? row[0]),
          String(row[4] ?? ''),
        ]);
      }
    }
  }

  database.run('PRAGMA foreign_keys = OFF');
  let transactionStarted = false;
  try {
    database.run('BEGIN IMMEDIATE');
    transactionStarted = true;
    const objects = database.exec(
      `SELECT type, name FROM sqlite_master
       WHERE type IN ('table', 'view', 'trigger')
         AND name NOT LIKE 'sqlite_%'`
    )[0]?.values ?? [];
    const quotedName = (name: unknown) =>
      `"${String(name).replace(/"/g, '""')}"`;

    for (const [type, name] of objects) {
      if (type === 'trigger' || type === 'view') {
        database.run(`DROP ${String(type).toUpperCase()} IF EXISTS ${quotedName(name)}`);
      }
    }
    for (const [type, name] of objects) {
      if (type === 'table') {
        database.run(`DROP TABLE IF EXISTS ${quotedName(name)}`);
      }
    }

    initSchema(database);
    seedInitialData(database);
    seedInventoryOptions(database);
    restoreDemoAccess(database, demoAccess, systemCode);
    for (const [key, value] of preservedRegistrationSettings) {
      database.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value]);
    }
    for (const [username, password, role, displayName, permissions] of preservedUsers) {
      database.run(
        `INSERT OR REPLACE INTO users (username, password, role, display_name, permissions)
         VALUES (?, ?, ?, ?, ?)`,
        [username, password, role, displayName, permissions]
      );
    }
    database.run('DELETE FROM sqlite_sequence');
    database.run('COMMIT');
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) database.run('ROLLBACK');
    throw error;
  } finally {
    database.run('PRAGMA foreign_keys = ON');
  }

  saveDatabase();

  return true;
}

export async function backupDatabase(): Promise<Buffer> {
  const database = await getDb();
  const data = database.export();
  return Buffer.from(data);
}

export async function restoreDatabase(fileBuffer: Buffer): Promise<boolean> {
  // Validate that the buffer is at least 16 bytes and starts with 'SQLite format 3\0'
  if (fileBuffer.length < 16) {
    throw new Error('Invalid SQLite file: file is too small.');
  }

  const header = fileBuffer.subarray(0, 16).toString('utf-8');
  if (!header.startsWith('SQLite format 3')) {
    throw new Error('Invalid SQLite file format. Must be a valid SQLite database.');
  }

  const database = await getDb();
  const demoAccess = storedDemoAccess(database);

  // Close existing DB handle cleanly before overwriting pos.sqlite + clearing WAL sidecars
  try {
    database.close();
  } catch {
    // Continue even if close fails
  }
  db = null;

  const newDb = await openSqliteFromBuffer(fileBuffer, DB_PATH);

  // Verify basic tables exist or init schema if needed
  initSchema(newDb);

  // Replace active database
  db = newDb;
  const systemCode = getSystemCode(newDb);
  restoreDemoAccess(newDb, demoAccess, systemCode);
  saveDatabase();

  return true;
}

export interface ImportProductRow {
  sku: string;
  barcode?: string;
  name: string;
  nameAr?: string;
  name_ar?: string;
  category: ProductCategory;
  costPrice: number;
  retailPrice: number;
  taxRate?: number;
  stock: number;
  reorderLevel?: number;
  unit?: string;
  enableFlavors?: boolean;
  flavors?: ProductFlavor[];
}

export async function importProducts(
  rows: ImportProductRow[]
): Promise<{ imported: number; updated: number; errors: string[] }> {
  const database = await getDb();
  const now = new Date().toISOString();
  let imported = 0;
  let updated = 0;
  const errors: string[] = [];

  const existingProducts = await listProducts();
  const skuMap = new Map(existingProducts.map((p) => [p.sku.toLowerCase(), p]));
  const barcodeMap = new Map(
    existingProducts.flatMap((product) => [
      [product.barcode.toLowerCase(), product] as const,
      ...(product.multiUnits || [])
        .filter((unit) => unit.barcode)
        .map((unit) => [unit.barcode.toLowerCase(), product] as const),
      ...(product.additionalBarcodes || [])
        .map((entry) => [entry.barcode.toLowerCase(), product] as const),
    ])
  );

  database.run('BEGIN TRANSACTION');
  try {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      try {
        const sku = (row.sku || '').trim();
        let name = (row.name || '').trim();
        const nameAr = (row.nameAr || row.name_ar || '').trim();
        if (!name && nameAr) {
          name = nameAr;
        }
        if (!sku || !name) {
          errors.push(`Row ${i + 1}: SKU and Name are required.`);
          continue;
        }
        const barcode = (row.barcode || '').trim();
        const category = (row.category || '').trim() as ProductCategory;
        const costPrice = Math.max(0, Number(row.costPrice) || 0);
        const retailPrice = Math.max(0, Number(row.retailPrice) || 0);
        const hasTaxRate = row.taxRate !== undefined && row.taxRate !== null &&
          String(row.taxRate).trim() !== '';
        const taxRate = hasTaxRate ? Number(row.taxRate) : getDefaultInventoryTaxRate(database);
        if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
          throw new Error('Tax rate must be a number between 0 and 100.');
        }
        const stock = Number(row.stock) || 0;
        const reorderLevel = Math.max(0, Number(row.reorderLevel ?? 5));
        const unit = (row.unit || 'ea').trim();
        const hasFlavorsField = Array.isArray(row.flavors) || row.enableFlavors !== undefined;
        const normalizedFlavors = normalizeProductFlavors(row.flavors);
        const importedEnableFlavors =
          normalizedFlavors.length > 0 ? 1 : row.enableFlavors === true ? 1 : 0;

        const existing =
          skuMap.get(sku.toLowerCase()) || (barcode ? barcodeMap.get(barcode.toLowerCase()) : undefined);
        validateProductSku(database, existing?.id ?? null, sku);
        validateProductBarcodes(
          database,
          existing?.id ?? null,
          barcode,
          existing?.multiUnits || [],
          existing?.additionalBarcodes || []
        );
        if (existing) {
          // Update existing product (update Arabic name, prices, tax rate, flavors if provided, and details)
          const nextEnableFlavors = hasFlavorsField
            ? importedEnableFlavors
            : existing.enableFlavors
              ? 1
              : 0;
          const nextFlavorsJson = hasFlavorsField
            ? JSON.stringify(normalizedFlavors)
            : JSON.stringify(existing.flavors || []);
          database.run(
            `UPDATE products SET name = ?, name_ar = ?, category = ?, cost_price = ?, retail_price = ?, tax_rate = ?, stock = ?, reorder_level = ?, unit = ?, barcode = ?, enable_flavors = ?, flavors = ?, updated_at = ? WHERE id = ?`,
            [
              name,
              nameAr || existing.nameAr || '',
              category,
              costPrice,
              retailPrice,
              taxRate,
              stock,
              reorderLevel,
              unit,
              barcode,
              nextEnableFlavors,
              nextFlavorsJson,
              now,
              existing.id,
            ]
          );
          updated++;
        } else {
          // Insert new product
          database.run(
            `INSERT INTO products (sku, barcode, name, name_ar, category, cost_price, retail_price, tax_rate, stock, reorder_level, unit, enable_flavors, flavors, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              sku,
              barcode,
              name,
              nameAr,
              category,
              costPrice,
              retailPrice,
              taxRate,
              stock,
              reorderLevel,
              unit,
              importedEnableFlavors,
              JSON.stringify(normalizedFlavors),
              now,
            ]
          );
          imported++;
        }
        database.run(
          'INSERT OR IGNORE INTO inventory_options (type, value) VALUES (?, ?)',
          ['taxRate', String(taxRate)]
        );
      } catch (err) {
        errors.push(`Row ${i + 1} (${row.sku || 'Unknown'}): ${(err as Error).message}`);
      }
    }
    database.run('COMMIT');
  } catch (err) {
    database.run('ROLLBACK');
    throw err;
  }

  saveDatabase();
  return { imported, updated, errors };
}

// --- ZATCA Phase 2 Persistence Helpers ---

export interface ZatcaDeviceConfigRow {
  egsUuid: string;
  environment: 'sandbox' | 'simulation' | 'production';
  businessCategory: string;
  privateKeyEnc: string;
  publicKeyPem: string;
  csrBase64: string;
  complianceCsid: string;
  complianceSecretEnc: string;
  complianceRequestId: string;
  complianceChecksPassed: boolean;
  productionCsid: string;
  productionSecretEnc: string;
  certificateExpiresAt: string | null;
  lastIcv: number;
  lastPih: string;
  onboardedAt: string | null;
  updatedAt: string;
}

export interface ZatcaInvoiceRow {
  id: number;
  documentType: 'SALE' | 'SALES_RETURN' | 'DEBIT_NOTE';
  documentId: number;
  invoiceNumber: string;
  uuid: string;
  invoiceTypeCode: '388' | '381' | '383';
  invoiceSubtype: '0100000' | '0200000';
  icv: number;
  pih: string;
  invoiceHash: string;
  xmlSigned: string;
  xmlCleared: string;
  qrPhase2: string;
  submissionStatus: 'PENDING' | 'REPORTED' | 'CLEARED' | 'WARNING' | 'REJECTED' | 'FAILED';
  zatcaWarningsJson: string;
  zatcaErrorsJson: string;
  retryCount: number;
  submittedAt: string | null;
  createdAt: string;
}

function queryAllZatcaRows(
  database: Database,
  sql: string,
  params: (string | number | null)[] = []
): Record<string, unknown>[] {
  const result = database.exec(sql, params);
  if (!result.length) return [];
  const { columns, values } = result[0];
  return values.map((row) => {
    const obj: Record<string, unknown> = {};
    columns.forEach((col, index) => {
      obj[col] = row[index];
    });
    return obj;
  });
}

function queryOneZatcaRow(
  database: Database,
  sql: string,
  params: (string | number | null)[] = []
): Record<string, unknown> | null {
  return queryAllZatcaRows(database, sql, params)[0] || null;
}

export async function getZatcaDeviceConfig(): Promise<ZatcaDeviceConfigRow | null> {
  const database = await getDb();
  const row = queryOneZatcaRow(database, 'SELECT * FROM zatca_device_config WHERE id = 1');
  if (!row) return null;
  const env = row.environment === 'simulation' || row.environment === 'production'
    ? row.environment
    : 'sandbox';
  return {
    egsUuid: String(row.egs_uuid || ''),
    environment: env,
    businessCategory: String(row.business_category || 'Retail'),
    privateKeyEnc: String(row.private_key_enc || ''),
    publicKeyPem: String(row.public_key_pem || ''),
    csrBase64: String(row.csr_base64 || ''),
    complianceCsid: String(row.compliance_csid || ''),
    complianceSecretEnc: String(row.compliance_secret_enc || ''),
    complianceRequestId: String(row.compliance_request_id || ''),
    complianceChecksPassed: Number(row.compliance_checks_passed || 0) === 1,
    productionCsid: String(row.production_csid || ''),
    productionSecretEnc: String(row.production_secret_enc || ''),
    certificateExpiresAt: typeof row.certificate_expires_at === 'string' ? row.certificate_expires_at : null,
    lastIcv: Number(row.last_icv || 0),
    lastPih: String(
      row.last_pih ||
      'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ=='
    ),
    onboardedAt: typeof row.onboarded_at === 'string' ? row.onboarded_at : null,
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

export async function saveZatcaDeviceConfig(config: ZatcaDeviceConfigRow): Promise<ZatcaDeviceConfigRow> {
  const database = await getDb();
  const now = new Date().toISOString();
  database.run(
    `INSERT INTO zatca_device_config (
      id, egs_uuid, environment, business_category, private_key_enc, public_key_pem,
      csr_base64, compliance_csid, compliance_secret_enc, compliance_request_id,
      compliance_checks_passed, production_csid, production_secret_enc,
      certificate_expires_at, last_icv, last_pih, onboarded_at, updated_at
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      egs_uuid = excluded.egs_uuid,
      environment = excluded.environment,
      business_category = excluded.business_category,
      private_key_enc = excluded.private_key_enc,
      public_key_pem = excluded.public_key_pem,
      csr_base64 = excluded.csr_base64,
      compliance_csid = excluded.compliance_csid,
      compliance_secret_enc = excluded.compliance_secret_enc,
      compliance_request_id = excluded.compliance_request_id,
      compliance_checks_passed = excluded.compliance_checks_passed,
      production_csid = excluded.production_csid,
      production_secret_enc = excluded.production_secret_enc,
      certificate_expires_at = excluded.certificate_expires_at,
      last_icv = excluded.last_icv,
      last_pih = excluded.last_pih,
      onboarded_at = excluded.onboarded_at,
      updated_at = excluded.updated_at`,
    [
      config.egsUuid,
      config.environment,
      config.businessCategory,
      config.privateKeyEnc,
      config.publicKeyPem,
      config.csrBase64,
      config.complianceCsid,
      config.complianceSecretEnc,
      config.complianceRequestId,
      config.complianceChecksPassed ? 1 : 0,
      config.productionCsid,
      config.productionSecretEnc,
      config.certificateExpiresAt,
      config.lastIcv,
      config.lastPih,
      config.onboardedAt,
      now,
    ]
  );
  saveDatabase();
  return (await getZatcaDeviceConfig())!;
}

const ZATCA_XML_ROOT = path.join(DATA_DIR, 'zatca-xml');

function writeZatcaXmlToDisk(
  xml: string,
  invoiceNumber: string,
  documentType: string,
  documentId: number,
  kind: 'signed' | 'cleared',
  isoDate: string
): string {
  if (!xml) return '';
  if (xml.startsWith('file:')) return xml;
  try {
    const monthFolder = /^\d{4}-\d{2}/.test(isoDate)
      ? isoDate.slice(0, 7)
      : new Date().toISOString().slice(0, 7);
    const dir = path.join(ZATCA_XML_ROOT, monthFolder);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const safeInvoice = (invoiceNumber || 'doc').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const fileName = `${safeInvoice}-${documentType.toLowerCase()}-${documentId}-${kind}.xml.gz`;
    const fullPath = path.join(dir, fileName);
    fs.writeFileSync(fullPath, gzipSync(Buffer.from(xml, 'utf8')));
    return `file:${monthFolder}/${fileName}`;
  } catch (error) {
    console.warn('Could not write gzipped ZATCA XML to disk; falling back to inline DB column:', error);
    return xml;
  }
}

function readZatcaXmlFromStorage(storedValue: string): string {
  if (!storedValue || !storedValue.startsWith('file:')) return storedValue;
  const relPath = storedValue.slice('file:'.length).replace(/\\/g, '/');
  const resolved = path.resolve(ZATCA_XML_ROOT, relPath);
  const rootWithSep = ZATCA_XML_ROOT.endsWith(path.sep) ? ZATCA_XML_ROOT : `${ZATCA_XML_ROOT}${path.sep}`;
  if (!resolved.startsWith(rootWithSep)) return '';
  try {
    if (!fs.existsSync(resolved)) return '';
    return gunzipSync(fs.readFileSync(resolved)).toString('utf8');
  } catch {
    return '';
  }
}

function mapZatcaInvoiceRow(row: Record<string, unknown>): ZatcaInvoiceRow {
  return {
    id: Number(row.id),
    documentType: (row.document_type as ZatcaInvoiceRow['documentType']) || 'SALE',
    documentId: Number(row.document_id),
    invoiceNumber: String(row.invoice_number || ''),
    uuid: String(row.uuid || ''),
    invoiceTypeCode: (row.invoice_type_code as ZatcaInvoiceRow['invoiceTypeCode']) || '388',
    invoiceSubtype: (row.invoice_subtype as ZatcaInvoiceRow['invoiceSubtype']) || '0200000',
    icv: Number(row.icv || 0),
    pih: String(row.pih || ''),
    invoiceHash: String(row.invoice_hash || ''),
    xmlSigned: readZatcaXmlFromStorage(String(row.xml_signed || '')),
    xmlCleared: readZatcaXmlFromStorage(String(row.xml_cleared || '')),
    qrPhase2: String(row.qr_phase2 || ''),
    submissionStatus: (row.submission_status as ZatcaInvoiceRow['submissionStatus']) || 'PENDING',
    zatcaWarningsJson: String(row.zatca_warnings_json || '[]'),
    zatcaErrorsJson: String(row.zatca_errors_json || '[]'),
    retryCount: Number(row.retry_count || 0),
    submittedAt: typeof row.submitted_at === 'string' ? row.submitted_at : null,
    createdAt: String(row.created_at || ''),
  };
}

export async function getZatcaInvoiceByDocument(
  documentType: ZatcaInvoiceRow['documentType'],
  documentId: number
): Promise<ZatcaInvoiceRow | null> {
  const database = await getDb();
  const row = queryOneZatcaRow(
    database,
    'SELECT * FROM zatca_invoices WHERE document_type = ? AND document_id = ?',
    [documentType, documentId]
  );
  return row ? mapZatcaInvoiceRow(row) : null;
}

export async function getZatcaInvoiceById(id: number): Promise<ZatcaInvoiceRow | null> {
  const database = await getDb();
  const row = queryOneZatcaRow(
    database,
    'SELECT * FROM zatca_invoices WHERE id = ?',
    [id]
  );
  return row ? mapZatcaInvoiceRow(row) : null;
}

export async function listZatcaInvoices(limit = 200): Promise<ZatcaInvoiceRow[]> {
  const database = await getDb();
  return queryAllZatcaRows(
    database,
    'SELECT * FROM zatca_invoices ORDER BY id DESC LIMIT ?',
    [limit]
  ).map(mapZatcaInvoiceRow);
}

export async function getPendingZatcaReports(limit = 50): Promise<ZatcaInvoiceRow[]> {
  const database = await getDb();
  return queryAllZatcaRows(
    database,
    `SELECT * FROM zatca_invoices
     WHERE submission_status IN ('PENDING', 'FAILED')
     ORDER BY id ASC LIMIT ?`,
    [limit]
  ).map(mapZatcaInvoiceRow);
}

export async function saveZatcaInvoiceRecord(
  input: Omit<ZatcaInvoiceRow, 'id' | 'createdAt'>
): Promise<ZatcaInvoiceRow> {
  const database = await getDb();
  const now = new Date().toISOString();
  const storedXmlSigned = writeZatcaXmlToDisk(
    input.xmlSigned,
    input.invoiceNumber,
    input.documentType,
    input.documentId,
    'signed',
    now
  );
  const storedXmlCleared = writeZatcaXmlToDisk(
    input.xmlCleared,
    input.invoiceNumber,
    input.documentType,
    input.documentId,
    'cleared',
    now
  );
  database.run(
    `INSERT INTO zatca_invoices (
      document_type, document_id, invoice_number, uuid, invoice_type_code,
      invoice_subtype, icv, pih, invoice_hash, xml_signed, xml_cleared,
      qr_phase2, submission_status, zatca_warnings_json, zatca_errors_json,
      retry_count, submitted_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(document_type, document_id) DO UPDATE SET
      xml_cleared = excluded.xml_cleared,
      qr_phase2 = excluded.qr_phase2,
      submission_status = excluded.submission_status,
      zatca_warnings_json = excluded.zatca_warnings_json,
      zatca_errors_json = excluded.zatca_errors_json,
      retry_count = excluded.retry_count,
      submitted_at = excluded.submitted_at`,
    [
      input.documentType,
      input.documentId,
      input.invoiceNumber,
      input.uuid,
      input.invoiceTypeCode,
      input.invoiceSubtype,
      input.icv,
      input.pih,
      input.invoiceHash,
      storedXmlSigned,
      storedXmlCleared,
      input.qrPhase2,
      input.submissionStatus,
      input.zatcaWarningsJson,
      input.zatcaErrorsJson,
      input.retryCount,
      input.submittedAt,
      now,
    ]
  );
  saveDatabase();
  return (await getZatcaInvoiceByDocument(input.documentType, input.documentId))!;
}

export async function updateZatcaInvoiceSubmission(
  id: number,
  patch: {
    submissionStatus: ZatcaInvoiceRow['submissionStatus'];
    xmlCleared?: string;
    zatcaWarningsJson: string;
    zatcaErrorsJson: string;
    retryCount: number;
    submittedAt: string | null;
  }
): Promise<ZatcaInvoiceRow | null> {
  const database = await getDb();
  const existing = queryOneZatcaRow(
    database,
    'SELECT document_type, document_id, invoice_number, created_at FROM zatca_invoices WHERE id = ?',
    [id]
  );
  const storedCleared = patch.xmlCleared && existing
    ? writeZatcaXmlToDisk(
        patch.xmlCleared,
        String(existing.invoice_number || ''),
        String(existing.document_type || 'SALE'),
        Number(existing.document_id || id),
        'cleared',
        String(existing.created_at || new Date().toISOString())
      )
    : patch.xmlCleared || '';
  database.run(
    `UPDATE zatca_invoices
     SET submission_status = ?,
         xml_cleared = COALESCE(NULLIF(?, ''), xml_cleared),
         zatca_warnings_json = ?,
         zatca_errors_json = ?,
         retry_count = ?,
         submitted_at = ?
     WHERE id = ?`,
    [
      patch.submissionStatus,
      storedCleared,
      patch.zatcaWarningsJson,
      patch.zatcaErrorsJson,
      patch.retryCount,
      patch.submittedAt,
      id,
    ]
  );
  saveDatabase();
  return getZatcaInvoiceById(id);
}

// ----------------- LINKED LAN TERMINALS (MULTI-TERMINAL REGISTRY) -----------------

export interface LinkedTerminalRecord {
  clientSystemCode: string;
  terminalName: string;
  status: 'active' | 'blocked' | 'pending';
  activationKeyHash: string;
  activatedAt: string;
  lastSeenAt: string | null;
  lastIp: string;
  screenMode: string;
  shellVersion: string;
  licenseType: 'registered' | 'demo';
  expiresAt: string | null;
}

function mapLinkedTerminalRow(row: unknown[]): LinkedTerminalRecord {
  const rawStatus = String(row[2] || 'active');
  const status: LinkedTerminalRecord['status'] =
    rawStatus === 'blocked' ? 'blocked' : rawStatus === 'pending' ? 'pending' : 'active';
  const licenseType: LinkedTerminalRecord['licenseType'] =
    String(row[9] || '') === 'demo' ? 'demo' : 'registered';
  return {
    clientSystemCode: String(row[0] || ''),
    terminalName: String(row[1] || ''),
    status,
    activationKeyHash: String(row[3] || ''),
    activatedAt: String(row[4] || ''),
    lastSeenAt: row[5] ? String(row[5]) : null,
    lastIp: String(row[6] || ''),
    screenMode: String(row[7] || 'pos'),
    shellVersion: String(row[8] || ''),
    licenseType,
    expiresAt: row[10] ? String(row[10]) : null,
  };
}

export async function listLinkedTerminals(): Promise<LinkedTerminalRecord[]> {
  const database = await getDb();
  const res = database.exec(
    `SELECT client_system_code, terminal_name, status, activation_key_hash,
            activated_at, last_seen_at, last_ip, screen_mode, shell_version,
            license_type, expires_at
     FROM linked_terminals
     ORDER BY activated_at DESC`
  );
  if (!res[0]) return [];
  return res[0].values.map(mapLinkedTerminalRow);
}

export async function getLinkedTerminal(
  clientSystemCode: string
): Promise<LinkedTerminalRecord | null> {
  const code = clientSystemCode.trim().toUpperCase();
  if (!code) return null;
  const database = await getDb();
  const res = database.exec(
    `SELECT client_system_code, terminal_name, status, activation_key_hash,
            activated_at, last_seen_at, last_ip, screen_mode, shell_version,
            license_type, expires_at
     FROM linked_terminals
     WHERE client_system_code = ?`,
    [code]
  );
  const row = res[0]?.values[0];
  return row ? mapLinkedTerminalRow(row) : null;
}

export async function upsertLinkedTerminal(input: {
  clientSystemCode: string;
  terminalName?: string;
  status?: LinkedTerminalRecord['status'];
  activationKeyHash?: string;
  lastIp?: string;
  screenMode?: string;
  shellVersion?: string;
  licenseType?: LinkedTerminalRecord['licenseType'];
  expiresAt?: string | null;
}): Promise<LinkedTerminalRecord> {
  const code = input.clientSystemCode.trim().toUpperCase();
  if (!code) throw new Error('Client System Code is required.');
  const database = await getDb();
  const now = new Date().toISOString();
  const existing = await getLinkedTerminal(code);
  const terminalName = (input.terminalName ?? existing?.terminalName ?? '').trim() || `Counter ${code.slice(-4)}`;
  const status = input.status ?? existing?.status ?? 'active';
  const activationKeyHash = input.activationKeyHash ?? existing?.activationKeyHash ?? '';
  const activatedAt = existing?.activatedAt || now;
  const lastSeenAt = existing?.lastSeenAt || now;
  const lastIp = input.lastIp ?? existing?.lastIp ?? '';
  const screenMode = input.screenMode ?? existing?.screenMode ?? 'pos';
  const shellVersion = input.shellVersion ?? existing?.shellVersion ?? '';
  const licenseType = input.licenseType ?? existing?.licenseType ?? 'registered';
  const expiresAt = input.expiresAt !== undefined ? input.expiresAt : (existing?.expiresAt ?? null);

  database.run(
    `INSERT INTO linked_terminals (
      client_system_code, terminal_name, status, activation_key_hash,
      activated_at, last_seen_at, last_ip, screen_mode, shell_version,
      license_type, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(client_system_code) DO UPDATE SET
      terminal_name = excluded.terminal_name,
      status = excluded.status,
      activation_key_hash = COALESCE(NULLIF(excluded.activation_key_hash, ''), linked_terminals.activation_key_hash),
      last_seen_at = COALESCE(excluded.last_seen_at, linked_terminals.last_seen_at),
      last_ip = COALESCE(NULLIF(excluded.last_ip, ''), linked_terminals.last_ip),
      screen_mode = COALESCE(NULLIF(excluded.screen_mode, ''), linked_terminals.screen_mode),
      shell_version = COALESCE(NULLIF(excluded.shell_version, ''), linked_terminals.shell_version),
      license_type = excluded.license_type,
      expires_at = excluded.expires_at`,
    [
      code,
      terminalName,
      status,
      activationKeyHash,
      activatedAt,
      lastSeenAt,
      lastIp,
      screenMode,
      shellVersion,
      licenseType,
      expiresAt,
    ]
  );
  saveDatabase();
  return (await getLinkedTerminal(code))!;
}

export async function setLinkedTerminalStatus(
  clientSystemCode: string,
  status: LinkedTerminalRecord['status'],
  terminalName?: string
): Promise<LinkedTerminalRecord | null> {
  const code = clientSystemCode.trim().toUpperCase();
  const existing = await getLinkedTerminal(code);
  if (!existing) return null;
  const database = await getDb();
  database.run(
    `UPDATE linked_terminals
     SET status = ?,
         terminal_name = ?
     WHERE client_system_code = ?`,
    [status, terminalName?.trim() || existing.terminalName, code]
  );
  saveDatabase();
  return getLinkedTerminal(code);
}

export async function removeLinkedTerminal(clientSystemCode: string): Promise<boolean> {
  const code = clientSystemCode.trim().toUpperCase();
  const existing = await getLinkedTerminal(code);
  if (!existing) return false;
  const database = await getDb();
  database.run('DELETE FROM linked_terminals WHERE client_system_code = ?', [code]);
  saveDatabase();
  return true;
}

export async function recordTerminalHeartbeat(
  clientSystemCode: string,
  patch: {
    terminalName?: string;
    lastIp?: string;
    screenMode?: string;
    shellVersion?: string;
  }
): Promise<void> {
  const code = clientSystemCode.trim().toUpperCase();
  if (!code) return;
  const database = await getDb();
  const now = new Date().toISOString();
  database.run(
    `UPDATE linked_terminals
     SET last_seen_at = ?,
         last_ip = COALESCE(NULLIF(?, ''), last_ip),
         terminal_name = COALESCE(NULLIF(?, ''), terminal_name),
         screen_mode = COALESCE(NULLIF(?, ''), screen_mode),
         shell_version = COALESCE(NULLIF(?, ''), shell_version)
     WHERE client_system_code = ?`,
    [
      now,
      patch.lastIp || '',
      patch.terminalName?.trim() || '',
      patch.screenMode || '',
      patch.shellVersion || '',
      code,
    ]
  );
  saveDatabase();
}

export async function syncLinkedTerminalsFromPortal(
  portalEntries: Array<{
    clientSystemCode: string;
    terminalName?: string;
    status: 'pending' | 'active' | 'blocked';
  }>
): Promise<void> {
  const database = await getDb();
  const existing = await listLinkedTerminals();
  const existingMap = new Map(existing.map((entry) => [entry.clientSystemCode, entry]));
  const portalCodes = new Set<string>();

  for (const entry of portalEntries) {
    const code = entry.clientSystemCode.trim().toUpperCase();
    if (!code) continue;
    portalCodes.add(code);
    const current = existingMap.get(code);
    if (current) {
      if (current.status !== entry.status || (entry.terminalName && current.terminalName !== entry.terminalName)) {
        database.run(
          `UPDATE linked_terminals
           SET status = ?,
               terminal_name = COALESCE(NULLIF(?, ''), terminal_name)
           WHERE client_system_code = ?`,
          [entry.status, entry.terminalName?.trim() || '', code]
        );
      }
    } else if (entry.status === 'active' || entry.status === 'blocked') {
      database.run(
        `INSERT INTO linked_terminals (
          client_system_code, terminal_name, status, activation_key_hash,
          activated_at, last_seen_at, last_ip, screen_mode, shell_version
        ) VALUES (?, ?, ?, '', ?, NULL, '', 'pos', '')`,
        [code, entry.terminalName?.trim() || `Counter ${code.slice(-4)}`, entry.status, new Date().toISOString()]
      );
    }
  }

  // Note: Do not auto-block terminals absent from legacy `additionalSystems` because
  // additional terminals can now be registered directly under the Business Serial
  // (`registeredSystems`) or Demo (`demoLicenses`) and are verified per-terminal.
  saveDatabase();
}

// ----------------- HIGH-VOLUME PAGINATION & DASHBOARD AGGREGATES -----------------

export interface ListSalesPageOptions {
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  status?: string;
  page?: number;
  limit?: number;
}

export async function listSalesPage(options: ListSalesPageOptions): Promise<{
  items: Sale[];
  total: number;
  page: number;
  limit: number;
}> {
  const database = await getDb();
  const page = Math.max(1, Math.floor(Number(options.page) || 1));
  const limit = Math.min(500, Math.max(1, Math.floor(Number(options.limit) || 100)));
  const offset = (page - 1) * limit;

  const whereClauses: string[] = [];
  const params: Array<string | number> = [];

  if (options.dateFrom) {
    whereClauses.push('COALESCE(invoice_date, substr(created_at, 1, 10)) >= ?');
    params.push(options.dateFrom);
  }
  if (options.dateTo) {
    whereClauses.push('COALESCE(invoice_date, substr(created_at, 1, 10)) <= ?');
    params.push(options.dateTo);
  }
  if (options.status && options.status !== 'ALL') {
    whereClauses.push('status = ?');
    params.push(options.status);
  }
  if (options.search?.trim()) {
    const pattern = `%${options.search.trim().toLowerCase()}%`;
    whereClauses.push(
      '(LOWER(receipt_number) LIKE ? OR LOWER(customer_name) LIKE ? OR LOWER(cashier_name) LIKE ?)'
    );
    params.push(pattern, pattern, pattern);
  }

  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const countRes = database.exec(`SELECT COUNT(*) FROM sales ${whereSql}`, params);
  const total = Number(countRes[0]?.values[0]?.[0] || 0);
  if (total === 0) {
    return { items: [], total: 0, page, limit };
  }

  const salesRes = database.exec(
    `SELECT id, receipt_number, created_at, cashier_name, customer_name,
            subtotal, discount_type, discount_value, discount_amount,
            tax_rate, tax_amount, total, payment_method,
            amount_tendered, change_due, status, tax_type, customer_id, invoice_date,
            app_screen_mode, employee_name, order_type
     FROM sales
     ${whereSql}
     ORDER BY id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  const saleRows = salesRes[0]?.values || [];
  if (!saleRows.length) {
    return { items: [], total, page, limit };
  }

  const saleIds = saleRows.map((row) => Number(row[0]));
  const placeholders = saleIds.map(() => '?').join(',');

  const itemsRes = database.exec(
    `SELECT si.id, si.sale_id, si.product_id, si.sku, si.product_name, si.quantity,
            si.unit_price, si.line_total, si.name_ar, si.unit_id, si.unit_name,
            si.units_per_base, si.tax_rate, si.tax_amount, si.discount_amount,
            p.tax_rate AS product_tax_rate, si.description,
            si.warranty_duration, si.warranty_unit, si.warranty_expires_at, si.warranty_terms, si.serial_number, p.unit AS base_unit
     FROM sale_items si
     LEFT JOIN products p ON p.id = si.product_id
     WHERE si.sale_id IN (${placeholders})
     ORDER BY si.id ASC`,
    saleIds
  );

  const itemsBySale = new Map<number, SaleItem[]>();
  const itemIds: number[] = [];
  for (const row of itemsRes[0]?.values || []) {
    const itemId = Number(row[0]);
    itemIds.push(itemId);
    const item: SaleItem = {
      id: itemId,
      saleId: Number(row[1]),
      productId: Number(row[2]),
      sku: String(row[3]),
      productName: String(row[4]),
      description: row[16] ? String(row[16]) : undefined,
      quantity: Number(row[5]),
      unitPrice: Number(row[6]),
      lineTotal: Number(row[7]),
      nameAr: row[8] ? String(row[8]) : undefined,
      unitId: row[9] ? String(row[9]) : undefined,
      unitName: row[10] ? String(row[10]) : undefined,
      unitsPerBase: Number(row[11] || 1),
      taxRate:
        row[12] !== null && row[12] !== undefined
          ? Number(row[12])
          : row[15] !== null && row[15] !== undefined
            ? Number(row[15])
            : undefined,
      taxAmount: row[13] === null || row[13] === undefined ? undefined : Number(row[13]),
      discountAmount: row[14] === null || row[14] === undefined ? undefined : Number(row[14]),
      warrantyDuration: row[17] !== null && row[17] !== undefined ? Number(row[17]) : undefined,
      warrantyUnit: row[18] ? normalizeWarrantyUnit(row[18]) : undefined,
      warrantyExpiresAt: row[19] ? String(row[19]) : undefined,
      warrantyTerms: row[20] ? String(row[20]) : undefined,
      serialNumber: row[21] ? String(row[21]) : undefined,
      baseUnit: row[22] ? String(row[22]) : undefined,
    };
    const list = itemsBySale.get(item.saleId) || [];
    list.push(item);
    itemsBySale.set(item.saleId, list);
  }

  if (itemIds.length) {
    const itemPlaceholders = itemIds.map(() => '?').join(',');
    const returnedRes = database.exec(
      `SELECT sale_item_id, SUM(returned_quantity)
       FROM sale_return_items
       WHERE sale_item_id IN (${itemPlaceholders})
       GROUP BY sale_item_id`,
      itemIds
    );
    const returnedMap = new Map<number, number>();
    for (const row of returnedRes[0]?.values || []) {
      returnedMap.set(Number(row[0]), Number(row[1]));
    }
    for (const list of itemsBySale.values()) {
      for (const item of list) {
        item.returnedQuantity = returnedMap.get(item.id) || 0;
      }
    }
  }

  const returnTotalsRes = database.exec(
    `SELECT sale_id, SUM(refund_amount), SUM(tax_refund_amount)
     FROM sale_returns
     WHERE sale_id IN (${placeholders})
     GROUP BY sale_id`,
    saleIds
  );
  const returnTotals = new Map<number, number>();
  const returnTaxTotals = new Map<number, number>();
  for (const row of returnTotalsRes[0]?.values || []) {
    returnTotals.set(Number(row[0]), Number(row[1]));
    returnTaxTotals.set(Number(row[0]), Number(row[2]));
  }

  const returnPaymentsRes = database.exec(
    `SELECT DISTINCT sale_id, payment_method
     FROM sale_returns
     WHERE sale_id IN (${placeholders})`,
    saleIds
  );
  const returnPaymentMethods = new Map<number, PaymentMethod[]>();
  for (const row of returnPaymentsRes[0]?.values || []) {
    const saleId = Number(row[0]);
    const method = String(row[1] || '').trim();
    if (!method) continue;
    const methods = returnPaymentMethods.get(saleId) || [];
    methods.push(method);
    returnPaymentMethods.set(saleId, methods);
  }

  const items: Sale[] = saleRows.map((row) => {
    const id = Number(row[0]);
    const saleItems = itemsBySale.get(id) || [];
    const returnedQuantity = saleItems.reduce((sum, item) => sum + (item.returnedQuantity || 0), 0);
    const totalQuantity = saleItems.reduce((sum, item) => sum + item.quantity, 0);
    return {
      id,
      receiptNumber: String(row[1]),
      createdAt: String(row[2]),
      cashierName: String(row[3]),
      employeeName: row[20] ? String(row[20]) : undefined,
      orderType:
        row[21] === 'dine_in' || row[21] === 'take_away' || row[21] === 'delivery'
          ? row[21]
          : undefined,
      deliveryPlatformId: row[22] ? String(row[22]) : undefined,
      deliveryPlatformName: row[23] ? String(row[23]) : undefined,
      deliveryOrderRef: row[24] ? String(row[24]) : undefined,
      deliveryCommissionPercent: row[25] ? Number(row[25]) : undefined,
      deliveryCommissionAmount: row[26] ? Number(row[26]) : undefined,
      deliveryCommissionVatAmount: row[27] ? Number(row[27]) : undefined,
      tableName: row[28] ? String(row[28]) : undefined,
      waiterName: row[29] ? String(row[29]) : undefined,
      customerName: String(row[4]),
      customerId: row[17] === null || row[17] === undefined ? null : Number(row[17]),
      invoiceDate: String(row[18] || String(row[2]).slice(0, 10)),
      appScreenMode:
        row[19] === 'rpos' || row[19] === 'erp' || row[19] === 'flyerp' ? row[19] : 'pos',
      subtotal: Number(row[5]),
      discountType: String(row[6]) === 'percent' ? 'percent' : 'fixed',
      discountValue: Number(row[7]),
      discountAmount: Number(row[8]),
      taxRate: Number(row[9]),
      taxType:
        row[16] === 'inclusive' || row[16] === 'exclusive'
          ? (String(row[16]) as 'inclusive' | 'exclusive')
          : undefined,
      taxAmount: Number(row[10]),
      total: Number(row[11]),
      paymentMethod: String(row[12]) as PaymentMethod,
      amountTendered: Number(row[13]),
      changeDue: Number(row[14]),
      status:
        String(row[15]) === 'VOIDED'
          ? 'VOIDED'
          : String(row[15]) === 'DRAFT'
            ? 'DRAFT'
            : 'COMPLETED',
      kotNumber: getKotNumberFromInvoice(String(row[1])),
      returnStatus:
        returnedQuantity === 0
          ? undefined
          : returnedQuantity >= totalQuantity
            ? 'FULL'
            : 'PARTIAL',
      returnedTotal: returnTotals.get(id) || 0,
      returnedTaxAmount: returnTaxTotals.get(id) || 0,
      returnPaymentMethods: returnPaymentMethods.get(id) || [],
      items: saleItems,
    };
  });

  return { items, total, page, limit };
}

export interface DashboardSummary {
  todayDate: string;
  todaySalesCount: number;
  todaySalesTotal: number;
  todayTaxTotal: number;
  todayReturnsTotal: number;
  monthSalesCount: number;
  monthSalesTotal: number;
  totalSalesCount: number;
  totalProductsCount: number;
  lowStockProductsCount: number;
  totalCustomersCount: number;
  totalVendorsCount: number;
  pendingZatcaCount: number;
  activeLinkedTerminalsCount: number;
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  const database = await getDb();
  const todayDate = new Date().toISOString().slice(0, 10);
  const monthPrefix = todayDate.slice(0, 7);

  const todayRow = database.exec(
    `SELECT COUNT(*), COALESCE(SUM(total), 0), COALESCE(SUM(tax_amount), 0)
     FROM sales
     WHERE status = 'COMPLETED' AND COALESCE(invoice_date, substr(created_at, 1, 10)) = ?`,
    [todayDate]
  )[0]?.values[0];

  const todayReturnsRow = database.exec(
    `SELECT COALESCE(SUM(refund_amount), 0)
     FROM sale_returns
     WHERE substr(created_at, 1, 10) = ?`,
    [todayDate]
  )[0]?.values[0];

  const monthRow = database.exec(
    `SELECT COUNT(*), COALESCE(SUM(total), 0)
     FROM sales
     WHERE status = 'COMPLETED' AND substr(COALESCE(invoice_date, substr(created_at, 1, 10)), 1, 7) = ?`,
    [monthPrefix]
  )[0]?.values[0];

  const totalSalesRow = database.exec(
    `SELECT COUNT(*) FROM sales WHERE status = 'COMPLETED'`
  )[0]?.values[0];

  const productsRow = database.exec(
    `SELECT COUNT(*), COALESCE(SUM(CASE WHEN stock <= reorder_level THEN 1 ELSE 0 END), 0) FROM products WHERE COALESCE(is_active, 1) = 1`
  )[0]?.values[0];

  const customersCount = Number(database.exec('SELECT COUNT(*) FROM customers')[0]?.values[0]?.[0] || 0);
  const vendorsCount = Number(database.exec('SELECT COUNT(*) FROM vendors')[0]?.values[0]?.[0] || 0);
  const pendingZatcaCount = Number(
    database.exec(
      `SELECT COUNT(*) FROM zatca_invoices WHERE submission_status IN ('PENDING', 'FAILED')`
    )[0]?.values[0]?.[0] || 0
  );
  const activeLinkedTerminalsCount = Number(
    database.exec(`SELECT COUNT(*) FROM linked_terminals WHERE status = 'active'`)[0]?.values[0]?.[0] || 0
  );

  return {
    todayDate,
    todaySalesCount: Number(todayRow?.[0] || 0),
    todaySalesTotal: Number(todayRow?.[1] || 0),
    todayTaxTotal: Number(todayRow?.[2] || 0),
    todayReturnsTotal: Number(todayReturnsRow?.[0] || 0),
    monthSalesCount: Number(monthRow?.[0] || 0),
    monthSalesTotal: Number(monthRow?.[1] || 0),
    totalSalesCount: Number(totalSalesRow?.[0] || 0),
    totalProductsCount: Number(productsRow?.[0] || 0),
    lowStockProductsCount: Number(productsRow?.[1] || 0),
    totalCustomersCount: customersCount,
    totalVendorsCount: vendorsCount,
    pendingZatcaCount,
    activeLinkedTerminalsCount,
  };
}

function mapWarrantyClaimRow(row: unknown[]): WarrantyClaim {
  return {
    id: Number(row[0]),
    claimNumber: String(row[1]),
    saleId: Number(row[2]),
    saleItemId: Number(row[3]),
    receiptNumber: String(row[4] || ''),
    productId: Number(row[5]),
    productName: String(row[6] || ''),
    productNameAr: row[7] ? String(row[7]) : undefined,
    sku: String(row[8] || ''),
    serialNumber: row[9] ? String(row[9]) : undefined,
    customerId: row[10] !== null && row[10] !== undefined ? Number(row[10]) : undefined,
    customerName: String(row[11] || ''),
    customerPhone: row[12] ? String(row[12]) : undefined,
    warrantyDuration: row[13] !== null && row[13] !== undefined ? Number(row[13]) : undefined,
    warrantyUnit: row[14] ? normalizeWarrantyUnit(row[14]) : undefined,
    warrantyExpiresAt: row[15] ? String(row[15]) : undefined,
    issueDescription: String(row[16] || ''),
    resolutionNotes: row[17] ? String(row[17]) : undefined,
    status: (String(row[18] || 'open') as WarrantyClaimStatus),
    claimDate: String(row[19] || ''),
    resolvedAt: row[20] ? String(row[20]) : undefined,
    createdAt: String(row[21] || ''),
    updatedAt: String(row[22] || ''),
  };
}

const WARRANTY_CLAIM_COLUMNS = `
  id, claim_number, sale_id, sale_item_id, receipt_number,
  product_id, product_name, product_name_ar, sku, serial_number,
  customer_id, customer_name, customer_phone, warranty_duration, warranty_unit,
  warranty_expires_at, issue_description, resolution_notes, status,
  claim_date, resolved_at, created_at, updated_at
`;

export async function listWarrantyClaims(): Promise<WarrantyClaim[]> {
  const database = await getDb();
  const res = database.exec(
    `SELECT ${WARRANTY_CLAIM_COLUMNS} FROM warranty_claims ORDER BY id DESC`
  );
  if (!res[0]) return [];
  return res[0].values.map(mapWarrantyClaimRow);
}

export async function createWarrantyClaim(input: {
  saleId: number;
  saleItemId: number;
  serialNumber?: string;
  customerPhone?: string;
  issueDescription: string;
  status?: WarrantyClaimStatus;
  resolutionNotes?: string;
  claimDate?: string;
}): Promise<WarrantyClaim> {
  const database = await getDb();
  const issueDescription = (input.issueDescription || '').trim();
  if (!issueDescription) {
    throw new Error('Issue description is required.');
  }

  const saleRes = database.exec(
    `SELECT s.id, s.receipt_number, s.customer_id, s.customer_name, c.phone
     FROM sales s
     LEFT JOIN customers c ON c.id = s.customer_id
     WHERE s.id = ?`,
    [input.saleId]
  );
  const saleRow = saleRes[0]?.values[0];
  if (!saleRow) {
    throw new Error(`Sale #${input.saleId} not found.`);
  }

  const itemRes = database.exec(
    `SELECT id, product_id, product_name, name_ar, sku, serial_number,
            warranty_duration, warranty_unit, warranty_expires_at
     FROM sale_items WHERE id = ? AND sale_id = ?`,
    [input.saleItemId, input.saleId]
  );
  const itemRow = itemRes[0]?.values[0];
  if (!itemRow) {
    throw new Error(`Sale item #${input.saleItemId} not found.`);
  }

  const now = new Date().toISOString();
  const claimDate = input.claimDate?.trim() || now.slice(0, 10);
  const status: WarrantyClaimStatus =
    input.status === 'in_progress' ||
    input.status === 'resolved' ||
    input.status === 'replaced' ||
    input.status === 'rejected'
      ? input.status
      : 'open';
  const resolvedAt =
    status === 'resolved' || status === 'replaced' || status === 'rejected' ? now : '';

  const claimNumber = allocateNextVoucherNumber(
    database,
    'warrantyClaim',
    (candidate) => {
      const existing = database.exec(
        'SELECT 1 FROM warranty_claims WHERE claim_number = ? LIMIT 1',
        [candidate]
      );
      return Boolean(existing[0]?.values.length);
    },
    new Date(now).getFullYear()
  );

  database.run(
    `INSERT INTO warranty_claims (
       claim_number, sale_id, sale_item_id, receipt_number,
       product_id, product_name, product_name_ar, sku, serial_number,
       customer_id, customer_name, customer_phone, warranty_duration, warranty_unit,
       warranty_expires_at, issue_description, resolution_notes, status,
       claim_date, resolved_at, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      claimNumber,
      Number(saleRow[0]),
      Number(itemRow[0]),
      String(saleRow[1] || ''),
      Number(itemRow[1]),
      String(itemRow[2] || ''),
      String(itemRow[3] || ''),
      String(itemRow[4] || ''),
      (input.serialNumber !== undefined ? input.serialNumber : String(itemRow[5] || '')).trim(),
      saleRow[2] !== null && saleRow[2] !== undefined ? Number(saleRow[2]) : null,
      String(saleRow[3] || ''),
      (input.customerPhone !== undefined ? input.customerPhone : String(saleRow[4] || '')).trim(),
      itemRow[6] !== null && itemRow[6] !== undefined ? Number(itemRow[6]) : null,
      String(itemRow[7] || ''),
      String(itemRow[8] || ''),
      issueDescription,
      (input.resolutionNotes || '').trim(),
      status,
      claimDate,
      resolvedAt,
      now,
      now,
    ]
  );

  const idRes = database.exec('SELECT last_insert_rowid()');
  const newId = Number(idRes[0].values[0][0]);
  saveDatabase();

  const created = database.exec(
    `SELECT ${WARRANTY_CLAIM_COLUMNS} FROM warranty_claims WHERE id = ?`,
    [newId]
  );
  return mapWarrantyClaimRow(created[0].values[0]);
}

export async function updateWarrantyClaim(
  id: number,
  input: {
    status?: WarrantyClaimStatus;
    resolutionNotes?: string;
    issueDescription?: string;
    serialNumber?: string;
    customerPhone?: string;
  }
): Promise<WarrantyClaim | null> {
  const database = await getDb();
  const existing = database.exec(
    `SELECT ${WARRANTY_CLAIM_COLUMNS} FROM warranty_claims WHERE id = ?`,
    [id]
  );
  if (!existing[0]?.values[0]) return null;
  const current = mapWarrantyClaimRow(existing[0].values[0]);

  const status: WarrantyClaimStatus =
    input.status === 'open' ||
    input.status === 'in_progress' ||
    input.status === 'resolved' ||
    input.status === 'replaced' ||
    input.status === 'rejected'
      ? input.status
      : current.status;
  const now = new Date().toISOString();
  const resolvedAt =
    status === 'resolved' || status === 'replaced' || status === 'rejected'
      ? current.resolvedAt || now
      : '';

  database.run(
    `UPDATE warranty_claims
     SET status = ?, resolution_notes = ?, issue_description = ?,
         serial_number = ?, customer_phone = ?, resolved_at = ?, updated_at = ?
     WHERE id = ?`,
    [
      status,
      input.resolutionNotes !== undefined
        ? input.resolutionNotes.trim()
        : (current.resolutionNotes || ''),
      input.issueDescription !== undefined
        ? input.issueDescription.trim() || current.issueDescription
        : current.issueDescription,
      input.serialNumber !== undefined
        ? input.serialNumber.trim()
        : (current.serialNumber || ''),
      input.customerPhone !== undefined
        ? input.customerPhone.trim()
        : (current.customerPhone || ''),
      resolvedAt,
      now,
      id,
    ]
  );
  saveDatabase();

  const updated = database.exec(
    `SELECT ${WARRANTY_CLAIM_COLUMNS} FROM warranty_claims WHERE id = ?`,
    [id]
  );
  return mapWarrantyClaimRow(updated[0].values[0]);
}

export async function deleteWarrantyClaim(id: number): Promise<boolean> {
  const database = await getDb();
  const existing = database.exec('SELECT claim_number, created_at FROM warranty_claims WHERE id = ?', [id]);
  const row = existing[0]?.values[0];
  if (!row) return false;
  const deletedClaimNumber = String(row[0] || '');
  const deletedYear = row[1] ? new Date(String(row[1])).getFullYear() : new Date().getFullYear();
  database.run('DELETE FROM warranty_claims WHERE id = ?', [id]);
  rollbackLastVoucherNumberIfMatched(database, 'warrantyClaim', deletedClaimNumber, deletedYear);
  saveDatabase();
  return true;
}

// ─── Sales Orders ───────────────────────────────────────────────────────────

function mapSalesOrderItemRow(row: unknown[]): SalesOrderItem {
  return {
    id: Number(row[0]),
    orderId: Number(row[1]),
    productId: Number(row[2]),
    sku: String(row[3] || ''),
    productName: String(row[4] || ''),
    nameAr: row[5] ? String(row[5]) : undefined,
    quantity: Number(row[6] || 0),
    invoicedQuantity: Number(row[7] || 0),
    unitPrice: Number(row[8] || 0),
    discountAmount: Number(row[9] || 0),
    taxAmount: Number(row[10] || 0),
    lineTotal: Number(row[11] || 0),
    unitName: row[12] ? String(row[12]) : undefined,
  };
}

function mapSalesOrderRow(row: unknown[], items: SalesOrderItem[]): SalesOrder {
  return {
    id: Number(row[0]),
    orderNumber: String(row[1] || ''),
    createdAt: String(row[2] || ''),
    updatedAt: String(row[3] || ''),
    orderDate: String(row[4] || ''),
    expectedDeliveryDate: row[5] ? String(row[5]) : undefined,
    status: (String(row[6] || 'draft') as SalesOrderStatus),
    customerId: row[7] != null ? Number(row[7]) : undefined,
    customerName: String(row[8] || 'Walk-in Customer'),
    customerPhone: row[9] ? String(row[9]) : undefined,
    customerTaxNumber: row[10] ? String(row[10]) : undefined,
    invoiceType: row[11] === 'b2b' ? 'b2b' : 'b2c',
    taxType: row[12] === 'exclusive' ? 'exclusive' : 'inclusive',
    subtotal: Number(row[13] || 0),
    discountAmount: Number(row[14] || 0),
    taxAmount: Number(row[15] || 0),
    total: Number(row[16] || 0),
    advancePaid: Number(row[17] || 0),
    paymentMethod: (String(row[18] || 'cash') as PaymentMethod),
    notes: row[19] ? String(row[19]) : undefined,
    cashierName: String(row[20] || 'System'),
    convertedSaleId: row[21] != null ? Number(row[21]) : undefined,
    convertedReceiptNumber: row[22] ? String(row[22]) : undefined,
    employeeName: row[23] ? String(row[23]) : undefined,
    items,
  };
}

const SALES_ORDER_COLUMNS = `
  id, order_number, created_at, updated_at, order_date, expected_delivery_date,
  status, customer_id, customer_name, customer_phone, customer_tax_number,
  invoice_type, tax_type, subtotal, discount_amount, tax_amount, total,
  advance_paid, payment_method, notes, cashier_name, converted_sale_id,
  converted_receipt_number, employee_name
`;

const SALES_ORDER_ITEM_COLUMNS = `
  id, order_id, product_id, sku, product_name, name_ar, quantity,
  invoiced_quantity, unit_price, discount_amount, tax_amount, line_total, unit_name
`;

export async function getSalesOrders(): Promise<SalesOrder[]> {
  const database = await getDb();
  const ordersRes = database.exec(
    `SELECT ${SALES_ORDER_COLUMNS} FROM sales_orders ORDER BY id DESC`
  );
  if (!ordersRes[0]?.values.length) return [];

  const itemsRes = database.exec(
    `SELECT ${SALES_ORDER_ITEM_COLUMNS} FROM sales_order_items ORDER BY id ASC`
  );
  const itemsByOrder = new Map<number, SalesOrderItem[]>();
  if (itemsRes[0]?.values.length) {
    for (const row of itemsRes[0].values) {
      const item = mapSalesOrderItemRow(row);
      const list = itemsByOrder.get(item.orderId) || [];
      list.push(item);
      itemsByOrder.set(item.orderId, list);
    }
  }

  return ordersRes[0].values.map((row) =>
    mapSalesOrderRow(row, itemsByOrder.get(Number(row[0])) || [])
  );
}

export async function getSalesOrderById(id: number): Promise<SalesOrder | null> {
  const database = await getDb();
  const orderRes = database.exec(
    `SELECT ${SALES_ORDER_COLUMNS} FROM sales_orders WHERE id = ?`,
    [id]
  );
  if (!orderRes[0]?.values[0]) return null;
  const itemsRes = database.exec(
    `SELECT ${SALES_ORDER_ITEM_COLUMNS} FROM sales_order_items WHERE order_id = ? ORDER BY id ASC`,
    [id]
  );
  const items = (itemsRes[0]?.values || []).map(mapSalesOrderItemRow);
  return mapSalesOrderRow(orderRes[0].values[0], items);
}

export async function createSalesOrder(input: CreateSalesOrderInput): Promise<SalesOrder> {
  if (!input.items || input.items.length === 0) {
    throw new Error('Sales order must contain at least one item.');
  }
  const database = await getDb();
  const now = new Date().toISOString();
  const orderDate = (input.orderDate || now.slice(0, 10)).trim();
  const status: SalesOrderStatus = input.status === 'confirmed' ? 'confirmed' : 'draft';
  const tempNumber = `SO-TMP-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  database.run(
    `INSERT INTO sales_orders (
      order_number, created_at, updated_at, order_date, expected_delivery_date,
      status, customer_id, customer_name, customer_phone, customer_tax_number,
      invoice_type, tax_type, subtotal, discount_amount, tax_amount, total,
      advance_paid, payment_method, notes, cashier_name, employee_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      tempNumber,
      now,
      now,
      orderDate,
      input.expectedDeliveryDate?.trim() || null,
      status,
      input.customerId ?? null,
      input.customerName?.trim() || 'Walk-in Customer',
      input.customerPhone?.trim() || null,
      input.customerTaxNumber?.trim() || null,
      input.invoiceType === 'b2b' ? 'b2b' : 'b2c',
      input.taxType === 'exclusive' ? 'exclusive' : 'inclusive',
      Number(input.subtotal || 0),
      Number(input.discountAmount || 0),
      Number(input.taxAmount || 0),
      Number(input.total || 0),
      Number(input.advancePaid || 0),
      input.paymentMethod || 'cash',
      input.notes?.trim() || null,
      input.cashierName?.trim() || 'System',
      (input.employeeName || '').trim(),
    ]
  );

  const idRes = database.exec('SELECT last_insert_rowid()');
  const orderId = Number(idRes[0]?.values[0]?.[0] || 0);
  const orderNumber = allocateNextVoucherNumber(
    database,
    'salesOrder',
    (candidate) => {
      const existing = database.exec(
        'SELECT 1 FROM sales_orders WHERE id <> ? AND order_number = ? LIMIT 1',
        [orderId, candidate]
      );
      return Boolean(existing[0]?.values.length);
    }
  );
  database.run('UPDATE sales_orders SET order_number = ? WHERE id = ?', [orderNumber, orderId]);

  for (const item of input.items) {
    database.run(
      `INSERT INTO sales_order_items (
        order_id, product_id, sku, product_name, name_ar, quantity,
        invoiced_quantity, unit_price, discount_amount, tax_amount, line_total, unit_name
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
      [
        orderId,
        Number(item.productId),
        item.sku || '',
        item.productName || '',
        item.nameAr || null,
        Number(item.quantity || 1),
        Number(item.unitPrice || 0),
        Number(item.discountAmount || 0),
        Number(item.taxAmount || 0),
        Number(item.lineTotal || 0),
        item.unitName || null,
      ]
    );
  }

  saveDatabase();
  const created = await getSalesOrderById(orderId);
  if (!created) throw new Error('Failed to load created sales order.');
  return created;
}

export async function updateSalesOrder(
  id: number,
  input: CreateSalesOrderInput
): Promise<SalesOrder> {
  const existing = await getSalesOrderById(id);
  if (!existing) throw new Error('Sales order not found.');
  if (existing.status === 'invoiced' || existing.status === 'partially_invoiced') {
    throw new Error('Cannot edit an order that has already been invoiced.');
  }
  if (!input.items || input.items.length === 0) {
    throw new Error('Sales order must contain at least one item.');
  }

  const database = await getDb();
  const now = new Date().toISOString();
  const status: SalesOrderStatus =
    input.status === 'confirmed' ? 'confirmed' : 'draft';

  database.run(
    `UPDATE sales_orders SET
      updated_at = ?, order_date = ?, expected_delivery_date = ?, status = ?,
      customer_id = ?, customer_name = ?, customer_phone = ?, customer_tax_number = ?,
      invoice_type = ?, tax_type = ?, subtotal = ?, discount_amount = ?,
      tax_amount = ?, total = ?, advance_paid = ?, payment_method = ?, notes = ?, employee_name = ?
     WHERE id = ?`,
    [
      now,
      (input.orderDate || existing.orderDate).trim(),
      input.expectedDeliveryDate?.trim() || null,
      status,
      input.customerId ?? null,
      input.customerName?.trim() || 'Walk-in Customer',
      input.customerPhone?.trim() || null,
      input.customerTaxNumber?.trim() || null,
      input.invoiceType === 'b2b' ? 'b2b' : 'b2c',
      input.taxType === 'exclusive' ? 'exclusive' : 'inclusive',
      Number(input.subtotal || 0),
      Number(input.discountAmount || 0),
      Number(input.taxAmount || 0),
      Number(input.total || 0),
      Number(input.advancePaid || 0),
      input.paymentMethod || 'cash',
      input.notes?.trim() || null,
      input.employeeName !== undefined ? input.employeeName.trim() : (existing.employeeName || ''),
      id,
    ]
  );

  database.run('DELETE FROM sales_order_items WHERE order_id = ?', [id]);
  for (const item of input.items) {
    database.run(
      `INSERT INTO sales_order_items (
        order_id, product_id, sku, product_name, name_ar, quantity,
        invoiced_quantity, unit_price, discount_amount, tax_amount, line_total, unit_name
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
      [
        id,
        Number(item.productId),
        item.sku || '',
        item.productName || '',
        item.nameAr || null,
        Number(item.quantity || 1),
        Number(item.unitPrice || 0),
        Number(item.discountAmount || 0),
        Number(item.taxAmount || 0),
        Number(item.lineTotal || 0),
        item.unitName || null,
      ]
    );
  }

  saveDatabase();
  const updated = await getSalesOrderById(id);
  if (!updated) throw new Error('Failed to load updated sales order.');
  return updated;
}

export async function updateSalesOrderStatus(
  id: number,
  status: SalesOrderStatus
): Promise<SalesOrder> {
  const existing = await getSalesOrderById(id);
  if (!existing) throw new Error('Sales order not found.');
  if (existing.status === 'invoiced' && status !== 'invoiced') {
    throw new Error('Cannot change status of an already invoiced order.');
  }
  const database = await getDb();
  database.run(
    'UPDATE sales_orders SET status = ?, updated_at = ? WHERE id = ?',
    [status, new Date().toISOString(), id]
  );
  saveDatabase();
  const updated = await getSalesOrderById(id);
  if (!updated) throw new Error('Failed to load updated sales order.');
  return updated;
}

export async function convertSalesOrderToSale(
  id: number,
  options?: {
    paymentMethod?: PaymentMethod;
    amountTendered?: number;
    appScreenMode?: AppScreenMode;
  }
): Promise<{ order: SalesOrder; sale: Sale; queuedOfflinePrint: boolean }> {
  const order = await getSalesOrderById(id);
  if (!order) throw new Error('Sales order not found.');
  if (order.status === 'cancelled') {
    throw new Error('Cannot convert a cancelled sales order.');
  }
  if (order.status === 'invoiced') {
    throw new Error('Sales order has already been converted to an invoice.');
  }

  const remainingItems = order.items
    .map((item) => ({
      item,
      remainingQty: Math.max(0, Number(item.quantity) - Number(item.invoicedQuantity || 0)),
    }))
    .filter((entry) => entry.remainingQty > 0);

  if (remainingItems.length === 0) {
    throw new Error('No remaining items to invoice on this sales order.');
  }

  const saleResult = await createSale({
    customerId: order.customerId ?? null,
    customerName: order.customerName,
    appScreenMode: options?.appScreenMode || 'erp',
    taxType: order.taxType,
    discountType: 'fixed',
    discountValue: order.discountAmount,
    paymentMethod: options?.paymentMethod || order.paymentMethod || 'cash',
    amountTendered: options?.amountTendered ?? order.total,
    status: 'COMPLETED',
    items: remainingItems.map(({ item, remainingQty }) => ({
      productId: item.productId,
      quantity: remainingQty,
      unitPrice: item.unitPrice,
    })),
  });

  const database = await getDb();
  const now = new Date().toISOString();
  database.run(
    `UPDATE sales_order_items SET invoiced_quantity = quantity WHERE order_id = ?`,
    [id]
  );
  database.run(
    `UPDATE sales_orders
     SET status = 'invoiced',
         converted_sale_id = ?,
         converted_receipt_number = ?,
         updated_at = ?
     WHERE id = ?`,
    [saleResult.sale.id, saleResult.sale.receiptNumber, now, id]
  );
  saveDatabase();

  const updatedOrder = await getSalesOrderById(id);
  if (!updatedOrder) throw new Error('Failed to load updated sales order.');
  return {
    order: updatedOrder,
    sale: saleResult.sale,
    queuedOfflinePrint: saleResult.queuedOfflinePrint,
  };
}

export async function deleteSalesOrder(id: number): Promise<boolean> {
  const existing = await getSalesOrderById(id);
  if (!existing) return false;
  if (existing.status === 'invoiced' || existing.status === 'partially_invoiced') {
    throw new Error('Cannot delete a sales order that has been invoiced.');
  }
  const database = await getDb();
  database.run('DELETE FROM sales_order_items WHERE order_id = ?', [id]);
  database.run('DELETE FROM sales_orders WHERE id = ?', [id]);
  rollbackLastVoucherNumberIfMatched(
    database,
    'salesOrder',
    existing.orderNumber,
    new Date(existing.createdAt).getFullYear()
  );
  saveDatabase();
  return true;
}

export async function markSalesOrdersInvoiced(
  orderIds: number[],
  saleId: number,
  receiptNumber: string
): Promise<void> {
  const validIds = Array.from(
    new Set(orderIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))
  );
  if (validIds.length === 0) return;
  const database = await getDb();
  const now = new Date().toISOString();
  for (const id of validIds) {
    database.run(
      `UPDATE sales_order_items SET invoiced_quantity = quantity WHERE order_id = ?`,
      [id]
    );
    database.run(
      `UPDATE sales_orders
       SET status = 'invoiced',
           converted_sale_id = ?,
           converted_receipt_number = ?,
           updated_at = ?
       WHERE id = ? AND status != 'cancelled'`,
      [saleId, receiptNumber, now, id]
    );
  }
  saveDatabase();
}

// ----------------- SALES QUOTATIONS -----------------

function mapSalesQuotationItemRow(row: unknown[]): SalesQuotationItem {
  return {
    id: Number(row[0]),
    quotationId: Number(row[1]),
    productId: Number(row[2]),
    sku: String(row[3] || ''),
    productName: String(row[4] || ''),
    nameAr: row[5] != null ? String(row[5]) : undefined,
    quantity: Number(row[6] || 0),
    unitPrice: Number(row[7] || 0),
    discountAmount: Number(row[8] || 0),
    taxAmount: Number(row[9] || 0),
    lineTotal: Number(row[10] || 0),
    unitName: row[11] != null ? String(row[11]) : undefined,
  };
}

function mapSalesQuotationRow(row: unknown[], items: SalesQuotationItem[]): SalesQuotation {
  return {
    id: Number(row[0]),
    quotationNumber: String(row[1]),
    quotationHeader: String(row[2] || 'Sales Quotation'),
    createdAt: String(row[3]),
    updatedAt: String(row[4]),
    quotationDate: String(row[5]),
    validUntilDate: row[6] != null ? String(row[6]) : undefined,
    status: String(row[7] || 'sent') as SalesQuotationStatus,
    customerId: row[8] != null ? Number(row[8]) : undefined,
    customerName: String(row[9] || 'Walk-in Customer'),
    customerPhone: row[10] != null ? String(row[10]) : undefined,
    customerTaxNumber: row[11] != null ? String(row[11]) : undefined,
    invoiceType: String(row[12] || 'b2c') as 'b2c' | 'b2b',
    taxType: String(row[13] || 'inclusive') as 'inclusive' | 'exclusive',
    subtotal: Number(row[14] || 0),
    discountAmount: Number(row[15] || 0),
    taxAmount: Number(row[16] || 0),
    total: Number(row[17] || 0),
    paymentMethod: String(row[18] || 'Cash'),
    notes: row[19] != null ? String(row[19]) : undefined,
    cashierName: String(row[20] || 'System'),
    convertedSaleId: row[21] != null ? Number(row[21]) : undefined,
    convertedReceiptNumber: row[22] != null ? String(row[22]) : undefined,
    extraDetails: (() => {
      try {
        const parsed = JSON.parse(String(row[23] || '[]'));
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    })(),
    employeeName: row[24] ? String(row[24]) : undefined,
    items,
  };
}

const SALES_QUOTATION_COLUMNS = `
  id, quotation_number, quotation_header, created_at, updated_at, quotation_date, valid_until_date,
  status, customer_id, customer_name, customer_phone, customer_tax_number,
  invoice_type, tax_type, subtotal, discount_amount, tax_amount, total,
  payment_method, notes, cashier_name, converted_sale_id, converted_receipt_number, extra_details_json,
  employee_name
`;

const SALES_QUOTATION_ITEM_COLUMNS = `
  id, quotation_id, product_id, sku, product_name, name_ar,
  quantity, unit_price, discount_amount, tax_amount, line_total, unit_name
`;

export async function getSalesQuotations(): Promise<SalesQuotation[]> {
  const database = await getDb();
  const rowsRes = database.exec(
    `SELECT ${SALES_QUOTATION_COLUMNS} FROM sales_quotations ORDER BY id DESC`
  );
  if (!rowsRes[0]) return [];
  const itemsRes = database.exec(
    `SELECT ${SALES_QUOTATION_ITEM_COLUMNS} FROM sales_quotation_items ORDER BY id ASC`
  );
  const itemsByQuotation = new Map<number, SalesQuotationItem[]>();
  if (itemsRes[0]) {
    for (const row of itemsRes[0].values) {
      const item = mapSalesQuotationItemRow(row);
      const bucket = itemsByQuotation.get(item.quotationId) || [];
      bucket.push(item);
      itemsByQuotation.set(item.quotationId, bucket);
    }
  }
  return rowsRes[0].values.map((row) =>
    mapSalesQuotationRow(row, itemsByQuotation.get(Number(row[0])) || [])
  );
}

export async function getSalesQuotationById(id: number): Promise<SalesQuotation | null> {
  const database = await getDb();
  const qRes = database.exec(
    `SELECT ${SALES_QUOTATION_COLUMNS} FROM sales_quotations WHERE id = ?`,
    [id]
  );
  if (!qRes[0]?.values[0]) return null;
  const itemsRes = database.exec(
    `SELECT ${SALES_QUOTATION_ITEM_COLUMNS} FROM sales_quotation_items WHERE quotation_id = ? ORDER BY id ASC`,
    [id]
  );
  const items = (itemsRes[0]?.values || []).map(mapSalesQuotationItemRow);
  return mapSalesQuotationRow(qRes[0].values[0], items);
}

export async function createSalesQuotation(input: CreateSalesQuotationInput): Promise<SalesQuotation> {
  const database = await getDb();
  const now = new Date().toISOString();
  const tempNumber = `SQ-TMP-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const status: SalesQuotationStatus = input.status === 'draft' ? 'draft' : 'sent';
  const quotationHeader = (input.quotationHeader || '').trim() || 'Sales Quotation';

  database.run(
    `INSERT INTO sales_quotations (
      quotation_number, quotation_header, created_at, updated_at, quotation_date, valid_until_date,
      status, customer_id, customer_name, customer_phone, customer_tax_number,
      invoice_type, tax_type, subtotal, discount_amount, tax_amount, total,
      payment_method, notes, cashier_name, extra_details_json, employee_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      tempNumber,
      quotationHeader,
      now,
      now,
      input.quotationDate || now.slice(0, 10),
      input.validUntilDate || null,
      status,
      input.customerId ?? null,
      (input.customerName || '').trim() || 'Walk-in Customer',
      input.customerPhone || null,
      input.customerTaxNumber || null,
      input.invoiceType || 'b2c',
      input.taxType || 'inclusive',
      Number(input.subtotal || 0),
      Number(input.discountAmount || 0),
      Number(input.taxAmount || 0),
      Number(input.total || 0),
      input.paymentMethod || 'Cash',
      input.notes || null,
      input.cashierName || 'System',
      JSON.stringify(Array.isArray(input.extraDetails) ? input.extraDetails : []),
      (input.employeeName || '').trim(),
    ]
  );

  const idRes = database.exec('SELECT last_insert_rowid()');
  const quotationId = Number(idRes[0].values[0][0]);

  const quotationNumber = allocateNextVoucherNumber(
    database,
    'salesQuotation',
    (candidate) =>
      Boolean(
        database.exec(
          'SELECT 1 FROM sales_quotations WHERE id <> ? AND quotation_number = ? LIMIT 1',
          [quotationId, candidate]
        )[0]?.values[0]
      )
  );
  database.run('UPDATE sales_quotations SET quotation_number = ? WHERE id = ?', [
    quotationNumber,
    quotationId,
  ]);

  for (const item of input.items || []) {
    database.run(
      `INSERT INTO sales_quotation_items (
        quotation_id, product_id, sku, product_name, name_ar,
        quantity, unit_price, discount_amount, tax_amount, line_total, unit_name
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        quotationId,
        Number(item.productId),
        String(item.sku || ''),
        String(item.productName || ''),
        item.nameAr || null,
        Number(item.quantity || 1),
        Number(item.unitPrice || 0),
        Number(item.discountAmount || 0),
        Number(item.taxAmount || 0),
        Number(item.lineTotal || 0),
        item.unitName || null,
      ]
    );
  }

  saveDatabase();
  const created = await getSalesQuotationById(quotationId);
  if (!created) throw new Error('Failed to create sales quotation.');
  return created;
}

export async function updateSalesQuotation(
  id: number,
  input: CreateSalesQuotationInput
): Promise<SalesQuotation> {
  const existing = await getSalesQuotationById(id);
  if (!existing) {
    throw new Error('Sales quotation not found.');
  }
  const database = await getDb();
  const now = new Date().toISOString();
  const status: SalesQuotationStatus = input.status === 'draft' ? 'draft' : 'sent';
  const quotationHeader = (input.quotationHeader || '').trim() || 'Sales Quotation';

  database.run(
    `UPDATE sales_quotations SET
      quotation_header = ?, updated_at = ?, quotation_date = ?, valid_until_date = ?, status = ?,
      customer_id = ?, customer_name = ?, customer_phone = ?, customer_tax_number = ?,
      invoice_type = ?, tax_type = ?, subtotal = ?, discount_amount = ?, tax_amount = ?,
      total = ?, payment_method = ?, notes = ?, cashier_name = ?, extra_details_json = ?, employee_name = ?
     WHERE id = ?`,
    [
      quotationHeader,
      now,
      input.quotationDate || existing.quotationDate,
      input.validUntilDate || null,
      status,
      input.customerId ?? null,
      (input.customerName || '').trim() || 'Walk-in Customer',
      input.customerPhone || null,
      input.customerTaxNumber || null,
      input.invoiceType || 'b2c',
      input.taxType || 'inclusive',
      Number(input.subtotal || 0),
      Number(input.discountAmount || 0),
      Number(input.taxAmount || 0),
      Number(input.total || 0),
      input.paymentMethod || 'Cash',
      input.notes || null,
      input.cashierName || existing.cashierName || 'System',
      JSON.stringify(Array.isArray(input.extraDetails) ? input.extraDetails : []),
      input.employeeName !== undefined ? input.employeeName.trim() : (existing.employeeName || ''),
      id,
    ]
  );

  database.run('DELETE FROM sales_quotation_items WHERE quotation_id = ?', [id]);
  for (const item of input.items || []) {
    database.run(
      `INSERT INTO sales_quotation_items (
        quotation_id, product_id, sku, product_name, name_ar,
        quantity, unit_price, discount_amount, tax_amount, line_total, unit_name
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        Number(item.productId),
        String(item.sku || ''),
        String(item.productName || ''),
        item.nameAr || null,
        Number(item.quantity || 1),
        Number(item.unitPrice || 0),
        Number(item.discountAmount || 0),
        Number(item.taxAmount || 0),
        Number(item.lineTotal || 0),
        item.unitName || null,
      ]
    );
  }

  saveDatabase();
  const updated = await getSalesQuotationById(id);
  if (!updated) throw new Error('Failed to update sales quotation.');
  return updated;
}

export async function deleteSalesQuotation(id: number): Promise<boolean> {
  const existing = await getSalesQuotationById(id);
  if (!existing) return false;
  const database = await getDb();
  database.run('DELETE FROM sales_quotation_items WHERE quotation_id = ?', [id]);
  database.run('DELETE FROM sales_quotations WHERE id = ?', [id]);
  rollbackLastVoucherNumberIfMatched(
    database,
    'salesQuotation',
    existing.quotationNumber,
    new Date(existing.createdAt).getFullYear()
  );
  saveDatabase();
  return true;
}

export async function convertSalesQuotationToSalesOrder(
  id: number
): Promise<{ quotation: SalesQuotation; order: SalesOrder }> {
  const quotation = await getSalesQuotationById(id);
  if (!quotation) {
    throw new Error('Sales quotation not found.');
  }

  const order = await createSalesOrder({
    orderDate: new Date().toISOString().slice(0, 10),
    status: 'confirmed',
    customerId: quotation.customerId,
    customerName: quotation.customerName,
    customerPhone: quotation.customerPhone,
    customerTaxNumber: quotation.customerTaxNumber,
    invoiceType: quotation.invoiceType,
    taxType: quotation.taxType,
    subtotal: quotation.subtotal,
    discountAmount: quotation.discountAmount,
    taxAmount: quotation.taxAmount,
    total: quotation.total,
    advancePaid: 0,
    paymentMethod: quotation.paymentMethod || 'Cash',
    notes: [`Quotation ${quotation.quotationNumber}`, quotation.notes]
      .filter(Boolean)
      .join(' · '),
    cashierName: quotation.cashierName || 'System',
    employeeName: quotation.employeeName,
    items: quotation.items.map((item) => ({
      productId: item.productId,
      sku: item.sku,
      productName: item.productName,
      nameAr: item.nameAr,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount,
      taxAmount: item.taxAmount,
      lineTotal: item.lineTotal,
      unitName: item.unitName,
    })),
  });

  const database = await getDb();
  const now = new Date().toISOString();
  database.run(
    `UPDATE sales_quotations
     SET status = 'accepted',
         converted_receipt_number = ?,
         updated_at = ?
     WHERE id = ?`,
    [order.orderNumber, now, id]
  );
  saveDatabase();

  const updatedQuotation = await getSalesQuotationById(id);
  if (!updatedQuotation) {
    throw new Error('Failed to reload converted sales quotation.');
  }
  return { quotation: updatedQuotation, order };
}

export async function markSalesQuotationsInvoiced(
  quotationIds: number[],
  saleId: number,
  receiptNumber: string
): Promise<void> {
  const validIds = Array.from(
    new Set(quotationIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))
  );
  if (validIds.length === 0) return;
  const database = await getDb();
  const now = new Date().toISOString();
  for (const id of validIds) {
    database.run(
      `UPDATE sales_quotations
       SET status = 'invoiced',
           converted_sale_id = ?,
           converted_receipt_number = ?,
           updated_at = ?
       WHERE id = ? AND status != 'cancelled'`,
      [saleId, receiptNumber, now, id]
    );
  }
  saveDatabase();
}

// ============================================================
// Goods Receipts (GRN)
// ============================================================

function mapGoodsReceiptItems(database: Database, goodsReceiptId: number): GoodsReceiptItem[] {
  const res = database.exec(
    `SELECT id, goods_receipt_id, product_id, sku, barcode, product_name, name_ar,
            unit_id, unit_name, units_per_base, ordered_qty, received_qty, damaged_qty,
            unit_cost, batch_number, expiry_date, remarks
     FROM goods_receipt_items
     WHERE goods_receipt_id = ?
     ORDER BY id ASC`,
    [goodsReceiptId]
  );
  return (res[0]?.values || []).map((row) => ({
    id: Number(row[0]),
    goodsReceiptId: Number(row[1]),
    productId: Number(row[2]),
    sku: String(row[3] || ''),
    barcode: String(row[4] || ''),
    productName: String(row[5] || ''),
    nameAr: row[6] ? String(row[6]) : undefined,
    unitId: row[7] ? String(row[7]) : undefined,
    unitName: String(row[8] || 'Pcs'),
    unitsPerBase: Number(row[9] || 1) || 1,
    orderedQty: Number(row[10] || 0),
    receivedQty: Number(row[11] || 0),
    damagedQty: Number(row[12] || 0),
    unitCost: Number(row[13] || 0),
    batchNumber: row[14] ? String(row[14]) : undefined,
    expiryDate: row[15] ? String(row[15]) : undefined,
    remarks: row[16] ? String(row[16]) : undefined,
  }));
}

function mapGoodsReceiptRow(database: Database, row: unknown[]): GoodsReceipt {
  const id = Number(row[0]);
  return {
    id,
    grnNumber: String(row[1] || ''),
    receiptDate: String(row[2] || ''),
    vendorId: row[3] !== null && row[3] !== undefined ? Number(row[3]) : null,
    vendorName: String(row[4] || ''),
    deliveryNoteNumber: String(row[5] || ''),
    referenceNumber: String(row[6] || ''),
    receivedBy: String(row[7] || ''),
    status: String(row[8] || 'received') as GoodsReceiptStatus,
    notes: String(row[9] || ''),
    linkedPurchaseId: row[10] !== null && row[10] !== undefined ? Number(row[10]) : null,
    linkedInvoiceNumber: row[11] ? String(row[11]) : undefined,
    createdAt: String(row[12] || ''),
    updatedAt: String(row[13] || ''),
    items: mapGoodsReceiptItems(database, id),
  };
}

export async function listGoodsReceipts(): Promise<GoodsReceipt[]> {
  const database = await getDb();
  const res = database.exec(
    `SELECT id, grn_number, receipt_date, vendor_id, vendor_name, delivery_note_number,
            reference_number, received_by, status, notes, linked_purchase_id,
            linked_invoice_number, created_at, updated_at
     FROM goods_receipts
     ORDER BY id DESC`
  );
  return (res[0]?.values || []).map((row) => mapGoodsReceiptRow(database, row));
}

export async function getGoodsReceiptById(id: number): Promise<GoodsReceipt | null> {
  const database = await getDb();
  const res = database.exec(
    `SELECT id, grn_number, receipt_date, vendor_id, vendor_name, delivery_note_number,
            reference_number, received_by, status, notes, linked_purchase_id,
            linked_invoice_number, created_at, updated_at
     FROM goods_receipts
     WHERE id = ?`,
    [id]
  );
  if (!res[0]?.values[0]) return null;
  return mapGoodsReceiptRow(database, res[0].values[0]);
}

function resolveGoodsReceiptItems(
  database: Database,
  items: CreateGoodsReceiptInput['items']
) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Goods receipt must contain at least one item.');
  }
  return items.map((item) => {
    const productId = Number(item.productId);
    const prodRes = database.exec(
      'SELECT id, sku, barcode, name, name_ar, unit, cost_price, multi_units FROM products WHERE id = ?',
      [productId]
    );
    if (!prodRes[0]?.values[0]) {
      throw new Error(`Product #${productId} not found.`);
    }
    const row = prodRes[0].values[0];
    const sku = String(item.sku || row[1] || '');
    const baseBarcode = String(row[2] || '');
    const productName = String(item.productName || row[3] || '');
    const nameAr = item.nameAr ?? (row[4] ? String(row[4]) : undefined);
    const baseUnit = String(row[5] || 'Pcs');
    const baseCost = Number(row[6] || 0);

    let unitId = typeof item.unitId === 'string' && item.unitId.trim() ? item.unitId.trim() : undefined;
    let unitName = String(item.unitName || baseUnit);
    let unitsPerBase = Number(item.unitsPerBase || 1);
    let barcode = String(item.barcode || baseBarcode);

    if (unitId && row[7]) {
      try {
        const parsedUnits = JSON.parse(String(row[7])) as ProductMultiUnit[];
        const matched = Array.isArray(parsedUnits)
          ? parsedUnits.find((u) => u.id === unitId)
          : undefined;
        if (matched) {
          unitName = matched.name || unitName;
          unitsPerBase = Number(matched.unitsPerBase || 1) || 1;
          if (!item.barcode && matched.barcode) barcode = matched.barcode;
        } else {
          unitId = undefined;
          unitsPerBase = 1;
        }
      } catch {
        unitId = undefined;
        unitsPerBase = 1;
      }
    }
    if (!Number.isFinite(unitsPerBase) || unitsPerBase <= 0) unitsPerBase = 1;

    const orderedQty = Math.max(0, Number(item.orderedQty || 0));
    const receivedQty = Number(item.receivedQty);
    const damagedQty = Math.max(0, Number(item.damagedQty || 0));
    if (!Number.isFinite(receivedQty) || receivedQty < 0 || (receivedQty === 0 && damagedQty === 0)) {
      throw new Error('Each goods receipt item must have a valid received or damaged quantity.');
    }
    const unitCost =
      item.unitCost !== undefined && Number.isFinite(Number(item.unitCost)) && Number(item.unitCost) >= 0
        ? Number(item.unitCost)
        : Number((baseCost * unitsPerBase).toFixed(4));

    return {
      productId,
      sku,
      barcode,
      productName,
      nameAr: nameAr || null,
      unitId: unitId || null,
      unitName,
      unitsPerBase,
      orderedQty,
      receivedQty,
      damagedQty,
      unitCost,
      batchNumber: String(item.batchNumber || '').trim(),
      expiryDate: String(item.expiryDate || '').trim(),
      remarks: String(item.remarks || '').trim(),
    };
  });
}

export async function createGoodsReceipt(input: CreateGoodsReceiptInput): Promise<GoodsReceipt> {
  const database = await getDb();
  const resolvedItems = resolveGoodsReceiptItems(database, input.items);
  const now = new Date().toISOString();
  const receiptDate = (input.receiptDate || now.slice(0, 10)).trim();
  const status: GoodsReceiptStatus = input.status === 'draft' ? 'draft' : 'received';

  let vendorId: number | null =
    input.vendorId !== undefined && input.vendorId !== null && Number(input.vendorId) > 0
      ? Number(input.vendorId)
      : null;
  let vendorName = String(input.vendorName || '').trim();
  if (vendorId !== null) {
    const vRes = database.exec('SELECT name FROM vendors WHERE id = ?', [vendorId]);
    if (vRes[0]?.values[0]) {
      vendorName = String(vRes[0].values[0][0]);
    } else {
      vendorId = null;
    }
  }

  const grnNumber = allocateNextVoucherNumber(
    database,
    'goodsReceipt',
    (candidate) =>
      Boolean(
        database.exec('SELECT 1 FROM goods_receipts WHERE grn_number = ? LIMIT 1', [candidate])[0]
          ?.values[0]
      ),
    new Date(now).getFullYear()
  );

  database.run(
    `INSERT INTO goods_receipts (
      grn_number, receipt_date, vendor_id, vendor_name, delivery_note_number,
      reference_number, received_by, status, notes, linked_purchase_id,
      linked_invoice_number, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
    [
      grnNumber,
      receiptDate,
      vendorId,
      vendorName,
      String(input.deliveryNoteNumber || '').trim(),
      String(input.referenceNumber || '').trim(),
      String(input.receivedBy || '').trim(),
      status,
      String(input.notes || '').trim(),
      now,
      now,
    ]
  );

  const idRes = database.exec('SELECT last_insert_rowid()');
  const goodsReceiptId = Number(idRes[0].values[0][0]);

  for (const item of resolvedItems) {
    database.run(
      `INSERT INTO goods_receipt_items (
        goods_receipt_id, product_id, sku, barcode, product_name, name_ar,
        unit_id, unit_name, units_per_base, ordered_qty, received_qty, damaged_qty,
        unit_cost, batch_number, expiry_date, remarks
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        goodsReceiptId,
        item.productId,
        item.sku,
        item.barcode,
        item.productName,
        item.nameAr,
        item.unitId,
        item.unitName,
        item.unitsPerBase,
        item.orderedQty,
        item.receivedQty,
        item.damagedQty,
        item.unitCost,
        item.batchNumber,
        item.expiryDate,
        item.remarks,
      ]
    );
    if (status === 'received' && item.receivedQty > 0) {
      const baseStockDelta = Number((item.receivedQty * item.unitsPerBase).toFixed(6));
      database.run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [
        baseStockDelta,
        now,
        item.productId,
      ]);
    }
  }

  saveDatabase();
  const created = await getGoodsReceiptById(goodsReceiptId);
  if (!created) throw new Error('Failed to create goods receipt.');
  return created;
}

export async function updateGoodsReceipt(
  id: number,
  input: CreateGoodsReceiptInput
): Promise<GoodsReceipt> {
  const existing = await getGoodsReceiptById(id);
  if (!existing) throw new Error('Goods receipt not found.');
  if (existing.status === 'invoiced') {
    throw new Error('Invoiced goods receipts cannot be edited.');
  }
  if (existing.status === 'cancelled') {
    throw new Error('Cancelled goods receipts cannot be edited.');
  }

  const database = await getDb();
  const resolvedItems = resolveGoodsReceiptItems(database, input.items);
  const now = new Date().toISOString();
  const receiptDate = (input.receiptDate || existing.receiptDate || now.slice(0, 10)).trim();
  const nextStatus: GoodsReceiptStatus = input.status === 'draft' ? 'draft' : 'received';

  let vendorId: number | null =
    input.vendorId !== undefined && input.vendorId !== null && Number(input.vendorId) > 0
      ? Number(input.vendorId)
      : null;
  let vendorName = String(input.vendorName || '').trim();
  if (vendorId !== null) {
    const vRes = database.exec('SELECT name FROM vendors WHERE id = ?', [vendorId]);
    if (vRes[0]?.values[0]) {
      vendorName = String(vRes[0].values[0][0]);
    } else {
      vendorId = null;
    }
  }

  // Reverse previously received stock before re-applying new quantities
  if (existing.status === 'received') {
    for (const prevItem of existing.items) {
      if (prevItem.receivedQty > 0) {
        const prevBaseQty = Number((prevItem.receivedQty * (prevItem.unitsPerBase || 1)).toFixed(6));
        database.run('UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?', [
          prevBaseQty,
          now,
          prevItem.productId,
        ]);
      }
    }
  }

  database.run(
    `UPDATE goods_receipts
     SET receipt_date = ?, vendor_id = ?, vendor_name = ?, delivery_note_number = ?,
         reference_number = ?, received_by = ?, status = ?, notes = ?, updated_at = ?
     WHERE id = ?`,
    [
      receiptDate,
      vendorId,
      vendorName,
      String(input.deliveryNoteNumber || '').trim(),
      String(input.referenceNumber || '').trim(),
      String(input.receivedBy || '').trim(),
      nextStatus,
      String(input.notes || '').trim(),
      now,
      id,
    ]
  );

  database.run('DELETE FROM goods_receipt_items WHERE goods_receipt_id = ?', [id]);
  for (const item of resolvedItems) {
    database.run(
      `INSERT INTO goods_receipt_items (
        goods_receipt_id, product_id, sku, barcode, product_name, name_ar,
        unit_id, unit_name, units_per_base, ordered_qty, received_qty, damaged_qty,
        unit_cost, batch_number, expiry_date, remarks
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        item.productId,
        item.sku,
        item.barcode,
        item.productName,
        item.nameAr,
        item.unitId,
        item.unitName,
        item.unitsPerBase,
        item.orderedQty,
        item.receivedQty,
        item.damagedQty,
        item.unitCost,
        item.batchNumber,
        item.expiryDate,
        item.remarks,
      ]
    );
    if (nextStatus === 'received' && item.receivedQty > 0) {
      const baseStockDelta = Number((item.receivedQty * item.unitsPerBase).toFixed(6));
      database.run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [
        baseStockDelta,
        now,
        item.productId,
      ]);
    }
  }

  saveDatabase();
  const updated = await getGoodsReceiptById(id);
  if (!updated) throw new Error('Failed to reload updated goods receipt.');
  return updated;
}

export async function cancelGoodsReceipt(id: number): Promise<GoodsReceipt> {
  const existing = await getGoodsReceiptById(id);
  if (!existing) throw new Error('Goods receipt not found.');
  if (existing.status === 'invoiced') {
    throw new Error('Invoiced goods receipts cannot be cancelled.');
  }
  if (existing.status === 'cancelled') return existing;

  const database = await getDb();
  const now = new Date().toISOString();
  if (existing.status === 'received') {
    for (const item of existing.items) {
      if (item.receivedQty > 0) {
        const baseQty = Number((item.receivedQty * (item.unitsPerBase || 1)).toFixed(6));
        database.run('UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?', [
          baseQty,
          now,
          item.productId,
        ]);
      }
    }
  }
  database.run(
    `UPDATE goods_receipts SET status = 'cancelled', updated_at = ? WHERE id = ?`,
    [now, id]
  );
  saveDatabase();
  const cancelled = await getGoodsReceiptById(id);
  if (!cancelled) throw new Error('Failed to reload cancelled goods receipt.');
  return cancelled;
}

export async function deleteGoodsReceipt(id: number): Promise<boolean> {
  const existing = await getGoodsReceiptById(id);
  if (!existing) return false;
  if (existing.status === 'received' || existing.status === 'invoiced') {
    throw new Error('Only draft or cancelled goods receipts can be deleted. Cancel a received GRN first.');
  }
  const database = await getDb();
  database.run('DELETE FROM goods_receipt_items WHERE goods_receipt_id = ?', [id]);
  database.run('DELETE FROM goods_receipts WHERE id = ?', [id]);
  saveDatabase();
  return true;
}

// ============================================================
// REPACKING VOUCHERS (BULK TO RETAIL PACK CONVERSION)
// ============================================================

function mapRepackingOutputItems(
  database: Database,
  repackingId: number
): RepackingOutputItem[] {
  const res = database.exec(
    `SELECT id, repacking_id, product_id, sku, barcode, product_name, name_ar,
            pack_weight, pack_count, total_weight, allocated_unit_cost, retail_price,
            unit_id, unit_name, units_per_base
     FROM repacking_output_items
     WHERE repacking_id = ?
     ORDER BY id ASC`,
    [repackingId]
  );
  return (res[0]?.values || []).map((row) => ({
    id: Number(row[0]),
    repackingId: Number(row[1]),
    productId: Number(row[2]),
    sku: String(row[3] || ''),
    barcode: String(row[4] || ''),
    productName: String(row[5] || ''),
    nameAr: row[6] ? String(row[6]) : undefined,
    packWeight: Number(row[7] || 0),
    packCount: Number(row[8] || 0),
    totalWeight: Number(row[9] || 0),
    allocatedUnitCost: Number(row[10] || 0),
    retailPrice: Number(row[11] || 0),
    unitId: row[12] ? String(row[12]) : undefined,
    unitName: row[13] ? String(row[13]) : undefined,
    unitsPerBase: row[14] !== null && row[14] !== undefined ? Number(row[14]) : undefined,
  }));
}

function mapRepackingRow(database: Database, row: unknown[]): RepackingVoucher {
  const id = Number(row[0]);
  return {
    id,
    voucherNumber: String(row[1] || ''),
    repackDate: String(row[2] || ''),
    sourceProductId: Number(row[3]),
    sourceSku: String(row[4] || ''),
    sourceProductName: String(row[5] || ''),
    sourceUnit: String(row[6] || 'Kg'),
    sourceQty: Number(row[7] || 0),
    sourceUnitCost: Number(row[8] || 0),
    wastageQty: Number(row[9] || 0),
    packingCost: Number(row[10] || 0),
    packingDate: String(row[11] || ''),
    expiryDate: String(row[12] || ''),
    batchNumber: String(row[13] || ''),
    status: (String(row[14] || 'completed') === 'cancelled' ? 'cancelled' : 'completed') as RepackingStatus,
    notes: String(row[15] || ''),
    createdBy: String(row[16] || ''),
    createdAt: String(row[17] || ''),
    measurePerUnit: Number(row[18] || 1) || 1,
    measureUnit: String(row[19] || row[6] || 'Kg'),
    items: mapRepackingOutputItems(database, id),
  };
}

export async function listRepackings(): Promise<RepackingVoucher[]> {
  const database = await getDb();
  const res = database.exec(
    `SELECT id, voucher_number, repack_date, source_product_id, source_sku, source_product_name,
            source_unit, source_qty, source_unit_cost, wastage_qty, packing_cost,
            packing_date, expiry_date, batch_number, status, notes, created_by, created_at,
            measure_per_unit, measure_unit
     FROM repacking_vouchers
     ORDER BY id DESC`
  );
  return (res[0]?.values || []).map((row) => mapRepackingRow(database, row));
}

export async function getRepackingById(id: number): Promise<RepackingVoucher | null> {
  const database = await getDb();
  const res = database.exec(
    `SELECT id, voucher_number, repack_date, source_product_id, source_sku, source_product_name,
            source_unit, source_qty, source_unit_cost, wastage_qty, packing_cost,
            packing_date, expiry_date, batch_number, status, notes, created_by, created_at,
            measure_per_unit, measure_unit
     FROM repacking_vouchers
     WHERE id = ?`,
    [id]
  );
  if (!res[0]?.values[0]) return null;
  return mapRepackingRow(database, res[0].values[0]);
}

export async function createRepacking(input: CreateRepackingInput): Promise<RepackingVoucher> {
  const database = await getDb();
  const sourceProductId = Number(input.sourceProductId);
  const sourceQty = Number(input.sourceQty);
  const measurePerUnit = Math.max(0.0001, Number(input.measurePerUnit || 1));
  const wastageQty = Math.max(0, Number(input.wastageQty || 0));
  const packingCost = Math.max(0, Number(input.packingCost || 0));

  if (!Number.isInteger(sourceProductId) || sourceProductId <= 0) {
    throw new Error('A valid source product is required.');
  }
  if (!Number.isFinite(sourceQty) || sourceQty <= 0) {
    throw new Error('Quantity to repack must be greater than zero.');
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('Add at least one output pack.');
  }

  const srcRes = database.exec(
    'SELECT id, sku, barcode, name, name_ar, unit, cost_price, retail_price, stock, multi_units FROM products WHERE id = ?',
    [sourceProductId]
  );
  const srcRow = srcRes[0]?.values[0];
  if (!srcRow) {
    throw new Error(`Source product #${sourceProductId} not found.`);
  }
  const sourceSku = String(srcRow[1] || '');
  const sourceProductName = String(srcRow[3] || '');
  const sourceNameAr = srcRow[4] ? String(srcRow[4]) : null;
  const sourceUnit = String(srcRow[5] || 'Pcs');
  const sourceUnitCost = Number(srcRow[6] || 0);
  const sourceRetailPrice = Number(srcRow[7] || 0);
  const measureUnit = (input.measureUnit || sourceUnit || 'Kg').trim();

  let existingMultiUnits: ProductMultiUnit[] = [];
  try {
    const parsed = JSON.parse(String(srcRow[9] || '[]'));
    if (Array.isArray(parsed)) existingMultiUnits = parsed;
  } catch {
    existingMultiUnits = [];
  }

  const totalSourceMeasure = Number((sourceQty * measurePerUnit).toFixed(4));
  const now = new Date().toISOString();
  const normalize = (v: string) => v.trim().toLocaleLowerCase();

  let multiUnitsDirty = false;
  const resolvedOutputs: Array<{
    productId: number;
    sku: string;
    barcode: string;
    productName: string;
    nameAr: string | null;
    unitId: string;
    unitName: string;
    unitsPerBase: number;
    packWeight: number;
    packCount: number;
    totalWeight: number;
    retailPrice: number;
  }> = [];

  for (let idx = 0; idx < input.items.length; idx += 1) {
    const item = input.items[idx];
    const packWeight = Number(item.packWeight);
    const packCount = Math.floor(Number(item.packCount));
    if (!Number.isFinite(packWeight) || packWeight <= 0) {
      throw new Error('Pack size must be greater than zero.');
    }
    if (!Number.isFinite(packCount) || packCount <= 0) {
      throw new Error('Number of packs must be at least 1.');
    }

    const packLabel = (item.unitName || `${packWeight} ${measureUnit}`).trim();
    const unitsPerBase = Number((packWeight / measurePerUnit).toFixed(6));
    const requestedPrice =
      item.retailPrice !== undefined && Number.isFinite(Number(item.retailPrice)) && Number(item.retailPrice) >= 0
        ? Number(item.retailPrice)
        : Number(((sourceRetailPrice > 0 ? sourceRetailPrice : sourceUnitCost * 1.25) * unitsPerBase).toFixed(2));

    // Check existing multi-unit by id, name, or matching unitsPerBase
    let matchedUnit = existingMultiUnits.find(
      (u) =>
        (item.unitId && u.id === item.unitId) ||
        normalize(u.name) === normalize(packLabel) ||
        Math.abs((Number(u.unitsPerBase) || 0) - unitsPerBase) < 0.00001
    );

    if (matchedUnit) {
      if (item.retailPrice !== undefined && Number.isFinite(Number(item.retailPrice)) && Number(item.retailPrice) >= 0) {
        if (matchedUnit.price !== requestedPrice) {
          matchedUnit.price = requestedPrice;
          multiUnitsDirty = true;
        }
      }
      if (!matchedUnit.barcode) {
        matchedUnit.barcode =
          (item.barcode || '').trim() ||
          `29${String(Date.now()).slice(-8)}${String(idx + 1).padStart(2, '0')}`;
        multiUnitsDirty = true;
      }
    } else {
      const autoBarcode =
        (item.barcode || '').trim() ||
        `29${String(Date.now()).slice(-7)}${String(Math.floor(100 + Math.random() * 899))}`.slice(0, 12);
      matchedUnit = {
        id: `mu-rpk-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
        name: packLabel,
        barcode: autoBarcode,
        unitsPerBase,
        price: requestedPrice,
      };
      existingMultiUnits.push(matchedUnit);
      multiUnitsDirty = true;
    }

    resolvedOutputs.push({
      productId: sourceProductId,
      sku: sourceSku,
      barcode: matchedUnit.barcode,
      productName: sourceProductName,
      nameAr: sourceNameAr,
      unitId: matchedUnit.id,
      unitName: matchedUnit.name,
      unitsPerBase: matchedUnit.unitsPerBase,
      packWeight,
      packCount,
      totalWeight: Number((packWeight * packCount).toFixed(4)),
      retailPrice: matchedUnit.price ?? requestedPrice,
    });
  }

  const totalOutputWeight = resolvedOutputs.reduce((sum, o) => sum + o.totalWeight, 0);
  if (totalOutputWeight <= 0) {
    throw new Error('Total packed measure must be greater than zero.');
  }
  if (totalOutputWeight + wastageQty > totalSourceMeasure + 0.001) {
    throw new Error(
      `Total packed (${totalOutputWeight.toFixed(2)} ${measureUnit}) + wastage (${wastageQty.toFixed(2)} ${measureUnit}) exceeds available (${totalSourceMeasure.toFixed(2)} ${measureUnit}).`
    );
  }

  const totalProductionCost = sourceQty * sourceUnitCost + packingCost;
  const costPerUnitMeasure = totalProductionCost / totalOutputWeight;

  const repackDate = (input.repackDate || now.slice(0, 10)).trim();
  const packingDate = (input.packingDate || repackDate).trim();
  const expiryDate = (input.expiryDate || '').trim();
  const batchNumber = (input.batchNumber || '').trim();
  const notes = (input.notes || '').trim();
  const createdBy = (input.createdBy || '').trim();

  const voucherNumber = allocateNextVoucherNumber(
    database,
    'repacking',
    (candidate) =>
      Boolean(
        database.exec('SELECT 1 FROM repacking_vouchers WHERE voucher_number = ? LIMIT 1', [candidate])[0]
          ?.values.length
      ),
    new Date(repackDate).getFullYear() || new Date().getFullYear()
  );

  database.run(
    `INSERT INTO repacking_vouchers
       (voucher_number, repack_date, source_product_id, source_sku, source_product_name,
        source_unit, source_qty, measure_per_unit, measure_unit, source_unit_cost, wastage_qty, packing_cost,
        packing_date, expiry_date, batch_number, status, notes, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)`,
    [
      voucherNumber,
      repackDate,
      sourceProductId,
      sourceSku,
      sourceProductName,
      sourceUnit,
      sourceQty,
      measurePerUnit,
      measureUnit,
      sourceUnitCost,
      wastageQty,
      packingCost,
      packingDate,
      expiryDate,
      batchNumber,
      notes,
      createdBy,
      now,
    ]
  );
  const repackingId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);

  // Save auto-created / updated multi_units on the source product
  if (multiUnitsDirty) {
    database.run(
      'UPDATE products SET multi_units = ?, updated_at = ? WHERE id = ?',
      [JSON.stringify(existingMultiUnits), now, sourceProductId]
    );
  }

  // Only deduct wastage (converted to base units) from source product stock,
  // because all packed multi-units remain under sourceProductId until sold at POS.
  if (wastageQty > 0) {
    const wastageBaseUnits = Number((wastageQty / measurePerUnit).toFixed(6));
    database.run(
      'UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?',
      [wastageBaseUnits, now, sourceProductId]
    );
  }

  for (const out of resolvedOutputs) {
    const allocatedUnitCost = Number((costPerUnitMeasure * out.packWeight).toFixed(4));
    database.run(
      `INSERT INTO repacking_output_items
         (repacking_id, product_id, sku, barcode, product_name, name_ar,
          unit_id, unit_name, units_per_base, pack_weight, pack_count, total_weight, allocated_unit_cost, retail_price)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        repackingId,
        out.productId,
        out.sku,
        out.barcode,
        out.productName,
        out.nameAr,
        out.unitId,
        out.unitName,
        out.unitsPerBase,
        out.packWeight,
        out.packCount,
        out.totalWeight,
        allocatedUnitCost,
        out.retailPrice,
      ]
    );
  }

  saveDatabase();
  const created = await getRepackingById(repackingId);
  if (!created) throw new Error('Failed to load created repacking voucher.');
  return created;
}

export async function cancelRepacking(id: number): Promise<RepackingVoucher> {
  const existing = await getRepackingById(id);
  if (!existing) throw new Error('Repacking voucher not found.');
  if (existing.status === 'cancelled') return existing;

  const database = await getDb();
  const now = new Date().toISOString();

  // Check if this was a same-product multi-unit repack or legacy cross-product repack
  const isSameProductMultiUnit = existing.items.every(
    (item) => item.productId === existing.sourceProductId
  );

  if (isSameProductMultiUnit) {
    if (existing.wastageQty > 0) {
      const wastageBaseUnits = Number(
        (existing.wastageQty / (existing.measurePerUnit || 1)).toFixed(6)
      );
      database.run(
        'UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?',
        [wastageBaseUnits, now, existing.sourceProductId]
      );
    }
  } else {
    database.run(
      'UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?',
      [existing.sourceQty, now, existing.sourceProductId]
    );
    for (const item of existing.items) {
      database.run(
        'UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?',
        [item.packCount, now, item.productId]
      );
    }
  }
  database.run(
    `UPDATE repacking_vouchers SET status = 'cancelled' WHERE id = ?`,
    [id]
  );
  saveDatabase();
  const cancelled = await getRepackingById(id);
  if (!cancelled) throw new Error('Failed to reload cancelled repacking voucher.');
  return cancelled;
}

// ─── Scrap & Metal Buying (Temporary Buying Invoice + Payment Voucher -> Official Purchase) ───

function mapScrapBuyingItemRow(row: unknown[]): ScrapBuyingItem {
  return {
    id: Number(row[0]),
    voucherId: Number(row[1]),
    productId: Number(row[2]),
    sku: String(row[3] || ''),
    productName: String(row[4] || ''),
    nameAr: row[5] ? String(row[5]) : undefined,
    unit: String(row[6] || 'Kg'),
    unitsPerBase: Number(row[7] || 1) > 0 ? Number(row[7]) : 1,
    grossWeight: Number(row[8] || 0),
    deductionWeight: Number(row[9] || 0),
    deductionReason: String(row[10] || ''),
    netWeight: Number(row[11] || 0),
    rate: Number(row[12] || 0),
    lineTotal: Number(row[13] || 0),
  };
}

function mapScrapBuyingVoucherRow(row: unknown[], items: ScrapBuyingItem[]): ScrapBuyingVoucher {
  const payTypeRaw = row[13] ? String(row[13]).toUpperCase() : '';
  const paymentType: 'CASH' | 'BANK' | null =
    payTypeRaw === 'BANK' ? 'BANK' : payTypeRaw === 'CASH' ? 'CASH' : null;
  const statusRaw = String(row[16] || 'temporary');
  const status: ScrapBuyingStatus =
    statusRaw === 'invoiced' || statusRaw === 'cancelled' ? statusRaw : 'temporary';

  return {
    id: Number(row[0]),
    voucherNumber: String(row[1] || ''),
    buyingDate: String(row[2] || ''),
    vendorId: row[3] != null ? Number(row[3]) : null,
    vendorName: String(row[4] || ''),
    sellerIdNumber: String(row[5] || ''),
    sellerPhone: String(row[6] || ''),
    vehiclePlate: String(row[7] || ''),
    driverName: String(row[8] || ''),
    subtotal: Number(row[11] || 0),
    paidAmount: Number(row[12] || 0),
    paymentType,
    linkedPaymentEntryId: row[14] != null ? Number(row[14]) : null,
    linkedPaymentReference: String(row[15] || ''),
    status,
    linkedPurchaseId: row[17] != null ? Number(row[17]) : null,
    linkedInvoiceNumber: String(row[18] || ''),
    notes: String(row[19] || ''),
    createdBy: String(row[20] || ''),
    createdAt: String(row[21] || ''),
    items,
  };
}

export async function listScrapBuyings(): Promise<ScrapBuyingVoucher[]> {
  const database = await getDb();
  const headerRes = database.exec(
    `SELECT id, voucher_number, buying_date, vendor_id, vendor_name,
            seller_id_number, seller_phone, vehicle_plate, driver_name,
            total_gross_weight, total_deduction_weight, subtotal, paid_amount,
            payment_type, linked_payment_entry_id, linked_payment_reference,
            status, linked_purchase_id, linked_invoice_number, notes, created_by, created_at
     FROM scrap_buying_vouchers
     ORDER BY id DESC`
  );
  if (!headerRes[0]?.values.length) return [];

  const itemsRes = database.exec(
    `SELECT id, scrap_buying_id, product_id, sku, product_name, name_ar, unit, units_per_base,
            gross_weight, deduction_weight, deduction_reason, net_weight, rate, line_total
     FROM scrap_buying_items
     ORDER BY id ASC`
  );
  const itemsByVoucher = new Map<number, ScrapBuyingItem[]>();
  for (const row of itemsRes[0]?.values || []) {
    const item = mapScrapBuyingItemRow(row);
    const list = itemsByVoucher.get(item.voucherId) || [];
    list.push(item);
    itemsByVoucher.set(item.voucherId, list);
  }

  return headerRes[0].values.map((row) =>
    mapScrapBuyingVoucherRow(row, itemsByVoucher.get(Number(row[0])) || [])
  );
}

export async function getScrapBuyingById(id: number): Promise<ScrapBuyingVoucher | null> {
  const database = await getDb();
  const headerRes = database.exec(
    `SELECT id, voucher_number, buying_date, vendor_id, vendor_name,
            seller_id_number, seller_phone, vehicle_plate, driver_name,
            total_gross_weight, total_deduction_weight, subtotal, paid_amount,
            payment_type, linked_payment_entry_id, linked_payment_reference,
            status, linked_purchase_id, linked_invoice_number, notes, created_by, created_at
     FROM scrap_buying_vouchers
     WHERE id = ?`,
    [id]
  );
  if (!headerRes[0]?.values.length) return null;

  const itemsRes = database.exec(
    `SELECT id, scrap_buying_id, product_id, sku, product_name, name_ar, unit, units_per_base,
            gross_weight, deduction_weight, deduction_reason, net_weight, rate, line_total
     FROM scrap_buying_items
     WHERE scrap_buying_id = ?
     ORDER BY id ASC`,
    [id]
  );
  const items = (itemsRes[0]?.values || []).map(mapScrapBuyingItemRow);
  return mapScrapBuyingVoucherRow(headerRes[0].values[0], items);
}

export async function createScrapBuying(input: CreateScrapBuyingInput): Promise<ScrapBuyingVoucher> {
  const database = await getDb();
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('At least one scrap/metal item is required.');
  }

  const now = new Date().toISOString();
  const buyingDate = (input.buyingDate || now.slice(0, 10)).trim();

  let vendorId: number | null = input.vendorId != null && Number(input.vendorId) > 0 ? Number(input.vendorId) : null;
  let vendorName = (input.vendorName || '').trim();
  let sellerPhone = (input.sellerPhone || '').trim();

  if (vendorId) {
    const vRes = database.exec('SELECT name, phone FROM vendors WHERE id = ?', [vendorId]);
    if (vRes[0]?.values[0]) {
      vendorName = vendorName || String(vRes[0].values[0][0] || '');
      sellerPhone = sellerPhone || String(vRes[0].values[0][1] || '');
    } else {
      vendorId = null;
    }
  }
  if (!vendorName) {
    vendorName = 'Walk-in Seller';
  }

  const resolvedItems: Array<{
    productId: number;
    sku: string;
    productName: string;
    nameAr: string | null;
    unit: string;
    unitsPerBase: number;
    grossWeight: number;
    deductionWeight: number;
    deductionReason: string;
    netWeight: number;
    rate: number;
    lineTotal: number;
    currentStock: number;
    currentCost: number;
  }> = [];

  for (const rawItem of input.items) {
    const productId = Number(rawItem.productId);
    if (!Number.isFinite(productId) || productId <= 0) {
      throw new Error('Every line must have a valid scrap/metal product.');
    }
    const pRes = database.exec(
      'SELECT sku, name, name_ar, unit, stock, cost_price FROM products WHERE id = ?',
      [productId]
    );
    if (!pRes[0]?.values[0]) {
      throw new Error(`Product #${productId} not found.`);
    }
    const grossWeight = Number(Number(rawItem.grossWeight || 0).toFixed(4));
    const deductionWeight = Number(Number(rawItem.deductionWeight || 0).toFixed(4));
    if (!Number.isFinite(grossWeight) || grossWeight <= 0) {
      throw new Error('Gross weight must be greater than zero.');
    }
    if (!Number.isFinite(deductionWeight) || deductionWeight < 0) {
      throw new Error('Deduction weight cannot be negative.');
    }
    const netWeight = Number((grossWeight - deductionWeight).toFixed(4));
    if (netWeight <= 0) {
      throw new Error('Net weight (Gross - Deduction) must be greater than zero.');
    }
    const rate = Number(Number(rawItem.rate || 0).toFixed(4));
    if (!Number.isFinite(rate) || rate < 0) {
      throw new Error('Rate cannot be negative.');
    }
    const lineTotal = Number((netWeight * rate).toFixed(2));
    const resolvedUnit = (rawItem.unit || '').trim() || String(pRes[0].values[0][3] || 'Kg');
    const resolvedUnitsPerBase =
      Number.isFinite(Number(rawItem.unitsPerBase)) && Number(rawItem.unitsPerBase) > 0
        ? Number(Number(rawItem.unitsPerBase).toFixed(6))
        : 1;
    resolvedItems.push({
      productId,
      sku: String(pRes[0].values[0][0] || ''),
      productName: String(pRes[0].values[0][1] || ''),
      nameAr: pRes[0].values[0][2] ? String(pRes[0].values[0][2]) : null,
      unit: resolvedUnit,
      unitsPerBase: resolvedUnitsPerBase,
      grossWeight,
      deductionWeight,
      deductionReason: (rawItem.deductionReason || '').trim(),
      netWeight,
      rate,
      lineTotal,
      currentStock: Number(pRes[0].values[0][4] || 0),
      currentCost: Number(pRes[0].values[0][5] || 0),
    });
  }

  const totalGrossWeight = Number(
    resolvedItems.reduce((sum, it) => sum + it.grossWeight, 0).toFixed(4)
  );
  const totalDeductionWeight = Number(
    resolvedItems.reduce((sum, it) => sum + it.deductionWeight, 0).toFixed(4)
  );
  const totalNetWeight = Number(
    resolvedItems.reduce((sum, it) => sum + it.netWeight, 0).toFixed(4)
  );
  const subtotal = Number(
    resolvedItems.reduce((sum, it) => sum + it.lineTotal, 0).toFixed(2)
  );

  const paidAmount = Math.max(0, Number(Number(input.paidAmount || 0).toFixed(2)));
  const paymentType: 'CASH' | 'BANK' = input.paymentType === 'BANK' ? 'BANK' : 'CASH';

  const voucherNumber = allocateNextVoucherNumber(
    database,
    'scrapBuying',
    (candidate) => {
      const existing = database.exec(
        'SELECT 1 FROM scrap_buying_vouchers WHERE voucher_number = ? LIMIT 1',
        [candidate]
      );
      return Boolean(existing[0]?.values.length);
    },
    new Date(now).getFullYear()
  );

  database.run(
    `INSERT INTO scrap_buying_vouchers (
      voucher_number, buying_date, vendor_id, vendor_name,
      seller_id_number, seller_phone, vehicle_plate, driver_name,
      total_gross_weight, total_deduction_weight, total_net_weight,
      subtotal, paid_amount, payment_type,
      linked_payment_entry_id, linked_payment_reference,
      status, linked_purchase_id, linked_invoice_number,
      notes, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, '', 'temporary', NULL, '', ?, ?, ?)`,
    [
      voucherNumber,
      buyingDate,
      vendorId,
      vendorName,
      (input.sellerIdNumber || '').trim(),
      sellerPhone,
      (input.vehiclePlate || '').trim(),
      (input.driverName || '').trim(),
      totalGrossWeight,
      totalDeductionWeight,
      totalNetWeight,
      subtotal,
      paidAmount,
      paymentType,
      (input.notes || '').trim(),
      (input.createdBy || 'System').trim(),
      now,
    ]
  );

  const idRes = database.exec('SELECT last_insert_rowid()');
  const voucherId = Number(idRes[0].values[0][0]);

  for (const it of resolvedItems) {
    database.run(
      `INSERT INTO scrap_buying_items (
        scrap_buying_id, product_id, sku, product_name, name_ar, unit, units_per_base,
        gross_weight, deduction_weight, deduction_reason, net_weight, rate, line_total
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        voucherId,
        it.productId,
        it.sku,
        it.productName,
        it.nameAr,
        it.unit,
        it.unitsPerBase,
        it.grossWeight,
        it.deductionWeight,
        it.deductionReason,
        it.netWeight,
        it.rate,
        it.lineTotal,
      ]
    );

    // Stage 1: increment stock in product's base unit (netWeight * unitsPerBase) and update weighted avg cost
    const baseNetQty = Number((it.netWeight * it.unitsPerBase).toFixed(6));
    const baseUnitRate = it.unitsPerBase > 0 ? it.rate / it.unitsPerBase : it.rate;
    const existingQty = Math.max(0, it.currentStock);
    const newQty = existingQty + baseNetQty;
    if (baseUnitRate > 0 && newQty > 0) {
      const avgCost = Number(
        ((existingQty * it.currentCost + baseNetQty * baseUnitRate) / newQty).toFixed(4)
      );
      database.run(
        'UPDATE products SET stock = stock + ?, cost_price = ?, updated_at = ? WHERE id = ?',
        [baseNetQty, avgCost, now, it.productId]
      );
    } else {
      database.run(
        'UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?',
        [baseNetQty, now, it.productId]
      );
    }
  }

  saveDatabase();

  // Optional instant Payment Voucher in Cashbook (settlementType = 'ADVANCE')
  if (paidAmount > 0) {
    const paymentEntry = await createCashbookEntry({
      entryDate: buyingDate,
      direction: 'OUT',
      category: 'Temporary Buying Payment',
      paymentType,
      accountName: vendorName,
      description: `Payment Voucher for Temporary Buying Invoice ${voucherNumber}`,
      amount: paidAmount,
      settlementType: 'ADVANCE',
      createdBy: (input.createdBy || 'System').trim(),
    });
    database.run(
      `UPDATE scrap_buying_vouchers
       SET linked_payment_entry_id = ?, linked_payment_reference = ?
       WHERE id = ?`,
      [paymentEntry.id, paymentEntry.reference, voucherId]
    );
    saveDatabase();
  }

  const created = await getScrapBuyingById(voucherId);
  if (!created) throw new Error('Failed to reload created scrap buying voucher.');
  return created;
}

export async function finalizeScrapBuyings(
  input: FinalizeScrapBuyingInput
): Promise<{ purchase: PurchaseEntry; vouchers: ScrapBuyingVoucher[] }> {
  const database = await getDb();
  const voucherIds = Array.from(
    new Set(
      (input.voucherIds || [])
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id) && id > 0)
    )
  );
  if (voucherIds.length === 0) {
    throw new Error('Select at least one temporary buying invoice to finalize.');
  }
  const supplierInvoiceNumber = (input.supplierInvoiceNumber || '').trim();
  if (!supplierInvoiceNumber) {
    throw new Error('Official Supplier Invoice Number is required.');
  }

  const vouchers: ScrapBuyingVoucher[] = [];
  for (const vid of voucherIds) {
    const v = await getScrapBuyingById(vid);
    if (!v) throw new Error(`Temporary Buying Invoice #${vid} not found.`);
    if (v.status !== 'temporary') {
      throw new Error(`Voucher ${v.voucherNumber} is already ${v.status}.`);
    }
    vouchers.push(v);
  }

  // Ensure consistent supplier across selected vouchers if vendorIds are set
  const distinctVendorIds = Array.from(
    new Set(vouchers.map((v) => v.vendorId).filter((id): id is number => id != null && id > 0))
  );
  if (distinctVendorIds.length > 1) {
    throw new Error('All selected temporary invoices must belong to the same supplier.');
  }

  const now = new Date().toISOString();
  const invoiceDate = (input.invoiceDate || now.slice(0, 10)).trim();

  let vendorId: number;
  let vendorName = vouchers[0].vendorName || 'Supplier';

  if (distinctVendorIds.length === 1) {
    vendorId = distinctVendorIds[0];
    const vRes = database.exec('SELECT name FROM vendors WHERE id = ?', [vendorId]);
    if (vRes[0]?.values[0]) {
      vendorName = String(vRes[0].values[0][0] || vendorName);
    }
  } else {
    // Walk-in seller: reuse existing vendor by name or create a vendor record so FK is valid
    const existingVendor = database.exec(
      'SELECT id, name FROM vendors WHERE LOWER(name) = LOWER(?) LIMIT 1',
      [vendorName]
    );
    if (existingVendor[0]?.values[0]) {
      vendorId = Number(existingVendor[0].values[0][0]);
      vendorName = String(existingVendor[0].values[0][1] || vendorName);
    } else {
      database.run(
        `INSERT INTO vendors (
          name, name_ar, contact_person, phone, email, address,
          building_no, street_name, district, city, postal_code, country,
          tax_number, cr_number, is_customer, created_at
        ) VALUES (?, '', '', ?, '', '', '', '', '', '', '', 'Saudi Arabia', '', '', 0, ?)`,
        [vendorName, vouchers[0].sellerPhone || '', now]
      );
      vendorId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
    }
  }

  // Ensure supplier invoice number is unique in purchases
  let resolvedInvoiceNumber = supplierInvoiceNumber;
  const dupCheck = database.exec(
    'SELECT 1 FROM purchases WHERE invoice_number = ? LIMIT 1',
    [resolvedInvoiceNumber]
  );
  if (dupCheck[0]?.values.length) {
    throw new Error(`Purchase invoice number "${resolvedInvoiceNumber}" already exists.`);
  }

  // Aggregate items from all selected temporary buying invoices
  const allItems = vouchers.flatMap((v) => v.items);
  const subtotal = Number(allItems.reduce((sum, it) => sum + it.lineTotal, 0).toFixed(2));
  const taxRate = Math.max(0, Number(input.taxRate || 0));
  const taxAmount = Number(((subtotal * taxRate) / 100).toFixed(2));
  const total = Number((subtotal + taxAmount).toFixed(2));

  const voucherNumsText = vouchers.map((v) => v.voucherNumber).join(', ');
  const combinedNotes = [
    `Finalized from Temporary Buying Invoice(s): ${voucherNumsText}`,
    (input.notes || '').trim(),
  ]
    .filter(Boolean)
    .join(' | ');

  // Insert official PurchaseEntry with paid_amount = 0 so Cashbook allocations settle it with ZERO double-counting
  database.run(
    `INSERT INTO purchases (
      invoice_number, vendor_id, vendor_name, created_at, received_date,
      subtotal, tax_amount, shipping_cost, total, payment_status, notes, paid_amount, employee_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'PENDING', ?, 0, '')`,
    [
      resolvedInvoiceNumber,
      vendorId,
      vendorName,
      now,
      invoiceDate,
      subtotal,
      taxAmount,
      total,
      combinedNotes,
    ]
  );

  const purchaseId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);

  // Insert purchase_items in base unit WITHOUT incrementing products.stock (stock was already added in Stage 1)
  for (const it of allItems) {
    const upb = it.unitsPerBase > 0 ? it.unitsPerBase : 1;
    const baseQty = Number((it.netWeight * upb).toFixed(6));
    const baseCost = Number((it.rate / upb).toFixed(4));
    database.run(
      `INSERT INTO purchase_items (purchase_id, product_id, sku, product_name, quantity, unit_cost, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [purchaseId, it.productId, it.sku, it.productName, baseQty, baseCost, it.lineTotal]
    );
  }

  // Auto-allocate linked Payment Vouchers from temporary invoices to the new official PurchaseEntry
  let remainingTotal = total;
  for (const v of vouchers) {
    if (v.linkedPaymentEntryId && v.paidAmount > 0 && remainingTotal > 0) {
      const allocAmount = Number(Math.min(v.paidAmount, remainingTotal).toFixed(2));
      if (allocAmount > 0) {
        database.run(
          `INSERT INTO cashbook_bill_allocations
             (cashbook_entry_id, voucher_type, voucher_id, voucher_number, allocated_amount, created_at)
           VALUES (?, 'PURCHASE', ?, ?, ?, ?)`,
          [v.linkedPaymentEntryId, purchaseId, resolvedInvoiceNumber, allocAmount, now]
        );
        database.run(
          `UPDATE cashbook_entries SET settlement_type = 'AGAINST_REF' WHERE id = ?`,
          [v.linkedPaymentEntryId]
        );
        remainingTotal = Number(Math.max(0, remainingTotal - allocAmount).toFixed(2));
      }
    }

    database.run(
      `UPDATE scrap_buying_vouchers
       SET status = 'invoiced',
           vendor_id = ?,
           vendor_name = ?,
           linked_purchase_id = ?,
           linked_invoice_number = ?
       WHERE id = ?`,
      [vendorId, vendorName, purchaseId, resolvedInvoiceNumber, v.id]
    );
  }

  saveDatabase();

  const purchases = await listPurchases();
  const createdPurchase = purchases.find((p) => p.id === purchaseId);
  if (!createdPurchase) {
    throw new Error('Failed to reload finalized purchase invoice.');
  }

  const updatedVouchers: ScrapBuyingVoucher[] = [];
  for (const vid of voucherIds) {
    const uv = await getScrapBuyingById(vid);
    if (uv) updatedVouchers.push(uv);
  }

  return { purchase: createdPurchase, vouchers: updatedVouchers };
}

export async function cancelScrapBuying(id: number): Promise<ScrapBuyingVoucher> {
  const database = await getDb();
  const existing = await getScrapBuyingById(id);
  if (!existing) throw new Error('Temporary Buying Invoice not found.');
  if (existing.status === 'invoiced') {
    throw new Error('Cannot cancel a voucher that has already been finalized into an official Purchase Invoice.');
  }
  if (existing.status === 'cancelled') {
    return existing;
  }

  const now = new Date().toISOString();

  // Reverse stock added in Stage 1 (in product's base unit)
  for (const it of existing.items) {
    const upb = it.unitsPerBase > 0 ? it.unitsPerBase : 1;
    const baseNetQty = Number((it.netWeight * upb).toFixed(6));
    database.run(
      'UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?',
      [baseNetQty, now, it.productId]
    );
  }

  // Delete linked Payment Voucher if one was created
  if (existing.linkedPaymentEntryId) {
    await deleteCashbookEntry(existing.linkedPaymentEntryId);
  }

  database.run(
    `UPDATE scrap_buying_vouchers
     SET status = 'cancelled', linked_payment_entry_id = NULL, linked_payment_reference = ''
     WHERE id = ?`,
    [id]
  );
  saveDatabase();

  const cancelled = await getScrapBuyingById(id);
  if (!cancelled) throw new Error('Failed to reload cancelled scrap buying voucher.');
  return cancelled;
}

// ============================================================
// RESTAURANT TABLE MANAGEMENT & RUNNING ORDER MANAGEMENT
// ============================================================

function ensureDefaultRestaurantFloorAndTables(database: Database): void {
  const floorRes = database.exec('SELECT COUNT(*) FROM restaurant_floors');
  const floorCount = Number(floorRes[0]?.values[0]?.[0] || 0);
  if (floorCount > 0) return;

  database.run(
    'INSERT INTO restaurant_floors (name, name_ar, sort_order) VALUES (?, ?, ?)',
    ['Main Hall', 'الصالة الرئيسية', 1]
  );
  const floorId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  for (let i = 1; i <= 8; i++) {
    database.run(
      'INSERT INTO restaurant_tables (floor_id, code, name, seats, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)',
      [floorId, `T${i}`, `Table ${i}`, 4, i]
    );
  }
  saveDatabase();
}

export async function listRestaurantFloors(): Promise<RestaurantFloor[]> {
  const database = await getDb();
  ensureDefaultRestaurantFloorAndTables(database);
  const res = database.exec(
    'SELECT id, name, name_ar, sort_order FROM restaurant_floors ORDER BY sort_order ASC, id ASC'
  );
  return (res[0]?.values || []).map((row) => ({
    id: Number(row[0]),
    name: String(row[1]),
    nameAr: row[2] ? String(row[2]) : '',
    sortOrder: Number(row[3] || 0),
  }));
}

export async function createRestaurantFloor(input: {
  name: unknown;
  nameAr?: unknown;
}): Promise<RestaurantFloor> {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) throw new Error('Floor / Zone name is required.');
  const nameAr = typeof input.nameAr === 'string' ? input.nameAr.trim() : '';
  const database = await getDb();
  const maxRes = database.exec('SELECT COALESCE(MAX(sort_order), 0) FROM restaurant_floors');
  const nextOrder = Number(maxRes[0]?.values[0]?.[0] || 0) + 1;
  database.run(
    'INSERT INTO restaurant_floors (name, name_ar, sort_order) VALUES (?, ?, ?)',
    [name, nameAr, nextOrder]
  );
  const id = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  saveDatabase();
  return { id, name, nameAr, sortOrder: nextOrder };
}

export async function updateRestaurantFloor(
  id: number,
  input: { name?: unknown; nameAr?: unknown }
): Promise<RestaurantFloor | null> {
  const database = await getDb();
  const existing = database.exec(
    'SELECT id, name, name_ar, sort_order FROM restaurant_floors WHERE id = ?',
    [id]
  );
  const row = existing[0]?.values[0];
  if (!row) return null;
  const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim() : String(row[1]);
  const nameAr = typeof input.nameAr === 'string' ? input.nameAr.trim() : String(row[2] || '');
  database.run('UPDATE restaurant_floors SET name = ?, name_ar = ? WHERE id = ?', [name, nameAr, id]);
  saveDatabase();
  return { id, name, nameAr, sortOrder: Number(row[3] || 0) };
}

export async function deleteRestaurantFloor(id: number): Promise<void> {
  const database = await getDb();
  const activeOrders = database.exec(
    `SELECT COUNT(*) FROM running_orders ro
     JOIN restaurant_tables rt ON rt.id = ro.table_id
     WHERE rt.floor_id = ? AND ro.completed_sale_id IS NULL`,
    [id]
  );
  if (Number(activeOrders[0]?.values[0]?.[0] || 0) > 0) {
    throw new Error('Cannot delete a floor that has active occupied tables.');
  }
  database.run('DELETE FROM restaurant_tables WHERE floor_id = ?', [id]);
  database.run('DELETE FROM restaurant_floors WHERE id = ?', [id]);
  saveDatabase();
}

export async function listRestaurantTables(): Promise<RestaurantTable[]> {
  const database = await getDb();
  ensureDefaultRestaurantFloorAndTables(database);
  const res = database.exec(
    'SELECT id, floor_id, code, name, seats, sort_order, is_active FROM restaurant_tables WHERE is_active = 1 ORDER BY sort_order ASC, id ASC'
  );
  return (res[0]?.values || []).map((row) => ({
    id: Number(row[0]),
    floorId: Number(row[1]),
    code: String(row[2]),
    name: String(row[3]),
    seats: Number(row[4] || 4),
    sortOrder: Number(row[5] || 0),
    isActive: Number(row[6]) !== 0,
  }));
}

export async function createRestaurantTable(input: {
  floorId: unknown;
  code: unknown;
  name?: unknown;
  seats?: unknown;
}): Promise<RestaurantTable> {
  const floorId = Number(input.floorId);
  const code = typeof input.code === 'string' ? input.code.trim() : '';
  if (!Number.isInteger(floorId) || floorId <= 0) throw new Error('Valid floor is required.');
  if (!code) throw new Error('Table code is required.');
  const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim() : code;
  const seats = Math.max(1, Math.min(50, Math.round(Number(input.seats) || 4)));
  const database = await getDb();
  const maxRes = database.exec(
    'SELECT COALESCE(MAX(sort_order), 0) FROM restaurant_tables WHERE floor_id = ?',
    [floorId]
  );
  const nextOrder = Number(maxRes[0]?.values[0]?.[0] || 0) + 1;
  database.run(
    'INSERT INTO restaurant_tables (floor_id, code, name, seats, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)',
    [floorId, code, name, seats, nextOrder]
  );
  const id = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  saveDatabase();
  return { id, floorId, code, name, seats, sortOrder: nextOrder, isActive: true };
}

export async function bulkCreateRestaurantTables(input: {
  floorId: unknown;
  prefix?: unknown;
  startNumber?: unknown;
  count?: unknown;
  seats?: unknown;
}): Promise<RestaurantTable[]> {
  const floorId = Number(input.floorId);
  if (!Number.isInteger(floorId) || floorId <= 0) throw new Error('Valid floor is required.');
  const prefix = typeof input.prefix === 'string' && input.prefix.trim() ? input.prefix.trim() : 'T';
  const start = Math.max(1, Math.round(Number(input.startNumber) || 1));
  const count = Math.max(1, Math.min(50, Math.round(Number(input.count) || 5)));
  const seats = Math.max(1, Math.min(50, Math.round(Number(input.seats) || 4)));
  const database = await getDb();
  const maxRes = database.exec(
    'SELECT COALESCE(MAX(sort_order), 0) FROM restaurant_tables WHERE floor_id = ?',
    [floorId]
  );
  let nextOrder = Number(maxRes[0]?.values[0]?.[0] || 0);
  const created: RestaurantTable[] = [];
  for (let i = 0; i < count; i++) {
    const num = start + i;
    const code = `${prefix}${num}`;
    const name = `Table ${num}`;
    nextOrder += 1;
    database.run(
      'INSERT INTO restaurant_tables (floor_id, code, name, seats, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)',
      [floorId, code, name, seats, nextOrder]
    );
    const id = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
    created.push({ id, floorId, code, name, seats, sortOrder: nextOrder, isActive: true });
  }
  saveDatabase();
  return created;
}

export async function updateRestaurantTable(
  id: number,
  input: { floorId?: unknown; code?: unknown; name?: unknown; seats?: unknown }
): Promise<RestaurantTable | null> {
  const database = await getDb();
  const res = database.exec(
    'SELECT id, floor_id, code, name, seats, sort_order, is_active FROM restaurant_tables WHERE id = ?',
    [id]
  );
  const row = res[0]?.values[0];
  if (!row) return null;
  const floorId = input.floorId !== undefined ? Number(input.floorId) : Number(row[1]);
  const code = typeof input.code === 'string' && input.code.trim() ? input.code.trim() : String(row[2]);
  const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim() : String(row[3]);
  const seats = input.seats !== undefined ? Math.max(1, Math.min(50, Math.round(Number(input.seats) || 4))) : Number(row[4]);
  database.run(
    'UPDATE restaurant_tables SET floor_id = ?, code = ?, name = ?, seats = ? WHERE id = ?',
    [floorId, code, name, seats, id]
  );
  saveDatabase();
  return { id, floorId, code, name, seats, sortOrder: Number(row[5] || 0), isActive: Number(row[6]) !== 0 };
}

export async function deleteRestaurantTable(id: number): Promise<void> {
  const database = await getDb();
  const active = database.exec(
    'SELECT COUNT(*) FROM running_orders WHERE table_id = ? AND completed_sale_id IS NULL',
    [id]
  );
  if (Number(active[0]?.values[0]?.[0] || 0) > 0) {
    throw new Error('Cannot delete a table that currently has an open order.');
  }
  database.run('DELETE FROM restaurant_tables WHERE id = ?', [id]);
  saveDatabase();
}

function normalizeRunningOrderStatus(value: unknown): RunningOrderStatus {
  if (value === 'PREPARING' || value === 'READY' || value === 'SERVED') return value;
  return 'NEW';
}

function mapRunningOrderRow(row: unknown[]): RunningOrder {
  let items: RunningOrderItem[] = [];
  try {
    const parsed = JSON.parse(String(row[11] || '[]'));
    if (Array.isArray(parsed)) items = parsed as RunningOrderItem[];
  } catch {
    items = [];
  }
  return {
    id: Number(row[0]),
    orderNumber: String(row[1]),
    tableId: row[2] === null || row[2] === undefined ? null : Number(row[2]),
    orderType:
      row[3] === 'take_away' || row[3] === 'delivery' ? row[3] : 'dine_in',
    deliveryPlatformId: row[4] ? String(row[4]) : undefined,
    deliveryPlatformName: row[5] ? String(row[5]) : undefined,
    deliveryOrderRef: row[6] ? String(row[6]) : undefined,
    customerName: String(row[7] || ''),
    waiterName: String(row[8] || ''),
    status: normalizeRunningOrderStatus(row[9]),
    notes: row[10] ? String(row[10]) : undefined,
    items,
    subtotal: Number(row[12] || 0),
    taxAmount: Number(row[13] || 0),
    total: Number(row[14] || 0),
    billPrinted: Number(row[15]) === 1,
    kotPrintedAt: row[16] ? String(row[16]) : undefined,
    createdAt: String(row[17]),
    updatedAt: String(row[18]),
    tableCode: row[19] ? String(row[19]) : undefined,
    tableName: row[20] ? String(row[20]) : undefined,
    floorName: row[21] ? String(row[21]) : undefined,
  };
}

export async function listRunningOrders(): Promise<RunningOrder[]> {
  const database = await getDb();
  const res = database.exec(
    `SELECT ro.id, ro.order_number, ro.table_id, ro.order_type,
            ro.delivery_platform_id, ro.delivery_platform_name, ro.delivery_order_ref,
            ro.customer_name, ro.waiter_name, ro.status, ro.notes, ro.items_json,
            ro.subtotal, ro.tax_amount, ro.total, ro.bill_printed, ro.kot_printed_at,
            ro.created_at, ro.updated_at,
            rt.code, rt.name, rf.name
     FROM running_orders ro
     LEFT JOIN restaurant_tables rt ON rt.id = ro.table_id
     LEFT JOIN restaurant_floors rf ON rf.id = rt.floor_id
     WHERE ro.completed_sale_id IS NULL
     ORDER BY ro.created_at ASC`
  );
  return (res[0]?.values || []).map(mapRunningOrderRow);
}

export async function saveRunningOrder(input: {
  id?: number | null;
  tableId?: number | null;
  orderType?: 'dine_in' | 'take_away' | 'delivery';
  deliveryPlatformId?: string;
  deliveryPlatformName?: string;
  deliveryOrderRef?: string;
  customerName?: string;
  waiterName?: string;
  status?: RunningOrderStatus;
  notes?: string;
  items: RunningOrderItem[];
  subtotal: number;
  taxAmount: number;
  total: number;
  markKotSent?: boolean;
}): Promise<RunningOrder> {
  const database = await getDb();
  const now = new Date().toISOString();
  const items = Array.isArray(input.items) ? input.items : [];
  if (items.length === 0) throw new Error('Order must contain at least one item.');

  const finalItems: RunningOrderItem[] = input.markKotSent
    ? items.map((it) => ({ ...it, kotSentQuantity: it.quantity }))
    : items;

  const tableId = input.tableId && Number.isInteger(Number(input.tableId)) && Number(input.tableId) > 0
    ? Number(input.tableId)
    : null;
  const orderType =
    input.orderType === 'take_away' || input.orderType === 'delivery'
      ? input.orderType
      : 'dine_in';

  let existingId = input.id && Number.isInteger(Number(input.id)) && Number(input.id) > 0
    ? Number(input.id)
    : null;

  // If saving to a table that already has an open order, update that open order instead of duplicating
  if (!existingId && tableId) {
    const existingForTable = database.exec(
      'SELECT id FROM running_orders WHERE table_id = ? AND completed_sale_id IS NULL LIMIT 1',
      [tableId]
    );
    if (existingForTable[0]?.values[0]) {
      existingId = Number(existingForTable[0].values[0][0]);
    }
  }

  if (existingId) {
    database.run(
      `UPDATE running_orders
       SET table_id = ?, order_type = ?, delivery_platform_id = ?, delivery_platform_name = ?,
           delivery_order_ref = ?, customer_name = ?, waiter_name = ?,
           status = COALESCE(?, status), notes = ?, items_json = ?,
           subtotal = ?, tax_amount = ?, total = ?,
           kot_printed_at = CASE WHEN ? = 1 THEN ? ELSE kot_printed_at END,
           updated_at = ?
       WHERE id = ?`,
      [
        tableId,
        orderType,
        (input.deliveryPlatformId || '').trim(),
        (input.deliveryPlatformName || '').trim(),
        (input.deliveryOrderRef || '').trim(),
        (input.customerName || '').trim(),
        (input.waiterName || '').trim(),
        input.status || null,
        (input.notes || '').trim(),
        JSON.stringify(finalItems),
        Number(input.subtotal || 0),
        Number(input.taxAmount || 0),
        Number(input.total || 0),
        input.markKotSent ? 1 : 0,
        now,
        now,
        existingId,
      ]
    );
  } else {
    const countRes = database.exec('SELECT COALESCE(MAX(id), 0) FROM running_orders');
    const seq = Number(countRes[0]?.values[0]?.[0] || 0) + 1;
    const orderNumber = `ORD-${String(seq).padStart(4, '0')}`;
    database.run(
      `INSERT INTO running_orders (
        order_number, table_id, order_type, delivery_platform_id, delivery_platform_name,
        delivery_order_ref, customer_name, waiter_name, status, notes, items_json,
        subtotal, tax_amount, total, bill_printed, kot_printed_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        orderNumber,
        tableId,
        orderType,
        (input.deliveryPlatformId || '').trim(),
        (input.deliveryPlatformName || '').trim(),
        (input.deliveryOrderRef || '').trim(),
        (input.customerName || '').trim(),
        (input.waiterName || '').trim(),
        normalizeRunningOrderStatus(input.status),
        (input.notes || '').trim(),
        JSON.stringify(finalItems),
        Number(input.subtotal || 0),
        Number(input.taxAmount || 0),
        Number(input.total || 0),
        input.markKotSent ? now : '',
        now,
        now,
      ]
    );
    existingId = Number(database.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  }

  saveDatabase();
  const orders = await listRunningOrders();
  const saved = orders.find((o) => o.id === existingId);
  if (!saved) throw new Error('Failed to reload saved running order.');
  return saved;
}

export async function updateRunningOrderStatus(
  id: number,
  status: RunningOrderStatus
): Promise<RunningOrder | null> {
  const database = await getDb();
  const now = new Date().toISOString();
  database.run(
    'UPDATE running_orders SET status = ?, updated_at = ? WHERE id = ? AND completed_sale_id IS NULL',
    [normalizeRunningOrderStatus(status), now, id]
  );
  saveDatabase();
  const orders = await listRunningOrders();
  return orders.find((o) => o.id === id) || null;
}

export async function markRunningOrderBillPrinted(id: number): Promise<RunningOrder | null> {
  const database = await getDb();
  const now = new Date().toISOString();
  database.run(
    'UPDATE running_orders SET bill_printed = 1, updated_at = ? WHERE id = ? AND completed_sale_id IS NULL',
    [now, id]
  );
  saveDatabase();
  const orders = await listRunningOrders();
  return orders.find((o) => o.id === id) || null;
}

export async function transferRunningOrderTable(
  orderId: number,
  targetTableId: number
): Promise<RunningOrder> {
  const database = await getDb();
  const occupied = database.exec(
    'SELECT id FROM running_orders WHERE table_id = ? AND completed_sale_id IS NULL AND id <> ? LIMIT 1',
    [targetTableId, orderId]
  );
  if (occupied[0]?.values[0]) {
    throw new Error('Target table is already occupied. Use Merge Tables instead.');
  }
  const now = new Date().toISOString();
  database.run(
    `UPDATE running_orders SET table_id = ?, order_type = 'dine_in', updated_at = ? WHERE id = ? AND completed_sale_id IS NULL`,
    [targetTableId, now, orderId]
  );
  saveDatabase();
  const orders = await listRunningOrders();
  const updated = orders.find((o) => o.id === orderId);
  if (!updated) throw new Error('Running order not found.');
  return updated;
}

export async function mergeRunningOrders(
  sourceOrderId: number,
  targetOrderId: number
): Promise<RunningOrder> {
  if (sourceOrderId === targetOrderId) {
    throw new Error('Choose two different orders to merge.');
  }
  const orders = await listRunningOrders();
  const source = orders.find((o) => o.id === sourceOrderId);
  const target = orders.find((o) => o.id === targetOrderId);
  if (!source || !target) throw new Error('One or both running orders were not found.');

  const mergedMap = new Map<string, RunningOrderItem>();
  for (const it of [...target.items, ...source.items]) {
    const key = `${it.productId}::${it.unitId || ''}::${it.flavor || ''}::${it.unitPrice}`;
    const existing = mergedMap.get(key);
    if (existing) {
      mergedMap.set(key, {
        ...existing,
        quantity: Number((existing.quantity + it.quantity).toFixed(4)),
        kotSentQuantity: Number(((existing.kotSentQuantity || 0) + (it.kotSentQuantity || 0)).toFixed(4)),
      });
    } else {
      mergedMap.set(key, { ...it });
    }
  }
  const mergedItems = Array.from(mergedMap.values());
  const subtotal = Number((target.subtotal + source.subtotal).toFixed(2));
  const taxAmount = Number((target.taxAmount + source.taxAmount).toFixed(2));
  const total = Number((target.total + source.total).toFixed(2));

  const database = await getDb();
  const now = new Date().toISOString();
  database.run('BEGIN TRANSACTION');
  try {
    database.run(
      `UPDATE running_orders
       SET items_json = ?, subtotal = ?, tax_amount = ?, total = ?, updated_at = ?
       WHERE id = ?`,
      [JSON.stringify(mergedItems), subtotal, taxAmount, total, now, targetOrderId]
    );
    database.run('DELETE FROM running_orders WHERE id = ?', [sourceOrderId]);
    database.run('COMMIT');
  } catch (error) {
    database.run('ROLLBACK');
    throw error;
  }
  saveDatabase();
  const refreshed = await listRunningOrders();
  const updated = refreshed.find((o) => o.id === targetOrderId);
  if (!updated) throw new Error('Failed to reload merged order.');
  return updated;
}

export async function deleteRunningOrder(id: number): Promise<void> {
  const database = await getDb();
  database.run('DELETE FROM running_orders WHERE id = ? AND completed_sale_id IS NULL', [id]);
  saveDatabase();
}
