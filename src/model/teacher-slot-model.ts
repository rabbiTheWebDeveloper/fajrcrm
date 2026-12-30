import mongoose, { Schema, type Model, type Types } from "mongoose";
import { SLOT_DAYS, WORK_END, WORK_START, type SlotDay } from "@/lib/teacher-slot-shared";

/**
 * One document per teacher per weekday: the classes booked on that day and the free slots left, with the counts.
 * Everything is counted from the teacher's weekly schedules and class sessions (see lib/teacher-slots.ts) and is
 * rebuilt whenever the teacher opens "My Slots", so the numbers always follow the schedule. Times are minutes from
 * midnight.
 */
const RangeSchema = new Schema(
  {
    startMins: { type: Number, required: true },
    endMins: { type: Number, required: true },
  },
  { _id: false }
);

const BookedSchema = new Schema(
  {
    startMins: { type: Number, required: true },
    endMins: { type: Number, required: true },
    source: { type: String, enum: ["schedule", "session"], required: true },
    studentName: { type: String, default: "" },
    studentCode: { type: String, default: "" },
    courseTitle: { type: String, default: "" },
  },
  { _id: false }
);

const TeacherSlotSchema = new Schema(
  {
    teacher: { type: Schema.Types.ObjectId, ref: "Teacher", required: true, index: true },
    day: { type: String, enum: SLOT_DAYS, required: true },
    windowStart: { type: Number, default: WORK_START }, // free time is counted inside this window: 08:00-22:00, widened to cover the teacher's earliest and latest class
    windowEnd: { type: Number, default: WORK_END },
    booked: { type: [BookedSchema], default: [] },
    free: { type: [RangeSchema], default: [] },
    bookedCount: { type: Number, default: 0 },
    freeCount: { type: Number, default: 0 },
    bookedMinutes: { type: Number, default: 0 },
    freeMinutes: { type: Number, default: 0 },
    fitCount: { type: Number, default: 0 }, // standard classes the free slots can still hold
    untimedCount: { type: Number, default: 0 }, // classes with no usable time
    refreshedAt: { type: Date, default: Date.now },
  },
  { timestamps: true, versionKey: false }
);

// One document per teacher and day; the second index answers "who has free slots on this day" across teachers
TeacherSlotSchema.index({ teacher: 1, day: 1 }, { unique: true });
TeacherSlotSchema.index({ day: 1, freeCount: -1 });

export interface TeacherSlot {
  teacher: Types.ObjectId;
  day: SlotDay;
  windowStart: number;
  windowEnd: number;
  booked: { startMins: number; endMins: number; source: "schedule" | "session"; studentName: string; studentCode: string; courseTitle: string }[];
  free: { startMins: number; endMins: number }[];
  bookedCount: number;
  freeCount: number;
  bookedMinutes: number;
  freeMinutes: number;
  fitCount: number;
  untimedCount: number;
  refreshedAt: Date;
}

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.TeacherSlot) {
  mongoose.deleteModel("TeacherSlot");
}

export const TeacherSlotModel: Model<TeacherSlot> =
  (mongoose.models.TeacherSlot as Model<TeacherSlot>) ?? mongoose.model<TeacherSlot>("TeacherSlot", TeacherSlotSchema);

export default TeacherSlotModel;
