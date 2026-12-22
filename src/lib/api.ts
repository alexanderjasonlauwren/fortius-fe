import axios, { AxiosError, type AxiosRequestConfig } from "axios";

import { listQueryString, type ListParams } from "./listQuery";
import {
  clearSessionTokens,
  getAccessToken,
  getRefreshToken,
  setSessionTokens,
  type SessionTokens,
} from "./tokens";

export const apiClient = axios.create({
  // Includes the version segment, because every path in every adapter is
  // written relative to it ("/users", "/profile"). The default was
  // ":3000/api" — the wrong port and one segment short of the router's
  // /api/v1 group, so every request 404'd. It went unnoticed because nothing
  // had run against the API yet.
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:8007/api/v1",
  headers: {
    "Content-Type": "application/json",
    // The API writes field errors in the language asked for. Left out, the
    // browser's own language decides, and an English browser gets English.
    "Accept-Language": "id",
  },
  timeout: 10000,
});

/**
 * A file link the API handed out, made absolute for opening in a tab. In
 * production the link is the bucket's own absolute URL; in development it is
 * a path on the API's host. The API base is resolved against the page first:
 * production builds use the bare path `/api/v1`, and `new URL(link, "/api/v1")`
 * throws "Invalid base URL" before the link is even read.
 */
export function absoluteApiLink(
  link: string,
  pageOrigin: string = globalThis.location?.origin ?? "http://localhost",
): string {
  const apiBase = new URL(apiClient.defaults.baseURL ?? "/", pageOrigin);
  return new URL(link, apiBase).href;
}

// Request interceptor - Add auth token
apiClient.interceptors.request.use(
  (config) => {
    const token = getAccessToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  },
);

/* ------------------------------------------------------------------------- *
 * Silent refresh
 *
 * Access tokens last 15 minutes, so without this a user is thrown back to the
 * login screen four times an hour. On a 401 the client exchanges its refresh
 * token for a new session and replays the original request once.
 *
 * The single-flight guard below is not an optimisation — it is required for
 * correctness. The server rotates the refresh token on every use and treats a
 * second presentation of the same token as a replay, which revokes the whole
 * session family. A page that fires six requests on load and gets six 401s
 * would send six refreshes with the same token: the first succeeds, the other
 * five look exactly like a stolen token being reused, and the user is logged
 * out of every device. So the first 401 refreshes and the rest wait on it.
 * ------------------------------------------------------------------------- */

/** In-flight refresh, shared by every request that hits a 401 while it runs. */
let refreshInFlight: Promise<string> | null = null;

/** Requests that already retried once, so a persistent 401 cannot loop. */
const RETRIED = Symbol("retried");
/** Reads that already waited out one 429, so a sustained limit cannot loop. */
const RATE_RETRIED = Symbol("rateRetried");
type RetriableConfig = AxiosRequestConfig & { [RETRIED]?: boolean; [RATE_RETRIED]?: boolean };

/** The request that creates a session rather than using one. */
function isSignIn(config: AxiosRequestConfig): boolean {
  return (config.url ?? "").replace(/\?.*$/, "") === "/auth/login";
}

/** The longest a read waits on Retry-After before giving up on it. */
const MAX_RATE_WAIT_MS = 10_000;

/**
 * Whether a failed refresh means the session is over. Only the server
 * refusing the refresh token does: a rate limit, a 5xx or a dropped
 * connection says nothing about the session, and logging out on one sent a
 * user to the login page in the middle of their work (regression
 * 2026-10-24 F16: a 429 during a fast page sweep).
 */
function sessionRefused(error: unknown): boolean {
  if (!(error instanceof AxiosError)) return true; // no refresh token at all
  const status = error.response?.status;
  return status === 401 || status === 403;
}

/**
 * Called when the session cannot be recovered. Assigned by the auth store so
 * this module does not have to know how the app navigates.
 */
let onSessionExpired: () => void = () => {
  clearSessionTokens();
  window.location.href = "/login";
};

export function setSessionExpiredHandler(handler: () => void): void {
  onSessionExpired = handler;
}

async function refreshSession(): Promise<string> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) throw new Error("no refresh token");

  // A bare axios call, not apiClient: going through the instance would attach
  // the dead access token and re-enter this interceptor on failure.
  const response = await axios.post<Envelope<SessionTokens>>(
    `${apiClient.defaults.baseURL}/auth/refresh`,
    { refresh_token: refreshToken },
    { headers: { "Content-Type": "application/json" } },
  );

  const tokens = response.data.data;
  setSessionTokens(tokens);
  return tokens.token;
}

