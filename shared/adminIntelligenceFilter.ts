export interface AdminAiUserRecord {
  uid: string;
  userCode: string;
  displayName: string;
  businessName?: string;
  username?: string;
  email: string;
  phoneNumber?: string;
  role: string;
  rawRole?: string;
  schoolName?: string;
  state?: string;
  city?: string;
  status: string;
  statusLabel?: string;
  isVerified: boolean;
  hasIdentityDocs?: boolean;
  isProfileComplete?: boolean;
  verificationStatus?: string;
  missingVerificationFields?: string[];
  isSuspended?: boolean;
  isBanned?: boolean;
  banType?: string;
  suspensionReason?: string;
  isHibernated?: boolean;
  isDeleted?: boolean;
  createdAt?: string;
  deletedAt?: string;
  reportCount: number;
  activeReportCount?: number;
  dismissedReportCount?: number;
  reportsSubmittedCount?: number;
  reportReasons?: string[];
  disputeCount?: number;
  disputeReasons?: string[];
  strikeCount?: number;
  chatViolationCount?: number;
  productViolationCount?: number;
  moderationViolationCount?: number;
  logisticsDefaultCount?: number;
  logisticsDefaultReasons?: string[];
  deliveryDepositPaid?: boolean;
  deliveryDepositBalance?: number;
  logisticsCoveredCampuses?: string[];
  logisticsBaseFee?: number;
  orderedCount?: number;
  soldCount?: number;
  deliveredCount?: number;
  cartCount?: number;
  wishlistCount?: number;
  viewCount?: number;
  totalSpent?: number;
  totalRevenue?: number;
  highestBoughtProduct?: string;
  highestSoldProduct?: string;
  highestDeliveredProduct?: string;
  ordered?: any[];
  sold?: any[];
  delivered?: any[];
  carted?: any[];
  viewed?: any[];
  wishlisted?: any[];
  deletedProducts?: any[];
}

export type DossierSectionId =
  | "all"
  | "viewed"
  | "wishlisted"
  | "carted"
  | "ordered"
  | "sold"
  | "delivered"
  | "deleted"
  | "trust";

export type DossierFocusArea = "overview" | "documents" | "profile" | "moderation" | "activity";

export interface DirectAdminTarget {
  type: "dossier" | "admin_tab";
  label: string;
  uid?: string;
  userCode?: string;
  displayName?: string;
  section?: DossierSectionId;
  focusArea?: DossierFocusArea;
  adminTab?: string;
  userCategoryFilter?: string;
  searchQuery?: string;
  urlPath: string;
}

export interface FormattedMatchedAiUser {
  uid: string;
  userCode: string;
  displayName: string;
  email: string;
  role: string;
  isDeleted: boolean;
  isVerified: boolean;
  isProfileComplete: boolean;
  reportCount: number;
  activeReportCount: number;
  disputeCount: number;
  strikeCount: number;
  isSuspended: boolean;
  isBanned: boolean;
  reason: string;
  highlightLabel: string;
  highlightValue: string;
  totalSpent: number;
  totalRevenue: number;
  directSection: DossierSectionId;
  directSectionLabel: string;
  directFocusArea: DossierFocusArea;
  directSearchQuery?: string;
  directUrlPath?: string;
}

export interface AdminAiProductRecord {
  id: string;
  name: string;
  category?: string;
  price: number;
  stock: number;
  status: string;
  isDeleted?: boolean;
  isHibernated?: boolean;
  isDraft?: boolean;
  sellerId: string;
  sellerName?: string;
  sellerEmail?: string;
  sellerCode?: string;
  sellerVerified?: boolean;
  sellerActive?: boolean;
  imageUrl?: string;
  rating?: number;
  reviewCount?: number;
  viewCount: number;
  wishlistCount: number;
  cartCount: number;
  orderCount: number;
  unitsSold: number;
  revenueNgn: number;
  issues?: string[];
  createdAt?: string;
}

export interface PlatformHealthSummary {
  totalUsers?: number;
  totalProducts?: number;
  totalOrders?: number;
  openReportsCount?: number;
  activeDisputesCount?: number;
  pendingPayoutsCount?: number;
  pendingPayoutsTotalNgn?: number;
  unverifiedSellersWithProducts?: number;
  unverifiedCouriersCount?: number;
  couriersMissingDepositCount?: number;
  suspendedOrBannedCouriersCount?: number;
  pendingSellerCompensationsCount?: number;
  outOfStockProductsCount?: number;
  missingImageProductsCount?: number;
  orphanProductsCount?: number;
  openSupportTicketsCount?: number;
  unreadInboxCount?: number;
  moderationBlocksCount?: number;
  incompleteProfilesCount?: number;
  stalledOrdersCount?: number;
  brevoConfigured?: boolean;
  brevoLastError?: string | null;
  failedEmailsCount?: number;
  paystackConfigured?: boolean;
  adminDbAuthorized?: boolean;
  whatsappConfigured?: boolean;
}

export interface WebsiteHealthIssue {
  id: string;
  severity: "critical" | "warning" | "info";
  category: string;
  title: string;
  detail: string;
  target: DirectAdminTarget;
}

export interface TommzyActionRecord {
  actionId: string;
  type: "email_sent" | "email_failed" | "delete_account_confirm" | "delete_account_executed" | "delete_account_queued" | "delete_account_blocked";
  status: "completed" | "needs_confirmation" | "ready_for_client" | "queued" | "failed" | "blocked";
  title: string;
  detail: string;
  targetUid?: string;
  targetUserCode?: string;
  targetName?: string;
  targetEmail?: string;
  targetRole?: string;
  reason?: string;
  recipientCount?: number;
  urlPath?: string;
}

export interface TommzyConversationTurn {
  role: "user" | "assistant";
  text: string;
}

export interface QueryAnalysisResult {
  strictFilterActive: boolean;
  strictCandidateUids: Set<string>;
  matchedRecords: AdminAiUserRecord[];
  formattedMatches: FormattedMatchedAiUser[];
  totalMatchCount: number;
  answer: string;
  followUpSuggestions: string[];
  intentSummary: string[];
  stats: Record<string, any>;
  directTargets: DirectAdminTarget[];
  matchedProducts?: AdminAiProductRecord[];
  websiteIssues?: WebsiteHealthIssue[];
  executedActions?: TommzyActionRecord[];
}

const STOP_AND_META_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "bring", "brings", "by",
  "can", "check", "could", "currently", "decisions", "do", "does", "either", "else",
  "every", "everything", "find", "for", "from", "get", "give", "go", "going", "has",
  "have", "having", "hello", "help", "hey", "hi", "how", "in", "info", "information",
  "is", "it", "list", "make", "many", "me", "my", "no", "not", "now", "of", "on",
  "one", "only", "or", "our", "out", "overview", "platform", "please", "really",
  "rest", "right", "search", "show", "smart", "some", "someone", "still", "summary",
  "tell", "that", "the", "their", "them", "there", "these", "they", "thing", "things",
  "this", "those", "through", "to", "today", "tommzy", "us", "user", "users",
  "account", "accounts", "member", "members", "person", "people", "was", "were",
  "what", "which", "who", "whom", "whose", "why", "will", "with", "without", "would",
  "you", "your",
  // Operational & health keywords handled explicitly:
  "reported", "report", "reports", "unreported", "flagged", "complaint", "complaints",
  "verification", "verified", "unverified", "verify", "profile", "profiles",
  "complete", "incomplete", "completed", "pending", "missing", "buyer", "buyers",
  "customer", "customers", "seller", "sellers", "vendor", "vendors", "merchant",
  "merchants", "delivery", "logistics", "courier", "couriers", "partner", "partners",
  "company", "companies", "admin", "admins", "deleted", "archived", "active",
  "suspended", "banned", "hibernated", "restricted", "blocked", "strike", "strikes",
  "violation", "violations", "default", "defaults", "defaulted", "dispute", "disputes",
  "disputed", "top", "highest", "most", "best", "worst", "all", "any", "across",
  "website", "site", "app", "problem", "problems", "issue", "issues", "error", "errors",
  "broken", "bug", "bugs", "health", "status", "email", "emails", "mail", "send",
  "delete", "remove", "automate", "automation", "product", "products"
]);

