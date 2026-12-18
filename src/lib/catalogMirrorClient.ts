import type { Product, UserProfile } from "../types";
import { auth } from "../firebase";

export interface CatalogMirrorResponse {
  ok: boolean;
  source: "server_mirror";
  updatedAt: string | null;
  products: Product[];
  sellers: UserProfile[];
}

export async function fetchCatalogMirror(options?: {
  sellerId?: string;
  productId?: string;
  includeAuth?: boolean;
}): Promise<CatalogMirrorResponse | null> {
  try {
    const params = new URLSearchParams();
    if (options?.sellerId) params.set("sellerId", options.sellerId);
    if (options?.productId) params.set("productId", options.productId);
    const qs = params.toString();
    const url = qs ? `/api/catalog/mirror?${qs}` : "/api/catalog/mirror";

    const headers: Record<string, string> = {};
    if (options?.includeAuth && auth.currentUser) {
      try {
        const token = await auth.currentUser.getIdToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      } catch {
        // Proceed unauthenticated for public published catalog items
      }
    }

    const res = await fetch(url, { headers });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || data.ok !== true) return null;
    return {
      ok: true,
      source: "server_mirror",
      updatedAt: data.updatedAt || null,
      products: Array.isArray(data.products) ? (data.products as Product[]) : [],
      sellers: Array.isArray(data.sellers) ? (data.sellers as UserProfile[]) : [],
    };
  } catch {
    return null;
  }
}

export async function pushPublicCatalogMirror(payload: {
  products?: Product[];
  sellers?: UserProfile[];
}): Promise<boolean> {
  try {
    const products = Array.isArray(payload.products)
      ? payload.products.filter((p) => p && p.id && !p.isDeleted && !p.isDraft && p.status !== "draft").slice(0, 80)
      : undefined;
    const sellers = Array.isArray(payload.sellers)
      ? payload.sellers.filter((s) => s && s.uid).slice(0, 80)
      : undefined;

    if ((!products || products.length === 0) && (!sellers || sellers.length === 0)) {
      return false;
    }

    const res = await fetch("/api/catalog/mirror", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ products, sellers }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function upsertSellerProductsMirror(payload: {
  products?: Product[];
  deleteProductIds?: string[];
  sellerProfile?: UserProfile | null;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const user = auth.currentUser;
    if (!user) return { ok: false, error: "Not signed in" };
    const token = await user.getIdToken();
    if (!token) return { ok: false, error: "Missing session token" };

    const res = await fetch("/api/catalog/mirror/seller-upsert", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        products: Array.isArray(payload.products) ? payload.products.slice(0, 60) : undefined,
        deleteProductIds: Array.isArray(payload.deleteProductIds)
          ? payload.deleteProductIds.slice(0, 60)
          : undefined,
        sellerProfile: payload.sellerProfile || undefined,
      }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      return { ok: false, error: errData?.error || "Could not mirror product" };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Mirror sync failed" };
  }
}

export function mergeProductsById(primary: Product[], secondary: Product[]): Product[] {
  const map = new Map<string, Product>();
  const getTs = (p: any) => {
    const raw = p?.updatedAt || p?.createdAt || 0;
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? ms : 0;
  };
  for (const item of [...secondary, ...primary]) {
    if (!item || !item.id) continue;
    const existing = map.get(item.id);
    if (!existing || getTs(item) >= getTs(existing)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values()).sort((a, b) => getTs(b) - getTs(a));
}
