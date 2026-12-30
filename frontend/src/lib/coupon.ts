const KEY = "lt-pending-coupon";
/** Fired on window after stashing: the start-trial page is often already showing by then. */
export const COUPON_STASHED = "lt-coupon-stashed";

export interface StashedCoupon {
  code: string;
  error: string;
}

/**
 * Sign-up creates the account before checkout, so a coupon Stripe turns down
 * lands the user on the start-trial page. Hand it the code and the reason.
 */
export function stashCoupon(code: string, error: string) {
  sessionStorage.setItem(KEY, JSON.stringify({ code, error }));
  window.dispatchEvent(new Event(COUPON_STASHED));
}

export function readStashedCoupon(): StashedCoupon | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as StashedCoupon | null;
    return value && typeof value.code === "string" && typeof value.error === "string" ? value : null;
  } catch {
    return null;
  }
}

export function clearStashedCoupon() {
  sessionStorage.removeItem(KEY);
}
