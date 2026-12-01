import PDFDocument from "pdfkit";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";

export type StaffLeadPdfRecord = {
  leadId?: unknown;
  workerName?: unknown;
  phone?: unknown;
  platform?: unknown;
  vehicleType?: unknown;
  workerLocation?: unknown;
  area?: unknown;
  interested?: unknown;
  budgetPreference?: unknown;
  followUpAt?: unknown;
  status?: unknown;
  remarks?: unknown;
  createdByName?: unknown;
  createdBy?: unknown;
  createdAt?: unknown;
};

export type StaffLeadPdfOptions = {
  title: string;
  employeeName?: string;
  periodStart?: Date;
  periodEnd?: Date;
  leads?: StaffLeadPdfRecord[];
  leadCount?: number;
};

const display = (value: unknown) => {
  if (value == null || value === "") return "-";
  if (value instanceof Date) return value.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
  if (typeof value === "string" && /^\d{4}-\d\d-\d\dT/.test(value)) {
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) return date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
  }
  return String(value);
};

const fontFiles = {
  regular: readFileSync(path.join(process.cwd(), "public", "fonts", "staff-noto-devanagari-400.ttf")),
  bold: readFileSync(path.join(process.cwd(), "public", "fonts", "staff-noto-devanagari-700.ttf")),
};

function fontName(weight: 400 | 700) {
  return weight === 700 ? "Staff Sans Bold" : "Staff Sans";
}

function textWithScript(
  doc: PDFKit.PDFDocument,
  value: string,
  weight: 400 | 700,
  color: string,
  options: PDFKit.Mixins.TextOptions = {},
) {
  doc.font(fontName(weight)).fillColor(color).text(value, options);
}

function writeField(doc: PDFKit.PDFDocument, label: string, value: unknown) {
  textWithScript(doc, `${label}: `, 700, "#26354d", { continued: true });
  textWithScript(doc, display(value), 400, "#344054", { width: 480 });
}

function createDocument(options: StaffLeadPdfOptions) {
  const doc = new PDFDocument({ size: "A4", margin: 42, bufferPages: false, info: { Title: options.title, Author: "EVUDDY Staff Operations" } });
  doc.registerFont("Staff Sans", fontFiles.regular);
  doc.registerFont("Staff Sans Bold", fontFiles.bold);
  doc.fontSize(19);
  textWithScript(doc, options.title, 700, "#0a1134");
  doc.moveDown(0.3).fontSize(9);
  if (options.employeeName) textWithScript(doc, `Sales employee: ${options.employeeName}`, 400, "#526078");
  if (options.periodStart && options.periodEnd) {
    const start = options.periodStart.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
    const end = options.periodEnd.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
    textWithScript(doc, `Period: ${start} to ${end} (IST)`, 400, "#526078");
  }
  textWithScript(doc, `Gig-worker records: ${options.leadCount ?? options.leads?.length ?? 0}`, 400, "#526078");
  textWithScript(doc, `Generated: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} (IST)`, 400, "#526078");
  doc.moveDown(0.8);

  return doc;
}

function writeLead(doc: PDFKit.PDFDocument, lead: StaffLeadPdfRecord, index: number) {
  if (doc.y > 690) doc.addPage();
  doc.moveDown(0.3).fontSize(11);
  textWithScript(doc, `${index + 1}. ${display(lead.workerName)}`, 700, "#18a968");
  doc.moveDown(0.15).fontSize(9);
  writeField(doc, "Lead ID", lead.leadId);
  writeField(doc, "Mobile", lead.phone);
  writeField(doc, "Platform", lead.platform);
  writeField(doc, "Vehicle", lead.vehicleType);
  writeField(doc, "Gig-worker location", lead.workerLocation);
  writeField(doc, "Assigned sales area", lead.area);
  writeField(doc, "Interest / status", `${display(lead.interested)} / ${display(lead.status)}`);
  writeField(doc, "Budget / rental preference", lead.budgetPreference);
  writeField(doc, "Follow-up", lead.followUpAt);
  writeField(doc, "Captured by", lead.createdByName || lead.createdBy);
  writeField(doc, "Submitted", lead.createdAt);
  if (lead.remarks) writeField(doc, "Notes", lead.remarks);
  doc.moveDown(0.45).strokeColor("#dbe3ee").moveTo(42, doc.y).lineTo(553, doc.y).stroke();
}

async function appendLeads(doc: PDFKit.PDFDocument, records: AsyncIterable<StaffLeadPdfRecord> | Iterable<StaffLeadPdfRecord>) {
  let count = 0;
  for await (const lead of records) {
    if (doc.destroyed) break;
    writeLead(doc, lead, count++);
  }
  if (doc.destroyed) return;
  if (count === 0) {
    doc.fontSize(11);
    textWithScript(doc, "No gig-worker records were submitted during this period.", 400, "#526078");
  }
  doc.end();
}

export function createStaffLeadPdfStream(options: StaffLeadPdfOptions) {
  const doc = createDocument(options);
  void appendLeads(doc, options.leads || []).catch((error) => doc.destroy(error instanceof Error ? error : new Error("PDF generation failed.")));
  return doc as Readable;
}

export function createStaffLeadPdfStreamFromCursor(options: StaffLeadPdfOptions, records: AsyncIterable<StaffLeadPdfRecord>) {
  const doc = createDocument(options);
  void appendLeads(doc, records).catch((error) => doc.destroy(error instanceof Error ? error : new Error("PDF generation failed.")));
  return doc as Readable;
}

export async function createStaffLeadPdf(options: StaffLeadPdfOptions): Promise<Buffer> {
  const doc = createDocument(options);
  const chunks: Buffer[] = [];
  const result = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer | Uint8Array) => chunks.push(Buffer.from(chunk)));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  void appendLeads(doc, options.leads || []).catch((error) => doc.destroy(error instanceof Error ? error : new Error("PDF generation failed.")));
  return result;
}

export async function createStaffLeadPdfFromCursor(options: StaffLeadPdfOptions, records: AsyncIterable<StaffLeadPdfRecord>): Promise<Buffer> {
  const doc = createDocument(options);
  const chunks: Buffer[] = [];
  const result = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer | Uint8Array) => chunks.push(Buffer.from(chunk)));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  void appendLeads(doc, records).catch((error) => doc.destroy(error instanceof Error ? error : new Error("PDF generation failed.")));
  return result;
}
