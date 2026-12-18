import { generateSixDigitOtp, isOtpExpired, pickupOtpExpiry } from "@/lib/otp";
import { hasPickupPaymentMinimum } from "@/lib/pickupPaymentRule";
import { isPeriodicRental } from "@/lib/rentalPaymentSchedule";

type BookingLike = {
  rideStatus?: string;
  paymentStatus?: string;
  pendingAmount?: number;
  receivedAmount?: number;
  paymentDue?: number;
  rateApplied?: number;
  totalAmount?: number;
  gstAmount?: number;
  securityDeposit?: number;
  rentalMode?: string;
  rentalPaymentMode?: string;
  pickupOTP?: string;
  pickupOTPExpiry?: Date | string | null;
  pickupOTPVerified?: boolean;
  rideEndOTP?: string;
  rideEndOTPExpiry?: Date | string | null;
};

export function isBookingStillPayable(booking: BookingLike) {
  const ride = String(booking.rideStatus || "");
  if (ride === "Cancelled" || (ride === "Completed" && !isPeriodicRental(booking))) {
    return false;
  }
  if (booking.paymentStatus === "Paid" || Number(booking.pendingAmount) <= 0) {
    return false;
  }
  return true;
}

export function nextPaymentProgress(
  booking: BookingLike,
  receivedAmount: number,
  pendingAmount: number
) {
  const ride = String(booking.rideStatus || "");
  const inRide = ride === "In Ride";
  const completed = ride === "Completed";
  const paymentStatus = pendingAmount <= 0 ? "Paid" : "Partial";
  const paymentSnapshot = {
    ...booking,
    receivedAmount,
    pendingAmount,
  };
  const pickupReady = hasPickupPaymentMinimum(paymentSnapshot, receivedAmount);
  const rideStatus =
    inRide || completed
      ? ride
      : pickupReady
        ? "Ready For Pickup"
        : receivedAmount > 0
          ? "Booked"
          : ride;

  const bookingPatch: Record<string, unknown> = {
    receivedAmount,
    pendingAmount,
    paymentStatus,
    rideStatus,
  };

  let pickupOTP: string | undefined;
  // All rentals issue pickup OTP only after the server pickup threshold is met.
  // For regular rentals this is rent plus deposit; the first free ride needs its deposit.
  if (!completed && !inRide && !booking.pickupOTPVerified && pickupReady) {
    const existing = String(booking.pickupOTP || "").trim();
    const reusable = Boolean(
      existing &&
        booking.pickupOTPExpiry &&
        !isOtpExpired(booking.pickupOTPExpiry)
    );
    const otp = reusable ? existing : generateSixDigitOtp();
    pickupOTP = otp;
    bookingPatch.pickupOTP = otp;
    bookingPatch.pickupOTPExpiry = reusable
      ? booking.pickupOTPExpiry
      : pickupOtpExpiry();
  } else if (!completed && !inRide && !booking.pickupOTPVerified) {
    bookingPatch.pickupOTP = "";
    bookingPatch.pickupOTPExpiry = null;
  }

  let rideEndOTP: string | undefined;

  const vehicleStatus = completed
    ? null
    : inRide
      ? "In Ride"
      : pickupReady
        ? "Ready For Pickup"
        : "Booked";

  const unlockedForPickup = Boolean(booking.pickupOTPVerified);

  return {
    paymentStatus,
    rideStatus,
    bookingPatch,
    pickupOTP,
    rideEndOTP,
    vehicleStatus,
    vehicleLockStatus: inRide || unlockedForPickup ? "Unlocked" : "Locked",
    updateVehicle: !completed,
    updateRiderLock: !completed && !inRide,
  };
}

export function bookingPaymentApplyFilter(
  bookingId: unknown,
  previousReceived: number,
  paidAmount: number
) {
  const receivedMatch =
    previousReceived <= 0.009
      ? {
          $or: [
            { receivedAmount: previousReceived },
            { receivedAmount: { $exists: false } },
            { receivedAmount: null },
            { receivedAmount: 0 },
          ],
        }
      : { receivedAmount: previousReceived };

  return {
    _id: bookingId,
    paymentStatus: { $ne: "Paid" },
    rideStatus: { $ne: "Cancelled" },
    $and: [
      { $or: [
        { rideStatus: { $ne: "Completed" } },
        { rideStatus: "Completed", rentalPaymentMode: { $in: ["DAILY", "PERIOD_END"] } },
      ] },
      receivedMatch,
      {
        $or: [
          { pendingAmount: { $gte: paidAmount - 0.009 } },
          { pendingAmount: { $exists: false } },
          { pendingAmount: null },
        ],
      },
    ],
  };
}
