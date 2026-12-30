import mongoose, { Schema, type Model, type Types } from "mongoose";
import { SLOT_DAYS, type SlotDay } from "@/lib/teacher-slot-shared";

export interface ITeacherInterestedSlot {
  _id?: Types.ObjectId;
  teacher: Types.ObjectId;
  day: SlotDay;
  startTime: string;
  endTime: string;
  startMins: number;
  endMins: number;
  duration: number;
  courses: Types.ObjectId[];
  targetAudience: "any" | "kids" | "adults" | "female" | "male";
  status: "open" | "assigned" | "cancelled";
  assignedStudent?: Types.ObjectId;
  note?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const TeacherInterestedSlotSchema = new Schema(
  {
    teacher: { type: Schema.Types.ObjectId, ref: "Teacher", required: true, index: true },
    day: { type: String, enum: SLOT_DAYS, required: true, index: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    startMins: { type: Number, required: true },
    endMins: { type: Number, required: true },
    duration: { type: Number, default: 45 },
    courses: [{ type: Schema.Types.ObjectId, ref: "Course" }],
    targetAudience: {
      type: String,
      enum: ["any", "kids", "adults", "female", "male"],
      default: "any",
    },
    status: {
      type: String,
      enum: ["open", "assigned", "cancelled"],
      default: "open",
      index: true,
    },
    assignedStudent: { type: Schema.Types.ObjectId, ref: "Student" },
    note: { type: String, default: "", trim: true },
  },
  { timestamps: true, versionKey: false }
);

TeacherInterestedSlotSchema.index({ teacher: 1, day: 1, status: 1 });

if (process.env.NODE_ENV !== "production" && mongoose.models.TeacherInterestedSlot) {
  mongoose.deleteModel("TeacherInterestedSlot");
}

export const TeacherInterestedSlotModel: Model<ITeacherInterestedSlot> =
  (mongoose.models.TeacherInterestedSlot as Model<ITeacherInterestedSlot>) ??
  mongoose.model<ITeacherInterestedSlot>("TeacherInterestedSlot", TeacherInterestedSlotSchema);

export default TeacherInterestedSlotModel;