/**
 * Exchanges the refresh token at `path` for a new session and stores it.
 * Returns the new access token.
 *
 * For exchanges other than a plain refresh, such as POST /auth/switch-tenant.
 * It runs under the same single-flight slot as the silent refresh, for the
 * same reason: both spend the refresh token, and two exchanges presenting one
 * token look to the server like a stolen token being replayed. A refresh
 * already running is waited out first so this presents the token it produced;
 * requests that 401 meanwhile wait on this exchange instead of starting one.
 *
 * A bare axios call, like `refreshSession`: through apiClient, a 401 would
 * re-enter the interceptor, which would wait on this very exchange.
 */
export async function exchangeSession<T extends SessionTokens>(
  path: string,
  body: (refreshToken: string) => Record<string, unknown>,
): Promise<string> {
  if (refreshInFlight) await refreshInFlight.catch(() => undefined);

  const post = (accessToken: string | null) => {
    const refreshToken = getRefreshToken();
    if (!refreshToken) throw new Error("no refresh token");
    return axios.post<Envelope<T>>(`${apiClient.defaults.baseURL}${path}`, body(refreshToken), {
      headers: {
        "Content-Type": "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
    });
  };

  const run = (async () => {
    let response;
    try {
      response = await post(getAccessToken());
    } catch (error) {
      // The exchange route itself needs a live access token. An expired one
      // is renewed once here, inside the slot, and the exchange retried with
      // the rotated refresh token.
      if (!(error instanceof AxiosError) || error.response?.status !== 401) throw error;
      response = await post(await refreshSession());
    }
    const tokens = response.data.data;
    setSessionTokens(tokens);
    return tokens.token;
  })();

  refreshInFlight = run;
  try {
    return await run;
  } catch (error) {
    throw toApiError(error);
  } finally {
    if (refreshInFlight === run) refreshInFlight = null;
  }
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as RetriableConfig | undefined;

    // A rate-limited read waits out Retry-After once and tries again. A
    // write is never repeated behind the caller's back: it is refused, and
    // the person decides whether to send it again.
    if (
      error.response?.status === 429 &&
      original !== undefined &&
      (original.method ?? "get").toLowerCase() === "get" &&
      !original[RATE_RETRIED]
    ) {
      original[RATE_RETRIED] = true;
      const seconds = Number(error.response.headers?.["retry-after"]);
      const waitMs = Math.min(Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 1000, MAX_RATE_WAIT_MS);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      return apiClient.request(original);
    }

    // Signing in has no session to lose. Its 401 is "wrong email or
    // password", and treating it as an expired session reloaded /login
    // before the form could say so: the fields emptied and nothing appeared
    // (bug #3, Round 1 G19).
    if (original !== undefined && isSignIn(original)) {
      return Promise.reject(error);
    }

    const recoverable =
      error.response?.status === 401 &&
      original !== undefined &&
      !original[RETRIED] &&
      getRefreshToken() !== null;

    if (!recoverable) {
      if (error.response?.status === 401) onSessionExpired();
      return Promise.reject(error);
    }

    original[RETRIED] = true;

    try {
      // Whoever arrives first starts the refresh; everyone else awaits it.
      refreshInFlight = refreshInFlight ?? refreshSession();
      const token = await refreshInFlight;

      original.headers = { ...original.headers, Authorization: `Bearer ${token}` };
      return apiClient.request(original);
    } catch (refreshError) {
      // The refresh itself failed. Expired, revoked, or a replay the server
      // refused ends the session; anything else leaves it for the next try.
      if (sessionRefused(refreshError)) onSessionExpired();
      return Promise.reject(refreshError);
    } finally {
      // Cleared in finally, not on success: leaving a rejected promise cached
      // would make every later 401 fail against the same stale error.
      refreshInFlight = null;
    }
  },
);

/* ------------------------------------------------------------------------- *
 * Response envelope
 *
 * The backend wraps every response. The envelope is worth keeping — request_id
 * is what turns "it broke" into a log line — but no feature module should ever
 * see it. Unwrapping happens here, once, so components work with plain data.
 * ------------------------------------------------------------------------- */

