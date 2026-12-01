import mongoose from "mongoose";

const StaffLeadSchema = new mongoose.Schema(
  {
    leadId: { type: String, required: true, unique: true, index: true, trim: true },
    workerName: { type: String, required: true, trim: true, maxlength: 80 },
    phone: { type: String, required: true, trim: true, match: /^[6-9]\d{9}$/, unique: true },
    platform: { type: String, required: true, trim: true, maxlength: 40 },
    vehicleType: { type: String, required: true, trim: true, maxlength: 60 },
    interested: { type: String, enum: ["Yes", "No"], required: true },
    budgetPreference: { type: String, trim: true, maxlength: 120, default: "" },
    workerLocation: { type: String, trim: true, maxlength: 120, default: "" },
    area: { type: String, trim: true, maxlength: 120, default: "" },
    capturedForDate: { type: String, trim: true, maxlength: 10, default: "" },
    followUpAt: { type: Date, default: null, index: true },
    remarks: { type: String, trim: true, maxlength: 1000, default: "" },
    status: {
      type: String,
      enum: ["NEW", "CONTACTED", "FOLLOW_UP", "CONVERTED", "NOT_INTERESTED"],
      default: "NEW",
      index: true,
    },
    createdBy: { type: String, required: true, trim: true, index: true },
    createdByName: { type: String, trim: true, maxlength: 80, default: "" },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

StaffLeadSchema.index({ createdBy: 1, createdAt: -1 });
StaffLeadSchema.index({ createdAt: -1, _id: -1 });
StaffLeadSchema.index({ status: 1, followUpAt: 1 });

export default mongoose.models.StaffLead || mongoose.model("StaffLead", StaffLeadSchema);
