import { describe, expect, it } from "vitest";
import { activityLabel } from "./activityLabel";

describe("activityLabel", () => {
  it("says what happened for a route a person uses every day", () => {
    expect(activityLabel("payments", "verify", "create")).toBe("Penerimaan kas diverifikasi");
    expect(activityLabel("distribution", "dispatch", "create")).toBe("Rit diberangkatkan");
  });

  it("names tabung loans and reminder settings in Indonesian", () => {
    expect(activityLabel("cylinder-loans", "cylinder-loans", "create")).toBe("Pinjaman tabung dicatat");
    expect(activityLabel("cylinder-loans", "reverse", "create")).toBe("Pinjaman tabung dikoreksi");
    expect(activityLabel("reminder-settings", "reminder-settings", "update")).toBe("Pengaturan pengingat diubah");
  });

  it("falls back to a plain subject and verb rather than nothing", () => {
    expect(activityLabel("outlets", "outlets", "update")).toBe("Data pangkalan diubah");
    expect(activityLabel("branches", "branches", "create")).toBe("Cabang ditambah");
    expect(activityLabel("geofence-rules", "geofence-rules", "delete")).toBe("Aturan pagar dihapus");
  });
});
