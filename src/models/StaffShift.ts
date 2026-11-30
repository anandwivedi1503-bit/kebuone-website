import mongoose from "mongoose";

const StaffShiftSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, trim: true, index: true },
    shiftDate: { type: String, required: true, index: true },
    startedAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
    active: { type: Boolean, default: true, index: true },
    startLocation: {
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
      accuracyMeters: { type: Number, default: null },
      capturedAt: { type: Date, default: null },
    },
    startLocationStatus: { type: String, enum: ["CAPTURED", "UNAVAILABLE", "NOT_APPLICABLE", "EXPIRED"], default: "NOT_APPLICABLE" },
    endLocation: {
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
      accuracyMeters: { type: Number, default: null },
      capturedAt: { type: Date, default: null },
    },
    endLocationStatus: { type: String, enum: ["CAPTURED", "UNAVAILABLE", "NOT_APPLICABLE", "EXPIRED"], default: "NOT_APPLICABLE" },
    locationTrackingEnabled: { type: Boolean, default: false },
  },
  { timestamps: true }
);

StaffShiftSchema.index(
  { username: 1, active: 1 },
  { unique: true, partialFilterExpression: { active: true } }
);
StaffShiftSchema.index({ username: 1, startedAt: -1 });
StaffShiftSchema.index({ startedAt: -1 });

export default mongoose.models.StaffShift || mongoose.model("StaffShift", StaffShiftSchema);
