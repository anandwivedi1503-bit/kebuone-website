import mongoose from "mongoose";

const ReferralRewardLedgerSchema = new mongoose.Schema(
  {
    idempotencyKey: { type: String, required: true, unique: true, trim: true },
    riderId: { type: String, required: true, index: true, trim: true },
    referredRiderId: { type: String, default: "", trim: true },
    bookingId: { type: String, default: "", trim: true },
    type: {
      type: String,
      enum: ["grant", "redeem", "restore"],
      required: true,
    },
    days: { type: Number, required: true, min: 0 },
    approvedReferralCount: { type: Number, default: 0, min: 0 },
    tierTargetDays: { type: Number, default: 0, min: 0 },
    note: { type: String, default: "", maxlength: 300, trim: true },
    actor: { type: String, default: "System", maxlength: 100, trim: true },
  },
  { timestamps: true }
);

ReferralRewardLedgerSchema.index({ riderId: 1, createdAt: -1 });

export default mongoose.models.ReferralRewardLedger ||
  mongoose.model("ReferralRewardLedger", ReferralRewardLedgerSchema);
