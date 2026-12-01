import { doc, updateDoc, deleteField } from "firebase/firestore";
import { db } from "../firebase";
import { UserProfile } from "../types";
import { isAdminEmailAddress } from "../constants/admins";

/**
 * Ensures the designated executive admin email (fashinaayomide2005@gmail.com)
 * is never blocked, banned, suspended, or restricted from seller features.
 * Automatically clears any lingering moderation/ban flags in-memory and in Firestore.
 */
export function hasBlockingRestrictions(profile?: Partial<UserProfile> | null): boolean {
  if (!profile) return false;
  return Boolean(
    profile.isSuspended ||
    profile.banType ||
    profile.suspendedUntil ||
    profile.suspensionReason ||
    profile.oneDollarSuspended ||
    profile.oneDollarSuspensionReason ||
    profile.oneDollarSuspendedAt ||
    profile.chatSuspendedUntil ||
    profile.productSuspendedUntil ||
    profile.isHibernated ||
    profile.hibernatedUntil ||
    profile.hibernatedAt ||
    profile.isDeleted
  );
}

export async function ensurePrimaryAdminUnbanned(profile?: UserProfile | null): Promise<UserProfile | null> {
  if (!profile) return null;
  if (!isAdminEmailAddress(profile.email)) return profile;

  const needsRoleRestoration = profile.role === "buyer" || !profile.role;
  const needsFlagClear = hasBlockingRestrictions(profile);

  if (!needsFlagClear && !needsRoleRestoration) {
    return profile;
  }

  const sanitized: UserProfile = {
    ...profile,
    isSuspended: false,
    isDeleted: false,
    isVerified: true,
    isHibernated: false,
    oneDollarSuspended: false,
    role: needsRoleRestoration ? "admin" : profile.role
  };
  delete sanitized.banType;
  delete sanitized.suspendedUntil;
  delete sanitized.suspensionReason;
  delete sanitized.bannedAt;
  delete sanitized.bannedBy;
  delete sanitized.oneDollarSuspensionReason;
  delete sanitized.oneDollarSuspendedAt;
  delete sanitized.chatSuspendedUntil;
  delete sanitized.productSuspendedUntil;
  delete sanitized.hibernatedUntil;
  delete sanitized.hibernatedAt;
  delete sanitized.deletedAt;
  delete sanitized.deletedBy;

  const uid = profile.uid || profile.id;
  if (uid) {
    try {
      await updateDoc(doc(db, "users", uid), {
        isSuspended: false,
        isDeleted: false,
        isVerified: true,
        isHibernated: false,
        oneDollarSuspended: false,
        ...(needsRoleRestoration ? { role: "admin" } : {}),
        banType: deleteField(),
        suspendedUntil: deleteField(),
        suspensionReason: deleteField(),
        bannedAt: deleteField(),
        bannedBy: deleteField(),
        oneDollarSuspensionReason: deleteField(),
        oneDollarSuspendedAt: deleteField(),
        chatSuspendedUntil: deleteField(),
        productSuspendedUntil: deleteField(),
        hibernatedUntil: deleteField(),
        hibernatedAt: deleteField(),
        deletedAt: deleteField(),
        deletedBy: deleteField()
      });
    } catch (err) {
      console.warn("Auto-unban Firestore sync notice:", err);
    }
  }

  return sanitized;
}
