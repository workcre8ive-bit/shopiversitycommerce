import { collection, doc, getDoc, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { formatProductPickupAddress, formatSellerDeliverySchedule, getOrderDeliveryPin, getOrderSellerHandoverPin } from "../lib/utils";
import { DEFAULT_PUBLIC_WEBSITE_ORIGIN, resolvePublicWebsiteOrigin } from "../../shared/emailTemplates";
import { calculateCombinedOrderPricing } from "../../shared/pricingFees";

function getSafeWebsiteOrigin(): string {
  const candidate = typeof window !== "undefined" ? window.location.origin : undefined;
  return resolvePublicWebsiteOrigin(candidate, DEFAULT_PUBLIC_WEBSITE_ORIGIN);
}

export interface OrderEmailPartyContext {
  orderId: string;
  order: any;
  buyerEmail?: string | null;
  sellerEmail?: string | null;
  logisticsEmail?: string | null;
}

function normalizeEmail(value?: string | null): string {
  if (!value || typeof value !== "string") return "";
  const trimmed = value.trim().toLowerCase();
  return trimmed.includes("@") ? trimmed : "";
}

function extractEmailFromDoc(data?: Record<string, any> | null): string {
  if (!data) return "";
  for (const key of ["email", "companyEmail", "contactEmail", "businessEmail", "ownerEmail"]) {
    const clean = normalizeEmail(data[key]);
    if (clean) return clean;
  }
  return "";
}

function resolveAddressesForOrder(order: any): { pickupAddress: string; deliveryAddress: string } {
  const pickupAddress = formatProductPickupAddress(order) || "";
  const rawDelivery =
    (typeof order?.deliveryAddress === "string" && order.deliveryAddress.trim()) ||
    (typeof order?.buyerAddress === "string" && order.buyerAddress.trim()) ||
    (typeof order?.address === "string" && order.address.trim()) ||
    "";
  const deliveryAddress =
    rawDelivery &&
    rawDelivery.toLowerCase() !== "n/a" &&
    rawDelivery.toLowerCase() !== "campus deliveries" &&
    rawDelivery.toLowerCase() !== "campus hostel/department"
      ? rawDelivery
      : rawDelivery;
  return { pickupAddress, deliveryAddress };
}

/**
 * Resolve a user's email address from direct value first, then Firestore `users/{userId}`.
 */
export async function resolveUserEmail(
  directEmail?: string | null,
  userId?: string | null
): Promise<string> {
  const cleanDirect = normalizeEmail(directEmail);
  if (cleanDirect) return cleanDirect;
  if (!userId) return "";

  try {
    const snap = await getDoc(doc(db, "users", userId));
    if (snap.exists()) {
      return extractEmailFromDoc(snap.data());
    }
  } catch (err) {
    console.warn("[EMAIL RESOLVE] Unable to look up user email:", userId, err);
  }
  return "";
}

/**
 * Resolve a logistics company's email address from direct value, `logistics_companies/{id}`,
 * alternate `userId`/`id`/`companyName` matches in `logistics_companies`, or `users/{id}`.
 */
export async function resolveLogisticsEmail(
  directEmail?: string | null,
  logisticsId?: string | null,
  logisticsName?: string | null
): Promise<string> {
  const cleanDirect = normalizeEmail(directEmail);
  if (cleanDirect) return cleanDirect;

  if (logisticsId && logisticsId !== "outsourced") {
    try {
      const logSnap = await getDoc(doc(db, "logistics_companies", logisticsId));
      if (logSnap.exists()) {
        const logEmail = extractEmailFromDoc(logSnap.data());
        if (logEmail) return logEmail;
      }
    } catch (err) {
      console.warn("[EMAIL RESOLVE] Unable to look up logistics_companies doc:", logisticsId, err);
    }

    try {
      const qByUserId = query(
        collection(db, "logistics_companies"),
        where("userId", "==", logisticsId),
        limit(1)
      );
      const snapByUserId = await getDocs(qByUserId);
      if (!snapByUserId.empty) {
        const logEmail = extractEmailFromDoc(snapByUserId.docs[0].data());
        if (logEmail) return logEmail;
      }
    } catch {}

    const fallbackUserEmail = await resolveUserEmail(null, logisticsId);
    if (fallbackUserEmail) return fallbackUserEmail;
  }

  if (logisticsName && typeof logisticsName === "string" && logisticsName.trim()) {
    try {
      const qByName = query(
        collection(db, "logistics_companies"),
        where("companyName", "==", logisticsName.trim()),
        limit(1)
      );
      const snapByName = await getDocs(qByName);
      if (!snapByName.empty) {
        const logEmail = extractEmailFromDoc(snapByName.docs[0].data());
        if (logEmail) return logEmail;
      }
    } catch {}
  }

  return "";
}

export interface SendOrderStatusPayload {
  orderId: string;
  recipientEmail?: string;
  recipientUserId?: string;
  recipientRole?: "buyer" | "seller" | "logistics";
  recipientName?: string;
  buyerName?: string;
  sellerName?: string;
  logisticsName?: string;
  productName?: string;
  quantity?: number;
  totalPrice?: number;
  paymentMethod?: string;
  deliveryType?: string;
  pickupAddress?: string;
  deliveryAddress?: string;
  status: string;
  statusTitle: string;
  statusMessage: string;
  deliveryOtp?: string;
  pinLabel?: string;
  pinStage?: "seller_handover" | "buyer_delivery";
  ctaLabel?: string;
  ctaUrl?: string;
  appOrigin?: string;
  idempotencyKey?: string;
}

async function postOrderStatusEmail(
  payload: SendOrderStatusPayload
): Promise<{ success: boolean; email?: string; message?: string }> {
  const cleanEmail = normalizeEmail(payload.recipientEmail);
  if (!cleanEmail && !payload.recipientUserId) {
    return { success: false, message: "No courier email address is configured." };
  }

  const publicOrigin = getSafeWebsiteOrigin();
  const body = JSON.stringify({
    ...payload,
    appOrigin: payload.appOrigin || publicOrigin,
    recipientEmail: cleanEmail || undefined
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch("/api/send-order-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success !== false) {
        return { success: true, email: cleanEmail || undefined, message: data?.message };
      }
      if (attempt === 0 && (res.status >= 500 || res.status === 429)) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      const msg = data?.message || data?.error || res.statusText || "Failed to send email.";
      console.warn(
        `[EMAIL NOTICE] Order lifecycle email dispatch issue (${payload.recipientRole || "user"} / ${payload.orderId}):`,
        msg
      );
      return { success: false, email: cleanEmail || undefined, message: msg };
    } catch (err: any) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      console.warn("[EMAIL NOTICE] Order lifecycle email dispatch failed:", err);
      return { success: false, email: cleanEmail || undefined, message: err?.message || "Email dispatch failed." };
    }
  }
  return { success: false, email: cleanEmail || undefined, message: "Email dispatch failed." };
}

export async function dispatchOrderStatusEmail(payload: SendOrderStatusPayload): Promise<void> {
  await postOrderStatusEmail(payload);
}

export async function dispatchReceiptEmail(params: {
  orderId: string;
  recipientEmail?: string;
  recipientName?: string;
  order: any;
}): Promise<void> {
  const cleanEmail = normalizeEmail(params.recipientEmail);
  if (!cleanEmail) return;

  const body = JSON.stringify({
    orderId: params.orderId,
    recipientEmail: cleanEmail,
    recipientName: params.recipientName || params.order?.buyerName || "Customer",
    order: params.order
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch("/api/send-receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body
      });
      if (res.ok) return;
      if (attempt === 0 && (res.status >= 500 || res.status === 429)) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      const data = await res.json().catch(() => null);
      console.warn("[EMAIL NOTICE] Receipt email dispatch issue:", data?.message || data?.error || res.statusText);
      return;
    } catch (err) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      console.warn("[EMAIL NOTICE] Receipt email dispatch failed:", err);
    }
  }
}

