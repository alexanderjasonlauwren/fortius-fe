import type { MonitoringRow } from "../types";

export type StopState = "done" | "next" | "pending";

export interface RoundStop {
  outletId: string;
  /** 1-based position in the round. Only meaningful when `numbered` is true. */
  order: number;
  state: StopState;
  row: MonitoringRow;
}

export interface RoundSequence {
  /** Stops in planned order. */
  stops: RoundStop[];
  byOutlet: Map<string, RoundStop>;
  /**
   * True when no outlet is visited on two different rits — i.e. one round.
   * Widen the board to seven days and a driver accumulates repeat visits, at
   * which point the ordinals stop describing anything a truck actually drives.
   */
  isSingleRound: boolean;
  /** Whether stop numbers should be shown at all. */
  numbered: boolean;
  doneCount: number;
}

const EMPTY: RoundSequence = {
  stops: [],
  byOutlet: new Map(),
  isSingleRound: false,
  numbered: false,
  doneCount: 0,
};

/**
 * The focused driver's round, as an ordered sequence of outlets.
 *
 * Built from the surat jalan rather than from the assignment: assignment.stops
 * is bare coordinates with no identity, and the sequence has to span the stops
 * already served as well as the ones still to come.
 *
 * Shared by the map and the stop list so the two can never disagree about what
 * order the round is in or which stop is next.
 */
export function buildRoundSequence(
  rows: MonitoringRow[],
  driverId: string | null,
  nextOutletId: string | undefined,
): RoundSequence {
  if (!driverId) return EMPTY;

  // Sorted by urutan, the stop's actual position in the round -- not
  // jamRencana, which the real service leaves empty (the plan carries a
  // position, not a clock time). Sorting by an empty string is a no-op that
  // only ever "worked" because Array.sort is stable and the rows happened to
  // arrive in sequence order already.
  const mine = rows
    .filter((r) => r.driverId === driverId)
    .sort((a, b) => a.urutan - b.urutan);

  if (mine.length === 0) return EMPTY;

  // A mid-rit top-up puts a pangkalan on the rit twice; only its first visit
  // still to be made is the one being driven to.
  const next = mine.findIndex((row) => row.status !== "Selesai" && row.outletId === nextOutletId);
  const stops: RoundStop[] = mine.map((row, i) => ({
    outletId: row.outletId,
    order: i + 1,
    state: row.status === "Selesai" ? "done" : i === next ? "next" : "pending",
    row,
  }));

  // Keyed by outlet, so a repeat visit overwrites: the newest state for an
  // outlet is the one worth putting on a map pin.
  const byOutlet = new Map(stops.map((s) => [s.outletId, s]));

  // The same outlet on two rits means the window is several rounds stacked
  // together, and the ordinals collide on whichever visit was written last.
  const isSingleRound = stops.every((s) => byOutlet.get(s.outletId)?.row.tripId === s.row.tripId);

  return {
    stops,
    byOutlet,
    isSingleRound,
    numbered: isSingleRound && stops.length <= 12,
    doneCount: stops.filter((s) => s.state === "done").length,
  };
}
