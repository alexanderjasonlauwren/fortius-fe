import type { TenancyApi } from "./contract";
import * as httpApi from "./tenancyApi.http";

const api: TenancyApi = httpApi;

export const getTenants = api.getTenants;
export const getTenant = api.getTenant;
export const createTenant = api.createTenant;
export const updateTenant = api.updateTenant;
export const deactivateTenant = api.deactivateTenant;
export const getBranches = api.getBranches;
export const saveBranch = api.saveBranch;
export const deleteBranch = api.deleteBranch;
