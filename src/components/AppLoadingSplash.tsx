import React from 'react';

interface AppLoadingSplashProps {
  businessName: string;
  isRtl?: boolean;
}

export const AppLoadingSplash: React.FC<AppLoadingSplashProps> = ({
  businessName,
  isRtl = false,
}) => {
  return (
    <main
      dir={isRtl ? 'rtl' : 'ltr'}
      className="apterp-splash-root flex-1 flex flex-col items-center justify-center bg-white px-6 select-none overflow-hidden"
      role="status"
      aria-live="polite"
      aria-label={isRtl ? 'جاري تحميل aptERP' : 'Loading aptERP'}
    >
      <div className="apterp-splash-stage flex flex-col items-center">
        {/* Animated aptERP emblem */}
        <div className="apterp-splash-logo-wrap relative flex items-center justify-center">
          <div className="apterp-splash-halo" aria-hidden="true" />
          <svg
            viewBox="0 0 136 136"
            className="apterp-splash-svg h-24 w-24 sm:h-28 sm:w-28"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="apterp-splash-grad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#00B4FF" />
                <stop offset="55%" stopColor="#0A66E8" />
                <stop offset="100%" stopColor="#0A4BD9" />
              </linearGradient>
              <linearGradient id="apterp-splash-sheen" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
                <stop offset="50%" stopColor="#ffffff" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Brand squircle tile */}
            <rect
              className="apterp-splash-tile"
              x="4"
              y="4"
              width="128"
              height="128"
              rx="30"
              fill="url(#apterp-splash-grad)"
            />
            <rect
              className="apterp-splash-tile"
              x="4"
              y="4"
              width="128"
              height="128"
              rx="30"
              fill="url(#apterp-splash-sheen)"
            />

            {/* Bag body (draws in first) */}
            <path
              className="apterp-draw-bag"
              d="M37 56h62l8 52H29l8-52Z"
              fill="none"
              stroke="#ffffff"
              strokeWidth="8.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Bag handle (draws in second) */}
            <path
              className="apterp-draw-handle"
              d="M47 54c0-14 9-23 21-23s21 9 21 23"
              fill="none"
              stroke="#ffffff"
              strokeWidth="8.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Brand smile curve (draws in third) */}
            <path
              className="apterp-draw-smile"
              d="M51 79c11 14 23 14 34 0"
              fill="none"
              stroke="#ffffff"
              strokeWidth="8"
              strokeLinecap="round"
            />
          </svg>
        </div>

        {/* Wordmark */}
        <div
          dir="ltr"
          className="apterp-splash-wordmark mt-5 flex items-baseline tracking-tight"
        >
          <span className="text-[32px] sm:text-[36px] font-extrabold text-[#0A2E7A] leading-none">
            apt
          </span>
          <span className="text-[32px] sm:text-[36px] font-extrabold text-[#00B4FF] leading-none">
            ERP
          </span>
        </div>

        {/* Accent rule */}
        <div className="apterp-splash-accent mt-2 h-[3px] w-10 rounded-full bg-[#FF8A00]" />

        {/* Gmail-style smooth indeterminate progress bar */}
        <div className="apterp-splash-track mt-7 h-[4px] w-52 sm:w-60 overflow-hidden rounded-full bg-slate-100">
          <div className="apterp-splash-bar h-full rounded-full" />
        </div>

        {/* Welcome Business caption */}
        <p className="apterp-splash-welcome mt-4 text-xs sm:text-sm font-medium text-slate-500">
          {isRtl ? 'مرحباً بعودتك،' : 'Welcome Back,'}{' '}
          <span className="font-semibold text-slate-700">{businessName}</span>
        </p>
      </div>
    </main>
  );
};
