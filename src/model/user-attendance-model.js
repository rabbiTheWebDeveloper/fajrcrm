import mongoose, { Schema } from "mongoose";
import "@/model/user-model";

// One check-in or check-out event
const locationSchema = new Schema(
  {
    time: { type: Date, default: null },
    timeString: { type: String, default: "" },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    accuracy: { type: Number, default: null },
    address: { type: String, default: "" }, // street-level exact address
    area: { type: String, default: "" }, // short label: locality, city
    mapUrl: { type: String, default: "" },
    ip: { type: String, default: "" },
  },
  { _id: false }
);

// One document per user per day
const userAttendanceSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    dateString: { type: String, required: true }, // "YYYY-MM-DD"
    month: { type: String, required: true }, // "YYYY-MM"
    checkIn: { type: locationSchema, default: () => ({}) },
    checkOut: { type: locationSchema, default: () => ({}) },
    workingMinutes: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ["checked-in", "completed"], default: "checked-in" },
    notes: { type: String, default: "", trim: true },
    // Set when HR added the day (an employee's own check-in leaves it unset: always test `=== true` or `$ne: true`)
    createdByHr: { type: Boolean },
    // The last HR change: who, when and why. The full before/after is kept in HrChange.
    editedBy: { type: Schema.Types.ObjectId, ref: "User" },
    editedByName: { type: String, trim: true },
    editedAt: { type: Date },
    editReason: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true, versionKey: false }
);

userAttendanceSchema.index({ user: 1, dateString: 1 }, { unique: true });
userAttendanceSchema.index({ user: 1, month: 1, dateString: -1 });
userAttendanceSchema.index({ month: 1, dateString: -1 });
userAttendanceSchema.index({ dateString: 1 });

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.UserAttendance) {
  mongoose.deleteModel("UserAttendance");
}

export const UserAttendanceModel =
  mongoose.models.UserAttendance ??
  mongoose.model("UserAttendance", userAttendanceSchema);
