import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  CheckCircle2,
  ChefHat,
  UtensilsCrossed,
  ShoppingBag,
  Truck,
  Trash2,
  RefreshCw,
  ArrowRight,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import type {
  RunningOrder,
  RunningOrderStatus,
  StoreSettings,
} from '../types/pos';
import { useLanguage } from '../i18n/LanguageContext';

interface OrdersBoardViewProps {
  runningOrders: RunningOrder[];
  settings: StoreSettings;
  onRefresh: () => Promise<void>;
  onOpenOrderInRegister: (order: RunningOrder) => void;
  onOpenTables?: () => void;
}

const STATUS_META: Record<
  RunningOrderStatus,
  { en: string; ar: string; badge: string; next?: RunningOrderStatus; nextEn?: string; nextAr?: string }
> = {
  NEW: {
    en: 'New',
    ar: 'جديد',
    badge: 'bg-blue-100 text-blue-800 border-blue-200',
    next: 'PREPARING',
    nextEn: 'Start Preparing',
    nextAr: 'بدء التحضير',
  },
  PREPARING: {
    en: 'Preparing',
    ar: 'قيد التحضير',
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
    next: 'READY',
    nextEn: 'Mark Ready',
    nextAr: 'جاهز للتقديم',
  },
  READY: {
    en: 'Ready',
    ar: 'جاهز',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    next: 'SERVED',
    nextEn: 'Mark Served',
    nextAr: 'تم التقديم',
  },
  SERVED: {
    en: 'Served',
    ar: 'تم التقديم',
    badge: 'bg-slate-200 text-slate-700 border-slate-300',
  },
};

