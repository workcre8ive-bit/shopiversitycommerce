import fs from "fs";
import path from "path";

export interface MirroredProductRecord {
  id: string;
  sellerId: string;
  sellerName?: string;
  businessName?: string;
  name: string;
  description?: string;
  price: number;
  priceBefore?: number;
  discountPercent?: number;
  category?: string;
  condition?: string;
  type?: string;
  stock?: number;
  initialStock?: number;
  status?: string;
  isDraft?: boolean;
  isDeleted?: boolean;
  isHibernated?: boolean;
  isArchived?: boolean;
  outOfStockAt?: string | null;
  imageUrl?: string;
  imageUrls?: string[];
  location?: string;
  pickupSchool?: string;
  schoolLocation?: string;
  collectionType?: string;
  promoCode?: string;
  pricingType?: string;
  serialNumber?: string;
  menuItems?: any[];
  ticketTiers?: any[];
  deliveryOptions?: any;
  views?: number;
  rating?: number;
  reviewsCount?: number;
  syncPending?: boolean;
  createdAt?: string;
  updatedAt?: string;
  source?: "firestore_sync" | "seller_upsert";
}

export interface MirroredSellerPublicProfile {
  uid: string;
  displayName?: string;
  businessName?: string;
  photoURL?: string;
  campus?: string;
  schoolName?: string;
  role?: string;
  activeRole?: string;
  isVerified?: boolean;
  profileCompleted?: boolean;
  storefrontSettings?: Record<string, any>;
  updatedAt?: string;
}

interface CatalogMirrorState {
  updatedAt: string | null;
  products: MirroredProductRecord[];
  sellers: MirroredSellerPublicProfile[];
}

const MIRROR_FILE = path.join(process.cwd(), "catalog-mirror.json");
const TMP_MIRROR_FILE = "/tmp/catalog-mirror.json";
const MAX_PRODUCTS = 200;
const MAX_SELLERS = 200;

let mirrorState: CatalogMirrorState = {
  updatedAt: null,
  products: [],
  sellers: [],
};

function loadMirrorFromDisk() {
  for (const filePath of [TMP_MIRROR_FILE, MIRROR_FILE]) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.products)) {
        mirrorState = {
          updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
          products: parsed.products.slice(0, MAX_PRODUCTS),
          sellers: Array.isArray(parsed.sellers) ? parsed.sellers.slice(0, MAX_SELLERS) : [],
        };
        return;
      }
    } catch {
      // Ignore unreadable mirror file and keep checking fallbacks
    }
  }
}

loadMirrorFromDisk();

function persistMirrorToDisk() {
  const payload = JSON.stringify(mirrorState);
  for (const filePath of [MIRROR_FILE, TMP_MIRROR_FILE]) {
    try {
      fs.writeFileSync(filePath, payload, "utf-8");
    } catch {
      // Read-only FS on serverless falls back cleanly to /tmp
    }
  }
}

function getSafeString(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== "string") return undefined;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

function getSafeImageUrl(val: unknown): string | undefined {
  if (typeof val !== "string") return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  if (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("data:image/")
  ) {
    // Cap oversized data URIs so serverless disk/JSON stays fast & healthy
    if (trimmed.startsWith("data:image/") && trimmed.length > 450_000) {
      return undefined;
    }
    return trimmed;
  }
  return undefined;
}

