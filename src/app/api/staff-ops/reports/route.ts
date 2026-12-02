import { NextResponse } from "next/server";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isSalesStaff, isStaffReportRecipient } from "@/lib/staffOpsAccess";
import AdminStaff from "@/models/AdminStaff";
import StaffReport from "@/models/StaffReport";
import { sendStaffReportEmail } from "@/lib/staffReportEmail";
import { buildStaffReportLeadsPdf } from "@/lib/staffReportLeadsPdf";
import { deleteStaffReportPdf, storeStaffReportPdf, storeStaffReportPdfBuffer } from "@/lib/staffReportAttachment";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  const url = new URL(req.url);
  const page = Math.max(1, Math.floor(Number(url.searchParams.get("page")) || 1));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(url.searchParams.get("limit")) || 25)));
  await connectDB();
  const query: Record<string, unknown> = {};
  let visibleUsernames: string[] = [];
  if (!canManageStaffOperations(gate.session)) {
    const reportRecipients = gate.session.email
      ? await AdminStaff.find({
          $or: [
            { reportingManagerEmail: gate.session.email.toLowerCase() },
            { reportCcEmails: gate.session.email.toLowerCase() },
          ],
        }).select("username").lean()
      : [];
    visibleUsernames = reportRecipients.map((member) => String(member.username));
    query.username = visibleUsernames.length ? { $in: [...visibleUsernames, gate.session.username] } : gate.session.username;
  }
  else if (canManageStaffOperations(gate.session) && url.searchParams.get("username")) query.username = String(url.searchParams.get("username")).slice(0, 40);
  const type = String(url.searchParams.get("type") || "").toUpperCase();
  if (["DAILY", "WEEKLY", "MONTHLY"].includes(type)) query.reportType = type;

  const rows = await StaffReport.find(query).sort({ submittedAt: -1 }).skip((page - 1) * limit).limit(limit + 1).lean();
  const hasMore = rows.length > limit;
  const reports = hasMore ? rows.slice(0, limit) : rows;
  const usernames = [...new Set(reports.map((report) => report.username))];
  const staff = usernames.length
    ? await AdminStaff.find({ username: { $in: usernames } }).select("username displayName department jobTitle reportingManagerEmail reportCcEmails").lean() as unknown as Array<{
        username: string; displayName?: string; department?: string; jobTitle?: string; reportingManagerEmail?: string; reportCcEmails?: string[];
      }>
    : [];
  const staffByUser = new Map(staff.map((member) => [member.username, member]));
  const data = reports.map((report) => {
    const author = staffByUser.get(report.username);
    const isRecipient = isStaffReportRecipient(gate.session, author);
    const salesReport = isSalesStaff({ role: "staff", department: report.department || author?.department, jobTitle: author?.jobTitle });
    const safeReport: Record<string, unknown> = { ...report };
    delete safeReport.attachmentPublicId;
    delete safeReport.leadsPdfPublicId;
    delete safeReport.managerEmailRecipients;
    delete safeReport.emailHistory;
    return {
      ...safeReport,
      department: report.department || author?.department || "",
      displayName: author?.displayName || report.username,
      hasAttachment: Boolean(report.attachmentPublicId),
      hasLeadsPdf: Boolean(report.leadsPdfPublicId) || salesReport,
      isSalesReport: salesReport,
      leadsPdfFileName: report.leadsPdfFileName || "",
      canForward: Boolean(report.username === gate.session!.username || isRecipient || canManageStaffOperations(gate.session)),
      canReview: Boolean(report.username !== gate.session!.username && (canManageStaffOperations(gate.session) || isRecipient)),
    };
  });
  return NextResponse.json({ success: true, data, pagination: { page, limit, hasMore } });
}

