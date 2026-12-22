/**
 * Koreksi: undo one entry by adding its mirror image. The original stays in the
 * history and is marked dikoreksi; the reason is required because this tally is
 * what the SPBE's own count is compared with.
 */
import { useState } from "react";
import { reverseLoan, type LoanEntry } from "@/features/cylinderloans/api/cylinderLoanApi";
import { useDeskMutation } from "@/hooks/useDeskMutation";
import { Field, TextareaInput } from "@/components/common/Field";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { formatDateId, formatNumber } from "@/lib/format";

export function ReverseLoanDialog({ entry, onClose }: { entry: LoanEntry | null; onClose: () => void }) {
  const [reason, setReason] = useState("");

  const save = useDeskMutation({
    mutationFn: () => reverseLoan(entry!.id, reason.trim()),
    errorTitle: "Koreksi gagal disimpan",
    success: "Koreksi dicatat",
    onDone: onClose,
  });

  const what = entry?.eventType === "return" ? "pengembalian" : "peminjaman";
  return (
    <Dialog open={entry !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Koreksi catatan</DialogTitle>
          {entry && (
            <DialogDescription>
              Koreksi ini membatalkan {what} {formatNumber(entry.quantity)} {entry.productName ?? "tabung"} tanggal {formatDateId(entry.eventDate)}.
              Catatan lama tetap tampil di riwayat, ditandai dikoreksi.
            </DialogDescription>
          )}
        </DialogHeader>
        <Field label="Alasan koreksi" htmlFor="loan-reverse-reason" required>
          <TextareaInput
            id="loan-reverse-reason"
            rows={3}
            maxLength={2000}
            placeholder="Contoh: salah ketik jumlah"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Batal</Button>
          <Button disabled={reason.trim().length < 3 || save.isPending} onClick={() => save.mutate(undefined as never)}>
            Simpan koreksi
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
