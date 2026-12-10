import React from "react";
import {
  X,
  ShieldAlert,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  Ban,
  RotateCcw,
  Loader2
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { doc, updateDoc, addDoc, collection, deleteField } from "firebase/firestore";
import { auth, db } from "../firebase";
import { triggerTemplatedEmail } from "../utils/orderEmailNotifications";
import { isAdminEmailAddress } from "../constants/admins";
import { formatUserTag, getUserTagCode } from "../utils/userTags";

interface AdminSuspendModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: any | null;
  currentUser: any;
  onSuccess?: () => void;
}

const PRESET_DURATIONS = [
  { label: "1 Hour", hours: 1 },
  { label: "24 Hours (1 Day)", hours: 24 },
  { label: "3 Days", hours: 72 },
  { label: "7 Days (1 Week)", hours: 168 },
  { label: "14 Days (2 Weeks)", hours: 336 },
  { label: "30 Days (1 Month)", hours: 720 },
  { label: "Custom Date/Time", hours: -1 },
  { label: "Permanent Ban", hours: 0 }
];

const PRESET_REASONS = [
  "Violation of Community Terms (Off-platform transaction attempt)",
  "Suspicious or fraudulent product listing",
  "Buyer non-delivery / Escrow dispute violation",
  "Harassment, abuse, or inappropriate communications",
  "Repeated spamming or deceptive marketing",
  "Failed identity verification / Fraudulent credentials",
  "Multiple community strikes received",
  "Other (Specify below)"
];

async function sendAdminModerationEmail(params: {
  targetEmail?: string;
  targetName?: string;
  action: "suspend" | "unsuspend" | "ban" | "unban";
  reason?: string;
  durationLabel?: string;
  userCode?: string;
}) {
  if (!params.targetEmail || !params.targetEmail.includes("@")) return;
  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => null);
    await fetch("/api/admin/send-moderation-email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
      },
      body: JSON.stringify(params)
    });
  } catch (err) {
    console.warn("Moderation email dispatch notice:", err);
  }
}

