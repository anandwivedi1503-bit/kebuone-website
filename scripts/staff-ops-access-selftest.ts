import assert from "node:assert/strict";

import {
  canAccessStaffReport,
  canManageStaffAttendance,
  canManageStaffOperations,
  canReviewStaffReport,
  canViewAllStaffAttendance,
  canViewAllStaffReports,
  isHelpdeskStaff,
} from "../src/lib/staffOpsAccess";

const helpdesk = {
  role: "staff" as const,
  username: "saima",
  email: "saima@evuddy.com",
  department: "Frontdesk",
};
const salesAuthor = { department: "Sales", reportingManagerEmail: helpdesk.email };
const itAuthor = { department: "IT", reportingManagerEmail: "gm@evuddy.com" };
const hr = { role: "staff" as const, username: "hr", email: "hr@evuddy.com", department: "HR" };
const manager = { role: "staff" as const, username: "gm", email: "gm@evuddy.com", department: "Management" };
const superAdmin = { role: "super" as const, username: "root" };

assert.equal(isHelpdeskStaff(helpdesk), true);
assert.equal(canManageStaffOperations(helpdesk), true);
assert.equal(canManageStaffAttendance(helpdesk), true);
assert.equal(canViewAllStaffReports(helpdesk), false);
assert.equal(canViewAllStaffAttendance(helpdesk), false);
assert.equal(canAccessStaffReport(helpdesk, "saima", itAuthor), true);
assert.equal(canAccessStaffReport(helpdesk, "sales.one", salesAuthor), true);
assert.equal(canAccessStaffReport(helpdesk, "it.employee", itAuthor), false);
assert.equal(canReviewStaffReport(helpdesk, "sales.one", salesAuthor), true);
assert.equal(canReviewStaffReport(helpdesk, "saima", salesAuthor), false);

assert.equal(canViewAllStaffReports(hr), true);
assert.equal(canViewAllStaffAttendance(hr), true);
assert.equal(canAccessStaffReport(hr, "it.employee", itAuthor), true);
assert.equal(canReviewStaffReport(hr, "it.employee", itAuthor), true);

assert.equal(canAccessStaffReport(manager, "it.employee", itAuthor), true);
assert.equal(canAccessStaffReport(manager, "sales.one", salesAuthor), false);
assert.equal(canViewAllStaffReports(superAdmin), true);
assert.equal(canViewAllStaffAttendance(superAdmin), true);
assert.equal(canAccessStaffReport(superAdmin, "it.employee", itAuthor), true);

console.log("staff-ops-access-selftest: ok");
