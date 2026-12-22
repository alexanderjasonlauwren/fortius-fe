import type { LucideIcon } from "lucide-react";
import { allowsManualIntake, type OrderIntakeMode } from "@/features/distribution/api/intakePolicy.contract";
import { PERMISSIONS } from "@/features/rbac/permissions";
import {
  BadgeCheck,
  Network,
  Bell,
  BookOpen,
  Boxes,
  Repeat2,
  ChartColumn,
  ChartPie,
  FileInput,
  ListTree,
  Lock,
  Building2,
  ClipboardCheck,
  ClipboardList,
  FileSignature,
  FileCheck,
  FileSpreadsheet,
  FileText,
  Fuel,
  IdCard,
  Landmark,
  LayoutDashboard,
  Map,
  MapPin,
  Receipt,
  ReceiptText,
  Route,
  Settings,
  ShoppingCart,
  Store,
  Table2,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import { outletLabel, outletLabelTitle, supplierLabel, unitLabel } from "@/lib/lexicon";

/**
 * What the planning page reads: the plans, and the drivers and trucks a plan
 * is built from. The menu and the route both use this list.
 */
export const PLANNING_PERMISSIONS = [
  PERMISSIONS.DISTRIBUTION_VIEW,
  PERMISSIONS.DRIVERS_VIEW,
  PERMISSIONS.VEHICLES_VIEW,
] as const;

/**
 * What the monitoring board reads: GET /monitoring/board needs both. The menu,
 * the route and every link to the page (Beranda's) use this list, so a role
 * holding one of the two (finance) is never sent to a page it can't load.
 */
export const MONITORING_PERMISSIONS = [
  PERMISSIONS.DELIVERIES_VIEW,
  PERMISSIONS.GPS_TRACKS_VIEW,
] as const;

export interface NavItem {
  name: string;
  href: string;
  icon: LucideIcon;
  /** One line explaining what the page is for, used in the command palette. */
  hint: string;
  /**
   * The permission this item's route asserts, mirrored here so the link is
   * hidden rather than merely refused.
   *
   * Undefined means "always show", which is honest for the two ungated routes
   * (Notifikasi, Pengaturan). Where it is set it must match what App.tsx
   * actually checks — a nav entry claiming a different permission than its
   * route is worse than none, because it hides a page somebody may open.
   *
   * Several permissions means all of them, matching the backend's own AND:
   * the monitoring board needs deliveries read AND gps_tracks read, and a
   * role holding only the first must not be shown a page whose one request
   * answers 403.
   */
  permission?: string | readonly string[];
}

export interface NavGroup {
  /** Groups follow the working day: intake, dispatch, then money. */
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    // What people open first thing: the day's board, the money, the reports.
    // Laporan and Dasbor Keuangan sit here rather than at the bottom of
    // Keuangan because the client asked for reports one click away
    // (accounting parity P6).
    label: "Menu utama",
    items: [
      {
        name: "Beranda",
        href: "/dashboard",
        icon: LayoutDashboard,
        hint: "Papan berangkat hari ini dan angka kunci",
      },
      {
        name: "Dasbor Keuangan",
        href: "/finance-dashboard",
        icon: ChartPie,
        hint: "Kas & bank, piutang, hutang, laba, dan tren 12 bulan",
        permission: [PERMISSIONS.FINANCE_REPORTS_VIEW, PERMISSIONS.FINANCIAL_STATEMENTS_VIEW],
      },
      {
        name: "Laporan",
        href: "/laporan",
        icon: ChartColumn,
        hint: "Laba rugi, neraca, arus kas, umur piutang & hutang, penjualan, pembelian, biaya",
        permission: PERMISSIONS.FINANCE_REPORTS_VIEW,
      },
      {
        // The operational recap -- volume, verified cash, top outlets -- not
        // a Laba Rugi or Neraca; the owner's daily view of the operation.
        name: "Rekap Operasional",
        href: "/reports",
        icon: FileText,
        hint: "Rekap distribusi, kas terverifikasi, dan piutang per periode",
        permission: PERMISSIONS.INVOICES_VIEW,
      },
    ],
  },
  {
    label: "Operasi harian",
    items: [
      {
        // Getters, not values: the tenant's own words ("Pangkalan") arrive
        // with its settings after this module loads, and a value read here
        // kept "Outlet" over a "Pangkalan" page (Round 1 G27).
        get name() {
          return `Pesanan ${outletLabelTitle()}`;
        },
        href: "/orders",
        icon: ClipboardList,
        hint: "Permintaan masuk yang menunggu persetujuan",
        permission: PERMISSIONS.ORDERS_VIEW,
      },
      {
        name: "Schedule Agreement",
        href: "/sa",
        icon: FileText,
        get hint() {
          return `Kuota dari ${supplierLabel()}, sisa yang bisa ditarik, dan penerbit SA`;
        },
        permission: PERMISSIONS.SA_VIEW,
      },
      {
        name: "Perencanaan Distribusi",
        href: "/distribution",
        icon: Truck,
        hint: "Susun rute, tetapkan armada, konfirmasi rencana",
        permission: PLANNING_PERMISSIONS,
      },
      {
        name: "Monitoring Distribusi",
        href: "/monitoring",
        icon: Map,
        hint: "Posisi armada dan status tiap surat jalan",
        permission: MONITORING_PERMISSIONS,
      },
      {
        name: "Pinjaman Tabung",
        href: "/cylinder-loans",
        icon: Repeat2,
        hint: "Tabung yang dipinjam dari SPBE dan dikembalikan, supaya tidak ada yang terlewat",
        permission: PERMISSIONS.CYLINDER_LOANS_VIEW,
      },
      {
        name: "SIM3LON",
        href: "/integration/sim3lon",
        icon: Network,
        hint: "Data perencanaan & penyaluran ditarik langsung dari SIM3LON Pertamina",
        permission: PERMISSIONS.INTEGRATION_SIM3LON_VIEW,
      },
      {
        // Was "Verifikasi Pembayaran" at /payment-control: it allocates funds
        // to dispatch, it does not verify receipts (that is Penerimaan Kas).
        name: "Alokasi Dana Pengiriman",
        href: "/dispatch-funding",
        icon: ClipboardCheck,
        hint: "Dana terverifikasi per pangkalan sebelum armada berangkat",
        permission: PERMISSIONS.PAYMENTS_VIEW,
      },
      {
        name: "Klaim Transportasi",
        href: "/transportation-claims",
        icon: FileSignature,
        hint: "Catat BAST dan status klaim biaya transportasi ke prinsipal",
        permission: PERMISSIONS.TRANSPORTATION_CLAIMS_VIEW,
      },
    ],
  },
  {
    // Jurnal's model: the documents money moves on -- sales, purchases,
    // costs, cash -- each with its own master data beside it.
    label: "Keuangan · Transaksi",
    items: [
      {
        name: "Tagihan & Piutang",
        href: "/receivables",
        icon: ReceiptText,
        hint: "Tagihan penjualan, umur piutang, dan nota kredit",
        permission: PERMISSIONS.PAYMENTS_VIEW,
      },
      {
        // Tahap 2 of the transport fee SOP: the invoice to Pertamina once
        // the BAST is accepted.
        name: "Invoice Transport Fee",
        href: "/transport-invoices",
        icon: FileCheck,
        hint: "Invoice ke Pertamina untuk BAST yang sudah disetujui",
        permission: PERMISSIONS.TRANSPORTATION_CLAIMS_VIEW,
      },
      {
        name: "Penerimaan Kas",
        href: "/payments",
        icon: Wallet,
        hint: "Uang masuk dan alokasinya ke tagihan",
        permission: PERMISSIONS.PAYMENTS_VIEW,
      },
      {
        // Was "Rekap Transaksi": a working list of surat jalan and their
        // billing, not a report.
        name: "Daftar Penjualan",
        href: "/transactions",
        icon: Table2,
        hint: "Setiap surat jalan dengan tagihan dan status bayarnya, disaring dan diekspor",
        permission: PERMISSIONS.TRANSACTIONS_VIEW,
      },
      {
        name: "Pembelian",
        href: "/purchases",
        icon: ShoppingCart,
        hint: "Tagihan vendor, pembayarannya, dan daftar vendor",
        permission: PERMISSIONS.PURCHASES_VIEW,
      },
      {
        name: "Pengeluaran & Kas Kecil",
        href: "/expenses",
        icon: Fuel,
        hint: "Catat biaya operasional, persetujuannya, dan kategori biaya",
        permission: PERMISSIONS.EXPENSES_VIEW,
      },
      {
        name: "Bukti & Struk",
        href: "/ocr",
        icon: Receipt,
        hint: "Struk biaya dan bukti transfer yang dibaca otomatis, untuk diperiksa",
        permission: [PERMISSIONS.OCR_VIEW, PERMISSIONS.OCR_ARCHIVE_VIEW],
      },
      {
        name: "Persediaan",
        href: "/inventory",
        icon: Boxes,
        hint: "Stok per produk dengan harga rata-rata, saldo awal, dan stok opname",
        permission: PERMISSIONS.INVENTORY_VIEW,
      },
      {
        name: "Kas & Bank",
        href: "/cash-bank",
        icon: Landmark,
        hint: "Voucher kas, rekening koran, rekonsiliasi, dan daftar rekening",
        permission: PERMISSIONS.CASH_VOUCHERS_VIEW,
      },
      {
        name: "Aset Tetap",
        href: "/fixed-assets",
        icon: Building2,
        hint: "Daftar aset, penyusutan bulanan, dan rekonsiliasi",
        permission: PERMISSIONS.ASSETS_VIEW,
      },
    ],
  },
  {
    label: "Keuangan · Akun & Laporan",
    items: [
      {
        name: "Persetujuan",
        href: "/approvals",
        icon: BadgeCheck,
        hint: "Pembatalan dokumen dan pengembalian dana yang menunggu persetujuan",
        permission: PERMISSIONS.VOID_REQUESTS_VIEW,
      },
      {
        name: "Daftar Akun",
        href: "/accounts",
        icon: ListTree,
        hint: "Bagan akun dan saldo; tiap akun membuka transaksinya",
        permission: PERMISSIONS.ACCOUNTS_VIEW,
      },
      {
        name: "Jurnal Umum",
        href: "/ledger",
        icon: BookOpen,
        hint: "Jurnal, jurnal manual, dan neraca saldo",
        permission: PERMISSIONS.JOURNALS_VIEW,
      },
      {
        name: "Saldo Awal",
        href: "/opening-balance",
        icon: FileInput,
        hint: "Impor saldo awal akun saat mulai memakai sistem",
        permission: PERMISSIONS.FISCAL_YEARS_VIEW,
      },
      {
        name: "Tutup Buku",
        href: "/fiscal-years",
        icon: Lock,
        hint: "Tutup dan buka kembali tahun buku",
        permission: PERMISSIONS.FISCAL_YEARS_VIEW,
      },
      {
        name: "Laporan Keuangan",
        href: "/financial-statements",
        icon: FileSpreadsheet,
        hint: "Laba Rugi, Neraca, Penjelasan Akun, Komparasi, dan Buku Besar",
        permission: PERMISSIONS.FINANCIAL_STATEMENTS_VIEW,
      },
    ],
  },
  {
    label: "Data induk",
    items: [
      {
        get name() {
          return outletLabelTitle();
        },
        href: "/outlet",
        icon: Store,
        get hint() {
          return `Daftar ${outletLabel()}, kuota, dan penanggung jawab`;
        },
        permission: PERMISSIONS.OUTLETS_VIEW,
      },
      {
        name: "Sopir",
        href: "/drivers",
        icon: IdCard,
        hint: "Sopir, SIM, dan kinerja 30 hari",
        permission: PERMISSIONS.DRIVERS_VIEW,
      },
      // Two entries, because the service serves two lists. A driver swaps
      // trucks and a truck swaps drivers, so neither owns the other and the
      // pairing belongs to the run (core.dispatch_trips).
      {
        name: "Armada",
        href: "/vehicles",
        icon: Truck,
        hint: "Kendaraan, kapasitas angkut, dan masa berlaku STNK/KIR",
        permission: PERMISSIONS.VEHICLES_VIEW,
      },
      {
        name: "Pagar Geografis",
        href: "/geofence",
        icon: MapPin,
        hint: "Batas depot dan wilayah yang diperiksa terhadap posisi armada",
        permission: PERMISSIONS.GEOFENCE_VIEW,
      },
      {
        name: "Produk",
        href: "/products",
        icon: Fuel,
        get hint() {
          return `Katalog ${unitLabel()}, harga, dan stok gudang`;
        },
        permission: PERMISSIONS.PRODUCTS_VIEW,
      },
      {
        // Above Pengguna & Akses on purpose: a user belongs to a tenant, so the
        // structure reads before the people in it.
        name: "Tenant",
        href: "/tenants",
        icon: Network,
        hint: "Struktur perusahaan, sub-tenant, dan cabang pertamanya",
        permission: PERMISSIONS.SETTINGS_VIEW,
      },
      {
        name: "Pengguna & Akses",
        href: "/users",
        icon: Users,
        hint: "Akun tim dan jejak aktivitas sistem",
        permission: [PERMISSIONS.USERS_VIEW, PERMISSIONS.USER_ROLES_VIEW],
      },
    ],
  },
];

