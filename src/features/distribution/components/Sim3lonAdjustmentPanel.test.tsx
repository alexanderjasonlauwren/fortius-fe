// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ canApprove: true }));
vi.mock("@/features/auth/store/authStore", () => ({
  useAuthStore: (selector: (s: { hasPermission: (p: string) => boolean }) => unknown) =>
    selector({ hasPermission: (p) => p === "distribution.approve.distribution_orders" && auth.canApprove }),
}));

import { Sim3lonAdjustmentPanel } from "./Sim3lonAdjustmentPanel";
import type { Sim3lonAdjustment } from "../api/sim3lonAdjustment.contract";
import type { DistributionPlan } from "../types";

afterEach(() => {
  cleanup();
  auth.canApprove = true;
});

const plan = {
  id: "plan-1", kode: "RD-SLT-20261123-0001", tanggal: "2026-11-23", status: "Terkonfirmasi",
  sourceManaged: true, topups: [],
} as unknown as DistributionPlan;

// Round 3 R3-2: 360 in SIM3LON, 210 planned, one pangkalan already sent.
const grown: Sim3lonAdjustment = {
  planId: "plan-1", planKode: "RD-SLT-20261123-0001", tanggal: "2026-11-23", state: "adjustable",
  sim3lon: 360, committed: 210, add: 150, reduce: 0, over: 0, fingerprint: "f".repeat(64),
  activeTrips: [],
  rows: [
    { outletId: "a", outletCode: "4507001", outletName: "SRI KANAH", sim3lon: 120, committed: 60, sent: 60, add: 60, reduce: 0, over: 0 },
    { outletId: "b", outletCode: "4507002", outletName: "ELIYA", sim3lon: 90, committed: 0, sent: 0, add: 90, reduce: 0, over: 0 },
  ],
};

const late = {
  drivers: [{ id: "drv", label: "Budi" }],
  vehicles: [{ id: "trk", label: "H 1234 AB" }],
  kernets: [{ id: "krn", label: "Sari" }],
  crew: { driverId: "drv", vehicleId: "trk", kernetId: "" },
  isSaving: false,
  onRecord: vi.fn(),
};

function show(adjustment: Sim3lonAdjustment, onApply = vi.fn(), onOpenPlan = vi.fn(), shownPlan = plan) {
  render(
    <Sim3lonAdjustmentPanel plan={shownPlan} adjustment={adjustment} isLoading={false} isApplying={false}
      onApply={onApply} onOpenPlan={onOpenPlan} late={late} />,
  );
  return { onApply, onOpenPlan };
}

