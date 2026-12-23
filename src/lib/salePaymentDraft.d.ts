import type { SalePaymentAllocation, SalePaymentMethod } from "./types";

export type SalePaymentAmounts = Partial<Record<SalePaymentMethod, string>>;
export function normalizeSalePaymentAllocations(
  amounts: SalePaymentAmounts,
): SalePaymentAllocation[];
export function calculateSalePaymentDraft(
  total: number | string,
  amounts: SalePaymentAmounts,
  cashReceived?: string,
): {
  allocations: SalePaymentAllocation[];
  valid: boolean;
  complete: boolean;
  remaining: string | null;
  change: string | null;
  cashAllocation: string;
  cashTenderSufficient: boolean;
};
