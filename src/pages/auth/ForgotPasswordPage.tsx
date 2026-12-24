import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { authApi } from "@/features/auth/api/authApi";
import { AuthScreen } from "@/features/auth/components/AuthScreen";
import { FormAlert } from "@/features/auth/components/FormAlert";
import { resetErrorMessage } from "@/features/auth/lib/resetError";
import { Field, TextInput } from "@/components/common/Field";
import { Button } from "@/components/ui/button";

/** Asks for a reset link. The answer never says whether the account exists. */
export function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSending(true);
    try {
      await authApi.forgotPassword(identifier);
      setSent(true);
    } catch (err) {
      setError(resetErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <AuthScreen title="Cek email Anda" description={<>Kalau akun <strong className="text-ink">{identifier.trim()}</strong> terdaftar dan punya email, tautannya segera sampai di sana.</>}>
        <ul className="mt-6 list-disc space-y-2 pl-5 text-sm text-ink">
          <li>Tautan berlaku 30 menit dan hanya bisa dipakai sekali.</li>
          <li>Belum ada? Cek folder spam.</li>
          <li>Akun Anda tidak punya email? Minta admin mengganti kata sandinya.</li>
        </ul>
        <Button asChild variant="outline" size="lg" className="mt-7 w-full">
          <Link to="/login">Kembali ke halaman masuk</Link>
        </Button>
      </AuthScreen>
    );
  }

  return (
    <AuthScreen title="Lupa kata sandi" description="Kami kirim tautan ke email akun Anda untuk membuat kata sandi baru.">
      <form onSubmit={handleSubmit} className="mt-7 space-y-4">
        <Field label="Email atau username" htmlFor="identifier" required>
          <TextInput
            id="identifier"
            mono
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="nama@perusahaan.id atau username"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
          />
        </Field>
        {error && <FormAlert>{error}</FormAlert>}
        <Button type="submit" className="w-full" size="lg" disabled={sending || !identifier.trim()}>
          {sending && <Loader2 className="h-4 w-4 animate-spin" />}
          {sending ? "Mengirim…" : "Kirim tautan"}
        </Button>
        <Button asChild variant="ghost" className="w-full">
          <Link to="/login">Kembali ke halaman masuk</Link>
        </Button>
      </form>
    </AuthScreen>
  );
}
