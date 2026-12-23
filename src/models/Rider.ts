import mongoose from "mongoose";

const RiderSchema = new mongoose.Schema(
  {
    // Rider Identity
    riderId: {
      type: String,
      unique: true,
      required: true,
      index: true,
    },

    fullName: {
  type: String,
  required: true,
  trim: true,
  minlength: 3,
  maxlength: 80,
  match: /^[A-Za-z\s'.-]+$/,
},

    phone: {
  type: String,
  required: true,
  unique: true,
  index: true,
  minlength: 10,
  maxlength: 10,
  match: /^[6-9]\d{9}$/,
},

    email: {
  type: String,
  lowercase: true,
  trim: true,
  unique: true,
  sparse: true,
  maxlength: 120,
},

    // Firebase
    firebaseUid: {
  type: String,
  unique: true,
  sparse: true,
  trim: true,
},

    verifiedPhoneNumber: {
      type: String,
      default: "",
    },

    phoneVerified: {
      type: Boolean,
      default: false,
    },

    lastOtpVerifiedAt: Date,

    // KYC
    aadhaarNumber: {
  type: String,
  unique: true,
  sparse: true,
  minlength: 12,
  maxlength: 12,
  match: /^\d{12}$/,
},

    drivingLicense: {
  type: String,
  unique: true,
  sparse: true,
  uppercase: true,
  trim: true,
  default: undefined,

  validate: {
    validator: function (value: string | undefined) {
      if (!value) return true;
      return /^[A-Z]{2}\d{13}$/.test(value);
    },
    message: "Invalid driving license number.",
  },
},

    aadhaarFrontUrl: {
  type: String,
  default: "",
},

aadhaarBackUrl: {
  type: String,
  default: "",
},

licenseFrontUrl: {
  type: String,
  default: "",
},

licenseBackUrl: {
  type: String,
  default: "",
},

profilePhotoUrl: {
  type: String,
  default: "",
},

    // Reference and current addresses are collected for authorized KYC review.
    currentAddress: { type: String, trim: true, maxlength: 500, default: "" },
    reference1Address: { type: String, trim: true, maxlength: 500, default: "" },
    reference2Address: { type: String, trim: true, maxlength: 500, default: "" },
    reference1DocumentPublicId: { type: String, trim: true, maxlength: 255, default: "" },
    reference2DocumentPublicId: { type: String, trim: true, maxlength: 255, default: "" },
    referenceDataConsentAccepted: { type: Boolean, default: false },
    referenceDataConsentAcceptedAt: Date,

    kycStatus: {
      type: String,
      enum: [
        "Pending",
        "Approved",
        "Rejected",
      ],
      default: "Pending",
    },

    approvalStatus: {
  type: String,
  enum: [
    "Under Review",
    "Approved",
    "Rejected",
    "Suspended",
  ],
  default: "Under Review",

},
    approvedAt: Date,

    approvedBy: {
  type: String,
  trim: true,
  maxlength: 80,
  default: "",
},

    rejectedReason: {
  type: String,
  trim: true,
  maxlength: 500,
  default: "",
},

    // Wallet
    

    securityDeposit: {
  type: Number,
  default: 0,
  min: 0,
},

    totalEarnings: {
  type: Number,
  default: 0,
  min: 0,
},

    todayEarnings: {
  type: Number,
  default: 0,
  min: 0,
},

    totalWithdrawals: {
  type: Number,
  default: 0,
  min: 0,
},

    bookingEnabled: {
  type: Boolean,
  default: false,
},

totalBookings: {
  type: Number,
  default: 0,
  min: 0,
},

completedBookings: {
  type: Number,
  default: 0,
  min: 0,
},

cancelledBookings: {
  type: Number,
  default: 0,
  min: 0,
},

averageRating: {
  type: Number,
  default: 5,
  min: 0,
  max: 5,
},

completedRideDistance: {
  type: Number,
  default: 0,
  min: 0,
},


    // Booking & Ride
    activeRide: {
      type: Boolean,
      default: false,
    },

    currentBookingId: {
  type: String,
  trim: true,
  maxlength: 50,
  default: "",
},

    currentTripId: {
  type: String,
  trim: true,
  maxlength: 50,
  default: "",
},

    currentRideStartedAt: {
  type: Date,
},

lastRideCompletedAt: {
  type: Date,
},

lastBookingId: {
  type: String,
  trim: true,
  maxlength: 50,
  default: "",
},

    // Rider Status
    status: {
  type: String,
  enum: [
    "Active",
    "Inactive",
    "Blocked",
    "Suspended",
  ],
      default: "Blocked",
    },

    blacklisted: {
      type: Boolean,
      default: false,
    },

    blacklistReason: {
  type: String,
  trim: true,
  maxlength: 500,
  default: "",
},

    blockedAt: Date,

blockedBy: {
  type: String,
  trim: true,
  maxlength: 80,
  default: "",
},

updatedBy: {
  type: String,
  trim: true,
  maxlength: 80,
  default: "",
},

    // Emergency Contact
    emergencyContactName: {
  type: String,
  trim: true,
  maxlength: 80,
  default: "",
},

    emergencyContactPhone: {
  type: String,
  default: undefined,

  validate: {
    validator: function (value: string | undefined) {
      if (!value) return true;
      return /^[6-9]\d{9}$/.test(value);
    },
    message: "Invalid emergency contact phone number.",
  },
},

    // Optional Social
    instagramId: {
      type: String,
trim: true,
maxlength: 100,
default: "",
    },

    facebookId: {
      type: String,
trim: true,
maxlength: 100,
default: "",
    },

    comingThrough: {
      type: String,
      trim: true,
      default: "Direct / EVUDDY",
    },

    // Referral values are server-managed; clients may submit only an invite code.
    referralCode: { type: String, trim: true, uppercase: true, unique: true, sparse: true, minlength: 8, maxlength: 16 },
    referredByRiderId: { type: String, trim: true, default: "", index: true },
    referralCodeUsed: { type: String, trim: true, uppercase: true, default: "" },
    referralStatus: { type: String, enum: ["None", "In Progress", "Eligible", "Approved", "Rejected"], default: "None", index: true },
    referralClaimedAt: Date,
    referralQualifiedDays: { type: Number, default: 0, min: 0 },
    referralReviewedAt: Date,
    referralReviewedBy: { type: String, trim: true, default: "" },
    referralReviewNote: { type: String, trim: true, maxlength: 500, default: "" },
    referralApprovedCount: { type: Number, default: 0, min: 0 },
    referralFreeDaysBalance: { type: Number, default: 0, min: 0 },
    referralFreeDaysEarned: { type: Number, default: 0, min: 0 },
    referralFreeDaysRedeemed: { type: Number, default: 0, min: 0 },

    /** Rider confirmed service area at registration (Lucknow-only ops). */
    pickupCityAck: {
      type: String,
      enum: ["LUCKNOW", "OTHER", ""],
      default: "",
    },

    // Versioned rider consent records. Accepted text is snapshotted on the server.
    riderAgreementAccepted: { type: Boolean, default: false },
    riderAgreementVersion: { type: String, default: "", maxlength: 40 },
    riderAgreementAcceptedAt: Date,
    riderAgreementAcceptedName: { type: String, default: "", trim: true, maxlength: 80 },
    riderAgreementText: { type: String, default: "", maxlength: 3000 },
    activeRideLocationConsentAccepted: { type: Boolean, default: false },
    activeRideLocationConsentVersion: { type: String, default: "", maxlength: 40 },
    activeRideLocationConsentAcceptedAt: Date,
    activeRideLocationConsentAcceptedName: { type: String, default: "", trim: true, maxlength: 80 },
    activeRideLocationConsentText: { type: String, default: "", maxlength: 2000 },

    // Set only by an authenticated KYC reviewer after comparing typed details to the uploaded document.
    identityMatchVerified: { type: Boolean, default: false },
    identityMatchVerifiedAt: Date,
    identityMatchVerifiedBy: { type: String, default: "", trim: true, maxlength: 100 },

    helpdeskNotes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },

    // References
    reference1Name: {
      type: String,
trim: true,
maxlength: 80,
default: "",
    },

    reference1Phone: {
  type: String,
  default: undefined,

  validate: {
    validator: function (value: string | undefined) {
      if (!value) return true;
      return /^[6-9]\d{9}$/.test(value);
    },
    message: "Invalid reference 1 phone number.",
  },
},

    reference2Name: {
      type: String,
trim: true,
maxlength: 80,
default: "",
    },

   reference2Phone: {
  type: String,
  default: undefined,

  validate: {
    validator: function (value: string | undefined) {
      if (!value) return true;
      return /^[6-9]\d{9}$/.test(value);
    },
    message: "Invalid reference 2 phone number.",
  },
},

    // Login
    lastLogin: Date,

    lastLoginDevice: {
  type: String,
  trim: true,
  maxlength: 150,
  default: "",
},

version: {
  type: Number,
  default: 1,
},

    // Permissions
    locationPermission: {
      type: Boolean,
      default: false,
    },

    notificationsEnabled: {
      type: Boolean,
      default: true,
    },

    isDeleted: {
  type: Boolean,
  default: false,
},

deletedAt: Date,
lastLocationUpdate: Date,
  },
  {
    timestamps: true,
  }
);

