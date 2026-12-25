// Every call from the website to the backend goes through this file.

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

export const getHome = (role: User["role"]) =>
  request<{ message: string }>(`/api/${role}/home`);
