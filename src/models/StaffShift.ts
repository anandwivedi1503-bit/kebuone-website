import mongoose from "mongoose";

const StaffShiftSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, trim: true, index: true },
    shiftDate: { type: String, required: true, index: true },
    startedAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
    active: { type: Boolean, default: true, index: true },
    workMode: { type: String, enum: ["OFFICE", "WORK_FROM_HOME", "SALES_FIELD"], default: "OFFICE", index: true },
    attendanceType: { type: String, enum: ["FULL_DAY", "HALF_DAY", "SHORT_LEAVE"], default: "FULL_DAY" },
    attendanceNote: { type: String, trim: true, maxlength: 500, default: "" },
    attendanceLocationSharingEnabled: { type: Boolean, default: false },
    startLocationStatus: { type: String, enum: ["CAPTURED", "UNAVAILABLE", "NOT_APPLICABLE", "EXPIRED"], default: "NOT_APPLICABLE" },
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
