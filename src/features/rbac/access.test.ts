import { describe, expect, it } from "vitest";

import { describeAccess, describeRoles } from "./access";
import { PERMISSIONS } from "./permissions";
import { setLexicon } from "@/lib/lexicon";
import { NAV_GROUPS, bottomNavFor, navGroupsFor, navItemsFor, landingPathFor, titleFor, usesDriverConsole, usesReportConsole } from "@/layouts/nav";

describe("financial report navigation", () => {
  // Accounting parity P6 (client decision): Menu utama is Beranda, then the
  // two finance entry points, then the operational recap.
  it("keeps the operational recap in Menu utama after the finance entry points, without duplicates", () => {
    const items = NAV_GROUPS.flatMap((group) => group.items);
    expect(items.slice(0, 4).map((item) => item.href)).toEqual(["/dashboard", "/finance-dashboard", "/laporan", "/reports"]);
    expect(items.filter((item) => item.href === "/reports")).toHaveLength(1);
    // Renamed off "Laporan Keuangan" in the financial-statements plan's own
    // phase P2, so it stops colliding with the new page that name now
    // names -- the generated statements themselves.
    expect(titleFor("/reports")).toBe("Rekap Operasional");
  });
  it("retains the report's invoice permission gate", () => {
    expect(navGroupsFor([]).flatMap((group) => group.items).some((item) => item.href === "/reports")).toBe(false);
    expect(navGroupsFor([PERMISSIONS.INVOICES_VIEW]).flatMap((group) => group.items).some((item) => item.href === "/reports")).toBe(true);
  });
  it("gives the generated statements page the freed-up name, once, gated on its own permission", () => {
    const items = NAV_GROUPS.flatMap((group) => group.items);
    expect(items.filter((item) => item.href === "/financial-statements")).toHaveLength(1);
    expect(titleFor("/financial-statements")).toBe("Laporan Keuangan");
    expect(
      navGroupsFor([]).flatMap((group) => group.items).some((item) => item.href === "/financial-statements"),
    ).toBe(false);
    expect(
      navGroupsFor([PERMISSIONS.FINANCIAL_STATEMENTS_VIEW])
        .flatMap((group) => group.items)
        .some((item) => item.href === "/financial-statements"),
    ).toBe(true);
  });
});

describe("describeRoles", () => {
  // The whole reason this replaced ROLE_LABEL[role]: a person can hold several,
  // and the old lookup had to pick one.
  it("lists every role, not just the first", () => {
    expect(describeRoles(["Finance", "Dispatcher"])).toBe("Finance, Dispatcher");
  });

  // No roles is a real state — a user created but not yet granted anything — and
  // must not render as a role they do not have.
  it("says so when there are none", () => {
    expect(describeRoles([])).toBe("Belum ada peran");
    expect(describeRoles()).toBe("Belum ada peran");
  });

  // The names are the tenant's own words, from the server. Translating them
  // would show a role that does not exist in their configuration.
  it("shows names as given rather than translating them", () => {
    expect(describeRoles(["Kepala Cabang"])).toBe("Kepala Cabang");
  });
});

describe("describeAccess", () => {
  it("says plainly when someone can do nothing yet", () => {
    expect(describeAccess([])).toContain("Belum ada akses");
  });

  // A read-only user must not be told they can change things. This is the case
  // ROLE_SUMMARY got right by hand and would have got wrong the first time a
  // "viewer" role was granted one write permission.
  it("recognises read-only access", () => {
    const summary = describeAccess([
      PERMISSIONS.SA_VIEW,
      PERMISSIONS.PAYMENTS_VIEW,
      PERMISSIONS.INVOICES_EXPORT,
    ]);
    expect(summary).toContain("Hanya membaca");
  });

  // One write permission among reads is no longer read-only, and the sentence
  // has to follow the grants rather than the label someone attached to them.
  it("stops calling it read-only as soon as one write is granted", () => {
    const summary = describeAccess([PERMISSIONS.SA_VIEW, PERMISSIONS.PAYMENTS_VERIFY]);
    expect(summary).not.toContain("Hanya membaca");
  });

  it("recognises full administrative access", () => {
    expect(describeAccess(Object.values(PERMISSIONS))).toContain("Akses penuh");
  });
});

