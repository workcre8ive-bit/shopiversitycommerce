// Authorized administrator emails matching firestore.rules `isAdminEmail()`
export const ADMIN_EMAILS: readonly string[] = [
  "tommzypolaris@gmail.com",
  "fashinaayomide2005@gmail.com",
  "fashinaayomide@2005@gmail.com",
  "fashinaayomide12005@gmail.com",
  "fashinaayomide@12005@gmail.com",
  "campulzycommerce@gmail.com",
  "fashopcommerce@gmail.com",
  "shopiversitycommerce@gmail.com",
  "oluwatomisinadebiyi01@gmail.com",
];

export function isAdminEmailAddress(email?: string | null): boolean {
  const clean = (email || "").trim().toLowerCase();
  if (!clean) return false;
  return ADMIN_EMAILS.includes(clean);
}
