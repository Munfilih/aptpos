import type { WarrantyUnit } from '../types/pos';

/**
 * Formats a warranty duration and unit into a localized display label.
 */
export function formatWarrantyDuration(
  duration?: number,
  unit: WarrantyUnit = 'months',
  isRtl = false
): string {
  const count = Number(duration);
  if (!Number.isFinite(count) || count <= 0) return '';
  if (isRtl) {
    const arUnit = unit === 'days' ? 'يوم' : unit === 'years' ? 'سنة' : 'شهر';
    return `${count} ${arUnit}`;
  }
  const enUnit =
    unit === 'days'
      ? count === 1
        ? 'Day'
        : 'Days'
      : unit === 'years'
        ? count === 1
          ? 'Year'
          : 'Years'
        : count === 1
          ? 'Month'
          : 'Months';
  return `${count} ${enUnit}`;
}

/**
 * Returns whether a warranty expiry timestamp is active, expired, or absent.
 */
export function getWarrantyStatus(expiresAt?: string): 'active' | 'expired' | 'none' {
  if (!expiresAt) return 'none';
  const time = new Date(expiresAt).getTime();
  if (Number.isNaN(time)) return 'none';
  return time >= Date.now() ? 'active' : 'expired';
}

/**
 * Formats a concise single-line warranty & serial summary for receipts and invoices.
 */
export function formatWarrantyPrintLine(
  item: {
    warrantyDuration?: number;
    warrantyUnit?: WarrantyUnit;
    warrantyExpiresAt?: string;
    serialNumber?: string;
  },
  isRtl = false
): string {
  const parts: string[] = [];
  const durationLabel = formatWarrantyDuration(item.warrantyDuration, item.warrantyUnit, isRtl);
  if (durationLabel) {
    const expDate = item.warrantyExpiresAt
      ? new Date(item.warrantyExpiresAt).toLocaleDateString(isRtl ? 'ar-SA' : 'en-GB')
      : '';
    parts.push(
      isRtl
        ? `الضمان: ${durationLabel}${expDate ? ` (ينتهي: ${expDate})` : ''}`
        : `Warranty: ${durationLabel}${expDate ? ` (Exp: ${expDate})` : ''}`
    );
  }
  if (item.serialNumber?.trim()) {
    parts.push(isRtl ? `الرقم التسلسلي: ${item.serialNumber.trim()}` : `S/N: ${item.serialNumber.trim()}`);
  }
  return parts.join(' · ');
}
