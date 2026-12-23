// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
import { createOrUpdateUser, getUsersWithAccess } from "@/features/users/api/userApi";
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

describe("Ubah pengguna", () => {
  const user = (nama: string, email: string) => ({
    id: nama, version: 3, nama, email, role: "driver", telepon: "", cabang: "", branchIds: [],
    scopeType: "tenant", status: "Aktif", dibuatPada: "2026-01-01T00:00:00Z",
  });
  const openEditor = async (nama: string, email: string) => {
    vi.mocked(createOrUpdateUser).mockReset().mockResolvedValue(user(nama, email) as never);
    vi.mocked(getUsersWithAccess).mockResolvedValue([user(nama, email)] as never);
    render(
      <ToastProvider>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <UserListPage />
          </MemoryRouter>
        </QueryClientProvider>
      </ToastProvider>,
    );
    fireEvent.click((await screen.findAllByRole("button", { name: `Ubah akun ${nama}` }))[0]);
    return within(screen.getByRole("dialog"));
  };

  // Crew accounts sign in with a login name and have no email.
  it("saves an account that has no email", async () => {
    const dialog = await openEditor("Ary Nurfianto", "");
    fireEvent.click(dialog.getByRole("button", { name: "Simpan perubahan" }));
    await waitFor(() => expect(createOrUpdateUser).toHaveBeenCalledOnce());
  });

  // The server cannot be told "none", so a cleared box would have said
  // "diperbarui" and changed nothing.
  it("refuses clearing an email that is set, and a malformed one", async () => {
    const dialog = await openEditor("Budi", "budi@fortius.local");
    const box = dialog.getByRole("textbox", { name: /^Email/ });
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.click(dialog.getByRole("button", { name: "Simpan perubahan" }));
    expect(dialog.getByText("Email tidak bisa dikosongkan, hanya diganti.")).toBeTruthy();
    fireEvent.change(box, { target: { value: "budi" } });
    fireEvent.click(dialog.getByRole("button", { name: "Simpan perubahan" }));
    expect(dialog.getByText("Masukkan alamat email yang valid.")).toBeTruthy();
    expect(createOrUpdateUser).not.toHaveBeenCalled();
  });
});
