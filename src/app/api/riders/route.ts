import { NextResponse } from "next/server";
import mongoose from "mongoose";

import { connectDB } from "@/lib/mongodb";
import Rider from "@/models/Rider";
import Wallet from "@/models/Wallet";
import Counter from "@/models/Counter";
import Booking from "@/models/Booking";
import StaffLead from "@/models/StaffLead";

import { adminAuth } from "@/lib/firebaseAdmin";

import {
  firebaseUserOwnsRider,
  getVerifiedFirebaseUser,
} from "@/lib/requestAuth";

import {
  isAdminAuthenticated,
  sessionHasAnyDashboard,
  getAdminSession,
  unauthorizedResponse,
} from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { riderQualifiesForFirstRideFree } from "@/lib/firstRide";
import { idInScopeFilter, scopedRiderIds } from "@/lib/staffHubScope";
import {
  applyCreatedCursor,
  listResponse,
  parseListQuery,
  withNextCursor,
} from "@/lib/listQuery";

import {
  ensureRiderWallet,
  RiderWalletError,
} from "@/lib/ensureRiderWallet";
import { walletSpendable } from "@/lib/walletMoney";
import { NOT_DELETED_FILTER } from "@/lib/notDeleted";
import { MINIMUM_SECURITY_DEPOSIT } from "@/lib/rentalPlans";
import {
  normalizePickupCityAck,
  pickupCityAckError,
  readRegistrationClient,
} from "@/lib/registrationContract";
import { COMING_THROUGH_OPTIONS, DIRECT_THROUGH } from "@/lib/partnerSegments";
import {
  ACTIVE_RIDE_LOCATION_CONSENT_TEXT,
  ACTIVE_RIDE_LOCATION_CONSENT_VERSION,
  RIDER_AGREEMENT_TEXT,
  RIDER_AGREEMENT_VERSION,
} from "@/lib/riderConsent";

export const runtime = "nodejs";
export const maxDuration = 60;

/* =========================================================
   VALIDATION
========================================================= */

const NAME_REGEX = /^[A-Za-z][A-Za-z\s'.-]{2,79}$/;

const PHONE_REGEX = /^[6-9]\d{9}$/;

const EMAIL_REGEX =
  /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const AADHAAR_REGEX = /^\d{12}$/;

const DRIVING_LICENSE_REGEX =
  /^[A-Z]{2}\d{13}$/;

/* =========================================================
   TYPES
========================================================= */

type ExistingRiderRecord = {
  _id: mongoose.Types.ObjectId;

  riderId: string;

  fullName: string;

  phone: string;

  email?: string;

  firebaseUid?: string;

  approvalStatus:
    | "Under Review"
    | "Approved"
    | "Rejected"
    | "Suspended";

  kycStatus:
    | "Pending"
    | "Approved"
    | "Rejected";

  status:
    | "Active"
    | "Inactive"
    | "Blocked"
    | "Suspended";

  bookingEnabled: boolean;

  blacklisted: boolean;

  rejectedReason?: string;
  riderAgreementAccepted?: boolean;
  riderAgreementVersion?: string;
  activeRideLocationConsentAccepted?: boolean;
  activeRideLocationConsentVersion?: string;
};

type AdminRiderRecord = {
  _id: mongoose.Types.ObjectId;

  riderId: string;

  fullName: string;

  phone: string;

  email?: string;

  kycStatus: string;

  approvalStatus: string;

  status: string;

  bookingEnabled: boolean;

  activeRide: boolean;

  blacklisted?: boolean;

  aadhaarFrontUrl?: string;

  aadhaarBackUrl?: string;

  licenseFrontUrl?: string;

  licenseBackUrl?: string;

  profilePhotoUrl?: string;
  currentAddress?: string;
  reference1Name?: string;
  reference1Phone?: string;
  reference1Address?: string;
  reference2Name?: string;
  reference2Phone?: string;
  reference2Address?: string;
  reference1DocumentPublicId?: string;
  reference2DocumentPublicId?: string;
  referenceDataConsentAccepted?: boolean;
  referenceDataConsentAcceptedAt?: Date;
  instagramId?: string;
  facebookId?: string;

  comingThrough?: string;
  pickupCityAck?: string;
  aadhaarNumber?: string;
  riderAgreementAccepted?: boolean;
  riderAgreementVersion?: string;
  riderAgreementAcceptedAt?: Date;
  riderAgreementAcceptedName?: string;
  riderAgreementText?: string;
  activeRideLocationConsentAccepted?: boolean;
  activeRideLocationConsentVersion?: string;
  activeRideLocationConsentAcceptedAt?: Date;
  activeRideLocationConsentAcceptedName?: string;
  activeRideLocationConsentText?: string;
  identityMatchVerified?: boolean;
  identityMatchVerifiedAt?: Date;
  identityMatchVerifiedBy?: string;

  createdAt?: Date;

  updatedAt?: Date;

  latestBookingId?: string;

  latestBookingStatus?: string;

  securityDepositRequired?: number | null;

  securityDepositHeld?: number | null;

  securityDepositCollected?: number | null;

  securityDepositPending?: number | null;

  securityDepositRefunded?: boolean;
};

type WalletAdminRecord = {
  riderId: string;

  balance?: number;

  status?: "Active" | "Blocked";
};

/* =========================================================
   HELPERS
========================================================= */

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

/**
 * Normalize Indian phone numbers.
 *
 * Supports:
 *
 * 9876543210
 * +919876543210
 * 919876543210
 * +91 9876543210
 */
function normalizePhone(value: unknown): string {
  const digits = clean(value).replace(/\D/g, "");

  if (!digits) {
    return "";
  }

  if (
    digits.length === 12 &&
    digits.startsWith("91")
  ) {
    return digits.slice(2);
  }

  if (digits.length > 10) {
    return digits.slice(-10);
  }

  return digits;
}

function normalizeLicense(
  value: unknown
): string {
  return clean(value)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function normalizeAadhaar(
  value: unknown
): string {
  return clean(value).replace(/\D/g, "");
}

function optionalString(
  value: unknown
): string | undefined {
  const cleaned = clean(value);

  return cleaned || undefined;
}

function optionalPhone(
  value: unknown
): string | undefined {
  const normalized = normalizePhone(value);

  return normalized || undefined;
}

function isSafeCloudinaryUrl(
  value: unknown
): boolean {
  if (!value) {
    return false;
  }

  try {
    const url = new URL(String(value));

    return (
      url.protocol === "https:" &&
      (url.hostname === "res.cloudinary.com" ||
        url.hostname.endsWith(".cloudinary.com"))
    );
  } catch {
    return false;
  }
}

function isDuplicateKeyError(
  error: unknown
): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    Number(
      (error as { code?: unknown }).code
    ) === 11000
  );
}

