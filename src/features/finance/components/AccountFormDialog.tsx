/** Adds an account to the chart, or edits one: code, name, note and whether it is still used. */
import { useState } from "react";
import { createAccount, updateAccount } from "@/features/finance/api/financeApi";
import type { AccountBalance } from "@/features/finance/lib/accounts";
import { useDeskMutation } from "@/hooks/useDeskMutation";
import { Field, SelectInput, TextInput, TextareaInput, Toggle } from "@/components/common/Field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { AccountEntity, AccountType } from "@/types/domain";

const TIPE: AccountType[] = ["Aset", "Kewajiban", "Ekuitas", "Pendapatan", "Beban"];

export function AccountFormDialog({
  account,
  chart,
  onClose,
}: {
  /** Absent: a new account. */
  account?: AccountEntity;
  chart: AccountBalance[];
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    kode: account?.kode ?? "",
    nama: account?.nama ?? "",
    tipe: account?.tipe ?? ("Beban" as AccountType),
    indukId: "",
    deskripsi: account?.deskripsi ?? "",
    aktif: account?.aktif ?? true,
  });

  const save = useDeskMutation({
    mutationFn: (values: typeof form) =>
      account
        ? updateAccount({
            id: account.id,
            versi: account.versi ?? 0,
            kode: values.kode.trim(),
            nama: values.nama.trim(),
            deskripsi: values.deskripsi.trim(),
            aktif: values.aktif,
          })
        : createAccount({
            kode: values.kode.trim(),
            nama: values.nama.trim(),
            tipe: values.tipe,
            indukId: values.indukId || undefined,
            deskripsi: values.deskripsi.trim() || undefined,
          }),
    errorTitle: "Akun tidak tersimpan",
    success: (_, values) => ({ title: `${values.kode} ${values.nama} tersimpan` }),
    onDone: onClose,
  });

  const parents = chart.filter((r) => r.akun.tipe === form.tipe && r.akun.aktif);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(form);
          }}
        >
          <DialogHeader>
            <DialogTitle>{account ? `Ubah ${account.kode}` : "Tambah akun"}</DialogTitle>
            <DialogDescription>
              {account
                ? "Mengganti kode atau nama tidak mengubah transaksi yang sudah tercatat."
                : "Akun baru bisa langsung dipakai di jurnal. Tipe dan akun induknya tidak bisa diubah setelah disimpan."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 gap-4 py-4 sm:grid-cols-2">
            <Field label="Kode" htmlFor="acc-kode" required>
              <TextInput id="acc-kode" mono maxLength={50} value={form.kode}
                onChange={(e) => setForm({ ...form, kode: e.target.value })} />
            </Field>
            <Field label="Nama" htmlFor="acc-nama" required>
              <TextInput id="acc-nama" maxLength={255} value={form.nama}
                onChange={(e) => setForm({ ...form, nama: e.target.value })} />
            </Field>
            {!account && (
              <>
                <Field label="Tipe" htmlFor="acc-tipe" required>
                  <SelectInput id="acc-tipe" value={form.tipe}
                    onChange={(e) => setForm({ ...form, tipe: e.target.value as AccountType, indukId: "" })}>
                    {TIPE.map((t) => <option key={t} value={t}>{t}</option>)}
                  </SelectInput>
                </Field>
                <Field label="Akun induk" htmlFor="acc-induk"
                  hint="Akun yang punya sub-akun tidak bisa menerima jurnal langsung.">
                  <SelectInput id="acc-induk" value={form.indukId}
                    onChange={(e) => setForm({ ...form, indukId: e.target.value })}>
                    <option value="">Tanpa induk</option>
                    {parents.map((r) => (
                      <option key={r.akun.id} value={r.akun.id}>{r.akun.kode} {r.akun.nama}</option>
                    ))}
                  </SelectInput>
                </Field>
              </>
            )}
            <Field label="Keterangan" htmlFor="acc-desk" className="sm:col-span-2">
              <TextareaInput id="acc-desk" maxLength={2000} value={form.deskripsi}
                onChange={(e) => setForm({ ...form, deskripsi: e.target.value })} />
            </Field>
            {account && !account.sistem && (
              <div className="border-t border-line sm:col-span-2">
                <Toggle
                  label="Aktif"
                  description="Akun nonaktif tidak bisa dipilih untuk transaksi baru. Saldo dan riwayatnya tetap di laporan."
                  checked={form.aktif}
                  onChange={(aktif) => setForm({ ...form, aktif })}
                />
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" type="button" onClick={onClose}>Batal</Button>
            <Button type="submit" disabled={!form.kode.trim() || !form.nama.trim() || save.isPending}>
              Simpan akun
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
