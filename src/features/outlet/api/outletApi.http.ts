/**
 * Outlets, against the real API.
 *
 * This is also where the language boundary sits. The backend speaks English and
 * matches its own schema; the UI domain model is Indonesian (`kode`, `kecamatan`,
 * `penanggungJawab`). Mapping here rather than renaming either side keeps the
 * backend consistent with its published contract and leaves every component
 * untouched — the direction technical-gaps 2.4 chose.
 *
 * # The phone arrives decrypted, and must not be logged
 *
 * `core.outlets.phone_encrypted` is AES-256-GCM at rest and reaches this
 * adapter in clear. It is put on the domain object and nowhere else: no
 * console.log of a response, no error message quoting one, no analytics event.
 * The encryption is worth nothing if the plaintext is copied into a log the
 * same people can read.
 *
 * It is also why the list has no phone search. A random nonce means two
 * encryptions of the same number differ, which rules out LIKE and equality
 * alike — the server's SearchableColumns say so, and asking anyway is a 422
 * rather than an empty result that looks like "no such outlet".
 */
import { getAllPages, getList, getOne, send } from "@/lib/api";
import { shareInFlight } from "@/lib/inFlight";
import { exportCsv, timestampSuffix } from "@/lib/export";
import { outletLabel } from "@/lib/lexicon";
import type { BankNameEntity, OutletEntity, OutletStatus } from "@/types/domain";
import type { OutletApi, OutletFilters, OutletView } from "./contract";

/** Mirrors the backend's OutletResponse. */
interface OutletResponse {
  id: string;
  branch_id: string;
  code: string;
  name: string;
  owner_name: string;
  phone: string;
  npwp?: string;
  bank_name?: string;
  bank_account_number?: string;
  email?: string;
  address: string;
  district?: string;
  city: string;
  province: string;
  postal_code?: string;
  latitude?: number;
  longitude?: number;
  license_expires_at?: string;
  credit_limit: number;
  credit_balance: number;
  payment_terms_days: number;
  auto_block_on_overdue: boolean;
  current_month_target_qty: number;
  service_tier: string;
  status: string;
  version: number;
  created_at: string;
  updated_at: string;
}

/** 100 is every list definition's MaxPageSize; the server refuses more. */
const PAGE_SIZE = 100;

/**
 * The schema's three-letter status mapped onto the console's words.
 *
 * `sus` (suspended) exists since 2026-11-02: "Ditangguhkan" used to be saved as
 * `ina` and read back as Nonaktif. A suspended outlet stays listed and billable;
 * dispatch refuses a run with a stop for it (OUTLET_SUSPENDED).
 *
 * `del` never arrives — the base query filters soft-deleted rows — so it is
 * deliberately absent rather than given a word nobody can reach.
 */
const STATUS_TO_DOMAIN: Record<string, OutletStatus> = {
  atv: "Aktif",
  ina: "Nonaktif",
  sus: "Ditangguhkan",
};

const STATUS_TO_WIRE: Record<OutletStatus, string> = {
  Aktif: "atv",
  Nonaktif: "ina",
  Ditangguhkan: "sus",
};

function toStatus(wire: string): OutletStatus {
  return STATUS_TO_DOMAIN[wire] ?? "Nonaktif";
}

function toWireStatus(status?: OutletStatus): string | undefined {
  return status ? STATUS_TO_WIRE[status] : undefined;
}

/** Mirrors the backend's outlet.StatisticsResponse. */
interface StatisticsResponse {
  outlet_id: string;
  delivered_qty: number;
  quota_used_qty: number;
  open_invoices: number;
  last_delivered_at?: string;
}

type Figures = Map<string, StatisticsResponse> | null;

/**
 * Every outlet's figures, or null when they cannot be read: the list must not
 * fail because the numbers beside it did.
 */
async function fetchFigures(): Promise<Figures> {
  try {
    const rows = await getOne<StatisticsResponse[]>("/outlets/statistics");
    return new Map(rows.map((row) => [row.outlet_id, row]));
  } catch {
    return null;
  }
}

