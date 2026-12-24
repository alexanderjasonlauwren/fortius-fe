import { vehicleCostWire } from "@/features/vehiclecosts/lib/vehicleCost";
import { absoluteApiLink, getAllPages, getOne, send, upload } from "@/lib/api";
import type { ExpenseCategory } from "@/features/expenses/api/contract";
import type {
  Confidence, DocumentType, OcrApi, ProcessStatus, ReceiptCorrections, ReceiptExtraction, ReceiptStatus,
  ReviewReceiptInput, ReviewReceiptResult, UploadReceiptInput,
} from "./contract";

interface ExtractionResponse {
  id: string;
  merchant_name?: string;
  txn_date?: string;
  total_amount?: number;
  created_at: string;
  file_name?: string;
  has_file?: boolean;
  last_status?: Exclude<ReceiptStatus, "pending">;
  last_note?: string;
  expense_id?: string;
  expense_number?: string;
  process_status?: ProcessStatus;
  process_error?: string;
  engine?: string;
  document_type?: DocumentType;
  subtotal?: number;
  tax_amount?: number;
  reference_no?: string;
  payment_method?: string;
  needs_review?: boolean;
  review_reasons?: string[];
  confidence?: Record<string, Confidence>;
  evidence?: Record<string, string>;
  suggested_category?: string;
  suggested_expense_category?: string;
  duplicate_of?: string;
  archived?: boolean;
  payment_id?: string;
  payment_number?: string;
  transfer?: {
    bank?: string;
    sender_name?: string;
    sender_account?: string;
    recipient_name?: string;
    customer_id?: string;
    biller_name?: string;
    outlet?: { id: string; name: string; matched_by?: "id" | "name" };
    channel?: string;
    reference?: string;
    journal_number?: string;
    quantity?: number;
    delivery_date?: string;
    remaining_quota?: number;
    planned_stop?: { plan_number: string; quantity: number; amount?: number };
  };
}

interface ArchiveResponse {
  id: string;
  extraction_id: string;
  /** Absent for a transfer proof filed under a payment. */
  category?: ExpenseCategory;
  archived_at: string;
}

interface VerificationResponse {
  extraction_id: string;
  archive_id?: string;
  expense_id?: string;
  expense_error?: string;
}

function toReceipt(row: ExtractionResponse, category?: ExpenseCategory): ReceiptExtraction {
  return {
    id: row.id,
    fileName: row.file_name,
    hasFile: !!row.has_file,
    merchantName: row.merchant_name,
    txnDate: row.txn_date,
    totalAmount: row.total_amount,
    createdAt: row.created_at,
    status: row.last_status ?? "pending",
    note: row.last_note,
    category,
    expenseId: row.expense_id,
    expenseNumber: row.expense_number,
    // A server without the engine field predates it: everything was typed.
    processStatus: row.process_status ?? "ready",
    processError: row.process_error,
    engine: row.engine,
    documentType: row.document_type,
    subtotal: row.subtotal,
    taxAmount: row.tax_amount,
    referenceNo: row.reference_no,
    paymentMethod: row.payment_method,
    needsReview: row.needs_review,
    reviewReasons: row.review_reasons ?? [],
    confidence: row.confidence ?? {},
    evidence: row.evidence ?? {},
    suggestedCategory: row.suggested_category,
    suggestedExpenseCategory: row.suggested_expense_category,
    duplicateOf: row.duplicate_of,
    archived: !!row.archived,
    paymentId: row.payment_id,
    paymentNumber: row.payment_number,
    transfer: row.transfer && {
      bank: row.transfer.bank,
      senderName: row.transfer.sender_name,
      senderAccount: row.transfer.sender_account,
      recipientName: row.transfer.recipient_name,
      customerId: row.transfer.customer_id,
      billerName: row.transfer.biller_name,
      outlet: row.transfer.outlet && {
        id: row.transfer.outlet.id,
        name: row.transfer.outlet.name,
        matchedBy: row.transfer.outlet.matched_by ?? "id",
      },
      channel: row.transfer.channel,
      reference: row.transfer.reference,
      journalNumber: row.transfer.journal_number,
      quantity: row.transfer.quantity,
      deliveryDate: row.transfer.delivery_date,
      remainingQuota: row.transfer.remaining_quota,
      plannedStop: row.transfer.planned_stop && {
        planNumber: row.transfer.planned_stop.plan_number,
        quantity: row.transfer.planned_stop.quantity,
        amount: row.transfer.planned_stop.amount,
      },
    },
  };
}

