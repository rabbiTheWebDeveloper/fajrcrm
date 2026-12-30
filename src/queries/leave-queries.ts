import { dbConnect } from "@/service/mongo";
import { UserLeaveModel } from "@/model/user-leave-model";
import { loadPeople } from "@/queries/attendance-queries";
import { isoDate, text } from "@/queries/employee-queries";
import { hasWorkingDay, isRealDate, rangesOverlap } from "@/lib/attendance-calendar";
import { HR_LIMITS, LEAVE_TYPES, LEAVE_TYPE_LABELS, dhakaDate, longDay, type LeaveEntry, type LeaveType } from "@/lib/attendance-config";
import { SELF_EDIT_MESSAGE, isSelfLocked } from "@/lib/hr-access";
import { cleanText, isDateWithin, isLeaveRange, isObjectIdString, unknownKeys } from "@/lib/hr-input";
import {
  MISSING_VERSION_MESSAGE,
  NOTHING_CHANGED_MESSAGE,
  UNKNOWN_FIELDS_MESSAGE,
  hasVersion,
  inTransaction,
  normalizeId,
  parseVersion,
  refuse,
  writeHrChange,
  type HrSession,
  type WriteOutcome,
} from "@/lib/hr-write";
import type { ModuleActor } from "@/lib/module-access";

export const LEAVE_CHANGED_MESSAGE = "This leave entry was changed by someone else. Reload it and try again.";
const OVERLAP_MESSAGE = "This person already has leave on some of those days.";
const ONLY_FRIDAYS_MESSAGE = "That range has no working day (only Fridays)";
const TYPE_MESSAGE = "Choose a leave type.";
const REASON_MESSAGE = `The reason must be text of at most ${HR_LIMITS.reasonMax} characters.`;
const NOT_FOUND_MESSAGE = "That leave entry was not found.";

/** A leave document as it comes back from a lean read. */
interface StoredLeave {
  _id: unknown;
  user: unknown;
  fromDate: string;
  toDate: string;
  leaveType: string;
  reason?: string;
  createdByName?: string;
  updatedAt?: Date;
}

/** A leave document as the browser gets it. `daysInMonth` is 0 here because no month is shown yet: the modal reloads for the real figure. */
export function toLeaveEntry(doc: StoredLeave): LeaveEntry {
  return {
    _id: String(doc._id),
    fromDate: text(doc.fromDate),
    toDate: text(doc.toDate),
    leaveType: doc.leaveType as LeaveType,
    reason: text(doc.reason),
    daysInMonth: 0,
    createdByName: text(doc.createdByName),
    version: isoDate(doc.updatedAt) ?? "",
  };
}

/** What the audit log keeps of a leave entry. */
const auditLeave = (leave: StoredLeave) => ({ fromDate: text(leave.fromDate), toDate: text(leave.toDate), leaveType: text(leave.leaveType), reason: text(leave.reason) });

const has = (input: Record<string, unknown>, key: string) => Object.hasOwn(input, key);
const isLeaveType = (value: unknown): value is LeaveType => typeof value === "string" && (LEAVE_TYPES as readonly string[]).includes(value);
const describe = (leave: StoredLeave) => `${LEAVE_TYPE_LABELS[leave.leaveType as LeaveType] ?? "Leave"} leave from ${longDay(leave.fromDate)} to ${longDay(leave.toDate)}`;

/** Why two dates are not a leave range, or null when they are one. */
function rangeProblem(from: unknown, to: unknown): string | null {
  if (!isRealDate(from) || !isRealDate(to)) return "Enter real dates for the first and the last day of the leave.";
  if (from > to) return "The last day of the leave cannot be before the first day.";
  if (!isLeaveRange(from, to)) return `Leave can be at most ${HR_LIMITS.leaveMaxSpan} days long.`;
  return null;
}

const outsideWindow = (date: string, today: string) => !isDateWithin(date, today, HR_LIMITS.daysBack, HR_LIMITS.daysAhead);
const WINDOW_MESSAGE = `Leave can be recorded from ${HR_LIMITS.daysBack} days back to ${HR_LIMITS.daysAhead} days ahead.`;

/**
 * True when another entry of the same person shares a day with this range. Best effort: nothing in the database forbids
 * two entries from racing in together, but the month's figures count a day covered twice only once, so a rare overlap
 * does no harm.
 */
async function overlapsOther(session: HrSession, userId: string, range: { fromDate: string; toDate: string }, exceptId?: string) {
  const filter: Record<string, unknown> = { user: userId, fromDate: { $lte: range.toDate } };
  if (exceptId) filter._id = { $ne: exceptId };
  const others = (await UserLeaveModel.find(filter).select("fromDate toDate").session(session).lean()) as StoredLeave[];
  return others.some((other) => rangesOverlap(range, { fromDate: text(other.fromDate), toDate: text(other.toDate) }));
}

