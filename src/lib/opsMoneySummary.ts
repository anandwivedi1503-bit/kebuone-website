import Booking from "@/models/Booking";
import Refund from "@/models/Refund";
import Transaction from "@/models/Transaction";
import Wallet from "@/models/Wallet";
import Ticket from "@/models/Ticket";
import type { AdminSessionInfo } from "@/lib/adminAuth";
import { REVENUE_TRANSACTION_TYPES } from "@/lib/opsRevenue";
import { REAL_OPS_BOOKING_FILTER } from "@/lib/realOpsBookings";
import {
  applyHubScope,
  idInScopeFilter,
  resolveHubScope,
} from "@/lib/staffHubScope";

function roundMoney(value: number) {
  return Math.round(Number(value || 0) * 100) / 100;
}

export async function getOpsMoneySummary(session: AdminSessionInfo | null) {
  const notDeleted = {
    $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
  };
  const hubs = await resolveHubScope(session);
  const bookingMatch = applyHubScope({ ...notDeleted }, hubs, [
    "currentHub",
    "startHub",
  ]);
  bookingMatch.isLegacyDemo = REAL_OPS_BOOKING_FILTER.isLegacyDemo;
  bookingMatch.$and = [
    ...((bookingMatch.$and as unknown[]) || []),
    ...REAL_OPS_BOOKING_FILTER.$and,
  ];
  const visibleBookingIds = await Booking.distinct("bookingId", bookingMatch);
  const visibleRiderIds = await Booking.distinct("riderId", bookingMatch);
  const visibleTicketIds = visibleBookingIds.length
    ? await Ticket.distinct("ticketId", {
        ...notDeleted,
        bookingId: { $in: visibleBookingIds },
      })
    : [];
  const txScope = idInScopeFilter("bookingId", visibleBookingIds);
  const refundScope = {
    $or: [
      { bookingId: { $in: visibleBookingIds.length ? visibleBookingIds : ["__none__"] } },
      { ticketId: { $in: visibleTicketIds.length ? visibleTicketIds : ["__none__"] } },
    ],
  };
  const walletScope = idInScopeFilter("riderId", visibleRiderIds);

  const [bookingAgg, txnAgg, cashAgg, walletAgg, refundAgg, pendingAgg] = await Promise.all([
    Booking.aggregate([
      { $match: bookingMatch },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          received: { $sum: { $ifNull: ["$receivedAmount", 0] } },
          pending: { $sum: { $ifNull: ["$pendingAmount", 0] } },
          deposit: {
            $sum: { $ifNull: ["$securityDepositHeld", { $ifNull: ["$securityDeposit", 0] }] },
          },
          fullyPaid: { $sum: { $cond: [{ $eq: ["$paymentStatus", "Paid"] }, 1, 0] } },
          partial: { $sum: { $cond: [{ $eq: ["$paymentStatus", "Partial"] }, 1, 0] } },
          unpaid: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: ["$rideStatus", "Cancelled"] },
                    {
                      $or: [
                        { $eq: ["$paymentStatus", "Pending"] },
                        { $eq: ["$paymentStatus", "Partial"] },
                      ],
                    },
                  ],
                },
                1,
                0,
              ],
            },
          },
          pendingLive: {
            $sum: {
              $cond: [
                { $eq: ["$rideStatus", "Cancelled"] },
                0,
                { $ifNull: ["$pendingAmount", 0] },
              ],
            },
          },
        },
      },
    ]),
    Transaction.aggregate([
      {
        $match: {
          status: "Success",
          transactionType: {
            $in: [...REVENUE_TRANSACTION_TYPES],
          },
          ...notDeleted,
          ...txScope,
        },
      },
      {
        $group: {
          _id: { $ifNull: ["$paymentMethod", "Unknown"] },
          total: { $sum: { $ifNull: ["$amount", 0] } },
          gst: { $sum: { $ifNull: ["$gstAmount", 0] } },
          cgst: { $sum: { $ifNull: ["$cgstAmount", 0] } },
          sgst: { $sum: { $ifNull: ["$sgstAmount", 0] } },
          count: { $sum: 1 },
        },
      },
    ]),
    Transaction.aggregate([
      {
        $match: {
          paymentMethod: "Cash",
          status: "Success",
          transactionType: { $in: [...REVENUE_TRANSACTION_TYPES] },
          ...notDeleted,
          ...txScope,
        },
      },
      {
        $group: {
          _id: {
            $cond: [
              { $eq: ["$cashHandoverStatus", "HandedOver"] },
              "HandedOver",
              {
                $cond: [
                  {
                    $or: [
                      { $eq: ["$cashHandoverStatus", "DueToCompany"] },
                      { $eq: ["$cashHandoverStatus", "VarianceReview"] },
                      {
                        $and: [
                          { $eq: [{ $ifNull: ["$cashHandoverStatus", "None"] }, "None"] },
                          { $eq: ["$transactionType", "Booking Payment"] },
                        ],
                      },
                    ],
                  },
                  "DueToCompany",
                  "Other",
                ],
              },
            ],
          },
          total: { $sum: { $ifNull: ["$amount", 0] } },
          count: { $sum: 1 },
        },
      },
    ]),
    Wallet.aggregate([
      { $match: { ...notDeleted, ...walletScope } },
      {
        $group: {
          _id: null,
          riders: { $sum: 1 },
          credit: { $sum: { $ifNull: ["$balance", 0] } },
          hold: { $sum: { $ifNull: ["$securityDepositHold", 0] } },
        },
      },
    ]),
    Refund.aggregate([
      {
        $match: {
          $and: [
            notDeleted,
            refundScope,
          ],
        },
      },
      {
        $lookup: {
          from: "bookings",
          localField: "bookingId",
          foreignField: "bookingId",
          as: "bk",
        },
      },
      {
        $match: {
          $or: [
            { "bk.isLegacyDemo": { $ne: true }, bookingId: { $in: visibleBookingIds.length ? visibleBookingIds : ["__none__"] } },
            { ticketId: { $in: visibleTicketIds.length ? visibleTicketIds : ["__none__"] } },
          ],
        },
      },
      {
        $group: {
          _id: { $toUpper: { $ifNull: ["$refundStatus", "UNKNOWN"] } },
          total: { $sum: { $ifNull: ["$amount", 0] } },
          count: { $sum: 1 },
        },
      },
    ]),
    Transaction.aggregate([
      {
        $match: {
          status: "Pending",
          transactionType: { $in: [...REVENUE_TRANSACTION_TYPES] },
          ...notDeleted,
          ...txScope,
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: { $ifNull: ["$amount", 0] } },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const booking = bookingAgg[0] ?? {};
  const methodTotal = (name: string) =>
    roundMoney(
      Number(
        txnAgg.find((row) => String(row._id).toLowerCase() === name.toLowerCase())?.total ?? 0
      )
    );
  const due = cashAgg.find((row) => String(row._id) === "DueToCompany");
  const handed = cashAgg.find((row) => String(row._id) === "HandedOver");
  const wallet = walletAgg[0] ?? {};
  const pendingRefund = refundAgg.filter((row) =>
    ["PENDING", "PROCESSING", "APPROVED"].includes(String(row._id))
  );
  const refunded = refundAgg.find((row) => String(row._id) === "REFUNDED");
  const pending = pendingAgg[0] ?? {};
  const sumTxn = (field: "total" | "gst" | "cgst" | "sgst") =>
    roundMoney(txnAgg.reduce((sum, row) => sum + Number(row[field] ?? 0), 0));

  const summary = {
    asOf: new Date().toISOString(),
    bookings: {
      count: Number(booking.count ?? 0),
      received: roundMoney(Number(booking.received ?? 0)),
      pending: roundMoney(Number(booking.pendingLive ?? booking.pending ?? 0)),
      deposit: roundMoney(Number(booking.deposit ?? 0)),
      fullyPaid: Number(booking.fullyPaid ?? 0),
      partial: Number(booking.partial ?? 0),
      unpaid: Number(booking.unpaid ?? 0),
    },
    payments: {
      razorpay: methodTotal("Razorpay") + methodTotal("Razorpay Payment Link") + methodTotal("UPI") + methodTotal("Card"),
      cash: methodTotal("Cash"),
      walletCredit: methodTotal("Wallet"),
      successCount: txnAgg.reduce((n, row) => n + Number(row.count ?? 0), 0),
      revenueGross: sumTxn("total"),
      gst: sumTxn("gst"),
      cgst: sumTxn("cgst"),
      sgst: sumTxn("sgst"),
      pending: roundMoney(Number(pending.total ?? 0)),
    },
    cashHandover: {
      dueToCompany: roundMoney(Number(due?.total ?? 0)),
      handedOver: roundMoney(Number(handed?.total ?? 0)),
      dueCount: Number(due?.count ?? 0),
    },
    wallets: {
      riders: Number(wallet.riders ?? 0),
      creditBalance: roundMoney(Number(wallet.credit ?? 0)),
      depositHold: roundMoney(Number(wallet.hold ?? 0)),
    },
    refunds: {
      pending: roundMoney(pendingRefund.reduce((n, row) => n + Number(row.total ?? 0), 0)),
      pendingCount: pendingRefund.reduce((n, row) => n + Number(row.count ?? 0), 0),
      refunded: roundMoney(Number(refunded?.total ?? 0)),
      refundedCount: Number(refunded?.count ?? 0),
    },
    health: {
      bookingReceived: roundMoney(Number(booking.received ?? 0)),
      ledgerReceived: roundMoney(
        methodTotal("Razorpay") +
          methodTotal("Razorpay Payment Link") +
          methodTotal("UPI") +
          methodTotal("Card") +
          methodTotal("Cash") +
          methodTotal("Wallet")
      ),
      drift: 0,
      driftOk: true,
    },
  };

  summary.health.drift = roundMoney(
    Math.abs(summary.health.bookingReceived - summary.health.ledgerReceived)
  );
  const basis = Math.max(summary.health.bookingReceived, summary.health.ledgerReceived, 1);
  summary.health.driftOk = summary.health.drift < 1 || summary.health.drift / basis < 0.02;
  return summary;
}

export type OpsMoneySummary = Awaited<ReturnType<typeof getOpsMoneySummary>>;

export async function attachLiveBookingsByRider(rows: Array<Record<string, unknown>>) {
  const riderIds = Array.from(
    new Set(rows.map((row) => String(row.riderId || "").trim().toUpperCase()).filter(Boolean))
  );
  if (riderIds.length === 0) return rows;

  const activeBookingFilter = {
    ...REAL_OPS_BOOKING_FILTER,
    riderId: { $in: riderIds },
    rideStatus: {
      $in: ["Booked", "Reserved", "Payment Pending", "Ready For Pickup", "In Ride"],
    },
    $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
  };
  const bookings = await Booking.find(activeBookingFilter)
    .select(
      "bookingId riderId receivedAmount pendingAmount paymentStatus rideStatus securityDeposit securityDepositRequired securityDepositHeld createdAt"
    )
    .sort({ createdAt: -1 })
    .lean();

  const latest = new Map<string, (typeof bookings)[number]>();
  for (const booking of bookings) {
    const riderId = String(booking.riderId || "").toUpperCase();
    if (!latest.has(riderId)) latest.set(riderId, booking);
  }

  const activeBookingIds = bookings.map((booking) => String(booking.bookingId || "")).filter(Boolean);
  const pendingRefunds = activeBookingIds.length ? await Refund.find({
    riderId: { $in: riderIds },
    bookingId: { $in: activeBookingIds },
    refundStatus: { $in: ["PENDING", "APPROVED", "PROCESSING"] },
    $or: [
      { refundSource: "Security Deposit" },
      { remarks: /security deposit/i },
    ],
  })
    .select("refundId bookingId riderId amount refundStatus refundSource")
    .sort({ createdAt: -1 })
    .lean() : [];

  const pendingByRider = new Map<string, typeof pendingRefunds>();
  for (const refund of pendingRefunds) {
    const riderId = String(refund.riderId || "").toUpperCase();
    const list = pendingByRider.get(riderId) || [];
    list.push(refund);
    pendingByRider.set(riderId, list);
  }

  return rows.map((row) => {
    const riderKey = String(row.riderId || "").toUpperCase();
    const live = latest.get(riderKey);
    const queued = pendingByRider.get(riderKey) || [];
    return {
      ...row,
      liveBooking: live
        ? {
            bookingId: live.bookingId,
            receivedAmount: Number(live.receivedAmount || 0),
            pendingAmount: Number(live.pendingAmount || 0),
            paymentStatus: live.paymentStatus,
            rideStatus: live.rideStatus,
            securityDeposit: Number(live.securityDepositHeld ?? live.securityDeposit ?? 0),
            securityDepositRequired: Number(live.securityDepositRequired ?? live.securityDeposit ?? 0),
          }
        : null,
      pendingDepositRefunds: queued.map((refund) => ({
        id: String(refund._id),
        refundId: refund.refundId,
        bookingId: refund.bookingId,
        amount: Number(refund.amount || 0),
        refundStatus: refund.refundStatus,
      })),
    };
  });
}

export async function attachBookingSnapshotsToRefunds(
  rows: Array<Record<string, unknown>>
) {
  const bookingIds = Array.from(
    new Set(rows.map((row) => String(row.bookingId || "").trim().toUpperCase()).filter(Boolean))
  );
  if (bookingIds.length === 0) {
    return rows.map((row) => ({
      ...row,
      bookingSnapshot: null,
      refundKind: String(row.remarks || "").toLowerCase().includes("security deposit")
        ? "SecurityDeposit"
        : "Manual",
    }));
  }

  const bookings = await Booking.find({ bookingId: { $in: bookingIds } })
    .select("bookingId receivedAmount pendingAmount paymentStatus rideStatus isLegacyDemo securityDeposit securityDepositRequired securityDepositHeld depositRefunded securityDepositRefunded")
    .lean();
  const byId = new Map(bookings.map((booking) => [String(booking.bookingId).toUpperCase(), booking]));

  return rows.map((row) => {
    const booking = byId.get(String(row.bookingId || "").toUpperCase()) || null;
    const deposit = Number(booking?.securityDepositHeld ?? booking?.securityDeposit ?? 0);
    const amount = Number(row.amount || 0);
    const remarks = String(row.remarks || "").toLowerCase();
    const isDeposit =
      remarks.includes("security deposit") || (deposit > 0 && Math.abs(deposit - amount) < 0.02);

    return {
      ...row,
      bookingSnapshot: booking
        ? {
            bookingId: booking.bookingId,
            isLegacyDemo: Boolean(booking.isLegacyDemo),
            receivedAmount: Number(booking.receivedAmount || 0),
            pendingAmount: Number(booking.pendingAmount || 0),
            paymentStatus: booking.paymentStatus,
            rideStatus: booking.rideStatus,
            securityDeposit: deposit,
            securityDepositRequired: Number(booking.securityDepositRequired ?? booking.securityDeposit ?? 0),
            securityDepositHeld: deposit,
            depositRefunded: Boolean(booking.depositRefunded || booking.securityDepositRefunded),
          }
        : null,
      refundKind: isDeposit ? "SecurityDeposit" : "Manual",
    };
  });
}
