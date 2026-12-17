import { NextResponse } from "next/server";
import Booking from "@/models/Booking";
import Rider from "@/models/Rider";
import ReferralRewardLedger from "@/models/ReferralRewardLedger";
import { connectDB } from "@/lib/mongodb";
import { getAdminSession, requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { getVerifiedFirebaseUser, firebaseUserOwnsRider } from "@/lib/requestAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { writeAudit } from "@/lib/writeAudit";
import { publicApiError } from "@/lib/publicError";
import {
  completedPaidRideDays,
  newReferralCode,
  referralOnboardingComplete,
  refreshReferralQualification,
  refreshReferralQualifications,
  REFERRAL_TIERS,
  tierDaysForReferralCount,
} from "@/lib/referrals";
import { runMongoTransaction } from "@/lib/mongoTransaction";

export const runtime = "nodejs";

async function ensureCode(rider: any) {
  if (rider.referralCode) return String(rider.referralCode);
  for (let attempt = 0; attempt < 4; attempt++) {
    const referralCode = newReferralCode();
    try {
      const updated = await Rider.findOneAndUpdate(
        { _id: rider._id, $or: [{ referralCode: { $exists: false } }, { referralCode: "" }] },
        { $set: { referralCode } },
        { new: true }
      ).select("referralCode");
      if (updated?.referralCode) return String(updated.referralCode);
      const current = await Rider.findById(rider._id).select("referralCode").lean<any>();
      if (current?.referralCode) return String(current.referralCode);
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && Number((error as { code?: unknown }).code) === 11000)) throw error;
    }
  }
  throw new Error("Could not create a unique rider referral code.");
}