export const OrdersBoardView: React.FC<OrdersBoardViewProps> = ({
  runningOrders,
  settings,
  onRefresh,
  onOpenOrderInRegister,
  onOpenTables,
}) => {
  const { isRtl } = useLanguage();
  const c = settings.currencySymbol || 'SAR';
  const dec = settings.decimalPoints ?? 2;

  const [statusFilter, setStatusFilter] = useState<'ALL' | RunningOrderStatus>('ALL');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyId, setBusyId] = useState<number | null>(null);
  const [kdsMode, setKdsMode] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const counts = useMemo(() => {
    const res = { ALL: runningOrders.length, NEW: 0, PREPARING: 0, READY: 0, SERVED: 0 };
    for (const o of runningOrders) {
      res[o.status] = (res[o.status] || 0) + 1;
    }
    return res;
  }, [runningOrders]);

  const filteredOrders = useMemo(
    () =>
      statusFilter === 'ALL'
        ? runningOrders
        : runningOrders.filter((o) => o.status === statusFilter),
    [runningOrders, statusFilter]
  );

  const handleAdvanceStatus = async (orderId: number, status: RunningOrderStatus) => {
    setBusyId(orderId);
    try {
      await fetch(`/api/restaurant/orders/${orderId}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteOrder = async (order: RunningOrder) => {
    const confirmed = window.confirm(
      isRtl
        ? `هل تريد إلغاء الطلب ${order.orderNumber}؟`
        : `Cancel and remove running order ${order.orderNumber}?`
    );
    if (!confirmed) return;
    setBusyId(order.id);
    try {
      await fetch(`/api/restaurant/orders/${order.id}`, { method: 'DELETE' });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`flex flex-1 flex-col min-h-0 overflow-hidden ${
        kdsMode ? 'fixed inset-0 z-[90] bg-slate-950 text-white' : 'bg-slate-50'
      }`}
    >
      {/* Top Status Filter Bar */}
      <div
        className={`shrink-0 border-b px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
          kdsMode ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', 'NEW', 'PREPARING', 'READY', 'SERVED'] as const).map((key) => {
            const active = statusFilter === key;
            const label =
              key === 'ALL'
                ? isRtl
                  ? 'كل الطلبات'
                  : 'All Active'
                : isRtl
                  ? STATUS_META[key].ar
                  : STATUS_META[key].en;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                  active
                    ? 'bg-blue-700 text-white shadow-xs'
                    : kdsMode
                      ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <span>{label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                    active ? 'bg-white/20 text-white' : 'bg-black/10'
                  }`}
                >
                  {counts[key]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {settings.enableTableManagement && onOpenTables && !kdsMode && (
            <button
              type="button"
              onClick={onOpenTables}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <UtensilsCrossed className="h-3.5 w-3.5 text-emerald-700" />
              <span>{isRtl ? 'الطاولات' : 'Tables'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void onRefresh()}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
              kdsMode
                ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{isRtl ? 'تحديث' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={() => setKdsMode((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            {kdsMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{kdsMode ? (isRtl ? 'خروج من KDS' : 'Exit KDS') : (isRtl ? 'شاشة المطبخ KDS' : 'Kitchen Display')}</span>
          </button>
        </div>
      </div>

      {/* Live Orders Grid */}
      <div className="flex-1 overflow-y-auto p-4">
        {filteredOrders.length === 0 ? (
          <div
            className={`flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed p-6 text-center ${
              kdsMode
                ? 'border-slate-800 bg-slate-900/50 text-slate-400'
                : 'border-slate-300 bg-white text-slate-500'
            }`}
          >
            <ChefHat className="mb-2 h-10 w-10 opacity-40" />
            <p className="text-sm font-bold">
              {isRtl ? 'لا توجد طلبات نشطة حالياً' : 'No active running orders'}
            </p>
            <p className="mt-1 text-xs opacity-75">
              {isRtl
                ? 'ستظهر هنا الطلبات المحفوظة من الطاولات أو نقطة البيع فور إرسالها.'
                : 'Orders saved to tables or sent to kitchen will appear here in real time.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredOrders.map((order) => {
              const elapsedMin = Math.max(
                0,
                Math.floor((nowMs - new Date(order.createdAt).getTime()) / 60000)
              );
              const timerColor =
                elapsedMin >= 25
                  ? 'bg-red-600 text-white'
                  : elapsedMin >= 15
                    ? 'bg-amber-500 text-white'
                    : kdsMode
                      ? 'bg-slate-800 text-slate-200'
                      : 'bg-slate-100 text-slate-700';
              const meta = STATUS_META[order.status];

              return (
                <article
                  key={order.id}
                  className={`flex flex-col justify-between overflow-hidden rounded-2xl border shadow-xs ${
                    kdsMode
                      ? 'border-slate-800 bg-slate-900 text-slate-100'
                      : 'border-slate-200 bg-white text-slate-900'
                  }`}
                >
                  <div>
                    {/* Order Header */}
                    <div
                      className={`flex items-center justify-between gap-2 border-b px-3.5 py-2.5 ${
                        kdsMode ? 'border-slate-800 bg-slate-800/60' : 'border-slate-100 bg-slate-50/80'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {order.tableCode ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2 py-0.5 text-xs font-extrabold text-white">
                              <UtensilsCrossed className="h-3 w-3" />
                              {order.tableCode}
                            </span>
                          ) : order.deliveryPlatformName ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-0.5 text-xs font-extrabold text-white">
                              <Truck className="h-3 w-3" />
                              {order.deliveryPlatformName}
                              {order.deliveryOrderRef ? ` #${order.deliveryOrderRef.replace(/^#/, '')}` : ''}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2 py-0.5 text-xs font-extrabold text-white">
                              <ShoppingBag className="h-3 w-3" />
                              {order.orderType === 'take_away'
                                ? isRtl
                                  ? 'سفري'
                                  : 'Take Away'
                                : isRtl
                                  ? 'توصيل'
                                  : 'Delivery'}
                            </span>
                          )}
                          <span className="font-mono text-xs font-bold opacity-75">
                            {order.orderNumber}
                          </span>
                        </div>
                        <div className="mt-1 truncate text-[11px] opacity-65">
                          {order.waiterName || order.customerName}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${timerColor}`}>
                          <Clock className="h-3 w-3" />
                          {elapsedMin}m
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.badge}`}>
                          {isRtl ? meta.ar : meta.en}
                        </span>
                      </div>
                    </div>

                    {/* Items List */}
                    <div className="divide-y divide-slate-200/40 px-3.5 py-2">
                      {order.items.map((item) => (
                        <div key={item.lineId} className="flex items-start justify-between gap-2 py-1.5 text-xs">
                          <div className="min-w-0 flex-1">
                            <span className="font-bold">
                              {isRtl && item.nameAr ? item.nameAr : item.name}
                            </span>
                            {item.flavor && (
                              <span className="ms-1.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                                {item.flavor}
                              </span>
                            )}
                            {item.description && (
                              <p className="mt-0.5 text-[11px] opacity-70">{item.description}</p>
                            )}
                          </div>
                          <span className="shrink-0 rounded-md bg-slate-500/15 px-2 py-0.5 font-mono text-xs font-extrabold">
                            {item.quantity}×
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Action Footer */}
                  <div
                    className={`flex items-center justify-between gap-2 border-t px-3.5 py-2.5 ${
                      kdsMode ? 'border-slate-800 bg-slate-900' : 'border-slate-100 bg-slate-50/50'
                    }`}
                  >
                    <span className="font-mono text-xs font-extrabold tabular-nums">
                      {c} {order.total.toFixed(dec)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {meta.next && (
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() => void handleAdvanceStatus(order.id, meta.next!)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{isRtl ? meta.nextAr : meta.nextEn}</span>
                        </button>
                      )}
                      {!kdsMode && (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenOrderInRegister(order)}
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-blue-800"
                          >
                            <span>{isRtl ? 'دفع / فتح' : 'Pay / Open'}</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === order.id}
                            onClick={() => void handleDeleteOrder(order)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            title={isRtl ? 'إلغاء الطلب' : 'Cancel order'}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
