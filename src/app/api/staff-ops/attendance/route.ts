import { NextResponse } from "next/server";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isSalesStaff } from "@/lib/staffOpsAccess";
import AdminStaff from "@/models/AdminStaff";
import StaffShift from "@/models/StaffShift";

export const runtime = "nodejs";

function point(body: Record<string, unknown>) {
  if (body.latitude === null || body.latitude === undefined || String(body.latitude).trim() === "" || body.longitude === null || body.longitude === undefined || String(body.longitude).trim() === "") return null;
  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return null;
  }
  const accuracyMeters = Number(body.accuracyMeters);
  return {
    latitude,
    longitude,
    accuracyMeters: Number.isFinite(accuracyMeters) && accuracyMeters >= 0 ? accuracyMeters : null,
    capturedAt: new Date(),
  };
}

function indiaDate(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);
}

export async function GET(req: Request) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  const url = new URL(req.url);
  const page = Math.max(1, Math.floor(Number(url.searchParams.get("page")) || 1));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(url.searchParams.get("limit")) || 25)));
  const query: Record<string, unknown> = {};
  if (!canManageStaffOperations(gate.session)) query.username = gate.session.username;
  else if (url.searchParams.get("username")) query.username = String(url.searchParams.get("username")).slice(0, 40);

  await connectDB();
  const [rows, active] = await Promise.all([
    StaffShift.find(query).sort({ startedAt: -1 }).skip((page - 1) * limit).limit(limit + 1).lean(),
    StaffShift.findOne({ username: gate.session.username, active: true }).select("_id startedAt active locationTrackingEnabled").lean(),
  ]);
  const hasMore = rows.length > limit;
  const shifts = hasMore ? rows.slice(0, limit) : rows;
  const usernames = [...new Set(shifts.map((shift) => shift.username))];
  const staff = usernames.length
    ? await AdminStaff.find({ username: { $in: usernames } }).select("username displayName").lean()
    : [];
  const displayNameByUser = new Map(staff.map((member) => [member.username, member.displayName]));
  const data = shifts.map((shift) => ({ ...shift, displayName: displayNameByUser.get(shift.username) || shift.username }));
  return NextResponse.json({ success: true, data, activeShift: active, pagination: { page, limit, hasMore } });
}

export async function POST(req: Request) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  const parsedBody = await req.json().catch(() => ({}));
  const body = parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody)
    ? parsedBody as Record<string, unknown>
    : {};
  const action = String(body.action || "");
  if (action !== "check_in" && action !== "check_out") {
    return NextResponse.json({ success: false, message: "Choose check in or check out." }, { status: 400 });
  }

  await connectDB();
  const now = new Date();
  if (action === "check_in") {
    const current = await StaffShift.findOne({ username: gate.session.username, active: true }).select("_id").lean();
    if (current) return NextResponse.json({ success: false, message: "You already have an active shift." }, { status: 409 });
    if (body.locationTrackingEnabled === true && !isSalesStaff(gate.session)) {
      return NextResponse.json({ success: false, message: "On-shift location sharing is available only to Sales employees." }, { status: 403 });
    }
    const isSales = isSalesStaff(gate.session);
    const locationTrackingEnabled = body.locationTrackingEnabled === true && isSales;
    const startLocation = isSales ? point(body) : null;
    let shift;
    try {
      shift = await StaffShift.create({
        username: gate.session.username,
        shiftDate: indiaDate(now),
        startedAt: now,
        active: true,
        startLocation: startLocation || undefined,
        startLocationStatus: isSales ? (startLocation ? "CAPTURED" : "UNAVAILABLE") : "NOT_APPLICABLE",
        locationTrackingEnabled,
      });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        return NextResponse.json({ success: false, message: "Your shift is already active. Refresh attendance and try again." }, { status: 409 });
      }
      throw error;
    }
    return NextResponse.json({ success: true, data: { id: shift._id, startedAt: shift.startedAt } }, { status: 201 });
  }

  const currentShift = await StaffShift.findOne({ username: gate.session.username, active: true })
    .select("locationTrackingEnabled")
    .lean() as { locationTrackingEnabled?: boolean } | null;
  if (!currentShift) return NextResponse.json({ success: false, message: "No active shift was found." }, { status: 409 });
  const isSales = isSalesStaff(gate.session);
  const endLocation = isSales ? point(body) : null;
  const shift = await StaffShift.findOneAndUpdate(
    { username: gate.session.username, active: true },
    { $set: {
      active: false,
      endedAt: now,
      endLocationStatus: isSales ? (endLocation ? "CAPTURED" : "UNAVAILABLE") : "NOT_APPLICABLE",
      ...(endLocation ? { endLocation } : {}),
    } },
    { new: true }
  ).lean() as { endedAt?: Date | null } | null;
  if (!shift) return NextResponse.json({ success: false, message: "No active shift was found." }, { status: 409 });
  return NextResponse.json({ success: true, data: { endedAt: shift.endedAt } });
}
