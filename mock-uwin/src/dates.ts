// Dates are kept as text like "2026-12-30". This avoids time zone mistakes, and
// comparing two of them with < or > gives the right answer.

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

const pad = (n: number) => String(n).padStart(2, "0");

export const toIso = (year: number, month: number, day: number) =>
  `${year}-${pad(month)}-${pad(day)}`;

export function todayIso(): string {
  const now = new Date();
  return toIso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** "2026-07-03" becomes "03/07/2026". */
export const showDate = (iso: string) => iso.split("-").reverse().join("/");

/** "2025-08-04" becomes "4-AUG-2025". */
export function showBirthDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return `${day}-${MONTHS[month - 1]}-${year}`;
}

/** "03/07/2026" becomes "2026-07-03". Returns null if it is not a real date. */
export function readDate(text: string): string | null {
  const parts = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!parts) return null;
  const [day, month, year] = parts.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const isReal = date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return isReal ? toIso(year, month, day) : null;
}

/** Age written the way U-WIN writes it, for example "1y 4m 26d". */
export function showAge(birth: string, today: string): string {
  const [by, bm, bd] = birth.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  let months = (ty - by) * 12 + (tm - bm);
  let days = td - bd;
  if (days < 0) {
    months -= 1;
    days += new Date(Date.UTC(ty, tm - 1, 0)).getUTCDate(); // days in last month
  }
  return `${Math.floor(months / 12)}y ${months % 12}m ${days}d`;
}
