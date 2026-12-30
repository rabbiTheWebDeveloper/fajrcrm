// Reads what the teacher leaderboard and the admin Teacher Board's score are worked out from. The rules themselves are in lib/teacher-leaderboard.ts.
import mongoose from "mongoose";
import { dbConnect } from "@/service/mongo";
import { TeacherModel } from "@/model/teacher-model";
import { StudentModel } from "@/model/student-model";
import { ScheduleModel } from "@/model/schedule-model";
import { ClassSessionModel } from "@/model/class-model";
import { FeedbackModel } from "@/model/feedback-model";
import { TeacherLeaderboardMonthModel } from "@/model/teacher-leaderboard-month-model";
import { MIN_ABSENT_WAIT_MINS, ON_TIME_MINS } from "@/lib/gem-rules";
import { academyClock, shiftDateKey } from "@/lib/student-dashboard-shared";
import { shiftMonth, weeklyClassesOf, type WeeklyClass } from "@/lib/teacher-salary-calculator";
import type { HistoryEntryLike, StudentAssignmentLike } from "@/lib/teacher-assignment-periods";
import type { ScheduleTimes } from "@/lib/teacher-slot-shared";
import {
  assignedDays,
  dayStart,
  feedbackDays,
  rankTeachers,
  routineCounts,
  type DayRange,
  type LeaderboardPeriod,
  type RankedTeacher,
  type TeacherFigures,
} from "@/lib/teacher-leaderboard";

type ObjectId = mongoose.Types.ObjectId;

interface TeacherRow {
  _id: ObjectId;
  teacherId?: string;
  fullName?: string;
  designation?: string;
}

interface StudentRow extends StudentAssignmentLike {
  _id: ObjectId;
  teacherId?: ObjectId | null;
  teacherHistory?: HistoryEntryLike[];
}

interface ClassCounts {
  _id: { teacher: ObjectId; student: ObjectId };
  done: number;
  timed: number;
  onTime: number;
}

const ACADEMY_TIMEZONE = "+06:00";
const DAY_MINS = 24 * 60;
const pairKey = (teacher: unknown, student: unknown) => `${String(teacher)}:${String(student)}`;
const instants = (range: DayRange) => ({ $gte: dayStart(range.from), $lt: dayStart(shiftDateKey(range.to, 1)) });

/** Minutes since midnight of a class's "HH:MM" start time; null when it is not one */
const startTimePart = (index: number) => ({
  $convert: { input: { $arrayElemAt: [{ $split: ["$startTime", ":"] }, index] }, to: "int", onError: null, onNull: null },
});
const PLANNED_START = { $add: [{ $multiply: [startTimePart(0), 60] }, startTimePart(1)] };
const ACTUAL_START = {
  $add: [
    { $multiply: [{ $hour: { date: "$startedAt", timezone: ACADEMY_TIMEZONE } }, 60] },
    { $minute: { date: "$startedAt", timezone: ACADEMY_TIMEZONE } },
  ],
};
/** Minutes the class started after its time (negative = early), right across midnight too; null when unknown */
const LATE_BY = {
  $subtract: [{ $mod: [{ $add: [{ $subtract: [ACTUAL_START, PLANNED_START] }, DAY_MINS + DAY_MINS / 2] }, DAY_MINS] }, DAY_MINS / 2],
};
/** The same rule as `minClassMinutes`; a class with no recorded length is taken as long enough */
const LONG_ENOUGH = {
  $gte: [
    { $ifNull: ["$actualDuration", DAY_MINS] },
    { $cond: [{ $eq: ["$studentAttendance", "absent"] }, MIN_ABSENT_WAIT_MINS, { $ceil: { $divide: [{ $ifNull: ["$duration", 45] }, 2] } }] },
  ],
};