export interface Pagination {
  page: number;
  page_size: number;
  /**
   * Absent when the server did not count.
   *
   * A missing total is not zero. High-volume lists skip COUNT(*) entirely
   * because it costs more than the page itself — so render "many" or just
   * next/previous, never "0 results".
   */
  total_items?: number;
  total_pages?: number;
  /** total_items is a floor, not exact: render as `1000+`. */
  total_is_floor?: boolean;
  has_next: boolean;
  has_prev: boolean;
  /** Pass back as `cursor` for the next page. Empty on the last page. */
  next_cursor?: string;
}

/** One field-level validation failure, as returned in error.details. */
export interface Violation {
  field: string;
  rule: string;
  message: string;
}

interface Envelope<T> {
  success: boolean;
  message: string;
  timestamp: string;
  request_id: string;
  data: T;
  pagination?: Pagination;
  /** A validation failure's details are its violations; other refusals
   *  may carry their own shape (a credit breach names its outlet). */
  error?: { code: string; details?: unknown };
}

export interface Page<T> {
  items: T[];
  pagination: Pagination;
}

/**
 * An error carrying what the server actually said.
 *
 * `code` is the stable string to branch on — never the message, which is
 * user-facing prose and will be translated. `STALE_VERSION` in particular means
 * the record moved under the user: reload and let them redo the edit, rather
 * than showing a generic failure.
 *
 * `requestId` should appear in any error surface a user can screenshot. It is
 * the only thing that finds the matching server log.
 *
 * `details` is the refusal's structured context as sent; `violations` is the
 * same when it is a validation failure's field list, and empty otherwise.
 */
export class ApiError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly requestId?: string;
  readonly violations: Violation[];
  readonly details: unknown;
  /** Seconds the server asked the caller to wait, on a 429. */
  readonly retryAfterSeconds?: number;

  constructor(init: {
    message: string;
    code: string;
    status?: number;
    requestId?: string;
    details?: unknown;
    retryAfterSeconds?: number;
  }) {
    super(init.message);
    this.name = "ApiError";
    this.code = init.code;
    this.status = init.status;
    this.requestId = init.requestId;
    this.details = init.details;
    this.retryAfterSeconds = init.retryAfterSeconds;
    this.violations = Array.isArray(init.details) ? (init.details as Violation[]) : [];
  }
}

function toApiError(error: unknown): ApiError {
  const axiosError = error as AxiosError<Envelope<unknown>>;
  const envelope = axiosError.response?.data;
  const retryAfter = Number(axiosError.response?.headers?.["retry-after"]);
  const retryAfterSeconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined;

  if (envelope && typeof envelope === "object" && "success" in envelope) {
    return new ApiError({
      message: envelope.message || "Permintaan gagal",
      code: envelope.error?.code ?? "UNKNOWN",
      status: axiosError.response?.status,
      requestId: envelope.request_id,
      details: envelope.error?.details,
      retryAfterSeconds,
    });
  }

  // No envelope: the request never reached the API (network, timeout, proxy).
  return new ApiError({
    message:
      axiosError.code === "ECONNABORTED"
        ? "Server terlalu lama menjawab. Coba lagi."
        : "Server tidak bisa dihubungi. Periksa koneksi internet, lalu coba lagi.",
    code: "NETWORK",
    status: axiosError.response?.status,
    retryAfterSeconds,
  });
}

/** GET one resource, unwrapped. */
export async function getOne<T>(path: string): Promise<T> {
  try {
    const response = await apiClient.get<Envelope<T>>(path);
    return response.data.data;
  } catch (error) {
    throw toApiError(error);
  }
}

/**
 * GET a collection using the shared list convention.
 *
 * Pagination is returned alongside the items rather than discarded: a list that
 * throws away total_items cannot render a pager, and every caller that needs
 * one ends up refetching to count.
 */
export async function getList<T>(path: string, params: ListParams = {}): Promise<Page<T>> {
  try {
    const response = await apiClient.get<Envelope<T[]>>(`${path}${listQueryString(params)}`);
    const { data, pagination } = response.data;
    return {
      items: data ?? [],
      pagination: pagination ?? {
        page: 1,
        page_size: data?.length ?? 0,
        has_next: false,
        has_prev: false,
      },
    };
  } catch (error) {
    throw toApiError(error);
  }
}

/**
 * One page of a server-paged list, already mapped to the console's view type.
 * Shaped for `DataTable`'s `server` prop: the table pages through the server
 * instead of slicing what it holds.
 */
export interface Paged<T> {
  items: T[];
  /** 1-based. */
  page: number;
  pageSize: number;
  hasNext: boolean;
  totalItems?: number;
  totalIsFloor?: boolean;
}