/* =========================================================
   SAFE RIDER RESPONSE
========================================================= */

function safeRiderResponse(rider: {
  riderId: string;

  fullName: string;

  phone: string;

  approvalStatus: string;

  kycStatus: string;

  status: string;

  bookingEnabled: boolean;
}) {
  return {
    riderId: rider.riderId,

    fullName: rider.fullName,

    phone: rider.phone,

    approvalStatus:
      rider.approvalStatus,

    kycStatus:
      rider.kycStatus,

    status:
      rider.status,

    bookingEnabled:
      rider.bookingEnabled,
  };
}

/* =========================================================
   POST
   RIDER REGISTRATION
========================================================= */

export async function POST(req: Request) {
  let createdRiderId: string | null = null;

  try {
    /* =====================================================
       DATABASE
    ===================================================== */

    await connectDB();

    /* =====================================================
       READ REQUEST BODY
    ===================================================== */

    let body: Record<string, unknown>;

    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          errorCode: "INVALID_JSON",
          message:
            "Invalid registration request.",
        },
        { status: 400 }
      );
    }

    /* =====================================================
       READ INPUT
    ===================================================== */

    const fullName =
      clean(body.fullName);

    const phone =
      normalizePhone(body.phone);

    const email =
      clean(body.email).toLowerCase().slice(0, 120);

    const aadhaarNumber =
      normalizeAadhaar(body.aadhaarNumber);

    const drivingLicense =
      normalizeLicense(
        body.drivingLicense
      );

    const firebaseIdToken =
      clean(body.firebaseIdToken);

    /* =====================================================
       OPTIONAL INPUT
    ===================================================== */

    const emergencyContactName =
      optionalString(
        body.emergencyContactName
      );

    const emergencyContactPhone =
      optionalPhone(
        body.emergencyContactPhone
      );

    const reference1Name =
      optionalString(
        body.reference1Name
      );

    const reference1Phone =
      optionalPhone(
        body.reference1Phone
      );

    const reference2Name =
      optionalString(
        body.reference2Name
      );

    const reference2Phone =
      optionalPhone(
        body.reference2Phone
      );

    const currentAddress = optionalString(body.currentAddress)?.slice(0, 500) || "";
    const reference1Address = optionalString(body.reference1Address)?.slice(0, 500) || "";
    const reference2Address = optionalString(body.reference2Address)?.slice(0, 500) || "";
    const reference1DocumentPublicId = clean(body.reference1DocumentPublicId).slice(0, 255);
    const reference2DocumentPublicId = clean(body.reference2DocumentPublicId).slice(0, 255);
    const referenceDataConsentAccepted = body.referenceDataConsentAccepted === true;

    const hasReferenceData = Boolean(
      reference1Name || reference1Phone || reference1Address || reference1DocumentPublicId ||
      reference2Name || reference2Phone || reference2Address || reference2DocumentPublicId
    );

    const instagramId =
      optionalString(
        body.instagramId
      )?.slice(0, 100);

    const facebookId =
      optionalString(
        body.facebookId
      )?.slice(0, 100);

    const comingThroughRaw = clean(body.comingThrough);
    const comingThrough =
      !comingThroughRaw ||
      (COMING_THROUGH_OPTIONS as readonly string[]).includes(comingThroughRaw)
        ? comingThroughRaw || DIRECT_THROUGH
        : DIRECT_THROUGH;

    const referralCode = clean(body.referralCode).toUpperCase();
    const pickupCityAck = normalizePickupCityAck(body.pickupCityAck);
    const registrationClient = readRegistrationClient(req.headers);
    const riderAgreementAccepted = body.riderAgreementAccepted === true;
    const activeRideLocationConsentAccepted = body.activeRideLocationConsentAccepted === true;

    /* =====================================================
       DOCUMENT URLS
    ===================================================== */

    const aadhaarFrontUrl =
      clean(body.aadhaarFrontUrl);

    const aadhaarBackUrl =
      clean(body.aadhaarBackUrl);

    const licenseFrontUrl =
      clean(body.licenseFrontUrl);

    const licenseBackUrl =
      clean(body.licenseBackUrl);

    const profilePhotoUrl =
      clean(body.profilePhotoUrl);

    /* =====================================================
       BASIC VALIDATION
    ===================================================== */

    const errors: string[] = [];

    if (reference1DocumentPublicId && !reference1DocumentPublicId.startsWith("kebuone/kyc/reference-documents/")) {
      errors.push("Reference 1 document upload is invalid. Please upload it again.");
    }
    if (reference2DocumentPublicId && !reference2DocumentPublicId.startsWith("kebuone/kyc/reference-documents/")) {
      errors.push("Reference 2 document upload is invalid. Please upload it again.");
    }
    if (hasReferenceData && !referenceDataConsentAccepted) {
      errors.push("Confirm that both references agreed to share these details for EVUDDY verification.");
    }

    if (!firebaseIdToken) {
      errors.push(
        "Phone OTP verification is required."
      );
    }

    if (!NAME_REGEX.test(fullName)) {
      errors.push(
        "Enter a valid full name."
      );
    }

    if (!PHONE_REGEX.test(phone)) {
      errors.push(
        "Enter a valid Indian mobile number."
      );
    }

    if (!EMAIL_REGEX.test(email)) {
      errors.push(
        "Enter a valid email address."
      );
    }

    if (!riderAgreementAccepted || !activeRideLocationConsentAccepted) {
      errors.push("Accept the rider responsibility agreement and active-ride location notice to register.");
    }

    if (!AADHAAR_REGEX.test(aadhaarNumber)) {
      errors.push(
        "Aadhaar number must be exactly 12 digits."
      );
    }

    /*
     * Driving license is optional.
     */

    if (
      drivingLicense &&
      !DRIVING_LICENSE_REGEX.test(
        drivingLicense
      )
    ) {
      errors.push(
        "Enter a valid driving license number."
      );
    }

    /* =====================================================
       REFERENCE PHONE VALIDATION
    ===================================================== */

    if (!reference1Name) {
      errors.push("Reference 1 name is required.");
    }
    if (!reference1Phone) {
      errors.push("Reference 1 phone number is required.");
    }

    if (
      emergencyContactPhone &&
      !PHONE_REGEX.test(
        emergencyContactPhone
      )
    ) {
      errors.push(
        "Emergency contact phone number is invalid."
      );
    }

    if (
      reference1Phone &&
      !PHONE_REGEX.test(
        reference1Phone
      )
    ) {
      errors.push(
        "Reference 1 phone number is invalid."
      );
    }

    if (
      reference2Phone &&
      !PHONE_REGEX.test(
        reference2Phone
      )
    ) {
      errors.push(
        "Reference 2 phone number is invalid."
      );
    }

    /* =====================================================
       REQUIRED DOCUMENTS
    ===================================================== */

    if (!aadhaarFrontUrl) {
      errors.push(
        "Aadhaar Front is required."
      );
    }

    if (!aadhaarBackUrl) {
      errors.push(
        "Aadhaar Back is required."
      );
    }

    if (!profilePhotoUrl) {
      errors.push(
        "Profile photo is required."
      );
    }

    /* =====================================================
       DOCUMENT URL VALIDATION
    ===================================================== */

    const documents = [
      {
        label: "Aadhaar Front",
        url: aadhaarFrontUrl,
        required: true,
      },
      {
        label: "Aadhaar Back",
        url: aadhaarBackUrl,
        required: true,
      },
      {
        label: "Driving License Front",
        url: licenseFrontUrl,
        required: false,
      },
      {
        label: "Driving License Back",
        url: licenseBackUrl,
        required: false,
      },
      {
        label: "Profile Photo",
        url: profilePhotoUrl,
        required: true,
      },
    ];

    for (const document of documents) {
      if (!document.url) {
        if (document.required) {
          errors.push(
            `${document.label} is required.`
          );
        }

        continue;
      }

      if (
        !isSafeCloudinaryUrl(
          document.url
        )
      ) {
        errors.push(
          `${document.label} must be uploaded through the approved document upload service.`
        );
      }
    }

    /* =====================================================
       DUPLICATE DOCUMENT PROTECTION
    ===================================================== */

    if (
      aadhaarFrontUrl &&
      aadhaarBackUrl &&
      aadhaarFrontUrl ===
        aadhaarBackUrl
    ) {
      errors.push(
        "Aadhaar Front and Aadhaar Back cannot be the same file."
      );
    }

    if (
      licenseFrontUrl &&
      licenseBackUrl &&
      licenseFrontUrl ===
        licenseBackUrl
    ) {
      errors.push(
        "Driving License Front and Driving License Back cannot be the same file."
      );
    }

    if (
      aadhaarFrontUrl &&
      licenseFrontUrl &&
      aadhaarFrontUrl ===
        licenseFrontUrl
    ) {
      errors.push(
        "Aadhaar and Driving License cannot use the same document."
      );
    }

    if (
      profilePhotoUrl &&
      [
        aadhaarFrontUrl,
        aadhaarBackUrl,
        licenseFrontUrl,
        licenseBackUrl,
      ].includes(profilePhotoUrl)
    ) {
      errors.push(
        "Profile photo must be different from uploaded documents."
      );
    }

    /* =====================================================
       NAME VALIDATION
    ===================================================== */

    if (
      reference1Name &&
      !NAME_REGEX.test(
        reference1Name
      )
    ) {
      errors.push(
        "Reference Person 1 name is invalid."
      );
    }

    if (
      reference2Name &&
      !NAME_REGEX.test(
        reference2Name
      )
    ) {
      errors.push(
        "Reference Person 2 name is invalid."
      );
    }

    /* =====================================================
       RETURN VALIDATION ERRORS
    ===================================================== */

    if (errors.length > 0) {
      return NextResponse.json(
        {
          success: false,
          errorCode:
            "VALIDATION_ERROR",
          errors,
          message:
            errors.join(" "),
        },
        { status: 400 }
      );
    }

    /* =====================================================
       FIREBASE VERIFICATION
    ===================================================== */

    let decodedToken;

    try {
      decodedToken =
        await adminAuth.verifyIdToken(
          firebaseIdToken
        );
    } catch (error) {
      console.error(
        "FIREBASE TOKEN VERIFICATION ERROR:",
        error
      );

      return NextResponse.json(
        {
          success: false,
          errorCode:
            "INVALID_FIREBASE_TOKEN",
          message:
            "Invalid or expired Firebase verification. Please verify OTP again.",
        },
        { status: 401 }
      );
    }

    /* =====================================================
       FIREBASE UID
    ===================================================== */

    if (!decodedToken.uid) {
      return NextResponse.json(
        {
          success: false,
          errorCode:
            "INVALID_FIREBASE_ACCOUNT",
          message:
            "Invalid Firebase account.",
        },
        { status: 401 }
      );
    }

    /* =====================================================
       VERIFIED FIREBASE PHONE
    ===================================================== */

    const verifiedPhone =
      normalizePhone(
        decodedToken.phone_number
      );

    if (
      !verifiedPhone ||
      verifiedPhone !== phone
    ) {
      return NextResponse.json(
        {
          success: false,
          errorCode:
            "PHONE_MISMATCH",
          field: "phone",
          message:
            "The verified phone number does not match the registration phone number.",
        },
        { status: 400 }
      );
    }

    /* =====================================================
       EXISTING RIDER CHECK
       
       IMPORTANT:
       Firebase UID is checked first.

       This allows the same authenticated rider
       to safely retry the registration request
       without creating a second rider.
    ===================================================== */

    const existingByFirebase =
  await Rider.findOne({
    firebaseUid: decodedToken.uid,
    $or: [
      { isDeleted: false },
      { isDeleted: { $exists: false } },
    ],
  })
        .select(
          [
            "_id",
            "riderId",
            "fullName",
            "phone",
            "email",
            "firebaseUid",
            "approvalStatus",
            "kycStatus",
            "status",
            "bookingEnabled",
            "blacklisted",
            "rejectedReason",
            "riderAgreementAccepted",
            "riderAgreementVersion",
            "activeRideLocationConsentAccepted",
            "activeRideLocationConsentVersion",
          ].join(" ")
        )
        .lean<ExistingRiderRecord | null>();

    if (existingByFirebase) {
      // A returning, OTP-authenticated rider may record the new version of both notices.
      if (riderAgreementAccepted && activeRideLocationConsentAccepted) {
        const acceptedAt = new Date();
        await Rider.updateOne(
          { _id: existingByFirebase._id },
          {
            $set: {
              riderAgreementAccepted: true,
              riderAgreementVersion: RIDER_AGREEMENT_VERSION,
              riderAgreementAcceptedAt: existingByFirebase.riderAgreementVersion === RIDER_AGREEMENT_VERSION ? undefined : acceptedAt,
              riderAgreementAcceptedName: fullName,
              riderAgreementText: RIDER_AGREEMENT_TEXT,
              activeRideLocationConsentAccepted: true,
              activeRideLocationConsentVersion: ACTIVE_RIDE_LOCATION_CONSENT_VERSION,
              activeRideLocationConsentAcceptedAt: existingByFirebase.activeRideLocationConsentVersion === ACTIVE_RIDE_LOCATION_CONSENT_VERSION ? undefined : acceptedAt,
              activeRideLocationConsentAcceptedName: fullName,
              activeRideLocationConsentText: ACTIVE_RIDE_LOCATION_CONSENT_TEXT,
            },
          }
        );
      }
      try {
        await ensureRiderWallet(
          {
            _id: existingByFirebase._id,
            riderId: existingByFirebase.riderId,
            fullName: existingByFirebase.fullName,
            phone: existingByFirebase.phone,
            approvalStatus:
              existingByFirebase.approvalStatus,
            kycStatus:
              existingByFirebase.kycStatus,
            status:
              existingByFirebase.status,
            bookingEnabled:
              existingByFirebase.bookingEnabled,
            blacklisted:
              existingByFirebase.blacklisted,
          },
          "System"
        );
      } catch (walletError) {
        console.error(
          "WALLET REPAIR FAILED FOR EXISTING RIDER:",
          walletError
        );

        if (
          walletError instanceof
          RiderWalletError
        ) {
          return NextResponse.json(
            {
              success: false,
              errorCode:
                walletError.code,
              message:
                walletError.message,
            },
            { status: 409 }
          );
        }

        return NextResponse.json(
          {
            success: false,
            errorCode:
              "WALLET_CREATION_FAILED",
            message:
              "Rider account exists, but the wallet could not be synchronized.",
          },
          { status: 500 }
        );
      }

      return buildExistingRiderResponse(
        existingByFirebase,
        "firebaseUid"
      );
    }

    /* =====================================================
       DUPLICATE FIELD CHECKS
       
       Firebase UID did not already belong to a rider.
       Now protect phone/email/Aadhaar/license.
    ===================================================== */

    const activeRiderFilter = {
  $or: [
    { isDeleted: false },
    { isDeleted: { $exists: false } },
  ],
};

