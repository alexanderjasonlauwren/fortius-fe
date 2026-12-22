/** An outlet's monthly targets, against `GET/PUT /outlets/:id/targets`. */
import { getOne, send } from "@/lib/api";
import type { OutletTargetApi, OutletTargetInput, OutletTargetLine } from "./outletTargetApi.contract";

interface MonthResponse {
  targets: { product_id: string; product_code: string; product_name: string; target_qty: number }[];
}

async function getOutletTargets(outletId: string, month: string): Promise<OutletTargetLine[]> {
  const row = await getOne<MonthResponse>(`/outlets/${outletId}/targets?period_month=${month}-01`);
  return row.targets.map((t) => ({
    productId: t.product_id,
    kode: t.product_code,
    nama: t.product_name,
    jumlah: t.target_qty,
  }));
}

async function saveOutletTargets(input: OutletTargetInput): Promise<void> {
  await send("put", `/outlets/${input.outletId}/targets`, {
    period_month: `${input.month}-01`,
    targets: input.lines.map((l) => ({ product_id: l.productId, target_qty: l.jumlah })),
  });
}

export const outletTargetApiHttp: OutletTargetApi = { getOutletTargets, saveOutletTargets };
