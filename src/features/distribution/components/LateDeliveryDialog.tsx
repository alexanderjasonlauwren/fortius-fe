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
import type { LateDelivery, Sim3lonAdjustment } from "../api/sim3lonAdjustment.contract";
import type { PlanOption } from "../types";

export interface LateCrew {
  driverId: string;
  vehicleId: string;
  kernetId: string;
}

/** What the late entry needs from the page. */
export interface LateEntryProps {
  drivers: PlanOption[];
  vehicles: PlanOption[];
  kernets: PlanOption[];
  /** The day's own run, when it had exactly one crew. */
  crew: LateCrew;
  isSaving: boolean;
  onRecord: (planId: string, late: LateDelivery) => void;
}

const REASON_MIN = 10;

/**
 * "Catat susulan": tabung SIM3LON holds for a past day that were delivered but
 * never recorded. It books money and stock on that day, so the manager reads
 * the list, names who carried it, and says why it is late.
 *
 * Mount it only while open, so every opening starts from the day's crew.
 */
export function LateDeliveryDialog({
  adjustment,
  entry,
  onClose,
}: {
  adjustment: Sim3lonAdjustment;
  entry: LateEntryProps;
  onClose: () => void;
}) {
  // null until the manager picks: the day's crew may load after the dialog opens.
  const [driverId, setDriverId] = useState<string | null>(null);
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [kernetId, setKernetId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  // Only what the manager changed: the rest is one empty back per full tabung.
  const [counted, setCounted] = useState<Record<string, number>>({});
  const rows = adjustment.rows.filter((row) => row.add > 0);
  const day = formatDateLong(adjustment.tanggal);
  const emptiesOf = (row: (typeof rows)[number]) => counted[row.outletId] ?? row.add;
  // A crew member who has since left is not offered, so is not preselected.
  const offered = (options: PlanOption[], id: string) => (options.some((o) => o.id === id) ? id : "");
  const driver = offered(entry.drivers, driverId ?? entry.crew.driverId);
  const vehicle = offered(entry.vehicles, vehicleId ?? entry.crew.vehicleId);
  const kernet = offered(entry.kernets, kernetId ?? entry.crew.kernetId);
  const ready = !!driver && !!vehicle && reason.trim().length >= REASON_MIN && !entry.isSaving;

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Catat susulan {day}</DialogTitle>
          <DialogDescription>
            Catat hanya bila tabung ini benar-benar sudah dikirim pada tanggal tersebut.
          </DialogDescription>
        </DialogHeader>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-ink-muted">
              <tr>
                <th className="py-1 pr-2 font-normal">Pangkalan</th>
                <th className="hidden py-1 pr-2 text-right font-normal sm:table-cell">SIM3LON</th>
                <th className="hidden py-1 pr-2 text-right font-normal sm:table-cell">Tercatat</th>
                <th className="py-1 pr-2 text-right font-normal">Susulan</th>
                <th className="py-1 text-right font-normal">Kosong kembali</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.outletId} className="border-t border-line">
                  <td className="py-1.5 pr-2">
                    {row.outletName}
                    <span className="block text-xs text-ink-muted data">{row.outletCode}</span>
                  </td>
                  <td className="hidden py-1.5 pr-2 text-right data sm:table-cell">{formatNumber(row.sim3lon)}</td>
                  <td className="hidden py-1.5 pr-2 text-right data sm:table-cell">{formatNumber(row.committed)}</td>
                  <td className="py-1.5 pr-2 text-right data">+{formatNumber(row.add)}</td>
                  <td className="py-1.5 text-right">
                    <NumberInput
                      aria-label={`Tabung kosong kembali ${row.outletName}`}
                      decimals={0}
                      value={emptiesOf(row)}
                      onValueChange={(value) => setCounted((prev) => ({ ...prev, [row.outletId]: value }))}
                      className="ml-auto w-16"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-ink-muted">
          Yang dibukukan, semuanya bertanggal {day}: surat jalan berstatus terkirim, tagihan, pelunasan dari SIM3LON,
          stok keluar, dan jurnalnya. Isi tabung kosong sesuai yang benar-benar dibawa pulang. Nama penerima dan foto
          bukti tidak ikut tercatat.
        </p>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Sopir" required>
            <SelectInput aria-label="Sopir" value={driver} onChange={(e) => setDriverId(e.target.value)}>
              <option value="">Pilih sopir</option>
              {entry.drivers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="Truk" required>
            <SelectInput aria-label="Truk" value={vehicle} onChange={(e) => setVehicleId(e.target.value)}>
              <option value="">Pilih truk</option>
              {entry.vehicles.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="Kernet">
            <SelectInput aria-label="Kernet" value={kernet} onChange={(e) => setKernetId(e.target.value)}>
              <option value="">Tanpa kernet</option>
              {entry.kernets.map((o) => (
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
            placeholder="Mis. data SIM3LON sore belum diterapkan saat truk berangkat"
          />
        </Field>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Batal
          </Button>
          <Button
            disabled={!ready}
            onClick={() => {
              entry.onRecord(adjustment.planId, {
                fingerprint: adjustment.fingerprint,
                driverId: driver,
                vehicleId: vehicle,
                kernetId: kernet || undefined,
                reason: reason.trim(),
                empties: rows.map((row) => ({ outletId: row.outletId, qty: emptiesOf(row) })),
              });
              onClose();
            }}
          >
            Catat {formatNumber(adjustment.add)} tabung
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
