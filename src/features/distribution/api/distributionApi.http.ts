/**
 * Distribution planning, against the real API.
 *
 * This is also where the language boundary sits. The backend speaks English and
 * matches its own schema; the UI domain model is Indonesian (`kode`, `tanggal`,
 * `jumlahUnit`). Mapping here rather than renaming either side keeps the
 * backend consistent with its published contract and leaves every component
 * untouched — the direction technical-gaps 2.4 chose.
 *
 * # Where the two models genuinely differ
 *
 * **The agreement is per stop, not per plan.** `DistributionPlan.saId` is one
 * field; the service records `agreement_id` on each line, because one plan can
 * legitimately spend a base SA and a doping SA. So the plan's agreement is
 * *derived* here: it is the one every stop draws on, or blank when the plan is
 * empty or mixed. `createPlan`'s `saId` is therefore the default applied to
 * stops as they are added rather than a value the service stores — a plan saved
 * with no stops does not remember it.
 *
 * **A stop's decoration comes with the line.** The order-item response carries
 * the outlet's address, its open and overdue receivable and what is left of its
 * monthly target (since 2026-11-06). The remaining quota is absent when the
 * outlet has no target that month, and that arrives as unknown rather than 0,
 * which would read as "over quota".
 *
 * **The crew comes from the dispatch board**, which is a second request. The
 * order's own lines carry only whether a stop is on a run and where in it —
 * `driver_id` moved to `core.dispatch_trips` because a driver is a property of
 * the run rather than of one line.
 */
import { getAllPages, getOne, send } from "@/lib/api";
import { escapeHtml, printDocument } from "@/lib/export";
import { outletLabelTitle, unitLabelTitle } from "@/lib/lexicon";
import { getActiveScope, scopeKey } from "@/lib/scope";
import { scheduleOrders } from "@/features/orders/api/orderApi.http";
import { getOutletList } from "@/features/outlet/api/outletApi";
import { getSettings } from "@/features/settings/api/settingsApi";
import { compareStops } from "../lib/stopOrder";
import type {
  AssignmentSuggestion,
  DistributionMonthGrid,
  DistributionPaymentBoard,
  DistributionPlan,
  DriverOption,
  LateSourcePlanInput,
  PlanOption,
  PlanRow,
  PlanStatus,
  SAOutletPlanRow,
  UnplannedFakultatifDay,
  VehicleOption,
  SuggestedStop,
  SuggestedTrip,
  UnroutableStop,
} from "../types";
import type {
  CreditApprover,
  CreditOverrideInput,
  DispatchResult,
  DistributionApi,
  ProductOption,
  TripAssignment,
  PlanHistoryEvent,
} from "./contract";
import { formatNumber, NUMBER_LOCALE } from "@/lib/format";

/* ── wire shapes, mirroring the backend exactly ────────────────────────── */

interface OrderItemResponse {
  id: string;
  outlet_id?: string;
  outlet_code?: string;
  outlet_name?: string;
  product_id?: string;
  product_code?: string;
  product_name?: string;
  quota_allocation_id?: string;
  agreement_id?: string;
  agreement_number?: string;
  planned_qty: number;
  trip_id?: string;
  sequence_no?: number;
  assigned: boolean;
  is_supplemental?: boolean;
  payment_method: string;
  payment_state: string;
  payment_status?: string;
  // The invoice this line's own delivery raised at dispatch, settled
  // automatically -- see statusBayarFor. Distinct from payment_state/
  // payment_status above, which track the older, optional Alokasikan link
  // that most lines now never acquire.
  invoice_payment_status?: string;
  item_status: string;
  notes?: string;
  carried_from_delivery_number?: string;
  outlet_address?: string;
  outlet_district?: string;
  outlet_receivable?: number;
  outlet_receivable_overdue?: number;
  /** The outlet's monthly target less every live plan that month; absent
   *  when no target is set. */
  outlet_month_remaining?: number;
}

interface OrderResponse {
  id: string;
  order_number: string;
  branch_id?: string;
  order_date: string;
  planned_delivery_date: string;
  order_status: string;
  total_outlets: number;
  total_drivers: number;
  total_qty: number;
  notes?: string;
  /** Present on a single read; a list row leaves it false. */
  source_managed?: boolean;
  /** The SIM3LON plan an extra ("Tambah dari SIM3LON") plan tops up. */
  topup_of?: { id: string; order_number: string };
  /** On a SIM3LON plan, single read only: its extra plans. */
  topups?: { id: string; order_number: string; order_status: string; total_qty?: number }[];
  agreement_id?: string;
  agreement_number?: string;
  agreement_type?: string;
  agreement_remaining?: number;
  confirmed_by?: string;
  confirmed_at?: string;
  completed_at?: string;
  /** Who drafted the plan, by name. */
  created_by?: string;
  items?: OrderItemResponse[];
  version: number;
  created_at: string;
  updated_at: string;
}

interface TripResponse {
  /** The real `dispatch_trips.id` — present on a saved board, needed to dispatch it. */
  id?: string;
  trip_status?: string;
  trip_no: number;
  driver_id: string;
  driver_code: string;
  driver_name: string;
  /** Absent for a run the driver takes alone, and on a suggestion. */
  kernet_id?: string;
  kernet_name?: string;
  vehicle_id: string;
  plate: string;
  stops: {
    sequence_no: number;
    outlet_id: string;
    outlet_code: string;
    outlet_name: string;
    qty: number;
    funded: boolean;
    /** Estimated arrival, "HH:MM". Absent when the trip has no departure yet,
     *  or this stop's outlet has no coordinates. */
    eta?: string;
    /** The ETA falls after the tenant's closing time. */
    after_closing?: boolean;
  }[];
  load_qty: number;
  capacity_qty: number;
  at_risk_qty: number;
  distance_m: number;
  /** Estimated departure, "HH:MM". Absent until a dispatcher or a suggestion
   *  sets one. */
  planned_departure_time?: string;
}

