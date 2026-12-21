/**
 * Shown between tour steps on different tabs, so the switch is obvious:
 * the card slides in, the page changes behind it, then it fades away.
 */
export function PageChange({ from, to, ms }: { from: string; to: string; ms: number }) {
  return (
    <div className="lt-pagechange" style={{ "--lt-pagechange-ms": `${ms}ms` } as React.CSSProperties}>
      <div className="lt-pagechange-card" role="status" aria-live="polite">
        <p className="eyebrow">Switching tabs</p>
        <div className="lt-pagechange-row">
          <span className="lt-pagechange-from">{from}</span>
          <span className="lt-pagechange-arrow" aria-hidden="true">
            →
          </span>
          <span className="lt-pagechange-to">{to}</span>
        </div>
        <p className="sr-only">
          Moving from {from} to {to}
        </p>
      </div>
    </div>
  );
}
