import React, { useEffect, useState } from 'react';
import {
  CUSTOMER_DISPLAY_CHANNEL,
  type CustomerDisplayMessage,
  type CustomerDisplaySnapshot,
} from '../utils/customerDisplay';

const money = (value: number, currencySymbol: string) =>
  `${currencySymbol} ${value.toFixed(2)}`;

export const CustomerDisplay: React.FC = () => {
  const [snapshot, setSnapshot] = useState<CustomerDisplaySnapshot | null>(null);

  useEffect(() => {
    const channel = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
    const handleMessage = (event: MessageEvent<CustomerDisplayMessage>) => {
      if (event.data.type === 'snapshot') setSnapshot(event.data.snapshot);
    };

    channel.addEventListener('message', handleMessage);
    channel.postMessage({ type: 'request' } satisfies CustomerDisplayMessage);
    return () => {
      channel.removeEventListener('message', handleMessage);
      channel.close();
    };
  }, []);

  const currencySymbol = snapshot?.currencySymbol || 'SAR';
  const storeName = snapshot?.storeName || 'aptPOS';
  const isEmpty = !snapshot || snapshot.lines.length === 0;

  return (
    <main className="flex h-screen min-h-0 flex-col overflow-hidden bg-slate-950 text-white">
      <header className="flex items-center justify-between border-b border-white/10 px-10 py-6">
        <div className="flex items-center gap-4">
          {snapshot?.storeLogoDataUrl && (
            <img
              src={snapshot.storeLogoDataUrl}
              alt=""
              className="h-14 w-14 rounded-xl bg-white object-contain p-1"
            />
          )}
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-cyan-300">aptPOS</p>
            <h1 className="mt-1 text-2xl font-bold">{storeName}</h1>
            {snapshot?.storeNameAr && (
              <p className="text-lg text-slate-300" dir="rtl">{snapshot.storeNameAr}</p>
            )}
          </div>
        </div>
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-slate-400">
          Customer display
        </p>
      </header>

      {isEmpty ? (
        <section className="flex flex-1 flex-col items-center justify-center px-8 text-center">
          <p className="text-6xl font-extrabold tracking-tight">Welcome</p>
          <p className="mt-5 text-2xl text-slate-300">Your items will appear here.</p>
        </section>
      ) : (
        <>
          <section className="min-h-0 flex-1 overflow-y-auto px-10 py-6">
            <div className="mx-auto max-w-5xl">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-6 border-b border-white/20 pb-3 text-sm font-bold uppercase tracking-wider text-slate-400">
                <span>Item</span>
                <span className="text-right">Amount</span>
              </div>
              <ul className="divide-y divide-white/10">
                {snapshot?.lines.map((line) => (
                  <li
                    key={line.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-6 py-5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-2xl font-semibold" dir="auto">{line.name}</p>
                      {line.nameAr && line.nameAr !== line.name && (
                        <p className="truncate text-lg text-slate-300" dir="rtl">{line.nameAr}</p>
                      )}
                      <p className="mt-1 text-lg text-slate-400">
                        {line.quantity} {line.unitName}
                      </p>
                    </div>
                    <p className="whitespace-nowrap text-2xl font-semibold">
                      {money(line.lineTotal, currencySymbol)}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <footer className="border-t border-white/10 bg-slate-900 px-10 py-6">
            <div className="mx-auto max-w-5xl space-y-3">
              <div className="flex justify-between text-xl text-slate-300">
                <span>Subtotal</span>
                <span>{money(snapshot?.subtotal || 0, currencySymbol)}</span>
              </div>
              {!!snapshot?.discountAmount && (
                <div className="flex justify-between text-xl text-emerald-300">
                  <span>Discount</span>
                  <span>−{money(snapshot.discountAmount, currencySymbol)}</span>
                </div>
              )}
              <div className="flex justify-between text-xl text-slate-300">
                <span>Tax</span>
                <span>{money(snapshot?.taxAmount || 0, currencySymbol)}</span>
              </div>
              <div className="flex justify-between border-t border-white/15 pt-4 text-4xl font-extrabold">
                <span>Total</span>
                <span className="text-cyan-300">{money(snapshot?.total || 0, currencySymbol)}</span>
              </div>
            </div>
          </footer>
        </>
      )}
    </main>
  );
};
