/**
 * Schedule agreements, against the real API.
 *
 * This is also where the language boundary sits. The backend speaks English and
 * matches its own schema; the UI domain model is Indonesian (`nomorSA`,
 * `periodeMulai`, `sisaKuota`). Mapping here rather than renaming either side
 * keeps the backend consistent with its published contract and leaves every
 * component untouched — the direction technical-gaps 2.4 chose.
 */
import { getAllPages, getOne, send, upload } from "@/lib/api";
import { shareInFlight } from "@/lib/inFlight";
import type { FilterSpec } from "@/lib/listQuery";
import { getActiveScope, scopeKey } from "@/lib/scope";
import type {
  BaseReference,
  PlanningCutoverReport,
  QuotaSummary,
  SAImportSummary,
  SIM3LONApplied,
  SIM3LONLiveCandidate,
  SIM3LONSyncHealth,
  SIM3LONApplyReview,
  SIM3LONPreview,
  SIM3LONReconciliationPreview,
  SIM3LONVarianceReport,
  ScheduleAgreement,
  SAFilterParams,
  SAStatus,
  UploadSAPayload,
} from "../types";
import type { ScheduleAgreementApi } from "./contract";

/** Mirrors the backend's AgreementResponse exactly. */
interface AgreementResponse {
  id: string;
  sa_number: string;
  agreement_type: string;
  is_time_limited: boolean;
  supplier_name?: string;
  supplier_reference?: string;
  period_start: string;
  period_end: string;
  sa_status: string;
  offered_at?: string;
  redeem_by?: string;
  redeemed_at?: string;
  is_lapsed: boolean;
  source: string;
  total_quota_qty: number;
  allocated_quota_qty: number;
  used_quota_qty: number;
  products: AgreementProductQuota[];
  notes?: string;
  version: number;
  created_at: string;
  updated_at: string;
}

interface AgreementProductQuota {
  product_id: string;
  product_name: string;
  total_quota_qty: number;
  allocated_quota_qty: number;
  used_quota_qty: number;
}

/** Mirrors the SIM3LON usecase's ImportSummaryResponse. */
interface ImportSummaryResponse {
  file_name?: string;
  supplier_name?: string;
  checksum_sha256?: string;
  imported_at?: string;
  outlets: Array<{
    registration_code: string;
    name: string;
    allocation_qty: number;
    normal_qty: number;
    fakultatif_qty: number;
    remaining_qty: number;
    opening_qty?: number;
  }>;
}

interface SIM3LONSyncHealthResponse {
  last_success_at: string | null;
  failing_since: string | null;
  last_failure_at: string | null;
  last_error_code: string | null;
}

interface SIM3LONLiveCandidateResponse {
  id: string;
  period: string;
  fetched_at: string;
  status: string;
  duplicate: boolean;
  checksum_sha256: string;
  outlet_count: number;
  applied_to_sa: boolean;
  review_reason?: string;
}

function toLiveCandidate(row: SIM3LONLiveCandidateResponse): SIM3LONLiveCandidate {
  return {
    id: row.id, period: row.period, fetchedAt: row.fetched_at,
    status: row.status, duplicate: row.duplicate, checksum: row.checksum_sha256,
    outletCount: row.outlet_count, appliedToSA: row.applied_to_sa,
    reviewReason: row.review_reason,
  };
}

/**
 * The backend's lifecycle mapped onto the console's four words.
 *
 * `amended` shows as Selesai because a superseded agreement is finished from
 * the agent's point of view — the replacement is the live one. `cancelled` is
 * deliberately absent: the list filters deleted rows out already, and a word
 * for a state nobody can reach is a word to explain.
 */
const STATUS_TO_DOMAIN: Record<string, SAStatus> = {
  draft: "Draf",
  active: "Aktif",
  completed: "Selesai",
  amended: "Selesai",
  cancelled: "Selesai",
};

/**
 * "Limit" is derived, not a backend state.
 *
 * The console shows an agreement as Limit when its quota is spoken for. The
 * backend has no such status because it is arithmetic, not a lifecycle step —
 * and storing it would need something to flip it the moment an allocation
 * changed.
 */
