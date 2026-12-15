import React from "react";
import { auth, db, googleProvider } from "../firebase";
import { handleFirestoreError, isFirestoreQuotaError, notifyFirestoreQuotaExceeded, OperationType, getFirestoreErrorMessage } from "../lib/firebase-errors";
import { cn, generateSixDigitPin, getOrderSellerHandoverPin, cleanPinInput, formatProductPickupAddress, sanitizeContactPhone, formatSellerDeliverySchedule } from "../lib/utils";
import Logo from "./Logo";
import AuthErrorModal, { AuthErrorModalProps } from "./AuthErrorModal";
import TermsAndConditions from "./TermsAndConditions";
import { notifyLogisticsAccepted, notifyLogisticsProgress, notifySellerCourierPhoneShared, notifyCourierPinRequestedEmail, notifyDeliveryPinSentToBuyer, triggerTemplatedEmail, syncProfileCompletionForReminders } from "../utils/orderEmailNotifications";
import { 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  signOut,
  deleteUser,
  fetchSignInMethodsForEmail,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult
} from "firebase/auth";
import { 
  doc, 
  setDoc, 
  getDoc, 
  updateDoc, 
  collection, 
  query, 
  where, 
  getDocs, 
  onSnapshot,
  addDoc,
  deleteDoc,
  limit
} from "firebase/firestore";
import { 
  Truck, 
  Package, 
  Navigation, 
  ShieldCheck, 
  Clock, 
  DollarSign, 
  Building, 
  Mail, 
  Lock, 
  Phone, 
  User, 
  MapPin, 
  Search, 
  Check, 
  Bell,
  AlertCircle, 
  Loader2, 
  LogOut, 
  ChevronRight, 
  ArrowRight, 
  Layers, 
  Sparkles, 
  ShieldAlert, 
  TrendingUp,
  UserCheck,
  X,
  Eye,
  EyeOff,
  Tag,
  CheckCircle2,
  Edit3,
  Save,
  CheckCircle,
  RefreshCw,
  Smartphone,
  CreditCard,
  Plus,
  KeyRound,
  ChevronDown,
  SlidersHorizontal,
  ArrowUpDown,
  Kanban,
  ListFilter,
  LayoutGrid,
  List,
  Filter,
  Trash2,
  AlertTriangle
} from "lucide-react";
import { cascadeDeleteUserAccount, verifyFirebaseAuthUserExists } from "../utils/accountCleanup";
import { motion, AnimatePresence } from "motion/react";
import { NIGERIAN_CAMPUSES } from "../constants/campuses";
import DashboardSlideshow from "./DashboardSlideshow";
import { AvailableJobsView } from "./logistics/AvailableJobsView";
import { ActiveDeliveriesView } from "./logistics/ActiveDeliveriesView";
import { DeliveryHistoryView } from "./logistics/DeliveryHistoryView";
import type { LogisticsCompany, DeliveryJob } from "./logistics/types";
import type { LogisticsDefaultRecord } from "../types";
import { isLogisticsCompanyProfileComplete, getLogisticsCompanyProfileChecklist } from "../utils/logisticsDeduplication";
import { getUserTagCode } from "../utils/userTags";
import { trackUserInteraction } from "../utils/interactionTracker";
import { usePaystackPayment } from "../hooks/usePaystackPayment";
import { getPaystackPublicKey, getSyncPaystackPublicKey } from "../utils/paystackConfig";
import {
  calculateCombinedOrderPricing,
  calculateDeliveryCommission,
  evaluateRegionalFeeCompliance,
  getLogisticsDepositBalance,
  getLogisticsStrikeOutcome,
  isLogisticsDepositPaid,
  LOGISTICS_REQUIRED_DEPOSIT_NGN,
  LOGISTICS_NON_COLLECTION_PENALTY_NGN,
  MAX_REGION_FEE_DIFFERENCE_NGN
} from "../../shared/pricingFees";