/**
 * Stage 1: Buyer places an order -> Email Buyer (+ Escrow Receipt if paid), Seller, and auto-booked Logistics Partner (if applicable).
 */
export async function notifyOrderPlaced(params: {
  orderId: string;
  order: any;
  buyerEmail?: string | null;
  sellerEmail?: string | null;
  logisticsPartner?: {
    id?: string;
    name?: string;
    email?: string | null;
    deliveryPrice?: number;
  } | null;
}): Promise<void> {
  const { orderId, order, logisticsPartner } = params;
  const displayOrderId = order?.uniqueOrderId || orderId;
  const isPaid = order?.paymentStatus === "paid";
  const buyerName = order?.buyerName || "Student Buyer";
  const sellerName = order?.sellerName || "Campus Merchant";
  const productName = order?.productName || "Campus Marketplace Order";
  const quantity = order?.quantity || 1;
  const totalPrice = Number(order?.totalPrice || 0);
  const publicOrigin = getSafeWebsiteOrigin();

  const { pickupAddress, deliveryAddress } = resolveAddressesForOrder(order);

  const [buyerEmail, sellerEmail, logisticsEmail] = await Promise.all([
    resolveUserEmail(params.buyerEmail || order?.buyerEmail, order?.buyerId),
    resolveUserEmail(params.sellerEmail || order?.sellerEmail, order?.sellerId),
    logisticsPartner?.id
      ? resolveLogisticsEmail(logisticsPartner.email || order?.logisticsEmail, logisticsPartner.id, logisticsPartner.name || order?.logisticsName)
      : Promise.resolve("")
  ]);

  const tasks: Promise<void>[] = [];

  if (buyerEmail || order?.buyerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: buyerEmail,
        recipientUserId: order?.buyerId,
        recipientRole: "buyer",
        recipientName: buyerName,
        buyerName,
        sellerName,
        productName,
        quantity,
        totalPrice,
        paymentMethod: order?.paymentMethod,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: isPaid
          ? "Payment Secured & Placed"
          : order?.awaitingLogisticsBeforePayment
            ? "Awaiting Seller Delivery Assignment"
            : "Order Placed",
        statusTitle: isPaid
          ? "Order Placed and Payment Secured in Escrow"
          : order?.awaitingLogisticsBeforePayment
            ? "Order Placed — Payment Opens Once Seller Picks Delivery"
            : "Order Placed Successfully",
        statusMessage: isPaid
          ? `Thank you for your order (${displayOrderId}). Your payment of NGN ${totalPrice.toLocaleString()} is secured in SHOPIVERSITY Escrow. Merchant ${sellerName} has been notified to review and prepare your item.`
          : order?.awaitingLogisticsBeforePayment
            ? `Thank you for your order (${displayOrderId}) for "${productName}" (x${quantity}). Because you selected online payment with delivery, checkout payment unlocks once ${sellerName} selects a delivery company so the item subtotal, delivery fee, and Paystack fee can be paid together in one transaction.`
            : `Thank you for your order (${displayOrderId}) for "${productName}" (x${quantity}). Merchant ${sellerName} has been notified to accept and fulfill your order.`,
        ctaLabel: "Track Order on Website",
        ctaUrl: `${publicOrigin}/?tab=orders&order=${encodeURIComponent(orderId)}`,
        idempotencyKey: isPaid ? `order_paid_${orderId}_buyer` : `order_placed_${orderId}_buyer`
      })
    );

    if (isPaid && buyerEmail) {
      tasks.push(
        dispatchReceiptEmail({
          orderId,
          recipientEmail: buyerEmail,
          recipientName: buyerName,
          order: {
            ...order,
            uniqueOrderId: displayOrderId,
            sellerName
          }
        })
      );
    }
  }

  if (sellerEmail || order?.sellerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: sellerEmail,
        recipientUserId: order?.sellerId,
        recipientRole: "seller",
        recipientName: sellerName,
        buyerName,
        sellerName,
        productName,
        quantity,
        totalPrice,
        paymentMethod: order?.paymentMethod,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: "New Order Received",
        statusTitle: `New Order Received for "${productName}"`,
        statusMessage: `${buyerName} placed order ${displayOrderId} for "${productName}" (x${quantity}) totaling NGN ${totalPrice.toLocaleString()}. Please open your Seller Dashboard to accept and process this order.`,
        ctaLabel: "Review & Accept Order in Dashboard",
        ctaUrl: `${publicOrigin}/?tab=seller&order=${encodeURIComponent(orderId)}`,
        idempotencyKey: isPaid ? `order_paid_${orderId}_seller` : `order_received_${orderId}_seller`
      })
    );
  }

  if (logisticsPartner?.id && (logisticsEmail || logisticsPartner.id)) {
    const logisticsName = logisticsPartner.name || "Logistics Partner";
    const feeText = logisticsPartner.deliveryPrice
      ? ` (Delivery Fee: NGN ${Number(logisticsPartner.deliveryPrice).toLocaleString()})`
      : "";
    const sellerDeliverySchedule = formatSellerDeliverySchedule(order, "Within 1 Day (Set by Seller)");
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: logisticsEmail,
        recipientUserId: logisticsPartner.id,
        recipientRole: "logistics",
        recipientName: logisticsName,
        buyerName,
        sellerName,
        logisticsName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType || "delivery",
        pickupAddress,
        deliveryAddress,
        status: "Dispatch Request Received",
        statusTitle: `New Delivery Dispatch Request (${displayOrderId})`,
        statusMessage: `A new order "${productName}" (x${quantity}) from ${sellerName} to ${buyerName} has been assigned to ${logisticsName}${feeText}. Scheduled Delivery Day (Set by Seller): ${sellerDeliverySchedule}. Pickup: ${pickupAddress || "Check Logistics Hub"} | Dropoff: ${deliveryAddress || "Check Logistics Hub"}. Open your Logistics Hub to review and accept this delivery.`,
        ctaLabel: "Review & Accept Delivery in Hub",
        ctaUrl: `${publicOrigin}/?tab=logistics&order=${encodeURIComponent(orderId)}`,
        idempotencyKey: isPaid ? `logistics_paid_${orderId}_${logisticsPartner.id}` : `logistics_booked_${orderId}_${logisticsPartner.id}`
      })
    );
  }

  await Promise.all(tasks);
}

/**
 * Stage 2 & Pickup/Completion transitions from Seller Dashboard -> Email Buyer, Seller, and Logistics Company (when applicable).
 */
