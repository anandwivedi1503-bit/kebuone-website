import { NextResponse } from "next/server";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations } from "@/lib/staffOpsAccess";
import StaffLocationSnapshot from "@/models/StaffLocationSnapshot";
import StaffReport from "@/models/StaffReport";
import StaffShift from "@/models/StaffShift";

export const runtime = "nodejs";

function cell(value: unknown) {
  let text = value instanceof Date ? value.toISOString() : String(value ?? "");
  if (/^[\s]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
function point(location: unknown, coordinate: "latitude" | "longitude") {
  if (!location || typeof location !== "object") return "";
  return (location as Record<string, unknown>)[coordinate] ?? "";
}

export async function GET(req: Request) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!canManageStaffOperations(gate.session)) return NextResponse.json({ success: false, message: "Only Helpdesk or super admin can export team attendance and reports." }, { status: 403 });
  const type = new URL(req.url).searchParams.get("type");
  if (type !== "attendance" && type !== "reports") return NextResponse.json({ success: false, message: "Choose attendance or reports." }, { status: 400 });
  await connectDB();
  const cursor = type === "attendance"
    ? StaffShift.find().sort({ startedAt: 1, _id: 1 }).lean().cursor({ batchSize: 500 })
    : StaffReport.find().sort({ submittedAt: 1, _id: 1 }).lean().cursor({ batchSize: 500 });
  const encoder = new TextEncoder();
  const header = type === "attendance"
    ? ["Employee login", "Shift date (IST)", "Start time", "End time", "Active", "Start latitude", "Start longitude", "Start location status", "End latitude", "End longitude", "End location status", "Continuous Sales GPS"]
    : ["Employee login", "Report type", "Period start", "Period end", "Submitted at", "Review status", "Email status", "Summary", "Accomplishments", "Blockers"];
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
        const snapshotByShift = new Map<string, typeof snapshots>();
        for (const snapshot of snapshots) {
          const shiftId = String(snapshot.shiftId);
          const existing = snapshotByShift.get(shiftId) || [];
          existing.push(snapshot);
          snapshotByShift.set(shiftId, existing);
        }
        const lines = batch.map((row) => {
          if (type !== "attendance") {
            return [row.username, row.reportType, row.periodStart, row.periodEnd, row.submittedAt, row.reviewStatus, row.managerEmailStatus, row.summary, row.accomplishments, row.blockers].map(cell).join(",") + "\r\n";
          }
          const locations = snapshotByShift.get(String(row._id)) || [];
          const start = locations.find((location) => location.captureType === "CHECK_IN");
          const end = locations.find((location) => location.captureType === "CHECK_OUT");
          const startStatus = row.startLocationStatus === "CAPTURED" && !start ? "EXPIRED" : row.startLocationStatus;
          const endStatus = row.endLocationStatus === "CAPTURED" && !end ? "EXPIRED" : row.endLocationStatus;
          return [row.username, row.shiftDate, row.startedAt, row.endedAt, row.active, start?.latitude ?? "", start?.longitude ?? "", startStatus, end?.latitude ?? "", end?.longitude ?? "", endStatus, row.locationTrackingEnabled].map(cell).join(",") + "\r\n";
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
