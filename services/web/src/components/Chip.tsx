import type { ReactNode } from "react";
import type { Severity } from "../types/api";

export function Chip({ severity, children }: { severity: Severity; children: ReactNode }) {
  return <span className={`chip c-${severity}`}>{children}</span>;
}
