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
  Loader2,
  MapPin,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { resolveSafeImageSrc, handleSafeImageError } from "../lib/imageFallback";
import VendorVerificationBadge from "./VendorVerificationBadge";
import {
  buildProductShareCaption,
  buildWhatsAppProductShareUrl,
  generateMarketplaceCardPngBlob,
  getProductDiscountPercent,
  getProductDisplayTitle,
  getProductShareUrl,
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
}: ShareProductModalProps) {
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [isGeneratingCard, setIsGeneratingCard] = React.useState(false);
  const [instagramNotice, setInstagramNotice] = React.useState<"copied" | "downloaded" | null>(null);
  const [whatsappNotice, setWhatsappNotice] = React.useState<"copied" | "downloaded" | null>(null);
  const cachedCardBlobRef = React.useRef<{ key: string; blob: Blob | null }>({ key: "", blob: null });

  React.useEffect(() => {
    if (!isOpen) {
      setFeedback(null);
      setCopiedLink(false);
      setInstagramNotice(null);
      setWhatsappNotice(null);
    }
  }, [isOpen, product?.id]);

  // Pre-build the 1080x1350 HD Marketplace Card PNG right when the modal opens
  // so mobile Web Share (`navigator.share({ files })`) executes synchronously inside the tap gesture.
  React.useEffect(() => {
    if (!isOpen || !product) return;
    let cancelled = false;
    const cacheKey = `${product.id}:${product.updatedAt || ""}:${brandColor}:${sellerProfile?.isVerified ? "1" : "0"}`;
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

  const showMoreUrl = getProductShareUrl(product.id, "show");
  const whatsappHref = buildWhatsAppProductShareUrl(product, sellerProfile);
  const whatsappCaption = buildProductShareCaption(product, sellerProfile, "whatsapp");
  const instagramCaption = buildProductShareCaption(product, sellerProfile, "instagram");

  const getOrCreateCardBlob = async (): Promise<Blob | null> => {
    const cacheKey = `${product.id}:${product.updatedAt || ""}:${brandColor}:${sellerProfile?.isVerified ? "1" : "0"}`;
    if (cachedCardBlobRef.current.key === cacheKey && cachedCardBlobRef.current.blob) {
      return cachedCardBlobRef.current.blob;
    }
    const fresh = await generateMarketplaceCardPngBlob(product, sellerProfile, brandColor);
    if (fresh) {
      cachedCardBlobRef.current = { key: cacheKey, blob: fresh };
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
    try {
      await navigator.clipboard.writeText(showMoreUrl);
      setCopiedLink(true);
      showNotice("Product link copied!");
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      showNotice("Copy failed — select link manually");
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
      const cacheKey = `${product.id}:${product.updatedAt || ""}:${brandColor}:${sellerProfile?.isVerified ? "1" : "0"}`;
      const immediateBlob =
        cachedCardBlobRef.current.key === cacheKey ? cachedCardBlobRef.current.blob : null;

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

            {/* Marketplace Product Card Preview (matches ProductCard.tsx + Show More & Buy in Cart) */}
            <div className="bg-slate-50 dark:bg-zinc-950/60 p-3.5 rounded-[1.75rem] border border-slate-200/80 dark:border-zinc-800">
              <div className="bg-white dark:bg-zinc-900 rounded-[1.5rem] border border-slate-200/80 dark:border-zinc-800 p-4 shadow-sm text-left">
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

                {/* Interactive Show More & Buy in Cart Buttons */}
                <div className="grid grid-cols-2 gap-2.5 mt-4 pt-3 border-t border-slate-100 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      if (onShowMore) {
                        onShowMore(product);
                      } else {
                        window.dispatchEvent(new CustomEvent("view-product-detail", { detail: product }));
                      }
                    }}
                    className="h-10 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-800 dark:text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer border border-slate-200 dark:border-zinc-700"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Show More</span>
                  </button>
                  <button
                    type="button"
                    disabled={isOutOfStock}
                    onClick={() => {
                      if (isOutOfStock) return;
                      onClose();
                      if (onBuyInCart) {
                        onBuyInCart(product);
                      } else {
                        window.dispatchEvent(new CustomEvent("buy-product-in-cart", { detail: product }));
                      }
                    }}
                    className={cn(
                      "h-10 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border-none",
                      isOutOfStock
                        ? "bg-slate-200 dark:bg-zinc-800 text-slate-400 cursor-not-allowed"
                        : "text-white shadow-sm hover:opacity-95 active:scale-95 cursor-pointer"
                    )}
                    style={{ backgroundColor: isOutOfStock ? undefined : brandColor }}
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    <span>{isOutOfStock ? "Sold Out" : "Buy in Cart"}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Social Share Actions */}
            <div className="space-y-2.5">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 text-left">
                Send Marketplace Card &amp; Buttons Link (With or Without Downloading)
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* Send to WhatsApp */}
                <button
                  type="button"
                  disabled={isGeneratingCard}
                  onClick={() => handleNativeShareWithCard("whatsapp")}
                  className="h-12 px-4 rounded-2xl bg-[#25D366] hover:bg-[#1fb857] text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-emerald-500/15 transition-all cursor-pointer border-none disabled:opacity-60"
                >
                  {isGeneratingCard ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <MessageCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>Send to WhatsApp</span>
                </button>

                {/* Send to Instagram */}
                <button
                  type="button"
                  disabled={isGeneratingCard}
                  onClick={() => handleNativeShareWithCard("instagram")}
                  className="h-12 px-4 rounded-2xl bg-gradient-to-r from-[#833AB4] via-[#E1306C] to-[#F77737] hover:opacity-95 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-pink-500/15 transition-all cursor-pointer border-none disabled:opacity-60"
                >
                  {isGeneratingCard ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Instagram className="w-4 h-4 shrink-0" />
                  )}
                  <span>Send to Instagram</span>
                </button>
              </div>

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
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
                  <span className="truncate">{copiedLink ? "Copied!" : "Copy Link"}</span>
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
