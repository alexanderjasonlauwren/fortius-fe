/** Sets an outlet's monthly target per product: what its quota meter measures against. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getOutletTargets, saveOutletTargets } from "@/features/outlet/api/outletTargetApi";
import { changedTargets, targetRows, type TargetRow } from "@/features/outlet/lib/targetLines";
import { getProducts } from "@/features/products/api/productApi";
import { currentJakartaMonth } from "@/features/sa/lib/period";
import { useDeskMutation } from "@/hooks/useDeskMutation";
import { useResettableState } from "@/hooks/useResettableState";
import { Field, TextInput } from "@/components/common/Field";
import { Skeleton } from "@/components/common/Panel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { unitLabel } from "@/lib/lexicon";
import { scopeKey } from "@/lib/scope";

export function OutletTargetDialog({
  outletId,
  outletName,
  onClose,
}: {
  outletId: string;
  outletName: string;
  onClose: () => void;
}) {
  const [month, setMonth] = useState(currentJakartaMonth());
  const products = useQuery({
    queryKey: [...scopeKey(), "outlet-targets", "products"],
    queryFn: () => getProducts(),
  });
  const targets = useQuery({
    queryKey: [...scopeKey(), "outlet-targets", outletId, month],
    queryFn: () => getOutletTargets(outletId, month),
    enabled: /^\d{4}-\d{2}$/.test(month),
  });

  // An accessory is sold with a registration kit, never delivered against a
  // quota, and an empty cylinder comes back rather than goes out.
  const loaded =
    products.data && targets.data
      ? targetRows(
          products.data.filter((p) => p.aktif && p.productKind === "commodity"),
          targets.data,
        )
      : null;
  const [rows, setRows] = useResettableState<TargetRow[] | null>(
    [products.data, targets.data],
    () => loaded,
  );
  const changes = loaded && rows ? changedTargets(loaded, rows) : [];
  const invalid = changes.some((c) => !Number.isInteger(c.jumlah) || c.jumlah < 0);

  const save = useDeskMutation({
    mutationFn: saveOutletTargets,
    errorTitle: "Target tidak tersimpan",
    success: "Target disimpan",
    onDone: onClose,
  });
  const failed = products.error ?? targets.error;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ outletId, month, lines: changes });
          }}
        >
          <DialogHeader>
            <DialogTitle>Target {outletName}</DialogTitle>
            <DialogDescription>
              Jumlah {unitLabel()} per produk untuk satu bulan. Dipakai menghitung sisa kuota di
              halaman ini, pesanan, dan perencanaan.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <Field label="Bulan" htmlFor="tgt-month" required>
              <TextInput id="tgt-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
            </Field>
            {failed ? (
              <p className="text-sm text-rust-ink">{(failed as Error).message}</p>
            ) : !rows ? (
              <Skeleton className="h-24 w-full" />
            ) : rows.length === 0 ? (
              <p className="text-sm text-ink-muted">Belum ada produk aktif untuk diberi target.</p>
            ) : (
              <>
                {rows.map((row) => (
                  <Field key={row.productId} label={row.nama} htmlFor={`tgt-${row.productId}`}>
                    <TextInput
                      id={`tgt-${row.productId}`}
                      type="number"
                      mono
                      min={0}
                      step={1}
                      placeholder="Belum ada target"
                      value={row.jumlah}
                      onChange={(e) =>
                        setRows(
                          rows.map((r) =>
                            r.productId === row.productId ? { ...r, jumlah: e.target.value } : r,
                          ),
                        )
                      }
                    />
                  </Field>
                ))}
                <p className="text-xs text-ink-muted">
                  Total <span className="data text-ink">{formatNumber(rows.reduce((n, r) => n + (Number(r.jumlah) || 0), 0))}</span>{" "}
                  {unitLabel()}.
                </p>
              </>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" type="button" onClick={onClose}>
              Batal
            </Button>
            <Button type="submit" disabled={changes.length === 0 || invalid || save.isPending}>
              Simpan target
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