function statusOf(row: AgreementResponse): SAStatus {
  const mapped = STATUS_TO_DOMAIN[row.sa_status] ?? "Draf";
  if (mapped === "Aktif" && row.total_quota_qty > 0 && row.allocated_quota_qty >= row.total_quota_qty) {
    return "Limit";
  }
  return mapped;
}

/** Whole days until the period closes; negative once it has passed. */
function daysUntil(iso: string): number {
  const end = new Date(iso + "T00:00:00Z").getTime();
  const today = new Date();
  const midnight = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((end - midnight) / 86_400_000);
}

function toDomain(row: AgreementResponse): ScheduleAgreement {
  return {
    id: row.id,
    nomorSA: row.sa_number,
    jenis: row.agreement_type,
    supplier: row.supplier_name ?? "—",
    periodeMulai: row.period_start,
    periodeBerakhir: row.period_end,
    totalKuota: row.total_quota_qty,
    sudahDidistribusikan: row.used_quota_qty,
    sisaKuota: Math.max(0, row.total_quota_qty - row.used_quota_qty),
    status: statusOf(row),
    sisaHari: daysUntil(row.period_end),
    catatan: row.notes,
    // The uploaded document's name is not on the agreement: it belongs to the
    // import that carried it, and an agreement can have several. Left absent
    // rather than guessed at until the console reads import batches.
    namaDokumen: undefined,
    // The backend records WHO through created_by and does not publish it. What
    // it does publish is HOW, which is the more useful of the two here: a
    // figure the supplier stated and one the system derived are different
    // things, and only one of them settles an argument.
    diunggahOleh: row.source === "manual" ? "Entri manual" : row.source,
    diunggahPada: row.created_at,
    // Plans drawing on this agreement. Not exposed yet; 0 rather than a
    // fabricated count.
    jumlahRencana: 0,
    products: (row.products ?? []).map((p) => ({
      productId: p.product_id,
      productName: p.product_name,
      totalKuota: p.total_quota_qty,
      dialokasikan: p.allocated_quota_qty,
      terpakai: p.used_quota_qty,
      sisaKuota: Math.max(0, p.total_quota_qty - p.allocated_quota_qty),
    })),
  };
}

function toImportSummary(row: ImportSummaryResponse | null): SAImportSummary | null {
  if (!row) return null;
  return {
    namaBerkas: row.file_name,
    supplier: row.supplier_name,
    checksum: row.checksum_sha256,
    diimporPada: row.imported_at,
    outlets: (row.outlets ?? []).map((o) => ({
      registrationCode: o.registration_code,
      nama: o.name,
      alokasi: o.allocation_qty,
      normal: o.normal_qty,
      fakultatif: o.fakultatif_qty,
      sisa: o.remaining_qty,
      saldoAwal: o.opening_qty ?? 0,
    })),
  };
}

/** The console's status words, back to the backend's. */
const STATUS_TO_WIRE: Partial<Record<SAStatus, string>> = {
  Draf: "draft",
  Aktif: "active",
  Selesai: "completed",
};

/**
 * The branch an agreement is recorded against.
 *
 * The upload form does not ask, and for the client it does not need to: each PT
 * is a tenant with one branch — the pool the trucks load from — and
 * `core.branches.is_default` marks it. A tenant that grows a second site will
 * need the form to ask, and that is the moment to add the field rather than
 * now, when every answer would be the same one.
 */
async function defaultBranchID(): Promise<string> {
  const page = await getAllPages<{ id: string; is_default: boolean }>("/branches", {
    pageSize: 100,
  });
  const preferred = page.items.find((b) => b.is_default) ?? page.items[0];
  if (!preferred) {
    throw new Error(
      "Perusahaan ini belum punya cabang, jadi SA belum bisa dicatat. Buat cabang lebih dulu.",
    );
  }
  return preferred.id;
}

interface DefaultProductResponse {
  default_product_code: string | null;
}

