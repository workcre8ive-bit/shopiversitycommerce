import React from "react";
import { resolveSafeImageSrc, handleSafeImageError, buildAvatarFallbackSvg } from "../lib/imageFallback";
import { db } from "../firebase";
import { doc, updateDoc, collection, query, where, getDocs, deleteDoc, onSnapshot, orderBy, addDoc, limit } from "firebase/firestore";
import { UserProfile } from "../types";
import { NIGERIAN_CAMPUSES } from "../constants/campuses";
import { SCHOOL_TYPES, NIGERIAN_SCHOOLS } from "../constants/schools";
import { NIGERIAN_STATES, STATE_CITIES } from "../constants/locations";
import { scanPublicFieldsForContactInfo, PUBLIC_CONTACT_POLICY_ERROR } from "../lib/contentFilter";
import { calculateVendorProfileProgress, isUserAccountProfileVerified } from "../utils/vendorVerification";
import { 
  User, 
  MessageCircle, 
  Save, 
  Loader2, 
  Upload,
  MapPin,
  Trash2,
  LogOut,
  Moon,
  Camera,
  CreditCard,
  Building,
  Hash,
  UserCheck,
  Settings,
  CheckCircle,
  CheckCircle2,
  Navigation,
  Globe,
  Phone,
  Search,
  ChevronDown,
  AlertCircle,
  ShieldCheck,
  ShieldAlert,
  Shield,
  Wallet,
  ChevronLeft,
  School,
  AtSign,
  Sparkles,
  ArrowLeft,
  ExternalLink,
  Scan,
  ScanLine,
  Edit2,
  Check,
  Mail,
  Bell
} from "lucide-react";
import { handleFirestoreError, isFirestoreQuotaError, notifyFirestoreQuotaExceeded, OperationType, getFirestoreErrorMessage } from "../lib/firebase-errors";
import { compressImage } from "../lib/imageUtils";
import { auth } from "../firebase";
import { deleteUser, signOut } from "firebase/auth";
import { cascadeDeleteUserAccount, generateSmartUsername } from "../utils/accountCleanup";
import { triggerTemplatedEmail, syncProfileCompletionForReminders } from "../utils/orderEmailNotifications";
import { cn } from "../lib/utils";
import { motion, AnimatePresence } from "motion/react";

const FALLBACK_BANKS = [
  { name: "Access Bank", code: "044" },
  { name: "Guaranty Trust Bank", code: "058" },
  { name: "Zenith Bank", code: "057" },
  { name: "United Bank for Africa", code: "033" },
  { name: "First Bank of Nigeria", code: "011" },
  { name: "Union Bank of Nigeria", code: "032" },
  { name: "Sterling Bank", code: "232" },
  { name: "Wema Bank", code: "035" },
  { name: "Fidelity Bank", code: "070" },
  { name: "Polaris Bank", code: "076" },
  { name: "Stanbic IBTC Bank", code: "221" },
  { name: "Keystone Bank", code: "082" },
  { name: "Ecobank Nigeria", code: "050" },
  { name: "First City Monument Bank", code: "214" },
  { name: "Jaiz Bank", code: "301" },
  { name: "Providus Bank", code: "101" },
  { name: "TAJ Bank", code: "302" },
  { name: "Globus Bank", code: "103" },
  { name: "OPay Digital Services Limited (OPay)", code: "999992" },
  { name: "OPay Digital Services (OPay)", code: "999992" },
  { name: "PalmPay", code: "999991" },
  { name: "Kuda Bank", code: "50211" },
  { name: "Moniepoint MFB", code: "50515" },
  { name: "Moniepoint Microfinance Bank", code: "50515" },
  { name: "VFD Microfinance Bank", code: "566" },
  { name: "Other", code: "other" }
];

interface ProfileSettingsProps {
  user: UserProfile;
  onBack?: () => void;
  activeRole?: "buyer" | "seller";
}

