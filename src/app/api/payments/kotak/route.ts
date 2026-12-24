import { NextResponse } from "next/server";
import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { applyStaffBookingPayment } from "@/lib/applyStaffBookingPayment";
import { connectDB } from "@/lib/mongodb";
import { hubForbiddenResponse, staffCanAccessBooking } from "@/lib/staffHubScope";
import Booking from "@/models/Booking";

export const runtime = "nodejs";

// Staff record a transfer only after checking the company's bank statement.
export async function POST(req: Request) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.cashCollect, ...API_DASHBOARDS.transactions);
    if (gate.error) return gate.error;
    if (!gate.session) return NextResponse.json({ success: false, message: "Sign in required." }, { status: 401 });
    const body = await req.json();
    if (body.bankReceived !== true) return NextResponse.json({ success: false, message: "Confirm receipt in the company bank account first." }, { status: 400 });
    const bookingId = String(body.bookingId || "").trim().toUpperCase();
    await connectDB();
    const booking = await Booking.findOne({ bookingId }).select("currentHub startHub").lean() as { currentHub?: unknown; startHub?: unknown } | null;
    if (!booking) return NextResponse.json({ success: false, message: "Booking not found." }, { status: 404 });
    if (!staffCanAccessBooking(gate.session, booking)) return hubForbiddenResponse();
    const result = await applyStaffBookingPayment({ bookingId, paidAmount: Number(body.amount),
      collectedBy: gate.session.username, paymentChannel: "UPI", bankReference: String(body.bankReference || ""),
      notes: `Kotak UPI receipt confirmed by ${gate.session.username}.` });
    if (!result.ok) return NextResponse.json({ success: false, message: result.message }, { status: result.status });
    return NextResponse.json({ success: true, data: result, message: result.message });
  } catch {
    return NextResponse.json({ success: false, message: "Could not record the bank payment. Check Transactions before retrying." }, { status: 500 });
  }
}
