import { NextResponse } from "next/server";
import mongoose from "mongoose";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { rateLimitAllowed } from "@/lib/rateLimit";
import { canManageStaffOperations, isSalesStaff } from "@/lib/staffOpsAccess";
import AdminStaff from "@/models/AdminStaff";
import StaffLocationPing from "@/models/StaffLocationPing";
import StaffShift from "@/models/StaffShift";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!isSalesStaff(gate.session)) {
    return NextResponse.json({ success: false, message: "On-shift location sharing is limited to Sales employees." }, { status: 403 });
  }
  if (!(await rateLimitAllowed(`staff-location:${gate.session.username}`, 120, 60 * 60 * 1000))) {
    return NextResponse.json({ success: false, message: "Location update limit reached. Try again later." }, { status: 429 });
  }
  const parsedBody = await req.json().catch(() => ({}));
  const body = parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody)
    ? parsedBody as Record<string, unknown>
    : {};
  if (body.latitude === null || body.latitude === undefined || String(body.latitude).trim() === "" || body.longitude === null || body.longitude === undefined || String(body.longitude).trim() === "") {
    return NextResponse.json({ success: false, message: "Valid GPS coordinates are required." }, { status: 400 });
  }
  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  const accuracyMeters = Number(body.accuracyMeters);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return NextResponse.json({ success: false, message: "Valid GPS coordinates are required." }, { status: 400 });
  }
  if (Number.isFinite(accuracyMeters) && (accuracyMeters < 0 || accuracyMeters > 10000)) {
    return NextResponse.json({ success: false, message: "GPS accuracy must be between 0 and 10,000 metres." }, { status: 400 });
  }

  await connectDB();
  const shift = await StaffShift.findOne({ username: gate.session.username, active: true, locationTrackingEnabled: true }).select("_id").lean() as { _id: mongoose.Types.ObjectId } | null;
  if (!shift) return NextResponse.json({ success: false, message: "Enable location sharing when you start your shift before sending GPS updates." }, { status: 409 });
  const ping = await StaffLocationPing.create({
    username: gate.session.username,
    shiftId: shift._id,
    latitude,
    longitude,
    accuracyMeters: Number.isFinite(accuracyMeters) && accuracyMeters >= 0 ? accuracyMeters : null,
    capturedAt: new Date(),
  });
  return NextResponse.json({ success: true, data: { updatedAt: ping.capturedAt } }, { status: 201 });
}

export async function GET() {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!canManageStaffOperations(gate.session)) {
    return NextResponse.json({ success: false, message: "Only the admin or Helpdesk team can view Sales locations." }, { status: 403 });
  }

  await connectDB();
  const activeStaff = await AdminStaff.find({
    isActive: true,
    $or: [
      { department: { $regex: "(^|\\s)sales(\\s|$)", $options: "i" } },
      { jobTitle: { $regex: "(^|\\s)sales(\\s|$)", $options: "i" } },
    ],
  }).select("username displayName phone department").lean();
  const staffByUser = new Map(activeStaff.map((member) => [member.username, member]));
  const activeStaffUsernames = activeStaff.map((member) => member.username);
  if (!activeStaffUsernames.length) return NextResponse.json({ success: true, data: [] });
  const activeShifts = await StaffShift.find({
    username: { $in: activeStaffUsernames }, active: true, locationTrackingEnabled: true,
  }).select("_id username startedAt").lean();
  const usernames = activeShifts.map((shift) => shift.username);
  if (!usernames.length) return NextResponse.json({ success: true, data: [] });
  const activeShiftIds = activeShifts.map((shift) => shift._id);
  const latest = await StaffLocationPing.aggregate([
    { $match: { shiftId: { $in: activeShiftIds } } },
    { $sort: { capturedAt: -1 } },
    { $group: { _id: "$username", ping: { $first: "$$ROOT" } } },
    { $replaceRoot: { newRoot: "$ping" } },
  ]);
  const shiftByUser = new Map(activeShifts.map((shift) => [shift.username, shift]));
  const data = latest.map((ping) => {
    const member = staffByUser.get(ping.username);
    const shift = shiftByUser.get(ping.username);
    return {
      username: ping.username,
      displayName: member?.displayName || ping.username,
      phone: member?.phone || "",
      department: member?.department || "",
      latitude: ping.latitude,
      longitude: ping.longitude,
      accuracyMeters: ping.accuracyMeters,
      updatedAt: ping.capturedAt,
      shiftStartedAt: shift?.startedAt || null,
    };
  });
  return NextResponse.json({ success: true, data });
}
