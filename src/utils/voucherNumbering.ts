import type {
  VoucherNumberRule,
  VoucherNumberSettings,
  VoucherNumberType,
} from '../types/pos';

export const DEFAULT_VOUCHER_NUMBER_RULES: Record<VoucherNumberType, VoucherNumberRule> = {
  salesInvoice: { prefix: '', nextNumber: 1, padding: 0, includeYear: false },
  salesDraft: { prefix: '', nextNumber: 1, padding: 0, includeYear: false },
  salesReturn: { prefix: '', nextNumber: 1, padding: 0, includeYear: false },
  purchase: { prefix: '', nextNumber: 1, padding: 0, includeYear: false },
  purchaseReturn: { prefix: '', nextNumber: 1, padding: 0, includeYear: false },
  goodsReceipt: { prefix: 'GRN-', nextNumber: 1, padding: 6, includeYear: false },
  repacking: { prefix: 'RPK-', nextNumber: 1, padding: 6, includeYear: false },
  scrapBuying: { prefix: 'TBI-', nextNumber: 1, padding: 6, includeYear: false },
  salesOrder: { prefix: '', nextNumber: 1, padding: 0, includeYear: false },
  salesQuotation: { prefix: '', nextNumber: 1, padding: 0, includeYear: false },
  warrantyClaim: { prefix: '', nextNumber: 1, padding: 0, includeYear: false },
  cashbookReceipt: { prefix: '', nextNumber: 1, padding: 0, includeYear: false },
  cashbookPayment: { prefix: '', nextNumber: 1, padding: 0, includeYear: false },
};

export function resolveVoucherNumberRule(
  settings: VoucherNumberSettings | undefined,
  type: VoucherNumberType
): VoucherNumberRule {
  const defaults = DEFAULT_VOUCHER_NUMBER_RULES[type];
  const custom = settings?.[type];
  if (!custom) return { ...defaults };

  const prefix = typeof custom.prefix === 'string' ? custom.prefix : defaults.prefix;
  const parsedNext = Number(custom.nextNumber);
  const nextNumber = Number.isFinite(parsedNext) && parsedNext >= 1
    ? Math.floor(parsedNext)
    : defaults.nextNumber;
  const parsedPadding = Number(custom.padding);
  const padding = Number.isFinite(parsedPadding)
    ? Math.min(10, Math.max(0, Math.floor(parsedPadding)))
    : defaults.padding;
  const includeYear = typeof custom.includeYear === 'boolean'
    ? custom.includeYear
    : defaults.includeYear;

  return { prefix, nextNumber, padding, includeYear };
}

export function formatVoucherNumber(
  rule: VoucherNumberRule,
  sequence: number,
  year: number = new Date().getFullYear()
): string {
  const seqText = rule.padding > 0
    ? String(sequence).padStart(rule.padding, '0')
    : String(sequence);
  const yearPart = rule.includeYear ? `${year}-` : '';
  return `${rule.prefix}${yearPart}${seqText}`;
}
