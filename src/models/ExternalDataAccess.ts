import mongoose from "mongoose";

export const EXTERNAL_DATA_SCOPES = [
  "fleet.read",
  "telemetry.read",
  "battery.read",
  "battery-swaps.read",
] as const;

const ExternalDataAccessSchema = new mongoose.Schema(
  {
    vendorName: { type: String, required: true, trim: true, maxlength: 120 },
    contactEmail: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
    purpose: { type: String, required: true, trim: true, maxlength: 500 },
    requestedScopes: [{ type: String, enum: EXTERNAL_DATA_SCOPES }],
    grantedScopes: [{ type: String, enum: EXTERNAL_DATA_SCOPES }],
    status: {
      type: String,
      enum: ["Pending", "Approved", "Rejected", "Revoked"],
      default: "Pending",
      index: true,
    },
    requestedBy: { type: String, required: true, trim: true, maxlength: 80 },
    reviewedBy: { type: String, default: "", trim: true, maxlength: 80 },
    reviewedAt: Date,
    expiresAt: { type: Date, required: true, index: true },
    tokenHash: { type: String, default: "" },
    tokenPrefix: { type: String, default: "", index: true },
    lastUsedAt: Date,
    useCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

ExternalDataAccessSchema.index({ status: 1, createdAt: -1 });
ExternalDataAccessSchema.index({ tokenPrefix: 1, status: 1, expiresAt: 1 });

export default mongoose.models.ExternalDataAccess ||
  mongoose.model("ExternalDataAccess", ExternalDataAccessSchema);
