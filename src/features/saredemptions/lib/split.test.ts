import { describe, expect, it } from "vitest";
import { splitByQuantity } from "./split";

describe("splitByQuantity", () => {
  it("splits both November PDFs as the engine and the backend do: rounded, the last line takes the rest", () => {
    expect(splitByQuantity(29_656_216, [560, 360, 360, 360, 560, 360])).toEqual([
      6_487_297, 4_170_405, 4_170_405, 4_170_405, 6_487_297, 4_170_407,
    ]);
    expect(splitByQuantity(36_143_514, [560, 360, 360, 360, 560, 360, 560])).toEqual([
      6_487_297, 4_170_405, 4_170_405, 4_170_405, 6_487_297, 4_170_405, 6_487_300,
    ]);
  });

  it("rounds half a rupiah up and keeps cents on the last line", () => {
    expect(splitByQuantity(3, [1, 1])).toEqual([2, 1]);
    const odd = splitByQuantity(100.5, [1, 2]);
    expect(odd[0]).toBe(34);
    expect(odd[1]).toBeCloseTo(66.5, 2);
    expect(splitByQuantity(0, [1, 2])).toEqual([0, 0]);
  });
});
