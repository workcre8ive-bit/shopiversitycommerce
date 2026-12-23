import React, { useState, useEffect, useMemo } from "react";
import { resolveSafeImageSrc, handleSafeImageError, buildAvatarFallbackSvg } from "../lib/imageFallback";
import {
  ShieldCheck,
  Search,
  Users,
  Package,
  AlertTriangle,
  CheckCircle,
  XCircle,
  DollarSign,
  X,
  Building2,
  Mail,
  Check,
  ShieldAlert,
  Wallet,
  Clock,
  Loader2,
  RefreshCw,
  Copy,
  BarChart2,
  Sparkles,
  KeyRound,
  SortAsc,
  SortDesc,
  CreditCard,
  Inbox,
  Trash2,
  ChevronRight,
  ChevronDown,
  Filter
} from "lucide-react";
import {
  collection,
  onSnapshot,
  query,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  where,
  limit
} from "firebase/firestore";
import { auth, db } from "../firebase";
import {
  AdminInboxMessage,
  DeletedUserArchive,
  LogisticsCompany,
  LogisticsDefaultRecord,
  Order,
  Product,
  UserInteraction,
  UserProfile
} from "../types";
import {
  addWorkingDaysIso,
  getLogisticsDepositBalance,
  LOGISTICS_REQUIRED_DEPOSIT_NGN,
  SELLER_COMPENSATION_WORKING_DAYS
} from "../../shared/pricingFees";
import { cn } from "../lib/utils";
import {
  handleFirestoreError,
  handleListenerError,
  isFirestoreQuotaError,
  OperationType
} from "../lib/firebase-errors";
import {
  loadAdminDashboardCache,
  saveAdminDashboardCache,
  setTommzyDashboardSourceMode,
  syncDashboardToTommzy,
  type TommzySyncStatus
} from "../utils/tommzyDashboardSync";
import AdminSuspendModal from "./AdminSuspendModal";
import AdminUserDetailModal from "./AdminUserDetailModal";
import AdminAnalyticsCharts from "./AdminAnalyticsCharts";
import AdminSecurityRenewalModal from "./AdminSecurityRenewalModal";
import AdminEmailBrevoSettings from "./AdminEmailBrevoSettings";
import AdminOneDollarTab from "./AdminOneDollarTab";
import AdminEscrowPayTab from "./AdminEscrowPayTab";
import AdminAiAssistantPanel from "./AdminAiAssistantPanel";
import AdminMailInboxTab from "./AdminMailInboxTab";
import { DirectAdminTarget, DossierFocusArea, DossierSectionId } from "../../shared/adminIntelligenceFilter";
import { triggerTemplatedEmail } from "../utils/orderEmailNotifications";
import {
  cascadeDeleteUserAccount,
  hasValidSellerStorefront
} from "../utils/accountCleanup";
import { isAdminEmailAddress } from "../constants/admins";
import { formatEntityTag, getUserTagCode } from "../utils/userTags";
import {
  ensurePrimaryAdminUnbanned,
  hasBlockingRestrictions
} from "../utils/adminUnban";

interface AdminDashboardProps {
  currentUser: any;
  onBack?: () => void;
}

type AdminTabId =
  | "analytics"
  | "users"
  | "logistics-defaults"
  | "ai-assistant"
  | "inbox"
  | "products"
  | "one-dollar"
  | "escrowpay"
  | "payouts"
  | "reports"
  | "moderation"
  | "email";

export default function AdminDashboard(props: AdminDashboardProps) {
  if (!isAdminEmailAddress(props.currentUser?.email)) {
    return (
      <div className="max-w-lg mx-auto my-12 p-6 sm:p-8 bg-white dark:bg-zinc-900 rounded-2xl border border-red-200 dark:border-red-900/40 text-center space-y-4 shadow-lg">
        <div className="w-12 h-12 mx-auto rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-black text-slate-900 dark:text-white">
          Restricted Admin Portal
        </h2>
        <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
          Access is restricted strictly to authorized platform administrators.
        </p>
        {props.onBack && (
          <button
            type="button"
            onClick={props.onBack}
            className="px-5 py-2.5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-xl text-xs font-bold cursor-pointer"
          >
            Back to Marketplace
          </button>
        )}
      </div>
    );
  }

  return <AdminDashboardContent {...props} />;
}

