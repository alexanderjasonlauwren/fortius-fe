import { describe, expect, it } from "vitest";
import type { LoanEntry } from "@/features/cylinderloans/api/contract";
import { buildMonthlyStatement, type StatementLine } from "./monthlyStatement";

let n = 0;
function entry(overrides: Partial<LoanEntry>): LoanEntry {
  n += 1;
  return {
    id: `e${n}`,
    eventType: "borrow",
    quantity: 100,
    eventDate: "2026-12-10",
    supplierId: "spbe",
    supplierName: "SPBE Salatiga",
    productId: "lpg3",
    productName: "LPG 3 kg",
    reversed: false,
    recordedLate: false,
    // Ordered by creation, which is how a day's entries are told apart.
    createdAt: `2026-12-10T08:${String(n).padStart(2, "0")}:00+07:00`,
    ...overrides,
  };
}

const entries = (lines: StatementLine[]) => lines.filter((l): l is Extract<StatementLine, { kind: "entry" }> => l.kind === "entry");

describe("the monthly statement", () => {
  it("opens with what was out before the month, and carries the running balance to the close", () => {
    const lines = buildMonthlyStatement(
      [
        entry({ eventDate: "2026-11-28", quantity: 90 }),
        entry({ eventDate: "2026-11-29", eventType: "return", quantity: 30 }),
        entry({ eventDate: "2026-12-02", quantity: 200 }),
        entry({ eventDate: "2026-12-02", eventType: "return", quantity: 150 }),
      ],
      "2026-12",
    );

    expect(lines[0]).toMatchObject({ kind: "opening", balance: 60 });
    expect(entries(lines).map((l) => [l.label, l.change, l.balance])).toEqual([
      ["Peminjaman", 200, 260],
      ["Pengembalian", -150, 110],
    ]);
    expect(lines[lines.length - 1]).toMatchObject({ kind: "closing", balance: 110 });
  });

  // A correction moves the tally the opposite way to what it undoes, and the
  // wire quantity alone cannot say which way that is.
  it("treats a correction as the opposite of the entry it undoes", () => {
    // Created in the order a real day would record them.
    const first = entry({ quantity: 100 });
    const mistaken = entry({ eventType: "borrow", quantity: 40, reversed: true });
    const mistakenUndo = entry({ eventType: "reversal", quantity: 40, reversalOfId: mistaken.id });
    const wrongReturn = entry({ eventType: "return", quantity: 25, reversed: true });
    const wrongReturnUndo = entry({ eventType: "reversal", quantity: 25, reversalOfId: wrongReturn.id });
    const lines = buildMonthlyStatement(
      [
        first,
        mistaken,
        mistakenUndo,
        wrongReturn,
        wrongReturnUndo,
      ],
      "2026-12",
    );

    expect(entries(lines).map((l) => [l.label, l.change])).toEqual([
      ["Peminjaman", 100],
      ["Peminjaman", 40],
      ["Koreksi (membatalkan peminjaman)", -40],
      ["Pengembalian", -25],
      ["Koreksi (membatalkan pengembalian)", 25],
    ]);
    expect(lines[lines.length - 1]).toMatchObject({ kind: "closing", balance: 100 });
    expect(entries(lines).filter((l) => l.status.startsWith("dikoreksi"))).toHaveLength(2);
  });

  // The correction is dated when it was made, often a month after the entry.
  it("says when a corrected entry was corrected, or that it was after this month", () => {
    const fixed = entry({ eventDate: "2026-12-02", reversed: true });
    const later = entry({ eventDate: "2026-12-03", reversed: true });
    const undo = entry({ eventDate: "2026-12-09", eventType: "reversal", reversalOfId: fixed.id });

    const status = entries(buildMonthlyStatement([fixed, later, undo], "2026-12")).map((l) => l.status);

    expect(status).toEqual(["dikoreksi 09/12/2026", "dikoreksi setelah bulan ini", ""]);
  });

  it("keeps each lender and product on its own balance", () => {
    const lines = buildMonthlyStatement(
      [
        entry({ quantity: 50 }),
        entry({ productId: "lpg12", productName: "LPG 12 kg", quantity: 7 }),
        entry({ supplierId: "other", supplierName: "SPBE Ungaran", quantity: 11 }),
      ],
      "2026-12",
    );
    const closings = lines.filter((l) => l.kind === "closing").map((l) => [l.supplier, l.product, l.balance]);
    expect(closings).toEqual([
      ["SPBE Salatiga", "LPG 12 kg", 7],
      ["SPBE Salatiga", "LPG 3 kg", 50],
      ["SPBE Ungaran", "LPG 3 kg", 11],
    ]);
  });

  it("leaves out a pair with nothing out and nothing this month, but shows one still out", () => {
    const lines = buildMonthlyStatement(
      [
        entry({ productId: "settled", productName: "Selesai", eventDate: "2026-10-01", quantity: 10 }),
        entry({ productId: "settled", productName: "Selesai", eventDate: "2026-10-02", eventType: "return", quantity: 10 }),
        entry({ productId: "owed", productName: "Masih ada", eventDate: "2026-10-01", quantity: 5 }),
      ],
      "2026-12",
    );
    expect(lines.map((l) => [l.product, l.kind, l.balance])).toEqual([
      ["Masih ada", "opening", 5],
      ["Masih ada", "closing", 5],
    ]);
  });

  it("says when an entry was reported late", () => {
    const lines = buildMonthlyStatement([entry({ recordedLate: true })], "2026-12");
    expect(entries(lines)[0].status).toBe("dicatat terlambat");
  });
});
