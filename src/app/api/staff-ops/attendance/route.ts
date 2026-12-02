import { NextResponse } from "next/server";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canViewAllStaffAttendance, isHelpdeskStaff, isSalesStaff } from "@/lib/staffOpsAccess";
import AdminStaff from "@/models/AdminStaff";
import StaffLocationSnapshot from "@/models/StaffLocationSnapshot";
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
    accuracyMeters: Number.isFinite(accuracyMeters) && accuracyMeters >= 0 && accuracyMeters <= 10000 ? accuracyMeters : null,
    capturedAt: new Date(),
  };
}

async function saveLocationSnapshot(input: {
  username: string;
  shiftId: unknown;
  captureType: "CHECK_IN" | "CHECK_OUT";
  location: ReturnType<typeof point>;
}) {
  if (!input.location) return false;
  const expiresAt = new Date(input.location.capturedAt.getTime() + 30 * 24 * 60 * 60 * 1000);
  try {
    await StaffLocationSnapshot.create({
      username: input.username,
      shiftId: input.shiftId,
      captureType: input.captureType,
      ...input.location,
      expiresAt,
    });
    return true;
  } catch (error) {
    console.error("STAFF ATTENDANCE LOCATION SNAPSHOT SAVE FAILED:", error);
    return false;
  }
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
  await connectDB();
  if (!canViewAllStaffAttendance(gate.session) && isHelpdeskStaff(gate.session)) {
    const salesStaff = await AdminStaff.find({
      $or: [
        { department: { $regex: "(^|\\s)sales(\\s|$)", $options: "i" } },
        { jobTitle: { $regex: "(^|\\s)sales(\\s|$)", $options: "i" } },
      ],
    }).select("username").lean();
    query.username = { $in: [...new Set([gate.session.username, ...salesStaff.map((member) => String(member.username))])] };
  } else if (!canViewAllStaffAttendance(gate.session)) {
    query.username = gate.session.username;
  } else if (url.searchParams.get("username")) {
    query.username = String(url.searchParams.get("username")).slice(0, 40);
  }
  const [rows, active] = await Promise.all([
    StaffShift.find(query).sort({ startedAt: -1 }).skip((page - 1) * limit).limit(limit + 1).lean(),
    StaffShift.findOne({ username: gate.session.username, active: true }).select("_id startedAt active locationTrackingEnabled workMode attendanceType attendanceNote attendanceLocationSharingEnabled").lean(),
  ]);
  const hasMore = rows.length > limit;
  const shifts = hasMore ? rows.slice(0, limit) : rows;
  const snapshots = shifts.length
    ? await StaffLocationSnapshot.find({ shiftId: { $in: shifts.map((shift) => shift._id) } }).lean()
    : [];
  const snapshotByShift = new Map<string, typeof snapshots>();
  for (const snapshot of snapshots) {
    const shiftId = String(snapshot.shiftId);
    const existing = snapshotByShift.get(shiftId) || [];
    existing.push(snapshot);
    snapshotByShift.set(shiftId, existing);
  }
  const usernames = [...new Set(shifts.map((shift) => shift.username))];
  const staff = usernames.length
    ? await AdminStaff.find({ username: { $in: usernames } }).select("username displayName department").lean()
    : [];
  const staffByUser = new Map(staff.map((member) => [member.username, member]));
  const data = shifts.map((shift) => {
    const shiftSnapshots = snapshotByShift.get(String(shift._id)) || [];
    const start = shiftSnapshots.find((snapshot) => snapshot.captureType === "CHECK_IN");
    const end = shiftSnapshots.find((snapshot) => snapshot.captureType === "CHECK_OUT");
    return {
      ...shift,
      startLocation: start ? { latitude: start.latitude, longitude: start.longitude, accuracyMeters: start.accuracyMeters, capturedAt: start.capturedAt } : null,
      endLocation: end ? { latitude: end.latitude, longitude: end.longitude, accuracyMeters: end.accuracyMeters, capturedAt: end.capturedAt } : null,
      startLocationStatus: shift.startLocationStatus === "CAPTURED" && !start ? "EXPIRED" : shift.startLocationStatus,
      endLocationStatus: shift.endLocationStatus === "CAPTURED" && !end ? "EXPIRED" : shift.endLocationStatus,
      displayName: staffByUser.get(shift.username)?.displayName || shift.username,
      department: staffByUser.get(shift.username)?.department || "",
    };
  });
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
    const workMode = isSales ? "SALES_FIELD" : body.workMode === "WORK_FROM_HOME" ? "WORK_FROM_HOME" : "OFFICE";
    const attendanceType = ["FULL_DAY", "HALF_DAY", "SHORT_LEAVE"].includes(String(body.attendanceType || ""))
      ? String(body.attendanceType)
      : "FULL_DAY";
    const attendanceNote = String(body.attendanceNote || "").trim().slice(0, 500);
    const attendanceLocationSharingEnabled = workMode === "WORK_FROM_HOME" && body.shareAttendanceLocation === true;
    if (attendanceType === "SHORT_LEAVE" && !attendanceNote) {
      return NextResponse.json({ success: false, message: "Add a short note for a short-leave attendance entry." }, { status: 400 });
    }
    const locationTrackingEnabled = isSales;
    const captureLocation = isSales || attendanceLocationSharingEnabled;
    const startLocation = captureLocation ? point(body) : null;
    if (isSales && !startLocation) {
      return NextResponse.json({ success: false, message: "A current GPS location is required to start a Sales shift. Enable phone Location and allow this website to access it." }, { status: 400 });
    }
    let shift;
    try {
      shift = await StaffShift.create({
        username: gate.session.username,
        shiftDate: indiaDate(now),
        startedAt: now,
        active: true,
        workMode,
        attendanceType,
        attendanceNote,
        attendanceLocationSharingEnabled,
        startLocationStatus: captureLocation ? "UNAVAILABLE" : "NOT_APPLICABLE",
        locationTrackingEnabled,
      });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        return NextResponse.json({ success: false, message: "Your shift is already active. Refresh attendance and try again." }, { status: 409 });
      }
      throw error;
    }
    if (startLocation && await saveLocationSnapshot({ username: gate.session.username, shiftId: shift._id, captureType: "CHECK_IN", location: startLocation })) {
      await StaffShift.updateOne({ _id: shift._id }, { $set: { startLocationStatus: "CAPTURED" } });
    }
    return NextResponse.json({ success: true, data: { id: shift._id, startedAt: shift.startedAt } }, { status: 201 });
  }

  const currentShift = await StaffShift.findOne({ username: gate.session.username, active: true })
    .select("_id locationTrackingEnabled workMode attendanceType attendanceNote attendanceLocationSharingEnabled")
    .lean() as { _id: unknown; locationTrackingEnabled?: boolean; workMode?: string; attendanceLocationSharingEnabled?: boolean } | null;
  if (!currentShift) return NextResponse.json({ success: false, message: "No active shift was found." }, { status: 409 });
  const isSales = isSalesStaff(gate.session);
  const workMode = String(currentShift.workMode || (isSales ? "SALES_FIELD" : "OFFICE"));
  const captureLocation = isSales || (workMode === "WORK_FROM_HOME" && currentShift.attendanceLocationSharingEnabled === true);
  const endLocation = captureLocation ? point(body) : null;
  const shift = await StaffShift.findOneAndUpdate(
    { username: gate.session.username, active: true },
    { $set: {
      active: false,
      endedAt: now,
      endLocationStatus: captureLocation ? "UNAVAILABLE" : "NOT_APPLICABLE",
    } },
    { new: true }
  ).lean() as { endedAt?: Date | null } | null;
  if (!shift) return NextResponse.json({ success: false, message: "No active shift was found." }, { status: 409 });
  if (endLocation && await saveLocationSnapshot({ username: gate.session.username, shiftId: currentShift._id, captureType: "CHECK_OUT", location: endLocation })) {
    await StaffShift.updateOne({ _id: currentShift._id }, { $set: { endLocationStatus: "CAPTURED" } });
  }
  return NextResponse.json({ success: true, data: { endedAt: shift.endedAt } });
}
