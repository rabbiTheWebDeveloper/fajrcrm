// A student's weekly routine (Schedule) when the student changes teacher. Each teacher keeps the routine of their own
// time with the student, so the Salary Calculator can still count a past month's classes after the student has moved:
// - handOverRoutine: the new teacher gets a copy of the routine, the old teacher's copy is kept but made inactive.
// - retireRoutine: on unassign, the teacher's routine is made inactive (never deleted).
// Agreed with the office 2026-12-22. Pass the caller's transaction session so the student and the routine change together.
import mongoose, { type ClientSession } from "mongoose";
import { dbConnect } from "@/service/mongo";
import { ScheduleModel } from "@/model/schedule-model";

type IdLike = mongoose.Types.ObjectId | string;

/** The routine fields a copy carries over; who, when and the ids are set fresh */
const ROUTINE_FIELDS = [
  "course",
  "weekly_days",
  "weekly_days_list",
  "dayOfWeek",
  "startTime",
  "endTime",
  "duration",
  "type",
] as const;

interface DayTime {
  day: string;
  startTime?: string;
  endTime?: string;
  duration?: number;
}

type ScheduleDoc = Record<string, unknown> & { _id: mongoose.Types.ObjectId; day_times?: DayTime[] };

const toId = (id: IdLike) => (typeof id === "string" ? new mongoose.Types.ObjectId(id) : id);

/** Makes the teacher's active routine(s) for the student inactive from `effectiveDate`. Returns how many changed. */
export async function retireRoutine(
  { studentId, teacherId, effectiveDate }: { studentId: IdLike; teacherId: IdLike; effectiveDate: Date },
  session?: ClientSession
): Promise<number> {
  await dbConnect();
  const result = await ScheduleModel.updateMany(
    { student: toId(studentId), teacher: toId(teacherId), isActive: true },
    { $set: { isActive: false, effectiveTo: effectiveDate } },
    { session }
  );
  return result.modifiedCount ?? 0;
}

/**
 * Gives `toTeacherId` the student's routine from `effectiveDate`. The source is the old teacher's active routine; when
 * there is none (the student was unassigned first), the student's most recent routine with any teacher, this one
 * included (a student coming back gets their old routine again). Nothing is copied when the new teacher already has an
 * active routine for the student or there is no routine at all.
 * The old teacher's active routine is then made inactive.
 */
export async function handOverRoutine(
  {
    studentId,
    fromTeacherId,
    toTeacherId,
    effectiveDate,
  }: { studentId: IdLike; fromTeacherId?: IdLike | null; toTeacherId: IdLike; effectiveDate: Date },
  session?: ClientSession
): Promise<{ copied: number; retired: number }> {
  await dbConnect();
  const sid = toId(studentId);
  const toTid = toId(toTeacherId);
  const fromTid = fromTeacherId ? toId(fromTeacherId) : null;
  const sameTeacher = fromTid !== null && fromTid.equals(toTid);

  const alreadyHasOne = await ScheduleModel.exists({ student: sid, teacher: toTid, isActive: true }).session(session ?? null);

  let source: ScheduleDoc[] = [];
  if (!alreadyHasOne) {
    if (fromTid && !sameTeacher) {
      source = await ScheduleModel.find({ student: sid, teacher: fromTid, isActive: true })
        .session(session ?? null)
        .lean<ScheduleDoc[]>();
    }
    if (source.length === 0) {
      const latest = await ScheduleModel.findOne({ student: sid })
        .sort({ isActive: -1, updatedAt: -1 })
        .session(session ?? null)
        .lean<ScheduleDoc>();
      if (latest) source = [latest];
    }
  }

  let copied = 0;
  if (source.length > 0) {
    const copies = source.map((s) => {
      const copy: Record<string, unknown> = {};
      ROUTINE_FIELDS.forEach((field) => {
        if (s[field] !== undefined) copy[field] = s[field];
      });
      copy.day_times = (s.day_times ?? []).map(({ day, startTime, endTime, duration }) => ({ day, startTime, endTime, duration }));
      return { ...copy, student: sid, teacher: toTid, isActive: true, effectiveFrom: effectiveDate, effectiveTo: null };
    });
    const created = await ScheduleModel.insertMany(copies, { session });
    copied = created.length;
  }

  const retired = fromTid && !sameTeacher ? await retireRoutine({ studentId: sid, teacherId: fromTid, effectiveDate }, session) : 0;
  return { copied, retired };
}
