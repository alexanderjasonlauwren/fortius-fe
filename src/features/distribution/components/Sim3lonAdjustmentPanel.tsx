import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CanAccess } from "@/features/rbac/components/CanAccess";
import { PERMISSIONS } from "@/features/rbac/permissions";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDateLong, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  adjustmentAction,
  type AdjustableTrip,
  type ApplyAdjustmentOptions,
  type Sim3lonAdjustment,
} from "../api/sim3lonAdjustment.contract";
import type { DistributionPlan } from "../types";
import { LateDeliveryDialog, type LateEntryProps } from "./LateDeliveryDialog";

const SEPARATE_PLAN_TARGET = "separate";

/** Picks the first open rit that absorbs all additions without reload, or falls back to a separate plan. */
function defaultTargetFor(adjustment: Sim3lonAdjustment): string {
  if (adjustment.add <= 0 || adjustment.activeTrips.length === 0) return SEPARATE_PLAN_TARGET;
  const direct = adjustment.activeTrips.find((t) => t.eligibleForAllAdditions && t.fitsWithoutReload);
  return direct ? direct.tripId : SEPARATE_PLAN_TARGET;
}

function tripCanAccept(trip: AdjustableTrip): boolean {
  return trip.eligibleForAllAdditions && (trip.fitsWithoutReload || trip.fitsWithReload);
}

function tripNeedsReload(trip: AdjustableTrip): boolean {
  return trip.tripStatus === "dispatched" && !trip.fitsWithoutReload && trip.fitsWithReload;
}

/**
 * What SIM3LON moved on a day whose plan has left draft, and the one button
 * that acts on it. Sits above the plan, like the SIM3LON source status.
 *
 * The guide is part of the panel rather than a help page: the manager meets
 * this in the morning with a truck waiting, and the steps after the button
 * are the part people forget.
 */