export async function notifySellerOrderUpdate(params: {
  orderId: string;
  order: any;
  targetStatus: string;
  sellerDisplayName?: string | null;
  sellerEmail?: string | null;
}): Promise<void> {
  const { orderId, order, targetStatus } = params;
  const normalized = targetStatus.trim().toLowerCase();

  if (normalized === "completed" || normalized === "paid") {
    await notifyOrderCompleted({
      orderId,
      order,
      sellerEmail: params.sellerEmail
    });
    return;
  }

  const displayOrderId = order?.uniqueOrderId || orderId;
  const buyerName = order?.buyerName || "Customer";
  const sellerName = params.sellerDisplayName || order?.sellerName || "Campus Merchant";
  const productName = order?.productName || "Campus Order";
  const quantity = order?.quantity || 1;
  const totalPrice = Number(order?.totalPrice || 0);

  const { pickupAddress, deliveryAddress } = resolveAddressesForOrder(order);

  const [buyerEmail, sellerEmail, logisticsEmail] = await Promise.all([
    resolveUserEmail(order?.buyerEmail, order?.buyerId),
    resolveUserEmail(params.sellerEmail || order?.sellerEmail, order?.sellerId),
    order?.logisticsId && order?.logisticsId !== "outsourced"
      ? resolveLogisticsEmail(order?.logisticsEmail, order?.logisticsId, order?.logisticsName)
      : Promise.resolve("")
  ]);

  if (normalized === "cancelled") {
    void syncUnpaidOrdersForReminders(
      [{ ...order, id: orderId, status: "cancelled" }],
      buyerEmail || undefined,
      buyerName
    );
  }

  let buyerTitle = "Order Status Updated";
  let buyerMessage = `Your order ${displayOrderId} for "${productName}" has been updated to ${targetStatus}.`;
  let sellerTitle = `Order ${displayOrderId} Updated`;
  let sellerMessage = `You updated order ${displayOrderId} for "${productName}" to ${targetStatus}.`;

  if (normalized === "accepted") {
    buyerTitle = "Seller Accepted Your Order";
    buyerMessage = `${sellerName} has accepted your order (${displayOrderId}) for "${productName}" (x${quantity}) and is preparing it for ${
      order?.deliveryType === "pickup" ? "campus pickup" : "logistics dispatch"
    }.`;
    sellerTitle = `Order ${displayOrderId} Accepted`;
    sellerMessage = `You accepted order ${displayOrderId} for "${productName}" (x${quantity}) from ${buyerName}. ${
      order?.deliveryType === "pickup"
        ? "Mark the order ready when prepared for buyer pickup."
        : "Prepare the package and book or hand over to your campus logistics courier."
    }`;
  } else if (
    normalized === "start_dispatch" ||
    normalized === "out_for_delivery" ||
    normalized === "out to pickup station"
  ) {
    buyerTitle = "Order Dispatched to Pickup Point";
    buyerMessage = `${sellerName} has dispatched "${productName}" to the designated campus pickup location. Confirm receipt on your Order Tracking page upon collection.`;
    sellerTitle = `Pickup Dispatch Started (${displayOrderId})`;
    sellerMessage = `You marked "${productName}" as en route to the campus pickup point for ${buyerName}.`;
  } else if (normalized === "ready for pickup" || normalized === "ready_for_pickup") {
    buyerTitle = "Order Ready for Pickup";
    buyerMessage = `Your order (${displayOrderId}) for "${productName}" is now ready for pickup from ${sellerName}. Confirm package collection on your Order Tracking page.`;
    sellerTitle = `Order Marked Ready for Pickup (${displayOrderId})`;
    sellerMessage = `"${productName}" is marked ready for pickup by ${buyerName}.`;
  } else if (normalized === "cancelled") {
    buyerTitle = "Order Cancelled";
    buyerMessage = `Your order (${displayOrderId}) for "${productName}" has been cancelled. If you paid via online escrow, your refund will be processed to your original payment method.`;
    sellerTitle = `Order ${displayOrderId} Cancelled`;
    sellerMessage = `Order ${displayOrderId} for "${productName}" has been marked cancelled.`;
  } else if (normalized === "delivered" || normalized === "order delivered") {
    await notifyOrderReachedBuyer({
      orderId,
      order,
      logisticsName: order?.logisticsName || sellerName,
      sellerEmail: params.sellerEmail
    });
    return;
  }

  const tasks: Promise<void>[] = [];

  if (buyerEmail || order?.buyerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: buyerEmail,
        recipientUserId: order?.buyerId,
        recipientRole: "buyer",
        recipientName: buyerName,
        buyerName,
        sellerName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: targetStatus,
        statusTitle: buyerTitle,
        statusMessage: buyerMessage,
        idempotencyKey: `seller_update_${orderId}_${normalized}_buyer`
      })
    );
  }

  if (sellerEmail || order?.sellerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: sellerEmail,
        recipientUserId: order?.sellerId,
        recipientRole: "seller",
        recipientName: sellerName,
        buyerName,
        sellerName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: targetStatus,
        statusTitle: sellerTitle,
        statusMessage: sellerMessage,
        idempotencyKey: `seller_update_${orderId}_${normalized}_seller`
      })
    );
  }

  if (normalized === "cancelled" && order?.logisticsId && order.logisticsId !== "outsourced" && (logisticsEmail || order.logisticsId)) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: logisticsEmail,
        recipientUserId: order.logisticsId,
        recipientRole: "logistics",
        recipientName: order?.logisticsName || "Logistics Partner",
        buyerName,
        sellerName,
        logisticsName: order?.logisticsName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: "cancelled",
        statusTitle: `Delivery Cancelled (${displayOrderId})`,
        statusMessage: `Order ${displayOrderId} ("${productName}") has been cancelled by the merchant. No pickup is required.`,
        idempotencyKey: `seller_update_${orderId}_cancelled_logistics`
      })
    );
  }

  await Promise.all(tasks);
}

/**
 * Seller books a logistics partner -> Email Logistics Company, Buyer, and Seller.
 */
export async function notifyLogisticsBooked(params: {
  orderId: string;
  order: any;
  partner: {
    id?: string;
    companyName: string;
    email?: string | null;
    phoneNumber?: string;
  };
  logisticsPrice: number;
  timeline?: string;
  sellerName?: string;
}): Promise<void> {
  const { orderId, order, partner, logisticsPrice, timeline } = params;
  const displayOrderId = order?.uniqueOrderId || orderId;
  const buyerName = order?.buyerName || "Customer";
  const sellerName = params.sellerName || order?.sellerName || "Campus Merchant";
  const productName = order?.productName || "Campus Order";
  const quantity = order?.quantity || 1;
  const itemSubtotal =
    Number(order?.itemSubtotal) > 0
      ? Number(order.itemSubtotal)
      : Math.max(0, Number(order?.totalPrice || 0) - Number(order?.deliveryFee || 0) - Number(order?.paystackFee || 0));
  const includePaystack = order?.paymentMethod === "online" && order?.paymentStatus !== "paid";
  const combinedPricing = calculateCombinedOrderPricing({
    itemSubtotal,
    deliveryFee: logisticsPrice,
    includePaystackFee: includePaystack,
  });
  const newTotalPrice = combinedPricing.totalPayable;

  const { pickupAddress, deliveryAddress } = resolveAddressesForOrder(order);

  const [buyerEmail, sellerEmail, logisticsEmail] = await Promise.all([
    resolveUserEmail(order?.buyerEmail, order?.buyerId),
    resolveUserEmail(order?.sellerEmail, order?.sellerId),
    partner.id && partner.id !== "outsourced"
      ? resolveLogisticsEmail(partner.email || order?.logisticsEmail, partner.id, partner.companyName)
      : Promise.resolve("")
  ]);

  const tasks: Promise<void>[] = [];

  const sellerSchedule = formatSellerDeliverySchedule(
    {
      ...order,
      ...(timeline ? { logisticsEstimatedDeliveryTimeline: timeline } : {}),
    },
    "Within 1 Day (Set by Seller)"
  );

  if (partner.id && partner.id !== "outsourced" && (logisticsEmail || partner.id)) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: logisticsEmail,
        recipientUserId: partner.id,
        recipientRole: "logistics",
        recipientName: partner.companyName,
        buyerName,
        sellerName,
        logisticsName: partner.companyName,
        productName,
        quantity,
        totalPrice: newTotalPrice,
        deliveryType: order?.deliveryType || "delivery",
        pickupAddress,
        deliveryAddress,
        status: "Dispatch Request Sent",
        statusTitle: `New Delivery Dispatch Booking (${displayOrderId})`,
        statusMessage: `Merchant ${sellerName} has booked ${partner.companyName} to deliver "${productName}" (x${quantity}) to ${buyerName} (Gross Delivery Fee: NGN ${logisticsPrice.toLocaleString()}, Net 97.5% Payout after 2.5% Shopiversity fee: NGN ${combinedPricing.courierNetEarnings.toLocaleString()}). Scheduled Delivery Day (Set by Seller): ${sellerSchedule}. Pickup: ${pickupAddress || "See Hub"} | Dropoff: ${deliveryAddress || "See Hub"}. Please open your Logistics Hub to accept or decline this assignment.`,
        idempotencyKey: `logistics_booked_${orderId}_${partner.id}`
      })
    );
  }

  if (buyerEmail || order?.buyerId) {
    const publicOrigin = getSafeWebsiteOrigin();
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: buyerEmail,
        recipientUserId: order?.buyerId,
        recipientRole: "buyer",
        recipientName: buyerName,
        buyerName,
        sellerName,
        logisticsName: partner.companyName,
        productName,
        quantity,
        totalPrice: newTotalPrice,
        deliveryType: order?.deliveryType || "delivery",
        pickupAddress,
        deliveryAddress,
        status: includePaystack ? "Courier Acceptance Pending" : "Courier Booked",
        statusTitle: includePaystack
          ? `Courier Request Sent — Payment Unlocks Upon Acceptance (${displayOrderId})`
          : `Logistics Partner Booked for Order ${displayOrderId}`,
        statusMessage: includePaystack
          ? `${sellerName} sent a delivery request to "${partner.companyName}"${partner.phoneNumber ? ` (${partner.phoneNumber})` : ""} for "${productName}" (Delivery Fee: NGN ${logisticsPrice.toLocaleString()}). Online Paystack checkout will unlock automatically as soon as ${partner.companyName} accepts the dispatch request.`
          : `${sellerName} booked "${partner.companyName}"${partner.phoneNumber ? ` (${partner.phoneNumber})` : ""} for delivery of "${productName}" (Delivery Fee: NGN ${logisticsPrice.toLocaleString()}). Delivery Day (Set by Seller): ${sellerSchedule}.`,
        ctaLabel: "Track Order on Website",
        ctaUrl: `${publicOrigin}/?tab=orders&order=${encodeURIComponent(orderId)}`,
        idempotencyKey: `logistics_booked_${orderId}_${partner.id || partner.companyName}_buyer`
      })
    );
  }

  if (sellerEmail || order?.sellerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: sellerEmail,
        recipientUserId: order?.sellerId,
        recipientRole: "seller",
        recipientName: sellerName,
        buyerName,
        sellerName,
        logisticsName: partner.companyName,
        productName,
        quantity,
        totalPrice: newTotalPrice,
        deliveryType: order?.deliveryType || "delivery",
        pickupAddress,
        deliveryAddress,
        status: "Courier Booked",
        statusTitle: `Dispatch Request Sent to ${partner.companyName}`,
        statusMessage: `Your dispatch booking with ${partner.companyName} for "${productName}" (${displayOrderId}) has been sent. You will receive your Seller Handover PIN once the logistics company accepts.`,
        idempotencyKey: `logistics_booked_${orderId}_${partner.id || partner.companyName}_seller`
      })
    );
  }

  await Promise.all(tasks);
}

