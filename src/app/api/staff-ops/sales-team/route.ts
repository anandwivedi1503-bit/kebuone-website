import { NextResponse } from "next/server";

import { getAdminSession, hashStaffPassword, unauthorizedResponse } from "@/lib/adminAuth";
import { STAFF_DASHBOARDS } from "@/lib/adminRoles";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations } from "@/lib/staffOpsAccess";
import { normalizedStaffCc, normalizedStaffEmail } from "@/lib/staffReportEmail";
import AdminStaff from "@/models/AdminStaff";

export const runtime = "nodejs";

function text(value: unknown, max: number) { return String(value ?? "").trim().slice(0, max); }
function validEmail(value: unknown) { return !text(value, 254) || Boolean(normalizedStaffEmail(value)); }

export async function GET() {
  const session = await getAdminSession();
  if (!session) return unauthorizedResponse();
  if (!canManageStaffOperations(session)) return NextResponse.json({ success: false, message: "Only Helpdesk or super admin can manage Sales accounts." }, { status: 403 });
  await connectDB();
  const data = await AdminStaff.find({ staffRole: "staff", department: { $regex: "(^|\\s)sales(\\s|$)", $options: "i" } })
    .select("username displayName phone email department jobTitle workArea reportingManagerEmail reportCcEmails dashboards isActive createdAt")
    .sort({ displayName: 1, username: 1 })
    .lean();
  return NextResponse.json({ success: true, data });
}

export async function POST(req: Request) {
  const session = await getAdminSession();
  if (!session) return unauthorizedResponse();
  if (!canManageStaffOperations(session)) return NextResponse.json({ success: false, message: "Only Helpdesk or super admin can create Sales accounts." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const username = text(body.username, 40).toLowerCase();
  const password = String(body.password || "");
  const displayName = text(body.displayName, 80);
  const phone = text(body.phone, 20).replace(/\D/g, "");
  const email = text(body.email, 254).toLowerCase();
  const workArea = text(body.workArea, 120);
  const reportingManagerEmail = text(body.reportingManagerEmail, 254).toLowerCase();
  const reportCcEmails = normalizedStaffCc(body.reportCcEmails);
  const jobTitle = text(body.jobTitle, 80);
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) return NextResponse.json({ success: false, message: "Username must be 3-40 letters, numbers, dot, dash or underscore." }, { status: 400 });
  if (password.length < 12) return NextResponse.json({ success: false, message: "Set a temporary password with at least 12 characters." }, { status: 400 });
  if (phone && !/^[6-9]\d{9}$/.test(phone)) return NextResponse.json({ success: false, message: "Enter a valid 10-digit Indian mobile number." }, { status: 400 });
  if (!workArea) return NextResponse.json({ success: false, message: "Assign a work area before creating the Sales account." }, { status: 400 });
  if (!validEmail(email) || !validEmail(reportingManagerEmail)) return NextResponse.json({ success: false, message: "Enter valid email addresses." }, { status: 400 });
  if (text(body.reportCcEmails, 1200) && !reportCcEmails.length) return NextResponse.json({ success: false, message: "Enter valid CC emails separated by commas." }, { status: 400 });
  await connectDB();
  if (await AdminStaff.exists({ username })) return NextResponse.json({ success: false, message: "That username already exists." }, { status: 409 });
  const { passwordHash, passwordSalt } = hashStaffPassword(password);
  const staff = await AdminStaff.create({
    username, displayName: displayName || username, phone, email, department: "Sales", jobTitle, workArea,
    reportingManagerEmail, reportCcEmails, passwordHash, passwordSalt, dashboards: STAFF_DASHBOARDS.includes("staffops") ? ["staffops"] : [],
    hubs: [], staffRole: "staff", isActive: true, sessionVersion: 0,
  });
  return NextResponse.json({ success: true, data: { _id: staff._id, username: staff.username, displayName: staff.displayName, workArea: staff.workArea, isActive: staff.isActive } }, { status: 201 });
}