interface SIM3LONPreviewResponse {
  id: string;
  status: string;
  duplicate: boolean;
  can_apply: boolean;
  period_month: string;
  file_name: string;
  checksum_sha256: string;
  outlet_count: number;
  matched_count: number;
  missing_outlets: Array<{ registration_code: string; name: string; reason: string }>;
  issues: Array<{ line: number; column?: string; value?: string; reason: string }>;
  totals: {
    allocation_qty: number;
    normal_qty: number;
    fakultatif_qty: number;
    remaining_qty: number;
    grand_total_qty: number;
  };
  changes: {
    allocation_changed: number;
    daily_changed: number;
    new_outlets: number;
    removed_outlets: number;
  };
}

interface SIM3LONApplyResponse {
  id: string;
  base_schedule_agreement_id: string;
  fakultatif_schedule_agreement_id?: string;
  outlet_targets_written: number;
  daily_targets_written: number;
}

interface SIM3LONReconciliationResponse {
  candidate_batch_id: string;
  expected_predecessor_batch_id: string | null;
  source_created_at: string;
  review_ready: boolean;
  expected_plan_versions: Array<{ plan_id: string; version: number; status: string }>;
  changes: Array<{
    plan_id?: string;
    outlet_id: string;
    product_id: string;
    operational_date: string;
    baseline_qty: number;
    current_qty: number | null;
    proposed_qty: number;
    classification: SIM3LONReconciliationPreview["changes"][number]["classification"];
    non_draft_discrepancy: boolean;
    crew_assignment_affected: boolean;
  }>;
  blockers: WireBlocker[];
  planning_start_date?: string;
  opening_balance_delta?: number;
  variance_count?: number;
}

interface WireBlocker {
  code: string;
  message: string;
  plan_id?: string;
  registration_code?: string;
}

/** Mirrors the SIM3LON usecase's CutoverResponse. */
export interface PlanningCutoverResponse {
  branch_id: string;
  current_planning_start_date: string | null;
  planning_start_date: string;
  dry_run: boolean;
  applied: boolean;
  scopes: Array<{
    batch_id: string;
    product_id: string;
    period_month: string;
    source_kind?: "normal" | "fakultatif";
    quota_total: number;
    allocated_before: number;
    allocated_after: number;
    used_before: number;
    used_after: number;
    opening_before: number;
    opening_after: number;
    revenue_before?: number;
    revenue_after?: number;
    outlets: Array<{ outlet_id: string; opening_before: number; opening_after: number }>;
  }>;
  blockers: WireBlocker[];
  warnings: WireBlocker[];
}

/** Mirrors the schedule agreement usecase's QuotaSummaryResponse. */
interface QuotaSummaryResponse {
  period_month: string;
  today?: string;
  today_qty?: number;
  days: Array<{
    date: string;
    qty: number;
    base_qty?: number;
    fakultatif_qty?: number;
    reference_qty?: number;
  }>;
  allocation_qty: number;
  delivered_qty: number;
  remaining_qty: number;
  outlet_count: number;
  kinds: Array<{ code: string; name: string; total_qty: number }>;
  reference_qty?: number | null;
  reference_remaining_qty?: number | null;
  today_reference_qty?: number;
}

/** Mirrors the SA import usecase's BaseReferenceResponse. */
interface BaseReferenceResponse {
  id: string;
  status: string;
  branch_id: string;
  period_month: string;
  file_name: string;
  rows: Array<{ supplier_name: string; days: number[]; total_qty: number }>;
  total_qty: number;
  applied_at?: string;
  applied_by?: string;
  current_total_qty?: number;
}

function toBaseReference(row: BaseReferenceResponse): BaseReference {
  return {
    id: row.id,
    status: row.status,
    periodMonth: row.period_month,
    fileName: row.file_name,
    rows: row.rows.map((r) => ({ supplierName: r.supplier_name, days: r.days, totalQty: r.total_qty })),
    totalQty: row.total_qty,
    appliedAt: row.applied_at ?? null,
    appliedBy: row.applied_by ?? null,
    currentTotalQty: row.current_total_qty ?? null,
  };
}

