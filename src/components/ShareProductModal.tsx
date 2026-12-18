import React from "react";
import { Product, UserProfile } from "../types";
import {
  X,
  Share2,
  ShoppingCart,
  Eye,
  Tag,
  Sparkles,
  User as UserIcon,
  MessageCircle,
  Instagram,
  Download,
  Copy,
  Check,
  ExternalLink,
  ArrowUpRight,
  MapPin,
  Store,
  AlertCircle,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { resolveSafeImageSrc, handleSafeImageError } from "../lib/imageFallback";
import VendorVerificationBadge from "./VendorVerificationBadge";
import {
  buildProductHookLine,
  buildProductShareCaption,
  buildProductShareHtmlCaption,
  buildWhatsAppProductShareUrl,
  generateMarketplaceCardPngBlob,
  getProductDiscountPercent,
  getProductDisplayTitle,
  getProductShareUrl,
  getSellerStorefrontShareUrl,
  validatePromoHookText,
} from "../utils/productShareCard";
import { cn } from "../lib/utils";

interface ShareProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: Product | null;
  sellerProfile?: UserProfile | null;
  brandColor?: string;
  senderRole?: "buyer" | "seller";
  onShowMore?: (product: Product) => void;
  onBuyInCart?: (product: Product) => void;
  onVisitStorefront?: (sellerId: string) => void;
}

