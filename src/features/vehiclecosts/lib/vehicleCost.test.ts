import { describe, expect, it } from "vitest";
import type { ExpenseCategoryView } from "@/features/expensecategories/api/contract";
import {
  answersTo, describeVehicleCost, NO_VEHICLE_COST, odometerHint, questionForAccount, questionForCategory,
  vehicleCostProblems, vehicleCostWire,
} from "./vehicleCost";

const category = (code: string, accountId: string, vehicleRule: ExpenseCategoryView["vehicleRule"], status = "atv") =>
  ({ code, name: code, accountId, vehicleRule, status }) as ExpenseCategoryView;

const CATEGORIES = [
  category("fuel", "ops", "required"), category("toll", "ops", "optional"), category("logistics", "ops", "none"),
  category("maintenance", "repair", "required"), category("tyres", "repair", "required", "ina"),
  category("office", "office", "none"), category("other", "office", "none"),
];
const TRUCK = { ...NO_VEHICLE_COST, vehicleId: "t-1", litres: 45, odometerKm: 120_500 };

describe("what a cost line is asked", () => {
  it("takes the category from an account that has one, retired ones aside", () => {
    const question = questionForAccount(CATEGORIES, "repair", "");
    expect(question).toMatchObject({ choices: [], rule: "required", asksLitres: false });
    expect(vehicleCostProblems(question, NO_VEHICLE_COST)).toEqual({ vehicle_id: "Pilih truk" });
    expect(vehicleCostProblems(question, TRUCK)).toEqual({});
  });

  it("asks which cost it is on a shared account, then applies that cost's rule", () => {
    const open = questionForAccount(CATEGORIES, "ops", "");
    expect(open.choices.map((c) => c.code)).toEqual(["fuel", "toll", "logistics"]);
    expect(vehicleCostProblems(open, TRUCK)).toEqual({ expense_category: "Pilih jenis biaya" });
    const problems = (code: string) => vehicleCostProblems(questionForAccount(CATEGORIES, "ops", code), NO_VEHICLE_COST);
    expect(problems("fuel")).toEqual({ vehicle_id: "Pilih truk" });
    expect(problems("toll")).toEqual({});
    expect(problems("logistics")).toEqual({});
  });

  it("asks nothing where no truck cost is involved", () => {
    for (const account of ["", "office", "elsewhere"]) {
      expect(questionForAccount(CATEGORIES, account, "")).toMatchObject({ choices: [], rule: "none" });
    }
  });

  it("asks for litres on BBM only", () => {
    expect(CATEGORIES.filter((c) => questionForCategory(c).asksLitres).map((c) => c.code)).toEqual(["fuel"]);
  });

  it("does not hold up a refund", () => {
    expect(vehicleCostProblems(questionForAccount(CATEGORIES, "ops", ""), NO_VEHICLE_COST, true)).toEqual({});
  });
});

describe("what is sent", () => {
  it("drops answers to questions no longer asked", () => {
    const answers = { ...TRUCK, expenseCategory: "fuel" };
    expect(answersTo(questionForAccount(CATEGORIES, "ops", "fuel"), answers)).toEqual(answers);
    expect(answersTo(questionForAccount(CATEGORIES, "repair", "fuel"), answers)).toEqual({ ...answers, expenseCategory: "", litres: 0 });
    expect(answersTo(questionForAccount(CATEGORIES, "office", ""), answers)).toEqual(NO_VEHICLE_COST);
  });

  it("sends no litres or odometer without a truck, and no zeros", () => {
    expect(vehicleCostWire({ ...TRUCK, vehicleId: "" })).toEqual({});
    expect(vehicleCostWire({ ...TRUCK, litres: 0 })).toEqual({ vehicle_id: "t-1", odometer_km: 120_500 });
  });
});

describe("reading it back", () => {
  it("warns about an odometer lower than the last one", () => {
    const truck = { id: "t-1", plateNumber: "H 1", lastOdometerKm: 120_500 };
    expect(odometerHint(truck, 12_400)?.warning).toBe(true);
    expect(odometerHint(truck, 120_900)?.warning).toBe(false);
    expect(odometerHint(truck, 0)?.warning).toBe(false);
    expect(odometerHint({ id: "t-2", plateNumber: "H 2" }, 5)).toBeUndefined();
  });

  it("describes only what was filled in", () => {
    expect(describeVehicleCost({})).toBe("");
    expect(describeVehicleCost({ vehiclePlate: "H 1234 AB" })).toBe("H 1234 AB");
    expect(describeVehicleCost({ vehiclePlate: "H 1234 AB", litres: 45, odometerKm: 0 })).toBe("H 1234 AB · 45 liter · odometer 0 km");
  });
});
