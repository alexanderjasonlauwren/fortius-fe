export interface OutletTargetLine {
  productId: string;
  kode: string;
  nama: string;
  /** Zero is a decision: nothing is due this month. */
  jumlah: number;
}

export interface OutletTargetInput {
  outletId: string;
  /** YYYY-MM. */
  month: string;
  /** Products left out keep whatever they had; they are not removed. */
  lines: { productId: string; jumlah: number }[];
}

export interface OutletTargetApi {
  getOutletTargets(outletId: string, month: string): Promise<OutletTargetLine[]>;
  saveOutletTargets(input: OutletTargetInput): Promise<void>;
}
