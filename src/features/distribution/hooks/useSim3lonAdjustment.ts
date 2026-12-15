import { useQuery } from "@tanstack/react-query";
import { scopeKey } from "@/lib/scope";
import { useDeskMutation } from "@/hooks/useDeskMutation";
import { formatDateLong, formatNumber } from "@/lib/format";
import { applySim3lonAdjustment, getSim3lonAdjustment, recordLateDelivery } from "../api/sim3lonAdjustment";
import type { ApplyAdjustmentOptions, LateDelivery } from "../api/sim3lonAdjustment.contract";
import type { DistributionPlan } from "../types";

/**
 * SIM3LON compared with a SIM3LON plan's day, once the plan has left draft
 * (a draft follows SIM3LON on its own). An extra plan asks for the plan it
 * tops up, so both show the same comparison.
 */
export function useSim3lonAdjustment(plan: DistributionPlan | undefined, onOpenPlan: (planId: string) => void) {
  const subject = plan?.topupOf?.id ?? (plan?.sourceManaged ? plan.id : undefined);
  const enabled = !!subject && !!plan && (plan.topupOf !== undefined || plan.status !== "Draf");

  const adjustment = useQuery({
    queryKey: [...scopeKey(), "sim3lon-adjustment", subject],
    queryFn: () => getSim3lonAdjustment(subject!),
    enabled,
  });

  const applyMutation = useDeskMutation({
    mutationFn: ({
      planId,
      fingerprint,
      options,
    }: {
      planId: string;
      fingerprint: string;
      options?: ApplyAdjustmentOptions;
    }) => applySim3lonAdjustment(planId, fingerprint, options),
    errorTitle: "Penyesuaian SIM3LON gagal",
    success: (result) => {
      if (result.appendedTrip) {
        const trip = result.appendedTrip;
        if (trip.tripStatus === "dispatched") {
          const hasCrewWarning = trip.warnings.some((w) => /akun aplikasi|notifikasi/i.test(w));
          const base = hasCrewWarning
            ? `${formatNumber(trip.addedQty)} tabung (${trip.issuedCount} surat jalan) ditambahkan ke Rit ${trip.tripNo}.`
            : `${formatNumber(trip.addedQty)} tabung (${trip.issuedCount} surat jalan) ditambahkan ke Rit ${trip.tripNo} dan langsung muncul di HP sopir.`;
          if (trip.warnings.length > 0) {
            return {
              title: `Susulan masuk ke Rit ${trip.tripNo}, perlu perhatian`,
              description: `${base} ${trip.warnings.join(" ")}`,
              tone: "warning",
            };
          }
          return { title: `Susulan masuk ke Rit ${trip.tripNo}`, description: base };
        }
        const mergedOnly = (trip.mergedStops ?? 0) > 0 && trip.addedStops === 0;
        return {
          title: mergedOnly ? `Muatan Rit ${trip.tripNo} diperbarui` : `Susulan masuk ke Rit ${trip.tripNo}`,
          description: mergedOnly
            ? `Tambahan ${formatNumber(trip.addedQty)} tabung digabung ke muatan Rit ${trip.tripNo} yang belum berangkat.`
            : `${formatNumber(trip.addedQty)} tabung ditambahkan ke Rit ${trip.tripNo} yang belum berangkat.`,
        };
      }
      const before = adjustment.data;
      const parts: string[] = [];
      if (before && before.add > 0 && result.topup) {
        parts.push(`${formatNumber(before.add)} tabung masuk ke ${result.topup.kode}. Tetapkan ritnya, lalu minta manajer mengonfirmasi.`);
      }
      if (before && before.reduce > 0) {
        parts.push(`${formatNumber(before.reduce)} tabung yang belum berangkat dikurangi; kuotanya kembali ke SA.`);
      }
      return { title: "Rencana disesuaikan dengan SIM3LON", description: parts.join(" ") || undefined };
    },
    onDone: (result) => {
      // Straight to the extra plan when one was opened; stay on the active plan
      // when stops were appended straight onto its rit.
      if (result.topup) onOpenPlan(result.topup.id);
    },
  });

  const lateMutation = useDeskMutation({
    mutationFn: ({ planId, late }: { planId: string; late: LateDelivery }) => recordLateDelivery(planId, late),
    errorTitle: "Catat susulan gagal",
    success: (result) => ({
      title: "Pengiriman susulan dicatat",
      description: result.topup
        ? `${formatNumber(result.topup.totalUnit ?? 0)} tabung dicatat di ${result.topup.kode}, bertanggal ${formatDateLong(result.tanggal)}.`
        : undefined,
    }),
    onDone: (result) => {
      if (result.topup) onOpenPlan(result.topup.id);
    },
  });

  return { adjustment, applyMutation, lateMutation, enabled };
}
