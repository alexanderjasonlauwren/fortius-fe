import { ApiError } from "@/lib/api";

/** The link is spent, expired or wrong: only a new one helps. */
export function isDeadResetLink(error: unknown): boolean {
  return error instanceof ApiError && error.code === "PASSWORD_RESET_LINK_INVALID";
}

/** What a refused reset says: the company's rules one by one when it is the
 *  password, otherwise the server's own sentence. */
export function resetErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return "Permintaan tidak terkirim. Periksa koneksi lalu coba lagi.";
  const rules = error.violations.map((v) => v.message.replace(/\.$/, "")).filter(Boolean);
  return rules.length > 0 ? `${rules.join(". ")}.` : error.message;
}
