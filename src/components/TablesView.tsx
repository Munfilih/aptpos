import React, { useEffect, useMemo, useState } from 'react';
import {
  UtensilsCrossed,
  Users,
  Clock,
  ArrowRightLeft,
  GitMerge,
  Plus,
  Trash2,
  X,
  Settings,
  Receipt,
  ClipboardList,
} from 'lucide-react';
import type {
  RestaurantFloor,
  RestaurantTable,
  RunningOrder,
  StoreSettings,
} from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';

interface TablesViewProps {
  floors: RestaurantFloor[];
  tables: RestaurantTable[];
  runningOrders: RunningOrder[];
  settings: StoreSettings;
  onRefresh: () => Promise<void>;
  onSelectTable: (table: RestaurantTable, existingOrder: RunningOrder | null) => void;
  onOpenOrdersBoard?: () => void;
}

function formatElapsedMinutes(isoDate: string, nowMs: number, isRtl: boolean): string {
  const diffMin = Math.max(0, Math.floor((nowMs - new Date(isoDate).getTime()) / 60000));
  if (diffMin < 60) return isRtl ? `${diffMin} د` : `${diffMin}m`;
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return isRtl ? `${hrs} س ${mins} د` : `${hrs}h ${mins}m`;
}

export const TablesView: React.FC<TablesViewProps> = ({
  floors,
  tables,
  runningOrders,
  settings,
  onRefresh,
  onSelectTable,
  onOpenOrdersBoard,
}) => {
  const { isRtl } = useLanguage();
  const c = settings.currencySymbol || 'SAR';
  const dec = settings.decimalPoints ?? 2;

  const [selectedFloorId, setSelectedFloorId] = useState<number | 'all'>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [manageOpen, setManageOpen] = useState(false);
  const [transferOrder, setTransferOrder] = useState<RunningOrder | null>(null);
  const [mergeOrder, setMergeOrder] = useState<RunningOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Manage modal form states
  const [newFloorName, setNewFloorName] = useState('');
  const [newFloorNameAr, setNewFloorNameAr] = useState('');
  const [bulkFloorId, setBulkFloorId] = useState<number>(() => floors[0]?.id || 0);
  const [bulkPrefix, setBulkPrefix] = useState('T');
  const [bulkStart, setBulkStart] = useState('1');
  const [bulkCount, setBulkCount] = useState('6');
  const [bulkSeats, setBulkSeats] = useState('4');

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!bulkFloorId && floors[0]) {
      setBulkFloorId(floors[0].id);
    }
  }, [floors, bulkFloorId]);

  const orderByTableId = useMemo(() => {
    const map = new Map<number, RunningOrder>();
    for (const order of runningOrders) {
      if (order.tableId) map.set(order.tableId, order);
    }
    return map;
  }, [runningOrders]);

  const visibleTables = useMemo(
    () =>
      selectedFloorId === 'all'
        ? tables
        : tables.filter((t) => t.floorId === selectedFloorId),
    [tables, selectedFloorId]
  );

  const floorById = useMemo(
    () => new Map(floors.map((f) => [f.id, f])),
    [floors]
  );

  const stats = useMemo(() => {
    let available = 0;
    let occupied = 0;
    let billPrinted = 0;
    for (const t of visibleTables) {
      const ord = orderByTableId.get(t.id);
      if (!ord) available += 1;
      else if (ord.billPrinted) billPrinted += 1;
      else occupied += 1;
    }
    return { available, occupied, billPrinted };
  }, [visibleTables, orderByTableId]);

  const availableTables = useMemo(
    () => tables.filter((t) => !orderByTableId.has(t.id)),
    [tables, orderByTableId]
  );

  const occupiedOrders = useMemo(
    () => runningOrders.filter((o) => Boolean(o.tableId)),
    [runningOrders]
  );

  const handleTransfer = async (targetTableId: number) => {
    if (!transferOrder) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/restaurant/orders/${transferOrder.id}/transfer`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetTableId }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not transfer table.');
      setTransferOrder(null);
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleMerge = async (targetOrderId: number) => {
    if (!mergeOrder) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/restaurant/orders/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceOrderId: mergeOrder.id, targetOrderId }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not merge tables.');
      setMergeOrder(null);
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAddFloor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFloorName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/restaurant/floors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newFloorName.trim(), nameAr: newFloorNameAr.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not add floor.');
      setNewFloorName('');
      setNewFloorNameAr('');
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFloor = async (floorId: number) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/restaurant/floors/${floorId}`, { method: 'DELETE' });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not delete floor.');
      if (selectedFloorId === floorId) setSelectedFloorId('all');
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleBulkCreateTables = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkFloorId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/restaurant/tables/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          floorId: bulkFloorId,
          prefix: bulkPrefix.trim() || 'T',
          startNumber: Number(bulkStart) || 1,
          count: Number(bulkCount) || 4,
          seats: Number(bulkSeats) || 4,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not create tables.');
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTable = async (tableId: number) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/restaurant/tables/${tableId}`, { method: 'DELETE' });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not delete table.');
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="flex flex-1 flex-col min-h-0 bg-slate-50 overflow-hidden">
      {/* Top Toolbar */}
      <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setSelectedFloorId('all')}
              className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                selectedFloorId === 'all'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {isRtl ? 'كل الصالات' : 'All Floors'} ({tables.length})
            </button>
            {floors.map((floor) => {
              const count = tables.filter((t) => t.floorId === floor.id).length;
              const active = selectedFloorId === floor.id;
              return (
                <button
                  key={floor.id}
                  type="button"
                  onClick={() => setSelectedFloorId(floor.id)}
                  className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                    active
                      ? 'bg-blue-700 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {isRtl && floor.nameAr ? floor.nameAr : floor.name} ({count})
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-3 rounded-xl bg-slate-100 px-3 py-1.5 text-[11px] font-bold">
            <span className="flex items-center gap-1.5 text-emerald-700">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              {stats.available} {isRtl ? 'متاحة' : 'Available'}
            </span>
            <span className="flex items-center gap-1.5 text-amber-700">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
              {stats.occupied} {isRtl ? 'مشغولة' : 'Occupied'}
            </span>
            {stats.billPrinted > 0 && (
              <span className="flex items-center gap-1.5 text-sky-700">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
                {stats.billPrinted} {isRtl ? 'فاتورة مطبوعة' : 'Bill Printed'}
              </span>
            )}
          </div>

          {settings.enableOrderManagement && onOpenOrdersBoard && (
            <button
              type="button"
              onClick={onOpenOrdersBoard}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <ClipboardList className="h-3.5 w-3.5 text-blue-700" />
              <span>{isRtl ? 'شاشة الطلبات' : 'Orders Board'}</span>
              {runningOrders.length > 0 && (
                <span className="rounded-full bg-blue-700 px-1.5 py-0.5 font-mono text-[10px] text-white">
                  {runningOrders.length}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setError(null);
              setManageOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-800 shadow-xs"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>{isRtl ? 'إدارة الطاولات' : 'Manage Tables'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="mx-4 mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      {/* Visual Tables Grid */}
      <div className="flex-1 overflow-y-auto p-4">
        {visibleTables.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white text-center p-6">
            <UtensilsCrossed className="h-10 w-10 text-slate-300 mb-2" />
            <p className="text-sm font-bold text-slate-700">
              {isRtl ? 'لا توجد طاولات في هذه الصالة بعد' : 'No tables in this floor yet'}
            </p>
            <button
              type="button"
              onClick={() => setManageOpen(true)}
              className="mt-3 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800"
            >
              {isRtl ? 'إضافة طاولات' : 'Add Tables'}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {visibleTables.map((table) => {
              const order = orderByTableId.get(table.id) || null;
              const floor = floorById.get(table.floorId);
              const isOccupied = Boolean(order);
              const isBillPrinted = Boolean(order?.billPrinted);
              const itemCount = order ? order.items.reduce((s, i) => s + i.quantity, 0) : 0;

              return (
                <div
                  key={table.id}
                  onClick={() => onSelectTable(table, order)}
                  className={`group relative flex min-h-[146px] cursor-pointer flex-col justify-between rounded-2xl border-2 p-3.5 transition-all hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.98] select-none ${
                    isBillPrinted
                      ? 'border-sky-500 bg-sky-50/70 shadow-sm'
                      : isOccupied
                        ? 'border-amber-500 bg-amber-50/70 shadow-sm'
                        : 'border-slate-200 bg-white hover:border-emerald-500 shadow-xs'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                            isBillPrinted
                              ? 'bg-sky-500'
                              : isOccupied
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }`}
                        />
                        <span className="text-lg font-extrabold tracking-tight text-slate-900">
                          {table.code}
                        </span>
                      </div>
                      {floor && selectedFloorId === 'all' && (
                        <span className="block truncate text-[10px] font-semibold text-slate-500">
                          {isRtl && floor.nameAr ? floor.nameAr : floor.name}
                        </span>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200/80">
                      <Users className="h-3 w-3" />
                      {table.seats}
                    </span>
                  </div>

                  {order ? (
                    <div className="mt-2 space-y-1.5">
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="font-mono text-base font-extrabold text-slate-900 tabular-nums">
                          {c} {order.total.toFixed(dec)}
                        </span>
                        <span className="text-[10px] font-bold text-slate-600">
                          {itemCount} {isRtl ? 'صنف' : 'items'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatElapsedMinutes(order.createdAt, nowMs, isRtl)}
                        </span>
                        <span className="truncate max-w-[90px]">{order.waiterName}</span>
                      </div>
                      <div
                        className="flex items-center justify-end gap-1 border-t border-slate-200/70 pt-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isBillPrinted && (
                          <span className="me-auto inline-flex items-center gap-0.5 text-[10px] font-bold text-sky-700">
                            <Receipt className="h-3 w-3" />
                            {isRtl ? 'مطبوعة' : 'Billed'}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setTransferOrder(order)}
                          className="rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-blue-50 hover:text-blue-700"
                          title={isRtl ? 'نقل الطاولة' : 'Transfer table'}
                        >
                          <ArrowRightLeft className="h-3 w-3" />
                        </button>
                        {occupiedOrders.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setMergeOrder(order)}
                            className="rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-purple-50 hover:text-purple-700"
                            title={isRtl ? 'دمج طاولة' : 'Merge table'}
                          >
                            <GitMerge className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 flex items-center justify-between text-[11px] font-semibold text-emerald-700">
                      <span>{isRtl ? 'متاحة للطلب' : 'Available'}</span>
                      <span className="text-[10px] text-slate-400 group-hover:text-emerald-700">
                        {isRtl ? 'انقر للفتح ←' : 'Tap to open →'}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Transfer Table Modal */}
      {transferOrder && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setTransferOrder(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h3 className="text-sm font-bold text-slate-900">
                {isRtl
                  ? `نقل طلب ${transferOrder.tableCode || transferOrder.orderNumber} إلى طاولة`
                  : `Transfer ${transferOrder.tableCode || transferOrder.orderNumber} to Table`}
              </h3>
              <button
                type="button"
                onClick={() => setTransferOrder(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[55vh] overflow-y-auto p-4">
              {availableTables.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  {isRtl ? 'لا توجد طاولات فارغة حالياً.' : 'No empty tables available right now.'}
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {availableTables.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleTransfer(t.id)}
                      className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 py-3 px-2 font-bold text-slate-900 hover:border-blue-600 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-50"
                    >
                      <span className="text-sm">{t.code}</span>
                      <span className="text-[10px] font-medium text-slate-500">
                        {t.seats} {isRtl ? 'مقاعد' : 'seats'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Merge Tables Modal */}
      {mergeOrder && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setMergeOrder(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h3 className="text-sm font-bold text-slate-900">
                {isRtl
                  ? `دمج ${mergeOrder.tableCode} في طاولة أخرى`
                  : `Merge ${mergeOrder.tableCode} into Another Table`}
              </h3>
              <button
                type="button"
                onClick={() => setMergeOrder(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[55vh] overflow-y-auto p-4 space-y-2">
              {occupiedOrders
                .filter((o) => o.id !== mergeOrder.id)
                .map((target) => (
                  <button
                    key={target.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleMerge(target.id)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-start hover:border-purple-600 hover:bg-purple-50 disabled:opacity-50"
                  >
                    <div>
                      <span className="text-sm font-bold text-slate-900">{target.tableCode}</span>
                      <span className="ms-2 text-xs text-slate-500">{target.orderNumber}</span>
                    </div>
                    <span className="font-mono text-xs font-bold text-slate-800">
                      {c} {target.total.toFixed(dec)}
                    </span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Manage Floors & Tables Modal */}
      {manageOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setManageOpen(false);
          }}
        >
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">
                {isRtl ? 'إدارة الصالات والطاولات' : 'Manage Floors & Tables'}
              </h3>
              <button
                type="button"
                onClick={() => setManageOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Add Floor */}
              <form onSubmit={handleAddFloor} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                <h4 className="text-xs font-bold text-slate-800">
                  {isRtl ? 'إضافة صالة / قسم جديد' : 'Add Floor / Dining Section'}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    value={newFloorName}
                    onChange={(e) => setNewFloorName(e.target.value)}
                    placeholder={isRtl ? 'الاسم (مثال: Family Section)' : 'Name (e.g. Family Section)'}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <input
                    type="text"
                    dir="rtl"
                    value={newFloorNameAr}
                    onChange={(e) => setNewFloorNameAr(e.target.value)}
                    placeholder="الاسم بالعربي (مثال: قسم العائلات)"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{isRtl ? 'إضافة صالة' : 'Add Floor'}</span>
                  </button>
                </div>
                {floors.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {floors.map((f) => (
                      <span
                        key={f.id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                      >
                        <span>{isRtl && f.nameAr ? f.nameAr : f.name}</span>
                        <button
                          type="button"
                          onClick={() => void handleDeleteFloor(f.id)}
                          className="text-slate-400 hover:text-red-600"
                          title={isRtl ? 'حذف الصالة' : 'Delete floor'}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </form>

              {/* Bulk Create Tables */}
              <form onSubmit={handleBulkCreateTables} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                <h4 className="text-xs font-bold text-slate-800">
                  {isRtl ? 'إنشاء طاولات سريع (دفعة واحدة)' : 'Quick Bulk Create Tables'}
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <select
                    value={bulkFloorId}
                    onChange={(e) => setBulkFloorId(Number(e.target.value))}
                    className="col-span-2 sm:col-span-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                  >
                    {floors.map((f) => (
                      <option key={f.id} value={f.id}>
                        {isRtl && f.nameAr ? f.nameAr : f.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={bulkPrefix}
                    onChange={(e) => setBulkPrefix(e.target.value)}
                    placeholder="Prefix (T)"
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono text-slate-900"
                  />
                  <input
                    type="number"
                    min={1}
                    value={bulkStart}
                    onChange={(e) => setBulkStart(e.target.value)}
                    placeholder="Start #"
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono text-slate-900"
                  />
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={bulkCount}
                    onChange={(e) => setBulkCount(e.target.value)}
                    placeholder="Count"
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono text-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={busy || !bulkFloorId}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{isRtl ? 'إنشاء' : 'Generate'}</span>
                  </button>
                </div>
              </form>

              {/* Existing Tables List */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-800">
                  {isRtl ? `الطاولات الحالية (${tables.length})` : `Current Tables (${tables.length})`}
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {tables.map((t) => {
                    const floor = floorById.get(t.floorId);
                    return (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900">{t.code}</div>
                          <div className="truncate text-[10px] text-slate-500">
                            {floor ? (isRtl && floor.nameAr ? floor.nameAr : floor.name) : ''} · {t.seats}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteTable(t.id)}
                          disabled={busy}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          title={isRtl ? 'حذف الطاولة' : 'Delete table'}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
