import React from "react";
import { ChevronLeft, Download, Lock } from "lucide-react";
import { exportPolicyAsReadOnlyPdf, PolicyPdfPayload } from "../utils/documentExport";

interface PrivacyPolicyProps {
  onBack: () => void;
  onNavigateTerms?: () => void;
  onNavigateCookies?: () => void;
}

export const PRIVACY_PDF_DATA: PolicyPdfPayload = {
  filename: "SHOPIVERSITY_Privacy_Policy.pdf",
  title: "Privacy Policy",
  subtitle: "Nigeria Data Protection Act (NDPA 2023) Compliant",
  updatedLabel: "Updated: December 2026",
  intro:
    "SHOPIVERSITY Technologies Ltd. is committed to safeguarding the personal identity, student records, and escrow payment privacy of every campus buyer and merchant. We practice strict data minimization.",
  entityLines: [
    "Data Controller: Shopiversity Technologies Ltd.",
    "Campus Operations Hub: Serving Federal, State & Private University Campuses Nationwide, Nigeria",
    "Official Inquiries & DPO Email: mailinfo@shopiversity.shop (Response within 48 business hours)"
  ],
  pillars: [
    {
      title: "Escrow Payment Security",
      body: "Card and payment credentials are encrypted via PCI-DSS Level 1 certified gateways (Paystack). SHOPIVERSITY never receives or stores your raw card CVV or banking passwords."
    },
    {
      title: "Data Minimization Principle",
      body: "We collect strictly what is essential to verify student status, execute campus drop-offs, and route bank payouts. We never sell or harvest browsing habits."
    },
    {
      title: "Zero Third-Party Ad Pixels",
      body: "We do not embed third-party surveillance ad networks or data brokers. Phone numbers and drop-off addresses remain protected and are revealed strictly for active order fulfillment."
    }
  ],
  sections: [
    {
      heading: "1. Information We Collect & Why (Strict Data Minimization)",
      paragraphs: [
        "Under the Nigeria Data Protection Act (NDPA 2023), we limit data collection strictly to what is necessary for contract execution, dispute mediation, and student fraud prevention:"
      ],
      bullets: [
        "Account Credentials: Full name, verified mobile telephone number, campus location/hostel, password hash, and Firebase authentication tokens.",
        "Student Identity Verification: Student ID card, matriculation number, or national identification (NIN/BVN verification via regulated APIs) submitted exclusively to unlock seller status and prevent marketplace impersonation.",
        "Escrow Transaction & Logistics Logs: Item details, transaction reference numbers, Seller Handover PIN & courier-sent 6-digit Delivery PIN verification timestamps, campus pickup/drop-off addresses, and courier dispatch contact numbers shared strictly to complete active deliveries.",
        "Customer Support & Feedback Submissions: Support tickets and platform improvement feedback sent through our portal or to mailinfo@shopiversity.shop are retained solely to resolve issues and improve service quality.",
        "Settlement Banking Details: 10-digit NUBAN account number and Nigerian bank code, utilized strictly to disburse approved seller balances via Paystack subaccounts."
      ]
    },
    {
      heading: "2. Third-Party Integrations & Sub-Processors Disclosed",
      paragraphs: [
        "We disclose all third-party services that process data on behalf of SHOPIVERSITY:"
      ],
      bullets: [
        "Paystack Payments Ltd. (PCI-DSS Level 1 Processor): Processes all card payments, direct bank transfers, and automated subaccount merchant payouts. Payment card details are never stored on Shopiversity servers.",
        "Google Cloud & Firebase (Database & Auth Infrastructure): Provides ISO 27001 / SOC 2 compliant database hosting (Firestore) and encrypted user credentials storage.",
        "Brevo (Transactional Email & SMS Gateway): Sends automated order notifications, courier assignments, and security one-time codes (OTPs)."
      ]
    },
    {
      heading: "3. Tracking & Diagnostics Policy",
      paragraphs: [
        "SHOPIVERSITY does not track users across other websites or sell device identifiers. We collect minimal, aggregated performance telemetry (e.g. page rendering times and API failure rates) to troubleshoot connectivity issues on campus networks. You may opt out of non-essential performance tracking through our Cookie & Storage Preferences modal at any time."
      ]
    },
    {
      heading: "4. Your Rights (Access, Correction & Deletion)",
      paragraphs: [
        "Under Nigerian data protection law, you hold the following non-negotiable rights:"
      ],
      bullets: [
        "Right to Rectification: Edit your name, campus address, phone number, and banking details directly inside your profile settings.",
        "Right to Account Hibernation: Temporarily pause your listings and hide your storefront while studying for semester exams.",
        "Account Deletion & Security Compliance Retention: When you delete your account, your public storefront and active profile are removed from the marketplace. However, in accordance with Nigerian fraud-prevention standards, registration records, verification artifacts, product views, wishlist items, cart activity, order/delivery histories, and moderation logs are securely retained in SHOPIVERSITY's restricted Administrative Archive to investigate any suspected criminal activity.",
        "Strict Law Enforcement Disclosure Standard: To ensure we never aid or facilitate harm against any user or requester, retained account records are strictly withheld from private individuals or informal requesters and are only disclosed to recognized law enforcement agencies (such as the Nigeria Police Force, the Economic and Financial Crimes Commission [EFCC], or via a valid court order).",
        "Right to Audit Logs: Access the tamper-proof delivery timestamp records associated with any completed transaction."
      ]
    },
    {
      heading: "5. Data Controller & Compliance Officer Contact",
      paragraphs: [
        "This platform is operated by Shopiversity Technologies Ltd. All privacy inquiries and data subject requests sent to mailinfo@shopiversity.shop are responded to within 48 business hours."
      ]
    }
  ],
  footerAck:
    "Shopiversity Technologies Ltd. — NDPA 2023 Privacy Compliance & Strict Non-Disclosure Notice."
};

