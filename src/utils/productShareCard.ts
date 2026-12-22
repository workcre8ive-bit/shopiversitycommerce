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

export function getSellerStorefrontShareUrl(sellerId?: string | null): string {
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin.replace(/\/+$/, "")
      : "https://shopiversity.app";
  const safeSellerId = encodeURIComponent(String(sellerId || "").trim());
  return safeSellerId ? `${origin}/?seller=${safeSellerId}` : origin;
}

function escapeHtmlForCaption(raw: string): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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

export interface PromoTextValidationResult {
  isValid: boolean;
  reasons: Array<"phone" | "email" | "social">;
  message: string | null;
}

export function validatePromoHookText(rawText: string): PromoTextValidationResult {
  const text = String(rawText || "").trim();
  if (!text) {
    return { isValid: true, reasons: [], message: null };
  }

  const reasons: Array<"phone" | "email" | "social"> = [];

  // 1) Email addresses (standard + obfuscated "at" / "dot")
  const hasEmail =
    /[a-zA-Z0-9._%+-]+\s*@\s*[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(text) ||
    /[a-zA-Z0-9._%+-]+\s*(?:\[at\]|\(at\)|\bat\b)\s*[a-zA-Z0-9.-]+\s*(?:\[dot\]|\(dot\)|\bdot\b)\s*(?:com|net|org|ng|edu|io|co|uk|gov|me|app)\b/i.test(text);
  if (hasEmail) {
    reasons.push("email");
  }

  // 2) Social media handles, messaging domains, and labeled handles
  const hasSocial =
    /(?:^|[\s,;:!?(\[{])@[a-zA-Z0-9_][a-zA-Z0-9._]{1,}/.test(text) ||
    /\b(?:https?:\/\/)?(?:www\.)?(?:instagram\.com|instagr\.am|ig\.me|wa\.me|api\.whatsapp\.com|whatsapp\.com|chat\.whatsapp\.com|t\.me|telegram\.me|telegram\.org|x\.com|twitter\.com|tiktok\.com|vm\.tiktok\.com|facebook\.com|fb\.com|fb\.me|snapchat\.com|youtube\.com|youtu\.be|linkedin\.com|threads\.net)\b/i.test(text) ||
    /\b(?:ig|insta|instagram|snap|snapchat|tiktok|tik\s*tok|twitter|x|fb|facebook|telegram|tg|whatsapp|wa|threads)\s*(?:handle|id|page|account|username|user)?\s*[:=\-]\s*@?[a-zA-Z0-9._+]{3,}/i.test(text);
  if (hasSocial) {
    reasons.push("social");
  }

  // 3) Phone numbers (strip currency amounts like ₦1,250,000 or NGN 500,000 first so prices aren't flagged)
  const textWithoutPrices = text
    .replace(/(?:₦|NGN|USD|EUR|GBP|\$|€|£)\s*\d[\d,]*(?:\.\d{1,2})?/gi, " ")
    .replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?\b/g, " ");
  const hasPhone =
    /(?:\+\d{1,3}[\s.\-()]*)?(?:\d[\s.\-()]*){7,}/.test(textWithoutPrices) ||
    /\b(?:0[789][01]\d{8}|234[789][01]\d{8})\b/.test(textWithoutPrices.replace(/[\s.\-()]/g, ""));
  if (hasPhone) {
    reasons.push("phone");
  }

  if (reasons.length === 0) {
    return { isValid: true, reasons: [], message: null };
  }

  const labelMap: Record<"phone" | "email" | "social", string> = {
    phone: "phone numbers",
    email: "email addresses",
    social: "social media handles or links",
  };
  const parts = reasons.map((r) => labelMap[r]);
  const joined =
    parts.length === 1
      ? parts[0]
      : parts.length === 2
        ? `${parts[0]} and ${parts[1]}`
        : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
  return {
    isValid: false,
    reasons,
    message: `Please remove ${joined} from your promo text before sharing.`,
  };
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
  const storefrontUrl = product.sellerId ? getSellerStorefrontShareUrl(product.sellerId) : "";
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
      `🔎 Show More ↗ ${showMoreUrl}`,
      ...(!isOutOfStock ? [`🛒 Buy in Cart ↗ ${buyUrl}`] : []),
      ...(storefrontUrl ? [`🏪 Get to My Storefront ↗ ${storefrontUrl}`] : []),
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
    `🔎 *Show More:* ${showMoreUrl}`,
    ...(!isOutOfStock ? [`🛒 *Buy in Cart:* ${buyUrl}`] : []),
    ...(storefrontUrl ? [`🏪 *Get to My Storefront:* ${storefrontUrl}`] : []),
  ].join("\n");
}

export function buildProductShareHtmlCaption(
  product: Product,
  sellerProfile?: UserProfile | null,
  customHook?: string
): string {
  const title = getProductDisplayTitle(product);
  const priceText = `₦${Math.floor(Number(product.price || 0)).toLocaleString()}`;
  const hookLine = (customHook && customHook.trim()) || buildProductHookLine(product, sellerProfile);
  const isOutOfStock = product.type === "good" && (product.stock === 0 || product.status === "inactive");
  const showMoreUrl = getProductShareUrl(product.id, "show");
  const buyUrl = getProductShareUrl(product.id, "buy");
  const storefrontUrl = product.sellerId ? getSellerStorefrontShareUrl(product.sellerId) : "";

  const links: string[] = [
    `<a href="${escapeHtmlForCaption(showMoreUrl)}"><b>🔎 Show More ↗</b></a>`,
  ];
  if (!isOutOfStock) {
    links.push(`<a href="${escapeHtmlForCaption(buyUrl)}"><b>🛒 Buy in Cart ↗</b></a>`);
  }
  if (storefrontUrl) {
    links.push(`<a href="${escapeHtmlForCaption(storefrontUrl)}"><b>🏪 Get to My Storefront ↗</b></a>`);
  }

  return [
    `<p><b>${escapeHtmlForCaption(hookLine)}</b></p>`,
    `<p><b>${escapeHtmlForCaption(title)}</b> — ${escapeHtmlForCaption(priceText)}</p>`,
    `<p>${links.join(" &nbsp;|&nbsp; ")}</p>`,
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
  _customHook?: string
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

  // Top Brand Bar with official Shopiversity Logo Icon + signature wordmark
  const logoImg = await loadImageForCanvas("/shopiversity-logo.png?v=4");
  const logoTileSize = 56;
  const logoTileX = 56;
  const logoTileY = 28;
  drawRoundedRectPath(ctx, logoTileX, logoTileY, logoTileSize, logoTileSize, 14);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#e2e8f0";
  ctx.stroke();

  if (logoImg && logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0) {
    const lpad = 6;
    const avail = logoTileSize - lpad * 2;
    const lscale = Math.min(avail / logoImg.naturalWidth, avail / logoImg.naturalHeight);
    const lw = logoImg.naturalWidth * lscale;
    const lh = logoImg.naturalHeight * lscale;
    ctx.drawImage(
      logoImg,
      logoTileX + (logoTileSize - lw) / 2,
      logoTileY + (logoTileSize - lh) / 2,
      lw,
      lh
    );
  }

  const brandTextX = logoTileX + logoTileSize + 14;
  ctx.font = "900 36px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = "#141414";
  ctx.fillText("Shopi", brandTextX, 68);
  const shopiW = ctx.measureText("Shopi").width;
  ctx.fillStyle = "#ff7a00";
  ctx.fillText("versity", brandTextX + shopiW, 68);

  ctx.fillStyle = "#64748b";
  ctx.font = "700 20px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("CAMPUS MARKETPLACE", width - 56, 65);
  ctx.textAlign = "left";

  // Main Card Shell (clean product card photo — captions & pressable buttons live outside the image)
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

  // Large Clear Product Image Showcase Box (expanded since buttons & caption are outside the image)
  const hasPromoOrCollection = Boolean(product.collectionType?.trim() || product.promoCode?.trim());
  const pad = 38;
  const imgX = cardX + pad;
  const imgY = cardY + pad;
  const imgW = cardW - pad * 2;
  const imgH = hasPromoOrCollection ? 685 : 740;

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

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png", 1.0);
  });
}
