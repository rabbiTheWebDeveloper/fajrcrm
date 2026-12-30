import { dbConnect } from "@/service/mongo";
import { ApplicationModel } from "@/model/application-model";
import { escapeRegex } from "@/lib/utils";
import { isoDate, text } from "@/queries/employee-queries";
import type { ApplicationActor } from "@/lib/application-access";
import {
  APPLICATION_MAX_PAGE_SIZE,
  APPLICATION_SEARCH_MAX,
  APPLICATION_STATUSES,
  APPLICATION_STATUS_FILTERS,
  formatReference,
  referencePrefix,
  type ApplicationInput,
  type ApplicationOverview,
  type ApplicationRow,
  type ApplicationStatus,
  type ApplicationStatusFilter,
  type ManagedApplicationsData,
  type MyApplicationsData,
  type ReviewInput,
} from "@/lib/application-config";

export interface ApplicationQuery {
  page: number;
  limit: number;
  status: ApplicationStatusFilter;
  search: string;
}

/** Reads the list parameters and keeps every one of them inside safe bounds. `fallback` is the page size when none is asked for. */
export function parseApplicationQuery(params: URLSearchParams, fallback: number): ApplicationQuery {
  const status = params.get("status");
  return {
    page: Math.min(100_000, Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1)),
    limit: Math.max(1, Math.min(APPLICATION_MAX_PAGE_SIZE, parseInt(params.get("limit") ?? String(fallback), 10) || fallback)),
    status: APPLICATION_STATUS_FILTERS.includes(status as ApplicationStatusFilter) ? (status as ApplicationStatusFilter) : "all",
    search: (params.get("search") ?? "").trim().slice(0, APPLICATION_SEARCH_MAX),
  };
}

/** What a list may include: one person's own applications, or (for the HR page) everyone's. */
type Scope = Record<string, unknown>;

const OWN = (actorId: string): Scope => ({ applicant: actorId });
const EVERYONE: Scope = {};

export function buildApplicationFilter(scope: Scope, query: Pick<ApplicationQuery, "status" | "search">): Record<string, unknown> {
  const filter: Record<string, unknown> = { ...scope };
  if (query.status !== "all") filter.status = query.status;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = ["subject", "referenceNumber", "applicantName", "employeeId"].map((field) => ({ [field]: pattern }));
  }
  return filter;
}

const ROW_FIELDS =
  "applicant sequence referenceNumber applicantName applicantRole employeeId designation department subject body mobile status feedback reviewedByName reviewedAt createdAt";

function toRow(doc: Record<string, unknown>): ApplicationRow {
  const status = APPLICATION_STATUSES.find((candidate) => candidate === doc.status) ?? "pending";
  return {
    _id: String(doc._id),
    referenceNumber: text(doc.referenceNumber),
    sequence: typeof doc.sequence === "number" ? doc.sequence : 0,
    subject: text(doc.subject),
    body: text(doc.body),
    mobile: text(doc.mobile),
    status,
    feedback: text(doc.feedback),
    reviewedByName: text(doc.reviewedByName),
    reviewedAt: isoDate(doc.reviewedAt),
    createdAt: isoDate(doc.createdAt) ?? "",
    applicant: {
      _id: String(doc.applicant),
      fullName: text(doc.applicantName),
      employeeId: text(doc.employeeId),
      role: text(doc.applicantRole),
      designation: text(doc.designation),
      department: text(doc.department),
    },
  };
}

async function loadOverview(scope: Scope): Promise<ApplicationOverview> {
  const count = (status?: ApplicationStatus) => ApplicationModel.countDocuments(status ? { ...scope, status } : scope);
  const [total, pending, approved, rejected] = await Promise.all([count(), count("pending"), count("approved"), count("rejected")]);
  return { total, pending, approved, rejected };
}

async function loadPage(scope: Scope, query: ApplicationQuery) {
  await dbConnect();

  const filter = buildApplicationFilter(scope, query);
  const [total, docs, overview] = await Promise.all([
    ApplicationModel.countDocuments(filter),
    ApplicationModel.find(filter)
      .select(ROW_FIELDS)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    loadOverview(scope),
  ]);

  return {
    items: docs.map((doc: Record<string, unknown>) => toRow(doc)),
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) },
    overview,
  };
}

