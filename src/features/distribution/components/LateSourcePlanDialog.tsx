import { useState } from "react";
import { Field, SelectInput, TextareaInput } from "@/components/common/Field";
import { NumberInput } from "@/components/common/NumberInput";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDateLong, formatNumber } from "@/lib/format";
import { unitLabel } from "@/lib/lexicon";
import type { LateSourcePlanInput, PlanOption, UnplannedFakultatifDay } from "../types";

const REASON_MIN = 10;

/** A past SIM3LON day nobody planned, of either kind. */
export type LateSourceDay = Pick<UnplannedFakultatifDay, "date" | "batchId" | "agreementNumber" | "totalQty" | "rows">;

interface LateSourcePlanDialogProps {
  day: LateSourceDay;
  sourceKind: "normal" | "fakultatif";
  drivers: PlanOption[];
  vehicles: PlanOption[];
  kernets: PlanOption[];
  isSaving: boolean;
  onRecord: (input: LateSourcePlanInput) => void;
  onClose: () => void;
}

/**
 * Records an entire unplanned past SIM3LON day as delivered, billed, and
 * settled on that date in one transaction. Fakultatif bills to 411.04.
 */
export function LateSourcePlanDialog({
  day,
  sourceKind,
  drivers,
  vehicles,
  kernets,
  isSaving,
  onRecord,
  onClose,
}: LateSourcePlanDialogProps) {
  const [driverId, setDriverId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [kernetId, setKernetId] = useState("");
  const [reason, setReason] = useState("");
  const [counted, setCounted] = useState<Record<string, number>>({});

  // Derive single-option defaults during render so options arriving after mount
  // (e.g. while driverOptions refreshes for a newly created plan) still prefill.
  const effectiveDriverId = driverId || (drivers.length === 1 ? drivers[0].id : "");
  const effectiveVehicleId = vehicleId || (vehicles.length === 1 ? vehicles[0].id : "");

  const labelDate = formatDateLong(day.date);
  const isFak = sourceKind === "fakultatif";
  const kind = isFak ? " Fakultatif" : "";
  const emptiesOf = (row: LateSourceDay["rows"][number]) =>
    counted[row.outletId] ?? row.jumlah;
  const ready =
    !!effectiveDriverId && !!effectiveVehicleId && reason.trim().length >= REASON_MIN && !isSaving;

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Catat susulan{kind} {labelDate}</DialogTitle>
          <DialogDescription>
            Catat hanya bila penyaluran{kind} ini benar-benar sudah dikirim pada tanggal tersebut.
          </DialogDescription>
        </DialogHeader>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-ink-muted">
              <tr>
                <th className="py-1 pr-2 font-normal">Pangkalan</th>
                <th className="py-1 pr-2 text-right font-normal">Alokasi{kind}</th>
                <th className="py-1 text-right font-normal">Kosong kembali</th>
              </tr>
            </thead>
            <tbody>
              {day.rows.map((row) => (
                <tr key={row.outletId} className="border-t border-line">
                  <td className="py-1.5 pr-2 text-ink">{row.outlet}</td>
                  <td className="py-1.5 pr-2 text-right data">{formatNumber(row.jumlah)}</td>
                  <td className="py-1.5 text-right">
                    <NumberInput
                      aria-label={`Tabung kosong kembali ${row.outlet}`}
                      decimals={0}
                      value={emptiesOf(row)}
                      onValueChange={(value) =>
                        setCounted((prev) => ({ ...prev, [row.outletId]: value }))
                      }
                      className="ml-auto w-16"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-ink-muted">
          Yang dibukukan bertanggal {labelDate}: rencana{kind} ({day.agreementNumber}), surat jalan
          terkirim, {isFak ? "tagihan ke 411.04 Penjualan Fakultatif" : "tagihan"}, pelunasan SIM3LON, dan stok keluar.
        </p>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Sopir" required>
            <SelectInput aria-label="Sopir" value={effectiveDriverId} onChange={(e) => setDriverId(e.target.value)}>
              <option value="">Pilih sopir</option>
              {drivers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="Truk" required>
            <SelectInput aria-label="Truk" value={effectiveVehicleId} onChange={(e) => setVehicleId(e.target.value)}>
              <option value="">Pilih truk</option>
              {vehicles.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="Kernet">
            <SelectInput aria-label="Kernet" value={kernetId} onChange={(e) => setKernetId(e.target.value)}>
              <option value="">Tanpa kernet</option>
              {kernets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </SelectInput>
          </Field>
        </div>

        <Field label="Alasan" required hint={`Minimal ${REASON_MIN} karakter. Tercatat di surat jalan.`}>
          <TextareaInput
            aria-label="Alasan"
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={`Mis. penyaluran${kind} SIM3LON baru ditarik setelah tanggal pengiriman`}
          />
        </Field>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Batal
          </Button>
          <Button
            disabled={!ready}
            onClick={() => {
              onRecord({
                batchId: day.batchId,
                tanggal: day.date,
                sourceKind,
                driverId: effectiveDriverId,
                vehicleId: effectiveVehicleId,
                kernetId: kernetId || undefined,
                reason: reason.trim(),
                empties: day.rows.map((row) => ({ outletId: row.outletId, qty: emptiesOf(row) })),
              });
              onClose();
            }}
          >
            Catat {formatNumber(day.totalQty)} {unitLabel()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
