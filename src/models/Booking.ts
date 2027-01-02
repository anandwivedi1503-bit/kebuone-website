import mongoose from "mongoose";

const BatteryRideSnapshotSchema = new mongoose.Schema(
  {
    percentage: { type: Number, min: 0, max: 100, default: null },
    batteryId: { type: String, trim: true, uppercase: true, default: "" },
    source: {
      type: String,
      enum: ["IOT_DEVICE", "BATTERYSMART_API", "STAFF_SWAP", "STAFF_INSPECTION", "RIDER_PHOTO", "UNAVAILABLE"],
      default: "UNAVAILABLE",
    },
    recordedBy: { type: String, trim: true, maxlength: 100, default: "" },
    observedAt: Date,
    capturedAt: { type: Date, default: Date.now },
    fresh: { type: Boolean, default: false },
  },
  { _id: false }
);

const BatteryRapidDropAlertSchema = new mongoose.Schema(
  {
    batteryId: { type: String, trim: true, uppercase: true, default: "" },
    fromPercentage: { type: Number, min: 0, max: 100 },
    toPercentage: { type: Number, min: 0, max: 100 },
    dropPercentagePoints: { type: Number, min: 0, max: 100 },
    windowMinutes: { type: Number, min: 0 },
    observedAt: { type: Date, required: true },
    source: { type: String, trim: true, default: "IOT_DEVICE" },
    packLinked: { type: Boolean, default: false },
    reviewStatus: { type: String, enum: ["OPEN", "REVIEWED"], default: "OPEN" },
  },
  { _id: false }
);

