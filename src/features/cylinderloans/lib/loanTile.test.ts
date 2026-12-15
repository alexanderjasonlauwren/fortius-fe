import { describe, expect, it } from "vitest";
import { describeLoanTile } from "./loanTile";

describe("the Beranda tabung tile", () => {
  it("says everything is back in words, not as a bare zero", () => {
    expect(describeLoanTile({ outstanding: 0, openSince: null, daysOpen: 0 })).toEqual({
      value: "0",
      hint: "Semua tabung pinjaman sudah kembali",
      tone: undefined,
    });
  });

  it("names the oldest open day and how long it has been out, and stands out", () => {
    const view = describeLoanTile({ outstanding: 90, openSince: "2026-12-12", daysOpen: 3 });
    expect(view.tone).toBe("signal");
    expect(view.hint).toBe("Paling lama sejak 12 Des 2026 · lewat 3 hari");
  });

  it("does not call a loan made today late", () => {
    const view = describeLoanTile({ outstanding: 200, openSince: "2026-12-15", daysOpen: 0 });
    expect(view.hint).toBe("Dipinjam 15 Des 2026, belum lewat hari ini");
    expect(view.hint).not.toMatch(/lewat \d/);
  });
});
