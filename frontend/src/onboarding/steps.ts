import type { ConnectionCreate } from "../types";

export type StepId =
  | "welcome"
  | "nav-today"
  | "today"
  | "nav-people"
  | "people-search"
  | "people-filters"
  | "nav-import"
  | "import"
  | "nav-settings"
  | "settings"
  | "nav-add"
  | "form-linkedin"
  | "form-name"
  | "form-work"
  | "form-contact"
  | "form-status"
  | "form-first-interaction"
  | "form-followup"
  | "form-source"
  | "form-notes"
  | "form-submit"
  | "done";

/** What the tour can see of the Add person form while it's open. */
export type FormSnapshot = ConnectionCreate;

export interface TourStep {
  id: StepId;
  /** Navigate here first. Omitted: stay on whatever page is open. */
  route?: string;
  /**
   * `data-tour` names to highlight, first one found wins. Omitted: a centered
   * popover with nothing highlighted. If none turn up, the step is skipped.
   */
  anchors?: string[];
  /**
   * A sidebar button. On phones it anchors to `<name>-mobile` instead, which
   * sits in the bottom tab bar (popover as a top sheet) unless `mobileTop`.
   */
  nav?: boolean;
  /** The phone version of this nav anchor is in the top bar, not the tab bar. */
  mobileTop?: boolean;
  title: string;
  description: string;
  /** Copy for when a later anchor in the list was the one found. */
  alt?: Record<string, { title: string; description: string }>;
  /** Next stays disabled until this holds; `hint` explains why. */
  requires?: { check: (form: FormSnapshot) => boolean; hint: string };
  /** The user does the step themselves (e.g. clicks a real button): no Next. */
  waitForUser?: boolean;
  /** The last step: Next becomes Finish and completes the tour. */
  final?: boolean;
}

const has = (v: string | null | undefined) => !!v?.trim();

export function hasName(f: FormSnapshot): boolean {
  return has(f.first_name) || has(f.last_name);
}

/** The tab each page belongs to: shown on popovers and on the page-change card. */
const SECTIONS: Record<string, string> = {
  "/": "Today",
  "/connections": "People",
  "/connections/import": "Import",
  "/settings": "Settings",
  "/connections/new": "Add person",
};

export function sectionFor(path: string | undefined): string | null {
  return (path && SECTIONS[path]) || null;
}

const NEW = "/connections/new";

/**
 * The whole tour, in order. Built from the Add person form's state, because
 * the first-interaction and follow-up steps only exist for Connected people.
 */
