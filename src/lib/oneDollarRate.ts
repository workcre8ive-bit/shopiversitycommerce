import React from "react";
import { ExchangeRateSnapshot, OneDollarListing, Product, UserProfile } from "../types";

const RATE_CACHE_KEY = "shopiversity_one_dollar_rate_v1";
const LISTINGS_CACHE_KEY = "shopiversity_one_dollar_listings_v1";
const CLIENT_TTL_MS = 30 * 60 * 1000; // Re-check server cache every 30 min (server enforces 24h daily API refresh)

export function formatNaira(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `₦${safe.toLocaleString("en-NG")}`;
}

export function clampOneDollarUsd(usd: number | undefined | null): number {
  const numeric = Number(usd);
  if (!Number.isFinite(numeric) || numeric <= 0) return 1;
  return Math.min(1, Math.max(0.01, Math.round(numeric * 100) / 100));
}

/**
 * Strictly parses a USD price for the One Dollar program ($0.01 – $1.00 inclusive).
 * Unlike clampOneDollarUsd, returns null if the price is missing, invalid, <= 0, or > $1.00.
 */
export function parseStrictOneDollarUsd(usd: number | string | undefined | null): number | null {
  if (usd === null || usd === undefined || usd === "") return null;
  const numeric = Number(usd);
  if (!Number.isFinite(numeric) || numeric <= 0 || numeric > 1.0001) return null;
  const rounded = Math.round(numeric * 100) / 100;
  if (rounded < 0.01 || rounded > 1) return null;
  return rounded;
}

/**
 * Returns the maximum valid Naira price equivalent to $1.00 USD using the daily rate snapshot.
 */
export function getOneDollarNgnCeiling(rateInfo: ExchangeRateSnapshot | null | undefined): number | null {
  if (!rateInfo) return null;
  if (Number.isFinite(rateInfo.oneDollarNgnPrice) && rateInfo.oneDollarNgnPrice > 0) {
    return rateInfo.oneDollarNgnPrice;
  }
  if (Number.isFinite(rateInfo.rate) && rateInfo.rate > 0) {
    return Math.round(rateInfo.rate);
  }
  return null;
}

/**
 * Checks whether a Naira product price falls strictly within the converted $1.00 USD range (> 0 and <= ceiling).
 */
export function isNgnPriceInOneDollarRange(
  ngnPrice: number | string | undefined | null,
  rateInfo: ExchangeRateSnapshot | null | undefined
): boolean {
  const ceiling = getOneDollarNgnCeiling(rateInfo);
  if (ceiling === null) return false;
  const numeric = Number(ngnPrice);
  if (!Number.isFinite(numeric) || numeric <= 0) return false;
  return numeric <= ceiling;
}

/**
 * Checks whether a OneDollarListing strictly falls within the converted $0.01–$1.00 USD to NGN range.
 * Validates:
 * 1) raw listing.usdPrice is genuinely between $0.01 and $1.00 (no clamping),
 * 2) if the listing carries a stored Naira price or linked Product price, that Naira price is <= $1.00 ceiling,
 * 3) the converted Naira price for listing.usdPrice is > 0 and <= $1.00 ceiling.
 */
