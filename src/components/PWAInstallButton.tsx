import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Download, ExternalLink, Loader2, Monitor, Share, X } from "lucide-react";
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
  const { isInstallable, isInstalled, isIOS, isAndroid, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const pendingAutoInstallRef = useRef(false);
  const waitTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (message: string, durationMs = 4500) => {
    setStatusMessage(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setStatusMessage(null);
    }, durationMs);
  };

  useEffect(() => {
    return () => {
      if (waitTimerRef.current) window.clearTimeout(waitTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // If the user clicked install just before the browser finished firing `beforeinstallprompt`,
  // automatically trigger the native installation dialog the moment it becomes ready.
  useEffect(() => {
    if (!isInstallable || !pendingAutoInstallRef.current) return;
    pendingAutoInstallRef.current = false;
    if (waitTimerRef.current) {
      window.clearTimeout(waitTimerRef.current);
      waitTimerRef.current = null;
    }
    setIsInstalling(true);
    void install().then((outcome) => {
      setIsInstalling(false);
      if (outcome === "accepted") {
        showToast("Installing Shopiversity...");
      }
    });
  }, [isInstallable, install]);

  // Hide the button once the site is running as an installed standalone web app
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    // 1. Trigger native browser install confirmation dialog immediately
    if (isInstallable) {
      setIsInstalling(true);
      const outcome = await install();
      setIsInstalling(false);
      if (outcome === "accepted") {
        showToast("Installing Shopiversity...");
        return;
      }
      if (outcome === "dismissed") {
        return;
      }
    }

    // 2. On Android, never show manual "go find it in the browser menu" instructions.
    if (isAndroid) {
      if (isInIframe) {
        setShowGuide(true);
        return;
      }
      pendingAutoInstallRef.current = true;
      setIsInstalling(true);
      if (waitTimerRef.current) {
        window.clearTimeout(waitTimerRef.current);
      }
      waitTimerRef.current = window.setTimeout(() => {
        if (!pendingAutoInstallRef.current) return;
        pendingAutoInstallRef.current = false;
        setIsInstalling(false);
        showToast("If no install prompt appeared, open this site directly in Chrome.");
      }, 2800);
      return;
    }

    // 3. iOS Safari or desktop browsers without `beforeinstallprompt`
    setShowGuide(true);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setCopiedUrl(false);
    }
  };

  const currentUrl = typeof window !== "undefined" ? window.location.href : "https://shopiversity.shop";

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
                src="/favicon-96x96.png?v=4"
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
              disabled={isInstalling}
              className="w-full sm:w-auto px-5 py-2.5 rounded-2xl bg-[#ff6b00] hover:bg-[#ea6200] active:scale-[0.98] text-white text-xs sm:text-sm font-black tracking-wide shadow-sm shadow-orange-500/25 transition-all cursor-pointer border-none shrink-0 flex items-center justify-center gap-2 touch-manipulation select-none disabled:opacity-75"
            >
              {isInstalling ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
              ) : (
                <Download className="w-4 h-4 shrink-0" />
              )}
              <span>{isInstalling ? "Installing..." : "Install App"}</span>
            </button>
          </div>
        </div>
      ) : variant === "sidebar" ? (
        <button
          id="sidebar-install-app-btn"
          type="button"
          onClick={handleClick}
          disabled={isInstalling}
          className={cn(
            "w-full flex items-center justify-between px-4 py-3 rounded-2xl bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/40 dark:hover:bg-orange-950/70 border border-orange-200 dark:border-orange-800/60 text-[#ff6b00] dark:text-orange-400 transition-all cursor-pointer active:scale-[0.99] touch-manipulation select-none disabled:opacity-75",
            className
          )}
        >
          <span className="flex items-center gap-3">
            {isInstalling ? (
              <Loader2 className="w-4.5 h-4.5 shrink-0 animate-spin" />
            ) : (
              <Download className="w-4.5 h-4.5 shrink-0" />
            )}
            <span className="text-sm font-extrabold tracking-tight">
              {isInstalling ? "Installing..." : "Install App"}
            </span>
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
          disabled={isInstalling}
          className={cn(
            isAndroid
              ? "w-8 h-8 sm:w-9 sm:h-9 p-0 rounded-xl flex items-center justify-center bg-[#ff6b00] hover:bg-[#ea6200] text-white border border-[#ff6b00] shadow-sm shadow-orange-500/25 transition-all active:scale-95 cursor-pointer shrink-0 touch-manipulation select-none disabled:opacity-75"
              : "min-h-[32px] sm:min-h-[36px] px-2.5 sm:px-3 py-1 rounded-xl text-[11px] sm:text-xs font-extrabold transition-all active:scale-95 cursor-pointer whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 bg-[#ff6b00] hover:bg-[#ea6200] text-white border border-[#ff6b00] shadow-sm shadow-orange-500/25 touch-manipulation select-none disabled:opacity-75",
            className
          )}
          title="Install Shopiversity App"
          aria-label="Install Shopiversity App"
        >
          {isInstalling ? (
            <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
          ) : (
            <Download className="w-4 h-4 shrink-0" />
          )}
          {!isAndroid && (
            <>
              <span className="sm:hidden">Install</span>
              <span className="hidden sm:inline">{isInstalling ? "Installing..." : "Install App"}</span>
            </>
          )}
        </button>
      )}

      {statusMessage && typeof document !== "undefined" && createPortal(
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[99999] max-w-[90vw] px-4 py-2.5 rounded-2xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-slate-900 text-xs font-bold shadow-xl flex items-center gap-2"
        >
          <Download className="w-3.5 h-3.5 shrink-0 text-[#ff6b00]" />
          <span>{statusMessage}</span>
        </div>,
        document.body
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
                  src="/favicon-96x96.png?v=4"
                  alt="Shopiversity"
                  className="w-11 h-11 rounded-xl object-contain bg-orange-50 dark:bg-zinc-800 p-1 shrink-0"
                />
                <div>
                  <h3 id="pwa-install-guide-title" className="text-base font-extrabold leading-tight">
                    Install Shopiversity
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    {isAndroid ? "Confirm to install directly in Chrome" : "Add to your device as a fast web app"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                aria-label="Close install dialog"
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
            ) : isAndroid && isInIframe ? (
              <div className="mt-4 space-y-3 text-sm text-slate-700 dark:text-zinc-200">
                <p className="text-xs leading-relaxed text-slate-600 dark:text-zinc-300">
                  Open Shopiversity outside this preview frame to launch the automatic install confirmation prompt.
                </p>
                <a
                  href={currentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setShowGuide(false)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#ff6b00] hover:bg-[#ea6200] py-2.5 text-sm font-bold text-white shadow-sm transition-colors no-underline"
                >
                  <ExternalLink className="w-4 h-4" />
                  Open to Install Automatically
                </a>
              </div>
            ) : (
              <div className="mt-4 space-y-3 text-sm text-slate-700 dark:text-zinc-200">
                {isInIframe && (
                  <a
                    href={currentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setShowGuide(false)}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#ff6b00] hover:bg-[#ea6200] py-2.5 text-sm font-bold text-white shadow-sm transition-colors no-underline"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Open App to Install
                  </a>
                )}
                <div className="flex items-start gap-2.5">
                  <Monitor className="w-4 h-4 text-[#ff6b00] shrink-0 mt-0.5" />
                  <p>
                    Click the <strong>Install icon</strong> in your browser&apos;s address bar, then confirm <strong>Install</strong>.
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

            {!(isAndroid && isInIframe) && (
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-4 w-full rounded-xl bg-[#ff6b00] hover:bg-[#ea6200] py-2.5 text-sm font-bold text-white shadow-sm transition-colors cursor-pointer"
              >
                Got it
              </button>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
};

export default PWAInstallButton;
