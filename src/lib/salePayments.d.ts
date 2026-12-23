import type { SalePaymentAllocation, SalePaymentMethod } from "./types";

export function parseSalePaymentAllocations(value: unknown): SalePaymentAllocation[];
export function salePaymentMethodLabel(method: SalePaymentMethod | string): string | null;
