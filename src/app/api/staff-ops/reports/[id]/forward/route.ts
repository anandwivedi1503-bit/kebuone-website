import { NextResponse } from "next/server";
import mongoose from "mongoose";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isStaffReportRecipient } from "@/lib/staffOpsAccess";
import { sendStaffReportEmail } from "@/lib/staffReportEmail";
import { buildStaffReportLeadsPdf } from "@/lib/staffReportLeadsPdf";
import { readStaffReportPdf } from "@/lib/staffReportAttachment";
import AdminStaff from "@/models/AdminStaff";
import StaffReport from "@/models/StaffReport";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ success: false, message: "Report not found." }, { status: 404 });
  await connectDB();
  const report = await StaffReport.findById(id).lean() as {
    _id: mongoose.Types.ObjectId; username: string; reportType: string; periodStart: Date; periodEnd: Date;
    summary: string; department?: string; accomplishments?: string; blockers?: string;
    attachmentPublicId?: string; attachmentFileName?: string;
  } | null;
  if (!report) return NextResponse.json({ success: false, message: "Report not found." }, { status: 404 });
  const author = await AdminStaff.findOne({ username: report.username }).select("displayName department reportingManagerEmail reportCcEmails").lean() as {
    displayName?: string; department?: string; reportingManagerEmail?: string; reportCcEmails?: string[];
  } | null;
  const ownReport = report.username === gate.session.username;
  const reportRecipient = isStaffReportRecipient(gate.session, author);
  if (!ownReport && !reportRecipient && !canManageStaffOperations(gate.session)) {
    return NextResponse.json({ success: false, message: "You can only forward your own report or a report addressed to you." }, { status: 403 });
  }
  let managerEmail = author?.reportingManagerEmail || "";
  let ccEmails = author?.reportCcEmails || [];
  if (reportRecipient && !ownReport) {
    const managerProfile = await AdminStaff.findOne({ username: gate.session.username }).select("reportingManagerEmail reportCcEmails").lean() as {
      reportingManagerEmail?: string; reportCcEmails?: string[];
    } | null;
    managerEmail = managerProfile?.reportingManagerEmail || "";
    ccEmails = managerProfile?.reportCcEmails || [];
  }
  if (!managerEmail) return NextResponse.json({ success: false, message: "Set the employee’s reporting manager email in Team Access before forwarding." }, { status: 409 });
  const employeeName = author?.displayName || report.username;
  const salesLeadReport = /(^|\s)sales(\s|$)/i.test(String(author?.department || "").replace(/[^a-z0-9]+/gi, " ").trim())
    ? await buildStaffReportLeadsPdf({ username: report.username, employeeName, periodStart: report.periodStart, periodEnd: report.periodEnd })
    : null;
  let reportPdf: { filename: string; contentBase64: string } | undefined;
  if (report.attachmentPublicId) {
    try {
      reportPdf = {
        filename: report.attachmentFileName || "employee-report.pdf",
        contentBase64: (await readStaffReportPdf(report.attachmentPublicId)).toString("base64"),
      };
    } catch (error) {
      console.error("STAFF REPORT PDF READ FAILED:", error);
      return NextResponse.json({ success: false, message: "The report PDF could not be loaded, so it was not forwarded." }, { status: 502 });
    }
  }
  const result = await sendStaffReportEmail({
    reportId: String(report._id), employeeName, username: report.username,
    managerEmail, ccEmails, reportType: report.reportType, periodStart: report.periodStart, periodEnd: report.periodEnd,
    department: report.department || author?.department || "", forwardedBy: ownReport ? undefined : (gate.session.displayName || gate.session.username),
    summary: report.summary, accomplishments: report.accomplishments, blockers: report.blockers,
    ...(reportPdf ? { reportPdf } : {}),
    ...(salesLeadReport ? { gigWorkerLeadCount: salesLeadReport.count, leadsPdf: salesLeadReport.leadsPdf } : {}),
  });
  await StaffReport.updateOne({ _id: report._id }, {
    $set: { managerEmailStatus: result.status, managerEmailIssue: result.issue || "", managerEmailSentAt: result.status === "SENT" ? new Date() : null, managerEmailRecipients: result.recipients },
    $push: { emailHistory: { sentBy: gate.session.username, recipients: result.recipients, sentAt: new Date(), status: result.status, issue: result.issue || "", routeType: "FORWARD" } },
  });
  return NextResponse.json({ success: result.status === "SENT", data: { emailStatus: result.status, emailIssue: result.issue || "", recipients: result.recipients }, message: result.status === "SENT" ? "Report forwarded by email." : result.message }, { status: result.status === "SENT" ? 200 : 502 });
}
