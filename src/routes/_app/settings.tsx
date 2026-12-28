import { createFileRoute } from "@tanstack/react-router";
import { defaultSettings, useSettings } from "@/lib/settings";
import type { SalesCustomerMode, Settings } from "@/lib/types";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LabelSizeControls } from "@/components/BarcodeLabel";
import { Barcode } from "@/components/Barcode";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { loadCashControlStatus } from "@/lib/cashControl";
import {
  parseReceiptPaper,
  readReceiptPaper,
  receiptPaperOptions,
  saveReceiptPaper,
} from "@/lib/receiptPaperPreference";
import { printSaleReceipt, type ReceiptPaper } from "@/lib/receiptPrint";
import { printBarcodeLabel } from "@/lib/barcodePrint";
import { validateBusinessSettings } from "@/lib/settings-validation.js";
import { userPersistenceMessage } from "@/lib/persistence.js";
import { clearSettingsCache } from "@/lib/settings-cache.js";

export const Route = createFileRoute("/_app/settings")({ component: SettingsPage });

type BusinessDraft = Pick<
  Settings,
  "businessName" | "businessAddress" | "businessPhone" | "taxCalculationEnabled"
>;
type FormErrors = Partial<Record<keyof BusinessDraft | "taxRate", string>>;
declare const __GRACE_BUILD_VERSION__: string | null;
const sections = [
  ["business", "Negocio"],
  ["sales", "Ventas y caja"],
  ["print", "Impresión"],
  ["system", "Sistema"],
] as const;
const goldButton = "bg-gold text-gold-foreground hover:bg-gold/90 font-semibold border-0";

