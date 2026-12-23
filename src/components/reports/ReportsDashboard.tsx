import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  CalendarDays,
  ChartColumnIncreasing,
  FileText,
  Printer,
  RefreshCw,
  ShoppingBasket,
  Wallet,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buildReportSummary, formatReportMoney, toChartAmount } from "@/lib/reportPresentation.js";
import {
  formatReportPeriodRange,
  getCurrentBusinessYear,
  resolveReportPeriod,
  validateReportPeriodSelection,
} from "@/lib/reportPeriods.js";
import type {
  BusinessReportData,
  BusinessReportStatus,
  ReportPeriodType,
} from "@/lib/businessReports";

const BUSINESS_TIME_ZONE = "America/Santo_Domingo";
const REPORT_CATEGORY_PAGE_SIZE = 5;

const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  nomina: "Nómina",
  alquiler: "Alquiler",
  electricidad: "Electricidad",
  agua: "Agua",
  internet: "Internet",
  telefono: "Teléfono",
  transporte: "Transporte",
  combustible: "Combustible",
  mantenimiento: "Mantenimiento",
  papeleria: "Papelería",
  limpieza: "Limpieza",
  publicidad: "Publicidad",
  servicios_profesionales: "Servicios profesionales",
  comisiones: "Comisiones",
  impuestos: "Impuestos",
  otros: "Otros gastos operativos",
};

type ReportsDashboardProps = {
  status: BusinessReportStatus;
  data?: BusinessReportData;
  businessName: string;
  periodType: ReportPeriodType;
  anchorDate: string;
  onPeriodTypeChange: (period: ReportPeriodType) => void;
  onAnchorDateChange: (anchorDate: string) => void;
  onRetry?: () => void;
};

function selectorValue(type: ReportPeriodType, anchorDate: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(anchorDate)) {
    if (type === "month") return anchorDate.slice(0, 7);
    if (type === "year") return anchorDate.slice(0, 4);
  }
  return anchorDate;
}

function formatChartMoney(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? new Intl.NumberFormat("es-DO", { style: "currency", currency: "DOP" }).format(amount)
    : "—";
}

