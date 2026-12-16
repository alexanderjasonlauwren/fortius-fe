// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/outlet/api/outletApi", () => ({
  createOrUpdateOutlet: vi.fn(),
  getKecamatanOptions: vi.fn().mockResolvedValue([]),
  getOutletDetail: vi.fn(),
}));
vi.mock("@/features/outlet/components/LocationPicker", () => ({ LocationPicker: () => null }));

import { ToastProvider } from "@/components/ui/toast";
import { OutletFormPage } from "./OutletFormPage";

afterEach(cleanup);

describe("Daftarkan pangkalan", () => {
  // The create request has no status field: whatever was picked here was
  // dropped and the pangkalan was created active.
  it("offers no status choice the server would discard", () => {
    render(
      <ToastProvider>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <OutletFormPage />
          </MemoryRouter>
        </QueryClientProvider>
      </ToastProvider>,
    );
    expect(screen.getByRole("textbox", { name: /^Kode(?!\s*pos)/i })).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: /Status/ })).toBeNull();
  });
});
