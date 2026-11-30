import { NextResponse } from "next/server";
import mongoose from "mongoose";

import { getAdminSession, hashStaffPassword, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations } from "@/lib/staffOpsAccess";
import { normalizedStaffCc, normalizedStaffEmail } from "@/lib/staffReportEmail";
import AdminStaff from "@/models/AdminStaff";
import StaffShift from "@/models/StaffShift";

export const runtime = "nodejs";

function text(value: unknown, max: number) { return String(value ?? "").trim().slice(0, max); }
function validEmail(value: unknown) { return !text(value, 254) || Boolean(normalizedStaffEmail(value)); }

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return unauthorizedResponse();
  if (!canManageStaffOperations(session)) return NextResponse.json({ success: false, message: "Only Helpdesk or super admin can update Sales accounts." }, { status: 403 });
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ success: false, message: "Sales account not found." }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  await connectDB();
  const existing = await AdminStaff.findOne({ _id: id, staffRole: "staff", department: { $regex: "(^|\\s)sales(\\s|$)", $options: "i" } }).select("username").lean();
  if (!existing) return NextResponse.json({ success: false, message: "Sales account not found." }, { status: 404 });
  const update: Record<string, unknown> = {};
  if (typeof body.displayName === "string") update.displayName = text(body.displayName, 80);
  if (typeof body.phone === "string") {
    const phone = text(body.phone, 20).replace(/\D/g, "");
    if (phone && !/^[6-9]\d{9}$/.test(phone)) return NextResponse.json({ success: false, message: "Enter a valid 10-digit Indian mobile number." }, { status: 400 });
    update.phone = phone;
  }
  if (typeof body.email === "string") {
    if (!validEmail(body.email)) return NextResponse.json({ success: false, message: "Enter a valid email address." }, { status: 400 });
    update.email = text(body.email, 254).toLowerCase();
  }
  if (typeof body.workArea === "string") {
    const area = text(body.workArea, 120);
    if (!area) return NextResponse.json({ success: false, message: "Work area cannot be empty." }, { status: 400 });
    update.workArea = area;
  }
  if (typeof body.jobTitle === "string") update.jobTitle = text(body.jobTitle, 80);
  if (typeof body.reportingManagerEmail === "string") {
    if (!validEmail(body.reportingManagerEmail)) return NextResponse.json({ success: false, message: "Enter a valid reporting manager email." }, { status: 400 });
    update.reportingManagerEmail = text(body.reportingManagerEmail, 254).toLowerCase();
  }
  if (body.reportCcEmails !== undefined) {
    const emails = normalizedStaffCc(body.reportCcEmails);
    if (text(body.reportCcEmails, 1200) && !emails.length) return NextResponse.json({ success: false, message: "Enter valid CC emails separated by commas." }, { status: 400 });
    update.reportCcEmails = emails;
  }
  if (typeof body.isActive === "boolean") update.isActive = body.isActive;
  if (typeof body.password === "string" && body.password) {
    if (body.password.length < 12) return NextResponse.json({ success: false, message: "Temporary password must be at least 12 characters." }, { status: 400 });
    Object.assign(update, hashStaffPassword(body.password));
  }
  if (!Object.keys(update).length) return NextResponse.json({ success: false, message: "No changes were provided." }, { status: 400 });
  const revokeSession = typeof body.isActive === "boolean" || Boolean(body.password);
  const staff = await AdminStaff.findByIdAndUpdate(id, revokeSession ? { $set: update, $inc: { sessionVersion: 1 } } : { $set: update }, { new: true })
    .select("username displayName phone email department jobTitle workArea reportingManagerEmail reportCcEmails isActive")
    .lean() as { username: string; _id: unknown } | null;
  if (!staff) return NextResponse.json({ success: false, message: "Sales account not found." }, { status: 404 });
  if (body.isActive === false) {
    await StaffShift.updateMany({ username: staff.username, active: true }, { $set: { active: false, endedAt: new Date() } });
  }
  return NextResponse.json({ success: true, data: staff });
}
