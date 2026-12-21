import { beforeEach, describe, expect, it, vi } from "vitest";

const getList = vi.fn();
const getOne = vi.fn();
const send = vi.fn();
const getAllPages = vi.fn();
vi.mock("@/lib/api", () => ({
  getList: (...args: unknown[]) => getList(...args),
  getAllPages: (...args: unknown[]) => getAllPages(...args),
  getOne: (...args: unknown[]) => getOne(...args),
  send: (...args: unknown[]) => send(...args),
}));

const { cylinderLoanApiHttp } = await import("./cylinderLoanApi.http");

const SUPPLIER = "22222222-2222-4222-8222-222222222222";
const PRODUCT = "33333333-3333-4333-8333-333333333333";

function loanWire(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    event_type: "borrow",
    quantity: 200,
    event_date: "2026-12-15",
    supplier_id: SUPPLIER,
    supplier_name: "SPBE Salatiga",
    product_id: PRODUCT,
    product_name: "LPG 3 kg",
    reversed: false,
    recorded_late: false,
    created_at: "2026-12-15T08:00:00+07:00",
    ...overrides,
  };
}

beforeEach(() => {
  getList.mockReset();
  getOne.mockReset();
  send.mockReset();
});

describe("getBalances", () => {
  it("maps what is still out, per supplier and product", async () => {
    getOne.mockResolvedValue([{
      supplier_id: SUPPLIER, supplier_name: "SPBE Salatiga", product_id: PRODUCT, product_name: "LPG 3 kg",
      outstanding: 50, open_since: "2026-12-13", days_open: 2,
    }]);
    const [b] = await cylinderLoanApiHttp.getBalances();
    expect(getOne).toHaveBeenCalledWith("/cylinder-loans/balances");
    expect(b).toEqual({
      supplierId: SUPPLIER, supplierName: "SPBE Salatiga", productId: PRODUCT, productName: "LPG 3 kg",
      outstanding: 50, openSince: "2026-12-13", daysOpen: 2,
    });
  });

  it("reads an empty answer as nothing out", async () => {
    getOne.mockResolvedValue(null);
    expect(await cylinderLoanApiHttp.getBalances()).toEqual([]);
  });
});

describe("getEntries", () => {
  it("asks for the newest day first and maps the flags", async () => {
    getList.mockResolvedValue({
      items: [loanWire({ reversed: true, recorded_late: true, recorded_by: "Operator", notes: "dobel" })],
      pagination: { page: 2, page_size: 20, has_next: true, has_prev: true },
    });
    const result = await cylinderLoanApiHttp.getEntries(2);
    expect(getList).toHaveBeenCalledWith("/cylinder-loans", {
      page: 2, pageSize: 20, sort: [{ field: "event_date", direction: "desc" }],
    });
    expect(result.hasNext).toBe(true);
    expect(result.page).toBe(2);
    expect(result.items[0]).toMatchObject({
      eventType: "borrow", quantity: 200, reversed: true, recordedLate: true, recordedBy: "Operator", notes: "dobel",
    });
  });
});

describe("recordLoan", () => {
  it("sends the wire names and leaves a blank note out", async () => {
    send.mockResolvedValue(loanWire());
    await cylinderLoanApiHttp.recordLoan({
      supplierId: SUPPLIER, productId: PRODUCT, kind: "return", quantity: 150, eventDate: "2026-12-14", notes: "   ",
    });
    expect(send).toHaveBeenCalledWith("post", "/cylinder-loans", {
      supplier_id: SUPPLIER, product_id: PRODUCT, kind: "return", quantity: 150, event_date: "2026-12-14", notes: undefined,
    });
  });
});

describe("reverseLoan", () => {
  it("posts the reason to the entry's own reverse route", async () => {
    send.mockResolvedValue(loanWire({ event_type: "reversal", reversal_of_id: "abc" }));
    const entry = await cylinderLoanApiHttp.reverseLoan("abc", "salah ketik");
    expect(send).toHaveBeenCalledWith("post", "/cylinder-loans/abc/reverse", { reason: "salah ketik" });
    expect(entry.reversalOfId).toBe("abc");
  });
});

describe("history for the monthly statement", () => {
  it("asks for everything dated on or before the month's end, oldest first", async () => {
    getAllPages.mockResolvedValue({ items: [loanWire()], truncated: false });
    const { entries, truncated } = await cylinderLoanApiHttp.getEntriesThrough("2026-12-31");

    expect(getAllPages).toHaveBeenCalledWith(
      "/cylinder-loans",
      { sort: [{ field: "event_date", direction: "asc" }], filters: [{ field: "date", operator: "lte", value: "2026-12-31" }] },
      { maxPages: 50 },
    );
    expect(entries).toHaveLength(1);
    expect(truncated).toBe(false);
  });

  it("reports a walk that stopped short, so the caller can refuse a wrong balance", async () => {
    getAllPages.mockResolvedValue({ items: [loanWire()], truncated: true });
    expect((await cylinderLoanApiHttp.getEntriesThrough("2026-12-31")).truncated).toBe(true);
  });
});