export default function ProfileSettings({ user, onBack, activeRole }: ProfileSettingsProps) {
  const displayRole = activeRole || user.role || "buyer";
  const [fullName, setFullName] = React.useState(user.displayName);
  const [username, setUsername] = React.useState(user.username || "");
  const [businessName, setBusinessName] = React.useState(user.businessName || user.storefrontSettings?.businessName || "");
  const [location, setLocation] = React.useState(user.location || "");
  const [schoolType, setSchoolType] = React.useState(user.schoolType || "");
  const [schoolName, setSchoolName] = React.useState(user.schoolName || "");
  const [country, setCountry] = React.useState(user.country || "Nigeria");
  const [state, setState] = React.useState(user.state || "");
  const [city, setCity] = React.useState(user.city || "");
  const [stateSearch, setStateSearch] = React.useState("");
  const [isStateDropdownOpen, setIsStateDropdownOpen] = React.useState(false);
  const [citySearch, setCitySearch] = React.useState("");
  const [isCityDropdownOpen, setIsCityDropdownOpen] = React.useState(false);
  const [deliveryAddress, setDeliveryAddress] = React.useState(user.deliveryAddress || "");
  const [deliveryLocations, setDeliveryLocations] = React.useState(user.deliveryLocations || "");
  const [businessPhone, setBusinessPhone] = React.useState(user.businessPhoneNumber || "");
  const [phonePrefix, setPhonePrefix] = React.useState("+234");
  const [gender, setGender] = React.useState(user.gender || "");
  const [photoURL, setPhotoURL] = React.useState(user.photoURL || "");
  const [activeSection, setActiveSection] = React.useState<"personal" | "campus" | "payment" | "security">("personal");

  React.useEffect(() => {
    if (displayRole === "buyer" && activeSection === "payment") {
      setActiveSection("personal");
    }
  }, [displayRole, activeSection]);
  
  const prevUserRef = React.useRef(user);
  
  React.useEffect(() => {
    const prev = prevUserRef.current;
    
    if (user.uid !== prev.uid) {
      setFullName(user.displayName);
      setUsername(user.username || "");
      setBusinessName(user.businessName || user.storefrontSettings?.businessName || "");
      setLocation(user.location || "");
      setSchoolType(user.schoolType || "");
      setSchoolName(user.schoolName || "");
      setCountry(user.country || "Nigeria");
      setState(user.state || "");
      setCity(user.city || "");
      setDeliveryAddress(user.deliveryAddress || "");
      setDeliveryLocations(user.deliveryLocations || "");
      setBusinessPhone(user.businessPhoneNumber || "");
      setGender(user.gender || "");
      setPhotoURL(user.photoURL || "");

      // Bank details fallback check
      let initialBank = user.bankDetails;
      if ((!initialBank?.accountNumber || !initialBank?.bankName) && user?.uid) {
        try {
          const cached = localStorage.getItem(`shopiversity_bank_details_${user.uid}`);
          if (cached) initialBank = JSON.parse(cached);
        } catch (e) {}
      }

      setBankName(initialBank?.bankName || "");
      setAccountNumber(initialBank?.accountNumber || "");
      setAccountName(initialBank?.accountName || "");
      setBankCode(initialBank?.bankCode || "");
      setSubaccountCode(user.subaccountCode || initialBank?.subaccountCode || "");
      setRecipientCode(user.recipientCode || initialBank?.recipientCode || "");
      setIsAccountVerified(!!initialBank?.accountName && !!(user.subaccountCode || initialBank?.subaccountCode));
      setBankVerificationError("");
    } else {
      if (user.displayName !== prev.displayName) setFullName(user.displayName);
      if (user.username !== prev.username) setUsername(user.username || "");
      if (user.businessName !== prev.businessName || user.storefrontSettings?.businessName !== prev.storefrontSettings?.businessName) {
        setBusinessName(user.businessName || user.storefrontSettings?.businessName || "");
      }
      if (user.location !== prev.location) setLocation(user.location || "");
      if (user.schoolType !== prev.schoolType) setSchoolType(user.schoolType || "");
      if (user.schoolName !== prev.schoolName) setSchoolName(user.schoolName || "");
      if (user.country !== prev.country) setCountry(user.country || "Nigeria");
      if (user.state !== prev.state) setState(user.state || "");
      if (user.city !== prev.city) setCity(user.city || "");
      if (user.deliveryAddress !== prev.deliveryAddress) setDeliveryAddress(user.deliveryAddress || "");
      if (user.deliveryLocations !== prev.deliveryLocations) setDeliveryLocations(user.deliveryLocations || "");
      if (user.businessPhoneNumber !== prev.businessPhoneNumber) setBusinessPhone(user.businessPhoneNumber || "");
      if (user.gender !== prev.gender) setGender(user.gender || "");
      if (user.photoURL !== prev.photoURL) setPhotoURL(user.photoURL || "");
      if (user.verificationIdUrl !== prev.verificationIdUrl) {
        setVerificationIdUrl(user.verificationIdUrl || "");
        if (user.verificationIdUrl) {
          setIdVerificationSuccess(true);
        }
      }
      
      if (user.bankDetails?.bankName !== prev.bankDetails?.bankName) setBankName(user.bankDetails?.bankName || "");
      if (user.bankDetails?.accountNumber !== prev.bankDetails?.accountNumber) setAccountNumber(user.bankDetails?.accountNumber || "");
      if (user.bankDetails?.accountName !== prev.bankDetails?.accountName) setAccountName(user.bankDetails?.accountName || "");
      if (user.bankDetails?.bankCode !== prev.bankDetails?.bankCode) setBankCode(user.bankDetails?.bankCode || "");
      if (user.subaccountCode !== prev.subaccountCode) setSubaccountCode(user.subaccountCode || "");
      if (user.recipientCode !== prev.recipientCode) setRecipientCode(user.recipientCode || "");
    }
    
    prevUserRef.current = user;
  }, [user]);

  const [schoolSearch, setSchoolSearch] = React.useState("");
  const [isSchoolDropdownOpen, setIsSchoolDropdownOpen] = React.useState(false);
  
  // Seller Payment
  const [bankName, setBankName] = React.useState(user.bankDetails?.bankName || "");
  const [customBankName, setCustomBankName] = React.useState("");
  const [accountNumber, setAccountNumber] = React.useState(user.bankDetails?.accountNumber || "");
  const [accountName, setAccountName] = React.useState(user.bankDetails?.accountName || "");
  const [bankCode, setBankCode] = React.useState(user.bankDetails?.bankCode || "");
  const [subaccountCode, setSubaccountCode] = React.useState(user.subaccountCode || user.bankDetails?.subaccountCode || "");
  const [recipientCode, setRecipientCode] = React.useState(user.recipientCode || user.bankDetails?.recipientCode || "");
  const [isAccountVerified, setIsAccountVerified] = React.useState(!!user.bankDetails?.accountName && !!(user.subaccountCode || user.bankDetails?.subaccountCode));
  const [bankVerificationError, setBankVerificationError] = React.useState("");

  const [showPaystackInfo, setShowPaystackInfo] = React.useState(false);
  const [banks, setBanks] = React.useState<{ name: string; code: string }[]>(FALLBACK_BANKS);
  const [bankSearchQuery, setBankSearchQuery] = React.useState("");
  const [isBankDropdownOpen, setIsBankDropdownOpen] = React.useState(false);
  const [isVerifying, setIsVerifying] = React.useState(false);

  // Email & Notification Preferences (Transactional Always Active vs Marketing Opt-In)
  const [emailPrefs, setEmailPrefs] = React.useState({
    marketingOptIn: true,
    abandonedCartReminders: true,
    wishlistAlerts: true,
    promotionsAndDiscounts: true,
    weeklyReports: true,
    monthlyReports: true,
    unsubscribedAllMarketing: false
  });
  const [savingEmailPrefs, setSavingEmailPrefs] = React.useState(false);
  const [emailPrefsSaved, setEmailPrefsSaved] = React.useState(false);

  React.useEffect(() => {
    if (!user?.email && !user?.uid) return;
    const qs = new URLSearchParams();
    if (user.email) qs.set("email", user.email);
    if (user.uid) qs.set("userId", user.uid);
    fetch(`/api/emails/preferences?${qs.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (data?.success && data.preferences) {
          setEmailPrefs((prev) => ({ ...prev, ...data.preferences }));
        }
      })
      .catch(() => {});
  }, [user?.email, user?.uid]);

  const handleSaveEmailPreferences = async (nextPrefs: typeof emailPrefs) => {
    setEmailPrefs(nextPrefs);
    setSavingEmailPrefs(true);
    setEmailPrefsSaved(false);
    try {
      await fetch("/api/emails/preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: user.email,
          userId: user.uid,
          ...nextPrefs
        })
      });
      setEmailPrefsSaved(true);
      setTimeout(() => setEmailPrefsSaved(false), 3000);
    } catch (err) {
      console.warn("Unable to save email preferences:", err);
    } finally {
      setSavingEmailPrefs(false);
    }
  };
  
  // ID Verification
  const [isVerifyingId, setIsVerifyingId] = React.useState(false);
  const [idVerificationError, setIdVerificationError] = React.useState("");
  const [verificationIdUrl, setVerificationIdUrl] = React.useState(user.verificationIdUrl || "");
  const [idVerificationSuccess, setIdVerificationSuccess] = React.useState(
    Boolean(user.verificationIdUrl || user.faceVerificationUrl || user.idNumber)
  );

  // Enhanced Verification fields
  const [idType, setIdType] = React.useState<string>(user.idType || "National Identity Card / NIN Slip");
  const [idNumber, setIdNumber] = React.useState<string>(user.idNumber || "");
  const [verificationMethod, setVerificationMethod] = React.useState<"government_id" | "face_id">(
    (user.verificationMethod as "government_id" | "face_id") || "government_id"
  );
  const [faceVerificationUrl, setFaceVerificationUrl] = React.useState<string>(user.faceVerificationUrl || "");
  const [isCameraActive, setIsCameraActive] = React.useState<boolean>(false);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);

  // Restore cached verification from localStorage on mount
  React.useEffect(() => {
    if (user.uid) {
      try {
        const cached = localStorage.getItem(`shopiversity_verification_${user.uid}`);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed.idType) setIdType(parsed.idType);
          if (parsed.idNumber) setIdNumber(parsed.idNumber);
          if (parsed.verificationMethod) setVerificationMethod(parsed.verificationMethod);
          if (parsed.verificationIdUrl && !verificationIdUrl) {
            setVerificationIdUrl(parsed.verificationIdUrl);
            setIdVerificationSuccess(true);
          }
        }
      } catch (e) {
        console.error("Failed to restore cached verification", e);
      }
    }
  }, [user.uid]);

  const startCamera = async () => {
    try {
      setIdVerificationError("");

      if (!navigator?.mediaDevices?.getUserMedia) {
        setIsCameraActive(false);
        setIdVerificationError("Live camera streaming is not supported on this browser or environment. Please upload a selfie photo directly.");
        return;
      }

      setIsCameraActive(true);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch((playErr) => {
          console.warn("[Face ID Video Play Notice]:", playErr);
        });
      }
    } catch (err: any) {
      console.warn("[Face ID Camera Notice] Camera access error:", err?.message || err);
      setIsCameraActive(false);
      if (err?.name === "NotAllowedError" || err?.message?.includes("Permission") || err?.name === "PermissionDeniedError") {
        setIdVerificationError("Camera permission was denied. Please allow camera access in your browser or tap 'Upload Selfie Photo' below.");
      } else if (err?.name === "NotFoundError" || err?.name === "DevicesNotFoundError") {
        setIdVerificationError("No camera device found. Please tap 'Upload Selfie Photo' below to complete Face ID verification.");
      } else {
        setIdVerificationError("Unable to access camera for Face ID. Please allow camera permissions or upload a facial photo.");
      }
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setIsCameraActive(false);
  };

  const captureFaceSnapshot = async () => {
    if (!fullName || !fullName.trim()) {
      alert("Please enter your full name first before performing Face ID verification.");
      return;
    }

    if (!videoRef.current) return;

    try {
      setIsVerifyingId(true);
      setIdVerificationError("");

      const canvas = document.createElement("canvas");
      canvas.width = videoRef.current.videoWidth || 640;
      canvas.height = videoRef.current.videoHeight || 480;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
        const base64 = canvas.toDataURL("image/jpeg", 0.85);

        // Stop camera stream after snapshot
        stopCamera();

        // Send to server Gemini Face Verification
        const response = await fetch("/api/gemini/verify-face", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            faceImageBase64: base64,
            fullName,
            schoolName
          })
        });

        const result = await response.json();
        if (result.matches) {
          setVerificationIdUrl(base64);
          setFaceVerificationUrl(base64);
          setVerificationMethod("face_id");
          setIdVerificationError("");
          setIdVerificationSuccess(true);
        } else {
          setIdVerificationError(result.reason || "Face verification failed. Please align your face inside the frame and ensure good lighting.");
          setIdVerificationSuccess(false);
        }
      }
    } catch (err: any) {
      console.error("Face capture error:", err);
      setIdVerificationError("Failed to process face verification. Please try again.");
    } finally {
      setIsVerifyingId(false);
    }
  };

  // Document Camera Scanner for Government/Student ID
  const [isIdDocCameraActive, setIsIdDocCameraActive] = React.useState(false);
  const idDocVideoRef = React.useRef<HTMLVideoElement | null>(null);
  const idDocStreamRef = React.useRef<MediaStream | null>(null);

  const startIdDocCamera = async () => {
    try {
      setIdVerificationError("");
      if (!navigator?.mediaDevices?.getUserMedia) {
        setIsIdDocCameraActive(false);
        setIdVerificationError("Live camera document scanning is not supported on this device/browser. Please upload your document photo directly.");
        return;
      }

      setIsIdDocCameraActive(true);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      idDocStreamRef.current = stream;
      if (idDocVideoRef.current) {
        idDocVideoRef.current.srcObject = stream;
        idDocVideoRef.current.play().catch((e) => console.warn("ID scan play error:", e));
      }
    } catch (err: any) {
      console.warn("ID Doc camera access notice:", err);
      setIsIdDocCameraActive(false);
      setIdVerificationError("Could not access camera for document scanning. Please grant camera permission or use the file upload option.");
    }
  };

  const stopIdDocCamera = () => {
    if (idDocStreamRef.current) {
      idDocStreamRef.current.getTracks().forEach(track => track.stop());
      idDocStreamRef.current = null;
    }
    setIsIdDocCameraActive(false);
  };

  const captureIdDocSnapshot = async () => {
    if (!fullName || !fullName.trim()) {
      alert("Please enter your full name first before scanning your ID.");
      return;
    }

    if (!idDocVideoRef.current) return;

    try {
      setIsVerifyingId(true);
      setIdVerificationError("");

      const canvas = document.createElement("canvas");
      canvas.width = idDocVideoRef.current.videoWidth || 1280;
      canvas.height = idDocVideoRef.current.videoHeight || 720;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas context failed");
      ctx.drawImage(idDocVideoRef.current, 0, 0, canvas.width, canvas.height);
      const base64 = canvas.toDataURL("image/jpeg", 0.88);

      stopIdDocCamera();

      // Send to server Gemini ID Verification
      const response = await fetch("/api/gemini/verify-id", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: base64,
          fullName,
          idType,
          idNumber,
          schoolName,
          state,
          city
        })
      });

      const result = await response.json();
      if (result.matches) {
        setVerificationIdUrl(base64);
        setVerificationMethod("government_id");
        setIdVerificationError("");
        setIdVerificationSuccess(true);
      } else {
        setIdVerificationError(result.reason || "Unable to verify document. Ensure your card is centered, legible, and not blurry, or try uploading a high-res photo.");
        setVerificationIdUrl("");
        setIdVerificationSuccess(false);
      }
    } catch (err: any) {
      console.error("ID capture scan error:", err);
      setIdVerificationError("Failed to process ID document scan. Please try again or upload a photo.");
    } finally {
      setIsVerifyingId(false);
    }
  };

  const [earnings, setEarnings] = React.useState(0);
  const [pendingEarnings, setPendingEarnings] = React.useState(0);
  const [payoutRequests, setPayoutRequests] = React.useState<any[]>([]);

  React.useEffect(() => {
    const fetchBanks = async () => {
      try {
        const res = await fetch("/api/paystack/banks");
        if (!res.ok) {
          const text = await res.text();
          console.error(`Bank fetch failed with status ${res.status}: ${text.substring(0, 100)}...`);
          return;
        }
        const data = await res.json();
        if (data.status) {
          setBanks(data.data);
        }
      } catch (err) {
        console.error("Failed to fetch banks", err);
      }
    };
    fetchBanks();
  }, []);

  React.useEffect(() => {
    if (user.role === 'seller') {
      const ordersQuery = query(collection(db, "orders"), where("sellerId", "==", user.uid), where("status", "==", "delivered"), limit(100));
      const unsubscribeOrders = onSnapshot(ordersQuery, (snapshot) => {
        const total = snapshot.docs.reduce((acc, doc) => acc + (doc.data().sellerEarnings || 0), 0);
        setEarnings(total);
      }, (error) => {
        if (isFirestoreQuotaError(error)) {
          notifyFirestoreQuotaExceeded("orders");
          return;
        }
        console.warn("Profile settings orders subscription notice:", error);
      });

      const payoutsQuery = query(collection(db, "payoutRequests"), where("sellerId", "==", user.uid), orderBy("createdAt", "desc"), limit(50));
      const unsubscribePayouts = onSnapshot(payoutsQuery, (snapshot) => {
        const payouts = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setPayoutRequests(payouts);
      }, (error) => {
        if (isFirestoreQuotaError(error)) {
          notifyFirestoreQuotaExceeded("payoutRequests");
          return;
        }
        console.warn("Profile settings payouts subscription notice:", error);
      });

      const pendingOrdersQuery = query(collection(db, "orders"), where("sellerId", "==", user.uid), where("status", "==", "pending"), limit(100));
      const unsubscribePending = onSnapshot(pendingOrdersQuery, (snapshot) => {
        const total = snapshot.docs.reduce((acc, doc) => acc + (doc.data().sellerEarnings || 0), 0);
        setPendingEarnings(total);
      }, (error) => {
        if (isFirestoreQuotaError(error)) {
          notifyFirestoreQuotaExceeded("orders/pending");
          return;
        }
        console.warn("Profile settings pending earnings subscription notice:", error);
      });

      return () => {
        unsubscribeOrders();
        unsubscribePayouts();
        unsubscribePending();
      };
    }
  }, [user.uid, user.role]);

  const availableBalance = earnings - payoutRequests.reduce((acc, p) => (p.status !== 'rejected' ? acc + p.amount : acc), 0);

  const PHONE_PREFIXES = [
    { code: "+234", country: "Nigeria" },
    { code: "+1", country: "USA/Canada" },
    { code: "+44", country: "UK" },
    { code: "+233", country: "Ghana" },
    { code: "+254", country: "Kenya" },
    { code: "+27", country: "South Africa" }
  ];

  const bankDetailsRef = React.useRef<HTMLDivElement>(null);
  const [isSavingBank, setIsSavingBank] = React.useState(false);
  const [bankSaveSuccess, setBankSaveSuccess] = React.useState(false);

  const [isEditingBank, setIsEditingBank] = React.useState(!user.bankDetails?.accountNumber);

  const handleSaveBankDetailsDirectly = async () => {
    const selectedBankName = bankName === "Other" ? customBankName : bankName;
    if (!selectedBankName) {
      setBankVerificationError("Please select or enter your bank name.");
      alert("Please select or enter your bank name.");
      return;
    }
    const cleanAccount = accountNumber.trim().replace(/\D/g, '');
    if (cleanAccount.length !== 10) {
      setBankVerificationError("Nigerian bank account number must be exactly 10 digits.");
      alert("Nigerian bank account number must be exactly 10 digits.");
      return;
    }
    if (!accountName || !accountName.trim()) {
      setBankVerificationError("Please verify your account number first to get your verified account name.");
      alert("Please verify your account number first to get your verified account name.");
      return;
    }

    setIsSavingBank(true);
    setBankVerificationError("");
    try {
      let effectiveCode = bankCode;
      if (!effectiveCode || effectiveCode === "other") {
        const found = banks.find(b => b.name.toLowerCase() === selectedBankName.toLowerCase());
        effectiveCode = found?.code || "";
      }
      if (!effectiveCode) {
        const bNorm = selectedBankName.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (bNorm.includes("opay")) effectiveCode = "999992";
        else if (bNorm.includes("palmpay")) effectiveCode = "999991";
        else if (bNorm.includes("moniepoint")) effectiveCode = "50515";
        else if (bNorm.includes("kuda")) effectiveCode = "50211";
        else if (bNorm.includes("gtbank") || bNorm.includes("guaranty")) effectiveCode = "058";
        else if (bNorm.includes("zenith")) effectiveCode = "057";
        else if (bNorm.includes("access")) effectiveCode = "044";
        else if (bNorm.includes("uba")) effectiveCode = "033";
        else if (bNorm.includes("firstbank")) effectiveCode = "011";
      }

      if (effectiveCode) setBankCode(effectiveCode);

      const bankDetailsData = {
        bankName: selectedBankName,
        bankCode: effectiveCode || "",
        accountNumber: cleanAccount,
        accountName: accountName.trim(),
        verifiedAt: new Date().toISOString()
      };

      if (user?.uid) {
        // Save directly to Firestore users collection
        const userRef = doc(db, "users", user.uid);
        await updateDoc(userRef, {
          bankDetails: bankDetailsData,
          updatedAt: new Date().toISOString()
        });

        // Persist in localStorage for instant access
        try {
          localStorage.setItem(`shopiversity_bank_details_${user.uid}`, JSON.stringify(bankDetailsData));
        } catch (e) {
          console.error("Error saving bank details to localStorage:", e);
        }
      }

      setIsAccountVerified(true);
      setIsEditingBank(false);
      setBankSaveSuccess(true);
      setTimeout(() => setBankSaveSuccess(false), 4000);
    } catch (err: any) {
      console.error("Error saving bank details:", err);
      setBankVerificationError(err.message || "Failed to save bank details.");
      alert(err.message || "Failed to save bank details. Please check your bank and account number.");
    } finally {
      setIsSavingBank(false);
    }
  };

  const handleVerifyAccount = async () => {
    const selectedBank = bankName === "Other" ? customBankName : bankName;
    if (!selectedBank) {
      setBankVerificationError("Please select a bank first.");
      alert("Please select a bank first.");
      return;
    }

    const cleanAccount = accountNumber.trim().replace(/\D/g, '');
    if (cleanAccount.length !== 10) {
      setBankVerificationError("Nigerian bank account number must be exactly 10 digits.");
      alert("Nigerian bank account number must be exactly 10 digits.");
      return;
    }
    
    setIsVerifying(true);
    setBankVerificationError("");
    try {
      let effectiveCode = bankCode;
      if (!effectiveCode || effectiveCode === "other") {
        const found = banks.find(b => b.name.toLowerCase() === selectedBank.toLowerCase());
        effectiveCode = found?.code || "";
      }
      if (!effectiveCode) {
        const bNorm = selectedBank.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (bNorm.includes("opay")) effectiveCode = "999992";
        else if (bNorm.includes("palmpay")) effectiveCode = "999991";
        else if (bNorm.includes("moniepoint")) effectiveCode = "50515";
        else if (bNorm.includes("kuda")) effectiveCode = "50211";
        else if (bNorm.includes("gtbank") || bNorm.includes("guaranty")) effectiveCode = "058";
        else if (bNorm.includes("zenith")) effectiveCode = "057";
        else if (bNorm.includes("access")) effectiveCode = "044";
        else if (bNorm.includes("uba")) effectiveCode = "033";
        else if (bNorm.includes("firstbank")) effectiveCode = "011";
      }

      if (!effectiveCode) {
        setBankVerificationError("Could not determine bank code. Please select your bank from the list.");
        return;
      }

      setBankCode(effectiveCode);

      const res = await fetch(`/api/paystack/resolve-bank/${effectiveCode}/${cleanAccount}`);
      const data = await res.json();
      
      if (res.ok && data.status && data.data?.account_name) {
        setAccountName(data.data.account_name);
        setIsAccountVerified(true);
        setBankVerificationError("");
      } else {
        setAccountName("");
        setIsAccountVerified(false);
        const errMsg = data.message || "Could not resolve account name. Please verify that your account number matches the selected bank.";
        setBankVerificationError(errMsg);
      }
    } catch (err: any) {
      setAccountName("");
      setIsAccountVerified(false);
      setBankVerificationError("Network error while verifying account. Please check your internet connection.");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleRequestPayout = async () => {
    if (availableBalance < 1000) {
      alert("Minimum payout amount is ₦1,000");
      return;
    }
    const currentBank = user.bankDetails || {
      bankName: bankName === "Other" ? customBankName : bankName,
      accountNumber,
      accountName
    };
    if (!currentBank.accountNumber) {
      alert("Please enter and save your bank details first.");
      return;
    }

    try {
      await addDoc(collection(db, "payoutRequests"), {
        sellerId: user.uid,
        amount: availableBalance,
        status: "pending",
        bankDetails: currentBank,
        createdAt: new Date().toISOString()
      });
      void triggerTemplatedEmail({
        templateId: "seller_payout_requested",
        recipientEmail: user.email,
        recipientUserId: user.uid,
        recipientRole: "seller",
        variables: {
          seller_name: fullName || user.displayName || "Campus Merchant",
          store_name: businessName || user.businessName || user.displayName || "Your Store",
          payout_id: `PAY-${Date.now().toString().slice(-6)}`,
          payout_amount: `NGN ${availableBalance.toLocaleString()}`,
          bank_account: `${currentBank.bankName || "Bank"} (${currentBank.accountNumber ? `••••${String(currentBank.accountNumber).slice(-4)}` : "On File"})`
        },
        idempotencyKey: `payout_req_${user.uid}_${Math.floor(Date.now() / 60000)}`
      });
      alert("Payout request submitted successfully!");
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, "payoutRequests");
    }
  };

  const [loading, setLoading] = React.useState(false);
  const [success, setSuccess] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [hibernateLoading, setHibernateLoading] = React.useState(false);
  const [deleteLoading, setDeleteLoading] = React.useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = React.useState(false);
  const [showHibernateConfirm, setShowHibernateConfirm] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState("");
  const [hibernateDuration, setHibernateDuration] = React.useState("0");

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      try {
        const base64 = await compressImage(file, 400, 400, 0.6);
        setPhotoURL(base64);
      } catch (error) {
        console.error("Error compressing photo:", error);
      }
    }
  };

  const handleIdUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!fullName || !fullName.trim()) {
        alert("Please enter your full name first so we can verify it against your ID.");
        return;
      }
      
      setIsVerifyingId(true);
      setIdVerificationError("");
      try {
        const base64 = await compressImage(file, 1200, 1200, 0.88);
        
        // Gemini Verification via Server Endpoint
        const response = await fetch("/api/gemini/verify-id", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageBase64: base64,
            fullName,
            idType,
            idNumber,
            schoolName,
            state,
            city
          })
        });

        const result = await response.json();
        if (result.matches) {
          setVerificationIdUrl(base64);
          setVerificationMethod("government_id");
          setIdVerificationError("");
          setIdVerificationSuccess(true);
        } else {
          setIdVerificationError(result.reason || "Unable to verify document. If Government ID does not work, try the Face ID option below!");
          setVerificationIdUrl("");
          setIdVerificationSuccess(false);
        }
      } catch (error: any) {
        console.error("ID verification error:", error);
        setIdVerificationError("Failed to process ID photo. Please upload a clear image of your document or switch to Face ID.");
      } finally {
        setIsVerifyingId(false);
      }
    }
  };

  const [showCongratsModal, setShowCongratsModal] = React.useState(false);
  const [showSaveSuccessModal, setShowSaveSuccessModal] = React.useState(false);

  const handleRemoveId = async () => {
    if (!verificationIdUrl) return;
    
    if (confirm("Are you sure you want to remove your ID? This will unverify your account and may restrict your access to buy or sell.")) {
      try {
        setLoading(true);
        const updateData: any = {
          verificationIdUrl: "",
          isVerified: false,
          profileCompleted: false,
          updatedAt: new Date().toISOString()
        };
        
        await updateDoc(doc(db, "users", user.uid), updateData);
        setVerificationIdUrl("");
        setIdVerificationSuccess(false);
        alert("ID removed successfully. Your account is now unverified.");
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
      } finally {
        setLoading(false);
      }
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(false);
    
    // Check if profile was incomplete before this update
    const wasIncomplete = !user.schoolName || !user.state || !user.city || (user.role !== "seller" && !user.deliveryAddress) || (user.role !== "buyer" && !user.verificationIdUrl);
    
    try {
      const publicFieldCheck = scanPublicFieldsForContactInfo({
        "Business / Store Name": businessName,
        "Full Name": fullName,
        "Username": username
      });
      if (publicFieldCheck.isBlocked) {
        throw new Error(`${PUBLIC_CONTACT_POLICY_ERROR} (${publicFieldCheck.reason || "Contact or social info detected."})`);
      }

      if (businessPhone.trim() && (phonePrefix === "+234" || country.toLowerCase() === "nigeria")) {
        const cleanBp = businessPhone.trim().replace(/\D/g, "");
        if (cleanBp.startsWith("0")) {
          if (cleanBp.length !== 11) {
            throw new Error("Nigerian business phone number starting with 0 must be 11 digits (e.g. 08012345678).");
          } else if (!/^0[789]\d{9}$/.test(cleanBp)) {
            throw new Error("Please enter a valid Nigerian business phone number (e.g. 080..., 070..., 090...).");
          }
        } else {
          if (cleanBp.length !== 10) {
            throw new Error("Nigerian business phone number without 0 must be 10 digits (e.g. 8012345678).");
          } else if (!/^[789]\d{9}$/.test(cleanBp)) {
            throw new Error("Please enter a valid Nigerian business phone number (e.g. 80..., 70..., 90...).");
          }
        }
      }
      
      const chosenBankForComplete = bankName === "Other" ? customBankName : bankName;
      const cleanAccForComplete = accountNumber.trim().replace(/\D/g, "");
      const hasSellerLocationComplete = Boolean(schoolName && state && city);
      const hasSellerIdentityComplete = Boolean(verificationIdUrl || faceVerificationUrl || idNumber || idVerificationSuccess);
      const isNowComplete = displayRole === "seller"
        ? Boolean(
            (businessName?.trim() || fullName?.trim()) &&
            businessPhone.trim().length >= 8 &&
            hasSellerLocationComplete &&
            chosenBankForComplete &&
            cleanAccForComplete.length === 10 &&
            hasSellerIdentityComplete
          )
        : Boolean(
            fullName?.trim() &&
            username?.trim() &&
            schoolName &&
            state &&
            city &&
            deliveryAddress?.trim()
          );

      const updateData: any = {
        displayName: fullName,
        username: username,
        businessName: businessName,
        storefrontSettings: {
          ...(user.storefrontSettings || {
            theme: "minimal",
            primaryColor: "#4f46e5",
            bannerHeight: "medium"
          }),
          businessName: businessName
        },
        location: location,
        schoolType: schoolType,
        schoolName: schoolName,
        country: country,
        state: state,
        city: city,
        deliveryAddress: deliveryAddress,
        deliveryLocations: deliveryLocations,
        businessPhoneNumber: businessPhone,
        gender: gender,
        photoURL: photoURL,
        verificationIdUrl: verificationIdUrl,
        idType: idType,
        idNumber: idNumber,
        verificationMethod: verificationMethod,
        faceVerificationUrl: faceVerificationUrl,
        profileCompleted: isNowComplete,
        updatedAt: new Date().toISOString()
      };

      // Ensure isVerified is set if verified
      if (idVerificationSuccess || !!verificationIdUrl) {
        updateData.isVerified = true;
      }

      // Save verification details to localStorage so it persists seamlessly
      if (user.uid) {
        try {
          localStorage.setItem(`shopiversity_verification_${user.uid}`, JSON.stringify({
            idType,
            idNumber,
            verificationMethod,
            verificationIdUrl,
            faceVerificationUrl,
            isVerified: idVerificationSuccess || !!verificationIdUrl || user.isVerified
          }));
        } catch (e) {
          console.error("Failed to save verification to localStorage", e);
        }
      }

      const chosenBank = bankName === "Other" ? customBankName : bankName;
      if (chosenBank || accountNumber || accountName) {
        const cleanAccount = accountNumber.trim().replace(/\D/g, '');
        let currentBankCode = bankCode || user.bankDetails?.bankCode || "";

        const bankData: any = {
          bankName: chosenBank,
          bankCode: currentBankCode,
          accountNumber: cleanAccount,
          accountName: accountName.trim(),
          verifiedAt: user.bankDetails?.verifiedAt || new Date().toISOString()
        };

        updateData.bankDetails = bankData;

        if (user.uid) {
          try {
            localStorage.setItem(`shopiversity_bank_details_${user.uid}`, JSON.stringify(bankData));
          } catch (e) {
            console.error("Failed to update localStorage bank details on save profile", e);
          }
        }
      }

      await updateDoc(doc(db, "users", user.uid), updateData);

      void triggerTemplatedEmail({
        templateId: displayRole === "seller" ? "seller_profile_updated" : "buyer_profile_updated",
        recipientEmail: user.email,
        recipientUserId: user.uid,
        recipientRole: displayRole === "seller" ? "seller" : "buyer",
        variables: {
          buyer_name: fullName || user.displayName || "Student",
          seller_name: fullName || user.displayName || "Vendor",
          store_name: businessName || user.businessName || user.displayName || "Store",
          updated_fields: displayRole === "seller" ? "Storefront, Campus & Settlement Details" : "Personal & Campus Delivery Information"
        },
        idempotencyKey: `profile_updated_${user.uid}_${Math.floor(Date.now() / 60000)}`
      });

      void syncProfileCompletionForReminders({
        userId: user.uid,
        email: user.email,
        name: displayRole === "seller" ? (businessName || fullName || user.displayName) : (fullName || user.displayName),
        role: displayRole === "seller" ? "seller" : "buyer",
        profileCompleted: isNowComplete,
        createdAt: user.createdAt
      });
      
      if (isNowComplete && (wasIncomplete || !user.profileCompleted)) {
        setShowCongratsModal(true);
      } else {
        setShowSaveSuccessModal(true);
        setSuccess(true);
        setTimeout(() => setSuccess(false), 3000);
      }
    } catch (error) {
      setError(getFirestoreErrorMessage(error));
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
    } finally {
      setLoading(false);
    }
  };

  const handleHibernate = async () => {
    if (hibernateDuration === "0") return;
    setHibernateLoading(true);
    try {
      const now = new Date();
      let until = new Date();
      const value = parseInt(hibernateDuration);
      
      if (hibernateDuration.includes("d")) until.setDate(now.getDate() + value);
      else if (hibernateDuration.includes("w")) until.setDate(now.getDate() + value * 7);
      else if (hibernateDuration.includes("m")) until.setMonth(now.getMonth() + value);

      await updateDoc(doc(db, "users", user.uid), {
        hibernatedUntil: until.toISOString()
      });

      // Also mark products as inactive if seller
      if (user.role === "seller") {
        const productsQ = query(collection(db, "products"), where("sellerId", "==", user.uid));
        const productsSnap = await getDocs(productsQ);
        const updatePromises = productsSnap.docs.map(productDoc => updateDoc(productDoc.ref, { isHibernated: true }));
        await Promise.all(updatePromises);
      }

      alert(`Account hibernated until ${until.toLocaleDateString()}. You will be signed out.`);
      await signOut(auth);
    } catch (error) {
      setError(getFirestoreErrorMessage(error));
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
    } finally {
      setHibernateLoading(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleteLoading(true);
    setDeleteError("");
    try {
      const firebaseUser = auth.currentUser;
      const uid = user.uid;

      const result = await cascadeDeleteUserAccount(uid, firebaseUser);
      if (!result.success && result.error) {
        setDeleteError(result.error);
        return;
      }

      // Ensure auth session is cleanly terminated and storage cleared
      await signOut(auth).catch(() => {});
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch (e) {}

      alert("Your account and all created products, listings, and public data have been permanently deleted from Firebase.");
      window.location.href = "/";
    } catch (error: any) {
      console.error("Delete account error:", error);
      if (error.code === "auth/requires-recent-login") {
        setDeleteError("For security reasons, please sign out and sign back in before deleting your account.");
      } else {
        setDeleteError(getFirestoreErrorMessage(error));
      }
      handleFirestoreError(error, OperationType.DELETE, `users/${user.uid}`);
    } finally {
      setDeleteLoading(false);
    }
  };

  const filteredSchools = NIGERIAN_SCHOOLS.filter(s => 
    (!schoolType || s.type === schoolType) &&
    s.name.toLowerCase().includes(schoolSearch.toLowerCase())
  );

  const importantFields = [
    fullName, user.username, user.email, user.phoneNumber, 
    schoolName, state, city,
    country, businessPhone, photoURL
  ];
  const filledCount = importantFields.filter(f => !!f).length;
  const totalFields = importantFields.length;

  const getVerificationStatus = () => {
    const isProfileFullyComplete =
      displayRole === "seller"
        ? calculateVendorProfileProgress(user).isFullyComplete
        : isUserAccountProfileVerified(user, displayRole);

    if (isProfileFullyComplete) {
      return { label: "Verified", color: "text-emerald-600 bg-emerald-50 border border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-800", icon: ShieldCheck, tag: "verified" };
    }

    return { label: "Unverified", color: "text-red-600 bg-red-50 border border-red-200 dark:bg-red-950/30 dark:text-red-400 dark:border-red-800", icon: ShieldAlert, tag: "unverified" };
  };

  const status = getVerificationStatus();

  return (
    <div className="max-w-2xl mx-auto space-y-8 pb-20">
      <div className="flex items-center gap-4">
        {onBack && (
          <button 
            onClick={onBack}
            className="p-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm hover:scale-105 transition-all text-slate-600 dark:text-slate-400 group"
            title="Back"
          >
            <ArrowLeft className="w-5 h-5 group-hover:-translate-x-1 transition-transform" />
          </button>
        )}
        <div>
          <h2 className="text-3xl font-black text-slate-900 dark:text-white italic tracking-tighter">Profile Settings</h2>
          <p className="text-slate-500 dark:text-slate-400 font-medium">Manage your personal information and preferences</p>
        </div>
      </div>
      
      {/* Profile Header */}
      <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-100 dark:border-slate-800 p-8 shadow-sm flex flex-col sm:flex-row items-center gap-6">
        <div className="flex flex-col items-center gap-4">
          <label className="w-24 h-24 rounded-[2rem] bg-slate-100 dark:bg-slate-800 overflow-hidden relative group cursor-pointer flex-shrink-0 shadow-lg border-2 border-white dark:border-slate-700">
            <input type="file" accept="image/*" onChange={handlePhotoChange} className="hidden" />
            <img 
              src={resolveSafeImageSrc(photoURL, buildAvatarFallbackSvg(user.displayName || "User"))} 
              alt={user.displayName}
              className="w-full h-full object-cover transition-transform group-hover:scale-110"
              onError={(e) => handleSafeImageError(e, { avatarName: user.displayName || "User" })}
              referrerPolicy="no-referrer"
            />
            <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <Camera className="text-white w-6 h-6" />
            </div>
          </label>
          <div className="flex gap-2">
            <label className="p-2 bg-slate-100 dark:bg-slate-800 rounded-xl cursor-pointer hover:bg-purple-50 dark:hover:bg-purple-950/20 text-slate-500 hover:text-purple-600 transition-all border border-slate-200 dark:border-slate-700 shadow-sm" title="Take a photo">
              <input type="file" accept="image/*" capture="user" onChange={handlePhotoChange} className="hidden" />
              <Camera className="w-4 h-4" />
            </label>
            <label className="p-2 bg-slate-100 dark:bg-slate-800 rounded-xl cursor-pointer hover:bg-purple-50 dark:hover:bg-purple-950/20 text-slate-500 hover:text-purple-600 transition-all border border-slate-200 dark:border-slate-700 shadow-sm" title="Choose from files">
              <input type="file" accept="image/*" onChange={handlePhotoChange} className="hidden" />
              <Upload className="w-4 h-4" />
            </label>
          </div>
        </div>
        <div className="flex-grow text-center sm:text-left">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-1">
            <h3 className="text-2xl font-bold text-slate-900 dark:text-white">{user.displayName}</h3>
            <div className={cn(
              "inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider w-fit mx-auto sm:mx-0",
              status.color
            )}>
              <status.icon className="w-3 h-3" />
              {status.label}
            </div>
          </div>
          <p className="text-slate-500 dark:text-slate-400 font-medium">{user.businessName || user.email}</p>
          <div className="mt-3 flex flex-wrap justify-center sm:justify-start gap-2">
            <span className="text-[10px] font-bold text-purple-600 bg-purple-50 dark:bg-purple-950/20 px-2 py-1 rounded-lg uppercase tracking-wider">
              {user.role}
            </span>
            <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800 px-2 py-1 rounded-lg uppercase tracking-wider">
              Profile {Math.round((filledCount / totalFields) * 100)}% Complete
            </span>
            {user.strikeCount !== undefined && user.strikeCount > 0 && (
              <span className="text-[10px] font-bold text-red-600 bg-red-50 dark:bg-red-900/10 px-2 py-1 rounded-lg uppercase tracking-wider flex items-center gap-1">
                <AlertCircle className="w-3 h-3" />
                {user.strikeCount} {user.strikeCount === 1 ? 'Strike' : 'Strikes'}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex flex-wrap gap-2 p-1.5 bg-slate-50 dark:bg-slate-800/25 rounded-2xl border border-slate-100 dark:border-slate-800/80">
        {[
          { id: "personal", label: "Personal Info", icon: User },
          { id: "campus", label: "Campus & Delivery", icon: School },
          ...(displayRole === "seller" ? [{ id: "payment", label: "Banking & Payout", icon: CreditCard }] : []),
          { id: "security", label: "Account & Safety", icon: Settings },
        ].map((tab, tIdx) => {
          const IconComponent = tab.icon;
          const isActive = activeSection === tab.id;
          return (
            <button
              key={`profile-tab-${tab.id}-${tIdx}`}
              type="button"
              onClick={() => setActiveSection(tab.id as any)}
              className={cn(
                "flex-1 min-w-[120px] flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-bold transition-all duration-300",
                isActive 
                  ? "bg-white dark:bg-slate-800 text-purple-600 dark:text-purple-500 shadow-sm border border-slate-100 dark:border-slate-700/50" 
                  : "text-slate-500 dark:text-slate-400 hover:text-purple-500 dark:hover:text-purple-400 bg-transparent"
              )}
            >
              <IconComponent className={cn("w-4 h-4", isActive ? "text-purple-500" : "text-slate-400")} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Settings Form */}
      <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-100 dark:border-slate-800 p-8 shadow-sm">
        <AnimatePresence>
          {showSaveSuccessModal && (
            <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
              <motion.div 
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 max-w-sm w-full shadow-2xl border border-slate-100 dark:border-slate-800 relative overflow-hidden text-center"
              >
                <div className="w-16 h-16 bg-emerald-100 dark:bg-emerald-900/20 rounded-2xl flex items-center justify-center text-emerald-600 dark:text-emerald-400 mx-auto mb-4 shadow-lg shadow-emerald-100 dark:shadow-none">
                  <CheckCircle className="w-8 h-8" />
                </div>
                
                <h3 className="text-xl font-black text-slate-900 dark:text-white mb-2 tracking-tight">Changes Saved!</h3>
                <p className="text-slate-500 dark:text-slate-400 mb-6 font-medium text-sm">
                  Your profile details have been successfully saved.
                </p>
                
                <button 
                  onClick={() => setShowSaveSuccessModal(false)}
                  className="w-full py-3.5 bg-purple-600 hover:bg-purple-700 text-white rounded-2xl font-bold text-sm shadow-lg shadow-purple-200 dark:shadow-purple-900/20 transition-all active:scale-[0.98]"
                >
                  Awesome, Got it
                </button>
              </motion.div>
            </div>
          )}

          {showCongratsModal && (
            <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
              <motion.div 
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 max-w-md w-full shadow-2xl border border-slate-100 dark:border-slate-800 relative overflow-hidden"
              >
                {/* Decorative Background */}
                <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 rounded-full -mr-16 -mt-16" />
                <div className="absolute bottom-0 left-0 w-24 h-24 bg-emerald-500/5 rounded-full -ml-12 -mb-12" />

                <div className="relative z-10 text-center">
                  <div className="w-20 h-20 bg-emerald-100 dark:bg-emerald-900/20 rounded-3xl flex items-center justify-center text-emerald-600 mx-auto mb-6 shadow-lg shadow-emerald-100 dark:shadow-none">
                    <Sparkles className="w-10 h-10" />
                  </div>
                  
                  <h3 className="text-2xl font-black text-slate-900 dark:text-white mb-2 tracking-tight">Congratulations 🎉</h3>
                  <p className="text-slate-500 dark:text-slate-400 mb-8 font-medium">
                    {displayRole === "seller" 
                      ? "You have successfully completed your profile. Now you can list your products and reach more students!"
                      : "You have successfully completed your profile and verified your identity. You can now start shopping!"}
                  </p>
                  
                  <button 
                    onClick={() => {
                      setShowCongratsModal(false);
                    }}
                    className="w-full py-4 bg-emerald-600 text-white rounded-2xl font-bold text-lg shadow-lg shadow-emerald-200 dark:shadow-emerald-900/20 hover:bg-emerald-700 transition-all active:scale-[0.98]"
                  >
                    {displayRole === "seller" ? "Start Listing Products" : "Start Shopping"}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
        <form onSubmit={handleUpdate} className="space-y-6">
          {error && (
            <div className="p-4 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/30 rounded-2xl text-red-600 dark:text-red-400 text-xs font-bold">
              {error}
            </div>
          )}
          {success && (
            <div className="p-4 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/30 rounded-2xl text-emerald-600 dark:text-emerald-400 text-xs font-bold">
              Profile updated successfully!
            </div>
          )}

          {activeSection === "personal" && (
            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">Email Address (Read-only)</label>
                <div className="relative">
                  <AtSign className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  <input 
                    type="email"
                    value={user.email}
                    readOnly
                    className="w-full h-14 pl-12 pr-6 bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none transition-all text-slate-500 dark:text-slate-300 cursor-not-allowed italic font-medium"
                  />
                </div>
              </div>

              {(displayRole === "seller" || displayRole === "both" || displayRole === "admin") && (
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">Business / Store Name (Optional)</label>
                  <div className="relative">
                    <Building className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                    <input 
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="e.g. Acme Hair Dressing, Mama Cass, Apple Shop"
                      className="w-full h-14 pl-12 pr-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-purple-500 outline-none transition-all text-slate-900 dark:text-white font-bold"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">Full Name</label>
                <div className="relative">
                  <User className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  <input 
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full h-14 pl-12 pr-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-purple-500 outline-none transition-all text-slate-900 dark:text-white font-bold"
                  />
                </div>
              </div>

          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">Gender</label>
            <div className="grid grid-cols-3 gap-2">
              {["male", "female", "other"].map((g, gIdx) => (
                <button
                  key={`gender-${g}-${gIdx}`}
                  type="button"
                  onClick={() => setGender(g as any)}
                  className={cn(
                    "h-14 rounded-2xl text-xs font-bold capitalize transition-all border",
                    gender === g 
                      ? "bg-purple-600 text-white border-purple-600 shadow-md" 
                      : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-purple-200"
                  )}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">Business Phone</label>
              <div className="flex gap-2">
                <select 
                  value={phonePrefix}
                  onChange={(e) => setPhonePrefix(e.target.value)}
                  className="w-24 h-14 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 outline-none transition-all text-slate-900 dark:text-white text-xs font-bold"
                >
                  {PHONE_PREFIXES.map((p, pIdx) => (
                    <option key={`phone-prefix-${p.code}-${pIdx}`} value={p.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">{p.code} ({p.country})</option>
                  ))}
                </select>
                <div className="relative flex-1">
                  <Phone className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  <input 
                    value={businessPhone}
                    onChange={(e) => setBusinessPhone(e.target.value)}
                    className="w-full h-14 pl-12 pr-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-purple-500 outline-none transition-all text-slate-900 dark:text-white placeholder:text-slate-400"
                    placeholder="08012345678 or 8012345678"
                  />
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">Country</label>
              <div className="relative">
                <Globe className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <input 
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full h-14 pl-12 pr-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-purple-500 outline-none transition-all text-slate-900 dark:text-white placeholder:text-slate-400"
                  placeholder="e.g. Nigeria"
                />
              </div>
            </div>
            <div className="space-y-2 relative">
              <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">State</label>
              <div className="relative">
                <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <button
                  type="button"
                  onClick={() => setIsStateDropdownOpen(!isStateDropdownOpen)}
                  className="w-full h-14 pl-12 pr-10 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-purple-500 outline-none transition-all text-left font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between"
                >
                  <span className="truncate">{state || "Select State"}</span>
                  <ChevronDown className={cn("w-5 h-5 text-slate-400 transition-transform", isStateDropdownOpen && "rotate-180")} />
                </button>
              </div>

              <AnimatePresence>
                {isStateDropdownOpen && (
                  <>
                    <div className="fixed inset-0 z-[140]" onClick={() => setIsStateDropdownOpen(false)} />
                    <motion.div
                       initial={{ opacity: 0, y: 10 }}
                       animate={{ opacity: 1, y: 0 }}
                       exit={{ opacity: 0, y: 10 }}
                       className="absolute left-0 right-0 top-full mt-2 z-[150] bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-80"
                    >
                      <div className="p-4 border-b border-slate-50 dark:border-slate-800 sticky top-0 bg-white dark:bg-slate-900 z-10">
                        <div className="relative">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                          <input 
                            type="text"
                            placeholder="Search states..."
                            value={stateSearch}
                            onChange={(e) => setStateSearch(e.target.value)}
                            className="w-full h-10 pl-9 pr-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:border-purple-500 outline-none transition-all"
                            autoFocus
                          />
                        </div>
                      </div>
                      <div className="overflow-y-auto flex-1">
                        {NIGERIAN_STATES.filter(s => s.toLowerCase().includes(stateSearch.toLowerCase())).map((s, sIdx) => (
                          <button
                            key={`profile-state-${s}-${sIdx}`}
                            type="button"
                            onClick={() => {
                              setState(s);
                              setCity("");
                              setIsStateDropdownOpen(false);
                              setStateSearch("");
                            }}
                            className={cn(
                              "w-full px-6 py-4 text-left text-sm font-bold transition-all hover:bg-slate-50 dark:hover:bg-slate-800",
                              state === s ? "text-purple-600 bg-purple-50 dark:bg-purple-950/10" : "text-slate-600 dark:text-slate-400"
                            )}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
            <div className="space-y-2 relative">
              <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">City</label>
              <div className="relative">
                <Building className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <button
                  type="button"
                  disabled={!state}
                  onClick={() => setIsCityDropdownOpen(!isCityDropdownOpen)}
                  className="w-full h-14 pl-12 pr-10 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-purple-500 outline-none transition-all text-left font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between disabled:opacity-50"
                >
                  <span className="truncate">{city || (state ? "Select City" : "Select State First")}</span>
                  <ChevronDown className={cn("w-5 h-5 text-slate-400 transition-transform", isCityDropdownOpen && "rotate-180")} />
                </button>
              </div>

              <AnimatePresence>
                {isCityDropdownOpen && state && (
                  <>
                    <div className="fixed inset-0 z-[140]" onClick={() => setIsCityDropdownOpen(false)} />
                    <motion.div
                       initial={{ opacity: 0, y: 10 }}
                       animate={{ opacity: 1, y: 0 }}
                       exit={{ opacity: 0, y: 10 }}
                       className="absolute left-0 right-0 top-full mt-2 z-[150] bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-80"
                    >
                      <div className="p-4 border-b border-slate-50 dark:border-slate-800 sticky top-0 bg-white dark:bg-slate-900 z-10">
                        <div className="relative">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                          <input 
                            type="text"
                            placeholder="Search cities..."
                            value={citySearch}
                            onChange={(e) => setCitySearch(e.target.value)}
                            className="w-full h-10 pl-9 pr-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:border-purple-500 outline-none transition-all"
                            autoFocus
                          />
                        </div>
                      </div>
                      <div className="overflow-y-auto flex-1">
                        {STATE_CITIES[state]?.filter(c => c.toLowerCase().includes(citySearch.toLowerCase())).map((c, cIdx) => (
                          <button
                            key={`profile-city-${c}-${cIdx}`}
                            type="button"
                            onClick={() => {
                              setCity(c);
                              setIsCityDropdownOpen(false);
                              setCitySearch("");
                            }}
                            className={cn(
                              "w-full px-6 py-4 text-left text-sm font-bold transition-all hover:bg-slate-50 dark:hover:bg-slate-800",
                              city === c ? "text-purple-600 bg-purple-50 dark:bg-purple-950/10" : "text-slate-600 dark:text-slate-400"
                            )}
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      )}

      {activeSection === "campus" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">
                {displayRole === "seller" ? "Shop/Business Address (Optional)" : "Delivery Address"}
              </label>
              <div className="relative">
                <Navigation className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <input 
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  className="w-full h-14 pl-12 pr-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-purple-500 outline-none transition-all text-slate-900 dark:text-white font-bold placeholder:text-slate-400"
                  placeholder={displayRole === "seller" ? "Enter your shop or business address" : "Enter your full home delivery address"}
                />
              </div>
            </div>

            {displayRole === "seller" && (
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">
                  States & Places you deliver to
                </label>
                <div className="relative">
                  <MapPin className="absolute left-4 top-4 w-5 h-5 text-slate-400" />
                  <textarea 
                    value={deliveryLocations}
                    onChange={(e) => setDeliveryLocations(e.target.value)}
                    className="w-full min-h-[56px] pl-12 pr-6 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-purple-500 outline-none transition-all text-slate-900 dark:text-white resize-none font-bold"
                    placeholder="e.g. Lagos (Ikeja, Yaba), Abuja, etc."
                  />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2 relative">
            <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">Tertiary Institution Type</label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {SCHOOL_TYPES.map((type, idx) => (
                <button
                  key={`school-type-${type}-${idx}`}
                  type="button"
                  onClick={() => {
                    setSchoolType(type);
                    setSchoolName("");
                  }}
                  className={cn(
                    "h-14 rounded-2xl text-[10px] font-bold capitalize transition-all border",
                    schoolType === type 
                      ? "bg-purple-600 text-white border-purple-600 shadow-md" 
                      : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-purple-200"
                  )}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 relative">
            <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">School</label>
            <div className="relative">
              <School className={cn("absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 transition-colors", schoolType ? "text-slate-400" : "text-slate-200 dark:text-slate-700")} />
              <button
                type="button"
                disabled={!schoolType}
                onClick={() => setIsSchoolDropdownOpen(!isSchoolDropdownOpen)}
                className={cn(
                  "w-full h-14 pl-12 pr-10 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none transition-all text-left font-bold flex items-center justify-between",
                  schoolType 
                    ? "focus:bg-white dark:focus:bg-slate-900 focus:border-purple-500 text-slate-700 dark:text-slate-300" 
                    : "opacity-50 cursor-not-allowed text-slate-400 dark:text-slate-600"
                )}
              >
                <span className="truncate">
                  {!schoolType ? "Select Institution Type first" : (schoolName || "Select your school")}
                </span>
                <ChevronDown className={cn("w-5 h-5 text-slate-400 transition-transform", isSchoolDropdownOpen && "rotate-180")} />
              </button>
            </div>

            <AnimatePresence>
              {isSchoolDropdownOpen && (
                <>
                  <div className="fixed inset-0 z-[140]" onClick={() => setIsSchoolDropdownOpen(false)} />
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 10 }}
                    className="absolute left-0 right-0 top-full mt-2 z-[150] bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-80"
                  >
                    <div className="p-4 border-b border-slate-50 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50">
                      <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input 
                          autoFocus
                          placeholder="Search school..."
                          value={schoolSearch}
                          onChange={(e) => setSchoolSearch(e.target.value)}
                          className="w-full h-10 pl-10 pr-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:border-purple-500 outline-none transition-all text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                    <div className="overflow-y-auto flex-grow">
                      {filteredSchools.length > 0 ? (
                        filteredSchools.map((s, idx) => (
                          <button
                            key={`${s.name}-${s.state}-${s.ownership}-${idx}`}
                            type="button"
                            onClick={() => {
                              setSchoolName(s.name);
                              setIsSchoolDropdownOpen(false);
                            }}
                            className={cn(
                              "w-full px-6 py-4 text-left text-sm font-bold transition-colors hover:bg-purple-50 dark:hover:bg-purple-950/20",
                              schoolName === s.name ? "text-purple-600 bg-purple-50/50 dark:bg-purple-950/20" : "text-slate-600 dark:text-slate-400"
                            )}
                          >
                            <div className="flex flex-col">
                              <span>{s.name}</span>
                              <span className="text-[10px] text-slate-400 font-medium">{s.state} State • {s.ownership}</span>
                            </div>
                          </button>
                        ))
                      ) : (
                        <div className="px-6 py-8 text-center">
                          <AlertCircle className="w-8 h-8 text-slate-200 dark:text-slate-800 mx-auto mb-2" />
                          <p className="text-xs font-bold text-slate-400 dark:text-slate-500">No schools found</p>
                        </div>
                      )}
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>

        </div>
      )}

      {activeSection === "payment" && displayRole === "seller" && (
        <div className="space-y-6">
            <div ref={bankDetailsRef} className={cn(
              "pt-8 border-t border-slate-100 dark:border-slate-800 space-y-6 transition-all duration-500 rounded-3xl p-6",
              showPaystackInfo && "bg-purple-50/50 dark:bg-purple-950/10 ring-2 ring-purple-200 dark:ring-purple-900/30"
            )}>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-3">
                  <CreditCard className="w-5 h-5 text-purple-600" />
                  <h4 className="text-lg font-bold text-slate-900 dark:text-white">Payment Details</h4>
                </div>
              </div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Provide your bank details to receive payments for your sales. We use Paystack to process all payouts securely.</p>
              
              <div className="p-4 bg-blue-50 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-900/20 rounded-2xl">
                <h5 className="text-xs font-bold text-blue-700 dark:text-blue-400 mb-2 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4" />
                  How Payouts Work
                </h5>
                <ul className="text-[10px] text-blue-600 dark:text-blue-300 space-y-1 list-disc ml-4 font-medium">
                  <li>When a buyer pays online, SHOPIVERSITY holds the funds securely.</li>
                  <li>Once the buyer confirms delivery, the funds are added to your "Net Earnings".</li>
                  <li>You can request a payout from your Dashboard once you have a balance.</li>
                  <li>Payouts are processed within 24-48 hours to your connected bank account.</li>
                  <li>SHOPIVERSITY takes a small 5% commission to maintain the platform.</li>
                </ul>
              </div>

              {!isEditingBank && (user.bankDetails?.accountNumber || accountNumber) ? (
                <div className="bg-gradient-to-br from-emerald-50/70 to-teal-50/40 dark:from-emerald-950/20 dark:to-teal-950/10 p-6 rounded-3xl border border-emerald-200/80 dark:border-emerald-800/60 shadow-sm space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-emerald-200/60 dark:border-emerald-800/40 pb-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md">
                        <CheckCircle2 className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-xs font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                          Verified Bank Details Saved
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Your bank account is saved and can be edited anytime.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsEditingBank(true)}
                      className="px-4 py-2 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700/80 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-all flex items-center gap-1.5 cursor-pointer shadow-xs self-start sm:self-auto"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Edit Bank Details</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                    <div className="p-3 bg-white/80 dark:bg-slate-900/80 rounded-2xl border border-emerald-100 dark:border-emerald-900/40">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Bank Name</p>
                      <p className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5">{bankName || user.bankDetails?.bankName}</p>
                    </div>
                    <div className="p-3 bg-white/80 dark:bg-slate-900/80 rounded-2xl border border-emerald-100 dark:border-emerald-900/40">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Account Number</p>
                      <p className="text-sm font-mono font-black text-slate-900 dark:text-white mt-0.5 tracking-wider">{accountNumber || user.bankDetails?.accountNumber}</p>
                    </div>
                    <div className="p-3 bg-white/80 dark:bg-slate-900/80 rounded-2xl border border-emerald-100 dark:border-emerald-900/40">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Account Name</p>
                      <p className="text-sm font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5 truncate">{accountName || user.bankDetails?.accountName}</p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">Bank Name</label>
                    <div className="relative">
                      <Building className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                      <div 
                        onClick={() => setIsBankDropdownOpen(!isBankDropdownOpen)}
                        className="w-full h-14 pl-12 pr-12 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl flex items-center cursor-pointer hover:bg-white dark:hover:bg-slate-900 transition-all"
                      >
                        <span className={cn("text-sm font-bold", bankName ? "text-slate-900 dark:text-white" : "text-slate-400")}>
                          {bankName || "Select Bank"}
                        </span>
                      </div>
                      <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 pointer-events-none" />
                      
                      <AnimatePresence>
                        {isBankDropdownOpen && (
                          <>
                            <div className="fixed inset-0 z-[90]" onClick={() => setIsBankDropdownOpen(false)} />
                            <motion.div 
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: 10 }}
                              className="absolute z-[100] left-0 right-0 mt-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
                            >
                              <div className="p-3 border-b border-slate-100 dark:border-slate-800">
                                <div className="relative">
                                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                  <input 
                                    autoFocus
                                    type="text"
                                    placeholder="Search bank..."
                                    value={bankSearchQuery}
                                    onChange={(e) => setBankSearchQuery(e.target.value)}
                                    className="w-full h-10 pl-10 pr-4 bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-xl text-sm outline-none focus:border-purple-500"
                                  />
                                </div>
                              </div>
                              <div className="max-h-60 overflow-y-auto">
                                {banks.filter(b => b.name.toLowerCase().includes(bankSearchQuery.toLowerCase())).length === 0 ? (
                                  <div className="p-4 text-center text-xs text-slate-400">No banks found</div>
                                ) : (
                                  banks.filter(b => b.name.toLowerCase().includes(bankSearchQuery.toLowerCase())).map((bank, index) => (
                                    <div 
                                      key={`${bank.code}-${index}`}
                                      onClick={() => {
                                        setBankName(bank.name);
                                        setBankCode(bank.code);
                                        setIsBankDropdownOpen(false);
                                        setBankSearchQuery("");
                                        setAccountName("");
                                        setIsAccountVerified(false);
                                        setBankVerificationError("");
                                      }}
                                      className="px-4 py-3 hover:bg-purple-50 dark:hover:bg-purple-950/20 cursor-pointer text-sm font-bold text-slate-700 dark:text-slate-300 transition-colors"
                                    >
                                      {bank.name}
                                    </div>
                                  ))
                                )}
                              </div>
                            </motion.div>
                          </>
                        )}
                      </AnimatePresence>
                    </div>
                    {bankName === "Other" && (
                      <input 
                        value={customBankName}
                        onChange={(e) => setCustomBankName(e.target.value)}
                        className="w-full h-14 px-6 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:bg-white dark:focus:bg-slate-900 focus:border-purple-500 outline-none transition-all text-slate-900 dark:text-white font-bold"
                        placeholder="Enter bank name"
                      />
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">Account Number</label>
                      <div className="relative">
                        <Hash className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                        <input 
                          type="text"
                          inputMode="numeric"
                          value={accountNumber}
                          onChange={(e) => {
                            const val = e.target.value.replace(/\D/g, '').slice(0, 10);
                            setAccountNumber(val);
                            setAccountName("");
                            setIsAccountVerified(false);
                            setBankVerificationError("");
                          }}
                          className={cn(
                            "w-full h-14 pl-12 pr-6 bg-slate-50 dark:bg-slate-800 border rounded-2xl focus:bg-white dark:focus:bg-slate-900 outline-none transition-all text-slate-900 dark:text-white font-mono font-bold tracking-wider",
                            accountNumber.length > 0 && accountNumber.length !== 10 && bankName !== "Other" ? "border-amber-400" : "border-slate-200 dark:border-slate-700 focus:border-purple-500"
                          )}
                          placeholder="10-digit NUBAN number"
                        />
                      </div>
                      <p className="text-[11px] text-slate-400 ml-1 font-medium">Standard 10-digit Nigerian NUBAN account number</p>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-200 uppercase tracking-widest ml-1">Account Name</label>
                      <div className="relative flex gap-2">
                        <div className="relative flex-1">
                          <UserCheck className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                          <input 
                            type="text"
                            value={accountName}
                            onChange={(e) => {
                              setAccountName(e.target.value);
                              setBankVerificationError("");
                            }}
                            className="w-full h-14 pl-12 pr-6 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none text-slate-900 dark:text-white font-bold focus:border-purple-500"
                            placeholder="Verified Account Name"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleVerifyAccount}
                          disabled={isVerifying || accountNumber.length !== 10 || !bankName}
                          className="px-6 h-14 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-xs text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/20 transition-all disabled:opacity-50 cursor-pointer shrink-0 shadow-sm"
                        >
                          {isVerifying ? <Loader2 className="w-4 h-4 animate-spin" /> : "Verify"}
                        </button>
                      </div>
                      {bankVerificationError && (
                        <p className="text-xs text-red-500 font-bold mt-1.5 flex items-center gap-1.5">
                          <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                          <span>{bankVerificationError}</span>
                        </p>
                      )}
                      {isAccountVerified && accountName && (
                        <p className="text-xs text-emerald-600 dark:text-emerald-400 font-bold mt-1.5 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Official Name: {accountName}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Save Bank Details Action Bar */}
                  <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-purple-50/50 dark:bg-purple-950/20 p-4 rounded-2xl border border-purple-100 dark:border-purple-900/40">
                    <div className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                      {isAccountVerified && accountName ? (
                        <span className="text-purple-700 dark:text-purple-300 font-bold block">Account verified as: {accountName}</span>
                      ) : (
                        <span>Select your bank, enter 10-digit account number, click "Verify", then "Save Bank Details".</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {user.bankDetails?.accountNumber && (
                        <button
                          type="button"
                          onClick={() => setIsEditingBank(false)}
                          className="px-4 py-3 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 transition-all cursor-pointer shadow-xs"
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleSaveBankDetailsDirectly}
                        disabled={isSavingBank || !bankName || accountNumber.length !== 10 || !accountName}
                        className="px-6 py-3 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer border-none shrink-0"
                      >
                        {isSavingBank ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : bankSaveSuccess ? (
                          <>
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Bank Details Saved!</span>
                          </>
                        ) : (
                          <>
                            <Save className="w-4 h-4" />
                            <span>Save Bank Details</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}

                <div className="pt-8 border-t border-slate-100 dark:border-slate-800 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Wallet className="w-5 h-5 text-purple-600" />
                      <h4 className="text-lg font-bold text-slate-900 dark:text-white">Earnings & Payouts</h4>
                    </div>
                    <div className="text-right flex gap-6">
                      <div className="text-right">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Pending</p>
                        <p className="text-sm font-bold text-slate-400">₦{pendingEarnings.toLocaleString()}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Available</p>
                        <p className="text-xl font-black text-purple-600">₦{availableBalance.toLocaleString()}</p>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleRequestPayout}
                    disabled={availableBalance < 1000}
                    className="w-full h-14 bg-brand-gradient text-white rounded-2xl font-bold text-lg shadow-lg shadow-purple-100 dark:shadow-purple-950/10 hover:shadow-purple-200 hover:-translate-y-0.5 transition-all active:scale-[0.98] disabled:opacity-50"
                  >
                    Request Payout
                  </button>

                  {payoutRequests.length > 0 && (
                    <div className="space-y-3">
                      <h5 className="text-xs font-bold text-slate-400 uppercase tracking-widest ml-1">Recent Requests</h5>
                      <div className="space-y-2">
                        {payoutRequests.slice(0, 3).map((request, reqIdx) => (
                          <div key={`payout-req-${request.id || reqIdx}-${reqIdx}`} className="p-4 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl flex items-center justify-between">
                            <div>
                              <p className="text-sm font-bold text-slate-900 dark:text-white">₦{request.amount.toLocaleString()}</p>
                              <p className="text-[10px] text-slate-500">{new Date(request.createdAt).toLocaleDateString()}</p>
                            </div>
                            <span className={cn(
                              "px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider",
                              request.status === "pending" ? "bg-amber-50 text-amber-600" :
                              request.status === "paid" ? "bg-emerald-50 text-emerald-600" :
                              "bg-red-50 text-red-600"
                            )}>
                              {request.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
            </div>
          </div>
        )}

        {activeSection === "security" && (
            <div className="space-y-6">
              {displayRole !== "buyer" && (
            <div className="pt-8 border-t border-slate-100 dark:border-slate-800 space-y-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-purple-100 dark:bg-purple-950/20 rounded-xl flex items-center justify-center text-purple-600">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 dark:text-white">Account Verification</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Verify your identity with an official ID to unlock all features</p>
                </div>
              </div>

              <div className="space-y-6 bg-slate-50 dark:bg-slate-800/40 p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h5 className="font-bold text-slate-900 dark:text-white text-base">Seller & User Identification Verification</h5>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Provide your official ID details or perform a Face ID selfie snapshot for account verification.</p>
                  </div>
                  {idVerificationSuccess && (
                    <span className="px-3 py-1 bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-extrabold text-[11px] rounded-full flex items-center gap-1.5 border border-emerald-200 dark:border-emerald-800 shrink-0">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      Verified
                    </span>
                  )}
                </div>

                {/* ID Type & Number Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider block ml-1">Type of ID Document</label>
                    <select
                      value={idType}
                      onChange={(e) => setIdType(e.target.value)}
                      className="w-full h-12 px-4 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl outline-none focus:border-purple-600 font-bold text-xs text-slate-800 dark:text-slate-200 shadow-sm"
                    >
                      <option value="National Identity Card / NIN Slip">National Identity Card / NIN Slip 🇳🇬</option>
                      <option value="Student ID Card">Student ID Card (University / Poly) 🏫</option>
                      <option value="Permanent Voter's Card (PVC)">Permanent Voter's Card (PVC) 🗳️</option>
                      <option value="Driver's License">Driver's License 🚘</option>
                      <option value="International Passport">International Passport 🛂</option>
                      <option value="NYSC / Staff ID">NYSC / Staff ID 🎖️</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider block ml-1">ID Document Number</label>
                    <input
                      type="text"
                      value={idNumber}
                      onChange={(e) => setIdNumber(e.target.value)}
                      placeholder="e.g. 11-digit NIN, Matric No, or Passport No"
                      className="w-full h-12 px-4 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl outline-none focus:border-purple-600 font-bold text-xs text-slate-800 dark:text-slate-200 shadow-sm"
                    />
                  </div>
                </div>

                {/* Verification Method Tabs */}
                <div className="flex rounded-2xl bg-slate-200/80 dark:bg-slate-900 p-1.5 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setVerificationMethod("government_id");
                      stopCamera();
                    }}
                    className={cn(
                      "flex-1 py-2.5 px-3 rounded-xl font-extrabold text-xs transition-all flex items-center justify-center gap-2 border-none cursor-pointer",
                      verificationMethod === "government_id"
                        ? "bg-white dark:bg-slate-800 text-purple-700 dark:text-purple-300 shadow-sm"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
                    )}
                  >
                    <Upload className="w-4 h-4" />
                    <span>Upload Government / Student ID</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVerificationMethod("face_id")}
                    className={cn(
                      "flex-1 py-2.5 px-3 rounded-xl font-extrabold text-xs transition-all flex items-center justify-center gap-2 border-none cursor-pointer",
                      verificationMethod === "face_id"
                        ? "bg-white dark:bg-slate-800 text-purple-700 dark:text-purple-300 shadow-sm"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
                    )}
                  >
                    <Camera className="w-4 h-4" />
                    <span>Face ID / Live Selfie</span>
                  </button>
                </div>

                {/* Method 1: Government ID Upload */}
                {verificationMethod === "government_id" && (
                  <div className="space-y-4">
                    <div className="p-4 bg-purple-50/60 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-900/30 rounded-2xl text-xs text-purple-900 dark:text-purple-300 font-medium leading-relaxed flex items-start gap-3">
                      <Shield className="w-5 h-5 text-purple-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-extrabold block text-slate-900 dark:text-white">ID Verification Requirements</span>
                        Upload a clear image of your <strong className="text-purple-700 dark:text-purple-300 font-bold">{idType}</strong>. Our AI will verify that the document matches your chosen ID type and profile name (<span className="font-bold text-slate-800 dark:text-slate-100">{fullName || "Your Full Name"}</span>).
                      </div>
                    </div>

                    {/* Live Camera Scanner vs Upload Options */}
                    {isIdDocCameraActive ? (
                      <div className="flex flex-col items-center gap-4 bg-slate-950 p-4 sm:p-6 rounded-3xl relative overflow-hidden shadow-2xl border-2 border-purple-500/50">
                        <div className="flex items-center justify-between w-full text-white text-xs font-bold px-2">
                          <span className="flex items-center gap-2">
                            <Scan className="w-4 h-4 text-purple-400 animate-pulse" />
                            Live ID Document Scanner
                          </span>
                          <button
                            type="button"
                            onClick={stopIdDocCamera}
                            className="text-xs text-slate-400 hover:text-white bg-white/10 px-3 py-1 rounded-lg border-none cursor-pointer"
                          >
                            Close Camera
                          </button>
                        </div>

                        {/* Scanner Viewfinder with Card Bounding Box & Animated Laser */}
                        <div className="relative w-full max-w-md aspect-[16/10] bg-black rounded-2xl overflow-hidden shadow-2xl flex items-center justify-center border border-white/20">
                          <video ref={idDocVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" />

                          {/* Card Alignment Frame Overlay */}
                          <div className="absolute inset-4 sm:inset-6 border-2 border-dashed border-white/50 rounded-2xl pointer-events-none flex flex-col justify-between p-2">
                            {/* Corner brackets */}
                            <div className="flex justify-between">
                              <div className="w-5 h-5 border-t-4 border-l-4 border-purple-500 rounded-tl-md" />
                              <div className="w-5 h-5 border-t-4 border-r-4 border-purple-500 rounded-tr-md" />
                            </div>
                            
                            {/* Center guidance text */}
                            <div className="text-center bg-black/60 backdrop-blur-xs py-1 px-3 rounded-full mx-auto self-center">
                              <p className="text-[11px] font-bold text-white tracking-wide">
                                Align <strong className="text-purple-400">{idType}</strong> within this box
                              </p>
                            </div>

                            <div className="flex justify-between">
                              <div className="w-5 h-5 border-b-4 border-l-4 border-purple-500 rounded-bl-md" />
                              <div className="w-5 h-5 border-b-4 border-r-4 border-purple-500 rounded-br-md" />
                            </div>

                            {/* Animated Red/Amber Scanning Laser Beam */}
                            <motion.div
                              animate={{ y: ["0%", "100%", "0%"] }}
                              transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
                              className="absolute left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-red-500 to-transparent shadow-[0_0_12px_rgba(239,68,68,0.9)] pointer-events-none"
                            />
                          </div>
                        </div>

                        {/* Camera Controls */}
                        <div className="flex flex-wrap items-center justify-center gap-3 w-full">
                          <button
                            type="button"
                            onClick={captureIdDocSnapshot}
                            disabled={isVerifyingId}
                            className="px-6 py-3 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white rounded-2xl font-black text-xs uppercase tracking-wider shadow-lg flex items-center gap-2 transition-all cursor-pointer border-none disabled:opacity-50"
                          >
                            {isVerifyingId ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Reading & Scanning Card with AI...</span>
                              </>
                            ) : (
                              <>
                                <Camera className="w-4 h-4" />
                                <span>Capture & Scan ID Document</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={stopIdDocCamera}
                            className="px-4 py-3 bg-white/10 hover:bg-white/20 text-slate-300 rounded-2xl font-bold text-xs border-none cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <button
                            type="button"
                            onClick={startIdDocCamera}
                            disabled={isVerifyingId}
                            className="min-h-[50px] p-3 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer border-none"
                          >
                            <Scan className="w-4 h-4" />
                            <span>Scan ID with Live Camera</span>
                          </button>

                          <label className="min-h-[50px] p-3 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer border border-slate-200 dark:border-slate-700">
                            <Upload className="w-4 h-4 text-purple-600" />
                            <span>Upload Document File</span>
                            <input type="file" accept="image/*" onChange={handleIdUpload} className="hidden" disabled={isVerifyingId} />
                          </label>
                        </div>

                        {/* ID Upload & Preview Box */}
                        <div className={cn(
                          "border-2 border-dashed rounded-2xl p-6 flex flex-col items-center justify-center transition-all group relative overflow-hidden min-h-[160px]",
                          idVerificationError ? "border-red-300 bg-red-50/80 dark:bg-red-900/10" : "border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        )}>
                          {isVerifyingId ? (
                            <div className="flex flex-col items-center text-center py-4">
                              <Loader2 className="w-10 h-10 text-purple-600 animate-spin mb-3" />
                              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">Scanning ID document with AI...</p>
                              <p className="text-xs text-slate-500 mt-1">Reading document text and matching against {fullName || "your profile"}</p>
                            </div>
                          ) : verificationIdUrl && verificationMethod === "government_id" ? (
                            <div className="text-center w-full h-full p-2 flex flex-col items-center justify-center relative">
                              <img src={verificationIdUrl} alt="ID Document" className="w-full max-h-48 object-contain rounded-xl shadow-md bg-slate-100 dark:bg-slate-800" />
                              <div className="w-10 h-10 bg-emerald-500 text-white rounded-full flex items-center justify-center shadow-lg absolute top-2 right-2 z-20">
                                <CheckCircle className="w-6 h-6" />
                              </div>
                              <div className="mt-3 flex items-center gap-2">
                                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1 rounded-full border border-emerald-200 dark:border-emerald-800">
                                  ✓ ID Document Verified Successfully
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleRemoveId();
                                  }}
                                  className="px-3 py-1 bg-red-500 text-white rounded-xl shadow hover:bg-red-600 transition-all z-30 flex items-center gap-1.5 border-none cursor-pointer text-xs font-bold"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Remove ID</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="text-center py-4">
                              <div className="w-12 h-12 bg-purple-50 dark:bg-purple-950/30 rounded-2xl flex items-center justify-center text-purple-600 mx-auto mb-2">
                                <Scan className="w-6 h-6" />
                              </div>
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-200 mb-0.5">
                                Tap "Scan ID with Live Camera" or "Upload Document File"
                              </p>
                              <p className="text-[11px] text-slate-400">
                                Accepts National ID, Student ID, PVC, Driver's License or International Passport
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {idVerificationError && (
                      <div className="p-4 bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-900/30 rounded-2xl space-y-2">
                        <p className="text-xs text-red-600 dark:text-red-400 font-bold flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                          <span>{idVerificationError}</span>
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium">
                          If government ID document verification does not work, switch to the <button type="button" onClick={() => setVerificationMethod("face_id")} className="text-purple-600 underline font-bold border-none bg-transparent cursor-pointer">Face ID / Live Selfie</button> option.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Method 2: Face ID Verification */}
                {verificationMethod === "face_id" && (
                  <div className="space-y-4">
                    <div className="p-4 bg-blue-50/60 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/30 rounded-2xl text-xs text-blue-900 dark:text-blue-300 font-medium leading-relaxed flex items-start gap-3">
                      <Camera className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-extrabold block text-slate-900 dark:text-white">Face ID Live Facial Verification</span>
                        Position your face clearly in the camera frame to capture a live selfie verification snapshot for <strong className="font-bold text-slate-900 dark:text-white">{fullName || "your account"}</strong>.
                      </div>
                    </div>

                    {isCameraActive ? (
                      <div className="flex flex-col items-center gap-4 bg-black p-6 rounded-3xl relative overflow-hidden">
                        <div className="relative w-full max-w-sm aspect-square rounded-full border-4 border-dashed border-purple-500 overflow-hidden shadow-2xl flex items-center justify-center">
                          <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                          <div className="absolute inset-0 border-2 border-white/30 rounded-full pointer-events-none" />
                        </div>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={captureFaceSnapshot}
                            disabled={isVerifyingId}
                            className="px-6 py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-2xl font-extrabold text-sm shadow-lg flex items-center gap-2 transition-all cursor-pointer border-none"
                          >
                            {isVerifyingId ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                            <span>Capture & Verify Face</span>
                          </button>
                          <button
                            type="button"
                            onClick={stopCamera}
                            className="px-4 py-3 bg-zinc-800 text-white rounded-2xl font-bold text-xs hover:bg-zinc-700 transition-all cursor-pointer border-none"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : verificationIdUrl && verificationMethod === "face_id" ? (
                      <div className="p-6 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 rounded-3xl flex flex-col items-center text-center space-y-3">
                        <div className="relative w-32 h-32 rounded-full overflow-hidden border-4 border-emerald-500 shadow-xl">
                          <img src={verificationIdUrl} alt="Face Verification Selfie" className="w-full h-full object-cover" />
                        </div>
                        <div className="space-y-1">
                          <p className="font-black text-emerald-900 dark:text-emerald-300 text-sm flex items-center justify-center gap-1.5">
                            <CheckCircle className="w-4 h-4 text-emerald-600" />
                            Face ID Verification Successful!
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">Your live facial selfie has been verified. Click 'Save Changes' below to persist your status.</p>
                        </div>
                        <button
                          type="button"
                          onClick={startCamera}
                          className="px-4 py-2 bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold hover:bg-slate-300 transition-all border-none cursor-pointer"
                        >
                          Retake Face Snapshot
                        </button>
                      </div>
                    ) : (
                      <div className="p-8 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-3xl bg-white dark:bg-slate-900 flex flex-col items-center text-center space-y-4">
                        <div className="w-16 h-16 bg-purple-100 dark:bg-purple-950/30 rounded-2xl flex items-center justify-center text-purple-600">
                          <Camera className="w-8 h-8" />
                        </div>
                        <div>
                          <p className="font-bold text-slate-800 dark:text-slate-200 text-sm">Start Face ID Camera</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Use your device camera to complete facial identity verification.</p>
                        </div>
                        <div className="flex flex-wrap justify-center gap-3">
                          <button
                            type="button"
                            onClick={startCamera}
                            className="px-6 py-3 bg-purple-600 hover:bg-purple-700 text-white font-extrabold text-xs rounded-2xl shadow-lg transition-all flex items-center gap-2 cursor-pointer border-none"
                          >
                            <Camera className="w-4 h-4" />
                            <span>Open Camera Stream</span>
                          </button>

                          <label className="px-5 py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-2xl cursor-pointer transition-all flex items-center gap-2 border border-slate-200 dark:border-slate-700">
                            <Upload className="w-4 h-4" />
                            <span>Upload Selfie Photo</span>
                            <input
                              type="file"
                              accept="image/*"
                              capture="user"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  try {
                                    setIsVerifyingId(true);
                                    setIdVerificationError("");
                                    const base64 = await compressImage(file, 800, 800, 0.85);
                                    const response = await fetch("/api/gemini/verify-face", {
                                      method: "POST",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ faceImageBase64: base64, fullName, schoolName })
                                    });
                                    const result = await response.json();
                                    if (result.matches) {
                                      setVerificationIdUrl(base64);
                                      setFaceVerificationUrl(base64);
                                      setVerificationMethod("face_id");
                                      setIdVerificationSuccess(true);
                                    } else {
                                      setIdVerificationError(result.reason || "Face verification failed.");
                                    }
                                  } catch (err) {
                                    setIdVerificationError("Failed to verify facial selfie photo.");
                                  } finally {
                                    setIsVerifyingId(false);
                                  }
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {idVerificationError && (
                      <p className="text-xs text-red-500 font-bold text-center px-4 py-2.5 bg-red-50 dark:bg-red-900/10 rounded-xl">{idVerificationError}</p>
                    )}
                  </div>
                )}
              </div>
          </div>
          )}
        </div>
      )}

          <button 
            type="submit"
            disabled={loading}
            className="w-full h-16 bg-brand-gradient text-white rounded-2xl font-bold text-lg shadow-lg shadow-purple-200/50 hover:shadow-purple-300/50 transition-all active:scale-[0.98] flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-6 h-6 animate-spin" /> : <><Save className="w-5 h-5" /> Save Changes</>}
          </button>
        </form>
      </div>
      {/* Email & Notification Preferences + Account Management */}
      {activeSection === "security" && (
        <div className="space-y-8">
          {/* Email & Notification Preferences */}
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-100 dark:border-slate-800 p-8 shadow-sm space-y-6 transition-colors">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-orange-50 dark:bg-orange-950/30 flex items-center justify-center text-orange-600">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white">Email &amp; Notification Preferences</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Manage promotional &amp; summary updates. Transactional security &amp; order escrow emails stay active automatically.
                  </p>
                </div>
              </div>
              {emailPrefsSaved && (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 rounded-full">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Preferences Saved
                </span>
              )}
            </div>

            <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900 flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-xs text-emerald-950 dark:text-emerald-200 leading-relaxed">
                <strong>Essential Transactional Emails (Always Enabled):</strong> Email OTP verification, password reset codes, new-device login alerts, order confirmations, escrow payment receipts, courier PIN updates, and refund/dispute decisions cannot be opted out for account protection.
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                {
                  key: "marketingOptIn",
                  title: "Receive Optional Marketing & Digest Emails",
                  desc: "Master consent toggle for non-transactional reminders, promotions, and analytics digests."
                },
                {
                  key: "abandonedCartReminders",
                  title: "Abandoned Cart Reminders",
                  desc: "Helpful reminder emails when items wait in your campus cart."
                },
                {
                  key: "wishlistAlerts",
                  title: "Wishlist Price Drop & Restock Alerts",
                  desc: "Instant alerts when saved items drop in price or come back in stock."
                },
                {
                  key: "promotionsAndDiscounts",
                  title: "Campus Promotions & Favourite Vendors",
                  desc: "Seasonal campus offers and new drops from stores you love."
                },
                {
                  key: "weeklyReports",
                  title: "Weekly Sales / Delivery Summaries",
                  desc: "Weekly earnings, order throughput, and rating summaries for sellers & couriers."
                },
                {
                  key: "monthlyReports",
                  title: "Monthly Performance Statements",
                  desc: "Monthly payout, fulfillment speed, and store analytics digests."
                }
              ].map((item) => {
                const checked = Boolean((emailPrefs as any)[item.key]) && !emailPrefs.unsubscribedAllMarketing;
                return (
                  <label
                    key={item.key}
                    className="flex items-start justify-between gap-4 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 cursor-pointer hover:border-orange-300 transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <Bell className="w-3.5 h-3.5 text-orange-500" />
                        <span>{item.title}</span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{item.desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      disabled={savingEmailPrefs}
                      checked={item.key === "marketingOptIn" ? emailPrefs.marketingOptIn && !emailPrefs.unsubscribedAllMarketing : checked}
                      onChange={(e) => {
                        const val = e.target.checked;
                        const next = {
                          ...emailPrefs,
                          [item.key]: val,
                          ...(item.key === "marketingOptIn" ? { unsubscribedAllMarketing: !val } : val ? { marketingOptIn: true, unsubscribedAllMarketing: false } : {})
                        };
                        void handleSaveEmailPreferences(next);
                      }}
                      className="mt-1 h-5 w-5 accent-orange-600 rounded cursor-pointer shrink-0"
                    />
                  </label>
                );
              })}
            </div>
          </div>

          {/* Account Management */}
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-100 dark:border-slate-800 p-8 shadow-sm space-y-8 transition-colors">
          <div className="flex items-center gap-3">
            <Settings className="w-5 h-5 text-slate-400" />
            <h3 className="text-xl font-bold text-slate-900 dark:text-white">Account Management</h3>
          </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
          {/* Hibernate */}
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Moon className="w-5 h-5 text-blue-500" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">Hibernate Account</h4>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">Temporarily disable your account. You won't be able to sign in until the duration ends.</p>
            <div className="flex gap-2">
              <select 
                value={hibernateDuration}
                onChange={(e) => setHibernateDuration(e.target.value)}
                className="flex-1 h-12 px-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold outline-none focus:border-blue-500 transition-all text-slate-900 dark:text-white"
              >
                <option value="0" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Select Duration</option>
                <option value="1d" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">1 Day</option>
                <option value="3d" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">3 Days</option>
                <option value="1w" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">1 Week</option>
                <option value="2w" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">2 Weeks</option>
                <option value="1m" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">1 Month</option>
                <option value="3m" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">3 Months</option>
              </select>
              <button
                onClick={() => setShowHibernateConfirm(true)}
                disabled={hibernateLoading || hibernateDuration === "0"}
                className="px-6 bg-blue-600 text-white rounded-xl font-bold text-sm hover:bg-blue-700 transition-all disabled:opacity-50"
              >
                {hibernateLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Hibernate"}
              </button>
            </div>
          </div>

          {/* Hibernate Confirmation Modal */}
          <AnimatePresence>
            {showHibernateConfirm && (
              <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
                <motion.div 
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 max-w-md w-full shadow-2xl border border-slate-100 dark:border-slate-800 transition-colors"
                >
                  <div className="w-16 h-16 bg-blue-50 dark:bg-blue-900/20 rounded-2xl flex items-center justify-center text-blue-600 dark:text-blue-500 mx-auto mb-6">
                    <Moon className="w-8 h-8" />
                  </div>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white text-center mb-2">Hibernate Account?</h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400 text-center mb-6 leading-relaxed">
                    Your account and products will be hidden until the hibernation period ends. 
                    You will be signed out immediately.
                  </p>

                  <div className="flex gap-3">
                    <button 
                      onClick={() => setShowHibernateConfirm(false)}
                      disabled={hibernateLoading}
                      className="flex-1 py-4 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-2xl font-bold text-sm hover:bg-slate-100 dark:hover:bg-slate-700 transition-all disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button 
                      onClick={handleHibernate}
                      disabled={hibernateLoading}
                      className="flex-1 py-4 bg-blue-600 text-white rounded-2xl font-bold text-sm hover:bg-blue-700 transition-all shadow-lg shadow-blue-100 dark:shadow-blue-900/20 flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {hibernateLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Hibernate"}
                    </button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          {/* Delete */}
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Trash2 className="w-5 h-5 text-red-500" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">Delete Account</h4>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">Permanently remove your account and all associated data from SHOPIVERSITY.</p>
            <button
              onClick={() => setShowDeleteConfirm(true)}
              disabled={deleteLoading}
              className="w-full h-12 bg-red-50 dark:bg-red-900/10 text-red-600 dark:text-red-400 rounded-xl font-bold text-sm hover:bg-red-100 dark:hover:bg-red-900/20 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {deleteLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Delete Permanently"}
            </button>
          </div>

          {/* Sign Out */}
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <LogOut className="w-5 h-5 text-purple-600" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">Sign Out</h4>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">Securely sign out of your SHOPIVERSITY account on this device.</p>
            <button
              onClick={() => signOut(auth)}
              className="w-full h-12 bg-purple-50 dark:bg-purple-950/10 text-purple-600 rounded-xl font-bold text-sm hover:bg-purple-100 dark:hover:bg-purple-950/20 transition-all flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              Sign Out Now
            </button>
          </div>
        </div>

          {/* Delete Confirmation Modal */}
          <AnimatePresence>
            {showDeleteConfirm && (
              <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
                <motion.div 
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 max-w-md w-full shadow-2xl border border-slate-100 dark:border-slate-800 transition-colors"
                >
                  <div className="w-16 h-16 bg-red-50 dark:bg-red-900/20 rounded-2xl flex items-center justify-center text-red-600 dark:text-red-500 mx-auto mb-6">
                    <Trash2 className="w-8 h-8" />
                  </div>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white text-center mb-2">Delete Account?</h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400 text-center mb-6 leading-relaxed">
                    This action is <span className="text-red-600 font-bold">permanent</span>. 
                    All your products, orders, reviews, and profile data will be erased forever.
                  </p>

                  {deleteError && (
                    <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/30 rounded-2xl text-red-600 dark:text-red-400 text-xs font-bold">
                      {deleteError}
                    </div>
                  )}

                  <div className="flex gap-3">
                    <button 
                      onClick={() => {
                        setShowDeleteConfirm(false);
                        setDeleteError("");
                      }}
                      disabled={deleteLoading}
                      className="flex-1 py-4 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-2xl font-bold text-sm hover:bg-slate-100 dark:hover:bg-slate-700 transition-all disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button 
                      onClick={handleDeleteAccount}
                      disabled={deleteLoading}
                      className="flex-1 py-4 bg-red-600 text-white rounded-2xl font-bold text-sm hover:bg-red-700 transition-all shadow-lg shadow-red-100 dark:shadow-red-900/20 flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {deleteLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Delete"}
                    </button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>
          </div>
        </div>
      )}
    </div>
  );
}