interface BoardResponse {
  trips: TripResponse[];
  unroutable: {
    outlet_id: string;
    outlet_code: string;
    outlet_name: string;
    qty: number;
    reason: string;
  }[];
  summary: {
    distance_m: number;
    trips: number;
    outlets: number;
    /** When the last truck is expected back, "HH:MM". Absent with no trips. */
    finish_eta?: string;
    /** "road" when an OSRM instance measured this suggestion's distances,
     *  "straight" when it fell back to haversine (no router configured, or it
     *  was unreachable). Absent on an older backend that predates this field —
     *  treat that the same as "straight", which was the only thing it could
     *  have been. */
    distance_source?: "road" | "straight";
  };
}

interface OutletResponse {
  id: string;
  code: string;
  name: string;
  district?: string;
  city?: string;
  status: string;
}

interface ProductResponse {
  id: string;
  code: string;
  name: string;
  unit_abbreviation?: string;
  weight_kg: number;
  status: string;
}

interface VehicleResponse {
  id: string;
  plate_number: string;
  vehicle_type: string;
  brand?: string;
  model?: string;
  capacity_qty: number;
  operational_status: string;
  status: string;
}

interface AgreementListResponse {
  id: string;
  sa_number: string;
  agreement_type?: string;
  supplier_name?: string;
  sa_status: string;
  period_start: string;
  period_end: string;
  total_quota_qty: number;
  allocated_quota_qty: number;
}

interface UnplannedFakultatifWire {
  date: string;
  batch_id: string;
  agreement_id: string;
  agreement_number: string;
  product_id: string;
  product_name: string;
  total_qty: number;
  outlet_count: number;
  is_past: boolean;
  rows: OutletPlanRowResponse[];
}

interface GridResponse {
  month: string;
  dates: string[];
  rows: {
    outlet_id: string;
    outlet_code: string;
    outlet_name: string;
    cells: Record<string, number>;
    target_qty: number;
    total: number;
    remaining_qty: number;
  }[];
  footer: { date: string; planned: number; required: number; has_target: boolean; shortfall: number }[];
  totals: { planned: number; required: number; shortfall: number; outlets: number };
}

interface PaymentBoardWire {
  date: string;
  cutoff: string;
  timezone: string;
  rows: {
    outlet_id: string;
    outlet_code: string;
    outlet_name: string;
    planned_qty: number;
    funded_qty: number;
    unpaid_qty: number;
    credit_qty: number;
    delivered_qty: number;
    planned_amount: number;
    funded_amount: number;
    has_unpriced_line: boolean;
    actions: {
      distribution_order_id: string;
      order_number: string;
      qty: number;
      payment_id?: string;
      payment_number?: string;
      has_unpriced_line: boolean;
    }[];
    state: "paid" | "partial" | "unpaid" | "credit";
    last_payment_at?: string;
    late?: boolean;
    has_unverified_payment: boolean;
  }[];
  summary: {
    required: number;
    has_target: boolean;
    planned: number;
    funded: number;
    unpaid: number;
    delivered: number;
    shortfall: number;
    outlets: number;
    paid_outlets: number;
    late_outlets: number;
  };
}

/**
 * How many rows an option list asks for.
 *
 * 100 because that is every list definition's `MaxPageSize`, and the server
 * refuses more with a 400 naming the field rather than quietly clamping — asked
 * for 200, every picker on the planning screen failed to load. It is also
 * enough: a picker longer than this needs a search box, not a bigger page, and
 * the day one does the fix is to type into it rather than to raise this.
 */
const OPTION_PAGE_SIZE = 100;

/* ── mapping ───────────────────────────────────────────────────────────── */

/**
 * The service's five states mapped onto the console's four words.
 *
 * `in_progress` shows as Terkonfirmasi rather than gaining a word of its own: to
 * a planner a plan whose trucks have left is still the confirmed plan, and the
 * screen that tracks the journey is Monitoring Distribusi.
 */
const STATUS_TO_DOMAIN: Record<string, PlanStatus> = {
  draft: "Draf",
  confirmed: "Terkonfirmasi",
  in_progress: "Terkonfirmasi",
  completed: "Selesai",
  cancelled: "Batal",
};

function toPlanStatus(wire: string): PlanStatus {
  return STATUS_TO_DOMAIN[wire] ?? "Draf";
}

/**
 * The agreement every stop draws on, or blank when they do not agree.
 *
 * Blank rather than the first one found: a plan spending two agreements has no
 * single answer, and picking one would put a number on screen that describes
 * only part of the plan.
 */
function derivedAgreement(items: OrderItemResponse[]): { id: string; number: string } {
  const live = items.filter((i) => i.item_status !== "cancelled");
  const ids = new Set(live.map((i) => i.agreement_id ?? ""));
  if (ids.size !== 1) return { id: "", number: live.length ? "Beberapa SA" : "—" };
  return { id: live[0].agreement_id ?? "", number: live[0].agreement_number ?? "—" };
}

