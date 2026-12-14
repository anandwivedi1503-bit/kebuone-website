import mongoose, { Schema } from "mongoose";

const PlanRateSchema = new Schema(
  {
    id: { type: String, required: true, enum: ["lite", "plus", "pro", "prime"] },
    daily: { type: Number, required: true, min: 1 },
    weekly: { type: Number, required: true, min: 1 },
    monthly: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const CatalogHistorySchema = new Schema(
  {
    revision: { type: Number, required: true, min: 1 },
    hourlyRate: { type: Number, required: true, min: 1 },
    features: {
      showRentToOwnPromo: { type: Boolean, required: true, default: true },
    },
    planRates: { type: [PlanRateSchema], required: true },
    updatedBy: { type: String, required: true, trim: true, maxlength: 80 },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false }
);

const ManagedRentalCatalogSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "public-v1" },
    revision: { type: Number, required: true, min: 1, default: 1 },
    hourlyRate: { type: Number, required: true, min: 1 },
    features: {
      showRentToOwnPromo: { type: Boolean, required: true, default: true },
    },
    planRates: { type: [PlanRateSchema], required: true },
    history: { type: [CatalogHistorySchema], default: [] },
    updatedBy: { type: String, required: true, trim: true, maxlength: 80 },
  },
  { timestamps: true, strict: "throw" }
);

export default mongoose.models.ManagedRentalCatalog ||
  mongoose.model("ManagedRentalCatalog", ManagedRentalCatalogSchema);
