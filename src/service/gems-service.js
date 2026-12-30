import { dbConnect } from "@/service/mongo";
import { TeacherGemsModel } from "@/model/teacher-gems-model";
import mongoose from "mongoose";
import { GEM_VALUES } from "@/lib/gem-rules";
import { gemsMonthStart, monthlyGemsNow, streakAfterClass, streakMilestone, streakNow } from "@/lib/teacher-gems-dates";
import { readRoutineDays } from "@/queries/teacher-routine-days";

// ── Tier definitions (sorted ascending by minGems) ───────────────────────────
export const TIERS = [
  { name: "starter",  label: "Starter",          emoji: "🌱", minGems: 0,      maxGems: 99 },
  { name: "bronze",   label: "Bronze Teacher", emoji: "🥉", minGems: 100,    maxGems: 499 },
  { name: "silver",   label: "Silver Teacher", emoji: "🥈", minGems: 500,    maxGems: 1499 },
  { name: "gold",     label: "Gold Teacher",   emoji: "🥇", minGems: 1500,   maxGems: 4999 },
  { name: "diamond",  label: "Diamond Teacher",emoji: "💎", minGems: 5000,   maxGems: 9999 },
  { name: "elite",    label: "Elite Master",      emoji: "👑", minGems: 10000,  maxGems: Infinity },
];

export function getTierInfo(totalGems) {
  const t = [...TIERS].reverse().find((t) => totalGems >= t.minGems) || TIERS[0];
  const next = TIERS.find((tier) => tier.minGems > totalGems) || null;
  const progressToNext = next
    ? Math.round(((totalGems - t.minGems) / (next.minGems - t.minGems)) * 100)
    : 100;
  return { ...t, next, progressToNext };
}

/** The weekdays the teacher has routine classes on: a day off never breaks the streak */
async function classDaysOf(tid) {
  return (await readRoutineDays([tid])).get(String(tid));
}

/**
 * Award (or deduct) gems for a teacher action.
 * @param {string} teacherId  — Teacher._id (string or ObjectId)
 * @param {string} action     — key from GEM_VALUES
 * @param {string|null} refId — ClassSession._id (optional)
 * @returns {{ gems: number, totalGems: number, monthlyGems: number, tier: object, streakBonus: number }}
 */
export async function awardGems(teacherId, action, refId = null) {
  const gems = GEM_VALUES[action];
  if (gems === undefined) throw new Error(`Unknown gem action: ${action}`);
  const { totalGems, monthlyGems, streak, tier, streakBonus } = await awardGemsMultiple(teacherId, [{ action, refId }]);
  return { gems, streakBonus, totalGems, monthlyGems, streak, tier };
}

/**
 * ✅ OPTIMIZED: Award multiple gem actions with a SINGLE write.
 * Replaces calling awardGems() 2–4 times sequentially on class end.
 *
 * @param {string} teacherId  — Teacher._id (string or ObjectId)
 * @param {Array<{action: string, refId?: string|null}>} actions — list of actions to apply
 * @returns {{ totalGems, monthlyGems, streak, tier, breakdown }}
 */
