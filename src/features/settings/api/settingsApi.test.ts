import { beforeEach, describe, expect, it, vi } from "vitest";

const getOne = vi.fn();
const send = vi.fn();
vi.mock("@/lib/api", () => ({
  getOne: (...args: unknown[]) => getOne(...args),
  send: (...args: unknown[]) => send(...args),
}));
vi.mock("@/lib/scope", () => ({ getActingTenant: () => "tenant-1", scopeKey: () => ["tenant-1", "semua"] }));

const { clearSettingOverride, getSettings, getSettlementTarget, saveSettlementTarget, updateSettings } = await import("./settingsApi.http");

const own = { unit_term: "tabung", working_days: [1, 2, 3], sim3lon_settlement_target: null };

// Regression 2026-10-24 F3: the settlement target decided how dispatch
// settled an unfunded stop, and nothing showed it or let a tenant set it.
describe("SIM3LON settlement target", () => {
  beforeEach(() => {
    getOne.mockReset().mockResolvedValue({ own, effective: { ...own, sim3lon_settlement_target: null }, inherited_from: {} });
    send.mockReset().mockResolvedValue({});
  });

  it("reads 'bank' when nothing is set, as the server resolves it", async () => {
    expect(await getSettlementTarget()).toEqual({ own: null, effective: "bank" });
  });

  it("saves the choice and sends every other stored field back unchanged", async () => {
    await saveSettlementTarget("customer_deposit");
    expect(send).toHaveBeenCalledWith("put", "/tenants/tenant-1/settings", {
      ...own,
      sim3lon_settlement_target: "customer_deposit",
    });
  });
});

const profile = {
  legal_name: "PT. Bhakta Dharma Anindita", trade_name: "BDA", registration_number: "NIB-1",
  is_pkp: false, default_tax_percentage: 0, address: "Jl. Fatmawati", city: "Salatiga",
  province: "Jawa Tengah", postal_code: "50711", phone: "0298", email: "bda@example.id",
  timezone: "Asia/Jakarta", agent_number: "1079858", npwp: "03.975.079.5-505.000",
  signatory_name: "Balash", signatory_title: "Direktur", version: 4,
};

/** Serves the settings row and the tenant detail (with its profile). */
function serve(settingsOwn: Record<string, unknown>, settingsEffective = settingsOwn) {
  getOne.mockReset().mockImplementation((path: string) =>
    path === "/tenants/tenant-1"
      ? Promise.resolve({ profile })
      : Promise.resolve({ own: settingsOwn, effective: settingsEffective, inherited_from: {} }),
  );
  send.mockReset().mockResolvedValue({});
}

// Regression 2026-11-02: Profil agen showed "Pengaturan disimpan" and saved
// none of its fields; Target harian had no column at all.
describe("Profil agen and Target harian", () => {
  it("reads the legal identity off the tenant's profile", async () => {
    serve({ daily_target_qty: 1320 });
    const settings = await getSettings();
    expect(settings).toMatchObject({
      namaPerusahaan: "BDA", namaLegal: "PT. Bhakta Dharma Anindita", nomorAgen: "1079858",
      npwp: "03.975.079.5-505.000", penandatanganNama: "Balash", profilVersi: 4, targetHarian: 1320,
    });
  });

  it("saves the profile as a full replacement at the version the form was read at", async () => {
    serve({});
    await updateSettings({ nomorAgen: "2000001", npwp: " ", penandatanganJabatan: "Komisaris", profilVersi: 3 });
    const call = send.mock.calls.find(([, path]) => path === "/tenants/tenant-1/profile");
    expect(call?.[0]).toBe("put");
    expect(call?.[2]).toMatchObject({
      legal_name: "PT. Bhakta Dharma Anindita", trade_name: "BDA", agent_number: "2000001",
      npwp: null, // cleared, not sent as a blank string
      signatory_name: "Balash", signatory_title: "Komisaris",
      city: "Salatiga", province: "Jawa Tengah", postal_code: "50711", // not on the form, kept
      version: 3,
    });
  });

  it("does not touch the profile when only settings changed", async () => {
    serve({});
    await updateSettings({ targetHarian: 960 });
    expect(send.mock.calls.map(([, path]) => path)).toEqual(["/tenants/tenant-1/settings"]);
  });

  it("stores the daily target, and a blank one as null so the group's applies", async () => {
    serve({ unit_term: "tabung" });
    await updateSettings({ targetHarian: 960 });
    expect(send.mock.calls[0][2]).toMatchObject({ unit_term: "tabung", daily_target_qty: 960 });

    serve({ daily_target_qty: 960 });
    await updateSettings({ targetHarian: 0 });
    expect(send.mock.calls[0][2]).toMatchObject({ daily_target_qty: null });

    serve({ daily_target_qty: 960 });
    await clearSettingOverride("targetHarian");
    expect(send.mock.calls[0][2]).toMatchObject({ daily_target_qty: null });
  });
});

// The form used to show "1 hari" and "15 menit" for values nobody had set, so
// saving any other field stored them -- and a one-day planning limit is now
// enforced.
describe("operating settings", () => {
  it("reads what nobody set as unset, not as a default", async () => {
    serve({ working_days: [1, 2, 3], dispatch_start_time: "05:30:00" });
    expect((await getSettings()).operasi).toMatchObject({
      hariKerja: [1, 2, 3], jamBerangkat: "05:30",
      leadTimeHari: null, durasiSinggahMenit: null, kecepatanKmJam: null, maksRitPerSopir: null, batasPembayaran: null,
    });
  });

  // Saving one field used to store every other value the form displayed, so
  // the tenant stopped following its parent on all of them.
  it("writes only the fields that changed, cleared ones as null and times with seconds", async () => {
    serve({ working_days: [1, 2, 3], stop_duration_minutes: 15 });
    const { operasi } = await getSettings();
    await updateSettings({ operasi: { ...operasi, batasPembayaran: "15:00", maksRitPerSopir: 3, durasiSinggahMenit: null } });
    const body = send.mock.calls.find((call) => call[1] === "/tenants/tenant-1/settings")![2];
    expect(body).toMatchObject({
      stop_duration_minutes: null, dispatch_max_trips_per_driver: 3, payment_cutoff_time: "15:00:00",
    });
    expect(body).not.toHaveProperty("geofence_radius_m");
    expect(body).not.toHaveProperty("record_driver_location");
  });

  it("saves against the version the form opened with", async () => {
    serve({ working_days: [1, 2, 3] });
    const { operasi } = await getSettings();
    await updateSettings({ operasi: { ...operasi, maksRitPerSopir: 3 }, pengaturanVersi: 4 });
    const body = send.mock.calls.find((call) => call[1] === "/tenants/tenant-1/settings")![2];
    expect(body).toMatchObject({ version: 4 });
  });

  it("returns every operating column to the parent, the new ones included", async () => {
    serve({ working_days: [1], dispatch_start_time: "05:30:00", payment_cutoff_time: "15:00:00" });
    await clearSettingOverride("operasi");
    expect(send).toHaveBeenCalledWith("put", "/tenants/tenant-1/settings", expect.objectContaining({
      working_days: null, dispatch_start_time: null, payment_cutoff_time: null,
    }));
  });
});
