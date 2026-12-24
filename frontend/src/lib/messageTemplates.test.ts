import { describe, expect, it } from "vitest";
import { MESSAGE_TEMPLATES, MY_NAME_FALLBACK, fillTemplate, wordCount } from "./messageTemplates";

const SAMPLE = { firstName: "Ada", lastName: "Lovelace", company: "Analytical Engines", myName: "Grace Hopper" };

describe("MESSAGE_TEMPLATES", () => {
  it("has 18 templates with unique ids", () => {
    expect(MESSAGE_TEMPLATES).toHaveLength(18);
    expect(new Set(MESSAGE_TEMPLATES.map((t) => t.id)).size).toBe(MESSAGE_TEMPLATES.length);
  });

  it("gives every template a name, category and subject", () => {
    for (const t of MESSAGE_TEMPLATES) {
      expect(t.name.trim(), t.id).not.toBe("");
      expect(t.category.trim(), t.id).not.toBe("");
      expect(t.subject.trim(), t.id).not.toBe("");
    }
  });

  it.each(MESSAGE_TEMPLATES.map((t) => [t.name, t] as const))("%s is 200–300 words once filled", (_, t) => {
    const words = wordCount(fillTemplate(t, SAMPLE).body);
    expect(words).toBeGreaterThanOrEqual(200);
    expect(words).toBeLessThanOrEqual(300);
  });

  it("only uses the documented placeholders", () => {
    for (const t of MESSAGE_TEMPLATES) {
      const keys = [...`${t.subject} ${t.body}`.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
      expect(keys.every((k) => ["firstName", "company", "myName"].includes(k)), t.id).toBe(true);
    }
  });
});

describe("fillTemplate", () => {
  const congrats = MESSAGE_TEMPLATES.find((t) => t.id === "congrats-new-role")!;

  it("substitutes the person's and sender's details", () => {
    const { subject, body } = fillTemplate(congrats, SAMPLE);
    expect(body).toMatch(/^Hi Ada,/);
    expect(body).toContain("new role at Analytical Engines");
    expect(body.trimEnd()).toMatch(/Grace Hopper$/);
    expect(`${subject}${body}`).not.toContain("{{");
  });

  it("falls back gracefully when details are missing", () => {
    for (const vars of [{}, { firstName: null, company: "  ", myName: "" }]) {
      for (const t of MESSAGE_TEMPLATES) {
        const { subject, body } = fillTemplate(t, vars);
        expect(`${subject}${body}`, t.id).not.toContain("{{");
        expect(body, t.id).toMatch(/^Hi there,/);
        expect(body.trimEnd(), t.id).toMatch(/\[Your name\]$/);
      }
    }
    expect(fillTemplate(congrats, {}).body).toContain("new role at your company");
    expect(MY_NAME_FALLBACK).toBe("[Your name]");
  });

  it("trims values", () => {
    expect(fillTemplate(congrats, { firstName: "  Ada " }).body).toMatch(/^Hi Ada,/);
  });
});

describe("wordCount", () => {
  it("counts words across whitespace", () => {
    expect(wordCount("")).toBe(0);
    expect(wordCount("   \n ")).toBe(0);
    expect(wordCount("one")).toBe(1);
    expect(wordCount("  Hi Ada,\n\nHow are\tyou?  ")).toBe(5);
  });
});