export function sanitizeMirroredProduct(
  raw: any,
  options?: { forcedSellerId?: string; source?: "firestore_sync" | "seller_upsert"; allowDraft?: boolean }
): MirroredProductRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const id = getSafeString(raw.id, 128);
  const sellerId = options?.forcedSellerId || getSafeString(raw.sellerId, 128);
  if (!id || !sellerId || /[\/?#\\\r\n\t]/.test(id)) return null;

  const isDraft = Boolean(raw.isDraft === true || raw.status === "draft");
  const isDeleted = Boolean(raw.isDeleted === true);
  if (!options?.allowDraft && (isDraft || isDeleted)) {
    return null;
  }

  const rawUrls = Array.isArray(raw.imageUrls)
    ? raw.imageUrls
        .map((u: unknown) => getSafeImageUrl(u))
        .filter((u: string | undefined): u is string => Boolean(u))
        .slice(0, 4)
    : [];
  const primaryImage = getSafeImageUrl(raw.imageUrl) || rawUrls[0] || "";
  const price = Math.max(0, Number(raw.price) || 0);
  const priceBeforeNum = raw.priceBefore !== undefined ? Number(raw.priceBefore) : undefined;
  const stockNum = raw.stock !== undefined ? Math.max(0, Number(raw.stock) || 0) : undefined;

  return {
    id,
    sellerId,
    sellerName: getSafeString(raw.sellerName, 120),
    businessName: getSafeString(raw.businessName, 140),
    name: getSafeString(raw.name, 200) || (isDraft ? "Untitled Draft" : "Campus Item"),
    description: getSafeString(raw.description, 4000),
    price,
    ...(priceBeforeNum !== undefined && Number.isFinite(priceBeforeNum) && priceBeforeNum > 0
      ? { priceBefore: priceBeforeNum }
      : {}),
    ...(raw.discountPercent !== undefined && Number.isFinite(Number(raw.discountPercent))
      ? { discountPercent: Math.max(0, Math.min(100, Number(raw.discountPercent))) }
      : {}),
    category: getSafeString(raw.category, 80) || "Other",
    condition: getSafeString(raw.condition, 40) || "new",
    type: getSafeString(raw.type, 24) || "good",
    ...(stockNum !== undefined ? { stock: stockNum } : {}),
    ...(raw.initialStock !== undefined && Number.isFinite(Number(raw.initialStock))
      ? { initialStock: Math.max(0, Number(raw.initialStock)) }
      : {}),
    status: getSafeString(raw.status, 32) || (isDraft ? "draft" : "active"),
    isDraft,
    isDeleted,
    isHibernated: Boolean(raw.isHibernated),
    isArchived: Boolean(raw.isArchived),
    outOfStockAt: typeof raw.outOfStockAt === "string" ? raw.outOfStockAt : null,
    imageUrl: primaryImage,
    imageUrls: rawUrls.length > 0 ? rawUrls : primaryImage ? [primaryImage] : [],
    location: getSafeString(raw.location, 240),
    pickupSchool: getSafeString(raw.pickupSchool, 160),
    schoolLocation: getSafeString(raw.schoolLocation, 160),
    collectionType: getSafeString(raw.collectionType, 80),
    promoCode: getSafeString(raw.promoCode, 40),
    pricingType: getSafeString(raw.pricingType, 40),
    serialNumber: getSafeString(raw.serialNumber, 64),
    ...(Array.isArray(raw.menuItems) ? { menuItems: raw.menuItems.slice(0, 30) } : {}),
    ...(Array.isArray(raw.ticketTiers) ? { ticketTiers: raw.ticketTiers.slice(0, 15) } : {}),
    ...(raw.deliveryOptions && typeof raw.deliveryOptions === "object"
      ? { deliveryOptions: raw.deliveryOptions }
      : {}),
    ...(Number.isFinite(Number(raw.views)) ? { views: Math.max(0, Number(raw.views)) } : {}),
    ...(Number.isFinite(Number(raw.rating)) ? { rating: Number(raw.rating) } : {}),
    ...(Number.isFinite(Number(raw.reviewsCount)) ? { reviewsCount: Math.max(0, Number(raw.reviewsCount)) } : {}),
    ...(raw.syncPending === true ? { syncPending: true } : {}),
    createdAt: getSafeString(raw.createdAt, 64) || new Date().toISOString(),
    updatedAt: getSafeString(raw.updatedAt, 64) || new Date().toISOString(),
    source: options?.source || "firestore_sync",
  };
}

// Strictly allow-listed public storefront metadata (zero PII: no email, phone, address, bankDetails)
export function sanitizeMirroredSeller(raw: any, forcedUid?: string): MirroredSellerPublicProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const uid = forcedUid || getSafeString(raw.uid, 128);
  if (!uid) return null;

  const settings = raw.storefrontSettings && typeof raw.storefrontSettings === "object"
    ? {
        businessName: getSafeString(raw.storefrontSettings.businessName, 140),
        primaryColor: getSafeString(raw.storefrontSettings.primaryColor, 32),
        secondaryColor: getSafeString(raw.storefrontSettings.secondaryColor, 32),
        bannerUrl: getSafeImageUrl(raw.storefrontSettings.bannerUrl),
        logoUrl: getSafeImageUrl(raw.storefrontSettings.logoUrl),
        tagline: getSafeString(raw.storefrontSettings.tagline, 200),
      }
    : undefined;

  return {
    uid,
    displayName: getSafeString(raw.displayName, 120),
    businessName: getSafeString(raw.businessName, 140),
    photoURL: getSafeImageUrl(raw.photoURL),
    campus: getSafeString(raw.campus, 160),
    schoolName: getSafeString(raw.schoolName, 160),
    role: getSafeString(raw.role, 32),
    activeRole: getSafeString(raw.activeRole, 32),
    isVerified: Boolean(raw.isVerified),
    profileCompleted: Boolean(raw.profileCompleted),
    ...(settings ? { storefrontSettings: settings } : {}),
    updatedAt: new Date().toISOString(),
  };
}

