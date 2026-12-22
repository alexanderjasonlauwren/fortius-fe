import type { SAOutletPlanRow } from "../types";

export type SourcePlanStatus = "ready" | "no_source" | "uncovered_date" | "empty_day" | "incomplete";
export type SourceKind = "normal" | "fakultatif";
export interface SourcePlanReview {
  status: SourcePlanStatus;
  sourceKind?: SourceKind;
  batchId?: string;
  branchId?: string;
  productId?: string;
  periodMonth?: string;
  date: string;
  rows: SAOutletPlanRow[];
  unresolvedRegistrationCodes: string[];
  reason?: string;
}
export interface SourcePlanReviewApi {
  getSourcePlanReview(saId: string, date: string): Promise<SourcePlanReview>;
}

export function sourcePlanMessage(review: SourcePlanReview): string {
  const isFak = review.sourceKind === "fakultatif";
  switch (review.status) {
    case "ready":
      return isFak
        ? `${review.rows.length} pangkalan memiliki alokasi Fakultatif SIM3LON untuk tanggal ini.`
        : `${review.rows.length} pangkalan memiliki alokasi SIM3LON untuk tanggal ini.`;
    case "no_source":
      return "SA ini belum memiliki sumber SIM3LON. Sinkronkan atau unggah sumber terlebih dahulu.";
    // Each says what to do next (Round 1 G1: the dispatcher met a refusal
    // with no way forward).
    case "uncovered_date":
      if (review.reason === "aggregate_fakultatif_has_no_daily_schedule") {
        return "Tarikan SIM3LON yang tersimpan belum memuat jadwal harian Fakultatif. Tekan Sinkronkan SIM3LON agar jadwal Fakultatif terbaru terbaca.";
      }
      if (review.reason === "historical_external_actual") {
        return review.rows.length > 0
          ? "Tanggal ini sudah lewat dan belum ada rencananya. Bila tabungnya sudah dikirim, pengirimannya dicatat lewat Catat susulan oleh manajer."
          : "Tanggal ini sudah lewat. Bila sudah ada rencananya, buka rencana itu dan tekan Catat susulan di sana.";
      }
      return "Tanggal ini tidak ada di data SIM3LON yang terakhir ditarik. Tarik data terbaru lewat Sinkronkan SIM3LON, lalu coba lagi.";
    case "empty_day":
      return isFak
        ? "Tidak ada alokasi Fakultatif SIM3LON untuk tanggal ini. Tarik ulang setelah SIM3LON mengisi jadwal Fakultatif, atau pilih tanggal lain."
        : "SIM3LON belum mencatat penebusan untuk tanggal ini. Tarik ulang data setelah pangkalan menebus, atau pilih tanggal lain.";
    case "incomplete":
      return "Alokasi belum lengkap atau pemetaan pangkalan tidak cocok. Perbaiki sumber sebelum mengisi rencana.";
  }
}
