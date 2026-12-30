import mongoose, { Schema } from "mongoose";
import { HR_LIMITS, LEAVE_TYPES } from "@/lib/attendance-config";

// Leave recorded by HR for one User account: an inclusive range of Asia/Dhaka days. Counted as leave on working days
// that have no attendance record (see lib/attendance-calendar.ts).
const UserLeaveSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // "YYYY-MM-DD", the same form as UserAttendance.dateString, so the two compare as strings
    fromDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    toDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    leaveType: { type: String, enum: LEAVE_TYPES, required: true },
    reason: { type: String, trim: true, default: "", maxlength: HR_LIMITS.reasonMax },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    createdByName: { type: String, trim: true, default: "" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    updatedByName: { type: String, trim: true, default: "" },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// One person's leave, in date order: the Employees table and the modal both ask by person
UserLeaveSchema.index({ user: 1, fromDate: 1 });

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.UserLeave) {
  mongoose.deleteModel("UserLeave");
}

export const UserLeaveModel = mongoose.models.UserLeave ?? mongoose.model("UserLeave", UserLeaveSchema);

export default UserLeaveModel;
