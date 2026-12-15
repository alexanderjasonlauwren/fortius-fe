/**
 * "Pinjam tabung dari SPBE": the driver's two buttons for the loan tally.
 *
 * The driver is the person who actually carries the cylinders back and forth,
 * and the client's worry is a loan nobody wrote down. So the reporting sits on
 * the screen the driver already works from, in two big buttons, with what is
 * still out written above them. It reuses the office's dialog: same form, same
 * rules, one tally.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Panel, PanelBody } from "@/components/common/Panel";
import { Button } from "@/components/ui/button";
import { RecordLoanDialog } from "@/features/cylinderloans/components/RecordLoanDialog";
import { getLoanBalances, type LoanKind } from "@/features/cylinderloans/api/cylinderLoanApi";
import { formatDateId, formatNumber } from "@/lib/format";
import { scopeKey } from "@/lib/scope";

export function DriverLoanPanel() {
  const [kind, setKind] = useState<LoanKind | null>(null);
  const balances = useQuery({ queryKey: [...scopeKey(), "cylinder-loans", "balances"], queryFn: getLoanBalances });

  const open = balances.data ?? [];
  const totalOut = open.reduce((sum, b) => sum + b.outstanding, 0);
  const oldest = open.reduce<string | null>((day, b) => (day === null || b.openSince < day ? b.openSince : day), null);
  const overdue = open.some((b) => b.daysOpen >= 1);

  return (
    <Panel spine={overdue ? "text-rust" : "text-signal"}>
      <PanelBody className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">Pinjam tabung dari SPBE</h2>
          {balances.isError ? (
            <p className="mt-1 text-xs text-rust-ink">Sisa pinjaman tidak dapat dimuat. Tombol di bawah tetap bisa dipakai.</p>
          ) : balances.isLoading ? null : totalOut === 0 ? (
            <p className="mt-1 text-xs text-ink-muted">Tidak ada tabung yang belum dikembalikan.</p>
          ) : (
            <p className={overdue ? "mt-1 text-xs font-medium text-rust-ink" : "mt-1 text-xs text-ink-muted"}>
              {formatNumber(totalOut)} tabung belum dikembalikan
              {oldest && ` sejak ${formatDateId(oldest)}`}.
            </p>
          )}
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            Catat setiap kali meminjam, dan setiap kali mengembalikan.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button className="h-12" onClick={() => setKind("borrow")}>Pinjam dari SPBE</Button>
          <Button className="h-12" variant="outline" onClick={() => setKind("return")}>Kembalikan ke SPBE</Button>
        </div>
      </PanelBody>
      <RecordLoanDialog
        key={kind ?? "closed"}
        open={kind !== null}
        kind={kind ?? "borrow"}
        balances={open}
        onClose={() => setKind(null)}
      />
    </Panel>
  );
}