export function isOneDollarListingInPriceRange(
  listing: OneDollarListing | null | undefined,
  rateInfo: ExchangeRateSnapshot | null | undefined,
  linkedProduct?: Product | null
): boolean {
  if (!listing) return false;
  const strictUsd = parseStrictOneDollarUsd(listing.usdPrice);
  if (strictUsd === null) return false;

  const ceiling = getOneDollarNgnCeiling(rateInfo);
  // If the live rate is loaded, strictly enforce the Naira conversion range.
  if (ceiling !== null) {
    const convertedNgn = computeOneDollarNgn(strictUsd, rateInfo);
    if (convertedNgn === null || convertedNgn <= 0 || convertedNgn > ceiling) {
      return false;
    }
    const storedNgn = Number((listing as any).price);
    if (Number.isFinite(storedNgn) && storedNgn > 0 && storedNgn > ceiling) {
      return false;
    }
    if (linkedProduct && Number.isFinite(Number(linkedProduct.price))) {
      const prodPrice = Number(linkedProduct.price);
      if (prodPrice <= 0 || prodPrice > ceiling) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Converts an approved, active OneDollarListing into a Product shape so it is never missing
 * from the main Marketplace grid when its backing products document isn't loaded.
 */
export function oneDollarListingToMarketplaceProduct(
  listing: OneDollarListing,
  rateInfo: ExchangeRateSnapshot | null | undefined,
  sellerProfile?: UserProfile | null
): Product {
  const strictUsd = parseStrictOneDollarUsd(listing.usdPrice) ?? 1;
  const convertedNgn =
    computeOneDollarNgn(strictUsd, rateInfo) ||
    (Number.isFinite(Number((listing as any).price)) && Number((listing as any).price) > 0
      ? Math.round(Number((listing as any).price))
      : 0);
  const storeName =
    listing.storeName ||
    sellerProfile?.businessName ||
    sellerProfile?.storefrontSettings?.businessName ||
    listing.sellerName ||
    "Campus Store";
  return {
    id: listing.productId || listing.id,
    name: listing.productName,
    description: listing.description || "",
    price: convertedNgn,
    category: listing.category || "Other",
    imageUrl: listing.imageUrl || listing.imageUrls?.[0] || "",
    imageUrls:
      listing.imageUrls && listing.imageUrls.length > 0
        ? listing.imageUrls
        : listing.imageUrl
          ? [listing.imageUrl]
          : [],
    sellerId: listing.sellerId,
    sellerName: listing.sellerName || storeName,
    businessName: storeName,
    sellerVerified: Boolean(listing.sellerVerified ?? sellerProfile?.isVerified),
    createdAt: listing.createdAt || new Date().toISOString(),
    updatedAt: listing.updatedAt || listing.createdAt || new Date().toISOString(),
    stock: Number(listing.stock ?? 0),
    type: "good",
    condition: (listing.condition as Product["condition"]) || "new",
    location: listing.location || sellerProfile?.deliveryAddress || listing.campus || "",
    pickupSchool: listing.campus || sellerProfile?.campus || undefined,
    status: "active",
    isDraft: false,
    isDeleted: false,
    isArchived: false,
    isHibernated: false,
    addToOneDollar: true,
    oneDollarDeliveryNote: listing.deliveryNotice,
    deliveryOptions: {
      delivery: true,
      pickup: true,
      deliveryPrice: 0,
    },
    // Preserve linkage so UI can clearly indicate it came from One Dollar deals
    oneDollarListingId: listing.id,
    usdPrice: strictUsd,
  } as Product;
}

export function formatUsd(usd: number | undefined | null): string {
  const clamped = clampOneDollarUsd(usd);
  return `$${clamped.toFixed(2)}`;
}

export function computeOneDollarNgn(
  usd: number | undefined | null,
  rateInfo: ExchangeRateSnapshot | null | undefined
): number | null {
  if (!rateInfo || !Number.isFinite(rateInfo.rate) || rateInfo.rate <= 0) {
    return null;
  }
  const clamped = clampOneDollarUsd(usd);
  if (clamped === 1 && Number.isFinite(rateInfo.oneDollarNgnPrice) && rateInfo.oneDollarNgnPrice > 0) {
    return rateInfo.oneDollarNgnPrice;
  }
  return Math.max(1, Math.round(clamped * rateInfo.rate));
}

export function getCachedExchangeRate(): ExchangeRateSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(RATE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data: ExchangeRateSnapshot; savedAt: number };
    if (parsed?.data && typeof parsed.data.oneDollarNgnPrice === "number" && parsed.data.oneDollarNgnPrice > 0) {
      return parsed.data;
    }
  } catch {}
  return null;
}

export function setCachedExchangeRate(snapshot: ExchangeRateSnapshot): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(RATE_CACHE_KEY, JSON.stringify({ data: snapshot, savedAt: Date.now() }));
  } catch {}
}

export async function fetchOneDollarExchangeRate(forceRefresh = false): Promise<ExchangeRateSnapshot> {
  if (!forceRefresh && typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(RATE_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { data: ExchangeRateSnapshot; savedAt: number };
        const cachedDay = new Date(parsed.savedAt).toISOString().slice(0, 10);
        const todayUtc = new Date().toISOString().slice(0, 10);
        if (
          parsed?.data &&
          typeof parsed.data.oneDollarNgnPrice === "number" &&
          parsed.data.oneDollarNgnPrice > 0 &&
          cachedDay === todayUtc &&
          Date.now() - parsed.savedAt < CLIENT_TTL_MS &&
          new Date(parsed.data.nextRefreshAt).getTime() > Date.now()
        ) {
          return parsed.data;
        }
      }
    } catch {}
  }

  const url = forceRefresh ? "/api/one-dollar/exchange-rate?refresh=true" : "/api/one-dollar/exchange-rate";
  const resp = await fetch(url);
  const json = await resp.json();
  if (!resp.ok || !json?.success) {
    const fallback = getCachedExchangeRate();
    if (fallback) {
      return { ...fallback, cached: true, staleFallback: true };
    }
    throw new Error(json?.error || "Unable to fetch daily USD to NGN exchange rate.");
  }

  const snapshot: ExchangeRateSnapshot = {
    usdAmount: 1,
    rate: Number(json.rate),
    oneDollarNgnPrice: Number(json.oneDollarNgnPrice),
    source: String(json.source || "ExchangeRate-API"),
    updatedAt: String(json.updatedAt || new Date().toISOString()),
    nextRefreshAt: String(json.nextRefreshAt || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()),
    cached: Boolean(json.cached),
    staleFallback: Boolean(json.staleFallback)
  };
  setCachedExchangeRate(snapshot);
  return snapshot;
}

export function useOneDollarRate() {
  const [rateInfo, setRateInfo] = React.useState<ExchangeRateSnapshot | null>(() => getCachedExchangeRate());
  const [loading, setLoading] = React.useState<boolean>(() => !getCachedExchangeRate());
  const [error, setError] = React.useState<string | null>(null);

  const loadRate = React.useCallback(async (force = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchOneDollarExchangeRate(force);
      setRateInfo(data);
    } catch (err: any) {
      setError(err?.message || "Exchange rate unavailable right now.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadRate(false);
  }, [loadRate]);

  return {
    rateInfo,
    loading,
    error,
    refreshRate: () => loadRate(true)
  };
}

export function getCachedOneDollarListings(): OneDollarListing[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(LISTINGS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function setCachedOneDollarListings(listings: OneDollarListing[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LISTINGS_CACHE_KEY, JSON.stringify(listings.slice(0, 80)));
  } catch {}
}
