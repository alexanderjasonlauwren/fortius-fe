import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Loader2, RefreshCw } from "lucide-react";
import { scopeKey } from "@/lib/scope";
import { useDeskMutation } from "@/hooks/useDeskMutation";
import { syncLivePenyaluran } from "@/features/sa/api/saApi";
import { currentJakartaMonth } from "@/features/sa/lib/period";
import { PERMISSIONS } from "@/features/rbac/permissions";
import { getSettings } from "@/features/settings/api/settingsApi";
import { offDayName } from "@/features/distribution/lib/workingDay";
import { saForDate } from "@/features/distribution/lib/saForDate";
import { useDistributionPlan } from "@/features/distribution/hooks/useDistributionPlan";
import { PlanListPanel } from "@/features/distribution/components/PlanListPanel";
import { PlanDetailPanel } from "@/features/distribution/components/PlanDetailPanel";
import { AllocationMatrixPanel } from "@/features/distribution/components/AllocationMatrixPanel";
import { SourcePlanStatus } from "@/features/distribution/components/SourcePlanStatus";
import { Sim3lonAdjustmentPanel } from "@/features/distribution/components/Sim3lonAdjustmentPanel";
import { UnplannedFakultatifBanner } from "@/features/distribution/components/UnplannedFakultatifBanner";
import { LateSourcePlanDialog, type LateSourceDay } from "@/features/distribution/components/LateSourcePlanDialog";
import { useSim3lonAdjustment } from "@/features/distribution/hooks/useSim3lonAdjustment";
import { getCreditApprovers } from "@/features/distribution/api/distributionApi";
import { getSourcePlanReview } from "@/features/distribution/api/sourcePlanReview";
import { sourcePlanMessage } from "@/features/distribution/api/sourcePlanReview.contract";
import type { CreditOverrideInput } from "@/features/distribution/api/contract";
import type { ApplyAdjustmentOptions, Sim3lonAdjustment } from "@/features/distribution/api/sim3lonAdjustment.contract";
import { busyCrewOf, creditBreachOf, type BusyCrewBlock, type CreditBreach } from "@/features/distribution/lib/creditBreach";
import { useAuthStore } from "@/features/auth/store/authStore";
import { ApiError } from "@/lib/api";
import { PageHeader } from "@/components/common/PageHeader";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Field, SelectInput, TextInput, TextareaInput } from "@/components/common/Field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatDateLong, formatNumber } from "@/lib/format";
import { todayIso } from "@/lib/date";
import type { PlanRow } from "@/features/distribution/types";
import { outletLabel, unitLabel } from "@/lib/lexicon";

/** How the dispatch refuses the approver named, rather than the run. */
const APPROVER_REFUSALS = new Set(["CONFLICT", "CONSTRAINT_VIOLATED"]);

function tomorrowIso() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The day's driver, truck and kernet, only when every stop shares them. */
function dayCrew(rows: PlanRow[]) {
  const only = (values: (string | null | undefined)[]) => {
    const set = new Set(values.filter((v): v is string => !!v));
    return set.size === 1 ? [...set][0] : "";
  };
  return {
    driverId: only(rows.map((r) => r.driverId)),
    vehicleId: only(rows.map((r) => r.vehicleId)),
    kernetId: only(rows.map((r) => r.kernetId)),
  };
}

