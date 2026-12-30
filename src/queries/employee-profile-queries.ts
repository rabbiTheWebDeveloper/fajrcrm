import { dbConnect } from "@/service/mongo";
import { UserModel } from "@/model/user-model";
import { NAME_COLLATION, text } from "@/queries/employee-queries";
import { BLOOD_GROUPS, HR_LIMITS } from "@/lib/attendance-config";
import { SELF_EDIT_MESSAGE, isSelfLocked } from "@/lib/hr-access";
import { cleanText, unknownKeys } from "@/lib/hr-input";
import { NOTHING_CHANGED_MESSAGE, UNKNOWN_FIELDS_MESSAGE, inTransaction, normalizeId, refuse, writeHrChange, type WriteOutcome } from "@/lib/hr-write";
import type { ModuleActor } from "@/lib/module-access";

/** The details printed on a person's ID card that HR may correct. */
export interface EmployeeProfile {
  employeeId: string;
  bloodGroup: string;
  designation: string;
}

const PROFILE_FIELDS = "fullName employeeId bloodGroup designation";
const EMPLOYEE_ID_PATTERN = new RegExp(`^[A-Za-z0-9._-]{1,${HR_LIMITS.employeeIdMax}}$`);
const DUPLICATE_MESSAGE = "Another person already has this Employee ID.";

/** A user document as it comes back from a lean read of the profile fields. */
interface StoredUser extends Partial<EmployeeProfile> {
  fullName?: string;
}

const has = (input: Record<string, unknown>, key: string) => Object.hasOwn(input, key);
const profileOf = (user: StoredUser): EmployeeProfile => ({ employeeId: text(user.employeeId).trim(), bloodGroup: text(user.bloodGroup), designation: text(user.designation) });

/** The parts of the form that were sent, each checked; a refusal otherwise. An empty text clears the field. */
function readProfile(input: Record<string, unknown>): { sent: Partial<EmployeeProfile> } | { problem: string } {
  const sent: Partial<EmployeeProfile> = {};
  if (has(input, "employeeId")) {
    const value = typeof input.employeeId === "string" ? input.employeeId.trim() : null;
    // Strict on purpose: a hidden character in an ID would look identical and never match
    if (value === null || (value !== "" && !EMPLOYEE_ID_PATTERN.test(value))) {
      return { problem: `The Employee ID can use letters, digits, dots, dashes and underscores, up to ${HR_LIMITS.employeeIdMax} characters.` };
    }
    sent.employeeId = value;
  }
  if (has(input, "bloodGroup")) {
    const value = input.bloodGroup;
    if (typeof value !== "string" || (value !== "" && !(BLOOD_GROUPS as readonly string[]).includes(value))) return { problem: "Choose a blood group from the list, or leave it empty." };
    sent.bloodGroup = value;
  }
  if (has(input, "designation")) {
    const value = cleanText(input.designation, HR_LIMITS.designationMax);
    if (value === null) return { problem: `The designation must be text of at most ${HR_LIMITS.designationMax} characters.` };
    sent.designation = value;
  }
  return { sent };
}

const UPDATE_KEYS = ["employeeId", "bloodGroup", "designation"] as const;

/**
 * Corrects the Employee ID, blood group and designation printed on a person's ID card. Only what was sent and differs
 * is written. A new Employee ID must not belong to anyone else (capitals ignored); an ID that was not changed saves
 * even when another person has it too, because the data already holds such a pair, and comes back as a warning.
 * Best effort under a race: no unique index backs the Employee ID, so two saves at the same instant could both pass.
 */
export async function updateEmployeeProfile(actor: ModuleActor, id: string, input: Record<string, unknown>): Promise<WriteOutcome<{ employee: EmployeeProfile; warnings: string[] }>> {
  if (unknownKeys(input, UPDATE_KEYS).length > 0) return refuse(400, UNKNOWN_FIELDS_MESSAGE);
  const read = readProfile(input);
  if ("problem" in read) return refuse(400, read.problem);
  const { sent } = read;
  if (Object.keys(sent).length === 0) return refuse(400, "Change the Employee ID, the blood group or the designation.");

  await dbConnect();
  const userId = normalizeId(id);
  const stored = (await UserModel.findById(userId).select(PROFILE_FIELDS).lean()) as StoredUser | null;
  if (!stored) return refuse(404, "That account does not exist");
  if (isSelfLocked(actor, userId)) return refuse(403, SELF_EDIT_MESSAGE);

  const before = profileOf(stored);
  const set: Partial<EmployeeProfile> = {};
  for (const key of UPDATE_KEYS) if (sent[key] !== undefined && sent[key] !== before[key]) set[key] = sent[key];
  if (Object.keys(set).length === 0) return refuse(400, NOTHING_CHANGED_MESSAGE);

  // Only an Employee ID that really is someone else's is a clash; the same ID in other capitals is the person's own
  const finalId = set.employeeId ?? before.employeeId;
  const isNewId = set.employeeId !== undefined && set.employeeId !== "" && set.employeeId.toLowerCase() !== before.employeeId.toLowerCase();
  const holder = finalId ? await UserModel.findOne({ _id: { $ne: userId }, employeeId: finalId }).collation(NAME_COLLATION).select("_id").lean() : null;
  if (holder && isNewId) return refuse(409, DUPLICATE_MESSAGE);

  const after = await inTransaction(async (session) => {
    const saved = (await UserModel.findOneAndUpdate({ _id: userId }, { $set: set }, { returnDocument: "after", runValidators: true, session }).select(PROFILE_FIELDS).lean()) as StoredUser | null;
    if (!saved) return null;
    await writeHrChange(session, { kind: "employee", targetId: userId, user: userId, action: "update", before, after: profileOf(saved), reason: "", actor: { id: normalizeId(actor.id), fullName: actor.fullName } });
    return profileOf(saved);
  });
  if (!after) return refuse(404, "That account does not exist");

  return {
    ok: true,
    employee: after,
    warnings: holder ? ["Another person also has this Employee ID. Check which of the two is right."] : [],
    audit: {
      action: "UPDATE",
      resource: "User",
      resourceId: userId,
      description: `${actor.fullName} changed the ID card details of ${text(stored.fullName) || "an account"}`,
      changes: { before, after },
    },
  };
}
