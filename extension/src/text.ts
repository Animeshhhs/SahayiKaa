// Small functions that only work with text, so they are easy to test.

const MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");

/** "30/12/2026" -> "2026-12-30". Anything else, such as "N/A", gives null. */
export function readDate(text: string): string | null {
  const parts = /(\d{2})\/(\d{2})\/(\d{4})/.exec(text);
  return parts ? `${parts[3]}-${parts[2]}-${parts[1]}` : null;
}

/** "Female | 1y 4m | 4-AUG-2025" -> "2025-08-04". */
export function readBirthDate(text: string): string | null {
  const parts = /(\d{1,2})-([A-Za-z]{3})-(\d{4})/.exec(text);
  const month = parts ? MONTHS.indexOf(parts[2].toUpperCase()) + 1 : 0;
  if (!parts || !month) return null;
  return `${parts[3]}-${String(month).padStart(2, "0")}-${parts[1].padStart(2, "0")}`;
}

/** "RI - Children And Pregnant Women | 0 - 49Y (30 Dec 2026) (...)" -> "2026-12-30". */
export function readSessionDate(heading: string): string | null {
  const parts = /\((\d{1,2}) ([A-Za-z]{3}) (\d{4})\)/.exec(heading);
  return parts && readBirthDate(`${parts[1]}-${parts[2]}-${parts[3]}`);
}

/** The heading of U-WIN's calendar, "DEC 2026" -> "2026-12". */
export function readMonth(text: string): string | null {
  const parts = /([A-Za-z]{3})[a-z]* (\d{4})/i.exec(text);
  return readBirthDate(`1-${parts?.[1]}-${parts?.[2]}`)?.slice(0, 7) ?? null;
}

export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Aadhaar numbers must never stay in the chat. Also finds "1000 0000 0101". */
export function hideAadhaar(text: string): { shown: string; aadhaar: string } {
  const found = /(?<!\d)\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/.exec(text);
  if (!found) return { shown: text, aadhaar: "" };
  return { shown: text.replace(found[0], "[ID hidden]"), aadhaar: found[0].replace(/\D/g, "") };
}

/** Whole words only, so a child called Saveeta is not mistaken for a Save button. Of the "I hereby
 * confirm" boxes, the assistant may tick only the one about the OTP. */
const ONLY_ANM =
  /\b(submit|verify|save|vaccinate|reject|undo|end session|reset|i hereby confirm(?! that the beneficiary did not receive the one time password))\b/i;

export const isOnlyForAnm = (label: string) => ONLY_ANM.test(label);
