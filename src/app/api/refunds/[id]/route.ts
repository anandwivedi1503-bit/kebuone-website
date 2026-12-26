import { denyStaffDeletes, requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Refund from "@/models/Refund";
import Booking from "@/models/Booking";
import Wallet from "@/models/Wallet";
import WalletTransaction from "@/models/WalletTransaction";
import Transaction from "@/models/Transaction";
import Rider from "@/models/Rider";
import mongoose from "mongoose";
import { money } from "@/lib/gst";
import { listBookingRazorpayPaymentIds } from "@/lib/razorpay/bookingRazorpayCaptures";
import { formatRazorpayError } from "@/lib/razorpay/formatRazorpayError";
import { refundRazorpayAmountForBooking } from "@/lib/razorpay/refundRazorpayPayment";
import { appendBoundedText } from "@/lib/listQuery";
import { writeAudit } from "@/lib/writeAudit";
import { denyIfBookingOutOfHub } from "@/lib/staffHubScope";
import { releaseSecurityDepositHoldOnce } from "@/lib/securityDepositHold";
import { getHeldSecurityDeposit } from "@/lib/securityDepositPolicy";
import { notifyRefundReceipt } from "@/lib/notify/refundNotify";
import { sessionCanOpen } from "@/lib/adminCan";
import { reconcileRazorpayRefund } from "@/lib/razorpay/reconcileRefund";

function isSecurityDepositRefund(refund: { refundSource?: unknown; remarks?: unknown }) {
  return (
    String(refund.refundSource || "") === "Security Deposit" ||
    /security deposit/i.test(String(refund.remarks || ""))
  );
}

/** Queue already stores the pending deposit on booking.refundAmount. */
function applySettledRefundAmount(
  booking: { refundAmount?: number },
  amount: number,
  depositRefund: boolean
) {
  const current = money(booking.refundAmount);
  const next = money(amount);
  if (depositRefund && current + 0.009 >= next) return;
  booking.refundAmount = money(current + next);
}

const idRegex = /^[A-Za-z0-9_-]{3,100}$/;

const refundStatuses = [
  "PROCESSING",
  "PENDING",
  "APPROVED",
  "REJECTED",
  "REFUNDED",
  "FAILED",
];

const allowedUpdateFields = [
  "amount",
  "gatewayTxnId",
  "refundStatus",
];

function clean(value: unknown) {
  return String(value || "").trim();
}

function isValidAmount(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 && amount <= 100000;
}

function normalizeStatus(value: unknown) {
  return clean(value).toUpperCase();
}

export async function PATCH(
  req: Request,
  {
    params,
  }: {
    params: Promise<{
      id: string;
    }>;
  }
) {

  let session: mongoose.ClientSession | null = null;

  try {

    const gate = await requireAdminDashboards(
      ...API_DASHBOARDS.refunds,
      ...API_DASHBOARDS.walletWrite
    );
    if (gate.error) return gate.error;

    await connectDB();

    session = await mongoose.startSession();

    session.startTransaction();

    const { id } = await params;

    const earlyRefund = (await Refund.findById(id)
      .select("bookingId")
      .lean()) as { bookingId?: string } | null;
    if (earlyRefund) {
      const transferred = await Booking.exists({ bookingId: earlyRefund.bookingId, depositTransferredToBookingId: { $nin: ["", null] } }).session(session);
      if (transferred) {
        await session.abortTransaction(); session.endSession();
        return NextResponse.json({ success: false, message: "This deposit was carried to a later booking." }, { status: 409 });
      }
      const hubBlock = await denyIfBookingOutOfHub(
        gate.session,
        String(earlyRefund.bookingId || "")
      );
      if (hubBlock) {
        await session.abortTransaction();
        session.endSession();
        return hubBlock;
      }
    }

    const body = await req.json();
    let refundChannel = "Wallet";
    let refundMessage = "";

    const updateData: Record<string, unknown> = {};

    const errors: string[] = [];

  for (const field of allowedUpdateFields) {
  if (body[field] !== undefined) {
    updateData[field] = body[field];
  }
}

if (Object.keys(updateData).length === 0) {

  await session.abortTransaction();
  session.endSession();

  return NextResponse.json(
    {
      success: false,
      errors: [
        "No valid refund update fields received.",
      ],
    },
    {
      status: 400,
    }
  );

}

if (updateData.amount !== undefined) {

  if (!isValidAmount(updateData.amount)) {
    errors.push(
      "Refund amount must be greater than zero."
    );
  }

  updateData.amount =
    Number(updateData.amount);

}

if (updateData.gatewayTxnId !== undefined) {

  const gatewayTxnId =
    clean(updateData.gatewayTxnId);

  if (
    gatewayTxnId &&
    !idRegex.test(gatewayTxnId)
  ) {
    errors.push(
      "Gateway transaction ID is invalid."
    );
  }

  updateData.gatewayTxnId =
    gatewayTxnId;

}

if (updateData.refundStatus !== undefined) {

  const refundStatus =
    normalizeStatus(updateData.refundStatus);

  if (
    !refundStatuses.includes(refundStatus)
  ) {
    errors.push(
      "Invalid refund status."
    );
  }

  updateData.refundStatus =
    refundStatus;

  if (refundStatus === "REFUNDED") {

    updateData.processedAt =
      new Date();

    updateData.processedBy =
      "Admin";

  }

}

if (errors.length > 0) {

  await session.abortTransaction();
  session.endSession();

  return NextResponse.json(
    {
      success: false,
      errors,
    },
    {
      status: 400,
    }
  );

}

    if (updateData.refundStatus === "REFUNDED") {

  const refund = await Refund.findById(id).session(session);

if (!refund) {

  await session.abortTransaction();
  session.endSession();

  return NextResponse.json(
    {
      success: false,
      errors: ["Refund not found."],
    },
    {
      status: 404,
    }
  );

}

const depositRefund = isSecurityDepositRefund(refund);
const canRefundsDesk =
  gate.session?.role === "super" ||
  sessionCanOpen(gate.session, "refunds") ||
  sessionCanOpen(gate.session, "support");
const canWalletDesk =
  gate.session?.role === "super" || sessionCanOpen(gate.session, "wallet");
if (!canRefundsDesk && !(canWalletDesk && depositRefund)) {
  await session.abortTransaction();
  session.endSession();
  return NextResponse.json(
    {
      success: false,
      message:
        "Wallet desk can only settle security-deposit refunds. Other refunds stay on the Refunds dashboard.",
    },
    { status: 403 }
  );
}

if (refund.refundStatus === "REFUNDED") {

  await session.abortTransaction();
  session.endSession();

  return NextResponse.json(
    {
      success: false,
      message:
        "This refund has already been processed.",
    },
    {
      status: 400,
    }
  );

 }

const booking = await Booking.findOne({
  bookingId: refund.bookingId,
}).session(session);

if (!booking) {

  await session.abortTransaction();
  session.endSession();

  return NextResponse.json(
    {
      success: false,
      message: "Booking not found.",
    },
    {
      status: 404,
    }
  );

}

const isDepositRefund = depositRefund;

const priorRefunded = money(
  (
    await Refund.find({
      bookingId: refund.bookingId,
      refundStatus: "REFUNDED",
      _id: { $ne: refund._id },
    }).session(session)
  ).reduce((sum, row) => sum + Number(row.amount || 0), 0)
);

const refundCap = isDepositRefund
  ? getHeldSecurityDeposit(booking)
  : money(Number(booking.receivedAmount || 0) - priorRefunded);

if (Number(refund.amount) > refundCap + 0.009) {
  await session.abortTransaction();
  session.endSession();

  return NextResponse.json(
    {
      success: false,
      message: isDepositRefund
        ? "Refund amount exceeds security deposit."
        : "Refund amount exceeds the amount received on this booking.",
    },
    {
      status: 400,
    }
  );
}

const rider = await Rider.findOne({
  riderId: booking.riderId,
}).session(session);

if (!rider) {

  await session.abortTransaction();
  session.endSession();

  return NextResponse.json(
    {
      success: false,
      message: "Rider not found.",
    },
    {
      status: 404,
    }
  );

}

let sendToRazorpay = body.sendToRazorpay !== false;
const depositOrigin = isDepositRefund && booking.depositOriginBookingId
  ? await Booking.findOne({ bookingId: booking.depositOriginBookingId }).session(session)
  : booking;
const paymentId = String(depositOrigin?.razorpayPaymentId || "");
let gatewayId = String(refund.razorpayRefundId || "").trim();
type ExistingGatewayRefund = {
  id?: unknown;
  paymentId?: unknown;
  amount?: unknown;
  status?: unknown;
};
const existingGatewayRefunds =
  (refund as unknown as { razorpayRefunds?: ExistingGatewayRefund[] })
    .razorpayRefunds || [];
if (
  !sendToRazorpay &&
  existingGatewayRefunds.some((item) =>
    ["pending", "processed"].includes(String(item.status || "").toLowerCase())
  )
) {
  await session.abortTransaction();
  session.endSession();
  session = null;
  return NextResponse.json(
    {
      success: false,
      message:
        "This refund already has a pending or processed Razorpay transfer. Wallet credit is blocked to prevent paying the rider twice. Reconcile the listed gateway refund IDs first.",
    },
    { status: 409 }
  );
}
const captureIds = await listBookingRazorpayPaymentIds(
  String(depositOrigin?.bookingId || refund.bookingId),
  paymentId
);
let walletFallbackReason = "";

if (sendToRazorpay && !gatewayId && captureIds.length === 0) {
  sendToRazorpay = false;
  walletFallbackReason =
    "No Razorpay capture (pay_ id) on this booking — credited the rider wallet.";
  updateData.paymentGateway = "Wallet";
}
refundChannel = sendToRazorpay ? "Razorpay" : "Wallet";
refundMessage = sendToRazorpay
  ? "Refund sent via Razorpay to the original payment."
  : walletFallbackReason || "Refund credited to the rider wallet.";

if (sendToRazorpay) {

  await session.abortTransaction();
  session.endSession();
  session = null;

  let claimedForFailedRetry = false;
  const previousGatewayRefunds = existingGatewayRefunds.map((item) => ({
    status: String(item.status || "pending").toLowerCase(),
  }));
  if (
    gatewayId &&
    previousGatewayRefunds.length > 0 &&
    previousGatewayRefunds.every((item) => item.status === "failed")
  ) {
    const retryClaim = await Refund.findOneAndUpdate(
      {
        _id: refund._id,
        refundStatus: "FAILED",
        $or: [
          { razorpayRefundClaimedAt: null },
          { razorpayRefundClaimedAt: { $lt: new Date(Date.now() - 10 * 60 * 1000) } },
        ],
      },
      {
        $set: {
          refundStatus: "PROCESSING",
          razorpayRefundClaimedAt: new Date(),
          razorpayRefundId: "",
          razorpayRefunds: [],
          gatewayTxnId: "",
          failureReason: "",
        },
      },
      { new: true }
    );
    if (!retryClaim) {
      return NextResponse.json(
        { success: false, message: "This refund retry is already in progress." },
        { status: 409 }
      );
    }
    gatewayId = "";
    claimedForFailedRetry = true;
  }

  if (!gatewayId && !claimedForFailedRetry) {
    const staleClaimBefore = new Date(Date.now() - 10 * 60 * 1000);
    const claimed = await Refund.findOneAndUpdate(
      {
        _id: refund._id,
        refundStatus: { $in: ["PENDING", "APPROVED", "PROCESSING"] },
        $and: [
          {
            $or: [
              { razorpayRefundId: { $exists: false } },
              { razorpayRefundId: "" },
            ],
          },
          {
            $or: [
              { razorpayRefundClaimedAt: null },
              { razorpayRefundClaimedAt: { $lt: staleClaimBefore } },
            ],
          },
        ],
      },
      { $set: { refundStatus: "PROCESSING", razorpayRefundClaimedAt: new Date() } },
      { new: true }
    );
    if (!claimed) {
      const live = await Refund.findById(id);
      return NextResponse.json(
        {
          success: false,
          message:
            live?.refundStatus === "REFUNDED"
              ? "This refund has already been processed."
              : "This refund is already being sent or is awaiting Razorpay confirmation.",
        },
        { status: live?.refundStatus === "REFUNDED" ? 400 : 409 }
      );
    }
  }

  try {
    let gatewayRefunds: Array<{
      id: string;
      paymentId: string;
      amount: number;
      status: "pending" | "processed" | "failed";
    }> = [];

    if (!gatewayId) {
      const razorpayRefund = await refundRazorpayAmountForBooking(
        String(refund.bookingId),
        Number(refund.amount),
        paymentId,
        async (gatewayRefund) => {
          await Refund.updateOne(
            { _id: id },
            {
              $set: {
                razorpayRefundId: gatewayRefund.id,
                paymentGateway: "Razorpay",
                refundStatus: "PROCESSING",
              },
              $addToSet: { razorpayRefunds: gatewayRefund },
            }
          );
        }
      );
      if (razorpayRefund.refunded <= 0.009) {
        await Refund.updateOne(
          { _id: id, refundStatus: { $in: ["PROCESSING", "PENDING", "APPROVED"] } },
          {
            $set: { refundStatus: "APPROVED" },
            $unset: { razorpayRefundClaimedAt: "" },
          }
        );
        return NextResponse.json(
          {
            success: false,
            suggestWallet: true,
            message:
              "No refundable Razorpay capture on this booking (often cash or wallet-only). Use “Credit wallet” to complete this refund.",
          },
          { status: 409 }
        );
      }
      gatewayId = razorpayRefund.ids[0] || razorpayRefund.lastPaymentId;
      gatewayRefunds = razorpayRefund.refunds;
      updateData.razorpayRefundId = gatewayId;
      updateData.gatewayTxnId = (razorpayRefund.ids.join(",") || gatewayId).slice(0, 100);
      updateData.paymentGateway = "Razorpay";
    } else {
      gatewayRefunds = existingGatewayRefunds.map((item) => ({
        id: String(item.id || ""),
        paymentId: String(item.paymentId || ""),
        amount: Number(item.amount || 0),
        status: String(item.status || "pending").toLowerCase() as "pending" | "processed" | "failed",
      }));
      if (gatewayRefunds.length === 0) {
        gatewayRefunds = [{
          id: gatewayId,
          paymentId: "",
          amount: Number(refund.amount || 0),
          status: "pending",
        }];
      }
      updateData.razorpayRefundId = gatewayId;
      updateData.gatewayTxnId = gatewayRefunds.map((item) => item.id).join(",").slice(0, 100);
      updateData.paymentGateway = "Razorpay";
    }

    if (gatewayRefunds.length === 0) {
      throw new Error("Razorpay did not return any refund IDs. Check the gateway before retrying.");
    }

    await Refund.updateOne(
      { _id: id },
      {
        $set: {
          razorpayRefundId: gatewayRefunds[0].id,
          razorpayRefunds: gatewayRefunds,
          gatewayTxnId: updateData.gatewayTxnId,
          paymentGateway: "Razorpay",
          refundStatus: "PROCESSING",
          failureReason: "",
        },
        $unset: { razorpayRefundClaimedAt: "" },
      }
    );

    const reconciliation = await reconcileRazorpayRefund({ refundDocumentId: id });
    const updated = (await Refund.findById(id).lean()) as unknown as {
      refundStatus?: string;
      failureReason?: string;
      refundId?: string;
      bookingId?: string;
      riderId?: string;
      amount?: number;
      paymentGateway?: string;
      gatewayTxnId?: string;
      razorpayRefundId?: string;
      processedAt?: Date;
    } | null;
    const status = String(updated?.refundStatus || reconciliation.status);
    const message = status === "REFUNDED"
      ? "Razorpay confirmed the refund. The booking and deposit records are updated."
      : status === "FAILED"
        ? String(updated?.failureReason || "Razorpay could not complete this refund. Reconcile its gateway IDs before retrying.")
        : "Razorpay accepted the refund request. It remains processing until the gateway confirms the funds were returned.";

    return NextResponse.json(
      {
        success: status !== "FAILED",
        data: updated,
        channel: "Razorpay",
        message,
        pendingGatewayConfirmation: status === "PROCESSING",
      },
      { status: status === "FAILED" ? 409 : status === "REFUNDED" ? 200 : 202 }
    );
  } catch (error) {
    console.error("RAZORPAY REFUND ERROR:", error);
    const detail = formatRazorpayError(error);
    const suggestWallet =
      /no razorpay|no refundable|not captured|invalid id|does not exist|already refunded/i.test(
        detail
      );
    const liveRefund = (await Refund.findById(id)
      .select("razorpayRefundId razorpayRefunds")
      .lean()) as unknown as {
        razorpayRefundId?: string;
        razorpayRefunds?: ExistingGatewayRefund[];
      } | null;
    const gatewayRequestExists = Boolean(
      liveRefund?.razorpayRefundId || liveRefund?.razorpayRefunds?.length
    );
    await Refund.updateOne(
      { _id: id, refundStatus: { $in: ["PROCESSING", "PENDING", "APPROVED"] } },
      {
        $set: {
          refundStatus: gatewayRequestExists ? "PROCESSING" : "APPROVED",
          failureReason: detail.slice(0, 400),
        },
        $unset: { razorpayRefundClaimedAt: "" },
      }
    );
    return NextResponse.json(
      {
        success: false,
        suggestWallet: suggestWallet && !gatewayRequestExists,
        message: gatewayRequestExists
          ? `A Razorpay refund ID was already returned before this error (${detail}). The request remains PROCESSING; reconcile its status before retrying or using wallet credit.`
          : `Razorpay could not refund this payment (${detail}). Status stays Approved — retry Razorpay, or use Credit wallet for cash/offline.`,
      },
      { status: 502 }
    );
  }
} else {

applySettledRefundAmount(booking, Number(refund.amount), isDepositRefund);

if (isDepositRefund) {
  await releaseSecurityDepositHoldOnce(
    booking,
    session,
    "Hold released with wallet deposit refund"
  );
  booking.securityDepositHeld = 0;
  booking.securityDepositRefunded = true;
}

booking.remarks = appendBoundedText(
  booking.remarks,
  `${walletFallbackReason || "Refund Completed"}\nRefund ID : ${refund.refundId}\nAmount : ₹${refund.amount}`
);

await booking.save({
  session,
});

if (isDepositRefund) {
  await Rider.findOneAndUpdate(
    {
      riderId: booking.riderId,
    },
    {
      securityDeposit: 0,
    },
    {
      session,
    }
  );
}

let wallet = await Wallet.findOne({
  riderId: booking.riderId,
}).session(session);

if (!wallet) {
  const phone = String(rider.phone || booking.userPhone || "")
    .replace(/\D/g, "")
    .slice(-10);
  if (!/^[6-9]\d{9}$/.test(phone)) {
    await session.abortTransaction();
    session.endSession();
    return NextResponse.json(
      {
        success: false,
        message: "Cannot create a wallet for this rider because the phone number is missing.",
      },
      { status: 400 }
    );
  }
  try {
    const [created] = await Wallet.create(
      [
        {
          riderId: String(booking.riderId || ""),
          userId: rider._id,
          userName: String(rider.fullName || booking.userName || ""),
          phone,
          balance: 0,
          securityDepositHold: 0,
          freezeAmount: 0,
          totalRecharge: 0,
          totalSpent: 0,
          totalRefund: 0,
          status: "Active",
          adminBlocked: false,
          isDeleted: false,
          updatedBy: "Refund",
        },
      ],
      { session }
    );
    wallet = created;
  } catch {
    wallet = await Wallet.findOne({
      riderId: booking.riderId,
    }).session(session);
  }
}

if (!wallet) {

  await session.abortTransaction();
  session.endSession();

  return NextResponse.json(
    {
      success: false,
      message: "Could not create a rider wallet for this refund. Try again.",
    },
    {
      status: 500,
    }
  );

}

const existingWalletRefund =
  await WalletTransaction.findOne({
    transactionId: `WR-${refund.refundId}`,
  }).session(session);

if (!existingWalletRefund) {
  wallet.balance += Number(refund.amount);
  wallet.totalRefund += Number(refund.amount);
  await wallet.save({
    session,
  });

  await WalletTransaction.create(
    [
      {
        transactionId: `WR-${refund.refundId}`,

        riderId: booking.riderId,

        userId: booking.userId,

        userName: booking.userName,

        amount: refund.amount,

        transactionType: "Refund",

        paymentMethod: "Wallet",

        bookingId: booking.bookingId,

        balanceAfter: wallet.balance,

        remarks: isDepositRefund
          ? "Security Deposit Refunded"
          : "Booking cancellation refund",

        status: "Success",
      },
    ],
    {
      session,
    }
  );
}

const existingRefundTransaction =
  await Transaction.findOne({
    transactionId: `RF-${refund.refundId}`,
  }).session(session);

if (!existingRefundTransaction) {
  const invoiceNumber = `INV-RF-${refund.refundId}`;
  await Transaction.create(
    [
      {
        transactionId: `RF-${refund.refundId}`,
        bookingId: booking.bookingId,
        userId: String(booking.userId),
        userName: booking.userName,
        amount: refund.amount,
        paymentMethod: "Wallet",
        transactionType: "Refund",
        status: "Success",
        refundStatus: "Completed",
        invoiceNumber,
        invoiceGenerated: true,
        remarks: walletFallbackReason || "Wallet refund",
        transactionSource: "Admin Panel",
      },
    ],
    { session }
  );
}
}

    }

    const updatedRefund =
  await Refund.findByIdAndUpdate(
    id,
    updateData,
    {
      new: true,
      runValidators: true,
      session,
    }
  );

if (!updatedRefund) {

  await session.abortTransaction();
  session.endSession();

  return NextResponse.json(
    {
      success: false,
      errors: ["Refund not found."],
    },
    {
      status: 404,
    }
  );

}

await session.commitTransaction();
session.endSession();

void writeAudit({
  actor: "Admin",
  action: String(updateData.refundStatus || "REFUND_UPDATED"),
  entity: "Refund",
  entityId: String(updatedRefund.refundId || id),
  riderId: String(updatedRefund.riderId || ""),
  bookingId: String(updatedRefund.bookingId || ""),
  detail: refundMessage || refundChannel,
});

let notifyResult = { email: false, sms: false };
if (
  updatedRefund.refundStatus === "REFUNDED" &&
  body.notifyRider !== false
) {
  const riderForNotify = (await Rider.findOne({
    riderId: updatedRefund.riderId,
  }).lean()) as {
    fullName?: string;
    phone?: string;
    email?: string;
  } | null;
  const bookingForNotify = (await Booking.findOne({
    bookingId: updatedRefund.bookingId,
  }).lean()) as {
    userName?: string;
    userPhone?: string;
    userEmail?: string;
  } | null;
  const deposit =
    String(updatedRefund.refundSource || "").includes("Security") ||
    /security deposit/i.test(String(updatedRefund.remarks || ""));
  notifyResult = await notifyRefundReceipt({
    refundId: String(updatedRefund.refundId),
    bookingId: String(updatedRefund.bookingId),
    riderName: String(
      riderForNotify?.fullName || bookingForNotify?.userName || ""
    ),
    riderPhone: String(
      riderForNotify?.phone || bookingForNotify?.userPhone || ""
    )
      .replace(/\D/g, "")
      .slice(-10),
    riderEmail: String(riderForNotify?.email || bookingForNotify?.userEmail || ""),
    amount: Number(updatedRefund.amount),
    paymentGateway: String(updatedRefund.paymentGateway || refundChannel),
    gatewayTxnId: String(updatedRefund.gatewayTxnId || ""),
    razorpayRefundId: String(updatedRefund.razorpayRefundId || ""),
    isSecurityDeposit: deposit,
  });
}

return NextResponse.json({
  success: true,
  data: updatedRefund,
  channel: refundChannel,
  message: refundMessage || undefined,
  notify: notifyResult,
});

} catch (error) {

  if (session) {
    try {
      await session.abortTransaction();
    } catch {}

    session.endSession();
  }

  return NextResponse.json(
    {
      success: false,
      error: String(error),
    },
    {
      status: 500,
    }
  );

}
    }

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
        const gate = await requireAdminDashboards(...API_DASHBOARDS.refunds);
    if (gate.error) return gate.error;
    const blockedDelete = await denyStaffDeletes();
    if (blockedDelete) return blockedDelete;

    await connectDB();

    const { id } = await params;

const refund = await Refund.findById(id);
if (refund?.refundStatus === "REJECTED") {
  return NextResponse.json(
    {
      success: false,
      message:
        "Rejected refunds cannot be approved.",
    },
    { status: 400 }
  );
}

if (!refund) {
  return NextResponse.json(
    {
      success: false,
      message: "Refund not found.",
    },
    { status: 404 }
  );
}

if (refund.refundStatus === "REFUNDED") {
  return NextResponse.json(
    {
      success: false,
      message: "Completed refunds cannot be deleted.",
    },
    { status: 400 }
  );
}

await Refund.findByIdAndDelete(id);

return NextResponse.json({
  success: true,
  message: "Refund deleted successfully",
});
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: String(error),
      },
      { status: 500 }
    );
  }
}
