import type { CreditOverrideInput } from "./contract";

/**
 * "Tambah dari SIM3LON" / "Sesuaikan dengan SIM3LON": SIM3LON's figures for a
 * day whose plan has left draft, compared with everything the day's plans
 * hold, per pangkalan.
 *
 * - `adjustable`: something to add (onto a linked extra plan or straight onto
 *   an open rit) or to take back from stops not yet sent.
 * - `over_only`: more already left than SIM3LON now shows; nothing to press,
 *   a person settles it.
 * - `late`: the day has passed and SIM3LON holds more than was recorded;
 *   "Catat susulan" files the difference as delivered on that day.
 * - `in_sync`, `draft` (a draft follows SIM3LON on its own), `past`.
 */
export type AdjustmentState = "in_sync" | "adjustable" | "over_only" | "draft" | "past" | "late";

/** Who carried the late tabung, and why they were not recorded at the time. */
export interface LateDelivery {
  fingerprint: string;
  driverId: string;
  vehicleId: string;
  kernetId?: string;
  reason: string;
  /** Tabung kosong each pangkalan handed back. */
  empties: { outletId: string; qty: number }[];
}

export interface AdjustmentRow {
  outletId: string;
  outletCode: string;
  outletName: string;
  sim3lon: number;
  committed: number;
  sent: number;
  add: number;
  reduce: number;
  over: number;
}

export interface PlanLink {
  id: string;
  kode: string;
  status?: string;
  totalUnit?: number;
}

/** One open rit on the parent plan that may absorb susulan stops directly. */
export interface AdjustableTrip {
  tripId: string;
  /** The plan the rit belongs to: the day's own, or an extra plan of it. */
  planNumber?: string;
  tripNo: number;
  tripStatus: "planned" | "dispatched";
  driverName: string;
  plate: string;
  kernetName?: string;
  capacityQty: number;
  capacityKg?: number;
  cumulativeLoadQty: number;
  activeLoadQty: number;
  remainingActiveQty: number;
  addedQty: number;
  fitsWithoutReload: boolean;
  fitsWithReload: boolean;
  eligibleForAllAdditions: boolean;
  supplementalOutletNames?: string[];
  mergedOutletNames?: string[];
}

export interface AppendedTripResult {
  tripId: string;
  tripNo: number;
  tripStatus: string;
  addedStops: number;
  mergedStops?: number;
  supplementalStops?: number;
  addedQty: number;
  issuedCount: number;
  deliveryNumbers: string[];
  warnings: string[];
}

export interface ApplyAdjustmentOptions {
  targetTripId?: string;
  confirmMidTripReload?: boolean;
  creditOverrides?: CreditOverrideInput[];
}

export interface Sim3lonAdjustment {
  planId: string;
  planKode: string;
  tanggal: string;
  state: AdjustmentState;
  message?: string;
  appliedAt?: string;
  sim3lon: number;
  committed: number;
  add: number;
  reduce: number;
  over: number;
  rows: AdjustmentRow[];
  /** The open extra plan an increase goes onto, when there is one. */
  draftTopup?: PlanLink;
  fingerprint: string;
  /** After an apply: the extra plan the increase went on. */
  topup?: PlanLink;
  /** Open rits on the parent plan that may absorb additions without Tutup rit. */
  activeTrips: AdjustableTrip[];
  /** After an apply onto an open rit: summary of stops added and SJ issued. */
  appendedTrip?: AppendedTripResult;
}

export interface Sim3lonAdjustmentApi {
  getAdjustment(planId: string): Promise<Sim3lonAdjustment>;
  applyAdjustment(planId: string, fingerprint: string, options?: ApplyAdjustmentOptions): Promise<Sim3lonAdjustment>;
  recordLateDelivery(planId: string, late: LateDelivery): Promise<Sim3lonAdjustment>;
}

/** The button's name says what pressing it does. */
export function adjustmentAction(adjustment: Sim3lonAdjustment): string {
  if (adjustment.add > 0 && adjustment.reduce > 0) return "Sesuaikan dengan SIM3LON";
  if (adjustment.add > 0) return "Tambah dari SIM3LON";
  return "Sesuaikan dengan SIM3LON";
}
