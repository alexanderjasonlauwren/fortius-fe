/**
 * The tally of tabung the agen borrows from a supplier (the SPBE) and hands
 * back. Quantity only: a free, same-day, in-kind loan carries no rupiah and no
 * journal. Entries are never edited; a wrong one is undone by a correction
 * (a reversal) that states why.
 */
export type LoanEventType = "borrow" | "return" | "reversal";

/** The two things an operator records. A reversal is its own action. */
export type LoanKind = "borrow" | "return";

export interface LoanEntry {
  id: string;
  eventType: LoanEventType;
  /** Always positive; eventType says which way it moved. */
  quantity: number;
  /** ISO date the cylinders changed hands. */
  eventDate: string;
  supplierId: string;
  supplierName?: string;
  productId: string;
  productName?: string;
  notes?: string;
  /** Set on a correction: the entry it undoes. */
  reversalOfId?: string;
  /** A later correction undid this entry. */
  reversed: boolean;
  /** Entered on a later day than the one it describes. */
  recordedLate: boolean;
  recordedBy?: string;
  createdAt: string;
}

/** What one supplier still holds of one product. */
export interface LoanBalance {
  supplierId: string;
  supplierName?: string;
  productId: string;
  productName?: string;
  outstanding: number;
  /** The oldest borrow not yet covered by a return (first in, first out). */
  openSince: string;
  daysOpen: number;
}

export interface RecordLoanInput {
  supplierId: string;
  productId: string;
  kind: LoanKind;
  quantity: number;
  /** ISO date; today when absent. */
  eventDate?: string;
  notes?: string;
}

/** One lender or one product the record form can offer. */
export interface LoanOption {
  id: string;
  code: string;
  name: string;
}

/**
 * What the record form offers. Served under the loan permission alone, so a
 * field operator needs no supplier or product grant to fill it in.
 */
export interface LoanOptions {
  lenders: LoanOption[];
  products: LoanOption[];
}

export interface LoanPage {
  items: LoanEntry[];
  page: number;
  hasNext: boolean;
}

export interface CylinderLoanApi {
  getBalances(): Promise<LoanBalance[]>;
  getEntries(page: number): Promise<LoanPage>;
  getOptions(): Promise<LoanOptions>;
  /**
   * Every entry dated on or before `date`, oldest first, for the monthly
   * statement. `truncated` means the walk stopped short: a statement built
   * from part of the history would carry a wrong balance, so callers refuse it.
   */
  getEntriesThrough(date: string): Promise<{ entries: LoanEntry[]; truncated: boolean }>;
  recordLoan(input: RecordLoanInput): Promise<LoanEntry>;
  reverseLoan(id: string, reason: string): Promise<LoanEntry>;
}
