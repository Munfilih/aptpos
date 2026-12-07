import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Grid2x2,
  LayoutGrid,
  LayoutList,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import {
  DEFAULT_LAUNCHER_CONFIG,
  DEFAULT_LAUNCHER_GROUPS,
  LAUNCHER_PRESETS,
  type LauncherColumns,
  type LauncherLayoutMode,
  type LauncherPresetId,
  type LauncherUserConfig,
} from '../utils/launcherConfig';

export interface LauncherCustomizableItem {
  id: string;
  label: string;
  labelAr: string;
  comingSoon?: boolean;
}

interface LauncherCustomizeModalProps {
  config: LauncherUserConfig;
  items: LauncherCustomizableItem[];
  isRtl: boolean;
  onChange: (next: LauncherUserConfig) => void;
  onClose: () => void;
}

export const LauncherCustomizeModal: React.FC<LauncherCustomizeModalProps> = ({
  config,
  items,
  isRtl,
  onChange,
  onClose,
}) => {
  const text = (en: string, ar: string) => (isRtl ? ar : en);
  const [tab, setTab] = useState<'layout' | 'tiles' | 'groups'>('layout');
  const [search, setSearch] = useState('');

  const orderedItems = useMemo(() => {
    const orderMap = new Map(config.tileOrder.map((id, idx) => [id, idx]));
    const sorted = [...items].sort((a, b) => {
      const aPinned = config.pinnedIds.includes(a.id) ? 0 : 1;
      const bPinned = config.pinnedIds.includes(b.id) ? 0 : 1;
      if (aPinned !== bPinned) return aPinned - bPinned;
      const aIdx = orderMap.get(a.id) ?? 9999;
      const bIdx = orderMap.get(b.id) ?? 9999;
      if (aIdx !== bIdx) return aIdx - bIdx;
      return a.label.localeCompare(b.label);
    });
    const q = search.trim().toLocaleLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (it) =>
        it.label.toLocaleLowerCase().includes(q) ||
        it.labelAr.toLocaleLowerCase().includes(q) ||
        it.id.toLocaleLowerCase().includes(q)
    );
  }, [items, config.pinnedIds, config.tileOrder, search]);

  const togglePin = (id: string) => {
    const exists = config.pinnedIds.includes(id);
    const nextPinned = exists
      ? config.pinnedIds.filter((x) => x !== id)
      : [...config.pinnedIds, id];
    // If pinning a hidden item, automatically unhide it
    const nextHidden = exists ? config.hiddenIds : config.hiddenIds.filter((x) => x !== id);
    onChange({ ...config, pinnedIds: nextPinned, hiddenIds: nextHidden });
  };

  const toggleHidden = (id: string) => {
    const isHidden = config.hiddenIds.includes(id);
    const nextHidden = isHidden
      ? config.hiddenIds.filter((x) => x !== id)
      : [...config.hiddenIds, id];
    const nextPinned = isHidden
      ? config.pinnedIds
      : config.pinnedIds.filter((x) => x !== id);
    onChange({ ...config, hiddenIds: nextHidden, pinnedIds: nextPinned });
  };

  const moveTile = (id: string, delta: -1 | 1) => {
    const baseOrder =
      config.tileOrder.length > 0
        ? [...config.tileOrder, ...items.map((i) => i.id).filter((i) => !config.tileOrder.includes(i))]
        : items.map((i) => i.id);
    const idx = baseOrder.indexOf(id);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= baseOrder.length) return;
    [baseOrder[idx], baseOrder[targetIdx]] = [baseOrder[targetIdx], baseOrder[idx]];
    onChange({ ...config, tileOrder: baseOrder });
  };

  const moveGroup = (index: number, delta: -1 | 1) => {
    const groups = [...config.customGroups];
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= groups.length) return;
    [groups[index], groups[nextIdx]] = [groups[nextIdx], groups[index]];
    onChange({ ...config, customGroups: groups });
  };

  const applyPreset = (presetId: LauncherPresetId) => {
    onChange({ ...LAUNCHER_PRESETS[presetId].config });
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="launcher-customize-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        dir={isRtl ? 'rtl' : 'ltr'}
        className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-700 text-white">
              <SlidersHorizontal className="h-4 w-4" />
            </span>
            <div>
              <h2 id="launcher-customize-title" className="text-sm font-extrabold text-slate-900">
                {text('Customize Launcher', 'تخصيص القائمة الرئيسية')}
              </h2>
              <p className="text-[11px] text-slate-500">
                {text(
                  'Choose your layout, pin favorite screens, or hide modules you rarely use',
                  'اختر التخطيط وثبّت الشاشات المفضلة أو أخفِ الوحدات غير المستخدمة'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={text('Close', 'إغلاق')}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Tabs */}
        <div className="flex shrink-0 items-center gap-1 border-b border-slate-200 bg-white px-5 pt-2.5">
          {(
            [
              { id: 'layout', label: text('Layout & Presets', 'التخطيط والقوالب') },
              {
                id: 'tiles',
                label: `${text('Tiles & Favorites', 'الشاشات والمفضلة')} (${config.pinnedIds.length})`,
              },
              { id: 'groups', label: text('Sections', 'الأقسام') },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`border-b-2 px-3.5 py-2 text-xs font-bold transition ${
                tab === t.id
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {tab === 'layout' && (
            <div className="space-y-5">
              {/* Layout Mode */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {text('Tile Style', 'نمط العرض')}
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      {
                        id: 'clean' as LauncherLayoutMode,
                        icon: Grid2x2,
                        title: text('Clean Icons', 'أيقونات نظيفة'),
                        desc: text('Minimal icon + title grid', 'أيقونة وعنوان فقط بدون ازدحام'),
                      },
                      {
                        id: 'compact' as LauncherLayoutMode,
                        icon: LayoutList,
                        title: text('Compact Tiles', 'بطاقات مدمجة'),
                        desc: text('Horizontal tiles with badges', 'بطاقات أفقية مدمجة'),
                      },
                      {
                        id: 'dashboard' as LauncherLayoutMode,
                        icon: LayoutGrid,
                        title: text('Dashboard Cards', 'بطاقات لوحة التحكم'),
                        desc: text('Rich cards with live KPIs', 'بطاقات غنية بمؤشرات مباشرة'),
                      },
                    ] as const
                  ).map((mode) => {
                    const Icon = mode.icon;
                    const active = config.layoutMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => onChange({ ...config, layoutMode: mode.id })}
                        className={`flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-start transition ${
                          active
                            ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <Icon className={`h-4 w-4 ${active ? 'text-blue-700' : 'text-slate-500'}`} />
                        <span className="text-xs font-bold text-slate-900">{mode.title}</span>
                        <span className="text-[11px] text-slate-500">{mode.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Group style + Columns */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {text('Organization', 'التنظيم')}
                  </p>
                  <div className="inline-flex w-full rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => onChange({ ...config, groupStyle: 'grouped' })}
                      className={`flex-1 rounded-lg py-1.5 transition ${
                        config.groupStyle === 'grouped'
                          ? 'bg-white text-blue-700 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      {text('Grouped Sections', 'مجموعات منظمة')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onChange({ ...config, groupStyle: 'flat' })}
                      className={`flex-1 rounded-lg py-1.5 transition ${
                        config.groupStyle === 'flat'
                          ? 'bg-white text-blue-700 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      {text('Flat Grid', 'شبكة مسطحة')}
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {text('Desktop Columns', 'عدد الأعمدة')}
                  </p>
                  <div className="inline-flex w-full rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
                    {(['auto', 4, 5, 6] as LauncherColumns[]).map((col) => (
                      <button
                        key={String(col)}
                        type="button"
                        onClick={() => onChange({ ...config, columns: col })}
                        className={`flex-1 rounded-lg py-1.5 transition ${
                          config.columns === col
                            ? 'bg-white text-blue-700 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        {col === 'auto' ? text('Auto', 'تلقائي') : String(col)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Toggles */}
              <div className="flex flex-wrap gap-4 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs">
                <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={config.showLiveMetrics}
                    onChange={(e) => onChange({ ...config, showLiveMetrics: e.target.checked })}
                    className="accent-blue-700"
                  />
                  <span>{text('Show Live KPIs (Dashboard mode)', 'إظهار المؤشرات المباشرة')}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={config.showComingSoon}
                    onChange={(e) => onChange({ ...config, showComingSoon: e.target.checked })}
                    className="accent-blue-700"
                  />
                  <span>{text('Show "Coming Soon" tiles', 'إظهار الشاشات القادمة قريباً')}</span>
                </label>
              </div>

              {/* Quick Business Presets */}
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                  <span>{text('1-Click Business Presets', 'قوالب سريعة حسب النشاط')}</span>
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(Object.keys(LAUNCHER_PRESETS) as LauncherPresetId[]).map((presetId) => {
                    const preset = LAUNCHER_PRESETS[presetId];
                    return (
                      <button
                        key={presetId}
                        type="button"
                        onClick={() => applyPreset(presetId)}
                        className="flex flex-col items-start rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-start transition hover:border-blue-400 hover:bg-blue-50/40"
                      >
                        <span className="text-xs font-bold text-slate-900">
                          {isRtl ? preset.labelAr : preset.label}
                        </span>
                        <span className="mt-0.5 text-[11px] text-slate-500">
                          {isRtl ? preset.descriptionAr : preset.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'tiles' && (
            <div className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={text('Filter screens...', 'بحث في الشاشات...')}
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 ps-8 pe-3 text-xs focus:border-blue-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                {orderedItems.map((item) => {
                  const isPinned = config.pinnedIds.includes(item.id);
                  const isHidden = config.hiddenIds.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs ${
                        isHidden ? 'bg-slate-50/80 opacity-60' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-semibold text-slate-900">
                          {isRtl ? item.labelAr : item.label}
                        </span>
                        {item.comingSoon && (
                          <span className="ms-2 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                            {text('Soon', 'قريباً')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => togglePin(item.id)}
                          title={isPinned ? text('Unpin from Favorites', 'إزالة من المفضلة') : text('Pin to Favorites', 'تثبيت في المفضلة')}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition ${
                            isPinned
                              ? 'border-amber-300 bg-amber-50 text-amber-600'
                              : 'border-slate-200 bg-white text-slate-400 hover:text-amber-600'
                          }`}
                        >
                          <Star className={`h-3.5 w-3.5 ${isPinned ? 'fill-amber-500' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleHidden(item.id)}
                          title={isHidden ? text('Show tile', 'إظهار') : text('Hide tile', 'إخفاء')}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition ${
                            isHidden
                              ? 'border-rose-200 bg-rose-50 text-rose-600'
                              : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          {isHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => moveTile(item.id, -1)}
                          title={text('Move up', 'لأعلى')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveTile(item.id, 1)}
                          title={text('Move down', 'لأسفل')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'groups' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-500">
                  {text('Rename or reorder Launcher sections:', 'أعد تسمية أو ترتيب أقسام القائمة الرئيسية:')}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onChange({ ...config, customGroups: DEFAULT_LAUNCHER_GROUPS })
                  }
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  {text('Reset sections', 'استعادة الأقسام')}
                </button>
              </div>
              <div className="space-y-2">
                {config.customGroups.map((group, idx) => (
                  <div
                    key={group.id}
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3"
                  >
                    <span className={`h-3 w-3 shrink-0 rounded-full ${group.dot}`} />
                    <input
                      type="text"
                      value={group.label}
                      onChange={(e) => {
                        const next = config.customGroups.map((g, i) =>
                          i === idx ? { ...g, label: e.target.value } : g
                        );
                        onChange({ ...config, customGroups: next });
                      }}
                      placeholder="English label"
                      className="h-8 min-w-[140px] flex-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold"
                    />
                    <input
                      type="text"
                      dir="rtl"
                      value={group.labelAr}
                      onChange={(e) => {
                        const next = config.customGroups.map((g, i) =>
                          i === idx ? { ...g, labelAr: e.target.value } : g
                        );
                        onChange({ ...config, customGroups: next });
                      }}
                      placeholder="الاسم بالعربية"
                      className="h-8 min-w-[140px] flex-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold"
                    />
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveGroup(idx, -1)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === config.customGroups.length - 1}
                        onClick={() => moveGroup(idx, 1)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_LAUNCHER_CONFIG })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{text('Reset Default', 'استعادة الافتراضي')}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-blue-700 px-5 py-2 text-xs font-bold text-white hover:bg-blue-800"
          >
            {text('Done', 'تم')}
          </button>
        </footer>
      </section>
    </div>
  );
};
