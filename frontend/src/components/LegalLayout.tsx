import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Wordmark } from "./Layout";
import { SiteFooter } from "./SiteFooter";

/** Shell for the Privacy and Terms pages: readable column, same header and footer as the front page. */
export function LegalLayout({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
          <Link to="/" className="rounded-lg">
            <Wordmark />
          </Link>
          <Link to="/register" className="btn btn-primary">
            Start free trial
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-5 py-14 sm:px-8">
        <h1 className="font-display text-4xl font-medium">{title}</h1>
        <p className="mt-2 text-sm text-ink-3">Last updated {updated}</p>
        <div className="legal mt-10 space-y-4 text-pretty text-ink-2 [&_h2]:mt-10 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-medium [&_h2]:text-ink [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-ink">
          {children}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