/**
 * The sopir's console.
 *
 * A separate tree rather than a filtered one: a driver does not need a smaller
 * version of the dispatcher's menu, they need a different menu. Hiding twenty
 * items they can never use would still leave the console shaped like somebody
 * else's job.
 */
export const DRIVER_NAV_GROUPS: NavGroup[] = [
  {
    label: "Tugas saya",
    items: [
      {
        name: "Rute Saya",
        href: "/sopir",
        icon: Route,
        hint: "Pemberhentian hari ini dan pencatatan penerimaan",
        permission: PERMISSIONS.DELIVERIES_EXECUTE,
      },
      {
        // Struk BBM, tol dan perbaikan dari perjalanan. The driver role holds
        // the OCR grants for exactly this; the link was simply missing.
        name: "Bukti & Struk",
        href: "/ocr",
        icon: Receipt,
        hint: "Unggah struk biaya perjalanan",
        permission: [PERMISSIONS.OCR_VIEW, PERMISSIONS.OCR_ARCHIVE_VIEW],
      },
    ],
  },
];

export const BOTTOM_NAV: NavItem[] = [
  {
    name: "Notifikasi",
    href: "/notifications",
    icon: Bell,
    hint: "Peringatan kuota, keterlambatan, dan tagihan",
  },
  {
    name: "Pengaturan",
    href: "/settings",
    icon: Settings,
    hint: "Profil agen, harga, pengingat, dan data",
  },
];

