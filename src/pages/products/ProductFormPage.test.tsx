// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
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
import { createOrUpdateProduct, getProductDetail } from "@/features/products/api/productApi";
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

describe("Ubah produk", () => {
  const openForm = async (hargaJual: number, hargaBeli: number, productKind = "accessory") => {
    const product = {
      id: "p1", version: 2, kode: "APAR", nama: "APAR", kategori: "kit", ukuran: "0 kg", satuan: "unit", hargaJual, hargaBeli,
      stok: 0, stokMinimum: 0, aktif: true, productKind,
    };
    vi.mocked(getProductDetail).mockResolvedValue(product as never);
    vi.mocked(createOrUpdateProduct).mockReset().mockResolvedValue(product as never);
    render(
      <ToastProvider>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={["/products/p1/edit"]}>
            <Routes>
              <Route path="/products/:id/edit" element={<ProductFormPage />} />
              <Route path="/products" element={<p>daftar</p>} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ToastProvider>,
    );
    await waitFor(() => expect((screen.getByRole("textbox", { name: /Nama produk/ }) as HTMLInputElement).value).toBe("APAR"));
  };
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Simpan perubahan" }));

  // A kit item costs something and is never sold on its own.
  it.each(["accessory", "commodity"])("saves a %s that has no selling price yet", async (kind) => {
    await openForm(0, 120000, kind);
    expect(screen.getByText("Belum ada harga jual")).toBeTruthy();
    save();
    await waitFor(() => expect(createOrUpdateProduct).toHaveBeenCalledOnce());
  });

  // The price step skips 0, so this said "tersimpan" and kept the old price.
  it("refuses clearing a price that is set", async () => {
    await openForm(150000, 120000);
    fireEvent.change(screen.getByRole("spinbutton", { name: /Harga jual/ }), { target: { value: "0" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /Harga beli/ }), { target: { value: "0" } });
    save();
    expect(screen.getByText("Harga jual harus lebih dari nol.")).toBeTruthy();
    expect(screen.getByText("Harga beli harus lebih dari nol.")).toBeTruthy();
    expect(createOrUpdateProduct).not.toHaveBeenCalled();
  });
});
