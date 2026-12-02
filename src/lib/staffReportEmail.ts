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

export type StaffReportEmailIssue =
  | "MISSING_MANAGER_EMAIL"
  | "INVALID_MANAGER_EMAIL"
  | "MISSING_API_KEY"
  | "MISSING_FROM_EMAIL"
  | "INVALID_FROM_EMAIL"
  | "PROVIDER_REJECTED"
  | "PROVIDER_UNAVAILABLE";

function normalizedFromEmail(value: unknown) {
  const from = String(value || "").trim();
  if (!from || /[\r\n]/.test(from)) return "";
  const named = from.match(/^([^<>]{1,100})\s*<([^<>]+)>$/);
  const email = normalizedStaffEmail(named ? named[2] : from);
  if (!email) return "";
  return named ? `${named[1].trim().replace(/\s+/g, " ")} <${email}>` : email;
}

export function getStaffReportEmailConfiguration() {
  const apiKeyConfigured = Boolean(env("STAFF_REPORTS_RESEND_API_KEY") || env("RESEND_API_KEY"));
  const fromEmail = env("STAFF_REPORTS_FROM_EMAIL") || env("NOTIFY_FROM_EMAIL");
  const fromEmailConfigured = Boolean(normalizedFromEmail(fromEmail));
  const missingSettings = [
    ...(!apiKeyConfigured ? ["STAFF_REPORTS_RESEND_API_KEY"] : []),
    ...(!fromEmail ? ["STAFF_REPORTS_FROM_EMAIL"] : []),
    ...(fromEmail && !fromEmailConfigured ? ["STAFF_REPORTS_FROM_EMAIL must be a valid mailbox address"] : []),
  ];
  return {
    provider: "Resend" as const,
    apiKeyConfigured,
    fromEmailConfigured,
    ready: apiKeyConfigured && fromEmailConfigured,
    missingSettings,
  };
}

function issueMessage(issue: StaffReportEmailIssue) {
  switch (issue) {
    case "MISSING_MANAGER_EMAIL": return "Set this employee’s reporting manager email in Team Access or Sales team settings.";
    case "INVALID_MANAGER_EMAIL": return "The reporting manager email is invalid. Correct it in Team Access or Sales team settings.";
    case "MISSING_API_KEY": return "Staff report email is not configured. Add the STAFF_REPORTS_RESEND_API_KEY GitHub Actions secret, then deploy.";
    case "MISSING_FROM_EMAIL": return "Staff report email is not configured. Add STAFF_REPORTS_FROM_EMAIL with a verified Resend sender address, then deploy.";
    case "INVALID_FROM_EMAIL": return "STAFF_REPORTS_FROM_EMAIL must be a single valid mailbox address from a verified Resend domain.";
    case "PROVIDER_REJECTED": return "Resend rejected the email. Helpdesk should check the server email log and verify the API key and sender domain.";
    case "PROVIDER_UNAVAILABLE": return "The report was saved, but Resend could not be reached. Retry forwarding after the connection recovers.";
    default: return "The report email could not be configured.";
  }
}

export async function sendStaffReportEmail(input: StaffReportEmailInput) {
  const rawManagerEmail = String(input.managerEmail || "").trim();
  const managerEmail = normalizedStaffEmail(rawManagerEmail);
  const resend = env("STAFF_REPORTS_RESEND_API_KEY") || env("RESEND_API_KEY");
  const rawFromEmail = env("STAFF_REPORTS_FROM_EMAIL") || env("NOTIFY_FROM_EMAIL");
  const fromEmail = normalizedFromEmail(rawFromEmail);
  const recipients = [...new Set([managerEmail, ...normalizedStaffCc(input.ccEmails)].filter(Boolean))];
  const notConfigured = (issue: StaffReportEmailIssue) => ({
    status: "NOT_CONFIGURED" as const,
    recipients,
    issue,
    message: issueMessage(issue),
  });
  if (!rawManagerEmail) return notConfigured("MISSING_MANAGER_EMAIL");
  if (!managerEmail) return notConfigured("INVALID_MANAGER_EMAIL");
  if (!resend) return notConfigured("MISSING_API_KEY");
  if (!rawFromEmail) return notConfigured("MISSING_FROM_EMAIL");
  if (!fromEmail) return notConfigured("INVALID_FROM_EMAIL");
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resend}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        from: fromEmail,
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
      return { status: "FAILED" as const, recipients, issue: "PROVIDER_REJECTED" as const, message: issueMessage("PROVIDER_REJECTED") };
    }
    return { status: "SENT" as const, recipients, issue: null, message: "Resend accepted the report email." };
  } catch (error) {
    console.error("STAFF REPORT EMAIL FAILED:", error);
    return { status: "FAILED" as const, recipients, issue: "PROVIDER_UNAVAILABLE" as const, message: issueMessage("PROVIDER_UNAVAILABLE") };
  }
}
