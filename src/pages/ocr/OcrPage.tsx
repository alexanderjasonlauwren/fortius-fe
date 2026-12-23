/**
 * Bukti & Struk: every photographed proof, read by the OCR engine -- expense
 * receipts and pangkalan transfer proofs alike (a transfer is recorded from
 * Penerimaan Kas; its review here points there). Receipts are reviewed
 * (approve under a category and optionally file an expense, send back, or
 * reject, each with a note), and linked to the expense they became (parity
 * P3).
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSearch, ScanLine, Upload } from "lucide-react";
import { Link } from "react-router-dom";
import { scopeKey } from "@/lib/scope";
import { getReceipts, type ReceiptExtraction, type ReceiptStatus } from "@/features/ocr/api/ocrApi";
import { getExpenseCategories } from "@/features/expensecategories/api/expenseCategoryApi";
import { UploadReceiptDialog } from "@/features/ocr/components/UploadReceiptDialog";
import { ReviewReceiptDialog } from "@/features/ocr/components/ReviewReceiptDialog";
import { useOpenReceipt } from "@/features/ocr/hooks/useOpenReceipt";
import {
  IN_FLIGHT_POLL_MS, isInFlight, isReviewable, PROCESS_STATUS_LABEL, PROCESS_STATUS_VARIANT,
  RECEIPT_STATUS_LABEL, RECEIPT_STATUS_VARIANT,
} from "@/features/ocr/lib/status";
import { PERMISSIONS } from "@/features/rbac/permissions";
import { useAuthStore } from "@/features/auth/store/authStore";
import { CanAccess } from "@/features/rbac/components/CanAccess";
import { PageHeader } from "@/components/common/PageHeader";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { DataTable, type Column } from "@/components/common/DataTable";
import { SearchInput, SelectInput } from "@/components/common/Field";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { formatDateId, formatRupiah } from "@/lib/format";

export function OcrPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<ReceiptStatus | "Semua">("Semua");
  const [uploading, setUploading] = useState(false);
  const [reviewing, setReviewing] = useState<ReceiptExtraction | null>(null);
  const { open: openFile, opening, dialog: previewDialog } = useOpenReceipt();

  // Polls only while the engine has a receipt: a reading takes seconds, and
  // the uploader is watching the row for it. Idle, the queue does not poll.
  const list = useQuery({
    queryKey: [...scopeKey(), "expense-receipts", search],
    queryFn: () => getReceipts(search),
    refetchInterval: (query) => (query.state.data?.some(isInFlight) ? IN_FLIGHT_POLL_MS : false),
  });
  const categories = useQuery({ queryKey: [...scopeKey(), "expense-categories"], queryFn: getExpenseCategories });
  const categoryLabel = (code: string) => categories.data?.find((c) => c.code === code)?.name ?? code;
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: [...scopeKey(), "expense-receipts"] });
    void queryClient.invalidateQueries({ queryKey: [...scopeKey(), "expenses"] });
  };

  const all = list.data ?? [];
  const rows = status === "Semua" ? all : all.filter((r) => r.status === status);
  const waiting = all.filter(isReviewable).length;

  const columns: Column<ReceiptExtraction>[] = [
    {
      key: "merchant", header: "Bukti", sortValue: (row) => row.merchantName ?? "",
      render: (row) => (
        <span className="flex items-center gap-2">
          {row.hasFile ? (
            <Button variant="ghost" size="icon-xs" aria-label={`Lihat ${row.fileName ?? "bukti"}`} disabled={opening === row.id}
              onClick={() => openFile(row.id, row.fileName)}>
              <FileSearch className="h-3.5 w-3.5" />
            </Button>
          ) : <span className="w-6" />}
          <span>
            <span className="block text-xs font-medium">
              {row.merchantName || (isInFlight(row) ? "Sedang dibaca…" : "Penerima belum diisi")}
            </span>
            <span className="data text-2xs text-ink-muted">{row.fileName ?? "—"}{row.hasFile ? "" : " · tanpa berkas"}</span>
          </span>
        </span>
      ),
    },
    { key: "date", header: "Tanggal", render: (row) => <span className="data text-xs">{row.txnDate ? formatDateId(row.txnDate) : "—"}</span>, sortValue: (row) => row.txnDate ?? row.createdAt },
    { key: "amount", header: "Nilai", align: "right", render: (row) => <span className="data">{row.totalAmount ? formatRupiah(row.totalAmount) : "—"}</span>, sortValue: (row) => row.totalAmount ?? 0 },
    {
      key: "status", header: "Status",
      render: (row) => (
        <span>
          {row.processStatus !== "ready" && row.status === "pending" ? (
            <StatusBadge label={PROCESS_STATUS_LABEL[row.processStatus]} variant={PROCESS_STATUS_VARIANT[row.processStatus]} />
          ) : (
            <StatusBadge
              label={row.status === "approved" && row.category ? `${RECEIPT_STATUS_LABEL.approved} · ${categoryLabel(row.category)}`
                : row.status === "approved" && row.paymentNumber ? `${RECEIPT_STATUS_LABEL.approved} · Penerimaan kas`
                : RECEIPT_STATUS_LABEL[row.status]}
              variant={RECEIPT_STATUS_VARIANT[row.status]} />
          )}
          {row.duplicateOf && <span className="mt-0.5 block text-2xs text-rust-ink">Bukti transfer ganda</span>}
          {row.note && <span className="mt-0.5 block max-w-xs truncate text-2xs text-ink-muted" title={row.note}>{row.note}</span>}
        </span>
      ),
    },
    {
      // An expense filed from a receipt, or the payment a pangkalan's bukti
      // transfer was recorded as.
      key: "expense", header: "Dicatat sebagai",
      render: (row) => row.expenseNumber
        ? <Link className="data text-xs text-ink underline-offset-2 hover:underline" to={`/expenses?q=${encodeURIComponent(row.expenseNumber)}`}>{row.expenseNumber}</Link>
        : row.paymentNumber
          ? <Link className="data text-xs text-ink underline-offset-2 hover:underline" to={`/payments?q=${encodeURIComponent(row.paymentNumber)}`}>{row.paymentNumber}</Link>
          : <span className="text-2xs text-ink-muted">—</span>,
    },
    {
      key: "action", header: "",
      render: (row) => isReviewable(row) ? (
        <CanAccess permission={PERMISSIONS.OCR_VERIFY}>
          <Button size="sm" variant="outline" onClick={() => setReviewing(row)}><ScanLine className="h-3.5 w-3.5" />Periksa</Button>
        </CanAccess>
      ) : null,
    },
  ];

  const canVerify = useAuthStore((state) => state.hasPermission(PERMISSIONS.OCR_VERIFY));

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Keuangan"
        title="Bukti & Struk"
        description={
          // Someone who cannot verify -- a sopir -- uploads and waits; telling
          // them to check and archive describes the office's half of the job.
          canVerify
            ? "Unggah foto struk, bukti transfer, atau PDF nota. Foto dibaca otomatis; periksa isinya. Struk dicatat sebagai pengeluaran, bukti transfer pangkalan dicatat di Penerimaan Kas."
            : "Unggah foto struk atau PDF nota dari perjalanan. Foto dibaca otomatis; kantor memeriksa dan mencatatnya sebagai pengeluaran."
        }
        actions={
          <CanAccess permission={PERMISSIONS.OCR_CREATE}>
            <Button onClick={() => setUploading(true)}><Upload className="h-3.5 w-3.5" />Unggah bukti</Button>
          </CanAccess>
        }
      />
      <Panel>
        <PanelHeader
          title="Antrean bukti"
          hint={`${waiting} menunggu keputusan`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput value={search} onChange={setSearch} placeholder="Nama penerima atau nama berkas" className="w-64" />
              <SelectInput aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as ReceiptStatus | "Semua")}>
                <option value="Semua">Semua status</option>
                {Object.entries(RECEIPT_STATUS_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </SelectInput>
            </div>
          }
        />
        <DataTable columns={columns} data={rows} isLoading={list.isLoading} rowKey={(row) => row.id} pageSize={12}
          defaultSortKey="date" defaultSortDir="desc" dense emptyIcon={ScanLine}
          emptyMessage={search || status !== "Semua" ? "Tidak ada bukti yang cocok" : "Belum ada bukti atau struk"}
          emptyDescription="Unggah struk bahan bakar, tol, parkir, pemeliharaan, atau kas kecil." />
      </Panel>
      <UploadReceiptDialog open={uploading} onClose={() => setUploading(false)} onUploaded={refresh} />
      <ReviewReceiptDialog receipt={reviewing} onClose={() => setReviewing(null)} onReviewed={refresh} />
      {previewDialog}
    </div>
  );
}
