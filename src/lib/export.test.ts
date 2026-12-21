// @vitest-environment jsdom
import { strFromU8, unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exportExcel } from "./export";

afterEach(() => vi.restoreAllMocks());

async function exported(run: () => void) {
  let blob: Blob | undefined;
  let name = "";
  URL.createObjectURL = vi.fn((b: Blob) => ((blob = b), "blob:x"));
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    name = this.download;
  });
  run();
  const bytes = await new Promise<ArrayBuffer>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.readAsArrayBuffer(blob!);
  });
  const files = unzipSync(new Uint8Array(bytes));
  return { name, type: blob!.type, text: (path: string) => strFromU8(files[path]), paths: Object.keys(files) };
}

describe("exportExcel", () => {
  // SpreadsheetML saved as .xls made Excel warn that the file was not what its
  // name said.
  it("writes a real .xlsx workbook", async () => {
    const file = await exported(() =>
      exportExcel("rekap", "Rekap: Des/2026", [
        { header: "Tanggal", value: (r: { d: Date }) => r.d, type: "date", width: 12 },
        { header: "Jumlah", value: () => 1120, type: "number" },
        { header: "Nilai", value: () => 17382400, type: "currency" },
        { header: "Catatan", value: () => "A & <B>\u0001" },
        { header: "Kosong", value: () => null },
      ], [{ d: new Date(2026, 11, 17) }]),
    );

    expect(file.name).toBe("rekap.xlsx");
    expect(file.type).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(file.paths).toEqual(expect.arrayContaining(["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/styles.xml"]));
    expect(file.text("xl/workbook.xml")).toContain('name="Rekap Des2026"');
    const sheet = file.text("xl/worksheets/sheet1.xml");
    // 46373 is 17 December 2026 as Excel counts days.
    expect(sheet).toContain('<c r="A2" s="4"><v>46373</v></c>');
    expect(sheet).toContain('<c r="B2" s="2"><v>1120</v></c>');
    expect(sheet).toContain('<c r="C2" s="3"><v>17382400</v></c>');
    expect(sheet).toContain('<c r="D2" t="inlineStr"><is><t xml:space="preserve">A &amp; &lt;B&gt;</t></is></c>');
    expect(sheet).not.toContain('r="E2"');
    for (const path of file.paths) {
      expect(new DOMParser().parseFromString(file.text(path), "application/xml").querySelector("parsererror"), path).toBeNull();
    }
  });
});
