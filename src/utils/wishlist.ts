import { db, auth } from "../firebase";
import { 
  doc, 
  setDoc, 
  deleteDoc, 
  getDoc, 
  updateDoc, 
  arrayUnion, 
  arrayRemove, 
  collection, 
  query, 
  where, 
  getDocs,
  onSnapshot
} from "firebase/firestore";
import { Product, WishlistItem, UserProfile } from "../types";
import { isAdminEmailAddress } from "../constants/admins";
import { trackUserInteraction } from "./interactionTracker";
import { syncProductInterestWatcher, trackAbandonedProductEvent } from "./orderEmailNotifications";

export const WISHLIST_UPDATED_EVENT = "shopiversity-wishlist-updated";

/**
 * Returns true only when the active session belongs to a verified signed-in buyer
 * (never guests, sellers, logistics partners, or admins).
 */
export function isSignedInBuyerAccount(
  user?: UserProfile | { uid?: string; email?: string | null; role?: string; activeRole?: string; state?: string; isVerified?: boolean } | null,
  activeRole?: string
): boolean {
  if (!user?.uid || !auth.currentUser) return false;
  if (user.isVerified === false) return false;
  const cleanEmail = (user.email || auth.currentUser?.email || "").trim().toLowerCase();
  if (isAdminEmailAddress(cleanEmail)) return false;
  if (user.role === "admin") return false;
  if (user.state === "Logistics Partner" || user.role === "logistics" || user.activeRole === "logistics") {
    return false;
  }
  if (user.role === "seller" || user.activeRole === "seller") {
    return false;
  }
  if (activeRole && activeRole !== "buyer") {
    return false;
  }
  return true;
}

/**
 * Checks whether a given productId is saved in a wishlist ID array.
 */
export function isProductInWishlist(productId: string, wishlistIds?: string[] | null): boolean {
  if (!productId || !wishlistIds || !Array.isArray(wishlistIds)) return false;
  return wishlistIds.includes(productId);
}

/**
 * Toggles a product in the authenticated user's wishlist in Firestore.
 * Updates both the dedicated /wishlists document and the user's wishlistProductIds array.
 * Returns true if added, false if removed.
 */
