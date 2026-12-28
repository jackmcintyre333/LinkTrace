import { PASSWORD_RULES } from "../lib/passwordRules";

/** Live checklist of the password rules. Unmet rules turn red once `showMissing` is set. */
export function PasswordRules({
  id,
  password,
  showMissing,
}: {
  id: string;
  password: string;
  showMissing: boolean;
}) {
  return (
    <ul id={id} className="hint mt-2 space-y-1" aria-live="polite">
      {PASSWORD_RULES.map((rule) => {
        const ok = rule.test(password);
        return (
          <li key={rule.label} className={ok ? "text-accent" : showMissing ? "text-danger" : undefined}>
            <span aria-hidden="true">{ok ? "✓" : "•"}</span> {rule.label}
            <span className="sr-only">{ok ? " (met)" : " (not met)"}</span>
          </li>
        );
      })}
    </ul>
  );
}
