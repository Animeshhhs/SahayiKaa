// Made-up patients. The numbers cannot belong to real people: Indian mobile numbers
// never start with 5, and Aadhaar numbers never start with 1.

import type { Given } from "./vaccines.ts";

export type Member = {
  refId: string;
  name: string;
  gender: "Male" | "Female" | "Others";
  birth: string;
  mobile: string;
  idType: string;
  idNumber: string;
  type: "Infant" | "Children" | "Pregnant Woman" | "Citizen";
  guardian?: string;
  father?: string;
  weight?: string;
  village?: string; // empty until someone chooses it while vaccinating
  given: Given;
};

export type Status = "Scheduled" | "Verified" | "Vaccinated" | "Rejected";

export const STATUSES: Status[] = ["Scheduled", "Verified", "Vaccinated", "Rejected"];

export const isChild = (member: Member) => member.type === "Infant" || member.type === "Children";

/** Everything that changes while using the site. */
export type Data = {
  members: Member[];
  session: Record<string, Status>; // refId -> status in today's session
  todayDoses: Record<string, string[]>; // refId -> doses given in today's session
};

export const TOTAL_SLOTS = 50;
export const FACILITY = "CHC Practice";
export const SITES = ["DEMO TOLA 1", "DEMO TOLA 2", "DEMO BAZAR", "DEMO SCHOOL"];
export const ASHAS = ["5550020001-Asha Demo One", "5550020002-Asha Demo Two"];

type Family = { mobile: string; idNumber: string; mother: string; motherBirth: string };

const mother = (refId: string, f: Family, type: Member["type"] = "Citizen"): Member => ({
  refId,
  name: f.mother,
  gender: "Female",
  birth: f.motherBirth,
  mobile: f.mobile,
  idType: "Aadhaar Card",
  idNumber: f.idNumber,
  type,
  given: {},
});

// A child is registered with a ration card that has the parent's ID number.
const child = (
  refId: string,
  f: Family,
  name: string,
  gender: Member["gender"],
  birth: string,
  given: Given,
  type: "Infant" | "Children" = "Infant",
): Member => ({
  refId,
  name,
  gender,
  birth,
  mobile: f.mobile,
  idType: "Ration Card with Photo",
  idNumber: f.idNumber,
  type,
  guardian: f.mother,
  village: "DEMO TOLA 1",
  given,
});

const birthDoses = (date: string): Given => ({ BCG: date, "OPV-0": date, "Hep B-0": date });

const sixWeekDoses = (date: string): Given => ({
  "OPV-1": date,
  "RVV-1": date,
  "fIPV-1": date,
  "PCV-1": date,
  "Penta-1": date,
});

const tenWeekDoses = (date: string): Given => ({ "OPV-2": date, "RVV-2": date, "Penta-2": date });

const sunita = {
  mobile: "5550010001",
  idNumber: "100000000101",
  mother: "Sunita Devi",
  motherBirth: "1998-04-11",
};
const rekha = {
  mobile: "5550010002",
  idNumber: "100000000102",
  mother: "Rekha Devi",
  motherBirth: "2000-01-23",
};
const meena = {
  mobile: "5550010003",
  idNumber: "100000000103",
  mother: "Meena Devi",
  motherBirth: "1996-09-02",
};
const geeta = {
  mobile: "5550010003",
  idNumber: "100000000104",
  mother: "Geeta Devi",
  motherBirth: "1999-06-17",
};
const kavita = {
  mobile: "5550010004",
  idNumber: "100000000105",
  mother: "Kavita Devi",
  motherBirth: "2002-03-30",
};
const nisha = {
  mobile: "5550010005",
  idNumber: "100000000106",
  mother: "Nisha Kumari",
  motherBirth: "2001-11-08",
};

export const startData = (): Data => ({
  members: [
    // Like the recording: the 9-month doses were given but never entered.
    mother("0000000001001", sunita),
    child(
      "0000000001002",
      sunita,
      "Puja Kumari",
      "Female",
      "2025-08-12",
      {
        "OPV-1": "2025-09-26",
        "OPV-2": "2025-10-31",
        "OPV-3": "2025-12-05",
        "RVV-1": "2025-09-26",
        "RVV-2": "2025-10-31",
        "fIPV-1": "2025-09-26",
        "fIPV-2": "2025-12-05",
        "PCV-1": "2025-09-26",
        "PCV-2": "2025-12-05",
        "Penta-1": "2025-09-26",
        "Penta-2": "2025-10-31",
        "Penta-3": "2025-12-05",
      },
      "Children",
    ),
    // Twins: same birthday and very similar names.
    mother("0000000001003", rekha),
    child("0000000001004", rekha, "Rohan Kumar", "Male", "2026-09-15", {
      ...birthDoses("2026-09-15"),
      ...sixWeekDoses("2026-10-30"),
    }),
    child("0000000001005", rekha, "Rohit Kumar", "Male", "2026-09-15", {
      ...birthDoses("2026-09-15"),
      ...sixWeekDoses("2026-10-30"),
      ...tenWeekDoses("2026-11-27"),
    }),
    // Two families share one phone, and both have a girl called Anjali.
    mother("0000000001006", meena),
    child(
      "0000000001007",
      meena,
      "Anjali Kumari",
      "Female",
      "2026-11-10",
      birthDoses("2026-11-10"),
    ),
    mother("0000000001008", geeta),
    child("0000000001009", geeta, "Anjali Kumari", "Female", "2026-10-02", {
      ...birthDoses("2026-10-02"),
      ...sixWeekDoses("2026-11-14"),
    }),
    // A baby without a name yet.
    mother("0000000001010", kavita),
    child("0000000001011", kavita, "Baby of Kavita Devi", "Male", "2026-12-24", {}),
    mother("0000000001012", nisha, "Pregnant Woman"),
  ],
  session: {},
  todayDoses: {},
});