export default function PrivacyPolicy({
  onBack,
  onNavigateTerms,
  onNavigateCookies
}: PrivacyPolicyProps) {
  const handleDownloadPdf = () => {
    exportPolicyAsReadOnlyPdf(PRIVACY_PDF_DATA);
  };

  return (
    <div className="min-h-screen bg-white text-black py-6 px-3 sm:px-6 font-serif">
      <div className="max-w-4xl mx-auto space-y-6 pb-20">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/20 pb-4 font-sans">
          <button
            type="button"
            onClick={onBack}
            aria-label="Go back to previous screen"
            className="flex items-center gap-2 text-black bg-white hover:bg-neutral-100 font-bold text-xs px-4 py-2 border border-black cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            Back
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigateTerms && (
              <button
                type="button"
                onClick={onNavigateTerms}
                className="px-3 py-1.5 bg-white hover:bg-neutral-100 text-black border border-black/40 text-xs font-bold cursor-pointer"
              >
                Terms of Service
              </button>
            )}
            {onNavigateCookies && (
              <button
                type="button"
                onClick={onNavigateCookies}
                className="px-3 py-1.5 bg-white hover:bg-neutral-100 text-black border border-black/40 text-xs font-bold cursor-pointer"
              >
                Cookie Policy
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
              Privacy Policy
            </h1>
            <p className="text-xs italic text-black flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              Nigeria Data Protection Act (NDPA 2023) Compliant — Read-Only PDF Download Available
            </p>
            <p className="text-sm text-black pt-1">{PRIVACY_PDF_DATA.intro}</p>
          </header>

          {/* Core Privacy Pillars */}
          <section className="space-y-3">
            <h2 className="text-base font-bold uppercase border-b border-black/30 pb-1">
              Core Privacy Safeguards
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {PRIVACY_PDF_DATA.pillars?.map((pillar, idx) => (
                <div key={idx} className="border border-black/40 p-4 space-y-1.5 bg-white text-black">
                  <h3 className="text-sm font-bold text-black">
                    {idx + 1}. {pillar.title}
                  </h3>
                  <p className="text-xs text-black leading-relaxed">{pillar.body}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Sections 1 - 5 */}
          {PRIVACY_PDF_DATA.sections.map((section, sIdx) => (
            <section key={sIdx} className="space-y-2.5">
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
              </div>
            </section>
          ))}

          <div className="border border-black p-4 text-xs sm:text-sm space-y-1 bg-white text-black">
            <p><strong>Entity:</strong> Shopiversity Technologies Ltd.</p>
            <p><strong>Campus Operations Hub:</strong> Serving Federal, State &amp; Private University Campuses Nationwide, Nigeria</p>
            <p>
              <strong>Official Inquiries &amp; DPO Email:</strong>{" "}
              <a href="mailto:mailinfo@shopiversity.shop" className="underline font-bold text-black">
                mailinfo@shopiversity.shop
              </a>
            </p>
            <p><strong>Response Timeframe:</strong> Privacy inquiries and data subject requests are responded to within 48 business hours.</p>
          </div>
        </article>
      </div>
    </div>
  );
}
