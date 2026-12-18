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

export function buildProductHookLine(
  product: Product,
  sellerProfile?: UserProfile | null
): string {
  const title = getProductDisplayTitle(product);
  const discountPct = getProductDiscountPercent(product);
  const verified = isSellerVerified(sellerProfile);
  const isOutOfStock = product.type === "good" && (product.stock === 0 || product.status === "inactive");
  const isLowStock =
    product.type === "good" && !isOutOfStock && typeof product.stock === "number" && product.stock > 0 && product.stock < 5;

  if (isOutOfStock) {
    return `Heads up! ${title} is currently sold out — check similar campus deals or watch for a restock.`;
  }
  if (discountPct >= 10) {
    return `Hot deal alert! Grab ${title} at ${discountPct}% OFF before it's gone${isLowStock ? ` — only ${product.stock} left!` : "!"}`;
  }
  if (isLowStock) {
    return `Selling fast! Only ${product.stock} left in stock — don't miss ${title} on Shopiversity.`;
  }
  if (product.promoCode?.trim()) {
    return `Special offer! Use code ${product.promoCode.trim().toUpperCase()} and grab ${title} today.`;
  }
  if (verified) {
    return `Verified campus deal! Get ${title} safely from a trusted Shopiversity seller today.`;
  }
  if (product.category === "Food & Drinks") {
    return `Craving something great? Order ${title} fresh and fast on Shopiversity!`;
  }
  return `Upgrade your day! Check out ${title} on Shopiversity — tap below to view or buy in cart.`;
}

export function buildProductShareCaption(
  product: Product,
  sellerProfile?: UserProfile | null,
  channel: "whatsapp" | "instagram" = "whatsapp",
  customHook?: string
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
  const hookLine = (customHook && customHook.trim()) || buildProductHookLine(product, sellerProfile);
  const isOutOfStock = product.type === "good" && (product.stock === 0 || product.status === "inactive");

  if (channel === "instagram") {
    return [
      `✨ ${hookLine}`,
      "",
      `🛍️ ${title}`,
      `💰 Price: ${priceLine}`,
      `📦 ${product.category}${product.condition ? ` • Condition: ${product.condition}` : ""}`,
      `🏪 Sold by ${sellerLine}${promoPart}${locationPart}`,
      "",
      isOutOfStock
        ? `🔎 Show More: ${showMoreUrl}`
        : `Tap a link below to explore or order right away:`,
      ...(isOutOfStock
        ? []
        : [
            `🔎 Show More ↗ ${showMoreUrl}`,
            `🛒 Buy in Cart ↗ ${buyUrl}`,
          ]),
      "",
      "#Shopiversity #CampusMarketplace #StudentDeals",
    ].join("\n");
  }

  return [
    `🔥 ${hookLine}`,
    "",
    `*${title}* — ${priceLine}`,
    `📦 ${product.category}${product.condition ? ` • ${String(product.condition).toUpperCase()}` : ""}`,
    `🏪 Seller: ${sellerLine}${promoPart}${locationPart}`,
    "",
    isOutOfStock
      ? `🔎 *Show More ↗* ${showMoreUrl}`
      : `👇 *Tap a button link below:*\n🔎 *Show More ↗* ${showMoreUrl}\n🛒 *Buy in Cart ↗* ${buyUrl}`,
  ].join("\n");
}

