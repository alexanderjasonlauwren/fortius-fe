import { describe, expect, it } from "vitest";
import { variancesForAgreement } from "./agreementVariances";

describe("variancesForAgreement", () => {
  const rows = [
    { sourceKind: "normal" as const, date: "2026-12-03" },
    { sourceKind: "fakultatif" as const, date: "2026-12-11" },
    { date: "2026-12-04" },
  ];

  it("keeps Base differences off the Fakultatif agreement", () => {
    expect(variancesForAgreement(rows, "fakultatif").map((r) => r.date)).toEqual(["2026-12-11"]);
  });

  it("keeps Fakultatif differences off the Base agreement", () => {
    expect(variancesForAgreement(rows, "base").map((r) => r.date)).toEqual(["2026-12-03", "2026-12-04"]);
  });
});
