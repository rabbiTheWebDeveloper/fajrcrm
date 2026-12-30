import { dbConnect } from "@/service/mongo";
import { UserAttendanceModel } from "@/model/user-attendance-model";
import { loadPeople, toRow } from "@/queries/attendance-queries";
import { text } from "@/queries/employee-queries";
import { isRealDate } from "@/lib/attendance-calendar";
import { HR_LIMITS, dhakaClock, dhakaDate, longDay, type AttendanceRow } from "@/lib/attendance-config";
import { SELF_EDIT_MESSAGE, isSelfLocked } from "@/lib/hr-access";
import { cleanText, dhakaClockOf, dhakaInstant, isClock, isDateWithin, isObjectIdString, minuteOf, unknownKeys } from "@/lib/hr-input";
import {
  MISSING_VERSION_MESSAGE,
  NOTHING_CHANGED_MESSAGE,
  UNKNOWN_FIELDS_MESSAGE,
  hasVersion,
  inTransaction,
  isDuplicateKey,
  normalizeId,
  parseVersion,
  refuse,
  writeHrChange,
  type WriteOutcome,
} from "@/lib/hr-write";
import type { ModuleActor } from "@/lib/module-access";

export const DAY_CHANGED_MESSAGE = "This day was changed by someone else. Reload it and try again.";
const DAY_EXISTS_MESSAGE = "This person already has a record for that day. Edit it instead.";
const REASON_MESSAGE = `Say why you are making this change, in at most ${HR_LIMITS.reasonMax} characters.`;
const NOTE_MESSAGE = `The note must be text of at most ${HR_LIMITS.noteMax} characters.`;
const clockMessage = (which: string) => `Enter the ${which} time as hours and minutes on a 24-hour clock, like 09:05.`;
const ORDER_MESSAGE = "Check-out must be at least one minute after check-in, on the same day.";

/** One check-in or check-out as it is stored. Only a live check-in has a place and an IP address; HR never invents one. */
interface StoredEvent {
  time: Date | null;
  timeString: string;
  address: string;
  area: string;
  mapUrl: string;
  accuracy: number | null;
  lat: number | null;
  lng: number | null;
  ip: string;
}

/** An attendance document as it comes back from a lean read. */
interface StoredDay {
  _id: unknown;
  user: unknown;
  dateString: string;
  checkIn?: Partial<StoredEvent> | null;
  checkOut?: Partial<StoredEvent> | null;
  workingMinutes?: number;
  status?: string;
  notes?: string;
  updatedAt?: Date;
}

// The same blank event the model stores for a check-out that has not happened
const EMPTY_EVENT: StoredEvent = { time: null, timeString: "", address: "", area: "", mapUrl: "", accuracy: null, lat: null, lng: null, ip: "" };
const eventAt = (time: Date): StoredEvent => ({ ...EMPTY_EVENT, time, timeString: dhakaClock(time) });

const timeOf = (event: Partial<StoredEvent> | null | undefined) => (event?.time instanceof Date ? event.time : null);
/** "HH:mm" on the Dhaka clock of a stored event, or null when there is none. */
const clockOf = (event: Partial<StoredEvent> | null | undefined) => {
  const time = timeOf(event);
  return time ? dhakaClockOf(time) : null;
};

const minutesBetween = (checkIn: Date, checkOut: Date | null) => (checkOut ? Math.max(0, Math.round((checkOut.getTime() - checkIn.getTime()) / 60_000)) : 0);

/** What the audit log keeps of a day: times and figures only, never a place, a coordinate or an IP address. */
const auditDay = (day: StoredDay) => ({
  date: text(day.dateString),
  checkIn: clockOf(day.checkIn),
  checkOut: clockOf(day.checkOut),
  workingMinutes: day.workingMinutes ?? 0,
  status: text(day.status),
  notes: text(day.notes),
});

const has = (input: Record<string, unknown>, key: string) => Object.hasOwn(input, key);

/** The change reason, cleaned; null when it is missing, empty or too long. */
function readReason(value: unknown): string | null {
  const reason = cleanText(value, HR_LIMITS.reasonMax);
  return reason ? reason : null;
}