/**
 * The links under the menu, for this person.
 *
 * A sopir keeps Notifikasi and loses Pengaturan: that page is the agency's
 * profile, legal identity and operating rules, none of it theirs to read or
 * change. Their own account -- name, password -- is in the header menu.
 */
export function bottomNavFor(permissions?: readonly string[]): NavItem[] {
  if (!usesDriverConsole(permissions)) return BOTTOM_NAV;
  return BOTTOM_NAV.filter((item) => item.href !== "/settings");
}

/** Every group in the application, whichever console it belongs to. */
export const ALL_NAV_GROUPS: NavGroup[] = [...NAV_GROUPS, ...DRIVER_NAV_GROUPS];

export const ALL_NAV_ITEMS: NavItem[] = [
  ...ALL_NAV_GROUPS.flatMap((g) => g.items),
  ...BOTTOM_NAV,
];

/**
 * The permissions the seeded `driver` role grants -- mirrors
 * fortius-backend/seeds/04-role-permissions/seeder.go, rolePermissionMap
 * ["driver"], the same trade tenantprovisioning's maxTenantDepth makes on the
 * backend: the seed is the source of truth, and duplicating its shape here is
 * what lets usesDriverConsole recognise the role without asking the question
 * below, which has no honest answer.
 *
 * Kept in sync by hand. A permission the seed adds to the driver role and this
 * set does not gets treated as "holds something outside the driver bundle",
 * which sends a real driver to the twenty-item console instead of narrowing
 * it -- the safe direction to be wrong in, but worth fixing here too.
 */
