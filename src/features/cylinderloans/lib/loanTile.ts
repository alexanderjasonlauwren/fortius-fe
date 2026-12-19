import { formatDateId } from "@/lib/format";

export interface LoanTileFigures {
  outstanding: number;
  openSince: string | null;
  daysOpen: number;
}

export interface LoanTileView {
  value: string;
  hint: string;
  /** Signal once something is out, so the tile stands out only when it matters. */
  tone: "signal" | undefined;
}

/**
 * What Beranda's "Tabung belum kembali" tile says. Nothing out is said in so
 * many words rather than as a bare 0, which would read as "not measured".
 */
export function describeLoanTile({ outstanding, openSince, daysOpen }: LoanTileFigures): LoanTileView {
  if (outstanding <= 0) {
    return { value: "0", hint: "Semua tabung pinjaman sudah kembali", tone: undefined };
  }
  const since = openSince ? formatDateId(openSince) : null;
  const hint =
    daysOpen >= 1 && since
      ? `Paling lama sejak ${since} · lewat ${daysOpen} hari`
      : since
        ? `Dipinjam ${since}, belum lewat hari ini`
        : "Belum dikembalikan";
  return { value: String(outstanding), hint, tone: "signal" };
}