const BookingSchema = new mongoose.Schema(
  {
    // Booking Details
    bookingId: {
  type: String,
  required: true,
  unique: true,
  trim: true,
  uppercase: true,
},

bookingRequestId: {
    type: String,
    unique: true,
    sparse: true,
},

    bookingDate: {
      type: Date,
      default: Date.now,
    },

    bookingTime: {
  type: Date,
  default: Date.now,
},

    // Customer Details
riderId: {
  type: String,
  default: "",
},

userId: {
  type: mongoose.Schema.Types.ObjectId,
  ref: "Rider",
},

userName: {
  type: String,
  trim: true,
  maxlength: 80,
  default: "",
},

userPhone: {
  type: String,
  trim: true,
  minlength: 10,
  maxlength: 10,
  match: /^[6-9]\d{9}$/,
  default: "",
},

userEmail: {
  type: String,
  trim: true,
  lowercase: true,
  maxlength: 120,
  default: "",
},

    // Vehicle Details
   vehicleId: {
  type: String,
  required: true,
  trim: true,
  index: true,
},

vehicleNumber: {
  type: String,
  trim: true,
  uppercase: true,
  default: "",
},

vehicleStickerCode: {
  type: String,
  trim: true,
  match: /^\d{3}$/,
  default: "",
},

chassisNumber: {
  type: String,
  trim: true,
  uppercase: true,
  default: "",
},

    vehicleType: {
      type: String,
      default: "Electric Scooter",
    },

    vehicleModel: {
  type: String,
  default: "",
},

    batteryType: {
      type: String,
      enum: ["Chargeable", "Swappable"],
      default: "Chargeable",
    },

    batteryPercentage: {
    type: Number,
    default: 100,
    min: 0,
    max: 100,
},

    batteryStartSnapshot: { type: BatteryRideSnapshotSchema, default: undefined },
    batteryEndSnapshot: { type: BatteryRideSnapshotSchema, default: undefined },
    batteryDropPercentagePoints: { type: Number, min: 0, max: 100, default: null },
    batteryRapidDropAlerts: { type: [BatteryRapidDropAlertSchema], default: [] },

    registrationType: {
      type: String,
      enum: ["RTO", "Non-RTO"],
      default: "RTO",
    },

    // Rental Details
    rentalMode: {
      type: String,
      enum: [
  "Hourly",
  "Daily",
  "Weekly",
  "Monthly",
  "Rent To Own",
],
      default: "Daily",
    },

    rentalPaymentMode: {
      type: String,
      enum: ["UPFRONT", "DAILY", "PERIOD_END", "TERM_END"],
      default: "UPFRONT",
    },
    rentalConfirmedThrough: Date,
    rentalBaseAmount: { type: Number, min: 0 },
    rentalBaseEndDate: Date,
    rentalBaseClosedAt: Date,
    rentalBasePlanId: { type: String, trim: true, maxlength: 40 },
    rentalBasePlanName: { type: String, trim: true, maxlength: 80 },
    rentalBaseMode: { type: String, enum: ["Daily", "Weekly", "Monthly"] },
    rentalBaseUnits: { type: Number, min: 1 },
    rentalBasePaymentMode: { type: String, enum: ["UPFRONT", "DAILY", "PERIOD_END", "TERM_END"] },
    rentalContractTotal: Number,
    rentalReturnCredit: { type: Number, default: 0 },
    rentalExtensions: {
      type: [{
        extensionId: { type: String, trim: true, maxlength: 80 },
        kind: { type: String, enum: ["EXTENSION", "PLAN_CHANGE"], default: "EXTENSION" },
        recordSource: { type: String, enum: ["LIVE", "HISTORICAL"], default: "LIVE" },
        planId: { type: String, trim: true, maxlength: 40 },
        planName: { type: String, trim: true, maxlength: 80 },
        previousPlanId: { type: String, trim: true, maxlength: 40 },
        reason: { type: String, trim: true, maxlength: 400 },
        mode: { type: String, enum: ["Daily", "Weekly", "Monthly"] },
        units: { type: Number, min: 1 },
        startsAt: Date,
        endsAt: Date,
        closedAt: Date,
        rentalAmount: { type: Number, min: 0 },
        taxableAmount: { type: Number, min: 0 },
        gstAmount: { type: Number, min: 0 },
        paymentSchedule: { type: String, enum: ["UPFRONT", "DAILY", "PERIOD_END", "TERM_END"] },
        depositRequired: { type: Number, min: 0 },
        depositGapAdded: { type: Number, min: 0 },
        createdAt: Date,
        createdBy: { type: String, trim: true, maxlength: 80 },
      }],
      default: [],
    },
    planTransitionToBookingId: { type: String, trim: true, default: "" },
    planTransitionAt: Date,
    planTransitionBy: { type: String, trim: true, maxlength: 80, default: "" },
    planTransitionReason: { type: String, trim: true, maxlength: 400, default: "" },
    vehicleAssignmentHistory: {
      type: [{
        fromVehicleId: { type: String, trim: true, maxlength: 80 },
        toVehicleId: { type: String, trim: true, maxlength: 80 },
        reason: { type: String, trim: true, maxlength: 400 },
        oldVehicleStatus: { type: String, trim: true, maxlength: 40 },
        changedAt: Date,
        changedBy: { type: String, trim: true, maxlength: 80 },
      }],
      default: [],
    },

    // Immutable snapshot of the selected EVUDDY rental tier at booking time.
    rentalPlanId: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      maxlength: 40,
    },
    rentalPlanName: {
      type: String,
      trim: true,
      default: "",
      maxlength: 80,
    },
    batterySwapsIncluded: {
      type: Number,
      default: 0,
      min: 0,
    },
    batterySwapsUsed: { type: Number, default: 0, min: 0 },
    batterySwapUsageDay: { type: String, trim: true, default: "", maxlength: 10 },
    batterySwapsUnlimited: {
      type: Boolean,
      default: false,
    },
    rentalServiceLevel: {
      type: String,
      trim: true,
      default: "",
      maxlength: 100,
    },

    dailyRate: {
      type: Number,
      default: 0,
      min: 0,
    },

    weeklyRate: {
      type: Number,
      default: 0,
      min: 0,
    },

    monthlyRate: {
      type: Number,
      default: 0,
      min: 0,
    },

    hourlyRate: {
  type: Number,
  default: 0,
  min: 0,
},

rentToOwnDailyRate: {
  type: Number,
  default: 0,
  min: 0,
},

rentToOwnMonths: {
  type: Number,
  default: 0,
  min: 0,
},

rentToOwnCompletedDays: {
  type: Number,
  default: 0,
  min: 0,
},

remainingRentToOwnDays: {
  type: Number,
  default: 0,
  min: 0,
},

ownershipTransferred: {
  type: Boolean,
  default: false,
},

ownershipTransferredAt: Date,

rtoNomineeName: {
  type: String,
  trim: true,
  maxlength: 80,
  default: "",
},

rtoNomineeRelation: {
  type: String,
  trim: true,
  maxlength: 40,
  default: "",
},

rtoGuardianName: {
  type: String,
  trim: true,
  maxlength: 80,
  default: "",
},

rtoEmergencyPhone: {
  type: String,
  trim: true,
  maxlength: 10,
  default: "",
},

rtoEmail: {
  type: String,
  trim: true,
  lowercase: true,
  maxlength: 120,
  default: "",
},

rtoPermanentAddress: {
  type: String,
  trim: true,
  maxlength: 240,
  default: "",
},

rtoOccupation: {
  type: String,
  trim: true,
  maxlength: 80,
  default: "",
},

rtoAgreementAccepted: {
  type: Boolean,
  default: false,
},

rtoAgreementAcceptedAt: Date,

rtoCertificateNumber: {
  type: String,
  trim: true,
  default: "",
},

rtoInstallmentsPaid: {
  type: Number,
  default: 0,
  min: 0,
},

rtoNextInstallmentAt: Date,

rtoNextInstallmentAmount: {
  type: Number,
  default: 0,
  min: 0,
},

    rentalStartDate: {
  type: Date,
  required: true,
},

rentalEndDate: {
  type: Date,
  required: true,
},

/** Hourly plans: number of hours booked (GST-inclusive rate × hours). */
rentalHours: {
  type: Number,
  default: 1,
  min: 1,
  max: 72,
},

/** Number of daily, weekly, or monthly rental packages in this booking. */
rentalUnits: {
  type: Number,
  default: 1,
  min: 1,
  max: 365,
},

    actualRideStart: Date,

actualRideEnd: Date,

riderReturnedAt: Date,

rideEndRequestedAt: Date,

lateReturnMinutes: { type: Number, default: 0, min: 0 },

lateReturnReviewRequired: { type: Boolean, default: false },

lateReturnReviewedAt: Date,

lateReturnReviewedBy: { type: String, trim: true, maxlength: 100, default: "" },

lateReturnReviewNote: { type: String, trim: true, maxlength: 500, default: "" },

rideStartEvidenceMissingAtReturn: { type: Boolean, default: false },

rideStartEvidenceMissingNotedAt: Date,

completedAt: Date,

expectedReturnDate: Date,

totalRideMinutes: {
  type: Number,
  default: 0,
  min: 0,
},

rideDistanceKm: {
  type: Number,
  default: 0,
  min: 0,
},

startOdometer: {
  type: Number,
  default: 0,
  min: 0,
},

endOdometer: {
  type: Number,
  default: 0,
  min: 0,
},

    // Hub Details
    startHub: {
  type: String,
  trim: true,
  default: "",
},

pickupHubName: {
  type: String,
  trim: true,
  default: "",
},

currentHub: {
  type: String,
  trim: true,
  default: "",
},

pickupCity: {
  type: String,
  trim: true,
  default: "",
},

lastLatitude: {
  type: Number,
  default: null,
},

lastLongitude: {
  type: Number,
  default: null,
},

lastGpsAt: {
  type: Date,
  default: null,
},

endHub: {
  type: String,
  trim: true,
  default: "",
},
   pickupLatitude: {
  type: Number,
  default: 0,
},

pickupLongitude: {
  type: Number,
  default: 0,
},

dropLatitude: {
  type: Number,
  default: 0,
},

dropLongitude: {
  type: Number,
  default: 0,
},

    // Financial Details
    securityDeposit: {
      type: Number,
      default: 0,
      min: 0,
    },

    /** Advertised refundable deposit; the rider-facing amount stays ₹2,500. */
    securityDepositRequired: {
      type: Number,
      min: 0,
    },

    /** Actual amount received and held for this booking (legacy docs fall back to securityDeposit). */
    securityDepositHeld: {
      type: Number,
      min: 0,
    },

    /** Lifetime deposit amount collected; retained after a refund for rider/admin history. */
    securityDepositCollected: {
      type: Number,
      default: 0,
      min: 0,
    },

    // A renewal moves an existing deposit; it is not a new receipt.
    securityDepositCarried: { type: Number, min: 0, default: 0 },
    depositOriginBookingId: { type: String, trim: true, default: "" },
    depositTransferredToBookingId: { type: String, trim: true, default: "" },
    renewedFromBookingId: { type: String, trim: true, default: "" },

    /** Admin-only difference between the advertised amount and actual held amount. */
    securityDepositShortfall: {
      type: Number,
      default: 0,
      min: 0,
    },

    /** Company accepted the held deposit at or above the pickup minimum. */
    securityDepositAccepted: { type: Boolean, default: false },

    firstRideFree: {
      type: Boolean,
      default: false,
    },

    // Referral days are reserved against rental charges and restored if the reservation is cancelled.
    rentalAmountBeforeReferral: { type: Number, default: 0, min: 0 },
    referralRewardDaysApplied: { type: Number, default: 0, min: 0 },
    referralRentalDiscountAmount: { type: Number, default: 0, min: 0 },
    referralRewardReturned: { type: Boolean, default: false },

    advancePaid: {
      type: Number,
      default: 0,
      min: 0,
    },

    totalAmount: {
      type: Number,
      default: 0,
      min: 0,
    },

    gstAmount: {
      type: Number,
      default: 0,
      min: 0,
    },

    cgstAmount: {
      type: Number,
      default: 0,
      min: 0,
    },

    sgstAmount: {
      type: Number,
      default: 0,
      min: 0,
    },

    cgstRate: {
      type: Number,
      default: 0.025,
      min: 0,
    },

    sgstRate: {
      type: Number,
      default: 0.025,
      min: 0,
    },

    rateApplied: {
  type: Number,
  default: 0,
  min: 0,
},

    receivedAmount: {
      type: Number,
      default: 0,
      min: 0,
    },

    pendingAmount: {
      type: Number,
      default: 0,
      min: 0,
    },

    paymentDue: {
  type: Number,
  default: 0,
  min: 0,
},

   refundAmount: {
  type: Number,
  default: 0,
  min: 0,
},

    securityDepositRefunded: {
      type: Boolean,
      default: false,
    },

    /** Idempotency marker for the single active deposit refund request per booking. */
    securityDepositRefundRequestId: {
      type: String,
      trim: true,
      default: "",
    },

    securityDepositHoldReleased: {
      type: Boolean,
      default: false,
    },

    // Payment
    paymentMode: {
  type: String,
  enum: ["Cash", "UPI", "Card", "Bank Transfer", "Razorpay", "Wallet"],
  default: "Razorpay",
},
    // Rider-selected cash-at-yard intent. This is a payment preference only;
    // it never marks a payment as received or creates an OTP by itself.
    cashAtYardRequestedAt: Date,
    paymentDate: Date,

    razorpayOrderId: {
  type: String,
  trim: true,
  default: "",
},

razorpayPaymentId: {
  type: String,
  trim: true,
  default: "",
},

    paymentStatus: {
      type: String,
      enum: ["Pending", "Partial", "Paid"],
      default: "Pending",
    },

    // Ride Status
    rideStatus: {
  type: String,
  enum: [
    "Booked",
    "Reserved",
    "Payment Pending",
    "Ready For Pickup",
    "In Ride",
    "Completed",
    "Cancelled",
  ],
  default: "Booked",
},

    // Reference
    referenceBy: {
  type: String,
  trim: true,
  maxlength: 100,
  default: "",
},

    
  returnRequestedAt: { type: Date },
  returnRequestedBy: { type: String, trim: true, maxlength: 100 },
  returnRequestReason: { type: String, trim: true, maxlength: 500 },

  cancellationReason: {
  type: String,
  trim: true,
  maxlength: 500,
  default: "",
},

    cancelledBy: {
  type: String,
  trim: true,
  maxlength: 100,
  default: "",
},

remarks: {
  type: String,
  trim: true,
  maxlength: 500,
  default: "",
},

helpdeskNotes: {
  type: String,
  trim: true,
  maxlength: 2000,
  default: "",
},

cashHandoverPhotoUrl: {
  type: String,
  trim: true,
  default: "",
},

cashHandoverPhotoPublicId: {
  type: String,
  trim: true,
  default: "",
},

cashHandoverPhotoVersion: {
  type: Number,
  default: 0,
},

/** Rider app phone GPS (safety) — visible on admin IoT / CRM. */
riderPhoneLat: {
  type: Number,
  default: null,
},
riderPhoneLng: {
  type: Number,
  default: null,
},
riderPhoneAccuracyM: {
  type: Number,
  default: null,
},
riderPhoneUpdatedAt: {
  type: Date,
},
riderEndReminderSentAt: {
  type: Date,
},
riderEndReminderClaimedAt: {
  type: Date,
},

reviewId: {
  type: String,
  trim: true,
  default: "",
  index: true,
},

reviewedAt: {
  type: Date,
},

invoiceGenerated: {
  type: Boolean,
  default: false,
},

invoiceNumber: {
  type: String,
  trim: true,
  default: "",
},

pickupOTP: {
  type: String,
  trim: true,
  maxlength: 6,
  default: "",
  validate: {
    validator(value: string) {
      return !value || /^\d{6}$/.test(value);
    },
    message: "Pickup OTP must be 6 digits when generated.",
  },
},

pickupOTPExpiry: {
  type: Date,
},

pickupOTPVerified: {
  type: Boolean,
  default: false,
},

pickupOTPVerifiedAt: {
  type: Date,
},

handoverIdentityVerifiedAt: {
  type: Date,
},

handoverIdentityVerifiedBy: {
  type: String,
  trim: true,
  maxlength: 100,
  default: "",
},

riderCustodyConfirmedAt: Date,
riderCustodyConfirmedBy: {
  type: String,
  trim: true,
  maxlength: 80,
  default: "",
},

rideStartOTP: {
  type: String,
  trim: true,
  maxlength: 6,
  default: "",
  validate: {
    validator(value: string) {
      return !value || /^\d{6}$/.test(value);
    },
    message: "Ride start OTP must be 6 digits when generated.",
  },
},

rideStartOTPExpiry: {
  type: Date,
},

rideStartOTPVerified: {
  type: Boolean,
  default: false,
},

rideEndOTP: {
  type: String,
  trim: true,
  maxlength: 6,
  default: "",
  validate: {
    validator(value: string) {
      return !value || /^\d{6}$/.test(value);
    },
    message: "Ride end OTP must be 6 digits when generated.",
  },
},

rideEndOTPExpiry: {
  type: Date,
},

rideEndOTPVerified: {
  type: Boolean,
  default: false,
},

rideEndOTPVerifiedAt: {
  type: Date,
},

/** How the yard recorded a returned scooter; staff closure never fabricates an OTP. */
rideEndCloseMethod: {
  type: String,
  enum: ["RIDER_OTP", "STAFF_CONFIRMED"],
  default: "RIDER_OTP",
},
rideEndClosedBy: { type: String, trim: true, maxlength: 80, default: "" },
rideEndCloseReason: { type: String, trim: true, maxlength: 400, default: "" },
rideEndRiderConfirmedAt: Date,
rideEndStaffClosedAt: Date,
rideEndVehicleStatus: { type: String, enum: ["Available", "Maintenance", "Damaged"], default: "Available" },
rideEndVehicleStatusNote: { type: String, trim: true, maxlength: 400, default: "" },

paymentVerifiedAt: Date,

bookingSource: {
  type: String,
  enum: [
    "Mobile App",
    "Admin Panel",
    "Partner",
  ],
  default: "Mobile App",
},

version: {
  type: Number,
  default: 1,
},

updatedBy: {
  type: String,
  trim: true,
  maxlength: 80,
  default: "",
},

isDeleted: {
  type: Boolean,
  default: false,
},

isLegacyDemo: {
  type: Boolean,
  default: false,
  index: true,
},

deletedAt: Date,
  },
  {
    timestamps: true,
  }
);

