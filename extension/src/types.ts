// The same shapes as in backend/app/playbook.py.

export type Doses = Record<string, string | null>; // dose -> "2026-12-30", null if no date

export type Card = {
  phone: string;
  has_aadhaar: boolean;
  child_name: string;
  birth_date: string | null;
  gender: string;
  mother_name: string;
  village: string;
  asha: string;
  doses: Doses;
};

export type QueueItem = { id: string; note: string; card: Card; aadhaar: string };

export type Answers = {
  phone_ok?: boolean;
  child_key?: string | null;
  different_name_ok?: boolean;
  not_listed?: boolean;
  child_is_new?: boolean;
  guardian_key?: string;
  parent_is_new?: boolean;
  parent_birth_year?: string;
  parent_birth_date?: string;
  mother?: Row | null; // the mother that the Aadhaar search found
  guardian_is_mother?: boolean;
  pvtg?: string;
  counselled?: string;
  outside_village?: boolean;
  leave_out?: string[];
};

export type Row = {
  name: string;
  mobile?: string;
  type?: string;
  id_last4?: string;
  age_years?: number;
  status?: string;
};

export type Screen = {
  page: string;
  site: "practice" | "live";
  session_date: string | null;
  loading: boolean;
  error: string;
  tries: number;
  slots_left: number;
  session_rows: Row[];
  searched_for: string;
  results: Row[];
  form: Record<string, string>;
  members: Row[];
  person_name: string;
  person_birth_date: string | null;
  tab: "current" | "previous";
  asks_village: boolean;
  saved: Doses;
  greyed_out: string[];
  dose_states: Record<string, string>;
  ticked: Doses;
  review: Doses;
};

export type Step = {
  kind: "act" | "ask" | "wait" | "stop" | "done";
  message: string;
  action: string | null;
  values: Record<string, string | null>;
  question: string;
  options: string[];
  progress: string;
};
