import { NextResponse } from "next/server";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isSalesStaff } from "@/lib/staffOpsAccess";
import AdminStaff from "@/models/AdminStaff";
import StaffReport from "@/models/StaffReport";
import { sendStaffReportEmail } from "@/lib/staffReportEmail";
import { buildStaffReportLeadsPdf } from "@/lib/staffReportLeadsPdf";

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
    const directReports = gate.session.email
      ? await AdminStaff.find({ reportingManagerEmail: gate.session.email.toLowerCase(), isActive: true }).select("username").lean()
      : [];
    visibleUsernames = directReports.map((member) => String(member.username));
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
    ? await AdminStaff.find({ username: { $in: usernames } }).select("username displayName reportingManagerEmail").lean()
    : [];
  const displayNameByUser = new Map(staff.map((member) => [member.username, member.displayName]));
  const directReportSet = new Set(visibleUsernames);
  const data = reports.map((report) => ({
    ...report,
    displayName: displayNameByUser.get(report.username) || report.username,
    canForward: Boolean(
      report.username === gate.session!.username ||
      directReportSet.has(report.username) ||
      canManageStaffOperations(gate.session)
    ),
  }));
  return NextResponse.json({ success: true, data, pagination: { page, limit, hasMore } });
}

export async function POST(req: Request) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  const parsedBody = await req.json().catch(() => ({}));
  const body = parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody)
    ? parsedBody as Record<string, unknown>
    : {};
  const reportType = String(body.reportType || "").toUpperCase();
  const periodStart = new Date(String(body.periodStart || ""));
  const periodEnd = new Date(String(body.periodEnd || ""));
  const summary = String(body.summary || "").trim().slice(0, 5000);
  if (!["DAILY", "WEEKLY", "MONTHLY"].includes(reportType) || !Number.isFinite(periodStart.getTime()) || !Number.isFinite(periodEnd.getTime()) || periodEnd < periodStart || !summary) {
    return NextResponse.json({ success: false, message: "Choose a report type, valid date range, and enter a summary." }, { status: 400 });
  }
  const maxDays = reportType === "DAILY" ? 2 : reportType === "WEEKLY" ? 8 : 32;
  if (periodEnd.getTime() - periodStart.getTime() > maxDays * 24 * 60 * 60 * 1000) {
    return NextResponse.json({ success: false, message: "The date range does not match the selected report period." }, { status: 400 });
  }

  await connectDB();
  const exists = await StaffReport.exists({ username: gate.session.username, reportType, periodStart, periodEnd });
  if (exists) return NextResponse.json({ success: false, message: "A report for this period has already been submitted." }, { status: 409 });
  const employee = await AdminStaff.findOne({ username: gate.session.username }).select("email reportingManagerEmail reportCcEmails displayName").lean() as {
    displayName?: string; reportingManagerEmail?: string; reportCcEmails?: string[];
  } | null;
  const employeeName = employee?.displayName || gate.session.displayName || gate.session.username;
  const salesLeadReport = isSalesStaff(gate.session)
    ? await buildStaffReportLeadsPdf({ username: gate.session.username, employeeName, periodStart, periodEnd })
    : null;
  let report;
  try {
    report = await StaffReport.create({
      username: gate.session.username,
      reportType,
      periodStart,
      periodEnd,
      summary,
      accomplishments: String(body.accomplishments || "").trim().slice(0, 3000),
      blockers: String(body.blockers || "").trim().slice(0, 2000),
      gigWorkerLeadCount: salesLeadReport?.count ?? 0,
    });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      return NextResponse.json({ success: false, message: "A report for this period has already been submitted." }, { status: 409 });
    }
    throw error;
  }
  const emailResult = await sendStaffReportEmail({
    reportId: String(report._id), employeeName,
    username: gate.session.username, managerEmail: employee?.reportingManagerEmail || "", ccEmails: employee?.reportCcEmails || [],
    reportType, periodStart, periodEnd, summary,
    accomplishments: String(body.accomplishments || "").trim().slice(0, 3000), blockers: String(body.blockers || "").trim().slice(0, 2000),
    ...(salesLeadReport ? { gigWorkerLeadCount: salesLeadReport.count, leadsPdf: salesLeadReport.leadsPdf } : {}),
  });
  await StaffReport.updateOne({ _id: report._id }, { $set: { managerEmailStatus: emailResult.status, managerEmailSentAt: emailResult.status === "SENT" ? new Date() : null, managerEmailRecipients: emailResult.recipients }, $push: { emailHistory: { sentBy: gate.session.username, recipients: emailResult.recipients, sentAt: new Date(), status: emailResult.status, routeType: "SUBMISSION" } } });
  return NextResponse.json({ success: true, data: { id: report._id, emailStatus: emailResult.status, gigWorkerLeadCount: salesLeadReport?.count ?? null } }, { status: 201 });
}
