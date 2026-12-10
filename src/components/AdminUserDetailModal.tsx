import React from "react";
import {
  X,
  Mail,
  Phone,
  Building2,
  MapPin,
  CheckCircle,
  Copy,
  Check,
  ShoppingBag,
  DollarSign,
  Package,
  TrendingUp,
  ShieldAlert,
  Clock,
  Trash2,
  Ban,
  RotateCcw,
  Moon,
  Sun,
  ShieldCheck,
  ShoppingCart,
  Eye,
  Heart,
  Truck,
  Landmark,
  Loader2,
  ArchiveRestore,
  SlidersHorizontal
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import {
  addDoc,
  collection,
  deleteField,
  doc,
  setDoc,
  updateDoc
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
}

type InteractionTabId =
  | "all"
  | "ordered"
  | "sold"
  | "delivered"
  | "carted"
  | "viewed"
  | "deleted";

interface UnifiedActivityItem {
  id: string;
  section: Exclude<InteractionTabId, "all">;
  productId?: string;
  name: string;
  imageUrl?: string;
  price: number;
  amount?: number;
  quantity?: number;
  statusLabel: string;
  badgeTone: "amber" | "emerald" | "blue" | "red" | "indigo" | "slate";
  timestamp: string;
  notes?: string;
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
  onModerationSuccess
}: AdminUserDetailModalProps) {
  const [copiedCode, setCopiedCode] = React.useState(false);
  const [activeSection, setActiveSection] = React.useState<InteractionTabId>("all");
  const [moderationReason, setModerationReason] = React.useState("");
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [confirmDeleteStep, setConfirmDeleteStep] = React.useState(false);
  const [localNotice, setLocalNotice] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  React.useEffect(() => {
    setConfirmDeleteStep(false);
    setLocalNotice(null);
    setModerationReason("");
    setActiveSection("all");
  }, [user?.uid, user?.id, isOpen]);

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

  if (!isOpen || !user) return null;

  const uid = user.uid || user.id || "";
  const userUniqueCode = getUserTagCode(user);
  const userTag = formatUserTag(user);
  const isPrimaryAdmin = isAdminEmailAddress(user.email);
  const isArchivedDeleted = Boolean(user.isDeleted || deletedArchive);

  // Reactive live moderation states (derived directly from user props)
  const isSuspendedActive = Boolean(
    user.isSuspended &&
      (!user.suspendedUntil || new Date(user.suspendedUntil).getTime() > Date.now())
  );
  const isBanned = Boolean(
    isSuspendedActive && (user.banType === "permanent" || !user.suspendedUntil)
  );
  const isTempSuspended = Boolean(
    isSuspendedActive && user.suspendedUntil && user.banType !== "permanent"
  );
  const isHibernated = Boolean(
    user.isHibernated ||
      (user.hibernatedUntil && new Date(user.hibernatedUntil).getTime() > Date.now())
  );
  const isVerified = Boolean(user.isVerified);
  const suspensionExpiry = user.suspendedUntil
    ? new Date(user.suspendedUntil).toLocaleString()
    : null;

  // Combine live Firestore records + archived snapshots (for deleted accounts)
  const effectiveOrders: any[] = React.useMemo(() => {
    const map = new Map<string, any>();
    orders
      .filter(
        (o) => o.buyerId === uid || o.sellerId === uid || o.logisticsId === uid
      )
      .forEach((o) => map.set(o.id, o));
    if (deletedArchive?.ordersSnapshot) {
      deletedArchive.ordersSnapshot.forEach((o: any, idx: number) => {
        const key = String(o.id || o.uniqueOrderId || `arch_ord_${idx}`);
        if (!map.has(key)) map.set(key, o);
      });
    }
    return Array.from(map.values());
  }, [orders, deletedArchive, uid]);

  const effectiveProducts: any[] = React.useMemo(() => {
    const map = new Map<string, any>();
    products
      .filter((p) => p.sellerId === uid)
      .forEach((p) => map.set(p.id, p));
    if (deletedArchive?.productsSnapshot) {
      deletedArchive.productsSnapshot.forEach((p: any, idx: number) => {
        const key = String(p.id || `arch_prod_${idx}`);
        if (!map.has(key)) map.set(key, p);
      });
    }
    return Array.from(map.values());
  }, [products, deletedArchive, uid]);

  const userIx = React.useMemo(
    () => userInteractions.filter((ix) => ix.userId === uid),
    [userInteractions, uid]
  );

  // Buying, Selling & Delivery Analytics
  const buyerOrders = effectiveOrders.filter((o) => o.buyerId === uid);
  const sellerOrders = effectiveOrders.filter((o) => o.sellerId === uid);
  const deliveryOrders = effectiveOrders.filter((o) => o.logisticsId === uid);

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
  const totalDeliveryEarnings = deliveryOrders.reduce(
    (sum, o) => sum + Number(o.deliveryPrice || o.deliveryFee || o.logisticsDeliveryPrice || 0),
    0
  );

  const purchasedProductIds = new Set<string>(
    buyerOrders.map((o) => String(o.productId || "")).filter(Boolean)
  );
  const purchasedProductNames = new Set<string>(
    buyerOrders
      .map((o) => String(o.productName || "").trim().toLowerCase())
      .filter(Boolean)
  );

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

  // Build categorized activity feed
  const activityItems: UnifiedActivityItem[] = React.useMemo(() => {
    const list: UnifiedActivityItem[] = [];
    const seenKeys = new Set<string>();

    const pushUnique = (dedupeKey: string, item: UnifiedActivityItem) => {
      if (seenKeys.has(dedupeKey)) return;
      seenKeys.add(dedupeKey);
      list.push(item);
    };

    // 1. Ordered
    buyerOrders.forEach((o, i) => {
      pushUnique(`ord_${o.id || i}`, {
        id: `ord_${o.id || i}`,
        section: "ordered",
        productId: o.productId,
        name: o.productName || "Marketplace Item",
        imageUrl: o.productImageUrl,
        price: Number(o.itemSubtotal || o.totalPrice || 0),
        amount: Number(o.totalPrice || 0),
        quantity: Number(o.quantity || 1),
        statusLabel: `Ordered · ${o.status || "pending"}`,
        badgeTone:
          o.status === "delivered" || o.status === "completed"
            ? "emerald"
            : o.status === "cancelled"
            ? "red"
            : "blue",
        timestamp: o.createdAt || new Date().toISOString(),
        notes: o.sellerName ? `Seller: ${o.sellerName}` : undefined
      });
    });

    // 2. Sold / Listed
    sellerOrders.forEach((o, i) => {
      pushUnique(`sold_ord_${o.id || i}`, {
        id: `sold_ord_${o.id || i}`,
        section: "sold",
        productId: o.productId,
        name: o.productName || "Sold Item",
        imageUrl: o.productImageUrl,
        price: Number(o.totalPrice || 0),
        amount: Number(o.sellerEarnings || o.totalPrice || 0),
        quantity: Number(o.quantity || 1),
        statusLabel: `Sold · ${o.status || "pending"}`,
        badgeTone: "amber",
        timestamp: o.createdAt || new Date().toISOString(),
        notes: o.buyerName ? `Buyer: ${o.buyerName}` : undefined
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
          imageUrl: p.imageUrl,
          price: Number(p.price || 0),
          statusLabel: p.isHibernated ? "Listed (Hibernated)" : "Active Listing",
          badgeTone: "slate",
          timestamp: p.createdAt || new Date().toISOString(),
          notes: `Stock: ${p.stock ?? 0} · ${p.category || "General"}`
        });
      });

    // 3. Delivered
    deliveryOrders.forEach((o, i) => {
      pushUnique(`deliv_${o.id || i}`, {
        id: `deliv_${o.id || i}`,
        section: "delivered",
        productId: o.productId,
        name: o.productName || "Delivery Job",
        imageUrl: o.productImageUrl,
        price: Number(o.totalPrice || 0),
        amount: Number(o.deliveryPrice || o.deliveryFee || 0),
        quantity: Number(o.quantity || 1),
        statusLabel: `Courier · ${o.status || "assigned"}`,
        badgeTone: "emerald",
        timestamp: o.deliveredAt || o.createdAt || new Date().toISOString(),
        notes: `Fee: ₦${Number(o.deliveryPrice || o.deliveryFee || 0).toLocaleString()}`
      });
    });

    // 4. Live user_interactions
    userIx.forEach((ix) => {
      if (ix.action === "cart_add" || ix.action === "cart_remove") {
        const wasOrdered =
          purchasedProductIds.has(ix.productId) ||
          purchasedProductNames.has(String(ix.productName || "").trim().toLowerCase());
        pushUnique(`ix_${ix.id}`, {
          id: `ix_${ix.id}`,
          section: "carted",
          productId: ix.productId,
          name: ix.productName,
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
            ix.action === "cart_remove"
              ? "slate"
              : wasOrdered
              ? "emerald"
              : "amber",
          timestamp: ix.timestamp
        });
      } else if (ix.action === "view" || ix.action === "wishlist_add") {
        pushUnique(`ix_${ix.id}`, {
          id: `ix_${ix.id}`,
          section: "viewed",
          productId: ix.productId,
          name: ix.productName,
          imageUrl: ix.productImageUrl,
          price: Number(ix.productPrice || 0),
          statusLabel: ix.action === "wishlist_add" ? "Saved to Wishlist" : "Viewed Product",
          badgeTone: ix.action === "wishlist_add" ? "red" : "indigo",
          timestamp: ix.timestamp
        });
      } else if (ix.action === "product_deleted") {
        pushUnique(`ix_${ix.id}`, {
          id: `ix_${ix.id}`,
          section: "deleted",
          productId: ix.productId,
          name: ix.productName,
          imageUrl: ix.productImageUrl,
          price: Number(ix.productPrice || 0),
          statusLabel: "Deleted Listing",
          badgeTone: "red",
          timestamp: ix.timestamp,
          notes: ix.notes
        });
      } else if (ix.action === "order_placed") {
        pushUnique(`ix_ord_${ix.orderId || ix.id}`, {
          id: `ix_ord_${ix.id}`,
          section: "ordered",
          productId: ix.productId,
          name: ix.productName,
          imageUrl: ix.productImageUrl,
          price: Number(ix.productPrice || 0),
          amount: Number(ix.amountPaid || ix.productPrice || 0),
          quantity: ix.quantity || 1,
          statusLabel: "Order Recorded",
          badgeTone: "blue",
          timestamp: ix.timestamp
        });
      } else if (ix.action === "delivery") {
        pushUnique(`ix_deliv_${ix.orderId || ix.id}`, {
          id: `ix_deliv_${ix.id}`,
          section: "delivered",
          productId: ix.productId,
          name: ix.productName,
          imageUrl: ix.productImageUrl,
          price: Number(ix.productPrice || 0),
          amount: Number(ix.amountPaid || 0),
          statusLabel: ix.notes || "Courier Delivery",
          badgeTone: "emerald",
          timestamp: ix.timestamp
        });
      }
    });

    // 5. Archived Cart / Viewed / Deleted Products (for deleted accounts)
    if (deletedArchive) {
      (deletedArchive.cartInteractions || []).forEach((c: any, idx: number) => {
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
            ? "Added to Cart · Purchased"
            : "Added to Cart · Never Bought",
          badgeTone: wasOrdered ? "emerald" : "amber",
          timestamp: c.timestamp || deletedArchive.deletedAt
        });
      });

      (deletedArchive.viewedProducts || []).forEach((v: any, idx: number) => {
        pushUnique(`arch_view_${v.productId || idx}`, {
          id: `arch_view_${v.productId || idx}`,
          section: "viewed",
          productId: v.productId,
          name: v.productName || v.name || "Viewed Item",
          imageUrl: v.productImageUrl,
          price: Number(v.productPrice || v.price || 0),
          statusLabel: "Viewed (Archived)",
          badgeTone: "indigo",
          timestamp: v.timestamp || deletedArchive.deletedAt
        });
      });

      (deletedArchive.wishlistedProducts || []).forEach((w: any, idx: number) => {
        pushUnique(`arch_wish_${w.productId || idx}`, {
          id: `arch_wish_${w.productId || idx}`,
          section: "viewed",
          productId: w.productId,
          name: w.productName || w.name || "Saved Item",
          imageUrl: w.productImageUrl,
          price: Number(w.productPrice || w.price || 0),
          statusLabel: "Wishlisted (Archived)",
          badgeTone: "red",
          timestamp: w.timestamp || deletedArchive.deletedAt
        });
      });

      (deletedArchive.deletedProducts || []).forEach((dp: any, idx: number) => {
        pushUnique(`arch_delp_${dp.id || dp.productId || idx}`, {
          id: `arch_delp_${dp.id || dp.productId || idx}`,
          section: "deleted",
          productId: dp.productId || dp.id,
          name: dp.productName || dp.name || "Deleted Product",
          imageUrl: dp.productImageUrl || dp.imageUrl,
          price: Number(dp.productPrice || dp.price || 0),
          statusLabel: dp.deletedReason === "account_deleted" ? "Removed with Account" : "Deleted Product",
          badgeTone: "red",
          timestamp: dp.timestamp || dp.deletedAt || deletedArchive.deletedAt
        });
      });
    }

    // 6. Soft-deleted products still present in products list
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
          timestamp: p.deletedAt || p.updatedAt || p.createdAt || new Date().toISOString()
        });
      });

    return list.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }, [
    buyerOrders,
    sellerOrders,
    deliveryOrders,
    effectiveProducts,
    userIx,
    deletedArchive,
    purchasedProductIds,
    purchasedProductNames
  ]);

  const counts = React.useMemo(() => {
    return {
      all: activityItems.length,
      ordered: activityItems.filter((a) => a.section === "ordered").length,
      sold: activityItems.filter((a) => a.section === "sold").length,
      delivered: activityItems.filter((a) => a.section === "delivered").length,
      carted: activityItems.filter((a) => a.section === "carted").length,
      viewed: activityItems.filter((a) => a.section === "viewed").length,
      deleted: activityItems.filter((a) => a.section === "deleted").length
    };
  }, [activityItems]);

  const filteredActivity =
    activeSection === "all"
      ? activityItems
      : activityItems.filter((a) => a.section === activeSection);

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
          targetEmail: user.email,
          targetName: user.displayName,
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
          targetEmail: user.email,
          targetName: user.displayName,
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
        targetEmail: user.email,
        targetName: user.displayName,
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
          targetEmail: user.email,
          targetName: user.displayName,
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
          targetEmail: user.email,
          targetName: user.displayName,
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
      await sendModerationEmail({
        targetEmail: user.email,
        targetName: user.displayName,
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
        targetEmail: user.email,
        targetName: user.displayName,
        action: "delete",
        reason: moderationReason.trim() || "Account removed and archived by administration.",
        userCode: userUniqueCode
      });
      setConfirmDeleteStep(false);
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
        targetEmail: user.email,
        targetName: user.displayName,
        action: "restore",
        reason: moderationReason.trim() || "Your deleted account profile was restored by administration.",
        userCode: userUniqueCode
      });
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
    slate: "bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300 border-slate-200 dark:border-zinc-700"
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[250] flex items-center justify-center p-2 sm:p-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.97, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 12 }}
          className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl w-full max-w-4xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="bg-slate-900 dark:bg-zinc-950 p-4 sm:p-6 text-white relative shrink-0 border-b border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="absolute top-3.5 right-3.5 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-4 pr-8">
              <div className="relative shrink-0 w-16 h-16 sm:w-20 sm:h-20">
                <img
                  src={
                    user.photoURL ||
                    `https://ui-avatars.com/api/?name=${encodeURIComponent(
                      user.displayName || "User"
                    )}&background=ea580c&color=fff`
                  }
                  alt=""
                  className="w-full h-full object-cover rounded-2xl border border-white/20"
                />
                {isVerified && (
                  <div className="absolute -bottom-1 -right-1 p-1 bg-blue-500 rounded-full text-white shadow">
                    <Check className="w-3 h-3" />
                  </div>
                )}
              </div>

              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg sm:text-2xl font-black tracking-tight text-white truncate">
                    {user.displayName || "Anonymous User"}
                  </h2>
                  <span
                    className={cn(
                      "px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider",
                      user.role === "seller"
                        ? "bg-amber-400 text-amber-950"
                        : user.role === "admin"
                        ? "bg-purple-400 text-purple-950"
                        : user.state === "Logistics Partner"
                        ? "bg-emerald-400 text-emerald-950"
                        : "bg-blue-400 text-blue-950"
                    )}
                  >
                    {user.state === "Logistics Partner" ? "Logistics Courier" : user.role || "Buyer"}
                  </span>
                  {isArchivedDeleted && (
                    <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-red-500 text-white">
                      Deleted Archive
                    </span>
                  )}
                </div>

                <p className="text-xs text-slate-300 flex items-center gap-1.5 truncate">
                  <Mail className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                  <span className="truncate">{user.email || "No email"}</span>
                  {user.username && (
                    <span className="text-slate-400 shrink-0">· @{user.username}</span>
                  )}
                </p>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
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
                  <span className="text-[11px] font-mono text-slate-400 truncate">
                    UID: {uid}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Reactive Moderation Control Toolbar */}
          <div className="px-4 sm:px-6 py-3.5 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 shrink-0 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              {/* Live Account Status Pill */}
              <div className="flex flex-wrap items-center gap-2">
                {isArchivedDeleted ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-xs font-bold">
                    <Trash2 className="w-3.5 h-3.5" />
                    Archived Deleted Account
                  </span>
                ) : isBanned ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-xs font-bold">
                    <Ban className="w-3.5 h-3.5" />
                    Permanently Banned
                  </span>
                ) : isTempSuspended ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-bold">
                    <Clock className="w-3.5 h-3.5" />
                    Suspended until {suspensionExpiry}
                  </span>
                ) : isHibernated ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold">
                    <Moon className="w-3.5 h-3.5" />
                    Hibernated
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                    <CheckCircle className="w-3.5 h-3.5" />
                    Active Standing
                  </span>
                )}

                {isVerified && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-xs font-bold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Verified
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
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                />

                <div className="flex flex-wrap items-center gap-2">
                  {/* Verify / Revoke */}
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handleToggleVerifyWithEmail}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-bold border flex items-center gap-1.5 cursor-pointer disabled:opacity-50",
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

                  {/* Suspend / Unsuspend */}
                  {isTempSuspended ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={handleQuickUnsuspend}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      Suspend / Timeframe
                    </button>
                  )}

                  {/* Ban / Unban Toggle */}
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handleToggleBan}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50",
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

                  {/* Hibernate / Wake Toggle */}
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handleToggleHibernate}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-bold border flex items-center gap-1.5 cursor-pointer disabled:opacity-50",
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

                  {/* Delete Account */}
                  {!confirmDeleteStep ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => setConfirmDeleteStep(true)}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 hover:bg-red-100 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Account
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5 bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 px-2.5 py-1 rounded-lg">
                      <span className="text-[11px] font-bold text-red-700 dark:text-red-300">
                        Archive &amp; Delete?
                      </span>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={handleConfirmDeleteAccount}
                        className="px-2 py-1 rounded bg-red-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        {busyAction === "delete" ? "Deleting..." : "Confirm"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteStep(false)}
                        className="px-2 py-1 rounded bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 text-[11px] font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {isArchivedDeleted && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <p className="text-xs text-slate-600 dark:text-zinc-400">
                  Deleted on{" "}
                  <strong className="text-slate-900 dark:text-white">
                    {new Date(
                      deletedArchive?.deletedAt || user.deletedAt || Date.now()
                    ).toLocaleString()}
                  </strong>
                  . All interactions remain preserved.
                </p>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleRestoreArchivedAccount}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
                  "px-3 py-2 rounded-lg text-xs font-semibold border",
                  localNotice.type === "success"
                    ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800"
                    : "bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800"
                )}
              >
                {localNotice.text}
              </div>
            )}
          </div>

          {/* Scrollable Body */}
          <div className="p-4 sm:p-6 space-y-5 overflow-y-auto flex-1">
            {/* Profile Info Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-800 space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Institution / School
                </span>
                <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                  <span className="truncate">{user.schoolName || user.school || user.campus || "Not specified"}</span>
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-800 space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Phone Number
                </span>
                <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>{user.phoneNumber || user.phone || user.businessPhoneNumber || "Not provided"}</span>
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-800 space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Location &amp; Address
                </span>
                <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span className="truncate">
                    {user.deliveryAddress || user.location || user.state || "Nigeria"}
                  </span>
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-800 space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Bank / Settlement
                </span>
                <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Landmark className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                  <span className="truncate">
                    {user.bankDetails?.bankName
                      ? `${user.bankDetails.bankName} · ${user.bankDetails.accountNumber}`
                      : "Not linked"}
                  </span>
                </p>
              </div>
            </div>

            {/* Financial & Engagement KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Total Paid (Buyer)
                </span>
                <p className="text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
                  ₦{totalSpend.toLocaleString()}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {buyerOrders.length} order{buyerOrders.length === 1 ? "" : "s"} placed
                </p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Seller Revenue
                </span>
                <p className="text-lg font-black text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
                  ₦{totalSellerRevenue.toLocaleString()}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {effectiveProducts.length} listing{effectiveProducts.length === 1 ? "" : "s"} · {sellerOrders.length} sold
                </p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Courier Earnings
                </span>
                <p className="text-lg font-black text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                  ₦{totalDeliveryEarnings.toLocaleString()}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {deliveryOrders.length} deliver{deliveryOrders.length === 1 ? "y" : "ies"}
                </p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Cart / Unbought
                </span>
                <p className="text-lg font-black text-indigo-600 dark:text-indigo-400 tabular-nums mt-0.5">
                  {counts.carted}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {counts.viewed} viewed · {counts.deleted} deleted items
                </p>
              </div>
            </div>

            {/* Highest Product Spotlights */}
            {(highestBought || highestSold || highestDelivered) && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {highestBought && (
                  <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/70 dark:border-blue-900/50 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400 flex items-center gap-1">
                      <ShoppingBag className="w-3 h-3" /> Highest Bought Product
                    </span>
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {highestBought.name}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-zinc-300 tabular-nums">
                      {highestBought.qty} unit(s) · ₦{highestBought.total.toLocaleString()}
                    </p>
                  </div>
                )}
                {highestSold && (
                  <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/50 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1">
                      <TrendingUp className="w-3 h-3" /> Highest Sold Product
                    </span>
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {highestSold.name}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-zinc-300 tabular-nums">
                      {highestSold.qty} sold · ₦{highestSold.total.toLocaleString()}
                    </p>
                  </div>
                )}
                {highestDelivered && (
                  <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/50 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                      <Truck className="w-3 h-3" /> Top Delivered Product
                    </span>
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {highestDelivered.name}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-zinc-300 tabular-nums">
                      {highestDelivered.qty} unit(s) · ₦{highestDelivered.total.toLocaleString()} fees
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Categorized Product Interactions */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  Complete Product Interactions &amp; Activity History
                </h3>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                  {filteredActivity.length} record{filteredActivity.length === 1 ? "" : "s"}
                </span>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {[
                  { id: "all", label: `All (${counts.all})`, icon: Package },
                  { id: "ordered", label: `Ordered (${counts.ordered})`, icon: ShoppingBag },
                  { id: "sold", label: `Sold / Listed (${counts.sold})`, icon: DollarSign },
                  { id: "delivered", label: `Delivered (${counts.delivered})`, icon: Truck },
                  { id: "carted", label: `Added to Cart (${counts.carted})`, icon: ShoppingCart },
                  { id: "viewed", label: `Viewed & Saved (${counts.viewed})`, icon: Eye },
                  { id: "deleted", label: `Deleted (${counts.deleted})`, icon: Trash2 }
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = activeSection === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveSection(tab.id as InteractionTabId)}
                      className={cn(
                        "shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap",
                        active
                          ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                          : "bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700"
                      )}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {filteredActivity.length === 0 ? (
                <div className="p-8 rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 text-center text-xs text-slate-500 dark:text-zinc-400">
                  No interactions logged in this section yet.
                </div>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {filteredActivity.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-800/50 border border-slate-200 dark:border-zinc-800 flex items-center gap-3"
                    >
                      <div className="w-11 h-11 rounded-lg bg-slate-200 dark:bg-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Package className="w-5 h-5 text-slate-400" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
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
                          <span>Price: ₦{Number(item.price || 0).toLocaleString()}</span>
                          {typeof item.amount === "number" && item.amount > 0 && (
                            <span className="font-semibold text-slate-900 dark:text-white">
                              · Paid/Amount: ₦{item.amount.toLocaleString()}
                            </span>
                          )}
                          {item.quantity && <span>· Qty: {item.quantity}</span>}
                          {item.notes && <span>· {item.notes}</span>}
                        </div>
                      </div>

                      <div className="text-right shrink-0 hidden sm:block">
                        <span className="text-[10px] text-slate-500 dark:text-zinc-400 tabular-nums">
                          {new Date(item.timestamp).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="px-4 sm:px-6 py-3.5 bg-slate-50 dark:bg-zinc-950 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
            <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 truncate">
              {userTag}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs cursor-pointer"
            >
              Close Dossier
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
