/**
 * Each delivery's share of what the bank debited, split by tabung to the
 * rupiah -- the rule the receipt engine's contract uses (PENEBUSAN_SA.md) and
 * the backend applies (saredemption.splitByQuantity), shown before saving so
 * the user sees the amounts that will be booked. Every line but the last is
 * its exact share rounded to the rupiah (half up); the last takes what is
 * left, so the shares add back exactly.
 */
export function splitByQuantity(total: number, quantities: number[]): number[] {
  const totalQty = quantities.reduce((s, q) => s + q, 0);
  if (totalQty <= 0 || total <= 0 || quantities.length === 0) return quantities.map(() => 0);
  // Work in sen so a total with cents survives float arithmetic.
  const totalSen = Math.round(total * 100);
  const shares = quantities.map((q, i) =>
    i === quantities.length - 1 ? 0 : Math.round((totalSen * q) / totalQty / 100) * 100);
  shares[shares.length - 1] = totalSen - shares.reduce((s, x) => s + x, 0);
  return shares.map((s) => s / 100);
}
