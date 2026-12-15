import React from "react";
import {
  Sparkles,
  Send,
  Loader2,
  UserCheck,
  ExternalLink,
  AlertTriangle,
  Bot,
  Search,
  ShieldCheck,
  ShieldAlert,
  Flag
} from "lucide-react";
import { auth } from "../firebase";
import {
  UserProfile,
  DeletedUserArchive,
  Order,
  Product,
  UserInteraction,
  LogisticsCompany,
  LogisticsDefaultRecord
} from "../types";
import { getUserTagCode } from "../utils/userTags";
import {
  calculateVendorProfileProgress,
  isUserAccountProfileVerified
} from "../utils/vendorVerification";
import { isLogisticsCompanyProfileComplete } from "../utils/logisticsDeduplication";
import { getLogisticsDepositBalance, isLogisticsDepositPaid } from "../../shared/pricingFees";

export interface MatchedAiUser {
  uid: string;
  userCode: string;
  displayName: string;
  email: string;
  role: string;
  isDeleted?: boolean;
  isVerified?: boolean;
  isProfileComplete?: boolean;
  reportCount?: number;
  activeReportCount?: number;
  disputeCount?: number;
  strikeCount?: number;
  isSuspended?: boolean;
  isBanned?: boolean;
  reason: string;
  highlightLabel?: string;
  highlightValue?: string;
  totalSpent?: number;
  totalRevenue?: number;
}

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  matchedUsers?: MatchedAiUser[];
  totalMatchCount?: number;
  followUpSuggestions?: string[];
  error?: boolean;
}

interface AdminAiAssistantPanelProps {
  users: UserProfile[];
  deletedArchives: DeletedUserArchive[];
  orders: Order[];
  products: Product[];
  userInteractions: UserInteraction[];
  reports?: any[];
  disputes?: any[];
  logisticsCompanies?: LogisticsCompany[];
  logisticsDefaults?: LogisticsDefaultRecord[];
  moderationLogs?: any[];
  onInspectUserById: (uid: string) => void;
}

const SUGGESTED_PROMPTS = [
  "Show users with no verification across buyers, sellers, and delivery",
  "Find all users that are reported and list their reasons",
  "Show delivery companies missing verification or ₦5,000 deposit",
  "Who are our top spenders and suspended or banned accounts?"
];

