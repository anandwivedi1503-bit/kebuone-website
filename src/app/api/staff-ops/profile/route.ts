import { NextResponse } from "next/server";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import AdminStaff from "@/models/AdminStaff";

export async function GET() {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  await connectDB();
  const profile = await AdminStaff.findOne({ username: gate.session.username, isActive: true }).select("department workArea").lean();
  return NextResponse.json({ success: true, data: { workArea: profile && "workArea" in profile ? String(profile.workArea || "") : "" } });
}
