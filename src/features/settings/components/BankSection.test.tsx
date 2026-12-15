// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/bankaccounts/api/bankAccountApi", () => ({
  deleteBankAccount: vi.fn(),
  getBankAccounts: vi.fn().mockResolvedValue([]),
  saveBankAccount: vi.fn(),
}));
vi.mock("@/features/finance/api/financeApi", () => ({ getTrialBalance: vi.fn().mockResolvedValue({ rows: [] }) }));
vi.mock("@/features/auth/store/authStore", () => ({
  useAuthStore: (selector: (s: { hasPermission: () => boolean }) => unknown) => selector({ hasPermission: () => true }),
}));

import { ToastProvider } from "@/components/ui/toast";
import { BankSection } from "./BankSection";

afterEach(cleanup);

describe("Tambah rekening", () => {
  // The create request has no status: switching this off made an active account.
  it("offers no active switch the server would discard", async () => {
    render(
      <ToastProvider>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <BankSection />
          </MemoryRouter>
        </QueryClientProvider>
      </ToastProvider>,
    );
    fireEvent.click((await screen.findAllByRole("button", { name: /Tambah rekening/ }))[0]);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Jadikan rekening utama")).toBeTruthy();
    expect(within(dialog).queryByText("Aktif")).toBeNull();
  });
});
