import { NextResponse } from "next/server";

import {
  batterySwapDayRange,
  batterySwapDayRecordFilter,
  batterySwapEntitlement,
  batterySwapUsageCount,
} from "@/lib/batterySwapEntitlement";
import type { BatterySwapPlanRecord } from "@/lib/batterySwapEntitlement";
import { hashSwapAuthorizationCode, validSwapAuthorizationCode } from "@/lib/batterySwapAuthorization";
import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";
import { writeAudit } from "@/lib/writeAudit";
import BatterySwap from "@/models/BatterySwap";
import BatterySwapAuthorization from "@/models/BatterySwapAuthorization";
import Booking from "@/models/Booking";

export const runtime = "nodejs";

function publicAuthorization(authorization: Record<string, unknown>, used?: number) {
  return {
    authorizationId: authorization.authorizationId,
    status: authorization.status,
    vehicleStickerCode: authorization.vehicleStickerCode,
    planName: authorization.planName,
    usageNumber: authorization.usageNumber,
    includedSwaps: authorization.includedSwaps,
    usedToday: used,
    expiresAt: authorization.expiresAt,
    stationName: authorization.stationName,
  };
}

export async function GET(req: Request) {
  try {
    if (!(await rateLimitAllowed(`public-swap-verify:${clientIp(req)}`, 30, 10 * 60 * 1000))) {
      return NextResponse.json({ success: false, message: "Too many code checks. Wait a few minutes and retry." }, { status: 429 });
    }
    const code = new URL(req.url).searchParams.get("code");
    if (!validSwapAuthorizationCode(code)) {
      return NextResponse.json({ success: false, message: "Enter the complete EVUDDY swap code." }, { status: 400 });
    }
    await connectDB();
    const authorization = await BatterySwapAuthorization.findOne({ tokenHash: hashSwapAuthorizationCode(code) }).lean<Record<string, unknown> | null>();
    if (!authorization) return NextResponse.json({ success: false, message: "This code is invalid or has been replaced." }, { status: 404 });
    if (authorization.status === "COMPLETED") {
      return NextResponse.json({ success: false, message: "This one-time code has already been completed. Do not perform another swap with it." }, { status: 409 });
    }
    if (authorization.status === "REDEEMED" && new Date(String(authorization.expiresAt)).getTime() <= Date.now()) {
      return NextResponse.json({ success: false, message: "The station approval window expired. Do not perform a swap; ask EVUDDY staff to review it." }, { status: 410 });
    }
    if (authorization.status === "ISSUED" && new Date(String(authorization.expiresAt)).getTime() <= Date.now()) {
      await BatterySwapAuthorization.updateOne(
        { authorizationId: authorization.authorizationId, status: "ISSUED" },
        { $set: { status: "EXPIRED" }, $unset: { activeSlot: "" } }
      );
      return NextResponse.json({ success: false, message: "This swap code expired. Ask the rider to generate a new one." }, { status: 410 });
    }
    if (!["ISSUED", "REDEEMED"].includes(String(authorization.status))) {
      return NextResponse.json({ success: false, message: "This swap code is no longer valid." }, { status: 410 });
    }
    if (authorization.status === "ISSUED") {
      const booking = await Booking.findOne({ bookingId: authorization.bookingId, rideStatus: "In Ride", pickupOTPVerified: true, isDeleted: { $ne: true }, isLegacyDemo: { $ne: true } }).lean();
      if (!booking) return NextResponse.json({ success: false, message: "This rider does not have an active EVUDDY ride." }, { status: 409 });
      const now = new Date();
      const { dayKey } = batterySwapDayRange(now);
      if (authorization.dayKey !== dayKey) return NextResponse.json({ success: false, message: "This code was issued on an earlier day. Ask the rider to generate a current code." }, { status: 410 });
      const recorded = await BatterySwap.countDocuments(batterySwapDayRecordFilter(String(authorization.bookingId), now));
      const planRecord = booking as unknown as BatterySwapPlanRecord;
      const used = batterySwapUsageCount(planRecord, recorded, dayKey);
      const entitlement = batterySwapEntitlement(planRecord, used, dayKey);
      if (entitlement.payPerUse || !entitlement.allowed) {
        return NextResponse.json({ success: false, message: "The rider has no available included swap on this plan. Do not perform this swap under the EVUDDY allowance." }, { status: 409 });
      }
      return NextResponse.json({ success: true, data: publicAuthorization(authorization, used) });
    }
    return NextResponse.json({ success: true, data: publicAuthorization(authorization) });
  } catch (error) {
    console.error("PUBLIC SWAP AUTHORIZATION CHECK ERROR:", error);
    return NextResponse.json({ success: false, message: "Could not check this code right now." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.swaps);
    if (gate.error) return gate.error;
    // The rider presents a one-time bearer token to BatterySmart station staff.
    // EVUDDY staff approves it in the CRM; the partner station uses the public GET above.
    if (!(await rateLimitAllowed(`public-swap-redeem:${clientIp(req)}`, 10, 10 * 60 * 1000))) {
      return NextResponse.json({ success: false, message: "Too many authorization attempts. Wait a few minutes and retry." }, { status: 429 });
    }
    const body = await req.json().catch(() => ({}));
    const code = body?.code;
    if (!validSwapAuthorizationCode(code)) {
      return NextResponse.json({ success: false, message: "Enter the complete EVUDDY swap code." }, { status: 400 });
    }
    const stationName = String(body?.stationName || gate.session?.displayName || gate.session?.username || "EVUDDY staff approval").trim().slice(0, 120);
    if (stationName.length < 2) {
      return NextResponse.json({ success: false, message: "Enter the BatterySmart station name or area so EVUDDY can record where this swap was approved." }, { status: 400 });
    }
    await connectDB();
    const tokenHash = hashSwapAuthorizationCode(code);
    const existing = await BatterySwapAuthorization.findOne({ tokenHash }).lean<Record<string, unknown> | null>();
    if (!existing) return NextResponse.json({ success: false, message: "This code is invalid or has been replaced." }, { status: 404 });
    if (existing.status === "REDEEMED" || existing.status === "COMPLETED") {
      return NextResponse.json({ success: false, alreadyAuthorized: true, message: "This one-time code has already been authorized. Do not authorize another swap with it." }, { status: 409 });
    }
    if (existing.status !== "ISSUED" || new Date(String(existing.expiresAt)).getTime() <= Date.now()) {
      await BatterySwapAuthorization.updateOne(
        { authorizationId: existing.authorizationId, status: "ISSUED" },
        { $set: { status: "EXPIRED" }, $unset: { activeSlot: "" } }
      );
      return NextResponse.json({ success: false, message: "This code is no longer valid. Ask the rider to generate a new one." }, { status: 410 });
    }

    const claim = await BatterySwapAuthorization.findOneAndUpdate(
      { authorizationId: existing.authorizationId, status: "ISSUED", activeSlot: "ACTIVE", expiresAt: { $gt: new Date() } },
      { $set: { status: "REDEEMING", stationName } },
      { new: true }
    ).lean<Record<string, unknown> | null>();
    if (!claim) return NextResponse.json({ success: false, message: "This code has just been used or expired. Do not perform a swap." }, { status: 409 });

    const now = new Date();
    const stationExpiresAt = new Date(now.getTime() + 10 * 60 * 1000);
    const booking = await Booking.findOne({
      bookingId: claim.bookingId,
      rideStatus: "In Ride",
      pickupOTPVerified: true,
      isDeleted: { $ne: true },
      isLegacyDemo: { $ne: true },
    });
    if (!booking) {
      await BatterySwapAuthorization.updateOne({ authorizationId: claim.authorizationId, status: "REDEEMING" }, { $set: { status: "CANCELLED" }, $unset: { activeSlot: "" } });
      return NextResponse.json({ success: false, message: "This rider does not have an active EVUDDY ride. Do not perform this swap." }, { status: 409 });
    }
    const { dayKey } = batterySwapDayRange(now);
    if (claim.dayKey !== dayKey) {
      await BatterySwapAuthorization.updateOne({ authorizationId: claim.authorizationId, status: "REDEEMING" }, { $set: { status: "EXPIRED" }, $unset: { activeSlot: "" } });
      return NextResponse.json({ success: false, message: "This code is from an earlier day. Ask the rider to generate a new code." }, { status: 410 });
    }
    const recorded = await BatterySwap.countDocuments(batterySwapDayRecordFilter(String(claim.bookingId), now));
    const planRecord = booking as unknown as BatterySwapPlanRecord;
    const used = batterySwapUsageCount(planRecord, recorded, dayKey);
    const entitlement = batterySwapEntitlement(planRecord, used, dayKey);
    if (entitlement.payPerUse || !entitlement.allowed) {
      await BatterySwapAuthorization.updateOne({ authorizationId: claim.authorizationId, status: "REDEEMING" }, { $set: { status: "CANCELLED" }, $unset: { activeSlot: "" } });
      await writeAudit({ actor: "Station", action: "BATTERY_SWAP_AUTHORIZATION_DENIED", entity: "BatterySwapAuthorization", entityId: String(claim.authorizationId), riderId: String(claim.riderId), bookingId: String(claim.bookingId), detail: `${entitlement.planName || "Rental plan"} allowance exhausted at ${stationName}.` });
      return NextResponse.json({ success: false, message: "The rider has reached the included daily swap limit. Do not perform this swap under the EVUDDY allowance." }, { status: 409 });
    }

    const reserved = await Booking.findOneAndUpdate(
      {
        _id: booking._id,
        rideStatus: "In Ride",
        pickupOTPVerified: true,
        $or: [
          { batterySwapUsageDay: { $ne: dayKey } },
          { batterySwapUsageDay: dayKey, batterySwapsUsed: { $lte: used } },
        ],
      },
      { $set: { batterySwapsUsed: used + 1, batterySwapUsageDay: dayKey } },
      { new: true }
    );
    if (!reserved) {
      await BatterySwapAuthorization.updateOne({ authorizationId: claim.authorizationId, status: "REDEEMING" }, { $set: { status: "CANCELLED" }, $unset: { activeSlot: "" } });
      return NextResponse.json({ success: false, message: "The rider's remaining allowance changed. Refresh the EVUDDY code before swapping." }, { status: 409 });
    }

    const redeemed = await BatterySwapAuthorization.findOneAndUpdate(
      { authorizationId: claim.authorizationId, status: "REDEEMING" },
      { $set: { status: "REDEEMED", redeemedAt: now, expiresAt: stationExpiresAt, stationName, usageNumber: used + 1 } },
      { new: true }
    ).lean<Record<string, unknown> | null>();
    if (!redeemed) {
      // The booking counter is already committed, so leave the token recoverable as redeemed.
      await BatterySwapAuthorization.updateOne(
        { authorizationId: claim.authorizationId, status: "REDEEMING" },
        { $set: { status: "REDEEMED", redeemedAt: now, expiresAt: stationExpiresAt, stationName, usageNumber: used + 1 } }
      );
    }
    await writeAudit({
      actor: `Station:${gate.session?.username || "operator"}`,
      action: "BATTERY_SWAP_AUTHORIZATION_REDEEMED",
      entity: "BatterySwapAuthorization",
      entityId: String(claim.authorizationId),
      riderId: String(claim.riderId),
      bookingId: String(claim.bookingId),
      detail: `${entitlement.planName || "Rental plan"} swap ${used + 1}/${entitlement.included} authorized for ${stationName}.`,
    });
    return NextResponse.json({
      success: true,
      message: "EVUDDY approved this one battery swap. Do not reuse this code. Ask the rider to capture the removed battery, replacement battery and scooter meter after the swap.",
      data: publicAuthorization({ ...claim, status: "REDEEMED", redeemedAt: now, expiresAt: stationExpiresAt, stationName, usageNumber: used + 1 }, used + 1),
    });
  } catch (error) {
    console.error("PUBLIC SWAP AUTHORIZATION REDEEM ERROR:", error);
    return NextResponse.json({ success: false, message: "Could not authorize this swap. Do not proceed until the station page shows approved." }, { status: 500 });
  }
}
