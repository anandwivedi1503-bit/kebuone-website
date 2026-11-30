import { NextResponse } from "next/server";

import {
  denyStaffDeletes,
  getAdminSession,
  hashStaffPassword,
  unauthorizedResponse,
} from "@/lib/adminAuth";
import { STAFF_DASHBOARDS } from "@/lib/adminRoles";
import { connectDB } from "@/lib/mongodb";
import { normalizeHubCodes } from "@/lib/staffHubScope";
import AdminStaff from "@/models/AdminStaff";
import { normalizedStaffCc, normalizedStaffEmail } from "@/lib/staffReportEmail";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getAdminSession();
  if (!session) return unauthorizedResponse();
  if (session.role !== "super") {
    return NextResponse.json(
      { success: false, message: "Only super admin can update team members." },
      { status: 403 }
    );
  }

  await connectDB();
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const update: Record<string, unknown> = {};

  if (typeof body.displayName === "string") {
    update.displayName = body.displayName.trim().slice(0, 80);
  }
  if (typeof body.phone === "string") {
    const phone = body.phone.replace(/\D/g, "");
    if (phone && !/^[6-9]\d{9}$/.test(phone)) {
      return NextResponse.json(
        { success: false, message: "Enter a valid 10-digit Indian mobile number." },
        { status: 400 }
      );
    }
    update.phone = phone;
  }
  if (typeof body.department === "string") {
    update.department = body.department.trim().slice(0, 60);
  }
  if (typeof body.jobTitle === "string") {
    update.jobTitle = body.jobTitle.trim().slice(0, 80);
  }
  if (typeof body.email === "string") {
    const email = body.email.trim().toLowerCase();
    if (email && !normalizedStaffEmail(email)) return NextResponse.json({ success: false, message: "Enter a valid email address." }, { status: 400 });
    update.email = email;
  }
  if (typeof body.workArea === "string") update.workArea = body.workArea.trim().slice(0, 120);
  if (typeof body.reportingManagerEmail === "string") {
    const email = body.reportingManagerEmail.trim().toLowerCase();
    if (email && !normalizedStaffEmail(email)) return NextResponse.json({ success: false, message: "Enter a valid reporting manager email." }, { status: 400 });
    update.reportingManagerEmail = email;
  }
  if (body.reportCcEmails !== undefined) {
    const cc = normalizedStaffCc(body.reportCcEmails);
    if (String(body.reportCcEmails || "").trim() && !cc.length) return NextResponse.json({ success: false, message: "Enter valid CC emails separated by commas." }, { status: 400 });
    update.reportCcEmails = cc;
  }
  if (typeof body.isActive === "boolean") {
    update.isActive = body.isActive;
  }
  if (Array.isArray(body.dashboards)) {
    const dashboards = body.dashboards.filter((item: string) =>
      STAFF_DASHBOARDS.includes(item)
    );
    if (dashboards.length === 0) {
      return NextResponse.json(
        { success: false, message: "Select at least one dashboard." },
        { status: 400 }
      );
    }
    update.dashboards = dashboards;
  }
  if (body.staffRole === "super" || body.staffRole === "staff") {
    update.staffRole = body.staffRole;
    if (body.staffRole === "super") {
      update.hubs = [];
    }
  }
  if (body.hubs !== undefined && update.staffRole !== "super") {
    update.hubs = normalizeHubCodes(body.hubs);
  }
  if (typeof body.password === "string" && body.password.length > 0) {
    if (body.password.length < 8) {
      return NextResponse.json(
        { success: false, message: "Password must be at least 8 characters." },
        { status: 400 }
      );
    }
    const hashed = hashStaffPassword(body.password);
    update.passwordHash = hashed.passwordHash;
    update.passwordSalt = hashed.passwordSalt;
  }

  const revokeSession =
    typeof body.isActive === "boolean" ||
    Array.isArray(body.dashboards) ||
    body.hubs !== undefined ||
    body.staffRole === "super" ||
    body.staffRole === "staff" ||
    (typeof body.password === "string" && body.password.length > 0);

  const staff = await AdminStaff.findByIdAndUpdate(
    id,
    revokeSession ? { $set: update, $inc: { sessionVersion: 1 } } : { $set: update },
    { new: true }
  )
    .select("-passwordHash -passwordSalt -totpSecret")
    .lean();

  if (!staff) {
    return NextResponse.json(
      { success: false, message: "Staff member not found." },
      { status: 404 }
    );
  }

  return NextResponse.json({ success: true, data: staff });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const blocked = await denyStaffDeletes();
  if (blocked) return blocked;

  await connectDB();
  const { id } = await params;
  await AdminStaff.findByIdAndDelete(id);
  return NextResponse.json({ success: true });
}
