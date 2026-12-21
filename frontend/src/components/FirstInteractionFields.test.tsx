import { describe, expect, it } from "vitest";
import { DEFAULT_FOLLOWUP } from "../lib/followup";
import { freezeTime, nineAmIn } from "../test/fixtures";
import { firstInteractionChanges, initialFirstInteraction } from "./FirstInteractionFields";

describe("firstInteractionChanges", () => {
  freezeTime();

  it("sends only the follow-up, from today, with no interaction", () => {
    expect(firstInteractionChanges(initialFirstInteraction(DEFAULT_FOLLOWUP))).toEqual({
      next_followup_at: nineAmIn(180),
    });
  });

  it("sends the interaction and counts the follow-up from its date", () => {
    const value = initialFirstInteraction({ choice: "30", customDate: "" });
    value.mode = "log";
    value.draft = { interaction_type: "call", outreach_method: " Phone ", message: "", day: "2027-01-05" };
    expect(firstInteractionChanges(value)).toEqual({
      next_followup_at: nineAmIn(20),
      first_interaction: {
        interaction_type: "call",
        outreach_method: "Phone",
        message: null,
        interaction_date: new Date(2027, 0, 5, 12).toISOString(),
      },
    });
  });

  it("asks for what's missing", () => {
    const value = initialFirstInteraction({ choice: "custom", customDate: "" });
    expect(firstInteractionChanges(value)).toBe("Pick a follow-up date.");
    value.mode = "log";
    value.draft.day = "";
    expect(firstInteractionChanges(value)).toBe("Pick the date it happened.");
  });

  it("sends null for no reminder", () => {
    expect(firstInteractionChanges(initialFirstInteraction({ choice: "none", customDate: "" }))).toEqual({
      next_followup_at: null,
    });
  });
});
