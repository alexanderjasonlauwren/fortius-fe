// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/users/api/userApi", () => ({
  createOrUpdateUser: vi.fn(),
  getUsersWithAccess: vi.fn().mockResolvedValue([]),
  removeUser: vi.fn(),
  listGrantableRoles: vi.fn().mockResolvedValue([]),
  ROLE_LABEL: { admin: "Admin", manager: "Manajer", finance: "Keuangan", staff: "Staf", viewer: "Pengamat", driver: "Sopir" },
}));
vi.mock("@/features/auth/store/authStore", () => ({
  useAuthStore: (selector: (s: { hasPermission: () => boolean }) => unknown) => selector({ hasPermission: () => true }),
}));

import { ToastProvider } from "@/components/ui/toast";
import { UserListPage } from "./UserListPage";

afterEach(cleanup);

describe("Tambah pengguna", () => {
  // Neither create nor update carries a branch: access is granted per role
  // through the key button, so a branch typed here was thrown away.
  it("offers no branch box the server would discard", async () => {
    render(
      <ToastProvider>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <UserListPage />
          </MemoryRouter>
        </QueryClientProvider>
      </ToastProvider>,
    );
    fireEvent.click((await screen.findAllByRole("button", { name: /Tambah pengguna/ }))[0]);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("textbox", { name: /^Nama/ })).toBeTruthy();
    expect(within(dialog).queryByRole("textbox", { name: /Cabang/ })).toBeNull();
  });
});
