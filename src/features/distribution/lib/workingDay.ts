const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

/**
 * The day's name when `date` (YYYY-MM-DD) is not one the agency works, or null.
 * A warning only: a Sunday delivery happens, and a plan for one must not be
 * refused because of a setting.
 */
export function offDayName(date: string, workingDays: number[] | undefined): string | null {
  if (!date || !workingDays?.length) return null;
  // Read as UTC: the string has no zone, and a local midnight would shift the
  // weekday in a browser west of it.
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (Number.isNaN(day)) return null;
  return workingDays.includes(day) ? null : HARI[day];
}