function toPlanView(order: OrderResponse): DistributionPlan {
  // The order's own default first, the stops' agreement second.
  //
  // The default is what the planner chose when they opened the day, so it is
  // right even for a plan with no stops yet — which is the case the derivation
  // cannot answer at all. Where a plan has stops that disagree with it, the
  // stops are what the regulator traces, so they win the label.
  const derived = derivedAgreement(order.items ?? []);
  const agreement =
    derived.id !== "" ? derived : { id: order.agreement_id ?? "", number: order.agreement_number ?? derived.number };
  return {
    id: order.id,
    branchId: order.branch_id,
    kode: order.order_number,
    tanggal: order.planned_delivery_date,
    totalUnit: order.total_qty,
    jumlahOutlet: order.total_outlets,
    jumlahDriver: order.total_drivers,
    status: toPlanStatus(order.order_status),
    saId: agreement.id,
    nomorSA: agreement.number,
    agreementType: order.agreement_type,
    // What is left of the agreement, summed across its products, from the
    // order's own read. Zero when no agreement is set — the screen shows the
    // planner an agreement to choose rather than a quota to exceed.
    sisaKuotaSA: order.agreement_remaining ?? 0,
    catatan: order.notes,
    dibuatOleh: order.created_by ?? "—",
    dikonfirmasiOleh: order.confirmed_by,
    dikonfirmasiPada: order.confirmed_at,
    sourceManaged: order.source_managed ?? false,
    topupOf: order.topup_of ? { id: order.topup_of.id, kode: order.topup_of.order_number } : undefined,
    topups: (order.topups ?? []).map((t) => ({
      id: t.id, kode: t.order_number, status: toPlanStatus(t.order_status), totalUnit: t.total_qty ?? 0,
    })),
    version: order.version,
  };
}

/** Lunas/Belum Lunas/Kredit for one line -- see toPlanRows for how several
 *  of these fold into one stop-level status.
 *
 *  invoicePaymentStatus is checked first: it is the invoice the line's own
 *  delivery raised at dispatch and settled automatically (SIM3LON already
 *  confirms the outlet paid), which is now the normal path for every new
 *  dispatch. paymentState/paymentStatus are the older, optional Alokasikan
 *  link -- still checked as a fallback for a line funded that way instead,
 *  but no longer how a freshly dispatched line becomes Lunas. */
function statusBayarFor(
  paymentState?: string,
  paymentStatus?: string,
  invoicePaymentStatus?: string,
): PlanRow["statusBayar"] {
  if (invoicePaymentStatus === "paid") return "Lunas";
  if (paymentState === "credit") return "Kredit";
  if (paymentState === "paid" && paymentStatus === "verified") return "Lunas";
  return "Belum Lunas";
}

/**
 * One PlanRow per outlet, whatever the stop is carrying.
 *
 * The service stores a line per (outlet, product) because that is what quota is
 * drawn against; the planning screen shows a stop per outlet with its mix
 * beneath. Grouping here is what lets one outlet take two cylinder sizes
 * without appearing twice on the route.
 */
function toPlanRows(items: OrderItemResponse[], board?: BoardResponse): PlanRow[] {
  const crewByStop = new Map<
    string,
    {
      driverId: string;
      driver: string;
      vehicleId: string;
      vehicle: string;
      kernetId: string | null;
      kernet?: string;
      tripNo: number;
      tripId: string | null;
      tripStatus?: string;
      urutan: number;
      eta?: string;
      lewatJamTutup?: boolean;
      berangkat?: string;
    }
  >();
  const crewBySeqOutlet = new Map<string, ReturnType<typeof crewByStop.get> extends infer V ? NonNullable<V> : never>();
  const crewByOutlet = new Map<string, ReturnType<typeof crewByStop.get> extends infer V ? NonNullable<V> : never>();
  for (const trip of board?.trips ?? []) {
    for (const stop of trip.stops) {
      const entry = {
        driverId: trip.driver_id,
        driver: trip.driver_name,
        vehicleId: trip.vehicle_id,
        vehicle: trip.plate,
        kernetId: trip.kernet_id ?? null,
        kernet: trip.kernet_name,
        tripNo: trip.trip_no,
        tripId: trip.id ?? null,
        tripStatus: trip.trip_status,
        urutan: stop.sequence_no,
        eta: stop.eta,
        lewatJamTutup: stop.after_closing,
        berangkat: trip.planned_departure_time,
      };
      if (trip.id) {
        crewByStop.set(`${trip.id}#${stop.sequence_no}#${stop.outlet_id}`, entry);
      }
      if (!crewBySeqOutlet.has(`${stop.sequence_no}#${stop.outlet_id}`)) {
        crewBySeqOutlet.set(`${stop.sequence_no}#${stop.outlet_id}`, entry);
      }
      if (!crewByOutlet.has(stop.outlet_id)) {
        crewByOutlet.set(stop.outlet_id, entry);
      }
    }
  }

  // Key stops by (trip, sequence_no, outlet) so multi-product lines at the same
  // stop still combine into one PlanRow while a mid-rit supplemental stop for
  // the same outlet at a later sequence_no (or on another rit) renders as its
  // own distinct row in route order.
  const byStop = new Map<string, PlanRow>();
  const seenProductsByStop = new Map<string, Set<string>>();
  for (const item of items) {
    if (item.item_status === "cancelled") continue;
    const outletId = item.outlet_id ?? "";
    const crew =
      (item.trip_id && item.sequence_no !== undefined
        ? crewByStop.get(`${item.trip_id}#${item.sequence_no}#${outletId}`)
        : undefined) ??
      (item.sequence_no !== undefined ? crewBySeqOutlet.get(`${item.sequence_no}#${outletId}`) : undefined) ??
      crewByOutlet.get(outletId);
    const effectiveTripId = item.trip_id ?? crew?.tripId ?? "unassigned";
    const effectiveSeq = item.sequence_no ?? crew?.urutan ?? 0;
    const stopKey = `${effectiveTripId}#${effectiveSeq}#${outletId}`;

    const isExistingRow = byStop.has(stopKey);
    const row = byStop.get(stopKey) ?? {
      // The first line's id addresses the stop. The screen edits stops, and a
      // stop that is several lines has no id of its own on the wire.
      id: item.id,
      outletId,
      outlet: item.outlet_name ?? "—",
      alamat: item.outlet_address ?? "—",
      lines: [],
      jumlahUnit: 0,
      isSupplemental: Boolean(item.is_supplemental),
      driverId: crew?.driverId ?? null,
      driver: crew?.driver ?? "Belum ditetapkan",
      vehicleId: crew?.vehicleId ?? null,
      vehicle: crew?.vehicle ?? "Belum ditetapkan",
      kernetId: crew?.kernetId ?? null,
      kernet: crew?.kernet,
      // The service plans a delivery date, not a time of day -- this is an
      // estimate from the board's own schedule, when it has one, and "—"
      // otherwise rather than a clock only the demo fills.
      jamPengiriman: crew?.eta ?? "—",
      lewatJamTutup: crew?.lewatJamTutup,
      // `item.sequence_no` is a stop's POSITION within its run, not a trip
      // number -- confusing the two used to send an outlet with sequence_no 3
      // onto "Trip 3" it had never been assigned to. A row with no board entry
      // has no trip at all.
      tripNo: crew?.tripNo ?? null,
      urutan: item.sequence_no ?? crew?.urutan ?? null,
      tripId: item.trip_id ?? crew?.tripId ?? null,
      tripStatus: crew?.tripStatus,
      berangkat: crew?.berangkat ?? null,
      statusBayar: statusBayarFor(item.payment_state, item.payment_status, item.invoice_payment_status),
      // Per outlet, not per line: the receivable is the outlet's. The quota is
      // per product, so a multi-product stop adds distinct products' below.
      sisaKuotaOutlet: item.outlet_month_remaining ?? Number.POSITIVE_INFINITY,
      piutang: item.outlet_receivable ?? 0,
      piutangJatuhTempo: item.outlet_receivable_overdue ?? 0,
    } satisfies PlanRow;

    const productId = item.product_id ?? "";
    const seenProducts = seenProductsByStop.get(stopKey) ?? new Set<string>();
    if (isExistingRow && item.outlet_month_remaining !== undefined && !seenProducts.has(productId)) {
      row.sisaKuotaOutlet = Number.isFinite(row.sisaKuotaOutlet)
        ? row.sisaKuotaOutlet + item.outlet_month_remaining
        : item.outlet_month_remaining;
    }
    seenProducts.add(productId);
    seenProductsByStop.set(stopKey, seenProducts);

    row.lines.push({ productId, jumlah: item.planned_qty });
    row.jumlahUnit += item.planned_qty;
    if (item.is_supplemental) {
      row.isSupplemental = true;
    }
    if (item.carried_from_delivery_number) {
      row.kirimUlangDari = [...(row.kirimUlangDari ?? []), item.carried_from_delivery_number];
    }
    // Fold rule for a multi-line stop: any unpaid line makes the whole stop
    // unpaid -- the truck loads per stop, and the funded half cannot go
    // without the rest. Otherwise "Kredit" only holds when every line agrees;
    // a stop mixing a credit line with a verified-paid one is fully covered,
    // not on account, so it reads Lunas rather than either extreme alone.
    const lineStatus = statusBayarFor(item.payment_state, item.payment_status, item.invoice_payment_status);
    if (lineStatus === "Belum Lunas" || row.statusBayar === "Belum Lunas") {
      row.statusBayar = "Belum Lunas";
    } else if (lineStatus !== row.statusBayar) {
      row.statusBayar = "Lunas";
    }
    byStop.set(stopKey, row);
  }

  // By run and position, not alphabetically -- an assigned board is read the
  // way it will be driven, and only a stop with no trip yet falls back to its
  // name (`compareStops`' own tie-break).
  return [...byStop.values()].sort(compareStops);
}

