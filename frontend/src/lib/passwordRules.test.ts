import { describe, expect, it } from "vitest";
import { isStrongPassword } from "./passwordRules";

describe("isStrongPassword", () => {
  it.each(["Short1!", "lowercase1!", "UPPERCASE1!", "NoNumbers!", "NoSymbol123"])("rejects %s", (pw) => {
    expect(isStrongPassword(pw)).toBe(false);
  });

  it("accepts a password with every kind of character", () => {
    expect(isStrongPassword("Str0ng!pass")).toBe(true);
  });
});
