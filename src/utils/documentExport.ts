import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import {
  AlignmentType,
  BorderStyle,
  Document,
  DocumentProtectionType,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType
} from "docx";

export interface PolicyPdfSection {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  numbered?: string[];
  table?: {
    head: string[];
    rows: string[][];
  };
}

export interface PolicyPdfPayload {
  filename: string;
  title: string;
  subtitle: string;
  updatedLabel: string;
  intro: string;
  entityLines?: string[];
  pillars?: Array<{ title: string; body: string }>;
  sections: PolicyPdfSection[];
  footerAck?: string;
}

export interface DossierProfileFieldRow {
  category: string;
  field: string;
  value: string;
}

export interface DossierActivityRow {
  section: string;
  title: string;
  status: string;
  priceNgn: number;
  amountNgn: number;
  quantity: string;
  timestamp: string;
  notes: string;
  productId?: string;
}

export interface DossierMediaImage {
  label: string;
  category: string;
  url: string;
}

export interface UserDossierExportPayload {
  uid: string;
  userCode: string;
  userTag: string;
  displayName: string;
  email: string;
  roleLabel: string;
  standingLabel: string;
  isArchivedDeleted: boolean;
  joinedAt: string;
  deletedAt?: string | null;
  lawEnforcementNotice: string;
  kpis: Array<{ label: string; value: string; note: string }>;
  spotlights: Array<{ label: string; value: string }>;
  profileFields: DossierProfileFieldRow[];
  activities: DossierActivityRow[];
  mediaImages?: DossierMediaImage[];
}

interface LoadedDossierImage {
  label: string;
  category: string;
  dataUrl: string;
  base64: string;
  bytes: Uint8Array;
  width: number;
  height: number;
  format: "JPEG" | "PNG";
}

function toPdfSafeText(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  return raw
    .replace(/₦/g, "NGN ")
    .replace(/[•·]/g, "-")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/★/g, " Stars")
    .replace(/→/g, "->")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");
}

function safeFileSegment(input: string): string {
  return (input || "user")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || "user";
}

