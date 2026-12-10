import { addDoc, collection } from "firebase/firestore";
import { db, auth } from "../firebase";
import { UserInteractionAction, UserProfile } from "../types";
import { getUserTagCode } from "./userTags";

export interface TrackInteractionParams {
  action: UserInteractionAction;
  productId: string;
  productName: string;
  productPrice?: number;
  productImageUrl?: string;
  category?: string;
  sellerId?: string;
  sellerName?: string;
  quantity?: number;
  amountPaid?: number;
  amount?: number;
  orderId?: string;
  notes?: string;
  isOneDollar?: boolean;
  metadata?: Record<string, any>;
  user?: Partial<UserProfile> | null;
  userId?: string;
  userCode?: string;
  userIdOverride?: string;
  userNameOverride?: string;
  userName?: string;
  userEmailOverride?: string;
  userEmail?: string;
}

export async function trackUserInteraction(params: TrackInteractionParams): Promise<void> {
  try {
    const activeUid = params.userId || params.userIdOverride || params.user?.uid || params.user?.id || auth.currentUser?.uid;
    if (!activeUid) return;

    const cleanName =
      params.userName ||
      params.userNameOverride ||
      params.user?.displayName ||
      params.user?.businessName ||
      auth.currentUser?.displayName ||
      "User";

    const cleanEmail =
      params.userEmail ||
      params.userEmailOverride ||
      params.user?.email ||
      auth.currentUser?.email ||
      "";

    const userCode =
      params.userCode ||
      getUserTagCode(params.user || { uid: activeUid });

    const finalAmount = params.amountPaid ?? params.amount;

    const payload = {
      userId: String(activeUid),
      userCode,
      userName: String(cleanName).slice(0, 140),
      userEmail: String(cleanEmail).toLowerCase().slice(0, 200),
      productId: String(params.productId || "unknown"),
      productName: String(params.productName || "Product").slice(0, 200),
      productPrice: Number(params.productPrice ?? params.amount ?? 0),
      ...(params.productImageUrl ? { productImageUrl: String(params.productImageUrl).slice(0, 500) } : {}),
      ...(params.category ? { category: String(params.category).slice(0, 100) } : {}),
      ...(params.sellerId ? { sellerId: String(params.sellerId) } : {}),
      ...(params.sellerName ? { sellerName: String(params.sellerName).slice(0, 140) } : {}),
      ...(typeof params.quantity === "number" ? { quantity: params.quantity } : {}),
      ...(typeof finalAmount === "number" ? { amountPaid: finalAmount } : {}),
      ...(params.orderId ? { orderId: String(params.orderId) } : {}),
      ...(params.notes ? { notes: String(params.notes).slice(0, 300) } : {}),
      ...(typeof params.isOneDollar === "boolean" ? { isOneDollar: params.isOneDollar } : {}),
      ...(params.metadata ? { metadata: params.metadata } : {}),
      action: params.action,
      timestamp: new Date().toISOString()
    };

    await addDoc(collection(db, "user_interactions"), payload);
  } catch (err) {
    // Non-blocking audit trail
    console.warn("Interaction log skipped:", err);
  }
}
