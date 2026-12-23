import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  History,
  RotateCcw,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import {
  CashControlError,
  closeCashSession,
  listCashSessionResponsibles,
  listCashSessions,
  loadCashClosePreview,
  loadCashControlStatus,
  loadCashSessionDetail,
  openCashSession,
  postCashMovement,
} from "@/lib/cashControl";
import { cashHistoryDateRange } from "@/lib/cashPeriods.js";
import type {
  CashControlStatus,
  CashMethod,
  CashSessionDetail,
  CashSessionHistoryPage,
} from "@/lib/types";

const METHODS: Array<{ value: CashMethod; label: string }> = [
  { value: "efectivo", label: "Efectivo" },
  { value: "tarjeta", label: "Tarjeta" },
  { value: "transferencia", label: "Transferencia" },
  { value: "otro", label: "Otro" },
  { value: "cheque", label: "Cheque" },
];
const EMPTY_VERIFIED: Record<CashMethod, string> = {
  efectivo: "",
  tarjeta: "",
  transferencia: "",
  otro: "",
  cheque: "",
};
type CashDialog = "open" | "movement" | "close" | "history" | null;
type HistoryPeriod = "all" | "today" | "last7" | "month" | "custom";

function money(value: string | number) {
  const amount = Number(value);
  return new Intl.NumberFormat("es-DO", {
    style: "currency",
    currency: "DOP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}
function cents(value: string): bigint | null {
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const [whole, fraction = ""] = value.trim().split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}
function dateLabel(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("es-DO", {
    timeZone: "America/Santo_Domingo",
    dateStyle: "medium",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export function CashControlActions() {
  const { user, can } = useAuth();
  const allowed = Boolean(user && can("cash"));
  const [status, setStatus] = useState<CashControlStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<CashDialog>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [openingAmount, setOpeningAmount] = useState("0.00");
  const [direction, setDirection] = useState<"entrada" | "salida">("entrada");
  const [method, setMethod] = useState<CashMethod>("efectivo");
  const [movementAmount, setMovementAmount] = useState("");
  const [concept, setConcept] = useState("");
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof loadCashClosePreview>> | null>(
    null,
  );
  const [previewLoading, setPreviewLoading] = useState(false);
  const [verified, setVerified] = useState<Record<CashMethod, string>>(EMPTY_VERIFIED);
  const [reason, setReason] = useState("");
  const [period, setPeriod] = useState<HistoryPeriod>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [responsible, setResponsible] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterResult, setFilterResult] = useState("all");
  const [responsibles, setResponsibles] = useState<Array<{ id: string; name: string }>>([]);
  const [history, setHistory] = useState<CashSessionHistoryPage | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [detail, setDetail] = useState<CashSessionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const statusRequest = useRef(0);
  const historyRequest = useRef(0);
  const detailRequest = useRef(0);

  const refreshStatus = useCallback(async () => {
    const request = ++statusRequest.current;
    setLoading(true);
    setError(null);
    try {
      const result = await loadCashControlStatus();
      if (request === statusRequest.current) setStatus(result);
    } catch (cause) {
      if (request === statusRequest.current) {
        setError(
          cause instanceof CashControlError
            ? cause.message
            : "No se pudo consultar el estado de caja.",
        );
      }
    } finally {
      if (request === statusRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!allowed || !user?.authUserId) {
      setLoading(false);
      setStatus(null);
      return;
    }
    void refreshStatus();
    return () => {
      statusRequest.current += 1;
    };
  }, [allowed, refreshStatus, user?.authUserId]);

  const dateRange = useMemo(
    () => cashHistoryDateRange(period, customFrom, customTo),
    [customFrom, customTo, period],
  );

  const refreshHistory = useCallback(async () => {
    const request = ++historyRequest.current;
    if (dateRange.error) {
      setHistoryError(dateRange.error);
      setHistory(null);
      return;
    }
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const result = await listCashSessions({
        from: dateRange.from,
        to: dateRange.to,
        responsible: responsible === "all" ? null : responsible,
        status: filterStatus === "all" ? null : (filterStatus as "open" | "closed"),
        result:
          filterResult === "all" ? null : (filterResult as "sin_diferencias" | "con_diferencias"),
        page: historyPage,
        pageSize: 20,
      });
      if (request === historyRequest.current) setHistory(result);
    } catch (cause) {
      if (request === historyRequest.current) {
        setHistory(null);
        setHistoryError(
          cause instanceof CashControlError
            ? cause.message
            : "No se pudo cargar el historial de caja.",
        );
      }
    } finally {
      if (request === historyRequest.current) setHistoryLoading(false);
    }
  }, [dateRange, filterResult, filterStatus, historyPage, responsible]);

  useEffect(() => {
    if (dialog !== "history" || detail) return;
    void refreshHistory();
  }, [detail, dialog, refreshHistory]);

  useEffect(() => {
    let active = true;
    if (dialog !== "history") return;
    void listCashSessionResponsibles()
      .then((result) => {
        if (active) setResponsibles(result);
      })
      .catch(() => {
        if (active) setHistoryError("No se pudieron cargar los responsables de caja.");
      });
    return () => {
      active = false;
    };
  }, [dialog]);

  useEffect(() => {
    let active = true;
    const sessionId = status?.session?.status === "open" ? status.session.id : null;
    if (dialog !== "close" || !sessionId) return;
    setPreviewLoading(true);
    setFormError(null);
    setPreview(null);
    setVerified(EMPTY_VERIFIED);
    setReason("");
    void loadCashClosePreview(sessionId)
      .then((result) => {
        if (active) setPreview(result);
      })
      .catch((cause) => {
        if (active)
          setFormError(
            cause instanceof CashControlError ? cause.message : "No se pudo preparar el cuadre.",
          );
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dialog, status?.session?.id, status?.session?.status]);

  const differences = useMemo(() => {
    if (!preview) return [];
    return preview.counts.filter((count) => {
      const actual = cents(verified[count.method]);
      const expected = cents(count.expectedAmount.replace("-", ""));
      if (actual == null || expected == null) return false;
      const signedExpected = count.expectedAmount.startsWith("-") ? -expected : expected;
      return actual !== signedExpected;
    });
  }, [preview, verified]);
  const verifiedComplete = METHODS.every(({ value }) => cents(verified[value]) != null);

  const submitOpen = async () => {
    setSaving(true);
    setFormError(null);
    try {
      await openCashSession({
        openingAmount: openingAmount.trim(),
        idempotencyKey: crypto.randomUUID(),
      });
      setDialog(null);
      await refreshStatus();
    } catch (cause) {
      setFormError(cause instanceof CashControlError ? cause.message : "No se pudo abrir la caja.");
    } finally {
      setSaving(false);
    }
  };
  const submitMovement = async () => {
    setSaving(true);
    setFormError(null);
    try {
      await postCashMovement({
        direction,
        method,
        amount: movementAmount.trim(),
        concept,
        idempotencyKey: crypto.randomUUID(),
      });
      setDialog(null);
      setMovementAmount("");
      setConcept("");
      await refreshStatus();
    } catch (cause) {
      setFormError(
        cause instanceof CashControlError ? cause.message : "No se pudo registrar el movimiento.",
      );
    } finally {
      setSaving(false);
    }
  };
  const submitClose = async () => {
    if (!status?.session || !verifiedComplete || (differences.length > 0 && !reason.trim())) return;
    setSaving(true);
    setFormError(null);
    try {
      await closeCashSession({
        sessionId: status.session.id,
        verified,
        reason,
        idempotencyKey: crypto.randomUUID(),
      });
      setDialog(null);
      setPreview(null);
      await refreshStatus();
    } catch (cause) {
      setFormError(
        cause instanceof CashControlError ? cause.message : "No se pudo cerrar la jornada.",
      );
    } finally {
      setSaving(false);
    }
  };
  const openHistory = () => {
    setDetail(null);
    setHistoryPage(1);
    setHistoryError(null);
    setDialog("history");
  };
  const showDetail = async (id: string) => {
    const request = ++detailRequest.current;
    setDetailLoading(true);
    setHistoryError(null);
    try {
      const result = await loadCashSessionDetail(id);
      if (request === detailRequest.current) setDetail(result);
    } catch (cause) {
      if (request === detailRequest.current)
        setHistoryError(
          cause instanceof CashControlError ? cause.message : "No se pudo cargar el detalle.",
        );
    } finally {
      if (request === detailRequest.current) setDetailLoading(false);
    }
  };
  const clearFilters = () => {
    setPeriod("all");
    setCustomFrom("");
    setCustomTo("");
    setResponsible("all");
    setFilterStatus("all");
    setFilterResult("all");
    setHistoryPage(1);
  };

  if (!allowed) return null;
  if (loading)
    return (
      <span className="text-xs text-muted-foreground" role="status">
        Consultando caja…
      </span>
    );
  if (error)
    return (
      <div className="flex items-center gap-2">
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
        <Button size="sm" variant="outline" onClick={() => void refreshStatus()}>
          <RotateCcw className="mr-1 h-3.5 w-3.5" />
          Reintentar
        </Button>
      </div>
    );
  if (!status?.enabled) return null;

  const openSession = status.session?.status === "open" ? status.session : null;
  const currentOpenSession = openSession?.businessDate === status.businessDate;
  const closedToday = status.session?.status === "closed";

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {openSession ? (
          <span className="hidden text-xs text-muted-foreground md:inline">
            {currentOpenSession ? "Caja abierta" : "Jornada pendiente"} ·{" "}
            {dateLabel(openSession.businessDate)}
          </span>
        ) : closedToday ? (
          <span className="hidden text-xs text-muted-foreground md:inline">
            Jornada cerrada · {dateLabel(status.session!.businessDate)}
          </span>
        ) : null}
        {!openSession && !closedToday && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setDialog("open");
              setFormError(null);
            }}
          >
            <Wallet className="mr-1.5 h-4 w-4" />
            Abrir caja
          </Button>
        )}
        {openSession && currentOpenSession && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setDialog("movement");
              setFormError(null);
            }}
          >
            <ArrowLeftRight className="mr-1.5 h-4 w-4" />
            Movimiento
          </Button>
        )}
        {openSession && (
          <Button
            size="sm"
            className="bg-[#D4AF37] text-black hover:bg-[#E5C158]"
            onClick={() => setDialog("close")}
          >
            <ClipboardCheck className="mr-1.5 h-4 w-4" />
            Cuadrar caja
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={openHistory}>
          <History className="mr-1.5 h-4 w-4" />
          Cuadres
        </Button>
      </div>

      <Dialog
        open={dialog !== null}
        onOpenChange={(next) => {
          if (!next && !saving) {
            setDialog(null);
            setDetail(null);
          }
        }}
      >
        <DialogContent className="w-[calc(100vw-1rem)] max-w-3xl gap-4">
          {dialog === "open" && (
            <>
              <DialogHeader>
                <DialogTitle>Apertura de caja</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Jornada {status.businessDate} · Responsable: {user?.name ?? user?.username}
                </p>
                <div className="space-y-1.5">
                  <Label htmlFor="cash-opening-amount">Fondo inicial en efectivo</Label>
                  <Input
                    id="cash-opening-amount"
                    inputMode="decimal"
                    value={openingAmount}
                    onChange={(e) => setOpeningAmount(e.target.value)}
                  />
                </div>
                {formError && (
                  <p role="alert" className="text-sm text-destructive">
                    {formError}
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialog(null)} disabled={saving}>
                  Cancelar
                </Button>
                <Button
                  onClick={() => void submitOpen()}
                  disabled={saving || cents(openingAmount) == null}
                  className="bg-[#D4AF37] text-black hover:bg-[#E5C158]"
                >
                  {saving ? "Abriendo…" : "Abrir jornada"}
                </Button>
              </DialogFooter>
            </>
          )}

          {dialog === "movement" && (
            <>
              <DialogHeader>
                <DialogTitle>Movimiento de caja</DialogTitle>
              </DialogHeader>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Tipo</Label>
                  <Select
                    value={direction}
                    onValueChange={(value) => setDirection(value as "entrada" | "salida")}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="entrada">Entrada</SelectItem>
                      <SelectItem value="salida">Salida</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Método</Label>
                  <Select value={method} onValueChange={(value) => setMethod(value as CashMethod)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {METHODS.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cash-movement-amount">Importe</Label>
                  <Input
                    id="cash-movement-amount"
                    inputMode="decimal"
                    value={movementAmount}
                    onChange={(e) => setMovementAmount(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cash-movement-concept">Concepto</Label>
                  <Input
                    id="cash-movement-concept"
                    maxLength={240}
                    value={concept}
                    onChange={(e) => setConcept(e.target.value)}
                  />
                </div>
              </div>
              {formError && (
                <p role="alert" className="text-sm text-destructive">
                  {formError}
                </p>
              )}
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialog(null)} disabled={saving}>
                  Cancelar
                </Button>
                <Button
                  onClick={() => void submitMovement()}
                  disabled={
                    saving ||
                    cents(movementAmount) == null ||
                    cents(movementAmount) === 0n ||
                    !concept.trim()
                  }
                  className="bg-[#D4AF37] text-black hover:bg-[#E5C158]"
                >
                  {saving
                    ? "Guardando…"
                    : direction === "entrada"
                      ? "Registrar entrada"
                      : "Registrar salida"}
                </Button>
              </DialogFooter>
            </>
          )}

          {dialog === "close" && (
            <>
              <DialogHeader>
                <DialogTitle>
                  Cuadre y cierre · {openSession ? dateLabel(openSession.businessDate) : ""}
                </DialogTitle>
              </DialogHeader>
              <div className="max-h-[min(62dvh,34rem)] space-y-4 overflow-y-auto pr-1">
                {previewLoading && (
                  <p role="status" className="text-sm text-muted-foreground">
                    Calculando importes esperados…
                  </p>
                )}
                {preview && (
                  <>
                    <div className="grid gap-2 rounded-md bg-muted/40 p-3 text-sm sm:grid-cols-3">
                      <p>
                        Fondo inicial{" "}
                        <strong className="block">
                          {money(openSession?.openingAmount ?? "0")}
                        </strong>
                      </p>
                      <p>
                        Ventas a crédito{" "}
                        <strong className="block">{money(preview.creditSalesTotal)}</strong>
                        <span className="text-xs text-muted-foreground">
                          Informativo; no es dinero recibido.
                        </span>
                      </p>
                      <p>
                        Anulaciones{" "}
                        <strong className="block">
                          {Object.keys(preview.annulmentsByMethod).length
                            ? Object.entries(preview.annulmentsByMethod)
                                .map(([key, value]) => `${key}: ${money(value)}`)
                                .join(" · ")
                            : "Sin anulaciones"}
                        </strong>
                        <span className="text-xs text-muted-foreground">
                          No implica devolución de efectivo.
                        </span>
                      </p>
                    </div>
                    <div className="space-y-2">
                      <div className="grid grid-cols-[minmax(5.5rem,1fr)_repeat(3,minmax(4.5rem,1fr))] gap-2 text-xs font-semibold text-muted-foreground">
                        <span>Método</span>
                        <span className="text-right">Esperado</span>
                        <span className="text-right">Verificado</span>
                        <span className="text-right">Diferencia</span>
                      </div>
                      {preview.counts.map((count) => {
                        const expectedCents = cents(count.expectedAmount.replace("-", ""));
                        const actualCents = cents(verified[count.method]);
                        const expected =
                          expectedCents == null
                            ? 0n
                            : count.expectedAmount.startsWith("-")
                              ? -expectedCents
                              : expectedCents;
                        const difference = actualCents == null ? null : actualCents - expected;
                        const differenceText =
                          difference == null
                            ? "—"
                            : money(
                                `${difference < 0n ? "-" : ""}${(difference < 0n ? -difference : difference) / 100n}.${String((difference < 0n ? -difference : difference) % 100n).padStart(2, "0")}`,
                              );
                        return (
                          <div
                            key={count.method}
                            className="grid grid-cols-[minmax(5.5rem,1fr)_repeat(3,minmax(4.5rem,1fr))] items-center gap-2 border-t border-border py-2 text-sm"
                          >
                            <span>
                              {METHODS.find((item) => item.value === count.method)?.label}
                            </span>
                            <span className="text-right font-mono text-xs">
                              {money(count.expectedAmount)}
                            </span>
                            <Input
                              aria-label={`Importe verificado ${count.method}`}
                              inputMode="decimal"
                              value={verified[count.method]}
                              onChange={(e) =>
                                setVerified((current) => ({
                                  ...current,
                                  [count.method]: e.target.value,
                                }))
                              }
                              className="h-8 px-2 text-right font-mono text-xs"
                            />
                            <span
                              className={`text-right font-mono text-xs ${difference ? "text-destructive" : "text-muted-foreground"}`}
                            >
                              {differenceText}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    {differences.length > 0 && (
                      <div className="space-y-1.5">
                        <Label htmlFor="cash-close-reason">
                          Motivo obligatorio de la diferencia
                        </Label>
                        <Input
                          id="cash-close-reason"
                          maxLength={500}
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                      </div>
                    )}
                  </>
                )}
                {formError && (
                  <p role="alert" className="text-sm text-destructive">
                    {formError}
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialog(null)} disabled={saving}>
                  Volver
                </Button>
                <Button
                  onClick={() => void submitClose()}
                  disabled={
                    saving ||
                    previewLoading ||
                    !preview ||
                    !verifiedComplete ||
                    (differences.length > 0 && !reason.trim())
                  }
                  className="bg-[#D4AF37] text-black hover:bg-[#E5C158]"
                >
                  {saving ? "Cerrando…" : "Confirmar cierre"}
                </Button>
              </DialogFooter>
            </>
          )}

          {dialog === "history" && (
            <>
              <DialogHeader className="mb-1">
                <DialogTitle>{detail ? "Detalle de jornada" : "Historial de cuadres"}</DialogTitle>
              </DialogHeader>
              {detail ? (
                <div className="max-h-[min(68dvh,38rem)] space-y-4 overflow-y-auto pr-1">
                  <Button variant="ghost" size="sm" onClick={() => setDetail(null)}>
                    <ChevronLeft className="mr-1 h-4 w-4" />
                    Volver al historial
                  </Button>
                  <div className="grid gap-2 text-sm sm:grid-cols-2">
                    <p>
                      Fecha{" "}
                      <strong className="block">{dateLabel(detail.session.businessDate)}</strong>
                    </p>
                    <p>
                      Estado{" "}
                      <strong className="block">
                        {detail.session.status === "open" ? "Abierta" : "Cerrada"}
                      </strong>
                    </p>
                    <p>
                      Apertura <strong className="block">{detail.session.openedByName}</strong>
                    </p>
                    <p>
                      Fondo inicial{" "}
                      <strong className="block">{money(detail.session.openingAmount)}</strong>
                    </p>
                  </div>
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">Movimientos de caja</h3>
                    {detail.movements.length ? (
                      detail.movements.map((movement) => (
                        <div
                          key={movement.id}
                          className="flex justify-between gap-3 border-t py-2 text-sm"
                        >
                          <span>
                            {movement.direction === "entrada" ? "Entrada" : "Salida"} ·{" "}
                            {movement.concept}
                            <small className="block text-muted-foreground">
                              {movement.method} · {movement.actorName}
                            </small>
                          </span>
                          <strong>{money(movement.amount)}</strong>
                        </div>
                      ))
                    ) : (
                      <p className="text-sm text-muted-foreground">Sin movimientos manuales.</p>
                    )}
                  </div>
                  {detail.closure && (
                    <div>
                      <h3 className="mb-2 text-sm font-semibold">Importes del cierre</h3>
                      {detail.closure.counts.map((count) => (
                        <div
                          key={count.method}
                          className="grid grid-cols-4 gap-2 border-t py-2 text-xs"
                        >
                          <span>{METHODS.find((item) => item.value === count.method)?.label}</span>
                          <span>Esp. {money(count.expectedAmount)}</span>
                          <span>Ver. {money(count.verifiedAmount)}</span>
                          <strong className={count.difference === "0.00" ? "" : "text-destructive"}>
                            Dif. {money(count.difference)}
                          </strong>
                        </div>
                      ))}
                      <p className="mt-2 text-sm text-muted-foreground">
                        Crédito informativo: {money(detail.closure.creditSalesTotal)}
                        {detail.closure.reason ? ` · Motivo: ${detail.closure.reason}` : ""}
                      </p>
                    </div>
                  )}
                  {historyError && (
                    <p role="alert" className="text-sm text-destructive">
                      {historyError}
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Período</Label>
                      <Select
                        value={period}
                        onValueChange={(value) => {
                          setPeriod(value as HistoryPeriod);
                          setHistoryPage(1);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          <SelectItem value="today">Hoy</SelectItem>
                          <SelectItem value="last7">Últimos 7 días</SelectItem>
                          <SelectItem value="month">Este mes</SelectItem>
                          <SelectItem value="custom">Personalizado</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Responsable</Label>
                      <Select
                        value={responsible}
                        onValueChange={(value) => {
                          setResponsible(value);
                          setHistoryPage(1);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          {responsibles.map((item) => (
                            <SelectItem key={item.id} value={item.id}>
                              {item.name || item.id.slice(0, 8)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Estado</Label>
                      <Select
                        value={filterStatus}
                        onValueChange={(value) => {
                          setFilterStatus(value);
                          setHistoryPage(1);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          <SelectItem value="open">Abierta</SelectItem>
                          <SelectItem value="closed">Cerrada</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Resultado</Label>
                      <Select
                        value={filterResult}
                        onValueChange={(value) => {
                          setFilterResult(value);
                          setHistoryPage(1);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          <SelectItem value="sin_diferencias">Sin diferencias</SelectItem>
                          <SelectItem value="con_diferencias">Con diferencias</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {period === "custom" && (
                      <>
                        <div className="space-y-1">
                          <Label htmlFor="cash-from" className="text-xs">
                            Desde
                          </Label>
                          <Input
                            id="cash-from"
                            type="date"
                            value={customFrom}
                            onChange={(e) => {
                              setCustomFrom(e.target.value);
                              setHistoryPage(1);
                            }}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="cash-to" className="text-xs">
                            Hasta
                          </Label>
                          <Input
                            id="cash-to"
                            type="date"
                            value={customTo}
                            onChange={(e) => {
                              setCustomTo(e.target.value);
                              setHistoryPage(1);
                            }}
                          />
                        </div>
                      </>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="sm:col-span-3 sm:justify-self-end"
                      onClick={clearFilters}
                    >
                      <RotateCcw className="mr-1 h-3.5 w-3.5" />
                      Limpiar filtros
                    </Button>
                  </div>
                  {historyError && (
                    <div
                      role="alert"
                      className="flex items-center justify-between gap-2 text-sm text-destructive"
                    >
                      {historyError}
                      <Button size="sm" variant="outline" onClick={() => void refreshHistory()}>
                        Reintentar
                      </Button>
                    </div>
                  )}
                  <div className="max-h-[min(52dvh,28rem)] overflow-auto rounded-md border border-border/60">
                    <table className="w-full min-w-[36rem] text-sm">
                      <thead className="sticky top-0 bg-background text-left text-xs text-muted-foreground">
                        <tr>
                          <th className="p-2">Fecha</th>
                          <th className="p-2">Responsable</th>
                          <th className="p-2">Estado</th>
                          <th className="p-2">Resultado</th>
                          <th className="p-2 text-right">Detalle</th>
                        </tr>
                      </thead>
                      <tbody>
                        {historyLoading && (
                          <tr>
                            <td className="p-3 text-muted-foreground" colSpan={5}>
                              Cargando jornadas…
                            </td>
                          </tr>
                        )}
                        {!historyLoading &&
                          history?.items.map((item) => (
                            <tr key={item.id} className="border-t border-border/70">
                              <td className="p-2">{dateLabel(item.businessDate)}</td>
                              <td className="p-2">{item.openedByName}</td>
                              <td className="p-2">
                                {item.status === "open" ? "Abierta" : "Cerrada"}
                              </td>
                              <td className="p-2">
                                {item.status === "open"
                                  ? "Pendiente"
                                  : item.hasDifference
                                    ? "Con diferencias"
                                    : "Sin diferencias"}
                              </td>
                              <td className="p-2 text-right">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={detailLoading}
                                  onClick={() => void showDetail(item.id)}
                                >
                                  Ver
                                </Button>
                              </td>
                            </tr>
                          ))}
                        {!historyLoading && history?.items.length === 0 && (
                          <tr>
                            <td className="p-4 text-center text-muted-foreground" colSpan={5}>
                              No hay jornadas para estos filtros.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t pt-3 text-sm">
                    <span>
                      {history?.totalCount ?? 0} jornadas
                      {history && history.totalCount > 0
                        ? ` · Página ${history.page} de ${Math.ceil(history.totalCount / history.pageSize)}`
                        : ""}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={historyPage <= 1 || historyLoading}
                        onClick={() => setHistoryPage((page) => Math.max(1, page - 1))}
                      >
                        <ChevronLeft className="mr-1 h-4 w-4" />
                        Anterior
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={
                          !history ||
                          historyPage >= Math.ceil(history.totalCount / history.pageSize) ||
                          historyLoading
                        }
                        onClick={() => setHistoryPage((page) => page + 1)}
                      >
                        Siguiente
                        <ChevronRight className="ml-1 h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