/**
 * Stage 3: Logistics Company accepts delivery job -> Email Seller (with Seller Handover PIN), Buyer, and Logistics Company.
 */
export async function notifyLogisticsAccepted(params: {
  orderId: string;
  order: any;
  logisticsCompany: {
    id: string;
    companyName: string;
    email?: string | null;
    phoneNumber?: string;
  };
  timeline: string;
  deliveryFee: number;
  sellerPin: string;
  deliveryPin?: string;
}): Promise<void> {
  const { orderId, order, logisticsCompany, timeline, deliveryFee, sellerPin } = params;
  const displayOrderId = order?.uniqueOrderId || orderId;
  const buyerName = order?.buyerName || "Customer";
  const sellerName = order?.sellerName || "Campus Merchant";
  const productName = order?.productName || "Campus Order";
  const quantity = order?.quantity || 1;
  const totalPrice = Number(order?.totalPrice || 0);
  const { pickupAddress, deliveryAddress } = resolveAddressesForOrder(order);
  const publicOrigin = getSafeWebsiteOrigin();

  const [buyerEmail, sellerEmail, logisticsEmail] = await Promise.all([
    resolveUserEmail(order?.buyerEmail, order?.buyerId),
    resolveUserEmail(order?.sellerEmail, order?.sellerId),
    resolveLogisticsEmail(logisticsCompany.email || order?.logisticsEmail, logisticsCompany.id, logisticsCompany.companyName)
  ]);

  const tasks: Promise<void>[] = [];

  const sellerDeliverySchedule = formatSellerDeliverySchedule(
    {
      ...order,
      ...(timeline ? { logisticsEstimatedDeliveryTimeline: timeline } : {}),
    },
    "Within 1 Day (Set by Seller)"
  );

  if (sellerEmail || order?.sellerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: sellerEmail,
        recipientUserId: order?.sellerId,
        recipientRole: "seller",
        recipientName: sellerName,
        buyerName,
        sellerName,
        logisticsName: logisticsCompany.companyName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType || "delivery",
        pickupAddress,
        deliveryAddress,
        status: "Logistics Accepted",
        statusTitle: "Logistics Company Accepted Dispatch Request",
        statusMessage: `${logisticsCompany.companyName} (${logisticsCompany.phoneNumber || "Courier"}) has accepted the delivery assignment for "${productName}" (x${quantity}) for your scheduled delivery day (${sellerDeliverySchedule}). Provide the Seller Handover PIN below to the rider upon pickup.`,
        deliveryOtp: sellerPin || getOrderSellerHandoverPin({ id: orderId, ...order }),
        pinLabel: "Seller Handover PIN (Give to Courier)",
        pinStage: "seller_handover",
        ctaLabel: "View Order & Handover PIN on Website",
        ctaUrl: `${publicOrigin}/?tab=seller&order=${encodeURIComponent(orderId)}`,
        idempotencyKey: `logistics_accepted_${orderId}_seller`
      })
    );
  }

  if (buyerEmail || order?.buyerId) {
    const needsOnlinePaymentUnlock =
      String(order?.paymentMethod || "").toLowerCase() === "online" &&
      order?.paymentStatus !== "paid" &&
      String(order?.deliveryType || "delivery").toLowerCase() !== "pickup" &&
      !order?.isOneDollar &&
      !order?.ticketTierId;
    const unlockPricing = calculateCombinedOrderPricing({
      itemSubtotal: Number(order?.itemSubtotal ?? Math.max(0, totalPrice - Number(deliveryFee || 0) - Number(order?.paystackFee || 0))),
      deliveryFee: Number(deliveryFee || order?.deliveryFee || 0),
      includePaystackFee: needsOnlinePaymentUnlock
    });
    const combinedPayTotal = needsOnlinePaymentUnlock ? unlockPricing.totalPayable : totalPrice;

    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: buyerEmail,
        recipientUserId: order?.buyerId,
        recipientRole: "buyer",
        recipientName: buyerName,
        buyerName,
        sellerName,
        logisticsName: logisticsCompany.companyName,
        productName,
        quantity,
        totalPrice: combinedPayTotal,
        deliveryType: order?.deliveryType || "delivery",
        pickupAddress,
        deliveryAddress,
        status: needsOnlinePaymentUnlock ? "Ready for Combined Online Payment" : "Logistics Accepted",
        statusTitle: needsOnlinePaymentUnlock
          ? `Courier Accepted — Pay Combined Total for ${displayOrderId}`
          : "Logistics Courier Accepted Your Delivery",
        statusMessage: needsOnlinePaymentUnlock
          ? `${logisticsCompany.companyName} (${logisticsCompany.phoneNumber || "Courier"}) accepted your delivery for "${productName}"! Combined Paystack Checkout is now unlocked: Items NGN ${unlockPricing.itemSubtotal.toLocaleString()} + Delivery NGN ${unlockPricing.deliveryFee.toLocaleString()} + Paystack Fee NGN ${unlockPricing.paystackFee.toLocaleString()} = NGN ${combinedPayTotal.toLocaleString()}. Note: Paystack processing fees are non-refundable.`
          : `${logisticsCompany.companyName} (${logisticsCompany.phoneNumber || "Courier"}) has accepted your delivery for "${productName}"! Delivery Day (Set by Seller): ${sellerDeliverySchedule}. Your delivery courier will send you a 6-digit Delivery PIN when out for doorstep delivery so you can verify receipt on Order Tracking.`,
        ctaLabel: needsOnlinePaymentUnlock ? "Pay Combined Total Now" : "Track Order on Website",
        ctaUrl: needsOnlinePaymentUnlock
          ? `${publicOrigin}/?tab=cart&order=${encodeURIComponent(orderId)}`
          : `${publicOrigin}/?tab=orders&order=${encodeURIComponent(orderId)}`,
        idempotencyKey: `logistics_accepted_${orderId}_buyer`
      })
    );
  }

  if (logisticsEmail || logisticsCompany.id) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: logisticsEmail,
        recipientUserId: logisticsCompany.id,
        recipientRole: "logistics",
        recipientName: logisticsCompany.companyName,
        buyerName,
        sellerName,
        logisticsName: logisticsCompany.companyName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType || "delivery",
        pickupAddress,
        deliveryAddress,
        status: "Logistics Accepted",
        statusTitle: `Delivery Job Accepted (${displayOrderId})`,
        statusMessage: `You accepted delivery assignment ${displayOrderId} for "${productName}" (x${quantity}) from ${sellerName} to ${buyerName}. Delivery Fee: NGN ${Number(deliveryFee || 0).toLocaleString()} | Delivery Day (Set by Seller): ${sellerDeliverySchedule}. Pickup: ${pickupAddress || "See Hub"} | Dropoff: ${deliveryAddress || "See Hub"}. Verify the Seller Handover PIN when picking up from the merchant and send the Delivery PIN to the buyer upon drop-off.`,
        idempotencyKey: `logistics_accepted_${orderId}_logistics`
      })
    );
  }

  await Promise.all(tasks);
}

