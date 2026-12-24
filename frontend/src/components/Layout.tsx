import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { BillingBanner } from "./BillingBanner";
import { Icon, type IconName } from "./Icon";

const NAV: { to: string; label: string; icon: IconName; tour: string; matches: (path: string) => boolean }[] = [
  { to: "/", label: "Today", icon: "today", tour: "nav-today", matches: (p) => p === "/" },
  {
    to: "/connections",
    tour: "nav-people",
    label: "People",
    icon: "people",
    // A person's page and the walkthrough live under People too.
    matches: (p) => p.startsWith("/connections") && !p.startsWith("/connections/import"),
  },
  { to: "/connections/import", label: "Import", icon: "upload", tour: "nav-import", matches: (p) => p.startsWith("/connections/import") },
  { to: "/settings", label: "Settings", icon: "settings", tour: "nav-settings", matches: (p) => p.startsWith("/settings") },
];

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg viewBox="0 0 32 32" aria-hidden="true" className="size-7">
        <rect width="32" height="32" rx="8" className="fill-accent" />
        <circle cx="12" cy="16" r="5.5" fill="none" strokeWidth="2.5" className="stroke-on-accent" />
        <circle cx="20" cy="16" r="5.5" fill="none" strokeWidth="2.5" stroke="#f4dc8a" />
      </svg>
      <span className="font-display text-xl font-medium tracking-tight">LinkTrace</span>
    </span>
  );
}

export function Layout() {
  const { user, logout, billingEnabled } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const displayName = [user?.first_name, user?.last_name].filter(Boolean).join(" ");

  const signOut = () => {
    logout();
    navigate("/");
  };

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line px-4 py-6 lg:flex">
        <Link to="/" className="rounded-lg px-2">
          <Wordmark />
        </Link>

        <Link to="/connections/new" className="btn btn-primary mt-8 w-full" data-tour="nav-add">
          <Icon name="plus" />
          Add person
        </Link>

        <nav aria-label="Main" className="mt-6 space-y-0.5">
          {NAV.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              data-tour={item.tour}
              aria-current={item.matches(pathname) ? "page" : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                item.matches(pathname)
                  ? "bg-surface text-ink shadow-[0_0_0_1px_var(--color-line)]"
                  : "text-ink-2 hover:bg-sunken hover:text-ink"
              }`}
            >
              <Icon name={item.icon} className="size-[18px]" />
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="mt-auto border-t border-line pt-4">
          <div className="px-2">
            {displayName && <p className="truncate text-sm font-medium">{displayName}</p>}
            <p className="truncate text-[13px] text-ink-3">{user?.email}</p>
          </div>
          <button type="button" onClick={signOut} className="btn btn-ghost btn-sm mt-2 w-full justify-start">
            <Icon name="logout" className="size-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-paper/90 px-4 py-3 backdrop-blur lg:hidden">
        <Link to="/" className="rounded-lg">
          <Wordmark />
        </Link>
        <div className="flex items-center gap-1">
          <Link to="/connections/new" className="btn btn-primary btn-sm" aria-label="Add person" data-tour="nav-add-mobile">
            <Icon name="plus" />
            Add
          </Link>
          <button type="button" onClick={signOut} className="btn btn-ghost btn-sm" aria-label="Sign out">
            <Icon name="logout" />
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 pt-8 pb-28 sm:px-8 lg:px-12 lg:pt-12 lg:pb-16">
        {billingEnabled && user && <BillingBanner user={user} />}
        {/* Keyed by path so each page gets the entrance motion. */}
        <div key={pathname} className="animate-rise">
          <Outlet />
        </div>
      </main>

      {/* Mobile tab bar */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        {NAV.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            data-tour={`${item.tour}-mobile`}
            aria-current={item.matches(pathname) ? "page" : undefined}
            className={`flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              item.matches(pathname) ? "text-accent" : "text-ink-3 hover:text-ink"
            }`}
          >
            <Icon name={item.icon} className="size-5" />
            {item.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
