import React from "react";
import { ChevronLeft, Download, Lock, Sliders } from "lucide-react";
import { exportPolicyAsReadOnlyPdf, PolicyPdfPayload } from "../utils/documentExport";

interface CookiesPolicyProps {
  onBack: () => void;
  onOpenCookieSettings?: () => void;
}

export const COOKIES_PDF_DATA: PolicyPdfPayload = {
  filename: "SHOPIVERSITY_Cookies_Policy.pdf",
  title: "Cookies & Local Storage Policy",
  subtitle: "Transparent Storage & Privacy Standards",
  updatedLabel: "Updated: December 2026",
  intro:
    "SHOPIVERSITY respects your privacy. We use minimal, privacy-first cookies and browser storage technologies strictly to operate our campus marketplace, secure escrow payments, and remember your preferences. We do not sell your personal data or utilize intrusive third-party cross-site advertising trackers.",
  pillars: [
    {
      title: "Strictly Necessary (Always Active)",
      body: "Essential for account authentication (Firebase Auth), CSRF protection, shopping cart preservation, and secure Paystack escrow checkout. The site cannot function without these."
    },
    {
      title: "Functional Preferences (Optional)",
      body: "Stores your chosen university/campus filter, theme mode, and audio notification preferences so you don't need to reconfigure them each visit."
    },
    {
      title: "Performance & Error (Opt-In)",
      body: "Aggregated, anonymous telemetry used to diagnose slow network calls, page render speeds, and resolve bugs to maintain platform stability for campus students."
    }
  ],
  sections: [
    {
      heading: "1. What Are Cookies and Local Storage?",
      paragraphs: [
        "Cookies are small data files stored on your device by your web browser when you visit websites. Local Storage (HTML5 Web Storage) is a modern, secure browser storage mechanism that allows web applications to store operational state locally on your device without transmitting it over every network request.",
        "SHOPIVERSITY uses Local Storage primarily for maintaining your active session tokens, saved cart selections, and campus preferences, guaranteeing fast load times even on slow campus Wi-Fi networks."
      ]
    },
    {
      heading: "2. Storage Keys & Purpose Breakdown",
      table: {
        head: ["Key / Cookie Name", "Category", "Purpose", "Lifespan"],
        rows: [
          ["firebase:authUser:*", "Necessary", "Maintains authenticated student session tokens securely.", "Persistent until logout"],
          ["shopiversity_cookie_consent", "Necessary", "Records your cookie choices and consent timestamp.", "1 Year"],
          ["shopiversity_cart_*", "Necessary", "Saves items added to cart across browser refreshes.", "Persistent / cleared on checkout"],
          ["shopiversity_theme", "Functional", "Remembers your display preference.", "Persistent"],
          ["shopiversity_selected_school", "Functional", "Filters products by your selected university campus.", "Persistent"],
          ["shopiversity_auth_mode / session", "Necessary", "Preserves login/verification state and active role during your browser session.", "Session / until sign-out"]
        ]
      }
    },
    {
      heading: "3. Third-Party Services & Integrations",
      paragraphs: [
        "To process payments, ensure verified student identity, and host real-time product catalogs, SHOPIVERSITY works with trusted third-party technical providers:"
      ],
      bullets: [
        "Paystack Payments (PCI-DSS Level 1 Certified): When you initiate online escrow payments, Paystack securely tokenizes credit/debit cards and bank transfers. SHOPIVERSITY never receives or stores your raw card details.",
        "Google Firebase: Used for secure cloud database hosting (Firestore) and multi-factor student authentication under Google Cloud security standards.",
        "Brevo (Transactional Email): Transactional email service used solely to deliver one-time verification passwords (OTPs), order confirmations, and delivery receipts."
      ]
    },
    {
      heading: "4. How to Control or Withdraw Your Consent",
      paragraphs: ["You can adjust or revoke your cookie choices at any time:"],
      bullets: [
        "On-Site Settings: Click the 'Manage Preferences' button at the top of this policy or tap 'Cookie Preferences' in the footer to modify your settings.",
        "Browser Controls: You can block or delete cookies in your browser settings (Chrome, Safari, Firefox, Edge). Note that blocking Strictly Necessary cookies will prevent you from signing in or checking out."
      ]
    },
    {
      heading: "5. Questions & Compliance Inquiries",
      paragraphs: [
        "For questions regarding our use of cookies or local storage, contact our Data Protection Liaison at mailinfo@shopiversity.shop."
      ]
    }
  ],
  footerAck: "Shopiversity Technologies Ltd. — Cookies & Browser Storage Disclosure."
};

