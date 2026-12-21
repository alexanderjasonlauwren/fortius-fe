/**
 * Pinjaman Tabung: the tally of tabung the field operators borrow from the SPBE
 * and hand back. The client's worry is a loan slipping out of the count, so the
 * page leads with what is still out and since when, and keeps every entry (and
 * every correction) in the history to compare with the SPBE's own record.
 * Quantity only: a free, same-day loan carries no rupiah and no journal.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Undo2, HandCoins, FileSpreadsheet } from "lucide-react";
import {
  getLoanBalances, getLoanEntries, type LoanEntry, type LoanKind,
} from "@/features/cylinderloans/api/cylinderLoanApi";
import { RecordLoanDialog } from "@/features/cylinderloans/components/RecordLoanDialog";
import { MonthlyStatementDialog } from "@/features/cylinderloans/components/MonthlyStatementDialog";
import { ReverseLoanDialog } from "@/features/cylinderloans/components/ReverseLoanDialog";
import { CanAccess } from "@/features/rbac/components/CanAccess";
import { useAuthStore } from "@/features/auth/store/authStore";
import { getBranches } from "@/features/tenancy/api/tenancyApi";
import { PERMISSIONS } from "@/features/rbac/permissions";
import { PageHeader } from "@/components/common/PageHeader";
import { Panel, PanelHeader, Skeleton } from "@/components/common/Panel";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDateId, formatNumber } from "@/lib/format";
import { getActingTenant, scopeKey } from "@/lib/scope";

interface Recording {
  kind: LoanKind;
  prefill?: { supplierId: string; productId: string };
}

const EVENT_LABEL = { borrow: "Peminjaman", return: "Pengembalian", reversal: "Koreksi" } as const;
const EVENT_VARIANT = { borrow: "warning", return: "success", reversal: "draft" } as const;

/** A table row read as a card on a phone, where the columns do not fit. */
const CARD = "max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-2 max-sm:gap-y-1 max-sm:px-4 max-sm:py-3";

