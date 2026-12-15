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
  Flag,
  MessageSquarePlus,
  FolderArchive,
  Trash2,
  Check,
  X,
  Pencil,
  History,
  ArrowLeft,
  ChevronRight
} from "lucide-react";
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from "firebase/firestore";
import { auth, db } from "../firebase";
import { handleFirestoreError, handleListenerError, OperationType } from "../lib/firebase-errors";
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
import { cn } from "../lib/utils";

const MAX_PROMPTS_PER_CHAT = 10;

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
  createdAt?: string;
}

interface AdminAiChatSession {
  id: string;
  adminUid: string;
  adminEmail?: string;
  title: string;
  promptCount: number;
  isGrouped: boolean;
  groupedAt?: string | null;
  messages: ChatTurn[];
  createdAt: string;
  updatedAt: string;
}

interface AdminAiAssistantPanelProps {
  currentUser?: any;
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

function createWelcomeTurn(): ChatTurn {
  return {
    id: "welcome",
    role: "assistant",
    text: "Ask anything across buyers, sellers, delivery partners, and deleted archives. Every conversation is saved automatically, and at 10 prompts the session is grouped under a descriptive title while starting a fresh chat.",
    followUpSuggestions: SUGGESTED_PROMPTS
  };
}

function derivePreviewTitle(firstPrompt: string): string {
  const clean = String(firstPrompt || "").replace(/\s+/g, " ").trim();
  if (!clean) return "Admin Intelligence Chat";
  return clean.length > 56 ? `${clean.slice(0, 53).trim()}...` : clean;
}

function buildLocalGroupTitle(prompts: string[]): string {
  const joined = prompts.join(" ").toLowerCase();
  const topics: string[] = [];
  if (/\breport/.test(joined)) topics.push("Reported Users");
  if (/\bverif|unverified/.test(joined)) topics.push("Verification Audit");
  if (/\bdeliver|logistics|courier|deposit/.test(joined)) topics.push("Logistics & Deposits");
  if (/\bseller|vendor|sold/.test(joined)) topics.push("Seller Activity");
  if (/\bbuyer|bought|spent|cart/.test(joined)) topics.push("Buyer Activity");
  if (/\bsuspend|ban|strike|default|dispute/.test(joined)) topics.push("Moderation & Defaults");
  if (/\bdeleted|archive/.test(joined)) topics.push("Deleted Archives");
  if (topics.length > 0) return topics.slice(0, 3).join(" & ");
  return derivePreviewTitle(prompts[0] || "Admin Intelligence Group");
}

function sanitizeTurnForFirestore(turn: ChatTurn) {
  const sanitizedUsers = Array.isArray(turn.matchedUsers)
    ? turn.matchedUsers.slice(0, 30).map((mu) => ({
        uid: String(mu.uid || ""),
        userCode: String(mu.userCode || ""),
        displayName: String(mu.displayName || "Member").slice(0, 140),
        email: String(mu.email || "").slice(0, 200),
        role: String(mu.role || "buyer"),
        isDeleted: Boolean(mu.isDeleted),
        isVerified: Boolean(mu.isVerified),
        isProfileComplete: Boolean(mu.isProfileComplete),
        reportCount: Number(mu.reportCount || 0),
        activeReportCount: Number(mu.activeReportCount || 0),
        disputeCount: Number(mu.disputeCount || 0),
        strikeCount: Number(mu.strikeCount || 0),
        isSuspended: Boolean(mu.isSuspended),
        isBanned: Boolean(mu.isBanned),
        reason: String(mu.reason || "").slice(0, 320),
        highlightLabel: String(mu.highlightLabel || "").slice(0, 80),
        highlightValue: String(mu.highlightValue || "").slice(0, 160),
        totalSpent: Number(mu.totalSpent || 0),
        totalRevenue: Number(mu.totalRevenue || 0)
      }))
    : [];

  return {
    id: String(turn.id || `m_${Date.now()}`),
    role: turn.role,
    text: String(turn.text || "").slice(0, 8000),
    matchedUsers: sanitizedUsers,
    totalMatchCount: typeof turn.totalMatchCount === "number" ? turn.totalMatchCount : sanitizedUsers.length,
    followUpSuggestions: Array.isArray(turn.followUpSuggestions)
      ? turn.followUpSuggestions.slice(0, 5).map((s) => String(s))
      : [],
    error: Boolean(turn.error),
    createdAt: turn.createdAt || new Date().toISOString()
  };
}

export default function AdminAiAssistantPanel({
  currentUser,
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
  const adminUid = String(auth.currentUser?.uid || currentUser?.uid || currentUser?.id || "").trim();
  const adminEmail = String(auth.currentUser?.email || currentUser?.email || "").trim();

  const [queryText, setQueryText] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  // Persistent Chat History & 10-Prompt Grouping State
  const [sessions, setSessions] = React.useState<AdminAiChatSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = React.useState(true);
  const [activeSessionId, setActiveSessionId] = React.useState<string | null>(null);
  const [viewingSessionId, setViewingSessionId] = React.useState<string | null>(null);
  const [messages, setMessages] = React.useState<ChatTurn[]>([createWelcomeTurn()]);
  const [showSidebarMobile, setShowSidebarMobile] = React.useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const [confirmDeleteAllGroups, setConfirmDeleteAllGroups] = React.useState(false);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [editingTitleId, setEditingTitleId] = React.useState<string | null>(null);
  const [editingTitleDraft, setEditingTitleDraft] = React.useState("");
  const [recentlyGroupedNotice, setRecentlyGroupedNotice] = React.useState<{
    groupId: string;
    title: string;
    lastAnswerPreview: string;
  } | null>(null);
  const [chatActionError, setChatActionError] = React.useState<string | null>(null);

  const hasInitialHydratedRef = React.useRef(false);
  const threadScrollRef = React.useRef<HTMLDivElement | null>(null);

  // Subscribe to saved admin AI conversations & grouped chats from Firestore
  React.useEffect(() => {
    if (!adminUid) {
      setSessionsLoading(false);
      return;
    }

    setSessionsLoading(true);
    const chatsQuery = query(
      collection(db, "admin_ai_chats"),
      where("adminUid", "==", adminUid),
      limit(80)
    );

    const unsubscribe = onSnapshot(
      chatsQuery,
      (snapshot) => {
        const loaded: AdminAiChatSession[] = snapshot.docs
          .map((d) => {
            const data = d.data() as any;
            return {
              id: d.id,
              adminUid: String(data.adminUid || adminUid),
              adminEmail: String(data.adminEmail || ""),
              title: String(data.title || "Saved Chat"),
              promptCount: Number(data.promptCount || 0),
              isGrouped: Boolean(data.isGrouped),
              groupedAt: data.groupedAt || null,
              messages: Array.isArray(data.messages) ? data.messages : [],
              createdAt: String(data.createdAt || new Date().toISOString()),
              updatedAt: String(data.updatedAt || data.createdAt || new Date().toISOString())
            };
          })
          .sort(
            (a, b) =>
              new Date(b.updatedAt || b.createdAt).getTime() -
              new Date(a.updatedAt || a.createdAt).getTime()
          );

        setSessions(loaded);
        setSessionsLoading(false);

        if (!hasInitialHydratedRef.current) {
          hasInitialHydratedRef.current = true;
          const latestOngoing = loaded.find(
            (s) => !s.isGrouped && Number(s.promptCount || 0) < MAX_PROMPTS_PER_CHAT
          );
          if (latestOngoing) {
            setActiveSessionId(latestOngoing.id);
            setMessages([createWelcomeTurn(), ...latestOngoing.messages]);
          }
        }
      },
      (err) => {
        setSessionsLoading(false);
        handleListenerError(err, OperationType.LIST, "admin_ai_chats", () =>
          setSessionsLoading(false)
        );
      }
    );

    return () => unsubscribe();
  }, [adminUid]);

  const ongoingChats = React.useMemo(
    () => sessions.filter((s) => !s.isGrouped),
    [sessions]
  );
  const groupedChats = React.useMemo(
    () => sessions.filter((s) => s.isGrouped),
    [sessions]
  );

  const viewedSession = React.useMemo(
    () => (viewingSessionId ? sessions.find((s) => s.id === viewingSessionId) || null : null),
    [viewingSessionId, sessions]
  );

  const displayedMessages = React.useMemo(() => {
    if (viewedSession) {
      return viewedSession.messages.length > 0
        ? viewedSession.messages
        : [createWelcomeTurn()];
    }
    return messages;
  }, [viewedSession, messages]);

  const activePromptCount = React.useMemo(() => {
    return messages.filter((m) => m.role === "user").length;
  }, [messages]);

  React.useEffect(() => {
    if (threadScrollRef.current) {
      threadScrollRef.current.scrollTop = threadScrollRef.current.scrollHeight;
    }
  }, [displayedMessages.length, viewingSessionId, loading]);

  const buildCompactUserContext = React.useCallback(() => {
    const combinedMap = new Map<string, any>();

    const logisticsByUid = new Map<string, LogisticsCompany>();
    logisticsCompanies.forEach((comp: any) => {
      const id = String(comp.userId || comp.uid || comp.id || "").trim();
      if (id) logisticsByUid.set(id, comp);
      if (comp.id && String(comp.id).trim() !== id) {
        logisticsByUid.set(String(comp.id).trim(), comp);
      }
    });

    const productById = new Map<string, Product>();
    products.forEach((p) => {
      if (p.id) productById.set(p.id, p);
    });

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

    users.forEach((u) => {
      const uid = String(u.uid || u.id || "").trim();
      if (!uid) return;
      upsertUserEntry(uid, u);
    });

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

    moderationLogs.forEach((log: any) => {
      const uid = String(log.userId || log.senderId || log.uid || "").trim();
      if (uid && combinedMap.has(uid)) {
        combinedMap.get(uid).moderationViolationCount += 1;
      }
    });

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

  const generateGroupTitleForPrompts = async (
    promptsList: string[],
    idToken: string | null
  ): Promise<string> => {
    const fallback = buildLocalGroupTitle(promptsList);
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch("/api/admin/ai-chat-title", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify({ prompts: promptsList }),
        signal: controller.signal
      });
      clearTimeout(timeout);
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data?.title === "string" && data.title.trim()) {
        return data.title.trim().slice(0, 180);
      }
      return fallback;
    } catch {
      return fallback;
    }
  };

  const persistSessionSnapshot = async (
    sessionId: string,
    turnsWithoutWelcome: ChatTurn[],
    options: {
      title: string;
      isGrouped: boolean;
      groupedAt?: string | null;
      existingCreatedAt?: string;
    }
  ) => {
    if (!adminUid) return;
    const nowIso = new Date().toISOString();
    const boundedTurns = turnsWithoutWelcome.slice(-26).map(sanitizeTurnForFirestore);
    const promptCount = Math.min(
      MAX_PROMPTS_PER_CHAT,
      boundedTurns.filter((m) => m.role === "user").length
    );
    const payload: AdminAiChatSession = {
      id: sessionId,
      adminUid,
      adminEmail: adminEmail || "",
      title: String(options.title || "Admin Intelligence Chat").slice(0, 200),
      promptCount,
      isGrouped: Boolean(options.isGrouped),
      groupedAt: options.groupedAt ?? null,
      messages: boundedTurns,
      createdAt: options.existingCreatedAt || nowIso,
      updatedAt: nowIso
    };

    try {
      await setDoc(doc(db, "admin_ai_chats", sessionId), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admin_ai_chats/${sessionId}`);
    }
  };

  const startFreshActiveChat = () => {
    setViewingSessionId(null);
    setActiveSessionId(null);
    setMessages([createWelcomeTurn()]);
    setRecentlyGroupedNotice(null);
    setShowSidebarMobile(false);
  };

  const openSavedSession = (session: AdminAiChatSession) => {
    setConfirmDeleteId(null);
    setShowSidebarMobile(false);
    if (session.isGrouped || session.promptCount >= MAX_PROMPTS_PER_CHAT) {
      setViewingSessionId(session.id);
    } else {
      setViewingSessionId(null);
      setActiveSessionId(session.id);
      setMessages([createWelcomeTurn(), ...session.messages]);
      setRecentlyGroupedNotice(null);
    }
  };

  const handleGroupCurrentChatEarly = async () => {
    const persistedTurns = messages.filter((m) => m.id !== "welcome");
    const userPrompts = persistedTurns.filter((m) => m.role === "user").map((m) => m.text);
    if (userPrompts.length === 0 || loading) return;

    setChatActionError(null);
    const targetId = activeSessionId || `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const existing = sessions.find((s) => s.id === targetId);
    const idToken = await auth.currentUser?.getIdToken().catch(() => null);
    const groupTitle = await generateGroupTitleForPrompts(userPrompts, idToken);
    const nowIso = new Date().toISOString();

    try {
      await persistSessionSnapshot(targetId, persistedTurns, {
        title: groupTitle,
        isGrouped: true,
        groupedAt: nowIso,
        existingCreatedAt: existing?.createdAt
      });
      const lastAssistant = [...persistedTurns].reverse().find((m) => m.role === "assistant");
      setActiveSessionId(null);
      setViewingSessionId(null);
      setMessages([createWelcomeTurn()]);
      setRecentlyGroupedNotice({
        groupId: targetId,
        title: groupTitle,
        lastAnswerPreview: lastAssistant?.text || "Conversation grouped and saved."
      });
    } catch (err: any) {
      setChatActionError(err?.message || "Could not group and save this conversation.");
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    if (!sessionId || deletingId) return;
    setDeletingId(sessionId);
    setChatActionError(null);
    try {
      await deleteDoc(doc(db, "admin_ai_chats", sessionId));
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
        setMessages([createWelcomeTurn()]);
      }
      if (viewingSessionId === sessionId) {
        setViewingSessionId(null);
      }
      if (recentlyGroupedNotice?.groupId === sessionId) {
        setRecentlyGroupedNotice(null);
      }
      setConfirmDeleteId(null);
    } catch (err: any) {
      setChatActionError(err?.message || "Failed to delete saved chat.");
      handleFirestoreError(err, OperationType.DELETE, `admin_ai_chats/${sessionId}`);
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteAllGroupedChats = async () => {
    if (groupedChats.length === 0 || deletingId) return;
    setDeletingId("__all_groups__");
    setChatActionError(null);
    try {
      const batch = writeBatch(db);
      groupedChats.forEach((g) => {
        batch.delete(doc(db, "admin_ai_chats", g.id));
      });
      await batch.commit();
      if (viewingSessionId && groupedChats.some((g) => g.id === viewingSessionId)) {
        setViewingSessionId(null);
      }
      if (recentlyGroupedNotice && groupedChats.some((g) => g.id === recentlyGroupedNotice.groupId)) {
        setRecentlyGroupedNotice(null);
      }
      setConfirmDeleteAllGroups(false);
    } catch (err: any) {
      setChatActionError(err?.message || "Failed to delete all grouped chats.");
      handleFirestoreError(err, OperationType.DELETE, "admin_ai_chats");
    } finally {
      setDeletingId(null);
    }
  };

  const handleSaveEditedTitle = async (session: AdminAiChatSession) => {
    const clean = editingTitleDraft.trim().slice(0, 180);
    if (!clean) {
      setEditingTitleId(null);
      return;
    }
    try {
      await updateDoc(doc(db, "admin_ai_chats", session.id), {
        title: clean,
        updatedAt: new Date().toISOString()
      });
      if (recentlyGroupedNotice?.groupId === session.id) {
        setRecentlyGroupedNotice((prev) => (prev ? { ...prev, title: clean } : null));
      }
    } catch (err: any) {
      setChatActionError(err?.message || "Unable to rename chat.");
      handleFirestoreError(err, OperationType.UPDATE, `admin_ai_chats/${session.id}`);
    } finally {
      setEditingTitleId(null);
    }
  };

  const submitQuery = async (promptToSend?: string) => {
    const cleanPrompt = (promptToSend ?? queryText).trim();
    if (!cleanPrompt || loading) return;

    setChatActionError(null);
    setViewingSessionId(null);
    setRecentlyGroupedNotice(null);

    const existingActiveSession = activeSessionId
      ? sessions.find((s) => s.id === activeSessionId && !s.isGrouped)
      : undefined;

    const currentNonWelcome = messages.filter((m) => m.id !== "welcome");
    const sessionDocId =
      activeSessionId || `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const sessionCreatedAt = existingActiveSession?.createdAt || new Date().toISOString();

    const userTurn: ChatTurn = {
      id: `u_${Date.now()}`,
      role: "user",
      text: cleanPrompt,
      createdAt: new Date().toISOString()
    };

    const withUserMessages = [...currentNonWelcome, userTurn];
    const baseTitle =
      existingActiveSession?.title ||
      derivePreviewTitle(withUserMessages.find((m) => m.role === "user")?.text || cleanPrompt);

    setActiveSessionId(sessionDocId);
    setMessages([createWelcomeTurn(), ...withUserMessages]);
    if (!promptToSend) setQueryText("");
    setLoading(true);

    // Save prompt immediately so conversation is never lost
    void persistSessionSnapshot(sessionDocId, withUserMessages, {
      title: baseTitle,
      isGrouped: false,
      groupedAt: null,
      existingCreatedAt: sessionCreatedAt
    }).catch(() => {});

    let finalizedTurn: ChatTurn;
    let idToken: string | null = null;

    try {
      idToken = await auth.currentUser?.getIdToken().catch(() => null);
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

      finalizedTurn = {
        id: `a_${Date.now()}`,
        role: "assistant",
        text: data.answer || "Here is what I found across your user records.",
        matchedUsers: Array.isArray(data.matchedUsers) ? data.matchedUsers : [],
        totalMatchCount:
          typeof data.totalMatchCount === "number" ? data.totalMatchCount : undefined,
        followUpSuggestions: Array.isArray(data.followUpSuggestions)
          ? data.followUpSuggestions
          : [],
        createdAt: new Date().toISOString()
      };
    } catch (err: any) {
      finalizedTurn = {
        id: `e_${Date.now()}`,
        role: "assistant",
        text: err?.message || "Failed to query AI intelligence service.",
        error: true,
        createdAt: new Date().toISOString()
      };
    }

    const updatedTurns = [...withUserMessages, finalizedTurn];
    const userPromptsList = updatedTurns.filter((m) => m.role === "user").map((m) => m.text);
    const reachedTenPrompts = userPromptsList.length >= MAX_PROMPTS_PER_CHAT;

    try {
      if (reachedTenPrompts) {
        // Reached 10 prompts: group into a generated title, save persistently, and start a brand-new chat!
        const groupTitle = await generateGroupTitleForPrompts(userPromptsList, idToken);
        const nowIso = new Date().toISOString();
        await persistSessionSnapshot(sessionDocId, updatedTurns, {
          title: groupTitle,
          isGrouped: true,
          groupedAt: nowIso,
          existingCreatedAt: sessionCreatedAt
        });

        setActiveSessionId(null);
        setMessages([createWelcomeTurn()]);
        setRecentlyGroupedNotice({
          groupId: sessionDocId,
          title: groupTitle,
          lastAnswerPreview: finalizedTurn.text
        });
      } else {
        setMessages([createWelcomeTurn(), ...updatedTurns]);
        await persistSessionSnapshot(sessionDocId, updatedTurns, {
          title: baseTitle,
          isGrouped: false,
          groupedAt: null,
          existingCreatedAt: sessionCreatedAt
        });
      }
    } catch (persistErr: any) {
      setMessages([createWelcomeTurn(), ...updatedTurns]);
      setChatActionError(persistErr?.message || "Conversation updated locally, but cloud save failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden flex flex-col">
      {/* Top Header */}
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
              Persistent AI audit sessions · Auto-groups every 10 prompts into a saved titled chat
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!viewedSession && (
            <span className="px-2.5 py-1 rounded-md bg-slate-900 dark:bg-zinc-800 text-white text-[11px] font-bold tabular-nums">
              Prompts: {activePromptCount} / {MAX_PROMPTS_PER_CHAT}
            </span>
          )}
          <span className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400 tabular-nums hidden sm:inline">
            {users.length} Active · {deletedArchives.length} Archived · {reports.length} Reports
          </span>
          <button
            type="button"
            onClick={() => setShowSidebarMobile((prev) => !prev)}
            className="lg:hidden px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs font-semibold text-slate-800 dark:text-zinc-200 flex items-center gap-1.5 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            <span>Saved ({sessions.length})</span>
          </button>
        </div>
      </div>

      {/* Main Split Workspace: Saved Chats & Groups Sidebar + Chat Thread */}
      <div className="flex flex-col lg:flex-row min-h-[560px]">
        {/* Saved Conversations & Group Chats Sidebar */}
        <aside
          className={cn(
            "w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 flex flex-col",
            showSidebarMobile ? "block" : "hidden lg:flex"
          )}
        >
          <div className="p-3 border-b border-slate-200 dark:border-zinc-800 flex items-center gap-2">
            <button
              type="button"
              onClick={startFreshActiveChat}
              disabled={loading}
              className="flex-1 py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>New Chat</span>
            </button>
            {!viewedSession && activePromptCount > 0 && activePromptCount < MAX_PROMPTS_PER_CHAT && (
              <button
                type="button"
                onClick={handleGroupCurrentChatEarly}
                disabled={loading}
                title="Group current conversation into Saved Group Chats and start fresh"
                className="py-2 px-2.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer hover:border-orange-500 disabled:opacity-50"
              >
                <FolderArchive className="w-3.5 h-3.5 text-orange-600" />
                <span>Group</span>
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto max-h-[260px] lg:max-h-[540px] p-3 space-y-4">
            {sessionsLoading ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Loading saved chats...</span>
              </div>
            ) : (
              <>
                {/* Ongoing Saved Chats (< 10 prompts) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                      Ongoing Chats ({ongoingChats.length})
                    </span>
                  </div>
                  {ongoingChats.length === 0 ? (
                    <p className="text-[11px] text-slate-500 dark:text-zinc-500 px-1 py-1">
                      Your active prompts auto-save here.
                    </p>
                  ) : (
                    ongoingChats.map((chat) => {
                      const isSelected = !viewingSessionId && activeSessionId === chat.id;
                      const isConfirming = confirmDeleteId === chat.id;
                      return (
                        <div
                          key={chat.id}
                          className={cn(
                            "rounded-lg border p-2.5 transition-colors",
                            isSelected
                              ? "border-orange-500 bg-orange-50/70 dark:bg-orange-950/20"
                              : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-slate-300 dark:hover:border-zinc-700"
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openSavedSession(chat)}
                              className="flex-1 text-left min-w-0 cursor-pointer"
                            >
                              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                {chat.title}
                              </p>
                              <p className="text-[10px] text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                                {chat.promptCount}/{MAX_PROMPTS_PER_CHAT} prompts ·{" "}
                                {new Date(chat.updatedAt).toLocaleDateString()}
                              </p>
                            </button>
                            {!isConfirming && (
                              <button
                                type="button"
                                aria-label={`Delete chat ${chat.title}`}
                                onClick={() => setConfirmDeleteId(chat.id)}
                                className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          {isConfirming && (
                            <div className="flex items-center justify-end gap-1.5 mt-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                              <span className="text-[10px] text-red-600 font-semibold mr-auto">
                                Delete chat?
                              </span>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[10px] font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === chat.id}
                                onClick={() => void handleDeleteSession(chat.id)}
                                className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                {deletingId === chat.id ? "..." : "Delete"}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Grouped Chats (10-prompt archived titled groups) */}
                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-zinc-800">
                  <div className="flex items-center justify-between px-1 gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                      Saved Group Chats ({groupedChats.length})
                    </span>
                    {groupedChats.length > 0 && !confirmDeleteAllGroups && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAllGroups(true)}
                        className="text-[10px] font-semibold text-red-600 hover:underline cursor-pointer"
                      >
                        Delete All
                      </button>
                    )}
                  </div>

                  {confirmDeleteAllGroups && (
                    <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold text-red-700 dark:text-red-300">
                        Delete all {groupedChats.length} groups?
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAllGroups(false)}
                          className="px-2 py-0.5 rounded bg-white dark:bg-zinc-800 text-[10px] font-semibold cursor-pointer"
                        >
                          No
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === "__all_groups__"}
                          onClick={() => void handleDeleteAllGroupedChats()}
                          className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Yes
                        </button>
                      </div>
                    </div>
                  )}

                  {groupedChats.length === 0 ? (
                    <p className="text-[11px] text-slate-500 dark:text-zinc-500 px-1 py-1">
                      Chats automatically group with a title when they reach {MAX_PROMPTS_PER_CHAT} prompts.
                    </p>
                  ) : (
                    groupedChats.map((grp) => {
                      const isViewing = viewingSessionId === grp.id;
                      const isConfirming = confirmDeleteId === grp.id;
                      const isEditing = editingTitleId === grp.id;
                      return (
                        <div
                          key={grp.id}
                          className={cn(
                            "rounded-lg border p-2.5 transition-colors",
                            isViewing
                              ? "border-orange-500 bg-orange-50/70 dark:bg-orange-950/20"
                              : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-slate-300 dark:hover:border-zinc-700"
                          )}
                        >
                          {isEditing ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                value={editingTitleDraft}
                                onChange={(e) => setEditingTitleDraft(e.target.value)}
                                className="flex-1 min-w-0 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-xs text-slate-900 dark:text-white"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => void handleSaveEditedTitle(grp)}
                                className="p-1 rounded bg-emerald-600 text-white cursor-pointer"
                              >
                                <Check className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTitleId(null)}
                                className="p-1 rounded bg-slate-200 dark:bg-zinc-700 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-1.5">
                              <button
                                type="button"
                                onClick={() => openSavedSession(grp)}
                                className="flex-1 text-left min-w-0 cursor-pointer"
                              >
                                <div className="flex items-center gap-1.5">
                                  <FolderArchive className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                    {grp.title}
                                  </p>
                                </div>
                                <p className="text-[10px] text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                                  {grp.promptCount} prompts ·{" "}
                                  {new Date(grp.groupedAt || grp.updatedAt).toLocaleDateString()}
                                </p>
                              </button>
                              {!isConfirming && (
                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    aria-label={`Rename group ${grp.title}`}
                                    onClick={() => {
                                      setEditingTitleId(grp.id);
                                      setEditingTitleDraft(grp.title);
                                    }}
                                    className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Delete group ${grp.title}`}
                                    onClick={() => setConfirmDeleteId(grp.id)}
                                    className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                          {isConfirming && (
                            <div className="flex items-center justify-end gap-1.5 mt-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                              <span className="text-[10px] text-red-600 font-semibold mr-auto">
                                Delete group?
                              </span>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[10px] font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === grp.id}
                                onClick={() => void handleDeleteSession(grp.id)}
                                className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                {deletingId === grp.id ? "..." : "Delete"}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </aside>

        {/* Right Chat Workspace */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Sub-header when viewing an archived Group Chat OR Quick Prompts */}
          {viewedSession ? (
            <div className="px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-zinc-800 bg-orange-50/60 dark:bg-orange-950/20 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <FolderArchive className="w-4 h-4 text-orange-600 shrink-0" />
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                    {viewedSession.title}
                  </h4>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-zinc-400">
                  Saved Group Chat · {viewedSession.promptCount} prompts archived on{" "}
                  {new Date(viewedSession.groupedAt || viewedSession.updatedAt).toLocaleString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewingSessionId(null)}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Active Chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(viewedSession.id)}
                  className="px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 text-xs font-semibold flex items-center gap-1 cursor-pointer hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          ) : (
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
          )}

          {/* Error Notice */}
          {chatActionError && (
            <div className="mx-4 sm:mx-6 mt-3 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
              <span>{chatActionError}</span>
              <button
                type="button"
                onClick={() => setChatActionError(null)}
                className="p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Auto-Grouped Banner when 10 Prompts Completed & New Chat Started */}
          {!viewedSession && recentlyGroupedNotice && (
            <div className="mx-4 sm:mx-6 mt-3 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FolderArchive className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                    10-Prompt Chat Grouped &amp; Saved: &ldquo;{recentlyGroupedNotice.title}&rdquo;
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setViewingSessionId(recentlyGroupedNotice.groupId)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <span>Open Saved Group</span>
                    <ChevronRight className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecentlyGroupedNotice(null)}
                    className="p-1 text-emerald-700 dark:text-emerald-300 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-emerald-800 dark:text-emerald-300 line-clamp-2">
                Last reply saved: {recentlyGroupedNotice.lastAnswerPreview}
              </p>
            </div>
          )}

          {/* Confirm Delete Banner if clicked inside viewed group header */}
          {viewedSession && confirmDeleteId === viewedSession.id && (
            <div className="mx-4 sm:mx-6 mt-3 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-red-700 dark:text-red-300">
                Permanently delete saved group &ldquo;{viewedSession.title}&rdquo;?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-3 py-1 rounded-md bg-white dark:bg-zinc-800 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingId === viewedSession.id}
                  onClick={() => void handleDeleteSession(viewedSession.id)}
                  className="px-3 py-1 rounded-md bg-red-600 text-white text-xs font-bold cursor-pointer"
                >
                  {deletingId === viewedSession.id ? "Deleting..." : "Confirm Delete"}
                </button>
              </div>
            </div>
          )}

          {/* Chat Thread */}
          <div
            ref={threadScrollRef}
            className="flex-1 p-4 sm:p-6 space-y-4 max-h-[500px] overflow-y-auto"
          >
            {displayedMessages.map((turn) => (
              <div
                key={turn.id}
                className={turn.role === "user" ? "flex justify-end" : "flex justify-start"}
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

                      {!viewedSession &&
                        turn.followUpSuggestions &&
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
                  Auditing verification flags, user reports, disputes, courier defaults, and saving conversation...
                </span>
              </div>
            )}
          </div>

          {/* Input Form (always sends into active conversation) */}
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
              placeholder={
                viewedSession
                  ? "Type a new prompt to continue in your active chat..."
                  : `Ask AI (${activePromptCount}/${MAX_PROMPTS_PER_CHAT} prompts in this chat)...`
              }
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
      </div>
    </div>
  );
}
