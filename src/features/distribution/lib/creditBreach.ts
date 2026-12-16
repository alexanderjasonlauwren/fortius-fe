import { ApiError } from "@/lib/api";

/** The outlet a CREDIT_LIMIT_BREACHED refusal names. */
export interface CreditBreach {
  outletId: string;
  outletName: string;
  reason: string;
}

/**
 * The breach a dispatch refusal carries, or undefined for any other refusal
 * ("the run has already left", "no stops", a suspended outlet), which has no
 * override path. Read from the code and its details, never the message.
 */
export function creditBreachOf(error: unknown): CreditBreach | undefined {
  if (!(error instanceof ApiError) || error.code !== "CREDIT_LIMIT_BREACHED") return undefined;
  const details = (error.details ?? {}) as { outlet_id?: unknown; outlet_name?: unknown; reason?: unknown };
  if (typeof details.outlet_id !== "string" || details.outlet_id === "") return undefined;
  return {
    outletId: details.outlet_id,
    outletName: typeof details.outlet_name === "string" ? details.outlet_name : "",
    reason: typeof details.reason === "string" ? details.reason : error.message,
  };
}

/** The open rit blocking another dispatch of the same truck or driver. */
export interface BusyCrewBlock {
  tripId: string;
  tripNo: number;
  orderNumber: string;
  deliveryDate: string;
  message: string;
}

export function busyCrewOf(error: unknown): BusyCrewBlock | undefined {
  if (!(error instanceof ApiError)) return undefined;
  if (error.code !== "VEHICLE_STILL_OUT" && error.code !== "DRIVER_STILL_OUT") return undefined;
  const details = (error.details ?? {}) as {
    blocking_trip_id?: unknown;
    blocking_trip_no?: unknown;
    blocking_order_number?: unknown;
    delivery_date?: unknown;
  };
  if (typeof details.blocking_trip_id !== "string" || details.blocking_trip_id === "") return undefined;
  return {
    tripId: details.blocking_trip_id,
    tripNo: typeof details.blocking_trip_no === "number" ? details.blocking_trip_no : 1,
    orderNumber: typeof details.blocking_order_number === "string" ? details.blocking_order_number : "",
    deliveryDate: typeof details.delivery_date === "string" ? details.delivery_date : "",
    message: error.message,
  };
}
