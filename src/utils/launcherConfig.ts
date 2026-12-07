export type LauncherLayoutMode = 'clean' | 'compact' | 'dashboard';
export type LauncherGroupStyle = 'grouped' | 'flat';
export type LauncherColumns = 'auto' | 4 | 5 | 6;
export type LauncherPresetId = 'default' | 'supermarket' | 'erp' | 'cashier';

export interface LauncherCustomGroup {
  id: string;
  label: string;
  labelAr: string;
  bar: string;
  dot: string;
  itemIds: string[];
}

export interface LauncherUserConfig {
  layoutMode: LauncherLayoutMode;
  groupStyle: LauncherGroupStyle;
  columns: LauncherColumns;
  showLiveMetrics: boolean;
  showComingSoon: boolean;
  pinnedIds: string[];
  hiddenIds: string[];
  tileOrder: string[];
  customGroups: LauncherCustomGroup[];
}

export const DEFAULT_LAUNCHER_GROUPS: LauncherCustomGroup[] = [
  {
    id: 'trade',
    label: 'Sales',
    labelAr: 'المبيعات',
    bar: 'bg-blue-500',
    dot: 'bg-blue-500',
    itemIds: ['sales', 'sales-return', 'sales-order', 'sales-quotation'],
  },
  {
    id: 'stock',
    label: 'Purchasing & Inventory',
    labelAr: 'المشتريات والمخزون',
    bar: 'bg-emerald-500',
    dot: 'bg-emerald-500',
    itemIds: ['purchase', 'scrap-buying', 'goods-receipt', 'purchase-return', 'inventory', 'repacking', 'barcode-print'],
  },
  {
    id: 'finance',
    label: 'Accounts & Banking',
    labelAr: 'الحسابات والبنوك',
    bar: 'bg-amber-500',
    dot: 'bg-amber-500',
    itemIds: ['accounts', 'cashbook', 'banking', 'ledger'],
  },
  {
    id: 'operations',
    label: 'Reports & System',
    labelAr: 'التقارير والنظام',
    bar: 'bg-violet-500',
    dot: 'bg-violet-500',
    itemIds: ['reports', 'organization-shift', 'files', 'settings'],
  },
];

export const DEFAULT_LAUNCHER_CONFIG: LauncherUserConfig = {
  layoutMode: 'clean',
  groupStyle: 'grouped',
  columns: 'auto',
  showLiveMetrics: true,
  showComingSoon: false,
  pinnedIds: ['sales', 'purchase', 'inventory', 'reports'],
  hiddenIds: [],
  tileOrder: [],
  customGroups: DEFAULT_LAUNCHER_GROUPS,
};

export const LAUNCHER_PRESETS: Record<
  LauncherPresetId,
  {
    label: string;
    labelAr: string;
    description: string;
    descriptionAr: string;
    config: LauncherUserConfig;
  }