/** A date HR may add a day for: real, not in the future, not more than daysBack days ago. */
function dateProblem(date: unknown, today: string): string | null {
  if (!isRealDate(date)) return "Enter a real date.";
  if (date > today) return "A day that has not happened yet cannot be added.";
  return isDateWithin(date, today) ? null : `Days more than ${HR_LIMITS.daysBack} days back cannot be added.`;
}

/**
 * The rules for the times on one day. Only times that were typed are judged, so a note can still be corrected on a day
 * whose own check-in and check-out fall in the same minute. Check-out is at least a minute after check-in (at minute
 * precision, so a stored 09:00:30 and a typed 09:01 are one minute apart), and on today's date nothing may be later than now.
 */
function timeProblem(date: string, now: Date, checkIn: Date, checkOut: Date | null, typed: { checkIn: boolean; checkOut: boolean }): string | null {
  if (!typed.checkIn && !typed.checkOut) return null;
  if (checkOut && minuteOf(checkOut) - minuteOf(checkIn) < 1) return ORDER_MESSAGE;
  if (date === dhakaDate(now)) {
    if (typed.checkIn && checkIn.getTime() > now.getTime()) return "Check-in cannot be later than the time now.";
    if (typed.checkOut && checkOut && checkOut.getTime() > now.getTime()) return "Check-out cannot be later than the time now.";
  }
  return null;
}

const CREATE_KEYS = ["userId", "date", "checkIn", "checkOut", "note", "reason"] as const;

/**
 * Adds a day that has no record. The times are Dhaka clock times on `date`; the status, the minutes worked and the month
 * are worked out here, never taken from the browser. The day and its history entry are saved in one transaction.
 */
export async function createAttendance(actor: ModuleActor, input: Record<string, unknown>, now: Date = new Date()): Promise<WriteOutcome<{ row: AttendanceRow }>> {
  if (unknownKeys(input, CREATE_KEYS).length > 0) return refuse(400, UNKNOWN_FIELDS_MESSAGE);

  if (!isObjectIdString(input.userId)) return refuse(400, "Choose the person this day is for.");
  const userId = normalizeId(input.userId);
  const today = dhakaDate(now);
  const problem = dateProblem(input.date, today);
  if (problem) return refuse(400, problem);
  const date = input.date as string;

  if (!isClock(input.checkIn)) return refuse(400, clockMessage("check-in"));
  const checkIn = dhakaInstant(date, input.checkIn);
  let checkOut: Date | null = null;
  if (has(input, "checkOut") && input.checkOut !== null) {
    if (!isClock(input.checkOut)) return refuse(400, clockMessage("check-out"));
    checkOut = dhakaInstant(date, input.checkOut);
  }
  const note = has(input, "note") ? cleanText(input.note, HR_LIMITS.noteMax) : "";
  if (note === null) return refuse(400, NOTE_MESSAGE);
  const reason = readReason(input.reason);
  if (reason === null) return refuse(400, REASON_MESSAGE);
  const timing = timeProblem(date, now, checkIn, checkOut, { checkIn: true, checkOut: checkOut !== null });
  if (timing) return refuse(400, timing);

  await dbConnect();
  const people = await loadPeople([userId]);
  const person = people.get(userId);
  if (!person) return refuse(404, "That account does not exist");
  if (isSelfLocked(actor, userId)) return refuse(403, SELF_EDIT_MESSAGE);

  const data = {
    user: userId,
    dateString: date,
    month: date.slice(0, 7),
    checkIn: eventAt(checkIn),
    checkOut: checkOut ? eventAt(checkOut) : EMPTY_EVENT,
    workingMinutes: minutesBetween(checkIn, checkOut),
    status: checkOut ? "completed" : "checked-in",
    notes: note,
    createdByHr: true,
    editedBy: normalizeId(actor.id),
    editedByName: actor.fullName,
    editedAt: now,
    editReason: reason,
  };

  let created: StoredDay | null;
  try {
    created = await inTransaction(async (session) => {
      // The unique index (person, day) is the final guard; asking first gives the clear message in the usual case
      const taken = await UserAttendanceModel.findOne({ user: userId, dateString: date }).select("_id").session(session).lean();
      if (taken) return null;
      const [saved] = await UserAttendanceModel.create([data], { session });
      const day = saved.toObject() as StoredDay;
      await writeHrChange(session, { kind: "attendance", targetId: String(day._id), user: userId, action: "create", before: null, after: day, reason, actor: { id: normalizeId(actor.id), fullName: actor.fullName } });
      return day;
    });
  } catch (error) {
    if (isDuplicateKey(error)) return refuse(409, DAY_EXISTS_MESSAGE);
    throw error;
  }
  if (!created) return refuse(409, DAY_EXISTS_MESSAGE);

  return {
    ok: true,
    row: toRow(created as unknown as Record<string, unknown>, people, today),
    audit: {
      action: "CREATE",
      resource: "UserAttendance",
      resourceId: String(created._id),
      description: `${actor.fullName} added ${person.fullName}'s attendance for ${longDay(date)}. Reason: ${reason}`,
      changes: { before: null, after: auditDay(created) },
    },
  };
}

