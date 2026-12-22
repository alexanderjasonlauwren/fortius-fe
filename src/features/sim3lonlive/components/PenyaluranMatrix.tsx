import { cn } from "@/lib/utils";
import type { MatrixDayCell, MatrixSection } from "../api/contract";
import { formatNumber } from "@/lib/format";

/**
 * The pangkalan x day distribution grid, reflecting SIM3LON's own layout:
 * one row per pangkalan, a cell per day of the month, then the period totals.
 *
 * dayFlag === 1 marks Sundays in SIM3LON's date headers (separate from
 * Fakultatif allocations, which live on the Status=2 matrix).
 */
function cellClass(cell: MatrixDayCell, isFakultatifMatrix: boolean): string {
  if (cell.qty > 0) {
    return isFakultatifMatrix
      ? "bg-signal-soft font-semibold text-signal-ink"
      : "bg-pine-soft font-semibold text-pine-ink";
  }
  if (cell.dayFlag === 1 || cell.fakultatif === true) return "bg-panel-sunk text-ink-muted/60";
  return "text-ink-muted/40";
}

export function PenyaluranMatrix({ section }: { section: MatrixSection }) {
  const isFakultatifMatrix = section.kind === "fakultatif_matrix";
  if (section.rows.length === 0) {
    return (
      <p className="p-5 text-sm text-ink-muted">
        {isFakultatifMatrix
          ? "Belum ada alokasi Fakultatif pada periode ini."
          : "Belum ada data untuk periode ini."}
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-line text-ink-muted">
            <th className="sticky left-0 z-10 bg-panel px-3 py-2 text-left font-semibold">
              Pangkalan
            </th>
            <th className="px-2 py-2 text-right font-semibold">Alokasi</th>
            {section.days.map((d) => (
              <th
                key={d.day}
                className={cn(
                  "data px-1.5 py-2 text-center font-medium",
                  (d.dayFlag === 1 || d.fakultatif === true) && "text-rust-ink",
                )}
                title={d.dayFlag === 1 || d.fakultatif === true ? "Hari Minggu" : undefined}
              >
                {String(d.day).padStart(2, "0")}
              </th>
            ))}
            <th className="px-2 py-2 text-right font-semibold">
              {isFakultatifMatrix ? "Total Fakultatif" : "Total"}
            </th>
            {!isFakultatifMatrix && (
              <th className="px-2 py-2 text-right font-semibold">Sisa</th>
            )}
          </tr>
        </thead>
        <tbody>
          {section.rows.map((row) => (
            <tr key={row.idRegistrasi} className="border-b border-line/60 hover:bg-panel-sunk/50">
              <td className="sticky left-0 z-10 bg-panel px-3 py-1.5">
                <div className="max-w-[16rem] truncate font-medium text-ink" title={row.namaPangkalan}>
                  {row.namaPangkalan}
                </div>
                <div className="data text-2xs text-ink-muted">{row.idRegistrasi}</div>
              </td>
              <td className="data px-2 py-1.5 text-right text-ink-muted">
                {formatNumber(row.alokasi)}
              </td>
              {row.days.map((cell) => (
                <td
                  key={cell.day}
                  className={cn("data px-1.5 py-1.5 text-center", cellClass(cell, isFakultatifMatrix))}
                >
                  {cell.qty > 0 ? cell.qty : cell.dayFlag === 1 || cell.fakultatif === true ? "·" : ""}
                </td>
              ))}
              <td className="data px-2 py-1.5 text-right font-semibold text-ink">
                {formatNumber(isFakultatifMatrix ? row.totalFakultatif : (row.grandTotal ?? 0))}
              </td>
              {!isFakultatifMatrix && (
                <td className="data px-2 py-1.5 text-right text-ink-muted">
                  {formatNumber(row.sisaAlokasi ?? 0)}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
