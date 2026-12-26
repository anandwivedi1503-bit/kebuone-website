import type mongoose from "mongoose";

import { nextSeqId } from "@/lib/nextSeqId";
import Booking from "@/models/Booking";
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
  securityDepositCarried?: number;
  refundAmount?: number;
  securityDepositRefunded?: boolean;
  securityDepositRefundRequestId?: string;
  save?: (opts?: { session?: mongoose.ClientSession }) => Promise<unknown>;
};

export async function queueDepositRefundIfEligible(
  booking: BookingDoc,
  session?: mongoose.ClientSession | null
) {
  const cancelledCarry = booking.rideStatus === "Cancelled" && Number(booking.securityDepositCarried || 0) > 0;
  if (String(booking.rideStatus || "") !== "Completed" && !cancelledCarry) {
    return false;
  }
  if (String((booking as { rentalMode?: string }).rentalMode || "") === "Rent To Own") {
    return false;
  }
  if ((booking as { ownershipTransferred?: boolean }).ownershipTransferred) {
    return false;
  }
  if (Number(booking.pendingAmount || 0) > 0 && !cancelledCarry) {
    return false;
  }
  const refundableAmount = getHeldSecurityDeposit(booking);
  if (refundableAmount <= 0) {
    return false;
  }

  const bookingId = String(booking.bookingId || "").trim();
  if (!bookingId) return false;

  const existingFilter = existingDepositRefundFilter(bookingId);
  const existingRefund = session
    ? await Refund.findOne(existingFilter).session(session)
    : await Refund.findOne(existingFilter);

  const sessionOptions = session ? { session } : {};
  const linkedRefundId = String(booking.securityDepositRefundRequestId || "").trim();

  if (existingRefund) {
    const existingRefundId = String(existingRefund.refundId || "").trim();
    if (existingRefundId && existingRefundId !== linkedRefundId) {
      await Booking.updateOne(
        { bookingId },
        { $set: { securityDepositRefundRequestId: existingRefundId } },
        sessionOptions
      );
      booking.securityDepositRefundRequestId = existingRefundId;
    }
    return false;
  }

  const terminalStatuses = new Set(["REJECTED", "FAILED"]);
  let refundId = linkedRefundId;
  if (refundId) {
    const previousRefund = session
      ? await Refund.findOne({ refundId, bookingId }).session(session)
      : await Refund.findOne({ refundId, bookingId });
    if (previousRefund && !terminalStatuses.has(String(previousRefund.refundStatus || "").toUpperCase())) {
      return false;
    }
    if (previousRefund) refundId = "";
    // If the marker points to no row, reuse it to recover a queue interrupted after its claim.
  }

  if (!refundId) {
    refundId = await nextSeqId("RF", "refundSequence", 8, session);
  }

  const claimableMarkers: Array<Record<string, unknown>> = [
    { securityDepositRefundRequestId: { $exists: false } },
    { securityDepositRefundRequestId: null },
    { securityDepositRefundRequestId: "" },
  ];
  if (linkedRefundId) {
    claimableMarkers.push({ securityDepositRefundRequestId: linkedRefundId });
  }

  const claimedBooking = await Booking.findOneAndUpdate(
    { bookingId, $or: claimableMarkers },
    { $set: { securityDepositRefundRequestId: refundId } },
    { new: true, ...sessionOptions }
  );
  if (!claimedBooking) return false;
  booking.securityDepositRefundRequestId = refundId;

  try {
    const row = {
      refundId,
      bookingId,
      riderId: booking.riderId,
      amount: refundableAmount,
      refundStatus: "PENDING",
      refundSource: "Security Deposit",
      remarks: "Security deposit refund pending admin approval",
    };
    if (session) {
      await Refund.create([row], { session });
    } else {
      await Refund.create(row);
    }
  } catch (error) {
    const duplicateKey =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      Number((error as { code?: unknown }).code) === 11000;

    if (duplicateKey && !session) {
      const competingRefund = await Refund.findOne({ refundId, bookingId });
      if (
        competingRefund &&
        String(competingRefund.refundSource || "") === "Security Deposit" &&
        !terminalStatuses.has(String(competingRefund.refundStatus || "").toUpperCase())
      ) {
        return false;
      }
      await Booking.updateOne(
        { bookingId, securityDepositRefundRequestId: refundId },
        { $set: { securityDepositRefundRequestId: "" } }
      );
      booking.securityDepositRefundRequestId = "";
    } else if (!session) {
      await Booking.updateOne(
        { bookingId, securityDepositRefundRequestId: refundId },
        { $set: { securityDepositRefundRequestId: "" } }
      );
      booking.securityDepositRefundRequestId = "";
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
