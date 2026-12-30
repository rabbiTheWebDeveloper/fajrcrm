import mongoose, { Schema, type Model } from "mongoose";

/**
 * Wrong Accounts PIN (or password) tries per user (_id = user id). Five in a row lock that user
 * out for a while. Documents expire a day after the last change.
 */
const AccountsPinAttemptSchema = new Schema(
  {
    _id: { type: String, required: true },
    failures: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

AccountsPinAttemptSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export interface AccountsPinAttempt {
  _id: string;
  failures: number;
  lockedUntil: Date | null;
}

if (process.env.NODE_ENV !== "production" && mongoose.models.AccountsPinAttempt) {
  mongoose.deleteModel("AccountsPinAttempt");
}

export const AccountsPinAttemptModel: Model<AccountsPinAttempt> =
  (mongoose.models.AccountsPinAttempt as Model<AccountsPinAttempt>) ??
  mongoose.model<AccountsPinAttempt>("AccountsPinAttempt", AccountsPinAttemptSchema);

export default AccountsPinAttemptModel;
