import { UserProfile } from "../types";

export function getUserTagCode(
  userOrUid?: Partial<UserProfile> | { uid?: string; id?: string; uniqueCode?: string; userCode?: string; buyerCode?: string; sellerCode?: string; logisticsCode?: string } | string | null
): string {
  if (!userOrUid) return "USR-000000";
  if (typeof userOrUid === "string") {
    const clean = userOrUid.trim();
    if (!clean) return "USR-000000";
    if (clean.startsWith("USR-") || clean.startsWith("LOG-")) return clean.toUpperCase();
    return `USR-${clean.substring(0, 6).toUpperCase()}`;
  }

  const explicit =
    (userOrUid as any).uniqueCode ||
    (userOrUid as any).userCode ||
    (userOrUid as any).buyerCode ||
    (userOrUid as any).sellerCode ||
    (userOrUid as any).logisticsCode;

  if (explicit && typeof explicit === "string" && explicit.trim()) {
    return explicit.trim().toUpperCase();
  }

  const rawId = (userOrUid as any).uid || (userOrUid as any).id || "";
  if (rawId && typeof rawId === "string") {
    return `USR-${rawId.substring(0, 6).toUpperCase()}`;
  }

  return "USR-000000";
}

export function formatUserTag(
  user?: Partial<UserProfile> | null,
  fallbackName: string = "User"
): string {
  const code = getUserTagCode(user);
  const name = (user?.displayName || user?.businessName || user?.username || fallbackName).trim();
  return `${code} · ${name}`;
}

export function formatEntityTag(
  idOrEntity?:
    | string
    | {
        uid?: string | null;
        id?: string | null;
        uniqueCode?: string | null;
        userCode?: string | null;
        name?: string | null;
        displayName?: string | null;
      }
    | null,
  name?: string | null,
  explicitCode?: string | null,
  fallbackName: string = "User"
): string {
  if (idOrEntity && typeof idOrEntity === "object") {
    const code = getUserTagCode(idOrEntity);
    const cleanName =
      (idOrEntity.name || idOrEntity.displayName || name || "").trim() || fallbackName;
    return `${code} · ${cleanName}`;
  }

  const code = explicitCode?.trim()
    ? explicitCode.trim().toUpperCase()
    : getUserTagCode(idOrEntity);
  const cleanName = (name || "").trim() || fallbackName;
  return `${code} · ${cleanName}`;
}
