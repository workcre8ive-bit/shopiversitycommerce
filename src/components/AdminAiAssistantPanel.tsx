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
  ChevronRight,
  Mic,
  Square,
  Phone,
  PhoneOff,
  MicOff,
  Volume2,
  MessageCircle,
  Copy,
  Navigation,
  RefreshCw,
  Package,
  CheckCircle2,
  Heart,
  Eye,
  ShoppingBag,
  Wrench,
  Upload,
  PhoneCall,
  Radio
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
import { cascadeDeleteUserAccount } from "../utils/accountCleanup";
import { resolveSafeImageSrc, handleSafeImageError } from "../lib/imageFallback";
import { getLogisticsDepositBalance, isLogisticsDepositPaid } from "../../shared/pricingFees";
import {
  AdminAiProductRecord,
  DirectAdminTarget,
  DossierFocusArea,
  DossierSectionId,
  PlatformHealthSummary,
  TommzyActionRecord,
  TommzyConversationTurn,
  WebsiteHealthIssue
} from "../../shared/adminIntelligenceFilter";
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
  directSection?: DossierSectionId;
  directSectionLabel?: string;
  directFocusArea?: DossierFocusArea;
  directSearchQuery?: string;
  directUrlPath?: string;
}

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  isVoiceNote?: boolean;
  matchedUsers?: MatchedAiUser[];
  totalMatchCount?: number;
  matchedProducts?: AdminAiProductRecord[];
  websiteIssues?: WebsiteHealthIssue[];
  executedActions?: TommzyActionRecord[];
  directTargets?: DirectAdminTarget[];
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

interface TommzyStatusSnapshot {
  aiName: string;
  primaryWhatsAppNumberDisplay: string;
  authorizedWhatsAppNumbers: string[];
  syncedUsersCount: number;
  syncedProductsCount?: number;
  snapshotUpdatedAt: string | null;
  metaCloudConfigured: boolean;
  metaCallingReady?: boolean;
  twilioConfigured: boolean;
  businessWhatsAppNumber: string;
  webhookUrls: {
    metaWhatsApp: string;
    twilioWhatsApp: string;
    twilioVoiceCall: string;
    twilioVoiceStream?: string;
    webSocketCall: string;
  };
  recentWhatsAppLogs: Array<{
    id: string;
    channel: string;
    fromPhone: string;
    inputType: string;
    promptText: string;
    answerText: string;
    matchedCount: number;
    matchedUsers: Array<{
      uid: string;
      userCode: string;
      displayName: string;
      role: string;
      directUrlPath?: string;
    }>;
    directTargets: DirectAdminTarget[];
    createdAt: string;
  }>;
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
  payouts?: any[];
  supportTickets?: any[];
  inboxMessages?: any[];
  onInspectUserById: (
    uid: string,
    options?: {
      section?: DossierSectionId;
      search?: string;
      focusArea?: DossierFocusArea;
    }
  ) => void;
  onNavigateAdminTarget?: (target: DirectAdminTarget) => void;
  autoStartCall?: boolean;
}

const SUGGESTED_PROMPTS = [
  "What is our best product right now and is there any problem on the website?",
  "Show reported or unverified sellers and check open disputes",
  "Send a reminder email to users who haven't completed their profile",
  "Delete a user account"
];

function createWelcomeTurn(): ChatTurn {
  return {
    id: "welcome",
    role: "assistant",
    text: "Hey! I'm Tommzy — your executive partner across the Shopiversity Admin portal and WhatsApp (08147204142). Ask me multiple things at once, check your best-performing products, spot problems on the website, send automated emails, or manage accounts by chat, voice note, or live call.",
    followUpSuggestions: SUGGESTED_PROMPTS
  };
}

function derivePreviewTitle(firstPrompt: string): string {
  const clean = String(firstPrompt || "").replace(/\s+/g, " ").trim();
  if (!clean) return "Tommzy Intelligence Chat";
  return clean.length > 56 ? `${clean.slice(0, 53).trim()}...` : clean;
}

function buildLocalGroupTitle(prompts: string[]): string {
  const joined = prompts.join(" ").toLowerCase();
  const topics: string[] = [];
  if (/\bproduct|best|selling|revenue/.test(joined)) topics.push("Product Intelligence");
  if (/\bwebsite|health|problem|issue|error/.test(joined)) topics.push("Site Diagnostics");
  if (/\bemail|mail|remind/.test(joined)) topics.push("Email Automation");
  if (/\bdelete|remove/.test(joined)) topics.push("Account Actions");
  if (/\breport/.test(joined)) topics.push("Reported Users");
  if (/\bverif|unverified/.test(joined)) topics.push("Verification Audit");
  if (/\bdeliver|logistics|courier|deposit/.test(joined)) topics.push("Logistics & Deposits");
  if (/\bseller|vendor|sold/.test(joined)) topics.push("Seller Activity");
  if (/\bbuyer|bought|spent|cart|wishlist/.test(joined)) topics.push("Buyer Activity");
  if (/\bsuspend|ban|strike|default|dispute/.test(joined)) topics.push("Moderation & Defaults");
  if (/\bdeleted|archive/.test(joined)) topics.push("Deleted Archives");
  if (topics.length > 0) return topics.slice(0, 3).join(" & ");
  return derivePreviewTitle(prompts[0] || "Tommzy Intelligence Group");
}

function sanitizeTurnForFirestore(turn: ChatTurn) {
  const sanitizedUsers = Array.isArray(turn.matchedUsers)
    ? turn.matchedUsers.slice(0, 24).map((mu) => ({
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
        totalRevenue: Number(mu.totalRevenue || 0),
        directSection: mu.directSection || "all",
        directSectionLabel: String(mu.directSectionLabel || "Open User Dossier").slice(0, 80),
        directFocusArea: mu.directFocusArea || "overview",
        directSearchQuery: String(mu.directSearchQuery || "").slice(0, 80),
        directUrlPath: String(mu.directUrlPath || "").slice(0, 220)
      }))
    : [];

  const sanitizedProducts = Array.isArray(turn.matchedProducts)
    ? turn.matchedProducts.slice(0, 8).map((p) => ({
        id: String(p.id || ""),
        name: String(p.name || "Product").slice(0, 140),
        category: String(p.category || ""),
        price: Number(p.price || 0),
        stock: Number(p.stock || 0),
        status: String(p.status || "active"),
        sellerId: String(p.sellerId || ""),
        sellerName: String(p.sellerName || "").slice(0, 100),
        sellerCode: String(p.sellerCode || ""),
        sellerVerified: Boolean(p.sellerVerified),
        sellerActive: Boolean(p.sellerActive),
        imageUrl: String(p.imageUrl || "").slice(0, 320),
        rating: Number(p.rating || 0),
        reviewCount: Number(p.reviewCount || 0),
        viewCount: Number(p.viewCount || 0),
        wishlistCount: Number(p.wishlistCount || 0),
        cartCount: Number(p.cartCount || 0),
        orderCount: Number(p.orderCount || 0),
        unitsSold: Number(p.unitsSold || 0),
        revenueNgn: Number(p.revenueNgn || 0),
        issues: Array.isArray(p.issues) ? p.issues.slice(0, 4).map((x) => String(x)) : []
      }))
    : [];

  const sanitizedIssues = Array.isArray(turn.websiteIssues)
    ? turn.websiteIssues.slice(0, 10).map((iss) => ({
        id: String(iss.id || ""),
        severity: iss.severity || "info",
        category: String(iss.category || ""),
        title: String(iss.title || "").slice(0, 140),
        detail: String(iss.detail || "").slice(0, 260),
        target: {
          type: iss.target?.type || "admin_tab",
          label: String(iss.target?.label || "").slice(0, 120),
          adminTab: String(iss.target?.adminTab || ""),
          userCategoryFilter: String(iss.target?.userCategoryFilter || ""),
          searchQuery: String(iss.target?.searchQuery || ""),
          urlPath: String(iss.target?.urlPath || "")
        }
      }))
    : [];

  const sanitizedActions = Array.isArray(turn.executedActions)
    ? turn.executedActions.slice(0, 6).map((act) => ({
        actionId: String(act.actionId || ""),
        type: act.type,
        status: act.status,
        title: String(act.title || "").slice(0, 140),
        detail: String(act.detail || "").slice(0, 300),
        targetUid: act.targetUid ? String(act.targetUid) : "",
        targetUserCode: act.targetUserCode ? String(act.targetUserCode) : "",
        targetName: act.targetName ? String(act.targetName).slice(0, 100) : "",
        targetEmail: act.targetEmail ? String(act.targetEmail).slice(0, 160) : "",
        targetRole: act.targetRole ? String(act.targetRole) : "",
        recipientCount: typeof act.recipientCount === "number" ? act.recipientCount : 0,
        urlPath: act.urlPath ? String(act.urlPath).slice(0, 220) : ""
      }))
    : [];

  const sanitizedTargets = Array.isArray(turn.directTargets)
    ? turn.directTargets.slice(0, 6).map((t) => ({
        type: t.type,
        label: String(t.label || "").slice(0, 140),
        uid: t.uid ? String(t.uid) : "",
        userCode: t.userCode ? String(t.userCode) : "",
        displayName: t.displayName ? String(t.displayName).slice(0, 120) : "",
        section: t.section || "all",
        focusArea: t.focusArea || "overview",
        adminTab: t.adminTab ? String(t.adminTab) : "",
        userCategoryFilter: t.userCategoryFilter ? String(t.userCategoryFilter) : "",
        searchQuery: t.searchQuery ? String(t.searchQuery).slice(0, 80) : "",
        urlPath: String(t.urlPath || "").slice(0, 240)
      }))
    : [];

  return {
    id: String(turn.id || `m_${Date.now()}`),
    role: turn.role,
    text: String(turn.text || "").slice(0, 8000),
    isVoiceNote: Boolean(turn.isVoiceNote),
    matchedUsers: sanitizedUsers,
    totalMatchCount: typeof turn.totalMatchCount === "number" ? turn.totalMatchCount : sanitizedUsers.length,
    matchedProducts: sanitizedProducts,
    websiteIssues: sanitizedIssues,
    executedActions: sanitizedActions,
    directTargets: sanitizedTargets,
    followUpSuggestions: Array.isArray(turn.followUpSuggestions)
      ? turn.followUpSuggestions.slice(0, 5).map((s) => String(s))
      : [],
    error: Boolean(turn.error),
    createdAt: turn.createdAt || new Date().toISOString()
  };
}

function arrayBufferToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function float32ToPcm16Base64(float32: Float32Array): string {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return arrayBufferToBase64(new Uint8Array(buf));
}

function pcm16Base64ToFloat32(b64: string): Float32Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const out = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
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
  payouts = [],
  supportTickets = [],
  inboxMessages = [],
  onInspectUserById,
  onNavigateAdminTarget,
  autoStartCall = false
}: AdminAiAssistantPanelProps) {
  const adminUid = String(auth.currentUser?.uid || currentUser?.uid || currentUser?.id || "").trim();
  const adminEmail = String(auth.currentUser?.email || currentUser?.email || "").trim();

  const [queryText, setQueryText] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [autoJumpDirect, setAutoJumpDirect] = React.useState(false);
  const [autoSpeakReplies, setAutoSpeakReplies] = React.useState(false);
  const [playingTurnId, setPlayingTurnId] = React.useState<string | null>(null);

  // Voice Note Recording & Permission Recovery State
  const [isRecordingVoiceNote, setIsRecordingVoiceNote] = React.useState(false);
  const [voiceNoteSeconds, setVoiceNoteSeconds] = React.useState(0);
  const [micBlockedInfo, setMicBlockedInfo] = React.useState<{
    mode: "voice_note" | "call";
    reason: string;
    isIframe: boolean;
  } | null>(null);
  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const audioChunksRef = React.useRef<Blob[]>([]);
  const mediaStreamRef = React.useRef<MediaStream | null>(null);
  const voiceTimerRef = React.useRef<number | null>(null);
  const audioFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const waVoiceFileInputRef = React.useRef<HTMLInputElement | null>(null);

  // Real-Time Live Phone Call State (WebSocket + Gemini Live)
  const [callState, setCallState] = React.useState<"idle" | "connecting" | "active">("idle");
  const [callMuted, setCallMuted] = React.useState(false);
  const [callMicAttached, setCallMicAttached] = React.useState(false);
  const [callTextDraft, setCallTextDraft] = React.useState("");
  const [callSeconds, setCallSeconds] = React.useState(0);
  const [callTranscriptLines, setCallTranscriptLines] = React.useState<Array<{ speaker: "You" | "Tommzy"; text: string }>>([]);
  const [callMatches, setCallMatches] = React.useState<MatchedAiUser[]>([]);
  const [callProducts, setCallProducts] = React.useState<AdminAiProductRecord[]>([]);
  const [callIssues, setCallIssues] = React.useState<WebsiteHealthIssue[]>([]);
  const [callActions, setCallActions] = React.useState<TommzyActionRecord[]>([]);
  const [callDirectTargets, setCallDirectTargets] = React.useState<DirectAdminTarget[]>([]);
  const [callError, setCallError] = React.useState<string | null>(null);

  const callWsRef = React.useRef<WebSocket | null>(null);
  const callMutedRef = React.useRef(false);
  const callInputCtxRef = React.useRef<AudioContext | null>(null);
  const callOutputCtxRef = React.useRef<AudioContext | null>(null);
  const callMicStreamRef = React.useRef<MediaStream | null>(null);
  const callProcessorRef = React.useRef<ScriptProcessorNode | null>(null);
  const callNextStartTimeRef = React.useRef(0);
  const callActiveSourcesRef = React.useRef<AudioBufferSourceNode[]>([]);
  const callDurationTimerRef = React.useRef<number | null>(null);
  const autoCallStartedRef = React.useRef(false);

  // WhatsApp Bridge Drawer State
  const [showWhatsAppPanel, setShowWhatsAppPanel] = React.useState(false);
  const [waStatus, setWaStatus] = React.useState<TommzyStatusSnapshot | null>(null);
  const [waLoading, setWaLoading] = React.useState(false);
  const [waTestInput, setWaTestInput] = React.useState("");
  const [waSendReal, setWaSendReal] = React.useState(false);
  const [waTestPreview, setWaTestPreview] = React.useState<string | null>(null);
  const [waCopiedKey, setWaCopiedKey] = React.useState<string | null>(null);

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
  const activeAudioElRef = React.useRef<HTMLAudioElement | null>(null);

  React.useEffect(() => {
    callMutedRef.current = callMuted;
  }, [callMuted]);

  // Subscribe to saved Tommzy conversations & grouped chats from Firestore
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

  const ongoingChats = React.useMemo(() => sessions.filter((s) => !s.isGrouped), [sessions]);
  const groupedChats = React.useMemo(() => sessions.filter((s) => s.isGrouped), [sessions]);

  const viewedSession = React.useMemo(
    () => (viewingSessionId ? sessions.find((s) => s.id === viewingSessionId) || null : null),
    [viewingSessionId, sessions]
  );

  const displayedMessages = React.useMemo(() => {
    if (viewedSession) {
      return viewedSession.messages.length > 0 ? viewedSession.messages : [createWelcomeTurn()];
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

  const buildCompactProductContext = React.useCallback((): AdminAiProductRecord[] => {
    const userById = new Map<string, UserProfile>();
    users.forEach((u) => {
      const uid = String(u.uid || u.id || "").trim();
      if (uid) userById.set(uid, u);
    });

    const statsMap = new Map<
      string,
      { views: number; wishlists: number; carts: number; orders: number; units: number; revenue: number }
    >();
    const ensureStat = (pid: string) => {
      let s = statsMap.get(pid);
      if (!s) {
        s = { views: 0, wishlists: 0, carts: 0, orders: 0, units: 0, revenue: 0 };
        statsMap.set(pid, s);
      }
      return s;
    };

    orders.forEach((o: any) => {
      const pid = String(o.productId || "").trim();
      if (!pid) return;
      const st = String(o.status || "").toLowerCase();
      if (st === "cancelled" || st === "failed" || st === "refunded") return;
      const s = ensureStat(pid);
      s.orders += 1;
      s.units += Math.max(1, Number(o.quantity || 1));
      s.revenue += Number(o.totalPrice || o.itemSubtotal || 0);
    });

    userInteractions.forEach((ix) => {
      const pid = String(ix.productId || "").trim();
      if (!pid) return;
      const s = ensureStat(pid);
      if (ix.action === "view") s.views += 1;
      else if (ix.action === "wishlist_add") s.wishlists += 1;
      else if (ix.action === "cart_add") s.carts += 1;
    });

    const wishlistFieldCounts = new Map<string, number>();
    users.forEach((u: any) => {
      if (Array.isArray(u.wishlistProductIds)) {
        u.wishlistProductIds.forEach((pid: string) => {
          if (pid) wishlistFieldCounts.set(pid, (wishlistFieldCounts.get(pid) || 0) + 1);
        });
      }
    });

    return products.slice(0, 260).map((p) => {
      const s = statsMap.get(p.id) || { views: 0, wishlists: 0, carts: 0, orders: 0, units: 0, revenue: 0 };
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
        rating: Number((p as any).rating || (p as any).averageRating || 0),
        reviewCount: Number((p as any).reviewCount || 0),
        viewCount: Math.max(Number((p as any).views || 0), s.views),
        wishlistCount: Math.max(s.wishlists, wishlistFieldCounts.get(p.id) || 0),
        cartCount: s.carts,
        orderCount: s.orders,
        unitsSold: Math.max(Number((p as any).soldCount || 0), s.units),
        revenueNgn: s.revenue,
        issues,
        createdAt: String(p.createdAt || "")
      };
    });
  }, [products, orders, userInteractions, users]);

  const buildPlatformHealthSummary = React.useCallback(
    (userDataset: any[], productDataset: AdminAiProductRecord[]): PlatformHealthSummary => {
      const pendingPays = payouts.filter((p: any) => String(p.status || "").toLowerCase() === "pending");
      const openReports = reports.filter((r: any) => String(r.status || "").toLowerCase() !== "dismissed").length;
      const openDisputes =
        disputes.filter((d: any) => !["resolved", "closed", "dismissed"].includes(String(d.status || "").toLowerCase())).length +
        orders.filter((o: any) => o.disputeStatus && o.disputeStatus !== "none" && o.disputeStatus !== "resolved").length;
      const pendingComps = logisticsDefaults.filter(
        (d: any) => d.sellerCompensationStatus === "pending_5_working_days"
      ).length;
      const openTickets = supportTickets.filter(
        (t: any) => !["resolved", "closed"].includes(String(t.status || "").toLowerCase())
      ).length;
      const unreadInbox = inboxMessages.filter(
        (m: any) => String(m.status || "open").toLowerCase() === "open"
      ).length;

      return {
        totalUsers: userDataset.length,
        totalProducts: productDataset.filter((p) => !p.isDeleted).length,
        totalOrders: orders.length,
        openReportsCount: openReports,
        activeDisputesCount: openDisputes,
        pendingPayoutsCount: pendingPays.length,
        pendingPayoutsTotalNgn: pendingPays.reduce((sum: number, p: any) => sum + Number(p.amount || 0), 0),
        unverifiedSellersWithProducts: new Set(
          productDataset.filter((p) => !p.isDeleted && p.sellerVerified === false).map((p) => p.sellerId)
        ).size,
        unverifiedCouriersCount: userDataset.filter(
          (u) => !u.isDeleted && u.role === "logistics" && !u.isVerified
        ).length,
        couriersMissingDepositCount: userDataset.filter(
          (u) => !u.isDeleted && u.role === "logistics" && !u.deliveryDepositPaid
        ).length,
        suspendedOrBannedCouriersCount: userDataset.filter(
          (u) => !u.isDeleted && u.role === "logistics" && (u.isSuspended || u.isBanned)
        ).length,
        pendingSellerCompensationsCount: pendingComps,
        outOfStockProductsCount: productDataset.filter((p) => !p.isDeleted && Number(p.stock || 0) <= 0).length,
        missingImageProductsCount: productDataset.filter(
          (p) => !p.isDeleted && (!p.imageUrl || p.imageUrl.trim().length < 5)
        ).length,
        orphanProductsCount: productDataset.filter((p) => !p.isDeleted && !p.sellerActive).length,
        openSupportTicketsCount: openTickets,
        unreadInboxCount: unreadInbox,
        moderationBlocksCount: moderationLogs.length,
        incompleteProfilesCount: userDataset.filter(
          (u) => !u.isDeleted && u.role !== "admin" && u.isProfileComplete === false
        ).length
      };
    },
    [payouts, reports, disputes, orders, logisticsDefaults, supportTickets, inboxMessages, moderationLogs]
  );

  const executeClientSideActions = React.useCallback(
    async (actions: TommzyActionRecord[], idToken: string | null): Promise<TommzyActionRecord[]> => {
      if (!Array.isArray(actions) || actions.length === 0) return [];
      const updated: TommzyActionRecord[] = [];
      for (const act of actions) {
        if (act.type === "delete_account_executed" && act.status === "ready_for_client" && act.targetUid) {
          try {
            await cascadeDeleteUserAccount(act.targetUid, undefined, {
              skipOrderGuards: true,
              skipAuthDelete: true,
              skipEmail: false
            });
            if (idToken) {
              await fetch("/api/admin/tommzy-action-ack", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${idToken}`
                },
                body: JSON.stringify({
                  actionId: act.actionId,
                  status: "completed",
                  targetUid: act.targetUid,
                  resultMessage: `${act.targetName || act.targetUid} permanently deleted.`
                })
              }).catch(() => {});
            }
            updated.push({
              ...act,
              status: "completed",
              title: `Account Deleted: ${act.targetName || act.targetUid} (${act.targetUserCode || ""})`,
              detail: `${act.targetName || act.targetUid} (${act.targetEmail || act.targetUserCode}) and their marketplace data have been permanently deleted.`
            });
          } catch (err: any) {
            updated.push({
              ...act,
              status: "failed",
              title: `Deletion Failed: ${act.targetName || act.targetUid}`,
              detail: err?.message || "Could not complete client-side deletion."
            });
          }
        } else {
          updated.push(act);
        }
      }
      return updated;
    },
    []
  );

  // Keep server-side Tommzy snapshot warm so WhatsApp (+234 814 720 4142) & voice calls answer accurately
  React.useEffect(() => {
    if (!adminUid || users.length === 0) return;
    const timer = window.setTimeout(async () => {
      try {
        const idToken = await auth.currentUser?.getIdToken().catch(() => null);
        if (!idToken) return;
        const dataset = buildCompactUserContext();
        const prodDataset = buildCompactProductContext();
        const healthSummary = buildPlatformHealthSummary(dataset, prodDataset);
        const toIso = (val: any): string => {
          if (!val) return "";
          if (typeof val === "string") return val;
          if (typeof val?.toDate === "function") return val.toDate().toISOString();
          if (typeof val?.seconds === "number") return new Date(val.seconds * 1000).toISOString();
          return "";
        };
        const ordersContext = (Array.isArray(orders) ? orders : []).slice(0, 1200).map((o: any) => ({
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
        }));
        const logisticsCompaniesContext = (Array.isArray(logisticsCompanies) ? logisticsCompanies : []).slice(0, 300).map((c: any) => ({
          uid: c.uid || c.id || "",
          companyName: c.companyName || "",
          depositPaid: Boolean(c.depositPaid),
          isSuspended: Boolean(c.isSuspended),
          isBanned: Boolean(c.isBanned),
          createdAt: toIso(c.createdAt),
        }));
        const logisticsDefaultsContext = (Array.isArray(logisticsDefaults) ? logisticsDefaults : []).slice(0, 300).map((d: any) => ({
          id: d.id || "",
          sellerCompensationStatus: d.sellerCompensationStatus || "",
          status: d.status || "",
          appealStatus: d.appealStatus || "",
          createdAt: toIso(d.createdAt),
        }));
        const payoutsContext = (Array.isArray(payouts) ? payouts : []).slice(0, 500).map((p: any) => ({
          id: p.id || "",
          amount: Number(p.amount ?? 0),
          status: p.status || "pending",
          createdAt: toIso(p.createdAt),
        }));
        const supportTicketsContext = (Array.isArray(supportTickets) ? supportTickets : []).slice(0, 400).map((t: any) => ({
          id: t.id || "",
          status: t.status || "open",
          category: String(t.category || "General").slice(0, 50),
          subject: String(t.subject || "").slice(0, 100),
          createdAt: toIso(t.createdAt),
        }));
        const reportsContext = (Array.isArray(reports) ? reports : []).slice(0, 400).map((r: any) => ({
          id: r.id || "",
          vendorId: r.vendorId || "",
          reportedUserId: r.reportedUserId || "",
          createdAt: toIso(r.createdAt),
        }));
        const userInteractionsContext = (Array.isArray(userInteractions) ? userInteractions : []).slice(0, 1200).map((i: any) => ({
          id: i.id || "",
          action: i.action || "",
          userId: i.userId || "",
          createdAt: toIso(i.createdAt),
        }));
        await fetch("/api/admin/tommzy-sync", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`
          },
          body: JSON.stringify({
            usersContext: dataset,
            productsContext: prodDataset,
            platformHealth: healthSummary,
            ordersContext,
            logisticsCompaniesContext,
            logisticsDefaultsContext,
            payoutsContext,
            supportTicketsContext,
            reportsContext,
            userInteractionsContext,
            deletedArchivesCount: deletedArchives.length
          })
        });
      } catch {
        // Silent background sync
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [
    adminUid,
    users.length,
    products.length,
    deletedArchives.length,
    reports.length,
    orders.length,
    payouts.length,
    supportTickets.length,
    inboxMessages.length,
    logisticsCompanies.length,
    logisticsDefaults.length,
    userInteractions.length,
    buildCompactUserContext,
    buildCompactProductContext,
    buildPlatformHealthSummary
  ]);

  const fetchWhatsAppStatus = React.useCallback(async () => {
    setWaLoading(true);
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      if (!idToken) return;
      const res = await fetch("/api/admin/tommzy-status", {
        headers: { Authorization: `Bearer ${idToken}` }
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setWaStatus(data);
      }
    } catch {
      // Non-fatal
    } finally {
      setWaLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (showWhatsAppPanel) {
      void fetchWhatsAppStatus();
    }
  }, [showWhatsAppPanel, fetchWhatsAppStatus]);

  const handleOpenMatchedUserDirect = (mu: MatchedAiUser) => {
    onInspectUserById(mu.uid, {
      section: mu.directSection || "all",
      search: mu.directSearchQuery || "",
      focusArea: mu.directFocusArea || "overview"
    });
  };

  const handleExecuteDirectTarget = (target: DirectAdminTarget) => {
    if (target.type === "dossier" && target.uid) {
      onInspectUserById(target.uid, {
        section: target.section || "all",
        search: target.searchQuery || "",
        focusArea: target.focusArea || "overview"
      });
      return;
    }
    if (onNavigateAdminTarget) {
      onNavigateAdminTarget(target);
    }
  };

  const playAudioBase64Wav = (b64: string, turnId: string) => {
    try {
      if (activeAudioElRef.current) {
        activeAudioElRef.current.pause();
        activeAudioElRef.current = null;
      }
      const audio = new Audio(`data:audio/wav;base64,${b64}`);
      activeAudioElRef.current = audio;
      setPlayingTurnId(turnId);
      audio.onended = () => setPlayingTurnId((prev) => (prev === turnId ? null : prev));
      audio.onerror = () => setPlayingTurnId((prev) => (prev === turnId ? null : prev));
      void audio.play().catch(() => setPlayingTurnId(null));
    } catch {
      setPlayingTurnId(null);
    }
  };

  const handleSpeakTurn = async (turn: ChatTurn) => {
    if (playingTurnId === turn.id && activeAudioElRef.current) {
      activeAudioElRef.current.pause();
      activeAudioElRef.current = null;
      setPlayingTurnId(null);
      return;
    }
    setPlayingTurnId(turn.id);
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      const res = await fetch("/api/admin/tommzy-tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify({ text: turn.text })
      });
      const data = await res.json();
      if (res.ok && data?.audioBase64) {
        playAudioBase64Wav(data.audioBase64, turn.id);
      } else {
        setPlayingTurnId(null);
      }
    } catch {
      setPlayingTurnId(null);
    }
  };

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
      title: String(options.title || "Tommzy Intelligence Chat").slice(0, 200),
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

  const finalizeAndPersistAssistantTurn = async (
    sessionDocId: string,
    sessionCreatedAt: string,
    baseTitle: string,
    withUserMessages: ChatTurn[],
    finalizedTurn: ChatTurn,
    idToken: string | null
  ) => {
    const updatedTurns = [...withUserMessages, finalizedTurn];
    const userPromptsList = updatedTurns.filter((m) => m.role === "user").map((m) => m.text);
    const reachedTenPrompts = userPromptsList.length >= MAX_PROMPTS_PER_CHAT;

    if (reachedTenPrompts) {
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

  const maybeAutoJumpToDirectResult = (
    matchedUsers: MatchedAiUser[],
    directTargets: DirectAdminTarget[]
  ) => {
    if (!autoJumpDirect) return;
    if (matchedUsers.length === 1) {
      handleOpenMatchedUserDirect(matchedUsers[0]);
    } else if (directTargets.length > 0 && directTargets[0].type === "admin_tab") {
      handleExecuteDirectTarget(directTargets[0]);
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

    void persistSessionSnapshot(sessionDocId, withUserMessages, {
      title: baseTitle,
      isGrouped: false,
      groupedAt: null,
      existingCreatedAt: sessionCreatedAt
    }).catch(() => {});

    let finalizedTurn: ChatTurn;
    let idToken: string | null = null;
    let resolvedMatches: MatchedAiUser[] = [];
    let resolvedTargets: DirectAdminTarget[] = [];

    try {
      idToken = await auth.currentUser?.getIdToken().catch(() => null);
      const userDataset = buildCompactUserContext();
      const prodDataset = buildCompactProductContext();
      const healthSummary = buildPlatformHealthSummary(userDataset, prodDataset);
      const conversationHistory: TommzyConversationTurn[] = currentNonWelcome
        .filter((m) => !m.error && typeof m.text === "string" && m.text.trim())
        .slice(-10)
        .map((m) => ({ role: m.role, text: m.text }));

      const res = await fetch("/api/admin/ai-user-query", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify({
          prompt: cleanPrompt,
          usersContext: userDataset,
          productsContext: prodDataset,
          platformHealth: healthSummary,
          conversationHistory
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Unable to process Tommzy intelligence query");
      }

      resolvedMatches = Array.isArray(data.matchedUsers) ? data.matchedUsers : [];
      resolvedTargets = Array.isArray(data.directTargets) ? data.directTargets : [];
      const rawActions: TommzyActionRecord[] = Array.isArray(data.executedActions) ? data.executedActions : [];
      const resolvedActions = await executeClientSideActions(rawActions, idToken);

      finalizedTurn = {
        id: `a_${Date.now()}`,
        role: "assistant",
        text: data.answer || "Here is what I found across your Shopiversity operations.",
        matchedUsers: resolvedMatches,
        totalMatchCount:
          typeof data.totalMatchCount === "number" ? data.totalMatchCount : undefined,
        matchedProducts: Array.isArray(data.matchedProducts) ? data.matchedProducts : [],
        websiteIssues: Array.isArray(data.websiteIssues) ? data.websiteIssues : [],
        executedActions: resolvedActions,
        directTargets: resolvedTargets,
        followUpSuggestions: Array.isArray(data.followUpSuggestions)
          ? data.followUpSuggestions
          : [],
        createdAt: new Date().toISOString()
      };
    } catch (err: any) {
      finalizedTurn = {
        id: `e_${Date.now()}`,
        role: "assistant",
        text: err?.message || "Failed to query Tommzy intelligence service.",
        error: true,
        createdAt: new Date().toISOString()
      };
    }

    try {
      await finalizeAndPersistAssistantTurn(
        sessionDocId,
        sessionCreatedAt,
        baseTitle,
        withUserMessages,
        finalizedTurn,
        idToken
      );
      if (autoSpeakReplies && !finalizedTurn.error) {
        void handleSpeakTurn(finalizedTurn);
      }
      maybeAutoJumpToDirectResult(resolvedMatches, resolvedTargets);
    } catch (persistErr: any) {
      setMessages([createWelcomeTurn(), ...withUserMessages, finalizedTurn]);
      setChatActionError(persistErr?.message || "Conversation updated locally, but cloud save failed.");
    } finally {
      setLoading(false);
    }
  };

  // Website Voice Note Recording & Submission
  const cleanupVoiceRecorder = () => {
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setIsRecordingVoiceNote(false);
    setVoiceNoteSeconds(0);
  };

  React.useEffect(() => {
    return () => {
      cleanupVoiceRecorder();
    };
  }, []);

  const isInsideIframe = React.useCallback(() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  }, []);

  const requestMicrophoneStream = React.useCallback(async (): Promise<MediaStream> => {
    if (!navigator?.mediaDevices?.getUserMedia) {
      throw new Error("Microphone recording is unavailable in this browser context.");
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
    } catch {
      return await navigator.mediaDevices.getUserMedia({ audio: true });
    }
  }, []);

  const submitVoiceAudioBlob = React.useCallback(
    async (blob: Blob, mimeType: string) => {
      if (blob.size < 200) {
        setChatActionError("Voice note was too short. Speak clearly or pick a valid audio clip.");
        return;
      }

      setViewingSessionId(null);
      setRecentlyGroupedNotice(null);
      setLoading(true);
      setChatActionError(null);
      setMicBlockedInfo(null);

      try {
        const buffer = await blob.arrayBuffer();
        const audioBase64 = arrayBufferToBase64(new Uint8Array(buffer));
        const idToken = await auth.currentUser?.getIdToken().catch(() => null);
        if (!idToken) {
          throw new Error("Please sign in with your executive Admin account to send voice notes.");
        }
        const userDataset = buildCompactUserContext();
        const prodDataset = buildCompactProductContext();
        const healthSummary = buildPlatformHealthSummary(userDataset, prodDataset);
        const currentNonWelcomeForHistory = messages.filter((m) => m.id !== "welcome" && !m.error);
        const conversationHistory: TommzyConversationTurn[] = currentNonWelcomeForHistory
          .slice(-10)
          .map((m) => ({ role: m.role, text: m.text }));

        const res = await fetch("/api/admin/tommzy-voice-note", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`
          },
          body: JSON.stringify({
            audioBase64,
            mimeType,
            usersContext: userDataset,
            productsContext: prodDataset,
            platformHealth: healthSummary,
            conversationHistory,
            includeAudioReply: autoSpeakReplies
          })
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Tommzy could not transcribe your voice note.");
        }

        const transcriptText = String(data.transcript || "Voice Note Question").trim();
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
          text: transcriptText,
          isVoiceNote: true,
          createdAt: new Date().toISOString()
        };

        const withUserMessages = [...currentNonWelcome, userTurn];
        const baseTitle =
          existingActiveSession?.title ||
          derivePreviewTitle(withUserMessages.find((m) => m.role === "user")?.text || transcriptText);

        const resolvedMatches: MatchedAiUser[] = Array.isArray(data.matchedUsers)
          ? data.matchedUsers
          : [];
        const resolvedTargets: DirectAdminTarget[] = Array.isArray(data.directTargets)
          ? data.directTargets
          : [];
        const resolvedActions = await executeClientSideActions(
          Array.isArray(data.executedActions) ? data.executedActions : [],
          idToken
        );

        const assistantTurn: ChatTurn = {
          id: `a_${Date.now() + 1}`,
          role: "assistant",
          text: data.answer || "Here is what I found from your voice note.",
          matchedUsers: resolvedMatches,
          totalMatchCount:
            typeof data.totalMatchCount === "number" ? data.totalMatchCount : undefined,
          matchedProducts: Array.isArray(data.matchedProducts) ? data.matchedProducts : [],
          websiteIssues: Array.isArray(data.websiteIssues) ? data.websiteIssues : [],
          executedActions: resolvedActions,
          directTargets: resolvedTargets,
          followUpSuggestions: Array.isArray(data.followUpSuggestions)
            ? data.followUpSuggestions
            : [],
          createdAt: new Date().toISOString()
        };

        setActiveSessionId(sessionDocId);
        await finalizeAndPersistAssistantTurn(
          sessionDocId,
          sessionCreatedAt,
          baseTitle,
          withUserMessages,
          assistantTurn,
          idToken
        );

        if (data.replyAudioBase64) {
          playAudioBase64Wav(data.replyAudioBase64, assistantTurn.id);
        }
        maybeAutoJumpToDirectResult(resolvedMatches, resolvedTargets);
      } catch (err: any) {
        setChatActionError(err?.message || "Failed to send voice note to Tommzy.");
      } finally {
        setLoading(false);
      }
    },
    [
      activeSessionId,
      autoSpeakReplies,
      buildCompactProductContext,
      buildCompactUserContext,
      buildPlatformHealthSummary,
      executeClientSideActions,
      finalizeAndPersistAssistantTurn,
      maybeAutoJumpToDirectResult,
      messages,
      playAudioBase64Wav,
      sessions
    ]
  );

  const startVoiceNoteRecording = async () => {
    if (loading || isRecordingVoiceNote || callState !== "idle") return;
    setChatActionError(null);
    setMicBlockedInfo(null);
    try {
      const stream = await requestMicrophoneStream();
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "";
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (evt) => {
        if (evt.data && evt.data.size > 0) {
          audioChunksRef.current.push(evt.data);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecordingVoiceNote(true);
      setVoiceNoteSeconds(0);
      voiceTimerRef.current = window.setInterval(() => {
        setVoiceNoteSeconds((s) => s + 1);
      }, 1000);
    } catch (err: any) {
      const rawMsg = String(err?.message || err?.name || "");
      const inFrame = isInsideIframe();
      setMicBlockedInfo({
        mode: "voice_note",
        reason: inFrame
          ? "This embedded preview window blocked microphone capture. Open the app in a full browser tab, allow mic access, or tap Upload Audio Clip below."
          : rawMsg.toLowerCase().includes("denied") || err?.name === "NotAllowedError"
          ? "Microphone permission was blocked in your browser. Click the site lock/mic icon in your address bar to Allow Microphone, or upload an audio clip below."
          : rawMsg || "Could not access microphone.",
        isIframe: inFrame
      });
      cleanupVoiceRecorder();
    }
  };

  const handleVoiceFileSelected = async (evt: React.ChangeEvent<HTMLInputElement>) => {
    const file = evt.target.files?.[0];
    evt.target.value = "";
    if (!file) return;
    await submitVoiceAudioBlob(file, file.type || "audio/mp4");
  };

  const handleWhatsAppVoiceFileSelected = async (evt: React.ChangeEvent<HTMLInputElement>) => {
    const file = evt.target.files?.[0];
    evt.target.value = "";
    if (!file || loading) return;
    setLoading(true);
    setWaTestPreview(null);
    setChatActionError(null);
    try {
      const buffer = await file.arrayBuffer();
      const audioBase64 = arrayBufferToBase64(new Uint8Array(buffer));
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      const userDataset = buildCompactUserContext();
      const prodDataset = buildCompactProductContext();
      const healthSummary = buildPlatformHealthSummary(userDataset, prodDataset);
      const res = await fetch("/api/admin/tommzy-whatsapp-simulate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify({
          audioBase64,
          mimeType: file.type || "audio/ogg",
          usersContext: userDataset,
          productsContext: prodDataset,
          platformHealth: healthSummary,
          sendToRealWhatsApp: waSendReal
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "WhatsApp voice note failed.");
      }
      setWaTestPreview(
        `${data.transcript ? `Heard: "${data.transcript}"\n\n` : ""}${data.formattedWhatsAppMessage || data.answer}`
      );
      void fetchWhatsAppStatus();
    } catch (err: any) {
      setChatActionError(err?.message || "Could not process WhatsApp voice note.");
    } finally {
      setLoading(false);
    }
  };

  const cancelVoiceNoteRecording = () => {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      }
    } catch {
      // Ignore
    }
    cleanupVoiceRecorder();
  };

  const stopAndSendVoiceNote = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;

    recorder.onstop = async () => {
      const mimeType = recorder.mimeType || "audio/webm";
      const blob = new Blob(audioChunksRef.current, { type: mimeType });
      cleanupVoiceRecorder();
      await submitVoiceAudioBlob(blob, mimeType);
    };

    try {
      recorder.stop();
    } catch {
      cleanupVoiceRecorder();
    }
  };

  // Real-Time Phone Call with Tommzy on Website (/ws/tommzy-call)
  const stopTommzyCall = React.useCallback(() => {
    if (callDurationTimerRef.current) {
      window.clearInterval(callDurationTimerRef.current);
      callDurationTimerRef.current = null;
    }
    callActiveSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // Ignore
      }
    });
    callActiveSourcesRef.current = [];
    callNextStartTimeRef.current = 0;

    if (callProcessorRef.current) {
      try {
        callProcessorRef.current.disconnect();
      } catch {
        // Ignore
      }
      callProcessorRef.current = null;
    }
    if (callMicStreamRef.current) {
      callMicStreamRef.current.getTracks().forEach((t) => t.stop());
      callMicStreamRef.current = null;
    }
    if (callInputCtxRef.current) {
      void callInputCtxRef.current.close().catch(() => {});
      callInputCtxRef.current = null;
    }
    if (callOutputCtxRef.current) {
      void callOutputCtxRef.current.close().catch(() => {});
      callOutputCtxRef.current = null;
    }
    if (callWsRef.current) {
      try {
        callWsRef.current.close();
      } catch {
        // Ignore
      }
      callWsRef.current = null;
    }
    setCallState("idle");
    setCallMicAttached(false);
    setCallSeconds(0);
    setCallMuted(false);
  }, []);

  React.useEffect(() => {
    return () => {
      stopTommzyCall();
    };
  }, [stopTommzyCall]);

  const schedulePlaybackPcm24k = (b64: string) => {
    const ctx = callOutputCtxRef.current;
    if (!ctx || !b64) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    const floats = pcm16Base64ToFloat32(b64);
    const audioBuf = ctx.createBuffer(1, floats.length, 24000);
    audioBuf.copyToChannel(floats, 0);

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now, callNextStartTimeRef.current);
    src.start(startAt);
    callNextStartTimeRef.current = startAt + audioBuf.duration;

    callActiveSourcesRef.current.push(src);
    src.onended = () => {
      callActiveSourcesRef.current = callActiveSourcesRef.current.filter((s) => s !== src);
    };
  };

  const attachMicToLiveCall = React.useCallback(
    async (ws: WebSocket) => {
      const micStream = await requestMicrophoneStream();
      callMicStreamRef.current = micStream;
      const inputCtx = new AudioContext({ sampleRate: 16000 });
      callInputCtxRef.current = inputCtx;

      const source = inputCtx.createMediaStreamSource(micStream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      callProcessorRef.current = processor;

      source.connect(processor);
      processor.connect(inputCtx.destination);

      processor.onaudioprocess = (evt) => {
        if (callMutedRef.current || ws.readyState !== WebSocket.OPEN) return;
        const channel = evt.inputBuffer.getChannelData(0);
        const pcmB64 = float32ToPcm16Base64(channel);
        ws.send(JSON.stringify({ type: "audio", data: pcmB64 }));
      };
      setCallMicAttached(true);
      setMicBlockedInfo(null);
      setCallError(null);
    },
    [requestMicrophoneStream]
  );

  const retryMicDuringCall = React.useCallback(async () => {
    const ws = callWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      await attachMicToLiveCall(ws);
    } catch (err: any) {
      const inFrame = isInsideIframe();
      setMicBlockedInfo({
        mode: "call",
        reason: inFrame
          ? "Browser preview frame blocked microphone access. Open in a full tab to speak live, or type below to hear Tommzy reply by voice."
          : err?.message || "Microphone access was denied.",
        isIframe: inFrame
      });
    }
  }, [attachMicToLiveCall, isInsideIframe]);

  const sendLiveCallTextMessage = React.useCallback(() => {
    const clean = callTextDraft.trim();
    const ws = callWsRef.current;
    if (!clean || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (callOutputCtxRef.current?.state === "suspended") {
      void callOutputCtxRef.current.resume().catch(() => {});
    }
    ws.send(JSON.stringify({ type: "text", text: clean }));
    setCallTranscriptLines((prev) => [...prev.slice(-8), { speaker: "You", text: clean }]);
    setCallTextDraft("");
  }, [callTextDraft]);

  const startTommzyCall = React.useCallback(async () => {
    if (callState !== "idle") return;
    setCallError(null);
    setMicBlockedInfo(null);
    setCallMicAttached(false);
    setCallState("connecting");
    setCallTranscriptLines([]);
    setCallMatches([]);
    setCallProducts([]);
    setCallIssues([]);
    setCallActions([]);
    setCallDirectTargets([]);

    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      if (!idToken) {
        throw new Error("Admin sign-in is required to call Tommzy.");
      }

      const outputCtx = new AudioContext({ sampleRate: 24000 });
      callOutputCtxRef.current = outputCtx;
      callNextStartTimeRef.current = 0;

      // Try grabbing microphone stream; if browser/iframe denies permission, continue in Listen & Type Call Mode!
      let preGrabbedStream: MediaStream | null = null;
      try {
        preGrabbedStream = await requestMicrophoneStream();
      } catch (micErr: any) {
        const inFrame = isInsideIframe();
        setMicBlockedInfo({
          mode: "call",
          reason: inFrame
            ? "Embedded preview blocked mic permission. Tommzy is live in Listen & Type Voice Mode — type below to hear Tommzy answer aloud, or open in a full tab for hands-free mic."
            : micErr?.message || "Microphone permission denied. Tommzy connected in Listen & Type Voice Mode so you can still hear live voice answers.",
          isIframe: inFrame
        });
      }

      const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${wsProto}//${window.location.host}/ws/tommzy-call?token=${encodeURIComponent(idToken)}`);
      callWsRef.current = ws;

      ws.onopen = () => {
        const dataset = buildCompactUserContext();
        const prodDataset = buildCompactProductContext();
        const healthSummary = buildPlatformHealthSummary(dataset, prodDataset);
        ws.send(
          JSON.stringify({
            type: "context",
            usersContext: dataset,
            productsContext: prodDataset,
            platformHealth: healthSummary
          })
        );

        if (preGrabbedStream) {
          callMicStreamRef.current = preGrabbedStream;
          const inputCtx = new AudioContext({ sampleRate: 16000 });
          callInputCtxRef.current = inputCtx;
          const source = inputCtx.createMediaStreamSource(preGrabbedStream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          callProcessorRef.current = processor;
          source.connect(processor);
          processor.connect(inputCtx.destination);
          processor.onaudioprocess = (evt) => {
            if (callMutedRef.current || ws.readyState !== WebSocket.OPEN) return;
            const channel = evt.inputBuffer.getChannelData(0);
            const pcmB64 = float32ToPcm16Base64(channel);
            ws.send(JSON.stringify({ type: "audio", data: pcmB64 }));
          };
          setCallMicAttached(true);
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "ready") {
            setCallState("active");
            callDurationTimerRef.current = window.setInterval(() => {
              setCallSeconds((s) => s + 1);
            }, 1000);
          } else if (msg.type === "audio" && msg.data) {
            schedulePlaybackPcm24k(msg.data);
          } else if (msg.type === "interrupted") {
            callActiveSourcesRef.current.forEach((s) => {
              try {
                s.stop();
              } catch {
                // Ignore
              }
            });
            callActiveSourcesRef.current = [];
            callNextStartTimeRef.current = 0;
          } else if (msg.type === "inputTranscript" && msg.text) {
            setCallTranscriptLines((prev) => [...prev.slice(-8), { speaker: "You", text: msg.text }]);
          } else if (msg.type === "outputTranscript" && msg.text) {
            setCallTranscriptLines((prev) => [...prev.slice(-8), { speaker: "Tommzy", text: msg.text }]);
          } else if (msg.type === "intelligenceMatches") {
            if (Array.isArray(msg.matchedUsers)) setCallMatches(msg.matchedUsers);
            if (Array.isArray(msg.matchedProducts)) setCallProducts(msg.matchedProducts);
            if (Array.isArray(msg.websiteIssues)) setCallIssues(msg.websiteIssues);
            if (Array.isArray(msg.executedActions)) setCallActions(msg.executedActions);
            if (Array.isArray(msg.directTargets)) setCallDirectTargets(msg.directTargets);
          } else if (msg.type === "error") {
            setCallError(msg.message || "Call ended unexpectedly.");
            stopTommzyCall();
          } else if (msg.type === "closed") {
            stopTommzyCall();
          }
        } catch {
          // Ignore invalid packet
        }
      };

      ws.onerror = () => {
        setCallError("Live voice call connection failed. You can also ask Tommzy by voice note or audio upload.");
        stopTommzyCall();
      };
    } catch (err: any) {
      setCallError(err?.message || "Unable to start live voice call with Tommzy.");
      stopTommzyCall();
    }
  }, [
    callState,
    buildCompactUserContext,
    buildCompactProductContext,
    buildPlatformHealthSummary,
    isInsideIframe,
    requestMicrophoneStream,
    stopTommzyCall
  ]);

  React.useEffect(() => {
    if (autoStartCall && !autoCallStartedRef.current && callState === "idle") {
      autoCallStartedRef.current = true;
      void startTommzyCall();
    }
  }, [autoStartCall, callState, startTommzyCall]);

  const handleTestWhatsAppQuery = async () => {
    const clean = waTestInput.trim();
    if (!clean || loading) return;
    setLoading(true);
    setWaTestPreview(null);
    setChatActionError(null);
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      const userDataset = buildCompactUserContext();
      const prodDataset = buildCompactProductContext();
      const healthSummary = buildPlatformHealthSummary(userDataset, prodDataset);
      const res = await fetch("/api/admin/tommzy-whatsapp-simulate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify({
          prompt: clean,
          usersContext: userDataset,
          productsContext: prodDataset,
          platformHealth: healthSummary,
          sendToRealWhatsApp: waSendReal
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "WhatsApp query failed.");
      }
      setWaTestPreview(data.formattedWhatsAppMessage || data.answer);
      setWaTestInput("");
      void fetchWhatsAppStatus();
    } catch (err: any) {
      setChatActionError(err?.message || "Could not run WhatsApp query.");
    } finally {
      setLoading(false);
    }
  };

  const handleCopyText = (val: string, key: string) => {
    void navigator.clipboard?.writeText(val).catch(() => {});
    setWaCopiedKey(key);
    window.setTimeout(() => setWaCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden flex flex-col">
      {/* Top Header */}
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-zinc-950/60">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight">
                Tommzy
              </h3>
              <span className="px-2 py-0.5 rounded bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 text-[10px] font-bold uppercase tracking-wider">
                Admin Intelligence
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-zinc-400">
              Direct dossier jumps · Website voice notes &amp; calls · WhatsApp (08147204142) · Auto-groups every 10 prompts
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!viewedSession && (
            <span className="px-2.5 py-1 rounded-md bg-slate-900 dark:bg-zinc-800 text-white text-[11px] font-bold tabular-nums">
              Prompts: {activePromptCount} / {MAX_PROMPTS_PER_CHAT}
            </span>
          )}

          {/* Live Voice Call Button */}
          {callState === "idle" ? (
            <button
              type="button"
              onClick={() => void startTommzyCall()}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Call Tommzy</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopTommzyCall}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer animate-pulse"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              <span>End Call ({formatTimer(callSeconds)})</span>
            </button>
          )}

          {/* WhatsApp Integration Drawer Button */}
          <button
            type="button"
            onClick={() => setShowWhatsAppPanel((prev) => !prev)}
            className={cn(
              "px-3 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors",
              showWhatsAppPanel
                ? "bg-green-600 border-green-600 text-white"
                : "bg-white dark:bg-zinc-800 border-green-500/50 text-green-700 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-950/30"
            )}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>WhatsApp · 08147204142</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoSpeakReplies((v) => !v)}
            title="Speak Tommzy responses aloud automatically"
            className={cn(
              "px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer",
              autoSpeakReplies
                ? "bg-orange-600 border-orange-600 text-white"
                : "bg-white dark:bg-zinc-800 border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300"
            )}
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Voice Reply</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoJumpDirect((v) => !v)}
            title="Automatically open exact dossier/tab when a single direct match is found"
            className={cn(
              "px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer",
              autoJumpDirect
                ? "bg-indigo-600 border-indigo-600 text-white"
                : "bg-white dark:bg-zinc-800 border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300"
            )}
          >
            <Navigation className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Auto-Jump</span>
          </button>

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

      {/* Live Website Phone Call Overlay Bar */}
      {(callState !== "idle" || callError) && (
        <div className="p-4 sm:px-6 border-b border-slate-200 dark:border-zinc-800 bg-slate-900 text-white space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={cn(
                  "w-10 h-10 rounded-full flex items-center justify-center",
                  callState === "active"
                    ? "bg-emerald-500 animate-pulse"
                    : callState === "connecting"
                    ? "bg-amber-500 animate-pulse"
                    : "bg-red-600"
                )}
              >
                <Phone className="w-5 h-5 text-white" />
              </div>
              <div>
                <p className="text-sm font-black">
                  {callState === "connecting"
                    ? "Connecting live voice call to Tommzy..."
                    : callState === "active"
                    ? `Live Call with Tommzy · ${formatTimer(callSeconds)}${callMicAttached ? "" : " (Listen & Type)"}`
                    : "Tommzy Voice Call"}
                </p>
                <p className="text-[11px] text-slate-300">
                  {callMicAttached
                    ? "Speak naturally — Tommzy searches live records and pushes clickable shortcuts right here."
                    : "Mic blocked by browser/frame — type below or retry mic while hearing Tommzy speak live."}
                </p>
              </div>
            </div>

            {callState !== "idle" && (
              <div className="flex flex-wrap items-center gap-2">
                {!callMicAttached ? (
                  <button
                    type="button"
                    onClick={() => void retryMicDuringCall()}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Enable Mic</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCallMuted((m) => !m)}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer",
                      callMuted ? "bg-amber-500 text-slate-950" : "bg-white/15 hover:bg-white/25 text-white"
                    )}
                  >
                    {callMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    <span>{callMuted ? "Muted" : "Mute Mic"}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={stopTommzyCall}
                  className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                  <span>Hang Up</span>
                </button>
              </div>
            )}
          </div>

          {callError && (
            <div className="p-2.5 rounded-lg bg-red-500/20 border border-red-400/40 text-xs text-red-200 flex items-center justify-between gap-2">
              <span>{callError}</span>
              <button type="button" onClick={() => setCallError(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {micBlockedInfo && micBlockedInfo.mode === "call" && (
            <div className="p-2.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2">
              <span className="flex-1 min-w-[200px]">{micBlockedInfo.reason}</span>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={typeof window !== "undefined" ? window.location.href : "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded bg-white text-slate-900 font-bold text-[11px] flex items-center gap-1"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Open Full Tab</span>
                </a>
                <button
                  type="button"
                  onClick={() => void retryMicDuringCall()}
                  className="px-2.5 py-1 rounded bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
                >
                  Retry Mic
                </button>
              </div>
            </div>
          )}

          {callState === "active" && !callMicAttached && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendLiveCallTextMessage();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={callTextDraft}
                onChange={(e) => setCallTextDraft(e.target.value)}
                placeholder="Type what you want to say on the call — Tommzy answers in voice..."
                className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-white/10 border border-white/20 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                disabled={!callTextDraft.trim()}
                className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-xs font-bold cursor-pointer shrink-0"
              >
                Speak Reply
              </button>
            </form>
          )}

          {callTranscriptLines.length > 0 && (
            <div className="bg-black/30 rounded-lg p-3 space-y-1 max-h-32 overflow-y-auto text-xs">
              {callTranscriptLines.map((line, idx) => (
                <p key={idx} className={line.speaker === "Tommzy" ? "text-emerald-300" : "text-slate-200"}>
                  <strong>{line.speaker}:</strong> {line.text}
                </p>
              ))}
            </div>
          )}

          {(callDirectTargets.length > 0 ||
            callMatches.length > 0 ||
            callProducts.length > 0 ||
            callIssues.length > 0 ||
            callActions.length > 0) && (
            <div className="space-y-2 pt-1">
              {callActions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {callActions.slice(0, 3).map((act) => (
                    <span
                      key={act.actionId}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold"
                    >
                      {act.title}
                    </span>
                  ))}
                </div>
              )}
              {callDirectTargets.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {callDirectTargets.slice(0, 4).map((t, i) => (
                    <button
                      key={`${t.urlPath}_${i}`}
                      type="button"
                      onClick={() => handleExecuteDirectTarget(t)}
                      className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
              )}
              {callIssues.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {callIssues.slice(0, 4).map((iss) => (
                    <button
                      key={iss.id}
                      type="button"
                      onClick={() => handleExecuteDirectTarget(iss.target)}
                      className="p-2 rounded-lg bg-amber-500/15 border border-amber-400/30 text-left text-xs text-amber-100 hover:bg-amber-500/25 cursor-pointer"
                    >
                      <span className="font-bold block truncate">[{iss.severity.toUpperCase()}] {iss.title}</span>
                      <span className="text-[10px] text-amber-200">{iss.target.label}</span>
                    </button>
                  ))}
                </div>
              )}
              {callProducts.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {callProducts.slice(0, 3).map((p) => (
                    <button
                      key={`call_prod_${p.id}`}
                      type="button"
                      onClick={() =>
                        handleExecuteDirectTarget({
                          type: "admin_tab",
                          adminTab: "products",
                          searchQuery: p.name,
                          label: p.name,
                          urlPath: `/?tab=admin&adminTab=products&q=${encodeURIComponent(p.name)}`
                        })
                      }
                      className="p-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-left space-y-0.5 cursor-pointer"
                    >
                      <p className="text-xs font-bold text-white truncate">{p.name}</p>
                      <p className="text-[10px] text-amber-300 tabular-nums">
                        ₦{Number(p.price || 0).toLocaleString()} · {p.unitsSold} sold · {p.wishlistCount} wishlists
                      </p>
                    </button>
                  ))}
                </div>
              )}
              {callMatches.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {callMatches.slice(0, 6).map((mu) => (
                    <button
                      key={`call_${mu.uid}`}
                      type="button"
                      onClick={() => handleOpenMatchedUserDirect(mu)}
                      className="p-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-left space-y-1 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px]">
                        <span className="font-mono font-bold text-amber-300">{mu.userCode}</span>
                        <span className="uppercase text-[10px] text-slate-300">{mu.role}</span>
                      </div>
                      <p className="text-xs font-bold text-white truncate">{mu.displayName}</p>
                      <p className="text-[10px] text-emerald-300 font-semibold flex items-center gap-1">
                        <ExternalLink className="w-3 h-3" />
                        {mu.directSectionLabel || "Open User Dossier"}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* WhatsApp Integration & Voice Bridge Drawer (08147204142) */}
      {showWhatsAppPanel && (
        <div className="p-4 sm:p-6 border-b border-slate-200 dark:border-zinc-800 bg-emerald-50/50 dark:bg-emerald-950/15 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-green-600" />
                <h4 className="text-sm font-black text-slate-900 dark:text-white">
                  Tommzy WhatsApp &amp; Voice Line (+234 814 720 4142)
                </h4>
              </div>
              <p className="text-xs text-slate-600 dark:text-zinc-400">
                Only messages, voice notes, and calls from <strong>08147204142</strong> (+2348147204142) are authorized to query Tommzy on WhatsApp.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {waStatus?.businessWhatsAppNumber ? (
                <>
                  <a
                    href={`https://wa.me/${waStatus.businessWhatsAppNumber.replace(/^\+/, "")}?text=${encodeURIComponent("Hi Tommzy, show best product and any website issues")}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Open WhatsApp Chat</span>
                  </a>
                  <a
                    href={`tel:${waStatus.businessWhatsAppNumber}`}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold flex items-center gap-1.5"
                  >
                    <PhoneCall className="w-3.5 h-3.5" />
                    <span>Call Tommzy Voice Line</span>
                  </a>
                </>
              ) : (
                <span className="px-2.5 py-1 rounded-md bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-[11px] font-bold">
                  Set Business Number &amp; WhatsApp Token in Secrets to Go Live
                </span>
              )}
              <button
                type="button"
                onClick={() => void fetchWhatsAppStatus()}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={cn("w-3.5 h-3.5", waLoading && "animate-spin")} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Channel Readiness Badges */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-700 dark:text-zinc-200">Meta Text &amp; Voice Notes</span>
              <span
                className={cn(
                  "px-2 py-0.5 rounded text-[10px] font-bold uppercase",
                  waStatus?.metaCloudConfigured
                    ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                    : "bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
                )}
              >
                {waStatus?.metaCloudConfigured ? "Live" : "Needs Token"}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-700 dark:text-zinc-200">WhatsApp Calling API</span>
              <span
                className={cn(
                  "px-2 py-0.5 rounded text-[10px] font-bold uppercase flex items-center gap-1",
                  waStatus?.metaCallingReady
                    ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                    : "bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
                )}
              >
                <Radio className="w-3 h-3" />
                {waStatus?.metaCallingReady ? "Ready" : "Webhook Ready"}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-700 dark:text-zinc-200">Twilio Voice Stream</span>
              <span
                className={cn(
                  "px-2 py-0.5 rounded text-[10px] font-bold uppercase",
                  waStatus?.twilioConfigured
                    ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                    : "bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300"
                )}
              >
                {waStatus?.twilioConfigured ? "Live" : "Optional"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Webhook Endpoints & Live Sync Status */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900 dark:text-white">
                  WhatsApp &amp; Voice Call Webhooks
                </span>
                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {waStatus ? `${waStatus.syncedUsersCount} accounts · ${waStatus.syncedProductsCount ?? 0} products synced` : "Syncing..."}
                </span>
              </div>

              {waStatus?.webhookUrls && (
                <div className="space-y-1.5">
                  {[
                    { key: "meta", label: "Meta Cloud API (Subscribe: messages + calls)", url: waStatus.webhookUrls.metaWhatsApp },
                    { key: "twilioWa", label: "Twilio WhatsApp Webhook", url: waStatus.webhookUrls.twilioWhatsApp },
                    { key: "twilioVoice", label: "Twilio Live Voice Call Bridge", url: waStatus.webhookUrls.twilioVoiceCall }
                  ].map((item) => (
                    <div key={item.key} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 dark:bg-zinc-800/70 border border-slate-200 dark:border-zinc-700">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase text-slate-500">{item.label}</p>
                        <p className="font-mono text-[11px] text-slate-800 dark:text-zinc-200 truncate">{item.url}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyText(item.url, item.key)}
                        className="px-2 py-1 rounded bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {waCopiedKey === item.key ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                        <span>{waCopiedKey === item.key ? "Copied" : "Copy"}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 text-[11px] text-slate-700 dark:text-zinc-300 space-y-1">
                <p className="font-bold text-emerald-900 dark:text-emerald-200">
                  How Direct WhatsApp Text, Voice Notes &amp; Voice Calls Work:
                </p>
                <p>
                  1. Add <strong>WHATSAPP_ACCESS_TOKEN</strong>, <strong>WHATSAPP_PHONE_NUMBER_ID</strong>, <strong>WHATSAPP_VERIFY_TOKEN</strong>, and <strong>WHATSAPP_BUSINESS_NUMBER</strong> in Settings &rarr; Secrets.
                </p>
                <p>
                  2. In Meta App Dashboard, set the Webhook URL above and subscribe to <strong>messages</strong> AND <strong>calls</strong> (enable WhatsApp Business Calling on your number) so calling Tommzy directly inside WhatsApp connects straight to live Gemini Voice.
                </p>
              </div>
            </div>

            {/* Test WhatsApp Dispatch & Recent Logs */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-2.5 text-xs">
              <p className="font-bold text-slate-900 dark:text-white">
                Preview / Send WhatsApp Reply to 08147204142
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={waTestInput}
                  onChange={(e) => setWaTestInput(e.target.value)}
                  placeholder="Ask Tommzy as 08147204142..."
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-800 border border-slate-300 dark:border-zinc-700 text-xs text-slate-900 dark:text-white"
                />
                <input
                  ref={waVoiceFileInputRef}
                  type="file"
                  accept="audio/*"
                  capture="user"
                  onChange={(e) => void handleWhatsAppVoiceFileSelected(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => waVoiceFileInputRef.current?.click()}
                  title="Send/Upload audio clip as WhatsApp Voice Note from 08147204142"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 hover:border-green-600 text-slate-700 dark:text-zinc-200 text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">VN Clip</span>
                </button>
                <button
                  type="button"
                  disabled={loading || !waTestInput.trim()}
                  onClick={() => void handleTestWhatsAppQuery()}
                  className="px-3 py-2 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
                >
                  Run
                </button>
              </div>
              {waStatus?.metaCloudConfigured && (
                <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={waSendReal}
                    onChange={(e) => setWaSendReal(e.target.checked)}
                    className="rounded"
                  />
                  <span>Also deliver this reply directly to +234 814 720 4142 on WhatsApp</span>
                </label>
              )}

              {waTestPreview && (
                <pre className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-[11px] whitespace-pre-wrap font-sans text-slate-800 dark:text-zinc-200 max-h-40 overflow-y-auto">
                  {waTestPreview}
                </pre>
              )}

              {waStatus && waStatus.recentWhatsAppLogs.length > 0 && (
                <div className="space-y-1.5 pt-1 max-h-32 overflow-y-auto">
                  <span className="text-[10px] font-bold uppercase text-slate-500">
                    Recent WhatsApp &amp; Voice Inquiries
                  </span>
                  {waStatus.recentWhatsAppLogs.slice(0, 4).map((log) => (
                    <div
                      key={log.id}
                      className="p-2 rounded-lg bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-700 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-slate-900 dark:text-white truncate">
                          [{log.inputType}] {log.promptText}
                        </p>
                        <p className="text-[10px] text-slate-500 truncate">
                          {log.matchedCount} match(es) · {new Date(log.createdAt).toLocaleTimeString()}
                        </p>
                      </div>
                      {log.directTargets?.[0] && (
                        <button
                          type="button"
                          onClick={() => handleExecuteDirectTarget(log.directTargets[0])}
                          className="px-2 py-1 rounded bg-orange-600 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                        >
                          Go Direct
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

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
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                      Ongoing Chats ({ongoingChats.length})
                    </span>
                  </div>
                  {ongoingChats.length === 0 ? (
                    <p className="text-[11px] text-slate-500 dark:text-zinc-500 px-1 py-1">
                      Your Tommzy prompts auto-save here.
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
                      Chats automatically group under a title when they reach {MAX_PROMPTS_PER_CHAT} prompts.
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
          {/* Sub-header */}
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

          {/* Microphone Permission Recovery Notice (Voice Note) */}
          {micBlockedInfo && micBlockedInfo.mode === "voice_note" && (
            <div className="mx-4 sm:mx-6 mt-3 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-100 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <MicOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold">Microphone Access Blocked</p>
                    <p className="text-[11px] opacity-90">{micBlockedInfo.reason}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMicBlockedInfo(null)}
                  className="p-0.5 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={typeof window !== "undefined" ? window.location.href : "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-bold flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Full Tab (Enable Mic)</span>
                </a>
                <button
                  type="button"
                  onClick={() => audioFileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Record / Upload Audio Clip</span>
                </button>
                <button
                  type="button"
                  onClick={() => void startVoiceNoteRecording()}
                  className="px-3 py-1.5 rounded-lg border border-amber-400 dark:border-amber-700 text-[11px] font-semibold cursor-pointer"
                >
                  Retry Mic
                </button>
              </div>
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

          {/* Auto-Grouped Banner */}
          {!viewedSession && recentlyGroupedNotice && (
            <div className="mx-4 sm:mx-6 mt-3 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FolderArchive className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                    10-Prompt Tommzy Chat Grouped &amp; Saved: &ldquo;{recentlyGroupedNotice.title}&rdquo;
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

          {/* Confirm Delete Banner */}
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
                      ? "max-w-[85%] sm:max-w-lg px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-orange-600 text-white text-xs sm:text-sm leading-relaxed space-y-1"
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
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 flex-1">
                          {turn.error ? (
                            <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                          ) : (
                            <Bot className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
                          )}
                          <div className="space-y-1 flex-1">
                            {turn.id !== "welcome" && !turn.error && (
                              <span className="text-[10px] font-black uppercase tracking-wider text-orange-600 dark:text-orange-400 block">
                                Tommzy
                              </span>
                            )}
                            <p className="text-xs sm:text-sm text-slate-800 dark:text-zinc-100 leading-relaxed whitespace-pre-line">
                              {turn.text}
                            </p>
                          </div>
                        </div>
                        {!turn.error && (
                          <button
                            type="button"
                            onClick={() => void handleSpeakTurn(turn)}
                            title="Listen to Tommzy"
                            className={cn(
                              "p-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer",
                              playingTurnId === turn.id
                                ? "bg-orange-600 border-orange-600 text-white"
                                : "bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:border-orange-500"
                            )}
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Direct Jump Buttons straight to exact module or dossier section */}
                      {turn.directTargets && turn.directTargets.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {turn.directTargets.map((target, idx) => (
                            <button
                              key={`${turn.id}_dir_${idx}`}
                              type="button"
                              onClick={() => handleExecuteDirectTarget(target)}
                              className={cn(
                                "px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors",
                                idx === 0
                                  ? "bg-orange-600 hover:bg-orange-700 text-white shadow-sm"
                                  : "bg-white dark:bg-zinc-900 border border-orange-300 dark:border-orange-800 text-orange-700 dark:text-orange-300 hover:bg-orange-50 dark:hover:bg-orange-950/30"
                              )}
                            >
                              <Navigation className="w-3.5 h-3.5" />
                              <span>{target.label}</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Automated Actions Executed / Queued */}
                      {turn.executedActions && turn.executedActions.length > 0 && (
                        <div className="space-y-2 pt-1">
                          {turn.executedActions.map((act) => {
                            const isSuccess = act.status === "completed";
                            const isWarn = act.status === "needs_confirmation" || act.status === "queued" || act.status === "ready_for_client";
                            return (
                              <div
                                key={act.actionId}
                                className={cn(
                                  "p-3 rounded-lg border flex items-start justify-between gap-3 text-xs",
                                  isSuccess
                                    ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200"
                                    : isWarn
                                    ? "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200"
                                    : "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200"
                                )}
                              >
                                <div className="flex items-start gap-2 min-w-0">
                                  {isSuccess ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                  ) : (
                                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                  )}
                                  <div className="space-y-0.5">
                                    <p className="font-bold">{act.title}</p>
                                    <p className="text-[11px] opacity-90">{act.detail}</p>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Website & Platform Health Diagnostic Alerts */}
                      {turn.websiteIssues && turn.websiteIssues.length > 0 && (
                        <div className="space-y-2 pt-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 block">
                            Website &amp; Operations Health ({turn.websiteIssues.length})
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {turn.websiteIssues.map((iss) => (
                              <div
                                key={`${turn.id}_iss_${iss.id}`}
                                className={cn(
                                  "p-3 rounded-lg border flex flex-col justify-between gap-2 bg-white dark:bg-zinc-900",
                                  iss.severity === "critical"
                                    ? "border-red-300 dark:border-red-900/70"
                                    : iss.severity === "warning"
                                    ? "border-amber-300 dark:border-amber-900/70"
                                    : "border-slate-200 dark:border-zinc-700"
                                )}
                              >
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span
                                      className={cn(
                                        "px-1.5 py-0.5 rounded text-[10px] font-bold uppercase",
                                        iss.severity === "critical"
                                          ? "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300"
                                          : iss.severity === "warning"
                                          ? "bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
                                          : "bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300"
                                      )}
                                    >
                                      {iss.severity}
                                    </span>
                                    <span className="text-[10px] font-semibold text-slate-500 dark:text-zinc-400">
                                      {iss.category}
                                    </span>
                                  </div>
                                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                                    {iss.title}
                                  </p>
                                  <p className="text-[11px] text-slate-600 dark:text-zinc-400 leading-snug">
                                    {iss.detail}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleExecuteDirectTarget(iss.target)}
                                  className="w-full py-1.5 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                                >
                                  <Wrench className="w-3 h-3" />
                                  <span>{iss.target.label}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Product Catalog Intelligence Cards */}
                      {turn.matchedProducts && turn.matchedProducts.length > 0 && (
                        <div className="space-y-2 pt-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 block">
                            Product Intelligence ({turn.matchedProducts.length})
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {turn.matchedProducts.map((prod) => (
                              <div
                                key={`${turn.id}_prod_${prod.id}`}
                                className="p-3 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 flex flex-col justify-between gap-2.5"
                              >
                                <div className="flex items-start gap-2.5">
                                  <img
                                    src={resolveSafeImageSrc(prod.imageUrl, "/placeholder-product.png")}
                                    alt={prod.name}
                                    className="w-12 h-12 rounded-lg object-cover bg-slate-100 dark:bg-zinc-800 shrink-0"
                                    onError={(e) =>
                                      handleSafeImageError(e, {
                                        localFallback: "/placeholder-product.png",
                                        fallbackLabel: prod.name
                                      })
                                    }
                                    referrerPolicy="no-referrer"
                                  />
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                      {prod.name}
                                    </p>
                                    <p className="text-xs font-black text-orange-600 dark:text-orange-400 tabular-nums">
                                      ₦{Number(prod.price || 0).toLocaleString()}
                                    </p>
                                    <p className="text-[10px] text-slate-500 dark:text-zinc-400 truncate">
                                      {prod.sellerName || "Seller"} {prod.sellerCode ? `(${prod.sellerCode})` : ""}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-700 dark:text-zinc-300 tabular-nums">
                                  <span className="inline-flex items-center gap-1">
                                    <ShoppingBag className="w-3 h-3 text-emerald-600" />
                                    {prod.unitsSold} sold (₦{Number(prod.revenueNgn || 0).toLocaleString()})
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <Heart className="w-3 h-3 text-rose-500" />
                                    {prod.wishlistCount}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <Eye className="w-3 h-3 text-indigo-500" />
                                    {prod.viewCount}
                                  </span>
                                </div>

                                {prod.issues && prod.issues.length > 0 && (
                                  <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                    Issues: {prod.issues.join(" · ")}
                                  </p>
                                )}

                                <div className="grid grid-cols-2 gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleExecuteDirectTarget({
                                        type: "admin_tab",
                                        adminTab: "products",
                                        searchQuery: prod.name,
                                        label: `Open ${prod.name}`,
                                        urlPath: `/?tab=admin&adminTab=products&q=${encodeURIComponent(prod.name)}`
                                      })
                                    }
                                    className="py-1.5 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                                  >
                                    <Package className="w-3 h-3" />
                                    <span>Catalog</span>
                                  </button>
                                  {prod.sellerId && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onInspectUserById(prod.sellerId, {
                                          section: "sold",
                                          search: prod.name,
                                          focusArea: "activity"
                                        })
                                      }
                                      className="py-1.5 px-2 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-200 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer hover:border-orange-500"
                                    >
                                      <UserCheck className="w-3 h-3" />
                                      <span>Seller</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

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

                                <div className="flex flex-col gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenMatchedUserDirect(mu)}
                                    className="w-full py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                                  >
                                    <UserCheck className="w-3.5 h-3.5" />
                                    <span>{mu.directSectionLabel || "Open User Dossier"}</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                </div>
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
                    <>
                      {turn.isVoiceNote && (
                        <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-orange-200 dark:text-amber-100">
                          <Mic className="w-3 h-3" />
                          <span>Voice Note Transcript</span>
                        </div>
                      )}
                      <span className="block">{turn.text}</span>
                    </>
                  )}
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-400 px-2">
                <Loader2 className="w-4 h-4 animate-spin text-orange-600" />
                <span>
                  Tommzy is checking live records and preparing your answer...
                </span>
              </div>
            )}
          </div>

          {/* Input Bar + Voice Note Recorder */}
          {isRecordingVoiceNote ? (
            <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-zinc-800 bg-red-50 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-3 h-3 rounded-full bg-red-600 animate-ping" />
                <span className="text-xs sm:text-sm font-bold text-red-700 dark:text-red-300 tabular-nums">
                  Recording Voice Note for Tommzy · {formatTimer(voiceNoteSeconds)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cancelVoiceNoteRecording}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold text-slate-700 dark:text-zinc-200 flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
                <button
                  type="button"
                  onClick={stopAndSendVoiceNote}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Send Voice Note</span>
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitQuery();
              }}
              className="p-3 sm:p-4 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 flex items-center gap-2"
            >
              <input
                ref={audioFileInputRef}
                type="file"
                accept="audio/*"
                capture="user"
                onChange={(e) => void handleVoiceFileSelected(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => void startVoiceNoteRecording()}
                disabled={loading || callState !== "idle"}
                title="Tap to record a voice note for Tommzy"
                aria-label="Record voice note for Tommzy"
                className="p-2.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-orange-500 hover:text-orange-600 text-slate-700 dark:text-zinc-200 disabled:opacity-50 shrink-0 cursor-pointer transition-colors"
              >
                <Mic className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => audioFileInputRef.current?.click()}
                disabled={loading || callState !== "idle"}
                title="Upload or capture an audio clip as voice note"
                aria-label="Upload audio clip for Tommzy"
                className="p-2.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-orange-500 hover:text-orange-600 text-slate-700 dark:text-zinc-200 disabled:opacity-50 shrink-0 cursor-pointer transition-colors"
              >
                <Upload className="w-4 h-4" />
              </button>

              <input
                type="text"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder={
                  viewedSession
                    ? "Ask Tommzy a new question in your active chat..."
                    : `Ask Tommzy or tap the voice note mic (${activePromptCount}/${MAX_PROMPTS_PER_CHAT} prompts)...`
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
                <span className="hidden sm:inline">Ask Tommzy</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
