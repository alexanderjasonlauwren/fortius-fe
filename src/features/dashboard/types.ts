export interface KpiSummary {
  dailyDistributed: number;
  dailyTarget: number;
  monthlyQuotaRemaining: number;
  monthlyQuotaTotal: number;
  /** The month's Acuan Base SA total; `null` when no PDF was uploaded. */
  monthlyTarget: number | null;
  /** That target less what was distributed; negative once delivery passes it. */
  monthlyTargetRemaining: number | null;
  activeOutlet: number;
  totalOutlet: number;
  /** Receipts awaiting verification; null for a role that may not read payments. */
  pendingPayments: number | null;
  pendingPaymentValue: number | null;
  /** Yesterday's realised tonnage, for the day-on-day comparison. */
  previousDayDistributed: number;
  openOrders: number;
  /** Tabung still owed to the SPBE; null for a role that may not read the tally. */
  cylinderLoans: { outstanding: number; openSince: string | null; daysOpen: number } | null;
  lateDeliveries: number;
}

export interface MonthlyChartPoint {
  week: string;
  target: number;
  realisasi: number;
}

export interface OutletShare {
  name: string;
  value: number;
  percentage: number;
}

export type ActivityStatus =
  | "Selesai"
  | "Dalam Pengiriman"
  | "Loading"
  | "Pending";

export interface RecentActivity {
  id: string;
  tanggal: string;
  outlet: string;
  driver: string;
  jumlahUnit: number;
  status: ActivityStatus;
}

/* ── dispatch rail ──────────────────────────────────────────────────────── */

export type StopStage = "Antrian" | "Proses" | "Selesai" | "Tertunda";

/** One drop on a truck's day, positioned by its planned time. */
export interface DispatchStop {
  id: string;
  kode: string;
  outlet: string;
  kecamatan: string;
  /** Minutes from midnight — the rail positions stops on this. */
  startMinute: number;
  endMinute: number;
  target: number;
  realisasi: number;
  stage: StopStage;
}

/** One truck's lane across the working day. */
export interface DispatchLane {
  driverId: string;
  driver: string;
  plat: string;
  armada: string;
  kapasitas: number;
  muatan: number;
  status: string;
  stops: DispatchStop[];
}

export interface DispatchRail {
  /** Working-day bounds in minutes from midnight. */
  dayStart: number;
  dayEnd: number;
  nowMinute: number;
  lanes: DispatchLane[];
  /** Trucks with nothing assigned today. */
  idleDrivers: { id: string; nama: string; plat: string; status: string }[];
  /**
   * False when a stop's startMinute/endMinute are a layout device rather
   * than a real planned time -- no field for a stop's time of day exists
   * anywhere in the schema (`jamRencana` reads empty everywhere else for
   * the same reason). The rail still positions
   * stops left-to-right by their real visiting order in that case; it just
   * stops presenting that position as a clock.
   */
  hasSchedule: boolean;
}
