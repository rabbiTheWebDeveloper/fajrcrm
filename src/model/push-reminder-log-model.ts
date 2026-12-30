import mongoose, { Schema, type Model } from "mongoose";

/**
 * "This reminder has been handled." The class-reminder job runs every few minutes and sees the same upcoming class
 * several times; it first claims a key here (the unique index makes the claim atomic) and only the run that got it
 * sends. Keys look like `rem:<schedule>:<date>:<minute>:s` and are deleted after three days.
 */
const PushReminderLogSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    createdAt: { type: Date, default: Date.now, expires: 3 * 24 * 60 * 60 },
  },
  { versionKey: false }
);

export interface PushReminderLogDoc {
  key: string;
  createdAt: Date;
}

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.PushReminderLog) {
  mongoose.deleteModel("PushReminderLog");
}

export const PushReminderLogModel: Model<PushReminderLogDoc> =
  (mongoose.models.PushReminderLog as Model<PushReminderLogDoc>) ??
  mongoose.model<PushReminderLogDoc>("PushReminderLog", PushReminderLogSchema);

export default PushReminderLogModel;
