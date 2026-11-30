import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Generates a clean 6-digit numeric PIN for new orders
 */
export function generateSixDigitPin(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/**
 * Strips formatting (spaces, dashes, non-digits) for clean PIN matching
 */
export function cleanPinInput(input?: string): string {
  if (!input) return "";
  return String(input).replace(/\D/g, "").trim();
}

/**
 * Returns the guaranteed 6-digit Buyer Delivery PIN for an order.
 * If order has a stored deliveryOtp/pickupOtp/handoverCode/deliveryPin, it uses that.
 * Otherwise, it deterministically computes a 6-digit numeric PIN from the order ID,
 * ensuring buyer and courier ALWAYS see the exact same 6-digit code.
 */
export function getOrderDeliveryPin(order?: {
  id?: string;
  uniqueOrderId?: string;
  orderId?: string;
  deliveryOtp?: string | number;
  pickupOtp?: string | number;
  handoverCode?: string | number;
  deliveryPin?: string | number;
  [key: string]: any;
}): string {
  if (!order) return "123456";

  const dOtp = order.deliveryOtp !== undefined && order.deliveryOtp !== null ? String(order.deliveryOtp).trim() : "";
  if (dOtp && dOtp.length >= 4) return dOtp;

  const dPin = order.deliveryPin !== undefined && order.deliveryPin !== null ? String(order.deliveryPin).trim() : "";
  if (dPin && dPin.length >= 4) return dPin;

  const pOtp = order.pickupOtp !== undefined && order.pickupOtp !== null ? String(order.pickupOtp).trim() : "";
  if (pOtp && pOtp.length >= 4) return pOtp;

  const hCode = order.handoverCode !== undefined && order.handoverCode !== null ? String(order.handoverCode).trim() : "";
  if (hCode && hCode.length >= 4) return hCode;

  // Normalize order identifier - prefer uniqueOrderId because it is identical across orders and logistics collections
  const rawKey = String(order.uniqueOrderId || order.id || order.orderId || "100000");
  const key = rawKey.replace(/^DLV_/, "").trim();

  // Deterministic 6-digit numeric PIN
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) - hash) + key.charCodeAt(i);
    hash |= 0;
  }
  const positive = Math.abs(hash);
  const sixDigit = String(100000 + (positive % 900000));
  return sixDigit;
}

/**
 * Returns the guaranteed 6-digit Seller Handover PIN for an order.
 * When the logistics company collects the package from the seller, the seller provides this PIN
 * to the courier to confirm physical handover before the package moves into transit.
 */
export function getOrderSellerHandoverPin(order?: {
  id?: string;
  uniqueOrderId?: string;
  orderId?: string;
  sellerHandoverPin?: string | number;
  sellerHandoverOtp?: string | number;
  [key: string]: any;
}): string {
  if (!order) return "654321";

  const sPin = order.sellerHandoverPin !== undefined && order.sellerHandoverPin !== null ? String(order.sellerHandoverPin).trim() : "";
  if (sPin && sPin.length >= 4) return sPin;

  const sOtp = order.sellerHandoverOtp !== undefined && order.sellerHandoverOtp !== null ? String(order.sellerHandoverOtp).trim() : "";
  if (sOtp && sOtp.length >= 4) return sOtp;

  // Normalize order identifier - prefer uniqueOrderId because it is identical across orders and logistics collections
  const rawKey = String(order.uniqueOrderId || order.id || order.orderId || "100000");
  const key = rawKey.replace(/^DLV_/, "").trim();

  // Distinct prime shift calculation ensuring it's different from the buyer's PIN
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 7) - hash) + key.charCodeAt(i);
    hash |= 0;
  }
  const positive = Math.abs(hash);
  const sixDigit = String(100000 + ((positive * 3 + 246813) % 900000));
  return sixDigit;
}

/**
 * Strips placeholder strings like "N/A", "none", etc. from phone numbers.
 */
