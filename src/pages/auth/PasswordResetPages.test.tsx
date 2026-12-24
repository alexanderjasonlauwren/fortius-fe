// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authApi = vi.hoisted(() => ({ forgotPassword: vi.fn(), resetPassword: vi.fn() }));
vi.mock("@/features/auth/api/authApi", () => ({ authApi }));

import { ApiError } from "@/lib/api";
import { ForgotPasswordPage } from "./ForgotPasswordPage";
import { ResetPasswordPage } from "./ResetPasswordPage";

beforeEach(() => {
  authApi.forgotPassword.mockReset().mockResolvedValue(undefined);
  authApi.resetPassword.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("Lupa kata sandi", () => {
  const open = () => render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>);

  it("says where the link goes without saying the account exists", async () => {
    open();
    type(/Email atau username/, "ani");
    press("Kirim tautan");
    expect(await screen.findByText("Cek email Anda")).toBeTruthy();
    expect(authApi.forgotPassword).toHaveBeenCalledWith("ani");
    expect(document.body.textContent).toContain("Kalau akun ani terdaftar");
  });

  it("shows why no link can be sent, and stays on the form", async () => {
    authApi.forgotPassword.mockRejectedValue(new ApiError({ message: "Minta admin", code: "PASSWORD_RESET_UNAVAILABLE", status: 422 }));
    open();
    type(/Email atau username/, "ani");
    press("Kirim tautan");
    expect((await screen.findByRole("alert")).textContent).toContain("Minta admin");
    expect(screen.queryByText("Cek email Anda")).toBeNull();
  });
});

describe("Buat kata sandi baru", () => {
  const open = (path = "/reset-password#id.secret") =>
    render(<MemoryRouter initialEntries={[path]}><ResetPasswordPage /></MemoryRouter>);
  const fill = (next: string, confirm = next) => {
    type(/^Kata sandi baru/, next);
    type(/^Ulangi kata sandi baru/, confirm);
  };

  it("sends the link's token with the new password", async () => {
    open();
    fill("Sandi-Baru-2026!");
    press("Simpan kata sandi");
    expect(await screen.findByText("Kata sandi sudah diganti")).toBeTruthy();
    expect(authApi.resetPassword).toHaveBeenCalledWith("id.secret", "Sandi-Baru-2026!");
  });

  it("will not save two different passwords", () => {
    open();
    fill("Sandi-Baru-2026!", "Sandi-Baru-2025!");
    expect((screen.getByRole("button", { name: "Simpan kata sandi" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps the form for a password the company refuses", async () => {
    authApi.resetPassword.mockRejectedValue(new ApiError({
      message: "Belum memenuhi aturan", code: "VALIDATION_FAILED", status: 422,
      details: [{ field: "password", rule: "min", message: "Kata sandi minimal 12 karakter" }, { field: "password", rule: "symbol", message: "Kata sandi harus berisi minimal satu simbol" }],
    }));
    open();
    fill("Sandi-26");
    press("Simpan kata sandi");
    expect((await screen.findByRole("alert")).textContent).toContain("Kata sandi minimal 12 karakter. Kata sandi harus berisi minimal satu simbol.");
    expect(screen.getByLabelText(/^Kata sandi baru/)).toBeTruthy();
  });

  it("offers a new link when this one is spent, or came without its token", async () => {
    authApi.resetPassword.mockRejectedValue(new ApiError({ message: "x", code: "PASSWORD_RESET_LINK_INVALID", status: 422 }));
    open();
    fill("Sandi-Baru-2026!");
    press("Simpan kata sandi");
    expect((await screen.findByRole("link", { name: "Minta tautan baru" })).getAttribute("href")).toBe("/forgot-password");
    cleanup();
    open("/reset-password");
    expect(screen.getByText("Tautan tidak berlaku")).toBeTruthy();
  });
});
