// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getLoanBalances: vi.fn(),
  getLoanEntries: vi.fn(),
  getLoanOptions: vi.fn(),
  getLoanEntriesThrough: vi.fn(),
  recordLoan: vi.fn(),
  reverseLoan: vi.fn(),
}));
vi.mock("@/features/cylinderloans/api/cylinderLoanApi", () => api);
const exportExcel = vi.hoisted(() => vi.fn());
vi.mock("@/lib/export", () => ({ exportExcel }));
const held = vi.hoisted(() => ({ permissions: new Set<string>() }));
vi.mock("@/features/auth/store/authStore", () => ({
  useAuthStore: (selector: (s: { hasPermission: (p: string) => boolean }) => unknown) =>
    selector({ hasPermission: (p) => held.permissions.has(p) }),
}));

import { ToastProvider } from "@/components/ui/toast";
import { PERMISSIONS } from "@/features/rbac/permissions";
import { todayIso } from "@/lib/date";
import { CylinderLoansPage } from "./CylinderLoansPage";

const ALL = [PERMISSIONS.CYLINDER_LOANS_VIEW, PERMISSIONS.CYLINDER_LOANS_CREATE, PERMISSIONS.CYLINDER_LOANS_VOID];

const balance = (over: Record<string, unknown> = {}) => ({
  supplierId: "sup-1", supplierName: "SPBE Salatiga", productId: "prod-1", productName: "LPG 3 kg",
  outstanding: 50, openSince: "2026-12-13", daysOpen: 2, ...over,
});
const entry = (over: Record<string, unknown> = {}) => ({
  id: "loan-1", eventType: "borrow", quantity: 200, eventDate: "2026-12-13", supplierId: "sup-1",
  supplierName: "SPBE Salatiga", productId: "prod-1", productName: "LPG 3 kg",
  reversed: false, recordedLate: false, createdAt: "2026-12-13T08:00:00+07:00", ...over,
});

function renderPage() {
  return render(
    <ToastProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <CylinderLoansPage />
        </MemoryRouter>
      </QueryClientProvider>
    </ToastProvider>,
  );
}

beforeEach(() => {
  held.permissions = new Set<string>(ALL);
  api.getLoanBalances.mockReset().mockResolvedValue([balance()]);
  api.getLoanEntries.mockReset().mockResolvedValue({ items: [entry()], page: 1, hasNext: false });
  api.getLoanOptions.mockReset().mockResolvedValue({
    lenders: [{ id: "sup-1", code: "SPBE-1", name: "SPBE Salatiga" }],
    products: [{ id: "prod-1", code: "LPG3", name: "LPG 3 kg" }],
  });
  api.getLoanEntriesThrough.mockReset().mockResolvedValue({ entries: [entry()], truncated: false });
  exportExcel.mockReset();
  api.recordLoan.mockReset().mockResolvedValue(entry());
  api.reverseLoan.mockReset().mockResolvedValue(entry({ eventType: "reversal" }));
});
afterEach(cleanup);

