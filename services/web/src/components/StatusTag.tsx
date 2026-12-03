import type { CallStatus } from "../types/api";

export function StatusTag({ status }: { status: CallStatus | string }) {
  return <span className={`status st-${status}`}>{status}</span>;
}
