import { useCallback, useEffect, useState } from "react";

let cachedDeferredPrompt: BeforeInstallPromptEvent | null = null;

function getStoredPrompt(): BeforeInstallPromptEvent | null {
  if (cachedDeferredPrompt) return cachedDeferredPrompt;
  if (typeof window !== "undefined" && window.__pwaInstallPrompt) {
    cachedDeferredPrompt = window.__pwaInstallPrompt;
    return cachedDeferredPrompt;
  }
  return null;
}

function clearStoredPrompt() {
  cachedDeferredPrompt = null;
  if (typeof window !== "undefined") {
    window.__pwaInstallPrompt = null;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => getStoredPrompt()
  );
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isInIframe, setIsInIframe] = useState(false);

  useEffect(() => {
    const canMatchMedia = typeof window.matchMedia === "function";
    const checkStandalone = () =>
      (canMatchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    setIsInstalled(checkStandalone());

    const ua = window.navigator.userAgent.toLowerCase();
    const isAndroidDevice = /\bandroid\b/.test(ua);
    const isIOSDevice =
      /iphone|ipad|ipod/.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    setIsAndroid(isAndroidDevice);
    setIsIOS(isIOSDevice);

    try {
      setIsInIframe(window.self !== window.top);
    } catch {
      setIsInIframe(true);
    }

    const syncStoredPrompt = () => {
      const promptEvent = getStoredPrompt();
      if (promptEvent) {
        setDeferredPrompt(promptEvent);
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      cachedDeferredPrompt = promptEvent;
      window.__pwaInstallPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      clearStoredPrompt();
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    syncStoredPrompt();

    const mediaQuery = canMatchMedia ? window.matchMedia("(display-mode: standalone)") : null;
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        clearStoredPrompt();
        setDeferredPrompt(null);
        setIsInstalled(true);
      }
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("pwa-prompt-ready", syncStoredPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener("pwa-installed", handleAppInstalled);
    mediaQuery?.addEventListener?.("change", handleDisplayModeChange);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("pwa-prompt-ready", syncStoredPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener("pwa-installed", handleAppInstalled);
      mediaQuery?.removeEventListener?.("change", handleDisplayModeChange);
    };
  }, []);

  const install = useCallback(async (): Promise<"accepted" | "dismissed" | "unavailable"> => {
    const promptEvent = deferredPrompt || getStoredPrompt();
    if (!promptEvent) {
      return "unavailable";
    }
    try {
      // Trigger the browser's native install confirmation prompt directly inside the user gesture
      const promptResult = promptEvent.prompt();
      clearStoredPrompt();
      setDeferredPrompt(null);
      await promptResult;
      const { outcome } = await promptEvent.userChoice;
      if (outcome === "accepted") {
        setIsInstalled(true);
      }
      return outcome;
    } catch {
      clearStoredPrompt();
      setDeferredPrompt(null);
      return "unavailable";
    }
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt || getStoredPrompt()),
    isInstalled,
    isIOS,
    isAndroid,
    isInIframe,
    install,
  };
}
