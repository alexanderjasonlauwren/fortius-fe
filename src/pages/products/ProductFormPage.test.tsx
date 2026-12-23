// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/products/api/productApi", () => ({
  createOrUpdateProduct: vi.fn(),
  getProductDetail: vi.fn(),
  getCategories: vi.fn().mockResolvedValue([]),
  getUnits: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/features/finance/api/financeApi", () => ({ getChartOfAccounts: vi.fn().mockResolvedValue([]) }));
vi.mock("@/features/auth/store/authStore", () => {
  const store = { hasPermission: () => true };
  return {
    useAuthStore: Object.assign((selector: (s: typeof store) => unknown) => selector(store), { getState: () => store }),
  };
});

import { ToastProvider } from "@/components/ui/toast";
import { ProductFormPage } from "./ProductFormPage";

afterEach(cleanup);

describe("Tambah produk", () => {
  // The create request has no status: switching this off made an active product.
  it("offers no active switch the server would discard", () => {
    render(
      <ToastProvider>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <ProductFormPage />
          </MemoryRouter>
        </QueryClientProvider>
      </ToastProvider>,
    );
    expect(screen.getByRole("textbox", { name: /Nama produk/ })).toBeTruthy();
    expect(screen.queryByText("Aktif dijual")).toBeNull();
  });
});
