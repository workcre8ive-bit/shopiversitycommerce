import React from "react";
import { 
  HeartHandshake, 
  MessageSquare, 
  Mail, 
  User, 
  HelpCircle, 
  ChevronDown, 
  ChevronUp, 
  Send, 
  ShieldCheck, 
  Clock, 
  AlertCircle,
  ArrowLeft,
  ThumbsUp,
  MessageCircle,
  Loader2,
  Lock,
  FileText
} from "lucide-react";
import { UserProfile } from "../types";
import { motion, AnimatePresence } from "motion/react";
import { cn } from "../lib/utils";
import { db, auth } from "../firebase";
import { collection, addDoc } from "firebase/firestore";
import { handleFirestoreError, OperationType } from "../lib/firebase-errors";

interface SupportPageProps {
  user: UserProfile | null;
  onBack?: () => void;
  mode?: "support" | "feedback";
}

export default function SupportPage({ user, onBack, mode = "support" }: SupportPageProps) {
  const [senderName, setSenderName] = React.useState(user?.displayName || "");
  const [selectedCategory, setSelectedCategory] = React.useState("");
  const [subject, setSubject] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [medium] = React.useState<"email">("email");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [submitted, setSubmitted] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [expandedFaq, setExpandedFaq] = React.useState<number | null>(null);

  const supportEmail = "mailinfo@shopiversity.shop";

  React.useEffect(() => {
    if (user?.displayName) {
      setSenderName(user.displayName);
    }
  }, [user]);

  const handleAction = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      // 1. Write to database
      const currentUid = auth.currentUser?.uid || user?.uid || "guest";
      const currentEmail = (auth.currentUser?.email || user?.email || "").trim();

      const ticketData = {
        userId: currentUid,
        userEmail: currentEmail || "guest@shopiversity.com",
        userName: senderName || user?.displayName || "Guest user",
        category: selectedCategory || (mode === "support" ? "Support Inquiry" : "Feedback"),
        mode,
        medium: "email",
        recipientInbox: supportEmail,
        subject: subject || selectedCategory || "General Inquiry",
        message,
        status: "open",
        createdAt: new Date().toISOString()
      };
      const docRef = await addDoc(collection(db, "supportTickets"), ticketData);
      const generatedTicketId = `TCK-${docRef.id.slice(-6).toUpperCase()}`;

      // 1b. Persist into admin_inbox for live Admin Dashboard Desk viewing
      try {
        const userCode = user?.uniqueCode || user?.userCode || (currentUid !== "guest" ? `USR-${currentUid.substring(0, 6).toUpperCase()}` : "USR-GUEST");
        await addDoc(collection(db, "admin_inbox"), {
          source: mode === "feedback" ? "feedback" : "support",
          ticketId: generatedTicketId,
          fromEmail: currentEmail || "guest@shopiversity.com",
          fromName: senderName || user?.displayName || "Guest user",
          userId: currentUid,
          userCode,
          toEmail: supportEmail,
          forwardedTo: "executive-desk",
          category: selectedCategory || (mode === "support" ? "Support Inquiry" : "Feedback"),
          subject: subject || selectedCategory || "General Inquiry",
          message,
          status: "unread",
          createdAt: new Date().toISOString()
        });
      } catch (inboxErr) {
        console.warn("Admin inbox mirror write notice:", inboxErr);
      }

      // 2. Dispatch live email to mailinfo@shopiversity.shop & customer confirmation via Brevo backend
      try {
        if (mode === "support") {
          const res = await fetch("/api/send-support-ticket", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userEmail: currentEmail,
              userName: senderName || user?.displayName || "Student",
              category: selectedCategory || "General Inquiry",
              subject: subject || "Support Request",
              message,
              mode,
              ticketId: generatedTicketId
            })
          });
          if (!res.ok) {
            console.warn("Support email dispatch returned non-OK status:", res.status);
          }
        } else {
          const res = await fetch("/api/send-feedback", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userEmail: currentEmail,
              userName: senderName || user?.displayName || "Student",
              feedbackType: selectedCategory || "Platform Feedback",
              message,
              campus: user?.campus || "Campus"
            })
          });
          if (!res.ok) {
            console.warn("Feedback email dispatch returned non-OK status:", res.status);
          }
        }
      } catch (emailErr) {
        console.warn("Backend Brevo dispatch notice:", emailErr);
      }

      setSubmitted(true);
      setSubject("");
      setSelectedCategory("");
      setMessage("");
    } catch (err: any) {
      console.error("Error submitting ticket:", err);
      setError("Failed to process your request. Please try again.");
      handleFirestoreError(err, OperationType.WRITE, "supportTickets");
    } finally {
      setIsSubmitting(false);
    }
  };

  const faqs = [
    {
      q: "How does SHOPIVERSITY 72-Hour Escrow protect buyers and sellers?",
      a: "When you pay via Paystack on SHOPIVERSITY, your money is held safely in escrow. Funds are only released to the seller after delivery/pickup PIN verification is completed and either the buyer confirms satisfaction or the 72-hour inspection window expires without an open dispute."
    },
    {
      q: "How do Campus Logistics deliveries and Handover PINs work?",
      a: "Sellers configure their expected delivery timeframe when listing a product and assign a verified Campus Logistics partner (or update the courier before pickup). When the courier arrives to pick up the package, they verify the Seller Handover PIN emailed to both seller and courier. Upon arrival at the buyer's drop-off point, the courier enters the buyer's 6-digit Delivery PIN (also emailed to both buyer and courier) to advance order tracking to Delivered."
    },
    {
      q: "Should I share my 6-digit Delivery PIN before receiving my item?",
      a: "Never! Your 6-digit Delivery PIN is proof that the courier has physically handed the package to you. Only provide the PIN after inspecting the parcel in person, and never share it over chat or phone before delivery."
    },
    {
      q: "What should I do if my order is delayed, damaged, or not delivered?",
      a: "Open your Orders tab and tap 'Raise Dispute / Request Refund' within the 72-hour protection window. This immediately freezes escrow payout while our compliance desk reviews order tracking logs, PIN timestamps, and uploaded photos."
    },
    {
      q: "Can I pay sellers or couriers outside the SHOPIVERSITY app?",
      a: "No. Off-platform transfers, private cash payments, or bypassing checkout automatically void all 72-Hour Escrow Protection and refund rights, and can trigger account strikes or permanent suspension."
    },
    {
      q: "How do sellers choose delivery timing or change a hired courier?",
      a: "The delivery timeframe displayed on orders comes directly from the schedule set by the seller on the product listing. While awaiting courier pickup, sellers can monitor their dispatch status or switch to another available campus courier right from their Sales Orders view."
    },
    {
      q: "How do I verify my Student ID and unlock seller features?",
      a: "Go to Profile Settings, open the Verification section, enter your campus and academic details, and upload a valid Student ID photo alongside a quick selfie check so buyers can trust your storefront."
    },
    {
      q: "How do I withdraw my seller earnings?",
      a: "Link your Nigerian NUBAN bank account inside 'Earnings & Payouts'. Once an order completes delivery and clears the escrow protection window (minus the 5% platform fee), payouts can be withdrawn directly to your bank account within 24 to 48 hours."
    },
    {
      q: "What is the One Dollar ($1) section on SHOPIVERSITY?",
      a: "The One Dollar ($1) marketplace highlights verified campus deals and affordable essentials priced around the $1 / equivalent naira tier, protected by the same Paystack checkout, courier tracking, and 72-hour escrow safeguards."
    },
    {
      q: "What is the 3-strike policy and how does moderation work?",
      a: "Any user who lists prohibited items, fails verified fulfillment obligations, commits scam attempts, or pushes off-platform payments receives an official strike. Accumulating 3 strikes results in permanent account suspension."
    },
    {
      q: "How do I contact Customer Support or send Feedback directly?",
      a: "Submit any issue or suggestion using the Customer Support or Feedback & Help forms on this page, or email mailinfo@shopiversity.shop directly. All platform support tickets and feedback submissions are routed straight to mailinfo@shopiversity.shop, with typical replies within 2 hours during 8:00 AM – 10:00 PM."
    }
  ];

  if (!user) {
    return (
      <div className="max-w-4xl mx-auto space-y-8 pb-20 px-4">
        {onBack && (
          <button 
            onClick={onBack}
            className="flex items-center gap-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors group border-none bg-transparent cursor-pointer outline-none"
          >
            <ArrowLeft className="w-5 h-5 group-hover:-translate-x-1 transition-transform" />
            <span className="text-xs font-black uppercase tracking-widest">Back to Market</span>
          </button>
        )}
        <div className="bg-white dark:bg-zinc-900 border border-slate-100 dark:border-zinc-800 p-10 rounded-[2.5rem] shadow-xl text-center space-y-6">
          <div className="w-16 h-16 bg-orange-100 dark:bg-orange-950/20 text-orange-600 rounded-3xl flex items-center justify-center mx-auto">
            <Lock className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">Authentication Required</h2>
            <p className="text-sm font-medium text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Sign in to submit tracked tickets or feedback directly through the app, or reach our desk anytime at{" "}
              <a href={`mailto:${supportEmail}`} className="font-bold text-[#ff6b00] underline">
                {supportEmail}
              </a>.
            </p>
          </div>
          <div className="flex justify-center">
            <button
              onClick={() => {
                window.dispatchEvent(new CustomEvent('switch-tab', { detail: 'settings' }));
              }}
              className="px-6 h-12 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-orange-500/10 cursor-pointer border-none"
            >
              Sign In / Register
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-20 px-4">
      {onBack && (
        <button 
          onClick={onBack}
          className="flex items-center gap-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors group"
        >
          <ArrowLeft className="w-5 h-5 group-hover:-translate-x-1 transition-transform" />
          <span className="text-xs font-black uppercase tracking-widest">Back to Market</span>
        </button>
      )}
      
      {/* Header Banner */}
      <div className="bg-brand-gradient p-8 sm:p-10 rounded-[2.5rem] text-white shadow-xl relative overflow-hidden">
        <div className="relative z-10 space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-white/20 rounded-full text-[10px] font-black uppercase tracking-widest backdrop-blur-md">
            {mode === "support" ? (
              <>
                <HeartHandshake className="w-3.5 h-3.5" />
                Customer Support Hub
              </>
            ) : (
              <>
                <ThumbsUp className="w-3.5 h-3.5" />
                Feedback & Advancements
              </>
            )}
          </div>
          
          <h1 className="text-3xl sm:text-4xl font-black italic tracking-tighter leading-tight !text-white">
            {mode === "support" ? "Report an issue or task" : "Suggest App Advancements"}
          </h1>
          
          <p className="text-purple-100 font-medium text-sm sm:text-base max-w-xl">
            {mode === "support" 
              ? "For any customer, vendor, or delivery inquiry regarding escrow safety, payment issues, courier verification, or listings."
              : "Tell us how we can introduce new features, improve the User Experience, or make SHOPIVERSITY more convenient for everyone."
            }
          </p>

          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-black/20 rounded-xl text-xs font-bold text-white/95">
            <Mail className="w-3.5 h-3.5 shrink-0" />
            <span>Direct Desk Inbox:</span>
            <a href={`mailto:${supportEmail}`} className="underline font-black text-amber-200 hover:text-white">
              {supportEmail}
            </a>
          </div>
        </div>
        <div className="absolute top-0 right-0 w-48 h-48 bg-white/10 rounded-full -mr-16 -mt-16 blur-2xl opacity-40 pointer-events-none" />
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-6 sm:p-10 rounded-[2.5rem] shadow-xl space-y-8">
        {submitted ? (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="text-center py-10 space-y-6"
          >
            <div className="w-20 h-20 bg-purple-50 dark:bg-purple-950/20 text-purple-600 rounded-3xl flex items-center justify-center mx-auto">
              <Send className="w-10 h-10" />
            </div>
            <div className="space-y-2">
              <h3 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                {mode === "support" ? "Support Request Sent!" : "Feedback Sent!"}
              </h3>
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Your {mode === "support" ? "customer support inquiry" : "feedback"} has been dispatched to{" "}
                <strong className="text-slate-800 dark:text-slate-200">{supportEmail}</strong>
                {user?.email ? ` and a confirmation copy was sent to ${user.email}.` : "."}
              </p>
            </div>
            <button 
              onClick={() => setSubmitted(false)}
              className="px-8 py-3.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black uppercase tracking-widest transition-all"
            >
              Submit Another {mode === "support" ? "Inquiry" : "Feedback"}
            </button>
          </motion.div>
        ) : (
          <form onSubmit={handleAction} className="space-y-6">
            {error && (
              <div className="p-4 bg-red-50 dark:bg-red-950/10 border border-red-100 dark:border-red-900/20 rounded-xl text-red-600 dark:text-red-400 text-xs font-bold leading-relaxed">
                {error}
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs font-black text-slate-400 uppercase tracking-widest ml-1">Your Full Name</label>
              <input 
                type="text"
                required
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                placeholder="Enter your full name"
                className="w-full px-5 py-3.5 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-850 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:border-purple-500 transition-all font-bold text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-black text-slate-400 uppercase tracking-widest ml-1">
                {mode === "support" ? "Support Category" : "Feedback Category"}
              </label>
              <select
                required
                value={selectedCategory}
                onChange={(e) => {
                  setSelectedCategory(e.target.value);
                  if (e.target.value !== "others") {
                    setSubject(e.target.value);
                  } else {
                    setSubject("");
                  }
                }}
                className="w-full px-5 py-3.5 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-850 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:border-purple-500 transition-all font-bold text-sm text-slate-900 dark:text-white cursor-pointer"
              >
                <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="" disabled>-- Select a category --</option>
                {mode === "support" ? (
                  <>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Order & Delivery Issue">Order & Delivery Issue</option>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Courier & Handover PIN Assistance">Courier & Handover PIN Assistance</option>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Escrow Dispute or Refund">Escrow Dispute or Refund</option>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Payment Receipt / Failure Notice">Payment Receipt / Failure Notice</option>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Vendor Listing Issue">Vendor Listing Issue</option>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Student ID Verification Inquiry">Student ID Verification Inquiry</option>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Report Suspicious Activity / Fraud">Report Suspicious Activity / Fraud</option>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="others">Others (Specify below)</option>
                  </>
                ) : (
                  <>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Feature Suggestion / Enhancement Request">Feature Suggestion / Enhancement Request</option>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="UI/UX Design & Theme Customization">UI/UX Design & Theme Customization</option>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Logistics & Delivery Experience">Logistics & Delivery Experience</option>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Payout & Balances Simplification">Payout & Balances Simplification</option>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Security or Privacy suggestion">Security or Privacy Suggestion</option>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="General Praise / Review">General Praise / Review</option>
                    <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="others">Others (Specify below)</option>
                  </>
                )}
              </select>
            </div>

            <AnimatePresence>
              {selectedCategory === "others" && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-2 overflow-hidden"
                >
                  <label className="text-xs font-black text-slate-400 uppercase tracking-widest ml-1">Specify Your Own Subject</label>
                  <input 
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Enter your custom subject manually"
                    className="w-full px-5 py-3.5 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-850 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:border-purple-500 transition-all font-bold text-sm text-slate-900 dark:text-white"
                  />
                </motion.div>
              )}
            </AnimatePresence>

            <div className="space-y-2">
              <label className="text-xs font-black text-slate-400 uppercase tracking-widest ml-1">Detailed Message</label>
              <textarea 
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={5}
                placeholder={mode === "support" ? "What app issue or problem did you experience? Include your order ID if applicable..." : "What is your suggestion to make SHOPIVERSITY better? Be descriptive!"}
                className="w-full px-5 py-3.5 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-850 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:border-purple-500 transition-all font-bold text-sm text-slate-900 dark:text-white resize-none"
              />
            </div>

            <button 
              type="submit"
              disabled={isSubmitting}
              className="w-full py-4.5 rounded-2xl font-black uppercase tracking-widest text-xs transition-all flex items-center justify-center gap-2 active:scale-95 text-white shadow-lg bg-purple-600 hover:bg-purple-700 hover:shadow-purple-600/10"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Sending to {supportEmail}...
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  {mode === "support" ? "Send to Customer Support" : "Send Feedback"}
                </>
              )}
            </button>
          </form>
        )}
      </div>

      {/* Conditionally render FAQs ONLY on support mode */}
      {mode === "support" && (
        <div className="space-y-6">
          <div className="text-center">
            <h2 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight italic">Frequently Asked Questions</h2>
            <p className="text-sm text-slate-400 font-medium">Find clear answers on Escrow, Campus Logistics, PIN Verification, and Payouts.</p>
          </div>
          
          <div className="space-y-3">
            {faqs.map((f, i) => {
              const isOpen = expandedFaq === i;
              return (
                <div 
                  key={`faq-${i}`}
                  className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl overflow-hidden transition-all shadow-sm"
                >
                  <button
                    onClick={() => setExpandedFaq(isOpen ? null : i)}
                    className="w-full flex items-center justify-between p-5 text-left font-bold text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors"
                  >
                    <span>{f.q}</span>
                    {isOpen ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
                  </button>
                  <AnimatePresence>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                      >
                        <div className="p-5 pt-0 border-t border-slate-50 dark:border-slate-850 text-sm text-slate-500 dark:text-slate-400 leading-relaxed font-semibold">
                          {f.a}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
