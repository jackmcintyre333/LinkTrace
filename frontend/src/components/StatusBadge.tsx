import type { ConnectionStatus } from "../types";

const STATUS_LABELS: Record<ConnectionStatus, string> = {
  not_connected: "Not connected",
  connected: "Connected",
  pending: "Pending",
  unknown: "Unknown",
};

const STATUS_STYLES: Record<ConnectionStatus, string> = {
  not_connected: "bg-slate-100 text-slate-700 ring-slate-200",
  connected: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  pending: "bg-amber-50 text-amber-700 ring-amber-200",
  unknown: "bg-slate-50 text-slate-500 ring-slate-300",
};

export function StatusBadge({ status }: { status: ConnectionStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLES[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}
