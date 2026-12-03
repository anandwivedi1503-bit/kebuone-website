import PDFDocument from "pdfkit";
import { readFileSync } from "node:fs";
import path from "node:path";

export type StaffReportPdfData = {
  reportType: string;
  periodStart: Date | string;
  periodEnd: Date | string;
  submittedAt: Date | string;
  username: string;
  department?: string;
  summary?: string;
  accomplishments?: string;
  blockers?: string;
  gigWorkerLeadCount?: number;
  reviewStatus?: string;
  reviewNote?: string;
};

const regularFont = readFileSync(path.join(process.cwd(), "public", "fonts", "staff-noto-devanagari-400.ttf"));
const boldFont = readFileSync(path.join(process.cwd(), "public", "fonts", "staff-noto-devanagari-700.ttf"));

function safeText(value: unknown, fallback = "-") {
  const text = String(value ?? "")
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    // The bundled Noto font does not contain emoji glyphs. Drop supplementary
    // characters so a user's pasted emoji cannot break PDF text shaping.
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, " ")
    .replace(/[\uD800-\uDFFF]/g, "")
    .trim();
  return text || fallback;
}

function dateInIst(value: Date | string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "-";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function staffReportPdfFileName(report: Pick<StaffReportPdfData, "reportType" | "username" | "periodStart">) {
  const username = safeText(report.username, "staff").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60) || "staff";
  const periodStart = new Date(report.periodStart);
  const istDateParts = Number.isFinite(periodStart.getTime())
    ? new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(periodStart)
    : [];
  const dateParts = Object.fromEntries(istDateParts.map(({ type, value }) => [type, value]));
  const date = dateParts.year && dateParts.month && dateParts.day
    ? `${dateParts.year}-${dateParts.month}-${dateParts.day}`
    : "undated";
  const reportType = safeText(report.reportType, "report").toLowerCase().replace(/[^a-z0-9_-]/g, "") || "report";
  return `evuddy-${reportType}-report-${username}-${date}.pdf`;
}

export async function createStaffReportPdf(report: StaffReportPdfData, employeeName: string): Promise<Buffer> {
  const reportType = safeText(report.reportType, "STAFF").toUpperCase();
  const username = safeText(report.username, "-");
  const doc = new PDFDocument({
    size: "A4",
    margin: 48,
    info: { Title: `EVUDDY ${reportType} staff report`, Author: "EVUDDY Staff Operations" },
  });
  const chunks: Buffer[] = [];
  const output = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer | Uint8Array) => chunks.push(Buffer.from(chunk)));
    doc.once("end", () => resolve(Buffer.concat(chunks)));
    doc.once("error", reject);
  });

  try {
    doc.registerFont("EVUDDY Regular", regularFont);
    doc.registerFont("EVUDDY Bold", boldFont);

    const heading = (value: string) => doc.font("EVUDDY Bold").fontSize(11).fillColor("#18233d").text(value);
    const paragraph = (value: unknown) => doc.font("EVUDDY Regular").fontSize(10).fillColor("#344054").text(safeText(value), { lineGap: 3 });

    doc.font("EVUDDY Bold").fontSize(20).fillColor("#0a1134").text("EVUDDY Staff Report");
    doc.moveDown(0.5);
    paragraph(`Employee: ${safeText(employeeName)} (${username})`);
    paragraph(`Department: ${report.department ? safeText(report.department) : "-"}`);
    paragraph(`Report type: ${reportType}`);
    paragraph(`Period: ${dateInIst(report.periodStart)} to ${dateInIst(report.periodEnd)} (IST)`);
    paragraph(`Submitted: ${dateInIst(report.submittedAt)} (IST)`);
    paragraph(`Review status: ${safeText(report.reviewStatus || "SUBMITTED")}`);
    if (report.gigWorkerLeadCount != null) paragraph(`Gig-worker leads included: ${Math.max(0, Math.floor(Number(report.gigWorkerLeadCount) || 0))}`);
    doc.moveDown(0.7);
    heading("Work summary");
    paragraph(report.summary || "No written summary was provided.");
    if (report.accomplishments) {
      doc.moveDown(0.5);
      heading("Key accomplishments");
      paragraph(report.accomplishments);
    }
    if (report.blockers) {
      doc.moveDown(0.5);
      heading("Help needed / blockers");
      paragraph(report.blockers);
    }
    if (report.reviewNote) {
      doc.moveDown(0.5);
      heading("Manager feedback");
      paragraph(report.reviewNote);
    }
    doc.end();
  } catch (error) {
    doc.destroy(error instanceof Error ? error : new Error("Staff report PDF rendering failed."));
  }

  const buffer = await output;
  if (buffer.length < 100 || buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("Staff report PDF renderer returned an invalid document.");
  }
  return buffer;
}
