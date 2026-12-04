import type { FastMovingTabConfig } from '../types/pos';

export const FAST_MOVING_TAB_COUNT = 5;
export const FAST_MOVING_SLOTS_PER_TAB = 9;

export function createDefaultFastMovingTabs(): FastMovingTabConfig[] {
  return Array.from({ length: FAST_MOVING_TAB_COUNT }, (_, tabIndex) => ({
    name: `Tab ${tabIndex + 1}`,
    productIds: Array.from({ length: FAST_MOVING_SLOTS_PER_TAB }, () => null),
  }));
}

export function normalizeFastMovingTabs(value: unknown): FastMovingTabConfig[] {
  const defaults = createDefaultFastMovingTabs();
  if (!Array.isArray(value)) return defaults;

  return defaults.map((fallbackTab, tabIndex) => {
    const rawTab = value[tabIndex] as Partial<FastMovingTabConfig> | undefined;
    const rawName = typeof rawTab?.name === 'string' ? rawTab.name.trim() : '';
    const rawIds = Array.isArray(rawTab?.productIds) ? rawTab.productIds : [];
    const productIds = Array.from({ length: FAST_MOVING_SLOTS_PER_TAB }, (_, slotIndex) => {
      const candidate = rawIds[slotIndex];
      return typeof candidate === 'number' && Number.isInteger(candidate) && candidate > 0
        ? candidate
        : null;
    });
    return {
      name: rawName || fallbackTab.name,
      productIds,
    };
  });
}
