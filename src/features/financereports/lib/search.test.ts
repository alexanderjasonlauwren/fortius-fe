import { describe, expect, it } from "vitest";
import type { Report } from "../api/contract";
import { searchReportRows } from "./search";

const aging: Report = {
  key: "ar_aging", title: "Umur Piutang", period: { asOf: "2026-11-30" }, company: { legalName: "PT" },
  columns: [
    { key: "label", label: "Pangkalan", kind: "text" },
    { key: "current", label: "Belum jatuh tempo", kind: "money" },
    { key: "overdue", label: "Lewat", kind: "money" },
  ],
  rows: [
    { kind: "section", level: 0, cells: { label: "Salatiga" } },
    { kind: "line", level: 1, cells: { label: "AYU AFIDA ILMI", current: 388000, overdue: 0 } },
    { kind: "line", level: 1, cells: { label: "RAHAYU UTAMI", current: 0, overdue: 776000 } },
    { kind: "line", level: 1, cells: { label: "BUDI", current: 100, overdue: 0 } },
    { kind: "subtotal", level: 0, cells: { label: "Jumlah Salatiga", current: 388100, overdue: 776000 } },
    { kind: "total", level: 0, cells: { label: "Jumlah", current: 388100, overdue: 776000 } },
  ],
  checks: [], notes: [],
};

describe("searchReportRows", () => {
  it("keeps every row when there is nothing to search for", () => {
    expect(searchReportRows(aging, "  ").rows).toBe(aging.rows);
  });

  it("keeps the matching lines under their section, case-insensitively, and adds up only them", () => {
    const { rows, matched } = searchReportRows(aging, "ayu");
    expect(matched).toBe(2);
    expect(rows.map((r) => r.cells.label)).toEqual(["Salatiga", "AYU AFIDA ILMI", "RAHAYU UTAMI", "Jumlah yang cocok"]);
    expect(rows[rows.length - 1].cells).toMatchObject({ current: 388000, overdue: 776000 });
  });

  it("drops the report's own subtotals and totals, which count lines not shown", () => {
    const { rows } = searchReportRows(aging, "budi");
    expect(rows.map((r) => r.cells.label)).toEqual(["Salatiga", "BUDI"]);
  });

  it("adds no total over lines at different levels, where one may be the other's subtotal", () => {
    const tree: Report = { ...aging, rows: [
      { kind: "line", level: 0, cells: { label: "112 Bank", current: 500 } },
      { kind: "line", level: 1, cells: { label: "112.01 Bank BNI", current: 500 } },
    ] };
    expect(searchReportRows(tree, "bank").rows.map((r) => r.kind)).toEqual(["line", "line"]);
  });

  it("finds nothing without failing", () => {
    expect(searchReportRows(aging, "zzz")).toEqual({ rows: [], matched: 0 });
  });
});
