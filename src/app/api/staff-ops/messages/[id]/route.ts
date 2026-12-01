import { NextResponse } from "next/server";
import mongoose from "mongoose";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isSalesStaff } from "@/lib/staffOpsAccess";
import StaffMessage from "@/models/StaffMessage";

export async function PATCH(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!canManageStaffOperations(gate.session) && !isSalesStaff(gate.session)) return NextResponse.json({ success: false, message: "Messages are available only to Sales employees and Helpdesk/admin." }, { status: 403 });
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ success: false, message: "Message not found." }, { status: 404 });
  await connectDB();
  const query = canManageStaffOperations(gate.session)
    ? { _id: id, fromUsername: gate.session.username }
    : { _id: id, toUsername: gate.session.username };
  const message = await StaffMessage.findOneAndUpdate(query, { $set: { readAt: new Date() } }, { new: true }).lean();
  if (!message) return NextResponse.json({ success: false, message: "Message not found." }, { status: 404 });
  return NextResponse.json({ success: true });
}
