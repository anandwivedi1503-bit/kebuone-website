import { NextResponse } from "next/server";

import { connectDB } from "@/lib/mongodb";
import Vehicle from "@/models/Vehicle";
import Hub from "@/models/Hub";
import Booking from "@/models/Booking";
import Transaction from "@/models/Transaction";
import Review from "@/models/Review";
import Refund from "@/models/Refund";
import Wallet from "@/models/Wallet";
import Ticket from "@/models/Ticket";
import { isAdminAuthenticated,
  requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { publicApiError } from "@/lib/publicError";
import { REVENUE_TRANSACTION_TYPES } from "@/lib/opsRevenue";
import { REAL_OPS_BOOKING_FILTER } from "@/lib/realOpsBookings";
import {
  applyHubScope,
  idInScopeFilter,
  resolveHubScope,
} from "@/lib/staffHubScope";

const NOT_DELETED = {
  isDeleted: { $ne: true },
};

export async function GET(req: Request) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.analytics);
    if (gate.error) return gate.error;

    await connectDB();

    const hubs = await resolveHubScope(gate.session);
  const bookingMatch = applyHubScope({ ...NOT_DELETED, ...REAL_OPS_BOOKING_FILTER }, hubs, [
      "currentHub",
      "startHub",
    ]);
    const vehicleMatch = applyHubScope({ ...NOT_DELETED }, hubs, ["currentHub"]);
    const hubMatch = hubs
      ? { ...NOT_DELETED, hubCode: { $in: hubs } }
      : NOT_DELETED;
    const transactionBookingIds = await Booking.distinct("bookingId", bookingMatch);
    const realBookingRiderIds = await Booking.distinct("riderId", bookingMatch);
    const activeBookingRiderIds = await Booking.distinct("riderId", {
      ...bookingMatch,
      rideStatus: "In Ride",
    });
    const visibleTicketIds = transactionBookingIds.length
      ? await Ticket.distinct("ticketId", {
          ...NOT_DELETED,
          bookingId: { $in: transactionBookingIds },
        })
      : [];
    const relatedRefundFilter = {
      ...NOT_DELETED,
      $or: [
        { bookingId: { $in: transactionBookingIds.length ? transactionBookingIds : ["__none__"] } },
        { ticketId: { $in: visibleTicketIds.length ? visibleTicketIds : ["__none__"] } },
      ],
    };
    const txMatch = {
      ...NOT_DELETED,
      bookingId: { $in: transactionBookingIds.length ? transactionBookingIds : ["__none__"] },
    };

    const { searchParams } = new URL(req.url);
    const period = searchParams.get("period") || "all";
    const now = new Date();
    let startDate = new Date(0);

    switch (period) {
      case "today":
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        break;
      case "week":
        startDate = new Date(now);
        startDate.setDate(now.getDate() - 7);
        break;
      case "month":
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        break;
      case "year":
        startDate = new Date(now.getFullYear(), 0, 1);
        break;
    }

    const createdInPeriod = { createdAt: { $gte: startDate } };

    const [
      totalRiders,
      totalVehicles,
      totalHubs,
      totalBookings,
      successfulTransactions,
      totalRevenueAgg,
      activeRides,
      completedRides,
      cancelledBookings,
      totalTransactionsInPeriod,
      availableVehicles,
      inRideVehicles,
      maintenanceVehicles,
      lowBatteryVehicles,
      activeRiders,
      monthlyRevenueAgg,
      monthlyBookingsAgg,
      paymentMethodsAgg,
      hubBookingsAgg,
      vehicleBookingsAgg,
      reviewAgg,
      pendingRefunds,
      refundedCount,
      walletCount,
    ] = await Promise.all([
      Promise.resolve(realBookingRiderIds.length),
      Vehicle.countDocuments(vehicleMatch),
      Hub.countDocuments(hubMatch),
      Booking.countDocuments({ ...bookingMatch, ...createdInPeriod }),
      Transaction.countDocuments({
        ...txMatch,
        ...createdInPeriod,
        status: "Success",
        transactionType: { $in: [...REVENUE_TRANSACTION_TYPES] },
      }),
      Transaction.aggregate([
        {
          $match: {
            ...txMatch,
            ...createdInPeriod,
            status: "Success",
            transactionType: { $in: [...REVENUE_TRANSACTION_TYPES] },
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
      Booking.countDocuments({
        ...bookingMatch,
        rideStatus: "In Ride",
      }),
      Booking.countDocuments({ ...bookingMatch, ...createdInPeriod, rideStatus: "Completed" }),
      Booking.countDocuments({ ...bookingMatch, ...createdInPeriod, rideStatus: "Cancelled" }),
      Transaction.countDocuments({ ...txMatch, ...createdInPeriod }),
      Vehicle.countDocuments({ ...vehicleMatch, vehicleStatus: "Available" }),
      Vehicle.countDocuments({ ...vehicleMatch, vehicleStatus: "In Ride" }),
      Vehicle.countDocuments({ ...vehicleMatch, vehicleStatus: "Maintenance" }),
      Vehicle.countDocuments({
        ...vehicleMatch,
        $or: [{ vehicleStatus: "Low Battery" }, { batteryPercentage: { $lte: 20 } }],
      }),
      Promise.resolve(activeBookingRiderIds.length),
      Transaction.aggregate([
        {
          $match: {
            ...txMatch,
            status: "Success",
            transactionType: { $in: [...REVENUE_TRANSACTION_TYPES] },
            createdAt: { $gte: new Date(now.getFullYear(), 0, 1) },
          },
        },
        { $group: { _id: { $month: "$createdAt" }, total: { $sum: "$amount" } } },
      ]),
      Booking.aggregate([
        {
          $match: {
            ...bookingMatch,
            createdAt: { $gte: new Date(now.getFullYear(), 0, 1) },
          },
        },
        { $group: { _id: { $month: "$createdAt" }, total: { $sum: 1 } } },
      ]),
      Transaction.aggregate([
        {
          $match: {
            ...txMatch,
            ...createdInPeriod,
            status: "Success",
            transactionType: { $in: [...REVENUE_TRANSACTION_TYPES] },
          },
        },
        { $group: { _id: "$paymentMethod", total: { $sum: 1 } } },
      ]),
      Booking.aggregate([
        { $match: { ...bookingMatch, ...createdInPeriod } },
        { $group: { _id: "$startHub", total: { $sum: 1 } } },
        { $sort: { total: -1 } },
        { $limit: 5 },
      ]),
      Booking.aggregate([
        { $match: { ...bookingMatch, ...createdInPeriod } },
        { $group: { _id: "$vehicleModel", total: { $sum: 1 } } },
        { $sort: { total: -1 } },
        { $limit: 5 },
      ]),
      Review.aggregate([
        {
          $match: {
            ...NOT_DELETED,
            status: "Published",
            ...createdInPeriod,
            ...idInScopeFilter("bookingId", transactionBookingIds),
          },
        },
        { $group: { _id: null, avg: { $avg: "$stars" }, n: { $sum: 1 } } },
      ]),
      Refund.countDocuments({
        ...relatedRefundFilter,
        refundStatus: { $in: ["PENDING", "APPROVED", "PROCESSING"] },
      }),
      Refund.countDocuments({
        ...relatedRefundFilter,
        refundStatus: "REFUNDED",
      }),
      Wallet.countDocuments({
        ...NOT_DELETED,
        ...idInScopeFilter("riderId", realBookingRiderIds),
      }),
    ]);

    const totalRevenue = Number(totalRevenueAgg[0]?.total || 0);
    const bookingSuccessRate =
      totalBookings === 0 ? 0 : Math.round((completedRides / totalBookings) * 100);
    const fleetUtilization =
      totalVehicles === 0 ? 0 : Math.round((activeRides / totalVehicles) * 100);
    const averageRevenue =
      totalBookings === 0 ? 0 : Math.round(totalRevenue / totalBookings);
    const paymentSuccessRate =
      totalTransactionsInPeriod === 0
        ? 0
        : Math.round((successfulTransactions / totalTransactionsInPeriod) * 100);

    const monthlyRevenue = Array(12).fill(0);
    monthlyRevenueAgg.forEach((row: { _id: number; total: number }) => {
      if (row._id >= 1 && row._id <= 12) monthlyRevenue[row._id - 1] = row.total;
    });
    const monthlyBookings = Array(12).fill(0);
    monthlyBookingsAgg.forEach((row: { _id: number; total: number }) => {
      if (row._id >= 1 && row._id <= 12) monthlyBookings[row._id - 1] = row.total;
    });

    const paymentMethods: Record<string, number> = { Razorpay: 0 };
    paymentMethodsAgg.forEach((row: { _id?: string; total: number }) => {
      const method = row._id || "Unknown";
      paymentMethods[method] = (paymentMethods[method] || 0) + row.total;
    });

    return NextResponse.json({
      success: true,
      data: {
        totalRiders,
        totalVehicles,
        totalHubs,
        totalBookings,
        totalTransactions: successfulTransactions,
        totalRevenue,
        activeRides,
        completedRides,
        fleetUtilization,
        averageRevenue,
        availableVehicles,
        inRideVehicles,
        maintenanceVehicles,
        lowBatteryVehicles,
        activeRiders,
        cancelledBookings,
        paymentSuccessRate,
        bookingSuccessRate,
        monthlyRevenue,
        monthlyBookings,
        topHubs: hubBookingsAgg.map((row: { _id?: string; total: number }) => [
          row._id || "Unknown",
          row.total,
        ]),
        topVehicleModels: vehicleBookingsAgg.map((row: { _id?: string; total: number }) => [
          row._id || "Unknown",
          row.total,
        ]),
        paymentDistribution: Object.entries(paymentMethods),
        publishedReviews: Number(reviewAgg[0]?.n || 0),
        averageRiderStars: Number(reviewAgg[0]?.n || 0)
          ? Number(Number(reviewAgg[0].avg).toFixed(2))
          : 0,
        pendingRefunds,
        refundedCount,
        walletCount,
        source: "live-mongo",
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: publicApiError(error, "Failed to load analytics") },
      { status: 500 }
    );
  }
}
