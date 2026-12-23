import { describe, expect, it } from "vitest";
import type { MonitoringRow } from "../types";
import { buildRoundSequence } from "./roundSequence";

function stop(urutan: number, outletId: string, tripId = "rit-1", status: MonitoringRow["status"] = "Antrean") {
  return { id: `${tripId}:${urutan}`, driverId: "d1", outletId, tripId, urutan, status } as MonitoringRow;
}

describe("buildRoundSequence", () => {
  // A mid-rit top-up is a second stop at a pangkalan already on the rit.
  it("marks one stop as next when a pangkalan is on the rit twice", () => {
    const round = buildRoundSequence(
      [stop(1, "a", "rit-1", "Selesai"), stop(2, "b"), stop(3, "a"), stop(4, "a")], "d1", "a");

    expect(round.stops.map((s) => s.state)).toEqual(["done", "pending", "next", "pending"]);
    expect(round.isSingleRound).toBe(true);
    expect(round.numbered).toBe(true);
  });

  it("still calls it several rounds when a pangkalan is visited on two rits", () => {
    const round = buildRoundSequence([stop(1, "a", "rit-1"), stop(1, "a", "rit-2")], "d1", "a");

    expect(round.isSingleRound).toBe(false);
  });
});