const DRIVER_ROLE_PERMISSIONS = new Set<string>([
  PERMISSIONS.DELIVERIES_VIEW,
  PERMISSIONS.DELIVERIES_EXECUTE,
  PERMISSIONS.DELIVERY_PROOFS_VIEW,
  PERMISSIONS.DELIVERY_PROOFS_CREATE,
  PERMISSIONS.GPS_TRACKS_CREATE,
  PERMISSIONS.STOCK_MOVEMENTS_VIEW,
  PERMISSIONS.STOCK_MOVEMENTS_CREATE,
  // Tabung borrowed from the SPBE and returned: the driver reports each one.
  PERMISSIONS.CYLINDER_LOANS_VIEW,
  PERMISSIONS.CYLINDER_LOANS_CREATE,
  PERMISSIONS.EXPENSES_VIEW,
  PERMISSIONS.EXPENSES_CREATE,
  // Granted with expense claims (accounting parity P3.2) and missed here, which
  // sent every driver to the office console and its refused dashboard.
  PERMISSIONS.EXPENSE_CATEGORIES_VIEW,
  PERMISSIONS.OCR_CREATE,
  PERMISSIONS.OCR_VIEW,
  PERMISSIONS.OCR_ARCHIVE_VIEW,
  PERMISSIONS.NOTIFICATIONS_VIEW,
  PERMISSIONS.SETTINGS_VIEW,
]);