describe("the driver console", () => {
  // A sopir landing on the dashboard opens the console on a dispatch rail of
  // trucks that are not theirs, with their own run two taps away.
  it("is where someone who may only record deliveries lands", () => {
    const driver = [PERMISSIONS.DELIVERIES_EXECUTE];

    expect(usesDriverConsole(driver)).toBe(true);
    expect(landingPathFor(driver)).toBe("/sopir");
    expect(navGroupsFor(driver)).not.toEqual(navGroupsFor([PERMISSIONS.SA_VIEW]));
  });

  // The seeded driver role, exactly as fortius-backend grants it
  // (seeds/04-role-permissions, rolePermissionMap["driver"]). The console's
  // copy drifted once -- expense categories were added on the backend only --
  // and every driver landed on a dashboard they were refused.
  it("recognises the backend's whole driver role", () => {
    const seededDriverRole = [
      "distribution.read.deliveries", "distribution.update.deliveries",
      "distribution.read.delivery_proofs", "distribution.create.delivery_proofs",
      "distribution.create.gps_tracks",
      "inventory.read.stock_movements", "inventory.create.stock_movements",
      // Tabung borrowed from the SPBE: the driver reports each one from Rute Saya.
      "inventory.read.cylinder_loans", "inventory.create.cylinder_loans",
      "distribution.read.expenses", "distribution.create.expenses",
      "finance.read.expense_categories",
      "ocr.create.ocr_inbox", "ocr.read.ocr_extractions", "ocr.read.ocr_archive",
      "notification.read.notifications", "iam.read.tenants",
    ];

    expect(usesDriverConsole(seededDriverRole)).toBe(true);
    expect(landingPathFor(seededDriverRole)).toBe("/sopir");
    // The loans live on Rute Saya; the office's Pinjaman Tabung page is not in a driver's menu.
    expect(navGroupsFor(seededDriverRole).flatMap((g) => g.items).map((i) => i.href)).not.toContain("/cylinder-loans");
  });

  // Pengaturan is the agency's profile and operating rules; a sopir's own
  // account lives in the header menu.
  it("leaves Pengaturan out of a sopir's menu, and keeps it for the office", () => {
    const driver = [PERMISSIONS.DELIVERIES_EXECUTE, PERMISSIONS.SETTINGS_VIEW];
    expect(bottomNavFor(driver).map((i) => i.href)).not.toContain("/settings");
    expect(bottomNavFor(driver).map((i) => i.href)).toContain("/notifications");
    expect(bottomNavFor([PERMISSIONS.DISTRIBUTION_VIEW]).map((i) => i.href)).toContain("/settings");
  });

  // If the list drifts again, a crew member is still a crew member everywhere
  // at once: their run as landing page, the driver menu, and no Pengaturan --
  // not the office menu on one screen while another treats them as crew.
  it("treats a drifted driver role as crew in every decision", () => {
    const driftedDriver = [PERMISSIONS.DELIVERIES_EXECUTE, PERMISSIONS.SETTINGS_VIEW, "some.future.grant"];
    expect(usesDriverConsole(driftedDriver)).toBe(true);
    expect(landingPathFor(driftedDriver)).toBe("/sopir");
    expect(navGroupsFor(driftedDriver).flatMap((g) => g.items.map((i) => i.href))).toEqual(["/sopir", "/ocr"]);
    expect(bottomNavFor(driftedDriver).map((i) => i.href)).not.toContain("/settings");
  });

  // The case a role name got wrong the moment anyone held two. A dispatcher who
  // can also execute deliveries needs the whole console, and asking
  // `role === "driver"` would have taken it away from them.
  it("is not where someone who can execute deliveries AND plan them lands", () => {
    const dispatcher = [
      PERMISSIONS.DELIVERIES_EXECUTE,
      PERMISSIONS.DISTRIBUTION_VIEW,
      PERMISSIONS.DISTRIBUTION_EDIT,
    ];

    expect(usesDriverConsole(dispatcher)).toBe(false);
    expect(landingPathFor(dispatcher)).toBe("/dashboard");
  });

  // Fails open to the full console rather than trapping someone in the driver
  // view: an unknown session is better served a dashboard it may not fill than
  // a screen built for one run it does not have.
  it("is not where an unknown session lands", () => {
    expect(usesDriverConsole()).toBe(false);
    expect(usesDriverConsole([])).toBe(false);
    expect(landingPathFor(undefined)).toBe("/dashboard");
  });

  // The regression this whole set exists for: the seeded `driver` role
  // (fortius-backend seeds/04-role-permissions/seeder.go) holds fourteen
  // permissions, not one -- delivery proofs, GPS filing, stock movements, its
  // own expense/OCR claim path, notifications, and the near-universal
  // iam.read.tenants. An exact one-permission match sent every real driver
  // account to the full twenty-item console, filtered down to whichever
  // unrelated items happened to share a permission code (Tenant, because
  // iam.read.tenants also gates it; Keuangan, because distribution.read/
  // create.expenses and the OCR reads also gate those pages) -- and then
  // straight into a Beranda that refuses them, since /dashboard needs
  // DISTRIBUTION_VIEW, which nothing in this bundle grants.
  it("is where the real seeded driver role lands, not a filtered admin console", () => {
    const seededDriver = [
      PERMISSIONS.DELIVERIES_VIEW,
      PERMISSIONS.DELIVERIES_EXECUTE,
      PERMISSIONS.DELIVERY_PROOFS_VIEW,
      PERMISSIONS.DELIVERY_PROOFS_CREATE,
      PERMISSIONS.GPS_TRACKS_CREATE,
      PERMISSIONS.STOCK_MOVEMENTS_VIEW,
      PERMISSIONS.STOCK_MOVEMENTS_CREATE,
      PERMISSIONS.EXPENSES_VIEW,
      PERMISSIONS.EXPENSES_CREATE,
      PERMISSIONS.OCR_CREATE,
      PERMISSIONS.OCR_VIEW,
      PERMISSIONS.OCR_ARCHIVE_VIEW,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.SETTINGS_VIEW,
    ];

    expect(usesDriverConsole(seededDriver)).toBe(true);
    expect(landingPathFor(seededDriver)).toBe("/sopir");

    const shown = navGroupsFor(seededDriver).flatMap((g) => g.items.map((i) => i.href));
    // The run, and the receipts for it -- nothing of the office's.
    expect(shown).toEqual(["/sopir", "/ocr"]);
    expect(shown).not.toContain("/tenants");
    expect(shown).not.toContain("/expenses");
  });

  // A dispatcher's grant is not a subset of the driver bundle -- it holds
  // distribution.read.distribution_orders and a dozen other codes no driver
  // does -- so even though every one of the driver bundle's own permissions
  // could theoretically overlap, one grant outside it is enough to keep the
  // full console.
  it("keeps the full console for a role whose grants merely overlap the driver bundle", () => {
    const almostDriver = [
      PERMISSIONS.DELIVERIES_EXECUTE,
      PERMISSIONS.EXPENSES_VIEW,
      PERMISSIONS.OCR_ARCHIVE_VIEW,
      PERMISSIONS.DISTRIBUTION_VIEW,
    ];
    expect(usesDriverConsole(almostDriver)).toBe(false);
  });
});