BookingSchema.index({ createdAt: -1 });

BookingSchema.index({ rideStatus: 1 });

BookingSchema.index({ startHub: 1 });

BookingSchema.index({ vehicleModel: 1 });

BookingSchema.index({ bookingDate: -1 });

BookingSchema.index({
  vehicleId: 1,
});

BookingSchema.index({
  riderId: 1,
});

BookingSchema.index({
  paymentStatus: 1,
});

BookingSchema.index({
  vehicleId: 1,
  rideStatus: 1,
});

BookingSchema.index({
  riderId: 1,
  rideStatus: 1,
});

BookingSchema.index({
  paymentStatus: 1,
  rideStatus: 1,
});

BookingSchema.index({
  rentalStartDate: 1,
});

BookingSchema.index({
  rentalEndDate: 1,
});

BookingSchema.index({
  razorpayOrderId: 1,
});

BookingSchema.index({
  razorpayPaymentId: 1,
});

BookingSchema.index({
    bookingId:1
});

BookingSchema.index({
    userId:1
});

BookingSchema.index({
    currentHub:1
});

BookingSchema.index({
    pickupCity:1
});

BookingSchema.index({
  rideStatus: 1,
  currentHub: 1,
});

BookingSchema.index({
  riderId: 1,
  bookingDate: -1,
});

BookingSchema.index({
  vehicleId: 1,
  bookingDate: -1,
});

BookingSchema.index({
  bookingId: 1,
  version: 1,
});

BookingSchema.index({
  riderId: 1,
  rideStatus: 1,
  paymentStatus: 1,
});

BookingSchema.index({
  razorpayPaymentId: 1,
  paymentStatus: 1,
});

BookingSchema.index({
  paymentStatus: 1,
  rideStatus: 1,
  createdAt: 1,
});

BookingSchema.index({
  rideEndOTP: 1,
});

BookingSchema.pre("save", function (next) {

    if (this.userEmail) {
        this.userEmail = this.userEmail.trim().toLowerCase();
    }

    if (this.vehicleNumber) {
        this.vehicleNumber = this.vehicleNumber.trim().toUpperCase();
    }

    if (this.chassisNumber) {
        this.chassisNumber = this.chassisNumber.trim().toUpperCase();
    }

    next();
});

export default mongoose.models.Booking ||
  mongoose.model("Booking", BookingSchema); 
