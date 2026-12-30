// Country filter for the Students page.
//
// Students have no country field: the list shows each student's flag from their phone number (WhatsApp number when
// there is no phone), and a number written without a country code ("01712...") counts as Bangladesh. This module uses
// exactly that rule, so the filter always agrees with the flags on screen and nothing has to be stored or back-filled.
//
// MongoDB cannot work out a phone number's country, so the distinct numbers are grouped once (an index-backed
// $group, cached briefly), each number is given its country here, and a filter becomes "phone/WhatsApp is one of
// these numbers". The option list therefore only ever holds countries that real students have.
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from "libphonenumber-js";
import { dbConnect } from "@/service/mongo";
import { StudentModel } from "@/model/student-model";
import { countryName, UNKNOWN_COUNTRY } from "@/lib/lead-country";

export { UNKNOWN_COUNTRY };

export type StudentCountryOption = { code: string; name: string; count: number };

type CountryIndex = {
  options: StudentCountryOption[];
  /** Raw stored numbers (phone, or WhatsApp when there is no phone) per country code; "" = no number at all */
  numbersByCode: Map<string, string[]>;
};

const CACHE_MS = 30_000;
let cache: { at: number; index: CountryIndex } | null = null;
let building: Promise<CountryIndex> | null = null;

let byDialCode: [string, string][] | null = null;

/**
 * The country of one stored number, the same way the Students list picks its flag
 * (getCountryFromPhoneNumber(phone, "BD") in components/ui/phone-input.tsx).
 */
export function studentNumberCountry(number: string): string {
  const value = number.trim();
  if (!value) return UNKNOWN_COUNTRY;
  const parsed = parsePhoneNumberFromString(value.startsWith("+") ? value : `+${value}`);
  if (parsed?.country) return parsed.country;
  if (value.startsWith("+")) {
    if (!byDialCode) {
      byDialCode = getCountries()
        .map((code) => [`+${getCountryCallingCode(code)}`, code] as [string, string])
        .sort((a, b) => b[0].length - a[0].length);
    }
    const hit = byDialCode.find(([dial]) => value.startsWith(dial));
    if (hit) return hit[1];
  }
  return "BD";
}

async function buildIndex(): Promise<CountryIndex> {
  await dbConnect();
  // One row per distinct number: the phone when it is a non-empty string, otherwise the WhatsApp number ("" = none)
  const rows: { _id: string; n: number }[] = await StudentModel.aggregate([
    {
      $group: {
        _id: {
          $cond: [
            { $and: [{ $eq: [{ $type: "$phone" }, "string"] }, { $ne: ["$phone", ""] }] },
            "$phone",
            { $cond: [{ $eq: [{ $type: "$whatsappNumber" }, "string"] }, "$whatsappNumber", ""] },
          ],
        },
        n: { $sum: 1 },
      },
    },
  ]);

  const numbersByCode = new Map<string, string[]>();
  const counts = new Map<string, number>();
  for (const row of rows) {
    const number = typeof row._id === "string" ? row._id : "";
    const code = studentNumberCountry(number);
    if (!numbersByCode.has(code)) numbersByCode.set(code, []);
    numbersByCode.get(code)!.push(number);
    counts.set(code, (counts.get(code) ?? 0) + row.n);
  }

  const options = [...counts.entries()]
    .map(([code, count]) => ({ code, name: code === UNKNOWN_COUNTRY ? "No Number" : countryName(code), count }))
    // Most students first; "No Number" always last
    .sort((a, b) =>
      a.code === UNKNOWN_COUNTRY ? 1 : b.code === UNKNOWN_COUNTRY ? -1 : b.count - a.count || a.name.localeCompare(b.name)
    );

  return { options, numbersByCode };
}

async function getIndex(): Promise<CountryIndex> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.index;
  // Requests arriving together share one build
  building ??= buildIndex()
    .then((index) => {
      cache = { at: Date.now(), index };
      return index;
    })
    .finally(() => {
      building = null;
    });
  return building;
}

/** Countries that students actually have, with how many students each (all students, no other filter) */
export async function getStudentCountryOptions(): Promise<StudentCountryOption[]> {
  return (await getIndex()).options;
}

/** A Mongo condition matching the students of one country code (or UNKNOWN_COUNTRY), for getAllStudents */
export async function studentCountryCondition(code: string): Promise<Record<string, unknown>> {
  const numbers = (await getIndex()).numbersByCode.get(code) ?? [];
  if (numbers.length === 0) return { _id: { $in: [] } };

  const phoneNumbers = numbers.filter((n) => n !== "");
  // A student with no phone is keyed by WhatsApp; "" there also means a missing or null WhatsApp number
  const whatsappNumbers: (string | null)[] = numbers.includes("") ? [...numbers, null] : numbers;

  return {
    $or: [
      ...(phoneNumbers.length > 0 ? [{ phone: { $in: phoneNumbers } }] : []),
      { phone: { $in: [null, ""] }, whatsappNumber: { $in: whatsappNumbers } },
    ],
  };
}
