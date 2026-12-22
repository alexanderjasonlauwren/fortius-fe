/**
 * Settings, against the real API.
 *
 * The language boundary lives here: the backend speaks English and matches its
 * own schema, the UI domain model is Indonesian.
 *
 * The three-part read maps straight across, because the backend returns exactly
 * the same shape and for the same reason — `own` carries nulls intact so a form
 * can tell "this tenant chose 07:00" from "this tenant inherited 07:00".
 */
import { getOne, send } from "@/lib/api";
import { shareInFlight } from "@/lib/inFlight";
import type {
  ResolvedSettingsEntity,
  SettingsEntity,
  TenantEntity,
} from "@/types/domain";
import type { InheritableFieldKey } from "./fields";
import type { SettlementTarget } from "./contract";
import { getActingTenant } from "@/lib/scope";
import { DEFAULT_SETTINGS } from "./defaults";

/** Mirrors the backend's SettingsPayload. Null means "inherit". */
interface SettingsPayload {
  unit_term: string | null;
  outlet_term: string | null;
  supplier_term: string | null;
  working_days: number[] | null;
  /** Stored but unused: operating hours drive nothing (decided 22 Dec 2026).
   *  Kept here so saving the other settings sends them back unchanged. */
  operating_hours_start: string | null;
  operating_hours_end: string | null;
  stop_duration_minutes: number | null;
  planning_lead_time_days: number | null;
  geofence_radius_m: number | null;
  record_driver_location: boolean | null;
  dispatch_start_time: string | null;
  dispatch_avg_speed_kmh: number | null;
  dispatch_max_trips_per_driver: number | null;
  payment_cutoff_time: string | null;
  sim3lon_settlement_target?: SettlementTarget | null;
  daily_target_qty?: number | null;
  separate_approver_required?: boolean | null;
}

/** Mirrors the backend's tenant.ProfileResponse: the legal identity. */
interface ProfileResponse {
  legal_name: string;
  trade_name?: string;
  registration_number?: string;
  is_pkp: boolean;
  default_tax_percentage: number;
  address?: string;
  city?: string;
  province?: string;
  postal_code?: string;
  phone?: string;
  email?: string;
  timezone: string;
  latitude?: number;
  longitude?: number;
  agent_number?: string;
  npwp?: string;
  signatory_name?: string;
  signatory_title?: string;
  version: number;
}

/** The profile half of SettingsEntity: never inherited, its own table. */
const PROFILE_KEYS = [
  "namaPerusahaan", "nomorAgen", "alamat", "telepon", "email", "namaLegal",
  "nomorRegistrasi", "npwp", "pkp", "tarifPajakDefault", "kantorLat", "kantorLng",
  "zonaWaktu", "penandatanganNama", "penandatanganJabatan",
] as const satisfies readonly (keyof SettingsEntity)[];

function profileToDomain(p: ProfileResponse): Partial<SettingsEntity> {
  return {
    namaPerusahaan: p.trade_name || p.legal_name,
    nomorAgen: p.agent_number ?? "",
    alamat: p.address ?? "",
    telepon: p.phone ?? "",
    email: p.email ?? "",
    namaLegal: p.legal_name,
    nomorRegistrasi: p.registration_number ?? "",
    npwp: p.npwp ?? "",
    pkp: p.is_pkp,
    tarifPajakDefault: p.default_tax_percentage,
    kantorLat: p.latitude,
    kantorLng: p.longitude,
    zonaWaktu: p.timezone,
    penandatanganNama: p.signatory_name ?? "",
    penandatanganJabatan: p.signatory_title ?? "",
    profilVersi: p.version,
  };
}

const blank = (value: string | undefined) => (value?.trim() ? value.trim() : null);

/**
 * The full replacement PUT /tenants/:id/profile wants: the stored profile with
 * the patch laid over it, so a field the form does not show (city, province,
 * postal code) keeps its value. The version is the one the form was read at.
 */
