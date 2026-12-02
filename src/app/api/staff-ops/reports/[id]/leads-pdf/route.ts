import { NextResponse } from "next/server";
import mongoose from "mongoose";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isSalesStaff, isStaffReportRecipient } from "@/lib/staffOpsAccess";
import { readStaffReportPdf } from "@/lib/staffReportAttachment";
import { buildStaffReportLeadsPdf } from "@/lib/staffReportLeadsPdf";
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
  const report = await StaffReport.findById(id)
    .select("username department periodStart periodEnd leadsPdfPublicId leadsPdfFileName")
    .lean() as {
      username: string; department?: string; periodStart: Date; periodEnd: Date;
      leadsPdfPublicId?: string; leadsPdfFileName?: string;
    } | null;
  if (!report) return NextResponse.json({ success: false, message: "Report not found." }, { status: 404 });

  const author = await AdminStaff.findOne({ username: report.username })
    .select("department jobTitle displayName reportingManagerEmail reportCcEmails")
    .lean() as {
      department?: string; jobTitle?: string; displayName?: string;
      reportingManagerEmail?: string; reportCcEmails?: string[];
    } | null;
  const allowed = report.username === gate.session.username
    || canManageStaffOperations(gate.session)
    || isStaffReportRecipient(gate.session, author);
  if (!allowed) return NextResponse.json({ success: false, message: "You cannot access this report PDF." }, { status: 403 });

  try {
    let buffer: Buffer;
    let fileName = report.leadsPdfFileName || `evuddy-gig-worker-leads-${report.username}.pdf`;
    if (report.leadsPdfPublicId) {
      buffer = await readStaffReportPdf(report.leadsPdfPublicId);
    } else if (isSalesStaff({ role: "staff", department: report.department || author?.department, jobTitle: author?.jobTitle })) {
      const generated = await buildStaffReportLeadsPdf({
        username: report.username,
        employeeName: author?.displayName || report.username,
        periodStart: report.periodStart,
        periodEnd: report.periodEnd,
      });
      buffer = Buffer.from(generated.leadsPdf.contentBase64, "base64");
      fileName = generated.leadsPdf.filename;
    } else {
      return NextResponse.json({ success: false, message: "This report has no gig-worker leads PDF." }, { status: 404 });
    }

    fileName = fileName.replace(/[\r\n"\\]/g, "_");
    return new NextResponse(new Uint8Array(buffer), { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    console.error("STAFF SALES LEADS PDF DOWNLOAD FAILED:", error);
    return NextResponse.json({ success: false, message: "Could not load the gig-worker leads PDF." }, { status: 502 });
  }
}