async function handleStaffReportPost(req: Request) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  const salesReport = isSalesStaff(gate.session);
  const contentType = req.headers.get("content-type") || "";
  let body: Record<string, unknown> = {};
  let reportFile: File | null = null;
  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) return NextResponse.json({ success: false, message: "Could not read the report form." }, { status: 400 });
    body = Object.fromEntries([...form.entries()].filter(([, value]) => typeof value === "string")) as Record<string, unknown>;
    const file = form.get("reportPdf");
    if (typeof file === "string" && file.trim()) return NextResponse.json({ success: false, message: "Report attachment must be a PDF file." }, { status: 400 });
    if (file !== null && typeof file !== "string" && file.size > 0) {
      if (salesReport) return NextResponse.json({ success: false, message: "Sales reports automatically include the gig-worker leads PDF; no upload is needed." }, { status: 400 });
      reportFile = file;
    }
  } else {
    const parsedBody = await req.json().catch(() => ({}));
    body = parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody)
      ? parsedBody as Record<string, unknown>
      : {};
  }
  const reportType = String(body.reportType || "").toUpperCase();
  const periodStart = new Date(String(body.periodStart || ""));
  const periodEnd = new Date(String(body.periodEnd || ""));
  const summary = String(body.summary || "").trim().slice(0, 5000);
  if (!["DAILY", "WEEKLY", "MONTHLY"].includes(reportType) || !Number.isFinite(periodStart.getTime()) || !Number.isFinite(periodEnd.getTime()) || periodEnd < periodStart || (!salesReport && !summary)) {
    return NextResponse.json({ success: false, message: salesReport ? "Choose a report type and valid date range." : "Choose a report type, valid date range, and enter a summary." }, { status: 400 });
  }
  const maxDays = reportType === "DAILY" ? 0 : reportType === "WEEKLY" ? 6 : 30;
  if (periodEnd.getTime() - periodStart.getTime() > maxDays * 24 * 60 * 60 * 1000) {
    return NextResponse.json({ success: false, message: "The date range does not match the selected report period." }, { status: 400 });
  }

  await connectDB();
  const exists = await StaffReport.exists({ username: gate.session.username, reportType, periodStart, periodEnd });
  if (exists) return NextResponse.json({ success: false, message: "A report for this period has already been submitted." }, { status: 409 });
  const employee = await AdminStaff.findOne({ username: gate.session.username }).select("email department reportingManagerEmail reportCcEmails displayName").lean() as {
    displayName?: string; department?: string; reportingManagerEmail?: string; reportCcEmails?: string[];
  } | null;
  const employeeName = employee?.displayName || gate.session.displayName || gate.session.username;
  const salesLeadReport = salesReport
    ? await buildStaffReportLeadsPdf({ username: gate.session.username, employeeName, periodStart, periodEnd })
    : null;
  let storedLeadsPdf: Awaited<ReturnType<typeof storeStaffReportPdfBuffer>> | null = null;
  if (salesLeadReport) {
    try {
      storedLeadsPdf = await storeStaffReportPdfBuffer({
        buffer: Buffer.from(salesLeadReport.leadsPdf.contentBase64, "base64"),
        fileName: salesLeadReport.leadsPdf.filename,
        username: gate.session.username,
      });
    } catch (error) {
      console.error("STAFF SALES LEADS PDF SAVE FAILED:", error);
      // Keep the report usable even if object storage is unavailable. The report PDF
      // endpoint can regenerate it from this report's saved owner and date range.
      storedLeadsPdf = null;
    }
  }
  let uploadedPdf: Awaited<ReturnType<typeof storeStaffReportPdf>> | null = null;
  if (reportFile) {
    try {
      uploadedPdf = await storeStaffReportPdf(reportFile, gate.session.username);
    } catch (error) {
      console.error("STAFF REPORT PDF UPLOAD FAILED:", error);
      if (storedLeadsPdf) await deleteStaffReportPdf(storedLeadsPdf.publicId);
      return NextResponse.json({ success: false, message: error instanceof Error ? error.message : "Could not upload the report PDF." }, { status: 400 });
    }
  }
  let report;
  try {
    report = await StaffReport.create({
      username: gate.session.username,
      department: employee?.department || gate.session.department || "",
      reportType,
      periodStart,
      periodEnd,
      summary,
      accomplishments: String(body.accomplishments || "").trim().slice(0, 3000),
      blockers: String(body.blockers || "").trim().slice(0, 2000),
      gigWorkerLeadCount: salesLeadReport?.count ?? 0,
      attachmentPublicId: uploadedPdf?.publicId || "",
      attachmentFileName: uploadedPdf?.fileName || "",
      attachmentSizeBytes: uploadedPdf?.sizeBytes || 0,
      leadsPdfPublicId: storedLeadsPdf?.publicId || "",
      leadsPdfFileName: storedLeadsPdf?.fileName || "",
      leadsPdfSizeBytes: storedLeadsPdf?.sizeBytes || 0,
    });
  } catch (error) {
    if (uploadedPdf) await deleteStaffReportPdf(uploadedPdf.publicId);
    if (storedLeadsPdf) await deleteStaffReportPdf(storedLeadsPdf.publicId);
    if ((error as { code?: number })?.code === 11000) {
      return NextResponse.json({ success: false, message: "A report for this period has already been submitted." }, { status: 409 });
    }
    throw error;
  }
  const emailResult = await sendStaffReportEmail({
    reportId: String(report._id), employeeName,
    username: gate.session.username, managerEmail: employee?.reportingManagerEmail || "", ccEmails: employee?.reportCcEmails || [],
    reportType, periodStart, periodEnd, department: employee?.department || gate.session.department || "", summary,
    accomplishments: String(body.accomplishments || "").trim().slice(0, 3000), blockers: String(body.blockers || "").trim().slice(0, 2000),
    ...(uploadedPdf ? { reportPdf: { filename: uploadedPdf.fileName, contentBase64: uploadedPdf.contentBase64 } } : {}),
    ...(salesLeadReport ? { gigWorkerLeadCount: salesLeadReport.count, leadsPdf: salesLeadReport.leadsPdf } : {}),
  });
  try {
    await StaffReport.updateOne({ _id: report._id }, {
      $set: {
        managerEmailStatus: emailResult.status,
        managerEmailIssue: emailResult.issue || "",
        managerEmailSentAt: emailResult.status === "SENT" ? new Date() : null,
        managerEmailRecipients: emailResult.recipients,
      },
      $push: { emailHistory: { sentBy: gate.session.username, recipients: emailResult.recipients, sentAt: new Date(), status: emailResult.status, issue: emailResult.issue || "", routeType: "SUBMISSION" } },
    });
  } catch (error) {
    // The report itself is already saved. Do not tell the employee it failed
    // just because email delivery metadata could not be written.
    console.error("STAFF REPORT EMAIL STATUS SAVE FAILED:", error);
  }
  return NextResponse.json({ success: true, data: { id: report._id, emailStatus: emailResult.status, emailIssue: emailResult.issue || "", emailMessage: emailResult.message, gigWorkerLeadCount: salesLeadReport?.count ?? null, hasLeadsPdf: Boolean(salesLeadReport) } }, { status: 201 });
}

export async function POST(req: Request) {
  try {
    return await handleStaffReportPost(req);
  } catch (error) {
    console.error("STAFF REPORT SUBMISSION FAILED:", error);
    return NextResponse.json({
      success: false,
      message: "The report could not be saved because the server encountered an error. Refresh Reports before retrying; if this continues, contact Helpdesk.",
    }, { status: 500 });
  }
}