export function Sim3lonAdjustmentPanel({
  plan,
  adjustment,
  isLoading,
  error,
  isApplying,
  onApply,
  onOpenPlan,
  late,
}: {
  plan: DistributionPlan;
  adjustment?: Sim3lonAdjustment;
  isLoading: boolean;
  error?: Error | null;
  isApplying: boolean;
  onApply: (adjustment: Sim3lonAdjustment, options?: ApplyAdjustmentOptions) => void;
  onOpenPlan: (planId: string) => void;
  late: LateEntryProps;
}) {
  const [reviewing, setReviewing] = useState(false);
  const [target, setTarget] = useState<string>(SEPARATE_PLAN_TARGET);
  const [confirmReload, setConfirmReload] = useState(false);
  const links = <PlanLinks plan={plan} onOpenPlan={onOpenPlan} />;

  if (error) {
    return (
      <section aria-label="Perbandingan dengan SIM3LON" className="rounded-lg border border-line bg-panel p-4 text-sm">
        {links}
        <p role="alert" className="text-rust-ink">
          Perbandingan dengan SIM3LON gagal dimuat: {error.message}
        </p>
      </section>
    );
  }
  if (isLoading || !adjustment) {
    return plan.topupOf || plan.topups.length > 0 ? (
      <section aria-label="Rencana tambahan" className="rounded-lg border border-line bg-panel p-4 text-sm">
        {links}
      </section>
    ) : null;
  }

  if (adjustment.state === "late") {
    return (
      <section aria-label="Pengiriman belum tercatat" className="rounded-lg border border-signal/40 bg-signal-soft/40 p-4 text-sm text-ink">
        {links}
        <p className="label text-xs text-signal-ink">Belum tercatat dari SIM3LON</p>
        <p className="mt-1">
          SIM3LON mencatat <span className="data">{formatNumber(adjustment.sim3lon)}</span> tabung untuk{" "}
          {formatDateLong(adjustment.tanggal)}; yang tercatat{" "}
          <span className="data">{formatNumber(adjustment.committed)}</span>. Selisih{" "}
          <span className="data">{formatNumber(adjustment.add)}</span> tabung untuk{" "}
          {adjustment.rows.filter((r) => r.add > 0).length} pangkalan.
        </p>
        <p className="mt-1 text-xs text-ink-muted">
          Tanggalnya sudah lewat. Bila tabung itu memang terkirim hari itu, catat susulan; bila tidak, biarkan.
        </p>
        {adjustment.reduce + adjustment.over > 0 ? (
          <p className="mt-1 text-xs text-rust-ink">
            <span className="data">{formatNumber(adjustment.reduce + adjustment.over)}</span> tabung di pangkalan lain
            tercatat melebihi SIM3LON dan tidak diubah; periksa di halaman SA.
          </p>
        ) : null}
        <div className="mt-3">
          <CanAccess
            permission={PERMISSIONS.DISTRIBUTION_APPROVE}
            fallback={<p className="text-xs text-ink-muted">Minta manajer menekan Catat susulan pada rencana ini.</p>}
          >
            <Button size="sm" disabled={late.isSaving} onClick={() => setReviewing(true)}>
              Catat susulan
            </Button>
          </CanAccess>
        </div>
        {reviewing ? (
          <LateDeliveryDialog adjustment={adjustment} entry={late} onClose={() => setReviewing(false)} />
        ) : null}
      </section>
    );
  }

  const actionable = adjustment.state === "adjustable";
  const overOnly = adjustment.state === "over_only";
  if (!actionable && !overOnly) {
    if (!plan.topupOf && plan.topups.length === 0) return null;
    return (
      <section aria-label="Perbandingan dengan SIM3LON" className="rounded-lg border border-line bg-panel p-4 text-sm text-ink-muted">
        {links}
        <p role="status">
          {adjustment.state === "in_sync"
            ? `Sama dengan SIM3LON: ${formatNumber(adjustment.sim3lon)} tabung untuk ${formatDateLong(adjustment.tanggal)}.`
            : adjustment.message}
        </p>
      </section>
    );
  }

  const action = adjustmentAction(adjustment);
  // An excess stays either because it left the depot or because its stop may
  // not be cut; only the second has something the reader can do about it.
  const sentOver = adjustment.rows.reduce(
    (total, row) => total + Math.min(row.over, Math.max(0, row.sent - row.sim3lon)),
    0,
  );
  const heldOver = adjustment.over - sentOver;
  const hasOpenTrips = adjustment.add > 0 && adjustment.activeTrips.length > 0;
  const canJoinOpenTrip = hasOpenTrips && adjustment.activeTrips.some(tripCanAccept);
  const chosenTrip = hasOpenTrips && target !== SEPARATE_PLAN_TARGET
    ? adjustment.activeTrips.find((t) => t.tripId === target)
    : undefined;
  const needsReloadAck = !!chosenTrip && tripNeedsReload(chosenTrip);
  const submitDisabled = isApplying || (needsReloadAck && !confirmReload);
  const submitLabel = chosenTrip
    ? `Susulkan ke Rit ${chosenTrip.tripNo}`
    : action;

  const openReview = () => {
    setTarget(defaultTargetFor(adjustment));
    setConfirmReload(false);
    setReviewing(true);
  };

  return (
    <section
      aria-label="SIM3LON berubah"
      className="rounded-lg border border-signal/40 bg-signal-soft/40 p-4 text-sm text-ink"
    >
      {links}
      <p className="label text-xs text-signal-ink">SIM3LON berubah setelah rencana dikonfirmasi</p>
      <p className="mt-1">
        SIM3LON kini mencatat <span className="data">{formatNumber(adjustment.sim3lon)}</span> tabung untuk{" "}
        {formatDateLong(adjustment.tanggal)}; rencana hari itu memuat{" "}
        <span className="data">{formatNumber(adjustment.committed)}</span>.
      </p>
      <ul className="mt-2 space-y-1">
        {adjustment.add > 0 ? (
          <li>
            Tambah <span className="data">{formatNumber(adjustment.add)}</span> tabung untuk{" "}
            {adjustment.rows.filter((r) => r.add > 0).length} pangkalan
            {canJoinOpenTrip
              ? " (bisa langsung disusulkan ke rit berjalan tanpa tutup rit, atau dibuatkan rencana tambahan)"
              : adjustment.draftTopup
                ? ` (masuk ke ${adjustment.draftTopup.kode} yang masih draf)`
                : " (dibuatkan rencana tambahan)"}.
          </li>
        ) : null}
        {adjustment.reduce > 0 ? (
          <li>
            Kurangi <span className="data">{formatNumber(adjustment.reduce)}</span> tabung yang belum berangkat.
          </li>
        ) : null}
        {sentOver > 0 ? (
          <li className="text-rust-ink">
            <span className="data">{formatNumber(sentOver)}</span> tabung sudah terkirim melebihi SIM3LON. Tidak
            dikurangi otomatis; periksa selisihnya di halaman SA.
          </li>
        ) : null}
        {heldOver > 0 ? (
          <li className="text-rust-ink">
            <span className="data">{formatNumber(heldOver)}</span> tabung belum berangkat tetapi tidak bisa dikurangi
            otomatis: dananya sudah dialokasikan, atau ada di rencana lain. Lepas dananya di Alokasi Dana bila jumlahnya harus
            turun.
          </li>
        ) : null}
      </ul>

      {actionable ? (
        <>
          <ol className="mt-3 list-decimal space-y-0.5 pl-5 text-xs text-ink-muted">
            <li>Manajer menekan <strong>{action}</strong> dan memeriksa daftarnya.</li>
            {adjustment.add > 0 ? (
              canJoinOpenTrip ? (
                <li>Pilih <strong>Susulkan ke rit berjalan</strong> agar surat jalan langsung terbit ke HP sopir tanpa tutup rit, atau buat rencana tambahan terpisah.</li>
              ) : (
                <>
                  <li>Dispatcher menetapkan sopir dan truk untuk rencana tambahan, lalu menyimpan.</li>
                  <li>Manajer mengonfirmasi rencana tambahan; ritnya berangkat seperti biasa.</li>
                </>
              )
            ) : (
              <li>Rit yang belum berangkat memuat jumlah baru; kuota yang dikurangi kembali ke SA.</li>
            )}
          </ol>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <CanAccess
              permission={PERMISSIONS.DISTRIBUTION_APPROVE}
              fallback={<p className="text-xs text-ink-muted">Minta manajer menekan {action} pada rencana ini.</p>}
            >
              <Button size="sm" disabled={isApplying} onClick={openReview}>
                {action}
              </Button>
            </CanAccess>
          </div>
        </>
      ) : null}

      <Dialog open={reviewing} onOpenChange={setReviewing}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{action}</DialogTitle>
            <DialogDescription>
              {plan.topupOf ? plan.topupOf.kode : adjustment.planKode} · {formatDateLong(adjustment.tanggal)}. Angka
              diambil dari data SIM3LON yang terakhir diterapkan.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[40vh] overflow-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-ink-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal">Pangkalan</th>
                  <th className="py-1 pr-2 text-right font-normal">SIM3LON</th>
                  <th className="py-1 pr-2 text-right font-normal">Rencana</th>
                  <th className="py-1 pr-2 text-right font-normal">Terkirim</th>
                  <th className="py-1 text-right font-normal">Perubahan</th>
                </tr>
              </thead>
              <tbody>
                {adjustment.rows.map((row) => (
                  <tr key={row.outletId} className="border-t border-line">
                    <td className="py-1.5 pr-2">
                      {row.outletName}
                      <span className="block text-xs text-ink-muted data">{row.outletCode}</span>
                    </td>
                    <td className="py-1.5 pr-2 text-right data">{formatNumber(row.sim3lon)}</td>
                    <td className="py-1.5 pr-2 text-right data">{formatNumber(row.committed)}</td>
                    <td className="py-1.5 pr-2 text-right data">{formatNumber(row.sent)}</td>
                    <td className="py-1.5 text-right data">
                      {row.add > 0 ? `+${formatNumber(row.add)}` : null}
                      {row.reduce > 0 ? `−${formatNumber(row.reduce)}` : null}
                      {row.over > 0 ? (
                        <span className="block text-xs text-rust-ink">{formatNumber(row.over)} lebih, tidak diubah</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {hasOpenTrips ? (
            <fieldset className="space-y-2 border-t border-line pt-3">
              <legend className="text-xs font-medium text-ink">Tujuan pengiriman tambahan</legend>
              <div className="space-y-2">
                {adjustment.activeTrips.map((trip) => {
                  const usable = tripCanAccept(trip);
                  const reload = tripNeedsReload(trip);
                  const selected = target === trip.tripId;
                  const statusLabel = trip.tripStatus === "dispatched" ? "sedang di jalan" : "belum berangkat";
                  const projectedCumulative = trip.cumulativeLoadQty + trip.addedQty;
                  const projectedActive = trip.activeLoadQty + trip.addedQty;
                  return (
                    <label
                      key={trip.tripId}
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-xs transition-colors",
                        !usable && "cursor-not-allowed border-line bg-panel-sunk/60 opacity-70",
                        usable && selected && !reload && "border-signal bg-signal-soft/30",
                        usable && selected && reload && "border-amber-500/60 bg-amber-50/50 dark:bg-amber-950/20",
                        usable && !selected && "border-line hover:bg-panel-sunk/40",
                      )}
                    >
                      <input
                        type="radio"
                        name="susulan-target"
                        value={trip.tripId}
                        checked={selected}
                        disabled={!usable}
                        onChange={() => {
                          setTarget(trip.tripId);
                          setConfirmReload(false);
                        }}
                        className="mt-0.5 h-4 w-4 accent-signal"
                      />
                      <span className="min-w-0 flex-1 space-y-1">
                        <span className="block font-medium text-ink">
                          Susulkan langsung ke Rit {trip.tripNo} ({statusLabel})
                          {trip.planNumber && trip.planNumber !== adjustment.planKode && ` dari rencana ${trip.planNumber}`} · {trip.plate} · {trip.driverName}
                        </span>
                        {!trip.eligibleForAllAdditions ? (
                          <span className="block text-rust-ink">
                            Rit ini tidak bisa membawa semua tambahan. Gunakan rencana tambahan terpisah.
                          </span>
                        ) : !usable ? (
                          <span className="block text-rust-ink">
                            Sisa muatan di truk {formatNumber(trip.activeLoadQty)} + {formatNumber(trip.addedQty)} ={" "}
                            <span className="data">{formatNumber(projectedActive)} / {formatNumber(trip.capacityQty)}</span>{" "}
                            tabung, melebihi kapasitas truk. Gunakan rencana tambahan terpisah.
                          </span>
                        ) : reload ? (
                          <span className="block text-amber-700 dark:text-amber-300">
                            Sisa di truk {formatNumber(trip.activeLoadQty)} + {formatNumber(trip.addedQty)} ={" "}
                            <span className="data">{formatNumber(projectedActive)} / {formatNumber(trip.capacityQty)}</span>{" "}
                            tabung (total rit <span className="data">{formatNumber(projectedCumulative)}</span>, perlu muat ulang di pool). Tidak perlu tutup rit.
                          </span>
                        ) : (
                          <span className="block text-ink-muted">
                            Muatan {formatNumber(trip.cumulativeLoadQty)} + {formatNumber(trip.addedQty)} ={" "}
                            <span className="data text-ink">{formatNumber(projectedCumulative)} / {formatNumber(trip.capacityQty)}</span>{" "}
                            tabung (muat langsung).{" "}
                            {trip.tripStatus === "dispatched"
                              ? "Tidak perlu tutup rit: surat jalan langsung terbit dan muncul di HP sopir."
                              : "Pangkalan masuk ke Rit ini sebelum berangkat."}
                          </span>
                        )}
                        {usable && trip.supplementalOutletNames && trip.supplementalOutletNames.length > 0 ? (
                          <span className="block text-signal-ink">
                            {trip.supplementalOutletNames.join(", ")} sudah ada di rencana ini. Tambahannya terbit sebagai surat jalan susulan terpisah pada Rit {trip.tripNo}.
                          </span>
                        ) : null}
                        {usable && trip.mergedOutletNames && trip.mergedOutletNames.length > 0 ? (
                          <span className="block text-signal-ink">
                            Tambahan untuk {trip.mergedOutletNames.join(", ")} digabung ke muatan Rit {trip.tripNo} sebelum berangkat (1 surat jalan).
                          </span>
                        ) : null}
                      </span>
                    </label>
                  );
                })}

                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-xs transition-colors",
                    target === SEPARATE_PLAN_TARGET ? "border-signal bg-signal-soft/30" : "border-line hover:bg-panel-sunk/40",
                  )}
                >
                  <input
                    type="radio"
                    name="susulan-target"
                    value={SEPARATE_PLAN_TARGET}
                    checked={target === SEPARATE_PLAN_TARGET}
                    onChange={() => {
                      setTarget(SEPARATE_PLAN_TARGET);
                      setConfirmReload(false);
                    }}
                    className="mt-0.5 h-4 w-4 accent-signal"
                  />
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block font-medium text-ink">
                      Buat rencana tambahan terpisah (untuk rit berikutnya atau truk lain)
                    </span>
                    <span className="block text-ink-muted">
                      {adjustment.draftTopup
                        ? `Masuk ke ${adjustment.draftTopup.kode} yang masih draf.`
                        : "Membuka draf rencana tambahan baru untuk hari yang sama; surat jalan terbit saat rit barunya berangkat."}
                    </span>
                  </span>
                </label>
              </div>

              {needsReloadAck && chosenTrip ? (
                <label className="flex items-start gap-2.5 rounded-md border border-amber-500/50 bg-amber-50/60 p-3 text-xs text-ink dark:bg-amber-950/30">
                  <input
                    type="checkbox"
                    checked={confirmReload}
                    onChange={(e) => setConfirmReload(e.target.checked)}
                    className="mt-0.5 h-4 w-4"
                  />
                  <span>
                    Konfirmasi truk <span className="data font-medium">{chosenTrip.plate}</span> muat ulang di pool untuk
                    tambahan <span className="data font-medium">{formatNumber(chosenTrip.addedQty)}</span> tabung ini
                    (sisa di truk {formatNumber(chosenTrip.activeLoadQty)} + {formatNumber(chosenTrip.addedQty)} ={" "}
                    {formatNumber(chosenTrip.activeLoadQty + chosenTrip.addedQty)} / {formatNumber(chosenTrip.capacityQty)}).
                  </span>
                </label>
              ) : null}
            </fieldset>
          ) : (
            <ul className="space-y-1 text-xs text-ink-muted">
              {adjustment.add > 0 ? (
                <li>
                  Tambahan {formatNumber(adjustment.add)} tabung{" "}
                  {adjustment.draftTopup
                    ? `masuk ke ${adjustment.draftTopup.kode}, yang masih draf.`
                    : "dibuatkan rencana tambahan untuk hari yang sama; surat jalan dan tagihannya terbit saat ritnya berangkat."}
                </li>
              ) : null}
              {adjustment.reduce > 0 ? (
                <li>
                  Pengurangan {formatNumber(adjustment.reduce)} tabung diambil dari rencana tambahan yang terbaru dulu, baru
                  rencana SIM3LON; hanya pemberhentian yang belum berangkat.
                </li>
              ) : null}
            </ul>
          )}

          {hasOpenTrips && adjustment.reduce > 0 ? (
            <p className="text-xs text-ink-muted">
              Pengurangan {formatNumber(adjustment.reduce)} tabung diambil dari rencana tambahan yang terbaru dulu, baru
              rencana SIM3LON (hanya pemberhentian yang belum berangkat).
            </p>
          ) : null}

          <DialogFooter>
            <Button variant="outline" onClick={() => setReviewing(false)}>
              Batal
            </Button>
            <Button
              disabled={submitDisabled}
              onClick={() => {
                if (chosenTrip) {
                  onApply(adjustment, {
                    targetTripId: chosenTrip.tripId,
                    confirmMidTripReload: needsReloadAck ? confirmReload : undefined,
                  });
                } else {
                  onApply(adjustment);
                }
                setReviewing(false);
              }}
            >
              {submitLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** The link between a SIM3LON plan and its extra plans, both ways. */
function PlanLinks({ plan, onOpenPlan }: { plan: DistributionPlan; onOpenPlan: (planId: string) => void }) {
  if (plan.topupOf) {
    return (
      <p className="mb-2 text-xs text-ink-muted">
        Rencana tambahan dari SIM3LON untuk{" "}
        <button type="button" className="data text-ink underline" onClick={() => onOpenPlan(plan.topupOf!.id)}>
          {plan.topupOf.kode}
        </button>
        . Isinya hanya berubah lewat Tambah atau Sesuaikan dengan SIM3LON.
      </p>
    );
  }
  if (plan.topups.length === 0) return null;
  return (
    <p className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-muted">
      <span>Rencana tambahan:</span>
      {plan.topups.map((topup) => (
        <button key={topup.id} type="button" className="text-ink underline" onClick={() => onOpenPlan(topup.id)}>
          <span className="data">{topup.kode}</span> · {topup.status} · {formatNumber(topup.totalUnit)} tabung
        </button>
      ))}
    </p>
  );
}
