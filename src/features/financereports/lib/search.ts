import type { Report, ReportRow } from "../api/contract";

const SUMMABLE = new Set(["money", "number"]);

/**
 * The rows a search box keeps: the detail lines whose text mentions the term,
 * each under the section it sits in, and -- when every line found is at one
 * level, so none is another's subtotal -- a "Jumlah yang cocok" row adding up
 * their money and quantities. The report's own subtotals and totals are left
 * out: they add up every line, not the ones on screen.
 */
export function searchReportRows(report: Report, term: string): { rows: ReportRow[]; matched: number } {
  const needle = term.trim().toLocaleLowerCase("id-ID");
  if (!needle) return { rows: report.rows, matched: report.rows.filter((r) => r.kind === "line").length };

  const textKeys = report.columns.filter((c) => c.kind === "text").map((c) => c.key);
  const rows: ReportRow[] = [];
  const found: ReportRow[] = [];
  let section: ReportRow | undefined;
  let sectionShown = false;
  for (const row of report.rows) {
    if (row.kind === "section") {
      section = row;
      sectionShown = false;
      continue;
    }
    if (row.kind !== "line") continue;
    const hit = textKeys.some((k) => String(row.cells[k] ?? "").toLocaleLowerCase("id-ID").includes(needle));
    if (!hit) continue;
    if (section && !sectionShown) {
      rows.push(section);
      sectionShown = true;
    }
    rows.push(row);
    found.push(row);
  }

  if (found.length > 1 && found.every((r) => r.level === found[0].level)) {
    const cells: ReportRow["cells"] = {};
    for (const c of report.columns) {
      if (SUMMABLE.has(c.kind)) cells[c.key] = found.reduce((sum, r) => sum + (Number(r.cells[c.key]) || 0), 0);
    }
    const label = report.columns.find((c) => c.kind === "text");
    if (label) cells[label.key] = "Jumlah yang cocok";
    rows.push({ kind: "total", level: 0, cells });
  }
  return { rows, matched: found.length };
}
