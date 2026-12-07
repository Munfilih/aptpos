import type { Product, Sale } from '../types/pos';

export interface ErpSaleRow {
  id: number;
  productId: number | null;
  barcode: string;
  productSearch: string;
  unitId: string;
  quantity: string;
  unitPrice: string;
  remark: string;
  serialNumber?: string;
}

export interface ErpTicketTab {
  id: string;
  tabNumber: number;
  label: string;
  isHeld: boolean;
  invoiceNumber?: string;
  editingSaleId?: number;
  editingReceiptNumber?: string;
  sourceOrderIds?: number[];
  sourceQuotationIds?: number[];
  customerId: number | null;
  invoiceDate: string;
  paymentMethod: 'Cash' | 'Card' | 'Credit';
  discountType: 'fixed' | 'percent';
  discountValue: string;
  cashTendered: string;
  notes: string;
  employeeName?: string;
  rateIncludesTax?: boolean;
  rows: ErpSaleRow[];
  nextRowId: number;
}

export interface ErpTicketTabSummary {
  id: string;
  tabNumber: number;
  label: string;
  customerName?: string;
  itemCount: number;
  isHeld: boolean;
  isActive: boolean;
}

export const ERP_TICKETS_STORAGE_KEY = 'aptpos_erp_tickets_v1';
export const ERP_SALES_INITIAL_ROW_COUNT = 100;
const LEGACY_ERP_SALES_STATE_KEY = 'aptpos_erp_sales_state_v1';

export const getErpTodayDate = (): string => {
  const date = new Date();
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
};

export const createEmptyErpRow = (id: number): ErpSaleRow => ({
  id,
  productId: null,
  barcode: '',
  productSearch: '',
  unitId: '',
  quantity: '1',
  unitPrice: '',
  remark: '',
});

export const ensureErpRowCapacity = (
  rows: ErpSaleRow[],
  nextRowId: number,
  minimumRows = ERP_SALES_INITIAL_ROW_COUNT
): { rows: ErpSaleRow[]; nextRowId: number } => {
  const maxRowId = rows.reduce((max, row) => Math.max(max, row.id), 0);
  let nextId = Math.max(nextRowId, maxRowId + 1);
  const paddedRows = rows.length >= minimumRows ? rows : [...rows];
  while (paddedRows.length < minimumRows) {
    paddedRows.push(createEmptyErpRow(nextId));
    nextId += 1;
  }
  return { rows: paddedRows, nextRowId: nextId };
};

export const sanitizeErpRows = (rawRows: unknown): ErpSaleRow[] => {
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return ensureErpRowCapacity([createEmptyErpRow(1)], 2).rows;
  }
  const validRows = rawRows
    .filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null)
    .map((entry, idx): ErpSaleRow => ({
      id: typeof entry.id === 'number' && Number.isFinite(entry.id) && entry.id > 0 ? entry.id : idx + 1,
      productId: typeof entry.productId === 'number' && Number.isFinite(entry.productId) ? entry.productId : null,
      barcode: typeof entry.barcode === 'string' ? entry.barcode : '',
      productSearch: typeof entry.productSearch === 'string' ? entry.productSearch : '',
      unitId: typeof entry.unitId === 'string' ? entry.unitId : '',
      quantity: typeof entry.quantity === 'string' ? entry.quantity : '1',
      unitPrice: typeof entry.unitPrice === 'string' ? entry.unitPrice : '',
      remark: typeof entry.remark === 'string' ? entry.remark : '',
      ...(typeof entry.serialNumber === 'string' && entry.serialNumber
        ? { serialNumber: entry.serialNumber }
        : {}),
    }));
  return ensureErpRowCapacity(
    validRows.length > 0 ? validRows : [createEmptyErpRow(1)],
    validRows.reduce((max, row) => Math.max(max, row.id), 0) + 1
  ).rows;
};

export const createNewErpTicketTab = (tabNumber = 1, customId?: string): ErpTicketTab => {
  const { rows, nextRowId } = ensureErpRowCapacity([createEmptyErpRow(1)], 2);
  return {
    id: customId || `erp-tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    tabNumber,
    label: `Ticket #${tabNumber}`,
    isHeld: false,
    customerId: null,
    invoiceDate: getErpTodayDate(),
    paymentMethod: 'Cash',
    discountType: 'fixed',
    discountValue: '0',
    cashTendered: '',
    notes: '',
    rows,
    nextRowId,
  };
};

