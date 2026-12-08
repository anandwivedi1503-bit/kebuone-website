import { NextResponse } from "next/server";

import { connectDB } from "@/lib/mongodb";
import { firebaseUserOwnsRider, getVerifiedFirebaseUser } from "@/lib/requestAuth";
import {
  ACTIVE_RIDE_LOCATION_CONSENT_TEXT,
  ACTIVE_RIDE_LOCATION_CONSENT_VERSION,
  RIDER_AGREEMENT_TEXT,
  RIDER_AGREEMENT_VERSION,
} from "@/lib/riderConsent";
import Rider from "@/models/Rider";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const user = await getVerifiedFirebaseUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, message: "Sign in with your registered phone first." },
        { status: 401 }
      );
    }

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, message: "Invalid consent request." },
        { status: 400 }
      );
    }

    if (
      body.riderAgreementAccepted !== true ||
      body.activeRideLocationConsentAccepted !== true
    ) {
      return NextResponse.json(
        { success: false, message: "Both rider and active-ride location consents are required." },
        { status: 400 }
      );
    }

    await connectDB();
    const rider = await Rider.findOne({
      firebaseUid: user.uid,
      isDeleted: { $ne: true },
    });

    if (!rider || !firebaseUserOwnsRider(user, rider as any)) {
      return NextResponse.json(
        { success: false, message: "No rider profile is linked to this verified phone." },
        { status: 404 }
      );
    }

    const acceptedAt = new Date();
    if (
      !rider.riderAgreementAccepted ||
      rider.riderAgreementVersion !== RIDER_AGREEMENT_VERSION
    ) {
      rider.riderAgreementAccepted = true;
      rider.riderAgreementVersion = RIDER_AGREEMENT_VERSION;
      rider.riderAgreementAcceptedAt = acceptedAt;
      rider.riderAgreementAcceptedName = rider.fullName;
      rider.riderAgreementText = RIDER_AGREEMENT_TEXT;
    }

    if (
      !rider.activeRideLocationConsentAccepted ||
      rider.activeRideLocationConsentVersion !==
        ACTIVE_RIDE_LOCATION_CONSENT_VERSION
    ) {
      rider.activeRideLocationConsentAccepted = true;
      rider.activeRideLocationConsentVersion =
        ACTIVE_RIDE_LOCATION_CONSENT_VERSION;
      rider.activeRideLocationConsentAcceptedAt = acceptedAt;
      rider.activeRideLocationConsentAcceptedName = rider.fullName;
      rider.activeRideLocationConsentText =
        ACTIVE_RIDE_LOCATION_CONSENT_TEXT;
    }

    await rider.save({ validateModifiedOnly: true });
    return NextResponse.json({
      success: true,
      message: "Rider and active-ride location consents are recorded.",
      data: {
        riderId: rider.riderId,
        riderAgreementVersion: rider.riderAgreementVersion,
        riderAgreementAcceptedAt: rider.riderAgreementAcceptedAt,
        activeRideLocationConsentVersion:
          rider.activeRideLocationConsentVersion,
        activeRideLocationConsentAcceptedAt:
          rider.activeRideLocationConsentAcceptedAt,
      },
    });
  } catch (error) {
    console.error("RIDER CONSENT SAVE ERROR:", error);
    return NextResponse.json(
      { success: false, message: "Could not save rider consent." },
      { status: 500 }
    );
  }
}
