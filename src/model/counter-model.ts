// Running numbers (TXN-1042, INV-2026-0311, ...) handed out one at a time. Each number comes from a single atomic
// $inc, so two payments saved at the same moment can never be given the same one, and getting the next number costs
// one query however many records already exist.
import mongoose, { Schema, type Model } from "mongoose";

interface Counter {
  _id: string;
  seq: number;
}

const CounterSchema = new Schema<Counter>(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { versionKey: false }
);

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.Counter) {
  mongoose.deleteModel("Counter");
}

export const CounterModel: Model<Counter> = (mongoose.models.Counter as Model<Counter>) ?? mongoose.model<Counter>("Counter", CounterSchema);

const bump = (key: string) =>
  CounterModel.findOneAndUpdate({ _id: key }, { $inc: { seq: 1 } }, { returnDocument: "after" }).lean<Counter | null>();

/** Moves a counter up to `floor` if it is below it (never down). Creates the counter when it does not exist yet. */
export async function raiseSequence(key: string, floor: number): Promise<void> {
  try {
    await CounterModel.updateOne({ _id: key }, { $max: { seq: floor } }, { upsert: true });
  } catch (error) {
    // Two first-time callers can both try to create the counter; the loser's work is already done by the winner
    if ((error as { code?: number }).code !== 11000) throw error;
  }
}

/**
 * The next number for `key`. The first time a key is used, `readHighest` is asked once for the highest number already
 * in the data, so numbering carries on from where the old records stop.
 */
export async function nextSequence(key: string, readHighest: () => Promise<number>): Promise<number> {
  const bumped = await bump(key);
  if (bumped) return bumped.seq;

  await raiseSequence(key, await readHighest());
  const first = await bump(key);
  if (!first) throw new Error(`Could not start the "${key}" number sequence.`);
  return first.seq;
}

export default CounterModel;