const duplicateChecks: Array<{
  field: string;
  value: string;
  query: Record<string, unknown>;
}> = [
  {
    field: "phone",
    value: phone,
    query: {
      $and: [
        activeRiderFilter,
        { phone },
      ],
    },
  },
  {
    field: "email",
    value: email,
    query: {
      $and: [
        activeRiderFilter,
        { email },
      ],
    },
  },
  {
    field: "aadhaarNumber",
    value: aadhaarNumber,
    query: {
      $and: [
        activeRiderFilter,
        { aadhaarNumber },
      ],
    },
  },
];

if (drivingLicense) {
  duplicateChecks.push({
    field: "drivingLicense",
    value: drivingLicense,
    query: {
      $and: [
        activeRiderFilter,
        { drivingLicense },
      ],
    },
  });
}

    for (const check of duplicateChecks) {
      if (!check.value) {
        continue;
      }

      const duplicate =
        await Rider.findOne(
          check.query
        )
          .select(
            [
              "_id",
              "riderId",
              "fullName",
              "phone",
              "email",
              "pickupCityAck",
              "firebaseUid",
              "approvalStatus",
              "kycStatus",
              "status",
              "bookingEnabled",
              "blacklisted",
              "rejectedReason",
            ].join(" ")
          )
          .lean<ExistingRiderRecord | null>();

      if (!duplicate) {
        continue;
      }

      const samePhone =
        normalizePhone(duplicate.phone) === phone;
      const sameFirebase =
        String(duplicate.firebaseUid || "").trim() ===
        decodedToken.uid;

      if (samePhone && !sameFirebase) {
        try {
          await Rider.updateOne(
            { _id: duplicate._id },
            { $set: { firebaseUid: decodedToken.uid } }
          );
        } catch (linkError) {
          console.error(
            "FAILED TO LINK FIREBASE UID TO EXISTING RIDER:",
            linkError
          );
        }
      }

      if (samePhone || sameFirebase) {
        return buildExistingRiderResponse(
          duplicate,
          check.field
        );
      }

      const fieldMessages: Record<string, string> = {
        email:
          "This email is already registered with another rider. Use a different email or sign in with the original mobile number.",
        aadhaarNumber:
          "This Aadhaar number is already registered with another rider.",
        drivingLicense:
          "This driving licence is already registered with another rider.",
        phone:
          "This mobile number is already registered with another rider.",
      };

      return NextResponse.json(
        {
          success: false,
          riderExists: false,
          errorCode: "FIELD_ALREADY_REGISTERED",
          field: check.field,
          message:
            fieldMessages[check.field] ||
            "A rider with these details already exists.",
        },
        { status: 409 }
      );
    }

    // Existing riders are returned above; this gate only applies to new accounts.
    // Attribute a code only to a genuinely new rider. Existing registrations return above.
    let referredByRiderId = "";
    if (referralCode) {
      if (!/^(?:[A-F0-9]{12}|[A-F0-9]{16})$/.test(referralCode)) {
        return NextResponse.json({ success: false, errorCode: "INVALID_REFERRAL_CODE", message: "That referral code is not valid. Check it and try again." }, { status: 400 });
      }
      const referrer = await Rider.findOne({
        referralCode,
        isDeleted: { $ne: true },
        status: "Active",
        approvalStatus: "Approved",
        kycStatus: "Approved",
        bookingEnabled: true,
        blacklisted: { $ne: true },
      }).select("riderId phone").lean<{ riderId: string; phone: string } | null>();
      if (!referrer || normalizePhone(referrer.phone) === phone) {
        return NextResponse.json({ success: false, errorCode: "INVALID_REFERRAL_CODE", message: "This referral code is unavailable. Confirm it with the active EVUDDY rider who invited you." }, { status: 400 });
      }
      const priorLead = await StaffLead.findOne({ phone }).select("_id").lean();
      const priorBooking = await Booking.findOne({ userPhone: phone }).select("_id").lean();
      if (priorLead || priorBooking) {
        return NextResponse.json({ success: false, errorCode: "REFERRAL_NOT_ELIGIBLE", message: "Referral rewards are only for new EVUDDY drivers. These details already appear in EVUDDY records." }, { status: 409 });
      }
      referredByRiderId = referrer.riderId;
    }

    const cityAckError = pickupCityAckError(pickupCityAck, registrationClient);
    if (cityAckError) {
      return NextResponse.json(
        {
          success: false,
          errorCode: "SERVICE_CITY_UNAVAILABLE",
          errors: [cityAckError],
          message: cityAckError,
        },
        { status: 422 }
      );
    }

    /* =====================================================
       GENERATE RIDER ID
       
       No MongoDB multi-document transaction is used.
       This preserves compatibility with MongoDB
       deployments where transactions may not be
       available.
    ===================================================== */

    const counter =
      await Counter.findByIdAndUpdate(
        "riderSequence",
        {
          $inc: {
            seq: 1,
          },
        },
        {
          new: true,
          upsert: true,
          setDefaultsOnInsert: true,
        }
      );

    if (!counter) {
      throw new Error(
        "Failed to generate Rider ID."
      );
    }

    const riderId =
      `RDR-${String(
        counter.seq
      ).padStart(6, "0")}`;

    createdRiderId = riderId;

    /* =====================================================
       CREATE RIDER
    ===================================================== */

    let rider;

    try {
      rider =
        await Rider.create({
          /* ==============================
             IDENTITY
          ============================== */

          riderId,

          fullName,

          phone,

          email,

          /* ==============================
             KYC
          ============================== */

          aadhaarNumber,

          drivingLicense:
            drivingLicense ||
            undefined,

          aadhaarFrontUrl,

          aadhaarBackUrl,

          licenseFrontUrl:
            licenseFrontUrl ||
            undefined,

          licenseBackUrl:
            licenseBackUrl ||
            undefined,

          profilePhotoUrl,

          /* ==============================
             EMERGENCY
          ============================== */

          emergencyContactName,

          emergencyContactPhone,

          /* ==============================
             REFERENCES
          ============================== */

          reference1Name,

          reference1Phone,

          currentAddress,
          reference1Address,
          reference1DocumentPublicId,

          reference2Name,

          reference2Phone,
          reference2Address,
          reference2DocumentPublicId,
          referenceDataConsentAccepted,
          referenceDataConsentAcceptedAt: referenceDataConsentAccepted ? new Date() : undefined,

          /* ==============================
             SOCIAL
          ============================== */

          instagramId,

          facebookId,

          comingThrough,

          referralCodeUsed: referralCode,
          referredByRiderId,
          referralStatus: referredByRiderId ? "In Progress" : "None",
          referralClaimedAt: referredByRiderId ? new Date() : undefined,

          pickupCityAck,

          riderAgreementAccepted: true,
          riderAgreementVersion: RIDER_AGREEMENT_VERSION,
          riderAgreementAcceptedAt: new Date(),
          riderAgreementAcceptedName: fullName,
          riderAgreementText: RIDER_AGREEMENT_TEXT,
          activeRideLocationConsentAccepted: true,
          activeRideLocationConsentVersion: ACTIVE_RIDE_LOCATION_CONSENT_VERSION,
          activeRideLocationConsentAcceptedAt: new Date(),
          activeRideLocationConsentAcceptedName: fullName,
          activeRideLocationConsentText: ACTIVE_RIDE_LOCATION_CONSENT_TEXT,

          /* ==============================
             FIREBASE
             SERVER AUTHORITATIVE
          ============================== */

          firebaseUid:
            decodedToken.uid,

          verifiedPhoneNumber:
            decodedToken.phone_number ||
            `+91${phone}`,

          phoneVerified: true,

          lastOtpVerifiedAt:
            new Date(),

          /* ==============================
             INITIAL APPROVAL STATE
          ============================== */

          approvalStatus:
            "Under Review",

          kycStatus:
            "Pending",

          status:
            "Blocked",

          bookingEnabled:
            false,

          /* ==============================
             RIDE STATE
          ============================== */

          activeRide:
            false,

          /* ==============================
             WALLET TOTALS
          ============================== */

          securityDeposit:
            0,

          totalEarnings:
            0,

          todayEarnings:
            0,

          totalWithdrawals:
            0,

          /* ==============================
             BOOKING TOTALS
          ============================== */

          totalBookings:
            0,

          completedBookings:
            0,

          cancelledBookings:
            0,

          averageRating:
            5,

          completedRideDistance:
            0,

          /* ==============================
             SAFETY
          ============================== */

          blacklisted:
            false,

          notificationsEnabled:
            true,

          locationPermission:
            false,

          isDeleted:
            false,
        });
    } catch (error) {
      console.error(
        "RIDER CREATION ERROR:",
        error
      );

      /*
       * A second request may have passed
       * the duplicate lookup at exactly
       * the same time.
       *
       * MongoDB unique indexes remain the
       * final protection.
       */

      if (
        isDuplicateKeyError(error)
      ) {
        return NextResponse.json(
          {
            success: false,
            errorCode:
              "DUPLICATE_RIDER",
            message:
              "A rider with the same phone, email, Aadhaar, driving license or Firebase account already exists.",
          },
          { status: 409 }
        );
      }

      throw error;
    }

    /* =====================================================
       CREATE WALLET
       
       Every new rider must have exactly one
       wallet.
    ===================================================== */

    try {
      await ensureRiderWallet(
        {
          _id: rider._id,
          riderId: rider.riderId,
          fullName: rider.fullName,
          phone: rider.phone,
          approvalStatus:
            rider.approvalStatus,
          kycStatus: rider.kycStatus,
          status: rider.status,
          bookingEnabled:
            rider.bookingEnabled,
          blacklisted:
            rider.blacklisted,
        },
        "System"
      );
    } catch (walletError) {
      console.error(
        "WALLET CREATION FAILED — ROLLING BACK RIDER:",
        walletError
      );

      /*
       * Do not intentionally leave a new rider
       * without a wallet.
       */

      try {
        await Rider.deleteOne({
          _id: rider._id,
        });
      } catch (rollbackError) {
        console.error(
          "RIDER ROLLBACK FAILED:",
          rollbackError
        );
      }

      if (
        walletError instanceof
        RiderWalletError
      ) {
        return NextResponse.json(
          {
            success: false,
            errorCode:
              walletError.code,
            message:
              walletError.message,
          },
          { status: 409 }
        );
      }

      return NextResponse.json(
        {
          success: false,
          errorCode:
            "WALLET_CREATION_FAILED",
          message:
            "Registration could not be completed because the rider wallet could not be created.",
        },
        { status: 500 }
      );
    }

    /* =====================================================
       SUCCESS
    ===================================================== */

    return NextResponse.json(
      {
        success: true,

        errorCode:
          "REGISTRATION_SUCCESS",

        message:
          "Rider Registered Successfully",

        data:
          safeRiderResponse({
            riderId:
              rider.riderId,

            fullName:
              rider.fullName,

            phone:
              rider.phone,

            approvalStatus:
              rider.approvalStatus,

            kycStatus:
              rider.kycStatus,

            status:
              rider.status,

            bookingEnabled:
              rider.bookingEnabled,
          }),
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    console.error(
      "================================================"
    );

    console.error(
      "RIDER REGISTRATION ERROR"
    );

    console.error(
      "Created Rider ID:",
      createdRiderId
    );

    console.error(error);

    console.error(
      "================================================"
    );

    /* =====================================================
       MONGOOSE VALIDATION ERROR
    ===================================================== */

    if (
      error instanceof
      mongoose.Error.ValidationError
    ) {
      return NextResponse.json(
        {
          success: false,

          errorCode:
            "VALIDATION_ERROR",

          message:
            error.message,

          errors:
            Object.values(
              error.errors
            ).map(
              (item) =>
                item.message
            ),
        },
        { status: 400 }
      );
    }

    /* =====================================================
       DUPLICATE KEY
    ===================================================== */

    if (
      isDuplicateKeyError(error)
    ) {
      return NextResponse.json(
        {
          success: false,

          errorCode:
            "DUPLICATE_RIDER",

          message:
            "A rider with the same phone, email, Aadhaar, driving license or Firebase account already exists.",
        },
        { status: 409 }
      );
    }

    /* =====================================================
       UNKNOWN ERROR
    ===================================================== */

    const message =
      error instanceof Error
        ? error.message
        : String(error);

    return NextResponse.json(
      {
        success: false,

        errorCode:
          "REGISTRATION_ERROR",

        message:
          process.env.NODE_ENV ===
          "development"
            ? message
            : "Unable to complete rider registration. Please try again.",
      },
      { status: 500 }
    );
  }
}

