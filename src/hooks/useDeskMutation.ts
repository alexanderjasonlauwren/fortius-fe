import { useCallback, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError, confirmOldDateOnNextWrite } from "@/lib/api";
import { askOldDate } from "@/lib/oldDateConfirmation";
import { useToast } from "@/hooks/useToast";
import type { ToastOptions } from "@/components/ui/toast-context";

/**
 * Every write in the console goes through here.
 *
 * Because all feature APIs read one shared store, a successful write can
 * invalidate everything: verifying a payment changes the finance page, the
 * dashboard's pending count, and the notification bell at once. It also gives
 * every action the same confirmation and failure voice.
 *
 * # Why invalidating everything is still the default
 *
 * It is correct, and React Query only refetches what is mounted. Narrowing it
 * globally would be a silent
 * regression across twenty screens that rely on the broad sweep -- a payment
 * verified on one page would stop updating the bell on another, and nobody
 * would notice until someone complained about a stale number.
 *
 * `invalidate` is the opt-out, for the one screen where the sweep is
 * genuinely expensive: the monitoring board polls every thirty seconds and
 * draws a Leaflet map whose rounds are road-snapped through a router, so one
 * "Berangkat" press re-runs every one of those requests. Pass the keys that
 * actually changed there, and leave the default everywhere else.
 *
 * # Shell queries are left out of the sweep
 *
 * The tenant and branch registries, the switchable tenants, the tenant's
 * settings and its intake policy sit under every page and almost never
 * change; refetching all five after every save was most of the "eight shell
 * requests per write" in Round 1 G15. They carry `meta: SHELL`, and only a
 * write that changes them -- Pengaturan, a tenant created, renamed or
 * deactivated -- passes `refreshesShell` to include them.
 */
export const SHELL = { shell: true } as const;

