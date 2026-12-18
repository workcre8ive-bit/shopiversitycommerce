import { Product, UserProfile } from "../types";
import { normalizeImageUrl, resolveSafeImageSrc } from "../lib/imageFallback";
import { calculateVendorProfileProgress } from "./vendorVerification";

export function getPublicProductPath(productId: string, action?: "show" | "buy"): string {
  const safeId = encodeURIComponent(String(productId || "").trim());
  const base = `/product/${safeId}`;
  if (action === "buy") {
    return `${base}?action=buy`;
  }
  return base;
}

export function getProductShareUrl(productId: string, action?: "show" | "buy"): string {
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin.replace(/\/+$/, "")
      : "https://shopiversity.app";
  return `${origin}${getPublicProductPath(productId, action)}`;
}

export function getProductDisplayTitle(product: Product): string {
  if (product.category === "Food & Drinks" && product.businessName?.trim()) {
    return product.businessName.trim();
  }
  return (product.name || "Shopiversity Item").trim();
}

export function getProductDiscountPercent(product: Product): number {
  if (product.discountPercent && product.discountPercent > 0) {
    return Math.round(product.discountPercent);
  }
  if (product.priceBefore && product.priceBefore > product.price) {
    return Math.round(((product.priceBefore - product.price) / product.priceBefore) * 100);
  }
  return 0;
}

export function isSellerVerified(sellerProfile?: UserProfile | null): boolean {
  if (!sellerProfile) return false;
  return Boolean(
    sellerProfile.isVerified ||
      calculateVendorProfileProgress(sellerProfile).isFullyComplete
  );
}

export function buildProductShareCaption(
  product: Product,
  sellerProfile?: UserProfile | null,
  channel: "whatsapp" | "instagram" = "whatsapp"
): string {
  const title = getProductDisplayTitle(product);
  const priceText = `₦${Math.floor(Number(product.price || 0)).toLocaleString()}`;
  const discountPct = getProductDiscountPercent(product);
  const priceLine =
    product.priceBefore && product.priceBefore > product.price
      ? `${priceText} (Was ₦${Math.floor(Number(product.priceBefore)).toLocaleString()} • -${discountPct}% OFF)`
      : priceText;

  const verifiedText = isSellerVerified(sellerProfile) ? "Verified Seller" : "Campus Seller";
  const sellerLine = product.sellerName ? `${product.sellerName} (${verifiedText})` : verifiedText;
  const showMoreUrl = getProductShareUrl(product.id, "show");
  const buyUrl = getProductShareUrl(product.id, "buy");
  const promoPart = product.promoCode?.trim() ? `\n🏷️ Promo Code: ${product.promoCode.trim()}` : "";
  const locationPart = product.location?.trim() ? `\n📍 ${product.location.trim()}` : "";

  if (channel === "instagram") {
    return [
      `🛍️ ${title}`,
      `💰 Price: ${priceLine}`,
      `📦 ${product.category}${product.condition ? ` • Condition: ${product.condition}` : ""}`,
      `🏪 Sold by ${sellerLine}${promoPart}${locationPart}`,
      "",
      `🔎 Show More: ${showMoreUrl}`,
      `🛒 Buy in Cart: ${buyUrl}`,
      "",
      "#Shopiversity #CampusMarketplace #StudentDeals",
    ].join("\n");
  }

  return [
    `*${title}* — ${priceLine}`,
    `📦 ${product.category}${product.condition ? ` • ${String(product.condition).toUpperCase()}` : ""}`,
    `🏪 Seller: ${sellerLine}${promoPart}${locationPart}`,
    "",
    `🔎 *Show More:* ${showMoreUrl}`,
    `🛒 *Buy in Cart:* ${buyUrl}`,
  ].join("\n");
}

export function buildWhatsAppProductShareUrl(
  product: Product,
  sellerProfile?: UserProfile | null
): string {
  const caption = buildProductShareCaption(product, sellerProfile, "whatsapp");
  return `https://wa.me/?text=${encodeURIComponent(caption)}`;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
      }
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines) {
    const usedWords = lines.join(" ").split(/\s+/).length;
    if (usedWords < words.length) {
      let last = lines[maxLines - 1];
      while (last.length > 3 && ctx.measureText(`${last}...`).width > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = `${last}...`;
    }
  }
  return lines;
}