export function sanitizeContactPhone(value?: string | null): string {
  if (!value || typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (lower === "n/a" || lower === "na" || lower === "none" || lower === "null" || lower === "undefined") {
    return "";
  }
  return trimmed;
}

/**
 * Resolves a user's contact phone number from their profile fields.
 */
export function resolveUserPhone(user?: any): string {
  if (!user) return "";
  return (
    sanitizeContactPhone(user.phoneNumber) ||
    sanitizeContactPhone(user.phone) ||
    sanitizeContactPhone(user.businessPhoneNumber) ||
    sanitizeContactPhone(user.whatsappNumber) ||
    ""
  );
}

/**
 * Resolves a buyer's delivery address from their profile fields.
 */
export function resolveUserDeliveryAddress(user?: any): string {
  if (!user) return "";
  const candidates = [user.deliveryAddress, user.address, user.location, user.campus];
  for (const cand of candidates) {
    if (typeof cand === "string") {
      const t = cand.trim();
      if (t && t.toLowerCase() !== "n/a" && t.toLowerCase() !== "general") {
        return t;
      }
    }
  }
  return "";
}

/**
 * Compiles a complete, readable pickup address from structured product/order/seller fields
 * without dropping details or duplicating segments already embedded in another field.
 */
export function formatProductPickupAddress(source?: any, sellerProfile?: any): string {
  if (!source && !sellerProfile) return "";

  const cleanPart = (val?: unknown): string => {
    if (typeof val !== "string") return "";
    const t = val.trim();
    if (!t) return "";
    const l = t.toLowerCase();
    if (
      l === "n/a" ||
      l === "none" ||
      l === "null" ||
      l === "general" ||
      l === "campus / remote" ||
      l === "campus retail hub" ||
      l === "campus merchant store" ||
      l === "online/remote"
    ) {
      return "";
    }
    return t;
  };

  const parts: string[] = [];
  const pushUnique = (raw?: unknown, suffix?: string) => {
    let part = cleanPart(raw);
    if (!part) return;
    if (suffix && !part.toLowerCase().includes(suffix.toLowerCase())) {
      part = `${part} ${suffix}`;
    }
    const lowerPart = part.toLowerCase();
    // Skip if already represented inside an existing segment
    const alreadyCovered = parts.some(existing => existing.toLowerCase().includes(lowerPart));
    if (alreadyCovered) return;
    // Remove smaller existing segments that are strictly contained inside this richer segment
    for (let i = parts.length - 1; i >= 0; i--) {
      if (lowerPart.includes(parts[i].toLowerCase())) {
        parts.splice(i, 1);
      }
    }
    parts.push(part);
  };

  pushUnique(source?.pickupAddress);
  pushUnique(source?.schoolLocation);
  pushUnique(source?.schoolAddress);
  pushUnique(source?.businessAddress);
  pushUnique(source?.location);
  pushUnique(source?.pickupSchool);
  pushUnique(source?.pickupLga, "LGA");
  pushUnique(source?.pickupState, "State");

  if (parts.length === 0) {
    pushUnique(source?.sellerAddress);
  }
  if (parts.length === 0 && sellerProfile) {
    pushUnique(sellerProfile?.deliveryAddress);
    pushUnique(sellerProfile?.location);
    pushUnique(sellerProfile?.campus);
  }

  return parts.join(", ");
}

const LEGACY_COURIER_TIMELINE_PHRASES = [
  "to be confirmed by courier",
  "confirmed upon acceptance",
  "awaiting logistics acceptance",
  "awaiting courier confirmation",
  "decided upon order acceptance",
  "decided per order upon acceptance",
];

/**
 * Returns true if a stored timeline string is a legacy placeholder where the courier
 * used to decide or confirm the delivery timeframe instead of the seller.
 */
export function isLegacyCourierPlaceholderTimeline(value?: string | null): boolean {
  if (!value || typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return false;
  return LEGACY_COURIER_TIMELINE_PHRASES.some((phrase) => normalized.includes(phrase));
}

/**
 * Resolves the authoritative delivery day / schedule as set by the seller
 * on the product listing or order (never determined by the delivery courier).
 */
export function formatSellerDeliverySchedule(
  source?: {
    sellerDeliveryDay?: string;
    logisticsEstimatedDeliveryTimeline?: string;
    estimatedDeliveryTimeline?: string;
    logisticsTimeline?: string;
    deliveryTime?: number | string;
    deliveryTimeUnit?: string;
    createdAt?: string;
    [key: string]: any;
  } | null,
  fallback = "Within 1 Day (Set by Seller)"
): string {
  if (!source) return fallback;

  const directCandidates = [
    source.sellerDeliveryDay,
    source.logisticsEstimatedDeliveryTimeline,
    source.estimatedDeliveryTimeline,
    source.logisticsTimeline,
  ];

  for (const candidate of directCandidates) {
    if (typeof candidate === "string") {
      const trimmed = candidate.trim();
      if (trimmed && !isLegacyCourierPlaceholderTimeline(trimmed)) {
        return trimmed;
      }
    }
  }

  const rawNum = Number(source.deliveryTime);
  if (Number.isFinite(rawNum) && rawNum > 0) {
    const unit = String(source.deliveryTimeUnit || "days").toLowerCase();
    if (unit.startsWith("hour")) {
      return rawNum <= 12
        ? `Same Day (Within ${rawNum} ${rawNum === 1 ? "Hour" : "Hours"})`
        : `Within ${rawNum} Hours`;
    }

    const daysToAdd = unit.startsWith("week") ? rawNum * 7 : rawNum;
    const baseDate = source.createdAt ? new Date(source.createdAt) : new Date();
    let targetLabel = "";
    if (!Number.isNaN(baseDate.getTime())) {
      const target = new Date(baseDate.getTime() + daysToAdd * 24 * 60 * 60 * 1000);
      targetLabel = target.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
      });
    }

    if (unit.startsWith("week")) {
      return `Within ${rawNum} ${rawNum === 1 ? "Week" : "Weeks"}${targetLabel ? ` (By ${targetLabel})` : ""}`;
    }

    return `Within ${rawNum} ${rawNum === 1 ? "Day" : "Days"}${targetLabel ? ` (By ${targetLabel})` : ""}`;
  }

  return fallback;
}