/** The signed-in person's own applications. Nobody gets anyone else's from here, whatever their role. */
export async function listMyApplications(actor: ApplicationActor, query: ApplicationQuery): Promise<MyApplicationsData> {
  return { ...(await loadPage(OWN(actor.id), query)), viewer: { canApply: actor.canApply, profile: actor.profile } };
}

/** Everyone's applications, for the HR page. The route has already checked the Read right. */
export async function listAllApplications(manager: { id: string; canAnswer: boolean }, query: ApplicationQuery): Promise<ManagedApplicationsData> {
  return { ...(await loadPage(EVERYONE, query)), viewer: { canAnswer: manager.canAnswer, userId: manager.id.toLowerCase() } };
}

const isDuplicateKey = (error: unknown) => typeof error === "object" && error !== null && (error as { code?: number }).code === 11000;
const MAX_ATTEMPTS = 5;

/** Saves a new application with the applicant's next running number and a reference such as "EMP-007-003". */
export async function createApplication(actor: ApplicationActor, input: ApplicationInput): Promise<ApplicationRow> {
  await dbConnect();
  const prefix = referencePrefix(actor.profile.employeeId, actor.id);

  // The lowest number the next try may use: a collision moves past the number that failed
  let floor = 1;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const last = await ApplicationModel.findOne({ applicant: actor.id }).sort({ sequence: -1 }).select("sequence").lean();
    const sequence = Math.max(((last as { sequence?: number } | null)?.sequence ?? 0) + 1, floor);
    try {
      const created = await ApplicationModel.create({
        applicant: actor.id,
        sequence,
        referenceNumber: formatReference(prefix, sequence),
        applicantName: actor.profile.fullName,
        applicantRole: actor.profile.role,
        employeeId: actor.profile.employeeId,
        designation: actor.profile.designation,
        department: actor.profile.department,
        ...input,
      });
      return toRow(typeof created.toObject === "function" ? created.toObject() : created);
    } catch (error) {
      if (!isDuplicateKey(error) || attempt === MAX_ATTEMPTS - 1) throw error;
      // Two accounts can share an employee ID, so the next numbers may already be taken by the other one: jump past all of them
      const taken = (await ApplicationModel.findOne({ referenceNumber: new RegExp(`^${escapeRegex(prefix)}-\\d+$`) })
        .sort({ sequence: -1 })
        .select("sequence")
        .lean()) as { sequence?: number } | null;
      floor = Math.max(sequence + 1, (taken?.sequence ?? 0) + 1);
    }
  }
  throw new Error("Could not allocate a reference number");
}

export type ReviewOutcome =
  | { kind: "answered"; before: Pick<ApplicationRow, "referenceNumber" | "status" | "feedback">; after: ApplicationRow }
  | { kind: "not-found" }
  /** Nobody answers their own application, whatever rights they hold */
  | { kind: "own" };

/** What a reviewer changes: the decision and the feedback. */
export async function reviewApplication(id: string, reviewer: { id: string; fullName: string }, input: ReviewInput): Promise<ReviewOutcome> {
  await dbConnect();

  const previous = (await ApplicationModel.findOne({ _id: id }).select("applicant referenceNumber status feedback").lean()) as Record<string, unknown> | null;
  if (!previous) return { kind: "not-found" };
  if (String(previous.applicant).toLowerCase() === reviewer.id.toLowerCase()) return { kind: "own" };

  // The applicant condition repeats the check above, so it also holds if the two ever race
  const updated = await ApplicationModel.findOneAndUpdate(
    { _id: id, applicant: { $ne: reviewer.id } },
    { $set: { status: input.status, feedback: input.feedback, reviewedBy: reviewer.id, reviewedByName: reviewer.fullName, reviewedAt: new Date() } },
    { returnDocument: "after", runValidators: true }
  )
    .select(ROW_FIELDS)
    .lean();
  if (!updated) return { kind: "not-found" };

  return {
    kind: "answered",
    before: { referenceNumber: text(previous.referenceNumber), status: APPLICATION_STATUSES.find((s) => s === previous.status) ?? "pending", feedback: text(previous.feedback) },
    after: toRow(updated as Record<string, unknown>),
  };
}
