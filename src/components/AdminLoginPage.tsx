import React from "react";
import { ShieldCheck, ArrowLeft, Loader2, AlertTriangle, Lock } from "lucide-react";
import { signInWithPopup, signOut } from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { auth, db, googleProvider } from "../firebase";
import { isAdminEmailAddress } from "../constants/admins";
import { ensurePrimaryAdminUnbanned } from "../utils/adminUnban";
import { isFirestoreQuotaError } from "../lib/firebase-errors";
import { getCachedUserProfile, setCachedUserProfile } from "../lib/profileCache";
import { UserProfile } from "../types";

interface AdminLoginPageProps {
  currentEmail?: string | null;
  onAuthenticated: (profile?: UserProfile) => void;
  onBackToStore: () => void;
}

export default function AdminLoginPage({
  currentEmail,
  onAuthenticated,
  onBackToStore
}: AdminLoginPageProps) {
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");

  const handleGoogleAdminSignIn = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const user = result.user;
      const signedEmail = (user.email || "").trim().toLowerCase();

      if (!isAdminEmailAddress(signedEmail)) {
        await signOut(auth).catch(() => {});
        setError("Access denied. This Google account does not have administrator permissions.");
        setLoading(false);
        return;
      }

      // Ensure admin profile exists and has no active seller/account bans
      const userRef = doc(db, "users", user.uid);
      let profileData: UserProfile;
      let readQuotaLimited = false;

      try {
        const snap = await getDoc(userRef);
        if (snap.exists()) {
          profileData = { uid: user.uid, id: user.uid, ...(snap.data() as any) };
        } else {
          profileData = {
            uid: user.uid,
            displayName: user.displayName || "Administrator",
            username: "administrator",
            email: signedEmail,
            phoneNumber: user.phoneNumber || "",
            role: "admin",
            activeRole: "seller",
            strikeCount: 0,
            reportCount: 0,
            isVerified: true,
            isSuspended: false,
            uniqueCode: `USR-${user.uid.substring(0, 6).toUpperCase()}`,
            createdAt: user.metadata?.creationTime || new Date().toISOString(),
            profileCompleted: true,
            authProvider: "google",
            isGoogleAccount: true,
            hasPassword: false
          };
          await setDoc(userRef, profileData, { merge: true }).catch(() => {});
        }
      } catch (readErr) {
        readQuotaLimited = isFirestoreQuotaError(readErr);
        const cached = getCachedUserProfile(user.uid);
        if (cached) {
          profileData = { ...cached, role: "admin", isVerified: true, isSuspended: false };
        } else {
          profileData = {
            uid: user.uid,
            displayName: user.displayName || "Administrator",
            username: "administrator",
            email: signedEmail,
            phoneNumber: user.phoneNumber || "",
            role: "admin",
            activeRole: "seller",
            strikeCount: 0,
            reportCount: 0,
            isVerified: true,
            isSuspended: false,
            uniqueCode: `USR-${user.uid.substring(0, 6).toUpperCase()}`,
            createdAt: user.metadata?.creationTime || new Date().toISOString(),
            profileCompleted: true,
            authProvider: "google",
            isGoogleAccount: true,
            hasPassword: false
          };
        }
      }

      const cleanProfile = readQuotaLimited
        ? profileData
        : (await ensurePrimaryAdminUnbanned(profileData)) || profileData;
      setCachedUserProfile(cleanProfile);
      onAuthenticated(cleanProfile);
    } catch (err: any) {
      if (err?.code === "auth/popup-closed-by-user" || err?.code === "auth/cancelled-popup-request") {
        setError("Sign-in window was closed before completing authentication.");
      } else if (err?.code === "auth/popup-blocked") {
        setError("Pop-up blocked by your browser or embedded frame. Open in a full tab or allow pop-ups and try again.");
      } else if (err?.code === "auth/unauthorized-domain") {
        const host = typeof window !== "undefined" ? window.location.hostname : "this domain";
        setError(`Google Sign-In blocked: add "${host}" in Firebase Console -> Authentication -> Settings -> Authorized domains.`);
      } else {
        setError(err?.message || "Google sign-in failed. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSignOutCurrent = async () => {
    setLoading(true);
    setError("");
    try {
      await signOut(auth);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-slate-950 text-slate-100 flex flex-col justify-between p-4 sm:p-6">
      <div className="max-w-md w-full mx-auto pt-4">
        <button
          type="button"
          onClick={onBackToStore}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-900 border border-slate-800 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Storefront</span>
        </button>
      </div>

      <div className="max-w-md w-full mx-auto my-8">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-widest text-orange-400">Restricted Access</p>
              <h1 className="text-xl font-bold text-white tracking-tight">Admin Portal</h1>
            </div>
          </div>

          <p className="text-sm text-slate-400 leading-relaxed">
            Sign in with an authorized Google administrator account to continue to platform operations.
          </p>

          {currentEmail && !isAdminEmailAddress(currentEmail) && (
            <div className="p-3.5 rounded-xl bg-amber-950/50 border border-amber-800/60 text-amber-200 text-xs space-y-2.5">
              <div className="flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  A non-administrator account is currently signed in. Sign out or continue directly with an authorized Google account.
                </span>
              </div>
              <button
                type="button"
                onClick={handleSignOutCurrent}
                disabled={loading}
                className="text-xs font-semibold text-amber-300 underline hover:text-white cursor-pointer"
              >
                Sign out current session
              </button>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-800/60 flex items-start gap-2.5 text-xs text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleAdminSignIn}
            disabled={loading}
            className="w-full min-h-[48px] px-4 py-3 bg-white hover:bg-slate-100 text-slate-900 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-3 shadow-sm active:scale-[0.99] disabled:opacity-60 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-slate-700" />
                <span>Authenticating...</span>
              </>
            ) : (
              <>
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                  <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                </svg>
                <span>Continue with Google</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="max-w-md w-full mx-auto pb-4 text-center">
        <p className="text-[11px] text-slate-600">
          Authorized sessions only. Activity is logged for security auditing.
        </p>
      </div>
    </div>
  );
}
