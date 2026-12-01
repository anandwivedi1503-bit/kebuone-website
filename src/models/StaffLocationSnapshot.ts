import mongoose from "mongoose";

const StaffLocationSnapshotSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, trim: true, index: true },
    shiftId: { type: mongoose.Schema.Types.ObjectId, required: true },
    captureType: { type: String, enum: ["CHECK_IN", "CHECK_OUT"], required: true },
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    accuracyMeters: { type: Number, default: null, min: 0, max: 10000 },
    capturedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

StaffLocationSnapshotSchema.index({ shiftId: 1, captureType: 1 }, { unique: true });
StaffLocationSnapshotSchema.index({ username: 1, capturedAt: -1 });
StaffLocationSnapshotSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.StaffLocationSnapshot || mongoose.model("StaffLocationSnapshot", StaffLocationSnapshotSchema);
