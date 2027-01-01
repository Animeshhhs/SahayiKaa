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

export type QueueItem = {
  id: string;
  note: string;
  card: Card;
  aadhaar: string;
  before?: string[]; // the doses U-WIN had when this card was first opened
  on_server?: boolean; // added on the website
};

export type Answers = {
  phone_ok?: boolean;
  child_key?: string | null;
  otp_ticked?: boolean;
  only_card?: boolean;
  wrong_child?: boolean;
  different_name_ok?: boolean;
  not_listed?: boolean;
  not_in_aadhaar?: boolean;
  child_is_new?: boolean;
  guardian_key?: string;
  parent_is_new?: boolean;
  parent_birth_year?: string;
  parent_birth_date?: string;
  mother?: Row | null; // the mother that the Aadhaar search found
  guardian_is_mother?: boolean;
  pvtg?: string;
  outside_village?: boolean;
  leave_out?: string[];
  keep_saved?: string[];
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
  closed: string[];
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
  child_key?: string; // the child found by name
  options: string[];
  progress: string;
};
