import type { SIM3LONReconciliationChange } from "../types";

/**
 * What applying a pull changes. A `local_conflict` whose SIM3LON figure stayed
 * the same is a plan someone edited here, not a change from SIM3LON, and it
 * used to be counted as one.
 */
export function sourceChanges(changes: SIM3LONReconciliationChange[]): SIM3LONReconciliationChange[] {
  return changes
    .filter((change) => change.baselineQty !== change.proposedQty)
    .sort((a, b) => a.operationalDate.localeCompare(b.operationalDate));
}

/** Days where the plan here already differs and SIM3LON did not move. */
export function keptDifferences(changes: SIM3LONReconciliationChange[]): number {
  return changes.filter((change) => change.classification !== "unchanged" && change.baselineQty === change.proposedQty).length;
}