/** GET page `page` of a collection and map its rows. */
export async function getPage<Wire, View>(
  path: string,
  params: Omit<ListParams, "cursor">,
  map: (row: Wire) => View,
): Promise<Paged<View>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 50;
  const result = await getList<Wire>(path, { ...params, page, pageSize });
  return {
    items: result.items.map(map),
    page,
    pageSize,
    hasNext: result.pagination.has_next,
    totalItems: result.pagination.total_items,
    totalIsFloor: result.pagination.total_is_floor,
  };
}

/** Every page of a collection, and whether the walk stopped short. */
export interface AllPages<T> {
  items: T[];
  /**
   * True when `maxPages` ran out while the server still had more. A caller
   * that sums or filters these items must say so on screen: a silent partial
   * total is the defect this helper exists to prevent.
   */
  truncated: boolean;
}

/**
 * GET every page of a collection, up to `maxPages`.
 *
 * One page is `MaxPageSize` (100) at most, so a screen that read only the
 * first page and then summed or filtered it in the browser undercounted as
 * soon as a tenant had 101 rows. Use this where a screen genuinely needs the
 * whole set (a total, a lookup, a filter the server cannot express); use a
 * server-paged table everywhere else. The ceiling keeps a runaway list from
 * becoming a runaway request loop.
 */
export async function getAllPages<T>(
  path: string,
  params: Omit<ListParams, "page" | "cursor"> = {},
  { maxPages = 20 }: { maxPages?: number } = {},
): Promise<AllPages<T>> {
  const items: T[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const result = await getList<T>(path, { ...params, page, pageSize: params.pageSize ?? 100 });
    items.push(...result.items);
    if (!result.pagination.has_next) return { items, truncated: false };
  }
  return { items, truncated: true };
}

/**
 * POST a file as multipart form data, unwrapped.
 *
 * Separate from `send` because of the Content-Type: the client instance sets
 * `application/json` by default, and a multipart body sent under that header is
 * rejected by the server before it reaches a handler. Deleting the header lets
 * the browser write its own, boundary included — which is the only way to get a
 * boundary that matches the body.
 *
 * The timeout is raised over the default because this one carries bytes: 10
 * seconds is generous for a JSON round trip and short for an upload on a phone
 * tethered at a depot.
 */
export async function upload<T>(
  path: string,
  file: File,
  field = "file",
  timeout = 60_000,
  fields?: Record<string, string>,
): Promise<T> {
  const form = new FormData();
  form.append(field, file);
  for (const [name, value] of Object.entries(fields ?? {})) {
    form.append(name, value);
  }
  try {
    const response = await apiClient.request<Envelope<T>>({
      method: "post",
      url: path,
      data: form,
      timeout,
      headers: { "Content-Type": undefined },
    });
    return response.data.data;
  } catch (error) {
    throw toApiError(error);
  }
}

/** POST / PUT / DELETE, unwrapped. */
let oldDateConfirmed = false;

/** The next write carries confirm_old_date: the person confirmed an old date. */
export function confirmOldDateOnNextWrite(): void {
  oldDateConfirmed = true;
}

export async function send<T>(
  method: "post" | "put" | "patch" | "delete",
  path: string,
  body?: unknown,
  // Per-call timeout override. Omitted, the instance default (10s) applies.
  // A few endpoints legitimately run long -- e.g. a SIM3LON sync drives a
  // headless browser through a login and several page loads -- and must not be
  // aborted at the default that suits an ordinary write.
  //
  // idempotencyKey makes a retry of the same request happen once on the
  // server (middleware.Idempotency); contentType sends `body` as already
  // encoded bytes -- a replay must send exactly what the first attempt did,
  // or the server refuses the key as reused for a different request.
  options?: { timeout?: number; idempotencyKey?: string; contentType?: string },
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options?.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
  if (options?.contentType) headers["Content-Type"] = options.contentType;
  // A document dated more than 31 days back is resent once the person
  // confirmed it (useDeskMutation, Round 1 G24): the flag rides on the next
  // write only.
  if (oldDateConfirmed && body && typeof body === "object" && !(body instanceof FormData) && !options?.contentType) {
    body = { ...(body as Record<string, unknown>), confirm_old_date: true };
    oldDateConfirmed = false;
  }
  try {
    const response = await apiClient.request<Envelope<T>>({
      method,
      url: path,
      data: body,
      timeout: options?.timeout,
      headers,
    });
    return response.data.data;
  } catch (error) {
    throw toApiError(error);
  }
}
