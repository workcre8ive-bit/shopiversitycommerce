// Single authorized executive administrator email matching firestore.rules `isAdminEmail()`
export const PRIMARY_ADMIN_EMAIL = "fashinaayomide2005@gmail.com";

export const ADMIN_EMAILS: readonly string[] = [
  PRIMARY_ADMIN_EMAIL,
];

export function isAdminEmailAddress(email?: string | null): boolean {
  const clean = (email || "").trim().toLowerCase();
  if (!clean) return false;
  return clean === PRIMARY_ADMIN_EMAIL;
}
