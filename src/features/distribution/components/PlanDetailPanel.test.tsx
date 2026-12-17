// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/auth/store/authStore", () => ({
  useAuthStore: (selector: (s: { hasPermission: () => boolean }) => unknown) => selector({ hasPermission: () => true }),
}));

import { ToastProvider } from "@/components/ui/toast";
import type { DistributionPlan, PlanRow } from "../types";
import { PlanDetailPanel } from "./PlanDetailPanel";

afterEach(cleanup);

const plan = {
  id: "plan", kode: "RD-1", saId: "sa", nomorSA: "SA-1", branchId: "branch", tanggal: "2026-12-17",
  status: "Terkonfirmasi", version: 1, sisaKuotaSA: 100, topups: [], totalUnit: 10,
} as unknown as DistributionPlan;
const stop = (tripStatus: string) => ({
  id: "row", outletId: "o1", outlet: "Pangkalan", jumlahUnit: 10, sisaKuotaOutlet: 0, statusBayar: "Lunas",
  driverId: "d1", tripNo: 1, tripId: "t1", tripStatus, lines: [],
}) as unknown as PlanRow;

function cancelButton(tripStatus: string) {
  render(
    <ToastProvider>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <PlanDetailPanel
            plan={plan} rows={[stop(tripStatus)]} isLoading={false} outletOptions={[]} productOptions={[]}
            saProductOptions={[]} driverOptions={[]} vehicleOptions={[]} onSaveDraft={vi.fn()} onConfirm={vi.fn()}
            onCancelPlan={vi.fn()} onPrint={vi.fn()} isSaving={false} isConfirming={false}
            onDispatchTrip={vi.fn()} dispatchingTripId={null}
          />
        </MemoryRouter>
      </QueryClientProvider>
    </ToastProvider>,
  );
  return screen.getByRole("button", { name: "Batalkan" }) as HTMLButtonElement;
}

describe("cancelling a confirmed plan", () => {
  // The server refuses it: the truck is still out with the plan's cylinders.
  it("is not offered while a rit is on the road", () => {
    expect(cancelButton("dispatched").disabled).toBe(true);
  });

  it("is offered again once the rit has come back, and before any has left", () => {
    expect(cancelButton("completed").disabled).toBe(false);
    cleanup();
    expect(cancelButton("planned").disabled).toBe(false);
  });
});
