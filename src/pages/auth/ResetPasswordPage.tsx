import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { authApi } from "@/features/auth/api/authApi";
import { AuthScreen } from "@/features/auth/components/AuthScreen";
import { FormAlert } from "@/features/auth/components/FormAlert";
import { isDeadResetLink, resetErrorMessage } from "@/features/auth/lib/resetError";
import { Field, TextInput } from "@/components/common/Field";
import { Button } from "@/components/ui/button";

const MIN_LENGTH = 8;

/** Where the emailed link lands. The token is in the fragment, which the
 *  browser keeps to itself. */
export function ResetPasswordPage() {
  const token = useLocation().hash.slice(1);
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const tooShort = next.length > 0 && next.length < MIN_LENGTH;
  const mismatch = confirm.length > 0 && confirm !== next;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next.length < MIN_LENGTH || confirm !== next) return;
    setError(null);
    setSaving(true);
    try {
      await authApi.resetPassword(token, next);
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  if (done) {
    return (
      <AuthScreen title="Kata sandi sudah diganti" description="Semua perangkat akan diminta masuk lagi dengan kata sandi baru.">
        <Button asChild size="lg" className="mt-7 w-full">
          <Link to="/login" replace>Masuk ke konsol</Link>
        </Button>
      </AuthScreen>
    );
  }

  if (!token || isDeadResetLink(error)) {
    return (
      <AuthScreen title="Tautan tidak berlaku" description="Tautan ini sudah dipakai, lewat 30 menit, atau tidak lengkap.">
        <Button asChild size="lg" className="mt-7 w-full">
          <Link to="/forgot-password">Minta tautan baru</Link>
        </Button>
      </AuthScreen>
    );
  }

  return (
    <AuthScreen title="Buat kata sandi baru" description="Setelah disimpan, semua perangkat harus masuk lagi.">
      <form onSubmit={handleSubmit} className="mt-7 space-y-4">
        <Field label="Kata sandi baru" htmlFor="reset-next" required
          hint={`Minimal ${MIN_LENGTH} karakter, atau lebih kalau aturan perusahaan Anda begitu. Jangan pakai kata sandi lama.`}
          error={tooShort ? `Minimal ${MIN_LENGTH} karakter.` : undefined}>
          <TextInput id="reset-next" type="password" autoComplete="new-password" invalid={tooShort} value={next}
            onChange={(e) => setNext(e.target.value)} required />
        </Field>
        <Field label="Ulangi kata sandi baru" htmlFor="reset-confirm" required
          error={mismatch ? "Tidak sama dengan kata sandi baru." : undefined}>
          <TextInput id="reset-confirm" type="password" autoComplete="new-password" invalid={mismatch} value={confirm}
            onChange={(e) => setConfirm(e.target.value)} required />
        </Field>
        {error != null && <FormAlert>{resetErrorMessage(error)}</FormAlert>}
        <Button type="submit" className="w-full" size="lg" disabled={saving || next.length < MIN_LENGTH || confirm !== next}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {saving ? "Menyimpan…" : "Simpan kata sandi"}
        </Button>
      </form>
    </AuthScreen>
  );
}