/**
 * Whether this person works from the driver console.
 *
 * Derived from what they may do, not from a role name. The console used to ask
 * `role === "driver"`, which assumed one role per user; the backend has never
 * worked that way -- authority is a set of grants from iam.user_roles, a person
 * may hold several roles at once, and there is no `role` column on iam.users to
 * read. So the question had no honest answer and the API adapter had to invent
 * one.
 *
 * The real question is narrower and answerable: someone who may record a
 * delivery and holds nothing outside the driver bundle above has only one
 * screen to be on. A dispatcher who can also execute deliveries holds
 * `distribution.read.distribution_orders` and a dozen other grants no driver
 * does, so the subset check below fails for them and they keep the full
 * console -- the correct outcome, and the one a role name (or an exact
 * one-permission match, which this used to be) got wrong the moment the
 * driver role legitimately grew past a single permission.
 *
 * # The second arm: a drifted driver role
 *
 * The subset check depends on DRIVER_ROLE_PERMISSIONS matching the backend's
 * seed by hand, and it has drifted before. Someone who may record deliveries
 * but not open the plans (`distribution.read.distribution_orders`) works a
 * run and nothing else -- no seeded office role is shaped like that -- so they
 * get the driver console too. This is the one decision the menu, the header,
 * the landing page and the office-only guard all read, so a drift can no
 * longer show a sopir the office menu while the guard waves them through.
 */
export function usesDriverConsole(permissions: readonly string[] = []): boolean {
  if (!permissions.includes(PERMISSIONS.DELIVERIES_EXECUTE)) return false;
  return (
    permissions.every((code) => DRIVER_ROLE_PERMISSIONS.has(code)) ||
    !permissions.includes(PERMISSIONS.DISTRIBUTION_VIEW)
  );
}

/**
 * The pages of the report console: Beranda and the reports, nothing that
 * runs the day or keeps the books. The client's investor account (27 Nov):
 * "view only -- Beranda, and the operational and finance reports".
 */
const REPORT_CONSOLE_PAGES = new Set<string>([
  "/dashboard",
  "/finance-dashboard",
  "/laporan",
  "/reports",
  "/financial-statements",
]);

/**
 * The permissions the seeded `investor` role grants -- mirrors
 * fortius-backend/seeds/04-role-permissions/seeder.go, rolePermissionMap
 * ["investor"], kept in sync by hand the way DRIVER_ROLE_PERMISSIONS is.
 *
 * The reports need reads that would otherwise put working pages in the menu:
 * Rekap Operasional reads payments (Penerimaan Kas, Tagihan), Beranda reads
 * the agreement and the pangkalan (Schedule Agreement, Pangkalan). Without
 * those reads the reports show Rp 0 rather than an error. So the reads are
 * granted and the menu is narrowed here instead. A permission the seed adds
 * and this set lacks sends an investor to the full, permission-filtered menu
 * -- still read only, since the server refuses every write.
 */