describe("the nav a role is shown", () => {
  const hrefs = (permissions: readonly string[]) =>
    navGroupsFor(permissions, "manual").flatMap((g) => g.items.map((i) => i.href));

  // The bug this whole gate exists for. GET /monitoring/board requires
  // deliveries read AND gps_tracks read; warehouse_staff, finance_officer and
  // auditor_viewer hold the first without the second. Before the nav knew
  // that, all three were shown "Monitoring Distribusi", clicked it, and met a
  // 403 the menu had promised would work.
  it("hides Monitoring from a role holding deliveries read but not telemetry", () => {
    expect(hrefs([PERMISSIONS.DELIVERIES_VIEW])).not.toContain("/monitoring");
  });

  it("shows Monitoring only when both permissions are held", () => {
    expect(
      hrefs([PERMISSIONS.DELIVERIES_VIEW, PERMISSIONS.GPS_TRACKS_VIEW]),
    ).toContain("/monitoring");
  });

  // Outlets are their own resource. A role granted outlets and not products --
  // which is exactly what a dispatcher is -- must reach the outlet pages the
  // monitoring board deep-links to.
  it("shows outlets to a role holding outlets read, without products", () => {
    expect(hrefs([PERMISSIONS.OUTLETS_VIEW])).toContain("/outlet");
    expect(hrefs([PERMISSIONS.OUTLETS_VIEW])).not.toContain("/products");
  });

  it("hides outlets from a role holding only products read", () => {
    expect(hrefs([PERMISSIONS.PRODUCTS_VIEW])).not.toContain("/outlet");
  });

  // A viewer was shown "Buku Besar" -- the agency's whole finance position --
  // and found out by clicking.
  it("hides a page a role cannot open rather than letting them find out", () => {
    const viewer = [PERMISSIONS.SA_VIEW, PERMISSIONS.ORDERS_VIEW];
    const shown = hrefs(viewer);
    expect(shown).toContain("/sa");
    expect(shown).toContain("/orders");
    expect(shown).not.toContain("/ledger");
    expect(shown).not.toContain("/users");
  });

  // Round 1 G17: finance reads plans (it funds stops from the payment board)
  // but not the drivers and trucks a plan is built from, and Perencanaan
  // answered it with a page of 403s.
  it("offers Perencanaan only with the drivers and trucks it is built from", () => {
    expect(hrefs([PERMISSIONS.DISTRIBUTION_VIEW])).not.toContain("/distribution");
    expect(
      hrefs([PERMISSIONS.DISTRIBUTION_VIEW, PERMISSIONS.DRIVERS_VIEW, PERMISSIONS.VEHICLES_VIEW]),
    ).toContain("/distribution");
  });

  // Round 1 G20: GET /users/access needs users AND user roles; a dispatcher
  // holds the first (to name a second approver) and met an empty page.
  it("offers Pengguna only with both permissions its list needs", () => {
    expect(hrefs([PERMISSIONS.USERS_VIEW])).not.toContain("/users");
    expect(hrefs([PERMISSIONS.USER_ROLES_VIEW])).not.toContain("/users");
    expect(hrefs([PERMISSIONS.USERS_VIEW, PERMISSIONS.USER_ROLES_VIEW])).toContain("/users");
  });

  // Otherwise a Keuangan heading renders with nothing under it.
  it("drops a group whose every item was filtered away", () => {
    const labels = navGroupsFor([PERMISSIONS.SA_VIEW]).map((g) => g.label);
    expect(labels).not.toContain("Keuangan · Transaksi");
    expect(labels).not.toContain("Keuangan · Akun & Laporan");
    expect(labels).toContain("Operasi harian");
  });

  // Accounting parity P6: Keuangan split the way Jurnal splits it, the
  // reports one click away, and every page that had no link given one.
  it("splits Keuangan into transactions and accounts & reports", () => {
    const finance = navGroupsFor([
      PERMISSIONS.PAYMENTS_VIEW, PERMISSIONS.PURCHASES_VIEW, PERMISSIONS.JOURNALS_VIEW,
      PERMISSIONS.ACCOUNTS_VIEW, PERMISSIONS.FISCAL_YEARS_VIEW, PERMISSIONS.FINANCIAL_STATEMENTS_VIEW,
    ]);
    const group = (label: string) => finance.find((g) => g.label === label)?.items.map((i) => i.href) ?? [];
    expect(group("Keuangan · Transaksi")).toEqual(["/receivables", "/payments", "/purchases"]);
    expect(group("Keuangan · Akun & Laporan")).toEqual(["/accounts", "/ledger", "/opening-balance", "/fiscal-years", "/financial-statements"]);
  });

  it("lists Persediaan under Keuangan · Transaksi for whoever may read stock (parity P7)", () => {
    const shown = navGroupsFor([PERMISSIONS.INVENTORY_VIEW]).find((g) => g.label === "Keuangan · Transaksi")?.items.map((i) => i.href);
    expect(shown).toEqual(["/inventory"]);
    expect(navGroupsFor([PERMISSIONS.PAYMENTS_VIEW]).flatMap((g) => g.items).some((i) => i.href === "/inventory")).toBe(false);
  });

  it("puts Laporan and Dasbor Keuangan in Menu utama, the dashboard only with both its permissions", () => {
    const main = (codes: string[]) => navGroupsFor(codes).find((g) => g.label === "Menu utama")?.items.map((i) => i.href) ?? [];
    expect(main([PERMISSIONS.FINANCE_REPORTS_VIEW])).toEqual(["/dashboard", "/laporan"]);
    expect(main([PERMISSIONS.FINANCE_REPORTS_VIEW, PERMISSIONS.FINANCIAL_STATEMENTS_VIEW]))
      .toEqual(["/dashboard", "/finance-dashboard", "/laporan"]);
  });

  it("links dispatch funding under its new name and path", () => {
    const shown = navGroupsFor([PERMISSIONS.PAYMENTS_VIEW]).flatMap((g) => g.items);
    expect(shown.find((i) => i.href === "/dispatch-funding")?.name).toBe("Alokasi Dana Pengiriman");
    expect(shown.some((i) => i.href === "/payment-control")).toBe(false);
  });

  // The two ungated routes stay reachable: an item with no permission means
  // "always show", not "show to nobody".
  it("keeps an item that names no permission", () => {
    expect(hrefs([]).length).toBeGreaterThan(0);
    expect(hrefs([])).toContain("/dashboard");
  });

  // A sopir gets a different menu, not a filtered one, and that must survive
  // the filtering being added around it.
  it("still gives a sopir their own console rather than a filtered tree", () => {
    const driver = [PERMISSIONS.DELIVERIES_EXECUTE];
    expect(usesDriverConsole(driver)).toBe(true);
    expect(hrefs(driver)).toContain("/sopir");
    expect(hrefs(driver)).not.toContain("/dashboard");
  });
});

