import type { Types } from "mongoose";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function env(name: string) {
  return String(process.env[name] || "").trim();
}

export function normalizedStaffEmail(value: unknown) {
  const email = String(value || "").trim().toLowerCase();
  return EMAIL_RE.test(email) ? email : "";
}

export function normalizedStaffCc(value: unknown) {
  const entries = Array.isArray(value) ? value : String(value || "").split(/[;,\n]/);
  return [...new Set(entries.map(normalizedStaffEmail).filter(Boolean))].slice(0, 5);
}

export type StaffReportEmailInput = {
  reportId: string | Types.ObjectId;
  employeeName: string;
  username: string;
  managerEmail: string;
  ccEmails: string[];
  reportType: string;
  periodStart: Date;
  periodEnd: Date;
  department?: string;
  summary: string;
  accomplishments?: string;
  blockers?: string;
  gigWorkerLeadCount?: number;
  leadsPdf?: { filename: string; contentBase64: string };
  reportPdf?: { filename: string; contentBase64: string };
  forwardedBy?: string;
};

export async function sendStaffReportEmail(input: StaffReportEmailInput) {
  const managerEmail = normalizedStaffEmail(input.managerEmail);
  const resend = env("RESEND_API_KEY");
  const recipients = [...new Set([managerEmail, ...normalizedStaffCc(input.ccEmails)].filter(Boolean))];
  if (!managerEmail || !resend) return { status: "NOT_CONFIGURED" as const, recipients };
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resend}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env("NOTIFY_FROM_EMAIL") || "EVUDDY <noreply@evuddy.com>",
        to: [managerEmail],
        cc: recipients.filter((email) => email !== managerEmail),
        subject: `EVUDDY ${input.reportType.toLowerCase()} report · ${input.employeeName}`.slice(0, 150),
        text: [
          `Employee: ${input.employeeName} (${input.username})`,
          input.department ? `Department: ${input.department}` : "",
          input.forwardedBy ? `Forwarded by: ${input.forwardedBy}` : "",
          `Report: ${input.reportType}`,
          `Period: ${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(input.periodStart)} to ${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(input.periodEnd)} (IST)`,
          `Report ID: ${input.reportId}`,
          input.gigWorkerLeadCount == null ? "" : `Gig-worker records attached: ${input.gigWorkerLeadCount}`,
          "",
          "Summary:", input.summary,
          input.accomplishments ? `\nAccomplishments:\n${input.accomplishments}` : "",
          input.blockers ? `\nBlockers:\n${input.blockers}` : "",
        ].filter(Boolean).join("\n").slice(0, 12000),
        ...((input.reportPdf || input.leadsPdf) ? {
          attachments: [
            ...(input.reportPdf ? [{ filename: input.reportPdf.filename, content: input.reportPdf.contentBase64, content_type: "application/pdf" }] : []),
            ...(input.leadsPdf ? [{ filename: input.leadsPdf.filename, content: input.leadsPdf.contentBase64, content_type: "application/pdf" }] : []),
          ],
        } : {}),
      }),
    });
    if (!response.ok) {
      console.error("STAFF REPORT EMAIL FAILED:", response.status, (await response.text()).slice(0, 300));
      return { status: "FAILED" as const, recipients };
    }
    return { status: "SENT" as const, recipients };
  } catch (error) {
    console.error("STAFF REPORT EMAIL FAILED:", error);
    return { status: "FAILED" as const, recipients };
  }
}
