import type {
  AuthConfig,
  BillingConfig,
  Connection,
  ConnectionCreate,
  ConnectionUpdate,
  ImportCommitOptions,
  ImportField,
  ImportGrid,
  ImportPreview,
  ImportResult,
  ImportRow,
  OnboardingOutcome,
  Interaction,
  InteractionCreate,
  InteractionUpdate,
  LinkedInEnrichResponse,
  NotificationSettings,
  ReminderItem,
  SubscribeResponse,
  GoogleTokenResponse,
  TokenResponse,
  User,
} from "../types";

const API_BASE = import.meta.env.VITE_API_URL ?? "/api";

class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** 402 from the API: the subscription has ended, so the account is read-only. */
class SubscriptionRequiredError extends ApiError {
  constructor() {
    super(402, "Your subscription has ended. Resubscribe to keep editing.");
  }
}

/**
 * The session is an HttpOnly cookie the API sets at sign-in, so page scripts
 * (and any XSS) can't read it. Older builds kept the token in localStorage;
 * this removes that leftover copy.
 */
export function forgetLegacyToken(): void {
  localStorage.removeItem("linktrace_token");
}

/** Sent with every call: the session cookie, plus the header the API wants on cookie-authenticated writes (CSRF). */
const SESSION: Pick<RequestInit, "credentials"> = { credentials: "include" };
const CSRF_HEADER = { "X-Requested-With": "fetch" };

/** The server works out calendar days ("today", "the same day") in the user's time zone. */
function timeZoneHeader(): Record<string, string> {
  return { "X-Time-Zone": Intl.DateTimeFormat().resolvedOptions().timeZone };
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    // File uploads need the browser to set the multipart boundary itself.
    ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
    ...timeZoneHeader(),
    ...CSRF_HEADER,
    ...(options.headers as Record<string, string>),
  };

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    ...SESSION,
    headers,
  });

  if (response.status === 402) {
    throw new SubscriptionRequiredError();
  }

  if (!response.ok) {
    let message = response.statusText;
    try {
      const body = (await response.json()) as { detail?: string | { msg: string }[] };
      if (typeof body.detail === "string") {
        message = body.detail;
      } else if (Array.isArray(body.detail)) {
        message = body.detail.map((d) => d.msg).join(", ");
      }
    } catch {
      // use statusText
    }
    throw new ApiError(response.status, message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export const api = {
  register: (data: {
    email: string;
    password: string;
    first_name?: string;
    last_name?: string;
  }) =>
    request<User>("/auth/register", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  login: (email: string, password: string) =>
    request<TokenResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  loginWithGoogle: (credential: string) =>
    request<GoogleTokenResponse>("/auth/google", {
      method: "POST",
      body: JSON.stringify({ credential }),
    }),

  authConfig: () => request<AuthConfig>("/auth/config", {}),

  // Revokes this user's tokens on the server; clearing localStorage alone
  // would leave a copied token valid until it expires.
  logout: () => request<void>("/auth/logout", { method: "POST" }),

  me: () => request<User>("/auth/me"),

  forgotPassword: (email: string) =>
    request<{ detail: string }>("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),

  resetPassword: (token: string, new_password: string) =>
    request<void>("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, new_password }),
    }),

  // Signs out every other session; the API sets a fresh cookie for this one.
  changePassword: (current_password: string, new_password: string) =>
    request<TokenResponse>("/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password }),
    }),

  billingConfig: () => request<BillingConfig>("/billing/config", {}),

  startCheckout: (coupon?: string) =>
    request<{ url: string }>("/billing/checkout", {
      method: "POST",
      ...(coupon ? { body: JSON.stringify({ coupon }) } : {}),
    }),

  openPortal: () => request<{ url: string }>("/billing/portal", { method: "POST" }),

  completeOnboarding: (outcome: OnboardingOutcome, step: number) =>
    request<User>("/auth/me/onboarding", {
      method: "POST",
      body: JSON.stringify({ outcome, step }),
    }),

  listConnections: () => request<Connection[]>("/connections"),

  getConnection: (id: string) => request<Connection>(`/connections/${id}`),

  createConnection: (data: ConnectionCreate) =>
    request<Connection>("/connections", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateConnection: (id: string, data: ConnectionUpdate) =>
    request<Connection>(`/connections/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  deleteConnection: (id: string) =>
    request<void>(`/connections/${id}`, { method: "DELETE" }),

  enrichLinkedIn: (linkedin_url: string) =>
    request<LinkedInEnrichResponse>("/connections/enrich", {
      method: "POST",
      body: JSON.stringify({ linkedin_url }),
    }),

  previewImport: (file: File) => {
    const body = new FormData();
    body.append("file", file);
    return request<ImportPreview>("/connections/import/preview", { method: "POST", body });
  },

  remapImport: (grid: ImportGrid, mapping: ImportField[]) =>
    request<ImportPreview>("/connections/import/remap", {
      method: "POST",
      body: JSON.stringify({ ...grid, mapping }),
    }),

  commitImport: (rows: ImportRow[], default_date: string, options: ImportCommitOptions = {}) =>
    request<ImportResult>("/connections/import", {
      method: "POST",
      body: JSON.stringify({ rows, default_date, ...options }),
    }),

  listInteractions: (connectionId: string) =>
    request<Interaction[]>(`/connections/${connectionId}/interactions`),

  createInteraction: (connectionId: string, data: InteractionCreate) =>
    request<Interaction>(`/connections/${connectionId}/interactions`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateInteraction: (connectionId: string, interactionId: string, data: InteractionUpdate) =>
    request<Interaction>(`/connections/${connectionId}/interactions/${interactionId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  deleteInteraction: (connectionId: string, interactionId: string) =>
    request<void>(`/connections/${connectionId}/interactions/${interactionId}`, { method: "DELETE" }),

  upcomingReminders: () => request<ReminderItem[]>("/reminders/upcoming"),

  notificationSettings: () => request<NotificationSettings>("/notifications/settings"),

  subscribeEmailReminders: () =>
    request<SubscribeResponse>("/notifications/email/subscribe", { method: "POST" }),

  unsubscribeEmailReminders: () =>
    request<NotificationSettings>("/notifications/email/unsubscribe", { method: "POST" }),

  // The two below come from links in emails, so they carry a signed token
  // instead of the login session.
  confirmEmailReminders: (token: string) =>
    request<NotificationSettings>("/notifications/email/confirm", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),

  unsubscribeEmailRemindersByLink: (token: string) =>
    request<void>("/notifications/email/unsubscribe-link", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
};

/** Save everything the user added as a CSV file (works after a subscription ends). */
export async function downloadExport(): Promise<void> {
  const response = await fetch(`${API_BASE}/connections/export.csv`, {
    ...SESSION,
    headers: { ...timeZoneHeader(), ...CSRF_HEADER },
  });
  if (!response.ok) {
    throw new ApiError(response.status, "Couldn't download your data. Please try again.");
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = "linktrace-people.csv";
  link.click();
  URL.revokeObjectURL(url);
}

export { ApiError, SubscriptionRequiredError };
