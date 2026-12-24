import { supabase } from "./supabase";
import type {
  CashControlStatus,
  CashMethod,
  CashMethodCount,
  CashMovement,
  CashSession,
  CashSessionClose,
  CashSessionDetail,
  CashSessionHistoryItem,
  CashSessionHistoryPage,
} from "./types";

type RpcError = { code?: string; message?: string };
type CashRpc = {
  rpc: (
    name: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: RpcError | null }>;
};
const rpc = supabase as unknown as CashRpc;
const CASH_METHODS: CashMethod[] = ["efectivo", "tarjeta", "transferencia", "otro", "cheque"];

export class CashControlError extends Error {
  readonly kind: "denied" | "disabled" | "validation" | "already-open" | "unavailable";
  constructor(kind: CashControlError["kind"]) {
    super(
      kind === "denied"
        ? "No tienes permiso para consultar o administrar la caja."
        : kind === "disabled"
          ? "El control de caja está desactivado o no hay una jornada abierta."
          : kind === "validation"
            ? "Revisa los datos de caja e inténtalo de nuevo."
            : kind === "already-open"
              ? "Ya hay un turno de caja abierto."
              : "No se pudo completar la operación de caja. Intenta de nuevo.",
    );
    this.name = "CashControlError";
    this.kind = kind;
  }
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new CashControlError("unavailable");
  return value as Record<string, unknown>;
}
function string(value: unknown, optional = false): string {
  if (typeof value === "string") return value;
  if (optional && value == null) return "";
  throw new CashControlError("unavailable");
}
function decimal(value: unknown): string {
  const result = string(value);
  if (!/^-?\d{1,12}(?:\.\d{1,2})?$/.test(result)) throw new CashControlError("unavailable");
  return result;
}
function cashMethod(value: unknown): CashMethod {
  if (typeof value === "string" && CASH_METHODS.includes(value as CashMethod))
    return value as CashMethod;
  throw new CashControlError("unavailable");
}
function parseSession(value: unknown): CashSession | null {
  if (value == null) return null;
  const row = object(value);
  if (row.status !== "open" && row.status !== "closed") throw new CashControlError("unavailable");
  return {
    id: string(row.id),
    businessDate: string(row.business_date),
    openingAmount: decimal(row.opening_amount),
    status: row.status,
    openedBy: string(row.opened_by),
    openedByName: string(row.opened_by_name, true),
    openedAt: string(row.opened_at),
    closedBy: row.closed_by == null ? undefined : string(row.closed_by),
    closedByName: row.closed_by_name == null ? undefined : string(row.closed_by_name),
    closedAt: row.closed_at == null ? undefined : string(row.closed_at),
  };
}
function parseCounts(value: unknown): CashMethodCount[] {
  if (!Array.isArray(value)) throw new CashControlError("unavailable");
  return value.map((entry) => {
    const row = object(entry);
    return {
      method: cashMethod(row.method),
      expectedAmount: decimal(row.expected_amount),
      verifiedAmount: decimal(row.verified_amount),
      difference: decimal(row.difference),
    };
  });
}
function parseRecordMap(value: unknown): Record<string, string> {
  if (value == null) return {};
  const row = object(value);
  return Object.fromEntries(Object.entries(row).map(([key, amount]) => [key, decimal(amount)]));
}
function throwRpc(error: RpcError): never {
  if (error.code === "42501") throw new CashControlError("denied");
  if (error.code === "22023") throw new CashControlError("validation");
  if (error.code === "55000") throw new CashControlError("disabled");
  if (error.code === "23505" && error.message === "cash_session_already_opened")
    throw new CashControlError("already-open");
  throw new CashControlError("unavailable");
}
async function invoke(name: string, args?: Record<string, unknown>): Promise<unknown> {
  try {
    const { data, error } = await rpc.rpc(name, args);
    if (error) throwRpc(error);
    return data;
  } catch (error) {
    if (error instanceof CashControlError) throw error;
    throw new CashControlError("unavailable");
  }
}

export async function loadCashControlStatus(): Promise<CashControlStatus> {
  const row = object(await invoke("get_cash_control_status"));
  if (typeof row.enabled !== "boolean") throw new CashControlError("unavailable");
  return {
    enabled: row.enabled,
    businessDate: string(row.business_date),
    session: parseSession(row.session),
  };
}

export async function openCashSession(input: { openingAmount: string; idempotencyKey: string }) {
  const row = object(
    await invoke("open_cash_session", {
      p_request: {
        opening_amount: input.openingAmount,
        idempotency_key: input.idempotencyKey,
      },
    }),
  );
  return {
    sessionId: string(row.session_id),
    businessDate: string(row.business_date),
    openingAmount: decimal(row.opening_amount),
  };
}

export async function postCashMovement(input: {
  direction: "entrada" | "salida";
  method: CashMethod;
  amount: string;
  concept: string;
  idempotencyKey: string;
}) {
  const row = object(
    await invoke("post_cash_movement", {
      p_request: {
        direction: input.direction,
        method: input.method,
        amount: input.amount,
        concept: input.concept,
        idempotency_key: input.idempotencyKey,
      },
    }),
  );
  return { movementId: string(row.movement_id), sessionId: string(row.session_id) };
}