function ReportState({ status, onRetry }: { status: BusinessReportStatus; onRetry?: () => void }) {
  if (status === "invalid-period") return null;

  if (status === "integration-pending") {
    return (
      <div
        className="rounded-xl border border-dashed border-[#D4AF37]/60 bg-[#D4AF37]/5 p-6 sm:p-8"
        role="status"
      >
        <div className="flex items-start gap-3">
          <FileText aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[#9B7B17]" />
          <div>
            <h2 className="font-semibold">Consulta segura pendiente</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
              La conexión protegida de reportes todavía no está integrada. No se muestran importes
              hasta recibir un resumen autorizado desde Supabase.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (status === "loading") {
    return (
      <div className="space-y-4" role="status" aria-live="polite">
        <span className="sr-only">Cargando reportes…</span>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="h-28 animate-pulse rounded-xl border bg-card" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-xl border bg-card" />
      </div>
    );
  }

  if (status === "denied") {
    return (
      <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-6">
        <h2 className="font-semibold">Acceso restringido</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Solo administradores activos pueden consultar reportes financieros.
        </p>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-6">
        <div className="flex items-start gap-3">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 text-destructive" />
          <div className="flex-1">
            <h2 className="font-semibold">No se pudo cargar el reporte</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Los importes no están disponibles. Reintenta la consulta.
            </p>
            {onRetry && (
              <Button type="button" variant="outline" onClick={onRetry} className="mt-4">
                <RefreshCw aria-hidden="true" className="mr-2 h-4 w-4" />
                Reintentar
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return null;
}

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  featured = false,
}: {
  label: string;
  value: string;
  detail: string;
  icon: LucideIcon;
  featured?: boolean;
}) {
  return (
    <Card
      className={`report-metric-card ${featured ? "border-[#D4AF37]/60 shadow-sm shadow-[#D4AF37]/10" : "border-border/80"}`}
    >
      <CardHeader className="report-metric-header flex-row items-center justify-between space-y-0">
        <CardTitle className="text-xs font-medium leading-4 text-muted-foreground">
          {label}
        </CardTitle>
        <Icon
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 ${featured ? "text-[#A17E16]" : "text-muted-foreground"}`}
        />
      </CardHeader>
      <CardContent className="report-metric-content">
        <p
          className="break-words text-lg font-semibold tracking-tight"
          data-testid="report-metric-value"
        >
          {value}
        </p>
        <p className="mt-1 text-[10px] leading-4 text-muted-foreground">{detail}</p>
      </CardContent>
    </Card>
  );
}

export function ReportsDashboard({
  status,
  data,
  businessName,
  periodType,
  anchorDate,
  onPeriodTypeChange,
  onAnchorDateChange,
  onRetry,
}: ReportsDashboardProps) {
  const [categoryPage, setCategoryPage] = useState(1);
  useEffect(() => setCategoryPage(1), [periodType, anchorDate]);
  const selection = validateReportPeriodSelection(
    periodType,
    selectorValue(periodType, anchorDate),
  );
  const selectedRange = selection.valid
    ? resolveReportPeriod(periodType, selection.anchorDate!)
    : null;
  const dataMatchesSelection =
    selection.valid &&
    !!data &&
    data.period.type === periodType &&
    data.period.anchorDate === selection.selectorValue;
  const awaitingSelectedPeriod =
    (status === "ready" || status === "empty") && !dataMatchesSelection;
  const effectiveStatus = !selection.valid
    ? "invalid-period"
    : awaitingSelectedPeriod
      ? "loading"
      : status;
  const reportVisible =
    (effectiveStatus === "ready" || effectiveStatus === "empty" || effectiveStatus === "stale") &&
    dataMatchesSelection &&
    data;
  const range = reportVisible
    ? formatReportPeriodRange(reportVisible.period.startDate, reportVisible.period.endDateExclusive)
    : selectedRange
      ? formatReportPeriodRange(selectedRange.startDate, selectedRange.endDateExclusive)
      : "Período no válido";
  const generatedLabel = reportVisible
    ? new Intl.DateTimeFormat("es-DO", {
        timeZone: BUSINESS_TIME_ZONE,
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(reportVisible.generatedAt))
    : null;
  const chartData = useMemo(
    () =>
      reportVisible
        ? reportVisible.buckets.map((bucket) => ({
            ...bucket,
            salesChartAmount: toChartAmount(bucket.salesSubtotal),
            expensesChartAmount: toChartAmount(bucket.operatingExpenses),
          }))
        : [],
    [reportVisible],
  );
  const expenseCategories = useMemo(
    () =>
      reportVisible
        ? reportVisible.expenseCategories.map((item) => ({
            ...item,
            displayLabel: item.label || EXPENSE_CATEGORY_LABELS[item.category] || item.category,
            chartLabel: (() => {
              const label = item.label || EXPENSE_CATEGORY_LABELS[item.category] || item.category;
              return label.length > 15 ? `${label.slice(0, 14)}…` : label;
            })(),
            chartAmount: toChartAmount(item.amount),
          }))
        : [],
    [reportVisible],
  );
  const categoryPageCount = Math.max(
    1,
    Math.ceil(expenseCategories.length / REPORT_CATEGORY_PAGE_SIZE),
  );
  const safeCategoryPage = Math.min(categoryPage, categoryPageCount);
  const visibleExpenseCategories = expenseCategories.slice(
    (safeCategoryPage - 1) * REPORT_CATEGORY_PAGE_SIZE,
    safeCategoryPage * REPORT_CATEGORY_PAGE_SIZE,
  );
  const printable =
    selection.valid &&
    (effectiveStatus === "ready" || effectiveStatus === "empty") &&
    !!reportVisible;

  const handlePrint = () => {
    if (printable && typeof window !== "undefined") window.print();
  };

  return (
    <div
      className="business-report-print-root reports-no-scroll-root module-no-scroll-root"
      data-testid="reports-page"
    >
      <div className="reports-no-print module-no-scroll-header">
        <PageHeader
          title="Reportes"
          description="Consulta ventas, gastos y compras registradas en un período."
        />
      </div>

      <section
        aria-label="Filtros del reporte"
        className="reports-interactive-controls grid min-w-0 gap-3 rounded-xl border border-border/80 bg-card p-3 shadow-sm lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end"
        data-testid="reports-interactive-controls"
      >
        <div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,0.7fr)_minmax(0,1fr)] md:items-end lg:col-start-1 lg:row-start-1">
          <div className="grid gap-2">
            <label htmlFor="report-period-type" className="text-sm font-medium">
              Tipo de período
            </label>
            <select
              id="report-period-type"
              value={periodType}
              onChange={(event) => onPeriodTypeChange(event.target.value as ReportPeriodType)}
              className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
              disabled={status === "denied"}
            >
              <option value="week">Semana</option>
              <option value="month">Mes</option>
              <option value="year">Año</option>
            </select>
          </div>
          <div className="grid gap-2">
            <label htmlFor="report-period-anchor" className="text-sm font-medium">
              Período específico
            </label>
            {periodType === "week" ? (
              <input
                id="report-period-anchor"
                aria-label="Seleccionar semana"
                type="date"
                value={selectorValue(periodType, anchorDate)}
                onChange={(event) => onAnchorDateChange(event.target.value)}
                aria-invalid={!selection.valid}
                aria-describedby={!selection.valid ? "report-period-error" : undefined}
                className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                disabled={status === "denied"}
              />
            ) : periodType === "month" ? (
              <input
                id="report-period-anchor"
                aria-label="Seleccionar mes"
                type="month"
                value={selectorValue(periodType, anchorDate)}
                onChange={(event) => onAnchorDateChange(event.target.value)}
                aria-invalid={!selection.valid}
                aria-describedby={!selection.valid ? "report-period-error" : undefined}
                className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                disabled={status === "denied"}
              />
            ) : (
              <input
                id="report-period-anchor"
                aria-label="Seleccionar año"
                type="number"
                inputMode="numeric"
                min="2000"
                max={getCurrentBusinessYear()}
                step="1"
                value={selectorValue(periodType, anchorDate)}
                onChange={(event) => onAnchorDateChange(event.target.value)}
                aria-invalid={!selection.valid}
                aria-describedby={!selection.valid ? "report-period-error" : undefined}
                className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                disabled={status === "denied"}
              />
            )}
            {!selection.valid && (
              <p id="report-period-error" role="alert" className="text-sm text-destructive">
                {selection.error}
              </p>
            )}
          </div>
        </div>

        <p
          className="min-w-0 break-words text-sm text-muted-foreground lg:col-start-1 lg:row-start-2"
          data-testid="report-period-range"
        >
          Período consultado: {range}
        </p>

        <Button
          type="button"
          onClick={handlePrint}
          disabled={!printable}
          className="min-h-11 w-full sm:w-auto lg:col-start-2 lg:row-start-1 lg:self-end lg:justify-self-end"
        >
          <Printer aria-hidden="true" className="mr-2 h-4 w-4" />
          Generar PDF
        </Button>
      </section>

      {effectiveStatus === "stale" && (
        <div
          className="reports-state-panel rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900"
          role="status"
        >
          El reporte mostrado corresponde a la última consulta válida y puede estar desactualizado.
        </div>
      )}

      {effectiveStatus !== "stale" && !reportVisible && (
        <div className="reports-state-panel">
          <ReportState status={effectiveStatus} onRetry={onRetry} />
        </div>
      )}

      {reportVisible && (
        <div className="reports-screen-content">
          <header className="hidden border-b border-border pb-5 print:block">
            <p className="font-display text-2xl font-semibold">{businessName}</p>
            <h1 className="mt-2 font-display text-3xl font-semibold">Reporte del negocio</h1>
            <p className="mt-2 text-sm text-muted-foreground" data-testid="report-print-period">
              {range}
            </p>
            {generatedLabel && (
              <p className="mt-1 text-xs text-muted-foreground">Generado: {generatedLabel}</p>
            )}
          </header>

          <section
            aria-label="Resumen financiero"
            className="report-metrics-grid grid gap-2 sm:grid-cols-2 xl:grid-cols-4"
          >
            <MetricCard
              label="Ventas registradas"
              value={formatReportMoney(reportVisible.metrics.salesSubtotal)}
              detail="Sin ITBIS · ventas no anuladas"
              icon={ChartColumnIncreasing}
              featured
            />
            <MetricCard
              label="Gastos operativos"
              value={formatReportMoney(reportVisible.metrics.operatingExpenses)}
              detail="Gastos registrados no anulados"
              icon={Wallet}
            />
            <MetricCard
              label="Compras de mercancía"
              value={formatReportMoney(reportVisible.metrics.merchandisePurchases)}
              detail="Compras no anuladas"
              icon={ShoppingBasket}
            />
            <MetricCard
              label="ITBIS registrado en ventas"
              value={formatReportMoney(reportVisible.metrics.salesTax)}
              detail="Dato informativo · no es impuesto neto a pagar"
              icon={CalendarDays}
            />
          </section>

          <section
            className="reports-chart-grid grid min-w-0 gap-2 xl:grid-cols-[minmax(0,1.5fr)_minmax(19rem,1fr)]"
            aria-label="Gráficos del período"
          >
            <Card className="report-print-chart-card min-w-0 overflow-hidden border-border/80">
              <CardHeader className="report-chart-header">
                <CardTitle className="font-display text-lg font-semibold">
                  Ventas frente a gastos
                </CardTitle>
                <p className="text-xs text-muted-foreground">
                  Ventas sin ITBIS y gastos operativos ·{" "}
                  {periodType === "week"
                    ? "por día"
                    : periodType === "month"
                      ? "por semana"
                      : "por mes"}
                </p>
              </CardHeader>
              <CardContent className="report-chart-content">
                <div
                  role="img"
                  aria-label="Gráfico de barras comparativo de ventas sin ITBIS y gastos operativos"
                  data-testid="report-sales-expenses-chart"
                  className="report-chart-container min-w-0"
                >
                  {chartData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={8} />
                        <YAxis
                          width={58}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(value: number) =>
                            new Intl.NumberFormat("es-DO", {
                              notation: "compact",
                              maximumFractionDigits: 1,
                            }).format(value)
                          }
                        />
                        <Tooltip formatter={(value) => formatChartMoney(value)} />
                        <Legend />
                        <Bar
                          dataKey="salesChartAmount"
                          name="Ventas sin ITBIS"
                          fill="#D4AF37"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={24}
                          isAnimationActive={false}
                        />
                        <Bar
                          dataKey="expensesChartAmount"
                          name="Gastos operativos"
                          fill="#6F8D83"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={24}
                          isAnimationActive={false}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="grid h-full place-items-center text-sm text-muted-foreground">
                      Sin intervalos para graficar.
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="report-print-chart-card min-w-0 overflow-hidden border-border/80">
              <CardHeader className="report-chart-header">
                <CardTitle className="font-display text-lg font-semibold">
                  Gastos por categoría
                </CardTitle>
                <p className="text-xs text-muted-foreground">Gastos registrados no anulados</p>
              </CardHeader>
              <CardContent className="report-chart-content">
                <div
                  role="img"
                  aria-label="Gráfico de barras horizontales de gastos por categoría"
                  data-testid="report-expense-categories-chart"
                  className="report-chart-container min-w-0"
                >
                  {expenseCategories.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={visibleExpenseCategories}
                        layout="vertical"
                        margin={{ top: 4, right: 10, left: 2, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                        <XAxis
                          type="number"
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(value: number) =>
                            new Intl.NumberFormat("es-DO", {
                              notation: "compact",
                              maximumFractionDigits: 1,
                            }).format(value)
                          }
                        />
                        <YAxis
                          type="category"
                          dataKey="chartLabel"
                          width={112}
                          tickLine={false}
                          axisLine={false}
                          interval={0}
                          tick={{ fontSize: 11 }}
                        />
                        <Tooltip
                          formatter={(value) => formatChartMoney(value)}
                          labelFormatter={(_label, payload) =>
                            payload?.[0]?.payload.displayLabel ?? String(_label ?? "")
                          }
                        />
                        <Bar
                          dataKey="chartAmount"
                          name="Gastos operativos"
                          fill="#6F8D83"
                          radius={[0, 4, 4, 0]}
                          maxBarSize={18}
                          isAnimationActive={false}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="grid h-full place-items-center text-sm text-muted-foreground">
                      Sin gastos por categoría en este período.
                    </div>
                  )}
                </div>
                {categoryPageCount > 1 && (
                  <nav
                    className="report-category-pagination"
                    aria-label="Paginación de gastos por categoría"
                  >
                    <span className="text-xs text-muted-foreground" aria-live="polite">
                      Categorías{" "}
                      {Math.min(
                        (safeCategoryPage - 1) * REPORT_CATEGORY_PAGE_SIZE + 1,
                        expenseCategories.length,
                      )}
                      –
                      {Math.min(
                        safeCategoryPage * REPORT_CATEGORY_PAGE_SIZE,
                        expenseCategories.length,
                      )}{" "}
                      de {expenseCategories.length}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        aria-label="Categorías anteriores"
                        onClick={() => setCategoryPage((page) => Math.max(1, page - 1))}
                        disabled={safeCategoryPage <= 1}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </Button>
                      <span className="min-w-10 text-center text-xs tabular-nums">
                        {safeCategoryPage}/{categoryPageCount}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        aria-label="Categorías siguientes"
                        onClick={() =>
                          setCategoryPage((page) => Math.min(categoryPageCount, page + 1))
                        }
                        disabled={safeCategoryPage >= categoryPageCount}
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </nav>
                )}
              </CardContent>
            </Card>
          </section>

          <section
            aria-labelledby="report-summary-title"
            className="report-summary-section rounded-xl border border-border/80 bg-card p-3"
          >
            {effectiveStatus === "empty" && (
              <p role="status" className="mb-1 text-xs font-medium text-muted-foreground">
                No hay movimientos registrados en este período.
              </p>
            )}
            <h2 id="report-summary-title" className="font-display text-base font-semibold">
              Resumen del período
            </h2>
            <p
              className="mt-1 max-w-4xl text-xs leading-5 text-muted-foreground"
              data-testid="report-summary"
            >
              {buildReportSummary(reportVisible.metrics)}
            </p>
            <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
              Este reporte interno es informativo y no constituye un comprobante fiscal ni un
              cálculo de utilidad. Los documentos anulados se excluyen.
            </p>
          </section>

          <section
            className="reports-print-category-details"
            aria-label="Detalle completo de gastos por categoría"
          >
            <h2>Detalle de gastos por categoría</h2>
            <table>
              <thead>
                <tr>
                  <th>Categoría</th>
                  <th>Importe</th>
                </tr>
              </thead>
              <tbody>
                {expenseCategories.map((category) => (
                  <tr key={category.category}>
                    <td>{category.displayLabel}</td>
                    <td>{formatReportMoney(category.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <p data-testid="report-print-note" className="hidden text-xs print:block">
            Reporte informativo interno. No es un comprobante fiscal ni determina impuestos netos a
            pagar.
          </p>
        </div>
      )}
    </div>
  );
}
