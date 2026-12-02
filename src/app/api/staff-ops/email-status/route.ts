import { NextResponse } from "next/server";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { canManageStaffOperations } from "@/lib/staffOpsAccess";
import { getStaffReportEmailConfiguration } from "@/lib/staffReportEmail";

export async function GET() {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!canManageStaffOperations(gate.session)) {
    return NextResponse.json({ success: false, message: "Only Helpdesk or super admin can view email setup status." }, { status: 403 });
  }
  return NextResponse.json({ success: true, data: getStaffReportEmailConfiguration() });
}
