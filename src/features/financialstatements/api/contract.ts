/**
 * What every financial-statement adapter must provide.
 *
 * Mirrors fortius-backend's internal/entities/financialstatement package
 * field for field.
 */

export type StatementLineKind =
  | "header"
  | "accounts"
  | "subtotal"
  | "inventory_change"
  | "inventory_opening"
  | "inventory_purchases"
  | "inventory_closing"
  | "current_year_earnings"
  | "retained_earnings";

export interface AccountAmount {
  accountId: string;
  code: string;
  name: string;
  amount: number;
}

/** Named rather than inlined so a Komparasi UI can read `stmt.compare.label`
 *  as the column header, same shape across all three kinds. */
export interface CompareInfo {
  kind: "external" | "prior_period" | "prior_year";
  label: string;
}

/** A line the compared book prints that our own layout has no code for --
 *  grouped under the layout line it was imported against (parentCode).
 *  Ours is implicitly zero. */
export interface ExtraCompareLine {
  parentCode: string;
  label: string;
  amount: number;
}

export interface StatementLine {
  code: string;
  label: string;
  kind: StatementLineKind;
  parentCode: string | null;
  level: number;
  isBold: boolean;
  noteNumber: number | null;
  amount: number;
  ratio: number | null;
  accounts: AccountAmount[];

  /** Set only when the request named a `compare`. */
  compareAmount?: number;
  variance?: number;
  keterangan?: string;
}

export interface StatementWarning {
  code: "UNMAPPED_ACCOUNT" | "NET_INCOME_MISMATCH" | "NOT_BALANCED" | "DOUBLE_MAPPED" | "INVENTORY_PURCHASES_MISMATCH";
  message: string;
  accountCode?: string;
  amount?: number;
}

export interface StatementPeriod {
  from?: string;
  to?: string;
  asOf?: string;
}

export interface LayoutRef {
  code: string;
  name: string;
}

export interface Statement {
  layout: LayoutRef;
  period: StatementPeriod;
  company: { legalName: string };
  lines: StatementLine[];
  balanced: boolean;
  warnings: StatementWarning[];

  compare?: CompareInfo;
  extraCompareLines?: ExtraCompareLine[];
}

export type ProfitAndLossStatement = Statement;
export type BalanceSheetStatement = Statement;

export interface NoteLeaf {
  code: string;
  name: string;
  amount: number;

  compareAmount?: number;
  variance?: number;
}

export interface StatementNote {
  noteNumber: number;
  lineCode: string;
  label: string;
  total: number;
  leaves: NoteLeaf[];

  /** One explanatory text per note (matching the per-layout-line
   *  granularity Statement.Line's own Keterangan uses), not per leaf. */
  keterangan?: string;
}

export interface NotesStatement {
  asOf: string;
  company: { legalName: string };
  notes: StatementNote[];

  compare?: CompareInfo;
  extraCompareLines?: ExtraCompareLine[];
}

export interface GeneralLedgerLine {
  journalId: string;
  journalNumber: string;
  accountCode: string;
  date: string;
  description: string;
  sourceType: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface GeneralLedgerPage {
  accountCode: string;
  accountName: string;
  from: string;
  to: string;
  openingBalance: number;
  lines: GeneralLedgerLine[];
  /** Lines matching the search and direction, on every page. */
  total: number;
  limit: number;
  offset: number;
  /** Debit and credit of every matching line, on every page. */
  totalDebit: number;
  totalCredit: number;
}

/** "in" is debit lines (money into a kas/bank account), "out" credit lines. */
export type LedgerDirection = "in" | "out";

/** `external:<uuid>`, `prior_period` or `prior_year` -- same grammar the
 *  backend's own `compare` query param uses everywhere it appears. */
export type CompareSource = string;

/** A layout a statement can be drawn on: the default of its kind, or one
 *  kept for reading an older period (the FY2025 format). */
export interface LayoutOption {
  code: string;
  name: string;
  kind: "profit_loss" | "balance_sheet";
  isDefault: boolean;
}

export interface FinancialStatementsApi {
  getLayouts(): Promise<LayoutOption[]>;
  getProfitAndLoss(input: {
    from: string;
    to: string;
    layout?: string;
    branchId?: string;
    compare?: CompareSource;
  }): Promise<ProfitAndLossStatement>;
  getBalanceSheet(input: {
    asOf: string;
    layout?: string;
    branchId?: string;
    compare?: CompareSource;
  }): Promise<BalanceSheetStatement>;
  getBalanceSheetNotes(input: { asOf: string; layout?: string; compare?: CompareSource }): Promise<NotesStatement>;
  getGeneralLedger(input: {
    accountId: string;
    from: string;
    to: string;
    limit?: number;
    offset?: number;
    /** Journal number, description or the source document's number. */
    search?: string;
    direction?: LedgerDirection;
  }): Promise<GeneralLedgerPage>;
  /** Downloads the .xlsx package the backend renders, as a browser save. */
  downloadPackage(input: {
    fiscalYear?: number;
    dateFrom?: string;
    dateTo?: string;
    asOf?: string;
    branchId?: string;
    compare?: CompareSource;
    /** Layouts to draw the two statements on; omitted means each default. */
    layoutProfitLoss?: string;
    layoutBalanceSheet?: string;
  }): Promise<void>;
}
