/**
 * What every outlet adapter must provide.
 *
 * The domain shape screens read; the HTTP adapter maps the wire onto it.
 *
 * **Adapters return domain types.** The wire shape never escapes the HTTP
 * adapter — mapping there keeps every component unaware of the wire.
 */
import type { OutletEntity, OutletStatus } from "@/types/domain";

/**
 * An outlet with the figures the screens put beside it, from
 * `GET /outlets/statistics`.
 */
export interface OutletView extends OutletEntity {
  /** Cylinders delivered to this outlet in the current month. */
  terpakaiBulanIni: number;
  /** The part of those that counts against a target: products that have one. */
  kuotaTerpakai: number;
  sisaKuota: number;
  /** Invoices still owed on. */
  tagihanTertunda: number;
  /** What the outlet owes, from the outlet itself: known without the above. */
  nilaiTertunda: number;
  pengirimanTerakhir?: string;
  /**
   * False when the figures could not be read. The screens then hide them: a
   * zero would say this outlet owes nothing, which a planner acts on.
   */
  statistikTersedia: boolean;
}

export interface OutletFilters {
  search?: string;
  status?: OutletStatus | "Semua";
  kecamatan?: string;
}

export interface OutletApi {
  getOutletList(filters?: OutletFilters): Promise<OutletView[]>;
  getOutletDetail(id: string): Promise<OutletView>;
  createOrUpdateOutlet(input: Partial<OutletEntity> & { id?: string }): Promise<OutletView>;
  removeOutlet(id: string): Promise<void>;
  /**
   * The districts this tenant actually delivers to, for the list's filter.
   *
   * Derived from the outlets rather than from a master list, for the same
   * reason `getSupplierOptions` is: the backend has no district table, and
   * inventing one to populate a dropdown would be a table nobody maintains.
   */
  getKecamatanOptions(): Promise<string[]>;
  exportOutlet(): Promise<number>;
}
