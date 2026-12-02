import type { AdminSessionInfo } from "@/lib/adminAuth";

type StaffOpsIdentity = (Pick<AdminSessionInfo, "role" | "department" | "jobTitle" | "email" | "reportingManagerEmail"> & { username?: string }) | null | undefined;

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

/** HR and the super admin can review company-wide report history. Helpdesk is
 * deliberately scoped to its own reports and Sales reports. */
export function canViewAllStaffReports(session: StaffOpsIdentity) {
  return session?.role === "super" || isHrStaff(session);
}

/** HR owns company-wide attendance oversight; Helpdesk is scoped to Sales and
 * its own attendance records. */
export function canViewAllStaffAttendance(session: StaffOpsIdentity) {
  return session?.role === "super" || isHrStaff(session);
}

export type StaffReportRouting = {
  reportingManagerEmail?: string | null;
  reportCcEmails?: string[] | null;
  department?: string | null;
  jobTitle?: string | null;
};

export function isStaffReportRecipient(session: StaffOpsIdentity, routing: StaffReportRouting | null | undefined) {
  const email = String(session?.email || "").trim().toLowerCase();
  if (!email || !routing) return false;
  const manager = String(routing.reportingManagerEmail || "").trim().toLowerCase();
  const cc = (routing.reportCcEmails || []).map((item) => String(item).trim().toLowerCase());
  return email === manager || cc.includes(email);
}

export function canAccessStaffReport(
  session: StaffOpsIdentity,
  reportUsername: string,
  author: StaffReportRouting | null | undefined,
) {
  if (!session) return false;
  if (reportUsername === session.username) return true;
  if (session.role === "super" || isHrStaff(session)) return true;
  if (isHelpdeskStaff(session)) {
    return isSalesStaff({ role: "staff", username: reportUsername, department: author?.department || undefined, jobTitle: author?.jobTitle || undefined });
  }
  return isStaffReportRecipient(session, author);
}

export function canReviewStaffReport(
  session: StaffOpsIdentity,
  reportUsername: string,
  author: StaffReportRouting | null | undefined,
) {
  return Boolean(session && reportUsername !== session.username
    && canAccessStaffReport(session, reportUsername, author));
}
