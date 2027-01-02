import { NextResponse } from "next/server";

import { bookingBelongsToRiderFilter } from "@/lib/findBookingRider";
import { connectDB } from "@/lib/mongodb";
import { NOT_DELETED_FILTER } from "@/lib/notDeleted";
import { isUnpaidReserveTimedOut } from "@/lib/bookingReserveTimeout";
import { firebaseUserOwnsRider, getVerifiedFirebaseUser } from "@/lib/requestAuth";
import Booking from "@/models/Booking";
import Rider from "@/models/Rider";

export const runtime = "nodejs";

type PaymentPreference = "CASH_AT_YARD" | "RAZORPAY";

export async function POST(req: Request) {
  try {
    const firebaseUser = await getVerifiedFirebaseUser(req);
    if (!firebaseUser) {
      return NextResponse.json({ success: false, message: "Sign in required." }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const bookingId = String(body.bookingId || "").trim().toUpperCase();
    const preference = String(body.preference || "").trim().toUpperCase() as PaymentPreference;
    if (!/^[A-Z0-9_-]{3,60}$/.test(bookingId) || !["CASH_AT_YARD", "RAZORPAY"].includes(preference)) {
      return NextResponse.json({ success: false, message: "Choose a valid booking and payment method." }, { status: 400 });
    }

    await connectDB();
    const riderLookups: Array<Record<string, string>> = [{ firebaseUid: firebaseUser.uid }];
    if (firebaseUser.phone) riderLookups.push({ phone: firebaseUser.phone });
    const rider = await Rider.findOne({ $and: [NOT_DELETED_FILTER, { $or: riderLookups }] });
    if (!rider || !firebaseUserOwnsRider(firebaseUser, rider)) {
      return NextResponse.json({ success: false, message: "Rider account not found." }, { status: 404 });
    }

    const ownedBookingFilter = {
      $and: [
        bookingBelongsToRiderFilter(rider),
        NOT_DELETED_FILTER,
        { bookingId, isLegacyDemo: { $ne: true } },
      ],
    };
    const booking = await Booking.findOne(ownedBookingFilter);
    if (!booking) {
      return NextResponse.json({ success: false, message: "Booking not found for this rider." }, { status: 404 });
    }
    if (["Completed", "Cancelled"].includes(String(booking.rideStatus || ""))) {
      return NextResponse.json({ success: false, message: "This booking is closed, so its payment choice cannot be changed." }, { status: 409 });
    }

    if (preference === "CASH_AT_YARD") {
      const scheduledDue = Number(booking.pendingAmount || 0);
      if (scheduledDue <= 0.009) {
        return NextResponse.json({ success: false, message: "There is no remaining booking balance to pay." }, { status: 409 });
      }
      if (isUnpaidReserveTimedOut(booking.toObject())) {
        return NextResponse.json({
          success: false,
          message: "This scooter hold has expired. Refresh Book EV and reserve an available scooter again before requesting yard cash.",
        }, { status: 409 });
      }
      const cashAtYardRequestedAt = booking.cashAtYardRequestedAt || new Date();
      const updated = await Booking.findOneAndUpdate(
        {
          ...ownedBookingFilter,
          pendingAmount: { $gt: 0.009 },
          rideStatus: { $nin: ["Completed", "Cancelled"] },
        },
        { $set: { cashAtYardRequestedAt } },
        { new: true },
      ).select("bookingId pendingAmount cashAtYardRequestedAt").lean() as {
        bookingId?: string;
        pendingAmount?: number;
        cashAtYardRequestedAt?: Date;
      } | null;
      if (!updated) {
        return NextResponse.json({ success: false, message: "The balance changed. Refresh the booking and try again." }, { status: 409 });
      }
      return NextResponse.json({
        success: true,
        preference,
        bookingId: updated.bookingId,
        pendingAmount: updated.pendingAmount,
        scheduledDue,
        cashAtYardRequestedAt: updated.cashAtYardRequestedAt,
        message: "Cash at yard selected. The scooter is held for 30 minutes so a yard manager can record the actual amount received. Pickup OTP depends on the selected deposit being funded.",
      });
    }

    const updated = await Booking.findOneAndUpdate(
      { ...ownedBookingFilter, rideStatus: { $nin: ["Completed", "Cancelled"] } },
      { $unset: { cashAtYardRequestedAt: 1 } },
      { new: true },
    ).select("bookingId pendingAmount").lean() as {
      bookingId?: string;
      pendingAmount?: number;
    } | null;
    if (!updated) {
      return NextResponse.json({ success: false, message: "This booking is closed, so its payment choice cannot be changed." }, { status: 409 });
    }
    return NextResponse.json({
      success: true,
      preference,
      bookingId: updated.bookingId,
      pendingAmount: updated.pendingAmount,
      message: "Razorpay selected. Continue to the secure online checkout.",
    });
  } catch (error) {
    console.error("CASH PAYMENT PREFERENCE ERROR:", error);
    return NextResponse.json({ success: false, message: "Unable to save the payment choice. Please try again." }, { status: 500 });
  }
}
