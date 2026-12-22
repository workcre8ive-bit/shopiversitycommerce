import React from "react";
import { Product, UserProfile } from "../types";
import {
  X,
  Eye,
  ShoppingCart,
  Tag,
  Sparkles,
  User as UserIcon,
  Share2,
  MapPin,
  ArrowUpRight,
  Store,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { resolveSafeImageSrc, handleSafeImageError } from "../lib/imageFallback";
import VendorVerificationBadge from "./VendorVerificationBadge";
import {
  buildProductHookLine,
  getProductDiscountPercent,
  getProductDisplayTitle,
  getProductShareUrl,
  getSellerStorefrontShareUrl,
} from "../utils/productShareCard";
import { cn } from "../lib/utils";

interface SharedProductSpotlightModalProps {
  product: Product | null;
  sellerProfile?: UserProfile | null;
  onClose: () => void;
  onShowMore: (product: Product) => void;
  onBuyInCart: (product: Product) => void;
  onShare: (product: Product) => void;
  onVisitStorefront?: (sellerId: string) => void;
}

export default function SharedProductSpotlightModal({
  product,
  sellerProfile,
  onClose,
  onShowMore,
  onBuyInCart,
  onShare,
  onVisitStorefront,
}: SharedProductSpotlightModalProps) {
  if (!product) return null;

  const brandColor =
    sellerProfile?.storefrontSettings?.primaryColor ||
    (product as any).sellerPrimaryColor ||
    "#ff6b00";
  const title = getProductDisplayTitle(product);
  const discountPct = getProductDiscountPercent(product);
  const isOutOfStock = product.type === "good" && (product.stock === 0 || product.status === "inactive");
  const isLowStock = product.type === "good" && !isOutOfStock && typeof product.stock === "number" && product.stock < 5;
  const hasMenuOptions = product.category === "Food & Drinks" && Boolean(product.menuItems && product.menuItems.length > 0);
  const imgSrc =
    (product.imageUrls && product.imageUrls.length > 0 ? product.imageUrls[0] : product.imageUrl) ||
    "/placeholder-product.png";
  const showMoreUrl = getProductShareUrl(product.id, "show");
  const buyInCartUrl = getProductShareUrl(product.id, "buy");
  const storefrontUrl = product.sellerId ? getSellerStorefrontShareUrl(product.sellerId) : "";

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[170] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 14 }}
          transition={{ duration: 0.2 }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md my-auto text-left relative"
        >
        <div className="bg-white dark:bg-zinc-900 rounded-[2.25rem] border border-slate-200/80 dark:border-zinc-800 shadow-2xl p-5 sm:p-6">
          {/* Top Bar */}
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-full bg-white border border-slate-200/80 shadow-xs flex items-center justify-center p-0.5 shrink-0">
                <img
                  src="/shopiversity-logo.png?v=4"
                  alt="Shopiversity logo"
                  className="w-full h-full object-contain"
                />
              </div>
              <span className="text-[10.5px] font-black tracking-tight text-slate-500 dark:text-zinc-400 truncate">
                <span className="text-[#141414] dark:text-white">Shopi</span>
                <span className="text-[#ff7a00]">versity</span> Marketplace
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onShare(product)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:text-emerald-600 flex items-center justify-center cursor-pointer border-none transition-colors"
                title="Share to WhatsApp & Instagram"
                aria-label="Share product"
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center cursor-pointer border-none transition-colors"
                aria-label="Close product card"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Image Frame */}
          <div className="aspect-square w-full overflow-hidden bg-slate-50 dark:bg-zinc-800/50 rounded-2xl relative flex items-center justify-center mb-4">
            <img
              src={resolveSafeImageSrc(imgSrc, "/placeholder-product.png")}
              alt={title}
              className="w-11/12 h-11/12 object-contain drop-shadow-md"
              onError={(e) =>
                handleSafeImageError(e, {
                  localFallback: "/placeholder-product.png",
                  fallbackLabel: title,
                })
              }
              referrerPolicy="no-referrer"
            />

            <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
              <span
                className="bg-white/95 dark:bg-zinc-900/95 px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider shadow-sm border max-w-[65%] truncate"
                style={{ color: brandColor, borderColor: `${brandColor}35` }}
              >
                {product.category}
              </span>
              {discountPct > 0 && (
                <span className="bg-gradient-to-r from-red-600 via-rose-600 to-pink-600 text-white px-2.5 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider shadow-md flex items-center gap-1 shrink-0">
                  <Tag className="w-2.5 h-2.5" />
                  -{discountPct}%
                </span>
              )}
            </div>

            {isOutOfStock ? (
              <div className="absolute bottom-3 left-3 bg-red-600 text-white px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider shadow-sm">
                Inactive to Buy (Sold Out)
              </div>
            ) : isLowStock ? (
              <div className="absolute bottom-3 left-3 bg-amber-500 text-white px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider shadow-sm">
                Low Stock
              </div>
            ) : null}
          </div>

          {/* Promo / Collection Strip */}
          {(product.collectionType?.trim() || product.promoCode?.trim()) && (
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              {product.collectionType?.trim() && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[9.5px] font-black uppercase tracking-wider text-white bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500">
                  <Sparkles className="w-3 h-3" />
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

          {/* Product Title */}
          <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug mb-2">
            {title}
          </h3>

          <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
            <span
              className="text-[9.5px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider border"
              style={{
                color: brandColor,
                backgroundColor: `${brandColor}15`,
                borderColor: `${brandColor}30`,
              }}
            >
              {product.condition || "new"}
            </span>
            {product.location?.trim() && (
              <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-500 dark:text-zinc-400">
                <MapPin className="w-3 h-3" />
                {product.location.trim()}
              </span>
            )}
          </div>

          {/* Price + Seller */}
          <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2.5">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                ₦{Math.floor(Number(product.price || 0)).toLocaleString()}
                <span className="text-xs font-medium text-slate-400">.00</span>
              </span>
              {product.priceBefore && product.priceBefore > product.price ? (
                <span className="text-sm font-bold line-through text-slate-400 decoration-rose-500/80">
                  ₦{Math.floor(Number(product.priceBefore)).toLocaleString()}
                </span>
              ) : null}
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <div
                  className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
                  style={{ backgroundColor: `${brandColor}15`, color: brandColor }}
                >
                  <UserIcon className="w-3 h-3" />
                </div>
                <span className="text-xs font-bold text-slate-700 dark:text-zinc-300 truncate">
                  {product.sellerName}
                </span>
              </div>
              <VendorVerificationBadge user={sellerProfile} size="xs" />
            </div>
          </div>
        </div>

        {/* Telegram-Style Attract Text + Attached Inline Linked Buttons: Show More & Buy in Cart */}
        <div className="mt-2.5 space-y-2">
          <div className="px-3.5 py-2.5 rounded-2xl bg-white/95 dark:bg-zinc-900/95 border border-slate-200/80 dark:border-zinc-700/80 shadow-md backdrop-blur-md">
            <p className="text-[11.5px] font-semibold text-slate-700 dark:text-zinc-200 leading-snug text-center">
              {buildProductHookLine(product, sellerProfile)}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <a
              href={showMoreUrl}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                onShowMore(product);
              }}
              title={`Open ${showMoreUrl}`}
              className="group relative h-12 px-3 rounded-2xl bg-white/95 dark:bg-zinc-900/95 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-slate-900 dark:text-white font-bold text-xs flex items-center justify-center gap-2 transition-all no-underline border border-slate-300/80 dark:border-zinc-700 hover:border-[#2AABEE]/70 shadow-lg backdrop-blur-md active:scale-[0.98]"
            >
              <Eye className="w-4 h-4 text-[#229ED9] shrink-0" />
              <span className="truncate">Show More</span>
              <ArrowUpRight className="w-3.5 h-3.5 absolute top-1.5 right-1.5 text-slate-400 group-hover:text-[#229ED9] transition-colors" />
            </a>
            {isOutOfStock ? (
              <span
                aria-disabled="true"
                className="relative h-12 px-3 rounded-2xl bg-slate-200/95 dark:bg-zinc-800/95 text-slate-400 font-bold text-xs flex items-center justify-center gap-2 border border-slate-300/60 dark:border-zinc-700 shadow-lg cursor-not-allowed select-none"
              >
                <ShoppingCart className="w-4 h-4 shrink-0" />
                <span className="truncate">Sold Out</span>
              </span>
            ) : (
              <a
                href={buyInCartUrl}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  onBuyInCart(product);
                }}
                title={`Open ${buyInCartUrl}`}
                className={cn(
                  "group relative h-12 px-3 rounded-2xl text-white font-bold text-xs flex items-center justify-center gap-2 transition-all no-underline shadow-lg hover:opacity-95 active:scale-[0.98] border border-white/15"
                )}
                style={{ backgroundColor: brandColor }}
              >
                <ShoppingCart className="w-4 h-4 shrink-0" />
                <span className="truncate">{hasMenuOptions ? "Explore & Buy" : "Buy in Cart"}</span>
                <ArrowUpRight className="w-3.5 h-3.5 absolute top-1.5 right-1.5 text-white/80 group-hover:text-white transition-colors" />
              </a>
            )}
          </div>
          {product.sellerId && (
            <a
              href={storefrontUrl}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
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
              className="group relative h-11 w-full px-3 rounded-2xl bg-slate-900 dark:bg-white hover:opacity-90 text-white dark:text-slate-900 font-bold text-xs flex items-center justify-center gap-2 transition-all no-underline shadow-lg active:scale-[0.98]"
            >
              <Store className="w-4 h-4 shrink-0" />
              <span className="truncate">Get to My Storefront</span>
              <ArrowUpRight className="w-3.5 h-3.5 absolute top-1.5 right-1.5 opacity-75 group-hover:opacity-100 transition-opacity" />
            </a>
          )}
        </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