function toView(row: OutletResponse, figures: Figures = null): OutletView {
  // Absent from a map that was read means nothing delivered, nothing owed.
  const stats = figures?.get(row.id);
  return {
    id: row.id,
    // Not on the wire: row-level security decides what this session can see,
    // on the server, and a client-side tenant filter would be a second
    // opinion that can only be wrong. Empty rather than invented; nothing
    // reads it.
    tenantId: "",
    branchId: row.branch_id,
    kode: row.code,
    nama: row.name,
    alamat: row.address,
    kecamatan: row.district ?? "—",
    kota: row.city,
    provinsi: row.province || undefined,
    kodePos: row.postal_code,
    npwp: row.npwp,
    email: row.email,
    // ST_MakePoint takes longitude first and every mapping API says "lat, lng".
    // Both are read by name here rather than by position, which is the one
    // thing that stops an outlet in Central Java appearing off the coast of
    // Somalia. Absent coordinates are 0, which the map treats as unplaced.
    lat: row.latitude ?? 0,
    lng: row.longitude ?? 0,
    penanggungJawab: row.owner_name,
    telepon: row.phone,
    // Free text server-side (see CreateOutletRequest's own doc) -- an
    // unrecognised value still round-trips, it just will not match one of
    // the picker's five options, the same as a bank name typed into the
    // payment form's own free-standing state would.
    bank: row.bank_name as BankNameEntity | undefined,
    noRekening: row.bank_account_number,
    status: toStatus(row.status),
    // The monthly obligation, from core.outlet_targets via the LATERAL subquery
    // on the outlet read. Zero means nobody has planned this month for this
    // outlet, which is a real state and not an error.
    kuotaBulanan: row.current_month_target_qty,
    terdaftarPada: row.created_at,
    termin: row.payment_terms_days,
    batasKredit: row.credit_limit,
    blokirOtomatis: row.auto_block_on_overdue,

    terpakaiBulanIni: stats?.delivered_qty ?? 0,
    kuotaTerpakai: stats?.quota_used_qty ?? 0,
    sisaKuota: Math.max(0, row.current_month_target_qty - (stats?.quota_used_qty ?? 0)),
    tagihanTertunda: stats?.open_invoices ?? 0,
    nilaiTertunda: row.credit_balance,
    pengirimanTerakhir: stats?.last_delivered_at,
    statistikTersedia: figures !== null,
  } satisfies OutletView;
}

/**
 * The write payload.
 *
 * Only the fields the service accepts. `kuotaBulanan` is deliberately absent:
 * the monthly figure belongs to core.outlet_targets and is edited per product
 * per month on its own screen — writing it from here would be a second author
 * for a number that is a sum of others.
 */
function toWire(input: Partial<OutletEntity>, forUpdate: boolean) {
  const body: Record<string, unknown> = {};
  const put = (key: string, value: unknown) => {
    if (value !== undefined) body[key] = value;
  };

  put("code", input.kode);
  // A new outlet is filed under the branch the console is scoped to; with
  // none (consolidated) the service uses the tenant's default branch. Never
  // sent on update: moving an outlet between branches is not this form's job.
  if (!forUpdate && input.branchId) put("branch_id", input.branchId);
  put("name", input.nama);
  put("owner_name", input.penanggungJawab);
  put("phone", input.telepon);
  put("bank_name", input.bank);
  put("bank_account_number", input.noRekening);
  put("address", input.alamat);
  put("district", input.kecamatan);
  put("city", input.kota);
  // Billing details: a blank is left out on create and sent empty on update,
  // which is how a field is cleared.
  const billing = (key: string, value: string | undefined) => {
    if (value === undefined) return;
    const trimmed = value.trim();
    if (trimmed || forUpdate) put(key, trimmed);
  };
  billing("province", input.provinsi);
  billing("postal_code", input.kodePos);
  billing("npwp", input.npwp);
  billing("email", input.email);
  // 0,0 is this form's sentinel for "no pin yet" (see LocationPicker and
  // EMPTY.lat/lng), not a real point -- sending it would write a geography
  // point off the coast of Africa that the route optimizer would then treat
  // as this outlet's actual location. Both are omitted together, since the
  // service's own `required_with` rejects one without the other anyway.
  if (!(input.lat === 0 && input.lng === 0)) {
    put("latitude", input.lat);
    put("longitude", input.lng);
  }
  put("payment_terms_days", input.termin);
  put("credit_limit", input.batasKredit);
  put("auto_block_on_overdue", input.blokirOtomatis);
  // Status only on update. A create has none to send -- CreateOutletRequest
  // does not declare the field, and binding refuses an unrecognised one
  // outright, so sending it is a 422 rather than a value quietly ignored. That
  // is the right shape: an outlet is created active, and deactivating one is a
  // decision made later about a record that already exists.
  if (forUpdate) put("status", toWireStatus(input.status));
  return body;
}

// Several widgets ask for the same outlet list at once (Beranda's tiles, its
// rail, the aging behind them); identical requests in flight share one answer.
function fetchAll(filters?: OutletFilters): Promise<OutletResponse[]> {
  return shareInFlight(`outlets:${JSON.stringify(filters ?? {})}`, () => fetchOutlets(filters));
}

async function fetchOutlets(filters?: OutletFilters): Promise<OutletResponse[]> {
  const wireStatus =
    filters?.status && filters.status !== "Semua" ? toWireStatus(filters.status) : undefined;

  const page = await getAllPages<OutletResponse>("/outlets", {
    pageSize: PAGE_SIZE,
    sort: [{ field: "name" }],
    search: filters?.search,
    filters: [
      ...(wireStatus ? [{ field: "status", operator: "eq" as const, value: wireStatus }] : []),
      ...(filters?.kecamatan && filters.kecamatan !== "Semua"
        ? [{ field: "district", operator: "eq" as const, value: filters.kecamatan }]
        : []),
    ],
  });
  return page.items;
}

