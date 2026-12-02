import type { AdminSessionInfo } from "@/lib/adminAuth";

type StaffOpsIdentity = Pick<AdminSessionInfo, "role" | "department" | "jobTitle" | "email" | "reportingManagerEmail"> | null | undefined;

function normalizedStaffLabels(session: StaffOpsIdentity) {
  return `${session?.department || ""} ${session?.jobTitle || ""}`.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function hasLabel(labels: string, expression: RegExp) {
  return expression.test(labels);
}

export function isSalesStaff(session: StaffOpsIdentity) {
  return session?.role === "staff" && hasLabel(normalizedStaffLabels(session), /(^|\s)sales(\s|$)/);
}

export function isHelpdeskStaff(session: StaffOpsIdentity) {
  return session?.role === "staff" && hasLabel(normalizedStaffLabels(session), /(^|\s)(help\s*desk|front\s*desk|frontdesk)(\s|$)/);
}

export function isHrStaff(session: StaffOpsIdentity) {
  return session?.role === "staff" && hasLabel(normalizedStaffLabels(session), /(^|\s)(hr|human\s+resources?|people\s+operations)(\s|$)/);
}

export function canManageStaffOperations(session: StaffOpsIdentity) {
  if (session?.role === "super") return true;
  return isHelpdeskStaff(session);
}

export function canManageStaffAttendance(session: StaffOpsIdentity) {
  return canManageStaffOperations(session) || isHrStaff(session);
}

export type StaffReportRouting = {
  reportingManagerEmail?: string | null;
  reportCcEmails?: string[] | null;
};

export function isStaffReportRecipient(session: StaffOpsIdentity, routing: StaffReportRouting | null | undefined) {
  const email = String(session?.email || "").trim().toLowerCase();
  if (!email || !routing) return false;
  const manager = String(routing.reportingManagerEmail || "").trim().toLowerCase();
  const cc = (routing.reportCcEmails || []).map((item) => String(item).trim().toLowerCase());
  return email === manager || cc.includes(email);
}
