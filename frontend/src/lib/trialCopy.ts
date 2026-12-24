import type { BillingConfig } from "../types";
import { FOUNDING_PRICE, STANDARD_PRICE } from "./pricing";

/** "then $5/mo founding price (normally $8)" while founding spots remain, else "then $8/mo". */
export function priceAfterTrial(config: BillingConfig | null): string {
  return config && config.founding_remaining > 0
    ? `then $${FOUNDING_PRICE}/mo founding price (normally $${STANDARD_PRICE})`
    : `then $${STANDARD_PRICE}/mo`;
}
