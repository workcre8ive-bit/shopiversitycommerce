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
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { resolveSafeImageSrc, handleSafeImageError } from "../lib/imageFallback";
import VendorVerificationBadge from "./VendorVerificationBadge";
import { getProductDiscountPercent, getProductDisplayTitle } from "../utils/productShareCard";
import { cn } from "../lib/utils";

interface SharedProductSpotlightModalProps {
  product: Product | null;
  sellerProfile?: UserProfile | null;
  onClose: () => void;
  onShowMore: (product: Product) => void;
  onBuyInCart: (product: Product) => void;
  onShare: (product: Product) => void;
}

export default function SharedProductSpotlightModal({
  product,
  sellerProfile,
  onClose,
  onShowMore,
  onBuyInCart,
  onShare,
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
          className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-[2.5rem] border border-slate-200/80 dark:border-zinc-800 shadow-2xl p-5 sm:p-6 my-auto text-left relative"
        >
          {/* Top Bar */}
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
              Shared from SHOPIVERSITY Marketplace
            </span>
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

          {/* Primary Action Buttons: Show More & Buy in Cart */}
          <div className="grid grid-cols-2 gap-3 mt-5 pt-4 border-t border-slate-100 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => onShowMore(product)}
              className="h-12 rounded-2xl bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-900 dark:text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer border border-slate-200 dark:border-zinc-700"
            >
              <Eye className="w-4 h-4" />
              <span>Show More</span>
            </button>
            <button
              type="button"
              disabled={isOutOfStock}
              onClick={() => {
                if (isOutOfStock) return;
                onBuyInCart(product);
              }}
              className={cn(
                "h-12 rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all border-none",
                isOutOfStock
                  ? "bg-slate-200 dark:bg-zinc-800 text-slate-400 cursor-not-allowed"
                  : "text-white shadow-lg hover:opacity-95 active:scale-[0.98] cursor-pointer"
              )}
              style={{ backgroundColor: isOutOfStock ? undefined : brandColor }}
            >
              <ShoppingCart className="w-4 h-4" />
              <span>{isOutOfStock ? "Sold Out" : hasMenuOptions ? "Explore & Buy" : "Buy in Cart"}</span>
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