export default function LogisticsHub({ 
  onBackToMarket,
  onNavigateToAuth,
  initialDashboardTab,
  initialOrderId,
  initialPinModal,
  onDeepLinkHandled
}: { 
  onBackToMarket: () => void;
  onNavigateToAuth?: (mode?: "login" | "signup") => void;
  initialDashboardTab?: "available-jobs" | "active-deliveries" | "history" | "profile";
  initialOrderId?: string | null;
  initialPinModal?: "seller" | "buyer" | null;
  onDeepLinkHandled?: () => void;
}) {
  const [view, setView] = React.useState<"splash" | "login" | "signup" | "verify" | "dashboard">("splash");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [successMsg, setSuccessMsg] = React.useState("");
  const [errorPopup, setErrorPopup] = React.useState<{
    isOpen: boolean;
    type: AuthErrorModalProps["type"];
    title: string;
    message: string;
    email?: string;
    primaryActionLabel?: string;
    onPrimaryAction?: () => void;
    secondaryActionLabel?: string;
    onSecondaryAction?: () => void;
  } | null>(null);

  // Auth User state
  const [companyProfile, setCompanyProfile] = React.useState<LogisticsCompany | null>(null);
  const [paystackPublicKey, setPaystackPublicKey] = React.useState<string>(() => getSyncPaystackPublicKey());
  const [payingDeposit, setPayingDeposit] = React.useState(false);
  const [peerCompanies, setPeerCompanies] = React.useState<LogisticsCompany[]>([]);
  const [myDefaults, setMyDefaults] = React.useState<LogisticsDefaultRecord[]>([]);
  const [appealTargetId, setAppealTargetId] = React.useState<string | null>(null);
  const [appealRestitutionMethod, setAppealRestitutionMethod] = React.useState<
    "returned_full_payment" | "returned_product_intact" | "other_reasonable_cause"
  >("returned_full_payment");
  const [appealReason, setAppealReason] = React.useState("");
  const [appealProofUrl, setAppealProofUrl] = React.useState("");
  const [submittingAppeal, setSubmittingAppeal] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    if (!paystackPublicKey) {
      void getPaystackPublicKey().then((resolved) => {
        if (active && resolved) setPaystackPublicKey(resolved);
      });
    }
    return () => {
      active = false;
    };
  }, [paystackPublicKey]);

  React.useEffect(() => {
    if (view !== "dashboard" || !companyProfile?.id) return;
    let active = true;
    void getDocs(query(collection(db, "logistics_companies"), limit(100)))
      .then((snap) => {
        if (!active) return;
        const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as LogisticsCompany));
        setPeerCompanies(rows);
      })
      .catch((err) => {
        console.warn("Unable to load regional peer delivery rates:", err);
      });
    return () => {
      active = false;
    };
  }, [view, companyProfile?.id]);

  const initializeDepositPaystack = usePaystackPayment({
    publicKey: paystackPublicKey,
    email: companyProfile?.email || auth.currentUser?.email || "",
    amount: LOGISTICS_REQUIRED_DEPOSIT_NGN * 100
  });

  const handlePaySecurityDeposit = async () => {
    if (!companyProfile || !auth.currentUser) return;
    const resolvedEmail = (companyProfile.email || auth.currentUser.email || "").trim();
    if (!resolvedEmail) {
      setError("A valid company email address is required to complete your ₦5,000 security deposit payment.");
      return;
    }

    let activePublicKey = paystackPublicKey.trim() || getSyncPaystackPublicKey().trim();
    if (!activePublicKey) {
      activePublicKey = (await getPaystackPublicKey()).trim();
      if (activePublicKey) setPaystackPublicKey(activePublicKey);
    }
    if (!activePublicKey) {
      setError("Payment gateway is temporarily unavailable. Please configure your Paystack public key to submit the ₦5,000 security deposit.");
      return;
    }

    const reference = `LOG_DEP_${companyProfile.id}_${Date.now()}`;
    setPayingDeposit(true);
    setError("");
    setSuccessMsg("");

    initializeDepositPaystack({
      publicKey: activePublicKey,
      email: resolvedEmail,
      amount: LOGISTICS_REQUIRED_DEPOSIT_NGN * 100,
      reference,
      metadata: {
        paymentType: "logistics_security_deposit",
        logisticsCompanyId: companyProfile.id,
        companyName: companyProfile.companyName,
        requiredDepositNgn: LOGISTICS_REQUIRED_DEPOSIT_NGN
      },
      onSuccess: async (response: any) => {
        try {
          const paidRef = String(response?.reference || reference);
          const verifyRes = await fetch("/api/logistics/verify-deposit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              reference: paidRef,
              companyId: companyProfile.id
            })
          });
          const verifyData = await verifyRes.json().catch(() => ({}));
          if (!verifyRes.ok && !String(verifyData?.error || "").toLowerCase().includes("secret key not configured")) {
            throw new Error(verifyData?.error || "Could not verify security deposit with Paystack.");
          }

          const nowIso = new Date().toISOString();
          const depositPatch = {
            depositPaid: true,
            depositAmount: LOGISTICS_REQUIRED_DEPOSIT_NGN,
            depositBalance: LOGISTICS_REQUIRED_DEPOSIT_NGN,
            depositRefundable: false,
            depositForfeited: false,
            depositReference: paidRef,
            depositPaidAt: nowIso,
            updatedAt: nowIso
          };

          await setDoc(doc(db, "logistics_companies", companyProfile.id), depositPatch, { merge: true });
          await updateDoc(doc(db, "users", companyProfile.id), {
            depositPaid: true,
            depositAmount: LOGISTICS_REQUIRED_DEPOSIT_NGN,
            depositBalance: LOGISTICS_REQUIRED_DEPOSIT_NGN,
            depositRefundable: false,
            depositForfeited: false,
            depositReference: paidRef,
            depositPaidAt: nowIso,
            updatedAt: nowIso
          }).catch(() => {});

          const updatedCompany: LogisticsCompany = {
            ...companyProfile,
            depositPaid: true,
            depositAmount: LOGISTICS_REQUIRED_DEPOSIT_NGN,
            depositBalance: LOGISTICS_REQUIRED_DEPOSIT_NGN,
            depositRefundable: false,
            depositForfeited: false,
            depositReference: paidRef,
            depositPaidAt: nowIso
          };
          setCompanyProfile(updatedCompany);
          setSuccessMsg(
            `₦${LOGISTICS_REQUIRED_DEPOSIT_NGN.toLocaleString()} non-refundable default security deposit confirmed! You can now accept campus delivery contracts.`
          );
        } catch (err: any) {
          console.error("Logistics deposit verification error:", err);
          setError(err?.message || "Failed to confirm your ₦5,000 security deposit. Please contact support with your Paystack reference.");
        } finally {
          setPayingDeposit(false);
        }
      },
      onClose: () => {
        setPayingDeposit(false);
      }
    });
  };

  // Login form states
  const [loginEmail, setLoginEmail] = React.useState("");
  const [loginPassword, setLoginPassword] = React.useState("");

  // Forgot Password states (Strictly via Brevo - NOT Firebase)
  const [showForgotPassword, setShowForgotPassword] = React.useState(false);
  const [resetEmail, setResetEmail] = React.useState("");
  const [resetEmailSent, setResetEmailSent] = React.useState(false);
  const [resetStep, setResetStep] = React.useState<"email" | "verify" | "done">("email");
  const [resetCodeInput, setResetCodeInput] = React.useState("");
  const [resetNewPassword, setResetNewPassword] = React.useState("");
  const [resetConfirmPassword, setResetConfirmPassword] = React.useState("");
  const [resetVerificationToken, setResetVerificationToken] = React.useState("");
  const [resetResendCooldown, setResetResendCooldown] = React.useState(0);
  const [resetNotice, setResetNotice] = React.useState("");
  const [resetLoading, setResetLoading] = React.useState(false);
  const [resetError, setResetError] = React.useState("");

  React.useEffect(() => {
    if (resetResendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResetResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resetResendCooldown]);

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail || !resetEmail.trim()) {
      setResetError("Please enter your registered partner email address.");
      return;
    }
    const cleanEmail = resetEmail.trim().toLowerCase();
    const rawTrimmedEmail = resetEmail.trim();
    setResetLoading(true);
    setResetError("");
    setResetNotice("");
    try {
      // 1. Check registration in Firestore
      let isRegistered = false;
      let isGoogleOnly = false;
      let foundName = "";
      try {
        const [lLower, lRaw, uLower, uRaw] = await Promise.all([
          getDocs(query(collection(db, "logistics_companies"), where("email", "==", cleanEmail))),
          rawTrimmedEmail !== cleanEmail ? getDocs(query(collection(db, "logistics_companies"), where("email", "==", rawTrimmedEmail))) : Promise.resolve({ empty: true, docs: [] } as any),
          getDocs(query(collection(db, "users"), where("email", "==", cleanEmail))),
          rawTrimmedEmail !== cleanEmail ? getDocs(query(collection(db, "users"), where("email", "==", rawTrimmedEmail))) : Promise.resolve({ empty: true, docs: [] } as any)
        ]);
        const logDocs = !lLower.empty ? lLower.docs : lRaw.docs;
        const userDocs = !uLower.empty ? uLower.docs : uRaw.docs;
        if (logDocs.length > 0 || userDocs.length > 0) {
          isRegistered = true;
          const data = (logDocs[0]?.data() || userDocs[0]?.data()) as any;
          foundName = data.companyName || data.displayName || "";
          if (data.authProvider === "google" || (data.isGoogleAccount && !data.hasPassword)) {
            isGoogleOnly = true;
          }
        }
      } catch (dbErr) {
        console.warn("Logistics password reset registration lookup notice:", dbErr);
      }

      if (!isRegistered) {
        setResetError(`No account is registered with "${cleanEmail}". Unregistered emails cannot reset a password. Please register first.`);
        setResetLoading(false);
        return;
      }

      if (!isGoogleOnly) {
        try {
          const methods = await fetchSignInMethodsForEmail(auth, cleanEmail);
          if (methods.includes("google.com") && !methods.includes("password")) {
            isGoogleOnly = true;
          }
        } catch {}
      }

      if (isGoogleOnly) {
        setResetLoading(false);
        setShowForgotPassword(false);
        setErrorPopup({
          isOpen: true,
          type: "google_account_no_password",
          title: "Google Sign-In Account",
          message: `The account for "${cleanEmail}" was signed up through Google. There is no password for this account. Please sign in by clicking "Log In with Google".`,
          email: cleanEmail,
          primaryActionLabel: "Log In with Google",
          onPrimaryAction: async () => {
            setErrorPopup(null);
            await handleGoogleAuth();
          },
          secondaryActionLabel: "Close",
          onSecondaryAction: () => setErrorPopup(null)
        });
        return;
      }

      const res = await fetch("/api/send-password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          userName: foundName
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.sent) {
        setResetVerificationToken(data.verificationToken || "");
        setResetCodeInput("");
        setResetNewPassword("");
        setResetConfirmPassword("");
        setResetNotice(`A 6-digit reset code has been sent to ${cleanEmail} via Brevo. Check your email inbox and enter it below.`);
        setResetResendCooldown(30);
        setResetStep("verify");
        setResetEmailSent(true);
      } else {
        setResetError(data.error || "Failed to send reset code via Brevo. Please verify your Brevo configuration.");
      }
    } catch (err: any) {
      console.error("Password reset error:", err);
      setResetError(err.message || "Failed to send password reset code via Brevo. Please try again.");
    } finally {
      setResetLoading(false);
    }
  };

  const handleResendResetCode = async () => {
    if (resetResendCooldown > 0 || resetLoading || !resetEmail.trim()) return;
    const cleanEmail = resetEmail.trim().toLowerCase();
    setResetLoading(true);
    setResetError("");
    setResetNotice("");
    try {
      const res = await fetch("/api/send-password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.sent) {
        setResetError(data.error || "Failed to resend reset code via Brevo.");
        return;
      }
      setResetVerificationToken(data.verificationToken || "");
      setResetCodeInput("");
      setResetNotice(`A fresh 6-digit reset code has been dispatched to ${cleanEmail} via Brevo. Check your inbox.`);
      setResetResendCooldown(30);
    } catch (err: any) {
      setResetError(err.message || "Failed to resend reset code.");
    } finally {
      setResetLoading(false);
    }
  };

  const handleCompletePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = resetEmail.trim().toLowerCase();
    const cleanCode = resetCodeInput.trim();
    if (cleanCode.length !== 6) {
      setResetError("Please enter the full 6-digit code from your email.");
      return;
    }
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#^()_+\-=\[\]{};':"\\|,.<>\/?]).{6,}$/;
    if (!passwordRegex.test(resetNewPassword)) {
      setResetError("Password must be at least 6 characters and contain uppercase, lowercase, number, and special character.");
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setResetError("Passwords do not match.");
      return;
    }

    setResetLoading(true);
    setResetError("");
    try {
      const res = await fetch("/api/auth/complete-password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          code: cleanCode,
          verificationToken: resetVerificationToken,
          newPassword: resetNewPassword
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        if (data.isGoogleAccount) {
          setShowForgotPassword(false);
          setErrorPopup({
            isOpen: true,
            type: "google_account_no_password",
            title: "Google Sign-In Account",
            message: `The account for "${cleanEmail}" was signed up through Google and has no password. Please use Log In with Google.`,
            email: cleanEmail
          });
          return;
        }
        setResetError(data.error || "Invalid or expired 6-digit reset code. Please check your email and try again.");
        return;
      }
      setResetStep("done");
    } catch (err: any) {
      setResetError(err.message || "Failed to complete password reset.");
    } finally {
      setResetLoading(false);
    }
  };

  // Signup form states
  const [companyName, setCompanyName] = React.useState("");
  const [rcNumber, setRcNumber] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phoneNumber, setPhoneNumber] = React.useState("");
  const [officeAddress, setOfficeAddress] = React.useState("");
  const [selectedVehicles, setSelectedVehicles] = React.useState<string[]>([]);
  const [selectedCampuses, setSelectedCampuses] = React.useState<string[]>([]);
  const [basePrice, setBasePrice] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [agreedToTerms, setAgreedToTerms] = React.useState(true);
  const [showTermsModal, setShowTermsModal] = React.useState(false);

  // Password visibility states
  const [showLoginPassword, setShowLoginPassword] = React.useState(false);
  const [showRegisterPassword, setShowRegisterPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);

  // Campus search in signup
  const [campusSearch, setCampusSearch] = React.useState("");

  // Verification code states (Server-side via Brevo — NEVER stored or displayed in UI)
  const [verificationCode, setVerificationCode] = React.useState("");
  const [verificationToken, setVerificationToken] = React.useState("");
  const [resendCooldown, setResendCooldown] = React.useState(0);
  const [isResending, setIsResending] = React.useState(false);
  const [showChangeEmail, setShowChangeEmail] = React.useState(false);
  const [newEmailInput, setNewEmailInput] = React.useState("");
  const sendVerificationInFlightRef = React.useRef<Record<string, Promise<{ ok: boolean; status: number; data: any }> | null>>({});

  const fetchSendVerificationWithRetry = async (payload: { email: string; userName?: string; role?: string }) => {
    const cleanKey = (payload.email || "").trim().toLowerCase();
    if (cleanKey && sendVerificationInFlightRef.current[cleanKey]) {
      return sendVerificationInFlightRef.current[cleanKey]!;
    }
    const runner = (async () => {
      let lastErr: any = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch("/api/send-verification", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email: cleanKey || payload.email,
              userName: payload.userName,
              role: payload.role || "logistics"
            })
          });
          if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt === 0) {
            await new Promise((r) => setTimeout(r, 700));
            continue;
          }
          const data = await res.json().catch(() => ({}));
          return { ok: res.ok, status: res.status, data };
        } catch (err) {
          lastErr = err;
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 700));
            continue;
          }
        }
      }
      throw lastErr || new Error("Network error sending verification code.");
    })();

    if (cleanKey) {
      sendVerificationInFlightRef.current[cleanKey] = runner;
    }
    try {
      return await runner;
    } finally {
      if (cleanKey && sendVerificationInFlightRef.current[cleanKey] === runner) {
        sendVerificationInFlightRef.current[cleanKey] = null;
      }
    }
  };

  React.useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // Dashboard Tab state
  const [activeTab, setActiveTab] = React.useState<"available-jobs" | "active-deliveries" | "history" | "profile">(initialDashboardTab || "available-jobs");

  React.useEffect(() => {
    if (initialDashboardTab) {
      setActiveTab(initialDashboardTab);
    }
  }, [initialDashboardTab]);

  // Profile editing states
  const [isEditingProfile, setIsEditingProfile] = React.useState(false);
  const [editCompanyName, setEditCompanyName] = React.useState("");
  const [editRcNumber, setEditRcNumber] = React.useState("");
  const [editPhoneNumber, setEditPhoneNumber] = React.useState("");
  const [editWhatsappNumber, setEditWhatsappNumber] = React.useState("");
  const [editOfficeAddress, setEditOfficeAddress] = React.useState("");
  const [editBaseDeliveryPrice, setEditBaseDeliveryPrice] = React.useState("");
  const [editOperatingHours, setEditOperatingHours] = React.useState("8:00 AM - 8:00 PM");
  const [editDescription, setEditDescription] = React.useState("");
  const [editSelectedVehicles, setEditSelectedVehicles] = React.useState<string[]>([]);
  const [editSelectedCampuses, setEditSelectedCampuses] = React.useState<string[]>([]);
  const [editBankName, setEditBankName] = React.useState("");
  const [editAccountNumber, setEditAccountNumber] = React.useState("");
  const [editAccountName, setEditAccountName] = React.useState("");
  const [editIsActive, setEditIsActive] = React.useState(true);
  const [profileCampusSearch, setProfileCampusSearch] = React.useState("");
  const [customVehicleInput, setCustomVehicleInput] = React.useState("");
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [profileSuccessMsg, setProfileSuccessMsg] = React.useState("");

  const regionalFeeCompliance = React.useMemo(
    () =>
      evaluateRegionalFeeCompliance(
        Number(editBaseDeliveryPrice) || 0,
        editSelectedCampuses,
        peerCompanies,
        companyProfile?.id
      ),
    [editBaseDeliveryPrice, editSelectedCampuses, peerCompanies, companyProfile?.id]
  );

  const profileRegionalCompliance = React.useMemo(
    () =>
      companyProfile
        ? evaluateRegionalFeeCompliance(
            Number(companyProfile.baseDeliveryPrice) || 0,
            companyProfile.coveredCampuses || [],
            peerCompanies,
            companyProfile.id
          )
        : { valid: true, violations: [], benchmarks: [] },
    [companyProfile, peerCompanies]
  );

  // Company account permanent deletion states
  const [showDeleteCompanyModal, setShowDeleteCompanyModal] = React.useState(false);
  const [deleteCompanyLoading, setDeleteCompanyLoading] = React.useState(false);
  const [deleteCompanyError, setDeleteCompanyError] = React.useState("");

  const handleDeleteCompanyAccount = async () => {
    if (!auth.currentUser) return;
    setDeleteCompanyLoading(true);
    setDeleteCompanyError("");
    try {
      const uid = auth.currentUser.uid;
      const res = await cascadeDeleteUserAccount(uid, auth.currentUser);
      if (!res.success && res.error) {
        setDeleteCompanyError(res.error);
        return;
      }
      await signOut(auth).catch(() => {});
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch (e) {}
      setCompanyProfile(null);
      setShowDeleteCompanyModal(false);
      setView("splash");
      alert("Your logistics company account has been permanently deleted from Firebase.");
      window.location.href = "/";
    } catch (err: any) {
      console.error("Failed to delete company account:", err);
      setDeleteCompanyError(err.message || "Failed to delete account. Please try again.");
    } finally {
      setDeleteCompanyLoading(false);
    }
  };

  // Quick accept & filter states
  const [jobAcceptingId, setJobAcceptingId] = React.useState<string | null>(null);
  const [scopeCampusFilter, setScopeCampusFilter] = React.useState<"all" | "covered">("all");

  // Arrangement, search, view mode & sorting states for Available Jobs
  const [availableSearchQuery, setAvailableSearchQuery] = React.useState("");
  const [availableSortBy, setAvailableSortBy] = React.useState<"direct_first" | "newest" | "oldest" | "highest_fare">("direct_first");
  const [availableTypeFilter, setAvailableTypeFilter] = React.useState<"all" | "direct" | "open">("all");

  // Arrangement, search, view mode & sorting states for Active Deliveries
  const [activeSearchQuery, setActiveSearchQuery] = React.useState("");
  const [activeStageFilter, setActiveStageFilter] = React.useState<"all" | "accepted" | "picked_up" | "in_transit">("all");
  const [activeSortBy, setActiveSortBy] = React.useState<"pipeline" | "urgent" | "newest" | "oldest" | "highest_fare">("pipeline");
  const [activeViewMode, setActiveViewMode] = React.useState<"list" | "pipeline">("list");

  // Arrangement, search & sorting states for History
  const [historySearchQuery, setHistorySearchQuery] = React.useState("");
  const [historyStatusFilter, setHistoryStatusFilter] = React.useState<"all" | "delivered" | "cancelled">("all");
  const [historySortBy, setHistorySortBy] = React.useState<"newest" | "oldest" | "highest_fare">("newest");

  // Helper for human relative time
  const formatJobTime = (dateStr?: string) => {
    if (!dateStr) return "";
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return "";
      const now = new Date();
      const diffMs = now.getTime() - d.getTime();
      const diffMins = Math.floor(diffMs / 60000);
      if (diffMins < 1) return "Just now";
      if (diffMins < 60) return `${diffMins}m ago`;
      const diffHours = Math.floor(diffMins / 60);
      if (diffHours < 24) return `${diffHours}h ago`;
      return d.toLocaleDateString("en-NG", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch {
      return "";
    }
  };

  // Seller Handover PIN verification states
  const [otpModalJob, setOtpModalJob] = React.useState<DeliveryJob | null>(null);
  const [otpModalType, setOtpModalType] = React.useState<"seller">("seller");
  const [otpInput, setOtpInput] = React.useState("");
  const [otpError, setOtpError] = React.useState<string | null>(null);
  const [verifyingOtp, setVerifyingOtp] = React.useState(false);
  const [sendingPinJobId, setSendingPinJobId] = React.useState<string | null>(null);
  const [otpEmailStatus, setOtpEmailStatus] = React.useState<{
    state: "idle" | "sending" | "sent" | "error";
    text?: string;
  }>({ state: "idle" });

  const handleOpenOtpModal = async (
    job: DeliveryJob,
    _type: "seller" = "seller",
    options?: { skipPinEmail?: boolean }
  ) => {
    setOtpModalJob(job);
    setOtpModalType("seller");
    setOtpInput("");
    setOtpError(null);

    if (options?.skipPinEmail || !companyProfile) {
      setOtpEmailStatus({ state: "idle" });
      return;
    }

    setOtpEmailStatus({
      state: "sending",
      text: "Sending matching Handover PIN to your courier email..."
    });

    try {
      const actualOrderId = job.orderId || job.id.replace("DLV_", "");
      const deliveryDocId = job.id.startsWith("DLV_") ? job.id : `DLV_${actualOrderId}`;

      let orderRef = doc(db, "orders", actualOrderId);
      let orderSnap = await getDoc(orderRef).catch(() => null);
      if (!orderSnap || !orderSnap.exists()) {
        const qUnique = query(collection(db, "orders"), where("uniqueOrderId", "==", actualOrderId), limit(1));
        const snapUnique = await getDocs(qUnique).catch(() => null);
        if (snapUnique && !snapUnique.empty) {
          orderRef = snapUnique.docs[0].ref;
          orderSnap = snapUnique.docs[0];
        }
      }

      const orderData = orderSnap && orderSnap.exists() ? orderSnap.data() : null;
      const mergedOrder: any = {
        ...job,
        ...(orderData || {}),
        id: orderSnap?.id || actualOrderId
      };

      const matchingPin = getOrderSellerHandoverPin(mergedOrder);

      const pinSyncFields = { sellerHandoverPin: matchingPin, sellerHandoverOtp: matchingPin };

      if (orderSnap && orderSnap.exists()) {
        const needsOrderPinSync = !orderData?.sellerHandoverPin || !orderData?.sellerHandoverOtp;
        if (needsOrderPinSync) {
          void updateDoc(orderRef, pinSyncFields).catch(() => {});
        }
      }
      void setDoc(doc(db, "logistics_deliveries", deliveryDocId), pinSyncFields, { merge: true }).catch(() => {});

      const resolvedCourierEmail = (companyProfile.email || auth.currentUser?.email || job.logisticsEmail || "").trim().toLowerCase();
      const emailRes = await notifyCourierPinRequestedEmail({
        orderId: actualOrderId,
        order: mergedOrder,
        pinType: "seller",
        pinCode: matchingPin,
        logisticsCompany: {
          id: companyProfile.id,
          companyName: companyProfile.companyName,
          email: resolvedCourierEmail,
          phoneNumber: companyProfile.phoneNumber
        }
      });

      if (emailRes.sent) {
        setOtpEmailStatus({
          state: "sent",
          text: `Handover confirmation PIN emailed to ${emailRes.email || resolvedCourierEmail || "your courier inbox"}.`
        });
      } else {
        setOtpEmailStatus({
          state: "error",
          text: emailRes.error || "Could not send PIN email automatically. Please verify your company email in Profile."
        });
      }
    } catch (err: any) {
      setOtpEmailStatus({
        state: "error",
        text: err?.message || "Could not dispatch confirmation PIN email."
      });
    }
  };

  // Delivery Attempt / Failure Reporting states
  const [failureModalJob, setFailureModalJob] = React.useState<DeliveryJob | null>(null);
  const [failureReason, setFailureReason] = React.useState<string>("buyer_unavailable");
  const [failureResolution, setFailureResolution] = React.useState<string>("reschedule");
  const [failureNotes, setFailureNotes] = React.useState<string>("");
  const [submittingFailure, setSubmittingFailure] = React.useState(false);

  // Database jobs lists
  const [allDeliveries, setAllDeliveries] = React.useState<DeliveryJob[]>([]);
  const [invalidOrphanJobIds, setInvalidOrphanJobIds] = React.useState<Set<string>>(() => new Set());
  const verifiedJobKeysRef = React.useRef<Set<string>>(new Set());
  const handledDeepLinkRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!initialOrderId || !companyProfile || allDeliveries.length === 0) return;
    const key = `${initialOrderId}:${initialPinModal || ""}`;
    if (handledDeepLinkRef.current === key) return;

    const cleanTarget = initialOrderId.trim().toLowerCase();
    const matched = allDeliveries.find(
      (j) =>
        j.orderId?.toLowerCase() === cleanTarget ||
        j.id.toLowerCase() === cleanTarget ||
        j.id.toLowerCase() === `dlv_${cleanTarget}`
    );
    if (!matched) return;

    handledDeepLinkRef.current = key;
    if (["accepted", "picked_up", "in_transit"].includes(matched.status)) {
      setActiveTab("active-deliveries");
      setActiveSearchQuery(matched.orderId || initialOrderId);
    } else if (["delivered", "cancelled"].includes(matched.status)) {
      setActiveTab("history");
      setHistorySearchQuery(matched.orderId || initialOrderId);
    } else {
      setActiveTab("available-jobs");
      setAvailableSearchQuery(matched.orderId || initialOrderId);
    }

    if (initialPinModal === "seller" && matched.status === "accepted") {
      void handleOpenOtpModal(matched, "seller", { skipPinEmail: true });
    }
    onDeepLinkHandled?.();
  }, [initialOrderId, initialPinModal, companyProfile, allDeliveries]);

  // Synchronize edit fields when company profile loads
  React.useEffect(() => {
    if (companyProfile) {
      setEditCompanyName(companyProfile.companyName || "");
      setEditRcNumber(companyProfile.rcNumber || "");
      setEditPhoneNumber(companyProfile.phoneNumber || "");
      setEditWhatsappNumber(companyProfile.whatsappNumber || "");
      setEditOfficeAddress(companyProfile.officeAddress || "");
      setEditBaseDeliveryPrice(
        companyProfile.baseDeliveryPrice && Number(companyProfile.baseDeliveryPrice) > 0
          ? String(companyProfile.baseDeliveryPrice)
          : ""
      );
      setEditOperatingHours(companyProfile.operatingHours || "8:00 AM - 8:00 PM");
      setEditDescription(companyProfile.description || "");
      setEditSelectedVehicles(Array.isArray(companyProfile.vehicleTypes) ? companyProfile.vehicleTypes : []);
      setEditSelectedCampuses(companyProfile.coveredCampuses || []);
      setEditBankName(companyProfile.bankName || "");
      setEditAccountNumber(companyProfile.accountNumber || "");
      setEditAccountName(companyProfile.accountName || "");
      setEditIsActive(companyProfile.isActive !== false);
    }
  }, [companyProfile]);

  // Check auth on load
  React.useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(async (user) => {
      if (user) {
        setLoading(true);
        try {
          const docSnap = await getDoc(doc(db, "logistics_companies", user.uid));
          if (docSnap.exists()) {
            const rawData = docSnap.data() as LogisticsCompany;
            const data: LogisticsCompany = {
              ...rawData,
              id: rawData.id || user.uid,
              email: rawData.email || user.email || ""
            };
            if (!data.isVerified) {
              const targetEmail = (data.email || user.email || "").trim().toLowerCase();
              setCompanyProfile(null);
              setEmail(targetEmail);
              setCompanyName(data.companyName || "");
              setView("verify");
              const sentFlag = `shopiversity_logistics_otp_sent_${targetEmail}`;
              if (targetEmail && typeof window !== "undefined" && !sessionStorage.getItem(sentFlag)) {
                sessionStorage.setItem(sentFlag, "true");
                fetchSendVerificationWithRetry({
                  email: targetEmail,
                  userName: data.companyName || "Logistics Partner",
                  role: "logistics"
                })
                  .then(({ ok, data: vData }) => {
                    if (ok && vData.sent) {
                      setVerificationToken(vData.verificationToken || "");
                      setSuccessMsg(`Your account is not verified yet. A 6-digit verification code has been sent to ${targetEmail}.`);
                    } else {
                      sessionStorage.removeItem(sentFlag);
                    }
                  })
                  .catch(() => {
                    sessionStorage.removeItem(sentFlag);
                  });
              }
            } else {
              const completeNow = isLogisticsCompanyProfileComplete(data);
              const missingList = getLogisticsCompanyProfileChecklist(data).filter(c => !c.complete).map(c => c.label).join(", ");
              void syncProfileCompletionForReminders({
                userId: data.id || user.uid,
                email: data.email || user.email,
                name: data.companyName,
                role: "logistics",
                profileCompleted: completeNow,
                missingFields: missingList || undefined,
                createdAt: data.createdAt
              });
              setCompanyProfile(data);
              setView("dashboard");
              if (!completeNow) {
                setActiveTab("profile");
                setIsEditingProfile(true);
              }
            }
          }
        } catch (err: any) {
          console.error("Error fetching logistics profile:", err);
        } finally {
          setLoading(false);
        }
      } else {
        setCompanyProfile(null);
        setView((prev) => (prev === "dashboard" ? "splash" : prev));
      }
    });
    return unsubscribe;
  }, []);

  // Check Google redirect result
  React.useEffect(() => {
    const checkRedirectResult = async () => {
      try {
        const result = await getRedirectResult(auth);
        if (result && result.user) {
          setLoading(true);
          await processLogisticsGoogleUser(result.user);
        }
      } catch (err: any) {
        console.error("Logistics Google Redirect Error:", err);
      } finally {
        setLoading(false);
      }
    };
    checkRedirectResult();
  }, []);

  // Listen to both logistics deliveries and delivery orders in real-time
  React.useEffect(() => {
    if (view !== "dashboard" || !companyProfile) return;

    let logisticsDocsMap = new Map<string, DeliveryJob>();
    let orderDocsMap = new Map<string, any>();

    const rebuildMergedDeliveries = () => {
      const merged = new Map<string, DeliveryJob>(logisticsDocsMap);

      orderDocsMap.forEach((ord, orderId) => {
        if (!ord || ord.deliveryType === "pickup" || ord.isDeleted === true) return;

        const jobId = `DLV_${orderId}`;
        const fullPickup = formatProductPickupAddress(ord) || ord.sellerAddress || "Campus Merchant Store";
        const cleanBuyerPhone = sanitizeContactPhone(ord.buyerPhone || ord.phoneNumber);
        const fullDropoff =
          (typeof ord.deliveryAddress === "string" && ord.deliveryAddress.trim()) ||
          ord.buyerAddress ||
          ord.address ||
          "Campus Hostel/Department";
        const cleanLogisticsPhone = sanitizeContactPhone(ord.logisticsPhone);

        const hasSellerHandover = Boolean(
          ord.productHandedOver ||
          ord.sellerHandoverVerified ||
          ord.pickedUpAt ||
          ord.handedOverBySellerAt ||
          ord.status === "picked_up" ||
          ord.status === "Order Picked Up" ||
          ord.deliveryStatus === "picked_up" ||
          ord.logisticsStatus === "picked_up"
        );
        const isExplicitTransit =
          (ord.status === "transit" ||
            ord.status === "In Transit" ||
            ord.deliveryStatus === "transit" ||
            ord.logisticsStatus === "transit") &&
          (hasSellerHandover || (!ord.logisticsAcceptedAt && ord.status !== "logistics_booked" && ord.deliveryStatus !== "booked"));

        let computedStatus: DeliveryJob["status"] = "pending";
        if (
          ord.status === "completed" ||
          ord.status === "Order Delivered" ||
          ord.status === "delivered" ||
          ord.deliveryStatus === "delivered" ||
          ord.logisticsStatus === "delivered" ||
          Boolean(ord.courierHandedOver) ||
          Boolean(ord.handoverVerified)
        ) {
          computedStatus = "delivered";
        } else if (ord.status === "cancelled") {
          computedStatus = "cancelled";
        } else if (ord.logisticsOfferStatus === "declined" || ord.status === "declined_by_logistics") {
          computedStatus = "cancelled";
        } else if (
          ord.status === "out_for_delivery" ||
          ord.status === "Out For Delivery" ||
          ord.deliveryStatus === "out_for_delivery" ||
          ord.logisticsStatus === "out_for_delivery"
        ) {
          computedStatus = "in_transit";
        } else if (hasSellerHandover || isExplicitTransit) {
          computedStatus = "picked_up";
        } else if (
          ord.logisticsOfferStatus === "accepted" ||
          ord.status === "logistics_booked" ||
          ord.deliveryStatus === "booked" ||
          (ord.logisticsId === companyProfile.id && ord.status === "accepted")
        ) {
          computedStatus = "accepted";
        } else if (ord.logisticsOfferStatus === "pending" || ord.status === "logistics_pending") {
          computedStatus = "pending";
        }

        const resolvedJobFee = Number(ord.deliveryFee || ord.logisticsDeliveryPrice || ord.deliveryPrice || companyProfile.baseDeliveryPrice || 0);
        const resolvedSplit = calculateDeliveryCommission(resolvedJobFee);
        if (!merged.has(jobId)) {
          merged.set(jobId, {
            id: jobId,
            orderId: orderId,
            productName: ord.productName || "Campus Product",
            productImageUrl: ord.productImageUrl || ord.productImage,
            quantity: ord.quantity || 1,
            buyerId: ord.buyerId || "",
            buyerName: ord.buyerName || "Campus Buyer",
            buyerPhone: cleanBuyerPhone,
            buyerAddress: fullDropoff,
            sellerId: ord.sellerId || "",
            sellerName: ord.sellerName || "Campus Merchant",
            sellerAddress: fullPickup,
            pickupAddress: fullPickup,
            campus: ord.pickupSchool || ord.campus || "General Campus",
            status: computedStatus,
            logisticsId: ord.logisticsId,
            logisticsName: ord.logisticsName,
            logisticsEmail: ord.logisticsEmail,
            logisticsPhone: cleanLogisticsPhone,
            deliveryTime: ord.deliveryTime,
            deliveryTimeUnit: ord.deliveryTimeUnit,
            estimatedDeliveryTimeline: formatSellerDeliverySchedule(ord),
            deliveryPrice: resolvedJobFee,
            deliveryCommissionRate: ord.deliveryCommissionRate ?? resolvedSplit.deliveryCommissionRate,
            deliveryCommissionAmount: ord.deliveryCommissionAmount ?? resolvedSplit.deliveryCommissionAmount,
            courierNetEarnings: ord.courierNetEarnings ?? resolvedSplit.courierNetEarnings,
            deliveryPin: ord.deliveryPin || ord.deliveryOtp,
            deliveryOtp: ord.deliveryOtp || ord.deliveryPin,
            deliveryPinSent: Boolean(ord.deliveryPinSent),
            deliveryPinSentAt: ord.deliveryPinSentAt,
            deliveryPinVerified: Boolean(ord.deliveryPinVerified),
            createdAt: ord.createdAt || new Date().toISOString(),
            updatedAt: ord.updatedAt || new Date().toISOString()
          });
        } else {
          const existing = { ...merged.get(jobId)! };
          existing.status = computedStatus;
          if (ord.logisticsId !== undefined) existing.logisticsId = ord.logisticsId;
          if (ord.logisticsName !== undefined) existing.logisticsName = ord.logisticsName;
          if (fullPickup && fullPickup !== "Campus Merchant Store") {
            existing.pickupAddress = fullPickup;
            existing.sellerAddress = fullPickup;
          }
          if (fullDropoff && fullDropoff !== "Campus Hostel/Department") {
            existing.buyerAddress = fullDropoff;
          }
          if (cleanBuyerPhone) {
            existing.buyerPhone = cleanBuyerPhone;
          }
          if (cleanLogisticsPhone) {
            existing.logisticsPhone = cleanLogisticsPhone;
          }
          if (ord.logisticsEmail) {
            existing.logisticsEmail = ord.logisticsEmail;
          }
          if (ord.deliveryPin || ord.deliveryOtp) {
            existing.deliveryPin = ord.deliveryPin || ord.deliveryOtp;
            existing.deliveryOtp = ord.deliveryOtp || ord.deliveryPin;
          }
          if (ord.deliveryPinSent !== undefined) {
            existing.deliveryPinSent = Boolean(ord.deliveryPinSent);
          }
          if (ord.deliveryPinSentAt) existing.deliveryPinSentAt = ord.deliveryPinSentAt;
          if (ord.deliveryPinVerified !== undefined) {
            existing.deliveryPinVerified = Boolean(ord.deliveryPinVerified);
          }
          if (ord.deliveryTime) existing.deliveryTime = ord.deliveryTime;
          if (ord.deliveryTimeUnit) existing.deliveryTimeUnit = ord.deliveryTimeUnit;
          existing.estimatedDeliveryTimeline = formatSellerDeliverySchedule({ ...existing, ...ord });
          if (ord.updatedAt) existing.updatedAt = ord.updatedAt;
          merged.set(jobId, existing);
        }
      });

      setAllDeliveries(Array.from(merged.values()));
    };

    // 1. Subscribe to logistics_deliveries collection (rebuilt on snapshot so deleted docs disappear immediately)
    const unsubscribeDeliveries = onSnapshot(query(collection(db, "logistics_deliveries"), limit(150)), (snapshot) => {
      const nextMap = new Map<string, DeliveryJob>();
      snapshot.forEach((d) => {
        const { sellerPhone: _omitSellerPhone, ...data } = d.data();
        const fullPickup = formatProductPickupAddress(data) || data.pickupAddress || data.sellerAddress || "";
        const fullDropoff =
          (typeof data.buyerAddress === "string" && data.buyerAddress.trim()) ||
          (typeof data.deliveryAddress === "string" && data.deliveryAddress.trim()) ||
          "";
        const jobFee = Number(data.deliveryFee || data.deliveryPrice || data.logisticsDeliveryPrice || 0);
        const jobSplit = calculateDeliveryCommission(jobFee);
        nextMap.set(d.id, {
          id: d.id,
          ...data,
          deliveryPrice: jobFee,
          deliveryCommissionRate: data.deliveryCommissionRate ?? jobSplit.deliveryCommissionRate,
          deliveryCommissionAmount: data.deliveryCommissionAmount ?? jobSplit.deliveryCommissionAmount,
          courierNetEarnings: data.courierNetEarnings ?? jobSplit.courierNetEarnings,
          estimatedDeliveryTimeline: formatSellerDeliverySchedule(data),
          buyerPhone: sanitizeContactPhone(data.buyerPhone),
          buyerAddress: fullDropoff || "Campus Hostel/Department",
          sellerAddress: fullPickup || data.sellerAddress || "Campus Merchant Store",
          pickupAddress: fullPickup || data.pickupAddress || data.sellerAddress || "",
          logisticsPhone: sanitizeContactPhone(data.logisticsPhone)
        } as DeliveryJob);
      });
      logisticsDocsMap = nextMap;
      rebuildMergedDeliveries();
    }, (error) => {
      if (isFirestoreQuotaError(error)) {
        notifyFirestoreQuotaExceeded("logistics_deliveries");
        return;
      }
      console.warn("Logistics deliveries subscription notice:", error);
    });

    // 2. Subscribe to orders assigned to this logistics company (aligned with Firestore rules allow list)
    const qOrders = query(
      collection(db, "orders"),
      where("logisticsId", "==", companyProfile.id),
      limit(150)
    );

    const unsubscribeOrders = onSnapshot(qOrders, (snapshot) => {
      const nextOrders = new Map<string, any>();
      snapshot.forEach((docSnap) => {
        nextOrders.set(docSnap.id, docSnap.data());
      });
      orderDocsMap = nextOrders;
      rebuildMergedDeliveries();
    }, (error) => {
      console.warn("Orders subscription for logistics:", error);
    });

    // 3. Subscribe to live companyProfile updates (depositBalance, strikes, suspension/ban status) & defaults
    const unsubscribeCompany = onSnapshot(doc(db, "logistics_companies", companyProfile.id), (snap) => {
      if (snap.exists()) {
        setCompanyProfile((prev) =>
          prev ? ({ ...prev, ...(snap.data() as any), id: snap.id } as LogisticsCompany) : prev
        );
      }
    });

    const unsubscribeDefaults = onSnapshot(
      query(collection(db, "logistics_defaults"), where("logisticsId", "==", companyProfile.id), limit(50)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as LogisticsDefaultRecord))
          .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        setMyDefaults(list);
      },
      () => {}
    );

    return () => {
      unsubscribeDeliveries();
      unsubscribeOrders();
      unsubscribeCompany();
      unsubscribeDefaults();
    };
  }, [view, companyProfile?.id]);

  const handleSubmitDefaultAppeal = async (defRecord: LogisticsDefaultRecord) => {
    if (!companyProfile || !appealReason.trim()) {
      setError("Please explain your reason and restitution details before submitting an appeal.");
      return;
    }
    setSubmittingAppeal(true);
    setError("");
    setSuccessMsg("");
    try {
      const nowIso = new Date().toISOString();
      await updateDoc(doc(db, "logistics_defaults", defRecord.id), {
        status: "appeal_submitted",
        appealStatus: "submitted",
        appealReason: appealReason.trim(),
        restitutionMethod: appealRestitutionMethod,
        restitutionProofUrl: appealProofUrl.trim(),
        appealSubmittedAt: nowIso,
        updatedAt: nowIso
      });

      await fetch("/api/logistics/submit-appeal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultId: defRecord.id,
          orderId: defRecord.orderId,
          logisticsId: companyProfile.id,
          logisticsName: companyProfile.companyName,
          logisticsEmail: companyProfile.email || auth.currentUser?.email || "",
          restitutionMethod: appealRestitutionMethod,
          appealReason: appealReason.trim(),
          restitutionProofUrl: appealProofUrl.trim()
        })
      }).catch(() => {});

      setAppealTargetId(null);
      setAppealReason("");
      setAppealProofUrl("");
      setSuccessMsg("Your appeal and restitution evidence have been sent to Shopiversity Admin for compliance review.");
    } catch (err: any) {
      setError(getFirestoreErrorMessage(err) || "Failed to submit appeal.");
    } finally {
      setSubmittingAppeal(false);
    }
  };

  // Verify that non-history courier jobs (pending / active) still have existing orders and users;
  // automatically remove orphaned/non-existent ones while keeping delivery history ("delivered" / "cancelled") intact.
  React.useEffect(() => {
    if (view !== "dashboard" || !companyProfile || allDeliveries.length === 0) return;
    let isCancelled = false;

    const verifyActiveAndPendingJobs = async () => {
      const candidates = allDeliveries.filter(
        (job) => ["pending", "accepted", "picked_up", "in_transit"].includes(job.status)
      );

      for (const job of candidates) {
        if (isCancelled) break;
        const checkKey = `${job.id}:${job.orderId || ""}:${job.status}:${job.updatedAt || ""}`;
        if (verifiedJobKeysRef.current.has(checkKey)) continue;

        const markOrphanInvalidAndPrune = async () => {
          if (!isCancelled) {
            setInvalidOrphanJobIds((prev) => {
              if (prev.has(job.id)) return prev;
              const next = new Set(prev);
              next.add(job.id);
              return next;
            });
          }
          try {
            await deleteDoc(doc(db, "logistics_deliveries", job.id));
          } catch {
            // Non-blocking cleanup fallback; UI filter still removes it immediately
          }
        };

        try {
          if (!job.orderId) {
            await markOrphanInvalidAndPrune();
            continue;
          }

          const orderSnap = await getDoc(doc(db, "orders", job.orderId));
          if (isCancelled) break;

          if (!orderSnap.exists()) {
            await markOrphanInvalidAndPrune();
            continue;
          }

          const ord = orderSnap.data() as any;
          if (ord.deliveryType === "pickup" || ord.isDeleted === true) {
            await markOrphanInvalidAndPrune();
            continue;
          }

          if (ord.status === "cancelled") {
            try {
              await setDoc(doc(db, "logistics_deliveries", job.id), {
                status: "cancelled",
                updatedAt: ord.updatedAt || new Date().toISOString()
              }, { merge: true });
            } catch {}
            verifiedJobKeysRef.current.add(checkKey);
            continue;
          }

          if (
            ord.status === "completed" ||
            ord.status === "Order Delivered" ||
            ord.status === "delivered" ||
            ord.deliveryStatus === "delivered" ||
            ord.logisticsStatus === "delivered" ||
            Boolean(ord.courierHandedOver) ||
            Boolean(ord.handoverVerified)
          ) {
            try {
              await setDoc(doc(db, "logistics_deliveries", job.id), {
                status: "delivered",
                updatedAt: ord.updatedAt || new Date().toISOString()
              }, { merge: true });
            } catch {}
            verifiedJobKeysRef.current.add(checkKey);
            continue;
          }

          const [sellerSnap, buyerSnap, productSnap] = await Promise.all([
            ord.sellerId ? getDoc(doc(db, "users", ord.sellerId)).catch(() => null) : Promise.resolve(null),
            ord.buyerId ? getDoc(doc(db, "users", ord.buyerId)).catch(() => null) : Promise.resolve(null),
            job.status === "pending" && ord.productId
              ? getDoc(doc(db, "products", ord.productId)).catch(() => null)
              : Promise.resolve(null)
          ]);
          if (isCancelled) break;

          const missingSeller = Boolean(ord.sellerId && sellerSnap && !sellerSnap.exists());
          const missingBuyer = Boolean(ord.buyerId && buyerSnap && !buyerSnap.exists());
          const missingPendingProduct = Boolean(job.status === "pending" && ord.productId && productSnap && !productSnap.exists());

          if (missingSeller || missingBuyer || missingPendingProduct) {
            await markOrphanInvalidAndPrune();
            continue;
          }

          verifiedJobKeysRef.current.add(checkKey);
        } catch {
          // Leave untouched on transient network/quota errors
        }
      }
    };

    void verifyActiveAndPendingJobs();

    return () => {
      isCancelled = true;
    };
  }, [allDeliveries, view, companyProfile]);

  // Filter lists based on company profile
  const availableJobs = React.useMemo(() => {
    if (!companyProfile) return [];
    return allDeliveries.filter((job) => {
      if (job.status !== "pending") return false;
      if (invalidOrphanJobIds.has(job.id)) return false;

      // 1. Direct offer to this company
      const isDirectOffer = 
        job.logisticsId === companyProfile.id || 
        (!!job.logisticsName && !!companyProfile.companyName && job.logisticsName.toLowerCase().trim() === companyProfile.companyName.toLowerCase().trim());
      
      if (isDirectOffer) return true;

      // 2. If filtering by covered campuses
      if (scopeCampusFilter === "covered" && companyProfile.coveredCampuses && companyProfile.coveredCampuses.length > 0) {
        const matchesCampus = companyProfile.coveredCampuses.some(
          c => c.toLowerCase().includes(job.campus?.toLowerCase() || "") || 
               (job.campus && job.campus.toLowerCase().includes(c.toLowerCase())) ||
               job.campus === "General" ||
               job.campus === "All Campuses"
        );
        return matchesCampus;
      }

      // Default: show all available campus jobs
      return true;
    });
  }, [allDeliveries, companyProfile, scopeCampusFilter, invalidOrphanJobIds]);

  const directOffers = React.useMemo(() => {
    if (!companyProfile) return [];
    return allDeliveries.filter((job) => 
      job.status === "pending" && 
      !invalidOrphanJobIds.has(job.id) &&
      (job.logisticsId === companyProfile.id || 
       (!!job.logisticsName && !!companyProfile.companyName && job.logisticsName.toLowerCase().trim() === companyProfile.companyName.toLowerCase().trim()))
    );
  }, [allDeliveries, companyProfile, invalidOrphanJobIds]);

  const activeDeliveries = React.useMemo(() => {
    if (!companyProfile) return [];
    return allDeliveries.filter((job) => 
      !invalidOrphanJobIds.has(job.id) &&
      (job.logisticsId === companyProfile.id || (!!job.logisticsName && !!companyProfile.companyName && job.logisticsName.toLowerCase().trim() === companyProfile.companyName.toLowerCase().trim())) && 
      ["accepted", "picked_up", "in_transit"].includes(job.status)
    );
  }, [allDeliveries, companyProfile, invalidOrphanJobIds]);

  const deliveryHistory = React.useMemo(() => {
    if (!companyProfile) return [];
    return allDeliveries.filter((job) => 
      (job.logisticsId === companyProfile.id || (!!job.logisticsName && !!companyProfile.companyName && job.logisticsName.toLowerCase().trim() === companyProfile.companyName.toLowerCase().trim())) && 
      ["delivered", "cancelled"].includes(job.status)
    );
  }, [allDeliveries, companyProfile]);

  // Derived counts for tabs and filters
  const directOffersCount = React.useMemo(() => {
    return availableJobs.filter(job => 
      job.logisticsId === companyProfile?.id || 
      (!!job.logisticsName && !!companyProfile?.companyName && job.logisticsName.toLowerCase().trim() === companyProfile.companyName.toLowerCase().trim())
    ).length;
  }, [availableJobs, companyProfile]);

  const openPoolCount = React.useMemo(() => {
    return availableJobs.filter(job => 
      job.logisticsId !== companyProfile?.id && 
      !(!!job.logisticsName && !!companyProfile?.companyName && job.logisticsName.toLowerCase().trim() === companyProfile.companyName.toLowerCase().trim())
    ).length;
  }, [availableJobs, companyProfile]);

  // Arranged, filtered, and sorted available jobs
  const arrangedAvailableJobs = React.useMemo(() => {
    let list = [...availableJobs];

    if (availableTypeFilter === "direct") {
      list = list.filter(job => 
        job.logisticsId === companyProfile?.id || 
        (!!job.logisticsName && !!companyProfile?.companyName && job.logisticsName.toLowerCase().trim() === companyProfile.companyName.toLowerCase().trim())
      );
    } else if (availableTypeFilter === "open") {
      list = list.filter(job => 
        job.logisticsId !== companyProfile?.id && 
        !(!!job.logisticsName && !!companyProfile?.companyName && job.logisticsName.toLowerCase().trim() === companyProfile.companyName.toLowerCase().trim())
      );
    }

    if (availableSearchQuery.trim()) {
      const q = availableSearchQuery.toLowerCase().trim();
      list = list.filter(job => 
        job.orderId.toLowerCase().includes(q) ||
        job.productName.toLowerCase().includes(q) ||
        job.campus.toLowerCase().includes(q) ||
        job.sellerName.toLowerCase().includes(q) ||
        job.buyerName.toLowerCase().includes(q) ||
        job.sellerAddress.toLowerCase().includes(q) ||
        (job.pickupAddress && job.pickupAddress.toLowerCase().includes(q)) ||
        job.buyerAddress.toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => {
      const isDirectA = a.logisticsId === companyProfile?.id || (!!a.logisticsName && !!companyProfile?.companyName && a.logisticsName.toLowerCase().trim() === companyProfile.companyName.toLowerCase().trim());
      const isDirectB = b.logisticsId === companyProfile?.id || (!!b.logisticsName && !!companyProfile?.companyName && b.logisticsName.toLowerCase().trim() === companyProfile.companyName.toLowerCase().trim());

      if (availableSortBy === "direct_first") {
        if (isDirectA && !isDirectB) return -1;
        if (!isDirectA && isDirectB) return 1;
        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      }
      if (availableSortBy === "newest") {
        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      }
      if (availableSortBy === "oldest") {
        return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
      }
      if (availableSortBy === "highest_fare") {
        return (b.deliveryPrice || 0) - (a.deliveryPrice || 0);
      }
      return 0;
    });

    return list;
  }, [availableJobs, availableTypeFilter, availableSearchQuery, availableSortBy, companyProfile]);

  // Stage breakdown counts for active deliveries
  const stageAcceptedCount = React.useMemo(() => activeDeliveries.filter(j => j.status === "accepted").length, [activeDeliveries]);
  const stagePickedUpCount = React.useMemo(() => activeDeliveries.filter(j => j.status === "picked_up").length, [activeDeliveries]);
  const stageInTransitCount = React.useMemo(() => activeDeliveries.filter(j => j.status === "in_transit").length, [activeDeliveries]);

  // Arranged, filtered, and sorted active deliveries
  const arrangedActiveDeliveries = React.useMemo(() => {
    let list = [...activeDeliveries];

    if (activeStageFilter !== "all") {
      list = list.filter(job => job.status === activeStageFilter);
    }

    if (activeSearchQuery.trim()) {
      const q = activeSearchQuery.toLowerCase().trim();
      list = list.filter(job => 
        job.orderId.toLowerCase().includes(q) ||
        job.productName.toLowerCase().includes(q) ||
        job.campus.toLowerCase().includes(q) ||
        job.sellerName.toLowerCase().includes(q) ||
        job.buyerName.toLowerCase().includes(q) ||
        job.sellerAddress.toLowerCase().includes(q) ||
        (job.pickupAddress && job.pickupAddress.toLowerCase().includes(q)) ||
        job.buyerAddress.toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => {
      if (activeSortBy === "pipeline") {
        // Sequential fulfillment sequence:
        // 1. accepted (Awaiting pickup from seller)
        // 2. picked_up (Package picked up, in transit)
        // 3. in_transit (Out for delivery to buyer, needs 6-digit PIN)
        const stageWeight: Record<string, number> = {
          "accepted": 1,
          "picked_up": 2,
          "in_transit": 3
        };
        const weightA = stageWeight[a.status] || 99;
        const weightB = stageWeight[b.status] || 99;
        if (weightA !== weightB) return weightA - weightB;
        return new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime();
      }
      if (activeSortBy === "urgent") {
        // Urgent handover action needed first:
        // 1. in_transit (Arrived at buyer, awaiting buyer's 6-digit PIN)
        // 2. picked_up (In transit)
        // 3. accepted (Awaiting seller pickup)
        const stageWeight: Record<string, number> = {
          "in_transit": 1,
          "picked_up": 2,
          "accepted": 3
        };
        const weightA = stageWeight[a.status] || 99;
        const weightB = stageWeight[b.status] || 99;
        if (weightA !== weightB) return weightA - weightB;
        return new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime();
      }
      if (activeSortBy === "newest") {
        return new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime();
      }
      if (activeSortBy === "oldest") {
        return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
      }
      if (activeSortBy === "highest_fare") {
        return (b.deliveryPrice || 0) - (a.deliveryPrice || 0);
      }
      return 0;
    });

    return list;
  }, [activeDeliveries, activeStageFilter, activeSearchQuery, activeSortBy]);

  // History counts and arranged list
  const historyDeliveredCount = React.useMemo(() => deliveryHistory.filter(j => j.status === "delivered").length, [deliveryHistory]);
  const historyCancelledCount = React.useMemo(() => deliveryHistory.filter(j => j.status === "cancelled").length, [deliveryHistory]);

  const arrangedDeliveryHistory = React.useMemo(() => {
    let list = [...deliveryHistory];

    if (historyStatusFilter !== "all") {
      list = list.filter(job => job.status === historyStatusFilter);
    }

    if (historySearchQuery.trim()) {
      const q = historySearchQuery.toLowerCase().trim();
      list = list.filter(job => 
        job.orderId.toLowerCase().includes(q) ||
        job.productName.toLowerCase().includes(q) ||
        job.campus.toLowerCase().includes(q) ||
        job.sellerName.toLowerCase().includes(q) ||
        job.buyerName.toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => {
      if (historySortBy === "newest") {
        return new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime();
      }
      if (historySortBy === "oldest") {
        return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
      }
      if (historySortBy === "highest_fare") {
        return (b.deliveryPrice || 0) - (a.deliveryPrice || 0);
      }
      return 0;
    });

    return list;
  }, [deliveryHistory, historyStatusFilter, historySearchQuery, historySortBy]);

  const processLogisticsGoogleUser = async (user: any) => {
    const cleanGoogleEmail = (user.email || "").toLowerCase().trim();
    
    // 1. Check if logistics company profile already exists
    let existingProfile: LogisticsCompany | null = null;
    const companyDoc = await getDoc(doc(db, "logistics_companies", user.uid));
    if (companyDoc.exists()) {
      existingProfile = companyDoc.data() as LogisticsCompany;
    } else if (cleanGoogleEmail) {
      try {
        const qComp = query(collection(db, "logistics_companies"), where("email", "==", cleanGoogleEmail));
        const snapComp = await getDocs(qComp);
        if (!snapComp.empty) {
          existingProfile = snapComp.docs[0].data() as LogisticsCompany;
        }
      } catch (e) {
        console.warn("Logistics Google email check notice:", e);
      }
    }

    if (existingProfile) {
      if (!existingProfile.isVerified) {
        const targetEmail = (cleanGoogleEmail || existingProfile.email || "").trim().toLowerCase();
        setCompanyProfile(null);
        setEmail(targetEmail);
        setCompanyName(existingProfile.companyName || "");
        setVerificationCode("");
        setResendCooldown(30);
        if (typeof window !== "undefined" && targetEmail) {
          sessionStorage.setItem(`shopiversity_logistics_otp_sent_${targetEmail}`, "true");
        }
        try {
          const vRes = await fetch("/api/send-verification", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email: targetEmail,
              userName: existingProfile.companyName,
              role: "logistics"
            })
          });
          const vData = await vRes.json().catch(() => ({}));
          if (vRes.ok && vData.sent) {
            setVerificationToken(vData.verificationToken || "");
            setSuccessMsg(`Your account is not verified yet. A 6-digit verification code has been sent to ${targetEmail} via Brevo. Check your email inbox and enter it below.`);
          } else {
            setError(vData.error || `Failed to send verification code to ${targetEmail} via Brevo. Please click Resend Code.`);
          }
        } catch {
          setError("Network error sending Brevo verification code. Please click Resend Code.");
        }
        setView("verify");
        return;
      }

      await setDoc(doc(db, "users", user.uid), {
        role: "logistics",
        state: "Logistics Partner",
        displayName: existingProfile.companyName,
        businessName: existingProfile.companyName,
        isVerified: true,
        authProvider: "google",
        isGoogleAccount: true,
        hasPassword: false
      }, { merge: true }).catch(() => {});
      setCompanyProfile(existingProfile);
      setView("dashboard");
      if (!isLogisticsCompanyProfileComplete(existingProfile)) {
        setActiveTab("profile");
        setIsEditingProfile(true);
      }
      return;
    }

    // 2. If in login mode, reject unregistered email immediately
    if (view === "login") {
      try {
        await deleteUser(user);
      } catch {
        await signOut(auth).catch(() => {});
      }
      setErrorPopup({
        isOpen: true,
        type: "profile_missing",
        title: "Unregistered Email Address",
        message: `The email "${cleanGoogleEmail}" is not registered as a Logistics Partner on SHOPIVERSITY. Unregistered emails cannot sign in. Please register your company first.`,
        email: cleanGoogleEmail,
        primaryActionLabel: "Register Company",
        onPrimaryAction: () => {
          setErrorPopup(null);
          setView("signup");
          setEmail(cleanGoogleEmail);
        },
        secondaryActionLabel: "Close",
        onSecondaryAction: () => setErrorPopup(null)
      });
      setError(`No logistics account is registered with "${cleanGoogleEmail}". Unregistered emails cannot sign in.`);
      return;
    }

    // 3. Create/Register new company profile using Google account details or entered Company Name (fleet profile details are filled after signup)
    const profile: LogisticsCompany = {
      id: user.uid,
      companyName: companyName.trim() || user.displayName || "",
      rcNumber: "",
      email: cleanGoogleEmail || user.email || "",
      phoneNumber: user.phoneNumber || "",
      officeAddress: "",
      vehicleTypes: [],
      coveredCampuses: [],
      baseDeliveryPrice: 0,
      isVerified: false, // 6-digit email OTP verification required via Brevo
      isActive: true,
      createdAt: new Date().toISOString()
    };

    const isProfileComplete = isLogisticsCompanyProfileComplete(profile);

    await Promise.all([
      setDoc(doc(db, "logistics_companies", user.uid), profile, { merge: true }),
      setDoc(doc(db, "users", user.uid), {
        uid: user.uid,
        displayName: profile.companyName || user.displayName || "Logistics Account",
        username: ((profile.companyName || cleanGoogleEmail.split("@")[0] || "logistics").toLowerCase().replace(/[^a-z0-9]/g, "") || "logistics") + "_logistics",
        email: cleanGoogleEmail || user.email,
        phoneNumber: profile.phoneNumber,
        role: "logistics",
        isVerified: false,
        isSuspended: false,
        reportCount: 0,
        createdAt: new Date().toISOString(),
        businessName: profile.companyName,
        location: profile.officeAddress,
        deliveryAddress: profile.officeAddress,
        state: "Logistics Partner",
        profileCompleted: isProfileComplete,
        authProvider: "google",
        isGoogleAccount: true,
        hasPassword: false
      }, { merge: true })
    ]);

    void syncProfileCompletionForReminders({
      userId: user.uid,
      email: cleanGoogleEmail || user.email,
      name: profile.companyName || "Logistics Partner",
      role: "logistics",
      profileCompleted: isProfileComplete,
      missingFields: getLogisticsCompanyProfileChecklist(profile).filter(c => !c.complete).map(c => c.label).join(", "),
      createdAt: profile.createdAt
    });

    setCompanyProfile(profile);
    setVerificationCode("");
    setEmail(cleanGoogleEmail || user.email || "");
    setCompanyName(profile.companyName);
    setResendCooldown(30);

    try {
      const { ok, data: vData } = await fetchSendVerificationWithRetry({
        email: cleanGoogleEmail,
        userName: profile.companyName,
        role: "logistics"
      });
      if (ok && vData.sent) {
        setVerificationToken(vData.verificationToken || "");
        setSuccessMsg(`A 6-digit verification code has been dispatched to ${cleanGoogleEmail}. Enter it from your email inbox below.`);
      } else {
        setError(vData.error || `Failed to dispatch verification code to ${cleanGoogleEmail}. Please click Resend Code.`);
      }
    } catch (vErr) {
      console.warn("Email verification dispatch notice for logistics:", vErr);
      setError("Network error dispatching verification code. Please click Resend Code.");
    }

    setView("verify");
  };

  // Handle Google Auth (Login or Signup)
  const handleGoogleAuth = async () => {
    if (view === "signup" && !agreedToTerms) {
      setError("Please agree to Shopiversity's Terms & Conditions to create a delivery company account.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      let user = null;
      try {
        const result = await signInWithPopup(auth, googleProvider);
        user = result.user;
      } catch (popupErr: any) {
        const code = popupErr?.code || "";
        console.warn("Logistics Google popup notice:", popupErr);
        if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
          setLoading(false);
          return;
        }
        if (code === "auth/unauthorized-domain") {
          const host = window.location.hostname;
          setError(`Google Sign-In: The domain "${host}" is not authorized in Firebase. In Firebase Console, go to Authentication -> Settings -> Authorized domains and add "${host}".`);
          setLoading(false);
          return;
        }
        if (code === "auth/popup-blocked") {
          const inIframe = typeof window !== "undefined" && window.self !== window.top;
          if (!inIframe) {
            await signInWithRedirect(auth, googleProvider);
            return;
          } else {
            setError("Google sign-in popup was blocked by your browser. Please allow popups for this site or use email & password.");
            setLoading(false);
            return;
          }
        }
        throw popupErr;
      }

      if (user) {
        await processLogisticsGoogleUser(user);
      }
    } catch (err: any) {
      const errorCode = err?.code || "";
      if (errorCode === "auth/popup-closed-by-user" || errorCode === "auth/cancelled-popup-request") {
        setError("");
      } else if (errorCode === "auth/unauthorized-domain") {
        const host = window.location.hostname;
        setError(`Google Sign-In: The domain "${host}" is not authorized in Firebase. Please add "${host}" to Firebase Console > Authentication > Settings > Authorized Domains.`);
      } else {
        console.error("Google Auth error in LogisticsHub:", err);
        setError(getFirestoreErrorMessage(err) || "Failed to sign in with Google.");
      }
    } finally {
      setLoading(false);
    }
  };

  // Handle Login
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    const cleanEmail = loginEmail.trim().toLowerCase();
    if (!cleanEmail || !loginPassword) {
      setError("Please enter your company email address and password.");
      setLoading(false);
      return;
    }

    try {
      const userCredential = await signInWithEmailAndPassword(auth, cleanEmail, loginPassword);
      const user = userCredential.user;
      
      const docSnap = await getDoc(doc(db, "logistics_companies", user.uid));
      let profile: LogisticsCompany | null = docSnap.exists() ? (docSnap.data() as LogisticsCompany) : null;

      if (!profile) {
        const qComp = query(collection(db, "logistics_companies"), where("email", "==", cleanEmail));
        const snapComp = await getDocs(qComp);
        if (!snapComp.empty) {
          profile = snapComp.docs[0].data() as LogisticsCompany;
        }
      }

      if (!profile) {
        await signOut(auth);
        setErrorPopup({
          isOpen: true,
          type: "buyer_seller_mismatch",
          title: "Logistics Profile Not Found",
          message: `The account "${cleanEmail}" does not have an active Logistics Company registration on SHOPIVERSITY. Unregistered emails cannot sign in.`,
          email: cleanEmail,
          primaryActionLabel: "Register as Logistics Company",
          onPrimaryAction: () => {
            setErrorPopup(null);
            setView("signup");
            setEmail(cleanEmail);
          }
        });
        setError("This account is not registered as a Logistics Fleet Partner.");
        setLoading(false);
        return;
      }

      if (!profile.isVerified) {
        setCompanyProfile(null);
        setEmail(cleanEmail);
        setCompanyName(profile.companyName || "");
        setVerificationCode("");
        setResendCooldown(30);
        if (typeof window !== "undefined") {
          sessionStorage.setItem(`shopiversity_logistics_otp_sent_${cleanEmail}`, "true");
        }
        try {
          const { ok, data: vData } = await fetchSendVerificationWithRetry({
            email: cleanEmail,
            userName: profile.companyName,
            role: "logistics"
          });
          if (ok && vData.sent) {
            setVerificationToken(vData.verificationToken || "");
            setSuccessMsg(`Your account is not verified yet. A 6-digit verification code has been sent to ${cleanEmail}. Check your email inbox.`);
          } else {
            if (typeof window !== "undefined") {
              sessionStorage.removeItem(`shopiversity_logistics_otp_sent_${cleanEmail}`);
            }
            setError(vData.error || "Failed to send verification code. Please click Resend Code.");
          }
        } catch {
          if (typeof window !== "undefined") {
            sessionStorage.removeItem(`shopiversity_logistics_otp_sent_${cleanEmail}`);
          }
          setError("Network error sending verification code. Please click Resend Code.");
        }
        setView("verify");
        setLoading(false);
        return;
      }

      await setDoc(doc(db, "users", user.uid), {
        role: "logistics",
        state: "Logistics Partner",
        displayName: profile.companyName,
        businessName: profile.companyName,
        isVerified: true
      }, { merge: true }).catch(() => {});

      setCompanyProfile(profile);
      setView("dashboard");
      if (!isLogisticsCompanyProfileComplete(profile)) {
        setActiveTab("profile");
        setIsEditingProfile(true);
      }
    } catch (err: any) {
      console.error("Logistics login error:", err);
      if (err.code === "auth/invalid-credential" || err.code === "auth/user-not-found" || err.code === "auth/wrong-password") {
        if (err.code === "auth/user-not-found") {
          const cleanLoginEmail = loginEmail.trim().toLowerCase();
          try {
            const [staleComp, staleUser] = await Promise.all([
              getDocs(query(collection(db, "logistics_companies"), where("email", "==", cleanLoginEmail))).catch(() => ({ docs: [] } as any)),
              getDocs(query(collection(db, "users"), where("email", "==", cleanLoginEmail))).catch(() => ({ docs: [] } as any))
            ]);
            const staleIds = new Set<string>([...staleComp.docs, ...staleUser.docs].map((d: any) => d.id).filter(Boolean));
            for (const sid of staleIds) {
              await cascadeDeleteUserAccount(sid, undefined, { skipAuthDelete: true, skipOrderGuards: true });
            }
          } catch {}
          setErrorPopup({
            isOpen: true,
            type: "unregistered_email",
            title: "Logistics Email Not Registered",
            message: `No logistics company account exists for "${cleanLoginEmail}". Please register your logistics fleet first before logging in.`,
            email: cleanLoginEmail,
            primaryActionLabel: "Register Logistics Company",
            onPrimaryAction: () => {
              setErrorPopup(null);
              setView("signup");
              setEmail(cleanLoginEmail);
            },
            secondaryActionLabel: "Try Another Email"
          });
        }
        setError("Invalid company email or password. Please verify your credentials or reset your password.");
      } else if (err.code === "auth/invalid-email") {
        setError("Please enter a valid email address format.");
      } else if (err.code === "auth/too-many-requests") {
        setError("Too many login attempts. Please wait a moment before trying again.");
      } else {
        setError(getFirestoreErrorMessage(err) || err.message || "Failed to log in. Please check your credentials.");
      }
    } finally {
      setLoading(false);
    }
  };

  // Handle Register Initiate (Triggers Brevo email verification view)
  const handleRegisterInit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");

    if (!agreedToTerms) {
      return setError("You must agree to Shopiversity's Terms & Conditions to register.");
    }
    if (!companyName.trim()) return setError("Company Name is required.");
    if (!email.trim()) return setError("Corporate email address is required.");
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#^()_+\-=\[\]{};':"\\|,.<>\/?]).{6,}$/;
    if (!passwordRegex.test(password)) {
      return setError("Password must be at least 6 characters long and contain at least one uppercase letter, one lowercase letter, one number, and one special character.");
    }
    if (password !== confirmPassword) return setError("Passwords do not match.");

    const cleanEmail = email.trim().toLowerCase();
    setLoading(true);
    try {
      if (auth.currentUser && (auth.currentUser.email || "").trim().toLowerCase() === cleanEmail) {
        const stillActive = await verifyFirebaseAuthUserExists(auth.currentUser);
        if (stillActive) {
          setErrorPopup({
            isOpen: true,
            type: "email_in_use",
            title: "Logistics Company Already Exists",
            message: `You are already signed in with "${cleanEmail}". Please access your Logistics Dashboard or use a different email address.`,
            email: cleanEmail,
            primaryActionLabel: "Switch to Logistics Login",
            onPrimaryAction: () => {
              setErrorPopup(null);
              setView("login");
              setLoginEmail(cleanEmail);
            }
          });
          setLoading(false);
          return;
        }
        await cascadeDeleteUserAccount(auth.currentUser.uid, auth.currentUser, {
          skipAuthDelete: true,
          skipOrderGuards: true,
          skipEmail: true
        });
        await signOut(auth).catch(() => {});
      }

      // Dispatch 6-digit verification code (generated on server, never revealed in UI)
      const { ok, data: vData } = await fetchSendVerificationWithRetry({
        email: cleanEmail,
        userName: companyName.trim(),
        role: "logistics"
      });
      setVerificationCode("");
      setResendCooldown(30);

      if (ok && vData.sent) {
        setVerificationToken(vData.verificationToken || "");
        setSuccessMsg(`A 6-digit verification code has been dispatched to ${cleanEmail}. Check your email inbox and enter it below.`);
      } else {
        setError(vData.error || `Failed to send verification code to ${cleanEmail}. Please try Resend Code.`);
      }
    } catch (checkErr) {
      console.warn("Logistics register init notice:", checkErr);
      setError("Failed to connect to email verification service. Please try Resend Code.");
    } finally {
      setLoading(false);
    }

    setView("verify");
  };

  // Resend Logistics Verification Code
  const handleResendLogisticsCode = async () => {
    if (resendCooldown > 0 || isResending) return;
    setIsResending(true);
    setError("");
    setSuccessMsg("");
    setVerificationCode("");
    setResendCooldown(30);

    const cleanEmail = email.trim().toLowerCase();
    try {
      const { ok, data: vData } = await fetchSendVerificationWithRetry({
        email: cleanEmail,
        userName: companyName.trim() || "Logistics Partner",
        role: "logistics"
      });
      if (ok && vData.sent) {
        setVerificationToken(vData.verificationToken || "");
        setSuccessMsg(`A fresh 6-digit verification code has been sent to ${cleanEmail}! Check your email inbox.`);
      } else {
        setError(vData.error || `Failed to resend verification code to ${cleanEmail}.`);
      }
    } catch (e) {
      console.warn("Resend verification notice:", e);
      setError("Network error resending verification code.");
    } finally {
      setIsResending(false);
    }
  };

  // Change Email during Logistics Verification ("Update & Save")
  const handleChangeLogisticsEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newEmailInput.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError("Please enter a valid new email address.");
      return;
    }
    const formerEmail = email.trim().toLowerCase();
    if (trimmed === formerEmail) {
      setError("Please enter a different email address from your current one.");
      return;
    }

    setLoading(true);
    setError("");
    setSuccessMsg("");
    try {
      const [compSnap, userSnap] = await Promise.all([
        getDocs(query(collection(db, "logistics_companies"), where("email", "==", trimmed))),
        getDocs(query(collection(db, "users"), where("email", "==", trimmed)))
      ]);
      const currentUid = auth.currentUser?.uid;
      const compConflict = compSnap.docs.find(d => d.id !== currentUid);
      const userConflict = userSnap.docs.find(d => d.id !== currentUid);
      if (compConflict || userConflict) {
        setError("This email address is already registered to another account.");
        setLoading(false);
        return;
      }

      if (auth.currentUser) {
        try {
          await updateDoc(doc(db, "users", auth.currentUser.uid), { email: trimmed });
        } catch {}
        if (companyProfile) {
          try {
            await updateDoc(doc(db, "logistics_companies", auth.currentUser.uid), { email: trimmed });
            setCompanyProfile({ ...companyProfile, email: trimmed });
          } catch {}
        }
      }

      setEmail(trimmed);
      setVerificationCode("");
      setVerificationToken("");
      setShowChangeEmail(false);
      setNewEmailInput("");
      setResendCooldown(30);

      const { ok, data: vData } = await fetchSendVerificationWithRetry({
        email: trimmed,
        userName: companyName.trim() || companyProfile?.companyName || "Logistics Partner",
        role: "logistics"
      });
      if (ok && vData.sent) {
        setVerificationToken(vData.verificationToken || "");
        setSuccessMsg(`Email updated from ${formerEmail} to ${trimmed}! A new 6-digit verification code has been sent to ${trimmed}.`);
      } else {
        setError(vData.error || `Email updated to ${trimmed}, but code delivery failed. Please click Resend Code.`);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to update email address.");
    } finally {
      setLoading(false);
    }
  };

  // Handle OTP Verification and Final Account Creation
  const handleVerifyAndCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const codeToVerify = (verificationCode || "").trim();
    if (!codeToVerify || codeToVerify.length !== 6) {
      return setError("Please enter the full 6-digit verification code from your email.");
    }

    const cleanEmail = email.trim().toLowerCase();
    let isCodeValid = false;
    let verifyErrMsg = "";
    try {
      const verifyRes = await fetch("/api/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: cleanEmail,
          code: codeToVerify,
          verificationToken,
          type: "email"
        })
      });
      const vData = await verifyRes.json().catch(() => ({}));
      if (verifyRes.ok && vData.success && vData.verified) {
        isCodeValid = true;
      } else {
        verifyErrMsg = vData.error || "";
      }
    } catch (vErr) {
      console.warn("Verify code API notice:", vErr);
    }

    if (!isCodeValid) {
      return setError(verifyErrMsg || "Invalid or expired 6-digit verification code. Please check your email inbox and try again.");
    }

    setLoading(true);
    try {
      // Create user in standard firebase auth if not already signed in with Google
      let user = auth.currentUser;
      const isGoogleUser = Boolean(user && user.providerData?.some(p => p.providerId === "google.com") && !user.providerData?.some(p => p.providerId === "password"));
      if (!user) {
        const userCredential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        user = userCredential.user;
      }

      // Purge any stale Firestore records left behind from a previously deleted Firebase Auth user with this email
      try {
        const [staleComp, staleUser] = await Promise.all([
          getDocs(query(collection(db, "logistics_companies"), where("email", "==", cleanEmail))).catch(() => ({ docs: [] } as any)),
          getDocs(query(collection(db, "users"), where("email", "==", cleanEmail))).catch(() => ({ docs: [] } as any))
        ]);
        const staleUidSet = new Set<string>();
        for (const d of [...staleComp.docs, ...staleUser.docs]) {
          if (d.id && d.id !== user.uid) {
            staleUidSet.add(d.id);
          }
        }
        for (const staleUid of staleUidSet) {
          await cascadeDeleteUserAccount(staleUid, undefined, {
            skipAuthDelete: true,
            skipOrderGuards: true,
            skipEmail: true
          });
        }
      } catch (staleCleanErr) {
        console.warn("Logistics stale cleanup notice:", staleCleanErr);
      }

      let existingStoredProfile: Partial<LogisticsCompany> | null = null;
      try {
        const existingDoc = await getDoc(doc(db, "logistics_companies", user.uid));
        if (existingDoc.exists()) {
          existingStoredProfile = existingDoc.data() as LogisticsCompany;
        }
      } catch {}

      const baseComp = existingStoredProfile || companyProfile;
      const profile: LogisticsCompany = {
        ...(existingStoredProfile || {}),
        id: user.uid,
        companyName: companyName.trim() || baseComp?.companyName || user.displayName || "",
        rcNumber: baseComp?.rcNumber || "",
        email: cleanEmail,
        phoneNumber: baseComp?.phoneNumber || "",
        officeAddress: baseComp?.officeAddress || "",
        vehicleTypes: baseComp?.vehicleTypes || [],
        coveredCampuses: baseComp?.coveredCampuses || [],
        baseDeliveryPrice: Number(baseComp?.baseDeliveryPrice) > 0 ? Number(baseComp?.baseDeliveryPrice) : 0,
        isVerified: true,
        isActive: true,
        createdAt: baseComp?.createdAt || new Date().toISOString()
      };

      const isProfileComplete = isLogisticsCompanyProfileComplete(profile);

      // Set profile immediately so listeners know user is a logistics company
      setCompanyProfile(profile);

      // Save logistics company profile AND users document concurrently
      await Promise.all([
        setDoc(doc(db, "logistics_companies", user.uid), profile, { merge: true }),
        setDoc(doc(db, "users", user.uid), {
          uid: user.uid,
          displayName: profile.companyName || user.displayName || "Logistics Account",
          username: ((profile.companyName || cleanEmail.split("@")[0] || "logistics").toLowerCase().replace(/[^a-z0-9]/g, "") || "logistics") + "_logistics",
          email: cleanEmail,
          phoneNumber: profile.phoneNumber || "",
          role: "logistics",
          isVerified: true,
          isSuspended: false,
          reportCount: 0,
          createdAt: profile.createdAt || new Date().toISOString(),
          businessName: profile.companyName,
          location: profile.officeAddress,
          deliveryAddress: profile.officeAddress,
          state: "Logistics Partner",
          profileCompleted: isProfileComplete,
          authProvider: isGoogleUser ? "google" : "password",
          isGoogleAccount: isGoogleUser,
          hasPassword: !isGoogleUser
        }, { merge: true })
      ]);
      if (typeof window !== "undefined") {
        sessionStorage.removeItem(`shopiversity_logistics_otp_sent_${cleanEmail}`);
      }

      void syncProfileCompletionForReminders({
        userId: user.uid,
        email: cleanEmail,
        name: profile.companyName || "Logistics Partner",
        role: "logistics",
        profileCompleted: isProfileComplete,
        missingFields: getLogisticsCompanyProfileChecklist(profile).filter(c => !c.complete).map(c => c.label).join(", "),
        createdAt: profile.createdAt
      });

      setSuccessMsg(
        isProfileComplete
          ? "Logistics company account created and verified successfully! Welcome to your Logistics Hub."
          : "Email verified! Please complete your Company Fleet Profile details (including your delivery fee) below."
      );
      void triggerTemplatedEmail({
        templateId: "logistics_welcome",
        recipientEmail: cleanEmail,
        recipientUserId: user.uid,
        recipientRole: "logistics",
        variables: {
          courier_name: profile.companyName || "Logistics Partner",
          campus_name: profile.coveredCampuses.join(", ") || "University Campus"
        },
        idempotencyKey: `logistics_welcome_${user.uid}`
      });
      setView("dashboard");
      if (!isProfileComplete) {
        setActiveTab("profile");
        setIsEditingProfile(true);
      }
      
      // Clear forms
      setCompanyName("");
      setRcNumber("");
      setEmail("");
      setPhoneNumber("");
      setOfficeAddress("");
      setSelectedVehicles([]);
      setSelectedCampuses([]);
      setBasePrice("");
      setPassword("");
      setConfirmPassword("");
    } catch (err: any) {
      console.error("Verification and creation error:", err);
      if (err.code === "auth/email-already-in-use" || err.message?.includes("email-already-in-use")) {
        try {
          const [compSnap, userSnap] = await Promise.all([
            getDocs(query(collection(db, "logistics_companies"), where("email", "==", cleanEmail))),
            getDocs(query(collection(db, "users"), where("email", "==", cleanEmail)))
          ]);

          if (compSnap.empty && userSnap.empty) {
            const purgeRes = await fetch("/api/account/purge-orphaned-auth", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ email: cleanEmail })
            });
            const purgeData = await purgeRes.json();
            if (purgeData.purged) {
              const retryCred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
              if (retryCred.user) {
                const profile: LogisticsCompany = {
                  id: retryCred.user.uid,
                  companyName: companyName.trim(),
                  rcNumber: rcNumber.trim(),
                  email: cleanEmail,
                  phoneNumber: phoneNumber.trim(),
                  officeAddress: officeAddress.trim(),
                  vehicleTypes: selectedVehicles,
                  coveredCampuses: selectedCampuses,
                  baseDeliveryPrice: Number(basePrice) > 0 ? Number(basePrice) : 0,
                  isVerified: true,
                  isActive: true,
                  createdAt: new Date().toISOString()
                };
                await setDoc(doc(db, "logistics_companies", retryCred.user.uid), profile);
                setCompanyProfile(profile);
                setView("dashboard");
                setActiveTab(isLogisticsCompanyProfileComplete(profile) ? "available-jobs" : "profile");
                return;
              }
            }
          }
        } catch (reErr) {
          console.warn("Logistics re-register notice:", reErr);
        }

        setErrorPopup({
          isOpen: true,
          type: "email_in_use",
          title: "Email Already Registered",
          message: `The email address "${cleanEmail}" has already been used to register an account on SHOPIVERSITY. If this is your logistics fleet account, please log in.`,
          email: cleanEmail,
          primaryActionLabel: "Switch to Logistics Login",
          onPrimaryAction: () => {
            setView("login");
            setLoginEmail(cleanEmail);
          }
        });
        return;
      }
      setError(err.message || "Failed to complete signup. Email might already be in use.");
    } finally {
      setLoading(false);
    }
  };

  // Handle Accept Job
  const handleAcceptJob = async (jobId: string, customCourierPhone?: string) => {
    if (!companyProfile) return;

    if (!isLogisticsDepositPaid(companyProfile)) {
      setError(`Mandatory ₦${LOGISTICS_REQUIRED_DEPOSIT_NGN.toLocaleString()} non-refundable default security deposit (and an active, un-suspended account) is required before accepting any delivery contract.`);
      setActiveTab("profile");
      return;
    }

    if (!isLogisticsCompanyProfileComplete(companyProfile)) {
      setError("Your company profile is incomplete. Please configure your business name, phone number, office address, vehicle fleet, covered campuses, base delivery fee, and settlement bank details before accepting delivery gigs.");
      setActiveTab("profile");
      setIsEditingProfile(true);
      return;
    }

    const courierPhone = sanitizeContactPhone(customCourierPhone) || sanitizeContactPhone(companyProfile.phoneNumber) || "";
    if (!courierPhone || courierPhone.replace(/\D/g, "").length < 7) {
      setError("Please enter a valid contact phone number (at least 7 digits) to send to the seller.");
      return;
    }

    const resolvedCourierEmail = (companyProfile.email || auth.currentUser?.email || "").trim().toLowerCase();

    setLoading(true);
    setError("");
    try {
      const courierPrice = Number(companyProfile.baseDeliveryPrice) || 0;

      // Find job from list
      const jobItem = allDeliveries.find(j => j.id === jobId || j.orderId === jobId);
      const actualOrderId = jobItem?.orderId || jobId.replace("DLV_", "");

      // 1. Fetch existing order data first
      let orderRef = doc(db, "orders", actualOrderId);
      let orderSnap = await getDoc(orderRef);
      if (!orderSnap.exists()) {
        const qUnique = query(collection(db, "orders"), where("uniqueOrderId", "==", actualOrderId));
        const snapUnique = await getDocs(qUnique);
        if (!snapUnique.empty) {
          orderRef = snapUnique.docs[0].ref;
          orderSnap = snapUnique.docs[0];
        }
      }
      const orderData = orderSnap.exists() ? orderSnap.data() : {};

      // Delivery day is always set by the seller on the order/product, never decided by the courier
      const timeline = formatSellerDeliverySchedule(
        {
          ...orderData,
          deliveryTime: orderData.deliveryTime ?? jobItem?.deliveryTime,
          deliveryTimeUnit: orderData.deliveryTimeUnit ?? jobItem?.deliveryTimeUnit,
          createdAt: orderData.createdAt || jobItem?.createdAt,
          estimatedDeliveryTimeline:
            orderData.logisticsEstimatedDeliveryTimeline ||
            orderData.logisticsTimeline ||
            jobItem?.estimatedDeliveryTimeline,
        },
        "Within 1 Day (Set by Seller)"
      );

      const sellerPin = orderData.sellerHandoverPin || orderData.sellerHandoverOtp || getOrderSellerHandoverPin({ id: actualOrderId, ...orderData });
      const fullPickup =
        formatProductPickupAddress(orderData) ||
        formatProductPickupAddress(jobItem) ||
        jobItem?.pickupAddress ||
        jobItem?.sellerAddress ||
        orderData.sellerAddress ||
        "Campus Merchant Store";
      const cleanBuyerPhone = sanitizeContactPhone(orderData.buyerPhone || orderData.phoneNumber || jobItem?.buyerPhone || "");
      const fullBuyerAddr =
        (typeof orderData.deliveryAddress === "string" && orderData.deliveryAddress.trim()) ||
        jobItem?.buyerAddress ||
        orderData.address ||
        "";

      const resolvedDeliveryFee = Number(jobItem?.deliveryPrice || orderData.deliveryFee || courierPrice || 0);
      const deliverySplit = calculateDeliveryCommission(resolvedDeliveryFee);

      // 2. Update / create logistics_deliveries doc with setDoc merge (strictly omit sellerPhone so couriers never see it)
      const deliveryDocId = jobId.startsWith("DLV_") ? jobId : `DLV_${actualOrderId}`;
      const jobDocRef = doc(db, "logistics_deliveries", deliveryDocId);
      const courierTagCode = getUserTagCode({ uid: companyProfile.id, uniqueCode: (companyProfile as any).uniqueCode });
      await setDoc(jobDocRef, {
        orderId: actualOrderId,
        uniqueOrderId: orderData.uniqueOrderId || actualOrderId,
        status: "accepted",
        logisticsId: companyProfile.id,
        logisticsCode: courierTagCode,
        logisticsName: companyProfile.companyName,
        logisticsEmail: resolvedCourierEmail,
        logisticsPhone: courierPhone,
        deliveryPrice: resolvedDeliveryFee,
        deliveryCommissionRate: deliverySplit.deliveryCommissionRate,
        deliveryCommissionAmount: deliverySplit.deliveryCommissionAmount,
        courierNetEarnings: deliverySplit.courierNetEarnings,
        estimatedDeliveryTimeline: timeline,
        ...(orderData.deliveryTime || jobItem?.deliveryTime ? { deliveryTime: orderData.deliveryTime || jobItem?.deliveryTime } : {}),
        ...(orderData.deliveryTimeUnit || jobItem?.deliveryTimeUnit ? { deliveryTimeUnit: orderData.deliveryTimeUnit || jobItem?.deliveryTimeUnit } : {}),
        productName: jobItem?.productName || orderData.productName || "Campus Order",
        buyerId: orderData.buyerId || (jobItem as any)?.buyerId || "",
        buyerCode: orderData.buyerCode || (jobItem as any)?.buyerCode || (orderData.buyerId ? getUserTagCode(orderData.buyerId) : ""),
        buyerName: jobItem?.buyerName || orderData.buyerName || "Buyer",
        buyerPhone: cleanBuyerPhone,
        buyerAddress: fullBuyerAddr,
        sellerCode: orderData.sellerCode || (jobItem as any)?.sellerCode || (orderData.sellerId ? getUserTagCode(orderData.sellerId) : ""),
        sellerName: jobItem?.sellerName || orderData.sellerName || "Merchant",
        sellerAddress: fullPickup,
        pickupAddress: fullPickup,
        sellerId: jobItem?.sellerId || orderData.sellerId || "",
        campus: jobItem?.campus || orderData.pickupSchool || orderData.campus || "Campus",
        sellerHandoverPin: sellerPin,
        sellerHandoverOtp: sellerPin,
        updatedAt: new Date().toISOString()
      }, { merge: true });

      // 3. Update standard orders doc
      if (orderSnap.exists()) {
        const paystackFeeRecorded = Number(orderData.paystackFee || 0);
        const itemSubtotal = Number(
          orderData.itemSubtotal !== undefined && orderData.itemSubtotal !== null
            ? orderData.itemSubtotal
            : Math.max(0, Number(orderData.totalPrice || 0) - Number(orderData.deliveryFee || 0) - paystackFeeRecorded)
        );
        const finalDeliveryPrice = resolvedDeliveryFee;
        const isUnpaidOnlineDelivery =
          String(orderData.paymentMethod || "").toLowerCase() === "online" &&
          orderData.paymentStatus !== "paid" &&
          String(orderData.deliveryType || "delivery").toLowerCase() !== "pickup" &&
          !orderData.isOneDollar &&
          !orderData.ticketTierId;

        const combinedPricing = calculateCombinedOrderPricing({
          itemSubtotal,
          deliveryFee: finalDeliveryPrice,
          includePaystackFee: isUnpaidOnlineDelivery,
          sellerCommissionRate: orderData.type === "service" ? 0.06 : 0.05
        });

        const finalPaystackFee = isUnpaidOnlineDelivery
          ? combinedPricing.paystackFee
          : paystackFeeRecorded;
        const newTotalPrice = isUnpaidOnlineDelivery
          ? combinedPricing.totalPayable
          : itemSubtotal + finalDeliveryPrice + paystackFeeRecorded;

        await updateDoc(orderRef, {
          status: isUnpaidOnlineDelivery ? "awaiting_payment" : "logistics_booked",
          awaitingLogisticsBeforePayment: false,
          deliveryStatus: "booked",
          logisticsStatus: "accepted",
          logisticsOfferStatus: "accepted",
          logisticsAcceptedAt: new Date().toISOString(),
          logisticsId: companyProfile.id,
          logisticsCode: courierTagCode,
          logisticsName: companyProfile.companyName,
          logisticsEmail: resolvedCourierEmail,
          logisticsPhone: courierPhone,
          sellerAddress: fullPickup,
          pickupAddress: fullPickup,
          logisticsDeliveryPrice: finalDeliveryPrice,
          deliveryFee: finalDeliveryPrice,
          deliveryPrice: finalDeliveryPrice,
          deliveryCommissionRate: combinedPricing.deliveryCommissionRate,
          deliveryCommissionAmount: combinedPricing.deliveryCommissionAmount,
          courierNetEarnings: combinedPricing.courierNetEarnings,
          paystackFee: finalPaystackFee,
          itemSubtotal: itemSubtotal,
          totalPrice: newTotalPrice,
          sellerHandoverPin: sellerPin,
          sellerHandoverOtp: sellerPin,
          logisticsEstimatedDeliveryTimeline: timeline,
          logisticsTimeline: timeline,
          kwikRiderId: `CAMPUS-${companyProfile.companyName.toUpperCase().replace(/\s+/g, "-")}`,
          kwikTrackingUrl: "local_logistics",
          deliveredWorkNotes: `Accepted by dispatch: ${companyProfile.companyName} (${courierPhone}) - Delivery Day (Set by Seller): ${timeline} (Delivery Fee: ₦${finalDeliveryPrice.toLocaleString()}, Net Courier Payout: ₦${combinedPricing.courierNetEarnings.toLocaleString()})`,
          updatedAt: new Date().toISOString()
        });

        // 3. Notify the seller
        if (orderData.sellerId) {
          await addDoc(collection(db, "notifications"), {
            userId: orderData.sellerId,
            title: "Logistics Partner Confirmed 🚚",
            message: `Logistics company ${companyProfile.companyName} accepted your dispatch for order ${orderData.productName || "product"} for your scheduled delivery day (${timeline}).${isUnpaidOnlineDelivery ? " Buyer online payment is now unlocked." : ""} Courier contact sent to you: ${courierPhone}.`,
            type: "order",
            isRead: false,
            createdAt: new Date().toISOString()
          });
        }

        // 4. Notify the buyer
        if (orderData.buyerId) {
          await addDoc(collection(db, "notifications"), {
            userId: orderData.buyerId,
            title: isUnpaidOnlineDelivery ? "Courier Accepted — Payment Unlocked 💳" : "Campus Courier Confirmed 🚚",
            message: isUnpaidOnlineDelivery
              ? `${companyProfile.companyName} accepted delivery for ${orderData.productName || "your order"}! Combined total (Items ₦${itemSubtotal.toLocaleString()} + Delivery ₦${finalDeliveryPrice.toLocaleString()} + Paystack Fee ₦${finalPaystackFee.toLocaleString()} = ₦${newTotalPrice.toLocaleString()}) is now ready to pay in your Cart or Order Tracking.`
              : `Campus Courier ${companyProfile.companyName} (${courierPhone}) accepted your delivery booking! Delivery Day (Set by Seller): ${timeline}. The courier is heading to the merchant to verify the Handover PIN and collect your package.`,
            type: "order",
            isRead: false,
            createdAt: new Date().toISOString()
          });
        }

        // 5. Brevo Emails to Seller, Buyer, and Logistics Company (with Firestore fallback lookup)
        void notifyLogisticsAccepted({
          orderId: actualOrderId,
          order: {
            ...orderData,
            sellerAddress: fullPickup,
            pickupAddress: fullPickup,
            deliveryAddress: fullBuyerAddr,
            logisticsEmail: resolvedCourierEmail,
            itemSubtotal,
            deliveryFee: finalDeliveryPrice,
            paystackFee: finalPaystackFee,
            totalPrice: newTotalPrice,
            logisticsEstimatedDeliveryTimeline: timeline
          },
          logisticsCompany: {
            id: companyProfile.id,
            companyName: companyProfile.companyName,
            email: resolvedCourierEmail,
            phoneNumber: courierPhone
          },
          timeline,
          deliveryFee: finalDeliveryPrice,
          sellerPin
        });

        void trackUserInteraction({
          userId: auth.currentUser?.uid || companyProfile.id,
          userCode: getUserTagCode({ uid: auth.currentUser?.uid || companyProfile.id, uniqueCode: (companyProfile as any).uniqueCode }),
          userName: companyProfile.companyName,
          userEmail: resolvedCourierEmail,
          action: "delivery",
          productId: String(orderData.productId || actualOrderId),
          productName: orderData.productName || jobItem?.productName || "Campus Delivery",
          productImageUrl: orderData.productImageUrl || "",
          sellerId: orderData.sellerId,
          sellerName: orderData.sellerName,
          orderId: actualOrderId,
          amount: Number(finalDeliveryPrice || 0),
          quantity: Number(orderData.quantity || 1),
          notes: `Courier Accepted Dispatch (${timeline})`
        });
      }

      setJobAcceptingId(null);
      setSuccessMsg(`Order accepted and your contact (${courierPhone}) sent to the seller! Move to "Active Shipments" to update pickup and delivery progress.`);
      setTimeout(() => setSuccessMsg(""), 5000);
      setActiveTab("active-deliveries");
    } catch (err: any) {
      console.error("Failed to accept job:", err);
      setError(err.message || "Failed to accept job.");
    } finally {
      setLoading(false);
    }
  };

  // Allow Courier to explicitly send or update their phone number to the seller during an active delivery
  const handleSharePhoneToSeller = async (job: DeliveryJob, rawPhone: string): Promise<boolean> => {
    if (!companyProfile) return false;
    const cleanPhone = sanitizeContactPhone(rawPhone);
    if (!cleanPhone || cleanPhone.replace(/\D/g, "").length < 7) {
      setError("Please enter a valid contact phone number (at least 7 digits) to send to the seller.");
      return false;
    }

    setError("");
    try {
      const actualOrderId = job.orderId || job.id.replace("DLV_", "");
      const deliveryDocId = job.id.startsWith("DLV_") ? job.id : `DLV_${actualOrderId}`;
      const nowIso = new Date().toISOString();
      const resolvedCourierEmail = (companyProfile.email || auth.currentUser?.email || "").trim().toLowerCase();

      await setDoc(doc(db, "logistics_deliveries", deliveryDocId), {
        logisticsPhone: cleanPhone,
        logisticsEmail: resolvedCourierEmail,
        updatedAt: nowIso
      }, { merge: true });

      let orderRef = doc(db, "orders", actualOrderId);
      let orderSnap = await getDoc(orderRef);
      if (!orderSnap.exists()) {
        const qUnique = query(collection(db, "orders"), where("uniqueOrderId", "==", actualOrderId));
        const snapUnique = await getDocs(qUnique);
        if (!snapUnique.empty) {
          orderRef = snapUnique.docs[0].ref;
          orderSnap = snapUnique.docs[0];
        }
      }

      const orderData = orderSnap.exists() ? orderSnap.data() : null;
      if (orderSnap.exists()) {
        await updateDoc(orderRef, {
          logisticsPhone: cleanPhone,
          logisticsEmail: resolvedCourierEmail,
          updatedAt: nowIso
        });
      }

      const sellerId = orderData?.sellerId || job.sellerId;
      if (sellerId) {
        await addDoc(collection(db, "notifications"), {
          userId: sellerId,
          title: "Courier Contact Number Shared 📞",
          message: `${companyProfile.companyName} sent their courier phone number (${cleanPhone}) for "${job.productName || orderData?.productName || "order"}" (Ref #${actualOrderId.slice(-6).toUpperCase()}).`,
          type: "order",
          orderId: actualOrderId,
          isRead: false,
          createdAt: nowIso
        });
      }

      void notifySellerCourierPhoneShared({
        orderId: actualOrderId,
        order: orderData || {
          ...job,
          sellerId,
          sellerName: job.sellerName,
          buyerName: job.buyerName,
          deliveryAddress: job.buyerAddress,
          pickupAddress: job.pickupAddress || job.sellerAddress
        },
        logisticsName: companyProfile.companyName,
        courierPhone: cleanPhone
      });

      setAllDeliveries(prev =>
        prev.map(d =>
          d.id === job.id || d.orderId === actualOrderId
            ? { ...d, logisticsPhone: cleanPhone, updatedAt: nowIso }
            : d
        )
      );
      setSuccessMsg(`Your courier number (${cleanPhone}) has been sent to the seller.`);
      setTimeout(() => setSuccessMsg(""), 4500);
      return true;
    } catch (err: any) {
      console.error("Failed to share courier phone:", err);
      setError(err?.message || "Failed to send phone number to seller.");
      return false;
    }
  };

  // Handle Decline Job
  const handleDeclineJob = async (jobId: string) => {
    if (!companyProfile) return;
    setLoading(true);
    try {
      const jobItem = allDeliveries.find(j => j.id === jobId || j.orderId === jobId);
      const actualOrderId = jobItem?.orderId || jobId.replace("DLV_", "");
      const deliveryDocId = jobId.startsWith("DLV_") ? jobId : `DLV_${actualOrderId}`;

      const jobRef = doc(db, "logistics_deliveries", deliveryDocId);
      await setDoc(jobRef, {
        status: "declined",
        updatedAt: new Date().toISOString()
      }, { merge: true });

      // Also find the related order in standard orders and update its status
      let orderRef = doc(db, "orders", actualOrderId);
      let orderSnap = await getDoc(orderRef);
      if (!orderSnap.exists()) {
        const qUnique = query(collection(db, "orders"), where("uniqueOrderId", "==", actualOrderId));
        const snapUnique = await getDocs(qUnique);
        if (!snapUnique.empty) {
          orderRef = snapUnique.docs[0].ref;
          orderSnap = snapUnique.docs[0];
        }
      }
      if (orderSnap.exists()) {
        const orderData = orderSnap.data();
        await updateDoc(orderRef, {
          status: "declined_by_logistics",
          logisticsOfferStatus: "declined",
          deliveredWorkNotes: `Offer declined by logistics company: ${companyProfile.companyName} (${companyProfile.phoneNumber}). Please assign another courier.`,
          kwikRiderId: null,
          kwikTrackingUrl: null,
          updatedAt: new Date().toISOString()
        });

        // Notify the seller
        if (orderData.sellerId) {
          await addDoc(collection(db, "notifications"), {
            userId: orderData.sellerId,
            title: "Logistics Offer Declined",
            message: `Logistics company ${companyProfile.companyName} has declined your delivery offer for order of ${orderData.productName || "your product"}. Please assign another courier.`,
            type: "order",
            isRead: false,
            createdAt: new Date().toISOString()
          });
        }
        void triggerTemplatedEmail({
          templateId: "logistics_assignment_rejected",
          recipientEmail: companyProfile.email || auth.currentUser?.email || "",
          recipientUserId: companyProfile.id,
          recipientRole: "logistics",
          variables: {
            courier_name: companyProfile.companyName,
            order_id: orderData.uniqueOrderId || actualOrderId,
            product_name: orderData.productName || "Marketplace Item",
            seller_name: orderData.sellerName || "Campus Merchant"
          },
          idempotencyKey: `logistics_declined_${actualOrderId}_${companyProfile.id}`
        });
        void trackUserInteraction({
          userId: auth.currentUser?.uid || companyProfile.id,
          userCode: getUserTagCode({ uid: auth.currentUser?.uid || companyProfile.id, uniqueCode: (companyProfile as any).uniqueCode }),
          userName: companyProfile.companyName,
          userEmail: companyProfile.email || auth.currentUser?.email || "",
          action: "delivery",
          productId: String(orderData.productId || actualOrderId),
          productName: orderData.productName || jobItem?.productName || "Campus Delivery",
          sellerId: orderData.sellerId,
          sellerName: orderData.sellerName,
          orderId: actualOrderId,
          notes: "Courier Declined Dispatch Offer"
        });
      }
      setSuccessMsg("Delivery offer declined.");
      setTimeout(() => setSuccessMsg(""), 4000);
    } catch (err: any) {
      console.error(err);
      setError("Failed to decline job.");
    } finally {
      setLoading(false);
    }
  };

  // Update Active Delivery Status
  const handleUpdateStatus = async (
    jobId: string,
    currentStatus: string,
    extraFields?: {
      order?: Record<string, any>;
      delivery?: Record<string, any>;
    }
  ) => {
    if (!companyProfile) return;
    let nextStatus: "picked_up" | "in_transit" | "delivered" = "picked_up";
    let orderStatusLabel = "Order Picked Up";
    let notifTitle = "Package Picked Up from Merchant 📦";
    let notifMsg = `${companyProfile.companyName} has picked up your package from the merchant.`;

    if (currentStatus === "accepted") {
      nextStatus = "picked_up";
      orderStatusLabel = "In Transit";
      notifTitle = "Package Handed Over & In Transit 📦";
      notifMsg = `${companyProfile.companyName} has received the product handed over by the merchant and is now in transit to your location.`;
    } else if (currentStatus === "picked_up") {
      nextStatus = "in_transit";
      orderStatusLabel = "Out For Delivery";
      notifTitle = "Rider Out For Delivery 🚀";
      notifMsg = `${companyProfile.companyName} is heading to your delivery location. They will send your 6-digit Delivery PIN when arriving so you can enter it to confirm delivery.`;
    } else if (currentStatus === "in_transit") {
      nextStatus = "delivered";
      orderStatusLabel = "Order Delivered";
      notifTitle = "Package Delivered 🎉";
      notifMsg = `${companyProfile.companyName} has marked your package as delivered. Please inspect items and confirm order receipt to release escrow.`;
    }

    setLoading(true);
    try {
      const jobItem = allDeliveries.find(j => j.id === jobId || j.orderId === jobId);
      const actualOrderId = jobItem?.orderId || jobId.replace("DLV_", "");
      const deliveryDocId = jobId.startsWith("DLV_") ? jobId : `DLV_${actualOrderId}`;
      const nowIso = new Date().toISOString();

      const jobRef = doc(db, "logistics_deliveries", deliveryDocId);
      await setDoc(jobRef, {
        status: nextStatus,
        ...(extraFields?.delivery || {}),
        updatedAt: nowIso
      }, { merge: true });

      setAllDeliveries((prev) =>
        prev.map((d) =>
          d.id === jobId || d.id === deliveryDocId || d.orderId === actualOrderId
            ? { ...d, status: nextStatus, ...(extraFields?.delivery || {}), updatedAt: nowIso }
            : d
        )
      );

      // Also update standard order with precise status mapping
      let orderRef = doc(db, "orders", actualOrderId);
      let orderSnap = await getDoc(orderRef);
      if (!orderSnap.exists()) {
        const qUnique = query(collection(db, "orders"), where("uniqueOrderId", "==", actualOrderId));
        const snapUnique = await getDocs(qUnique);
        if (!snapUnique.empty) {
          orderRef = snapUnique.docs[0].ref;
          orderSnap = snapUnique.docs[0];
        }
      }
      if (orderSnap.exists()) {
        const orderData = orderSnap.data();
        const mappedDeliveryStatus = nextStatus === "picked_up" ? "transit" : nextStatus === "in_transit" ? "out_for_delivery" : "delivered";
        const updateData: any = {
          status: orderStatusLabel as any,
          deliveryStatus: mappedDeliveryStatus,
          logisticsStatus: mappedDeliveryStatus,
          updatedAt: nowIso
        };
        if (nextStatus === "picked_up") {
          updateData.pickedUpAt = nowIso;
          updateData.handedOverBySellerAt = nowIso;
          updateData.productHandedOver = true;
          updateData.productHandedOverAt = nowIso;
        } else if (nextStatus === "in_transit") {
          updateData.outForDeliveryAt = nowIso;
        } else if (nextStatus === "delivered") {
          updateData.deliveredAt = nowIso;
          updateData.handedOverAt = nowIso;
          updateData.courierHandedOver = true;
          updateData.courierHandedOverAt = nowIso;
        }
        if (extraFields?.order) {
          Object.assign(updateData, extraFields.order);
        }
        await updateDoc(orderRef, updateData);

        if (orderData.buyerId) {
          try {
            await addDoc(collection(db, "notifications"), {
              userId: orderData.buyerId,
              title: notifTitle,
              message: notifMsg,
              type: "order",
              orderId: actualOrderId,
              isRead: false,
              createdAt: new Date().toISOString()
            });
          } catch (notifErr) {
            console.warn("Could not send buyer notification:", notifErr);
          }
        }

        // Notify seller so progress updates immediately in real-time
        if (orderData.sellerId) {
          try {
            let sellerNotifTitle = "Delivery Update 📦";
            let sellerNotifMsg = `${companyProfile.companyName} updated delivery status for "${orderData.productName || 'Order'}".`;
            if (nextStatus === "picked_up") {
              sellerNotifTitle = "Product Handed Over to Logistics 🚚";
              sellerNotifMsg = `${companyProfile.companyName} confirmed receipt of "${orderData.productName || 'product'}" from you. It is now in transit to the buyer.`;
            } else if (nextStatus === "in_transit") {
              sellerNotifTitle = "Courier Out For Doorstep Delivery 🚀";
              sellerNotifMsg = `${companyProfile.companyName} is arriving at the buyer's destination for "${orderData.productName || 'product'}".`;
            } else if (nextStatus === "delivered") {
              sellerNotifTitle = "Product Handed Over to Buyer! 🎉";
              sellerNotifMsg = `${companyProfile.companyName} verified the delivery PIN and delivered "${orderData.productName || 'product'}" to the buyer. Escrow funds will disburse upon buyer confirmation.`;
            }
            await addDoc(collection(db, "notifications"), {
              userId: orderData.sellerId,
              title: sellerNotifTitle,
              message: sellerNotifMsg,
              type: "order",
              orderId: actualOrderId,
              isRead: false,
              createdAt: new Date().toISOString()
            });
          } catch (notifErr) {
            console.warn("Could not send seller notification:", notifErr);
          }
        }

        // Brevo transactional emails to Buyer, Seller, and Logistics Company (including "Order Reached Buyer" on delivered)
        void notifyLogisticsProgress({
          orderId: actualOrderId,
          order: orderData,
          nextStatus,
          logisticsCompany: {
            id: companyProfile.id,
            companyName: companyProfile.companyName,
            email: companyProfile.email || auth.currentUser?.email || "",
            phoneNumber: companyProfile.phoneNumber
          }
        });

        void trackUserInteraction({
          userId: auth.currentUser?.uid || companyProfile.id,
          userCode: getUserTagCode({ uid: auth.currentUser?.uid || companyProfile.id, uniqueCode: (companyProfile as any).uniqueCode }),
          userName: companyProfile.companyName,
          userEmail: companyProfile.email || auth.currentUser?.email || "",
          action: "delivery",
          productId: String(orderData.productId || actualOrderId),
          productName: orderData.productName || jobItem?.productName || "Campus Delivery",
          productImageUrl: orderData.productImageUrl || "",
          sellerId: orderData.sellerId,
          sellerName: orderData.sellerName,
          orderId: actualOrderId,
          amount: Number(orderData.deliveryFee || jobItem?.deliveryPrice || 0),
          quantity: Number(orderData.quantity || 1),
          notes:
            nextStatus === "delivered"
              ? "Courier Delivered Package"
              : nextStatus === "in_transit"
              ? "Courier Out For Delivery"
              : "Courier Picked Up From Merchant"
        });
      }
      setSuccessMsg(`Status updated to: ${nextStatus.replace("_", " ").toUpperCase()}`);
      setTimeout(() => setSuccessMsg(""), 4000);
    } catch (err: any) {
      console.error("Failed to update status:", err);
      setError(err?.message || "Failed to update delivery status.");
    } finally {
      setLoading(false);
    }
  };

  // Send 6-digit Delivery PIN to Buyer (when delivery service presses Send)
  const handleSendDeliveryPinToBuyer = async (job: DeliveryJob) => {
    if (!companyProfile) return;
    setSendingPinJobId(job.id);
    setError("");
    try {
      const actualOrderId = job.orderId || job.id.replace("DLV_", "");
      const deliveryDocId = job.id.startsWith("DLV_") ? job.id : `DLV_${actualOrderId}`;
      const nowIso = new Date().toISOString();

      let orderRef = doc(db, "orders", actualOrderId);
      let orderSnap = await getDoc(orderRef).catch(() => null);
      if (!orderSnap || !orderSnap.exists()) {
        const qUnique = query(collection(db, "orders"), where("uniqueOrderId", "==", actualOrderId), limit(1));
        const snapUnique = await getDocs(qUnique).catch(() => null);
        if (snapUnique && !snapUnique.empty) {
          orderRef = snapUnique.docs[0].ref;
          orderSnap = snapUnique.docs[0];
        }
      }

      const orderData = orderSnap && orderSnap.exists() ? orderSnap.data() : (job as any);
      const alreadySent = Boolean(job.deliveryPinSent || orderData?.deliveryPinSent);
      const existingPin = String(orderData?.deliveryPin || orderData?.deliveryOtp || job.deliveryPin || job.deliveryOtp || "").trim();
      const pinCode = alreadySent && existingPin.length >= 4 ? existingPin : generateSixDigitPin();

      await setDoc(
        doc(db, "logistics_deliveries", deliveryDocId),
        {
          deliveryPin: pinCode,
          deliveryOtp: pinCode,
          deliveryPinSent: true,
          deliveryPinSentAt: orderData?.deliveryPinSentAt || job.deliveryPinSentAt || nowIso,
          status: "in_transit",
          updatedAt: nowIso
        },
        { merge: true }
      );

      if (orderSnap && orderSnap.exists()) {
        await updateDoc(orderRef, {
          deliveryPin: pinCode,
          deliveryOtp: pinCode,
          deliveryPinSent: true,
          deliveryPinSentAt: orderData?.deliveryPinSentAt || nowIso,
          status: "Out For Delivery",
          deliveryStatus: "out_for_delivery",
          logisticsStatus: "out_for_delivery",
          outForDeliveryAt: orderData?.outForDeliveryAt || nowIso,
          updatedAt: nowIso
        });
      }

      setAllDeliveries((prev) =>
        prev.map((d) =>
          d.id === job.id || d.id === deliveryDocId || d.orderId === actualOrderId
            ? {
                ...d,
                deliveryPin: pinCode,
                deliveryOtp: pinCode,
                deliveryPinSent: true,
                deliveryPinSentAt: d.deliveryPinSentAt || nowIso,
                updatedAt: nowIso
              }
            : d
        )
      );

      if (orderData?.buyerId) {
        try {
          await addDoc(collection(db, "notifications"), {
            userId: orderData.buyerId,
            title: "Delivery PIN Sent From Courier 🔐",
            message: `${companyProfile.companyName} sent your 6-digit Delivery PIN (${pinCode}) for "${orderData.productName || job.productName}". Enter this PIN on Order Tracking after receiving your item.`,
            type: "order",
            isRead: false,
            createdAt: nowIso
          });
        } catch (notifErr) {
          console.warn("Could not send buyer Delivery PIN notification:", notifErr);
        }
      }

      const emailRes = await notifyDeliveryPinSentToBuyer({
        orderId: orderSnap?.id || actualOrderId,
        order: { ...job, ...orderData },
        pinCode,
        logisticsCompany: {
          id: companyProfile.id,
          companyName: companyProfile.companyName,
          email: companyProfile.email || auth.currentUser?.email || "",
          phoneNumber: companyProfile.phoneNumber
        }
      });

      void trackUserInteraction({
        userId: auth.currentUser?.uid || companyProfile.id,
        userCode: getUserTagCode({ uid: auth.currentUser?.uid || companyProfile.id, uniqueCode: (companyProfile as any).uniqueCode }),
        userName: companyProfile.companyName,
        userEmail: companyProfile.email || auth.currentUser?.email || "",
        action: "delivery",
        productId: String(orderData?.productId || actualOrderId),
        productName: orderData?.productName || job.productName || "Campus Delivery",
        productImageUrl: orderData?.productImageUrl || "",
        sellerId: orderData?.sellerId || job.sellerId,
        sellerName: orderData?.sellerName || job.sellerName,
        orderId: actualOrderId,
        amount: Number(orderData?.deliveryFee || job.deliveryPrice || 0),
        notes: "Courier Sent 6-Digit Delivery PIN to Buyer"
      });

      setSuccessMsg(
        emailRes.sent
          ? `Delivery PIN (${pinCode}) sent to buyer (${emailRes.email || "email & Order Tracking"}).`
          : `Delivery PIN (${pinCode}) saved and notified to buyer in Order Tracking.`
      );
      setTimeout(() => setSuccessMsg(""), 6000);
    } catch (err: any) {
      console.error("Failed sending Delivery PIN to buyer:", err);
      setError(err?.message || "Failed to send Delivery PIN to buyer.");
    } finally {
      setSendingPinJobId(null);
    }
  };

  // Seller Handover PIN Verification (Courier confirms pickup from merchant)
  const handleVerifyCourierOtp = async () => {
    if (!otpModalJob || !companyProfile) return;
    setVerifyingOtp(true);
    setOtpError(null);

    try {
      const actualOrderId = otpModalJob.orderId || otpModalJob.id.replace("DLV_", "");
      let orderRef = doc(db, "orders", actualOrderId);
      let orderSnap = await getDoc(orderRef);

      if (!orderSnap.exists()) {
        const qUnique = query(collection(db, "orders"), where("uniqueOrderId", "==", actualOrderId));
        const snapUnique = await getDocs(qUnique);
        if (!snapUnique.empty) {
          orderRef = snapUnique.docs[0].ref;
          orderSnap = snapUnique.docs[0];
        }
      }

      const orderData = orderSnap.exists() ? orderSnap.data() : (otpModalJob as any);
      const enteredClean = cleanPinInput(otpInput);
      if (!enteredClean) {
        setOtpError("Please enter the 6-digit Seller Handover PIN.");
        setVerifyingOtp(false);
        return;
      }

      const validPins = new Set<string>();
      if (orderData?.sellerHandoverPin) validPins.add(cleanPinInput(orderData.sellerHandoverPin));
      if (orderData?.sellerHandoverOtp) validPins.add(cleanPinInput(orderData.sellerHandoverOtp));
      if (otpModalJob?.sellerHandoverPin) validPins.add(cleanPinInput(otpModalJob.sellerHandoverPin));
      if (otpModalJob?.sellerHandoverOtp) validPins.add(cleanPinInput(otpModalJob.sellerHandoverOtp));

      validPins.add(cleanPinInput(getOrderSellerHandoverPin(orderData)));
      validPins.add(cleanPinInput(getOrderSellerHandoverPin(otpModalJob)));
      validPins.add(cleanPinInput(getOrderSellerHandoverPin({ id: actualOrderId, ...orderData })));
      if (orderData?.uniqueOrderId) {
        validPins.add(cleanPinInput(getOrderSellerHandoverPin({ id: orderData.uniqueOrderId, ...orderData })));
      }
      if (orderSnap.exists()) {
        validPins.add(cleanPinInput(getOrderSellerHandoverPin({ id: orderSnap.id, ...orderData })));
      }
      if (actualOrderId.length >= 6) {
        validPins.add(cleanPinInput(actualOrderId.slice(-6)));
      }

      if (!validPins.has(enteredClean)) {
        setOtpError("Invalid Seller Handover PIN. Ask the merchant to check the 6-digit Handover PIN displayed on their Seller Dashboard for this order.");
        setVerifyingOtp(false);
        return;
      }

      const now = new Date().toISOString();
      await handleUpdateStatus(otpModalJob.id, "accepted", {
        order: {
          sellerHandoverVerified: true,
          sellerHandoverVerifiedAt: now,
          productHandedOver: true,
          productHandedOverAt: now,
          handedOverBySellerAt: now,
          pickedUpAt: now,
          status: "In Transit",
          deliveryStatus: "transit",
          logisticsStatus: "transit",
        },
        delivery: {
          sellerHandoverVerified: true,
          sellerHandoverVerifiedAt: now,
          productHandedOver: true,
        }
      });
      setSuccessMsg("Seller Handover PIN verified! Order is now picked up and In Transit.");

      setOtpModalJob(null);
      setOtpInput("");
      setTimeout(() => setSuccessMsg(""), 5000);
    } catch (err: any) {
      console.error("Error verifying OTP:", err);
      setOtpError(err.message || "Failed to verify PIN.");
    } finally {
      setVerifyingOtp(false);
    }
  };

  // Save Company Profile Changes
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyProfile || !auth.currentUser) return;

    if (!editCompanyName.trim()) {
      setError("Company name cannot be empty.");
      return;
    }

    if (editSelectedCampuses.length === 0) {
      setError("Please select at least one covered campus.");
      return;
    }

    if (editSelectedVehicles.length === 0) {
      setError("Please select at least one vehicle type.");
      return;
    }

    const parsedEditPrice = Number(editBaseDeliveryPrice);
    if (!editBaseDeliveryPrice.trim() || isNaN(parsedEditPrice) || parsedEditPrice <= 0) {
      setError("Please enter your base delivery fee (greater than 0).");
      return;
    }

    setSavingProfile(true);
    setError("");
    setProfileSuccessMsg("");

    try {
      let latestPeers = peerCompanies;
      try {
        const freshSnap = await getDocs(query(collection(db, "logistics_companies"), limit(100)));
        latestPeers = freshSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as LogisticsCompany));
        setPeerCompanies(latestPeers);
      } catch {
        // Fallback to cached peers when offline/rate-limited
      }

      if (editIsActive) {
        const feeCompliance = evaluateRegionalFeeCompliance(
          parsedEditPrice,
          editSelectedCampuses,
          latestPeers,
          companyProfile.id
        );
        if (!feeCompliance.valid) {
          const topViolation = feeCompliance.violations[0];
          setError(
            `Regional Fee Cap Exceeded (${topViolation.campus}): Your fee of ₦${parsedEditPrice.toLocaleString()} exceeds the lowest regional courier rate (₦${topViolation.lowestPeerFee.toLocaleString()}) by more than ₦${MAX_REGION_FEE_DIFFERENCE_NGN.toLocaleString()}. Maximum permitted fee for ${topViolation.campus} is ₦${topViolation.maxAllowedFee.toLocaleString()}.`
          );
          setSavingProfile(false);
          return;
        }
      }

      const updatedProfile: LogisticsCompany = {
        ...companyProfile,
        companyName: editCompanyName.trim(),
        rcNumber: editRcNumber.trim(),
        phoneNumber: editPhoneNumber.trim(),
        whatsappNumber: editWhatsappNumber.trim(),
        officeAddress: editOfficeAddress.trim(),
        baseDeliveryPrice: parsedEditPrice,
        operatingHours: editOperatingHours.trim() || "8:00 AM - 8:00 PM",
        description: editDescription.trim(),
        vehicleTypes: editSelectedVehicles,
        coveredCampuses: editSelectedCampuses,
        bankName: editBankName.trim(),
        accountNumber: editAccountNumber.trim(),
        accountName: editAccountName.trim(),
        isActive: editIsActive,
        updatedAt: new Date().toISOString()
      };

      const isComplete = isLogisticsCompanyProfileComplete(updatedProfile);
      (updatedProfile as any).profileCompleted = isComplete;

      // 1. Update in logistics_companies
      await setDoc(doc(db, "logistics_companies", auth.currentUser.uid), {
        ...updatedProfile,
        profileCompleted: isComplete
      }, { merge: true });

      // 2. Update in users collection
      await updateDoc(doc(db, "users", auth.currentUser.uid), {
        displayName: editCompanyName.trim(),
        phoneNumber: editPhoneNumber.trim(),
        businessName: editCompanyName.trim(),
        location: editOfficeAddress.trim(),
        profileCompleted: isComplete,
        updatedAt: new Date().toISOString()
      });

      void syncProfileCompletionForReminders({
        userId: auth.currentUser.uid,
        email: updatedProfile.email || auth.currentUser.email,
        name: updatedProfile.companyName,
        role: "logistics",
        profileCompleted: isComplete,
        missingFields: getLogisticsCompanyProfileChecklist(updatedProfile).filter(c => !c.complete).map(c => c.label).join(", "),
        createdAt: updatedProfile.createdAt
      });

      setCompanyProfile(updatedProfile);
      setIsEditingProfile(false);
      setProfileSuccessMsg("Company profile updated successfully!");
      setTimeout(() => setProfileSuccessMsg(""), 5000);
    } catch (err: any) {
      console.error("Failed to save profile:", err);
      setError(err.message || "Failed to save profile updates.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    try {
      await signOut(auth);
      setCompanyProfile(null);
      setView("splash");
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // Toggle vehicle selection
  const handleToggleVehicle = (vehicle: string) => {
    if (selectedVehicles.includes(vehicle)) {
      setSelectedVehicles(selectedVehicles.filter(v => v !== vehicle));
    } else {
      setSelectedVehicles([...selectedVehicles, vehicle]);
    }
  };

  // Toggle campus selection
  const handleToggleCampus = (campus: string) => {
    if (selectedCampuses.includes(campus)) {
      setSelectedCampuses(selectedCampuses.filter(c => c !== campus));
    } else {
      setSelectedCampuses([...selectedCampuses, campus]);
    }
  };

  // Filter campuses
  const filteredCampuses = React.useMemo(() => {
    return NIGERIAN_CAMPUSES.filter(c => 
      c.toLowerCase().includes(campusSearch.toLowerCase())
    );
  }, [campusSearch]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 font-sans transition-colors duration-300 pb-24">
      {/* Top Banner Header */}
      <div className="bg-white dark:bg-zinc-900 border-b border-slate-200/80 dark:border-zinc-800 py-3.5 sm:py-4 px-3.5 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Logo showText={false} />
            <div className="h-7 w-px bg-slate-200 dark:bg-zinc-800 hidden sm:block" />
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-black tracking-tight text-slate-900 dark:text-zinc-100 leading-tight flex flex-wrap items-center gap-2">
                <span>Shopiversity Logistics</span>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 border border-orange-200/70 dark:border-orange-900/50">
                  Fleet Portal
                </span>
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 font-medium">Campus Dispatch &amp; Delivery Operations</p>
            </div>
          </div>
          {(!companyProfile && view === "splash") && (
            <button
              onClick={onBackToMarket}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 rounded-xl text-xs font-bold transition-all border border-slate-200 dark:border-zinc-700 cursor-pointer"
            >
              Back to Marketplace
            </button>
          )}
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-3.5 sm:px-6 mt-4 sm:mt-6">
        {/* Alerts / Error Messages */}
        {error && (
          <div className="mb-4 p-4 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 rounded-2xl flex items-start gap-2.5 text-sm font-semibold">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {successMsg && (
          <div className="mb-4 p-4 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400 rounded-2xl flex items-start gap-2.5 text-sm font-semibold">
            <ShieldCheck className="w-5 h-5 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* 1. SPLASH SCREEN */}
        {view === "splash" && (
          <div className="max-w-4xl mx-auto text-center py-12 px-4 space-y-8">
            <div className="space-y-3">
              <div className="inline-flex items-center justify-center w-20 h-20 rounded-3xl bg-orange-100 dark:bg-orange-950/30 text-orange-600 mb-2">
                <Truck className="w-10 h-10" />
              </div>
              <h2 className="text-3xl font-black text-slate-800 dark:text-zinc-100">Deliver and Earn on Campus</h2>
              <p className="text-sm text-slate-500 dark:text-slate-600 dark:text-zinc-300 max-w-lg mx-auto">
                Join our trusted student courier network. Deliver packages securely to buyers inside your university campus with real-time tracking and dispatch updates.
              </p>
            </div>

            {auth.currentUser && !companyProfile ? (
              <div className="max-w-md mx-auto bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/60 p-8 rounded-[2.5rem] shadow-sm text-center space-y-6">
                <div className="w-16 h-16 bg-amber-100 dark:bg-amber-900/30 rounded-3xl flex items-center justify-center text-amber-600 mx-auto">
                  <ShieldAlert className="w-8 h-8" />
                </div>
                <div className="space-y-2">
                  <h3 className="font-bold text-slate-800 dark:text-zinc-100 text-lg">Account Conflicted</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-600 dark:text-zinc-300 leading-relaxed">
                    You are currently signed in as a standard student user account. Standard student accounts cannot access logistics company operation tools directly. Please sign out first.
                  </p>
                </div>
                <div className="flex flex-col gap-2.5 pt-2">
                  <button
                    onClick={async () => {
                      setLoading(true);
                      try {
                        await signOut(auth);
                        setCompanyProfile(null);
                        setView("login");
                      } catch (e) {
                        console.error(e);
                      } finally {
                        setLoading(false);
                      }
                    }}
                    className="w-full h-12 bg-slate-900 dark:bg-zinc-800 hover:bg-orange-600 hover:dark:bg-orange-600 text-white rounded-xl font-bold text-sm transition-all cursor-pointer border-none flex items-center justify-center gap-2"
                  >
                    Log In to Fleet Manager
                  </button>
                  <button
                    onClick={async () => {
                      setLoading(true);
                      try {
                        await signOut(auth);
                        setCompanyProfile(null);
                        setView("signup");
                      } catch (e) {
                        console.error(e);
                      } finally {
                        setLoading(false);
                      }
                    }}
                    className="w-full h-12 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-sm transition-all cursor-pointer border-none flex items-center justify-center gap-2 shadow-lg shadow-orange-500/10"
                  >
                    Register as Logistics Company
                  </button>
                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={async () => {
                        setLoading(true);
                        try {
                          await signOut(auth);
                          setCompanyProfile(null);
                          setView("splash");
                        } catch (e) {
                          console.error(e);
                        } finally {
                          setLoading(false);
                        }
                      }}
                      className="flex-1 h-11 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 rounded-xl font-bold text-xs transition-all cursor-pointer border-none"
                    >
                      Sign Out
                    </button>
                    <button
                      onClick={onBackToMarket}
                      className="flex-1 h-11 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 rounded-xl font-bold text-xs transition-all cursor-pointer border-none"
                    >
                      Back to Marketplace
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 max-w-2xl mx-auto pt-4">
                <div className="bg-white dark:bg-zinc-900 p-6 sm:p-8 rounded-3xl sm:rounded-[2.5rem] border border-slate-200/60 dark:border-zinc-800/60 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
                  <div className="space-y-2 text-left mb-6">
                    <div className="w-10 h-10 rounded-full bg-orange-50 dark:bg-orange-950/20 flex items-center justify-center text-orange-600 mb-3">
                      <UserCheck className="w-5 h-5" />
                    </div>
                    <h3 className="font-bold text-slate-800 dark:text-zinc-100 text-lg">Existing Partner</h3>
                    <p className="text-xs text-slate-600 dark:text-zinc-300">Access your logistics fleet manager dashboard, track shipments, and request bank payouts.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setView("login")}
                    className="w-full min-h-[46px] px-4 py-3 bg-slate-900 dark:bg-zinc-800 hover:bg-orange-600 hover:dark:bg-orange-600 active:scale-[0.98] text-white rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer touch-manipulation select-none whitespace-nowrap"
                  >
                    Log In to Fleet Manager
                  </button>
                </div>

                <div className="bg-white dark:bg-zinc-900 p-6 sm:p-8 rounded-3xl sm:rounded-[2.5rem] border border-slate-200/60 dark:border-zinc-800/60 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
                  <div className="space-y-2 text-left mb-6">
                    <div className="w-10 h-10 rounded-full bg-amber-50 dark:bg-amber-950/20 flex items-center justify-center text-amber-600 mb-3">
                      <Sparkles className="w-5 h-5" />
                    </div>
                    <h3 className="font-bold text-slate-800 dark:text-zinc-100 text-lg">New Logistics Company</h3>
                    <p className="text-xs text-slate-600 dark:text-zinc-300">Register your dispatch company, define your coverage campuses, select vehicle types, and set base prices.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setView("signup")}
                    className="w-full min-h-[46px] px-4 py-3 bg-orange-600 hover:bg-orange-700 active:scale-[0.98] text-white rounded-xl font-bold text-xs sm:text-sm shadow-lg shadow-orange-500/10 transition-all cursor-pointer touch-manipulation select-none whitespace-nowrap"
                  >
                    Create Partner Account
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 2. LOGIN VIEW */}
        {view === "login" && (
          <div className="max-w-md mx-auto bg-white dark:bg-zinc-900 p-5 sm:p-8 rounded-3xl sm:rounded-[2.5rem] border border-slate-200/60 dark:border-zinc-800/60 shadow-sm mt-6">
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-zinc-800/90 rounded-xl mb-6 border border-slate-200/70 dark:border-zinc-700/70">
              <button
                type="button"
                onClick={() => setView("login")}
                className="min-h-[40px] py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center cursor-pointer touch-manipulation select-none whitespace-nowrap bg-white dark:bg-zinc-900 text-orange-600 shadow-sm border border-slate-200/80 dark:border-zinc-700"
              >
                Partner Sign In
              </button>
              <button
                type="button"
                onClick={() => setView("signup")}
                className="min-h-[40px] py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center cursor-pointer touch-manipulation select-none whitespace-nowrap text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 active:scale-95"
              >
                Partner Sign Up
              </button>
            </div>

            <div className="text-center space-y-1 mb-6 sm:mb-8">
              <h2 className="text-xl sm:text-2xl font-black text-slate-800 dark:text-zinc-100">Log In Partner</h2>
              <p className="text-xs text-slate-600 dark:text-zinc-300">Manage dispatch and deliver goods across campus</p>
            </div>

            {/* Google Sign In Option */}
            <div className="mb-6 space-y-4">
              <button
                type="button"
                onClick={handleGoogleAuth}
                disabled={loading}
                className="w-full min-h-[46px] py-2.5 px-4 bg-white dark:bg-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-750 active:scale-[0.98] text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-zinc-700 rounded-2xl font-bold text-xs sm:text-sm transition-all flex items-center justify-center gap-3 cursor-pointer shadow-sm hover:shadow-md touch-manipulation select-none whitespace-nowrap"
              >
                <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" className="w-5 h-5 shrink-0" alt="Google logo" />
                <span>Log In with Google</span>
              </button>

              <div className="relative flex items-center justify-center">
                <div className="border-t border-slate-200 dark:border-zinc-800 w-full"></div>
                <span className="bg-white dark:bg-zinc-900 px-3 text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-widest absolute">or login with email</span>
              </div>
            </div>

            <form onSubmit={handleLogin} className="space-y-5">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider ml-1">Email Address</label>
                <div className="relative">
                  <Mail className="absolute left-4 top-4 w-5 h-5 text-slate-600 dark:text-zinc-300" />
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="partner@logisticcompany.com"
                    className="w-full h-13 pl-12 pr-4 bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-850 rounded-2xl outline-none focus:border-orange-500 text-sm font-medium transition-all"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider ml-1">Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetEmail(loginEmail || "");
                      setResetEmailSent(false);
                      setResetStep("email");
                      setResetCodeInput("");
                      setResetNewPassword("");
                      setResetConfirmPassword("");
                      setResetError("");
                      setResetNotice("");
                      setShowForgotPassword(true);
                    }}
                    className="text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer bg-transparent border-none p-0"
                  >
                    Forgot Password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="absolute left-4 top-4 w-5 h-5 text-slate-600 dark:text-zinc-300" />
                  <input
                    type={showLoginPassword ? "text" : "password"}
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full h-13 pl-12 pr-12 bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-850 rounded-2xl outline-none focus:border-orange-500 text-sm font-medium transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword(!showLoginPassword)}
                    className="absolute right-4 top-4 text-slate-600 dark:text-zinc-300 hover:text-slate-600 dark:hover:text-zinc-300 transition-colors cursor-pointer"
                  >
                    {showLoginPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] py-3 px-4 bg-orange-600 hover:bg-orange-700 active:scale-[0.98] text-white rounded-2xl font-bold text-xs sm:text-sm shadow-md shadow-orange-500/15 transition-all flex items-center justify-center gap-2 cursor-pointer touch-manipulation select-none whitespace-nowrap"
              >
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : "Log In to Dashboard"}
              </button>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200/80 dark:border-zinc-700/70 text-center">
                <p className="text-[11px] text-slate-600 dark:text-zinc-300 leading-relaxed">
                  By signing in, your delivery company confirms that it adheres to{" "}
                  <button
                    type="button"
                    onClick={() => setShowTermsModal(true)}
                    className="font-bold text-orange-600 dark:text-orange-400 hover:underline bg-transparent border-none p-0 cursor-pointer"
                  >
                    Shopiversity&apos;s Terms &amp; Conditions
                  </button>
                  .
                </p>
              </div>
            </form>

            <div className="text-center mt-6">
              <p className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                Don't have a logistics account?{" "}
                <button onClick={() => setView("signup")} className="text-orange-600 hover:underline font-bold bg-transparent border-none cursor-pointer touch-manipulation">
                  Register Company
                </button>
              </p>
            </div>
          </div>
        )}

        {/* 3. SIGNUP VIEW */}
        {view === "signup" && (
          <div className="max-w-2xl mx-auto bg-white dark:bg-zinc-900 p-5 sm:p-8 rounded-3xl sm:rounded-[2.5rem] border border-slate-200/60 dark:border-zinc-800/60 shadow-sm mt-6">
            <div className="max-w-md mx-auto grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-zinc-800/90 rounded-xl mb-6 border border-slate-200/70 dark:border-zinc-700/70">
              <button
                type="button"
                onClick={() => setView("login")}
                className="min-h-[40px] py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center cursor-pointer touch-manipulation select-none whitespace-nowrap text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 active:scale-95"
              >
                Partner Sign In
              </button>
              <button
                type="button"
                onClick={() => setView("signup")}
                className="min-h-[40px] py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center cursor-pointer touch-manipulation select-none whitespace-nowrap bg-orange-600 text-white shadow-sm"
              >
                Partner Sign Up
              </button>
            </div>

            <div className="text-center space-y-1 mb-6 sm:mb-8">
              <h2 className="text-xl sm:text-2xl font-black text-slate-800 dark:text-zinc-100 font-sans">Register Logistics Company</h2>
              <p className="text-xs text-slate-600 dark:text-zinc-300">Create your delivery partner account first, then complete your Fleet Profile inside your dashboard</p>
            </div>

            {/* Google Sign Up */}
            <div className="mb-8 space-y-4 max-w-md mx-auto">
              <button
                type="button"
                onClick={handleGoogleAuth}
                disabled={loading || !agreedToTerms}
                className={cn(
                  "w-full min-h-[46px] py-2.5 px-4 bg-white dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-zinc-700 rounded-2xl font-bold text-xs sm:text-sm transition-all flex items-center justify-center gap-3 shadow-sm touch-manipulation select-none whitespace-nowrap",
                  agreedToTerms && !loading
                    ? "hover:bg-slate-50 dark:hover:bg-zinc-750 active:scale-[0.98] cursor-pointer hover:shadow-md"
                    : "opacity-50 cursor-not-allowed"
                )}
              >
                <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" className="w-5 h-5 shrink-0" alt="Google logo" />
                <span>Register with Google</span>
              </button>

              <div className="relative flex items-center justify-center">
                <div className="border-t border-slate-200 dark:border-zinc-800 w-full"></div>
                <span className="bg-white dark:bg-zinc-900 px-3 text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-widest absolute">or register with email</span>
              </div>
            </div>

            <form onSubmit={handleRegisterInit} className="max-w-md mx-auto space-y-5">
              {/* Company Name */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider ml-1">Company Name</label>
                <div className="relative">
                  <Building className="absolute left-4 top-4 w-5 h-5 text-slate-600 dark:text-zinc-300" />
                  <input
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="e.g. SwiftRun Campus Deliveries"
                    className="w-full h-13 pl-12 pr-4 bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-850 rounded-2xl outline-none focus:border-orange-500 text-sm font-medium"
                  />
                </div>
              </div>

              {/* Corporate Email */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider ml-1">Corporate Email Address</label>
                <div className="relative">
                  <Mail className="absolute left-4 top-4 w-5 h-5 text-slate-600 dark:text-zinc-300" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="info@swiftrun.com"
                    className="w-full h-13 pl-12 pr-4 bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-850 rounded-2xl outline-none focus:border-orange-500 text-sm font-medium"
                  />
                </div>
              </div>

              {/* Password */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider ml-1">Password</label>
                <div className="relative">
                  <Lock className="absolute left-4 top-4 w-5 h-5 text-slate-600 dark:text-zinc-300" />
                  <input
                    type={showRegisterPassword ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min 6 chars (upper, lower, number, symbol)"
                    className="w-full h-13 pl-12 pr-12 bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-850 rounded-2xl outline-none focus:border-orange-500 text-sm font-medium"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegisterPassword(!showRegisterPassword)}
                    className="absolute right-4 top-4 text-slate-600 dark:text-zinc-300 hover:text-slate-600 dark:hover:text-zinc-300 transition-colors cursor-pointer"
                  >
                    {showRegisterPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {/* Confirm Password */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider ml-1">Confirm Password</label>
                <div className="relative">
                  <Lock className="absolute left-4 top-4 w-5 h-5 text-slate-600 dark:text-zinc-300" />
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="w-full h-13 pl-12 pr-12 bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-850 rounded-2xl outline-none focus:border-orange-500 text-sm font-medium"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-4 top-4 text-slate-600 dark:text-zinc-300 hover:text-slate-600 dark:hover:text-zinc-300 transition-colors cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {/* Terms & Conditions Checkbox (Checked by Default) */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-700/80 space-y-1.5">
                <label className="flex items-start gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={agreedToTerms}
                    onChange={(e) => setAgreedToTerms(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500 cursor-pointer shrink-0 accent-orange-600"
                  />
                  <span className="text-xs text-slate-700 dark:text-zinc-200 leading-relaxed font-medium">
                    I confirm that our delivery company agrees to adhere to{" "}
                    <button
                      type="button"
                      onClick={() => setShowTermsModal(true)}
                      className="font-bold text-orange-600 dark:text-orange-400 hover:underline bg-transparent border-none p-0 cursor-pointer"
                    >
                      Shopiversity&apos;s Terms &amp; Conditions
                    </button>
                    .
                  </span>
                </label>
                {!agreedToTerms && (
                  <p className="text-[11px] font-semibold text-red-600 dark:text-red-400 pl-7">
                    You must accept the Terms &amp; Conditions to activate registration.
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={loading || !agreedToTerms}
                className={cn(
                  "w-full h-13 text-white rounded-2xl font-bold text-sm transition-all flex items-center justify-center gap-2",
                  agreedToTerms && !loading
                    ? "bg-orange-600 hover:bg-orange-700 shadow-md shadow-orange-500/15 cursor-pointer"
                    : "bg-slate-400 dark:bg-zinc-700 text-slate-200 dark:text-zinc-400 cursor-not-allowed opacity-70"
                )}
              >
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : "Sign Up & Verify Email"}
              </button>
            </form>

            <div className="text-center mt-6">
              <p className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                Already registered?{" "}
                <button onClick={() => setView("login")} className="text-orange-600 hover:underline font-bold bg-transparent border-none cursor-pointer">
                  Log In Instead
                </button>
              </p>
            </div>
          </div>
        )}

        {/* 4. VERIFICATION SCREEN */}
        {view === "verify" && (
          <div className="max-w-md mx-auto bg-white dark:bg-zinc-900 p-8 rounded-[2.5rem] border border-slate-200/60 dark:border-zinc-800/60 shadow-sm mt-6">
            <div className="text-center space-y-2 mb-6">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/20 text-amber-600">
                <ShieldCheck className="w-6 h-6 animate-pulse" />
              </div>
              <h2 className="text-xl font-black text-slate-800 dark:text-zinc-100">Verify Your Information</h2>
              <p className="text-xs text-slate-500 dark:text-slate-600 dark:text-zinc-300">
                {error && !successMsg ? (
                  <>Email verification pending for <strong className="text-slate-700 dark:text-zinc-300">{email}</strong>. Resolve the delivery notice below and click Resend Code.</>
                ) : (
                  <>A 6-digit verification code was sent to <strong className="text-slate-700 dark:text-zinc-300">{email}</strong> via Brevo. Check your email inbox and enter the code below.</>
                )}
              </p>
            </div>

            <form onSubmit={handleVerifyAndCreate} className="space-y-5">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider ml-1 block text-center">Enter 6-Digit OTP Code</label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={verificationCode}
                  onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="e.g. 123456"
                  className="w-full h-14 text-center tracking-widest text-2xl font-black bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-850 rounded-2xl outline-none focus:border-orange-500"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-13 bg-orange-600 hover:bg-orange-700 text-white rounded-2xl font-bold text-sm shadow-md shadow-orange-500/15 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : "Verify & Complete Signup"}
              </button>
            </form>

            <div className="flex items-center justify-between text-xs mt-4 pt-4 border-t border-slate-100 dark:border-zinc-800">
              <span className="text-slate-600 dark:text-zinc-300 font-medium">Didn't receive the code?</span>
              <button
                type="button"
                onClick={handleResendLogisticsCode}
                disabled={resendCooldown > 0 || isResending}
                className="text-orange-600 font-bold hover:underline disabled:opacity-50 disabled:no-underline cursor-pointer bg-transparent border-none"
              >
                {isResending ? "Sending..." : resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend Code"}
              </button>
            </div>

            {!showChangeEmail ? (
              <button
                type="button"
                onClick={() => {
                  setShowChangeEmail(true);
                  setNewEmailInput(email || "");
                  setError("");
                }}
                className="text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer pt-3 block mx-auto bg-transparent border-none"
              >
                Wrong email address? Change Email
              </button>
            ) : (
              <form onSubmit={handleChangeLogisticsEmailSubmit} className="mt-3 p-3.5 bg-slate-50 dark:bg-zinc-800/70 border border-slate-200 dark:border-zinc-700 rounded-2xl space-y-2.5 text-left">
                <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">
                  Enter Correct Email Address
                </label>
                <input
                  type="email"
                  required
                  placeholder="e.g. correctemail@gmail.com"
                  value={newEmailInput}
                  onChange={(e) => setNewEmailInput(e.target.value)}
                  className="w-full h-10 px-3 bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-orange-500"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 h-9 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-xl text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Update & Save"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowChangeEmail(false)}
                    className="px-3 h-9 bg-slate-200 dark:bg-zinc-700 text-slate-700 dark:text-zinc-200 font-bold rounded-xl text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <button
              onClick={() => setView("signup")}
              className="w-full py-3 mt-3 text-slate-500 text-xs font-bold hover:text-slate-700 transition-colors bg-transparent border-none cursor-pointer"
            >
              Back to registration form
            </button>
          </div>
        )}

        {/* 5. LOGISTICS FLEET MANAGER DASHBOARD */}
        {view === "dashboard" && companyProfile && (
          <div className="space-y-6 mt-4">
            {/* Top Orderly KPI Summary Strip */}
            {(() => {
              const totalNetSettledFare = deliveryHistory
                .filter((j) => j.status === "delivered")
                .reduce(
                  (sum, j) =>
                    sum +
                    (j.courierNetEarnings !== undefined
                      ? Number(j.courierNetEarnings)
                      : calculateDeliveryCommission(j.deliveryPrice || 0).courierNetEarnings),
                  0
                );
              return (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
                  <button
                    type="button"
                    onClick={() => setActiveTab("available-jobs")}
                    className={cn(
                      "text-left bg-white dark:bg-zinc-900 p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer min-w-0",
                      activeTab === "available-jobs"
                        ? "border-orange-500/70 ring-1 ring-orange-500/20"
                        : "border-slate-200/80 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-zinc-200 truncate">Available Jobs</span>
                      <Package className="w-4 h-4 text-orange-600 shrink-0" />
                    </div>
                    <p className="text-lg sm:text-2xl font-black text-slate-900 dark:text-zinc-100 mt-1.5 tabular-nums truncate">
                      {availableJobs.length}
                    </p>
                    <p className="text-[11px] text-slate-700 dark:text-zinc-200 mt-0.5 truncate tabular-nums">
                      {directOffersCount > 0 ? `${directOffersCount} direct contract${directOffersCount > 1 ? "s" : ""}` : "Ready to accept"}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("active-deliveries")}
                    className={cn(
                      "text-left bg-white dark:bg-zinc-900 p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer min-w-0",
                      activeTab === "active-deliveries"
                        ? "border-orange-500/70 ring-1 ring-orange-500/20"
                        : "border-slate-200/80 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-zinc-200 truncate">In Progress</span>
                      <Truck className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                    </div>
                    <p className="text-lg sm:text-2xl font-black text-slate-900 dark:text-zinc-100 mt-1.5 tabular-nums truncate">
                      {activeDeliveries.length}
                    </p>
                    <p className="text-[11px] text-slate-700 dark:text-zinc-200 mt-0.5 truncate tabular-nums">
                      {stageAcceptedCount} pickup • {stagePickedUpCount} transit • {stageInTransitCount} doorstep
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("history")}
                    className={cn(
                      "text-left bg-white dark:bg-zinc-900 p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer min-w-0",
                      activeTab === "history"
                        ? "border-orange-500/70 ring-1 ring-orange-500/20"
                        : "border-slate-200/80 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-zinc-200 truncate">Completed</span>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    </div>
                    <p className="text-lg sm:text-2xl font-black text-slate-900 dark:text-zinc-100 mt-1.5 tabular-nums truncate">
                      {historyDeliveredCount}
                    </p>
                    <p className="text-[11px] text-slate-700 dark:text-zinc-200 mt-0.5 truncate tabular-nums">
                      {deliveryHistory.length} total historical logs
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("history")}
                    className="text-left bg-white dark:bg-zinc-900 p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700 transition-all cursor-pointer min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-zinc-200 truncate">Net Earnings (97.5%)</span>
                      <DollarSign className="w-4 h-4 text-emerald-600 shrink-0" />
                    </div>
                    <p className="text-lg sm:text-2xl font-black text-slate-900 dark:text-zinc-100 mt-1.5 tabular-nums truncate">
                      ₦{totalNetSettledFare.toLocaleString()}
                    </p>
                    <p className="text-[11px] text-slate-700 dark:text-zinc-200 mt-0.5 truncate tabular-nums">
                      After 2.5% fee • Base: ₦{Number(companyProfile.baseDeliveryPrice || 0).toLocaleString()}
                    </p>
                  </button>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
              {/* Left Column: Fleet Card and Navigation Menu */}
              <div className="lg:col-span-1 space-y-4 lg:sticky lg:top-4">
                <div className="bg-slate-900 dark:bg-zinc-900 p-5 rounded-2xl text-white space-y-4 border border-slate-800 dark:border-zinc-800">
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold tracking-widest uppercase text-orange-400">Active Fleet Partner</span>
                    <h3 className="text-base font-black tracking-tight truncate">{companyProfile.companyName}</h3>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 text-zinc-100 text-[10px] font-mono font-bold tabular-nums">
                      {getUserTagCode({ uid: companyProfile.id, uniqueCode: (companyProfile as any).uniqueCode })} · {companyProfile.companyName}
                    </span>
                  </div>

                  <div className="pt-3 border-t border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-semibold text-slate-200 uppercase tracking-wider">Dispatch Status</p>
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400 mt-0.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-400" />
                          Online &amp; Active
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab("profile");
                            setIsEditingProfile(true);
                          }}
                          className="px-2.5 py-1.5 bg-white/10 hover:bg-orange-600 text-white rounded-lg transition-colors cursor-pointer border-none text-[11px] font-bold flex items-center gap-1"
                          title="Edit Company Profile"
                        >
                          <Building className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleLogout}
                          className="p-1.5 bg-white/5 hover:bg-red-500/20 text-slate-200 hover:text-red-400 rounded-lg transition-colors cursor-pointer border-none"
                          title="Log Out"
                        >
                          <LogOut className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold text-slate-300 uppercase tracking-wider">Default Deposit</span>
                      {isLogisticsDepositPaid(companyProfile) ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-400 uppercase tracking-wider tabular-nums">
                          <ShieldCheck className="w-3.5 h-3.5" /> ₦{getLogisticsDepositBalance(companyProfile).toLocaleString()} / ₦5,000
                        </span>
                      ) : companyProfile.depositForfeited ? (
                        <span className="text-[10px] font-black text-rose-400 uppercase tracking-wider">
                          Forfeited (₦0)
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={handlePaySecurityDeposit}
                          disabled={payingDeposit || Boolean(companyProfile.isBanned)}
                          className="text-[10px] font-black text-amber-300 hover:text-amber-200 underline uppercase tracking-wider bg-transparent border-none p-0 cursor-pointer disabled:opacity-50"
                        >
                          {payingDeposit ? "Processing..." : "Pay ₦5,000 Now"}
                        </button>
                      )}
                    </div>
                    {Number(companyProfile.defaultStrikeCount || 0) > 0 && (
                      <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold text-slate-300 uppercase tracking-wider">Default Strikes</span>
                        <span className={cn(
                          "text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded",
                          companyProfile.isBanned
                            ? "bg-red-600 text-white"
                            : companyProfile.isSuspended
                              ? "bg-amber-600 text-white"
                              : "bg-amber-500/20 text-amber-300"
                        )}>
                          {Number(companyProfile.defaultStrikeCount || 0)} / 3 ({getLogisticsStrikeOutcome(Number(companyProfile.defaultStrikeCount || 0)).toUpperCase()})
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Tab Navigation Menu */}
                <nav aria-label="Logistics navigation" className="bg-white dark:bg-zinc-900 p-2 rounded-2xl border border-slate-200/80 dark:border-zinc-800 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 gap-1.5 lg:gap-1">
                  {[
                    { id: "available-jobs", label: "Available Jobs", count: availableJobs.length, icon: Package },
                    { id: "active-deliveries", label: "Active Shipments", count: activeDeliveries.length, icon: Truck },
                    { id: "history", label: "Completed Jobs", count: deliveryHistory.length, icon: Clock },
                    { id: "profile", label: "Fleet Profile", count: null, icon: Building }
                  ].map((tab, idx) => {
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={`logistics-tab-${tab.id}-${idx}`}
                        type="button"
                        onClick={() => setActiveTab(tab.id as any)}
                        className={cn(
                          "w-full min-h-[44px] flex items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2.5 rounded-xl text-[11px] sm:text-xs font-bold tracking-tight transition-colors text-left cursor-pointer border min-w-0",
                          isActive
                            ? "bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-400 border-orange-200 dark:border-orange-900/60"
                            : "text-slate-700 dark:text-zinc-200 border-transparent hover:bg-slate-50 dark:hover:bg-zinc-850"
                        )}
                      >
                        <span className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
                          <tab.icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{tab.label}</span>
                        </span>
                        {tab.count !== null && (
                          <span className={cn(
                            "px-1.5 sm:px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-black tabular-nums shrink-0",
                            isActive
                              ? "bg-orange-600 text-white"
                              : "bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300"
                          )}>
                            {tab.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>
              </div>

              {/* Right Column: Dynamic Subview Panel */}
              <div className="lg:col-span-3 space-y-5">
                {/* Slideshow Banner for Logistics Partners */}
                <DashboardSlideshow 
                  role="logistics"
                  onCtaClick={(slideId) => {
                    if (slideId === "logistics-active") {
                      setActiveTab("active-deliveries");
                    } else if (slideId === "logistics-earnings") {
                      setActiveTab("history");
                    } else if (slideId === "logistics-profile") {
                      setActiveTab("profile");
                    } else {
                      setActiveTab("available-jobs");
                    }
                  }}
                />

                {(companyProfile.isBanned || companyProfile.banType === "permanent" || companyProfile.isSuspended || Number(companyProfile.defaultStrikeCount || 0) > 0 || myDefaults.length > 0) && (
                  <div className={cn(
                    "p-4 sm:p-5 rounded-2xl border space-y-4",
                    companyProfile.isBanned || companyProfile.banType === "permanent"
                      ? "bg-red-50/95 dark:bg-red-950/35 border-red-300 dark:border-red-800/70"
                      : companyProfile.isSuspended
                        ? "bg-amber-50/95 dark:bg-amber-950/35 border-amber-300 dark:border-amber-800/70"
                        : "bg-orange-50/95 dark:bg-orange-950/25 border-orange-300 dark:border-orange-800/60"
                  )}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className={cn(
                          "p-2.5 text-white rounded-xl shrink-0",
                          companyProfile.isBanned ? "bg-red-600" : companyProfile.isSuspended ? "bg-amber-600" : "bg-orange-600"
                        )}>
                          <ShieldAlert className="w-5 h-5" />
                        </div>
                        <div className="space-y-1">
                          <h4 className="text-sm font-black text-slate-900 dark:text-zinc-100">
                            {companyProfile.isBanned || companyProfile.banType === "permanent"
                              ? "Account Banned (3rd Default) 🚫"
                              : companyProfile.isSuspended
                                ? "Account Suspended (2nd Default)"
                                : `Logistics Default Warning (${Number(companyProfile.defaultStrikeCount || myDefaults.length)} Strike)`}
                          </h4>
                          <p className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed">
                            Default Security Deposit Remaining: <strong>₦{getLogisticsDepositBalance(companyProfile).toLocaleString()}</strong> / ₦{LOGISTICS_REQUIRED_DEPOSIT_NGN.toLocaleString()}. Failure to collect orders deducts ₦{LOGISTICS_NON_COLLECTION_PENALTY_NGN.toLocaleString()} per default; 1st default triggers a warning email, 2nd suspends your account, and 3rd bans your account unless you submit reasonable cause AND either refund the full product payment or return the product intact.
                          </p>
                        </div>
                      </div>
                    </div>

                    {myDefaults.length > 0 && (
                      <div className="space-y-2.5 pt-2 border-t border-black/10 dark:border-white/10">
                        <p className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-zinc-200">
                          Default Records &amp; Restitution Appeals
                        </p>
                        {myDefaults.slice(0, 5).map((def) => (
                          <div key={def.id} className="p-3 bg-white dark:bg-zinc-900 rounded-xl border border-slate-200 dark:border-zinc-800 space-y-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="font-black text-slate-900 dark:text-zinc-100">
                                  {def.defaultType === "non_delivery_to_buyer" ? "Non-Delivery to Buyer (₦5,000 Forfeiture)" : `Non-Collection From Seller (-₦${Number(def.penaltyAmount || 1000).toLocaleString()})`}
                                </span>
                                <span className="ml-2 text-[11px] text-slate-500 dark:text-zinc-400">
                                  Order: {def.productName || def.orderId} • Strike #{def.strikeNumber}
                                </span>
                              </div>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200">
                                {def.appealStatus && def.appealStatus !== "none" ? def.appealStatus.replace(/_/g, " ") : def.status.replace(/_/g, " ")}
                              </span>
                            </div>
                            {def.reason && (
                              <p className="text-[11px] text-slate-600 dark:text-zinc-300">Reason: {def.reason}</p>
                            )}
                            {(!def.appealStatus || def.appealStatus === "none") && appealTargetId !== def.id && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAppealTargetId(def.id);
                                  setAppealReason("");
                                  setAppealProofUrl("");
                                }}
                                className="px-3 py-1.5 bg-slate-900 dark:bg-zinc-800 hover:bg-orange-600 text-white rounded-lg text-[11px] font-bold cursor-pointer border-none"
                              >
                                Submit Reasonable Cause &amp; Restitution Proof
                              </button>
                            )}
                            {appealTargetId === def.id && (
                              <div className="p-3 bg-slate-50 dark:bg-zinc-850 rounded-xl border border-slate-200 dark:border-zinc-700 space-y-2.5">
                                <div>
                                  <label className="block text-[10px] font-bold uppercase text-slate-600 dark:text-zinc-300 mb-1">
                                    Restitution Confirmation
                                  </label>
                                  <select
                                    value={appealRestitutionMethod}
                                    onChange={(e) => setAppealRestitutionMethod(e.target.value as any)}
                                    className="w-full h-9 px-3 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs font-semibold"
                                  >
                                    <option value="returned_full_payment">Returned Full Payment for the Product</option>
                                    <option value="returned_product_intact">Returned Product in Exact Original Condition</option>
                                    <option value="other_reasonable_cause">Reasonable Cause + Restitution</option>
                                  </select>
                                </div>
                                <textarea
                                  value={appealReason}
                                  onChange={(e) => setAppealReason(e.target.value)}
                                  rows={2}
                                  placeholder="Explain your reasonable cause and confirm full product restitution or return..."
                                  className="w-full p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs outline-none"
                                />
                                <input
                                  type="url"
                                  value={appealProofUrl}
                                  onChange={(e) => setAppealProofUrl(e.target.value)}
                                  placeholder="Optional proof URL (transfer receipt or photo)"
                                  className="w-full h-9 px-3 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs outline-none"
                                />
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    disabled={submittingAppeal}
                                    onClick={() => handleSubmitDefaultAppeal(def)}
                                    className="px-4 py-1.5 bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-xs font-bold cursor-pointer border-none disabled:opacity-50"
                                  >
                                    {submittingAppeal ? "Submitting..." : "Submit Appeal to Admin"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setAppealTargetId(null)}
                                    className="px-3 py-1.5 bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 rounded-lg text-xs font-bold cursor-pointer border-none"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {!isLogisticsDepositPaid(companyProfile) && !companyProfile.isBanned && (
                  <div className="p-4 sm:p-5 bg-rose-50/95 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800/70 rounded-2xl">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="p-2.5 bg-rose-600 text-white rounded-xl shrink-0">
                          <Lock className="w-5 h-5" />
                        </div>
                        <div className="space-y-1">
                          <h4 className="text-sm font-black text-slate-900 dark:text-zinc-100">
                            ₦{LOGISTICS_REQUIRED_DEPOSIT_NGN.toLocaleString()} Mandatory Non-Refundable Default Security Deposit Required
                          </h4>
                          <p className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed">
                            All campus logistics companies must complete a ₦{LOGISTICS_REQUIRED_DEPOSIT_NGN.toLocaleString()} non-refundable default security deposit before accepting delivery contracts. Defaults deduct ₦{LOGISTICS_NON_COLLECTION_PENALTY_NGN.toLocaleString()} (non-collection) or forfeit the full ₦{LOGISTICS_REQUIRED_DEPOSIT_NGN.toLocaleString()} (non-delivery). Delivery fares settle at 97.5% (2.5% Shopiversity fee).
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={payingDeposit}
                        onClick={handlePaySecurityDeposit}
                        className="w-full sm:w-auto min-h-[42px] px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer border-none shrink-0 whitespace-nowrap flex items-center justify-center gap-2 disabled:opacity-60"
                      >
                        {payingDeposit ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" /> Processing Deposit...
                          </>
                        ) : (
                          <>
                            <CreditCard className="w-4 h-4" /> Pay ₦{LOGISTICS_REQUIRED_DEPOSIT_NGN.toLocaleString()} Deposit
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {!profileRegionalCompliance.valid && profileRegionalCompliance.violations.length > 0 && (
                  <div className="p-4 sm:p-5 bg-red-50/95 dark:bg-red-950/30 border border-red-300 dark:border-red-800/70 rounded-2xl">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="p-2.5 bg-red-600 text-white rounded-xl shrink-0">
                          <ShieldAlert className="w-5 h-5" />
                        </div>
                        <div className="space-y-1">
                          <h4 className="text-sm font-black text-slate-900 dark:text-zinc-100">
                            Regional ₦{MAX_REGION_FEE_DIFFERENCE_NGN.toLocaleString()} Delivery Fee Cap Violation
                          </h4>
                          <p className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed">
                            Your fee of ₦{Number(companyProfile.baseDeliveryPrice || 0).toLocaleString()} exceeds the lowest peer fee on {profileRegionalCompliance.violations[0].campus} (₦{profileRegionalCompliance.violations[0].lowestPeerFee.toLocaleString()}) by over ₦{MAX_REGION_FEE_DIFFERENCE_NGN.toLocaleString()}. Lower your base rate to at most ₦{profileRegionalCompliance.violations[0].maxAllowedFee.toLocaleString()} to remain bookable in that campus.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("profile");
                          setIsEditingProfile(true);
                        }}
                        className="w-full sm:w-auto min-h-[42px] px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer border-none shrink-0 whitespace-nowrap flex items-center justify-center"
                      >
                        Adjust Delivery Rate
                      </button>
                    </div>
                  </div>
                )}

                {!isLogisticsCompanyProfileComplete(companyProfile) && (
                  <div className="p-4 sm:p-5 bg-amber-50/95 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/70 rounded-2xl">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="p-2.5 bg-amber-500 text-white rounded-xl shrink-0">
                          <AlertTriangle className="w-5 h-5" />
                        </div>
                        <div className="space-y-1">
                          <h4 className="text-sm font-black text-slate-900 dark:text-zinc-100">
                            Complete Your Fleet Profile (Shows as Incomplete Profile to Sellers)
                          </h4>
                          <p className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed">
                            Fill in your dispatch phone number, office address, fleet vehicles, covered campuses, base delivery fee, settlement bank details, and ₦5,000 security deposit to appear as Verified and accept delivery gigs.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("profile");
                          setIsEditingProfile(true);
                        }}
                        className="w-full sm:w-auto min-h-[42px] px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer border-none shrink-0 whitespace-nowrap flex items-center justify-center"
                      >
                        Complete Profile Now
                      </button>
                    </div>
                  </div>
                )}

                {directOffers.length > 0 && (
                  <div className="p-4 sm:p-5 bg-orange-50/90 dark:bg-orange-950/25 border border-orange-300 dark:border-orange-800/70 rounded-2xl">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3.5">
                        <div className="p-2.5 bg-orange-600 text-white rounded-xl shrink-0">
                          <Bell className="w-5 h-5" />
                        </div>
                        <div className="space-y-1">
                          <h4 className="text-sm font-black text-slate-900 dark:text-zinc-100 flex items-center gap-2 flex-wrap">
                            <span>Direct Logistics Contract Offers</span>
                            <span className="px-2 py-0.5 bg-orange-600 text-white rounded-md text-[10px] font-black tabular-nums">
                              {directOffers.length} PENDING
                            </span>
                          </h4>
                          <p className="text-xs text-slate-600 dark:text-zinc-300">
                            Sellers have booked your company directly for these dispatches. Review and accept or decline to confirm availability.
                          </p>
                        </div>
                      </div>
                      {activeTab !== "available-jobs" && (
                        <button
                          type="button"
                          onClick={() => setActiveTab("available-jobs")}
                          className="w-full sm:w-auto min-h-[42px] px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer border-none shrink-0 whitespace-nowrap flex items-center justify-center"
                        >
                          Review Offers
                        </button>
                      )}
                    </div>
                  </div>
                )}

              {/* SUBVIEW 1: AVAILABLE DELIVERY JOBS */}
              {activeTab === "available-jobs" && (
                <AvailableJobsView
                  companyProfile={companyProfile}
                  arrangedAvailableJobs={arrangedAvailableJobs}
                  availableJobsTotalCount={availableJobs.length}
                  directOffersCount={directOffersCount}
                  openPoolCount={openPoolCount}
                  scopeCampusFilter={scopeCampusFilter}
                  setScopeCampusFilter={setScopeCampusFilter}
                  availableSearchQuery={availableSearchQuery}
                  setAvailableSearchQuery={setAvailableSearchQuery}
                  availableTypeFilter={availableTypeFilter}
                  setAvailableTypeFilter={setAvailableTypeFilter}
                  availableSortBy={availableSortBy}
                  setAvailableSortBy={setAvailableSortBy}
                  jobAcceptingId={jobAcceptingId}
                  setJobAcceptingId={setJobAcceptingId}
                  handleAcceptJob={handleAcceptJob}
                  handleDeclineJob={handleDeclineJob}
                  loading={loading}
                  formatJobTime={formatJobTime}
                  depositPaid={isLogisticsDepositPaid(companyProfile)}
                  payingDeposit={payingDeposit}
                  onPayDeposit={handlePaySecurityDeposit}
                  onNavigateToProfile={() => {
                    setActiveTab("profile");
                    setIsEditingProfile(true);
                  }}
                />
              )}

              {/* SUBVIEW 2: ACTIVE DELIVERIES */}
              {activeTab === "active-deliveries" && (
                <ActiveDeliveriesView
                  companyProfile={companyProfile}
                  activeDeliveries={activeDeliveries}
                  arrangedActiveDeliveries={arrangedActiveDeliveries}
                  activeStageFilter={activeStageFilter}
                  setActiveStageFilter={setActiveStageFilter}
                  activeSortBy={activeSortBy}
                  setActiveSortBy={setActiveSortBy}
                  activeSearchQuery={activeSearchQuery}
                  setActiveSearchQuery={setActiveSearchQuery}
                  activeViewMode={activeViewMode}
                  setActiveViewMode={setActiveViewMode}
                  stageAcceptedCount={stageAcceptedCount}
                  stagePickedUpCount={stagePickedUpCount}
                  stageInTransitCount={stageInTransitCount}
                  handleUpdateStatus={handleUpdateStatus}
                  openOtpModal={handleOpenOtpModal}
                  setOtpModalJob={setOtpModalJob}
                  setOtpInput={setOtpInput}
                  setOtpError={setOtpError}
                  onSharePhoneToSeller={handleSharePhoneToSeller}
                  onSendDeliveryPinToBuyer={handleSendDeliveryPinToBuyer}
                  sendingPinJobId={sendingPinJobId}
                  loading={loading}
                  formatJobTime={formatJobTime}
                />
              )}

              {/* SUBVIEW 3: DELIVERY HISTORY & EARNINGS */}
              {activeTab === "history" && (
                <DeliveryHistoryView
                  companyProfile={companyProfile}
                  deliveryHistory={deliveryHistory}
                  arrangedDeliveryHistory={arrangedDeliveryHistory}
                  historyStatusFilter={historyStatusFilter}
                  setHistoryStatusFilter={setHistoryStatusFilter}
                  historySortBy={historySortBy}
                  setHistorySortBy={setHistorySortBy}
                  historySearchQuery={historySearchQuery}
                  setHistorySearchQuery={setHistorySearchQuery}
                  historyDeliveredCount={historyDeliveredCount}
                  historyCancelledCount={historyCancelledCount}
                  formatJobTime={formatJobTime}
                />
              )}

              {/* SUBVIEW 4: COMPANY PROFILE & PROFILE EDITOR */}
              {activeTab === "profile" && (
                <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 p-4 sm:p-6 lg:p-8 rounded-2xl space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-zinc-850 pb-5 sm:pb-6">
                    <div>
                      <h3 className="text-lg sm:text-xl font-black text-slate-800 dark:text-zinc-100 flex items-center gap-2">
                        <Building className="w-5 h-5 text-orange-600 shrink-0" />
                        <span>Logistics Company Fleet Profile</span>
                      </h3>
                      <p className="text-xs text-slate-700 dark:text-zinc-200">Manage dispatch pricing, fleet vehicles, campuses, and operating hours</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingProfile(!isEditingProfile);
                        setError("");
                        setProfileSuccessMsg("");
                      }}
                      className={cn(
                        "w-full sm:w-auto min-h-[42px] px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer border-none shrink-0",
                        isEditingProfile
                          ? "bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300"
                          : "bg-orange-600 hover:bg-orange-700 text-white shadow-md shadow-orange-500/15"
                      )}
                    >
                      {isEditingProfile ? (
                        <>
                          <X className="w-4 h-4" /> Cancel Editing
                        </>
                      ) : (
                        <>
                          <Edit3 className="w-4 h-4" /> Edit Company Profile
                        </>
                      )}
                    </button>
                  </div>

                  {profileSuccessMsg && (
                    <div className="p-4 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400 rounded-2xl flex items-center gap-2 text-xs font-bold">
                      <CheckCircle className="w-4 h-4 shrink-0" />
                      <span>{profileSuccessMsg}</span>
                    </div>
                  )}

                  {!isEditingProfile ? (
                    /* Read-Only Profile View */
                    <div className="space-y-6">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">Registered Company Name</span>
                          <p className="text-sm font-black text-slate-800 dark:text-zinc-200">{companyProfile.companyName}</p>
                        </div>

                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">Business CAC / RC Number (Optional)</span>
                          <p className="text-sm font-bold text-slate-700 dark:text-zinc-300">{companyProfile.rcNumber || "Not provided (Optional)"}</p>
                        </div>

                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">Operational Email Address</span>
                          <p className="text-sm font-bold text-slate-700 dark:text-zinc-300">{companyProfile.email}</p>
                        </div>

                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">Operational Phone Number</span>
                          <p className="text-sm font-bold text-slate-700 dark:text-zinc-300">{companyProfile.phoneNumber}</p>
                        </div>

                        {companyProfile.whatsappNumber && (
                          <div className="space-y-1">
                            <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">WhatsApp Dispatch Line</span>
                            <p className="text-sm font-bold text-slate-700 dark:text-zinc-300">{companyProfile.whatsappNumber}</p>
                          </div>
                        )}

                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">Office Hub Address</span>
                          <p className="text-sm font-bold text-slate-700 dark:text-zinc-300">{companyProfile.officeAddress || "Not set"}</p>
                        </div>

                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">Default Base Delivery Price</span>
                          <p className="text-base font-black text-orange-600">
                            {Number(companyProfile.baseDeliveryPrice) > 0
                              ? `₦${Number(companyProfile.baseDeliveryPrice).toLocaleString()}`
                              : "Not set — click Edit to enter your delivery fee"}
                          </p>
                          {Number(companyProfile.baseDeliveryPrice) > 0 && (
                            <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              Courier Net Payout (97.5%): ₦{calculateDeliveryCommission(Number(companyProfile.baseDeliveryPrice)).courierNetEarnings.toLocaleString()} (2.5% Shopiversity fee)
                            </p>
                          )}
                        </div>

                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">Non-Refundable Default Deposit (₦{LOGISTICS_REQUIRED_DEPOSIT_NGN.toLocaleString()})</span>
                          {isLogisticsDepositPaid(companyProfile) ? (
                            <div className="flex items-center gap-1.5 text-xs font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                              <ShieldCheck className="w-4 h-4 shrink-0" />
                              <span>₦{getLogisticsDepositBalance(companyProfile).toLocaleString()} / ₦{LOGISTICS_REQUIRED_DEPOSIT_NGN.toLocaleString()} Active (Non-Refundable Collateral)</span>
                            </div>
                          ) : companyProfile.depositForfeited ? (
                            <span className="text-xs font-black text-rose-600 dark:text-rose-400 mt-0.5 block">
                              Forfeited due to non-delivery default (₦0 remaining)
                            </span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              <span className="text-xs font-bold text-rose-600 dark:text-rose-400">Deposit Required</span>
                              <button
                                type="button"
                                disabled={payingDeposit || Boolean(companyProfile.isBanned)}
                                onClick={handlePaySecurityDeposit}
                                className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-black uppercase tracking-wider cursor-pointer border-none disabled:opacity-60"
                              >
                                {payingDeposit ? "Processing..." : `Pay ₦${LOGISTICS_REQUIRED_DEPOSIT_NGN.toLocaleString()}`}
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">Delivery Day / Schedule</span>
                          <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 mt-0.5">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            <span>Set by Seller per product & order</span>
                          </p>
                        </div>

                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">Operating Hours</span>
                          <p className="text-sm font-bold text-slate-700 dark:text-zinc-300">{companyProfile.operatingHours || "8:00 AM - 8:00 PM"}</p>
                        </div>

                        {companyProfile.bankName && (
                          <div className="space-y-1">
                            <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">Settlement Bank Account</span>
                            <p className="text-xs font-bold text-slate-700 dark:text-zinc-300">{companyProfile.bankName} - {companyProfile.accountNumber} ({companyProfile.accountName})</p>
                          </div>
                        )}
                      </div>

                      {companyProfile.description && (
                        <div className="space-y-1 pt-2">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">About Our Dispatch Service</span>
                          <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed bg-slate-50 dark:bg-zinc-850/50 p-4 rounded-2xl">{companyProfile.description}</p>
                        </div>
                      )}

                      <div className="space-y-2 pt-2">
                        <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">Active Fleet Vehicle Coverage</span>
                        <div className="flex flex-wrap gap-2">
                          {companyProfile.vehicleTypes.map((vehicle, idx) => (
                            <span key={`${vehicle}-${idx}`} className="px-3 py-1.5 bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 rounded-xl text-xs font-bold flex items-center gap-1.5">
                              <Truck className="w-3 h-3 text-orange-600" />
                              {vehicle}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-2 pt-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase">Covered Campus Locations ({companyProfile.coveredCampuses.length})</span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-48 overflow-y-auto border border-slate-100 dark:border-zinc-800 p-4 rounded-2xl bg-slate-50/50 dark:bg-zinc-900/50">
                          {companyProfile.coveredCampuses.map((campus, idx) => (
                            <div key={`${campus}-${idx}`} className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-zinc-300">
                              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                              <span className="truncate">{campus}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Interactive Profile Edit Form */
                    <form onSubmit={handleSaveProfile} className="space-y-6">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        <div className="space-y-1">
                          <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">Company Name *</label>
                          <input
                            type="text"
                            required
                            value={editCompanyName}
                            onChange={(e) => setEditCompanyName(e.target.value)}
                            placeholder="e.g. UNILAG Speed Dispatch"
                            className="w-full h-11 px-3.5 bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs outline-none focus:border-orange-500"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">Business CAC / RC Number (Optional)</label>
                          <input
                            type="text"
                            value={editRcNumber}
                            onChange={(e) => setEditRcNumber(e.target.value)}
                            placeholder="Optional (e.g. RC-12345678)"
                            className="w-full h-11 px-3.5 bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs outline-none focus:border-orange-500"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">Dispatch Phone Number *</label>
                          <input
                            type="tel"
                            required
                            value={editPhoneNumber}
                            onChange={(e) => setEditPhoneNumber(e.target.value)}
                            placeholder="08012345678"
                            className="w-full h-11 px-3.5 bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs outline-none focus:border-orange-500"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">WhatsApp Line for Buyers/Sellers</label>
                          <input
                            type="tel"
                            value={editWhatsappNumber}
                            onChange={(e) => setEditWhatsappNumber(e.target.value)}
                            placeholder="08012345678"
                            className="w-full h-11 px-3.5 bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs outline-none focus:border-orange-500"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">Office Hub / Base Address *</label>
                          <input
                            type="text"
                            required
                            value={editOfficeAddress}
                            onChange={(e) => setEditOfficeAddress(e.target.value)}
                            placeholder="e.g. Shop 4, New Hall Shopping Complex, UNILAG"
                            className="w-full h-11 px-3.5 bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs outline-none focus:border-orange-500"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">Base Delivery Fee (₦) *</label>
                          <input
                            type="number"
                            required
                            min={1}
                            placeholder="Enter your base delivery fee (e.g. 500)"
                            value={editBaseDeliveryPrice}
                            onChange={(e) => setEditBaseDeliveryPrice(e.target.value)}
                            className="w-full h-11 px-3.5 bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs outline-none focus:border-orange-500"
                          />
                          {Number(editBaseDeliveryPrice) > 0 && (
                            <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              Net Payout per trip (97.5%): ₦{calculateDeliveryCommission(Number(editBaseDeliveryPrice)).courierNetEarnings.toLocaleString()} (2.5% = ₦{calculateDeliveryCommission(Number(editBaseDeliveryPrice)).deliveryCommissionAmount.toLocaleString()} Shopiversity fee)
                            </p>
                          )}
                          {editIsActive && regionalFeeCompliance.benchmarks.some((b) => b.peerCount > 0) && (
                            <div className={cn(
                              "p-2.5 rounded-xl border text-[11px] space-y-1 mt-1",
                              regionalFeeCompliance.valid
                                ? "bg-slate-50 dark:bg-zinc-800/60 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300"
                                : "bg-red-50 dark:bg-red-950/30 border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 font-semibold"
                            )}>
                              <p className="font-bold uppercase tracking-wider text-[10px]">
                                Regional Pricing Cap (Max +₦{MAX_REGION_FEE_DIFFERENCE_NGN.toLocaleString()} above lowest peer rate)
                              </p>
                              {regionalFeeCompliance.benchmarks
                                .filter((b) => b.peerCount > 0)
                                .slice(0, 3)
                                .map((bench) => (
                                  <p key={bench.campus}>
                                    {bench.campus}: Lowest peer ₦{bench.lowestPeerFee?.toLocaleString()} → Max allowed{" "}
                                    <strong>₦{bench.maxAllowedFee?.toLocaleString()}</strong>
                                    {bench.exceedsLimit ? " (EXCEEDED)" : ""}
                                  </p>
                                ))}
                            </div>
                          )}
                        </div>

                        <div className="space-y-1 md:col-span-2 p-3.5 rounded-xl bg-orange-50/70 dark:bg-orange-950/20 border border-orange-200/60 dark:border-orange-900/40 text-xs">
                          <span className="font-bold text-orange-700 dark:text-orange-300 flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 shrink-0 text-orange-600" />
                            Seller-Determined Delivery Day Notice
                          </span>
                          <p className="text-[11px] text-slate-600 dark:text-zinc-400 mt-1 leading-relaxed">
                            Delivery days and fulfillment schedules are set by each merchant on their product listings and dispatch bookings. When accepting a delivery order, you agree to deliver according to the seller&apos;s scheduled delivery day.
                          </p>
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">Operating Hours</label>
                          <input
                            type="text"
                            value={editOperatingHours}
                            onChange={(e) => setEditOperatingHours(e.target.value)}
                            placeholder="e.g. 8:00 AM - 8:00 PM (Mon-Sat)"
                            className="w-full h-11 px-3.5 bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs outline-none focus:border-orange-500"
                          />
                        </div>
                      </div>

                      {/* Fleet Vehicles Multi-Select */}
                      <div className="space-y-2 pt-2">
                        <label className="text-xs font-bold text-slate-700 dark:text-zinc-300 block">Fleet Vehicles Available *</label>
                        <div className="flex flex-wrap gap-2">
                          {["Bike / Motorcycle", "Bicycle", "Tricycle / Keke", "Car / Sedan", "Van / Bus", "Walking Courier"].map((v, vIdx) => {
                            const isSelected = editSelectedVehicles.includes(v);
                            return (
                              <button
                                key={`edit-veh-${v}-${vIdx}`}
                                type="button"
                                onClick={() => {
                                  if (isSelected) {
                                    setEditSelectedVehicles(editSelectedVehicles.filter(item => item !== v));
                                  } else {
                                    setEditSelectedVehicles([...editSelectedVehicles, v]);
                                  }
                                }}
                                className={cn(
                                  "px-3 py-1.5 rounded-xl text-xs font-bold transition-all border cursor-pointer flex items-center gap-1.5",
                                  isSelected
                                    ? "bg-orange-600 text-white border-orange-600 shadow-xs"
                                    : "bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700"
                                )}
                              >
                                {isSelected ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                                {v}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Covered Campuses Selector */}
                      <div className="space-y-3 pt-2">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">Covered University Campuses ({editSelectedCampuses.length} Selected) *</label>
                          {editSelectedCampuses.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setEditSelectedCampuses([])}
                              className="text-[10px] text-red-500 hover:underline cursor-pointer bg-transparent border-none"
                            >
                              Clear All
                            </button>
                          )}
                        </div>

                        {/* Selected Campus Tags */}
                        {editSelectedCampuses.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 p-3 rounded-2xl bg-orange-50/50 dark:bg-orange-950/10 border border-orange-200/60 dark:border-orange-900/30 max-h-32 overflow-y-auto">
                            {editSelectedCampuses.map((c, cIdx) => (
                              <span
                                key={`edit-camp-sel-${c}-${cIdx}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 rounded-lg text-[11px] font-bold shadow-2xs border border-orange-200/50 dark:border-zinc-700"
                              >
                                <span>{c}</span>
                                <button
                                  type="button"
                                  onClick={() => setEditSelectedCampuses(editSelectedCampuses.filter(item => item !== c))}
                                  className="text-slate-600 dark:text-zinc-300 hover:text-red-500 cursor-pointer bg-transparent border-none p-0 ml-0.5"
                                >
                                  ✕
                                </button>
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Search & Add Campus */}
                        <div className="space-y-2">
                          <div className="relative">
                            <Search className="w-4 h-4 absolute left-3 top-3 text-slate-600 dark:text-zinc-300" />
                            <input
                              type="text"
                              value={profileCampusSearch}
                              onChange={(e) => setProfileCampusSearch(e.target.value)}
                              placeholder="Search campuses to add (e.g. UNILAG, UNIBEN, OAU)..."
                              className="w-full h-10 pl-9 pr-3.5 bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs outline-none focus:border-orange-500"
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto p-2 border border-slate-200 dark:border-zinc-800 rounded-xl bg-slate-50/50 dark:bg-zinc-900/50">
                            {NIGERIAN_CAMPUSES.filter(c => c.toLowerCase().includes(profileCampusSearch.toLowerCase())).slice(0, 15).map((campus, campIdx) => {
                              const isSelected = editSelectedCampuses.includes(campus);
                              return (
                                <button
                                  key={`camp-search-${campus}-${campIdx}`}
                                  type="button"
                                  onClick={() => {
                                    if (isSelected) {
                                      setEditSelectedCampuses(editSelectedCampuses.filter(c => c !== campus));
                                    } else {
                                      setEditSelectedCampuses([...editSelectedCampuses, campus]);
                                    }
                                  }}
                                  className={cn(
                                    "flex items-center justify-between p-2 rounded-lg text-left text-xs font-semibold transition-colors cursor-pointer border-none",
                                    isSelected
                                      ? "bg-orange-600 text-white font-bold"
                                      : "hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-300"
                                  )}
                                >
                                  <span className="truncate">{campus}</span>
                                  {isSelected ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Plus className="w-3.5 h-3.5 shrink-0 text-slate-600 dark:text-zinc-300" />}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Bank Settlement Details */}
                      <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-zinc-850">
                        <span className="text-xs font-bold text-slate-700 dark:text-zinc-300 block">Bank Settlement Account (For Daily Fare Payouts)</span>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <input
                            type="text"
                            value={editBankName}
                            onChange={(e) => setEditBankName(e.target.value)}
                            placeholder="Bank Name (e.g. GTBank)"
                            className="h-10 px-3 bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs outline-none focus:border-orange-500"
                          />
                          <input
                            type="text"
                            maxLength={10}
                            value={editAccountNumber}
                            onChange={(e) => setEditAccountNumber(e.target.value.replace(/\D/g, ""))}
                            placeholder="10-Digit NUBAN Account Number"
                            className="h-10 px-3 bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs outline-none focus:border-orange-500"
                          />
                          <input
                            type="text"
                            value={editAccountName}
                            onChange={(e) => setEditAccountName(e.target.value)}
                            placeholder="Account Holder Full Name"
                            className="h-10 px-3 bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs outline-none focus:border-orange-500"
                          />
                        </div>
                      </div>

                      {/* Action buttons */}
                      <div className="pt-4 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-3 border-t border-slate-100 dark:border-zinc-850">
                        <button
                          type="button"
                          onClick={() => setIsEditingProfile(false)}
                          className="w-full sm:w-auto px-5 h-11 rounded-xl text-xs font-bold text-slate-600 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 sm:bg-transparent hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer border-none"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingProfile || (editIsActive && !regionalFeeCompliance.valid)}
                          className="w-full sm:w-auto px-6 h-11 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-orange-500/15 disabled:opacity-50 border-none"
                        >
                          {savingProfile ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" /> Saving Changes...
                            </>
                          ) : (
                            <>
                              <Save className="w-4 h-4" /> Save Company Profile
                            </>
                          )}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Danger Zone: Permanent Company Deletion */}
                  <div className="mt-8 pt-6 border-t border-red-100 dark:border-red-950/40">
                    <div className="p-4 sm:p-5 bg-red-50/60 dark:bg-red-950/20 border border-red-200/80 dark:border-red-900/40 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <h4 className="text-sm font-black text-red-600 dark:text-red-400 flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          Delete Logistics Company Account
                        </h4>
                        <p className="text-xs text-slate-700 dark:text-zinc-200 dark:text-zinc-400 mt-1">
                          Permanently removes this company profile, active delivery routes, and fleet credentials from Shopiversity.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowDeleteCompanyModal(true)}
                        className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-red-500/15 shrink-0 border-none"
                      >
                        <Trash2 className="w-4 h-4" />
                        Delete Company Account
                      </button>
                    </div>
                  </div>
                </div>
              )}
              </div>
            </div>
          </div>
        )}

        {/* Forgot Password Modal (Strictly Powered by Brevo) */}
        <AnimatePresence>
          {showForgotPassword && (
            <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                className="bg-white dark:bg-zinc-900 rounded-3xl sm:rounded-[2.5rem] p-5 sm:p-8 max-w-md w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-100 dark:border-zinc-800 space-y-5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-orange-100 dark:bg-orange-950/40 flex items-center justify-center text-orange-600 dark:text-orange-400">
                      <Lock className="w-5 h-5" />
                    </div>
                    <div className="text-left">
                      <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">Reset Password</h3>
                      <p className="text-xs text-slate-700 dark:text-zinc-200 dark:text-zinc-400 font-medium">Brevo email code verification</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowForgotPassword(false)}
                    className="w-8 h-8 rounded-full bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 flex items-center justify-center text-slate-700 dark:text-zinc-200 dark:text-zinc-400 transition-colors cursor-pointer text-sm font-bold"
                  >
                    ✕
                  </button>
                </div>

                {resetStep === "done" ? (
                  <div className="space-y-4 text-center py-2">
                    <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/50 flex items-center justify-center text-emerald-600 dark:text-emerald-400 mx-auto">
                      <CheckCircle2 className="w-8 h-8" />
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-base font-bold text-slate-900 dark:text-white">Password Reset Complete!</h4>
                      <p className="text-xs text-slate-600 dark:text-zinc-300 font-medium leading-relaxed">
                        Your logistics account password for <span className="font-bold text-slate-900 dark:text-white break-all">{resetEmail}</span> has been updated.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginEmail(resetEmail.trim().toLowerCase());
                        setLoginPassword("");
                        setShowForgotPassword(false);
                      }}
                      className="w-full h-11 bg-orange-600 hover:bg-orange-700 text-white rounded-2xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-md shadow-orange-500/15"
                    >
                      Back to Login
                    </button>
                  </div>
                ) : resetStep === "verify" || resetEmailSent ? (
                  <form onSubmit={handleCompletePasswordReset} className="space-y-4 text-left">
                    {resetNotice && (
                      <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 rounded-xl text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                        {resetNotice}
                      </div>
                    )}

                    {resetError && (
                      <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-xl text-red-600 dark:text-red-400 text-xs font-semibold">
                        {resetError}
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">6-Digit Code from Email</label>
                      <input
                        type="text"
                        maxLength={6}
                        required
                        value={resetCodeInput}
                        onChange={(e) => setResetCodeInput(e.target.value.replace(/\D/g, ""))}
                        placeholder="Enter 6-digit code"
                        className="w-full h-11 px-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700 rounded-xl text-center font-mono font-black tracking-[0.35em] text-base text-slate-900 dark:text-white outline-none focus:border-orange-500"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">New Password</label>
                      <input
                        type="password"
                        required
                        value={resetNewPassword}
                        onChange={(e) => setResetNewPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        className="w-full h-11 px-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-600 dark:text-zinc-300 focus:border-orange-500 outline-none text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">Confirm New Password</label>
                      <input
                        type="password"
                        required
                        value={resetConfirmPassword}
                        onChange={(e) => setResetConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="w-full h-11 px-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-600 dark:text-zinc-300 focus:border-orange-500 outline-none text-xs"
                      />
                    </div>

                    <div className="flex items-center justify-between text-xs pt-1">
                      <button
                        type="button"
                        onClick={handleResendResetCode}
                        disabled={resetResendCooldown > 0 || resetLoading}
                        className="text-orange-600 dark:text-orange-400 font-bold hover:underline disabled:opacity-50 cursor-pointer bg-transparent border-none p-0"
                      >
                        {resetResendCooldown > 0 ? `Resend Code in ${resetResendCooldown}s` : "Resend Code via Brevo"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResetStep("email");
                          setResetEmailSent(false);
                          setResetError("");
                        }}
                        className="text-slate-700 dark:text-zinc-200 hover:underline font-semibold bg-transparent border-none p-0 cursor-pointer"
                      >
                        Change Email
                      </button>
                    </div>

                    <div className="flex items-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowForgotPassword(false)}
                        className="flex-1 h-11 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-300 rounded-xl font-bold text-xs transition-all cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={resetLoading || resetCodeInput.length !== 6}
                        className="flex-1 h-11 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-md shadow-orange-500/15"
                      >
                        {resetLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Reset Password"}
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handlePasswordReset} className="space-y-4 text-left">
                    <p className="text-xs text-slate-600 dark:text-zinc-300 font-medium leading-relaxed">
                      Enter your registered partner email address below, and we will send a 6-digit reset code to your inbox via Brevo.
                    </p>

                    {resetError && (
                      <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-xl text-red-600 dark:text-red-400 text-xs font-semibold">
                        {resetError}
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">Partner Email Address</label>
                      <input
                        type="email"
                        required
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        placeholder="partner@logistics.com"
                        className="w-full h-11 px-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-600 dark:text-zinc-300 focus:border-orange-500 focus:ring-1 focus:ring-orange-500 outline-none text-xs transition-all"
                      />
                    </div>

                    <div className="flex items-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowForgotPassword(false)}
                        className="flex-1 h-11 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-300 rounded-xl font-bold text-xs transition-all cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={resetLoading}
                        className="flex-1 h-11 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-md shadow-orange-500/15"
                      >
                        {resetLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Send Reset Code"}
                      </button>
                    </div>
                  </form>
                )}
              </motion.div>
            </div>
          )}

          {/* Courier Handover PIN Verification Modal */}
          {otpModalJob && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-3xl p-5 sm:p-8 max-w-md w-full max-h-[90vh] overflow-y-auto shadow-2xl space-y-5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl flex items-center justify-center bg-purple-100 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400">
                      <KeyRound className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-slate-900 dark:text-white">
                        Verify Seller Handover PIN
                      </h3>
                      <p className="text-xs text-slate-700 dark:text-zinc-200 dark:text-zinc-400">
                        Merchant Package Handover • Order #{otpModalJob.orderId?.slice(0, 8) || otpModalJob.id.slice(0, 8)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpModalJob(null);
                      setOtpInput("");
                      setOtpError(null);
                      setOtpEmailStatus({ state: "idle" });
                    }}
                    className="p-2 rounded-xl text-slate-600 dark:text-zinc-300 hover:text-slate-600 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed font-medium">
                  Ask the merchant for their <strong>6-digit Handover PIN</strong> shown on their Seller Dashboard for this order, or check your courier email. Entering this PIN confirms you have collected the physical package from the seller.
                </p>

                {otpEmailStatus.state !== "idle" && otpEmailStatus.text && (
                  <div
                    className={cn(
                      "p-3 rounded-xl text-xs font-semibold flex items-center gap-2 border",
                      otpEmailStatus.state === "sending" &&
                        "bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/50 text-blue-700 dark:text-blue-300",
                      otpEmailStatus.state === "sent" &&
                        "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300",
                      otpEmailStatus.state === "error" &&
                        "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-700 dark:text-amber-300"
                    )}
                  >
                    {otpEmailStatus.state === "sending" ? (
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                    ) : otpEmailStatus.state === "sent" ? (
                      <Mail className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{otpEmailStatus.text}</span>
                  </div>
                )}

                {otpError && (
                  <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-xl text-red-600 dark:text-red-400 text-xs font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{otpError}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-zinc-300">
                    Enter Seller&apos;s 6-Digit Handover PIN
                  </label>
                  <input
                    type="text"
                    maxLength={10}
                    value={otpInput}
                    onChange={(e) => {
                      setOtpInput(e.target.value.toUpperCase());
                      setOtpError(null);
                    }}
                    placeholder="e.g. 123456"
                    className="w-full h-14 text-center font-mono text-2xl font-black tracking-widest bg-slate-50 dark:bg-zinc-950 border-2 rounded-2xl text-slate-900 dark:text-white placeholder:text-slate-600 dark:text-zinc-300 outline-none uppercase transition-all border-purple-300 dark:border-purple-700 focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20"
                  />
                </div>

                <div className="flex flex-col gap-2 pt-2">
                  <button
                    type="button"
                    disabled={verifyingOtp || !otpInput.trim()}
                    onClick={() => handleVerifyCourierOtp()}
                    className="w-full h-12 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-md bg-purple-600 hover:bg-purple-700 shadow-purple-600/20"
                  >
                    {verifyingOtp ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                    Verify Handover PIN &amp; Collect Product
                  </button>
                </div>
              </motion.div>
            </div>
          )}
          {/* Delete Company Confirmation Modal */}
          {showDeleteCompanyModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                className="bg-white dark:bg-zinc-900 border border-red-200 dark:border-red-900/50 rounded-3xl p-5 sm:p-8 max-w-md w-full max-h-[90vh] overflow-y-auto shadow-2xl space-y-5"
              >
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900 dark:text-white">
                      Delete Logistics Company?
                    </h3>
                    <p className="text-xs text-slate-700 dark:text-zinc-200 dark:text-zinc-400">
                      This action cannot be undone.
                    </p>
                  </div>
                </div>

                <div className="p-3.5 bg-red-50 dark:bg-red-950/30 rounded-2xl border border-red-200/80 dark:border-red-900/40 text-xs text-red-700 dark:text-red-300 leading-relaxed space-y-2">
                  <p>
                    Are you sure you want to delete <strong>{companyProfile?.companyName || "your logistics company"}</strong>?
                  </p>
                  <p>
                    All company profiles, active routes, pricing configurations, and delivery credentials will be permanently purged from the platform and removed from merchant logistics options.
                  </p>
                </div>

                {deleteCompanyError && (
                  <div className="p-3 bg-red-100 dark:bg-red-950/60 rounded-xl text-red-700 dark:text-red-300 text-xs font-semibold">
                    {deleteCompanyError}
                  </div>
                )}

                <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                  <button
                    type="button"
                    disabled={deleteCompanyLoading}
                    onClick={() => {
                      setShowDeleteCompanyModal(false);
                      setDeleteCompanyError("");
                    }}
                    className="w-full sm:flex-1 min-h-[44px] h-11 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-300 rounded-xl font-bold text-xs transition-all cursor-pointer border-none"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deleteCompanyLoading}
                    onClick={handleDeleteCompanyAccount}
                    className="w-full sm:flex-1 min-h-[44px] h-11 bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-md shadow-red-600/20 border-none"
                  >
                    {deleteCompanyLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Deleting...
                      </>
                    ) : (
                      <>
                        <Trash2 className="w-4 h-4" /> Yes, Delete
                      </>
                    )}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Terms & Conditions Modal */}
        {showTermsModal && (
          <div className="fixed inset-0 z-[220] overflow-y-auto bg-white dark:bg-white">
            <TermsAndConditions onBack={() => setShowTermsModal(false)} />
          </div>
        )}

        {/* Auth Error Popup Modal */}
        {errorPopup && (
          <AuthErrorModal
            isOpen={errorPopup.isOpen}
            onClose={() => setErrorPopup(null)}
            type={errorPopup.type}
            title={errorPopup.title}
            message={errorPopup.message}
            email={errorPopup.email}
            primaryActionLabel={errorPopup.primaryActionLabel}
            onPrimaryAction={errorPopup.onPrimaryAction}
            secondaryActionLabel={errorPopup.secondaryActionLabel}
            onSecondaryAction={errorPopup.onSecondaryAction}
          />
        )}
      </div>
    </div>
  );
}
