import mongoose from "mongoose";

const BatterySwapAuthorizationSchema = new mongoose.Schema(
  {
    authorizationId: { type: String, required: true, unique: true, trim: true, uppercase: true },
    tokenHash: { type: String, required: true, unique: true, trim: true },
    bookingId: { type: String, required: true, trim: true, uppercase: true, index: true },
    riderId: { type: String, required: true, trim: true, uppercase: true, index: true },
    vehicleId: { type: String, required: true, trim: true, uppercase: true, index: true },
    vehicleStickerCode: { type: String, trim: true, default: "" },
    dayKey: { type: String, required: true, trim: true, index: true },
    planId: { type: String, trim: true, default: "" },
    planName: { type: String, trim: true, default: "" },
    includedSwaps: { type: Number, min: 0, default: 0 },
    usageNumber: { type: Number, min: 1, default: 1 },
    status: {
      type: String,
      enum: ["ISSUED", "REDEEMING", "REDEEMED", "COMPLETED", "EXPIRED", "CANCELLED"],
      default: "ISSUED",
      index: true,
    },
    activeSlot: { type: String, enum: ["ACTIVE"], default: "ACTIVE" },
    expiresAt: { type: Date, required: true, index: true },
    redeemedAt: Date,
    completedAt: Date,
    stationName: { type: String, trim: true, maxlength: 120, default: "" },
    swapId: { type: String, trim: true, uppercase: true, default: "" },
  },
  { timestamps: true }
);

BatterySwapAuthorizationSchema.index(
  { bookingId: 1, dayKey: 1, activeSlot: 1 },
  {
    unique: true,
    name: "one_open_swap_authorization_per_booking_day",
    partialFilterExpression: { activeSlot: "ACTIVE" },
  }
);
BatterySwapAuthorizationSchema.index({ bookingId: 1, createdAt: -1 });

export default mongoose.models.BatterySwapAuthorization ||
  mongoose.model("BatterySwapAuthorization", BatterySwapAuthorizationSchema);
