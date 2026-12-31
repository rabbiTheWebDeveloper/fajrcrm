import mongoose, { Schema } from "mongoose";

const userSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    phone: { type: String, trim: true, default: "" },
    emergencyContactNumber: { type: String, trim: true, default: "" },
    designation: { type: String, trim: true, default: "Administrator" },
    employeeId: { type: String, trim: true, default: "" },
    bloodGroup: {
      type: String,
      enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", ""],
      default: "",
    },
    department: {
      type: String,
      trim: true,
      default: "Administration",
      index: true,
    },
    password: { type: String, required: true },
    role: {
      type: String,
      default: "admin",
      index: true,
      // Roles: "admin", "super-admin", "new-sales", "after-sales", "sales", "head-of-sales", "teacher", "student", "staff", "cam", "marketing", etc.
    },
    avatar: { type: String, default: "" },
    permissions: [{ type: String }],
    // CRM inboxes an agent may open. Not set means all of them; no default, so that stays visible.
    inboxes: { type: [String], default: undefined },
    isActive: { type: Boolean, default: true, index: true },
    lastLogin: { type: Date, default: null },
    emailVerified: { type: Boolean, default: false },
    resetPasswordToken: { type: String },
    resetPasswordExpires: { type: Date },
    // Attendance: live status + last check-in / check-out snapshot
    isCheckedIn: { type: Boolean, default: false },
    lastCheckIn: {
      time: { type: Date, default: null },
      timeString: { type: String, default: "" },
      address: { type: String, default: "" },
      mapUrl: { type: String, default: "" },
    },
    lastCheckOut: {
      time: { type: Date, default: null },
      timeString: { type: String, default: "" },
      address: { type: String, default: "" },
      mapUrl: { type: String, default: "" },
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

userSchema.index({ createdAt: -1 });
userSchema.index({ email: 1, role: 1 });
// The HR employee list sorts by name A-Z, ignoring capitals
userSchema.index({ fullName: 1 }, { collation: { locale: "en", strength: 2 } });

export const UserModel =
  mongoose.models.User ?? mongoose.model("User", userSchema);
