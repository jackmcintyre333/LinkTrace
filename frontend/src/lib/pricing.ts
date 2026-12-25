import type { User } from "../types";

/** Prices, trial length and contact details shown in the UI. Stripe holds the real prices. */
export const CONTACT_EMAIL = "support.linktrace@gmail.com";
export const FOUNDING_PRICE = 4.99;
export const STANDARD_PRICE = 7.99;
export const TRIAL_DAYS = 14;
export const FOUNDING_LIMIT = 1000;

/** Statuses with full access; past_due keeps it while Stripe retries the card. */
export const LIVE_STATUSES: readonly string[] = ["trialing", "active", "past_due"];

export function isLive(user: User): boolean {
  return user.subscription_status !== null && LIVE_STATUSES.includes(user.subscription_status);
}