export default function AdminAiAssistantPanel({
  users,
  deletedArchives,
  orders,
  products,
  userInteractions,
  reports = [],
  disputes = [],
  logisticsCompanies = [],
  logisticsDefaults = [],
  moderationLogs = [],
  onInspectUserById
}: AdminAiAssistantPanelProps) {
  const [queryText, setQueryText] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [messages, setMessages] = React.useState<ChatTurn[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Ask anything across buyers, sellers, delivery partners, and deleted archives. Filter strictly by verification status, reported accounts, disputes, courier defaults, suspensions, User ID, or purchased/sold/wishlisted/carted products.",
      followUpSuggestions: SUGGESTED_PROMPTS
    }
  ]);

  const buildCompactUserContext = React.useCallback(() => {
    const combinedMap = new Map<string, any>();

    // Index logistics company records by UID/id for fast lookup
    const logisticsByUid = new Map<string, LogisticsCompany>();
    logisticsCompanies.forEach((comp: any) => {
      const id = String(comp.userId || comp.uid || comp.id || "").trim();
      if (id) logisticsByUid.set(id, comp);
      if (comp.id && String(comp.id).trim() !== id) {
        logisticsByUid.set(String(comp.id).trim(), comp);
      }
    });

    // Index product lookup for wishlist IDs
    const productById = new Map<string, Product>();
    products.forEach((p) => {
      if (p.id) productById.set(p.id, p);
    });

    // Helper to compute role-accurate verification & profile readiness
    const computeVerificationDetails = (
      rawUser: Partial<UserProfile> & Record<string, any>,
      normalizedRole: string,
      logComp?: LogisticsCompany
    ) => {
      const adminVerified = Boolean(rawUser.isVerified || logComp?.isVerified);
      const hasIdentityDocs = Boolean(
        (rawUser.verificationIdUrl && String(rawUser.verificationIdUrl).trim()) ||
          (rawUser.faceVerificationUrl && String(rawUser.faceVerificationUrl).trim()) ||
          (rawUser.idNumber && String(rawUser.idNumber).trim()) ||
          (logComp?.rcNumber && String(logComp.rcNumber).trim())
      );

      let isProfileComplete = false;
      const missingFields: string[] = [];

      if (normalizedRole === "logistics") {
        const target = logComp || (rawUser as any);
        isProfileComplete = isLogisticsCompanyProfileComplete(target);
        if (!target?.companyName || String(target.companyName).toLowerCase() === "logistics partner") {
          missingFields.push("Company Name");
        }
        if (!target?.phoneNumber && !rawUser.phoneNumber) missingFields.push("Phone");
        if (!target?.officeAddress || target.officeAddress === "Main Campus Office") {
          missingFields.push("Office Address");
        }
        if (!Array.isArray(target?.coveredCampuses) || target.coveredCampuses.length === 0) {
          missingFields.push("Covered Campuses");
        }
        if (!(Number(target?.baseDeliveryPrice) > 0)) missingFields.push("Delivery Price");
        if (!target?.bankDetails?.accountNumber && !rawUser.bankDetails?.accountNumber) {
          missingFields.push("Bank Details");
        }
        if (!isLogisticsDepositPaid(target)) missingFields.push("₦5,000 Default Deposit");
      } else if (normalizedRole === "seller") {
        const progress = calculateVendorProfileProgress(rawUser as UserProfile);
        isProfileComplete = progress.isFullyComplete;
        progress.sections.forEach((sec) => {
          if (!sec.isComplete) missingFields.push(sec.label);
        });
      } else if (normalizedRole === "admin") {
        isProfileComplete = true;
      } else {
        isProfileComplete = isUserAccountProfileVerified(rawUser as UserProfile, "buyer");
        if (!rawUser.displayName) missingFields.push("Display Name");
        if (!rawUser.username) missingFields.push("Username");
        if (!rawUser.schoolName && !rawUser.campus && !rawUser.school) missingFields.push("Campus");
        if (!rawUser.state || !rawUser.city) missingFields.push("State/City");
        if (!rawUser.deliveryAddress) missingFields.push("Delivery Address");
      }

      if (!adminVerified) {
        missingFields.unshift("Admin Verification");
      }

      const verificationStatus = adminVerified
        ? "verified"
        : hasIdentityDocs || isProfileComplete
        ? "pending_verification"
        : "unverified";

      return {
        isVerified: adminVerified,
        hasIdentityDocs,
        isProfileComplete,
        verificationStatus,
        missingVerificationFields: missingFields
      };
    };

    const upsertUserEntry = (
      uid: string,
      rawUser: Partial<UserProfile> & Record<string, any>,
      arch?: DeletedUserArchive
    ) => {
      const logComp = logisticsByUid.get(uid) || arch?.logisticsCompany;
      const isLog =
        rawUser.state === "Logistics Partner" ||
        rawUser.role === "logistics" ||
        arch?.role === "logistics" ||
        Boolean(logComp);

      const normalizedRole = isLog
        ? "logistics"
        : rawUser.role === "admin"
        ? "admin"
        : rawUser.role === "seller" || rawUser.role === "both"
        ? "seller"
        : "buyer";

      const isSuspended = Boolean(rawUser.isSuspended || logComp?.isSuspended);
      const isBanned = Boolean(
        rawUser.isBanned ||
          logComp?.isBanned ||
          rawUser.banType === "permanent" ||
          logComp?.banType === "permanent"
      );
      const isDeleted = Boolean(rawUser.isDeleted || arch);
      const isHibernated = Boolean(rawUser.isHibernated);

      const status = isDeleted
        ? arch
          ? "deleted_archived"
          : "deleted"
        : isBanned
        ? "banned"
        : isSuspended
        ? "suspended"
        : isHibernated
        ? "hibernated"
        : "active";

      const ver = computeVerificationDetails(rawUser, normalizedRole, logComp);

      // Build initial wishlist from profile wishlistProductIds
      const initialWishlisted: Array<{ productId: string; name: string; price: number }> = [];
      if (Array.isArray(rawUser.wishlistProductIds)) {
        rawUser.wishlistProductIds.forEach((pid: string) => {
          const prod = productById.get(pid);
          if (prod) {
            initialWishlisted.push({ productId: pid, name: prod.name, price: Number(prod.price || 0) });
          } else if (pid) {
            initialWishlisted.push({ productId: pid, name: `Product ${pid.slice(0, 8)}`, price: 0 });
          }
        });
      }
      if (Array.isArray(arch?.wishlistedProducts)) {
        arch.wishlistedProducts.forEach((w: any) => {
          const pid = w.productId || w.id || "";
          if (pid && !initialWishlisted.some((x) => x.productId === pid)) {
            initialWishlisted.push({
              productId: pid,
              name: w.name || w.productName || "Wishlisted Item",
              price: Number(w.price || w.productPrice || 0)
            });
          }
        });
      }

      const existing = combinedMap.get(uid);
      const merged = {
        uid,
        userCode:
          existing?.userCode ||
          arch?.userCode ||
          getUserTagCode({ ...rawUser, uid }),
        displayName:
          rawUser.displayName ||
          logComp?.companyName ||
          arch?.displayName ||
          arch?.profile?.displayName ||
          "Member",
        businessName: rawUser.businessName || logComp?.companyName || arch?.profile?.businessName || "",
        username: rawUser.username || arch?.username || arch?.profile?.username || "",
        email: rawUser.email || logComp?.email || arch?.email || arch?.profile?.email || "",
        phoneNumber:
          rawUser.phoneNumber ||
          rawUser.phone ||
          logComp?.phoneNumber ||
          arch?.phoneNumber ||
          "",
        role: normalizedRole,
        rawRole: rawUser.role || arch?.role || normalizedRole,
        schoolName:
          rawUser.schoolName ||
          rawUser.school ||
          rawUser.campus ||
          arch?.schoolName ||
          "",
        state: rawUser.state || arch?.state || "",
        city: rawUser.city || rawUser.location || "",
        status,
        statusLabel: status,
        isVerified: ver.isVerified,
        hasIdentityDocs: ver.hasIdentityDocs,
        isProfileComplete: ver.isProfileComplete,
        verificationStatus: ver.verificationStatus,
        missingVerificationFields: ver.missingVerificationFields,
        isSuspended,
        isBanned,
        banType: rawUser.banType || logComp?.banType || "",
        suspensionReason:
          rawUser.suspensionReason || logComp?.banReason || logComp?.suspensionReason || "",
        isHibernated,
        isDeleted,
        createdAt: rawUser.createdAt || logComp?.createdAt || arch?.deletedAt || "",
        deletedAt: rawUser.deletedAt || arch?.deletedAt || "",
        // Moderation, Reports & Disputes
        reportCount: Number(rawUser.reportCount || 0),
        activeReportCount: 0,
        dismissedReportCount: 0,
        reportsSubmittedCount: 0,
        reportReasons: [] as string[],
        _seenReportIds: new Set<string>(),
        disputeCount: 0,
        disputeReasons: [] as string[],
        _seenDisputeIds: new Set<string>(),
        strikeCount: Math.max(Number(rawUser.strikeCount || 0), Number(logComp?.defaultStrikeCount || 0)),
        chatViolationCount: Number(rawUser.chatViolationCount || 0),
        productViolationCount: Number(rawUser.productViolationCount || 0),
        moderationViolationCount: 0,
        logisticsDefaultCount: 0,
        logisticsDefaultReasons: [] as string[],
        deliveryDepositPaid: isLog ? isLogisticsDepositPaid(logComp || rawUser) : undefined,
        deliveryDepositBalance: isLog ? getLogisticsDepositBalance(logComp || rawUser) : undefined,
        logisticsCoveredCampuses: isLog && Array.isArray(logComp?.coveredCampuses) ? logComp.coveredCampuses : [],
        logisticsBaseFee: isLog ? Number(logComp?.baseDeliveryPrice || 0) : undefined,
        // Commerce & Interactions
        ordered: (arch?.orderedProducts || []).slice(0, 15),
        sold: (arch?.soldProducts || []).slice(0, 15),
        delivered: (arch?.deliveredOrders || arch?.logisticsDeliveries || []).slice(0, 15),
        carted: (arch?.cartInteractions || []).slice(0, 15),
        viewed: (arch?.viewedProducts || []).slice(0, 12),
        wishlisted: initialWishlisted.slice(0, 15),
        deletedProducts: (arch?.deletedProducts || []).slice(0, 12),
        totalSpent: Number(arch?.totalPaid || 0),
        totalRevenue: Number(arch?.totalSellerRevenue || 0)
      };

      combinedMap.set(uid, merged);
    };

    // 1. Load active users
    users.forEach((u) => {
      const uid = String(u.uid || u.id || "").trim();
      if (!uid) return;
      upsertUserEntry(uid, u);
    });

    // 2. Ensure logistics-only documents not in users are also indexed
    logisticsCompanies.forEach((comp: any) => {
      const uid = String(comp.userId || comp.uid || comp.id || "").trim();
      if (!uid || combinedMap.has(uid)) return;
      upsertUserEntry(uid, {
        uid,
        id: comp.id,
        displayName: comp.companyName || "Logistics Partner",
        businessName: comp.companyName,
        email: comp.email || "",
        phoneNumber: comp.phoneNumber || "",
        role: "logistics",
        state: "Logistics Partner",
        isVerified: Boolean(comp.isVerified),
        isSuspended: Boolean(comp.isSuspended),
        isBanned: Boolean(comp.isBanned),
        banType: comp.banType,
        suspensionReason: comp.banReason || comp.suspensionReason || "",
        createdAt: comp.createdAt || "",
        reportCount: 0
      });
    });

    // 3. Merge deleted archives (preserving fields from active doc if any overlap)
    deletedArchives.forEach((arch) => {
      const uid = String(arch.uid || arch.id || "").trim();
      if (!uid) return;
      const liveEntry = users.find((u) => String(u.uid || u.id || "").trim() === uid);
      upsertUserEntry(
        uid,
        {
          ...(arch.profile || {}),
          ...(liveEntry || {}),
          uid,
          isDeleted: true,
          deletedAt: arch.deletedAt
        },
        arch
      );
    });

    // 4. Attach live Reports (strictly separate target vs reporter!)
    const attachReportToEntry = (entry: any, rep: any, fallbackId: string) => {
      const rid = String(rep.id || fallbackId);
      if (entry._seenReportIds.has(rid)) return;
      entry._seenReportIds.add(rid);

      const isDismissed = String(rep.status || "").toLowerCase() === "dismissed";
      if (isDismissed) {
        entry.dismissedReportCount += 1;
      } else {
        entry.activeReportCount += 1;
      }
      entry.reportCount = Math.max(
        entry.reportCount,
        entry.activeReportCount + entry.dismissedReportCount
      );

      const reasonText = String(rep.reason || rep.details || rep.reportCategory || "Reported").trim();
      const statusSuffix = rep.status ? ` (${rep.status})` : "";
      const prodLabel = rep.productName ? ` on ${rep.productName}` : "";
      entry.reportReasons.push(`${reasonText}${prodLabel}${statusSuffix}`);
    };

    reports.forEach((r: any, idx: number) => {
      const targetUid = String(
        r.reportedUserId || r.vendorId || r.targetUserId || r.sellerId || r.courierId || ""
      ).trim();
      if (targetUid && combinedMap.has(targetUid)) {
        attachReportToEntry(combinedMap.get(targetUid), r, `rep_${idx}`);
      }
      const reporterUid = String(r.reporterId || "").trim();
      if (reporterUid && reporterUid !== targetUid && combinedMap.has(reporterUid)) {
        combinedMap.get(reporterUid).reportsSubmittedCount += 1;
      }
    });

    // Also hydrate reportsSnapshot from deleted archives
    deletedArchives.forEach((arch) => {
      const uid = String(arch.uid || arch.id || "").trim();
      if (!uid || !combinedMap.has(uid)) return;
      const entry = combinedMap.get(uid);
      if (Array.isArray(arch.reportsSnapshot)) {
        arch.reportsSnapshot.forEach((r: any, idx: number) => {
          const targetUid = String(
            r.reportedUserId || r.vendorId || r.targetUserId || r.sellerId || r.courierId || ""
          ).trim();
          if (!targetUid || targetUid === uid) {
            attachReportToEntry(entry, r, `arch_rep_${uid}_${idx}`);
          } else if (String(r.reporterId || "").trim() === uid) {
            entry.reportsSubmittedCount += 1;
          }
        });
      }
    });

    // 5. Attach Logistics Defaults (non-collection / non-delivery complaints against couriers)
    logisticsDefaults.forEach((def) => {
      const logId = String(def.logisticsId || "").trim();
      if (logId && combinedMap.has(logId)) {
        const entry = combinedMap.get(logId);
        if (def.status !== "waived" && def.status !== "appealed_resolved") {
          entry.logisticsDefaultCount += 1;
        }
        const label =
          def.defaultType === "non_delivery_to_buyer"
            ? "Non-delivery to buyer"
            : "Non-collection from seller";
        entry.logisticsDefaultReasons.push(
          `${label}${def.reason ? `: ${def.reason}` : ""} (${def.status})`
        );
      }
    });

    // 6. Attach Disputes (both from disputes collection + archived snapshots + active order disputes)
    const attachDisputeToEntry = (entry: any, disp: any, fallbackId: string) => {
      const did = String(disp.id || disp.orderId || fallbackId);
      if (entry._seenDisputeIds.has(did)) return;
      entry._seenDisputeIds.add(did);
      entry.disputeCount += 1;
      const reason = String(
        disp.reason || disp.disputeReason || disp.category || disp.status || "Order dispute"
      ).trim();
      entry.disputeReasons.push(reason);
    };

    disputes.forEach((d: any, idx: number) => {
      const did = d.id || `disp_${idx}`;
      [d.sellerId, d.buyerId, d.logisticsId, d.userId].forEach((uidRaw) => {
        const uid = String(uidRaw || "").trim();
        if (uid && combinedMap.has(uid)) {
          attachDisputeToEntry(combinedMap.get(uid), d, did);
        }
      });
    });

    // 7. Attach Contact Moderation Logs
    moderationLogs.forEach((log: any) => {
      const uid = String(log.userId || log.senderId || log.uid || "").trim();
      if (uid && combinedMap.has(uid)) {
        combinedMap.get(uid).moderationViolationCount += 1;
      }
    });

    // 8. Hydrate live Orders
    orders.forEach((o: any) => {
      const qty = Number(o.quantity || 1);
      const price = Number(o.totalPrice || o.itemSubtotal || 0);
      if (o.buyerId && combinedMap.has(o.buyerId)) {
        const entry = combinedMap.get(o.buyerId);
        entry.totalSpent += price;
        entry.ordered.push({
          productId: o.productId,
          name: o.productName,
          qty,
          amount: price,
          status: o.status
        });
      }
      if (o.sellerId && combinedMap.has(o.sellerId)) {
        const entry = combinedMap.get(o.sellerId);
        entry.totalRevenue += Number(o.sellerEarnings || price);
        entry.sold.push({
          productId: o.productId,
          name: o.productName,
          qty,
          amount: price,
          status: o.status
        });
      }
      const courierUid = o.logisticsId || o.logisticsCompanyId || o.courierId || o.driverId;
      if (courierUid && combinedMap.has(courierUid)) {
        const entry = combinedMap.get(courierUid);
        entry.delivered.push({
          orderId: o.uniqueOrderId || o.id,
          productId: o.productId,
          name: o.productName,
          qty,
          fee: Number(o.deliveryPrice || o.deliveryFee || 0),
          status: o.status
        });
      }
      if (o.disputeStatus && o.disputeStatus !== "none") {
        [o.sellerId, o.buyerId, courierUid].forEach((uidRaw) => {
          const uid = String(uidRaw || "").trim();
          if (uid && combinedMap.has(uid)) {
            attachDisputeToEntry(
              combinedMap.get(uid),
              { id: o.id, reason: `Order dispute (${o.disputeStatus}) on ${o.productName || "order"}` },
              `ord_disp_${o.id}`
            );
          }
        });
      }
    });

    // 9. Hydrate listed products
    products.forEach((p) => {
      if (p.sellerId && combinedMap.has(p.sellerId)) {
        const entry = combinedMap.get(p.sellerId);
        if (!entry.sold.some((s: any) => s.productId === p.id)) {
          entry.sold.push({
            productId: p.id,
            name: p.name,
            category: p.category,
            price: p.price,
            qty: 0,
            status: p.isDeleted ? "deleted" : "listed"
          });
        }
      }
    });

    // 10. Hydrate user interactions (cart_add, view, wishlist_add, product_deleted, delivery)
    userInteractions.forEach((ix) => {
      if (!ix.userId || !combinedMap.has(ix.userId)) return;
      const entry = combinedMap.get(ix.userId);
      if (ix.action === "cart_add" || ix.action === "cart_remove") {
        entry.carted.push({
          productId: ix.productId,
          name: ix.productName,
          action: ix.action,
          price: ix.productPrice,
          qty: ix.quantity || 1
        });
      } else if (ix.action === "wishlist_add") {
        if (!entry.wishlisted.some((w: any) => w.productId === ix.productId)) {
          entry.wishlisted.push({
            productId: ix.productId,
            name: ix.productName,
            price: ix.productPrice
          });
        }
      } else if (ix.action === "view") {
        entry.viewed.push({
          productId: ix.productId,
          name: ix.productName,
          price: ix.productPrice
        });
      } else if (ix.action === "product_deleted") {
        entry.deletedProducts.push({
          productId: ix.productId,
          name: ix.productName,
          price: ix.productPrice
        });
      } else if (ix.action === "delivery") {
        entry.delivered.push({
          productId: ix.productId,
          name: ix.productName,
          amount: ix.amountPaid || ix.productPrice
        });
      }
    });

    const pickTopProductName = (items: any[], valueKey: "amount" | "fee" | "qty") => {
      if (!Array.isArray(items) || items.length === 0) return "";
      const tally = new Map<string, number>();
      items.forEach((item) => {
        const label = String(item.name || item.productName || "").trim();
        if (!label) return;
        const val = Number(item[valueKey] ?? item.amountPaid ?? item.totalPrice ?? item.qty ?? 1);
        tally.set(label, (tally.get(label) || 0) + (Number.isFinite(val) ? val : 1));
      });
      const sorted = Array.from(tally.entries()).sort((a, b) => b[1] - a[1]);
      return sorted[0]?.[0] || "";
    };

    return Array.from(combinedMap.values()).map((entry) => {
      const { _seenReportIds, _seenDisputeIds, ...cleanEntry } = entry;
      return {
        ...cleanEntry,
        reportReasons: cleanEntry.reportReasons.slice(0, 8),
        disputeReasons: cleanEntry.disputeReasons.slice(0, 6),
        logisticsDefaultReasons: cleanEntry.logisticsDefaultReasons.slice(0, 6),
        missingVerificationFields: cleanEntry.missingVerificationFields.slice(0, 8),
        highestBoughtProduct: pickTopProductName(cleanEntry.ordered, "amount"),
        highestSoldProduct: pickTopProductName(cleanEntry.sold, "amount"),
        highestDeliveredProduct: pickTopProductName(cleanEntry.delivered, "fee"),
        orderedCount: cleanEntry.ordered.length,
        soldCount: cleanEntry.sold.length,
        deliveredCount: cleanEntry.delivered.length,
        cartCount: cleanEntry.carted.length,
        wishlistCount: cleanEntry.wishlisted.length,
        viewCount: cleanEntry.viewed.length,
        ordered: cleanEntry.ordered.slice(0, 10),
        sold: cleanEntry.sold.slice(0, 10),
        delivered: cleanEntry.delivered.slice(0, 10),
        carted: cleanEntry.carted.slice(0, 10),
        viewed: cleanEntry.viewed.slice(0, 8),
        wishlisted: cleanEntry.wishlisted.slice(0, 10),
        deletedProducts: cleanEntry.deletedProducts.slice(0, 8)
      };
    });
  }, [
    users,
    deletedArchives,
    orders,
    products,
    userInteractions,
    reports,
    disputes,
    logisticsCompanies,
    logisticsDefaults,
    moderationLogs
  ]);

  const submitQuery = async (promptToSend?: string) => {
    const cleanPrompt = (promptToSend ?? queryText).trim();
    if (!cleanPrompt || loading) return;

    const userTurn: ChatTurn = {
      id: `u_${Date.now()}`,
      role: "user",
      text: cleanPrompt
    };
    setMessages((prev) => [...prev, userTurn]);
    if (!promptToSend) setQueryText("");
    setLoading(true);

    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      const userDataset = buildCompactUserContext();

      const res = await fetch("/api/admin/ai-user-query", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify({
          prompt: cleanPrompt,
          usersContext: userDataset
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Unable to process intelligence query");
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: data.answer || "Here is what I found across your user records.",
          matchedUsers: Array.isArray(data.matchedUsers) ? data.matchedUsers : [],
          totalMatchCount:
            typeof data.totalMatchCount === "number" ? data.totalMatchCount : undefined,
          followUpSuggestions: Array.isArray(data.followUpSuggestions)
            ? data.followUpSuggestions
            : []
        }
      ]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: "assistant",
          text: err?.message || "Failed to query AI intelligence service.",
          error: true
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden flex flex-col">
      {/* Header */}
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-zinc-950/60">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
              AI User &amp; Product Intelligence
            </h3>
            <p className="text-xs text-slate-600 dark:text-zinc-400">
              Filter verified/unverified accounts, reported users, disputes, courier defaults, or product history across all roles
            </p>
          </div>
        </div>
        <span className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400 tabular-nums">
          {users.length} Active · {deletedArchives.length} Archived · {reports.length} Reports
        </span>
      </div>

      {/* Quick Prompts */}
      <div className="px-4 sm:px-6 py-2.5 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center gap-2">
        <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        {SUGGESTED_PROMPTS.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => submitQuery(chip)}
            disabled={loading}
            className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800/80 hover:border-orange-500 text-[11px] font-medium text-slate-700 dark:text-zinc-200 transition-colors cursor-pointer"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Chat Thread */}
      <div className="p-4 sm:p-6 space-y-4 max-h-[560px] overflow-y-auto">
        {messages.map((turn) => (
          <div
            key={turn.id}
            className={
              turn.role === "user" ? "flex justify-end" : "flex justify-start"
            }
          >
            <div
              className={
                turn.role === "user"
                  ? "max-w-[85%] sm:max-w-lg px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-orange-600 text-white text-xs sm:text-sm leading-relaxed"
                  : "w-full max-w-4xl space-y-3"
              }
            >
              {turn.role === "assistant" ? (
                <div
                  className={
                    turn.error
                      ? "p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5"
                      : "p-3.5 sm:p-4 rounded-xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-700/80 space-y-3"
                  }
                >
                  <div className="flex items-start gap-2.5">
                    {turn.error ? (
                      <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                    ) : (
                      <Bot className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
                    )}
                    <p className="text-xs sm:text-sm text-slate-800 dark:text-zinc-100 leading-relaxed whitespace-pre-line">
                      {turn.text}
                    </p>
                  </div>

                  {turn.matchedUsers && turn.matchedUsers.length > 0 && (
                    <div className="space-y-2 pt-1">
                      {typeof turn.totalMatchCount === "number" &&
                        turn.totalMatchCount > turn.matchedUsers.length && (
                          <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                            Showing {turn.matchedUsers.length} of {turn.totalMatchCount} matching accounts
                          </p>
                        )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {turn.matchedUsers.map((mu) => (
                          <div
                            key={`${turn.id}_${mu.uid}`}
                            className="p-3 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 flex flex-col justify-between gap-2.5"
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[11px] font-bold text-orange-600 dark:text-orange-400">
                                  {mu.userCode || getUserTagCode(mu.uid)}
                                </span>
                                <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300">
                                  {mu.isDeleted
                                    ? "Deleted Archive"
                                    : mu.role === "logistics"
                                    ? "Delivery"
                                    : mu.role}
                                </span>
                              </div>
                              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {mu.displayName}
                              </p>
                              {mu.email && (
                                <p className="text-[11px] text-slate-600 dark:text-zinc-400 truncate">
                                  {mu.email}
                                </p>
                              )}

                              {/* Verification, Report & Moderation Signals */}
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {mu.isVerified ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                    <ShieldCheck className="w-3 h-3" />
                                    Verified
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                                    <ShieldAlert className="w-3 h-3" />
                                    Unverified
                                  </span>
                                )}
                                {Number(mu.reportCount || 0) > 0 && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 text-[10px] font-bold">
                                    <Flag className="w-3 h-3" />
                                    {mu.reportCount} Report{Number(mu.reportCount) === 1 ? "" : "s"}
                                  </span>
                                )}
                                {(mu.isBanned || mu.isSuspended) && (
                                  <span className="px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/50 text-red-800 dark:text-red-200 text-[10px] font-bold">
                                    {mu.isBanned ? "Banned" : "Suspended"}
                                  </span>
                                )}
                              </div>

                              <p className="text-[11px] text-slate-700 dark:text-zinc-300 leading-snug">
                                {mu.reason}
                              </p>
                              {mu.highlightLabel && mu.highlightValue && (
                                <div className="text-[11px] font-semibold text-slate-900 dark:text-white pt-0.5 tabular-nums">
                                  <span className="text-slate-500 dark:text-zinc-400">
                                    {mu.highlightLabel}:{" "}
                                  </span>
                                  {mu.highlightValue}
                                </div>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => onInspectUserById(mu.uid)}
                              className="w-full py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Open User Dossier</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {turn.followUpSuggestions &&
                    turn.followUpSuggestions.length > 0 &&
                    turn.id !== "welcome" && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {turn.followUpSuggestions.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => submitQuery(s)}
                            className="text-[11px] font-medium px-2.5 py-1 rounded-md border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:border-orange-500 cursor-pointer bg-white dark:bg-zinc-900"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                </div>
              ) : (
                <span>{turn.text}</span>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-400 px-2">
            <Loader2 className="w-4 h-4 animate-spin text-orange-600" />
            <span>
              Auditing verification flags, user reports, disputes, courier defaults, and order activity...
            </span>
          </div>
        )}
      </div>

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuery();
        }}
        className="p-3 sm:p-4 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 flex items-center gap-2"
      >
        <input
          type="text"
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          placeholder="Ask for reported users, unverified accounts, User ID, product history, or courier defaults..."
          className="flex-1 min-w-0 px-3.5 py-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
        />
        <button
          type="submit"
          disabled={loading || !queryText.trim()}
          className="px-4 py-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
          <span className="hidden sm:inline">Ask AI</span>
        </button>
      </form>
    </div>
  );
}