function normalizeRole(u: AdminAiUserRecord): "buyer" | "seller" | "logistics" | "admin" {
  const r = String(u.role || "").toLowerCase().trim();
  const st = String(u.state || "").toLowerCase().trim();
  if (r === "logistics" || st === "logistics partner") return "logistics";
  if (r === "admin") return "admin";
  if (r === "seller" || r === "both") return "seller";
  return "buyer";
}

function isUserReported(u: AdminAiUserRecord, includeDismissed = false): boolean {
  const active = Number(u.activeReportCount || 0);
  const dismissed = Number(u.dismissedReportCount || 0);
  const explicitCount = Number(u.reportCount || 0);
  const logDefaults = Number(u.logisticsDefaultCount || 0);
  if (includeDismissed) {
    return active > 0 || dismissed > 0 || explicitCount > 0 || logDefaults > 0;
  }
  return active > 0 || explicitCount > 0 || logDefaults > 0;
}

function buildSemanticTextBlob(u: AdminAiUserRecord): string {
  const extractNames = (arr: any[] | undefined): string =>
    Array.isArray(arr)
      ? arr
          .map((item) =>
            [item?.name, item?.productName, item?.category, item?.status, item?.action]
              .filter(Boolean)
              .join(" ")
          )
          .join(" ")
      : "";

  return [
    u.uid,
    u.userCode,
    u.displayName,
    u.businessName,
    u.username,
    u.email,
    u.phoneNumber,
    u.schoolName,
    u.state,
    u.city,
    u.suspensionReason,
    u.highestBoughtProduct,
    u.highestSoldProduct,
    u.highestDeliveredProduct,
    ...(Array.isArray(u.reportReasons) ? u.reportReasons : []),
    ...(Array.isArray(u.disputeReasons) ? u.disputeReasons : []),
    ...(Array.isArray(u.logisticsDefaultReasons) ? u.logisticsDefaultReasons : []),
    ...(Array.isArray(u.logisticsCoveredCampuses) ? u.logisticsCoveredCampuses : []),
    ...(Array.isArray(u.missingVerificationFields) ? u.missingVerificationFields : []),
    extractNames(u.ordered),
    extractNames(u.sold),
    extractNames(u.delivered),
    extractNames(u.carted),
    extractNames(u.viewed),
    extractNames(u.wishlisted),
    extractNames(u.deletedProducts)
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function computeContextSummaryStats(contextList: AdminAiUserRecord[]) {
  const stats = {
    totalUsersAndArchives: contextList.length,
    activeUsers: 0,
    deletedArchives: 0,
    byRole: { buyer: 0, seller: 0, logistics: 0, admin: 0 },
    verifiedCount: 0,
    unverifiedCount: 0,
    unverifiedByRole: { buyer: 0, seller: 0, logistics: 0, admin: 0 },
    reportedUsersCount: 0,
    reportedByRole: { buyer: 0, seller: 0, logistics: 0, admin: 0 },
    disputedUsersCount: 0,
    suspendedOrBannedCount: 0,
    logisticsMissingDepositCount: 0,
    incompleteProfileCount: 0
  };

  for (const u of contextList) {
    const role = normalizeRole(u);
    stats.byRole[role] += 1;
    if (u.isDeleted) stats.deletedArchives += 1;
    else stats.activeUsers += 1;

    if (u.isVerified) {
      stats.verifiedCount += 1;
    } else {
      stats.unverifiedCount += 1;
      stats.unverifiedByRole[role] += 1;
    }

    if (!u.isProfileComplete) {
      stats.incompleteProfileCount += 1;
    }

    if (isUserReported(u, false)) {
      stats.reportedUsersCount += 1;
      stats.reportedByRole[role] += 1;
    }

    if (Number(u.disputeCount || 0) > 0) stats.disputedUsersCount += 1;
    if (u.isSuspended || u.isBanned) stats.suspendedOrBannedCount += 1;
    if (role === "logistics" && !u.deliveryDepositPaid) stats.logisticsMissingDepositCount += 1;
  }

  return stats;
}

export function buildDossierDeepLinkPath(
  uid: string,
  section: DossierSectionId = "all",
  focusArea: DossierFocusArea = "overview",
  searchQuery = ""
): string {
  const params = new URLSearchParams();
  params.set("tab", "admin");
  params.set("dossier", uid);
  if (section && section !== "all") params.set("section", section);
  if (focusArea && focusArea !== "overview") params.set("focus", focusArea);
  if (searchQuery && searchQuery.trim()) params.set("q", searchQuery.trim());
  return `/?${params.toString()}`;
}

export function inferDirectDossierTarget(
  cleanPrompt: string,
  role: "buyer" | "seller" | "logistics" | "admin",
  topicTokens: string[] = []
): {
  section: DossierSectionId;
  sectionLabel: string;
  focusArea: DossierFocusArea;
  searchQuery: string;
} {
  const q = cleanPrompt.toLowerCase();
  const searchQuery = topicTokens.slice(0, 3).join(" ").trim();

  if (/\b(wishlist|wishlisted|saved items?|favorite)\b/i.test(q)) {
    return {
      section: "wishlisted",
      sectionLabel: "Go to User Wishlist",
      focusArea: "activity",
      searchQuery
    };
  }
  if (/\b(viewed|view history|browsed|browse|checked|looked at|visited)\b/i.test(q)) {
    return {
      section: "viewed",
      sectionLabel: "Go to Viewed Products",
      focusArea: "activity",
      searchQuery
    };
  }
  if (/\b(cart|carted|abandon|checkout)\b/i.test(q)) {
    return {
      section: "carted",
      sectionLabel: "Go to Cart History",
      focusArea: "activity",
      searchQuery
    };
  }
  if (/\b(report|reported|dispute|disputed|complaint|chat|moderation|violation|payout|review)\b/i.test(q)) {
    return {
      section: "trust",
      sectionLabel: "Go to Reports, Disputes & Trust Logs",
      focusArea: "activity",
      searchQuery
    };
  }
  if (/\b(deleted product|removed listing|deleted item)\b/i.test(q)) {
    return {
      section: "deleted",
      sectionLabel: "Go to Deleted Items",
      focusArea: "activity",
      searchQuery
    };
  }
  if (/\b(verif|unverified|identity|document|id card|face|selfie|rc number|kyc|nin)\b/i.test(q)) {
    return {
      section: "all",
      sectionLabel: "Go to Verification & KYC Docs",
      focusArea: "documents",
      searchQuery: ""
    };
  }
  if (/\b(suspend|banned|ban|strike|hibernate|restore)\b/i.test(q)) {
    return {
      section: "trust",
      sectionLabel: "Go to Moderation & Strikes",
      focusArea: "moderation",
      searchQuery: ""
    };
  }
  if (/\b(bank|account number|phone|address|campus|school|email|profile)\b/i.test(q)) {
    return {
      section: "all",
      sectionLabel: "Go to User Profile & Details",
      focusArea: "profile",
      searchQuery: ""
    };
  }
  if (role === "logistics" || /\b(deliver|courier|dispatch|logistics|deposit|default)\b/i.test(q)) {
    return {
      section: "delivered",
      sectionLabel: "Go to Delivery Jobs & Collateral",
      focusArea: "activity",
      searchQuery
    };
  }
  if (role === "seller" || /\b(sold|sell|listing|revenue|store)\b/i.test(q)) {
    return {
      section: "sold",
      sectionLabel: "Go to Seller Listings & Sales",
      focusArea: "activity",
      searchQuery
    };
  }
  if (/\b(bought|order|ordered|purchase|spent|paid)\b/i.test(q)) {
    return {
      section: "ordered",
      sectionLabel: "Go to Buyer Orders",
      focusArea: "activity",
      searchQuery
    };
  }
  return {
    section: "all",
    sectionLabel: "Open Full Dossier",
    focusArea: "overview",
    searchQuery
  };
}

export function formatMatchedUser(
  u: AdminAiUserRecord,
  cleanPrompt: string,
  matchedReasons: string[] = [],
  topicTokens: string[] = []
): FormattedMatchedAiUser {
  const q = cleanPrompt.toLowerCase();
  const role = normalizeRole(u);
  const directTarget = inferDirectDossierTarget(cleanPrompt, role, topicTokens);
  const activeReports = Number(u.activeReportCount || 0);
  const totalReports = Number(u.reportCount || 0);
  const logDefaults = Number(u.logisticsDefaultCount || 0);
  const disputes = Number(u.disputeCount || 0);
  const strikes = Number(u.strikeCount || 0);
  const topBought = u.highestBoughtProduct || "None";
  const topSold = u.highestSoldProduct || "None";
  const topDeliv = u.highestDeliveredProduct || "None";

  const wantsReportView =
    matchedReasons.includes("reported") ||
    /\b(report|reported|flagged|complaint)\b/i.test(q);
  const wantsVerifyView =
    matchedReasons.includes("unverified") ||
    matchedReasons.includes("verified") ||
    matchedReasons.includes("incomplete_profile") ||
    /\b(verif|unverified|profile|identity)\b/i.test(q);
  const wantsDepositView =
    matchedReasons.includes("missing_deposit") ||
    /\bdeposit\b/i.test(q);
  const wantsModerationView =
    matchedReasons.includes("suspended_or_banned") ||
    matchedReasons.includes("strikes_or_defaults") ||
    /\b(suspend|banned|ban|strike|default|forfeit)\b/i.test(q);
  const wantsDisputeView =
    matchedReasons.includes("disputed") || /\bdisput|refund\b/i.test(q);

  let highlightLabel = "Account Activity";
  let highlightValue = u.isVerified ? "Verified" : "Unverified";
  let reason = matchedReasons.length > 0 ? "" : `Matched profile (${u.statusLabel || u.status || "active"}).`;

  const reportSnippet =
    (u.reportReasons && u.reportReasons[0]) ||
    (u.logisticsDefaultReasons && u.logisticsDefaultReasons[0]) ||
    "";

  if (wantsReportView && isUserReported(u, true)) {
    const countLabel = Math.max(activeReports, totalReports);
    highlightLabel = logDefaults > 0 && countLabel === 0 ? "Courier Default Reports" : "User Reports";
    highlightValue =
      countLabel > 0
        ? `${countLabel} report${countLabel === 1 ? "" : "s"}${reportSnippet ? ` · ${reportSnippet}` : ""}`
        : `${logDefaults} default report${logDefaults === 1 ? "" : "s"}${reportSnippet ? ` · ${reportSnippet}` : ""}`;
    const parts: string[] = [];
    if (countLabel > 0) parts.push(`${countLabel} user report(s) filed against account`);
    if (logDefaults > 0) parts.push(`${logDefaults} courier default(s)`);
    if (reportSnippet) parts.push(`Reason: ${reportSnippet}`);
    parts.push(u.isVerified ? "Verified account" : "Unverified account");
    reason = parts.join(" · ");
  } else if (wantsDepositView && role === "logistics") {
    highlightLabel = "₦5,000 Security Deposit";
    highlightValue = u.deliveryDepositPaid
      ? `Paid (₦${Number(u.deliveryDepositBalance || 5000).toLocaleString()} balance)`
      : `Unpaid / Forfeited (₦${Number(u.deliveryDepositBalance || 0).toLocaleString()})`;
    reason = `Delivery company · ${u.isVerified ? "Verified" : "Unverified"} · ${highlightValue}`;
  } else if (wantsModerationView && (u.isBanned || u.isSuspended || strikes > 0 || logDefaults > 0)) {
    highlightLabel = "Moderation Status";
    highlightValue = u.isBanned
      ? "Permanently Banned"
      : u.isSuspended
      ? "Suspended"
      : `${strikes} strike(s), ${logDefaults} default(s)`;
    reason = u.suspensionReason
      ? `${highlightValue} — ${u.suspensionReason}`
      : `${highlightValue} (${u.isVerified ? "Verified" : "Unverified"})`;
  } else if (wantsDisputeView && disputes > 0) {
    highlightLabel = "Order Disputes";
    highlightValue = `${disputes} dispute${disputes === 1 ? "" : "s"}${
      u.disputeReasons?.[0] ? ` · ${u.disputeReasons[0]}` : ""
    }`;
    reason = `${highlightValue} (${u.isVerified ? "Verified" : "Unverified"})`;
  } else if (wantsVerifyView) {
    highlightLabel = "Verification Status";
    if (u.isVerified) {
      highlightValue = u.isProfileComplete ? "Verified & Complete" : "Verified (Incomplete Profile)";
      reason = `Admin-verified ${role === "logistics" ? "delivery" : role} account`;
    } else {
      const missing = (u.missingVerificationFields || []).filter((f) => f !== "Admin Verification");
      highlightValue =
        u.verificationStatus === "pending_verification"
          ? "Unverified · Pending Admin Approval"
          : `Unverified${missing.length ? ` · Missing ${missing.slice(0, 2).join(", ")}` : ""}`;
      reason = `No verification (${role === "logistics" ? "delivery" : role})${
        missing.length ? ` · Missing: ${missing.slice(0, 3).join(", ")}` : ""
      }`;
    }
  } else if (/\bdeliver/i.test(q) && role === "logistics") {
    highlightLabel = "Top Delivered";
    highlightValue = `${topDeliv} (${Number(u.deliveredCount || 0)} deliveries)`;
    reason = `Delivery partner · ${u.isVerified ? "Verified" : "Unverified"} · ${
      u.deliveryDepositPaid ? "Deposit Paid" : "Deposit Missing"
    }`;
  } else if (/\b(sold|sell|seller|revenue)\b/i.test(q)) {
    highlightLabel = "Top Sold";
    highlightValue = `${topSold} (₦${Number(u.totalRevenue || 0).toLocaleString()} revenue)`;
    reason = `Seller account · ${u.soldCount || 0} listing/order item(s) · ${
      u.isVerified ? "Verified" : "Unverified"
    }`;
  } else if (/\b(wishlist|wishlisted|saved)\b/i.test(q)) {
    highlightLabel = "Wishlist Items";
    highlightValue = `${Number(u.wishlistCount || 0)} item(s)`;
    reason = `Wishlist count: ${Number(u.wishlistCount || 0)} · ${u.isVerified ? "Verified" : "Unverified"}`;
  } else if (/\bcart\b/i.test(q)) {
    highlightLabel = "Cart Activity";
    highlightValue = `${Number(u.cartCount || 0)} cart event(s)`;
    reason = `Cart activity: ${Number(u.cartCount || 0)} · Ordered: ${Number(u.orderedCount || 0)}`;
  } else {
    highlightLabel = role === "seller" ? "Top Sold" : role === "logistics" ? "Top Delivered" : "Top Bought / Paid";
    highlightValue =
      role === "seller"
        ? `${topSold} (₦${Number(u.totalRevenue || 0).toLocaleString()} revenue)`
        : role === "logistics"
        ? `${topDeliv} (${Number(u.deliveredCount || 0)} jobs)`
        : `${topBought} (₦${Number(u.totalSpent || 0).toLocaleString()} paid)`;
    reason = `${u.isDeleted ? "Deleted Archive" : u.status} · ${
      u.isVerified ? "Verified" : "Unverified"
    }${totalReports > 0 ? ` · ${totalReports} report(s)` : ""}`;
  }

  return {
    uid: String(u.uid || ""),
    userCode: String(u.userCode || ""),
    displayName: String(u.displayName || "Member"),
    email: String(u.email || ""),
    role: String(role),
    isDeleted: Boolean(u.isDeleted),
    isVerified: Boolean(u.isVerified),
    isProfileComplete: Boolean(u.isProfileComplete),
    reportCount: Math.max(activeReports, totalReports),
    activeReportCount: activeReports,
    disputeCount: disputes,
    strikeCount: strikes,
    isSuspended: Boolean(u.isSuspended),
    isBanned: Boolean(u.isBanned),
    reason,
    highlightLabel,
    highlightValue,
    totalSpent: Number(u.totalSpent || 0),
    totalRevenue: Number(u.totalRevenue || 0),
    directSection: directTarget.section,
    directSectionLabel: directTarget.sectionLabel,
    directFocusArea: directTarget.focusArea,
    directSearchQuery: directTarget.searchQuery,
    directUrlPath: buildDossierDeepLinkPath(
      String(u.uid || ""),
      directTarget.section,
      directTarget.focusArea,
      directTarget.searchQuery
    )
  };
}

export function analyzeQueryAndFilterUsers(
  cleanPrompt: string,
  contextList: AdminAiUserRecord[]
): QueryAnalysisResult {
  const q = cleanPrompt.toLowerCase().trim();
  const stats = computeContextSummaryStats(contextList);

  // 1. Role Extraction
  const rolesMentioned = new Set<"buyer" | "seller" | "logistics" | "admin">();
  if (/\bbuyer(s)?\b|\bcustomer(s)?\b|\bshopper(s)?\b|\bstudent(s)?\b/i.test(q)) {
    rolesMentioned.add("buyer");
  }
  if (/\bseller(s)?\b|\bvendor(s)?\b|\bmerchant(s)?\b|\bstorefront(s)?\b|\bshops?\b/i.test(q)) {
    rolesMentioned.add("seller");
  }
  if (
    /\blogistics?\b|\bcourier(s)?\b|\bdispatch(er)?s?\b|\brider(s)?\b|\bdelivery\s*(compan(?:y|ies)|partner(s)?|firm(s)?|service(s)?|account(s)?|user(s)?|agent(s)?|side)\b|\b(?:buyer|seller)s?(?:\s*,|\s+or|\s+and)+\s*delivery\b|\bdelivery(?:\s*,|\s+or|\s+and)+\s*(?:buyer|seller)/i.test(
      q
    ) ||
    /^(?:all\s+)?delivery\b/i.test(q)
  ) {
    rolesMentioned.add("logistics");
  }
  if (/\badmin(s)?\b/i.test(q)) {
    rolesMentioned.add("admin");
  }

  // 2. Boolean Predicate Extraction
  const wantsNotReported = /\b(not reported|never reported|unreported|no reports?|without reports?|zero reports?)\b/i.test(q);
  const wantsReporters = /\b(who reported|filed a report|submitted.*report|reporters?)\b/i.test(q);
  const wantsReported =
    !wantsNotReported &&
    !wantsReporters &&
    /\b(reported|reports?|flagged|accused|complained|complaints?)\b/i.test(q);
  const wantsIncludeDismissedReports = /\b(dismissed|all reports?|past reports?|history)\b/i.test(q);

  const wantsUnverified = /\b(no verification|not verified|unverified|without verification|never verified|missing verification|unapproved|pending verification|needs? verification|incomplete verification|unverified)\b/i.test(
    q
  );
  const wantsVerified = !wantsUnverified && /\bverified\b/i.test(q);

  const wantsIncompleteProfile = /\b(incomplete profile|uncompleted profile|profile not complete|profile incomplete|missing id|no id|without id|not completed.*profile|haven'?t completed.*profile)\b/i.test(
    q
  );

  const wantsNotDeleted = /\b(not deleted|exclude deleted|non[- ]deleted|only active)\b/i.test(q);
  const wantsDeleted = !wantsNotDeleted && /\b(deleted|archived|removed account|purged)\b/i.test(q);

  const wantsSuspendedOrBanned = /\b(suspended|banned|restricted|blocked|blacklisted|forfeited)\b/i.test(q);
  const wantsHibernated = /\b(hibernat(?:ed|ing)?)\b/i.test(q);
  const wantsDisputed = /\b(disput(?:e|ed|es)|refund request(?:ed)?)\b/i.test(q);
  const wantsStrikesOrDefaults = /\b(strike(s)?|violation(s)?|default(?:ed|s)?|penalt(?:y|ies)|forfeit(?:ed)?)\b/i.test(q);
  const wantsMissingDeposit = /\b((?:no|not|without|unpaid|missing|zero)\s+[^.]*deposit|deposit\s+(?:not paid|unpaid|missing)|forfeited deposit)\b/i.test(
    q
  );
  const wantsCartAbandoners = /\b(cart(?:ed)?\s+without\s+buy|abandon(?:ed)?\s+cart|without\s+buying)\b/i.test(q);
  const wantsNeverOrdered = /\b(never ordered|no orders?|haven'?t bought|without orders?|zero orders?)\b/i.test(q);

  // Detect whether distinct condition predicates are joined by "or"
  // e.g. "reported or with no verification", "missing verification or ₦5,000 deposit", "suspended or banned"
  const hasOrConnector = /\s+or\s+/i.test(
    q
      // Remove role-only "or" phrasing so "either buyer or sellers or delivery" doesn't flip condition combination to OR
      .replace(/\b(?:either|between|among|across)?\s*(?:buyers?|sellers?|vendors?|delivery(?:\s+partners?)?|logistics)\s*(?:,|\s+or\s+|\s+and\s+)+\s*(?:buyers?|sellers?|vendors?|delivery(?:\s+partners?)?|logistics)(?:\s*(?:,|\s+or\s+|\s+and\s+)+\s*(?:buyers?|sellers?|vendors?|delivery(?:\s+partners?)?|logistics))?/gi, " ")
  );

  interface ActivePredicate {
    id: string;
    test: (u: AdminAiUserRecord) => boolean;
  }
  const activePredicates: ActivePredicate[] = [];

  if (wantsReported) {
    activePredicates.push({
      id: "reported",
      test: (u) => isUserReported(u, wantsIncludeDismissedReports)
    });
  }
  if (wantsNotReported) {
    activePredicates.push({
      id: "not_reported",
      test: (u) => !isUserReported(u, true)
    });
  }
  if (wantsReporters) {
    activePredicates.push({
      id: "reporter",
      test: (u) => Number(u.reportsSubmittedCount || 0) > 0
    });
  }
  if (wantsUnverified) {
    activePredicates.push({
      id: "unverified",
      test: (u) => !u.isVerified
    });
  }
  if (wantsVerified) {
    activePredicates.push({
      id: "verified",
      test: (u) => Boolean(u.isVerified)
    });
  }
  if (wantsIncompleteProfile) {
    activePredicates.push({
      id: "incomplete_profile",
      test: (u) => !u.isProfileComplete || !u.isVerified
    });
  }
  if (wantsDeleted) {
    activePredicates.push({
      id: "deleted",
      test: (u) => Boolean(u.isDeleted)
    });
  }
  if (wantsSuspendedOrBanned) {
    activePredicates.push({
      id: "suspended_or_banned",
      test: (u) => Boolean(u.isSuspended || u.isBanned)
    });
  }
  if (wantsHibernated) {
    activePredicates.push({
      id: "hibernated",
      test: (u) => Boolean(u.isHibernated)
    });
  }
  if (wantsDisputed) {
    activePredicates.push({
      id: "disputed",
      test: (u) => Number(u.disputeCount || 0) > 0
    });
  }
  if (wantsStrikesOrDefaults) {
    activePredicates.push({
      id: "strikes_or_defaults",
      test: (u) =>
        Number(u.strikeCount || 0) > 0 ||
        Number(u.chatViolationCount || 0) > 0 ||
        Number(u.productViolationCount || 0) > 0 ||
        Number(u.logisticsDefaultCount || 0) > 0
    });
  }
  if (wantsMissingDeposit) {
    activePredicates.push({
      id: "missing_deposit",
      test: (u) => normalizeRole(u) === "logistics" && !u.deliveryDepositPaid
    });
  }
  if (wantsCartAbandoners) {
    activePredicates.push({
      id: "cart_abandoner",
      test: (u) => Number(u.cartCount || 0) > 0 && Number(u.orderedCount || 0) === 0
    });
  }
  if (wantsNeverOrdered) {
    activePredicates.push({
      id: "never_ordered",
      test: (u) => Number(u.orderedCount || 0) === 0
    });
  }

  // Extract meaningful topic tokens (product names, USR codes, emails, names, schools, etc.)
  const rawTokens = q
    .replace(/[^\w@.\-+#\s]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_AND_META_WORDS.has(t));

  // Filter out tokens already handled as roles/negations/currency words
  const topicTokens = rawTokens.filter(
    (t) =>
      !/^(?:5000|5,000|naira|ngn|item|items|product|products|order|orders|bought|sold|sell|selling|spent|spend|paid|highest|bought|cart|carted|wishlist|wishlisted|viewed|view|reasons?|statuses?|status)$/i.test(
        t
      )
  );

  const strictFilterActive = activePredicates.length > 0 || rolesMentioned.size > 0;
  const intentSummary: string[] = [];
  if (rolesMentioned.size > 0) intentSummary.push(`roles=[${Array.from(rolesMentioned).join(",")}]`);
  activePredicates.forEach((p) => intentSummary.push(p.id));
  if (hasOrConnector && activePredicates.length > 1) intentSummary.push("combine=OR");
  else if (activePredicates.length > 1) intentSummary.push("combine=AND");
  if (topicTokens.length > 0) intentSummary.push(`keywords=[${topicTokens.join(",")}]`);

  // Evaluate every user
  const evaluated = contextList
    .map((u) => {
      const role = normalizeRole(u);
      if (wantsNotDeleted && u.isDeleted) return null;

      // Check role match
      if (rolesMentioned.size > 0) {
        const raw = String(u.rawRole || "").toLowerCase();
        const roleOk =
          rolesMentioned.has(role) ||
          (raw === "both" && (rolesMentioned.has("buyer") || rolesMentioned.has("seller")));
        if (!roleOk) return null;
      }

      // Check condition predicates
      const matchedPredicates: string[] = [];
      for (const pred of activePredicates) {
        if (pred.test(u)) matchedPredicates.push(pred.id);
      }

      if (activePredicates.length > 0) {
        const passesPredicates = hasOrConnector
          ? matchedPredicates.length > 0
          : matchedPredicates.length === activePredicates.length;
        if (!passesPredicates) return null;
      }

      // Score semantic identifiers & topic tokens against CLEAN field values only
      let score = matchedPredicates.length * 25 + (rolesMentioned.size > 0 ? 5 : 0);
      const blob = buildSemanticTextBlob(u);

      if (u.userCode && q.includes(String(u.userCode).toLowerCase())) score += 100;
      if (u.uid && q.includes(String(u.uid).toLowerCase())) score += 100;
      if (u.email && q.includes(String(u.email).toLowerCase())) score += 90;
      if (u.displayName && u.displayName.length >= 3 && q.includes(u.displayName.toLowerCase())) {
        score += 70;
      }

      let topicHits = 0;
      for (const tk of topicTokens) {
        if (blob.includes(tk)) {
          topicHits += 1;
          score += 12;
        }
      }

      // If topic tokens exist (e.g. "who sells laptops", "reported seller Ada"), require at least 1 topic hit
      if (topicTokens.length > 0 && topicHits === 0) {
        return null;
      }

      // Ranking boosts for common analytical queries
      if (matchedPredicates.includes("reported")) {
        score += Number(u.activeReportCount || u.reportCount || 0) * 15 + Number(u.logisticsDefaultCount || 0) * 10;
      }
      if (/\b(top|highest|spender|spend|revenue|bought|sold|delivered)\b/i.test(q)) {
        score +=
          Math.min(40, Math.round(Number(u.totalSpent || 0) / 1000)) +
          Math.min(40, Math.round(Number(u.totalRevenue || 0) / 1000)) +
          Number(u.orderedCount || 0) * 4 +
          Number(u.soldCount || 0) * 4 +
          Number(u.deliveredCount || 0) * 4;
        // For top spenders/buyers without strict predicates, prefer users with actual activity
        if (activePredicates.length === 0 && topicTokens.length === 0) {
          const hasActivity =
            Number(u.totalSpent || 0) > 0 ||
            Number(u.totalRevenue || 0) > 0 ||
            Number(u.orderedCount || 0) > 0 ||
            Number(u.soldCount || 0) > 0 ||
            Number(u.deliveredCount || 0) > 0;
          if (!hasActivity && rolesMentioned.size === 0) return null;
        }
      }

      if (score <= 0 && !strictFilterActive && topicTokens.length === 0) {
        return null;
      }

      return { u, score, matchedPredicates };
    })
    .filter((x): x is { u: AdminAiUserRecord; score: number; matchedPredicates: string[] } => Boolean(x))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const repDiff = Number(b.u.reportCount || 0) - Number(a.u.reportCount || 0);
      if (repDiff !== 0) return repDiff;
      return Number(b.u.totalSpent || 0) + Number(b.u.totalRevenue || 0) - (Number(a.u.totalSpent || 0) + Number(a.u.totalRevenue || 0));
    });

  const matchedRecords = evaluated.map((x) => x.u);
  const strictCandidateUids = new Set(matchedRecords.map((u) => String(u.uid)));
  const formattedMatches = evaluated
    .slice(0, 30)
    .map(({ u, matchedPredicates }) => formatMatchedUser(u, cleanPrompt, matchedPredicates, topicTokens));

  // Build Direct Navigation Targets so clicking takes Admin straight to what they asked about
  const directTargets: DirectAdminTarget[] = [];
  if (formattedMatches.length > 0) {
    const topUser = formattedMatches[0];
    directTargets.push({
      type: "dossier",
      label: `${topUser.directSectionLabel}: ${topUser.displayName}`,
      uid: topUser.uid,
      userCode: topUser.userCode,
      displayName: topUser.displayName,
      section: topUser.directSection,
      focusArea: topUser.directFocusArea,
      searchQuery: topUser.directSearchQuery,
      urlPath:
        topUser.directUrlPath ||
        buildDossierDeepLinkPath(
          topUser.uid,
          topUser.directSection,
          topUser.directFocusArea,
          topUser.directSearchQuery
        )
    });
  }

  const topicSearchStr = topicTokens.slice(0, 3).join(" ").trim();
  const buildTabUrl = (tab: string, extra?: Record<string, string>) => {
    const params = new URLSearchParams({ tab: "admin", adminTab: tab, ...(extra || {}) });
    return `/?${params.toString()}`;
  };

  if (wantsReported) {
    directTargets.push({
      type: "admin_tab",
      adminTab: "reports",
      label: "Open User Reports Queue",
      urlPath: buildTabUrl("reports")
    });
  }
  if (wantsMissingDeposit || wantsStrikesOrDefaults || (rolesMentioned.has("logistics") && /\bdefault|forfeit|deposit|appeal\b/i.test(q))) {
    directTargets.push({
      type: "admin_tab",
      adminTab: "logistics-defaults",
      label: "Open Courier Defaults & Forfeitures",
      urlPath: buildTabUrl("logistics-defaults")
    });
  }
  if (/\bpayout\b|\bwithdraw\b/i.test(q)) {
    directTargets.push({
      type: "admin_tab",
      adminTab: "payouts",
      label: "Open Payout Requests",
      urlPath: buildTabUrl("payouts")
    });
  }
  if (/\bescrow\b/i.test(q)) {
    directTargets.push({
      type: "admin_tab",
      adminTab: "escrowpay",
      label: "Open EscrowPay Ledger",
      urlPath: buildTabUrl("escrowpay")
    });
  }
  if (/\bmoderation\b|\bchat violation\b|\bblocked message\b/i.test(q)) {
    directTargets.push({
      type: "admin_tab",
      adminTab: "moderation",
      label: "Open Contact Moderation Logs",
      urlPath: buildTabUrl("moderation")
    });
  }
  if (/\binbox\b|\bticket\b|\bsupport\b/i.test(q)) {
    directTargets.push({
      type: "admin_tab",
      adminTab: "inbox",
      label: "Open Mail Desk Inbox",
      urlPath: buildTabUrl("inbox")
    });
  }
  if (/\bproduct\b|\bitem\b|\bprice\b|\blisting\b|\bcatalog\b/i.test(q) && topicSearchStr) {
    directTargets.push({
      type: "admin_tab",
      adminTab: "products",
      label: `Search Products Catalog for "${topicSearchStr}"`,
      searchQuery: topicSearchStr,
      urlPath: buildTabUrl("products", { q: topicSearchStr })
    });
  }
  if (wantsUnverified || wantsSuspendedOrBanned || wantsDeleted || rolesMentioned.size > 0) {
    const cat = wantsSuspendedOrBanned
      ? "banned"
      : wantsDeleted
      ? "deleted"
      : rolesMentioned.size === 1
      ? Array.from(rolesMentioned)[0]
      : "all";
    directTargets.push({
      type: "admin_tab",
      adminTab: "users",
      userCategoryFilter: cat,
      searchQuery: wantsUnverified ? "unverified" : topicSearchStr,
      label:
        cat === "banned"
          ? "Open Suspended / Banned Users"
          : cat === "deleted"
          ? "Open Deleted User Archives"
          : wantsUnverified
          ? "Open Unverified Users Directory"
          : "Open Filtered User Directory",
      urlPath: buildTabUrl("users", {
        ...(cat !== "all" ? { userFilter: cat } : {}),
        ...(topicSearchStr ? { q: topicSearchStr } : {})
      })
    });
  }

  // Build accurate plain-language summary
  let answer = "";
  const totalCount = matchedRecords.length;
  if (totalCount === 0) {
    if (wantsReported) {
      answer = `Tommzy audited all ${contextList.length} user records (${stats.byRole.buyer} buyers, ${stats.byRole.seller} sellers, ${stats.byRole.logistics} delivery). Currently 0 accounts have active reports matching your filter.`;
    } else if (wantsUnverified) {
      answer = `Tommzy audited all ${contextList.length} user records. All matching accounts are currently verified (0 unverified accounts found for that filter).`;
    } else {
      answer = `Tommzy searched ${contextList.length} active and archived records for "${cleanPrompt}" and found 0 matching user accounts. Try asking by USR-code, email, role, report status, verification status, wishlist item, or product name.`;
    }
  } else {
    const roleBreakdown: string[] = [];
    const matchedRoles = { buyer: 0, seller: 0, logistics: 0, admin: 0 };
    matchedRecords.forEach((m) => {
      matchedRoles[normalizeRole(m)] += 1;
    });
    if (matchedRoles.buyer > 0) roleBreakdown.push(`${matchedRoles.buyer} buyer${matchedRoles.buyer === 1 ? "" : "s"}`);
    if (matchedRoles.seller > 0) roleBreakdown.push(`${matchedRoles.seller} seller${matchedRoles.seller === 1 ? "" : "s"}`);
    if (matchedRoles.logistics > 0) roleBreakdown.push(`${matchedRoles.logistics} delivery`);
    if (matchedRoles.admin > 0) roleBreakdown.push(`${matchedRoles.admin} admin`);

    const lead = formattedMatches[0];
    const shownNote = totalCount > formattedMatches.length ? ` (showing top ${formattedMatches.length})` : "";
    answer = `Found ${totalCount} matching account${totalCount === 1 ? "" : "s"}${shownNote} [${roleBreakdown.join(", ")}]. Top match: ${lead.userCode} · ${lead.displayName} (${lead.highlightLabel}: ${lead.highlightValue}). Tap any direct action below to jump straight to what you asked about.`;
  }

  return {
    strictFilterActive,
    strictCandidateUids,
    matchedRecords,
    formattedMatches,
    totalMatchCount: totalCount,
    answer,
    followUpSuggestions: [
      "Show users with no verification across buyers, sellers, and delivery",
      "Find all users that are reported and list their reasons",
      "Show buyers who wishlisted items recently",
      "Show delivery companies missing verification or ₦5,000 deposit"
    ],
    intentSummary,
    stats,
    directTargets
  };
}

/**
 * Safely serializes as many complete user records as fit within maxChars
 * without ever slicing mid-JSON.
 */
export function serializeBoundedUsersJson(records: any[], maxChars = 58000): string {
  const safeSlice: any[] = [];
  let currentLength = 2; // "[]"
  for (const rec of records) {
    const itemJson = JSON.stringify(rec);
    const nextLength = currentLength + itemJson.length + (safeSlice.length > 0 ? 1 : 0);
    if (nextLength > maxChars) break;
    safeSlice.push(rec);
    currentLength = nextLength;
  }
  return JSON.stringify(safeSlice);
}

const PROTECTED_ADMIN_EMAILS = new Set([
  "fashinaayomide2005@gmail.com",
  "tommzypolaris@gmail.com"
]);

/**
 * Ranks & filters products cleanly across sales, revenue, wishlist demand, views, ratings, and problems.
 */
export function analyzeProductsCatalog(
  queryStr: string,
  products: AdminAiProductRecord[] = [],
  options?: {
    sortBy?: "best_overall" | "units_sold" | "revenue" | "wishlisted" | "viewed" | "rating" | "issues";
    limit?: number;
    includeDeleted?: boolean;
  }
): {
  products: AdminAiProductRecord[];
  totalCount: number;
  summary: string;
  directTargets: DirectAdminTarget[];
} {
  const q = String(queryStr || "").toLowerCase().trim();
  const limitNum = Math.min(20, Math.max(1, options?.limit || 6));
  const includeDeleted = Boolean(options?.includeDeleted);

  const tokens = q
    .replace(/[^\w\s-]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_AND_META_WORDS.has(t) && !/^(selling|sold|popular|favorite|favourite|performing|performer|performance|revenue|views|view|rating|rated|stock|out)$/i.test(t));

  let sortMode = options?.sortBy || "best_overall";
  if (!options?.sortBy) {
    if (/\b(problem|issue|broken|out of stock|stockout|orphan|missing image|hibernated)\b/i.test(q)) sortMode = "issues";
    else if (/\brevenue|earning|highest gross|most money\b/i.test(q)) sortMode = "revenue";
    else if (/\bmost sold|units sold|best selling|bestselling|most bought|most ordered\b/i.test(q)) sortMode = "units_sold";
    else if (/\bwishlist|wishlisted|saved|favorite|favourite\b/i.test(q)) sortMode = "wishlisted";
    else if (/\bmost viewed|views|trending|visited\b/i.test(q)) sortMode = "viewed";
    else if (/\brating|rated|stars|reviewed\b/i.test(q)) sortMode = "rating";
  }

  let pool = products.filter((p) => includeDeleted || !p.isDeleted);
  if (tokens.length > 0) {
    const tokenFiltered = pool.filter((p) => {
      const hay = `${p.name} ${p.category || ""} ${p.sellerName || ""} ${p.sellerCode || ""} ${(p.issues || []).join(" ")}`.toLowerCase();
      return tokens.some((tk) => hay.includes(tk));
    });
    if (tokenFiltered.length > 0) {
      pool = tokenFiltered;
    }
  }

  if (sortMode === "issues") {
    pool = pool.filter((p) => (p.issues && p.issues.length > 0) || Number(p.stock || 0) <= 0 || !p.sellerActive || !p.imageUrl);
  }

  const scoreOverall = (p: AdminAiProductRecord) =>
    Number(p.unitsSold || 0) * 60 +
    Number(p.revenueNgn || 0) / 400 +
    Number(p.orderCount || 0) * 35 +
    Number(p.wishlistCount || 0) * 14 +
    Number(p.cartCount || 0) * 8 +
    Number(p.viewCount || 0) * 2 +
    Number(p.rating || 0) * 25 +
    Number(p.reviewCount || 0) * 10;

  const sorted = [...pool].sort((a, b) => {
    if (sortMode === "revenue") return Number(b.revenueNgn || 0) - Number(a.revenueNgn || 0) || scoreOverall(b) - scoreOverall(a);
    if (sortMode === "units_sold") return Number(b.unitsSold || 0) - Number(a.unitsSold || 0) || Number(b.orderCount || 0) - Number(a.orderCount || 0) || scoreOverall(b) - scoreOverall(a);
    if (sortMode === "wishlisted") return Number(b.wishlistCount || 0) - Number(a.wishlistCount || 0) || scoreOverall(b) - scoreOverall(a);
    if (sortMode === "viewed") return Number(b.viewCount || 0) - Number(a.viewCount || 0) || scoreOverall(b) - scoreOverall(a);
    if (sortMode === "rating") return Number(b.rating || 0) - Number(a.rating || 0) || Number(b.reviewCount || 0) - Number(a.reviewCount || 0) || scoreOverall(b) - scoreOverall(a);
    if (sortMode === "issues") return Number((b.issues || []).length) - Number((a.issues || []).length);
    return scoreOverall(b) - scoreOverall(a);
  });

  const top = sorted.slice(0, limitNum);
  const directTargets: DirectAdminTarget[] = [];
  if (top.length > 0) {
    const best = top[0];
    if (best.sellerId) {
      directTargets.push({
        type: "dossier",
        label: `Inspect Seller of ${best.name}: ${best.sellerName || best.sellerCode || "Seller"}`,
        uid: best.sellerId,
        userCode: best.sellerCode || "",
        displayName: best.sellerName || "Seller",
        section: "sold",
        focusArea: "activity",
        searchQuery: best.name,
        urlPath: buildDossierDeepLinkPath(best.sellerId, "sold", "activity", best.name)
      });
    }
    directTargets.push({
      type: "admin_tab",
      adminTab: "products",
      label: `Open Products Catalog (${best.name})`,
      searchQuery: best.name,
      urlPath: `/?tab=admin&adminTab=products&q=${encodeURIComponent(best.name)}`
    });
  } else {
    directTargets.push({
      type: "admin_tab",
      adminTab: "products",
      label: "Open Products Catalog",
      urlPath: "/?tab=admin&adminTab=products"
    });
  }

  let summary = "";
  if (top.length === 0) {
    summary = products.length === 0
      ? "No products are loaded in the catalog snapshot right now."
      : "No matching products were found for that filter.";
  } else {
    const b = top[0];
    summary = `Top product right now is ${b.name} (₦${Number(b.price || 0).toLocaleString()}) by ${b.sellerName || "Seller"} — ${b.unitsSold} unit(s) sold (₦${Number(b.revenueNgn || 0).toLocaleString()} revenue), ${b.wishlistCount} wishlists, ${b.viewCount} views, rating ${Number(b.rating || 0).toFixed(1)}★.`;
  }

  return {
    products: top,
    totalCount: sorted.length,
    summary,
    directTargets
  };
}

/**
 * Inspects platform-wide signals (payments, email gateway, products, courier deposits, reports, disputes, payouts)
 * and surfaces concrete issues with one-click deep links to fix them.
 */
export function collectWebsiteHealthIssues(
  health: PlatformHealthSummary = {},
  users: AdminAiUserRecord[] = [],
  products: AdminAiProductRecord[] = []
): WebsiteHealthIssue[] {
  const issues: WebsiteHealthIssue[] = [];
  const tabUrl = (tab: string, extra?: Record<string, string>) => {
    const p = new URLSearchParams({ tab: "admin", adminTab: tab, ...(extra || {}) });
    return `/?${p.toString()}`;
  };

  if (health.brevoConfigured === false) {
    issues.push({
      id: "sys_brevo_unconfigured",
      severity: "critical",
      category: "Email",
      title: "Brevo Email Engine Not Configured",
      detail: "No active Brevo REST/SMTP key is connected, so automated verification, receipts, and reminder emails cannot be delivered.",
      target: { type: "admin_tab", adminTab: "email", label: "Configure Brevo Email Engine", urlPath: tabUrl("email") }
    });
  } else if (health.brevoLastError) {
    issues.push({
      id: "sys_brevo_error",
      severity: "critical",
      category: "Email",
      title: "Recent Email Delivery Error Detected",
      detail: health.brevoLastError,
      target: { type: "admin_tab", adminTab: "email", label: "Fix Email Delivery Settings", urlPath: tabUrl("email") }
    });
  }

  if (Number(health.failedEmailsCount || 0) > 0) {
    issues.push({
      id: "sys_failed_emails",
      severity: "warning",
      category: "Email",
      title: `${health.failedEmailsCount} Failed Email Dispatch(es) in Logs`,
      detail: "Check Brevo sender domain verification or recipient deliverability inside Email Engine logs.",
      target: { type: "admin_tab", adminTab: "email", label: "Open Email Audit Logs", urlPath: tabUrl("email") }
    });
  }

  if (health.paystackConfigured === false) {
    issues.push({
      id: "sys_paystack_missing",
      severity: "critical",
      category: "Payments",
      title: "Paystack Keys Missing on Server",
      detail: "Online checkout initialization and verification will fail until PAYSTACK_SECRET_KEY / public key are configured.",
      target: { type: "admin_tab", adminTab: "escrowpay", label: "Open EscrowPay Ledger", urlPath: tabUrl("escrowpay") }
    });
  }

  const openReports = Number(health.openReportsCount ?? users.reduce((s, u) => s + (Number(u.activeReportCount || 0) > 0 ? 1 : 0), 0));
  if (openReports > 0) {
    issues.push({
      id: "ops_open_reports",
      severity: "warning",
      category: "Reports & Disputes",
      title: `${openReports} Active User Report(s) Pending Review`,
      detail: "Reported sellers, buyers, or couriers need moderation review or dismissal.",
      target: { type: "admin_tab", adminTab: "reports", label: "Review Reports Queue", urlPath: tabUrl("reports") }
    });
  }

  const activeDisputes = Number(health.activeDisputesCount ?? users.reduce((s, u) => s + (Number(u.disputeCount || 0) > 0 ? 1 : 0), 0));
  if (activeDisputes > 0) {
    issues.push({
      id: "ops_active_disputes",
      severity: "critical",
      category: "Reports & Disputes",
      title: `${activeDisputes} Open Order / Escrow Dispute(s)`,
      detail: "Buyers or sellers have open disputes that require escrow review or resolution.",
      target: { type: "admin_tab", adminTab: "escrowpay", label: "Inspect Disputed Orders", urlPath: tabUrl("escrowpay") }
    });
  }

  const pendingComp = Number(health.pendingSellerCompensationsCount || 0);
  if (pendingComp > 0) {
    issues.push({
      id: "log_pending_comp",
      severity: "critical",
      category: "Logistics",
      title: `${pendingComp} Pending 5-Working-Day Seller Refund(s)`,
      detail: "Courier non-delivery forfeiture refunds are due to sellers within 5 working days.",
      target: { type: "admin_tab", adminTab: "logistics-defaults", label: "Open Courier Defaults", urlPath: tabUrl("logistics-defaults") }
    });
  }

  const missingDepositCount = Number(
    health.couriersMissingDepositCount ??
      users.filter((u) => !u.isDeleted && normalizeRole(u) === "logistics" && !u.deliveryDepositPaid).length
  );
  if (missingDepositCount > 0) {
    issues.push({
      id: "log_missing_deposit",
      severity: "warning",
      category: "Logistics",
      title: `${missingDepositCount} Delivery Partner(s) Missing ₦5,000 Bond`,
      detail: "These logistics companies cannot accept deliveries until their ₦5,000 default collateral deposit is funded.",
      target: { type: "admin_tab", adminTab: "logistics-defaults", label: "Check Courier Standing", urlPath: tabUrl("logistics-defaults") }
    });
  }

  const orphanProds = Number(
    health.orphanProductsCount ??
      products.filter((p) => !p.isDeleted && !p.sellerActive).length
  );
  if (orphanProds > 0) {
    issues.push({
      id: "prod_orphans",
      severity: "critical",
      category: "Products",
      title: `${orphanProds} Orphaned Marketplace Listing(s)`,
      detail: "Listings exist whose seller account is missing, deleted, or banned. Purge them from Catalog.",
      target: { type: "admin_tab", adminTab: "products", label: "Clean Up Catalog", urlPath: tabUrl("products") }
    });
  }

  const brokenImgProds = Number(
    health.missingImageProductsCount ??
      products.filter((p) => !p.isDeleted && (!p.imageUrl || p.imageUrl.trim().length < 5)).length
  );
  if (brokenImgProds > 0) {
    issues.push({
      id: "prod_missing_images",
      severity: "warning",
      category: "Products",
      title: `${brokenImgProds} Product(s) Missing Valid Images`,
      detail: "Products without valid image URLs hurt conversion across Edge/Chrome browsers.",
      target: { type: "admin_tab", adminTab: "products", label: "Inspect Product Images", urlPath: tabUrl("products") }
    });
  }

  const unverifiedSellersWithItems = Number(
    health.unverifiedSellersWithProducts ??
      new Set(products.filter((p) => !p.isDeleted && p.sellerVerified === false).map((p) => p.sellerId)).size
  );
  if (unverifiedSellersWithItems > 0) {
    issues.push({
      id: "user_unverified_sellers",
      severity: "warning",
      category: "Users",
      title: `${unverifiedSellersWithItems} Unverified Seller(s) Have Live Products`,
      detail: "Sellers are listing items before admin KYC verification is approved.",
      target: { type: "admin_tab", adminTab: "users", userCategoryFilter: "seller", label: "Verify Pending Sellers", urlPath: tabUrl("users", { userFilter: "seller" }) }
    });
  }

  const pendingPayouts = Number(health.pendingPayoutsCount || 0);
  if (pendingPayouts > 0) {
    issues.push({
      id: "pay_pending_payouts",
      severity: "info",
      category: "Payments",
      title: `${pendingPayouts} Pending Seller Payout Request(s) (₦${Number(health.pendingPayoutsTotalNgn || 0).toLocaleString()})`,
      detail: "Seller withdrawal requests are waiting for admin approval and transfer.",
      target: { type: "admin_tab", adminTab: "payouts", label: "Process Payouts", urlPath: tabUrl("payouts") }
    });
  }

  const openTickets = Number(health.openSupportTicketsCount || 0) + Number(health.unreadInboxCount || 0);
  if (openTickets > 0) {
    issues.push({
      id: "sup_open_inbox",
      severity: "info",
      category: "Support",
      title: `${openTickets} Unresolved Support Ticket(s) / Inbox Message(s)`,
      detail: "Students or partners are waiting for a response in Admin Mail Inbox.",
      target: { type: "admin_tab", adminTab: "inbox", label: "Open Support Inbox", urlPath: tabUrl("inbox") }
    });
  }

  const incompleteCount = Number(
    health.incompleteProfilesCount ??
      users.filter((u) => !u.isDeleted && u.role !== "admin" && u.isProfileComplete === false).length
  );
  if (incompleteCount > 0) {
    issues.push({
      id: "user_incomplete_profiles",
      severity: "info",
      category: "Users",
      title: `${incompleteCount} Account(s) Have Incomplete Profiles`,
      detail: "You can ask Tommzy to send them a reminder email right away.",
      target: { type: "admin_tab", adminTab: "users", label: "View Incomplete Accounts", urlPath: tabUrl("users") }
    });
  }

  return issues.sort((a, b) => {
    const rank = { critical: 0, warning: 1, info: 2 };
    return rank[a.severity] - rank[b.severity];
  });
}

/**
 * Safely finds user candidates matching a name, email, USR code, UID, or phone for Admin actions
 * while strictly protecting executive administrator accounts from deletion.
 */
export function resolveAccountForAction(
  identifier: string,
  users: AdminAiUserRecord[]
): {
  status: "none" | "exact" | "ambiguous" | "protected";
  matches: AdminAiUserRecord[];
  matchedByUniqueId: boolean;
} {
  const clean = String(identifier || "").trim();
  if (!clean) return { status: "none", matches: [], matchedByUniqueId: false };
  const lower = clean.toLowerCase();
  const digits = clean.replace(/\D/g, "");

  const nonDeleted = users.filter((u) => !u.isDeleted);

  // Check exact unique identifier first (UID, USR code, email, phone)
  const exactUnique = nonDeleted.filter((u) => {
    const uEmail = String(u.email || "").trim().toLowerCase();
    const uCode = String(u.userCode || "").trim().toLowerCase();
    const uId = String(u.uid || "").trim().toLowerCase();
    const uPhone = String(u.phoneNumber || "").replace(/\D/g, "");
    return (
      uId === lower ||
      (uCode && uCode === lower) ||
      (uEmail && lower.includes(uEmail)) ||
      (digits.length >= 8 && uPhone && uPhone.endsWith(digits.slice(-9)))
    );
  });

  if (exactUnique.length === 1) {
    const target = exactUnique[0];
    if (PROTECTED_ADMIN_EMAILS.has(String(target.email || "").trim().toLowerCase()) || target.role === "admin") {
      return { status: "protected", matches: [target], matchedByUniqueId: true };
    }
    return { status: "exact", matches: [target], matchedByUniqueId: true };
  }
  if (exactUnique.length > 1) {
    return { status: "ambiguous", matches: exactUnique.slice(0, 8), matchedByUniqueId: false };
  }

  // Fallback to exact/partial name, business name, or username matching
  const nameMatches = nonDeleted.filter((u) => {
    const names = [u.displayName, u.businessName, u.username, u.email, u.userCode]
      .filter(Boolean)
      .map((s) => String(s).toLowerCase().trim());
    return names.some((n) => n === lower || (lower.length >= 3 && n.includes(lower)));
  });

  if (nameMatches.length === 0) {
    return { status: "none", matches: [], matchedByUniqueId: false };
  }
  if (nameMatches.length === 1) {
    const target = nameMatches[0];
    if (PROTECTED_ADMIN_EMAILS.has(String(target.email || "").trim().toLowerCase()) || target.role === "admin") {
      return { status: "protected", matches: [target], matchedByUniqueId: false };
    }
    return { status: "exact", matches: [target], matchedByUniqueId: false };
  }

  // Prefer exact full displayName/businessName match if unique
  const strictName = nameMatches.filter(
    (u) =>
      String(u.displayName || "").toLowerCase().trim() === lower ||
      String(u.businessName || "").toLowerCase().trim() === lower
  );
  if (strictName.length === 1) {
    const target = strictName[0];
    if (PROTECTED_ADMIN_EMAILS.has(String(target.email || "").trim().toLowerCase()) || target.role === "admin") {
      return { status: "protected", matches: [target], matchedByUniqueId: false };
    }
    return { status: "exact", matches: [target], matchedByUniqueId: false };
  }

  return { status: "ambiguous", matches: nameMatches.slice(0, 8), matchedByUniqueId: false };
}
