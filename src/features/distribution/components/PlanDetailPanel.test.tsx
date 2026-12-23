// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

function renderPanel(status: string, row: PlanRow) {
  render(
    <ToastProvider>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <PlanDetailPanel
            plan={{ ...plan, status } as DistributionPlan} rows={[row]} isLoading={false} outletOptions={[]} productOptions={[]}
            saProductOptions={[]} driverOptions={[{ id: "d1", label: "Slamet", sublabel: "DRV-1" }] as never} vehicleOptions={[]} onSaveDraft={vi.fn()} onConfirm={vi.fn()}
            onCancelPlan={vi.fn()} onPrint={vi.fn()} isSaving={false} isConfirming={false}
            onDispatchTrip={vi.fn()} dispatchingTripId={null}
          />
        </MemoryRouter>
      </QueryClientProvider>
    </ToastProvider>,
  );
}

function cancelButton(tripStatus: string) {
  renderPanel("Terkonfirmasi", stop(tripStatus));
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

// SIM3LON decides what must go out, so a heavy day needs a note, not a wall.
describe("more rit than usual for one sopir", () => {
  it("offers the next rit and notes the extra one", () => {
    renderPanel("Draf", { ...stop("planned"), tripNo: 4 } as PlanRow);
    expect(screen.getByText("Lebih dari 2 rit untuk sopir ini")).toBeTruthy();
    const choices = screen.getByRole("combobox", { name: "Rit untuk Pangkalan" });
    expect(choices.textContent).toContain("Rit 4");
    fireEvent.click(choices);
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Rit 1", "Rit 2", "Rit 3", "Rit 4", "Rit 5"]);
  });

  it("notes nothing on an ordinary day", () => {
    renderPanel("Draf", { ...stop("planned"), tripNo: 2 } as PlanRow);
    expect(screen.queryByText(/Lebih dari/)).toBeNull();
  });
});
