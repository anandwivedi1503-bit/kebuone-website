import { NextResponse } from "next/server";
import mongoose from "mongoose";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isSalesStaff } from "@/lib/staffOpsAccess";
import StaffLead from "@/models/StaffLead";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!canManageStaffOperations(gate.session) && !isSalesStaff(gate.session)) {
    return NextResponse.json({ success: false, message: "Gig-worker leads are limited to Sales and Helpdesk/admin accounts." }, { status: 403 });
  }
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ success: false, message: "Lead not found." }, { status: 404 });
  const parsedBody = await req.json().catch(() => ({}));
  const body = parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody)
    ? parsedBody as Record<string, unknown>
    : {};
  const update: Record<string, unknown> = {};
  if (typeof body.status === "string") {
    const status = body.status.toUpperCase();
    if (!["NEW", "CONTACTED", "FOLLOW_UP", "CONVERTED", "NOT_INTERESTED"].includes(status)) {
      return NextResponse.json({ success: false, message: "Choose a valid lead status." }, { status: 400 });
    }
    update.status = status;
  }
  if (typeof body.followUpAt === "string") {
    if (!canManageStaffOperations(gate.session)) {
      return NextResponse.json({ success: false, message: "Only Helpdesk can assign or change lead follow-up dates." }, { status: 403 });
    }
    const parsed = body.followUpAt ? new Date(body.followUpAt) : null;
    if (parsed && !Number.isFinite(parsed.getTime())) return NextResponse.json({ success: false, message: "Enter a valid follow-up date." }, { status: 400 });
    update.followUpAt = parsed;
  }
  if (typeof body.remarks === "string") update.remarks = body.remarks.trim().slice(0, 1000);
  if (!Object.keys(update).length) return NextResponse.json({ success: false, message: "No lead changes were provided." }, { status: 400 });

  await connectDB();
  const query: Record<string, unknown> = { _id: id, isDeleted: { $ne: true } };
  if (isSalesStaff(gate.session) && !canManageStaffOperations(gate.session)) query.createdBy = gate.session.username;
  const lead = await StaffLead.findOneAndUpdate(query, { $set: update }, { new: true }).lean();
  if (!lead) return NextResponse.json({ success: false, message: "Lead not found or not assigned to this login." }, { status: 404 });
  return NextResponse.json({ success: true, data: lead });
}