/* ── the adapter ───────────────────────────────────────────────────────── */

async function getPlanList(): Promise<DistributionPlan[]> {
  const page = await getAllPages<OrderResponse>("/distribution/orders", {
    pageSize: OPTION_PAGE_SIZE,
    sort: [{ field: "planned_delivery_date", direction: "desc" }],
  });
  return page.items.map(toPlanView);
}

/** Mirrors the backend's distributionorder.HistoryEvent. */
interface HistoryEventResponse {
  at: string;
  user: string;
  event: PlanHistoryEvent["event"];
  succeeded: boolean;
  status_code: number;
  trip_id?: string;
}

async function getPlanHistory(planId: string): Promise<PlanHistoryEvent[]> {
  const rows = await getOne<HistoryEventResponse[]>(`/distribution/orders/${planId}/history`);
  return (rows ?? []).map((row) => ({
    at: row.at,
    user: row.user,
    event: row.event,
    succeeded: row.succeeded,
    statusCode: row.status_code,
    tripId: row.trip_id,
  }));
}

async function getPlan(planId: string): Promise<DistributionPlan> {
  return toPlanView(await getOne<OrderResponse>(`/distribution/orders/${planId}`));
}

async function getPlanDetail(planId: string): Promise<PlanRow[]> {
  const order = await getOne<OrderResponse>(`/distribution/orders/${planId}`);
  // The crew is a second request and a failure of it must not lose the stops:
  // a plan renders perfectly well with "Belum ditetapkan" beside each one, and
  // that is a better answer than an error page for a plan nobody has assigned.
  const board = await getBoard(planId);
  return toPlanRows(order.items ?? [], board);
}

async function getMonthlyGrid(month: string): Promise<DistributionMonthGrid> {
  const wire = await getOne<GridResponse>(`/distribution/grid?month=${encodeURIComponent(month)}`);
  return {
    month: wire.month,
    dates: wire.dates,
    rows: wire.rows.map((row) => ({
      outletId: row.outlet_id,
      outletCode: row.outlet_code,
      outletName: row.outlet_name,
      cells: row.cells,
      targetQty: row.target_qty,
      total: row.total,
      remainingQty: row.remaining_qty,
    })),
    footer: wire.footer.map((day) => ({
      date: day.date,
      planned: day.planned,
      required: day.required,
      hasTarget: day.has_target,
      shortfall: day.shortfall,
    })),
    totals: wire.totals,
  };
}

