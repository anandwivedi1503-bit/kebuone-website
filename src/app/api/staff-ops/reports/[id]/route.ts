import { NextResponse } from "next/server";
import mongoose from "mongoose";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isSalesStaff } from "@/lib/staffOpsAccess";
import StaffReport from "@/models/StaffReport";
import AdminStaff from "@/models/AdminStaff";
import { sendStaffReportEmail } from "@/lib/staffReportEmail";
import { buildStaffReportLeadsPdf } from "@/lib/staffReportLeadsPdf";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ success: false, message: "Report not found." }, { status: 404 });
  const parsedBody = await req.json().catch(() => ({}));
  const body = parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody)
    ? parsedBody as Record<string, unknown>
    : {};
  await connectDB();
  const isReviewAction = typeof body.reviewStatus === "string";
  const canReview = canManageStaffOperations(gate.session);
  if (isReviewAction && !canReview) {
    return NextResponse.json({ success: false, message: "Only the admin or Helpdesk team can review employee reports." }, { status: 403 });
  }
  if (!isReviewAction) {
    const summary = String(body.summary || "").trim().slice(0, 5000);
    if (!summary) {
      return NextResponse.json({ success: false, message: "Enter an updated work summary." }, { status: 400 });
    }
    const report = await StaffReport.findOneAndUpdate(
      { _id: id, username: gate.session.username, reviewStatus: "CHANGES_REQUESTED" },
      {
        $set: {
          summary,
          accomplishments: String(body.accomplishments || "").trim().slice(0, 3000),
          blockers: String(body.blockers || "").trim().slice(0, 2000),
          reviewStatus: "SUBMITTED",
          reviewedBy: "",
          reviewedAt: null,
          reviewNote: "",
          submittedAt: new Date(),
        },
      },
      { new: true, runValidators: true }
    ).lean() as { _id: unknown; reportType: string; periodStart: Date; periodEnd: Date } | null;
    if (!report) return NextResponse.json({ success: false, message: "Only a report returned for changes can be edited." }, { status: 409 });
    const employee = await AdminStaff.findOne({ username: gate.session.username }).select("displayName reportingManagerEmail reportCcEmails").lean() as {
      displayName?: string; reportingManagerEmail?: string; reportCcEmails?: string[];
    } | null;
    const employeeName = employee?.displayName || gate.session.displayName || gate.session.username;
    const salesLeadReport = isSalesStaff(gate.session)
      ? await buildStaffReportLeadsPdf({ username: gate.session.username, employeeName, periodStart: report.periodStart, periodEnd: report.periodEnd })
      : null;
    if (salesLeadReport) await StaffReport.updateOne({ _id: report._id }, { $set: { gigWorkerLeadCount: salesLeadReport.count } });
    const emailResult = await sendStaffReportEmail({
      reportId: String(report._id), employeeName,
      username: gate.session.username, managerEmail: employee?.reportingManagerEmail || "", ccEmails: employee?.reportCcEmails || [],
      reportType: report.reportType, periodStart: report.periodStart, periodEnd: report.periodEnd, summary,
      accomplishments: String(body.accomplishments || "").trim().slice(0, 3000), blockers: String(body.blockers || "").trim().slice(0, 2000),
      ...(salesLeadReport ? { gigWorkerLeadCount: salesLeadReport.count, leadsPdf: salesLeadReport.leadsPdf } : {}),
    });
    await StaffReport.updateOne({ _id: report._id }, {
      $set: { managerEmailStatus: emailResult.status, managerEmailSentAt: emailResult.status === "SENT" ? new Date() : null, managerEmailRecipients: emailResult.recipients },
      $push: { emailHistory: { sentBy: gate.session.username, recipients: emailResult.recipients, sentAt: new Date(), status: emailResult.status, routeType: "SUBMISSION" } },
    });
    return NextResponse.json({ success: true, data: { id: report._id, emailStatus: emailResult.status, gigWorkerLeadCount: salesLeadReport?.count ?? null } });
  }
  const reviewStatus = String(body.reviewStatus || "").toUpperCase();
  if (!["REVIEWED", "CHANGES_REQUESTED"].includes(reviewStatus)) {
    return NextResponse.json({ success: false, message: "Choose reviewed or changes requested." }, { status: 400 });
  }
  const reviewNote = String(body.reviewNote || "").trim().slice(0, 1000);
  if (reviewStatus === "CHANGES_REQUESTED" && !reviewNote) {
    return NextResponse.json({ success: false, message: "Add a note explaining the requested changes." }, { status: 400 });
  }
  const report = await StaffReport.findOneAndUpdate(
    { _id: id, username: { $ne: gate.session.username } },
    { $set: { reviewStatus, reviewedBy: gate.session.username, reviewedAt: new Date(), reviewNote } },
    { new: true }
  ).lean();
  if (!report) return NextResponse.json({ success: false, message: "Report not found." }, { status: 404 });
  return NextResponse.json({ success: true, data: report });
}