/* =========================================================
   EXISTING RIDER RESPONSE
========================================================= */

function buildExistingRiderResponse(
  rider: ExistingRiderRecord,
  field: string
) {
  if (
    rider.blacklisted ||
    rider.status === "Suspended" ||
    rider.approvalStatus === "Suspended"
  ) {
    return NextResponse.json(
      {
        success: false,
        riderExists: true,
        riderId: rider.riderId,
        riderStatus: rider.approvalStatus,
        bookingEnabled: false,
        errorCode: "RIDER_RESTRICTED",
        field,
        message:
          "Your rider account already exists but is currently restricted. Please contact support.",
      },
      { status: 409 }
    );
  }

  if (
    rider.approvalStatus === "Rejected" ||
    rider.kycStatus === "Rejected"
  ) {
    return NextResponse.json(
      {
        success: false,
        riderExists: true,
        riderStatus: "Rejected",
        riderId: rider.riderId,
        bookingEnabled: false,
        errorCode: "RIDER_REJECTED",
        field,
        message:
          clean(rider.rejectedReason) ||
          "Your previous registration was rejected. Please contact support.",
      },
      { status: 409 }
    );
  }

  const fullyApproved =
    rider.approvalStatus === "Approved" &&
    rider.kycStatus === "Approved" &&
    rider.status === "Active" &&
    Boolean(rider.bookingEnabled) &&
    !rider.blacklisted;

  if (fullyApproved) {
    return NextResponse.json(
      {
        success: false,
        riderExists: true,
        riderStatus: "Approved",
        riderId: rider.riderId,
        bookingEnabled: true,
        redirectTo: "/ride-options",
        errorCode: "RIDER_ALREADY_APPROVED",
        field,
        message:
          "Your account is already approved. Continue to Book Bike.",
      },
      { status: 409 }
    );
  }

  if (
    rider.status === "Blocked" &&
    rider.approvalStatus === "Approved" &&
    rider.kycStatus === "Approved"
  ) {
    return NextResponse.json(
      {
        success: false,
        riderExists: true,
        riderId: rider.riderId,
        riderStatus: rider.approvalStatus,
        bookingEnabled: false,
        errorCode: "RIDER_RESTRICTED",
        field,
        message:
          "Your rider account already exists but is currently restricted. Please contact support.",
      },
      { status: 409 }
    );
  }

  return NextResponse.json(
    {
      success: false,
      riderExists: true,
      riderStatus: "Under Review",
      riderId: rider.riderId,
      bookingEnabled: false,
      errorCode: "RIDER_UNDER_REVIEW",
      field,
      message: "Your KYC verification is under review.",
    },
    { status: 409 }
  );
}