/**
 * Helper for "Order Reached the Buyer / Delivered" emails across Buyer, Seller, and Logistics Company.
 */
export async function notifyOrderReachedBuyer(params: {
  orderId: string;
  order: any;
  logisticsName?: string;
  logisticsCompanyId?: string;
  logisticsEmail?: string | null;
  sellerEmail?: string | null;
}): Promise<void> {
  const { orderId, order } = params;
  const displayOrderId = order?.uniqueOrderId || orderId;
  const buyerName = order?.buyerName || "Customer";
  const sellerName = order?.sellerName || "Campus Merchant";
  const courierName = params.logisticsName || order?.logisticsName || "Campus Logistics";
  const logisticsId = params.logisticsCompanyId || order?.logisticsId;
  const productName = order?.productName || "Campus Order";
  const quantity = order?.quantity || 1;
  const totalPrice = Number(order?.totalPrice || 0);

  const { pickupAddress, deliveryAddress } = resolveAddressesForOrder(order);

  const [buyerEmail, sellerEmail, logisticsEmail] = await Promise.all([
    resolveUserEmail(order?.buyerEmail, order?.buyerId),
    resolveUserEmail(params.sellerEmail || order?.sellerEmail, order?.sellerId),
    logisticsId && logisticsId !== "outsourced"
      ? resolveLogisticsEmail(params.logisticsEmail || order?.logisticsEmail, logisticsId, courierName)
      : Promise.resolve("")
  ]);

  const tasks: Promise<void>[] = [];

  if (buyerEmail || order?.buyerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: buyerEmail,
        recipientUserId: order?.buyerId,
        recipientRole: "buyer",
        recipientName: buyerName,
        buyerName,
        sellerName,
        logisticsName: courierName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: "delivered",
        statusTitle: "Your Order Has Reached You (Delivered)",
        statusMessage: `${courierName} has delivered "${productName}" (x${quantity}) for order ${displayOrderId}. Please inspect your item thoroughly and confirm order completion inside your Orders tab to release escrow payment.`,
        idempotencyKey: `courier_update_${orderId}_delivered_buyer`
      })
    );
  }

  if (sellerEmail || order?.sellerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: sellerEmail,
        recipientUserId: order?.sellerId,
        recipientRole: "seller",
        recipientName: sellerName,
        buyerName,
        sellerName,
        logisticsName: courierName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: "delivered",
        statusTitle: "Package Reached Buyer (Delivered)",
        statusMessage: `${courierName} has delivered "${productName}" (x${quantity}) to ${buyerName}. Escrow funds will be credited once the buyer confirms completion.`,
        idempotencyKey: `courier_update_${orderId}_delivered_seller`
      })
    );
  }

  if (logisticsId && logisticsId !== "outsourced" && (logisticsEmail || logisticsId)) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: logisticsEmail,
        recipientUserId: logisticsId,
        recipientRole: "logistics",
        recipientName: courierName,
        buyerName,
        sellerName,
        logisticsName: courierName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: "delivered",
        statusTitle: `Delivery Completed at Buyer (${displayOrderId})`,
        statusMessage: `Handover for order ${displayOrderId} ("${productName}") to ${buyerName} has been recorded as delivered.`,
        idempotencyKey: `courier_update_${orderId}_delivered_logistics`
      })
    );
  }

  await Promise.all(tasks);
}

/**
 * Stage 4: Logistics delivery milestones (`picked_up`, `in_transit`, `delivered`) -> Email Buyer, Seller, and Logistics Company.
 */
export async function notifyLogisticsProgress(params: {
  orderId: string;
  order: any;
  nextStatus: "picked_up" | "in_transit" | "delivered";
  logisticsCompany: {
    id: string;
    companyName: string;
    email?: string | null;
    phoneNumber?: string;
  };
}): Promise<void> {
  const { orderId, order, nextStatus, logisticsCompany } = params;

  if (nextStatus === "delivered") {
    await notifyOrderReachedBuyer({
      orderId,
      order,
      logisticsName: logisticsCompany.companyName,
      logisticsCompanyId: logisticsCompany.id,
      logisticsEmail: logisticsCompany.email
    });
    return;
  }

  const displayOrderId = order?.uniqueOrderId || orderId;
  const buyerName = order?.buyerName || "Customer";
  const sellerName = order?.sellerName || "Campus Merchant";
  const productName = order?.productName || "Campus Order";
  const quantity = order?.quantity || 1;
  const totalPrice = Number(order?.totalPrice || 0);
  const { pickupAddress, deliveryAddress } = resolveAddressesForOrder(order);

  const [buyerEmail, sellerEmail, logisticsEmail] = await Promise.all([
    resolveUserEmail(order?.buyerEmail, order?.buyerId),
    resolveUserEmail(order?.sellerEmail, order?.sellerId),
    resolveLogisticsEmail(logisticsCompany.email || order?.logisticsEmail, logisticsCompany.id, logisticsCompany.companyName)
  ]);

  const isPickedUp = nextStatus === "picked_up";

  const buyerTitle = isPickedUp
    ? "Package Picked Up From Merchant and In Transit"
    : "Courier Out for Doorstep Delivery";
  const buyerMessage = isPickedUp
    ? `${logisticsCompany.companyName} has collected "${productName}" from ${sellerName} and is now in transit to your delivery address.`
    : `${logisticsCompany.companyName} is out for delivery with "${productName}". Your delivery service will send you a 6-digit Delivery PIN when arriving so you can enter it on your Order Tracking page.`;

  const sellerTitle = isPickedUp
    ? "Product Handed Over to Logistics Courier"
    : "Courier Out for Doorstep Delivery to Buyer";
  const sellerMessage = isPickedUp
    ? `${logisticsCompany.companyName} confirmed pickup of "${productName}" (x${quantity}) from you and is en route to ${buyerName}.`
    : `${logisticsCompany.companyName} is on the final leg to deliver "${productName}" to ${buyerName}.`;

  const logisticsTitle = isPickedUp
    ? `Pickup Recorded for ${displayOrderId}`
    : `Out for Delivery (${displayOrderId})`;
  const logisticsMessage = isPickedUp
    ? `Seller handover confirmed for order ${displayOrderId} ("${productName}"). Proceed to the buyer's drop-off location: ${deliveryAddress || "See Logistics Hub"}.`
    : `Order ${displayOrderId} ("${productName}") is marked Out for Delivery to ${buyerName} (${deliveryAddress || "See Logistics Hub"}). Press "Send Delivery PIN to Buyer" on your hub so the buyer can verify receipt.`;

  const tasks: Promise<void>[] = [];

  if (buyerEmail || order?.buyerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: buyerEmail,
        recipientUserId: order?.buyerId,
        recipientRole: "buyer",
        recipientName: buyerName,
        buyerName,
        sellerName,
        logisticsName: logisticsCompany.companyName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType || "delivery",
        pickupAddress,
        deliveryAddress,
        status: nextStatus,
        statusTitle: buyerTitle,
        statusMessage: buyerMessage,
        idempotencyKey: `courier_update_${orderId}_${nextStatus}_buyer`
      })
    );
  }

  if (sellerEmail || order?.sellerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: sellerEmail,
        recipientUserId: order?.sellerId,
        recipientRole: "seller",
        recipientName: sellerName,
        buyerName,
        sellerName,
        logisticsName: logisticsCompany.companyName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType || "delivery",
        pickupAddress,
        deliveryAddress,
        status: nextStatus,
        statusTitle: sellerTitle,
        statusMessage: sellerMessage,
        idempotencyKey: `courier_update_${orderId}_${nextStatus}_seller`
      })
    );
  }

  if (logisticsEmail || logisticsCompany.id) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: logisticsEmail,
        recipientUserId: logisticsCompany.id,
        recipientRole: "logistics",
        recipientName: logisticsCompany.companyName,
        buyerName,
        sellerName,
        logisticsName: logisticsCompany.companyName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType || "delivery",
        pickupAddress,
        deliveryAddress,
        status: nextStatus,
        statusTitle: logisticsTitle,
        statusMessage: logisticsMessage,
        idempotencyKey: `courier_update_${orderId}_${nextStatus}_logistics`
      })
    );
  }

  await Promise.all(tasks);
}

