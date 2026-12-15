import React from "react";
import { ChevronLeft, Download, Lock } from "lucide-react";
import { exportPolicyAsReadOnlyPdf, PolicyPdfPayload } from "../utils/documentExport";

interface TermsAndConditionsProps {
  onBack: () => void;
  onNavigatePrivacy?: () => void;
  onNavigateRefund?: () => void;
  onNavigateCookies?: () => void;
}

export const TERMS_PDF_DATA: PolicyPdfPayload = {
  filename: "SHOPIVERSITY_Terms_and_Conditions.pdf",
  title: "Terms & Conditions of Service",
  subtitle: "FCCPA 2018 & Nigerian E-Commerce Legal Framework",
  updatedLabel: "Updated: December 2026",
  intro:
    "Please read these Terms of Service carefully before accessing or using SHOPIVERSITY. By creating an account, browsing listings, or initiating a transaction, you agree to be bound by these rules.",
  entityLines: [
    "Operating Entity: Shopiversity Technologies Ltd.",
    "Jurisdiction: Federal Republic of Nigeria | Customer Care & Legal Inquiries: mailinfo@shopiversity.shop",
    "Compliance: Federal Competition and Consumer Protection Act (FCCPA 2018), Nigeria Data Protection Act (NDPA 2023)."
  ],
  pillars: [
    {
      title: "Platform Role & Intermediary Status",
      body: "SHOPIVERSITY operates as a peer-to-peer student marketplace and non-custodial escrow platform. We do not manufacture, stock, or directly retail physical merchant goods. Sellers are independent student merchants."
    },
    {
      title: "72-Hour Escrow Protection",
      body: "Buyer payments are securely held in escrow via Paystack until the buyer confirms satisfactory physical inspection, or until the 72-hour protection inspection countdown expires."
    },
    {
      title: "Authentic Listings & Verified Reviews",
      body: "Fabricated product reviews, fake testimonials, and misleading marketing claims are strictly banned. Only students with completed escrow purchases may submit star ratings and reviews."
    },
    {
      title: "Copyright & Image Rights",
      body: "Sellers warrant that all uploaded listing photos belong to them or are properly licensed. Copyright infringement and unauthorized image theft will result in immediate listing takedown."
    }
  ],
  sections: [
    {
      heading: "1. Escrow Mechanism, Deferred Online Checkout & Delivery Pricing",
      paragraphs: [
        "1.1. When an order is paid for, funds are locked in escrow via PCI-DSS certified gateway tokens. The merchant does not receive payout until delivery handover is verified and the buyer confirms delivery or the 72-hour inspection window elapses.",
        "1.2. Online Checkout Unlocks Strictly After Delivery Company Accepts: Students who choose online payment (Paystack) on standard campus delivery orders cannot pay until the seller selects a Campus Logistics partner AND that delivery company accepts the dispatch. Once accepted, the product subtotal, confirmed delivery fee, and buyer-covered Paystack processing fee (non-refundable once paid) are combined into one checkout total.",
        "1.3. Marketplace & Logistics Commissions: Upon verified delivery clearance, product escrow funds minus platform maintenance commission (5% for goods, 6% for services, calculated strictly on item subtotal) are disbursed to the merchant's linked Nigerian bank account. Separately, SHOPIVERSITY earns 2.5% commission on every delivery fee, while the remaining 97.5% net delivery fare settles to the fulfilling courier company.",
        "1.4. Order-Scoped Communication & Verified Handover PINs: In-app chats and dispatch contact details are strictly scoped to active transactions to prevent phishing and off-platform scams. Pickup and delivery confirmations use dual verification PINs emailed directly to the participating seller, courier, and buyer.",
        "1.5. Prohibition of Off-Platform Payments: Transacting outside the app completely voids all 72-Hour Escrow Protection and refund guarantees. Off-platform payment requests result in account strikes and merchant suspension.",
        "1.6. Campus Logistics, Seller Schedules & Handover Verification: Sellers determine expected delivery timeframes when listing products and assign verified Campus Logistics couriers for dispatch orders. Couriers must confirm seller pickup using the Seller Handover PIN before transit, then send a 6-digit Delivery PIN to the buyer upon arrival so the buyer can enter it on Order Tracking or email to confirm physical receipt."
      ]
    },
    {
      heading: "2. 72-Hour Buyer Protection & Inspection Window",
      paragraphs: [
        "2.1. The buyer holds 72 continuous hours from the recorded handover time to test product functionality, verify clothing size/authenticity, or check device health.",
        "2.2. If the item is defective or missing, the buyer must tap 'Raise Dispute / Request Refund'. This immediately freezes escrow disbursement pending investigation.",
        "2.3. If no action is taken within 72 hours, the escrow automatically clears and releases payout to the merchant. All sales become final after 72 hours."
      ]
    },
    {
      heading: "3. Disputes, Evidence & Resolution Timeline",
      paragraphs: [
        "3.1. When a dispute is filed, the merchant is notified and granted 24 to 48 hours to submit proof of dispatch, handover verification codes, or photographic evidence.",
        "3.2. If the merchant fails to provide valid proof or acknowledge the buyer within 48 hours, full escrow funds (excluding non-refundable Paystack gateway fees already paid) are returned to the buyer.",
        "3.3. SHOPIVERSITY compliance officers serve as neutral mediators in line with the FCCPA 2018 consumer standards."
      ]
    },
    {
      heading: "4. Prohibited Items & Marketplace Conduct",
      paragraphs: [
        "The following items and activities are strictly prohibited on SHOPIVERSITY:",
        "Violation results in immediate listing removal, account termination, and referral to university disciplinary committees or law enforcement where appropriate."
      ],
      bullets: [
        "Academic malpractice materials (leaked examination questions, forged transcripts, unoriginal thesis ghostwriting).",
        "Weapons, fireworks, hazardous chemicals, and illicit or prescription substances.",
        "Stolen goods, pirated intellectual property, or counterfeit electronics.",
        "Incentivized, automated, or fake product reviews."
      ]
    },
    {
      heading: "5. Intellectual Property & Copyright Takedown (DMCA / IP Notice)",
      paragraphs: [
        "5.1. Sellers are solely responsible for ensuring that product photographs, graphic assets, and brand names used in their listings do not infringe on any third party's copyrights or registered trademarks.",
        "5.2. If you are a copyright or trademark owner and believe content on SHOPIVERSITY infringes your rights, please submit a notice to mailinfo@shopiversity.shop with the listing URL, description of the work, and proof of rights. We investigate and remove infringing content within 24-48 hours."
      ]
    },
    {
      heading: "6. Limitation of Liability & Disclaimer",
      paragraphs: [
        "6.1. SHOPIVERSITY provides a software marketplace venue and escrow facilitation service. We make no express warranties regarding merchant merchandise quality beyond enforcing our 72-hour escrow inspection and dispute resolution rules.",
        "6.2. Under no circumstances will SHOPIVERSITY Technologies Ltd. be liable for indirect, incidental, or consequential damages resulting from off-platform agreements between campus users.",
        "6.3. These terms are governed exclusively by the laws of the Federal Republic of Nigeria."
      ]
    },
    {
      heading: "7. Security Retention, Deleted Account Archives & Law Enforcement Disclosure",
      paragraphs: [
        "7.1. Retention After Account Deletion for Criminal & Fraud Prevention: When a buyer, seller, or logistics partner deletes their SHOPIVERSITY account, their public storefront and active marketplace access are removed. However, for community safety, fraud prevention, financial auditing, and investigation of potential criminal or harmful conduct, SHOPIVERSITY securely preserves the account's registration details, submitted verification records, product views, wishlist items, cart interactions, order/delivery/sales histories, and moderation logs inside our restricted Administrative Compliance Archive.",
        "7.2. Strict Non-Disclosure & Prevention of Harm: Archived and active user dossiers are strictly confidential. SHOPIVERSITY will never release any user's personal details, contact information, financial history, or activity records to any private individual, third party, or unauthorized requester, so we do not enable, facilitate, or aid any harm against any user or any requesting party.",
        "7.3. Authorized Law Enforcement Exception Only: Protected user information and archived dossiers will only be disclosed upon receipt and verification of formal legal authorization from recognized law enforcement or statutory anti-corruption authorities—specifically the Nigeria Police Force, the Economic and Financial Crimes Commission (EFCC), or an enforceable warrant/subpoena issued by a Nigerian court of competent jurisdiction."
      ]
    },
    {
      heading: "8. Logistics Non-Refundable Default Deposit, Strike Ladder & Seller Refund Guarantee",
      paragraphs: [
        "8.1. Mandatory ₦5,000 Non-Refundable Default Security Deposit & ₦500 Regional Cap: Every Campus Logistics company must deposit Five Thousand Naira (₦5,000) via Paystack before accepting any delivery contract. This ₦5,000 security deposit is strictly non-refundable and is held as default collateral against failure to collect, loss, or non-delivery. Additionally, SHOPIVERSITY earns 2.5% commission on every delivery fee, and no courier may list in a campus region if their delivery fee exceeds the lowest active regional peer rate by more than Five Hundred Naira (₦500).",
        "8.2. Non-Collection From Seller (₦1,000 Deduction & Reassignment Adjustment): If an assigned delivery company defaults by failing to collect an order from the seller, One Thousand Naira (₦1,000) is immediately deducted from their ₦5,000 non-refundable default deposit and the seller may select a replacement delivery company. If the replacement courier's fee is higher than the original delivery fee, the difference (up to ₦1,000) is deducted out of that ₦1,000 penalty; if the replacement fee is lower than the delivery amount already paid by the buyer, the surplus difference remains with SHOPIVERSITY. Already-paid Paystack transaction fees are never refundable on refunds.",
        "8.3. Three-Strike Courier Enforcement & Restitution Exception: On a 1st default, a formal warning email is issued; on a 2nd default, the logistics account is suspended; on a 3rd default, the logistics account is permanently banned 🚫—unless the courier provides a reasonable cause AND either returns full payment for the product or returns the product in the exact condition it was given.",
        "8.4. Non-Delivery to Buyer — Full ₦5,000 Forfeiture & 5-Working-Day Seller Refund: If a delivery company fails to deliver an entrusted order to the buyer, SHOPIVERSITY has express contractual permission to forfeit the courier's full ₦5,000 default deposit and pay/refund to the seller within five (5) working days the full listed price of the product put on the website."
      ]
    }
  ],
  footerAck:
    "By registering, buying, selling, or delivering on SHOPIVERSITY, you signify your full agreement to these Terms & Conditions, including our Courier-Accepted Online Checkout Gate, 2.5% Delivery Commission, Non-Refundable Paystack Fee Rule, ₦5,000 Non-Refundable Logistics Default Collateral Policy, and Security Archive Policy."
};