function createReadOnlySecret(): string {
  return `SHPV-${Date.now()}-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function renderBlobOrUrlViaCanvas(srcUrl: string): Promise<{
  dataUrl: string;
  base64: string;
  bytes: Uint8Array;
  width: number;
  height: number;
  format: "JPEG" | "PNG";
} | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = window.setTimeout(() => resolve(null), 7000);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const naturalW = img.naturalWidth || img.width || 400;
        const naturalH = img.naturalHeight || img.height || 400;
        const maxSide = 840;
        const scale = Math.min(1, maxSide / Math.max(naturalW, naturalH, 1));
        const targetW = Math.max(40, Math.round(naturalW * scale));
        const targetH = Math.max(40, Math.round(naturalH * scale));

        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
        const commaIdx = dataUrl.indexOf(",");
        const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        resolve({
          dataUrl,
          base64,
          bytes: base64ToUint8Array(base64),
          width: targetW,
          height: targetH,
          format: "JPEG"
        });
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };

    img.src = srcUrl;
  });
}

async function resolveEmbeddedImages(
  mediaImages?: DossierMediaImage[]
): Promise<{ loaded: LoadedDossierImage[]; skippedLabels: string[] }> {
  if (!Array.isArray(mediaImages) || mediaImages.length === 0) {
    return { loaded: [], skippedLabels: [] };
  }

  const seenUrls = new Set<string>();
  const uniqueItems = mediaImages.filter((item) => {
    const clean = (item?.url || "").trim();
    if (!clean || seenUrls.has(clean)) return false;
    seenUrls.add(clean);
    return true;
  });

  const loaded: LoadedDossierImage[] = [];
  const skippedLabels: string[] = [];

  await Promise.all(
    uniqueItems.map(async (item) => {
      const url = item.url.trim();
      try {
        // Data URIs and Blob URLs render directly on canvas to normalize JPEG/PNG cleanly
        if (url.startsWith("data:image/") || url.startsWith("blob:")) {
          const converted = await renderBlobOrUrlViaCanvas(url);
          if (converted) {
            loaded.push({ label: item.label, category: item.category, ...converted });
            return;
          }
          // Fallback: extract raw png/jpeg bytes if data URI failed canvas
          const match = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(url);
          if (match) {
            const fmt: "PNG" | "JPEG" = match[1].toLowerCase() === "png" ? "PNG" : "JPEG";
            const base64 = match[2];
            loaded.push({
              label: item.label,
              category: item.category,
              dataUrl: url,
              base64,
              bytes: base64ToUint8Array(base64),
              width: 360,
              height: 360,
              format: fmt
            });
            return;
          }
        }

        // Remote URLs: fetch CORS blob -> ObjectURL -> Canvas -> normalized JPEG
        if (/^https?:\/\//i.test(url)) {
          try {
            const controller = new AbortController();
            const abortTimer = window.setTimeout(() => controller.abort(), 6500);
            const res = await fetch(url, { mode: "cors", signal: controller.signal });
            window.clearTimeout(abortTimer);
            if (res.ok) {
              const blob = await res.blob();
              const objUrl = URL.createObjectURL(blob);
              try {
                const converted = await renderBlobOrUrlViaCanvas(objUrl);
                if (converted) {
                  loaded.push({ label: item.label, category: item.category, ...converted });
                  return;
                }
              } finally {
                URL.revokeObjectURL(objUrl);
              }
            }
          } catch {
            // Try direct <img> with crossOrigin="anonymous" fallback
          }

          const directCanvas = await renderBlobOrUrlViaCanvas(url);
          if (directCanvas) {
            loaded.push({ label: item.label, category: item.category, ...directCanvas });
            return;
          }
        }

        skippedLabels.push(item.label);
      } catch {
        skippedLabels.push(item.label);
      }
    })
  );

  return { loaded, skippedLabels };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Generates a pure black-on-white typed, non-editable PDF for Terms & Policies.
 * Security permissions allow printing only and lock editing/modifying/copying.
 */
export function exportPolicyAsReadOnlyPdf(payload: PolicyPdfPayload): void {
  const randomOwnerSecret = `SHPV-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
    encryption: {
      userPassword: "",
      ownerPassword: randomOwnerSecret,
      userPermissions: ["print"]
    }
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 18;
  const maxWidth = pageWidth - marginX * 2;
  const topMargin = 20;
  const bottomLimit = pageHeight - 20;
  let y = topMargin;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = topMargin;
    }
  };

  const drawWrapped = (
    text: string,
    options: {
      fontSize?: number;
      fontStyle?: "normal" | "bold" | "italic";
      indent?: number;
      lineGap?: number;
      spaceAfter?: number;
    } = {}
  ) => {
    const fontSize = options.fontSize ?? 10.5;
    const fontStyle = options.fontStyle ?? "normal";
    const indent = options.indent ?? 0;
    const lineHeight = (fontSize * 0.43) + (options.lineGap ?? 0.6);

    doc.setFont("times", fontStyle);
    doc.setFontSize(fontSize);
    doc.setTextColor(0, 0, 0);

    const lines: string[] = doc.splitTextToSize(toPdfSafeText(text), maxWidth - indent);
    lines.forEach((line) => {
      ensureSpace(lineHeight + 1);
      doc.text(line, marginX + indent, y);
      y += lineHeight;
    });
    if (options.spaceAfter) y += options.spaceAfter;
  };

  // Document Masthead (Typed Black on White)
  doc.setFont("times", "bold");
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text("SHOPIVERSITY TECHNOLOGIES LTD.", marginX, y);
  doc.setFont("times", "normal");
  doc.text(toPdfSafeText(payload.updatedLabel), pageWidth - marginX, y, { align: "right" });
  y += 4;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 8;

  // Title & Subtitle
  drawWrapped(payload.title.toUpperCase(), { fontSize: 17, fontStyle: "bold", spaceAfter: 2 });
  drawWrapped(payload.subtitle, { fontSize: 10, fontStyle: "italic", spaceAfter: 4 });
  drawWrapped(payload.intro, { fontSize: 10.5, fontStyle: "normal", spaceAfter: 5 });

  // Entity Info Block
  if (payload.entityLines && payload.entityLines.length > 0) {
    ensureSpace(18);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    const startBoxY = y;
    y += 4;
    payload.entityLines.forEach((line) => {
      drawWrapped(line, { fontSize: 9.5, indent: 3, spaceAfter: 1 });
    });
    y += 1.5;
    doc.rect(marginX, startBoxY, maxWidth, y - startBoxY);
    y += 5;
  }

  // Summary Pillars
  if (payload.pillars && payload.pillars.length > 0) {
    drawWrapped("KEY POLICY PRINCIPLES", { fontSize: 11, fontStyle: "bold", spaceAfter: 2 });
    payload.pillars.forEach((p, idx) => {
      drawWrapped(`${idx + 1}. ${p.title}: ${p.body}`, {
        fontSize: 10,
        indent: 3,
        spaceAfter: 2
      });
    });
    y += 3;
  }

  // Main Numbered Sections
  payload.sections.forEach((sec) => {
    ensureSpace(14);
    drawWrapped(sec.heading, { fontSize: 11.5, fontStyle: "bold", spaceAfter: 2 });

    sec.paragraphs?.forEach((para) => {
      drawWrapped(para, { fontSize: 10.5, indent: 4, spaceAfter: 2.5 });
    });

    sec.bullets?.forEach((b) => {
      drawWrapped(`- ${b}`, { fontSize: 10, indent: 7, spaceAfter: 1.5 });
    });

    sec.numbered?.forEach((n, idx) => {
      drawWrapped(`${idx + 1}. ${n}`, { fontSize: 10, indent: 7, spaceAfter: 1.5 });
    });

    if (sec.table) {
      ensureSpace(22);
      autoTable(doc, {
        startY: y,
        margin: { left: marginX + 4, right: marginX },
        head: [sec.table.head.map((h) => toPdfSafeText(h))],
        body: sec.table.rows.map((r) => r.map((c) => toPdfSafeText(c))),
        theme: "grid",
        styles: {
          font: "times",
          fontSize: 8.5,
          textColor: [0, 0, 0],
          fillColor: [255, 255, 255],
          lineColor: [0, 0, 0],
          lineWidth: 0.2,
          cellPadding: 2.2
        },
        headStyles: {
          font: "times",
          fontStyle: "bold",
          textColor: [0, 0, 0],
          fillColor: [245, 245, 245]
        }
      });
      y = ((doc as any).lastAutoTable?.finalY ?? y) + 5;
    }

    y += 2;
  });

  if (payload.footerAck) {
    ensureSpace(14);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 5;
    drawWrapped(payload.footerAck, { fontSize: 9.5, fontStyle: "italic", spaceAfter: 3 });
  }

  // Page Footer Stamp on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont("times", "normal");
    doc.setFontSize(8);
    doc.setTextColor(60, 60, 60);
    doc.text(
      "SHOPIVERSITY OFFICIAL DOCUMENT - READ-ONLY PDF (NON-EDITABLE)",
      marginX,
      pageHeight - 10
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, pageHeight - 10, {
      align: "right"
    });
  }

  doc.setProperties({
    title: toPdfSafeText(payload.title),
    subject: "Shopiversity Legal Policy & Terms (Read-Only)",
    author: "Shopiversity Technologies Ltd.",
    keywords: "Shopiversity, Terms, Policy, Legal, Read-Only",
    creator: "Shopiversity Compliance System"
  });

  doc.save(payload.filename.endsWith(".pdf") ? payload.filename : `${payload.filename}.pdf`);
}