/**
 * Stage 5: Order Completed -> Email Buyer, Seller, and Logistics Company (when logistics was used).
 */
export async function notifyOrderCompleted(params: {
  orderId: string;
  order: any;
  buyerEmail?: string | null;
  sellerEmail?: string | null;
  logisticsEmail?: string | null;
}): Promise<void> {
  const { orderId, order } = params;
  const displayOrderId = order?.uniqueOrderId || orderId;
  const buyerName = order?.buyerName || "Customer";
  const sellerName = order?.sellerName || "Campus Merchant";
  const courierName = order?.logisticsName || "Campus Logistics";
  const logisticsId = order?.logisticsId;
  const productName = order?.productName || "Campus Order";
  const quantity = order?.quantity || 1;
  const totalPrice = Number(order?.totalPrice || 0);
  const { pickupAddress, deliveryAddress } = resolveAddressesForOrder(order);

  const [buyerEmail, sellerEmail, logisticsEmail] = await Promise.all([
    resolveUserEmail(params.buyerEmail || order?.buyerEmail, order?.buyerId),
    resolveUserEmail(params.sellerEmail || order?.sellerEmail, order?.sellerId),
    logisticsId && logisticsId !== "outsourced"
      ? resolveLogisticsEmail(params.logisticsEmail || order?.logisticsEmail, logisticsId, courierName)
      : Promise.resolve("")
  ]);

  void syncUnpaidOrdersForReminders(
    [{ ...order, id: orderId, status: "completed", paymentStatus: "paid" }],
    buyerEmail || undefined,
    buyerName
  );

  const tasks: Promise<void>[] = [];

  if (buyerEmail || order?.buyerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: buyerEmail,
        recipientUserId: order?.buyerId,
        recipientRole: "buyer",
        recipientName: buyerName,
        buyerName,
        sellerName,
        logisticsName: order?.logisticsName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: "completed",
        statusTitle: "Order Completed Successfully",
        statusMessage: `You have confirmed receipt for "${productName}" (x${quantity}) on order ${displayOrderId}. Escrow funds have been cleared for ${sellerName}. Your 72-hour post-delivery protection window remains active. Thank you for shopping on SHOPIVERSITY.`,
        idempotencyKey: `order_completed_${orderId}_buyer`
      })
    );
  }

  if (sellerEmail || order?.sellerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: sellerEmail,
        recipientUserId: order?.sellerId,
        recipientRole: "seller",
        recipientName: sellerName,
        buyerName,
        sellerName,
        logisticsName: order?.logisticsName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: "completed",
        statusTitle: "Order Completed and Escrow Payout Unlocked",
        statusMessage: `${buyerName} confirmed completion of order ${displayOrderId} for "${productName}" (x${quantity}). Payment of NGN ${totalPrice.toLocaleString()} is now credited toward your Seller Dashboard earnings pool.`,
        idempotencyKey: `order_completed_${orderId}_seller`
      })
    );
  }

  if (logisticsId && logisticsId !== "outsourced" && (logisticsEmail || logisticsId)) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: logisticsEmail,
        recipientUserId: logisticsId,
        recipientRole: "logistics",
        recipientName: courierName,
        buyerName,
        sellerName,
        logisticsName: courierName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: "completed",
        statusTitle: `Order Completed and Closed (${displayOrderId})`,
        statusMessage: `Buyer ${buyerName} has confirmed receipt and completed order ${displayOrderId} ("${productName}") delivered by ${courierName}. This assignment is now finalized.`,
        idempotencyKey: `order_completed_${orderId}_logistics`
      })
    );
  }

  await Promise.all(tasks);
}

/**
 * Notify Buyer, Seller, and assigned Logistics Partner when an order is cancelled (e.g. by Buyer in CancelRefundModal).
 */
export async function notifyOrderCancelled(params: {
  orderId: string;
  order: any;
  cancelledBy: "buyer" | "seller";
  reason?: string;
  buyerEmail?: string | null;
}): Promise<void> {
  const { orderId, order, cancelledBy, reason } = params;
  const displayOrderId = order?.uniqueOrderId || orderId;
  const buyerName = order?.buyerName || "Buyer";
  const sellerName = order?.sellerName || "Campus Merchant";
  const courierName = order?.logisticsName || "Logistics Partner";
  const logisticsId = order?.logisticsId;
  const productName = order?.productName || "Campus Order";
  const quantity = order?.quantity || 1;
  const totalPrice = Number(order?.totalPrice || 0);
  const { pickupAddress, deliveryAddress } = resolveAddressesForOrder(order);

  const [buyerEmail, sellerEmail, logisticsEmail] = await Promise.all([
    resolveUserEmail(params.buyerEmail || order?.buyerEmail, order?.buyerId),
    resolveUserEmail(order?.sellerEmail, order?.sellerId),
    logisticsId && logisticsId !== "outsourced"
      ? resolveLogisticsEmail(order?.logisticsEmail, logisticsId, courierName)
      : Promise.resolve("")
  ]);

  void syncUnpaidOrdersForReminders(
    [{ ...order, id: orderId, status: "cancelled" }],
    buyerEmail || undefined,
    buyerName
  );

  const tasks: Promise<void>[] = [];
  const reasonNote = reason ? ` Reason: ${reason}` : "";

  if (sellerEmail || order?.sellerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: sellerEmail,
        recipientUserId: order?.sellerId,
        recipientRole: "seller",
        recipientName: sellerName,
        buyerName,
        sellerName,
        logisticsName: order?.logisticsName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: "cancelled",
        statusTitle: `Order Cancelled (${displayOrderId})`,
        statusMessage: `${cancelledBy === "buyer" ? `Buyer ${buyerName}` : "You"} cancelled order ${displayOrderId} for "${productName}" (x${quantity}).${reasonNote}`,
        idempotencyKey: `order_cancelled_${orderId}_${cancelledBy}_seller`
      })
    );
  }

  if (buyerEmail || order?.buyerId) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: buyerEmail,
        recipientUserId: order?.buyerId,
        recipientRole: "buyer",
        recipientName: buyerName,
        buyerName,
        sellerName,
        logisticsName: order?.logisticsName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: "cancelled",
        statusTitle: `Order Cancelled (${displayOrderId})`,
        statusMessage: `Order ${displayOrderId} for "${productName}" has been cancelled.${reasonNote}`,
        idempotencyKey: `order_cancelled_${orderId}_${cancelledBy}_buyer`
      })
    );
  }

  if (logisticsId && logisticsId !== "outsourced" && (logisticsEmail || logisticsId)) {
    tasks.push(
      dispatchOrderStatusEmail({
        orderId,
        recipientEmail: logisticsEmail,
        recipientUserId: logisticsId,
        recipientRole: "logistics",
        recipientName: courierName,
        buyerName,
        sellerName,
        logisticsName: courierName,
        productName,
        quantity,
        totalPrice,
        deliveryType: order?.deliveryType,
        pickupAddress,
        deliveryAddress,
        status: "cancelled",
        statusTitle: `Delivery Cancelled (${displayOrderId})`,
        statusMessage: `Order ${displayOrderId} ("${productName}") has been cancelled by the ${cancelledBy}.${reasonNote} Please stand down—no pickup or delivery is required.`,
        idempotencyKey: `order_cancelled_${orderId}_${cancelledBy}_logistics`
      })
    );
  }

  await Promise.all(tasks);
}