function getRecordTimestamp(p: { updatedAt?: string; createdAt?: string }): number {
  const ms = new Date(p.updatedAt || p.createdAt || 0).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function upsertPublicCatalogMirror(params: {
  products?: any[];
  sellers?: any[];
}): { productsCount: number; sellersCount: number; updatedAt: string | null } {
  let changed = false;

  if (Array.isArray(params.products) && params.products.length > 0) {
    const byId = new Map<string, MirroredProductRecord>(mirrorState.products.map((p) => [p.id, p]));
    for (const raw of params.products.slice(0, 100)) {
      const clean = sanitizeMirroredProduct(raw, { source: "firestore_sync", allowDraft: false });
      if (!clean) continue;
      const existing = byId.get(clean.id);
      if (existing) {
        // Do not let an older unauthenticated public sync overwrite a newer seller-authenticated upsert
        if (existing.source === "seller_upsert" && getRecordTimestamp(existing) > getRecordTimestamp(clean)) {
          continue;
        }
        if (existing.isDeleted && getRecordTimestamp(existing) > getRecordTimestamp(clean)) {
          continue;
        }
      }
      byId.set(clean.id, clean);
      changed = true;
    }
    mirrorState.products = Array.from(byId.values())
      .sort((a, b) => getRecordTimestamp(b) - getRecordTimestamp(a))
      .slice(0, MAX_PRODUCTS);
  }

  if (Array.isArray(params.sellers) && params.sellers.length > 0) {
    const byUid = new Map<string, MirroredSellerPublicProfile>(mirrorState.sellers.map((s) => [s.uid, s]));
    for (const raw of params.sellers.slice(0, 100)) {
      const clean = sanitizeMirroredSeller(raw);
      if (!clean) continue;
      byUid.set(clean.uid, { ...(byUid.get(clean.uid) || {}), ...clean });
      changed = true;
    }
    mirrorState.sellers = Array.from(byUid.values()).slice(0, MAX_SELLERS);
  }

  if (changed) {
    mirrorState.updatedAt = new Date().toISOString();
    persistMirrorToDisk();
  }

  return {
    productsCount: mirrorState.products.length,
    sellersCount: mirrorState.sellers.length,
    updatedAt: mirrorState.updatedAt,
  };
}

export function upsertSellerMirror(params: {
  sellerUid: string;
  products?: any[];
  deleteProductIds?: string[];
  sellerProfile?: any;
}): { sellerProductsCount: number; updatedAt: string | null } {
  const byId = new Map<string, MirroredProductRecord>(mirrorState.products.map((p) => [p.id, p]));
  let changed = false;

  if (Array.isArray(params.products)) {
    for (const raw of params.products.slice(0, 60)) {
      const clean = sanitizeMirroredProduct(raw, {
        forcedSellerId: params.sellerUid,
        source: "seller_upsert",
        allowDraft: true,
      });
      if (!clean) continue;
      byId.set(clean.id, clean);
      changed = true;
    }
  }

  if (Array.isArray(params.deleteProductIds)) {
    for (const rawId of params.deleteProductIds.slice(0, 60)) {
      const cleanId = getSafeString(rawId, 128);
      if (!cleanId) continue;
      const existing = byId.get(cleanId);
      if (existing && existing.sellerId === params.sellerUid) {
        byId.delete(cleanId);
        changed = true;
      }
    }
  }

  if (changed) {
    mirrorState.products = Array.from(byId.values())
      .sort((a, b) => getRecordTimestamp(b) - getRecordTimestamp(a))
      .slice(0, MAX_PRODUCTS);
  }

  if (params.sellerProfile) {
    const cleanSeller = sanitizeMirroredSeller(params.sellerProfile, params.sellerUid);
    if (cleanSeller) {
      const byUid = new Map<string, MirroredSellerPublicProfile>(mirrorState.sellers.map((s) => [s.uid, s]));
      byUid.set(cleanSeller.uid, { ...(byUid.get(cleanSeller.uid) || {}), ...cleanSeller });
      mirrorState.sellers = Array.from(byUid.values()).slice(0, MAX_SELLERS);
      changed = true;
    }
  }

  if (changed) {
    mirrorState.updatedAt = new Date().toISOString();
    persistMirrorToDisk();
  }

  const sellerProductsCount = mirrorState.products.filter((p) => p.sellerId === params.sellerUid).length;
  return { sellerProductsCount, updatedAt: mirrorState.updatedAt };
}

export function getCatalogMirrorData(options?: {
  sellerId?: string;
  productId?: string;
  authenticatedUid?: string | null;
}): CatalogMirrorState {
  const cleanProductId = options?.productId?.trim();
  if (cleanProductId) {
    const match = mirrorState.products.find((p) => p.id === cleanProductId);
    if (!match || match.isDeleted) {
      return { updatedAt: mirrorState.updatedAt, products: [], sellers: [] };
    }
    const isOwner = Boolean(options?.authenticatedUid && options.authenticatedUid === match.sellerId);
    if (match.isDraft && !isOwner) {
      return { updatedAt: mirrorState.updatedAt, products: [], sellers: [] };
    }
    const seller = mirrorState.sellers.filter((s) => s.uid === match.sellerId);
    return { updatedAt: mirrorState.updatedAt, products: [match], sellers: seller };
  }

  const cleanSellerId = options?.sellerId?.trim();
  if (cleanSellerId) {
    const isOwner = Boolean(options?.authenticatedUid && options.authenticatedUid === cleanSellerId);
    const products = mirrorState.products.filter(
      (p) => p.sellerId === cleanSellerId && (isOwner || (!p.isDeleted && !p.isDraft && p.status !== "draft"))
    );
    const sellers = mirrorState.sellers.filter((s) => s.uid === cleanSellerId);
    return { updatedAt: mirrorState.updatedAt, products, sellers };
  }

  const publicProducts = mirrorState.products.filter(
    (p) => !p.isDeleted && !p.isDraft && p.status !== "draft"
  );
  return {
    updatedAt: mirrorState.updatedAt,
    products: publicProducts,
    sellers: mirrorState.sellers,
  };
}

export function getMirroredProductById(productId: string): MirroredProductRecord | null {
  const cleanId = String(productId || "").trim();
  if (!cleanId) return null;
  const match = mirrorState.products.find((p) => p.id === cleanId);
  if (!match || match.isDeleted) return null;
  return match;
}