function profileToWire(current: ProfileResponse, patch: Partial<SettingsEntity>) {
  const pick = <K extends keyof SettingsEntity>(key: K, fallback: SettingsEntity[K]) =>
    (patch[key] !== undefined ? patch[key] : fallback) as SettingsEntity[K];
  const legalName = pick("namaLegal", current.legal_name);
  const tradeName = pick("namaPerusahaan", current.trade_name ?? "");
  const pkp = pick("pkp", current.is_pkp);
  return {
    legal_name: legalName,
    // A trading name equal to the legal one is not a second name.
    trade_name: tradeName && tradeName !== legalName ? tradeName : null,
    registration_number: blank(pick("nomorRegistrasi", current.registration_number ?? "")),
    is_pkp: pkp,
    default_tax_percentage: pkp ? pick("tarifPajakDefault", current.default_tax_percentage) : 0,
    address: blank(pick("alamat", current.address ?? "")),
    city: current.city ?? null,
    province: current.province ?? null,
    postal_code: current.postal_code ?? null,
    phone: blank(pick("telepon", current.phone ?? "")),
    email: blank(pick("email", current.email ?? "")),
    timezone: pick("zonaWaktu", current.timezone),
    latitude: pick("kantorLat", current.latitude) ?? null,
    longitude: pick("kantorLng", current.longitude) ?? null,
    agent_number: blank(pick("nomorAgen", current.agent_number ?? "")),
    npwp: blank(pick("npwp", current.npwp ?? "")),
    signatory_name: blank(pick("penandatanganNama", current.signatory_name ?? "")),
    signatory_title: blank(pick("penandatanganJabatan", current.signatory_title ?? "")),
    version: patch.profilVersi ?? current.version,
  };
}


/** The columns behind `operasi`: shown, saved and inherited as one set. */
const OPS_COLUMNS = [
  "working_days", "stop_duration_minutes", "planning_lead_time_days", "geofence_radius_m",
  "record_driver_location", "dispatch_start_time", "dispatch_avg_speed_kmh",
  "dispatch_max_trips_per_driver", "payment_cutoff_time",
] as const satisfies readonly (keyof SettingsPayload)[];

interface SettingsResponse {
  own: SettingsPayload;
  effective: SettingsPayload;
  /** The own row's; zero before the first save. */
  version: number;
  inherited_from: Record<string, { id: string; code: string; name: string }>;
}

/** "07:00:00" on the wire, "07:00" in an <input type="time">. */
const toTime = (value: string | null | undefined) => value?.slice(0, 5);

/**
 * Only the fields the backend's tenant_settings actually holds.
 *
 * The console's SettingsEntity is wider — it also carries the agency profile,
 * numbering and notification rules, which live in other tables. Those are left
 * untouched here rather than invented, so a field this endpoint does not own
 * never appears to have been answered by it.
 */
function toDomain(p: SettingsPayload): Partial<SettingsEntity> {
  const out: Partial<SettingsEntity> = {};
  if (p.unit_term || p.outlet_term || p.supplier_term) {
    out.istilah = {
      satuan: p.unit_term ?? "",
      outlet: p.outlet_term ?? "",
      pemasok: p.supplier_term ?? "",
    };
  }
  if (p.daily_target_qty) out.targetHarian = p.daily_target_qty;
  if (p.separate_approver_required != null) out.persetujuanTerpisah = p.separate_approver_required;

  // Present only when at least one column is set, so a tenant that has set
  // none of them reports `operasi` as absent — which is what lets the settings
  // page show it as inherited rather than as chosen.
  const hasOps = OPS_COLUMNS.some((column) => p[column] != null);
  if (hasOps) {
    out.operasi = {
      hariKerja: p.working_days ?? DEFAULT_SETTINGS.operasi.hariKerja,
      durasiSinggahMenit: p.stop_duration_minutes ?? null,
      leadTimeHari: p.planning_lead_time_days ?? null,
      jamBerangkat: toTime(p.dispatch_start_time) ?? null,
      kecepatanKmJam: p.dispatch_avg_speed_kmh ?? null,
      maksRitPerSopir: p.dispatch_max_trips_per_driver ?? null,
      batasPembayaran: toTime(p.payment_cutoff_time) ?? null,
      radiusGeofenceMeter: p.geofence_radius_m ?? DEFAULT_SETTINGS.operasi.radiusGeofenceMeter,
      rekamLokasi: p.record_driver_location ?? DEFAULT_SETTINGS.operasi.rekamLokasi,
    };
  }
  return out;
}

