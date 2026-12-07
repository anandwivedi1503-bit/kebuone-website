import type mongoose from "mongoose";

import { nextSeqId } from "@/lib/nextSeqId";
import Refund from "@/models/Refund";
import { getHeldSecurityDeposit } from "@/lib/securityDepositPolicy";

/** Ticket/cancel refunds do not block deposit queue; legacy deposit rows still match. */
export function existingDepositRefundFilter(bookingId: string) {
  return {
    bookingId,
    refundStatus: { $nin: ["REJECTED", "FAILED"] },
    $or: [
      { refundSource: "Security Deposit" },
      { remarks: /security deposit/i },
    ],
  };
}

type BookingDoc = {
  bookingId: string;
  riderId?: string;
  rideStatus?: string;
  pendingAmount?: number;
  securityDeposit?: number;
  securityDepositHeld?: number;
  refundAmount?: number;
  securityDepositRefunded?: boolean;
  save?: (opts?: { session?: mongoose.ClientSession }) => Promise<unknown>;
};

export async function queueDepositRefundIfEligible(
  booking: BookingDoc,
  session?: mongoose.ClientSession | null
) {
  if (String(booking.rideStatus || "") !== "Completed") {
    return false;
  }
  if (String((booking as { rentalMode?: string }).rentalMode || "") === "Rent To Own") {
    return false;
  }
  if ((booking as { ownershipTransferred?: boolean }).ownershipTransferred) {
    return false;
  }
  if (Number(booking.pendingAmount || 0) > 0) {
    return false;
  }
  const refundableAmount = getHeldSecurityDeposit(booking);
  if (refundableAmount <= 0) {
    return false;
  }

  const existingFilter = existingDepositRefundFilter(booking.bookingId);
  const existingRefund = session
    ? await Refund.findOne(existingFilter).session(session)
    : await Refund.findOne(existingFilter);

  if (existingRefund) {
    return false;
  }

  const refundId = await nextSeqId("RF", "refundSequence", 8, session);

  try {
    if (session) {
      await Refund.create(
        [
          {
            refundId,
            bookingId: booking.bookingId,
            riderId: booking.riderId,
            amount: refundableAmount,
            refundStatus: "PENDING",
            refundSource: "Security Deposit",
            remarks: "Security deposit refund pending admin approval",
          },
        ],
        { session }
      );
    } else {
      await Refund.create({
        refundId,
        bookingId: booking.bookingId,
        riderId: booking.riderId,
        amount: refundableAmount,
        refundStatus: "PENDING",
        refundSource: "Security Deposit",
        remarks: "Security deposit refund pending admin approval",
      });
    }
  } catch (error) {
    if (
      typeof error === "object" &&
      error &&
      "code" in error &&
      Number((error as { code?: unknown }).code) === 11000
    ) {
      return false;
    }
    throw error;
  }
  booking.refundAmount = refundableAmount;
  booking.securityDepositRefunded = false;
  if (typeof booking.save === "function") {
    await booking.save(session ? { session } : {});
  }
  return true;
}
