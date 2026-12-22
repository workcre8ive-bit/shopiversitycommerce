import React, { useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Download, Monitor, Share, Smartphone, X } from "lucide-react";
import { usePWAInstall } from "../hooks/usePWAInstall";
import { cn } from "../lib/utils";

interface PWAInstallButtonProps {
  className?: string;
  variant?: "navbar" | "banner" | "sidebar";
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  className,
  variant = "navbar",
}) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Hide the button once the site is running as an installed standalone web app
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === "unavailable") {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setCopiedUrl(false);
    }
  };

  return (
    <>
      {variant === "banner" ? (
        <div
          className={cn(
            "px-4 lg:px-8 pt-4 max-w-[1600px] mx-auto animate-in fade-in duration-300",
            className
          )}
        >
          <div className="bg-white dark:bg-zinc-900 border border-orange-200/80 dark:border-orange-900/50 rounded-3xl p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <img
                src="/favicon-96x96.png?v=3"
                alt="Shopiversity"
                className="w-12 h-12 rounded-2xl object-contain bg-orange-50 dark:bg-zinc-800 p-1.5 border border-orange-100 dark:border-zinc-700 shrink-0"
              />
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-zinc-100 tracking-tight leading-snug">
                  Install Shopiversity App
                </h3>
                <p className="text-xs text-slate-600 dark:text-zinc-400 mt-0.5 leading-relaxed">
                  Add Shopiversity to your phone or computer home screen for instant, app-like access.
                </p>
              </div>
            </div>

            <button
              id="home-install-app-btn"
              type="button"
              onClick={handleClick}
              className="w-full sm:w-auto px-5 py-2.5 rounded-2xl bg-[#ff6b00] hover:bg-[#ea6200] active:scale-[0.98] text-white text-xs sm:text-sm font-black tracking-wide shadow-sm shadow-orange-500/25 transition-all cursor-pointer border-none shrink-0 flex items-center justify-center gap-2 touch-manipulation select-none"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Install App</span>
            </button>
          </div>
        </div>
      ) : variant === "sidebar" ? (
        <button
          id="sidebar-install-app-btn"
          type="button"
          onClick={handleClick}
          className={cn(
            "w-full flex items-center justify-between px-4 py-3 rounded-2xl bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/40 dark:hover:bg-orange-950/70 border border-orange-200 dark:border-orange-800/60 text-[#ff6b00] dark:text-orange-400 transition-all cursor-pointer active:scale-[0.99] touch-manipulation select-none",
            className
          )}
        >
          <span className="flex items-center gap-3">
            <Download className="w-4.5 h-4.5 shrink-0" />
            <span className="text-sm font-extrabold tracking-tight">Install App</span>
          </span>
          <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#ff6b00] text-white">
            Web App
          </span>
        </button>
      ) : (
        <button
          id="header-install-app-btn"
          type="button"
          onClick={handleClick}
          className={cn(
            "min-h-[32px] sm:min-h-[36px] px-2.5 sm:px-3 py-1 rounded-xl text-[11px] sm:text-xs font-extrabold transition-all active:scale-95 cursor-pointer whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 border border-[#ff6b00]/60 dark:border-orange-500/60 bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/50 dark:hover:bg-orange-950/80 text-[#ff6b00] dark:text-orange-400 shadow-sm touch-manipulation select-none",
            className
          )}
          title="Install Shopiversity App"
          aria-label="Install Shopiversity App"
        >
          <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
          <span className="sm:hidden">Install</span>
          <span className="hidden sm:inline">Install App</span>
        </button>
      )}

      {showGuide && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
          onClick={() => setShowGuide(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-5 sm:p-6 shadow-2xl text-slate-800 dark:text-zinc-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/favicon-96x96.png?v=3"
                  alt="Shopiversity"
                  className="w-11 h-11 rounded-xl object-contain bg-orange-50 dark:bg-zinc-800 p-1 shrink-0"
                />
                <div>
                  <h3 id="pwa-install-guide-title" className="text-base font-extrabold leading-tight">
                    Install Shopiversity
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Add to your device as a fast web app
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-2.5 text-sm text-slate-700 dark:text-zinc-200">
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ff6b00] text-[11px] font-bold text-white">
                    1
                  </span>
                  <span>
                    Tap the <strong className="inline-flex items-center gap-1">Share <Share className="w-3.5 h-3.5 text-[#ff6b00]" /></strong> button in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ff6b00] text-[11px] font-bold text-white">
                    2
                  </span>
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ff6b00] text-[11px] font-bold text-white">
                    3
                  </span>
                  <span>
                    Tap <strong>Add</strong> in the top corner to finish installing Shopiversity.
                  </span>
                </li>
              </ol>
            ) : (
              <div className="mt-4 space-y-3 text-sm text-slate-700 dark:text-zinc-200">
                {isInIframe && (
                  <p className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                    Browser install prompts are blocked inside preview frames. Open Shopiversity directly in your browser tab to install it in one tap.
                  </p>
                )}
                <div className="flex items-start gap-2.5">
                  <Smartphone className="w-4 h-4 text-[#ff6b00] shrink-0 mt-0.5" />
                  <p>
                    <strong>Android (Chrome / Edge):</strong> Tap the <strong>⋮ menu</strong>, then select <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <Monitor className="w-4 h-4 text-[#ff6b00] shrink-0 mt-0.5" />
                  <p>
                    <strong>Desktop (Chrome / Edge):</strong> Click the <strong>Install icon</strong> in the right side of the address bar, then confirm <strong>Install</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800/70 hover:bg-slate-100 dark:hover:bg-zinc-800 py-2 text-xs font-bold transition-colors cursor-pointer"
                >
                  {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedUrl ? "Link copied!" : "Copy website link"}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-xl bg-[#ff6b00] hover:bg-[#ea6200] py-2.5 text-sm font-bold text-white shadow-sm transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};

export default PWAInstallButton;