/** "07:00" back to the "07:00:00" the service validates; blank clears it. */
const toWireTime = (value: string | null) => (value ? `${value}:00` : null);

/** OperationsEntity back onto the columns it came from. */
function opsToWire(ops: SettingsEntity["operasi"]): Partial<SettingsPayload> {
  return {
    working_days: ops.hariKerja,
    stop_duration_minutes: ops.durasiSinggahMenit,
    planning_lead_time_days: ops.leadTimeHari,
    geofence_radius_m: ops.radiusGeofenceMeter,
    record_driver_location: ops.rekamLokasi,
    dispatch_start_time: toWireTime(ops.jamBerangkat),
    dispatch_avg_speed_kmh: ops.kecepatanKmJam,
    dispatch_max_trips_per_driver: ops.maksRitPerSopir,
    payment_cutoff_time: toWireTime(ops.batasPembayaran),
  };
}

/**
 * Only the operating columns the form changed. The form shows a value for every
 * one, defaults and inherited ones included, and sending them all stored them
 * as this tenant's own the first time anyone saved a single field.
 */
function changedOps(ops: SettingsEntity["operasi"], shown: SettingsPayload): Partial<SettingsPayload> {
  const next = opsToWire(ops);
  const before = opsToWire(toDomain(shown).operasi ?? DEFAULT_SETTINGS.operasi);
  return Object.fromEntries(
    Object.entries(next).filter(([key, value]) =>
      JSON.stringify(value) !== JSON.stringify(before[key as keyof SettingsPayload])),
  );
}

function tenantBase(): string {
  const id = getActingTenant();
  if (!id) throw new Error("Belum ada perusahaan yang aktif.");
  return `/tenants/${id}`;
}

function tenantPath(): string {
  return `${tenantBase()}/settings`;
}

/** The acting tenant's legal identity; null for a tenant that has none (a group). */
async function getProfile(): Promise<ProfileResponse | null> {
  const detail = await getOne<{ profile?: ProfileResponse }>(tenantBase());
  return detail.profile ?? null;
}

export async function getSettingsDetail(): Promise<ResolvedSettingsEntity> {
  const row = await getOne<SettingsResponse>(tenantPath());

  const inheritedFrom: ResolvedSettingsEntity["inheritedFrom"] = {};
  // The backend keys provenance by COLUMN; the console keys it by domain field,
  // and one domain field (istilah) covers three columns. A lexicon inherited in
  // part is inherited: the tenant did not choose the whole vocabulary.
  const lexiconSource =
    row.inherited_from.unit_term ??
    row.inherited_from.outlet_term ??
    row.inherited_from.supplier_term;
  if (lexiconSource) inheritedFrom.istilah = toTenant(lexiconSource);
  if (row.inherited_from.daily_target_qty)
    inheritedFrom.targetHarian = toTenant(row.inherited_from.daily_target_qty);
  if (row.inherited_from.separate_approver_required)
    inheritedFrom.persetujuanTerpisah = toTenant(row.inherited_from.separate_approver_required);
  // Same collapse as the lexicon: one domain field over several columns, and
  // partly inherited IS inherited — the tenant did not choose the whole set.
  const opsSource = OPS_COLUMNS.map((column) => row.inherited_from[column]).find(Boolean);
  if (opsSource) inheritedFrom.operasi = toTenant(opsSource);

  const effective = await getSettings();
  return { own: toDomain(row.own), effective, inheritedFrom };
}