async function getPaymentBoard(date: string): Promise<DistributionPaymentBoard> {
  const wire = await getOne<PaymentBoardWire>(
    `/distribution/payment-board?date=${encodeURIComponent(date)}`,
  );
  return {
    date: wire.date,
    cutoff: wire.cutoff,
    timezone: wire.timezone,
    rows: wire.rows.map((row) => ({
      outletId: row.outlet_id,
      outletCode: row.outlet_code,
      outletName: row.outlet_name,
      plannedQty: row.planned_qty,
      fundedQty: row.funded_qty,
      unpaidQty: row.unpaid_qty,
      creditQty: row.credit_qty,
      deliveredQty: row.delivered_qty,
      plannedAmount: row.planned_amount,
      fundedAmount: row.funded_amount,
      hasUnpricedLine: row.has_unpriced_line,
      actions: row.actions.map((action) => ({
        distributionOrderId: action.distribution_order_id,
        orderNumber: action.order_number,
        qty: action.qty,
        paymentId: action.payment_id,
        paymentNumber: action.payment_number,
        hasUnpricedLine: action.has_unpriced_line,
      })),
      state: row.state,
      lastPaymentAt: row.last_payment_at,
      late: row.late,
      hasUnverifiedPayment: row.has_unverified_payment,
    })),
    summary: {
      required: wire.summary.required,
      hasTarget: wire.summary.has_target,
      planned: wire.summary.planned,
      funded: wire.summary.funded,
      unpaid: wire.summary.unpaid,
      delivered: wire.summary.delivered,
      shortfall: wire.summary.shortfall,
      outlets: wire.summary.outlets,
      paidOutlets: wire.summary.paid_outlets,
      lateOutlets: wire.summary.late_outlets,
    },
  };
}

async function getBoard(planId: string): Promise<BoardResponse | undefined> {
  try {
    return await getOne<BoardResponse>(`/distribution/orders/${planId}/trips`);
  } catch {
    return undefined;
  }
}

async function createPlan(input: { tanggal: string; saId: string }): Promise<DistributionPlan> {
  const created = await send<OrderResponse>("post", "/distribution/orders", {
    planned_delivery_date: input.tanggal,
    agreement_id: input.saId || undefined,
    items: [],
  });
  return toPlanView(created);
}

async function createSourcePlan(input: {
  batchId: string;
  tanggal: string;
  sourceKind?: "normal" | "fakultatif";
  notes?: string;
}): Promise<DistributionPlan> {
  const created = await send<OrderResponse>("post", `/sim3lon-imports/${input.batchId}/plans`, {
    operational_date: input.tanggal,
    ...(input.sourceKind ? { source_kind: input.sourceKind } : {}),
    notes: input.notes,
  });
  return toPlanView(created);
}

async function recordLateSourcePlan(input: LateSourcePlanInput): Promise<DistributionPlan> {
  const created = await send<OrderResponse>("post", `/sim3lon-imports/${input.batchId}/late-plan`, {
    operational_date: input.tanggal,
    ...(input.sourceKind ? { source_kind: input.sourceKind } : {}),
    driver_id: input.driverId,
    vehicle_id: input.vehicleId,
    ...(input.kernetId ? { kernet_id: input.kernetId } : {}),
    reason: input.reason,
    empties: input.empties.map((e) => ({ outlet_id: e.outletId, empties_collected: e.qty })),
  });
  return toPlanView(created);
}

async function scopedBranchID(): Promise<string | null> {
  const active = getActiveScope().branchId;
  if (active) return active;
  const page = await getAllPages<{ id: string; is_default: boolean }>("/branches", {
    pageSize: OPTION_PAGE_SIZE,
  });
  return (page.items.find((b) => b.is_default) ?? page.items[0])?.id ?? null;
}

async function getUnplannedFakultatif(month?: string): Promise<UnplannedFakultatifDay[]> {
  const branchId = await scopedBranchID();
  if (!branchId) return [];
  const query = month ? `?${new URLSearchParams({ month }).toString()}` : "";
  const rows = await getOne<UnplannedFakultatifWire[]>(
    `/branches/${branchId}/sim3lon-unplanned-fakultatif${query}`,
  );
  return (rows ?? []).map((row) => ({
    date: row.date,
    batchId: row.batch_id,
    agreementId: row.agreement_id,
    agreementNumber: row.agreement_number,
    productId: row.product_id,
    productName: row.product_name,
    totalQty: row.total_qty,
    outletCount: row.outlet_count,
    isPast: row.is_past,
    rows: (row.rows ?? []).map((r) => ({
      outletId: r.outlet_id,
      outlet: r.outlet_name,
      productId: r.product_id,
      productName: r.product_name,
      jumlah: r.planned_qty,
    })),
  }));
}

/**
 * Saves the plan's stops, flattening each one back into a line per product.
 *
 * `saId` travels per line because that is the service's model. The rows the
 * screen holds carry the plan's agreement, so it is read from the plan rather
 * than from the row — the day the screen lets a planner pick an agreement per
 * stop, this is the line that changes and nothing else.
 */
async function saveDraft(planId: string, rows: PlanRow[], version: number): Promise<DistributionPlan> {
  const originScope = scopeKey().join("|");
  const plan = await getPlan(planId);
  if (scopeKey().join("|") !== originScope) {
    throw new Error("Perusahaan yang aktif berganti saat rencana dimuat. Buka lagi rencananya dari perusahaan yang benar, lalu simpan.");
  }
  const agreementId = plan.saId;
  if (!agreementId) {
    throw new Error(
      "Rencana ini belum terikat ke SA. Buka kembali rencananya dan pilih SA " +
        "sebelum menambahkan titik singgah.",
    );
  }

  const items = rows.flatMap((row) =>
    row.lines
      .filter((line) => line.productId && line.jumlah > 0)
      .map((line) => ({
        outlet_id: row.outletId,
        product_id: line.productId,
        agreement_id: agreementId,
        planned_qty: line.jumlah,
      })),
  );

  return toPlanView(await send<OrderResponse>("put", `/distribution/orders/${planId}`, { version, items }));
}

