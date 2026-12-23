import React from "react";
import { resolveSafeImageSrc, handleSafeImageError } from "../lib/imageFallback";
import { CartItem, OneDollarListing, Order, Product, UserProfile } from "../types";
import { 
  ArrowLeft, 
  ShoppingBag, 
  Trash2, 
  Plus, 
  Minus, 
  CheckCircle, 
  Truck, 
  CreditCard, 
  Wallet, 
  ChevronRight, 
  Loader2, 
  Building, 
  ShieldCheck, 
  Clock, 
  Sparkles,
  Store,
  Check,
  AlertCircle,
  MapPin,
  Phone
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { auth, db } from "../firebase";
import { collection, addDoc, doc, updateDoc, getDoc, query, where, getDocs, setDoc, onSnapshot, limit } from "firebase/firestore";
import {
  cn,
  generateSixDigitPin,
  sanitizeContactPhone,
  resolveUserPhone,
  resolveUserDeliveryAddress,
  formatProductPickupAddress,
  formatSellerDeliverySchedule
} from "../lib/utils";
import { handleFirestoreError, OperationType } from "../lib/firebase-errors";
import { usePaystackPayment } from "../hooks/usePaystackPayment";
import { getPaystackPublicKey, getSyncPaystackPublicKey } from "../utils/paystackConfig";
import {
  notifyOrderPlaced,
  triggerTemplatedEmail,
  syncUnpaidOrdersForReminders,
  trackAbandonedProductEvent,
  notifyProductLifecycleChange
} from "../utils/orderEmailNotifications";
import { clampOneDollarUsd, formatUsd } from "../lib/oneDollarRate";
import {
  formatCartReservationRemaining,
  pruneExpiredCartItems,
  resolveAvailableStockForCartItem,
} from "../lib/cartStock";
import { trackUserInteraction } from "../utils/interactionTracker";
import {
  calculatePaystackFee,
  calculateDeliveryCommission,
  resolveOrderPayableBreakdown
} from "../../shared/pricingFees";

interface CartPageProps {
  cart: CartItem[];
  onUpdateQuantity: (productId: string, delta: number, menuItemId?: string, ticketTierId?: string, isOneDollar?: boolean) => void;
  onRemove: (productId: string, menuItemId?: string, ticketTierId?: string, isOneDollar?: boolean) => void;
  onClear: () => void;
  currentUser: UserProfile | null;
  setActiveTab: (tab: string) => void;
  onBack?: () => void;
  products?: Product[];
  oneDollarListings?: OneDollarListing[];
}

export default function CartPage({ 
  cart, 
  onUpdateQuantity, 
  onRemove, 
  onClear, 
  currentUser, 
  setActiveTab,
  onBack,
  products,
  oneDollarListings
}: CartPageProps) {
  const [loading, setLoading] = React.useState(false);
  const [success, setSuccess] = React.useState(false);
  const [deliveryType, setDeliveryType] = React.useState<"delivery" | "pickup">("pickup");
  const [paymentMethod, setPaymentMethod] = React.useState<"online" | "pod" | "physical">("online");
  const [checkoutError, setCheckoutError] = React.useState<string | null>(null);
  const [selectedItemKeys, setSelectedItemKeys] = React.useState<string[]>([]);
  const [buyerPhoneInput, setBuyerPhoneInput] = React.useState<string>(() => resolveUserPhone(currentUser));
  const [deliveryAddressInput, setDeliveryAddressInput] = React.useState<string>(() => resolveUserDeliveryAddress(currentUser));
  const [saveContactToProfile, setSaveContactToProfile] = React.useState<boolean>(true);
  const isCreating = React.useRef(false);

  React.useEffect(() => {
    const profilePhone = resolveUserPhone(currentUser);
    const profileAddr = resolveUserDeliveryAddress(currentUser);
    if (profilePhone) {
      setBuyerPhoneInput((prev) => (prev.trim() ? prev : profilePhone));
    }
    if (profileAddr) {
      setDeliveryAddressInput((prev) => (prev.trim() ? prev : profileAddr));
    }
  }, [currentUser]);

  const [reservationNow, setReservationNow] = React.useState<number>(() => Date.now());
  React.useEffect(() => {
    const timer = setInterval(() => setReservationNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const activeCart = React.useMemo<CartItem[]>(
    () => pruneExpiredCartItems(cart, reservationNow),
    [cart, reservationNow]
  );

  const getItemKey = (item: CartItem) => `${item.isOneDollar ? '1usd-' : ''}${item.productId}-${item.menuItemId || 'main'}-${item.ticketTierId || 'none'}`;

  // Initialize all items as selected on cart load and reset success message on new additions
  React.useEffect(() => {
    setSelectedItemKeys(activeCart.map(getItemKey));
    if (activeCart.length > 0) {
      setSuccess(false);
      setCheckoutError(null);
    }
  }, [activeCart.length]);

  const toggleSelection = (key: string) => {
    setSelectedItemKeys(prev => 
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    );
  };

  const selectAll = () => {
    if (selectedItemKeys.length === activeCart.length) {
      setSelectedItemKeys([]);
    } else {
      setSelectedItemKeys(activeCart.map(getItemKey));
    }
  };

  const selectedItems = activeCart.filter(item => 
    selectedItemKeys.includes(getItemKey(item))
  );

  const hasEvent = selectedItems.some(item => item.ticketTierId);
  const hasService = selectedItems.some(item => item.type === "service");
  const hasOneDollarItems = selectedItems.some(item => item.isOneDollar);
  const hasRegularMarketplaceItems = selectedItems.some(item => !item.isOneDollar);
  const hasMixedCartItems = hasOneDollarItems && hasRegularMarketplaceItems;
  const allOneDollarItems = selectedItems.length > 0 && selectedItems.every(item => item.isOneDollar);
  
  React.useEffect(() => {
    if (hasEvent) {
      setDeliveryType("pickup");
    }
  }, [hasEvent]);

  React.useEffect(() => {
    if (hasOneDollarItems && paymentMethod !== "online") {
      setPaymentMethod("online");
    }
  }, [hasOneDollarItems, paymentMethod]);

  React.useEffect(() => {
    if (hasService) {
      const firstService = selectedItems.find(item => item.type === "service");
      if (firstService) {
        const canHome = firstService.deliveryOptions?.delivery ?? false;
        const canPhysical = firstService.deliveryOptions?.pickup ?? true;
        
        if (canHome && !canPhysical) {
          setDeliveryType("delivery");
        } else if (!canHome && canPhysical) {
          setDeliveryType("pickup");
        }
      }
      if (!hasOneDollarItems && paymentMethod === "pod") {
        setPaymentMethod("physical");
      }
    } else {
      if (paymentMethod === "physical") {
        setPaymentMethod(hasOneDollarItems ? "online" : "pod");
      }
    }
  }, [hasService, hasOneDollarItems, selectedItems, paymentMethod]);

  const subtotal = selectedItems.reduce((acc, item) => acc + item.price * item.quantity, 0);
  const isDeferredOnlineDelivery =
    !hasOneDollarItems && !hasEvent && deliveryType === "delivery" && paymentMethod === "online";
  const isImmediatePaystack =
    hasOneDollarItems || (paymentMethod === "online" && !isDeferredOnlineDelivery);
  const paystackFeeEstimate = isImmediatePaystack && subtotal > 0 ? calculatePaystackFee(subtotal) : 0;
  const total = subtotal + paystackFeeEstimate;

  // Live listener for buyer's pending online orders awaiting delivery selection or ready for combined cart Paystack checkout
  const [pendingOnlineOrders, setPendingOnlineOrders] = React.useState<Order[]>([]);
  const [payingOrderId, setPayingOrderId] = React.useState<string | null>(null);
  const [orderPaymentNotice, setOrderPaymentNotice] = React.useState<string | null>(null);
  const [placedDeferredSuccess, setPlacedDeferredSuccess] = React.useState(false);

  React.useEffect(() => {
    const uid = currentUser?.uid || auth.currentUser?.uid;
    if (!uid) {
      setPendingOnlineOrders([]);
      return;
    }
    const q = query(
      collection(db, "orders"),
      where("buyerId", "==", uid),
      where("paymentStatus", "==", "pending"),
      limit(25)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...d.data(), id: d.id } as Order))
          .filter(
            (o) =>
              o.paymentMethod === "online" &&
              o.status !== "cancelled" &&
              !o.isOneDollar
          )
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setPendingOnlineOrders(list);
      },
      (err) => {
        console.warn("Pending online orders subscription skipped:", err);
      }
    );
    return () => unsub();
  }, [currentUser?.uid]);

  const config = {
    reference: (new Date()).getTime().toString(),
    email: currentUser?.email || auth.currentUser?.email || "",
    amount: Math.round(total * 100), // Paystack amount in kobo
    publicKey: getSyncPaystackPublicKey(),
    metadata: {
      custom_fields: []
    }
  };

  const initializePayment = usePaystackPayment(config);
  const initializePendingOrderPayment = usePaystackPayment({
    reference: `PENDING_${Date.now()}`,
    email: currentUser?.email || auth.currentUser?.email || "",
    amount: 0,
    publicKey: getSyncPaystackPublicKey(),
  });

  const handlePayPendingOrderCombined = async (order: Order) => {
    setCheckoutError(null);
    setOrderPaymentNotice(null);
    const isRegularOnlineDelivery =
      String(order.deliveryType || "delivery").toLowerCase() === "delivery" &&
      !order.isOneDollar &&
      !order.ticketTierId;
    const isCourierAccepted =
      order.logisticsOfferStatus === "accepted" || order.kwikTrackingUrl === "outsourced";
    if (isRegularOnlineDelivery && !isCourierAccepted) {
      setCheckoutError(
        order.logisticsId || order.logisticsName
          ? `Online payment unlocks as soon as ${order.logisticsName || "the delivery company"} accepts your dispatch request.`
          : "Online payment unlocks after the seller selects a delivery company and the courier accepts."
      );
      return;
    }
    const breakdown = resolveOrderPayableBreakdown(order, true);
    if (breakdown.totalPayable <= 0) {
      setCheckoutError("Invalid order amount for Paystack payment.");
      return;
    }
    const activeKey = await getPaystackPublicKey();
    if (!activeKey) {
      setCheckoutError(
        "Paystack Public Key is not configured. Please add VITE_PAYSTACK_PUBLIC_KEY in environment settings."
      );
      return;
    }

    setPayingOrderId(order.id);
    const ref = `CART_ORD_${order.id}_${Date.now()}`;
    initializePendingOrderPayment({
      publicKey: activeKey,
      amount: Math.round(breakdown.totalPayable * 100),
      email: currentUser?.email || auth.currentUser?.email || order.buyerEmail || "buyer@shopiversity.edu",
      reference: ref,
      metadata: {
        orderId: order.id,
        productId: order.productId,
        buyerId: auth.currentUser?.uid || currentUser?.uid,
        sellerId: order.sellerId,
        deliveryFee: breakdown.deliveryFee,
        paystackFee: breakdown.paystackFee,
      },
      onSuccess: async (response: any) => {
        try {
          const verifyRes = await fetch(`/api/paystack/verify/${response.reference}`);
          const verifyData = await verifyRes.json();
          if (!verifyData.success && verifyData.status !== "success") {
            if (!verifyData.error || !verifyData.error.includes("secret key not configured")) {
              throw new Error(verifyData.message || verifyData.error || "Payment verification failed on Paystack");
            }
          }

          const nowIso = new Date().toISOString();
          const { deliveryCommissionRate, deliveryCommissionAmount, courierNetEarnings } =
            calculateDeliveryCommission(breakdown.deliveryFee);

          const nextStatus =
            order.deliveryType === "pickup"
              ? (order.status === "accepted" ? "accepted" : "Pending Seller Acceptance")
              : order.logisticsOfferStatus === "accepted"
                ? "logistics_booked"
                : order.logisticsId || order.logisticsName
                  ? "logistics_pending"
                  : "accepted";

          await updateDoc(doc(db, "orders", order.id), {
            paymentStatus: "paid",
            paymentReference: response.reference,
            awaitingLogisticsBeforePayment: false,
            itemSubtotal: breakdown.itemSubtotal,
            deliveryFee: breakdown.deliveryFee,
            deliveryPrice: breakdown.deliveryFee,
            paystackFee: breakdown.paystackFee,
            totalPrice: breakdown.totalPayable,
            deliveryCommissionRate,
            deliveryCommissionAmount,
            courierNetEarnings,
            escrowStatus: "held",
            payoutStatus: "escrow",
            status: nextStatus,
            paymentVerifiedAt: nowIso,
            updatedAt: nowIso,
            paymentReceipt: {
              ...(order.paymentReceipt || {}),
              receiptNumber: order.paymentReceipt?.receiptNumber || `PSK-${Date.now().toString().slice(-6)}`,
              orderId: order.id,
              transactionId: response.reference,
              paymentReference: response.reference,
              paymentMethod: "online",
              provider: "paystack",
              amountPaid: breakdown.totalPayable,
              currency: "NGN",
              platformFee: breakdown.paystackFee,
              buyerName: order.buyerName || currentUser?.displayName || "Buyer",
              productName: order.productName,
              quantity: order.quantity || 1,
              deliveryType: order.deliveryType || "delivery",
              logisticsPartner: order.logisticsName,
              verificationTimestamp: nowIso,
              escrowStatus: "held",
              status: "verified",
              verifiedStatus: "secured",
            },
          });

          const paidOrderPayload = {
            ...order,
            paymentStatus: "paid",
            paymentReference: response.reference,
            awaitingLogisticsBeforePayment: false,
            itemSubtotal: breakdown.itemSubtotal,
            deliveryFee: breakdown.deliveryFee,
            deliveryPrice: breakdown.deliveryFee,
            paystackFee: breakdown.paystackFee,
            totalPrice: breakdown.totalPayable,
            deliveryCommissionRate,
            deliveryCommissionAmount,
            courierNetEarnings,
            escrowStatus: "held",
            payoutStatus: "escrow",
            status: nextStatus,
            paymentVerifiedAt: nowIso,
            updatedAt: nowIso,
            buyerEmail: currentUser?.email || auth.currentUser?.email || order.buyerEmail || "",
          };

          void notifyOrderPlaced({
            orderId: order.id,
            order: paidOrderPayload,
            buyerEmail: paidOrderPayload.buyerEmail,
            sellerEmail: order.sellerEmail,
            logisticsPartner:
              order.logisticsId && order.logisticsId !== "outsourced"
                ? {
                    id: order.logisticsId,
                    name: order.logisticsName,
                    email: order.logisticsEmail,
                    deliveryPrice: breakdown.deliveryFee,
                  }
                : null,
          });

          void syncUnpaidOrdersForReminders([{ ...order, paymentStatus: "paid", status: nextStatus }]);
          setOrderPaymentNotice(
            `Combined payment of ₦${breakdown.totalPayable.toLocaleString()} (Items + ₦${breakdown.deliveryFee.toLocaleString()} delivery + ₦${breakdown.paystackFee.toLocaleString()} Paystack fee) confirmed and held in Escrow!`
          );
        } catch (err: any) {
          console.error("Pending order combined payment verification error:", err);
          setCheckoutError(err?.message || "Failed to confirm payment for this order.");
        } finally {
          setPayingOrderId(null);
        }
      },
      onClose: () => {
        setPayingOrderId(null);
      },
    });
  };

  const createOrders = async (
    isPaid: boolean,
    validatedOneDollar?: {
      oneDollarUnitNgn: number;
      exchangeRateUsdToNgn: number;
      exchangeRateSource: string;
      exchangeRateUpdatedAt: string;
      paymentReference?: string;
    },
    paymentReference?: string,
    options?: {
      initialOrderStatus?: string;
      skipSuccessScreen?: boolean;
      forceEscrowSelected?: boolean;
      paymentProvider?: "paystack";
      awaitingLogisticsBeforePayment?: boolean;
    }
  ): Promise<Array<{ orderId: string; uniqueOrderId: string; totalPrice: number; sellerId: string; productName: string; commissionRate: number }>> => {
    if (selectedItems.length === 0 || isCreating.current) return [];
    isCreating.current = true;
    setLoading(true);

    const createdRecords: Array<{ orderId: string; uniqueOrderId: string; totalPrice: number; sellerId: string; productName: string; commissionRate: number }> = [];

    try {
      const uniqueSelectedItems: CartItem[] = Array.from(
        new Map<string, CartItem>(selectedItems.map(item => [getItemKey(item), item])).values()
      );

      // Group selected items by seller
      const sellerGrouped = uniqueSelectedItems.reduce((acc, item) => {
        if (!acc[item.sellerId]) acc[item.sellerId] = [];
        acc[item.sellerId].push(item);
        return acc;
      }, {} as Record<string, CartItem[]>);

      // Pre-generate unique order ID for each seller group
      const sellerOrderIdMap: Record<string, string> = {};
      const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
      Object.keys(sellerGrouped).forEach(sellerId => {
        let randOrd = "";
        for (let i = 0; i < 6; i++) {
          randOrd += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        sellerOrderIdMap[sellerId] = `ORD-${randOrd}`;
      });

      // Create an order for each unique selected item
      const orderPromises = uniqueSelectedItems.map(async (item) => {
        const isOneDollarItem = Boolean(item.isOneDollar);
        const itemUsd = isOneDollarItem ? clampOneDollarUsd(item.usdPrice) : undefined;
        const unitPriceNgn = isOneDollarItem && validatedOneDollar?.exchangeRateUsdToNgn
          ? (itemUsd === 1 && validatedOneDollar?.oneDollarUnitNgn
              ? validatedOneDollar.oneDollarUnitNgn
              : Math.max(1, Math.round((itemUsd || 1) * validatedOneDollar.exchangeRateUsdToNgn)))
          : item.price;
        const itemTotal = unitPriceNgn * item.quantity;
        const commissionRate = item.type === "service" ? 0.06 : 0.05;
        const itemPlatformCommission = isOneDollarItem
          ? Math.round(itemTotal * commissionRate)
          : itemTotal * commissionRate;
        const itemSellerEarnings = itemTotal - itemPlatformCommission;
        const isItemDeferredOnline =
          Boolean(options?.awaitingLogisticsBeforePayment) &&
          !isOneDollarItem &&
          !item.ticketTierId &&
          deliveryType === "delivery";
        const itemPaystackFee = isPaid ? calculatePaystackFee(itemTotal) : 0;
        const itemTotalPayable = itemTotal + itemPaystackFee;

        // Fetch seller profile details
        let dbSellerName = "Merchant";
        let dbSellerPhone = "";
        let dbSellerAddress = "";
        let dbSellerEmail = "";
        let sellerData: Record<string, any> = {};
        try {
          const sellerSnap = await getDoc(doc(db, "users", item.sellerId));
          if (sellerSnap.exists()) {
            sellerData = sellerSnap.data();
            dbSellerName = String(sellerData.displayName || "Merchant").trim() || "Merchant";
            dbSellerPhone = String(sellerData.phoneNumber || sellerData.phone || "").trim().slice(0, 60);
            dbSellerAddress = String(sellerData.deliveryAddress || sellerData.location || sellerData.campus || "").trim().slice(0, 1000);
            dbSellerEmail = String(sellerData.email || sellerData.contactEmail || sellerData.businessEmail || sellerData.ownerEmail || "").trim().slice(0, 320);
          }
        } catch (err) {
          console.error("Error fetching seller profile details:", err);
        }

        const productRef = doc(db, "products", item.productId);
        const productSnap = await getDoc(productRef);
        const prodData: Record<string, any> | undefined = productSnap.exists() ? productSnap.data() : undefined;

        const formattedPickupAddress =
          String(formatProductPickupAddress(prodData || {}, sellerData) || dbSellerAddress || "").trim().slice(0, 1000);

        const resolvedBuyerPhone = String(sanitizeContactPhone(buyerPhoneInput) || resolveUserPhone(currentUser) || "N/A").trim().slice(0, 60);
        const resolvedDeliveryAddress = String(deliveryAddressInput.trim() || resolveUserDeliveryAddress(currentUser) || "").trim().slice(0, 1000);

        let randPrd = "";
        for (let i = 0; i < 6; i++) {
          randPrd += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        const uniqueOrderId = sellerOrderIdMap[item.sellerId];
        const uniqueProductId = `PRD-${randPrd}`;
        const sellerHandoverPin = generateSixDigitPin();

        const resolvedRate = validatedOneDollar?.exchangeRateUsdToNgn || item.exchangeRateUsdToNgn;
        const resolvedRateSource = validatedOneDollar?.exchangeRateSource || item.exchangeRateSource;
        const resolvedRateUpdated = validatedOneDollar?.exchangeRateUpdatedAt || item.exchangeRateUpdatedAt;

        const resolvedEscrowSelected = options?.forceEscrowSelected ?? true;
        const orderData: any = {
          uniqueOrderId,
          uniqueProductId,
          sellerHandoverPin,
          sellerHandoverOtp: sellerHandoverPin,
          buyerId: auth.currentUser!.uid,
          buyerName: currentUser?.displayName || "Anonymous",
          buyerEmail: currentUser?.email || auth.currentUser?.email || "",
          buyerPhone: resolvedBuyerPhone,
          sellerId: item.sellerId,
          sellerName: dbSellerName,
          sellerEmail: dbSellerEmail,
          sellerPhone: dbSellerPhone,
          sellerAddress: formattedPickupAddress || dbSellerAddress,
          ...(formattedPickupAddress ? { pickupAddress: formattedPickupAddress } : {}),
          ...(prodData?.pickupSchool ? { pickupSchool: prodData.pickupSchool } : {}),
          ...(prodData?.pickupState ? { pickupState: prodData.pickupState } : {}),
          ...(prodData?.pickupLga ? { pickupLga: prodData.pickupLga } : {}),
          ...(prodData?.schoolAddress ? { schoolAddress: prodData.schoolAddress } : {}),
          ...(prodData?.schoolLocation ? { schoolLocation: prodData.schoolLocation } : {}),
          ...(prodData?.businessAddress ? { businessAddress: prodData.businessAddress } : {}),
          productId: item.productId,
          productName: item.name,
          productImageUrl: item.imageUrl || "",
          quantity: item.quantity,
          itemSubtotal: itemTotal,
          paystackFee: itemPaystackFee,
          totalPrice: itemTotalPayable,
          deliveryFee: 0,
          deliveryPrice: 0,
          deliveryCommissionRate: 0.025,
          deliveryCommissionAmount: 0,
          courierNetEarnings: 0,
          logisticsOfferStatus: "not_booked",
          awaitingLogisticsBeforePayment: isItemDeferredOnline,
          commissionAmount: itemPlatformCommission,
          sellerEarnings: itemSellerEarnings,
          deliveryType,
          paymentMethod: item.ticketTierId || isOneDollarItem ? "online" : paymentMethod,
          paymentStatus: isPaid ? "paid" : "pending",
          ...(paymentReference ? { paymentReference } : {}),
          status:
            options?.initialOrderStatus ||
            (item.ticketTierId ? "acquired" : (item.type === "service" ? "accepted" : "Pending Seller Acceptance")),
          createdAt: new Date().toISOString(),
          deliveryAddress: resolvedDeliveryAddress,
          type: item.type || "good",
          ...(isOneDollarItem ? {
            isOneDollar: true,
            ...(item.oneDollarListingId ? { oneDollarListingId: item.oneDollarListingId } : {}),
            usdPrice: itemUsd || 1,
            ...(resolvedRate ? { exchangeRateUsdToNgn: resolvedRate } : {}),
            ...(resolvedRateSource ? { exchangeRateSource: resolvedRateSource } : {}),
            ...(resolvedRateUpdated ? { exchangeRateUpdatedAt: resolvedRateUpdated } : {}),
            escrowSelected: resolvedEscrowSelected,
            ...(isPaid ? {
              escrowStatus: resolvedEscrowSelected ? "held" : "not_applicable",
              payoutStatus: resolvedEscrowSelected ? "escrow" : "released"
            } : {}),
            deliveryHandledBy: "vendor"
          } : {
            ...(isPaid ? { escrowStatus: "held", payoutStatus: "escrow" } : {})
          }),
          ...(item.ticketTierId ? { ticketTierId: item.ticketTierId } : {}),
          ...(item.ticketTierName ? { ticketTierName: item.ticketTierName } : {}),
          ...(item.menuItemId ? { menuItemId: item.menuItemId } : {}),
          ...(item.menuItemName ? { menuItemName: item.menuItemName } : {}),
          ...(item.measureType ? { measureType: item.measureType } : {}),
          ...(item.measureAmount ? { measureAmount: item.measureAmount } : {}),
          ...(item.cheapDataHubPlanId ? { cheapDataHubPlanId: item.cheapDataHubPlanId } : {}),
          ...(item.cheapDataHubNetworkCode ? { cheapDataHubNetworkCode: item.cheapDataHubNetworkCode } : {}),
          ...(item.formResponses ? { formResponses: item.formResponses } : {})
        };

        const sellerSchedule = formatSellerDeliverySchedule(
          {
            deliveryTime: prodData?.deliveryTime || 1,
            deliveryTimeUnit: prodData?.deliveryTimeUnit || "days",
            createdAt: orderData.createdAt,
          },
          "Within 1 Day (Set by Seller)"
        );

        if (prodData) {
          (orderData as any).deliveryTime = prodData.deliveryTime || 1;
          (orderData as any).deliveryTimeUnit = prodData.deliveryTimeUnit || "days";
          (orderData as any).logisticsEstimatedDeliveryTimeline = sellerSchedule;
          (orderData as any).logisticsTimeline = sellerSchedule;
          if (prodData.location) {
            (orderData as any).location = prodData.location;
          }
        }

        // 1. Create order document
        let orderId = "";
        try {
          const orderRef = await addDoc(collection(db, "orders"), orderData);
          orderId = orderRef.id;
          createdRecords.push({
            orderId,
            uniqueOrderId,
            totalPrice: itemTotal,
            sellerId: item.sellerId,
            productName: item.name,
            commissionRate
          });
          void trackUserInteraction({
            action: "order_placed",
            productId: item.productId,
            productName: item.name,
            productPrice: Number(orderData.itemSubtotal || itemTotal || 0),
            productImageUrl: item.imageUrl,
            category: prodData?.category,
            sellerId: item.sellerId,
            sellerName: orderData.sellerName,
            quantity: Number(item.quantity || 1),
            amountPaid: Number(itemTotal || 0),
            orderId,
            isOneDollar: Boolean(isOneDollarItem),
            notes: `Checkout (${orderData.paymentMethod || "online"} · ${orderData.deliveryType || "delivery"})`,
            user: currentUser || { uid: auth.currentUser?.uid }
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, "orders");
        }
        try {
          await addDoc(collection(db, "analytics"), {
            productId: item.productId,
            sellerId: item.sellerId,
            type: "purchase",
            timestamp: new Date().toISOString()
          });
        } catch (analyticsErr) {
          console.warn("Purchase analytics write skipped:", analyticsErr);
        }

        // 2. Decrement stock (One Dollar promo stock tracked on oneDollarListings; regular catalog stock on products)
        let newStock = 0;
        if (isOneDollarItem && item.oneDollarListingId) {
          const listingRef = doc(db, "oneDollarListings", item.oneDollarListingId);
          const listingSnap = await getDoc(listingRef);
          const currentPromoStock = listingSnap.exists() ? Number(listingSnap.data().stock || 0) : item.quantity;
          if (listingSnap.exists() && currentPromoStock < item.quantity) {
            throw new Error(`Insufficient One Dollar stock for ${item.name}`);
          }
          newStock = Math.max(0, currentPromoStock - item.quantity);
          try {
            await updateDoc(listingRef, {
              stock: newStock,
              updatedAt: new Date().toISOString()
            });
          } catch (error) {
            console.warn("Unable to decrement One Dollar listing stock:", error);
          }
        } else {
          const rawStock = productSnap.exists() ? productSnap.data().stock : undefined;
          const currentStock = (rawStock !== undefined && rawStock !== null) ? Number(rawStock) : item.quantity;
          newStock = Math.max(0, currentStock - item.quantity);

          if (rawStock !== undefined && rawStock !== null && currentStock < item.quantity) {
            throw new Error(`Insufficient stock for ${item.name}`);
          }

          try {
            const updatePayload: any = {
              stock: newStock
            };
            if (newStock <= 0) {
              updatePayload.status = "inactive";
              updatePayload.outOfStockAt = new Date().toISOString();
            }
            await updateDoc(productRef, updatePayload);
          } catch (error) {
            handleFirestoreError(error, OperationType.UPDATE, `products/${item.productId}`);
          }
        }

        // 3. Automated registered logistics integration if configured (skip for One Dollar AND deferred-payment online delivery orders so seller chooses courier first)
        let bookedLogisticsPartner: { id?: string; name?: string; email?: string; deliveryPrice?: number } | null = null;
        if (!isOneDollarItem && !isItemDeferredOnline && deliveryType === "delivery" && prodData) {
          if (prodData.logisticsType === "registered" && prodData.logisticsCompanyId) {
            try {
              let resolvedDeliveryPrice = Number(prodData.deliveryPrice) > 0 ? Number(prodData.deliveryPrice) : 0;
              let compEmail = "";
              let compName = prodData.logisticsCompanyName || "Shopiversity Logistics";
              try {
                const compSnap = await getDoc(doc(db, "logistics_companies", prodData.logisticsCompanyId));
                if (compSnap.exists()) {
                  const compData = compSnap.data();
                  compEmail = (compData?.email || compData?.companyEmail || compData?.contactEmail || "").trim();
                  if (compData?.companyName) compName = compData.companyName;
                  if (resolvedDeliveryPrice <= 0) {
                    const compFee = Number(compData?.baseDeliveryPrice) || 0;
                    if (compFee > 0) resolvedDeliveryPrice = compFee;
                  }
                }
              } catch {}

              const fullPickupAddr =
                formattedPickupAddress || prodData.location || dbSellerAddress || "Campus Retail Hub";

              const deliveryPayload = {
                orderId: orderId,
                productName: item.name,
                productImageUrl: item.imageUrl || "",
                quantity: item.quantity,
                buyerId: auth.currentUser!.uid,
                buyerName: currentUser?.displayName || "Anonymous",
                buyerPhone: resolvedBuyerPhone,
                buyerAddress: resolvedDeliveryAddress || "Campus Deliveries",
                sellerId: item.sellerId,
                sellerName: dbSellerName,
                sellerAddress: fullPickupAddr,
                pickupAddress: fullPickupAddr,
                campus: prodData.pickupSchool || currentUser?.campus || "General",
                status: "pending",
                logisticsId: prodData.logisticsCompanyId,
                logisticsName: compName,
                ...(compEmail ? { logisticsEmail: compEmail } : {}),
                deliveryPrice: resolvedDeliveryPrice,
                estimatedDeliveryTimeline: sellerSchedule,
                deliveryTime: prodData.deliveryTime || 1,
                deliveryTimeUnit: prodData.deliveryTimeUnit || "days",
                sellerHandoverPin,
                sellerHandoverOtp: sellerHandoverPin,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              };

              await setDoc(doc(db, "logistics_deliveries", `DLV_${orderId}`), deliveryPayload);

              await addDoc(collection(db, "notifications"), {
                userId: prodData.logisticsCompanyId,
                title: "New Dispatch Booking request!",
                message: `Seller ${dbSellerName} booked you to deliver ${item.name} (x${item.quantity}) to ${currentUser?.displayName || "Anonymous"} on ${prodData.pickupSchool || currentUser?.campus || "Campus"}. Delivery Day (Set by Seller): ${sellerSchedule}.`,
                type: "logistics",
                isRead: false,
                createdAt: new Date().toISOString()
              });

              await updateDoc(doc(db, "orders", orderId), {
                logisticsOfferStatus: "pending",
                logisticsId: prodData.logisticsCompanyId,
                logisticsName: compName,
                ...(compEmail ? { logisticsEmail: compEmail } : {}),
                logisticsDeliveryPrice: resolvedDeliveryPrice,
                deliveryFee: resolvedDeliveryPrice,
                deliveryPrice: resolvedDeliveryPrice,
                logisticsEstimatedDeliveryTimeline: sellerSchedule,
                logisticsTimeline: sellerSchedule,
                kwikRiderId: `CAMPUS-${compName.toUpperCase().replace(/\s+/g, "-")}`,
                kwikTrackingUrl: "local_logistics",
                deliveredWorkNotes: `Automated Registered Logistics: ${compName} • Delivery Day (Set by Seller): ${sellerSchedule}`
              });

              bookedLogisticsPartner = {
                id: prodData.logisticsCompanyId,
                name: compName,
                email: compEmail || undefined,
                deliveryPrice: resolvedDeliveryPrice
              };
            } catch (logErr) {
              console.error("Error setting up automated logistics:", logErr);
            }
          }
        }

        // 4. Notify seller of new order in Firestore & send Brevo Email Notifications
        try {
          await addDoc(collection(db, "notifications"), {
            userId: item.sellerId,
            title: "New Order Received! 🛍️",
            message: `You have a new order for ${item.name} (x${item.quantity})`,
            type: "order",
            isRead: false,
            createdAt: new Date().toISOString()
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, "notifications/order");
        }

        // Dispatch Brevo transactional emails to Buyer (+ Escrow Receipt if paid), Seller, and booked Logistics Partner
        const buyerEmail = currentUser?.email || auth.currentUser?.email;
        void notifyOrderPlaced({
          orderId,
          order: {
            ...orderData,
            ...(bookedLogisticsPartner?.id ? {
              logisticsId: bookedLogisticsPartner.id,
              logisticsName: bookedLogisticsPartner.name,
              logisticsEmail: bookedLogisticsPartner.email
            } : {}),
            campus: prodData?.pickupSchool || currentUser?.campus || "Campus"
          },
          buyerEmail,
          sellerEmail: dbSellerEmail,
          logisticsPartner: bookedLogisticsPartner
        });

        if (!isPaid && orderId) {
          void syncUnpaidOrdersForReminders([{ ...orderData, orderId }], buyerEmail, orderData.buyerName);
        }
        if (orderId) {
          void trackAbandonedProductEvent({
            action: "convert",
            userId: auth.currentUser?.uid,
            buyerEmail,
            buyerName: orderData.buyerName,
            items: [{ productId: item.productId }]
          });
        }

        // 5. Stock alert notifications (in-app + S-36/S-37 Brevo emails) + notify interested buyers
        const resolvedInitialStock = Number(prodData?.initialStock || item.maxStock || item.quantity || 0);
        if (newStock <= 0) {
          try {
            await addDoc(collection(db, "notifications"), {
              userId: item.sellerId,
              title: "⚠️ Product Out of Stock - 3 Days to Refill!",
              message: `Your product "${item.name}" has completely sold out and is now inactive to buy. Please refill your stock within 3 days (72 hours) in your Seller Dashboard or it will be automatically removed from the marketplace.`,
              type: "stock",
              isRead: false,
              createdAt: new Date().toISOString()
            });
          } catch (error) {
            handleFirestoreError(error, OperationType.CREATE, "notifications/stock_out");
          }
          void triggerTemplatedEmail({
            templateId: "seller_product_out_of_stock",
            recipientEmail: dbSellerEmail,
            recipientUserId: item.sellerId,
            recipientRole: "seller",
            variables: {
              seller_name: dbSellerName || "Campus Merchant",
              product_name: item.name,
              stock_remaining: "0 units"
            },
            idempotencyKey: `out_of_stock_${item.productId}_${orderId}`
          });
          void notifyProductLifecycleChange({
            productId: item.productId,
            productName: item.name,
            sellerId: item.sellerId,
            sellerEmail: dbSellerEmail,
            sellerName: dbSellerName,
            price: unitPriceNgn,
            previousStock: prodData?.stock !== undefined ? Number(prodData.stock) : (newStock + item.quantity),
            stock: 0,
            initialStock: resolvedInitialStock,
            previousStatus: prodData?.status || "active",
            status: "inactive",
            eventType: "checkout_stock",
            skipSellerStockEmail: true
          });
        } else if (newStock <= 5 || (resolvedInitialStock > 0 && newStock <= 0.2 * resolvedInitialStock)) {
          void triggerTemplatedEmail({
            templateId: "seller_product_low_stock",
            recipientEmail: dbSellerEmail,
            recipientUserId: item.sellerId,
            recipientRole: "seller",
            variables: {
              seller_name: dbSellerName || "Campus Merchant",
              product_name: item.name,
              stock_remaining: `${newStock} unit${newStock === 1 ? "" : "s"}`
            },
            idempotencyKey: `low_stock_${item.productId}_${newStock}_${orderId}`
          });
          void notifyProductLifecycleChange({
            productId: item.productId,
            productName: item.name,
            sellerId: item.sellerId,
            sellerEmail: dbSellerEmail,
            sellerName: dbSellerName,
            price: unitPriceNgn,
            previousStock: prodData?.stock !== undefined ? Number(prodData.stock) : (newStock + item.quantity),
            stock: newStock,
            initialStock: resolvedInitialStock,
            previousStatus: prodData?.status || "active",
            status: prodData?.status || "active",
            eventType: "checkout_stock",
            skipSellerStockEmail: true
          });
        }
      });

      await Promise.all(orderPromises);

      // Persist buyer's phone/delivery address back to their profile when enabled
      if (saveContactToProfile && auth.currentUser) {
        const cleanPhone = sanitizeContactPhone(buyerPhoneInput);
        const cleanAddr = deliveryAddressInput.trim();
        const profileUpdates: Record<string, any> = {};
        if (cleanPhone && cleanPhone !== currentUser?.phoneNumber) {
          profileUpdates.phoneNumber = cleanPhone;
        }
        if (cleanAddr && cleanAddr !== currentUser?.deliveryAddress) {
          profileUpdates.deliveryAddress = cleanAddr;
        }
        if (Object.keys(profileUpdates).length > 0) {
          updateDoc(doc(db, "users", auth.currentUser.uid), profileUpdates).catch((err) => {
            console.warn("Unable to sync buyer contact to profile:", err);
          });
        }
      }
      
      // Remove ordered items from cart
      uniqueSelectedItems.forEach(item => {
        onRemove(item.productId, item.menuItemId, item.ticketTierId, item.isOneDollar);
      });

      if (!options?.skipSuccessScreen) {
        setSuccess(true);
      }
      return createdRecords;
    } catch (err) {
      console.error("Order creation internal error:", err);
      throw err;
    } finally {
      isCreating.current = false;
      setLoading(false);
    }
  };

  const onSuccess = async (response: any) => {
    if (isCreating.current) return;
    setLoading(true);
    try {
      const verifyRes = await fetch(`/api/paystack/verify/${response.reference}`);
      const verifyData = await verifyRes.json();

      if (!verifyData.success) {
        throw new Error("Payment verification failed");
      }

      const oneDollarSelected = selectedItems.filter(i => i.isOneDollar);
      let validatedOneDollar: any = undefined;
      if (oneDollarSelected.length > 0) {
        const valRes = await fetch("/api/one-dollar/validate-checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: oneDollarSelected.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
              usdPrice: clampOneDollarUsd(i.usdPrice),
              unitPriceNgn: i.price
            })),
            paymentReference: response.reference,
            paymentMethod: "online",
            paymentProvider: "paystack",
            totalCartAmountNgn: total
          })
        });
        const valData = await valRes.json();
        if (!valRes.ok || !valData.success) {
          throw new Error(valData.error || "One Dollar exchange rate validation failed.");
        }
        validatedOneDollar = {
          oneDollarUnitNgn: valData.authoritativeUnitNgn,
          exchangeRateUsdToNgn: valData.rateSnapshot?.rate,
          exchangeRateSource: valData.rateSnapshot?.source,
          exchangeRateUpdatedAt: valData.rateSnapshot?.updatedAt
        };
      }

      await createOrders(true, validatedOneDollar, response.reference, {
        forceEscrowSelected: true,
        paymentProvider: "paystack"
      });
    } catch (error: any) {
      console.error("Order creation failed", error);
      setCheckoutError(error?.message || "Failed to process order. Please contact support.");
    } finally {
      setLoading(false);
    }
  };

  const onClosePayment = () => {
    setLoading(false);
  };

  const handleCheckout = async () => {
    if (loading || isCreating.current) return;
    setCheckoutError(null);
    if (!auth.currentUser || !currentUser || selectedItems.length === 0) {
      if (selectedItems.length === 0 && cart.length > 0) {
        setCheckoutError("Please select at least one item to checkout.");
      }
      return;
    }

    if (hasMixedCartItems) {
      setCheckoutError("Please checkout One Dollar items separately from Regular Marketplace items.");
      return;
    }

    const isBuyerEmailVerified = Boolean(
      auth.currentUser.emailVerified || currentUser?.isVerified || (currentUser as any)?.emailVerified
    );
    if (auth.currentUser && !isBuyerEmailVerified) {
      setCheckoutError("Email Verification Required: Please verify your email address before placing an order. Check your inbox or click 'Resend Verification Email' in the top banner.");
      return;
    }

    for (const selectedItem of selectedItems) {
      const liveMaxStock = resolveAvailableStockForCartItem(selectedItem, products, oneDollarListings);
      if (liveMaxStock !== undefined && liveMaxStock <= 0) {
        setCheckoutError(`"${selectedItem.name}" is currently out of stock. Please remove it from your selection to continue.`);
        return;
      }
      if (liveMaxStock !== undefined && selectedItem.quantity > liveMaxStock) {
        setCheckoutError(`"${selectedItem.name}" only has ${liveMaxStock} left in inventory. Please reduce the quantity to ${liveMaxStock} or less before checking out.`);
        return;
      }
    }

    const cleanBuyerPhone = sanitizeContactPhone(buyerPhoneInput);
    if (!cleanBuyerPhone || cleanBuyerPhone.replace(/\D/g, "").length < 7) {
      setCheckoutError("Please enter a valid contact phone number so the seller and courier can reach you.");
      return;
    }

    if (deliveryType === "delivery" && deliveryAddressInput.trim().length < 4) {
      setCheckoutError("Please enter your full campus/hostel delivery address before checking out.");
      return;
    }

    // Deferred online payment for regular marketplace delivery orders: seller must select delivery courier first so buyer pays combined total once
    if (isDeferredOnlineDelivery) {
      try {
        setPlacedDeferredSuccess(true);
        await createOrders(false, undefined, undefined, {
          awaitingLogisticsBeforePayment: true,
        });
      } catch (error: any) {
        setPlacedDeferredSuccess(false);
        console.error("Deferred online order creation failed", error);
        setCheckoutError(error?.message || "Failed to place order. Please try again.");
      }
      return;
    }

    // Immediate Paystack payment (One Dollar, Pickup orders, Event tickets, Services with online pay)
    if (hasOneDollarItems || paymentMethod === "online") {
      setLoading(true);
      const activeKey = await getPaystackPublicKey();
      if (!activeKey) {
        setLoading(false);
        setCheckoutError(
          "Paystack Public Key is not configured. Please add VITE_PAYSTACK_PUBLIC_KEY (or live_public_key) to your server environment variables."
        );
        return;
      }
      initializePayment({ onSuccess, onClose: onClosePayment, publicKey: activeKey });
      return;
    }

    // Pay on Delivery / Physical Pay for regular marketplace items
    try {
      setPlacedDeferredSuccess(false);
      await createOrders(false);
    } catch (error: any) {
      console.error("POD Order creation failed", error);
      setCheckoutError(error?.message || "Failed to process order. Please try again.");
    }
  };

  // Success Confirmation Full Page State (only shown when cart is empty and order was just completed)
  if (success && cart.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12 sm:py-20 text-center animate-in zoom-in-95 duration-500">
        <motion.div
          initial={{ scale: 0, rotate: -45 }}
          animate={{ scale: 1, rotate: 0 }}
          className="mb-8 flex h-24 w-24 sm:h-28 sm:w-28 items-center justify-center rounded-[2.5rem] bg-gradient-to-br from-emerald-400 to-emerald-600 text-white shadow-2xl shadow-emerald-500/20 mx-auto"
        >
          <CheckCircle className="h-12 w-12 sm:h-14 sm:w-14" />
        </motion.div>
        
        <h2 className="text-3xl sm:text-4xl font-black italic tracking-tighter text-slate-900 dark:text-white leading-tight mb-4">
          {placedDeferredSuccess ? "Order Placed — Awaiting Delivery Fee!" : "Order Successfully Placed!"}
        </h2>
        <p className="text-slate-600 dark:text-slate-400 font-medium text-sm sm:text-base mb-10 max-w-md mx-auto leading-relaxed">
          {placedDeferredSuccess
            ? "Your order has been sent to the seller. Once the seller accepts and selects a delivery partner, the delivery fee and Paystack fee will be added here in your Cart & Order Tracking so you can pay the combined total at once."
            : "Your order has been transmitted directly to the merchant. You can monitor seller acceptance, logistics booking, and delivery status live on your tracking dashboard."}
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <button
            onClick={() => {
              setSuccess(false);
              setPlacedDeferredSuccess(false);
              onClear();
              setActiveTab("orders");
            }}
            className="w-full sm:w-auto flex items-center justify-center gap-3 px-8 py-4 bg-[#ff6b00] hover:bg-[#e05e00] text-white rounded-2xl font-bold text-xs uppercase tracking-widest transition-all shadow-xl shadow-orange-500/20 active:scale-95 cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4" />
            Track My Orders
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setSuccess(false);
              setPlacedDeferredSuccess(false);
              onClear();
              setActiveTab("market");
            }}
            className="w-full sm:w-auto flex items-center justify-center gap-2 px-8 py-4 bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-2xl font-bold text-xs uppercase tracking-widest transition-all active:scale-95 cursor-pointer"
          >
            <Store className="w-4 h-4" />
            Continue Shopping
          </button>
        </div>
      </div>
    );
  }

  const renderPendingOnlineOrdersSection = () => {
    if (pendingOnlineOrders.length === 0) return null;
    const isOrderReadyForPayment = (ord: Order) => {
      const isPickup = ord.deliveryType === "pickup" || Boolean(ord.ticketTierId);
      return (
        isPickup ||
        (!ord.awaitingLogisticsBeforePayment &&
          (ord.logisticsOfferStatus === "accepted" || ord.kwikTrackingUrl === "outsourced"))
      );
    };
    const prioritizedOrders = [...pendingOnlineOrders].sort((a, b) => {
      const aReady = isOrderReadyForPayment(a) ? 1 : 0;
      const bReady = isOrderReadyForPayment(b) ? 1 : 0;
      if (bReady !== aReady) return bReady - aReady;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    const MAX_VISIBLE_PENDING = 2;
    const visiblePendingOrders = prioritizedOrders.slice(0, MAX_VISIBLE_PENDING);
    const remainingPendingCount = pendingOnlineOrders.length - visiblePendingOrders.length;

    return (
      <div className="bg-white dark:bg-zinc-950 rounded-3xl border border-orange-200 dark:border-orange-900/40 p-4 sm:p-6 space-y-4 shadow-sm text-left">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-[#ff6b00] shrink-0" />
              <span>Pending Online Checkout Orders</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Combined Item + Delivery Fee + Paystack Processing Fee checkout once seller assigns a delivery partner and the courier accepts.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-orange-100 dark:bg-orange-950/50 text-[#ff6b00] tabular-nums shrink-0">
            {remainingPendingCount > 0
              ? `Showing ${visiblePendingOrders.length} of ${pendingOnlineOrders.length}`
              : `${pendingOnlineOrders.length} ${pendingOnlineOrders.length === 1 ? "order" : "orders"}`}
          </span>
        </div>

        {orderPaymentNotice && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{orderPaymentNotice}</span>
          </div>
        )}

        <div className="space-y-3">
          {visiblePendingOrders.map((ord) => {
            const isPickup = ord.deliveryType === "pickup" || Boolean(ord.ticketTierId);
            const hasDeliveryChosen = isOrderReadyForPayment(ord);
            const breakdown = resolveOrderPayableBreakdown(ord, true);
            return (
              <div
                key={`pending-online-${ord.id}`}
                className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200">
                      #{(ord.uniqueOrderId || ord.id).slice(-8).toUpperCase()}
                    </span>
                    <span className="text-sm font-black text-slate-900 dark:text-white truncate">{ord.productName}</span>
                    <span className="text-xs font-semibold text-slate-500">x{ord.quantity}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-zinc-400">
                    Seller: <strong className="text-slate-800 dark:text-zinc-200">{ord.sellerName || "Merchant"}</strong>
                    {ord.logisticsName ? ` • Courier: ${ord.logisticsName}` : ""}
                  </p>
                  {hasDeliveryChosen ? (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-slate-700 dark:text-zinc-300 pt-0.5">
                      <span>Items: ₦{breakdown.itemSubtotal.toLocaleString()}</span>
                      {!isPickup && <span>Delivery: ₦{breakdown.deliveryFee.toLocaleString()}</span>}
                      <span>Paystack Fee: ₦{breakdown.paystackFee.toLocaleString()}</span>
                      <span className="font-black text-[#ff6b00]">Total Due: ₦{breakdown.totalPayable.toLocaleString()}</span>
                    </div>
                  ) : (
                    <p className="text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      {ord.logisticsName
                        ? `Dispatch sent to ${ord.logisticsName}. Online payment unlocks as soon as the delivery company accepts.`
                        : "Waiting for seller to accept & choose a delivery courier so the delivery fee is confirmed once the courier accepts."}
                    </p>
                  )}
                </div>

                <div className="shrink-0">
                  {hasDeliveryChosen ? (
                    <button
                      type="button"
                      onClick={() => handlePayPendingOrderCombined(ord)}
                      disabled={payingOrderId === ord.id}
                      className="w-full sm:w-auto min-h-[44px] px-5 py-3 bg-[#ff6b00] hover:bg-[#e05e00] text-white rounded-xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shadow-md disabled:opacity-50"
                    >
                      {payingOrderId === ord.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CreditCard className="w-4 h-4" />
                      )}
                      <span>Pay ₦{breakdown.totalPayable.toLocaleString()} Now</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveTab("orders")}
                      className="w-full sm:w-auto min-h-[42px] px-4 py-2.5 bg-slate-200 dark:bg-zinc-800 hover:bg-slate-300 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 rounded-xl font-bold text-xs cursor-pointer transition-colors"
                    >
                      View in Tracking
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {remainingPendingCount > 0 && (
          <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-t border-slate-100 dark:border-zinc-800">
            <p className="text-xs text-slate-500 dark:text-zinc-400 font-medium pt-2 sm:pt-0">
              <strong className="text-slate-800 dark:text-zinc-200 tabular-nums">{remainingPendingCount}</strong>{" "}
              more unpaid {remainingPendingCount === 1 ? "order is" : "orders are"} available in Order Tracking.
            </p>
            <button
              type="button"
              onClick={() => setActiveTab("orders")}
              className="w-full sm:w-auto min-h-[42px] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-zinc-100 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <span>View All {pendingOnlineOrders.length} in Order Tracking</span>
              <ChevronRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        )}
      </div>
    );
  };

  // Empty Cart Full Page State
  if (activeCart.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-10 sm:py-16 space-y-8 text-center">
        {renderPendingOnlineOrdersSection()}
        <div className="py-6">
          <div className="w-24 sm:w-28 h-24 sm:h-28 bg-orange-50 dark:bg-zinc-900 rounded-[2.5rem] flex items-center justify-center mb-6 mx-auto border border-orange-100 dark:border-zinc-800">
            <ShoppingBag className="w-12 sm:w-14 h-12 sm:h-14 text-[#ff6b00]" />
          </div>
          <h2 className="text-2xl sm:text-3xl font-black italic tracking-tighter text-slate-900 dark:text-white leading-none mb-3">
            Your Shopping Cart is Empty
          </h2>
          <p className="text-slate-500 dark:text-slate-400 mb-8 max-w-sm mx-auto text-xs sm:text-sm font-medium leading-relaxed">
            Looks like you haven't added any products or campus services to your cart yet. Explore thousands of student deals across your campus.
          </p>
          <button 
            onClick={() => setActiveTab("market")}
            className="inline-flex items-center gap-2 px-8 sm:px-10 py-4 bg-[#ff6b00] hover:bg-[#e05e00] text-white rounded-2xl font-bold text-xs uppercase tracking-widest transition-all shadow-xl shadow-orange-500/20 active:scale-95 cursor-pointer"
          >
            <Store className="w-4 h-4" />
            Explore Marketplace
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 animate-in fade-in duration-300">
      {renderPendingOnlineOrdersSection()}
      {/* Top Breadcrumb & Actions Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200/80 dark:border-zinc-800">
        <div className="flex items-center gap-3">
          <button 
            onClick={onBack ? onBack : () => setActiveTab("market")}
            className="p-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 rounded-xl transition-all active:scale-95 cursor-pointer border-none"
            title="Back to marketplace"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white font-display tracking-tight">
                Shopping Cart
              </h1>
              <span className="px-2.5 py-0.5 bg-orange-100 dark:bg-orange-950/50 text-[#ff6b00] font-black text-xs rounded-full">
                {activeCart.length} {activeCart.length === 1 ? "item" : "items"}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
              Review your selected goods and services before proceeding to checkout
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 self-end sm:self-center">
          <button
            onClick={selectAll}
            className="text-xs font-bold text-slate-600 dark:text-slate-400 hover:text-[#ff6b00] transition-colors cursor-pointer bg-transparent border-none"
          >
            {selectedItemKeys.length === activeCart.length ? "Deselect All" : "Select All Items"}
          </button>
          <span className="text-slate-300 dark:text-zinc-700">|</span>
          <button
            onClick={onClear}
            className="text-xs font-bold text-red-500 hover:text-red-600 transition-colors flex items-center gap-1 cursor-pointer bg-transparent border-none"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Cart
          </button>
        </div>
      </div>

      {/* 2-Day Cart Reservation Policy Alert */}
      <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/40 p-4 rounded-2xl flex items-start gap-3.5 shadow-sm">
        <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
          <strong className="font-bold">2-Day Cart Reservation Policy:</strong> Items placed in your cart are temporarily reserved for 48 hours. After 48 hours, unpurchased items automatically release back to public merchant stock to ensure fair availability for all campus students.
        </div>
      </div>

      {/* Main 2-Column Responsive Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Cart Items List (lg:col-span-7 or 8) */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-black uppercase tracking-wider text-slate-400 dark:text-zinc-500">
              Selected Items ({selectedItems.length} of {activeCart.length})
            </span>
            <span className="text-xs font-black uppercase tracking-wider text-slate-400 dark:text-zinc-500">
              Item Price
            </span>
          </div>

          <div className="space-y-3">
            {activeCart.map((item, idx) => {
              const key = getItemKey(item);
              const isSelected = selectedItemKeys.includes(key);
              const reservation = formatCartReservationRemaining(item, reservationNow);

              return (
                <motion.div
                  layout
                  key={`cart-page-item-${key}-${idx}`}
                  className={cn(
                    "p-4 sm:p-5 rounded-2xl border transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white dark:bg-zinc-900",
                    isSelected 
                      ? "border-slate-200 dark:border-zinc-800 shadow-sm" 
                      : "opacity-40 border-slate-100 dark:border-zinc-900 grayscale"
                  )}
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    {/* Checkbox Selection */}
                    <button
                      onClick={() => toggleSelection(key)}
                      className={cn(
                        "w-5 h-5 rounded-lg border-2 transition-all flex items-center justify-center shrink-0 cursor-pointer",
                        isSelected 
                          ? "bg-[#ff6b00] border-[#ff6b00] text-white" 
                          : "border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                      )}
                      title={isSelected ? "Deselect item" : "Select item"}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </button>

                    {/* Thumbnail */}
                    <div className="w-16 h-16 sm:w-20 sm:h-20 bg-slate-50 dark:bg-zinc-800 rounded-2xl overflow-hidden shadow-sm shrink-0 border border-slate-150 dark:border-zinc-800">
                      <img 
                        src={resolveSafeImageSrc(item.imageUrl, "/placeholder-product.png")} 
                        alt={item.name}
                        className="w-full h-full object-cover"
                        onError={(e) => handleSafeImageError(e, { localFallback: "/placeholder-product.png", fallbackLabel: item.name })}
                        referrerPolicy="no-referrer"
                      />
                    </div>

                    {/* Item Details */}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                          {item.name}
                        </h3>
                        {item.isOneDollar && (
                          <span className="px-2 py-0.5 rounded bg-[#ff6b00] text-white text-[9px] font-black uppercase tracking-wider shrink-0 tabular-nums">
                            One Dollar ({formatUsd(item.usdPrice)})
                          </span>
                        )}
                      </div>
                      
                      {item.menuItemName && (
                        <p className="text-xs text-orange-600 dark:text-orange-400 font-semibold flex items-center gap-1">
                          <Sparkles className="w-3 h-3" /> {item.menuItemName}
                        </p>
                      )}

                      {item.ticketTierName && (
                        <p className="text-xs text-purple-600 dark:text-purple-400 font-semibold">
                          Tier: {item.ticketTierName}
                        </p>
                      )}

                      {item.formResponses?.target && (
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-zinc-800 px-2 py-0.5 rounded-md w-fit">
                          Target: {item.formResponses.target}
                        </p>
                      )}

                      <div className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                        ₦{item.price.toLocaleString()} each
                        {item.isOneDollar && (
                          <span className="ml-1.5 text-[10px] font-semibold text-[#ff6b00]">
                            ({formatUsd(item.usdPrice)} USD{item.exchangeRateUsdToNgn ? ` @ ₦${item.exchangeRateUsdToNgn.toLocaleString()}/$1` : ""})
                          </span>
                        )}
                      </div>

                      <div className={cn(
                        "inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold w-fit",
                        reservation.isUrgent
                          ? "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400"
                          : "bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400"
                      )}>
                        <Clock className="w-2.5 h-2.5 shrink-0" />
                        <span>Reserved · {reservation.label}</span>
                      </div>

                      {item.isOneDollar && (
                        <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1">
                          <Truck className="w-3 h-3 shrink-0" />
                          Vendor-managed delivery (No Shopiversity courier assigned)
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Quantity and Actions */}
                  {(() => {
                    const maxStock = resolveAvailableStockForCartItem(item, products, oneDollarListings);
                    const isAtMaxStock = maxStock !== undefined && item.quantity >= maxStock;
                    const exceedsLiveStock = maxStock !== undefined && item.quantity > maxStock;

                    return (
                      <div className="flex items-center justify-between sm:justify-end gap-6 w-full sm:w-auto shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-zinc-800">
                        <div className="flex flex-col items-start sm:items-center gap-1">
                          <div className="flex items-center bg-slate-100 dark:bg-zinc-800 rounded-xl p-1 border border-slate-200 dark:border-zinc-700">
                            <button 
                              type="button"
                              onClick={() => onUpdateQuantity(item.productId, -1, item.menuItemId, item.ticketTierId, item.isOneDollar)}
                              className="w-7 h-7 flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:text-[#ff6b00] rounded-lg transition-colors cursor-pointer"
                              title="Decrease quantity"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-8 text-center text-xs font-black text-slate-900 dark:text-white tabular-nums">
                              {item.quantity}
                            </span>
                            <button 
                              type="button"
                              disabled={isAtMaxStock}
                              onClick={() => onUpdateQuantity(item.productId, 1, item.menuItemId, item.ticketTierId, item.isOneDollar)}
                              className={cn(
                                "w-7 h-7 flex items-center justify-center rounded-lg transition-colors",
                                isAtMaxStock
                                  ? "text-slate-300 dark:text-zinc-600 cursor-not-allowed opacity-40"
                                  : "text-slate-600 dark:text-zinc-300 hover:text-[#ff6b00] cursor-pointer"
                              )}
                              title={isAtMaxStock ? `Inventory limit reached (${maxStock} available)` : "Increase quantity"}
                              aria-label={isAtMaxStock ? `Inventory limit reached (${maxStock} available)` : "Increase quantity"}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {exceedsLiveStock ? (
                            <span className="text-[10px] font-bold text-red-600 dark:text-red-400">
                              Only {maxStock} left in stock
                            </span>
                          ) : isAtMaxStock ? (
                            <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                              Max stock ({maxStock})
                            </span>
                          ) : maxStock !== undefined ? (
                            <span className="text-[10px] font-medium text-slate-400 dark:text-zinc-500">
                              {maxStock} in stock
                            </span>
                          ) : null}
                        </div>

                        <div className="text-right">
                          <div className="text-sm sm:text-base font-black text-slate-900 dark:text-white tabular-nums">
                            ₦{(item.price * item.quantity).toLocaleString()}
                          </div>
                          <button 
                            onClick={() => onRemove(item.productId, item.menuItemId, item.ticketTierId, item.isOneDollar)}
                            className="text-[11px] font-bold text-red-500 hover:text-red-600 transition-colors flex items-center gap-1 mt-1 cursor-pointer bg-transparent border-none ml-auto"
                          >
                            <Trash2 className="w-3 h-3" />
                            Remove
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* Right Column: Checkout & Order Summary (lg:col-span-5 or 4, Sticky) */}
        <div className="lg:col-span-5 xl:col-span-4 space-y-6 lg:sticky lg:top-20">
          <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200/80 dark:border-zinc-800 p-6 shadow-sm space-y-6">
            <h2 className="text-lg font-black text-slate-900 dark:text-white font-display tracking-tight pb-3 border-b border-slate-100 dark:border-zinc-800">
              Order Summary
            </h2>

            {/* Fulfillment Mode Selector */}
            <div className="space-y-3">
              <label className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400 block">
                {hasService ? "Service Fulfillment Mode" : "Delivery Method"}
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setDeliveryType("pickup")}
                  className={cn(
                    "flex flex-col items-center gap-1.5 p-3.5 rounded-2xl border transition-all cursor-pointer text-center",
                    deliveryType === "pickup"
                      ? "border-[#ff6b00] bg-orange-50/40 dark:bg-orange-950/20 text-[#ff6b00] font-bold shadow-sm"
                      : "border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700"
                  )}
                >
                  <Building className="w-4 h-4" />
                  <span className="text-xs font-bold">
                    {hasService ? "Physical Meetup" : "Campus Pickup"}
                  </span>
                  <span className="text-[10px] text-slate-400 dark:text-zinc-500">Free / Station</span>
                </button>

                {!hasEvent && (
                  <button
                    type="button"
                    onClick={() => setDeliveryType("delivery")}
                    className={cn(
                      "flex flex-col items-center gap-1.5 p-3.5 rounded-2xl border transition-all cursor-pointer text-center",
                      deliveryType === "delivery"
                        ? "border-[#ff6b00] bg-orange-50/40 dark:bg-orange-950/20 text-[#ff6b00] font-bold shadow-sm"
                        : "border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700"
                    )}
                  >
                    <Truck className="w-4 h-4" />
                    <span className="text-xs font-bold">
                      {hasService ? "Home Delivery" : "Ship to Me"}
                    </span>
                    <span className="text-[10px] text-slate-400 dark:text-zinc-500">
                      {allOneDollarItems ? "Vendor Arranged" : "Campus Courier"}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Customer Phone & Delivery Address (auto-filled from profile or editable inline) */}
            <div className="space-y-3 p-4 rounded-2xl bg-slate-50/80 dark:bg-zinc-850/60 border border-slate-200/80 dark:border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-black uppercase tracking-wider text-slate-600 dark:text-zinc-300 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#ff6b00]" />
                  Your Contact &amp; Address
                </label>
                {resolveUserPhone(currentUser) && (
                  <button
                    type="button"
                    onClick={() => {
                      const pPhone = resolveUserPhone(currentUser);
                      const pAddr = resolveUserDeliveryAddress(currentUser);
                      if (pPhone) setBuyerPhoneInput(pPhone);
                      if (pAddr) setDeliveryAddressInput(pAddr);
                    }}
                    className="text-[10px] font-bold text-[#ff6b00] hover:underline bg-transparent border-none p-0 cursor-pointer"
                  >
                    Use Profile Info
                  </button>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider block">
                  Your Phone Number *
                </label>
                <input
                  type="tel"
                  value={buyerPhoneInput}
                  onChange={(e) => setBuyerPhoneInput(e.target.value)}
                  placeholder="e.g. 08012345678"
                  className="w-full h-10 px-3 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-[#ff6b00]"
                />
                <p className="text-[10px] text-slate-400 dark:text-zinc-500">
                  Pre-filled from your profile when available — only shared with your courier &amp; order records.
                </p>
              </div>

              {deliveryType === "delivery" && (
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#ff6b00]" />
                    Full Delivery Address *
                  </label>
                  <textarea
                    rows={2}
                    value={deliveryAddressInput}
                    onChange={(e) => setDeliveryAddressInput(e.target.value)}
                    placeholder="Hostel / Block / Room No, Faculty, Street or Campus Landmark..."
                    className="w-full p-2.5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none focus:border-[#ff6b00] resize-none"
                  />
                </div>
              )}

              <label className="flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-zinc-400 cursor-pointer select-none pt-0.5">
                <input
                  type="checkbox"
                  checked={saveContactToProfile}
                  onChange={(e) => setSaveContactToProfile(e.target.checked)}
                  className="rounded border-slate-300 text-[#ff6b00] focus:ring-[#ff6b00]"
                />
                <span>Save phone &amp; address to my profile</span>
              </label>
            </div>

            {/* Mixed Cart Guard */}
            {hasMixedCartItems && (
              <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 space-y-2.5">
                <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>Separate Checkout Required:</strong> Regular marketplace items and One Dollar items use separate delivery workflows and must be checked out separately.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedItemKeys(cart.filter(i => !i.isOneDollar).map(getItemKey))}
                    className="py-2 px-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-800 text-[11px] font-bold text-slate-800 dark:text-zinc-200 hover:border-[#ff6b00] cursor-pointer"
                  >
                    Select Marketplace Only
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedItemKeys(cart.filter(i => i.isOneDollar).map(getItemKey))}
                    className="py-2 px-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-800 text-[11px] font-bold text-slate-800 dark:text-zinc-200 hover:border-[#ff6b00] cursor-pointer"
                  >
                    Select One Dollar Only
                  </button>
                </div>
              </div>
            )}

            {/* Payment Method Selector */}
            {hasOneDollarItems ? (
              <div className="space-y-3">
                <label className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400 block">
                  One Dollar Payment Method
                </label>
                <div className="p-3.5 rounded-2xl border border-[#ff6b00] bg-orange-50/40 dark:bg-orange-950/20 text-[#ff6b00] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <CreditCard className="w-4 h-4 shrink-0" />
                    <div>
                      <span className="text-xs font-bold block">Paystack</span>
                      <span className="text-[10px] text-slate-500 dark:text-zinc-400">Card / Bank / USSD</span>
                    </div>
                  </div>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold uppercase tracking-wider">
                    Escrow Protected
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                  One Dollar orders are paid via Paystack and held securely in Shopiversity Escrow until you confirm delivery.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <label className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-zinc-400 block">
                  Payment Option
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("online")}
                    className={cn(
                      "flex flex-col items-center gap-1.5 p-3.5 rounded-2xl border transition-all cursor-pointer text-center",
                      paymentMethod === "online"
                        ? "border-[#ff6b00] bg-orange-50/40 dark:bg-orange-950/20 text-[#ff6b00] font-bold shadow-sm"
                        : "border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700"
                    )}
                  >
                    <CreditCard className="w-4 h-4" />
                    <span className="text-xs font-bold">Paystack</span>
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">Escrow Protected</span>
                  </button>

                  {hasService ? (
                    <button
                      type="button"
                      onClick={() => setPaymentMethod("physical")}
                      className={cn(
                        "flex flex-col items-center gap-1.5 p-3.5 rounded-2xl border transition-all cursor-pointer text-center",
                        paymentMethod === "physical"
                          ? "border-[#ff6b00] bg-orange-50/40 dark:bg-orange-950/20 text-[#ff6b00] font-bold shadow-sm"
                          : "border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700"
                      )}
                    >
                      <Wallet className="w-4 h-4" />
                      <span className="text-xs font-bold">Physical Pay</span>
                      <span className="text-[10px] text-slate-400 dark:text-zinc-500">Upon Service</span>
                    </button>
                  ) : (
                    !hasEvent && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod("pod")}
                        className={cn(
                          "flex flex-col items-center gap-1.5 p-3.5 rounded-2xl border transition-all cursor-pointer text-center",
                          paymentMethod === "pod"
                            ? "border-[#ff6b00] bg-orange-50/40 dark:bg-orange-950/20 text-[#ff6b00] font-bold shadow-sm"
                            : "border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700"
                        )}
                      >
                        <Wallet className="w-4 h-4" />
                        <span className="text-xs font-bold">Pay on Delivery</span>
                        <span className="text-[10px] text-slate-400 dark:text-zinc-500">Pay Upon Delivery</span>
                      </button>
                    )
                  )}
                </div>
              </div>
            )}

            {/* Price Calculations */}
            <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-zinc-800 text-sm">
              <div className="flex justify-between items-center text-slate-600 dark:text-zinc-400">
                <span>Selected Items Subtotal</span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                  ₦{subtotal.toLocaleString()}
                </span>
              </div>

              {hasOneDollarItems ? (
                <div className="p-3 bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/40 rounded-xl space-y-1">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                      One Dollar Delivery
                    </span>
                    <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/50 px-2 py-0.5 rounded-full">
                      Vendor-Managed
                    </span>
                  </div>
                  <p className="text-[10px] text-amber-800 dark:text-amber-300 leading-normal">
                    Shopiversity does not manage delivery or assign campus logistics partners for One Dollar products. Delivery or pickup is arranged directly with the vendor.
                  </p>
                </div>
              ) : deliveryType === "delivery" && (
                <div className="p-3 bg-orange-50/60 dark:bg-orange-950/20 border border-orange-200/60 dark:border-orange-900/30 rounded-xl space-y-1">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-bold text-orange-900 dark:text-orange-200">
                      Campus Delivery Fee
                    </span>
                    <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/50 px-2 py-0.5 rounded-full">
                      {isDeferredOnlineDelivery ? "Added Before Payment" : "Billed Upon Acceptance"}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-normal">
                    {isDeferredOnlineDelivery
                      ? "* Online payment opens after the seller chooses a delivery company and the courier accepts so item total, delivery fee, and Paystack processing fee are paid once."
                      : "* The final delivery fee is assigned when the seller accepts your order and books an official campus courier."}
                  </p>
                </div>
              )}

              {isImmediatePaystack && paystackFeeEstimate > 0 && (
                <div className="flex justify-between items-center text-slate-600 dark:text-zinc-400 text-xs">
                  <span>Paystack Processing Fee (Buyer Covered)</span>
                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                    ₦{paystackFeeEstimate.toLocaleString()}
                  </span>
                </div>
              )}

              <div className="flex justify-between items-baseline pt-3 border-t border-slate-200 dark:border-zinc-800">
                <div>
                  <span className="text-sm font-black text-slate-900 dark:text-white block">
                    {isDeferredOnlineDelivery ? "Items Subtotal (Pay Later):" : "Total Due Now:"}
                  </span>
                  <span className="text-[10px] text-slate-400 font-medium">
                    {isDeferredOnlineDelivery
                      ? "Paystack (+ fee) opens once courier accepts dispatch"
                      : isImmediatePaystack
                        ? "Paystack Escrow Hold (Incl. Paystack Fee)"
                        : "Pay upon receipt"}
                  </span>
                </div>
                <span className="text-2xl font-black text-[#ff6b00] tracking-tight tabular-nums">
                  ₦{total.toLocaleString()}
                </span>
              </div>
            </div>

            {/* Escrow & Refund Consent Notice */}
            <div className="p-3 bg-slate-50 dark:bg-zinc-900/60 rounded-xl border border-slate-200/60 dark:border-zinc-800 text-left space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-zinc-200">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Protected by 72-Hour Campus Escrow</span>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-zinc-400 leading-normal">
                By completing this order, you agree to the{" "}
                <button
                  type="button"
                  onClick={() => setActiveTab("terms")}
                  className="text-[#ff6b00] hover:underline font-bold bg-transparent border-none p-0 cursor-pointer"
                >
                  Conditions of Use
                </button>{" "}
                and acknowledge the{" "}
                <button
                  type="button"
                  onClick={() => setActiveTab("refund-policy")}
                  className="text-[#ff6b00] hover:underline font-bold bg-transparent border-none p-0 cursor-pointer"
                >
                  72-Hour Refund Policy
                </button>.
              </p>
            </div>

            {/* Visible Inline Checkout Error Banner (replaces iframe-blocked alerts) */}
            {checkoutError && (
              <div
                role="alert"
                className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900/50 text-left space-y-2.5"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <p className="text-xs font-semibold text-red-800 dark:text-red-200 leading-relaxed flex-1">
                    {checkoutError}
                  </p>
                </div>
              </div>
            )}

            {/* Checkout Action Button */}
            <button
              onClick={handleCheckout}
              disabled={loading || selectedItems.length === 0 || hasMixedCartItems}
              className={cn(
                "w-full py-4 bg-[#ff6b00] hover:bg-[#e05e00] active:scale-[0.98] text-white rounded-2xl font-bold text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2 shadow-xl shadow-orange-500/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:ring-2 focus-visible:ring-[#ff6b00] outline-none",
                loading && "animate-pulse"
              )}
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>Processing Order...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {isDeferredOnlineDelivery
                      ? "Place Order (Await Delivery Fee Before Payment)"
                      : isImmediatePaystack
                        ? `Pay ₦${total.toLocaleString()} via Paystack`
                        : `Place Order (₦${total.toLocaleString()} ${paymentMethod === "physical" ? "Physical Pay" : "POD"})`}
                  </span>
                </>
              )}
            </button>

            {/* Escrow Guarantee Notice */}
            <div className="flex items-center justify-center gap-2 pt-2 text-slate-400 dark:text-zinc-500">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span className="text-[10px] font-bold uppercase tracking-wider">
                100% Student Escrow & Buyer Protection
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
