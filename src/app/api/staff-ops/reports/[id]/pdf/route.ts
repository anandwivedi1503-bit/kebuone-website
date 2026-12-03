import { NextResponse } from "next/server";
import mongoose from "mongoose";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canAccessStaffReport } from "@/lib/staffOpsAccess";
import { createStaffReportPdf, staffReportPdfFileName } from "@/lib/staffReportPdf";
import AdminStaff from "@/models/AdminStaff";
import StaffReport from "@/models/StaffReport";

export const runtime = "nodejs";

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
    const pdf = await createStaffReportPdf(report, author?.displayName || gate.session.displayName || report.username);
    const filename = staffReportPdfFileName(report);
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
