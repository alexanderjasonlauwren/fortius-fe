import { describe, expect, it } from "vitest";
import { offDayName } from "./workingDay";

describe("offDayName", () => {
  const seninSabtu = [1, 2, 3, 4, 5, 6];
  it("names a day the agency does not work", () => {
    expect(offDayName("2026-12-27", seninSabtu)).toBe("Minggu");
  });
  it("says nothing for a working day, an empty date or an unset week", () => {
    expect(offDayName("2026-12-26", seninSabtu)).toBeNull();
    expect(offDayName("", seninSabtu)).toBeNull();
    expect(offDayName("2026-12-27", [])).toBeNull();
    expect(offDayName("2026-12-27", undefined)).toBeNull();
  });
});