export function buildSteps(form: FormSnapshot | null): TourStep[] {
  const connected = form?.status === "connected";
  const steps: (TourStep | false)[] = [
    { id: "welcome", title: "Welcome", description: "" },
    {
      id: "nav-today",
      route: "/",
      anchors: ["nav-today"],
      nav: true,
      title: "Today",
      description: "Start here each day. Today shows who to reach out to and who's coming up next.",
    },
    {
      id: "today",
      route: "/",
      anchors: ["today-header"],
      title: "What's on Today",
      description:
        "Your daily page. “Reach out” lists anyone who is due for a follow-up, and “Coming up” shows who needs a follow-up in the next 30 days.",
    },
    {
      id: "nav-people",
      route: "/connections",
      anchors: ["nav-people"],
      nav: true,
      title: "People",
      description:
        "Everyone you know lives here: one ledger, with how you met, what you talked about and when you last spoke.",
    },
    {
      id: "people-search",
      route: "/connections",
      anchors: ["people-search", "people-empty"],
      title: "Find anyone in seconds",
      description: "Search your people for names, companies and notes.",
      alt: {
        "people-empty": {
          title: "Your people will appear here",
          description:
            "Once you've added someone, you can search your people for names, companies and notes.",
        },
      },
    },
    {
      id: "people-filters",
      route: "/connections",
      anchors: ["people-filters"],
      title: "Filter by where things stand",
      description:
        "Narrow the list to Connected, Pending or Not connected. “Needs info” shows up when someone's profile has gaps to fill.",
    },
    {
      id: "nav-import",
      route: "/connections/import",
      anchors: ["nav-import"],
      nav: true,
      title: "Import",
      description: "Already keep a list of people somewhere? Import is where you bring it into LinkTrace.",
    },
    {
      id: "import",
      route: "/connections/import",
      anchors: ["import-upload"],
      title: "Bring in a spreadsheet",
      description:
        "Already keep a list? Upload a CSV or Excel file of up to 1,000 rows. We'll guess which column is which, and you can set reminders for everyone in one go.",
    },
    {
      id: "nav-settings",
      route: "/settings",
      anchors: ["nav-settings"],
      nav: true,
      title: "Settings",
      description: "Your account, and how LinkTrace keeps in touch with you.",
    },
    {
      id: "settings",
      route: "/settings",
      anchors: ["settings-reminders"],
      title: "Get a nudge by email",
      description:
        "Turn on reminder emails and we'll email you when it's time to follow up with someone. Click “Turn on” now if you like, or come back any time.",
    },
    {
      id: "nav-add",
      route: NEW,
      anchors: ["nav-add"],
      nav: true,
      mobileTop: true,
      title: "Add person",
      description: "Use this button any time you meet someone new. Let's use it now to add your first person.",
    },
    {
      id: "form-linkedin",
      route: NEW,
      anchors: ["form-linkedin"],
      title: "Let's add your first person",
      description:
        "Think of someone you've met recently. If they're on LinkedIn, paste their profile link and we'll fill in what we can. If you don't have it, feel free to click Next for now and fill in the rest yourself.",
    },
    {
      id: "form-name",
      route: NEW,
      anchors: ["form-name"],
      title: "Who are they?",
      description: "To save someone you need at least a name.",
      requires: { check: hasName, hint: "Add a first or last name to continue." },
    },
    {
      id: "form-work",
      route: NEW,
      anchors: ["form-work"],
      title: "What do they do?",
      description: "A job title and company help you remember the context later. Keep going if you're not sure.",
    },
    {
      id: "form-contact",
      route: NEW,
      anchors: ["form-contact"],
      title: "How to reach them",
      description:
        "An email, phone number or LinkedIn link so that you can connect with them in the future.",
    },
    {
      id: "form-status",
      route: NEW,
      anchors: ["form-status"],
      title: "Where do things stand?",
      description:
        "Pick Connected if you've already spoken or are connected on LinkedIn. If you have reached out, pick Pending, otherwise pick Not connected. Connected people get follow-up reminders.",
    },
    connected && {
      id: "form-first-interaction",
      route: NEW,
      anchors: ["form-first-interaction"],
      title: "Your first interaction",
      description:
        "Log how you met or last spoke, or choose “No interaction yet”. Its date counts as when you connected.",
    },
    connected && {
      id: "form-followup",
      route: NEW,
      anchors: ["form-followup"],
      title: "When to check back in",
      description:
        "This sets your next follow-up. When it comes due they'll show up on Today, and in your inbox if reminder emails are on.",
    },
    {
      id: "form-source",
      route: NEW,
      anchors: ["form-source"],
      title: "How you met",
      description: "A conference, an intro from a friend, a class. Future you will thank you.",
    },
    {
      id: "form-notes",
      route: NEW,
      anchors: ["form-notes"],
      title: "What's worth remembering",
      description: "Anything personal: what you talked about, what they care about, how you could help each other.",
    },
    {
      id: "form-submit",
      route: NEW,
      anchors: ["form-submit"],
      title: "Add them to your ledger",
      description: "Click “Add to ledger” to save. You can change anything later.",
      waitForUser: true,
    },
    {
      id: "done",
      title: "You're all set",
      description:
        "That's your first person in the ledger. Add people as you meet them, or import a sheet, and LinkTrace will tell you when it's time to reach out.",
      final: true,
    },
  ];
  return steps.filter((s): s is TourStep => s !== false);
}
