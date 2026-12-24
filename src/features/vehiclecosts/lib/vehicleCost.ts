/**
 * The truck part of a cost line, the same on an expense, a cash voucher, a
 * vendor bill and a bank statement line. The server decides (its own
 * internal/service/vehiclecost); this only knows which fields to show and
 * what is still missing before the form can be sent.
 */
import type { ExpenseCategoryView, VehicleRule } from "@/features/expensecategories/api/contract";
import { formatNumber } from "@/lib/format";

/** What the form holds. "" and 0 are "not filled in". */
export interface VehicleCost {
  /** Account lines only: which cost it was, where the account has several. */
  expenseCategory: string;
  vehicleId: string;
  litres: number;
  odometerKm: number;
}

export const NO_VEHICLE_COST: VehicleCost = { expenseCategory: "", vehicleId: "", litres: 0, odometerKm: 0 };

/** The same on a saved line. */
export interface VehicleCostView {
  expenseCategory?: string;
  expenseCategoryName?: string;
  vehicleId?: string;
  vehiclePlate?: string;
  litres?: number;
  odometerKm?: number;
}

export interface VehicleCostWire {
  expense_category?: string;
  expense_category_name?: string;
  vehicle_id?: string;
  vehicle_plate?: string;
  litres?: number;
  odometer_km?: number;
}

export interface Truck {
  id: string;
  plateNumber: string;
  lastOdometerKm?: number;
  lastOdometerOn?: string;
}

export function vehicleCostView(row: VehicleCostWire): VehicleCostView {
  return {
    expenseCategory: row.expense_category,
    expenseCategoryName: row.expense_category_name,
    vehicleId: row.vehicle_id,
    vehiclePlate: row.vehicle_plate,
    litres: row.litres,
    odometerKm: row.odometer_km,
  };
}

/** A saved line back in the form, to edit or duplicate. */
export function vehicleCostOf(view: VehicleCostView): VehicleCost {
  return {
    expenseCategory: view.expenseCategory ?? "",
    vehicleId: view.vehicleId ?? "",
    litres: view.litres ?? 0,
    odometerKm: view.odometerKm ?? 0,
  };
}

/** What is sent. Litres and odometer belong to a truck, so they go with it. */
export function vehicleCostWire(cost: Partial<VehicleCost>) {
  return {
    expense_category: cost.expenseCategory || undefined,
    vehicle_id: cost.vehicleId || undefined,
    litres: (cost.vehicleId && cost.litres) || undefined,
    odometer_km: (cost.vehicleId && cost.odometerKm) || undefined,
  };
}

export interface CostQuestion {
  /** The categories to choose from; empty when the account says which it is. */
  choices: ExpenseCategoryView[];
  category?: ExpenseCategoryView;
  rule: VehicleRule;
  asksLitres: boolean;
}

const NOTHING_TO_ASK: CostQuestion = { choices: [], rule: "none", asksLitres: false };

/** BBM is the one cost bought by the litre; its code is fixed at creation. */
const FUEL = "fuel";

export function questionForCategory(category: ExpenseCategoryView | undefined): CostQuestion {
  if (!category) return NOTHING_TO_ASK;
  return { choices: [], category, rule: category.vehicleRule, asksLitres: category.vehicleRule !== "none" && category.code === FUEL };
}

/** What an account line still has to say. Two office costs sharing an account
 *  are not asked about: only a truck's cost makes the difference matter. */
export function questionForAccount(categories: ExpenseCategoryView[], accountId: string, picked: string): CostQuestion {
  if (!accountId) return NOTHING_TO_ASK;
  const onAccount = categories.filter((c) => c.status === "atv" && c.accountId === accountId);
  if (onAccount.length === 1) return questionForCategory(onAccount[0]);
  if (onAccount.every((c) => c.vehicleRule === "none")) return NOTHING_TO_ASK;
  return { ...questionForCategory(onAccount.find((c) => c.code === picked)), choices: onAccount };
}

/** What is missing, by the server's own field names. Money coming back
 *  (`refund`) may leave all of it out. */
export function vehicleCostProblems(question: CostQuestion, cost: VehicleCost, refund = false): Record<string, string> {
  if (refund) return {};
  if (question.choices.length > 0 && !question.category) return { expense_category: "Pilih jenis biaya" };
  if (question.rule === "required" && !cost.vehicleId) return { vehicle_id: "Pilih truk" };
  return {};
}

/** Drops answers to questions no longer asked, so a truck picked for BBM does
 *  not go along when the line becomes an office cost. */
export function answersTo(question: CostQuestion, cost: VehicleCost): VehicleCost {
  return {
    expenseCategory: question.choices.length > 0 ? question.category?.code ?? "" : "",
    vehicleId: question.rule === "none" ? "" : cost.vehicleId,
    litres: question.asksLitres ? cost.litres : 0,
    odometerKm: question.rule === "none" ? 0 : cost.odometerKm,
  };
}

/** The last reading, as a hint; a warning when the new one is lower. It never
 *  stops the form: the mistake may be in the earlier one. */
export function odometerHint(truck: Truck | undefined, odometerKm: number): { text: string; warning: boolean } | undefined {
  if (truck?.lastOdometerKm === undefined) return undefined;
  const last = `${formatNumber(truck.lastOdometerKm)} km`;
  return odometerKm > 0 && odometerKm < truck.lastOdometerKm
    ? { text: `Lebih kecil dari catatan terakhir (${last}). Periksa lagi angkanya.`, warning: true }
    : { text: `Terakhir ${last}`, warning: false };
}

/** One line for a saved cost: "H 1234 AB · 45,5 liter · 120.500 km". */
export function describeVehicleCost(view: VehicleCostView): string {
  return [
    view.vehiclePlate,
    view.litres ? `${formatNumber(view.litres, { maximumFractionDigits: 2 })} liter` : undefined,
    view.odometerKm !== undefined ? `odometer ${formatNumber(view.odometerKm)} km` : undefined,
  ].filter(Boolean).join(" · ");
}