export async function toggleWishlist(
  product: Product, 
  user: UserProfile | { uid: string; displayName?: string; email?: string; wishlistProductIds?: string[] } | null
): Promise<{ added: boolean; error?: string }> {
  const activeUid = user?.uid || auth.currentUser?.uid || "";
  if (!activeUid || !auth.currentUser) {
    return { added: false, error: "Please sign in as a buyer to save products to your Wishlist." };
  }
  if (!isSignedInBuyerAccount(user as any)) {
    return { added: false, error: "Only signed-in buyer accounts can use the Wishlist." };
  }

  const userId = activeUid;
  const wishlistDocId = `${userId}_${product.id}`;
  const wishlistDocRef = doc(db, "wishlists", wishlistDocId);
  const userDocRef = doc(db, "users", userId);

  try {
    let existsInWishlist = false;
    try {
      const existingDoc = await getDoc(wishlistDocRef);
      existsInWishlist = existingDoc.exists();
    } catch {
      // Fallback: check via user's cached wishlistProductIds if single-doc read fails
      existsInWishlist = isProductInWishlist(product.id, (user as any)?.wishlistProductIds);
    }

    if (existsInWishlist) {
      // Remove from wishlist
      await deleteDoc(wishlistDocRef);

      try {
        await setDoc(userDocRef, {
          wishlistProductIds: arrayRemove(product.id)
        }, { merge: true });
      } catch (uErr) {
        console.warn("Notice updating user wishlistProductIds on remove:", uErr);
      }

      void syncProductInterestWatcher({
        action: "remove",
        productId: product.id,
        userId,
        email: user?.email || auth.currentUser?.email,
        name: user?.displayName || auth.currentUser?.displayName || undefined,
        interestType: "wishlist"
      });

      window.dispatchEvent(new CustomEvent(WISHLIST_UPDATED_EVENT, {
        detail: { productId: product.id, added: false, userId }
      }));

      return { added: false };
    } else {
      // Add to wishlist
      const wishlistItem: WishlistItem = {
        id: wishlistDocId,
        userId,
        productId: product.id,
        productName: product.name || "Product",
        productPrice: typeof product.price === "string" ? parseFloat(product.price) : Number(product.price || 0),
        productImageUrl: product.imageUrl || (product.imageUrls && product.imageUrls[0]) || "",
        category: product.category || "General",
        sellerId: product.sellerId || "",
        sellerName: product.sellerName || "",
        createdAt: new Date().toISOString()
      };

      await setDoc(wishlistDocRef, wishlistItem);

      void trackUserInteraction({
        action: "wishlist_add",
        productId: product.id,
        productName: product.name || "Product",
        productPrice: wishlistItem.productPrice,
        productImageUrl: wishlistItem.productImageUrl,
        category: product.category,
        sellerId: product.sellerId,
        sellerName: product.sellerName,
        user: user as any
      });

      try {
        await setDoc(userDocRef, {
          wishlistProductIds: arrayUnion(product.id)
        }, { merge: true });
      } catch (uErr) {
        console.warn("Notice updating user wishlistProductIds on add:", uErr);
      }

      const resolvedEmail = user?.email || auth.currentUser?.email || "";
      const resolvedName = user?.displayName || auth.currentUser?.displayName || "Shopper";
      void syncProductInterestWatcher({
        action: "add",
        productId: product.id,
        productName: product.name || "Product",
        productPrice: wishlistItem.productPrice,
        stock: product.stock,
        sellerId: product.sellerId,
        sellerName: product.sellerName,
        userId,
        email: resolvedEmail,
        name: resolvedName,
        interestType: "wishlist"
      });
      void trackAbandonedProductEvent({
        action: "add",
        userId,
        buyerEmail: resolvedEmail,
        buyerName: resolvedName,
        items: [{
          productId: product.id,
          productName: product.name || "Product",
          productPrice: wishlistItem.productPrice,
          productImageUrl: wishlistItem.productImageUrl,
          sellerId: product.sellerId,
          sellerName: product.sellerName,
          stock: product.stock,
          isAvailable: product.stock === undefined || product.stock > 0,
          source: "wishlist",
          addedAt: wishlistItem.createdAt
        }]
      });

      window.dispatchEvent(new CustomEvent(WISHLIST_UPDATED_EVENT, {
        detail: { productId: product.id, added: true, userId, item: wishlistItem }
      }));

      return { added: true };
    }
  } catch (err: any) {
    console.error("Failed to toggle wishlist item in Firestore:", err);
    return { added: false, error: err.message || "Failed to update wishlist" };
  }
}

/**
 * Removes a product from the user's wishlist in Firestore.
 */
export async function removeFromWishlist(productId: string, userId: string): Promise<void> {
  if (!productId || !userId) return;
  const wishlistDocId = `${userId}_${productId}`;
  const wishlistDocRef = doc(db, "wishlists", wishlistDocId);
  const userDocRef = doc(db, "users", userId);

  await deleteDoc(wishlistDocRef).catch((e) => console.warn(e));

  try {
    await setDoc(userDocRef, {
      wishlistProductIds: arrayRemove(productId)
    }, { merge: true });
  } catch (e) {
    console.warn("Notice updating user wishlist on removeFromWishlist:", e);
  }

  void syncProductInterestWatcher({
    action: "remove",
    productId,
    userId,
    email: auth.currentUser?.email,
    name: auth.currentUser?.displayName || undefined,
    interestType: "wishlist"
  });

  window.dispatchEvent(new CustomEvent(WISHLIST_UPDATED_EVENT, {
    detail: { productId, added: false, userId }
  }));
}
