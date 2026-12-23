import type { OutletTargetLine } from "../api/outletTargetApi.contract";

export interface TargetRow {
  productId: string;
  nama: string;
  /** As typed. Blank: nobody has set one. */
  jumlah: string;
}

/**
 * One row per product the agency sells, with the month's figure where there is
 * one. A product since retired keeps its row while it still has a target, or
 * the month's total could not be explained from the form.
 */
export function targetRows(
  products: { id: string; nama: string }[],
  targets: OutletTargetLine[],
): TargetRow[] {
  const byProduct = new Map(targets.map((t) => [t.productId, t]));
  const rows = products.map((p) => ({
    productId: p.id,
    nama: p.nama,
    jumlah: byProduct.has(p.id) ? String(byProduct.get(p.id)!.jumlah) : "",
  }));
  const sold = new Set(products.map((p) => p.id));
  for (const t of targets) {
    if (!sold.has(t.productId)) rows.push({ productId: t.productId, nama: t.nama, jumlah: String(t.jumlah) });
  }
  return rows;
}

/**
 * What to send: only rows that changed. A figure wiped from the form becomes
 * zero, because the service keeps a product left out of the list as it was.
 */
export function changedTargets(before: TargetRow[], after: TargetRow[]): { productId: string; jumlah: number }[] {
  const was = new Map(before.map((r) => [r.productId, r.jumlah]));
  return after
    .filter((r) => r.jumlah.trim() !== (was.get(r.productId) ?? ""))
    .map((r) => ({ productId: r.productId, jumlah: Number(r.jumlah) || 0 }));
}