/** The scope bar's branch, else the pool agreements are recorded against. */
async function scopedBranchID(): Promise<string> {
  return getActiveScope().branchId ?? (await defaultBranchID());
}

/** Mirrors the SIM3LON usecase's VarianceResponse. */
export interface SIM3LONVarianceResponse {
  batch_id: string | null;
  planning_start_date: string | null;
  total_variance: number;
  rows: Array<{
    outlet_id: string;
    outlet_code: string;
    outlet_name: string;
    date: string;
    source_kind?: "normal" | "fakultatif";
    sim3lon_qty: number;
    committed_qty: number;
    delivered_qty: number;
    variance: number;
    kind: SIM3LONVarianceReport["rows"][number]["kind"];
  }>;
}

function toBlocker(blocker: WireBlocker) {
  return {
    code: blocker.code,
    message: blocker.message,
    planId: blocker.plan_id,
    registrationCode: blocker.registration_code,
  };
}

export function toPlanningCutover(row: PlanningCutoverResponse): PlanningCutoverReport {
  return {
    branchId: row.branch_id,
    currentPlanningStartDate: row.current_planning_start_date ?? null,
    planningStartDate: row.planning_start_date,
    dryRun: row.dry_run,
    applied: row.applied,
    scopes: (row.scopes ?? []).map((scope) => ({
      batchId: scope.batch_id,
      productId: scope.product_id,
      periodMonth: scope.period_month,
      sourceKind: scope.source_kind,
      quotaTotal: scope.quota_total,
      allocatedBefore: scope.allocated_before,
      allocatedAfter: scope.allocated_after,
      usedBefore: scope.used_before,
      usedAfter: scope.used_after,
      openingBefore: scope.opening_before,
      openingAfter: scope.opening_after,
      revenueBefore: scope.revenue_before ?? 0,
      revenueAfter: scope.revenue_after ?? 0,
      outlets: (scope.outlets ?? []).map((outlet) => ({
        outletId: outlet.outlet_id,
        openingBefore: outlet.opening_before,
        openingAfter: outlet.opening_after,
      })),
    })),
    blockers: (row.blockers ?? []).map(toBlocker),
    warnings: (row.warnings ?? []).map(toBlocker),
  };
}

export function toSIM3LONVariances(row: SIM3LONVarianceResponse): SIM3LONVarianceReport {
  return {
    batchId: row.batch_id ?? null,
    planningStartDate: row.planning_start_date ?? null,
    totalVariance: row.total_variance,
    rows: (row.rows ?? []).map((variance) => ({
      outletId: variance.outlet_id,
      outletCode: variance.outlet_code,
      outletName: variance.outlet_name,
      date: variance.date,
      sourceKind: variance.source_kind,
      sim3lonQty: variance.sim3lon_qty,
      committedQty: variance.committed_qty,
      deliveredQty: variance.delivered_qty,
      variance: variance.variance,
      kind: variance.kind,
    })),
  };
}

function toSIM3LONPreview(row: SIM3LONPreviewResponse): SIM3LONPreview {
  return {
    id: row.id,
    status: row.status,
    duplicate: row.duplicate,
    canApply: row.can_apply,
    month: row.period_month,
    fileName: row.file_name,
    checksum: row.checksum_sha256,
    outletCount: row.outlet_count,
    matchedCount: row.matched_count,
    missingOutlets: (row.missing_outlets ?? []).map((outlet) => ({
      registrationCode: outlet.registration_code,
      name: outlet.name,
      reason: outlet.reason,
    })),
    issues: row.issues ?? [],
    totals: {
      allocationQty: row.totals.allocation_qty,
      normalQty: row.totals.normal_qty,
      fakultatifQty: row.totals.fakultatif_qty,
      remainingQty: row.totals.remaining_qty,
      grandTotalQty: row.totals.grand_total_qty,
    },
    changes: {
      allocationChanged: row.changes.allocation_changed,
      dailyChanged: row.changes.daily_changed,
      newOutlets: row.changes.new_outlets,
      removedOutlets: row.changes.removed_outlets,
    },
  };
}

