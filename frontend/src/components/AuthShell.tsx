import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { CONTACT_EMAIL } from "../lib/pricing";
import { Wordmark } from "./Layout";

// A few made-up sample people that show what the app does without a screenshot.
const SAMPLE = [
  { initials: "MO", tone: 1, name: "Maya Okafor", note: "Coffee at the design meetup", when: "Due today", due: true },
  { initials: "TR", tone: 2, name: "Tomás Rivera", note: "Intro to his team lead", when: "in 3 weeks", due: false },
  { initials: "HL", tone: 4, name: "Hannah Lee", note: "Talked about Rust and climbing", when: "in 4 months", due: false },
];

/** Split layout for sign-in pages: the form, and a quiet picture of the product. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Link to="/" className="w-fit rounded-lg">
          <Wordmark />
        </Link>
        <div className="flex flex-1 items-center py-12">
          <div className="mx-auto w-full max-w-sm animate-rise">{children}</div>
        </div>
        <nav aria-label="Legal" className="flex gap-5 text-xs text-ink-3">
          <Link to="/privacy" className="hover:text-ink">
            Privacy
          </Link>
          <Link to="/terms" className="hover:text-ink">
            Terms
          </Link>
          <a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-ink">
            Contact
          </a>
        </nav>
      </div>

      <aside
        aria-hidden="true"
        className="relative hidden flex-col justify-center overflow-hidden border-l border-line bg-sunken px-14 lg:flex"
      >
        <p className="max-w-md font-display text-[2.6rem] leading-[1.1] font-medium text-balance">
          Remember the people who matter, and <em className="text-accent">when</em> to say hello.
        </p>
        <ul className="mt-12 max-w-md space-y-3">
          {SAMPLE.map((p, i) => (
            <li
              key={p.name}
              className="card flex animate-rise items-center gap-4 px-5 py-4 shadow-[0_1px_0_var(--color-line)]"
              style={{ animationDelay: `${200 + i * 90}ms`, marginLeft: `${i * 1.25}rem` }}
            >
              <span className={`avatar avatar-${p.tone} size-10 text-[15px]`}>{p.initials}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{p.name}</p>
                <p className="truncate text-[13px] text-ink-3">{p.note}</p>
              </div>
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                  p.due ? "bg-due-soft text-due" : "bg-accent-soft text-accent"
                }`}
              >
                {p.when}
              </span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
