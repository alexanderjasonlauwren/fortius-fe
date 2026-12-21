import { describe, expect, it } from "vitest";
import { saForDate } from "./saForDate";

const sa = (id: string, agreementType: string, periodStart: string, periodEnd: string, disabled = false) =>
  ({ id, label: id, agreementType, periodStart, periodEnd, disabled });
const options = [
  sa("dec-base", "base", "2026-12-01", "2026-12-31"),
  sa("dec-fak", "fakultatif", "2026-12-01", "2026-12-31"),
  sa("nov-fak", "fakultatif", "2026-11-01", "2026-11-30"),
  sa("nov-base", "base", "2026-11-01", "2026-11-30"),
  sa("oct-base", "base", "2026-10-01", "2026-10-31", true),
];

describe("saForDate", () => {
  it("moves to the same kind of agreement for the month picked", () => {
    expect(saForDate(options, "dec-base", "2026-11-17")).toBe("nov-base");
    expect(saForDate(options, "dec-fak", "2026-11-30")).toBe("nov-fak");
  });

  it("keeps the choice when it covers the date, or nothing better does", () => {
    expect(saForDate(options, "dec-base", "2026-12-31")).toBe("dec-base");
    expect(saForDate(options, "dec-base", "2026-10-05")).toBe("dec-base");
    expect(saForDate(options, "dec-base", "")).toBe("dec-base");
    expect(saForDate(options, "", "2026-11-17")).toBe("");
  });
});