function toSIM3LONReconciliation(row: SIM3LONReconciliationResponse): SIM3LONReconciliationPreview {
  return {
    candidateBatchId: row.candidate_batch_id,
    expectedPredecessorBatchId: row.expected_predecessor_batch_id ?? null,
    sourceCreatedAt: row.source_created_at,
    reviewReady: row.review_ready,
    expectedPlanVersions: (row.expected_plan_versions ?? []).map((plan) => ({
      planId: plan.plan_id,
      version: plan.version,
      status: plan.status,
    })),
    changes: (row.changes ?? []).map((change) => ({
      planId: change.plan_id,
      outletId: change.outlet_id,
      productId: change.product_id,
      operationalDate: change.operational_date,
      baselineQty: change.baseline_qty,
      currentQty: change.current_qty ?? null,
      proposedQty: change.proposed_qty,
      classification: change.classification,
      nonDraftDiscrepancy: change.non_draft_discrepancy,
      crewAssignmentAffected: change.crew_assignment_affected,
    })),
    blockers: (row.blockers ?? []).map(toBlocker),
    planningStartDate: row.planning_start_date ?? null,
    openingBalanceDelta: row.opening_balance_delta ?? 0,
    varianceCount: row.variance_count ?? 0,
  };
}

function assertScope(originScope: readonly [string, string]): void {
  if (scopeKey().join("|") !== originScope.join("|")) {
    throw new Error("Perusahaan yang aktif sudah berganti. Unggah ulang berkasnya dari perusahaan yang benar.");
  }
}

