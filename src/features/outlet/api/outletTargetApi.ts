import type { OutletTargetApi } from "./outletTargetApi.contract";
import { outletTargetApiHttp } from "./outletTargetApi.http";

const api: OutletTargetApi = outletTargetApiHttp;

export const getOutletTargets = api.getOutletTargets;
export const saveOutletTargets = api.saveOutletTargets;
