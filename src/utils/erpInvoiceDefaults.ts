export const ERP_INVOICE_PREFERENCES_KEY = 'aptpos_erp_invoice_preferences_v1';

export type ErpDefaultPaymentMethod = 'Cash' | 'Card' | 'Credit';

export interface ErpInvoiceDefaults {
  defaultCustomerId: number | null;
  defaultPaymentMethod: ErpDefaultPaymentMethod;
}

interface ErpInvoiceDefaultsLoad extends ErpInvoiceDefaults {
  error: string | null;
}

const DEFAULT_INVOICE_DEFAULTS: ErpInvoiceDefaults = {
  defaultCustomerId: null,
  defaultPaymentMethod: 'Cash',
};

export function loadErpInvoiceDefaults(): ErpInvoiceDefaultsLoad {
  try {
    const raw = localStorage.getItem(ERP_INVOICE_PREFERENCES_KEY);
    if (!raw) return { ...DEFAULT_INVOICE_DEFAULTS, error: null };
    const saved: unknown = JSON.parse(raw);
    if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) {
      throw new Error('Saved ERP invoice preferences are invalid.');
    }
    const preferences = saved as Record<string, unknown>;
    return {
      defaultCustomerId:
        typeof preferences.defaultCustomerId === 'number' &&
        Number.isFinite(preferences.defaultCustomerId)
          ? preferences.defaultCustomerId
          : null,
      defaultPaymentMethod:
        preferences.defaultPaymentMethod === 'Card' ||
        preferences.defaultPaymentMethod === 'Credit'
          ? preferences.defaultPaymentMethod
          : 'Cash',
      error: null,
    };
  } catch (error) {
    return {
      ...DEFAULT_INVOICE_DEFAULTS,
      error: error instanceof Error ? error.message : 'Could not load ERP invoice preferences.',
    };
  }
}

export function saveErpInvoiceDefaults(patch: Partial<ErpInvoiceDefaults>): void {
  const raw = localStorage.getItem(ERP_INVOICE_PREFERENCES_KEY);
  let saved: Record<string, unknown> = {};
  if (raw) {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('Saved ERP invoice preferences are invalid.');
    }
    saved = parsed as Record<string, unknown>;
  }
  localStorage.setItem(
    ERP_INVOICE_PREFERENCES_KEY,
    JSON.stringify({ ...saved, ...patch })
  );
}