const CREATE_KEYS = ["userId", "fromDate", "toDate", "leaveType", "reason"] as const;

/** Records leave for a person: an inclusive range of days, at least one of them a working day, not overlapping the person's other leave. */
export async function createLeave(actor: ModuleActor, input: Record<string, unknown>, now: Date = new Date()): Promise<WriteOutcome<{ leave: LeaveEntry }>> {
  if (unknownKeys(input, CREATE_KEYS).length > 0) return refuse(400, UNKNOWN_FIELDS_MESSAGE);
  if (!isObjectIdString(input.userId)) return refuse(400, "Choose the person this leave is for.");
  const userId = normalizeId(input.userId);

  const problem = rangeProblem(input.fromDate, input.toDate);
  if (problem) return refuse(400, problem);
  const range = { fromDate: input.fromDate as string, toDate: input.toDate as string };
  const today = dhakaDate(now);
  if (outsideWindow(range.fromDate, today) || outsideWindow(range.toDate, today)) return refuse(400, WINDOW_MESSAGE);
  if (!isLeaveType(input.leaveType)) return refuse(400, TYPE_MESSAGE);
  const reason = has(input, "reason") ? cleanText(input.reason, HR_LIMITS.reasonMax) : "";
  if (reason === null) return refuse(400, REASON_MESSAGE);
  if (!hasWorkingDay(range)) return refuse(400, ONLY_FRIDAYS_MESSAGE);

  await dbConnect();
  const people = await loadPeople([userId]);
  const person = people.get(userId);
  if (!person) return refuse(404, "That account does not exist");
  if (isSelfLocked(actor, userId)) return refuse(403, SELF_EDIT_MESSAGE);

  const data = { user: userId, ...range, leaveType: input.leaveType, reason, createdBy: normalizeId(actor.id), createdByName: actor.fullName };
  const created = await inTransaction(async (session) => {
    if (await overlapsOther(session, userId, range)) return null;
    const [saved] = await UserLeaveModel.create([data], { session });
    const leave = saved.toObject() as StoredLeave;
    await writeHrChange(session, { kind: "leave", targetId: String(leave._id), user: userId, action: "create", before: null, after: leave, reason: "", actor: { id: normalizeId(actor.id), fullName: actor.fullName } });
    return leave;
  });
  if (!created) return refuse(409, OVERLAP_MESSAGE);

  return {
    ok: true,
    leave: toLeaveEntry(created),
    audit: {
      action: "CREATE",
      resource: "UserLeave",
      resourceId: String(created._id),
      description: `${actor.fullName} recorded ${describe(created)} for ${person.fullName}`,
      changes: { before: null, after: auditLeave(created) },
    },
  };
}

const UPDATE_KEYS = ["expectedVersion", "fromDate", "toDate", "leaveType", "reason"] as const;

