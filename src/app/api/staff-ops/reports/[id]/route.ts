import { NextResponse } from "next/server";
import mongoose from "mongoose";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isSalesStaff, isStaffReportRecipient } from "@/lib/staffOpsAccess";
import StaffReport from "@/models/StaffReport";
import AdminStaff from "@/models/AdminStaff";
import { sendStaffReportEmail } from "@/lib/staffReportEmail";
import { buildStaffReportLeadsPdf } from "@/lib/staffReportLeadsPdf";
import { deleteStaffReportPdf, readStaffReportPdf, storeStaffReportPdf, storeStaffReportPdfBuffer } from "@/lib/staffReportAttachment";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  const salesReport = isSalesStaff(gate.session);
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ success: false, message: "Report not found." }, { status: 404 });
  const contentType = req.headers.get("content-type") || "";
  let body: Record<string, unknown> = {};
  let reportFile: File | null = null;
  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) return NextResponse.json({ success: false, message: "Could not read the report form." }, { status: 400 });
    body = Object.fromEntries([...form.entries()].filter(([, value]) => typeof value === "string")) as Record<string, unknown>;
    const file = form.get("reportPdf");
    if (file && !(file instanceof File)) return NextResponse.json({ success: false, message: "Report attachment must be a PDF file." }, { status: 400 });
    if (file instanceof File && file.size > 0) {
      if (salesReport) return NextResponse.json({ success: false, message: "Sales reports automatically include the gig-worker leads PDF; no upload is needed." }, { status: 400 });
      reportFile = file;
    }
  } else {
    const parsedBody = await req.json().catch(() => ({}));
    body = parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody)
      ? parsedBody as Record<string, unknown>
      : {};
  }
  await connectDB();
  const isReviewAction = typeof body.reviewStatus === "string";
  const currentReport = await StaffReport.findById(id).lean() as { username: string } | null;
  if (!currentReport) return NextResponse.json({ success: false, message: "Report not found." }, { status: 404 });
  const author = await AdminStaff.findOne({ username: currentReport.username }).select("displayName department reportingManagerEmail reportCcEmails").lean() as {
    displayName?: string; department?: string; reportingManagerEmail?: string; reportCcEmails?: string[];
  } | null;
  const isRecipient = isStaffReportRecipient(gate.session, author);
  if (isReviewAction && (currentReport.username === gate.session.username || (!canManageStaffOperations(gate.session) && !isRecipient))) {
    return NextResponse.json({ success: false, message: "Only Helpdesk, HR, or a reporting manager/CC recipient can review this report." }, { status: 403 });
  }
  if (!isReviewAction) {
    const summary = String(body.summary || "").trim().slice(0, 5000);
    if (!salesReport && !summary) {
      return NextResponse.json({ success: false, message: "Enter an updated work summary." }, { status: 400 });
    }
    const editableReport = await StaffReport.findOne({ _id: id, username: gate.session.username, reviewStatus: "CHANGES_REQUESTED" }).lean() as {
      _id: mongoose.Types.ObjectId; reportType: string; periodStart: Date; periodEnd: Date;
      attachmentPublicId?: string; attachmentFileName?: string; attachmentSizeBytes?: number;
      leadsPdfPublicId?: string;
    } | null;
    if (!editableReport) return NextResponse.json({ success: false, message: "Only a report returned for changes can be edited." }, { status: 409 });
    let uploadedPdf: Awaited<ReturnType<typeof storeStaffReportPdf>> | null = null;
    if (reportFile) {
      try {
        uploadedPdf = await storeStaffReportPdf(reportFile, gate.session.username);
      } catch (error) {
        console.error("STAFF REPORT PDF UPLOAD FAILED:", error);
        return NextResponse.json({ success: false, message: error instanceof Error ? error.message : "Could not upload the report PDF." }, { status: 400 });
      }
    }
    let report: { _id: unknown; reportType: string; periodStart: Date; periodEnd: Date } | null;
    try {
      report = await StaffReport.findOneAndUpdate(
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
            ...(uploadedPdf ? {
              attachmentPublicId: uploadedPdf.publicId,
              attachmentFileName: uploadedPdf.fileName,
              attachmentSizeBytes: uploadedPdf.sizeBytes,
            } : {}),
          },
        },
        { new: true, runValidators: true }
      ).lean() as { _id: unknown; reportType: string; periodStart: Date; periodEnd: Date } | null;
    } catch (error) {
      if (uploadedPdf) await deleteStaffReportPdf(uploadedPdf.publicId);
      throw error;
    }
    if (!report) {
      if (uploadedPdf) await deleteStaffReportPdf(uploadedPdf.publicId);
      return NextResponse.json({ success: false, message: "Only a report returned for changes can be edited." }, { status: 409 });
    }
    const employee = await AdminStaff.findOne({ username: gate.session.username }).select("displayName department reportingManagerEmail reportCcEmails").lean() as {
      displayName?: string; department?: string; reportingManagerEmail?: string; reportCcEmails?: string[];
    } | null;
    const employeeName = employee?.displayName || gate.session.displayName || gate.session.username;
    const salesLeadReport = isSalesStaff(gate.session)
      ? await buildStaffReportLeadsPdf({ username: gate.session.username, employeeName, periodStart: report.periodStart, periodEnd: report.periodEnd })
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
        storedLeadsPdf = null;
      }
    }
    if (salesLeadReport) await StaffReport.updateOne({ _id: report._id }, { $set: {
      gigWorkerLeadCount: salesLeadReport.count,
      leadsPdfPublicId: storedLeadsPdf?.publicId || "",
      leadsPdfFileName: storedLeadsPdf?.fileName || "",
      leadsPdfSizeBytes: storedLeadsPdf?.sizeBytes || 0,
    } });
    let reportPdf: { filename: string; contentBase64: string } | undefined;
    try {
      if (uploadedPdf) reportPdf = { filename: uploadedPdf.fileName, contentBase64: uploadedPdf.contentBase64 };
      else if (editableReport.attachmentPublicId) reportPdf = {
        filename: editableReport.attachmentFileName || "employee-report.pdf",
        contentBase64: (await readStaffReportPdf(editableReport.attachmentPublicId)).toString("base64"),
      };
    } catch (error) {
      console.error("STAFF REPORT PDF READ FAILED:", error);
    }
    const emailResult = reportPdf || !editableReport.attachmentPublicId
      ? await sendStaffReportEmail({
          reportId: String(report._id), employeeName,
          username: gate.session.username, managerEmail: employee?.reportingManagerEmail || "", ccEmails: employee?.reportCcEmails || [],
          reportType: report.reportType, periodStart: report.periodStart, periodEnd: report.periodEnd,
          department: employee?.department || gate.session.department || "", summary,
          accomplishments: String(body.accomplishments || "").trim().slice(0, 3000), blockers: String(body.blockers || "").trim().slice(0, 2000),
          ...(reportPdf ? { reportPdf } : {}),
          ...(salesLeadReport ? { gigWorkerLeadCount: salesLeadReport.count, leadsPdf: salesLeadReport.leadsPdf } : {}),
        })
      : {
          status: "FAILED" as const,
          recipients: [] as string[],
          issue: "ATTACHMENT_READ_FAILED" as const,
          message: "The report was saved, but its PDF could not be read for email. Re-upload the PDF and resubmit.",
        };
    await StaffReport.updateOne({ _id: report._id }, {
      $set: { managerEmailStatus: emailResult.status, managerEmailIssue: emailResult.issue || "", managerEmailSentAt: emailResult.status === "SENT" ? new Date() : null, managerEmailRecipients: emailResult.recipients },
      $push: { emailHistory: { sentBy: gate.session.username, recipients: emailResult.recipients, sentAt: new Date(), status: emailResult.status, issue: emailResult.issue || "", routeType: "SUBMISSION" } },
    });
    if (uploadedPdf && editableReport.attachmentPublicId && uploadedPdf.publicId !== editableReport.attachmentPublicId) {
      await deleteStaffReportPdf(editableReport.attachmentPublicId);
    }
    if (editableReport.leadsPdfPublicId && storedLeadsPdf?.publicId !== editableReport.leadsPdfPublicId) {
      await deleteStaffReportPdf(editableReport.leadsPdfPublicId);
    }
    return NextResponse.json({ success: true, data: { id: report._id, emailStatus: emailResult.status, emailIssue: emailResult.issue || "", emailMessage: emailResult.message, gigWorkerLeadCount: salesLeadReport?.count ?? null, hasLeadsPdf: Boolean(salesLeadReport) } });
  }
  const reviewStatus = String(body.reviewStatus || "").toUpperCase();
  if (!["REVIEWED", "CHANGES_REQUESTED"].includes(reviewStatus)) {
    return NextResponse.json({ success: false, message: "Choose reviewed or changes requested." }, { status: 400 });
  }
  const reviewNote = String(body.reviewNote || "").trim().slice(0, 1000);
  if (reviewStatus === "CHANGES_REQUESTED" && !reviewNote) {
    return NextResponse.json({ success: false, message: "Add a note explaining the requested changes." }, { status: 400 });
  }
  if (!canManageStaffOperations(gate.session) && !isRecipient) {
    return NextResponse.json({ success: false, message: "You cannot review this report." }, { status: 403 });
  }
  const report = await StaffReport.findOneAndUpdate(
    { _id: id, username: { $ne: gate.session.username } },
    { $set: { reviewStatus, reviewedBy: gate.session.username, reviewedAt: new Date(), reviewNote } },
    { new: true }
  ).lean();
  if (!report) return NextResponse.json({ success: false, message: "Report not found." }, { status: 404 });
  return NextResponse.json({ success: true, data: report });
}
