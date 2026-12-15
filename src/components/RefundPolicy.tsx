import React from "react";
import { ChevronLeft, Download, HelpCircle, Lock } from "lucide-react";
import { exportPolicyAsReadOnlyPdf, PolicyPdfPayload } from "../utils/documentExport";

interface RefundPolicyProps {
  onBack: () => void;
  onNavigateSupport?: () => void;
}

export const REFUND_PDF_DATA: PolicyPdfPayload = {
  filename: "SHOPIVERSITY_Refund_and_Return_Policy.pdf",
  title: "Refund & Return Policy",
  subtitle: "72-Hour Campus Escrow Guarantee & Dispute Standard",
  updatedLabel: "Updated: December 2026",
  intro:
    "SHOPIVERSITY operates an audited escrow protection system under Nigerian consumer protection standards. When you purchase on SHOPIVERSITY, the seller is not paid until you inspect and verify your order.",
  pillars: [
    {
      title: "1. 72-Hour Inspection",
      body: "From the moment your campus courier delivers or you meet for physical pickup, you have exactly 72 hours to inspect and test the item."
    },
    {
      title: "2. Dispute Freeze",
      body: "If the item is broken or not as described, tap 'Raise Dispute'. Payout is immediately frozen in escrow and the seller has 24-48 hours to respond."
    },
    {
      title: "3. Prompt Refund",
      body: "If the seller fails to deliver or cannot resolve the issue, full escrow funds are returned to your account via your original payment method."
    }
  ],
  sections: [
    {
      heading: "1. Eligibility for Refunds",
      paragraphs: ["Eligible Situations:"],
      bullets: [
        "Item never delivered by seller or courier.",
        "Item is materially different from product photos and description.",
        "Item is defective, damaged in transit, or non-functional.",
        "Wrong size, color, or variant sent without buyer consent.",
        "Seller cancels the order prior to dispatch."
      ]
    },
    {
      heading: "1B. Ineligible Situations",
      bullets: [
        "Disputes raised after the 72-hour window has expired.",
        "Payments made outside the SHOPIVERSITY app (voids protection).",
        "Perishable food items after physical handover confirmation.",
        "Digital vouchers or event tickets once verified and used.",
        "Damages caused by improper buyer handling or alteration."
      ]
    },
    {
      heading: "2. How to File a Refund or Dispute",
      numbered: [
        "Go to Orders: Navigate to your Transaction History / Orders tab in the SHOPIVERSITY app.",
        "Select Order: Locate the specific order within 72 hours of delivery and click 'Raise Dispute / Request Refund'.",
        "Provide Evidence: Submit clear photos or video showing the defect, package condition, and describe what went wrong.",
        "Seller Response Period: The merchant has 24 to 48 hours to offer a replacement, repair, or accept the refund.",
        "Mediation & Resolution: If the dispute is unresolved, the SHOPIVERSITY Support team audits the case and releases the funds accordingly."
      ]
    },
    {
      heading: "3. Refund Processing Times & Non-Refundable Paystack Fees",
      paragraphs: ["Once a refund is approved by our compliance team:"],
      bullets: [
        "Paystack Card / Bank Reversal: Approved refunds are sent back to your original payment card, campus wallet, or Nigerian bank account within 24 hours to 5 business days depending on your issuing bank.",
        "Paystack Fee Non-Refundable: Payment processing fees already charged by Paystack upon transaction checkout cannot be refunded. Every approved buyer refund excludes the Paystack transaction fee paid, while SHOPIVERSITY adds zero extra refund fee."
      ]
    },
    {
      heading: "3B. Courier Non-Delivery ₦5,000 Deposit Forfeiture & 5-Working-Day Seller Refund",
      bullets: [
        "Non-Refundable Courier Default Deposit: Every delivery partner's ₦5,000 default deposit is non-refundable. Failure to collect from the seller deducts ₦1,000 (used first to cover higher replacement delivery fee differences, while lower-fee surpluses paid by the buyer stay with SHOPIVERSITY) and increments strikes (1st: warning email, 2nd: suspended, 3rd: banned 🚫 unless reasonable cause and full product/payment restitution).",
        "5-Working-Day Seller Website Price Compensation: When a delivery company fails to deliver an order to the buyer, SHOPIVERSITY exercises permission to forfeit their full ₦5,000 deposit and pays/refunds the seller within five (5) working days the full listed price of the product placed on the website."
      ]
    },
    {
      heading: "4. Physical Return Logistics",
      paragraphs: ["Where physical return of an item is required (e.g. incorrect apparel size or electronics):"],
      bullets: [
        "Seller Error: If the seller sent an incorrect or defective item, the seller is responsible for campus return logistics or pickup.",
        "Safe Handover: Hand the item back to an official campus courier or meet at a designated university security post. Both parties must confirm handover in the app to close the dispute."
      ]
    },
    {
      heading: "5. Crucial Buyer Protection Notice & Dispute Escalation",
      paragraphs: [
        "Never agree to pay sellers or delivery riders outside the SHOPIVERSITY app, and never reveal your 6-digit Delivery PIN before physically receiving and inspecting your item. External transfers or sharing PINs prematurely compromise 72-Hour Escrow Protection.",
        "Have questions regarding an active dispute? Reach out to our Dispute Resolution Desk at mailinfo@shopiversity.shop."
      ]
    }
  ],
  footerAck: "Shopiversity Technologies Ltd. — 72-Hour Campus Escrow & Refund Policy."
};

export default function RefundPolicy({ onBack, onNavigateSupport }: RefundPolicyProps) {
  const handleDownloadPdf = () => {
    exportPolicyAsReadOnlyPdf(REFUND_PDF_DATA);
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
            {onNavigateSupport && (
              <button
                type="button"
                onClick={onNavigateSupport}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-neutral-100 text-black border border-black/40 text-xs font-bold cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                Contact Support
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
              Refund &amp; Return Policy
            </h1>
            <p className="text-xs italic text-black flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              72-Hour Campus Escrow Guarantee &amp; Dispute Standard — Read-Only PDF Download Available
            </p>
            <p className="text-sm text-black pt-1">{REFUND_PDF_DATA.intro}</p>
          </header>

          {/* 3-Step Escrow Summary */}
          <section className="space-y-3">
            <h2 className="text-base font-bold uppercase border-b border-black/30 pb-1">
              Escrow Refund Timeline
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {REFUND_PDF_DATA.pillars?.map((pillar, idx) => (
                <div key={idx} className="border border-black/40 p-4 space-y-1.5 bg-white text-black">
                  <h3 className="text-sm font-bold text-black">{pillar.title}</h3>
                  <p className="text-xs text-black leading-relaxed">{pillar.body}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Sections */}
          {REFUND_PDF_DATA.sections.map((section, sIdx) => (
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
                {section.numbered && (
                  <ol className="list-decimal pl-6 space-y-1.5 text-black">
                    {section.numbered.map((n, nIdx) => (
                      <li key={nIdx}>{n}</li>
                    ))}
                  </ol>
                )}
              </div>
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}
