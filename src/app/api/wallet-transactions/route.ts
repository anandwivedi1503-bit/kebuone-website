import { NextResponse } from "next/server";

import { connectDB } from "@/lib/mongodb";

import WalletTransaction from "@/models/WalletTransaction";
import Booking from "@/models/Booking";

import {
  isAdminAuthenticated,
  requireAdminDashboards,
  unauthorizedResponse,
} from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { applyHubScope, denyIfRiderOutOfHub, resolveHubScope } from "@/lib/staffHubScope";
import { applyCreatedCursor, listResponseFromPage, withNextCursor } from "@/lib/listQuery";
import { REAL_OPS_BOOKING_FILTER } from "@/lib/realOpsBookings";

export async function GET(req: Request) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.walletRead);
    if (gate.error) return gate.error;

    await connectDB();

    const { searchParams } =
      new URL(req.url);

    const rawPage = Number(
      searchParams.get("page") || 1
    );
    const cursor = String(searchParams.get("cursor") || "").trim();

    const rawLimit = Number(
      searchParams.get("limit") || 25
    );

    const page = Number.isFinite(rawPage)
      ? Math.max(1, Math.floor(rawPage))
      : 1;

    const limit = Number.isFinite(rawLimit)
      ? Math.min(
          100,
          Math.max(1, Math.floor(rawLimit))
        )
      : 25;

    const skip = (page - 1) * limit;

    const riderId =
      searchParams
        .get("riderId")
        ?.trim()
        .toUpperCase();

    const type =
      searchParams
        .get("type")
        ?.trim();

    const status =
      searchParams
        .get("status")
        ?.trim();

    const realBookingFilter = applyHubScope(
      { isDeleted: { $ne: true }, ...REAL_OPS_BOOKING_FILTER },
      await resolveHubScope(gate.session),
      ["currentHub", "startHub"]
    );
    const visibleBookingIds = await Booking.distinct("bookingId", realBookingFilter);
    const visibleRiderIds = await Booking.distinct("riderId", realBookingFilter);
    const filter: Record<string, unknown> = {
      $and: [
        {
          $or: [
            { isDeleted: false },
            { isDeleted: { $exists: false } },
          ],
        },
        { bookingId: { $in: visibleBookingIds.length ? visibleBookingIds : ["__none__"] } },
        { riderId: { $in: visibleRiderIds.length ? visibleRiderIds : ["__none__"] } },
      ],
    };

    if (riderId) {
      filter.riderId = riderId;
      const riderHubBlock = await denyIfRiderOutOfHub(gate.session, riderId);
      if (riderHubBlock) return riderHubBlock;
    }

    if (type) {
      filter.transactionType = type;
    }

    if (status) {
      filter.status = status;
    }

    const summaryRows = await WalletTransaction.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          successful: { $sum: { $cond: [{ $eq: ["$status", "Success"] }, 1, 0] } },
          credits: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ["$status", "Success"] }, { $in: ["$transactionType", ["Admin Credit", "Recharge", "Refund"]] }] },
                { $ifNull: ["$amount", 0] },
                0,
              ],
            },
          },
          debits: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ["$status", "Success"] }, { $in: ["$transactionType", ["Admin Debit", "Booking Payment"]] }] },
                { $ifNull: ["$amount", 0] },
                0,
              ],
            },
          },
          refunds: {
            $sum: { $cond: [{ $and: [{ $eq: ["$status", "Success"] }, { $eq: ["$transactionType", "Refund"] }] }, 1, 0] },
          },
          depositReleases: {
            $sum: { $cond: [{ $and: [{ $eq: ["$status", "Success"] }, { $eq: ["$transactionType", "Security Deposit Release"] }] }, 1, 0] },
          },
          adminDebits: {
            $sum: { $cond: [{ $and: [{ $eq: ["$status", "Success"] }, { $eq: ["$transactionType", "Admin Debit"] }] }, 1, 0] },
          },
        },
      },
    ]).option({ maxTimeMS: 8000 });
    const walletTransactionSummary = summaryRows[0] || {};

    applyCreatedCursor(filter, cursor);
    const transactions = await WalletTransaction.find(filter)
          .sort({
            createdAt: -1,
            _id: -1,
          })
          .skip(cursor ? 0 : skip)
          .limit(limit + 1)
          .lean();
    const payload = listResponseFromPage(transactions, cursor ? 1 : page, limit);
    const pageRows = payload.data;
    const pagedPayload = withNextCursor(
      payload,
      pageRows[pageRows.length - 1] as { createdAt?: unknown; _id?: unknown } | undefined
    );

    return NextResponse.json({
      ...pagedPayload,
      summary: {
        total: Number(walletTransactionSummary.total || 0),
        successful: Number(walletTransactionSummary.successful || 0),
        credits: Number(walletTransactionSummary.credits || 0),
        debits: Number(walletTransactionSummary.debits || 0),
        refunds: Number(walletTransactionSummary.refunds || 0),
        depositReleases: Number(walletTransactionSummary.depositReleases || 0),
        adminDebits: Number(walletTransactionSummary.adminDebits || 0),
        source: "live-mongo",
      },
      pagination: {
        ...pagedPayload.pagination,
        hasNextPage: pagedPayload.pagination.hasMore,
      },
    });
  } catch (error) {
    console.error(
      "WALLET TRANSACTIONS ERROR:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message:
          "Failed to fetch wallet transactions.",
      },
      { status: 500 }
    );
  }
}
