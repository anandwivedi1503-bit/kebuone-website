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
  summary: string;
  accomplishments?: string;
  blockers?: string;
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
          `Report: ${input.reportType}`,
          `Period: ${input.periodStart.toISOString().slice(0, 10)} to ${input.periodEnd.toISOString().slice(0, 10)}`,
          `Report ID: ${input.reportId}`,
          "",
          "Summary:", input.summary,
          input.accomplishments ? `\nAccomplishments:\n${input.accomplishments}` : "",
          input.blockers ? `\nBlockers:\n${input.blockers}` : "",
        ].filter(Boolean).join("\n").slice(0, 12000),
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
