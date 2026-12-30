import mongoose, { Schema } from "mongoose";

/**
 * One counter per key (e.g. "teacher-register:203.0.113.7") and time window. MongoDB removes each counter by
 * itself once `expiresAt` has passed (TTL index), so the collection stays small.
 */
const RateLimitSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    count: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false }
);

RateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.RateLimit) {
  mongoose.deleteModel("RateLimit");
}

export const RateLimitModel = mongoose.models.RateLimit ?? mongoose.model("RateLimit", RateLimitSchema);

export default RateLimitModel;