export function DistributionPage() {
  const {
    intakePolicy,
    sourceReview,
    fillSourceMutation,
    planList,
    planDetail,
    selectedPlan,
    isLoadingList,
    isLoadingDetail,
    selectedPlanId,
    setSelectedPlanId,
    outletOptions,
    vehicleOptions,
    kernetOptions,
    productOptions,
    saProductOptions,
    driverOptions,
    saOptions,
    unplannedFakultatif,
    saveDraftMutation,
    confirmPlanMutation,
    dispatchTripMutation,
    createPlanMutation,
    createFakultatifSourceMutation,
    recordLateSourcePlanMutation,
    cancelPlanMutation,
    printMutation,
  } = useDistributionPlan();

  const { adjustment, applyMutation: adjustMutation, lateMutation, enabled: adjustmentShown } =
    useSim3lonAdjustment(selectedPlan, setSelectedPlanId);

  const [creating, setCreating] = useState(false);
  const [lateEntry, setLateEntry] = useState<{ day: LateSourceDay; sourceKind: "normal" | "fakultatif" } | null>(null);
  const [view, setView] = useState<"daily" | "allocation">("daily");
  const [newDate, setNewDate] = useState(tomorrowIso());
  const [newSaId, setNewSaId] = useState("");
  // The layout's own query, so this reads the cache rather than asking again.
  const settings = useQuery({ queryKey: [...scopeKey(), "settings"],
    queryFn: getSettings,
    staleTime: 5 * 60_000,
  });
  const newDateOff = offDayName(newDate, settings.data?.operasi.hariKerja);
  /**
   * A credit-limit breach a dispatch or mid-rit append refused, waiting on a
   * second approver (D3 A-Step 2/3). Accumulates overrides across multi-stop
   * retries so each resolved breach stays included on the next attempt.
   */
  const [overrideDialog, setOverrideDialog] = useState<
    | { kind: "dispatch"; tripId: string; breach: CreditBreach; message: string; overrides: CreditOverrideInput[] }
    | {
        kind: "append";
        planId: string;
        fingerprint: string;
        options: ApplyAdjustmentOptions;
        breach: CreditBreach;
        message: string;
        overrides: CreditOverrideInput[];
      }
    | null
  >(null);
  const [busyBlock, setBusyBlock] = useState<BusyCrewBlock | null>(null);
  const [secondApproverId, setSecondApproverId] = useState("");
  const [overrideReason, setOverrideReason] = useState("");

  // Exactly the people the dispatch accepts, less the signed-in user: naming
  // yourself is refused (ck_deliveries_credit_override).
  const me = useAuthStore((s) => s.user?.id);
  const canSyncSIM3LON = useAuthStore((s) => s.hasPermission(PERMISSIONS.SA_IMPORT));
  const canApproveDistribution = useAuthStore((s) => s.hasPermission(PERMISSIONS.DISTRIBUTION_APPROVE));
  const syncPeriod = selectedPlan?.tanggal?.slice(0, 7) || currentJakartaMonth();
  const quickSyncMutation = useDeskMutation({
    mutationFn: (period: string) => syncLivePenyaluran(period),
    errorTitle: "Sinkronisasi SIM3LON gagal",
    success: (candidate) => ({
      title: candidate.appliedToSA ? "Data SIM3LON terbaru diterapkan" : "Data SIM3LON ditarik",
      description: candidate.appliedToSA
        ? "Perbandingan rencana hari ini diperbarui otomatis."
        : candidate.reviewReason || "Periksa tarikan terbaru di halaman SA.",
      ...(candidate.appliedToSA ? {} : { tone: "warning" as const }),
    }),
  });
  const newPlanReview = useQuery({
    queryKey: [...scopeKey(), "source-plan-review", newSaId, newDate],
    queryFn: () => getSourcePlanReview(newSaId, newDate),
    enabled: creating && !intakePolicy.allowsManualIntake && !!newSaId && !!newDate,
  });
  const approvers = useQuery({
    queryKey: [...scopeKey(), "credit-approvers"],
    queryFn: getCreditApprovers,
    enabled: !!overrideDialog,
  });
  const approverChoices = (approvers.data ?? []).filter((a) => a.id !== me);
  const [confirming, setConfirming] = useState(false);
  // The rit "Berangkatkan" was pressed on. Leaving issues surat jalan and
  // invoices at once and has no undo, so it asks first.
  const [dispatchAsk, setDispatchAsk] = useState<{ tripId: string; rows: PlanRow[] } | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const total = planDetail.reduce((s, r) => s + r.jumlahUnit, 0);
  const drafts = planList.filter((p) => p.status === "Draf").length;
  const isManualNonBasePlan =
    !!selectedPlan &&
    !selectedPlan.sourceManaged &&
    (selectedPlan.agreementType?.toLowerCase() === "fakultatif" ||
      selectedPlan.agreementType?.toLowerCase() === "doping");
  const allowsManualDemand =
    !selectedPlan?.sourceManaged && (intakePolicy.allowsManualIntake || isManualNonBasePlan);
  const sourceBlocked =
    !intakePolicy.allowsManualIntake &&
    !isManualNonBasePlan &&
    (!sourceReview.isSuccess || sourceReview.data.status !== "ready");
  const selectedNewSa = saOptions.find((s) => s.id === newSaId);
  const selectedNewSaKind = selectedNewSa?.agreementType?.toLowerCase();
  const isSelectedNewSaNonBase = selectedNewSaKind === "fakultatif" || selectedNewSaKind === "doping";
  const matchingPastUnplanned = unplannedFakultatif.find(
    (day) => day.isPast && day.date === newDate && day.agreementId === newSaId,
  );
  const newPlanReviewQty = (newPlanReview.data?.rows ?? []).reduce((sum, row) => sum + row.jumlah, 0);

  const handleSaveDraft = (rows: PlanRow[]) => {
    if (selectedPlan) {
      saveDraftMutation.mutate({
        planId: selectedPlan.id,
        rows,
        version: selectedPlan.version,
        sourceManaged: selectedPlan.sourceManaged,
      });
    }
  };

  const handleDispatchTrip = (tripId: string) => {
    setDispatchAsk(null);
    setBusyBlock(null);
    dispatchTripMutation.mutate(
      { tripId },
      {
        onError: (error) => {
          const breach = creditBreachOf(error);
          if (breach) {
            setOverrideDialog({ kind: "dispatch", tripId, breach, message: error.message, overrides: [] });
            return;
          }
          const busy = busyCrewOf(error);
          if (busy) setBusyBlock(busy);
        },
      },
    );
  };

  const handleApplyAdjustment = (current: Sim3lonAdjustment, options?: ApplyAdjustmentOptions) => {
    adjustMutation.mutate(
      { planId: current.planId, fingerprint: current.fingerprint, options },
      {
        onError: (error) => {
          const breach = creditBreachOf(error);
          if (breach && options?.targetTripId) {
            setOverrideDialog({
              kind: "append",
              planId: current.planId,
              fingerprint: current.fingerprint,
              options,
              breach,
              message: error.message,
              overrides: [],
            });
          }
        },
      },
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Operasi harian"
        title="Perencanaan Distribusi"
        description="Tinjau alokasi dan tetapkan armada untuk satu hari pengiriman. Kuota SA dipesan begitu titik singgah disimpan; surat jalan terbit saat rit berangkat."
        actions={
          canSyncSIM3LON && !intakePolicy.allowsManualIntake ? (
            <Button
              size="sm"
              variant="outline"
              disabled={quickSyncMutation.isPending}
              onClick={() => quickSyncMutation.mutate(syncPeriod)}
            >
              {quickSyncMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {quickSyncMutation.isPending ? "Menarik SIM3LON…" : "Sinkronkan SIM3LON"}
            </Button>
          ) : undefined
        }
        meta={
          <span className="text-xs text-ink-muted">
            {planList.length} rencana tercatat · {drafts} masih draf
          </span>
        }
      />

      {busyBlock ? (
        <section
          role="alert"
          aria-label="Rit masih berjalan"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rust/40 bg-rust-soft/30 px-4 py-3 text-sm text-ink"
        >
          <p className="min-w-0 flex-1">
            {busyBlock.message}
            {busyBlock.orderNumber ? (
              <span className="ml-1 text-xs text-ink-muted">
                (Rencana <span className="data text-ink">{busyBlock.orderNumber}</span>)
              </span>
            ) : null}
          </p>
          <div className="flex items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <Link to="/monitoring">Buka Rit {busyBlock.tripNo} di Monitoring</Link>
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setBusyBlock(null)}>
              Tutup
            </Button>
          </div>
        </section>
      ) : null}

      {!intakePolicy.allowsManualIntake && unplannedFakultatif.length > 0 ? (
        <UnplannedFakultatifBanner
          days={unplannedFakultatif}
          isCreating={createFakultatifSourceMutation.isPending}
          creatingKey={
            createFakultatifSourceMutation.variables
              ? `${createFakultatifSourceMutation.variables.batchId}:${createFakultatifSourceMutation.variables.tanggal}`
              : null
          }
          onCreatePlan={(day) =>
            createFakultatifSourceMutation.mutate({ batchId: day.batchId, tanggal: day.date })
          }
          onRecordLate={(day) => setLateEntry({ day, sourceKind: "fakultatif" })}
        />
      ) : null}

      {selectedPlan?.saId && !isManualNonBasePlan ? <SourcePlanStatus
        review={sourceReview.data}
        isLoading={sourceReview.isLoading}
        error={sourceReview.error}
        fillError={fillSourceMutation.variables?.id === selectedPlan.id ? fillSourceMutation.error : null}
        isFilling={fillSourceMutation.isPending && fillSourceMutation.variables?.id === selectedPlan.id}
        canFill={selectedPlan.status === "Draf" && !selectedPlan.sourceManaged && !isLoadingDetail && planDetail.length === 0}
        onRetry={() => {
          if (selectedPlan.status === "Draf" && !isLoadingDetail && planDetail.length === 0) fillSourceMutation.mutate(selectedPlan);
          else void sourceReview.refetch();
        }}
      /> : null}

      {selectedPlan && (adjustmentShown || selectedPlan.topupOf || selectedPlan.topups.length > 0) ? (
        <Sim3lonAdjustmentPanel
          plan={selectedPlan}
          adjustment={adjustment.data}
          isLoading={adjustment.isLoading}
          error={adjustment.error}
          isApplying={adjustMutation.isPending}
          onApply={handleApplyAdjustment}
          onOpenPlan={setSelectedPlanId}
          late={{
            drivers: driverOptions,
            vehicles: vehicleOptions,
            kernets: kernetOptions,
            crew: dayCrew(planDetail),
            isSaving: lateMutation.isPending,
            onRecord: (planId, late) => lateMutation.mutate({ planId, late }),
          }}
        />
      ) : null}

      <div className="flex w-fit rounded-lg border border-line bg-panel p-1">
        <Button
          size="sm"
          variant={view === "daily" ? "default" : "ghost"}
          onClick={() => setView("daily")}
        >
          Rencana harian
        </Button>
        <Button
          size="sm"
          variant={view === "allocation" ? "default" : "ghost"}
          onClick={() => setView("allocation")}
        >
          Matriks alokasi
        </Button>
      </div>

      {view === "allocation" ? (
        <AllocationMatrixPanel />
      ) : (
        <div className="grid min-h-[36rem] grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Pinned under the 4rem header at its own height, so a long month of
              plans scrolls inside the list and the detail beside it stays in view. */}
          <div className="lg:sticky lg:top-20 lg:col-span-3 lg:h-[calc(100vh-6rem)] lg:self-start">
            <PlanListPanel
              plans={planList}
              isLoading={isLoadingList}
              selectedId={selectedPlanId}
              onSelect={setSelectedPlanId}
              onCreate={() => {
                setNewSaId(saForDate(saOptions, saOptions.find((s) => !s.disabled)?.id ?? "", newDate));
                setCreating(true);
              }}
            />
          </div>

          <div className="lg:col-span-9">
            <PlanDetailPanel
              usualTripsPerDriver={settings.data?.operasi.maksRitPerSopir ?? undefined}
              allowsManualDemand={allowsManualDemand}
              sourceBlocked={sourceBlocked || fillSourceMutation.isPending}
              plan={selectedPlan}
              rows={planDetail}
              isLoading={isLoadingDetail}
              outletOptions={outletOptions}
              productOptions={productOptions}
              saProductOptions={saProductOptions}
              driverOptions={driverOptions}
              vehicleOptions={vehicleOptions}
              kernetOptions={kernetOptions}
              onSaveDraft={handleSaveDraft}
              onConfirm={() => setConfirming(true)}
              onCancelPlan={() => setCancelling(true)}
              onPrint={() => selectedPlanId && printMutation.mutate(selectedPlanId)}
              isSaving={saveDraftMutation.isPending}
              isConfirming={confirmPlanMutation.isPending}
              onDispatchTrip={(tripId, rows) => setDispatchAsk({ tripId, rows })}
              dispatchingTripId={
                dispatchTripMutation.isPending
                  ? (dispatchTripMutation.variables?.tripId ?? null)
                  : null
              }
            />
          </div>
        </div>
      )}

      {/* New plan */}
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Buat rencana distribusi</DialogTitle>
            <DialogDescription>
              Satu rencana untuk satu hari pengiriman. Rencana kosong belum memakai kuota; kuota SA dipesan begitu titik singgah disimpan.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <Field
              label="Tanggal pengiriman"
              htmlFor="tanggal"
              hint={
                newDateOff && (
                  <span className="text-signal-ink">
                    {newDateOff} bukan hari kerja di Pengaturan. Rencana tetap bisa dibuat.
                  </span>
                )
              }
              required
            >
              <TextInput
                id="tanggal"
                type="date"
                value={newDate}
                onChange={(e) => {
                  setNewDate(e.target.value);
                  setNewSaId(saForDate(saOptions, newSaId, e.target.value));
                }}
              />
            </Field>

            <Field
              label="SA"
              htmlFor="sa"
              hint="Hanya SA aktif yang masih punya sisa kuota."
              required
            >
              <SelectInput
                id="sa"
                value={newSaId}
                onChange={(e) => setNewSaId(e.target.value)}
              >
                <option value="">Pilih SA</option>
                {saOptions.map((s) => (
                  <option key={s.id} value={s.id} disabled={s.disabled}>
                    {s.label} · {s.sublabel}
                  </option>
                ))}
              </SelectInput>
            </Field>

            {!intakePolicy.allowsManualIntake && newSaId && newDate ? (
              <div className="rounded-md border border-line bg-panel-sunk/60 p-3 text-xs">
                {newPlanReview.isLoading ? (
                  <p className="text-ink-muted">Memeriksa jadwal SIM3LON untuk tanggal ini…</p>
                ) : newPlanReview.isError ? (
                  <p className="text-rust-ink">{(newPlanReview.error as Error).message}</p>
                ) : newPlanReview.data?.status === "ready" ? (
                  <p className="text-pine-ink">
                    Siap dari SIM3LON
                    {newPlanReview.data.sourceKind === "fakultatif" ? " (Fakultatif)" : ""}:{" "}
                    <span className="data font-semibold">{formatNumber(newPlanReview.data.rows.length)}</span>{" "}
                    {outletLabel()} ·{" "}
                    <span className="data font-semibold">{formatNumber(newPlanReviewQty)}</span> {unitLabel()}.
                  </p>
                ) : newPlanReview.data ? (
                  <div className="space-y-2">
                    <p className="text-ink-muted">{sourcePlanMessage(newPlanReview.data)}</p>
                    {newPlanReview.data.reason === "historical_external_actual" &&
                    matchingPastUnplanned &&
                    canApproveDistribution ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setCreating(false);
                          setLateEntry({ day: matchingPastUnplanned, sourceKind: "fakultatif" });
                        }}
                      >
                        Catat susulan Fakultatif ({formatNumber(matchingPastUnplanned.totalQty)} {unitLabel()})
                      </Button>
                    ) : null}
                    {newPlanReview.data.reason === "historical_external_actual" &&
                    newPlanReview.data.sourceKind !== "fakultatif" &&
                    newPlanReview.data.batchId &&
                    newPlanReview.data.rows.length > 0 &&
                    canApproveDistribution ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setCreating(false);
                          setLateEntry({
                            sourceKind: "normal",
                            day: {
                              date: newDate,
                              batchId: newPlanReview.data.batchId!,
                              agreementNumber: selectedNewSa?.label ?? "",
                              totalQty: newPlanReviewQty,
                              rows: newPlanReview.data.rows,
                            },
                          });
                        }}
                      >
                        Catat susulan ({formatNumber(newPlanReviewQty)} {unitLabel()})
                      </Button>
                    ) : null}
                    {isSelectedNewSaNonBase &&
                    newPlanReview.data.reason !== "historical_external_actual" ? (
                      <div className="border-t border-line pt-2">
                        <p className="mb-1.5 text-2xs text-ink-muted">
                          Belum muncul di SIM3LON tapi pengiriman harus segera jalan?
                        </p>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={createPlanMutation.isPending}
                          onClick={() =>
                            createPlanMutation.mutate(
                              { tanggal: newDate, saId: newSaId, manual: true },
                              { onSuccess: () => setCreating(false) },
                            )
                          }
                        >
                          Buat draf {selectedNewSaKind === "doping" ? "Doping" : "Fakultatif"} manual
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCreating(false)}>
              Batal
            </Button>
            <Button
              disabled={
                !newDate ||
                !newSaId ||
                createPlanMutation.isPending ||
                (!intakePolicy.allowsManualIntake &&
                  (!newPlanReview.isSuccess || newPlanReview.data.status !== "ready"))
              }
              onClick={() =>
                createPlanMutation.mutate(
                  { tanggal: newDate, saId: newSaId },
                  { onSuccess: () => setCreating(false) },
                )
              }
            >
              {newPlanReview.data?.sourceKind === "fakultatif"
                ? "Buat rencana Fakultatif"
                : "Buat rencana"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {lateEntry ? (
        <LateSourcePlanDialog
          day={lateEntry.day}
          sourceKind={lateEntry.sourceKind}
          drivers={driverOptions}
          vehicles={vehicleOptions}
          kernets={kernetOptions}
          isSaving={recordLateSourcePlanMutation.isPending}
          onRecord={(input) => recordLateSourcePlanMutation.mutate(input)}
          onClose={() => setLateEntry(null)}
        />
      ) : null}

      {/* Confirm — spell out what confirmation actually does. */}
      <ConfirmDialog
        isOpen={confirming}
        variant="default"
        title={`Konfirmasi ${selectedPlan?.kode ?? "rencana"}?`}
        message="Setelah dikonfirmasi, rencana tidak dapat diubah dan armada dapat berangkat."
        details={
          selectedPlan && (
            <ul className="space-y-1.5">
              <li>
                <span className="data">{formatNumber(total)}</span> {unitLabel()} sudah dipesan dari{" "}
                <span className="data">{selectedPlan.nomorSA}</span>. Sisa kuota tersedia:{" "}
                <span className="data">
                  {formatNumber(selectedPlan.sisaKuotaSA)}
                </span>
                .
              </li>
              <li>
                <span className="data">{planDetail.length}</span> titik singgah direncanakan
                untuk {formatDateLong(selectedPlan.tanggal)}. Surat jalan terbit saat rit berangkat.
              </li>
              <li>Pemberhentian muncul di Monitoring Distribusi dan papan berangkat.</li>
            </ul>
          )
        }
        confirmLabel="Konfirmasi rencana"
        isPending={confirmPlanMutation.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          if (sourceBlocked || fillSourceMutation.isPending) return;
          if (!selectedPlanId) return;
          confirmPlanMutation.mutate(selectedPlanId, {
            onSettled: () => setConfirming(false),
          });
        }}
      />

      <ConfirmDialog
        isOpen={!!dispatchAsk}
        variant="default"
        title={`Berangkatkan rit ${dispatchAsk?.rows[0]?.tripNo ?? 1}?`}
        message="Surat jalan dan tagihan terbit untuk setiap pemberhentian. Rit yang sudah berangkat tidak bisa ditarik kembali."
        details={
          dispatchAsk && selectedPlan && (
            <ul className="space-y-1.5">
              <li>
                {dispatchAsk.rows[0]?.driver} · {dispatchAsk.rows[0]?.vehicle}
              </li>
              <li>
                <span className="data">{formatNumber(dispatchAsk.rows.length)}</span> pemberhentian,{" "}
                <span className="data">{formatNumber(dispatchAsk.rows.reduce((sum, row) => sum + row.jumlahUnit, 0))}</span>{" "}
                {unitLabel()}
              </li>
              {selectedPlan.tanggal.slice(0, 10) > todayIso() && (
                <li className="font-semibold text-rust-ink">
                  Rencana ini untuk {formatDateLong(selectedPlan.tanggal)}, belum hari ini.
                </li>
              )}
            </ul>
          )
        }
        confirmLabel="Berangkatkan"
        onCancel={() => setDispatchAsk(null)}
        onConfirm={() => dispatchAsk && handleDispatchTrip(dispatchAsk.tripId)}
      />

      <ConfirmDialog
        isOpen={cancelling}
        title={
          selectedPlan?.status === "Draf"
            ? `Batalkan ${selectedPlan?.kode ?? "draf"}?`
            : `Batalkan ${selectedPlan?.kode ?? "rencana"}?`
        }
        message={
          selectedPlan?.status === "Draf"
            ? "Draf dibatalkan, riwayatnya tetap tersimpan. Kuota yang dipesan untuk titik singgah yang belum berangkat dikembalikan ke SA."
            : "Surat jalan yang belum berjalan akan ditarik kembali dan kuotanya dikembalikan ke SA."
        }
        details={
          selectedPlan?.status === "Draf"
            ? undefined
            : "Rencana yang sebagian armadanya sudah berangkat tidak bisa dibatalkan sekaligus. Tutup surat jalannya satu per satu di Monitoring Distribusi."
        }
        confirmLabel={selectedPlan?.status === "Draf" ? "Batalkan draf" : "Batalkan rencana"}
        isPending={cancelPlanMutation.isPending}
        onCancel={() => setCancelling(false)}
        onConfirm={() => {
          if (!selectedPlanId) return;
          cancelPlanMutation.mutate(selectedPlanId, {
            onSettled: () => setCancelling(false),
          });
        }}
      />

      {/*
        Credit-limit override (D3 A-Step 2/3). One outlet at a time: the
        service refuses on the first unresolved breach it finds and never
        names more than one per attempt, so retrying after each fix is the
        only shape this dialog needs to handle.
      */}
      <Dialog
        open={!!overrideDialog}
        onOpenChange={(open) => {
          if (!open) {
            setOverrideDialog(null);
            setSecondApproverId("");
            setOverrideReason("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Keberangkatan ditahan: kredit {overrideDialog?.breach.outletName}</DialogTitle>
            <DialogDescription>{overrideDialog?.message}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Field
              label="Penyetuju kedua"
              hint={
                approvers.isSuccess && approverChoices.length === 0
                  ? "Belum ada orang lain yang berwenang menyetujui pengecualian kredit di agen ini. Atur di Pengguna & Akses."
                  : "Hanya yang berwenang menyetujui pengecualian kredit, selain Anda."
              }
              required
            >
              <SelectInput
                value={secondApproverId}
                onChange={(e) => setSecondApproverId(e.target.value)}
                disabled={!approvers.isSuccess}
              >
                <option value="">{approvers.isPending ? "Memuat…" : "Pilih penyetuju"}</option>
                {approverChoices.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nama} · {a.username}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Alasan" required>
              <TextareaInput
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Mis. Pangkalan lama, pelunasan sudah dijadwalkan minggu ini"
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOverrideDialog(null)}>
              Batal
            </Button>
            <Button
              disabled={
                !secondApproverId ||
                !overrideReason.trim() ||
                dispatchTripMutation.isPending ||
                adjustMutation.isPending
              }
              onClick={() => {
                if (!overrideDialog) return;
                const nextOverrides: CreditOverrideInput[] = [
                  ...overrideDialog.overrides,
                  {
                    outletId: overrideDialog.breach.outletId,
                    secondApproverId,
                    reason: overrideReason,
                  },
                ];
                const handleSuccess = () => {
                  dispatchTripMutation.dismissError();
                  adjustMutation.dismissError();
                  setOverrideDialog(null);
                  setSecondApproverId("");
                  setOverrideReason("");
                };
                const handleError = (error: unknown) => {
                  const next = creditBreachOf(error);
                  if (next) {
                    setOverrideDialog({ ...overrideDialog, breach: next, message: (error as Error).message, overrides: nextOverrides });
                    setSecondApproverId("");
                    setOverrideReason("");
                  } else if (!(error instanceof ApiError && APPROVER_REFUSALS.has(error.code))) {
                    setOverrideDialog(null);
                  }
                };
                if (overrideDialog.kind === "append") {
                  adjustMutation.mutate(
                    {
                      planId: overrideDialog.planId,
                      fingerprint: overrideDialog.fingerprint,
                      options: { ...overrideDialog.options, creditOverrides: nextOverrides },
                    },
                    { onSuccess: handleSuccess, onError: handleError },
                  );
                } else {
                  dispatchTripMutation.mutate(
                    { tripId: overrideDialog.tripId, overrides: nextOverrides },
                    { onSuccess: handleSuccess, onError: handleError },
                  );
                }
              }}
            >
              Kirim persetujuan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
