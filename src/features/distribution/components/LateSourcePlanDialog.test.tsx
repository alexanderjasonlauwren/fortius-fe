// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LateSourcePlanDialog } from "./LateSourcePlanDialog";

afterEach(cleanup);

const day = {
  date: "2026-12-01", batchId: "batch-1", agreementNumber: "SA-BASE", totalQty: 60,
  rows: [{ outletId: "o1", outlet: "ELIYA", productId: "p1", productName: "LPG", jumlah: 60 }],
};

function record(sourceKind: "normal" | "fakultatif") {
  const onRecord = vi.fn();
  render(
    <LateSourcePlanDialog day={day} sourceKind={sourceKind} drivers={[{ id: "d", label: "Budi" }]}
      vehicles={[{ id: "v", label: "H 1234 AB" }]} kernets={[]} isSaving={false} onRecord={onRecord} onClose={vi.fn()} />,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Alasan" }), { target: { value: "lupa dibuatkan rencana" } });
  fireEvent.click(screen.getByRole("button", { name: /Catat 60/ }));
  return { onRecord, text: document.body.textContent ?? "" };
}

describe("Catat susulan hari tanpa rencana", () => {
  // The server records a Normal day as well as a Fakultatif one.
  it("records a Normal day as Normal, without calling it Fakultatif", () => {
    const { onRecord, text } = record("normal");
    expect(onRecord).toHaveBeenCalledWith(expect.objectContaining({ sourceKind: "normal", batchId: "batch-1", tanggal: "2026-12-01" }));
    expect(text).not.toContain("Fakultatif");
  });

  it("keeps the Fakultatif wording and account for a Fakultatif day", () => {
    const { onRecord, text } = record("fakultatif");
    expect(onRecord).toHaveBeenCalledWith(expect.objectContaining({ sourceKind: "fakultatif" }));
    expect(text).not.toContain("411.04");
  });
});
