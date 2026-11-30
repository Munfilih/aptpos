import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Package, Store } from 'lucide-react';
import {
  CUSTOMER_DISPLAY_CHANNEL,
  getScreenSaverConfigFromSettings,
  type CustomerDisplayMessage,
  type CustomerDisplaySaleNotice,
  type CustomerDisplayScreenSaverConfig,
  type CustomerDisplaySnapshot,
  type ScreenSaverImageItem,
  type ScreenSaverTransitionEffect,
} from '../utils/customerDisplay';
import type { StoreSettings } from '../types/pos';

const money = (value: number, currencySymbol: string) =>
  `${currencySymbol} ${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const SCREEN_SAVER_KEYFRAMES_CSS = `
@keyframes aptpos-ss-overlay-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes aptpos-ss-fade {
  from { opacity: 0; transform: scale(1.015); }
  to { opacity: 1; transform: scale(1); }
}
@keyframes aptpos-ss-zoom-in {
  from { opacity: 0; transform: scale(1.16); }
  to { opacity: 1; transform: scale(1); }
}
@keyframes aptpos-ss-zoom-out {
  from { opacity: 0; transform: scale(0.86); }
  to { opacity: 1; transform: scale(1); }
}
@keyframes aptpos-ss-slide-left {
  from { opacity: 0.92; transform: translate3d(100%, 0, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@keyframes aptpos-ss-slide-right {
  from { opacity: 0.92; transform: translate3d(-100%, 0, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@keyframes aptpos-ss-slide-up {
  from { opacity: 0.92; transform: translate3d(0, 100%, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@keyframes aptpos-ss-blur {
  from { opacity: 0; filter: blur(26px); transform: scale(1.05); }
  to { opacity: 1; filter: blur(0px); transform: scale(1); }
}
@keyframes aptpos-ss-flip {
  from { opacity: 0; transform: perspective(1400px) rotateY(80deg) scale(0.92); }
  to { opacity: 1; transform: perspective(1400px) rotateY(0deg) scale(1); }
}
`;

const getSlideAnimationStyle = (
  transition: ScreenSaverTransitionEffect | undefined
): React.CSSProperties => {
  const effect: ScreenSaverTransitionEffect = transition || 'fade';
  const easing = 'cubic-bezier(0.22, 1, 0.36, 1)';
  return {
    animation: `aptpos-ss-${effect} 880ms ${easing} both`,
    willChange: 'transform, opacity, filter',
  };
};

interface FallbackStoreMeta {
  storeName?: string;
  storeNameAr?: string;
  storeLogoDataUrl?: string;
  currencySymbol?: string;
  taxRate?: number;
}

export const CustomerDisplay: React.FC = () => {
  const [snapshot, setSnapshot] = useState<CustomerDisplaySnapshot | null>(null);
  const [fallbackMeta, setFallbackMeta] = useState<FallbackStoreMeta>({});
  const [screenSaverConfig, setScreenSaverConfig] = useState<CustomerDisplayScreenSaverConfig>({
    enabled: false,
    timeoutSec: 15,
    slideDurationSec: 6,
    images: [],
  });
  const [completedNotice, setCompletedNotice] = useState<CustomerDisplaySaleNotice | null>(null);
  const [currentTime, setCurrentTime] = useState<Date>(() => new Date());

  // Screen Saver playback state
  const [isScreenSaverActive, setIsScreenSaverActive] = useState(false);
  const [slideState, setSlideState] = useState<{
    index: number;
    prev: ScreenSaverImageItem | null;
    step: number;
  }>({ index: 0, prev: null, step: 0 });
  const [idleTriggerToken, setIdleTriggerToken] = useState(0);

  const itemsContainerRef = useRef<HTMLDivElement | null>(null);
  const completionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Load initial settings directly from backend so Screen Saver & Store branding
  // work immediately even before RegisterView mounts or while configuring in Settings.
  useEffect(() => {
    let active = true;
    void fetch('/api/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Partial<StoreSettings> | null) => {
        if (!active || !data) return;
        setFallbackMeta({
          storeName: data.storeName,
          storeNameAr: data.storeNameAr,
          storeLogoDataUrl: data.storeLogoDataUrl,
          currencySymbol: data.currencySymbol,
          taxRate: data.taxRate,
        });
        setScreenSaverConfig(getScreenSaverConfigFromSettings(data));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const channel = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);

    const showCompletion = (notice: CustomerDisplaySaleNotice) => {
      setIsScreenSaverActive(false);
      setCompletedNotice(notice);
      setIdleTriggerToken((n) => n + 1);
      if (completionTimerRef.current) clearTimeout(completionTimerRef.current);
      completionTimerRef.current = setTimeout(() => {
        setCompletedNotice(null);
        completionTimerRef.current = null;
      }, 4500);
    };

    const handleMessage = (event: MessageEvent<CustomerDisplayMessage>) => {
      const data = event.data;
      if (data.type === 'snapshot') {
        setSnapshot(data.snapshot);
        if (data.snapshot.screenSaver) {
          setScreenSaverConfig(data.snapshot.screenSaver);
        }
        if (
          data.snapshot.lines.length > 0 &&
          data.snapshot.status !== 'saving' &&
          data.snapshot.status !== 'completed'
        ) {
          if (completionTimerRef.current) {
            clearTimeout(completionTimerRef.current);
            completionTimerRef.current = null;
          }
          setCompletedNotice(null);
          setIsScreenSaverActive(false);
        } else if (data.snapshot.completedNotice) {
          showCompletion(data.snapshot.completedNotice);
        }
      } else if (data.type === 'sale-completed') {
        showCompletion(data.notice);
      } else if (data.type === 'settings-updated') {
        setFallbackMeta({
          storeName: data.storeName,
          storeNameAr: data.storeNameAr,
          storeLogoDataUrl: data.storeLogoDataUrl,
          currencySymbol: data.currencySymbol,
          taxRate: data.taxRate,
        });
        setScreenSaverConfig(data.screenSaver);
        setIdleTriggerToken((n) => n + 1);
      }
    };

    channel.addEventListener('message', handleMessage);
    channel.postMessage({ type: 'request' } satisfies CustomerDisplayMessage);

    return () => {
      channel.removeEventListener('message', handleMessage);
      channel.close();
      if (completionTimerRef.current) clearTimeout(completionTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (snapshot?.lines && snapshot.lines.length > 0 && itemsContainerRef.current) {
      itemsContainerRef.current.scrollTo({
        top: itemsContainerRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [snapshot?.lines]);

  const currencySymbol = snapshot?.currencySymbol || fallbackMeta.currencySymbol || 'SAR';
  const storeName = snapshot?.storeName?.trim() || fallbackMeta.storeName?.trim() || 'aptPOS';
  const storeNameAr = snapshot?.storeNameAr?.trim() || fallbackMeta.storeNameAr?.trim();
  const storeLogo = snapshot?.storeLogoDataUrl || fallbackMeta.storeLogoDataUrl;
  const taxRate =
    typeof snapshot?.taxRate === 'number'
      ? snapshot.taxRate
      : typeof fallbackMeta.taxRate === 'number'
        ? fallbackMeta.taxRate
        : 15;
  const lines = snapshot?.lines || [];
  const isEmpty = lines.length === 0;
  const status = snapshot?.status || (isEmpty ? 'idle' : 'active');
  const isCompleting = status === 'completing' && !isEmpty;
  const isSaving = status === 'saving';
  const hasActiveBillActivity = !isEmpty || isCompleting || isSaving;
  const canRunScreenSaver =
    screenSaverConfig.enabled && screenSaverConfig.images.length > 0;

  // Immediately exit Screen Saver if cart becomes active or Screen Saver is disabled
  useEffect(() => {
    if (hasActiveBillActivity || !canRunScreenSaver) {
      setIsScreenSaverActive(false);
      setSlideState((prev) => (prev.prev ? { ...prev, prev: null } : prev));
    }
  }, [hasActiveBillActivity, canRunScreenSaver]);

  // Schedule Screen Saver activation after `timeoutSec` seconds following bill completion / idle
  useEffect(() => {
    if (!canRunScreenSaver || hasActiveBillActivity || isScreenSaverActive) {
      return;
    }

    const delayMs = Math.max(1, screenSaverConfig.timeoutSec) * 1000;
    const timer = setTimeout(() => {
      setCompletedNotice(null);
      if (completionTimerRef.current) {
        clearTimeout(completionTimerRef.current);
        completionTimerRef.current = null;
      }
      setSlideState((prev) => ({ index: 0, prev: null, step: prev.step + 1 }));
      setIsScreenSaverActive(true);
    }, delayMs);

    return () => clearTimeout(timer);
  }, [
    canRunScreenSaver,
    hasActiveBillActivity,
    isScreenSaverActive,
    screenSaverConfig.timeoutSec,
    idleTriggerToken,
  ]);

  // Advance slides when Screen Saver is active and multiple images are configured
  useEffect(() => {
    const slides = screenSaverConfig.images;
    if (!isScreenSaverActive || slides.length <= 1) return;

    const intervalMs = Math.max(2, screenSaverConfig.slideDurationSec) * 1000;
    const timer = setInterval(() => {
      setSlideState((current) => {
        const safeCurrent = current.index % slides.length;
        return {
          index: (safeCurrent + 1) % slides.length,
          prev: slides[safeCurrent] || null,
          step: current.step + 1,
        };
      });
    }, intervalMs);

    return () => clearInterval(timer);
  }, [isScreenSaverActive, screenSaverConfig.images, screenSaverConfig.slideDurationSec]);

  const slides = screenSaverConfig.images;
  const activeSlideIndex = slideState.index;
  const previousSlide = slideState.prev;
  const slideTransitionStep = slideState.step;
  const currentSlide =
    slides.length > 0 ? slides[activeSlideIndex % slides.length] : null;
  const showScreenSaverOverlay =
    isScreenSaverActive && canRunScreenSaver && !hasActiveBillActivity && Boolean(currentSlide);

  const showGreenThankYouPopup =
    !showScreenSaverOverlay && (isSaving || Boolean(completedNotice));

  const formattedTime = currentTime.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  return (
    <main className="relative flex h-screen w-screen min-h-0 flex-col overflow-hidden bg-slate-950 text-slate-100 select-none">
      <style>{SCREEN_SAVER_KEYFRAMES_CSS}</style>

      {/* Subtle Ambient Background */}
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-[20%] -left-[10%] h-[520px] w-[520px] rounded-full bg-blue-600/15 blur-[140px]" />
        <div className="absolute -bottom-[20%] -right-[10%] h-[520px] w-[520px] rounded-full bg-emerald-500/12 blur-[140px]" />
      </div>

      {/* Clean Minimal Header */}
      <header className="relative z-10 flex h-20 shrink-0 items-center justify-between border-b border-white/10 bg-slate-900/50 px-10 backdrop-blur-xl">
        <div className="flex items-center gap-4 min-w-0">
          {storeLogo ? (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/95 p-1.5 shadow">
              <img src={storeLogo} alt={storeName} className="h-full w-full object-contain" />
            </div>
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 shadow">
              <Store className="h-6 w-6 text-white" />
            </div>
          )}
          <div className="flex items-baseline gap-3 min-w-0">
            <h1 className="truncate text-2xl font-bold tracking-tight text-white">{storeName}</h1>
            {storeNameAr && (
              <span className="truncate text-lg font-semibold text-slate-300" dir="rtl">
                {storeNameAr}
              </span>
            )}
          </div>
        </div>

        <div className="font-mono text-lg font-semibold text-slate-300">{formattedTime}</div>
      </header>

      {/* Main Content */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {isEmpty && !isSaving ? (
          /* STATE 1: CLEAN WELCOMING CUSTOMER SCREEN */
          <section className="flex flex-1 flex-col items-center justify-center px-10 text-center">
            {storeLogo ? (
              <div className="mb-8 flex h-28 w-28 items-center justify-center overflow-hidden rounded-3xl bg-white/95 p-3 shadow-2xl">
                <img src={storeLogo} alt={storeName} className="h-full w-full object-contain" />
              </div>
            ) : (
              <div className="mb-8 flex h-28 w-28 items-center justify-center rounded-3xl border border-white/15 bg-gradient-to-br from-cyan-500/20 to-blue-600/20 shadow-2xl">
                <Store className="h-14 w-14 text-cyan-300" />
              </div>
            )}

            <p className="text-lg font-semibold uppercase tracking-[0.28em] text-emerald-400">
              Welcome • أهلاً وسهلاً
            </p>

            <h2 className="mt-4 text-6xl font-black tracking-tight text-white">
              {storeName}
            </h2>

            {storeNameAr && (
              <p className="mt-3 text-3xl font-bold text-slate-300" dir="rtl">
                {storeNameAr}
              </p>
            )}
          </section>
        ) : (
          /* STATE 2 & 3: ENRICHED TICKET + COMPLETING PAYMENT SUMMARY */
          <div className="grid h-full w-full min-h-0 grid-cols-12 gap-8 p-8">
            {/* Left: Clean Enriched Items List */}
            <section className="col-span-7 flex h-full min-h-0 flex-col rounded-3xl border border-white/10 bg-slate-900/60 backdrop-blur-xl">
              <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-7 py-5">
                <h2 className="text-lg font-bold text-white">Items • الأصناف</h2>
                <span className="rounded-full bg-white/10 px-3.5 py-1 font-mono text-xs font-bold text-cyan-300">
                  {lines.length} {lines.length === 1 ? 'Item' : 'Items'}
                </span>
              </div>

              <div
                ref={itemsContainerRef}
                className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-2.5"
              >
                {lines.map((line, index) => {
                  const isLatest = index === lines.length - 1 && !isCompleting;
                  const unitPrice =
                    typeof line.unitPrice === 'number'
                      ? line.unitPrice
                      : line.quantity > 0
                        ? line.lineTotal / line.quantity
                        : 0;

                  return (
                    <div
                      key={line.id}
                      className={`flex items-center gap-4 rounded-2xl border px-5 py-4 transition-all ${
                        isLatest
                          ? 'border-cyan-400/50 bg-cyan-950/35 shadow-md shadow-cyan-950/30'
                          : 'border-white/[0.06] bg-white/[0.03]'
                      }`}
                    >
                      {snapshot?.showProductImages ? (
                        <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-white/95 p-1 shadow">
                          {line.imageData ? (
                            <img
                              src={line.imageData}
                              alt={line.name}
                              className="h-full w-full object-contain"
                            />
                          ) : (
                            <Package className="h-6 w-6 text-slate-400" />
                          )}
                          <span
                            className={`absolute top-0 left-0 flex h-5 min-w-5 items-center justify-center rounded-br-lg px-1 font-mono text-[10px] font-bold ${
                              isLatest
                                ? 'bg-cyan-600 text-white'
                                : 'bg-slate-900/85 text-slate-200'
                            }`}
                          >
                            {index + 1}
                          </span>
                        </div>
                      ) : (
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-mono text-sm font-bold ${
                            isLatest
                              ? 'bg-cyan-500/25 text-cyan-200'
                              : 'bg-white/[0.06] text-slate-400'
                          }`}
                        >
                          {index + 1}
                        </span>
                      )}

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-lg font-bold text-white" dir="auto">
                          {line.name}
                        </p>
                        {line.nameAr && line.nameAr !== line.name && (
                          <p className="truncate text-sm text-slate-400" dir="rtl">
                            {line.nameAr}
                          </p>
                        )}
                      </div>

                      <div className="shrink-0 font-mono text-sm text-slate-300">
                        {line.quantity} × {money(unitPrice, currencySymbol)}
                      </div>

                      <div className="w-32 shrink-0 text-right font-mono text-xl font-extrabold text-white">
                        {money(line.lineTotal, currencySymbol)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Right: Summary (Normal or Completing Checkout) */}
            <section className="col-span-5 flex h-full min-h-0 flex-col justify-between rounded-3xl border border-white/10 bg-slate-900/75 p-8 backdrop-blur-xl">
              <div>
                <div className="flex items-center justify-between border-b border-white/10 pb-5">
                  <h2 className="text-xl font-bold text-white">
                    {isCompleting ? 'Payment Summary • ملخص الدفع' : 'Summary • الملخص'}
                  </h2>
                  {isCompleting && (
                    <span className="rounded-full bg-amber-500/20 px-3 py-1 text-xs font-bold text-amber-300">
                      {snapshot?.paymentMethod || 'Cash'}
                    </span>
                  )}
                </div>

                <div className="mt-6 space-y-4 text-lg">
                  {!!snapshot?.discountAmount && (
                    <>
                      <div className="flex items-center justify-between text-slate-300">
                        <span>Before Discount • قبل الخصم</span>
                        <span className="font-mono font-bold text-white">
                          {money(
                            snapshot.grossTotal ?? snapshot.total + snapshot.discountAmount,
                            currencySymbol
                          )}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-emerald-400">
                        <span>Discount • الخصم</span>
                        <span className="font-mono font-bold">
                          −{money(snapshot.discountAmount, currencySymbol)}
                        </span>
                      </div>
                    </>
                  )}

                  <div className="flex items-center justify-between text-slate-300">
                    <span>Subtotal</span>
                    <span className="font-mono font-bold text-white">
                      {money(snapshot?.subtotal || 0, currencySymbol)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-300">
                    <span>VAT ({taxRate}%)</span>
                    <span className="font-mono font-bold text-white">
                      {money(snapshot?.taxAmount || 0, currencySymbol)}
                    </span>
                  </div>
                </div>

                {/* Prominent Grand Total */}
                <div className="mt-8 rounded-3xl border-2 border-emerald-500/50 bg-gradient-to-br from-emerald-950/80 via-slate-900 to-cyan-950/80 p-7">
                  <p className="text-xs font-bold uppercase tracking-widest text-emerald-400">
                    Total • الإجمالي
                  </p>
                  <p className="mt-2 font-mono text-5xl font-black tracking-tight text-white">
                    {money(snapshot?.total || 0, currencySymbol)}
                  </p>
                </div>

                {/* Extra Paid & Change breakdown while Completing */}
                {isCompleting && (
                  <div className="mt-6 grid grid-cols-2 gap-4">
                    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Paid • المدفوع
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-extrabold text-white">
                        {money(
                          snapshot?.tenderedAmount ?? snapshot?.total ?? 0,
                          currencySymbol
                        )}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-emerald-400/40 bg-emerald-950/50 p-4">
                      <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                        Change • المتبقي
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-extrabold text-emerald-300">
                        {money(snapshot?.changeAmount || 0, currencySymbol)}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* STATE 4: CLEAN GREEN "THANK YOU" POPUP (SAVING -> SAVED) */}
      {showGreenThankYouPopup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-6 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label="Thank You"
        >
          <div className="w-full max-w-lg rounded-[2rem] border-2 border-emerald-300/60 bg-gradient-to-br from-emerald-600 via-green-600 to-teal-700 p-10 text-center text-white shadow-[0_25px_80px_-15px_rgba(16,185,129,0.65)]">
            <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full border-4 border-white/40 bg-white/20">
              {isSaving && !completedNotice ? (
                <Loader2 className="h-10 w-10 animate-spin text-white" />
              ) : (
                <CheckCircle2 className="h-12 w-12 text-white" />
              )}
            </div>

            <h2 className="text-5xl font-black tracking-tight text-white">Thank You!</h2>
            <p className="mt-2 text-2xl font-bold text-emerald-50" dir="rtl">
              شكراً لزيارتكم!
            </p>
            <p className="mt-2 text-sm font-medium text-emerald-100">{storeName}</p>

            <div className="mt-7 grid grid-cols-2 gap-4 rounded-2xl bg-black/15 p-5">
              <div>
                <p className="text-xs font-semibold uppercase text-emerald-100/80">Total</p>
                <p className="mt-1 font-mono text-2xl font-black text-white">
                  {money(
                    completedNotice?.total ?? snapshot?.total ?? 0,
                    completedNotice?.currencySymbol || currencySymbol
                  )}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase text-emerald-100/80">Change</p>
                <p className="mt-1 font-mono text-2xl font-black text-white">
                  {money(
                    completedNotice?.change ?? snapshot?.changeAmount ?? 0,
                    completedNotice?.currencySymbol || currencySymbol
                  )}
                </p>
              </div>
            </div>

            <p className="mt-5 text-xs font-semibold uppercase tracking-widest text-emerald-100">
              {isSaving && !completedNotice
                ? 'Saving... • جارٍ الحفظ...'
                : completedNotice?.invoiceNumber
                  ? `Saved • #${completedNotice.invoiceNumber}`
                  : 'Saved • تم الحفظ'}
            </p>
          </div>
        </div>
      )}

      {/* STATE 5: FULL-SCREEN PROMOTIONAL SCREEN SAVER SLIDESHOW */}
      {showScreenSaverOverlay && currentSlide && (
        <div
          className="fixed inset-0 z-[60] overflow-hidden bg-black"
          style={{ animation: 'aptpos-ss-overlay-in 450ms ease-out both' }}
          aria-label="Customer display screen saver"
        >
          {/* Previous slide stays pinned underneath so transitions never flash black */}
          {previousSlide && previousSlide.id !== currentSlide.id && (
            <div className="pointer-events-none absolute inset-0 overflow-hidden bg-black">
              <img
                src={previousSlide.imageDataUrl}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 h-full w-full scale-110 object-cover opacity-55 blur-2xl"
              />
              <img
                src={previousSlide.imageDataUrl}
                alt=""
                aria-hidden="true"
                className="relative z-10 h-full w-full object-contain"
              />
            </div>
          )}

          {/* Active slide animating in with its own configured transition effect */}
          <div
            key={`${currentSlide.id}-${slideTransitionStep}`}
            style={getSlideAnimationStyle(currentSlide.transition)}
            className="pointer-events-none absolute inset-0 overflow-hidden bg-black"
          >
            <img
              src={currentSlide.imageDataUrl}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 h-full w-full scale-110 object-cover opacity-55 blur-2xl"
            />
            <img
              src={currentSlide.imageDataUrl}
              alt={currentSlide.name || storeName}
              className="relative z-10 h-full w-full object-contain"
            />
          </div>

          {/* Minimalist slide indicators when multiple images are configured */}
          {slides.length > 1 && (
            <div className="pointer-events-none absolute inset-x-0 bottom-5 z-20 flex items-center justify-center gap-2">
              <div className="flex items-center gap-1.5 rounded-full bg-black/40 px-3 py-1.5 backdrop-blur-md">
                {slides.map((slide, idx) => {
                  const isCurrent = idx === activeSlideIndex % slides.length;
                  return (
                    <span
                      key={slide.id}
                      className={`h-1.5 rounded-full transition-all duration-500 ${
                        isCurrent ? 'w-6 bg-white' : 'w-1.5 bg-white/40'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  );
};