// Round 1 G27: the menu read the tenant's word for an outlet when the module
// loaded, before the tenant's settings arrived, and said "Outlet" over a page
// titled "Pangkalan".
it("names menu entries in the tenant's words once its settings arrive", () => {
  setLexicon({ outlet: "pangkalan" }, "tenant-lexicon-test");
  const entry = navGroupsFor([PERMISSIONS.OUTLETS_VIEW], "manual")
    .flatMap((g) => g.items)
    .find((i) => i.href === "/outlet");
  expect(entry?.name).toBe("Pangkalan");
  expect(titleFor("/outlet")).toBe("Pangkalan");
});

// Client request 27 Nov: the investor account sees Beranda and the reports
// only. Its bundle (fortius-backend seeds, rolePermissionMap["investor"])
// holds reads that would otherwise list Penerimaan Kas, Tagihan, Pangkalan and
// Schedule Agreement, because the reports read them.
describe("the report console", () => {
  const investor = [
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
  ];
  const reportPages = ["/dashboard", "/finance-dashboard", "/laporan", "/reports", "/financial-statements"];

  it("shows the seeded investor Beranda and the reports, nothing else", () => {
    expect(usesReportConsole(investor)).toBe(true);
    expect(navGroupsFor(investor, "manual").flatMap((g) => g.items.map((i) => i.href))).toEqual(reportPages);
  });

  it("offers the same pages in the command palette", () => {
    const pages = navItemsFor(investor, "manual").map((i) => i.href);
    expect(pages.filter((href) => !reportPages.includes(href))).toEqual(["/notifications", "/settings"]);
    for (const href of ["/payments", "/receivables", "/outlet", "/sa", "/dispatch-funding"]) {
      expect(pages).not.toContain(href);
    }
  });

  it("leaves a role holding anything more on its ordinary menu", () => {
    const finance = [...investor, PERMISSIONS.JOURNALS_VIEW];
    expect(usesReportConsole(finance)).toBe(false);
    expect(navGroupsFor(finance).flatMap((g) => g.items.map((i) => i.href))).toContain("/payments");
  });

  it("is not the console of someone without the report pack", () => {
    expect(usesReportConsole([])).toBe(false);
    expect(usesReportConsole([PERMISSIONS.INVOICES_VIEW])).toBe(false);
    expect(landingPathFor(investor)).toBe("/dashboard");
  });
});
