/**
 * Cylinder loans against the real API: GET|POST /cylinder-loans,
 * GET /cylinder-loans/balances, POST /cylinder-loans/:id/reverse.
 */
import { getAllPages, getList, getOne, send } from "@/lib/api";
import type {
  CylinderLoanApi, LoanBalance, LoanEntry, LoanEventType, LoanOptions, LoanPage, RecordLoanInput,
} from "./contract";

const PAGE_SIZE = 20;

interface LoanWire {
  id: string;
  event_type: LoanEventType;
  quantity: number;
  event_date: string;
  supplier_id: string;
  supplier_name?: string;
  product_id: string;
  product_name?: string;
  notes?: string;
  reversal_of_id?: string;
  reversed: boolean;
  recorded_late: boolean;
  recorded_by?: string;
  created_at: string;
}

interface BalanceWire {
  supplier_id: string;
  supplier_name?: string;
  product_id: string;
  product_name?: string;
  outstanding: number;
  open_since: string;
  days_open: number;
}

function toEntry(row: LoanWire): LoanEntry {
  return {
    id: row.id,
    eventType: row.event_type,
    quantity: row.quantity,
    eventDate: row.event_date,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    productId: row.product_id,
    productName: row.product_name,
    notes: row.notes,
    reversalOfId: row.reversal_of_id,
    reversed: row.reversed,
    recordedLate: row.recorded_late,
    recordedBy: row.recorded_by,
    createdAt: row.created_at,
  };
}

function toBalance(row: BalanceWire): LoanBalance {
  return {
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    productId: row.product_id,
    productName: row.product_name,
    outstanding: row.outstanding,
    openSince: row.open_since,
    daysOpen: row.days_open,
  };
}

async function getBalances(): Promise<LoanBalance[]> {
  return ((await getOne<BalanceWire[]>("/cylinder-loans/balances")) ?? []).map(toBalance);
}

async function getEntries(page: number): Promise<LoanPage> {
  // Newest day first; the id breaks ties the same way on the server.
  const result = await getList<LoanWire>("/cylinder-loans", {
    page,
    pageSize: PAGE_SIZE,
    sort: [{ field: "event_date", direction: "desc" }],
  });
  return { items: result.items.map(toEntry), page, hasNext: result.pagination.has_next };
}

async function getEntriesThrough(date: string): Promise<{ entries: LoanEntry[]; truncated: boolean }> {
  const result = await getAllPages<LoanWire>(
    "/cylinder-loans",
    {
      sort: [{ field: "event_date", direction: "asc" }],
      filters: [{ field: "date", operator: "lte", value: date }],
    },
    // 5,000 entries: years of a busy agency. Past it the export is refused
    // rather than produced with an opening balance that is wrong.
    { maxPages: 50 },
  );
  return { entries: result.items.map(toEntry), truncated: result.truncated };
}

async function getOptions(): Promise<LoanOptions> {
  const options = await getOne<{ lenders: LoanOptions["lenders"] | null; products: LoanOptions["products"] | null }>(
    "/cylinder-loans/options",
  );
  return { lenders: options?.lenders ?? [], products: options?.products ?? [] };
}

async function recordLoan(input: RecordLoanInput): Promise<LoanEntry> {
  return toEntry(
    await send<LoanWire>("post", "/cylinder-loans", {
      supplier_id: input.supplierId,
      product_id: input.productId,
      kind: input.kind,
      quantity: input.quantity,
      event_date: input.eventDate,
      notes: input.notes?.trim() || undefined,
    }),
  );
}

async function reverseLoan(id: string, reason: string): Promise<LoanEntry> {
  return toEntry(await send<LoanWire>("post", `/cylinder-loans/${id}/reverse`, { reason }));
}

export const cylinderLoanApiHttp: CylinderLoanApi = { getBalances, getEntries, getEntriesThrough, getOptions, recordLoan, reverseLoan };
