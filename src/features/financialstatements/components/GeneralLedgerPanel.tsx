import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Panel, PanelHeader, Skeleton } from "@/components/common/Panel";
import { SearchInput, SelectInput } from "@/components/common/Field";
import { Button } from "@/components/ui/button";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useResettableState } from "@/hooks/useResettableState";
import { formatDateId, formatRupiah } from "@/lib/format";
import { scopeKey } from "@/lib/scope";
import { getGeneralLedger } from "../api/financialstatementsApi";
import type { LedgerDirection } from "../api/contract";

export const LEDGER_PAGE_SIZE = 100;

/**
 * Buku Besar for one account: search by journal number, description or the
 * document behind it, and narrow to money in or out. The server does both,
 * so a search covers every line of the period, not only the page on screen,
 * and each line keeps the account's real balance after it.
 */
export function GeneralLedgerPanel({ account, period }: {
  account: { id: string; code: string } | null;
  period: { from: string; to: string };
}) {
  const [search, setSearch] = useState("");
  const [direction, setDirection] = useState<LedgerDirection | "">("");
  const query = useDebouncedValue(search.trim());
  const [offset, setOffset] = useResettableState([account?.id, period.from, period.to, query, direction], () => 0);

  const gl = useQuery({
    queryKey: [...scopeKey(), "financial-statements", "gl", account?.id, period.from, period.to, query, direction, offset],
    queryFn: () => getGeneralLedger({
      accountId: account!.id, from: period.from, to: period.to,
      limit: LEDGER_PAGE_SIZE, offset, search: query || undefined, direction: direction || undefined,
    }),
    enabled: !!account,
    placeholderData: keepPreviousData,
  });
  const page = gl.data;
  const narrowed = !!query || !!direction;
  const lines = page?.lines ?? [];
  const first = page && page.total > 0 ? page.offset + 1 : 0;
  const last = page ? page.offset + lines.length : 0;

  return (
    <Panel>
      <PanelHeader
        title="Buku Besar"
        hint={account
          ? `Akun ${account.code || page?.accountCode || ""}${page?.accountName ? ` ${page.accountName}` : ""}, periode ${formatDateId(period.from)} - ${formatDateId(period.to)}`
          : "Pilih akun dari Laba Rugi atau Neraca"}
        actions={account && (
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="No. jurnal, keterangan, dokumen" className="w-64" />
            <SelectInput aria-label="Arah" value={direction} onChange={(e) => setDirection(e.target.value as LedgerDirection | "")}>
              <option value="">Debit dan kredit</option>
              <option value="in">Debit saja (masuk)</option>
              <option value="out">Kredit saja (keluar)</option>
            </SelectInput>
          </div>
        )}
      />
      {!account ? (
        <p className="p-4 text-sm text-ink-muted">
          Klik salah satu akun pada tab Laba Rugi atau Neraca untuk melihat rinciannya di sini.
        </p>
      ) : gl.isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : gl.isError ? (
        <div role="status" className="p-4 text-sm">
          <p className="font-medium text-ink">Buku besar tidak dapat dimuat.</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => void gl.refetch()}>Coba lagi</Button>
        </div>
      ) : (
        <div className="overflow-x-auto p-4">
          <table className="w-full text-left text-xs" aria-busy={gl.isFetching}>
            <thead>
              <tr className="border-b border-line">
                <th className="pb-2 text-ink-muted">Tanggal</th>
                <th className="pb-2 text-ink-muted">No. Jurnal</th>
                <th className="pb-2 text-ink-muted">Keterangan</th>
                <th className="pb-2 text-right text-ink-muted">Debit</th>
                <th className="pb-2 text-right text-ink-muted">Kredit</th>
                <th className="pb-2 text-right text-ink-muted">Saldo</th>
              </tr>
            </thead>
            <tbody>
              {offset === 0 && (
                <tr className="border-b border-line bg-panel-sunk">
                  <td colSpan={5} className="py-1.5 text-ink-muted">Saldo awal</td>
                  <td className="data py-1.5 text-right text-ink">{formatRupiah(page?.openingBalance ?? 0)}</td>
                </tr>
              )}
              {lines.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-ink-muted">
                    {narrowed ? "Tidak ada transaksi yang cocok pada periode ini." : "Tidak ada transaksi pada periode ini."}
                  </td>
                </tr>
              )}
              {lines.map((l, i) => (
                <tr key={`${l.journalId}-${page!.offset + i}`} className="border-b border-line">
                  <td className="py-1.5 text-ink">{formatDateId(l.date)}</td>
                  <td className="data py-1.5 text-ink-muted">{l.journalNumber}</td>
                  <td className="py-1.5 text-ink-muted">{l.description}</td>
                  <td className="data py-1.5 text-right text-ink">{l.debit ? formatRupiah(l.debit) : ""}</td>
                  <td className="data py-1.5 text-right text-ink">{l.credit ? formatRupiah(l.credit) : ""}</td>
                  <td className="data py-1.5 text-right font-semibold text-ink">{formatRupiah(l.balance)}</td>
                </tr>
              ))}
            </tbody>
            {page && page.total > 0 && (
              <tfoot>
                <tr className="border-t-2 border-line">
                  <td colSpan={3} className="py-2 font-semibold text-ink">
                    {narrowed ? `Jumlah ${page.total.toLocaleString("id-ID")} transaksi yang cocok` : "Jumlah periode ini"}
                  </td>
                  <td className="data py-2 text-right font-semibold text-ink">{formatRupiah(page.totalDebit)}</td>
                  <td className="data py-2 text-right font-semibold text-ink">{formatRupiah(page.totalCredit)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
          {narrowed && lines.length > 0 && (
            <p className="mt-2 text-xs text-ink-muted">Saldo tiap baris tetap saldo akun setelah transaksi itu, termasuk transaksi yang tidak ditampilkan.</p>
          )}
          {page && page.total > page.limit && (
            <div className="mt-3 flex items-center justify-end gap-2 text-xs text-ink-muted">
              <span className="data">Baris {first.toLocaleString("id-ID")}–{last.toLocaleString("id-ID")} dari {page.total.toLocaleString("id-ID")}</span>
              <Button variant="outline" size="sm" disabled={offset === 0 || gl.isFetching}
                onClick={() => setOffset(Math.max(0, offset - LEDGER_PAGE_SIZE))} aria-label="Halaman sebelumnya">
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <Button variant="outline" size="sm" disabled={last >= page.total || gl.isFetching}
                onClick={() => setOffset(offset + LEDGER_PAGE_SIZE)} aria-label="Halaman berikutnya">
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}
