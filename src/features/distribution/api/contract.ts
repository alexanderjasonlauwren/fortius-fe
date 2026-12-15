/**
 * What every distribution planning adapter must provide.
 *
 * The domain shape screens read; the HTTP adapter maps the wire onto it.
 *
 * **Adapters return domain types.** The wire shape never escapes the HTTP
 * adapter — mapping there keeps every component unaware of the wire.
 */
import type {
  AssignmentSuggestion,
  DistributionPlan,
  DistributionMonthGrid,
  DistributionPaymentBoard,
  DriverOption,
  LateSourcePlanInput,
  PlanOption,
  PlanRow,
  SAOutletPlanRow,
  UnplannedFakultatifDay,
  VehicleOption,
} from "../types";

/**
 * One crewed run being committed: who drives, what they drive, and the stops in
 * order.
 *
 * The vehicle is not optional. `dispatch_trips.vehicle_id` and
 * `deliveries.vehicle_id` are both NOT NULL — the service will not record a run
 * without a truck, and the delivery it later produces names the truck that
 * carried it.
 */
export interface TripAssignment {
  driverId: string;
  vehicleId: string;
  /** The kernet riding beside the driver; absent for a run taken alone. */
  kernetId?: string;
  tripNo: number;
  stops: { outletId: string; sequenceNo: number }[];
  /**
   * When this run leaves the pool, "HH:MM". Optional -- a board can be saved
   * and dispatched with no schedule at all, same as before this existed.
   */
  berangkat?: string;
}

/** What a stop can be loaded with. */
export interface ProductOption {
  id: string;
  label: string;
  satuan: string;
}

/**
 * Names a second, distinct approver for one outlet a trip cannot otherwise
 * dispatch to — D3 A-Step 2/3's dual-control credit-limit override.
 *
 * One entry per breached outlet. In practice a dispatch attempt only ever
 * names the first unresolved breach it finds, so a caller supplies exactly
 * one and retries as many times as a trip carries breached stops.
 */
export interface CreditOverrideInput {
  outletId: string;
  secondApproverId: string;
  reason: string;
}

/** Someone the dispatch accepts as a credit override's second approver. */
export interface CreditApprover {
  id: string;
  nama: string;
  username: string;
}

/** What a dispatch attempt actually issued. */
export interface DispatchResult {
  /** How many surat jalan this run produced — one per stop. */
  issued: number;
  /**
   * What the dispatcher should know but that did not stop the truck — a
   * product's stock gone below zero (Round 1 G13). Finance is told too.
   */
  warnings: string[];
}

/** One change recorded against a plan or one of its runs (GET .../history). */
export interface PlanHistoryEvent {
  at: string;
  /** Username, or "" when no one was signed in. */
  user: string;
  event: "plan_updated" | "plan_confirmed" | "plan_cancelled" | "crew_assigned" | "trip_closed";
  /** False when the server refused the request -- an attempt is history too. */
  succeeded: boolean;
  statusCode: number;
  /** Set when the change was to one of the plan's runs. */
  tripId?: string;
}

export interface DistributionApi {
  getPlanList(): Promise<DistributionPlan[]>;
  /** Who changed this plan and its runs, newest first, from the audit trail. */
  getPlanHistory(planId: string): Promise<PlanHistoryEvent[]>;
  getPlan(planId: string): Promise<DistributionPlan>;
  getPlanDetail(planId: string): Promise<PlanRow[]>;
  getMonthlyGrid(month: string): Promise<DistributionMonthGrid>;
  getPaymentBoard(date: string): Promise<DistributionPaymentBoard>;

  /**
   * Opens a plan for a day.
   *
   * `saId` is the agreement its stops will draw on. The service records the
   * agreement per stop rather than per plan — one plan can legitimately spend a
   * base SA and a doping SA — so this choice is the default
   * applied to each stop as it is added, not a field stored on the plan. A plan
   * saved with no stops therefore does not remember it; see
   * `docs/technical-gaps.md`.
   */
  createPlan(input: { tanggal: string; saId: string }): Promise<DistributionPlan>;
  createSourcePlan(input: {
    batchId: string;
    tanggal: string;
    sourceKind?: "normal" | "fakultatif";
    notes?: string;
  }): Promise<DistributionPlan>;
  recordLateSourcePlan(input: LateSourcePlanInput): Promise<DistributionPlan>;
  getUnplannedFakultatif(month?: string): Promise<UnplannedFakultatifDay[]>;

