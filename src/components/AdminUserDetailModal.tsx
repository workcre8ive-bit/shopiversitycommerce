import React from "react";
import { resolveSafeImageSrc, handleSafeImageError, buildAvatarFallbackSvg } from "../lib/imageFallback";
import {
  ArrowLeft,
  Mail,
  Phone,
  Building2,
  CheckCircle,
  Copy,
  Check,
  ShoppingBag,
  Package,
  TrendingUp,
  Clock,
  Trash2,
  Ban,
  RotateCcw,
  Moon,
  Sun,
  ShieldCheck,
  Eye,
  Heart,
  Truck,
  Landmark,
  Loader2,
  ArchiveRestore,
  SlidersHorizontal,
  ChevronDown,
  FileCheck,
  MessageSquare,
  AlertTriangle,
  RefreshCw,
  Printer,
  Scale,
  KeyRound,
  Search,
  User as UserIcon,
  X,
  Download,
  FileText,
  FileSpreadsheet
} from "lucide-react";
import {
  addDoc,
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where
} from "firebase/firestore";
import { auth, db } from "../firebase";
import {
  DeletedUserArchive,
  Order,
  Product,
  UserInteraction,
  UserProfile
} from "../types";
import { cn } from "../lib/utils";
import { cascadeDeleteUserAccount } from "../utils/accountCleanup";
import { isAdminEmailAddress } from "../constants/admins";
import { formatUserTag, getUserTagCode } from "../utils/userTags";
import {
  DossierMediaImage,
  exportUserDossierAsExcel,
  exportUserDossierAsPdf,
  exportUserDossierAsWord,
  UserDossierExportPayload
} from "../utils/documentExport";

export type DossierFocusArea = "overview" | "documents" | "profile" | "moderation" | "activity";

interface AdminUserDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile | null;
  deletedArchive?: DeletedUserArchive | null;
  orders: Order[];
  products: Product[];
  userInteractions: UserInteraction[];
  onOpenSuspendModal: (user: UserProfile) => void;
  onToggleVerification: (userId: string, currentStatus: boolean) => Promise<void> | void;
  onModerationSuccess?: (message: string) => void;
  initialSection?: InteractionTabId;
  initialSearch?: string;
  initialFocusArea?: DossierFocusArea;
}

type InteractionTabId =
  | "all"
  | "viewed"
  | "wishlisted"
  | "carted"
  | "ordered"
  | "sold"
  | "delivered"
  | "deleted"
  | "trust";

interface UnifiedActivityItem {
  id: string;
  section: Exclude<InteractionTabId, "all">;
  productId?: string;
  name: string;
  imageUrl?: string;
  price?: number;
  amount?: number;
  quantity?: number;
  statusLabel: string;
  badgeTone: "amber" | "emerald" | "blue" | "red" | "indigo" | "slate" | "pink";
  timestamp: string;
  notes?: string;
}

interface HydratedDossierData {
  productHistory: any[];
  wishlists: any[];
  userInteractions: UserInteraction[];
  buyerOrders: any[];
  sellerOrders: any[];
  deliveryOrders: any[];
  products: any[];
  logisticsCompany: any | null;
  logisticsDeliveries: any[];
  reviews: any[];
  reports: any[];
  disputes: any[];
  payouts: any[];
  supportTickets: any[];
  chats: any[];
  moderationLogs: any[];
}

const EMPTY_HYDRATED: HydratedDossierData = {
  productHistory: [],
  wishlists: [],
  userInteractions: [],
  buyerOrders: [],
  sellerOrders: [],
  deliveryOrders: [],
  products: [],
  logisticsCompany: null,
  logisticsDeliveries: [],
  reviews: [],
  reports: [],
  disputes: [],
  payouts: [],
  supportTickets: [],
  chats: [],
  moderationLogs: []
};

function toSafeDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof (value as { toDate?: () => Date })?.toDate === "function") {
    const d = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof (value as { seconds?: number })?.seconds === "number") {
    const d = new Date((value as { seconds: number }).seconds * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(value as string | number);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toSafeTimeMs(value: unknown): number {
  return toSafeDate(value)?.getTime() ?? 0;
}

function toSafeIsoString(value: unknown): string {
  return toSafeDate(value)?.toISOString() ?? new Date().toISOString();
}

function formatSafeDate(value: unknown): string {
  const d = toSafeDate(value);
  return d ? d.toLocaleDateString() : "—";
}

function formatSafeDateTime(value: unknown): string | null {
  const d = toSafeDate(value);
  return d ? d.toLocaleString() : null;
}

function dedupeByIdOrKey<T extends Record<string, any>>(items: T[], fallbackPrefix = "row"): T[] {
  const map = new Map<string, T>();
  items.forEach((item, idx) => {
    if (!item) return;
    const key = String(item.id || item.uniqueOrderId || item.orderId || `${fallbackPrefix}_${idx}`);
    if (!map.has(key)) {
      map.set(key, item);
    }
  });
  return Array.from(map.values());
}

export default function AdminUserDetailModal({
  isOpen,
  onClose,
  user,
  deletedArchive,
  orders,
  products,
  userInteractions,
  onOpenSuspendModal,
  onToggleVerification,
  onModerationSuccess,
  initialSection = "all",
  initialSearch = "",
  initialFocusArea = "overview"
}: AdminUserDetailModalProps) {
  const [copiedCode, setCopiedCode] = React.useState(false);
  const [activeSection, setActiveSection] = React.useState<InteractionTabId>(initialSection);
  const [activitySearch, setActivitySearch] = React.useState(initialSearch);
  const [moderationReason, setModerationReason] = React.useState("");
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [confirmDeleteStep, setConfirmDeleteStep] = React.useState(false);
  const [hydrating, setHydrating] = React.useState(false);
  const [hydrated, setHydrated] = React.useState<HydratedDossierData>(EMPTY_HYDRATED);
  const [refreshNonce, setRefreshNonce] = React.useState(0);
  const [previewDocUrl, setPreviewDocUrl] = React.useState<{ label: string; url: string } | null>(null);
  const [showAllRawFields, setShowAllRawFields] = React.useState(false);
  const [localNotice, setLocalNotice] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [localVerifiedOverride, setLocalVerifiedOverride] = React.useState<boolean | null>(null);

  const moderationSectionRef = React.useRef<HTMLDivElement | null>(null);
  const profileSectionRef = React.useRef<HTMLDivElement | null>(null);
  const documentsSectionRef = React.useRef<HTMLDivElement | null>(null);
  const activitySectionRef = React.useRef<HTMLDivElement | null>(null);

  const uid = user?.uid || user?.id || "";

  React.useEffect(() => {
    setConfirmDeleteStep(false);
    setLocalNotice(null);
    setModerationReason("");
    setActiveSection(initialSection || "all");
    setActivitySearch(initialSearch || "");
    setPreviewDocUrl(null);
    setLocalVerifiedOverride(null);
  }, [uid, isOpen, initialSection, initialSearch]);

  React.useEffect(() => {
    if (!isOpen || !uid) return;
    const timer = window.setTimeout(() => {
      const targetEl =
        initialFocusArea === "documents"
          ? documentsSectionRef.current
          : initialFocusArea === "profile"
          ? profileSectionRef.current
          : initialFocusArea === "moderation"
          ? moderationSectionRef.current
          : initialFocusArea === "activity" || (initialSection && initialSection !== "all")
          ? activitySectionRef.current
          : null;
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [isOpen, uid, initialSection, initialFocusArea]);

  React.useEffect(() => {
    setLocalVerifiedOverride(null);
  }, [user?.isVerified]);

  // Deep Firestore hydration for the inspected user (both active and deleted accounts)
  React.useEffect(() => {
    if (!isOpen || !uid) {
      setHydrated(EMPTY_HYDRATED);
      return;
    }

    let cancelled = false;
    const loadFullDossier = async () => {
      setHydrating(true);
      try {
        const readDocs = async (colName: string, field: string, op: "==" | "array-contains", val: any, maxRows = 100) => {
          if (!val) return [] as any[];
          const snap = await getDocs(query(collection(db, colName), where(field, op, val), limit(maxRows)));
          return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        };

        const [
          prodHistRes,
          wishRes,
          ixRes,
          buyOrdRes,
          sellOrdRes,
          delivOrdRes,
          sellerProdRes,
          logCompDocRes,
          logDelivCourierRes,
          logDelivBuyerRes,
          logDelivSellerRes,
          revRes,
          repByUserRes,
          repAgainstUserRes,
          dispBuyerRes,
          dispSellerRes,
          dispUserRes,
          payRes,
          ticketRes,
          chatRes,
          modLogRes
        ] = await Promise.allSettled([
          readDocs("product_history", "userId", "==", uid, 100),
          readDocs("wishlists", "userId", "==", uid, 100),
          readDocs("user_interactions", "userId", "==", uid, 150),
          readDocs("orders", "buyerId", "==", uid, 100),
          readDocs("orders", "sellerId", "==", uid, 100),
          readDocs("orders", "logisticsId", "==", uid, 100),
          readDocs("products", "sellerId", "==", uid, 100),
          getDoc(doc(db, "logistics_companies", uid)),
          readDocs("logistics_deliveries", "logisticsId", "==", uid, 100),
          readDocs("logistics_deliveries", "buyerId", "==", uid, 50),
          readDocs("logistics_deliveries", "sellerId", "==", uid, 50),
          readDocs("reviews", "buyerId", "==", uid, 50),
          readDocs("reports", "reporterId", "==", uid, 50),
          readDocs("reports", "vendorId", "==", uid, 50),
          readDocs("disputes", "buyerId", "==", uid, 50),
          readDocs("disputes", "sellerId", "==", uid, 50),
          readDocs("disputes", "userId", "==", uid, 50),
          readDocs("payoutRequests", "sellerId", "==", uid, 50),
          readDocs("supportTickets", "userId", "==", uid, 50),
          readDocs("chats", "participants", "array-contains", uid, 50),
          readDocs("contact_moderation_logs", "senderId", "==", uid, 50)
        ]);

        if (cancelled) return;

        const pickList = (res: PromiseSettledResult<any[]>) =>
          res.status === "fulfilled" && Array.isArray(res.value) ? res.value : [];

        let logisticsCompany: any = null;
        if (logCompDocRes.status === "fulfilled" && logCompDocRes.value.exists()) {
          logisticsCompany = { id: logCompDocRes.value.id, ...logCompDocRes.value.data() };
        } else if (user?.email) {
          try {
            const emailMatches = await readDocs("logistics_companies", "email", "==", user.email.toLowerCase(), 1);
            if (emailMatches[0]) logisticsCompany = emailMatches[0];
          } catch {
            // Optional fallback
          }
        }

        const mergedDelivJobs = dedupeByIdOrKey([
          ...pickList(logDelivCourierRes),
          ...pickList(logDelivBuyerRes),
          ...pickList(logDelivSellerRes)
        ], "dlv");

        const mergedReports = dedupeByIdOrKey([
          ...pickList(repByUserRes).map((r) => ({ ...r, _involvement: "Filed by User" })),
          ...pickList(repAgainstUserRes).map((r) => ({ ...r, _involvement: "Against User" }))
        ], "rep");

        const mergedDisputes = dedupeByIdOrKey([
          ...pickList(dispBuyerRes),
          ...pickList(dispSellerRes),
          ...pickList(dispUserRes)
        ], "disp");

        if (!cancelled) {
          setHydrated({
            productHistory: pickList(prodHistRes),
            wishlists: pickList(wishRes),
            userInteractions: pickList(ixRes) as UserInteraction[],
            buyerOrders: pickList(buyOrdRes),
            sellerOrders: pickList(sellOrdRes),
            deliveryOrders: pickList(delivOrdRes),
            products: pickList(sellerProdRes),
            logisticsCompany,
            logisticsDeliveries: mergedDelivJobs,
            reviews: pickList(revRes),
            reports: mergedReports,
            disputes: mergedDisputes,
            payouts: pickList(payRes),
            supportTickets: pickList(ticketRes),
            chats: pickList(chatRes),
            moderationLogs: pickList(modLogRes)
          });
        }
      } catch (err) {
        console.warn("Dossier hydration partial load:", err);
      } finally {
        if (!cancelled) setHydrating(false);
      }
    };

    void loadFullDossier();
    return () => {
      cancelled = true;
    };
  }, [isOpen, uid, user?.email, refreshNonce]);

  const sendModerationEmail = async (params: {
    targetEmail?: string;
    targetName?: string;
    action:
      | "suspend"
      | "unsuspend"
      | "ban"
      | "unban"
      | "hibernate"
      | "unhibernate"
      | "verify"
      | "unverify"
      | "delete"
      | "restore";
    reason?: string;
    durationLabel?: string;
    userCode?: string;
  }) => {
    if (!params.targetEmail || !params.targetEmail.includes("@")) return false;
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      const res = await fetch("/api/admin/send-moderation-email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify(params)
      });
      return res.ok;
    } catch {
      return false;
    }
  };

  // Merge live user profile with archived snapshot so nothing is ever lost
  const mergedUserProfile: any = React.useMemo(() => {
    if (!user && !deletedArchive?.profile) return null;
    return {
      ...(deletedArchive?.profile || {}),
      ...(user || {})
    };
  }, [user, deletedArchive]);

  // Merge orders from props + direct per-user queries + deleted archive
  const effectiveOrders: any[] = React.useMemo(() => {
    if (!uid) return [];
    const safeOrders = Array.isArray(orders) ? orders : [];
    return dedupeByIdOrKey(
      [
        ...hydrated.buyerOrders,
        ...hydrated.sellerOrders,
        ...hydrated.deliveryOrders,
        ...safeOrders.filter(
          (o) => o && (o.buyerId === uid || o.sellerId === uid || o.logisticsId === uid)
        ),
        ...(Array.isArray(deletedArchive?.ordersSnapshot) ? deletedArchive.ordersSnapshot : [])
      ],
      "ord"
    );
  }, [orders, hydrated, deletedArchive, uid]);

  // Merge products from props + direct query + deleted archive
  const effectiveProducts: any[] = React.useMemo(() => {
    if (!uid) return [];
    const safeProducts = Array.isArray(products) ? products : [];
    return dedupeByIdOrKey(
      [
        ...hydrated.products,
        ...safeProducts.filter((p) => p && p.sellerId === uid),
        ...(Array.isArray(deletedArchive?.productsSnapshot) ? deletedArchive.productsSnapshot : [])
      ],
      "prod"
    );
  }, [products, hydrated.products, deletedArchive, uid]);

  // Merge interactions from props + per-user query + deleted archive
  const userIx: UserInteraction[] = React.useMemo(() => {
    if (!uid) return [];
    const propIx = Array.isArray(userInteractions)
      ? userInteractions.filter((ix) => ix && ix.userId === uid)
      : [];
    const archIx = Array.isArray(deletedArchive?.allInteractions)
      ? deletedArchive.allInteractions
      : [];
    return dedupeByIdOrKey([...hydrated.userInteractions, ...propIx, ...archIx], "ix");
  }, [hydrated.userInteractions, userInteractions, deletedArchive, uid]);

  const effectiveLogisticsCompany = hydrated.logisticsCompany || deletedArchive?.logisticsCompany || null;
  const effectiveDeliveries = React.useMemo(
    () =>
      dedupeByIdOrKey(
        [
          ...hydrated.logisticsDeliveries,
          ...(Array.isArray(deletedArchive?.logisticsDeliveries) ? deletedArchive.logisticsDeliveries : [])
        ],
        "dlv"
      ),
    [hydrated.logisticsDeliveries, deletedArchive]
  );

  const effectiveReviews = React.useMemo(
    () => dedupeByIdOrKey([...hydrated.reviews, ...(deletedArchive?.reviewsSnapshot || [])], "rev"),
    [hydrated.reviews, deletedArchive]
  );
  const effectiveReports = React.useMemo(
    () => dedupeByIdOrKey([...hydrated.reports, ...(deletedArchive?.reportsSnapshot || [])], "rep"),
    [hydrated.reports, deletedArchive]
  );
  const effectiveDisputes = React.useMemo(
    () => dedupeByIdOrKey([...hydrated.disputes, ...(deletedArchive?.disputesSnapshot || [])], "disp"),
    [hydrated.disputes, deletedArchive]
  );
  const effectivePayouts = React.useMemo(
    () => dedupeByIdOrKey([...hydrated.payouts, ...(deletedArchive?.payoutsSnapshot || [])], "pay"),
    [hydrated.payouts, deletedArchive]
  );
  const effectiveTickets = React.useMemo(
    () => dedupeByIdOrKey([...hydrated.supportTickets, ...(deletedArchive?.supportTicketsSnapshot || [])], "tkt"),
    [hydrated.supportTickets, deletedArchive]
  );
  const effectiveChats = React.useMemo(
    () => dedupeByIdOrKey([...hydrated.chats, ...(deletedArchive?.chatsSnapshot || [])], "chat"),
    [hydrated.chats, deletedArchive]
  );
  const effectiveModLogs = React.useMemo(
    () => dedupeByIdOrKey([...hydrated.moderationLogs, ...(deletedArchive?.moderationLogsSnapshot || [])], "mod"),
    [hydrated.moderationLogs, deletedArchive]
  );

  const buyerOrders = React.useMemo(
    () => effectiveOrders.filter((o) => o.buyerId === uid),
    [effectiveOrders, uid]
  );
  const sellerOrders = React.useMemo(
    () => effectiveOrders.filter((o) => o.sellerId === uid),
    [effectiveOrders, uid]
  );
  const deliveryOrders = React.useMemo(
    () => effectiveOrders.filter((o) => o.logisticsId === uid),
    [effectiveOrders, uid]
  );

  // Merge full product catalog for resolving wishlistProductIds & thumbnails
  const productsById = React.useMemo(() => {
    const map = new Map<string, any>();
    (Array.isArray(products) ? products : []).forEach((p) => {
      if (p?.id) map.set(p.id, p);
    });
    effectiveProducts.forEach((p) => {
      if (p?.id) map.set(p.id, p);
    });
    return map;
  }, [products, effectiveProducts]);

  // Spotlight: Highest Bought / Highest Sold / Highest Delivered
  const highestBought = React.useMemo(() => {
    const tally = new Map<string, { name: string; qty: number; total: number; imageUrl?: string }>();
    buyerOrders.forEach((o) => {
      const key = o.productId || o.productName || "item";
      const cur = tally.get(key) || {
        name: o.productName || "Item",
        qty: 0,
        total: 0,
        imageUrl: o.productImageUrl
      };
      cur.qty += Number(o.quantity || 1);
      cur.total += Number(o.totalPrice || 0);
      tally.set(key, cur);
    });
    return Array.from(tally.values()).sort((a, b) => b.total - a.total || b.qty - a.qty)[0] || null;
  }, [buyerOrders]);

  const highestSold = React.useMemo(() => {
    const tally = new Map<string, { name: string; qty: number; total: number; imageUrl?: string }>();
    sellerOrders.forEach((o) => {
      const key = o.productId || o.productName || "item";
      const cur = tally.get(key) || {
        name: o.productName || "Item",
        qty: 0,
        total: 0,
        imageUrl: o.productImageUrl
      };
      cur.qty += Number(o.quantity || 1);
      cur.total += Number(o.sellerEarnings || o.totalPrice || 0);
      tally.set(key, cur);
    });
    return Array.from(tally.values()).sort((a, b) => b.qty - a.qty || b.total - a.total)[0] || null;
  }, [sellerOrders]);

  const highestDelivered = React.useMemo(() => {
    const tally = new Map<string, { name: string; qty: number; total: number }>();
    deliveryOrders.forEach((o) => {
      const key = o.productId || o.productName || "delivery";
      const cur = tally.get(key) || {
        name: o.productName || "Parcel",
        qty: 0,
        total: 0
      };
      cur.qty += Number(o.quantity || 1);
      cur.total += Number(o.deliveryPrice || o.deliveryFee || 0);
      tally.set(key, cur);
    });
    return Array.from(tally.values()).sort((a, b) => b.qty - a.qty || b.total - a.total)[0] || null;
  }, [deliveryOrders]);

  // Build categorized activity feed across EVERY interaction source
  const activityItems: UnifiedActivityItem[] = React.useMemo(() => {
    if (!uid) return [];
    const list: UnifiedActivityItem[] = [];
    const seenKeys = new Set<string>();

    const purchasedProductIds = new Set<string>(
      buyerOrders.map((o) => String(o.productId || "")).filter(Boolean)
    );
    const purchasedProductNames = new Set<string>(
      buyerOrders
        .map((o) => String(o.productName || "").trim().toLowerCase())
        .filter(Boolean)
    );

    const pushUnique = (dedupeKey: string, item: UnifiedActivityItem) => {
      if (seenKeys.has(dedupeKey)) return;
      seenKeys.add(dedupeKey);
      list.push(item);
    };

    // 1. Ordered (Buyer)
    buyerOrders.forEach((o, i) => {
      pushUnique(`ord_${o.id || o.uniqueOrderId || i}`, {
        id: `ord_${o.id || i}`,
        section: "ordered",
        productId: o.productId,
        name: o.productName || "Marketplace Item",
        imageUrl: o.productImageUrl,
        price: Number(o.itemSubtotal || o.totalPrice || 0),
        amount: Number(o.totalPrice || 0),
        quantity: Number(o.quantity || 1),
        statusLabel: `Ordered · ${o.status || "pending"} (${o.paymentStatus || o.paymentMethod || "unpaid"})`,
        badgeTone:
          o.status === "delivered" || o.status === "completed" || o.paymentStatus === "paid"
            ? "emerald"
            : o.status === "cancelled"
            ? "red"
            : "blue",
        timestamp: toSafeIsoString(o.createdAt),
        notes: [
          o.uniqueOrderId ? `Order #${o.uniqueOrderId}` : null,
          o.sellerName ? `Seller: ${o.sellerName}` : null,
          o.logisticsName ? `Courier: ${o.logisticsName}` : null
        ]
          .filter(Boolean)
          .join(" · ")
      });
    });

    // 2. Sold / Listed (Seller)
    sellerOrders.forEach((o, i) => {
      pushUnique(`sold_ord_${o.id || o.uniqueOrderId || i}`, {
        id: `sold_ord_${o.id || i}`,
        section: "sold",
        productId: o.productId,
        name: o.productName || "Sold Item",
        imageUrl: o.productImageUrl,
        price: Number(o.totalPrice || 0),
        amount: Number(o.sellerEarnings || o.totalPrice || 0),
        quantity: Number(o.quantity || 1),
        statusLabel: `Sale · ${o.status || "pending"}`,
        badgeTone: "amber",
        timestamp: toSafeIsoString(o.createdAt),
        notes: [
          o.uniqueOrderId ? `Order #${o.uniqueOrderId}` : null,
          o.buyerName ? `Buyer: ${o.buyerName}` : null
        ]
          .filter(Boolean)
          .join(" · ")
      });
    });

    effectiveProducts
      .filter((p) => !p.isDeleted)
      .forEach((p, i) => {
        pushUnique(`listed_${p.id || i}`, {
          id: `listed_${p.id || i}`,
          section: "sold",
          productId: p.id,
          name: p.name || "Listed Product",
          imageUrl: p.imageUrl || (Array.isArray(p.imageUrls) ? p.imageUrls[0] : undefined),
          price: Number(p.price || 0),
          statusLabel: p.isHibernated
            ? "Listed (Hibernated)"
            : p.isDraft || p.status === "draft"
            ? "Draft Listing"
            : "Active Listing",
          badgeTone: "slate",
          timestamp: toSafeIsoString(p.createdAt),
          notes: `Stock: ${p.stock ?? 0} · ${p.category || "General"}`
        });
      });

    // 3. Delivered / Courier Dispatches
    deliveryOrders.forEach((o, i) => {
      pushUnique(`deliv_${o.id || o.uniqueOrderId || i}`, {
        id: `deliv_${o.id || i}`,
        section: "delivered",
        productId: o.productId,
        name: o.productName || "Delivery Job",
        imageUrl: o.productImageUrl,
        price: Number(o.totalPrice || 0),
        amount: Number(o.deliveryPrice || o.deliveryFee || o.logisticsDeliveryPrice || 0),
        quantity: Number(o.quantity || 1),
        statusLabel: `Courier Order · ${o.status || "assigned"}`,
        badgeTone: "emerald",
        timestamp: toSafeIsoString(o.deliveredAt || o.updatedAt || o.createdAt),
        notes: [
          o.buyerName ? `Buyer: ${o.buyerName}` : null,
          o.sellerName ? `Seller: ${o.sellerName}` : null,
          `Fee: ₦${Number(o.deliveryPrice || o.deliveryFee || 0).toLocaleString()}`
        ]
          .filter(Boolean)
          .join(" · ")
      });
    });

    effectiveDeliveries.forEach((dlv, i) => {
      const roleNote =
        dlv.logisticsId === uid
          ? "Assigned Courier"
          : dlv.buyerId === uid
          ? "Buyer Shipment"
          : "Seller Dispatch";
      pushUnique(`dlv_job_${dlv.id || dlv.orderId || i}`, {
        id: `dlv_job_${dlv.id || i}`,
        section: "delivered",
        productId: dlv.productId || dlv.orderId,
        name: dlv.productName || `Dispatch #${dlv.uniqueOrderId || dlv.orderId || i}`,
        price: Number(dlv.deliveryPrice || 0),
        amount: Number(dlv.deliveryPrice || 0),
        statusLabel: `${roleNote} · ${dlv.status || "pending"}`,
        badgeTone: dlv.status === "declined" ? "red" : "emerald",
        timestamp: toSafeIsoString(dlv.updatedAt || dlv.createdAt),
        notes: [
          dlv.logisticsName ? `Partner: ${dlv.logisticsName}` : null,
          dlv.buyerAddress ? `To: ${dlv.buyerAddress}` : null
        ]
          .filter(Boolean)
          .join(" · ")
      });
    });

    // 4. Viewed Products from /product_history
    hydrated.productHistory.forEach((h, i) => {
      pushUnique(`ph_${h.productId || h.id || i}`, {
        id: `ph_${h.id || i}`,
        section: "viewed",
        productId: h.productId,
        name: h.productName || "Viewed Product",
        imageUrl: h.productImageUrl,
        price: Number(h.productPrice || 0),
        statusLabel: h.hiddenFromHistory ? "Viewed (Cleared from User History)" : "Viewed Product",
        badgeTone: "indigo",
        timestamp: toSafeIsoString(h.viewedAt || h.updatedAt || h.createdAt),
        notes: h.category ? `Category: ${h.category}` : undefined
      });
    });

    // 5. Wishlist Items from /wishlists + user.wishlistProductIds
    hydrated.wishlists.forEach((w, i) => {
      pushUnique(`wish_${w.productId || w.id || i}`, {
        id: `wish_${w.id || i}`,
        section: "wishlisted",
        productId: w.productId,
        name: w.productName || "Wishlist Product",
        imageUrl: w.productImageUrl,
        price: Number(w.productPrice || 0),
        statusLabel: "Saved in Wishlist",
        badgeTone: "pink",
        timestamp: toSafeIsoString(w.createdAt),
        notes: w.sellerName ? `Seller: ${w.sellerName}` : undefined
      });
    });

    const profileWishlistIds = Array.isArray(mergedUserProfile?.wishlistProductIds)
      ? mergedUserProfile.wishlistProductIds
      : [];
    profileWishlistIds.forEach((pid: string, idx: number) => {
      const catProd = productsById.get(pid);
      pushUnique(`wish_${pid}`, {
        id: `wish_prof_${pid}_${idx}`,
        section: "wishlisted",
        productId: pid,
        name: catProd?.name || `Saved Product (${pid.slice(0, 8)}...)`,
        imageUrl: catProd?.imageUrl || (Array.isArray(catProd?.imageUrls) ? catProd.imageUrls[0] : undefined),
        price: Number(catProd?.price || 0),
        statusLabel: "Active Wishlist ID",
        badgeTone: "pink",
        timestamp: toSafeIsoString(mergedUserProfile?.updatedAt || mergedUserProfile?.createdAt),
        notes: catProd?.sellerName ? `Seller: ${catProd.sellerName}` : undefined
      });
    });

    // 6. All user_interactions (views, wishlist, cart, order_placed, deleted, delivery)
    userIx.forEach((ix) => {
      if (ix.action === "cart_add" || ix.action === "cart_remove") {
        const wasOrdered =
          purchasedProductIds.has(ix.productId) ||
          purchasedProductNames.has(String(ix.productName || "").trim().toLowerCase());
        pushUnique(`ix_${ix.id}`, {
          id: `ix_${ix.id}`,
          section: "carted",
          productId: ix.productId,
          name: ix.productName || "Cart Item",
          imageUrl: ix.productImageUrl,
          price: Number(ix.productPrice || 0),
          quantity: ix.quantity || 1,
          statusLabel:
            ix.action === "cart_remove"
              ? "Removed from Cart"
              : wasOrdered
              ? "Added to Cart · Purchased"
              : "Added to Cart · Never Bought",
          badgeTone:
            ix.action === "cart_remove" ? "slate" : wasOrdered ? "emerald" : "amber",
          timestamp: toSafeIsoString(ix.timestamp),
          notes: ix.notes
        });
      } else if (ix.action === "view") {
        pushUnique(`ph_${ix.productId || ix.id}`, {
          id: `ix_${ix.id}`,
          section: "viewed",
          productId: ix.productId,
          name: ix.productName || "Viewed Item",
          imageUrl: ix.productImageUrl,
          price: Number(ix.productPrice || 0),
          statusLabel: "Viewed Product",
          badgeTone: "indigo",
          timestamp: toSafeIsoString(ix.timestamp),
          notes: ix.sellerName ? `Seller: ${ix.sellerName}` : undefined
        });
      } else if (ix.action === "wishlist_add") {
        pushUnique(`wish_${ix.productId || ix.id}`, {
          id: `ix_${ix.id}`,
          section: "wishlisted",
          productId: ix.productId,
          name: ix.productName || "Wishlisted Item",
          imageUrl: ix.productImageUrl,
          price: Number(ix.productPrice || 0),
          statusLabel: "Added to Wishlist",
          badgeTone: "pink",
          timestamp: toSafeIsoString(ix.timestamp),
          notes: ix.sellerName ? `Seller: ${ix.sellerName}` : undefined
        });
      } else if (ix.action === "product_deleted") {
        pushUnique(`ix_${ix.id}`, {
          id: `ix_${ix.id}`,
          section: "deleted",
          productId: ix.productId,
          name: ix.productName || "Deleted Product",
          imageUrl: ix.productImageUrl,
          price: Number(ix.productPrice || 0),
          statusLabel: "Deleted Listing",
          badgeTone: "red",
          timestamp: toSafeIsoString(ix.timestamp),
          notes: ix.notes
        });
      } else if (ix.action === "order_placed") {
        pushUnique(`ix_ord_${ix.orderId || ix.id}`, {
          id: `ix_ord_${ix.id}`,
          section: "ordered",
          productId: ix.productId,
          name: ix.productName || "Ordered Item",
          imageUrl: ix.productImageUrl,
          price: Number(ix.productPrice || 0),
          amount: Number(ix.amountPaid || ix.productPrice || 0),
          quantity: ix.quantity || 1,
          statusLabel: "Order Placed",
          badgeTone: "blue",
          timestamp: toSafeIsoString(ix.timestamp),
          notes: ix.notes
        });
      } else if (ix.action === "delivery") {
        pushUnique(`ix_deliv_${ix.id}`, {
          id: `ix_deliv_${ix.id}`,
          section: "delivered",
          productId: ix.productId,
          name: ix.productName || "Courier Action",
          imageUrl: ix.productImageUrl,
          price: Number(ix.productPrice || 0),
          amount: Number(ix.amountPaid || 0),
          statusLabel: ix.notes || "Courier Dispatch Activity",
          badgeTone: "emerald",
          timestamp: toSafeIsoString(ix.timestamp)
        });
      }
    });

    // 7. Archived Cart / Viewed / Wishlisted / Deleted Products (from deleted_user_archives)
    if (deletedArchive) {
      (Array.isArray(deletedArchive.cartInteractions) ? deletedArchive.cartInteractions : []).forEach(
        (c: any, idx: number) => {
          if (!c) return;
          const pName = String(c.productName || c.name || "Carted Item");
          const wasOrdered =
            (c.productId && purchasedProductIds.has(String(c.productId))) ||
            purchasedProductNames.has(pName.trim().toLowerCase());
          pushUnique(`arch_cart_${c.id || c.productId || idx}`, {
            id: `arch_cart_${c.id || idx}`,
            section: "carted",
            productId: c.productId,
            name: pName,
            imageUrl: c.productImageUrl,
            price: Number(c.productPrice || c.price || 0),
            quantity: Number(c.quantity || 1),
            statusLabel: wasOrdered
              ? "Added to Cart · Purchased (Archived)"
              : "Added to Cart · Never Bought (Archived)",
            badgeTone: wasOrdered ? "emerald" : "amber",
            timestamp: toSafeIsoString(c.timestamp || deletedArchive.deletedAt)
          });
        }
      );

      (Array.isArray(deletedArchive.viewedProducts) ? deletedArchive.viewedProducts : []).forEach(
        (v: any, idx: number) => {
          if (!v) return;
          pushUnique(`ph_${v.productId || idx}`, {
            id: `arch_view_${v.productId || idx}`,
            section: "viewed",
            productId: v.productId,
            name: v.productName || v.name || "Viewed Item",
            imageUrl: v.productImageUrl,
            price: Number(v.productPrice || v.price || 0),
            statusLabel: "Viewed Product (Archived)",
            badgeTone: "indigo",
            timestamp: toSafeIsoString(v.viewedAt || v.timestamp || deletedArchive.deletedAt)
          });
        }
      );

      (Array.isArray(deletedArchive.wishlistedProducts) ? deletedArchive.wishlistedProducts : []).forEach(
        (w: any, idx: number) => {
          if (!w) return;
          pushUnique(`wish_${w.productId || idx}`, {
            id: `arch_wish_${w.productId || idx}`,
            section: "wishlisted",
            productId: w.productId,
            name: w.productName || w.name || "Saved Item",
            imageUrl: w.productImageUrl,
            price: Number(w.productPrice || w.price || 0),
            statusLabel: "Wishlisted (Archived)",
            badgeTone: "pink",
            timestamp: toSafeIsoString(w.createdAt || w.timestamp || deletedArchive.deletedAt)
          });
        }
      );

      (Array.isArray(deletedArchive.deletedProducts) ? deletedArchive.deletedProducts : []).forEach(
        (dp: any, idx: number) => {
          if (!dp) return;
          pushUnique(`arch_delp_${dp.id || dp.productId || idx}`, {
            id: `arch_delp_${dp.id || dp.productId || idx}`,
            section: "deleted",
            productId: dp.productId || dp.id,
            name: dp.productName || dp.name || "Deleted Product",
            imageUrl: dp.productImageUrl || dp.imageUrl,
            price: Number(dp.productPrice || dp.price || 0),
            statusLabel:
              dp.deletedReason === "account_deleted"
                ? "Removed on Account Deletion"
                : "Deleted Product",
            badgeTone: "red",
            timestamp: toSafeIsoString(dp.timestamp || dp.deletedAt || deletedArchive.deletedAt)
          });
        }
      );
    }

    // 8. Soft-deleted products
    effectiveProducts
      .filter((p) => p.isDeleted)
      .forEach((p, idx) => {
        pushUnique(`soft_del_${p.id || idx}`, {
          id: `soft_del_${p.id || idx}`,
          section: "deleted",
          productId: p.id,
          name: p.name || "Deleted Listing",
          imageUrl: p.imageUrl,
          price: Number(p.price || 0),
          statusLabel: "Deleted Product",
          badgeTone: "red",
          timestamp: toSafeIsoString(p.deletedAt || p.updatedAt || p.createdAt)
        });
      });

    // 9. Trust, Reviews, Reports, Disputes, Payouts, Support, Chats, Blocked Contacts
    effectiveReviews.forEach((rv, i) => {
      pushUnique(`rev_${rv.id || i}`, {
        id: `rev_${rv.id || i}`,
        section: "trust",
        productId: rv.productId,
        name: `Product Review (${rv.rating || 5}★)`,
        statusLabel: "Submitted Review",
        badgeTone: "blue",
        timestamp: toSafeIsoString(rv.createdAt),
        notes: rv.comment
      });
    });

    effectiveReports.forEach((rp, i) => {
      pushUnique(`rep_${rp.id || i}`, {
        id: `rep_${rp.id || i}`,
        section: "trust",
        productId: rp.productId,
        name: `User Report (${rp._involvement || (rp.reporterId === uid ? "Filed by User" : "Against User")})`,
        statusLabel: rp.status || "Reported",
        badgeTone: "red",
        timestamp: toSafeIsoString(rp.createdAt),
        notes: rp.reason
      });
    });

    effectiveDisputes.forEach((ds, i) => {
      pushUnique(`disp_${ds.id || i}`, {
        id: `disp_${ds.id || i}`,
        section: "trust",
        productId: ds.orderId,
        name: `Order Dispute #${ds.orderId || ds.id}`,
        statusLabel: `Dispute · ${ds.status || "open"}`,
        badgeTone: "amber",
        timestamp: toSafeIsoString(ds.createdAt),
        notes: ds.reason || ds.description
      });
    });

    effectivePayouts.forEach((po, i) => {
      pushUnique(`pay_${po.id || i}`, {
        id: `pay_${po.id || i}`,
        section: "trust",
        name: `Payout Request (${po.payoutType || "seller"})`,
        amount: Number(po.amount || 0),
        statusLabel: `Payout · ${po.status || "pending"}`,
        badgeTone: po.status === "paid" || po.status === "approved" ? "emerald" : po.status === "rejected" ? "red" : "amber",
        timestamp: toSafeIsoString(po.createdAt),
        notes: po.bankDetails?.bankName
          ? `${po.bankDetails.bankName} · ${po.bankDetails.accountNumber}`
          : undefined
      });
    });

    effectiveTickets.forEach((tk, i) => {
      pushUnique(`tkt_${tk.id || i}`, {
        id: `tkt_${tk.id || i}`,
        section: "trust",
        name: tk.subject || "Support Ticket",
        statusLabel: `Ticket · ${tk.status || "open"}`,
        badgeTone: "indigo",
        timestamp: toSafeIsoString(tk.createdAt),
        notes: tk.message
      });
    });

    effectiveChats.forEach((ch, i) => {
      pushUnique(`chat_${ch.id || i}`, {
        id: `chat_${ch.id || i}`,
        section: "trust",
        name: ch.productName ? `Chat Thread · ${ch.productName}` : "Direct Chat Conversation",
        statusLabel: "Chat Thread",
        badgeTone: "slate",
        timestamp: toSafeIsoString(ch.updatedAt || ch.lastMessageAt || ch.createdAt),
        notes: ch.lastMessage || `${(ch.participants || []).length} participants`
      });
    });

    effectiveModLogs.forEach((ml, i) => {
      pushUnique(`mod_${ml.id || i}`, {
        id: `mod_${ml.id || i}`,
        section: "trust",
        name: "Blocked Off-Platform Contact Attempt",
        statusLabel: ml.reason || "Contact Moderated",
        badgeTone: "red",
        timestamp: toSafeIsoString(ml.createdAt),
        notes: ml.contentSnippet
      });
    });

    return list.sort((a, b) => toSafeTimeMs(b.timestamp) - toSafeTimeMs(a.timestamp));
  }, [
    uid,
    buyerOrders,
    sellerOrders,
    deliveryOrders,
    effectiveDeliveries,
    effectiveProducts,
    hydrated.productHistory,
    hydrated.wishlists,
    mergedUserProfile,
    productsById,
    userIx,
    deletedArchive,
    effectiveReviews,
    effectiveReports,
    effectiveDisputes,
    effectivePayouts,
    effectiveTickets,
    effectiveChats,
    effectiveModLogs
  ]);

  const counts = React.useMemo(() => {
    return {
      all: activityItems.length,
      viewed: activityItems.filter((a) => a.section === "viewed").length,
      wishlisted: activityItems.filter((a) => a.section === "wishlisted").length,
      carted: activityItems.filter((a) => a.section === "carted").length,
      ordered: activityItems.filter((a) => a.section === "ordered").length,
      sold: activityItems.filter((a) => a.section === "sold").length,
      delivered: activityItems.filter((a) => a.section === "delivered").length,
      deleted: activityItems.filter((a) => a.section === "deleted").length,
      trust: activityItems.filter((a) => a.section === "trust").length
    };
  }, [activityItems]);

  if (!isOpen || !user) return null;

  const activeUser: any = mergedUserProfile || user;
  const userUniqueCode = getUserTagCode(activeUser);
  const userTag = formatUserTag(activeUser);
  const isPrimaryAdmin = isAdminEmailAddress(activeUser.email);
  const isArchivedDeleted = Boolean(user.isDeleted || deletedArchive);

  const suspendedUntilMs = toSafeTimeMs(user.suspendedUntil);
  const hibernatedUntilMs = toSafeTimeMs(user.hibernatedUntil);
  const isSuspendedActive = Boolean(
    user.isSuspended && (!suspendedUntilMs || suspendedUntilMs > Date.now())
  );
  const isBanned = Boolean(
    isSuspendedActive && (user.banType === "permanent" || !user.suspendedUntil)
  );
  const isTempSuspended = Boolean(
    isSuspendedActive && user.suspendedUntil && user.banType !== "permanent"
  );
  const isHibernated = Boolean(
    user.isHibernated || hibernatedUntilMs > Date.now()
  );
  const isVerified = Boolean(
    localVerifiedOverride !== null
      ? localVerifiedOverride
      : user.isVerified ?? effectiveLogisticsCompany?.isVerified
  );
  const suspensionExpiry = formatSafeDateTime(user.suspendedUntil);

  const totalSpend = Math.max(
    buyerOrders.reduce((sum, o) => sum + Number(o.totalPrice || 0), 0),
    Number(deletedArchive?.totalPaid || 0)
  );
  const totalSellerRevenue = Math.max(
    sellerOrders.reduce(
      (sum, o) => sum + Number(o.sellerEarnings || o.totalPrice || 0),
      0
    ),
    Number(deletedArchive?.totalSellerRevenue || 0)
  );
  const totalDeliveryEarnings = Math.max(
    deliveryOrders.reduce(
      (sum, o) => sum + Number(o.deliveryPrice || o.deliveryFee || o.logisticsDeliveryPrice || 0),
      0
    ),
    effectiveDeliveries
      .filter((d) => d.logisticsId === uid && d.status !== "declined")
      .reduce((sum, d) => sum + Number(d.deliveryPrice || 0), 0)
  );

  const filteredActivity = activityItems.filter((a) => {
    if (activeSection !== "all" && a.section !== activeSection) return false;
    if (!activitySearch.trim()) return true;
    const q = activitySearch.toLowerCase().trim();
    return (
      a.name.toLowerCase().includes(q) ||
      a.statusLabel.toLowerCase().includes(q) ||
      (a.notes || "").toLowerCase().includes(q) ||
      (a.productId || "").toLowerCase().includes(q)
    );
  });

  const notifyActionDone = (text: string) => {
    setLocalNotice({ type: "success", text });
    if (onModerationSuccess) onModerationSuccess(text);
  };

  // Live Toggle: Ban / Unban
  const handleToggleBan = async () => {
    if (isPrimaryAdmin) {
      setLocalNotice({ type: "error", text: "Executive administrator account is protected." });
      return;
    }
    setBusyAction("ban");
    setLocalNotice(null);
    try {
      const nowIso = new Date().toISOString();
      const userRef = doc(db, "users", uid);
      if (isBanned) {
        await updateDoc(userRef, {
          isSuspended: false,
          isHibernated: false,
          oneDollarSuspended: false,
          suspendedUntil: deleteField(),
          suspensionReason: deleteField(),
          banType: deleteField(),
          hibernatedUntil: deleteField(),
          chatSuspendedUntil: deleteField(),
          productSuspendedUntil: deleteField(),
          updatedAt: nowIso
        });
        await addDoc(collection(db, "notifications"), {
          userId: uid,
          title: "Account Unbanned",
          message: "Your Shopiversity account restriction has been lifted by administration.",
          type: "moderation",
          isRead: false,
          createdAt: nowIso
        }).catch(() => {});
        await sendModerationEmail({
          targetEmail: activeUser.email,
          targetName: activeUser.displayName,
          action: "unban",
          reason: moderationReason.trim() || "Account restored to active standing.",
          userCode: userUniqueCode
        });
        notifyActionDone(`${userTag} unbanned and notified via email.`);
      } else {
        const reasonText = moderationReason.trim() || "Permanent restriction by administration.";
        await updateDoc(userRef, {
          isSuspended: true,
          banType: "permanent",
          suspendedUntil: deleteField(),
          suspensionReason: reasonText,
          bannedAt: nowIso,
          bannedBy: auth.currentUser?.email || "Admin",
          updatedAt: nowIso
        });
        await addDoc(collection(db, "notifications"), {
          userId: uid,
          title: "Account Permanently Banned",
          message: `Your Shopiversity account has been permanently restricted. Reason: ${reasonText}`,
          type: "moderation",
          isRead: false,
          createdAt: nowIso
        }).catch(() => {});
        await sendModerationEmail({
          targetEmail: activeUser.email,
          targetName: activeUser.displayName,
          action: "ban",
          reason: reasonText,
          durationLabel: "Permanent",
          userCode: userUniqueCode
        });
        notifyActionDone(`${userTag} permanently banned and notified via email.`);
      }
    } catch (err: any) {
      setLocalNotice({ type: "error", text: err?.message || "Failed to update ban status." });
    } finally {
      setBusyAction(null);
    }
  };

  // Live Quick Unsuspend
  const handleQuickUnsuspend = async () => {
    setBusyAction("unsuspend");
    setLocalNotice(null);
    try {
      const nowIso = new Date().toISOString();
      await updateDoc(doc(db, "users", uid), {
        isSuspended: false,
        oneDollarSuspended: false,
        suspendedUntil: deleteField(),
        suspensionReason: deleteField(),
        banType: deleteField(),
        chatSuspendedUntil: deleteField(),
        productSuspendedUntil: deleteField(),
        updatedAt: nowIso
      });
      await addDoc(collection(db, "notifications"), {
        userId: uid,
        title: "Suspension Lifted",
        message: "Your temporary suspension has been lifted by administration.",
        type: "moderation",
        isRead: false,
        createdAt: nowIso
      }).catch(() => {});
      await sendModerationEmail({
        targetEmail: activeUser.email,
        targetName: activeUser.displayName,
        action: "unsuspend",
        reason: moderationReason.trim() || "Temporary suspension lifted.",
        userCode: userUniqueCode
      });
      notifyActionDone(`${userTag} unsuspended and notified via email.`);
    } catch (err: any) {
      setLocalNotice({ type: "error", text: err?.message || "Failed to unsuspend account." });
    } finally {
      setBusyAction(null);
    }
  };

  // Live Toggle: Hibernate / Wake
  const handleToggleHibernate = async () => {
    if (isPrimaryAdmin) {
      setLocalNotice({ type: "error", text: "Executive administrator account is protected." });
      return;
    }
    setBusyAction("hibernate");
    setLocalNotice(null);
    try {
      const nowIso = new Date().toISOString();
      const userRef = doc(db, "users", uid);
      if (isHibernated) {
        await updateDoc(userRef, {
          isHibernated: false,
          hibernatedAt: deleteField(),
          hibernatedUntil: deleteField(),
          updatedAt: nowIso
        });
        await addDoc(collection(db, "notifications"), {
          userId: uid,
          title: "Account Awakened",
          message: "Your account has been awakened from hibernation and is now active.",
          type: "moderation",
          isRead: false,
          createdAt: nowIso
        }).catch(() => {});
        await sendModerationEmail({
          targetEmail: activeUser.email,
          targetName: activeUser.displayName,
          action: "unhibernate",
          reason: moderationReason.trim() || "Account awakened from hibernation.",
          userCode: userUniqueCode
        });
        notifyActionDone(`${userTag} woken from hibernation and notified via email.`);
      } else {
        const reasonText = moderationReason.trim() || "Account placed in temporary hibernation.";
        await updateDoc(userRef, {
          isHibernated: true,
          hibernatedAt: nowIso,
          hibernatedUntil: deleteField(),
          updatedAt: nowIso
        });
        await addDoc(collection(db, "notifications"), {
          userId: uid,
          title: "Account Hibernated",
          message: `Your account has been placed into temporary hibernation. ${reasonText}`,
          type: "moderation",
          isRead: false,
          createdAt: nowIso
        }).catch(() => {});
        await sendModerationEmail({
          targetEmail: activeUser.email,
          targetName: activeUser.displayName,
          action: "hibernate",
          reason: reasonText,
          userCode: userUniqueCode
        });
        notifyActionDone(`${userTag} placed in hibernation and notified via email.`);
      }
    } catch (err: any) {
      setLocalNotice({ type: "error", text: err?.message || "Failed to update hibernation." });
    } finally {
      setBusyAction(null);
    }
  };

  // Live Toggle: Verify / Revoke Verify
  const handleToggleVerifyWithEmail = async () => {
    setBusyAction("verify");
    setLocalNotice(null);
    try {
      const nextVerified = !isVerified;
      await onToggleVerification(uid, isVerified);
      setLocalVerifiedOverride(nextVerified);
      setRefreshNonce((n) => n + 1);
      await sendModerationEmail({
        targetEmail: activeUser.email,
        targetName: activeUser.displayName,
        action: nextVerified ? "verify" : "unverify",
        reason:
          moderationReason.trim() ||
          (nextVerified
            ? "Your profile identity verification was approved."
            : "Your profile verification badge was revoked pending review."),
        userCode: userUniqueCode
      });
      notifyActionDone(
        `${userTag} ${nextVerified ? "verified" : "verification revoked"} and notified via email.`
      );
    } catch (err: any) {
      setLocalNotice({ type: "error", text: err?.message || "Verification toggle failed." });
    } finally {
      setBusyAction(null);
    }
  };

  // Delete Account (with inline 2-step confirmation)
  const handleConfirmDeleteAccount = async () => {
    if (isPrimaryAdmin) {
      setLocalNotice({ type: "error", text: "Executive administrator account cannot be deleted." });
      return;
    }
    setBusyAction("delete");
    setLocalNotice(null);
    try {
      const res = await cascadeDeleteUserAccount(uid, undefined, {
        skipOrderGuards: true,
        skipAuthDelete: true,
        skipEmail: true
      });
      if (!res.success) {
        throw new Error(res.error || "Failed to delete account.");
      }
      await sendModerationEmail({
        targetEmail: activeUser.email,
        targetName: activeUser.displayName,
        action: "delete",
        reason: moderationReason.trim() || "Account removed and archived by administration.",
        userCode: userUniqueCode
      });
      setConfirmDeleteStep(false);
      setRefreshNonce((n) => n + 1);
      notifyActionDone(
        `${userTag} deleted and preserved in Deleted Archives. Confirmation email sent.`
      );
    } catch (err: any) {
      setLocalNotice({ type: "error", text: err?.message || "Delete failed." });
    } finally {
      setBusyAction(null);
    }
  };

  // Restore Archived Deleted Account
  const handleRestoreArchivedAccount = async () => {
    setBusyAction("restore");
    setLocalNotice(null);
    try {
      const nowIso = new Date().toISOString();
      const baseProfile = deletedArchive?.profile || user;
      await setDoc(
        doc(db, "users", uid),
        {
          ...baseProfile,
          uid,
          uniqueCode: userUniqueCode,
          isDeleted: false,
          isSuspended: false,
          isHibernated: false,
          restoredAt: nowIso,
          updatedAt: nowIso,
          deletedAt: deleteField(),
          deletedBy: deleteField(),
          banType: deleteField(),
          suspendedUntil: deleteField(),
          suspensionReason: deleteField(),
          hibernatedUntil: deleteField()
        },
        { merge: true }
      );
      if (deletedArchive) {
        await updateDoc(doc(db, "deleted_user_archives", uid), {
          restoredAt: nowIso
        }).catch(() => {});
      }
      await sendModerationEmail({
        targetEmail: activeUser.email,
        targetName: activeUser.displayName,
        action: "restore",
        reason: moderationReason.trim() || "Your deleted account profile was restored by administration.",
        userCode: userUniqueCode
      });
      setRefreshNonce((n) => n + 1);
      notifyActionDone(`${userTag} restored to active users and notified via email.`);
    } catch (err: any) {
      setLocalNotice({ type: "error", text: err?.message || "Restore failed." });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(userUniqueCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const badgeToneClasses: Record<UnifiedActivityItem["badgeTone"], string> = {
    amber: "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border-amber-200 dark:border-amber-800",
    emerald: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
    blue: "bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300 border-blue-200 dark:border-blue-800",
    red: "bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300 border-red-200 dark:border-red-800",
    indigo: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800",
    pink: "bg-pink-100 text-pink-800 dark:bg-pink-950/50 dark:text-pink-300 border-pink-200 dark:border-pink-800",
    slate: "bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300 border-slate-200 dark:border-zinc-700"
  };

  const renderField = (label: string, value: unknown) => {
    const display =
      value === null || value === undefined || value === ""
        ? "Not provided"
        : typeof value === "boolean"
        ? value ? "Yes" : "No"
        : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
    const isEmpty = display === "Not provided";
    return (
      <div className="flex flex-col gap-0.5 py-2 border-b border-slate-100 dark:border-zinc-800/80 last:border-b-0">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
          {label}
        </span>
        <span
          className={cn(
            "text-xs font-semibold break-words",
            isEmpty ? "text-slate-400 dark:text-zinc-500 italic font-normal" : "text-slate-900 dark:text-white"
          )}
        >
          {display}
        </span>
      </div>
    );
  };

  const publicContact = activeUser.publicContact || activeUser.storefrontSettings?.publicContact || {};
  const excludedRawKeys = new Set([
    "wishlistProductIds",
    "bankDetails",
    "storefrontSettings",
    "publicContact"
  ]);
  const extraRawFields = Object.entries(activeUser).filter(
    ([k, v]) => !excludedRawKeys.has(k) && v !== undefined && v !== null && v !== ""
  );

  const fmtVal = (v: unknown) =>
    v === null || v === undefined || v === ""
      ? "Not provided"
      : typeof v === "boolean"
      ? v ? "Yes" : "No"
      : typeof v === "object"
      ? JSON.stringify(v)
      : String(v);

  const buildDossierExportPayload = (): UserDossierExportPayload => {
    const roleLabel =
      activeUser.state === "Logistics Partner" || activeUser.role === "logistics"
        ? "Logistics Courier"
        : String(activeUser.role || "Buyer");
    const standingLabel = isArchivedDeleted
      ? "Archived Deleted Account"
      : isBanned
      ? "Permanently Banned"
      : isTempSuspended
      ? `Suspended until ${suspensionExpiry}`
      : isHibernated
      ? "Hibernated"
      : "Active Standing";

    const profileFields = [
      { category: "Identity", field: "Full Display Name", value: fmtVal(activeUser.displayName) },
      { category: "Identity", field: "Username", value: fmtVal(activeUser.username ? `@${activeUser.username}` : null) },
      { category: "Identity", field: "Email", value: fmtVal(activeUser.email) },
      { category: "Identity", field: "User ID Tag", value: userUniqueCode },
      { category: "Identity", field: "Firebase UID", value: uid },
      { category: "Identity", field: "Primary Role", value: fmtVal(activeUser.role) },
      { category: "Identity", field: "Active Role", value: fmtVal(activeUser.activeRole) },
      { category: "Identity", field: "Gender", value: fmtVal(activeUser.gender) },
      { category: "Identity", field: "Verified Status", value: isVerified ? "Verified" : "Unverified" },
      { category: "Identity", field: "Referral Code", value: fmtVal(activeUser.referralCode) },
      { category: "Identity", field: "Referred By", value: fmtVal(activeUser.referredBy) },
      { category: "Identity", field: "Created At", value: fmtVal(formatSafeDateTime(activeUser.createdAt)) },
      { category: "Identity", field: "Last Updated", value: fmtVal(formatSafeDateTime(activeUser.updatedAt)) },
      ...(isArchivedDeleted
        ? [{ category: "Identity", field: "Deleted At", value: fmtVal(formatSafeDateTime(deletedArchive?.deletedAt || activeUser.deletedAt)) }]
        : []),
      { category: "Contact & Campus", field: "Primary Phone", value: fmtVal(activeUser.phoneNumber || activeUser.phone) },
      { category: "Contact & Campus", field: "Business Phone", value: fmtVal(activeUser.businessPhoneNumber) },
      { category: "Contact & Campus", field: "Business / Store Name", value: fmtVal(activeUser.businessName || activeUser.storefrontSettings?.businessName) },
      { category: "Contact & Campus", field: "Seller Type", value: fmtVal(activeUser.sellerType) },
      { category: "Contact & Campus", field: "Institution / School", value: fmtVal(activeUser.schoolName || activeUser.school) },
      { category: "Contact & Campus", field: "School Type", value: fmtVal(activeUser.schoolType) },
      { category: "Contact & Campus", field: "Campus", value: fmtVal(activeUser.campus) },
      { category: "Contact & Campus", field: "State", value: fmtVal(activeUser.state) },
      { category: "Contact & Campus", field: "City", value: fmtVal(activeUser.city) },
      { category: "Contact & Campus", field: "Country", value: fmtVal(activeUser.country || "Nigeria") },
      { category: "Contact & Campus", field: "Delivery Address", value: fmtVal(activeUser.deliveryAddress) },
      { category: "Contact & Campus", field: "Delivery Locations", value: fmtVal(activeUser.deliveryLocations || activeUser.location) },
      { category: "Contact & Campus", field: "Bio / Description", value: fmtVal(activeUser.description || activeUser.storefrontSettings?.businessBio) },
      {
        category: "Contact & Campus",
        field: "Public Contacts",
        value: fmtVal(
          [
            publicContact.whatsapp ? `WA: ${publicContact.whatsapp}` : null,
            publicContact.instagram ? `IG: ${publicContact.instagram}` : null,
            publicContact.twitter ? `X: ${publicContact.twitter}` : null,
            publicContact.tiktok ? `TT: ${publicContact.tiktok}` : null,
            publicContact.facebook ? `FB: ${publicContact.facebook}` : null,
            publicContact.website ? `Web: ${publicContact.website}` : null
          ]
            .filter(Boolean)
            .join(" | ")
        )
      },
      { category: "Banking & Verification", field: "Bank Name", value: fmtVal(activeUser.bankDetails?.bankName || effectiveLogisticsCompany?.bankDetails?.bankName) },
      { category: "Banking & Verification", field: "Account Number", value: fmtVal(activeUser.bankDetails?.accountNumber || effectiveLogisticsCompany?.bankDetails?.accountNumber) },
      { category: "Banking & Verification", field: "Account Name", value: fmtVal(activeUser.bankDetails?.accountName || effectiveLogisticsCompany?.bankDetails?.accountName) },
      { category: "Banking & Verification", field: "Paystack Connected", value: fmtVal(activeUser.paystackConnected) },
      { category: "Banking & Verification", field: "Paystack Subaccount", value: fmtVal(activeUser.subaccountCode || activeUser.bankDetails?.subaccountCode) },
      { category: "Banking & Verification", field: "Paystack Recipient", value: fmtVal(activeUser.recipientCode || activeUser.bankDetails?.recipientCode) },
      { category: "Banking & Verification", field: "ID Type", value: fmtVal(activeUser.idType) },
      { category: "Banking & Verification", field: "ID Number", value: fmtVal(activeUser.idNumber) },
      { category: "Banking & Verification", field: "Verification Method", value: fmtVal(activeUser.verificationMethod) },
      {
        category: "Banking & Verification",
        field: "Profile Photo",
        value: activeUser.photoURL ? "Embedded visually inside dossier" : "Not uploaded"
      },
      {
        category: "Banking & Verification",
        field: "ID Photo Document",
        value: activeUser.verificationIdUrl ? "Embedded visually inside dossier" : "Not submitted"
      },
      {
        category: "Banking & Verification",
        field: "Face Verification Capture",
        value: activeUser.faceVerificationUrl ? "Embedded visually inside dossier" : "Not submitted"
      },
      ...(effectiveLogisticsCompany
        ? [
            { category: "Logistics Company", field: "Courier Company", value: fmtVal(effectiveLogisticsCompany.companyName) },
            { category: "Logistics Company", field: "RC Number", value: fmtVal(effectiveLogisticsCompany.rcNumber) },
            { category: "Logistics Company", field: "Office Address", value: fmtVal(effectiveLogisticsCompany.officeAddress) },
            {
              category: "Logistics Company",
              field: "Covered Campuses",
              value: fmtVal(
                Array.isArray(effectiveLogisticsCompany.coveredCampuses)
                  ? effectiveLogisticsCompany.coveredCampuses.join(", ")
                  : effectiveLogisticsCompany.coveredCampuses
              )
            },
            { category: "Logistics Company", field: "Base Delivery Price", value: `₦${Number(effectiveLogisticsCompany.baseDeliveryPrice || 0).toLocaleString()}` }
          ]
        : [])
    ];

    const mediaImages: DossierMediaImage[] = [];
    if (activeUser.photoURL && !String(activeUser.photoURL).includes("ui-avatars.com")) {
      mediaImages.push({
        label: "User Profile Photo",
        category: "Account Avatar",
        url: String(activeUser.photoURL)
      });
    }
    if (activeUser.verificationIdUrl) {
      mediaImages.push({
        label: activeUser.idType ? `ID Document (${activeUser.idType})` : "Submitted Identity Document",
        category: "Identity Verification",
        url: String(activeUser.verificationIdUrl)
      });
    }
    if (activeUser.faceVerificationUrl) {
      mediaImages.push({
        label: "Live Biometric Face Capture",
        category: "Face Verification",
        url: String(activeUser.faceVerificationUrl)
      });
    }
    if (effectiveLogisticsCompany?.logoUrl || effectiveLogisticsCompany?.imageUrl) {
      mediaImages.push({
        label: "Courier Company Logo",
        category: "Logistics Partner Media",
        url: String(effectiveLogisticsCompany.logoUrl || effectiveLogisticsCompany.imageUrl)
      });
    }

    return {
      uid,
      userCode: userUniqueCode,
      userTag,
      displayName: activeUser.displayName || "User",
      email: activeUser.email || "",
      roleLabel,
      standingLabel,
      isArchivedDeleted,
      joinedAt: formatSafeDateTime(activeUser.createdAt) || "Unknown",
      deletedAt: isArchivedDeleted ? formatSafeDateTime(deletedArchive?.deletedAt || activeUser.deletedAt) : null,
      lawEnforcementNotice:
        "All active and deleted user profiles and interactions are preserved for criminal/fraud investigation and will NEVER be released to unauthorized individuals—only upon verified legal request from the Nigeria Police Force, EFCC, or court order.",
      kpis: [
        { label: "Total Buyer Spend", value: `₦${totalSpend.toLocaleString()}`, note: `${buyerOrders.length} orders` },
        { label: "Total Seller Revenue", value: `₦${totalSellerRevenue.toLocaleString()}`, note: `${effectiveProducts.length} listings, ${sellerOrders.length} sold` },
        { label: "Courier Earnings", value: `₦${totalDeliveryEarnings.toLocaleString()}`, note: `${counts.delivered} dispatch logs` },
        { label: "Products Viewed", value: String(counts.viewed), note: "Browse footprint" },
        { label: "Wishlist Saved", value: String(counts.wishlisted), note: "Saved items" },
        { label: "Cart / Deleted / Trust", value: `${counts.carted} / ${counts.deleted} / ${counts.trust}`, note: "Combined audit counts" }
      ],
      spotlights: [
        ...(highestBought ? [{ label: "Highest Bought Product", value: `${highestBought.name} (${highestBought.qty} units, ₦${highestBought.total.toLocaleString()})` }] : []),
        ...(highestSold ? [{ label: "Highest Sold Product", value: `${highestSold.name} (${highestSold.qty} sold, ₦${highestSold.total.toLocaleString()})` }] : []),
        ...(highestDelivered ? [{ label: "Top Delivered Product", value: `${highestDelivered.name} (${highestDelivered.qty} units, ₦${highestDelivered.total.toLocaleString()} fees)` }] : [])
      ],
      profileFields,
      activities: activityItems.map((a) => ({
        section: a.section,
        title: a.name,
        status: a.statusLabel,
        priceNgn: Number(a.price || 0),
        amountNgn: Number(a.amount || 0),
        quantity: a.quantity ? String(a.quantity) : "-",
        timestamp: formatSafeDateTime(a.timestamp) || formatSafeDate(a.timestamp),
        notes: a.notes || "",
        productId: a.productId
      })),
      mediaImages
    };
  };

  const handleExportDossier = async (format: "pdf" | "word" | "excel") => {
    setBusyAction(`export_${format}`);
    setLocalNotice(null);
    try {
      const payload = buildDossierExportPayload();
      if (format === "pdf") {
        await exportUserDossierAsPdf(payload);
      } else if (format === "word") {
        await exportUserDossierAsWord(payload);
      } else {
        await exportUserDossierAsExcel(payload);
      }
      setLocalNotice({
        type: "success",
        text: `User dossier downloaded as non-editable ${format.toUpperCase()} with embedded photos.`
      });
    } catch (err: any) {
      setLocalNotice({
        type: "error",
        text: err?.message || `Failed to export ${format.toUpperCase()} dossier.`
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8 space-y-6">
      {/* Full-Page Top Navigation Bar */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 text-xs font-bold transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Admin Dashboard
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 text-[11px] font-bold">
            <Scale className="w-3.5 h-3.5 text-orange-600" />
            Confidential Compliance Dossier
          </span>
          <button
            type="button"
            onClick={() => setRefreshNonce((n) => n + 1)}
            disabled={hydrating}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-50 text-xs font-bold text-slate-700 dark:text-zinc-200 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", hydrating && "animate-spin")} />
            {hydrating ? "Syncing..." : "Refresh"}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleExportDossier("pdf")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            PDF
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleExportDossier("word")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <FileText className="w-3.5 h-3.5" />
            Word
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleExportDossier("excel")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-50 text-xs font-bold text-slate-700 dark:text-zinc-200 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
        </div>
      </div>

      {/* Hero Header */}
      <div className="bg-slate-900 dark:bg-zinc-950 border border-slate-800 rounded-2xl p-5 sm:p-7 text-white shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5">
          <div className="relative shrink-0 w-20 h-20 sm:w-24 sm:h-24">
            <img
              src={resolveSafeImageSrc(activeUser.photoURL, buildAvatarFallbackSvg(activeUser.displayName || "User", "#ea580c"))}
              alt=""
              className="w-full h-full object-cover rounded-2xl border-2 border-white/20"
              onError={(e) => handleSafeImageError(e, { avatarName: activeUser.displayName || "User" })}
              referrerPolicy="no-referrer"
            />
            {isVerified && (
              <div className="absolute -bottom-1.5 -right-1.5 p-1.5 bg-blue-500 rounded-full text-white shadow-lg">
                <Check className="w-3.5 h-3.5" />
              </div>
            )}
          </div>

          <div className="space-y-2 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-3xl font-black tracking-tight text-white truncate">
                {activeUser.displayName || "Anonymous User"}
              </h1>
              {activeUser.businessName && (
                <span className="px-2.5 py-0.5 rounded-md bg-white/10 text-orange-300 text-xs font-bold">
                  {activeUser.businessName}
                </span>
              )}
              <span
                className={cn(
                  "px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider",
                  activeUser.role === "seller"
                    ? "bg-amber-400 text-amber-950"
                    : activeUser.role === "both"
                    ? "bg-orange-400 text-orange-950"
                    : activeUser.role === "admin"
                    ? "bg-purple-400 text-purple-950"
                    : activeUser.state === "Logistics Partner" || activeUser.role === "logistics"
                    ? "bg-emerald-400 text-emerald-950"
                    : "bg-blue-400 text-blue-950"
                )}
              >
                {activeUser.state === "Logistics Partner" || activeUser.role === "logistics"
                  ? "Logistics Courier"
                  : activeUser.role || "Buyer"}
              </span>
              {isArchivedDeleted && (
                <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-red-600 text-white">
                  Deleted Archive Preserved
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
              <span className="flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                {activeUser.email || "No email"}
              </span>
              {activeUser.username && (
                <span className="text-slate-400">@{activeUser.username}</span>
              )}
              {(activeUser.phoneNumber || activeUser.phone) && (
                <span className="flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  {activeUser.phoneNumber || activeUser.phone}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <div className="inline-flex items-center gap-1.5 bg-white/10 px-2.5 py-1 rounded-lg border border-white/15">
                <span className="font-mono text-xs font-bold tracking-wider text-amber-300">
                  {userUniqueCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="p-0.5 hover:bg-white/20 rounded text-slate-300 hover:text-white cursor-pointer"
                  title="Copy User ID Code"
                >
                  {copiedCode ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              <span className="text-[11px] font-mono text-slate-400 break-all">
                UID: {uid}
              </span>
              <span className="text-[11px] text-slate-400">
                · Joined: {formatSafeDateTime(activeUser.createdAt) || "Unknown"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Law Enforcement & Non-Disclosure Compliance Notice */}
      <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 rounded-2xl p-4 flex items-start gap-3">
        <Scale className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1 text-xs text-amber-950 dark:text-amber-100 leading-relaxed">
          <p className="font-black uppercase tracking-wider text-[11px] text-amber-800 dark:text-amber-300">
            Criminal Activity Review &amp; Law Enforcement Disclosure Guard
          </p>
          <p>
            Every user profile, registration document, and interaction log (including deleted accounts) is permanently archived in Admin to protect the community and investigate suspected criminal or fraudulent activity. User dossier records are <strong>strictly confidential</strong> and must <strong>never</strong> be disclosed to private individuals or third-party requesters unless they present verified official authorization from the <strong>Nigeria Police Force</strong>, the <strong>Economic and Financial Crimes Commission (EFCC)</strong>, or an enforceable court order—preventing unauthorized requests from causing harm to any user or party.
          </p>
        </div>
      </div>

      {/* Reactive Moderation Control Bar */}
      <div ref={moderationSectionRef} className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {isArchivedDeleted ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-xs font-bold">
                <Trash2 className="w-3.5 h-3.5" />
                Archived Deleted Account
              </span>
            ) : isBanned ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-xs font-bold">
                <Ban className="w-3.5 h-3.5" />
                Permanently Banned
              </span>
            ) : isTempSuspended ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-bold">
                <Clock className="w-3.5 h-3.5" />
                Suspended until {suspensionExpiry}
              </span>
            ) : isHibernated ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold">
                <Moon className="w-3.5 h-3.5" />
                Hibernated
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                <CheckCircle className="w-3.5 h-3.5" />
                Active Standing
              </span>
            )}

            {isVerified && (
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-xs font-bold">
                <ShieldCheck className="w-3.5 h-3.5" />
                Verified Identity
              </span>
            )}
            {Number(activeUser.reportCount || 0) > 0 && (
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs font-bold">
                <AlertTriangle className="w-3.5 h-3.5" />
                {activeUser.reportCount} Reports ({activeUser.strikeCount || 0} Strikes)
              </span>
            )}
          </div>

          {isPrimaryAdmin && (
            <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
              Protected Executive Account
            </span>
          )}
        </div>

        {!isArchivedDeleted && !isPrimaryAdmin && (
          <div className="space-y-2.5">
            <input
              type="text"
              value={moderationReason}
              onChange={(e) => setModerationReason(e.target.value)}
              placeholder="Optional reason / note included in user notification email..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleToggleVerifyWithEmail}
                className={cn(
                  "px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer disabled:opacity-50",
                  isVerified
                    ? "border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-100"
                    : "border-blue-600 bg-blue-600 hover:bg-blue-700 text-white"
                )}
              >
                {busyAction === "verify" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                {isVerified ? "Revoke Verification" : "Verify Account"}
              </button>

              {isTempSuspended ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleQuickUnsuspend}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {busyAction === "unsuspend" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5" />
                  )}
                  Unsuspend
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => onOpenSuspendModal(user)}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Suspend / Timeframe
                </button>
              )}

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleToggleBan}
                className={cn(
                  "px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50",
                  isBanned
                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                    : "bg-red-600 hover:bg-red-700 text-white"
                )}
              >
                {busyAction === "ban" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isBanned ? (
                  <RotateCcw className="w-3.5 h-3.5" />
                ) : (
                  <Ban className="w-3.5 h-3.5" />
                )}
                {isBanned ? "Unban Account" : "Ban Account"}
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleToggleHibernate}
                className={cn(
                  "px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer disabled:opacity-50",
                  isHibernated
                    ? "bg-indigo-600 hover:bg-indigo-700 border-indigo-600 text-white"
                    : "bg-white dark:bg-zinc-900 border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/30"
                )}
              >
                {busyAction === "hibernate" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isHibernated ? (
                  <Sun className="w-3.5 h-3.5" />
                ) : (
                  <Moon className="w-3.5 h-3.5" />
                )}
                {isHibernated ? "Wake Account" : "Hibernate"}
              </button>

              {!confirmDeleteStep ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmDeleteStep(true)}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 hover:bg-red-100 flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Account
                </button>
              ) : (
                <div className="flex items-center gap-1.5 bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 px-3 py-1.5 rounded-xl">
                  <span className="text-[11px] font-bold text-red-700 dark:text-red-300">
                    Archive &amp; Delete?
                  </span>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handleConfirmDeleteAccount}
                    className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer"
                  >
                    {busyAction === "delete" ? "Deleting..." : "Confirm"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteStep(false)}
                    className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 text-[11px] font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {isArchivedDeleted && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-slate-600 dark:text-zinc-400">
              Account deleted on{" "}
              <strong className="text-slate-900 dark:text-white">
                {formatSafeDateTime(deletedArchive?.deletedAt || user.deletedAt) || "Unknown date"}
              </strong>
              {deletedArchive?.deletedBy ? ` (By: ${deletedArchive.deletedBy})` : ""}. All submitted details and actions remain preserved in this dossier.
            </p>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleRestoreArchivedAccount}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {busyAction === "restore" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ArchiveRestore className="w-3.5 h-3.5" />
              )}
              Restore Archived Account
            </button>
          </div>
        )}

        {localNotice && (
          <div
            className={cn(
              "px-3.5 py-2.5 rounded-xl text-xs font-semibold border",
              localNotice.type === "success"
                ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800"
                : "bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800"
            )}
          >
            {localNotice.text}
          </div>
        )}
      </div>

      {/* Financial & Activity KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            Buyer Spend
          </span>
          <p className="text-lg font-black text-slate-900 dark:text-white tabular-nums mt-1">
            ₦{totalSpend.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
            {buyerOrders.length} order{buyerOrders.length === 1 ? "" : "s"}
          </p>
        </div>

        <div className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            Seller Revenue
          </span>
          <p className="text-lg font-black text-amber-600 dark:text-amber-400 tabular-nums mt-1">
            ₦{totalSellerRevenue.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
            {effectiveProducts.length} listing{effectiveProducts.length === 1 ? "" : "s"} · {sellerOrders.length} sold
          </p>
        </div>

        <div className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            Courier Earnings
          </span>
          <p className="text-lg font-black text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
            ₦{totalDeliveryEarnings.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
            {counts.delivered} dispatch record{counts.delivered === 1 ? "" : "s"}
          </p>
        </div>

        <div className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
            <Eye className="w-3 h-3 text-indigo-500" /> Viewed Products
          </span>
          <p className="text-lg font-black text-indigo-600 dark:text-indigo-400 tabular-nums mt-1">
            {counts.viewed}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">Browse footprint</p>
        </div>

        <div className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
            <Heart className="w-3 h-3 text-pink-500" /> Wishlist
          </span>
          <p className="text-lg font-black text-pink-600 dark:text-pink-400 tabular-nums mt-1">
            {counts.wishlisted}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">Saved products</p>
        </div>

        <div className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            Cart &amp; Deleted
          </span>
          <p className="text-lg font-black text-slate-900 dark:text-white tabular-nums mt-1">
            {counts.carted} / {counts.deleted}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
            {counts.trust} trust/chat logs
          </p>
        </div>
      </div>

      {/* Highest Product Spotlights */}
      {(highestBought || highestSold || highestDelivered) && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {highestBought && (
            <div className="p-4 rounded-2xl bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/70 dark:border-blue-900/50 space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400 flex items-center gap-1">
                <ShoppingBag className="w-3.5 h-3.5" /> Highest Bought Product
              </span>
              <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {highestBought.name}
              </p>
              <p className="text-xs text-slate-600 dark:text-zinc-300 tabular-nums">
                {highestBought.qty} unit(s) · ₦{highestBought.total.toLocaleString()}
              </p>
            </div>
          )}
          {highestSold && (
            <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/50 space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5" /> Highest Sold Product
              </span>
              <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {highestSold.name}
              </p>
              <p className="text-xs text-slate-600 dark:text-zinc-300 tabular-nums">
                {highestSold.qty} sold · ₦{highestSold.total.toLocaleString()}
              </p>
            </div>
          )}
          {highestDelivered && (
            <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/50 space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                <Truck className="w-3.5 h-3.5" /> Top Delivered Product
              </span>
              <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {highestDelivered.name}
              </p>
              <p className="text-xs text-slate-600 dark:text-zinc-300 tabular-nums">
                {highestDelivered.qty} unit(s) · ₦{highestDelivered.total.toLocaleString()} fees
              </p>
            </div>
          )}
        </div>
      )}

      {/* COMPLETE USER-PROVIDED INFORMATION */}
      <div ref={profileSectionRef} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <UserIcon className="w-5 h-5 text-orange-600" />
            All Information Submitted by User
          </h2>
          <button
            type="button"
            onClick={() => setShowAllRawFields((v) => !v)}
            className="text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
          >
            {showAllRawFields ? "Hide Extra Raw Fields" : `Inspect All ${extraRawFields.length} Raw Record Fields`}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Card 1: Registration & Account Identity */}
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-1">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5 pb-2 border-b border-slate-200 dark:border-zinc-800">
              <KeyRound className="w-4 h-4 text-orange-500" />
              Identity &amp; Account Registration
            </h3>
            {renderField("Full Display Name", activeUser.displayName)}
            {renderField("Username Handle", activeUser.username ? `@${activeUser.username}` : null)}
            {renderField("Email Address", activeUser.email)}
            {renderField("User ID Tag", userUniqueCode)}
            {renderField("Firebase UID", uid)}
            {renderField("Primary Role", activeUser.role)}
            {renderField("Active Role", activeUser.activeRole)}
            {renderField("Gender", activeUser.gender)}
            {renderField(
              "Auth Provider",
              activeUser.authProvider ||
                (activeUser.isGoogleAccount ? "Google Sign-In" : activeUser.hasPassword ? "Email & Password" : null)
            )}
            {renderField("Referral Code", activeUser.referralCode)}
            {renderField("Referred By", activeUser.referredBy)}
            {renderField("Profile Completed", activeUser.profileCompleted)}
            {renderField("Account Created", formatSafeDateTime(activeUser.createdAt))}
            {renderField("Last Updated", formatSafeDateTime(activeUser.updatedAt))}
            {isArchivedDeleted && renderField("Deleted At", formatSafeDateTime(deletedArchive?.deletedAt || activeUser.deletedAt))}
          </div>

          {/* Card 2: Contact, Campus & Business Info */}
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-1">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5 pb-2 border-b border-slate-200 dark:border-zinc-800">
              <Building2 className="w-4 h-4 text-emerald-500" />
              Campus, Location &amp; Business Info
            </h3>
            {renderField("Primary Phone Number", activeUser.phoneNumber || activeUser.phone)}
            {renderField("Business Phone Number", activeUser.businessPhoneNumber)}
            {renderField("Business / Store Name", activeUser.businessName || activeUser.storefrontSettings?.businessName)}
            {renderField("Seller Type", activeUser.sellerType)}
            {renderField("Institution / School Name", activeUser.schoolName || activeUser.school)}
            {renderField("School Category / Type", activeUser.schoolType)}
            {renderField("Campus", activeUser.campus)}
            {renderField("State", activeUser.state)}
            {renderField("City", activeUser.city)}
            {renderField("Country", activeUser.country || "Nigeria")}
            {renderField("Delivery Address", activeUser.deliveryAddress)}
            {renderField("Delivery Locations / Areas", activeUser.deliveryLocations || activeUser.location)}
            {renderField("Bio / Description", activeUser.description || activeUser.storefrontSettings?.businessBio)}
            {renderField(
              "Public Contacts (WhatsApp / IG / X / Web)",
              [
                publicContact.whatsapp ? `WA: ${publicContact.whatsapp}` : null,
                publicContact.instagram ? `IG: ${publicContact.instagram}` : null,
                publicContact.twitter ? `X: ${publicContact.twitter}` : null,
                publicContact.tiktok ? `TT: ${publicContact.tiktok}` : null,
                publicContact.facebook ? `FB: ${publicContact.facebook}` : null,
                publicContact.website ? `Web: ${publicContact.website}` : null,
                publicContact.other ? `Other: ${publicContact.other}` : null
              ]
                .filter(Boolean)
                .join(" | ")
            )}
          </div>

          {/* Card 3: Bank Details, ID Verification & Logistics Company */}
          <div ref={documentsSectionRef} className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-1">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5 pb-2 border-b border-slate-200 dark:border-zinc-800">
              <Landmark className="w-4 h-4 text-blue-500" />
              Banking, ID Verification &amp; Logistics
            </h3>
            {renderField("Bank Name", activeUser.bankDetails?.bankName || effectiveLogisticsCompany?.bankDetails?.bankName)}
            {renderField("Bank Account Number", activeUser.bankDetails?.accountNumber || effectiveLogisticsCompany?.bankDetails?.accountNumber)}
            {renderField("Bank Account Name", activeUser.bankDetails?.accountName || effectiveLogisticsCompany?.bankDetails?.accountName)}
            {renderField("Paystack Connected", activeUser.paystackConnected)}
            {renderField("Paystack Subaccount", activeUser.subaccountCode || activeUser.bankDetails?.subaccountCode)}
            {renderField("Paystack Recipient", activeUser.recipientCode || activeUser.bankDetails?.recipientCode)}
            {renderField("ID Document Type", activeUser.idType)}
            {renderField("ID Document Number", activeUser.idNumber)}
            {renderField("Verification Method", activeUser.verificationMethod)}

            {(activeUser.verificationIdUrl || activeUser.faceVerificationUrl) && (
              <div className="pt-2 pb-2 border-b border-slate-100 dark:border-zinc-800/80 space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 block">
                  Submitted Verification Media
                </span>
                <div className="flex flex-wrap gap-2">
                  {activeUser.verificationIdUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewDocUrl({ label: "Submitted Identity Document", url: activeUser.verificationIdUrl })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-bold cursor-pointer"
                    >
                      <FileCheck className="w-3.5 h-3.5" />
                      View ID Photo
                    </button>
                  )}
                  {activeUser.faceVerificationUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewDocUrl({ label: "Submitted Face Selfie", url: activeUser.faceVerificationUrl })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View Face Capture
                    </button>
                  )}
                </div>
              </div>
            )}

            {effectiveLogisticsCompany && (
              <div className="pt-2 space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 block">
                  Registered Logistics Company Fleet
                </span>
                {renderField("Courier Company", effectiveLogisticsCompany.companyName)}
                {renderField("RC / Registration No", effectiveLogisticsCompany.rcNumber)}
                {renderField("Courier Office Address", effectiveLogisticsCompany.officeAddress)}
                {renderField(
                  "Covered Campuses",
                  Array.isArray(effectiveLogisticsCompany.coveredCampuses)
                    ? effectiveLogisticsCompany.coveredCampuses.join(", ")
                    : effectiveLogisticsCompany.coveredCampuses
                )}
                {renderField(
                  "Vehicle Types",
                  Array.isArray(effectiveLogisticsCompany.vehicleTypes)
                    ? effectiveLogisticsCompany.vehicleTypes.join(", ")
                    : effectiveLogisticsCompany.vehicleTypes
                )}
                {renderField(
                  "Base Fee & Turnaround",
                  `₦${Number(effectiveLogisticsCompany.baseDeliveryPrice || 0).toLocaleString()} · ${
                    effectiveLogisticsCompany.estimatedTurnaround || "Same Day"
                  }`
                )}
                {renderField(
                  "Non-Refundable Default Deposit",
                  effectiveLogisticsCompany.depositForfeited
                    ? "₦0 (₦5,000 Forfeited)"
                    : effectiveLogisticsCompany.depositPaid
                    ? `₦${Number(
                        effectiveLogisticsCompany.depositBalance ?? 5000
                      ).toLocaleString()} / ₦5,000`
                    : "Unpaid (₦0)"
                )}
                {renderField(
                  "Default Strike Standing",
                  `${Number(effectiveLogisticsCompany.defaultStrikeCount || 0)} / 3 (${
                    effectiveLogisticsCompany.isBanned || effectiveLogisticsCompany.banType === "permanent"
                      ? "Banned 🚫"
                      : effectiveLogisticsCompany.isSuspended
                      ? "Suspended"
                      : effectiveLogisticsCompany.defaultStatus || "Clear"
                  })`
                )}
              </div>
            )}
          </div>
        </div>

        {/* Optional Extra Raw Fields Inspector */}
        {showAllRawFields && (
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white mb-3">
              Complete Stored Profile Key-Value Record
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6">
              {extraRawFields.map(([key, val]) => (
                <div key={key}>{renderField(key, val)}</div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Document Image Lightbox Preview */}
      {previewDocUrl && (
        <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3 text-white">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold">{previewDocUrl.label}</span>
            <button
              type="button"
              onClick={() => setPreviewDocUrl(null)}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <img
            src={resolveSafeImageSrc(previewDocUrl.url, "/placeholder-product.png")}
            alt={previewDocUrl.label}
            className="max-h-96 rounded-xl object-contain mx-auto border border-white/10"
            onError={(e) => handleSafeImageError(e, { localFallback: "/placeholder-product.png", fallbackLabel: previewDocUrl.label })}
            referrerPolicy="no-referrer"
          />
        </div>
      )}

      {/* COMPLETE USER ACTIVITY & INTERACTION LEDGER (ALL ROLES) */}
      <div ref={activitySectionRef} className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 dark:border-zinc-800 pb-4">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
              Complete Activity, Browse, Wishlist, Cart, Orders &amp; Trust Audit
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Every product viewed, wishlisted, carted, purchased, listed/sold, delivered, deleted, reviewed, disputed, or reported.
            </p>
          </div>
          <span className="text-xs font-bold text-slate-600 dark:text-zinc-300 tabular-nums shrink-0">
            Showing {filteredActivity.length} of {activityItems.length} record{activityItems.length === 1 ? "" : "s"}
          </span>
        </div>

        {/* Controls Row: Dropdown Filter + Activity Search */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative w-full sm:w-80">
            <select
              aria-label="Filter dossier activity category"
              value={activeSection}
              onChange={(e) => setActiveSection(e.target.value as InteractionTabId)}
              className="w-full appearance-none pl-4 pr-10 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/40 cursor-pointer"
            >
              <option value="all">All User Activity ({counts.all})</option>
              <option value="viewed">Viewed Products ({counts.viewed})</option>
              <option value="wishlisted">Wishlist Items ({counts.wishlisted})</option>
              <option value="carted">Cart Adds / Unbought ({counts.carted})</option>
              <option value="ordered">Buyer Orders ({counts.ordered})</option>
              <option value="sold">Seller Listings &amp; Sales ({counts.sold})</option>
              <option value="delivered">Courier / Delivery Jobs ({counts.delivered})</option>
              <option value="deleted">Deleted Items ({counts.deleted})</option>
              <option value="trust">Reviews, Reports, Disputes, Payouts &amp; Chats ({counts.trust})</option>
            </select>
            <ChevronDown className="w-4 h-4 text-slate-500 dark:text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={activitySearch}
              onChange={(e) => setActivitySearch(e.target.value)}
              placeholder="Search activity by product name, status, order ID, or notes..."
              className="w-full pl-10 pr-8 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            />
            {activitySearch && (
              <button
                type="button"
                onClick={() => setActivitySearch("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Full-Page Activity Grid / Feed */}
        {hydrating && activityItems.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-zinc-400">
            <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-orange-600" />
            Loading full user history...
          </div>
        ) : filteredActivity.length === 0 ? (
          <div className="p-10 rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 text-center text-xs text-slate-500 dark:text-zinc-400">
            No activity records found for this filter.
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredActivity.map((item) => (
              <div
                key={item.id}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-800/50 border border-slate-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center gap-3"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-12 h-12 rounded-xl bg-slate-200 dark:bg-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                    {item.imageUrl ? (
                      <img
                        src={resolveSafeImageSrc(item.imageUrl, "/placeholder-product.png")}
                        alt=""
                        className="w-full h-full object-cover"
                        onError={(e) => handleSafeImageError(e, { localFallback: "/placeholder-product.png", fallbackLabel: item.name })}
                        referrerPolicy="no-referrer"
                      />
                    ) : item.section === "trust" ? (
                      <MessageSquare className="w-5 h-5 text-indigo-500" />
                    ) : (
                      <Package className="w-5 h-5 text-slate-400" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white break-words">
                        {item.name}
                      </p>
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded text-[10px] font-bold border",
                          badgeToneClasses[item.badgeTone]
                        )}
                      >
                        {item.statusLabel}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-zinc-400 tabular-nums">
                      {typeof item.price === "number" && item.price > 0 && (
                        <span>Price: ₦{Number(item.price).toLocaleString()}</span>
                      )}
                      {typeof item.amount === "number" && item.amount > 0 && (
                        <span className="font-semibold text-slate-900 dark:text-white">
                          · Paid/Amount: ₦{item.amount.toLocaleString()}
                        </span>
                      )}
                      {item.quantity && <span>· Qty: {item.quantity}</span>}
                      {item.productId && (
                        <span className="font-mono text-[10px] text-slate-400">
                          · Ref: {item.productId.slice(0, 12)}
                        </span>
                      )}
                    </div>
                    {item.notes && (
                      <p className="text-[11px] text-slate-600 dark:text-zinc-300 break-words">
                        {item.notes}
                      </p>
                    )}
                  </div>
                </div>

                <div className="text-left sm:text-right shrink-0">
                  <span className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums block">
                    {formatSafeDateTime(item.timestamp) || formatSafeDate(item.timestamp)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Return Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <span className="text-xs font-mono text-slate-500 dark:text-zinc-400">
          {userTag} · Archive Retained for Security &amp; Law Enforcement Compliance
        </span>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Admin Dashboard
        </button>
      </div>
    </div>
  );
}