export default function TermsAndConditions({
  onBack,
  onNavigatePrivacy,
  onNavigateRefund,
  onNavigateCookies
}: TermsAndConditionsProps) {
  const handleDownloadPdf = () => {
    exportPolicyAsReadOnlyPdf(TERMS_PDF_DATA);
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
            {onNavigatePrivacy && (
              <button
                type="button"
                onClick={onNavigatePrivacy}
                className="px-3 py-1.5 bg-white hover:bg-neutral-100 text-black border border-black/40 text-xs font-bold cursor-pointer"
              >
                Privacy Policy
              </button>
            )}
            {onNavigateRefund && (
              <button
                type="button"
                onClick={onNavigateRefund}
                className="px-3 py-1.5 bg-white hover:bg-neutral-100 text-black border border-black/40 text-xs font-bold cursor-pointer"
              >
                Refund Policy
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
          {/* Masthead */}
          <header className="border-b-2 border-black pb-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs uppercase tracking-widest">
              <span className="font-bold">SHOPIVERSITY TECHNOLOGIES LTD.</span>
              <span>Updated: December 2026</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold uppercase tracking-tight text-black">
              Terms &amp; Conditions of Service
            </h1>
            <p className="text-xs italic text-black flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              FCCPA 2018 &amp; Nigerian E-Commerce Legal Framework — Read-Only PDF Download Available
            </p>
            <p className="text-sm text-black pt-1">
              {TERMS_PDF_DATA.intro}
            </p>
          </header>

          {/* Entity Details */}
          <div className="border border-black p-4 text-xs sm:text-sm space-y-1 bg-white text-black">
            <p>
              <strong>Operating Entity:</strong> Shopiversity Technologies Ltd.
            </p>
            <p>
              <strong>Jurisdiction:</strong> Federal Republic of Nigeria • Customer Care &amp; Legal Inquiries:{" "}
              <a href="mailto:mailinfo@shopiversity.shop" className="underline font-bold text-black">
                mailinfo@shopiversity.shop
              </a>
            </p>
            <p>
              <strong>Compliance:</strong> Federal Competition and Consumer Protection Act (FCCPA 2018), Nigeria Data Protection Act (NDPA 2023).
            </p>
          </div>

          {/* Core Pillars */}
          <section className="space-y-3">
            <h2 className="text-base font-bold uppercase border-b border-black/30 pb-1">
              Core Marketplace Principles
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {TERMS_PDF_DATA.pillars?.map((pillar, idx) => (
                <div key={idx} className="border border-black/40 p-4 space-y-1.5 bg-white text-black">
                  <h3 className="text-sm font-bold text-black">
                    {idx + 1}. {pillar.title}
                  </h3>
                  <p className="text-xs text-black leading-relaxed">{pillar.body}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Sections 1 - 7 */}
          {TERMS_PDF_DATA.sections.map((section, sIdx) => (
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
                  <ul className="list-disc pl-6 space-y-1 text-black">
                    {section.bullets.map((b, bIdx) => (
                      <li key={bIdx}>{b}</li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          ))}

          {/* Bottom Acknowledgment */}
          <footer className="pt-5 border-t-2 border-black text-center">
            <p className="text-xs italic text-black">
              {TERMS_PDF_DATA.footerAck}
            </p>
          </footer>
        </article>
      </div>
    </div>
  );
}
