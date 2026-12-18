import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { getOwnedActiveBooking } from "@/lib/ownedActiveBooking";
import { isPeriodicRental, rentalPaymentSnapshot } from "@/lib/rentalPaymentSchedule";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    await connectDB();
    const owned = await getOwnedActiveBooking(req);
    if (!owned.ok) return NextResponse.json({ success: false, message: owned.message }, { status: owned.status });
    const { booking } = owned;
    if (booking.rideStatus !== "In Ride" || !isPeriodicRental(booking)) {
      return NextResponse.json({ success: false, message: "No periodic rental is active." }, { status: 409 });
    }
    const schedule = rentalPaymentSnapshot(booking);
    if (schedule.dueNow > 0.009) {
      return NextResponse.json({ success: false, message: "Pay the scheduled balance before continuing." }, { status: 409 });
    }
    if (schedule.continuationRequired && schedule.continueThrough) {
      booking.rentalConfirmedThrough = new Date(schedule.continueThrough);
      await booking.save();
    }
    return NextResponse.json({ success: true, rentalConfirmedThrough: booking.rentalConfirmedThrough,
      rentalPayment: rentalPaymentSnapshot(booking) });
  } catch {
    return NextResponse.json({ success: false, message: "Unable to confirm the next rental period." }, { status: 500 });
  }
}
