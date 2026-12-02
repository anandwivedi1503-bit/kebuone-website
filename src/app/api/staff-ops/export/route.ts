import { NextResponse } from "next/server";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffAttendance, canManageStaffOperations, canViewAllStaffAttendance, canViewAllStaffReports, isHelpdeskStaff } from "@/lib/staffOpsAccess";
import AdminStaff from "@/models/AdminStaff";
import StaffLocationSnapshot from "@/models/StaffLocationSnapshot";
import StaffReport from "@/models/StaffReport";
import StaffShift from "@/models/StaffShift";

export const runtime = "nodejs";

function cell(value: unknown) {
  let text = value instanceof Date ? value.toISOString() : String(value ?? "");
  if (/^[\s]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
export async function GET(req: Request) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  const type = new URL(req.url).searchParams.get("type");
  if (type !== "attendance" && type !== "reports") return NextResponse.json({ success: false, message: "Choose attendance or reports." }, { status: 400 });
  if (type === "attendance" && !canManageStaffAttendance(gate.session)) return NextResponse.json({ success: false, message: "Only HR, Helpdesk, or super admin can export team attendance." }, { status: 403 });
  if (type === "reports" && !canManageStaffOperations(gate.session) && !canViewAllStaffReports(gate.session)) return NextResponse.json({ success: false, message: "Only HR, Helpdesk, or super admin can export staff reports." }, { status: 403 });
  await connectDB();
  let staffScope: string[] | null = null;
  if ((type === "attendance" && !canViewAllStaffAttendance(gate.session)) || (type === "reports" && !canViewAllStaffReports(gate.session))) {
    if (isHelpdeskStaff(gate.session)) {
      const salesStaff = await AdminStaff.find({
        $or: [
          { department: { $regex: "(^|\\s)sales(\\s|$)", $options: "i" } },
          { jobTitle: { $regex: "(^|\\s)sales(\\s|$)", $options: "i" } },
        ],
      }).select("username").lean();
      staffScope = [...new Set([gate.session.username, ...salesStaff.map((member) => String(member.username))])];
    } else {
      staffScope = [gate.session.username];
    }
  }
  const cursor = type === "attendance"
    ? StaffShift.find(staffScope ? { username: { $in: staffScope } } : {}).sort({ startedAt: 1, _id: 1 }).lean().cursor({ batchSize: 500 })
    : StaffReport.find(staffScope ? { username: { $in: staffScope } } : {}).sort({ submittedAt: 1, _id: 1 }).lean().cursor({ batchSize: 500 });
  const encoder = new TextEncoder();
  const header = type === "attendance"
    ? ["Employee", "Login", "Department", "Shift date (IST)", "Work mode", "Attendance type", "Attendance note", "Share attendance location", "Start time", "End time", "Active", "Start latitude", "Start longitude", "Start location status", "End latitude", "End longitude", "End location status", "Continuous Sales GPS"]
    : ["Employee", "Login", "Department", "Report type", "Period start", "Period end", "Submitted at", "Review status", "Email status", "Email issue", "Attachment", "Summary", "Accomplishments", "Blockers"];
  let headerPending = true;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (headerPending) { headerPending = false; controller.enqueue(encoder.encode("\uFEFF" + header.map(cell).join(",") + "\r\n")); return; }
        const batch: Record<string, unknown>[] = [];
        const batchSize = type === "attendance" ? 100 : 250;
        for (let index = 0; index < batchSize; index += 1) {
          const row = await cursor.next() as Record<string, unknown> | null;
          if (!row) break;
          batch.push(row);
        }
        if (!batch.length) { controller.close(); await cursor.close().catch(() => undefined); return; }
        const snapshots = type === "attendance"
          ? await StaffLocationSnapshot.find({ shiftId: { $in: batch.map((row) => row._id) } }).lean()
          : [];
        const staff = await AdminStaff.find({ username: { $in: [...new Set(batch.map((row) => String(row.username)))] } }).select("username displayName department").lean();
        const staffByUsername = new Map(staff.map((member) => [member.username, member]));
        const snapshotByShift = new Map<string, typeof snapshots>();
        for (const snapshot of snapshots) {
          const shiftId = String(snapshot.shiftId);
          const existing = snapshotByShift.get(shiftId) || [];
          existing.push(snapshot);
          snapshotByShift.set(shiftId, existing);
        }
        const lines = batch.map((row) => {
          if (type !== "attendance") {
            const author = staffByUsername.get(String(row.username));
            return [author?.displayName || row.username, row.username, row.department || author?.department || "", row.reportType, row.periodStart, row.periodEnd, row.submittedAt, row.reviewStatus, row.managerEmailStatus, row.managerEmailIssue || "", row.attachmentFileName || "", row.summary, row.accomplishments, row.blockers].map(cell).join(",") + "\r\n";
          }
          const locations = snapshotByShift.get(String(row._id)) || [];
          const start = locations.find((location) => location.captureType === "CHECK_IN");
          const end = locations.find((location) => location.captureType === "CHECK_OUT");
          const employee = staffByUsername.get(String(row.username));
          const startStatus = row.startLocationStatus === "CAPTURED" && !start ? "EXPIRED" : row.startLocationStatus;
          const endStatus = row.endLocationStatus === "CAPTURED" && !end ? "EXPIRED" : row.endLocationStatus;
          return [employee?.displayName || row.username, row.username, employee?.department || "", row.shiftDate, row.workMode || "OFFICE", row.attendanceType || "FULL_DAY", row.attendanceNote || "", row.attendanceLocationSharingEnabled === true, row.startedAt, row.endedAt, row.active, start?.latitude ?? "", start?.longitude ?? "", startStatus, end?.latitude ?? "", end?.longitude ?? "", endStatus, row.locationTrackingEnabled].map(cell).join(",") + "\r\n";
        }).join("");
        controller.enqueue(encoder.encode(lines));
      } catch (error) {
        console.error("STAFF OPS EXPORT ERROR:", error);
        controller.error(error);
        await cursor.close().catch(() => undefined);
      }
    },
    async cancel() { await cursor.close().catch(() => undefined); },
  });
  return new NextResponse(stream, { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="evuddy-${type}.csv"`,
    "Cache-Control": "no-store",
  } });
}
