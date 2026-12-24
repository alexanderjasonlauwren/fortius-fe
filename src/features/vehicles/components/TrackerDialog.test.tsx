// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ addTracker: vi.fn(), removeTracker: vi.fn(), getTrackers: vi.fn() }));
vi.mock("../api/trackerApi", () => api);

import { ToastProvider } from "@/components/ui/toast";
import type { Tracker } from "../api/trackerApi";
import { TrackerDialog } from "./TrackerDialog";

const cabin: Tracker = { id: "t1", vehicle_id: "v1", plate_number: "H 1", kind: "phone", name: "HP kabin" };

const open = (props: Partial<React.ComponentProps<typeof TrackerDialog>> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <TrackerDialog truck={{ id: "v1", plat: "H 1" }} trackers={[]} failed={false} canEdit onClose={() => {}} {...props} />
      </ToastProvider>
    </QueryClientProvider>,
  );
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const add = () => {
  fireEvent.change(screen.getByLabelText(/Nama pelacak/), { target: { value: " HP kabin " } });
  press("Tambah pelacak");
};

beforeEach(() => {
  api.addTracker.mockReset().mockResolvedValue({ ...cabin, token: "2-rahasia" });
  api.removeTracker.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

describe("TrackerDialog", () => {
  it("shows a new phone's code once, with how to install it", async () => {
    open();
    add();
    expect(await screen.findByText("Kode QR pengaturan pelacak")).toBeTruthy();
    expect(api.addTracker.mock.calls[0][0]).toEqual({ vehicle_id: "v1", kind: "phone", name: "HP kabin" });
    expect(document.body.textContent).toContain("2-rahasia");
    press("Sudah dipasang");
    expect(document.body.textContent).not.toContain("2-rahasia");
  });

  it("gives a GPS unit the address its server forwards to", async () => {
    api.addTracker.mockResolvedValue({ ...cabin, kind: "gps", token: "2-rahasia" });
    open();
    fireEvent.click(screen.getByRole("tab", { name: "Alat GPS" }));
    add();
    expect(await screen.findByText("Alamat penerusan")).toBeTruthy();
    expect(api.addTracker.mock.calls[0][0].kind).toBe("gps");
    expect(document.body.textContent).toContain("id=2-rahasia&lat={latitude}");
  });

  it("will not add one without a name", () => {
    open();
    press("Tambah pelacak");
    expect(screen.getByText("Nama pelacak wajib diisi.")).toBeTruthy();
    expect(api.addTracker).not.toHaveBeenCalled();
  });

  it("asks before removing one", async () => {
    open({ trackers: [{ ...cabin, last_seen_at: new Date().toISOString(), battery_pct: 62 }] });
    expect(document.body.textContent).toContain("Terakhir mengirim baru saja, baterai 62%");
    press("Hapus pelacak HP kabin");
    expect(api.removeTracker).not.toHaveBeenCalled();
    press("Hapus");
    await vi.waitFor(() => expect(api.removeTracker.mock.calls[0][0]).toBe("t1"));
  });

  it("lets someone who cannot edit trucks look only", () => {
    open({ canEdit: false, trackers: [cabin] });
    expect(document.body.textContent).toContain("Belum pernah mengirim");
    expect(screen.queryByRole("button", { name: "Tambah pelacak" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Hapus pelacak HP kabin" })).toBeNull();
  });

  it("does not call a failed list an empty one", () => {
    open({ failed: true, trackers: undefined });
    expect(screen.getByRole("alert").textContent).toContain("tidak bisa dimuat");
    expect(document.body.textContent).not.toContain("Belum ada pelacak");
  });
});
