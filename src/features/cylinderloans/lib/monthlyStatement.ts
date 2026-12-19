import type { LoanEntry } from "@/features/cylinderloans/api/contract";

/** A line of the month's statement: an opening or closing balance, or one entry. */
export type StatementLine =
  | { kind: "opening" | "closing"; supplier: string; product: string; balance: number }
  | {
      kind: "entry";
      supplier: string;
      product: string;
      date: string;
      label: string;
      /** Signed: cylinders borrowed are +, returned are −. */
      change: number;
      balance: number;
      recordedBy?: string;
      recordedAt: string;
      notes?: string;
      status: string;
    };

/**
 * How each entry moved the tally. The wire quantity is always positive and the
 * type names the direction; a correction moves it the opposite way to the entry
 * it undoes, which is why every entry up to the end of the month is needed even
 * when only the month's own are shown.
 */
function signedChange(entry: LoanEntry, byId: Map<string, LoanEntry>): number {
  if (entry.eventType === "borrow") return entry.quantity;
  if (entry.eventType === "return") return -entry.quantity;
  const undone = entry.reversalOfId ? byId.get(entry.reversalOfId) : undefined;
  return undone?.eventType === "borrow" ? -entry.quantity : entry.quantity;
}

function labelFor(entry: LoanEntry, byId: Map<string, LoanEntry>): string {
  if (entry.eventType === "borrow") return "Peminjaman";
  if (entry.eventType === "return") return "Pengembalian";
  const undone = entry.reversalOfId ? byId.get(entry.reversalOfId) : undefined;
  return undone ? `Koreksi (membatalkan ${undone.eventType === "borrow" ? "peminjaman" : "pengembalian"})` : "Koreksi";
}

const order = (a: LoanEntry, b: LoanEntry) =>
  a.eventDate.localeCompare(b.eventDate) || a.createdAt.localeCompare(b.createdAt);

/**
 * One month's statement, line by line per lender and product, with the running
 * balance, so it can be read against the SPBE's own tally.
 *
 * `entries` are every entry up to the end of the month (opening balances are
 * built from the ones before it). The balance is as of the month's end: a
 * correction recorded after it is not in it, though the entry it undid shows
 * as corrected.
 */
export function buildMonthlyStatement(entries: LoanEntry[], month: string): StatementLine[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const correctedOn = new Map(
    entries.filter((e) => e.reversalOfId).map((e) => [e.reversalOfId, e.eventDate.split("-").reverse().join("/")]),
  );
  const pairs = new Map<string, LoanEntry[]>();
  for (const entry of [...entries].sort(order)) {
    const key = `${entry.supplierId}|${entry.productId}`;
    pairs.set(key, [...(pairs.get(key) ?? []), entry]);
  }

  const lines: StatementLine[] = [];
  const sortedPairs = [...pairs.values()].sort(
    (a, b) =>
      (a[0].supplierName ?? "").localeCompare(b[0].supplierName ?? "") ||
      (a[0].productName ?? "").localeCompare(b[0].productName ?? ""),
  );
  for (const rows of sortedPairs) {
    const supplier = rows[0].supplierName ?? "";
    const product = rows[0].productName ?? "";
    const inMonth = rows.filter((e) => e.eventDate.startsWith(month));
    const opening = rows
      .filter((e) => e.eventDate < `${month}-01`)
      .reduce((sum, e) => sum + signedChange(e, byId), 0);
    if (inMonth.length === 0 && opening === 0) continue;

    lines.push({ kind: "opening", supplier, product, balance: opening });
    let balance = opening;
    for (const entry of inMonth) {
      const change = signedChange(entry, byId);
      balance += change;
      lines.push({
        kind: "entry", supplier, product, date: entry.eventDate, label: labelFor(entry, byId),
        change, balance, recordedBy: entry.recordedBy, recordedAt: entry.createdAt, notes: entry.notes,
        status: [entry.reversed ? `dikoreksi ${correctedOn.get(entry.id) ?? "setelah bulan ini"}` : "", entry.recordedLate ? "dicatat terlambat" : ""].filter(Boolean).join(", "),
      });
    }
    lines.push({ kind: "closing", supplier, product, balance });
  }
  return lines;
}