export async function awardGemsMultiple(teacherId, actions, defaultRefId = null) {
  await dbConnect();

  const tid = typeof teacherId === "string"
    ? new mongoose.Types.ObjectId(teacherId)
    : teacherId;

  const now = new Date();
  const firstOfMonth = gemsMonthStart(now);

  // Upsert the gems doc in one query. The streak only moves with a completed class, and needs the class weekdays.
  const completesClass = actions.some(({ action }) => action === "class_completed");
  const [doc, classDays] = await Promise.all([
    TeacherGemsModel.findOneAndUpdate({ teacher: tid }, { $setOnInsert: { teacher: tid } }, { upsert: true, new: true }),
    completesClass ? classDaysOf(tid) : undefined,
  ]);

  // Reset monthly gems if new month
  if (!doc.monthlyResetAt || doc.monthlyResetAt < firstOfMonth) {
    doc.monthlyGems = 0;
    doc.monthlyResetAt = firstOfMonth;
  }

  const breakdown = [];
  let streakBonus = 0;

  // Apply all actions in a single pass
  for (const { action, refId = defaultRefId } of actions) {
    const gems = GEM_VALUES[action];
    if (gems === undefined) {
      console.warn(`[awardGemsMultiple] Unknown gem action skipped: ${action}`);
      continue;
    }

    doc.monthlyGems = (doc.monthlyGems || 0) + gems;
    doc.totalGems   = Math.max(0, (doc.totalGems || 0) + gems);
    doc.history.push({ action, gems, ref: refId || null });
    breakdown.push({ action, gems });

    // Streak logic — only on class_completed
    if (action === "class_completed") {
      const { streak, newDay } = streakAfterClass(doc, now, classDays);
      doc.streak = streak;
      if (newDay) doc.lastStreakDate = now;

      // Only the day's first completed class can earn the bonus
      const milestone = newDay ? streakMilestone(streak) : null;
      if (milestone) {
        streakBonus = GEM_VALUES[milestone];
        doc.totalGems   = Math.max(0, doc.totalGems + streakBonus);
        doc.monthlyGems = doc.monthlyGems + streakBonus;
        doc.history.push({ action: milestone, gems: streakBonus, ref: refId });
        breakdown.push({ action: milestone, gems: streakBonus });
      }
    }
  }

  // Cap history at 100 entries
  if (doc.history.length > 100) {
    doc.history = doc.history.slice(-100);
  }

  // Recalculate tier once
  const tierInfo = getTierInfo(doc.totalGems);
  doc.tier = tierInfo.name;

  // ✅ Single save — one DB write for all actions
  await doc.save();

  return {
    totalGems:   doc.totalGems,
    monthlyGems: doc.monthlyGems,
    streak:      doc.streak,
    tier:        tierInfo,
    breakdown,
    streakBonus,
  };
}

/**
 * Get a teacher's current gems data.
 * @param {string} teacherId
 */
export async function getTeacherGems(teacherId) {
  await dbConnect();
  const tid = typeof teacherId === "string"
    ? new mongoose.Types.ObjectId(teacherId)
    : teacherId;

  const [doc, classDays] = await Promise.all([TeacherGemsModel.findOne({ teacher: tid }).lean(), classDaysOf(tid)]);
  if (!doc) {
    return {
      totalGems: 0,
      monthlyGems: 0,
      streak: 0,
      tier: getTierInfo(0),
      history: [],
    };
  }

  return {
    totalGems:   doc.totalGems,
    monthlyGems: monthlyGemsNow(doc),
    streak:      streakNow(doc, new Date(), classDays),
    tier:        getTierInfo(doc.totalGems),
    history:     (doc.history || []).slice(-20).reverse(), // last 20, newest first
  };
}

/**
 * Manually award or deduct a custom amount of gems for a teacher.
 * @param {string} teacherId
 * @param {number} amount
 * @param {string} note
 */
export async function manualGemsAdjustment(teacherId, amount, note = "Admin adjustment") {
  await dbConnect();
  const tid = typeof teacherId === "string"
    ? new mongoose.Types.ObjectId(teacherId)
    : teacherId;

  const now = new Date();
  const firstOfMonth = gemsMonthStart(now);

  // Upsert the gems doc
  const doc = await TeacherGemsModel.findOneAndUpdate(
    { teacher: tid },
    { $setOnInsert: { teacher: tid } },
    { upsert: true, new: true }
  );

  // Reset monthly gems if new month
  if (!doc.monthlyResetAt || doc.monthlyResetAt < firstOfMonth) {
    doc.monthlyGems = 0;
    doc.monthlyResetAt = firstOfMonth;
  }

  // Update gems
  doc.monthlyGems = (doc.monthlyGems || 0) + amount;
  doc.totalGems   = Math.max(0, (doc.totalGems || 0) + amount); // floor at 0

  // History entry
  doc.history.push({
    action: "admin_adjustment",
    gems: amount,
    note: note,
  });

  if (doc.history.length > 100) {
    doc.history = doc.history.slice(-100);
  }

  // Recalculate tier
  const tierInfo = getTierInfo(doc.totalGems);
  doc.tier = tierInfo.name;

  await doc.save();

  return {
    success: true,
    totalGems: doc.totalGems,
    monthlyGems: doc.monthlyGems,
    tier: tierInfo,
    amountAdded: amount
  };
}

