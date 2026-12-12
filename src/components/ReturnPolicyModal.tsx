import React from "react";
import { X, Download, Lock, ArrowRight } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { exportPolicyAsReadOnlyPdf, PolicyPdfPayload } from "../utils/documentExport";

interface ReturnPolicyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onViewOrders?: () => void;
}

const RETURN_MODAL_PDF_DATA: PolicyPdfPayload = {
  filename: "SHOPIVERSITY_Worry_Free_Return_Policy.pdf",
  title: "Worry-Free Return & Refund Policy",
  subtitle: "Buyer Safeguard & 100% Escrow Lockbox Guarantee",
  updatedLabel: "Updated: December 2026",
  intro:
    "When you place an order on SHOPIVERSITY, your payment is held securely in our Escrow Lockbox. The seller does NOT receive funds until you inspect and approve the item or service.",
  pillars: [
    {
      title: "72 Hr Escrow Inspection Period",
      body: "Take time to test electronics, check textbook pages, or verify clothing fit before releasing payment."
    },
    {
      title: "1-Click Dispute Trigger",
      body: "Report damaged, wrong, or unfulfilled goods directly from your Buyer Order tab to freeze escrow instantly."
    },
    {
      title: "Free Campus Return Courier",
      body: "Verified campus dispatchers pick up return items directly from your hostel or lecture hall."
    },
    {
      title: "Fast Refund Credit",
      body: "Once dispute is verified, 100% of your funds are credited back to your wallet or bank account within 24 hours."
    }
  ],
  sections: [
    {
      heading: "1. Eligible Reasons for Full Refund",
      bullets: [
        "Item arrived broken, torn, or non-functional.",
        "Wrong product, size, or color sent.",
        "Significant difference from photos or specifications.",
        "Order not delivered past scheduled timeline."
      ]
    },
    {
      heading: "2. How to Request a Return or Dispute",
      numbered: [
        "Navigate to your Buyer Dashboard > My Orders.",
        "Click on the order you wish to return and tap 'Request Refund / File Dispute'.",
        "Provide a brief photo or description of the discrepancy.",
        "The SHOPIVERSITY Campus Mediation Team will review and process your refund within 24 hours."
      ]
    }
  ],
  footerAck: "Protected by SHOPIVERSITY Escrow Safeguards & Terms of Service."
};

export default function ReturnPolicyModal({ isOpen, onClose, onViewOrders }: ReturnPolicyModalProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />

          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 12 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="relative w-full max-w-2xl max-h-[90vh] bg-white text-black border border-black shadow-2xl overflow-hidden flex flex-col z-10 font-serif"
          >
            {/* Header */}
            <div className="legal-paper-sheet bg-white text-black border-b-2 border-black p-5 sm:p-6 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-[11px] uppercase tracking-widest font-sans font-bold text-black">
                    SHOPIVERSITY TECHNOLOGIES LTD. · BUYER SAFEGUARD
                  </p>
                  <h2 className="text-lg sm:text-2xl font-bold text-black dark:text-black">
                    Worry-Free Return &amp; Refund Policy
                  </h2>
                  <p className="text-xs italic text-black flex items-center gap-1.5">
                    <Lock className="w-3 h-3" />
                    100% Escrow Lockbox Guarantee
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 bg-white hover:bg-neutral-100 text-black border border-black cursor-pointer shrink-0 font-sans"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* White Typed Body */}
            <div className="legal-paper-sheet p-5 sm:p-8 overflow-y-auto space-y-6 bg-white text-black text-xs sm:text-sm leading-relaxed">
              <div className="border border-black p-4 bg-white text-black space-y-1">
                <h3 className="font-bold text-black text-sm">
                  100% Escrow Lockbox Guarantee
                </h3>
                <p className="text-xs text-black leading-relaxed">
                  {RETURN_MODAL_PDF_DATA.intro}
                </p>
              </div>

              <div className="space-y-2.5">
                <h4 className="font-bold text-black text-sm uppercase border-b border-black/30 pb-1">
                  Protection Safeguards
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {RETURN_MODAL_PDF_DATA.pillars?.map((p, idx) => (
                    <div key={idx} className="p-3.5 border border-black/40 bg-white text-black space-y-1">
                      <p className="font-bold text-black text-xs">
                        {idx + 1}. {p.title}
                      </p>
                      <p className="text-xs text-black">{p.body}</p>
                    </div>
                  ))}
                </div>
              </div>

              {RETURN_MODAL_PDF_DATA.sections.map((sec, sIdx) => (
                <section key={sIdx} className="space-y-2">
                  <h4 className="font-bold text-black text-sm border-b border-black/25 pb-1">
                    {sec.heading}
                  </h4>
                  {sec.bullets && (
                    <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-black">
                      {sec.bullets.map((b, bIdx) => (
                        <li key={bIdx}>{b}</li>
                      ))}
                    </ul>
                  )}
                  {sec.numbered && (
                    <ol className="list-decimal pl-5 space-y-1 text-xs sm:text-sm text-black">
                      {sec.numbered.map((n, nIdx) => (
                        <li key={nIdx}>{n}</li>
                      ))}
                    </ol>
                  )}
                </section>
              ))}
            </div>

            {/* Footer Actions */}
            <div className="p-4 sm:p-5 bg-white border-t border-black flex flex-wrap items-center justify-between gap-2.5 shrink-0 font-sans">
              <button
                type="button"
                onClick={() => exportPolicyAsReadOnlyPdf(RETURN_MODAL_PDF_DATA)}
                className="px-4 py-2 bg-black hover:bg-neutral-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download PDF (Read-Only)
              </button>

              <div className="flex items-center gap-2">
                {onViewOrders && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onViewOrders();
                    }}
                    className="px-4 py-2 bg-white hover:bg-neutral-100 text-black border border-black text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>View My Orders</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 bg-white hover:bg-neutral-100 text-black border border-black text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