describe("Tambah dari SIM3LON", () => {
  it("says what changed, walks through the steps, and applies exactly what was reviewed", () => {
    const { onApply } = show(grown);
    const banner = screen.getByRole("region", { name: "SIM3LON berubah" });
    expect(banner.textContent).toContain("360");
    expect(banner.textContent).toContain("210");
    expect(banner.textContent).toMatch(/Tambah 150 tabung untuk 2 pangkalan/);
    expect(banner.textContent).toMatch(/Dispatcher menetapkan sopir dan truk/);

    fireEvent.click(screen.getByRole("button", { name: "Tambah dari SIM3LON" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("SRI KANAH")).toBeTruthy();
    expect(within(dialog).getByText("+60")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Tambah dari SIM3LON" }));
    expect(onApply).toHaveBeenCalledWith(grown);
  });

  it("is the manager's button: others are told to ask", () => {
    auth.canApprove = false;
    show(grown);
    expect(screen.queryByRole("button", { name: "Tambah dari SIM3LON" })).toBeNull();
    expect(screen.getByText(/Minta manajer menekan Tambah dari SIM3LON/)).toBeTruthy();
  });

  it("offers nothing to press when only what already left exceeds SIM3LON", () => {
    show({ ...grown, state: "over_only", add: 0, over: 30, sim3lon: 180,
      rows: [{ ...grown.rows[0], sim3lon: 30, sent: 60, add: 0, over: 30 }] });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/sudah terkirim melebihi SIM3LON/)).toBeTruthy();
  });

  it("does not call an excess that never left the depot sent", () => {
    show({ ...grown, state: "over_only", add: 0, over: 20, sim3lon: 60,
      rows: [{ ...grown.rows[0], sim3lon: 60, sent: 0, add: 0, over: 20 }] });
    expect(screen.queryByText(/sudah terkirim melebihi/)).toBeNull();
    expect(screen.getByText(/Lepas dananya di Alokasi Dana/)).toBeTruthy();
  });

  it("names a decrease Sesuaikan", () => {
    show({ ...grown, add: 0, reduce: 40, rows: [{ ...grown.rows[0], add: 0, reduce: 40 }] });
    expect(screen.getByRole("button", { name: "Sesuaikan dengan SIM3LON" })).toBeTruthy();
  });

  it("links an extra plan and its SIM3LON plan both ways", () => {
    const { onOpenPlan } = show({ ...grown, state: "in_sync", add: 0, rows: [] }, vi.fn(), vi.fn(), {
      ...plan, id: "topup-1", kode: "RD-SLT-20261123-0002", sourceManaged: true,
      topupOf: { id: "plan-1", kode: "RD-SLT-20261123-0001" },
    } as DistributionPlan);
    fireEvent.click(screen.getByRole("button", { name: "RD-SLT-20261123-0001" }));
    expect(onOpenPlan).toHaveBeenCalledWith("plan-1");
  });

  it("stays out of the way when the day matches SIM3LON and there is no extra plan", () => {
    const { container } = render(
      <Sim3lonAdjustmentPanel plan={plan} adjustment={{ ...grown, state: "in_sync", add: 0, rows: [] }}
        isLoading={false} isApplying={false} onApply={vi.fn()} onOpenPlan={vi.fn()} late={late} />,
    );
    expect(container.textContent).toBe("");
  });

  it("defaults to appending directly onto an active rit when capacity fits without reload", () => {
    const withTrip: Sim3lonAdjustment = {
      ...grown,
      activeTrips: [{
        tripId: "trip-1", tripNo: 1, tripStatus: "dispatched", driverName: "Ishak", plate: "K 8530 HS",
        capacityQty: 560, cumulativeLoadQty: 210, activeLoadQty: 210, remainingActiveQty: 350, addedQty: 150,
        fitsWithoutReload: true, fitsWithReload: true, eligibleForAllAdditions: true, ineligibleOutletNames: [],
      }],
    };
    const { onApply } = show(withTrip);
    fireEvent.click(screen.getByRole("button", { name: "Tambah dari SIM3LON" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/Tidak perlu tutup rit/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Susulkan ke Rit 1" }));
    expect(onApply).toHaveBeenCalledWith(withTrip, { targetTripId: "trip-1", confirmMidTripReload: undefined });
  });

  it("requires explicit pool-reload confirmation when a dispatched rit fits only after earlier drops", () => {
    const withReloadTrip: Sim3lonAdjustment = {
      ...grown,
      activeTrips: [{
        tripId: "trip-1", tripNo: 1, tripStatus: "dispatched", driverName: "Ishak", plate: "K 8530 HS",
        capacityQty: 560, cumulativeLoadQty: 560, activeLoadQty: 260, remainingActiveQty: 300, addedQty: 150,
        fitsWithoutReload: false, fitsWithReload: true, eligibleForAllAdditions: true, ineligibleOutletNames: [],
      }],
    };
    const { onApply } = show(withReloadTrip);
    fireEvent.click(screen.getByRole("button", { name: "Tambah dari SIM3LON" }));
    const dialog = screen.getByRole("dialog");
    const ritRadio = within(dialog).getByDisplayValue("trip-1") as HTMLInputElement;
    expect(ritRadio.checked).toBe(false);
    fireEvent.click(ritRadio);
    const submit = within(dialog).getByRole("button", { name: "Susulkan ke Rit 1" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("checkbox"));
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    expect(onApply).toHaveBeenCalledWith(withReloadTrip, { targetTripId: "trip-1", confirmMidTripReload: true });
  });

  it("allows appending a supplemental stop onto a dispatched rit when the pangkalan is already on the plan", () => {
    const withSupplemental: Sim3lonAdjustment = {
      ...grown,
      activeTrips: [{
        tripId: "trip-1", tripNo: 1, tripStatus: "dispatched", driverName: "Ishak", plate: "K 8530 HS",
        capacityQty: 560, cumulativeLoadQty: 210, activeLoadQty: 210, remainingActiveQty: 350, addedQty: 150,
        fitsWithoutReload: true, fitsWithReload: true, eligibleForAllAdditions: true, ineligibleOutletNames: [],
        supplementalOutletNames: ["SRI KANAH"], mergedOutletNames: [],
      }],
    };
    const { onApply } = show(withSupplemental);
    fireEvent.click(screen.getByRole("button", { name: "Tambah dari SIM3LON" }));
    const dialog = screen.getByRole("dialog");
    const ritRadio = within(dialog).getByDisplayValue("trip-1") as HTMLInputElement;
    expect(ritRadio.disabled).toBe(false);
    expect(ritRadio.checked).toBe(true);
    expect(within(dialog).getByText(/SRI KANAH sudah ada di rencana ini — tambahan terbit sebagai surat jalan susulan terpisah pada Rit 1/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Susulkan ke Rit 1" }));
    expect(onApply).toHaveBeenCalledWith(withSupplemental, { targetTripId: "trip-1", confirmMidTripReload: undefined });
  });

  it("explains in-place merge when appending onto a planned rit carrying the same pangkalan", () => {
    const withMerged: Sim3lonAdjustment = {
      ...grown,
      activeTrips: [{
        tripId: "trip-1", tripNo: 1, tripStatus: "planned", driverName: "Ishak", plate: "K 8530 HS",
        capacityQty: 560, cumulativeLoadQty: 210, activeLoadQty: 210, remainingActiveQty: 350, addedQty: 150,
        fitsWithoutReload: true, fitsWithReload: true, eligibleForAllAdditions: true, ineligibleOutletNames: [],
        supplementalOutletNames: [], mergedOutletNames: ["SRI KANAH"],
      }],
    };
    show(withMerged);
    fireEvent.click(screen.getByRole("button", { name: "Tambah dari SIM3LON" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/Tambahan untuk SRI KANAH digabung ke muatan Rit 1 sebelum berangkat/)).toBeTruthy();
  });
});

// 21 Nov 2026: 360 in SIM3LON and delivered, 210 recorded, the day gone.
const missed: Sim3lonAdjustment = { ...grown, tanggal: "2026-11-21", state: "late" };

describe("Catat susulan", () => {
  afterEach(() => late.onRecord.mockClear());

  it("records only after a reason, with the day's own crew", () => {
    show(missed);
    expect(screen.queryByRole("button", { name: "Tambah dari SIM3LON" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Catat susulan" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("ELIYA")).toBeTruthy();
    const save = within(dialog).getByRole("button", { name: "Catat 150 tabung" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Alasan" }), { target: { value: "lupa      " } });
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Alasan" }), {
      target: { value: " Terkirim, belum dicatat " },
    });
    fireEvent.click(save);
    expect(late.onRecord).toHaveBeenCalledWith("plan-1", {
      fingerprint: "f".repeat(64), driverId: "drv", vehicleId: "trk", kernetId: undefined,
      reason: "Terkirim, belum dicatat",
      empties: [{ outletId: "a", qty: 60 }, { outletId: "b", qty: 90 }],
    });
  });

  it("starts the empties at the tabung delivered and sends what the manager counts", () => {
    show(missed);
    fireEvent.click(screen.getByRole("button", { name: "Catat susulan" }));
    const dialog = screen.getByRole("dialog");
    const eliya = within(dialog).getByRole("textbox", { name: "Tabung kosong kembali ELIYA" }) as HTMLInputElement;
    expect(eliya.value).toBe("90");
    fireEvent.focus(eliya);
    fireEvent.change(eliya, { target: { value: "" } });
    fireEvent.change(eliya, { target: { value: "85" } });
    fireEvent.blur(eliya);
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Alasan" }), {
      target: { value: "Terkirim, belum dicatat" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Catat 150 tabung" }));
    expect(late.onRecord.mock.calls[0][1].empties).toEqual([{ outletId: "a", qty: 60 }, { outletId: "b", qty: 85 }]);
  });

  it("does not preselect a truck that is no longer offered", () => {
    late.crew.vehicleId = "sold";
    show(missed);
    fireEvent.click(screen.getByRole("button", { name: "Catat susulan" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Alasan" }), {
      target: { value: "Terkirim, belum dicatat" },
    });
    expect((within(dialog).getByRole("button", { name: "Catat 150 tabung" }) as HTMLButtonElement).disabled).toBe(true);
    late.crew.vehicleId = "trk";
  });

  it("takes the day's crew even when it loads after the dialog opens", () => {
    const panel = (crew: typeof late.crew) => (
      <Sim3lonAdjustmentPanel plan={plan} adjustment={missed} isLoading={false} isApplying={false}
        onApply={vi.fn()} onOpenPlan={vi.fn()} late={{ ...late, crew }} />
    );
    const view = render(panel({ driverId: "", vehicleId: "", kernetId: "" }));
    fireEvent.click(screen.getByRole("button", { name: "Catat susulan" }));
    view.rerender(panel({ driverId: "drv", vehicleId: "trk", kernetId: "" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Alasan" }), {
      target: { value: "Terkirim, belum dicatat" },
    });
    expect((within(dialog).getByRole("button", { name: "Catat 150 tabung" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("is the manager's button too", () => {
    auth.canApprove = false;
    show(missed);
    expect(screen.queryByRole("button", { name: "Catat susulan" })).toBeNull();
    expect(screen.getByText(/Minta manajer menekan Catat susulan/)).toBeTruthy();
  });
});
