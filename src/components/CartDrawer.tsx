import React from "react";
import { resolveSafeImageSrc, handleSafeImageError } from "../lib/imageFallback";
import { CartItem, OneDollarListing, Product, UserProfile } from "../types";
import { X, ShoppingBag, Trash2, Plus, Minus, Send, CheckCircle, Truck, Package as PackageIcon, CreditCard, Wallet, ChevronRight, Loader2, Building, ShieldCheck, Clock, MapPin, Phone, AlertCircle } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { auth, db } from "../firebase";
import { collection, addDoc, doc, updateDoc, getDoc, query, where, getDocs, setDoc } from "firebase/firestore";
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
import {
  formatCartReservationRemaining,
  pruneExpiredCartItems,
  resolveAvailableStockForCartItem,
} from "../lib/cartStock";
import { getUserTagCode } from "../utils/userTags";
import { trackUserInteraction } from "../utils/interactionTracker";
import { calculatePaystackFee } from "../../shared/pricingFees";

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  cart: CartItem[];
  onUpdateQuantity: (productId: string, delta: number, menuItemId?: string, ticketTierId?: string, isOneDollar?: boolean) => void;
  onRemove: (productId: string, menuItemId?: string, ticketTierId?: string, isOneDollar?: boolean) => void;
  onClear: () => void;
  currentUser: UserProfile | null;
  setActiveTab: (tab: string) => void;
  products?: Product[];
  oneDollarListings?: OneDollarListing[];
}

