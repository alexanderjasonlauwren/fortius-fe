import { getOne, getPage, send, upload, type Paged } from "@/lib/api";
import type {
  DeliveryStatus, RecordRedemptionInput, RedemptionApi, RedemptionReading, RedemptionView,
} from "./contract";

interface DeliveryResponse {
  id: string;
  line_no: number;
  product_id: string;
  product_code: string;
  product_name: string;
  delivery_date: string;
  quantity: number;
  amount: number;
  unit_cost: number;
  delivery_number?: string;
  description?: string;
  status: DeliveryStatus;
  received_at?: string;
}

interface RedemptionResponse {
  id: string;
  redemption_number: string;
  sa_number: string;
  schedule_agreement_id?: string;
  transaction_reference: string;
  paid_on: string;
  bank_account_name?: string;
  net_price?: number;
  ppn?: number;
  pbbkb?: number;
  pph?: number;
  dn_cn_value?: number;
  total_debit: number;
  total_quantity: number;
  received_quantity: number;
  depot?: string;
  ship_to?: string;
  notes?: string;
  status: "posted" | "void";
  void_reason?: string;
  deliveries?: DeliveryResponse[];
  warnings?: string[];
  version: number;
}

export function toView(r: RedemptionResponse): RedemptionView {
  return {
    id: r.id,
    redemptionNumber: r.redemption_number,
    saNumber: r.sa_number,
    scheduleAgreementId: r.schedule_agreement_id,
    transactionReference: r.transaction_reference,
    paidOn: r.paid_on.slice(0, 10),
    bankAccountName: r.bank_account_name,
    netPrice: r.net_price,
    ppn: r.ppn,
    pbbkb: r.pbbkb,
    pph: r.pph,
    dnCnValue: r.dn_cn_value,
    totalDebit: r.total_debit,
    totalQuantity: r.total_quantity,
    receivedQuantity: r.received_quantity,
    depot: r.depot,
    shipTo: r.ship_to,
    notes: r.notes,
    status: r.status,
    voidReason: r.void_reason,
    deliveries: (r.deliveries ?? []).map((d) => ({
      id: d.id,
      lineNo: d.line_no,
      productId: d.product_id,
      productCode: d.product_code,
      productName: d.product_name,
      deliveryDate: d.delivery_date.slice(0, 10),
      quantity: d.quantity,
      amount: d.amount,
      unitCost: d.unit_cost,
      deliveryNumber: d.delivery_number,
      description: d.description,
      status: d.status,
      receivedAt: d.received_at,
    })),
    warnings: r.warnings ?? [],
    version: r.version,
  };
}

const blank = (s?: string) => (s && s.trim() ? s.trim() : undefined);

async function getRedemptions(search: string, page: number): Promise<Paged<RedemptionView>> {
  return getPage<RedemptionResponse, RedemptionView>("/sa-redemptions", {
    page,
    pageSize: 50,
    sort: [{ field: "paid_on", direction: "desc" }],
    search: search || undefined,
  }, toView);
}

async function getRedemption(id: string): Promise<RedemptionView> {
  return toView(await getOne<RedemptionResponse>(`/sa-redemptions/${id}`));
}

async function recordRedemption(input: RecordRedemptionInput): Promise<RedemptionView> {
  return toView(await send<RedemptionResponse>("post", "/sa-redemptions", {
    branch_id: input.branchId,
    sa_number: input.saNumber.trim(),
    transaction_reference: input.transactionReference.trim(),
    paid_on: input.paidOn,
    bank_account_id: input.bankAccountId || undefined,
    net_price: input.netPrice,
    ppn: input.ppn,
    pbbkb: input.pbbkb,
    pph: input.pph,
    dn_cn_value: input.dnCnValue,
    total_debit: input.totalDebit,
    depot: blank(input.depot),
    ship_to: blank(input.shipTo),
    notes: blank(input.notes),
    deliveries: input.deliveries.map((d) => ({
      product_id: d.productId,
      delivery_date: d.deliveryDate,
      quantity: d.quantity,
      amount: d.amount,
      delivery_number: blank(d.deliveryNumber),
      description: blank(d.description),
    })),
    reading_id: input.readingId || undefined,
    reviewed: input.reviewed || undefined,
  }));
}

interface ReadingResponse {
  id: string;
  file_name: string;
  engine_version: string;
  read_method: string;
  executed: boolean;
  needs_review: boolean;
  review_reasons: string[] | null;
  already_recorded: boolean;
  draft: {
    sa_number: string | null;
    transaction_reference: string | null;
    paid_on: string | null;
    bank_account_id: string | null;
    net_price: number | null;
    ppn: number | null;
    pbbkb: number | null;
    pph: number | null;
    dn_cn_value: number | null;
    total_debit: number | null;
    depot: string | null;
    ship_to: string | null;
  };
  deliveries: {
    product_id: string | null;
    delivery_date: string | null;
    quantity: number | null;
    amount: number | null;
    delivery_number: string | null;
    description: string | null;
    evidence: string;
  }[] | null;
  warnings: string[] | null;
}

const orUndefined = <T,>(v: T | null | undefined): T | undefined => (v === null ? undefined : v);

/** The engine reads up to 15 MB; an OCR fallback can take half a minute. */
async function readRedemptionPdf(file: File): Promise<RedemptionReading> {
  const r = await upload<ReadingResponse>("/sa-redemptions/read", file, "file", 95_000);
  const d = r.draft;
  return {
    id: r.id,
    fileName: r.file_name,
    engineVersion: r.engine_version,
    readMethod: r.read_method,
    executed: r.executed,
    needsReview: r.needs_review,
    reviewReasons: r.review_reasons ?? [],
    alreadyRecorded: r.already_recorded,
    draft: {
      saNumber: orUndefined(d.sa_number), transactionReference: orUndefined(d.transaction_reference),
      paidOn: orUndefined(d.paid_on), bankAccountId: orUndefined(d.bank_account_id),
      netPrice: orUndefined(d.net_price), ppn: orUndefined(d.ppn), pbbkb: orUndefined(d.pbbkb), pph: orUndefined(d.pph),
      dnCnValue: orUndefined(d.dn_cn_value), totalDebit: orUndefined(d.total_debit),
      depot: orUndefined(d.depot), shipTo: orUndefined(d.ship_to),
    },
    deliveries: (r.deliveries ?? []).map((l) => ({
      productId: orUndefined(l.product_id), deliveryDate: orUndefined(l.delivery_date), quantity: orUndefined(l.quantity),
      amount: orUndefined(l.amount), deliveryNumber: orUndefined(l.delivery_number),
      description: orUndefined(l.description), evidence: l.evidence,
    })),
    warnings: r.warnings ?? [],
  };
}

async function receiveDeliveries(id: string, deliveryIds?: string[]): Promise<RedemptionView> {
  return toView(await send<RedemptionResponse>("post", `/sa-redemptions/${id}/receive`,
    deliveryIds?.length ? { delivery_ids: deliveryIds } : {}));
}

export const saRedemptionApiHttp: RedemptionApi = {
  getRedemptions, getRedemption, recordRedemption, receiveDeliveries, readRedemptionPdf,
};
