import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useAuthStore } from "@/features/auth/store/authStore";
import { loginErrorMessage } from "@/features/auth/lib/loginError";
import { landingPathFor } from "@/layouts/nav";
import { Field, TextInput } from "@/components/common/Field";
import { Button } from "@/components/ui/button";
import { AuthScreen } from "@/features/auth/components/AuthScreen";
import { FormAlert } from "@/features/auth/components/FormAlert";

export function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const login = useAuthStore((state) => state.login);
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);
    try {
      await login(email, password);
      // Read after the store settles: a sopir belongs on their run, not on a
      // dashboard of trucks that are not theirs.
      navigate(landingPathFor(useAuthStore.getState().user?.permissions), {
        replace: true,
      });
    } catch (err) {
      // The email stays as typed; only a wrong password needs retyping.
      setError(loginErrorMessage(err));
      setPassword("");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthScreen title="Masuk" description="Gunakan akun yang terdaftar di konsol agen Anda.">
      <form onSubmit={handleSubmit} className="mt-7 space-y-4">
        {/* Email or username: the service matches either, and crew
            logins for the driver app have a username and no email. A
            type="email" field refused them before the request was sent. */}
        <Field label="Email atau username" htmlFor="email" required>
          <TextInput
            id="email"
            type="text"
            mono
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="nama@perusahaan.id atau username"
            value={email}
            invalid={!!error}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>

        <Field label="Kata sandi" htmlFor="password" required>
          <div className="relative">
            <TextInput
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Kata sandi Anda"
              value={password}
              invalid={!!error}
              onChange={(e) => setPassword(e.target.value)}
              className="pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={
                showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"
              }
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-ink-muted transition-colors hover:text-ink"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </Field>

        <p className="text-right text-sm">
          <Link to="/forgot-password" className="inline-block py-2 font-medium text-ink underline underline-offset-4 hover:text-ink-muted">
            Lupa kata sandi?
          </Link>
        </p>

        {error && <FormAlert>{error}</FormAlert>}

        <Button type="submit" className="w-full" size="lg" disabled={isLoading}>
          {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
          {isLoading ? "Memeriksa…" : "Masuk ke konsol"}
        </Button>
      </form>
    </AuthScreen>
  );
}
