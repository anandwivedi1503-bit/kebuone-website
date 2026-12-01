import mongoose from "mongoose";

const StaffLocationPingSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, trim: true },
    shiftId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    accuracyMeters: { type: Number, default: null, min: 0, max: 10000 },
    capturedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

StaffLocationPingSchema.index({ username: 1, capturedAt: -1 });
StaffLocationPingSchema.index({ shiftId: 1, capturedAt: 1 });
StaffLocationPingSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export default mongoose.models.StaffLocationPing || mongoose.model("StaffLocationPing", StaffLocationPingSchema);