> = {
  default: {
    label: 'Clean Default',
    labelAr: 'الافتراضي النظيف',
    description: 'Minimal icon grid with organized sections',
    descriptionAr: 'شبكة أيقونات نظيفة بأقسام منظمة',
    config: { ...DEFAULT_LAUNCHER_CONFIG },
  },
  supermarket: {
    label: 'Supermarket & Grocery',
    labelAr: 'سوبر ماركت وبقالة',
    description: 'Quick access to POS, Repacking, Barcodes & Stock',
    descriptionAr: 'وصول سريع لنقطة البيع وإعادة التعبئة والباركود والمخزون',
    config: {
      layoutMode: 'clean',
      groupStyle: 'grouped',
      columns: 5,
      showLiveMetrics: false,
      showComingSoon: false,
      pinnedIds: ['sales', 'inventory', 'repacking', 'barcode-print', 'purchase', 'reports'],
      hiddenIds: ['sales-quotation', 'sales-order'],
      tileOrder: [],
      customGroups: DEFAULT_LAUNCHER_GROUPS,
    },
  },
  erp: {
    label: 'Wholesale & ERP',
    labelAr: 'الجملة و ERP',
    description: 'Compact tiles with GRN, Ledger, Banking & Reports',
    descriptionAr: 'بطاقات مدمجة لاستلام البضائع والحسابات والبنوك والتقارير',
    config: {
      layoutMode: 'compact',
      groupStyle: 'grouped',
      columns: 4,
      showLiveMetrics: true,
      showComingSoon: false,
      pinnedIds: ['sales', 'purchase', 'goods-receipt', 'cashbook', 'ledger', 'reports'],
      hiddenIds: [],
      tileOrder: [],
      customGroups: DEFAULT_LAUNCHER_GROUPS,
    },
  },
  cashier: {
    label: 'Minimal Cashier',
    labelAr: 'كاشير مبسط',
    description: 'Flat clean grid with only daily counter screens',
    descriptionAr: 'شبكة مسطحة نظيفة لشاشات الكاشير اليومية فقط',
    config: {
      layoutMode: 'clean',
      groupStyle: 'flat',
      columns: 4,
      showLiveMetrics: false,
      showComingSoon: false,
      pinnedIds: ['sales', 'sales-return', 'organization-shift', 'reports'],
      hiddenIds: [
        'purchase',
        'goods-receipt',
        'purchase-return',
        'sales-order',
        'sales-quotation',
        'banking',
        'ledger',
        'files',
      ],
      tileOrder: ['sales', 'sales-return', 'inventory', 'organization-shift', 'reports'],
      customGroups: DEFAULT_LAUNCHER_GROUPS,
    },
  },
};

function storageKey(username?: string | null): string {
  const user = (username || 'default').trim().toLocaleLowerCase();
  return `aptpos_launcher_config_v1:${user}`;
}

export function loadLauncherConfig(username?: string | null): LauncherUserConfig {
  try {
    const raw = localStorage.getItem(storageKey(username));
    if (!raw) return { ...DEFAULT_LAUNCHER_CONFIG };
    const parsed = JSON.parse(raw) as Partial<LauncherUserConfig>;
    return {
      layoutMode:
        parsed.layoutMode === 'clean' ||
        parsed.layoutMode === 'compact' ||
        parsed.layoutMode === 'dashboard'
          ? parsed.layoutMode
          : DEFAULT_LAUNCHER_CONFIG.layoutMode,
      groupStyle: parsed.groupStyle === 'flat' ? 'flat' : 'grouped',
      columns:
        parsed.columns === 4 || parsed.columns === 5 || parsed.columns === 6
          ? parsed.columns
          : 'auto',
      showLiveMetrics:
        typeof parsed.showLiveMetrics === 'boolean'
          ? parsed.showLiveMetrics
          : DEFAULT_LAUNCHER_CONFIG.showLiveMetrics,
      showComingSoon:
        typeof parsed.showComingSoon === 'boolean'
          ? parsed.showComingSoon
          : DEFAULT_LAUNCHER_CONFIG.showComingSoon,
      pinnedIds: Array.isArray(parsed.pinnedIds)
        ? parsed.pinnedIds.filter((id): id is string => typeof id === 'string')
        : DEFAULT_LAUNCHER_CONFIG.pinnedIds,
      hiddenIds: Array.isArray(parsed.hiddenIds)
        ? parsed.hiddenIds.filter((id): id is string => typeof id === 'string')
        : [],
      tileOrder: Array.isArray(parsed.tileOrder)
        ? parsed.tileOrder.filter((id): id is string => typeof id === 'string')
        : [],
      customGroups:
        Array.isArray(parsed.customGroups) && parsed.customGroups.length > 0
          ? parsed.customGroups
          : DEFAULT_LAUNCHER_GROUPS,
    };
  } catch {
    return { ...DEFAULT_LAUNCHER_CONFIG };
  }
}

export function saveLauncherConfig(
  config: LauncherUserConfig,
  username?: string | null
): void {
  try {
    localStorage.setItem(storageKey(username), JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}
