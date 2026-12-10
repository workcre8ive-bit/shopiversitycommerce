import React from "react";
import {
  Sparkles,
  Send,
  Loader2,
  UserCheck,
  ExternalLink,
  AlertTriangle,
  Bot,
  Search
} from "lucide-react";
import { auth } from "../firebase";
import { UserProfile, DeletedUserArchive, Order, Product, UserInteraction } from "../types";
import { getUserTagCode } from "../utils/userTags";

interface MatchedAiUser {
  uid: string;
  userCode: string;
  displayName: string;
  email: string;
  role: string;
  isDeleted?: boolean;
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
  followUpSuggestions?: string[];
  error?: boolean;
}

interface AdminAiAssistantPanelProps {
  users: UserProfile[];
  deletedArchives: DeletedUserArchive[];
  orders: Order[];
  products: Product[];
  userInteractions: UserInteraction[];
  onInspectUserById: (uid: string) => void;
}

const SUGGESTED_PROMPTS = [
  "List users who bought or added electronics to cart",
  "Show deleted accounts and what products they interacted with",
  "Who are our top buyers and highest spending accounts?",
  "Find sellers and their highest sold or delivered product"
];

export default function AdminAiAssistantPanel({
  users,
  deletedArchives,
  orders,
  products,
  userInteractions,
  onInspectUserById
}: AdminAiAssistantPanelProps) {
  const [queryText, setQueryText] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [messages, setMessages] = React.useState<ChatTurn[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Ask me anything about registered or deleted accounts. Search by User ID, name, what a user sold, bought, delivered, added to cart, or request a specific user's highest bought/sold/delivered product.",
      followUpSuggestions: SUGGESTED_PROMPTS
    }
  ]);

  const buildCompactUserContext = React.useCallback(() => {
    const combinedMap = new Map<string, any>();

    users.forEach((u) => {
      const uid = u.uid || u.id || "";
      if (!uid) return;
      combinedMap.set(uid, {
        uid,
        userCode: getUserTagCode(u),
        displayName: u.displayName || "User",
        businessName: u.businessName || "",
        username: u.username || "",
        email: u.email || "",
        role: u.state === "Logistics Partner" ? "logistics" : (u.role || "buyer"),
        schoolName: u.schoolName || u.school || "",
        state: u.state || "",
        status: u.isDeleted
          ? "deleted"
          : u.isSuspended
          ? (u.banType === "permanent" ? "banned" : "suspended")
          : u.isHibernated
          ? "hibernated"
          : "active",
        isVerified: Boolean(u.isVerified),
        isDeleted: Boolean(u.isDeleted),
        ordered: [] as any[],
        sold: [] as any[],
        delivered: [] as any[],
        carted: [] as any[],
        viewed: [] as any[],
        deletedProducts: [] as any[],
        totalSpent: 0,
        totalRevenue: 0
      });
    });

    deletedArchives.forEach((arch) => {
      const uid = arch.uid || arch.id;
      if (!uid) return;
      combinedMap.set(uid, {
        uid,
        userCode: arch.userCode || getUserTagCode(arch.profile || uid),
        displayName: arch.displayName || arch.profile?.displayName || "Deleted User",
        businessName: arch.profile?.businessName || "",
        username: arch.username || arch.profile?.username || "",
        email: arch.email || arch.profile?.email || "",
        role: arch.role || arch.profile?.role || "buyer",
        schoolName: arch.schoolName || arch.profile?.schoolName || "",
        state: arch.state || arch.profile?.state || "",
        status: "deleted_archived",
        isVerified: Boolean(arch.profile?.isVerified),
        isDeleted: true,
        ordered: (arch.orderedProducts || []).slice(0, 25),
        sold: (arch.soldProducts || []).slice(0, 25),
        delivered: (arch.deliveredOrders || []).slice(0, 25),
        carted: (arch.cartInteractions || []).slice(0, 25),
        viewed: (arch.viewedProducts || []).slice(0, 20),
        deletedProducts: (arch.deletedProducts || []).slice(0, 20),
        totalSpent: Number(arch.totalPaid || 0),
        totalRevenue: Number(arch.totalSellerRevenue || 0)
      });
    });

    // Hydrate from live orders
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
    });

    // Hydrate listed products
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

    // Hydrate interactions (cart_add, view, wishlist, product_deleted, delivery)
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
      } else if (ix.action === "view" || ix.action === "wishlist_add") {
        entry.viewed.push({
          productId: ix.productId,
          name: ix.productName,
          action: ix.action,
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

    return Array.from(combinedMap.values())
      .map((entry) => ({
        ...entry,
        statusLabel: entry.status,
        highestBoughtProduct: pickTopProductName(entry.ordered, "amount"),
        highestSoldProduct: pickTopProductName(entry.sold, "amount"),
        highestDeliveredProduct: pickTopProductName(entry.delivered, "fee"),
        ordered: entry.ordered.slice(0, 20),
        sold: entry.sold.slice(0, 20),
        delivered: entry.delivered.slice(0, 20),
        carted: entry.carted.slice(0, 20),
        viewed: entry.viewed.slice(0, 15),
        deletedProducts: entry.deletedProducts.slice(0, 15)
      }))
      .slice(0, 220);
  }, [users, deletedArchives, orders, products, userInteractions]);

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
          followUpSuggestions: Array.isArray(data.followUpSuggestions) ? data.followUpSuggestions : []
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
              Query by User ID, name, purchased/sold/delivered items, cart activity, or deleted accounts
            </p>
          </div>
        </div>
        <span className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400 tabular-nums">
          {users.length} Active · {deletedArchives.length} Archived
        </span>
      </div>

      {/* Quick Prompts */}
      <div className="px-4 sm:px-6 py-2.5 border-b border-slate-200 dark:border-zinc-800 flex items-center gap-2 overflow-x-auto no-scrollbar">
        <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        {SUGGESTED_PROMPTS.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => submitQuery(chip)}
            disabled={loading}
            className="shrink-0 px-2.5 py-1 rounded-md border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800/80 hover:border-orange-500 text-[11px] font-medium text-slate-700 dark:text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Chat Thread */}
      <div className="p-4 sm:p-6 space-y-4 max-h-[520px] overflow-y-auto">
        {messages.map((turn) => (
          <div
            key={turn.id}
            className={
              turn.role === "user"
                ? "flex justify-end"
                : "flex justify-start"
            }
          >
            <div
              className={
                turn.role === "user"
                  ? "max-w-[85%] sm:max-w-lg px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-orange-600 text-white text-xs sm:text-sm leading-relaxed"
                  : "w-full max-w-3xl space-y-3"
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
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      {turn.matchedUsers.map((mu) => (
                        <div
                          key={`${turn.id}_${mu.uid}`}
                          className="p-3 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 flex flex-col justify-between gap-2.5"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-bold text-orange-600 dark:text-orange-400">
                                {mu.userCode || getUserTagCode(mu.uid)}
                              </span>
                              <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300">
                                {mu.isDeleted ? "Deleted Archive" : mu.role}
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
                            <p className="text-[11px] text-slate-700 dark:text-zinc-300 leading-snug">
                              {mu.reason}
                            </p>
                            {mu.highlightLabel && mu.highlightValue && (
                              <div className="text-[11px] font-semibold text-slate-900 dark:text-white pt-0.5 tabular-nums">
                                <span className="text-slate-500 dark:text-zinc-400">{mu.highlightLabel}: </span>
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
                  )}

                  {turn.followUpSuggestions && turn.followUpSuggestions.length > 0 && turn.id !== "welcome" && (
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
            <span>Analyzing user profiles, orders, carts, and archived accounts...</span>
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
          placeholder="Ask about a User ID (USR-...), name, item bought/sold/delivered, or top product..."
          className="flex-1 min-w-0 px-3.5 py-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
        />
        <button
          type="submit"
          disabled={loading || !queryText.trim()}
          className="px-4 py-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span className="hidden sm:inline">Ask AI</span>
        </button>
      </form>
    </div>
  );
}
