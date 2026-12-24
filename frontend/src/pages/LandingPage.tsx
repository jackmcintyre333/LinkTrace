import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Icon, type IconName } from "../components/Icon";
import { Wordmark } from "../components/Layout";
import { SiteFooter } from "../components/SiteFooter";
import { useAuth } from "../context/AuthContext";
import { FOUNDING_LIMIT, FOUNDING_PRICE, STANDARD_PRICE, TRIAL_DAYS } from "../lib/pricing";

/** Public front page for signed-out visitors. Every preview is drawn in HTML, not a screenshot. */
export function LandingPage() {
  return (
    <div className="min-h-dvh overflow-x-clip">
      <header className="sticky top-0 z-30 border-b border-transparent bg-paper/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
          <Link to="/" className="rounded-lg">
            <Wordmark />
          </Link>
          <nav className="flex items-center gap-1.5">
            <a href="#how" className="btn btn-ghost hidden sm:inline-flex">
              How it works
            </a>
            <a href="#pricing" className="btn btn-ghost hidden sm:inline-flex">
              Pricing
            </a>
            <Link to="/login" className="btn btn-ghost">
              Sign in
            </Link>
            <Link to="/register" className="btn btn-primary">
              Start free trial
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <Hero />
        <HowItWorks />
        <Features />
        <Principles />
        <Pricing />
        <FinalCta />
      </main>

      <SiteFooter />
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Hero() {
  return (
    <section className="mx-auto grid max-w-6xl items-center gap-14 px-5 pt-12 pb-20 sm:px-8 sm:pb-32 lg:grid-cols-[1.05fr_1fr] lg:gap-10 lg:pt-20 lg:pb-36">
      <div className="animate-rise">
        <p className="eyebrow">For important people you truly care about</p>
        <h1 className="mt-4 font-display text-[2.75rem] leading-[1.04] font-medium text-balance sm:text-6xl lg:text-[4.25rem]">
          Remember the people who matter, and <em className="text-accent">when</em> to say hello.
        </h1>
        <p className="mt-6 max-w-lg text-lg text-pretty text-ink-2">
          Log the people you want to connect with, whether you already know them or haven't reached
          out yet. LinkTrace keeps track of every conversation and reminds you when it's time to
          follow up.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Link to="/register" className="btn btn-primary min-h-12 px-6 text-[15px]">
            Start free trial
            <Icon name="forward" />
          </Link>
        </div>
        <p className="mt-5 text-sm text-ink-3">Already keep a spreadsheet? Import it in a minute.</p>
      </div>

      <HeroPreview />
    </section>
  );
}

const PEOPLE = [
  { initials: "MO", tone: 1, name: "Maya Okafor", note: "Coffee at the design meetup", when: "Due today", due: true },
  { initials: "TR", tone: 2, name: "Tomás Rivera", note: "Offered an intro to his team lead", when: "Due 2 weeks ago", due: true },
  { initials: "HL", tone: 4, name: "Hannah Lee", note: "Talked about Rust and climbing", when: "in 4 months", due: false },
];

function HeroPreview() {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-md lg:max-w-none">
      {/* Main card: a slice of the Today page */}
      <div className="card relative animate-rise p-5 shadow-[0_30px_60px_-30px_rgb(60_45_20/0.35)] sm:p-6" style={{ animationDelay: "120ms" }}>
        <p className="eyebrow">Wednesday</p>
        <p className="mt-1 font-display text-2xl font-medium">Good morning, Sam.</p>
        <p className="mt-1 text-sm text-ink-2">2 people are due a follow-up.</p>
        <p className="mt-6 mb-3 font-display text-base font-medium">Reach out</p>
        <ul className="divide-y divide-line rounded-xl border border-line">
          {PEOPLE.map((p, i) => (
            <li
              key={p.name}
              className="flex animate-rise items-center gap-3 px-4 py-3"
              style={{ animationDelay: `${300 + i * 90}ms` }}
            >
              <span className={`avatar avatar-${p.tone} size-9 text-sm`}>{p.initials}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{p.name}</p>
                <p className="truncate text-xs text-ink-3">{p.note}</p>
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  p.due ? "bg-due-soft text-due" : "bg-accent-soft text-accent"
                }`}
              >
                {p.when}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {/* Floating notes that hint at the other features */}
      <div
        className="card absolute -bottom-24 left-6 hidden w-60 animate-rise p-4 shadow-[0_20px_40px_-24px_rgb(60_45_20/0.4)] sm:block lg:-left-8"
        style={{ animationDelay: "650ms" }}
      >
        <p className="text-xs text-ink-3">Logged just now</p>
        <p className="mt-1 text-sm font-medium">Call with Maya</p>
        <p className="mt-1 text-xs text-ink-2">Not connected → Connected</p>
        <p className="mt-2 text-xs text-accent">Next follow-up in 6 months</p>
      </div>
      <div
        className="absolute -top-4 -right-2 hidden animate-rise rounded-xl border border-mark bg-mark-soft px-3 py-2 text-xs shadow-[0_12px_30px_-18px_rgb(60_45_20/0.5)] sm:block lg:-right-6"
        style={{ animationDelay: "800ms" }}
      >
        <span className="marked font-medium">Missing company</span>
        <span className="ml-2 text-ink-2">for Hannah</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

const STEPS = [
  {
    title: "Bring your people in",
    body: "Add someone in seconds, paste a LinkedIn link to fill in the basics, or import the spreadsheet you've been keeping.",
  },
  {
    title: "Write down what happened",
    body: "Calls, coffees, messages. Each one lands on that person's timeline with the date and what you talked about.",
  },
  {
    title: "Get nudged at the right time",
    body: "When you connect with someone, a follow-up is set for six months out, or whenever you choose. When it's due, they're at the top of your day.",
  },
];

function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-20 border-y border-line bg-surface">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-24">
        <h2 className="max-w-xl font-display text-3xl leading-tight font-medium text-balance sm:text-4xl">
          Made for keeping your connections close.
        </h2>
        <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
          {STEPS.map((s, i) => (
            <li key={s.title} className="border-t border-line-strong pt-6">
              <span className="font-display text-5xl font-medium text-accent tabular-nums">{i + 1}</span>
              <h3 className="mt-4 text-lg font-semibold">{s.title}</h3>
              <p className="mt-2 text-pretty text-ink-2">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function Features() {
  return (
    <section className="mx-auto max-w-6xl space-y-24 px-5 py-24 sm:px-8 lg:space-y-32 lg:py-32">
      <Feature
        eyebrow="Import"
        title="Start from the spreadsheet you already have."
        body="Drop in a CSV or Excel file. LinkTrace guesses which column is which, cleans up LinkedIn links, sorts stray emails and phone numbers into the right place, and shows you every row before anything is saved."
        preview={<ImportPreview />}
      />
      <Feature
        eyebrow="Fill in the gaps"
        title="Missing details, highlighted. One person at a time."
        body="Imports are messy. Anything missing — a status, when you met, a company — is marked like a highlighter on paper. A short walkthrough asks only for what's missing, and you can skip anyone."
        preview={<GapsPreview />}
        flip
      />
      <Feature
        eyebrow="Timeline"
        title="Every conversation, in order."
        body="Each person has a timeline of what happened and when, including how they went from a cold message to a real connection. History is append-only, so it stays an honest record."
        preview={<TimelinePreview />}
      />
      <Feature
        eyebrow="Reminders"
        title="A quiet email when it's time."
        body="Turn on reminder emails and LinkTrace writes to you when a follow-up comes due. Confirm once, turn them off with one click, and nothing else lands in your inbox."
        preview={<EmailPreview />}
        flip
      />
    </section>
  );
}

function Feature({
  eyebrow,
  title,
  body,
  preview,
  flip = false,
}: {
  eyebrow: string;
  title: string;
  body: string;
  preview: ReactNode;
  flip?: boolean;
}) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-20">
      <div className={flip ? "lg:order-2" : ""}>
        <p className="eyebrow text-accent">{eyebrow}</p>
        <h3 className="mt-3 font-display text-3xl leading-tight font-medium text-balance sm:text-[2.1rem]">{title}</h3>
        <p className="mt-4 max-w-md text-lg text-pretty text-ink-2">{body}</p>
      </div>
      <div aria-hidden="true" className={`rounded-3xl bg-sunken p-5 sm:p-10 ${flip ? "lg:order-1" : ""}`}>
        {preview}
      </div>
    </div>
  );
}

function ImportPreview() {
  const rows = [
    ["Contact email", "ada@example.com", "Email"],
    ["LinkedIn Connected", "Reached out to", "Connection status"],
    ["Comments", "Met at a meetup", "Notes"],
    ["Fav snack", "Pretzels", "Notes, labelled"],
  ];
  return (
    <div className="card overflow-hidden">
      <div className="grid grid-cols-[1fr_auto_1fr] gap-3 border-b border-line bg-sunken/50 px-4 py-2 text-[11px] font-medium text-ink-3">
        <span>Your column</span>
        <span />
        <span>Saved as</span>
      </div>
      <ul className="divide-y divide-line">
        {rows.map(([col, example, field]) => (
          <li key={col} className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{col}</p>
              <p className="truncate font-display text-xs text-ink-3 italic">“{example}”</p>
            </div>
            <Icon name="forward" className="size-3.5 text-ink-3" />
            <span className="truncate rounded-lg border border-line-strong px-2.5 py-1.5 text-xs">{field}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GapsPreview() {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between text-xs text-ink-3">
        <span>
          <span className="font-medium text-ink">3</span> of 12
        </span>
        <span>2 saved</span>
      </div>
      <div className="mt-2 h-1 rounded-full bg-line">
        <div className="h-full w-1/4 rounded-full bg-accent" />
      </div>
      <div className="mt-5 flex items-center gap-3">
        <span className="avatar avatar-3 size-11 text-base">DF</span>
        <div>
          <p className="font-display text-lg font-medium">Dan Feld</p>
          <p className="text-xs text-ink-3">Backend Engineer</p>
        </div>
      </div>
      <p className="mt-5 text-sm font-medium">Company</p>
      <div className="mt-1.5 rounded-xl border border-mark bg-mark-soft px-3 py-2.5 text-sm text-ink-3">Corvane</div>
      <p className="mt-4 text-sm font-medium">When you connected</p>
      <div className="mt-1.5 flex gap-2">
        <div className="flex-1 rounded-xl border border-mark bg-mark-soft px-3 py-2.5 text-sm text-ink-3">mm / dd / yyyy</div>
        <div className="rounded-xl border border-line-strong px-3 py-2.5 text-sm">Today</div>
      </div>
      <div className="mt-5 flex gap-2">
        <span className="btn btn-primary btn-sm">Save &amp; next</span>
        <span className="btn btn-ghost btn-sm">Skip for now</span>
      </div>
    </div>
  );
}

function TimelinePreview() {
  const items = [
    { title: "Coffee", meta: "via In person", date: "Mar 4", note: "Talked about her move into platform work.", dot: true },
    { title: "Message", meta: "via LinkedIn", date: "Feb 12", status: "Pending → Connected", dot: true },
    { title: "Added to your network", date: "Feb 2", status: "Pending" },
  ];
  return (
    <div className="card p-5 sm:p-6">
      <div className="mb-5 flex items-center gap-3">
        <span className="avatar avatar-5 size-10 text-[15px]">GO</span>
        <div>
          <p className="font-display text-lg font-medium leading-tight">Grace Okafor</p>
          <p className="text-xs text-ink-3">VP Engineering at Lumenfield</p>
        </div>
      </div>
      <ol className="relative space-y-5 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-px before:bg-line-strong">
        {items.map((it) => (
          <li key={it.title} className="relative pl-7">
            <span
              className={`absolute top-1.5 left-0 size-[11px] rounded-full ring-4 ring-surface ${
                it.dot ? "bg-accent" : "border-2 border-line-strong bg-surface"
              }`}
            />
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm font-medium">
                {it.title}
                {it.meta && <span className="font-normal text-ink-3"> {it.meta}</span>}
              </p>
              <span className="text-xs text-ink-3">{it.date}</span>
            </div>
            {it.status && <p className="mt-0.5 text-xs text-ink-2">{it.status}</p>}
            {it.note && (
              <p className="mt-2 rounded-lg bg-paper px-3 py-2 text-xs text-ink shadow-[0_0_0_1px_var(--color-line)]">
                {it.note}
              </p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function EmailPreview() {
  return (
    <div className="card overflow-hidden">
      <div className="space-y-1 border-b border-line px-5 py-4 text-xs text-ink-3">
        <p>
          <span className="inline-block w-12">From</span>
          <span className="text-ink">LinkTrace</span>
        </p>
        <p>
          <span className="inline-block w-12">Subject</span>
          <span className="font-medium text-ink">Time to follow up with Maya Okafor</span>
        </p>
      </div>
      <div className="px-5 py-5 text-sm">
        <p>Hi Sam,</p>
        <p className="mt-3 text-ink-2">
          It's time to follow up with <span className="font-medium text-ink">Maya Okafor</span>.
        </p>
        <p className="mt-3 text-ink-2">Product Designer at Quillmark</p>
        <p className="mt-1 text-ink-2">
          <span className="font-medium text-ink">Notes:</span> Coffee at the design meetup
        </p>
        <span className="btn btn-primary btn-sm mt-5">Open in LinkTrace</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

const PRINCIPLES: { icon: IconName; title: string; body: string }[] = [
  {
    icon: "people",
    title: "Just your people",
    body: "No feed, no followers, no outreach sequences. A private list of the people you know.",
  },
  {
    icon: "check",
    title: "An honest history",
    body: "Timeline entries can't be quietly edited later. Add a new note instead, and the record stays true.",
  },
  {
    icon: "bell",
    title: "Reminders you asked for",
    body: "Emails are off until you confirm them, and one click turns them off again.",
  },
];

function Principles() {
  return (
    <section className="border-t border-line">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-8 md:grid-cols-3">
        {PRINCIPLES.map((p) => (
          <div key={p.title} className="flex gap-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
              <Icon name={p.icon} className="size-[18px]" />
            </span>
            <div>
              <h3 className="font-semibold">{p.title}</h3>
              <p className="mt-1 text-sm text-pretty text-ink-2">{p.body}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

const INCLUDED = [
  "Unlimited people",
  "Spreadsheet import",
  "Follow-up reminders by email",
  "Download everything as a CSV, anytime",
];

const TRUST = ["Security-scanned on every release", "Your data is never sold", "Export everything, anytime"];

function Pricing() {
  const { billingConfig } = useAuth();
  // The counter is shown only when the server told us the real number.
  const remaining = billingConfig?.enabled ? billingConfig.founding_remaining : null;
  const founding = remaining === null || remaining > 0;

  return (
    <section id="pricing" className="scroll-mt-20 border-t border-line bg-surface">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[1fr_1.1fr] lg:gap-20 lg:py-24">
        <div>
          <p className="eyebrow text-accent">Pricing</p>
          <h2 className="mt-3 font-display text-3xl leading-tight font-medium text-balance sm:text-4xl">
            One plan. Everything included.
          </h2>
          <figure className="mt-8 border-l-2 border-accent pl-5">
            <blockquote className="text-pretty text-ink-2">
              “I build and run LinkTrace myself, and I'm keeping it small and focused: remember who you met, and
              get a nudge when it's time to say hello. If something's missing or broken, email me. I read every
              message.”
            </blockquote>
            <figcaption className="mt-3 text-sm font-medium">Jack McIntyre, founder</figcaption>
          </figure>
        </div>

        <div className="card p-6 shadow-[0_30px_60px_-30px_rgb(60_45_20/0.35)] sm:p-8">
          <p className="eyebrow">{founding ? "Founding member price" : "LinkTrace"}</p>
          <p className="mt-3 flex items-baseline gap-3">
            {founding ? (
              <>
                <span className="font-display text-5xl font-medium">${FOUNDING_PRICE}</span>
                <span className="text-xl text-ink-3 line-through">${STANDARD_PRICE}</span>
              </>
            ) : (
              <span className="font-display text-5xl font-medium">${STANDARD_PRICE}</span>
            )}
            <span className="text-ink-2">/ month</span>
          </p>
          {founding && (
            <p className="mt-2 text-sm text-ink-2">
              For the first {FOUNDING_LIMIT.toLocaleString()} members, locked in for as long as you stay.
            </p>
          )}
          {remaining !== null && remaining > 0 && (
            <p className="mt-4 inline-flex rounded-full bg-mark-soft px-3 py-1 text-sm text-mark-ink">
              <span>
                <span className="font-semibold">{remaining.toLocaleString()}</span> of{" "}
                {FOUNDING_LIMIT.toLocaleString()} founding spots left
              </span>
            </p>
          )}
          <ul className="mt-6 space-y-2.5">
            {INCLUDED.map((item) => (
              <li key={item} className="flex items-center gap-2.5 text-sm">
                <Icon name="check" className="size-4 text-accent" />
                {item}
              </li>
            ))}
          </ul>
          <Link to="/register" className="btn btn-primary mt-8 min-h-12 w-full text-[15px]">
            Start free trial
          </Link>
          <p className="mt-3 text-center text-xs text-ink-3">
            {TRIAL_DAYS} days free · card required · cancel in two clicks
          </p>
        </div>
      </div>
      <ul className="mx-auto flex max-w-6xl flex-wrap justify-center gap-x-8 gap-y-2 px-5 pb-14 text-sm text-ink-3 sm:px-8">
        {TRUST.map((item) => (
          <li key={item} className="flex items-center gap-2">
            <Icon name="check" className="size-3.5 text-accent" />
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}

function FinalCta() {
  return (
    <section className="px-5 pb-20 sm:px-8">
      <div className="mx-auto max-w-6xl rounded-3xl bg-accent px-6 py-16 text-center text-on-accent sm:px-12 sm:py-20">
        <h2 className="mx-auto max-w-2xl font-display text-3xl leading-tight font-medium text-balance sm:text-5xl">
          Who haven't you talked to in a while?
        </h2>
        <p className="mx-auto mt-4 max-w-md text-pretty opacity-80">
          Start with the five people you'd hate to lose touch with. It takes a couple of minutes.
        </p>
        <Link
          to="/register"
          className="btn mt-8 min-h-12 bg-on-accent px-6 text-[15px] text-accent hover:bg-on-accent/90"
        >
          Start free trial
          <Icon name="forward" />
        </Link>
      </div>
    </section>
  );
}
