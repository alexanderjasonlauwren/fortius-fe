import { scopeKey } from "@/lib/scope";
import { useResettableState } from "@/hooks/useResettableState";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { getSystemConfig, saveOperations } from "@/features/system/api/systemApi";
import { useDeskMutation } from "@/hooks/useDeskMutation";
import { Panel, PanelBody, PanelHeader, Skeleton } from "@/components/common/Panel";
import { Field, TextInput, Toggle } from "@/components/common/Field";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { OperationsEntity } from "@/types/domain";
import { outletLabel } from "@/lib/lexicon";

const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

/** An emptied number field is unset, not zero. */
const toNumber = (value: string) => (value === "" ? null : Number(value));

/* ── operations ────────────────────────────────────────────────────────── */

export function OperationsSection() {
  const config = useQuery({ queryKey: [...scopeKey(), "system-config"], queryFn: getSystemConfig });
  const [form, setForm] = useResettableState<OperationsEntity | null>([config.data], () =>
    config.data ? { ...config.data.operasi } : null,
  );

  const saveMutation = useDeskMutation({
    mutationFn: (values: OperationsEntity) => saveOperations(values),
    errorTitle: "Jadwal operasi tidak tersimpan",
    success: "Jadwal operasi disimpan",
    refreshesShell: true,
  });

  const dirty =
    !!form && !!config.data && JSON.stringify(form) !== JSON.stringify(config.data.operasi);

  if (!form) return <Skeleton className="h-64 w-full" />;

  const toggleDay = (day: number) =>
    setForm({
      ...form,
      hariKerja: form.hariKerja.includes(day)
        ? form.hariKerja.filter((d) => d !== day)
        : [...form.hariKerja, day].sort(),
    });

  return (
    <Panel>
      <PanelHeader
        title="Jadwal operasi"
        hint="Dipakai perencanaan distribusi dan saran penugasan armada"
        actions={
          dirty && (
            <>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => config.data && setForm({ ...config.data.operasi })}
              >
                Urungkan
              </Button>
              <Button
                size="xs"
                onClick={() => saveMutation.mutate(form)}
                disabled={saveMutation.isPending}
              >
                Simpan
              </Button>
            </>
          )
        }
      />
      <PanelBody className="space-y-5">
        <div>
          <p className="label mb-2 text-2xs text-ink-muted">Hari kerja</p>
          <div className="flex flex-wrap gap-1.5">
            {HARI.map((nama, day) => {
              const on = form.hariKerja.includes(day);
              return (
                <button
                  key={nama}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleDay(day)}
                  className={cn(
                    "rounded-sm border px-3 py-1.5 text-xs font-medium transition-colors",
                    on
                      ? "border-ink bg-ink text-ink-on"
                      : "border-line text-ink-muted hover:border-line-strong hover:text-ink",
                  )}
                >
                  {nama}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            Rencana untuk hari yang tidak dipilih tetap bisa dibuat, dengan peringatan di formulirnya.
          </p>
        </div>

        <div className="border-t border-line">
          <Toggle
            label="Rekam lokasi saat sopir mencatat pengiriman"
            description="Titik koordinat diambil hanya pada saat tombol ditekan, bukan sepanjang hari. Pengiriman tetap dapat dicatat bila GPS tidak aktif."
            checked={form.rekamLokasi}
            onChange={(rekamLokasi) => setForm({ ...form, rekamLokasi })}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {form.rekamLokasi && (
            <Field
              label={`Radius wajar dari ${outletLabel()}`}
              htmlFor="ops-radius"
              hint="Penutupan surat jalan di luar radius ini ditandai di Monitoring. Meter."
            >
              <TextInput
                id="ops-radius"
                type="number"
                mono
                min={50}
                max={5000}
                step="any"
                value={form.radiusGeofenceMeter}
                onChange={(e) =>
                  setForm({ ...form, radiusGeofenceMeter: Number(e.target.value) })
                }
              />
            </Field>
          )}
          <Field
            label="Jangkauan perencanaan"
            htmlFor="ops-lead"
            hint="Rencana manual lebih dari sekian hari ke depan ditolak. Kosongkan bila tidak dibatasi."
          >
            <TextInput
              id="ops-lead"
              type="number"
              mono
              min={1}
              max={90}
              placeholder="Tidak dibatasi"
              value={form.leadTimeHari ?? ""}
              onChange={(e) => setForm({ ...form, leadTimeHari: toNumber(e.target.value) })}
            />
          </Field>
          <Field
            label="Batas pembayaran"
            htmlFor="ops-cutoff"
            hint="Pembayaran yang masuk setelah jam ini ditandai terlambat pada rencana hari itu. Kosongkan bila tidak dipakai."
          >
            <TextInput
              id="ops-cutoff"
              type="time"
              mono
              value={form.batasPembayaran ?? ""}
              onChange={(e) => setForm({ ...form, batasPembayaran: e.target.value || null })}
            />
          </Field>
        </div>

        <div className="space-y-4 border-t border-line pt-5">
          <div>
            <p className="label text-2xs text-ink-muted">Saran penugasan armada</p>
            <p className="mt-1 text-xs text-ink-muted">
              Dipakai menghitung perkiraan jam tiba dan membagi {outletLabel()} ke rit.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Jam berangkat"
              htmlFor="ops-berangkat"
              hint="Rit pertama berangkat pada jam ini. Kosong mengikuti jam buka."
            >
              <TextInput
                id="ops-berangkat"
                type="time"
                mono
                value={form.jamBerangkat ?? ""}
                onChange={(e) => setForm({ ...form, jamBerangkat: e.target.value || null })}
              />
            </Field>
            <Field
              label="Durasi singgah"
              htmlFor="ops-durasi"
              hint={`Menit untuk bongkar di setiap ${outletLabel()}. Kosong dihitung 15 menit.`}
            >
              <TextInput
                id="ops-durasi"
                type="number"
                mono
                min={15}
                max={240}
                placeholder="15"
                value={form.durasiSinggahMenit ?? ""}
                onChange={(e) =>
                  setForm({ ...form, durasiSinggahMenit: toNumber(e.target.value) })
                }
              />
            </Field>
            <Field
              label="Kecepatan rata-rata"
              htmlFor="ops-kecepatan"
              hint="Kilometer per jam, termasuk macet. Kosong dihitung 25."
            >
              <TextInput
                id="ops-kecepatan"
                type="number"
                mono
                min={1}
                step="any"
                placeholder="25"
                value={form.kecepatanKmJam ?? ""}
                onChange={(e) => setForm({ ...form, kecepatanKmJam: toNumber(e.target.value) })}
              />
            </Field>
            <Field
              label="Maksimal rit per sopir"
              htmlFor="ops-rit"
              hint="Rit yang boleh disarankan untuk satu sopir dalam sehari. Kosong dihitung 2."
            >
              <TextInput
                id="ops-rit"
                type="number"
                mono
                min={1}
                max={99}
                placeholder="2"
                value={form.maksRitPerSopir ?? ""}
                onChange={(e) => setForm({ ...form, maksRitPerSopir: toNumber(e.target.value) })}
              />
            </Field>
          </div>
        </div>

        <p className="flex items-start gap-2.5 rounded-md border border-line bg-panel-sunk px-4 py-3 text-xs leading-relaxed text-ink-muted">
          <CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Jam buka dan tutup diatur di panel Operasional. Pemberhentian yang
          diperkirakan tiba setelah jam tutup ditandai pada saran penugasan.
        </p>
      </PanelBody>
    </Panel>
  );
}