/** The classes each teacher completed with each student, and how many started on time and were really taught */
function readClassCounts(teacherIds: ObjectId[], range: DayRange): Promise<ClassCounts[]> {
  return ClassSessionModel.aggregate<ClassCounts>([
    {
      $match: {
        teacher: { $in: teacherIds },
        status: "completed",
        // Held in the period: started in it or, never stamped as started, created in it (as the salary calculator does)
        $or: [{ startedAt: instants(range) }, { startedAt: null, createdAt: instants(range) }],
      },
    },
    { $project: { teacher: 1, student: 1, lateBy: LATE_BY, longEnough: LONG_ENOUGH } },
    {
      $group: {
        _id: { teacher: "$teacher", student: "$student" },
        done: { $sum: 1 },
        timed: { $sum: { $cond: [{ $eq: [{ $type: "$lateBy" }, "null"] }, 0, 1] } },
        onTime: {
          $sum: {
            $cond: [
              { $and: ["$longEnough", { $ne: [{ $type: "$lateBy" }, "null"] }, { $gt: ["$lateBy", -ON_TIME_MINS] }, { $lte: ["$lateBy", ON_TIME_MINS] }] },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);
}

/** Every student who is or was with one of the teachers, or had a class with one of them in the periods */
function readStudents(teacherIds: ObjectId[], classStudentIds: ObjectId[]): Promise<StudentRow[]> {
  return StudentModel.find({
    $or: [{ teacherId: { $in: teacherIds } }, { "teacherHistory.teacher": { $in: teacherIds } }, { _id: { $in: classStudentIds } }],
  })
    .select("teacherId createdAt admissionDate classStartingDate teacherHistory")
    .lean<StudentRow[]>();
}

/** The weekly routine of each teacher and student: the newest active one, else the last one they had */
async function readRoutines(teacherIds: ObjectId[]): Promise<Map<string, WeeklyClass[]>> {
  const schedules = await ScheduleModel.find({ teacher: { $in: teacherIds } })
    .select("teacher student dayOfWeek weekly_days_list day_times startTime endTime duration")
    .sort({ isActive: 1, updatedAt: 1 })
    .lean<(ScheduleTimes & { teacher: ObjectId; student?: ObjectId })[]>();
  return new Map(schedules.filter((s) => s.student).map((s) => [pairKey(s.teacher, s.student), weeklyClassesOf(s)]));
}

function readFeedback(teacherIds: ObjectId[], range: DayRange): Promise<{ _id: ObjectId; count: number; average: number }[]> {
  return FeedbackModel.aggregate([
    { $match: { teacher: { $in: teacherIds }, createdAt: instants(range) } },
    { $group: { _id: "$teacher", count: { $sum: 1 }, average: { $avg: "$rating" } } },
  ]);
}

/** Works out the results from the records as they are now, ranked ones first: for the teachers given, else for the whole leaderboard */
async function computeLeaderboard(period: LeaderboardPeriod, now: Date, only?: string[]): Promise<RankedTeacher[]> {
  const teachers = await TeacherModel.find(only ? { _id: { $in: only } } : { status: { $in: ["active", "on-leave"] } })
    .select("teacherId fullName designation")
    .lean<TeacherRow[]>();
  if (teachers.length === 0) return [];

  const ids = teachers.map((t) => t._id);
  const [classes, previousClasses, routines, feedback] = await Promise.all([
    readClassCounts(ids, period.days),
    period.previous ? readClassCounts(ids, period.previous) : [],
    readRoutines(ids),
    readFeedback(ids, feedbackDays(period)),
  ]);
  const students = await readStudents(ids, [...classes, ...previousClasses].map((row) => row._id.student));

  const figures = new Map(
    teachers.map((t): [string, TeacherFigures] => [
      String(t._id),
      {
        teacher: String(t._id),
        teacherId: t.teacherId ?? "",
        fullName: t.fullName ?? "",
        designation: t.designation ?? "",
        students: 0,
        doneClasses: 0,
        dueClasses: 0,
        countedClasses: 0,
        timedClasses: 0,
        onTimeClasses: 0,
        feedbackCount: 0,
        feedbackAverage: null,
        previousDue: 0,
        previousCounted: 0,
      },
    ])
  );

  const doneOf = new Map<string, number>();
  const previousDoneOf = new Map(previousClasses.map((row): [string, number] => [pairKey(row._id.teacher, row._id.student), row.done]));
  const teachersOf = new Map<string, Set<string>>();
  const connect = (student: unknown, teacher: unknown) => {
    if (!teacher || !figures.has(String(teacher))) return;
    const set = teachersOf.get(String(student)) ?? new Set<string>();
    teachersOf.set(String(student), set.add(String(teacher)));
  };

  for (const row of classes) {
    const teacher = figures.get(String(row._id.teacher))!;
    teacher.doneClasses += row.done;
    teacher.timedClasses += row.timed;
    teacher.onTimeClasses += row.onTime;
    doneOf.set(pairKey(row._id.teacher, row._id.student), row.done);
    connect(row._id.student, row._id.teacher);
  }
  previousClasses.forEach((row) => connect(row._id.student, row._id.teacher));
  feedback.forEach((row) => {
    const teacher = figures.get(String(row._id));
    if (teacher) Object.assign(teacher, { feedbackCount: row.count, feedbackAverage: Math.round(row.average * 100) / 100 });
  });

  const clock = academyClock(now);
  for (const student of students) {
    connect(student._id, student.teacherId);
    student.teacherHistory?.forEach((entry) => connect(student._id, entry?.teacher));

    for (const teacherId of teachersOf.get(String(student._id)) ?? []) {
      const teacher = figures.get(teacherId)!;
      const key = pairKey(teacherId, student._id);
      const weekly = routines.get(key) ?? [];

      const done = doneOf.get(key) ?? 0;
      const days = assignedDays(student, teacherId, period.days, clock.monthKey, done > 0);
      if (days.length > 0) teacher.students++;
      const counts = routineCounts(weekly, days, done, clock);
      teacher.dueClasses += counts.due;
      teacher.countedClasses += counts.counted;

      if (!period.previous) continue;
      const previousDone = previousDoneOf.get(key) ?? 0;
      const previousDays = assignedDays(student, teacherId, period.previous, clock.monthKey, previousDone > 0);
      const previous = routineCounts(weekly, previousDays, previousDone, clock);
      teacher.previousDue += previous.due;
      teacher.previousCounted += previous.counted;
    }
  }

  return rankTeachers([...figures.values()], period.minClasses);
}

/**
 * The kept result of a month that is final. Last month is worked out once and read back from that record ever after.
 * An older month that was never kept gives null: today's records no longer tell what it was then, so it is not stored.
 */
async function readKeptMonth(period: LeaderboardPeriod, now: Date): Promise<RankedTeacher[] | null> {
  const { month, state } = period;
  if (!month || state !== "final") return null;

  const saved = await TeacherLeaderboardMonthModel.findOne({ month }).select("entries").lean<{ entries: RankedTeacher[] }>();
  if (saved) return saved.entries;
  if (month !== shiftMonth(academyClock(now).monthKey, -1)) return null;

  const entries = await computeLeaderboard(period, now);
  if (entries.length === 0) return entries;
  // Two teachers opening the page at once: the first result written is the one both get
  const kept = await TeacherLeaderboardMonthModel.findOneAndUpdate(
    { month },
    { $setOnInsert: { entries } },
    { upsert: true, returnDocument: "after" }
  )
    .select("entries")
    .lean<{ entries: RankedTeacher[] }>();
  return kept?.entries ?? entries;
}

/** The period's leaderboard: every teacher, ranked ones first */
export async function readTeacherLeaderboard(period: LeaderboardPeriod, now: Date = new Date()): Promise<RankedTeacher[]> {
  await dbConnect();
  return (await readKeptMonth(period, now)) ?? computeLeaderboard(period, now);
}

/** A teacher's figures and score without the rank, which only means something on the whole leaderboard */
export type TeacherScore = Omit<RankedTeacher, "rank">;

/**
 * The same scores for the teachers given, whatever their status, by teacher id. A teacher missing from a kept month
 * (inactive when it was kept) is worked out from the records as they are now.
 */
export async function readTeacherScores(teacherIds: string[], period: LeaderboardPeriod, now: Date = new Date()): Promise<Map<string, TeacherScore>> {
  await dbConnect();
  const byTeacher = (scores: TeacherScore[]) => scores.map((s): [string, TeacherScore] => [String(s.teacher), s]);
  const kept = new Map(byTeacher((await readKeptMonth(period, now)) ?? []));
  const missing = teacherIds.filter((id) => !kept.has(id));
  const computed = missing.length > 0 ? await computeLeaderboard(period, now, missing) : [];
  return new Map([...kept, ...byTeacher(computed)]);
}
