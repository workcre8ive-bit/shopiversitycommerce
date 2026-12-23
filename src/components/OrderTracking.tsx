import React from "react";
import { resolveSafeImageSrc, handleSafeImageError } from "../lib/imageFallback";
import { createPortal } from "react-dom";
import { Order, UserProfile } from "../types";
import { auth, db } from "../firebase";
import { collection, query, where, orderBy, onSnapshot, doc, updateDoc, addDoc, getDoc, getDocs, increment, serverTimestamp, limit } from "firebase/firestore";
import { 
  ShoppingBag, 
  Package, 
  Truck, 
  CheckCircle, 
  Clock, 
  MapPin, 
  CreditCard, 
  Wallet, 
  Loader2, 
  X, 
  Trash2, 
  ShieldCheck, 
  AlertCircle, 
  Zap, 
  Copy, 
  ArrowLeft, 
  ExternalLink,
  Info,
  Building,
  ShieldAlert,
  Phone,
  Edit2,
  Check,
  Search,
  ArrowUpDown,
  Calendar
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { cn, cleanPinInput, sanitizeContactPhone, resolveUserPhone, resolveUserDeliveryAddress, formatSellerDeliverySchedule } from "../lib/utils";
import { handleFirestoreError, handleListenerError, isFirestoreQuotaError, notifyFirestoreQuotaExceeded, OperationType } from "../lib/firebase-errors";
import { getCachedUserProfile } from "../lib/profileCache";
import { formatEntityTag } from "../utils/userTags";
import { usePaystackPayment } from "../hooks/usePaystackPayment";
import { getPaystackPublicKey, getSyncPaystackPublicKey } from "../utils/paystackConfig";
import ReceiptModal from "./ReceiptModal";
import ReviewSuccessModal from "./ReviewSuccessModal";
import RefundRequestModal from "./RefundRequestModal";
import CancelRefundModal from "./CancelRefundModal";
import OrderAuditTrailModal from "./OrderAuditTrailModal";
import OrderDisputeModal from "./OrderDisputeModal";
import { Star, MessageSquare, AlertTriangle, ExternalLink as ExternalLinkIcon, Shield, History, Undo2, KeyRound, Lock } from "lucide-react";
import { notifyOrderCompleted, notifyOrderReachedBuyer, syncUnpaidOrdersForReminders } from "../utils/orderEmailNotifications";
import {
  releaseOrderInventoryAfter24h,
  releaseExpiredOrdersInventoryBatch,
  fetchOrderLiveAvailableStock,
  reclaimOrderInventoryOnPost24hPayment,
  reduceUnpaidOrderQuantityToAvailable,
  calculateReducedOrderMetrics,
  shouldReleaseOrderInventoryAfter24h,
  isOrderOver24HoursUncompleted
} from "../lib/orderInventoryLifecycle";
import {
  resolveOrderPayableBreakdown,
  calculateDeliveryCommission,
  calculateBuyerRefundExcludingPaystack
} from "../../shared/pricingFees";

interface OrderTrackingProps {
  setActiveTab: (tab: string) => void;
  onBack?: () => void;
  userProfile?: UserProfile | null;
  initialOrderId?: string | null;
  onOrderFocused?: () => void;
}

export default function OrderTracking({ setActiveTab, onBack, userProfile, initialOrderId, onOrderFocused }: OrderTrackingProps) {
  const [orders, setOrders] = React.useState<Order[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [markingId, setMarkingId] = React.useState<string | null>(null);
  const [highlightedOrderId, setHighlightedOrderId] = React.useState<string | null>(null);
  const orderCardRefs = React.useRef<Record<string, HTMLDivElement | null>>({});
  const [currentTime, setCurrentTime] = React.useState(Date.now());
  const [orderToPay, setOrderToPay] = React.useState<Order | null>(null);
  const [selectedReceiptOrder, setSelectedReceiptOrder] = React.useState<Order | null>(null);
  const [reviewingOrderId, setReviewingOrderId] = React.useState<string | null>(null);
  const [reviewRating, setReviewRating] = React.useState(5);
  const [reviewComment, setReviewComment] = React.useState("");
  const [submittingReview, setSubmittingReview] = React.useState(false);
  const [isReviewSuccessOpen, setIsReviewSuccessOpen] = React.useState(false);
  const [submittedReviewInfo, setSubmittedReviewInfo] = React.useState<{ rating: number; comment: string; productName?: string } | null>(null);

  // New states for ID verification
  const [showIdVerification, setShowIdVerification] = React.useState(false);
  const [productIdInput, setProductIdInput] = React.useState("");
  const [verifyingOrder, setVerifyingOrder] = React.useState<Order | null>(null);
  const [verificationError, setVerificationError] = React.useState<string | null>(null);
  const [confirmingDelivery, setConfirmingDelivery] = React.useState(false);
  const [isVerifyingPayment, setIsVerifyingPayment] = React.useState(false);

  // New states for Refund, Cancellation, Dispute, and Audit Trail
  const [refundModalOrder, setRefundModalOrder] = React.useState<Order | null>(null);
  const [cancelRefundOrder, setCancelRefundOrder] = React.useState<Order | null>(null);
  const [disputeModalOrder, setDisputeModalOrder] = React.useState<Order | null>(null);
  const [auditModalOrder, setAuditModalOrder] = React.useState<Order | null>(null);
  const [paymentError, setPaymentError] = React.useState<string | null>(null);
  const [paymentNotice, setPaymentNotice] = React.useState<string | null>(null);
  const [stockConflictByOrder, setStockConflictByOrder] = React.useState<
    Record<string, { availableStock: number; isDeleted: boolean; requestedQty: number; checkedAt: number }>
  >({});
  const [resolvingStockOrderId, setResolvingStockOrderId] = React.useState<string | null>(null);
  const [editingDeliveryOrderId, setEditingDeliveryOrderId] = React.useState<string | null>(null);
  const [editBuyerPhone, setEditBuyerPhone] = React.useState<string>("");
  const [editDeliveryAddress, setEditDeliveryAddress] = React.useState<string>("");
  const [editSaveToProfile, setEditSaveToProfile] = React.useState<boolean>(true);
  const [savingDeliveryInfo, setSavingDeliveryInfo] = React.useState<boolean>(false);
  const [deliveryInfoFeedback, setDeliveryInfoFeedback] = React.useState<
    Record<string, { type: "success" | "error"; text: string }>
  >({});
  const [orderStatusFilter, setOrderStatusFilter] = React.useState<"all" | "action_needed" | "active" | "completed" | "cancelled">("all");
  const [orderSearchQuery, setOrderSearchQuery] = React.useState("");
  const [orderSortBy, setOrderSortBy] = React.useState<"action_first" | "newest" | "oldest">("action_first");
  const [buyerPinInputs, setBuyerPinInputs] = React.useState<Record<string, string>>({});
  const [buyerPinErrors, setBuyerPinErrors] = React.useState<Record<string, string | null>>({});
  const [verifyingDeliveryPinOrderId, setVerifyingDeliveryPinOrderId] = React.useState<string | null>(null);
  const [reportingNonDeliveryOrderId, setReportingNonDeliveryOrderId] = React.useState<string | null>(null);
  const [nonDeliveryReasonInput, setNonDeliveryReasonInput] = React.useState<string>("");
  const [submittingNonDeliveryId, setSubmittingNonDeliveryId] = React.useState<string | null>(null);
  const [nonDeliveryFeedback, setNonDeliveryFeedback] = React.useState<Record<string, string>>({});

  const handleReportCourierNonDelivery = async (order: Order) => {
    if (!auth.currentUser || !order.logisticsId || order.logisticsId === "outsourced") return;
    const reason = nonDeliveryReasonInput.trim() || "Buyer reported courier failed to deliver package after pickup.";
    setSubmittingNonDeliveryId(order.id);
    setPaymentError(null);
    try {
      const nowIso = new Date().toISOString();
      const defaultId = `DEF_NONDEL_${order.id}_${Date.now()}`;
      const productValue = Number(order.itemSubtotal || order.totalPrice || 0);

      await addDoc(collection(db, "logistics_defaults"), {
        id: defaultId,
        orderId: order.id,
        logisticsId: order.logisticsId,
        logisticsName: order.logisticsName || "Logistics Partner",
        sellerId: order.sellerId,
        sellerName: order.sellerName || "Merchant",
        buyerId: order.buyerId,
        buyerName: order.buyerName || "Buyer",
        productName: order.productName,
        productValueNgn: productValue,
        defaultType: "non_delivery_to_buyer",
        reason,
        reportedByUid: auth.currentUser.uid,
        reportedByRole: "buyer",
        deductedAmountNgn: 0,
        status: "pending_admin_forfeiture",
        appealStatus: "none",
        sellerCompensationStatus: "pending_review",
        sellerCompensationAmount: productValue,
        createdAt: nowIso,
        updatedAt: nowIso
      });

      await updateDoc(doc(db, "orders", order.id), {
        nonDeliveryReportedAt: nowIso,
        nonDeliveryReportReason: reason,
        disputeStatus: "active",
        disputeReason: `Courier Non-Delivery Escalation: ${reason}`,
        disputedAt: nowIso,
        updatedAt: nowIso
      });

      void fetch("/api/logistics/report-default", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultId,
          orderId: order.id,
          logisticsId: order.logisticsId,
          logisticsName: order.logisticsName || "Logistics Partner",
          sellerId: order.sellerId,
          sellerName: order.sellerName || "Merchant",
          buyerId: order.buyerId,
          buyerName: order.buyerName || "Buyer",
          buyerEmail: auth.currentUser.email || (order as any).buyerEmail,
          productName: order.productName,
          productValueNgn: productValue,
          defaultType: "non_delivery_to_buyer",
          reason,
          pendingReviewOnly: true
        })
      }).catch(() => {});

      setReportingNonDeliveryOrderId(null);
      setNonDeliveryReasonInput("");
      setNonDeliveryFeedback((prev) => ({
        ...prev,
        [order.id]: "Non-delivery reported to Shopiversity Admin for courier ₦5,000 collateral forfeiture review."
      }));
    } catch (err: any) {
      setPaymentError(err?.message || "Failed to report non-delivery. Please try again.");
    } finally {
      setSubmittingNonDeliveryId(null);
    }
  };

  const basePaystackConfig = {
    reference: `ORD_${Date.now()}`,
    email: auth.currentUser?.email || "",
    amount: Math.round((orderToPay ? resolveOrderPayableBreakdown(orderToPay, true).totalPayable : 0) * 100),
    publicKey: getSyncPaystackPublicKey(),
  };

  const initializePayment = usePaystackPayment(basePaystackConfig);

  const triggerOrderPayment = (order: Order) => {
    void triggerPaystackPayment(order);
  };

  const handleWaitForRefill = async (order: Order) => {
    if (!auth.currentUser) return;
    setResolvingStockOrderId(order.id);
    setPaymentError(null);
    try {
      const nowIso = new Date().toISOString();
      await updateDoc(doc(db, "orders", order.id), {
        waitingForRefill: true,
        waitingForRefillAt: nowIso,
        updatedAt: nowIso
      });
      if (order.sellerId) {
        const conflict = stockConflictByOrder[order.id];
        await addDoc(collection(db, "notifications"), {
          userId: order.sellerId,
          title: "Buyer Waiting for Stock Refill",
          message: `${order.buyerName || "A buyer"} wants to pay for ${order.quantity}x ${order.productName}, but only ${conflict?.availableStock ?? 0} unit(s) are currently in stock. Refill inventory so they can complete payment.`,
          type: "stock",
          isRead: false,
          createdAt: nowIso
        }).catch(() => {});
      }
      setPaymentNotice(`Order kept active! You are now waiting for ${order.sellerName || "the seller"} to refill ${order.productName}.`);
    } catch (err: any) {
      console.error("Failed to mark waiting for refill:", err);
      setPaymentError(err?.message || "Could not update order refill preference.");
    } finally {
      setResolvingStockOrderId(null);
    }
  };

  const handleReduceOrderToAvailableAndPay = async (order: Order, availableStock: number) => {
    if (!auth.currentUser || availableStock <= 0) return;
    setResolvingStockOrderId(order.id);
    setPaymentError(null);
    try {
      const updatedOrder = await reduceUnpaidOrderQuantityToAvailable(order, availableStock);
      setStockConflictByOrder((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      setPaymentNotice(`Order quantity adjusted to ${availableStock} unit(s) (₦${updatedOrder.totalPrice.toLocaleString()}). Opening Paystack...`);
      await triggerPaystackPayment(updatedOrder);
    } catch (err: any) {
      console.error("Failed to reduce order quantity:", err);
      setPaymentError(err?.message || "Could not reduce order quantity. Please try again.");
    } finally {
      setResolvingStockOrderId(null);
    }
  };

  const handleCancelAfter24hStockShortage = async (order: Order) => {
    if (!auth.currentUser) return;
    setResolvingStockOrderId(order.id);
    setPaymentError(null);
    try {
      const nowIso = new Date().toISOString();
      await updateDoc(doc(db, "orders", order.id), {
        status: "cancelled",
        cancelledAt: nowIso,
        cancellationReason: "Cancelled by buyer due to stock shortage after 24-hour hold",
        waitingForRefill: false,
        updatedAt: nowIso
      });
      void syncUnpaidOrdersForReminders([{ ...order, status: "cancelled" }]);
      if (order.sellerId) {
        await addDoc(collection(db, "notifications"), {
          userId: order.sellerId,
          title: "Order Cancelled After 24h Hold",
          message: `${order.buyerName || "Buyer"} cancelled their uncompleted order for ${order.productName} due to insufficient stock after the 24-hour hold.`,
          type: "order",
          isRead: false,
          createdAt: nowIso
        }).catch(() => {});
      }
      setStockConflictByOrder((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      setOrderToPay(null);
      setPaymentNotice(`Order for ${order.productName} has been cancelled.`);
    } catch (err: any) {
      console.error("Failed to cancel order:", err);
      setPaymentError(err?.message || "Could not cancel this order. Please try again.");
    } finally {
      setResolvingStockOrderId(null);
    }
  };

  const triggerPaystackPayment = async (order: Order) => {
    if (!auth.currentUser) return;
    setPaymentError(null);
    setPaymentNotice(null);

    const isRegularOnlineDelivery =
      order.paymentMethod === "online" &&
      order.paymentStatus !== "paid" &&
      (order.deliveryType || "").toLowerCase() === "delivery" &&
      !order.isOneDollar &&
      !order.ticketTierId;
    const isCourierAccepted =
      order.logisticsOfferStatus === "accepted" || order.kwikTrackingUrl === "outsourced";

    if (isRegularOnlineDelivery && !isCourierAccepted) {
      setPaymentError(
        order.logisticsId || order.logisticsName
          ? `Online payment cannot be completed yet. Please wait for ${order.logisticsName || "the selected delivery company"} to accept your dispatch request.`
          : "Online payment cannot be completed yet. Please wait for the seller to accept your order, select a delivery partner, and for the delivery company to accept."
      );
      return;
    }

    let activeOrder = order;
    let releasedAt24h = Boolean(activeOrder.inventoryReleasedAfter24h);

    // Ensure 24-hour inventory return runs before checking live stock if hold elapsed
    if (shouldReleaseOrderInventoryAfter24h(activeOrder)) {
      const justReleased = await releaseOrderInventoryAfter24h(activeOrder);
      if (justReleased) {
        releasedAt24h = true;
        activeOrder = { ...activeOrder, inventoryReleasedAfter24h: true };
      }
    }

    const isPost24hUnpaidGood =
      activeOrder.type !== "service" &&
      !activeOrder.ticketTierId &&
      activeOrder.paymentStatus !== "paid" &&
      (releasedAt24h || isOrderOver24HoursUncompleted(activeOrder));

    if (isPost24hUnpaidGood && !activeOrder.inventoryReclaimedAfter24h) {
      try {
        const liveStock = await fetchOrderLiveAvailableStock(activeOrder);
        const requestedQty = Math.max(1, Math.floor(Number(activeOrder.quantity || 1)));
        if (liveStock.isDeleted || liveStock.availableStock < requestedQty) {
          setStockConflictByOrder((prev) => ({
            ...prev,
            [activeOrder.id]: {
              availableStock: liveStock.availableStock,
              isDeleted: liveStock.isDeleted,
              requestedQty,
              checkedAt: Date.now()
            }
          }));
          setOrderToPay(null);
          setMarkingId(null);
          setIsVerifyingPayment(false);
          setPaymentError(
            liveStock.isDeleted || liveStock.availableStock <= 0
              ? `"${activeOrder.productName}" is currently out of stock after the 24-hour hold. You can wait for refills or cancel the order.`
              : `Only ${liveStock.availableStock} unit(s) of "${activeOrder.productName}" are currently available (you ordered ${requestedQty}). Choose to wait for refills, reduce to ${liveStock.availableStock}, or cancel.`
          );
          return;
        }
        setStockConflictByOrder((prev) => {
          if (!prev[activeOrder.id]) return prev;
          const next = { ...prev };
          delete next[activeOrder.id];
          return next;
        });
      } catch (stockCheckErr) {
        console.warn("Live stock check notice:", stockCheckErr);
      }
    }

    setOrderToPay(activeOrder);

    const activePublicKey = await getPaystackPublicKey();
    if (!activePublicKey) {
      setMarkingId(null);
      setIsVerifyingPayment(false);
      setPaymentError(
        "Paystack Public Key is not configured. Please add VITE_PAYSTACK_PUBLIC_KEY in environment settings."
      );
      return;
    }

    const buyerEmail = auth.currentUser?.email || currentUser?.email || "buyer@shopiversity.edu";
    const ref = `ORD_${activeOrder.id}_${Date.now()}`;
    const payableBreakdown = resolveOrderPayableBreakdown(activeOrder, true);
    const amountInKobo = Math.round(payableBreakdown.totalPayable * 100);
    const deliverySplit = calculateDeliveryCommission(payableBreakdown.deliveryFee);

    initializePayment({
      publicKey: activePublicKey,
      amount: amountInKobo,
      email: buyerEmail,
      reference: ref,
      metadata: {
        orderId: activeOrder.id,
        productId: activeOrder.productId,
        productName: activeOrder.productName,
        buyerId: auth.currentUser?.uid,
        sellerId: activeOrder.sellerId,
        deliveryType: activeOrder.deliveryType || "pickup",
        deliveryFee: payableBreakdown.deliveryFee,
        paystackFee: payableBreakdown.paystackFee,
        fulfillmentStatus: activeOrder.paymentMethod === "pod" ? "Delivery Received - Payment Required" : "Order Paid via Paystack"
      },
      onSuccess: async (response: any) => {
        setIsVerifyingPayment(true);
        try {
          // Perform server-side Paystack transaction verification
          const verifyRes = await fetch(`/api/paystack/verify/${response.reference}`);
          const verifyData = await verifyRes.json();

          if (!verifyData.success && verifyData.status !== "success") {
            console.warn("Paystack server verify response:", verifyData);
            if (verifyData.error && verifyData.error.includes("secret key not configured")) {
              console.log("Paystack verified via popup callback in development:", response.reference);
            } else {
              throw new Error(verifyData.message || verifyData.error || "Payment verification failed on Paystack");
            }
          }

          // Reclaim inventory on post-24h payment when units had returned to live stock
          if (releasedAt24h && !activeOrder.inventoryReclaimedAfter24h) {
            await reclaimOrderInventoryOnPost24hPayment(
              { ...activeOrder, inventoryReleasedAfter24h: true },
              activeOrder.quantity
            ).catch((reclaimErr) => {
              console.warn("Post-24h inventory reclaim notice:", reclaimErr);
            });
          }

          // If it's a Pay on Delivery order, trigger server-side POD verification
          if (activeOrder.paymentMethod === "pod") {
            try {
              await fetch("/api/orders/verify-pod-payment", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  orderId: activeOrder.id,
                  paymentReference: response.reference,
                  buyerId: auth.currentUser?.uid,
                  amountExpected: activeOrder.totalPrice,
                  buyerDeliveryConfirmed: true,
                }),
              });
            } catch (podErr) {
              console.warn("POD server verification fallback:", podErr);
            }
          }

          const eff = getEffectiveStatus(activeOrder);
          const isDeliverySettled =
            activeOrder.paymentMethod === "pod" ||
            Boolean(activeOrder.buyerDeliveryConfirmed) ||
            Boolean(activeOrder.handoverVerified) ||
            Boolean(activeOrder.courierHandedOver) ||
            activeOrder.type === "service" ||
            eff === "payment_required" ||
            eff === "delivered";

          if (isDeliverySettled) {
            await processDeliveryConfirmation(activeOrder, response.reference);
            setPaymentNotice(`Payment of ₦${payableBreakdown.totalPayable.toLocaleString()} confirmed! Funds are securely settled through SHOPIVERSITY Escrow.`);
          } else {
            const nowIso = new Date().toISOString();
            const nextStatus = activeOrder.ticketTierId
              ? "acquired"
              : activeOrder.type === "service"
                ? "accepted"
                : activeOrder.logisticsOfferStatus === "accepted"
                  ? "logistics_booked"
                  : activeOrder.logisticsId || activeOrder.logisticsName
                    ? "logistics_pending"
                    : "Pending Seller Acceptance";
            await updateDoc(doc(db, "orders", activeOrder.id), {
              paymentStatus: "paid",
              paymentReference: response.reference,
              awaitingLogisticsBeforePayment: false,
              itemSubtotal: payableBreakdown.itemSubtotal,
              deliveryFee: payableBreakdown.deliveryFee,
              deliveryPrice: payableBreakdown.deliveryFee,
              paystackFee: payableBreakdown.paystackFee,
              totalPrice: payableBreakdown.totalPayable,
              deliveryCommissionRate: deliverySplit.deliveryCommissionRate,
              deliveryCommissionAmount: deliverySplit.deliveryCommissionAmount,
              courierNetEarnings: deliverySplit.courierNetEarnings,
              escrowSelected: activeOrder.isOneDollar ? true : activeOrder.escrowSelected,
              escrowStatus: "held",
              payoutStatus: "escrow",
              status: nextStatus,
              waitingForRefill: false,
              paymentVerifiedAt: nowIso,
              updatedAt: nowIso,
              paymentReceipt: {
                ...(activeOrder.paymentReceipt || {}),
                receiptNumber: activeOrder.paymentReceipt?.receiptNumber || `PSK-${Date.now().toString().slice(-6)}`,
                orderId: activeOrder.id,
                transactionId: response.reference,
                paymentReference: response.reference,
                paymentMethod: "online",
                provider: "paystack",
                amountPaid: payableBreakdown.totalPayable,
                currency: "NGN",
                platformFee: payableBreakdown.paystackFee,
                buyerName: activeOrder.buyerName || "Buyer",
                productName: activeOrder.productName,
                quantity: activeOrder.quantity || 1,
                deliveryType: activeOrder.deliveryType || "delivery",
                logisticsPartner: activeOrder.logisticsName,
                verificationTimestamp: nowIso,
                escrowStatus: "held",
                status: "paid",
                verifiedStatus: "paid"
              }
            });
            void syncUnpaidOrdersForReminders([{ ...activeOrder, paymentStatus: "paid", status: nextStatus }]);
            setPaymentNotice(`Payment of ₦${payableBreakdown.totalPayable.toLocaleString()} confirmed via Paystack! Funds are securely held in SHOPIVERSITY Escrow.`);
          }

          setOrderToPay(null);
        } catch (err: any) {
          console.error("Payment confirmation error:", err);
          setPaymentError(err?.message || "Failed to confirm payment on Paystack.");
        } finally {
          setIsVerifyingPayment(false);
          setMarkingId(null);
        }
      },
      onClose: () => {
        setMarkingId(null);
        setIsVerifyingPayment(false);
        setPaymentError(
          activeOrder.paymentMethod === "pod"
            ? "Payment pending. Your package handover is confirmed, and requires Paystack payment settlement to complete the transaction."
            : "Payment window closed. Order remains awaiting payment confirmation."
        );
      }
    });
  };

  React.useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const isCountdownFinished = (order: Order) => {
    if (!order.acceptedAt) return true;
    const acceptedTime = new Date(order.acceptedAt).getTime();
    const duration = (order.countdownDuration || 120) * 1000;
    const remainingMs = (acceptedTime + duration) - currentTime;
    return remainingMs <= 0;
  };

  React.useEffect(() => {
    const uid = userProfile?.uid || auth.currentUser?.uid;
    if (!uid) {
      setLoading(false);
      return;
    }

    const q = query(
      collection(db, "orders"),
      where("buyerId", "==", uid),
      limit(60)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const ordersData = Array.from(new Map(snapshot.docs.map(docSnap => {
        const d = { id: docSnap.id, ...docSnap.data() } as any;
        return [d.id, d];
      })).values())
        .filter((doc: any) => !doc.hiddenFromHistory)
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) as Order[];
      
      setOrders(ordersData);
      setLoading(false);
    }, (error) => {
      handleListenerError(error, OperationType.GET, "orders", () => setLoading(false));
    });

    return () => unsubscribe();
  }, [userProfile?.uid]);

  React.useEffect(() => {
    if (orders.length === 0) return;
    void releaseExpiredOrdersInventoryBatch(orders);
    const interval = setInterval(() => {
      void releaseExpiredOrdersInventoryBatch(orders);
    }, 60000);
    return () => clearInterval(interval);
  }, [orders]);

  React.useEffect(() => {
    if (!initialOrderId || loading || orders.length === 0) return;
    const matched = orders.find(
      (o) => o.id === initialOrderId || o.uniqueOrderId === initialOrderId
    );
    if (!matched) return;

    setHighlightedOrderId(matched.id);
    const el = orderCardRefs.current[matched.id];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    onOrderFocused?.();

    const timer = setTimeout(() => {
      setHighlightedOrderId((prev) => (prev === matched.id ? null : prev));
    }, 3200);
    return () => clearTimeout(timer);
  }, [initialOrderId, loading, orders, onOrderFocused]);

  const handleConfirmPickup = async (order: Order) => {
    if (!auth.currentUser) return;
    setMarkingId(order.id);
    try {
      const now = new Date().toISOString();
      // 1. If unpaid (Pay on Delivery or unpaid online), mark handover & pickup confirmed first, then request Paystack payment
      if (order.paymentStatus !== "paid") {
        await updateDoc(doc(db, "orders", order.id), {
          status: "payment_required",
          deliveryStatus: "delivered",
          buyerDeliveryConfirmed: true,
          buyerDeliveryConfirmedAt: now,
          handoverVerified: true,
          handoverVerifiedAt: now,
          deliveredAt: now,
          updatedAt: now
        });

        try {
          await fetch(`/api/orders/${order.id}/audit-event`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              orderId: order.id,
              eventType: "BUYER_DELIVERY_CONFIRMED",
              performedBy: auth.currentUser.uid,
              role: "buyer",
              actorName: order.buyerName || "Buyer",
              notes: "Buyer confirmed order pickup handover. Payment verification required.",
            }),
          });
        } catch (e) {}

        triggerOrderPayment(order);
        setMarkingId(null);
        return;
      }

      // 2. Move the order status to "Order Picked Up" & record handover verified
      await updateDoc(doc(db, "orders", order.id), {
        status: "Order Picked Up",
        deliveryStatus: "delivered",
        buyerDeliveryConfirmed: true,
        buyerDeliveryConfirmedAt: now,
        handoverVerified: true,
        handoverVerifiedAt: now,
        updatedAt: now
      });

      // 3. Already paid -> auto-complete
      await processDeliveryConfirmation(order);
      setMarkingId(null);
    } catch (err) {
      console.error("Pickup confirmation failed:", err);
      setPaymentError("Pickup confirmation failed. Please try again.");
      setMarkingId(null);
    }
  };

  const handleMarkAsDelivered = async (order: Order) => {
    if (!auth.currentUser) return;

    // Strict restriction: buyers can only confirm order when delivered (or dispatched by vendor for One Dollar)
    const effectiveStatus = getEffectiveStatus(order);
    const canConfirmOneDollar = order.isOneDollar && (effectiveStatus === "out_for_delivery" || effectiveStatus === "delivered" || effectiveStatus === "ready_for_pickup");
    if (order.deliveryType === "delivery" && effectiveStatus !== "delivered" && !canConfirmOneDollar) {
      setPaymentError("Order can only be confirmed once delivery PIN verification is completed.");
      return;
    }

    setMarkingId(order.id);
    try {
      // 1. If Pay on Delivery and not paid yet, enforce strict sequence:
      // Delivery Confirmed -> Payment Required -> Payment Verified -> Completed
      if (order.paymentMethod === "pod" && order.paymentStatus !== "paid") {
        await updateDoc(doc(db, "orders", order.id), {
          status: "payment_required",
          buyerDeliveryConfirmed: true,
          buyerDeliveryConfirmedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });

        try {
          await fetch(`/api/orders/${order.id}/audit-event`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              orderId: order.id,
              eventType: "BUYER_DELIVERY_CONFIRMED",
              performedBy: auth.currentUser.uid,
              role: "buyer",
              actorName: order.buyerName || "Buyer",
              notes: "Buyer confirmed delivery receipt. Final payment settlement required to complete order.",
            }),
          });
        } catch (e) {}

        triggerOrderPayment(order);
        setMarkingId(null);
        return;
      }

      // 2. Proceed directly to status update: 'Order Picked Up' or 'Order Delivered'
      const nextStatus = order.deliveryType === "pickup" ? "Order Picked Up" : "Order Delivered";
      await updateDoc(doc(db, "orders", order.id), {
        status: nextStatus,
        updatedAt: new Date().toISOString()
      });

      // 3. If it's unpaid, launch EscrowPay (marketplace) or Paystack (One Dollar) checkout
      if (order.paymentStatus !== "paid") {
        triggerOrderPayment(order);
        return;
      }

      // 4. If online paid, transition to Completed
      await processDeliveryConfirmation(order);
      setMarkingId(null);
    } catch (err) {
      console.error("Delivery confirmation error:", err);
      alert("An error occurred during delivery confirmation.");
      setMarkingId(null);
    }
  };

  const getPODCountdown = (order: Order) => {
    if (order.status !== "payment_required" && !(order.paymentMethod === "pod" && order.buyerDeliveryConfirmed && order.paymentStatus !== "paid")) return null;
    const baseTime = order.buyerDeliveryConfirmedAt || order.updatedAt || order.deliveredAt;
    if (!baseTime) return "30m 00s";
    const start = new Date(baseTime).getTime();
    const thirtyMins = 30 * 60 * 1000;
    const remaining = (start + thirtyMins) - currentTime;
    if (remaining <= 0) return "Settlement Window Overdue";
    const mins = Math.floor(remaining / (1000 * 60));
    const secs = Math.floor((remaining % (1000 * 60)) / 1000);
    return `${mins}m ${secs < 10 ? '0' : ''}${secs}s`;
  };

  const handleConfirmDeliveryReceipt = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!verifyingOrder) return;

    // Strict restriction: buyers can only confirm order when delivered, ready for pickup, or vendor-dispatched (One Dollar)
    const effectiveStatus = getEffectiveStatus(verifyingOrder);
    const isPickupOrder = (verifyingOrder.deliveryType || "").toLowerCase() === "pickup";
    const canConfirmOneDollar = verifyingOrder.isOneDollar && (effectiveStatus === "out_for_delivery" || effectiveStatus === "delivered" || effectiveStatus === "ready_for_pickup");
    if (!isPickupOrder && effectiveStatus !== "delivered" && !canConfirmOneDollar) {
      setVerificationError("Order can only be confirmed once it has been delivered by the courier.");
      return;
    }

    setVerificationError(null);
    setConfirmingDelivery(true);
    try {
      const requiresPayment = verifyingOrder.paymentStatus !== "paid";
      const now = new Date().toISOString();

      if (requiresPayment) {
        // Handover verified first, then Paystack payment settlement
        const updatePayload: any = {
          status: "payment_required",
          deliveryStatus: "delivered",
          buyerDeliveryConfirmed: true,
          buyerDeliveryConfirmedAt: now,
          handoverVerified: true,
          handoverVerifiedAt: now,
          deliveredAt: now,
          deliveryAttemptStatus: "success",
          updatedAt: now
        };
        try {
          await updateDoc(doc(db, "orders", verifyingOrder.id), updatePayload);
        } catch (dbErr) {
          console.warn("Direct Firestore update fallback error:", dbErr);
        }
        setOrders(prev => prev.map(o => o.id === verifyingOrder.id ? { ...o, ...updatePayload } : o));
        setShowIdVerification(false);
        const orderToTrigger = { ...verifyingOrder, ...updatePayload };
        setVerifyingOrder(null);
        setProductIdInput("");
        triggerOrderPayment(orderToTrigger);
      } else {
        // Next stage: Order Completed (Escrow Funds Released to Vendor)
        const updatePayload: any = {
          status: "completed",
          deliveryStatus: "delivered",
          buyerDeliveryConfirmed: true,
          buyerDeliveryConfirmedAt: now,
          handoverVerified: true,
          handoverVerifiedAt: now,
          deliveredAt: now,
          completedAt: now,
          escrowStatus: verifyingOrder.isOneDollar ? "released" : (verifyingOrder.escrowSelected === false ? "not_applicable" : "released"),
          paymentStatus: "paid",
          deliveryAttemptStatus: "success",
          updatedAt: now
        };
        try {
          await updateDoc(doc(db, "orders", verifyingOrder.id), updatePayload);
        } catch (dbErr) {
          console.warn("Direct Firestore update fallback error:", dbErr);
        }
        const completedOrderId = verifyingOrder.id;
        setOrders(prev => prev.map(o => o.id === completedOrderId ? { ...o, ...updatePayload } : o));
        await processDeliveryConfirmation(verifyingOrder);
        setShowIdVerification(false);
        setVerifyingOrder(null);
        setProductIdInput("");
        setReviewingOrderId(completedOrderId);
      }
    } catch (err: any) {
      console.error("Delivery confirmation error:", err);
      setVerificationError(err.message || "An error occurred during delivery confirmation.");
    } finally {
      setConfirmingDelivery(false);
    }
  };

  const submitReview = async (order: Order) => {
    if (!auth.currentUser) return;
    
    setSubmittingReview(true);
    const finalComment = reviewComment.trim() || (
      reviewRating === 5 ? "Excellent experience, highly recommended!" :
      reviewRating === 4 ? "Great product and smooth campus delivery!" :
      reviewRating === 3 ? "Good purchase, arrived as expected." :
      reviewRating === 2 ? "Fair experience." : "Could be better."
    );

    try {
      await addDoc(collection(db, "reviews"), {
        orderId: order.id,
        productId: order.productId,
        buyerId: auth.currentUser.uid,
        buyerName: currentUser?.displayName || "Anonymous",
        rating: reviewRating,
        comment: finalComment,
        createdAt: new Date().toISOString()
      });

      // Update product rating (simplified)
      const productRef = doc(db, "products", order.productId);
      const productSnap = await getDoc(productRef);
      if (productSnap.exists()) {
        const productData = productSnap.data();
        const currentRating = productData.rating || 0;
        const currentCount = productData.reviewCount || 0;
        const newCount = currentCount + 1;
        const newRating = ((currentRating * currentCount) + reviewRating) / newCount;
        
        await updateDoc(productRef, {
          rating: newRating,
          reviewCount: newCount
        });
      }

      await updateDoc(doc(db, "orders", order.id), {
        hasReviewed: true
      });

      const submittedRating = reviewRating;
      const submittedComment = reviewComment;
      const productName = order.productName;

      setReviewingOrderId(null);
      setReviewComment("");
      setReviewRating(5);

      setSubmittedReviewInfo({
        rating: submittedRating,
        comment: submittedComment,
        productName
      });
      setIsReviewSuccessOpen(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, "reviews");
    } finally {
      setSubmittingReview(false);
    }
  };

  const getComplaintCountdown = (order: Order) => {
    if (order.status !== "completed") return null;
    const isPaid = order.paymentStatus === "paid" || order.paymentMethod === "online";
    if (!isPaid) return null;
    
    const baseTime = order.deliveredAt || order.updatedAt || order.createdAt;
    if (!baseTime) return null;
    
    const deliveredAt = new Date(baseTime).getTime();
    const seventyTwoHours = 72 * 60 * 60 * 1000;
    const expiryTime = deliveredAt + seventyTwoHours;
    const remaining = expiryTime - currentTime;

    if (remaining <= 0) return "expired";

    const hours = Math.floor(remaining / (1000 * 60 * 60));
    const minutes = Math.floor((remaining % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((remaining % (1000 * 60)) / 1000);
    return `${hours}h ${minutes}m ${seconds}s left`;
  };

  const [currentUser, setCurrentUser] = React.useState<UserProfile | null>(
    () => userProfile || getCachedUserProfile(auth.currentUser?.uid)
  );

  React.useEffect(() => {
    if (userProfile !== undefined) {
      setCurrentUser(userProfile);
      return;
    }
    if (!auth.currentUser) return;
    const unsub = onSnapshot(doc(db, "users", auth.currentUser.uid), (doc) => {
      if (doc.exists()) setCurrentUser(doc.data() as UserProfile);
    }, (error) => {
      if (isFirestoreQuotaError(error)) {
        notifyFirestoreQuotaExceeded(`users/${auth.currentUser?.uid}`);
        return;
      }
      console.warn("OrderTracking user profile subscription notice:", error);
    });
    return () => unsub();
  }, [userProfile]);

  const processDeliveryConfirmation = async (order: Order, paymentReference?: string) => {
    try {
      // Fetch product serial number if it's a good
      let serialNumber = order.serialNumber;
      if (!serialNumber) {
        try {
          const productDoc = await getDoc(doc(db, "products", order.productId));
          if (productDoc.exists()) {
            serialNumber = productDoc.data().serialNumber;
          }
        } catch (err) {
          console.error("Error fetching serial number:", err);
        }
      }

      const updateData: any = {
        status: "completed",
        deliveredAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        payoutStatus: order.escrowSelected === false ? "released" : "escrow",
        escrowStatus: order.escrowSelected === false ? "not_applicable" : "released",
        paymentStatus: "paid",
        serialNumber: serialNumber || "N/A"
      };

      if (paymentReference) {
        updateData.paymentReference = paymentReference;
      }

      await updateDoc(doc(db, "orders", order.id), updateData);
      void syncUnpaidOrdersForReminders([{ ...order, paymentStatus: "paid", status: "completed" }]);

      // Notify seller
      await addDoc(collection(db, "notifications"), {
        userId: order.sellerId,
        title: "Order Completed!",
        message: `The buyer has confirmed delivery and paid for ${order.productName}.`,
        type: "order",
        isRead: false,
        createdAt: new Date().toISOString()
      });

      // Notify buyer
      await addDoc(collection(db, "notifications"), {
        userId: auth.currentUser?.uid,
        title: "Order Success!",
        message: `You have successfully completed the order of ${order.productName}. Thank you for shopping!`,
        type: "order",
        isRead: false,
        createdAt: new Date().toISOString()
      });

      // Brevo Automated Transactional Emails to Buyer, Seller, and Logistics Company (if applicable)
      void notifyOrderCompleted({
        orderId: order.id,
        order,
        buyerEmail: (order as any).buyerEmail || auth.currentUser?.email,
        sellerEmail: (order as any).sellerEmail,
        logisticsEmail: (order as any).logisticsEmail
      });

      // Automatically trigger rating popup for buyer upon order completion
      setReviewingOrderId(order.id);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setMarkingId(null);
    }
  };

  const handleBuyerVerifyDeliveryPin = async (order: Order) => {
    if (!auth.currentUser) return;
    const enteredPin = cleanPinInput(buyerPinInputs[order.id]);
    if (!enteredPin || enteredPin.length < 4) {
      setBuyerPinErrors((prev) => ({
        ...prev,
        [order.id]: "Enter the 6-digit Delivery PIN sent by your delivery service or in your email."
      }));
      return;
    }

    setVerifyingDeliveryPinOrderId(order.id);
    setBuyerPinErrors((prev) => ({ ...prev, [order.id]: null }));

    try {
      const validPins = new Set<string>();
      if (order.deliveryPin) validPins.add(cleanPinInput(order.deliveryPin));
      if (order.deliveryOtp) validPins.add(cleanPinInput(order.deliveryOtp));

      let dlvSnap: any = null;
      const dlvRef = doc(db, "logistics_deliveries", `DLV_${order.id}`);
      try {
        dlvSnap = await getDoc(dlvRef);
        if (dlvSnap.exists()) {
          const dlvData = dlvSnap.data();
          if (dlvData?.deliveryPin) validPins.add(cleanPinInput(dlvData.deliveryPin));
          if (dlvData?.deliveryOtp) validPins.add(cleanPinInput(dlvData.deliveryOtp));
        }
      } catch {}

      if (validPins.size === 0) {
        setBuyerPinErrors((prev) => ({
          ...prev,
          [order.id]: "Your delivery service has not sent a Delivery PIN yet. Please wait until they press Send Delivery PIN."
        }));
        setVerifyingDeliveryPinOrderId(null);
        return;
      }

      if (!validPins.has(enteredPin)) {
        setBuyerPinErrors((prev) => ({
          ...prev,
          [order.id]: "Incorrect Delivery PIN. Please check the 6-digit PIN from your delivery service or email."
        }));
        setVerifyingDeliveryPinOrderId(null);
        return;
      }

      const now = new Date().toISOString();

      // Mark logistics delivery record as delivered & PIN verified
      try {
        if (dlvSnap && dlvSnap.exists()) {
          await updateDoc(dlvRef, {
            status: "delivered",
            deliveryPinVerified: true,
            deliveryPinVerifiedAt: now,
            courierHandedOver: true,
            updatedAt: now
          });
        }
      } catch (dlvErr) {
        console.warn("Could not sync delivery PIN verification to logistics_deliveries:", dlvErr);
      }

      if (order.paymentMethod === "pod" && order.paymentStatus !== "paid") {
        const podUpdate = {
          deliveryPinVerified: true,
          deliveryPinVerifiedAt: now,
          deliveryStatus: "delivered",
          logisticsStatus: "delivered",
          courierHandedOver: true,
          courierHandedOverAt: now,
          handoverVerified: true,
          handoverVerifiedAt: now,
          buyerDeliveryConfirmed: true,
          buyerDeliveryConfirmedAt: now,
          deliveredAt: now,
          deliveryAttemptStatus: "success",
          status: "payment_required",
          updatedAt: now
        };
        await updateDoc(doc(db, "orders", order.id), podUpdate);
        setBuyerPinInputs((prev) => ({ ...prev, [order.id]: "" }));
        triggerOrderPayment({ ...order, ...podUpdate } as Order);
        return;
      }

      const deliveredUpdate = {
        deliveryPinVerified: true,
        deliveryPinVerifiedAt: now,
        deliveryStatus: "delivered",
        logisticsStatus: "delivered",
        courierHandedOver: true,
        courierHandedOverAt: now,
        handoverVerified: true,
        handoverVerifiedAt: now,
        buyerDeliveryConfirmed: true,
        buyerDeliveryConfirmedAt: now,
        deliveredAt: now,
        deliveryAttemptStatus: "success",
        status: "Order Delivered",
        updatedAt: now
      };
      await updateDoc(doc(db, "orders", order.id), deliveredUpdate);

      if (order.logisticsId && order.logisticsId !== "outsourced") {
        void addDoc(collection(db, "notifications"), {
          userId: order.logisticsId,
          title: "Delivery PIN Verified by Buyer 🎉",
          message: `${order.buyerName || "Buyer"} entered the Delivery PIN for "${order.productName}". Delivery marked complete!`,
          type: "order",
          isRead: false,
          createdAt: now
        }).catch(() => {});
      }

      void notifyOrderReachedBuyer({
        orderId: order.id,
        order: { ...order, ...deliveredUpdate },
        logisticsName: order.logisticsName,
        logisticsCompanyId: order.logisticsId,
        logisticsEmail: order.logisticsEmail,
        sellerEmail: (order as any).sellerEmail
      });

      setBuyerPinInputs((prev) => ({ ...prev, [order.id]: "" }));
      await processDeliveryConfirmation({ ...order, ...deliveredUpdate } as Order);
    } catch (err: any) {
      console.error("Delivery PIN verification failed:", err);
      setBuyerPinErrors((prev) => ({
        ...prev,
        [order.id]: err?.message || "Failed to verify Delivery PIN. Please try again."
      }));
    } finally {
      setVerifyingDeliveryPinOrderId(null);
    }
  };

  const handleSaveBuyerContactAndAddress = async (order: Order) => {
    const cleanPhone = sanitizeContactPhone(editBuyerPhone);
    const cleanAddr = editDeliveryAddress.trim();
    const isDelivery = (order.deliveryType || "").toLowerCase() === "delivery";

    if (!cleanPhone || cleanPhone.replace(/\D/g, "").length < 7) {
      setDeliveryInfoFeedback((prev) => ({
        ...prev,
        [order.id]: { type: "error", text: "Please enter a valid contact phone number (at least 7 digits)." }
      }));
      return;
    }

    if (isDelivery && cleanAddr.length < 4) {
      setDeliveryInfoFeedback((prev) => ({
        ...prev,
        [order.id]: { type: "error", text: "Please enter a full delivery address for your courier." }
      }));
      return;
    }

    setSavingDeliveryInfo(true);
    try {
      const nowIso = new Date().toISOString();
      await updateDoc(doc(db, "orders", order.id), {
        buyerPhone: cleanPhone,
        ...(cleanAddr ? { deliveryAddress: cleanAddr } : {}),
        updatedAt: nowIso
      });

      try {
        const dlvRef = doc(db, "logistics_deliveries", `DLV_${order.id}`);
        const dlvSnap = await getDoc(dlvRef);
        if (dlvSnap.exists()) {
          await updateDoc(dlvRef, {
            buyerPhone: cleanPhone,
            ...(cleanAddr ? { buyerAddress: cleanAddr } : {}),
            updatedAt: nowIso
          });
        }
      } catch (dlvErr) {
        console.warn("Unable to sync delivery contact update to logistics_deliveries:", dlvErr);
      }

      if (editSaveToProfile && auth.currentUser) {
        const profUpdates: Record<string, any> = { phoneNumber: cleanPhone };
        if (cleanAddr) profUpdates.deliveryAddress = cleanAddr;
        updateDoc(doc(db, "users", auth.currentUser.uid), profUpdates).catch((err) => {
          console.warn("Unable to save buyer contact to profile:", err);
        });
      }

      setEditingDeliveryOrderId(null);
      setDeliveryInfoFeedback((prev) => ({
        ...prev,
        [order.id]: { type: "success", text: "Contact phone and delivery address updated." }
      }));
    } catch (err: any) {
      setDeliveryInfoFeedback((prev) => ({
        ...prev,
        [order.id]: { type: "error", text: err?.message || "Could not update delivery details." }
      }));
    } finally {
      setSavingDeliveryInfo(false);
    }
  };

  const getStatusIcon = (status: string, deliveryType?: string) => {
    switch (status) {
      case "awaiting_payment": return <Clock className="w-5 h-5 text-amber-500 animate-pulse" />;
      case "completed": return <CheckCircle className="w-5 h-5 text-emerald-500" />;
      case "delivered": return <Package className="w-5 h-5 text-emerald-500" />;
      case "acquired": return <CheckCircle className="w-5 h-5 text-emerald-600" />;
      case "cancelled": return <X className="w-5 h-5 text-red-500" />;
      case "payment_required": return <CreditCard className="w-5 h-5 text-amber-500 animate-pulse" />;
      case "out_for_delivery": return <MapPin className="w-5 h-5 text-orange-500 animate-bounce" />;
      case "transit": return <Truck className="w-5 h-5 text-purple-500 animate-pulse" />;
      case "logistics_pending": return <Clock className="w-5 h-5 text-amber-500 animate-pulse" />;
      case "logistics_booked": return <Truck className="w-5 h-5 text-indigo-500" />;
      case "ready_for_pickup": return <Package className="w-5 h-5 text-emerald-500" />;
      case "accepted": return <CheckCircle className="w-5 h-5 text-blue-500" />;
      case "pending": return <Clock className="w-5 h-5 text-indigo-500 animate-pulse" />;
      default: return <Package className="w-5 h-5 text-indigo-500" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "awaiting_payment": return "bg-amber-50 text-amber-600 animate-pulse border border-amber-200/50";
      case "completed": return "bg-emerald-50 text-emerald-600 border border-emerald-200/60";
      case "delivered": return "bg-emerald-50 text-emerald-600 font-bold border border-emerald-200";
      case "acquired": return "bg-emerald-100 text-emerald-700 font-bold";
      case "cancelled": return "bg-red-50 text-red-600 border border-red-200";
      case "payment_required": return "bg-amber-50 text-amber-600 font-bold border border-amber-200 animate-pulse";
      case "out_for_delivery": return "bg-orange-50 text-orange-600 font-bold border border-orange-200";
      case "transit": return "bg-purple-50 text-purple-600 font-bold border border-purple-200";
      case "logistics_pending": return "bg-amber-50 text-amber-600 font-bold border border-amber-200";
      case "logistics_booked": return "bg-indigo-50 text-indigo-600 font-bold border border-indigo-200";
      case "ready_for_pickup": return "bg-emerald-50 text-emerald-600 font-black animate-pulse border border-emerald-200/55";
      case "accepted": return "bg-blue-50 text-blue-600 border border-blue-200";
      case "pending": return "bg-indigo-50 text-indigo-600 border border-indigo-200";
      default: return "bg-indigo-50 text-indigo-600";
    }
  };

  const getEffectiveStatus = (order: Order) => {
    const s = (order.status || "").trim();
    const sLower = s.toLowerCase();
    const isPickupOrder = (order.deliveryType || "").toLowerCase() === "pickup";

    if (sLower === "cancelled") return "cancelled";
    if (sLower === "completed") return "completed";
    if (sLower === "payment_required" || sLower === "payment required") return "payment_required";

    // Ready at Pickup Station (check BEFORE transit/logistics flags for pickup orders so seller pressing Ready for Pickup always shows checked!)
    if (
      isPickupOrder &&
      (s === "Ready For Pickup" ||
        s === "Ready For Delivery" ||
        sLower === "ready_for_pickup" ||
        s === "Ready at Pickup Station" ||
        s === "Out To Pickup Station" ||
        order.deliveryStatus === "ready_for_pickup") &&
      !order.buyerDeliveryConfirmed &&
      !order.handoverVerified &&
      !order.courierHandedOver &&
      s !== "Order Picked Up" &&
      sLower !== "delivered" &&
      s !== "Order Delivered" &&
      order.deliveryStatus !== "delivered" &&
      order.logisticsStatus !== "delivered"
    ) {
      return "ready_for_pickup";
    }

    // 6. Delivered / Handover Verified stage
    if (
      sLower === "delivered" ||
      sLower === "acquired" ||
      s === "Order Delivered" ||
      Boolean(order.courierHandedOver) ||
      Boolean(order.handoverVerified) ||
      Boolean(order.buyerDeliveryConfirmed) ||
      order.deliveryStatus === "delivered" ||
      order.logisticsStatus === "delivered" ||
      (isPickupOrder && s === "Order Picked Up")
    ) {
      return "delivered";
    }

    const isCourierAccepted =
      order.logisticsOfferStatus === "accepted" || order.kwikTrackingUrl === "outsourced";
    const isRegularOnlineDelivery =
      order.paymentMethod === "online" &&
      order.paymentStatus !== "paid" &&
      !isPickupOrder &&
      !order.isOneDollar &&
      !order.ticketTierId;

    if (sLower === "awaiting_payment" && (!isRegularOnlineDelivery || isCourierAccepted)) {
      return "awaiting_payment";
    }

    // Unpaid online delivery orders transition to awaiting_payment strictly once the chosen courier accepts
    if (isRegularOnlineDelivery && isCourierAccepted && !order.awaitingLogisticsBeforePayment) {
      return "awaiting_payment";
    }

    const isDeclinedLogistics = order.logisticsOfferStatus === "declined" || sLower === "declined_by_logistics";
    const hasPhysicalHandover = Boolean(
      order.productHandedOver ||
      order.sellerHandoverVerified ||
      order.pickedUpAt ||
      order.handedOverBySellerAt ||
      sLower === "picked_up" ||
      s === "Order Picked Up" ||
      s === "Package Picked Up from Merchant" ||
      s === "Package Picked Up from Seller" ||
      s === "Handed Over to Logistics" ||
      sLower === "handed_over" ||
      order.deliveryStatus === "picked_up" ||
      order.logisticsStatus === "picked_up"
    );

    // 5. Out For Delivery stage (Rider on the way / arrived at buyer's doorstep)
    if (
      s === "Out For Delivery" ||
      sLower === "out_for_delivery" ||
      order.deliveryStatus === "out_for_delivery" ||
      order.logisticsStatus === "out_for_delivery" ||
      order.deliveryStatus === "in_transit" ||
      order.logisticsStatus === "in_transit"
    ) {
      return "out_for_delivery";
    }

    // 4. In Transit stage (ONLY after Courier verifies Seller Handover PIN / physical handover — or external outsourced dispatch)
    if (
      hasPhysicalHandover ||
      (
        !isDeclinedLogistics &&
        sLower !== "logistics_booked" &&
        sLower !== "logistics_pending" &&
        order.deliveryStatus !== "booked" &&
        order.logisticsOfferStatus !== "pending" &&
        (order.kwikTrackingUrl === "outsourced" || (!order.logisticsAcceptedAt && order.logisticsOfferStatus !== "accepted")) &&
        (
          s === "In Transit" ||
          sLower === "transit" ||
          sLower === "in_transit" ||
          order.deliveryStatus === "transit" ||
          order.logisticsStatus === "transit" ||
          (!isPickupOrder && s === "Order Picked Up")
        )
      )
    ) {
      return "transit";
    }

    // Fallback Ready at Station / Store for pickup orders
    if (
      isPickupOrder &&
      (s === "Ready For Pickup" || s === "Ready For Delivery" || sLower === "ready_for_pickup" || s === "Ready at Pickup Station" || s === "Out To Pickup Station" || order.deliveryStatus === "ready_for_pickup")
    ) {
      return "ready_for_pickup";
    }

    // 3b. Logistics booked / courier accepted job & heading to merchant to verify Seller Handover PIN
    if (
      !isPickupOrder &&
      !isDeclinedLogistics &&
      (
        order.logisticsOfferStatus === "accepted" ||
        Boolean(order.logisticsAcceptedAt) ||
        sLower === "logistics_booked" ||
        order.deliveryStatus === "booked"
      )
    ) {
      return "logistics_booked";
    }

    // 3a. Logistics requested / pending courier acceptance
    if (
      !isPickupOrder &&
      !isDeclinedLogistics &&
      (
        order.logisticsOfferStatus === "pending" ||
        sLower === "logistics_pending" ||
        order.logisticsId ||
        order.logisticsName ||
        (order.kwikRiderId && order.kwikRiderId.length > 0)
      )
    ) {
      return "logistics_pending";
    }

    // 2. Seller accepted & packaging
    if (sLower === "accepted" || sLower === "declined_by_logistics" || (!isPickupOrder && (s === "Ready For Pickup" || s === "Ready For Delivery" || sLower === "ready_for_pickup"))) {
      return "accepted";
    }

    // 1. Pending seller acceptance
    if (sLower === "pending" || s === "Pending Seller Acceptance") {
      return "pending";
    }

    return s;
  };

  const getStatusHeadingInfo = (order: Order, effectiveStatus: string) => {
    const isPickup = order.deliveryType === "pickup";
    switch (effectiveStatus) {
      case "pending":
        return {
          title: "Order Placed",
          subtitle: "Order submitted to seller. Awaiting seller acceptance."
        };
      case "accepted":
        return {
          title: "Seller Accepted Order",
          subtitle: "Merchant accepted your order and is packaging the items."
        };
      case "logistics_pending":
        return {
          title: "Awaiting Logistics Acceptance",
          subtitle: order.logisticsName 
            ? `Booking request sent to ${order.logisticsName}. Awaiting courier acceptance.`
            : "Seller has sent a booking request to campus courier. Awaiting acceptance."
        };
      case "logistics_booked":
        return {
          title: "Courier Assigned • Awaiting Pickup",
          subtitle: order.logisticsName 
            ? `${order.logisticsName} accepted booking and is heading to the merchant to verify the Handover PIN and collect your package.`
            : "Campus logistics partner accepted delivery and is heading to pickup from merchant."
        };
      case "transit":
        return {
          title: isPickup ? "En Route to Station" : "In Transit",
          subtitle: isPickup 
            ? "Package is en route to your designated campus pickup station." 
            : order.logisticsName 
              ? `${order.logisticsName} verified pickup from the merchant and is in transit with your order.`
              : "Logistics courier collected your package from the merchant and is in transit with your order."
        };
      case "ready_for_pickup":
        return {
          title: "Ready for Pickup",
          subtitle: "Package has arrived at the pickup station. Ready for your collection."
        };
      case "out_for_delivery":
        return {
          title: isPickup ? "Ready at Station" : (order.isOneDollar ? "Dispatched by Vendor" : "Out For Delivery"),
          subtitle: isPickup 
            ? "Package ready at designated pickup point."
            : order.isOneDollar
              ? "Vendor marked this One Dollar order as dispatched. Confirm delivery once received."
              : "Rider has arrived at your doorstep! Share your 6-digit Delivery PIN with the courier."
        };
      case "delivered":
        return {
          title: isPickup ? "Package Collected" : "Order Delivered",
          subtitle: isPickup 
            ? "Handover confirmed. Please inspect your package and complete order."
            : "Handover verified by courier! Please confirm delivery to release escrow funds."
        };
      case "payment_required":
        return {
          title: "POD Payment Required",
          subtitle: "Package received! Please complete your Paystack payment to finalize escrow settlement."
        };
      case "awaiting_payment":
        return {
          title:
            order.type === "service"
              ? "Awaiting Payment"
              : "Payment Processing",
          subtitle:
            order.type === "service"
              ? "Please complete payment via Paystack to finalize your service order."
              : "Your order remains in Payment Processing until Paystack verifies payment."
        };
      case "completed":
        return {
          title: "Order Completed",
          subtitle: "Delivery confirmed and escrow funds released to merchant and courier."
        };
      case "cancelled":
        return {
          title: "Order Cancelled",
          subtitle: "This order was cancelled."
        };
      default:
        return {
          title: effectiveStatus.replace(/_/g, " "),
          subtitle: "Order progress update."
        };
    }
  };

  const formatRemainingTime = (order: Order) => {
    // No countdown for pickup orders ("Out To Pickup Station" / pickup station countdown removed)
    if ((order.deliveryType || "").toLowerCase() === "pickup" || order.status === "Out To Pickup Station") {
      return null;
    }
    if ((order.status === "Out For Delivery" || order.status === "out_for_delivery") && order.acceptedAt) {
      const acceptedTime = new Date(order.acceptedAt).getTime();
      const duration = (order.countdownDuration || 120) * 1000;
      const remainingMs = (acceptedTime + duration) - currentTime;

      if (remainingMs <= 0) return "Ready to Confirm";
      
      const totalSeconds = Math.floor(remainingMs / 1000);
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = totalSeconds % 60;
      return `${minutes}m ${seconds}s left`;
    }
    return null;
  };

  const isOrderActionNeeded = React.useCallback((order: Order) => {
    const eff = getEffectiveStatus(order);
    if (eff === "completed" || eff === "cancelled" || order.status === "completed" || order.status === "cancelled") {
      return false;
    }
    const isDeliveryOrder = (order.deliveryType || "").toLowerCase() === "delivery";
    const missingContact = !sanitizeContactPhone(order.buyerPhone) || (isDeliveryOrder && !(order.deliveryAddress || "").trim());
    return (
      eff === "awaiting_payment" ||
      eff === "payment_required" ||
      eff === "delivered" ||
      eff === "ready_for_pickup" ||
      (order.type === "service" && String(order.paymentMethod || "").toLowerCase() === "physical") ||
      Boolean(stockConflictByOrder[order.id]) ||
      missingContact
    );
  }, [stockConflictByOrder]);

  const orderCounts = React.useMemo(() => {
    let active = 0;
    let actionNeeded = 0;
    let completed = 0;
    let cancelled = 0;
    for (const o of orders) {
      const eff = getEffectiveStatus(o);
      if (eff === "completed" || o.status === "completed") {
        completed++;
      } else if (eff === "cancelled" || o.status === "cancelled") {
        cancelled++;
      } else {
        active++;
        if (isOrderActionNeeded(o)) {
          actionNeeded++;
        }
      }
    }
    return {
      all: orders.length,
      active,
      actionNeeded,
      completed,
      cancelled,
    };
  }, [orders, isOrderActionNeeded]);

  const arrangedOrders = React.useMemo(() => {
    const q = orderSearchQuery.trim().toLowerCase();
    const filtered = orders.filter((order) => {
      const eff = getEffectiveStatus(order);
      const isCompleted = eff === "completed" || order.status === "completed";
      const isCancelled = eff === "cancelled" || order.status === "cancelled";

      if (orderStatusFilter === "action_needed" && !isOrderActionNeeded(order)) return false;
      if (orderStatusFilter === "active" && (isCompleted || isCancelled)) return false;
      if (orderStatusFilter === "completed" && !isCompleted) return false;
      if (orderStatusFilter === "cancelled" && !isCancelled) return false;

      if (q) {
        const orderRef = ((order as any).uniqueOrderId || order.id || "").toLowerCase();
        const haystack = [
          orderRef,
          orderRef.slice(-6),
          order.productName || "",
          order.sellerName || "",
          order.logisticsName || "",
          order.deliveryAddress || "",
          order.pickupStationName || "",
          order.location || "",
        ].join(" ").toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (highlightedOrderId) {
        if (a.id === highlightedOrderId && b.id !== highlightedOrderId) return -1;
        if (b.id === highlightedOrderId && a.id !== highlightedOrderId) return 1;
      }
      const timeA = new Date(a.createdAt || 0).getTime() || 0;
      const timeB = new Date(b.createdAt || 0).getTime() || 0;

      if (orderSortBy === "oldest") return timeA - timeB;
      if (orderSortBy === "newest") return timeB - timeA;

      const aAction = isOrderActionNeeded(a) ? 1 : 0;
      const bAction = isOrderActionNeeded(b) ? 1 : 0;
      if (aAction !== bAction) return bAction - aAction;

      const effA = getEffectiveStatus(a);
      const effB = getEffectiveStatus(b);
      const aActive = effA !== "completed" && effA !== "cancelled" ? 1 : 0;
      const bActive = effB !== "completed" && effB !== "cancelled" ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;

      return timeB - timeA;
    });

    return sorted;
  }, [orders, orderStatusFilter, orderSearchQuery, orderSortBy, highlightedOrderId, isOrderActionNeeded]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-purple-600 border-t-transparent" />
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
        <div className="w-32 h-32 bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-full flex items-center justify-center mb-8 shadow-inner">
          <ShoppingBag className="w-12 h-12 text-slate-200" />
        </div>
        <h3 className="text-2xl font-black text-slate-900 dark:text-white mb-3 tracking-tight">No orders found</h3>
        <p className="text-slate-500 dark:text-slate-400 max-w-xs mb-8 font-medium">When you shop from the campus marketplace, you'll be able to track your delivery progress right here.</p>
        <button
          onClick={() => setActiveTab("market")}
          className="px-8 py-4 bg-brand-gradient text-white rounded-2xl font-bold text-lg shadow-lg shadow-purple-200 dark:shadow-purple-900/20 hover:shadow-purple-300 transition-all active:scale-[0.98] flex items-center justify-center gap-2"
        >
          Explore Marketplace
          <Zap className="w-5 h-5 fill-current" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {paymentError && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900/50 flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <p className="text-xs font-semibold text-red-800 dark:text-red-200 leading-relaxed">
              {paymentError}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPaymentError(null)}
            className="p-1 text-red-500 hover:text-red-700 dark:hover:text-red-300 cursor-pointer shrink-0"
            aria-label="Dismiss payment error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {paymentNotice && (
        <div
          role="status"
          className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900/50 flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-200 leading-relaxed">
              {paymentNotice}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPaymentNotice(null)}
            className="p-1 text-emerald-600 hover:text-emerald-800 dark:hover:text-emerald-300 cursor-pointer shrink-0"
            aria-label="Dismiss payment notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center justify-between sm:justify-start gap-3 min-w-0">
          <div className="flex items-center gap-3 min-w-0">
            <button 
              onClick={onBack || (() => setActiveTab("market"))}
              className="p-2.5 min-w-[42px] min-h-[42px] flex items-center justify-center bg-white dark:bg-zinc-900 rounded-xl border border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700 transition-colors text-slate-600 dark:text-slate-300 group cursor-pointer shrink-0"
              title="Back to Market"
              aria-label="Back to Market"
            >
              <ArrowLeft className="w-5 h-5 group-hover:-translate-x-0.5 transition-transform" />
            </button>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-display tracking-tight leading-tight">My Orders</h2>
              <p className="text-xs sm:text-sm font-medium text-slate-500 dark:text-zinc-400 truncate">Track deliveries, PINs &amp; escrow</p>
            </div>
          </div>
          <div className="sm:hidden px-2.5 py-1.5 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-xl shrink-0">
            <span className="text-xs font-black text-slate-900 dark:text-white tabular-nums">{arrangedOrders.length}/{orders.length}</span>
          </div>
        </div>
        <div className="hidden sm:flex items-center gap-2 shrink-0">
          <div className="px-3.5 py-2 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-xl flex items-center gap-2">
            <span className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Showing</span>
            <span className="text-sm font-black text-slate-900 dark:text-white tabular-nums">{arrangedOrders.length} / {orders.length}</span>
          </div>
        </div>
      </div>

      {/* Orderly Organization Toolbar */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={orderSearchQuery}
              onChange={(e) => setOrderSearchQuery(e.target.value)}
              placeholder="Search by order ref (#ABC123), product, merchant, courier, or address..."
              className="w-full h-11 sm:h-9 pl-9 pr-8 text-xs bg-slate-50 dark:bg-zinc-800/70 border border-slate-200 dark:border-zinc-700 rounded-xl outline-none focus:border-orange-500 focus:bg-white dark:focus:bg-zinc-900 text-slate-800 dark:text-zinc-100 placeholder:text-slate-400"
            />
            {orderSearchQuery && (
              <button
                type="button"
                onClick={() => setOrderSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 p-1.5 cursor-pointer bg-transparent border-none"
                aria-label="Clear order search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 w-full md:w-auto">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider shrink-0">Sort:</span>
            <select
              value={orderSortBy}
              onChange={(e) => setOrderSortBy(e.target.value as any)}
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
            { id: "all", label: "All Orders", count: orderCounts.all },
            { id: "action_needed", label: "Needs Attention", count: orderCounts.actionNeeded, accent: "amber" },
            { id: "active", label: "In Progress", count: orderCounts.active },
            { id: "completed", label: "Completed", count: orderCounts.completed },
            { id: "cancelled", label: "Cancelled", count: orderCounts.cancelled },
          ] as const).map((tab) => {
            const isSelected = orderStatusFilter === tab.id;
            return (
              <button
                key={`buyer-order-tab-${tab.id}`}
                type="button"
                onClick={() => setOrderStatusFilter(tab.id)}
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

      {arrangedOrders.length === 0 ? (
        <div className="bg-white dark:bg-zinc-900 border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-orange-50 dark:bg-orange-950/30 text-orange-600 flex items-center justify-center mx-auto">
            <ShoppingBag className="w-6 h-6" />
          </div>
          <h4 className="font-bold text-sm text-slate-900 dark:text-zinc-100">No orders match your filter</h4>
          <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-sm mx-auto">
            Try clearing your search or switching back to All Orders.
          </p>
          <button
            type="button"
            onClick={() => {
              setOrderSearchQuery("");
              setOrderStatusFilter("all");
            }}
            className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer border-none"
          >
            Reset Filters
          </button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-5">
        {arrangedOrders.map((order, oIdx) => {
          const effectiveStatus = getEffectiveStatus(order);
          const remainingTime = formatRemainingTime(order);
          const shortRef = ((order as any).uniqueOrderId || order.id || "ORDER").slice(-6).toUpperCase();
          
          return (
            <motion.div
              key={`order-tracking-${order.id}-${oIdx}`}
              ref={(node) => {
                orderCardRefs.current[order.id] = node;
              }}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className={cn(
                "bg-white dark:bg-zinc-900 border rounded-2xl overflow-hidden transition-colors",
                highlightedOrderId === order.id
                  ? "border-[#ff6b00] ring-2 ring-[#ff6b00]/25"
                  : "border-slate-200/80 dark:border-zinc-800"
              )}
            >
              {/* Top Order Metadata Strip */}
              <div className="px-4 sm:px-7 py-3 bg-slate-50/70 dark:bg-zinc-800/40 border-b border-slate-100 dark:border-zinc-800 space-y-2 sm:space-y-0 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-2.5">
                {/* Mobile row 1 / Desktop left group */}
                <div className="flex items-center justify-between sm:justify-start gap-2 text-xs min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono font-black text-slate-900 dark:text-zinc-100 tabular-nums shrink-0">
                      #{shortRef}
                    </span>
                    <span className="text-slate-300 dark:text-zinc-600">·</span>
                    <span className="text-slate-600 dark:text-zinc-300 font-semibold tabular-nums truncate">
                      {order.createdAt ? new Date(order.createdAt).toLocaleDateString() : "Recent"}
                    </span>
                  </div>
                  <span className="sm:hidden text-sm font-black text-slate-900 dark:text-white tabular-nums shrink-0">
                    ₦{order.totalPrice.toLocaleString()}
                  </span>
                  {order.sellerName && (
                    <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-800 dark:text-zinc-100 font-bold truncate max-w-[240px]" title="Seller ID & Name">
                      Seller: {formatEntityTag({ uid: order.sellerId, uniqueCode: order.sellerCode, name: order.sellerName })}
                    </span>
                  )}
                  {(order.buyerId || order.buyerName) && (
                    <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 font-semibold truncate max-w-[240px]" title="Buyer ID & Name">
                      Buyer: {formatEntityTag({ uid: order.buyerId, uniqueCode: order.buyerCode, name: order.buyerName })}
                    </span>
                  )}
                </div>

                {/* Mobile row 2 / Desktop right group */}
                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-x-2.5 gap-y-1.5 text-[11px] sm:text-xs">
                  {order.sellerName && (
                    <span className="sm:hidden text-slate-600 dark:text-zinc-300 font-semibold truncate max-w-[55%]">
                      {order.sellerName}
                    </span>
                  )}
                  <span className="hidden sm:inline text-sm font-black text-slate-900 dark:text-white tabular-nums mr-1">
                    ₦{order.totalPrice.toLocaleString()}
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={cn(
                      "px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 border",
                      order.deliveryType === "delivery"
                        ? "bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 border-blue-200/70 dark:border-blue-900/50"
                        : "bg-white dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700"
                    )}>
                      {order.deliveryType === "delivery" ? <Truck className="w-3 h-3" /> : <Package className="w-3 h-3" />}
                      {order.deliveryType}
                    </span>
                    {(() => {
                      const isUnderReview = Boolean(
                        order.settlementOnHold || order.paymentReceipt?.verifiedStatus === "under_review"
                      );
                      const isOnlineFailed =
                        order.paymentMethod === "online" && order.paymentStatus === "failed";
                      const isOnlineProcessing =
                        order.paymentMethod === "online" && order.paymentStatus === "pending";
                      const isPaidEscrow =
                        order.paymentStatus === "paid" ||
                        (order.paymentMethod === "online" && !isOnlineFailed && !isOnlineProcessing && !isUnderReview);

                      return (
                        <span
                          className={cn(
                            "px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 border",
                            isUnderReview
                              ? "bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border-amber-200/70 dark:border-amber-900/50"
                              : isOnlineFailed
                              ? "bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 border-red-200/70 dark:border-red-900/50"
                              : isOnlineProcessing
                              ? "bg-orange-50 dark:bg-orange-950/30 text-[#ff6b00] border-orange-200/70 dark:border-orange-900/50"
                              : isPaidEscrow
                              ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200/70 dark:border-emerald-900/50"
                              : "bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border-amber-200/70 dark:border-amber-900/50"
                          )}
                        >
                          {isUnderReview || isOnlineFailed || isOnlineProcessing ? (
                            <ShieldAlert className="w-3 h-3 shrink-0" />
                          ) : isPaidEscrow ? (
                            <CreditCard className="w-3 h-3 shrink-0" />
                          ) : (
                            <Wallet className="w-3 h-3 shrink-0" />
                          )}
                          {isUnderReview
                            ? "Under Review"
                            : isOnlineFailed
                            ? "Pay Failed"
                            : isOnlineProcessing
                            ? "Processing"
                            : isPaidEscrow
                            ? "Paid"
                            : "POD"}
                          <span className="hidden sm:inline">
                            {isUnderReview
                              ? " (Payment)"
                              : isPaidEscrow
                              ? " (Escrow)"
                              : !isOnlineFailed && !isOnlineProcessing
                              ? " (Pay on Delivery)"
                              : ""}
                          </span>
                        </span>
                      );
                    })()}
                    {(order.paymentReceipt?.isTestTransaction || order.paymentReceipt?.environment === "test") && (
                      <span className="px-1.5 py-0.5 sm:px-2 sm:py-1 rounded-md sm:rounded-lg text-[10px] font-black uppercase tracking-wider bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300/80 dark:border-amber-800">
                        TEST
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="p-4 sm:p-7">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 mb-4 sm:mb-6">
                  <div className="flex items-start sm:items-center gap-3 sm:gap-3.5 min-w-0">
                    <div className={cn("w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0", getStatusColor(effectiveStatus))}>
                      {getStatusIcon(effectiveStatus, order.deliveryType)}
                    </div>
                    <div className="min-w-0 flex-1">
                      {(() => {
                        const heading = getStatusHeadingInfo(order, effectiveStatus);
                        return (
                          <div className="flex flex-col">
                            <h4 className="text-sm sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2 flex-wrap leading-snug">
                              <span>{heading.title}</span>
                              {order.deliveryTime && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 lowercase tabular-nums">
                                  est: {order.deliveryTime} {Number(order.deliveryTime) === 1 ? (order.deliveryTimeUnit?.toLowerCase().startsWith('hour') ? 'hour' : 'day') : (order.deliveryTimeUnit || 'days')}
                                </span>
                              )}
                            </h4>
                            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 font-medium leading-relaxed">
                              {heading.subtitle}
                            </p>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
              </div>

              {/* 3-Day Protection & Refund Countdown Section */}
              {(effectiveStatus === "completed") && (
                <div className="px-0 sm:px-2 pb-5 sm:pb-6 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                    {/* 3-Day Refund Countdown Card */}
                    <div className={cn(
                      "rounded-2xl sm:rounded-[2rem] p-4 sm:p-6 border transition-all",
                      (order.paymentStatus === "paid" || order.paymentMethod === "online") && getComplaintCountdown(order) !== "expired" 
                        ? "bg-amber-50 dark:bg-amber-900/10 border-amber-200/80 dark:border-amber-900/20 shadow-sm sm:shadow-lg sm:shadow-amber-500/5" 
                        : "bg-slate-50 dark:bg-slate-900/50 border-slate-100 dark:border-slate-800"
                    )}>
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-3">
                          <div className={cn(
                            "w-10 h-10 rounded-xl flex items-center justify-center",
                            (order.paymentStatus === "paid" || order.paymentMethod === "online") && getComplaintCountdown(order) !== "expired" ? "bg-amber-100 text-amber-600" : "bg-slate-100 text-slate-400"
                          )}>
                            <ShieldCheck className="w-5 h-5" />
                          </div>
                          <div>
                            <h5 className="text-[10px] font-black uppercase tracking-wider text-slate-900 dark:text-white">Active Customer Protection</h5>
                            <p className="text-[9px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest">
                              3-Day (72h) Refund Guarantee Window
                            </p>
                          </div>
                        </div>
                        {!(order.paymentStatus === "paid" || order.paymentMethod === "online") ? (
                          <div className="px-2.5 py-1 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 rounded-full text-[8px] font-black uppercase tracking-wider">
                            Unpaid Order
                          </div>
                        ) : getComplaintCountdown(order) !== "expired" ? (
                          <div className="flex flex-col items-end">
                            <div className="flex items-center gap-1.5 text-[10px] font-black text-amber-600 tabular-nums">
                              <div className="w-2 h-2 bg-amber-500 rounded-full" />
                              {getComplaintCountdown(order)}
                            </div>
                            <span className="text-[8px] font-bold text-amber-500/50 uppercase tracking-widest">3-Day Countdown Active</span>
                          </div>
                        ) : (
                          <div className="px-3 py-1 bg-slate-200 dark:bg-slate-800 text-slate-500 rounded-full text-[8px] font-black uppercase tracking-widest">
                            3-Day Window Expired
                          </div>
                        )}
                      </div>
                      
                      <div className="space-y-3">
                        <div className="p-4 bg-white/70 dark:bg-slate-900/50 rounded-2xl border border-slate-200/60 dark:border-slate-800/60 space-y-2.5">
                           <div className="space-y-2 text-[11px] text-slate-600 dark:text-slate-400 font-medium leading-relaxed">
                             <p>
                               You have <strong>3 days (72 hours)</strong> from order completion to inspect your product and request a refund or raise a dispute if there are issues.
                             </p>
                             <div className="p-2.5 bg-red-50 dark:bg-red-950/30 border border-red-200/70 dark:border-red-900/40 rounded-xl text-[10px] text-red-700 dark:text-red-300 font-semibold leading-relaxed">
                               ⚠️ <strong>Non-Refundable Policy Exception:</strong> The 3-day refund guarantee is strictly in exception of perishable goods (fresh cooked campus meals, fast food, groceries) or goods that are tampered with or consumed.
                             </div>
                           </div>
                           <div className="flex items-center gap-2 text-[9px] text-amber-600/80 font-bold italic border-t border-amber-100/50 pt-2">
                              <Info className="w-3 h-3 shrink-0" />
                              Governed by SHOPIVERSITY 3-Day Escrow & Consumer Protection Rules
                           </div>
                        </div>

                        {(order.paymentStatus === "paid" || order.paymentMethod === "online") && getComplaintCountdown(order) !== "expired" && (!order.refundStatus || order.refundStatus === "none" || order.refundStatus === "rejected") && (
                          <button
                            onClick={() => setRefundModalOrder(order)}
                            className="w-full h-11 bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white rounded-xl text-[10px] font-black uppercase tracking-[0.2em] hover:scale-[1.01] active:scale-95 transition-all flex items-center justify-center gap-2 shadow-md cursor-pointer border-none"
                          >
                            <ShieldAlert className="w-4 h-4" />
                            Request 3-Day Refund (Excl. Paystack Fee)
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Review Section */}
                    <div className="bg-purple-50/30 dark:bg-purple-900/5 rounded-2xl p-5 border border-purple-100/50 dark:border-purple-900/20">
                      <div className="flex items-center gap-2 mb-3">
                        <Star className="w-4 h-4 text-purple-600" />
                        <h5 className="text-[10px] font-black uppercase tracking-widest text-slate-900 dark:text-white">Share your Experience</h5>
                      </div>
                      
                      {order.hasReviewed ? (
                        <div className="h-full flex flex-col items-center justify-center py-4 text-center">
                          <CheckCircle className="w-8 h-8 text-emerald-500 mb-2" />
                          <p className="text-xs font-bold text-slate-500">Review Submitted</p>
                        </div>
                      ) : reviewingOrderId === order.id ? (
                        <div className="space-y-3">
                          <div className="flex items-center justify-center gap-1">
                            {[1, 2, 3, 4, 5].map((star, sIdx) => (
                              <button
                                key={`rate-star-${star}-${sIdx}`}
                                onClick={() => setReviewRating(star)}
                                className="p-1"
                              >
                                <Star
                                  className={cn(
                                    "w-6 h-6 transition-all",
                                    star <= reviewRating 
                                      ? "fill-purple-600 text-purple-600 scale-110" 
                                      : "text-slate-300 dark:text-slate-700"
                                  )}
                                />
                              </button>
                            ))}
                          </div>
                          <textarea
                            value={reviewComment}
                            onChange={(e) => setReviewComment(e.target.value)}
                            placeholder="How was the product and delivery?"
                            className="w-full p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs outline-none focus:border-purple-500 resize-none h-20"
                          />
                          <div className="flex gap-2">
                            <button
                              onClick={() => submitReview(order)}
                              disabled={submittingReview || !reviewComment.trim()}
                              className="flex-1 py-2 bg-purple-600 text-white rounded-xl font-bold text-[10px] uppercase tracking-widest transition-all hover:bg-purple-700 disabled:opacity-50"
                            >
                              {submittingReview ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : "Submit Review"}
                            </button>
                            <button
                              onClick={() => setReviewingOrderId(null)}
                              className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-500 rounded-xl font-bold text-[10px] uppercase tracking-widest"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <p className="text-[11px] text-slate-500 font-medium leading-relaxed italic">
                            Your feedback helps other students find the best sellers on campus!
                          </p>
                          <button
                            onClick={() => setReviewingOrderId(order.id)}
                            className="w-full py-2.5 bg-purple-600 text-white rounded-xl font-bold text-[10px] uppercase tracking-widest shadow-lg shadow-purple-200 dark:shadow-none hover:bg-purple-700 transition-all flex items-center justify-center gap-2"
                          >
                            <Star className="w-3.5 h-3.5 fill-current" />
                            Leave a Review
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-col lg:flex-row gap-5 lg:gap-8 p-0 sm:px-2 pt-0">
                <div className="flex-1 space-y-4 sm:space-y-6 min-w-0">
                  <div className="flex flex-row gap-3 sm:gap-4 items-start">
                    <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl sm:rounded-2xl bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0">
                      <img 
                        src={resolveSafeImageSrc(order.productImageUrl, "/placeholder-product.png")} 
                        alt={order.productName}
                        className="w-full h-full object-cover"
                        onError={(e) => handleSafeImageError(e, { localFallback: "/placeholder-product.png", fallbackLabel: order.productName })}
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-1">
                        <h5 className="font-bold text-slate-900 dark:text-white text-sm sm:text-lg leading-snug break-words">{order.productName}</h5>
                        {order.isOneDollar && (
                          <span className="px-2 py-0.5 rounded bg-[#ff6b00] text-white text-[10px] font-black uppercase tracking-wider tabular-nums">
                            One Dollar (${(order.usdPrice ?? 1).toFixed(2)})
                          </span>
                        )}
                        {order.isOneDollar && (
                          <span className={cn(
                            "px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border",
                            order.escrowSelected === false
                              ? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                              : "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                          )}>
                            {order.escrowSelected === false ? "Direct Pay (No Escrow)" : "Escrow Protected"}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 mb-2">
                        <p className="text-sm text-slate-500 dark:text-slate-400">
                          Quantity: <span className="font-bold text-slate-900 dark:text-white">{order.quantity}</span>
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-lg font-black text-indigo-600 tabular-nums">₦{order.totalPrice.toLocaleString()}</p>
                          {order.isOneDollar && order.exchangeRateUsdToNgn && (
                            <span className="text-[10px] font-bold text-[#ff6b00] bg-orange-50 dark:bg-orange-950/30 px-2 py-0.5 rounded-md border border-orange-200/70 dark:border-orange-900/40 tabular-nums">
                              ${(order.usdPrice ?? 1).toFixed(2)} USD @ ₦{order.exchangeRateUsdToNgn.toLocaleString()}/$1
                            </span>
                          )}
                          {order.deliveryType === "delivery" && (
                            order.isOneDollar ? (
                              <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/40 px-2 py-0.5 rounded-full">
                                Vendor-Managed Delivery
                              </span>
                            ) : order.deliveryFee && order.deliveryFee > 0 ? (
                              <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full">
                                Includes ₦{order.deliveryFee.toLocaleString()} Delivery
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/40 px-2 py-0.5 rounded-full">
                                Delivery Fee Pending Booking
                              </span>
                            )
                          )}
                        </div>
                      </div>
                      {order.menuItemName && (
                        <p className="text-xs font-bold text-slate-400 mb-2">
                          Package Plan: <span className="text-indigo-600 dark:text-indigo-400 capitalize">{order.menuItemName}</span>
                        </p>
                      )}
                      {order.formResponses?.target && (
                        <div className="p-3 bg-yellow-50 dark:bg-yellow-950/20 border border-yellow-100 dark:border-yellow-900/30 rounded-xl w-max max-w-full">
                          <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1">Target Account / Phone Number</p>
                          <p className="text-sm font-black font-mono text-slate-950 dark:text-white select-all">{order.formResponses.target}</p>
                        </div>
                      )}

                      {/* CheapDataHub Topup Status Tracking (for subscription orders) */}
                      {order.cheapDataHubPlanId && (
                        <div className="mt-3 p-4 bg-indigo-50/40 dark:bg-indigo-950/20 rounded-2xl border border-indigo-100/30 dark:border-indigo-900/40 max-w-md">
                          <p className="text-[10px] font-black text-indigo-500 dark:text-indigo-400 uppercase tracking-widest mb-2 flex items-center gap-1">
                            <Zap className="w-3.5 h-3.5" />
                            VTU Delivery Tracker
                          </p>
                          {order.topUpStatus === "success" ? (
                            <div className="space-y-1 bg-emerald-50 dark:bg-emerald-900/10 p-2.5 rounded-xl border border-emerald-100/40 dark:border-emerald-900/20 text-emerald-800 dark:text-emerald-300">
                              <p className="text-xs font-bold font-display">🎉 Top-up successful!</p>
                              <p className="text-[10px] text-slate-500 font-medium">Your data plan package has been credited to your line. Ref: <span className="font-mono font-bold text-slate-800 dark:text-slate-100 select-all">{order.topUpTransactionId}</span></p>
                            </div>
                          ) : order.topUpStatus === "processing" ? (
                            <div className="space-y-1 bg-amber-50 dark:bg-amber-900/10 p-2.5 rounded-xl border border-amber-100/40 dark:border-amber-900/20 text-amber-800 dark:text-amber-300">
                              <p className="text-xs font-bold">⚡ Crediting network line...</p>
                              <p className="text-[10px] font-medium">Auto-dispatching data plan via CheapDataHub. This takes less than 2 minutes.</p>
                            </div>
                          ) : order.topUpStatus === "failed" ? (
                            <div className="space-y-1 bg-red-50 dark:bg-red-900/10 p-2.5 rounded-xl border border-red-100/40 dark:border-red-900/20 text-red-800 dark:text-red-300">
                              <p className="text-xs font-bold">⚠️ Automatic Delivery Interrupted</p>
                              <p className="text-[10px] font-medium text-slate-500">The automatic VTU pipeline had an error. The seller has been notified to process manually. Logs: {order.topUpError}</p>
                            </div>
                          ) : (
                            <div className="space-y-1 bg-slate-50 dark:bg-slate-800 p-2.5 rounded-xl text-slate-600 dark:text-slate-400">
                              <p className="text-[11px] font-bold">⏳ Preparing Dispatch</p>
                              <p className="text-[10px] font-medium">Awaiting merchant automated VTU initiation...</p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Campus Dispatch & Courier Tracker */}
                      {(order.kwikRiderId || order.logisticsId || order.logisticsName) && 
                       (effectiveStatus === "logistics_pending" || effectiveStatus === "logistics_booked" || effectiveStatus === "transit" || effectiveStatus === "out_for_delivery" || effectiveStatus === "delivered" || effectiveStatus === "completed" || order.status === "Out For Delivery" || order.status === "out_for_delivery" || order.status === "transit" || order.status === "In Transit" || order.status === "accepted" || order.status === "Order Delivered" || order.status === "Order Picked Up") && (
                        <div className="mt-3 p-4 bg-orange-50/40 dark:bg-orange-950/20 rounded-2xl border border-orange-100 dark:border-orange-900/40 max-w-md space-y-2">
                          <p className="text-[10px] font-black text-orange-600 dark:text-orange-400 uppercase tracking-widest flex items-center gap-1.5 flex-wrap">
                            <Truck className="w-3.5 h-3.5" />
                            <span>
                              {order.logisticsId
                                ? formatEntityTag({
                                    uid: order.logisticsId,
                                    uniqueCode: order.logisticsCode,
                                    name: order.logisticsName || "Campus Courier"
                                  })
                                : order.logisticsName || (order.kwikRiderId?.startsWith("CAMPUS-") ? "Campus Logistics Tracker" : "Outsourced Courier Tracker")}
                            </span>
                          </p>
                          <div className="space-y-1">
                            <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                              {order.logisticsName 
                                ? (
                                  effectiveStatus === "logistics_pending"
                                    ? `⏳ ${order.logisticsName} Requested (Awaiting Acceptance)`
                                    : effectiveStatus === "logistics_booked"
                                      ? `🏍️ ${order.logisticsName} Booked (Heading to Merchant)`
                                      : effectiveStatus === "transit"
                                        ? `🚚 ${order.logisticsName} In Transit`
                                        : effectiveStatus === "out_for_delivery"
                                          ? `🚀 ${order.logisticsName} Out For Delivery`
                                          : effectiveStatus === "delivered" || effectiveStatus === "completed"
                                            ? `✅ ${order.logisticsName} Delivered`
                                            : `🏍️ ${order.logisticsName} Assigned`
                                )
                                : order.kwikRiderId?.startsWith("CAMPUS-") 
                                  ? `🏍️ ${order.kwikRiderId.replace("CAMPUS-", "").replace(/-/g, " ")} Dispatched`
                                  : order.kwikRiderId?.startsWith("OUTSOURCED-") 
                                    ? `🚚 External Courier: ${order.kwikRiderId.replace("OUTSOURCED-", "").replace(/-/g, " ")}`
                                    : "🏍️ Dispatch Rider On the Way"
                              }
                            </p>
                            {(order.logisticsPhone || order.kwikRiderId) && (
                              <p className="text-[10px] text-slate-500 font-medium">
                                {order.logisticsPhone ? (
                                  <>Courier Contact: <a href={`tel:${order.logisticsPhone}`} className="font-mono font-bold text-slate-900 dark:text-slate-100 hover:underline select-all">{order.logisticsPhone}</a></>
                                ) : (
                                  <>Carrier Reference: <span className="font-mono font-bold text-slate-900 dark:text-slate-100 select-all">{order.kwikRiderId?.startsWith("CAMPUS-") ? order.kwikRiderId.replace("CAMPUS-", "") : order.kwikRiderId?.startsWith("OUTSOURCED-") ? order.kwikRiderId.replace("OUTSOURCED-", "") : order.kwikRiderId}</span></>
                                )}
                              </p>
                            )}
                            {order.deliveredWorkNotes && (
                              <p className="text-[10px] text-slate-500 dark:text-slate-400 bg-white/40 dark:bg-slate-900/30 p-2 rounded-xl mt-1.5 italic">
                                {order.deliveredWorkNotes}
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-4 pt-4 sm:pt-6 border-t border-slate-100 dark:border-slate-800">
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl min-w-0">
                      <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1 text-left">Order Date</p>
                      <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 text-left tabular-nums">{new Date(order.createdAt).toLocaleDateString()}</p>
                    </div>
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl min-w-0">
                      <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1 text-left truncate">
                        {order.isOneDollar
                          ? "Vendor Delivery"
                          : (order.deliveryType === "pickup" ? "Expected Pickup" : "Delivery Day")}
                      </p>
                      <div className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 text-left break-words">
                        {order.isOneDollar ? (
                          <span className="text-[#ff6b00] font-bold text-[11px] sm:text-xs">
                            Direct by vendor
                          </span>
                        ) : order.deliveryType === "pickup" ? (
                          formatSellerDeliverySchedule(order, "Ready after merchant confirmation")
                        ) : (
                          <div className="space-y-0.5">
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold block">
                              {formatSellerDeliverySchedule(order)}
                            </span>
                            {!(effectiveStatus === "transit" || effectiveStatus === "out_for_delivery" || effectiveStatus === "delivered" || effectiveStatus === "completed") && (
                              <span className="text-amber-600 dark:text-amber-400 font-semibold text-[11px] inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {effectiveStatus === "logistics_booked"
                                  ? "Courier booked • Awaiting pickup verification at seller"
                                  : "Awaiting courier pickup confirmation"}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      {order.logisticsName && (effectiveStatus === "logistics_booked" || effectiveStatus === "transit" || effectiveStatus === "out_for_delivery") && (
                        <p className="text-[10px] text-purple-600 dark:text-purple-400 font-bold mt-1 text-center sm:text-left flex items-center justify-center sm:justify-start gap-1">
                          <Truck className="w-3 h-3 text-purple-500" />
                          <span>
                            {order.logisticsName} {order.logisticsPhone ? `(${order.logisticsPhone})` : ""} •{" "}
                            {effectiveStatus === "logistics_booked"
                              ? "Heading to Merchant Pickup"
                              : effectiveStatus === "out_for_delivery"
                                ? "Out For Delivery"
                                : "In Transit"}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Refund Status Card */}
                  {order.refundStatus && order.refundStatus !== "none" && (() => {
                    const cardRefundBreakdown = calculateBuyerRefundExcludingPaystack({
                      orderTotal: order.totalPrice || 0,
                      itemSubtotal: order.itemSubtotal,
                      deliveryFee: order.deliveryFee,
                      paystackFee: order.paystackFee,
                      requestedAmount: order.refundAmount,
                      paymentMethod: order.paymentMethod,
                      paymentStatus: order.paymentStatus
                    });
                    const displayedFee = order.refundFee !== undefined
                      ? Number(order.refundFee)
                      : cardRefundBreakdown.nonRefundablePaystackFee;
                    const displayedNet = order.netRefundAmount !== undefined
                      ? Number(order.netRefundAmount)
                      : cardRefundBreakdown.netRefundToBuyer;
                    return (
                      <div className="p-4 bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/40 rounded-2xl space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                            <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                              Refund Status: <span className="capitalize">{order.refundStatus.replace(/_/g, " ")}</span>
                            </span>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 uppercase tracking-wide">
                            Paystack Fee Non-Refundable
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-[11px] sm:text-xs pt-1 tabular-nums">
                          <div className="min-w-0">
                            <p className="text-[9px] text-slate-500 font-bold uppercase truncate">Order Paid</p>
                            <p className="font-semibold text-slate-900 dark:text-white truncate">₦{(order.totalPrice || order.refundAmount || 0).toLocaleString()}</p>
                          </div>
                          <div className="min-w-0">
                            <p className="text-[9px] text-slate-500 font-bold uppercase truncate">Fee</p>
                            <p className="font-semibold text-red-600 truncate">-₦{displayedFee.toLocaleString()}</p>
                          </div>
                          <div className="min-w-0">
                            <p className="text-[9px] text-slate-500 font-bold uppercase truncate">Net Refund</p>
                            <p className="font-bold text-emerald-600 dark:text-emerald-400 truncate">
                              ₦{displayedNet.toLocaleString()}
                            </p>
                          </div>
                        </div>
                        {order.refundReason && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 italic bg-white/60 dark:bg-slate-900/60 p-2 rounded-lg border border-amber-100 dark:border-amber-900/30">
                            Reason: {order.refundReason}
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  {/* Delivery Attempt & Failure Notice UI */}
                  {order.deliveryAttemptStatus === "failed" && (
                    <div className="p-4 bg-red-50/90 dark:bg-red-950/30 border-2 border-red-300 dark:border-red-800/60 rounded-2xl space-y-2.5 animate-in fade-in slide-in-from-top-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                          <span className="text-xs font-black text-red-900 dark:text-red-200 uppercase tracking-wide">
                            Delivery Attempt Unsuccessful
                          </span>
                        </div>
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-red-100 dark:bg-red-900/60 text-red-700 dark:text-red-300 uppercase tracking-wider">
                          Courier Log
                        </span>
                      </div>
                      <div className="p-3 bg-white/70 dark:bg-slate-900/70 rounded-xl border border-red-200 dark:border-red-900/40 text-xs space-y-1.5">
                        <div className="flex justify-between text-slate-700 dark:text-slate-300">
                          <span className="font-semibold text-slate-500">Reported Reason:</span>
                          <span className="font-bold text-red-700 dark:text-red-400">
                            {order.deliveryAttemptReason === "buyer_unavailable" ? "Recipient Unavailable at Hostel / Address" :
                             order.deliveryAttemptReason === "incorrect_address" ? "Incorrect / Incomplete Campus Address" :
                             order.deliveryAttemptReason === "buyer_refused" ? "Recipient Refused Package" :
                             order.deliveryAttemptReason === "logistics_issue" ? "Courier In-Transit Delay / Vehicle Issue" :
                             (order.deliveryAttemptReason || "Delivery Attempt Delayed")}
                          </span>
                        </div>
                        {order.lastDeliveryAttemptAt && (
                          <div className="flex justify-between text-slate-500 text-[11px]">
                            <span>Attempt Time:</span>
                            <span className="font-mono">{new Date(order.lastDeliveryAttemptAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} • {new Date(order.lastDeliveryAttemptAt).toLocaleDateString()}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-slate-700 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-800">
                          <span className="font-semibold text-slate-500">Resolution:</span>
                          <span className="font-bold text-indigo-600 dark:text-indigo-400">
                            {order.deliveryAttemptResolution === "return_to_seller" ? "Returning Package to Merchant" :
                             order.deliveryAttemptResolution === "dispute_required" ? "Escalated to SHOPIVERSITY Support" :
                             "Rescheduled for Next Campus Delivery Run"}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* POD Active Payment Window Banner */}
                  {(order.status === "payment_required" || (order.paymentMethod === "pod" && order.buyerDeliveryConfirmed && order.paymentStatus !== "paid")) && (
                    <div className="p-4 bg-gradient-to-r from-amber-50 to-amber-100/70 dark:from-amber-950/40 dark:to-amber-900/30 border-2 border-amber-300 dark:border-amber-700/60 rounded-2xl space-y-3 animate-in fade-in slide-in-from-top-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Zap className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span className="text-xs font-black text-amber-900 dark:text-amber-200 uppercase tracking-wide">
                            Active Pay on Delivery Window
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-200 dark:bg-amber-800/70 text-amber-900 dark:text-amber-100 font-mono text-[11px] font-black tabular-nums">
                          <Clock className="w-3 h-3 text-amber-700 dark:text-amber-300" />
                          <span>{getPODCountdown(order)}</span>
                        </div>
                      </div>
                      <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed font-medium">
                        📦 Handover confirmed! Pay on Delivery escrow policy requires electronic settlement via Paystack to release final verified receipts and credit vendor balance.
                      </p>
                      <button
                        onClick={() => triggerOrderPayment(order)}
                        disabled={isVerifyingPayment}
                        className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs tracking-wider transition-all duration-200 flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-[0.98] cursor-pointer"
                      >
                        {isVerifyingPayment ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <CreditCard className="w-4 h-4" />
                        )}
                        {`PAY VIA PAYSTACK (₦${order.totalPrice.toLocaleString()})`}
                      </button>
                    </div>
                  )}

                  {/* 24-Hour Inventory Return Notice & Stock Conflict Resolution (visible across desktop & mobile) */}
                  {order.status !== "completed" && order.status !== "cancelled" && order.paymentStatus !== "paid" && (Boolean(order.inventoryReleasedAfter24h) || Boolean(stockConflictByOrder[order.id]) || Boolean(order.waitingForRefill)) && (
                    <div className={cn(
                      "p-4 rounded-2xl border-2 space-y-3",
                      stockConflictByOrder[order.id]
                        ? "bg-red-50/90 dark:bg-red-950/30 border-red-300 dark:border-red-800/70"
                        : "bg-amber-50/80 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800/60"
                    )}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className={cn("w-4 h-4 shrink-0", stockConflictByOrder[order.id] ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400")} />
                          <span className={cn("text-xs font-black uppercase tracking-wide", stockConflictByOrder[order.id] ? "text-red-900 dark:text-red-200" : "text-amber-900 dark:text-amber-200")}>
                            {stockConflictByOrder[order.id]
                              ? (stockConflictByOrder[order.id].availableStock <= 0 ? "Out of Stock After 24h Hold" : "Limited Stock Available")
                              : order.waitingForRefill
                                ? "Waiting for Seller Refill"
                                : "24h Stock Hold Ended (Order Still Active)"}
                          </span>
                        </div>
                        {stockConflictByOrder[order.id] && (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300 shrink-0">
                            {stockConflictByOrder[order.id].availableStock} / {stockConflictByOrder[order.id].requestedQty} left
                          </span>
                        )}
                      </div>

                      <p className={cn("text-xs leading-relaxed font-medium", stockConflictByOrder[order.id] ? "text-red-800 dark:text-red-200" : "text-amber-800 dark:text-amber-200")}>
                        {stockConflictByOrder[order.id]
                          ? stockConflictByOrder[order.id].availableStock <= 0 || stockConflictByOrder[order.id].isDeleted
                            ? `Reserved units returned to inventory after 24 hours and none are left right now. Choose whether to wait for refills or cancel this order.`
                            : `Reserved units returned to inventory after 24 hours. Only ${stockConflictByOrder[order.id].availableStock} unit(s) remain for your ${stockConflictByOrder[order.id].requestedQty}-unit order. Reduce quantity to pay immediately, wait for refills, or cancel.`
                          : order.waitingForRefill
                            ? `This order and its payment stage remain active while waiting for ${order.sellerName || "the seller"} to refill inventory. Tap Check Stock & Pay anytime.`
                            : `Because this order was not completed within 24 hours, reserved units returned to live store stock without cancelling your order or revoking payment. You can still pay anytime while stock is available.`}
                      </p>

                      {stockConflictByOrder[order.id] ? (
                        <div className="flex flex-col sm:flex-row flex-wrap gap-2 pt-1">
                          {stockConflictByOrder[order.id].availableStock > 0 && !stockConflictByOrder[order.id].isDeleted && (
                            <button
                              type="button"
                              onClick={() => handleReduceOrderToAvailableAndPay(order, stockConflictByOrder[order.id].availableStock)}
                              disabled={resolvingStockOrderId === order.id}
                              className="flex-1 min-w-[180px] py-2.5 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-[11px] uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              {resolvingStockOrderId === order.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CreditCard className="w-3.5 h-3.5" />}
                              <span>
                                Reduce to {stockConflictByOrder[order.id].availableStock} &amp; Pay (₦{calculateReducedOrderMetrics(order, stockConflictByOrder[order.id].availableStock).totalPrice.toLocaleString()})
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleWaitForRefill(order)}
                            disabled={resolvingStockOrderId === order.id}
                            className="py-2.5 px-3.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-black text-[11px] uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            <span>{order.waitingForRefill ? "Waiting for Refills ✓" : "Wait for Refills"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCancelAfter24hStockShortage(order)}
                            disabled={resolvingStockOrderId === order.id}
                            className="py-2.5 px-3.5 bg-white dark:bg-slate-900 hover:bg-red-100 dark:hover:bg-red-950/50 text-red-600 dark:text-red-400 border border-red-300 dark:border-red-800 rounded-xl font-black text-[11px] uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Cancel Order</span>
                          </button>
                        </div>
                      ) : order.waitingForRefill ? (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => triggerOrderPayment(order)}
                            disabled={isVerifyingPayment || resolvingStockOrderId === order.id}
                            className="py-2 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-[11px] uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Check Stock &amp; Pay</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCancelAfter24hStockShortage(order)}
                            disabled={resolvingStockOrderId === order.id}
                            className="py-2 px-3.5 bg-white dark:bg-slate-900 hover:bg-red-100 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800 rounded-xl font-black text-[11px] uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Cancel Order</span>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>

                <div className="w-full lg:w-72 space-y-6">
                  {(() => {
                    const cleanOrderPhone = sanitizeContactPhone(order.buyerPhone);
                    const cleanOrderAddr = (order.deliveryAddress || "").trim();
                    const isDeliveryOrder = (order.deliveryType || "").toLowerCase() === "delivery";
                    const canEditDeliveryInfo = order.status !== "completed" && order.status !== "cancelled";
                    const isEditingThis = editingDeliveryOrderId === order.id;
                    const needsContactInfo = !cleanOrderPhone || (isDeliveryOrder && !cleanOrderAddr);
                    const feedback = deliveryInfoFeedback[order.id];

                    return (
                      <div className="p-4 sm:p-5 bg-indigo-50/30 dark:bg-indigo-900/5 rounded-2xl border border-indigo-100/50 dark:border-indigo-900/20 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <MapPin className="w-4 h-4 text-indigo-500" />
                            <p className="text-[10px] font-black text-slate-900 dark:text-white uppercase tracking-widest">Delivery Info</p>
                          </div>
                          {canEditDeliveryInfo && !isEditingThis && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDeliveryOrderId(order.id);
                                setEditBuyerPhone(cleanOrderPhone || resolveUserPhone(userProfile));
                                setEditDeliveryAddress(cleanOrderAddr || resolveUserDeliveryAddress(userProfile));
                                setDeliveryInfoFeedback((prev) => {
                                  const next = { ...prev };
                                  delete next[order.id];
                                  return next;
                                });
                              }}
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline bg-transparent border-none p-0 cursor-pointer"
                            >
                              <Edit2 className="w-3 h-3" />
                              <span>{needsContactInfo ? "Add Details" : "Edit"}</span>
                            </button>
                          )}
                        </div>

                        {needsContactInfo && !isEditingThis && (
                          <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
                            {!cleanOrderPhone && isDeliveryOrder && !cleanOrderAddr
                              ? "Phone number and delivery address missing — add them so your courier can reach you."
                              : !cleanOrderPhone
                                ? "Phone number missing — add your number so your courier can call on arrival."
                                : "Delivery address missing — add your full address for courier drop-off."}
                          </div>
                        )}

                        {feedback && (
                          <div className={cn(
                            "p-2 rounded-xl text-[10px] font-semibold border",
                            feedback.type === "success"
                              ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                              : "bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800"
                          )}>
                            {feedback.text}
                          </div>
                        )}

                        {isEditingThis ? (
                          <div className="space-y-2.5 pt-1">
                            {(resolveUserPhone(userProfile) || resolveUserDeliveryAddress(userProfile)) && (
                              <button
                                type="button"
                                onClick={() => {
                                  const pPhone = resolveUserPhone(userProfile);
                                  const pAddr = resolveUserDeliveryAddress(userProfile);
                                  if (pPhone) setEditBuyerPhone(pPhone);
                                  if (pAddr) setEditDeliveryAddress(pAddr);
                                }}
                                className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline bg-transparent border-none p-0 cursor-pointer"
                              >
                                Fill from Profile
                              </button>
                            )}
                            <div>
                              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Phone Number *</label>
                              <input
                                type="tel"
                                value={editBuyerPhone}
                                onChange={(e) => setEditBuyerPhone(e.target.value)}
                                placeholder="e.g. 08012345678"
                                className="w-full h-9 px-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                Delivery Address {isDeliveryOrder ? "*" : "(Optional)"}
                              </label>
                              <textarea
                                rows={2}
                                value={editDeliveryAddress}
                                onChange={(e) => setEditDeliveryAddress(e.target.value)}
                                placeholder="Hostel, block/room, faculty or campus landmark..."
                                className="w-full p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs outline-none focus:border-indigo-500 resize-none"
                              />
                            </div>
                            <label className="flex items-center gap-1.5 text-[10px] text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={editSaveToProfile}
                                onChange={(e) => setEditSaveToProfile(e.target.checked)}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                              />
                              <span>Save to profile too</span>
                            </label>
                            <div className="flex items-center gap-2 pt-1">
                              <button
                                type="button"
                                disabled={savingDeliveryInfo}
                                onClick={() => handleSaveBuyerContactAndAddress(order)}
                                className="flex-1 min-h-[40px] h-10 sm:h-8 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 border-none"
                              >
                                {savingDeliveryInfo ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                                <span>Save</span>
                              </button>
                              <button
                                type="button"
                                disabled={savingDeliveryInfo}
                                onClick={() => setEditingDeliveryOrderId(null)}
                                className="px-4 min-h-[40px] h-10 sm:h-8 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-[10px] font-bold cursor-pointer border-none"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="text-sm text-slate-600 dark:text-slate-400 space-y-1">
                            <p className="font-bold text-slate-900 dark:text-white">{order.buyerName}</p>
                            <p className="text-xs flex items-center gap-1.5">
                              <Phone className="w-3 h-3 text-indigo-500 shrink-0" />
                              <span>{cleanOrderPhone || "No phone number provided"}</span>
                            </p>
                            <p className="text-xs italic bg-white/50 dark:bg-slate-900/50 p-2 rounded-lg mt-2 border border-slate-100 dark:border-slate-800 break-words">
                              {cleanOrderAddr || "No address provided"}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <div className="relative">
                    <div className="absolute left-4 top-0 bottom-0 w-0.5 bg-slate-100 dark:bg-slate-800" />
                    <div className="space-y-6 relative">
                      {(() => {
                        const isPickup = (order.deliveryType || "").toLowerCase() === "pickup";
                        const isPod = order.paymentMethod === "pod";

                        if (isPickup) {
                          // Pickup Flow (Refined 4-Stage Pickup)
                          const rawStatusLower = (order.status || "").trim().toLowerCase();
                          const isStage2Ready =
                            effectiveStatus === "ready_for_pickup" ||
                            effectiveStatus === "delivered" ||
                            effectiveStatus === "payment_required" ||
                            effectiveStatus === "completed" ||
                            rawStatusLower === "ready for pickup" ||
                            rawStatusLower === "ready_for_pickup" ||
                            rawStatusLower === "ready at pickup station" ||
                            rawStatusLower === "out to pickup station" ||
                            order.deliveryStatus === "ready_for_pickup" ||
                            order.deliveryStatus === "delivered" ||
                            Boolean(order.handoverVerified) ||
                            Boolean(order.buyerDeliveryConfirmed) ||
                            Boolean(order.courierHandedOver) ||
                            Boolean(order.deliveredAt);

                          const isStage1Done =
                            isStage2Ready ||
                            (rawStatusLower !== "pending" && rawStatusLower !== "pending seller acceptance" && rawStatusLower !== "awaiting_payment") ||
                            Boolean(order.acceptedAt);

                          const isStage2Done = isStage1Done && isStage2Ready;

                          const isStage3Done =
                            isStage2Done &&
                            (effectiveStatus === "delivered" ||
                              effectiveStatus === "payment_required" ||
                              effectiveStatus === "completed" ||
                              Boolean(order.handoverVerified) ||
                              Boolean(order.buyerDeliveryConfirmed) ||
                              Boolean(order.courierHandedOver) ||
                              rawStatusLower === "order picked up" ||
                              Boolean(order.deliveredAt));

                          const isStage4Done = rawStatusLower === "completed" || effectiveStatus === "completed";

                          let pickupActive = 0;
                          if (isStage4Done) pickupActive = 4;
                          else if (isStage3Done) pickupActive = 3;
                          else if (isStage2Done) pickupActive = 2;
                          else if (isStage1Done) pickupActive = 1;

                          const pickupSteps = [
                            { 
                              key: "seller_accepts", 
                              label: "Vendor Confirmed & Packing", 
                              desc: "Vendor accepted order & is preparing pickup items", 
                              actor: "Vendor", 
                              icon: CheckCircle,
                              isCompleted: isStage1Done,
                              isActive: pickupActive === 0 && !isStage1Done
                            },
                            { 
                              key: "ready_for_pickup", 
                              label: "Ready at Pickup Station", 
                              desc: "Package ready for physical collection at designated station", 
                              actor: "Station", 
                              icon: isStage2Done ? CheckCircle : Package,
                              isCompleted: isStage2Done,
                              isActive: pickupActive === 1
                            },
                            { 
                              key: "delivered", 
                              label: "Package Handover Verified", 
                              desc: "Customer verified PIN and confirmed collection", 
                              actor: "Customer", 
                              icon: isStage3Done ? CheckCircle : Package,
                              isCompleted: isStage3Done,
                              isActive: pickupActive === 2
                            },
                            { 
                              key: "completed", 
                              label: "Order Completed", 
                              desc: isPod ? "Automatic after Pay on Delivery settlement via Paystack" : "Payment verified & escrow released to vendor", 
                              actor: "Escrow Finalized", 
                              icon: CheckCircle,
                              isCompleted: isStage4Done,
                              isActive: pickupActive === 3
                            }
                          ];

                          return pickupSteps.map((step, index) => {
                            const stepColor = step.isCompleted
                              ? "bg-emerald-600 text-white shadow-md shadow-emerald-600/20"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500";

                            return (
                              <div key={`order-pickup-step-${step.key}-${index}`} className="flex items-start gap-4">
                                <div className={cn(
                                  "w-8 h-8 rounded-full flex items-center justify-center z-10 shrink-0 transition-all duration-300",
                                  stepColor,
                                  step.isActive && "ring-4 ring-indigo-100 dark:ring-indigo-900/40 scale-110"
                                )}>
                                  <step.icon className="w-4 h-4" />
                                </div>
                                <div className="flex flex-col min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className={cn(
                                      "text-xs font-bold transition-colors",
                                      step.isCompleted ? "text-slate-900 dark:text-white" : "text-slate-400 dark:text-slate-500"
                                    )}>
                                      {step.label}
                                    </span>
                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                      {step.actor}
                                    </span>
                                    {step.isActive && (
                                      <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                                        ● Active Stage
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                    {step.desc}
                                  </p>
                                </div>
                              </div>
                            );
                          });
                        }

                        if (order.isOneDollar) {
                          const isVendorAccepted = (order.status !== "pending" && order.status !== "Pending Seller Acceptance") || Boolean(order.acceptedAt);
                          const isVendorDispatched = isVendorAccepted && (effectiveStatus === "out_for_delivery" || effectiveStatus === "delivered" || effectiveStatus === "completed" || Boolean(order.outForDeliveryAt));
                          const isBuyerConfirmed = isVendorDispatched && (Boolean(order.buyerDeliveryConfirmed) || effectiveStatus === "completed");

                          let oneDollarActive = 0;
                          if (isBuyerConfirmed) oneDollarActive = 3;
                          else if (isVendorDispatched) oneDollarActive = 2;
                          else if (isVendorAccepted) oneDollarActive = 1;

                          const oneDollarSteps = [
                            {
                              key: "vendor_accepted",
                              label: "Vendor Accepted Order",
                              desc: "Vendor confirmed your $1 order & prepares direct fulfillment",
                              actor: "Vendor",
                              icon: CheckCircle,
                              isCompleted: isVendorAccepted,
                              isActive: oneDollarActive === 0 && !isVendorAccepted
                            },
                            {
                              key: "vendor_dispatched",
                              label: "Dispatched by Vendor",
                              desc: "Vendor arranged direct delivery (no Shopiversity courier assigned)",
                              actor: "Vendor Delivery",
                              icon: Truck,
                              isCompleted: isVendorDispatched,
                              isActive: oneDollarActive === 1
                            },
                            {
                              key: "delivered_confirmed",
                              label: order.escrowSelected === false ? "Delivered & Completed" : "Delivered & Escrow Released",
                              desc: order.escrowSelected === false
                                ? "Order marked received by buyer"
                                : "Buyer confirmed receipt • Escrow released to vendor",
                              actor: "Buyer",
                              icon: Package,
                              isCompleted: isBuyerConfirmed,
                              isActive: oneDollarActive === 2
                            }
                          ];

                          return oneDollarSteps.map((step, index) => {
                            const stepColor = step.isCompleted
                              ? "bg-emerald-600 text-white shadow-md shadow-emerald-600/20"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500";

                            return (
                              <div key={`one-dollar-step-${step.key}-${index}`} className="flex items-start gap-4">
                                <div className={cn(
                                  "w-8 h-8 rounded-full flex items-center justify-center z-10 shrink-0 transition-all duration-300",
                                  stepColor,
                                  step.isActive && "ring-4 ring-orange-100 dark:ring-orange-900/40 scale-110"
                                )}>
                                  <step.icon className="w-4 h-4" />
                                </div>
                                <div className="flex flex-col min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className={cn(
                                      "text-xs font-bold transition-colors",
                                      step.isCompleted ? "text-slate-900 dark:text-white" : "text-slate-400 dark:text-slate-500"
                                    )}>
                                      {step.label}
                                    </span>
                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-orange-50 dark:bg-orange-950/30 text-[#ff6b00] uppercase tracking-wider">
                                      {step.actor}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                    {step.desc}
                                  </p>
                                </div>
                              </div>
                            );
                          });
                        }

                        // Standard Campus Delivery: Strict 6-Stage Sequential Lifecycle
                        // 1. Seller Accepts (Merchant confirmed & packaging)
                        // 2. Courier Accepted (Logistics partner accepted booking & heading to pickup)
                        // 3. Picked Up & In Transit (Courier verified Seller Handover PIN & collected package)
                        // 4. Out For Delivery (Courier on final leg / arrived at buyer doorstep)
                        // 5. Product Delivered (Courier verified Buyer Delivery PIN & handed over package)
                        // 6. Order Complete (Buyer confirmed receipt / POD settled • Escrow released)

                        const isStage1Complete = (order.status !== "pending" && order.status !== "Pending Seller Acceptance") || Boolean(order.acceptedAt);
                        const isStage2Complete = isStage1Complete && (
                          Boolean(order.logisticsAcceptedAt) ||
                          order.logisticsOfferStatus === "accepted" ||
                          effectiveStatus === "logistics_booked" ||
                          effectiveStatus === "transit" ||
                          effectiveStatus === "out_for_delivery" ||
                          effectiveStatus === "delivered" ||
                          effectiveStatus === "completed" ||
                          effectiveStatus === "payment_required"
                        );
                        const isStage3Complete = isStage2Complete && (
                          effectiveStatus === "transit" ||
                          effectiveStatus === "out_for_delivery" ||
                          effectiveStatus === "delivered" ||
                          effectiveStatus === "completed" ||
                          effectiveStatus === "payment_required"
                        );
                        const isStage4Complete = isStage3Complete && (
                          effectiveStatus === "out_for_delivery" ||
                          effectiveStatus === "delivered" ||
                          effectiveStatus === "completed" ||
                          effectiveStatus === "payment_required" ||
                          Boolean(order.outForDeliveryAt)
                        );
                        const isStage5Complete = isStage4Complete && (
                          Boolean(order.courierHandedOver) ||
                          Boolean(order.handoverVerified) ||
                          effectiveStatus === "delivered" ||
                          effectiveStatus === "payment_required" ||
                          effectiveStatus === "completed"
                        );
                        const isStage6Complete = isPod
                          ? (order.status === "completed" && (order.paymentStatus === "paid" || Boolean(order.podPaymentVerified)))
                          : (order.status === "completed" || effectiveStatus === "completed");

                        // Active stage points strictly to the next stage currently in progress (0..5), or 6 when all complete
                        let activeStage = 0;
                        if (isStage6Complete) activeStage = 6;
                        else if (isStage5Complete) activeStage = 5;
                        else if (isStage4Complete) activeStage = 4;
                        else if (isStage3Complete) activeStage = 3;
                        else if (isStage2Complete) activeStage = 2;
                        else if (isStage1Complete) activeStage = 1;
                        else activeStage = 0;

                        const isSeller = order.sellerId === auth.currentUser?.uid || (currentUser?.role === "seller" && order.sellerId === currentUser?.uid);
                        const isCourier = order.logisticsId === auth.currentUser?.uid || currentUser?.role === "logistics";
                        const isBuyer = !isSeller && !isCourier;

                        const deliverySteps = [
                          {
                            key: "seller_accepts",
                            label: isBuyer ? "Seller Accepts" : (isSeller ? "Order Accepted" : "Seller Ready"),
                            desc: isBuyer
                              ? "Seller accepts the order & prepares package"
                              : (isSeller
                                ? "You accepted the customer's order and prepared package"
                                : "Seller prepared order and requested campus courier"),
                            actor: isBuyer ? "Seller / Vendor" : (isSeller ? "You (Vendor)" : "Seller"),
                            icon: CheckCircle,
                            isCompleted: isStage1Complete,
                            isActive: activeStage === 0,
                            activeColor: "bg-blue-600 text-white shadow-md shadow-blue-600/20"
                          },
                          {
                            key: "logistics_accepts",
                            label: isBuyer ? "Courier Accepted" : (isSeller ? "Courier Accepted" : "Gig Accepted"),
                            desc: isBuyer
                              ? (order.logisticsName
                                ? `${order.logisticsName} accepted booking & is heading to merchant`
                                : "Logistics company accepts seller's delivery request")
                              : (isSeller
                                ? (order.logisticsName ? `${order.logisticsName} accepted your dispatch request` : "Logistics company accepted your dispatch request")
                                : "You accepted the seller's courier delivery gig"),
                            actor: isCourier ? "You (Logistics)" : "Logistics Fleet",
                            icon: Truck,
                            isCompleted: isStage2Complete,
                            isActive: activeStage === 1,
                            activeColor: "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                          },
                          {
                            key: "in_transit",
                            label: "Picked Up & In Transit",
                            desc: isStage3Complete
                              ? (order.logisticsName
                                ? `${order.logisticsName} verified Seller Handover PIN & is carrying package in transit`
                                : "Courier verified Seller Handover PIN & package is in transit")
                              : "Courier verifies Seller Handover PIN with merchant before moving into transit",
                            actor: isCourier ? "You (Handover PIN)" : "Logistics Courier",
                            icon: Truck,
                            isCompleted: isStage3Complete,
                            isActive: activeStage === 2,
                            activeColor: "bg-purple-600 text-white shadow-md shadow-purple-600/20"
                          },
                          {
                            key: "out_for_delivery",
                            label: "Out For Delivery",
                            desc: isStage4Complete
                              ? "Rider dispatched on final leg to buyer's campus destination"
                              : "Courier marks Out For Delivery when heading to your dropoff location",
                            actor: isCourier ? "You ➔ Customer" : "Doorstep Leg",
                            icon: MapPin,
                            isCompleted: isStage4Complete,
                            isActive: activeStage === 3,
                            activeColor: "bg-orange-600 text-white shadow-md shadow-orange-600/20"
                          },
                          {
                            key: "delivered",
                            label: "Product Delivered",
                            desc: isStage5Complete
                              ? "Buyer verified courier Delivery PIN & confirmed receipt"
                              : "Enter the 6-digit Delivery PIN sent by your delivery service or email upon arrival",
                            actor: "Delivery PIN Check",
                            icon: Package,
                            isCompleted: isStage5Complete,
                            isActive: activeStage === 4,
                            activeColor: "bg-emerald-600 text-white shadow-md shadow-emerald-600/20"
                          },
                          {
                            key: "completed",
                            label: "Order Complete",
                            desc: isPod
                              ? "Completed after buyer confirms receipt & settles POD payment"
                              : "Buyer confirms receipt • Escrow released to seller & courier",
                            actor: "Escrow Finalized",
                            icon: CheckCircle,
                            isCompleted: isStage6Complete,
                            isActive: activeStage === 5 || activeStage === 6,
                            activeColor: "bg-emerald-600 text-white shadow-md shadow-emerald-600/20"
                          }
                        ];

                        return deliverySteps.map((step, index) => {
                          let stepColor = "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500";
                          if (step.isCompleted) {
                            stepColor = step.activeColor;
                          } else if (step.isActive) {
                            stepColor = "bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 border-2 border-orange-400/80";
                          }

                          return (
                            <div key={`order-6stage-${step.key}-${index}`} className="flex items-start gap-4">
                              <div className={cn(
                                "w-8 h-8 rounded-full flex items-center justify-center z-10 shrink-0 transition-all duration-300",
                                stepColor,
                                step.isActive && !step.isCompleted && "ring-4 ring-orange-100 dark:ring-orange-950/50 scale-110"
                              )}>
                                <step.icon className="w-4 h-4" />
                              </div>
                              <div className="flex flex-col min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className={cn(
                                    "text-xs font-bold transition-colors",
                                    step.isCompleted ? "text-slate-900 dark:text-white" : (step.isActive ? "text-orange-700 dark:text-orange-300" : "text-slate-400 dark:text-slate-500")
                                  )}>
                                    {step.label}
                                  </span>
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                    {step.actor}
                                  </span>
                                  {step.isActive && !step.isCompleted && (
                                    <span className="text-[10px] font-bold text-orange-600 dark:text-orange-400 flex items-center gap-1">
                                      ● Next / Active Stage
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  {step.desc}
                                </p>
                              </div>
                            </div>
                          );
                        });
                      })()}
                      
                      {order.status === "cancelled" && (
                        <div className="flex items-center gap-4">
                          <div className="w-8 h-8 rounded-full bg-red-600 text-white flex items-center justify-center z-10">
                            <X className="w-4 h-4" />
                          </div>
                          <span className="text-xs font-bold text-red-600">Order Cancelled</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {order.status === "completed" && (
                    <div className="space-y-3 mt-2">
                      {order.serialNumber && (
                        <div className="p-4 bg-indigo-50 dark:bg-indigo-900/10 rounded-2xl border border-indigo-100 dark:border-indigo-800/30 flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 bg-brand-gradient rounded-lg flex items-center justify-center text-white">
                              <ShieldCheck className="w-4 h-4" />
                            </div>
                            <div>
                              <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">Product Serial Number</p>
                              <p className="text-sm font-mono font-bold text-slate-900 dark:text-white">{order.serialNumber}</p>
                            </div>
                          </div>
                          <button 
                            onClick={() => {
                              navigator.clipboard.writeText(order.serialNumber!);
                              alert("Serial number copied to clipboard!");
                            }}
                            className="p-2 text-slate-400 hover:text-indigo-600 transition-colors"
                            title="Copy Serial Number"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                        </div>
                      )}

                      <div className="p-4 sm:p-5 bg-stone-50 dark:bg-slate-800/40 rounded-2xl sm:rounded-3xl border border-stone-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-emerald-100 dark:bg-emerald-900/30 rounded-xl flex items-center justify-center text-emerald-700">
                            <CheckCircle className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="text-[10px] text-stone-500 uppercase font-black tracking-widest leading-none mb-1">Receipt Issued</p>
                            <h5 className="text-xs font-bold text-slate-800 dark:text-white">Official Thermal Receipt Available</h5>
                            <p className="text-[9px] text-indigo-600 font-bold uppercase font-sans tracking-wide mt-0.5">
                              [Term 9.5] Verified Escrow Receipt
                            </p>
                          </div>
                        </div>
                        <button 
                          onClick={() => setSelectedReceiptOrder(order)}
                          className="px-5 py-3 bg-slate-950 text-white dark:bg-amber-500 dark:text-slate-950 font-sans font-black text-[10px] uppercase tracking-[0.2em] rounded-2xl flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-95 transition-all shadow-md"
                        >
                          📄 View Official Receipt
                        </button>
                      </div>
                    </div>
                  )}

                  {order.status !== "completed" && order.status !== "cancelled" && (
                    <div className="flex flex-col gap-3">
                      {/* Arrival countdown only for courier doorstep delivery (never for pickup station) */}
                      {(order.deliveryType || "").toLowerCase() !== "pickup" && (order.status === "Out For Delivery" || order.status === "out_for_delivery") && remainingTime && remainingTime !== "Ready to Confirm" && (
                        <div className="p-3 bg-blue-50 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-900/30 rounded-xl mb-1">
                          <div className="flex justify-between items-center">
                            <span className="text-[10px] font-black uppercase tracking-widest text-blue-600">
                              Arrival Countdown
                            </span>
                            <span className="text-xs font-mono font-black text-blue-600 tabular-nums">
                              {remainingTime}
                            </span>
                          </div>
                        </div>
                      )}

                      {(order.status === "Ready For Pickup" || effectiveStatus === "ready_for_pickup") && (
                        <div className="p-3 bg-emerald-50 dark:bg-[#10b981]/10 border border-emerald-100 dark:border-[#10b981]/25 rounded-xl mb-1">
                          <p className="text-[10px] font-black uppercase tracking-widest text-emerald-600">Ready for Pickup</p>
                          <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 mt-1">Please meet the seller to pickup your order! No verification code needed.</p>
                        </div>
                      )}

                      {stockConflictByOrder[order.id] && order.paymentStatus !== "paid" && (
                        <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/35 border-2 border-red-300 dark:border-red-800/70 space-y-2.5">
                          <p className="text-[11px] font-black text-red-900 dark:text-red-200 uppercase tracking-wide flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                            <span>
                              {stockConflictByOrder[order.id].availableStock <= 0 || stockConflictByOrder[order.id].isDeleted
                                ? "Out of Stock After 24h Hold"
                                : `Only ${stockConflictByOrder[order.id].availableStock} Left (Ordered ${stockConflictByOrder[order.id].requestedQty})`}
                            </span>
                          </p>
                          <div className="flex flex-col gap-2">
                            {stockConflictByOrder[order.id].availableStock > 0 && !stockConflictByOrder[order.id].isDeleted && (
                              <button
                                type="button"
                                onClick={() => handleReduceOrderToAvailableAndPay(order, stockConflictByOrder[order.id].availableStock)}
                                disabled={resolvingStockOrderId === order.id}
                                className="w-full py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-[11px] uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                {resolvingStockOrderId === order.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CreditCard className="w-3.5 h-3.5" />}
                                <span>
                                  Reduce to {stockConflictByOrder[order.id].availableStock} &amp; Pay (₦{calculateReducedOrderMetrics(order, stockConflictByOrder[order.id].availableStock).totalPrice.toLocaleString()})
                                </span>
                              </button>
                            )}
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => handleWaitForRefill(order)}
                                disabled={resolvingStockOrderId === order.id}
                                className="py-2.5 px-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-black text-[10px] uppercase tracking-wider transition-all flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <Clock className="w-3 h-3 shrink-0" />
                                <span>{order.waitingForRefill ? "Waiting ✓" : "Wait for Refills"}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancelAfter24hStockShortage(order)}
                                disabled={resolvingStockOrderId === order.id}
                                className="py-2.5 px-2 bg-white dark:bg-slate-900 hover:bg-red-100 text-red-600 dark:text-red-400 border border-red-300 dark:border-red-800 rounded-xl font-black text-[10px] uppercase tracking-wider transition-all flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3 h-3 shrink-0" />
                                <span>Cancel Order</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Action buttons mapped cleanly by effectiveStatus lifecycle */}
                      {order.status === "completed" ? null : (order.type === "service" && order.paymentMethod === "physical") ? (
                        <div className="space-y-2 animate-in fade-in duration-300">
                          {order.location && (
                            <div className="p-3 bg-zinc-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-2">
                              <Building className="w-4 h-4 text-purple-500 shrink-0" />
                              <span>Service Location: <strong>{order.location}</strong></span>
                            </div>
                          )}
                          <div className="p-3 bg-indigo-50 dark:bg-indigo-950/25 border border-indigo-100 dark:border-indigo-900/40 rounded-xl text-xs font-medium text-indigo-800 dark:text-indigo-400">
                            Service is set to Physical Payment. Once the service has been completed, please click <strong>Service Done</strong> below to complete on-app secure payment via Paystack.
                          </div>
                          <button
                            onClick={() => {
                              setOrderToPay(order);
                            }}
                            className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-bold text-sm tracking-wide transition-all duration-300 flex items-center justify-center gap-2 shadow-lg hover:scale-[1.01] active:scale-[0.99] cursor-pointer"
                          >
                            <CheckCircle className="w-4 h-4" />
                            Service Done
                          </button>
                        </div>
                      ) : effectiveStatus === "awaiting_payment" ? (
                        (() => {
                          const breakdown = resolveOrderPayableBreakdown(order, true);
                          return (
                            <div className="space-y-2.5 animate-in fade-in duration-305">
                              <div className="p-3.5 bg-amber-50 dark:bg-amber-900/25 border border-amber-200/80 dark:border-amber-900/40 rounded-xl text-xs font-medium text-amber-900 dark:text-amber-300 leading-relaxed space-y-1.5">
                                <p>
                                  {order.type === "service"
                                    ? "Service completed by vendor! Please finalize your escrow-protected Paystack payment on the app now."
                                    : order.logisticsName
                                      ? `Delivery assigned (${order.logisticsName})! Pay the combined total once via Paystack so your courier can dispatch.`
                                      : "Payment Processing: Complete your combined payment via Paystack (SHOPIVERSITY Escrow protected)."}
                                </p>
                                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-bold pt-1 border-t border-amber-200/60 dark:border-amber-800/40">
                                  <span>Items: ₦{breakdown.itemSubtotal.toLocaleString()}</span>
                                  {breakdown.deliveryFee > 0 && <span>Delivery: ₦{breakdown.deliveryFee.toLocaleString()}</span>}
                                  <span>Paystack Fee: ₦{breakdown.paystackFee.toLocaleString()}</span>
                                  <span className="font-black">Total: ₦{breakdown.totalPayable.toLocaleString()}</span>
                                </div>
                              </div>
                              <button
                                onClick={() => triggerOrderPayment(order)}
                                disabled={isVerifyingPayment}
                                className="w-full py-4 bg-[#ff6b00] hover:bg-[#e55f00] text-white rounded-2xl font-bold text-sm tracking-wide transition-all duration-300 flex items-center justify-center gap-2 cursor-pointer shadow-md disabled:opacity-50"
                              >
                                {isVerifyingPayment ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <CreditCard className="w-4 h-4" />
                                )}
                                {`Complete Combined Payment (₦${breakdown.totalPayable.toLocaleString()})`}
                              </button>
                            </div>
                          );
                        })()
                      ) : effectiveStatus === "pending" ? (
                        <div className="space-y-2">
                          {order.paymentMethod === "online" && order.paymentStatus !== "paid" && order.deliveryType === "delivery" && !order.isOneDollar && (
                            <div className="p-3 bg-orange-50/70 dark:bg-orange-950/20 border border-orange-200/70 dark:border-orange-900/40 rounded-xl text-[11px] font-medium text-orange-900 dark:text-orange-200 leading-relaxed">
                              Online Paystack payment is paused until the seller selects a delivery company and the courier accepts, so delivery &amp; Paystack fees are combined once.
                            </div>
                          )}
                          <button
                            disabled={true}
                            className="w-full py-4 bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 cursor-not-allowed border border-slate-200/50 dark:border-slate-800"
                          >
                            <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
                            Awaiting Seller Acceptance...
                          </button>
                        </div>
                      ) : effectiveStatus === "accepted" ? (
                        <div className="space-y-2">
                          <div className="p-4 bg-blue-50/80 dark:bg-blue-950/25 border border-blue-200/80 dark:border-blue-900/40 rounded-2xl flex items-start gap-3">
                            <CheckCircle className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                            <div>
                              <p className="text-xs font-bold text-blue-900 dark:text-blue-200">Seller Accepted Your Order</p>
                              <p className="text-[11px] text-blue-700 dark:text-blue-300 mt-0.5 leading-relaxed font-medium">
                                The merchant has accepted your order and is currently packaging your items. {order.deliveryType === "pickup" ? "You will receive an update once it is ready at the store/station." : order.paymentMethod === "online" && order.paymentStatus !== "paid" ? "As soon as the seller selects a campus courier and that delivery company accepts, combined Paystack payment will unlock here and in your Cart." : "A campus logistics courier will be assigned shortly for dispatch."}
                              </p>
                            </div>
                          </div>
                          <button
                            disabled={true}
                            className="w-full py-3.5 bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 cursor-not-allowed"
                          >
                            <Clock className="w-4 h-4 text-slate-400" />
                            {order.paymentMethod === "online" && order.paymentStatus !== "paid" && order.deliveryType === "delivery"
                              ? "Awaiting Courier Assignment & Acceptance..."
                              : "Seller Packaging Items..."}
                          </button>
                        </div>
                      ) : effectiveStatus === "logistics_pending" ? (
                        <div className="space-y-3">
                          <div className="p-4 bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/40 rounded-2xl space-y-2">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Truck className="w-4 h-4 text-amber-600" />
                                <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                                  {order.logisticsName 
                                    ? `Booking Sent: Awaiting ${order.logisticsName} Acceptance` 
                                    : "Awaiting Logistics Courier Acceptance"}
                                </span>
                              </div>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300">
                                Step 3: Courier Acceptance
                              </span>
                            </div>
                            <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed font-medium">
                              {order.paymentMethod === "online" && order.paymentStatus !== "paid"
                                ? "The merchant has sent a delivery booking request to this campus courier. Combined online Paystack payment will unlock immediately as soon as the delivery company accepts."
                                : "The merchant has sent a delivery booking request to a registered campus courier. Orders cannot be confirmed until your package is delivered."}
                            </p>
                          </div>
                          <button
                            disabled={true}
                            className="w-full py-3.5 bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 cursor-not-allowed border border-slate-200/50 dark:border-slate-800"
                          >
                            <Clock className="w-4 h-4 text-amber-500" />
                            Awaiting Logistics Partner Acceptance...
                          </button>
                        </div>
                      ) : effectiveStatus === "logistics_booked" ? (
                        <div className="space-y-3">
                          <div className="p-4 bg-indigo-50 dark:bg-indigo-950/25 border border-indigo-200 dark:border-indigo-900/40 rounded-2xl space-y-2">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Truck className="w-4 h-4 text-indigo-600" />
                                <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                                  Campus Courier Booked: {order.logisticsName || "Logistics Partner"}
                                </span>
                              </div>
                              {order.logisticsPhone && (
                                <a
                                  href={`tel:${order.logisticsPhone}`}
                                  className="text-[11px] font-bold text-indigo-600 hover:underline flex items-center gap-1"
                                >
                                  <Phone className="w-3 h-3" /> {order.logisticsPhone}
                                </a>
                              )}
                            </div>
                            <p className="text-[11px] text-indigo-700 dark:text-indigo-300 leading-relaxed font-medium">
                              The dispatch rider has accepted the job and is heading to the merchant&apos;s location to verify the Seller Handover PIN and collect your package.
                            </p>
                          </div>
                          <button
                            disabled={true}
                            className="w-full py-3.5 bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 cursor-not-allowed"
                          >
                            <Clock className="w-4 h-4 text-slate-400" />
                            Awaiting Courier Pickup &amp; Handover PIN at Merchant...
                          </button>
                        </div>
                      ) : effectiveStatus === "transit" ? (
                        <div className="space-y-3">
                          <div className="p-4 bg-purple-50 dark:bg-purple-950/25 border border-purple-200 dark:border-purple-900/40 rounded-2xl space-y-2">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Truck className="w-4 h-4 text-purple-600" />
                                <span className="text-xs font-bold text-purple-900 dark:text-purple-200">
                                  Package Picked Up &amp; In Transit
                                </span>
                              </div>
                              <span className="text-[10px] font-bold px-2.5 py-0.5 bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 rounded-full">
                                {formatSellerDeliverySchedule(order, "En Route")}
                              </span>
                            </div>
                            <p className="text-[11px] text-purple-700 dark:text-purple-300 leading-relaxed font-medium">
                              {order.logisticsName 
                                ? `${order.logisticsName} verified pickup from the merchant and is now in transit with your package.`
                                : "Logistics courier verified pickup from the merchant and is now in transit with your package."}
                            </p>
                            {order.logisticsPhone && (
                              <div className="pt-2 border-t border-purple-200/50 dark:border-purple-900/30 flex items-center justify-between text-xs">
                                <span className="text-purple-900 dark:text-purple-200 font-semibold">Courier Contact:</span>
                                <a
                                  href={`tel:${order.logisticsPhone}`}
                                  className="text-[11px] font-bold text-purple-700 dark:text-purple-300 hover:underline flex items-center gap-1"
                                >
                                  <Phone className="w-3 h-3" /> {order.logisticsPhone}
                                </a>
                              </div>
                            )}
                          </div>
                          <button
                            disabled={true}
                            className="w-full py-3.5 bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 cursor-not-allowed border border-purple-200 dark:border-purple-800/60"
                          >
                            <Truck className="w-4 h-4 text-purple-500" />
                            Package On Transit to Your Campus Destination...
                          </button>
                          {order.logisticsId && order.logisticsId !== "outsourced" && !order.nonDeliveryReportedAt && (
                            reportingNonDeliveryOrderId === order.id ? (
                              <div className="p-3.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 rounded-2xl space-y-2.5">
                                <p className="text-[11px] font-bold text-rose-800 dark:text-rose-200">
                                  Escalate Courier Non-Delivery to Shopiversity Admin
                                </p>
                                <textarea
                                  rows={2}
                                  value={nonDeliveryReasonInput}
                                  onChange={(e) => setNonDeliveryReasonInput(e.target.value)}
                                  placeholder="Explain why the courier failed to deliver after picking up your package..."
                                  className="w-full p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-xs outline-none resize-none"
                                />
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    disabled={submittingNonDeliveryId === order.id}
                                    onClick={() => handleReportCourierNonDelivery(order)}
                                    className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs cursor-pointer border-none disabled:opacity-50"
                                  >
                                    {submittingNonDeliveryId === order.id ? "Submitting..." : "Submit Non-Delivery Escalation"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReportingNonDeliveryOrderId(null);
                                      setNonDeliveryReasonInput("");
                                    }}
                                    className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl font-bold text-xs cursor-pointer border-none"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setReportingNonDeliveryOrderId(order.id)}
                                className="w-full py-2.5 bg-rose-50 dark:bg-rose-950/20 hover:bg-rose-100 text-rose-700 dark:text-rose-300 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border border-rose-200 dark:border-rose-800/50 cursor-pointer"
                              >
                                <AlertTriangle className="w-3.5 h-3.5" />
                                Report Courier Failed Delivery
                              </button>
                            )
                          )}
                          {(order.nonDeliveryReportedAt || nonDeliveryFeedback[order.id]) && (
                            <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl text-[11px] font-semibold text-rose-800 dark:text-rose-200">
                              {nonDeliveryFeedback[order.id] || "Courier failed delivery escalated to Admin for collateral forfeiture review."}
                            </div>
                          )}
                        </div>
                      ) : effectiveStatus === "out_for_delivery" ? (
                        <div className="space-y-3 animate-in fade-in">
                          {order.deliveryPinSent || order.deliveryPin || order.deliveryOtp ? (
                            <div className="p-5 bg-gradient-to-r from-orange-50 to-amber-50 dark:from-orange-950/30 dark:to-amber-950/30 border-2 border-orange-300 dark:border-orange-800/80 rounded-2xl space-y-3.5">
                              <div className="flex items-center justify-between flex-wrap gap-2">
                                <div className="flex items-center gap-2">
                                  <KeyRound className="w-5 h-5 text-orange-600" />
                                  <span className="text-xs font-black text-orange-900 dark:text-orange-200 uppercase tracking-wide">
                                    Delivery PIN Sent by Courier!
                                  </span>
                                </div>
                                <span className="text-[10px] font-bold px-2.5 py-0.5 bg-orange-200 dark:bg-orange-800 text-orange-900 dark:text-orange-100 rounded-full">
                                  Step 5: Verify Delivery PIN
                                </span>
                              </div>
                              <p className="text-xs text-orange-800 dark:text-orange-300 leading-relaxed font-medium">
                                Your delivery service has sent your <strong>6-digit Delivery PIN</strong>. Inspect your item upon arrival and enter the PIN from the delivery service or your email below to confirm delivery:
                              </p>
                              <div className="space-y-2">
                                <input
                                  type="text"
                                  maxLength={10}
                                  inputMode="numeric"
                                  value={buyerPinInputs[order.id] || ""}
                                  onChange={(e) => {
                                    setBuyerPinInputs((prev) => ({
                                      ...prev,
                                      [order.id]: e.target.value.replace(/\s/g, "")
                                    }));
                                    if (buyerPinErrors[order.id]) {
                                      setBuyerPinErrors((prev) => ({ ...prev, [order.id]: null }));
                                    }
                                  }}
                                  placeholder="Enter 6-digit Delivery PIN"
                                  className="w-full h-14 px-4 text-center font-mono text-xl font-black tracking-[0.25em] bg-white dark:bg-slate-900 border-2 border-orange-300 dark:border-orange-700 rounded-xl text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                                />
                                {buyerPinErrors[order.id] && (
                                  <p className="text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-1.5">
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                    <span>{buyerPinErrors[order.id]}</span>
                                  </p>
                                )}
                                <button
                                  type="button"
                                  disabled={verifyingDeliveryPinOrderId === order.id || !(buyerPinInputs[order.id] || "").trim() || order.disputeStatus === "active"}
                                  onClick={() => handleBuyerVerifyDeliveryPin(order)}
                                  className="w-full min-h-[46px] py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 shadow-md cursor-pointer border-none disabled:opacity-50"
                                >
                                  {verifyingDeliveryPinOrderId === order.id ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                  ) : (
                                    <CheckCircle className="w-4 h-4" />
                                  )}
                                  Verify Delivery PIN &amp; Confirm Receipt
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-3">
                              <div className="p-5 bg-gradient-to-r from-orange-50 to-amber-50 dark:from-orange-950/30 dark:to-amber-950/30 border-2 border-orange-300 dark:border-orange-800/80 rounded-2xl space-y-2.5">
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                  <div className="flex items-center gap-2">
                                    <MapPin className="w-5 h-5 text-orange-600" />
                                    <span className="text-xs font-black text-orange-900 dark:text-orange-200 uppercase tracking-wide">
                                      Rider Out for Doorstep Delivery
                                    </span>
                                  </div>
                                  <span className="text-[10px] font-bold px-2.5 py-0.5 bg-orange-200 dark:bg-orange-800 text-orange-900 dark:text-orange-100 rounded-full">
                                    Step 5: Awaiting PIN Dispatch
                                  </span>
                                </div>
                                <p className="text-xs text-orange-800 dark:text-orange-300 leading-relaxed font-medium">
                                  Your delivery rider is heading to your drop-off location. Once the delivery service presses <strong>Send Delivery PIN</strong>, the PIN entry box will appear here and the PIN will also be emailed to you.
                                </p>
                              </div>
                              <button
                                disabled={true}
                                className="w-full py-3.5 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 cursor-not-allowed border border-slate-200/70 dark:border-slate-700"
                              >
                                <Clock className="w-4 h-4 text-orange-500" />
                                Waiting for Delivery Service to Send Delivery PIN...
                              </button>
                            </div>
                          )}
                          {order.logisticsId && order.logisticsId !== "outsourced" && !order.nonDeliveryReportedAt && (
                            reportingNonDeliveryOrderId === order.id ? (
                              <div className="p-3.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 rounded-2xl space-y-2.5">
                                <p className="text-[11px] font-bold text-rose-800 dark:text-rose-200">
                                  Escalate Courier Non-Delivery to Shopiversity Admin
                                </p>
                                <textarea
                                  rows={2}
                                  value={nonDeliveryReasonInput}
                                  onChange={(e) => setNonDeliveryReasonInput(e.target.value)}
                                  placeholder="Explain why the courier failed to deliver..."
                                  className="w-full p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-xs outline-none resize-none"
                                />
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    disabled={submittingNonDeliveryId === order.id}
                                    onClick={() => handleReportCourierNonDelivery(order)}
                                    className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs cursor-pointer border-none disabled:opacity-50"
                                  >
                                    {submittingNonDeliveryId === order.id ? "Submitting..." : "Submit Non-Delivery Escalation"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReportingNonDeliveryOrderId(null);
                                      setNonDeliveryReasonInput("");
                                    }}
                                    className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl font-bold text-xs cursor-pointer border-none"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setReportingNonDeliveryOrderId(order.id)}
                                className="w-full py-2.5 bg-rose-50 dark:bg-rose-950/20 hover:bg-rose-100 text-rose-700 dark:text-rose-300 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border border-rose-200 dark:border-rose-800/50 cursor-pointer"
                              >
                                <AlertTriangle className="w-3.5 h-3.5" />
                                Report Courier Failed Delivery
                              </button>
                            )
                          )}
                          {(order.nonDeliveryReportedAt || nonDeliveryFeedback[order.id]) && (
                            <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl text-[11px] font-semibold text-rose-800 dark:text-rose-200">
                              {nonDeliveryFeedback[order.id] || "Courier failed delivery escalated to Admin for collateral forfeiture review."}
                            </div>
                          )}
                        </div>
                      ) : effectiveStatus === "ready_for_pickup" ? (
                        <div className="space-y-3 animate-in fade-in">
                          <div className="p-4 bg-emerald-50 dark:bg-emerald-950/25 border-2 border-emerald-300 dark:border-emerald-800 rounded-2xl space-y-2">
                            <div className="flex items-center gap-2">
                              <Package className="w-5 h-5 text-emerald-600" />
                              <span className="text-xs font-black text-emerald-900 dark:text-emerald-200 uppercase tracking-wide">
                                Ready at Pickup Station!
                              </span>
                            </div>
                            <p className="text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed font-medium">
                              Your package is ready for collection at {order.pickupStationName || order.location || "the store/station"}. Inspect your item and confirm collection below.
                            </p>
                          </div>
                          <button
                            onClick={() => {
                              setVerifyingOrder(order);
                              setProductIdInput("");
                              setVerificationError(null);
                              setShowIdVerification(true);
                            }}
                            disabled={markingId === order.id || order.disputeStatus === "active"}
                            className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-bold text-sm transition-all active:scale-95 flex items-center justify-center gap-2 shadow-lg cursor-pointer"
                          >
                            {markingId === order.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                            Confirm Package Collected
                          </button>
                        </div>
                      ) : effectiveStatus === "payment_required" ? (
                        <div className="space-y-2 animate-in fade-in duration-300">
                          <div className="p-3 bg-amber-50 dark:bg-amber-900/25 border border-amber-200 dark:border-amber-900/40 rounded-xl text-xs font-medium text-amber-900 dark:text-amber-300">
                            <strong>📦 Package Handover Confirmed!</strong><br />
                            Pay on Delivery security policy requires electronic payment verification via Paystack to complete escrow settlement.
                          </div>
                          <button
                            onClick={() => triggerOrderPayment(order)}
                            disabled={isVerifyingPayment}
                            className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-bold text-sm tracking-wide transition-all duration-300 flex items-center justify-center gap-2 cursor-pointer shadow-lg active:scale-95"
                          >
                            {isVerifyingPayment ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <CreditCard className="w-4 h-4" />
                            )}
                            {`Pay via Paystack (₦${order.totalPrice.toLocaleString()})`}
                          </button>
                        </div>
                      ) : (effectiveStatus === "delivered" || (order.isOneDollar && order.deliveryType === "delivery" && effectiveStatus === "out_for_delivery")) ? (
                        <div className="space-y-3 animate-in fade-in">
                          <div className="p-4 bg-emerald-50 dark:bg-emerald-950/25 border-2 border-emerald-300 dark:border-emerald-800 rounded-2xl space-y-2">
                            <div className="flex items-center gap-2">
                              <CheckCircle className="w-5 h-5 text-emerald-600" />
                              <span className="text-xs font-black text-emerald-900 dark:text-emerald-200 uppercase tracking-wide">
                                {order.isOneDollar ? "Vendor Dispatched One Dollar Order" : "Package Handover Verified!"}
                              </span>
                            </div>
                            <p className="text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed font-medium">
                              {order.paymentMethod === "pod" && order.paymentStatus !== "paid"
                                ? "Package received! Please complete your Paystack payment to finalize settlement and release vendor balance."
                                : order.isOneDollar
                                  ? "Once you receive and inspect your One Dollar item from the vendor, click below to confirm receipt and release escrow payment."
                                  : "The courier has verified delivery and handed over your package. Please inspect your items and click below to confirm receipt and release escrow funds to the seller and courier."}
                            </p>
                          </div>

                          {order.paymentMethod === "pod" && order.paymentStatus !== "paid" ? (
                            <button
                              onClick={() => triggerOrderPayment(order)}
                              disabled={isVerifyingPayment || markingId === order.id}
                              className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-sm tracking-wide transition-all flex items-center justify-center gap-2 shadow-lg cursor-pointer active:scale-95"
                            >
                              {isVerifyingPayment ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />}
                              {`Pay via Paystack (₦${order.totalPrice.toLocaleString()})`}
                            </button>
                          ) : (
                            <button
                              onClick={() => {
                                setVerifyingOrder(order);
                                setProductIdInput("");
                                setVerificationError(null);
                                setShowIdVerification(true);
                              }}
                              disabled={markingId === order.id || order.disputeStatus === "active"}
                              className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-sm tracking-wide transition-all active:scale-[0.98] flex items-center justify-center gap-2 shadow-xl shadow-emerald-600/25 cursor-pointer disabled:opacity-50"
                            >
                              {markingId === order.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <CheckCircle className="w-4 h-4" />
                              )}
                              {order.isOneDollar && order.escrowSelected === false
                                ? "Confirm Order Received"
                                : "Confirm Delivery & Release Escrow"}
                            </button>
                          )}
                        </div>
                      ) : null}

                      {/* Refund & Dispute Action Buttons - ONLY shown after payment is made */}
                      {(() => {
                        const isOrderPaid = order.paymentStatus === "paid" || order.paymentMethod === "online";
                        const canRequestRefund = isOrderPaid && (!order.refundStatus || order.refundStatus === "none" || order.refundStatus === "rejected") && order.status !== "cancelled";
                        const canRaiseDispute = isOrderPaid && (order.status === "Out To Pickup Station" || order.status === "Out For Delivery" || order.status === "Ready For Pickup" || order.status === "accepted" || order.status === "out_for_delivery" || order.status === "transit") && (!order.disputeStatus || order.disputeStatus === "none");

                        return (
                          <>
                            {canRequestRefund && (
                              <button
                                onClick={() => setRefundModalOrder(order)}
                                className="w-full py-3 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 rounded-2xl font-bold text-xs hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-all flex items-center justify-center gap-2 border border-indigo-100 dark:border-indigo-900/30 shadow-sm cursor-pointer"
                              >
                                <ShieldAlert className="w-3.5 h-3.5" />
                                Request Refund (Excl. Paystack Fee)
                              </button>
                            )}

                            {canRaiseDispute && (
                              <button
                                onClick={() => setDisputeModalOrder(order)}
                                className="w-full py-3 bg-amber-50 dark:bg-amber-900/10 text-amber-600 dark:text-amber-400 rounded-2xl font-bold text-xs hover:bg-amber-100 dark:hover:bg-amber-900/20 transition-all flex items-center justify-center gap-2 border border-amber-200/50 dark:border-amber-900/30 cursor-pointer"
                              >
                                <AlertCircle className="w-3.5 h-3.5" />
                                Raise Escrow Dispute
                              </button>
                            )}

                            {!isOrderPaid && (
                              <div className="p-2.5 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200/60 dark:border-slate-700/50 text-[10px] text-slate-500 dark:text-slate-400 font-medium text-center">
                                🔒 Escrow Refund & Dispute eligibility activates after in-app payment is confirmed.
                              </div>
                            )}
                          </>
                        );
                      })()}

                      {/* Audit Trail Button */}
                      <button
                        onClick={() => setAuditModalOrder(order)}
                        className="w-full py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-300 rounded-2xl font-bold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5 text-slate-500" />
                        View Security Audit Trail
                      </button>

                      {/* Anti-Scam Cancellation Lock & Role Guards */}
                      {((order.status === "pending" || order.status === "Pending Seller Acceptance") && order.status !== "cancelled" && order.status !== "completed") ? (
                        <button
                          onClick={() => setCancelRefundOrder(order)}
                          className="w-full py-3.5 bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 rounded-2xl font-bold text-xs hover:bg-red-100 dark:hover:bg-red-900/40 transition-all flex items-center justify-center gap-2 border border-red-200/50 dark:border-red-900/30 shadow-xs cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Cancel Order
                        </button>
                      ) : (order.status !== "cancelled" && order.status !== "completed" && order.status !== "acquired") ? (
                        <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-200 dark:border-slate-700/50 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                          <div className="flex items-center gap-2">
                            <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="text-[11px] font-bold">Cancellation Locked (In Dispatch)</span>
                          </div>
                          <span className="text-[10px] text-slate-400 font-medium">Use Dispute for Issues</span>
                        </div>
                      ) : null}
                    </div>
                  )}

                  {/* Completed order actions: Refund and Audit Trail buttons */}
                  {order.status === "completed" && (
                    <div className="flex flex-col gap-2 pt-2">
                      {(() => {
                        const isOrderPaid = order.paymentStatus === "paid" || order.paymentMethod === "online";
                        const isWindowActive = getComplaintCountdown(order) !== "expired";
                        const canRequestRefund = isOrderPaid && isWindowActive && (!order.refundStatus || order.refundStatus === "none" || order.refundStatus === "rejected");

                        return (
                          <>
                            {canRequestRefund && (
                              <button
                                onClick={() => setRefundModalOrder(order)}
                                className="w-full py-3 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 rounded-2xl font-bold text-xs hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-all flex items-center justify-center gap-2 border border-indigo-100 dark:border-indigo-900/30 shadow-sm cursor-pointer"
                              >
                                <ShieldAlert className="w-3.5 h-3.5" />
                                Request Refund (Excl. Paystack Fee)
                              </button>
                            )}
                          </>
                        );
                      })()}
                      <button
                        onClick={() => setAuditModalOrder(order)}
                        className="w-full py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-300 rounded-2xl font-bold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5 text-slate-500" />
                        View Security Audit Trail
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        );
      })}
      </div>

      <ReceiptModal
        order={selectedReceiptOrder!}
        isOpen={!!selectedReceiptOrder}
        onClose={() => setSelectedReceiptOrder(null)}
      />

      {/* Branded Escrow Payment Modal (portaled so parent transforms never clip it) */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {orderToPay && (
              <div
                className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/65 backdrop-blur-md"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setOrderToPay(null);
                }}
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: 15 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 15 }}
                  className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-[3rem] p-6 sm:p-8 max-w-md w-full max-h-[92dvh] overflow-y-auto shadow-2xl border border-stone-100 dark:border-slate-800 relative"
                >
                  <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 rounded-full -mr-16 -mt-16 pointer-events-none" />

                  <button
                    onClick={() => setOrderToPay(null)}
                    className="absolute top-5 right-5 p-2 text-stone-400 hover:text-red-500 transition-colors cursor-pointer"
                    aria-label="Close payment modal"
                  >
                    <X className="w-5 h-5" />
                  </button>

                  <div className="space-y-6">
                    <div className="w-16 h-16 bg-emerald-50 dark:bg-emerald-950/20 rounded-2xl flex items-center justify-center text-emerald-600 dark:text-emerald-400 mx-auto">
                      <CreditCard className="w-8 h-8 font-bold" />
                    </div>

                    <div className="text-center space-y-1">
                      <h3 className="text-xl font-black text-slate-900 dark:text-white tracking-tight uppercase leading-none">Paystack Escrow Checkout</h3>
                      <p className="text-[10px] font-bold text-stone-400 dark:text-stone-500 uppercase tracking-widest">Secure Order Settlement Portal</p>
                    </div>

                    <div className="p-5 bg-stone-50 dark:bg-slate-800/50 rounded-[2rem] border border-stone-105 dark:border-slate-800 space-y-3 font-sans">
                      <div className="flex justify-between items-center pb-2.5 border-b border-stone-200 dark:border-slate-800 gap-2">
                        <div className="min-w-0">
                          <h4 className="text-xs font-black text-stone-800 dark:text-white uppercase truncate">{orderToPay.productName}</h4>
                          <p className="text-[9px] text-stone-400 truncate">Seller: {orderToPay.sellerName || "Shopiversity Merchant"}</p>
                        </div>
                        <span className="text-xs font-bold font-mono shrink-0">x{orderToPay.quantity}</span>
                      </div>

                      {(() => {
                        const modalBreakdown = resolveOrderPayableBreakdown(orderToPay, true);
                        return (
                          <>
                            <div className="space-y-1.5 text-xs text-stone-600 dark:text-stone-300">
                              <div className="flex justify-between">
                                <span>Items Subtotal</span>
                                <span className="font-mono">₦{modalBreakdown.itemSubtotal.toLocaleString()}</span>
                              </div>
                              {modalBreakdown.deliveryFee > 0 && (
                                <div className="flex justify-between">
                                  <span>Delivery Fee ({orderToPay.logisticsName || "Courier"})</span>
                                  <span className="font-mono">₦{modalBreakdown.deliveryFee.toLocaleString()}</span>
                                </div>
                              )}
                              <div className="flex justify-between">
                                <span>Paystack Processing Fee</span>
                                <span className="font-mono">₦{modalBreakdown.paystackFee.toLocaleString()}</span>
                              </div>
                              <div className="flex justify-between font-black text-stone-900 dark:text-white pt-1.5 border-t border-stone-200 dark:border-slate-700 text-sm">
                                <span>Total Amount Due</span>
                                <span className="font-mono">₦{modalBreakdown.totalPayable.toLocaleString()}</span>
                              </div>
                            </div>
                          </>
                        );
                      })()}
                    </div>

                    <div className="p-4 bg-purple-50/50 dark:bg-purple-950/10 rounded-2xl border border-purple-100/50 dark:border-purple-900/20 space-y-2 leading-relaxed">
                      <p className="text-[10px] text-purple-900 dark:text-purple-400 font-medium">
                        <span className="font-black uppercase mr-1">[Term 7.1]</span> Payment must be transacted securely inside the SHOPIVERSITY app to preserve your Active Buyer Protection.
                      </p>
                      <p className="text-[10px] text-purple-900 dark:text-purple-400 font-medium">
                        <span className="font-black uppercase mr-1">[Term 1.1]</span> Escrow holds this payment safely. The vendor is disbursed only after fulfillment validation.
                      </p>
                    </div>

                    <div className="flex flex-col gap-3 pt-2">
                      <button
                        onClick={() => triggerOrderPayment(orderToPay)}
                        disabled={isVerifyingPayment}
                        className="w-full h-14 bg-[#ff6b00] hover:bg-[#e55f00] active:scale-[0.99] text-white rounded-2xl font-black text-xs uppercase tracking-[0.18em] transition-all flex items-center justify-center gap-2 shadow-xl cursor-pointer disabled:opacity-50"
                      >
                        {isVerifyingPayment ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Connecting Paystack Gateway...
                          </>
                        ) : (
                          <>
                            <CreditCard className="w-4 h-4" />
                            {`Pay ₦${resolveOrderPayableBreakdown(orderToPay, true).totalPayable.toLocaleString()} via Paystack`}
                          </>
                        )}
                      </button>
                      <p className="text-[10px] text-center text-slate-500 dark:text-slate-400 font-medium">
                        Protected by Paystack 256-bit encryption &amp; SHOPIVERSITY Escrow.
                      </p>
                    </div>

                    <div className="text-center pb-1">
                      <p className="text-[9px] text-stone-400 uppercase tracking-widest font-bold">
                        🛡️ Verified SHOPIVERSITY Escrow Protection
                      </p>
                    </div>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Delivery Receipt & Escrow Release Confirmation Modal */}
      <AnimatePresence>
        {showIdVerification && verifyingOrder && (
          <div 
            className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setShowIdVerification(false);
                setVerifyingOrder(null);
                setProductIdInput("");
                setVerificationError(null);
              }
            }}
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-6 sm:p-8 max-w-md w-full shadow-2xl border border-slate-100 dark:border-slate-800 relative"
            >
              <button 
                id="btn-close-verify-modal"
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setShowIdVerification(false);
                  setVerifyingOrder(null);
                  setProductIdInput("");
                  setVerificationError(null);
                }}
                className="absolute top-6 right-6 w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 transition-all border border-slate-200 dark:border-slate-700/50 cursor-pointer z-30"
                title="Cancel & close"
                aria-label="Cancel & close"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="w-14 h-14 bg-emerald-50 dark:bg-emerald-900/20 rounded-2xl flex items-center justify-center text-emerald-600 dark:text-emerald-400 mb-5">
                <CheckCircle className="w-7 h-7" />
              </div>

              <h3 className="text-xl font-black tracking-tight text-slate-900 dark:text-white mb-1.5">
                Confirm Package Delivery
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4 font-medium leading-relaxed">
                Have you inspected your package and verified that all items have been safely received?
              </p>

              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-800 text-xs mb-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Item:</span>
                  <span className="font-bold text-slate-900 dark:text-white truncate max-w-[200px]">{verifyingOrder.productName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Quantity:</span>
                  <span className="font-bold text-slate-900 dark:text-white">{verifyingOrder.quantity}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Total:</span>
                  <span className="font-black text-emerald-600 dark:text-emerald-400">₦{verifyingOrder.totalPrice.toLocaleString()}</span>
                </div>
                {verifyingOrder.sellerName && (
                  <div className="flex items-center justify-between border-t border-slate-200/60 dark:border-slate-700/60 pt-2 mt-1">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">Merchant:</span>
                    <span className="font-bold text-indigo-600 dark:text-indigo-400">{verifyingOrder.sellerName}</span>
                  </div>
                )}
                {verifyingOrder.logisticsName && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">Courier:</span>
                    <span className="font-bold text-purple-600 dark:text-purple-400">{verifyingOrder.logisticsName}</span>
                  </div>
                )}
              </div>

              <div className="p-3 bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50 rounded-xl mb-4 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <p className="text-[11px] text-emerald-800 dark:text-emerald-300 font-medium leading-relaxed">
                  {verifyingOrder.isOneDollar
                    ? (verifyingOrder.escrowSelected === false
                        ? "Confirming delivery marks this One Dollar order as complete."
                        : "Confirming delivery finalizes your One Dollar order and releases escrow payment to the merchant.")
                    : "Confirming delivery finalizes your order and releases escrow payment to the merchant and courier."}
                </p>
              </div>

              {verificationError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-xl text-red-600 dark:text-red-400 text-xs font-semibold flex items-center gap-2 mb-4">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{verificationError}</span>
                </div>
              )}

              <div className="flex gap-3">
                <button
                  id="btn-cancel-delivery-confirm"
                  type="button"
                  onClick={() => {
                    setShowIdVerification(false);
                    setVerifyingOrder(null);
                    setProductIdInput("");
                    setVerificationError(null);
                  }}
                  className="flex-1 h-12 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl font-bold text-xs transition-all border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Inspect First
                </button>
                <button
                  id="btn-confirm-delivery-receipt"
                  type="button"
                  onClick={handleConfirmDeliveryReceipt}
                  disabled={confirmingDelivery}
                  className="flex-1 h-12 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/20 active:scale-[0.98] border-none outline-none cursor-pointer"
                >
                  {confirmingDelivery ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle className="w-4 h-4" />
                  )}
                  Confirm Delivery
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Automatic Rating & Review Popup Modal on Order Completion */}
      <AnimatePresence>
        {reviewingOrderId && (() => {
          const reviewingOrder = orders.find(o => o.id === reviewingOrderId);
          if (!reviewingOrder) return null;

          return (
            <div className="fixed inset-0 z-[500] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                className="bg-white dark:bg-zinc-900 rounded-3xl p-6 sm:p-7 max-w-md w-full border border-slate-200 dark:border-zinc-800 shadow-2xl space-y-4 text-center relative"
              >
                <button
                  onClick={() => setReviewingOrderId(null)}
                  className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-full hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors border-none cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>

                <div className="w-14 h-14 bg-amber-50 dark:bg-amber-950/40 text-amber-500 rounded-2xl flex items-center justify-center mx-auto shadow-sm">
                  <Star className="w-7 h-7 fill-amber-400 text-amber-500" />
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400 px-3 py-1 bg-amber-50 dark:bg-amber-950/40 rounded-full inline-block">
                    Order Completed • Review Seller
                  </span>
                  <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                    Rate Your Experience
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 font-medium">
                    How was your order of <strong className="text-slate-800 dark:text-zinc-200">{reviewingOrder.productName}</strong>?
                  </p>
                </div>

                {/* Star Rating Selectors */}
                <div className="flex items-center justify-center gap-2 py-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={`modal-rating-star-${star}`}
                      type="button"
                      onClick={() => setReviewRating(star)}
                      className="p-1 transition-transform hover:scale-125 cursor-pointer bg-transparent border-none"
                    >
                      <Star
                        className={cn(
                          "w-7 h-7 transition-colors",
                          star <= reviewRating
                            ? "text-amber-400 fill-amber-400"
                            : "text-slate-200 dark:text-zinc-700"
                        )}
                      />
                    </button>
                  ))}
                </div>
                <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                  {reviewRating === 5 && "⭐ Excellent - Perfect transaction!"}
                  {reviewRating === 4 && "⭐ Great - Very satisfied"}
                  {reviewRating === 3 && "⭐ Good - Met expectations"}
                  {reviewRating === 2 && "⭐ Fair - Could be improved"}
                  {reviewRating === 1 && "⭐ Poor - Disappointed"}
                </div>

                <textarea
                  rows={3}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Share a few words about product quality, vendor speed, or packaging..."
                  className="w-full p-3 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none resize-none focus:border-orange-500 font-sans"
                />

                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setReviewingOrderId(null)}
                    className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 font-bold text-xs rounded-xl cursor-pointer border-none"
                  >
                    Skip For Now
                  </button>
                  <button
                    type="button"
                    disabled={submittingReview}
                    onClick={() => submitReview(reviewingOrder)}
                    className="flex-1 py-2.5 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer border-none flex items-center justify-center gap-1.5"
                  >
                    {submittingReview ? <Loader2 className="w-4 h-4 animate-spin" /> : "Submit Rating"}
                  </button>
                </div>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>

      <ReviewSuccessModal
        isOpen={isReviewSuccessOpen}
        onClose={() => setIsReviewSuccessOpen(false)}
        rating={submittedReviewInfo?.rating || 5}
        productName={submittedReviewInfo?.productName}
        comment={submittedReviewInfo?.comment || ""}
      />

      {refundModalOrder && (
        <RefundRequestModal
          order={refundModalOrder}
          isOpen={!!refundModalOrder}
          onClose={() => setRefundModalOrder(null)}
          onSuccess={() => setRefundModalOrder(null)}
        />
      )}

      {cancelRefundOrder && (
        <CancelRefundModal
          order={cancelRefundOrder}
          isOpen={!!cancelRefundOrder}
          onClose={() => setCancelRefundOrder(null)}
          onSuccess={() => setCancelRefundOrder(null)}
          currentUser={currentUser}
        />
      )}

      {disputeModalOrder && (
        <OrderDisputeModal
          order={disputeModalOrder}
          isOpen={!!disputeModalOrder}
          onClose={() => setDisputeModalOrder(null)}
          onSuccess={() => setDisputeModalOrder(null)}
        />
      )}

      {auditModalOrder && (
        <OrderAuditTrailModal
          order={auditModalOrder}
          isOpen={!!auditModalOrder}
          onClose={() => setAuditModalOrder(null)}
        />
      )}
    </div>
  );
}
