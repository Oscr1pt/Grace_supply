export type CashHistoryDateRange = {
  from: string | null;
  to: string | null;
  error: string | null;
};
export function santoDomingoDate(now?: Date): string;
export function cashHistoryDateRange(
  period: "all" | "today" | "last7" | "month" | "custom",
  customFrom?: string,
  customTo?: string,
  now?: Date,
): CashHistoryDateRange;
