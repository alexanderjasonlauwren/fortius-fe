import type { ReactNode } from "react";
import { TriangleAlert } from "lucide-react";

/** Why a form before signing in was refused. */
export function FormAlert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="spine flex items-start gap-2.5 rounded-md bg-rust-soft px-3.5 py-2.5 text-rust">
      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rust-ink" />
      <span className="text-xs leading-relaxed text-ink">{children}</span>
    </p>
  );
}