export const saApiHttp: ScheduleAgreementApi = {
  async getSAList(filters?: SAFilterParams): Promise<ScheduleAgreement[]> {
    const specs: FilterSpec[] = [];
    if (filters?.status && filters.status !== "Semua") {
      // Limit has no wire equivalent — it is derived from quota — so filtering
      // by it narrows to active and lets the mapper decide.
      const wire = STATUS_TO_WIRE[filters.status as SAStatus] ?? "active";
      specs.push({ field: "sa_status", operator: "eq", value: wire });
    }

    const page = await getAllPages<AgreementResponse>("/schedule-agreements", {
      pageSize: 100,
      search: filters?.search,
      filters: specs,
    });

    let rows = page.items.map(toDomain);

    // Month and year are filtered here rather than on the wire: the backend
    // filters on sa_status and number, and adding a period filter for one
    // screen would put a query parameter in the contract that nothing else
    // wants. A hundred agreements is a page, not a scan.
    if (filters?.bulan || filters?.tahun) {
      rows = rows.filter((sa) => {
        const start = new Date(sa.periodeMulai + "T00:00:00Z");
        const monthOk = !filters.bulan || start.getUTCMonth() + 1 === filters.bulan;
        const yearOk = !filters.tahun || start.getUTCFullYear() === filters.tahun;
        return monthOk && yearOk;
      });
    }
    // Limit is derived after mapping, so it can only be filtered here.
    if (filters?.status === "Limit") {
      rows = rows.filter((sa) => sa.status === "Limit");
    }
    return rows;
  },

  async getSADetail(id: string): Promise<ScheduleAgreement> {
    return toDomain(await getOne<AgreementResponse>(`/schedule-agreements/${id}`));
  },

  async getImportSummary(id: string): Promise<SAImportSummary | null> {
    return toImportSummary(
      await getOne<ImportSummaryResponse | null>(`/schedule-agreements/${id}/import-summary`),
    );
  },

  async uploadSA(payload: UploadSAPayload): Promise<ScheduleAgreement> {
    const created = await send<AgreementResponse>("post", "/schedule-agreements", {
      sa_number: payload.nomorSA,
      agreement_type: payload.jenisSA ?? "base",
      branch_id: await defaultBranchID(),
      supplier_name: payload.supplier,
      period_start: payload.periodeMulai,
      period_end: payload.periodeBerakhir,
      notes: payload.notes,
      // The quota the form asks for was dropped until now, so every manual
      // SA read 0 / 0 (Round 1 G18).
      products: [{ product_id: payload.produkId, total_quota_qty: payload.totalKuota }],
    });
    return toDomain(created);
  },

  async activateSA(id: string): Promise<ScheduleAgreement> {
    // The version is read first: activation is guarded by it, and sending a
    // stale one is how two people both think they activated an agreement.
    const current = await getOne<AgreementResponse>(`/schedule-agreements/${id}`);
    const updated = await send<AgreementResponse>(
      "post", `/schedule-agreements/${id}/activate`, { version: current.version });
    return toDomain(updated);
  },

  async deleteSA(id: string): Promise<void> {
    await send<null>("delete", `/schedule-agreements/${id}`);
  },

  async previewSIM3LON(file: File, supplierName: string, productId: string): Promise<SIM3LONPreview> {
    const originScope = scopeKey();
    const branchId = await defaultBranchID();
    assertScope(originScope);
    const preview = await upload<SIM3LONPreviewResponse>(
      "/sim3lon-imports/preview",
      file,
      "file",
      60_000,
      { branch_id: branchId, product_id: productId, supplier_name: supplierName },
    );
    assertScope(originScope);
    return toSIM3LONPreview(preview);
  },

  async getSIM3LONReconciliation(batchId: string): Promise<SIM3LONReconciliationPreview> {
    const originScope = scopeKey();
    const preview = await getOne<SIM3LONReconciliationResponse>(
      `/sim3lon-imports/${batchId}/reconciliation-preview`,
    );
    assertScope(originScope);
    return toSIM3LONReconciliation(preview);
  },

  async applySIM3LON(batchId: string, review?: SIM3LONApplyReview): Promise<SIM3LONApplied> {
    const originScope = scopeKey();
    const body = review
      ? {
          expected_predecessor_batch_id: review.expectedPredecessorBatchId,
          accepted_plans: review.acceptedPlans.map((plan) => ({
            plan_id: plan.planId,
            expected_version: plan.expectedVersion,
          })),
        }
      : undefined;
    const applied = await send<SIM3LONApplyResponse>(
      "post",
      `/sim3lon-imports/${batchId}/apply`,
      body,
    );
    assertScope(originScope);
    return {
      id: applied.id,
      baseAgreementId: applied.base_schedule_agreement_id,
      fakultatifAgreementId: applied.fakultatif_schedule_agreement_id,
      outletTargetsWritten: applied.outlet_targets_written,
      dailyTargetsWritten: applied.daily_targets_written,
    };
  },

  async syncLivePenyaluran(period: string): Promise<SIM3LONLiveCandidate> {
    const originScope = scopeKey();
    const candidate = await send<SIM3LONLiveCandidateResponse>(
      "post", `/integrations/sim3lon/sa-sync?period=${encodeURIComponent(period)}`, undefined,
      { timeout: 120_000 },
    );
    assertScope(originScope);
    return toLiveCandidate(candidate);
  },

  async getLivePenyaluranCandidates(period: string): Promise<SIM3LONLiveCandidate[]> {
    const originScope = scopeKey();
    const candidates = await getOne<SIM3LONLiveCandidateResponse[]>(
      `/integrations/sim3lon/sa-candidates?period=${encodeURIComponent(period)}`,
    );
    assertScope(originScope);
    return candidates.map(toLiveCandidate);
  },

  async getSIM3LONSyncHealth(): Promise<SIM3LONSyncHealth> {
    const originScope = scopeKey();
    const health = await getOne<SIM3LONSyncHealthResponse>("/integrations/sim3lon/sync-health");
    assertScope(originScope);
    return {
      lastSuccessAt: health.last_success_at ?? undefined,
      failingSince: health.failing_since ?? undefined,
      lastFailureAt: health.last_failure_at ?? undefined,
      lastErrorCode: health.last_error_code ?? undefined,
    };
  },

  async setPlanningCutover(planningStartDate: string, dryRun: boolean): Promise<PlanningCutoverReport> {
    const originScope = scopeKey();
    const branchId = await defaultBranchID();
    assertScope(originScope);
    const report = await send<PlanningCutoverResponse>(
      "post",
      `/branches/${branchId}/planning-cutover`,
      { planning_start_date: planningStartDate, dry_run: dryRun },
    );
    assertScope(originScope);
    return toPlanningCutover(report);
  },

  async getSIM3LONVariances(productId: string, month: string): Promise<SIM3LONVarianceReport> {
    const originScope = scopeKey();
    const branchId = await defaultBranchID();
    const params = new URLSearchParams({ product_id: productId, month });
    const report = await getOne<SIM3LONVarianceResponse>(
      `/branches/${branchId}/sim3lon-variances?${params.toString()}`,
    );
    assertScope(originScope);
    return toSIM3LONVariances(report);
  },

  async getQuotaSummary(month: string): Promise<QuotaSummary> {
    const originScope = scopeKey();
    // The branch picked in the scope bar when there is one; consolidated
    // scope falls back to the pool agreements are recorded against.
    const branchId = await scopedBranchID();
    // Beranda's tile and the Kuota cabang card read the same month at once.
    const path = `/branches/${branchId}/quota-summary?${new URLSearchParams({ month }).toString()}`;
    const row = await shareInFlight(path, () => getOne<QuotaSummaryResponse>(path));
    assertScope(originScope);
    return {
      periodMonth: row.period_month,
      today: row.today ?? null,
      todayQty: row.today_qty ?? null,
      days: row.days.map((day) => ({
        date: day.date,
        qty: day.qty,
        baseQty: day.base_qty,
        fakultatifQty: day.fakultatif_qty,
        referenceQty: day.reference_qty ?? null,
      })),
      allocationQty: row.allocation_qty,
      deliveredQty: row.delivered_qty,
      remainingQty: row.remaining_qty,
      outletCount: row.outlet_count,
      kinds: row.kinds.map((kind) => ({ code: kind.code, name: kind.name, totalQty: kind.total_qty })),
      referenceQty: row.reference_qty ?? null,
      referenceRemainingQty: row.reference_remaining_qty ?? null,
      todayReferenceQty: row.today_reference_qty ?? null,
    };
  },

  async previewBaseReference(file: File, month: string): Promise<BaseReference> {
    const originScope = scopeKey();
    const branchId = await scopedBranchID();
    assertScope(originScope);
    const preview = await upload<BaseReferenceResponse>(
      `/branches/${branchId}/sa-base-references/preview`, file, "file", 60_000, { period_month: month });
    assertScope(originScope);
    return toBaseReference(preview);
  },

  async applyBaseReference(id: string): Promise<BaseReference> {
    const originScope = scopeKey();
    const applied = await send<BaseReferenceResponse>("post", `/sa-base-references/${id}/apply`);
    assertScope(originScope);
    return toBaseReference(applied);
  },

  async getBaseReference(month: string): Promise<BaseReference | null> {
    const originScope = scopeKey();
    const branchId = await scopedBranchID();
    const row = await getOne<BaseReferenceResponse | null>(
      `/branches/${branchId}/sa-base-reference?${new URLSearchParams({ month }).toString()}`);
    assertScope(originScope);
    return row ? toBaseReference(row) : null;
  },

  async getSupplierOptions(): Promise<string[]> {
    const page = await getAllPages<AgreementResponse>("/schedule-agreements", { pageSize: 100 });
    const seen = new Set<string>();
    for (const row of page.items) {
      if (row.supplier_name) seen.add(row.supplier_name);
    }
    return [...seen].sort();
  },

  async getSIM3LONDefaultProduct(): Promise<string | null> {
    const row = await getOne<DefaultProductResponse>("/sim3lon-imports/default-product");
    return row.default_product_code;
  },

  async setSIM3LONDefaultProduct(code: string | null): Promise<string | null> {
    const row = await send<DefaultProductResponse>("put", "/sim3lon-imports/default-product", {
      default_product_code: code,
    });
    return row.default_product_code;
  },
};
