import { NextResponse } from "next/server";
import mongoose from "mongoose";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isStaffReportRecipient } from "@/lib/staffOpsAccess";
import { readStaffReportPdf } from "@/lib/staffReportAttachment";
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
  const report = await StaffReport.findById(id).select("username attachmentPublicId attachmentFileName").lean() as {
    username: string; attachmentPublicId?: string; attachmentFileName?: string;
  } | null;
  if (!report) return NextResponse.json({ success: false, message: "Report not found." }, { status: 404 });
  if (!report.attachmentPublicId) return NextResponse.json({ success: false, message: "This report has no PDF attachment." }, { status: 404 });
  const author = await AdminStaff.findOne({ username: report.username }).select("reportingManagerEmail reportCcEmails").lean() as {
    reportingManagerEmail?: string; reportCcEmails?: string[];
  } | null;
  const allowed = report.username === gate.session.username || canManageStaffOperations(gate.session) || isStaffReportRecipient(gate.session, author);
  if (!allowed) return NextResponse.json({ success: false, message: "You cannot access this report attachment." }, { status: 403 });
  try {
    const buffer = await readStaffReportPdf(report.attachmentPublicId);
    const fileName = (report.attachmentFileName || "employee-report.pdf").replace(/[\r\n"\\]/g, "_");
    return new NextResponse(new Uint8Array(buffer), { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    console.error("STAFF REPORT ATTACHMENT DOWNLOAD FAILED:", error);
    return NextResponse.json({ success: false, message: "Could not download the report attachment." }, { status: 502 });
  }
}