function AdminDashboardContent({ currentUser, onBack }: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTabId>("analytics");

  const initialCache = React.useMemo(() => loadAdminDashboardCache(), []);

  // Real Firestore Collections State (hydrated from sanitized local cache for instant load & quota resilience)
  const [users, setUsers] = useState<UserProfile[]>(() => (Array.isArray(initialCache?.users) ? initialCache.users : []));
  const [deletedArchives, setDeletedArchives] = useState<DeletedUserArchive[]>(() => (Array.isArray(initialCache?.deletedArchives) ? initialCache.deletedArchives : []));
  const [allProducts, setAllProducts] = useState<Product[]>(() => (Array.isArray(initialCache?.products) ? initialCache.products : []));
  const [orders, setOrders] = useState<Order[]>(() => (Array.isArray(initialCache?.orders) ? initialCache.orders : []));
  const [userInteractions, setUserInteractions] = useState<UserInteraction[]>(() => (Array.isArray(initialCache?.userInteractions) ? initialCache.userInteractions : []));
  const [inboxMessages, setInboxMessages] = useState<AdminInboxMessage[]>(() => (Array.isArray(initialCache?.inboxMessages) ? initialCache.inboxMessages : []));
  const [supportTickets, setSupportTickets] = useState<any[]>(() => (Array.isArray(initialCache?.supportTickets) ? initialCache.supportTickets : []));
  const [payouts, setPayouts] = useState<any[]>(() => (Array.isArray(initialCache?.payouts) ? initialCache.payouts : []));
  const [reports, setReports] = useState<any[]>(() => (Array.isArray(initialCache?.reports) ? initialCache.reports : []));
  const [disputes, setDisputes] = useState<any[]>(() => (Array.isArray(initialCache?.disputes) ? initialCache.disputes : []));
  const [moderationLogs, setModerationLogs] = useState<any[]>(() => (Array.isArray(initialCache?.moderationLogs) ? initialCache.moderationLogs : []));
  const [logisticsCompanies, setLogisticsCompanies] = useState<LogisticsCompany[]>(() => (Array.isArray(initialCache?.logisticsCompanies) ? initialCache.logisticsCompanies : []));
  const [logisticsDefaults, setLogisticsDefaults] = useState<LogisticsDefaultRecord[]>(() => (Array.isArray(initialCache?.logisticsDefaults) ? initialCache.logisticsDefaults : []));
  const [busyDefaultId, setBusyDefaultId] = useState<string | null>(null);
  const [adminAppealNotes, setAdminAppealNotes] = useState<Record<string, string>>({});
  const [compReferenceMap, setCompReferenceMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<boolean>(() => !(initialCache && (initialCache.users?.length || initialCache.products?.length || initialCache.orders?.length)));
  const [tommzySyncStatus, setTommzySyncStatus] = useState<TommzySyncStatus | null>(null);
  const [tommzyDirectMode, setTommzyDirectMode] = useState<boolean>(false);
  const [tommzySyncingNow, setTommzySyncingNow] = useState<boolean>(false);

  // User Management Filters & Controls
  const [userCategoryFilter, setUserCategoryFilter] = useState<
    "all" | "buyer" | "seller" | "logistics" | "admin" | "deleted"
  >("all");
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [productSearchQuery, setProductSearchQuery] = useState("");
  const [userSortOrder, setUserSortOrder] = useState<"asc" | "desc" | "recent">("asc");
  const [selectedUserDetailId, setSelectedUserDetailId] = useState<string | null>(null);
  const [fetchedDossierUser, setFetchedDossierUser] = useState<UserProfile | null>(null);
  const [fetchedDossierArchive, setFetchedDossierArchive] = useState<DeletedUserArchive | null>(null);
  const [loadingDossierUser, setLoadingDossierUser] = useState(false);
  const [verifyingUserId, setVerifyingUserId] = useState<string | null>(null);
  const [selectedUserForSuspend, setSelectedUserForSuspend] = useState<UserProfile | null>(null);
  const [isSuspendModalOpen, setIsSuspendModalOpen] = useState(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [dossierInitialSection, setDossierInitialSection] = useState<DossierSectionId>("all");
  const [dossierInitialSearch, setDossierInitialSearch] = useState("");
  const [dossierInitialFocusArea, setDossierInitialFocusArea] = useState<DossierFocusArea>("overview");
  const [autoStartTommzyCall, setAutoStartTommzyCall] = useState(false);
  const [isSecurityRenewalOpen, setIsSecurityRenewalOpen] = useState(false);

  // Payout inline rejection state
  const [rejectingPayoutId, setRejectingPayoutId] = useState<string | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState("");

  // Action / State Processing Feedback
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string | null>(null);
  const [actionErrorMessage, setActionErrorMessage] = useState<string | null>(null);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [isSyncingAuth, setIsSyncingAuth] = useState(false);
  const [authSyncNotice, setAuthSyncNotice] = useState<{
    type: "info" | "success" | "warning";
    message: string;
  } | null>(null);

  // Real-time Firestore Listeners
  useEffect(() => {
    setLoading(true);

    const unsubUsers = onSnapshot(
      query(collection(db, "users"), limit(400)),
      (snapshot) => {
        const uList = snapshot.docs.map(
          (d) => ({ id: d.id, uid: d.id, ...d.data() } as unknown as UserProfile)
        );
        setUsers(uList);
        // Ensure executive admin email is never left banned/suspended
        uList.forEach((u) => {
          if (isAdminEmailAddress(u.email) && hasBlockingRestrictions(u)) {
            void ensurePrimaryAdminUnbanned(u);
          }
        });
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          setLoading(false);
          return;
        }
        handleListenerError(err, OperationType.LIST, "users", () => setLoading(false));
      }
    );

    const unsubDeletedArchives = onSnapshot(
      query(collection(db, "deleted_user_archives"), limit(400)),
      (snapshot) => {
        const archList = snapshot.docs.map(
          (d) => ({ id: d.id, uid: d.id, ...d.data() } as DeletedUserArchive)
        );
        setDeletedArchives(archList);
      },
      () => {}
    );

    const unsubProducts = onSnapshot(
      query(collection(db, "products"), limit(150)),
      (snapshot) => {
        const pList = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Product));
        setAllProducts(pList);
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          setLoading(false);
          return;
        }
        handleListenerError(err, OperationType.LIST, "products", () => setLoading(false));
      }
    );

    const unsubOrders = onSnapshot(
      query(collection(db, "orders"), limit(150)),
      (snapshot) => {
        const oList = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Order));
        setOrders(oList);
        setLoading(false);
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          setLoading(false);
          return;
        }
        handleListenerError(err, OperationType.LIST, "orders", () => setLoading(false));
      }
    );

    const unsubInteractions = onSnapshot(
      query(collection(db, "user_interactions"), limit(300)),
      (snapshot) => {
        const ixList = snapshot.docs.map(
          (d) => ({ id: d.id, ...d.data() } as UserInteraction)
        );
        setUserInteractions(ixList);
      },
      () => {}
    );

    const unsubAdminInbox = onSnapshot(
      query(collection(db, "admin_inbox"), limit(150)),
      (snapshot) => {
        const list = snapshot.docs.map(
          (d) => ({ id: d.id, ...d.data() } as AdminInboxMessage)
        );
        setInboxMessages(list);
      },
      () => {}
    );

    const unsubSupportTickets = onSnapshot(
      query(collection(db, "supportTickets"), limit(150)),
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        setSupportTickets(list);
      },
      () => {}
    );

    const unsubPayouts = onSnapshot(
      query(collection(db, "payoutRequests"), limit(100)),
      (snapshot) => {
        const payList = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        setPayouts(payList);
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          setLoading(false);
          return;
        }
        handleListenerError(err, OperationType.LIST, "payoutRequests", () => setLoading(false));
      }
    );

    const unsubReports = onSnapshot(
      query(collection(db, "reports"), limit(300)),
      (snapshot) => {
        const rList = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        setReports(rList);
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          setLoading(false);
          return;
        }
        handleListenerError(err, OperationType.LIST, "reports", () => setLoading(false));
      }
    );

    const unsubDisputes = onSnapshot(
      query(collection(db, "disputes"), limit(200)),
      (snapshot) => {
        const dispList = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        setDisputes(dispList);
      },
      () => {}
    );

    const unsubLogs = onSnapshot(
      query(collection(db, "contact_moderation_logs"), limit(200)),
      (snapshot) => {
        const logs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        setModerationLogs(logs);
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          setLoading(false);
          return;
        }
        handleListenerError(err, OperationType.LIST, "contact_moderation_logs", () =>
          setLoading(false)
        );
      }
    );

    const unsubLogisticsCompanies = onSnapshot(
      query(collection(db, "logistics_companies"), limit(300)),
      (snapshot) => {
        const cList = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as LogisticsCompany));
        setLogisticsCompanies(cList);
      },
      () => {}
    );

    const unsubLogisticsDefaults = onSnapshot(
      query(collection(db, "logistics_defaults"), limit(300)),
      (snapshot) => {
        const dList = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as LogisticsDefaultRecord))
          .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        setLogisticsDefaults(dList);
      },
      () => {}
    );

    return () => {
      unsubUsers();
      unsubDeletedArchives();
      unsubProducts();
      unsubOrders();
      unsubInteractions();
      unsubAdminInbox();
      unsubSupportTickets();
      unsubPayouts();
      unsubReports();
      unsubDisputes();
      unsubLogs();
      unsubLogisticsCompanies();
      unsubLogisticsDefaults();
    };
  }, []);

  // Automatically cache sanitized Admin Dashboard data & sync to Tommzy's server snapshot
  // regardless of which Admin tab is currently active (works as fallback when Firestore hits quota).
  useEffect(() => {
    const snapshotInput = {
      users,
      deletedArchives,
      products: allProducts,
      orders,
      userInteractions,
      inboxMessages,
      supportTickets,
      payouts,
      reports,
      disputes,
      moderationLogs,
      logisticsCompanies,
      logisticsDefaults,
    };
    const hasAny =
      users.length > 0 ||
      allProducts.length > 0 ||
      orders.length > 0 ||
      logisticsCompanies.length > 0;
    if (!hasAny) return;

    const timer = window.setTimeout(() => {
      saveAdminDashboardCache(snapshotInput);
      void syncDashboardToTommzy(snapshotInput).then((status) => {
        if (status.ok) {
          setTommzySyncStatus(status);
          if (typeof status.preferDashboardDirect === "boolean") {
            setTommzyDirectMode(status.preferDashboardDirect);
          }
        }
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [
    users,
    deletedArchives,
    allProducts,
    orders,
    userInteractions,
    inboxMessages,
    supportTickets,
    payouts,
    reports,
    disputes,
    moderationLogs,
    logisticsCompanies,
    logisticsDefaults,
  ]);

  // Poll & execute any pending Tommzy client-side account deletion actions (e.g. triggered via WhatsApp 08147204142 or Live Call)
  const executedTommzyActionIdsRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    let active = true;
    const pollPendingActions = async () => {
      try {
        const token = await auth.currentUser?.getIdToken().catch(() => null);
        if (!token || !active) return;
        const res = await fetch("/api/admin/tommzy-pending-actions", {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json().catch(() => null);
        if (!active || !res.ok || !Array.isArray(data?.actions) || data.actions.length === 0) {
          return;
        }
        for (const act of data.actions) {
          if (!act?.actionId || executedTommzyActionIdsRef.current.has(act.actionId)) continue;
          executedTommzyActionIdsRef.current.add(act.actionId);
          if (act.type === "delete_account" && act.targetUid) {
            try {
              await cascadeDeleteUserAccount(act.targetUid, undefined, {
                skipOrderGuards: true,
                skipAuthDelete: true,
                skipEmail: false
              });
              await fetch("/api/admin/tommzy-action-ack", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({
                  actionId: act.actionId,
                  status: "completed",
                  targetUid: act.targetUid,
                  resultMessage: `${act.targetName || act.targetUid} (${act.targetUserCode || act.targetUid}) has been permanently deleted.`
                })
              });
              if (active) {
                setActionSuccessMessage(
                  `Tommzy deleted account ${act.targetName || act.targetUid} (${act.targetUserCode || act.targetUid}).`
                );
              }
              } catch (delErr: any) {
              await fetch("/api/admin/tommzy-action-ack", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({
                  actionId: act.actionId,
                  status: "failed",
                  targetUid: act.targetUid,
                  resultMessage: delErr?.message || "Client deletion failed."
                })
              }).catch(() => {});
            }
          } else if (
            act.targetUid &&
            [
              "suspend_account",
              "unsuspend_account",
              "ban_account",
              "unban_account",
              "verify_account",
              "unverify_account",
            ].includes(act.type)
          ) {
            try {
              const reason = String(act.reason || `Updated via Tommzy (${act.type})`);
              const days = Math.max(1, Number(act.durationDays || 7));
              const patch: Record<string, any> =
                act.type === "suspend_account"
                  ? {
                      isSuspended: true,
                      suspensionReason: reason,
                      suspendedUntil: new Date(Date.now() + days * 86400000).toISOString(),
                      updatedAt: new Date().toISOString(),
                    }
                  : act.type === "unsuspend_account"
                    ? { isSuspended: false, suspensionReason: "", suspendedUntil: null, updatedAt: new Date().toISOString() }
                    : act.type === "ban_account"
                      ? {
                          isBanned: true,
                          banType: "permanent",
                          banReason: reason,
                          isSuspended: true,
                          suspensionReason: reason,
                          updatedAt: new Date().toISOString(),
                        }
                      : act.type === "unban_account"
                        ? { isBanned: false, banType: "", banReason: "", isSuspended: false, suspensionReason: "", updatedAt: new Date().toISOString() }
                        : act.type === "verify_account"
                          ? { isVerified: true, verificationStatus: "verified", updatedAt: new Date().toISOString() }
                          : { isVerified: false, verificationStatus: "unverified", updatedAt: new Date().toISOString() };
              await updateDoc(doc(db, "users", act.targetUid), patch);
              if (act.targetRole === "logistics") {
                await updateDoc(doc(db, "logistics_companies", act.targetUid), patch).catch(() => {});
              }
              await fetch("/api/admin/tommzy-action-ack", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({
                  actionId: act.actionId,
                  status: "completed",
                  targetUid: act.targetUid,
                  resultMessage: `Applied ${act.type.replace(/_/g, " ")} to ${act.targetName || act.targetUid}.`
                })
              });
              if (active) {
                setActionSuccessMessage(
                  `Tommzy applied ${act.type.replace(/_/g, " ")} to ${act.targetName || act.targetUid} (${act.targetUserCode || act.targetUid}).`
                );
              }
            } catch (modErr: any) {
              await fetch("/api/admin/tommzy-action-ack", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({
                  actionId: act.actionId,
                  status: "failed",
                  targetUid: act.targetUid,
                  resultMessage: modErr?.message || "Client account update failed."
                })
              }).catch(() => {});
            }
          }
        }
      } catch {
        // Non-fatal background bridge poll
      }
    };

    void pollPendingActions();
    const intervalId = window.setInterval(pollPendingActions, 5000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, []);

  const handleForfeitAndCompensateSeller = async (def: LogisticsDefaultRecord) => {
    setBusyDefaultId(def.id);
    setActionErrorMessage(null);
    try {
      const nowIso = new Date().toISOString();
      const dueIso = addWorkingDaysIso(nowIso, SELLER_COMPENSATION_WORKING_DAYS);
      const targetOrder = orders.find((o) => o.id === def.orderId);
      const sellerCompAmount = Number(
        def.productValueNgn || targetOrder?.itemSubtotal || targetOrder?.totalPrice || 0
      );

      await setDoc(
        doc(db, "logistics_companies", def.logisticsId),
        {
          depositBalance: 0,
          depositPaid: false,
          depositForfeited: true,
          depositForfeitedAmount: LOGISTICS_REQUIRED_DEPOSIT_NGN,
          depositForfeitedAt: nowIso,
          defaultStrikeCount: Math.max(3, Number(
            logisticsCompanies.find((c) => c.id === def.logisticsId)?.defaultStrikeCount || 0
          ) + 1),
          defaultStatus: "banned",
          isSuspended: true,
          isBanned: true,
          banType: "permanent",
          isActive: false,
          banReason: `₦5,000 default deposit forfeited due to non-delivery on order #${(def.orderId || "").slice(-6).toUpperCase()}`,
          updatedAt: nowIso
        },
        { merge: true }
      );

      await setDoc(
        doc(db, "users", def.logisticsId),
        {
          depositBalance: 0,
          depositPaid: false,
          depositForfeited: true,
          defaultStatus: "banned",
          isSuspended: true,
          isBanned: true,
          banType: "permanent",
          updatedAt: nowIso
        },
        { merge: true }
      );

      await updateDoc(doc(db, "logistics_defaults", def.id), {
        deductedAmountNgn: LOGISTICS_REQUIRED_DEPOSIT_NGN,
        status: "forfeited_5000_seller_compensation_scheduled",
        sellerCompensationStatus: "pending_5_working_days",
        sellerCompensationAmount: sellerCompAmount,
        sellerCompensationDueAt: dueIso,
        updatedAt: nowIso
      });

      if (def.orderId) {
        await updateDoc(doc(db, "orders", def.orderId), {
          courierNonDeliveryForfeited: true,
          sellerCompensationStatus: "pending_5_working_days",
          sellerCompensationAmount: sellerCompAmount,
          sellerCompensationDueAt: dueIso,
          updatedAt: nowIso
        });
      }

      if (def.sellerId) {
        await addDoc(collection(db, "notifications"), {
          userId: def.sellerId,
          title: "Full Product Price Refund Scheduled",
          message: `Shopiversity forfeited ${def.logisticsName}'s ₦5,000 collateral and scheduled your full product refund of ₦${sellerCompAmount.toLocaleString()} within 5 working days.`,
          type: "order",
          isRead: false,
          createdAt: nowIso
        });
      }

      await addDoc(collection(db, "notifications"), {
        userId: def.logisticsId,
        title: "₦5,000 Deposit Forfeited & Account Banned",
        message: `Your ₦5,000 default deposit was forfeited due to non-delivery of order #${(def.orderId || "").slice(-6).toUpperCase()}. Submit full product payment or intact item return in Appeals to review.`,
        type: "alert",
        isRead: false,
        createdAt: nowIso
      });

      void fetch("/api/logistics/report-default", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: def.orderId,
          logisticsId: def.logisticsId,
          logisticsName: def.logisticsName,
          sellerId: def.sellerId,
          sellerName: def.sellerName,
          buyerName: def.buyerName,
          productName: def.productName,
          productValueNgn: sellerCompAmount,
          defaultType: "non_delivery_to_buyer",
          reason: def.reason,
          sellerCompensationAmount: sellerCompAmount,
          sellerCompensationDueAt: dueIso,
          pendingReviewOnly: false
        })
      }).catch(() => {});

      showToastSuccess("₦5,000 default collateral forfeited and 5-working-day seller refund scheduled.");
    } catch (err: any) {
      setActionErrorMessage(err?.message || "Failed to execute forfeiture and seller compensation.");
    } finally {
      setBusyDefaultId(null);
    }
  };

  const handleMarkSellerCompensationPaid = async (def: LogisticsDefaultRecord) => {
    setBusyDefaultId(def.id);
    setActionErrorMessage(null);
    try {
      const nowIso = new Date().toISOString();
      const refVal = (compReferenceMap[def.id] || "").trim() || `COMP_${Date.now().toString().slice(-6)}`;
      const amountNgn = Number(def.sellerCompensationAmount || def.productValueNgn || 0);

      await updateDoc(doc(db, "logistics_defaults", def.id), {
        sellerCompensationStatus: "paid",
        sellerCompensationPaidAt: nowIso,
        sellerCompensationReference: refVal,
        status: "settled",
        updatedAt: nowIso
      });

      if (def.orderId) {
        await updateDoc(doc(db, "orders", def.orderId), {
          sellerCompensationStatus: "paid",
          sellerCompensationPaidAt: nowIso,
          sellerCompensationReference: refVal,
          updatedAt: nowIso
        });
      }

      if (def.sellerId) {
        await addDoc(collection(db, "notifications"), {
          userId: def.sellerId,
          title: "Full Product Refund Paid",
          message: `₦${amountNgn.toLocaleString()} full website product compensation for order #${(def.orderId || "").slice(-6).toUpperCase()} has been paid (Ref: ${refVal}).`,
          type: "order",
          isRead: false,
          createdAt: nowIso
        });
      }

      void fetch("/api/logistics/complete-seller-compensation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: def.orderId,
          sellerId: def.sellerId,
          sellerName: def.sellerName,
          amountNgn,
          reference: refVal
        })
      }).catch(() => {});

      showToastSuccess("Seller full website product price compensation marked as paid.");
    } catch (err: any) {
      setActionErrorMessage(err?.message || "Failed to mark seller compensation paid.");
    } finally {
      setBusyDefaultId(null);
    }
  };

  const handleResolveLogisticsAppeal = async (
    def: LogisticsDefaultRecord,
    decision: "approved_restored" | "rejected_permanent_ban"
  ) => {
    setBusyDefaultId(def.id);
    setActionErrorMessage(null);
    try {
      const nowIso = new Date().toISOString();
      const notes = (adminAppealNotes[def.id] || "").trim();
      const companyDoc = logisticsCompanies.find((c) => c.id === def.logisticsId);
      const currentBal = getLogisticsDepositBalance(companyDoc);

      await updateDoc(doc(db, "logistics_defaults", def.id), {
        appealStatus: decision,
        adminAppealDecisionNotes: notes,
        status: decision === "approved_restored" ? "appealed_resolved" : "permanent_ban",
        updatedAt: nowIso
      });

      if (decision === "approved_restored") {
        const restoredBalance = currentBal > 0 ? currentBal : LOGISTICS_REQUIRED_DEPOSIT_NGN;
        await setDoc(
          doc(db, "logistics_companies", def.logisticsId),
          {
            isSuspended: false,
            isBanned: false,
            banType: null,
            isActive: true,
            defaultStatus: "clear",
            defaultStrikeCount: 0,
            depositForfeited: false,
            depositPaid: true,
            depositBalance: restoredBalance,
            banReason: "",
            updatedAt: nowIso
          },
          { merge: true }
        );
        await setDoc(
          doc(db, "users", def.logisticsId),
          {
            isSuspended: false,
            isBanned: false,
            banType: null,
            defaultStatus: "clear",
            defaultStrikeCount: 0,
            depositForfeited: false,
            depositPaid: true,
            depositBalance: restoredBalance,
            updatedAt: nowIso
          },
          { merge: true }
        );
        await addDoc(collection(db, "notifications"), {
          userId: def.logisticsId,
          title: "Appeal Approved — Account Restored",
          message: `Your restitution appeal was approved by Admin. Your logistics account is now active again.${notes ? ` Note: ${notes}` : ""}`,
          type: "logistics",
          isRead: false,
          createdAt: nowIso
        });
      } else {
        await setDoc(
          doc(db, "logistics_companies", def.logisticsId),
          {
            isSuspended: true,
            isBanned: true,
            banType: "permanent",
            isActive: false,
            defaultStatus: "banned",
            updatedAt: nowIso
          },
          { merge: true }
        );
        await setDoc(
          doc(db, "users", def.logisticsId),
          {
            isSuspended: true,
            isBanned: true,
            banType: "permanent",
            defaultStatus: "banned",
            updatedAt: nowIso
          },
          { merge: true }
        );
      }

      void fetch("/api/logistics/resolve-appeal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          logisticsId: def.logisticsId,
          logisticsName: def.logisticsName,
          decision,
          adminNotes: notes
        })
      }).catch(() => {});

      showToastSuccess(
        decision === "approved_restored"
          ? "Logistics restitution verified and courier account restored."
          : "Permanent courier ban confirmed."
      );
    } catch (err: any) {
      setActionErrorMessage(err?.message || "Failed to resolve appeal.");
    } finally {
      setBusyDefaultId(null);
    }
  };

  // Build synthetic UserProfile entries for deleted archives not in active users
  const archivedAsUserProfiles = useMemo<UserProfile[]>(() => {
    const liveIds = new Set(users.map((u) => u.uid || u.id));
    return deletedArchives
      .filter((arch) => !liveIds.has(arch.uid || arch.id))
      .map((arch) => ({
        ...(arch.profile || ({} as UserProfile)),
        uid: arch.uid || arch.id,
        id: arch.uid || arch.id,
        uniqueCode: arch.userCode || getUserTagCode(arch.profile || arch.uid),
        userCode: arch.userCode,
        displayName: arch.displayName || arch.profile?.displayName || "Deleted User",
        username: arch.username || arch.profile?.username || "deleted",
        email: arch.email || arch.profile?.email || "",
        phoneNumber: arch.phoneNumber || arch.profile?.phoneNumber || "",
        schoolName: arch.schoolName || arch.profile?.schoolName || "",
        school: arch.schoolName || arch.profile?.school || "",
        state: arch.state || arch.profile?.state || "",
        role: ((arch.role as any) || arch.profile?.role || "buyer"),
        isVerified: Boolean(arch.profile?.isVerified),
        isSuspended: Boolean(arch.profile?.isSuspended),
        isDeleted: true,
        deletedAt: arch.deletedAt,
        deletedBy: arch.deletedBy,
        reportCount: Number(arch.profile?.reportCount || 0),
        createdAt: arch.profile?.createdAt || arch.deletedAt
      }));
  }, [users, deletedArchives]);

  const archivesByUid = useMemo(() => {
    const map = new Map<string, DeletedUserArchive>();
    deletedArchives.forEach((arch) => {
      const id = arch.uid || arch.id;
      if (id) map.set(id, arch);
    });
    return map;
  }, [deletedArchives]);

  // Live reactive dossier user & archive derived from selectedUserDetailId or fallback Firestore fetch
  const selectedUserForDetail = useMemo<UserProfile | null>(() => {
    if (!selectedUserDetailId) return fetchedDossierUser;
    const live = users.find((u) => (u.uid || u.id) === selectedUserDetailId);
    if (live) return live;
    const archived = archivedAsUserProfiles.find((u) => (u.uid || u.id) === selectedUserDetailId);
    if (archived) return archived;
    if (fetchedDossierUser && (fetchedDossierUser.uid || fetchedDossierUser.id) === selectedUserDetailId) {
      return fetchedDossierUser;
    }
    return fetchedDossierUser;
  }, [selectedUserDetailId, users, archivedAsUserProfiles, fetchedDossierUser]);

  const selectedUserDeletedArchive = useMemo<DeletedUserArchive | null>(() => {
    if (!selectedUserDetailId) return fetchedDossierArchive;
    return archivesByUid.get(selectedUserDetailId) || fetchedDossierArchive;
  }, [selectedUserDetailId, archivesByUid, fetchedDossierArchive]);

  const openUserDossier = async (
    identifier?: string | null,
    options?: {
      section?: DossierSectionId;
      search?: string;
      focusArea?: DossierFocusArea;
    }
  ) => {
    const clean = (identifier || "").trim();
    if (!clean || clean.toLowerCase() === "guest") {
      showToastError("No registered user account is linked to this entry.");
      return;
    }

    setDossierInitialSection(options?.section || "all");
    setDossierInitialSearch(options?.search || "");
    setDossierInitialFocusArea(options?.focusArea || "overview");

    const lower = clean.toLowerCase();
    const upper = clean.toUpperCase();

    const matchUser = (list: UserProfile[]) =>
      list.find((u) => {
        const uUid = (u.uid || u.id || "").trim();
        const uEmail = (u.email || "").trim().toLowerCase();
        const uCode = getUserTagCode(u).trim().toLowerCase();
        return uUid === clean || uEmail === lower || uCode === lower;
      });

    const localMatch = matchUser(users) || matchUser(archivedAsUserProfiles);
    if (localMatch) {
      const resolvedUid = localMatch.uid || localMatch.id || clean;
      setFetchedDossierUser(null);
      setFetchedDossierArchive(null);
      setLoadingDossierUser(false);
      setSelectedUserDetailId(resolvedUid);
      setIsDetailModalOpen(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    // Remote Firestore resolution for users outside initial 150-record window, deleted archives, emails, or logistics-only partners
    setIsDetailModalOpen(true);
    setLoadingDossierUser(true);
    setFetchedDossierUser(null);
    setFetchedDossierArchive(null);
    setSelectedUserDetailId(null);
    window.scrollTo({ top: 0, behavior: "smooth" });

    try {
      let resolvedUser: UserProfile | null = null;
      let resolvedArchive: DeletedUserArchive | null = null;

      // 1. Direct document ID lookup
      const [userSnap, archiveSnap, logisticsSnap] = await Promise.allSettled([
        getDoc(doc(db, "users", clean)),
        getDoc(doc(db, "deleted_user_archives", clean)),
        getDoc(doc(db, "logistics_companies", clean))
      ]);

      if (userSnap.status === "fulfilled" && userSnap.value.exists()) {
        resolvedUser = {
          id: userSnap.value.id,
          uid: userSnap.value.id,
          ...userSnap.value.data()
        } as unknown as UserProfile;
      }

      if (archiveSnap.status === "fulfilled" && archiveSnap.value.exists()) {
        resolvedArchive = {
          id: archiveSnap.value.id,
          uid: archiveSnap.value.id,
          ...archiveSnap.value.data()
        } as DeletedUserArchive;
      }

      // 2. Fallback query by email or userCode if direct doc ID didn't hit
      if (!resolvedUser && !resolvedArchive) {
        if (clean.includes("@")) {
          const [uByEmail, aByEmail, lByEmail] = await Promise.allSettled([
            getDocs(query(collection(db, "users"), where("email", "==", lower), limit(1))),
            getDocs(query(collection(db, "deleted_user_archives"), where("email", "==", lower), limit(1))),
            getDocs(query(collection(db, "logistics_companies"), where("email", "==", lower), limit(1)))
          ]);
          if (uByEmail.status === "fulfilled" && !uByEmail.value.empty) {
            const d = uByEmail.value.docs[0];
            resolvedUser = { id: d.id, uid: d.id, ...d.data() } as unknown as UserProfile;
          }
          if (aByEmail.status === "fulfilled" && !aByEmail.value.empty) {
            const d = aByEmail.value.docs[0];
            resolvedArchive = { id: d.id, uid: d.id, ...d.data() } as DeletedUserArchive;
          }
          if (!resolvedUser && lByEmail.status === "fulfilled" && !lByEmail.value.empty) {
            const d = lByEmail.value.docs[0];
            const lData = d.data() as any;
            resolvedUser = {
              id: d.id,
              uid: d.id,
              displayName: lData.companyName || lData.contactName || "Logistics Partner",
              businessName: lData.companyName,
              email: lData.email || "",
              phoneNumber: lData.phoneNumber || "",
              role: "logistics",
              state: "Logistics Partner",
              isVerified: Boolean(lData.isVerified),
              createdAt: lData.createdAt || new Date().toISOString(),
              bankDetails: lData.bankDetails
            } as unknown as UserProfile;
          }
        } else {
          const [uByCode, aByCode] = await Promise.allSettled([
            getDocs(query(collection(db, "users"), where("uniqueCode", "==", upper), limit(1))),
            getDocs(query(collection(db, "deleted_user_archives"), where("userCode", "==", upper), limit(1)))
          ]);
          if (uByCode.status === "fulfilled" && !uByCode.value.empty) {
            const d = uByCode.value.docs[0];
            resolvedUser = { id: d.id, uid: d.id, ...d.data() } as unknown as UserProfile;
          }
          if (aByCode.status === "fulfilled" && !aByCode.value.empty) {
            const d = aByCode.value.docs[0];
            resolvedArchive = { id: d.id, uid: d.id, ...d.data() } as DeletedUserArchive;
          }
        }
      }

      // 3. Fallback synthesis from logistics_companies direct ID or deleted archive
      if (!resolvedUser && logisticsSnap.status === "fulfilled" && logisticsSnap.value.exists()) {
        const d = logisticsSnap.value;
        const lData = d.data() as any;
        resolvedUser = {
          id: d.id,
          uid: d.id,
          displayName: lData.companyName || lData.contactName || "Logistics Partner",
          businessName: lData.companyName,
          email: lData.email || "",
          phoneNumber: lData.phoneNumber || "",
          role: "logistics",
          state: "Logistics Partner",
          isVerified: Boolean(lData.isVerified),
          createdAt: lData.createdAt || new Date().toISOString(),
          bankDetails: lData.bankDetails
        } as unknown as UserProfile;
      }

      if (!resolvedUser && resolvedArchive) {
        resolvedUser = {
          ...(resolvedArchive.profile || ({} as UserProfile)),
          uid: resolvedArchive.uid || resolvedArchive.id,
          id: resolvedArchive.uid || resolvedArchive.id,
          uniqueCode: resolvedArchive.userCode || getUserTagCode(resolvedArchive.profile || resolvedArchive.uid),
          userCode: resolvedArchive.userCode,
          displayName: resolvedArchive.displayName || resolvedArchive.profile?.displayName || "Deleted User",
          email: resolvedArchive.email || resolvedArchive.profile?.email || "",
          phoneNumber: resolvedArchive.phoneNumber || resolvedArchive.profile?.phoneNumber || "",
          role: ((resolvedArchive.role as any) || resolvedArchive.profile?.role || "buyer"),
          isDeleted: true,
          deletedAt: resolvedArchive.deletedAt,
          deletedBy: resolvedArchive.deletedBy
        } as UserProfile;
      }

      if (resolvedUser) {
        const finalUid = resolvedUser.uid || resolvedUser.id || clean;
        setFetchedDossierArchive(resolvedArchive);
        setFetchedDossierUser(resolvedUser);
        setSelectedUserDetailId(finalUid);
      } else {
        setIsDetailModalOpen(false);
        setSelectedUserDetailId(null);
        showToastError(`No registered Shopiversity account was found for "${clean}".`);
      }
    } catch (err: any) {
      setIsDetailModalOpen(false);
      setSelectedUserDetailId(null);
      showToastError(err?.message || "Failed to load user dossier.");
    } finally {
      setLoadingDossierUser(false);
    }
  };

  const handleNavigateAdminTarget = (target: DirectAdminTarget) => {
    if (target.type === "dossier" && target.uid) {
      void openUserDossier(target.uid, {
        section: target.section || "all",
        search: target.searchQuery || "",
        focusArea: target.focusArea || "overview",
      });
      return;
    }
    if (target.type === "admin_tab" && target.adminTab) {
      setIsDetailModalOpen(false);
      const validTab = target.adminTab as AdminTabId;
      setActiveTab(validTab);
      if (validTab === "users") {
        if (
          target.userCategoryFilter &&
          ["all", "buyer", "seller", "logistics", "admin", "deleted"].includes(target.userCategoryFilter)
        ) {
          setUserCategoryFilter(target.userCategoryFilter as any);
        }
        if (target.searchQuery !== undefined) {
          setUserSearchQuery(target.searchQuery);
        }
      } else if (validTab === "products") {
        setProductSearchQuery(target.searchQuery || "");
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  // Consume deep-link query params sent by Tommzy via WhatsApp (e.g. ?tab=admin&dossier=...&section=wishlisted)
  const consumedDeepLinkRef = React.useRef(false);
  useEffect(() => {
    if (consumedDeepLinkRef.current) return;
    const urlParams = new URLSearchParams(window.location.search);
    const dossierId = (urlParams.get("dossier") || "").trim();
    const adminTabParam = (urlParams.get("adminTab") || "").trim();
    const sectionParam = (urlParams.get("section") || "all").trim() as DossierSectionId;
    const focusParam = (urlParams.get("focus") || "overview").trim() as DossierFocusArea;
    const qParam = (urlParams.get("q") || "").trim();
    const userFilterParam = (urlParams.get("userFilter") || "").trim();
    const tommzyCallParam = urlParams.get("tommzyCall") === "1";

    if (dossierId || adminTabParam || tommzyCallParam) {
      consumedDeepLinkRef.current = true;
      if (tommzyCallParam) {
        setActiveTab("ai-assistant");
        setAutoStartTommzyCall(true);
      } else if (dossierId) {
        setActiveTab("ai-assistant");
        void openUserDossier(dossierId, {
          section: sectionParam || "all",
          search: qParam,
          focusArea: focusParam || "overview",
        });
      } else if (adminTabParam) {
        handleNavigateAdminTarget({
          type: "admin_tab",
          adminTab: adminTabParam,
          userCategoryFilter: userFilterParam || undefined,
          searchQuery: qParam || undefined,
          label: adminTabParam,
          urlPath: window.location.search,
        });
      }
    }
  }, []);

  // Filtered and Alphabetically Sorted Users (active + deleted archives)
  const processedUsers = useMemo(() => {
    let result: UserProfile[] = [];

    if (userCategoryFilter === "deleted") {
      result = [...archivedAsUserProfiles, ...users.filter((u) => u.isDeleted)];
    } else if (userCategoryFilter === "all") {
      result = [...users, ...archivedAsUserProfiles];
    } else {
      result = [...users];
      if (userCategoryFilter === "buyer") {
        result = result.filter(
          (u) => u.role === "buyer" || (!u.role && u.state !== "Logistics Partner")
        );
      } else if (userCategoryFilter === "seller") {
        result = result.filter((u) => u.role === "seller" || u.role === "both");
      } else if (userCategoryFilter === "logistics") {
        result = result.filter(
          (u) => u.state === "Logistics Partner" || u.role === "logistics"
        );
      } else if (userCategoryFilter === "admin") {
        result = result.filter((u) => u.role === "admin" || isAdminEmailAddress(u.email));
      }
    }

    if (userSearchQuery.trim()) {
      const q = userSearchQuery.toLowerCase().trim();
      result = result.filter((u) => {
        const name = (u.displayName || "").toLowerCase();
        const biz = (u.businessName || "").toLowerCase();
        const email = (u.email || "").toLowerCase();
        const code = getUserTagCode(u).toLowerCase();
        const uid = (u.uid || u.id || "").toLowerCase();
        const phone = (u.phoneNumber || u.phone || "").toLowerCase();
        const school = (u.schoolName || u.school || "").toLowerCase();
        return (
          name.includes(q) ||
          biz.includes(q) ||
          email.includes(q) ||
          code.includes(q) ||
          uid.includes(q) ||
          phone.includes(q) ||
          school.includes(q)
        );
      });
    }

    result.sort((a, b) => {
      const nameA = (a.displayName || a.email || "Unknown").toLowerCase();
      const nameB = (b.displayName || b.email || "Unknown").toLowerCase();
      if (userSortOrder === "asc") return nameA.localeCompare(nameB);
      if (userSortOrder === "desc") return nameB.localeCompare(nameA);
      const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return dateB - dateA;
    });

    return result;
  }, [users, archivedAsUserProfiles, userCategoryFilter, userSearchQuery, userSortOrder]);

  const showToastSuccess = (msg: string) => {
    setActionErrorMessage(null);
    setActionSuccessMessage(msg);
    setTimeout(() => setActionSuccessMessage(null), 4000);
  };

  const showToastError = (msg: string) => {
    setActionErrorMessage(msg);
    setTimeout(() => setActionErrorMessage(null), 5000);
  };

  const handleCopyCode = (code: string, id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    navigator.clipboard.writeText(code);
    setCopiedCodeId(id);
    setTimeout(() => setCopiedCodeId(null), 2000);
  };

  const handleToggleVerification = async (userId: string, currentStatus: boolean) => {
    if (!userId) return;
    setVerifyingUserId(userId);
    try {
      const nowIso = new Date().toISOString();
      const nextVerified = !currentStatus;
      const targetU =
        users.find((u: any) => (u.uid || u.id) === userId) ||
        archivedAsUserProfiles.find((u: any) => (u.uid || u.id) === userId) ||
        (fetchedDossierUser && (fetchedDossierUser.uid || fetchedDossierUser.id) === userId
          ? fetchedDossierUser
          : undefined);

      const userRef = doc(db, "users", userId);
      await setDoc(
        userRef,
        {
          uid: userId,
          isVerified: nextVerified,
          updatedAt: nowIso
        },
        { merge: true }
      );

      // Keep logistics_companies document verification in sync so Seller dispatch shows Verified badge
      try {
        const isLogisticsRole =
          targetU?.role === "logistics" || targetU?.state === "Logistics Partner";
        const logRef = doc(db, "logistics_companies", userId);
        const logSnap = await getDoc(logRef);
        if (isLogisticsRole || logSnap.exists()) {
          await setDoc(
            logRef,
            {
              isVerified: nextVerified,
              updatedAt: nowIso
            },
            { merge: true }
          );
        }
      } catch (logErr) {
        console.warn("Logistics verification sync skipped:", logErr);
      }

      // Update local state immediately for snappy badge/button toggle
      setUsers((prev) =>
        prev.map((u) => ((u.uid || u.id) === userId ? { ...u, isVerified: nextVerified } : u))
      );
      setFetchedDossierUser((prev) =>
        prev && (prev.uid || prev.id) === userId ? { ...prev, isVerified: nextVerified } : prev
      );

      if (nextVerified) {
        const isCourier = targetU?.role === "logistics" || targetU?.state === "Logistics Partner";
        void triggerTemplatedEmail({
          templateId: isCourier
            ? "logistics_account_approved"
            : "seller_application_approved",
          recipientEmail: targetU?.email,
          recipientUserId: userId,
          recipientRole: isCourier ? "logistics" : "seller",
          variables: {
            seller_name: targetU?.displayName || "Campus Vendor",
            store_name: targetU?.businessName || targetU?.displayName || "Vendor Store",
            courier_name:
              targetU?.businessName || targetU?.displayName || "Logistics Partner",
            campus_name: targetU?.campus || "University Campus"
          },
          idempotencyKey: `admin_verify_${userId}_${new Date().toISOString().slice(0, 10)}`
        });
      }

      showToastSuccess(
        `User verification status updated to ${nextVerified ? "Verified" : "Unverified"}`
      );
    } catch (err: any) {
      const msg = err?.message || "Failed to update verification status.";
      showToastError(msg);
      throw err;
    } finally {
      setVerifyingUserId(null);
    }
  };

  const handleApprovePayout = async (payout: any) => {
    setProcessingId(payout.id);
    try {
      const payoutRef = doc(db, "payoutRequests", payout.id);
      await updateDoc(payoutRef, {
        status: "approved",
        approvedAt: new Date().toISOString(),
        approvedBy: currentUser?.email || "Admin"
      });
      void triggerTemplatedEmail({
        templateId: "seller_payout_processing",
        recipientUserId: payout.sellerId,
        recipientRole: "seller",
        variables: {
          seller_name: payout.sellerName || "Campus Merchant",
          payout_id: payout.id,
          payout_amount: `NGN ${Number(payout.amount || 0).toLocaleString()}`,
          bank_account: payout.bankDetails?.bankName || "Settlement Bank"
        },
        idempotencyKey: `payout_approved_${payout.id}`
      });
      showToastSuccess(`Payout ₦${payout.amount.toLocaleString()} approved.`);
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, `payoutRequests/${payout.id}`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleConfirmRejectPayout = async (payout: any) => {
    const reason = rejectReasonInput.trim() || "Rejected by administrator";
    setProcessingId(payout.id);
    try {
      const payoutRef = doc(db, "payoutRequests", payout.id);
      await updateDoc(payoutRef, {
        status: "rejected",
        rejectionReason: reason,
        rejectedAt: new Date().toISOString(),
        rejectedBy: currentUser?.email || "Admin"
      });
      void triggerTemplatedEmail({
        templateId: "seller_payout_failed",
        recipientUserId: payout.sellerId,
        recipientRole: "seller",
        variables: {
          seller_name: payout.sellerName || "Campus Merchant",
          payout_id: payout.id,
          payout_amount: `NGN ${Number(payout.amount || 0).toLocaleString()}`,
          failure_reason: reason
        },
        idempotencyKey: `payout_rejected_${payout.id}`
      });
      setRejectingPayoutId(null);
      setRejectReasonInput("");
      showToastSuccess("Payout request rejected.");
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, `payoutRequests/${payout.id}`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleProcessTransfer = async (payout: any) => {
    setProcessingId(payout.id);
    try {
      const res = await fetch("/api/admin/process-transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payoutId: payout.id })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to process transfer");
      showToastSuccess(`Payout settled successfully! Ref: ${data.transferCode || "Done"}`);
    } catch (err: any) {
      showToastError(`Transfer Error: ${err.message}`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleRemoveProduct = async (product: Product) => {
    try {
      await deleteDoc(doc(db, "products", product.id));
      showToastSuccess(`Product "${product.name}" permanently deleted from marketplace.`);
    } catch (err: any) {
      handleFirestoreError(err, OperationType.DELETE, `products/${product.id}`);
    }
  };

  const [isPurgingOrphans, setIsPurgingOrphans] = useState(false);

  const usersById = useMemo(() => {
    const map = new Map<string, UserProfile>();
    users.forEach((u) => {
      const id = u.uid || u.id;
      if (id) map.set(id, u);
    });
    return map;
  }, [users]);

  const invalidMarketplaceProducts = useMemo(() => {
    if (users.length === 0) return [];
    return allProducts.filter((p) => {
      const seller = p.sellerId ? usersById.get(p.sellerId) : undefined;
      return !seller || !hasValidSellerStorefront(seller);
    });
  }, [allProducts, users.length, usersById]);

  const handlePurgeInvalidProducts = async () => {
    if (invalidMarketplaceProducts.length === 0 || isPurgingOrphans) return;
    setIsPurgingOrphans(true);
    try {
      let deletedCount = 0;
      for (const p of invalidMarketplaceProducts) {
        try {
          await deleteDoc(doc(db, "products", p.id));
          deletedCount++;
        } catch (err) {
          console.warn(`Failed to delete invalid product ${p.id}:`, err);
        }
      }
      showToastSuccess(
        `Deleted ${deletedCount} marketplace product${deletedCount === 1 ? "" : "s"} missing an active seller account or storefront.`
      );
    } finally {
      setIsPurgingOrphans(false);
    }
  };

  const handleDismissReport = async (reportId: string) => {
    try {
      await updateDoc(doc(db, "reports", reportId), {
        status: "dismissed",
        dismissedAt: new Date().toISOString(),
        dismissedBy: currentUser?.email || "Admin"
      });
      showToastSuccess("Report dismissed.");
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, `reports/${reportId}`);
    }
  };

  const handleResetUserStrikes = async (targetUser: UserProfile) => {
    const targetId = targetUser.uid || targetUser.id || "";
    try {
      await updateDoc(doc(db, "users", targetId), {
        chatViolationCount: 0,
        chatSuspendedUntil: null,
        productViolationCount: 0,
        productSuspendedUntil: null,
        strikeCount: 0,
        isSuspended: false,
        suspendedUntil: null
      });

      await addDoc(collection(db, "notifications"), {
        userId: targetId,
        title: "Moderation Penalties Cleared",
        message:
          "Your chat, listing, and account restrictions have been reset by an administrator. All platform features are unlocked.",
        type: "system",
        isRead: false,
        createdAt: new Date().toISOString()
      }).catch(() => {});

      showToastSuccess(
        `Cleared all strikes & restrictions for ${targetUser.displayName || targetUser.email}!`
      );
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetId}`);
    }
  };

  const handleUpdateUserRole = async (targetUser: UserProfile, newRole: string) => {
    const targetId = targetUser.uid || targetUser.id || "";
    try {
      const updatePayload: any = {
        role: newRole,
        activeRole: newRole === "seller" ? "seller" : "buyer",
        updatedAt: new Date().toISOString()
      };
      if (newRole === "logistics") {
        updatePayload.state = "Logistics Partner";
        updatePayload.role = "buyer";
      } else if (targetUser.state === "Logistics Partner") {
        updatePayload.state = "Active";
      }

      await updateDoc(doc(db, "users", targetId), updatePayload);

      await addDoc(collection(db, "notifications"), {
        userId: targetId,
        title: "Account Role Updated",
        message: `Your account role was updated to ${newRole.toUpperCase()} by the platform administrator.`,
        type: "system",
        isRead: false,
        createdAt: new Date().toISOString()
      }).catch(() => {});

      showToastSuccess(
        `Updated ${targetUser.displayName || "User"}'s role to ${newRole.toUpperCase()}`
      );
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetId}`);
    }
  };

  const handleSyncDeletedFirebaseAuthUsers = async () => {
    setIsSyncingAuth(true);
    setAuthSyncNotice(null);
    try {
      const candidateUids = users.map((u) => u.uid || u.id).filter(Boolean);
      const res = await fetch("/api/account/sync-firebase-auth-deletions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateUids })
      });
      const data = await res.json();

      if (data?.adminAuthUnavailable) {
        setAuthSyncNotice({
          type: "warning",
          message:
            "Active browser sessions already purge deleted Firebase Auth accounts automatically. Bulk offline sync requires FIREBASE_SERVICE_ACCOUNT configured on the server."
        });
        return;
      }

      if (!res.ok) {
        throw new Error(data?.error || "Failed to sync Firebase Auth users");
      }

      const deletedAuthUids: string[] = Array.isArray(data?.deletedAuthUids)
        ? data.deletedAuthUids
        : [];
      if (deletedAuthUids.length === 0) {
        setAuthSyncNotice({
          type: "success",
          message: "All website user profiles are already in sync with Firebase Authentication."
        });
        return;
      }

      let clientPurged = 0;
      for (const uid of deletedAuthUids) {
        const result = await cascadeDeleteUserAccount(uid, undefined, {
          skipAuthDelete: true,
          skipOrderGuards: true
        });
        if (result.success) clientPurged++;
      }

      const totalPurged = Math.max(Number(data?.serverPurgedCount || 0), clientPurged);
      showToastSuccess(`Purged ${totalPurged} stale account(s) synced with Auth.`);
      setAuthSyncNotice({
        type: "success",
        message: `Synced Firebase Authentication: archived and purged ${totalPurged} stale account(s).`
      });
    } catch (err: any) {
      setAuthSyncNotice({
        type: "warning",
        message: err?.message || "Could not complete Firebase Auth sync."
      });
    } finally {
      setIsSyncingAuth(false);
    }
  };

  // Metrics summary
  const totalGrossVolume = orders.reduce((sum, o) => sum + (o.totalPrice || 0), 0);
  const pendingPayoutsTotal = payouts
    .filter((p) => p.status === "pending")
    .reduce((sum, p) => sum + (p.amount || 0), 0);
  const buyerCount = users.filter(
    (u) => u.role === "buyer" || (!u.role && u.state !== "Logistics Partner")
  ).length;
  const sellerCount = users.filter((u) => u.role === "seller" || u.role === "both").length;
  const logisticsCount = users.filter(
    (u) => u.state === "Logistics Partner" || u.role === "logistics"
  ).length;
  const openInboxCount =
    inboxMessages.filter((m) => m.status === "open" || m.status === "unread").length +
    supportTickets.filter((t) => t.status !== "resolved").length;

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8 space-y-6 min-h-screen overflow-x-hidden">
      {/* Global Feedback Toasts */}
      {actionSuccessMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-600 text-white shadow-lg text-xs font-bold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{actionSuccessMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionSuccessMessage(null)}
            className="p-1 hover:bg-white/20 rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {actionErrorMessage && (
        <div className="p-3.5 rounded-xl bg-red-600 text-white shadow-lg text-xs font-bold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{actionErrorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionErrorMessage(null)}
            className="p-1 hover:bg-white/20 rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Full-Page User Dossier View OR Main Admin Workspace */}
      {isDetailModalOpen && loadingDossierUser ? (
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-12 text-center space-y-4">
          <Loader2 className="w-8 h-8 animate-spin text-orange-600 mx-auto" />
          <div className="space-y-1">
            <h3 className="text-base font-black text-slate-900 dark:text-white">
              Loading User Compliance Dossier...
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Retrieving full profile, verification media, orders, wishlist, and audit logs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsDetailModalOpen(false);
              setLoadingDossierUser(false);
              setSelectedUserDetailId(null);
              setFetchedDossierUser(null);
              setFetchedDossierArchive(null);
            }}
            className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
          >
            Cancel &amp; Back to Admin Dashboard
          </button>
        </div>
      ) : isDetailModalOpen && selectedUserForDetail ? (
        <AdminUserDetailModal
          isOpen={isDetailModalOpen}
          onClose={() => {
            setIsDetailModalOpen(false);
            setSelectedUserDetailId(null);
            setFetchedDossierUser(null);
            setFetchedDossierArchive(null);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          user={selectedUserForDetail}
          deletedArchive={selectedUserDeletedArchive}
          orders={orders}
          products={allProducts}
          userInteractions={userInteractions}
          onOpenSuspendModal={(u) => {
            setSelectedUserForSuspend(u);
            setIsSuspendModalOpen(true);
          }}
          onToggleVerification={handleToggleVerification}
          onModerationSuccess={showToastSuccess}
          initialSection={dossierInitialSection}
          initialSearch={dossierInitialSearch}
          initialFocusArea={dossierInitialFocusArea}
        />
      ) : (
        <>
          {/* Main Executive Header */}
          <div className="bg-slate-900 dark:bg-zinc-950 border border-slate-800 rounded-2xl p-4 sm:p-8 text-white shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-orange-600 rounded-xl">
                <ShieldCheck className="w-5 h-5 text-white" />
              </div>
              <span className="px-2.5 py-0.5 rounded-md bg-white/10 border border-white/15 text-orange-300 text-[11px] font-bold uppercase tracking-wider">
                Executive Command Center
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              Admin Operations &amp; User Intelligence
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
              Full user dossier analytics, AI record search, deleted account retention, live moderation controls, and mail desk forwarding.
            </p>
            {tommzySyncStatus?.ok && (
              <p className="text-[11px] text-emerald-300/95 font-semibold pt-0.5">
                Telegram Tommzy linked ({tommzyDirectMode ? "Dashboard Direct" : "Auto Fallback"}) • {tommzySyncStatus.usersCount ?? users.length} users · {tommzySyncStatus.productsCount ?? allProducts.length} products · {tommzySyncStatus.ordersCount ?? orders.length} orders · {tommzySyncStatus.payoutsCount ?? payouts.length} payouts
                {tommzySyncStatus.updatedAt ? ` • Synced ${new Date(tommzySyncStatus.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch sm:items-center gap-2 sm:gap-2.5 shrink-0 w-full lg:w-auto">
            <button
              type="button"
              onClick={async () => {
                const next = !tommzyDirectMode;
                const res = await setTommzyDashboardSourceMode(next);
                if (res.ok) {
                  setTommzyDirectMode(res.preferDashboardDirect);
                  setTommzySyncStatus((prev) => ({
                    ok: true,
                    ...(prev || {}),
                    preferDashboardDirect: res.preferDashboardDirect,
                    activeDataMode: res.activeDataMode,
                  }));
                }
              }}
              className={cn(
                "min-h-[42px] px-3 sm:px-3.5 py-2.5 rounded-xl font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer border transition-colors text-center",
                tommzyDirectMode
                  ? "bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500"
                  : "bg-white/10 hover:bg-white/15 text-slate-100 border-white/15"
              )}
              title="Toggle whether Telegram Tommzy reads directly from this Admin Dashboard snapshot instead of hitting Firebase quota"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">{tommzyDirectMode ? "Telegram Direct" : "Auto Fallback"}</span>
              <span className="hidden sm:inline">{tommzyDirectMode ? "Telegram: Dashboard Direct ON" : "Telegram: Auto Fallback"}</span>
            </button>
            <button
              type="button"
              disabled={tommzySyncingNow}
              onClick={async () => {
                setTommzySyncingNow(true);
                const snapshotInput = {
                  users,
                  deletedArchives,
                  products: allProducts,
                  orders,
                  userInteractions,
                  inboxMessages,
                  supportTickets,
                  payouts,
                  reports,
                  disputes,
                  moderationLogs,
                  logisticsCompanies,
                  logisticsDefaults,
                };
                saveAdminDashboardCache(snapshotInput);
                const status = await syncDashboardToTommzy(snapshotInput, {
                  preferDashboardDirect: tommzyDirectMode,
                });
                if (status.ok) {
                  setTommzySyncStatus(status);
                }
                setTommzySyncingNow(false);
              }}
              className="min-h-[42px] px-3 sm:px-3.5 py-2.5 bg-white/10 hover:bg-white/15 border border-white/15 text-white rounded-xl font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={cn("w-3.5 h-3.5 shrink-0", tommzySyncingNow && "animate-spin")} />
              <span className="truncate">{tommzySyncingNow ? "Syncing..." : "Sync Telegram"}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsSecurityRenewalOpen(true)}
              className={cn(
                "min-h-[42px] px-3 sm:px-4 py-2.5 bg-orange-600 hover:bg-orange-500 text-white rounded-xl font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer",
                !onBack && "col-span-2"
              )}
            >
              <KeyRound className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="truncate">Renew Keys</span>
            </button>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="min-h-[42px] px-3 sm:px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl font-semibold text-[11px] sm:text-xs flex items-center justify-center cursor-pointer"
              >
                Back to Market
              </button>
            )}
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 mt-5 sm:mt-6 pt-5 sm:pt-6 border-t border-white/10">
          <div className="p-3 rounded-xl bg-white/5 border border-white/10 min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">
              Accounts &amp; Archives
            </span>
            <p className="text-lg sm:text-2xl font-black text-white mt-0.5 tabular-nums truncate">
              {users.length + archivedAsUserProfiles.length}
            </p>
            <p className="text-[10px] sm:text-[11px] text-slate-300 tabular-nums truncate">
              {buyerCount} Buy · {sellerCount} Sell · {archivedAsUserProfiles.length} Del
            </p>
          </div>
          <div className="p-3 rounded-xl bg-white/5 border border-white/10 min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">
              Confirmed Orders
            </span>
            <p className="text-lg sm:text-2xl font-black text-white mt-0.5 tabular-nums truncate">
              {orders.length}
            </p>
            <p className="text-[10px] sm:text-[11px] text-emerald-400 font-semibold tabular-nums truncate">
              ₦{totalGrossVolume.toLocaleString()} Gross
            </p>
          </div>
          <div className="p-3 rounded-xl bg-white/5 border border-white/10 min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">
              Active Listings
            </span>
            <p className="text-lg sm:text-2xl font-black text-white mt-0.5 tabular-nums truncate">
              {allProducts.filter((p) => !p.isDeleted && !p.isDraft && p.status !== "draft").length}
            </p>
            <p className="text-[10px] sm:text-[11px] text-slate-300 tabular-nums truncate">
              {allProducts.filter((p) => p.isDeleted).length} deleted
            </p>
          </div>
          <div className="p-3 rounded-xl bg-white/5 border border-white/10 min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">
              Pending Payouts
            </span>
            <p className="text-lg sm:text-2xl font-black text-amber-400 mt-0.5 tabular-nums truncate">
              ₦{pendingPayoutsTotal.toLocaleString()}
            </p>
            <p className="text-[10px] sm:text-[11px] text-amber-200 tabular-nums truncate">
              {payouts.filter((p) => p.status === "pending").length} waiting
            </p>
          </div>
        </div>
      </div>

      {/* Dashboard Section Selector Dropdown */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 flex items-center justify-center shrink-0">
            <Filter className="w-4 h-4" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Admin Workspace View
            </p>
            <p className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
              Choose a module below to inspect metrics, users, AI search, or escrow
            </p>
          </div>
        </div>
        <div className="relative w-full sm:w-80">
          <select
            aria-label="Admin Dashboard Section"
            value={activeTab}
            onChange={(e) => setActiveTab(e.target.value as AdminTabId)}
            className="w-full min-h-[44px] appearance-none pl-4 pr-10 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/40 cursor-pointer"
          >
            <option value="analytics">Analytics &amp; Revenue Overview</option>
            <option value="users">User Directory ({users.length + archivedAsUserProfiles.length})</option>
            <option value="logistics-defaults">
              Courier Defaults &amp; Forfeitures ({logisticsDefaults.filter((d) => d.status !== "settled" && d.status !== "appealed_resolved").length})
            </option>
            <option value="ai-assistant">Tommzy AI Intelligence &amp; WhatsApp</option>
            <option value="inbox">Mail Desk Inbox ({openInboxCount})</option>
            <option value="products">Products Catalog ({allProducts.length})</option>
            <option value="one-dollar">One Dollar ($1) Listings</option>
            <option value="payouts">Payout Requests ({payouts.filter((p) => p.status === "pending").length})</option>
            <option value="reports">User Reports ({reports.filter((r) => r.status !== "dismissed").length})</option>
            <option value="moderation">Contact Moderation Logs ({moderationLogs.length})</option>
            <option value="escrowpay">EscrowPay Ledger</option>
            <option value="email">Brevo Email Gateway</option>
          </select>
          <ChevronDown className="w-4 h-4 text-slate-500 dark:text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {/* TAB: ANALYTICS */}
      {activeTab === "analytics" && (
        <AdminAnalyticsCharts orders={orders} products={allProducts} />
      )}

      {/* TAB: AI INTELLIGENCE (TOMMZY) */}
      {activeTab === "ai-assistant" && (
        <AdminAiAssistantPanel
          currentUser={currentUser}
          users={users}
          deletedArchives={deletedArchives}
          orders={orders}
          products={allProducts}
          userInteractions={userInteractions}
          reports={reports}
          disputes={disputes}
          logisticsCompanies={logisticsCompanies}
          logisticsDefaults={logisticsDefaults}
          moderationLogs={moderationLogs}
          payouts={payouts}
          supportTickets={supportTickets}
          inboxMessages={inboxMessages}
          onInspectUserById={openUserDossier}
          onNavigateAdminTarget={handleNavigateAdminTarget}
          autoStartCall={autoStartTommzyCall}
        />
      )}

      {/* TAB: MAIL DESK INBOX */}
      {activeTab === "inbox" && (
        <AdminMailInboxTab
          inboxMessages={inboxMessages}
          supportTickets={supportTickets}
          onInspectUserById={openUserDossier}
        />
      )}

      {/* TAB: USER DIRECTORY */}
      {activeTab === "users" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-zinc-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-zinc-800 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="relative w-full sm:w-72">
                <select
                  aria-label="Filter users by account category"
                  value={userCategoryFilter}
                  onChange={(e) => setUserCategoryFilter(e.target.value as any)}
                  className="w-full appearance-none pl-3.5 pr-9 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/40 cursor-pointer"
                >
                  <option value="all">All Users ({users.length + archivedAsUserProfiles.length})</option>
                  <option value="buyer">Buyers ({buyerCount})</option>
                  <option value="seller">Sellers ({sellerCount})</option>
                  <option value="logistics">Logistics ({logisticsCount})</option>
                  <option value="deleted">Deleted Accounts ({archivedAsUserProfiles.length + users.filter((u) => u.isDeleted).length})</option>
                  <option value="admin">Admins ({users.filter((u) => u.role === "admin" || isAdminEmailAddress(u.email)).length})</option>
                </select>
                <ChevronDown className="w-4 h-4 text-slate-500 dark:text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSyncDeletedFirebaseAuthUsers}
                  disabled={isSyncingAuth}
                  className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-900 dark:bg-zinc-800 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={cn("w-3.5 h-3.5", isSyncingAuth && "animate-spin")} />
                  <span>{isSyncingAuth ? "Syncing..." : "Sync Auth"}</span>
                </button>

                <div className="flex items-center gap-1 bg-slate-100 dark:bg-zinc-800 p-1 rounded-lg">
                  {[
                    { id: "asc", label: "A-Z", icon: SortAsc },
                    { id: "desc", label: "Z-A", icon: SortDesc },
                    { id: "recent", label: "Recent", icon: Clock }
                  ].map((s) => {
                    const Icon = s.icon;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setUserSortOrder(s.id as any)}
                        className={cn(
                          "px-2.5 py-1 rounded text-xs font-bold flex items-center gap-1 cursor-pointer",
                          userSortOrder === s.id
                            ? "bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow-sm"
                            : "text-slate-600 dark:text-zinc-400"
                        )}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{s.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {authSyncNotice && (
              <div
                className={cn(
                  "p-3 rounded-xl text-xs font-medium flex items-start justify-between gap-2 border",
                  authSyncNotice.type === "success"
                    ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800"
                    : "bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800"
                )}
              >
                <span>{authSyncNotice.message}</span>
                <button
                  type="button"
                  onClick={() => setAuthSyncNotice(null)}
                  className="p-0.5 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={userSearchQuery}
                onChange={(e) => setUserSearchQuery(e.target.value)}
                placeholder="Search by User ID (USR-...), name, email, phone, or school..."
                className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-orange-500/40 outline-none"
              />
              {userSearchQuery && (
                <button
                  type="button"
                  onClick={() => setUserSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="p-12 text-center text-xs text-slate-500 dark:text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-orange-600" />
              Loading directory...
            </div>
          ) : (
            <>
              {/* Android / Mobile Card Layout (< md) */}
              <div className="md:hidden space-y-3">
                {processedUsers.map((u, idx) => {
                  const uid = u.uid || u.id || "";
                  const uniqueCode = getUserTagCode(u);
                  const isArchived = Boolean(u.isDeleted);
                  const isSuspended = Boolean(u.isSuspended);
                  const isPermanent = !u.suspendedUntil || u.banType === "permanent";
                  const isExpired =
                    u.suspendedUntil && new Date(u.suspendedUntil).getTime() <= Date.now();
                  return (
                    <div
                      key={`mob-user-${uid}-${idx}`}
                      onClick={() => openUserDossier(uid)}
                      className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 space-y-3 cursor-pointer active:scale-[0.99] transition-transform"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={resolveSafeImageSrc(u.photoURL, buildAvatarFallbackSvg(u.displayName || "User", "#ea580c"))}
                            alt=""
                            className="w-11 h-11 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-zinc-700"
                            onError={(e) => handleSafeImageError(e, { avatarName: u.displayName || "User" })}
                            referrerPolicy="no-referrer"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {u.displayName || "Unnamed User"}
                            </p>
                            <p className="text-xs text-slate-600 dark:text-zinc-400 truncate">
                              {u.email || "No email"}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span className="font-mono text-[11px] font-bold text-orange-600 dark:text-orange-400">
                                {uniqueCode}
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                                · {u.state === "Logistics Partner" ? "Logistics" : u.role || "Buyer"}
                              </span>
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isArchived ? (
                            <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 text-[10px] font-bold uppercase">
                              Deleted Archive
                            </span>
                          ) : isSuspended && !isExpired ? (
                            <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 text-[10px] font-bold uppercase">
                              {isPermanent ? "Banned" : "Suspended"}
                            </span>
                          ) : u.isHibernated ? (
                            <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 text-[10px] font-bold uppercase">
                              Hibernated
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px] font-bold uppercase">
                              Active
                            </span>
                          )}
                          {u.isVerified && (
                            <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 text-[10px] font-bold">
                              Verified
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {!isArchived && (
                            <button
                              type="button"
                              disabled={verifyingUserId === uid}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleToggleVerification(uid, Boolean(u.isVerified));
                              }}
                              className={cn(
                                "px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer border disabled:opacity-50",
                                u.isVerified
                                  ? "border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-700 dark:text-zinc-200"
                                  : "border-blue-600 bg-blue-600 text-white"
                              )}
                            >
                              {verifyingUserId === uid
                                ? "..."
                                : u.isVerified
                                ? "Unverify"
                                : "Verify"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void openUserDossier(uid);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
                          >
                            Open Dossier
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {processedUsers.length === 0 && (
                  <div className="p-10 text-center text-xs text-slate-500 dark:text-zinc-400 bg-white dark:bg-zinc-900 rounded-xl border border-slate-200 dark:border-zinc-800">
                    No user accounts matched your filter or search.
                  </div>
                )}
              </div>

              {/* Desktop Table Layout (>= md) */}
              <div className="hidden md:block bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-zinc-800 text-[10px] font-bold text-slate-500 uppercase tracking-wider bg-slate-50 dark:bg-zinc-950">
                        <th className="px-5 py-3.5">User &amp; Profile</th>
                        <th className="px-5 py-3.5">User ID Tag</th>
                        <th className="px-5 py-3.5">Role</th>
                        <th className="px-5 py-3.5">Status</th>
                        <th className="px-5 py-3.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-800 text-sm">
                      {processedUsers.map((u, uIdx) => {
                        const uid = u.uid || u.id || "";
                        const uniqueCode = getUserTagCode(u);
                        const isArchived = Boolean(u.isDeleted);
                        const isSuspended = Boolean(u.isSuspended);
                        const isPermanent = !u.suspendedUntil || u.banType === "permanent";
                        const isExpired =
                          u.suspendedUntil &&
                          new Date(u.suspendedUntil).getTime() <= Date.now();
                        const suspensionExpiry = u.suspendedUntil
                          ? new Date(u.suspendedUntil).toLocaleString(undefined, {
                              dateStyle: "short",
                              timeStyle: "short"
                            })
                          : null;

                        return (
                          <tr
                            key={`adm-user-${uid}-${uIdx}`}
                            onClick={() => openUserDossier(uid)}
                            className="hover:bg-slate-50 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer"
                          >
                            <td className="px-5 py-4">
                              <div className="flex items-center gap-3">
                                <img
                                  src={resolveSafeImageSrc(u.photoURL, buildAvatarFallbackSvg(u.displayName || "User", "#ea580c"))}
                                  alt=""
                                  className="w-10 h-10 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-zinc-700"
                                  onError={(e) => handleSafeImageError(e, { avatarName: u.displayName || "User" })}
                                  referrerPolicy="no-referrer"
                                />
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-900 dark:text-white truncate">
                                    {u.displayName || "Unnamed User"}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                                    {u.email || "No email"}
                                  </p>
                                  {(u.schoolName || u.school) && (
                                    <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5 truncate">
                                      <Building2 className="w-3 h-3 shrink-0" />
                                      {u.schoolName || u.school}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </td>

                            <td className="px-5 py-4">
                              <div
                                onClick={(e) => handleCopyCode(uniqueCode, uid, e)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 font-mono text-xs font-bold text-slate-900 dark:text-white cursor-pointer"
                              >
                                <span>{uniqueCode}</span>
                                {copiedCodeId === uid ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                                )}
                              </div>
                            </td>

                            <td
                              className="px-5 py-4"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {isArchived ? (
                                <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300">
                                  {u.role || "Archived"}
                                </span>
                              ) : (
                                <select
                                  value={
                                    u.state === "Logistics Partner"
                                      ? "logistics"
                                      : u.role || "buyer"
                                  }
                                  onChange={(e) => handleUpdateUserRole(u, e.target.value)}
                                  className="px-2.5 py-1 rounded-lg text-xs font-bold border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 outline-none cursor-pointer"
                                >
                                  <option value="buyer">Buyer</option>
                                  <option value="seller">Seller</option>
                                  <option value="logistics">Logistics</option>
                                  <option value="admin">Admin</option>
                                </select>
                              )}
                            </td>

                            <td className="px-5 py-4">
                              <div className="space-y-1">
                                {isArchived ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-[11px] font-bold">
                                    <Trash2 className="w-3 h-3" />
                                    Deleted Archive
                                  </span>
                                ) : isSuspended && !isExpired ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-[11px] font-bold">
                                    <ShieldAlert className="w-3 h-3" />
                                    {isPermanent
                                      ? "Permanently Banned"
                                      : `Suspended (${suspensionExpiry})`}
                                  </span>
                                ) : u.isHibernated ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold">
                                    Hibernated
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                                    <CheckCircle className="w-3 h-3" />
                                    Active
                                  </span>
                                )}
                                <div>
                                  {u.isVerified ? (
                                    <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                                      Verified
                                    </span>
                                  ) : (
                                    <span className="text-[11px] text-slate-400">
                                      Unverified
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>

                            <td
                              className="px-5 py-4 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex items-center justify-end gap-2">
                                {!isArchived &&
                                  (u.isSuspended ||
                                    (u as any).chatViolationCount > 0 ||
                                    (u as any).productViolationCount > 0) && (
                                    <button
                                      type="button"
                                      onClick={() => handleResetUserStrikes(u)}
                                      className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold cursor-pointer"
                                    >
                                      Clear Strikes
                                    </button>
                                  )}
                                {!isArchived && (
                                  <button
                                    type="button"
                                    disabled={verifyingUserId === uid}
                                    onClick={() =>
                                      void handleToggleVerification(uid, Boolean(u.isVerified))
                                    }
                                    className={cn(
                                      "px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer disabled:opacity-50",
                                      u.isVerified
                                        ? "border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 hover:bg-slate-50"
                                        : "border-blue-600 bg-blue-600 hover:bg-blue-700 text-white"
                                    )}
                                  >
                                    {verifyingUserId === uid
                                      ? "Updating..."
                                      : u.isVerified
                                      ? "Revoke Verify"
                                      : "Verify"}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void openUserDossier(uid)}
                                  className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
                                >
                                  Dossier &amp; Controls
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {processedUsers.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-12 text-center text-xs text-slate-500">
                            No users matched your search or filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB: PRODUCTS */}
      {activeTab === "products" && (() => {
        const cleanProdQ = productSearchQuery.trim().toLowerCase();
        const filteredCatalogProducts = cleanProdQ
          ? allProducts.filter((p) => {
              const hay = `${p.name || ""} ${p.category || ""} ${p.sellerName || ""} ${p.id || ""}`.toLowerCase();
              return hay.includes(cleanProdQ);
            })
          : allProducts;
        return (
        <div className="space-y-4">
          <div className="bg-white dark:bg-zinc-900 p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 flex items-center gap-2.5">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={productSearchQuery}
              onChange={(e) => setProductSearchQuery(e.target.value)}
              placeholder="Search catalog products by name, category, or seller..."
              className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none"
            />
            {productSearchQuery && (
              <button
                type="button"
                onClick={() => setProductSearchQuery("")}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {invalidMarketplaceProducts.length > 0 && (
            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs sm:text-sm font-bold text-red-900 dark:text-red-200">
                    {invalidMarketplaceProducts.length} Orphaned Product(s) Detected
                  </h4>
                  <p className="text-xs text-red-700 dark:text-red-300">
                    Listings missing an active seller account or valid storefront.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isPurgingOrphans}
                onClick={handlePurgeInvalidProducts}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
              >
                {isPurgingOrphans ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <XCircle className="w-4 h-4" />
                )}
                Delete All ({invalidMarketplaceProducts.length})
              </button>
            </div>
          )}

          {/* Mobile Cards (< md) */}
          <div className="md:hidden space-y-3">
            {filteredCatalogProducts.map((p, idx) => {
              const sellerObj = p.sellerId ? usersById.get(p.sellerId) : undefined;
              const sellerTag = formatEntityTag(
                p.sellerId,
                p.sellerName || sellerObj?.displayName,
                sellerObj?.uniqueCode
              );
              return (
                <div
                  key={`mob-prod-${p.id}-${idx}`}
                  className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-3.5 space-y-3"
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={resolveSafeImageSrc(p.imageUrl, "/placeholder-product.png")}
                      alt=""
                      className="w-12 h-12 rounded-lg object-cover bg-slate-100 dark:bg-zinc-800 shrink-0"
                      onError={(e) => handleSafeImageError(e, { localFallback: "/placeholder-product.png", fallbackLabel: p.name })}
                      referrerPolicy="no-referrer"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {p.name}
                      </p>
                      <button
                        type="button"
                        onClick={() => openUserDossier(p.sellerId)}
                        className="text-xs text-orange-600 dark:text-orange-400 font-mono font-semibold hover:underline truncate block text-left cursor-pointer"
                      >
                        {sellerTag}
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-zinc-800">
                    <div>
                      <span className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                        ₦{Number(p.price || 0).toLocaleString()}
                      </span>
                      <span className="text-[11px] text-slate-500 ml-2">{p.category}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveProduct(p)}
                      className="px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 text-xs font-bold cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table (>= md) */}
          <div className="hidden md:block bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-zinc-800 text-[10px] font-bold text-slate-500 uppercase tracking-wider bg-slate-50 dark:bg-zinc-950">
                    <th className="px-5 py-3.5">Product</th>
                    <th className="px-5 py-3.5">Seller Tag</th>
                    <th className="px-5 py-3.5">Category</th>
                    <th className="px-5 py-3.5">Price</th>
                    <th className="px-5 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800 text-sm">
                  {filteredCatalogProducts.map((p, pIdx) => {
                    const sellerObj =
                      users.length > 0 && p.sellerId ? usersById.get(p.sellerId) : undefined;
                    const sellerTag = formatEntityTag(
                      p.sellerId,
                      p.sellerName || sellerObj?.displayName,
                      sellerObj?.uniqueCode
                    );
                    return (
                      <tr
                        key={`adm-prod-${p.id}-${pIdx}`}
                        className="hover:bg-slate-50 dark:hover:bg-zinc-800/40"
                      >
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <img
                              src={resolveSafeImageSrc(p.imageUrl, "/placeholder-product.png")}
                              alt=""
                              className="w-10 h-10 rounded-lg object-cover bg-slate-100 shrink-0"
                              onError={(e) => handleSafeImageError(e, { localFallback: "/placeholder-product.png", fallbackLabel: p.name })}
                              referrerPolicy="no-referrer"
                            />
                            <span className="font-bold text-slate-900 dark:text-white">
                              {p.name}
                            </span>
                          </div>
                        </td>
                        <td className="px-5 py-4 text-xs">
                          <button
                            type="button"
                            onClick={() => openUserDossier(p.sellerId)}
                            className="font-mono font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                          >
                            {sellerTag}
                          </button>
                        </td>
                        <td className="px-5 py-4">
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[11px] font-semibold text-slate-600 dark:text-zinc-300">
                            {p.category}
                          </span>
                        </td>
                        <td className="px-5 py-4 font-bold text-slate-900 dark:text-white tabular-nums">
                          ₦{Number(p.price || 0).toLocaleString()}
                        </td>
                        <td className="px-5 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleRemoveProduct(p)}
                            className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 dark:bg-red-950/40 dark:text-red-300 rounded-lg text-xs font-bold cursor-pointer"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        );
      })()}

      {/* TAB: PAYOUTS */}
      {activeTab === "payouts" && (
        <div className="space-y-3">
          {/* Mobile Cards */}
          <div className="md:hidden space-y-3">
            {payouts.map((payout, idx) => {
              const sellerObj = payout.sellerId ? usersById.get(payout.sellerId) : undefined;
              const sellerTag = formatEntityTag(
                payout.sellerId,
                payout.sellerName || sellerObj?.displayName,
                sellerObj?.uniqueCode
              );
              return (
                <div
                  key={`mob-pay-${payout.id}-${idx}`}
                  className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => openUserDossier(payout.sellerId)}
                        className="font-mono text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline truncate block cursor-pointer"
                      >
                        {sellerTag}
                      </button>
                      <p className="text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
                        ₦{Number(payout.amount || 0).toLocaleString()}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {payout.bankDetails?.bankName} · {payout.bankDetails?.accountNumber}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300">
                      {payout.status}
                    </span>
                  </div>
                  {payout.status === "pending" && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleApprovePayout(payout)}
                        disabled={processingId === payout.id}
                        className="flex-1 py-2 bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-lg text-xs font-bold cursor-pointer"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectingPayoutId(payout.id);
                          setRejectReasonInput("");
                        }}
                        className="flex-1 py-2 border border-red-300 text-red-600 rounded-lg text-xs font-bold cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                  {rejectingPayoutId === payout.id && (
                    <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                      <input
                        type="text"
                        value={rejectReasonInput}
                        onChange={(e) => setRejectReasonInput(e.target.value)}
                        placeholder="Rejection reason..."
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-xs"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleConfirmRejectPayout(payout)}
                          className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Confirm Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejectingPayoutId(null)}
                          className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-zinc-800 text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                  {payout.status === "approved" && (
                    <button
                      type="button"
                      onClick={() => handleProcessTransfer(payout)}
                      disabled={processingId === payout.id}
                      className="w-full py-2 bg-orange-600 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      Pay Out Now
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-zinc-800 text-[10px] font-bold text-slate-500 uppercase tracking-wider bg-slate-50 dark:bg-zinc-950">
                    <th className="px-5 py-3.5">Seller Tag</th>
                    <th className="px-5 py-3.5">Amount</th>
                    <th className="px-5 py-3.5">Bank Details</th>
                    <th className="px-5 py-3.5">Status</th>
                    <th className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800 text-sm">
                  {payouts.map((payout, pIdx) => {
                    const sellerObj = payout.sellerId
                      ? usersById.get(payout.sellerId)
                      : undefined;
                    const sellerTag = formatEntityTag(
                      payout.sellerId,
                      payout.sellerName || sellerObj?.displayName,
                      sellerObj?.uniqueCode
                    );
                    return (
                      <tr
                        key={`adm-payout-${payout.id}-${pIdx}`}
                        className="hover:bg-slate-50 dark:hover:bg-zinc-800/40"
                      >
                        <td className="px-5 py-4">
                          <button
                            type="button"
                            onClick={() => openUserDossier(payout.sellerId)}
                            className="font-mono text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                          >
                            {sellerTag}
                          </button>
                        </td>
                        <td className="px-5 py-4 tabular-nums">
                          <span className="font-black text-slate-900 dark:text-white">
                            ₦{Number(payout.amount || 0).toLocaleString()}
                          </span>
                          <p className="text-[11px] text-slate-500">
                            {new Date(payout.createdAt).toLocaleDateString()}
                          </p>
                        </td>
                        <td className="px-5 py-4 text-xs">
                          <p className="font-bold text-slate-800 dark:text-zinc-200">
                            {payout.bankDetails?.accountName}
                          </p>
                          <p className="text-slate-500">
                            {payout.bankDetails?.bankName} · {payout.bankDetails?.accountNumber}
                          </p>
                        </td>
                        <td className="px-5 py-4">
                          <span
                            className={cn(
                              "px-2.5 py-0.5 rounded text-[11px] font-bold uppercase",
                              payout.status === "paid"
                                ? "bg-emerald-100 text-emerald-700"
                                : payout.status === "approved"
                                ? "bg-blue-100 text-blue-700"
                                : payout.status === "rejected"
                                ? "bg-red-100 text-red-700"
                                : "bg-amber-100 text-amber-700"
                            )}
                          >
                            {payout.status}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <div className="flex flex-col items-end gap-2">
                            <div className="flex items-center gap-2">
                              {payout.status === "pending" && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleApprovePayout(payout)}
                                    disabled={processingId === payout.id}
                                    className="px-3 py-1.5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRejectingPayoutId(payout.id);
                                      setRejectReasonInput("");
                                    }}
                                    disabled={processingId === payout.id}
                                    className="p-1.5 border border-red-200 text-red-600 rounded-lg hover:bg-red-50 cursor-pointer"
                                  >
                                    <XCircle className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                              {payout.status === "approved" && (
                                <button
                                  type="button"
                                  onClick={() => handleProcessTransfer(payout)}
                                  disabled={processingId === payout.id}
                                  className="px-3.5 py-1.5 bg-orange-600 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                  {processingId === payout.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Wallet className="w-3.5 h-3.5" />
                                  )}
                                  Pay Out
                                </button>
                              )}
                            </div>
                            {rejectingPayoutId === payout.id && (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={rejectReasonInput}
                                  onChange={(e) => setRejectReasonInput(e.target.value)}
                                  placeholder="Reason..."
                                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleConfirmRejectPayout(payout)}
                                  className="px-2.5 py-1 rounded bg-red-600 text-white text-xs font-bold cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRejectingPayoutId(null)}
                                  className="px-2 py-1 rounded bg-slate-200 dark:bg-zinc-700 text-xs cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB: REPORTS */}
      {activeTab === "reports" && (
        <div className="space-y-3">
          {/* Mobile Cards */}
          <div className="md:hidden space-y-3">
            {reports.map((r, rIdx) => {
              const reportedTargetId = r.reportedUserId || r.vendorId;
              const reportedUser = users.find((u) => (u.uid || u.id) === reportedTargetId);
              const reporterUser = users.find((u) => (u.uid || u.id) === r.reporterId);
              const reportedTag = formatEntityTag(
                reportedTargetId,
                r.reportedUserName || r.vendorName || reportedUser?.displayName,
                reportedUser?.uniqueCode
              );
              const reporterTag = formatEntityTag(
                r.reporterId,
                r.reporterName || reporterUser?.displayName,
                reporterUser?.uniqueCode
              );
              const isDismissed = r.status === "dismissed";
              return (
                <div
                  key={`mob-rep-${r.id}-${rIdx}`}
                  className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs font-bold">
                      {r.reason}
                    </span>
                    {!isDismissed && (
                      <button
                        type="button"
                        onClick={() => handleDismissReport(r.id)}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
                      >
                        Dismiss
                      </button>
                    )}
                  </div>
                  <div className="text-xs space-y-1">
                    <p className="text-slate-700 dark:text-zinc-300">
                      Reported:{" "}
                      <button
                        type="button"
                        onClick={() => openUserDossier(reportedTargetId)}
                        className="font-mono font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                      >
                        {reportedTag}
                      </button>
                    </p>
                    <p className="text-slate-600 dark:text-zinc-400">
                      Reporter:{" "}
                      <button
                        type="button"
                        onClick={() => openUserDossier(r.reporterId)}
                        className="font-mono font-semibold hover:underline cursor-pointer"
                      >
                        {reporterTag}
                      </button>
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-zinc-800 text-[10px] font-bold text-slate-500 uppercase tracking-wider bg-slate-50 dark:bg-zinc-950">
                    <th className="px-5 py-3.5">Reason</th>
                    <th className="px-5 py-3.5">Reported User</th>
                    <th className="px-5 py-3.5">Reporter</th>
                    <th className="px-5 py-3.5">Date</th>
                    <th className="px-5 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800 text-sm">
                  {reports.map((r, rIdx) => {
                    const reportedTargetId = r.reportedUserId || r.vendorId;
                    const reportedUser = users.find((u) => (u.uid || u.id) === reportedTargetId);
                    const reporterUser = users.find((u) => (u.uid || u.id) === r.reporterId);
                    const reportedTag = formatEntityTag(
                      reportedTargetId,
                      r.reportedUserName || r.vendorName || reportedUser?.displayName,
                      reportedUser?.uniqueCode
                    );
                    const reporterTag = formatEntityTag(
                      r.reporterId,
                      r.reporterName || reporterUser?.displayName,
                      reporterUser?.uniqueCode
                    );
                    const isDismissed = r.status === "dismissed";

                    return (
                      <tr
                        key={`adm-report-${r.id}-${rIdx}`}
                        className="hover:bg-slate-50 dark:hover:bg-zinc-800/40"
                      >
                        <td className="px-5 py-4 text-xs font-bold text-red-600 dark:text-red-400">
                          {r.reason}
                        </td>
                        <td className="px-5 py-4 text-xs">
                          <button
                            type="button"
                            onClick={() => openUserDossier(reportedTargetId)}
                            className="font-mono font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                          >
                            {reportedTag}
                          </button>
                        </td>
                        <td className="px-5 py-4 text-xs">
                          <button
                            type="button"
                            onClick={() => openUserDossier(r.reporterId)}
                            className="font-mono font-semibold text-slate-700 dark:text-zinc-300 hover:underline cursor-pointer"
                          >
                            {reporterTag}
                          </button>
                        </td>
                        <td className="px-5 py-4 text-xs text-slate-500 tabular-nums">
                          {new Date(r.createdAt).toLocaleString()}
                        </td>
                        <td className="px-5 py-4 text-right">
                          {!isDismissed ? (
                            <button
                              type="button"
                              onClick={() => handleDismissReport(r.id)}
                              className="px-3 py-1.5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-lg text-xs font-bold cursor-pointer"
                            >
                              Dismiss
                            </button>
                          ) : (
                            <span className="text-[11px] font-bold text-slate-400 uppercase">
                              Dismissed
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {reports.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-xs text-slate-500">
                        No reports in queue.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB: CONTACT MODERATION LOGS */}
      {activeTab === "moderation" && (
        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 sm:p-6 border border-slate-200 dark:border-zinc-800 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-4">
            <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-red-500" />
              Contact Protection Logs
            </h2>
            <span className="px-3 py-1 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 rounded-lg text-xs font-bold">
              {moderationLogs.length} Blocked
            </span>
          </div>

          {moderationLogs.length === 0 ? (
            <p className="text-center py-10 text-xs text-slate-500">
              No blocked contact attempts logged yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {moderationLogs.map((log, lIdx) => {
                const senderTag = formatEntityTag(log.senderId, log.senderName);
                return (
                  <div
                    key={`sec-log-${log.id || lIdx}-${lIdx}`}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-800/50 border border-slate-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => openUserDossier(log.senderId)}
                        className="font-mono font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                      >
                        {senderTag}
                      </button>
                      <p className="font-mono text-slate-700 dark:text-zinc-300 break-words">
                        {log.contentSnippet}
                      </p>
                    </div>
                    <div className="text-left sm:text-right shrink-0">
                      <span className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-[10px] font-bold">
                        {log.reason || "Contact info blocked"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB: BREVO EMAIL ENGINE */}
      {activeTab === "email" && <AdminEmailBrevoSettings />}

      {/* TAB: ONE DOLLAR */}
      {activeTab === "one-dollar" && (
        <AdminOneDollarTab
          currentUser={currentUser}
          users={users}
          orders={orders}
          onActionSuccess={showToastSuccess}
          onInspectUserById={openUserDossier}
        />
      )}

      {/* TAB: ESCROWPAY */}
      {activeTab === "escrowpay" && (
        <AdminEscrowPayTab orders={orders} onActionSuccess={showToastSuccess} />
      )}

      {/* TAB: COURIER DEFAULTS, COLLATERAL FORFEITURES & APPEALS */}
      {activeTab === "logistics-defaults" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Active Collateral Bonds</p>
              <p className="text-2xl font-black text-emerald-600 mt-1 tabular-nums">
                {logisticsCompanies.filter((c) => getLogisticsDepositBalance(c) > 0 && !c.isBanned).length}
              </p>
              <p className="text-[11px] text-slate-500">Couriers with live ₦5k default deposit</p>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Suspended / Banned</p>
              <p className="text-2xl font-black text-red-600 mt-1 tabular-nums">
                {logisticsCompanies.filter((c) => c.isSuspended || c.isBanned || c.banType === "permanent").length}
              </p>
              <p className="text-[11px] text-slate-500">Strike 2+ or non-delivery bans</p>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Pending 5-Day Seller Refunds</p>
              <p className="text-2xl font-black text-amber-600 mt-1 tabular-nums">
                {logisticsDefaults.filter((d) => d.sellerCompensationStatus === "pending_5_working_days" || d.status === "pending_admin_forfeiture").length}
              </p>
              <p className="text-[11px] text-slate-500">Full product price due within 5 workdays</p>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Submitted Appeals</p>
              <p className="text-2xl font-black text-indigo-600 mt-1 tabular-nums">
                {logisticsDefaults.filter((d) => d.appealStatus === "submitted").length}
              </p>
              <p className="text-[11px] text-slate-500">Awaiting restitution review</p>
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
              Courier Default Incidents, ₦5,000 Forfeitures, 5-Working-Day Seller Refunds &amp; Appeals
            </h3>
            {logisticsDefaults.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">No courier defaults or escalations recorded.</p>
            ) : (
              <div className="space-y-3">
                {logisticsDefaults.map((def) => (
                  <div
                    key={def.id}
                    className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-800/50 border border-slate-200 dark:border-zinc-700 space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-black text-slate-900 dark:text-white">{def.logisticsName}</span>
                          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 font-bold text-[10px] uppercase">
                            {def.defaultType === "non_delivery_to_buyer" ? "Non-Delivery to Buyer" : "Non-Collection from Seller"}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-zinc-700 text-slate-800 dark:text-zinc-200 font-mono text-[10px]">
                            {def.status.replace(/_/g, " ")}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-zinc-400">
                          Order #{(def.orderId || "").slice(-6).toUpperCase()} • {def.productName} (₦{Number(def.productValueNgn || 0).toLocaleString()}) • Seller: {def.sellerName}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openUserDossier(def.logisticsId)}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-[11px] cursor-pointer"
                      >
                        Inspect Courier Dossier
                      </button>
                    </div>

                    <p className="text-slate-700 dark:text-zinc-300 bg-white dark:bg-zinc-900 p-2.5 rounded-lg border border-slate-200 dark:border-zinc-800">
                      <strong>Incident Details:</strong> {def.reason}
                      {def.deductedAmountNgn > 0 && ` • Collateral Deducted: ₦${def.deductedAmountNgn.toLocaleString()}`}
                    </p>

                    {def.defaultType === "non_delivery_to_buyer" && def.status === "pending_admin_forfeiture" && (
                      <button
                        type="button"
                        disabled={busyDefaultId === def.id}
                        onClick={() => handleForfeitAndCompensateSeller(def)}
                        className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                      >
                        {busyDefaultId === def.id ? "Processing..." : "Forfeit Full ₦5,000 Deposit & Schedule 5-Working-Day Seller Refund"}
                      </button>
                    )}

                    {def.sellerCompensationStatus === "pending_5_working_days" && (
                      <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2">
                        <p className="font-bold text-amber-900 dark:text-amber-200">
                          Seller Product Price Refund Due: ₦{Number(def.sellerCompensationAmount || def.productValueNgn || 0).toLocaleString()} (Due by {def.sellerCompensationDueAt ? new Date(def.sellerCompensationDueAt).toLocaleDateString("en-NG", { dateStyle: "medium" }) : "5 workdays"})
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="text"
                            placeholder="Transfer Ref (optional)"
                            value={compReferenceMap[def.id] || ""}
                            onChange={(e) => setCompReferenceMap((p) => ({ ...p, [def.id]: e.target.value }))}
                            className="h-9 px-3 rounded-lg bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 text-xs outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyDefaultId === def.id}
                            onClick={() => handleMarkSellerCompensationPaid(def)}
                            className="px-4 h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                          >
                            Mark Full Seller Refund Paid
                          </button>
                        </div>
                      </div>
                    )}

                    {def.appealStatus === "submitted" && (
                      <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 space-y-2.5">
                        <p className="font-bold text-indigo-900 dark:text-indigo-200">
                          Submitted Restitution Appeal ({def.restitutionType === "returned_full_payment" ? "Returned Full Payment" : "Returned Product Intact"})
                        </p>
                        <p className="text-slate-700 dark:text-zinc-300">{def.appealReason}</p>
                        {def.restitutionProofUrl && (
                          <p className="text-[11px] font-mono break-all">Proof: {def.restitutionProofUrl}</p>
                        )}
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            placeholder="Admin resolution note..."
                            value={adminAppealNotes[def.id] || ""}
                            onChange={(e) => setAdminAppealNotes((p) => ({ ...p, [def.id]: e.target.value }))}
                            className="flex-1 h-9 px-3 rounded-lg bg-white dark:bg-zinc-900 border border-indigo-200 dark:border-indigo-700 text-xs outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyDefaultId === def.id}
                            onClick={() => handleResolveLogisticsAppeal(def, "approved_restored")}
                            className="px-3.5 h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                          >
                            Approve Restitution &amp; Restore
                          </button>
                          <button
                            type="button"
                            disabled={busyDefaultId === def.id}
                            onClick={() => handleResolveLogisticsAppeal(def, "rejected_permanent_ban")}
                            className="px-3.5 h-9 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                          >
                            Confirm Permanent Ban 🚫
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
              Courier Collateral &amp; Strike Standing
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {logisticsCompanies.map((comp) => {
                const bal = getLogisticsDepositBalance(comp);
                const strikes = Number(comp.defaultStrikeCount || 0);
                return (
                  <div
                    key={comp.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-800/50 border border-slate-200 dark:border-zinc-700 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black text-slate-900 dark:text-white truncate">{comp.companyName}</span>
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded text-[10px] font-bold uppercase",
                          comp.isBanned || comp.banType === "permanent"
                            ? "bg-red-100 text-red-700"
                            : comp.isSuspended
                            ? "bg-amber-100 text-amber-700"
                            : "bg-emerald-100 text-emerald-700"
                        )}
                      >
                        {comp.isBanned ? "Banned 🚫" : comp.isSuspended ? "Suspended" : "Active"}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-zinc-300 tabular-nums">
                      Default Bond: <strong>₦{bal.toLocaleString()}</strong> / ₦5,000 • Strikes: <strong>{strikes}/3</strong>
                    </p>
                    <button
                      type="button"
                      onClick={() => openUserDossier(comp.id)}
                      className="text-[11px] font-bold text-orange-600 hover:underline cursor-pointer bg-transparent border-none p-0"
                    >
                      Inspect Full Courier Dossier →
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {/* MODAL: BAN / SUSPEND */}
      <AdminSuspendModal
        isOpen={isSuspendModalOpen}
        onClose={() => {
          setIsSuspendModalOpen(false);
          setSelectedUserForSuspend(null);
        }}
        user={selectedUserForSuspend}
        currentUser={currentUser}
        onSuccess={() => showToastSuccess("User moderation status updated and emailed.")}
      />

      {/* MODAL: ADMIN CREDENTIALS RENEWAL */}
      <AdminSecurityRenewalModal
        isOpen={isSecurityRenewalOpen}
        onClose={() => setIsSecurityRenewalOpen(false)}
        currentUser={currentUser}
      />
    </div>
  );
}