export const countErpTicketItems = (tab: ErpTicketTab): number =>
  tab.rows.filter((row) => row.productId !== null).length;

export const isErpTicketDirty = (tab: ErpTicketTab): boolean => {
  const hasEditedRow = tab.rows.some(
    (row) =>
      row.productId !== null ||
      row.barcode.trim() !== '' ||
      row.productSearch.trim() !== '' ||
      row.remark.trim() !== ''
  );
  return (
    Boolean(tab.editingSaleId) ||
    hasEditedRow ||
    tab.customerId !== null ||
    (tab.discountValue !== '0' && tab.discountValue.trim() !== '') ||
    tab.cashTendered.trim() !== '' ||
    tab.notes.trim() !== ''
  );
};

export const createErpTicketFromSale = (
  sale: Sale,
  products: Product[],
  tabNumber: number,
  isRtl = false,
  customId?: string
): ErpTicketTab => {
  const restoredRows: ErpSaleRow[] = sale.items.length > 0
    ? sale.items.map((item, idx) => {
        const product = products.find((p) => p.id === item.productId);
        const unit = product?.multiUnits?.find((u) => u.id === item.unitId);
        return {
          id: idx + 1,
          productId: item.productId,
          barcode: unit?.barcode || product?.barcode || item.sku || '',
          productSearch: isRtl
            ? item.nameAr || product?.nameAr || item.productName
            : item.productName,
          unitId: item.unitId || '',
          quantity: String(item.quantity),
          unitPrice: String(item.unitPrice),
          remark: item.description || '',
          ...(item.serialNumber ? { serialNumber: item.serialNumber } : {}),
        };
      })
    : [createEmptyErpRow(1)];
  const { rows, nextRowId } = ensureErpRowCapacity(restoredRows, restoredRows.length + 1);

  const normalizedMethod: 'Cash' | 'Card' | 'Credit' =
    sale.paymentMethod === 'Card'
      ? 'Card'
      : sale.paymentMethod === 'Credit'
        ? 'Credit'
        : 'Cash';

  return {
    id: customId || `erp-tab-draft-${sale.id}-${Date.now()}`,
    tabNumber,
    label: `Ticket #${tabNumber}`,
    isHeld: false,
    invoiceNumber: sale.status === 'DRAFT' ? undefined : sale.receiptNumber,
    editingSaleId: sale.id,
    editingReceiptNumber: sale.receiptNumber,
    customerId: sale.customerId ?? null,
    invoiceDate: (sale.invoiceDate || sale.createdAt || getErpTodayDate()).slice(0, 10),
    paymentMethod: normalizedMethod,
    discountType: sale.discountType === 'percent' ? 'percent' : 'fixed',
    discountValue: String(sale.discountValue ?? 0),
    cashTendered: normalizedMethod === 'Cash' && sale.amountTendered > 0 ? String(sale.amountTendered) : '',
    notes: '',
    ...(sale.employeeName ? { employeeName: sale.employeeName } : {}),
    rateIncludesTax: sale.taxType !== 'exclusive',
    rows,
    nextRowId,
  };
};

export const renumberErpTicketTabs = (tabs: ErpTicketTab[]): ErpTicketTab[] =>
  tabs.map((tab, index) => {
    const num = index + 1;
    return {
      ...tab,
      tabNumber: num,
      label: `Ticket #${num}`,
    };
  });

