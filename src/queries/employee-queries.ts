import { dbConnect } from "@/service/mongo";
import { UserModel } from "@/model/user-model";
import { escapeRegex } from "@/lib/utils";
import {
  EMPLOYEE_MAX_PAGE_SIZE,
  EMPLOYEE_PAGE_SIZE,
  EMPLOYEE_ROLE_MAX,
  EMPLOYEE_SEARCH_MAX,
  EMPLOYEE_SORTS,
  EMPLOYEE_STATUS_FILTERS,
  type EmployeeListData,
  type EmployeeOverview,
  type EmployeeRow,
  type EmployeeSort,
  type EmployeeStatusFilter,
} from "@/lib/hr-config";

export interface EmployeeQuery {
  page: number;
  limit: number;
  search: string;
  /** "" means every role */
  role: string;
  status: EmployeeStatusFilter;
  sort: EmployeeSort;
}

// Never the password, reset token, permissions or the live location of the last check-in
const EMPLOYEE_FIELDS =
  "fullName email phone emergencyContactNumber designation employeeId bloodGroup department role avatar isActive lastLogin createdAt";

// Names sort A to Z whatever their capitals
export const NAME_COLLATION = { locale: "en", strength: 2 } as const;

const pick = <T extends string>(value: string | null, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

/** A typed parameter, trimmed and cut to `max`. A null byte can never be part of a pattern (MongoDB refuses the query), so it is dropped. */
export const typedText = (value: string | null, max: number) => (value ?? "").replace(/\0/g, "").trim().slice(0, max);

/** Reads the list parameters and keeps every one of them inside safe bounds. */
export function parseEmployeeQuery(params: URLSearchParams): EmployeeQuery {
  const page = Math.min(100_000, Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1));
  const limit = Math.max(1, Math.min(EMPLOYEE_MAX_PAGE_SIZE, parseInt(params.get("limit") ?? String(EMPLOYEE_PAGE_SIZE), 10) || EMPLOYEE_PAGE_SIZE));
  const role = typedText(params.get("role"), EMPLOYEE_ROLE_MAX);
  return {
    page,
    limit,
    search: typedText(params.get("search"), EMPLOYEE_SEARCH_MAX),
    role: role === "all" ? "" : role,
    status: pick(params.get("status"), EMPLOYEE_STATUS_FILTERS, "all"),
    sort: pick(params.get("sort"), EMPLOYEE_SORTS, "name"),
  };
}

/** Who a typed search and a chosen role point at; shared with the attendance list. */
export function buildEmployeeSearchFilter(search: string, role: string): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  // Roles are free text and "Moderator" is not "moderator", so the match is exact and case-sensitive
  if (role) filter.role = { $regex: `^${escapeRegex(role)}$` };
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = ["fullName", "email", "phone", "employeeId", "designation", "role"].map((field) => ({ [field]: pattern }));
  }
  return filter;
}

export function buildEmployeeFilter(query: EmployeeQuery): Record<string, unknown> {
  const filter = buildEmployeeSearchFilter(query.search, query.role);
  if (query.status === "active") filter.isActive = { $ne: false };
  if (query.status === "inactive") filter.isActive = false;
  return filter;
}

export const text = (value: unknown) => (typeof value === "string" ? value : "");

export const isoDate = (value: unknown) => {
  const date = value ? new Date(value as string | number | Date) : null;
  return date && !isNaN(date.getTime()) ? date.toISOString() : null;
};

function toRow(doc: Record<string, unknown>): EmployeeRow {
  return {
    _id: String(doc._id),
    fullName: text(doc.fullName),
    email: text(doc.email),
    phone: text(doc.phone),
    emergencyContactNumber: text(doc.emergencyContactNumber),
    designation: text(doc.designation),
    employeeId: text(doc.employeeId),
    bloodGroup: text(doc.bloodGroup),
    department: text(doc.department),
    role: text(doc.role),
    avatar: text(doc.avatar),
    isActive: doc.isActive !== false,
    lastLogin: isoDate(doc.lastLogin),
    createdAt: isoDate(doc.createdAt),
  };
}

/** Totals and the roles in use, over everyone, so the filter choices do not shrink as filters are applied. */
export async function loadOverview(): Promise<EmployeeOverview> {
  const [facet] = await UserModel.aggregate([
    {
      $facet: {
        totals: [{ $group: { _id: null, total: { $sum: 1 }, inactive: { $sum: { $cond: [{ $eq: ["$isActive", false] }, 1, 0] } } } }],
        roles: [{ $group: { _id: "$role", count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }],
      },
    },
  ]);
  const totals = facet?.totals?.[0] ?? { total: 0, inactive: 0 };
  return {
    total: totals.total,
    inactive: totals.inactive,
    active: totals.total - totals.inactive,
    roles: (facet?.roles ?? []).map((entry: { _id: unknown; count: number }) => ({ role: text(entry._id), count: entry.count })),
  };
}

export async function listEmployees(query: EmployeeQuery): Promise<EmployeeListData> {
  await dbConnect();

  const filter = buildEmployeeFilter(query);
  const sort: Record<string, 1 | -1> = query.sort === "newest" ? { createdAt: -1, _id: -1 } : { fullName: 1, _id: 1 };

  const [total, docs, overview] = await Promise.all([
    UserModel.countDocuments(filter),
    UserModel.find(filter)
      .select(EMPLOYEE_FIELDS)
      .sort(sort)
      .collation(NAME_COLLATION)
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    loadOverview(),
  ]);

  return {
    items: docs.map(toRow),
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) },
    overview,
  };
}