export function buildWhatsAppProductShareUrl(
  product: Product,
  sellerProfile?: UserProfile | null,
  customHook?: string
): string {
  const caption = buildProductShareCaption(product, sellerProfile, "whatsapp", customHook);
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
      img.onload = async () => {
        try {
          if (typeof img.decode === "function") {
            await img.decode();
          }
        } catch {
          // Safe to proceed with loaded image
        }
        resolve(img);
      };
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
  brandColor = "#ff6b00",
  customHook?: string
): Promise<Blob | null> {
  if (typeof document === "undefined") return null;

  // High-resolution 1080x1350 (4:5 portrait — native Instagram & crisp WhatsApp media)
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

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
  ctx.font = "900 36px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillText("SHOPIVERSITY", 60, 74);
  ctx.fillStyle = "#64748b";
  ctx.font = "700 22px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("CAMPUS MARKETPLACE", width - 60, 72);
  ctx.textAlign = "left";

  // Main Card Shell (matches ProductCard.tsx rounded-[2.5rem])
  const cardX = 56;
  const cardY = 104;
  const cardW = width - 112;
  const cardH = height - 156;

  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.12)";
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 18;
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 48);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();

  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 48);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#e2e8f0";
  ctx.stroke();

  // Large Clear Product Image Showcase Box
  const pad = 36;
  const imgX = cardX + pad;
  const imgY = cardY + pad;
  const imgW = cardW - pad * 2;
  const imgH = 530;

  drawRoundedRectPath(ctx, imgX, imgY, imgW, imgH, 30);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#f1f5f9";
  ctx.stroke();

  const imgSrc =
    (product.imageUrls && product.imageUrls.length > 0 ? product.imageUrls[0] : product.imageUrl) ||
    "/placeholder-product.png";
  const img = await loadImageForCanvas(imgSrc);
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    ctx.save();
    drawRoundedRectPath(ctx, imgX, imgY, imgW, imgH, 30);
    ctx.clip();
    const availW = imgW - 36;
    const availH = imgH - 36;
    const scale = Math.min(availW / img.naturalWidth, availH / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const dx = imgX + (imgW - drawW) / 2;
    const dy = imgY + (imgH - drawH) / 2;
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();
  }

  // Category Pill (top-left on image)
  ctx.font = "900 20px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const catLabel = String(product.category || "Marketplace").toUpperCase();
  const catW = Math.min(ctx.measureText(catLabel).width + 38, 420);
  drawRoundedRectPath(ctx, imgX + 22, imgY + 22, catW, 44, 14);
  ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = accent;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillText(catLabel, imgX + 41, imgY + 51);

  // Discount Pill (top-right on image)
  if (discountPct > 0) {
    const discLabel = `-${discountPct}% OFF`;
    const discW = ctx.measureText(discLabel).width + 38;
    drawRoundedRectPath(ctx, imgX + imgW - discW - 22, imgY + 22, discW, 44, 22);
    ctx.fillStyle = "#e11d48";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(discLabel, imgX + imgW - discW - 3, imgY + 51);
  }

  // Stock Pill (bottom-left on image)
  if (isOutOfStock || isLowStock) {
    const stockText = isOutOfStock ? "INACTIVE TO BUY (SOLD OUT)" : "LOW STOCK";
    const stockW = ctx.measureText(stockText).width + 36;
    drawRoundedRectPath(ctx, imgX + 22, imgY + imgH - 62, stockW, 40, 12);
    ctx.fillStyle = isOutOfStock ? "#dc2626" : "#f59e0b";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(stockText, imgX + 40, imgY + imgH - 35);
  }

  let cursorY = imgY + imgH + 34;

  // Collection / Promo Badges
  if (product.collectionType?.trim() || product.promoCode?.trim()) {
    let pillX = imgX;
    if (product.collectionType?.trim()) {
      const colTxt = product.collectionType.trim().toUpperCase();
      ctx.font = "900 19px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      const colW = Math.min(ctx.measureText(colTxt).width + 34, 380);
      drawRoundedRectPath(ctx, pillX, cursorY, colW, 40, 12);
      ctx.fillStyle = "#f97316";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(colTxt, pillX + 17, cursorY + 27);
      pillX += colW + 14;
    }
    if (product.promoCode?.trim()) {
      const promoTxt = `PROMO: ${product.promoCode.trim().toUpperCase()}`;
      ctx.font = "900 19px monospace";
      const promoW = Math.min(ctx.measureText(promoTxt).width + 34, 380);
      drawRoundedRectPath(ctx, pillX, cursorY, promoW, 40, 12);
      ctx.fillStyle = "#fff7ed";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#f97316";
      ctx.stroke();
      ctx.fillStyle = "#c2410c";
      ctx.fillText(promoTxt, pillX + 17, cursorY + 27);
    }
    cursorY += 56;
  }

  // Product Title
  ctx.fillStyle = "#0f172a";
  ctx.font = "800 38px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const titleLines = wrapCanvasText(ctx, title, imgW, 2);
  for (const line of titleLines) {
    ctx.fillText(line, imgX, cursorY + 32);
    cursorY += 48;
  }

  cursorY += 14;

  // Condition Pill
  const condLabel = String(product.condition || "new").toUpperCase();
  ctx.font = "800 19px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const condW = ctx.measureText(condLabel).width + 38;
  drawRoundedRectPath(ctx, imgX, cursorY, condW, 40, 20);
  ctx.fillStyle = `${accent}18`;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = `${accent}50`;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillText(condLabel, imgX + 19, cursorY + 27);

  cursorY += 60;

  // Divider
  ctx.strokeStyle = "#f1f5f9";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(imgX, cursorY);
  ctx.lineTo(imgX + imgW, cursorY);
  ctx.stroke();

  cursorY += 28;

  // Price & Strikethrough
  const priceMain = `₦${Math.floor(Number(product.price || 0)).toLocaleString()}.00`;
  ctx.fillStyle = "#0f172a";
  ctx.font = "900 48px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillText(priceMain, imgX, cursorY + 40);
  const priceMainW = ctx.measureText(priceMain).width;

  if (product.priceBefore && product.priceBefore > product.price) {
    const oldPrice = `₦${Math.floor(Number(product.priceBefore)).toLocaleString()}`;
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 28px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    const oldX = imgX + priceMainW + 22;
    const oldY = cursorY + 38;
    ctx.fillText(oldPrice, oldX, oldY);
    const oldW = ctx.measureText(oldPrice).width;
    ctx.strokeStyle = "#f43f5e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(oldX, oldY - 9);
    ctx.lineTo(oldX + oldW, oldY - 9);
    ctx.stroke();
  }

  cursorY += 68;

  // Seller line + Verification Badge
  ctx.fillStyle = "#334155";
  ctx.font = "700 24px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const sellerTxt = `Seller: ${product.sellerName || "Campus Merchant"}`;
  ctx.fillText(sellerTxt, imgX, cursorY + 24);

  const badgeTxt = verified ? "VERIFIED VENDOR" : "UNVERIFIED VENDOR";
  ctx.font = "900 17px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const badgeW = ctx.measureText(badgeTxt).width + 32;
  drawRoundedRectPath(ctx, imgX + imgW - badgeW, cursorY - 2, badgeW, 36, 18);
  ctx.fillStyle = verified ? "#dcfce7" : "#fef3c7";
  ctx.fill();
  ctx.fillStyle = verified ? "#15803d" : "#b45309";
  ctx.fillText(badgeTxt, imgX + imgW - badgeW + 16, cursorY + 22);

  // Customer-Attracting Callout Strip directly above the two Telegram-Style Inline Linked Buttons
  const btnY = cardY + cardH - 102;
  const btnGap = 18;
  const btnW = (imgW - btnGap) / 2;
  const btnH = 70;

  const hookText = (customHook && customHook.trim()) || buildProductHookLine(product, sellerProfile);
  const hookBoxH = 60;
  const hookBoxY = btnY - hookBoxH - 14;
  drawRoundedRectPath(ctx, imgX, hookBoxY, imgW, hookBoxH, 16);
  ctx.fillStyle = "#fff7ed";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#fed7aa";
  ctx.stroke();

  ctx.fillStyle = "#9a3412";
  ctx.font = "800 20px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  const hookLines = wrapCanvasText(ctx, hookText, imgW - 40, 2);
  if (hookLines.length === 1) {
    ctx.fillText(hookLines[0], imgX + imgW / 2, hookBoxY + 37);
  } else {
    ctx.font = "800 18px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillText(hookLines[0], imgX + imgW / 2, hookBoxY + 25);
    ctx.fillText(hookLines[1], imgX + imgW / 2, hookBoxY + 47);
  }
  ctx.textAlign = "left";

  const drawCornerArrow = (rightX: number, topY: number, color: string) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(rightX - 18, topY + 18);
    ctx.lineTo(rightX - 4, topY + 4);
    ctx.moveTo(rightX - 14, topY + 4);
    ctx.lineTo(rightX - 4, topY + 4);
    ctx.lineTo(rightX - 4, topY + 14);
    ctx.stroke();
    ctx.restore();
  };

  // Button 1: Show More (linked)
  drawRoundedRectPath(ctx, imgX, btnY, btnW, btnH, 18);
  ctx.fillStyle = "#f0f9ff";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#7dd3fc";
  ctx.stroke();
  drawCornerArrow(imgX + btnW - 14, btnY + 12, "#0284c7");
  ctx.fillStyle = "#0f172a";
  ctx.font = "800 24px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("Show More", imgX + btnW / 2, btnY + 45);

  // Button 2: Buy in Cart (linked)
  const btn2X = imgX + btnW + btnGap;
  drawRoundedRectPath(ctx, btn2X, btnY, btnW, btnH, 18);
  ctx.fillStyle = isOutOfStock ? "#94a3b8" : accent;
  ctx.fill();
  if (!isOutOfStock) {
    drawCornerArrow(btn2X + btnW - 14, btnY + 12, "rgba(255,255,255,0.88)");
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillText(isOutOfStock ? "Sold Out" : "Buy in Cart", btn2X + btnW / 2, btnY + 45);
  ctx.textAlign = "left";

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png", 1.0);
  });
}
