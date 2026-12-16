// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DistributionPaymentBoard } from "../types";

const api = vi.hoisted(() => ({ board: vi.fn(), release: vi.fn(), fund: vi.fn(), receipts: vi.fn() }));
vi.mock("@/features/distribution/api/distributionApi", () => ({ getPaymentBoard: api.board }));
vi.mock("@/features/finance/api/financeApi", () => ({
  releaseDistributionStop: api.release,
  fundDistributionStop: api.fund,
  getOutletReceipts: api.receipts,
}));
vi.mock("@/features/auth/store/authStore", () => ({
  useAuthStore: (selector: (s: { hasPermission: () => boolean }) => unknown) => selector({ hasPermission: () => true }),
}));

import { ToastProvider } from "@/components/ui/toast";
import { PaymentControlBoard } from "./PaymentControlBoard";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

type Row = DistributionPaymentBoard["rows"][number];

function board(row: Partial<Row>): DistributionPaymentBoard {
  return {
    date: "2026-12-15", cutoff: "", timezone: "Asia/Jakarta",
    rows: [{
      outletId: "outlet-1", outletCode: "4507001", outletName: "ELIYA",
      plannedQty: 100, fundedQty: 60, unpaidQty: 40, creditQty: 0, deliveredQty: 0,
      plannedAmount: 0, fundedAmount: 0, hasUnpricedLine: false,
      state: "partial", hasUnverifiedPayment: false, actions: [],
      ...row,
    }],
    summary: { required: 0, hasTarget: false, planned: 100, funded: 60, unpaid: 40, delivered: 0, shortfall: 0, outlets: 1, paidOutlets: 0, lateOutlets: 0 },
  };
}

function show(data: DistributionPaymentBoard) {
  api.board.mockResolvedValue(data);
  api.receipts.mockResolvedValue([{ id: "rcp-2", nomor: "RCV-2", jumlah: 620800, status: "Terverifikasi" }]);
  api.fund.mockResolvedValue({ availableBalance: 0 });
  api.release.mockResolvedValue({ availableBalance: 931200 });
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <PaymentControlBoard />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const paidStop = { distributionOrderId: "plan-1", orderNumber: "RD-1", qty: 60, paymentId: "rcp-1", paymentNumber: "RCV-1", hasUnpricedLine: false };
const extraStop = { distributionOrderId: "plan-2", orderNumber: "RD-2", qty: 40, hasUnpricedLine: false };

describe("Alokasi dana", () => {
  // One pangkalan with a paid stop and an unpaid one, on two plans: both must
  // be actionable, each naming its own plan.
  it("releases the paid stop and funds the unpaid one, each on its own plan", async () => {
    show(board({ actions: [paidStop, extraStop] }));

    fireEvent.click(await screen.findByRole("button", { name: "Lepas RD-1" }));
    await waitFor(() => expect(api.release).toHaveBeenCalledWith({ paymentId: "rcp-1", distributionOrderId: "plan-1", outletId: "outlet-1" }));

    fireEvent.click(screen.getByRole("button", { name: "Alokasikan RD-2" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("RD-2");
    fireEvent.click(await within(dialog).findByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: /RCV-2/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Alokasikan ke titik ini" }));
    await waitFor(() => expect(api.fund).toHaveBeenCalledWith({ paymentId: "rcp-2", distributionOrderId: "plan-2", outletId: "outlet-1" }));
  });

  it("says why when nothing can be changed any more", async () => {
    show(board({ actions: [], deliveredQty: 100 }));
    expect(await screen.findByText("Sudah berangkat")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Alokasikan|Lepas/ })).toBeNull();
  });

  // "No receipt" after a failed lookup sends the user to record a second one.
  it("reports a failed receipt lookup instead of claiming there is none", async () => {
    show(board({ actions: [extraStop] }));
    api.receipts.mockRejectedValue(new Error("Terjadi kesalahan pada server."));
    fireEvent.click(await screen.findByRole("button", { name: "Alokasikan RD-2" }));
    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByText(/Daftar penerimaan tidak dapat dimuat/)).toBeTruthy();
    expect(dialog.textContent).not.toContain("Belum ada penerimaan");
    expect(within(dialog).queryByRole("link", { name: "Catat penerimaan" })).toBeNull();
  });
});
