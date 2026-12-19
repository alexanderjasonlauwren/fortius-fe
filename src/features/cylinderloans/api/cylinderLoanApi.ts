import { cylinderLoanApiHttp } from "./cylinderLoanApi.http";
import type { CylinderLoanApi } from "./contract";

export type { LoanBalance, LoanEntry, LoanEventType, LoanKind, LoanOption, LoanOptions, LoanPage, RecordLoanInput } from "./contract";

const api: CylinderLoanApi = cylinderLoanApiHttp;

export const getLoanBalances = api.getBalances.bind(api);
export const getLoanEntries = api.getEntries.bind(api);
export const getLoanEntriesThrough = api.getEntriesThrough.bind(api);
export const getLoanOptions = api.getOptions.bind(api);
export const recordLoan = api.recordLoan.bind(api);
export const reverseLoan = api.reverseLoan.bind(api);
