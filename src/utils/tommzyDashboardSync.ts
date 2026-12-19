import { auth } from "../firebase";
import type {
  AdminInboxMessage,
  DeletedUserArchive,
  LogisticsCompany,
  LogisticsDefaultRecord,
  Order,
  Product,
  UserInteraction,
  UserProfile,
} from "../types";
import { getUserTagCode } from "./userTags";

const ADMIN_DASHBOARD_CACHE_KEY = "shopiversity_admin_dashboard_snapshot_v1";

export interface AdminDashboardSnapshotInput {
  users: UserProfile[];
  deletedArchives: DeletedUserArchive[];
  products: Product[];
  orders: Order[];
  userInteractions: UserInteraction[];
  inboxMessages: AdminInboxMessage[];
  supportTickets: any[];
  payouts: any[];
  reports: any[];
  disputes: any[];
  moderationLogs: any[];
  logisticsCompanies: LogisticsCompany[];
  logisticsDefaults: LogisticsDefaultRecord[];
}

export interface CachedAdminDashboardData {
  savedAt: string;
  users: UserProfile[];
  deletedArchives: DeletedUserArchive[];
  products: Product[];
  orders: Order[];
  userInteractions: UserInteraction[];
  inboxMessages: AdminInboxMessage[];
  supportTickets: any[];
  payouts: any[];
  reports: any[];
  disputes: any[];
  moderationLogs: any[];
  logisticsCompanies: LogisticsCompany[];
  logisticsDefaults: LogisticsDefaultRecord[];
}

function toIso(val: any): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val?.toDate === "function") {
    try {
      return val.toDate().toISOString();
    } catch {
      return "";
    }
  }
  if (typeof val?.seconds === "number") {
    return new Date(val.seconds * 1000).toISOString();
  }
  return "";
}

function sanitizeUserForCache(u: any): UserProfile {
  const {
    password: _pw,
    passwordHash: _pwh,
    bankAccountNumber: _acct,
    accountNumber: _acct2,
    bvn: _bvn,
    nin: _nin,
    verificationIdUrl: _vid,
    idDocumentUrl: _idDoc,
    ...rest
  } = u || {};
  return {
    ...rest,
    uid: String(rest.uid || rest.id || ""),
    id: String(rest.id || rest.uid || ""),
    createdAt: toIso(rest.createdAt) || rest.createdAt,
    updatedAt: toIso(rest.updatedAt) || rest.updatedAt,
  } as UserProfile;
}

export function loadAdminDashboardCache(): Partial<CachedAdminDashboardData> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(ADMIN_DASHBOARD_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as Partial<CachedAdminDashboardData>;
  } catch {
    return null;
  }
}