export default function AdminSuspendModal({
  isOpen,
  onClose,
  user,
  currentUser,
  onSuccess
}: AdminSuspendModalProps) {
  const [banType, setBanType] = React.useState<"temporary" | "permanent">("temporary");
  const [selectedPresetHours, setSelectedPresetHours] = React.useState<number>(24);
  const [customDateTime, setCustomDateTime] = React.useState<string>("");
  const [selectedReason, setSelectedReason] = React.useState<string>(PRESET_REASONS[0]);
  const [customReason, setCustomReason] = React.useState<string>("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (user) {
      setError(null);
      if (user.isSuspended && user.suspendedUntil) {
        setBanType("temporary");
        const date = new Date(user.suspendedUntil);
        const isoLocal = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        setCustomDateTime(isoLocal);
      } else if (user.isSuspended) {
        setBanType("permanent");
      } else {
        setBanType("temporary");
        setSelectedPresetHours(24);
      }
      setSelectedReason(user.suspensionReason || PRESET_REASONS[0]);
      setCustomReason(
        user.suspensionReason && !PRESET_REASONS.includes(user.suspensionReason)
          ? user.suspensionReason
          : ""
      );
    }
  }, [user]);

  if (!isOpen || !user) return null;

  const isPrimaryAdmin = isAdminEmailAddress(user.email);
  const targetUid = user.uid || user.id;
  const userTag = formatUserTag(user);
  const userCode = getUserTagCode(user);

  const handleApplySuspension = async () => {
    if (isPrimaryAdmin) {
      setError("Primary executive administrator account cannot be restricted.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      let expiryIso: string | null = null;
      let finalBanType: "temporary" | "permanent" = banType;
      let durationLabel = "Permanent";

      if (banType === "temporary") {
        if (selectedPresetHours > 0) {
          const targetTime = new Date(Date.now() + selectedPresetHours * 60 * 60 * 1000);
          expiryIso = targetTime.toISOString();
          durationLabel = `Until ${targetTime.toLocaleString()}`;
        } else if (selectedPresetHours === -1 && customDateTime) {
          const parsed = new Date(customDateTime);
          if (isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
            throw new Error("Please choose a future date and time for the suspension expiry.");
          }
          expiryIso = parsed.toISOString();
          durationLabel = `Until ${parsed.toLocaleString()}`;
        } else if (selectedPresetHours === 0) {
          finalBanType = "permanent";
          expiryIso = null;
          durationLabel = "Permanent";
        }
      }

      const finalReason =
        selectedReason === "Other (Specify below)" && customReason.trim()
          ? customReason.trim()
          : selectedReason || "Administrative policy enforcement";

      const userRef = doc(db, "users", targetUid);
      await updateDoc(userRef, {
        isSuspended: true,
        suspendedUntil: expiryIso ?? deleteField(),
        suspensionReason: finalReason,
        banType: finalBanType,
        bannedAt: new Date().toISOString(),
        bannedBy: currentUser?.email || "Administrator",
        updatedAt: new Date().toISOString()
      });

      try {
        await addDoc(collection(db, "notifications"), {
          userId: targetUid,
          title: finalBanType === "permanent" ? "Account Permanently Banned" : "Account Temporarily Suspended",
          message:
            finalBanType === "permanent"
              ? `Your SHOPIVERSITY account has been permanently restricted. Reason: ${finalReason}`
              : `Your account is suspended until ${expiryIso ? new Date(expiryIso).toLocaleString() : "further notice"}. Reason: ${finalReason}`,
          type: "moderation",
          isRead: false,
          createdAt: new Date().toISOString()
        });
      } catch (notifErr) {
        console.warn("Could not dispatch suspension in-app notification:", notifErr);
      }

      const isLogistics = user.role === "logistics" || user.state === "Logistics Partner";
      void triggerTemplatedEmail({
        templateId: isLogistics ? "logistics_account_status_changed" : "seller_account_suspended",
        recipientEmail: user.email,
        recipientUserId: targetUid,
        recipientRole: isLogistics ? "logistics" : "seller",
        variables: {
          seller_name: user.displayName || "Vendor",
          store_name: user.businessName || user.displayName || "Store",
          courier_name: user.businessName || user.displayName || "Courier Partner",
          suspension_reason: finalReason,
          account_status:
            finalBanType === "permanent"
              ? "Permanently Restricted"
              : `Suspended until ${expiryIso ? new Date(expiryIso).toLocaleDateString() : "further notice"}`
        },
        idempotencyKey: `suspend_${targetUid}_${Math.floor(Date.now() / 60000)}`
      });

      await sendAdminModerationEmail({
        targetEmail: user.email,
        targetName: user.displayName || "Shopiversity Member",
        action: finalBanType === "permanent" ? "ban" : "suspend",
        reason: finalReason,
        durationLabel,
        userCode
      });

      if (onSuccess) onSuccess();
      onClose();
    } catch (err: any) {
      console.error("Error setting suspension:", err);
      setError(err.message || "Failed to update user suspension status");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUnsuspend = async () => {
    setIsSubmitting(true);
    setError(null);

    try {
      const wasPermanent = !user.suspendedUntil || user.banType === "permanent";
      const userRef = doc(db, "users", targetUid);
      await updateDoc(userRef, {
        isSuspended: false,
        isHibernated: false,
        oneDollarSuspended: false,
        suspendedUntil: deleteField(),
        suspensionReason: deleteField(),
        banType: deleteField(),
        hibernatedUntil: deleteField(),
        chatSuspendedUntil: deleteField(),
        productSuspendedUntil: deleteField(),
        updatedAt: new Date().toISOString()
      });

      try {
        await addDoc(collection(db, "notifications"), {
          userId: targetUid,
          title: wasPermanent ? "Account Unbanned & Restored" : "Account Suspension Lifted",
          message:
            "Your SHOPIVERSITY account restrictions have been lifted. You have full access to marketplace services.",
          type: "general",
          isRead: false,
          createdAt: new Date().toISOString()
        });
      } catch (notifErr) {
        console.warn("Could not dispatch unsuspend notification:", notifErr);
      }

      const isLogisticsReinstate = user.role === "logistics" || user.state === "Logistics Partner";
      void triggerTemplatedEmail({
        templateId: isLogisticsReinstate ? "logistics_account_status_changed" : "seller_account_reinstated",
        recipientEmail: user.email,
        recipientUserId: targetUid,
        recipientRole: isLogisticsReinstate ? "logistics" : "seller",
        variables: {
          seller_name: user.displayName || "Vendor",
          store_name: user.businessName || user.displayName || "Store",
          courier_name: user.businessName || user.displayName || "Courier Partner",
          reinstatement_note: "Your Shopiversity account access has been fully restored by Trust & Safety.",
          account_status: "Active & Reinstated"
        },
        idempotencyKey: `reinstate_${targetUid}_${Math.floor(Date.now() / 60000)}`
      });

      await sendAdminModerationEmail({
        targetEmail: user.email,
        targetName: user.displayName || "Shopiversity Member",
        action: wasPermanent ? "unban" : "unsuspend",
        reason: "Account restrictions lifted by administrator.",
        userCode
      });

      if (onSuccess) onSuccess();
      onClose();
    } catch (err: any) {
      console.error("Error unsuspending user:", err);
      setError(err.message || "Failed to unsuspend user");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[300] flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl sm:rounded-3xl w-full max-w-xl shadow-2xl overflow-hidden my-4"
        >
          {/* Header */}
          <div className="bg-slate-900 dark:bg-zinc-950 p-5 sm:p-6 text-white relative border-b border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2.5 mb-2">
              <div className="p-2 bg-red-600/20 border border-red-500/30 rounded-xl">
                <ShieldAlert className="w-5 h-5 text-red-400" />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-widest text-red-300">
                Security &amp; Moderation
              </span>
            </div>
            <h3 className="text-lg sm:text-xl font-black tracking-tight text-white">
              {user.isSuspended ? "Manage Suspension / Ban" : "Ban or Suspend Account"}
            </h3>
            <p className="text-slate-300 text-xs mt-1 truncate pr-8">
              <strong className="font-mono text-amber-300">{userTag}</strong> · {user.email || "No email"}
            </p>
          </div>

          {/* Content */}
          <div className="p-4 sm:p-6 space-y-5 max-h-[70vh] overflow-y-auto">
            {error && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {isPrimaryAdmin && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-semibold">
                Executive administrator account is protected from suspension or bans.
              </div>
            )}

            {user.isSuspended && (
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    Currently Restricted
                  </span>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    {user.suspendedUntil
                      ? `Suspended until ${new Date(user.suspendedUntil).toLocaleString()}`
                      : "Permanently Banned"}
                  </p>
                  {user.suspensionReason && (
                    <p className="text-[11px] text-slate-700 dark:text-zinc-300">
                      Reason: &ldquo;{user.suspensionReason}&rdquo;
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleUnsuspend}
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {!user.suspendedUntil || user.banType === "permanent" ? "Unban Account" : "Unsuspend Now"}
                </button>
              </div>
            )}

            {/* Restriction Level */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-zinc-400 mb-2">
                Restriction Level
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setBanType("temporary");
                    if (selectedPresetHours === 0) setSelectedPresetHours(24);
                  }}
                  className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                    banType === "temporary"
                      ? "border-red-500 bg-red-50/70 dark:bg-red-950/30 text-red-900 dark:text-red-100 ring-2 ring-red-500/20"
                      : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300"
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-xs flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-red-600" />
                      Temporary Suspension
                    </span>
                    {banType === "temporary" && <CheckCircle2 className="w-4 h-4 text-red-600" />}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-zinc-400">
                    Access paused until duration expires.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setBanType("permanent");
                    setSelectedPresetHours(0);
                  }}
                  className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                    banType === "permanent"
                      ? "border-red-600 bg-red-600 text-white"
                      : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300"
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-xs flex items-center gap-1.5">
                      <Ban className="w-4 h-4" />
                      Permanent Ban
                    </span>
                    {banType === "permanent" && <CheckCircle2 className="w-4 h-4 text-white" />}
                  </div>
                  <p className={`text-[11px] ${banType === "permanent" ? "text-red-100" : "text-slate-600 dark:text-zinc-400"}`}>
                    Indefinite block until manually unbanned.
                  </p>
                </button>
              </div>
            </div>

            {banType === "temporary" && (
              <div className="space-y-2.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-zinc-400">
                  Suspension Duration
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {PRESET_DURATIONS.filter((d) => d.hours !== 0).map((preset, idx) => (
                    <button
                      key={`preset-${preset.hours}-${idx}`}
                      type="button"
                      onClick={() => setSelectedPresetHours(preset.hours)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all text-center border cursor-pointer ${
                        selectedPresetHours === preset.hours
                          ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-transparent"
                          : "bg-slate-50 dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {selectedPresetHours === -1 && (
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 space-y-2">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-zinc-300 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-red-500" />
                      Expiry Date &amp; Time
                    </label>
                    <input
                      type="datetime-local"
                      value={customDateTime}
                      onChange={(e) => setCustomDateTime(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-red-500 outline-none"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Reason */}
            <div className="space-y-2.5">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-zinc-400">
                Reason (Sent in User Email)
              </label>
              <select
                value={selectedReason}
                onChange={(e) => setSelectedReason(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-900 dark:text-white text-xs font-semibold focus:ring-2 focus:ring-red-500 outline-none cursor-pointer"
              >
                {PRESET_REASONS.map((r, idx) => (
                  <option key={`reason-opt-${idx}`} value={r}>
                    {r}
                  </option>
                ))}
              </select>

              {(selectedReason === "Other (Specify below)" || !PRESET_REASONS.includes(selectedReason)) && (
                <textarea
                  value={customReason}
                  onChange={(e) => setCustomReason(e.target.value)}
                  placeholder="Describe the policy violation..."
                  rows={3}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-900 dark:text-white text-xs placeholder:text-slate-400 focus:ring-2 focus:ring-red-500 outline-none"
                />
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="p-4 sm:p-5 bg-slate-50 dark:bg-zinc-950 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 font-semibold text-xs hover:bg-slate-100 dark:hover:bg-zinc-800 transition-all cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApplySuspension}
              disabled={isSubmitting || isPrimaryAdmin}
              className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Applying...
                </>
              ) : (
                <>
                  <ShieldAlert className="w-4 h-4" />
                  {banType === "permanent" ? "Confirm Permanent Ban" : "Apply Suspension"}
                </>
              )}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
