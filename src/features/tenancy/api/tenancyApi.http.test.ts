import { describe, expect, it, vi, beforeEach } from "vitest";

const send = vi.fn();
vi.mock("@/lib/api", () => ({
  getOne: vi.fn(),
  getAllPages: vi.fn(),
  send: (...args: unknown[]) => send(...args),
}));

const { saveBranch, updateTenant } = await import("./tenancyApi.http");

beforeEach(() => send.mockReset());

describe("updateTenant", () => {
  it("sends the name and description at the version read; an empty description is cleared", async () => {
    send.mockResolvedValue({});
    await updateTenant("t-1", { nama: "  PT Agen Baru ", deskripsi: "   ", versi: 4 });
    expect(send).toHaveBeenLastCalledWith("put", "/tenants/t-1", {
      name: "PT Agen Baru",
      description: null,
      version: 4,
    });
  });
});

describe("saveBranch", () => {
  const branch = {
    kode: " SLT-02 ", nama: "Cabang Baru", alamat: "", kota: "Salatiga", provinsi: "", penanggungJawab: "",
    telepon: "", lat: 0, lng: 0, utama: false, aktif: true,
  };

  it("creates without the blanks, and without a pin nobody placed", async () => {
    await saveBranch(branch);
    const [method, path, body] = send.mock.calls[0];
    expect([method, path]).toEqual(["post", "/branches"]);
    expect(JSON.parse(JSON.stringify(body))).toEqual({
      code: "SLT-02", name: "Cabang Baru", city: "Salatiga", is_default: false,
    });
  });

  it("edits at the version read, clears blanks, and never gives up the default flag", async () => {
    await saveBranch({ ...branch, id: "b-1", versi: 7, aktif: false, lat: -7.3, lng: 110.5 });
    const [method, path, body] = send.mock.calls[0];
    expect([method, path]).toEqual(["put", "/branches/b-1"]);
    expect(JSON.parse(JSON.stringify(body))).toEqual({
      code: "SLT-02", name: "Cabang Baru", address: "", city: "Salatiga", province: "", manager_name: "",
      latitude: -7.3, longitude: 110.5, version: 7, status: "ina",
    });
  });
});
