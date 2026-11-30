import { NextResponse } from "next/server";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations } from "@/lib/staffOpsAccess";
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
        const row = await cursor.next() as Record<string, unknown> | null;
        if (!row) { controller.close(); await cursor.close().catch(() => undefined); return; }
        const values = type === "attendance"
          ? [row.username, row.shiftDate, row.startedAt, row.endedAt, row.active, point(row.startLocation, "latitude"), point(row.startLocation, "longitude"), row.startLocationStatus, point(row.endLocation, "latitude"), point(row.endLocation, "longitude"), row.endLocationStatus, row.locationTrackingEnabled]
          : [row.username, row.reportType, row.periodStart, row.periodEnd, row.submittedAt, row.reviewStatus, row.managerEmailStatus, row.summary, row.accomplishments, row.blockers];
        controller.enqueue(encoder.encode(values.map(cell).join(",") + "\r\n"));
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