describe("Pinjaman Tabung", () => {
  it("leads with what is still out and how long it has been out", async () => {
    api.getLoanBalances.mockResolvedValue([balance(), balance({ productId: "p2", productName: "LPG 12 kg", outstanding: 10, daysOpen: 0 })]);
    renderPage();

    expect(await screen.findByText("Sudah 2 hari")).toBeTruthy();
    expect(screen.getByText("Dipinjam hari ini")).toBeTruthy();
    expect(screen.getByText("60 tabung masih di luar")).toBeTruthy();
  });

  it("says plainly when everything is back", async () => {
    api.getLoanBalances.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText("Semua tabung sudah kembali.")).toBeTruthy();
  });

  // An empty-looking table would read as "nothing is out", the one wrong answer.
  it("says it could not load rather than showing an empty tally", async () => {
    api.getLoanBalances.mockRejectedValue(new Error("Jaringan terputus"));
    renderPage();
    expect(await screen.findByText(/Daftar pinjaman tidak dapat dimuat: Jaringan terputus/)).toBeTruthy();
    expect(screen.queryByText("Semua tabung sudah kembali.")).toBeNull();
  });

  it("marks a corrected entry and one reported late, and offers no correction on them", async () => {
    api.getLoanEntries.mockResolvedValue({
      items: [
        entry({ id: "a", reversed: true, recordedLate: true }),
        entry({ id: "b", eventType: "reversal", reversalOfId: "a", notes: "salah ketik" }),
      ],
      page: 1, hasNext: false,
    });
    renderPage();

    expect(await screen.findByText("dikoreksi")).toBeTruthy();
    expect(screen.getByText("dicatat terlambat")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Koreksi catatan/ })).toBeNull();
  });

  it("shows no recording or correcting controls to someone who may only read", async () => {
    held.permissions = new Set<string>([PERMISSIONS.CYLINDER_LOANS_VIEW]);
    renderPage();

    await screen.findByText("Sudah 2 hari");
    expect(screen.queryByRole("button", { name: /Catat peminjaman/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Catat pengembalian/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Kembalikan/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Koreksi catatan/ })).toBeNull();
  });

  it("lets an operator record but not correct", async () => {
    held.permissions = new Set<string>([PERMISSIONS.CYLINDER_LOANS_VIEW, PERMISSIONS.CYLINDER_LOANS_CREATE]);
    renderPage();

    await screen.findByText("Sudah 2 hari");
    expect(screen.getByRole("button", { name: /Catat peminjaman/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Koreksi catatan/ })).toBeNull();
  });

  it("records a borrow: the one SPBE is preselected, the day is today", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Catat peminjaman/ }));
    const dialog = await screen.findByRole("dialog");

    fireEvent.click(await within(dialog).findByRole("combobox", { name: /Produk tabung/ }));
    fireEvent.click(await screen.findByRole("option", { name: /LPG3/ }));
    fireEvent.change(within(dialog).getByLabelText(/Jumlah tabung/), { target: { value: "200" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Simpan peminjaman" }));

    await waitFor(() => expect(api.recordLoan).toHaveBeenCalledWith({
      supplierId: "sup-1", productId: "prod-1", kind: "borrow", quantity: 200, eventDate: todayIso(), notes: "",
    }));
  });

  it("will not save a return larger than what is still out", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Kembalikan LPG 3 kg ke SPBE Salatiga/ }));
    const dialog = await screen.findByRole("dialog");
    const save = within(dialog).getByRole("button", { name: "Simpan pengembalian" });

    fireEvent.change(within(dialog).getByLabelText(/Jumlah tabung/), { target: { value: "60" } });
    expect(within(dialog).getByText("Hanya 50 tabung yang masih dipinjam.")).toBeTruthy();
    expect((save as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText(/Jumlah tabung/), { target: { value: "50" } });
    expect((save as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(api.recordLoan).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "return", quantity: 50, supplierId: "sup-1", productId: "prod-1" }),
    ));
  });

  // Removing it would leave more returned than borrowed.
  it("offers no correction on a borrow that has partly come back", async () => {
    renderPage();
    const undo = await screen.findByRole("button", { name: /Koreksi catatan/ });
    await waitFor(() => expect((undo as HTMLButtonElement).disabled).toBe(true));
  });

  it("needs a reason before it undoes an entry", async () => {
    api.getLoanBalances.mockResolvedValue([balance({ outstanding: 200 })]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Koreksi catatan/ }));
    const dialog = await screen.findByRole("dialog");
    const save = within(dialog).getByRole("button", { name: "Simpan koreksi" });
    expect((save as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText(/Alasan koreksi/), { target: { value: "salah ketik jumlah" } });
    fireEvent.click(save);
    await waitFor(() => expect(api.reverseLoan).toHaveBeenCalledWith("loan-1", "salah ketik jumlah"));
  });

  // Someone who may only read can still take the month to the SPBE meeting.
  it("downloads the month's statement, built from the history up to the month's end", async () => {
    held.permissions = new Set<string>([PERMISSIONS.CYLINDER_LOANS_VIEW]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Rekap bulanan/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Bulan"), { target: { value: "2026-12" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Unduh Excel" }));

    await waitFor(() => expect(exportExcel).toHaveBeenCalledTimes(1));
    expect(api.getLoanEntriesThrough).toHaveBeenCalledWith("2026-12-31");
    const [filename, , , lines] = exportExcel.mock.calls[0];
    expect(filename).toBe("pinjaman-tabung-2026-12");
    expect(lines.map((l: { kind: string }) => l.kind)).toEqual(["opening", "entry", "closing"]);
  });

  it("refuses a statement when the history was cut short, instead of printing a wrong balance", async () => {
    api.getLoanEntriesThrough.mockResolvedValue({ entries: [entry()], truncated: true });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Rekap bulanan/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Bulan"), { target: { value: "2026-12" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Unduh Excel" }));

    expect(await screen.findByText("Rekap gagal dibuat")).toBeTruthy();
    expect(exportExcel).not.toHaveBeenCalled();
  });
});