async function loadImageForCanvas(rawUrl?: string | null): Promise<HTMLImageElement | null> {
  const safeSrc = resolveSafeImageSrc(rawUrl, "/placeholder-product.png");
  const normalized = normalizeImageUrl(rawUrl);

  const tryLoad = (src: string, crossOrigin?: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      if (crossOrigin) {
        img.crossOrigin = crossOrigin;
      }
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Image load failed"));
      img.src = src;
    });

  const isExternal =
    safeSrc.startsWith("https://") ||
    safeSrc.startsWith("http://");

  if (isExternal && typeof window !== "undefined") {
    const isSameOrigin = safeSrc.startsWith(window.location.origin);
    if (!isSameOrigin) {
      // Same-origin proxy guarantees zero canvas CORS taint across WhatsApp/Instagram downloads
      const proxiedUrl = `/api/image-proxy?url=${encodeURIComponent(normalized || safeSrc)}`;
      try {
        return await tryLoad(proxiedUrl);
      } catch {
        // Fallback to direct anonymous CORS attempt if upstream allows it
      }
    }
    try {
      return await tryLoad(safeSrc, "anonymous");
    } catch {
      // Fall through to local placeholder
    }
  } else {
    try {
      return await tryLoad(safeSrc);
    } catch {
      // Fall through to local placeholder
    }
  }

  try {
    return await tryLoad("/placeholder-product.png");
  } catch {
    return null;
  }
}