export default function CookiesPolicy({ onBack, onOpenCookieSettings }: CookiesPolicyProps) {
  const handleDownloadPdf = () => {
    exportPolicyAsReadOnlyPdf(COOKIES_PDF_DATA);
  };

  return (
    <div className="min-h-screen bg-white text-black py-6 px-3 sm:px-6 font-serif">
      <div className="max-w-4xl mx-auto space-y-6 pb-20">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/20 pb-4 font-sans">
          <button
            type="button"
            onClick={onBack}
            aria-label="Go back to previous page"
            className="flex items-center gap-2 text-black bg-white hover:bg-neutral-100 font-bold text-xs px-4 py-2 border border-black cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            Back
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenCookieSettings && (
              <button
                type="button"
                onClick={onOpenCookieSettings}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-neutral-100 text-black border border-black/40 text-xs font-bold cursor-pointer"
              >
                <Sliders className="w-3.5 h-3.5" />
                Manage Preferences
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="flex items-center gap-1.5 px-4 py-2 bg-black hover:bg-neutral-800 text-white text-xs font-bold cursor-pointer"
              title="Download read-only PDF (cannot be edited)"
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF (Read-Only)
            </button>
          </div>
        </div>

        {/* Typed White Paper Legal Sheet */}
        <article className="legal-paper-sheet bg-white text-black border border-black p-6 sm:p-12 space-y-8 leading-relaxed">
          <header className="border-b-2 border-black pb-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs uppercase tracking-widest">
              <span className="font-bold">SHOPIVERSITY TECHNOLOGIES LTD.</span>
              <span>Updated: December 2026</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold uppercase tracking-tight text-black">
              Cookies &amp; Local Storage Policy
            </h1>
            <p className="text-xs italic text-black flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              Transparent Storage &amp; Privacy Standards — Read-Only PDF Download Available
            </p>
            <p className="text-sm text-black pt-1">{COOKIES_PDF_DATA.intro}</p>
          </header>

          {/* Categories */}
          <section className="space-y-3">
            <h2 className="text-base font-bold uppercase border-b border-black/30 pb-1">
              Cookie &amp; Storage Categories
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {COOKIES_PDF_DATA.pillars?.map((pillar, idx) => (
                <div key={idx} className="border border-black/40 p-4 space-y-1.5 bg-white text-black">
                  <h3 className="text-sm font-bold text-black">{pillar.title}</h3>
                  <p className="text-xs text-black leading-relaxed">{pillar.body}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Numbered Sections */}
          {COOKIES_PDF_DATA.sections.map((section, sIdx) => (
            <section key={sIdx} className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold text-black border-b border-black/25 pb-1">
                {section.heading}
              </h2>
              <div className="space-y-2 text-xs sm:text-sm text-black pl-2 sm:pl-4">
                {section.paragraphs?.map((para, pIdx) => (
                  <p key={pIdx} className="text-black leading-relaxed">
                    {para}
                  </p>
                ))}
                {section.bullets && (
                  <ul className="list-disc pl-6 space-y-1.5 text-black">
                    {section.bullets.map((b, bIdx) => (
                      <li key={bIdx}>{b}</li>
                    ))}
                  </ul>
                )}
                {section.table && (
                  <div className="overflow-x-auto pt-2">
                    <table className="w-full text-left border-collapse border border-black text-xs bg-white text-black">
                      <thead>
                        <tr className="border-b border-black bg-neutral-100">
                          {section.table.head.map((col, cIdx) => (
                            <th key={cIdx} className="p-2.5 border-r border-black last:border-r-0 font-bold text-black uppercase">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {section.table.rows.map((row, rIdx) => (
                          <tr key={rIdx} className="border-b border-black/40 last:border-b-0">
                            {row.map((cell, cellIdx) => (
                              <td
                                key={cellIdx}
                                className={`p-2.5 border-r border-black/30 last:border-r-0 text-black ${
                                  cellIdx === 0 ? "font-mono font-bold" : ""
                                }`}
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}
