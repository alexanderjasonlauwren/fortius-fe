import { describe, expect, it } from "vitest";
import type { SIM3LONReconciliationChange } from "../types";
import { keptDifferences, sourceChanges } from "./sourceChanges";

const change = (over: Partial<SIM3LONReconciliationChange>): SIM3LONReconciliationChange => ({
  outletId: "o1", productId: "p1", operationalDate: "2026-12-11", baselineQty: 0, currentQty: null,
  proposedQty: 0, classification: "unchanged", nonDraftDiscrepancy: false, crewAssignmentAffected: false, ...over,
});

describe("what a SIM3LON pull changes", () => {
  const changes = [
    change({ operationalDate: "2026-12-21", baselineQty: 40, proposedQty: 40, currentQty: 50, classification: "local_conflict" }),
    change({ operationalDate: "2026-12-12", baselineQty: 30, proposedQty: 0, classification: "removed" }),
    change({ operationalDate: "2026-12-11", proposedQty: 40, classification: "increase" }),
    change({}),
  ];
  it("lists only days whose SIM3LON figure moved, oldest first", () => {
    expect(sourceChanges(changes).map((c) => c.operationalDate)).toEqual(["2026-12-11", "2026-12-12"]);
  });
  it("counts plans that already differ apart from the changes", () => {
    expect(keptDifferences(changes)).toBe(1);
  });
});
