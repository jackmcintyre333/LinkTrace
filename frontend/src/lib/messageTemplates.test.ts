import { describe, expect, it } from "vitest";
import { LINKEDIN_NOTE_LIMIT, MESSAGE_TEMPLATES, MY_NAME_FALLBACK, fillTemplate } from "./messageTemplates";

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

  it.each(MESSAGE_TEMPLATES.map((t) => [t.name, t] as const))("%s is ~150 characters once filled", (_, t) => {
    const chars = fillTemplate(t, SAMPLE).body.length;
    expect(chars).toBeGreaterThanOrEqual(120);
    expect(chars).toBeLessThanOrEqual(180);
  });

  it("leaves room to personalise within LinkedIn's limit, even with long names", () => {
    const long = { firstName: "Bartholomew", company: "International Business Machines", myName: "Alexandria Ocasio-Smith" };
    for (const t of MESSAGE_TEMPLATES) {
      expect(fillTemplate(t, long).body.length, t.id).toBeLessThanOrEqual(LINKEDIN_NOTE_LIMIT - 80);
    }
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
