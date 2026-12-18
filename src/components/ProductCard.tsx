import React from "react";
import { CartItem, Product } from "../types";
import { ShoppingCart, Tag, User as UserIcon, Package, AlertTriangle, Truck, MapPin, Star, Layout, Zap, Globe, Store, MessageSquare, Trash2, ChevronLeft, ChevronRight, Heart, Sparkles, Share2 } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "../lib/utils";
import { getInCartQuantity, resolveAvailableStockForProduct } from "../lib/cartStock";
import ReportModal from "./ReportModal";
import ProductDetail from "./ProductDetail";
import ShareProductModal from "./ShareProductModal";
import { db } from "../firebase";
import { collection, query, where, onSnapshot, deleteDoc, doc, getDocs } from "firebase/firestore";
import { UserProfile } from "../types";
import { toggleWishlist, isProductInWishlist, isSignedInBuyerAccount, WISHLIST_UPDATED_EVENT } from "../utils/wishlist";
import { resolveSafeImageSrc, handleSafeImageError } from "../lib/imageFallback";
import VendorVerificationBadge from "./VendorVerificationBadge";

interface ProductCardProps {
  product: Product;
  onAddToCart: (product: Product, menuItem?: any) => void;
  isOwner: boolean;
  currentUser: UserProfile | null;
  customColor?: string;
  sellersMap?: Record<string, UserProfile>;
  cart?: CartItem[];
}

