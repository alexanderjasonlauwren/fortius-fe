import { describe, expect, it } from "vitest";
import { changedTargets, targetRows } from "./targetLines";

const products = [{ id: "p3", nama: "LPG 3 kg" }, { id: "p12", nama: "LPG 12 kg" }];

describe("targetRows", () => {
  it("leaves a product nobody planned blank rather than zero", () => {
    expect(targetRows(products, [{ productId: "p3", kode: "3", nama: "LPG 3 kg", jumlah: 0 }])).toEqual([
      { productId: "p3", nama: "LPG 3 kg", jumlah: "0" },
      { productId: "p12", nama: "LPG 12 kg", jumlah: "" },
    ]);
  });
  it("keeps a retired product that still has a target", () => {
    const rows = targetRows(products, [{ productId: "old", kode: "O", nama: "Lama", jumlah: 5 }]);
    expect(rows).toHaveLength(3);
    expect(rows[2]).toEqual({ productId: "old", nama: "Lama", jumlah: "5" });
  });
});

describe("changedTargets", () => {
  const before = [
    { productId: "p3", nama: "", jumlah: "400" },
    { productId: "p12", nama: "", jumlah: "" },
  ];
  it("sends nothing for untouched rows", () => {
    expect(changedTargets(before, before)).toEqual([]);
  });
  it("sends a wiped figure as zero, since leaving it out would keep the old one", () => {
    expect(changedTargets(before, [{ ...before[0], jumlah: "" }, before[1]])).toEqual([{ productId: "p3", jumlah: 0 }]);
  });
  it("sends a zero typed into an unplanned product", () => {
    expect(changedTargets(before, [before[0], { ...before[1], jumlah: "0" }])).toEqual([{ productId: "p12", jumlah: 0 }]);
  });
});