  /**
   * Saves the plan's stops.
   *
   * `version` is the value the caller last read. The service refuses a save
   * built against a stale one with 409, rather than overwriting whatever
   * another planner committed in between — so the caller must pass what it
   * read, not what it wishes were true.
   */
  saveDraft(planId: string, rows: PlanRow[], version: number): Promise<DistributionPlan>;
  confirmPlan(planId: string, version: number): Promise<DistributionPlan>;
  cancelDistributionPlan(planId: string, version: number): Promise<void>;

  /* ── option lists for the planner ────────────────────────────────────── */
  getOutletOptions(): Promise<PlanOption[]>;
  getProductOptions(): Promise<ProductOption[]>;
  /**
   * The product(s) the given Schedule Agreement is actually for.
   *
   * A new stop should default to what its own plan's SA was imported for, not
   * the alphabetically-first entry of the whole catalogue -- which is what
   * `getProductOptions()` returns and is unrelated to any agreement. Empty
   * for an SA typed by hand with no product quota recorded yet.
   */
  getSAProductOptions(saId: string): Promise<ProductOption[]>;
  getDriverOptions(planId?: string): Promise<DriverOption[]>;
  /** Kernets at the branch, for the seat beside a run's driver. */
  getKernetOptions(): Promise<PlanOption[]>;
  /** The trucks a run can be put on. Capacity lives here, not on the driver. */
  getVehicleOptions(): Promise<VehicleOption[]>;
  getActiveSaOptions(): Promise<PlanOption[]>;

  /**
   * What the agreement's own SIM3LON import says each outlet should receive
   * on this date -- the data a new plan's stops should be pre-filled from.
   * Empty for an SA typed by hand, or a date its import never covered.
   */
  getSAOutletPlan(saId: string, tanggal: string): Promise<SAOutletPlanRow[]>;

  /**
   * Proposes how to pack the plan's stops onto trips.
   *
   * Writes nothing: it is a proposal a planner accepts or ignores, which is why
   * the service guards it with a read permission rather than a write one.
   *
   * The two adapters differ here, and the `dasar` line is where they say so.
   * The browser packer has no outlet coordinates, so it can propose which stops
   * share a truck and never what order to drive them in; the service can do
   * both. Printing what the proposal rests on beats asserting a quality neither
   * adapter promised.
   */
  suggestAssignment(planId: string): Promise<AssignmentSuggestion>;

  /**
   * Commits the board: which driver, which truck, which stops in which order.
   *
   * Separate from `saveDraft` because the two write different things. A draft is
   * the plan's stops and the quota they draw; an assignment is the runs those
   * stops ride on, and the service keeps them in different tables with different
   * permissions. Saving the stops and forgetting the crew is what left the
   * console able to plan a day and unable to dispatch it.
   *
   * `version` is the plan version returned by the immediately preceding draft
   * save. The service refuses stale or non-draft assignments before replacing
   * any existing runs.
   */
  applyAssignment(planId: string, trips: TripAssignment[], version: number): Promise<void>;

  /**
   * Sends one already-assigned run out — D3 A-Step 2/3. The moment a plan's
   * stops stop being a proposal and become surat jalan.
   *
   * A trip carrying a stop whose outlet is over its credit limit (or flagged
   * to hold on an overdue account) is refused unless `overrides` names a
   * second, distinct, authorised approver for that outlet — the service
   * checks the name, not this call; a picker that let through an
   * unauthorised choice would only move the refusal one screen later.
   * Refused for any other reason (the run already left, or carries no
   * stops) with no override path at all — those are not credit questions.
   */
  dispatchTrip(tripId: string, overrides?: CreditOverrideInput[]): Promise<DispatchResult>;
  /**
   * Who holds the override authority tenant-wide here -- exactly whom the
   * dispatch accepts. The signed-in user may be among them; naming yourself
   * is refused, so the picker leaves them out.
   */
  getCreditApprovers(): Promise<CreditApprover[]>;
}
