import type {
  NotifChannel,
  NotificationSettings,
  OutsideChannel,
  ReminderRule,
  ReminderRuleKey,
} from "@/types/domain";
import { outletLabel } from "@/lib/lexicon";

export type { NotifChannel, NotificationSettings, OutsideChannel, ReminderRule, ReminderRuleKey };

export type NotificationType = "Pengingat" | "Alert" | "Sistem";

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  /** ISO datetime — formatted relative to now at the point of display. */
  timestamp: string;
  isRead: boolean;
  /** Where "Buka" takes the reader. */
  href?: string;
  /** The rule that raised it, so the reader can go and change it. */
  rule?: ReminderRuleKey;
}

/** Describes each rule for the settings panel: what it watches and its unit. */
export interface RuleMeta {
  key: ReminderRuleKey;
  label: string;
  description: string;
  /** Label for the threshold field; omit when the rule has no threshold. */
  ambangLabel?: string;
  ambangSatuan?: string;
  ambangMin?: number;
  ambangMax?: number;
  /**
   * Who hears of it when no role is picked, if that is not simply everyone who
   * may read the subject (a rule many people may read but few should be told).
   */
  penerimaBawaan?: string;
}

export const RULE_META: RuleMeta[] = [
  {
    key: "saExpiry",
    label: "SA mendekati kedaluwarsa",
    description:
      "Kuota yang tidak dijadwalkan akan hangus saat periode SA berakhir.",
    ambangLabel: "Peringatkan sebelum berakhir",
    ambangSatuan: "hari",
    ambangMin: 1,
    ambangMax: 30,
  },
  {
    key: "quotaLow",
    label: "Kuota SA hampir habis",
    description: "Sisa alokasi cabang bulan ini, menurut penyaluran SIM3LON, tinggal sedikit.",
    ambangLabel: "Ingatkan saat sisa kuota tinggal",
    ambangSatuan: "% dari alokasi bulan ini",
    ambangMin: 1,
    ambangMax: 50,
  },
  {
    key: "stockLow",
    label: "Stok di bawah minimum",
    description: "Stok gudang turun di bawah ambang yang ditetapkan produk.",
    ambangLabel: "Ingatkan bila di bawah",
    ambangSatuan: "% dari stok minimum",
    ambangMin: 10,
    ambangMax: 200,
  },
  {
    key: "paymentPending",
    label: "Pembayaran menunggu verifikasi",
    description: "Penerimaan pembayaran yang belum diverifikasi tim keuangan.",
    ambangLabel: "Ingatkan setelah",
    ambangSatuan: "hari",
    ambangMin: 1,
    ambangMax: 14,
  },
  {
    key: "deliveryDelay",
    label: "Keterlambatan pengiriman",
    description:
      "Rit belum berangkat sesuai jadwal, atau pemberhentian yang selesai masih kurang dari perkiraan.",
    ambangLabel: "Toleransi keterlambatan",
    ambangSatuan: "menit",
    ambangMin: 15,
    ambangMax: 240,
    penerimaBawaan: "Admin, manajer operasional, dan dispatcher. Sopir tidak diberi tahu kecuali perannya dipilih.",
  },
  {
    key: "planUnconfirmed",
    label: "Rencana besok belum dikonfirmasi",
    description: "Armada tidak dapat berangkat sebelum rencana dikonfirmasi.",
    ambangLabel: "Ingatkan pada pukul",
    ambangSatuan: "(jam, 0–23)",
    ambangMin: 0,
    ambangMax: 23,
  },
  {
    key: "orderPending",
    label: "Pesanan menumpuk",
    description: `Pesanan ${outletLabel()} yang belum disetujui menumpuk di antrean.`,
    ambangLabel: "Ingatkan saat lebih dari",
    ambangSatuan: "pesanan",
    ambangMin: 1,
    ambangMax: 50,
  },
  {
    key: "cylinderLoan",
    label: "Tabung belum dikembalikan ke SPBE",
    description:
      "Tabung yang dipinjam dari SPBE belum kembali. Pinjaman dari hari sebelumnya diingatkan setiap hari sampai kembali.",
    ambangLabel: "Pinjaman hari ini dianggap terlambat mulai pukul",
    ambangSatuan: "(jam, 0–23)",
    ambangMin: 0,
    ambangMax: 23,
    penerimaBawaan: "Admin, manajer operasional, dan dispatcher. Sopir tidak diberi tahu kecuali perannya dipilih.",
  },
  {
    key: "vehicleDocument",
    label: "STNK dan KIR truk akan berakhir",
    description:
      "Diingatkan sesuai tenggat di bawah, sekali lagi 7 hari sebelumnya, dan saat sudah berakhir. Isi tanggalnya di Armada.",
    ambangLabel: "Ingatkan pertama kali",
    ambangSatuan: "hari sebelum berakhir",
    ambangMin: 1,
    ambangMax: 90,
    penerimaBawaan: "Admin, manajer operasional, dan dispatcher.",
  },
];

export const CHANNEL_LABEL: Record<NotifChannel, string> = {
  app: "Dalam aplikasi",
  whatsapp: "WhatsApp",
  email: "Email",
};
