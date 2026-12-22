/** The acting tenant's branches: where outlets, drivers and trucks are filed and runs start. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, Pencil, Plus, Trash2 } from "lucide-react";
import { deleteBranch, getBranches, saveBranch } from "@/features/tenancy/api/tenancyApi";
import type { SaveBranchInput } from "@/features/tenancy/api/contract";
import { LocationPicker } from "@/features/outlet/components/LocationPicker";
import { CanAccess } from "@/features/rbac/components/CanAccess";
import { PERMISSIONS } from "@/features/rbac/permissions";
import { useDeskMutation } from "@/hooks/useDeskMutation";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { DataTable, type Column } from "@/components/common/DataTable";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Field, TextInput, Toggle } from "@/components/common/Field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { getActingTenant, scopeKey } from "@/lib/scope";
import type { BranchEntity } from "@/types/domain";

const EMPTY: SaveBranchInput = {
  kode: "", nama: "", alamat: "", kota: "", provinsi: "", penanggungJawab: "", telepon: "",
  lat: 0, lng: 0, utama: false, aktif: true,
};

export function BranchSection() {
  const list = useQuery({
    queryKey: [...scopeKey(), "branches", "manage"],
    queryFn: () => getBranches(getActingTenant()),
  });
  const [editing, setEditing] = useState<{ form: SaveBranchInput; was?: BranchEntity } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<BranchEntity | null>(null);

  // Both refresh the shell: the branch switcher in the header lists these.
  const save = useDeskMutation({
    mutationFn: saveBranch,
    errorTitle: "Cabang tidak tersimpan",
    success: (_, input) => ({ title: `Cabang ${input.nama} tersimpan` }),
    onDone: () => setEditing(null),
    refreshesShell: true,
  });
  const remove = useDeskMutation({
    mutationFn: (branch: BranchEntity) => deleteBranch(branch.id),
    errorTitle: "Cabang tidak terhapus",
    success: "Cabang dihapus",
    onDone: () => setPendingDelete(null),
    refreshesShell: true,
  });

  const form = editing?.form;
  const set = (patch: Partial<SaveBranchInput>) =>
    editing && setEditing({ ...editing, form: { ...editing.form, ...patch } });
  // The service checks a phone's format and has no way to receive "none".
  const phoneCleared = !!editing?.was?.telepon && !form?.telepon.trim();

  const columns: Column<BranchEntity>[] = [
    {
      key: "nama",
      header: "Cabang",
      render: (row) => (
        <>
          <span className="block font-medium text-ink">
            {row.nama}
            {row.utama && <span className="ml-2 rounded-sm bg-panel-raised px-1.5 py-0.5 text-2xs text-ink-muted">utama</span>}
          </span>
          <span className="data block text-2xs text-ink-muted">{row.kode}</span>
        </>
      ),
      sortValue: (row) => row.nama,
    },
    {
      key: "kota",
      header: "Lokasi",
      render: (row) => (
        <>
          <span className="block text-xs text-ink">{row.kota || "—"}</span>
          {row.lat === 0 && row.lng === 0 && (
            <span className="block text-2xs text-signal-ink">Titik peta belum diisi</span>
          )}
        </>
      ),
    },
    {
      key: "kontak",
      header: "Penanggung jawab",
      render: (row) => (
        <>
          <span className="block text-xs text-ink">{row.penanggungJawab || "—"}</span>
          <span className="data block text-2xs text-ink-muted">{row.telepon}</span>
        </>
      ),
    },
    {
      key: "status",
      header: "Status",
      width: "7rem",
      render: (row) => <StatusBadge variant={row.aktif ? "success" : "draft"} label={row.aktif ? "Aktif" : "Nonaktif"} />,
    },
    {
      key: "aksi",
      header: "",
      align: "right",
      width: "1%",
      render: (row) => (
        <div className="flex items-center justify-end gap-1">
          <CanAccess permission={PERMISSIONS.BRANCHES_EDIT}>
            <Button variant="ghost" size="icon-xs" aria-label={`Ubah ${row.nama}`}
              onClick={() => setEditing({ form: { ...EMPTY, ...row }, was: row })}>
              <Pencil className="h-3.5 w-3.5" />
            </Button>
          </CanAccess>
          {!row.utama && (
            <CanAccess permission={PERMISSIONS.BRANCHES_DELETE}>
              <Button variant="ghost" size="icon-xs" aria-label={`Hapus ${row.nama}`}
                onClick={() => setPendingDelete(row)} className="hover:bg-rust-soft hover:text-rust-ink">
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </CanAccess>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <Panel>
        <PanelHeader
          title="Cabang"
          hint="Tempat armada, sopir dan pelanggan terdaftar. Rute dihitung dari titik peta cabang."
          actions={
            <CanAccess permission={PERMISSIONS.BRANCHES_CREATE}>
              <Button size="sm" onClick={() => setEditing({ form: { ...EMPTY } })}>
                <Plus className="h-3.5 w-3.5" />
                Tambah cabang
              </Button>
            </CanAccess>
          }
        />
        <DataTable
          columns={columns}
          data={list.data ?? []}
          isLoading={list.isLoading}
          rowKey={(row) => row.id}
          spineFor={(row) => (row.aktif ? "text-pine" : "text-draft")}
          emptyIcon={Building2}
          emptyMessage={list.isError ? "Cabang gagal dimuat" : "Belum ada cabang"}
          emptyDescription={list.isError ? "Coba muat ulang halaman." : "Tambahkan cabang pertama dan jadikan cabang utama."}
          dense
        />
      </Panel>

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          {form && (
            <form onSubmit={(e) => { e.preventDefault(); save.mutate(form); }}>
              <DialogHeader>
                <DialogTitle>{form.id ? `Ubah ${editing.was?.nama}` : "Tambah cabang"}</DialogTitle>
                <DialogDescription>Setiap cabang punya urutan nomor dokumen sendiri.</DialogDescription>
              </DialogHeader>
              <div className="grid grid-cols-1 gap-4 py-4 sm:grid-cols-2">
                <Field label="Kode" htmlFor="br-kode" required>
                  <TextInput id="br-kode" mono minLength={2} maxLength={50} value={form.kode} onChange={(e) => set({ kode: e.target.value })} />
                </Field>
                <Field label="Nama" htmlFor="br-nama" required>
                  <TextInput id="br-nama" minLength={2} maxLength={150} value={form.nama} onChange={(e) => set({ nama: e.target.value })} />
                </Field>
                <Field label="Penanggung jawab" htmlFor="br-pj">
                  <TextInput id="br-pj" maxLength={255} value={form.penanggungJawab} onChange={(e) => set({ penanggungJawab: e.target.value })} />
                </Field>
                <Field label="Telepon" htmlFor="br-telp"
                  error={phoneCleared ? "Nomor tidak bisa dikosongkan, hanya diganti." : undefined}>
                  <TextInput id="br-telp" mono value={form.telepon} invalid={phoneCleared} onChange={(e) => set({ telepon: e.target.value })} />
                </Field>
                <Field label="Alamat" htmlFor="br-alamat" className="sm:col-span-2">
                  <TextInput id="br-alamat" maxLength={2000} value={form.alamat} onChange={(e) => set({ alamat: e.target.value })} />
                </Field>
                <Field label="Kota" htmlFor="br-kota">
                  <TextInput id="br-kota" maxLength={100} value={form.kota} onChange={(e) => set({ kota: e.target.value })} />
                </Field>
                <Field label="Provinsi" htmlFor="br-prov">
                  <TextInput id="br-prov" maxLength={100} value={form.provinsi} onChange={(e) => set({ provinsi: e.target.value })} />
                </Field>
                <LocationPicker lat={form.lat} lng={form.lng} subject="cabang" onChange={(lat, lng) => set({ lat, lng })} />
                <div className="border-t border-line sm:col-span-2">
                  <Toggle
                    label="Cabang utama"
                    description={editing.was?.utama
                      ? "Untuk menggantinya, jadikan cabang lain sebagai cabang utama."
                      : "Dipakai bila cabang tidak dipilih saat mencatat data baru. Hanya satu cabang yang bisa menjadi utama."}
                    checked={form.utama}
                    disabled={editing.was?.utama || !form.aktif}
                    onChange={(utama) => set({ utama })}
                  />
                  {form.id && !editing.was?.utama && (
                    <Toggle
                      label="Aktif"
                      description="Riwayat cabang nonaktif tetap tersimpan."
                      checked={form.aktif}
                      disabled={form.utama}
                      onChange={(aktif) => set({ aktif })}
                    />
                  )}
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" type="button" onClick={() => setEditing(null)}>Batal</Button>
                <Button type="submit" disabled={form.kode.trim().length < 2 || form.nama.trim().length < 2 || phoneCleared || save.isPending}>
                  Simpan cabang
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        isOpen={!!pendingDelete}
        title={`Hapus cabang ${pendingDelete?.nama}?`}
        message="Cabang hilang dari semua pilihan."
        details="Cabang yang sudah punya data tidak bisa dihapus. Nonaktifkan saja."
        confirmLabel="Hapus cabang"
        isPending={remove.isPending}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => pendingDelete && remove.mutate(pendingDelete)}
      />
    </>
  );
}
