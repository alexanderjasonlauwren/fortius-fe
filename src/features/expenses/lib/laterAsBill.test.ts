import { describe, expect, it } from "vitest";
import type { ExpenseCategoryView } from "@/features/expensecategories/api/contract";
import { NO_VEHICLE_COST } from "@/features/vehiclecosts/lib/vehicleCost";
import { laterAsBill, type ExpenseFormState } from "./laterAsBill";

const category = (code: string, accountId: string, name: string, vehicleRule: ExpenseCategoryView["vehicleRule"] = "none") =>
  ({ code, accountId, name, status: "atv", vehicleRule } as ExpenseCategoryView);

describe("an unpaid expense as a vendor bill", () => {
  it("puts each cost on its category's account, carrying the nota and the terms", () => {
    const form: ExpenseFormState = {
      incurredAt: "2026-10-14", payMode: "later", bankAccountId: "", supplierId: "v-1", payeeName: "",
      receiptNumber: "BK-77", description: "Servis truk", dueDate: "2026-10-28",
      lines: [
        { key: 1, category: "maintenance", description: "Ganti oli", amount: 350_000, vehicle: NO_VEHICLE_COST },
        { key: 2, category: "office", description: " ", amount: 40_000, vehicle: NO_VEHICLE_COST },
      ],
    };
    const bill = laterAsBill(form, [category("maintenance", "acc-5-3300", "Perawatan"), category("office", "acc-5-4200", "ATK")], "br-1");
    expect(bill).toMatchObject({
      supplierId: "v-1", date: "2026-10-14", dueDate: "2026-10-28", vendorInvoiceNumber: "BK-77", branchId: "br-1",
      notes: "Servis truk",
    });
    expect(bill.lines).toMatchObject([
      { accountId: "acc-5-3300", description: "Ganti oli", quantity: 1, unitCost: 350_000 },
      // A line with no description of its own reads as its category.
      { accountId: "acc-5-4200", description: "ATK", quantity: 1, unitCost: 40_000 },
    ]);
  });

  it("keeps the truck, and says which cost it was where categories share the account", () => {
    const truck = { ...NO_VEHICLE_COST, vehicleId: "t-1", litres: 45, odometerKm: 120_500 };
    const form = {
      incurredAt: "2026-12-24", payMode: "later", supplierId: "v-1", description: "", dueDate: "2026-12-24",
      lines: [
        { key: 1, category: "fuel", description: "", amount: 300_000, vehicle: truck },
        { key: 2, category: "maintenance", description: "", amount: 90_000, vehicle: truck },
      ],
    } as unknown as ExpenseFormState;
    const bill = laterAsBill(form, [
      category("fuel", "ops", "BBM", "required"), category("toll", "ops", "Tol", "optional"),
      category("maintenance", "repair", "Perawatan", "required"),
    ]);
    expect(bill.lines).toMatchObject([
      { accountId: "ops", expenseCategory: "fuel", vehicleId: "t-1", litres: 45, odometerKm: 120_500 },
      { accountId: "repair", expenseCategory: "", vehicleId: "t-1", litres: 0, odometerKm: 120_500 },
    ]);
  });
});