function toCorrections(c?: ReceiptCorrections) {
  if (!c) return undefined;
  const body = {
    merchant_name: c.merchantName,
    txn_date: c.txnDate,
    total_amount: c.totalAmount,
    reference_no: c.referenceNo,
  };
  return Object.values(body).some((v) => v !== undefined) ? body : undefined;
}

async function getReceipts(search?: string): Promise<ReceiptExtraction[]> {
  const [extractions, archive] = await Promise.all([
    // Whole lists: the queue filters by review status here, which the server
    // cannot, and receipts arrive a few a day. Reading the newest 100 hid an
    // older receipt still waiting for review (fixed 2026-11-02).
    getAllPages<ExtractionResponse>("/ocr/extractions", {
      search: search?.trim() || undefined, sort: [{ field: "created_at", direction: "desc" }],
    }),
    getAllPages<ArchiveResponse>("/ocr/archive", { sort: [{ field: "archived_at", direction: "desc" }] }),
  ]);
  const categoryOf = new Map(
    archive.items.flatMap((row) => (row.category ? [[row.extraction_id, row.category] as const] : [])),
  );
  return extractions.items.map((row) => toReceipt(row, categoryOf.get(row.id)));
}

/** Values are read by the engine, or typed while reviewing; never at upload. */
async function uploadReceipt(input: UploadReceiptInput): Promise<ReceiptExtraction> {
  const fields: Record<string, string> = {};
  if (input.documentType && input.documentType !== "auto") fields.document_type = input.documentType;
  const row = await upload<ExtractionResponse>("/ocr/inbox/upload", input.file, "file", undefined, fields);
  return toReceipt(row);
}

async function reviewReceipt(input: ReviewReceiptInput): Promise<ReviewReceiptResult> {
  const approving = input.outcome === "approved";
  const result = await send<VerificationResponse>("post", `/ocr/extractions/${input.id}/verify`, {
    verification_status: input.outcome,
    note: input.note?.trim() || undefined,
    corrections: toCorrections(input.corrections),
    category: approving ? input.category : undefined,
    create_expense: approving && input.expense ? {
      payment_mode: input.expense.paymentMode,
      bank_account_id: input.expense.bankAccountId || undefined,
      incurred_at: input.expense.incurredAt,
      description: input.expense.description || undefined,
      ...vehicleCostWire(input.expense),
    } : undefined,
    review_seconds: input.reviewSeconds,
  });
  return {
    extractionId: result.extraction_id,
    archiveId: result.archive_id,
    expenseId: result.expense_id,
    expenseError: result.expense_error,
  };
}

/** Made absolute by absoluteApiLink, as attachment links are. */
async function receiptFileUrl(id: string): Promise<string> {
  const { url } = await getOne<{ url: string }>(`/ocr/extractions/${id}/file`);
  return absoluteApiLink(url);
}

async function uploadTransferProof(file: File): Promise<ReceiptExtraction> {
  return toReceipt(await upload<ExtractionResponse>("/ocr/transfer-proofs", file, "file"));
}

async function getTransferProof(id: string): Promise<ReceiptExtraction> {
  return toReceipt(await getOne<ExtractionResponse>(`/ocr/transfer-proofs/${id}`));
}

async function getTransferProofs(): Promise<ReceiptExtraction[]> {
  return (await getOne<ExtractionResponse[]>("/ocr/transfer-proofs")).map((row) => toReceipt(row));
}

async function transferProofFileUrl(id: string): Promise<string> {
  const { url } = await getOne<{ url: string }>(`/ocr/transfer-proofs/${id}/file`);
  return absoluteApiLink(url);
}

export const ocrApiHttp: OcrApi = {
  getReceipts, uploadReceipt, reviewReceipt, receiptFileUrl,
  uploadTransferProof, getTransferProof, getTransferProofs, transferProofFileUrl,
};
