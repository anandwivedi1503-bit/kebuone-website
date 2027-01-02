import { NextResponse } from "next/server";
import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import { batterySwapDayKey } from "@/lib/batterySwapEntitlement";
import { applyHubScope, resolveHubScope } from "@/lib/staffHubScope";
import { writeAudit } from "@/lib/writeAudit";
import cloudinary from "@/lib/cloudinary";
import RiderSwapReport from "@/models/RiderSwapReport";

export const runtime = "nodejs";
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

export async function GET(req: Request) {
  const gate = await requireAdminDashboards(...API_DASHBOARDS.swaps);
  if (gate.error || !gate.session) return gate.error || fail("Staff sign-in required.", 401);
  try {
    await connectDB();
    const params = new URL(req.url).searchParams;
    const dayKey = params.get("day") || batterySwapDayKey();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return fail("Choose a valid day.", 400);
    const filter: Record<string, unknown> = { dayKey };
    const bookingId = String(params.get("bookingId") || "").trim().toUpperCase();
    if (bookingId) filter.bookingId = bookingId;
    applyHubScope(filter, await resolveHubScope(gate.session), ["hubId"]);
    const [rows, counts] = await Promise.all([
      RiderSwapReport.find(filter).sort({ createdAt: -1 }).limit(200).select("-photoPublicId").lean(),
      RiderSwapReport.aggregate([{ $match: filter }, { $group: { _id: null, total: { $sum: 1 },
        flagged: { $sum: { $cond: [{ $gt: [{ $size: { $ifNull: ["$flags", []] } }, 0] }, 1, 0] } },
        unreviewed: { $sum: { $cond: [{ $eq: ["$reviewStatus", "REPORTED"] }, 1, 0] } } } }]),
    ]);
    return NextResponse.json({ success: true, data: rows, summary: counts[0] || { total: 0, flagged: 0, unreviewed: 0 }, dayKey });
  } catch { return fail("Unable to load rider swap reports.", 500); }
}

export async function PATCH(req: Request) {
  const gate = await requireAdminDashboards(...API_DASHBOARDS.swaps);
  if (gate.error || !gate.session) return gate.error || fail("Staff sign-in required.", 401);
  try {
    await connectDB();
    const body = await req.json();
    const reportId = String(body.reportId || "").trim().toUpperCase();
    const filter: Record<string, unknown> = { reportId };
    applyHubScope(filter, await resolveHubScope(gate.session), ["hubId"]);
    const row = await RiderSwapReport.findOne(filter);
    if (!row) return fail("Swap report not found in your assigned hubs.", 404);
    const actor = String(gate.session.username || "staff").slice(0, 100);
    if (body.action === "remove-photo") {
      if (row.photoPublicId) {
        const result = await cloudinary.uploader.destroy(row.photoPublicId, { invalidate: true });
        if (!["ok", "not found"].includes(result.result)) return fail("Photo removal did not complete. Retry.", 400);
      }
      row.photoUrl = ""; row.photoPublicId = ""; row.photoRemovedAt = new Date();
    } else {
      const status = String(body.status || "");
      if (!["REVIEWED", "DISPUTED"].includes(status)) return fail("Choose a review outcome.", 400);
      row.reviewStatus = status as "REVIEWED" | "DISPUTED";
      row.reviewNote = String(body.note || "").trim().slice(0, 400);
      row.reviewedBy = actor; row.reviewedAt = new Date();
    }
    await row.save();
    void writeAudit({ actor, action: body.action === "remove-photo" ? "SWAP_REPORT_PHOTO_REMOVED" : "SWAP_REPORT_REVIEWED",
      entity: "RiderSwapReport", entityId: reportId, riderId: row.riderId, bookingId: row.bookingId,
      detail: body.action === "remove-photo" ? "Optional photo removed" : `${row.reviewStatus}: ${row.reviewNote}` });
    return NextResponse.json({ success: true });
  } catch { return fail("Could not update this report.", 400); }
}