export async function closeCashSession(input: {
  sessionId: string;
  verified: Record<CashMethod, string>;
  reason: string;
  idempotencyKey: string;
}): Promise<CashSessionClose> {
  const row = object(
    await invoke("close_cash_session", {
      p_request: {
        session_id: input.sessionId,
        counts: CASH_METHODS.map((method) => ({ method, verified_amount: input.verified[method] })),
        reason: input.reason,
        idempotency_key: input.idempotencyKey,
      },
    }),
  );
  return {
    sessionId: string(row.session_id),
    counts: parseCounts(row.counts),
    creditSalesTotal: decimal(row.credit_sales_total),
    annulmentsByMethod: parseRecordMap(row.annulments_by_method),
    reason: row.reason == null ? null : string(row.reason),
    closedBy: string(row.closed_by),
    closedByName: "",
    closedAt: string(row.closed_at),
  };
}

export async function listCashSessions(input: {
  from?: string | null;
  to?: string | null;
  responsible?: string | null;
  status?: "open" | "closed" | null;
  result?: "sin_diferencias" | "con_diferencias" | null;
  page?: number;
  pageSize?: number;
}): Promise<CashSessionHistoryPage> {
  const row = object(
    await invoke("list_cash_sessions", {
      p_from: input.from ?? null,
      p_to: input.to ?? null,
      p_responsible: input.responsible ?? null,
      p_status: input.status ?? null,
      p_result: input.result ?? null,
      p_page: input.page ?? 1,
      p_page_size: input.pageSize ?? 20,
    }),
  );
  if (!Array.isArray(row.items)) throw new CashControlError("unavailable");
  const items = row.items.map((value): CashSessionHistoryItem => {
    const item = object(value);
    const session = parseSession(item);
    if (!session) throw new CashControlError("unavailable");
    return {
      ...session,
      reason: item.reason == null ? null : string(item.reason),
      creditSalesTotal: item.credit_sales_total == null ? null : decimal(item.credit_sales_total),
      annulmentsByMethod: parseRecordMap(item.annulments_by_method),
      counts: parseCounts(item.counts),
      hasDifference: item.has_difference === true,
    };
  });
  return {
    page: Number(row.page),
    pageSize: Number(row.page_size),
    totalCount: Number(row.total_count),
    items,
  };
}

export async function loadCashSessionDetail(sessionId: string): Promise<CashSessionDetail> {
  const row = object(await invoke("get_cash_session_detail", { p_session_id: sessionId }));
  const session = parseSession(row.session);
  if (!session || !Array.isArray(row.movements)) throw new CashControlError("unavailable");
  const movements: CashMovement[] = row.movements.map((entry) => {
    const item = object(entry);
    if (item.direction !== "entrada" && item.direction !== "salida")
      throw new CashControlError("unavailable");
    return {
      id: string(item.id),
      sessionId: session.id,
      direction: item.direction,
      method: cashMethod(item.method),
      amount: decimal(item.amount),
      concept: string(item.concept),
      actorId: string(item.actor_id),
      actorName: string(item.actor_name, true),
      createdAt: string(item.created_at),
    };
  });
  const close = row.closure == null ? null : object(row.closure);
  const closure = close
    ? {
        sessionId: session.id,
        counts: parseCounts(close.counts),
        creditSalesTotal: decimal(close.credit_sales_total),
        annulmentsByMethod: parseRecordMap(close.annulments_by_method),
        reason: close.reason == null ? null : string(close.reason),
        closedBy: string(close.closed_by),
        closedByName: string(close.closed_by_name, true),
        closedAt: string(close.closed_at),
      }
    : null;
  return { session, movements, closure };
}

export async function loadCashClosePreview(sessionId: string): Promise<{
  counts: Array<Pick<CashMethodCount, "method" | "expectedAmount">>;
  creditSalesTotal: string;
  annulmentsByMethod: Record<string, string>;
}> {
  const row = object(await invoke("get_cash_session_close_preview", { p_session_id: sessionId }));
  const counts = parseCounts(
    (Array.isArray(row.counts) ? row.counts : []).map((entry) => {
      const item = object(entry);
      return {
        method: item.method,
        expected_amount: item.expected_amount,
        verified_amount: "0.00",
        difference: "0.00",
      };
    }),
  ).map(({ method, expectedAmount }) => ({ method, expectedAmount }));
  if (
    counts.length !== CASH_METHODS.length ||
    CASH_METHODS.some((method) => !counts.some((count) => count.method === method))
  ) {
    throw new CashControlError("unavailable");
  }
  return {
    counts,
    creditSalesTotal: decimal(row.credit_sales_total),
    annulmentsByMethod: parseRecordMap(row.annulments_by_method),
  };
}

export async function listCashSessionResponsibles(): Promise<Array<{ id: string; name: string }>> {
  const value = await invoke("list_cash_session_responsibles");
  if (!Array.isArray(value)) throw new CashControlError("unavailable");
  return value.map((entry) => {
    const row = object(entry);
    return { id: string(row.id), name: string(row.name, true) };
  });
}
