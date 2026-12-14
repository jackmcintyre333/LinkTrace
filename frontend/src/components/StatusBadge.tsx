import type { ConnectionStatus } from "../types";

export const STATUS_LABELS: Record<ConnectionStatus, string> = {
  not_connected: "Not connected",
  connected: "Connected",
  pending: "Pending",
  unknown: "Unknown",
};

// Shape as well as color, so status never relies on color alone.
const DOT_STYLES: Record<ConnectionStatus, string> = {
  connected: "bg-accent",
  pending: "bg-pending ring-2 ring-pending/25",
  not_connected: "border-[1.5px] border-ink-3",
  unknown: "border-[1.5px] border-dashed border-ink-3",
};

export function StatusDot({ status }: { status: ConnectionStatus }) {
  return <span aria-hidden="true" className={`inline-block size-2 shrink-0 rounded-full ${DOT_STYLES[status]}`} />;
}

export function StatusBadge({ status }: { status: ConnectionStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap text-ink-2">
      <StatusDot status={status} />
      {STATUS_LABELS[status]}
    </span>
  );
}