/**
 * Email Seller when a courier explicitly sends or updates their contact phone number for an order.
 */
export async function notifySellerCourierPhoneShared(params: {
  orderId: string;
  order: any;
  logisticsName: string;
  courierPhone: string;
}): Promise<void> {
  const { orderId, order, logisticsName, courierPhone } = params;
  const displayOrderId = order?.uniqueOrderId || orderId;
  const sellerName = order?.sellerName || "Campus Merchant";
  const buyerName = order?.buyerName || "Buyer";
  const productName = order?.productName || "Campus Order";
  const { pickupAddress, deliveryAddress } = resolveAddressesForOrder(order);

  const sellerEmail = await resolveUserEmail(order?.sellerEmail, order?.sellerId);
  if (!sellerEmail && !order?.sellerId) return;

  await dispatchOrderStatusEmail({
    orderId,
    recipientEmail: sellerEmail,
    recipientUserId: order?.sellerId,
    recipientRole: "seller",
    recipientName: sellerName,
    buyerName,
    sellerName,
    logisticsName,
    productName,
    quantity: order?.quantity || 1,
    totalPrice: Number(order?.totalPrice || 0),
    deliveryType: order?.deliveryType || "delivery",
    pickupAddress,
    deliveryAddress,
    status: "Courier Contact Shared",
    statusTitle: `Courier Sent Phone Number for ${displayOrderId}`,
    statusMessage: `${logisticsName} has sent their courier contact number (${courierPhone}) for order ${displayOrderId} ("${productName}"). You can call the rider directly on ${courierPhone} to coordinate package handover.`,
    ctaLabel: "Open Order in Seller Dashboard",
    ctaUrl: `${getSafeWebsiteOrigin()}/?tab=seller&order=${encodeURIComponent(orderId)}`,
    idempotencyKey: `courier_phone_shared_${orderId}_${courierPhone.replace(/\D/g, "")}`
  });
}

/**
 * Email the assigned Courier their exact 6-digit Handover/Delivery confirmation PIN
 * whenever they press the button that opens the PIN confirmation modal.
 * Guaranteed to match the seller's or buyer's own PIN on the order.
 */
export async function notifyCourierPinRequestedEmail(params: {
  orderId: string;
  order: any;
  pinType: "seller" | "buyer";
  pinCode: string;
  logisticsCompany: {
    id: string;
    companyName: string;
    email?: string | null;
    phoneNumber?: string;
  };
}): Promise<{ sent: boolean; email?: string; error?: string }> {
  const { orderId, order, pinType, pinCode, logisticsCompany } = params;
  const displayOrderId = order?.uniqueOrderId || orderId;
  const buyerName = order?.buyerName || "Customer";
  const sellerName = order?.sellerName || "Campus Merchant";
  const productName = order?.productName || "Campus Order";
  const quantity = order?.quantity || 1;
  const totalPrice = Number(order?.totalPrice || 0);
  const { pickupAddress, deliveryAddress } = resolveAddressesForOrder(order);
  const publicOrigin = getSafeWebsiteOrigin();

  const resolvedCourierEmail = await resolveLogisticsEmail(
    logisticsCompany.email || order?.logisticsEmail,
    logisticsCompany.id,
    logisticsCompany.companyName
  );

  if (!resolvedCourierEmail && !logisticsCompany.id) {
    return { sent: false, error: "No logistics email on file." };
  }

  const isSellerHandover = pinType === "seller";
  const ctaLabel = isSellerHandover ? "Type In the Handover PIN" : "Type In the Delivery PIN";
  const ctaUrl = `${publicOrigin}/?tab=logistics&order=${encodeURIComponent(orderId)}&pinModal=${pinType}`;

  const result = await postOrderStatusEmail({
    orderId,
    recipientEmail: resolvedCourierEmail || undefined,
    recipientUserId: logisticsCompany.id,
    recipientRole: "logistics",
    recipientName: logisticsCompany.companyName,
    buyerName,
    sellerName,
    logisticsName: logisticsCompany.companyName,
    productName,
    quantity,
    totalPrice,
    deliveryType: order?.deliveryType || "delivery",
    pickupAddress,
    deliveryAddress,
    status: isSellerHandover ? "Handover PIN Confirmation" : "Delivery PIN Confirmation",
    statusTitle: isSellerHandover
      ? `Seller Handover Confirmation PIN (${displayOrderId})`
      : `Buyer Delivery Confirmation PIN (${displayOrderId})`,
    statusMessage: isSellerHandover
      ? `You opened the Seller Handover PIN confirmation for "${productName}" (x${quantity}). Use the 6-digit Handover PIN below (identical to ${sellerName}'s Seller Dashboard PIN) to confirm package collection.`
      : `You opened the Buyer Delivery PIN confirmation for "${productName}" (x${quantity}). Use the 6-digit Delivery PIN below (identical to ${buyerName}'s Order Tracking PIN) to complete doorstep delivery.`,
    deliveryOtp: pinCode,
    pinStage: isSellerHandover ? "seller_handover" : "buyer_delivery",
    pinLabel: isSellerHandover
      ? "Seller Handover PIN (Matches Seller's Own)"
      : "Buyer Delivery PIN (Matches Buyer's Own)",
    ctaLabel,
    ctaUrl,
    appOrigin: publicOrigin,
    idempotencyKey: `courier_pin_modal_${orderId}_${pinType}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  });

  return {
    sent: result.success,
    email: result.email || resolvedCourierEmail || undefined,
    error: result.success ? undefined : result.message
  };
}

/**
 * Triggered when the logistics company explicitly presses "Send Delivery PIN to Buyer" on an Out for Delivery order.
 * Emails the 6-digit Delivery PIN directly to the buyer so they can enter it on Order Tracking to confirm receipt.
 */
export async function notifyDeliveryPinSentToBuyer(params: {
  orderId: string;
  order: any;
  pinCode: string;
  logisticsCompany: {
    id: string;
    companyName: string;
    email?: string | null;
    phoneNumber?: string;
  };
}): Promise<{ sent: boolean; email?: string; error?: string }> {
  const { orderId, order, pinCode, logisticsCompany } = params;
  const displayOrderId = order?.uniqueOrderId || orderId;
  const buyerName = order?.buyerName || "Customer";
  const sellerName = order?.sellerName || "Campus Merchant";
  const productName = order?.productName || "Campus Order";
  const quantity = order?.quantity || 1;
  const totalPrice = Number(order?.totalPrice || 0);
  const { pickupAddress, deliveryAddress } = resolveAddressesForOrder(order);
  const publicOrigin = getSafeWebsiteOrigin();

  const buyerEmail = await resolveUserEmail(order?.buyerEmail, order?.buyerId);
  if (!buyerEmail && !order?.buyerId) {
    return { sent: false, error: "No buyer email or user account found for this order." };
  }

  const ctaUrl = `${publicOrigin}/?tab=orders&order=${encodeURIComponent(orderId)}`;
  const result = await postOrderStatusEmail({
    orderId,
    recipientEmail: buyerEmail || undefined,
    recipientUserId: order?.buyerId,
    recipientRole: "buyer",
    recipientName: buyerName,
    buyerName,
    sellerName,
    logisticsName: logisticsCompany.companyName,
    productName,
    quantity,
    totalPrice,
    deliveryType: order?.deliveryType || "delivery",
    pickupAddress,
    deliveryAddress,
    status: "Out For Delivery - PIN Sent",
    statusTitle: `Your 6-Digit Delivery PIN (${displayOrderId})`,
    statusMessage: `${logisticsCompany.companyName} has sent your 6-digit Delivery PIN for "${productName}" (x${quantity}). Inspect your package upon physical arrival and enter this Delivery PIN on your Shopiversity Order Tracking page to confirm delivery.`,
    deliveryOtp: pinCode,
    pinStage: "buyer_delivery",
    pinLabel: "Delivery PIN from Courier (Enter in Order Tracking)",
    ctaLabel: "Enter Delivery PIN on Order Tracking",
    ctaUrl,
    appOrigin: publicOrigin,
    idempotencyKey: `delivery_pin_sent_buyer_${orderId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  });

  return {
    sent: result.success,
    email: result.email || buyerEmail || undefined,
    error: result.success ? undefined : result.message
  };
}

export interface TriggerTemplatedEmailParams {
  templateId: string;
  recipientEmail?: string | null;
  recipientUserId?: string | null;
  recipientRole?: "buyer" | "seller" | "logistics";
  variables?: Record<string, string | number | undefined | null>;
  idempotencyKey?: string;
}

/**
 * Dispatch any of the 101 Shopiversity automated email templates via `/api/emails/send-template`.
 * Never throws or blocks user actions on failure.
 */
export async function triggerTemplatedEmail(params: TriggerTemplatedEmailParams): Promise<void> {
  const cleanEmail = normalizeEmail(params.recipientEmail);
  if (!cleanEmail && !params.recipientUserId) return;

  try {
    const res = await fetch("/api/emails/send-template", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templateId: params.templateId,
        recipientEmail: cleanEmail || undefined,
        recipientUserId: params.recipientUserId || undefined,
        recipientRole: params.recipientRole,
        variables: params.variables || {},
        idempotencyKey: params.idempotencyKey
      })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.success === false) {
      console.warn(
        `[EMAIL ENGINE] Template ${params.templateId} skipped/failed:`,
        data?.error || data?.reason || res.statusText
      );
    }
  } catch (err) {
    console.warn(`[EMAIL ENGINE] Failed triggering ${params.templateId}:`, err);
  }
}

