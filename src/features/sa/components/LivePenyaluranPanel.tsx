import { useState, type ReactNode } from "react";
import { reachability, syncStatus } from "../lib/syncStatus";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TextInput } from "@/components/common/Field";
import { Panel, PanelBody, PanelHeader } from "@/components/common/Panel";
import { useDeskMutation } from "@/hooks/useDeskMutation";
import { scopeKey } from "@/lib/scope";
import { formatDateId, formatNumber } from "@/lib/format";
import { outletLabelTitle } from "@/lib/lexicon";
import { getOutletOptions } from "@/features/distribution/api/distributionApi";
import { cn } from "@/lib/utils";
import { applySIM3LON, getLivePenyaluranCandidates, getSIM3LONReconciliation, getSIM3LONSyncHealth, syncLivePenyaluran } from "../api/saApi";
import { buildSIM3LONApplyReview } from "../hooks/useSIM3LONImport";
import { currentJakartaMonth } from "../lib/period";
import { keptDifferences, sourceChanges } from "../lib/sourceChanges";
import type { SIM3LONLiveCandidate } from "../types";

export function LivePenyaluranPanel() {
  const [period, setPeriod] = useState(currentJakartaMonth);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const candidates = useQuery({
    queryKey: [...scopeKey(), "sim3lon-live-sa-candidates", period],
    queryFn: () => getLivePenyaluranCandidates(period),
  });
  // Whether SIM3LON answers at all: a pull that finds nothing new leaves no
  // candidate, so the list alone can't tell "unchanged" from "down".
  const health = useQuery({
    queryKey: [...scopeKey(), "sim3lon-sync-health"],
    queryFn: getSIM3LONSyncHealth,
  });
  const review = useQuery({
    queryKey: [...scopeKey(), "sim3lon-live-sa-review", selectedId],
    queryFn: () => getSIM3LONReconciliation(selectedId!),
    enabled: selectedId !== null,
  });
  const outlets = useQuery({
    queryKey: [...scopeKey(), "outlet-options"],
    queryFn: getOutletOptions,
    enabled: selectedId !== null,
  });
  const outletName = (id: string) => outlets.data?.find((outlet) => outlet.id === id)?.label ?? "—";
  const changed = sourceChanges(review.data?.changes ?? []);
  const kept = keptDifferences(review.data?.changes ?? []);
  const sync = useDeskMutation({
    mutationFn: syncLivePenyaluran,
    errorTitle: "Penyaluran gagal ditarik dari SIM3LON",
    onDone: (candidate) => setSelectedId(candidate.status === "parsed" ? candidate.id : null),
    // A failed pull is news too: the server records it, and the line above
    // should say so without a reload.
    onFail: () => void health.refetch(),
  });
  const apply = useDeskMutation({
    mutationFn: ({ id }: { id: string }) => applySIM3LON(id, buildSIM3LONApplyReview(review.data!)),
    success: "Penyaluran sudah dipakai di SA",
    errorTitle: "Data Penyaluran belum bisa dipakai di SA",
    onDone: () => setSelectedId(null),
  });
  const selected = candidates.data?.find((candidate) => candidate.id === selectedId);
  // Newest first regardless of the server's order: the latest fetch is the one
  // that says what the SA holds now, and older ones are history.
  const [latest, ...older] = [...(candidates.data ?? [])].sort((a, b) => b.fetchedAt.localeCompare(a.fetchedAt));
  const pending = sync.isPending || apply.isPending;
  // Measured against when the list was read, which keeps render pure.
  const status = candidates.data ? syncStatus(candidates.data, candidates.dataUpdatedAt) : undefined;
  const reach = health.data ? reachability(health.data, health.dataUpdatedAt) : undefined;

  return (
    <Panel>
      <PanelHeader title="Tarik Penyaluran dari SIM3LON" hint="Bisa juga lewat tombol Impor SIM3LON (berkas Excel)" />
      <PanelBody className="space-y-4">
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1 text-xs font-medium text-ink" htmlFor="sim3lon-live-period">
            <span>Periode</span>
            <TextInput id="sim3lon-live-period" type="month" value={period} className="w-44"
              onChange={(event) => { setPeriod(event.target.value); setSelectedId(null); setHistoryOpen(false); }} />
          </label>
          <Button size="sm" onClick={() => sync.mutate(period)} disabled={!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || pending}>
            {sync.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            {sync.isPending ? "Menarik Penyaluran…" : "Sinkronkan sekarang"}
          </Button>
        </div>
        <p className="text-xs text-ink-muted">
          Data Penyaluran di SIM3LON menjadi acuan SA. Setiap kali disinkronkan, sistem menyimpan salinan datanya, lalu memperbarui alokasi pangkalan, kuota Base dan Fakultatif, serta target harian untuk sebulan penuh.
        </p>
        {/* What the SA is on, and since when newer data has waited. The
            server applies pulls by itself, so a wait is something to act on;
            past two hours the manager is alerted too (Round 3 R3-1). */}
        {status && (status.appliedFetchedAt || status.waitingSince) && (
          <p role={status.stuck ? "alert" : "status"} className={`text-xs ${status.stuck ? "text-rust-ink" : status.waitingSince ? "text-signal-ink" : "text-ink-muted"}`}>
            {status.appliedFetchedAt
              ? `Dipakai di SA: tarikan ${when(status.appliedFetchedAt)}.`
              : "Belum ada tarikan yang dipakai di SA bulan ini."}
            {status.waitingSince && (
              <>
                {" "}{status.stuck ? "Tertahan" : "Menunggu diterapkan"} sejak {when(status.waitingSince)}
                {status.waitingReason ? `: ${status.waitingReason}` : ""}. Klik Periksa pada tarikan terbaru, selesaikan masalahnya, lalu Terapkan ke SA.
              </>
            )}
          </p>
        )}
        {reach?.failing ? (
          <p role={reach.unreachable ? "alert" : "status"} className={cn("text-xs", reach.unreachable ? "text-rust-ink" : "text-signal-ink")}>
            SIM3LON {reach.what} sejak {when(reach.failingSince!)}
            {reach.lastSuccessAt ? ` (terakhir berhasil ${when(reach.lastSuccessAt)})` : ""}. Data yang sudah dipakai di SA tetap berlaku.
            Sinkronkan lagi nanti; bila berlanjut, hubungi admin sistem.
          </p>
        ) : reach?.lastSuccessAt ? (
          <p className="text-xs text-ink-muted">SIM3LON terakhir menjawab {when(reach.lastSuccessAt)}.</p>
        ) : null}
        {candidates.isPending && <p className="text-xs text-ink-muted">Memuat data Penyaluran…</p>}
        {candidates.isError && <p className="text-xs text-rust-ink">{(candidates.error as Error).message}</p>}
        {candidates.data?.length === 0 && <p className="text-xs text-ink-muted">Belum ada data yang ditarik untuk bulan ini. Klik Sinkronkan sekarang.</p>}
        {latest && (
          <div className="rounded-sm border border-line">
            <CandidateRow candidate={latest} onReview={setSelectedId}>
              {older.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHistoryOpen((open) => !open)}
                  aria-expanded={historyOpen}
                  aria-controls="sim3lon-live-history"
                  className="flex items-center gap-1.5 rounded-sm px-2 py-1 text-2xs text-ink-muted transition-colors hover:bg-panel-raised hover:text-ink"
                >
                  {formatNumber(older.length)} sebelumnya
                  <ChevronDown
                    className={cn("h-3.5 w-3.5 transition-transform duration-200", historyOpen ? "rotate-0" : "-rotate-90")}
                  />
                </button>
              )}
            </CandidateRow>
            {historyOpen && older.length > 0 && (
              <div id="sim3lon-live-history" className="max-h-64 divide-y divide-line overflow-y-auto border-t border-line bg-panel-sunk">
                {older.map((candidate) => (
                  <CandidateRow key={candidate.id} candidate={candidate} onReview={setSelectedId} />
                ))}
              </div>
            )}
          </div>
        )}
        {selectedId && (
          <div className="space-y-3 rounded-sm border border-line bg-panel-sunk p-3">
            <p className="text-xs font-semibold text-ink">Pemeriksaan data Penyaluran</p>
            {review.isPending && <p className="text-xs text-ink-muted">Memeriksa dampaknya pada rencana…</p>}
            {review.isError && <p className="text-xs text-rust-ink">{(review.error as Error).message}</p>}
            {review.data && (
              <>
                <p className="text-xs text-ink-muted">
                  {formatNumber(changed.length)} perubahan harian · {formatNumber(review.data.blockers.length)} masalah
                  {kept > 0 && ` · ${formatNumber(kept)} hari di rencana sudah berbeda dari SIM3LON dan tidak diubah`}
                </p>
                {changed.length > 0 && (
                  <div className="max-h-64 overflow-y-auto rounded-sm border border-line bg-panel">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-line text-left text-2xs text-ink-muted">
                          <th className="px-3 py-2 font-medium">Tanggal</th>
                          <th className="px-3 py-2 font-medium">{outletLabelTitle()}</th>
                          <th className="px-3 py-2 text-right font-medium">Sebelumnya</th>
                          <th className="px-3 py-2 text-right font-medium">SIM3LON</th>
                        </tr>
                      </thead>
                      <tbody>
                        {changed.map((change, index) => (
                          <tr key={`${change.operationalDate}-${change.outletId}-${index}`} className="border-b border-line last:border-0">
                            <td className="whitespace-nowrap px-3 py-1.5 text-ink-muted">{formatDateId(change.operationalDate)}</td>
                            <td className="px-3 py-1.5 text-ink">{outletName(change.outletId)}</td>
                            <td className="data px-3 py-1.5 text-right text-ink-muted">{formatNumber(change.baselineQty)}</td>
                            <td className="data px-3 py-1.5 text-right font-semibold text-ink">{formatNumber(change.proposedQty)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {review.data.blockers.length > 0 && (
                  <ul className="space-y-1 text-xs text-rust-ink">
                    {review.data.blockers.map((blocker, index) => (
                      <li key={`${blocker.code}-${index}`} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{blocker.message}</li>
                    ))}
                  </ul>
                )}
                {review.data.reviewReady && selected?.status === "parsed" && (
                  <Button size="sm" onClick={() => apply.mutate({ id: selectedId })} disabled={pending}>
                    {apply.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                    Terapkan ke SA
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </PanelBody>
    </Panel>
  );
}

function CandidateRow({ candidate, onReview, children }: {
  candidate: SIM3LONLiveCandidate;
  onReview: (id: string) => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
      <div>
        <p className="text-xs font-semibold text-ink">{new Date(candidate.fetchedAt).toLocaleString("id-ID")} · {formatNumber(candidate.outletCount)} pangkalan</p>
        {/* The checksum identifies the stored copy for an audit; it stays on
            hover rather than in the line an operator reads. */}
        <p className="text-2xs text-ink-muted" title={`sha256 ${candidate.checksum}`}>
          {candidate.appliedToSA ? "Sudah dipakai di SA" : candidate.status === "applied" ? "Sudah diganti tarikan yang lebih baru" : "Tersimpan, belum dipakai di SA"}
        </p>
        {candidate.reviewReason && <p className="text-2xs text-signal-ink">{candidate.reviewReason}</p>}
      </div>
      <div className="flex items-center gap-2">
        {candidate.status === "parsed" && (
          <Button size="sm" variant="outline" onClick={() => onReview(candidate.id)}>
            Periksa
          </Button>
        )}
        {children}
      </div>
    </div>
  );
}

function when(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}
