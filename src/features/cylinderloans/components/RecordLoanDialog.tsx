/**
 * Catat peminjaman / Catat pengembalian: one borrow of tabung from the SPBE, or one
 * return of them. The operator names who lent, which product, and how many;
 * the day defaults to today but may be earlier, because reporting a loan late
 * is better than not reporting it (it is flagged, not refused).
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getLoanOptions, recordLoan, type LoanBalance, type LoanKind } from "@/features/cylinderloans/api/cylinderLoanApi";
import { useDeskMutation } from "@/hooks/useDeskMutation";
import { Field, SelectInput, TextareaInput, TextInput } from "@/components/common/Field";
import { NumberInput } from "@/components/common/NumberInput";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { todayIso } from "@/lib/date";
import { formatNumber } from "@/lib/format";
import { scopeKey } from "@/lib/scope";

interface RecordLoanDialogProps {
  open: boolean;
  kind: LoanKind;
  /** What is still out, so a return can say how much it may be. */
  balances: LoanBalance[];
  /** Opened from a balance row: its lender and product are filled in. */
  prefill?: { supplierId: string; productId: string };
  onClose: () => void;
}

const COPY: Record<LoanKind, { title: string; description: string; save: string; done: string }> = {
  borrow: {
    title: "Catat peminjaman tabung",
    description: "Isi setiap kali tabung dipinjam dari SPBE, walau akan dikembalikan hari ini.",
    save: "Simpan peminjaman",
    done: "Peminjaman tabung dicatat",
  },
  return: {
    title: "Catat pengembalian tabung",
    description: "Isi jumlah tabung yang dikembalikan ke SPBE. Boleh sebagian; sisanya tetap tercatat belum kembali.",
    save: "Simpan pengembalian",
    done: "Pengembalian tabung dicatat",
  },
};

export function RecordLoanDialog({ open, kind, balances, prefill, onClose }: RecordLoanDialogProps) {
  const [supplierId, setSupplierId] = useState(prefill?.supplierId ?? "");
  const [productId, setProductId] = useState(prefill?.productId ?? "");
  const [quantity, setQuantity] = useState(0);
  const [date, setDate] = useState(todayIso);
  const [notes, setNotes] = useState("");

  // Served under the loan permission, so a driver (who may not read suppliers
  // or products) can still fill this in.
  const options = useQuery({ queryKey: [...scopeKey(), "cylinder-loans", "options"], queryFn: getLoanOptions, enabled: open });

  const lenders = options.data?.lenders ?? [];
  // One lender is the common case (the SPBE); do not make the operator pick it.
  const lender = supplierId || (lenders.length === 1 ? lenders[0].id : "");
  const outstanding = balances.find((b) => b.supplierId === lender && b.productId === productId)?.outstanding ?? 0;
  const overReturn = kind === "return" && !!lender && !!productId && quantity > outstanding;

  const copy = COPY[kind];
  const save = useDeskMutation({
    mutationFn: () =>
      recordLoan({ supplierId: lender, productId, kind, quantity, eventDate: date, notes }),
    errorTitle: `${copy.title} gagal`,
    success: (entry) => ({
      title: copy.done,
      description: `${formatNumber(entry.quantity)} ${entry.productName ?? "tabung"}${entry.recordedLate ? " (dicatat terlambat)" : ""}`,
    }),
    onDone: onClose,
  });

  const ready = !!lender && !!productId && quantity >= 1 && !!date && !overReturn;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        {options.isError ? (
          <p className="text-sm text-rust-ink">Daftar pemberi pinjaman tidak dapat dimuat: {options.error.message}</p>
        ) : options.isSuccess && lenders.length === 0 ? (
          <p className="text-sm text-ink-muted">
            Belum ada pemberi pinjaman. Tambahkan SPBE sebagai vendor di Pengaturan, lalu kembali ke sini.
          </p>
        ) : (
          <div className="space-y-4">
            <Field label="Pemberi pinjaman (SPBE)" htmlFor="loan-supplier" required>
              <SelectInput id="loan-supplier" value={lender} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">Pilih pemberi pinjaman</option>
                {lenders.map((v) => (
                  <option key={v.id} value={v.id}>{v.code} · {v.name}</option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Produk tabung" htmlFor="loan-product" required>
              <SelectInput id="loan-product" value={productId} onChange={(e) => setProductId(e.target.value)}>
                <option value="">Pilih produk</option>
                {(options.data?.products ?? []).map((p) => (
                  <option key={p.id} value={p.id}>{p.code} · {p.name}</option>
                ))}
              </SelectInput>
            </Field>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field
                label="Jumlah tabung"
                htmlFor="loan-quantity"
                required
                error={overReturn ? `Hanya ${formatNumber(outstanding)} tabung yang masih dipinjam.` : undefined}
                hint={kind === "return" && lender && productId && !overReturn ? `Masih dipinjam: ${formatNumber(outstanding)}` : undefined}
              >
                <NumberInput
                  id="loan-quantity"
                  decimals={0}
                  placeholder="0"
                  value={quantity}
                  onValueChange={setQuantity}
                  invalid={overReturn}
                />
              </Field>
              <Field label="Tanggal" htmlFor="loan-date" required hint="Boleh tanggal lalu jika baru dilaporkan.">
                <TextInput id="loan-date" type="date" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
            </div>
            <Field label="Catatan" htmlFor="loan-notes">
              <TextareaInput id="loan-notes" rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Batal</Button>
          <Button disabled={!ready || save.isPending} onClick={() => save.mutate(undefined as never)}>
            {copy.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