RiderSchema.index({
  phone: 1,
});

RiderSchema.index({
  riderId: 1,
});

RiderSchema.index({
  approvalStatus: 1,
});

RiderSchema.index({
  kycStatus: 1,
});

RiderSchema.index({
  activeRide: 1,
});
RiderSchema.index({
  bookingEnabled: 1,
  approvalStatus: 1,
  activeRide: 1,
});

RiderSchema.index({
  status: 1,
});

RiderSchema.index({
  currentBookingId: 1,
});

RiderSchema.index({
  lastLogin: -1,
});

RiderSchema.index({
  approvedAt: -1,
});

RiderSchema.index({
  status: 1,
  approvalStatus: 1,
  blacklisted: 1,
});

RiderSchema.index({
  bookingEnabled: 1,
  status: 1,
});

RiderSchema.index({
  riderId: 1,
  version: 1,
});

RiderSchema.index({
  firebaseUid: 1,
});

RiderSchema.index({
  comingThrough: 1,
});

RiderSchema.pre("save", function (next) {
  if (this.email) {
    this.email = this.email.trim().toLowerCase();
  }

  if (this.phone) {
    this.phone = this.phone.trim();
  }

  if (this.fullName) {
    this.fullName = this.fullName.trim();
  }

  if (this.drivingLicense) {
    this.drivingLicense = this.drivingLicense
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
  }

  if (this.aadhaarNumber) {
    this.aadhaarNumber = String(this.aadhaarNumber).replace(/\D/g, "");
  }

  next();
});

export default mongoose.models.Rider ||
  mongoose.model("Rider", RiderSchema);
