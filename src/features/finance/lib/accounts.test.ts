import { describe, expect, it } from "vitest";
import { childlessAccounts, leafAccounts, type AccountBalance } from "./accounts";

const row = (kode: string, induk?: string, aktif = true) =>
  ({ akun: { id: kode, kode, nama: kode, tipe: "Beban", saldoNormal: "debit", sistem: false, induk, aktif }, debit: 0, kredit: 0, saldo: 0 }) as AccountBalance;
const kode = (rows: AccountBalance[]) => rows.map((r) => r.akun.kode);

describe("leafAccounts", () => {
  const chart = [row("5"), row("5.1", "5"), row("5.2", "5", false)];
  it("offers neither a parent nor a deactivated account for a new entry", () => {
    expect(kode(leafAccounts(chart))).toEqual(["5.1"]);
  });
  it("still finds a deactivated account a record already carries", () => {
    expect(kode(childlessAccounts(chart))).toEqual(["5.1", "5.2"]);
  });
});
