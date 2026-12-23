import { NextResponse } from "next/server";

import { connectDB } from "@/lib/mongodb";
import { notifyBookingPayment } from "@/lib/notify/bookingNotify";
import { generateSixDigitOtp, isOtpExpired, rideEndOtpExpiry } from "@/lib/otp";
import { isRentToOwnBooking } from "@/lib/rtoInstallmentCycle";
import { getOwnedActiveBooking } from "@/lib/ownedActiveBooking";
import { writeAudit } from "@/lib/writeAudit";
import { isPeriodicRental } from "@/lib/rentalPaymentSchedule";
import { rideReturnTiming } from "@/lib/rideReturnTiming";
import BatteryEvidence from "@/models/BatteryEvidence";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    await connectDB();
    const owned = await getOwnedActiveBooking(req);
    if (!owned.ok) {
      return NextResponse.json(
        { success: false, message: owned.message },
        { status: owned.status }
      );
    }

    const { booking, rider } = owned;
    if (isRentToOwnBooking(booking)) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Rent to Own has no ride-end OTP. Keep the scooter and pay ₹300 GST included each day. After the last day, ownership transfers to you.",
        },
        { status: 400 }
      );
    }
    const pending = Number(booking.pendingAmount || 0);

    if (booking.rideStatus !== "In Ride") {
      return NextResponse.json(
        {
          success: false,
          message: "Start the ride first, then swipe Ride end when you return to the yard.",
        },
        { status: 400 }
      );
    }

    if (pending > 0.009 && !isPeriodicRental(booking)) {
      return NextResponse.json(
        {
          success: false,
          message: `Pay remaining ₹${pending.toFixed(2)} before ride end OTP is issued.`,
        },
        { status: 400 }
      );
    }

    const existing = String(booking.rideEndOTP || "").trim();
    const expired = isOtpExpired(booking.rideEndOTPExpiry);
    const rideEndOTP = !expired && existing ? existing : generateSixDigitOtp();
    const requestedAt = new Date();
    const recordedReturnAt = booking.rideEndRequestedAt
      ? new Date(booking.rideEndRequestedAt)
      : booking.riderReturnedAt
        ? new Date(booking.riderReturnedAt)
        : requestedAt;
    const returnTiming = rideReturnTiming(booking, recordedReturnAt);
    const hasRideStartEvidence = await BatteryEvidence.exists({
      bookingId: String(booking.bookingId || "").toUpperCase(),
      stage: "RIDE_START",
      isDeleted: { $ne: true },
    });
    booking.rideEndOTP = rideEndOTP;
    booking.rideEndOTPExpiry =
      !expired && booking.rideEndOTPExpiry ? booking.rideEndOTPExpiry : rideEndOtpExpiry();
    booking.rideEndOTPVerified = false;
    booking.rideEndRequestedAt = recordedReturnAt;
    booking.riderReturnedAt = recordedReturnAt;
    booking.lateReturnMinutes = returnTiming.lateReturnMinutes;
    booking.lateReturnReviewRequired = returnTiming.lateReturnReviewRequired;
    booking.rideStartEvidenceMissingAtReturn = !hasRideStartEvidence;
    booking.rideStartEvidenceMissingNotedAt = !hasRideStartEvidence ? requestedAt : undefined;
    await booking.save();

    void writeAudit({
      actor: "Rider",
      action: "RIDER_SWIPE_END",
      entity: "Booking",
      entityId: booking.bookingId,
      riderId: rider.riderId,
      bookingId: booking.bookingId,
      detail: `Rider first swiped Ride end at ${recordedReturnAt.toISOString()}. ${returnTiming.lateReturnReviewRequired ? `${returnTiming.lateReturnMinutes} minutes after the expected return; staff review required, no fee auto-applied.` : "No recorded schedule overrun."} ${hasRideStartEvidence ? "Start evidence is present." : "Start battery photos are missing; yard return evidence must be recorded."} Ride end OTP issued for the yard.`,
    });

    try {
      await notifyBookingPayment({
        bookingId: booking.bookingId,
        riderName: String(booking.userName || rider.fullName || ""),
        riderPhone: String(booking.userPhone || rider.phone || ""),
        riderEmail: String(booking.userEmail || rider.email || ""),
        amount: Number(booking.receivedAmount || 0),
        pendingAmount: 0,
        paymentStatus: String(booking.paymentStatus || "Paid"),
        rideEndOTP,
        paymentMethod: "Razorpay",
      });
    } catch (notifyError) {
      console.error("RIDE END OTP NOTIFY ERROR:", notifyError);
    }

    return NextResponse.json({
      success: true,
      message: "Ride end OTP is ready. Tell this to the yard to return the scooter.",
      rideEndOTP,
      rideStatus: booking.rideStatus,
      riderReturnedAt: booking.riderReturnedAt,
      data: booking,
    });
  } catch (error) {
    console.error("RIDER END RIDE ERROR:", error);
    return NextResponse.json(
      { success: false, message: "Unable to issue ride end OTP." },
      { status: 500 }
    );
  }
}
