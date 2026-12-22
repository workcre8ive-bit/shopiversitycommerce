import axios from "axios";
import fs from "fs";
import path from "path";
import type { Firestore } from "firebase-admin/firestore";
import {
  AdminAiProductRecord,
  AdminAiUserRecord,
  PlatformHealthSummary,
} from "../shared/adminIntelligenceFilter.js";
import { getCatalogMirrorData } from "./catalogMirrorService.js";

export interface ServerRuntimeErrorEntry {
  id: string;
  route: string;
  method: string;
  status: number;
  message: string;
  timestamp: string;
}

const RUNTIME_ERRORS_LIMIT = 80;
const serverRuntimeErrors: ServerRuntimeErrorEntry[] = [];

export function recordServerRuntimeError(entry: {
  route: string;
  method?: string;
  status?: number;
  message: string;
}): void {
  const safeMessage = String(entry.message || "Unknown server error")
    .replace(/(bot\d+:[A-Za-z0-9_-]+)/g, "[REDACTED_TELEGRAM_TOKEN]")
    .replace(/(AIza[0-9A-Za-z_-]{20,})/g, "[REDACTED_KEY]")
    .replace(/(sk_(?:live|test)_[0-9A-Za-z]+)/g, "[REDACTED_SECRET]")
    .replace(/(xkeysib-[0-9A-Za-z-]+)/g, "[REDACTED_KEY]")
    .slice(0, 320);

  serverRuntimeErrors.unshift({
    id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    route: String(entry.route || "/unknown").slice(0, 140),
    method: String(entry.method || "SERVER").toUpperCase().slice(0, 12),
    status: Number(entry.status || 500),
    message: safeMessage,
    timestamp: new Date().toISOString(),
  });
  if (serverRuntimeErrors.length > RUNTIME_ERRORS_LIMIT) {
    serverRuntimeErrors.length = RUNTIME_ERRORS_LIMIT;
  }
}

export function getServerRuntimeErrors(limit = 20): ServerRuntimeErrorEntry[] {
  return serverRuntimeErrors.slice(0, Math.max(1, Math.min(50, limit)));
}

export interface AnalyticsDbContext {
  adminDb: Firestore | null;
  isAdminDbAuthorized: boolean;
  onAdminDbPermissionDenied?: () => void;
  isAdminDbQuotaBackedOff?: () => boolean;
  onAdminDbQuotaExceeded?: (err: unknown) => void;
  /** When true, Telegram Tommzy reads directly from the Admin Dashboard snapshot before touching Firebase. */
  preferDashboardSnapshot?: boolean;
  cachedSnapshot?: {
    updatedAt: string;
    users: AdminAiUserRecord[];
    products: AdminAiProductRecord[];
    platformHealth: PlatformHealthSummary;
    orders?: Array<Record<string, any>>;
    logisticsCompanies?: Array<Record<string, any>>;
    logisticsDefaults?: Array<Record<string, any>>;
    payouts?: Array<Record<string, any>>;
    supportTickets?: Array<Record<string, any>>;
    reports?: Array<Record<string, any>>;
    userInteractions?: Array<Record<string, any>>;
    deletedArchives?: Array<Record<string, any>>;
    disputes?: Array<Record<string, any>>;
    inboxMessages?: Array<Record<string, any>>;
    moderationLogs?: Array<Record<string, any>>;
    deletedArchivesCount?: number;
  };
  emailStats?: {
    totalLogged: number;
    sent: number;
    failed: number;
    lastBrevoError: { message: string; timestamp: string } | null;
    recentFailures: Array<{ subject: string; error: string; timestamp: string }>;
    brevoConfigured: boolean;
  };
  configFlags?: {
    paystackConfigured: boolean;
    geminiConfigured: boolean;
    telegramBotConfigured: boolean;
    telegramAdminConfigured: boolean;
    telegramWebhookSecretConfigured: boolean;
    whatsappConfigured: boolean;
  };
}

interface FirestoreAppletConfig {
  projectId: string;
  apiKey?: string;
  firestoreDatabaseId?: string;
}

let cachedFirebaseAppletConfig: FirestoreAppletConfig | null | undefined;

function readFirebaseAppletConfig(): FirestoreAppletConfig | null {
  if (cachedFirebaseAppletConfig !== undefined) return cachedFirebaseAppletConfig;
  try {
    const cfgPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (!fs.existsSync(cfgPath)) {
      cachedFirebaseAppletConfig = null;
      return null;
    }
    const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    if (parsed && typeof parsed.projectId === "string" && parsed.projectId.trim()) {
      cachedFirebaseAppletConfig = {
        projectId: parsed.projectId.trim(),
        apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey.trim() : undefined,
        firestoreDatabaseId:
          typeof parsed.firestoreDatabaseId === "string" && parsed.firestoreDatabaseId.trim()
            ? parsed.firestoreDatabaseId.trim()
            : "(default)",
      };
      return cachedFirebaseAppletConfig;
    }
  } catch {
    // Optional config
  }
  cachedFirebaseAppletConfig = null;
  return null;
}

function decodeFirestoreRestValue(val: any): any {
  if (!val || typeof val !== "object") return undefined;
  if ("stringValue" in val) return val.stringValue;
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("timestampValue" in val) return val.timestampValue;
  if ("nullValue" in val) return null;
  if ("arrayValue" in val) {
    const values = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return values.map(decodeFirestoreRestValue);
  }
  if ("mapValue" in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreRestValue(v);
    }
    return out;
  }
  return undefined;
}

export type CollectionErrorCategory =
  | "none"
  | "not_configured"
  | "quota_exhausted"
  | "timeout"
  | "permission_denied"
  | "error";

interface CollectionQueryResult {
  docs: Array<{ id: string; data: Record<string, any> }>;
  source:
    | "firebase_admin_sdk"
    | "firestore_public_rest"
    | "cached_admin_snapshot"
    | "catalog_mirror"
    | "unavailable";
  errorCategory?: CollectionErrorCategory;
  unavailableReason?: string;
}

interface CollectionCountResult {
  count: number | null;
  source: "firebase_admin_sdk" | "unavailable";
  errorCategory?: CollectionErrorCategory;
  unavailableReason?: string;
}

const PUBLIC_READ_COLLECTIONS = new Set(["users", "products", "reviews", "logistics_companies"]);
const ADMIN_QUERY_TIMEOUT_MS = 8000;
const COLLECTION_CACHE_TTL_MS = 90 * 1000; // 90 seconds shared cache prevents repeated full scans

const COLLECTION_SELECT_FIELDS: Record<string, string[]> = {
  users: [
    "displayName",
    "businessName",
    "role",
    "state",
    "schoolName",
    "campus",
    "isVerified",
    "isSuspended",
    "isBanned",
    "isDeleted",
    "profileCompleted",
    "isProfileComplete",
    "reportCount",
    "userCode",
    "createdAt",
  ],
  products: [
    "name",
    "category",
    "price",
    "stock",
    "status",
    "isDraft",
    "isDeleted",
    "sellerId",
    "sellerName",
    "sellerVerified",
    "unitsSold",
    "imageUrl",
    "imageUrls",
    "createdAt",
  ],
  orders: [
    "sellerId",
    "buyerId",
    "productId",
    "quantity",
    "status",
    "paymentStatus",
    "paymentMethod",
    "deliveryType",
    "disputeStatus",
    "escrowStatus",
    "itemSubtotal",
    "totalPrice",
    "commissionAmount",
    "deliveryCommissionAmount",
    "sellerEarnings",
    "paystackFee",
    "createdAt",
  ],
  logistics_companies: ["companyName", "depositPaid", "isSuspended", "isBanned", "createdAt"],
  logistics_defaults: ["sellerCompensationStatus", "status", "appealStatus", "createdAt"],
  payoutRequests: ["amount", "status", "createdAt"],
  reports: ["vendorId", "reportedUserId", "createdAt"],
  reviews: ["productId", "rating", "createdAt"],
  user_interactions: ["action", "userId", "createdAt"],
  supportTickets: ["status", "category", "subject", "createdAt"],
};

const collectionCache = new Map<string, { expiresAt: number; result: CollectionQueryResult }>();
const inflightCollectionQueries = new Map<string, Promise<CollectionQueryResult>>();
const countCache = new Map<string, { expiresAt: number; result: CollectionCountResult }>();
const inflightCountQueries = new Map<string, Promise<CollectionCountResult>>();

let lastFirestoreDiagnostic: {
  collection: string;
  category: CollectionErrorCategory;
  message: string;
  timestamp: string;
} | null = null;

export function clearAnalyticsCollectionCache(): void {
  collectionCache.clear();
  inflightCollectionQueries.clear();
  countCache.clear();
  inflightCountQueries.clear();
}

export function getLastFirestoreAnalyticsDiagnostic() {
  return lastFirestoreDiagnostic;
}

function recordFirestoreDiagnostic(
  collection: string,
  category: CollectionErrorCategory,
  message: string
) {
  lastFirestoreDiagnostic = {
    collection,
    category,
    message: String(message || "").slice(0, 260),
    timestamp: new Date().toISOString(),
  };
}

function extractRestErrorDetails(err: any): { status: number | null; statusText: string; message: string } {
  const httpStatus = Number(err?.response?.status || 0) || null;
  const rawData = err?.response?.data;
  const errObj = Array.isArray(rawData)
    ? rawData[0]?.error || null
    : rawData?.error || null;
  const statusText = String(errObj?.status || "").trim();
  const message = String(errObj?.message || err?.message || "Firestore REST request failed").trim();
  return { status: httpStatus, statusText, message };
}

