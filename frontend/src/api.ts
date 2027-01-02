// Every call from the website to the backend goes through this file.

import type { Draft } from "../../extension/src/draft.ts";
import type { Card } from "../../extension/src/types.ts";

export type User = {
  full_name: string;
  role: "anm" | "asha";
  area: string;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try {
    // The browser adds the login cookie by itself.
    response = await fetch(path, options);
  } catch {
    throw new ApiError(0, "Cannot reach the server. Check your internet and try again.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const message =
      typeof body?.detail === "string" ? body.detail : "Something went wrong. Please try again.";
    throw new ApiError(response.status, message);
  }
  // 204 means "done, nothing to send back".
  return response.status === 204 ? (undefined as T) : response.json();
}

export const getMe = () => request<User>("/api/me");

export const login = (username: string, password: string) =>
  request<User>("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });

export const logout = () => request<void>("/api/logout", { method: "POST" });

export const getHome = (role: User["role"]) => request<{ message: string }>(`/api/${role}/home`);

// --- Bulk upload (only for the ANM) ---

export type Upload = {
  id: string;
  status: "waiting" | "reading" | "check" | "failed";
  error: string;
  child_name: string;
};
export type UploadDetails = {
  photos: string[]; // base64 JPEG
  result: { reading: Draft & { unsure: string[] }; pretend: boolean; backup: boolean } | null;
};
export type CheckedCard = { card: Card; aadhaar: string };
export type SavedCard = { id: string; child_name: string; done: boolean };

const post = <T>(path: string, body: unknown) =>
  request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const remove = (path: string) => request<void>(path, { method: "DELETE" });

export const getUploads = () => request<Upload[]>("/api/anm/uploads");
export const getUpload = (id: string) => request<UploadDetails>(`/api/anm/uploads/${id}`);
export const addUpload = (photos: string[]) => post<Upload>("/api/anm/uploads", { photos });
export const retryUpload = (id: string, backup = false) =>
  post<void>(`/api/anm/uploads/${id}/retry`, { backup });
export const approveUpload = (id: string, checked: CheckedCard) =>
  post<void>(`/api/anm/uploads/${id}/approve`, checked);
export const removeUpload = (id: string) => remove(`/api/anm/uploads/${id}`);
export const getSavedCards = () => request<SavedCard[]>("/api/anm/saved-cards");
export const removeSavedCard = (id: string) => remove(`/api/anm/saved-cards/${id}`);

// --- The ASHA's page ---

type DueStatus = "overdue" | "due" | "soon" | "ask_anm";
export type FamilyChild = {
  id: number;
  name: string;
  mother_name: string;
  phone: string;
  birth_date: string;
  due: { dose: string; due: string; status: DueStatus }[];
  status: DueStatus | "nothing_due";
  last_sms: string | null;
  last_visit: string | null;
  last_visit_result: string;
};
export type ChatMessage = { who: "user" | "assistant"; text: string };
export type AshaAnswer = {
  reply: string;
  options: string[];
  child_id: number | null;
  sms: string;
  visit: string;
};

export const getChildren = () => request<FamilyChild[]>("/api/asha/children");
export const getVisitResults = () => request<Record<string, string>>("/api/asha/visit-results");
export const getSms = (id: number) => request<{ text: string }>(`/api/asha/children/${id}/sms`);
export const sendSms = (id: number, text: string) =>
  post<void>(`/api/asha/children/${id}/sms`, { text });
export const markVisit = (id: number, result: string) =>
  post<void>(`/api/asha/children/${id}/visit`, { result });
export const askAsha = (text: string, history: ChatMessage[]) =>
  post<AshaAnswer>("/api/asha/chat", { text, history });

// --- Google Sheets (only for the ANM) ---

export type SheetPage = {
  set_up: boolean;
  connect_url: string;
  sheet_url: string; // empty when she is not connected
  rows: {
    id: string;
    name: string;
    birth_date: string | null;
    vaccines: string;
    next_due: string | null;
    added_at: string | null;
  }[];
};
export const getSheetPage = () => request<SheetPage>("/api/anm/sheets");
export const connectGoogle = (code: string, state: string) =>
  post<void>("/api/anm/sheets/connect", { code, state });
export const disconnectGoogle = () => remove("/api/anm/sheets/connect");
export const addToSheet = (id: string) => post<void>(`/api/anm/sheets/rows/${id}`, {});

// --- The AI log (only for the ANM) ---

export type AiGroup = {
  task: string;
  model: string;
  calls: number;
  errors: number;
  seconds: number; // the average
  tokens: number;
  cost: number | null; // in dollars
};
export type AiLog = {
  groups: AiGroup[];
  recent: {
    id: number;
    at: string;
    task: string;
    model: string;
    result: string;
    seconds: number;
    tokens_in: number;
    tokens_out: number;
    cost: number | null;
  }[];
};
export const getAiLog = (days: number) => request<AiLog>(`/api/anm/ai-log?days=${days}`);
