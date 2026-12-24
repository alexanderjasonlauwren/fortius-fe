/** The trucks a cost can be recorded for, under the permission to read
 *  expense categories: finance records these costs without a fleet grant. */
import { getOne } from "@/lib/api";
import type { Truck } from "@/features/vehiclecosts/lib/vehicleCost";

interface TruckResponse {
  id: string;
  plate_number: string;
  last_odometer_km?: number;
  last_odometer_on?: string;
}

export async function getCostTrucks(): Promise<Truck[]> {
  const rows = await getOne<TruckResponse[] | null>("/expense-categories/trucks");
  return (rows ?? []).map((row) => ({
    id: row.id,
    plateNumber: row.plate_number,
    lastOdometerKm: row.last_odometer_km,
    lastOdometerOn: row.last_odometer_on,
  }));
}
