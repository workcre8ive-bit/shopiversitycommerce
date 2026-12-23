import React from "react";
import { resolveSafeImageSrc, handleSafeImageError } from "../lib/imageFallback";
import { auth, db } from "../firebase";
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  doc, 
  updateDoc, 
  setDoc, 
  deleteDoc,
  orderBy,
  addDoc,
  getDocs,
  getDoc,
  limit,
  increment
} from "firebase/firestore";
import { Product, Order, UserProfile, Notification as AppNotification } from "../types";
import { NIGERIAN_CAMPUSES } from "../constants/campuses";
import LiveRiderTrackingModal from "./LiveRiderTrackingModal";
import SalesAnalytics from "./SalesAnalytics";
import DashboardSlideshow from "./DashboardSlideshow";
import {
  deduplicateLogisticsCompanies,
  filterActiveLogisticsCompanies,
  isLogisticsCompanyProfileComplete
} from "../utils/logisticsDeduplication";
import {
  calculateCombinedOrderPricing,
  calculateDeliveryCommission,
  calculateNonCollectionReassignment,
  getLogisticsDepositBalance,
  getLogisticsStrikeOutcome,
  isLogisticsDepositPaid,
  evaluateRegionalFeeCompliance,
  LOGISTICS_REQUIRED_DEPOSIT_NGN,
  LOGISTICS_NON_COLLECTION_PENALTY_NGN
} from "../../shared/pricingFees";
import { calculateVendorProfileProgress } from "../utils/vendorVerification";
import {
  notifySellerOrderUpdate,
  notifyLogisticsBooked,
  triggerTemplatedEmail,
  notifyProductLifecycleChange
} from "../utils/orderEmailNotifications";
import {
  checkCanDeleteProduct,
  checkCanDeleteSellerAccount,
  cancelUnacceptedPendingOrdersBeforeDelete
} from "../utils/deletionGuards";
import { releaseExpiredOrdersInventoryBatch } from "../lib/orderInventoryLifecycle";
import { getUserTagCode } from "../utils/userTags";
import { trackUserInteraction } from "../utils/interactionTracker";
import { ensurePrimaryAdminUnbanned } from "../utils/adminUnban";
import { 
  LayoutDashboard, 
  LayoutGrid,
  CalendarDays,
  TrendingUp, 
  Clock, 
  Package, 
  CheckCircle, 
  XCircle, 
  Loader2,
  DollarSign,
  Truck,
  ArrowUpRight,
  ShoppingBag,
  ExternalLink,
  Plus,
  X,
  Trash2,
  Edit2,
  Wallet,
  User,
  MessageCircle,
  Instagram,
  Linkedin,
  Upload,
  Save,
  ChevronRight,
  AlertCircle,
  UserCircle,
  ArrowRight,
  Sparkles,
  Zap,
  Check,
  Globe,
  Star,
  RefreshCw,
  Image as ImageIcon,
  PieChart as PieIcon,
  BarChart3,
  Users,
  Layout,
  MousePointer2,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  RotateCcw,
  Store,
  Share2,
  ArrowLeft,
  LogOut,
  CreditCard,
  Bell,
  Info,
  MapPin,
  Phone,
  Tag,
  Navigation,
  KeyRound,
  Copy,
  Mail,
  AtSign,
  FileText,
  Search,
  ArrowUpDown,
  Calendar
} from "lucide-react";
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  Cell, 
  PieChart, 
  Pie,
  Legend
} from 'recharts';

import { motion, AnimatePresence } from "motion/react";
import { cn, getOrderSellerHandoverPin, formatProductPickupAddress, sanitizeContactPhone, formatSellerDeliverySchedule, isLegacyCourierPlaceholderTimeline } from "../lib/utils";
import { handleFirestoreError, handleListenerError, isFirestoreQuotaError, notifyFirestoreQuotaExceeded, FIRESTORE_QUOTA_EVENT, OperationType, getFirestoreErrorMessage } from "../lib/firebase-errors";
import {
  getCachedUserProfile,
  getCachedSellerOrders,
  setCachedSellerOrders,
  getCachedSellerProducts,
  setCachedSellerProducts,
  getCachedSellerPayouts,
  setCachedSellerPayouts,
  getCachedSellerAnalytics,
  setCachedSellerAnalytics,
  getCachedNotifications,
  setCachedNotifications
} from "../lib/profileCache";
import {
  fetchCatalogMirror,
  upsertSellerProductsMirror,
  mergeProductsById
} from "../lib/catalogMirrorClient";
import { scanPublicFieldsForContactInfo, PUBLIC_CONTACT_POLICY_ERROR } from "../lib/contentFilter";
import { logBlockedAttempt } from "../lib/moderationLogger";
import { compressImage } from "../lib/imageUtils";
import { NIGERIAN_STATES, STATE_CITIES, NIGERIAN_LGAS, CITY_STREETS, POPULAR_SCHOOL_PICKUP_LOCATIONS, formatAvailability } from "../constants/locations";
import { getSchoolsByState, findSchoolByName } from "../constants/schools";
import ProfileSettings from "./ProfileSettings";
import StorefrontSettingsTab from "./StorefrontSettingsTab";
import ReceiptModal from "./ReceiptModal";
import SellerOneDollarPanel from "./SellerOneDollarPanel";
import ShareProductModal from "./ShareProductModal";
import { clampOneDollarUsd, formatNaira, formatUsd, useOneDollarRate } from "../lib/oneDollarRate";


interface SellerDashboardProps {
  isOpen: boolean;
  onClose: () => void;
  onBack?: () => void;
  initialSubTab?: string;
  initialProductType?: "good" | "service";
  initialEditingProduct?: any;
  onClearEditingProduct?: () => void;
  initialOrderId?: string | null;
  onOrderFocused?: () => void;
  userProfile?: UserProfile | null;
  appNotifications?: AppNotification[];
}

export default function SellerDashboard({ 
  isOpen, 
  onClose, 
  onBack, 
  initialSubTab = "overview", 
  initialProductType = "good",
  initialEditingProduct,
  onClearEditingProduct,
  initialOrderId,
  onOrderFocused,
  userProfile,
  appNotifications
}: SellerDashboardProps) {
  const [activeSubTab, setActiveSubTab] = React.useState(initialOrderId ? "orders" : initialSubTab);
  const [highlightedOrderId, setHighlightedOrderId] = React.useState<string | null>(initialOrderId || null);

  React.useEffect(() => {
    setActiveSubTab(initialSubTab);
  }, [initialSubTab]);

  React.useEffect(() => {
    if (initialOrderId) {
      setHighlightedOrderId(initialOrderId);
      setActiveSubTab("orders");
      onOrderFocused?.();
    }
  }, [initialOrderId]);

  const initialUid = userProfile?.uid || auth.currentUser?.uid;
  const [orders, setOrders] = React.useState<Order[]>(() => getCachedSellerOrders<Order>(initialUid));
  const [products, setProducts] = React.useState<Product[]>(() => getCachedSellerProducts(initialUid));
  const [payouts, setPayouts] = React.useState<any[]>(() => getCachedSellerPayouts(initialUid));
  const [analytics, setAnalytics] = React.useState<any[]>(() => getCachedSellerAnalytics(initialUid));
  const [notifications, setNotifications] = React.useState<AppNotification[]>(() =>
    appNotifications ? appNotifications.slice(0, 5) : getCachedNotifications<AppNotification>(initialUid).slice(0, 5)
  );
  const [loading, setLoading] = React.useState(() => getCachedSellerProducts(initialUid).length === 0);
  const [quotaExceeded, setQuotaExceeded] = React.useState(false);

  React.useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener(FIRESTORE_QUOTA_EVENT, handleQuota);
    return () => window.removeEventListener(FIRESTORE_QUOTA_EVENT, handleQuota);
  }, []);
  const [currentUser, setCurrentUser] = React.useState<UserProfile | null>(
    () => userProfile || getCachedUserProfile(initialUid)
  );
  const [editingProduct, setEditingProduct] = React.useState<Product | null>(initialEditingProduct || null);
  const [sharingProduct, setSharingProduct] = React.useState<Product | null>(null);
  const [editInitialStep, setEditInitialStep] = React.useState<"details" | "pricing" | "logistics" | "images">("details");
  const [editFocusField, setEditFocusField] = React.useState<"stock" | null>(null);
  const [editNavTrigger, setEditNavTrigger] = React.useState<number>(0);

  React.useEffect(() => {
    if (userProfile !== undefined) {
      setCurrentUser(userProfile);
    }
  }, [userProfile]);

  React.useEffect(() => {
    if (appNotifications !== undefined) {
      setNotifications(appNotifications.slice(0, 5));
    }
  }, [appNotifications]);

  React.useEffect(() => {
    if (initialEditingProduct) {
      setEditingProduct(initialEditingProduct);
      setEditInitialStep("details");
      setEditFocusField(null);
      setEditNavTrigger(Date.now());
      setActiveSubTab("add-product");
      if (onClearEditingProduct) {
        onClearEditingProduct();
      }
    }
  }, [initialEditingProduct]);
  const [productToDelete, setProductToDelete] = React.useState<string | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [deleteLoading, setDeleteLoading] = React.useState(false);
  const [showClearAllDataConfirm, setShowClearAllDataConfirm] = React.useState(false);
  const [clearingAllData, setClearingAllData] = React.useState(false);
  const [showPermanentDeleteConfirm, setShowPermanentDeleteConfirm] = React.useState(false);
  const [restoringProduct, setRestoringProduct] = React.useState<string | null>(null);
  const [showCompleteProfile, setShowCompleteProfile] = React.useState(false);
  const [productActiveType, setProductActiveType] = React.useState<"all" | "good" | "service" | "drafts" | "event">("all");
  const [sellerOrderFilter, setSellerOrderFilter] = React.useState<"all" | "action_needed" | "in_delivery" | "completed" | "cancelled">("all");
  const [sellerOrderSearch, setSellerOrderSearch] = React.useState("");
  const [sellerOrderSort, setSellerOrderSort] = React.useState<"action_first" | "newest" | "oldest">("action_first");
  const [draftToDelete, setDraftToDelete] = React.useState<string | null>(null);
  const [draftDeleteLoading, setDraftDeleteLoading] = React.useState(false);
  const [draftSavedBanner, setDraftSavedBanner] = React.useState<string | null>(null);

  const isDraftProduct = React.useCallback((p: any) => p?.isDraft === true || p?.status === "draft", []);

  const getSellerOrderCategory = React.useCallback((o: Order) => {
    const raw = (o.status || "").trim().toLowerCase();
    if (raw === "completed" || raw === "acquired" || (o.deliveryStatus || "").toLowerCase() === "completed") {
      return "completed" as const;
    }
    if (raw === "cancelled" || raw === "rejected") {
      return "cancelled" as const;
    }
    const isPendingSeller = raw === "pending" || raw === "pending seller acceptance";
    const isDeclinedLogistics = o.logisticsOfferStatus === "declined" || raw === "declined_by_logistics";
    const isDelivery = (o.deliveryType || "").toLowerCase() === "delivery";
    const hasCourier = Boolean(o.logisticsId || o.logisticsName || o.kwikRiderId || o.logisticsOfferStatus === "pending" || o.logisticsOfferStatus === "accepted");
    const needsCourierBooking = !o.isOneDollar && isDelivery && !isPendingSeller && (!hasCourier || isDeclinedLogistics);
    const needsDisputeAction = o.disputeStatus === "active";
    if (isPendingSeller || isDeclinedLogistics || needsCourierBooking || needsDisputeAction) {
      return "action_needed" as const;
    }
    return "in_delivery" as const;
  }, []);

  const sellerOrderCounts = React.useMemo(() => {
    let actionNeeded = 0;
    let inDelivery = 0;
    let completed = 0;
    let cancelled = 0;
    for (const o of orders) {
      const cat = getSellerOrderCategory(o);
      if (cat === "completed") completed++;
      else if (cat === "cancelled") cancelled++;
      else if (cat === "action_needed") actionNeeded++;
      else inDelivery++;
    }
    return {
      all: orders.length,
      actionNeeded,
      inDelivery,
      completed,
      cancelled,
    };
  }, [orders, getSellerOrderCategory]);

  const arrangedSellerOrders = React.useMemo(() => {
    const q = sellerOrderSearch.trim().toLowerCase();
    const filtered = orders.filter((o) => {
      const cat = getSellerOrderCategory(o);
      if (sellerOrderFilter === "action_needed" && cat !== "action_needed") return false;
      if (sellerOrderFilter === "in_delivery" && cat !== "in_delivery") return false;
      if (sellerOrderFilter === "completed" && cat !== "completed") return false;
      if (sellerOrderFilter === "cancelled" && cat !== "cancelled") return false;

      if (q) {
        const ref = ((o as any).uniqueOrderId || o.id || "").toLowerCase();
        const haystack = [
          ref,
          ref.slice(-6),
          o.productName || "",
          o.buyerName || "",
          o.buyerEmail || "",
          o.logisticsName || "",
          o.deliveryAddress || "",
        ].join(" ").toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (highlightedOrderId) {
        const target = highlightedOrderId.trim().toLowerCase();
        const aMatch = a.id?.toLowerCase() === target || (a as any).uniqueOrderId?.toLowerCase() === target;
        const bMatch = b.id?.toLowerCase() === target || (b as any).uniqueOrderId?.toLowerCase() === target;
        if (aMatch && !bMatch) return -1;
        if (!aMatch && bMatch) return 1;
      }
      const timeA = new Date(a.createdAt || 0).getTime() || 0;
      const timeB = new Date(b.createdAt || 0).getTime() || 0;
      if (sellerOrderSort === "oldest") return timeA - timeB;
      if (sellerOrderSort === "newest") return timeB - timeA;

      const priority: Record<string, number> = {
        action_needed: 3,
        in_delivery: 2,
        completed: 1,
        cancelled: 0,
      };
      const pa = priority[getSellerOrderCategory(a)] ?? 0;
      const pb = priority[getSellerOrderCategory(b)] ?? 0;
      if (pa !== pb) return pb - pa;
      return timeB - timeA;
    });
    return sorted;
  }, [orders, sellerOrderFilter, sellerOrderSearch, sellerOrderSort, highlightedOrderId, getSellerOrderCategory]);

  // Inert stubs for deactivated offline receipt modal
  const setShowOfflineReceiptGenerator = (val: boolean) => {};
  const handleCreateOfflineReceipt = (e: any) => {};
  const offlineCustomerName = "";
  const setOfflineCustomerName = (val: string) => {};
  const offlineCustomerPhone = "";
  const setOfflineCustomerPhone = (val: string) => {};
  const offlineProductName = "";
  const setOfflineProductName = (val: string) => {};
  const offlineProductPrice = "";
  const setOfflineProductPrice = (val: string) => {};
  const offlineProductQty = "1";
  const setOfflineProductQty = (val: string) => {};
  const offlineTargetAccount = "";
  const setOfflineTargetAccount = (val: string) => {};
  const offlinePaymentMethod = "pod" as "online" | "pod";
  const setOfflinePaymentMethod = (val: any) => {};
  const offlineDeliveryType = "pickup" as "pickup" | "delivery";
  const setOfflineDeliveryType = (val: any) => {};
  const offlineDeliveryAddress = "";
  const setOfflineDeliveryAddress = (val: string) => {};
  const offlineSubmitting = false;



  React.useEffect(() => {
    if (currentUser?.email) {
      void ensurePrimaryAdminUnbanned(currentUser);
    }
  }, [currentUser?.uid, currentUser?.email, currentUser?.isSuspended, currentUser?.banType]);

  React.useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  React.useEffect(() => {
    const handleSwitchTab = (e: any) => {
      setActiveSubTab(e.detail);
    };
    const handleEditProductEvent = (e: any) => {
      if (e.detail) {
        setEditingProduct(e.detail);
        setActiveSubTab("add-product");
      }
    };
    window.addEventListener('switch-seller-tab', handleSwitchTab);
    window.addEventListener('edit-seller-product', handleEditProductEvent);
    return () => {
      window.removeEventListener('switch-seller-tab', handleSwitchTab);
      window.removeEventListener('edit-seller-product', handleEditProductEvent);
    };
  }, []);

  React.useEffect(() => {
    const uid = userProfile?.uid || auth.currentUser?.uid;
    if (!uid) {
      setLoading(false);
      return;
    }

    // Hydrate cached data immediately so quota limits or slow networks never blank out the dashboard
    let isCancelled = false;
    const cachedOrders = getCachedSellerOrders<Order>(uid);
    if (cachedOrders.length > 0) setOrders(cachedOrders);
    const cachedProducts = getCachedSellerProducts(uid);
    if (cachedProducts.length > 0) {
      setProducts(cachedProducts);
      setLoading(false);
    }
    const cachedPayouts = getCachedSellerPayouts(uid);
    if (cachedPayouts.length > 0) setPayouts(cachedPayouts);
    const cachedAnalytics = getCachedSellerAnalytics(uid);
    if (cachedAnalytics.length > 0) setAnalytics(cachedAnalytics);

    // Also hydrate seller listings (including drafts for the verified owner) from zero-Firestore-read server mirror
    void fetchCatalogMirror({ sellerId: uid, includeAuth: true }).then((mirror) => {
      if (isCancelled || !mirror || mirror.products.length === 0) return;
      setProducts((prev) => {
        const merged = mergeProductsById(prev, mirror.products);
        setCachedSellerProducts(uid, merged);
        return merged;
      });
      setLoading(false);
    });

    // Only subscribe to users/{uid} if App.tsx didn't already pass userProfile
    const unsubscribeUser = userProfile === undefined
      ? onSnapshot(doc(db, "users", uid), (snapshot) => {
          if (snapshot.exists()) setCurrentUser(snapshot.data() as UserProfile);
        }, (error) => {
          handleListenerError(error, OperationType.GET, `users/${uid}`);
        })
      : () => {};

    // Listen to seller's orders (bounded to reduce daily reads)
    const ordersQ = query(
      collection(db, "orders"),
      where("sellerId", "==", uid),
      limit(50)
    );

    // Listen to seller's products (bounded to reduce daily reads)
    const productsQ = query(
      collection(db, "products"),
      where("sellerId", "==", uid),
      limit(50)
    );

    const unsubscribeOrders = onSnapshot(ordersQ, (snapshot) => {
      const ordersData = Array.from(new Map(snapshot.docs.map(doc => {
        const d = { ...doc.data(), id: doc.id };
        return [d.id, d];
      })).values())
        .filter((o: any) => !o.hiddenFromSeller)
        .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) as Order[];
      setOrders(ordersData);
      setCachedSellerOrders(uid, ordersData);
    }, (error) => {
      if (isFirestoreQuotaError(error)) setQuotaExceeded(true);
      handleListenerError(error, OperationType.GET, "orders", () => setLoading(false));
    });

    const unsubscribeProducts = onSnapshot(productsQ, (snapshot) => {
      const productsData = Array.from(new Map(snapshot.docs.map(doc => {
        const d = { ...doc.data(), id: doc.id } as Product;
        return [d.id, d];
      })).values())
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setProducts((prev) => {
        const pendingLocal = prev.filter((p) => (p as any).syncPending === true && !productsData.some((d) => d.id === p.id));
        const merged = pendingLocal.length > 0 ? mergeProductsById(pendingLocal, productsData) : productsData;
        setCachedSellerProducts(uid, merged);
        return merged;
      });
      setLoading(false);
      if (productsData.length > 0) {
        void upsertSellerProductsMirror({
          products: productsData,
          sellerProfile: userProfile || currentUser || undefined,
        });
      }
    }, (error) => {
      if (isFirestoreQuotaError(error)) setQuotaExceeded(true);
      handleListenerError(error, OperationType.GET, "products", () => setLoading(false));
    });

    // Listen to seller's analytics (bounded)
    const analyticsQ = query(
      collection(db, "analytics"),
      where("sellerId", "==", uid),
      limit(50)
    );

    const unsubscribeAnalytics = onSnapshot(analyticsQ, (snapshot) => {
      const analyticsData = Array.from(new Map(snapshot.docs.map(doc => {
        const d = { id: doc.id, ...doc.data() };
        return [d.id, d];
      })).values())
        .sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      setAnalytics(analyticsData);
      setCachedSellerAnalytics(uid, analyticsData);
    }, (error) => {
      if (isFirestoreQuotaError(error)) {
        notifyFirestoreQuotaExceeded("analytics");
        return;
      }
      console.warn("Analytics fetch notice:", error);
    });

    // Listen to payout requests (bounded)
    const payoutsQ = query(
      collection(db, "payoutRequests"),
      where("sellerId", "==", uid),
      orderBy("createdAt", "desc"),
      limit(50)
    );

    const unsubscribePayouts = onSnapshot(payoutsQ, (snapshot) => {
      const payoutsData = Array.from(new Map(snapshot.docs.map(doc => {
        const d = { id: doc.id, ...doc.data() };
        return [d.id, d];
      })).values());
      setPayouts(payoutsData);
      setCachedSellerPayouts(uid, payoutsData);
    }, (error) => {
      if (isFirestoreQuotaError(error)) {
        notifyFirestoreQuotaExceeded("payoutRequests");
        return;
      }
      console.warn("Payouts fetch notice:", error);
    });

    // Reuse notifications passed from App.tsx when available to avoid duplicate listener reads
    const unsubscribeNotifications = appNotifications === undefined
      ? onSnapshot(
          query(
            collection(db, "notifications"),
            where("userId", "==", uid),
            orderBy("createdAt", "desc"),
            limit(5)
          ),
          (snapshot) => {
            const data = Array.from(new Map(snapshot.docs.map(doc => {
              const d = { id: doc.id, ...doc.data() } as AppNotification;
              return [d.id, d];
            })).values());
            setNotifications(data);
            setCachedNotifications(uid, data);
          },
          (error) => {
            if (isFirestoreQuotaError(error)) {
              notifyFirestoreQuotaExceeded("notifications");
              return;
            }
            console.warn("Seller notifications fetch notice:", error);
          }
        )
      : () => {};

    return () => {
      isCancelled = true;
      unsubscribeUser();
      unsubscribeOrders();
      unsubscribeProducts();
      unsubscribeAnalytics();
      unsubscribePayouts();
      unsubscribeNotifications();
    };
  }, [userProfile?.uid, auth.currentUser?.uid, userProfile === undefined, appNotifications === undefined]);

  const handleMarkNotifRead = async (id: string, e?: React.MouseEvent | React.TouchEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
    try {
      await updateDoc(doc(db, "notifications", id), { isRead: true });
    } catch (error) {
      console.error("Error marking notification read:", error);
    }
  };

  const handleDeleteNotif = async (id: string, e?: React.MouseEvent | React.TouchEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setNotifications(prev => prev.filter(n => n.id !== id));
    try {
      await deleteDoc(doc(db, "notifications", id));
    } catch (error) {
      console.error("Error deleting notification:", error);
    }
  };

  const handleMarkAllNotifsRead = async (e?: React.MouseEvent | React.TouchEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    try {
      const unread = notifications.filter(n => !n.isRead);
      if (unread.length === 0) return;
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
      await Promise.all(unread.map(n => updateDoc(doc(db, "notifications", n.id), { isRead: true })));
    } catch (error) {
      console.error("Error marking all notifications read:", error);
    }
  };

  const profileProgress = React.useMemo(() => {
    return calculateVendorProfileProgress(currentUser);
  }, [currentUser]);

  const [requestingPayout, setRequestingPayout] = React.useState(false);

  const stats = React.useMemo(() => {
    const activeProds = products.filter(p => !p.isDeleted && !isDraftProduct(p));
    const draftProds = products.filter(p => !p.isDeleted && isDraftProduct(p));
    // Include completed, acquired (tickets), and delivered in earnings
    const completed = orders.filter(o => o.status === "completed" || o.status === "acquired" || o.status === "delivered");
    const pending = orders.filter(o => o.status === "pending" || o.status === "Pending Seller Acceptance" || o.status === "accepted" || o.status === "out_for_delivery" || o.status === "declined_by_logistics");
    const totalSales = completed.reduce((acc, o) => {
      const base =
        Number(o.itemSubtotal) > 0
          ? Number(o.itemSubtotal)
          : Math.max(0, Number(o.totalPrice || 0) - Number(o.deliveryFee || 0) - Number(o.paystackFee || 0));
      return acc + base;
    }, 0);
    const getOrderNetSeller = (o: Order) => {
      if (Number(o.sellerEarnings) > 0) return Number(o.sellerEarnings);
      const base =
        Number(o.itemSubtotal) > 0
          ? Number(o.itemSubtotal)
          : Math.max(0, Number(o.totalPrice || 0) - Number(o.deliveryFee || 0) - Number(o.paystackFee || 0));
      return base * (o.type === "service" ? 0.94 : 0.95);
    };
    const netEarnings = completed.reduce((acc, o) => acc + getOrderNetSeller(o), 0);
    
    // Only completed orders whose escrow payouts are NOT yet released are eligible for manual withdrawal
    const unpaidCompleted = completed.filter(o => o.payoutStatus !== "released");
    const availableEarningsPool = unpaidCompleted.reduce((acc, o) => acc + getOrderNetSeller(o), 0);

    const withdrawnAmount = payouts
      .filter(p => p.status === "approved" || p.status === "paid")
      .reduce((acc, p) => acc + p.amount, 0);
    
    const pendingPayoutAmount = payouts
      .filter(p => p.status === "pending")
      .reduce((acc, p) => acc + p.amount, 0);

    const availablePayout = Math.max(0, availableEarningsPool - withdrawnAmount - pendingPayoutAmount);

    return {
      totalSales,
      netEarnings,
      availablePayout,
      withdrawnAmount,
      pendingCount: pending.length,
      activeProducts: activeProds.length,
      draftCount: draftProds.length,
      completedCount: completed.length
    };
  }, [orders, products, payouts, isDraftProduct]);


  const [currentTime, setCurrentTime] = React.useState(Date.now());

  React.useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  React.useEffect(() => {
    if (orders.length === 0) return;
    void releaseExpiredOrdersInventoryBatch(orders);
    const interval = setInterval(() => {
      void releaseExpiredOrdersInventoryBatch(orders);
    }, 60000);
    return () => clearInterval(interval);
  }, [orders]);

  const updateOrderStatus = async (orderId: string, status: string, order: Order) => {
    try {
      let finalStatus = status;
      if (status === "completed" && order.type === "service" && order.paymentMethod === "pod") {
        finalStatus = "awaiting_payment";
      }
      const updateData: any = { status: finalStatus };
      const nowIso = new Date().toISOString();
      if (status === "accepted") {
        updateData.status = "accepted";
        updateData.acceptedAt = nowIso;
        updateData.updatedAt = nowIso;
        if (!order.logisticsEstimatedDeliveryTimeline || isLegacyCourierPlaceholderTimeline(order.logisticsEstimatedDeliveryTimeline)) {
          const sellerSchedule = formatSellerDeliverySchedule(order, "Within 1 Day (Set by Seller)");
          updateData.logisticsEstimatedDeliveryTimeline = sellerSchedule;
          updateData.logisticsTimeline = sellerSchedule;
        }
      } else if (status === "Ready For Pickup" || status === "ready_for_pickup") {
        updateData.status = "Ready For Pickup";
        updateData.deliveryStatus = "ready_for_pickup";
        updateData.acceptedAt = order.acceptedAt || nowIso;
        updateData.updatedAt = nowIso;
      } else if (status === "start_dispatch" || status === "out_for_delivery") {
        if ((order.deliveryType || "").toLowerCase() === "delivery") {
          if (!order.isOneDollar) {
            // Standard delivery orders are dispatched and marked out for delivery exclusively by the logistics courier!
            return;
          }
          // One Dollar delivery orders are handled directly by the vendor
          updateData.status = "Out For Delivery";
          updateData.outForDeliveryAt = nowIso;
          updateData.acceptedAt = order.acceptedAt || nowIso;
          updateData.updatedAt = nowIso;
        } else {
          updateData.status = "Ready For Pickup";
          updateData.deliveryStatus = "ready_for_pickup";
          updateData.acceptedAt = order.acceptedAt || nowIso;
          updateData.updatedAt = nowIso;
        }
      }
      
      // Handle completion/payment logic
      const isTerminal = status === "completed" || status === "paid" || 
                         (status === "delivered" && order.paymentMethod === "online") ||
                         (status === "acquired" && order.paymentMethod === "online") ||
                         (status === "Order Delivered" && order.paymentMethod === "online") ||
                         (status === "Order Picked Up" && order.paymentMethod === "online");

      const isFinishing = status === "completed" || status === "delivered" || status === "acquired" || status === "paid" || status === "Order Delivered" || status === "Order Picked Up";
      
      if (isFinishing) {
        if (!order.deliveredAt) {
          updateData.deliveredAt = new Date().toISOString();
        }
        
        // If it's a finish state, mark as paid if it's online
        if (order.paymentMethod === "online" && (status === "delivered" || status === "acquired" || status === "Order Delivered" || status === "Order Picked Up")) {
           updateData.paymentStatus = "paid";
           updateData.status = "completed"; // Auto-complete online paid orders
        }
      }

      if (status === "paid" && (order.status === "delivered" || order.status === "acquired" || order.status === "Order Delivered" || order.status === "Order Picked Up" || order.status === "Ready For Pickup")) {
        updateData.paymentStatus = "paid";
        updateData.status = "completed";
      }
      
      const willBeCompleted = updateData.status === "completed" || order.status === "completed";

      if (willBeCompleted) {
        if (!order.completedAt) {
          updateData.completedAt = new Date().toISOString();
        }
        if (!order.payoutStatus) {
          updateData.payoutStatus = "escrow";
        }
      }
      
      if (status === "paid" && (order.status === "delivered" || order.status === "acquired")) {
        updateData.paymentStatus = "paid";
        updateData.status = "completed";
      }

      await updateDoc(doc(db, "orders", orderId), updateData);

      // Sync cancellation to logistics_deliveries & notify courier if cancelled by seller
      if ((updateData.status || status) === "cancelled" && (order.logisticsId || (order.deliveryType || "").toLowerCase() === "delivery")) {
        const cancelAt = new Date().toISOString();
        try {
          const dlvRef = doc(db, "logistics_deliveries", `DLV_${orderId}`);
          const dlvSnap = await getDoc(dlvRef);
          if (dlvSnap.exists()) {
            await updateDoc(dlvRef, {
              status: "cancelled",
              updatedAt: cancelAt
            });
          }
        } catch (dlvErr) {
          console.warn("Seller cancellation logistics sync note:", dlvErr);
        }

        if (order.logisticsId && order.logisticsId !== "outsourced") {
          try {
            await addDoc(collection(db, "notifications"), {
              userId: order.logisticsId,
              title: "Delivery Cancelled by Seller",
              message: `Seller cancelled order for ${order.productName}. Please stand down on pickup.`,
              type: "logistics",
              isRead: false,
              createdAt: cancelAt
            });
          } catch (logNotifErr) {
            console.warn("Seller cancellation courier notification note:", logNotifErr);
          }
        }
      }
      
      // Notify buyer in Firestore
      await addDoc(collection(db, "notifications"), {
        userId: order.buyerId,
        title: status === "paid" ? "Payment Confirmed!" : `Order ${status.replace(/_/g, ' ')}!`,
        message: status === "paid" 
          ? `Seller confirmed payment for ${order.productName}. Your order is now completed.` 
          : `Your order for ${order.productName} is now ${status.replace(/_/g, ' ')}.`,
        type: "order",
        isRead: false,
        createdAt: new Date().toISOString()
      });

      // Brevo Automated Transactional Emails to Buyer, Seller, and Logistics Company (if applicable)
      void notifySellerOrderUpdate({
        orderId,
        order: {
          ...order,
          status: updateData.status || status
        },
        targetStatus: updateData.status || status,
        sellerDisplayName: currentUser?.displayName || order.sellerName,
        sellerEmail: currentUser?.email || auth.currentUser?.email
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
    }
  };

  const handleRequestPayout = async () => {
    if (!currentUser?.bankDetails?.accountNumber) {
      alert("Please set up your bank details in Settings first.");
      setActiveSubTab("settings");
      return;
    }

    if (stats.availablePayout <= 0) {
      alert("You don't have any earnings to withdraw yet.");
      return;
    }

    setRequestingPayout(true);
    try {
      await addDoc(collection(db, "payoutRequests"), {
        sellerId: auth.currentUser?.uid,
        sellerName: currentUser.displayName,
        amount: stats.availablePayout,
        bankDetails: currentUser.bankDetails,
        status: "pending",
        createdAt: new Date().toISOString()
      });

      await addDoc(collection(db, "notifications"), {
        userId: auth.currentUser?.uid,
        title: "Payout Requested",
        message: `Your payout request for ₦${stats.availablePayout.toLocaleString()} has been submitted.`,
        type: "payout",
        isRead: false,
        createdAt: new Date().toISOString()
      });

      void triggerTemplatedEmail({
        templateId: "seller_payout_requested",
        recipientEmail: currentUser?.email || auth.currentUser?.email,
        recipientUserId: auth.currentUser?.uid,
        recipientRole: "seller",
        variables: {
          seller_name: currentUser?.displayName || "Campus Merchant",
          store_name: currentUser?.businessName || currentUser?.displayName || "Your Store",
          payout_id: `PAY-${Date.now().toString().slice(-6)}`,
          payout_amount: `NGN ${stats.availablePayout.toLocaleString()}`,
          bank_account: `${currentUser?.bankDetails?.bankName || "Bank"} (${currentUser?.bankDetails?.accountNumber ? `••••${String(currentUser.bankDetails.accountNumber).slice(-4)}` : "On File"})`
        },
        idempotencyKey: `payout_req_${auth.currentUser?.uid}_${Math.floor(Date.now() / 60000)}`
      });

      alert("Payout request submitted successfully!");
      setActiveSubTab("payouts");
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, "payoutRequests");
    } finally {
      setRequestingPayout(false);
    }
  };

  const deleteProduct = async (productId: string) => {
    setDeleteError(null);
    setProductToDelete(productId);
  };

  const confirmDelete = async () => {
    if (!productToDelete) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      const sellerUid = auth.currentUser?.uid || currentUser?.uid || "";
      const guard = await checkCanDeleteProduct(productToDelete, sellerUid);
      if (!guard.allowed) {
        setDeleteError(guard.reason || "Cannot delete this product while accepted or in-process orders exist.");
        return;
      }

      if (guard.pendingUnacceptedOrders.length > 0) {
        await cancelUnacceptedPendingOrdersBeforeDelete(
          guard.pendingUnacceptedOrders,
          "Seller removed product listing before accepting the order."
        );
      }

      const deletedProd = products.find((p) => p.id === productToDelete);
      // Soft delete: move to history
      await updateDoc(doc(db, "products", productToDelete), {
        isDeleted: true,
        deletedAt: new Date().toISOString()
      });
      void upsertSellerProductsMirror({ deleteProductIds: [productToDelete] });
      void notifyProductLifecycleChange({
        productId: productToDelete,
        productName: deletedProd?.name || "Product Listing",
        sellerId: sellerUid,
        sellerEmail: currentUser?.email || auth.currentUser?.email,
        sellerName: currentUser?.displayName || auth.currentUser?.displayName || "Campus Seller",
        storeName: currentUser?.businessName || currentUser?.displayName || "Your Store",
        price: Number(deletedProd?.price || 0),
        previousStock: deletedProd?.stock,
        stock: deletedProd?.stock,
        previousIsDeleted: false,
        isDeleted: true,
        eventType: "seller_unavailable"
      });
      setProductToDelete(null);
    } catch (error: any) {
      console.error("Delete product error:", error);
      setDeleteError(getFirestoreErrorMessage(error));
      handleFirestoreError(error, OperationType.UPDATE, `products/${productToDelete}`);
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleRestoreProduct = async (productId: string) => {
    setRestoringProduct(productId);
    try {
      const targetProd = products.find((p) => p.id === productId);
      await updateDoc(doc(db, "products", productId), {
        isDeleted: false,
        deletedAt: null
      });
      if (targetProd) {
        void upsertSellerProductsMirror({
          products: [{ ...targetProd, isDeleted: false, deletedAt: null } as Product],
          sellerProfile: currentUser || undefined,
        });
      }
      void notifyProductLifecycleChange({
        productId,
        productName: targetProd?.name || "Product Listing",
        sellerId: auth.currentUser?.uid || currentUser?.uid,
        sellerEmail: currentUser?.email || auth.currentUser?.email,
        sellerName: currentUser?.displayName || auth.currentUser?.displayName || "Campus Seller",
        storeName: currentUser?.businessName || currentUser?.displayName || "Your Store",
        price: Number(targetProd?.price || 0),
        previousStock: 0,
        stock: targetProd?.stock,
        previousIsDeleted: true,
        isDeleted: false,
        status: (targetProd?.stock === undefined || targetProd.stock > 0) ? "active" : "inactive",
        eventType: "seller_edit",
        updatedFieldsSummary: "Product listing restored to marketplace"
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `products/${productId}`);
    } finally {
      setRestoringProduct(null);
    }
  };

  const confirmPermanentDelete = async () => {
    if (!productToDelete) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      const sellerUid = auth.currentUser?.uid || currentUser?.uid || "";
      const guard = await checkCanDeleteProduct(productToDelete, sellerUid);
      if (!guard.allowed) {
        setDeleteError(guard.reason || "Cannot permanently delete this product while accepted or in-process orders exist.");
        return;
      }

      const existingProd = products.find((p) => p.id === productToDelete);
      let prodName = existingProd?.name || "";
      if (!prodName) {
        const prodSnap = await getDoc(doc(db, "products", productToDelete)).catch(() => null);
        if (prodSnap && prodSnap.exists()) {
          prodName = String(prodSnap.data()?.name || "");
        }
      }

      if (guard.pendingUnacceptedOrders.length > 0) {
        await cancelUnacceptedPendingOrdersBeforeDelete(
          guard.pendingUnacceptedOrders,
          "Seller permanently deleted product before accepting the order."
        );
      }

      // 1. Delete associated reviews
      const reviewsQ = query(collection(db, "reviews"), where("productId", "==", productToDelete));
      const reviewsSnap = await getDocs(reviewsQ);
      const deleteReviewPromises = reviewsSnap.docs.map(d => deleteDoc(d.ref));
      await Promise.all(deleteReviewPromises);

      // 2. Delete associated reports
      const reportsQ = query(collection(db, "reports"), where("productId", "==", productToDelete));
      const reportsSnap = await getDocs(reportsQ);
      const deleteReportPromises = reportsSnap.docs.map(d => deleteDoc(d.ref));
      await Promise.all(deleteReportPromises);

      // 2.1 Delete associated event plan if it exists
      const plansQ = query(
        collection(db, "event_plans"),
        where("listingId", "==", productToDelete),
        where("userId", "==", sellerUid)
      );
      const plansSnap = await getDocs(plansQ);
      const deletePlanPromises = plansSnap.docs.map(d => deleteDoc(d.ref));
      await Promise.all(deletePlanPromises);

      // 3. Log product_deleted interaction then delete the product itself
      const deletedId = productToDelete;
      let deletedProdPayload: any = existingProd || null;
      if (!deletedProdPayload) {
        const snapP = await getDoc(doc(db, "products", deletedId)).catch(() => null);
        if (snapP && snapP.exists()) deletedProdPayload = snapP.data();
      }
      void trackUserInteraction({
        action: "product_deleted",
        productId: deletedId,
        productName: prodName || deletedProdPayload?.name || "Product Listing",
        productPrice: Number(deletedProdPayload?.price || 0),
        productImageUrl: deletedProdPayload?.imageUrl || deletedProdPayload?.imageUrls?.[0],
        category: deletedProdPayload?.category,
        sellerId: sellerUid,
        sellerName: currentUser?.displayName || auth.currentUser?.displayName || "Seller",
        user: currentUser,
        notes: "Permanently deleted by seller"
      });
      await deleteDoc(doc(db, "products", deletedId));
      void upsertSellerProductsMirror({ deleteProductIds: [deletedId] });

      // 4. Send automated seller product deletion email confirmation
      const sellerEmail = currentUser?.email || auth.currentUser?.email || "";
      if (sellerEmail) {
        void triggerTemplatedEmail({
          templateId: "seller_product_deleted",
          recipientEmail: sellerEmail,
          recipientUserId: sellerUid,
          recipientRole: "seller",
          variables: {
            seller_name: currentUser?.displayName || auth.currentUser?.displayName || "Seller",
            store_name: currentUser?.businessName || currentUser?.displayName || "Your Store",
            product_name: prodName || "Product Listing",
            deleted_products_count: "1 listing",
            recipient_email: sellerEmail,
            event_timestamp: new Date().toUTCString()
          },
          idempotencyKey: `product_deleted_${deletedId}`
        });
      }
      void notifyProductLifecycleChange({
        productId: deletedId,
        productName: prodName || "Product Listing",
        sellerId: sellerUid,
        sellerEmail,
        sellerName: currentUser?.displayName || auth.currentUser?.displayName || "Seller",
        storeName: currentUser?.businessName || currentUser?.displayName || "Your Store",
        price: Number(deletedProdPayload?.price || 0),
        previousStock: deletedProdPayload?.stock,
        stock: deletedProdPayload?.stock,
        previousIsDeleted: false,
        isDeleted: true,
        eventType: "seller_unavailable"
      });

      setProductToDelete(null);
      setShowPermanentDeleteConfirm(false);
    } catch (error: any) {
      console.error("Permanent delete product error:", error);
      setDeleteError(getFirestoreErrorMessage(error));
      handleFirestoreError(error, OperationType.DELETE, `products/${productToDelete}`);
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleEdit = (product: Product) => {
    setEditingProduct(product);
    setEditInitialStep("details");
    setEditFocusField(null);
    setEditNavTrigger(Date.now());
    setActiveSubTab("add-product");
  };

  const handleGoToRefillStock = (product: Product) => {
    setEditingProduct(product);
    setEditInitialStep("pricing");
    setEditFocusField("stock");
    setEditNavTrigger(Date.now());
    setActiveSubTab("add-product");
  };

  const confirmDeleteDraft = async () => {
    if (!draftToDelete) return;
    setDraftDeleteLoading(true);
    try {
      await deleteDoc(doc(db, "products", draftToDelete));
      void upsertSellerProductsMirror({ deleteProductIds: [draftToDelete] });
      setDraftToDelete(null);
    } catch (error: any) {
      console.error("Error deleting draft:", error);
      handleFirestoreError(error, OperationType.DELETE, `products/${draftToDelete}`);
    } finally {
      setDraftDeleteLoading(false);
    }
  };

  const handleConfirmReceived = async (payoutId: string) => {
    try {
      await updateDoc(doc(db, "payoutRequests", payoutId), {
        confirmedReceived: true,
        receivedAt: new Date().toISOString()
      });
      alert("Payout confirmed as received! Thank you.");
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `payoutRequests/${payoutId}`);
    }
  };

  const clearAllData = async () => {
    const sellerUid = auth.currentUser?.uid || currentUser?.uid;
    if (!sellerUid) return;
    setClearingAllData(true);
    setDeleteError(null);
    try {
      const guard = await checkCanDeleteSellerAccount(sellerUid);
      if (!guard.allowed) {
        setDeleteError(guard.reason || "Cannot delete all products while accepted or in-process orders exist.");
        return;
      }

      if (guard.pendingUnacceptedOrders.length > 0) {
        await cancelUnacceptedPendingOrdersBeforeDelete(
          guard.pendingUnacceptedOrders,
          "Seller deleted all store products prior to accepting the order."
        );
      }

      // Delete products
      const productsQ = query(collection(db, "products"), where("sellerId", "==", sellerUid));
      const productsSnap = await getDocs(productsQ);
      
      // For each product, also delete reviews, reports, and event plans
      for (const productDoc of productsSnap.docs) {
        const reviewsQ = query(collection(db, "reviews"), where("productId", "==", productDoc.id));
        const reviewsSnap = await getDocs(reviewsQ);
        await Promise.all(reviewsSnap.docs.map(d => deleteDoc(d.ref)));

        const reportsQ = query(collection(db, "reports"), where("productId", "==", productDoc.id));
        const reportsSnap = await getDocs(reportsQ);
        await Promise.all(reportsSnap.docs.map(d => deleteDoc(d.ref)));

        const plansQ = query(
          collection(db, "event_plans"),
          where("listingId", "==", productDoc.id),
          where("userId", "==", sellerUid)
        );
        const plansSnap = await getDocs(plansQ);
        await Promise.all(plansSnap.docs.map(d => deleteDoc(d.ref)));
        
        await deleteDoc(productDoc.ref);
      }
      
      // Delete orders
      const ordersQ = query(collection(db, "orders"), where("sellerId", "==", sellerUid));
      const ordersSnap = await getDocs(ordersQ);
      await Promise.all(ordersSnap.docs.map(d => deleteDoc(d.ref)));

      const sellerEmail = currentUser?.email || auth.currentUser?.email || "";
      if (sellerEmail && productsSnap.size > 0) {
        void triggerTemplatedEmail({
          templateId: "seller_product_deleted",
          recipientEmail: sellerEmail,
          recipientUserId: sellerUid,
          recipientRole: "seller",
          variables: {
            seller_name: currentUser?.displayName || auth.currentUser?.displayName || "Seller",
            store_name: currentUser?.businessName || currentUser?.displayName || "Your Store",
            product_name: `All Store Products (${productsSnap.size} listing${productsSnap.size === 1 ? "" : "s"})`,
            deleted_products_count: `${productsSnap.size} listing${productsSnap.size === 1 ? "" : "s"}`,
            recipient_email: sellerEmail,
            event_timestamp: new Date().toUTCString()
          },
          idempotencyKey: `seller_bulk_products_deleted_${sellerUid}_${Date.now()}`
        });
      }
      
      setShowClearAllDataConfirm(false);
      alert("All products and orders deleted successfully.");
    } catch (error: any) {
      setDeleteError(getFirestoreErrorMessage(error));
      handleFirestoreError(error, OperationType.DELETE, "seller_data");
    } finally {
      setClearingAllData(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-indigo-600 dark:text-indigo-500" />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-6 sm:space-y-8 pb-24 overflow-x-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
        <div className="space-y-0.5 sm:space-y-1 min-w-0">
          {currentUser && (
            <p className="font-mono text-[11px] font-bold text-slate-500 dark:text-zinc-400 truncate">
              <span className="text-[#ff6b00] font-black uppercase tracking-wider font-sans">Vendor</span> · {getUserTagCode(currentUser)} · {currentUser.businessName || currentUser.displayName || currentUser.username || "Vendor"}
            </p>
          )}
          <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight leading-tight">Seller Dashboard</h2>
          <p className="text-xs sm:text-sm text-slate-500 font-medium tracking-tight">Manage your shop, products, and earnings</p>
        </div>
      </div>
      
      {/* Slideshow Banner on Overview */}
      {activeSubTab === "overview" && (
        <DashboardSlideshow 
          role="seller"
          onCtaClick={(slideId) => {
            if (slideId === "seller-payouts") {
              setActiveSubTab("payouts");
            } else if (slideId === "seller-analytics") {
              setActiveSubTab("orders");
            } else if (slideId === "seller-couriers") {
              setActiveSubTab("my-products");
            } else {
              setActiveSubTab("add-product");
            }
          }}
        />
      )}

      {/* Sub Navigation / Back to Hub */}
      {activeSubTab !== "overview" ? (
        <button 
          onClick={() => {
            setActiveSubTab("overview");
            setEditingProduct(null);
            if (onClearEditingProduct) {
              onClearEditingProduct();
            }
          }} 
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-black uppercase tracking-wider text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-900/10 outline-none rounded-xl cursor-pointer hover:bg-purple-100 dark:hover:bg-purple-950/40 transition-all mb-4 self-start"
        >
          <ArrowLeft className="w-4 h-4" /> 
          Back to Seller Hub
        </button>
      ) : null}

      <AnimatePresence mode="wait">
        {draftToDelete && (
          <div key="delete-draft-modal-overlay" className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div
              key="delete-draft-modal-content"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 max-w-sm w-full shadow-2xl border border-slate-100 dark:border-slate-800"
            >
              <div className="w-16 h-16 bg-red-50 dark:bg-red-900/20 rounded-2xl flex items-center justify-center text-red-600 dark:text-red-400 mx-auto mb-6">
                <Trash2 className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white text-center mb-2">Delete Draft?</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 text-center mb-8">
                This unfinished draft will be permanently removed from your drafts.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setDraftToDelete(null)}
                  disabled={draftDeleteLoading}
                  className="flex-1 py-4 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-2xl font-bold text-sm hover:bg-slate-100 dark:hover:bg-slate-700 transition-all disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmDeleteDraft}
                  disabled={draftDeleteLoading}
                  className="flex-1 py-4 bg-red-600 text-white rounded-2xl font-bold text-sm hover:bg-red-700 transition-all shadow-lg flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {draftDeleteLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Delete Draft"}
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {productToDelete && !showPermanentDeleteConfirm && (
          <div key="delete-modal-overlay" className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div 
              key="delete-modal-content"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 max-w-sm w-full shadow-2xl border border-slate-100 dark:border-slate-800"
            >
              <div className="w-16 h-16 bg-amber-50 dark:bg-amber-900/20 rounded-2xl flex items-center justify-center text-amber-600 dark:text-amber-500 mx-auto mb-6">
                <Clock className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white text-center mb-2">Move to Trash?</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 text-center mb-8">This product will be moved to the <strong>Trash (History)</strong> tab. You can restore it later if needed.</p>
              
              {deleteError && (
                <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/30 rounded-2xl text-red-600 dark:text-red-400 text-xs font-bold">
                  {deleteError}
                </div>
              )}

              <div className="flex gap-3">
                <button 
                  onClick={() => {
                    setProductToDelete(null);
                    setDeleteError(null);
                  }}
                  disabled={deleteLoading}
                  className="flex-1 py-4 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-2xl font-bold text-sm hover:bg-slate-100 dark:hover:bg-slate-700 transition-all disabled:opacity-50"
                >
                  Cancel
                </button>
                <button 
                  onClick={confirmDelete}
                  disabled={deleteLoading}
                  className="flex-1 py-4 bg-amber-600 text-white rounded-2xl font-bold text-sm hover:bg-amber-700 transition-all shadow-lg shadow-amber-100 dark:shadow-none flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {deleteLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Move to Trash"}
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {activeSubTab === "overview" && (
          <motion.div 
            key="overview"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-8"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-display">Store Overview</h2>
                <p className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">Track your performance and earnings</p>
              </div>
              <div className="grid grid-cols-2 sm:flex items-center gap-2.5 sm:gap-3 w-full sm:w-auto">
                {currentUser?.state !== "Logistics Partner" && (
                  <button 
                    onClick={() => {
                      const event = new CustomEvent('view-seller-store', { detail: currentUser?.uid });
                      window.dispatchEvent(event);
                    }}
                    className="flex items-center justify-center gap-2 px-3 sm:px-6 min-h-[44px] py-2.5 bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded-xl sm:rounded-2xl font-bold text-xs sm:text-sm shadow-sm sm:shadow-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <Store className="w-4 h-4 shrink-0" />
                    <span className="sm:hidden">Storefront</span>
                    <span className="hidden sm:inline">View Storefront</span>
                  </button>
                )}
                <button 
                  onClick={() => setActiveSubTab("payouts")}
                  className={cn(
                    "flex items-center justify-center gap-2 px-3 sm:px-6 min-h-[44px] py-2.5 bg-slate-900 text-white dark:bg-slate-800 rounded-xl sm:rounded-2xl font-bold text-xs sm:text-sm hover:bg-slate-800 transition-all active:scale-[0.98] border border-transparent dark:border-slate-700 cursor-pointer",
                    currentUser?.state === "Logistics Partner" && "col-span-2"
                  )}
                >
                  <Wallet className="w-4 h-4 shrink-0" />
                  <span className="sm:hidden">Payout</span>
                  <span className="hidden sm:inline">Request Payout</span>
                </button>
              </div>
            </div>

            {/* Dynamic Profile Completion Progress Card - Remains until 100% complete */}
            {profileProgress.percentage < 100 && (
              <div className="bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 rounded-2xl sm:rounded-[2rem] p-3.5 sm:p-6 shadow-sm relative overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 mb-3.5 sm:mb-4">
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <div className={cn(
                      "w-11 h-11 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl flex items-center justify-center font-black text-xs sm:text-sm border shadow-xs shrink-0 tabular-nums",
                      profileProgress.badgeTheme.bg,
                      profileProgress.badgeTheme.text,
                      profileProgress.badgeTheme.border
                    )}>
                      {profileProgress.percentage}%
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white leading-tight">Profile Setup Progress</h3>
                        <span className={cn(
                          "px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-black uppercase tracking-wider border",
                          profileProgress.badgeTheme.bg,
                          profileProgress.badgeTheme.text,
                          profileProgress.badgeTheme.border
                        )}>
                          {profileProgress.badgeText}
                        </span>
                      </div>
                      <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        {profileProgress.percentage === 0 
                          ? "Optional — complete anytime to unlock your 'Verified' badge."
                          : "Finish remaining details to display 'Verified' to buyers."}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab("settings")}
                    className="w-full sm:w-auto flex items-center justify-center min-h-[42px] px-4 sm:px-5 py-2.5 bg-[#ff6b00] hover:bg-orange-600 active:scale-[0.98] text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm transition-all cursor-pointer border-none shrink-0"
                  >
                    Finish Profile ({profileProgress.percentage}%)
                  </button>
                </div>

                {/* Animated Progress Bar */}
                <div className="w-full bg-slate-100 dark:bg-zinc-800 h-2.5 sm:h-3 rounded-full overflow-hidden p-0.5 border border-slate-200/60 dark:border-zinc-700/60 mb-3 sm:mb-4">
                  <div 
                    className="h-full rounded-full bg-gradient-to-r from-orange-500 via-amber-500 to-emerald-500 transition-all duration-700"
                    style={{ width: `${Math.max(6, profileProgress.percentage)}%` }}
                  />
                </div>

                {/* Section Checklist Pills */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 sm:gap-2 pt-0.5 text-left">
                  {profileProgress.sections.map((sec) => (
                    <div
                      key={sec.id}
                      className={cn(
                        "px-2.5 py-2 sm:p-2.5 rounded-xl border flex items-center gap-2 transition-all text-xs font-semibold min-w-0",
                        sec.isComplete 
                          ? "bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-900/40 text-emerald-800 dark:text-emerald-300"
                          : "bg-slate-50 dark:bg-zinc-850 border-slate-200/60 dark:border-zinc-800 text-slate-500 dark:text-zinc-400"
                      )}
                    >
                      <div className={cn(
                        "w-4 h-4 rounded-full flex items-center justify-center shrink-0 text-[10px] font-bold",
                        sec.isComplete ? "bg-emerald-600 text-white" : "bg-slate-200 dark:bg-zinc-700 text-slate-500"
                      )}>
                        {sec.isComplete ? "✓" : "○"}
                      </div>
                      <span className="truncate text-[11px]">{sec.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Stats Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
              <StatCard label="Available Balance" value={`₦${stats.availablePayout.toLocaleString()}`} icon={Wallet} trend="Available" color="purple" />
              <StatCard label="Total Net Earnings" value={`₦${stats.netEarnings.toLocaleString()}`} icon={DollarSign} color="indigo" />
              <StatCard label="Pending Orders" value={stats.pendingCount.toString()} icon={Clock} color="amber" />
              <StatCard label="Sales Completed" value={stats.completedCount.toString()} icon={CheckCircle} color="emerald" />
            </div>

            {/* Handcrafted Mobile Quick Links Grid */}
            <div className="space-y-4">
              <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 dark:text-zinc-500 ml-1">Shop Management Shortcuts</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
                 {[
                  { id: "analytics", label: "Sales Analytics", icon: TrendingUp, desc: "Revenue & period trends", color: "from-blue-600 to-indigo-600" },
                  { id: "add-product", label: "List Item", icon: Plus, desc: "Publish new good/service", color: "from-orange-500 to-amber-500" },
                  { id: "one-dollar", label: "One Dollar ($1)", icon: DollarSign, desc: "List items at $1 & below", color: "from-orange-600 to-amber-500" },
                  { id: "my-products", label: "My Products", icon: Package, desc: "Edit & update catalogs", color: "from-purple-500 to-indigo-500" },
                  { id: "drafts", label: stats.draftCount > 0 ? `Drafts (${stats.draftCount})` : "Drafts", icon: FileText, desc: "Finish or delete drafts", color: "from-amber-500 to-orange-600" },
                  { id: "orders", label: "Customer Orders", icon: ShoppingBag, desc: "Track sales & escrow", color: "from-blue-500 to-teal-500" },
                  { id: "payouts", label: "Withdrawals", icon: Wallet, desc: "Request payout of earnings", color: "from-emerald-500 to-green-500" },
                  ...(currentUser?.state !== "Logistics Partner" ? [{ id: "storefront", label: "Storefront View", icon: Store, desc: "See your public catalog", color: "from-pink-500 to-rose-500" }] : []),
                  { id: "history", label: "Trash & Archive", icon: Trash2, desc: "Restore deleted items", color: "from-slate-500 to-zinc-500" },
                  { id: "settings", label: "Edit Profile", icon: UserCircle, desc: "Update shop & pickup info", color: "from-amber-500 to-yellow-500" }
                ].map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={`seller-quick-nav-${item.id}-${idx}`}
                      type="button"
                      onClick={() => {
                        if (item.id === "settings") {
                          // Special dispatch to parent to go to Profile tab
                          const event = new CustomEvent('switch-seller-tab', { detail: 'settings' });
                          window.dispatchEvent(event);
                        } else if (item.id === "storefront") {
                          const event = new CustomEvent('view-seller-store', { detail: currentUser?.uid });
                          window.dispatchEvent(event);
                        } else if (item.id === "drafts") {
                          setProductActiveType("drafts");
                          setActiveSubTab("my-products");
                        } else if (item.id === "add-product") {
                          setEditingProduct(null);
                          setEditInitialStep("details");
                          setEditFocusField(null);
                          setEditNavTrigger(Date.now());
                          setActiveSubTab("add-product");
                        } else {
                          setActiveSubTab(item.id);
                        }
                      }}
                      className="flex flex-row sm:flex-col items-center sm:items-start gap-2.5 sm:gap-0 min-h-[54px] sm:min-h-0 p-3 sm:p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-zinc-800 rounded-2xl sm:rounded-3xl hover:border-indigo-500 dark:hover:border-indigo-500 sm:hover:shadow-lg transition-all text-left cursor-pointer group relative overflow-hidden min-w-0"
                    >
                      <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-gradient-to-br ${item.color} text-white flex items-center justify-center sm:mb-4 shadow-sm sm:shadow-md group-hover:scale-105 transition-transform shrink-0`}>
                        <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-xs font-bold sm:font-black text-slate-900 dark:text-white sm:uppercase sm:tracking-wider leading-tight truncate sm:whitespace-normal block">{item.label}</span>
                        <span className="hidden sm:block text-[11px] font-medium text-slate-400 dark:text-zinc-500 mt-1 leading-snug">{item.desc}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {stats.draftCount > 0 && (
              <div className="bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50 rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="text-left min-w-0">
                    <h4 className="text-sm font-black text-amber-950 dark:text-amber-100">
                      You have {stats.draftCount} unpublished product {stats.draftCount === 1 ? "draft" : "drafts"}
                    </h4>
                    <p className="text-xs text-amber-800 dark:text-amber-300 font-medium">
                      Unfinished listings stay saved privately in Drafts until you finish & publish or delete them.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setProductActiveType("drafts");
                    setActiveSubTab("my-products");
                  }}
                  className="w-full sm:w-auto flex items-center justify-center min-h-[42px] px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm transition-all cursor-pointer shrink-0 border-none"
                >
                  Open Drafts ({stats.draftCount})
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 gap-8">
              {/* Recent Orders Preview */}
              <div>
                <DashboardCard 
                  title="Recent Orders" 
                  count={orders.length}
                  action={
                    <button 
                      onClick={() => setActiveSubTab("orders")}
                      className="text-[11px] font-black text-indigo-650 dark:text-indigo-400 hover:text-indigo-700 hover:underline uppercase tracking-widest cursor-pointer bg-transparent border-none p-0"
                    >
                      View All
                    </button>
                  }
                >
                  <div className="space-y-4">
                    {orders.length === 0 ? (
                      <EmptyState icon={ShoppingBag} message="No orders yet" />
                    ) : (
                      orders.slice(0, 5).map((order, oIdx) => (
                        <OrderRow 
                          key={`recent-${order.id || oIdx}-${oIdx}`} 
                          order={order} 
                          product={products.find((p) => p.id === order.productId)}
                          onUpdate={(id, status) => updateOrderStatus(id, status, order)} 
                          currentTime={currentTime}
                          currentUser={currentUser}
                        />
                      ))
                    )}
                    {orders.length > 5 && (
                      <button 
                        onClick={() => setActiveSubTab("orders")}
                        className="w-full mt-4 h-11 border border-slate-100 dark:border-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-xl text-xs font-bold text-slate-500 dark:text-zinc-400 shadow-sm transition-colors cursor-pointer"
                      >
                        Show More Orders (+{orders.length - 5})
                      </button>
                    )}
                  </div>
                </DashboardCard>
              </div>

              {/* Recent Products Preview */}
              <div>
                {(() => {
                  const nonDeletedListings = products
                    .filter((p) => !p.isDeleted)
                    .sort((a, b) => Number(isDraftProduct(a)) - Number(isDraftProduct(b)));
                  return (
                    <DashboardCard 
                      title="My Listings" 
                      count={nonDeletedListings.length}
                      action={
                        <button 
                          onClick={() => {
                            setProductActiveType("all");
                            setActiveSubTab("my-products");
                          }}
                          className="text-[11px] font-black text-indigo-650 dark:text-indigo-400 hover:text-indigo-700 hover:underline uppercase tracking-widest cursor-pointer bg-transparent border-none p-0"
                        >
                          View All
                        </button>
                      }
                    >
                      <div className="space-y-4">
                        {nonDeletedListings.length === 0 ? (
                          quotaExceeded ? (
                            <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/25 text-center space-y-1">
                              <p className="text-xs font-bold text-red-700 dark:text-red-300">
                                Daily Database Read Quota Exceeded
                              </p>
                              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                Your live listings could not load because Firestore reached its free daily read limit. Resets tomorrow (midnight Pacific) or after upgrading the database tier.
                              </p>
                            </div>
                          ) : (
                            <EmptyState icon={Package} message="No products listed yet" />
                          )
                        ) : (
                          nonDeletedListings.slice(0, 3).map((product, pIdx) => (
                            <ProductRow 
                              key={`recent-prod-${product.id || pIdx}-${pIdx}`} 
                              product={product} 
                              onDelete={deleteProduct} 
                              onDeleteDraft={(id: string) => setDraftToDelete(id)}
                              onEdit={handleEdit} 
                              onShare={(p: Product) => setSharingProduct(p)}
                              onRefillStock={handleGoToRefillStock}
                            />
                          ))
                        )}
                        {nonDeletedListings.length > 3 && (
                          <button 
                            onClick={() => {
                              setProductActiveType("all");
                              setActiveSubTab("my-products");
                            }}
                            className="w-full mt-4 h-11 border border-slate-100 dark:border-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-xl text-xs font-bold text-slate-500 dark:text-zinc-400 shadow-sm transition-colors cursor-pointer"
                          >
                            Show More Listings (+{nonDeletedListings.length - 3})
                          </button>
                        )}
                      </div>
                    </DashboardCard>
                  );
                })()}
              </div>

              {/* Store Alerts & Updates Feed */}
              <div>
                <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-sm h-full flex flex-col">
                  <div className="flex items-center justify-between mb-6 pb-3 border-b border-slate-100 dark:border-slate-800/60">
                    <div>
                      <h4 className="text-lg font-bold text-slate-900 dark:text-white leading-none mb-1.5">Store Alerts</h4>
                      <p className="text-[10px] text-slate-400 font-medium">Real-time status updates</p>
                    </div>
                    {notifications.filter(n => !n.isRead).length > 0 ? (
                      <button 
                        type="button"
                        onClick={(e) => handleMarkAllNotifsRead(e)}
                        className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 hover:underline uppercase tracking-widest cursor-pointer bg-transparent border-none p-0 touch-manipulation"
                      >
                        Clear ({notifications.filter(n => !n.isRead).length})
                      </button>
                    ) : (
                      <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800 px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                        All clear
                      </span>
                    )}
                  </div>

                  <div className="space-y-3 flex-1 overflow-y-auto max-h-[400px] scrollbar-hide pr-0.5">
                    {notifications.length === 0 ? (
                      <div className="py-12 text-center text-slate-400 flex flex-col items-center justify-center h-full">
                        <Bell className="w-8 h-8 mb-3 text-slate-200 dark:text-slate-800" />
                        <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">No recent store alerts</span>
                      </div>
                    ) : (
                      notifications.map((notif, idx) => {
                        const styleMap: any = {
                          order: "bg-blue-50 dark:bg-blue-950/80 border-blue-200 dark:border-blue-700/60 text-blue-700 dark:text-blue-200 font-bold",
                          payout: "bg-emerald-50 dark:bg-emerald-950/80 border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-200 font-bold",
                          welcome: "bg-purple-50 dark:bg-purple-950/80 border-purple-200 dark:border-purple-700/60 text-purple-700 dark:text-purple-200 font-bold",
                          system: "bg-amber-50 dark:bg-amber-950/80 border-amber-200 dark:border-amber-700/60 text-amber-700 dark:text-amber-200 font-bold",
                        };

                        return (
                          <div 
                            key={`seller-notif-${notif.id || idx}-${idx}`} 
                            className={cn(
                              "p-3.5 sm:p-4 rounded-2xl border text-left transition-all relative flex flex-col gap-1.5 min-w-0",
                              notif.isRead 
                                ? "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/60 text-slate-600 dark:text-slate-300" 
                                : "bg-white dark:bg-slate-800 border-indigo-200 dark:border-indigo-500/50 shadow-sm text-slate-900 dark:text-white"
                            )}
                          >
                            {!notif.isRead && (
                              <div className="absolute top-3.5 right-3.5 w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                            )}
                            <div className="flex flex-wrap items-center gap-1.5 pr-3">
                              <span className={cn("text-[8px] font-black uppercase tracking-widest px-2 py-0.5 rounded-md shrink-0 border", styleMap[notif.type] || "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700")}>
                                {notif.type}
                              </span>
                              <span className={cn("text-xs font-black text-slate-900 dark:text-slate-100 leading-tight", notif.isRead && "opacity-80 font-bold")}>
                                {notif.title}
                              </span>
                            </div>
                            <p className="text-[11px] leading-snug font-semibold text-slate-600 dark:text-slate-200 select-none break-words">
                              {notif.message}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-2 pt-1 border-t border-slate-100 dark:border-slate-800/60 z-20">
                              {!notif.isRead && (
                                <button 
                                  type="button"
                                  onClick={(e) => handleMarkNotifRead(notif.id, e)}
                                  className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all touch-manipulation cursor-pointer active:scale-95"
                                >
                                  Mark Read
                                </button>
                              )}
                              <button 
                                type="button"
                                onClick={(e) => handleDeleteNotif(notif.id, e)}
                                className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all touch-manipulation cursor-pointer active:scale-95"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Embedded Sales Analytics Section inside Store Overview */}
            <div className="pt-4">
              <SalesAnalytics orders={orders} products={products} />
            </div>
          </motion.div>
        )}

        {activeSubTab === "analytics" && (
          <motion.div 
            key="analytics"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
          >
            <SalesAnalytics orders={orders} products={products} />
          </motion.div>
        )}

        {activeSubTab === "add-product" && (
          <motion.div 
            key="add-product"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
          >
            <AddProductForm 
              key={editingProduct?.id || "new-listing"}
              onSuccess={() => {
                setDraftSavedBanner(null);
                setProductActiveType("all");
                setActiveSubTab("my-products");
                setEditingProduct(null);
                setEditInitialStep("details");
                setEditFocusField(null);
              }}
              onDraftUpserted={(draftProd: Product) => {
                setProducts((prev) => {
                  const filtered = prev.filter((p) => p.id !== draftProd.id);
                  const next = [draftProd, ...filtered].sort(
                    (a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
                  );
                  const uid = userProfile?.uid || auth.currentUser?.uid;
                  if (uid) setCachedSellerProducts(uid, next);
                  return next;
                });
              }}
              onDraftSaved={() => {
                setProductActiveType("drafts");
                setActiveSubTab("my-products");
                setEditingProduct(null);
                setEditInitialStep("details");
                setEditFocusField(null);
                setDraftSavedBanner("Draft saved! You can finish and publish it anytime from your Drafts tab.");
              }}
              onDraftDiscarded={() => {
                setProductActiveType("drafts");
                setActiveSubTab("my-products");
                setEditingProduct(null);
                setEditInitialStep("details");
                setEditFocusField(null);
              }}
              onEditCreatedProduct={(createdProd: any) => {
                setEditingProduct(createdProd);
                setEditInitialStep("details");
                setEditFocusField(null);
                setEditNavTrigger(Date.now());
                setActiveSubTab("add-product");
              }}
              onShareCreatedProduct={(createdProd: Product) => {
                setSharingProduct(createdProd);
              }}
              currentUser={currentUser} 
              editingProduct={editingProduct}
              initialType={initialProductType}
              initialFormStep={editInitialStep}
              focusField={editFocusField}
              editNavTrigger={editNavTrigger}
            />
          </motion.div>
        )}

        {activeSubTab === "my-products" && (
          <motion.div 
            key="my-products"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-8"
          >
            {draftSavedBanner && (
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs font-bold text-amber-900 dark:text-amber-200">
                  <CheckCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>{draftSavedBanner}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDraftSavedBanner(null)}
                  className="p-1 text-amber-700 hover:text-amber-900 dark:text-amber-300 cursor-pointer"
                  aria-label="Dismiss draft notice"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl w-full sm:w-fit overflow-x-auto scrollbar-none">
                {[
                  { id: "all", label: "All Items", icon: LayoutGrid },
                  { id: "good", label: "Goods", icon: Package },
                  { id: "service", label: "Services", icon: Sparkles },
                  { id: "drafts", label: stats.draftCount > 0 ? `Drafts (${stats.draftCount})` : "Drafts", icon: FileText }
                ].map((tab, idx) => (
                  <button key={`tab-${tab.id}-${idx}`}
                    onClick={() => setProductActiveType(tab.id as any)}
                    className={cn(
                      "flex items-center gap-1.5 sm:gap-2 px-3.5 sm:px-6 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-[10px] font-bold sm:font-black sm:uppercase sm:tracking-widest whitespace-nowrap transition-all shrink-0 cursor-pointer",
                      productActiveType === tab.id 
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm sm:shadow-lg" 
                        : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                    )}
                  >
                    <tab.icon className="w-3.5 h-3.5 shrink-0" />
                    {tab.label}
                  </button>
                ))}
              </div>
              <button 
                onClick={() => {
                  setEditingProduct(null);
                  setEditInitialStep("details");
                  setEditFocusField(null);
                  setEditNavTrigger(Date.now());
                  setActiveSubTab("add-product");
                }}
                className="w-full sm:w-auto min-h-[44px] px-6 py-3 bg-indigo-600 text-white rounded-xl font-bold text-xs uppercase tracking-widest flex items-center justify-center gap-2 shadow-lg shadow-indigo-100 dark:shadow-none shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add New
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {(() => {
                const visibleProducts = products
                  .filter(p => {
                    if (p.isDeleted) return false;
                    const draft = isDraftProduct(p);
                    if (productActiveType === "drafts") return draft;
                    if (productActiveType === "all") return true;
                    if (productActiveType === "good") return p.type === "good" || !p.type;
                    if (productActiveType === "service") return p.type === "service";
                    return true;
                  })
                  .sort((a, b) => Number(isDraftProduct(a)) - Number(isDraftProduct(b)));

                if (visibleProducts.length === 0) {
                  return (
                    <div className="col-span-full py-20 text-center bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-100 dark:border-slate-800 transition-colors px-4">
                      {quotaExceeded && products.length === 0 ? (
                        <div className="max-w-md mx-auto space-y-2">
                          <Package className="w-16 h-16 text-red-300 dark:text-red-800 mx-auto mb-2" />
                          <h3 className="text-xl font-bold text-red-700 dark:text-red-300">Database Read Quota Reached</h3>
                          <p className="text-sm text-slate-600 dark:text-slate-300">
                            Your seller listings are saved in Firestore, but Firebase's free-tier daily read quota is exhausted right now. They will reload automatically after the daily reset (midnight Pacific) or once upgraded in Firebase Console.
                          </p>
                        </div>
                      ) : productActiveType === "drafts" ? (
                        <>
                          <FileText className="w-16 h-16 text-slate-200 dark:text-slate-800 mx-auto mb-4" />
                          <h3 className="text-xl font-bold text-slate-900 dark:text-white">No drafts saved</h3>
                          <p className="text-sm text-slate-500">Unfinished product listings you save or leave before publishing will appear here.</p>
                        </>
                      ) : (
                        <>
                          <Package className="w-16 h-16 text-slate-200 dark:text-slate-800 mx-auto mb-4" />
                          <h3 className="text-xl font-bold text-slate-900 dark:text-white">No items found</h3>
                          <p className="text-sm text-slate-500">
                            {stats.draftCount > 0 && productActiveType !== "drafts"
                              ? `You have ${stats.draftCount} saved draft${stats.draftCount > 1 ? "s" : ""} — open the Drafts tab to publish.`
                              : "Try changing the category or list a new item."}
                          </p>
                        </>
                      )}
                    </div>
                  );
                }

                return visibleProducts.map((product, pIdx) => (
                  <ProductGridItem 
                    key={`grid-${product.id || pIdx}-${pIdx}`} 
                    product={product} 
                    onDelete={deleteProduct}
                    onDeleteDraft={(id: string) => setDraftToDelete(id)}
                    onEdit={handleEdit} 
                    onShare={(p: Product) => setSharingProduct(p)}
                    onRefillStock={handleGoToRefillStock}
                  />
                ));
              })()}
            </div>
          </motion.div>
        )}

        {activeSubTab === "history" && (
          <motion.div 
            key="history"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-6"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">Product Trash</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">Manage your deleted products. You can restore them or delete permanently.</p>
              </div>
            </div>

            {products.filter(p => p.isDeleted && !isDraftProduct(p)).length === 0 ? (
              <div className="py-20 text-center bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-100 dark:border-slate-800 transition-colors">
                <Clock className="w-16 h-16 text-slate-200 dark:text-slate-800 mx-auto mb-4" />
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">Trash is empty</h3>
                <p className="text-sm text-slate-500 mt-1">Deleted products will appear here.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {products.filter(p => p.isDeleted && !isDraftProduct(p)).map((product, pIdx) => (
                  <ProductGridItem 
                    key={`trash-${product.id || pIdx}-${pIdx}`} 
                    product={product} 
                    onDelete={(id: string) => {
                      setDeleteError(null);
                      setProductToDelete(id);
                      setShowPermanentDeleteConfirm(true);
                    }} 
                    onRestore={(id: string) => handleRestoreProduct(id)}
                    isRestoring={restoringProduct === product.id}
                    isDeletedView 
                  />
                ))}
              </div>
            )}
          </motion.div>
        )}

        {activeSubTab === "orders" && (
          <motion.div 
            key="orders"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-xl font-black text-slate-900 dark:text-white tracking-tight">Order Management</h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">Accept purchases, assign campus couriers, and track handover PINs.</p>
              </div>
              {orders.length > 0 && (
                <div className="px-3.5 py-2 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-xl flex items-center gap-2 self-start sm:self-auto">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Showing</span>
                  <span className="text-sm font-black text-slate-900 dark:text-white tabular-nums">{arrangedSellerOrders.length} / {orders.length}</span>
                </div>
              )}
            </div>

            {orders.length > 0 && (
              <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl p-3.5 space-y-3">
                <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={sellerOrderSearch}
                      onChange={(e) => setSellerOrderSearch(e.target.value)}
                      placeholder="Search by order ref (#ABC123), product, buyer, courier, or address..."
                      className="w-full h-11 sm:h-9 pl-9 pr-8 text-xs bg-slate-50 dark:bg-zinc-800/70 border border-slate-200 dark:border-zinc-700 rounded-xl outline-none focus:border-orange-500 focus:bg-white dark:focus:bg-zinc-900 text-slate-800 dark:text-zinc-100 placeholder:text-slate-400"
                    />
                    {sellerOrderSearch && (
                      <button
                        type="button"
                        onClick={() => setSellerOrderSearch("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 p-1 cursor-pointer bg-transparent border-none"
                        aria-label="Clear seller order search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 w-full md:w-auto shrink-0">
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider shrink-0">Sort:</span>
                    <select
                      value={sellerOrderSort}
                      onChange={(e) => setSellerOrderSort(e.target.value as any)}
                      className="flex-1 md:flex-initial min-w-0 h-10 sm:h-9 px-3 text-xs font-bold bg-slate-50 dark:bg-zinc-800/70 border border-slate-200 dark:border-zinc-700 rounded-xl outline-none focus:border-orange-500 text-slate-700 dark:text-zinc-200 cursor-pointer"
                    >
                      <option value="action_first">Action Needed First</option>
                      <option value="newest">Newest Orders First</option>
                      <option value="oldest">Oldest Orders First</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pt-2.5 scrollbar-none border-t border-slate-100 dark:border-zinc-800">
                  {([
                    { id: "all", label: "All Orders", count: sellerOrderCounts.all },
                    { id: "action_needed", label: "Action Needed", count: sellerOrderCounts.actionNeeded },
                    { id: "in_delivery", label: "In Delivery / Transit", count: sellerOrderCounts.inDelivery },
                    { id: "completed", label: "Completed", count: sellerOrderCounts.completed },
                    { id: "cancelled", label: "Cancelled", count: sellerOrderCounts.cancelled },
                  ] as const).map((tab) => {
                    const isSelected = sellerOrderFilter === tab.id;
                    return (
                      <button
                        key={`seller-order-tab-${tab.id}`}
                        type="button"
                        onClick={() => setSellerOrderFilter(tab.id)}
                        className={cn(
                          "min-h-[40px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer border flex items-center gap-1.5 tabular-nums shrink-0",
                          isSelected
                            ? tab.id === "action_needed"
                              ? "bg-amber-600 text-white border-amber-600"
                              : "bg-orange-600 text-white border-orange-600"
                            : "bg-slate-50 dark:bg-zinc-800/70 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800"
                        )}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={cn(
                            "px-1.5 py-0.5 rounded text-[10px] font-black",
                            isSelected
                              ? "bg-white/20 text-white"
                              : tab.id === "action_needed" && tab.count > 0
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                : "bg-slate-200/80 text-slate-700 dark:bg-zinc-700 dark:text-zinc-300"
                          )}
                        >
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {orders.length === 0 ? (
              <div className="py-20 text-center bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-slate-200 dark:border-zinc-800 transition-colors">
                <ShoppingBag className="w-14 h-14 text-slate-300 dark:text-zinc-700 mx-auto mb-3" />
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">No orders yet</h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">Customer orders for your store items will appear here.</p>
              </div>
            ) : arrangedSellerOrders.length === 0 ? (
              <div className="py-12 text-center bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-slate-200 dark:border-zinc-800 space-y-3">
                <p className="text-sm font-bold text-slate-900 dark:text-zinc-100">No orders match your filter</p>
                <button
                  type="button"
                  onClick={() => {
                    setSellerOrderFilter("all");
                    setSellerOrderSearch("");
                  }}
                  className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold cursor-pointer border-none"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              arrangedSellerOrders.map((order, oIdx) => (
                <OrderRow 
                  key={`full-${order.id || oIdx}-${oIdx}`} 
                  order={order} 
                  product={products.find((p) => p.id === order.productId)}
                  onUpdate={(id, status) => updateOrderStatus(id, status, order)} 
                  full 
                  currentTime={currentTime}
                  currentUser={currentUser}
                />
              ))
            )}
          </motion.div>
        )}

        {activeSubTab === "payouts" && (
          <motion.div 
            key="payouts"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">Payout History</h3>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">Track your earnings withdrawals and their status.</p>
              </div>
              <div className="w-full sm:w-auto flex items-center gap-3">
                <button 
                  onClick={handleRequestPayout}
                  disabled={requestingPayout || stats.availablePayout <= 0 || !currentUser?.bankDetails?.accountNumber}
                  className="w-full sm:w-auto min-h-[44px] flex items-center justify-center gap-2 px-5 sm:px-6 py-3 bg-indigo-600 text-white rounded-2xl font-bold text-sm hover:bg-indigo-700 transition-all active:scale-95 disabled:opacity-50 shadow-lg shadow-indigo-200 dark:shadow-none cursor-pointer"
                >
                  {requestingPayout ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Wallet className="w-4 h-4" />
                  )}
                  Request New Payout
                </button>
              </div>
            </div>

            {currentUser?.bankDetails?.accountNumber ? (
              <div className="p-4 bg-emerald-50 dark:bg-emerald-900/10 border border-emerald-100 dark:border-emerald-800/50 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 bg-emerald-100 dark:bg-emerald-800 rounded-xl flex items-center justify-center text-emerald-600 shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-emerald-900 dark:text-emerald-400">Payout Bank Details Saved</p>
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-500 font-medium break-words">{currentUser.bankDetails?.bankName} • {currentUser.bankDetails?.accountNumber} ({currentUser.bankDetails?.accountName})</p>
                  </div>
                </div>
                <div className="text-[10px] font-bold text-emerald-600 uppercase tracking-widest self-start sm:self-center shrink-0">Saved</div>
              </div>
            ) : (
              <div className="p-5 sm:p-6 bg-amber-50 dark:bg-amber-900/10 border border-amber-100 dark:border-amber-800/50 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3 text-center sm:text-left">
                  <div className="w-12 h-12 bg-amber-100 dark:bg-amber-800 rounded-2xl flex items-center justify-center text-amber-600 flex-shrink-0">
                    <AlertCircle className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="font-bold text-amber-900 dark:text-amber-400">No Bank Details Added</p>
                    <p className="text-xs text-amber-600 dark:text-amber-500 font-medium">Add your bank account in Settings to receive payouts.</p>
                  </div>
                </div>
                <button 
                  onClick={() => setActiveSubTab("settings")}
                  className="w-full sm:w-auto min-h-[44px] px-6 py-3 bg-amber-600 text-white rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-amber-700 transition-all shadow-lg shadow-amber-100 dark:shadow-none whitespace-nowrap cursor-pointer"
                >
                  Setup Bank Account
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-6">
               <div className="p-4 sm:p-6 bg-emerald-50 dark:bg-emerald-900/10 rounded-2xl sm:rounded-3xl border border-emerald-100 dark:border-emerald-900/20">
                  <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest mb-1">Total Earned</p>
                  <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white leading-none tabular-nums">₦{stats.netEarnings.toLocaleString()}</p>
               </div>
               <div className="p-4 sm:p-6 bg-blue-50 dark:bg-blue-900/10 rounded-2xl sm:rounded-3xl border border-blue-100 dark:border-blue-900/20">
                  <p className="text-[10px] font-black text-blue-600 uppercase tracking-widest mb-1">Already Withdrawn</p>
                  <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white leading-none tabular-nums">₦{stats.withdrawnAmount.toLocaleString()}</p>
               </div>
               <div className="p-4 sm:p-6 bg-indigo-50 dark:bg-indigo-900/10 rounded-2xl sm:rounded-3xl border border-indigo-100 dark:border-indigo-900/20">
                  <p className="text-[10px] font-black text-indigo-600 uppercase tracking-widest mb-1">Available for Payout</p>
                  <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white leading-none tabular-nums">₦{stats.availablePayout.toLocaleString()}</p>
               </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-[2.5rem] border border-slate-100 dark:border-slate-800 overflow-hidden shadow-sm">
               {/* Mobile Payout History Cards */}
               <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                 {payouts.length === 0 ? (
                   <div className="px-4 py-12 text-center text-sm text-slate-400 font-medium">
                     No payout requests found.
                   </div>
                 ) : (
                   payouts.map((payout, pIdx) => (
                     <div key={`payout-mob-${payout.id}-${pIdx}`} className="p-4 space-y-2.5">
                       <div className="flex items-start justify-between gap-2">
                         <div>
                           <span className="text-sm font-black text-slate-900 dark:text-white tabular-nums block">
                             ₦{payout.amount.toLocaleString()}
                           </span>
                           <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                             {new Date(payout.createdAt).toLocaleDateString()} • {new Date(payout.createdAt).toLocaleTimeString()}
                           </span>
                         </div>
                         <span className={cn(
                           "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-widest leading-none shrink-0",
                           payout.status === "paid" ? "bg-emerald-100 text-emerald-600" :
                           payout.status === "approved" ? "bg-blue-100 text-blue-600" :
                           payout.status === "rejected" ? "bg-red-100 text-red-600" :
                           "bg-amber-100 text-amber-600"
                         )}>
                           {payout.status || "pending"}
                         </span>
                       </div>
                       <p className="text-xs font-bold text-slate-700 dark:text-slate-300 break-words">
                         {payout.bankDetails.bankName} • Account: {payout.bankDetails.accountNumber}
                       </p>
                       {(payout.status !== "rejected" && !payout.confirmedReceived) && (
                         <button 
                           onClick={() => handleConfirmReceived(payout.id)}
                           className="w-full min-h-[42px] px-4 py-2 bg-emerald-600 text-white rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-all shadow-md active:scale-95 cursor-pointer"
                         >
                           Confirm Payout
                         </button>
                       )}
                       {payout.confirmedReceived && (
                         <div className="flex items-center gap-1.5 text-emerald-600 pt-1">
                           <CheckCircle className="w-3.5 h-3.5" />
                           <span className="text-[10px] font-black uppercase tracking-widest">Received</span>
                         </div>
                       )}
                     </div>
                   ))
                 )}
               </div>

               {/* Desktop Payout History Table */}
               <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-slate-50 dark:border-slate-800">
                        <th className="px-8 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest">Date Requested</th>
                        <th className="px-8 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest">Amount</th>
                        <th className="px-8 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest">Bank Details</th>
                        <th className="px-8 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest">Status</th>
                        <th className="px-8 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                      {payouts.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-8 py-20 text-center text-slate-400 font-medium">
                            No payout requests found.
                          </td>
                        </tr>
                      ) : (
                        payouts.map((payout, pIdx) => (
                          <tr key={`payout-${payout.id}-${pIdx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                            <td className="px-8 py-5">
                               <div className="flex flex-col">
                                  <span className="text-sm font-bold text-slate-900 dark:text-white">{new Date(payout.createdAt).toLocaleDateString()}</span>
                                  <span className="text-[10px] text-slate-400">{new Date(payout.createdAt).toLocaleTimeString()}</span>
                               </div>
                            </td>
                            <td className="px-8 py-5">
                               <span className="text-sm font-black text-slate-900 dark:text-white">₦{payout.amount.toLocaleString()}</span>
                            </td>
                            <td className="px-8 py-5">
                               <div className="flex flex-col">
                                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">{payout.bankDetails.bankName}</span>
                                  <span className="text-[10px] text-slate-400 tracking-wider">Account: {payout.bankDetails.accountNumber}</span>
                               </div>
                            </td>
                            <td className="px-8 py-5">
                               <div className={cn(
                                 "inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest leading-none",
                                 payout.status === "paid" ? "bg-emerald-100 text-emerald-600" :
                                 payout.status === "approved" ? "bg-blue-100 text-blue-600" :
                                 payout.status === "rejected" ? "bg-red-100 text-red-600" :
                                 "bg-amber-100 text-amber-600"
                               )}>
                                  {payout.status || "pending"}
                               </div>
                            </td>
                            <td className="px-8 py-5 text-right">
                              {(payout.status !== "rejected" && !payout.confirmedReceived) && (
                                <button 
                                  onClick={() => handleConfirmReceived(payout.id)}
                                  className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-all shadow-md active:scale-95"
                                >
                                  Confirm Payout
                                </button>
                              )}
                              {payout.confirmedReceived && (
                                <div className="flex items-center justify-end gap-1.5 text-emerald-600">
                                   <CheckCircle className="w-3.5 h-3.5" />
                                   <span className="text-[10px] font-black uppercase tracking-widest">Received</span>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
               </div>
            </div>
          </motion.div>
        )}

        {activeSubTab === "one-dollar" && currentUser && (
          <motion.div
            key="seller-one-dollar"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
          >
            <SellerOneDollarPanel
              currentUser={currentUser}
              products={products}
              orders={orders}
              onOpenOrdersTab={() => setActiveSubTab("orders")}
            />
          </motion.div>
        )}

        {activeSubTab === "storefront" && currentUser && (
          <motion.div 
            key="storefront"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
          >
            <StorefrontSettingsTab user={currentUser} />
          </motion.div>
        )}

        {activeSubTab === "settings" && currentUser && (
          <motion.div 
            key="settings"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-8"
          >
            <ProfileSettings user={currentUser} activeRole="seller" />
            
            <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-[2.5rem] border border-red-100 dark:border-red-900/30 p-5 sm:p-8 shadow-sm">
              <h3 className="text-xl font-bold text-red-600 mb-4 flex items-center gap-2">
                <AlertCircle className="w-5 h-5" />
                Danger Zone
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
                Deleting all your data will remove all your listed products and order history. This action is irreversible.
              </p>
              <button 
                onClick={() => {
                  setDeleteError(null);
                  setShowClearAllDataConfirm(true);
                }}
                className="w-full sm:w-auto min-h-[44px] px-6 py-3 bg-red-600 text-white rounded-2xl font-bold text-sm hover:bg-red-700 transition-all shadow-lg shadow-red-100 dark:shadow-none flex items-center justify-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Clear All My Products & Orders
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Offline Customer Receipt Generator Modal */}
      <AnimatePresence>
        {false && (
          <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, y: 30, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 30, scale: 0.95 }}
              className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-6 sm:p-8 max-w-lg w-full shadow-2xl border border-slate-100 dark:border-slate-800 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white">Offline Receipt Generator</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Record on-campus walk-in sales and issue transaction receipts instantly.</p>
                </div>
                <button 
                  type="button" 
                  onClick={() => setShowOfflineReceiptGenerator(false)}
                  className="p-2 bg-slate-50 dark:bg-slate-800 text-slate-400 dark:text-slate-500 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                >
                  <XCircle className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCreateOfflineReceipt} className="space-y-5">
                {/* Customer Info Section */}
                <div className="space-y-3">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-50 dark:border-slate-800 pb-1">Customer Profile (Walk-In)</p>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">Customer Name *</label>
                    <input 
                      type="text"
                      required
                      value={offlineCustomerName}
                      onChange={(e) => setOfflineCustomerName(e.target.value)}
                      placeholder="e.g. Samuel Adekunle"
                      className="w-full h-11 px-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">Customer Phone Number (Optional)</label>
                    <input 
                      type="tel"
                      value={offlineCustomerPhone}
                      onChange={(e) => setOfflineCustomerPhone(e.target.value)}
                      placeholder="e.g. 08123456789"
                      className="w-full h-11 px-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                {/* Purchase Details Section */}
                <div className="space-y-3 pt-2">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-50 dark:border-slate-800 pb-1">Purchase Details</p>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">Product / Service Name *</label>
                    <input 
                      type="text"
                      required
                      value={offlineProductName}
                      onChange={(e) => setOfflineProductName(e.target.value)}
                      placeholder="e.g. MTN 10GB Data Plan, Chicken Pie, Tutoring Draft"
                      className="w-full h-11 px-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">Unit Price (₦) *</label>
                      <input 
                        type="number"
                        required
                        min="0"
                        step="any"
                        value={offlineProductPrice}
                        onChange={(e) => setOfflineProductPrice(e.target.value)}
                        placeholder="e.g. 1500"
                        className="w-full h-11 px-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">Quantity *</label>
                      <input 
                        type="number"
                        required
                        min="1"
                        value={offlineProductQty}
                        onChange={(e) => setOfflineProductQty(e.target.value)}
                        placeholder="e.g. 1"
                        className="w-full h-11 px-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">Target Account / Phone Number (Optional)</label>
                    <input 
                      type="text"
                      value={offlineTargetAccount}
                      onChange={(e) => setOfflineTargetAccount(e.target.value)}
                      placeholder="e.g. Top-up destination number, ID, or handle"
                      className="w-full h-11 px-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                {/* Fulfillment & Payment Settings */}
                <div className="space-y-3 pt-2">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-50 dark:border-slate-800 pb-1">Payment & Fulfillment</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">Payment Method</label>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setOfflinePaymentMethod("pod")}
                          className={`flex-1 h-10 rounded-xl text-xs font-bold transition-all ${
                            offlinePaymentMethod === "pod"
                              ? "bg-indigo-600 text-white shadow-md shadow-indigo-100 dark:shadow-none"
                              : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100"
                          }`}
                        >
                          Cash / Transfer
                        </button>
                        <button
                          type="button"
                          onClick={() => setOfflinePaymentMethod("online")}
                          className={`flex-1 h-10 rounded-xl text-xs font-bold transition-all ${
                            offlinePaymentMethod === "online"
                              ? "bg-indigo-600 text-white shadow-md shadow-indigo-100 dark:shadow-none"
                              : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100"
                          }`}
                        >
                          POS / Card
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">Delivery Arrangement</label>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setOfflineDeliveryType("pickup")}
                          className={`flex-1 h-10 rounded-xl text-xs font-bold transition-all ${
                            offlineDeliveryType === "pickup"
                              ? "bg-indigo-600 text-white shadow-md shadow-indigo-100 dark:shadow-none"
                              : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100"
                          }`}
                        >
                          Picked Up
                        </button>
                        <button
                          type="button"
                          onClick={() => setOfflineDeliveryType("delivery")}
                          className={`flex-1 h-10 rounded-xl text-xs font-bold transition-all ${
                            offlineDeliveryType === "delivery"
                              ? "bg-indigo-600 text-white shadow-md shadow-indigo-100 dark:shadow-none"
                              : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100"
                          }`}
                        >
                          Delivered
                        </button>
                      </div>
                    </div>
                  </div>
                  {offlineDeliveryType === "delivery" && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">Delivery Destination Address</label>
                      <input 
                        type="text"
                        required
                        value={offlineDeliveryAddress}
                        onChange={(e) => setOfflineDeliveryAddress(e.target.value)}
                        placeholder="e.g. Jaja Hall, Room B12"
                        className="w-full h-11 px-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium outline-none focus:border-indigo-500"
                      />
                    </div>
                  )}
                </div>

                <div className="flex gap-3 pt-4 border-t border-slate-50 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowOfflineReceiptGenerator(false)}
                    className="flex-1 py-3.5 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-xl font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-700"
                  >
                    Discard
                  </button>
                  <button
                    type="submit"
                    disabled={offlineSubmitting}
                    className="flex-1 py-3.5 bg-indigo-600 text-white rounded-xl font-bold text-xs hover:bg-indigo-700 transition-all shadow-md shadow-indigo-100 dark:shadow-none flex items-center justify-center gap-2"
                  >
                    {offlineSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Generate Receipt"}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Clear All Data Confirmation Modal */}
      <AnimatePresence>
        {showClearAllDataConfirm && (
          <div key="clear-all-data-overlay" className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div 
              key="clear-all-data-content"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 max-w-sm w-full shadow-2xl border border-slate-100 dark:border-slate-800"
            >
              <div className="w-16 h-16 bg-red-50 dark:bg-red-900/20 rounded-2xl flex items-center justify-center text-red-600 dark:text-red-500 mx-auto mb-6">
                <AlertCircle className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white text-center mb-2">Delete All Data?</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 text-center mb-6">Are you sure you want to delete ALL your products and orders? This action is irreversible.</p>

              {deleteError && (
                <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/30 rounded-2xl text-red-600 dark:text-red-400 text-xs font-bold">
                  {deleteError}
                </div>
              )}
              
              <div className="flex gap-3">
                <button 
                  onClick={() => {
                    setShowClearAllDataConfirm(false);
                    setDeleteError(null);
                  }}
                  disabled={clearingAllData}
                  className="flex-1 py-4 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-2xl font-bold text-sm hover:bg-slate-100 dark:hover:bg-slate-700 transition-all disabled:opacity-50"
                >
                  Cancel
                </button>
                <button 
                  onClick={clearAllData}
                  disabled={clearingAllData}
                  className="flex-1 py-4 bg-red-600 text-white rounded-2xl font-bold text-sm hover:bg-red-700 transition-all shadow-lg shadow-red-100 dark:shadow-red-900/20 flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {clearingAllData ? <Loader2 className="w-4 h-4 animate-spin" /> : "Delete Everything"}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Permanent Delete Confirmation Modal */}
      <AnimatePresence>
        {showPermanentDeleteConfirm && (
          <div key="perm-delete-overlay" className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div 
              key="perm-delete-content"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 max-w-sm w-full shadow-2xl border border-slate-100 dark:border-slate-800"
            >
              <div className="w-16 h-16 bg-red-50 dark:bg-red-900/20 rounded-2xl flex items-center justify-center text-red-600 dark:text-red-500 mx-auto mb-6">
                <Trash2 className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white text-center mb-2">Delete Permanently?</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 text-center mb-4">
                This will irreversibly delete this product and all its reviews. <strong>This action cannot be undone.</strong>
              </p>
              
              {deleteError && (
                <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/30 rounded-2xl text-red-600 dark:text-red-400 text-xs font-bold">
                  {deleteError}
                </div>
              )}

              <div className="flex gap-3">
                <button 
                  onClick={() => {
                    setShowPermanentDeleteConfirm(false);
                    setProductToDelete(null);
                    setDeleteError(null);
                  }}
                  disabled={deleteLoading}
                  className="flex-1 py-4 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-2xl font-bold text-sm hover:bg-slate-100 dark:hover:bg-slate-700 transition-all disabled:opacity-50"
                >
                  Cancel
                </button>
                <button 
                  onClick={confirmPermanentDelete}
                  disabled={deleteLoading}
                  className="flex-1 py-4 bg-red-600 text-white rounded-2xl font-bold text-sm hover:bg-red-700 transition-all shadow-lg shadow-red-100 dark:shadow-red-900/20 flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {deleteLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Delete Forever"}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Complete Profile Popup */}
      <AnimatePresence>
        {showCompleteProfile && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 max-w-md w-full shadow-2xl border border-slate-100 dark:border-slate-800 relative overflow-hidden"
            >
              {/* Decorative Background */}
              <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/5 rounded-full -mr-16 -mt-16" />
              <div className="absolute bottom-0 left-0 w-24 h-24 bg-indigo-500/5 rounded-full -ml-12 -mb-12" />

              <div className="relative z-10">
                <div className="w-20 h-20 bg-brand-gradient rounded-3xl flex items-center justify-center text-white shadow-lg shadow-indigo-200 dark:shadow-indigo-900/20 mx-auto mb-6">
                  <UserCircle className="w-10 h-10" />
                </div>
                
                <h3 className="text-2xl font-black text-slate-900 dark:text-white text-center mb-2 tracking-tight">Complete Your Profile</h3>
                <p className="text-slate-500 dark:text-slate-400 text-center mb-8 font-medium">
                  To start selling on SHOPIVERSITY, we need a few more details like your school and business location.
                </p>
                
                <div className="space-y-3">
                  <button 
                    onClick={() => {
                      setShowCompleteProfile(false);
                      setActiveSubTab("settings");
                    }}
                    className="w-full py-4 bg-brand-gradient text-white rounded-2xl font-bold text-lg shadow-lg shadow-indigo-200 dark:shadow-indigo-900/20 hover:shadow-indigo-300 transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                  >
                    Complete Now
                    <ArrowRight className="w-5 h-5" />
                  </button>
                  <button 
                    onClick={() => setShowCompleteProfile(false)}
                    className="w-full py-4 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-2xl font-bold text-sm hover:bg-slate-100 dark:hover:bg-slate-700 transition-all"
                  >
                    Maybe Later
                  </button>
                </div>

                <div className="mt-6 flex items-center justify-center gap-2 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                  <AlertCircle className="w-3 h-3" />
                  Optional — helps unlock verification badge
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ShareProductModal
        isOpen={!!sharingProduct}
        onClose={() => setSharingProduct(null)}
        product={sharingProduct}
        sellerProfile={currentUser}
        brandColor={currentUser?.storefrontSettings?.primaryColor || "#ff6b00"}
        senderRole="seller"
        onShowMore={(p) => window.dispatchEvent(new CustomEvent('view-product-detail', { detail: p }))}
        onBuyInCart={(p) => window.dispatchEvent(new CustomEvent('buy-product-in-cart', { detail: p }))}
      />

    </div>
  );
}

function StatCard({ label, value, icon: Icon, trend, color }: any) {
  const colors: any = {
    indigo: "bg-purple-50 dark:bg-purple-900/10 text-purple-600 dark:text-purple-400",
    amber: "bg-amber-50 dark:bg-amber-900/10 text-amber-600",
    emerald: "bg-emerald-50 dark:bg-emerald-900/10 text-emerald-600",
    purple: "bg-purple-100/50 dark:bg-purple-950/20 text-purple-600 dark:text-purple-400",
  };

  return (
    <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-6 rounded-2xl sm:rounded-[2rem] border border-slate-200/80 dark:border-slate-800 shadow-sm transition-colors min-w-0">
      <div className="flex items-center justify-between gap-2 mb-2.5 sm:mb-4">
        <div className={cn("w-9 h-9 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl flex items-center justify-center shrink-0", colors[color])}>
          <Icon className="w-4 h-4 sm:w-6 sm:h-6" />
        </div>
        {trend && (
          <span className="hidden sm:inline-flex text-[10px] font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-900/10 px-2 py-1 rounded-lg items-center gap-1 shrink-0">
            <ArrowUpRight className="w-3 h-3" /> {trend}
          </span>
        )}
      </div>
      <p className="text-[10px] sm:text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider sm:tracking-widest mb-0.5 sm:mb-1 truncate">{label}</p>
      <h4 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white truncate tabular-nums leading-tight">{value}</h4>
    </div>
  );
}

function DashboardCard({ title, count, action, children }: any) {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 p-3.5 sm:p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)] dark:shadow-none hover:border-purple-200/50 dark:hover:border-purple-950/25 transition-all">
      <div className="flex items-center justify-between mb-4 sm:mb-6 pb-3 border-b border-slate-100 dark:border-slate-800/60">
        <div className="flex items-baseline gap-2 min-w-0">
          <h4 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-none truncate">{title}</h4>
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            ({count})
          </span>
        </div>
        {action && (
          <div className="shrink-0">
            {action}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

function EmptyState({ icon: Icon, message }: any) {
  return (
    <div className="py-12 text-center">
      <Icon className="w-12 h-12 text-slate-100 dark:text-slate-800 mx-auto mb-4" />
      <p className="text-sm font-medium text-slate-400 dark:text-slate-500">{message}</p>
    </div>
  );
}

function OrderRow({ order, product, onUpdate, full, currentTime, currentUser }: any) {
  const [showProofUpload, setShowProofUpload] = React.useState(false);
  const [proofUrl, setProofUrl] = React.useState("");
  const [uploadingProof, setUploadingProof] = React.useState(false);
  const [showReceipt, setShowReceipt] = React.useState(false);
  // Logistics Dispatch States (Campus local + Outsource options)
  const [deliveryTab, setDeliveryTab] = React.useState<"registered" | "outsource">("registered");
  const [outsourceCourierName, setOutsourceCourierName] = React.useState("");
  const [outsourceRiderName, setOutsourceRiderName] = React.useState("");
  const [outsourceRiderPhone, setOutsourceRiderPhone] = React.useState("");
  const [outsourceDeliveryFee, setOutsourceDeliveryFee] = React.useState(1000);
  const [outsourceNotes, setOutsourceNotes] = React.useState("");
  const [isOutsourcing, setIsOutsourcing] = React.useState(false);

  // States for in-app tracking modal
  const [trackingRiderOrder, setTrackingRiderOrder] = React.useState<any | null>(null);
  const [trackingProgress, setTrackingProgress] = React.useState(20);

  // Service Delivery Modal States
  const [showServiceDeliveryModal, setShowServiceDeliveryModal] = React.useState(false);
  const [workNotes, setWorkNotes] = React.useState("");
  const [workFileUrl, setWorkFileUrl] = React.useState("");
  const [submittingDelivery, setSubmittingDelivery] = React.useState(false);

  // Campus Local Logistics States
  const [showCampusLogisticsModal, setShowCampusLogisticsModal] = React.useState(false);
  const resolvedDeliveryTime = order.deliveryTime ?? product?.deliveryTime;
  const resolvedDeliveryTimeUnit = order.deliveryTimeUnit ?? product?.deliveryTimeUnit;
  const listingDeliverySchedule = React.useMemo(() => {
    if (resolvedDeliveryTime !== undefined && resolvedDeliveryTime !== null && Number(resolvedDeliveryTime) > 0) {
      return formatSellerDeliverySchedule(
        {
          deliveryTime: resolvedDeliveryTime,
          deliveryTimeUnit: resolvedDeliveryTimeUnit || "days",
          createdAt: order.createdAt,
        },
        "Within 1 Day (Set by Seller)"
      );
    }
    return formatSellerDeliverySchedule(order, "Within 1 Day (Set by Seller)");
  }, [resolvedDeliveryTime, resolvedDeliveryTimeUnit, order]);
  const [logisticsPartners, setLogisticsPartners] = React.useState<any[]>([]);
  const [loadingLogistics, setLoadingLogistics] = React.useState(false);
  const [isHiring, setIsHiring] = React.useState(false);
  const [logisticsModalError, setLogisticsModalError] = React.useState<string | null>(null);
  const [courierActionFeedback, setCourierActionFeedback] = React.useState<string | null>(null);
  const [reportNonCollectionDefault, setReportNonCollectionDefault] = React.useState(false);
  const [nonCollectionReason, setNonCollectionReason] = React.useState("");
  const [showNonDeliveryBox, setShowNonDeliveryBox] = React.useState(false);
  const [nonDeliveryReason, setNonDeliveryReason] = React.useState("");
  const [reportingNonDelivery, setReportingNonDelivery] = React.useState(false);

  // Fetch campus logistics partners
  const fetchCampusLogisticsPartners = async () => {
    setLoadingLogistics(true);
    try {
      const qSnap = await getDocs(query(collection(db, "logistics_companies"), limit(100)));
      const partners: any[] = [];
      qSnap.forEach((doc) => {
        partners.push({ ...doc.data(), id: doc.id });
      });
      // Deduplicate and filter out deleted/orphaned logistics accounts
      const deduped = await filterActiveLogisticsCompanies(partners);
      const campusFilter = (order.pickupSchool || currentUser?.campus || "").trim();
      const campusFilterLower = campusFilter.toLowerCase();
      const annotated = deduped.map((p) => {
        const depositVerified = isLogisticsDepositPaid(p);
        const evalCampuses = campusFilter
          ? [campusFilter]
          : Array.isArray(p.coveredCampuses)
            ? p.coveredCampuses
            : [];
        const regionalCompliance =
          Number(p.baseDeliveryPrice) > 0 && evalCampuses.length > 0
            ? evaluateRegionalFeeCompliance(
                Number(p.baseDeliveryPrice),
                evalCampuses,
                deduped,
                p.id || p.userId
              )
            : { valid: true, violations: [] };
        return {
          ...p,
          _depositVerified: depositVerified,
          _regionalCompliance: regionalCompliance,
        };
      });
      // Keep campus-covering partners prioritized, and keep incomplete profiles visible with clear status badges
      const filtered = annotated.filter((p) => {
        if (!campusFilterLower) return true;
        if (!isLogisticsCompanyProfileComplete(p)) return true;
        return Array.isArray(p.coveredCampuses) && p.coveredCampuses.some((c: string) => c.trim().toLowerCase() === campusFilterLower);
      });
      setLogisticsPartners(filtered.length > 0 ? filtered : annotated);
    } catch (err) {
      console.error("Error fetching logistics partners:", err);
    } finally {
      setLoadingLogistics(false);
    }
  };

  const handleHireLocalLogistics = async (partner: any) => {
    setLogisticsModalError(null);
    if (!auth.currentUser) {
      setLogisticsModalError("Your session has expired. Please sign in again to assign a courier.");
      return;
    }
    if (order.status === "pending" || order.status === "Pending Seller Acceptance") {
      setLogisticsModalError("You cannot dispatch this order to a registered logistics partner until you accept the order first.");
      return;
    }
    if (!isLogisticsDepositPaid(partner)) {
      setLogisticsModalError(`This courier has not paid the mandatory ₦${LOGISTICS_REQUIRED_DEPOSIT_NGN.toLocaleString()} Shopiversity security deposit yet.`);
      return;
    }
    if (partner._regionalCompliance && !partner._regionalCompliance.valid) {
      const firstV = partner._regionalCompliance.violations[0];
      setLogisticsModalError(
        firstV
          ? `Cannot hire ${partner.companyName}: their delivery fee exceeds peer pricing in ${firstV.campus} by more than ₦500 (max ₦${firstV.maxAllowedFee.toLocaleString()}).`
          : "This courier exceeds the regional ₦500 delivery fee variance cap."
      );
      return;
    }
    const logisticsPrice = Number(partner.baseDeliveryPrice) || 0;
    if (logisticsPrice <= 0) {
      setLogisticsModalError("This logistics partner has not configured their delivery fee yet. Please choose another partner.");
      return;
    }
    setIsHiring(true);
    try {
      const nowIso = new Date().toISOString();
      const logisticsTimeline = listingDeliverySchedule.slice(0, 200);
      const pickupAddr = (
        formatProductPickupAddress(order, currentUser) ||
        order.sellerAddress ||
        currentUser?.deliveryAddress ||
        currentUser?.location ||
        "Campus Retail Hub"
      )
        .toString()
        .trim()
        .slice(0, 1000) || "Campus Retail Hub";
      const cleanBuyerPhone = String(sanitizeContactPhone(order.buyerPhone) || "").trim().slice(0, 60);
      const cleanBuyerAddress = String(order.deliveryAddress || "Campus Deliveries").trim().slice(0, 1000) || "Campus Deliveries";
      const partnerCompanyName = String(partner.companyName || "Campus Logistics").trim().slice(0, 200) || "Campus Logistics";
      const partnerId = String(partner.id || partner.userId || "").trim();
      const partnerNotificationUid = String(partner.userId || partner.id || "").trim();
      const partnerPhone = String(partner.phoneNumber || "").trim().slice(0, 60);
      const partnerEmail = String(partner.email || partner.companyEmail || partner.contactEmail || "").trim().slice(0, 320);

      // Calculate item subtotal and combined pricing safely (with Paystack fee + 2.5% Shopiversity delivery cut)
      const existingTotal = Number(order.totalPrice);
      const existingFee = Number(order.deliveryFee || 0);
      const existingPaystackFee = Number(order.paystackFee || 0);
      const fallbackSubtotal = Number.isFinite(existingTotal)
        ? Math.max(0, existingTotal - (Number.isFinite(existingFee) ? existingFee : 0) - (Number.isFinite(existingPaystackFee) ? existingPaystackFee : 0))
        : 0;
      const itemSubtotal =
        order.itemSubtotal !== undefined && order.itemSubtotal !== null && Number.isFinite(Number(order.itemSubtotal))
          ? Math.max(0, Number(order.itemSubtotal))
          : fallbackSubtotal;
      const needsBuyerOnlinePayment = order.paymentMethod === "online" && order.paymentStatus !== "paid";
      const pricing = calculateCombinedOrderPricing({
        itemSubtotal,
        deliveryFee: logisticsPrice,
        includePaystackFee: needsBuyerOnlinePayment,
        sellerCommissionRate: order.type === "service" ? 0.06 : 0.05,
      });

      const previousLogisticsId = String(order.logisticsId || "").trim();
      const previousLogisticsName = String(order.logisticsName || "").trim();
      const isChangingCourier = Boolean(previousLogisticsId && previousLogisticsId !== partnerId);
      const alreadyHandedOver = Boolean(order.productHandedOver || order.sellerHandoverVerified || order.pickedUpAt || order.handedOverBySellerAt);
      const applyingNonCollectionPenalty = Boolean(
        isChangingCourier &&
        reportNonCollectionDefault &&
        previousLogisticsId !== "outsourced" &&
        !alreadyHandedOver
      );

      let reassignAuditFields: Record<string, any> = {};
      let effectiveBuyerDeliveryFee = logisticsPrice;

      if (applyingNonCollectionPenalty) {
        const fee1 = Math.max(0, Number(order.deliveryFee || order.logisticsDeliveryPrice || 0) || 0);
        const prevSnap = await getDoc(doc(db, "logistics_companies", previousLogisticsId)).catch(() => null);
        const prevData: Record<string, any> = prevSnap && prevSnap.exists() ? (prevSnap.data() as any) : {};
        const balBefore = getLogisticsDepositBalance(prevData);
        const reassignCalc = calculateNonCollectionReassignment({
          originalDeliveryFee: fee1,
          newDeliveryFee: logisticsPrice,
          currentDepositBalance: balBefore,
          buyerAlreadyPaid: order.paymentStatus === "paid"
        });
        const nextStrikeCount = Number(prevData.defaultStrikeCount || 0) + 1;
        const strikeOutcome = getLogisticsStrikeOutcome(nextStrikeCount);
        const courierPatch: Record<string, any> = {
          depositBalance: reassignCalc.remainingDepositBalance,
          depositRefundable: false,
          defaultStrikeCount: nextStrikeCount,
          defaultStatus: strikeOutcome === "warning" ? "warned" : strikeOutcome,
          updatedAt: nowIso
        };
        if (strikeOutcome === "suspended") {
          courierPatch.isSuspended = true;
          courierPatch.isActive = false;
          courierPatch.suspendedAt = nowIso;
          courierPatch.suspensionReason = "2nd logistics default: failure to collect order from seller";
        } else if (strikeOutcome === "banned") {
          courierPatch.isSuspended = true;
          courierPatch.isBanned = true;
          courierPatch.banType = "permanent";
          courierPatch.isActive = false;
          courierPatch.bannedAt = nowIso;
          courierPatch.banReason = "3rd logistics default without restitution";
        }
        await setDoc(doc(db, "logistics_companies", previousLogisticsId), courierPatch, { merge: true }).catch(() => {});
        await updateDoc(doc(db, "users", previousLogisticsId), {
          depositBalance: reassignCalc.remainingDepositBalance,
          defaultStrikeCount: nextStrikeCount,
          ...(strikeOutcome === "suspended" ? { isSuspended: true, suspensionReason: courierPatch.suspensionReason } : {}),
          ...(strikeOutcome === "banned" ? { isSuspended: true, banType: "permanent", bannedAt: nowIso } : {}),
          updatedAt: nowIso
        }).catch(() => {});

        const defaultDocId = `LOG_DEF_${Date.now()}_${order.id.slice(-6)}`;
        const defaultReason = nonCollectionReason.trim() || `Courier (${previousLogisticsName || previousLogisticsId}) did not collect package from seller; reassigned to ${partnerCompanyName}.`;
        await setDoc(doc(db, "logistics_defaults", defaultDocId), {
          id: defaultDocId,
          orderId: order.id,
          logisticsId: previousLogisticsId,
          logisticsName: previousLogisticsName || String(prevData.companyName || "Logistics Partner"),
          logisticsEmail: String(prevData.email || order.logisticsEmail || ""),
          sellerId: String(order.sellerId || auth.currentUser.uid),
          sellerName: String(order.sellerName || currentUser?.displayName || "Seller"),
          buyerId: String(order.buyerId || ""),
          buyerName: String(order.buyerName || "Buyer"),
          productName: String(order.productName || "Product"),
          defaultType: "non_collection_from_seller",
          reportedByRole: "seller",
          reportedById: auth.currentUser.uid,
          status: "penalized",
          penaltyAmount: reassignCalc.penaltyDeducted,
          depositBalanceBefore: balBefore,
          depositBalanceAfter: reassignCalc.remainingDepositBalance,
          strikeNumber: nextStrikeCount,
          accountActionTaken: strikeOutcome,
          originalDeliveryFee: fee1,
          newDeliveryFee: logisticsPrice,
          coveredFromPenalty: reassignCalc.coveredFromPenalty,
          lowerFeeSurplusRetained: reassignCalc.lowerFeeSurplusRetained,
          platformNetFromPenalty: reassignCalc.platformNetFromPenalty,
          reason: defaultReason,
          appealStatus: "none",
          createdAt: nowIso,
          updatedAt: nowIso
        }).catch(() => {});

        void fetch("/api/logistics/report-default", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            defaultId: defaultDocId,
            orderId: order.id,
            logisticsId: previousLogisticsId,
            logisticsName: previousLogisticsName || String(prevData.companyName || "Logistics Partner"),
            logisticsEmail: String(prevData.email || order.logisticsEmail || ""),
            sellerId: String(order.sellerId || auth.currentUser.uid),
            sellerName: String(order.sellerName || currentUser?.displayName || "Seller"),
            buyerId: String(order.buyerId || ""),
            buyerName: String(order.buyerName || "Buyer"),
            productName: String(order.productName || "Product"),
            defaultType: "non_collection_from_seller",
            strikeNumber: nextStrikeCount,
            accountActionTaken: strikeOutcome,
            penaltyAmount: reassignCalc.penaltyDeducted,
            depositBalanceAfter: reassignCalc.remainingDepositBalance,
            originalDeliveryFee: fee1,
            newDeliveryFee: logisticsPrice,
            coveredFromPenalty: reassignCalc.coveredFromPenalty,
            lowerFeeSurplusRetained: reassignCalc.lowerFeeSurplusRetained,
            platformNetFromPenalty: reassignCalc.platformNetFromPenalty,
            reason: defaultReason
          })
        }).catch(() => {});

        effectiveBuyerDeliveryFee = reassignCalc.effectiveBuyerDeliveryFee;
        reassignAuditFields = {
          nonCollectionPenaltyApplied: true,
          previousLogisticsId,
          previousLogisticsName: previousLogisticsName || "Previous Courier",
          previousDeliveryFee: fee1,
          penaltyDeductedAmount: reassignCalc.penaltyDeducted,
          penaltyCoveredDeliveryDiff: reassignCalc.coveredFromPenalty,
          lowerDeliverySurplusRetained: reassignCalc.lowerFeeSurplusRetained,
          platformNetRetainedFromPenalty: reassignCalc.platformNetFromPenalty
        };
      }

      const buyerPricing = calculateCombinedOrderPricing({
        itemSubtotal,
        deliveryFee: effectiveBuyerDeliveryFee,
        includePaystackFee: needsBuyerOnlinePayment,
        sellerCommissionRate: order.type === "service" ? 0.06 : 0.05
      });

      // 1. Update authoritative order record first (online payment stays locked in logistics_pending until courier accepts)
      try {
        await updateDoc(doc(db, "orders", order.id), {
          deliveryType: "delivery",
          status: needsBuyerOnlinePayment ? "logistics_pending" : "accepted",
          awaitingLogisticsBeforePayment: needsBuyerOnlinePayment,
          logisticsOfferStatus: "pending",
          deliveryStatus: null,
          logisticsStatus: null,
          logisticsAcceptedAt: null,
          logisticsId: partnerId,
          logisticsName: partnerCompanyName,
          ...(partnerEmail ? { logisticsEmail: partnerEmail } : {}),
          logisticsPhone: partnerPhone,
          sellerAddress: pickupAddr,
          pickupAddress: pickupAddr,
          logisticsDeliveryPrice: logisticsPrice,
          deliveryFee: effectiveBuyerDeliveryFee,
          deliveryPrice: effectiveBuyerDeliveryFee,
          deliveryCommissionRate: pricing.deliveryCommissionRate,
          deliveryCommissionAmount: pricing.deliveryCommissionAmount,
          courierNetEarnings: pricing.courierNetEarnings,
          paystackFee: needsBuyerOnlinePayment ? buyerPricing.paystackFee : Number(order.paystackFee || 0),
          itemSubtotal: pricing.itemSubtotal,
          commissionAmount: Number(order.commissionAmount) > 0 ? Number(order.commissionAmount) : pricing.sellerCommissionAmount,
          sellerEarnings: Number(order.sellerEarnings) > 0 ? Number(order.sellerEarnings) : pricing.sellerEarnings,
          totalPrice: order.paymentStatus === "paid"
            ? Number(order.totalPrice || buyerPricing.totalPayable)
            : (needsBuyerOnlinePayment ? buyerPricing.totalPayable : pricing.itemSubtotal + effectiveBuyerDeliveryFee),
          ...(resolvedDeliveryTime !== undefined && resolvedDeliveryTime !== null ? { deliveryTime: Number(resolvedDeliveryTime) } : {}),
          ...(resolvedDeliveryTimeUnit ? { deliveryTimeUnit: resolvedDeliveryTimeUnit } : {}),
          logisticsEstimatedDeliveryTimeline: logisticsTimeline,
          logisticsTimeline: logisticsTimeline,
          kwikRiderId: `CAMPUS-${partnerCompanyName.toUpperCase().replace(/\s+/g, "-")}`,
          kwikTrackingUrl: "local_logistics",
          deliveredWorkNotes: `Requested Campus Logistics: ${partnerCompanyName} (${partnerPhone || "No phone"}) - Delivery Day (Set by Seller): ${logisticsTimeline} (Delivery Fee: ₦${logisticsPrice.toLocaleString()})`,
          ...reassignAuditFields,
          updatedAt: nowIso
        });
      } catch (orderErr) {
        handleFirestoreError(orderErr, OperationType.UPDATE, `orders/${order.id}`);
      }

      const existingDeliveryPin = order.deliveryPinSent ? (order.deliveryPin || order.deliveryOtp) : undefined;
      const existingSellerPin = order.sellerHandoverPin || order.sellerHandoverOtp;

      const deliveryPayload: Record<string, any> = {
        orderId: order.id,
        productName: String(order.productName || "Product"),
        productImageUrl: String(order.productImageUrl || ""),
        quantity: Number(order.quantity) > 0 ? Number(order.quantity) : 1,
        buyerId: String(order.buyerId || ""),
        buyerName: String(order.buyerName || "Buyer"),
        buyerPhone: cleanBuyerPhone,
        buyerAddress: cleanBuyerAddress,
        sellerId: String(order.sellerId || auth.currentUser.uid),
        sellerName: String(order.sellerName || currentUser?.displayName || "Shopiversity Merchant"),
        sellerAddress: pickupAddr,
        pickupAddress: pickupAddr,
        campus: String(order.pickupSchool || currentUser?.campus || "General"),
        status: "pending",
        logisticsId: partnerId,
        logisticsName: partnerCompanyName,
        ...(partnerEmail ? { logisticsEmail: partnerEmail } : {}),
        logisticsPhone: partnerPhone,
        deliveryPrice: logisticsPrice,
        deliveryCommissionRate: pricing.deliveryCommissionRate,
        deliveryCommissionAmount: pricing.deliveryCommissionAmount,
        courierNetEarnings: pricing.courierNetEarnings,
        estimatedDeliveryTimeline: logisticsTimeline,
        ...(resolvedDeliveryTime !== undefined && resolvedDeliveryTime !== null ? { deliveryTime: Number(resolvedDeliveryTime) } : {}),
        ...(resolvedDeliveryTimeUnit ? { deliveryTimeUnit: resolvedDeliveryTimeUnit } : {}),
        ...(existingDeliveryPin ? { deliveryOtp: String(existingDeliveryPin), deliveryPin: String(existingDeliveryPin), deliveryPinSent: true } : {}),
        ...(existingSellerPin ? { sellerHandoverPin: String(existingSellerPin), sellerHandoverOtp: String(existingSellerPin) } : {}),
        createdAt: nowIso,
        updatedAt: nowIso
      };

      // 2. Upsert local logistics job record cleanly
      try {
        await setDoc(doc(db, "logistics_deliveries", `DLV_${order.id}`), deliveryPayload, { merge: true });
      } catch (dlvErr) {
        handleFirestoreError(dlvErr, OperationType.WRITE, `logistics_deliveries/DLV_${order.id}`);
      }

      // 3. Notify previous courier if reassigned, plus the newly chosen logistics company and buyer
      if (isChangingCourier && previousLogisticsId !== "outsourced") {
        try {
          await addDoc(collection(db, "notifications"), {
            userId: previousLogisticsId,
            title: "Dispatch Request Reassigned",
            message: `Seller ${currentUser?.displayName || "Shopiversity Merchant"} reassigned delivery for ${order.productName} to another courier service.`,
            type: "logistics",
            isRead: false,
            createdAt: nowIso
          });
        } catch (prevNotifErr) {
          console.warn("Previous courier reassignment notification notice:", prevNotifErr);
        }
      }

      if (partnerNotificationUid) {
        try {
          await addDoc(collection(db, "notifications"), {
            userId: partnerNotificationUid,
            title: "New Dispatch Booking request!",
            message: `Seller ${currentUser?.displayName || "Shopiversity Merchant"} booked you to deliver ${order.productName} (x${order.quantity}) to ${order.buyerName} on ${order.pickupSchool || currentUser?.campus || "Campus"}. Delivery Day (Set by Seller): ${logisticsTimeline}.`,
            type: "logistics",
            isRead: false,
            createdAt: nowIso
          });
        } catch (notifErr) {
          console.warn("Courier notification could not be saved:", notifErr);
        }
      }

      if (order.buyerId) {
        try {
          await addDoc(collection(db, "notifications"), {
            userId: order.buyerId,
            title: "Campus Courier Booked 🚚",
            message: `Seller accepted your order and booked ${partnerCompanyName} for delivery (Delivery Fee: ₦${logisticsPrice.toLocaleString()}). Delivery Day (Set by Seller): ${logisticsTimeline}.`,
            type: "order",
            isRead: false,
            createdAt: nowIso
          });
        } catch (buyerNotifErr) {
          console.warn("Buyer notification could not be saved:", buyerNotifErr);
        }
      }

      // Brevo Emails to Logistics Company, Buyer, and Seller
      void notifyLogisticsBooked({
        orderId: order.id,
        order: {
          ...order,
          deliveryType: "delivery",
          sellerAddress: pickupAddr,
          pickupAddress: pickupAddr,
          logisticsEmail: partnerEmail || order.logisticsEmail,
          logisticsEstimatedDeliveryTimeline: logisticsTimeline
        },
        partner: {
          id: partnerId,
          companyName: partnerCompanyName,
          email: partnerEmail || undefined,
          phoneNumber: partnerPhone
        },
        logisticsPrice,
        timeline: logisticsTimeline,
        sellerName: currentUser?.displayName || order.sellerName
      });

      setReportNonCollectionDefault(false);
      setNonCollectionReason("");
      setCourierActionFeedback(
        isChangingCourier
          ? `Switched courier from ${previousLogisticsName || "previous courier"} to ${partnerCompanyName}. Order is now awaiting delivery service.`
          : `Hired ${partnerCompanyName}. Status updated to awaiting delivery service.`
      );
      setTimeout(() => setCourierActionFeedback(null), 6500);
      setShowCampusLogisticsModal(false);
    } catch (err: any) {
      console.error("Failed to assign local logistics:", err);
      setLogisticsModalError(`Failed to assign local logistics: ${getFirestoreErrorMessage(err)}`);
    } finally {
      setIsHiring(false);
    }
  };

  const handleReportNonDelivery = async () => {
    if (!auth.currentUser || !order.logisticsId || order.logisticsId === "outsourced") return;
    setReportingNonDelivery(true);
    try {
      const nowIso = new Date().toISOString();
      const defaultDocId = `LOG_ND_${Date.now()}_${order.id.slice(-6)}`;
      const itemSubtotal = Number(
        order.itemSubtotal ?? Math.max(0, Number(order.totalPrice || 0) - Number(order.deliveryFee || 0) - Number(order.paystackFee || 0))
      );
      const reason = nonDeliveryReason.trim() || `Seller reported ${order.logisticsName || "courier"} collected item but failed to deliver to buyer.`;
      await setDoc(doc(db, "logistics_defaults", defaultDocId), {
        id: defaultDocId,
        orderId: order.id,
        logisticsId: String(order.logisticsId),
        logisticsName: String(order.logisticsName || "Logistics Partner"),
        logisticsEmail: String(order.logisticsEmail || ""),
        sellerId: String(order.sellerId || auth.currentUser.uid),
        sellerName: String(order.sellerName || currentUser?.displayName || "Seller"),
        buyerId: String(order.buyerId || ""),
        buyerName: String(order.buyerName || "Buyer"),
        productName: String(order.productName || "Product"),
        defaultType: "non_delivery_to_buyer",
        reportedByRole: "seller",
        reportedById: auth.currentUser.uid,
        status: "pending_review",
        penaltyAmount: LOGISTICS_REQUIRED_DEPOSIT_NGN,
        depositBalanceBefore: LOGISTICS_REQUIRED_DEPOSIT_NGN,
        depositBalanceAfter: LOGISTICS_REQUIRED_DEPOSIT_NGN,
        strikeNumber: 0,
        accountActionTaken: "pending",
        productPrice: itemSubtotal,
        sellerCompensationStatus: "pending_5_working_days",
        reason,
        appealStatus: "none",
        createdAt: nowIso,
        updatedAt: nowIso
      });
      await updateDoc(doc(db, "orders", order.id), {
        nonDeliveryReportedAt: nowIso,
        updatedAt: nowIso
      });
      void fetch("/api/logistics/report-default", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultId: defaultDocId,
          orderId: order.id,
          logisticsId: String(order.logisticsId),
          logisticsName: String(order.logisticsName || "Logistics Partner"),
          logisticsEmail: String(order.logisticsEmail || ""),
          sellerId: String(order.sellerId || auth.currentUser.uid),
          sellerName: String(order.sellerName || currentUser?.displayName || "Seller"),
          buyerId: String(order.buyerId || ""),
          buyerName: String(order.buyerName || "Buyer"),
          productName: String(order.productName || "Product"),
          defaultType: "non_delivery_to_buyer",
          pendingReviewOnly: true,
          productPrice: itemSubtotal,
          reason
        })
      }).catch(() => {});
      setShowNonDeliveryBox(false);
      setNonDeliveryReason("");
      setCourierActionFeedback("Non-delivery escalation submitted to Shopiversity Admin for ₦5,000 deposit forfeiture & 5-working-day full seller compensation.");
      setTimeout(() => setCourierActionFeedback(null), 7000);
    } catch (err: any) {
      setCourierActionFeedback(`Could not submit non-delivery report: ${getFirestoreErrorMessage(err)}`);
    } finally {
      setReportingNonDelivery(false);
    }
  };

  React.useEffect(() => {
    if (showCampusLogisticsModal) {
      setLogisticsModalError(null);
      fetchCampusLogisticsPartners();
    }
  }, [showCampusLogisticsModal]);

  // Update animated GPS tracking progress of dispatch rider for seller
  React.useEffect(() => {
    if (!trackingRiderOrder) return;
    const interval = setInterval(() => {
      setTrackingProgress((prev) => {
        if (prev >= 100) return 100;
        const r = Math.floor(Math.random() * 3) + 1;
        return Math.min(prev + r, 100);
      });
    }, 1500);
    return () => clearInterval(interval);
  }, [trackingRiderOrder]);

  const getEffectiveStatus = (order: any) => {
    const s = (order.status || "") as string;
    if (s === "cancelled") return "cancelled";
    if (s === "completed") return "completed";
    if (s === "payment_required" || s === "Payment Required") return "payment_required";
    if (s === "awaiting_payment") return "awaiting_payment";

    const isDeclinedLogistics = order.logisticsOfferStatus === "declined" || s === "declined_by_logistics";
    const hasAssignedCourier =
      !isDeclinedLogistics &&
      Boolean(
        order.logisticsOfferStatus === "pending" ||
        order.logisticsOfferStatus === "accepted" ||
        order.logisticsId ||
        order.logisticsName ||
        (order.kwikRiderId && order.kwikRiderId.length > 0)
      );
    const hasPhysicalHandover = Boolean(
      order.productHandedOver ||
      order.sellerHandoverVerified ||
      order.pickedUpAt ||
      order.handedOverBySellerAt ||
      s === "picked_up" ||
      s === "Order Picked Up" ||
      s === "Package Picked Up from Merchant" ||
      s === "Package Picked Up from Seller" ||
      s === "Handed Over to Logistics" ||
      s === "handed_over" ||
      order.deliveryStatus === "picked_up" ||
      order.logisticsStatus === "picked_up"
    );

    // 6. Delivered stage (Courier verified PIN / marked delivered / handed over product)
    if (
      s === "delivered" ||
      s === "acquired" ||
      s === "Order Delivered" ||
      order.courierHandedOver ||
      order.deliveryStatus === "delivered" ||
      order.logisticsStatus === "delivered" ||
      ((order.deliveryType || "").toLowerCase() === "pickup" && !hasAssignedCourier && s === "Order Picked Up")
    ) {
      return "delivered";
    }

    // 5. Out For Delivery (Doorstep courier arrived)
    if (
      s === "Out For Delivery" ||
      s === "out_for_delivery" ||
      order.deliveryStatus === "out_for_delivery" ||
      order.logisticsStatus === "out_for_delivery" ||
      order.deliveryStatus === "in_transit" ||
      order.logisticsStatus === "in_transit"
    ) {
      return "out_for_delivery";
    }

    // 4. In Transit (Only once package is physically handed over/picked up, or legacy transit with no pending/awaiting courier booking)
    if (
      hasPhysicalHandover ||
      (
        !hasAssignedCourier &&
        (
          s === "In Transit" ||
          s === "transit" ||
          s === "in_transit" ||
          order.deliveryStatus === "transit" ||
          order.logisticsStatus === "transit"
        )
      )
    ) {
      return "transit";
    }

    // 3. Ready at Station / Store (ONLY for pickup orders that have not hired a courier)
    if (
      (order.deliveryType || "").toLowerCase() === "pickup" &&
      !hasAssignedCourier &&
      (s === "Ready For Pickup" || s === "ready_for_pickup" || s === "Ready at Pickup Station" || s === "Out To Pickup Station" || order.deliveryStatus === "ready_for_pickup")
    ) {
      return "ready_for_pickup";
    }

    // 2. Logistics booked / Seller awaiting delivery service (pending acceptance OR accepted awaiting pickup)
    if (
      !isDeclinedLogistics &&
      (
        s === "logistics_pending" ||
        s === "logistics_booked" ||
        hasAssignedCourier
      )
    ) {
      return "logistics_booked";
    }

    // 1. Accepted (if deliveryType === "delivery" and status was erroneously set to "Ready For Pickup", normalize it to accepted)
    if (s === "accepted" || ((order.deliveryType || "").toLowerCase() === "delivery" && (s === "Ready For Pickup" || s === "ready_for_pickup"))) {
      return "accepted";
    }

    // 0. Pending
    if (s === "pending" || s === "Pending Seller Acceptance") {
      return "pending";
    }

    return s;
  };

  const handleOutsourceLogistics = async () => {
    setLogisticsModalError(null);
    if (!auth.currentUser) {
      setLogisticsModalError("Your session has expired. Please sign in again to outsource delivery.");
      return;
    }
    if (!outsourceCourierName.trim()) {
      setLogisticsModalError("Please enter the Courier/Company Name.");
      return;
    }
    setIsOutsourcing(true);
    try {
      const nowIso = new Date().toISOString();
      const courierName = outsourceCourierName.trim().slice(0, 200);
      const riderPhone = String(outsourceRiderPhone || "").trim().slice(0, 60);
      const riderId = `OUTSOURCED-${courierName.toUpperCase().replace(/\s+/g, "-")}`;
      const trackingUrl = "outsourced";
      const notesString = `Outsourced to: ${courierName}.${outsourceRiderName ? " Rider: " + outsourceRiderName.trim() : ""}${riderPhone ? " (" + riderPhone + ")" : ""}. Fee: ₦${outsourceDeliveryFee.toLocaleString()}.${outsourceNotes ? " Notes: " + outsourceNotes.trim() : ""}`;

      const pickupAddr = (
        formatProductPickupAddress(order, currentUser) ||
        order.sellerAddress ||
        currentUser?.deliveryAddress ||
        currentUser?.location ||
        "Campus Retail Hub"
      )
        .toString()
        .trim()
        .slice(0, 1000) || "Campus Retail Hub";
      const cleanBuyerPhone = String(sanitizeContactPhone(order.buyerPhone) || "").trim().slice(0, 60);
      const cleanBuyerAddress = String(order.deliveryAddress || "Outsourced Deliveries").trim().slice(0, 1000) || "Outsourced Deliveries";

      const logisticsTimeline = listingDeliverySchedule.slice(0, 200);
      const feeNum = Math.max(0, Number(outsourceDeliveryFee) || 0);
      const existingTotal = Number(order.totalPrice);
      const existingFee = Number(order.deliveryFee || 0);
      const existingPaystackFee = Number(order.paystackFee || 0);
      const fallbackSubtotal = Number.isFinite(existingTotal)
        ? Math.max(0, existingTotal - (Number.isFinite(existingFee) ? existingFee : 0) - (Number.isFinite(existingPaystackFee) ? existingPaystackFee : 0))
        : 0;
      const itemSubtotal =
        order.itemSubtotal !== undefined && order.itemSubtotal !== null && Number.isFinite(Number(order.itemSubtotal))
          ? Math.max(0, Number(order.itemSubtotal))
          : fallbackSubtotal;
      const needsBuyerOnlinePayment = order.paymentMethod === "online" && order.paymentStatus !== "paid";
      const pricing = calculateCombinedOrderPricing({
        itemSubtotal,
        deliveryFee: feeNum,
        includePaystackFee: needsBuyerOnlinePayment,
        sellerCommissionRate: order.type === "service" ? 0.06 : 0.05,
      });

      try {
        await updateDoc(doc(db, "orders", order.id), {
          deliveryType: "delivery",
          kwikRiderId: riderId,
          kwikTrackingUrl: trackingUrl,
          logisticsOfferStatus: "accepted",
          logisticsName: courierName,
          logisticsPhone: riderPhone,
          sellerAddress: pickupAddr,
          pickupAddress: pickupAddr,
          status: needsBuyerOnlinePayment ? "awaiting_payment" : "In Transit",
          awaitingLogisticsBeforePayment: false,
          deliveryFee: feeNum,
          deliveryPrice: feeNum,
          logisticsDeliveryPrice: feeNum,
          deliveryCommissionRate: pricing.deliveryCommissionRate,
          deliveryCommissionAmount: pricing.deliveryCommissionAmount,
          courierNetEarnings: pricing.courierNetEarnings,
          paystackFee: needsBuyerOnlinePayment ? pricing.paystackFee : Number(order.paystackFee || 0),
          ...(resolvedDeliveryTime !== undefined && resolvedDeliveryTime !== null ? { deliveryTime: Number(resolvedDeliveryTime) } : {}),
          ...(resolvedDeliveryTimeUnit ? { deliveryTimeUnit: resolvedDeliveryTimeUnit } : {}),
          logisticsEstimatedDeliveryTimeline: logisticsTimeline,
          logisticsTimeline: logisticsTimeline,
          itemSubtotal: pricing.itemSubtotal,
          commissionAmount: Number(order.commissionAmount) > 0 ? Number(order.commissionAmount) : pricing.sellerCommissionAmount,
          sellerEarnings: Number(order.sellerEarnings) > 0 ? Number(order.sellerEarnings) : pricing.sellerEarnings,
          totalPrice: needsBuyerOnlinePayment ? pricing.totalPayable : pricing.itemSubtotal + pricing.deliveryFee,
          deliveredWorkNotes: `${notesString} • Delivery Day (Set by Seller): ${logisticsTimeline}`,
          updatedAt: nowIso
        });
      } catch (orderErr) {
        handleFirestoreError(orderErr, OperationType.UPDATE, `orders/${order.id}`);
      }

      try {
        await setDoc(doc(db, "logistics_deliveries", `DLV_${order.id}`), {
          orderId: order.id,
          productName: String(order.productName || "Product"),
          productImageUrl: String(order.productImageUrl || ""),
          quantity: Number(order.quantity) > 0 ? Number(order.quantity) : 1,
          buyerId: String(order.buyerId || ""),
          buyerName: String(order.buyerName || "Buyer"),
          buyerPhone: cleanBuyerPhone,
          buyerAddress: cleanBuyerAddress,
          sellerId: String(order.sellerId || auth.currentUser.uid),
          sellerName: String(order.sellerName || currentUser?.displayName || "Shopiversity Merchant"),
          sellerAddress: pickupAddr,
          pickupAddress: pickupAddr,
          campus: String(order.pickupSchool || currentUser?.campus || "General"),
          status: "outsourced",
          logisticsId: "outsourced",
          logisticsName: courierName,
          logisticsPhone: riderPhone,
          deliveryPrice: feeNum,
          deliveryCommissionRate: pricing.deliveryCommissionRate,
          deliveryCommissionAmount: pricing.deliveryCommissionAmount,
          courierNetEarnings: pricing.courierNetEarnings,
          estimatedDeliveryTimeline: logisticsTimeline,
          createdAt: nowIso,
          updatedAt: nowIso
        }, { merge: true });
      } catch (dlvErr) {
        handleFirestoreError(dlvErr, OperationType.WRITE, `logistics_deliveries/DLV_${order.id}`);
      }

      void notifyLogisticsBooked({
        orderId: order.id,
        order: {
          ...order,
          sellerAddress: pickupAddr,
          pickupAddress: pickupAddr,
          logisticsEstimatedDeliveryTimeline: logisticsTimeline
        },
        partner: {
          id: "outsourced",
          companyName: courierName,
          phoneNumber: riderPhone || undefined
        },
        logisticsPrice: feeNum,
        timeline: logisticsTimeline,
        sellerName: currentUser?.displayName || order.sellerName
      });

      setShowCampusLogisticsModal(false);
    } catch (err: any) {
      console.error("Outsource booking error:", err);
      setLogisticsModalError(`Failed to outsource logistics: ${getFirestoreErrorMessage(err)}`);
    } finally {
      setIsOutsourcing(false);
    }
  };

  const handleProofSubmit = async () => {
    if (!proofUrl) return;
    setUploadingProof(true);
    try {
      await updateDoc(doc(db, "orders", order.id), {
        sellerProofUrl: proofUrl,
        sellerProofAt: new Date().toISOString(),
        disputeStatus: "seller_responded"
      });
      await addDoc(collection(db, "notifications"), {
        userId: order.buyerId,
        title: "Seller Responded!",
        message: `The seller has provided proof of delivery for ${order.productName}. SHOPIVERSITY will review it shortly.`,
        type: "order",
        isRead: false,
        createdAt: new Date().toISOString()
      });
      setShowProofUpload(false);
      alert("Proof submitted successfully! SHOPIVERSITY will review the dispute.");
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setUploadingProof(false);
    }
  };

  const formatRemainingTime = (order: any) => {
    if ((order.deliveryType || "").toLowerCase() === "pickup") return null;
    if (order.status === "Out For Delivery" && order.acceptedAt) {
      const acceptedTime = new Date(order.acceptedAt).getTime();
      const duration = (order.countdownDuration || 120) * 1000;
      const remainingMs = (acceptedTime + duration) - currentTime;

      if (remainingMs <= 0) return null;
      
      const totalSeconds = Math.floor(remainingMs / 1000);
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = totalSeconds % 60;
      return `${minutes}m ${seconds}s left`;
    }
    return null;
  };

  const effectiveStatus = getEffectiveStatus(order);
  const assignedCourierName =
    order.logisticsName ||
    (order.kwikRiderId?.startsWith("CAMPUS-")
      ? order.kwikRiderId.replace("CAMPUS-", "").replace(/-/g, " ")
      : "");
  const isLogisticsDeclined =
    order.logisticsOfferStatus === "declined" || order.status === "declined_by_logistics";
  const hasHiredCourier =
    !isLogisticsDeclined &&
    Boolean(
      order.logisticsOfferStatus === "pending" ||
      order.logisticsOfferStatus === "accepted" ||
      order.logisticsId ||
      order.logisticsName ||
      (order.kwikRiderId && order.kwikRiderId.length > 0)
    );
  const isCourierHandedOver = Boolean(
    order.productHandedOver ||
    order.sellerHandoverVerified ||
    order.pickedUpAt ||
    order.handedOverBySellerAt ||
    effectiveStatus === "out_for_delivery" ||
    effectiveStatus === "delivered" ||
    effectiveStatus === "completed"
  );

  return (
    <div className={cn(
      "flex flex-col p-3.5 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30 hover:bg-slate-100/50 dark:hover:bg-slate-800/50 transition-all gap-3 sm:gap-4 min-w-0",
      full && "p-3.5 sm:p-6"
    )}>
      {courierActionFeedback && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{courierActionFeedback}</span>
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4 min-w-0">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className={cn(
            "w-9 h-9 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 mt-0.5",
            (order.status === "pending" || order.status === "Pending Seller Acceptance") ? "bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800/50" :
            effectiveStatus === "completed" || effectiveStatus === "accepted" ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/50" : "bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800/50"
          )}>
            <ShoppingBag className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            {/* Row 1: Ref + Date on left, Status on right */}
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <div className="flex items-center gap-1.5 text-[11px] min-w-0">
                <span className="font-mono font-black text-slate-900 dark:text-zinc-100 tabular-nums">
                  #{((order as any).uniqueOrderId || order.id || "ORD").slice(-6).toUpperCase()}
                </span>
                {order.createdAt && (
                  <span className="font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                    · {new Date(order.createdAt).toLocaleDateString()}
                  </span>
                )}
              </div>
              {effectiveStatus === "accepted" && !isLogisticsDeclined && (
                <span className="inline-flex items-center gap-1 text-[10px] bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-200/60 dark:border-blue-800/50 px-2 py-0.5 rounded-md font-bold">
                  Accepted · Packaging
                </span>
              )}
              {isLogisticsDeclined && (
                <span className="inline-flex items-center gap-1 text-[10px] bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200/60 dark:border-red-800/50 px-2 py-0.5 rounded-md font-bold">
                  <AlertCircle className="w-3 h-3 text-red-600 shrink-0" />
                  Courier Declined
                </span>
              )}
              {effectiveStatus === "logistics_booked" && (
                <span className="inline-flex items-center gap-1 text-[10px] bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/50 px-2 py-0.5 rounded-md font-bold truncate max-w-full">
                  <Truck className="w-3 h-3 text-blue-600 shrink-0" />
                  <span className="truncate">Assigned: {assignedCourierName || "Logistics"}</span>
                </span>
              )}
              {effectiveStatus === "transit" && (
                <span className="inline-flex items-center gap-1 text-[10px] bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/50 px-2 py-0.5 rounded-md font-bold truncate max-w-full">
                  <Truck className="w-3 h-3 text-indigo-600 shrink-0" />
                  <span className="truncate">In Transit · {assignedCourierName || "Courier"}</span>
                </span>
              )}
              {effectiveStatus === "out_for_delivery" && (
                <span className="inline-flex items-center gap-1 text-[10px] bg-orange-50 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border border-orange-200/60 dark:border-orange-800/50 px-2 py-0.5 rounded-md font-bold">
                  Out For Delivery
                </span>
              )}
              {effectiveStatus === "delivered" && (
                <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-800/60 px-2 py-0.5 rounded-md font-bold">
                  Handed Over
                </span>
              )}
              {effectiveStatus === "completed" && (
                <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/50 px-2 py-0.5 rounded-md font-bold">
                  Completed
                </span>
              )}
              {effectiveStatus === "awaiting_payment" && (
                <span className="inline-flex items-center gap-1 text-[10px] bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300/60 dark:border-amber-800/50 px-2 py-0.5 rounded-md font-bold tabular-nums">
                  Awaiting Pay (₦{order.totalPrice.toLocaleString()})
                </span>
              )}
              {effectiveStatus === "ready_for_pickup" && (order.deliveryType || "").toLowerCase() === "pickup" && (
                <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-800/50 px-2 py-0.5 rounded-md font-bold">
                  Ready For Pickup
                </span>
              )}
            </div>

            {/* Row 2: Product Title */}
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-sm font-bold text-slate-900 dark:text-white break-words leading-snug">{order.productName}</p>
              {order.isOneDollar && (
                <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded bg-[#ff6b00] text-white tabular-nums shrink-0">
                  $1 Deal (${(order.usdPrice ?? 1).toFixed(2)})
                </span>
              )}
            </div>

            {/* Row 3: Clean Scannable Key-Value Summary */}
            <div className="space-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
              <p className="truncate font-semibold">
                <span className="text-slate-400 dark:text-zinc-500">Buyer:</span> {order.buyerName}
                {order.buyerEmail ? <span className="hidden sm:inline text-slate-400 font-normal"> ({order.buyerEmail})</span> : null}
              </p>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums">
                <span className="font-bold text-slate-900 dark:text-white">
                  Total: ₦{order.totalPrice.toLocaleString()}
                </span>
                {order.sellerEarnings ? (
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    Payout: ₦{order.sellerEarnings.toLocaleString()}
                  </span>
                ) : null}
                {Number(order.deliveryFee || 0) > 0 && (
                  <span className="text-slate-500 dark:text-zinc-400">
                    Delivery: ₦{Number(order.deliveryFee).toLocaleString()}
                  </span>
                )}
                {Number(order.paystackFee || 0) > 0 && (
                  <span className="hidden sm:inline text-slate-400">
                    +₦{Number(order.paystackFee).toLocaleString()} fee
                  </span>
                )}
                {order.measureType && (
                  <span className="text-slate-500 dark:text-zinc-400">
                    {order.measureAmount} {order.measureType}/unit
                  </span>
                )}
              </div>
            </div>
            {order.deliveryAddress?.trim() && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1 font-medium break-words">
                  <MapPin className="w-3 h-3 text-orange-500 shrink-0" />
                  Dropoff: {order.deliveryAddress}
                </span>
              </div>
            )}
            {order.menuItemName && (
              <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400 mt-1">
                Selected Option: {order.menuItemName}
              </p>
            )}
            {order.formResponses?.target && (
              <div className="mt-2 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200 dark:border-yellow-800/50 px-3 py-1.5 rounded-xl flex flex-wrap items-center gap-1.5 w-max max-w-full">
                <span>Target:</span>
                <span className="font-mono text-slate-900 dark:text-white select-all">{order.formResponses.target}</span>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {order.uniqueProductId && (
                <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded-md uppercase tracking-wider bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/50 shrink-0">
                  Product ID: {order.uniqueProductId}
                </span>
              )}
              {order.serialNumber && (
                <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded-md uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60 shrink-0">
                  SN: {order.serialNumber}
                </span>
              )}
              <span className={cn(
                "text-[9px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider shrink-0 border",
                order.deliveryType === "delivery" ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200/60 dark:border-blue-800/50" : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200/60 dark:border-slate-700/60"
              )}>
                {order.deliveryType}
              </span>
              <span className={cn(
                "text-[9px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider shrink-0 border",
                order.paymentMethod === "online"
                  ? order.paymentStatus === "paid"
                    ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200/60 dark:border-emerald-800/50"
                    : "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200/60 dark:border-amber-800/50"
                  : order.paymentMethod === "transfer"
                    ? "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200/60 dark:border-indigo-800/50"
                    : "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200/60 dark:border-amber-800/50"
              )}>
                {order.paymentMethod === "online"
                  ? order.paymentStatus === "paid"
                    ? "Paid Online"
                    : "Online (Unpaid)"
                  : order.paymentMethod === "transfer"
                    ? "Bank Transfer"
                    : "Pay on Delivery"}
              </span>
              {order.escrowStatus === "held" && (
                <span className="text-[9px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/60 dark:border-amber-800/50 flex items-center gap-1 shrink-0">
                  <ShieldCheck className="w-2.5 h-2.5" /> Escrow Held
                </span>
              )}
              {order.isOneDollar && order.escrowSelected === false && (
                <span className="text-[9px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60 shrink-0">
                  Direct Pay (No Escrow)
                </span>
              )}
            </div>

            {/* API Integration Widgets: CheapDataHub VTU top-up */}
            {order.cheapDataHubPlanId && (
              <div className="mt-4 p-4 bg-indigo-50/40 dark:bg-indigo-950/20 rounded-2xl border border-indigo-100/30 dark:border-indigo-900/40 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-indigo-500" />
                    <span className="text-[10px] font-black uppercase tracking-widest text-indigo-600 dark:text-indigo-400">CheapDataHub Topup Engine</span>
                  </div>
                  {order.topUpStatus === "success" ? (
                    <span className="text-[9px] font-black uppercase tracking-wider bg-emerald-100 dark:bg-emerald-950/30 text-emerald-600 px-2.5 py-1 rounded-full">
                      Successful
                    </span>
                  ) : order.topUpStatus === "failed" ? (
                    <span className="text-[9px] font-black uppercase tracking-wider bg-red-100 dark:bg-red-950/30 text-red-600 px-2.5 py-1 rounded-full">
                      Failed
                    </span>
                  ) : order.topUpStatus === "processing" ? (
                    <span className="text-[9px] font-black uppercase tracking-wider bg-amber-100 dark:bg-amber-950/30 text-amber-600 px-2.5 py-1 rounded-full font-mono">
                      Processing...
                    </span>
                  ) : (
                    <span className="text-[9px] font-black uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-500 px-2.5 py-1 rounded-full">
                      Ready
                    </span>
                  )}
                </div>

                {order.topUpTransactionId && (
                  <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    Trx Ref: <span className="font-bold text-slate-800 dark:text-slate-100 select-all">{order.topUpTransactionId}</span>
                  </p>
                )}
                {order.topUpError && (
                  <p className="text-[10px] text-red-500 font-medium">
                    Failure logs: {order.topUpError}
                  </p>
                )}

                {(!order.topUpStatus || order.topUpStatus === "failed") && (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      try {
                        await updateDoc(doc(db, "orders", order.id), { topUpStatus: "processing" });
                        
                        const response = await fetch("/api/cheapdatahub/purchase", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            mobile_number: order.formResponses?.target || order.buyerPhone || "",
                            network: order.cheapDataHubNetworkCode || "1",
                            plan: order.cheapDataHubPlanId,
                            orderId: order.id
                          })
                        });
                        const data = await response.json();
                        if (!response.ok || !data.success) {
                          throw new Error(data.error || "Failed top-up request");
                        }

                        await updateDoc(doc(db, "orders", order.id), {
                          topUpStatus: "success",
                          topUpTransactionId: data.transaction_id || data.data?.id || `CDH-${Math.floor(Math.random() * 89999 + 10000)}`,
                          topUpError: null
                        });
                        alert("VTU Data Top-up processed successfully!");
                      } catch (err: any) {
                        console.error(err);
                        await updateDoc(doc(db, "orders", order.id), {
                          topUpStatus: "failed",
                          topUpError: err.message || "Connection timeout"
                        });
                        alert(`CheapDataHub VTU Error: ${err.message || "Link down"}`);
                      }
                    }}
                    className="w-full py-2 px-3 bg-indigo-600 dark:bg-indigo-500 hover:bg-indigo-700 dark:hover:bg-indigo-600 text-white text-[10px] font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 active:scale-[0.98]"
                  >
                    <Zap className="w-3 h-3 text-indigo-200" />
                    <span>Dispatch Auto Data Plan</span>
                  </button>
                )}
              </div>
            )}

            {/* Awaiting Seller Acceptance Banner for delivery orders */}
            {order.deliveryType === "delivery" && (order.status === "pending" || order.status === "Pending Seller Acceptance") && (
              <div className="mt-4 p-4 bg-amber-50/80 dark:bg-amber-950/30 rounded-2xl border border-amber-200/80 dark:border-amber-800/60 space-y-2">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="text-xs font-black uppercase tracking-wider text-amber-900 dark:text-amber-200">
                    Awaiting Order Acceptance
                  </span>
                </div>
                <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 leading-relaxed font-medium">
                  {order.isOneDollar ? (
                    <>Click <strong>Accept Order</strong> below to accept this One Dollar order. Delivery is handled directly by you (no Shopiversity logistics partner is assigned).</>
                  ) : (
                    <>Please click <strong>Accept Order</strong> below to accept this buyer's order. Once accepted, the Campus Logistics Hub will unlock so you can book a registered partner courier and finalize the delivery price.</>
                  )}
                </p>
              </div>
            )}

            {/* One Dollar Vendor-Managed Delivery Notice (replaces Campus Logistics Hub) */}
            {order.isOneDollar && order.deliveryType === "delivery" && order.status !== "pending" && order.status !== "Pending Seller Acceptance" && effectiveStatus !== "completed" && (
              <div className="mt-4 p-4 bg-orange-50/60 dark:bg-orange-950/20 rounded-2xl border border-orange-200/70 dark:border-orange-900/40 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#ff6b00] flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5" />
                    One Dollar — Vendor-Managed Delivery
                  </span>
                  {order.exchangeRateUsdToNgn && (
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                      Locked: $1 = ₦{order.exchangeRateUsdToNgn.toLocaleString()}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  Shopiversity does not assign campus couriers for One Dollar items. Arrange delivery or meetup directly with the buyer and click <strong>Mark Dispatched by Vendor</strong> once sent.
                </p>
              </div>
            )}

            {/* Consolidated Campus & Outsourced Logistics booking - Only accessible after order is accepted (NEVER for One Dollar) */}
            {!order.isOneDollar && (order.deliveryType === "delivery" || hasHiredCourier || isLogisticsDeclined) && order.status !== "pending" && order.status !== "Pending Seller Acceptance" && effectiveStatus !== "completed" && (
              <div className="mt-4 p-4 bg-slate-50 dark:bg-slate-900/40 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-orange-500" />
                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-800 dark:text-slate-200">Campus Logistics Hub</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {order.logisticsOfferStatus === "pending" ? (
                      <span className="text-[9px] font-black uppercase tracking-wider bg-amber-100 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 px-2.5 py-1 rounded-full flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" /> Offer Sent (Awaiting Acceptance)
                      </span>
                    ) : isLogisticsDeclined ? (
                      <span className="text-[9px] font-black uppercase tracking-wider bg-red-100 dark:bg-red-950/40 text-red-600 dark:text-red-400 px-2.5 py-1 rounded-full flex items-center gap-1">
                        ❌ Offer Declined (Choose Another)
                      </span>
                    ) : order.logisticsOfferStatus === "accepted" ? (
                      <span className="text-[9px] font-black uppercase tracking-wider bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 px-2.5 py-1 rounded-full flex items-center gap-1">
                        <CheckCircle className="w-3 h-3" /> Logistics Confirmed
                      </span>
                    ) : order.kwikRiderId ? (
                      <span className="text-[9px] font-black uppercase tracking-wider bg-orange-100 dark:bg-orange-950/30 text-orange-600 dark:text-orange-400 px-2.5 py-1 rounded-full">
                        In Transit / Dispatched
                      </span>
                    ) : (
                      <span className="text-[9px] font-black uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-400 px-2.5 py-1 rounded-full">
                        Ready to Assign Courier
                      </span>
                    )}
                    {hasHiredCourier && !isCourierHandedOver && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowCampusLogisticsModal(true);
                          setDeliveryTab("registered");
                        }}
                        className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-500 hover:bg-amber-600 text-white transition-all flex items-center gap-1 cursor-pointer border-none"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Change Courier
                      </button>
                    )}
                  </div>
                </div>

                {isLogisticsDeclined ? (
                  <div className="space-y-2 text-[11px]">
                    <div className="p-3 bg-red-50 dark:bg-red-950/20 text-red-700 dark:text-red-300 rounded-xl border border-red-200 dark:border-red-900/40 space-y-2">
                      <div className="flex items-center gap-1.5 font-bold text-red-600 dark:text-red-400">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>Delivery Offer Declined by Courier</span>
                      </div>
                      <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-relaxed">
                        {order.deliveredWorkNotes || "The assigned logistics company was unable to accept this delivery. Please select another partner to dispatch this order."}
                      </p>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowCampusLogisticsModal(true);
                          setDeliveryTab("registered");
                        }}
                        className="w-full py-2.5 px-3 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 shadow-sm active:scale-95 cursor-pointer border-none"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        Choose Another Logistics Partner
                      </button>
                    </div>
                  </div>
                ) : (order.logisticsOfferStatus === "pending" || order.logisticsOfferStatus === "accepted" || order.kwikRiderId || order.logisticsId || effectiveStatus === "transit" || effectiveStatus === "out_for_delivery" || effectiveStatus === "delivered" || effectiveStatus === "completed") ? (
                  <div className="space-y-2.5 text-[11px] text-slate-600 dark:text-slate-400">
                    {order.logisticsOfferStatus === "pending" && (
                      <div className="p-3 bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-800/60 rounded-xl text-amber-800 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="space-y-0.5">
                          <p className="font-bold flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600 shrink-0" />
                            Awaiting Response from {assignedCourierName || "Courier"}
                          </p>
                          <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-normal">
                            Booking request sent. Need another partner? You can switch courier service anytime before handover.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowCampusLogisticsModal(true);
                            setDeliveryTab("registered");
                          }}
                          className="shrink-0 py-1.5 px-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-[11px] transition-all flex items-center justify-center gap-1.5 shadow-xs active:scale-95 cursor-pointer border-none"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Choose Another Partner
                        </button>
                      </div>
                    )}
                    <div className="p-3.5 bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-3">
                      {/* Courier Details Header */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-800/80 pb-2.5">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-xl bg-orange-100 dark:bg-orange-950/50 text-orange-600 flex items-center justify-center shrink-0">
                            <Truck className="w-4 h-4" />
                          </div>
                          <div>
                            <p className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                              {assignedCourierName || "Courier Assigned"}
                              <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                                ({listingDeliverySchedule})
                              </span>
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              {order.logisticsOfferStatus === "pending"
                                ? "Awaiting courier acceptance • Delivery day set by you (Seller)"
                                : "Live courier delivery to buyer • Delivery day set by you (Seller)"}
                            </p>
                          </div>
                        </div>
                        {order.logisticsPhone && (
                          <a 
                            href={`tel:${order.logisticsPhone}`} 
                            className="text-[11px] font-bold text-orange-600 hover:text-orange-700 flex items-center gap-1 bg-orange-50 dark:bg-orange-950/40 px-2.5 py-1 rounded-lg border border-orange-200 dark:border-orange-900/40"
                          >
                            📞 Call Courier: {order.logisticsPhone}
                          </a>
                        )}
                      </div>

                      {/* 6-Digit Seller Handover PIN Section */}
                      {(() => {
                        const sellerHandoverPin = getOrderSellerHandoverPin(order);
                        const isHandedOver = Boolean(order.sellerHandoverVerified || order.productHandedOver || effectiveStatus === "out_for_delivery" || effectiveStatus === "delivered" || effectiveStatus === "completed");

                        return !isHandedOver ? (
                          <div className="p-3.5 bg-purple-50 dark:bg-purple-950/40 border-2 border-purple-300 dark:border-purple-800/70 rounded-2xl space-y-2.5 shadow-xs">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                                  <KeyRound className="w-4 h-4" />
                                </div>
                                <div>
                                  <p className="text-[11px] font-black uppercase tracking-wider text-purple-900 dark:text-purple-200">
                                    Seller Handover PIN
                                  </p>
                                  <p className="text-[10px] text-purple-700 dark:text-purple-400 font-medium">
                                    Courier must enter this PIN to confirm physical pickup
                                  </p>
                                </div>
                              </div>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-200 dark:bg-purple-900 text-purple-800 dark:text-purple-200">
                                Awaiting Courier
                              </span>
                            </div>

                            <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-purple-200 dark:border-purple-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-inner">
                              <div className="space-y-0.5">
                                <p className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                                  Your 6-Digit Handover PIN
                                </p>
                                <p className="text-xl sm:text-2xl font-black font-mono tracking-[0.18em] sm:tracking-[0.25em] text-purple-600 dark:text-purple-400 select-all">
                                  {sellerHandoverPin}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigator.clipboard.writeText(sellerHandoverPin);
                                  alert(`Seller Handover PIN ${sellerHandoverPin} copied to clipboard!`);
                                }}
                                className="w-full sm:w-auto min-h-[40px] px-3.5 py-2 bg-purple-100 hover:bg-purple-200 dark:bg-purple-900/60 dark:hover:bg-purple-800 text-purple-800 dark:text-purple-200 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 border-none"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy PIN</span>
                              </button>
                            </div>

                            <div className="flex items-start gap-1.5 text-[10px] text-purple-800 dark:text-purple-300 font-medium bg-purple-100/60 dark:bg-purple-900/30 p-2 rounded-xl">
                              <ShieldCheck className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
                              <span>
                                When the courier arrives to collect this item, ask them for or give them this 6-digit PIN. Once the courier verifies it on their screen, the order will automatically move to <strong>In Transit</strong>.
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-[11px] text-emerald-800 dark:text-emerald-300 font-semibold">
                            <span className="flex items-center gap-1.5">
                              <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                              Product Handed Over to Courier • Handover PIN Verified
                            </span>
                            <span className="text-[10px] font-mono text-emerald-700/80 dark:text-emerald-400/80 font-bold">
                              PIN: {sellerHandoverPin}
                            </span>
                          </div>
                        );
                      })()}

                      {/* 4-Step Visual Progress Stepper */}
                      <div className="space-y-1.5 pt-1">
                        <div className="grid grid-cols-4 gap-1 text-center">
                          {/* Step 1: Courier Assigned */}
                          <div className="flex flex-col items-center gap-1 min-w-0">
                            <div className={cn(
                              "w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black transition-all",
                              (effectiveStatus === "transit" || effectiveStatus === "out_for_delivery" || effectiveStatus === "delivered" || effectiveStatus === "completed" || order.courierHandedOver || order.productHandedOver || order.sellerHandoverVerified)
                                ? "bg-emerald-500 text-white shadow-xs"
                                : "bg-orange-500 text-white shadow-sm"
                            )}>
                              {(effectiveStatus === "transit" || effectiveStatus === "out_for_delivery" || effectiveStatus === "delivered" || effectiveStatus === "completed" || order.courierHandedOver || order.productHandedOver || order.sellerHandoverVerified) ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                "1"
                              )}
                            </div>
                            <span className="text-[9px] font-bold text-slate-700 dark:text-slate-300 leading-tight">Courier Assigned</span>
                          </div>

                          {/* Step 2: In Transit */}
                          <div className="flex flex-col items-center gap-1 min-w-0">
                            <div className={cn(
                              "w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black transition-all",
                              (effectiveStatus === "out_for_delivery" || effectiveStatus === "delivered" || effectiveStatus === "completed" || order.courierHandedOver)
                                ? "bg-emerald-500 text-white shadow-xs"
                                : (effectiveStatus === "transit" || order.productHandedOver || order.sellerHandoverVerified)
                                  ? "bg-indigo-500 text-white shadow-sm"
                                  : "bg-slate-200 dark:bg-slate-800 text-slate-400"
                            )}>
                              {(effectiveStatus === "out_for_delivery" || effectiveStatus === "delivered" || effectiveStatus === "completed" || order.courierHandedOver) ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                "2"
                              )}
                            </div>
                            <span className="text-[9px] font-bold text-slate-700 dark:text-slate-300 leading-tight">In Transit</span>
                          </div>

                          {/* Step 3: Out for Delivery */}
                          <div className="flex flex-col items-center gap-1 min-w-0">
                            <div className={cn(
                              "w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black transition-all",
                              (effectiveStatus === "delivered" || effectiveStatus === "completed" || order.courierHandedOver)
                                ? "bg-emerald-500 text-white shadow-xs"
                                : effectiveStatus === "out_for_delivery"
                                  ? "bg-orange-500 text-white shadow-sm"
                                  : "bg-slate-200 dark:bg-slate-800 text-slate-400"
                            )}>
                              {(effectiveStatus === "delivered" || effectiveStatus === "completed" || order.courierHandedOver) ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                "3"
                              )}
                            </div>
                            <span className="text-[9px] font-bold text-slate-700 dark:text-slate-300 leading-tight">Out for Delivery</span>
                          </div>

                          {/* Step 4: Handed Over */}
                          <div className="flex flex-col items-center gap-1 min-w-0">
                            <div className={cn(
                              "w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black transition-all",
                              effectiveStatus === "completed"
                                ? "bg-emerald-600 text-white shadow-xs"
                                : (effectiveStatus === "delivered" || order.courierHandedOver)
                                  ? "bg-emerald-500 text-white shadow-sm"
                                  : "bg-slate-200 dark:bg-slate-800 text-slate-400"
                            )}>
                              {(effectiveStatus === "completed" || effectiveStatus === "delivered" || order.courierHandedOver) ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                "4"
                              )}
                            </div>
                            <span className="text-[9px] font-bold text-slate-700 dark:text-slate-300 leading-tight">Handed Over</span>
                          </div>
                        </div>

                        {/* Progress Bar Track */}
                        <div className="w-full bg-slate-200 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden mt-1">
                          <div 
                            className="bg-emerald-500 h-full transition-all duration-500" 
                            style={{
                              width: (effectiveStatus === "completed" || effectiveStatus === "delivered" || order.courierHandedOver)
                                ? "100%"
                                : effectiveStatus === "out_for_delivery"
                                  ? "75%"
                                  : (effectiveStatus === "transit" || order.productHandedOver || order.sellerHandoverVerified)
                                    ? "50%"
                                    : "25%"
                            }}
                          />
                        </div>
                      </div>

                      {/* Dynamic Real-time Status Card for Seller */}
                      <div className={cn(
                        "p-2.5 rounded-xl border text-[11px] leading-relaxed font-medium",
                        (effectiveStatus === "completed")
                          ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200"
                          : (effectiveStatus === "delivered" || order.courierHandedOver)
                            ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 shadow-xs"
                            : effectiveStatus === "out_for_delivery"
                              ? "bg-orange-50 dark:bg-orange-950/30 border-orange-200 dark:border-orange-800 text-orange-900 dark:text-orange-200"
                              : effectiveStatus === "transit"
                                ? "bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200"
                                : "bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200"
                      )}>
                        {effectiveStatus === "completed" ? (
                          <p className="flex items-center gap-1.5 font-bold">
                            <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            Delivery Complete: Buyer confirmed delivery receipt and escrow payout has been disbursed to your balance.
                          </p>
                        ) : (effectiveStatus === "delivered" || order.courierHandedOver) ? (
                          <p className="flex items-center gap-1.5 font-bold">
                            <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            Product Handed Over: Courier confirmed physical handover to the buyer. Status updated! Awaiting buyer receipt confirmation.
                          </p>
                        ) : effectiveStatus === "out_for_delivery" ? (
                          <p className="flex items-center gap-1.5 font-bold">
                            <MapPin className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                            Out for Delivery: Courier is arriving at the buyer&apos;s location and will send the Delivery PIN for buyer verification.
                          </p>
                        ) : effectiveStatus === "transit" ? (
                          <p className="flex items-center gap-1.5 font-bold">
                            <Truck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                            In Transit: Courier collected the package from you and is on the move across campus to the buyer.
                          </p>
                        ) : order.logisticsOfferStatus === "pending" ? (
                          <p className="flex items-center gap-1.5 font-bold">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600 shrink-0" />
                            Awaiting Courier Acceptance: Offer sent to {assignedCourierName || "Courier"}. Once accepted, courier will arrive to collect the package.
                          </p>
                        ) : (
                          <p className="flex items-center gap-1.5 font-bold">
                            <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            Courier Assigned ({assignedCourierName || "Courier"}): Booking accepted. Courier will arrive to collect the package from your location.
                          </p>
                        )}
                      </div>

                      {order.deliveredWorkNotes && (
                        <div className="p-2 bg-white/60 dark:bg-slate-900/60 rounded-xl border border-slate-200/60 dark:border-slate-800 text-[10px] text-slate-500 italic">
                          {order.deliveredWorkNotes}
                        </div>
                      )}

                      {order.kwikTrackingUrl && order.kwikTrackingUrl !== "local_logistics" && order.kwikTrackingUrl !== "outsourced" && (
                        <button
                          type="button"
                          onClick={() => {
                            setTrackingRiderOrder(order);
                            setTrackingProgress(Math.floor(Math.random() * 20) + 15);
                          }}
                          className="inline-flex items-center gap-1 text-xs text-orange-500 hover:text-orange-600 font-bold transition-all pt-1 cursor-pointer"
                        >
                          Track Shipment Live <ExternalLink className="w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 w-full">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowCampusLogisticsModal(true);
                        setDeliveryTab("registered"); // start with registered tab
                      }}
                      className="w-full py-2.5 px-4 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer active:scale-95"
                    >
                      <Navigation className="w-4 h-4" />
                      Book Campus Logistics Partner
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto shrink-0 justify-start sm:justify-end">
          {/* Receipt should only be generated after the buyer completes transaction for order/ complete order */}
          {(order.status === "completed" || effectiveStatus === "completed") && (
            <button 
              type="button"
              onClick={() => setShowReceipt(true)}
              className="min-h-[42px] px-3 py-2 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-950/30 transition-all flex items-center justify-center gap-2 cursor-pointer"
              title="View Receipt"
            >
              <ExternalLink className="w-4 h-4" />
              {full && <span className="text-[10px] font-bold uppercase tracking-widest font-display">Receipt</span>}
            </button>
          )}
          {order.disputeStatus === "active" ? (
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto">
              <span className="text-[10px] font-black uppercase tracking-[0.2em] px-3 py-2 rounded-lg text-red-600 bg-red-50 dark:bg-red-900/20 flex items-center justify-center gap-2">
                <AlertCircle className="w-3 h-3" /> Under Dispute
              </span>
              <button 
                onClick={() => setShowProofUpload(true)}
                className="min-h-[42px] px-4 py-2 bg-slate-900 text-white rounded-xl font-bold text-xs flex items-center justify-center cursor-pointer"
              >
                Resolve
              </button>
            </div>
          ) : (order.status === "pending" || order.status === "Pending Seller Acceptance") ? (
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button 
                type="button"
                onClick={() => onUpdate(order.id, "accepted")}
                className="flex-1 sm:flex-initial min-h-[42px] px-4 py-2 bg-emerald-600 text-white rounded-xl font-bold text-xs hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 dark:shadow-none cursor-pointer active:scale-95 flex items-center justify-center"
              >
                Accept Order
              </button>
              <button 
                type="button"
                onClick={() => onUpdate(order.id, "cancelled")}
                className="min-h-[42px] min-w-[42px] p-2.5 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-xl hover:bg-red-100 dark:hover:bg-red-900/30 transition-all cursor-pointer flex items-center justify-center"
                title="Cancel Order"
              >
                <XCircle className="w-4 h-4" />
              </button>
            </div>
          ) : (effectiveStatus === "accepted" || effectiveStatus === "logistics_booked" || isLogisticsDeclined) ? (
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto">
              {order.type === "service" ? (
                <>
                  <button 
                    type="button"
                    onClick={() => onUpdate(order.id, "out_for_delivery")}
                    className="min-h-[42px] h-auto px-4 py-2 bg-blue-600 text-white rounded-xl font-bold text-xs hover:bg-blue-700 transition-all shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2 cursor-pointer active:scale-95 text-center"
                  >
                    <Zap className="w-3 h-3 shrink-0" />
                    Start / Accept Service
                  </button>
                  {order.revisionFeedback && (
                    <button 
                      type="button"
                      onClick={() => {
                        setWorkNotes("");
                        setWorkFileUrl("");
                        setShowServiceDeliveryModal(true);
                      }}
                      className="min-h-[42px] h-auto px-4 py-2 bg-gradient-to-r from-amber-500 to-amber-600 text-white rounded-xl font-bold text-xs hover:from-amber-600 hover:to-amber-700 transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer active:scale-95 text-center"
                    >
                      <RefreshCw className="w-3 h-3 animate-spin text-amber-200 shrink-0" />
                      Redeliver Work
                    </button>
                  )}
                </>
              ) : ((order.deliveryType || "").toLowerCase() === "pickup" && !hasHiredCourier && !isLogisticsDeclined) ? (
                <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto">
                  <button 
                    type="button"
                    onClick={() => onUpdate(order.id, "Ready For Pickup")}
                    className="min-h-[42px] h-auto px-4 py-2 bg-emerald-600 text-white rounded-xl font-bold text-xs hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 dark:shadow-none flex items-center justify-center gap-2 cursor-pointer active:scale-95 text-center"
                    title="Click when you have prepared the item and it is ready for in-person collection"
                  >
                    <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                    Mark as Ready for Pickup
                  </button>
                  {!order.isOneDollar && (
                    <button 
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowCampusLogisticsModal(true);
                        setDeliveryTab("registered");
                      }}
                      className="min-h-[42px] h-auto px-3.5 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-xs transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 text-center"
                      title="Send via a registered campus logistics courier"
                    >
                      <Truck className="w-3.5 h-3.5 shrink-0" />
                      Send via Registered Logistics
                    </button>
                  )}
                </div>
              ) : order.isOneDollar ? (
                <button
                  type="button"
                  onClick={() => onUpdate(order.id, "out_for_delivery")}
                  className="min-h-[42px] h-auto px-4 py-2 bg-[#ff6b00] hover:bg-[#e56000] text-white rounded-xl font-bold text-xs transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer active:scale-95 text-center"
                  title="Mark this One Dollar order as dispatched by you to the buyer"
                >
                  <Truck className="w-3.5 h-3.5 shrink-0" />
                  Mark Dispatched by Vendor
                </button>
              ) : (
                /* Physical Delivery order */
                (() => {
                  const isAcceptedByLogistics = !isLogisticsDeclined && (order.logisticsOfferStatus === "accepted" || order.kwikTrackingUrl === "outsourced");
                  const isPendingLogistics = !isLogisticsDeclined && (order.logisticsOfferStatus === "pending" || (hasHiredCourier && !isAcceptedByLogistics));

                  if (isAcceptedByLogistics) {
                    return (
                      <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto">
                        <span className="px-3.5 py-2 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 rounded-xl font-bold text-xs border border-blue-200/80 dark:border-blue-800/60 flex items-center justify-center gap-2 shadow-xs select-none text-center">
                          <Truck className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          <span>Courier Assigned ({assignedCourierName || "Courier"}) • Awaiting Courier Pickup</span>
                        </span>
                        {!isCourierHandedOver && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowCampusLogisticsModal(true);
                              setDeliveryTab("registered");
                            }}
                            className="min-h-[42px] h-auto px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold text-xs transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                            title="Switch to another courier service before handover"
                          >
                            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                            Change Courier
                          </button>
                        )}
                      </div>
                    );
                  }

                  if (isPendingLogistics) {
                    return (
                      <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto">
                        <button 
                          type="button"
                          disabled
                          className="min-h-[42px] h-auto px-3.5 py-2 bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 rounded-xl font-bold text-xs cursor-not-allowed flex items-center justify-center gap-1.5 border border-slate-200 dark:border-slate-700 select-none opacity-80"
                          title="Dispatch is inactive until the requested logistics partner accepts your delivery booking"
                        >
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500 shrink-0" />
                          Awaiting Courier Acceptance
                        </button>
                        <button 
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowCampusLogisticsModal(true);
                            setDeliveryTab("registered");
                          }}
                          className="min-h-[42px] h-auto px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold text-xs transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                          title="Choose another logistics partner"
                        >
                          <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                          Change Courier
                        </button>
                      </div>
                    );
                  }

                  if (isLogisticsDeclined) {
                    return (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                        <button 
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowCampusLogisticsModal(true);
                            setDeliveryTab("registered");
                          }}
                          className="min-h-[42px] h-auto px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-xs transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer active:scale-95"
                        >
                          <Navigation className="w-3.5 h-3.5 shrink-0" />
                          Choose Another Logistics
                        </button>
                      </div>
                    );
                  }

                  // No courier assigned yet
                  return (
                    <button 
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowCampusLogisticsModal(true);
                        setDeliveryTab("registered");
                      }}
                      className="min-h-[42px] h-auto px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-xs transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer active:scale-95 w-full sm:w-auto"
                    >
                      <Truck className="w-3.5 h-3.5 shrink-0" />
                      Assign Logistics / Courier
                    </button>
                  );
                })()
              )}
            </div>
          ) : effectiveStatus === "delivered" ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-700 flex items-center gap-2 shadow-xs">
                <CheckCircle className="w-4 h-4 text-emerald-600" />
                Product Handed Over • Awaiting Buyer Confirmation
              </span>
            </div>
          ) : effectiveStatus === "completed" ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 px-3.5 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5 shadow-xs">
                <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                Order Completed • Escrow Released
              </span>
            </div>
          ) : (effectiveStatus === "out_for_delivery" || effectiveStatus === "transit") ? (
            <div className="flex flex-col items-stretch sm:items-end gap-2">
              <span className={cn(
                "text-xs font-bold flex items-center gap-1.5 px-3 py-1.5 rounded-xl border shadow-xs",
                effectiveStatus === "out_for_delivery"
                  ? "text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/20 border-orange-200 dark:border-orange-800"
                  : "text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/20 border-indigo-100/30 dark:border-indigo-900/40"
              )}>
                {effectiveStatus === "out_for_delivery" ? <MapPin className="w-3.5 h-3.5" /> : <Truck className="w-3.5 h-3.5" />}
                {effectiveStatus === "out_for_delivery"
                  ? "Out for Delivery • Courier en route to Buyer"
                  : `In Transit (${order.logisticsName || "Courier Dispatch"})`}
              </span>
              {order.logisticsId && order.logisticsId !== "outsourced" && !order.courierNonDeliveryForfeited && !order.nonDeliveryReportedAt && (
                <button
                  type="button"
                  onClick={() => setShowNonDeliveryBox((prev) => !prev)}
                  className="text-[11px] font-bold px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 hover:bg-rose-100 cursor-pointer"
                >
                  Report Courier Non-Delivery
                </button>
              )}
              {order.nonDeliveryReportedAt && (
                <span className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">
                  {order.sellerCompensationStatus === "paid"
                    ? "Seller Product Refund Paid"
                    : order.sellerCompensationStatus === "pending_5_working_days"
                      ? "5-Working-Day Seller Refund Scheduled"
                      : "Non-Delivery Escalated to Admin"}
                </span>
              )}
            </div>
          ) : ((order.deliveryType || "").toLowerCase() === "pickup" && (effectiveStatus === "ready_for_pickup" || order.status === "Ready For Pickup")) ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 px-3 py-1.5 rounded-xl border border-emerald-100/30 dark:border-[#10b981]/25 flex items-center gap-1.5">
                <CheckCircle className="w-3.5 h-3.5" />
                Ready For Pickup
              </span>
            </div>
          ) : order.status === "awaiting_payment" ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 px-3 py-1.5 rounded-xl border border-amber-100/30 dark:border-amber-600/35 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-500" />
                Awaiting Buyer Payment
              </span>
            </div>
          ) : (
            <span className={cn(
              "text-[10px] font-black uppercase tracking-[0.2em] px-3 py-1 rounded-lg",
              effectiveStatus === "completed" || effectiveStatus === "acquired" || effectiveStatus === "accepted" ? "text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20" : 
              effectiveStatus === "cancelled" ? "text-red-600 bg-red-50 dark:bg-red-900/20" : "text-blue-600 bg-blue-50 dark:bg-blue-900/20"
            )}>
              {order.disputeStatus === "seller_responded" ? "Response Sent" : (effectiveStatus === "completed" ? "completed" : effectiveStatus.replace(/_/g, ' '))}
            </span>
          )}
        </div>
      </div>

      {showNonDeliveryBox && (
        <div className="mt-3 p-4 bg-rose-50 dark:bg-rose-950/25 rounded-2xl border border-rose-200 dark:border-rose-800/60 space-y-2.5 text-left">
          <p className="text-xs font-black text-rose-800 dark:text-rose-200 uppercase tracking-wider">
            Report Courier Failure to Deliver to Buyer
          </p>
          <p className="text-[11px] text-rose-700 dark:text-rose-300">
            Shopiversity will investigate and may forfeit the courier&apos;s ₦5,000 non-refundable default deposit and refund your full listed product price within 5 working days.
          </p>
          <textarea
            value={nonDeliveryReason}
            onChange={(e) => setNonDeliveryReason(e.target.value)}
            rows={2}
            placeholder="Describe what happened (e.g. rider collected package and buyer never received it)..."
            className="w-full p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-xs outline-none"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={reportingNonDelivery}
              onClick={handleReportNonDelivery}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer border-none disabled:opacity-50"
            >
              {reportingNonDelivery ? "Submitting..." : "Submit Non-Delivery Escalation"}
            </button>
            <button
              type="button"
              onClick={() => setShowNonDeliveryBox(false)}
              className="px-3 py-2 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {showProofUpload && (
        <motion.div 
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          className="p-6 bg-white dark:bg-slate-900 rounded-2xl border border-amber-100 dark:border-amber-900/30 space-y-4"
        >
          <div className="flex items-center gap-2 text-amber-600 mb-2">
            <AlertCircle className="w-4 h-4" />
            <h4 className="text-xs font-black uppercase tracking-widest">Dispute Resolution</h4>
          </div>
          <p className="text-xs text-slate-500">Please provide a URL or link to your Proof of Delivery (e.g. photo of signed delivery note, chat screenshot, or photo at delivery location).</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input 
              value={proofUrl}
              onChange={(e) => setProofUrl(e.target.value)}
              placeholder="Paste Proof URL (e.g. image link)"
              className="flex-1 min-w-0 min-h-[44px] h-11 px-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs outline-none focus:border-amber-500"
            />
            <button
              onClick={handleProofSubmit}
              disabled={uploadingProof || !proofUrl}
              className="w-full sm:w-auto min-h-[44px] px-6 bg-amber-600 text-white rounded-xl font-bold text-xs hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
            >
              {uploadingProof ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : "Submit Proof"}
            </button>
            <button
              onClick={() => setShowProofUpload(false)}
              className="w-full sm:w-auto min-h-[44px] px-4 bg-slate-100 dark:bg-slate-800 text-slate-500 rounded-xl font-bold text-xs cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </motion.div>
      )}



      {/* Local Campus Logistics Partner Selection Modal */}
      {showCampusLogisticsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overflow-hidden">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl sm:rounded-[2.5rem] p-4 sm:p-6 lg:p-8 border border-slate-100 dark:border-slate-800 shadow-2xl relative max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between mb-6 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-orange-50 dark:bg-orange-950/20 text-orange-600 rounded-2xl flex items-center justify-center">
                  <Navigation className="w-6 h-6" />
                </div>
                <div className="text-left animate-in fade-in">
                  <h3 className="text-lg font-black text-slate-900 dark:text-white uppercase tracking-wider">Logistics & Delivery</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-300 font-medium">Arrange campus partner dispatcher or external outsourcing</p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setShowCampusLogisticsModal(false)}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl transition-all border-none bg-transparent cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Product Listing Delivery Timeframe (Read-only, set when product was listed) */}
            <div className="mb-5 p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between gap-3 flex-wrap text-left">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-emerald-600 shrink-0" />
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                    Delivery Timeframe (From Product Listing)
                  </p>
                  <p className="text-xs font-bold text-slate-800 dark:text-white">
                    {listingDeliverySchedule}
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                Set on product listing • Courier cannot change
              </span>
            </div>

            {/* Delivery Option Tabs */}
            <div className="flex border-b border-slate-100 dark:border-slate-800 mb-6">
              <button
                type="button"
                onClick={() => {
                  setLogisticsModalError(null);
                  setDeliveryTab("registered");
                }}
                className={cn(
                  "flex-1 pb-3 text-xs font-bold uppercase tracking-wider border-b-2 transition-all cursor-pointer bg-transparent",
                  deliveryTab === "registered"
                    ? "border-orange-500 text-orange-600 dark:text-orange-400"
                    : "border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-300 dark:hover:text-white"
                )}
              >
                🎒 Registered Partners
              </button>
              <button
                type="button"
                onClick={() => {
                  setLogisticsModalError(null);
                  setDeliveryTab("outsource");
                }}
                className={cn(
                  "flex-1 pb-3 text-xs font-bold uppercase tracking-wider border-b-2 transition-all cursor-pointer bg-transparent",
                  deliveryTab === "outsource"
                    ? "border-orange-500 text-orange-600 dark:text-orange-400"
                    : "border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-300 dark:hover:text-white"
                )}
              >
                🤝 Outsource Delivery
              </button>
            </div>

            {logisticsModalError && (
              <div className="mb-4 p-3.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-2xl text-red-700 dark:text-red-300 text-xs font-bold flex items-start gap-2.5 text-left">
                <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <p className="leading-relaxed">{logisticsModalError}</p>
              </div>
            )}

            {deliveryTab === "registered" ? (
              loadingLogistics ? (
                <div className="py-12 text-center space-y-2">
                  <Loader2 className="w-8 h-8 animate-spin text-orange-600 mx-auto" />
                  <p className="text-xs text-slate-500 dark:text-slate-300 font-medium">Scanning for active campus carriers...</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {(order.status === "pending" || order.status === "Pending Seller Acceptance") && (
                    <div className="p-3.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-2xl text-amber-800 dark:text-amber-200 text-xs font-bold flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <p className="leading-relaxed">
                        Order is not accepted yet. Please accept the order first before dispatching to a registered logistics partner.
                      </p>
                    </div>
                  )}

                  {logisticsPartners.length === 0 ? (
                    <div className="py-12 text-center space-y-2">
                      <AlertCircle className="w-12 h-12 text-amber-500 mx-auto animate-bounce" />
                      <h4 className="font-bold text-slate-800 dark:text-white text-sm">No active dispatchers found</h4>
                      <p className="text-xs text-slate-500 dark:text-slate-300 max-w-xs mx-auto leading-relaxed">No logistics partners are registered to cover your campus: <strong className="text-slate-700 dark:text-white font-bold">{order.pickupSchool || currentUser?.campus || "General"}</strong> yet.</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {hasHiredCourier && (
                        <div className="p-3.5 bg-blue-50 dark:bg-blue-950/35 border border-blue-200 dark:border-blue-800/60 rounded-2xl text-left space-y-2.5">
                          <div className="flex items-start gap-2.5">
                            <Truck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                            <div className="text-xs text-blue-900 dark:text-blue-200 space-y-0.5">
                              <p className="font-bold">
                                Currently Hired: {assignedCourierName || "Logistics Partner"}{" "}
                                <span className="font-semibold text-blue-700 dark:text-blue-300">
                                  ({order.logisticsOfferStatus === "accepted" ? "Accepted — Awaiting Pickup" : "Awaiting Delivery Service Acceptance"})
                                </span>
                              </p>
                              <p className="text-[11px] text-blue-700/90 dark:text-blue-300/90">
                                Select any other courier service below to switch your delivery assignment.
                              </p>
                            </div>
                          </div>

                          {!isCourierHandedOver && order.logisticsId && order.logisticsId !== "outsourced" && (
                            <div className="pt-2 border-t border-blue-200/70 dark:border-blue-800/50 space-y-2">
                              <label className="flex items-start gap-2 cursor-pointer text-[11px] font-bold text-rose-800 dark:text-rose-200">
                                <input
                                  type="checkbox"
                                  checked={reportNonCollectionDefault}
                                  onChange={(e) => setReportNonCollectionDefault(e.target.checked)}
                                  className="mt-0.5 accent-rose-600"
                                />
                                <span>
                                  Report {assignedCourierName || "current courier"} defaulted (failed to collect order from seller) — Deducts ₦{LOGISTICS_NON_COLLECTION_PENALTY_NGN.toLocaleString()} from their ₦5,000 default deposit &amp; issues a strike
                                </span>
                              </label>
                              {reportNonCollectionDefault && (
                                <input
                                  type="text"
                                  value={nonCollectionReason}
                                  onChange={(e) => setNonCollectionReason(e.target.value)}
                                  placeholder="Optional reason (e.g. rider never showed up for pickup)"
                                  className="w-full h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-xs outline-none"
                                />
                              )}
                            </div>
                          )}
                        </div>
                      )}
                      <p className="text-xs text-slate-500 dark:text-slate-200 font-bold uppercase tracking-wider">Available Riders on your Campus</p>
                      <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                        {logisticsPartners.map((partner, pIdx) => {
                          const partnerComplete = isLogisticsCompanyProfileComplete(partner);
                          const depositPaid = partner._depositVerified ?? isLogisticsDepositPaid(partner);
                          const regionalOk = !partner._regionalCompliance || partner._regionalCompliance.valid;
                          const canHirePartner = partnerComplete && depositPaid && regionalOk;
                          const isPartnerVerified = canHirePartner && partner.isVerified !== false;
                          const fee1 = Number(order.deliveryFee || order.logisticsDeliveryPrice || 0);
                          const fee2 = Number(partner.baseDeliveryPrice || 0);
                          const feeDiff = fee1 > 0 && fee2 > 0 ? fee2 - fee1 : 0;
                          const isCurrentPartner =
                            hasHiredCourier &&
                            ((order.logisticsId && (partner.id === order.logisticsId || partner.userId === order.logisticsId)) ||
                              (assignedCourierName &&
                                partner.companyName &&
                                assignedCourierName.trim().toLowerCase() === partner.companyName.trim().toLowerCase()));
                          return (
                          <div 
                            key={`partner-${partner.id || pIdx}-${pIdx}`}
                            className={cn(
                              "p-4 bg-slate-50 dark:bg-slate-800/90 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4",
                              isCurrentPartner
                                ? "border-blue-500/70 ring-1 ring-blue-500/20"
                                : "border-slate-200 dark:border-slate-700 hover:border-orange-500/50"
                            )}
                          >
                            <div className="space-y-1.5 text-left">
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="font-black text-slate-900 dark:text-white text-sm">{partner.companyName || "Logistics Partner"}</h4>
                                {partnerComplete ? (
                                  <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1">
                                    <ShieldCheck className="w-3 h-3" />
                                    {isPartnerVerified ? "Verified" : "Profile Complete"}
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 inline-flex items-center gap-1">
                                    <AlertTriangle className="w-3 h-3" />
                                    Incomplete Profile
                                  </span>
                                )}
                                {depositPaid ? (
                                  <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                                    ₦{getLogisticsDepositBalance(partner).toLocaleString()} Default Bond
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-red-100 dark:bg-red-950/50 text-red-700 dark:text-red-300">
                                    ₦5,000 Deposit Required
                                  </span>
                                )}
                                {!regionalOk && (
                                  <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-red-100 dark:bg-red-950/50 text-red-700 dark:text-red-300">
                                    Exceeds Regional ₦500 Cap
                                  </span>
                                )}
                                {isCurrentPartner && (
                                  <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300">
                                    Currently Hired
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] font-bold text-slate-700 dark:text-zinc-300 flex items-center gap-1">
                                  📅 <span className="text-slate-500 font-medium">Delivery Day:</span> {listingDeliverySchedule} (Set on Listing)
                                </span>
                              </div>
                              {!isCurrentPartner && reportNonCollectionDefault && feeDiff !== 0 && (
                                <p className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                                  {feeDiff > 0
                                    ? `New fee is ₦${feeDiff.toLocaleString()} higher — covered out of defaulting courier's ₦1,000 penalty.`
                                    : `New fee is ₦${Math.abs(feeDiff).toLocaleString()} lower — buyer's prior excess payment stays with Shopiversity.`}
                                </p>
                              )}
                              {!partnerComplete && (
                                <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                                  This delivery company has not finished filling out its Fleet Profile (fee, covered campuses, vehicles, and bank details).
                                </p>
                              )}
                              {!depositPaid && (
                                <p className="text-[11px] text-red-700 dark:text-red-300 font-medium">
                                  This courier must pay the mandatory ₦5,000 non-refundable default security deposit before accepting deliveries.
                                </p>
                              )}
                              {!regionalOk && partner._regionalCompliance?.violations?.[0] && (
                                <p className="text-[11px] text-red-700 dark:text-red-300 font-medium">
                                  Rate exceeds lowest regional rate in {partner._regionalCompliance.violations[0].campus} by more than ₦500 (max ₦{partner._regionalCompliance.violations[0].maxAllowedFee.toLocaleString()}).
                                </p>
                              )}
                              <div className="flex flex-wrap gap-1">
                                {partner.vehicleTypes?.slice(0, 3).map((v: string, idx: number) => (
                                  <span key={`${v}-${idx}`} className="px-1.5 py-0.5 bg-slate-200 dark:bg-slate-700 text-[10px] rounded text-slate-700 dark:text-slate-200 font-bold">
                                    {v}
                                  </span>
                                ))}
                              </div>
                              <p className="text-[10px] text-slate-500 dark:text-slate-300 font-semibold">📞 {partner.phoneNumber || "Phone not set yet"}</p>
                            </div>

                            <div className="text-right shrink-0 flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200 dark:border-slate-700">
                              <div>
                                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block">Courier Fee</span>
                                <strong className="text-base font-black text-slate-900 dark:text-white block">
                                  {Number(partner.baseDeliveryPrice) > 0 ? `₦${Number(partner.baseDeliveryPrice).toLocaleString()}` : "Not set"}
                                </strong>
                              </div>
                              <button
                                type="button"
                                disabled={isHiring || !canHirePartner || order.status === "pending" || order.status === "Pending Seller Acceptance"}
                                onClick={() => handleHireLocalLogistics(partner)}
                                className={cn(
                                  "px-4 py-2 text-white text-xs font-bold rounded-xl transition-all border-none shadow-sm",
                                  (!canHirePartner || order.status === "pending" || order.status === "Pending Seller Acceptance")
                                    ? "bg-slate-300 dark:bg-slate-700 text-slate-500 cursor-not-allowed"
                                    : isCurrentPartner
                                      ? "bg-blue-600 hover:bg-blue-700 active:scale-95 cursor-pointer"
                                      : "bg-orange-600 hover:bg-orange-700 shadow-orange-500/10 active:scale-95 cursor-pointer"
                                )}
                                title={
                                  !partnerComplete
                                    ? "Courier must complete their Fleet Profile first"
                                    : !depositPaid
                                      ? "Courier must pay ₦5,000 security deposit first"
                                      : !regionalOk
                                        ? "Courier delivery fee exceeds the ₦500 regional cap"
                                        : (order.status === "pending" || order.status === "Pending Seller Acceptance")
                                          ? "Accept order first before dispatching"
                                          : isCurrentPartner
                                            ? "Re-send booking request"
                                            : "Assign rider"
                                }
                              >
                                {isHiring
                                  ? "Hiring..."
                                  : !partnerComplete
                                    ? "Incomplete Profile"
                                    : !depositPaid
                                      ? "Deposit Unpaid"
                                      : !regionalOk
                                        ? "Exceeds ₦500 Cap"
                                        : (order.status === "pending" || order.status === "Pending Seller Acceptance")
                                          ? "Accept Order First"
                                          : isCurrentPartner
                                            ? "Re-send Request"
                                            : hasHiredCourier
                                              ? "Switch Courier"
                                              : "Assign & Dispatch"}
                              </button>
                            </div>
                          </div>
                        );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )
            ) : (
              <div className="space-y-4 text-left animate-in fade-in duration-300 max-h-[70vh] overflow-y-auto pr-1">
                {/* Terms and Conditions Section 5 Banner */}
                <div className="p-4 bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/60 rounded-2xl text-xs text-purple-900 dark:text-purple-200 leading-relaxed space-y-2.5">
                  <div className="flex items-center gap-2 font-black text-purple-700 dark:text-purple-300 text-sm">
                    <ShieldAlert className="w-5 h-5 shrink-0 text-purple-600" />
                    <span>Terms & Conditions: Section 5 — Outsourced Logistics Regulations</span>
                  </div>
                  <p className="font-semibold text-purple-950 dark:text-purple-100">
                    According to <strong>Section 5 (Logistics, Delivery & Escrow Handover)</strong> of the SHOPIVERSITY Platform Agreement:
                  </p>
                  <ul className="list-disc pl-5 space-y-1 text-[11px] text-purple-900 dark:text-purple-200 font-medium">
                    <li>
                      <strong>Section 5.1 (Mandatory Courier Onboarding):</strong> All third-party courier agencies, private dispatch riders, or student delivery couriers <em>must register as an official Logistics Partner</em> on SHOPIVERSITY before accepting order dispatches.
                    </li>
                    <li>
                      <strong>Section 5.2 (Escrow & Live Tracking Protection):</strong> Unverified, off-platform courier dispatching bypasses escrow release triggers and voids buyer dispute protection. Orders delivered by unregistered third parties cannot be marked as verified delivered.
                    </li>
                    <li>
                      <strong>Section 5.3 (Seller Compliance Obligation):</strong> Sellers are legally required to assign dispatches through the Logistics Hub or ensure their outsourced courier registers on the platform prior to package pickup.
                    </li>
                  </ul>
                </div>

                {/* Section 7.4 Enforcement Banner */}
                <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-2xl text-xs text-amber-900 dark:text-amber-200 leading-relaxed space-y-2.5">
                  <div className="flex items-center gap-2 font-black text-amber-700 dark:text-amber-400 text-xs uppercase tracking-wider">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Terms & Conditions: Section 7.4 — Off-Platform Payment & Delivery Enforcement</span>
                  </div>
                  <p className="font-medium text-[11px] text-amber-900 dark:text-amber-200">
                    If <strong>3 days elapse past the scheduled delivery time</strong> and payment was attempted outside the SHOPIVERSITY escrow system, the seller account triggers automatic platform disciplinary action:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
                    <div className="p-2.5 bg-amber-100/80 dark:bg-amber-900/40 rounded-xl border border-amber-300/60 dark:border-amber-700/50">
                      <p className="font-black text-amber-900 dark:text-amber-200">1st Offense</p>
                      <p className="text-[10px] text-amber-800 dark:text-amber-300 font-medium">Official warning strike notice & in-app policy reminder</p>
                    </div>
                    <div className="p-2.5 bg-orange-100/80 dark:bg-orange-900/40 rounded-xl border border-orange-300/60 dark:border-orange-700/50">
                      <p className="font-black text-orange-900 dark:text-orange-200">2nd Offense</p>
                      <p className="text-[10px] text-orange-800 dark:text-orange-300 font-medium">14-day temporary store suspension & payout freeze</p>
                    </div>
                    <div className="p-2.5 bg-rose-100/80 dark:bg-rose-900/40 rounded-xl border border-rose-300/60 dark:border-rose-700/50">
                      <p className="font-black text-rose-900 dark:text-rose-200">Repeated Offenses</p>
                      <p className="text-[10px] text-rose-800 dark:text-rose-300 font-medium">Permanent account termination & escrow forfeiture</p>
                    </div>
                  </div>
                </div>

                {/* Steps to Onboard Outsourced Courier */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2.5">
                  <h5 className="font-bold text-slate-800 dark:text-white text-xs flex items-center gap-2">
                    <Truck className="w-4 h-4 text-orange-500" />
                    How to onboard your outsourced courier in 2 minutes:
                  </h5>
                  <ol className="list-decimal pl-4 space-y-1.5 text-xs text-slate-600 dark:text-slate-300 font-medium">
                    <li>Copy and share the invitation link with your external courier firm or rider.</li>
                    <li>They register as a <strong>Logistics Partner</strong> on SHOPIVERSITY (takes under 2 minutes).</li>
                    <li>Once approved, select them under <strong>Registered Partners</strong> to dispatch packages securely with full escrow protection.</li>
                  </ol>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(window.location.origin);
                      alert("SHOPIVERSITY Logistics Partner registration link copied! Share this link with your courier firm or rider so they can register and handle your dispatches legally.");
                    }}
                    className="flex-1 h-11 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-orange-500/10 cursor-pointer border-none"
                  >
                    <Share2 className="w-4 h-4" />
                    Copy Courier Registration Link
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCampusLogisticsModal(false)}
                    className="px-5 h-11 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-600 dark:text-slate-300 rounded-xl font-bold text-xs cursor-pointer border-none"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}

      {showServiceDeliveryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overflow-hidden">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl sm:rounded-[2.5rem] p-4 sm:p-6 lg:p-8 border border-slate-100 dark:border-slate-800 shadow-2xl relative max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Title */}
            <div className="flex items-center gap-3 mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-950/20 flex items-center justify-center">
                <CheckCircle className="w-5 h-5 text-purple-600 dark:text-purple-400" />
              </div>
              <div className="text-left animate-in fade-in">
                <h4 className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-white">Deliver Service Project</h4>
                <p className="text-[10px] text-slate-400">Submit deliverables & notes to request final payment release</p>
              </div>
            </div>

            {/* In-app warning box */}
            {order.revisionFeedback && (
              <div className="mb-4 p-3 bg-amber-50/40 dark:bg-amber-950/10 border border-amber-100/30 dark:border-amber-900/30 rounded-xl text-left">
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400 block mb-1">Requested Revision:</span>
                <p className="text-xs text-slate-600 dark:text-slate-350 font-semibold">"{order.revisionFeedback}"</p>
              </div>
            )}

            {/* Inputs */}
            <div className="space-y-4 text-left">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Delivery Notes & Comments *</label>
                <textarea
                  value={workNotes}
                  onChange={(e) => setWorkNotes(e.target.value)}
                  placeholder="Hi there! I have completed your requested style/service. Inside this deliverable, you will find..."
                  required
                  className="w-full h-24 p-3 text-xs font-medium rounded-xl bg-slate-50 dark:bg-slate-855 border border-slate-200 dark:border-zinc-700 text-slate-800 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-purple-500 font-sans"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Deliverable URL / Link (Optional)</label>
                <input
                  type="url"
                  value={workFileUrl}
                  onChange={(e) => setWorkFileUrl(e.target.value)}
                  placeholder="Provide a link to final files, designs, or Google Drive (e.g., https://drive.google.com/...)"
                  className="w-full h-10 px-4 text-xs font-medium rounded-xl bg-slate-50 dark:bg-slate-855 border border-slate-200 dark:border-zinc-700 text-slate-800 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-purple-500 font-sans"
                />
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 sm:gap-3 mt-6">
              <button
                type="button"
                onClick={() => setShowServiceDeliveryModal(false)}
                className="w-full sm:w-auto min-h-[42px] px-4 py-2 text-slate-500 hover:text-slate-800 dark:hover:text-white font-bold text-xs cursor-pointer rounded-xl bg-slate-100 dark:bg-slate-800 sm:bg-transparent"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingDelivery || !workNotes.trim()}
                onClick={async () => {
                  setSubmittingDelivery(true);
                  try {
                    const orderRef = doc(db, "orders", order.id);
                    await updateDoc(orderRef, {
                      status: "awaiting_payment",
                      deliveredWorkNotes: workNotes,
                      deliveredWorkFileUrl: workFileUrl,
                      deliveredAt: new Date().toISOString()
                    });
                    setShowServiceDeliveryModal(false);
                    onUpdate(order.id, "awaiting_payment");
                    alert("Deliverable successfully submitted to buyer for review!");
                  } catch (err) {
                    console.error("Failed to submit service delivery:", err);
                    alert("Could not update. Please try again.");
                  } finally {
                    setSubmittingDelivery(false);
                  }
                }}
                className="px-5 py-2.5 bg-gradient-to-r from-purple-650 to-indigo-600 hover:from-purple-750 hover:to-indigo-700 disabled:opacity-50 text-white rounded-xl font-extrabold text-[10px] uppercase tracking-wider flex items-center gap-1.5 shadow-md shadow-purple-50 cursor-pointer"
              >
                {submittingDelivery ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Submitting...
                  </>
                ) : (
                  <>
                    <CheckCircle className="w-3.5 h-3.5 font-sans" />
                    Submit Delivery
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      <ReceiptModal 
        order={order} 
        isOpen={showReceipt} 
        onClose={() => setShowReceipt(false)} 
      />

      <LiveRiderTrackingModal
        order={trackingRiderOrder}
        progress={trackingProgress}
        onClose={() => setTrackingRiderOrder(null)}
      />
    </div>
  );
}

function ProductRow({ product, onDelete, onDeleteDraft, onEdit, onRestore, onRefillStock, onShare, isRestoring, isDeletedView }: any) {
  const isDraft = product.isDraft === true || product.status === "draft";
  const isOutOfStock = !isDraft && product.type === "good" && (product.stock <= 0 || product.status === "inactive");
  const displayName = product.name?.trim() || "Untitled Draft";
  const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
  const outTime = product.outOfStockAt ? new Date(product.outOfStockAt).getTime() : Date.now();
  const expiresAt = outTime + THREE_DAYS_MS;
  const remainingMs = expiresAt - Date.now();
  const isDelisted = remainingMs <= 0;
  const remainingHours = Math.max(0, Math.floor(remainingMs / (1000 * 60 * 60)));
  const remainingDays = Math.floor(remainingHours / 24);
  const remHours = remainingHours % 24;

  return (
    <div className={cn(
      "p-3.5 rounded-2xl border transition-all gap-3 min-w-0 flex flex-col sm:flex-row sm:items-center justify-between",
      isDraft
        ? "border-amber-200 dark:border-amber-900/50 bg-amber-50/30 dark:bg-amber-950/10"
        : isOutOfStock 
          ? "border-amber-200 dark:border-amber-900/50 bg-amber-50/20 dark:bg-amber-950/10" 
          : "border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30 hover:bg-slate-100/50 dark:hover:bg-slate-800/50"
    )}>
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className="w-11 h-11 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0 border border-slate-200/60 dark:border-slate-700/60 flex items-center justify-center">
          {product.imageUrl ? (
            <img 
              src={resolveSafeImageSrc(product.imageUrl, "/placeholder-product.png")} 
              alt={displayName}
              className="w-full h-full object-cover"
              onError={(e) => handleSafeImageError(e, { localFallback: "/placeholder-product.png", fallbackLabel: displayName })}
              referrerPolicy="no-referrer"
            />
          ) : (
            <FileText className="w-5 h-5 text-amber-500" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">{displayName}</p>
            {isDraft && !isDeletedView && (
              <span className="text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500 text-white shrink-0">
                Draft
              </span>
            )}
            {isOutOfStock && !isDeletedView && (
              <span className={cn(
                "text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded",
                isDelisted ? "bg-red-600 text-white" : "bg-amber-500 text-white"
              )}>
                {isDelisted ? "Removed" : "Sold Out (Inactive)"}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
            <span className="text-xs font-black text-indigo-600 dark:text-indigo-400">
              ₦{(Number(product.price) || 0).toLocaleString()}
            </span>
            {product.type === "service" && product.pricingType && product.pricingType !== "fixed" && (
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">/ {product.pricingType}</span>
            )}
            <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md shrink-0">
              {product.category || (product.type === "service" ? "Service" : "Electronics")}
            </span>
            {!isDraft && product.type === "good" && product.category !== "Food & Drinks" && (
              <span className={cn(
                "text-[9px] font-bold shrink-0",
                product.stock <= 0 ? "text-red-500 font-black" : "text-slate-500 dark:text-slate-400"
              )}>
                • {product.stock <= 0 ? "0 in stock" : `${product.stock} in stock`}
              </span>
            )}
          </div>
          {isOutOfStock && !isDeletedView && (
            <p className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold mt-1">
              {isDelisted
                ? "Restock window expired (> 3 days). Refill stock to restore to marketplace."
                : `Refill within ${remainingDays > 0 ? `${remainingDays}d ${remHours}h` : `${remainingHours}h`} before automatic removal.`
              }
            </p>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
        {isOutOfStock && !isDeletedView && onRefillStock && (
          <button
            type="button"
            onClick={() => onRefillStock(product)}
            className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer border-none"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Refill</span>
          </button>
        )}
        {isDeletedView ? (
          <div className="flex items-center gap-2">
            <button 
              onClick={() => onRestore(product.id)}
              disabled={isRestoring}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-xl font-bold text-xs hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 dark:shadow-none disabled:opacity-50"
            >
              {isRestoring ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
              Restore
            </button>
            <button 
              onClick={() => onDelete(product.id)}
              className="p-2 text-slate-400 dark:text-slate-500 hover:text-red-700 transition-all"
              title="Delete Permanently"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <>
            {!isDraft && onShare && (
              <button
                type="button"
                onClick={() => onShare(product)}
                className="p-2 text-slate-400 dark:text-slate-500 hover:text-emerald-600 transition-all cursor-pointer"
                title="Share to WhatsApp & Instagram"
              >
                <Share2 className="w-4 h-4" />
              </button>
            )}
            <button 
              onClick={() => onEdit(product)}
              className={cn(
                "transition-all cursor-pointer",
                isDraft
                  ? "px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 border-none"
                  : "p-2 text-slate-400 dark:text-slate-500 hover:text-indigo-600"
              )}
              title={isDraft ? "Finish & Publish Draft" : "Edit Product"}
            >
              <Edit2 className={isDraft ? "w-3 h-3" : "w-4 h-4"} />
              {isDraft && <span>Finish</span>}
            </button>
            <button 
              onClick={() => (isDraft && onDeleteDraft ? onDeleteDraft(product.id) : onDelete(product.id))}
              className="p-2 text-slate-400 dark:text-slate-500 hover:text-red-600 transition-all cursor-pointer"
              title={isDraft ? "Delete Draft" : "Move to Trash"}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function ProductGridItem({ product, onDelete, onDeleteDraft, onEdit, onRestore, onRefillStock, onShare, isRestoring, isDeletedView }: any) {
  const isDraft = product.isDraft === true || product.status === "draft";
  const isOutOfStock = !isDraft && product.type === "good" && (product.stock <= 0 || product.status === "inactive");
  const displayName = product.name?.trim() || "Untitled Draft";
  const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
  const outTime = product.outOfStockAt ? new Date(product.outOfStockAt).getTime() : Date.now();
  const expiresAt = outTime + THREE_DAYS_MS;
  const remainingMs = expiresAt - Date.now();
  const isDelisted = remainingMs <= 0;
  const remainingHours = Math.max(0, Math.floor(remainingMs / (1000 * 60 * 60)));
  const remainingDays = Math.floor(remainingHours / 24);
  const remHours = remainingHours % 24;

  return (
    <div className={cn(
      "bg-white dark:bg-slate-900 rounded-2xl sm:rounded-[2rem] border overflow-hidden group shadow-sm hover:shadow-xl transition-all flex flex-col justify-between",
      isDraft
        ? "border-amber-300 dark:border-amber-800/70"
        : isOutOfStock
          ? "border-amber-200 dark:border-amber-900/60"
          : "border-slate-100 dark:border-slate-800",
      isDeletedView && "opacity-80 grayscale-[0.5] hover:grayscale-0 hover:opacity-100"
    )}>
      <div>
        <div className="aspect-square relative overflow-hidden bg-slate-100 dark:bg-slate-800">
          {product.imageUrl ? (
            <img 
              src={resolveSafeImageSrc(product.imageUrl, "/placeholder-product.png")} 
              alt={displayName}
              className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
              onError={(e) => handleSafeImageError(e, { localFallback: "/placeholder-product.png", fallbackLabel: displayName })}
              referrerPolicy="no-referrer"
            />
          ) : isDraft ? (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-slate-900 text-amber-600 dark:text-amber-400 p-6 text-center">
              <FileText className="w-12 h-12 mb-2 opacity-80" />
              <span className="text-[11px] font-black uppercase tracking-widest">Unfinished Draft</span>
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mt-1">Add photos & publish when ready</span>
            </div>
          ) : (
            <img 
              src="/placeholder-product.png" 
              alt={displayName}
              className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
              onError={(e) => handleSafeImageError(e, { fallbackLabel: displayName })}
            />
          )}
          {isDraft && !isDeletedView && (
            <div className="absolute top-4 left-4 z-10">
              <span className="px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider text-white bg-amber-500 shadow-md flex items-center gap-1">
                <FileText className="w-3 h-3" />
                <span>Draft • Private</span>
              </span>
            </div>
          )}
          {isOutOfStock && !isDeletedView && (
            <div className="absolute top-4 left-4 z-10">
              <span className={cn(
                "px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider text-white shadow-md flex items-center gap-1",
                isDelisted ? "bg-red-600" : "bg-amber-600"
              )}>
                <AlertTriangle className="w-3 h-3" />
                <span>{isDelisted ? "Delisted" : "Sold Out"}</span>
              </span>
            </div>
          )}
          <div className="absolute top-4 right-4 flex flex-col gap-2 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity z-10">
            {isDeletedView ? (
              <>
                <button 
                  onClick={() => onRestore(product.id)}
                  disabled={isRestoring}
                  className="w-10 h-10 bg-white dark:bg-slate-800 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-emerald-600 shadow-lg disabled:opacity-50"
                  title="Restore Product"
                >
                  {isRestoring ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                </button>
                <button 
                  onClick={() => onDelete(product.id)}
                  className="w-10 h-10 bg-white dark:bg-slate-800 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-red-700 shadow-lg"
                  title="Delete Permanently"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            ) : (
              <>
                {!isDraft && onShare && (
                  <button
                    type="button"
                    onClick={() => onShare(product)}
                    className="w-10 h-10 bg-white dark:bg-slate-800 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-emerald-600 shadow-lg cursor-pointer"
                    title="Share to WhatsApp & Instagram"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                )}
                <button 
                  onClick={() => onEdit(product)}
                  className="w-10 h-10 bg-white dark:bg-slate-800 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-indigo-600 shadow-lg cursor-pointer"
                  title={isDraft ? "Finish & Publish Draft" : "Edit Product"}
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button 
                  onClick={() => (isDraft && onDeleteDraft ? onDeleteDraft(product.id) : onDelete(product.id))}
                  className="w-10 h-10 bg-white dark:bg-slate-800 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-red-600 shadow-lg cursor-pointer"
                  title={isDraft ? "Delete Draft" : "Move to Trash"}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
          {isDeletedView && (
            <div className="absolute inset-0 bg-red-900/10 flex items-center justify-center pointer-events-none">
              <span className="bg-red-600 text-white px-4 py-1 rounded-full text-[10px] font-black uppercase tracking-widest shadow-lg transform -rotate-12">
                Deleted
              </span>
            </div>
          )}
        </div>
        <div className="p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={cn(
                "text-[10px] font-bold px-2 py-1 rounded-lg uppercase tracking-wider",
                product.condition === "new" ? "bg-emerald-50 dark:bg-emerald-900/10 text-emerald-600" :
                product.condition === "refurbished" ? "bg-blue-50 dark:bg-blue-900/10 text-blue-600" : "bg-amber-50 dark:bg-amber-900/10 text-amber-600"
              )}>
                {product.condition || "new"}
              </span>
              <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 dark:bg-indigo-900/10 px-2 py-1 rounded-lg uppercase tracking-wider">
                {product.category || (product.type === "service" ? "Service" : "Electronics")}
              </span>
            </div>
            {!isDraft && product.type === "good" && (
              <span className={cn(
                "text-xs font-bold",
                product.stock <= 0 ? "text-red-500 font-black" : "text-slate-400 dark:text-slate-500"
              )}>
                Stock: {product.stock}
              </span>
            )}
          </div>
          <h5 className="font-bold text-slate-900 dark:text-white mb-1 line-clamp-1">{displayName}</h5>
          {product.deletedAt && isDeletedView && (
            <div className="flex items-center gap-1.5 mb-2 text-red-500">
              <Clock className="w-3 h-3" />
              <p className="text-[9px] font-bold uppercase tracking-wider">
                Deleted {new Date(product.deletedAt).toLocaleDateString()}
              </p>
            </div>
          )}
          {!isDeletedView && !isDraft && product.serialNumber && (
            <p className="text-[10px] font-mono text-slate-500 mb-2">SN: {product.serialNumber}</p>
          )}
          <div className="flex items-center gap-2">
            <p className="text-lg font-black text-indigo-600">₦{(Number(product.price) || 0).toLocaleString()}</p>
            {product.type === "service" && product.pricingType && product.pricingType !== "fixed" && (
              <span className="text-[10px] font-bold text-slate-400 uppercase">/ {product.pricingType}</span>
            )}
          </div>

          {isDraft && !isDeletedView && (
            <div className="mt-3 p-3 rounded-xl border border-amber-200 dark:border-amber-900/40 bg-amber-50/70 dark:bg-amber-950/20 text-[11px] text-amber-800 dark:text-amber-300 font-medium">
              Saved as draft and hidden from buyers. Tap <strong>Finish & Publish</strong> to go live or delete this draft.
            </div>
          )}

          {/* 3-day countdown & restock alert banner */}
          {isOutOfStock && !isDeletedView && (
            <div className={cn(
              "mt-3 p-3 rounded-xl border text-xs space-y-1",
              isDelisted 
                ? "bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-900/40 text-red-700 dark:text-red-300" 
                : "bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/40 text-amber-800 dark:text-amber-300"
            )}>
              <div className="flex items-center gap-1.5 font-black uppercase tracking-wider text-[10px]">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>{isDelisted ? "Removed from Marketplace" : "Sold Out (Inactive to Buy)"}</span>
              </div>
              <p className="text-[11px] leading-relaxed">
                {isDelisted
                  ? "3 days restock window expired. Refill stock to restore this product to the active marketplace."
                  : `Refill within ${remainingDays > 0 ? `${remainingDays}d ${remHours}h` : `${remainingHours}h`} before automatic removal from marketplace.`
                }
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="p-4 sm:p-6 pt-0">
        {!isDeletedView && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2">
            {isOutOfStock && onRefillStock && (
              <button
                type="button"
                onClick={() => onRefillStock(product)}
                className="w-full min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm cursor-pointer border-none"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Refill Stock & Reactivate</span>
              </button>
            )}
            <div className="flex gap-2">
              <button 
                onClick={() => onEdit(product)}
                className={cn(
                  "flex-1 min-h-[44px] h-11 sm:h-12 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 border-none shadow-sm cursor-pointer",
                  isDraft
                    ? "bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700"
                    : "bg-indigo-600 hover:bg-indigo-750"
                )}
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>{isDraft ? "Finish & Publish" : "Edit Listing"}</span>
              </button>
              {!isDraft && onShare && (
                <button
                  type="button"
                  onClick={() => onShare(product)}
                  className="w-11 h-11 sm:w-12 sm:h-12 min-h-[44px] bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 rounded-xl flex items-center justify-center hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-all border border-emerald-200/60 dark:border-emerald-900/40 cursor-pointer shrink-0"
                  title="Share to WhatsApp & Instagram"
                >
                  <Share2 className="w-4 h-4" />
                </button>
              )}
              <button 
                onClick={() => (isDraft && onDeleteDraft ? onDeleteDraft(product.id) : onDelete(product.id))}
                className="w-11 h-11 sm:w-12 sm:h-12 min-h-[44px] bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-400 rounded-xl flex items-center justify-center hover:bg-red-100 dark:hover:bg-red-900/30 transition-all border-none cursor-pointer shrink-0"
                title={isDraft ? "Delete Draft" : "Delete Listing"}
              >
                <Trash2 className="w-4 h-4 text-red-600 dark:text-red-400" />
              </button>
            </div>
          </div>
        )}

        {isDeletedView && (
          <div className="mt-4 pt-4 border-t border-slate-50 dark:border-slate-800 flex gap-2">
            <button 
              onClick={() => onRestore(product.id)}
              disabled={isRestoring}
              className="flex-1 min-h-[44px] h-12 sm:h-14 bg-emerald-gradient text-white rounded-2xl font-black text-xs uppercase tracking-[0.12em] sm:tracking-[0.15em] hover:shadow-lg hover:shadow-emerald-200 dark:hover:shadow-emerald-900/20 transition-all active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2 transform cursor-pointer"
            >
              {isRestoring ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-5 h-5" />}
              Restore to Store
            </button>
            <button 
              onClick={() => onDelete(product.id)}
              className="w-12 min-h-[44px] h-12 sm:h-14 bg-red-100 dark:bg-red-900/20 text-red-600 rounded-2xl flex items-center justify-center hover:bg-red-200 transition-all shrink-0 cursor-pointer"
              title="Delete Permanently"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export interface DynamicFieldConfig {
  id: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'checkbox' | 'url';
  placeholder?: string;
  options?: string[];
  required?: boolean;
}

export interface ServiceCategoryMapping {
  title: string;
  fields: DynamicFieldConfig[];
}

export const SERVICE_CATEGORY_MAPPING: Record<string, ServiceCategoryMapping> = {
  "Tech & Digital": {
    title: "💻 Tech & Digital Service Details",
    fields: [
      { id: "techStack", label: "Tech Stack / Technologies Used", type: "text", placeholder: "e.g., React, Node.js, Tailwind CSS, Python", required: true },
      { id: "digitalFormat", label: "Delivery / Source Code format", type: "select", options: ["GitHub Repository Link", "Figma file / Design URL", "Google Drive / Cloud Drive Link", "Email Shipment / Attachment", "Instant Message / Telegram Shipment", "Zip File download link"], required: true },
      { id: "portfolioUrl", label: "Portfolio or Showcase Link (Optional)", type: "url", placeholder: "e.g. https://github.com/myusername", required: false }
    ]
  },
  "Web Development": {
    title: "💻 Web Development Service Details",
    fields: [
      { id: "techStack", label: "Tech Stack / Technologies Used", type: "text", placeholder: "e.g., React, Node.js, Tailwind CSS, Python", required: true },
      { id: "digitalFormat", label: "Delivery / Source Code format", type: "select", options: ["GitHub Repository Link", "Figma file / Design URL", "Google Drive / Cloud Drive Link", "Email Shipment / Attachment", "Instant Message / Telegram Shipment", "Zip File download link"], required: true },
      { id: "portfolioUrl", label: "Portfolio or Showcase Link (Optional)", type: "url", placeholder: "e.g. https://github.com/myusername", required: false }
    ]
  },
  "Home & Personal Care": {
    title: "🧘 Personal Care & Grooming Details",
    fields: [
      { id: "preferredTime", label: "Preferred Time / Booking Hours", type: "text", placeholder: "e.g., Weekdays 4PM - 8PM, Weekends 10AM - 6PM", required: true },
      { id: "preferredVenue", label: "Service Location / In-Person Venue", type: "text", placeholder: "e.g., Client's Hostel Room, or my Salon at Block C", required: true }
    ]
  },
  "Home Cleaning": {
    title: "🧹 Home Cleaning & Custodian Details",
    fields: [
      { id: "preferredTime", label: "Preferred Location & Schedule Hours", type: "text", placeholder: "e.g., Hostels Block A-D, Mornings 8AM - 11AM", required: true },
      { id: "laundryPreference", label: "Cleaning Scale / Standard Packages", type: "select", options: ["Standard Room Sweep & Dusting", "Full Suite Deep Scrub", "Move-in / Move-out fumigation & clean"], required: true }
    ]
  },
  "Cleaning & Laundry": {
    title: "🧼 Cleaning & Laundry details",
    fields: [
      { id: "preferredTime", label: "Location & Schedule Time Details", type: "text", placeholder: "e.g. Hostels Block A-D, Mornings 8AM - 11AM", required: true },
      { id: "laundryPreference", label: "Cleaning Level / Type of Wash", type: "select", options: ["Wash & Fold", "Wash & Iron", "Premium Dry Cleaning", "Deep Cleaning - Residential", "Express Same-Day Laundry"], required: true }
    ]
  },
  "Academic & Tutoring": {
    title: "🎓 Academic Mentorship & Tutoring",
    fields: [
      { id: "institutionName", label: "University Department / Faculty", type: "text", placeholder: "e.g., Computer Science Dept, UNILAG", required: true },
      { id: "gradeOrQualification", label: "Academic Grade / Highest Qualification", type: "text", placeholder: "e.g., First Class GPA / Professional Tutor Cert", required: true },
      { id: "subjectTaught", label: "Main Subject(s) Offered", type: "text", placeholder: "e.g. Mathematics, Physics, Organic Chemistry", required: true }
    ]
  },
  "Real Estate & Housing": {
    title: "🔑 Hostel & Housing Booking Details",
    fields: [
      { id: "securityDeposit", label: "Refundable Security Deposit (₦)", type: "text", placeholder: "e.g., ₦15,000", required: true },
      { id: "rentalDuration", label: "Minimum Lease / Booking Duration", type: "text", placeholder: "e.g., 1 Semester, 6 Months, or 1 Year", required: true },
      { id: "rentalTerms", label: "House / Apartment Rules & Terms", type: "textarea", placeholder: "e.g., No parties, light electricity use only, pets friendly", required: false }
    ]
  },
  "Logistics & Errands": {
    title: "🏃 Campus Dispatch & Logistics Runner",
    fields: [
      { id: "transitOption", label: "Dispatch / Errand Vehicle Type", type: "select", options: ["On-foot Campus Runner", "Bicycle dispatch", "Motorcycle dispatcher", "Car/SUV delivery group"], required: true },
      { id: "coverageArea", label: "Delivery Target Coverage Area", type: "text", placeholder: "e.g., Within Main Campus and direct Off-Campus environs", required: true }
    ]
  }
};

export function getDynamicFieldsForCategory(category: string): ServiceCategoryMapping {
  if (!category) {
    return {
      title: "⚙️ General Service Custom Details",
      fields: []
    };
  }

  const matchedKey = Object.keys(SERVICE_CATEGORY_MAPPING).find(
    k => k.toLowerCase() === category.toLowerCase() || category.toLowerCase().includes(k.toLowerCase())
  );

  if (matchedKey) {
    return SERVICE_CATEGORY_MAPPING[matchedKey];
  }

  return {
    title: "⚙️ General Service Custom Details",
    fields: [
      { id: "customServiceName", label: "Special Deliverable or Service Name", type: "text", placeholder: "e.g., Custom tailoring fitting measurements", required: false }
    ]
  };
}

function AddProductForm({
  onSuccess,
  onDraftUpserted,
  onDraftSaved,
  onDraftDiscarded,
  onEditCreatedProduct,
  onShareCreatedProduct,
  currentUser,
  editingProduct,
  initialType,
  initialFormStep,
  focusField,
  editNavTrigger
}: any) {
  const isEditingExistingDraft = Boolean(
    editingProduct && (editingProduct.isDraft === true || editingProduct.status === "draft")
  );
  const isEditingPublished = Boolean(editingProduct && !isEditingExistingDraft);
  const activeDraftIdRef = React.useRef<string | null>(
    isEditingExistingDraft ? (editingProduct?.id || null) : null
  );
  const draftCreatedAtRef = React.useRef<string>(
    editingProduct?.createdAt || new Date().toISOString()
  );
  const draftSerialRef = React.useRef<string>(
    editingProduct?.serialNumber ||
      `SN-${Math.random().toString(36).substr(2, 9).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`
  );
  const isPublishedRef = React.useRef<boolean>(false);
  const isDiscardedRef = React.useRef<boolean>(false);
  const hasInteractedRef = React.useRef<boolean>(false);

  const [type, setType] = React.useState<"good" | "service">(editingProduct?.type || initialType || "good");
  const [name, setName] = React.useState(
    editingProduct?.name === "Untitled Draft" ? "" : (editingProduct?.name || "")
  );
  const [businessName, setBusinessName] = React.useState(editingProduct?.businessName || "");
  const [customServiceName, setCustomServiceName] = React.useState("");
  const [description, setDescription] = React.useState(editingProduct?.description || "");
  const [price, setPrice] = React.useState(
    editingProduct?.price !== undefined && editingProduct?.price !== null && Number(editingProduct.price) > 0
      ? editingProduct.price.toString()
      : (isEditingPublished && editingProduct?.price === 0 ? "0" : "")
  );
  const [category, setCategory] = React.useState(editingProduct?.category || (initialType === "service" || (editingProduct?.type || initialType) === "service" ? "" : "Electronics"));
  const [stock, setStock] = React.useState(editingProduct?.stock?.toString() || "1");
  const stockInputRef = React.useRef<HTMLInputElement | null>(null);
  const topErrorRef = React.useRef<HTMLDivElement | null>(null);
  const bottomErrorRef = React.useRef<HTMLDivElement | null>(null);
  const [savingDraft, setSavingDraft] = React.useState(false);
  const { rateInfo: oneDollarRate } = useOneDollarRate();
  const [addToOneDollar, setAddToOneDollar] = React.useState<boolean>(Boolean(editingProduct?.addToOneDollar));
  const [oneDollarDeliveryNote, setOneDollarDeliveryNote] = React.useState<string>(editingProduct?.oneDollarDeliveryNote || "");
  const [syncOneDollarAddressWithLogistics, setSyncOneDollarAddressWithLogistics] = React.useState<boolean>(false);
  const [oneDollarSyncFeedback, setOneDollarSyncFeedback] = React.useState<string | null>(null);
  const [existingOneDollarListing, setExistingOneDollarListing] = React.useState<any | null>(null);
  const [addedToOneDollarSuccess, setAddedToOneDollarSuccess] = React.useState<boolean>(false);

  React.useEffect(() => {
    const editingDraft = Boolean(
      editingProduct && (editingProduct.isDraft === true || editingProduct.status === "draft")
    );
    activeDraftIdRef.current = editingDraft ? (editingProduct?.id || null) : null;
    draftCreatedAtRef.current = editingProduct?.createdAt || new Date().toISOString();
    if (editingProduct?.serialNumber) {
      draftSerialRef.current = editingProduct.serialNumber;
    }
    setAddToOneDollar(Boolean(editingProduct?.addToOneDollar));
    setOneDollarDeliveryNote(editingProduct?.oneDollarDeliveryNote || "");
    isPublishedRef.current = false;
    isDiscardedRef.current = false;
    hasInteractedRef.current = false;
  }, [editingProduct?.id]);

  React.useEffect(() => {
    if (!editingProduct?.id || !isEditingPublished) {
      setExistingOneDollarListing(null);
      return;
    }
    let cancelled = false;
    getDoc(doc(db, "oneDollarListings", `odl_${editingProduct.id}`))
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const data = { id: snap.id, ...snap.data() } as any;
          setExistingOneDollarListing(data);
          if (data.status === "approved" && data.isActive) {
            setAddToOneDollar(true);
          }
          if (data.deliveryNotice) {
            setOneDollarDeliveryNote(data.deliveryNotice);
          }
        } else {
          setExistingOneDollarListing(null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [editingProduct?.id, isEditingPublished]);
  const [pricingType, setPricingType] = React.useState<"fixed" | "hourly" | "project" | "daily">(editingProduct?.pricingType || "fixed");
  const [condition, setCondition] = React.useState<"new" | "refurbished" | "used">(editingProduct?.condition || "new");
  const [deliveryOptions, setDeliveryOptions] = React.useState({
    delivery: editingProduct?.deliveryOptions?.delivery ?? true,
    pickup: editingProduct?.deliveryOptions?.pickup ?? true,
    deliveryPrice: 0
  });
  const [pickupPolicyAccepted, setPickupPolicyAccepted] = React.useState<boolean>(
    editingProduct?.pickupPolicyAccepted ?? true
  );
  const [deliveryTime, setDeliveryTime] = React.useState(editingProduct?.deliveryTime?.toString() || "1");
  const [deliveryTimeUnit, setDeliveryTimeUnit] = React.useState<"hours" | "days" | "weeks">(editingProduct?.deliveryTimeUnit || "days");
  const [location, setLocation] = React.useState(editingProduct?.location || "");
  const [discountPercent, setDiscountPercent] = React.useState(editingProduct?.discountPercent?.toString() || "");
  const [promoCode, setPromoCode] = React.useState(editingProduct?.promoCode || "");
  const [priceBefore, setPriceBefore] = React.useState(editingProduct?.priceBefore?.toString() || "");
  const [collectionType, setCollectionType] = React.useState(editingProduct?.collectionType || "");
  const [manualBusinessAddress, setManualBusinessAddress] = React.useState(editingProduct?.businessAddress || "");
  
  // Structured School Pickup Inputs
  const OTHER_SCHOOL_OPTION = "✍️ Other / Unlisted School in this State...";
  const [addrCountry, setAddrCountry] = React.useState("Nigeria");
  const [addrState, setAddrState] = React.useState(editingProduct?.pickupState || "");
  const [addrSchool, setAddrSchool] = React.useState(editingProduct?.pickupSchool || "");
  const [addrSchoolCustom, setAddrSchoolCustom] = React.useState("");
  const [addrLga, setAddrLga] = React.useState(editingProduct?.pickupLga || "");
  const [schoolAddress, setSchoolAddress] = React.useState(
    editingProduct?.schoolAddress ||
      editingProduct?.businessAddress ||
      (editingProduct?.location && editingProduct.location !== "Online/Remote" ? editingProduct.location : "") ||
      ""
  );
  const schoolAddressInputRef = React.useRef<HTMLInputElement | null>(null);
  const lastAutoCompiledAddressRef = React.useRef<string | null>(null);
  const [filledCompiledFeedback, setFilledCompiledFeedback] = React.useState(false);

  const stateSchools = React.useMemo(() => getSchoolsByState(addrState), [addrState]);
  const matchedSchoolObj = React.useMemo(() => findSchoolByName(addrSchool), [addrSchool]);
  const resolvedPickupSchool = React.useMemo(
    () => (addrSchool === OTHER_SCHOOL_OPTION ? addrSchoolCustom.trim() : addrSchool.trim()),
    [addrSchool, addrSchoolCustom]
  );
  const [schoolLocationPreset, setSchoolLocationPreset] = React.useState<string>(
    editingProduct?.schoolLocation && POPULAR_SCHOOL_PICKUP_LOCATIONS.includes(editingProduct.schoolLocation)
      ? editingProduct.schoolLocation
      : editingProduct?.schoolLocation
        ? "✍️ Other / Custom School Location..."
        : "School Main Gate / Security Post"
  );
  const [schoolLocationCustom, setSchoolLocationCustom] = React.useState<string>(
    editingProduct?.schoolLocation && !POPULAR_SCHOOL_PICKUP_LOCATIONS.includes(editingProduct.schoolLocation)
      ? editingProduct.schoolLocation
      : ""
  );

  const [formStep, setFormStep] = React.useState<"details" | "pricing" | "logistics" | "images">(initialFormStep || "details");

  const [logisticsType, setLogisticsType] = React.useState<"registered" | "custom">(editingProduct?.logisticsType || "custom");
  const [selectedLogisticsCompanyId, setSelectedLogisticsCompanyId] = React.useState<string>(editingProduct?.logisticsCompanyId || "");
  const [allLogisticsCompanies, setAllLogisticsCompanies] = React.useState<any[]>([]);
  const [loadingAllLogistics, setLoadingAllLogistics] = React.useState(false);

  React.useEffect(() => {
    if (editingProduct) {
      setLogisticsType(editingProduct.logisticsType || "custom");
      setSelectedLogisticsCompanyId(editingProduct.logisticsCompanyId || "");
    }
  }, [editingProduct]);

  // Automatically calculate discount percentage from Price Now and Price Before
  React.useEffect(() => {
    const pNow = parseFloat(price);
    const pBefore = parseFloat(priceBefore);
    if (!isNaN(pNow) && !isNaN(pBefore) && pBefore > 0 && pNow < pBefore) {
      const calcDiscount = Math.round(((pBefore - pNow) / pBefore) * 100);
      if (calcDiscount > 0 && calcDiscount <= 100) {
        setDiscountPercent(calcDiscount.toString());
      }
    } else {
      setDiscountPercent("");
    }
  }, [price, priceBefore]);

  React.useEffect(() => {
    const fetchAllLogistics = async () => {
      setLoadingAllLogistics(true);
      try {
        const qSnap = await getDocs(query(collection(db, "logistics_companies"), limit(60)));
        const list: any[] = [];
        qSnap.forEach((doc) => {
          list.push({ id: doc.id, ...doc.data() });
        });
        const deduped = await filterActiveLogisticsCompanies(list);
        setAllLogisticsCompanies(deduped);
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          notifyFirestoreQuotaExceeded("logistics_companies");
          return;
        }
        console.error("Error fetching logistics companies for product form:", err);
      } finally {
        setLoadingAllLogistics(false);
      }
    };
    fetchAllLogistics();
  }, [db]);

  const filteredLogisticsCompanies = React.useMemo(() => {
    const currentSchool = (currentUser?.campus || "").trim().toLowerCase();
    if (!currentSchool) return allLogisticsCompanies;
    return allLogisticsCompanies.filter((company) => {
      if (!isLogisticsCompanyProfileComplete(company)) return true;
      return company.coveredCampuses?.some(
        (camp: string) => camp.trim().toLowerCase() === currentSchool
      );
    });
  }, [allLogisticsCompanies, currentUser?.campus]);

  // Initializing address from editingProduct or user profile
  React.useEffect(() => {
    if (editingProduct) {
      if (editingProduct.pickupState) setAddrState(editingProduct.pickupState);
      if (editingProduct.pickupSchool) {
        const matched = findSchoolByName(editingProduct.pickupSchool);
        if (matched) {
          setAddrSchool(matched.name);
          setAddrSchoolCustom("");
          setAddrLga(editingProduct.pickupLga || matched.lga);
        } else {
          setAddrSchool(OTHER_SCHOOL_OPTION);
          setAddrSchoolCustom(editingProduct.pickupSchool);
          if (editingProduct.pickupLga) setAddrLga(editingProduct.pickupLga);
        }
      } else if (editingProduct.pickupLga) {
        setAddrLga(editingProduct.pickupLga);
      }
      if (editingProduct.schoolAddress) {
        setSchoolAddress(editingProduct.schoolAddress);
      } else if (editingProduct.businessAddress) {
        setSchoolAddress(editingProduct.businessAddress);
      } else if (editingProduct.location && editingProduct.location !== "Online/Remote") {
        setSchoolAddress(editingProduct.location);
      }
      if (editingProduct.schoolLocation) {
        if (POPULAR_SCHOOL_PICKUP_LOCATIONS.includes(editingProduct.schoolLocation)) {
          setSchoolLocationPreset(editingProduct.schoolLocation);
          setSchoolLocationCustom("");
        } else {
          setSchoolLocationPreset("✍️ Other / Custom School Location...");
          setSchoolLocationCustom(editingProduct.schoolLocation);
        }
      }
      if (editingProduct.pickupPolicyAccepted !== undefined) {
        setPickupPolicyAccepted(editingProduct.pickupPolicyAccepted);
      }
    } else if (currentUser) {
      const normalizedUserState =
        currentUser.state && currentUser.state.toLowerCase() === "fct"
          ? "FCT - Abuja"
          : currentUser.state;
      if (normalizedUserState && NIGERIAN_STATES.includes(normalizedUserState)) {
        setAddrState(normalizedUserState);
        const userSchoolMatch = findSchoolByName(currentUser.campus);
        if (userSchoolMatch) {
          setAddrSchool(userSchoolMatch.name);
          setAddrSchoolCustom("");
          setAddrLga(userSchoolMatch.lga);
        } else {
          setAddrSchool("");
          setAddrSchoolCustom("");
          setAddrLga("");
        }
      }
      if (currentUser.deliveryAddress) {
        setSchoolAddress(currentUser.deliveryAddress);
      }
    }
  }, [editingProduct, currentUser]);

  const buildCompiledPickupAddress = React.useCallback(
    (locName: string, rawSchoolAddr: string, pickupSchoolName: string, lgaName: string, stateName: string) => {
      const cleanAddr = rawSchoolAddr.trim();
      const lowerAddr = cleanAddr.toLowerCase();
      const hasSchool = !pickupSchoolName || lowerAddr.includes(pickupSchoolName.toLowerCase());
      const hasState = !stateName || lowerAddr.includes(`${stateName.toLowerCase()} state`);
      const alreadyCompiled =
        Boolean(cleanAddr) &&
        lowerAddr.endsWith("nigeria") &&
        hasSchool &&
        hasState;

      if (alreadyCompiled) {
        return cleanAddr;
      }

      return [
        locName,
        cleanAddr,
        pickupSchoolName,
        lgaName ? `${lgaName} LGA` : "",
        stateName ? `${stateName} State` : "",
        "Nigeria"
      ]
        .filter(Boolean)
        .join(", ");
    },
    []
  );

  // Compile pickup location automatically from structured inputs
  React.useEffect(() => {
    const locName = schoolLocationPreset === "✍️ Other / Custom School Location..."
      ? (schoolLocationCustom || "Campus Area")
      : schoolLocationPreset;
    const baseCompiled = buildCompiledPickupAddress(
      locName,
      "",
      resolvedPickupSchool,
      addrLga,
      addrState
    );
    if (
      lastAutoCompiledAddressRef.current &&
      schoolAddress.trim() === lastAutoCompiledAddressRef.current &&
      baseCompiled &&
      baseCompiled !== lastAutoCompiledAddressRef.current
    ) {
      lastAutoCompiledAddressRef.current = baseCompiled;
      setSchoolAddress(baseCompiled);
      setLocation(baseCompiled);
      return;
    }
    const compiled = buildCompiledPickupAddress(
      locName,
      schoolAddress,
      resolvedPickupSchool,
      addrLga,
      addrState
    );
    if (compiled) {
      setLocation(compiled);
    }
  }, [addrState, addrLga, resolvedPickupSchool, schoolAddress, schoolLocationPreset, schoolLocationCustom, buildCompiledPickupAddress]);

  const compiledLogisticsPickupAddress = React.useMemo(() => {
    const locName = schoolLocationPreset === "✍️ Other / Custom School Location..."
      ? (schoolLocationCustom || "Campus Area")
      : schoolLocationPreset;
    const compiled = buildCompiledPickupAddress(
      locName,
      schoolAddress,
      resolvedPickupSchool,
      addrLga,
      addrState
    );
    return (compiled || location.trim() || currentUser?.deliveryAddress?.trim() || "").slice(0, 300);
  }, [schoolLocationPreset, schoolLocationCustom, schoolAddress, resolvedPickupSchool, addrLga, addrState, location, currentUser?.deliveryAddress, buildCompiledPickupAddress]);

  React.useEffect(() => {
    if (!syncOneDollarAddressWithLogistics) return;
    if (compiledLogisticsPickupAddress && compiledLogisticsPickupAddress !== oneDollarDeliveryNote) {
      setOneDollarDeliveryNote(compiledLogisticsPickupAddress);
    }
  }, [syncOneDollarAddressWithLogistics, compiledLogisticsPickupAddress, oneDollarDeliveryNote]);

  const handleUseLogisticsPickupAddressForOneDollar = () => {
    hasInteractedRef.current = true;
    if (!compiledLogisticsPickupAddress) {
      setOneDollarSyncFeedback("empty");
      return;
    }
    setOneDollarDeliveryNote(compiledLogisticsPickupAddress);
    setSyncOneDollarAddressWithLogistics(true);
    setOneDollarSyncFeedback("synced");
    setTimeout(() => {
      setOneDollarSyncFeedback((prev) => (prev === "synced" ? null : prev));
    }, 3000);
  };

  const [images, setImages] = React.useState<string[]>(editingProduct?.imageUrls || (editingProduct?.imageUrl ? [editingProduct.imageUrl] : []));
  
  // Custom Service Fields
  const [subjectTaught, setSubjectTaught] = React.useState(editingProduct?.subjectTaught || "");
  const [subjectsWithPrices, setSubjectsWithPrices] = React.useState<any[]>(editingProduct?.subjectsWithPrices || [{ name: "", price: "" }]);
  const [certificateUrl, setCertificateUrl] = React.useState(editingProduct?.certificateUrl || "");
  const [pickupCoordinates, setPickupCoordinates] = React.useState<{ lat: number; lng: number } | null>(
    editingProduct?.pickupCoordinates || null
  );

  React.useEffect(() => {
    if (!editingProduct) {
      setBusinessName(
        currentUser?.businessName || 
        currentUser?.storefrontSettings?.businessName || 
        currentUser?.displayName || 
        ""
      );
    }
  }, [currentUser, editingProduct]);

  // Location is pre-filled and compiled coordinates via granular states above

  // Dedicated inputs for specific service types (Dynamic custom inputs)
  const [digitalFormat, setDigitalFormat] = React.useState(editingProduct?.digitalFormat || "GitHub Link / Remote");
  const [portfolioUrl, setPortfolioUrl] = React.useState(editingProduct?.portfolioUrl || "");
  const [eventRadius, setEventRadius] = React.useState(editingProduct?.eventRadius || "10");
  const [setupTime, setSetupTime] = React.useState(editingProduct?.setupTime || "1");
  const [includesEquipment, setIncludesEquipment] = React.useState(editingProduct?.includesEquipment ?? false);
  const [institutionName, setInstitutionName] = React.useState(editingProduct?.institutionName || "");
  const [gradeOrQualification, setGradeOrQualification] = React.useState(editingProduct?.gradeOrQualification || "");
  const [securityDeposit, setSecurityDeposit] = React.useState(editingProduct?.securityDeposit || "0");
  const [rentalDuration, setRentalDuration] = React.useState(editingProduct?.rentalDuration || "1");
  const [rentalDurationUnit, setRentalDurationUnit] = React.useState<"hours" | "days" | "weeks">(editingProduct?.rentalDurationUnit || "days");
  const [latePenalty, setLatePenalty] = React.useState(editingProduct?.latePenalty || "1000");
  const [rentalTerms, setRentalTerms] = React.useState(editingProduct?.rentalTerms || "");

  // Mapped dynamic fields state
  const [techStack, setTechStack] = React.useState(editingProduct?.techStack || "");
  const [preferredTime, setPreferredTime] = React.useState(editingProduct?.preferredTime || "");
  const [preferredVenue, setPreferredVenue] = React.useState(editingProduct?.preferredVenue || "");
  const [laundryPreference, setLaundryPreference] = React.useState(editingProduct?.laundryPreference || "Standard Room Sweep & Dusting");
  const [transitOption, setTransitOption] = React.useState(editingProduct?.transitOption || "On-foot Campus Runner");
  const [coverageArea, setCoverageArea] = React.useState(editingProduct?.coverageArea || "");

  const getComputedServiceType = (): "digital" | "event" | "physical" | "in-person" | "academic" | "rental" | "general" => {
    if (type !== "service") return "general";
    const nameLower = (name || "").toLowerCase().trim();
    const catLower = (category || "").toLowerCase().trim();

    // 1. Digital Services
    if (
      [
        "web", "graphic", "content writing", "social media",
        "digital marketing", "seo services", "copywriting", "blog writing", "cv/resume",
        "coding", "data analysis", "sheets help", "virtual assistant", "voice over", 
        "podcast", "nft design", "ai prompt", "app development", "mobile development",
        "ui/ux", "branding"
      ].some(term => nameLower.includes(term)) ||
      catLower === "tech & digital"
    ) {
      return "digital";
    }

    // 2. Academic & Certified
    if (
      [
        "tutoring", "academic research", "thesis", "writing help", "research assistance", 
        "counseling", "proofreading"
      ].some(term => nameLower.includes(term)) ||
      catLower === "academic & tutoring"
    ) {
      return "academic";
    }

    // 3. Event & Entertainment
    if (
      [
        "event planning", "dj", "sound system", "decor & styling", "mc", "hosting", "acoustics",
        "live band", "photo booth", "props", "backdrops", "videography", "drone", "stage rental", "bouncers",
        "modeling", "modelling", "ushering", "usher", "talent"
      ].some(term => nameLower.includes(term)) ||
      catLower === "events & lifestyle"
    ) {
      return "event";
    }

    // 4. Physical / Cooking / Catering / Handmade
    if (
      [
        "cake", "pastries", "catering", "mocktail", "cocktail", "meal prep", "snacks", "handmade",
        "crafts", "beadwork", "jewelry", "t-shirts", "stickers", "crochet", "knitted", "thrift",
        "skincare", "hair products", "artwork", "paintings"
      ].some(term => nameLower.includes(term)) ||
      catLower === "catering & cooking" ||
      catLower === "food & drinks"
    ) {
      return "physical";
    }

    // 5. Rental & Booking
    if (
      [
        "rental", "booking", "sublet", "hostel hunting"
      ].some(term => nameLower.includes(term)) ||
      catLower === "real estate & housing"
    ) {
      return "rental";
    }

    // 6. In-Person & Location
    if (
      [
        "cleaning", "laundry", "repairs", "hairdressing", "makeup", "barbering", "shoe making",
        "carpentry", "electrical", "plumbing", "fumigation", "personal training", "hairstyling", "interior design", "nail tech"
      ].some(term => nameLower.includes(term)) ||
      catLower === "home & personal care" ||
      catLower === "cleaning & laundry" ||
      catLower === "handyman services"
    ) {
      return "in-person";
    }

    return "general";
  };
  
  const [loading, setLoading] = React.useState(false);
  const [loadingMessage, setLoadingMessage] = React.useState<string | null>(null);
  const [aiLoading, setAiLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);
  const [newProductId, setNewProductId] = React.useState<string | null>(null);
  const [lastCreatedProduct, setLastCreatedProduct] = React.useState<any>(null);
  const [menuItems, setMenuItems] = React.useState<any[]>(editingProduct?.menuItems || []);

  // Keep form step, stock focus, and product fields synchronized whenever editing target or refill trigger updates
  React.useEffect(() => {
    if (initialFormStep) {
      setFormStep(initialFormStep);
    } else if (!editingProduct) {
      setFormStep("details");
    }
  }, [initialFormStep, editNavTrigger]);

  React.useEffect(() => {
    if (focusField === "stock" && formStep === "pricing") {
      const timer = setTimeout(() => {
        if (stockInputRef.current) {
          stockInputRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
          stockInputRef.current.focus();
          stockInputRef.current.select?.();
        }
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [focusField, formStep, editNavTrigger]);

  React.useEffect(() => {
    if (!editingProduct) return;
    const draftFlag = editingProduct.isDraft === true || editingProduct.status === "draft";
    setType(editingProduct.type || "good");
    setName(editingProduct.name === "Untitled Draft" ? "" : (editingProduct.name || ""));
    setBusinessName(
      editingProduct.businessName ||
      currentUser?.businessName ||
      currentUser?.storefrontSettings?.businessName ||
      ""
    );
    setDescription(editingProduct.description || "");
    setPrice(
      editingProduct.price !== undefined && editingProduct.price !== null && Number(editingProduct.price) > 0
        ? editingProduct.price.toString()
        : (!draftFlag && editingProduct.price === 0 ? "0" : "")
    );
    setCategory(editingProduct.category || (editingProduct.type === "service" ? "" : "Electronics"));
    setStock(editingProduct.stock !== undefined && editingProduct.stock !== null ? editingProduct.stock.toString() : "1");
    setPricingType(editingProduct.pricingType || "fixed");
    setCondition(editingProduct.condition || "new");
    setDeliveryOptions({
      delivery: editingProduct.deliveryOptions?.delivery ?? true,
      pickup: editingProduct.deliveryOptions?.pickup ?? true,
      deliveryPrice: 0
    });
    setDeliveryTime(editingProduct.deliveryTime?.toString() || "1");
    setDeliveryTimeUnit(editingProduct.deliveryTimeUnit || "days");
    setLocation(editingProduct.location || "");
    setDiscountPercent(editingProduct.discountPercent?.toString() || "");
    setPromoCode(editingProduct.promoCode || "");
    setPriceBefore(editingProduct.priceBefore?.toString() || "");
    setCollectionType(editingProduct.collectionType || "");
    setManualBusinessAddress(editingProduct.businessAddress || "");
    setImages(editingProduct.imageUrls || (editingProduct.imageUrl ? [editingProduct.imageUrl] : []));
    setMenuItems(editingProduct.menuItems || []);
    setError(null);
  }, [editingProduct?.id, editNavTrigger]);
  const isFoodAndDrinks = category === "Food & Drinks" || category === "Catering & Cooking" || [
    "food", "drink", "catering", "cooking", "cake", "pastries", "mocktail", "cocktail", "meal prep", "snacks", "small chops", "puff puff", "shawarma", "burger", "pizza"
  ].some(term => (name || "").toLowerCase().includes(term) || (customServiceName || "").toLowerCase().includes(term));

  const parsedSellingPriceNgn = parseFloat(price);
  const isOneDollarEligibleItem =
    type === "good" &&
    !isFoodAndDrinks &&
    category !== "Logistics & Errands" &&
    category !== "Logistics";
  const oneDollarCeilingNgn = oneDollarRate?.oneDollarNgnPrice || 0;
  const isPriceInOneDollarRange = Boolean(
    isOneDollarEligibleItem &&
    Number.isFinite(parsedSellingPriceNgn) &&
    parsedSellingPriceNgn > 0 &&
    oneDollarCeilingNgn > 0 &&
    parsedSellingPriceNgn <= oneDollarCeilingNgn
  );
  const computedOneDollarUsd = React.useMemo(() => {
    if (!isPriceInOneDollarRange || !oneDollarRate?.rate) return null;
    return clampOneDollarUsd(parsedSellingPriceNgn / oneDollarRate.rate);
  }, [isPriceInOneDollarRange, parsedSellingPriceNgn, oneDollarRate?.rate]);

  React.useEffect(() => {
    if (!isPriceInOneDollarRange && addToOneDollar) {
      setAddToOneDollar(false);
    }
  }, [isPriceInOneDollarRange, addToOneDollar]);

  const SERVICE_OPTIONS = [
    "Graphic Design", "Tutoring", "Cleaning", "Delivery", "Repairs", "Hairdressing", 
    "Makeup Artistry", "Photography", "Catering", "Food & Drinks", "Laundry", "Tailoring/Fashion Design", 
    "Web Development", "Content Writing", "Social Media Management", "Printing/Photocopying", 
    "Modeling", "Barbering", "Shoe Making/Repair", "Academic Research", "Event Planning", "Hostel Hunting",
    "Gas Refilling", "Carpentry", "Electrical Works", "Plumbing", "Fumigation", "Personal Training",
    "DJ & Sound System", "Event Decor & Styling", "MC & Event Hosting", "Cake Baking & Pastries", 
    "Mocktail & Cocktail Bar", "Tents, Chairs & Stage Rental", "Event Security & Bouncers", 
    "Live Band & Acoustic Performance", "Photo Booth Rental", "Party Props & Backdrops", 
    "Videography & Drone Coverage", "Other"
  ];

  const HOME_SERVICE_REQUIRED = [
    "Cleaning", "Repairs", "Hairdressing", "Makeup Artistry", "Catering", "Food & Drinks", "Laundry", 
    "Tailoring/Fashion Design", "Barbering", "Photography", "Carpentry", "Electrical Works", "Plumbing", "Fumigation"
  ];

  const GOODS_CATEGORIES = [
    "Electronics", "Textbooks", "Clothing", "Furniture", "Beauty & Health",
    "Shoes & Bags", "Phones & Accessories", "Computers & Gadgets", "Musical Instruments", 
    "Sports & Outdoors", "Stationery & Art Supplies", "Home Appliances", "Collectibles & Art",
    "Other"
  ];

  const SERVICE_CATEGORIES = [
    "Creative & Design", "Academic & Tutoring", "Home & Personal Care", "Tech & Digital", 
    "Logistics & Errands", "Real Estate & Housing", "Handyman Services",
    "Tailoring & Fashion", "Cleaning & Laundry", "Photography & Video", "Catering & Cooking",
    "Other"
  ];

  const [customCategory, setCustomCategory] = React.useState("");
  const [showOtherCategoryInput, setShowOtherCategoryInput] = React.useState(false);

  // Auto-map custom service name to existing if it matches
  React.useEffect(() => {
    if (type === "service" && name === "Other" && customServiceName) {
      const matched = SERVICE_OPTIONS.find(s => s.toLowerCase() === customServiceName.trim().toLowerCase());
      if (matched && matched !== "Other") {
        setName(matched);
        setCustomServiceName("");
      }
    }
  }, [customServiceName, name, type]);

  // Auto-map custom category to existing if it matches
  React.useEffect(() => {
    if (showOtherCategoryInput && customCategory) {
      const allOptions = type === "good" ? GOODS_CATEGORIES : SERVICE_CATEGORIES;
      const matched = allOptions.find(cat => cat.toLowerCase() === customCategory.trim().toLowerCase());
      if (matched && matched !== "Other") {
        setCategory(matched);
        setCustomCategory("");
        setShowOtherCategoryInput(false);
      }
    }
  }, [customCategory, type, showOtherCategoryInput]);

  // Sync category and clean name/custom service fields when type changes to prevent duplicate value issues
  React.useEffect(() => {
    if (!editingProduct) {
      if (type === "good") {
        setCategory("Electronics");
        setName("");
      } else {
        setCategory("");
        setName("");
      }
    }
  }, [type, editingProduct]);

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      setLoading(true);
      try {
        const newImages: string[] = [];
        for (let i = 0; i < files.length; i++) {
          const base64 = await compressImage(files[i]);
          newImages.push(base64);
        }
        setImages(prev => [...prev, ...newImages].slice(0, 5)); // Limit to 5 images
      } catch (error) {
        console.error("Error compressing image:", error);
        alert("Failed to process image. Please try a different one.");
      } finally {
        setLoading(false);
      }
    }
  };

  const removeImage = (index: number) => {
    setImages(prev => prev.filter((_, i) => i !== index));
  };

  const generateAIDescription = async () => {
    if (!name || name.length < 3) {
      setError("Please enter a product name first to generate a description.");
      return;
    }

    setAiLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/gemini/generate-description", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, type, category })
      });
      const data = await res.json();
      if (data.description) {
        setDescription(data.description);
      }
    } catch (err: any) {
      console.error("AI Generation Error:", err);
      setError("Failed to generate AI description. Please try again.");
    } finally {
      setAiLoading(false);
    }
  };

  const buildProductPayload = (asDraft: boolean, productId: string) => {
    const finalSchoolLocation = schoolLocationPreset === "✍️ Other / Custom School Location..."
      ? schoolLocationCustom.trim()
      : schoolLocationPreset;

    const computedPickupAddress = buildCompiledPickupAddress(
      finalSchoolLocation,
      schoolAddress,
      resolvedPickupSchool,
      addrLga,
      addrState
    );

    const finalLocation = computedPickupAddress || location.trim() || currentUser?.campus || "Campus / Remote";
    const resolvedName = ((isFoodAndDrinks || name === "Other") ? (customServiceName || name) : name).trim();
    const safeName = (asDraft ? (resolvedName || "Untitled Draft") : resolvedName).slice(0, 200);
    const resolvedCategory = (category === "Other" ? (customCategory || "Other") : category) || (type === "service" ? "Other" : "Electronics");
    const finalImages = isFoodAndDrinks
      ? (images.length > 0 ? images : menuItems.map(m => m.imageUrl).filter(Boolean))
      : images;

    const computedServiceType = getComputedServiceType();
    const parsedStockValue = type === "service" ? 999999 : Math.max(0, parseInt(stock, 10) || 0);

    const fallbackImageUrl = asDraft
      ? (finalImages[0] || "")
      : ((type === "good" || isFoodAndDrinks || type === "service")
          ? (finalImages[0] || `https://picsum.photos/seed/${(safeName || "listing").replace(/\s/g, "")}/400/400`)
          : "");
    const fallbackImageUrls = asDraft
      ? finalImages
      : ((type === "good" || isFoodAndDrinks || type === "service")
          ? (finalImages.length > 0 ? finalImages : [`https://picsum.photos/seed/${(safeName || "listing").replace(/\s/g, "")}/400/400`])
          : []);

    const payload: any = {
      id: productId,
      type,
      name: safeName,
      businessName:
        businessName.trim() ||
        currentUser?.businessName ||
        currentUser?.storefrontSettings?.businessName ||
        currentUser?.displayName ||
        "Campus Store",
      description: (description || "").slice(0, 5000),
      price: Math.max(0, parseFloat(price) || 0),
      category: resolvedCategory,
      stock: parsedStockValue,
      initialStock: parsedStockValue,
      condition,
      isDraft: asDraft,
      status: asDraft ? "draft" : (type === "good" && !isFoodAndDrinks && parsedStockValue <= 0 ? "inactive" : "active"),
      outOfStockAt: asDraft
        ? (editingProduct?.outOfStockAt || null)
        : (parsedStockValue > 0 || type === "service" || isFoodAndDrinks
            ? null
            : (editingProduct?.outOfStockAt || new Date().toISOString())),
      isArchived: false,
      isDeleted: false,
      updatedAt: new Date().toISOString(),
      publicContact: null,

      // Dynamic Fields Metadata
      subjectTaught: category === "Academic & Tutoring" ? subjectTaught : null,
      subjectsWithPrices: category === "Academic & Tutoring" ? subjectsWithPrices : null,
      certificateUrl: type === "service" ? (certificateUrl || null) : null,
      pickupCoordinates: null,
      deliveryOptions: type === "good" ? {
        delivery: !!deliveryOptions.delivery,
        pickup: !!deliveryOptions.pickup,
        deliveryPrice: 0
      } : (computedServiceType === "digital" ? {
        delivery: false,
        pickup: false,
        deliveryPrice: 0
      } : computedServiceType === "event" ? {
        delivery: false,
        pickup: true,
        deliveryPrice: 0
      } : {
        delivery: !!deliveryOptions.delivery,
        pickup: true,
        deliveryPrice: 0
      }),
      // Structured Campus Pickup Fields
      pickupState: addrState || null,
      pickupLga: addrLga || null,
      schoolAddress: schoolAddress.trim() || null,
      schoolLocation: finalSchoolLocation || null,
      pickupPolicyAccepted: !!pickupPolicyAccepted,
      addToOneDollar: Boolean(addToOneDollar && isPriceInOneDollarRange),
      oneDollarDeliveryNote: oneDollarDeliveryNote.trim().slice(0, 300) || null,
      logisticsType,
      logisticsCompanyId: logisticsType === "registered" ? selectedLogisticsCompanyId : null,
      logisticsCompanyName: logisticsType === "registered" ? (allLogisticsCompanies.find(c => c.id === selectedLogisticsCompanyId)?.companyName || null) : null,
      deliveryTime: Math.max(1, parseInt(deliveryTime, 10) || 1),
      deliveryTimeUnit,
      location: computedServiceType === "digital" ? "Online/Remote" : finalLocation,
      imageUrl: fallbackImageUrl,
      imageUrls: fallbackImageUrls,
      menuItems: (isFoodAndDrinks || type === "service") ? menuItems : [],
      sellerId: auth.currentUser?.uid || currentUser?.uid || "",
      sellerName: currentUser?.displayName || auth.currentUser?.displayName || "Campus Seller",
      sellerVerified: calculateVendorProfileProgress(currentUser).isFullyComplete,
      createdAt: editingProduct?.createdAt || draftCreatedAtRef.current,
      isHibernated: false,
      serialNumber: editingProduct?.serialNumber || draftSerialRef.current,

      // Discount, promo and custom inputs
      discountPercent: parseFloat(discountPercent) || 0,
      promoCode: promoCode.trim(),
      priceBefore: parseFloat(priceBefore) || 0,
      collectionType: collectionType.trim(),
      businessAddress: manualBusinessAddress.trim(),
      pickupSchool: resolvedPickupSchool || currentUser?.campus || finalSchoolLocation || null,

      // Dynamic Specific Fields
      digitalFormat: computedServiceType === "digital" ? digitalFormat : null,
      portfolioUrl: computedServiceType === "digital" ? portfolioUrl : null,
      eventRadius: computedServiceType === "event" ? eventRadius : null,
      setupTime: computedServiceType === "event" ? setupTime : null,
      includesEquipment: computedServiceType === "event" ? includesEquipment : null,
      institutionName: computedServiceType === "academic" ? institutionName : null,
      gradeOrQualification: computedServiceType === "academic" ? gradeOrQualification : null,
      securityDeposit: computedServiceType === "rental" ? securityDeposit : null,
      rentalDuration: computedServiceType === "rental" ? rentalDuration : null,
      rentalDurationUnit: computedServiceType === "rental" ? rentalDurationUnit : null,
      latePenalty: computedServiceType === "rental" ? latePenalty : null,
      rentalTerms: computedServiceType === "rental" ? rentalTerms : null,

      // Mapped Dynamic Fields configuration
      techStack: category === "Tech & Digital" || category === "Web Development" ? techStack : null,
      preferredTime: category === "Cleaning & Laundry" || category === "Home Cleaning" || category === "Home & Personal Care" ? preferredTime : null,
      preferredVenue: category === "Home & Personal Care" ? preferredVenue : null,
      laundryPreference: category === "Cleaning & Laundry" || category === "Home Cleaning" ? laundryPreference : null,
      transitOption: category === "Logistics & Errands" ? transitOption : null,
      coverageArea: category === "Logistics & Errands" ? coverageArea : null
    };

    if (type === "service") {
      payload.pricingType = pricingType;
    }

    return payload;
  };

  const validatePublicListingInputs = (): { step: "details" | "pricing" | "logistics"; message: string; detectedTypes: string[] } | null => {
    const detailsFields: Record<string, string> = {
      "Business Name / Brand": businessName,
      "Product / Service Name": name,
      "Custom Service / Menu Name": customServiceName,
      "Description": description,
      "Custom Category": customCategory,
      "Tech Stack": techStack,
      "Digital Delivery Format": digitalFormat,
      "Portfolio Link / Sample": portfolioUrl,
      "Preferred Time": preferredTime,
      "Preferred Venue": preferredVenue,
      "Coverage Area": coverageArea,
      "Institution Name": institutionName,
      "Qualification / Grade": gradeOrQualification,
      "Subject Taught": subjectTaught,
      "Rental Terms": rentalTerms,
      "Credential / Certificate": certificateUrl && !certificateUrl.startsWith("data:") ? certificateUrl : ""
    };

    const detailsCheck = scanPublicFieldsForContactInfo(detailsFields);
    if (detailsCheck.isBlocked) {
      return {
        step: "details",
        message: `${PUBLIC_CONTACT_POLICY_ERROR} (${detailsCheck.reason || "Contact or social info detected."})`,
        detectedTypes: detailsCheck.detectedTypes
      };
    }

    const pricingFields: Record<string, string> = {
      "Offer / Promo Code": promoCode,
      "Promo or Collection Type": collectionType,
      "One Dollar Delivery Notice": oneDollarDeliveryNote
    };
    menuItems.forEach((item, idx) => {
      pricingFields[`Menu / Service Option #${idx + 1} Name`] = item?.name || "";
      pricingFields[`Menu / Service Option #${idx + 1} Details`] = item?.measureAmountDetail || "";
    });
    const pricingCheck = scanPublicFieldsForContactInfo(pricingFields);
    if (pricingCheck.isBlocked) {
      return {
        step: "pricing",
        message: `${PUBLIC_CONTACT_POLICY_ERROR} (${pricingCheck.reason || "Contact or social info detected."})`,
        detectedTypes: pricingCheck.detectedTypes
      };
    }

    const logisticsFields: Record<string, string> = {
      "Custom School Name": addrSchoolCustom,
      "Custom School Area": schoolLocationCustom,
      "Address in the School": schoolAddress,
      "Studio / Meetup Location": location,
      "Business Address": manualBusinessAddress
    };
    const logisticsCheck = scanPublicFieldsForContactInfo(logisticsFields);
    if (logisticsCheck.isBlocked) {
      return {
        step: "logistics",
        message: `${PUBLIC_CONTACT_POLICY_ERROR} (${logisticsCheck.reason || "Contact or social info detected."})`,
        detectedTypes: logisticsCheck.detectedTypes
      };
    }

    return null;
  };

  const stripUndefinedDeep = (input: any): any => {
    if (Array.isArray(input)) {
      return input.map((item) => stripUndefinedDeep(item)).filter((item) => item !== undefined);
    }
    if (input !== null && typeof input === "object") {
      const cleaned: Record<string, any> = {};
      Object.entries(input).forEach(([k, v]) => {
        if (v !== undefined) {
          cleaned[k] = stripUndefinedDeep(v);
        }
      });
      return cleaned;
    }
    return input;
  };

  const revealError = (msg: string) => {
    setError(msg);
    setTimeout(() => {
      (bottomErrorRef.current || topErrorRef.current)?.scrollIntoView({
        behavior: "smooth",
        block: "center"
      });
    }, 60);
  };

  const persistDraftDocument = async (redirectOnSuccess: boolean) => {
    if (!auth.currentUser) {
      if (redirectOnSuccess) {
        revealError("Please wait until you are signed in before saving a draft.");
      }
      return;
    }
    const contactViolation = validatePublicListingInputs();
    if (contactViolation) {
      if (redirectOnSuccess) {
        setFormStep(contactViolation.step);
        revealError(`🚫 ${contactViolation.message}`);
        void logBlockedAttempt({
          senderId: auth.currentUser.uid,
          senderName: currentUser?.displayName || "Seller",
          messageType: "text",
          contentSnippet: contactViolation.message.slice(0, 120),
          detectedTypes: contactViolation.detectedTypes,
          reason: contactViolation.message,
          status: "blocked"
        });
      }
      return;
    }
    if (redirectOnSuccess) {
      setSavingDraft(true);
      setError(null);
    }
    try {
      const targetId = activeDraftIdRef.current || (isEditingExistingDraft ? editingProduct.id : null) || doc(collection(db, "products")).id;
      activeDraftIdRef.current = targetId;
      const draftRef = doc(db, "products", targetId);
      const rawDraftData = buildProductPayload(true, targetId);
      const draftData = stripUndefinedDeep({
        ...rawDraftData,
        sellerId: auth.currentUser.uid,
        createdAt: editingProduct?.createdAt || draftCreatedAtRef.current || new Date().toISOString()
      });
      await setDoc(draftRef, draftData, { merge: true });
      void upsertSellerProductsMirror({
        products: [draftData as Product],
        sellerProfile: currentUser || undefined,
      });
      if (redirectOnSuccess) {
        isPublishedRef.current = true; // prevent duplicate unmount save after manual save & leave
        onDraftUpserted?.(draftData);
        onDraftSaved?.();
      }
    } catch (err) {
      console.warn("Failed to save draft:", err);
      if (isFirestoreQuotaError(err)) {
        const fallbackTargetId = activeDraftIdRef.current || (isEditingExistingDraft ? editingProduct?.id : null) || doc(collection(db, "products")).id;
        activeDraftIdRef.current = fallbackTargetId;
        const localDraftData = stripUndefinedDeep({
          ...buildProductPayload(true, fallbackTargetId),
          sellerId: auth.currentUser?.uid || currentUser?.uid || "",
          createdAt: editingProduct?.createdAt || draftCreatedAtRef.current || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          syncPending: true,
        });
        await upsertSellerProductsMirror({
          products: [localDraftData as Product],
          sellerProfile: currentUser || undefined,
        });
        onDraftUpserted?.(localDraftData as Product);
        if (redirectOnSuccess) {
          isPublishedRef.current = true;
          notifyFirestoreQuotaExceeded(`products/${fallbackTargetId}`);
          onDraftSaved?.();
        }
        return;
      }
      if (redirectOnSuccess) {
        revealError(getFirestoreErrorMessage(err) || "Could not save draft. Please try again.");
      }
    } finally {
      if (redirectOnSuccess) {
        setSavingDraft(false);
      }
    }
  };

  const handleSaveAsDraft = async () => {
    await persistDraftDocument(true);
  };

  const handleDiscardDraft = async () => {
    isDiscardedRef.current = true;
    const targetId = activeDraftIdRef.current || (isEditingExistingDraft ? editingProduct?.id : null);
    if (targetId && auth.currentUser) {
      setSavingDraft(true);
      try {
        await deleteDoc(doc(db, "products", targetId));
      } catch (err) {
        console.error("Error deleting draft:", err);
      } finally {
        setSavingDraft(false);
      }
    }
    onDraftDiscarded?.();
  };

  const latestAutoSaveFnRef = React.useRef<() => void>(() => {});
  latestAutoSaveFnRef.current = () => {
    if (!auth.currentUser || isEditingPublished || isPublishedRef.current || isDiscardedRef.current) {
      return;
    }
    const hasMeaningfulContent = Boolean(
      name.trim() ||
      customServiceName.trim() ||
      description.trim() ||
      (parseFloat(price) > 0) ||
      priceBefore.trim() ||
      promoCode.trim() ||
      collectionType.trim() ||
      manualBusinessAddress.trim() ||
      images.length > 0 ||
      menuItems.length > 0 ||
      subjectTaught.trim() ||
      techStack.trim() ||
      portfolioUrl.trim() ||
      preferredTime.trim() ||
      preferredVenue.trim() ||
      coverageArea.trim() ||
      institutionName.trim() ||
      gradeOrQualification.trim() ||
      rentalTerms.trim()
    );
    if (!isEditingExistingDraft && (!hasInteractedRef.current || !hasMeaningfulContent)) {
      return;
    }
    if (isEditingExistingDraft && !hasInteractedRef.current) {
      return;
    }
    void persistDraftDocument(false);
  };

  React.useEffect(() => {
    return () => {
      latestAutoSaveFnRef.current?.();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;

    const isSellerEmailVerified = Boolean(
      auth.currentUser.emailVerified || currentUser?.emailVerified || currentUser?.isVerified
    );
    if (auth.currentUser && !isSellerEmailVerified) {
      revealError("Email Verification Required: Please verify your email address before publishing products or services. You can still click 'Save as Draft' for now.");
      setLoading(false);
      setLoadingMessage(null);
      return;
    }

    const contactViolation = validatePublicListingInputs();
    if (contactViolation) {
      setFormStep(contactViolation.step);
      revealError(`🚫 ${contactViolation.message}`);
      setLoading(false);
      setLoadingMessage(null);
      void logBlockedAttempt({
        senderId: auth.currentUser.uid,
        senderName: currentUser?.displayName || "Seller",
        messageType: "text",
        contentSnippet: contactViolation.message.slice(0, 120),
        detectedTypes: contactViolation.detectedTypes,
        reason: contactViolation.message,
        status: "blocked"
      });
      return;
    }

    const targetName = ((isFoodAndDrinks || name === "Other") ? (customServiceName || name) : name).trim();
    if (!targetName || targetName === "Other" || targetName === "Untitled Draft") {
      setFormStep("details");
      revealError("Please enter a valid product or service name in Details before publishing.");
      setLoading(false);
      setLoadingMessage(null);
      return;
    }

    if (!description.trim()) {
      setFormStep("details");
      revealError("Please enter a description for your listing in Details before publishing.");
      setLoading(false);
      setLoadingMessage(null);
      return;
    }

    if (type === "service" && !category) {
      setFormStep("pricing");
      revealError("Please select a category for your service before publishing.");
      setLoading(false);
      setLoadingMessage(null);
      return;
    }

    if (!isFoodAndDrinks && (!price.trim() || isNaN(parseFloat(price)) || parseFloat(price) < 0)) {
      setFormStep("pricing");
      revealError("Please enter a valid selling price in Pricing before publishing.");
      setLoading(false);
      setLoadingMessage(null);
      return;
    }

    if (deliveryOptions.delivery && logisticsType === "registered" && !selectedLogisticsCompanyId) {
      setFormStep("logistics");
      revealError("Please select a registered logistics partner from the options.");
      setLoading(false);
      setLoadingMessage(null);
      return;
    }

    // At least one fulfillment method must be selected for goods
    if (type === "good") {
      if (!deliveryOptions.delivery && !deliveryOptions.pickup) {
        setFormStep("logistics");
        revealError("Please select at least one fulfillment option: Logistics Delivery or Campus Pickup.");
        setLoading(false);
        setLoadingMessage(null);
        return;
      }
      if (deliveryOptions.pickup) {
        if (!addrState) {
          setFormStep("logistics");
          revealError("Please select the State for campus pickup.");
          setLoading(false);
          setLoadingMessage(null);
          return;
        }
        if (!resolvedPickupSchool) {
          setFormStep("logistics");
          revealError("Please select or enter the School / Campus for pickup.");
          setLoading(false);
          setLoadingMessage(null);
          return;
        }
        if (!addrLga) {
          setFormStep("logistics");
          revealError("Please select the Local Government Area (LGA) for campus pickup.");
          setLoading(false);
          setLoadingMessage(null);
          return;
        }
        const finalSchoolLoc = schoolLocationPreset === "✍️ Other / Custom School Location..." 
          ? schoolLocationCustom.trim() 
          : schoolLocationPreset;
        if (!finalSchoolLoc) {
          setFormStep("logistics");
          revealError("Please select or enter the specific campus location for pickup (e.g., School Main Gate, SUB).");
          setLoading(false);
          setLoadingMessage(null);
          return;
        }
        if (!schoolAddress.trim()) {
          setFormStep("logistics");
          revealError("Please enter the specific campus address/hall/department for pickup.");
          setLoading(false);
          setLoadingMessage(null);
          return;
        }
        if (!pickupPolicyAccepted) {
          setFormStep("logistics");
          revealError("You must acknowledge and accept the Campus Pickup Safety & Liability Policy before publishing this item.");
          setLoading(false);
          setLoadingMessage(null);
          return;
        }
      }
    }

    const pNow = parseFloat(price);
    const pBefore = parseFloat(priceBefore);
    if (!isNaN(pBefore) && pBefore > 0 && !isNaN(pNow) && pBefore < pNow) {
      setFormStep("pricing");
      revealError(`Price Before (₦${priceBefore}) cannot be lower than Price Now (₦${price}). Original price must be higher than current price.`);
      setLoading(false);
      setLoadingMessage(null);
      return;
    }

    setLoading(true);
    setLoadingMessage("AI Verifying compliance & Google search matching...");
    setError(null);
    setSuccessMessage(null);

    try {
      const targetImage = images[0] || null;

      const valResponse = await fetch("/api/gemini/validate-product", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          productName: targetName,
          productType: type,
          productCategory: category,
          productImage: targetImage
        })
      });

      if (valResponse.ok) {
        const valResult = await valResponse.json();
        if (valResult.success && !valResult.isValid) {
          if (valResult.isIllegalOrInappropriate) {
            revealError(`🚫 Listing Restricted: ${valResult.reason || "This product violates safety, compliance or campus community guidelines."}`);
            setLoading(false);
            setLoadingMessage(null);
            return;
          } else if (!valResult.exists) {
            revealError(`🚫 Verification Failed: "${targetName}" does not exist in our Google search indexes. Please verify the spelling or name.`);
            setLoading(false);
            setLoadingMessage(null);
            return;
          } else if (!valResult.imageMatches) {
            revealError(`🚫 Image Mismatch: The provided picture does not match the product name "${targetName}" or was not found on Google. Please upload a real, accurate picture.`);
            setLoading(false);
            setLoadingMessage(null);
            return;
          } else {
            revealError(`🚫 Verification Failed: ${valResult.reason || "Google search verification failed."}`);
            setLoading(false);
            setLoadingMessage(null);
            return;
          }
        }
      }
    } catch (valErr) {
      console.warn("AI verification error, continuing gracefully:", valErr);
    }

    setLoadingMessage("Publishing listing to campus marketplace...");
    try {
      const targetId =
        activeDraftIdRef.current ||
        (editingProduct ? editingProduct.id : null) ||
        doc(collection(db, "products")).id;
      const productRef = doc(db, "products", targetId);
      const productId = productRef.id;
      const productData = stripUndefinedDeep(buildProductPayload(false, productId));

      await setDoc(productRef, productData, { merge: true });
      isPublishedRef.current = true;
      activeDraftIdRef.current = null;
      void upsertSellerProductsMirror({
        products: [productData as Product],
        sellerProfile: currentUser || undefined,
      });

      let publishedToOneDollar = false;
      const sellerUid = auth.currentUser?.uid || currentUser?.uid || "";
      if (
        sellerUid &&
        addToOneDollar &&
        isPriceInOneDollarRange &&
        computedOneDollarUsd !== null &&
        currentUser?.oneDollarSuspended !== true &&
        existingOneDollarListing?.status !== "rejected"
      ) {
        const listingId = `odl_${productId}`;
        const nowIso = new Date().toISOString();
        const listingPayload: Record<string, any> = {
          id: listingId,
          productId,
          sellerId: sellerUid,
          sellerName: currentUser?.displayName || auth.currentUser?.displayName || "Vendor",
          storeName:
            productData.businessName ||
            currentUser?.businessName ||
            currentUser?.storefrontSettings?.businessName ||
            currentUser?.displayName ||
            "Campus Store",
          sellerVerified: calculateVendorProfileProgress(currentUser).isFullyComplete,
          productName: productData.name,
          description: productData.description || "",
          category: productData.category || "Other",
          condition: productData.condition || "new",
          imageUrl: productData.imageUrl || "",
          imageUrls: productData.imageUrls || [],
          stock: Number(productData.stock || 0),
          campus: currentUser?.campus || productData.pickupSchool || "",
          location: productData.location || currentUser?.deliveryAddress || "",
          price: Number(productData.price || 0),
          usdPrice: computedOneDollarUsd,
          status: "approved",
          isActive: true,
          approvedAt: nowIso,
          approvedBy: "Seller Direct",
          deliveryNotice:
            oneDollarDeliveryNote.trim().slice(0, 300) ||
            "Delivery or campus pickup arranged directly with the vendor.",
          createdAt: existingOneDollarListing?.createdAt || nowIso,
          updatedAt: nowIso
        };
        await setDoc(doc(db, "oneDollarListings", listingId), listingPayload, { merge: true });
        publishedToOneDollar = true;
      } else if (
        !addToOneDollar &&
        existingOneDollarListing &&
        existingOneDollarListing.status === "approved" &&
        existingOneDollarListing.isActive
      ) {
        await updateDoc(doc(db, "oneDollarListings", `odl_${productId}`), {
          status: "deactivated",
          isActive: false,
          updatedAt: new Date().toISOString()
        }).catch(() => {});
      }
      setAddedToOneDollarSuccess(publishedToOneDollar);

      const sellerEmailAddr = currentUser?.email || auth.currentUser?.email || "";
      if (!isEditingPublished) {
        void triggerTemplatedEmail({
          templateId: "seller_product_published",
          recipientEmail: sellerEmailAddr,
          recipientUserId: auth.currentUser?.uid,
          recipientRole: "seller",
          variables: {
            seller_name: currentUser?.displayName || "Campus Merchant",
            store_name: productData.businessName || currentUser?.businessName || "Your Store",
            product_name: productData.name,
            product_price: `NGN ${Number(productData.price || 0).toLocaleString()}`,
            stock_remaining: `${productData.stock} units`
          },
          idempotencyKey: `product_published_${productId}`
        });
        void notifyProductLifecycleChange({
          productId,
          productName: productData.name,
          sellerId: sellerUid,
          sellerEmail: sellerEmailAddr,
          sellerName: currentUser?.displayName || "Campus Merchant",
          storeName: productData.businessName || currentUser?.businessName || "Your Store",
          price: Number(productData.price || 0),
          stock: Number(productData.stock || 0),
          initialStock: Number(productData.initialStock || productData.stock || 0),
          status: productData.status || "active",
          isHibernated: false,
          isDeleted: false,
          isNewPublish: true,
          eventType: "seller_edit"
        });
      } else {
        const changedFields: string[] = [];
        if ((editingProduct?.name || "") !== (productData.name || "")) changedFields.push("title");
        if (Number(editingProduct?.price || 0) !== Number(productData.price || 0)) {
          changedFields.push(`price (NGN ${Number(productData.price || 0).toLocaleString()})`);
        }
        if (Number(editingProduct?.stock ?? 0) !== Number(productData.stock ?? 0)) {
          changedFields.push(`stock (${productData.stock} units)`);
        }
        if ((editingProduct?.description || "") !== (productData.description || "")) changedFields.push("description");
        if ((editingProduct?.location || "") !== (productData.location || "")) changedFields.push("location");

        void notifyProductLifecycleChange({
          productId,
          productName: productData.name,
          sellerId: sellerUid,
          sellerEmail: sellerEmailAddr,
          sellerName: currentUser?.displayName || "Campus Merchant",
          storeName: productData.businessName || currentUser?.businessName || "Your Store",
          previousPrice: editingProduct?.price !== undefined ? Number(editingProduct.price) : undefined,
          price: Number(productData.price || 0),
          previousStock: editingProduct?.stock !== undefined ? Number(editingProduct.stock) : undefined,
          stock: Number(productData.stock || 0),
          initialStock: Number(productData.initialStock || productData.stock || 0),
          previousStatus: editingProduct?.status || "active",
          status: productData.status || "active",
          previousIsHibernated: Boolean(editingProduct?.isHibernated),
          isHibernated: false,
          isDeleted: false,
          isNewPublish: false,
          eventType: "seller_edit",
          updatedFieldsSummary:
            changedFields.length > 0
              ? `Updated ${changedFields.join(", ")}`
              : "Product details updated by seller"
        });
      }
      setLastCreatedProduct(productData);
      setNewProductId(productId);
      setSuccessMessage(
        publishedToOneDollar
          ? "🎉 Congratulations! Your listing is live on Shopiversity and directly added to the One Dollar section!"
          : "🎉 Congratulations! Your listing is now live on the marketplace."
      );
    } catch (error) {
      console.warn("Submission error:", error);
      if (isFirestoreQuotaError(error)) {
        const targetId =
          activeDraftIdRef.current ||
          (editingProduct ? editingProduct.id : null) ||
          doc(collection(db, "products")).id;
        const mirrorData = stripUndefinedDeep({
          ...buildProductPayload(false, targetId),
          sellerId: auth.currentUser?.uid || currentUser?.uid || "",
          createdAt: editingProduct?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          syncPending: true,
        });
        const mirrorResult = await upsertSellerProductsMirror({
          products: [mirrorData as Product],
          sellerProfile: currentUser || undefined,
        });
        if (mirrorResult.ok) {
          isPublishedRef.current = true;
          activeDraftIdRef.current = null;
          onDraftUpserted?.(mirrorData as Product);
          setLastCreatedProduct(mirrorData);
          setNewProductId(targetId);
          setSuccessMessage(
            "Listing saved & displayed via Shopiversity's instant mirror! Firebase's daily free quota is currently reached, so it will sync to Firestore after quota resets."
          );
          notifyFirestoreQuotaExceeded(`products/${targetId}`);
          return;
        }
        notifyFirestoreQuotaExceeded(editingProduct ? `products/${editingProduct.id}` : "products");
      }
      setError(getFirestoreErrorMessage(error));
    } finally {
      setLoading(false);
      setLoadingMessage(null);
    }
  };

  return (
    <div className="max-w-3xl mx-auto bg-gradient-to-b from-white to-slate-50/50 dark:from-zinc-950 dark:to-zinc-900/50 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 sm:p-10 shadow-2xl transition-all relative overflow-hidden">
      {/* Visual background lights for an elevated design */}
      <div className="absolute top-0 right-0 w-48 h-48 bg-purple-500/5 dark:bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-48 h-48 bg-indigo-500/5 dark:bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-zinc-800 pb-6 mb-8">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
              <span className="bg-gradient-to-r from-purple-600 to-indigo-600 bg-clip-text text-transparent">
                {isEditingExistingDraft ? "Finish Draft Listing" : editingProduct ? "Refine Your Listing" : "List on Campus Storefront"}
              </span>
            </h3>
            {isEditingExistingDraft && (
              <span className="px-2.5 py-1 bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 rounded-full text-[10px] font-black uppercase tracking-widest">
                Draft
              </span>
            )}
          </div>
          <p className="text-slate-400 dark:text-zinc-500 text-xs mt-1.5 font-bold uppercase tracking-wider block">
            ⭐ Reach thousands of students • Unfinished listings auto-save to Drafts
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!isEditingPublished && (
            <button
              type="button"
              onClick={handleSaveAsDraft}
              disabled={savingDraft || loading}
              className="px-4 py-2.5 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/30 dark:hover:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
            >
              {savingDraft ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save Draft</span>
            </button>
          )}
          <div className="w-12 h-12 bg-purple-50 dark:bg-purple-950/30 rounded-2xl flex items-center justify-center text-purple-600 dark:text-purple-400 font-extrabold shrink-0 shadow-inner">
            🚀
          </div>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        noValidate
        onChangeCapture={() => {
          hasInteractedRef.current = true;
        }}
        className="space-y-8 relative z-10"
      >
        {error && (
          <div ref={topErrorRef} className="p-4 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/30 rounded-2xl text-red-600 dark:text-red-400 text-xs font-bold">
            {error}
          </div>
        )}
        {successMessage && (
          <AnimatePresence>
            <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
              <motion.div 
                initial={{ opacity: 0, scale: 0.95, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                className="bg-white dark:bg-slate-900 rounded-3xl sm:rounded-[2.5rem] max-w-lg w-full max-h-[90vh] overflow-hidden shadow-2xl border border-slate-100 dark:border-slate-800 flex flex-col"
              >
                {/* Header Banner - Brand Colors */}
                <div className="bg-brand-gradient p-5 sm:p-8 text-center text-white relative">
                  <button 
                    type="button"
                    onClick={() => {
                      setSuccessMessage(null);
                      setLastCreatedProduct(null);
                      onSuccess();
                    }}
                    className="absolute top-4 right-4 z-20 p-2.5 bg-white/20 hover:bg-white/30 backdrop-blur-md text-white rounded-full transition-all cursor-pointer shadow-sm hover:scale-105 active:scale-95"
                    title="Close"
                  >
                    <X className="w-5 h-5" />
                  </button>
                  <div className="absolute top-0 right-0 w-32 h-32 bg-white/5 rounded-full -mr-16 -mt-16 pointer-events-none" />
                  <div className="w-14 h-14 sm:w-16 sm:h-16 bg-white/20 backdrop-blur-md rounded-2xl flex items-center justify-center mx-auto mb-3 sm:mb-4 text-white font-black text-2xl shadow-md">
                    ✓
                  </div>
                  <h3 className="text-xl sm:text-2xl font-black tracking-tight !text-white">{editingProduct ? "Listing Updated" : "Listing Published Successfully"}</h3>
                  <p className="text-purple-50 font-semibold text-xs uppercase tracking-widest mt-1">Receipt Ref: {lastCreatedProduct?.serialNumber?.substring(0, 14) || "SN-NEW-108"}</p>
                </div>

                {/* Details Section */}
                <div className="p-5 sm:p-8 space-y-5 sm:space-y-6 flex-1 overflow-y-auto">
                  
                  {/* Product Details Card */}
                  <div className="flex gap-4 p-4 bg-slate-50 dark:bg-slate-800/50 rounded-3xl border border-slate-100 dark:border-slate-800/80">
                    <div className="w-20 h-20 bg-slate-100 dark:bg-slate-800 rounded-2xl overflow-hidden shrink-0 border border-slate-200/50 dark:border-slate-700/50">
                      <img 
                        src={resolveSafeImageSrc(lastCreatedProduct?.imageUrl, "/placeholder-product.png")} 
                        alt={lastCreatedProduct?.name} 
                        className="w-full h-full object-cover"
                        onError={(e) => handleSafeImageError(e, { localFallback: "/placeholder-product.png", fallbackLabel: lastCreatedProduct?.name })}
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col justify-center">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span className="text-[10px] font-black uppercase tracking-widest bg-purple-100 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 px-2 py-0.5 rounded-md">
                          {lastCreatedProduct?.category}
                        </span>
                        {addedToOneDollarSuccess && (
                          <span className="text-[10px] font-black uppercase tracking-widest bg-[#ff6b00] text-white px-2 py-0.5 rounded-md">
                            Live in One Dollar
                          </span>
                        )}
                      </div>
                      <h4 className="text-base font-black text-slate-900 dark:text-white truncate">{lastCreatedProduct?.name || "Campus Listing"}</h4>
                      <p className="text-lg font-black text-purple-600 dark:text-purple-400 mt-0.5">
                        ₦{lastCreatedProduct?.price?.toLocaleString() || "0"}
                        {lastCreatedProduct?.pricingType ? ` / ${lastCreatedProduct.pricingType}` : ""}
                      </p>
                    </div>
                  </div>

                  {/* Fact Sheet (Metadata Grid) */}
                  <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs bg-slate-50/50 dark:bg-slate-800/20 p-4 rounded-3xl border border-dashed border-slate-100 dark:border-slate-850">
                    <div>
                      <span className="text-slate-400 font-bold block">Unique Serial:</span>
                      <span className="font-mono text-[11px] font-black text-slate-800 dark:text-slate-200 uppercase truncate block">
                        {lastCreatedProduct?.serialNumber || "SN-GENERATED"}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-bold block">Type / Listing:</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200 capitalize block">
                        {lastCreatedProduct?.type === "good" ? "📦 Physical Item" : "⚡ Digital Service"}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-bold block">Location (Campus):</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200 truncate block">
                        📍 {lastCreatedProduct?.location || "Main Campus"}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-bold block">Escrow Status:</span>
                      <span className="font-black text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                        🛡️ Active Escrow
                      </span>
                    </div>
                  </div>

                  {/* Safety Message */}
                  <div className="p-4 bg-purple-50 dark:bg-purple-950/10 rounded-2xl text-[11px] text-purple-705 dark:text-purple-300 font-semibold flex items-start gap-2.5 font-sans">
                    <span className="text-base leading-none">💡</span>
                    <div>
                      <p className="font-bold">Did you know?</p>
                      <p className="opacity-90 mt-0.5">Campus buyers can only release payments once they confirm receipt of your item or completion of your service successfully.</p>
                    </div>
                  </div>

                </div>

                {/* Footer Controls */}
                <div className="p-4 sm:p-6 bg-slate-50 dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800/50 flex flex-col gap-3">
                  {lastCreatedProduct && onShareCreatedProduct && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetProd = lastCreatedProduct;
                        setSuccessMessage(null);
                        setLastCreatedProduct(null);
                        onSuccess();
                        onShareCreatedProduct(targetProd);
                      }}
                      className="w-full min-h-[46px] py-3 bg-[#25D366] hover:bg-[#1fb857] text-white rounded-2xl font-black text-xs sm:text-sm uppercase tracking-wider shadow-lg shadow-emerald-500/20 transition-all cursor-pointer flex items-center justify-center gap-2 border-none"
                    >
                      <Share2 className="w-4 h-4" />
                      <span>Share Product Card to WhatsApp &amp; Instagram</span>
                    </button>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-4">
                    <button 
                      type="button"
                      onClick={() => {
                        setSuccessMessage(null);
                        onSuccess();
                        const event = new CustomEvent('view-seller-store', { 
                          detail: { 
                            sellerId: currentUser?.uid || auth.currentUser?.uid, 
                            previewSettings: null 
                          } 
                        });
                        window.dispatchEvent(event);
                      }}
                      className="flex-1 min-h-[44px] py-3 sm:py-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-2xl font-black text-sm transition-all focus:ring-2 focus:ring-purple-500 cursor-pointer"
                    >
                      My Store
                    </button>
                    <button 
                      type="button"
                      onClick={() => {
                        const targetProd = lastCreatedProduct;
                        setSuccessMessage(null);
                        setLastCreatedProduct(null);
                        if (targetProd && onEditCreatedProduct) {
                          onEditCreatedProduct(targetProd);
                        }
                      }}
                      className="flex-1 min-h-[44px] py-3 sm:py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-sm shadow-lg shadow-emerald-100 dark:shadow-emerald-950/20 transition-all focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                    >
                      Edit Product
                    </button>
                  </div>
                  
                  <button 
                    type="button"
                    onClick={() => {
                      // Reset listing state completely to prepare for next item
                      setSuccessMessage(null);
                      setLastCreatedProduct(null);
                      setFormStep("details");
                      setName("");
                      setCustomServiceName("");
                      setBusinessName(
                        currentUser?.businessName || 
                        currentUser?.storefrontSettings?.businessName || 
                        currentUser?.displayName || 
                        ""
                      );
                      setDescription("");
                      setPrice("");
                      setStock("1");
                      activeDraftIdRef.current = null;
                      isPublishedRef.current = false;
                      isDiscardedRef.current = false;
                      hasInteractedRef.current = false;
                      draftCreatedAtRef.current = new Date().toISOString();
                      setCategory(type === "service" ? "" : "Electronics");
                      setPricingType("fixed");
                      setCondition("new");
                      setDeliveryOptions({
                        delivery: true,
                        pickup: true,
                        deliveryPrice: 0
                      });
                      setDeliveryTime("1");
                      setDeliveryTimeUnit("days");
                      setLocation("");
                      setDiscountPercent("");
                      setPromoCode("");
                      setPriceBefore("");
                      setCollectionType("");
                      setManualBusinessAddress("");
                      setAddrState("");
                      setAddrLga("");
                      setSchoolAddress("");
                      setSchoolLocationPreset(POPULAR_SCHOOL_PICKUP_LOCATIONS[0] || "");
                      setSchoolLocationCustom("");
                      setPickupPolicyAccepted(false);
                      setImages([]);
                      setSubjectTaught("");
                      setSubjectsWithPrices([{ name: "", price: "" }]);
                      setCertificateUrl("");
                      setPickupCoordinates(null);
                      setAddToOneDollar(false);
                      setOneDollarDeliveryNote("");
                      setExistingOneDollarListing(null);
                      setAddedToOneDollarSuccess(false);
                    }}
                    className="w-full py-3.5 bg-brand-gradient hover:-translate-y-0.5 text-white rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-lg shadow-purple-200 dark:shadow-purple-950/20 transition-all"
                  >
                    🚀 List Another Listing
                  </button>
                </div>

              </motion.div>
            </div>
          </AnimatePresence>
        )}

        {/* Handcrafted Stepper for Mobile Form */}
        <div className="flex items-center justify-between pb-6 mb-4 border-b border-slate-100 dark:border-zinc-800 overflow-x-auto scrollbar-none px-1 gap-2">
          {[
            { id: "details", label: "Details", icon: "📝" },
            { id: "pricing", label: "Pricing", icon: "💰" },
            { id: "logistics", label: "Logistics", icon: "🚚" },
            { id: "images", label: "Media", icon: "🖼️" }
          ].map((step, idx) => {
            const isActive = formStep === step.id;
            const isDone = ["details", "pricing", "logistics", "images"].indexOf(formStep) > ["details", "pricing", "logistics", "images"].indexOf(step.id);
            return (
              <React.Fragment key={`seller-step-${step.id}-${idx}`}>
                {idx > 0 && <div className={`flex-1 h-0.5 mx-1 ${isDone ? "bg-purple-600" : "bg-slate-200 dark:bg-zinc-800"}`} />}
                <button
                  type="button"
                  onClick={() => setFormStep(step.id as any)}
                  className={cn(
                    "flex flex-col items-center gap-1 cursor-pointer select-none border-none outline-none bg-transparent transition-all shrink-0 min-w-[58px]",
                    isActive ? "scale-105 font-black" : "opacity-50"
                  )}
                >
                  <div className={cn(
                    "w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all",
                    isActive ? "bg-purple-600 text-white font-black scale-110 shadow-lg shadow-purple-500/20" : (isDone ? "bg-purple-100 text-purple-600 dark:bg-purple-950/40" : "bg-slate-100 dark:bg-zinc-800 text-slate-500")
                  )}>
                    {step.icon}
                  </div>
                  <span className="text-[10px] uppercase tracking-wider font-bold">{step.label}</span>
                </button>
              </React.Fragment>
            );
          })}
        </div>

        <div className={formStep === "details" ? "space-y-6" : "hidden"}>
          {/* Dynamic Service Fields */}
          {type === "service" && (() => {
          const compType = getComputedServiceType();
          const mapping = getDynamicFieldsForCategory(category);
          
          const getFieldState = (id: string) => {
            switch(id) {
              case "techStack": return { value: techStack, onChange: setTechStack };
              case "digitalFormat": return { value: digitalFormat, onChange: setDigitalFormat };
              case "portfolioUrl": return { value: portfolioUrl, onChange: setPortfolioUrl };
              case "preferredTime": return { value: preferredTime, onChange: setPreferredTime };
              case "preferredVenue": return { value: preferredVenue, onChange: setPreferredVenue };
              case "laundryPreference": return { value: laundryPreference, onChange: setLaundryPreference };
              case "transitOption": return { value: transitOption, onChange: setTransitOption };
              case "coverageArea": return { value: coverageArea, onChange: setCoverageArea };
              case "institutionName": return { value: institutionName, onChange: setInstitutionName };
              case "gradeOrQualification": return { value: gradeOrQualification, onChange: setGradeOrQualification };
              case "subjectTaught": return { value: subjectTaught, onChange: setSubjectTaught };
              case "setupTime": return { value: setupTime, onChange: setSetupTime };
              case "eventRadius": return { value: eventRadius, onChange: setEventRadius };
              case "includesEquipment": return { value: includesEquipment, onChange: setIncludesEquipment };
              case "securityDeposit": return { value: securityDeposit, onChange: setSecurityDeposit };
              case "rentalDuration": return { value: rentalDuration, onChange: setRentalDuration };
              case "rentalTerms": return { value: rentalTerms, onChange: setRentalTerms };
              case "customServiceName": return { value: customServiceName, onChange: setCustomServiceName };
              default: return { value: "", onChange: () => {} };
            }
          };

          return (
            <div className="p-6 bg-slate-50/60 dark:bg-zinc-950/40 rounded-3xl border border-slate-200 dark:border-zinc-800/80 space-y-6">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-black uppercase tracking-widest text-[#ca8a04] dark:text-orange-400 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-orange-500" />
                  Service Customization
                </h4>
                <span className="text-[10px] font-black uppercase tracking-widest bg-orange-100 dark:bg-orange-950/45 text-orange-600 dark:text-orange-400 px-3 py-1 rounded-full">
                  {category ? `Category: ${category}` : "Choose Category below"}
                </span>
              </div>

              {category && mapping.fields.length > 0 ? (
                <div className="space-y-4">
                  <div className="p-4 bg-amber-500/5 rounded-2xl border border-amber-500/10 text-[11px] text-amber-700 dark:text-amber-400 font-semibold mb-2">
                    💡 <strong>{mapping.title}:</strong> Fill in specific choices for {category} below to list your service beautifully!
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {mapping.fields.map((field, idx) => {
                      const stateVal = getFieldState(field.id);
                      return (
                        <div key={`dyn-field-${field.id}-${idx}`} className="space-y-2 col-span-1">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 font-bold">
                            {field.label} {field.required && <span className="text-red-500">*</span>}
                          </label>
                          {field.type === 'select' ? (
                            <select
                              value={stateVal.value as string}
                              onChange={(e) => stateVal.onChange(e.target.value)}
                              className="w-full h-12 px-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm outline-none focus:border-indigo-500 transition-all text-slate-800 dark:text-slate-100"
                            >
                              {field.options?.map((opt, optIdx) => (
                                <option key={`dyn-opt-${opt}-${optIdx}`} value={opt}>{opt}</option>
                              ))}
                            </select>
                          ) : field.type === 'textarea' ? (
                            <textarea
                              rows={2}
                              value={stateVal.value as string}
                              onChange={(e) => stateVal.onChange(e.target.value)}
                              placeholder={field.placeholder}
                              required={field.required}
                              className="w-full p-4 col-span-1 md:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm outline-none focus:border-indigo-500 transition-all text-slate-800 dark:text-slate-100 resize-none"
                            />
                          ) : field.type === 'checkbox' ? (
                            <div className="flex items-center justify-between p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl">
                              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">{field.label}</span>
                              <input
                                type="checkbox"
                                checked={!!stateVal.value}
                                onChange={(e) => stateVal.onChange(e.target.checked)}
                                className="w-5 h-5 accent-purple-600 rounded"
                              />
                            </div>
                          ) : (
                            <input
                              type={field.type}
                              value={stateVal.value as string}
                              onChange={(e) => stateVal.onChange(e.target.value)}
                              placeholder={field.placeholder}
                              required={field.required}
                              className="w-full h-12 px-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm outline-none focus:border-indigo-500 transition-all text-slate-800 dark:text-slate-100"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-400 dark:text-slate-500 italic ml-1">
                  {!category ? "💡 Please choose a Service Category below to display customized dynamic fields." : "✨ Direct Listing: No additional category specific field required."}
                </p>
              )}

              {/* Competency Certificate for all services */}
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 font-bold">
                  Competency Certificate or Supporting Credentials {compType === "academic" ? "(REQUIRED)" : "(Optional)"}
                </label>
                <div className="flex gap-2">
                  <input 
                    required={compType === "academic"}
                    value={certificateUrl}
                    onChange={(e) => setCertificateUrl(e.target.value)}
                    placeholder={compType === "academic" ? "REQUIRED: Paste transcript or credentials link" : "Paste certificate/credentials link or upload below"}
                    className="flex-1 h-12 px-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-705 rounded-xl text-sm font-sans"
                  />
                  <div className="relative">
                    <input 
                      type="file" 
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                           const base64 = await compressImage(file);
                           setCertificateUrl(base64);
                        }
                      }}
                      className="hidden" 
                      id="cert-upload-form"
                    />
                    <label htmlFor="cert-upload-form" className="flex items-center gap-2 px-4 h-12 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-705 rounded-xl cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700">
                      <Upload className="w-4 h-4 text-slate-500" />
                    </label>
                  </div>
                </div>
              </div>

              {/* Notice period with dynamic labels based on service type */}
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 font-bold">
                  {compType === "digital" ? "Digital Turnaround time (Lead Notice)" : compType === "academic" ? "Tutoring Booking Lead time" : "Service Coordination Notice Period"}
                </label>
                <div className="flex gap-3">
                  <input 
                    required
                    type="number"
                    min="1"
                    value={deliveryTime}
                    onChange={(e) => setDeliveryTime(e.target.value)}
                    className="w-24 h-12 px-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm"
                  />
                  <select 
                    value={deliveryTimeUnit}
                    onChange={(e) => setDeliveryTimeUnit(e.target.value as any)}
                    className="flex-1 h-12 px-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm appearance-none"
                  >
                    <option value="hours">Hours Notice</option>
                    <option value="days">Days Notice</option>
                    <option value="weeks">Weeks Notice</option>
                  </select>
                </div>
              </div>
            </div>
          );
        })()}

        <div className="space-y-4">
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
              Business Name / Brand
            </label>
            <input 
              required
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="w-full h-14 px-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 outline-none transition-all text-slate-900 dark:text-white font-medium placeholder:text-slate-400"
              placeholder={isFoodAndDrinks ? "e.g. Mama Cass" : "e.g. Apple or My Boutique"}
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
              {isFoodAndDrinks ? "Menu / Food Item Name" : "Product Name"}
            </label>
            {isFoodAndDrinks ? (
              <div className="space-y-3">
                <select
                  required
                  value={customServiceName === "Traditional Meals" || customServiceName === "Fast Food" || customServiceName === "Drinks & Cocktails" || customServiceName === "Snacks & Pastries" || customServiceName === "Street Food" || customServiceName === "Healthy/Vegan" ? customServiceName : "Other"}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "Other") {
                      setCustomServiceName("");
                    } else {
                      setCustomServiceName(val);
                      setName(val);
                      if (val === "Healthy/Vegan") setCategory("Food & Drinks");
                    }
                  }}
                  className="w-full h-14 px-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 outline-none transition-all appearance-none text-slate-900 dark:text-white"
                >
                  <option value="" disabled>Select Menu Type...</option>
                  <option value="Traditional Meals">Traditional Meals</option>
                  <option value="Fast Food">Fast Food</option>
                  <option value="Street Food">Street Food</option>
                  <option value="Drinks & Cocktails">Drinks & Cocktails</option>
                  <option value="Snacks & Pastries">Snacks & Pastries</option>
                  <option value="Healthy/Vegan">Healthy/Vegan</option>
                  <option value="Other">Custom Food Menu...</option>
                </select>
                {(customServiceName === "" || !["Traditional Meals", "Fast Food", "Street Food", "Drinks & Cocktails", "Snacks & Pastries", "Healthy/Vegan"].includes(customServiceName)) && (
                  <input 
                    required
                    value={customServiceName}
                    onChange={(e) => setCustomServiceName(e.target.value)}
                    className="w-full h-14 px-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 outline-none transition-all text-slate-900 dark:text-white font-medium placeholder:text-slate-400"
                    placeholder="e.g. Jollof Rice & Chicken Platter"
                  />
                )}
              </div>
            ) : (
              <input 
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-14 px-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 outline-none transition-all text-slate-900 dark:text-white placeholder:text-slate-400"
                placeholder="e.g. iPhone 13 Pro Max"
              />
            )}
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between ml-1">
            <label className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">Description</label>
          </div>
          <textarea 
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full p-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 outline-none transition-all resize-none text-slate-900 dark:text-white placeholder:text-slate-400"
            placeholder="Describe your product in detail (do not include phone numbers, email addresses, links, or social media handles)..."
          />
          <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/40 rounded-xl px-3.5 py-2 flex items-center gap-2">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>For safety, phone numbers, email addresses, website links, and social media handles are not allowed in any listing input.</span>
          </p>
        </div>
      </div>

      <div className={formStep === "pricing" ? "space-y-6" : "hidden"}>
      {/* Unified Deal & Pricing Workspace */}
      <div className="p-6 bg-slate-50 dark:bg-slate-800/20 border border-slate-200 dark:border-slate-800 rounded-[2rem] space-y-5">
        <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
          <Tag className="w-4 h-4 text-orange-500" />
          <span className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">Pricing, Discounts & Collections</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {!isFoodAndDrinks ? (
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
                Price Now / Selling Price (₦)
              </label>
              <input 
                required
                type="number"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="w-full h-12 px-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:border-indigo-500 outline-none transition-all text-sm text-slate-900 dark:text-white font-bold"
                placeholder="0.00"
              />
            </div>
          ) : (
            <div className="space-y-1.5 col-span-1 sm:col-span-2">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">Service Mode</label>
              <div className="h-12 px-4 bg-slate-100 dark:bg-slate-800 rounded-xl flex items-center text-slate-600 dark:text-slate-400 font-bold text-xs uppercase tracking-wider">
                Restaurant / Catering
              </div>
            </div>
          )}

          {!isFoodAndDrinks ? (
            <div className="space-y-1.5 relative">
              <div className="flex justify-between items-center ml-1">
                <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                  Original Price / Price Before (₦)
                </label>
                {priceBefore && (
                  <button
                    type="button"
                    onClick={() => setPriceBefore("")}
                    className="text-[10px] font-bold text-red-500 hover:text-red-700 transition-colors cursor-pointer"
                  >
                    Clear Comparison Price
                  </button>
                )}
              </div>
              <input 
                type="number"
                value={priceBefore}
                onChange={(e) => setPriceBefore(e.target.value)}
                className={cn(
                  "w-full h-12 px-4 bg-white dark:bg-slate-800 border rounded-xl focus:border-[#ff6b00] outline-none transition-all text-sm text-slate-900 dark:text-white placeholder:text-slate-400",
                  parseFloat(priceBefore) > 0 && parseFloat(price) > 0 && parseFloat(priceBefore) < parseFloat(price)
                    ? "border-red-500 text-red-600 dark:text-red-400 focus:border-red-500"
                    : "border-slate-200 dark:border-slate-700"
                )}
                placeholder="e.g. 12000 (Shows a crossed-out comparison price to highlight discounts)"
              />
              {parseFloat(priceBefore) > 0 && parseFloat(price) > 0 && parseFloat(priceBefore) < parseFloat(price) ? (
                <p className="text-[10px] text-red-500 font-bold ml-1 flex items-center gap-1">
                  ⚠️ Price Before (₦{priceBefore}) cannot be lower than Price Now (₦{price}).
                </p>
              ) : (
                <p className="text-[9px] text-slate-400 dark:text-slate-500 font-bold ml-1">
                  Optional. If typed, buyers see this price crossed out next to the selling price to highlight a savings discount!
                </p>
              )}
            </div>
          ) : null}

          {isOneDollarEligibleItem && !isFoodAndDrinks && (
            <div className="col-span-1 sm:col-span-2">
              {isPriceInOneDollarRange && computedOneDollarUsd !== null ? (
                <div className="p-4 rounded-2xl bg-orange-50/90 dark:bg-orange-950/25 border-2 border-[#ff6b00]/40 space-y-3 transition-all">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#ff6b00] text-white text-[10px] font-black uppercase tracking-wider">
                        <DollarSign className="w-3 h-3" />
                        One Dollar Eligible
                      </span>
                      <span className="text-xs font-black text-slate-900 dark:text-white">
                        Can be added to the One Dollar section
                      </span>
                    </div>
                    <span className="text-xs font-black text-[#ff6b00] tabular-nums">
                      ≈ {formatUsd(computedOneDollarUsd)} USD (Ceiling: {formatNaira(oneDollarCeilingNgn)})
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-600 dark:text-zinc-300 leading-relaxed">
                    Your selling price ({formatNaira(parsedSellingPriceNgn)}) tallies with today&apos;s <strong>$1.00 USD &amp; below</strong> threshold. Once you approve below and publish, this item goes <strong>straight to the One Dollar section</strong> immediately (no admin approval needed).
                  </p>

                  {currentUser?.oneDollarSuspended ? (
                    <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-[11px] font-bold text-red-700 dark:text-red-300">
                      One Dollar Program access is currently suspended on your account.
                    </div>
                  ) : existingOneDollarListing?.status === "rejected" ? (
                    <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-[11px] font-bold text-red-700 dark:text-red-300">
                      This item&apos;s One Dollar listing was previously removed by an administrator.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <label className="flex items-start gap-3 p-3 rounded-xl bg-white dark:bg-zinc-900 border border-orange-200/80 dark:border-orange-900/40 cursor-pointer hover:border-[#ff6b00] transition-colors">
                        <input
                          type="checkbox"
                          checked={addToOneDollar}
                          onChange={(e) => setAddToOneDollar(e.target.checked)}
                          className="mt-0.5 w-4 h-4 accent-[#ff6b00] rounded cursor-pointer shrink-0"
                        />
                        <div className="space-y-0.5">
                          <span className="text-xs font-black text-slate-900 dark:text-white block">
                            Approve &amp; Add Directly to One Dollar Section ({formatUsd(computedOneDollarUsd)} USD)
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-zinc-400 block">
                            Goes live in One Dollar right after publishing. Delivery/pickup is arranged directly by you (no logistics courier auto-assigned).
                          </span>
                        </div>
                      </label>

                      {addToOneDollar && (
                        <div className="space-y-2 pt-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="text-[10px] font-black text-slate-600 dark:text-zinc-300 uppercase tracking-wider">
                              One Dollar Pickup Address / Vendor Note
                            </label>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={handleUseLogisticsPickupAddressForOneDollar}
                                className={cn(
                                  "px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer border",
                                  syncOneDollarAddressWithLogistics && oneDollarDeliveryNote.trim() === compiledLogisticsPickupAddress && compiledLogisticsPickupAddress
                                    ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60"
                                    : "bg-white dark:bg-zinc-900 hover:bg-orange-100 dark:hover:bg-orange-950/40 text-[#ff6b00] border-orange-300 dark:border-orange-800/60 shadow-2xs"
                                )}
                              >
                                <MapPin className="w-3 h-3 shrink-0" />
                                <span>
                                  {syncOneDollarAddressWithLogistics && oneDollarDeliveryNote.trim() === compiledLogisticsPickupAddress && compiledLogisticsPickupAddress
                                    ? "Synced with Logistics ✓"
                                    : "Use Logistics Pickup Address"}
                                </span>
                              </button>
                            </div>
                          </div>

                          <input
                            type="text"
                            maxLength={300}
                            value={oneDollarDeliveryNote}
                            onChange={(e) => {
                              hasInteractedRef.current = true;
                              setSyncOneDollarAddressWithLogistics(false);
                              if (oneDollarSyncFeedback) setOneDollarSyncFeedback(null);
                              setOneDollarDeliveryNote(e.target.value);
                            }}
                            placeholder="Enter One Dollar pickup address or tap 'Use Logistics Pickup Address'..."
                            className="w-full h-10 px-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-orange-200/80 dark:border-zinc-700 text-xs text-slate-900 dark:text-white outline-none focus:border-[#ff6b00]"
                          />

                          {oneDollarSyncFeedback === "synced" && (
                            <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                              ✓ Copied pickup address from your Logistics section (auto-sync active).
                            </p>
                          )}
                          {oneDollarSyncFeedback === "empty" && (
                            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                              <span>No pickup address found in Logistics yet.</span>
                              <button
                                type="button"
                                onClick={() => setFormStep("logistics")}
                                className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-black uppercase tracking-wider cursor-pointer"
                              >
                                Fill in Logistics
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-slate-100/70 dark:bg-zinc-900/60 border border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
                  <span className="flex items-center gap-1.5">
                    <DollarSign className="w-3.5 h-3.5 text-[#ff6b00] shrink-0" />
                    <span>
                      <strong>One Dollar Tip:</strong> Price at or below{" "}
                      <strong className="text-slate-700 dark:text-zinc-200">
                        {oneDollarCeilingNgn > 0 ? formatNaira(oneDollarCeilingNgn) : "$1.00 USD"}
                      </strong>{" "}
                      to unlock adding this product straight to the One Dollar section.
                    </span>
                  </span>
                </div>
              )}
            </div>
          )}

          {type === "good" && !isFoodAndDrinks ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 ml-1">
                <label htmlFor="product-stock-quantity-input" className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                  Stock Quantity
                </label>
                {editingProduct && Number(editingProduct.stock) <= 0 && (
                  <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                    Refill above 0 to reactivate
                  </span>
                )}
              </div>
              <input 
                ref={stockInputRef}
                id="product-stock-quantity-input"
                required
                type="number"
                min="0"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className={cn(
                  "w-full h-12 px-4 bg-white dark:bg-slate-800 border rounded-xl outline-none transition-all text-sm text-slate-900 dark:text-white placeholder:text-slate-400",
                  focusField === "stock" || (editingProduct && Number(editingProduct.stock) <= 0)
                    ? "border-emerald-500 ring-2 ring-emerald-500/20 focus:border-emerald-600 font-bold"
                    : "border-slate-200 dark:border-slate-700 focus:border-indigo-500"
                )}
                placeholder="1"
              />
            </div>
          ) : type === "service" && !isFoodAndDrinks ? (
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">Pricing Detail</label>
              <select 
                value={pricingType}
                onChange={(e) => setPricingType(e.target.value as any)}
                className="w-full h-12 px-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:border-indigo-500 outline-none transition-all text-sm text-slate-900 dark:text-white"
              >
                <option value="fixed">Fixed Price</option>
                <option value="hourly">Per Hour</option>
                <option value="project">Per Project</option>
                <option value="daily">Per Day</option>
              </select>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
              Discount Percentage (%)
            </label>
            <input 
              type="number"
              min="0"
              max="100"
              value={discountPercent}
              onChange={(e) => setDiscountPercent(e.target.value)}
              className="w-full h-12 px-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:border-indigo-500 outline-none transition-all text-sm text-slate-900 dark:text-white placeholder:text-slate-400"
              placeholder="e.g. 15 for 15% off"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
              Offer / Promo Code (for buyers)
            </label>
            <input 
              type="text"
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              className="w-full h-12 px-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:border-indigo-500 outline-none transition-all text-sm text-slate-900 dark:text-white placeholder:text-slate-400 uppercase tracking-wider font-mono font-bold"
              placeholder="e.g. UNILAG500"
            />
          </div>

          <div className="space-y-1.5 col-span-1 sm:col-span-2">
            <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
              Promo or Collection Type [Manual]
            </label>
            <input 
              type="text"
              value={collectionType}
              onChange={(e) => setCollectionType(e.target.value)}
              className="w-full h-12 px-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:border-indigo-500 outline-none transition-all text-sm text-slate-900 dark:text-white placeholder:text-slate-400"
              placeholder="e.g. Black Friday, Summer Wear, New Arrival"
            />
          </div>
        </div>
      </div>
        
        {!isFoodAndDrinks && (
          <div className="space-y-2.5">
            <label className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
              {category === "Academic & Tutoring" ? "Home Teaching (In-person) Availability" : "Delivery Day / Timeframe (Set by Seller)"}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "Same Day (4 hrs)", val: "4", unit: "hours" as const },
                { label: "1 Day", val: "1", unit: "days" as const },
                { label: "2 Days", val: "2", unit: "days" as const },
                { label: "3 Days", val: "3", unit: "days" as const },
                { label: "5 Days", val: "5", unit: "days" as const },
                { label: "1 Week", val: "1", unit: "weeks" as const },
              ].map((preset) => (
                <button
                  key={`prod-day-preset-${preset.label}`}
                  type="button"
                  onClick={() => {
                    setDeliveryTime(preset.val);
                    setDeliveryTimeUnit(preset.unit);
                  }}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all border cursor-pointer",
                    deliveryTime === preset.val && deliveryTimeUnit === preset.unit
                      ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                      : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400"
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="flex gap-3">
              <input 
                required
                type="number"
                min="1"
                value={deliveryTime}
                onChange={(e) => setDeliveryTime(e.target.value)}
                className="w-24 h-14 px-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 outline-none transition-all text-slate-900 dark:text-white placeholder:text-slate-400 font-bold"
              />
              <select 
                value={deliveryTimeUnit}
                onChange={(e) => setDeliveryTimeUnit(e.target.value as any)}
                className="flex-1 h-14 px-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 outline-none transition-all appearance-none text-slate-900 dark:text-white font-bold"
              >
                <option value="hours" className="bg-white dark:bg-slate-900">
                  {Number(deliveryTime) === 1 ? "1 Hour" : "Hours"}
                </option>
                <option value="days" className="bg-white dark:bg-slate-900">
                  {Number(deliveryTime) === 1 ? "1 Day" : "Days"}
                </option>
                <option value="weeks" className="bg-white dark:bg-slate-900">
                  {Number(deliveryTime) === 1 ? "1 Week" : "Weeks"}
                </option>
              </select>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold ml-1">
              Delivery Day Notice (Set by You): Ready for delivery within {formatAvailability(deliveryTime, deliveryTimeUnit)} — couriers follow the day you set.
            </p>
          </div>
        )}

        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">Category</label>
          <div className="space-y-3">
            <select 
              value={category}
              onChange={(e) => {
                const val = e.target.value;
                setCategory(val);
                setShowOtherCategoryInput(val === "Other");
              }}
              className="w-full h-14 px-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 outline-none transition-all appearance-none text-slate-900 dark:text-white"
            >
              <option value="" disabled className="bg-white dark:bg-slate-900">Select Category</option>
              {type === "good" 
                ? GOODS_CATEGORIES.map((cat, catIdx) => (
                    <option key={`goods-cat-${cat}-${catIdx}`} value={cat} className="bg-white dark:bg-slate-900">{cat}</option>
                  ))
                : SERVICE_CATEGORIES.map((cat, catIdx) => (
                    <option key={`srv-cat-${cat}-${catIdx}`} value={cat} className="bg-white dark:bg-slate-900">{cat}</option>
                  ))
              }
            </select>
            {showOtherCategoryInput && (
              <input 
                required
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                className="w-full h-14 px-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 outline-none transition-all text-slate-900 dark:text-white"
                placeholder="Enter custom category..."
              />
            )}
          </div>
        </div>

        {type === "good" && !isFoodAndDrinks && (
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">Condition</label>
            <div className="grid grid-cols-3 gap-2">
              {["new", "refurbished", "used"].map((c, cIdx) => (
                <button
                  key={`condition-opt-${c}-${cIdx}`}
                  type="button"
                  onClick={() => setCondition(c as any)}
                  className={cn(
                    "py-3 rounded-xl text-xs font-bold capitalize transition-all border",
                    condition === c 
                      ? "bg-indigo-600 text-white border-indigo-600 shadow-md shadow-indigo-100 dark:shadow-indigo-900/20" 
                      : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-indigo-200 dark:hover:border-indigo-900/50"
                  )}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        )}
        </div>

        <div className={formStep === "logistics" ? "space-y-6" : "hidden"}>
        {getComputedServiceType() === "digital" ? (
          <div className="p-6 bg-orange-500/5 dark:bg-orange-500/10 border border-orange-500/20 rounded-[2rem] space-y-3 shadow-sm antialiased">
            <h4 className="text-sm font-bold text-orange-600 dark:text-orange-400 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-orange-500" />
              Digital Escrow Delivery Active
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-450 leading-relaxed font-semibold">
              This service is classified as a **Digital Service**. Home Delivery and Physical Meetup settings have been automatically locked. Buyers can easily purchase online and you will deliver through digital channels.
            </p>
          </div>
        ) : getComputedServiceType() === "event" ? (
          <div className="p-6 bg-indigo-500/5 dark:bg-indigo-500/10 border border-indigo-500/20 rounded-[2rem] space-y-3 shadow-sm antialiased">
            <h4 className="text-sm font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600" />
              Venue/Location Booking Active
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-450 leading-relaxed font-semibold">
              This service is classified as an **Event or Talent Booking** (modeling, DJ, MC, booking, ushering). Home service/out-calls are disabled. Fulfillment is tied to the event location designated by the buyer, or met at your specified studio/meetup address.
            </p>
            
            <div className="space-y-2 mt-2">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest block ml-1">
                Your Studio or Meetup/Agency Base Location (Optional pointer)
              </label>
              <input 
                required
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full h-12 px-4 bg-slate-50 dark:bg-slate-800 border border-slate-205 dark:border-slate-700 rounded-xl focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 outline-none transition-all text-slate-900 dark:text-white placeholder:text-slate-400"
                placeholder="e.g. Campus Studio, or Online zoom meeting pointer"
              />
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <label className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
              Fulfillment Options
            </label>
            <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-[2rem] space-y-5 shadow-sm">
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                Choose how buyers can receive your product. You can select <strong>Campus Courier Delivery</strong>, <strong>Physical Pickup</strong>, or <strong>both</strong>.
              </p>

              {/* Option 1: Logistics Services (Courier Delivery) */}
              {type !== "service" && (
                <div className="space-y-3">
                  <label className="flex items-start gap-3 cursor-pointer group">
                    <div className="relative flex items-center justify-center mt-0.5">
                      <input 
                        type="checkbox"
                        checked={deliveryOptions.delivery}
                        onChange={(e) => {
                          setDeliveryOptions(prev => ({ ...prev, delivery: e.target.checked }));
                        }}
                        className="peer h-6 w-6 appearance-none rounded-lg border-2 border-slate-200 dark:border-slate-700 checked:border-indigo-500 checked:bg-indigo-500 transition-all cursor-pointer"
                      />
                      <CheckCircle className="absolute h-4 w-4 text-white opacity-0 peer-checked:opacity-100 transition-opacity pointer-events-none" />
                    </div>
                    <div>
                      <span className="text-sm font-bold text-slate-800 dark:text-slate-200 group-hover:text-indigo-600 transition-colors block">
                        Logistics Services (Campus Courier Delivery)
                      </span>
                      <span className="text-[11px] text-slate-400 block font-medium">
                        Courier dispatch delivers directly to buyer's hostel or campus spot.
                      </span>
                    </div>
                  </label>

                  {deliveryOptions.delivery && (
                    <div className="p-4 bg-blue-50/70 dark:bg-blue-950/20 rounded-2xl border border-blue-200/60 dark:border-blue-900/40 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <Truck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                        <div className="text-xs text-blue-900 dark:text-blue-200">
                          <p className="font-bold">Courier-Determined Delivery Pricing</p>
                          <p className="text-[11px] text-blue-700 dark:text-blue-300 mt-0.5 leading-relaxed">
                            Delivery fees are determined and billed directly by the courier/logistics company based on standard campus transit rates, not set by the vendor.
                          </p>
                        </div>
                      </div>

                      {filteredLogisticsCompanies.length > 0 && (
                        <div className="pt-2 border-t border-blue-200/50 dark:border-blue-900/30">
                          <label className="text-[10px] font-black text-blue-800 dark:text-blue-300 uppercase tracking-wider block mb-1">
                            Registered Logistics Partner (Optional)
                          </label>
                          <select
                            value={selectedLogisticsCompanyId}
                            onChange={(e) => {
                              setSelectedLogisticsCompanyId(e.target.value);
                              setLogisticsType(e.target.value ? "registered" : "custom");
                            }}
                            className="w-full h-11 px-3 bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded-xl text-xs font-semibold text-slate-800 dark:text-white outline-none"
                          >
                            <option value="">Standard Campus Courier Fleet</option>
                            {filteredLogisticsCompanies.map(c => {
                              const isComplete = isLogisticsCompanyProfileComplete(c);
                              const badgeLabel = isComplete ? "Verified" : "Incomplete Profile";
                              const feeLabel = Number(c.baseDeliveryPrice) > 0 ? `₦${Number(c.baseDeliveryPrice).toLocaleString()}` : "Fee not set";
                              return (
                                <option key={c.id} value={c.id} disabled={!isComplete}>
                                  {c.companyName || "Logistics Partner"} — {badgeLabel} ({feeLabel})
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      )}
                    </div>
                  )}
                  <hr className="border-slate-100 dark:border-slate-800" />
                </div>
              )}
              
              {/* Option 2: Physical Pickup / Meetup */}
              <div className="space-y-3">
                <label className="flex items-start gap-3 cursor-pointer group">
                  <div className="relative flex items-center justify-center mt-0.5">
                    <input 
                      type="checkbox"
                      checked={deliveryOptions.pickup}
                      onChange={(e) => setDeliveryOptions(prev => ({ ...prev, pickup: e.target.checked }))}
                      className="peer h-6 w-6 appearance-none rounded-lg border-2 border-slate-200 dark:border-slate-700 checked:border-indigo-500 checked:bg-indigo-500 transition-all cursor-pointer"
                    />
                    <CheckCircle className="absolute h-4 w-4 text-white opacity-0 peer-checked:opacity-100 transition-opacity pointer-events-none" />
                  </div>
                  <div>
                    <span className="text-sm font-bold text-slate-800 dark:text-slate-200 group-hover:text-indigo-600 transition-colors block">
                      {type === "service" ? "Service Venue (Physical Meetup / Pickup)" : "Campus Pickup (In-Person / Physical Exchange)"}
                    </span>
                    <span className="text-[11px] text-slate-400 block font-medium">
                      In-person exchange or service meeting conducted safely within campus grounds.
                    </span>
                  </div>
                </label>
              </div>
            </div>
            
            {(!deliveryOptions.delivery && !deliveryOptions.pickup) && (
              <div className="p-3 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/40 rounded-xl flex items-center gap-2 text-xs font-bold text-red-600 dark:text-red-400">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>Please select at least one fulfillment option: Logistics Delivery, Campus Pickup, or both.</span>
              </div>
            )}

            {/* When In-Person Pickup is selected */}
            {deliveryOptions.pickup && (
              <div className="space-y-4 mt-4">
                {/* Campus Pickup Safety & Liability Policy Card */}
                <div className="p-5 bg-amber-500/10 dark:bg-amber-500/15 border-2 border-amber-500/40 rounded-2xl space-y-3 shadow-sm">
                  <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-extrabold text-xs uppercase tracking-wide">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Campus Pickup Safety & Liability Policy</span>
                  </div>
                  <p className="text-xs text-amber-950 dark:text-amber-200 leading-relaxed font-medium">
                    All physical pickup addresses and handovers <strong>must strictly take place within or directly around the school/campus premises</strong> (e.g. school main gates, central library quad, student union building, faculty complexes, or hostel porter lodges).
                  </p>
                  <p className="text-[11px] text-amber-900 dark:text-amber-300/90 leading-relaxed font-semibold">
                    ⚠️ <strong>Liability Disclaimer:</strong> If either the buyer or the seller chooses to go against this policy and conducts meetings or transactions outside the school area, <strong>Shopiversity shall NOT be held responsible or liable for any loss, damage, theft, fraud, or incident</strong>. Always prioritize safety and meet in populated campus areas during daylight hours.
                  </p>
                  <label className="flex items-center gap-2.5 pt-2 border-t border-amber-500/20 cursor-pointer group">
                    <input 
                      type="checkbox"
                      checked={pickupPolicyAccepted}
                      onChange={(e) => setPickupPolicyAccepted(e.target.checked)}
                      className="h-4 w-4 rounded border-2 border-amber-500 text-amber-600 focus:ring-amber-500 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-amber-950 dark:text-amber-100 group-hover:text-amber-800">
                      I confirm this pickup address is within/around school grounds and accept the campus liability policy
                    </span>
                  </label>
                </div>

                {/* Structured Pickup Address Inputs */}
                <div className="p-6 bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-4 shadow-sm">
                  <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                    <MapPin className="w-4 h-4 text-[#ff6b00]" />
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
                      Campus Pickup Address Details (Nigeria)
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Country option */}
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider ml-1">Country</label>
                      <select 
                        disabled
                        value={addrCountry} 
                        onChange={(e) => setAddrCountry(e.target.value)}
                        className="w-full h-11 px-4 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none select-none text-xs text-slate-500 dark:text-slate-400 font-bold"
                      >
                        <option value="Nigeria">Nigeria 🇳🇬</option>
                      </select>
                    </div>

                    {/* State Option */}
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider ml-1">State *</label>
                      <select 
                        value={addrState}
                        onChange={(e) => {
                          const stateVal = e.target.value;
                          setAddrState(stateVal);
                          setAddrSchool("");
                          setAddrSchoolCustom("");
                          setAddrLga("");
                        }}
                        className="w-full h-11 px-4 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-xl focus:border-[#ff6b00] outline-none transition-all text-xs text-slate-900 dark:text-white font-semibold shadow-sm"
                      >
                        <option value="">Select Nigerian State</option>
                        {NIGERIAN_STATES.map((s, idx) => (
                          <option key={`seller-state-${s}-${idx}`} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>

                    {/* School Option (filtered by chosen State) */}
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider ml-1">
                        School / Campus *
                      </label>
                      <select
                        value={addrSchool}
                        disabled={!addrState}
                        onChange={(e) => {
                          const schoolVal = e.target.value;
                          setAddrSchool(schoolVal);
                          if (schoolVal === OTHER_SCHOOL_OPTION) {
                            setAddrLga("");
                            return;
                          }
                          setAddrSchoolCustom("");
                          const matched = findSchoolByName(schoolVal);
                          if (matched?.lga) {
                            setAddrLga(matched.lga);
                          } else {
                            setAddrLga("");
                          }
                        }}
                        className="w-full h-11 px-4 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-xl focus:border-[#ff6b00] outline-none transition-all text-xs text-slate-900 dark:text-white font-semibold disabled:opacity-50 shadow-sm"
                      >
                        <option value="">
                          {addrState ? `Select School in ${addrState}` : "Select State first"}
                        </option>
                        {stateSchools.map((sch, idx) => (
                          <option key={`pickup-school-${sch.name}-${idx}`} value={sch.name}>
                            {sch.name}
                          </option>
                        ))}
                        {addrState && (
                          <option value={OTHER_SCHOOL_OPTION}>{OTHER_SCHOOL_OPTION}</option>
                        )}
                      </select>
                    </div>

                    {/* Custom School Name if "Other / Unlisted School" is chosen */}
                    {addrSchool === OTHER_SCHOOL_OPTION && (
                      <div className="space-y-1.5 sm:col-span-2">
                        <label className="text-[10px] font-black text-[#ff6b00] uppercase tracking-wider ml-1">
                          Enter School / Institution Name *
                        </label>
                        <input
                          type="text"
                          value={addrSchoolCustom}
                          onChange={(e) => setAddrSchoolCustom(e.target.value)}
                          placeholder={`Type school name in ${addrState || "this state"}...`}
                          className="w-full h-11 px-4 bg-white dark:bg-slate-900 border-2 border-[#ff6b00]/60 rounded-xl focus:border-[#ff6b00] outline-none transition-all text-xs text-slate-900 dark:text-white font-semibold shadow-sm"
                        />
                      </div>
                    )}

                    {/* LGA Option (automatically selected when a listed school is picked) */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 ml-1">
                        <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                          Local Government Area (LGA) *
                        </label>
                        {matchedSchoolObj && addrLga === matchedSchoolObj.lga && (
                          <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                            Auto-selected
                          </span>
                        )}
                      </div>
                      <select 
                        value={addrLga}
                        onChange={(e) => setAddrLga(e.target.value)}
                        disabled={!addrState}
                        className="w-full h-11 px-4 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-xl focus:border-[#ff6b00] outline-none transition-all text-xs text-slate-900 dark:text-white font-semibold disabled:opacity-50 shadow-sm"
                      >
                        <option value="">
                          {addrState && addrSchool && addrSchool !== OTHER_SCHOOL_OPTION
                            ? "Detecting LGA..."
                            : "Select LGA"}
                        </option>
                        {addrState && (NIGERIAN_LGAS[addrState] || []).map((l, idx) => (
                          <option key={`seller-lga-${l}-${idx}`} value={l}>{l}</option>
                        ))}
                      </select>
                      {matchedSchoolObj && addrLga && (
                        <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 ml-1">
                          Located in {addrLga} LGA ({addrState})
                        </p>
                      )}
                    </div>

                    {/* Location in the school (Popular Presets + Custom Option) */}
                    <div className="space-y-1.5 sm:col-span-2">
                      <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider ml-1">
                        Location in the School (Popular Spots) *
                      </label>
                      <select
                        value={schoolLocationPreset}
                        onChange={(e) => {
                          setSchoolLocationPreset(e.target.value);
                          if (e.target.value !== "✍️ Other / Custom School Location...") {
                            setSchoolLocationCustom("");
                          }
                        }}
                        className="w-full h-11 px-3 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-xl focus:border-[#ff6b00] outline-none transition-all text-xs text-slate-900 dark:text-white font-semibold shadow-sm"
                      >
                        {POPULAR_SCHOOL_PICKUP_LOCATIONS.map((preset, idx) => (
                          <option key={`pickup-loc-preset-${idx}`} value={preset}>
                            {preset}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Custom School Location Input if "Other" is chosen */}
                  {schoolLocationPreset === "✍️ Other / Custom School Location..." && (
                    <div className="space-y-1.5 pt-1">
                      <label className="text-[10px] font-black text-[#ff6b00] uppercase tracking-wider ml-1">
                        Type Your Custom School Area / Landmark *
                      </label>
                      <input 
                        type="text"
                        value={schoolLocationCustom}
                        onChange={(e) => setSchoolLocationCustom(e.target.value)}
                        placeholder="e.g., Faculty of Engineering Front Foyer, Hall 2 Common Room, etc."
                        className="w-full h-11 px-4 bg-white dark:bg-slate-900 border-2 border-[#ff6b00]/60 rounded-xl focus:border-[#ff6b00] outline-none transition-all text-xs text-slate-900 dark:text-white font-semibold shadow-sm"
                      />
                    </div>
                  )}

                  {/* Address in the School */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider ml-1">
                      Address in the School (Hall, Department, Room, or Block) *
                    </label>
                    <input 
                      ref={schoolAddressInputRef}
                      type="text"
                      value={schoolAddress}
                      onChange={(e) => {
                        setSchoolAddress(e.target.value);
                        if (filledCompiledFeedback) setFilledCompiledFeedback(false);
                      }}
                      placeholder="e.g. Hall 3 Room 12, Department of Chemistry Block B, or Campus Staff Quarter 4"
                      className="w-full h-11 px-4 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-xl focus:border-[#ff6b00] outline-none transition-all text-xs text-slate-900 dark:text-white font-semibold shadow-sm"
                    />
                  </div>

                  {/* Compiled Address Summary Preview (Tap/Click to fill Address in the School) */}
                  {location && (
                    <button
                      type="button"
                      onClick={() => {
                        const compiledText = location.trim();
                        if (!compiledText) return;
                        lastAutoCompiledAddressRef.current = compiledText;
                        setSchoolAddress(compiledText);
                        setFilledCompiledFeedback(true);
                        setTimeout(() => {
                          setFilledCompiledFeedback(false);
                        }, 2500);
                        schoolAddressInputRef.current?.focus();
                      }}
                      title="Tap or click to fill this compiled address into Address in the School"
                      className="w-full text-left p-3.5 bg-emerald-50/60 hover:bg-emerald-100/70 dark:bg-emerald-950/20 dark:hover:bg-emerald-950/40 rounded-xl text-xs font-medium border border-emerald-200/80 hover:border-emerald-400 dark:border-emerald-800/40 dark:hover:border-emerald-600/70 flex items-start gap-2.5 transition-all cursor-pointer active:scale-[0.99] shadow-sm"
                    >
                      <span className="text-[#ff6b00] text-base leading-none mt-0.5">📍</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[10px] font-black text-emerald-800 dark:text-emerald-300 uppercase tracking-widest">
                            Compiled Campus Pickup Location
                          </span>
                          <span className="text-[10px] font-bold text-[#ff6b00] dark:text-orange-400">
                            {filledCompiledFeedback || schoolAddress.trim() === location.trim()
                              ? "Filled into Address in the School ✓"
                              : "Tap to fill Address in the School"}
                          </span>
                        </div>
                        <p className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 break-words">
                          {location}
                        </p>
                      </div>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        </div>

        <div className={formStep === "images" ? "space-y-6" : "hidden"}>
        {category !== "Food & Drinks" && !isFoodAndDrinks && (
          <div className="space-y-4">
            <div className="flex items-center justify-between ml-1">
              <label className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">{type === "service" ? "Service Showcase Images" : "Product Images"}</label>
              <div className="flex gap-3 items-center">
                <span className="text-[10px] font-bold text-slate-400">Max 5 images</span>
              </div>
            </div>
            
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
              {images.map((img, index) => (
                <div key={`${img.substring(0, 50)}-${index}`} className="relative aspect-square rounded-2xl overflow-hidden border border-slate-100 dark:border-slate-800 shadow-sm group">
                  <img src={img} alt={`Preview ${index}`} className="w-full h-full object-cover" />
                  
                  {/* Action Overlay */}
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2">
                    <label className="p-2 bg-white/20 hover:bg-white/40 backdrop-blur-md text-white rounded-xl cursor-pointer transition-all active:scale-95">
                      <input 
                        type="file" 
                        accept="image/*" 
                        className="hidden" 
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setLoading(true);
                            try {
                              const base64 = await compressImage(file);
                              const updated = [...images];
                              updated[index] = base64;
                              setImages(updated);
                            } finally {
                              setLoading(false);
                            }
                          }
                        }}
                      />
                      <RefreshCw className="w-4 h-4" />
                    </label>
                    <button
                      type="button"
                      onClick={() => removeImage(index)}
                      className="p-2 bg-red-600/80 hover:bg-red-600 text-white rounded-xl transition-all active:scale-95 shadow-lg"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {index === 0 && (
                    <div className="absolute bottom-0 left-0 right-0 py-1 bg-black/60 text-white text-[8px] font-black text-center uppercase tracking-widest backdrop-blur-sm">
                      Main Profile/Thumbnail
                    </div>
                  )}
                </div>
              ))}
              
              {images.length < 5 && (
                <label className="aspect-square border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer group">
                  <input 
                    type="file" 
                    accept="image/*" 
                    multiple
                    onChange={handleImageChange} 
                    className="hidden" 
                  />
                  <Upload className="w-6 h-6 text-slate-300 dark:text-slate-600 group-hover:text-indigo-500 transition-colors mb-1" />
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Add Image</span>
                </label>
              )}
            </div>
          </div>
        )}

        {isFoodAndDrinks && (
          <div className="space-y-6 p-6 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-[2rem]">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">Menu Items</h4>
                <p className="text-[10px] text-slate-500 font-medium tracking-tight">Add individual food items with their own prices and photos</p>
              </div>
              <button 
                type="button"
                onClick={() => setMenuItems([...menuItems, { id: Math.random().toString(36).substr(2, 9), name: "", price: 0, measureType: "piece", measureAmount: 1, imageUrl: "" }])}
                className="flex items-center gap-2 px-4 py-2 bg-slate-900 dark:bg-slate-800 text-white dark:text-indigo-500 rounded-xl text-[10px] font-bold hover:bg-slate-800 transition-all shadow-sm"
              >
                <Plus className="w-3 h-3" />
                Add Menu Item
              </button>
            </div>

            <div className="space-y-4">
              {menuItems.map((item, index) => (
                <div key={`edit-menu-${item.id || ""}-${index}`} className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 flex flex-col gap-4 shadow-sm relative group">
                  <button 
                    type="button"
                    onClick={() => setMenuItems(menuItems.filter((_, i) => i !== index))}
                    className="absolute -top-2 -right-2 p-1.5 bg-red-100 dark:bg-red-900/20 text-red-600 rounded-lg opacity-0 group-hover:opacity-100 transition-all hover:bg-red-200"
                  >
                    <X className="w-3 h-3" />
                  </button>

                  <div className="flex gap-4">
                    <label className="w-20 h-20 rounded-xl bg-slate-50 dark:bg-slate-800 border border-dashed border-slate-200 dark:border-slate-700 flex flex-col items-center justify-center cursor-pointer overflow-hidden shrink-0 group/img">
                      {item.imageUrl ? (
                        <img src={item.imageUrl} alt={item.name} className="w-full h-full object-cover" />
                      ) : (
                        <>
                          <ImageIcon className="w-5 h-5 text-slate-300 dark:text-slate-600 group-hover/img:text-indigo-500 mb-1" />
                          <span className="text-[8px] font-bold text-slate-400">Photo</span>
                        </>
                      )}
                      <input 
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const base64 = await compressImage(file);
                            const updated = [...menuItems];
                            updated[index].imageUrl = base64;
                            setMenuItems(updated);
                          }
                        }}
                      />
                    </label>

                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input 
                        placeholder="Item Name (e.g. Egusi Soup)"
                        value={item.name}
                        onChange={(e) => {
                          const updated = [...menuItems];
                          updated[index].name = e.target.value;
                          setMenuItems(updated);
                        }}
                        className="w-full h-10 px-4 bg-slate-50 dark:bg-slate-850 border border-slate-250 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-905 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-purple-500"
                      />
                      <div className="relative">
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">₦</span>
                        <input 
                          type="number"
                          placeholder="Price"
                          value={item.price || ""}
                          onChange={(e) => {
                            const updated = [...menuItems];
                            updated[index].price = parseFloat(e.target.value) || 0;
                            setMenuItems(updated);
                          }}
                          className="w-full h-10 pl-8 pr-4 bg-slate-50 dark:bg-slate-850 border border-slate-250 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-905 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-purple-500"
                        />
                      </div>
                      <select
                        value={item.measureType || "piece"}
                        onChange={(e) => {
                          const updated = [...menuItems];
                          updated[index].measureType = e.target.value;
                          setMenuItems(updated);
                        }}
                        className="w-full h-10 px-4 bg-slate-50 dark:bg-slate-850 border border-slate-250 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-905 dark:text-white outline-none focus:ring-2 focus:ring-purple-500 appearance-none"
                      >
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="piece">Per Piece</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="spoon">Per Spoon</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="plate">Per Plate</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="cup">Per Cup</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="kg">Per KG</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="wrap">Per Wrap</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="bottle">Per Bottle</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="pack">Per Pack</option>
                      </select>
                      <input 
                        type="number"
                        placeholder="Amount (e.g. 1)"
                        value={item.measureAmount || 1}
                        onChange={(e) => {
                          const updated = [...menuItems];
                          updated[index].measureAmount = parseFloat(e.target.value) || 1;
                          setMenuItems(updated);
                        }}
                        className="w-full h-10 px-4 bg-slate-50 dark:bg-slate-850 border border-slate-250 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-905 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-purple-500"
                      />
                    </div>
                  </div>
                </div>
              ))}
              
              {menuItems.length === 0 && (
                <div className="py-6 text-center bg-white/50 dark:bg-slate-900/30 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                  <p className="text-[10px] font-bold text-slate-400">No menu items added. Your main product price will apply.</p>
                </div>
              )}
            </div>
          </div>
        )}
        </div>

        <div className={formStep === "pricing" ? "space-y-6" : "hidden"}>


        {type === "service" && (
          <div className="space-y-6 p-6 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-[2rem]">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">Service Options & Styling Menu</h4>
                <p className="text-[10px] text-slate-500 font-medium tracking-tight">Add individual style variations, sub-services, or package options with their own images and pricing</p>
              </div>
              <button 
                type="button"
                onClick={() => setMenuItems([...menuItems, { id: Math.random().toString(36).substr(2, 9), name: "", price: 0, measureType: "style", measureAmount: 1, imageUrl: "" }])}
                className="flex items-center gap-2 px-4 py-2 bg-slate-900 dark:bg-slate-800 text-white dark:text-indigo-500 rounded-xl text-[10px] font-bold hover:bg-slate-800 transition-all shadow-sm"
              >
                <Plus className="w-3 h-3" />
                Add Service Option
              </button>
            </div>

            <div className="space-y-4">
              {menuItems.map((item, index) => (
                <div key={`edit-service-menu-${item.id || ""}-${index}`} className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 flex flex-col gap-4 shadow-sm relative group">
                  <button 
                    type="button"
                    onClick={() => setMenuItems(menuItems.filter((_, i) => i !== index))}
                    className="absolute -top-2 -right-2 p-1.5 bg-red-100 dark:bg-red-900/20 text-red-600 rounded-lg opacity-0 group-hover:opacity-100 transition-all hover:bg-red-200"
                  >
                    <X className="w-3 h-3" />
                  </button>

                  <div className="flex gap-4">
                    <label className="w-20 h-20 rounded-xl bg-slate-50 dark:bg-slate-800 border border-dashed border-slate-200 dark:border-slate-700 flex flex-col items-center justify-center cursor-pointer overflow-hidden shrink-0 group/img">
                      {item.imageUrl ? (
                        <img src={item.imageUrl} alt={item.name} className="w-full h-full object-cover" />
                      ) : (
                        <>
                          <ImageIcon className="w-5 h-5 text-slate-300 dark:text-slate-600 group-hover/img:text-indigo-500 mb-1" />
                          <span className="text-[8px] font-bold text-slate-400">Photo</span>
                        </>
                      )}
                      <input 
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const base64 = await compressImage(file);
                            const updated = [...menuItems];
                            updated[index].imageUrl = base64;
                            setMenuItems(updated);
                          }
                        }}
                      />
                    </label>

                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input 
                        placeholder="Option Name (e.g. Knotless Braids)"
                        value={item.name}
                        onChange={(e) => {
                          const updated = [...menuItems];
                          updated[index].name = e.target.value;
                          setMenuItems(updated);
                        }}
                        className="w-full h-10 px-4 bg-slate-50 dark:bg-slate-855 border border-slate-250 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-905 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-purple-500"
                      />
                      <div className="relative">
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">₦</span>
                        <input 
                          type="number"
                          placeholder="Price"
                          value={item.price || ""}
                          onChange={(e) => {
                            const updated = [...menuItems];
                            updated[index].price = parseFloat(e.target.value) || 0;
                            setMenuItems(updated);
                          }}
                          className="w-full h-10 pl-8 pr-4 bg-slate-50 dark:bg-slate-855 border border-slate-250 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-905 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-purple-500"
                        />
                      </div>
                      <select
                        value={item.measureType || "style"}
                        onChange={(e) => {
                          const updated = [...menuItems];
                          updated[index].measureType = e.target.value;
                          setMenuItems(updated);
                        }}
                        className="w-full h-10 px-4 bg-slate-50 dark:bg-slate-855 border border-slate-250 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-950 dark:text-white outline-none focus:ring-2 focus:ring-purple-500 appearance-none"
                      >
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="style">Per Style</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="session">Per Session</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="hour">Per Hour</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="person">Per Person</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="service">Per Service</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="package">Per Package</option>
                      </select>
                      <input 
                        type="number"
                        placeholder="Multiplier (e.g. 1)"
                        value={item.measureAmount || 1}
                        onChange={(e) => {
                          const updated = [...menuItems];
                          updated[index].measureAmount = parseFloat(e.target.value) || 1;
                          setMenuItems(updated);
                        }}
                        className="w-full h-10 px-4 bg-slate-50 dark:bg-slate-855 border border-slate-250 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-905 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-purple-500"
                      />
                      <input 
                        type="text"
                        placeholder="Package Details / Inclusions (e.g. Attachment included, takes 3 hours)"
                        value={item.measureAmountDetail || ""}
                        onChange={(e) => {
                          const updated = [...menuItems];
                          updated[index].measureAmountDetail = e.target.value;
                          setMenuItems(updated);
                        }}
                        className="w-full h-10 px-4 bg-slate-50 dark:bg-slate-855 border border-slate-250 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-905 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-purple-500 sm:col-span-2"
                      />
                    </div>
                  </div>
                </div>
              ))}
              
              {menuItems.length === 0 && (
                <div className="py-6 text-center bg-white/50 dark:bg-slate-900/30 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                  <p className="text-[10px] font-bold text-slate-400 font-sans">No options added yet. Your main catalog item price will apply.</p>
                </div>
              )}
            </div>
          </div>
        )}
        </div>

        {error && (
          <div ref={bottomErrorRef} className="p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-2xl text-red-600 dark:text-red-400 text-xs font-bold flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Foot Navigation / Submit Button */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-4 border-t border-slate-100 dark:border-zinc-800">
          {!isEditingPublished && (
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={handleSaveAsDraft}
                disabled={savingDraft || loading}
                className="h-14 min-h-[3.5rem] shrink-0 px-5 py-3.5 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/30 dark:hover:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {savingDraft ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>Save as Draft</span>
              </button>
              {isEditingExistingDraft && (
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  disabled={savingDraft || loading}
                  className="h-14 min-h-[3.5rem] shrink-0 px-4 py-3.5 bg-red-50 hover:bg-red-100 dark:bg-red-950/30 dark:hover:bg-red-950/50 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/40 rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  title="Delete Draft"
                >
                  <Trash2 className="w-4 h-4" />
                  <span className="hidden sm:inline">Delete</span>
                </button>
              )}
            </div>
          )}

          {formStep !== "details" && (
            <button 
              type="button"
              onClick={() => {
                const steps: ("details" | "pricing" | "logistics" | "images")[] = ["details", "pricing", "logistics", "images"];
                const currentIdx = steps.indexOf(formStep);
                if (currentIdx > 0) setFormStep(steps[currentIdx - 1]);
              }}
              className="w-full sm:w-auto sm:flex-1 h-14 min-h-[3.5rem] shrink-0 px-6 py-3.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-2xl font-black text-xs sm:text-sm uppercase tracking-widest transition-all border-none outline-none cursor-pointer flex items-center justify-center"
            >
              Back
            </button>
          )}

          {formStep !== "images" ? (
            <button 
              type="button"
              onClick={() => {
                const steps: ("details" | "pricing" | "logistics" | "images")[] = ["details", "pricing", "logistics", "images"];
                const currentIdx = steps.indexOf(formStep);
                if (currentIdx < steps.length - 1) setFormStep(steps[currentIdx + 1]);
              }}
              className="w-full sm:w-auto sm:flex-1 h-14 min-h-[3.5rem] shrink-0 px-6 py-3.5 bg-purple-600 hover:bg-purple-700 text-white rounded-2xl font-black text-xs sm:text-sm uppercase tracking-widest transition-all border-none outline-none cursor-pointer shadow-md flex items-center justify-center"
            >
              Continue
            </button>
          ) : (
            <div className="w-full sm:flex-1 flex flex-col gap-3">
              <div className="p-3.5 bg-orange-50/50 dark:bg-orange-950/20 rounded-2xl border border-orange-200/50 dark:border-orange-900/30 text-left space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-orange-900 dark:text-orange-200">
                  <ShieldCheck className="w-4 h-4 text-[#ff6b00] shrink-0" />
                  <span>Merchant Authenticity & Copyright Warranty</span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed font-medium">
                  By publishing, you certify that all listing descriptions are accurate, product photos belong to you or are legally authorized, and this item complies with campus rules and consumer protection standards.
                </p>
              </div>

              <motion.button 
                whileHover={{ scale: 1.02, boxShadow: "0px 10px 30px rgba(249, 115, 22, 0.35)" }}
                whileTap={{ scale: 0.98 }}
                type="submit"
                disabled={loading || savingDraft}
                className="w-full h-14 min-h-[3.5rem] shrink-0 py-3.5 px-6 bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-600 hover:to-amber-700 text-white rounded-2xl font-black text-xs sm:text-sm uppercase tracking-widest transition-all flex items-center justify-center gap-2.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer border-none outline-none focus-visible:ring-2 focus-visible:ring-[#ff6b00]"
              >
              {loading ? (
                <div className="flex items-center gap-2 text-white">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span className="text-[10px] sm:text-[11px] font-bold tracking-tight">
                    {loadingMessage || "Publishing..."}
                  </span>
                </div>
              ) : (
                isEditingExistingDraft ? "Finish & Publish" : editingProduct ? "Update Listing" : "Publish Product"
              )}
            </motion.button>
          </div>
        )}
      </div>
      </form>
    </div>
  );
}