const REPORT_ROLE_PERMISSIONS = new Set<string>([
  PERMISSIONS.DISTRIBUTION_VIEW,
  PERMISSIONS.DELIVERIES_VIEW,
  PERMISSIONS.SA_VIEW,
  PERMISSIONS.OUTLETS_VIEW,
  PERMISSIONS.BRANCHES_VIEW,
  PERMISSIONS.SETTINGS_VIEW,
  PERMISSIONS.FINANCE_REPORTS_VIEW,
  PERMISSIONS.FINANCE_REPORTS_EXPORT,
  PERMISSIONS.FINANCIAL_STATEMENTS_VIEW,
  PERMISSIONS.FINANCIAL_STATEMENTS_EXPORT,
  PERMISSIONS.INVOICES_VIEW,
  PERMISSIONS.INVOICES_EXPORT,
  PERMISSIONS.PAYMENTS_VIEW,
  PERMISSIONS.NOTIFICATIONS_VIEW,
]);

/**
 * Whether this person works from the report console: they may read the
 * report pack and hold nothing outside the investor bundle. Derived from the
 * grants, like usesDriverConsole, not from a role name.
 */
export function usesReportConsole(permissions: readonly string[] = []): boolean {
  return (
    permissions.includes(PERMISSIONS.FINANCE_REPORTS_VIEW) &&
    permissions.every((code) => REPORT_ROLE_PERMISSIONS.has(code))
  );
}

/**
 * Whether this person may open the page an item links to.
 *
 * All of them when several are named, matching what the route asserts and what
 * the backend enforces.
 */
export function mayOpen(item: NavItem, permissions: readonly string[]): boolean {
  if (!item.permission) return true;
  const required = Array.isArray(item.permission)
    ? item.permission
    : [item.permission as string];
  return required.every((code) => permissions.includes(code));
}

/**
 * The menu this person actually works from.
 *
 * Two things happen here. A sopir gets a different menu, not a filtered one --
 * their console is one screen and the twenty-item tree would be noise. Everyone
 * else gets the full tree with the items they cannot open removed.
 *
 * Filtering matters more than it looks: until this existed, every role saw all
 * twenty links and found out by clicking. A viewer was shown "Buku Besar" --
 * the agency's whole finance position -- and met a refusal panel. Hiding a link
 * is not access control (RequirePermission is), but showing one that cannot
 * work is a promise the console does not keep.
 *
 * A group whose items are all filtered away is dropped, or "Keuangan" renders
 * as a heading with nothing under it.
 */
export function isAvailableForIntake(item: NavItem, mode?: OrderIntakeMode): boolean {
  return item.href !== "/orders" || allowsManualIntake(mode);
}

export function navGroupsFor(permissions?: readonly string[], mode?: OrderIntakeMode): NavGroup[] {
  if (usesDriverConsole(permissions)) return DRIVER_NAV_GROUPS;
  const held = permissions ?? [];
  const reportOnly = usesReportConsole(held);
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        mayOpen(item, held) &&
        isAvailableForIntake(item, mode) &&
        (!reportOnly || REPORT_CONSOLE_PAGES.has(item.href)),
    ),
  })).filter((group) => group.items.length > 0);
}

/**
 * Every page this person's menu offers, the sidebar's groups and the links
 * under them, for the command palette: ⌘K must not reach further than the
 * menu does.
 */
export function navItemsFor(permissions?: readonly string[], mode?: OrderIntakeMode): NavItem[] {
  const held = permissions ?? [];
  return [...navGroupsFor(held, mode).flatMap((group) => group.items), ...bottomNavFor(held)].filter(
    (item) => mayOpen(item, held),
  );
}

/**
 * Where someone belongs after signing in.
 *
 * A sopir landing on the dashboard would open the console on a dispatch rail of
 * trucks that are not theirs, with their own run two taps away.
 */
export function landingPathFor(permissions?: readonly string[]): string {
  return usesDriverConsole(permissions) ? "/sopir" : "/dashboard";
}

/** Title shown in the header for a given path. */
export function titleFor(pathname: string): string {
  const exact = ALL_NAV_ITEMS.find((i) => i.href === pathname);
  if (exact) return exact.name;
  const prefix = ALL_NAV_ITEMS.filter((i) => pathname.startsWith(`${i.href}/`)).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
  return prefix?.name ?? "SiDistrib";
}

/** The group a path belongs to, used as the header eyebrow. */
export function sectionFor(pathname: string): string | undefined {
  return ALL_NAV_GROUPS.find((g) =>
    g.items.some((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)),
  )?.label;
}
