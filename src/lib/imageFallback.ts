import React from "react";

const FALLBACK_LABELS_MAX_LEN = 26;

/**
 * Generates an inline SVG placeholder image encoded as a data URI.
 * Works offline and under strict Microsoft Edge Tracking Prevention / Enhanced Security Mode.
 */
export function buildInlineSvgPlaceholder(label?: string): string {
  const cleanLabel = (label || "Shopiversity Item")
    .replace(/[<>&"']/g, "")
    .trim()
    .slice(0, FALLBACK_LABELS_MAX_LEN) || "Shopiversity Item";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
  <rect width="400" height="400" rx="28" fill="#f8fafc"/>
  <rect x="20" y="20" width="360" height="360" rx="22" fill="#ffffff" stroke="#e2e8f0" stroke-width="2"/>
  <path d="M168 158c0-18 14-32 32-32s32 14 32 32" fill="none" stroke="#ff6b00" stroke-width="10" stroke-linecap="round"/>
  <rect x="144" y="158" width="112" height="106" rx="18" fill="#ff6b00" fill-opacity="0.12" stroke="#ff6b00" stroke-width="8"/>
  <text x="200" y="308" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="18" font-weight="700" fill="#475569">${cleanLabel}</text>
</svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const SVG_PRODUCT_FALLBACK_DATA_URI = buildInlineSvgPlaceholder("Shopiversity");

/**
 * Generates an inline SVG avatar with initials so Edge tracking prevention
 * never breaks third-party avatar hosts (ui-avatars, dicebear, etc.).
 */
export function buildAvatarFallbackSvg(name?: string | null, bgHex = "#ff6b00"): string {
  const words = String(name || "User")
    .replace(/[<>&"']/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : (words[0]?.slice(0, 2) || "US").toUpperCase();

  const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(bgHex) ? bgHex : "#ff6b00";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">
  <rect width="160" height="160" rx="32" fill="${safeColor}"/>
  <text x="80" y="94" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="56" font-weight="800" fill="#ffffff">${initials}</text>
</svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Normalizes product/avatar image URLs:
 * - Converts Google Drive share URLs into direct image URLs
 * - Fixes missing data:image prefix on raw base64 blobs
 * - Routes plain http:// URLs through same-origin /api/image-proxy to prevent Mixed Content blocking in Edge
 */
export function normalizeImageUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  let trimmed = rawUrl.trim();
  if (!trimmed || trimmed === "null" || trimmed === "undefined") return "";

  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  if (!trimmed) return "";

  if (trimmed.startsWith("data:image/") || trimmed.startsWith("blob:")) {
    return trimmed;
  }

  // Raw base64 string accidentally saved without data URI prefix
  if (/^(\/9j\/|iVBORw0KGgo|R0lGOD|UklGR)/.test(trimmed)) {
    const mime = trimmed.startsWith("iVBORw0KGgo")
      ? "image/png"
      : trimmed.startsWith("R0lGOD")
      ? "image/gif"
      : trimmed.startsWith("UklGR")
      ? "image/webp"
      : "image/jpeg";
    return `data:${mime};base64,${trimmed}`;
  }

  // Google Drive file share links -> direct view URL
  const driveMatch =
    trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i) ||
    trimmed.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/i) ||
    trimmed.match(/drive\.google\.com\/uc\?.*id=([a-zA-Z0-9_-]+)/i);
  if (driveMatch?.[1]) {
    trimmed = `https://drive.google.com/uc?export=view&id=${driveMatch[1]}`;
  }

  // Protocol-relative URL -> HTTPS
  if (trimmed.startsWith("//")) {
    trimmed = `https:${trimmed}`;
  }

  // Same-origin static/API URLs
  if (trimmed.startsWith("/")) {
    return trimmed;
  }

  // Prevent mixed-content blocking in Microsoft Edge when running over HTTPS
  if (
    trimmed.startsWith("http://") &&
    typeof window !== "undefined" &&
    window.location.protocol === "https:"
  ) {
    return `/api/image-proxy?url=${encodeURIComponent(trimmed)}`;
  }

  return trimmed;
}

/**
 * Resolves a display-ready image src with optional fallback (defaults to local PNG).
 */
export function resolveSafeImageSrc(
  rawUrl?: string | null,
  fallbackSrc = "/placeholder-product.png"
): string {
  const normalized = normalizeImageUrl(rawUrl);
  return normalized || fallbackSrc;
}

/**
 * Safe image onError handler designed for Microsoft Edge Tracking Prevention & Enhanced Security Mode:
 * 1) If an external http(s) URL failed directly, retries once via same-origin `/api/image-proxy?url=...`
 * 2) Otherwise falls back to a local asset (if provided) and finally an inline SVG data URI (never loops).
 */
export function handleSafeImageError(
  event: React.SyntheticEvent<HTMLImageElement, Event>,
  options?: {
    fallbackLabel?: string;
    localFallback?: string;
    avatarName?: string | null;
  }
): void {
  const img = event.currentTarget;
  const stage = img.dataset.fallbackStage || "";
  const originalSrc = img.dataset.originalSrc || img.getAttribute("src") || "";

  if (!img.dataset.originalSrc && originalSrc) {
    img.dataset.originalSrc = originalSrc;
  }

  const isExternalHttp =
    (originalSrc.startsWith("https://") || originalSrc.startsWith("http://")) &&
    !originalSrc.includes("/api/image-proxy") &&
    !originalSrc.includes("placehold.co") &&
    !originalSrc.includes("picsum.photos") &&
    !originalSrc.includes("ui-avatars.com") &&
    !originalSrc.includes("api.dicebear.com");

  // Stage 1: Try same-origin proxy once for external images blocked by Edge Tracking Prevention / hotlink / CORP
  if (stage === "" && isExternalHttp) {
    img.dataset.fallbackStage = "proxied";
    img.src = `/api/image-proxy?url=${encodeURIComponent(originalSrc)}`;
    return;
  }

  // Stage 2: Try local bundled/public fallback if specified and not already tried
  if (stage !== "local" && stage !== "svg" && options?.localFallback) {
    const targetLocal = options.localFallback;
    if (img.getAttribute("src") !== targetLocal) {
      img.dataset.fallbackStage = "local";
      img.src = targetLocal;
      return;
    }
  }

  // Stage 3: Final guaranteed offline inline SVG placeholder (prevents infinite error loops)
  if (stage !== "svg") {
    img.dataset.fallbackStage = "svg";
    img.src = options?.avatarName
      ? buildAvatarFallbackSvg(options.avatarName)
      : buildInlineSvgPlaceholder(options?.fallbackLabel);
  }
}