export const ProductCard: React.FC<ProductCardProps> = ({ product, onAddToCart, isOwner, currentUser, customColor, sellersMap, cart }) => {
  if (product.type === "service") {
    return null;
  }

  const [isReportModalOpen, setIsReportModalOpen] = React.useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = React.useState(false);
  const [isHovered, setIsHovered] = React.useState(false);

  // Render a special modern boutique-style product mockup card
  const [activeImgIdx, setActiveImgIdx] = React.useState(0);
  const images = product.imageUrls && product.imageUrls.length > 0 
    ? product.imageUrls 
    : [product.imageUrl || "/placeholder-product.png"];

  // Look up seller's custom storefront primary color if not explicitly provided
  const sellerProfile = sellersMap?.[product.sellerId];
  const brandColor = customColor || sellerProfile?.storefrontSettings?.primaryColor || (product as any).sellerPrimaryColor || "#ff6b00";

  const discountPct = product.discountPercent && product.discountPercent > 0
    ? product.discountPercent
    : (product.priceBefore && product.priceBefore > product.price
        ? Math.round(((product.priceBefore - product.price) / product.priceBefore) * 100)
        : 0);

  const [isInWishlist, setIsInWishlist] = React.useState<boolean>(() => {
    return isProductInWishlist(product.id, currentUser?.wishlistProductIds);
  });
  const [isWishlistLoading, setIsWishlistLoading] = React.useState(false);

  React.useEffect(() => {
    setIsInWishlist(isProductInWishlist(product.id, currentUser?.wishlistProductIds));
  }, [currentUser?.wishlistProductIds, product.id]);

  React.useEffect(() => {
    const handleWishlistUpdated = (e: any) => {
      if (e.detail?.productId === product.id) {
        setIsInWishlist(!!e.detail.added);
      }
    };
    window.addEventListener(WISHLIST_UPDATED_EVENT, handleWishlistUpdated);
    return () => window.removeEventListener(WISHLIST_UPDATED_EVENT, handleWishlistUpdated);
  }, [product.id]);

  const handleWishlistToggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentUser) {
      window.dispatchEvent(new CustomEvent('open-auth-modal', { detail: { mode: 'login' } }));
      return;
    }
    setIsWishlistLoading(true);
    setIsInWishlist(prev => !prev);
    const result = await toggleWishlist(product, currentUser);
    if (result.error) {
      setIsInWishlist(prev => !prev);
    }
    setIsWishlistLoading(false);
  };

  const canUseWishlist = !isOwner && isSignedInBuyerAccount(currentUser);

  return (
    <>
        {/* Premium Modern Boutique Product Card with beautifully bent horizontal S-curve split */}
        <motion.div 
          onClick={() => window.dispatchEvent(new CustomEvent('view-product-detail', { detail: product }))}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
          whileHover={{ y: -6, transition: { duration: 0.2 } }}
          className="group relative flex flex-col bg-white dark:bg-zinc-900 rounded-[2.5rem] overflow-hidden h-full shadow-md hover:shadow-2xl transition-all duration-300 border border-slate-200/80 dark:border-zinc-800 p-4 select-none cursor-pointer"
        >
          {/* Content Wrapper (Ensures text/elements sit on top) */}
          <div className="relative z-10 flex flex-col h-full">
            {/* Product image container */}
            <div className="aspect-square w-full overflow-hidden bg-slate-50 dark:bg-zinc-850/50 rounded-2xl relative flex items-center justify-center mb-3 sm:mb-4">
              <img
                src={resolveSafeImageSrc(images[activeImgIdx], "/placeholder-product.png")}
                alt={product.name}
                decoding="async"
                className="w-11/12 h-11/12 object-contain transition-transform duration-300 group-hover:scale-110 drop-shadow-md"
                onError={(e) =>
                  handleSafeImageError(e, {
                    localFallback: "/placeholder-product.png",
                    fallbackLabel: product.name,
                  })
                }
                referrerPolicy="no-referrer"
              />

              {/* Top Badges Row (Product Type & Discount Percent) with safe spacing on mobile */}
              <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 z-10 pointer-events-none">
                {/* Floating Category / Type Badge with seller's custom color theme */}
                <div 
                  className="bg-white/95 dark:bg-zinc-900/95 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg text-[8px] font-black uppercase tracking-wider shadow-sm transition-colors border max-w-[60%] truncate shrink"
                  style={{
                    color: brandColor,
                    borderColor: `${brandColor}35`
                  }}
                  title={product.category}
                >
                  {product.category}
                </div>

                {/* Discount Percentage Badge */}
                {discountPct > 0 && (
                  <div className="bg-gradient-to-r from-red-600 via-rose-600 to-pink-600 text-white px-2 py-0.5 rounded-full text-[8.5px] sm:text-[9px] font-black uppercase tracking-wider shadow-md border border-white/20 flex items-center gap-1 shrink-0 ml-auto">
                    <Tag className="w-2.5 h-2.5 shrink-0" />
                    <span className="whitespace-nowrap">-{discountPct}%</span>
                  </div>
                )}
              </div>

              {/* Stock Status Badge (bottom left) */}
              {(product.stock === 0 || product.status === "inactive") ? (
                <div className="absolute bottom-3 left-3 bg-red-600 text-white px-2.5 py-1 rounded-lg text-[8px] font-black uppercase tracking-wider shadow-sm z-10 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  Inactive to Buy (Sold Out)
                </div>
              ) : product.stock < 5 ? (
                <div className="absolute bottom-3 left-3 bg-amber-500 text-white px-2.5 py-1 rounded-lg text-[8px] font-black uppercase tracking-wider shadow-sm z-10">
                  Low Stock
                </div>
              ) : null}

              {/* Wishlist Button (Heart) - strictly for signed-in buyer accounts */}
              {canUseWishlist && (
                <button
                  type="button"
                  onClick={handleWishlistToggle}
                  disabled={isWishlistLoading}
                  aria-label={isInWishlist ? "Remove from wishlist" : "Save to wishlist"}
                  title={isInWishlist ? "Saved to Wishlist" : "Save to Wishlist"}
                  className={cn(
                    "absolute bottom-2.5 right-2.5 z-20 w-8 h-8 rounded-full flex items-center justify-center transition-all shadow-md active:scale-90 border cursor-pointer",
                    isInWishlist
                      ? "bg-rose-500 text-white border-rose-400 shadow-rose-500/30 scale-105"
                      : "bg-white/90 dark:bg-zinc-900/90 text-slate-600 dark:text-zinc-300 hover:text-rose-500 dark:hover:text-rose-400 border-white/60 dark:border-zinc-700/80 hover:scale-105"
                  )}
                >
                  <Heart 
                    className={cn(
                      "w-4 h-4 transition-transform",
                      isInWishlist ? "fill-current scale-110 text-white" : ""
                    )} 
                  />
                </button>
              )}
            </div>

            {/* Product info details */}
            <div className="flex flex-col flex-grow">
              {/* Prominent Promo & Collection Type Highlight Strip */}
              {((product.collectionType && product.collectionType.trim().length > 0) || (product.promoCode && product.promoCode.trim().length > 0)) && (
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  {product.collectionType && product.collectionType.trim().length > 0 && (
                    <span
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[9.5px] sm:text-[10px] font-black uppercase tracking-wider text-white shadow-sm max-w-full truncate bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500"
                      title={`Collection / Promo: ${product.collectionType.trim()}`}
                    >
                      <Sparkles className="w-3 h-3 shrink-0" />
                      <span className="truncate">{product.collectionType.trim()}</span>
                    </span>
                  )}
                  {product.promoCode && product.promoCode.trim().length > 0 && (
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-wider font-mono border border-dashed border-orange-500 dark:border-orange-400 bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 max-w-full truncate"
                      title={`Use Promo Code: ${product.promoCode.trim()}`}
                    >
                      <Tag className="w-2.5 h-2.5 shrink-0" />
                      <span className="truncate">PROMO: {product.promoCode.trim()}</span>
                    </span>
                  )}
                </div>
              )}

              {/* Title */}
              <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100 line-clamp-2 leading-snug mb-2 font-sans">
                {product.category === "Food & Drinks" ? product.businessName : product.name}
              </h3>

              {/* Condition Tag styled dynamically using seller's custom storefront primary color */}
              <div className="mb-4 flex items-center justify-between gap-1 flex-wrap">
                <span 
                  className="text-[9px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider border"
                  style={{
                    color: brandColor,
                    backgroundColor: `${brandColor}15`,
                    borderColor: `${brandColor}30`
                  }}
                >
                  {product.condition}
                </span>
                {discountPct > 0 && (
                  <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-200/60 dark:border-rose-900/40">
                    -{discountPct}% OFF
                  </span>
                )}
              </div>

              {/* Pricing and Action bottom block */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between mt-auto pt-3 border-t border-slate-100 dark:border-zinc-800">
                <div className="flex flex-col">
                  <div className="flex items-baseline font-bold font-sans flex-wrap gap-1.5">
                    <div className="flex items-start text-slate-900 dark:text-white">
                      <span className="text-xs mt-0.5 mr-0.5 font-black text-slate-800 dark:text-zinc-200">
                        ₦
                      </span>
                      <span className="text-base sm:text-lg tracking-tight leading-none font-black">
                        {Math.floor(product.price).toLocaleString()}
                      </span>
                      <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                        .00
                      </span>
                    </div>
                    {product.priceBefore && product.priceBefore > product.price ? (
                      <div className="flex items-center gap-1 text-slate-400 dark:text-zinc-400">
                        <span className="text-xs font-bold line-through decoration-rose-500/80 decoration-1 tracking-tight">
                          ₦{Math.floor(product.priceBefore).toLocaleString()}
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Quick action button inside the card bottom-right styled with seller's storefront primary color */}
                {!isOwner ? (() => {
                  const hasMenuOptions = product.category === "Food & Drinks" && product.menuItems && product.menuItems.length > 0;
                  const availableStock = resolveAvailableStockForProduct(product);
                  const inCartQty = getInCartQuantity(cart, { productId: product.id, isOneDollar: false });
                  const isOutOfStock = product.stock === 0 || product.status === "inactive";
                  const isAtCartLimit = !hasMenuOptions && availableStock !== undefined && availableStock > 0 && inCartQty >= availableStock;
                  const isDisabled = isOutOfStock || isAtCartLimit;

                  return (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isDisabled) return;
                        if (hasMenuOptions) {
                          window.dispatchEvent(new CustomEvent('view-product-detail', { detail: product }));
                        } else {
                          onAddToCart(product);
                        }
                      }}
                      disabled={isDisabled}
                      className={cn(
                        "h-[36px] w-full sm:w-auto px-3.5 rounded-xl flex items-center justify-center font-bold text-xs gap-1.5 transition-all duration-300 shadow-sm shrink-0 border-none",
                        isDisabled
                          ? "bg-slate-200 dark:bg-zinc-800 text-slate-400 dark:text-zinc-500 cursor-not-allowed opacity-75 shadow-none"
                          : "hover:scale-105 active:scale-95 cursor-pointer text-white"
                      )}
                      style={{
                        backgroundColor: isDisabled ? undefined : brandColor,
                      }}
                      title={
                        isOutOfStock
                          ? "Inactive to Buy - Out of Stock"
                          : isAtCartLimit
                          ? `Maximum inventory reached (${availableStock} in cart)`
                          : (hasMenuOptions ? "Explore options" : "Add to cart")
                      }
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      <span>
                        {isOutOfStock
                          ? "Sold Out"
                          : isAtCartLimit
                          ? "Max in Cart"
                          : (hasMenuOptions ? "Explore" : "Add")}
                      </span>
                    </button>
                  );
                })() : (
                  <span className="text-[9px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400 self-start sm:self-auto shrink-0">
                    My Item
                  </span>
                )}
              </div>

              {/* Seller and actions footer capsules */}
              <div className="flex flex-col gap-2 pt-3 mt-3 border-t border-slate-100 dark:border-zinc-800">
                <div className="flex items-center justify-between gap-1.5 text-[10px]">
                  <div 
                    onClick={(e) => {
                      e.stopPropagation();
                      if (product.sellerId && product.category !== "Logistics & Errands" && product.category !== "Logistics") {
                        window.dispatchEvent(new CustomEvent('view-seller-store', { detail: product.sellerId }));
                      }
                    }}
                    className={cn(
                      "flex items-center gap-1.5 min-w-0 flex-1 text-slate-700 dark:text-zinc-300 transition-colors",
                      (product.category !== "Logistics & Errands" && product.category !== "Logistics") ? "cursor-pointer group/seller" : "cursor-default"
                    )}
                    title={(product.category !== "Logistics & Errands" && product.category !== "Logistics") ? `View ${product.sellerName}'s store` : undefined}
                  >
                    <div 
                      className="w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-colors"
                      style={{
                        backgroundColor: `${brandColor}15`,
                        color: brandColor
                      }}
                    >
                      <UserIcon className="w-2.5 h-2.5" style={{ color: brandColor }} />
                    </div>
                    <span 
                      className="truncate font-bold transition-colors"
                      style={{
                        color: isHovered ? brandColor : undefined
                      }}
                    >
                      {product.sellerName}
                    </span>
                  </div>

                  {/* Quick link action capsules */}
                  <div className="flex items-center gap-1 shrink-0">
                    {product.sellerId && product.category !== "Logistics & Errands" && product.category !== "Logistics" && (
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          window.dispatchEvent(new CustomEvent('view-seller-store', { detail: product.sellerId }));
                        }}
                        className="text-[9px] font-black px-2 py-0.5 rounded-full border transition-colors duration-300 cursor-pointer"
                        style={{
                          color: brandColor,
                          borderColor: `${brandColor}35`,
                          backgroundColor: `${brandColor}10`
                        }}
                      >
                        STORE
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsShareModalOpen(true);
                      }}
                      className="p-1 text-slate-500 hover:text-emerald-600 dark:text-zinc-400 dark:hover:text-emerald-400 transition-colors cursor-pointer"
                      title="Share Product to WhatsApp & Instagram"
                      aria-label="Share Product"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                    {!isOwner && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsReportModalOpen(true);
                        }}
                        className="p-1 text-slate-400 hover:text-red-500 transition-colors cursor-pointer"
                        title="Report Product or Seller"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Explicit Verified / Unverified vendor profile tag */}
                <div className="flex items-center justify-between gap-2">
                  <VendorVerificationBadge 
                    user={sellerProfile}
                    size="xs"
                  />
                </div>
              </div>
            </div>
          </div>
        </motion.div>

      <ReportModal 
        isOpen={isReportModalOpen} 
        onClose={() => setIsReportModalOpen(false)} 
        vendorId={product.sellerId} 
        vendorName={product.sellerName} 
        productId={product.id}
        productName={product.name}
      />

      <ShareProductModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        product={product}
        sellerProfile={sellerProfile}
        brandColor={brandColor}
        senderRole={isOwner ? "seller" : "buyer"}
        onShowMore={(p) => window.dispatchEvent(new CustomEvent('view-product-detail', { detail: p }))}
        onBuyInCart={(p) => {
          const hasMenuOptions = p.category === "Food & Drinks" && p.menuItems && p.menuItems.length > 0;
          if (hasMenuOptions) {
            window.dispatchEvent(new CustomEvent('view-product-detail', { detail: p }));
          } else {
            onAddToCart(p);
          }
        }}
      />
    </>
  );
}

