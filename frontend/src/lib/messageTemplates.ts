/**
 * Preset short messages for the "Draft a message" card.
 *
 * Placeholders (the whole supported set):
 *   {{firstName}} — the person's first name; falls back to "there" ("Hi there,").
 *   {{company}}   — the person's company; falls back to "your company".
 *   {{myName}}    — the sender's name; left as "[Your name]" so it's obvious to fill in.
 *
 * Templates only use {{firstName}} in the greeting and {{company}} after "at",
 * so the fallbacks still read naturally. Square-bracket text like
 * "[event]" is for the user to replace by hand.
 *
 * LinkedIn caps connection-request notes at 300 characters, so each template is
 * kept to ~150 characters, leaving room for the user's personal snippets.
 */

export interface MessageTemplate {
  id: string;
  name: string;
  category: string;
  subject: string;
  body: string;
}

export interface TemplateVars {
  firstName?: string | null;
  lastName?: string | null;
  company?: string | null;
  jobTitle?: string | null;
  myName?: string | null;
}

export const MY_NAME_FALLBACK = "[Your name]";

export const MESSAGE_TEMPLATES: MessageTemplate[] = [
  {
    id: "long-time-catch-up",
    name: "Catching up after a long time",
    category: "Reconnect",
    subject: "It's been too long — catching up",
    body: "Hi {{firstName}}, it's been too long! [What you've been up to.] I'd love to hear how things are at {{company}}. Up for a catch-up call? – {{myName}}",
  },
  {
    id: "after-event",
    name: "After meeting at a conference or event",
    category: "Reconnect",
    subject: "Great meeting you at [event name]",
    body: "Hi {{firstName}}, great meeting you at [event]! I enjoyed hearing about your work at {{company}}, especially [detail]. Let's stay in touch. – {{myName}}",
  },
  {
    id: "after-coffee",
    name: "After a coffee chat",
    category: "Reconnect",
    subject: "Thanks for the coffee and conversation",
    body: "Hi {{firstName}}, thanks for the coffee! Your point about [topic] really stuck with me. I'll [follow-up] this week. Let's do it again soon. – {{myName}}",
  },
  {
    id: "thanks-for-advice",
    name: "Thank you for your advice",
    category: "Thank you",
    subject: "Thank you for your advice",
    body: "Hi {{firstName}}, thank you for your advice on [topic]. I've since [action you took] and it's already helping. I really appreciate your time. – {{myName}}",
  },
  {
    id: "congrats-new-role",
    name: "Congratulations on a new role",
    category: "Congratulations",
    subject: "Congratulations on the new role!",
    body: "Hi {{firstName}}, congratulations on the new role at {{company}}! They're lucky to have you. [Personal note.] Let me know if I can help. – {{myName}}",
  },
  {
    id: "congrats-milestone",
    name: "Congratulations on a promotion or work anniversary",
    category: "Congratulations",
    subject: "Congratulations on the milestone",
    body: "Hi {{firstName}}, congratulations on your milestone at {{company}}! Well deserved. [Personal note.] I'd love to celebrate over coffee soon. – {{myName}}",
  },
  {
    id: "share-article",
    name: "Sharing a relevant article",
    category: "Share",
    subject: "Thought you might find this interesting",
    body: "Hi {{firstName}}, this made me think of you: [link]. The part on [topic] seems relevant to your work at {{company}}. Curious what you think! – {{myName}}",
  },
  {
    id: "informational-interview",
    name: "Asking for an informational interview",
    category: "Ask",
    subject: "Would you be open to a short conversation?",
    body: "Hi {{firstName}}, I'm exploring [field] and admire your path at {{company}}. [Why them.] Would you be open to a 20-minute chat? Thanks! – {{myName}}",
  },
  {
    id: "ask-introduction",
    name: "Asking for an introduction",
    category: "Ask",
    subject: "Would you be comfortable making an introduction?",
    body: "Hi {{firstName}}, would you be comfortable introducing me to [name]? I'd love their view on [topic]. Happy to send a blurb you can forward. – {{myName}}",
  },
  {
    id: "offer-help",
    name: "Offering help",
    category: "Share",
    subject: "Anything I can help with?",
    body: "Hi {{firstName}}, I've been thinking about your work at {{company}}. I could help with [offer] if useful. No strings attached, just say the word. – {{myName}}",
  },
  {
    id: "job-search-update",
    name: "Job search update",
    category: "Update",
    subject: "A quick update on my job search",
    body: "Hi {{firstName}}, quick update: I'm looking for [type of role] roles. [Recent progress.] If anyone comes to mind, I'd be grateful for a pointer. – {{myName}}",
  },
  {
    id: "after-they-helped",
    name: "Checking in after they helped you",
    category: "Thank you",
    subject: "An update, and another thank you",
    body: "Hi {{firstName}}, thanks to your help with [what they did], I [outcome]! I wanted you to know the difference you made. Thank you. – {{myName}}",
  },
  {
    id: "holiday-check-in",
    name: "Holiday or New Year check-in",
    category: "Reconnect",
    subject: "Warm wishes for the season",
    body: "Hi {{firstName}}, wishing you a restful holiday season and a happy new year! [Personal note.] Let's catch up early in the new year. – {{myName}}",
  },
  {
    id: "career-change",
    name: "Reconnecting after a career change",
    category: "Update",
    subject: "Some news, and a hello",
    body: "Hi {{firstName}}, some news: I've moved from [old field] into [new field]. [Why.] I'd love to hear how things are at {{company}}. Catch up soon? – {{myName}}",
  },
  {
    id: "after-interview",
    name: "Follow-up after an interview",
    category: "Thank you",
    subject: "Thank you for the conversation",
    body: "Hi {{firstName}}, thank you for speaking with me about the [role] role at {{company}}. I enjoyed discussing [topic] and I'm excited about it. – {{myName}}",
  },
  {
    id: "after-talk",
    name: "After a webinar or talk they gave",
    category: "Thank you",
    subject: "Really enjoyed your talk",
    body: "Hi {{firstName}}, I really enjoyed your talk on [topic]. Your point about [idea] stuck with me, and I've started applying it. Thank you! – {{myName}}",
  },
  {
    id: "propose-collaboration",
    name: "Proposing a collaboration",
    category: "Ask",
    subject: "An idea for working together",
    body: "Hi {{firstName}}, I admire your work at {{company}} and have an idea: [collaboration]. Would you be open to a quick call to explore it? – {{myName}}",
  },
  {
    id: "alumni-reconnect",
    name: "Alumni reconnect",
    category: "Reconnect",
    subject: "Fellow alum saying hello",
    body: "Hi {{firstName}}, fellow [school] alum here! I enjoyed reading about your path to {{company}}. [Shared connection.] Would love to connect. – {{myName}}",
  },
];

/** LinkedIn's limit for a connection-request note. */
export const LINKEDIN_NOTE_LIMIT = 300;

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Substitutes the person's and sender's details, with fallbacks that read naturally. */
export function fillTemplate(template: MessageTemplate, vars: TemplateVars): { subject: string; body: string } {
  const values: Record<string, string> = {
    firstName: clean(vars.firstName) ?? "there",
    company: clean(vars.company) ?? "your company",
    myName: clean(vars.myName) ?? MY_NAME_FALLBACK,
  };
  const fill = (text: string) => text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => values[key] ?? match);
  return { subject: fill(template.subject), body: fill(template.body) };
}