export async function generateMarketplaceCardPngBlob(
  product: Product,
  sellerProfile?: UserProfile | null,
  brandColor = "#ff6b00"
): Promise<Blob | null> {
  if (typeof document === "undefined") return null;

  const width = 900;
  const height = 1140;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const accent = /^#[0-9a-fA-F]{3,8}$/.test(brandColor) ? brandColor : "#ff6b00";
  const title = getProductDisplayTitle(product);
  const discountPct = getProductDiscountPercent(product);
  const verified = isSellerVerified(sellerProfile);
  const isOutOfStock = product.stock === 0 || product.status === "inactive";
  const isLowStock = !isOutOfStock && typeof product.stock === "number" && product.stock < 5;

  // Background gradient canvas
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, "#fff7ed");
  bgGrad.addColorStop(0.5, "#f8fafc");
  bgGrad.addColorStop(1, "#f1f5f9");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Top Brand Bar
  ctx.fillStyle = "#0f172a";
  ctx.font = "900 32px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillText("SHOPIVERSITY", 56, 68);
  ctx.fillStyle = "#64748b";
  ctx.font = "700 20px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("CAMPUS MARKETPLACE", width - 56, 65);
  ctx.textAlign = "left";

  // Main Card Shell (matches ProductCard.tsx rounded-[2.5rem])
  const cardX = 56;
  const cardY = 96;
  const cardW = width - 112;
  const cardH = height - 152;

  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.12)";
  ctx.shadowBlur = 38;
  ctx.shadowOffsetY = 16;
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 44);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();

  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 44);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#e2e8f0";
  ctx.stroke();

  // Image box
  const pad = 34;
  const imgX = cardX + pad;
  const imgY = cardY + pad;
  const imgW = cardW - pad * 2;
  const imgH = 470;

  drawRoundedRectPath(ctx, imgX, imgY, imgW, imgH, 28);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();

  const imgSrc =
    (product.imageUrls && product.imageUrls.length > 0 ? product.imageUrls[0] : product.imageUrl) ||
    "/placeholder-product.png";
  const img = await loadImageForCanvas(imgSrc);
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    ctx.save();
    drawRoundedRectPath(ctx, imgX, imgY, imgW, imgH, 28);
    ctx.clip();
    const availW = imgW - 44;
    const availH = imgH - 44;
    const scale = Math.min(availW / img.naturalWidth, availH / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const dx = imgX + (imgW - drawW) / 2;
    const dy = imgY + (imgH - drawH) / 2;
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();
  }

  // Category Pill (top-left on image)
  ctx.font = "900 18px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const catLabel = String(product.category || "Marketplace").toUpperCase();
  const catW = Math.min(ctx.measureText(catLabel).width + 34, 340);
  drawRoundedRectPath(ctx, imgX + 20, imgY + 20, catW, 40, 14);
  ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = accent;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillText(catLabel, imgX + 37, imgY + 46);

  // Discount Pill (top-right on image)
  if (discountPct > 0) {
    const discLabel = `-${discountPct}% OFF`;
    const discW = ctx.measureText(discLabel).width + 34;
    drawRoundedRectPath(ctx, imgX + imgW - discW - 20, imgY + 20, discW, 40, 20);
    ctx.fillStyle = "#e11d48";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(discLabel, imgX + imgW - discW - 3, imgY + 46);
  }

  // Stock Pill (bottom-left on image)
  if (isOutOfStock || isLowStock) {
    const stockText = isOutOfStock ? "INACTIVE TO BUY (SOLD OUT)" : "LOW STOCK";
    const stockW = ctx.measureText(stockText).width + 32;
    drawRoundedRectPath(ctx, imgX + 20, imgY + imgH - 56, stockW, 36, 12);
    ctx.fillStyle = isOutOfStock ? "#dc2626" : "#f59e0b";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(stockText, imgX + 36, imgY + imgH - 32);
  }

  let cursorY = imgY + imgH + 34;

  // Collection / Promo Badges
  if (product.collectionType?.trim() || product.promoCode?.trim()) {
    let pillX = imgX;
    if (product.collectionType?.trim()) {
      const colTxt = product.collectionType.trim().toUpperCase();
      ctx.font = "900 17px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      const colW = Math.min(ctx.measureText(colTxt).width + 30, 320);
      drawRoundedRectPath(ctx, pillX, cursorY, colW, 36, 12);
      ctx.fillStyle = "#f97316";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(colTxt, pillX + 15, cursorY + 24);
      pillX += colW + 12;
    }
    if (product.promoCode?.trim()) {
      const promoTxt = `PROMO: ${product.promoCode.trim().toUpperCase()}`;
      ctx.font = "900 17px monospace";
      const promoW = Math.min(ctx.measureText(promoTxt).width + 30, 320);
      drawRoundedRectPath(ctx, pillX, cursorY, promoW, 36, 12);
      ctx.fillStyle = "#fff7ed";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#f97316";
      ctx.stroke();
      ctx.fillStyle = "#c2410c";
      ctx.fillText(promoTxt, pillX + 15, cursorY + 24);
    }
    cursorY += 52;
  }

  // Product Title
  ctx.fillStyle = "#0f172a";
  ctx.font = "800 32px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const titleLines = wrapCanvasText(ctx, title, imgW, 2);
  for (const line of titleLines) {
    ctx.fillText(line, imgX, cursorY + 26);
    cursorY += 40;
  }

  cursorY += 12;

  // Condition Pill
  const condLabel = String(product.condition || "new").toUpperCase();
  ctx.font = "800 17px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const condW = ctx.measureText(condLabel).width + 34;
  drawRoundedRectPath(ctx, imgX, cursorY, condW, 36, 18);
  ctx.fillStyle = `${accent}18`;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = `${accent}50`;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillText(condLabel, imgX + 17, cursorY + 24);

  cursorY += 54;

  // Divider
  ctx.strokeStyle = "#f1f5f9";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(imgX, cursorY);
  ctx.lineTo(imgX + imgW, cursorY);
  ctx.stroke();

  cursorY += 26;

  // Price & Strikethrough
  const priceMain = `₦${Math.floor(Number(product.price || 0)).toLocaleString()}.00`;
  ctx.fillStyle = "#0f172a";
  ctx.font = "900 42px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillText(priceMain, imgX, cursorY + 34);
  const priceMainW = ctx.measureText(priceMain).width;

  if (product.priceBefore && product.priceBefore > product.price) {
    const oldPrice = `₦${Math.floor(Number(product.priceBefore)).toLocaleString()}`;
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 24px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    const oldX = imgX + priceMainW + 18;
    const oldY = cursorY + 32;
    ctx.fillText(oldPrice, oldX, oldY);
    const oldW = ctx.measureText(oldPrice).width;
    ctx.strokeStyle = "#f43f5e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(oldX, oldY - 8);
    ctx.lineTo(oldX + oldW, oldY - 8);
    ctx.stroke();
  }

  cursorY += 58;

  // Seller line + Verification Badge
  ctx.fillStyle = "#334155";
  ctx.font = "700 21px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const sellerTxt = `Seller: ${product.sellerName || "Campus Merchant"}`;
  ctx.fillText(sellerTxt, imgX, cursorY + 20);

  const badgeTxt = verified ? "VERIFIED VENDOR" : "UNVERIFIED VENDOR";
  ctx.font = "900 15px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const badgeW = ctx.measureText(badgeTxt).width + 28;
  drawRoundedRectPath(ctx, imgX + imgW - badgeW, cursorY - 4, badgeW, 32, 16);
  ctx.fillStyle = verified ? "#dcfce7" : "#fef3c7";
  ctx.fill();
  ctx.fillStyle = verified ? "#15803d" : "#b45309";
  ctx.fillText(badgeTxt, imgX + imgW - badgeW + 14, cursorY + 17);

  // Two Visual CTA Buttons at bottom of card (Show More + Buy in Cart)
  const btnY = cardY + cardH - 96;
  const btnGap = 18;
  const btnW = (imgW - btnGap) / 2;
  const btnH = 62;

  // Button 1: Show More
  drawRoundedRectPath(ctx, imgX, btnY, btnW, btnH, 20);
  ctx.fillStyle = "#f1f5f9";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#cbd5e1";
  ctx.stroke();
  ctx.fillStyle = "#0f172a";
  ctx.font = "900 22px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("SHOW MORE", imgX + btnW / 2, btnY + 39);

  // Button 2: Buy in Cart
  drawRoundedRectPath(ctx, imgX + btnW + btnGap, btnY, btnW, btnH, 20);
  ctx.fillStyle = isOutOfStock ? "#94a3b8" : accent;
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.fillText(isOutOfStock ? "SOLD OUT" : "BUY IN CART", imgX + btnW + btnGap + btnW / 2, btnY + 39);
  ctx.textAlign = "left";

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png", 0.95);
  });
}
