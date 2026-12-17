import type { PlanOption } from "../types";

/**
 * The agreement to keep selected when the delivery date changes: an SA covers
 * one month, and left on December a November date only reports that SIM3LON
 * has no data for it.
 */
export function saForDate(options: PlanOption[], selectedId: string, date: string): string {
  const covers = (o: PlanOption) => !!o.periodStart && !!o.periodEnd && date >= o.periodStart && date <= o.periodEnd;
  const selected = options.find((o) => o.id === selectedId);
  if (!date || !selected || covers(selected)) return selectedId;
  const match = options.find((o) => !o.disabled && o.agreementType === selected.agreementType && covers(o));
  return match?.id ?? selectedId;
}