export function useDeskMutation<TArgs, TResult>({
  mutationFn,
  success,
  errorTitle = "Tindakan gagal",
  onDone,
  onFail,
  invalidate,
  refreshesShell = false,
}: {
  mutationFn: (args: TArgs) => Promise<TResult>;
  /** Confirmation copy. Use the past tense of the button that triggered it. */
  success?: string | ((result: TResult, args: TArgs) => ToastOptions);
  errorTitle?: string;
  onDone?: (result: TResult, args: TArgs) => void;
  onFail?: (error: Error, args: TArgs) => void;
  /**
   * The query keys this write actually affects. Omitted, everything is
   * invalidated -- see the note above before narrowing anything.
   */
  invalidate?: readonly unknown[][];
  /** This write changes shell data (settings, tenants): refresh it too. */
  refreshesShell?: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast, dismiss } = useToast();
  const errorToast = useRef<number | null>(null);
  const inFlight = useRef(new Map<string, Promise<TResult>>());

  const mutation = useMutation<TResult, Error, TArgs>({
    // A date more than 31 days back is asked about, and the same write is
    // sent again once confirmed (Round 1 G24). Every dated form goes through
    // here, so none of them has to know.
    mutationFn: async (args) => {
      try {
        return await mutationFn(args);
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== "DATE_NEEDS_CONFIRMATION") throw error;
        if (!(await askOldDate(error.message))) throw error;
        confirmOldDateOnNextWrite();
        return mutationFn(args);
      }
    },
    onSuccess: (result, args) => {
      if (invalidate) {
        for (const queryKey of invalidate) {
          void queryClient.invalidateQueries({ queryKey });
        }
      } else {
        void queryClient.invalidateQueries({
          predicate: (query) => refreshesShell || query.meta?.shell !== true,
        });
      }
      if (typeof success === "string") {
        toast({ title: success, tone: "success" });
      } else if (success) {
        toast({ tone: "success", ...success(result, args) });
      }
      onDone?.(result, args);
    },
    onError: (error, args) => {
      errorToast.current = toast({
        title: errorTitle,
        description: describeFailure(error),
        tone: "error",
      });
      // Someone else changed the record. Reopening the form must show their
      // values, not the cached ones that were just refused.
      if (error instanceof ApiError && error.code === "STALE_VERSION") void queryClient.invalidateQueries();
      onFail?.(error, args);
    },
  });

  // A double click sent the same write twice (Round 4 R4-10, R4-20, R4-31,
  // R4-32, R4-34–36): the buttons disable on isPending, but React Query only
  // flips it on a later tick, so the second click of a double click arrived
  // first. Two vendor bills, two payments and two journals were posted for
  // one gesture. A call identical to one still in flight now joins that one
  // instead of sending again; a different row or a different value is not a
  // duplicate and goes through as before.
  const { mutate: rawMutate, mutateAsync: rawMutateAsync } = mutation;
  const mutateAsync = useCallback(
    (args: TArgs): Promise<TResult> => {
      const key = writeKey(args);
      const pending = key === undefined ? undefined : inFlight.current.get(key);
      if (pending) return pending;
      const started = rawMutateAsync(args);
      if (key !== undefined) {
        inFlight.current.set(key, started);
        started.then(
          () => inFlight.current.delete(key),
          () => inFlight.current.delete(key),
        );
      }
      return started;
    },
    [rawMutateAsync],
  );
  const mutate: typeof rawMutate = useCallback(
    (args, options) => {
      const key = writeKey(args);
      if (key !== undefined) {
        if (inFlight.current.has(key)) return;
        // Held until the write settles, and settles with it, so a
        // mutateAsync joining it gets the same answer.
        let settle: (data: TResult | undefined, error: Error | null) => void = () => {};
        const slot = new Promise<TResult>((resolve, reject) => {
          settle = (data, error) => (error ? reject(error) : resolve(data as TResult));
        });
        slot.catch(() => undefined);
        inFlight.current.set(key, slot);
        rawMutate(args, {
          ...options,
          onSettled: (...settled) => {
            inFlight.current.delete(key);
            settle(settled[0], settled[1]);
            options?.onSettled?.(...settled);
          },
        });
        return;
      }
      rawMutate(args, options);
    },
    [rawMutate],
  );

  // Error toasts stay until dismissed. A screen that recovers from a refusal
  // itself calls this, so the success is not shown beside the failure.
  const dismissError = useCallback(() => {
    if (errorToast.current !== null) dismiss(errorToast.current);
    errorToast.current = null;
  }, [dismiss]);

  return { ...mutation, mutate, mutateAsync, dismissError };
}

/**
 * The identity of a write, for spotting a repeat while the first is in flight.
 * Files are told apart by name, size and modification time, which JSON alone
 * would flatten to "{}". Anything that can't be serialised is never treated
 * as a duplicate.
 */
function writeKey(args: unknown): string | undefined {
  try {
    return JSON.stringify(args ?? null, (_key, value: unknown) =>
      value instanceof File ? `file:${value.name}:${value.size}:${value.lastModified}`
        : value instanceof Blob ? `blob:${value.type}:${value.size}` : value,
    );
  } catch {
    return undefined;
  }
}

/**
 * Refusals every form can meet, said the way the person at the desk needs to
 * hear them -- the server's own message is written for a developer. Keyed by
 * the stable code, never the message (accounting parity P7).
 */
