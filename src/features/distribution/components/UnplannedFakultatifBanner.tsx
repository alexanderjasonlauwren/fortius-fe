import { CalendarPlus, History, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CanAccess } from "@/features/rbac/components/CanAccess";
import { PERMISSIONS } from "@/features/rbac/permissions";
import { formatDateLong, formatNumber } from "@/lib/format";
import { outletLabel, unitLabel } from "@/lib/lexicon";
import type { UnplannedFakultatifDay } from "../types";

interface UnplannedFakultatifBannerProps {
  days: UnplannedFakultatifDay[];
  isCreating: boolean;
  creatingKey?: string | null;
  onCreatePlan: (day: UnplannedFakultatifDay) => void;
  onRecordLate: (day: UnplannedFakultatifDay) => void;
}

/**
 * Surfaces SIM3LON Fakultatif allocations that have no distribution plan yet so
 * dispatchers and managers can open a Fakultatif plan (today/future) or record
 * a past delivery (catat susulan) in one click without digging through modals.
 */
export function UnplannedFakultatifBanner({
  days,
  isCreating,
  creatingKey,
  onCreatePlan,
  onRecordLate,
}: UnplannedFakultatifBannerProps) {
  if (days.length === 0) return null;

  return (
    <section
      aria-label="Alokasi Fakultatif SIM3LON belum direncanakan"
      className="rounded-lg border border-signal/50 bg-signal-soft/35 p-4 text-sm text-ink"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles className="h-4 w-4 shrink-0 text-signal-ink" />
        <p className="text-xs font-semibold uppercase tracking-wide text-signal-ink">
          Alokasi Fakultatif SIM3LON tersedia
        </p>
        <StatusBadge variant="warning" label={`${days.length} tanggal`} />
      </div>
      <p className="mt-1 text-xs text-ink-muted">
        SIM3LON mencatat alokasi Fakultatif berikut yang belum memiliki rencana distribusi di sistem.
      </p>

      <ul className="mt-3 divide-y divide-signal/20 rounded-md border border-signal/30 bg-panel">
        {days.map((day) => {
          const key = `${day.batchId}:${day.date}`;
          const busy = isCreating && creatingKey === key;
          return (
            <li
              key={key}
              className="flex flex-col gap-2.5 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-ink">{formatDateLong(day.date)}</span>
                  <StatusBadge variant="warning" label="Fakultatif" />
                  {day.isPast ? (
                    <span className="text-2xs font-medium text-rust-ink">Tanggal lewat</span>
                  ) : null}
                </div>
                <p className="mt-0.5 text-xs text-ink-muted">
                  <span className="data font-medium text-ink">{formatNumber(day.totalQty)}</span>{" "}
                  {unitLabel()} · {formatNumber(day.outletCount)} {outletLabel()} ·{" "}
                  <span className="data">{day.agreementNumber}</span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                {day.isPast ? (
                  <CanAccess permission={PERMISSIONS.DISTRIBUTION_APPROVE}>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onRecordLate(day)}
                    >
                      <History className="h-3.5 w-3.5" />
                      Catat susulan Fakultatif
                    </Button>
                  </CanAccess>
                ) : (
                  <CanAccess permission={PERMISSIONS.DISTRIBUTION_CREATE}>
                    <Button
                      size="sm"
                      disabled={isCreating}
                      onClick={() => onCreatePlan(day)}
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                      {busy ? "Membuat rencana…" : "Buat rencana Fakultatif"}
                    </Button>
                  </CanAccess>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
