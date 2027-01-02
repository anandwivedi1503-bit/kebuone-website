import mongoose from "mongoose";

const RiderSwapReportSchema = new mongoose.Schema({
  reportId: { type: String, required: true, unique: true },
  bookingId: { type: String, required: true, uppercase: true, index: true },
  riderId: { type: String, required: true, uppercase: true, index: true },
  vehicleId: { type: String, required: true, uppercase: true },
  hubId: { type: String, default: "", index: true },
  hubName: { type: String, default: "" },
  dayKey: { type: String, required: true, index: true },
  planName: { type: String, default: "" },
  included: { type: Number, default: 0 },
  payPerUse: { type: Boolean, default: false },
  usageAtReport: { type: Number, required: true },
  flags: { type: [String], default: [] },
  batteryPercentage: { type: Number, min: 0, max: 100 },
  odometerKm: { type: Number, min: 0, max: 2000000 },
  latitude: { type: Number, min: -90, max: 90 },
  longitude: { type: Number, min: -180, max: 180 },
  photoUrl: { type: String, default: "" },
  photoPublicId: { type: String, default: "" },
  reviewStatus: { type: String, enum: ["REPORTED", "REVIEWED", "DISPUTED"], default: "REPORTED" },
  reviewNote: { type: String, default: "", maxlength: 400 },
  reviewedBy: { type: String, default: "", maxlength: 100 },
  reviewedAt: Date,
  photoRemovedAt: Date,
}, { timestamps: true });

RiderSwapReportSchema.index({ riderId: 1, dayKey: 1, createdAt: -1 });
export default mongoose.models.RiderSwapReport || mongoose.model("RiderSwapReport", RiderSwapReportSchema);