async function confirmPlan(planId: string, version: number): Promise<DistributionPlan> {
  return toPlanView(
    await send<OrderResponse>("post", `/distribution/orders/${planId}/confirm`, { version }),
  );
}

async function cancelDistributionPlan(planId: string, version: number): Promise<void> {
  await send("post", `/distribution/orders/${planId}/cancel`, { version });
}

/**
 * Schedules approved orders onto a plan, all or none, via `orderApi`'s own
 * request -- not a second copy of it. Scheduling links an order to the plan;
 * it does not add a plan line, which a planner still adds here, through this
 * feature's own row editor.
 */
export async function addApprovedOrders(planId: string, orderIds: string[]): Promise<number> {
  return scheduleOrders(planId, orderIds);
}

/* ── option lists for the planner ──────────────────────────────────────── */

async function getOutletOptions(): Promise<PlanOption[]> {
  const page = await getAllPages<OutletResponse>("/outlets", {
    pageSize: OPTION_PAGE_SIZE,
    sort: [{ field: "name" }],
    filters: [{ field: "status", operator: "eq", value: "atv" }],
  });
  return page.items.map((o) => ({
    id: o.id,
    label: o.name,
    sublabel: [o.district && `Kec. ${o.district}`, o.city].filter(Boolean).join(" · ") || o.code,
  }));
}

async function getProductOptions(): Promise<ProductOption[]> {
  const page = await getAllPages<ProductResponse>("/products", {
    pageSize: OPTION_PAGE_SIZE,
    sort: [{ field: "name" }],
    filters: [{ field: "status", operator: "eq", value: "atv" }],
  });
  return page.items.map((p) => ({
    id: p.id,
    label: p.name,
    // The counting noun, from core.units. A product with no unit recorded is
    // shown without one rather than being called a tabung it may not be.
    satuan: p.unit_abbreviation ?? "",
  }));
}

/**
 * The product(s) an agreement is actually for, read from its own quota
 * breakdown -- not the catalogue-wide `getProductOptions()` above, which is
 * unrelated to any agreement and is where a new stop used to default from
 * (whatever sorted first alphabetically, regardless of the plan's SA).
 */
async function getSAProductOptions(saId: string): Promise<ProductOption[]> {
  if (!saId) return [];
  const agreement = await getOne<AgreementDetailResponse>(`/schedule-agreements/${saId}`);
  return (agreement.products ?? []).map((p) => ({
    id: p.product_id,
    label: p.product_name,
    satuan: "",
  }));
}

interface AgreementDetailResponse {
  products?: Array<{ product_id: string; product_name: string }>;
}

interface OutletPlanRowResponse {
  outlet_id: string;
  outlet_name: string;
  product_id: string;
  product_name: string;
  planned_qty: number;
}

/**
 * What the agreement's own SIM3LON import says each outlet should receive on
 * this date -- read straight through, not derived from anything else the
 * console already fetched. See fortius-backend's
 * `saimport.OutletPlanForDate` for where this comes from.
 */
async function getSAOutletPlan(saId: string, tanggal: string): Promise<SAOutletPlanRow[]> {
  if (!saId) return [];
  const rows = await getOne<OutletPlanRowResponse[]>(
    `/schedule-agreements/${saId}/outlet-plan?date=${tanggal}`,
  );
  return (rows ?? []).map((r) => ({
    outletId: r.outlet_id,
    outlet: r.outlet_name,
    productId: r.product_id,
    productName: r.product_name,
    jumlah: r.planned_qty,
  }));
}

/**
 * Drivers with the load already on them, from the plan's own board.
 *
 * Capacity comes from the vehicle the driver is crewed with on this plan, which
 * is why it is read from the board rather than from the driver: a driver has no
 * capacity, a truck does, and the pairing belongs to the run. A driver not yet
 * on any trip is offered with no capacity — the planner can still assign them,
 * and the service settles the vehicle when the assignment is applied.
 */
async function getKernetOptions(): Promise<PlanOption[]> {
  const page = await getAllPages<{ id: string; code: string; full_name: string }>("/drivers", {
    pageSize: OPTION_PAGE_SIZE,
    sort: [{ field: "full_name" }],
    filters: [
      { field: "status", operator: "eq", value: "atv" },
      { field: "employment_status", operator: "eq", value: "active" },
      { field: "crew_role", operator: "eq", value: "kernet" },
    ],
  });
  return page.items.map((k) => ({ id: k.id, label: k.full_name, sublabel: k.code }));
}

async function getDriverOptions(planId?: string): Promise<DriverOption[]> {
  const [page, board, fleet] = await Promise.all([
    getAllPages<{ id: string; code: string; full_name: string; status: string }>("/drivers", {
      pageSize: OPTION_PAGE_SIZE,
      sort: [{ field: "full_name" }],
      // Drivers only: the service refuses a kernet at the wheel.
      filters: [
        { field: "status", operator: "eq", value: "atv" },
        { field: "crew_role", operator: "eq", value: "driver" },
      ],
    }),
    planId ? getBoard(planId) : Promise.resolve(undefined),
    getAllPages<{ capacity_qty: number; operational_status: string }>("/vehicles", {
      pageSize: OPTION_PAGE_SIZE,
      filters: [{ field: "status", operator: "eq", value: "atv" }],
    }),
  ]);

  // The ceiling for a driver nobody has crewed yet.
  //
  // Capacity belongs to the truck, and which truck this driver gets is decided
  // when the run is built — so before that the honest ceiling is the largest
  // one the depot could give them. Zero was the alternative and it was worse
  // than wrong: the planning screen read it as "this driver can carry nothing",
  // reported every stop as an overload, and refused to let the plan be
  // confirmed at all.
  const largest = Math.max(
    0,
    ...fleet.items
      .filter((v) => v.operational_status !== "maintenance")
      .map((v) => v.capacity_qty),
  );

  const crewed = new Map(
    (board?.trips ?? []).map((t) => [
      t.driver_id,
      { plate: t.plate, load: t.load_qty, capacity: t.capacity_qty },
    ]),
  );

  return page.items.map((d) => {
    const trip = crewed.get(d.id);
    return {
      id: d.id,
      label: d.full_name,
      sublabel: trip ? `${trip.plate} · ${d.code}` : d.code,
      kapasitas: trip?.capacity ?? largest,
      muatan: trip?.load ?? 0,
      status: d.status === "atv" ? "Aktif" : d.status,
      disabled: false,
    };
  });
}