/**
 * Exports complete Admin User Dossier as a formatted, read-only PDF with embedded images.
 */
export async function exportUserDossierAsPdf(data: UserDossierExportPayload): Promise<void> {
  const { loaded: embeddedImages, skippedLabels } = await resolveEmbeddedImages(data.mediaImages);

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
    encryption: {
      userPassword: "",
      ownerPassword: createReadOnlySecret(),
      userPermissions: ["print"]
    }
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  let y = 16;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text("SHOPIVERSITY ADMINISTRATIVE USER DOSSIER", marginX, y);
  y += 6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(
    toPdfSafeText(
      `${data.userTag}  |  Role: ${data.roleLabel}  |  Status: ${data.standingLabel}  |  UID: ${data.uid}`
    ),
    marginX,
    y
  );
  y += 5;
  doc.text(
    toPdfSafeText(
      `Email: ${data.email || "N/A"}  |  Joined: ${data.joinedAt}${data.deletedAt ? `  |  Deleted: ${data.deletedAt}` : ""}`
    ),
    marginX,
    y
  );
  y += 6;

  // Law Enforcement Notice
  const noticeLines: string[] = doc.splitTextToSize(
    toPdfSafeText(`CONFIDENTIALITY & LAW ENFORCEMENT POLICY: ${data.lawEnforcementNotice}`),
    pageWidth - marginX * 2 - 4
  );
  doc.setFontSize(8.5);
  doc.setDrawColor(180, 83, 9);
  doc.setFillColor(255, 251, 235);
  const boxH = noticeLines.length * 4 + 4;
  doc.rect(marginX, y, pageWidth - marginX * 2, boxH, "FD");
  doc.setTextColor(120, 53, 15);
  doc.text(noticeLines, marginX + 2, y + 4);
  y += boxH + 6;

  // Embedded Visual Profile & Verification Images (Rendered inside file, no raw URLs)
  if (embeddedImages.length > 0 || skippedLabels.length > 0) {
    if (y > pageHeight - 75) {
      doc.addPage();
      y = 16;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text("SUBMITTED PROFILE & VERIFICATION PHOTOS", marginX, y);
    y += 4;

    const cardWidth = 56;
    const cardHeight = 60;
    const gap = 5;
    let col = 0;

    embeddedImages.forEach((img) => {
      if (col === 0 && y + cardHeight > pageHeight - 16) {
        doc.addPage();
        y = 16;
      }

      const x = marginX + col * (cardWidth + gap);
      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(x, y, cardWidth, cardHeight, 2, 2, "FD");

      const maxImgW = cardWidth - 6;
      const maxImgH = 42;
      const ratio = Math.min(maxImgW / img.width, maxImgH / img.height);
      const drawW = Math.max(10, img.width * ratio);
      const drawH = Math.max(10, img.height * ratio);
      const imgX = x + (cardWidth - drawW) / 2;
      const imgY = y + 3 + (maxImgH - drawH) / 2;

      doc.addImage(img.dataUrl, img.format, imgX, imgY, drawW, drawH);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      doc.text(toPdfSafeText(img.label).slice(0, 32), x + 3, y + 50);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.8);
      doc.setTextColor(100, 116, 139);
      doc.text(toPdfSafeText(img.category).slice(0, 34), x + 3, y + 55);

      col += 1;
      if (col >= 3) {
        col = 0;
        y += cardHeight + 4;
      }
    });

    if (col > 0) {
      y += cardHeight + 4;
    }

    if (skippedLabels.length > 0) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        toPdfSafeText(
          `On-file images unable to embed inline due to storage CORS: ${skippedLabels.join(", ")}`
        ),
        marginX,
        y
      );
      y += 5;
    }
    y += 3;
  }

  // KPIs & Spotlights Table
  if (y > pageHeight - 40) {
    doc.addPage();
    y = 16;
  }
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["Metric / Spotlight", "Value", "Details"]],
    body: [
      ...data.kpis.map((k) => [toPdfSafeText(k.label), toPdfSafeText(k.value), toPdfSafeText(k.note)]),
      ...data.spotlights.map((s) => [toPdfSafeText(s.label), toPdfSafeText(s.value), "Activity Spotlight"])
    ],
    theme: "grid",
    styles: { fontSize: 8.5, cellPadding: 2.2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: "bold" }
  });
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 7;

  // Complete Profile Information Table
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  if (y > pageHeight - 30) {
    doc.addPage();
    y = 16;
  }
  doc.text("COMPLETE USER-SUBMITTED PROFILE & VERIFICATION INFORMATION", marginX, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["Category", "Field", "Submitted Value"]],
    body: data.profileFields.map((r) => [
      toPdfSafeText(r.category),
      toPdfSafeText(r.field),
      toPdfSafeText(r.value)
    ]),
    theme: "striped",
    styles: { fontSize: 8, cellPadding: 2, overflow: "linebreak", textColor: [15, 23, 42] },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 36 }, 1: { cellWidth: 48 } }
  });
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 7;

  // Complete Activity Log Table
  if (y > pageHeight - 30) {
    doc.addPage();
    y = 16;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("COMPLETE USER ACTIVITY, BROWSE, WISHLIST, CART, ORDERS & AUDIT LOG", marginX, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["Category", "Item / Event", "Status", "Amount / Price", "Date", "Details"]],
    body:
      data.activities.length > 0
        ? data.activities.map((a) => [
            toPdfSafeText(a.section.toUpperCase()),
            toPdfSafeText(a.title),
            toPdfSafeText(a.status),
            toPdfSafeText(
              a.amountNgn > 0
                ? `NGN ${a.amountNgn.toLocaleString()}`
                : a.priceNgn > 0
                ? `NGN ${a.priceNgn.toLocaleString()}`
                : "-"
            ),
            toPdfSafeText(a.timestamp),
            toPdfSafeText(a.notes || "-")
          ])
        : [["-", "No recorded interactions yet", "-", "-", "-", "-"]],
    theme: "grid",
    styles: { fontSize: 7.5, cellPadding: 2, overflow: "linebreak", textColor: [15, 23, 42] },
    headStyles: { fillColor: [234, 88, 12], textColor: [255, 255, 255], fontStyle: "bold" }
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      toPdfSafeText(`READ-ONLY OFFICIAL DOSSIER - ${data.userTag} - Police / EFCC / Court Order Only`),
      marginX,
      pageHeight - 8
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, pageHeight - 8, { align: "right" });
  }

  doc.setProperties({
    title: toPdfSafeText(`Shopiversity Dossier - ${data.userTag}`),
    subject: "Shopiversity Confidential Compliance Dossier (Read-Only)",
    author: "Shopiversity Compliance System",
    creator: "Shopiversity Compliance System"
  });

  doc.save(`SHOPIVERSITY_Dossier_${safeFileSegment(data.userCode)}_${safeFileSegment(data.displayName)}.pdf`);
}

