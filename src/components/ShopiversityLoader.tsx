import React, { useEffect, useState } from "react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { AlertCircle, Package, RefreshCw, ShoppingCart, Tag } from "lucide-react";

interface ShopiversityLoaderProps {
  message?: string;
  fullScreen?: boolean;
  connectionError?: string | null;
  onRetry?: () => void;
}

const LOADER_ICONS = [
  { key: "cart", label: "Shopping cart", Icon: ShoppingCart },
  { key: "goods", label: "Goods", Icon: Package },
  { key: "tag", label: "Price tag", Icon: Tag },
] as const;

export default function ShopiversityLoader({
  message = "Loading your campus marketplace...",
  fullScreen = true,
  connectionError,
  onRetry,
}: ShopiversityLoaderProps) {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % LOADER_ICONS.length);
    }, 950);
    return () => window.clearInterval(interval);
  }, []);

  const { key: activeKey, label: activeLabel, Icon: ActiveIcon } = LOADER_ICONS[activeIndex];

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`flex flex-col items-center justify-center select-none overflow-hidden ${
          fullScreen
            ? "fixed inset-0 z-[9999] min-h-screen w-screen bg-white dark:bg-[#060b13] transition-colors duration-300 px-4"
            : "relative w-full py-16 px-4 bg-transparent"
        }`}
        role="status"
        aria-live="polite"
        aria-label="Loading Shopiversity"
      >
        {/* Ambient radial warmth behind brand stage */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden">
          <motion.div
            animate={{
              scale: [0.92, 1.12, 0.92],
              opacity: [0.28, 0.52, 0.28],
            }}
            transition={{
              duration: 3.2,
              repeat: Infinity,
              ease: "easeInOut",
            }}
            className="w-72 h-72 sm:w-[26rem] sm:h-[26rem] rounded-full bg-gradient-to-tr from-[#ff6b00]/20 via-[#ff9838]/12 to-transparent dark:from-[#ff6b00]/25 dark:via-[#ff8c33]/10 blur-3xl"
          />
        </div>

        {/* Main Brand Stage */}
        <div className="relative z-10 flex flex-col items-center text-center max-w-md w-full">
          {/* Kinetic Dual-Ring Emblem Orbit */}
          <div className="relative flex items-center justify-center w-28 h-28 sm:w-32 sm:h-32 mb-5">
            {/* Soft breathing orange aura */}
            <motion.div
              animate={{
                scale: [0.95, 1.12, 0.95],
                opacity: [0.35, 0.7, 0.35],
              }}
              transition={{
                duration: 2.4,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              className="absolute inset-3 rounded-full bg-[#ff6b00]/15 dark:bg-[#ff6b00]/20 blur-xl"
            />

            {/* Outer sweeping kinetic arc */}
            <motion.svg
              viewBox="0 0 120 120"
              className="absolute inset-0 w-full h-full pointer-events-none"
              animate={{ rotate: 360 }}
              transition={{ duration: 2.8, repeat: Infinity, ease: "linear" }}
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="loaderOrbitGradOuter" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#ff9500" stopOpacity="0.95" />
                  <stop offset="60%" stopColor="#ff6b00" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#ff6b00" stopOpacity="0" />
                </linearGradient>
              </defs>
              <circle
                cx="60"
                cy="60"
                r="54"
                fill="none"
                stroke="url(#loaderOrbitGradOuter)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray="120 220"
              />
            </motion.svg>

            {/* Inner counter-rotating precision arc */}
            <motion.svg
              viewBox="0 0 120 120"
              className="absolute inset-2 w-[calc(100%-16px)] h-[calc(100%-16px)] pointer-events-none"
              animate={{ rotate: -360 }}
              transition={{ duration: 4.2, repeat: Infinity, ease: "linear" }}
              aria-hidden="true"
            >
              <circle
                cx="60"
                cy="60"
                r="48"
                fill="none"
                stroke="#ff6b00"
                strokeOpacity="0.24"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeDasharray="48 110 24 120"
              />
            </motion.svg>

            {/* Cycling Cart -> Goods -> Tag Center Badge */}
            <motion.div
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{
                scale: [1, 1.04, 1],
                y: [0, -3, 0],
                opacity: 1,
              }}
              transition={{
                opacity: { duration: 0.3 },
                scale: { duration: 2.4, repeat: Infinity, ease: "easeInOut" },
                y: { duration: 2.4, repeat: Infinity, ease: "easeInOut" },
              }}
              className="relative flex items-center justify-center w-20 h-20 sm:w-22 sm:h-22 rounded-full bg-white dark:bg-zinc-900 border-2 border-[#ff6b00]/85 shadow-[0_12px_28px_rgba(255,107,0,0.22)] overflow-hidden"
            >
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeKey}
                  initial={{ scale: 0.52, opacity: 0, rotate: -18, y: 6 }}
                  animate={{ scale: 1, opacity: 1, rotate: 0, y: 0 }}
                  exit={{ scale: 0.52, opacity: 0, rotate: 18, y: -6 }}
                  transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                  className="flex items-center justify-center"
                  aria-label={activeLabel}
                >
                  <ActiveIcon
                    className="w-9 h-9 sm:w-10 sm:h-10 text-[#ff6200]"
                    strokeWidth={2.35}
                  />
                </motion.div>
              </AnimatePresence>

              {/* Diagonal glass sheen sweep */}
              <motion.div
                animate={{ x: ["-130%", "150%"] }}
                transition={{
                  duration: 2.2,
                  repeat: Infinity,
                  repeatDelay: 1.1,
                  ease: [0.16, 1, 0.3, 1],
                }}
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-8 bg-gradient-to-r from-transparent via-white/45 to-transparent -skew-x-20"
              />
            </motion.div>
          </div>

          {/* Subtle step indicator dots matching Cart -> Goods -> Tag */}
          <div className="flex items-center justify-center gap-1.5 mb-3" aria-hidden="true">
            {LOADER_ICONS.map((item, idx) => (
              <span
                key={item.key}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  idx === activeIndex
                    ? "w-4 bg-[#ff6200]"
                    : "w-1.5 bg-orange-200 dark:bg-zinc-700"
                }`}
              />
            ))}
          </div>

          {/* Official Brand Wordmark Reveal */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col items-center"
          >
            <h1 className="flex items-baseline justify-center font-display text-[30px] sm:text-[36px] font-black tracking-[-0.03em] leading-none">
              <span className="text-[#141414] dark:text-white">Shop</span>
              <span className="relative inline-block leading-none">
                <span className="text-[#141414] dark:text-white">ı</span>
                <span
                  aria-hidden="true"
                  className="absolute left-1/2 -translate-x-1/2 top-[0.06em] w-[0.23em] h-[0.23em] rounded-full bg-[#ff7a00]"
                />
              </span>
              <span className="text-[#ff7a00]">versity</span>
            </h1>

            <p className="text-[11px] sm:text-xs italic font-semibold tracking-[0.01em] text-slate-700 dark:text-slate-300 whitespace-nowrap mt-1.5">
              the marketplace at your finger tips
            </p>
          </motion.div>

          {/* Sleek Dual-Beam Progress Track */}
          <div className="mt-6 w-48 sm:w-56 h-[5px] bg-slate-100 dark:bg-zinc-800/90 rounded-full overflow-hidden relative shadow-inner">
            <motion.div
              animate={{
                x: ["-100%", "210%"],
              }}
              transition={{
                duration: 1.35,
                repeat: Infinity,
                ease: [0.45, 0, 0.55, 1],
              }}
              className="absolute top-0 bottom-0 w-1/2 bg-gradient-to-r from-transparent via-[#ff7b00] to-transparent rounded-full shadow-[0_0_12px_rgba(255,107,0,0.85)]"
            />
          </div>

          {/* Animated Status Message */}
          <motion.p
            animate={{
              opacity: [0.65, 1, 0.65],
            }}
            transition={{
              duration: 1.9,
              repeat: Infinity,
              ease: "easeInOut",
            }}
            className="text-xs text-slate-500 dark:text-zinc-400 font-medium tracking-tight mt-3"
          >
            {message}
          </motion.p>

          {/* Connection Error Banner (if any) */}
          {connectionError && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-6 w-full bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-2xl p-3 flex items-center justify-between gap-3 shadow-sm text-left"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                <p className="text-[11px] font-semibold text-red-700 dark:text-red-300 truncate">
                  {connectionError}
                </p>
              </div>
              {onRetry && (
                <button
                  onClick={onRetry}
                  type="button"
                  className="shrink-0 text-[11px] font-bold text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  Retry
                </button>
              )}
            </motion.div>
          )}
        </div>
      </div>
    </MotionConfig>
  );
}