async function getVehicleOptions(): Promise<VehicleOption[]> {
  const page = await getAllPages<VehicleResponse>("/vehicles", {
    pageSize: OPTION_PAGE_SIZE,
    sort: [{ field: "plate_number" }],
    filters: [
      { field: "status", operator: "eq", value: "atv" },
      // A truck in the workshop is not one the depot can send out today.
      { field: "operational_status", operator: "eq", value: "available" },
    ],
  });
  return page.items.map((v) => ({
    id: v.id,
    label: v.plate_number,
    sublabel: [v.brand, v.model].filter(Boolean).join(" ") || v.vehicle_type,
    kapasitas: v.capacity_qty,
  }));
}

/**
 * Commits the board.
 *
 * The service replaces the plan's runs wholesale rather than diffing them: a
 * board is edited as a whole and applied as a whole, and a partial apply would
 * leave stops on runs that no longer exist.
 */
async function applyAssignment(planId: string, trips: TripAssignment[], version: number): Promise<void> {
  await send("put", `/distribution/orders/${planId}/assignment`, {
    version,
    trips: trips.map((trip) => ({
      driver_id: trip.driverId,
      vehicle_id: trip.vehicleId,
      // Omitted rather than sent empty, like the departure time below.
      ...(trip.kernetId ? { kernet_id: trip.kernetId } : {}),
      trip_no: trip.tripNo,
      stops: trip.stops.map((stop) => ({
        outlet_id: stop.outletId,
        sequence_no: stop.sequenceNo,
      })),
      // Omitted rather than sent empty: the service's own field is optional,
      // and a run can be committed with no schedule at all.
      ...(trip.berangkat ? { planned_departure_time: trip.berangkat } : {}),
    })),
  });
}

interface DispatchResponse {
  trip_id: string;
  issued: unknown[];
  warnings?: string[];
}

/**
 * Sends one run out — D3 A-Step 2/3.
 *
 * `credit_overrides` is sent even when empty (`[]`), matching how the
 * backend's own optional-body handling was built: an omitted body and one
 * naming zero overrides are the same request either way, and sending the
 * array explicitly means this call never depends on that equivalence
 * holding.
 */
async function dispatchTrip(
  tripId: string,
  overrides: CreditOverrideInput[] = [],
): Promise<DispatchResult> {
  const response = await send<DispatchResponse>(
    "post",
    `/distribution/trips/${tripId}/dispatch`,
    {
      credit_overrides: overrides.map((o) => ({
        outlet_id: o.outletId,
        second_approver_id: o.secondApproverId,
        reason: o.reason,
      })),
    },
  );
  return { issued: response.issued.length, warnings: response.warnings ?? [] };
}

async function getCreditApprovers(): Promise<CreditApprover[]> {
  const rows = await getOne<{ id: string; full_name: string; username: string }[]>("/distribution/credit-approvers");
  return rows.map((r) => ({ id: r.id, nama: r.full_name, username: r.username }));
}

async function getActiveSaOptions(): Promise<PlanOption[]> {
  const page = await getAllPages<AgreementListResponse>("/schedule-agreements", {
    pageSize: OPTION_PAGE_SIZE,
    sort: [{ field: "period_end", direction: "desc" }],
    filters: [{ field: "sa_status", operator: "eq", value: "active" }],
  });
  return page.items.map((sa) => {
    const sisa = sa.total_quota_qty - sa.allocated_quota_qty;
    const kindLabel =
      sa.agreement_type?.toLowerCase() === "fakultatif"
        ? "Fakultatif"
        : sa.agreement_type?.toLowerCase() === "doping"
          ? "Doping"
          : sa.agreement_type?.toLowerCase() === "base"
            ? "Base"
            : undefined;
    return {
      id: sa.id,
      label: sa.sa_number,
      sublabel: [kindLabel, sa.supplier_name ?? "—", `sisa ${formatNumber(sisa)}`].filter(Boolean).join(" · "),
      disabled: sisa <= 0,
      agreementType: sa.agreement_type,
      periodStart: sa.period_start.slice(0, 10),
      periodEnd: sa.period_end.slice(0, 10),
    };
  });
}

/**
 * The service's proposal, which orders the stops as well as packing them.
 *
 * `dasar` says so, and it is the one line the two adapters are meant to differ
 * on: the browser packer has no coordinates and says it groups by capacity
 * alone, while this one can honestly claim the route was considered.
 */