export function saveAdminDashboardCache(input: AdminDashboardSnapshotInput): void {
  if (typeof window === "undefined") return;
  try {
    const hasData =
      input.users.length > 0 ||
      input.products.length > 0 ||
      input.orders.length > 0 ||
      input.logisticsCompanies.length > 0;
    if (!hasData) return;

    const payload: CachedAdminDashboardData = {
      savedAt: new Date().toISOString(),
      users: input.users.slice(0, 400).map(sanitizeUserForCache),
      deletedArchives: input.deletedArchives.slice(0, 300).map((a) => ({
        uid: a.uid || a.id,
        id: a.id || a.uid,
        displayName: a.displayName,
        email: a.email,
        role: a.role,
        deletedAt: toIso((a as any).deletedAt),
        reason: (a as any).reason,
      })) as unknown as DeletedUserArchive[],
      products: input.products.slice(0, 200).map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        price: Number(p.price || 0),
        stock: Number(p.stock ?? 0),
        status: p.status,
        isDeleted: Boolean(p.isDeleted),
        isDraft: Boolean(p.isDraft),
        isHibernated: Boolean(p.isHibernated),
        isArchived: Boolean(p.isArchived),
        sellerId: p.sellerId,
        sellerName: p.sellerName,
        businessName: p.businessName,
        imageUrl: p.imageUrl && p.imageUrl.length < 2048 ? p.imageUrl : "",
        views: (p as any).views,
        soldCount: (p as any).soldCount,
        rating: (p as any).rating,
        reviewCount: (p as any).reviewCount,
        createdAt: toIso(p.createdAt),
      })) as unknown as Product[],
      orders: input.orders.slice(0, 250).map((o: any) => ({
        id: o.id,
        uniqueOrderId: o.uniqueOrderId,
        buyerId: o.buyerId,
        buyerName: o.buyerName,
        sellerId: o.sellerId,
        sellerName: o.sellerName,
        logisticsId: o.logisticsId,
        productId: o.productId,
        productName: o.productName,
        quantity: Number(o.quantity || 1),
        status: o.status,
        paymentStatus: o.paymentStatus,
        paymentMethod: o.paymentMethod,
        deliveryType: o.deliveryType,
        disputeStatus: o.disputeStatus,
        escrowStatus: o.escrowStatus,
        escrowSelected: o.escrowSelected,
        isOneDollar: o.isOneDollar,
        usdPrice: o.usdPrice,
        exchangeRateUsdToNgn: o.exchangeRateUsdToNgn,
        itemSubtotal: Number(o.itemSubtotal ?? 0),
        totalPrice: Number(o.totalPrice ?? 0),
        deliveryPrice: Number(o.deliveryPrice ?? o.deliveryFee ?? 0),
        commissionAmount: Number(o.commissionAmount ?? 0),
        deliveryCommissionAmount: Number(o.deliveryCommissionAmount ?? 0),
        sellerEarnings: Number(o.sellerEarnings ?? 0),
        paystackFee: Number(o.paystackFee ?? 0),
        createdAt: toIso(o.createdAt),
      })) as unknown as Order[],
      userInteractions: input.userInteractions.slice(0, 400).map((ix: any) => ({
        id: ix.id,
        userId: ix.userId,
        productId: ix.productId,
        productName: ix.productName,
        productPrice: ix.productPrice,
        action: ix.action,
        quantity: ix.quantity,
        createdAt: toIso(ix.createdAt),
      })) as unknown as UserInteraction[],
      inboxMessages: input.inboxMessages.slice(0, 100),
      supportTickets: input.supportTickets.slice(0, 150).map((t: any) => ({
        id: t.id || "",
        status: t.status || "open",
        category: String(t.category || "General").slice(0, 50),
        subject: String(t.subject || "").slice(0, 120),
        createdAt: toIso(t.createdAt),
      })),
      payouts: input.payouts.slice(0, 150).map((p: any) => ({
        id: p.id || "",
        sellerId: p.sellerId || p.userId || "",
        sellerName: p.sellerName || "",
        amount: Number(p.amount ?? 0),
        status: p.status || "pending",
        createdAt: toIso(p.createdAt),
      })),
      reports: input.reports.slice(0, 200).map((r: any) => ({
        id: r.id || "",
        vendorId: r.vendorId || "",
        reportedUserId: r.reportedUserId || "",
        reporterId: r.reporterId || "",
        status: r.status || "open",
        reason: String(r.reason || "").slice(0, 200),
        createdAt: toIso(r.createdAt),
      })),
      disputes: input.disputes.slice(0, 150),
      moderationLogs: input.moderationLogs.slice(0, 150),
      logisticsCompanies: input.logisticsCompanies.slice(0, 250).map((c: any) => ({
        id: c.id || c.uid || "",
        uid: c.uid || c.id || "",
        companyName: c.companyName || "",
        depositPaid: Boolean(c.depositPaid),
        depositBalance: Number(c.depositBalance ?? 0),
        isSuspended: Boolean(c.isSuspended),
        isBanned: Boolean(c.isBanned),
        createdAt: toIso(c.createdAt),
      })) as unknown as LogisticsCompany[],
      logisticsDefaults: input.logisticsDefaults.slice(0, 200).map((d: any) => ({
        id: d.id || "",
        orderId: d.orderId || "",
        logisticsId: d.logisticsId || "",
        logisticsName: d.logisticsName || "",
        sellerId: d.sellerId || "",
        sellerCompensationStatus: d.sellerCompensationStatus || "",
        status: d.status || "",
        appealStatus: d.appealStatus || "",
        defaultType: d.defaultType || "",
        reason: String(d.reason || "").slice(0, 200),
        createdAt: toIso(d.createdAt),
      })) as unknown as LogisticsDefaultRecord[],
    };

    localStorage.setItem(ADMIN_DASHBOARD_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function buildTommzySyncPayload(input: AdminDashboardSnapshotInput) {
  const userById = new Map<string, UserProfile>();
  input.users.forEach((u) => {
    const uid = String(u.uid || u.id || "").trim();
    if (uid) userById.set(uid, u);
  });

  const ordersByBuyer = new Map<string, { spent: number; count: number }>();
  const ordersBySeller = new Map<string, { revenue: number; count: number }>();
  const ordersByProduct = new Map<string, { orders: number; units: number; revenue: number }>();

  input.orders.forEach((o: any) => {
    const st = String(o.status || "").toLowerCase();
    const qty = Math.max(1, Number(o.quantity || 1));
    const amt = Number(o.totalPrice || o.itemSubtotal || 0);
    if (o.buyerId) {
      const b = ordersByBuyer.get(o.buyerId) || { spent: 0, count: 0 };
      b.spent += amt;
      b.count += 1;
      ordersByBuyer.set(o.buyerId, b);
    }
    if (o.sellerId) {
      const s = ordersBySeller.get(o.sellerId) || { revenue: 0, count: 0 };
      s.revenue += Number(o.sellerEarnings || amt);
      s.count += 1;
      ordersBySeller.set(o.sellerId, s);
    }
    if (o.productId && st !== "cancelled" && st !== "failed" && st !== "refunded") {
      const ps = ordersByProduct.get(o.productId) || { orders: 0, units: 0, revenue: 0 };
      ps.orders += 1;
      ps.units += qty;
      ps.revenue += amt;
      ordersByProduct.set(o.productId, ps);
    }
  });

  const usersContext = input.users.slice(0, 600).map((u: any) => {
    const uid = String(u.uid || u.id || "").trim();
    const buyerStat = ordersByBuyer.get(uid) || { spent: 0, count: 0 };
    const sellerStat = ordersBySeller.get(uid) || { revenue: 0, count: 0 };
    return {
      uid,
      userCode: getUserTagCode(u),
      displayName: String(u.displayName || u.businessName || "User"),
      businessName: String(u.businessName || ""),
      email: String(u.email || ""),
      role: String(u.role || "buyer"),
      activeRole: String(u.activeRole || u.role || "buyer"),
      campus: String(u.campus || u.schoolName || ""),
      isVerified: Boolean(u.isVerified),
      isSuspended: Boolean(u.isSuspended),
      isBanned: Boolean(u.isBanned || u.banType === "permanent"),
      isDeleted: Boolean(u.isDeleted),
      isProfileComplete: u.isProfileComplete !== false,
      deliveryDepositPaid: Boolean(u.depositPaid),
      status: u.isDeleted ? "deleted_archived" : u.isBanned ? "banned" : u.isSuspended ? "suspended" : "active",
      totalSpent: buyerStat.spent,
      totalRevenue: sellerStat.revenue,
      orderedCount: buyerStat.count,
      soldCount: sellerStat.count,
      createdAt: toIso(u.createdAt),
    };
  });

  const productsContext = input.products.slice(0, 300).map((p: any) => {
    const s = ordersByProduct.get(p.id) || { orders: 0, units: 0, revenue: 0 };
    const seller = p.sellerId ? userById.get(p.sellerId) : undefined;
    const sellerActive = Boolean(seller && !seller.isDeleted && !seller.isSuspended && seller.banType !== "permanent");
    const sellerVerified = Boolean(seller?.isVerified);
    const issues: string[] = [];
    if (!p.isDeleted && !sellerActive) issues.push("Orphaned seller account");
    if (!p.isDeleted && sellerActive && !sellerVerified) issues.push("Seller unverified");
    if (!p.isDeleted && (!p.imageUrl || String(p.imageUrl).trim().length < 5)) issues.push("Missing product image");
    if (!p.isDeleted && Number(p.stock ?? 1) <= 0) issues.push("Out of stock");

    return {
      id: p.id,
      name: String(p.name || "Untitled Product"),
      category: String(p.category || ""),
      price: Number(p.price || 0),
      stock: Number(p.stock ?? 1),
      status: String(p.status || "active"),
      isDeleted: Boolean(p.isDeleted),
      isHibernated: Boolean(p.isHibernated),
      isDraft: Boolean(p.isDraft || p.status === "draft"),
      sellerId: String(p.sellerId || ""),
      sellerName: String(p.sellerName || seller?.displayName || seller?.businessName || "Seller"),
      sellerEmail: String(seller?.email || ""),
      sellerCode: seller ? getUserTagCode(seller) : "",
      sellerVerified,
      sellerActive,
      imageUrl: String(p.imageUrl || ""),
      rating: Number(p.rating || p.averageRating || 0),
      reviewCount: Number(p.reviewCount || 0),
      viewCount: Number(p.views || 0),
      wishlistCount: 0,
      cartCount: 0,
      orderCount: s.orders,
      unitsSold: Math.max(Number(p.soldCount || 0), s.units),
      revenueNgn: s.revenue,
      issues,
      createdAt: toIso(p.createdAt),
    };
  });

  const pendingPays = input.payouts.filter((p: any) => String(p.status || "").toLowerCase() === "pending");
  const openReports = input.reports.filter((r: any) => String(r.status || "").toLowerCase() !== "dismissed").length;
  const openDisputes =
    input.disputes.filter((d: any) => !["resolved", "closed", "dismissed"].includes(String(d.status || "").toLowerCase())).length +
    input.orders.filter((o: any) => o.disputeStatus && o.disputeStatus !== "none" && o.disputeStatus !== "resolved").length;
  const pendingComps = input.logisticsDefaults.filter(
    (d: any) => d.sellerCompensationStatus === "pending_5_working_days"
  ).length;
  const openTickets = input.supportTickets.filter(
    (t: any) => !["resolved", "closed"].includes(String(t.status || "").toLowerCase())
  ).length;
  const unreadInbox = input.inboxMessages.filter(
    (m: any) => String(m.status || "open").toLowerCase() === "open"
  ).length;

  const platformHealth = {
    totalUsers: usersContext.length,
    totalProducts: productsContext.filter((p) => !p.isDeleted).length,
    totalOrders: input.orders.length,
    openReportsCount: openReports,
    activeDisputesCount: openDisputes,
    pendingPayoutsCount: pendingPays.length,
    pendingPayoutsTotalNgn: pendingPays.reduce((sum: number, p: any) => sum + Number(p.amount || 0), 0),
    unverifiedSellersWithProducts: new Set(
      productsContext.filter((p) => !p.isDeleted && p.sellerVerified === false).map((p) => p.sellerId)
    ).size,
    unverifiedCouriersCount: usersContext.filter(
      (u) => !u.isDeleted && u.role === "logistics" && !u.isVerified
    ).length,
    couriersMissingDepositCount: usersContext.filter(
      (u) => !u.isDeleted && u.role === "logistics" && !u.deliveryDepositPaid
    ).length,
    suspendedOrBannedCouriersCount: usersContext.filter(
      (u) => !u.isDeleted && u.role === "logistics" && (u.isSuspended || u.isBanned)
    ).length,
    pendingSellerCompensationsCount: pendingComps,
    outOfStockProductsCount: productsContext.filter((p) => !p.isDeleted && Number(p.stock || 0) <= 0).length,
    missingImageProductsCount: productsContext.filter(
      (p) => !p.isDeleted && (!p.imageUrl || p.imageUrl.trim().length < 5)
    ).length,
    orphanProductsCount: productsContext.filter((p) => !p.isDeleted && !p.sellerActive).length,
    openSupportTicketsCount: openTickets,
    unreadInboxCount: unreadInbox,
    moderationBlocksCount: input.moderationLogs.length,
    incompleteProfilesCount: usersContext.filter(
      (u) => !u.isDeleted && u.role !== "admin" && u.isProfileComplete === false
    ).length,
  };

  return {
    usersContext,
    productsContext,
    platformHealth,
    ordersContext: input.orders.slice(0, 1200).map((o: any) => ({
      id: o.id,
      sellerId: o.sellerId || "",
      buyerId: o.buyerId || "",
      productId: o.productId || "",
      quantity: Number(o.quantity || 1),
      status: o.status || "pending",
      paymentStatus: o.paymentStatus || "",
      paymentMethod: o.paymentMethod || "",
      deliveryType: o.deliveryType || "",
      disputeStatus: o.disputeStatus || "",
      escrowStatus: o.escrowStatus || "",
      itemSubtotal: Number(o.itemSubtotal ?? 0),
      totalPrice: Number(o.totalPrice ?? 0),
      commissionAmount: Number(o.commissionAmount ?? 0),
      deliveryCommissionAmount: Number(o.deliveryCommissionAmount ?? 0),
      sellerEarnings: Number(o.sellerEarnings ?? 0),
      paystackFee: Number(o.paystackFee ?? 0),
      createdAt: toIso(o.createdAt),
    })),
    logisticsCompaniesContext: input.logisticsCompanies.slice(0, 300).map((c: any) => ({
      uid: c.uid || c.id || "",
      companyName: c.companyName || "",
      depositPaid: Boolean(c.depositPaid),
      isSuspended: Boolean(c.isSuspended),
      isBanned: Boolean(c.isBanned),
      createdAt: toIso(c.createdAt),
    })),
    logisticsDefaultsContext: input.logisticsDefaults.slice(0, 300).map((d: any) => ({
      id: d.id || "",
      sellerCompensationStatus: d.sellerCompensationStatus || "",
      status: d.status || "",
      appealStatus: d.appealStatus || "",
      createdAt: toIso(d.createdAt),
    })),
    payoutsContext: input.payouts.slice(0, 500).map((p: any) => ({
      id: p.id || "",
      amount: Number(p.amount ?? 0),
      status: p.status || "pending",
      createdAt: toIso(p.createdAt),
    })),
    supportTicketsContext: input.supportTickets.slice(0, 400).map((t: any) => ({
      id: t.id || "",
      status: t.status || "open",
      category: String(t.category || "General").slice(0, 50),
      subject: String(t.subject || "").slice(0, 100),
      createdAt: toIso(t.createdAt),
    })),
    reportsContext: input.reports.slice(0, 400).map((r: any) => ({
      id: r.id || "",
      vendorId: r.vendorId || "",
      reportedUserId: r.reportedUserId || "",
      createdAt: toIso(r.createdAt),
    })),
    userInteractionsContext: input.userInteractions.slice(0, 1200).map((i: any) => ({
      id: i.id || "",
      action: i.action || "",
      userId: i.userId || "",
      createdAt: toIso(i.createdAt),
    })),
    deletedArchivesCount: input.deletedArchives.length,
  };
}

export interface TommzySyncStatus {
  ok: boolean;
  updatedAt?: string;
  preferDashboardDirect?: boolean;
  activeDataMode?: string;
  usersCount?: number;
  productsCount?: number;
  ordersCount?: number;
  logisticsCount?: number;
  payoutsCount?: number;
  ticketsCount?: number;
  reportsCount?: number;
}

export async function syncDashboardToTommzy(
  input: AdminDashboardSnapshotInput,
  options?: { preferDashboardDirect?: boolean }
): Promise<TommzySyncStatus> {
  if (input.users.length === 0 && input.products.length === 0 && input.orders.length === 0) {
    return { ok: false };
  }
  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => null);
    if (!idToken) return { ok: false };
    const body = {
      ...buildTommzySyncPayload(input),
      ...(typeof options?.preferDashboardDirect === "boolean"
        ? { preferDashboardDirect: options.preferDashboardDirect }
        : {}),
    };
    const res = await fetch("/api/admin/tommzy-sync", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) return { ok: false };
    const data = await res.json().catch(() => ({}));
    return {
      ok: true,
      updatedAt: data?.updatedAt,
      preferDashboardDirect: Boolean(data?.preferDashboardDirect),
      activeDataMode: data?.activeDataMode,
      usersCount: data?.syncedCount,
      productsCount: data?.syncedProductsCount,
      ordersCount: data?.syncedOrdersCount,
      logisticsCount: data?.syncedLogisticsCount,
      payoutsCount: data?.syncedPayoutsCount,
      ticketsCount: data?.syncedTicketsCount,
      reportsCount: data?.syncedReportsCount,
    };
  } catch {
    return { ok: false };
  }
}

export async function setTommzyDashboardSourceMode(
  preferDashboardDirect: boolean
): Promise<{ ok: boolean; preferDashboardDirect: boolean; activeDataMode?: string }> {
  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => null);
    if (!idToken) return { ok: false, preferDashboardDirect };
    const res = await fetch("/api/admin/tommzy-source-mode", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ preferDashboardDirect }),
    });
    if (!res.ok) return { ok: false, preferDashboardDirect };
    const data = await res.json().catch(() => ({}));
    return {
      ok: true,
      preferDashboardDirect: Boolean(data?.preferDashboardDirect),
      activeDataMode: data?.activeDataMode,
    };
  } catch {
    return { ok: false, preferDashboardDirect };
  }
}
