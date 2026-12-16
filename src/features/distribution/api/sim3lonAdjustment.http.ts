import { getOne, send } from "@/lib/api";
import type {
  AdjustableTrip,
  AdjustmentState,
  AppendedTripResult,
  PlanLink,
  Sim3lonAdjustment,
  Sim3lonAdjustmentApi,
} from "./sim3lonAdjustment.contract";

interface PlanRefResponse {
  id: string;
  order_number: string;
  order_status?: string;
  total_qty?: number;
}

interface AdjustableTripResponse {
  trip_id: string;
  trip_no: number;
  trip_status: "planned" | "dispatched";
  driver_name: string;
  plate: string;
  kernet_name?: string;
  capacity_qty: number;
  capacity_kg?: number;
  cumulative_load_qty: number;
  active_load_qty: number;
  remaining_active_qty: number;
  added_qty: number;
  fits_without_reload: boolean;
  fits_with_reload: boolean;
  eligible_for_all_additions: boolean;
  ineligible_outlet_names?: string[];
  supplemental_outlet_names?: string[];
  merged_outlet_names?: string[];
}

interface AppendedTripResponse {
  trip_id: string;
  trip_no: number;
  trip_status: string;
  added_stops: number;
  merged_stops?: number;
  supplemental_stops?: number;
  added_qty: number;
  issued_count: number;
  delivery_numbers?: string[];
  warnings?: string[];
}

interface AdjustmentResponse {
  plan_id: string;
  plan_number: string;
  operational_date: string;
  state: AdjustmentState;
  message?: string;
  applied_at?: string;
  sim3lon_qty: number;
  committed_qty: number;
  add_qty: number;
  reduce_qty: number;
  over_qty: number;
  rows: {
    outlet_id: string;
    outlet_code: string;
    outlet_name: string;
    sim3lon_qty: number;
    committed_qty: number;
    sent_qty: number;
    add_qty: number;
    reduce_qty: number;
    over_qty: number;
  }[];
  draft_topup?: PlanRefResponse;
  fingerprint: string;
  topup?: PlanRefResponse;
  active_trips?: AdjustableTripResponse[];
  appended_trip?: AppendedTripResponse;
}

const STATES: AdjustmentState[] = ["in_sync", "adjustable", "over_only", "draft", "past", "late"];

function link(ref?: PlanRefResponse): PlanLink | undefined {
  return ref ? { id: ref.id, kode: ref.order_number, status: ref.order_status, totalUnit: ref.total_qty } : undefined;
}

function toTrip(row: AdjustableTripResponse): AdjustableTrip {
  return {
    tripId: row.trip_id,
    tripNo: row.trip_no,
    tripStatus: row.trip_status,
    driverName: row.driver_name,
    plate: row.plate,
    kernetName: row.kernet_name,
    capacityQty: row.capacity_qty,
    capacityKg: row.capacity_kg,
    cumulativeLoadQty: row.cumulative_load_qty,
    activeLoadQty: row.active_load_qty,
    remainingActiveQty: row.remaining_active_qty,
    addedQty: row.added_qty,
    fitsWithoutReload: row.fits_without_reload,
    fitsWithReload: row.fits_with_reload,
    eligibleForAllAdditions: row.eligible_for_all_additions,
    ineligibleOutletNames: row.ineligible_outlet_names ?? [],
    supplementalOutletNames: row.supplemental_outlet_names ?? [],
    mergedOutletNames: row.merged_outlet_names ?? [],
  };
}

function toAppendedTrip(row?: AppendedTripResponse): AppendedTripResult | undefined {
  if (!row) return undefined;
  return {
    tripId: row.trip_id,
    tripNo: row.trip_no,
    tripStatus: row.trip_status,
    addedStops: row.added_stops,
    mergedStops: row.merged_stops ?? 0,
    supplementalStops: row.supplemental_stops ?? 0,
    addedQty: row.added_qty,
    issuedCount: row.issued_count,
    deliveryNumbers: row.delivery_numbers ?? [],
    warnings: row.warnings ?? [],
  };
}

function toAdjustment(response: AdjustmentResponse): Sim3lonAdjustment {
  // A comparison the screen cannot read must not offer a button that
  // changes the day.
  if (!STATES.includes(response.state) || !Array.isArray(response.rows) || !/^[0-9a-f]{64}$/.test(response.fingerprint)) {
    throw new Error("Perbandingan dengan SIM3LON tidak bisa dibaca. Muat ulang halaman, lalu coba lagi.");
  }
  return {
    planId: response.plan_id,
    planKode: response.plan_number,
    tanggal: response.operational_date,
    state: response.state,
    message: response.message,
    appliedAt: response.applied_at,
    sim3lon: response.sim3lon_qty,
    committed: response.committed_qty,
    add: response.add_qty,
    reduce: response.reduce_qty,
    over: response.over_qty,
    rows: response.rows.map((row) => ({
      outletId: row.outlet_id,
      outletCode: row.outlet_code,
      outletName: row.outlet_name,
      sim3lon: row.sim3lon_qty,
      committed: row.committed_qty,
      sent: row.sent_qty,
      add: row.add_qty,
      reduce: row.reduce_qty,
      over: row.over_qty,
    })),
    draftTopup: link(response.draft_topup),
    fingerprint: response.fingerprint,
    topup: link(response.topup),
    activeTrips: (response.active_trips ?? []).map(toTrip),
    appendedTrip: toAppendedTrip(response.appended_trip),
  };
}

export const sim3lonAdjustmentHttp: Sim3lonAdjustmentApi = {
  async getAdjustment(planId) {
    return toAdjustment(await getOne<AdjustmentResponse>(`/distribution/orders/${planId}/sim3lon-adjustment`));
  },
  async applyAdjustment(planId, fingerprint, options) {
    const body: Record<string, unknown> = { fingerprint };
    if (options?.targetTripId) body.target_trip_id = options.targetTripId;
    if (options?.confirmMidTripReload) body.confirm_mid_trip_reload = true;
    if (options?.creditOverrides?.length) {
      body.credit_overrides = options.creditOverrides.map((ov) => ({
        outlet_id: ov.outletId,
        second_approver_id: ov.secondApproverId,
        reason: ov.reason,
      }));
    }
    return toAdjustment(await send<AdjustmentResponse>("post", `/distribution/orders/${planId}/sim3lon-adjustment`, body));
  },
  async recordLateDelivery(planId, late) {
    return toAdjustment(
      await send<AdjustmentResponse>("post", `/distribution/orders/${planId}/late-delivery`, {
        fingerprint: late.fingerprint,
        driver_id: late.driverId,
        vehicle_id: late.vehicleId,
        ...(late.kernetId ? { kernet_id: late.kernetId } : {}),
        reason: late.reason,
        empties: late.empties.map((e) => ({ outlet_id: e.outletId, empties_collected: e.qty })),
      }),
    );
  },
};