/**
 * Exports complete Admin User Dossier as a formatted, read-only Microsoft Word (.docx) document with embedded images.
 */
export async function exportUserDossierAsWord(data: UserDossierExportPayload): Promise<void> {
  const { loaded: embeddedImages, skippedLabels } = await resolveEmbeddedImages(data.mediaImages);

  const cellBorder = {
    top: { style: BorderStyle.SINGLE, size: 1, color: "CBD5E1" },
    bottom: { style: BorderStyle.SINGLE, size: 1, color: "CBD5E1" },
    left: { style: BorderStyle.SINGLE, size: 1, color: "CBD5E1" },
    right: { style: BorderStyle.SINGLE, size: 1, color: "CBD5E1" }
  };

  const makeHeaderCell = (text: string) =>
    new TableCell({
      borders: cellBorder,
      shading: { fill: "0F172A" },
      children: [
        new Paragraph({
          children: [new TextRun({ text, bold: true, color: "FFFFFF", size: 18 })]
        })
      ]
    });

  const makeCell = (text: string, bold = false) =>
    new TableCell({
      borders: cellBorder,
      children: [
        new Paragraph({
          children: [new TextRun({ text: text || "-", bold, size: 18, color: "0F172A" })]
        })
      ]
    });

  const imageParagraphs: Paragraph[] = [];
  if (embeddedImages.length > 0 || skippedLabels.length > 0) {
    imageParagraphs.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 120 },
        children: [new TextRun({ text: "Submitted Profile & Verification Photos", bold: true })]
      })
    );

    embeddedImages.forEach((img) => {
      const maxPx = 280;
      const scale = Math.min(1, maxPx / Math.max(img.width, img.height, 1));
      const drawW = Math.max(90, Math.round(img.width * scale));
      const drawH = Math.max(90, Math.round(img.height * scale));

      imageParagraphs.push(
        new Paragraph({
          spacing: { before: 120, after: 40 },
          children: [
            new TextRun({ text: `${img.label} `, bold: true, size: 20, color: "0F172A" }),
            new TextRun({ text: `(${img.category})`, size: 18, color: "64748B" })
          ]
        }),
        new Paragraph({
          spacing: { after: 140 },
          children: [
            new ImageRun({
              type: img.format === "PNG" ? "png" : "jpg",
              data: img.bytes,
              transformation: { width: drawW, height: drawH }
            })
          ]
        })
      );
    });

    if (skippedLabels.length > 0) {
      imageParagraphs.push(
        new Paragraph({
          spacing: { after: 120 },
          children: [
            new TextRun({
              text: `Note: Some images could not be embedded inline due to storage access policies (${skippedLabels.join(", ")}).`,
              italics: true,
              size: 18,
              color: "64748B"
            })
          ]
        })
      );
    }
  }

  const profileTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [makeHeaderCell("Category"), makeHeaderCell("Field"), makeHeaderCell("Submitted Value")]
      }),
      ...data.profileFields.map(
        (r) =>
          new TableRow({
            children: [makeCell(r.category), makeCell(r.field, true), makeCell(r.value)]
          })
      )
    ]
  });

  const activityRows =
    data.activities.length > 0
      ? data.activities
      : [
          {
            section: "-",
            title: "No recorded activity",
            status: "-",
            priceNgn: 0,
            amountNgn: 0,
            quantity: "-",
            timestamp: "-",
            notes: "-"
          }
        ];

  const activityTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeHeaderCell("Section"),
          makeHeaderCell("Item / Event"),
          makeHeaderCell("Status"),
          makeHeaderCell("Amount (₦)"),
          makeHeaderCell("Timestamp"),
          makeHeaderCell("Details")
        ]
      }),
      ...activityRows.map(
        (a) =>
          new TableRow({
            children: [
              makeCell(a.section.toUpperCase()),
              makeCell(a.title, true),
              makeCell(a.status),
              makeCell(
                a.amountNgn > 0
                  ? `₦${a.amountNgn.toLocaleString()}`
                  : a.priceNgn > 0
                  ? `₦${a.priceNgn.toLocaleString()}`
                  : "-"
              ),
              makeCell(a.timestamp),
              makeCell(a.notes || "-")
            ]
          })
      )
    ]
  });

  const wordDoc = new Document({
    protection: {
      type: DocumentProtectionType.READ_ONLY,
      password: createReadOnlySecret()
    },
    sections: [
      {
        children: [
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            alignment: AlignmentType.LEFT,
            children: [new TextRun({ text: "SHOPIVERSITY ADMINISTRATIVE USER DOSSIER (READ-ONLY)", bold: true })]
          }),
          new Paragraph({
            spacing: { after: 120 },
            children: [
              new TextRun({
                text: `${data.userTag}  |  Role: ${data.roleLabel}  |  Status: ${data.standingLabel}  |  UID: ${data.uid}`,
                size: 20
              })
            ]
          }),
          new Paragraph({
            spacing: { after: 200 },
            children: [
              new TextRun({
                text: `CONFIDENTIALITY NOTICE: ${data.lawEnforcementNotice}`,
                italics: true,
                color: "92400E",
                size: 18
              })
            ]
          }),
          ...imageParagraphs,
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 160, after: 100 },
            children: [new TextRun({ text: "Summary Metrics & Spotlights", bold: true })]
          }),
          ...data.kpis.map(
            (k) =>
              new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({ text: `• ${k.label}: `, bold: true, size: 20 }),
                  new TextRun({ text: `${k.value} (${k.note})`, size: 20 })
                ]
              })
          ),
          ...data.spotlights.map(
            (s) =>
              new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({ text: `• ${s.label}: `, bold: true, size: 20 }),
                  new TextRun({ text: s.value, size: 20 })
                ]
              })
          ),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 240, after: 120 },
            children: [new TextRun({ text: "All Information Submitted by User", bold: true })]
          }),
          profileTable,
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 280, after: 120 },
            children: [new TextRun({ text: "Complete Activity, Browse, Wishlist, Cart & Order Audit", bold: true })]
          }),
          activityTable
        ]
      }
    ]
  });

  const blob = await Packer.toBlob(wordDoc);
  triggerBlobDownload(
    blob,
    `SHOPIVERSITY_Dossier_${safeFileSegment(data.userCode)}_${safeFileSegment(data.displayName)}.docx`
  );
}