export const ProductCardSkeleton: React.FC<{ customColor?: string }> = ({ customColor = "#ff6b00" }) => {
  return (
    <div className="relative flex flex-col bg-white dark:bg-zinc-900 rounded-[2.5rem] overflow-hidden h-full shadow-md border border-slate-200/80 dark:border-zinc-800 p-4 select-none animate-pulse">
      {/* Product image container skeleton */}
      <div className="aspect-square w-full bg-slate-100 dark:bg-zinc-850/60 rounded-2xl relative flex items-center justify-center mb-3 sm:mb-4 overflow-hidden border border-slate-100/80 dark:border-zinc-800/40">
        {/* Floating Category Badge Shimmer */}
        <div 
          className="absolute top-3 left-3 w-16 h-5 rounded-lg opacity-30 shadow-sm"
          style={{ backgroundColor: customColor }}
        />
        
        {/* Save button Shimmer */}
        <div className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-slate-200/80 dark:bg-zinc-800/80 shadow-sm" />

        {/* Center icon outline for context */}
        <Package className="w-12 h-12 text-slate-200 dark:text-zinc-800" />
      </div>

      {/* Product info details skeleton */}
      <div className="relative z-10 flex flex-col flex-grow">
        {/* Title Shimmer lines */}
        <div className="h-4 w-4/5 bg-slate-200 dark:bg-zinc-800 rounded-md mb-2" />
        <div className="h-3.5 w-3/5 bg-slate-200/70 dark:bg-zinc-800/70 rounded-md mb-3" />

        {/* Condition Tag Shimmer */}
        <div className="mb-4">
          <div className="w-14 h-4 bg-orange-100/60 dark:bg-orange-950/30 rounded-md" />
        </div>

        {/* Pricing and Action bottom block Shimmer */}
        <div className="flex items-end justify-between mt-auto pt-2">
          <div className="flex flex-col gap-1.5">
            <div className="h-2 w-8 bg-slate-200 dark:bg-zinc-800 rounded" />
            <div className="h-6 w-24 bg-slate-200 dark:bg-zinc-800 rounded-lg" />
          </div>

          {/* Quick action button Shimmer */}
          <div 
            className="w-10 h-10 rounded-2xl opacity-25 shadow-sm"
            style={{ backgroundColor: customColor }}
          />
        </div>

        {/* Seller and location footer Shimmer */}
        <div className="flex items-center justify-between pt-3 mt-3 border-t border-slate-100 dark:border-zinc-800/60">
          <div className="flex items-center gap-1.5">
            <div className="w-4 h-4 rounded-full bg-slate-200 dark:bg-zinc-800" />
            <div className="h-2.5 w-16 bg-slate-200 dark:bg-zinc-800 rounded" />
          </div>

          <div className="flex items-center gap-2">
            <div className="h-2.5 w-8 bg-slate-200 dark:bg-zinc-800 rounded" />
          </div>
        </div>
      </div>
    </div>
  );
};
