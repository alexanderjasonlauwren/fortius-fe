/**
 * The report is read by product and month, so it holds both kinds. An
 * agreement's page shows only the differences its own kind produced.
 */
export function variancesForAgreement<T extends { sourceKind?: "normal" | "fakultatif" }>(
  rows: T[],
  agreementType: string,
): T[] {
  const kind = agreementType === "fakultatif" ? "fakultatif" : "normal";
  return rows.filter((row) => (row.sourceKind ?? "normal") === kind);
}