export async function GET(req: Request) {
  try {
    await connectDB();
    const admin = await getAdminSession();
    if (admin) {
      const gate = await requireAdminDashboards(...API_DASHBOARDS.referrals);
      if (gate.error) return gate.error;
      const status = new URL(req.url).searchParams.get("status") || "all";
      const filter: Record<string, unknown> = {
        referredByRiderId: { $exists: true, $ne: "" },
        isDeleted: { $ne: true },
      };
      if (["In Progress", "Eligible", "Approved", "Rejected"].includes(status)) filter.referralStatus = status;
      const referred = await Rider.find(filter)
        .select("riderId fullName phone approvalStatus kycStatus status bookingEnabled phoneVerified referralCodeUsed referredByRiderId referralStatus referralQualifiedDays referralClaimedAt referralReviewedAt referralReviewedBy referralReviewNote createdAt")
        .sort({ referralClaimedAt: -1, createdAt: -1 })
        .limit(300)
        .lean();
      const qualifications = await refreshReferralQualifications(referred as any[]);
      const referrerIds = Array.from(new Set(referred.map((row: any) => String(row.referredByRiderId))));
      const referrers = await Rider.find({ riderId: { $in: referrerIds } })
        .select("riderId fullName phone referralApprovedCount referralFreeDaysBalance referralFreeDaysEarned")
        .lean<any[]>();
      const referrerById = new Map(referrers.map((row) => [String(row.riderId), row]));
      const withReferrers = referred.map((row: any, index: number) => {
        const qualification = qualifications[index];
        const referrer = referrerById.get(String(row.referredByRiderId));
        return {
          riderId: row.riderId,
          fullName: row.fullName,
          phone: row.phone,
          onboardingStatus: row.approvalStatus,
          kycStatus: row.kycStatus,
          referralCodeUsed: row.referralCodeUsed,
          referralStatus: qualification.status,
          qualifyingPaidDays: qualification.days,
          claimedAt: row.referralClaimedAt || row.createdAt,
          reviewedAt: row.referralReviewedAt || null,
          reviewedBy: row.referralReviewedBy || "",
          reviewNote: row.referralReviewNote || "",
          referrer: referrer ? {
            riderId: referrer.riderId,
            fullName: referrer.fullName,
            phone: referrer.phone,
            approvedReferrals: Number(referrer.referralApprovedCount || 0),
            availableRewardDays: Number(referrer.referralFreeDaysBalance || 0),
            lifetimeRewardDays: Number(referrer.referralFreeDaysEarned || 0),
          } : null,
        };
      });
      return NextResponse.json({ success: true, data: withReferrers, tiers: REFERRAL_TIERS });
    }

    const firebase = await getVerifiedFirebaseUser(req);
    if (!firebase) return unauthorizedResponse();
    const ownerFilters: Array<Record<string, unknown>> = [{ firebaseUid: firebase.uid }];
    if (firebase.phone) ownerFilters.push({ phone: firebase.phone });
    const rider = await Rider.findOne({ $or: ownerFilters, isDeleted: { $ne: true } });
    if (!rider || !firebaseUserOwnsRider(firebase, rider)) return unauthorizedResponse();
    if (!referralOnboardingComplete(rider.toObject())) {
      return NextResponse.json(
        { success: false, message: "Your referral code becomes available after your phone, KYC and EVUDDY rider onboarding are approved." },
        { status: 403 }
      );
    }
    const code = await ensureCode(rider);
    const invites = await Rider.find({ referredByRiderId: rider.riderId, isDeleted: { $ne: true } })
      .select("riderId fullName phone approvalStatus kycStatus status bookingEnabled phoneVerified referralStatus referralQualifiedDays referralClaimedAt createdAt")
      .sort({ referralClaimedAt: -1, createdAt: -1 })
      .limit(200)
      .lean();
    const qualifications = await refreshReferralQualifications(invites as any[]);
    const referrals = invites.map((invite: any, index: number) => {
      const qualification = qualifications[index];
      const digits = String(invite.phone || "");
      return {
        name: invite.fullName,
        phone: digits.length === 10 ? `${digits.slice(0, 2)}••••${digits.slice(-2)}` : "",
        status: qualification.status,
        qualifyingPaidDays: qualification.days,
        claimedAt: invite.referralClaimedAt || invite.createdAt,
      };
    });
    const ledger = await ReferralRewardLedger.find({ riderId: rider.riderId })
      .select("type days approvedReferralCount tierTargetDays bookingId note createdAt")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    return NextResponse.json({
      success: true,
      data: {
        referralCode: code,
        shareUrl: `https://www.evuddy.com/register?ref=${encodeURIComponent(code)}`,
        approvedReferrals: Number(rider.referralApprovedCount || 0),
        availableRewardDays: Number(rider.referralFreeDaysBalance || 0),
        lifetimeRewardDays: Number(rider.referralFreeDaysEarned || 0),
        redeemedRewardDays: Number(rider.referralFreeDaysRedeemed || 0),
        tiers: REFERRAL_TIERS,
        referrals,
        ledger,
      },
    });
  } catch (error) {
    return NextResponse.json({ success: false, message: publicApiError(error, "Could not load referral information.") }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.referrals);
    if (gate.error) return gate.error;
    if (!gate.session) return unauthorizedResponse();
    await connectDB();
    const body = await req.json();
    const riderId = String(body.riderId || "").trim().toUpperCase();
    const action = String(body.action || "").trim().toLowerCase();
    const note = String(body.note || "").trim().slice(0, 500);
    if (!/^RDR-\d{6}$/.test(riderId) || !["approve", "reject"].includes(action)) {
      return NextResponse.json({ success: false, message: "Choose a referral record and a valid review action." }, { status: 400 });
    }
    if (action === "reject" && note.length < 5) {
      return NextResponse.json({ success: false, message: "Add a short reason before rejecting a referral." }, { status: 400 });
    }
    const candidate = await Rider.findOne({ riderId, referredByRiderId: { $ne: "" }, isDeleted: { $ne: true } });
    if (!candidate) return NextResponse.json({ success: false, message: "Referral record not found." }, { status: 404 });
    const qualification = await refreshReferralQualification(candidate);
    if (action === "approve" && qualification.status !== "Eligible") {
      return NextResponse.json({ success: false, message: "This referral is not eligible yet. Confirm seven completed paid ride days and approved onboarding/KYC." }, { status: 409 });
    }

    const result = await runMongoTransaction(async (session) => {
      const referred = await Rider.findOne({ riderId, referredByRiderId: { $ne: "" }, isDeleted: { $ne: true } }).session(session);
      if (!referred) throw new Error("Referral record not found.");
      if (["Approved", "Rejected"].includes(String(referred.referralStatus))) {
        return { alreadyReviewed: true, status: referred.referralStatus, daysGranted: 0, approvedReferrals: 0 };
      }
      if (action === "reject") {
        referred.referralStatus = "Rejected";
        referred.referralReviewedAt = new Date();
        referred.referralReviewedBy = gate.session!.username;
        referred.referralReviewNote = note;
        await referred.save({ session });
        return { alreadyReviewed: false, status: "Rejected", daysGranted: 0, approvedReferrals: 0 };
      }
      const bookedRides = await Booking.find({
        riderId,
        rideStatus: "Completed",
        paymentStatus: "Paid",
        rentalMode: { $ne: "Rent To Own" },
        isDeleted: { $ne: true },
      }).select("rideStatus paymentStatus pendingAmount rentalMode actualRideStart actualRideEnd").session(session).lean<Array<Record<string, unknown>>>();
      const paidDays = completedPaidRideDays(bookedRides);
      if (paidDays < 7 || !referralOnboardingComplete(referred.toObject())) {
        throw new Error("REFERRAL_ELIGIBILITY_CHANGED");
      }
      const referrer = await Rider.findOne({ riderId: referred.referredByRiderId, isDeleted: { $ne: true } }).session(session);
      if (!referrer) throw new Error("Referring rider could not be found.");
      const previousCount = Number(referrer.referralApprovedCount || 0);
      const nextCount = previousCount + 1;
      const previousTarget = tierDaysForReferralCount(previousCount);
      const tierTarget = tierDaysForReferralCount(nextCount);
      const grantDays = tierTarget - previousTarget;
      referred.referralStatus = "Approved";
      referred.referralQualifiedDays = paidDays;
      referred.referralReviewedAt = new Date();
      referred.referralReviewedBy = gate.session!.username;
      referred.referralReviewNote = note;
      await referred.save({ session });
      referrer.referralApprovedCount = nextCount;
      referrer.referralFreeDaysBalance = Number(referrer.referralFreeDaysBalance || 0) + grantDays;
      referrer.referralFreeDaysEarned = Number(referrer.referralFreeDaysEarned || 0) + grantDays;
      await referrer.save({ session });
      if (grantDays > 0) {
        await ReferralRewardLedger.create([{
          idempotencyKey: `milestone:${referrer.riderId}:${nextCount}`,
          riderId: referrer.riderId,
          referredRiderId: referred.riderId,
          type: "grant",
          days: grantDays,
          approvedReferralCount: nextCount,
          tierTargetDays: tierTarget,
          note: `${nextCount} eligible referral${nextCount === 1 ? "" : "s"} approved; cumulative reward target ${tierTarget} days.`,
          actor: gate.session!.username,
        }], { session });
      }
      return { alreadyReviewed: false, status: "Approved", daysGranted: grantDays, approvedReferrals: nextCount };
    });
    if (!result.alreadyReviewed) {
      void writeAudit({
        actor: gate.session.username,
        action: action === "approve" ? "RIDER_REFERRAL_APPROVED" : "RIDER_REFERRAL_REJECTED",
        entity: "RiderReferral",
        entityId: riderId,
        riderId,
        detail: action === "approve" ? `${result.daysGranted} rental day(s) granted to referrer ${candidate.referredByRiderId}.` : note,
      });
    }
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = message === "REFERRAL_ELIGIBILITY_CHANGED" ? 409 : 500;
    return NextResponse.json({
      success: false,
      message: message === "REFERRAL_ELIGIBILITY_CHANGED"
        ? "Referral eligibility changed while reviewing. Refresh the queue before approving."
        : publicApiError(error, "Could not save referral review."),
    }, { status });
  }
}