function isFirestoreQuotaErrorLike(err: any): boolean {
  const code = err?.code;
  const httpStatus = Number(err?.response?.status || err?.status || 0);
  const details = err?.response ? extractRestErrorDetails(err) : null;
  const msg = String(details?.message || err?.message || err || "").toLowerCase();
  const statusText = String(details?.statusText || err?.status || "").toUpperCase();
  return (
    code === 8 ||
    code === 429 ||
    code === "resource-exhausted" ||
    httpStatus === 429 ||
    statusText === "RESOURCE_EXHAUSTED" ||
    msg.includes("resource_exhausted") ||
    msg.includes("status code 429") ||
    msg.includes("too many requests") ||
    msg.includes("quota exceeded") ||
    msg.includes("quota limit exceeded") ||
    msg.includes("free daily read units") ||
    msg.includes("free daily write units")
  );
}

function isFirestoreTimeoutErrorLike(err: any): boolean {
  const msg = String(err?.message || err || "").toLowerCase();
  const code = err?.code;
  return code === 4 || msg.includes("timed out") || msg.includes("deadline_exceeded") || msg.includes("timeout");
}

function isFirestorePermissionErrorLike(err: any): boolean {
  const code = err?.code;
  const httpStatus = Number(err?.response?.status || 0);
  const msg = String(err?.message || err || "").toLowerCase();
  return code === 7 || httpStatus === 403 || msg.includes("permission_denied") || msg.includes("missing or insufficient permissions");
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchPublicCollectionViaRest(
  collectionName: string,
  maxDocs = 400
): Promise<{ docs: Array<{ id: string; data: Record<string, any> }>; error?: string; quotaExceeded?: boolean }> {
  const cfg = readFirebaseAppletConfig();
  if (!cfg) {
    return { docs: [], error: "firebase-applet-config.json not found" };
  }
  const dbId = cfg.firestoreDatabaseId || "(default)";
  const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents:runQuery`;

  const collected: Array<{ id: string; data: Record<string, any> }> = [];
  const params: Record<string, string> = {};
  if (cfg.apiKey) params.key = cfg.apiKey;

  const selectFields = COLLECTION_SELECT_FIELDS[collectionName];
  const structuredQuery: Record<string, any> = {
    from: [{ collectionId: collectionName }],
    limit: Math.max(1, Math.min(1000, maxDocs)),
  };
  if (selectFields && selectFields.length > 0) {
    structuredQuery.select = {
      fields: selectFields.map((fieldPath) => ({ fieldPath })),
    };
  }

  try {
    const resp = await axios.post(
      runQueryUrl,
      { structuredQuery },
      { params, timeout: 9000 }
    );
    const rows = Array.isArray(resp.data) ? resp.data : [];
    for (const row of rows) {
      const doc = row?.document;
      if (!doc || !doc.name) continue;
      const nameParts = String(doc.name).split("/");
      const id = nameParts[nameParts.length - 1] || "";
      const rawFields = doc.fields && typeof doc.fields === "object" ? doc.fields : {};
      const data: Record<string, any> = {};
      for (const [k, v] of Object.entries(rawFields)) {
        data[k] = decodeFirestoreRestValue(v);
      }
      if (id) collected.push({ id, data });
    }
    return { docs: collected };
  } catch (err: any) {
    const details = extractRestErrorDetails(err);
    const quotaExceeded = isFirestoreQuotaErrorLike(err);
    return {
      docs: collected,
      quotaExceeded,
      error: details.status ? `HTTP ${details.status}${details.statusText ? ` (${details.statusText})` : ""}: ${details.message}` : details.message,
    };
  }
}

async function queryCollectionUncached(
  ctx: AnalyticsDbContext,
  collectionName: string,
  maxDocs = 500
): Promise<CollectionQueryResult> {
  if (ctx.isAdminDbQuotaBackedOff?.()) {
    recordFirestoreDiagnostic(
      collectionName,
      "quota_exhausted",
      "Firestore daily free-tier read quota is exhausted (backing off reads until reset or upgrade)."
    );
    return {
      docs: [],
      source: "unavailable",
      errorCategory: "quota_exhausted",
      unavailableReason:
        "Firestore daily free-tier read quota is currently exhausted (resets daily at midnight Pacific). Upgrade the Firestore database to lift this free-tier cap.",
    };
  }

  let adminFailureCategory: CollectionErrorCategory = "none";
  let adminFailureMessage = "";

  if (ctx.adminDb && ctx.isAdminDbAuthorized) {
    try {
      const selectFields = COLLECTION_SELECT_FIELDS[collectionName];
      let ref: any = ctx.adminDb.collection(collectionName);
      if (selectFields && selectFields.length > 0 && typeof ref.select === "function") {
        ref = ref.select(...selectFields);
      }
      const snap = await withTimeout<any>(
        ref.limit(maxDocs).get(),
        ADMIN_QUERY_TIMEOUT_MS,
        `Firestore Admin "${collectionName}" query`
      );
      const docs = (snap?.docs || []).map((d: any) => ({
        id: d.id,
        data: (d.data() || {}) as Record<string, any>,
      }));
      recordFirestoreDiagnostic(collectionName, "none", "OK");
      return { docs, source: "firebase_admin_sdk", errorCategory: "none" };
    } catch (err: any) {
      const msg = String(err?.message || "Unknown Firestore Admin error").split("\n")[0].slice(0, 260);
      if (isFirestoreQuotaErrorLike(err)) {
        adminFailureCategory = "quota_exhausted";
        adminFailureMessage = `Firestore quota exhausted while reading "${collectionName}": ${msg}`;
        ctx.onAdminDbQuotaExceeded?.(err);
        recordFirestoreDiagnostic(collectionName, "quota_exhausted", adminFailureMessage);
        recordServerRuntimeError({
          route: `firestore:${collectionName}`,
          method: "QUERY",
          status: 429,
          message: adminFailureMessage,
        });
        // Do NOT hammer the public REST endpoint when the database itself is already out of quota
        return {
          docs: [],
          source: "unavailable",
          errorCategory: "quota_exhausted",
          unavailableReason: adminFailureMessage,
        };
      } else if (isFirestorePermissionErrorLike(err)) {
        adminFailureCategory = "permission_denied";
        adminFailureMessage = `Firestore Admin service account lacks permission to read "${collectionName}": ${msg}`;
        ctx.onAdminDbPermissionDenied?.();
        recordFirestoreDiagnostic(collectionName, "permission_denied", adminFailureMessage);
        recordServerRuntimeError({
          route: `firestore:${collectionName}`,
          method: "QUERY",
          status: 403,
          message: adminFailureMessage,
        });
      } else if (isFirestoreTimeoutErrorLike(err)) {
        adminFailureCategory = "timeout";
        adminFailureMessage = `Firestore Admin query for "${collectionName}" timed out after ${ADMIN_QUERY_TIMEOUT_MS}ms (possible quota throttling, cold-start latency, or network stall).`;
        recordFirestoreDiagnostic(collectionName, "timeout", adminFailureMessage);
        recordServerRuntimeError({
          route: `firestore:${collectionName}`,
          method: "QUERY",
          status: 504,
          message: adminFailureMessage,
        });
      } else {
        adminFailureCategory = "error";
        adminFailureMessage = `Firestore Admin query for "${collectionName}" failed: ${msg}`;
        recordFirestoreDiagnostic(collectionName, "error", adminFailureMessage);
        recordServerRuntimeError({
          route: `firestore:${collectionName}`,
          method: "QUERY",
          status: 500,
          message: adminFailureMessage,
        });
      }
    }
  }

  // Public REST fallback only when Admin SDK wasn't configured OR wasn't blocked by quota/timeout
  if (
    PUBLIC_READ_COLLECTIONS.has(collectionName) &&
    adminFailureCategory !== "timeout"
  ) {
    const restRes = await fetchPublicCollectionViaRest(collectionName, maxDocs);
    if (!restRes.error || restRes.docs.length > 0) {
      recordFirestoreDiagnostic(collectionName, "none", "OK (REST fallback)");
      return { docs: restRes.docs, source: "firestore_public_rest", errorCategory: "none" };
    }
    if (restRes.quotaExceeded) {
      const qMsg = `Public Firestore read for "${collectionName}" returned quota error (${restRes.error}).`;
      ctx.onAdminDbQuotaExceeded?.(restRes.error);
      recordFirestoreDiagnostic(collectionName, "quota_exhausted", qMsg);
      recordServerRuntimeError({
        route: `firestore:${collectionName}:rest`,
        method: "QUERY",
        status: 429,
        message: qMsg,
      });
      return {
        docs: [],
        source: "unavailable",
        errorCategory: "quota_exhausted",
        unavailableReason: qMsg,
      };
    }
    const restErrMsg = `Public Firestore read failed for "${collectionName}": ${restRes.error}`;
    recordFirestoreDiagnostic(collectionName, "error", restErrMsg);
    return {
      docs: [],
      source: "unavailable",
      errorCategory: "error",
      unavailableReason: restErrMsg,
    };
  }

  // Accurate reason — NEVER mislabel a timeout or runtime error as a missing service account!
  if (adminFailureCategory !== "none") {
    return {
      docs: [],
      source: "unavailable",
      errorCategory: adminFailureCategory,
      unavailableReason: adminFailureMessage,
    };
  }

  const notConfiguredMsg = `FIREBASE_SERVICE_ACCOUNT is not configured on the server, so protected collection "${collectionName}" cannot be queried directly.`;
  recordFirestoreDiagnostic(collectionName, "not_configured", notConfiguredMsg);
  return {
    docs: [],
    source: "unavailable",
    errorCategory: "not_configured",
    unavailableReason: notConfiguredMsg,
  };
}

function isTrustedPrivateSource(source: string): boolean {
  return source === "firebase_admin_sdk" || source === "cached_admin_snapshot";
}

function getSnapshotFallbackForCollection(
  ctx: AnalyticsDbContext,
  collectionName: string
): CollectionQueryResult | null {
  const snap = ctx.cachedSnapshot;
  if (!snap) return null;
  let arr: Array<Record<string, any>> | undefined;
  let idKey = "id";
  switch (collectionName) {
    case "users":
      arr = Array.isArray(snap.users) ? (snap.users.filter((u) => !u.isDeleted) as unknown as Array<Record<string, any>>) : undefined;
      idKey = "uid";
      break;
    case "products":
      arr = Array.isArray(snap.products) ? (snap.products as unknown as Array<Record<string, any>>) : undefined;
      break;
    case "orders":
      arr = Array.isArray(snap.orders) ? snap.orders : undefined;
      break;
    case "logistics_companies":
      arr = Array.isArray(snap.logisticsCompanies) ? snap.logisticsCompanies : undefined;
      idKey = "uid";
      break;
    case "logistics_defaults":
      arr = Array.isArray(snap.logisticsDefaults) ? snap.logisticsDefaults : undefined;
      break;
    case "payoutRequests":
      arr = Array.isArray(snap.payouts) ? snap.payouts : undefined;
      break;
    case "supportTickets":
      arr = Array.isArray(snap.supportTickets) ? snap.supportTickets : undefined;
      break;
    case "reports":
      arr = Array.isArray(snap.reports) ? snap.reports : undefined;
      break;
    case "user_interactions":
      arr = Array.isArray(snap.userInteractions) ? snap.userInteractions : undefined;
      break;
    case "reviews":
      arr = ctx.preferDashboardSnapshot && snap.updatedAt ? [] : undefined;
      break;
    default:
      return null;
  }
  const allowEmptySynced = Boolean(ctx.preferDashboardSnapshot && snap.updatedAt);
  if (!arr || (arr.length === 0 && !allowEmptySynced)) return null;
  const docs = arr.map((item, idx) => ({
    id: String(item?.[idKey] || item?.id || item?.uid || `${collectionName}_${idx}`),
    data: item || {},
  }));
  return { docs, source: "cached_admin_snapshot", errorCategory: "none" };
}

async function queryCollectionSafe(
  ctx: AnalyticsDbContext,
  collectionName: string,
  maxDocs = 500
): Promise<CollectionQueryResult> {
  // Direct Admin Dashboard mode: serve synced dashboard data immediately with zero Firestore reads
  if (ctx.preferDashboardSnapshot) {
    const directSnapshot = getSnapshotFallbackForCollection(ctx, collectionName);
    if (directSnapshot) {
      recordFirestoreDiagnostic(collectionName, "none", "Served directly from Admin Dashboard snapshot");
      return directSnapshot;
    }
  }

  // Share one cached entry per collection (regardless of slight maxDocs differences across tools)
  const cacheKey = collectionName;
  const cached = collectionCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    if (cached.result.source === "unavailable") {
      const snapFallback = getSnapshotFallbackForCollection(ctx, collectionName);
      if (snapFallback) return snapFallback;
    }
    return cached.result;
  }

  const existingInflight = inflightCollectionQueries.get(cacheKey);
  if (existingInflight) {
    const res = await existingInflight;
    if (res.source === "unavailable") {
      const snapFallback = getSnapshotFallbackForCollection(ctx, collectionName);
      if (snapFallback) return snapFallback;
    }
    return res;
  }

  const effectiveLimit = Math.max(
    1,
    Math.min(
      1200,
      maxDocs,
      collectionName === "orders" ? 1200 : collectionName === "products" ? 800 : collectionName === "users" ? 800 : maxDocs
    )
  );

  const promise = queryCollectionUncached(ctx, collectionName, effectiveLimit)
    .then((result) => {
      // Cache successful responses for 90s; cache quota/timeout briefly to stop retry storms
      const ttl =
        result.source === "firebase_admin_sdk" || result.source === "firestore_public_rest"
          ? COLLECTION_CACHE_TTL_MS
          : result.errorCategory === "quota_exhausted"
            ? 60 * 1000
            : 15 * 1000;
      collectionCache.set(cacheKey, { expiresAt: Date.now() + ttl, result });
      return result;
    })
    .finally(() => {
      inflightCollectionQueries.delete(cacheKey);
    });

  inflightCollectionQueries.set(cacheKey, promise);
  const result = await promise;
  if (result.source === "unavailable") {
    const snapFallback = getSnapshotFallbackForCollection(ctx, collectionName);
    if (snapFallback) return snapFallback;
  }
  return result;
}

async function queryCollectionCountSafe(
  ctx: AnalyticsDbContext,
  collectionName: string
): Promise<CollectionCountResult> {
  const cached = countCache.get(collectionName);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }
  const existing = inflightCountQueries.get(collectionName);
  if (existing) return existing;

  const task = (async (): Promise<CollectionCountResult> => {
    if (
      ctx.preferDashboardSnapshot &&
      collectionName === "deleted_user_archives" &&
      typeof ctx.cachedSnapshot?.deletedArchivesCount === "number"
    ) {
      return {
        count: ctx.cachedSnapshot.deletedArchivesCount,
        source: "firebase_admin_sdk",
        errorCategory: "none",
      };
    }
    if (ctx.isAdminDbQuotaBackedOff?.()) {
      return {
        count: null,
        source: "unavailable",
        errorCategory: "quota_exhausted",
        unavailableReason: "Firestore daily read quota is currently exhausted.",
      };
    }
    if (!ctx.adminDb || !ctx.isAdminDbAuthorized) {
      return {
        count: null,
        source: "unavailable",
        errorCategory: "not_configured",
        unavailableReason: `FIREBASE_SERVICE_ACCOUNT is not configured on the server for "${collectionName}" count.`,
      };
    }
    try {
      const aggSnap = await withTimeout<any>(
        ctx.adminDb.collection(collectionName).count().get(),
        ADMIN_QUERY_TIMEOUT_MS,
        `Firestore Admin "${collectionName}" count`
      );
      const count = Number(aggSnap?.data?.()?.count ?? 0);
      return { count: Number.isFinite(count) ? count : 0, source: "firebase_admin_sdk", errorCategory: "none" };
    } catch (err: any) {
      const msg = String(err?.message || "Count query failed").split("\n")[0].slice(0, 220);
      if (isFirestoreQuotaErrorLike(err)) {
        ctx.onAdminDbQuotaExceeded?.(err);
        return { count: null, source: "unavailable", errorCategory: "quota_exhausted", unavailableReason: msg };
      }
      if (isFirestoreTimeoutErrorLike(err)) {
        return {
          count: null,
          source: "unavailable",
          errorCategory: "timeout",
          unavailableReason: `Count query for "${collectionName}" timed out after ${ADMIN_QUERY_TIMEOUT_MS}ms.`,
        };
      }
      if (isFirestorePermissionErrorLike(err)) {
        ctx.onAdminDbPermissionDenied?.();
        return { count: null, source: "unavailable", errorCategory: "permission_denied", unavailableReason: msg };
      }
      return { count: null, source: "unavailable", errorCategory: "error", unavailableReason: msg };
    }
  })()
    .then((result) => {
      countCache.set(collectionName, {
        expiresAt: Date.now() + (result.source === "firebase_admin_sdk" ? COLLECTION_CACHE_TTL_MS : 30 * 1000),
        result,
      });
      return result;
    })
    .finally(() => {
      inflightCountQueries.delete(collectionName);
    });

  inflightCountQueries.set(collectionName, task);
  return task;
}

function parseTimestampMs(raw: any): number | null {
  if (!raw) return null;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (typeof raw === "object") {
    if (typeof raw.toMillis === "function") return raw.toMillis();
    if (typeof raw._seconds === "number") return raw._seconds * 1000;
    if (typeof raw.seconds === "number") return raw.seconds * 1000;
  }
  if (typeof raw === "string" && raw.trim()) {
    const parsed = Date.parse(raw.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizeRole(u: Record<string, any>): "buyer" | "seller" | "logistics" | "both" | "admin" {
  const role = String(u.role || "buyer").toLowerCase().trim();
  const state = String(u.state || "").toLowerCase().trim();
  if (state === "logistics partner" || role === "logistics") return "logistics";
  if (role === "admin") return "admin";
  if (role === "seller") return "seller";
  if (role === "both") return "both";
  return "buyer";
}

function isOrderCompleted(statusRaw: any): boolean {
  const s = String(statusRaw || "").toLowerCase().trim();
  return s === "completed" || s === "delivered" || s === "order delivered" || s === "acquired";
}

function isOrderCancelled(statusRaw: any): boolean {
  const s = String(statusRaw || "").toLowerCase().trim();
  return s === "cancelled" || s === "canceled" || s === "rejected";
}

function toNgnNumber(raw: any): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
}

export async function queryUserRegistrationAnalytics(
  ctx: AnalyticsDbContext,
  options?: { roleFilter?: string; limit?: number }
) {
  const [usersRes, archivesCountRes] = await Promise.all([
    queryCollectionSafe(ctx, "users", 800),
    queryCollectionCountSafe(ctx, "deleted_user_archives"),
  ]);

  let source: string = usersRes.source;
  let records: Array<{ id: string; data: Record<string, any> }> = usersRes.docs;

  if (records.length === 0 && ctx.cachedSnapshot && ctx.cachedSnapshot.users.length > 0) {
    records = ctx.cachedSnapshot.users
      .filter((u) => !u.isDeleted)
      .map((u) => ({
        id: u.uid,
        data: u as unknown as Record<string, any>,
      }));
    source = "cached_admin_snapshot";
  }

  if (records.length === 0 && usersRes.source === "unavailable") {
    const mirror = getCatalogMirrorData();
    if (mirror.sellers.length > 0) {
      records = mirror.sellers.map((s) => ({
        id: s.uid,
        data: s as unknown as Record<string, any>,
      }));
      source = "catalog_mirror";
    }
  }

  if (records.length === 0 && usersRes.source === "unavailable") {
    return {
      available: false,
      source: usersRes.source,
      errorCategory: usersRes.errorCategory,
      unavailableReason: usersRes.unavailableReason,
    };
  }

  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const weekMs = 7 * dayMs;
  const monthMs = 30 * dayMs;

  const roleCounts: Record<string, number> = {
    buyer: 0,
    seller: 0,
    both: 0,
    logistics: 0,
    admin: 0,
  };

  let dailyRegistrations = 0;
  let weeklyRegistrations = 0;
  let monthlyRegistrations = 0;
  let missingCreatedAtCount = 0;
  let verifiedCount = 0;
  let unverifiedCount = 0;
  let suspendedCount = 0;
  let bannedCount = 0;
  let incompleteProfilesCount = 0;

  const roleFilter = String(options?.roleFilter || "").toLowerCase().trim();
  const parsedUsers: Array<{
    uid: string;
    userCode: string;
    displayName: string;
    role: string;
    campus: string;
    isVerified: boolean;
    status: string;
    createdAtIso: string | null;
    createdMs: number;
  }> = [];

  for (const doc of records) {
    const u = doc.data;
    const role = normalizeRole(u);
    roleCounts[role] = (roleCounts[role] || 0) + 1;

    if (u.isVerified) verifiedCount++;
    else unverifiedCount++;
    if (u.isSuspended) suspendedCount++;
    if (u.isBanned) bannedCount++;
    if (u.profileCompleted === false || u.isProfileComplete === false) incompleteProfilesCount++;

    const createdMs = parseTimestampMs(u.createdAt);
    if (createdMs === null) {
      missingCreatedAtCount++;
    } else {
      const age = now - createdMs;
      if (age >= 0 && age <= dayMs) dailyRegistrations++;
      if (age >= 0 && age <= weekMs) weeklyRegistrations++;
      if (age >= 0 && age <= monthMs) monthlyRegistrations++;
    }

    if (!roleFilter || roleFilter === "all" || role === roleFilter || (roleFilter === "seller" && role === "both")) {
      parsedUsers.push({
        uid: doc.id,
        userCode: String(u.userCode || `USR-${doc.id.slice(0, 6).toUpperCase()}`),
        displayName: String(u.businessName || u.displayName || "Member").slice(0, 80),
        role,
        campus: String(u.schoolName || u.campus || "Unspecified").slice(0, 80),
        isVerified: Boolean(u.isVerified),
        status: u.isBanned ? "banned" : u.isSuspended ? "suspended" : "active",
        createdAtIso: createdMs ? new Date(createdMs).toISOString() : null,
        createdMs: createdMs || 0,
      });
    }
  }

  parsedUsers.sort((a, b) => b.createdMs - a.createdMs);
  const sampleLimit = Math.max(3, Math.min(20, Number(options?.limit || 8)));

  return {
    available: true,
    source,
    totalRegisteredUsers: records.length,
    registrations: {
      last24Hours: dailyRegistrations,
      last7Days: weeklyRegistrations,
      last30Days: monthlyRegistrations,
      recordsWithoutCreatedAt: missingCreatedAtCount,
    },
    roleBreakdown: roleCounts,
    verificationAndStatus: {
      verified: verifiedCount,
      unverified: unverifiedCount,
      suspended: suspendedCount,
      banned: bannedCount,
      incompleteProfiles: incompleteProfilesCount,
    },
    deletedArchivesCount:
      archivesCountRes.source === "firebase_admin_sdk"
        ? archivesCountRes.count
        : typeof ctx.cachedSnapshot?.deletedArchivesCount === "number"
          ? ctx.cachedSnapshot.deletedArchivesCount
          : null,
    deletedArchivesUnavailableReason:
      archivesCountRes.source === "unavailable" && typeof ctx.cachedSnapshot?.deletedArchivesCount !== "number"
        ? archivesCountRes.unavailableReason
        : undefined,
    recentUsers: parsedUsers.slice(0, sampleLimit).map(({ createdMs: _m, ...rest }) => rest),
  };
}

export async function queryVendorPerformanceAnalytics(
  ctx: AnalyticsDbContext,
  options?: { limit?: number; onlyUnverified?: boolean }
) {
  const [usersRes, productsRes, ordersRes, reportsRes] = await Promise.all([
    queryCollectionSafe(ctx, "users", 1000),
    queryCollectionSafe(ctx, "products", 1000),
    queryCollectionSafe(ctx, "orders", 1500),
    queryCollectionSafe(ctx, "reports", 500),
  ]);

  let userDocs = usersRes.docs;
  if (userDocs.length === 0 && ctx.cachedSnapshot?.users?.length) {
    userDocs = ctx.cachedSnapshot.users
      .filter((u) => !u.isDeleted)
      .map((u) => ({ id: u.uid, data: u as unknown as Record<string, any> }));
  }

  let productDocs = productsRes.docs;
  if (productDocs.length === 0 && ctx.cachedSnapshot?.products?.length) {
    productDocs = ctx.cachedSnapshot.products.map((p) => ({
      id: p.id,
      data: p as unknown as Record<string, any>,
    }));
  }

  const vendorMap = new Map<
    string,
    {
      uid: string;
      userCode: string;
      displayName: string;
      businessName: string;
      campus: string;
      isVerified: boolean;
      isSuspended: boolean;
      isBanned: boolean;
      productCount: number;
      activeProductCount: number;
      totalOrders: number;
      completedOrders: number;
      cancelledOrders: number;
      grossRevenueNgn: number;
      sellerEarningsNgn: number;
      reportCount: number;
    }
  >();

  for (const doc of userDocs) {
    const u = doc.data;
    const role = normalizeRole(u);
    if (role !== "seller" && role !== "both") continue;
    vendorMap.set(doc.id, {
      uid: doc.id,
      userCode: String(u.userCode || `USR-${doc.id.slice(0, 6).toUpperCase()}`),
      displayName: String(u.displayName || "Vendor").slice(0, 80),
      businessName: String(u.businessName || "").slice(0, 80),
      campus: String(u.schoolName || u.campus || "Unspecified").slice(0, 80),
      isVerified: Boolean(u.isVerified),
      isSuspended: Boolean(u.isSuspended),
      isBanned: Boolean(u.isBanned),
      productCount: 0,
      activeProductCount: 0,
      totalOrders: 0,
      completedOrders: 0,
      cancelledOrders: 0,
      grossRevenueNgn: 0,
      sellerEarningsNgn: 0,
      reportCount: Number(u.reportCount || 0),
    });
  }

  for (const pDoc of productDocs) {
    const p = pDoc.data;
    const sellerId = String(p.sellerId || "").trim();
    if (!sellerId || !vendorMap.has(sellerId)) continue;
    const v = vendorMap.get(sellerId)!;
    if (!p.isDeleted) {
      v.productCount++;
      if (Number(p.stock || 0) > 0 && p.status !== "inactive") {
        v.activeProductCount++;
      }
    }
  }

  const ordersAvailable = isTrustedPrivateSource(ordersRes.source);
  if (ordersAvailable) {
    for (const oDoc of ordersRes.docs) {
      const o = oDoc.data;
      const sellerId = String(o.sellerId || "").trim();
      if (!sellerId || !vendorMap.has(sellerId)) continue;
      const v = vendorMap.get(sellerId)!;
      v.totalOrders++;
      if (isOrderCancelled(o.status)) {
        v.cancelledOrders++;
      } else if (isOrderCompleted(o.status) || o.paymentStatus === "paid") {
        v.completedOrders++;
        v.grossRevenueNgn += toNgnNumber(o.itemSubtotal ?? o.totalPrice);
        v.sellerEarningsNgn += toNgnNumber(o.sellerEarnings ?? o.itemSubtotal ?? o.totalPrice);
      }
    }
  }

  const reportsAvailable = isTrustedPrivateSource(reportsRes.source);
  if (reportsAvailable) {
    const repCounts = new Map<string, number>();
    for (const rDoc of reportsRes.docs) {
      const r = rDoc.data;
      const vId = String(r.vendorId || r.reportedUserId || "").trim();
      if (vId) repCounts.set(vId, (repCounts.get(vId) || 0) + 1);
    }
    for (const [uid, count] of repCounts.entries()) {
      const v = vendorMap.get(uid);
      if (v) v.reportCount = Math.max(v.reportCount, count);
    }
  }

  const allVendors = Array.from(vendorMap.values());
  const filtered = options?.onlyUnverified ? allVendors.filter((v) => !v.isVerified) : allVendors;
  filtered.sort((a, b) => {
    if (ordersAvailable && b.grossRevenueNgn !== a.grossRevenueNgn) {
      return b.grossRevenueNgn - a.grossRevenueNgn;
    }
    if (b.productCount !== a.productCount) return b.productCount - a.productCount;
    return a.displayName.localeCompare(b.displayName);
  });

  const cap = Math.max(3, Math.min(20, Number(options?.limit || 8)));

  return {
    available: userDocs.length > 0 || usersRes.source !== "unavailable",
    sources: {
      vendors: usersRes.source,
      products: productsRes.source,
      orders: ordersRes.source,
      reports: reportsRes.source,
    },
    ordersUnavailableReason: ordersAvailable ? undefined : ordersRes.unavailableReason,
    totalVendors: allVendors.length,
    verifiedVendors: allVendors.filter((v) => v.isVerified).length,
    unverifiedVendors: allVendors.filter((v) => !v.isVerified).length,
    suspendedOrBannedVendors: allVendors.filter((v) => v.isSuspended || v.isBanned).length,
    vendorsWithLiveProducts: allVendors.filter((v) => v.activeProductCount > 0).length,
    reportedVendorsCount: allVendors.filter((v) => v.reportCount > 0).length,
    topVendors: filtered.slice(0, cap).map((v) => ({
      userCode: v.userCode,
      name: v.businessName || v.displayName,
      campus: v.campus,
      isVerified: v.isVerified,
      activeProducts: v.activeProductCount,
      totalProducts: v.productCount,
      totalOrders: ordersAvailable ? v.totalOrders : null,
      completedOrders: ordersAvailable ? v.completedOrders : null,
      grossRevenueNgn: ordersAvailable ? Math.round(v.grossRevenueNgn) : null,
      reportCount: v.reportCount,
    })),
  };
}

export async function queryProductListingsAnalytics(
  ctx: AnalyticsDbContext,
  options?: { sortBy?: string; category?: string; limit?: number }
) {
  const [productsRes, ordersRes, reviewsRes, usersRes] = await Promise.all([
    queryCollectionSafe(ctx, "products", 1200),
    queryCollectionSafe(ctx, "orders", 1500),
    queryCollectionSafe(ctx, "reviews", 800),
    queryCollectionSafe(ctx, "users", 800),
  ]);

  let productDocs = productsRes.docs;
  let source: string = productsRes.source;
  if (productDocs.length === 0 && ctx.cachedSnapshot?.products?.length) {
    productDocs = ctx.cachedSnapshot.products.map((p) => ({
      id: p.id,
      data: p as unknown as Record<string, any>,
    }));
    source = "cached_admin_snapshot";
  }
  if (productDocs.length === 0 && productsRes.source === "unavailable") {
    const mirror = getCatalogMirrorData();
    if (mirror.products.length > 0) {
      productDocs = mirror.products.map((p) => ({
        id: p.id,
        data: p as unknown as Record<string, any>,
      }));
      source = "catalog_mirror";
    }
  }

  if (productDocs.length === 0 && productsRes.source === "unavailable") {
    return {
      available: false,
      source: productsRes.source,
      errorCategory: productsRes.errorCategory,
      unavailableReason: productsRes.unavailableReason,
    };
  }

  const knownSellerIds = new Set<string>(usersRes.docs.map((d) => d.id));
  const sellerCheckAvailable = usersRes.docs.length > 0;

  const salesByProduct = new Map<string, { unitsSold: number; revenueNgn: number; ordersCount: number }>();
  if (isTrustedPrivateSource(ordersRes.source)) {
    for (const oDoc of ordersRes.docs) {
      const o = oDoc.data;
      if (isOrderCancelled(o.status)) continue;
      if (!isOrderCompleted(o.status) && o.paymentStatus !== "paid") continue;
      const pId = String(o.productId || "").trim();
      if (!pId) continue;
      const prev = salesByProduct.get(pId) || { unitsSold: 0, revenueNgn: 0, ordersCount: 0 };
      prev.unitsSold += Math.max(1, Number(o.quantity || 1));
      prev.revenueNgn += toNgnNumber(o.itemSubtotal ?? o.totalPrice);
      prev.ordersCount++;
      salesByProduct.set(pId, prev);
    }
  }

  const ratingByProduct = new Map<string, { sum: number; count: number }>();
  for (const rDoc of reviewsRes.docs) {
    const r = rDoc.data;
    const pId = String(r.productId || "").trim();
    const rating = Number(r.rating || 0);
    if (!pId || rating < 1 || rating > 5) continue;
    const prev = ratingByProduct.get(pId) || { sum: 0, count: 0 };
    prev.sum += rating;
    prev.count++;
    ratingByProduct.set(pId, prev);
  }

  const categoryCounts: Record<string, number> = {};
  let activeCount = 0;
  let outOfStockCount = 0;
  let deletedCount = 0;
  let draftOrInactiveCount = 0;
  let missingImageCount = 0;
  let orphanedCount = 0;

  const catFilter = String(options?.category || "").toLowerCase().trim();
  const enriched: Array<{
    id: string;
    name: string;
    category: string;
    priceNgn: number;
    stock: number;
    sellerName: string;
    sellerVerified: boolean;
    unitsSold: number | null;
    revenueNgn: number | null;
    averageRating: number | null;
    reviewCount: number;
    hasImage: boolean;
  }> = [];

  for (const pDoc of productDocs) {
    const p = pDoc.data;
    const isDeleted = Boolean(p.isDeleted);
    const stock = Number(p.stock ?? 0);
    const status = String(p.status || "active").toLowerCase();
    const hasImage = Boolean(
      (typeof p.imageUrl === "string" && p.imageUrl.trim()) ||
        (Array.isArray(p.imageUrls) && p.imageUrls.length > 0)
    );

    if (isDeleted) {
      deletedCount++;
      continue;
    }

    if (status === "draft" || status === "inactive" || p.isDraft) {
      draftOrInactiveCount++;
    } else if (stock <= 0) {
      outOfStockCount++;
    } else {
      activeCount++;
    }

    if (!hasImage) missingImageCount++;
    if (sellerCheckAvailable && p.sellerId && !knownSellerIds.has(String(p.sellerId))) {
      orphanedCount++;
    }

    const cat = String(p.category || "Uncategorized").trim();
    categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;

    if (catFilter && cat.toLowerCase() !== catFilter && !cat.toLowerCase().includes(catFilter)) {
      continue;
    }

    const sale = salesByProduct.get(pDoc.id);
    const rev = ratingByProduct.get(pDoc.id);
    const avgRating = rev && rev.count > 0 ? Math.round((rev.sum / rev.count) * 10) / 10 : null;

    enriched.push({
      id: pDoc.id,
      name: String(p.name || "Untitled Product").slice(0, 100),
      category: cat,
      priceNgn: toNgnNumber(p.price),
      stock,
      sellerName: String(p.sellerName || "Vendor").slice(0, 80),
      sellerVerified: Boolean(p.sellerVerified),
      unitsSold: isTrustedPrivateSource(ordersRes.source) ? sale?.unitsSold || 0 : Number(p.unitsSold ?? 0) || null,
      revenueNgn: isTrustedPrivateSource(ordersRes.source) ? Math.round(sale?.revenueNgn || 0) : null,
      averageRating: avgRating,
      reviewCount: rev?.count || 0,
      hasImage,
    });
  }

  const sortBy = String(options?.sortBy || "revenue").toLowerCase();
  enriched.sort((a, b) => {
    if (sortBy === "rating") return (b.averageRating || 0) - (a.averageRating || 0);
    if (sortBy === "stock_low") return a.stock - b.stock;
    if (sortBy === "price_high") return b.priceNgn - a.priceNgn;
    if ((b.revenueNgn || 0) !== (a.revenueNgn || 0)) return (b.revenueNgn || 0) - (a.revenueNgn || 0);
    return (b.unitsSold || 0) - (a.unitsSold || 0);
  });

  const cap = Math.max(3, Math.min(20, Number(options?.limit || 8)));

  return {
    available: true,
    sources: {
      products: source,
      orders: ordersRes.source,
      reviews: reviewsRes.source,
    },
    ordersUnavailableReason:
      ordersRes.source === "unavailable" ? ordersRes.unavailableReason : undefined,
    totalListingsIncludingDeleted: productDocs.length,
    nonDeletedListings: productDocs.length - deletedCount,
    activeInStockListings: activeCount,
    outOfStockListings: outOfStockCount,
    draftOrInactiveListings: draftOrInactiveCount,
    deletedListings: deletedCount,
    listingQuality: {
      missingImageCount,
      orphanedSellerListings: sellerCheckAvailable ? orphanedCount : null,
    },
    categoryBreakdown: Object.entries(categoryCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([category, count]) => ({ category, count })),
    topProducts: enriched.slice(0, cap),
  };
}

export async function queryOrderAndDeliveryAnalytics(ctx: AnalyticsDbContext) {
  const [ordersRes, logisticsRes, defaultsRes] = await Promise.all([
    queryCollectionSafe(ctx, "orders", 2000),
    queryCollectionSafe(ctx, "logistics_companies", 300),
    queryCollectionSafe(ctx, "logistics_defaults", 300),
  ]);

  let completedOrders = 0;
  let pendingOrders = 0;
  let inTransitOrders = 0;
  let cancelledOrders = 0;
  let disputedOrders = 0;
  let deliveryOrders = 0;
  let pickupOrders = 0;
  let onlinePaymentOrders = 0;
  let podOrders = 0;

  const now = Date.now();
  let ordersToday = 0;
  let ordersLast7Days = 0;
  let ordersLast30Days = 0;

  if (isTrustedPrivateSource(ordersRes.source)) {
    for (const doc of ordersRes.docs) {
      const o = doc.data;
      const status = String(o.status || "pending").toLowerCase().trim();

      if (isOrderCompleted(status)) {
        completedOrders++;
      } else if (isOrderCancelled(status)) {
        cancelledOrders++;
      } else if (
        status.includes("transit") ||
        status.includes("delivery") ||
        status === "logistics_booked" ||
        status === "out_for_delivery"
      ) {
        inTransitOrders++;
      } else {
        pendingOrders++;
      }

      if (o.disputeStatus && o.disputeStatus !== "none" && o.disputeStatus !== "resolved") {
        disputedOrders++;
      }
      if (o.deliveryType === "pickup") pickupOrders++;
      else deliveryOrders++;

      if (o.paymentMethod === "online") onlinePaymentOrders++;
      else podOrders++;

      const createdMs = parseTimestampMs(o.createdAt);
      if (createdMs !== null) {
        const age = now - createdMs;
        if (age >= 0 && age <= 24 * 60 * 60 * 1000) ordersToday++;
        if (age >= 0 && age <= 7 * 24 * 60 * 60 * 1000) ordersLast7Days++;
        if (age >= 0 && age <= 30 * 24 * 60 * 60 * 1000) ordersLast30Days++;
      }
    }
  }

  const couriers = logisticsRes.docs.map((d) => d.data);
  const couriersWithDeposit = couriers.filter((c) => Boolean(c.depositPaid)).length;
  const couriersMissingDeposit = couriers.filter((c) => !c.depositPaid).length;
  const couriersSuspendedOrBanned = couriers.filter((c) => c.isSuspended || c.isBanned).length;

  let pendingSellerCompensations = 0;
  let openLogisticsDefaults = 0;
  if (isTrustedPrivateSource(defaultsRes.source)) {
    for (const dDoc of defaultsRes.docs) {
      const ld = dDoc.data;
      if (ld.sellerCompensationStatus === "pending_5_working_days" || ld.sellerCompensationStatus === "pending_review") {
        pendingSellerCompensations++;
      }
      if (ld.status !== "resolved" && ld.appealStatus !== "approved") {
        openLogisticsDefaults++;
      }
    }
  }

  const ordersTrusted = isTrustedPrivateSource(ordersRes.source);
  const defaultsTrusted = isTrustedPrivateSource(defaultsRes.source);

  return {
    available: ordersTrusted || logisticsRes.source !== "unavailable",
    ordersAvailable: ordersTrusted,
    ordersSource: ordersRes.source,
    ordersUnavailableReason: ordersRes.source === "unavailable" ? ordersRes.unavailableReason : undefined,
    orders:
      ordersTrusted
        ? {
            totalOrders: ordersRes.docs.length,
            completedOrders,
            pendingAwaitingOrders: pendingOrders,
            inTransitOrders,
            pendingAndInTransitTotal: pendingOrders + inTransitOrders,
            cancelledOrders,
            activeDisputes: disputedOrders,
            last24Hours: ordersToday,
            last7Days: ordersLast7Days,
            last30Days: ordersLast30Days,
            fulfillmentSplit: { delivery: deliveryOrders, pickup: pickupOrders },
            paymentMethodSplit: { online: onlinePaymentOrders, payOnDeliveryOrPhysical: podOrders },
          }
        : null,
    logistics: {
      source: logisticsRes.source,
      totalRegisteredCouriers: logisticsRes.docs.length,
      couriersWithSecurityDeposit: couriersWithDeposit,
      couriersMissingDeposit,
      couriersSuspendedOrBanned,
      defaultsTrackingAvailable: defaultsTrusted,
      openLogisticsDefaults: defaultsTrusted ? openLogisticsDefaults : null,
      pendingSellerCompensations:
        defaultsTrusted ? pendingSellerCompensations : null,
    },
  };
}

export async function queryRevenueAndPaymentAnalytics(ctx: AnalyticsDbContext) {
  const [ordersRes, payoutsRes] = await Promise.all([
    queryCollectionSafe(ctx, "orders", 2000),
    queryCollectionSafe(ctx, "payoutRequests", 500),
  ]);

  if (ordersRes.source === "unavailable" && payoutsRes.source === "unavailable") {
    return {
      available: false,
      unavailableReason: ordersRes.unavailableReason || payoutsRes.unavailableReason,
    };
  }

  let grossOrderVolumeNgn = 0;
  let paidCompletedRevenueNgn = 0;
  let pendingUnpaidVolumeNgn = 0;
  let cancelledVolumeNgn = 0;
  let platformProductCommissionNgn = 0;
  let deliveryCommissionNgn = 0;
  let sellerNetEarningsNgn = 0;
  let paystackFeesNgn = 0;

  let escrowHeldNgn = 0;
  let escrowHeldCount = 0;
  let escrowReleasedNgn = 0;
  let escrowReleasedCount = 0;
  let refundedCount = 0;

  const now = Date.now();
  let revenueLast7DaysNgn = 0;
  let revenueLast30DaysNgn = 0;

  for (const doc of ordersRes.docs) {
    const o = doc.data;
    const total = toNgnNumber(o.totalPrice);
    const paid = o.paymentStatus === "paid";
    const refunded = o.paymentStatus === "refunded" || o.escrowStatus === "refunded";
    const cancelled = isOrderCancelled(o.status);

    if (refunded) refundedCount++;

    if (cancelled) {
      cancelledVolumeNgn += total;
      continue;
    }

    grossOrderVolumeNgn += total;

    if (paid || isOrderCompleted(o.status)) {
      paidCompletedRevenueNgn += total;
      platformProductCommissionNgn += toNgnNumber(o.commissionAmount);
      deliveryCommissionNgn += toNgnNumber(o.deliveryCommissionAmount);
      sellerNetEarningsNgn += toNgnNumber(o.sellerEarnings);
      paystackFeesNgn += toNgnNumber(o.paystackFee);

      const createdMs = parseTimestampMs(o.createdAt);
      if (createdMs !== null) {
        const age = now - createdMs;
        if (age >= 0 && age <= 7 * 24 * 60 * 60 * 1000) revenueLast7DaysNgn += total;
        if (age >= 0 && age <= 30 * 24 * 60 * 60 * 1000) revenueLast30DaysNgn += total;
      }
    } else {
      pendingUnpaidVolumeNgn += total;
    }

    if (o.escrowStatus === "held") {
      escrowHeldCount++;
      escrowHeldNgn += total;
    } else if (o.escrowStatus === "released") {
      escrowReleasedCount++;
      escrowReleasedNgn += total;
    }
  }

  let pendingPayoutsCount = 0;
  let pendingPayoutsNgn = 0;
  let approvedOrPaidPayoutsCount = 0;
  let approvedOrPaidPayoutsNgn = 0;
  let rejectedPayoutsCount = 0;

  for (const pDoc of payoutsRes.docs) {
    const p = pDoc.data;
    const amt = toNgnNumber(p.amount);
    const status = String(p.status || "pending").toLowerCase();
    if (status === "pending") {
      pendingPayoutsCount++;
      pendingPayoutsNgn += amt;
    } else if (status === "approved" || status === "paid") {
      approvedOrPaidPayoutsCount++;
      approvedOrPaidPayoutsNgn += amt;
    } else if (status === "rejected") {
      rejectedPayoutsCount++;
    }
  }

  return {
    available: true,
    sources: { orders: ordersRes.source, payouts: payoutsRes.source },
    revenueNgn: {
      grossActiveOrderVolume: Math.round(grossOrderVolumeNgn),
      paidAndCompletedRevenue: Math.round(paidCompletedRevenueNgn),
      pendingUnpaidVolume: Math.round(pendingUnpaidVolumeNgn),
      cancelledOrderVolume: Math.round(cancelledVolumeNgn),
      last7DaysPaidRevenue: Math.round(revenueLast7DaysNgn),
      last30DaysPaidRevenue: Math.round(revenueLast30DaysNgn),
      platformProductCommissionEarned: Math.round(platformProductCommissionNgn),
      deliveryCommissionEarned: Math.round(deliveryCommissionNgn),
      totalPlatformCommission: Math.round(platformProductCommissionNgn + deliveryCommissionNgn),
      sellerNetEarningsRecorded: Math.round(sellerNetEarningsNgn),
      paystackFeesRecorded: Math.round(paystackFeesNgn),
    },
    escrow: {
      heldCount: escrowHeldCount,
      heldAmountNgn: Math.round(escrowHeldNgn),
      releasedCount: escrowReleasedCount,
      releasedAmountNgn: Math.round(escrowReleasedNgn),
      refundedOrdersCount: refundedCount,
    },
    payoutRequests: {
      totalRequests: payoutsRes.docs.length,
      pendingCount: pendingPayoutsCount,
      pendingAmountNgn: Math.round(pendingPayoutsNgn),
      approvedOrPaidCount: approvedOrPaidPayoutsCount,
      approvedOrPaidAmountNgn: Math.round(approvedOrPaidPayoutsNgn),
      rejectedCount: rejectedPayoutsCount,
    },
  };
}

export async function queryCustomerActivityAndSupport(ctx: AnalyticsDbContext) {
  const [interactionsRes, ticketsRes, reportsRes, ordersRes, usersRes] = await Promise.all([
    queryCollectionSafe(ctx, "user_interactions", 1200),
    queryCollectionSafe(ctx, "supportTickets", 400),
    queryCollectionSafe(ctx, "reports", 400),
    queryCollectionSafe(ctx, "orders", 1500),
    queryCollectionSafe(ctx, "users", 800),
  ]);

  const userNameMap = new Map<string, { name: string; userCode: string }>();
  for (const uDoc of usersRes.docs) {
    const u = uDoc.data;
    userNameMap.set(uDoc.id, {
      name: String(u.displayName || "Customer").slice(0, 80),
      userCode: String(u.userCode || `USR-${uDoc.id.slice(0, 6).toUpperCase()}`),
    });
  }

  const buyerStats = new Map<string, { buyerId: string; orderCount: number; totalSpentNgn: number }>();
  if (isTrustedPrivateSource(ordersRes.source)) {
    for (const oDoc of ordersRes.docs) {
      const o = oDoc.data;
      if (isOrderCancelled(o.status)) continue;
      const bId = String(o.buyerId || "").trim();
      if (!bId) continue;
      const prev = buyerStats.get(bId) || { buyerId: bId, orderCount: 0, totalSpentNgn: 0 };
      prev.orderCount++;
      if (o.paymentStatus === "paid" || isOrderCompleted(o.status)) {
        prev.totalSpentNgn += toNgnNumber(o.totalPrice);
      }
      buyerStats.set(bId, prev);
    }
  }

  const topBuyers = Array.from(buyerStats.values())
    .sort((a, b) => b.totalSpentNgn - a.totalSpentNgn || b.orderCount - a.orderCount)
    .slice(0, 6)
    .map((b) => {
      const info = userNameMap.get(b.buyerId);
      return {
        userCode: info?.userCode || `USR-${b.buyerId.slice(0, 6).toUpperCase()}`,
        name: info?.name || "Buyer",
        ordersCount: b.orderCount,
        totalSpentNgn: Math.round(b.totalSpentNgn),
      };
    });

  const actionCounts: Record<string, number> = {
    view: 0,
    cart_add: 0,
    cart_remove: 0,
    wishlist_add: 0,
    order_placed: 0,
    product_deleted: 0,
    delivery: 0,
  };
  const activeInteractionUsers = new Set<string>();

  if (isTrustedPrivateSource(interactionsRes.source)) {
    for (const iDoc of interactionsRes.docs) {
      const item = iDoc.data;
      const act = String(item.action || "");
      if (act in actionCounts) actionCounts[act]++;
      if (item.userId) activeInteractionUsers.add(String(item.userId));
    }
  }

  let openTickets = 0;
  let inProgressTickets = 0;
  let resolvedTickets = 0;
  const recentOpenTickets: Array<{ category: string; subject: string; createdAt: string }> = [];

  if (isTrustedPrivateSource(ticketsRes.source)) {
    for (const tDoc of ticketsRes.docs) {
      const t = tDoc.data;
      const st = String(t.status || "open").toLowerCase();
      if (st === "open") {
        openTickets++;
        if (recentOpenTickets.length < 5) {
          recentOpenTickets.push({
            category: String(t.category || "General").slice(0, 50),
            subject: String(t.subject || "No subject").slice(0, 100),
            createdAt: String(t.createdAt || ""),
          });
        }
      } else if (st === "in_progress") {
        inProgressTickets++;
      } else {
        resolvedTickets++;
      }
    }
  }

  const protectedUnavailable =
    interactionsRes.source === "unavailable" &&
    ticketsRes.source === "unavailable" &&
    reportsRes.source === "unavailable";

  return {
    available: !protectedUnavailable,
    unavailableReason: protectedUnavailable
      ? interactionsRes.unavailableReason
      : undefined,
    buyingActivity:
      isTrustedPrivateSource(ordersRes.source)
        ? {
            uniqueActiveBuyers: buyerStats.size,
            repeatBuyersCount: Array.from(buyerStats.values()).filter((b) => b.orderCount >= 2).length,
            topBuyers,
          }
        : null,
    engagementFunnel:
      isTrustedPrivateSource(interactionsRes.source)
        ? {
            trackedInteractionsSampled: interactionsRes.docs.length,
            uniqueUsersTracked: activeInteractionUsers.size,
            counts: actionCounts,
          }
        : null,
    supportTickets:
      isTrustedPrivateSource(ticketsRes.source)
        ? {
            total: ticketsRes.docs.length,
            open: openTickets,
            inProgress: inProgressTickets,
            resolvedOrClosed: resolvedTickets,
            recentOpenSubjects: recentOpenTickets,
          }
        : null,
    userReportsCount:
      isTrustedPrivateSource(reportsRes.source) ? reportsRes.docs.length : null,
  };
}

export async function queryWebsiteHealthAndErrors(ctx: AnalyticsDbContext) {
  const [productsRes, ordersRes, logisticsRes] = await Promise.all([
    queryCollectionSafe(ctx, "products", 800),
    queryCollectionSafe(ctx, "orders", 800),
    queryCollectionSafe(ctx, "logistics_companies", 200),
  ]);

  const missingImageProducts = productsRes.docs.filter(
    (d) => !d.data.isDeleted && !d.data.imageUrl && (!Array.isArray(d.data.imageUrls) || d.data.imageUrls.length === 0)
  ).length;
  const zeroStockActiveProducts = productsRes.docs.filter(
    (d) => !d.data.isDeleted && d.data.status !== "inactive" && Number(d.data.stock || 0) <= 0
  ).length;

  const activeDisputesCount =
    isTrustedPrivateSource(ordersRes.source)
      ? ordersRes.docs.filter(
          (d) =>
            d.data.disputeStatus &&
            d.data.disputeStatus !== "none" &&
            d.data.disputeStatus !== "resolved" &&
            d.data.disputeStatus !== "rejected"
        ).length
      : null;

  const couriersMissingDeposit = logisticsRes.docs.filter((d) => !d.data.depositPaid).length;
  const recentErrors = getServerRuntimeErrors(12);

  const quotaBackedOff = Boolean(ctx.isAdminDbQuotaBackedOff?.());
  const firestoreDiag = getLastFirestoreAnalyticsDiagnostic();
  const protectedNotice = !ctx.isAdminDbAuthorized
    ? "FIREBASE_SERVICE_ACCOUNT is not configured on the server; private Firestore collections (orders, payouts, reports, support tickets) require server Admin SDK credentials."
    : quotaBackedOff || firestoreDiag?.category === "quota_exhausted"
      ? "Firestore daily free-tier read quota is exhausted (resets daily at midnight Pacific). Upgrade the Firestore database to restore live Admin SDK and REST reads."
      : firestoreDiag?.category === "timeout"
        ? firestoreDiag.message
        : firestoreDiag?.category === "permission_denied"
          ? firestoreDiag.message
          : null;

  return {
    available: true,
    integrationsStatus: {
      firebaseAdminSdkAuthorized: ctx.isAdminDbAuthorized,
      firestoreQuotaBackedOff: quotaBackedOff,
      geminiConfigured: Boolean(ctx.configFlags?.geminiConfigured),
      telegramBotConfigured: Boolean(ctx.configFlags?.telegramBotConfigured),
      telegramAdminIdConfigured: Boolean(ctx.configFlags?.telegramAdminConfigured),
      telegramWebhookSecretConfigured: Boolean(ctx.configFlags?.telegramWebhookSecretConfigured),
      brevoEmailConfigured: Boolean(ctx.emailStats?.brevoConfigured),
      paystackConfigured: Boolean(ctx.configFlags?.paystackConfigured),
      whatsappConfigured: Boolean(ctx.configFlags?.whatsappConfigured),
    },
    firestoreDiagnostic: firestoreDiag,
    emailDeliveryHealth: ctx.emailStats
      ? {
          totalLoggedDispatches: ctx.emailStats.totalLogged,
          sentCount: ctx.emailStats.sent,
          failedCount: ctx.emailStats.failed,
          lastBrevoError: ctx.emailStats.lastBrevoError,
          recentFailures: ctx.emailStats.recentFailures.slice(0, 5),
        }
      : null,
    serverRuntimeErrors: {
      recentCount: recentErrors.length,
      entries: recentErrors.slice(0, 8),
    },
    operationalAlerts: {
      missingImageProducts,
      zeroStockActiveProducts,
      activeOrderDisputes: activeDisputesCount,
      couriersMissingRequiredDeposit: couriersMissingDeposit,
      protectedFirestoreUnavailableNotice: protectedNotice,
    },
  };
}

export async function queryExecutiveOverview(ctx: AnalyticsDbContext) {
  const [users, vendors, products, orders, revenue, health] = await Promise.all([
    queryUserRegistrationAnalytics(ctx, { limit: 4 }),
    queryVendorPerformanceAnalytics(ctx, { limit: 4 }),
    queryProductListingsAnalytics(ctx, { limit: 4 }),
    queryOrderAndDeliveryAnalytics(ctx),
    queryRevenueAndPaymentAnalytics(ctx),
    queryWebsiteHealthAndErrors(ctx),
  ]);

  return {
    generatedAt: new Date().toISOString(),
    users,
    vendors,
    products,
    orders,
    revenue,
    health,
  };
}

function stripSensitiveRecordFields(raw: Record<string, any>): Record<string, any> {
  const blockedKeys = new Set([
    "password",
    "passwordHash",
    "bvn",
    "nin",
    "verificationIdUrl",
    "idDocumentUrl",
    "apiKey",
    "secret",
    "token",
    "accountNumber",
    "bankAccountNumber",
  ]);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw || {})) {
    if (blockedKeys.has(k)) continue;
    if (v === undefined || v === null || v === "") continue;
    if (typeof v === "string") {
      if (v.startsWith("data:image/") || v.startsWith("data:audio/")) continue;
      if (k === "imageUrl" && v.length > 260) continue;
      out[k] = v.length > 420 ? `${v.slice(0, 417)}...` : v;
      continue;
    }
    out[k] = v;
  }
  return out;
}

export async function queryFullUserDossier(
  ctx: AnalyticsDbContext,
  identifier: string
) {
  const needle = String(identifier || "").trim().toLowerCase();
  if (!needle) {
    return { available: false, error: "Please provide a user name, email, phone number, UID, or USR code." };
  }

  const snap = ctx.cachedSnapshot;
  const usersFromSnap = Array.isArray(snap?.users) ? snap!.users : [];
  let userDocs: Array<Record<string, any>> = usersFromSnap.map((u) => ({ ...(u as any) }));
  let source = "cached_admin_snapshot";

  if (userDocs.length === 0 || (!ctx.preferDashboardSnapshot && ctx.adminDb && ctx.isAdminDbAuthorized && !ctx.isAdminDbQuotaBackedOff?.())) {
    const res = await queryCollectionSafe(ctx, "users", 600);
    if (res.docs.length > 0) {
      userDocs = res.docs.map((d) => ({ uid: d.id, ...d.data }));
      source = res.source;
    }
  }

  const matchedUsers = userDocs.filter((u) => {
    const hay = [
      u.uid,
      u.id,
      u.userCode,
      u.displayName,
      u.businessName,
      u.username,
      u.email,
      u.phoneNumber,
      u.whatsappNumber,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(needle);
  });

  if (matchedUsers.length === 0) {
    return {
      available: true,
      found: false,
      source,
      message: `No user found matching "${identifier}" in the ${source === "cached_admin_snapshot" ? "Admin Dashboard snapshot" : "database"}.`,
    };
  }

  const productsAll = Array.isArray(snap?.products) ? (snap!.products as any[]) : [];
  const ordersAll = Array.isArray(snap?.orders) ? snap!.orders : [];
  const reportsAll = Array.isArray(snap?.reports) ? snap!.reports : [];
  const ticketsAll = Array.isArray(snap?.supportTickets) ? snap!.supportTickets : [];
  const payoutsAll = Array.isArray(snap?.payouts) ? snap!.payouts : [];
  const disputesAll = Array.isArray(snap?.disputes) ? snap!.disputes : [];
  const interactionsAll = Array.isArray(snap?.userInteractions) ? snap!.userInteractions : [];
  const defaultsAll = Array.isArray(snap?.logisticsDefaults) ? snap!.logisticsDefaults : [];
  const modLogsAll = Array.isArray(snap?.moderationLogs) ? snap!.moderationLogs : [];

  const target = matchedUsers[0];
  const uid = String(target.uid || target.id || "").trim();

  const userProducts = productsAll
    .filter((p) => p.sellerId === uid)
    .slice(0, 15)
    .map((p) => stripSensitiveRecordFields(p));
  const buyerOrders = ordersAll
    .filter((o) => o.buyerId === uid)
    .slice(0, 15)
    .map((o) => stripSensitiveRecordFields(o));
  const sellerOrders = ordersAll
    .filter((o) => o.sellerId === uid)
    .slice(0, 15)
    .map((o) => stripSensitiveRecordFields(o));
  const userReports = reportsAll
    .filter((r) => r.reportedUserId === uid || r.vendorId === uid || r.reporterId === uid)
    .slice(0, 10)
    .map((r) => stripSensitiveRecordFields(r));
  const userTickets = ticketsAll
    .filter((t) => t.userId === uid || (target.email && String(t.userEmail || "").toLowerCase() === String(target.email).toLowerCase()))
    .slice(0, 10)
    .map((t) => stripSensitiveRecordFields(t));
  const userPayouts = payoutsAll
    .filter((p) => p.sellerId === uid)
    .slice(0, 10)
    .map((p) => stripSensitiveRecordFields(p));
  const userDisputes = disputesAll
    .filter((d) => d.buyerId === uid || d.sellerId === uid)
    .slice(0, 10)
    .map((d) => stripSensitiveRecordFields(d));
  const userDefaults = defaultsAll
    .filter((d) => d.logisticsId === uid || d.sellerId === uid)
    .slice(0, 10)
    .map((d) => stripSensitiveRecordFields(d));
  const userModLogs = modLogsAll
    .filter((l) => l.userId === uid)
    .slice(0, 10)
    .map((l) => stripSensitiveRecordFields(l));
  const userInteractions = interactionsAll
    .filter((i) => i.userId === uid)
    .slice(0, 20)
    .map((i) => stripSensitiveRecordFields(i));

  return {
    available: true,
    found: true,
    source,
    snapshotUpdatedAt: snap?.updatedAt || null,
    otherMatchesCount: Math.max(0, matchedUsers.length - 1),
    otherMatches: matchedUsers.slice(1, 6).map((m) => ({
      uid: m.uid || m.id,
      userCode: m.userCode,
      displayName: m.displayName,
      email: m.email,
      role: m.role,
    })),
    profile: stripSensitiveRecordFields(target),
    productsListed: { total: productsAll.filter((p) => p.sellerId === uid).length, sample: userProducts },
    ordersAsBuyer: { total: ordersAll.filter((o) => o.buyerId === uid).length, sample: buyerOrders },
    ordersAsSeller: { total: ordersAll.filter((o) => o.sellerId === uid).length, sample: sellerOrders },
    reports: { total: userReports.length, entries: userReports },
    supportTickets: { total: userTickets.length, entries: userTickets },
    payouts: { total: userPayouts.length, entries: userPayouts },
    disputes: { total: userDisputes.length, entries: userDisputes },
    logisticsDefaults: { total: userDefaults.length, entries: userDefaults },
    moderationLogs: { total: userModLogs.length, entries: userModLogs },
    recentInteractions: { total: interactionsAll.filter((i) => i.userId === uid).length, sample: userInteractions },
  };
}

export async function queryDashboardSectionDetails(
  ctx: AnalyticsDbContext,
  section: string,
  options?: { search?: string; status?: string; limit?: number }
) {
  const cleanSection = String(section || "").trim().toLowerCase();
  const search = String(options?.search || "").trim().toLowerCase();
  const statusFilter = String(options?.status || "").trim().toLowerCase();
  const limit = Math.max(1, Math.min(30, Number(options?.limit || 15)));
  const snap = ctx.cachedSnapshot;

  let records: Array<Record<string, any>> = [];
  let source = "cached_admin_snapshot";

  switch (cleanSection) {
    case "users":
      records = Array.isArray(snap?.users) ? (snap!.users as any[]) : [];
      break;
    case "deleted_archives":
    case "deleted_users":
      records = Array.isArray(snap?.deletedArchives) ? snap!.deletedArchives : [];
      break;
    case "products":
      records = Array.isArray(snap?.products) ? (snap!.products as any[]) : [];
      break;
    case "orders":
      records = Array.isArray(snap?.orders) ? snap!.orders : [];
      break;
    case "logistics_companies":
    case "logistics":
    case "couriers":
      records = Array.isArray(snap?.logisticsCompanies) ? snap!.logisticsCompanies : [];
      break;
    case "logistics_defaults":
    case "defaults":
      records = Array.isArray(snap?.logisticsDefaults) ? snap!.logisticsDefaults : [];
      break;
    case "payouts":
    case "payout_requests":
      records = Array.isArray(snap?.payouts) ? snap!.payouts : [];
      break;
    case "support_tickets":
    case "tickets":
      records = Array.isArray(snap?.supportTickets) ? snap!.supportTickets : [];
      break;
    case "reports":
      records = Array.isArray(snap?.reports) ? snap!.reports : [];
      break;
    case "disputes":
      records = Array.isArray(snap?.disputes) ? snap!.disputes : [];
      break;
    case "inbox_messages":
    case "inbox":
      records = Array.isArray(snap?.inboxMessages) ? snap!.inboxMessages : [];
      break;
    case "moderation_logs":
    case "moderation":
      records = Array.isArray(snap?.moderationLogs) ? snap!.moderationLogs : [];
      break;
    case "interactions":
    case "user_interactions":
      records = Array.isArray(snap?.userInteractions) ? snap!.userInteractions : [];
      break;
    default:
      return {
        available: false,
        error: `Unknown section "${section}". Valid sections: users, deleted_archives, products, orders, logistics_companies, logistics_defaults, payouts, support_tickets, reports, disputes, inbox_messages, moderation_logs, interactions.`,
      };
  }

  let filtered = records;
  if (statusFilter) {
    filtered = filtered.filter((r) => {
      const st = String(r.status || r.paymentStatus || r.disputeStatus || r.appealStatus || "").toLowerCase();
      if (statusFilter === "suspended") return Boolean(r.isSuspended);
      if (statusFilter === "banned") return Boolean(r.isBanned);
      if (statusFilter === "unverified") return r.isVerified === false;
      if (statusFilter === "verified") return r.isVerified === true;
      return st.includes(statusFilter);
    });
  }
  if (search) {
    filtered = filtered.filter((r) => JSON.stringify(r).toLowerCase().includes(search));
  }

  return {
    available: true,
    section: cleanSection,
    source,
    snapshotUpdatedAt: snap?.updatedAt || null,
    totalInSection: records.length,
    totalMatching: filtered.length,
    showing: Math.min(limit, filtered.length),
    records: filtered.slice(0, limit).map((r) => stripSensitiveRecordFields(r)),
  };
}