export default function CartDrawer({ isOpen, onClose, cart, onUpdateQuantity, onRemove, onClear, currentUser, setActiveTab, products, oneDollarListings }: CartDrawerProps) {
  const [loading, setLoading] = React.useState(false);
  const [success, setSuccess] = React.useState(false);
  const [deliveryType, setDeliveryType] = React.useState<"delivery" | "pickup">("pickup");
  const [paymentMethod, setPaymentMethod] = React.useState<"online" | "pod" | "physical">("online");
  const [selectedItemKeys, setSelectedItemKeys] = React.useState<string[]>([]);
  const [checkoutError, setCheckoutError] = React.useState<string | null>(null);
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
  }, [currentUser, isOpen]);

  const [reservationNow, setReservationNow] = React.useState<number>(() => Date.now());
  React.useEffect(() => {
    if (!isOpen) return;
    setReservationNow(Date.now());
    const timer = setInterval(() => setReservationNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [isOpen]);

  const activeCart = React.useMemo<CartItem[]>(
    () => pruneExpiredCartItems(cart, reservationNow),
    [cart, reservationNow]
  );

  const getItemKey = (item: CartItem) => `${item.isOneDollar ? '1usd-' : ''}${item.productId}-${item.menuItemId || 'main'}-${item.ticketTierId || 'none'}`;

  // Initialize selection when cart changes or drawer opens
  React.useEffect(() => {
    if (isOpen) {
      setSelectedItemKeys(activeCart.map(getItemKey));
    }
  }, [isOpen, activeCart.length]);

  const toggleSelection = (key: string) => {
    setSelectedItemKeys(prev => 
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    );
  };

  const selectedItems = activeCart.filter(item => 
    selectedItemKeys.includes(getItemKey(item))
  );

  const hasEvent = selectedItems.some(item => item.ticketTierId);
  const hasService = selectedItems.some(item => item.type === "service");
  const hasOneDollar = selectedItems.some(item => Boolean(item.isOneDollar));
  
  React.useEffect(() => {
    if (hasEvent) {
      setDeliveryType("pickup");
    }
  }, [hasEvent]);

  React.useEffect(() => {
    if (hasOneDollar) {
      if (paymentMethod !== "online") {
        setPaymentMethod("online");
      }
      return;
    }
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
      if (paymentMethod === "pod") {
        setPaymentMethod("physical");
      }
    } else {
      if (paymentMethod === "physical") {
        setPaymentMethod("pod");
      }
    }
  }, [hasOneDollar, hasService, selectedItems, paymentMethod]);

  const subtotal = selectedItems.reduce((acc, item) => acc + item.price * item.quantity, 0);
  const isDeferredOnlineDelivery =
    !hasOneDollar && !hasEvent && deliveryType === "delivery" && paymentMethod === "online";
  const isImmediatePaystack =
    hasOneDollar || (paymentMethod === "online" && !isDeferredOnlineDelivery);
  const paystackFeeEstimate = isImmediatePaystack && subtotal > 0 ? calculatePaystackFee(subtotal) : 0;
  
  // Delivery fee is not charged at initial checkout because logistics booking is done after seller acceptance
  const deliveryFee = 0;
  const total = subtotal + paystackFeeEstimate;

  const config = {
    reference: (new Date()).getTime().toString(),
    email: currentUser?.email || auth.currentUser?.email || "",
    amount: Math.round(total * 100), // Paystack amount in kobo including buyer-paid Paystack fee
    publicKey: getSyncPaystackPublicKey(),
    metadata: {
      custom_fields: []
    }
  };

  const initializePayment = usePaystackPayment(config);

  const createOrders = async (isPaid: boolean, options?: { awaitingLogisticsBeforePayment?: boolean }) => {
    if (selectedItems.length === 0 || isCreating.current) return;
    isCreating.current = true;
    setLoading(true);

    try {
      // Group selected items by seller
      const uniqueSelectedItems: CartItem[] = Array.from(
        new Map<string, CartItem>(selectedItems.map(item => [getItemKey(item), item])).values()
      );

      // Group selected items by seller to distribute delivery fees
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
        // Calculate proportional commission for this item
        const itemTotal = item.price * item.quantity;
        const commissionRate = item.type === "service" ? 0.06 : 0.05;
        const itemPlatformCommission = itemTotal * commissionRate;
        
        // Delivery fee is 0 at checkout; determined and added when seller accepts and books campus logistics
        const itemDeliveryFee = 0;

        // Seller earnings only come from product price minus commission; delivery & Paystack fees are handled separately
        const itemSellerEarnings = itemTotal - (itemTotal * commissionRate);
        const isItemDeferredOnline =
          Boolean(options?.awaitingLogisticsBeforePayment) &&
          !item.isOneDollar &&
          !item.ticketTierId &&
          deliveryType === "delivery";
        const itemPaystackFee = isPaid ? calculatePaystackFee(itemTotal) : 0;
        const itemTotalPayable = itemTotal + itemPaystackFee;

        // Fetch seller profile to get seller profile name and contact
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

        // Fetch product to get delivery time and pickup address fields
        const productRef = doc(db, "products", item.productId);
        const productSnap = await getDoc(productRef);
        const prodData: Record<string, any> | undefined = productSnap.exists() ? productSnap.data() : undefined;

        const formattedPickupAddress =
          String(formatProductPickupAddress(prodData || {}, sellerData) || dbSellerAddress || "").trim().slice(0, 1000);

        const resolvedBuyerPhone = String(sanitizeContactPhone(buyerPhoneInput) || resolveUserPhone(currentUser) || "N/A").trim().slice(0, 60);
        const resolvedDeliveryAddress = String(deliveryAddressInput.trim() || resolveUserDeliveryAddress(currentUser) || "").trim().slice(0, 1000);

        // Generate unique Order ID and unique Product ID
        const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        let randPrd = "";
        for (let i = 0; i < 6; i++) {
          randPrd += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        const uniqueOrderId = sellerOrderIdMap[item.sellerId];
        const uniqueProductId = `PRD-${randPrd}`;
        const sellerHandoverPin = generateSixDigitPin();

        const orderData: any = {
          uniqueOrderId,
          uniqueProductId,
          sellerHandoverPin,
          sellerHandoverOtp: sellerHandoverPin,
          buyerId: auth.currentUser!.uid,
          buyerCode: getUserTagCode({ uid: auth.currentUser!.uid, uniqueCode: currentUser?.uniqueCode }),
          buyerName: currentUser?.displayName || "Anonymous",
          buyerEmail: currentUser?.email || auth.currentUser?.email || "",
          buyerPhone: resolvedBuyerPhone,
          sellerId: item.sellerId,
          sellerCode: getUserTagCode({ uid: item.sellerId, uniqueCode: sellerData?.uniqueCode }),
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
          paymentMethod: item.ticketTierId || item.isOneDollar ? "online" : paymentMethod,
          paymentStatus: isPaid ? "paid" : "pending",
          escrowStatus: isPaid ? "held" : "not_applicable",
          ...(item.isOneDollar ? {
            isOneDollar: true,
            escrowSelected: true,
            deliveryHandledBy: "vendor",
            ...(item.oneDollarListingId ? { oneDollarListingId: item.oneDollarListingId } : {}),
            ...(item.usdPrice && item.usdPrice > 0 && item.usdPrice <= 1 ? { usdPrice: item.usdPrice } : {}),
          } : {}),
          status: item.ticketTierId ? "acquired" : (item.type === "service" ? "accepted" : "Pending Seller Acceptance"),
          createdAt: new Date().toISOString(),
          deliveryAddress: resolvedDeliveryAddress,
          type: item.type || "good",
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

        // 1. Create the order
        let orderId = "";
        try {
          const orderRef = await addDoc(collection(db, "orders"), orderData);
          orderId = orderRef.id;
          void trackUserInteraction({
            userId: auth.currentUser!.uid,
            userCode: orderData.buyerCode,
            userName: orderData.buyerName,
            userEmail: orderData.buyerEmail,
            action: "order_placed",
            productId: item.productId,
            productName: item.name,
            productImageUrl: item.imageUrl || "",
            sellerId: item.sellerId,
            sellerName: dbSellerName,
            orderId,
            amount: itemTotal,
            quantity: item.quantity,
            isOneDollar: Boolean(item.isOneDollar),
            metadata: { paymentMethod: orderData.paymentMethod, deliveryType }
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, "orders");
        }
        // Log purchase analytic (non-blocking)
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

        const rawStock = productSnap.exists() ? productSnap.data().stock : undefined;
        const currentStock = (rawStock !== undefined && rawStock !== null) ? Number(rawStock) : item.quantity;
        const initialStock = productSnap.exists() ? Number(productSnap.data().initialStock || currentStock || 0) : currentStock;
        const newStock = Math.max(0, currentStock - item.quantity);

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

        // If product uses registered logistics, auto-book only when NOT deferred online payment
        let bookedLogisticsPartner: { id?: string; name?: string; email?: string; deliveryPrice?: number } | null = null;
        if (!item.isOneDollar && !isItemDeferredOnline && deliveryType === "delivery" && prodData) {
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
                buyerCode: orderData.buyerCode,
                buyerName: currentUser?.displayName || "Anonymous",
                buyerPhone: resolvedBuyerPhone,
                buyerAddress: resolvedDeliveryAddress || "Campus Deliveries",
                sellerId: item.sellerId,
                sellerCode: orderData.sellerCode,
                sellerName: dbSellerName,
                sellerAddress: fullPickupAddr,
                pickupAddress: fullPickupAddr,
                campus: prodData.pickupSchool || currentUser?.campus || "General",
                status: "pending",
                logisticsId: prodData.logisticsCompanyId,
                logisticsCode: getUserTagCode(prodData.logisticsCompanyId),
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

              // Notify the logistics company
              await addDoc(collection(db, "notifications"), {
                userId: prodData.logisticsCompanyId,
                title: "New Dispatch Booking request!",
                message: `Seller ${dbSellerName} booked you to deliver ${item.name} (x${item.quantity}) to ${currentUser?.displayName || "Anonymous"} on ${prodData.pickupSchool || currentUser?.campus || "Campus"}. Delivery Day (Set by Seller): ${sellerSchedule}.`,
                type: "logistics",
                isRead: false,
                createdAt: new Date().toISOString()
              });

              // Update order record to show dispatch requested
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

        // 3. Notify seller of the order in Firestore & send Brevo Email Notifications
        try {
          await addDoc(collection(db, "notifications"), {
            userId: item.sellerId,
            title: "New Order Received!",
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

        // Dispatch unpaid order tracking (12h reminder) & mark cart item converted from abandonment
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

        // 4. Notify seller if stock is low or finished (in-app + S-36/S-37 Brevo emails) + notify interested buyers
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
            price: item.price,
            previousStock: currentStock,
            stock: 0,
            initialStock,
            previousStatus: prodData?.status || "active",
            status: "inactive",
            eventType: "checkout_stock",
            skipSellerStockEmail: true
          });
        } else {
          // If the stock level drops to 20% or less of the initial stock, alert the seller to refill!
          const isLowStock20Percent = initialStock > 0 && newStock <= 0.2 * initialStock;
          if (isLowStock20Percent) {
            try {
              await addDoc(collection(db, "notifications"), {
                userId: item.sellerId,
                title: "Stock Refill Warning (20% remaining)!",
                message: `Your product "${item.name}" has only ${newStock} units left (${Math.round((newStock / initialStock) * 100)}% remaining of original ${initialStock}). Please refill your products!`,
                type: "stock",
                isRead: false,
                createdAt: new Date().toISOString()
              });
            } catch (error) {
              handleFirestoreError(error, OperationType.CREATE, "notifications/stock_low_20_percent");
            }
          } else if (newStock <= 5) {
            try {
              await addDoc(collection(db, "notifications"), {
                userId: item.sellerId,
                title: "Low Stock Alert!",
                message: `Your product ${item.name} has only ${newStock} left in stock.`,
                type: "stock",
                isRead: false,
                createdAt: new Date().toISOString()
              });
            } catch (error) {
              handleFirestoreError(error, OperationType.CREATE, "notifications/stock_low");
            }
          }
          if (isLowStock20Percent || newStock <= 5) {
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
              price: item.price,
              previousStock: currentStock,
              stock: newStock,
              initialStock,
              previousStatus: prodData?.status || "active",
              status: prodData?.status || "active",
              eventType: "checkout_stock",
              skipSellerStockEmail: true
            });
          }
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
      
      // Remove selected items from cart
      uniqueSelectedItems.forEach(item => {
        onRemove(item.productId, item.menuItemId, item.ticketTierId, item.isOneDollar);
      });

      setSuccess(true);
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
      // Verify payment on server
      const verifyRes = await fetch(`/api/paystack/verify/${response.reference}`);
      const verifyData = await verifyRes.json();

      if (!verifyData.success) {
        throw new Error("Payment verification failed");
      }

      await createOrders(true);
    } catch (error: any) {
      console.error("Order creation failed", error);
      setCheckoutError(error.message || "Failed to process order. Please contact support.");
    } finally {
      setLoading(false);
    }
  };

  const onClosePayment = () => {
    console.log("Payment closed");
    setLoading(false);
  };

  const handleCheckout = async () => {
    if (loading || isCreating.current) return;
    setCheckoutError(null);
    if (!auth.currentUser || !currentUser || selectedItems.length === 0) {
      if (selectedItems.length === 0 && activeCart.length > 0) {
        setCheckoutError("Please select at least one item to checkout.");
      }
      return;
    }

    const isBuyerEmailVerified = Boolean(
      auth.currentUser.emailVerified || currentUser?.isVerified || (currentUser as any)?.emailVerified
    );
    if (auth.currentUser && !isBuyerEmailVerified) {
      setCheckoutError("Email Verification Required: Please verify your email address before placing an order. Check your inbox for the verification link or click 'Resend Verification Email' in the top banner.");
      return;
    }

    const cleanBuyerPhone = sanitizeContactPhone(buyerPhoneInput);
    if (!cleanBuyerPhone || cleanBuyerPhone.replace(/\D/g, "").length < 7) {
      setCheckoutError("Please enter a valid phone number so your courier and order details stay reachable.");
      return;
    }

    if (deliveryType === "delivery" && deliveryAddressInput.trim().length < 4) {
      setCheckoutError("Please enter your full campus/hostel delivery address before checking out.");
      return;
    }
    
    if (isDeferredOnlineDelivery) {
      try {
        await createOrders(false, { awaitingLogisticsBeforePayment: true });
      } catch (error: any) {
        console.error("Deferred online order creation failed", error);
        setCheckoutError(error?.message || "Failed to place order. Please try again.");
      }
      return;
    }

    if (hasOneDollar || paymentMethod === "online") {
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
    } else {
      // Pay on Delivery
      try {
        await createOrders(false);
      } catch (error: any) {
        console.error("POD Order creation failed", error);
        setCheckoutError(error?.message || "Failed to process order. Please try again.");
      }
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/60 backdrop-blur-[2px] z-[200]"
        />
      )}

        <motion.aside
        initial={{ x: "100%" }}
        animate={{ x: isOpen ? 0 : "100%" }}
        transition={{ type: "spring", damping: 25, stiffness: 200 }}
        className="fixed top-0 right-0 bottom-0 w-full sm:w-[400px] bg-white dark:bg-slate-900 text-slate-900 dark:text-white z-[250] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="bg-white dark:bg-slate-900 px-4 sm:px-8 py-4 sm:py-6 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
          <div className="flex flex-col">
            <h2 className="text-xl sm:text-2xl font-black italic tracking-tighter leading-none">Your Cart</h2>
            <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mt-1 sm:mt-2">{activeCart.length} unique items</span>
          </div>
          <button 
            onClick={onClose} 
            className="p-2 sm:p-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-2xl transition-all text-slate-500 active:scale-90"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6 sm:space-y-8 scrollbar-hide">
          {success ? (
            <div className="flex h-full flex-col items-center justify-center text-center animate-in zoom-in-95 duration-500">
              <motion.div
                initial={{ scale: 0, rotate: -45 }}
                animate={{ scale: 1, rotate: 0 }}
                className="mb-8 flex h-24 w-24 items-center justify-center rounded-3xl bg-gradient-to-br from-amber-400 to-amber-600 text-white shadow-lg shadow-amber-500/10"
              >
                <CheckCircle className="h-10 w-10" />
              </motion.div>
              <h3 className="text-3xl font-black italic tracking-tighter leading-tight mb-4">You're All Set!</h3>
              <p className="text-slate-500 dark:text-slate-400 font-bold text-sm mb-10 max-w-[280px] mx-auto uppercase tracking-wide">Your order has been shot to the vendor. Expect magic soon.</p>
              <button
                onClick={() => {
                  onClear();
                  onClose();
                  setActiveTab("orders");
                }}
                className="group flex items-center gap-3 px-10 py-4 bg-purple-600 hover:bg-purple-700 text-white rounded-full font-bold text-xs uppercase tracking-widest transition-all hover:shadow-[0_2px_10px_rgba(234,88,12,0.2)] active:scale-95 cursor-pointer"
              >
                Track My Orders
                <ChevronRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </button>
            </div>
          ) : activeCart.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center animate-in fade-in slide-in-from-bottom-8">
              <div className="w-24 sm:w-32 h-24 sm:h-32 bg-slate-50 dark:bg-slate-800 rounded-3xl flex items-center justify-center mb-6 sm:mb-8">
                <ShoppingBag className="w-10 sm:w-12 h-10 sm:h-12 text-slate-200 dark:text-slate-700" />
              </div>
              <h3 className="text-xl sm:text-2xl font-black italic tracking-tighter leading-none mb-3">Cart is Empty</h3>
              <p className="text-slate-400 dark:text-slate-500 mb-8 sm:mb-10 max-w-[240px] mx-auto text-[10px] sm:text-xs font-bold uppercase tracking-widest leading-loose">Go find something amazing on the marketplace.</p>
              <button 
                onClick={() => {
                  setActiveTab("market");
                  onClose();
                }}
                className="px-8 sm:px-10 py-4 bg-purple-600 hover:bg-purple-700 text-white rounded-full font-bold text-[10px] sm:text-xs uppercase tracking-widest transition-all hover:shadow-[0_2px_10px_rgba(234,88,12,0.2)] active:scale-95 cursor-pointer"
              >
                Start Shopping
              </button>
            </div>
          ) : (
            <>
              {/* 2-Day Cart Reservation Policy Banner */}
              <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/40 p-3.5 rounded-2xl flex items-center gap-3">
                <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                <div className="text-xs text-amber-900 dark:text-amber-200">
                  <span className="font-bold">2-Day Reservation Policy:</span> Items stay in your cart for 2 days (48 hours). After 2 days, unpurchased items automatically return to stock for other buyers to buy.
                </div>
              </div>

              {/* Product List */}
              <div className="space-y-4 sm:space-y-6">
                <div className="flex items-center justify-between">
                  <button 
                    onClick={() => setSelectedItemKeys(selectedItemKeys.length === activeCart.length ? [] : activeCart.map(getItemKey))}
                    className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest hover:text-amber-600 transition-colors"
                  >
                    {selectedItemKeys.length === activeCart.length ? "Deselect All" : "Select Everything"}
                  </button>
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Subtotal</span>
                </div>

                <div className="space-y-3 sm:space-y-4">
                  {activeCart.map((item, idx) => {
                    const key = getItemKey(item);
                    const isSelected = selectedItemKeys.includes(key);
                    const reservation = formatCartReservationRemaining(item, reservationNow);
                    return (
                      <motion.div 
                        layout
                        key={`cart-item-${key}-${idx}`} 
                        className={cn(
                          "flex gap-3 sm:gap-4 p-4 rounded-xl border transition-all",
                          isSelected 
                            ? "bg-white dark:bg-slate-900 border-slate-250 dark:border-slate-800 shadow-[0_1px_3px_rgba(0,0,0,0.05)]" 
                            : "opacity-40 border-slate-100 dark:border-slate-900 grayscale"
                        )}
                      >
                        <div className="flex items-center pr-1.5">
                          <button 
                            onClick={() => toggleSelection(key)}
                            className={cn(
                              "w-5 h-5 rounded-md border-2 transition-all flex items-center justify-center",
                              isSelected ? "bg-purple-600 border-purple-600 text-white" : "border-slate-300 dark:border-zinc-700"
                            )}
                          >
                            {isSelected && <div className="w-2 h-2 rounded-sm bg-white" />}
                          </button>
                        </div>
                        <div className="w-16 sm:w-20 h-16 sm:h-20 bg-white dark:bg-slate-900 rounded-2xl overflow-hidden shadow-sm shrink-0 border border-slate-150 dark:border-zinc-800">
                          <img 
                            src={resolveSafeImageSrc(item.imageUrl, "/placeholder-product.png")} 
                            alt={item.name}
                            className="w-full h-full object-cover"
                            onError={(e) => handleSafeImageError(e, { localFallback: "/placeholder-product.png", fallbackLabel: item.name })}
                            referrerPolicy="no-referrer"
                          />
                        </div>
                        <div className="flex-1 flex flex-col justify-between">
                          <div className="flex justify-between items-start gap-2">
                            <div>
                              <h4 className="text-[13px] sm:text-sm font-black text-slate-900 dark:text-white line-clamp-1 italic tracking-tighter leading-none pt-1">
                                {item.name}
                              </h4>
                              {item.menuItemName && (
                                <p className="text-[10px] text-purple-600 dark:text-purple-400 font-bold mt-1 uppercase tracking-widest">{item.menuItemName}</p>
                              )}
                              {item.formResponses?.target && (
                                <p className="text-[9px] text-slate-400 dark:text-slate-500 font-mono mt-0.5 uppercase">Target: {item.formResponses.target}</p>
                              )}
                              <div className={cn(
                                "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold mt-1 w-fit",
                                reservation.isUrgent
                                  ? "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400"
                                  : "bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400"
                              )}>
                                <Clock className="w-2.5 h-2.5 shrink-0" />
                                <span>Reserved · {reservation.label}</span>
                              </div>
                            </div>
                            <span className="text-[13px] sm:text-sm font-black text-slate-900 dark:text-white whitespace-nowrap">
                              ₦{(item.price * item.quantity).toLocaleString()}
                            </span>
                          </div>
                          
                          {(() => {
                            const maxStock = resolveAvailableStockForCartItem(item, products, oneDollarListings);
                            const isAtMaxStock = maxStock !== undefined && item.quantity >= maxStock;
                            return (
                              <div className="flex items-center gap-4 mt-2">
                                <div className="flex items-center bg-slate-50 dark:bg-slate-805 rounded-lg p-0.5 shadow-sm border border-slate-300 dark:border-zinc-700">
                                  <button 
                                    type="button"
                                    onClick={() => onUpdateQuantity(item.productId, -1, item.menuItemId, item.ticketTierId, item.isOneDollar)}
                                    className="w-6 h-6 flex items-center justify-center text-slate-500 hover:text-purple-600 transition-colors"
                                    title="Decrease quantity"
                                  >
                                    <Minus className="w-2.5 h-2.5" />
                                  </button>
                                  <span className="w-6 text-center text-xs font-bold text-slate-900 dark:text-white">{item.quantity}</span>
                                  <button 
                                    type="button"
                                    disabled={isAtMaxStock}
                                    onClick={() => onUpdateQuantity(item.productId, 1, item.menuItemId, item.ticketTierId, item.isOneDollar)}
                                    className={cn(
                                      "w-6 h-6 flex items-center justify-center transition-colors",
                                      isAtMaxStock
                                        ? "text-slate-300 dark:text-zinc-600 cursor-not-allowed opacity-40"
                                        : "text-slate-500 hover:text-purple-600"
                                    )}
                                    title={isAtMaxStock ? `Inventory limit reached (${maxStock} available)` : "Increase quantity"}
                                  >
                                    <Plus className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                                {isAtMaxStock && (
                                  <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                    Max ({maxStock})
                                  </span>
                                )}
                                <button 
                                  type="button"
                                  onClick={() => onRemove(item.productId, item.menuItemId, item.ticketTierId, item.isOneDollar)}
                                  className="text-xs text-slate-500 dark:text-slate-400 hover:text-red-600 hover:underline transition-colors font-semibold flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-slate-400" /> Delete
                                </button>
                              </div>
                            );
                          })()}
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </div>

              {/* Checkout Options */}
              <div className="space-y-6 sm:space-y-8 pb-36 sm:pb-40">
                 <div>
                    <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4">
                      {hasService ? "Service Fulfillment" : "Fulfillment Mode"}
                    </h3>
                    <div className="grid grid-cols-2 gap-2 sm:gap-3">
                      {hasService ? (
                        <>
                          {(selectedItems.find(item => item.type === "service")?.deliveryOptions?.pickup ?? true) && (
                            <button
                              onClick={() => setDeliveryType("pickup")}
                              className={cn(
                                "flex flex-col items-center gap-2 p-3.5 rounded-2xl border transition-all group cursor-pointer",
                                deliveryType === "pickup" ? "border-orange-500 bg-orange-50/20 dark:bg-orange-950/20 text-orange-600 dark:text-orange-400 font-bold" : "border-slate-200 dark:border-zinc-800 text-slate-500 hover:border-slate-300 dark:hover:border-zinc-700"
                              )}
                            >
                              <Building className={cn("w-4 h-4 transition-transform group-hover:scale-105", deliveryType === "pickup" ? "text-orange-600 dark:text-orange-400" : "text-slate-400")} />
                              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-widest text-center">Physical Meetup</span>
                            </button>
                          )}
                          {(selectedItems.find(item => item.type === "service")?.deliveryOptions?.delivery ?? false) && (
                            <button
                              onClick={() => setDeliveryType("delivery")}
                              className={cn(
                                "flex flex-col items-center gap-2 p-3.5 rounded-2xl border transition-all group cursor-pointer",
                                deliveryType === "delivery" ? "border-orange-500 bg-orange-50/20 dark:bg-orange-950/20 text-orange-600 dark:text-orange-400 font-bold" : "border-slate-200 dark:border-zinc-800 text-slate-500 hover:border-slate-300 dark:hover:border-zinc-700"
                              )}
                            >
                              <Truck className={cn("w-4 h-4 transition-transform group-hover:scale-105", deliveryType === "delivery" ? "text-orange-600 dark:text-orange-400" : "text-slate-400")} />
                              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-widest text-center">Home Delivery</span>
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => setDeliveryType("pickup")}
                            className={cn(
                              "flex flex-col items-center gap-2 p-3.5 rounded-2xl border transition-all group cursor-pointer",
                              deliveryType === "pickup" ? "border-orange-500 bg-orange-50/20 dark:bg-orange-950/20 text-orange-600 dark:text-orange-400 font-bold" : "border-slate-200 dark:border-zinc-800 text-slate-500 hover:border-slate-300 dark:hover:border-zinc-700"
                            )}
                          >
                            <Building className={cn("w-4 h-4 transition-transform group-hover:scale-105", deliveryType === "pickup" ? "text-orange-600 dark:text-orange-400" : "text-slate-400")} />
                            <span className="text-[10px] sm:text-xs font-bold uppercase tracking-widest">Pickup</span>
                          </button>
                          {!hasEvent && (
                            <button
                              onClick={() => setDeliveryType("delivery")}
                              className={cn(
                                "flex flex-col items-center gap-2 p-3.5 rounded-2xl border transition-all group cursor-pointer",
                                deliveryType === "delivery" ? "border-orange-500 bg-orange-50/20 dark:bg-orange-950/20 text-orange-600 dark:text-orange-400 font-bold" : "border-slate-200 dark:border-zinc-800 text-slate-500 hover:border-slate-300 dark:hover:border-zinc-700"
                              )}
                            >
                              <Truck className={cn("w-4 h-4 transition-transform group-hover:scale-105", deliveryType === "delivery" ? "text-orange-600 dark:text-orange-400" : "text-slate-400")} />
                              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-widest">Ship to Me</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                 </div>
 
                 <div>
                    <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4">Payment Selection</h3>
                    <div className="grid grid-cols-2 gap-2 sm:gap-3">
                      <button
                        onClick={() => setPaymentMethod("online")}
                        className={cn(
                          "flex flex-col items-center gap-2 p-3.5 rounded-2xl border transition-all group cursor-pointer",
                          hasOneDollar && "col-span-2",
                          paymentMethod === "online" ? "border-orange-500 bg-orange-50/20 dark:bg-orange-950/20 text-orange-600 dark:text-orange-400 font-bold" : "border-slate-200 dark:border-zinc-800 text-slate-500 hover:border-slate-300 dark:hover:border-zinc-700"
                        )}
                      >
                        <CreditCard className={cn("w-4 h-4 transition-transform group-hover:scale-105", paymentMethod === "online" ? "text-orange-600 dark:text-orange-400" : "text-slate-400")} />
                        <span className="text-[10px] sm:text-xs font-bold uppercase tracking-widest">Paystack (Escrow)</span>
                      </button>
                      {!hasOneDollar && (hasService ? (
                        <button
                          onClick={() => setPaymentMethod("physical")}
                          className={cn(
                            "flex flex-col items-center gap-2 p-3.5 rounded-2xl border transition-all group cursor-pointer",
                            paymentMethod === "physical" ? "border-orange-500 bg-orange-50/20 dark:bg-orange-950/20 text-orange-600 dark:text-orange-400 font-bold" : "border-slate-200 dark:border-zinc-800 text-slate-500 hover:border-slate-300 dark:hover:border-zinc-700"
                          )}
                        >
                          <Wallet className={cn("w-4 h-4 transition-transform group-hover:scale-105", paymentMethod === "physical" ? "text-orange-600 dark:text-orange-400" : "text-slate-400")} />
                          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-widest text-center">Physical Payments</span>
                        </button>
                      ) : (
                        !hasEvent && (
                          <button
                            onClick={() => setPaymentMethod("pod")}
                            className={cn(
                              "flex flex-col items-center gap-2 p-3.5 rounded-2xl border transition-all group cursor-pointer",
                              paymentMethod === "pod" ? "border-orange-500 bg-orange-50/20 dark:bg-orange-950/20 text-orange-600 dark:text-orange-400 font-bold" : "border-slate-200 dark:border-zinc-800 text-slate-500 hover:border-slate-300 dark:hover:border-zinc-700"
                            )}
                          >
                            <Wallet className={cn("w-4 h-4 transition-transform group-hover:scale-105", paymentMethod === "pod" ? "text-orange-600 dark:text-orange-400" : "text-slate-400")} />
                            <span className="text-[10px] sm:text-xs font-bold uppercase tracking-widest">On Delivery</span>
                          </button>
                        )
                      ))}
                    </div>
                 </div>

                 {/* Buyer Contact Phone & Delivery Address */}
                 <div className="space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                        <Phone className="w-3 h-3 text-purple-600" />
                        Buyer Contact &amp; Address
                      </h3>
                      {resolveUserPhone(currentUser) && (
                        <button
                          type="button"
                          onClick={() => {
                            const pPhone = resolveUserPhone(currentUser);
                            const pAddr = resolveUserDeliveryAddress(currentUser);
                            if (pPhone) setBuyerPhoneInput(pPhone);
                            if (pAddr) setDeliveryAddressInput(pAddr);
                          }}
                          className="text-[10px] font-bold text-purple-600 dark:text-purple-400 hover:underline bg-transparent border-none p-0 cursor-pointer"
                        >
                          Use Profile Info
                        </button>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                        Phone Number *
                      </label>
                      <input
                        type="tel"
                        value={buyerPhoneInput}
                        onChange={(e) => setBuyerPhoneInput(e.target.value)}
                        placeholder="e.g. 08012345678"
                        className="w-full h-9 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold outline-none focus:border-purple-500"
                      />
                    </div>

                    {deliveryType === "delivery" && (
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-purple-600" />
                          Delivery Address *
                        </label>
                        <textarea
                          rows={2}
                          value={deliveryAddressInput}
                          onChange={(e) => setDeliveryAddressInput(e.target.value)}
                          placeholder="Hostel / Block / Room No, Faculty or Campus Landmark..."
                          className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium outline-none focus:border-purple-500 resize-none"
                        />
                      </div>
                    )}

                    <label className="flex items-center gap-2 text-[10px] font-medium text-slate-500 dark:text-slate-400 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={saveContactToProfile}
                        onChange={(e) => setSaveContactToProfile(e.target.checked)}
                        className="rounded border-slate-300 text-purple-600 focus:ring-purple-500"
                      />
                      <span>Save contact &amp; address to profile</span>
                    </label>
                 </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Summary */}
        {activeCart.length > 0 && !success && (
          <div className="bg-slate-50 dark:bg-slate-950 p-6 shadow-md border-t border-slate-200 dark:border-zinc-800">
            <div className="space-y-2 mb-6">
              <div className="flex justify-between items-center text-sm">
                <span className="text-slate-500 dark:text-zinc-400">Selected Subtotal:</span>
                <span className="font-bold text-slate-900 dark:text-white">₦{subtotal.toLocaleString()}</span>
              </div>
              {deliveryType === "delivery" && (
                <div className="p-2.5 bg-purple-50/50 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-900/30 rounded-xl space-y-1">
                  <div className="flex justify-between items-center text-sm">
                    <div>
                      <span className="text-slate-700 dark:text-zinc-200 font-bold block">Campus Delivery Fee</span>
                      <span className="text-[10px] text-purple-600 dark:text-purple-400 font-medium">
                        {isDeferredOnlineDelivery ? "Payment unlocks after courier accepts dispatch" : "Billed upon seller logistics booking"}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-amber-600 dark:text-amber-400 bg-amber-100/70 dark:bg-amber-950/40 px-2 py-0.5 rounded-full">
                      Pending Assignment
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                    {isDeferredOnlineDelivery
                      ? "* Online Paystack payment unlocks once seller picks a delivery company and the courier accepts so item total, delivery fee, and Paystack fee are paid once."
                      : "* The exact delivery fee is determined when the seller accepts your order and books an official campus courier."}
                  </p>
                </div>
              )}
              {isImmediatePaystack && paystackFeeEstimate > 0 && (
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 dark:text-zinc-400">Paystack Processing Fee:</span>
                  <span className="font-bold text-slate-900 dark:text-white">₦{paystackFeeEstimate.toLocaleString()}</span>
                </div>
              )}
              <div className="flex justify-between items-center pt-3 border-t border-slate-200 dark:border-zinc-800">
                <div>
                  <span className="text-slate-900 dark:text-white font-bold block">
                    {isDeferredOnlineDelivery ? "Items Subtotal (Pay Later):" : "Checkout Total:"}
                  </span>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">
                    {isDeferredOnlineDelivery ? "Awaits delivery fee + Paystack fee" : "Items Subtotal + Fees"}
                  </span>
                </div>
                <span className="text-2xl font-black text-purple-600 dark:text-purple-400 tracking-tight">₦{total.toLocaleString()}</span>
              </div>
            </div>

            {checkoutError && (
              <div
                role="alert"
                className="mb-3 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 flex items-start gap-2 text-xs text-red-700 dark:text-red-300 font-semibold"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{checkoutError}</span>
              </div>
            )}

            <button
              onClick={handleCheckout}
              disabled={loading || selectedItems.length === 0}
              className={cn(
                "w-full h-11 bg-purple-600 hover:bg-purple-700 active:bg-purple-800 text-white rounded-xl font-bold text-xs sm:text-sm uppercase tracking-widest transition-all flex items-center justify-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed hover:shadow-lg hover:shadow-purple-500/10 cursor-pointer",
                loading && "animate-pulse"
              )}
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-slate-900" />
                  Encrypting...
                </>
              ) : (
                <>
                  {isDeferredOnlineDelivery
                    ? "Place Order (Await Delivery Fee)"
                    : isImmediatePaystack
                      ? `Pay ₦${total.toLocaleString()} via Paystack`
                      : "Finalize Checkout"}
                </>
              )}
            </button>
            <div className="flex items-center justify-center gap-2 mt-4 sm:mt-6">
               <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
               <p className="text-[9px] sm:text-[10px] text-slate-400 font-bold uppercase tracking-widest">
                  Secure Encryption Active
               </p>
            </div>
          </div>
        )}
      </motion.aside>
    </AnimatePresence>
  );
}
