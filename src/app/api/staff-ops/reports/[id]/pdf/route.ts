import { NextResponse } from "next/server";
import mongoose from "mongoose";
import PDFDocument from "pdfkit";
import { readFileSync } from "node:fs";
import path from "node:path";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canAccessStaffReport } from "@/lib/staffOpsAccess";
import AdminStaff from "@/models/AdminStaff";
import StaffReport from "@/models/StaffReport";

export const runtime = "nodejs";

const regularFont = readFileSync(path.join(process.cwd(), "public", "fonts", "staff-noto-devanagari-400.ttf"));
const boldFont = readFileSync(path.join(process.cwd(), "public", "fonts", "staff-noto-devanagari-700.ttf"));

function dateInIst(value: Date | string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(date)
    : "-";
}

function createReportPdf(report: {
  reportType: string; periodStart: Date; periodEnd: Date; submittedAt: Date;
  username: string; department?: string; summary?: string; accomplishments?: string;
  blockers?: string; gigWorkerLeadCount?: number; reviewStatus?: string; reviewNote?: string;
}, employeeName: string) {
  const doc = new PDFDocument({
    size: "A4",
    margin: 48,
    info: { Title: `EVUDDY ${report.reportType} staff report`, Author: "EVUDDY Staff Operations" },
  });
  const chunks: Buffer[] = [];
  const result = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer | Uint8Array) => chunks.push(Buffer.from(chunk)));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.registerFont("EVUDDY Regular", regularFont);
  doc.registerFont("EVUDDY Bold", boldFont);

  const heading = (value: string) => doc.font("EVUDDY Bold").fontSize(11).fillColor("#18233d").text(value, { continued: false });
  const paragraph = (value: string) => doc.font("EVUDDY Regular").fontSize(10).fillColor("#344054").text(value || "-", { lineGap: 3 });

  doc.font("EVUDDY Bold").fontSize(20).fillColor("#0a1134").text("EVUDDY Staff Report");
  doc.moveDown(0.5);
  paragraph(`Employee: ${employeeName} (${report.username})`);
  paragraph(`Department: ${report.department || "-"}`);
  paragraph(`Report type: ${report.reportType}`);
  paragraph(`Period: ${dateInIst(report.periodStart)} to ${dateInIst(report.periodEnd)} (IST)`);
  paragraph(`Submitted: ${dateInIst(report.submittedAt)} (IST)`);
  paragraph(`Review status: ${report.reviewStatus || "SUBMITTED"}`);
  if (report.gigWorkerLeadCount != null) paragraph(`Gig-worker leads included: ${report.gigWorkerLeadCount}`);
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
  return result;
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ success: false, message: "Report not found." }, { status: 404 });

  await connectDB();
  const report = await StaffReport.findById(id).select(
    "username department reportType periodStart periodEnd submittedAt summary accomplishments blockers gigWorkerLeadCount reviewStatus reviewNote",
  ).lean() as {
    username: string; department?: string; reportType: string; periodStart: Date; periodEnd: Date;
    submittedAt: Date; summary?: string; accomplishments?: string; blockers?: string;
    gigWorkerLeadCount?: number; reviewStatus?: string; reviewNote?: string;
  } | null;
  if (!report) return NextResponse.json({ success: false, message: "Report not found." }, { status: 404 });

  const author = await AdminStaff.findOne({ username: report.username })
    .select("displayName department jobTitle reportingManagerEmail reportCcEmails").lean() as {
      displayName?: string; department?: string; jobTitle?: string;
      reportingManagerEmail?: string; reportCcEmails?: string[];
    } | null;
  if (!canAccessStaffReport(gate.session, report.username, {
    ...author,
    department: report.department || author?.department,
  })) {
    return NextResponse.json({ success: false, message: "You cannot access this report." }, { status: 403 });
  }

  try {
    const pdf = await createReportPdf(report, author?.displayName || gate.session.displayName || report.username);
    const safeUsername = report.username.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filename = `evuddy-${report.reportType.toLowerCase()}-report-${safeUsername}-${new Date(report.periodStart).toISOString().slice(0, 10)}.pdf`;
    return new NextResponse(new Uint8Array(pdf), { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    console.error("STAFF REPORT PDF GENERATION FAILED:", error);
    return NextResponse.json({ success: false, message: "Could not generate the report PDF." }, { status: 500 });
  }
}