async function getOutletList(filters?: OutletFilters): Promise<OutletView[]> {
  // Search, status and district are all sent to the server rather than filtered
  // here: a page is 100 rows, so filtering after the fact would search one page
  // of a longer list and quietly report that the rest do not match.
  const [rows, figures] = await Promise.all([fetchAll(filters), fetchFigures()]);
  return rows.map((row) => toView(row, figures));
}

async function getOutletDetail(id: string): Promise<OutletView> {
  const [row, figures] = await Promise.all([
    getOne<OutletResponse>(`/outlets/${id}`),
    fetchFigures(),
  ]);
  return toView(row, figures);
}

async function createOrUpdateOutlet(
  input: Partial<OutletEntity> & { id?: string },
): Promise<OutletView> {
  if (!input.id) {
    return toView(await send<OutletResponse>("post", "/outlets", toWire(input, false)));
  }

  // The version the caller last read, fetched immediately before the write.
  //
  // Read-then-write rather than remembered, because the form holds a domain
  // object that has no version field: adding one would put an
  // optimistic-locking counter into the shape every screen passes around. The
  // window this leaves is the round trip, and the server still refuses a write
  // that loses it — the client just cannot narrate the conflict as well.
  const current = await getOne<OutletResponse>(`/outlets/${input.id}`);
  const updated = await send<OutletResponse>("put", `/outlets/${input.id}`, {
    ...toWire(input, true),
    version: current.version,
  });
  return toView(updated);
}

async function removeOutlet(id: string): Promise<void> {
  await send("delete", `/outlets/${id}`);
}

async function getKecamatanOptions(): Promise<string[]> {
  const rows = await fetchAll();
  return [...new Set(rows.map((r) => r.district).filter((d): d is string => !!d))].sort();
}

/** Mirrors the fields of delivery's own DeliveryResponse this adapter needs. */
interface HistoryDeliveryResponse {
  id: string;
  delivery_number: string;
  driver_name?: string;
  dispatched_qty: number;
  delivered_qty: number;
  delivery_status: string;
  created_at: string;
}

/**
 * Five delivery states onto the screen's four. Mirrors `dashboardApi.http.ts`'s own `toDeliveryStatus` — `delivered`/
 * `partial` read as done, `on_route` as under way, `failed` as stuck, and
 * `pending`/`cancelled` fall back to queued.
 */
function toDeliveryStatus(status: string): "Antrean" | "Proses" | "Selesai" | "Tertunda" {
  switch (status) {
    case "delivered":
    case "partial":
      return "Selesai";
    case "on_route":
      return "Proses";
    case "failed":
      return "Tertunda";
    default:
      return "Antrean";
  }
}

/**
 * An outlet's recent surat jalan, against `GET /deliveries` (added for
 * `reportApi.http.ts`), filtered by `outlet_id` and sorted newest first.
 *
 * `jam` stays `""` rather than an invented value: no column anywhere in the
 * schema carries a stop's planned clock time (`sopirApi.http.ts`'s own
 * `jamRencana` reads the same way) -- `tanggal` alone still sorts and reads
 * correctly.
 */
export async function getOutletHistory(id: string, limit = 10) {
  const page = await getList<HistoryDeliveryResponse>("/deliveries", {
    pageSize: limit,
    sort: [{ field: "created_at", direction: "desc" }],
    filters: [{ field: "outlet_id", operator: "eq" as const, value: id }],
  });
  return page.items.map((d) => ({
    id: d.id,
    kode: d.delivery_number,
    tanggal: d.created_at,
    jam: "",
    driver: d.driver_name ?? "—",
    target: d.dispatched_qty,
    realisasi: d.delivered_qty,
    status: toDeliveryStatus(d.delivery_status),
  }));
}

async function exportOutlet(): Promise<number> {
  const rows = await getOutletList();
  // Left out rather than written as zeros when they could not be read: a
  // spreadsheet outlives the screen that explains it.
  const figures = rows.every((p) => p.statistikTersedia);
  exportCsv(
    `${outletLabel()}-${timestampSuffix()}`,
    [
      "Kode",
      "Nama",
      "Penanggung Jawab",
      "Telepon",
      "Alamat",
      "Kecamatan",
      "Kota",
      "Status",
      "Kuota Bulanan",
      "Termin (hari)",
      "Batas Kredit",
      "Saldo Kredit",
      ...(figures ? ["Terkirim Bulan Ini", "Faktur Belum Lunas"] : []),
    ],
    rows.map((p) => [
      p.kode,
      p.nama,
      p.penanggungJawab,
      p.telepon,
      p.alamat,
      p.kecamatan,
      p.kota,
      p.status,
      p.kuotaBulanan,
      p.termin,
      p.batasKredit,
      p.nilaiTertunda,
      ...(figures ? [p.terpakaiBulanIni, p.tagihanTertunda] : []),
    ]),
  );
  return rows.length;
}

export const outletApiHttp: OutletApi = {
  getOutletList,
  getOutletDetail,
  createOrUpdateOutlet,
  removeOutlet,
  getKecamatanOptions,
  exportOutlet,
};