async function suggestAssignment(planId: string): Promise<AssignmentSuggestion> {
  const board = await send<BoardResponse>(
    "post",
    `/distribution/orders/${planId}/suggest-assignment`,
  );

  const trips: SuggestedTrip[] = board.trips.map((trip) => ({
    tripNo: trip.trip_no,
    driverId: trip.driver_id,
    driver: trip.driver_name,
    vehicleId: trip.vehicle_id,
    armada: trip.plate,
    kapasitas: trip.capacity_qty,
    muatan: trip.load_qty,
    muatanBerisiko: trip.at_risk_qty,
    stops: trip.stops.map(
      (stop): SuggestedStop => ({
        outletId: stop.outlet_id,
        outlet: stop.outlet_name,
        jumlahUnit: stop.qty,
        urutan: stop.sequence_no,
        lunas: stop.funded,
        eta: stop.eta,
        lewatJamTutup: stop.after_closing,
      }),
    ),
    berangkat: trip.planned_departure_time,
  }));

  const unroutable: UnroutableStop[] = board.unroutable.map((stop) => ({
    outletId: stop.outlet_id,
    outlet: stop.outlet_name,
    jumlahUnit: stop.qty,
    alasan: stop.reason,
  }));

  const km = (board.summary.distance_m / 1000).toLocaleString(NUMBER_LOCALE, {
    maximumFractionDigits: 1,
  });
  const selesai = board.summary.finish_eta ? `, selesai ± ${board.summary.finish_eta}` : "";
  // Silent when straight-line, which has been the only source this ever had
  // until an on-prem router existed — flagging the ordinary case would just be
  // noise. Road distance is the exception worth telling a dispatcher about,
  // since "± 15 km" reads as a much firmer promise than the haversine estimate
  // it usually is.
  const jarak = board.summary.distance_source === "road" ? " (jarak jalan)" : "";
  return {
    trips,
    unroutable,
    dasar:
      `Dikelompokkan per kapasitas armada dan diurutkan menurut jarak antar ` +
      `${"titik singgah"}: total ± ${km} km${jarak} untuk ${board.summary.trips} rit${selesai}.`,
  };
}

/**
 * Prints the route sheet handed to drivers at the depot.
 *
 * The module header's own gap — no address, no clock time on the order-item
 * response — is only half true now. `getOutletList()` (already real) supplies
 * the address; the clock time still does not exist anywhere in the schema
 * (`toPlanRows`'s own `jamPengiriman: "—"` already says so for the live
 * planning screen), so the sheet shows the same placeholder the screen does
 * rather than inventing one.
 */
export async function printRouteSheet(planId: string): Promise<void> {
  const [plan, rows, settings, outlets] = await Promise.all([
    getPlan(planId),
    getPlanDetail(planId),
    getSettings(),
    getOutletList(),
  ]);
  const outletById = new Map(outlets.map((o) => [o.id, o]));
  const total = rows.reduce((s, r) => s + r.jumlahUnit, 0);
  const fmt = (n: number) => formatNumber(n);
  // By run and stop position -- the order a driver actually drives it in, not
  // merely grouped by trip number with whatever order the rows arrived in.
  const ordered = [...rows].sort(compareStops);
  // Every value below that someone typed -- outlet and crew names, addresses,
  // the agency's own labels -- is escaped: the print frame shares the
  // console's origin, so markup in a name would run as the signed-in user.
  const e = escapeHtml;

  printDocument(
    `${plan.kode} · Lembar Rute`,
    `
    <p class="eyebrow">${e(settings.namaPerusahaan || "—")} · Agen ${e(settings.nomorAgen || "—")}</p>
    <h1>Lembar Rute Distribusi</h1>
    <hr class="rule" />
    <div class="meta">
      <div>Kode rencana<strong class="code">${e(plan.kode)}</strong></div>
      <div>Tanggal<strong>${new Date(plan.tanggal).toLocaleDateString("id-ID", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })}</strong></div>
      <div>Status<strong>${e(plan.status)}</strong></div>
      <div>Titik singgah<strong>${ordered.length}</strong></div>
    </div>
    <table>
      <thead>
        <tr>
          <th>#</th><th>Jam</th><th>${e(outletLabelTitle())}</th><th>Alamat</th><th>Sopir · Kernet / Armada</th>
          <th style="text-align:right">${e(unitLabelTitle())}</th><th style="width:90px">Diterima</th>
        </tr>
      </thead>
      <tbody>
        ${ordered
          .map((r) => {
            const pkl = outletById.get(r.outletId);
            return `<tr>
              <td class="code">${e(r.urutan ?? "—")}</td>
              <td class="code">${e(r.jamPengiriman)}</td>
              <td>${e(r.outlet)}</td>
              <td>${pkl ? `${e(pkl.alamat)}, Kec. ${e(pkl.kecamatan)}` : "—"}</td>
              <td>${r.driverId ? `${e(r.driver)}${r.kernet ? `<br />Kernet: ${e(r.kernet)}` : ""}<br /><span class="code">${e(r.vehicle)}</span>` : "Belum ditetapkan"}</td>
              <td class="num">${fmt(r.jumlahUnit)}</td>
              <td></td>
            </tr>`;
          })
          .join("")}
      </tbody>
      <tfoot><tr><td colspan="5">Total muatan</td><td class="num">${fmt(total)}</td><td></td></tr></tfoot>
    </table>
    <div class="sign">
      <div>Petugas gudang<span></span></div>
      <div>Koordinator distribusi<span>${e(plan.dikonfirmasiOleh ?? "")}</span></div>
    </div>`,
  );
}

export const distributionApiHttp: DistributionApi = {
  getPlanList,
  getPlan,
  getPlanHistory,
  getPlanDetail,
  getMonthlyGrid,
  getPaymentBoard,
  createPlan,
  createSourcePlan,
  recordLateSourcePlan,
  getUnplannedFakultatif,
  saveDraft,
  confirmPlan,
  cancelDistributionPlan,
  getOutletOptions,
  getProductOptions,
  getSAProductOptions,
  getDriverOptions,
  getKernetOptions,
  getVehicleOptions,
  getActiveSaOptions,
  getSAOutletPlan,
  suggestAssignment,
  applyAssignment,
  dispatchTrip,
  getCreditApprovers,
};
