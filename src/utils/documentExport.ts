import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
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
 * Exports complete Admin User Dossier as a formatted PDF.
 */
export function exportUserDossierAsPdf(data: UserDossierExportPayload): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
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

  // KPIs & Spotlights Table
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
      toPdfSafeText(`Confidential Admin Dossier - ${data.userTag} - Police / EFCC / Court Order Only`),
      marginX,
      pageHeight - 8
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, pageHeight - 8, { align: "right" });
  }

  doc.save(`SHOPIVERSITY_Dossier_${safeFileSegment(data.userCode)}_${safeFileSegment(data.displayName)}.pdf`);
}

/**
 * Exports complete Admin User Dossier as a formatted Microsoft Word (.docx) document.
 */
export async function exportUserDossierAsWord(data: UserDossierExportPayload): Promise<void> {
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
    sections: [
      {
        children: [
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            alignment: AlignmentType.LEFT,
            children: [new TextRun({ text: "SHOPIVERSITY ADMINISTRATIVE USER DOSSIER", bold: true })]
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
 * Exports complete Admin User Dossier as a multi-sheet Excel (.xlsx) workbook.
 */
export function exportUserDossierAsExcel(data: UserDossierExportPayload): void {
  const wb = XLSX.utils.book_new();

  const summaryRows = [
    { Category: "Dossier Header", Field: "User Tag", SubmittedValue: data.userTag },
    { Category: "Dossier Header", Field: "Firebase UID", SubmittedValue: data.uid },
    { Category: "Dossier Header", Field: "Role", SubmittedValue: data.roleLabel },
    { Category: "Dossier Header", Field: "Account Standing", SubmittedValue: data.standingLabel },
    { Category: "Dossier Header", Field: "Archived Deleted Account", SubmittedValue: data.isArchivedDeleted ? "Yes" : "No" },
    { Category: "Dossier Header", Field: "Confidentiality Policy", SubmittedValue: data.lawEnforcementNotice },
    ...data.kpis.map((k) => ({ Category: "KPI Summary", Field: k.label, SubmittedValue: `${k.value} (${k.note})` })),
    ...data.spotlights.map((s) => ({ Category: "Spotlight", Field: s.label, SubmittedValue: s.value })),
    ...data.profileFields.map((p) => ({
      Category: p.category,
      Field: p.field,
      SubmittedValue: p.value
    }))
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), "Summary & Profile");

  const mapActivitySheet = (rows: DossierActivityRow[]) =>
    (rows.length > 0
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
        ]
    ).map((a) => ({
      Section: a.section.toUpperCase(),
      ItemOrEvent: a.title,
      Status: a.status,
      PriceNGN: a.priceNgn,
      AmountPaidOrEarnedNGN: a.amountNgn,
      Quantity: a.quantity,
      Timestamp: a.timestamp,
      ReferenceID: a.productId || "-",
      Notes: a.notes || "-"
    }));

  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mapActivitySheet(data.activities)), "All Activity");
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      mapActivitySheet(data.activities.filter((a) => a.section === "viewed" || a.section === "wishlisted"))
    ),
    "Viewed & Wishlist"
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      mapActivitySheet(data.activities.filter((a) => a.section === "ordered" || a.section === "sold" || a.section === "carted"))
    ),
    "Orders Sales & Cart"
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      mapActivitySheet(data.activities.filter((a) => a.section === "delivered" || a.section === "deleted" || a.section === "trust"))
    ),
    "Deliveries & Trust"
  );

  XLSX.writeFile(
    wb,
    `SHOPIVERSITY_Dossier_${safeFileSegment(data.userCode)}_${safeFileSegment(data.displayName)}.xlsx`
  );
}
