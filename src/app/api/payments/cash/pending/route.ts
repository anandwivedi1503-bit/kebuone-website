import { NextResponse } from "next/server";

import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import {
  applyCreatedCursor,
  listResponseFromPage,
  parseListQuery,
  withNextCursor,
} from "@/lib/listQuery";
import { connectDB } from "@/lib/mongodb";
import { NOT_DELETED_FILTER } from "@/lib/notDeleted";
import { REAL_OPS_BOOKING_FILTER } from "@/lib/realOpsBookings";
import { applyHubScope, resolveHubScope } from "@/lib/staffHubScope";
import Booking from "@/models/Booking";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const gate = await requireAdminDashboards(
      ...API_DASHBOARDS.cashCollect,
      ...API_DASHBOARDS.transactions
    );
    if (gate.error) return gate.error;
    await connectDB();

    const { limit, skip, cursor } = parseListQuery(req);
    const filter: Record<string, unknown> = {
      ...NOT_DELETED_FILTER,
      ...REAL_OPS_BOOKING_FILTER,
      pendingAmount: { $gt: 0.009 },
      rideStatus: { $ne: "Cancelled" },
    };
    applyHubScope(filter, await resolveHubScope(gate.session), ["currentHub", "startHub"]);
    applyCreatedCursor(filter, cursor);

    const rows = await Booking.find(filter)
      .select(
        "bookingId userName userPhone vehicleId vehicleNumber rentalMode pendingAmount paymentStatus rideStatus startHub currentHub cashAtYardRequestedAt createdAt"
      )
      .sort({ createdAt: -1, _id: -1 })
      .skip(cursor ? 0 : skip)
      .limit(limit + 1)
      .lean();
    const payload = listResponseFromPage(rows, cursor ? 1 : 1, limit);
    const last = payload.data[payload.data.length - 1] as
      | { createdAt?: unknown; _id?: unknown }
      | undefined;

    return NextResponse.json(withNextCursor(payload, last));
  } catch (error) {
    console.error("PENDING YARD CASH LOAD ERROR:", error);
    return NextResponse.json(
      { success: false, message: "Unable to load bookings with a remaining balance." },
      { status: 500 }
    );
  }
}