function SettingsPage() {
  const [activeSection, setActiveSection] = useState<(typeof sections)[number][0]>("business");
  const [settings, setSettings, readStatus] = useSettings();
  const [draft, setDraft] = useState<Partial<BusinessDraft>>({});
  const [errors, setErrors] = useState<FormErrors>({});
  const [businessState, setBusinessState] = useState<"idle" | "saved" | "saving" | "failed">(
    "idle",
  );
  const [savingLabels, setSavingLabels] = useState(false);
  const [savingCashControl, setSavingCashControl] = useState(false);
  const [customerDraft, setCustomerDraft] = useState<SalesCustomerMode | null>(null);
  const [customerStatus, setCustomerStatus] = useState<"idle" | "saving" | "saved" | "failed">(
    "idle",
  );
  const [cashChange, setCashChange] = useState<boolean | null>(null);
  const [cashOpen, setCashOpen] = useState<boolean | null>(null);
  const [cashReadError, setCashReadError] = useState(false);
  const [cashRevision, setCashRevision] = useState(0);
  const [receiptPaper, setReceiptPaper] = useState<ReceiptPaper>("thermal");
  const [paperDraft, setPaperDraft] = useState<ReceiptPaper | null>(null);
  const [paperStatus, setPaperStatus] = useState("");
  const [printSample, setPrintSample] = useState<"receipt" | "label" | null>(null);
  const [printing, setPrinting] = useState(false);
  const [labelRevision, setLabelRevision] = useState(0);
  const [labelPrintReady, setLabelPrintReady] = useState(true);
  const receiptRef = useRef<HTMLElement>(null);
  const customerDefault = settings.defaultSalesCustomerMode ?? "occasional";
  const customerMode = customerDraft ?? customerDefault;
  const paper = paperDraft ?? receiptPaper;
  const checkingCash = cashOpen === null && !cashReadError;

  useEffect(() => setReceiptPaper(readReceiptPaper()), []);
  useEffect(() => {
    if (activeSection !== "sales" || readStatus !== "ready") return;
    let active = true;
    setCashOpen(null);
    setCashReadError(false);
    void loadCashControlStatus().then(
      ({ session }) => {
        if (active) setCashOpen(session?.status === "open");
      },
      () => {
        if (active) setCashReadError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [activeSection, readStatus, cashRevision, settings.cashControlEnabled]);
  const form = { ...settings, ...draft };
  const hasChanges =
    form.businessName.trim() !== settings.businessName.trim() ||
    form.businessAddress.trim() !== settings.businessAddress.trim() ||
    form.businessPhone.trim() !== settings.businessPhone.trim() ||
    (form.taxCalculationEnabled === true) !== (settings.taxCalculationEnabled === true);
  const canSave = hasChanges && readStatus === "ready" && businessState !== "saving";

  const editForm = (patch: Partial<BusinessDraft>) => {
    setBusinessState("idle");
    setDraft((current) => ({ ...current, ...patch }));
    setErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch) as (keyof BusinessDraft)[]) delete next[key];
      return next;
    });
  };

  const save = async () => {
    if (!canSave) return;
    const validation = validateBusinessSettings({ ...form, taxRate: 18 });
    setErrors(validation);
    const firstInvalid = Object.keys(validation)[0] as keyof BusinessDraft | undefined;
    if (firstInvalid) {
      document.getElementById(`settings-${firstInvalid}`)?.focus();
      return;
    }

    setBusinessState("saving");
    try {
      await setSettings({
        businessName: form.businessName.trim(),
        businessAddress: form.businessAddress.trim(),
        businessPhone: form.businessPhone.trim(),
        taxRate: 18,
        taxCalculationEnabled: form.taxCalculationEnabled === true,
      });
      setDraft({});
      setBusinessState("saved");
      toast.success("Ajustes del negocio guardados");
    } catch (error) {
      setBusinessState("failed");
      toast.error(userPersistenceMessage(error));
    }
  };

  const discard = () => {
    setDraft({});
    setErrors({});
    setBusinessState("idle");
  };

  const saveCustomer = async () => {
    if (customerMode === customerDefault || readStatus !== "ready" || customerStatus === "saving")
      return;
    setCustomerStatus("saving");
    try {
      await setSettings({ defaultSalesCustomerMode: customerMode });
      setCustomerDraft(null);
      setCustomerStatus("saved");
    } catch (error) {
      setCustomerStatus("failed");
      toast.error(userPersistenceMessage(error));
    }
  };

  const saveLabelPatch = async (patch: Partial<Settings>) => {
    setSavingLabels(true);
    try {
      const confirmed = await setSettings(patch);
      toast.success("Ajuste de etiqueta guardado");
      return confirmed;
    } catch (error) {
      toast.error(userPersistenceMessage(error));
      throw error;
    } finally {
      setSavingLabels(false);
    }
  };

  const saveCashControl = async (enabled: boolean) => {
    if (savingCashControl || readStatus !== "ready") return;
    setBusinessState((current) => (current === "saved" ? "idle" : current));
    setSavingCashControl(true);
    try {
      await setSettings({ cashControlEnabled: enabled });
      toast.success(enabled ? "Control de caja activado" : "Control de caja desactivado");
    } catch (error) {
      if (!enabled) setCashRevision((revision) => revision + 1);
      toast.error(userPersistenceMessage(error));
    } finally {
      setSavingCashControl(false);
    }
  };

  const savePaper = () => {
    if (paper === receiptPaper) return;
    try {
      saveReceiptPaper(paper);
      setReceiptPaper(paper);
      setPaperDraft(null);
      setPaperStatus("Preferencia guardada en este navegador.");
    } catch {
      setPaperStatus("No se pudo guardar la preferencia en este navegador.");
    }
  };

  const resetLabel = async () => {
    try {
      await saveLabelPatch({
        labelWidthMm: defaultSettings.labelWidthMm,
        labelHeightMm: defaultSettings.labelHeightMm,
        labelBarWidth: defaultSettings.labelBarWidth,
        labelBarHeight: defaultSettings.labelBarHeight,
      });
      setLabelRevision((revision) => revision + 1);
    } catch {
      /* The settings writer already reported the failure. */
    }
  };

  const printExample = async () => {
    if (!printSample || printing || (printSample === "receipt" && !receiptRef.current)) return;
    setPrinting(true);
    try {
      if (printSample === "receipt" && receiptRef.current) {
        await printSaleReceipt(receiptRef.current, paper);
      } else {
        await printBarcodeLabel({
          widthMm: settings.labelWidthMm,
          heightMm: settings.labelHeightMm,
          barWidth: settings.labelBarWidth,
          barHeight: settings.labelBarHeight,
          sku: "MUESTRA-080",
          business: settings.businessName,
          product: "Etiqueta de prueba",
          price: settings.labelShowPrice ? "RD$120.00" : undefined,
        });
      }
    } catch {
      toast.error("No se pudo iniciar la impresión de prueba.");
    } finally {
      setPrinting(false);
    }
  };

  const clearLocalCache = () => {
    if (clearSettingsCache(localStorage)) {
      toast.success(
        "Caché local del catálogo y registros borrada. Tu sesión y los datos de PostgreSQL siguen intactos.",
      );
      window.setTimeout(() => window.location.reload(), 600);
    } else {
      toast.error(
        "No se pudo completar la limpieza. Algunas claves locales podrían haberse borrado; vuelve a intentarlo.",
      );
    }
  };

  const stateMessage = {
    saved: "Cambios confirmados.",
    idle: hasChanges ? "Hay cambios pendientes de guardar." : null,
    saving: "Guardando ajustes…",
    failed: "No se guardaron los cambios. Puedes corregirlos o volver a intentarlo.",
  }[businessState];

  return (
    <div className="module-no-scroll-root settings-page-root" data-testid="settings-page">
      <PageHeader
        title="Ajustes"
        description="Configuración del negocio, punto de venta e impresión."
      />
      <div className="gs-workspace">
        <nav className="settings-sections" role="tablist" aria-label="Secciones de ajustes">
          {sections.map(([section, label], index) => (
            <button
              key={section}
              type="button"
              role="tab"
              id={"settings-tab-" + section}
              aria-controls={"settings-panel-" + section}
              aria-selected={activeSection === section}
              tabIndex={activeSection === section ? 0 : -1}
              className="settings-section-tab"
              onClick={() => setActiveSection(section)}
              onKeyDown={(event) => {
                if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
                event.preventDefault();
                const next =
                  sections[
                    (index + (event.key === "ArrowRight" ? 1 : sections.length - 1)) %
                      sections.length
                  ][0];
                setActiveSection(next);
                document.getElementById("settings-tab-" + next)?.focus();
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="gs-stage">
          <form
            id="settings-panel-business"
            role="tabpanel"
            aria-labelledby="settings-tab-business"
            tabIndex={0}
            hidden={activeSection !== "business"}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
            className="gs-panel gs-shell-card gs-settings-card"
          >
            <CardHead
              title="Datos del negocio"
              description="Información que aparece en los recibos y reportes."
            />
            {readStatus !== "ready" && (
              <p className="gs-muted" role="status">
                {readStatus === "loading"
                  ? "Cargando los ajustes confirmados…"
                  : "No se pudieron leer los ajustes. No guardes valores predeterminados; vuelve a cargar la página para reintentar."}
              </p>
            )}
            <div className="gs-grid-2">
              <Field
                label="Nombre del negocio"
                id="settings-businessName"
                error={errors.businessName}
              >
                <Input
                  id="settings-businessName"
                  value={form.businessName}
                  maxLength={120}
                  disabled={readStatus !== "ready" || businessState === "saving"}
                  aria-invalid={Boolean(errors.businessName)}
                  aria-describedby={errors.businessName ? "settings-businessName-error" : undefined}
                  onChange={(e) => editForm({ businessName: e.target.value })}
                />
              </Field>
              <Field label="Dirección" id="settings-businessAddress" error={errors.businessAddress}>
                <Input
                  id="settings-businessAddress"
                  value={form.businessAddress}
                  maxLength={240}
                  disabled={readStatus !== "ready" || businessState === "saving"}
                  aria-invalid={Boolean(errors.businessAddress)}
                  aria-describedby={
                    errors.businessAddress ? "settings-businessAddress-error" : undefined
                  }
                  onChange={(e) => editForm({ businessAddress: e.target.value })}
                />
              </Field>
              <Field
                label="Teléfono de contacto"
                id="settings-businessPhone"
                error={errors.businessPhone}
              >
                <Input
                  id="settings-businessPhone"
                  type="tel"
                  autoComplete="tel"
                  value={form.businessPhone}
                  maxLength={30}
                  disabled={readStatus !== "ready" || businessState === "saving"}
                  aria-invalid={Boolean(errors.businessPhone)}
                  aria-describedby={
                    errors.businessPhone ? "settings-businessPhone-error" : undefined
                  }
                  onChange={(e) => editForm({ businessPhone: e.target.value })}
                />
              </Field>
              <Field label="Código de moneda" id="settings-currency">
                <Input id="settings-currency" value={settings.currency} readOnly />
              </Field>
            </div>
            <div className="gs-divider" />
            <label className="gs-check-row" htmlFor="settings-tax-enabled">
              <input
                id="settings-tax-enabled"
                type="checkbox"
                checked={form.taxCalculationEnabled === true}
                disabled={readStatus !== "ready" || businessState === "saving"}
                onChange={(event) => editForm({ taxCalculationEnabled: event.target.checked })}
              />
              Aplicar ITBIS
            </label>
            <div className="gs-actionbar">
              <Button
                type="submit"
                disabled={!canSave}
                aria-busy={businessState === "saving"}
                className={goldButton}
              >
                {businessState === "saving" ? "Guardando…" : "Guardar ajustes"}
              </Button>
              <Button type="button" variant="outline" disabled={!canSave} onClick={discard}>
                Descartar cambios
              </Button>
              <span role="status" aria-live="polite">
                {stateMessage}
              </span>
            </div>
          </form>
          <section
            id="settings-panel-sales"
            role="tabpanel"
            aria-labelledby="settings-tab-sales"
            tabIndex={0}
            hidden={activeSection !== "sales"}
            className="gs-panel gs-shell-card gs-settings-card"
          >
            <CardHead title="Punto de venta" description="Preferencias para las nuevas ventas." />
            <form
              className="gs-settings-card"
              onSubmit={(event) => {
                event.preventDefault();
                void saveCustomer();
              }}
            >
              <fieldset
                className="gs-field"
                disabled={readStatus !== "ready" || customerStatus === "saving"}
              >
                <legend className="mb-2 text-sm font-medium">Tipo de cliente predeterminado</legend>
                <div className="gs-choice-group">
                  {(["occasional", "registered"] as const).map((mode) => (
                    <label className="gs-choice" key={mode}>
                      <input
                        type="radio"
                        name="customer"
                        checked={customerMode === mode}
                        onChange={() => {
                          setCustomerDraft(mode);
                          setCustomerStatus("idle");
                        }}
                      />
                      {mode === "occasional" ? "Cliente ocasional" : "Cliente registrado"}
                    </label>
                  ))}
                </div>
                <p className="gs-muted">
                  El crédito solo está disponible para clientes registrados.
                </p>
              </fieldset>
              <div className="gs-actionbar">
                <Button
                  type="submit"
                  className={goldButton}
                  disabled={
                    customerMode === customerDefault ||
                    readStatus !== "ready" ||
                    customerStatus === "saving"
                  }
                >
                  Guardar preferencia
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={customerMode === customerDefault || customerStatus === "saving"}
                  onClick={() => {
                    setCustomerDraft(null);
                    setCustomerStatus("idle");
                  }}
                >
                  Descartar cambios
                </Button>
                <span role="status">
                  {customerStatus === "saved"
                    ? "Preferencia guardada."
                    : customerStatus === "failed"
                      ? "No se pudo guardar la preferencia."
                      : null}
                </span>
              </div>
            </form>
            <div className="gs-divider" />
            <CardHead title="Control de caja" description="Una caja física; turnos consecutivos.">
              <span className="gs-state" data-on={settings.cashControlEnabled}>
                <span className="gs-dot" />
                {settings.cashControlEnabled ? "Activado" : "Desactivado"}
              </span>
            </CardHead>
            <div>
              <label className="gs-check-row" htmlFor="settings-cash-control">
                <input
                  id="settings-cash-control"
                  type="checkbox"
                  checked={settings.cashControlEnabled === true}
                  disabled={
                    readStatus !== "ready" ||
                    savingCashControl ||
                    (settings.cashControlEnabled && cashOpen !== false)
                  }
                  onChange={(event) => setCashChange(event.target.checked)}
                />
                Control de caja diaria
              </label>
              <p className="gs-muted mt-2">
                Al activarlo, las nuevas ventas y los abonos requieren una caja abierta.
              </p>
            </div>
            <p className="gs-muted" role="status">
              {cashOpen
                ? "Cierra el turno abierto antes de desactivar el control."
                : checkingCash
                  ? "Consultando estado de caja…"
                  : !cashReadError
                    ? "No se puede desactivar el control mientras exista un turno abierto."
                    : "No se pudo consultar el estado de caja."}
            </p>
            {cashReadError && (
              <Button
                type="button"
                variant="outline"
                className="self-start"
                onClick={() => setCashRevision((value) => value + 1)}
              >
                Reintentar
              </Button>
            )}
          </section>
          <section
            id="settings-panel-print"
            role="tabpanel"
            aria-labelledby="settings-tab-print"
            tabIndex={0}
            hidden={activeSection !== "print"}
            className="gs-panel"
          >
            <div className="gs-print-columns">
              <form
                className="gs-shell-card gs-settings-card"
                onSubmit={(event) => {
                  event.preventDefault();
                  savePaper();
                }}
              >
                <CardHead
                  title="Recibos de venta"
                  description="Formato predeterminado en este navegador."
                />
                <Field id="settings-receipt-paper" label="Formato de recibo">
                  <select
                    id="settings-receipt-paper"
                    value={paper}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    onChange={(event) => {
                      setPaperDraft(parseReceiptPaper(event.target.value));
                      setPaperStatus("");
                    }}
                  >
                    {receiptPaperOptions.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                <p className="gs-muted">Puedes cambiar el formato al abrir cualquier recibo.</p>
                <div className="gs-actionbar">
                  <Button type="submit" disabled={paper === receiptPaper} className={goldButton}>
                    Guardar preferencia
                  </Button>
                  <span role="status">{paperStatus}</span>
                </div>
                <div className="gs-divider" />
                <div>
                  <h3 className="gs-print-subtitle">Prueba de impresión</h3>
                  <p className="gs-muted mt-1">
                    Comprueba el formato con un recibo de muestra. No registra una venta.
                  </p>
                </div>
                <Button
                  type="button"
                  className="self-start"
                  variant="outline"
                  onClick={() => setPrintSample("receipt")}
                >
                  <Printer /> Imprimir prueba
                </Button>
              </form>
              <section
                className="gs-shell-card gs-settings-card gs-card-tight"
                aria-label="Etiquetas de código de barras"
              >
                <CardHead
                  title="Etiquetas de código de barras"
                  description="Los ajustes válidos se guardan al cambiarlos."
                />
                <LabelSizeControls
                  key={labelRevision}
                  settings={settings}
                  disabled={readStatus !== "ready" || savingLabels}
                  onChange={saveLabelPatch}
                  onPrintReadyChange={setLabelPrintReady}
                  embedded
                />
                <div className="gs-divider" />
                <div className="gs-actionbar">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={readStatus !== "ready" || savingLabels || !labelPrintReady}
                    onClick={() => setPrintSample("label")}
                  >
                    <Printer /> Imprimir prueba
                  </Button>
                  <ConfirmAction
                    title="Restablecer tamaño de etiqueta"
                    description="Volver a 50 × 30 mm y a las barras predeterminadas. El precio y los datos del negocio se conservan."
                    action="Restablecer"
                    onConfirm={resetLabel}
                  >
                    <Button
                      type="button"
                      variant="outline"
                      disabled={readStatus !== "ready" || savingLabels}
                    >
                      Restablecer tamaño
                    </Button>
                  </ConfirmAction>
                </div>
              </section>
            </div>
          </section>
          <section
            id="settings-panel-system"
            role="tabpanel"
            aria-labelledby="settings-tab-system"
            tabIndex={0}
            hidden={activeSection !== "system"}
            className="gs-panel gs-shell-card gs-system-card"
          >
            <div className="gs-settings-card">
              <CardHead title="Información del sistema" />
              <dl className="gs-info-rows">
                <div>
                  <dt>Aplicación</dt>
                  <dd>Grace Supply</dd>
                </div>
                <div>
                  <dt>Versión</dt>
                  <dd>
                    {typeof __GRACE_BUILD_VERSION__ === "string"
                      ? __GRACE_BUILD_VERSION__
                      : "No disponible"}
                  </dd>
                </div>
                <div>
                  <dt>Entorno</dt>
                  <dd>{import.meta.env.MODE === "production" ? "Producción" : "Desarrollo"}</dd>
                </div>
              </dl>
            </div>
            <div className="gs-settings-card">
              <CardHead
                title="Caché local"
                description="Borra solo las listas temporales de este navegador. Se conservan la sesión, las preferencias de impresión y los datos de PostgreSQL."
              />
              <div className="gs-actionbar">
                <ConfirmAction
                  title="Borrar caché local"
                  description="Se quitarán únicamente las listas temporales. La sesión, las preferencias de impresión y los datos de PostgreSQL se conservan."
                  action="Borrar caché local"
                  onConfirm={clearLocalCache}
                >
                  <Button type="button" variant="destructive">
                    Borrar caché local
                  </Button>
                </ConfirmAction>
              </div>
            </div>
          </section>
        </div>
      </div>
      <AlertDialog
        open={cashChange !== null}
        onOpenChange={(open) => {
          if (!open) setCashChange(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {cashChange ? "Activar control de caja" : "Desactivar control de caja"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {cashChange
                ? "Las nuevas ventas y los abonos requerirán una caja abierta."
                : "Las nuevas ventas y los abonos podrán registrarse sin abrir caja."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (cashChange !== null) void saveCashControl(cashChange);
              }}
            >
              Confirmar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog
        open={printSample !== null}
        onOpenChange={(open) => {
          if (!open) setPrintSample(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Prueba de impresión</DialogTitle>
            <DialogDescription>
              {printSample === "label" ? "Etiqueta de muestra" : "Recibo de muestra"}. No registra
              una venta.
            </DialogDescription>
          </DialogHeader>
          <div className="gs-test-paper">
            {printSample === "receipt" ? (
              <article
                ref={receiptRef}
                id="receipt-print"
                className="gs-mini-receipt"
                data-format={paper}
              >
                <div className="receipt-heading">
                  <strong className="receipt-business">{settings.businessName}</strong>
                  <p>Recibo de prueba</p>
                </div>
                <table className="w-full">
                  <thead>
                    <tr>
                      <th>Producto</th>
                      <th>Cant.</th>
                      <th>Precio</th>
                      <th>Importe</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Producto de muestra</td>
                      <td>1</td>
                      <td>RD$120.00</td>
                      <td>RD$120.00</td>
                    </tr>
                  </tbody>
                </table>
                <p className="receipt-total">Total RD$120.00</p>
              </article>
            ) : (
              <div className="gs-mini-label">
                <strong>{settings.businessName}</strong>
                <p>Etiqueta de prueba</p>
                <Barcode value="MUESTRA-080" width={1.3} height={30} />
                {settings.labelShowPrice && <p>RD$120.00</p>}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPrintSample(null)}>
              Cerrar
            </Button>
            <Button
              type="button"
              disabled={printing}
              className={goldButton}
              onClick={() => void printExample()}
            >
              <Printer /> Imprimir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CardHead({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="gs-card-head">
      <div>
        <h2>{title}</h2>
        {description && <p className="gs-muted">{description}</p>}
      </div>
      {children}
    </div>
  );
}

function ConfirmAction({
  title,
  description,
  action,
  onConfirm,
  children,
}: {
  title: string;
  description: string;
  action: string;
  onConfirm: () => void | Promise<void>;
  children: React.ReactNode;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={() => void onConfirm()}>{action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Field({
  label,
  id,
  error,
  children,
}: {
  label: string;
  id: string;
  error?: string;
  children: React.ReactNode;
}) {
  const errorId = `${id}-error`;
  return (
    <div
      className={
        "gs-field" +
        (id === "settings-businessName" || id === "settings-businessAddress" ? " gs-span" : "")
      }
    >
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={errorId} className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