const sanitizeTicketTab = (raw: Record<string, unknown>, fallbackNumber: number): ErpTicketTab => {
  const rows = sanitizeErpRows(raw.rows);
  const storedNext = typeof raw.nextRowId === 'number' && Number.isFinite(raw.nextRowId) ? raw.nextRowId : 2;
  const capacity = ensureErpRowCapacity(rows, storedNext);
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `erp-tab-${Date.now()}-${fallbackNumber}`,
    tabNumber: fallbackNumber,
    label: `Ticket #${fallbackNumber}`,
    isHeld: raw.isHeld === true,
    ...(typeof raw.invoiceNumber === 'string' && raw.invoiceNumber
      ? { invoiceNumber: raw.invoiceNumber }
      : {}),
    ...(typeof raw.editingSaleId === 'number' && Number.isFinite(raw.editingSaleId)
      ? { editingSaleId: raw.editingSaleId }
      : {}),
    ...(typeof raw.editingReceiptNumber === 'string' && raw.editingReceiptNumber
      ? { editingReceiptNumber: raw.editingReceiptNumber }
      : {}),
    ...(Array.isArray(raw.sourceOrderIds)
      ? {
          sourceOrderIds: raw.sourceOrderIds.filter(
            (id): id is number => typeof id === 'number' && Number.isFinite(id)
          ),
        }
      : {}),
    ...(Array.isArray(raw.sourceQuotationIds)
      ? {
          sourceQuotationIds: raw.sourceQuotationIds.filter(
            (id): id is number => typeof id === 'number' && Number.isFinite(id)
          ),
        }
      : {}),
    customerId: typeof raw.customerId === 'number' && Number.isFinite(raw.customerId) ? raw.customerId : null,
    invoiceDate: typeof raw.invoiceDate === 'string' && raw.invoiceDate ? raw.invoiceDate : getErpTodayDate(),
    paymentMethod: raw.paymentMethod === 'Card' || raw.paymentMethod === 'Credit' ? raw.paymentMethod : 'Cash',
    discountType: raw.discountType === 'percent' ? 'percent' : 'fixed',
    discountValue: typeof raw.discountValue === 'string' ? raw.discountValue : '0',
    cashTendered: typeof raw.cashTendered === 'string' ? raw.cashTendered : '',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    ...(typeof raw.employeeName === 'string' && raw.employeeName
      ? { employeeName: raw.employeeName }
      : {}),
    ...(typeof raw.rateIncludesTax === 'boolean'
      ? { rateIncludesTax: raw.rateIncludesTax }
      : {}),
    rows: capacity.rows,
    nextRowId: capacity.nextRowId,
  };
};

export const loadInitialErpTicketsState = (): { tabs: ErpTicketTab[]; activeTabId: string } => {
  try {
    const rawMulti = localStorage.getItem(ERP_TICKETS_STORAGE_KEY);
    if (rawMulti) {
      const parsed: unknown = JSON.parse(rawMulti);
      if (typeof parsed === 'object' && parsed !== null && 'tabs' in parsed && Array.isArray(parsed.tabs)) {
        const sanitized = renumberErpTicketTabs(
          parsed.tabs
            .filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null)
            .map((entry, idx) => sanitizeTicketTab(entry, idx + 1))
        );
        if (sanitized.length > 0) {
          const requestedActive =
            'activeTabId' in parsed && typeof parsed.activeTabId === 'string' ? parsed.activeTabId : '';
          const activeTab = sanitized.find((tab) => tab.id === requestedActive) || sanitized[0];
          return { tabs: sanitized, activeTabId: activeTab.id };
        }
      }
    }

    // Migrate legacy single-draft state if present
    const rawLegacy = localStorage.getItem(LEGACY_ERP_SALES_STATE_KEY);
    if (rawLegacy) {
      const parsedLegacy: unknown = JSON.parse(rawLegacy);
      localStorage.removeItem(LEGACY_ERP_SALES_STATE_KEY);
      if (typeof parsedLegacy === 'object' && parsedLegacy !== null) {
        const migrated = sanitizeTicketTab(parsedLegacy as Record<string, unknown>, 1);
        return { tabs: [migrated], activeTabId: migrated.id };
      }
    }
  } catch {
    // Ignore storage parse errors
  }

  const initialTab = createNewErpTicketTab(1, 'erp-tab-1');
  return { tabs: [initialTab], activeTabId: initialTab.id };
};

export const saveErpTicketsState = (tabs: ErpTicketTab[], activeTabId: string): void => {
  try {
    if (tabs.length === 1 && !isErpTicketDirty(tabs[0])) {
      localStorage.removeItem(ERP_TICKETS_STORAGE_KEY);
      return;
    }
    localStorage.setItem(ERP_TICKETS_STORAGE_KEY, JSON.stringify({ tabs, activeTabId }));
  } catch {
    // Ignore storage quota errors
  }
};