function toTenant(src: { id: string; code: string; name: string }): TenantEntity {
  return {
    id: src.id,
    kode: src.code,
    nama: src.name,
    // Provenance names a tenant; it does not describe one. The rest is filled
    // from the tenants endpoint when a caller needs it.
    indukId: null,
    level: 0,
    jenisUsaha: "",
    jenis: "operasional",
    aktif: true,
  };
}

export function getSettings(): Promise<SettingsEntity> {
  // The layout (for the tenant's vocabulary) and Beranda's tiles (for the
  // daily target) read the settings at the same moment.
  return shareInFlight("settings", readSettings);
}

async function readSettings(): Promise<SettingsEntity> {
  const [row, profile] = await Promise.all([getOne<SettingsResponse>(tenantPath()), getProfile()]);
  // Merged over neutral defaults: settings and the profile each own a subset
  // of SettingsEntity, and the fields neither owns must keep a renderable
  // value rather than becoming undefined.
  return {
    ...DEFAULT_SETTINGS,
    ...toDomain(row.effective),
    pengaturanVersi: row.version,
    ...(profile ? profileToDomain(profile) : {}),
  };
}

export async function updateSettings(
  patch: Partial<SettingsEntity>,
): Promise<SettingsEntity> {
  // The profile is its own table and its own write. Until 2026-11-02 nothing
  // sent it, and Profil agen's fields were lost on every save.
  if (PROFILE_KEYS.some((key) => patch[key] !== undefined)) {
    const profile = await getProfile();
    if (!profile) throw new Error("Perusahaan ini belum punya profil legal untuk disimpan.");
    await send("put", `${tenantBase()}/profile`, profileToWire(profile, patch));
  }

  // PUT is a replacement: every inheritable field travels, and null means
  // inherit. Sending only changed fields would leave the others null and clear
  // overrides the caller never touched.
  const current = await getOne<SettingsResponse>(tenantPath());
  await send<SettingsResponse>("put", tenantPath(), {
    ...current.own,
    ...(patch.istilah && {
      unit_term: patch.istilah.satuan,
      outlet_term: patch.istilah.outlet,
      supplier_term: patch.istilah.pemasok,
    }),
    ...(patch.operasi && changedOps(patch.operasi, current.effective)),
    // Blank or zero is "no target of my own": inherit, or none at all.
    ...(patch.targetHarian !== undefined && { daily_target_qty: patch.targetHarian > 0 ? patch.targetHarian : null }),
    ...(patch.persetujuanTerpisah !== undefined && { separate_approver_required: patch.persetujuanTerpisah }),
    // The version the form opened with: two people saving the same page must
    // not undo each other. A caller without one read `current` just above.
    version: patch.pengaturanVersi ?? current.version,
  });
  return getSettings();
}

export async function clearSettingOverride(field: InheritableFieldKey): Promise<void> {
  const current = await getOne<SettingsResponse>(tenantPath());
  const cleared: Partial<SettingsPayload> =
    field === "istilah"
      ? { unit_term: null, outlet_term: null, supplier_term: null }
      : field === "targetHarian"
        ? { daily_target_qty: null }
        : field === "persetujuanTerpisah"
          ? { separate_approver_required: null }
          : field === "operasi"
            ? Object.fromEntries(OPS_COLUMNS.map((column) => [column, null]))
            : {};
  await send<SettingsResponse>("put", tenantPath(), { ...current.own, ...cleared, version: current.version });
}

/** The tenant's own choice (null: inherited) and what applies. */
export async function getSettlementTarget(): Promise<{ own: SettlementTarget | null; effective: SettlementTarget }> {
  const row = await getOne<SettingsResponse>(tenantPath());
  return {
    own: row.own.sim3lon_settlement_target ?? null,
    effective: row.effective.sim3lon_settlement_target ?? "bank",
  };
}

export async function saveSettlementTarget(target: SettlementTarget): Promise<void> {
  // A replacement like updateSettings: every other field travels as stored.
  const current = await getOne<SettingsResponse>(tenantPath());
  await send<SettingsResponse>("put", tenantPath(), { ...current.own, sim3lon_settlement_target: target, version: current.version });
}
