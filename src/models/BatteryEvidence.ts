import mongoose from "mongoose";

const BatteryEvidenceSchema = new mongoose.Schema(
  {
    evidenceId: {
      type: String,
      required: true,
      unique: true,
      default: () => `BE-${new mongoose.Types.ObjectId().toString().toUpperCase()}`,
    },
    bookingId: { type: String, required: true, trim: true, uppercase: true, index: true },
    riderId: { type: String, required: true, trim: true, uppercase: true, index: true },
    vehicleId: { type: String, required: true, trim: true, uppercase: true, index: true },
    swapId: { type: String, trim: true, uppercase: true, default: "", index: true },
    stage: {
      type: String,
      required: true,
      enum: ["RIDE_START", "SWAP_OUTGOING", "SWAP_INCOMING", "YARD_RETURN"],
      index: true,
    },
    batteryId: { type: String, trim: true, uppercase: true, default: "" },
    batteryPercentage: { type: Number, min: 0, max: 100, required: true },
    odometerKm: { type: Number, min: 0, required: true },
    batteryPhotoUrl: { type: String, required: true, maxlength: 2048 },
    batteryPhotoPublicId: { type: String, default: "", maxlength: 255 },
    meterPhotoUrl: { type: String, required: true, maxlength: 2048 },
    meterPhotoPublicId: { type: String, default: "", maxlength: 255 },
    recordedBy: { type: String, required: true, trim: true, maxlength: 100 },
    source: { type: String, enum: ["WEBSITE", "CRM", "MOBILE_APP"], default: "WEBSITE" },
    capturedAt: { type: Date, default: Date.now, index: true },
    photosRemovedAt: Date,
    photosRemovedBy: { type: String, trim: true, maxlength: 100 },
    photoRemovalReason: { type: String, trim: true, maxlength: 400 },
    isDeleted: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

BatteryEvidenceSchema.index({ bookingId: 1, stage: 1, capturedAt: -1 });
BatteryEvidenceSchema.index({ vehicleId: 1, capturedAt: -1 });
BatteryEvidenceSchema.index({ riderId: 1, capturedAt: -1 });

export default mongoose.models.BatteryEvidence ||
  mongoose.model("BatteryEvidence", BatteryEvidenceSchema);
