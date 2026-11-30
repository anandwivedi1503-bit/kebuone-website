import type { AdminSessionInfo } from "@/lib/adminAuth";

type StaffOpsIdentity = Pick<AdminSessionInfo, "role" | "department" | "jobTitle" | "email" | "reportingManagerEmail"> | null | undefined;

function normalizedStaffLabels(session: StaffOpsIdentity) {
  return `${session?.department || ""}`.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function isSalesStaff(session: StaffOpsIdentity) {
  return session?.role === "staff" && /(^|\s)sales(\s|$)/.test(normalizedStaffLabels(session));
}

export function canManageStaffOperations(session: StaffOpsIdentity) {
  if (session?.role === "super") return true;
  return /(^|\s)help\s*desk(\s|$)/.test(normalizedStaffLabels(session));
}

export function isDirectReportManager(session: StaffOpsIdentity) {
  return Boolean(String(session?.email || "").trim());
}