/**
 * Exports complete Admin User Dossier as a multi-sheet, protected read-only Excel (.xlsx) workbook
 * with embedded visual images (no raw URL links).
 */
export async function exportUserDossierAsExcel(data: UserDossierExportPayload): Promise<void> {
  const [{ loaded: embeddedImages, skippedLabels }, ExcelJSMod] = await Promise.all([
    resolveEmbeddedImages(data.mediaImages),
    import("exceljs/dist/exceljs.min.js")
  ]);

  const WorkbookCtor =
    (ExcelJSMod as any)?.Workbook ||
    (ExcelJSMod as any)?.default?.Workbook ||
    (typeof window !== "undefined" ? (window as any).ExcelJS?.Workbook : undefined);
  if (!WorkbookCtor) {
    throw new Error("Excel export engine failed to initialize.");
  }

  const workbook = new WorkbookCtor();
  workbook.creator = "Shopiversity Compliance System";
  workbook.created = new Date();
  const sheetSecret = createReadOnlySecret();

  const lockWorksheet = async (ws: any) => {
    await ws.protect(sheetSecret, {
      selectLockedCells: true,
      selectUnlockedCells: false,
      formatCells: false,
      formatColumns: false,
      formatRows: false,
      insertColumns: false,
      insertRows: false,
      insertHyperlinks: false,
      deleteColumns: false,
      deleteRows: false,
      sort: false,
      autoFilter: false,
      pivotTables: false,
      scenarios: false,
      objects: false
    });
  };

  // Sheet 1: Summary & Profile
  const summarySheet = workbook.addWorksheet("Summary & Profile");
  summarySheet.columns = [
    { header: "Category", key: "category", width: 24 },
    { header: "Field", key: "field", width: 32 },
    { header: "Submitted Value", key: "value", width: 58 }
  ];
  summarySheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  summarySheet.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0F172A" }
  };

  const summaryRows = [
    { category: "Dossier Header", field: "User Tag", value: data.userTag },
    { category: "Dossier Header", field: "Firebase UID", value: data.uid },
    { category: "Dossier Header", field: "Role", value: data.roleLabel },
    { category: "Dossier Header", field: "Account Standing", value: data.standingLabel },
    { category: "Dossier Header", field: "Archived Deleted Account", value: data.isArchivedDeleted ? "Yes" : "No" },
    { category: "Dossier Header", field: "Confidentiality Policy", value: data.lawEnforcementNotice },
    ...data.kpis.map((k) => ({ category: "KPI Summary", field: k.label, value: `${k.value} (${k.note})` })),
    ...data.spotlights.map((s) => ({ category: "Spotlight", field: s.label, value: s.value })),
    ...data.profileFields.map((p) => ({
      category: p.category,
      field: p.field,
      value: p.value
    }))
  ];
  summaryRows.forEach((r) => summarySheet.addRow(r));
  await lockWorksheet(summarySheet);

  // Sheet 2: Embedded Visual Verification & Profile Photos
  const mediaSheet = workbook.addWorksheet("Verification Photos");
  mediaSheet.columns = [
    { header: "Photo Label", key: "label", width: 30 },
    { header: "Category", key: "category", width: 26 },
    { header: "Embedded Image", key: "image", width: 38 }
  ];
  mediaSheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  mediaSheet.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0F172A" }
  };

  if (embeddedImages.length > 0) {
    let currentRowOneBased = 2;
    for (const img of embeddedImages) {
      const row = mediaSheet.getRow(currentRowOneBased);
      row.values = [img.label, img.category, ""];
      row.height = 175;
      row.alignment = { vertical: "middle", wrapText: true };

      const maxDim = 210;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
      const drawW = Math.max(80, Math.round(img.width * scale));
      const drawH = Math.max(80, Math.round(img.height * scale));

      const imageId = workbook.addImage({
        base64: img.base64,
        extension: img.format === "PNG" ? "png" : "jpeg"
      });
      mediaSheet.addImage(imageId, {
        tl: { col: 2.1, row: currentRowOneBased - 0.9 },
        ext: { width: drawW, height: drawH }
      });
      currentRowOneBased += 1;
    }
  } else {
    mediaSheet.addRow({
      label: "No embedded photo files available",
      category: "Verification Media",
      image:
        skippedLabels.length > 0
          ? `Restricted by external CORS for: ${skippedLabels.join(", ")}`
          : "User has not uploaded profile/ID photos"
    });
  }
  await lockWorksheet(mediaSheet);

  const addActivitySheet = async (sheetName: string, rows: DossierActivityRow[]) => {
    const ws = workbook.addWorksheet(sheetName);
    ws.columns = [
      { header: "Section", key: "Section", width: 16 },
      { header: "Item / Event", key: "ItemOrEvent", width: 34 },
      { header: "Status", key: "Status", width: 24 },
      { header: "Price (NGN)", key: "PriceNGN", width: 14 },
      { header: "Amount Paid / Earned (NGN)", key: "AmountPaidOrEarnedNGN", width: 22 },
      { header: "Quantity", key: "Quantity", width: 10 },
      { header: "Timestamp", key: "Timestamp", width: 24 },
      { header: "Reference ID", key: "ReferenceID", width: 24 },
      { header: "Details / Notes", key: "Notes", width: 42 }
    ];
    ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    ws.getRow(1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFEA580C" }
    };

    const effective =
      rows.length > 0
        ? rows
        : [
            {
              section: "-",
              title: "No records",
              status: "-",
              priceNgn: 0,
              amountNgn: 0,
              quantity: "-",
              timestamp: "-",
              notes: "-",
              productId: "-"
            }
          ];

    effective.forEach((a) => {
      ws.addRow({
        Section: a.section.toUpperCase(),
        ItemOrEvent: a.title,
        Status: a.status,
        PriceNGN: a.priceNgn,
        AmountPaidOrEarnedNGN: a.amountNgn,
        Quantity: a.quantity,
        Timestamp: a.timestamp,
        ReferenceID: a.productId || "-",
        Notes: a.notes || "-"
      });
    });

    await lockWorksheet(ws);
  };

  await addActivitySheet("All Activity", data.activities);
  await addActivitySheet(
    "Viewed & Wishlist",
    data.activities.filter((a) => a.section === "viewed" || a.section === "wishlisted")
  );
  await addActivitySheet(
    "Orders Sales & Cart",
    data.activities.filter((a) => a.section === "ordered" || a.section === "sold" || a.section === "carted")
  );
  await addActivitySheet(
    "Deliveries & Trust",
    data.activities.filter((a) => a.section === "delivered" || a.section === "deleted" || a.section === "trust")
  );

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  triggerBlobDownload(
    blob,
    `SHOPIVERSITY_Dossier_${safeFileSegment(data.userCode)}_${safeFileSegment(data.displayName)}.xlsx`
  );
}