const FRIENDLY: Record<string, string> = {
  PERIOD_CLOSED:
    "Periode ini sudah ditutup. Gunakan tanggal di bulan yang masih terbuka, atau minta tim keuangan membukanya kembali di Tutup Buku.",
  PERIOD_IN_REVIEW:
    "Periode ini sedang ditinjau. Sampai selesai, hanya tim keuangan yang bisa mencatat transaksi di bulan ini.",
  USE_STOCK_COUNT: "Akun ini memegang stok produk. Koreksi lewat stok opname per produk di menu Persediaan.",
  VOID_APPROVAL_REQUIRED: "Pembatalan dokumen yang sudah dijurnal harus diajukan dan disetujui. Gunakan Ajukan pembatalan.",
  OWN_REQUEST: "Pengajuan Anda sendiri harus disetujui orang lain.",
  EVIDENCE_REQUIRED: "Lampirkan bukti (mis. mutasi rekening) sebelum pengajuan ini disetujui.",
  VOID_ALREADY_REQUESTED: "Dokumen ini sudah punya pengajuan pembatalan yang menunggu persetujuan.",
  REQUEST_DECIDED: "Pengajuan ini sudah diputuskan orang lain. Muat ulang halaman.",
  REFUND_EXCEEDS_AVAILABLE: "Jumlah melebihi sisa penerimaan yang belum dialokasikan atau dikembalikan.",
  PAYMENT_NOT_VERIFIED: "Hanya penerimaan yang sudah diverifikasi yang bisa dikembalikan.",
  PAYMENT_REFUNDED:
    "Penerimaan ini punya pengembalian dana yang diajukan atau disetujui. Selesaikan pengembalian itu dulu.",
  NO_BRANCH:
    "Perusahaan ini belum punya cabang utama. Pindah ke perusahaan operasional, atau buat cabang dan jadikan utama.",
  CONTAINER_ACCOUNT_MISSING:
    "Produk tabung kosong ini belum punya akun persediaan. Atur Persediaan Tabung Kosong (113.01) di halaman produk.",
  FILE_INFECTED: "Berkas ini terdeteksi mengandung malware dan tidak bisa dibuka. Hubungi admin sistem.",
  FILE_NOT_SCANNED: "Berkas ini belum selesai dipindai keamanannya. Coba lagi beberapa menit lagi.",
  CURRENT_PASSWORD_INCORRECT: "Kata sandi saat ini salah. Periksa lalu coba lagi.",
  AGREEMENT_INACTIVE: "SA ini belum aktif atau sudah berakhir. Hanya SA aktif yang kuotanya bisa direncanakan.",
  AGREEMENT_LAPSED: "Penawaran SA ini sudah lewat batas tebus, jadi kuotanya tidak bisa direncanakan.",
  CHANNEL_NOT_CONFIGURED:
    "Kanal ini belum diatur di server (email: SMTP; WhatsApp: penyedia). Hubungi admin sistem.",
  CHANNEL_SEND_FAILED:
    "Server email menolak atau tidak dapat dihubungi. Rinciannya ada di log server. Hubungi admin sistem.",
  // What a driver meets when the kernet's phone or the office got there first.
  DROP_ALREADY_CLOSED:
    "Surat jalan ini sudah ditutup, mungkin dari ponsel kernet atau oleh kantor. Muat ulang rute Anda.",
  DROP_ALREADY_DEPARTED: "Keberangkatan ke lokasi ini sudah tercatat. Muat ulang rute Anda.",
  DROP_ALREADY_ARRIVED: "Kedatangan di lokasi ini sudah tercatat. Muat ulang rute Anda.",
  DROP_OVER_LOAD: "Jumlah yang diterima dan dikembalikan lebih banyak dari yang dimuat. Periksa lagi angkanya.",
};

/**
 * What to put under the error title.
 *
 * A 422 from the service says "The request failed validation" and carries the
 * fields that failed in `details` — which `ApiError` already parses and nothing
 * was reading. So the console showed a sentence the operator could not act on:
 * a missing outlet code and a malformed phone number were the same message,
 * with nothing to say which field to look at.
 *
 * The field names are the wire's (`code`, `phone`), not the form's. Translating
 * them here would need a map per form that drifts the first time a field is
 * renamed; naming the field the server named is worse copy and better help.
 */
export function describeFailure(error: Error): string {
  if (error instanceof ApiError && FRIENDLY[error.code]) {
    return FRIENDLY[error.code];
  }
  if (!(error instanceof ApiError) || error.violations.length === 0) {
    return error.message;
  }
  const fields = error.violations
    // The message names the field in Indonesian; `field` is the wire key
    // ("owner_name"), shown only when there is nothing else.
    .map((v) => v.message || v.field)
    .join(" · ");
  return `${error.message}: ${fields}`;
}
