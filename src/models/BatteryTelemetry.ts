import mongoose from "mongoose";

const BatteryTelemetrySchema = new mongoose.Schema(
  {
    ingestKey: { type: String, required: true, unique: true, maxlength: 260 },
    vehicleId: { type: String, required: true, trim: true, uppercase: true, index: true },
    batteryId: { type: String, trim: true, uppercase: true, default: "" },
    bookingId: { type: String, required: true, trim: true, uppercase: true },
    riderId: { type: String, trim: true, uppercase: true, default: "" },
    percentage: { type: Number, required: true, min: 0, max: 100 },
    source: {
      type: String,
      enum: ["IOT_DEVICE", "BATTERYSMART_API"],
      required: true,
    },
    observedAt: { type: Date, required: true },
    receivedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

BatteryTelemetrySchema.index({ vehicleId: 1, bookingId: 1, batteryId: 1, observedAt: 1 });
BatteryTelemetrySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.BatteryTelemetry ||
  mongoose.model("BatteryTelemetry", BatteryTelemetrySchema);
