// "unknown" is only set by spreadsheet import; users can't choose it.
export type ConnectionStatus = "not_connected" | "connected" | "pending" | "unknown";

/** Info the app asks the user to fill in (see ConnectionResponse.missing_fields). */
export type MissingField = "status" | "connected_on" | "notes_summary" | "linkedin_url" | "company";

export type InteractionType =
  | "outreach"
  | "call"
  | "meeting"
  | "message"
  | "linkedin"
  | "email"
  | "other"
  // Written by the API when status changes outside a logged interaction.
  // Never sent by the client.
  | "status_change";

export type LoggableInteractionType = Exclude<InteractionType, "status_change">;

export type InteractionDirection = "outbound" | "inbound";

export interface User {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  /** When the first-run tour was finished or skipped; null = show it. */
  onboarding_completed_at: string | null;
  /** Stripe's subscription status; null = no subscription started yet. */
  subscription_status: string | null;
  trial_ends_at: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  is_founding_member: boolean;
  /** False for Google-only accounts, which have no password to change. */
  has_password: boolean;
}

/** GET /billing/config: public, so the front page can show the right price. */
export interface BillingConfig {
  enabled: boolean;
  /** Whether new subscribers still get the founding price. */
  founding_available: boolean;
  trial_days: number;
}

export type OnboardingOutcome = "completed" | "skipped";

export interface Connection {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone_number: string | null;
  linkedin_url: string | null;
  job_title: string | null;
  company: string | null;
  status: ConnectionStatus;
  source: string | null;
  last_contacted_at: string | null;
  next_followup_at: string | null;
  notes_summary: string | null;
  /** YYYY-MM-DD */
  connected_on: string | null;
  linkedin_not_applicable: boolean;
  company_not_applicable: boolean;
  missing_fields: MissingField[];
  created_at: string;
  updated_at: string;
}

export interface ConnectionCreate {
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone_number?: string | null;
  linkedin_url?: string | null;
  job_title?: string | null;
  company?: string | null;
  status?: ConnectionStatus;
  source?: string | null;
  notes_summary?: string | null;
  connected_on?: string | null;
  linkedin_not_applicable?: boolean;
  company_not_applicable?: boolean;
  /**
   * null = no reminder; left out, the server picks the default. Only allowed
   * when the (resulting) status is "connected" (else 422). A past date is
   * stored as now ("due now").
   */
  next_followup_at?: string | null;
  /**
   * Log an interaction as the person becomes connected. Only allowed when the
   * (resulting) status is "connected" (else 422). Sets connected_on to its
   * date and counts the default follow-up from it.
   */
  first_interaction?: FirstInteraction | null;
}

export type ConnectionUpdate = ConnectionCreate;

export interface FirstInteraction {
  interaction_type: LoggableInteractionType;
  outreach_method?: string | null;
  message?: string | null;
  /** ISO datetime; any past date, not in the future. Defaults to now. */
  interaction_date?: string | null;
}

export interface Interaction {
  id: string;
  connection_id: string;
  interaction_type: InteractionType;
  direction: InteractionDirection | null;
  outreach_method: string | null;
  message: string | null;
  interaction_date: string;
  followup_reminder_date: string | null;
  status_from: ConnectionStatus | null;
  status_to: ConnectionStatus | null;
  created_at: string;
}

export interface InteractionCreate {
  interaction_type: LoggableInteractionType;
  direction?: InteractionDirection | null;
  outreach_method?: string | null;
  message?: string | null;
  interaction_date?: string | null;
  followup_reminder_date?: string | null;
  set_connection_followup?: boolean;
  clear_followup?: boolean;
}

/**
 * PATCH /connections/{id}/interactions/{iid}. Fields left out are unchanged;
 * interaction_type and interaction_date can't be null. Never changes a follow-up.
 */
export interface InteractionUpdate {
  interaction_type?: LoggableInteractionType;
  outreach_method?: string | null;
  message?: string | null;
  interaction_date?: string;
}

export interface ReminderItem {
  connection_id: string;
  first_name: string | null;
  last_name: string | null;
  linkedin_url: string | null;
  next_followup_at: string;
  notes_summary: string | null;
}

export interface NotificationSettings {
  email: string;
  email_notifications_enabled: boolean;
  /** True once the user clicked the link in the confirmation email. */
  email_notifications_confirmed: boolean;
}

export interface SubscribeResponse extends NotificationSettings {
  confirmation_sent: boolean;
}

export interface LinkedInEnrichResponse {
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone_number: string | null;
  linkedin_url: string;
  job_title: string | null;
  company: string | null;
  source: string;
  enriched: boolean;
  message: string | null;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
}

export interface GoogleTokenResponse extends TokenResponse {
  /** True when this sign-in created the account. */
  created: boolean;
}

export interface AuthConfig {
  /** Null when Google sign-in is off on the server. */
  google_client_id: string | null;
}

export type ImportField =
  | "name"
  | "first_name"
  | "last_name"
  | "email"
  | "phone_number"
  | "linkedin_url"
  | "company"
  | "job_title"
  | "status"
  | "connected_at"
  | "notes"
  | "extra"
  | "ignore";

export interface ImportIssue {
  level: "warning" | "error";
  message: string;
  field: string | null;
}

export interface ImportRow {
  row_number: number;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone_number: string | null;
  linkedin_url: string | null;
  company: string | null;
  job_title: string | null;
  status: ConnectionStatus;
  source: string | null;
  notes_summary: string | null;
  /** YYYY-MM-DD; null means "use the import's default date". */
  connected_at: string | null;
  /** Overrides the batch interaction type for this row (connected rows only). */
  interaction_type?: LoggableInteractionType | null;
}

export type ImportFollowupMonths = 1 | 3 | 6 | 12;

export interface ImportCommitOptions {
  /** How the connected rows were connected with. Default "linkedin". */
  interaction_type?: LoggableInteractionType;
  /** Follow-up N months after each connected date; null = no reminder. Default 6. */
  followup_months?: ImportFollowupMonths | null;
}

export interface ImportPreviewRow extends ImportRow {
  issues: ImportIssue[];
  duplicate_of: string | null;
}

export interface ImportGrid {
  headers: string[];
  cells: string[][];
  row_numbers: number[];
}

export interface ImportPreview extends ImportGrid {
  mapping: ImportField[];
  rows: ImportPreviewRow[];
}

export interface ImportRowResult {
  row_number: number;
  outcome: "created" | "duplicate" | "failed";
  message: string | null;
  connection_id: string | null;
}

export interface ImportResult {
  created: number;
  duplicates: number;
  failed: number;
  results: ImportRowResult[];
}