export default function ShareProductModal({
  isOpen,
  onClose,
  product,
  sellerProfile,
  brandColor = "#ff6b00",
  senderRole = "buyer",
  onShowMore,
  onBuyInCart,
  onVisitStorefront,
}: ShareProductModalProps) {
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [isGeneratingCard, setIsGeneratingCard] = React.useState(false);
  const [instagramNotice, setInstagramNotice] = React.useState<"copied" | "downloaded" | null>(null);
  const [whatsappNotice, setWhatsappNotice] = React.useState<"copied" | "downloaded" | null>(null);
  const [promoText, setPromoText] = React.useState("");
  const [waButtonsConfigured, setWaButtonsConfigured] = React.useState(false);
  const [showWaButtonSender, setShowWaButtonSender] = React.useState(false);
  const [waRecipientPhone, setWaRecipientPhone] = React.useState("");
  const [waButtonChoice, setWaButtonChoice] = React.useState<"buy" | "show" | "storefront">("buy");
  const [isSendingWaButton, setIsSendingWaButton] = React.useState(false);
  const cachedCardBlobRef = React.useRef<{ key: string; blob: Blob | null }>({ key: "", blob: null });

  React.useEffect(() => {
    if (!isOpen) return;
    let active = true;
    fetch("/api/whatsapp/buttons-status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.configured === true) {
          setWaButtonsConfigured(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen]);

  React.useEffect(() => {
    if (!isOpen) {
      setFeedback(null);
      setCopiedLink(false);
      setInstagramNotice(null);
      setWhatsappNotice(null);
    } else if (product) {
      setPromoText(buildProductHookLine(product, sellerProfile));
    }
  }, [isOpen, product?.id]);

  // Pre-build the 1080x1350 HD Marketplace Card PNG right when the modal opens
  // so mobile Web Share (`navigator.share({ files })`) executes synchronously inside the tap gesture.
  // Caption text & pressable buttons live outside the image, so typing promo text doesn't need to re-render the PNG.
  React.useEffect(() => {
    if (!isOpen || !product) return;
    let cancelled = false;
    const cacheKey = `${product.id}:${product.updatedAt || ""}:${brandColor}:${sellerProfile?.isVerified ? "1" : "0"}:v2`;
    if (cachedCardBlobRef.current.key === cacheKey && cachedCardBlobRef.current.blob) {
      return;
    }
    void generateMarketplaceCardPngBlob(product, sellerProfile, brandColor)
      .then((blob) => {
        if (!cancelled && blob) {
          cachedCardBlobRef.current = { key: cacheKey, blob };
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, product, sellerProfile, brandColor]);

  const showNotice = React.useCallback((msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((prev) => (prev === msg ? null : prev));
    }, 3600);
  }, []);

  if (!isOpen || !product) return null;

  const title = getProductDisplayTitle(product);
  const discountPct = getProductDiscountPercent(product);
  const isOutOfStock = product.type === "good" && (product.stock === 0 || product.status === "inactive");
  const isLowStock = product.type === "good" && !isOutOfStock && typeof product.stock === "number" && product.stock < 5;
  const imgSrc =
    (product.imageUrls && product.imageUrls.length > 0 ? product.imageUrls[0] : product.imageUrl) ||
    "/placeholder-product.png";

  const defaultHook = buildProductHookLine(product, sellerProfile);
  const promoValidation = validatePromoHookText(promoText);
  const activePromoText =
    promoValidation.isValid && promoText.trim() ? promoText.trim() : defaultHook;
  const showMoreUrl = getProductShareUrl(product.id, "show");
  const buyInCartUrl = getProductShareUrl(product.id, "buy");
  const storefrontUrl = product.sellerId ? getSellerStorefrontShareUrl(product.sellerId) : "";
  const whatsappHref = buildWhatsAppProductShareUrl(product, sellerProfile, activePromoText);
  const whatsappCaption = buildProductShareCaption(product, sellerProfile, "whatsapp", activePromoText);
  const htmlCaption = buildProductShareHtmlCaption(product, sellerProfile, activePromoText);
  const instagramCaption = buildProductShareCaption(product, sellerProfile, "instagram", activePromoText);
  const cardCacheKey = `${product.id}:${product.updatedAt || ""}:${brandColor}:${sellerProfile?.isVerified ? "1" : "0"}:v2`;

  const getOrCreateCardBlob = async (): Promise<Blob | null> => {
    if (cachedCardBlobRef.current.key === cardCacheKey && cachedCardBlobRef.current.blob) {
      return cachedCardBlobRef.current.blob;
    }
    const fresh = await generateMarketplaceCardPngBlob(product, sellerProfile, brandColor);
    if (fresh) {
      cachedCardBlobRef.current = { key: cardCacheKey, blob: fresh };
    }
    return fresh;
  };

  const triggerDownloadCardBlob = (blob: Blob) => {
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "product";
    anchor.download = `shopiversity-${slug}.png`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(objectUrl);
  };

  const openExternalTabSafely = (url: string) => {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleCopyShareLink = async () => {
    if (!promoValidation.isValid) {
      showNotice(promoValidation.message || "Remove phone numbers, emails, or handles from promo text first.");
      return;
    }
    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.write === "function" &&
        typeof ClipboardItem !== "undefined"
      ) {
        const htmlBlob = new Blob([htmlCaption], { type: "text/html" });
        const textBlob = new Blob([whatsappCaption], { type: "text/plain" });
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": htmlBlob,
            "text/plain": textBlob,
          }),
        ]);
        setCopiedLink(true);
        showNotice("Masked buttons copied! Rich apps show clean Show More / Buy in Cart / Storefront links.");
        window.setTimeout(() => setCopiedLink(false), 2600);
        return;
      }
      await navigator.clipboard.writeText(whatsappCaption);
      setCopiedLink(true);
      showNotice("Promo text & button links copied!");
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      showNotice("Copy failed — select link manually");
    }
  };

  const handleSendWhatsAppButtonMessage = async () => {
    if (!promoValidation.isValid) {
      showNotice(promoValidation.message || "Remove phone numbers, emails, or handles from promo text first.");
      return;
    }
    const cleanedPhone = waRecipientPhone.trim();
    if (!cleanedPhone) {
      showNotice("Enter the buyer's WhatsApp phone number first");
      return;
    }
    setIsSendingWaButton(true);
    try {
      const { auth } = await import("../firebase");
      const token = await auth.currentUser?.getIdToken().catch(() => null);
      if (!token) {
        showNotice("Please sign in to send native WhatsApp button messages");
        return;
      }
      const resp = await fetch("/api/whatsapp/send-product-buttons", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          toPhone: cleanedPhone,
          productId: product.id,
          productName: title,
          price: product.price,
          sellerId: product.sellerId,
          imageUrl: imgSrc,
          promoText: activePromoText,
          buttonType: waButtonChoice,
          origin: typeof window !== "undefined" ? window.location.origin : "",
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.ok) {
        showNotice("Native WhatsApp button message sent!");
        setWaRecipientPhone("");
      } else {
        showNotice(data?.error || "Could not send WhatsApp button message");
      }
    } catch {
      showNotice("Network error sending WhatsApp button message");
    } finally {
      setIsSendingWaButton(false);
    }
  };

  const handleDownloadCardPng = async () => {
    setIsGeneratingCard(true);
    try {
      const blob = await getOrCreateCardBlob();
      if (!blob) {
        showNotice("Could not generate product card image");
        return;
      }
      triggerDownloadCardBlob(blob);
      showNotice("Marketplace Card PNG downloaded!");
    } catch {
      showNotice("Card download failed");
    } finally {
      setIsGeneratingCard(false);
    }
  };

  const tryCopyCardImageToClipboard = async (blob: Blob): Promise<boolean> => {
    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.write === "function" &&
        typeof ClipboardItem !== "undefined"
      ) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        return true;
      }
    } catch {
      // Clipboard image write not permitted in this browser context
    }
    return false;
  };

  const handleNativeShareWithCard = async (channel: "whatsapp" | "instagram") => {
    setIsGeneratingCard(true);
    try {
      const caption = channel === "whatsapp" ? whatsappCaption : instagramCaption;
      const immediateBlob =
        cachedCardBlobRef.current.key === cardCacheKey ? cachedCardBlobRef.current.blob : null;

      // Trigger mobile Web Share immediately with pre-cached blob to preserve user gesture activation
      const attemptWebShare = async (blobToShare: Blob | null): Promise<boolean> => {
        if (!blobToShare || typeof navigator === "undefined" || typeof navigator.share !== "function") {
          return false;
        }
        const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "product";
        const file = new File([blobToShare], `shopiversity-${slug}.png`, { type: "image/png" });

        // Note: combining `files` + `url` makes `canShare` return false on Android Chrome & iOS Safari,
        // so try `{ files, text }` first, then `{ files }`.
        const canShareFilesWithText =
          typeof navigator.canShare === "function" &&
          navigator.canShare({ files: [file], text: caption });
        const canShareFilesOnly =
          typeof navigator.canShare === "function" &&
          navigator.canShare({ files: [file] });

        if (canShareFilesWithText) {
          await navigator.share({
            files: [file],
            title: `${title} on SHOPIVERSITY`,
            text: caption,
          });
          showNotice(
            channel === "instagram"
              ? "Card image shared without downloading!"
              : "Marketplace Card image & links shared to WhatsApp!"
          );
          return true;
        }
        if (canShareFilesOnly) {
          await navigator.clipboard?.writeText(caption).catch(() => {});
          await navigator.share({
            files: [file],
          });
          showNotice("Card image shared directly! Caption & links copied — paste alongside image.");
          return true;
        }
        return false;
      };

      const blob = immediateBlob || (await getOrCreateCardBlob());
      if (await attemptWebShare(blob)) {
        return;
      }

      // Desktop / non-file-share path:
      // 1) Try copying the HD Card PNG image directly to clipboard (zero file download needed!)
      // 2) For WhatsApp, also open WhatsApp Web prefilled with product card summary + Show More & Buy links.
      if (blob) {
        const copiedImg = await tryCopyCardImageToClipboard(blob);
        if (copiedImg) {
          if (channel === "instagram") {
            setInstagramNotice("copied");
            showNotice("HD Card image copied (no download)! Paste (Ctrl+V) in Instagram.");
            openExternalTabSafely("https://www.instagram.com/");
          } else {
            setWhatsappNotice("copied");
            showNotice("HD Card image copied (no download)! Paste (Ctrl+V) in WhatsApp Web.");
            openExternalTabSafely(whatsappHref);
          }
          return;
        }

        // Last-resort download if browser restricts ClipboardItem image writing
        await navigator.clipboard?.writeText(caption).catch(() => {});
        triggerDownloadCardBlob(blob);
        if (channel === "instagram") {
          setInstagramNotice("downloaded");
          showNotice("Card PNG saved & Instagram caption copied!");
          openExternalTabSafely("https://www.instagram.com/");
        } else {
          setWhatsappNotice("downloaded");
          showNotice("Card PNG saved! Attach it in WhatsApp along with your Show More & Buy links.");
          openExternalTabSafely(whatsappHref);
        }
        return;
      }

      await navigator.clipboard?.writeText(caption).catch(() => {});
      if (channel === "whatsapp") {
        openExternalTabSafely(whatsappHref);
      } else {
        openExternalTabSafely("https://www.instagram.com/");
      }
      showNotice("Caption copied — ready to share!");
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        showNotice("Caption copied — ready to share!");
      }
    } finally {
      setIsGeneratingCard(false);
    }
  };

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[180] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 12 }}
          transition={{ duration: 0.2 }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg bg-white dark:bg-zinc-900 rounded-[2rem] border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-zinc-800 shrink-0">
            <div className="flex items-center gap-2.5 text-left">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center text-white shadow-sm"
                style={{ backgroundColor: brandColor }}
              >
                <Share2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white tracking-tight">
                  Share Product Card
                </h3>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {senderRole === "seller" ? "Promote to WhatsApp & Instagram" : "Send Marketplace Card"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              aria-label="Close share modal"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-zinc-800 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center cursor-pointer border-none transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-5 overflow-y-auto">
            {feedback && (
              <div className="px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>{feedback}</span>
              </div>
            )}

            {/* Marketplace Post Preview: Clean Branded Image Card + Separate Caption & Pressable Link Buttons */}
            <div className="bg-slate-100/90 dark:bg-zinc-950/70 p-3.5 rounded-[1.75rem] border border-slate-200/80 dark:border-zinc-800 space-y-2.5">
              {/* Branded Card Image Preview (matches generated PNG — no buttons or caption inside the image) */}
              <div className="bg-gradient-to-br from-orange-50/90 via-slate-50 to-slate-100 dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-950 rounded-[1.5rem] p-3 border border-slate-200/70 dark:border-zinc-800">
                <div className="flex items-center justify-between gap-2 mb-2.5 px-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-white border border-slate-200/80 shadow-xs flex items-center justify-center p-0.5 shrink-0">
                      <img
                        src="/shopiversity-logo.png"
                        alt="Shopiversity logo"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <span className="text-sm font-black tracking-tight leading-none whitespace-nowrap">
                      <span className="text-[#141414] dark:text-white">Shopi</span>
                      <span className="text-[#ff7a00]">versity</span>
                    </span>
                  </div>
                  <span className="text-[9px] font-bold uppercase tracking-widest text-slate-400 whitespace-nowrap">
                    Campus Marketplace
                  </span>
                </div>

                <div className="bg-white dark:bg-zinc-900 rounded-[1.35rem] border border-slate-200/80 dark:border-zinc-800 p-3.5 shadow-sm text-left">
                {/* Image & Badges */}
                <div className="aspect-[16/11] w-full bg-slate-50 dark:bg-zinc-800/50 rounded-2xl relative flex items-center justify-center overflow-hidden mb-3.5 p-2">
                  <img
                    src={resolveSafeImageSrc(imgSrc, "/placeholder-product.png")}
                    alt={title}
                    className="w-full h-full object-contain drop-shadow-sm"
                    onError={(e) =>
                      handleSafeImageError(e, {
                        localFallback: "/placeholder-product.png",
                        fallbackLabel: title,
                      })
                    }
                    referrerPolicy="no-referrer"
                  />

                  <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
                    <span
                      className="bg-white/95 dark:bg-zinc-900/95 px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider shadow-xs border truncate max-w-[65%]"
                      style={{ color: brandColor, borderColor: `${brandColor}35` }}
                    >
                      {product.category}
                    </span>
                    {discountPct > 0 && (
                      <span className="bg-gradient-to-r from-red-600 via-rose-600 to-pink-600 text-white px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider shadow-sm flex items-center gap-1 shrink-0">
                        <Tag className="w-2.5 h-2.5" />
                        -{discountPct}%
                      </span>
                    )}
                  </div>

                  {isOutOfStock ? (
                    <div className="absolute bottom-2.5 left-2.5 bg-red-600 text-white px-2.5 py-1 rounded-lg text-[8.5px] font-black uppercase tracking-wider">
                      Inactive to Buy (Sold Out)
                    </div>
                  ) : isLowStock ? (
                    <div className="absolute bottom-2.5 left-2.5 bg-amber-500 text-white px-2.5 py-1 rounded-lg text-[8.5px] font-black uppercase tracking-wider">
                      Low Stock
                    </div>
                  ) : null}
                </div>

                {/* Promo / Collection Strip */}
                {(product.collectionType?.trim() || product.promoCode?.trim()) && (
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    {product.collectionType?.trim() && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-wider text-white bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500">
                        <Sparkles className="w-2.5 h-2.5" />
                        {product.collectionType.trim()}
                      </span>
                    )}
                    {product.promoCode?.trim() && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-wider font-mono border border-dashed border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300">
                        PROMO: {product.promoCode.trim()}
                      </span>
                    )}
                  </div>
                )}

                <h4 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2 leading-snug mb-2">
                  {title}
                </h4>

                <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                  <span
                    className="text-[9px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider border"
                    style={{
                      color: brandColor,
                      backgroundColor: `${brandColor}15`,
                      borderColor: `${brandColor}30`,
                    }}
                  >
                    {product.condition || "new"}
                  </span>
                  {product.location?.trim() && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-zinc-400">
                      <MapPin className="w-3 h-3" />
                      {product.location.trim()}
                    </span>
                  )}
                </div>

                {/* Price + Seller row */}
                <div className="pt-2.5 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-lg font-black text-slate-900 dark:text-white">
                      ₦{Math.floor(Number(product.price || 0)).toLocaleString()}
                      <span className="text-xs font-medium text-slate-400">.00</span>
                    </span>
                    {product.priceBefore && product.priceBefore > product.price ? (
                      <span className="text-xs font-bold line-through text-slate-400 decoration-rose-500/80">
                        ₦{Math.floor(Number(product.priceBefore)).toLocaleString()}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 dark:text-zinc-300">
                      <UserIcon className="w-3 h-3" style={{ color: brandColor }} />
                      {product.sellerName}
                    </span>
                    <VendorVerificationBadge user={sellerProfile} size="xs" />
                  </div>
                </div>
                </div>
              </div>

              {/* Separate Caption Text (sent outside the image) + Pressable Telegram-Style Link Buttons */}
              <div className="px-1 pt-0.5 space-y-2 text-left">
                <p className="text-xs font-semibold text-slate-800 dark:text-zinc-200 leading-relaxed bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl px-3.5 py-2.5 shadow-xs">
                  {activePromoText}
                </p>

                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={showMoreUrl}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      onClose();
                      if (onShowMore) {
                        onShowMore(product);
                      } else {
                        window.dispatchEvent(new CustomEvent("view-product-detail", { detail: product }));
                      }
                    }}
                    title={`Open product: ${showMoreUrl}`}
                    className="group relative h-11 px-3 rounded-xl bg-white/95 dark:bg-zinc-900/95 hover:bg-sky-50 dark:hover:bg-sky-950/35 text-slate-900 dark:text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all no-underline border border-slate-300/80 dark:border-zinc-700 hover:border-[#2AABEE]/70 shadow-xs active:scale-[0.98]"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#229ED9] shrink-0" />
                    <span className="truncate">Show More</span>
                    <ArrowUpRight className="w-3 h-3 absolute top-1.5 right-1.5 text-slate-400 group-hover:text-[#229ED9] transition-colors" />
                  </a>
                  {isOutOfStock ? (
                    <span
                      aria-disabled="true"
                      className="relative h-11 px-3 rounded-xl bg-slate-200 dark:bg-zinc-800 text-slate-400 font-bold text-xs flex items-center justify-center gap-1.5 border border-slate-300/60 dark:border-zinc-700 cursor-not-allowed select-none"
                    >
                      <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Sold Out</span>
                    </span>
                  ) : (
                    <a
                      href={buyInCartUrl}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                        e.preventDefault();
                        onClose();
                        if (onBuyInCart) {
                          onBuyInCart(product);
                        } else {
                          window.dispatchEvent(new CustomEvent("buy-product-in-cart", { detail: product }));
                        }
                      }}
                      title={`Buy product: ${buyInCartUrl}`}
                      className="group relative h-11 px-3 rounded-xl text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all no-underline shadow-sm hover:opacity-95 active:scale-[0.98] border border-transparent"
                      style={{ backgroundColor: brandColor }}
                    >
                      <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Buy in Cart</span>
                      <ArrowUpRight className="w-3 h-3 absolute top-1.5 right-1.5 text-white/80 group-hover:text-white transition-colors" />
                    </a>
                  )}
                </div>

                {product.sellerId && (
                  <a
                    href={storefrontUrl}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      onClose();
                      if (onVisitStorefront) {
                        onVisitStorefront(product.sellerId);
                      } else {
                        window.dispatchEvent(
                          new CustomEvent("view-seller-store", {
                            detail: { sellerId: product.sellerId, previewSettings: null },
                          })
                        );
                      }
                    }}
                    title={`Visit storefront: ${storefrontUrl}`}
                    className="group relative h-10 w-full px-3 rounded-xl bg-slate-900 dark:bg-white hover:opacity-90 text-white dark:text-slate-900 font-bold text-xs flex items-center justify-center gap-1.5 transition-all no-underline shadow-xs active:scale-[0.98]"
                  >
                    <Store className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Get to My Storefront</span>
                    <ArrowUpRight className="w-3 h-3 absolute top-1.5 right-1.5 opacity-75 group-hover:opacity-100 transition-opacity" />
                  </a>
                )}
              </div>
            </div>

            {/* Editable Customer-Attracting Message */}
            <div className="space-y-2 text-left">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="share-promo-text"
                  className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-zinc-400"
                >
                  Promo Text Sent With Link Buttons
                </label>
                {promoText !== defaultHook && (
                  <button
                    type="button"
                    onClick={() => setPromoText(defaultHook)}
                    className="text-[10px] font-bold text-orange-600 dark:text-orange-400 hover:underline bg-transparent border-none cursor-pointer p-0"
                  >
                    Reset
                  </button>
                )}
              </div>
              <textarea
                id="share-promo-text"
                rows={2}
                maxLength={180}
                value={promoText}
                onChange={(e) => setPromoText(e.target.value)}
                placeholder="Write a catchy line to attract buyers (no phone, email, or handles)..."
                aria-invalid={!promoValidation.isValid}
                className={cn(
                  "w-full rounded-xl border bg-slate-50 dark:bg-zinc-800/70 px-3 py-2 text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 resize-none transition-colors",
                  promoValidation.isValid
                    ? "border-slate-200 dark:border-zinc-700 focus:ring-orange-500/40"
                    : "border-rose-500 dark:border-rose-500 focus:ring-rose-500/40 bg-rose-50/50 dark:bg-rose-950/20"
                )}
              />
              {!promoValidation.isValid ? (
                <p className="flex items-start gap-1.5 text-[11px] font-bold text-rose-600 dark:text-rose-400 leading-snug">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{promoValidation.message}</span>
                </p>
              ) : (
                <p className="text-[10px] font-medium text-slate-400 leading-snug">
                  No phone numbers, email addresses, or social media handles allowed.
                </p>
              )}
              <div className="flex flex-wrap gap-1.5">
                {[
                  {
                    label: "Deal Alert",
                    text:
                      discountPct > 0
                        ? `Hot deal! Grab ${title} at ${discountPct}% OFF before it sells out!`
                        : `Great campus deal! Grab ${title} at ₦${Math.floor(Number(product.price || 0)).toLocaleString()} today!`,
                  },
                  {
                    label: "Limited Time",
                    text: isOutOfStock
                      ? `Currently sold out — tap Show More to check restock updates on ${title}.`
                      : `Selling fast on campus! Tap below to view or buy ${title} before it's gone.`,
                  },
                  {
                    label: "Short & Punchy",
                    text: `Need ${title}? Tap below to see details or buy straight in cart!`,
                  },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setPromoText(preset.text)}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer",
                      promoText === preset.text
                        ? "bg-orange-500 text-white border-orange-500"
                        : "bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:border-orange-300"
                    )}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Social Share Actions */}
            <div className="space-y-2.5">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 text-left">
                Send Marketplace Card &amp; Buttons Link (With or Without Downloading)
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* Send to WhatsApp — direct synchronous link straight to WhatsApp */}
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={!promoValidation.isValid}
                  onClick={(e) => {
                    if (!promoValidation.isValid) {
                      e.preventDefault();
                      showNotice(promoValidation.message || "Remove forbidden contact info from promo text first.");
                      return;
                    }
                    const cachedBlob =
                      cachedCardBlobRef.current.key === cardCacheKey
                        ? cachedCardBlobRef.current.blob
                        : null;
                    if (cachedBlob) {
                      void tryCopyCardImageToClipboard(cachedBlob).then((copied) => {
                        if (copied) {
                          setWhatsappNotice("copied");
                          showNotice("WhatsApp opened! Card image also copied — paste to attach.");
                        } else {
                          showNotice("WhatsApp opened with your promo text & product links!");
                        }
                      });
                    } else {
                      showNotice("WhatsApp opened with your promo text & product links!");
                    }
                  }}
                  className={cn(
                    "h-12 px-4 rounded-2xl bg-[#25D366] hover:bg-[#1fb857] text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-emerald-500/15 transition-all no-underline",
                    !promoValidation.isValid && "opacity-50 cursor-not-allowed"
                  )}
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>Send to WhatsApp</span>
                </a>

                {/* Send to Instagram — direct synchronous link straight to Instagram */}
                <a
                  href="https://www.instagram.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={!promoValidation.isValid}
                  onClick={(e) => {
                    if (!promoValidation.isValid) {
                      e.preventDefault();
                      showNotice(promoValidation.message || "Remove forbidden contact info from promo text first.");
                      return;
                    }
                    void navigator.clipboard
                      ?.writeText(instagramCaption)
                      .catch(() => {})
                      .finally(() => {
                        setInstagramNotice("copied");
                        showNotice("Instagram opened! Caption & links copied — paste in your DM or post.");
                      });
                  }}
                  className={cn(
                    "h-12 px-4 rounded-2xl bg-gradient-to-r from-[#833AB4] via-[#E1306C] to-[#F77737] hover:opacity-95 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-pink-500/15 transition-all no-underline",
                    !promoValidation.isValid && "opacity-50 cursor-not-allowed"
                  )}
                >
                  <Instagram className="w-4 h-4 shrink-0" />
                  <span>Send to Instagram</span>
                </a>
              </div>

              <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 text-left leading-snug">
                Personal WhatsApp chats block custom buttons and hidden links inside text—use <strong className="text-slate-700 dark:text-zinc-200">Copy Buttons</strong> for masked hyperlinks in rich apps, or WhatsApp Business Cloud API for native tappable buttons.
              </p>

              {waButtonsConfigured && (
                <div className="p-3 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 space-y-2 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                      WhatsApp Business Native CTA Button
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowWaButtonSender((prev) => !prev)}
                      className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 hover:underline bg-transparent border-none cursor-pointer p-0"
                    >
                      {showWaButtonSender ? "Hide" : "Send Button"}
                    </button>
                  </div>
                  {showWaButtonSender && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { id: "buy" as const, label: "Buy in Cart" },
                          { id: "show" as const, label: "Show More" },
                          ...(product.sellerId ? [{ id: "storefront" as const, label: "Visit Storefront" }] : []),
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setWaButtonChoice(opt.id)}
                            className={cn(
                              "px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition-colors",
                              waButtonChoice === opt.id
                                ? "bg-emerald-600 text-white border-emerald-600"
                                : "bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 border-emerald-200 dark:border-emerald-800"
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="tel"
                          value={waRecipientPhone}
                          onChange={(e) => setWaRecipientPhone(e.target.value)}
                          placeholder="e.g. 08147204142 or +234..."
                          className="flex-1 min-w-0 h-9 px-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-zinc-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                        />
                        <button
                          type="button"
                          disabled={isSendingWaButton}
                          onClick={handleSendWhatsAppButtonMessage}
                          className="h-9 px-3 rounded-xl bg-[#25D366] hover:bg-[#1fb857] text-white text-[11px] font-bold border-none cursor-pointer disabled:opacity-60 shrink-0"
                        >
                          {isSendingWaButton ? "Sending..." : "Send"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* WhatsApp desktop helper card */}
              {whatsappNotice && (
                <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-left space-y-2">
                  <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                    {whatsappNotice === "copied"
                      ? "Your crisp Shopiversity Card image is copied (no download needed) — paste (Ctrl+V / Cmd+V) directly in WhatsApp Web along with your Show More & Buy links!"
                      : "Your crisp Shopiversity Card PNG was saved — attach it in WhatsApp along with your Show More & Buy in Cart links!"}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={whatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1fb857] text-white text-[11px] font-bold no-underline"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Open WhatsApp
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(whatsappCaption);
                        showNotice("WhatsApp caption & links copied!");
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copy Caption
                    </button>
                  </div>
                </div>
              )}

              {/* Instagram helper card for desktop clipboard / download */}
              {instagramNotice && (
                <div className="p-3.5 rounded-2xl bg-pink-50 dark:bg-pink-950/30 border border-pink-200 dark:border-pink-900/50 text-left space-y-2">
                  <p className="text-xs font-bold text-pink-900 dark:text-pink-200">
                    {instagramNotice === "copied"
                      ? "Your crisp Shopiversity Card image is copied (no download needed)! Paste (Ctrl+V / Cmd+V) directly in Instagram DM or click Save Card below to post on your Feed/Story."
                      : "Your Shopiversity Marketplace Card PNG was saved and your Instagram caption (with Show More & Buy in Cart links) was copied!"}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href="https://www.instagram.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-[11px] font-bold no-underline"
                    >
                      <Instagram className="w-3.5 h-3.5" />
                      Open Instagram
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(instagramCaption);
                        showNotice("Instagram caption copied again!");
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 text-pink-700 dark:text-pink-300 border border-pink-200 dark:border-pink-800 text-[11px] font-bold cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copy Caption
                    </button>
                  </div>
                </div>
              )}

              {/* Utility row: Share Card Image directly / Download Card PNG / Copy Link */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={isGeneratingCard}
                  onClick={() => handleNativeShareWithCard("whatsapp")}
                  className="h-10 px-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer border border-emerald-200/70 dark:border-emerald-900/50 transition-colors"
                  title="Send crisp Marketplace Card image directly without saving"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Send Card</span>
                </button>
                <button
                  type="button"
                  disabled={isGeneratingCard}
                  onClick={handleDownloadCardPng}
                  className="h-10 px-2.5 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer border-none transition-colors"
                  title="Download HD Marketplace Product Card PNG"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Save Card</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyShareLink}
                  className="h-10 px-2.5 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer border-none transition-colors"
                  title="Copy masked hyperlinks (Show More, Buy in Cart, Get to My Storefront) + plain-text fallback"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
                  <span className="truncate">{copiedLink ? "Copied!" : "Copy Buttons"}</span>
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