/* =========================================================
   GET
   RIDER LOOKUP / ADMIN RIDER DIRECTORY
========================================================= */

export async function GET(req: Request) {
  try {
    await connectDB();

    const { searchParams } =
      new URL(req.url);

    const phone =
      normalizePhone(
        searchParams.get("phone")
      );

    /* =====================================================
       RIDER LOOKUP BY PHONE
    ===================================================== */

    if (phone) {
      if (!PHONE_REGEX.test(phone)) {
        return NextResponse.json(
          {
            success: false,

            errorCode:
              "INVALID_PHONE",

            message:
              "Invalid phone number.",
          },
          { status: 400 }
        );
      }

      const rider =
  await Rider.findOne({
    $and: [
      NOT_DELETED_FILTER,
      {
        $or: [
          { phone },
          { phone: `+91${phone}` },
          { phone: `91${phone}` },
        ],
      },
    ],
  })
          .select(
            [
              "riderId",
              "fullName",
              "phone",
              "email",
              "firebaseUid",
              "approvalStatus",
              "kycStatus",
              "phoneVerified",
              "bookingEnabled",
              "blacklisted",
              "status",
              "profilePhotoUrl",
              "instagramId",
              "facebookId",
              "rejectedReason",
            ].join(" ")
          )
          .lean<{
            riderId: string;

            fullName: string;

            phone: string;

            email?: string;

            firebaseUid?: string;

            approvalStatus: string;

            kycStatus: string;

            phoneVerified: boolean;

            bookingEnabled: boolean;

            blacklisted: boolean;

            status: string;

            rejectedReason?: string;
          } | null>();

      if (!rider) {
        return NextResponse.json(
          {
            success: false,

            errorCode:
              "RIDER_NOT_FOUND",

            message:
              "Rider not found.",
          },
          { status: 404 }
        );
      }

      /* ===================================================
         ADMIN CHECK
      =================================================== */

      const isAdmin = sessionHasAnyDashboard(
        await getAdminSession(),
        ...API_DASHBOARDS.ridersRead
      );

      /* ===================================================
         NORMAL RIDER OWNERSHIP CHECK
      =================================================== */

      if (!isAdmin) {
        const firebaseUser =
          await getVerifiedFirebaseUser(
            req
          );

        if (
          !firebaseUserOwnsRider(
            firebaseUser,
            rider
          )
        ) {
          return unauthorizedResponse();
        }
      }

      /*
       * Firebase UID must never be returned
       * to the browser.
       */

      const {
        firebaseUid,
        ...safeRider
      } = rider;

      void firebaseUid;

      const wallet = await Wallet.findOne({
        riderId: rider.riderId,
        $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
      })
        .select("balance freezeAmount status adminBlocked")
        .lean<{
          balance?: number;
          freezeAmount?: number;
          status?: string;
          adminBlocked?: boolean;
        } | null>();

      const walletBalance = Number(wallet?.balance || 0);
      const walletFreeze = Number(wallet?.freezeAmount || 0);
      const walletAvailable = walletSpendable(wallet);
      const firstRideFree = await riderQualifiesForFirstRideFree(rider.riderId);

      return NextResponse.json({
        success: true,

        data: {
          ...safeRider,
          walletBalance,
          walletFreeze,
          walletAvailable,
          walletStatus: wallet?.adminBlocked ? "Blocked" : wallet?.status || "Blocked",
          firstRideFree,
        },
      });
    }

    /* =====================================================
       ADMIN RIDER DIRECTORY
    ===================================================== */

    const isAdmin = sessionHasAnyDashboard(
      await getAdminSession(),
      ...API_DASHBOARDS.ridersRead
    );

    if (!isAdmin) {
      return unauthorizedResponse();
    }

    const session = await getAdminSession();
    const scopedRiders = await scopedRiderIds(session);
    const riderFilter: Record<string, unknown> = {
    $or: [
      { isDeleted: false },
      { isDeleted: { $exists: false } },
    ],
    };
    Object.assign(riderFilter, idInScopeFilter("riderId", scopedRiders));

    const { page, limit, skip, cursor } = parseListQuery(req);
    const summaryFilter = { ...riderFilter };
    applyCreatedCursor(riderFilter, cursor);

    const [riderRows, riderSummaryRows] = await Promise.all([
      Rider.find(riderFilter)
        .select(
          [
            "_id",
            "riderId",
            "fullName",
            "phone",
            "email",
            "kycStatus",
            "approvalStatus",
            "status",
            "bookingEnabled",
            "activeRide",
            "blacklisted",
            "aadhaarFrontUrl",
            "aadhaarBackUrl",
            "licenseFrontUrl",
            "licenseBackUrl",
            "profilePhotoUrl",
            "currentAddress",
            "reference1Name",
            "reference1Phone",
            "reference1Address",
            "reference1DocumentPublicId",
            "reference2Name",
            "reference2Phone",
            "reference2Address",
            "reference2DocumentPublicId",
            "referenceDataConsentAccepted",
            "referenceDataConsentAcceptedAt",
            "instagramId",
            "facebookId",
            "comingThrough",
            "pickupCityAck",
            "aadhaarNumber",
            "riderAgreementAccepted",
            "riderAgreementVersion",
            "riderAgreementAcceptedAt",
            "riderAgreementAcceptedName",
            "riderAgreementText",
            "activeRideLocationConsentAccepted",
            "activeRideLocationConsentVersion",
            "activeRideLocationConsentAcceptedAt",
            "activeRideLocationConsentAcceptedName",
            "activeRideLocationConsentText",
            "identityMatchVerified",
            "identityMatchVerifiedAt",
            "identityMatchVerifiedBy",
            "createdAt",
            "updatedAt",
          ].join(" ")
        )
        .sort({
          createdAt: -1,
          _id: -1,
        })
        .skip(cursor ? 0 : skip)
        .limit(limit + 1)
        .lean<AdminRiderRecord[]>(),
      cursor ? Promise.resolve([]) : Rider.aggregate([
        { $match: summaryFilter },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            active: { $sum: { $cond: [{ $and: [{ $eq: ["$status", "Active"] }, { $eq: ["$bookingEnabled", true] }, { $ne: ["$blacklisted", true] }] }, 1, 0] } },
            suspended: { $sum: { $cond: [{ $eq: ["$status", "Suspended"] }, 1, 0] } },
            pendingKyc: { $sum: { $cond: [{ $eq: ["$kycStatus", "Pending"] }, 1, 0] } },
            approvedKyc: { $sum: { $cond: [{ $eq: ["$kycStatus", "Approved"] }, 1, 0] } },
            rejectedKyc: { $sum: { $cond: [{ $eq: ["$kycStatus", "Rejected"] }, 1, 0] } },
          },
        },
      ]),
    ]);
    const hasMoreRiders = riderRows.length > limit;
    const riders = hasMoreRiders ? riderRows.slice(0, limit) : riderRows;

    /* =====================================================
       FETCH WALLETS
    ===================================================== */

    const riderIds =
      riders.map(
        (rider) =>
          rider.riderId
      );

    const wallets =
      riderIds.length > 0
        ? await Wallet.find({
            riderId: {
              $in: riderIds,
            },
            $or: [
              { isDeleted: false },
              { isDeleted: { $exists: false } },
            ],
          })
            .select(
              "riderId balance status"
            )
            .lean<WalletAdminRecord[]>()
        : [];

    const riderPhones = riders.map((rider) => normalizePhone(rider.phone)).filter(Boolean);
    const riderPhoneAliases = riderPhones.flatMap((value) => [value, `+91${value}`, `91${value}`]);
    const activeBookings = riderIds.length
      ? await Booking.find({
          $and: [
            NOT_DELETED_FILTER,
            { isLegacyDemo: { $ne: true } },
            {
              $or: [
                { rideStatus: { $in: ["Booked", "Reserved", "Payment Pending", "Ready For Pickup", "In Ride"] } },
                {
                  rideStatus: "Completed",
                  $or: [
                    { securityDepositCollected: { $gt: 0 } },
                    { securityDepositHeld: { $gt: 0 } },
                  ],
                },
              ],
            },
            {
              $or: [
                { riderId: { $in: riderIds } },
                ...(riderPhoneAliases.length ? [{ userPhone: { $in: riderPhoneAliases } }] : []),
              ],
            },
          ],
        })
          .select("riderId userPhone bookingId rideStatus securityDeposit securityDepositRequired securityDepositHeld securityDepositCollected securityDepositShortfall securityDepositRefunded updatedAt createdAt")
          .sort({ updatedAt: -1, createdAt: -1, _id: -1 })
          .lean<Array<{
            riderId?: string;
            userPhone?: string;
            bookingId?: string;
            rideStatus?: string;
            securityDeposit?: number;
            securityDepositRequired?: number;
            securityDepositHeld?: number;
            securityDepositCollected?: number;
            securityDepositShortfall?: number;
            securityDepositRefunded?: boolean;
          }>>()
      : [];

    /* =====================================================
       WALLET MAP
    ===================================================== */

    const walletMap =
      new Map<
        string,
        {
          balance: number;

          status:
            | "Active"
            | "Blocked";
        }
      >(
        wallets.map(
          (wallet) => [
            wallet.riderId,

            {
              balance:
                Number(
                  wallet.balance ??
                    0
                ),

              status:
                wallet.status ??
                "Blocked",
            },
          ]
        )
      );

    const riderIdByPhone = new Map(riders.map((rider) => [normalizePhone(rider.phone), rider.riderId]));
    const activeBookingByRider = new Map<string, (typeof activeBookings)[number]>();
    for (const booking of activeBookings) {
      const key = String(booking.riderId || riderIdByPhone.get(normalizePhone(booking.userPhone)) || "");
      if (key && !activeBookingByRider.has(key)) activeBookingByRider.set(key, booking);
    }

    /* =====================================================
       MERGE RIDER + WALLET
    ===================================================== */

    const data =
      riders.map(
        (rider) => {
          const wallet =
            walletMap.get(
              rider.riderId
            );
          const activeBooking = activeBookingByRider.get(rider.riderId);
          const required = Number(activeBooking?.securityDepositRequired || activeBooking?.securityDeposit || 2500);
          const held = activeBooking?.securityDepositRefunded === true
            ? 0
            : Number(activeBooking?.securityDepositHeld || 0);
          const collected = Number(activeBooking?.securityDepositCollected ?? activeBooking?.securityDepositHeld ?? 0);

          const {
            reference1DocumentPublicId,
            reference2DocumentPublicId,
            ...safeRider
          } = rider;

          return {
            ...safeRider,
            reference1DocumentUrl: reference1DocumentPublicId
              ? `/api/riders/reference-document?riderId=${encodeURIComponent(rider.riderId)}&slot=1`
              : "",
            reference2DocumentUrl: reference2DocumentPublicId
              ? `/api/riders/reference-document?riderId=${encodeURIComponent(rider.riderId)}&slot=2`
              : "",

            walletBalance:
              wallet?.balance ??
              0,

            walletStatus:
              wallet?.status ??
              "Blocked",
            latestBookingId: activeBooking?.bookingId || "",
            latestBookingStatus: activeBooking?.rideStatus || "",
            securityDepositRequired: activeBooking ? required : null,
            securityDepositHeld: activeBooking ? held : null,
            securityDepositCollected: activeBooking ? collected : null,
            securityDepositPending: activeBooking
              ? activeBooking.securityDepositRefunded === true || held + 0.009 >= Math.min(required, MINIMUM_SECURITY_DEPOSIT)
                ? 0
                : Math.max(0, Number((Math.min(required, MINIMUM_SECURITY_DEPOSIT) - held).toFixed(2)))
              : null,
            securityDepositAccepted: activeBooking ? held + 0.009 >= Math.min(required, MINIMUM_SECURITY_DEPOSIT) : false,
            securityDepositShortfall: activeBooking ? Math.max(0, Number((required - held).toFixed(2))) : 0,
            securityDepositRefunded: activeBooking?.securityDepositRefunded === true,
          };
        }
      );

    /* =====================================================
       RESPONSE
    ===================================================== */

    const payload = listResponse(
      data,
      (cursor ? 0 : skip) + data.length + (hasMoreRiders ? 1 : 0),
      cursor ? 1 : page,
      limit
    );
    return NextResponse.json(
      {
        ...withNextCursor(
          payload,
          payload.data[payload.data.length - 1] as
            | { createdAt?: unknown; _id?: unknown }
            | undefined
        ),
        ...(cursor ? {} : { summary: riderSummaryRows[0] || {
          total: 0,
          active: 0,
          suspended: 0,
          pendingKyc: 0,
          approvedKyc: 0,
          rejectedKyc: 0,
        } }),
      }
    );
  } catch (error: unknown) {
    console.error(
      "GET RIDERS ERROR:",
      error
    );

    return NextResponse.json(
      {
        success: false,

        errorCode:
          "RIDERS_FETCH_ERROR",

        message:
          "Unable to fetch rider records.",
      },
      { status: 500 }
    );
  }
}