export async function syncUnpaidOrdersForReminders(
  orders: Array<{
    id?: string;
    orderId?: string;
    uniqueOrderId?: string;
    buyerId?: string;
    buyerEmail?: string;
    buyerName?: string;
    sellerName?: string;
    productId?: string;
    productName?: string;
    totalPrice?: number;
    paymentMethod?: string;
    paymentStatus?: string;
    status?: string;
    createdAt?: string;
  }>,
  fallbackBuyerEmail?: string | null,
  fallbackBuyerName?: string | null
): Promise<void> {
  if (!Array.isArray(orders) || orders.length === 0) return;
  try {
    await fetch("/api/emails/track-unpaid-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orders: orders.map((o) => ({
          orderId: o.orderId || o.id,
          uniqueOrderId: o.uniqueOrderId,
          buyerId: o.buyerId,
          buyerEmail: normalizeEmail(o.buyerEmail) || normalizeEmail(fallbackBuyerEmail),
          buyerName: o.buyerName || fallbackBuyerName || undefined,
          sellerName: o.sellerName,
          productId: o.productId,
          productName: o.productName,
          totalPrice: Number(o.totalPrice || 0),
          paymentMethod: o.paymentMethod,
          paymentStatus: o.paymentStatus || "pending",
          status: o.status || "Pending Seller Acceptance",
          createdAt: o.createdAt || new Date().toISOString()
        })),
        fallbackBuyerEmail: normalizeEmail(fallbackBuyerEmail),
        fallbackBuyerName: fallbackBuyerName || undefined
      })
    });
  } catch (err) {
    console.warn("[EMAIL ENGINE] syncUnpaidOrdersForReminders notice:", err);
  }
}

export async function trackAbandonedProductEvent(params: {
  action: "add" | "convert" | "sync";
  userId?: string;
  buyerEmail?: string | null;
  buyerName?: string | null;
  items: Array<{
    productId: string;
    productName?: string;
    productPrice?: number;
    productImageUrl?: string;
    sellerId?: string;
    sellerName?: string;
    stock?: number;
    isAvailable?: boolean;
    source?: "cart" | "wishlist" | "view";
    addedAt?: number | string;
  }>;
}): Promise<void> {
  const cleanEmail = normalizeEmail(params.buyerEmail);
  if (!cleanEmail || !Array.isArray(params.items) || params.items.length === 0) return;
  try {
    await fetch("/api/emails/track-abandoned-product", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: params.action,
        userId: params.userId,
        buyerEmail: cleanEmail,
        buyerName: params.buyerName || undefined,
        items: params.items
      })
    });
  } catch (err) {
    console.warn("[EMAIL ENGINE] trackAbandonedProductEvent notice:", err);
  }
}

export async function syncProductInterestWatcher(params: {
  action: "add" | "remove";
  productId: string;
  productName?: string;
  productPrice?: number;
  stock?: number;
  sellerId?: string;
  sellerName?: string;
  userId?: string;
  email?: string | null;
  name?: string | null;
  interestType?: "wishlist" | "cart";
}): Promise<void> {
  const cleanEmail = normalizeEmail(params.email);
  if (!cleanEmail || !params.productId) return;
  try {
    await fetch("/api/emails/track-interest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...params,
        email: cleanEmail
      })
    });
  } catch (err) {
    console.warn("[EMAIL ENGINE] syncProductInterestWatcher notice:", err);
  }
}

export async function notifyProductLifecycleChange(params: {
  productId: string;
  productName?: string;
  sellerId?: string;
  sellerEmail?: string | null;
  sellerName?: string;
  storeName?: string;
  price?: number;
  previousPrice?: number;
  stock?: number;
  previousStock?: number;
  initialStock?: number;
  status?: string;
  previousStatus?: string;
  isHibernated?: boolean;
  previousIsHibernated?: boolean;
  isDeleted?: boolean;
  previousIsDeleted?: boolean;
  isNewPublish?: boolean;
  skipSellerStockEmail?: boolean;
  eventType?: "seller_edit" | "checkout_stock" | "seller_unavailable";
  updatedFieldsSummary?: string;
}): Promise<void> {
  if (!params.productId) return;
  try {
    let resolvedSellerEmail = normalizeEmail(params.sellerEmail);
    if (!resolvedSellerEmail && params.sellerId) {
      resolvedSellerEmail = await resolveUserEmail(undefined, params.sellerId);
    }
    await fetch("/api/emails/track-product-lifecycle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...params,
        sellerEmail: resolvedSellerEmail || undefined
      })
    });
  } catch (err) {
    console.warn("[EMAIL ENGINE] notifyProductLifecycleChange notice:", err);
  }
}

export async function triggerScheduledReminderSweep(): Promise<void> {
  try {
    await fetch("/api/emails/process-reminders", { method: "POST" });
  } catch {
    // Non-fatal
  }
}

export async function syncProfileCompletionForReminders(params: {
  userId?: string | null;
  email?: string | null;
  name?: string | null;
  role?: "buyer" | "seller" | "logistics";
  profileCompleted: boolean;
  missingFields?: string;
  createdAt?: string;
  isDeleted?: boolean;
}): Promise<void> {
  const cleanEmail = normalizeEmail(params.email);
  const cleanUid = String(params.userId || "").trim();
  if (!cleanUid || !cleanEmail) return;
  try {
    await fetch("/api/emails/track-profile-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: cleanUid,
        email: cleanEmail,
        name: params.name || "Member",
        role: params.role || "buyer",
        profileCompleted: Boolean(params.profileCompleted),
        missingFields: params.missingFields,
        createdAt: params.createdAt,
        isDeleted: Boolean(params.isDeleted)
      })
    });
  } catch {
    // Non-fatal
  }
}



