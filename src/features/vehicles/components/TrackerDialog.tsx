/**
 * Pelacak lokasi: what reports this truck's position when the sopir's page
 * cannot, which is whenever the phone locks.
 */
import { useState } from "react";
import { Check, Copy, Loader2, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Field, SegmentedControl, TextInput } from "@/components/common/Field";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDeskMutation } from "@/hooks/useDeskMutation";
import { relativeTime } from "@/lib/format";
import { addTracker, removeTracker, type NewTracker, type Tracker, type TrackerKind } from "../api/trackerApi";
import { forwardUrl, isQuiet, phoneSetupLink, positionUrl } from "../lib/trackerSetup";

const KIND_LABEL: Record<TrackerKind, string> = { phone: "HP", gps: "Alat GPS" };

interface Truck {
  id: string;
  plat: string;
}

interface Props {
  truck: Truck | null;
  /** Undefined while loading or when the list could not be read. */
  trackers: Tracker[] | undefined;
  failed: boolean;
  canEdit: boolean;
  onClose: () => void;
}

export function TrackerDialog({ truck, ...rest }: Props) {
  return (
    <Dialog open={!!truck} onOpenChange={(open) => !open && rest.onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        {/* Keyed by truck so another truck starts from an empty form. */}
        {truck && <TrackerPanel key={truck.id} truck={truck} {...rest} />}
      </DialogContent>
    </Dialog>
  );
}

function TrackerPanel({ truck, trackers, failed, canEdit, onClose }: Omit<Props, "truck"> & { truck: Truck }) {
  const [kind, setKind] = useState<TrackerKind>("phone");
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [added, setAdded] = useState<NewTracker | null>(null);
  const [removing, setRemoving] = useState<Tracker | null>(null);

  const add = useDeskMutation({
    mutationFn: addTracker,
    errorTitle: "Pelacak tidak ditambahkan",
    onDone: (tracker) => {
      setAdded(tracker);
      setName("");
    },
  });
  const remove = useDeskMutation({
    mutationFn: removeTracker,
    errorTitle: "Pelacak tidak dihapus",
    success: "Pelacak dihapus",
    onDone: () => setRemoving(null),
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("Nama pelacak wajib diisi.");
      return;
    }
    setError(undefined);
    add.mutate({ vehicle_id: truck.id, kind, name: name.trim() });
  };

  if (added) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Pasang {added.name}</DialogTitle>
          <DialogDescription>
            Selesaikan sekarang: kode ini hanya tampil sekali. Kalau hilang, hapus pelacaknya lalu tambahkan lagi.
          </DialogDescription>
        </DialogHeader>
        {added.kind === "phone" ? <PhoneSetup token={added.token} /> : <GpsSetup token={added.token} />}
        <DialogFooter>
          <Button type="button" onClick={() => setAdded(null)}>Sudah dipasang</Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Pelacak lokasi {truck.plat}</DialogTitle>
        <DialogDescription>
          HP atau alat GPS di truk ini. Posisinya tetap terkirim saat layar HP terkunci. Yang dicatat hanya posisi selama
          truk menjalankan rit, dan hanya kalau rekam lokasi sopir aktif di Pengaturan.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-5 py-4">
        {failed ? (
          <p role="alert" className="text-xs text-rust-ink">Daftar pelacak tidak bisa dimuat. Tutup lalu buka lagi.</p>
        ) : !trackers ? (
          <p className="text-xs text-ink-muted">Memuat pelacak…</p>
        ) : trackers.length === 0 ? (
          <p className="text-xs text-ink-muted">Belum ada pelacak di truk ini.</p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {trackers.map((tracker) => (
              <li key={tracker.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs text-ink">
                    {tracker.name} <span className="text-ink-muted">({KIND_LABEL[tracker.kind]})</span>
                  </p>
                  <p className={isQuiet(tracker.last_seen_at) ? "text-2xs text-signal-ink" : "text-2xs text-ink-muted"}>
                    {tracker.last_seen_at ? `Terakhir mengirim ${relativeTime(tracker.last_seen_at)}` : "Belum pernah mengirim"}
                    {tracker.battery_pct !== undefined && `, baterai ${tracker.battery_pct}%`}
                  </p>
                </div>
                {canEdit && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Hapus pelacak ${tracker.name}`}
                    onClick={() => setRemoving(tracker)}
                    className="hover:bg-rust-soft hover:text-rust-ink"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canEdit && (
          <form onSubmit={submit} className="space-y-4">
            <SegmentedControl
              value={kind}
              onChange={setKind}
              options={[
                { value: "phone", label: KIND_LABEL.phone },
                { value: "gps", label: KIND_LABEL.gps },
              ]}
            />
            <Field label="Nama pelacak" htmlFor="tracker-name" error={error} required>
              <TextInput
                id="tracker-name"
                placeholder={kind === "phone" ? "HP kabin" : "GPS kabin"}
                maxLength={100}
                value={name}
                invalid={!!error}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Button type="submit" size="sm" disabled={add.isPending}>
              {add.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Tambah pelacak
            </Button>
          </form>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Tutup</Button>
      </DialogFooter>

      <ConfirmDialog
        isOpen={!!removing}
        title={`Hapus pelacak ${removing?.name ?? ""}?`}
        message="Posisi dari pelacak ini langsung ditolak. Perjalanan yang sudah tercatat tetap tersimpan."
        confirmLabel="Hapus"
        variant="destructive"
        isPending={remove.isPending}
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </>
  );
}

function PhoneSetup({ token }: { token: string }) {
  return (
    <div className="space-y-4 py-4 text-xs leading-relaxed text-ink">
      <ol className="list-decimal space-y-1.5 pl-4">
        <li>Di HP yang ikut di truk, pasang aplikasi Traccar Client dari Play Store atau App Store.</li>
        <li>Buka pengaturan aplikasinya, lalu pindai kode QR ini dari sana. Kamera biasa tidak bisa.</li>
        <li>Izinkan lokasi sepanjang waktu, dan matikan penghemat baterai untuk aplikasi ini.</li>
        <li>Nyalakan pelacakan. Pelacak ini lalu tertulis baru saja mengirim di daftar.</li>
      </ol>
      {/* White whatever the theme: a camera needs dark on light. */}
      <div className="mx-auto w-fit rounded-sm bg-white p-4">
        <QRCodeSVG value={phoneSetupLink(token)} size={208} title="Kode QR pengaturan pelacak" />
      </div>
      <p className="text-ink-muted">Kalau tidak bisa dipindai, isi dua kolom ini di pengaturan aplikasi:</p>
      <CopyRow label="Server URL" value={positionUrl()} />
      <CopyRow label="Device identifier" value={token} />
    </div>
  );
}

function GpsSetup({ token }: { token: string }) {
  return (
    <div className="space-y-4 py-4 text-xs leading-relaxed text-ink">
      <p>
        Alat GPS mengirim posisinya ke server Traccar atau ke server vendornya, lalu server itu meneruskannya ke alamat
        ini. Di Traccar, isi alamat ini sebagai atribut <span className="data">forward.url</span> pada perangkatnya.
      </p>
      <CopyRow label="Alamat penerusan" value={forwardUrl(token)} />
      <p className="text-ink-muted">
        Kalau memakai server vendor, berikan alamat ini ke vendor dan minta mereka mengganti isi kurung kurawal dengan
        data alat. Kecepatan dikirim dalam knot.
      </p>
    </div>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // Refused outside a secure context; the value is on screen to select.
    }
  };
  return (
    <div>
      <p className="text-2xs text-ink-muted">{label}</p>
      <div className="flex items-start gap-2">
        <code className="data min-w-0 flex-1 select-all break-all rounded-sm bg-panel-sunk px-2.5 py-2 text-2xs">{value}</code>
        <Button type="button" variant="outline" size="icon" aria-label={`Salin ${label}`} onClick={copy}>
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  );
}
