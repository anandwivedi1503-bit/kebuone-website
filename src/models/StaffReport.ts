import mongoose from "mongoose";

const StaffReportSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, trim: true, index: true },
    department: { type: String, trim: true, maxlength: 60, default: "" },
    reportType: { type: String, enum: ["DAILY", "WEEKLY", "MONTHLY"], required: true, index: true },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    summary: { type: String, trim: true, maxlength: 5000, default: "" },
    accomplishments: { type: String, trim: true, maxlength: 3000, default: "" },
    blockers: { type: String, trim: true, maxlength: 2000, default: "" },
    attachmentPublicId: { type: String, trim: true, maxlength: 300, default: "" },
    attachmentFileName: { type: String, trim: true, maxlength: 180, default: "" },
    attachmentSizeBytes: { type: Number, min: 0, default: 0 },
    gigWorkerLeadCount: { type: Number, min: 0, default: 0 },
    leadsPdfPublicId: { type: String, trim: true, maxlength: 300, default: "" },
    leadsPdfFileName: { type: String, trim: true, maxlength: 180, default: "" },
    leadsPdfSizeBytes: { type: Number, min: 0, default: 0 },
    reviewStatus: { type: String, enum: ["SUBMITTED", "REVIEWED", "CHANGES_REQUESTED"], default: "SUBMITTED", index: true },
    reviewedBy: { type: String, trim: true, default: "" },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, trim: true, maxlength: 1000, default: "" },
    submittedAt: { type: Date, required: true, default: Date.now },
    managerEmailStatus: { type: String, enum: ["SENT", "FAILED", "NOT_CONFIGURED"], default: "NOT_CONFIGURED" },
    managerEmailIssue: {
      type: String,
      enum: ["", "MISSING_MANAGER_EMAIL", "INVALID_MANAGER_EMAIL", "MISSING_API_KEY", "MISSING_FROM_EMAIL", "INVALID_FROM_EMAIL", "PROVIDER_REJECTED", "PROVIDER_UNAVAILABLE", "ATTACHMENT_READ_FAILED"],
      default: "",
    },
    managerEmailSentAt: { type: Date, default: null },
    managerEmailRecipients: { type: [String], default: [] },
    emailHistory: [{
      sentBy: { type: String, trim: true, default: "" },
      recipients: { type: [String], default: [] },
      sentAt: { type: Date, default: Date.now },
      status: { type: String, enum: ["SENT", "FAILED", "NOT_CONFIGURED"], default: "NOT_CONFIGURED" },
      issue: {
        type: String,
        enum: ["", "MISSING_MANAGER_EMAIL", "INVALID_MANAGER_EMAIL", "MISSING_API_KEY", "MISSING_FROM_EMAIL", "INVALID_FROM_EMAIL", "PROVIDER_REJECTED", "PROVIDER_UNAVAILABLE", "ATTACHMENT_READ_FAILED"],
        default: "",
      },
      routeType: { type: String, enum: ["SUBMISSION", "FORWARD"], default: "SUBMISSION" },
    }],
  },
  { timestamps: true }
);

StaffReportSchema.index({ username: 1, reportType: 1, periodStart: -1 });
StaffReportSchema.index({ reportType: 1, submittedAt: -1 });
StaffReportSchema.index({ submittedAt: -1 });
StaffReportSchema.index({ username: 1, reportType: 1, periodStart: 1, periodEnd: 1 }, { unique: true });

export default mongoose.models.StaffReport || mongoose.model("StaffReport", StaffReportSchema);
