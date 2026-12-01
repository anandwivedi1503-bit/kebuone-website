import mongoose from "mongoose";

const AdminStaffSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      minlength: 3,
      maxlength: 40,
    },
    displayName: {
      type: String,
      default: "",
      trim: true,
      maxlength: 80,
    },
    phone: { type: String, trim: true, default: "", maxlength: 10 },
    email: { type: String, trim: true, lowercase: true, default: "", maxlength: 254 },
    department: { type: String, trim: true, default: "", maxlength: 60 },
    jobTitle: { type: String, trim: true, default: "", maxlength: 80 },
    workArea: { type: String, trim: true, default: "", maxlength: 120 },
    reportingManagerEmail: { type: String, trim: true, lowercase: true, default: "", maxlength: 254 },
    reportCcEmails: { type: [String], default: [] },
    passwordHash: {
      type: String,
      required: true,
    },
    passwordSalt: {
      type: String,
      required: true,
    },
    dashboards: {
      type: [String],
      default: [],
    },
    hubs: {
      type: [String],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    sessionVersion: {
      type: Number,
      default: 0,
    },
    staffRole: {
      type: String,
      enum: ["staff", "super"],
      default: "staff",
    },
    totpSecret: {
      type: String,
      default: "",
    },
    totpEnabled: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

AdminStaffSchema.index({ reportingManagerEmail: 1, isActive: 1 });

export default mongoose.models.AdminStaff ||
  mongoose.model("AdminStaff", AdminStaffSchema);
