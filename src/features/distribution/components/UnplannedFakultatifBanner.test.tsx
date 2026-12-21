// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UnplannedFakultatifDay } from "../types";

const perms = vi.hoisted(() => ({ allow: new Set<string>(["distribution.create.distribution_orders", "distribution.approve.distribution_orders"]) }));
vi.mock("@/features/rbac/components/CanAccess", () => ({
  CanAccess: ({ permission, children }: { permission: string; children: React.ReactNode }) =>
    perms.allow.has(permission) ? <>{children}</> : null,
}));

import { UnplannedFakultatifBanner } from "./UnplannedFakultatifBanner";

afterEach(cleanup);

const futureDay: UnplannedFakultatifDay = {
  date: "2026-12-12",
  batchId: "batch-1",
  agreementId: "sa-fak",
  agreementNumber: "SIM3LON-202612-FAK",
  productId: "prod-1",
  productName: "LPG 3 Kg",
  totalQty: 560,
  outletCount: 12,
  isPast: false,
  rows: [],
};

const pastDay: UnplannedFakultatifDay = {
  ...futureDay,
  date: "2026-12-11",
  isPast: true,
};

describe("UnplannedFakultatifBanner", () => {
  it("renders nothing when there are no unplanned Fakultatif days", () => {
    const { container } = render(
      <UnplannedFakultatifBanner
        days={[]}
        isCreating={false}
        onCreatePlan={vi.fn()}
        onRecordLate={vi.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("offers direct plan creation for today/future days and late recording for past days", () => {
    const onCreate = vi.fn();
    const onLate = vi.fn();

    render(
      <UnplannedFakultatifBanner
        days={[pastDay, futureDay]}
        isCreating={false}
        onCreatePlan={onCreate}
        onRecordLate={onLate}
      />,
    );

    expect(screen.getByText(/Alokasi Fakultatif SIM3LON tersedia/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Buat rencana Fakultatif/ }));
    expect(onCreate).toHaveBeenCalledWith(futureDay);

    fireEvent.click(screen.getByRole("button", { name: /Catat susulan Fakultatif/ }));
    expect(onLate).toHaveBeenCalledWith(pastDay);
  });
});