export function CylinderLoansPage() {
  const [recording, setRecording] = useState<Recording | null>(null);
  const [reversing, setReversing] = useState<LoanEntry | null>(null);
  const [page, setPage] = useState(1);
  const [statementOpen, setStatementOpen] = useState(false);

  const balances = useQuery({ queryKey: [...scopeKey(), "cylinder-loans", "balances"], queryFn: getLoanBalances });
  const entries = useQuery({ queryKey: [...scopeKey(), "cylinder-loans", "entries", page], queryFn: () => getLoanEntries(page) });

  // A group company with no branch of its own has nowhere to file an entry.
  const canReadBranches = useAuthStore((s) => s.hasPermission(PERMISSIONS.BRANCHES_VIEW));
  const branches = useQuery({
    queryKey: ["branches", "registry"],
    queryFn: () => getBranches(getActingTenant()),
    enabled: canReadBranches,
  });
  const noBranch = branches.data?.length === 0;

  const open = balances.data ?? [];
  const totalOut = open.reduce((sum, b) => sum + b.outstanding, 0);
  const repaid = (e: LoanEntry) =>
    balances.isSuccess && e.eventType === "borrow" &&
    e.quantity > (open.find((b) => b.supplierId === e.supplierId && b.productId === e.productId)?.outstanding ?? 0);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Operasi harian"
        title="Pinjaman Tabung"
        description="Catat setiap tabung yang dipinjam dari SPBE dan setiap tabung yang dikembalikan, lalu cocokkan dengan catatan SPBE. Yang dicatat hanya jumlah tabung, tanpa uang."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setStatementOpen(true)}>
              <FileSpreadsheet className="h-4 w-4" /> Rekap bulanan
            </Button>
            <CanAccess permission={PERMISSIONS.CYLINDER_LOANS_CREATE}>
              <Button variant="outline" disabled={noBranch} onClick={() => setRecording({ kind: "return" })}>
                <Undo2 className="h-4 w-4" /> Catat pengembalian
              </Button>
              <Button disabled={noBranch} onClick={() => setRecording({ kind: "borrow" })}>
                <HandCoins className="h-4 w-4" /> Catat peminjaman
              </Button>
            </CanAccess>
          </div>
        }
      />

      {noBranch && (
        <p className="rounded-sm border border-signal/30 bg-signal-soft px-3 py-2 text-xs text-signal-ink">
          Perusahaan ini belum punya cabang. Pindah ke perusahaan operasional untuk mencatat pinjaman.
        </p>
      )}

      <Panel>
        <PanelHeader
          title="Belum dikembalikan"
          hint={open.length === 0 ? undefined : `${formatNumber(totalOut)} tabung masih di luar`}
        />
        {balances.isError ? (
          <p className="p-6 text-center text-sm text-rust-ink">
            Daftar pinjaman tidak dapat dimuat: {balances.error.message}
          </p>
        ) : balances.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : open.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-muted">Semua tabung sudah kembali.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm max-sm:block">
              <thead className="max-sm:hidden">
                <tr className="border-b border-line text-2xs uppercase tracking-wide text-ink-muted">
                  <th className="px-4 py-2 text-left font-semibold">Pemberi pinjaman</th>
                  <th className="px-4 py-2 text-left font-semibold">Produk</th>
                  <th className="px-4 py-2 text-right font-semibold">Belum kembali</th>
                  <th className="px-4 py-2 text-left font-semibold">Sejak</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="max-sm:block">
                {open.map((b) => (
                  <tr key={`${b.supplierId}:${b.productId}`} className={cn("border-b border-line", CARD)}>
                    <td className="px-4 py-2 text-ink max-sm:p-0 max-sm:font-semibold">{b.supplierName}</td>
                    <td className="px-4 py-2 text-ink max-sm:p-0">{b.productName}</td>
                    <td className="data px-4 py-2 text-right text-ink max-sm:w-full max-sm:p-0 max-sm:text-left">
                      {formatNumber(b.outstanding)}<span className="text-xs text-ink-muted sm:hidden"> belum kembali</span>
                    </td>
                    <td className="px-4 py-2 max-sm:p-0">
                      <span className="mr-2 text-xs text-ink-muted">{formatDateId(b.openSince)}</span>
                      {b.daysOpen >= 1 ? (
                        <StatusBadge variant="danger" label={`Sudah ${b.daysOpen} hari`} />
                      ) : (
                        <StatusBadge variant="warning" label="Dipinjam hari ini" />
                      )}
                    </td>
                    <td className="px-4 py-2 text-right max-sm:ml-auto max-sm:p-0">
                      <CanAccess permission={PERMISSIONS.CYLINDER_LOANS_CREATE}>
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Kembalikan ${b.productName} ke ${b.supplierName}`}
                          onClick={() => setRecording({ kind: "return", prefill: { supplierId: b.supplierId, productId: b.productId } })}
                        >
                          Kembalikan
                        </Button>
                      </CanAccess>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="Riwayat" hint="Setiap catatan dan koreksi, terbaru di atas. Tidak ada yang dihapus." />
        {entries.isError ? (
          <p className="p-6 text-center text-sm text-rust-ink">
            Riwayat tidak dapat dimuat: {entries.error.message}
          </p>
        ) : entries.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : (entries.data?.items ?? []).length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-muted">Belum ada peminjaman tabung yang dicatat.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm max-sm:block">
              <thead className="max-sm:hidden">
                <tr className="border-b border-line text-2xs uppercase tracking-wide text-ink-muted">
                  <th className="px-4 py-2 text-left font-semibold">Tanggal</th>
                  <th className="px-4 py-2 text-left font-semibold">Jenis</th>
                  <th className="px-4 py-2 text-right font-semibold">Jumlah</th>
                  <th className="px-4 py-2 text-left font-semibold">Pemberi pinjaman · produk</th>
                  <th className="px-4 py-2 text-left font-semibold">Dicatat oleh</th>
                  <th className="px-4 py-2 text-left font-semibold">Keterangan</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="max-sm:block">
                {entries.data!.items.map((e) => (
                  <tr key={e.id} className={cn("border-b border-line", CARD, e.reversed && "text-ink-muted")}>
                    <td className="px-4 py-2 text-xs max-sm:p-0">{formatDateId(e.eventDate)}</td>
                    <td className="px-4 py-2 max-sm:p-0">
                      <StatusBadge variant={EVENT_VARIANT[e.eventType]} label={EVENT_LABEL[e.eventType]} />
                    </td>
                    <td className={cn("data px-4 py-2 text-right max-sm:p-0", e.reversed && "line-through")}>{formatNumber(e.quantity)}</td>
                    <td className="px-4 py-2 max-sm:w-full max-sm:p-0">{e.supplierName} · {e.productName}</td>
                    <td className="px-4 py-2 text-xs max-sm:p-0">{e.recordedBy ?? "Tidak tercatat"}</td>
                    <td className="px-4 py-2 text-xs max-sm:p-0">
                      {e.reversed && <span className="mr-2 text-ink-muted">dikoreksi</span>}
                      {e.recordedLate && <span className="mr-2 text-signal-ink">dicatat terlambat</span>}
                      {e.notes}
                    </td>
                    <td className="px-4 py-2 text-right max-sm:ml-auto max-sm:p-0">
                      {e.eventType !== "reversal" && !e.reversed && (
                        <CanAccess permission={PERMISSIONS.CYLINDER_LOANS_VOID}>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Koreksi catatan ${formatDateId(e.eventDate)}`}
                            // Removing a borrow larger than what is still out would
                            // leave more returned than borrowed.
                            disabled={repaid(e)}
                            title={repaid(e) ? "Sudah dikembalikan. Koreksi pengembaliannya lebih dulu." : undefined}
                            onClick={() => setReversing(e)}
                          >
                            Koreksi
                          </Button>
                        </CanAccess>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-between border-t border-line px-4 py-3 text-xs text-ink-muted">
              <Button size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Sebelumnya</Button>
              <span>Halaman {page}</span>
              <Button size="sm" variant="outline" disabled={!entries.data?.hasNext} onClick={() => setPage(page + 1)}>Berikutnya</Button>
            </div>
          </div>
        )}
      </Panel>

      <RecordLoanDialog
        key={recording ? `${recording.kind}:${recording.prefill?.supplierId ?? ""}:${recording.prefill?.productId ?? ""}` : "closed"}
        open={recording !== null}
        kind={recording?.kind ?? "borrow"}
        balances={open}
        prefill={recording?.prefill}
        onClose={() => setRecording(null)}
      />
      <ReverseLoanDialog key={reversing?.id ?? "none"} entry={reversing} onClose={() => setReversing(null)} />
      <MonthlyStatementDialog key={statementOpen ? "open" : "closed"} open={statementOpen} onClose={() => setStatementOpen(false)} />
    </div>
  );
}