/** Changes some parts of a leave entry. Dates are re-checked as a whole range only when one of them moves. */
export async function updateLeave(actor: ModuleActor, id: string, input: Record<string, unknown>, now: Date = new Date()): Promise<WriteOutcome<{ leave: LeaveEntry }>> {
  if (unknownKeys(input, UPDATE_KEYS).length > 0) return refuse(400, UNKNOWN_FIELDS_MESSAGE);
  const version = parseVersion(input.expectedVersion);
  if (!version) return refuse(400, MISSING_VERSION_MESSAGE);

  for (const key of ["fromDate", "toDate"] as const) {
    if (has(input, key) && !isRealDate(input[key])) return refuse(400, "Enter real dates for the first and the last day of the leave.");
  }
  if (has(input, "leaveType") && !isLeaveType(input.leaveType)) return refuse(400, TYPE_MESSAGE);
  const reason = has(input, "reason") ? cleanText(input.reason, HR_LIMITS.reasonMax) : undefined;
  if (reason === null) return refuse(400, REASON_MESSAGE);
  if (!(has(input, "fromDate") || has(input, "toDate") || has(input, "leaveType") || has(input, "reason"))) {
    return refuse(400, "Change the dates, the leave type or the reason.");
  }

  await dbConnect();
  const leaveId = normalizeId(id);
  const before = (await UserLeaveModel.findById(leaveId).lean()) as StoredLeave | null;
  if (!before) return refuse(404, NOT_FOUND_MESSAGE);
  const userId = String(before.user);
  if (isSelfLocked(actor, userId)) return refuse(403, SELF_EDIT_MESSAGE);
  if (!hasVersion(before.updatedAt, version)) return refuse(409, LEAVE_CHANGED_MESSAGE);

  const fromDate = has(input, "fromDate") ? (input.fromDate as string) : text(before.fromDate);
  const toDate = has(input, "toDate") ? (input.toDate as string) : text(before.toDate);
  const datesChanged = fromDate !== before.fromDate || toDate !== before.toDate;
  const typeChanged = has(input, "leaveType") && input.leaveType !== before.leaveType;
  const reasonChanged = reason !== undefined && reason !== text(before.reason);
  if (!datesChanged && !typeChanged && !reasonChanged) return refuse(400, NOTHING_CHANGED_MESSAGE);

  const range = { fromDate, toDate };
  if (datesChanged) {
    const problem = rangeProblem(fromDate, toDate);
    if (problem) return refuse(400, problem);
    // Only dates that were moved are held to the window: an old entry can still have its reason or type corrected
    const today = dhakaDate(now);
    if ((fromDate !== before.fromDate && outsideWindow(fromDate, today)) || (toDate !== before.toDate && outsideWindow(toDate, today))) return refuse(400, WINDOW_MESSAGE);
    if (!hasWorkingDay(range)) return refuse(400, ONLY_FRIDAYS_MESSAGE);
  }

  const set: Record<string, unknown> = { updatedBy: normalizeId(actor.id), updatedByName: actor.fullName };
  if (datesChanged) Object.assign(set, range);
  if (typeChanged) set.leaveType = input.leaveType;
  if (reasonChanged) set.reason = reason;

  const outcome = await inTransaction(async (session) => {
    if (datesChanged && (await overlapsOther(session, userId, range, leaveId))) return "overlap" as const;
    const saved = (await UserLeaveModel.findOneAndUpdate({ _id: leaveId, updatedAt: version }, { $set: set }, { returnDocument: "after", runValidators: true, session }).lean()) as StoredLeave | null;
    if (!saved) return "stale" as const;
    await writeHrChange(session, { kind: "leave", targetId: leaveId, user: userId, action: "update", before, after: saved, reason: "", actor: { id: normalizeId(actor.id), fullName: actor.fullName } });
    return saved;
  });
  if (outcome === "overlap") return refuse(409, OVERLAP_MESSAGE);
  if (outcome === "stale") return refuse(409, LEAVE_CHANGED_MESSAGE);

  const person = (await loadPeople([userId])).get(userId);
  return {
    ok: true,
    leave: toLeaveEntry(outcome),
    audit: {
      action: "UPDATE",
      resource: "UserLeave",
      resourceId: leaveId,
      description: `${actor.fullName} changed the leave of ${person?.fullName ?? "a deleted account"} to ${describe(outcome)}`,
      changes: { before: auditLeave(before), after: auditLeave(outcome) },
    },
  };
}

const DELETE_KEYS = ["expectedVersion"] as const;

/** Removes a leave entry; its full record stays in the change history. */
export async function deleteLeave(actor: ModuleActor, id: string, input: Record<string, unknown>): Promise<WriteOutcome> {
  if (unknownKeys(input, DELETE_KEYS).length > 0) return refuse(400, UNKNOWN_FIELDS_MESSAGE);
  const version = parseVersion(input.expectedVersion);
  if (!version) return refuse(400, MISSING_VERSION_MESSAGE);

  await dbConnect();
  const leaveId = normalizeId(id);
  const before = (await UserLeaveModel.findById(leaveId).lean()) as StoredLeave | null;
  if (!before) return refuse(404, NOT_FOUND_MESSAGE);
  const userId = String(before.user);
  if (isSelfLocked(actor, userId)) return refuse(403, SELF_EDIT_MESSAGE);
  if (!hasVersion(before.updatedAt, version)) return refuse(409, LEAVE_CHANGED_MESSAGE);

  const removed = await inTransaction(async (session) => {
    const gone = (await UserLeaveModel.findOneAndDelete({ _id: leaveId, updatedAt: version }, { session }).lean()) as StoredLeave | null;
    if (!gone) return null;
    await writeHrChange(session, { kind: "leave", targetId: leaveId, user: userId, action: "delete", before: gone, after: null, reason: "", actor: { id: normalizeId(actor.id), fullName: actor.fullName } });
    return gone;
  });
  if (!removed) return refuse(409, LEAVE_CHANGED_MESSAGE);

  const person = (await loadPeople([userId])).get(userId);
  return {
    ok: true,
    audit: {
      action: "DELETE",
      resource: "UserLeave",
      resourceId: leaveId,
      description: `${actor.fullName} deleted ${describe(removed)} of ${person?.fullName ?? "a deleted account"}`,
      changes: { before: auditLeave(removed), after: null },
    },
  };
}
