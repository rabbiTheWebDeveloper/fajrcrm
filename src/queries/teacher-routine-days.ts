// The weekdays teachers have routine classes on, for the gems streak: a day off must not break it.
import type mongoose from "mongoose";
import { dbConnect } from "@/service/mongo";
import { ScheduleModel } from "@/model/schedule-model";
import { StudentModel } from "@/model/student-model";
import { SLOT_DAYS, runsOn, type ScheduleTimes, type SlotDay } from "@/lib/teacher-slot-shared";

type Id = mongoose.Types.ObjectId | string;

/** Each teacher's class weekdays, from the active routines of the students who are with them now */
export async function readRoutineDays(teacherIds: Id[]): Promise<Map<string, Set<SlotDay>>> {
  await dbConnect();
  const [schedules, students] = await Promise.all([
    ScheduleModel.find({ teacher: { $in: teacherIds }, isActive: true })
      .select("teacher student dayOfWeek weekly_days_list day_times")
      .lean<(ScheduleTimes & { teacher: Id; student?: Id })[]>(),
    StudentModel.find({ teacherId: { $in: teacherIds }, status: { $ne: "suspended" } })
      .select("teacherId")
      .lean<{ _id: Id; teacherId: Id }[]>(),
  ]);

  const teacherOf = new Map(students.map((s) => [String(s._id), String(s.teacherId)]));
  const daysOf = new Map<string, Set<SlotDay>>();
  for (const schedule of schedules) {
    const teacher = String(schedule.teacher);
    if (teacherOf.get(String(schedule.student)) !== teacher) continue;
    const days = daysOf.get(teacher) ?? new Set<SlotDay>();
    SLOT_DAYS.filter((day) => runsOn(schedule, day)).forEach((day) => days.add(day));
    daysOf.set(teacher, days);
  }
  return daysOf;
}
