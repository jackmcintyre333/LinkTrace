import { Link } from "react-router-dom";
import { CONTACT_EMAIL } from "../lib/pricing";
import { Wordmark } from "./Layout";

/** Footer for the public pages: brand line plus the legal and contact links. */
export function SiteFooter() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-8 text-sm text-ink-3 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <Wordmark className="text-ink" />
          <p>Remember who you met, and when to say hello.</p>
        </div>
        <nav aria-label="Legal" className="flex gap-5">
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
    </footer>
  );
}