const UPDATE_KEYS = ["expectedVersion", "checkIn", "checkOut", "note", "reason"] as const;

interface DayEdits {
  checkIn?: string;
  /** null clears the check-out */
  checkOut?: string | null;
  note?: string;
}

/** The parts of a correction that were sent, each checked; a refusal otherwise. */
function readEdits(input: Record<string, unknown>): { edits: DayEdits } | { problem: string } {
  const edits: DayEdits = {};
  if (has(input, "checkIn")) {
    if (input.checkIn === null) return { problem: "A check-in cannot be removed. Delete the day instead." };
    if (!isClock(input.checkIn)) return { problem: clockMessage("check-in") };
    edits.checkIn = input.checkIn;
  }
  if (has(input, "checkOut")) {
    if (input.checkOut !== null && !isClock(input.checkOut)) return { problem: clockMessage("check-out") };
    edits.checkOut = input.checkOut;
  }
  if (has(input, "note")) {
    const note = cleanText(input.note, HR_LIMITS.noteMax);
    if (note === null) return { problem: NOTE_MESSAGE };
    edits.note = note;
  }
  return { edits };
}

/**
 * Corrects a day: only the parts that were sent change. A time whose minute is the one already stored is left exactly as
 * it is, seconds and place included. A time with a new minute replaces the event and drops the place, because a GPS stamp
 * next to a time it did not record would be false evidence. The write only matches while the record still has the version
 * the browser saw, so a check-out made meanwhile is never overwritten.
 */
