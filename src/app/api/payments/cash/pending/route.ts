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
import { isDeferredRental, rentalPaymentSnapshot } from "@/lib/rentalPaymentSchedule";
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
        "bookingId userName userPhone vehicleId vehicleNumber rentalMode rentalUnits rentalPaymentMode rentalBaseAmount rentalBaseEndDate rentalExtensions firstRideFree actualRideStart rentalConfirmedThrough paymentDue securityDeposit securityDepositRequired securityDepositHeld receivedAmount pendingAmount paymentStatus rideStatus startHub currentHub cashAtYardRequestedAt createdAt"
      )
      .sort({ createdAt: -1, _id: -1 })
      .skip(cursor ? 0 : skip)
      .limit(limit + 1)
      .lean();
    const payload = listResponseFromPage(rows, 1, limit);
    const cashRows = payload.data.map((row) => {
      const booking = row as Record<string, unknown>;
      const scheduledDue = isDeferredRental(booking)
        ? rentalPaymentSnapshot(booking).dueNow
        : Number(booking.pendingAmount || 0);
      return { ...booking, scheduledDue };
    });
    const last = cashRows[cashRows.length - 1] as
      | { createdAt?: unknown; _id?: unknown }
      | undefined;

    return NextResponse.json(withNextCursor({ ...payload, data: cashRows }, last));
  } catch (error) {
    console.error("PENDING YARD CASH LOAD ERROR:", error);
    return NextResponse.json(
      { success: false, message: "Unable to load bookings with a remaining balance." },
      { status: 500 }
    );
  }
}
