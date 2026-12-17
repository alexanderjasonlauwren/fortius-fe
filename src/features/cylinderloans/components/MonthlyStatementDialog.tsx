/**
 * Rekap bulanan: the month's entries, line by line per lender and product, with
 * the running balance, as a spreadsheet to read against the SPBE's own tally.
 * The client's reason for the whole feature is that the two counts must match.
 */
import { useState } from "react";
import { getLoanEntriesThrough } from "@/features/cylinderloans/api/cylinderLoanApi";
import { buildMonthlyStatement, type StatementLine } from "@/features/cylinderloans/lib/monthlyStatement";
import { useDeskMutation } from "@/hooks/useDeskMutation";
import { Field, TextInput } from "@/components/common/Field";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { exportExcel } from "@/lib/export";

/** "2026-12", the browser's own month. */
function thisMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** The last day of "YYYY-MM", as an ISO date. */
function lastDayOf(month: string): string {
  const [year, mon] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(year, mon, 0)).getUTCDate()).padStart(2, "0")}`;
}

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export function MonthlyStatementDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [month, setMonth] = useState(thisMonth);

  const download = useDeskMutation({
    mutationFn: async () => {
      const { entries, truncated } = await getLoanEntriesThrough(lastDayOf(month));
      // A balance built from part of the history would be wrong without saying so.
      if (truncated) {
        throw new Error("Riwayat terlalu panjang untuk dirangkum sekaligus. Hubungi admin sistem.");
      }
      const lines = buildMonthlyStatement(entries, month);
      exportExcel(
        `pinjaman-tabung-${month}`,
        "Pinjaman Tabung",
        [
          { header: "Pemberi", value: (l: StatementLine) => l.supplier, width: 24 },
          { header: "Produk", value: (l: StatementLine) => l.product, width: 22 },
          // Local midnight, so the cell is that calendar day in any zone.
          { header: "Tanggal", value: (l: StatementLine) => (l.kind === "entry" ? new Date(`${l.date}T00:00`) : null), type: "date", width: 12 },
          {
            header: "Keterangan",
            value: (l: StatementLine) =>
              l.kind === "entry" ? l.label : l.kind === "opening" ? "Saldo awal" : "Saldo akhir",
            width: 30,
          },
          // + borrowed, − returned: the same signs the balance moves by.
          { header: "Jumlah (+pinjam / −kembali)", value: (l: StatementLine) => (l.kind === "entry" ? l.change : null), type: "number", width: 16 },
          { header: "Saldo", value: (l: StatementLine) => l.balance, type: "number", width: 12 },
          { header: "Dicatat oleh", value: (l: StatementLine) => (l.kind === "entry" ? l.recordedBy : ""), width: 20 },
          { header: "Catatan", value: (l: StatementLine) => (l.kind === "entry" ? l.notes : ""), width: 30 },
          { header: "Status", value: (l: StatementLine) => (l.kind === "entry" ? l.status : ""), width: 22 },
        ],
        lines,
      );
      return lines.length;
    },
    errorTitle: "Rekap gagal dibuat",
    success: (count: number) =>
      count === 0
        ? { title: "Tidak ada pinjaman", description: "Tidak ada catatan pada bulan itu dan tidak ada sisa dari bulan sebelumnya." }
        : { title: "Rekap diunduh" },
    onDone: onClose,
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rekap bulanan</DialogTitle>
          <DialogDescription>
            Semua pinjam, kembali, dan koreksi dalam satu bulan, dengan saldo berjalan per pemberi dan produk.
            Cocokkan dengan catatan SPBE; selisihnya yang perlu ditelusuri.
          </DialogDescription>
        </DialogHeader>
        <Field label="Bulan" htmlFor="loan-statement-month">
          <TextInput
            id="loan-statement-month"
            type="month"
            max={thisMonth()}
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Batal</Button>
          <Button
            disabled={!MONTH_PATTERN.test(month) || download.isPending}
            onClick={() => download.mutate(undefined as never)}
          >
            Unduh Excel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
