// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
const state = vi.hoisted(() => ({ review: vi.fn(), create: vi.fn(), createSource: vi.fn(), save: vi.fn(), apply: vi.fn(), toast: vi.fn(), plans: [] as unknown[], scope: ["tenant", "branch"], intakeMode: "external_schedule", canAssign: true }));
vi.mock("@/lib/scope", () => ({ scopeKey: () => state.scope }));
vi.mock("@/features/auth/store/authStore", () => ({
  useAuthStore: (selector: (s: { hasPermission: (p: string) => boolean }) => unknown) =>
    selector({ hasPermission: (p) => p === "distribution.assign.distribution_orders" && state.canAssign }),
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock("./useIntakePolicy", () => ({ useIntakePolicy: () => ({ data: state.intakeMode, allowsManualIntake: state.intakeMode === "manual" }) }));
vi.mock("../api/sourcePlanReview", () => ({ getSourcePlanReview: state.review }));
vi.mock("../api/distributionApi", () => ({
  getPlanList: async () => state.plans,
  getPlan: async () => state.plans[0], getPlanDetail: async () => [],
  getActiveSaOptions: async () => [], getDriverOptions: async () => [], getKernetOptions: async () => [], getOutletOptions: async () => [],
  getProductOptions: async () => [], getSAProductOptions: async () => [], getUnplannedFakultatif: async () => [], getVehicleOptions: async () => [],
  createPlan: state.create, createSourcePlan: state.createSource, recordLateSourcePlan: vi.fn(), saveDraft: state.save, applyAssignment: state.apply, cancelDistributionPlan: vi.fn(),
  confirmPlan: vi.fn(), dispatchTrip: vi.fn(), addApprovedOrders: vi.fn(), printRouteSheet: vi.fn(),
}));
import { toTripAssignments, useDistributionPlan } from "./useDistributionPlan";
const plan = { id: "plan", kode: "RD-1", saId: "sa", branchId: "branch", tanggal: "2026-09-19", status: "Draf", version: 1 };
beforeEach(() => {
  state.plans = [];
  state.canAssign = true;
  state.scope = ["tenant", "branch"];
  state.intakeMode = "external_schedule";
  state.review.mockReset().mockResolvedValue({ status: "no_source", date: plan.tanggal, rows: [], unresolvedRegistrationCodes: [] }); state.create.mockReset(); state.createSource.mockReset(); state.save.mockReset().mockResolvedValue({ ...plan, version: 2 }); state.apply.mockReset().mockResolvedValue(undefined); state.toast.mockReset();
  state.create.mockImplementation(async () => { state.plans = [plan]; return plan; });
  state.createSource.mockImplementation(async () => { state.plans = [plan]; return plan; });
});
afterEach(cleanup);
describe("the plan opened on arrival", () => {
  // The list hides cancelled plans, so opening one shows a plan that is not there.
  it("is never a cancelled one while another is listed", async () => {
    state.plans = [{ ...plan, id: "gone", status: "Batal" }, { ...plan, id: "live", status: "Terkonfirmasi" }];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>;
    const { result } = renderHook(useDistributionPlan, { wrapper });
    await waitFor(() => expect(result.current.selectedPlanId).toBe("live"));
  });
});
describe("source-backed plan creation", () => {
  it("does not leave an empty plan when source review fails", async () => {
    state.review.mockRejectedValue(new Error("network"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>;
    const { result } = renderHook(useDistributionPlan, { wrapper });
    await act(async () => { await expect(result.current.createPlanMutation.mutateAsync({ tanggal: plan.tanggal, saId: plan.saId })).rejects.toThrow("network"); });
    expect(state.create).not.toHaveBeenCalled();
    expect(state.createSource).not.toHaveBeenCalled();
    expect(state.save).not.toHaveBeenCalled();
    expect(result.current.selectedPlanId).toBeNull();
  });

  it("creates a ready external plan through the atomic source endpoint", async () => {
    state.review.mockResolvedValue({ status: "ready", batchId: "batch", branchId: "branch", productId: "product", periodMonth: "2026-09", date: plan.tanggal, rows: [{ outletId: "outlet", outlet: "A", productId: "product", jumlah: 50 }], unresolvedRegistrationCodes: [] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>;
    const { result } = renderHook(useDistributionPlan, { wrapper });
    await act(async () => { await result.current.createPlanMutation.mutateAsync({ tanggal: plan.tanggal, saId: plan.saId }); });
    expect(state.createSource).toHaveBeenCalledWith({ batchId: "batch", tanggal: plan.tanggal });
    expect(state.create).not.toHaveBeenCalled();
    expect(state.save).not.toHaveBeenCalled();
  });

  it("passes sourceKind fakultatif when source review returns a Fakultatif schedule", async () => {
    state.review.mockResolvedValue({
      status: "ready", sourceKind: "fakultatif", batchId: "batch-fak", branchId: "branch",
      productId: "product", periodMonth: "2026-09", date: plan.tanggal,
      rows: [{ outletId: "outlet", outlet: "A", productId: "product", jumlah: 80 }],
      unresolvedRegistrationCodes: [],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>;
    const { result } = renderHook(useDistributionPlan, { wrapper });
    await act(async () => { await result.current.createPlanMutation.mutateAsync({ tanggal: plan.tanggal, saId: "sa-fak" }); });
    expect(state.createSource).toHaveBeenCalledWith({
      batchId: "batch-fak", tanggal: plan.tanggal, sourceKind: "fakultatif",
    });
    expect(state.create).not.toHaveBeenCalled();
  });

  it("allows guarded manual fallback when manager explicitly requests manual Fakultatif draft", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>;
    const { result } = renderHook(useDistributionPlan, { wrapper });
    await act(async () => { await result.current.createPlanMutation.mutateAsync({ tanggal: plan.tanggal, saId: "sa-fak", manual: true }); });
    expect(state.create).toHaveBeenCalledWith({ tanggal: plan.tanggal, saId: "sa-fak" });
    expect(state.createSource).not.toHaveBeenCalled();
  });
  it("does not write source rows into a switched tenant after an awaited fetch", async () => {
    state.plans = [plan];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>;
    const { result } = renderHook(useDistributionPlan, { wrapper });
    await waitFor(() => expect(result.current.selectedPlan).toBeTruthy());
    state.review.mockImplementation(async () => {
      state.scope = ["other-tenant", "other-branch"];
      return { status: "ready", branchId: "branch", date: plan.tanggal, rows: [], unresolvedRegistrationCodes: [] };
    });
    await act(async () => {
      await expect(result.current.fillSourceMutation.mutateAsync(result.current.selectedPlan!)).rejects.toThrow("Perusahaan yang aktif");
    });
    expect(state.save).not.toHaveBeenCalled();
    expect(state.create).not.toHaveBeenCalled();
  });

  it("does not select or fill a plan whose create resolves after switching tenant", async () => {
    let resolveCreate!: (created: typeof plan) => void;
    state.review.mockResolvedValue({ status: "ready", batchId: "batch", branchId: "branch", productId: "product", periodMonth: "2026-09", date: plan.tanggal, rows: [{ outletId: "outlet", outlet: "A", productId: "product", jumlah: 50 }], unresolvedRegistrationCodes: [] });
    state.createSource.mockImplementation(() => new Promise<typeof plan>((resolve) => {
      resolveCreate = resolve;
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>;
    const { result, rerender } = renderHook(useDistributionPlan, { wrapper });
    await waitFor(() => expect(result.current.isLoadingList).toBe(false));

    let createPromise!: Promise<unknown>;
    act(() => {
      createPromise = result.current.createPlanMutation.mutateAsync({ tanggal: plan.tanggal, saId: plan.saId });
    });
    await waitFor(() => expect(result.current.createPlanMutation.isPending).toBe(true));

    state.scope = ["other-tenant", "other-branch"];
    rerender();
    await act(async () => {
      resolveCreate(plan);
      await expect(createPromise).rejects.toThrow("Perusahaan yang aktif");
    });

    expect(result.current.selectedPlanId).toBeNull();
    expect(state.review).toHaveBeenCalledOnce();
    expect(state.save).not.toHaveBeenCalled();
  });

  it("binds assignment to the plan version returned by its own draft save", async () => {
    state.plans = [plan];
    let resolveSave!: (saved: typeof plan) => void;
    state.save.mockImplementation(() => new Promise<typeof plan>((resolve) => {
      resolveSave = resolve;
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>;
    const { result, rerender } = renderHook(useDistributionPlan, { wrapper });
    await waitFor(() => expect(result.current.selectedPlan?.id).toBe(plan.id));

    const rows = [{
      id: "row-a", outletId: "outlet-a", outlet: "A", alamat: "Alamat A",
      lines: [{ productId: "product", jumlah: 10 }], jumlahUnit: 10,
      driverId: "driver-a", driver: "Driver A", vehicleId: "vehicle-a", vehicle: "Truck A",
      jamPengiriman: "08:00", tripNo: 1, statusBayar: "Belum Lunas" as const,
      sisaKuotaOutlet: 0, piutang: 0, piutangJatuhTempo: 0,
    }];
    let savePromise!: Promise<unknown>;
    act(() => {
      savePromise = result.current.saveDraftMutation.mutateAsync({ planId: plan.id, rows, version: 1, sourceManaged: false });
    });
    await waitFor(() => expect(state.save).toHaveBeenCalledWith(plan.id, rows, 1));

    const otherPlan = { ...plan, id: "other-plan", kode: "RD-2", version: 9 };
    state.plans = [otherPlan];
    act(() => result.current.setSelectedPlanId(otherPlan.id));
    rerender();
    await act(async () => {
      resolveSave({ ...plan, version: 2 });
      await savePromise;
    });

    expect(state.apply).toHaveBeenCalledWith(
      plan.id,
      [{ driverId: "driver-a", vehicleId: "vehicle-a", tripNo: 1, stops: [{ outletId: "outlet-a", sequenceNo: 1 }] }],
      2,
    );
  });

  // Without the assign permission the crew pickers are read-only, so the
  // save sends only the stops: an assignment call would be refused after the
  // stops had been written and report the whole save as failed.
  it("saves only the stops for a user who may not assign the crew", async () => {
    state.canAssign = false;
    state.plans = [plan];
    state.save.mockResolvedValue({ ...plan, version: 2 });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>;
    const { result } = renderHook(useDistributionPlan, { wrapper });
    await waitFor(() => expect(result.current.selectedPlan?.id).toBe(plan.id));

    const rows = [{
      id: "row-a", outletId: "outlet-a", outlet: "A", alamat: "Alamat A",
      lines: [{ productId: "product", jumlah: 10 }], jumlahUnit: 10,
      driverId: "driver-a", driver: "Driver A", vehicleId: "vehicle-a", vehicle: "Truck A",
      jamPengiriman: "08:00", tripNo: 1, statusBayar: "Belum Lunas" as const,
      sisaKuotaOutlet: 0, piutang: 0, piutangJatuhTempo: 0,
    }];
    await act(async () => {
      await result.current.saveDraftMutation.mutateAsync({ planId: plan.id, rows, version: 1, sourceManaged: false });
    });

    expect(state.save).toHaveBeenCalled();
    expect(state.apply).not.toHaveBeenCalled();
  });

  // The service refuses a stop save on a SIM3LON plan with SOURCE_MANAGED.
  // Sending it first meant the crew never reached the service, the plan kept
  // zero runs, and confirmation was refused as not dispatch-ready.
  it("sends only the crew assignment for a SIM3LON plan, at the plan's own version", async () => {
    state.plans = [{ ...plan, sourceManaged: true, version: 2 }];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>;
    const { result } = renderHook(useDistributionPlan, { wrapper });
    await waitFor(() => expect(result.current.selectedPlan?.id).toBe(plan.id));

    const rows = [{
      id: "row-a", outletId: "outlet-a", outlet: "A", alamat: "Alamat A",
      lines: [{ productId: "product", jumlah: 50 }], jumlahUnit: 50,
      driverId: "driver-a", driver: "Driver A", vehicleId: "vehicle-a", vehicle: "Truck A",
      jamPengiriman: "08:00", tripNo: 1, statusBayar: "Belum Lunas" as const,
      sisaKuotaOutlet: 0, piutang: 0, piutangJatuhTempo: 0,
    }];
    await act(async () => {
      await result.current.saveDraftMutation.mutateAsync({ planId: plan.id, rows, version: 2, sourceManaged: true });
    });

    expect(state.save).not.toHaveBeenCalled();
    expect(state.apply).toHaveBeenCalledWith(
      plan.id,
      [{ driverId: "driver-a", vehicleId: "vehicle-a", tripNo: 1, stops: [{ outletId: "outlet-a", sequenceNo: 1 }] }],
      2,
    );
  });

  it("refuses to report a SIM3LON plan saved when there is no crew to send", async () => {
    state.canAssign = false;
    state.plans = [{ ...plan, sourceManaged: true }];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>;
    const { result } = renderHook(useDistributionPlan, { wrapper });
    await waitFor(() => expect(result.current.selectedPlan?.id).toBe(plan.id));

    const rows = [{
      id: "row-a", outletId: "outlet-a", outlet: "A", alamat: "Alamat A",
      lines: [{ productId: "product", jumlah: 50 }], jumlahUnit: 50,
      driverId: "driver-a", driver: "Driver A", vehicleId: "vehicle-a", vehicle: "Truck A",
      jamPengiriman: "08:00", tripNo: 1, statusBayar: "Belum Lunas" as const,
      sisaKuotaOutlet: 0, piutang: 0, piutangJatuhTempo: 0,
    }];
    await act(async () => {
      await expect(
        result.current.saveDraftMutation.mutateAsync({ planId: plan.id, rows, version: 1, sourceManaged: true }),
      ).rejects.toThrow("rekonsiliasi");
    });

    expect(state.save).not.toHaveBeenCalled();
    expect(state.apply).not.toHaveBeenCalled();
  });
});

describe("toTripAssignments", () => {
  function stopRow(id: string, urutan: number | null) {
    return {
      id, outletId: id, outlet: id, alamat: "—",
      lines: [], jumlahUnit: 30,
      driverId: "driver-a", driver: "Driver A", vehicleId: "vehicle-a", vehicle: "Truck A",
      jamPengiriman: "—", tripNo: 1, urutan,
      statusBayar: "Lunas" as const, sisaKuotaOutlet: 0, piutang: 0, piutangJatuhTempo: 0,
    };
  }

  it("carries the run's kernet into the assignment", () => {
    const rows = [{ ...stopRow("a", 1), kernetId: "k1" }, { ...stopRow("b", 2), kernetId: "k1" }];

    const [trip] = toTripAssignments(rows);

    expect(trip.kernetId).toBe("k1");
    expect(toTripAssignments([stopRow("c", 1)])[0].kernetId).toBeUndefined();
  });

  it("numbers each run in urutan order, not array order", () => {
    // Array order is A, B, C; urutan says B, C, A -- the array order used to
    // be exactly what was sent, which is how a saved board ended up
    // alphabetical instead of matching what the optimizer or the dispatcher
    // arranged.
    const rows = [stopRow("a", 3), stopRow("b", 1), stopRow("c", 2)];

    const trips = toTripAssignments(rows);

    expect(trips).toHaveLength(1);
    expect(trips[0].stops).toEqual([
      { outletId: "b", sequenceNo: 1 },
      { outletId: "c", sequenceNo: 2 },
      { outletId: "a", sequenceNo: 3 },
    ]);
  });

  it("puts a stop with no position last", () => {
    const rows = [stopRow("a", null), stopRow("b", 1)];

    const trips = toTripAssignments(rows);

    expect(trips[0].stops.map((s) => s.outletId)).toEqual(["b", "a"]);
  });
});

describe("a link to a plan", () => {
  // A SIM3LON notice links to /distribution?plan=<id>; the plan it names
  // opens, and stays open only until the planner picks another.
  it("opens the named plan, and a list refetch does not pull the planner back", async () => {
    state.plans = [plan, { ...plan, id: "other", kode: "RD-2" }];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={["/distribution?plan=other"]}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </MemoryRouter>
    );
    const { result } = renderHook(useDistributionPlan, { wrapper });
    expect(result.current.selectedPlanId).toBe("other");
    await waitFor(() => expect(result.current.planList).toHaveLength(2));
    expect(result.current.selectedPlanId).toBe("other");

    act(() => result.current.setSelectedPlanId("plan"));
    state.plans = [...state.plans, { ...plan, id: "third", kode: "RD-3" }];
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => expect(result.current.planList).toHaveLength(3));
    expect(result.current.selectedPlanId).not.toBe("other");
  });
});
