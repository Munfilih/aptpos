/**
 * Formats multi-unit conversion details (e.g. "CRT (24Pcs)" or "CRT (24)")
 * when a line item uses a non-base unit whose conversion factor differs from 1.
 */
export function formatUnitConversionDetail(
  unitName?: string,
  unitsPerBase?: number,
  baseUnit?: string
): string {
  const trimmedUnit = unitName?.trim();
  if (!trimmedUnit || !unitsPerBase || !Number.isFinite(unitsPerBase) || unitsPerBase === 1) {
    return '';
  }
  const factor = Number(unitsPerBase.toFixed(6));
  const trimmedBase = baseUnit?.trim();
  if (trimmedBase && trimmedBase.toLowerCase() !== trimmedUnit.toLowerCase()) {
    return `${trimmedUnit} (${factor}${trimmedBase})`;
  }
  return `${trimmedUnit} (${factor})`;
}
