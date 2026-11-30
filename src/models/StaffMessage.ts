import mongoose from "mongoose";

const StaffMessageSchema = new mongoose.Schema({
  fromUsername: { type: String, required: true, trim: true, index: true },
  fromDisplayName: { type: String, trim: true, default: "", maxlength: 80 },
  toUsername: { type: String, required: true, trim: true, index: true },
  text: { type: String, trim: true, default: "", maxlength: 1500 },
  audioPublicId: { type: String, trim: true, default: "", maxlength: 300 },
  readAt: { type: Date, default: null },
}, { timestamps: true });

StaffMessageSchema.index({ toUsername: 1, createdAt: -1 });
StaffMessageSchema.index({ fromUsername: 1, createdAt: -1 });
StaffMessageSchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

export default mongoose.models.StaffMessage || mongoose.model("StaffMessage", StaffMessageSchema);
