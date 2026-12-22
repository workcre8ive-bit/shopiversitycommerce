/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_PAYSTACK_PUBLIC_KEY?: string;
  readonly VITE_LIVE_PUBLIC_KEY?: string;
  readonly live_public_key?: string;
  // add other variables here...
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "exceljs/dist/exceljs.min.js";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface Window {
  __pwaInstallPrompt?: BeforeInstallPromptEvent | null;
}
