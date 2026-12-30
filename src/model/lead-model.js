import mongoose, { Schema } from "mongoose";
import {
  FOLLOW_UP_CHANNELS,
  FOLLOW_UP_TYPES,
  LEAD_SOURCES,
  LEAD_STATUSES,
  MAX_FOLLOW_UP_NOTE,
} from "@/lib/lead-config";

// Details captured by the website free-trial form (/book-trial), kept structured for reporting.
// A readable copy is also written to the lead's `note` for the CRM.
const TrialBookingSchema = new Schema(
  {
    studentName: { type: String, trim: true },
    studentGender: { type: String, enum: ["male", "female"] },
    studentAge: { type: Number, min: 3, max: 90 },
    preferredDate: { type: String }, // "YYYY-MM-DD" (BDT)
    preferredTime: { type: String }, // "HH:mm" (BDT)
    preferredAt: { type: Date }, // same slot as an absolute instant
    teacherLanguage: { type: String, enum: ["english", "bangla"] },
    teacherGender: { type: String, enum: ["male", "female"] },
    courseSlug: { type: String, trim: true, default: "" },
    visitorNote: { type: String, trim: true, maxlength: 500, default: "" }, // free-text message from the visitor
    visitorTimeZone: { type: String, trim: true, default: "" },
    source: { type: String, default: "website" },
    submittedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// One line of the lead's timeline: a logged follow-up, a repeat submission of the same number, a status
// change or a reassignment (see FOLLOW_UP_TYPES). The list API only returns the newest entry; the lead
// detail returns the whole history.
const FollowUpSchema = new Schema({
  type: { type: String, enum: FOLLOW_UP_TYPES, default: "follow_up" },
  channel: { type: String, enum: FOLLOW_UP_CHANNELS, default: undefined },
  note: { type: String, trim: true, maxlength: MAX_FOLLOW_UP_NOTE, default: "" },
  fromStatus: { type: String, enum: LEAD_STATUSES, default: undefined },
  toStatus: { type: String, enum: LEAD_STATUSES, default: undefined },
  source: { type: String, enum: LEAD_SOURCES, default: undefined },
  by: { type: Schema.Types.ObjectId, ref: "User", default: null },
  byName: { type: String, trim: true, default: "" },
  at: { type: Date, default: Date.now },
});

const LeadSchema = new Schema(
  {
    clientNumber: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },

    // Canonical digits of clientNumber (see lib/lead-phone). One lead per key: the partial unique index
    // below is the safety net when two people add the same number at the same moment. Leads saved before
    // this field existed have none until they are touched or the backfill script is run.
    phoneKey: {
      type: String,
      trim: true,
    },

    clientName: {
      type: String,
      trim: true,
      default: '',
    },

    clientEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },

    leadSource: {
      type: String,
      enum: LEAD_SOURCES,
      default: 'other',
      index: true,
    },

    crmInChargeId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },

    leadAddedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },

    status: {
      type: String,
      enum: LEAD_STATUSES,
      default: 'new lead',
      index: true,
    },

    country: {
      type: String,
      trim: true,
      default: '',
    },

    // The lead's country as a two-letter code (BD, GB, ...): from the typed country when it names one, otherwise from
    // the phone number (see lib/lead-country). The Country filter and its counts use this. Not set = not worked out
    // yet (older leads get it on the next list load); null = unknown.
    countryCode: { type: String, index: true },

    address: {
      type: String,
      trim: true,
      default: '',
    },

    feesNegotiation: {
      type: String,
      trim: true,
      default: '',
    },

    note: {
      type: String,
      trim: true,
      default: '',
    },

    trialClassDate: {
      type: Date,
      default: null,
    },

    // Latest follow-up information
    lastFollowUpAt: {
      type: Date,
      default: null,
      index: true,
    },

    lastFollowUpBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    lastUpdateBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    lastUpdatedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },

    // Useful for quickly showing number of interactions
    followUpCount: {
      type: Number,
      default: 0,
    },

    // Full timeline, oldest first. Capped by the code that writes it (MAX_FOLLOW_UP_ENTRIES).
    followUps: {
      type: [FollowUpSchema],
      default: [],
    },

    // How many times the same number was submitted again after the lead already existed.
    reapplyCount: {
      type: Number,
      default: 0,
    },

    lastReappliedAt: {
      type: Date,
      default: null,
    },

    trialBooking: {
      type: TrialBookingSchema,
      default: undefined,
    },

    // Captured browser/network signals for high Meta CAPI Event Match Quality (EMQ) across Lead -> Purchase
    metaTracking: {
      fbp: { type: String, trim: true, default: "" },
      fbc: { type: String, trim: true, default: "" },
      ip: { type: String, trim: true, default: "" },
      userAgent: { type: String, trim: true, default: "" },
      eventSourceUrl: { type: String, trim: true, default: "" },
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// CRM dashboard
LeadSchema.index({
  crmInChargeId: 1,
  status: 1,
});

// Recent leads for an agent
LeadSchema.index({
  crmInChargeId: 1,
  lastUpdatedAt: -1,
});

// Status dashboard
LeadSchema.index({
  status: 1,
  lastUpdatedAt: -1,
});

// Source + status reporting
LeadSchema.index({
  leadSource: 1,
  status: 1,
});

// One lead per phone number. Partial, so leads without a key yet (older data) are left out of the index.
LeadSchema.index(
  { phoneKey: 1 },
  { unique: true, partialFilterExpression: { phoneKey: { $type: "string" } } }
);

// Filters on follow-up and re-apply counts
LeadSchema.index({ followUpCount: 1 });
LeadSchema.index({ reapplyCount: 1 });

// Dev hot reload re-runs this file but mongoose keeps the first compiled model, so schema
// edits (new enum values, new fields) would be ignored until a restart. Drop it in dev.
if (process.env.NODE_ENV !== 'production' && mongoose.models.Lead) {
  mongoose.deleteModel('Lead');
}

export const LeadModel =
  mongoose.models.Lead ?? mongoose.model('Lead', LeadSchema);

export default LeadModel;