export async function updateAttendance(actor: ModuleActor, id: string, input: Record<string, unknown>, now: Date = new Date()): Promise<WriteOutcome<{ row: AttendanceRow }>> {
  if (unknownKeys(input, UPDATE_KEYS).length > 0) return refuse(400, UNKNOWN_FIELDS_MESSAGE);
  const version = parseVersion(input.expectedVersion);
  if (!version) return refuse(400, MISSING_VERSION_MESSAGE);
  const read = readEdits(input);
  if ("problem" in read) return refuse(400, read.problem);
  const { edits } = read;
  if (edits.checkIn === undefined && edits.checkOut === undefined && edits.note === undefined) return refuse(400, "Change the check-in time, the check-out time or the note.");
  const reason = readReason(input.reason);
  if (reason === null) return refuse(400, REASON_MESSAGE);

  await dbConnect();
  const dayId = normalizeId(id);
  const before = (await UserAttendanceModel.findById(dayId).lean()) as StoredDay | null;
  if (!before) return refuse(404, "That day was not found.");
  const userId = String(before.user);
  if (isSelfLocked(actor, userId)) return refuse(403, SELF_EDIT_MESSAGE);
  if (!hasVersion(before.updatedAt, version)) return refuse(409, DAY_CHANGED_MESSAGE);
  const date = text(before.dateString);
  if (!isRealDate(date)) return refuse(400, "This record has no valid date and cannot be corrected here.");

  const inChanged = edits.checkIn !== undefined && edits.checkIn !== clockOf(before.checkIn);
  const checkIn = inChanged ? dhakaInstant(date, edits.checkIn as string) : timeOf(before.checkIn);
  let outChanged = false;
  let checkOut = timeOf(before.checkOut);
  if (edits.checkOut === null) {
    outChanged = checkOut !== null;
    checkOut = null;
  } else if (edits.checkOut !== undefined && edits.checkOut !== clockOf(before.checkOut)) {
    outChanged = true;
    checkOut = dhakaInstant(date, edits.checkOut);
  }
  const noteChanged = edits.note !== undefined && edits.note !== text(before.notes);

  if (!checkIn) return refuse(400, "This day has no check-in. Enter a check-in time.");
  if (!inChanged && !outChanged && !noteChanged) return refuse(400, NOTHING_CHANGED_MESSAGE);
  const timing = timeProblem(date, now, checkIn, checkOut, { checkIn: inChanged, checkOut: outChanged });
  if (timing) return refuse(400, timing);

  const set: Record<string, unknown> = { editedBy: normalizeId(actor.id), editedByName: actor.fullName, editedAt: now, editReason: reason };
  if (inChanged) set.checkIn = eventAt(checkIn);
  if (outChanged) set.checkOut = checkOut ? eventAt(checkOut) : EMPTY_EVENT;
  if (inChanged || outChanged) {
    set.workingMinutes = minutesBetween(checkIn, checkOut);
    set.status = checkOut ? "completed" : "checked-in";
  }
  if (noteChanged) set.notes = edits.note;

  const after = await inTransaction(async (session) => {
    const saved = (await UserAttendanceModel.findOneAndUpdate({ _id: dayId, updatedAt: version }, { $set: set }, { returnDocument: "after", runValidators: true, session }).lean()) as StoredDay | null;
    if (!saved) return null;
    await writeHrChange(session, { kind: "attendance", targetId: dayId, user: userId, action: "update", before, after: saved, reason, actor: { id: normalizeId(actor.id), fullName: actor.fullName } });
    return saved;
  });
  if (!after) return refuse(409, DAY_CHANGED_MESSAGE);

  const people = await loadPeople([userId]);
  return {
    ok: true,
    row: toRow(after as unknown as Record<string, unknown>, people, dhakaDate(now)),
    audit: {
      action: "UPDATE",
      resource: "UserAttendance",
      resourceId: dayId,
      description: `${actor.fullName} corrected ${people.get(userId)?.fullName ?? "a deleted account"}'s attendance for ${longDay(date)}. Reason: ${reason}`,
      changes: { before: auditDay(before), after: auditDay(after) },
    },
  };
}

const DELETE_KEYS = ["expectedVersion", "reason"] as const;

/** Removes a day that was wrongly created. Its full record, places included, stays in the change history. */
export async function deleteAttendance(actor: ModuleActor, id: string, input: Record<string, unknown>): Promise<WriteOutcome> {
  if (unknownKeys(input, DELETE_KEYS).length > 0) return refuse(400, UNKNOWN_FIELDS_MESSAGE);
  const version = parseVersion(input.expectedVersion);
  if (!version) return refuse(400, MISSING_VERSION_MESSAGE);
  const reason = readReason(input.reason);
  if (reason === null) return refuse(400, REASON_MESSAGE);

  await dbConnect();
  const dayId = normalizeId(id);
  const before = (await UserAttendanceModel.findById(dayId).lean()) as StoredDay | null;
  if (!before) return refuse(404, "That day was not found.");
  const userId = String(before.user);
  if (isSelfLocked(actor, userId)) return refuse(403, SELF_EDIT_MESSAGE);
  if (!hasVersion(before.updatedAt, version)) return refuse(409, DAY_CHANGED_MESSAGE);

  const removed = await inTransaction(async (session) => {
    const gone = (await UserAttendanceModel.findOneAndDelete({ _id: dayId, updatedAt: version }, { session }).lean()) as StoredDay | null;
    if (!gone) return null;
    await writeHrChange(session, { kind: "attendance", targetId: dayId, user: userId, action: "delete", before: gone, after: null, reason, actor: { id: normalizeId(actor.id), fullName: actor.fullName } });
    return gone;
  });
  if (!removed) return refuse(409, DAY_CHANGED_MESSAGE);

  const person = (await loadPeople([userId])).get(userId);
  return {
    ok: true,
    audit: {
      action: "DELETE",
      resource: "UserAttendance",
      resourceId: dayId,
      description: `${actor.fullName} deleted ${person?.fullName ?? "a deleted account"}'s attendance for ${longDay(text(removed.dateString))}. Reason: ${reason}`,
      changes: { before: auditDay(removed), after: null },
    },
  };
}
