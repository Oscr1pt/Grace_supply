import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { printSaleReceipt, type ReceiptPaper } from "@/lib/receiptPrint";
import { useSupabaseView, fmtMoney, fmtDate } from "@/lib/storage";
import { useSettings } from "@/lib/settings";
import type {
  PostSaleRequest,
  Sale,
  SaleLine,
  SalePaymentAllocation,
  SalePaymentMethod,
} from "@/lib/types";
import { calculateSalePaymentDraft } from "@/lib/salePaymentDraft.js";
import { parseSalePaymentAllocations, salePaymentMethodLabel } from "@/lib/salePayments.js";
import { isReceiptPolicyApplicable, receiptPolicyCopy } from "@/lib/receiptPolicy.js";
import { PageHeader } from "@/components/PageHeader";
import { SaleBarcodeInput } from "@/components/SaleBarcodeInput";
import { addSaleUnit, findScannedProduct } from "@/lib/saleBarcode";
import { SearchableEntitySelect } from "@/components/SearchableEntitySelect";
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  Plus,
  Ban,
  Receipt as ReceiptIcon,
  Printer,
  X,
  Package,
  History,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { PersistenceError, userPersistenceMessage } from "@/lib/persistence.js";
import {
  getConfirmedBusinessOperation,
  postBusinessOperation,
  runFinancialCorrection,
} from "@/lib/businessOperations";
import { useAuth } from "@/lib/auth";
import { clampSaleQuantity } from "@/lib/catalog.js";
import { supabase } from "@/lib/supabase";
import { deriveSalesPolicyState } from "@/lib/salesPolicy.js";
import { calculateSaleTax } from "@/lib/salesTaxPolicy.js";
import { validateSaleDraft } from "@/lib/businessDocumentValidation.js";
import {
  clearPendingBusinessOperation,
  persistPendingBusinessOperation,
  readPendingBusinessOperation,
} from "@/lib/pendingBusinessOperation.js";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { HistoryFilterBar } from "@/components/HistoryFilterBar";
import { HistoryPagination } from "@/components/HistoryPagination";
import { loadSaleHistoryLines, useSalesHistory } from "@/lib/historyQueries";
import type { HistoryPeriod } from "@/lib/historyDateRange.js";
import { CashControlActions } from "@/components/CashControlActions";

export const Route = createFileRoute("/_app/sales")({
  validateSearch: (search: Record<string, unknown>) => ({
    new: search.new === "1" ? "1" : undefined,
  }),
  component: SalesPage,
});

function SalesPage() {
  const { new: newSaleIntent } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [historySearch, setHistorySearch] = useState("");
  const [historyPeriod, setHistoryPeriod] = useState<HistoryPeriod>("all");
  const [historyFrom, setHistoryFrom] = useState("");
  const [historyTo, setHistoryTo] = useState("");
  const [historyPageNumber, setHistoryPageNumber] = useState(1);
  const {
    records: sales,
    totalCount: salesTotalCount,
    refresh: refreshSales,
    loading: salesLoading,
    error: salesError,
    dateError: salesDateError,
  } = useSalesHistory({
    search: historySearch,
    period: historyPeriod,
    from: historyFrom,
    to: historyTo,
    page: historyPageNumber,
  });
  const {
    data: clients,
    refresh: refreshClients,
    loading: clientsLoading,
    loadError: clientsError,
  } = useSupabaseView("sales_client_lookup");
  const {
    data: inventory,
    refresh: refreshInventory,
    loading: inventoryLoading,
    loadError: inventoryError,
  } = useSupabaseView("sales_inventory_lookup");
  const requestKey = useRef<string | null>(null);
  const submitLock = useRef(false);
  const annulLock = useRef(false);
  const [settings] = useSettings();
  const { user, can } = useAuth();
  const canCreateSales = can("sales");
  const [taxPolicyState, setTaxPolicyState] = useState<
    "loading" | "unknown" | "blocked" | "unsupported" | "approved"
  >("loading");
  const [taxPolicyError, setTaxPolicyError] = useState<string | null>(null);
  const [taxPolicyConfig, setTaxPolicyConfig] = useState({ enabled: false, rate: 18 });
  const policyRequest = useRef(0);
  const [pendingOperationType, setPendingOperationType] = useState<string | null>(null);
  const [pendingOperationError, setPendingOperationError] = useState<string | null>(null);
  const annulKeys = useRef(new Map<string, string>());

  const [posTab, setPosTab] = useState<"productos" | "historial" | "cuadres">("productos");
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogPage, setCatalogPage] = useState(1);
  const [customerMode, setCustomerMode] = useState<"registered" | "occasional">("registered");
  const [clientId, setClientId] = useState("");
  const [walkInName, setWalkInName] = useState("");
  const [lines, renderLines] = useState<SaleLine[]>([]);
  const draftLines = useRef<SaleLine[]>([]);
  // Keep the draft current across consecutive input events before React renders.
  const setLines = useCallback((next: SaleLine[]) => {
    draftLines.current = next;
    renderLines(next);
  }, []);
  const [pickItem, setPickItem] = useState("");
  const [selectedPaymentMethods, setSelectedPaymentMethods] = useState<SalePaymentMethod[]>([
    "efectivo",
  ]);
  const [paymentAmounts, setPaymentAmounts] = useState<Partial<Record<SalePaymentMethod, string>>>(
    {},
  );
  const [cashReceived, setCashReceived] = useState("");
  const [dueDate, setDueDate] = useState<string>("");
  const [viewing, setViewing] = useState<Sale | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const receiptRequest = useRef(0);
  const receiptController = useRef<AbortController | null>(null);
  const [annulTarget, setAnnulTarget] = useState<Sale | null>(null);
  const [annulReason, setAnnulReason] = useState("");
  const [annulPending, setAnnulPending] = useState(false);
  const [annulUncertain, setAnnulUncertain] = useState(false);
  const [pending, setPending] = useState(false);
  const [needsReconciliation, setNeedsReconciliation] = useState(false);
  const [saleValidationErrors, setSaleValidationErrors] = useState<Record<string, string>>({});
  const newSaleIntentHandled = useRef(false);

  const clearNewSaleIntent = useCallback(() => {
    void navigate({
      search: (previous) => ({ ...previous, new: undefined }),
      replace: true,
    });
  }, [navigate]);

  const refreshTaxPolicy = useCallback(async () => {
    const request = ++policyRequest.current;
    setTaxPolicyState("loading");
    setTaxPolicyError(null);
    if (!user?.authUserId) {
      setTaxPolicyState("unknown");
      return "unknown" as const;
    }
    try {
      const { data, error } = await supabase
        .from("sales_posting_status")
        .select("tax_policy_approved,sales_posting_supported")
        .maybeSingle();
      const { data: previewConfig } = await supabase
        .from("sales_tax_preview_status")
        .select("tax_calculation_enabled,tax_rate,tax_policy_status")
        .maybeSingle();
      const state = deriveSalesPolicyState({ data, error });
      if (request === policyRequest.current) {
        if (previewConfig) {
          setTaxPolicyConfig({
            enabled: previewConfig.tax_calculation_enabled === true,
            rate: Number(previewConfig.tax_rate ?? 18),
          });
        }
        setTaxPolicyState(state);
        if (state === "unknown")
          setTaxPolicyError(
            error
              ? "No se pudo consultar la política tributaria con tus permisos actuales."
              : "No tienes acceso a la política tributaria; solicita a un administrador que confirme su estado.",
          );
      }
      return state;
    } catch {
      if (request === policyRequest.current) {
        setTaxPolicyState("unknown");
        setTaxPolicyError(
          "No se pudo confirmar la política tributaria. Las ventas permanecerán bloqueadas.",
        );
      }
      return "unknown" as const;
    }
  }, [user?.authUserId]);

  useEffect(() => {
    if (!user?.authUserId) return;
    void refreshTaxPolicy();
    const onFocus = () => void refreshTaxPolicy();
    window.addEventListener("focus", onFocus);
    return () => {
      policyRequest.current += 1;
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshTaxPolicy, user?.authUserId]);

  useEffect(() => {
    if (!user?.authUserId || typeof window === "undefined") return;
    try {
      const operation = readPendingBusinessOperation(window.sessionStorage, user.authUserId);
      if (!operation) return;
      setPendingOperationType(operation.type);
      if (operation.type === "financial_annulment" && operation.request.document_type === "sale") {
        const context = operation.context as { document?: Sale; reason?: string } | undefined;
        annulKeys.current.set(String(operation.request.document_id), operation.idempotencyKey);
        if (context?.document) setAnnulTarget(context.document);
        if (context?.reason) setAnnulReason(context.reason);
        setAnnulUncertain(true);
        return;
      }
      if (operation.type !== "sale") return;
      requestKey.current = operation.idempotencyKey;
      setNeedsReconciliation(true);
      if (operation.context && typeof operation.context === "object") {
        const context = operation.context as {
          customerMode?: "registered" | "occasional";
          clientId?: string;
          walkInName?: string;
          lines?: SaleLine[];
          paymentType?: "contado" | "credito";
          selectedPaymentMethods?: SalePaymentMethod[];
          paymentAmounts?: Partial<Record<SalePaymentMethod, string>>;
          cashReceived?: string;
          dueDate?: string;
        };
        if (context.customerMode) setCustomerMode(context.customerMode);
        if (context.clientId) setClientId(context.clientId);
        if (context.walkInName) setWalkInName(context.walkInName);
        if (Array.isArray(context.lines)) setLines(context.lines);
        if (Array.isArray(context.selectedPaymentMethods))
          setSelectedPaymentMethods(context.selectedPaymentMethods);
        else if (context.paymentType)
          setSelectedPaymentMethods([context.paymentType === "credito" ? "credito" : "efectivo"]);
        if (context.paymentAmounts) setPaymentAmounts(context.paymentAmounts);
        if (context.cashReceived) setCashReceived(context.cashReceived);
        if (context.dueDate) setDueDate(context.dueDate);
      }
    } catch (error) {
      setPendingOperationType("unreadable");
      setNeedsReconciliation(true);
      setTaxPolicyError(
        error instanceof Error
          ? error.message
          : "Existe una operación financiera pendiente que requiere revisión.",
      );
    }
  }, [setLines, user?.authUserId]);

  useEffect(() => {
    if (newSaleIntent !== "1") {
      newSaleIntentHandled.current = false;
      return;
    }
    if (newSaleIntentHandled.current || !user?.authUserId || taxPolicyState === "loading") return;

    newSaleIntentHandled.current = true;
    clearNewSaleIntent();
    if (!canCreateSales) {
      toast.error("Tu cuenta no tiene permiso para registrar ventas.");
      return;
    }
    if (pendingOperationType) {
      toast.error("Resuelve la operación pendiente antes de iniciar otra venta.");
      return;
    }
    if (taxPolicyState !== "approved") {
      toast.error("La política tributaria vigente no permite iniciar una venta.");
      return;
    }
  }, [
    canCreateSales,
    clearNewSaleIntent,
    newSaleIntent,
    pendingOperationType,
    taxPolicyState,
    user?.authUserId,
  ]);

  const saleTaxPreview = calculateSaleTax(
    lines.map((line) => ({
      ...line,
      taxClassification: line.taxClassification ?? "pendiente",
    })),
    {
      enabled: taxPolicyConfig.enabled,
      rate: taxPolicyConfig.rate,
      pricesInclude: settings.taxPricesInclude === true,
      status: taxPolicyState === "approved" ? "approved" : "pending",
    },
  );
  const subtotal = saleTaxPreview.subtotal;
  const tax = saleTaxPreview.tax;
  const total = saleTaxPreview.total;
  const paymentType = selectedPaymentMethods.includes("credito") ? "credito" : "contado";
  const effectivePaymentAmounts = Object.fromEntries(
    selectedPaymentMethods.map((method) => [
      method,
      paymentAmounts[method] ?? (selectedPaymentMethods.length === 1 ? total.toFixed(2) : ""),
    ]),
  ) as Partial<Record<SalePaymentMethod, string>>;
  const paymentDraft = calculateSalePaymentDraft(
    total,
    effectivePaymentAmounts,
    cashReceived ||
      (selectedPaymentMethods.length === 1 && selectedPaymentMethods[0] === "efectivo"
        ? total.toFixed(2)
        : ""),
  );
  const catalogProducts = useMemo(() => {
    const query = catalogSearch
      .trim()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase();
    return inventory.filter((item) => {
      if (!query) return true;
      return [item.name, item.sku, item.id].some((value) =>
        String(value ?? "")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLocaleLowerCase()
          .includes(query),
      );
    });
  }, [catalogSearch, inventory]);
  const catalogPageSize = 12;
  const catalogPageCount = Math.max(1, Math.ceil(catalogProducts.length / catalogPageSize));
  const visibleCatalogProducts = catalogProducts.slice(
    (catalogPage - 1) * catalogPageSize,
    catalogPage * catalogPageSize,
  );

  const togglePaymentMethod = (method: SalePaymentMethod) => {
    if (method === "credito" && customerMode !== "registered") return;
    const preserved = { ...paymentAmounts };
    if (selectedPaymentMethods.length === 1 && preserved[selectedPaymentMethods[0]] === undefined) {
      preserved[selectedPaymentMethods[0]] = total.toFixed(2);
    }
    setPaymentAmounts(preserved);
    setSelectedPaymentMethods(
      selectedPaymentMethods.includes(method)
        ? selectedPaymentMethods.filter((item) => item !== method)
        : [...selectedPaymentMethods, method],
    );
    setSaleValidationErrors({});
  };

  const addLine = (item: (typeof inventory)[number]) => {
    if (pending || submitLock.current || needsReconciliation || !canCreateSales) {
      return "La venta no está disponible para agregar productos.";
    }
    const result = addSaleUnit(draftLines.current, item);
    if (result.error !== undefined) {
      return result.error;
    }
    setLines(result.lines);
    setSaleValidationErrors({});
    return null;
  };

  const scanProduct = (sku: string) => {
    if (inventoryLoading || inventoryError) {
      return { ok: false, message: "No se pueden consultar los productos." };
    }
    const { item, ambiguous } = findScannedProduct(inventory, sku);
    if (!item) {
      return {
        ok: false,
        message: ambiguous
          ? "El código de barras coincide con varios productos."
          : "Código de barras no encontrado",
      };
    }
    const error = addLine(item);
    return error ? { ok: false, message: error } : { ok: true, message: item.name + " agregado" };
  };

  const removeLine = (id: string) => {
    setLines(draftLines.current.filter((l) => l.itemId !== id));
    setSaleValidationErrors({});
  };
  const setQty = (id: string, requested: number) => {
    const product = inventory.find((item) => item.id === id);
    const available = product?.quantity ?? 0;
    if (!Number.isSafeInteger(requested) || requested < 1) {
      toast.error("La cantidad debe ser un número entero mayor que cero.");
      return;
    }
    if (requested > available) {
      toast.error(
        `La cantidad no puede superar ${available} unidad${available === 1 ? "" : "es"} disponible${available === 1 ? "" : "s"}.`,
      );
      return;
    }
    setLines(
      draftLines.current.map((line) =>
        line.itemId === id ? { ...line, quantity: clampSaleQuantity(requested, available) } : line,
      ),
    );
    setSaleValidationErrors({});
  };

  const reset = () => {
    setCustomerMode("registered");
    setClientId("");
    setWalkInName("");
    setLines([]);
    setPickItem("");
    setSelectedPaymentMethods(["efectivo"]);
    setPaymentAmounts({});
    setCashReceived("");
    setDueDate("");
    setSaleValidationErrors({});
  };

  const changeCustomerMode = (nextMode: "registered" | "occasional") => {
    setCustomerMode(nextMode);
    setClientId("");
    setWalkInName("");
    if (nextMode === "occasional" && selectedPaymentMethods.includes("credito")) {
      setSelectedPaymentMethods((current) => {
        const next = current.filter((method) => method !== "credito");
        return next.length ? next : ["efectivo"];
      });
      setPaymentAmounts((current) => ({ ...current, credito: "" }));
      setDueDate("");
    }
    setSaleValidationErrors({});
  };

  const save = async () => {
    if (submitLock.current || pending || needsReconciliation || pendingOperationType) return;
    if (!canCreateSales) {
      toast.error("Tu cuenta no tiene permiso para registrar ventas.");
      return;
    }
    const errors = validateSaleDraft({
      customerMode,
      clientId,
      walkInName,
      clients,
      lines,
      inventory,
      paymentType,
      dueDate,
    });
    setSaleValidationErrors(errors);
    if (Object.keys(errors).length) {
      toast.error(Object.values(errors)[0]);
      return;
    }
    if (!paymentDraft.complete) {
      const paymentError = paymentDraft.cashTenderSufficient
        ? "Completa el saldo pendiente entre los métodos de pago."
        : "El efectivo entregado debe cubrir el importe asignado a efectivo.";
      setSaleValidationErrors({ ...errors, paymentType: paymentError });
      toast.error(paymentError);
      return;
    }
    if (taxPolicyConfig.enabled && lines.some((line) => line.taxClassification === "pendiente")) {
      const message =
        "Clasifica todos los productos como Gravado o Exento antes de vender con ITBIS activo.";
      setSaleValidationErrors({ lines: message });
      toast.error(message);
      return;
    }
    if (!user?.authUserId) {
      toast.error("La sesión no está confirmada. Inicia sesión antes de registrar la venta.");
      return;
    }
    submitLock.current = true;
    setPending(true);
    let idempotencyKey: string | null = null;
    try {
      if ((await refreshTaxPolicy()) !== "approved") {
        toast.error(
          "La política tributaria no está aprobada o no se puede confirmar. No se registró la venta.",
        );
        return;
      }
      idempotencyKey = requestKey.current ?? globalThis.crypto.randomUUID();
      requestKey.current = idempotencyKey;
      const request: PostSaleRequest = {
        idempotency_key: idempotencyKey,
        client_id: customerMode === "registered" ? clientId : null,
        walk_in_name: customerMode === "occasional" ? walkInName.trim() || null : null,
        payment_type: paymentType,
        due_date: paymentType === "credito" ? dueDate || null : null,
        payment_allocations: paymentDraft.allocations,
        lines: lines.map((line) => ({
          item_id: line.itemId,
          quantity: line.quantity,
          expected_unit_price: line.unitPrice.toFixed(2),
        })),
      };
      if (typeof window === "undefined")
        throw new Error("No se puede conservar la operación pendiente en este entorno.");
      persistPendingBusinessOperation(window.sessionStorage, user.authUserId, {
        type: "sale",
        idempotencyKey,
        request,
        context: {
          customerMode,
          clientId,
          walkInName,
          paymentType,
          selectedPaymentMethods,
          paymentAmounts: effectivePaymentAmounts,
          cashReceived,
          dueDate,
          lines,
        },
      });
      setPendingOperationType("sale");
      const result = await postBusinessOperation("sale", request);
      let paymentAllocations: SalePaymentAllocation[];
      try {
        paymentAllocations = parseSalePaymentAllocations(result.payment_allocations);
      } catch {
        throw new PersistenceError(
          "uncertain",
          "La venta respondió, pero su desglose de pago no se pudo validar. Reconcilia antes de repetir.",
        );
      }
      clearPendingBusinessOperation(window.sessionStorage, user.authUserId, idempotencyKey);
      requestKey.current = null;
      setPendingOperationType(null);
      const savedLines = Array.isArray(result.lines)
        ? (result.lines as Array<Record<string, unknown>>)
        : [];
      const sale: Sale = {
        id: String(result.sale_id),
        receiptNo: String(result.receipt_no),
        clientId: typeof result.client_id === "string" ? result.client_id : null,
        clientNameSnapshot:
          typeof result.client_name_snapshot === "string" ? result.client_name_snapshot : null,
        lines: savedLines.map((line) => ({
          itemId: String(line.item_id),
          sku: String(line.sku),
          name: String(line.name),
          unitPrice: Number(line.unit_price),
          quantity: Number(line.quantity),
          taxClassification:
            line.tax_classification === "gravado" ||
            line.tax_classification === "exento" ||
            line.tax_classification === "pendiente"
              ? line.tax_classification
              : undefined,
        })),
        subtotal: Number(result.subtotal),
        taxRate: Number(result.tax_rate ?? 0),
        tax: Number(result.tax),
        total: Number(result.total),
        paymentType: result.payment_type === "credito" ? "credito" : "contado",
        paymentAllocations,
        dueDate: typeof result.due_date === "string" ? result.due_date : undefined,
        createdAt:
          typeof result.created_at === "string" ? result.created_at : new Date().toISOString(),
      };
      void refreshSales();
      void refreshInventory();
      toast.success(
        paymentType === "credito" ? "Venta y cuenta por cobrar confirmadas" : "Venta confirmada",
      );
      reset();
      setReceiptLoading(false);
      setReceiptError(null);
      setViewing(sale);
    } catch (e) {
      const uncertain = e instanceof PersistenceError && e.kind === "uncertain";
      if (uncertain) {
        setNeedsReconciliation(true);
        setPendingOperationType("sale");
      } else {
        if (idempotencyKey && typeof window !== "undefined" && user?.authUserId)
          clearPendingBusinessOperation(window.sessionStorage, user.authUserId, idempotencyKey);
        requestKey.current = null;
        setPendingOperationType(null);
      }
      toast.error(userPersistenceMessage(e));
    } finally {
      submitLock.current = false;
      setPending(false);
    }
  };

  const reconcileSale = async () => {
    const key = requestKey.current;
    if (!key || pending || !user?.authUserId || pendingOperationType !== "sale") return;
    setPending(true);
    try {
      const result = await getConfirmedBusinessOperation("sale", key);
      if (!result) {
        toast.error(
          "La operación todavía no aparece confirmada. Conserva este formulario y vuelve a consultar.",
        );
        return;
      }
      const savedLines = Array.isArray(result.lines)
        ? (result.lines as Array<Record<string, unknown>>)
        : [];
      const sale: Sale = {
        id: String(result.sale_id),
        receiptNo: String(result.receipt_no),
        clientId: typeof result.client_id === "string" ? result.client_id : null,
        clientNameSnapshot:
          typeof result.client_name_snapshot === "string" ? result.client_name_snapshot : null,
        lines: savedLines.map((line) => ({
          itemId: String(line.item_id),
          sku: String(line.sku),
          name: String(line.name),
          unitPrice: Number(line.unit_price),
          quantity: Number(line.quantity),
        })),
        subtotal: Number(result.subtotal),
        taxRate: Number(result.tax_rate),
        tax: Number(result.tax),
        total: Number(result.total),
        paymentType: result.payment_type === "credito" ? "credito" : "contado",
        paymentAllocations: parseSalePaymentAllocations(result.payment_allocations),
        dueDate: typeof result.due_date === "string" ? result.due_date : undefined,
        createdAt:
          typeof result.created_at === "string" ? result.created_at : new Date().toISOString(),
      };
      clearPendingBusinessOperation(window.sessionStorage, user.authUserId, key);
      requestKey.current = null;
      setNeedsReconciliation(false);
      setPendingOperationType(null);
      void refreshSales();
      void refreshInventory();
      toast.success("Venta confirmada y reconciliada");
      reset();
      setReceiptLoading(false);
      setReceiptError(null);
      setViewing(sale);
    } catch (error) {
      toast.error(userPersistenceMessage(error));
    } finally {
      setPending(false);
    }
  };

  const confirmAnnulment = async () => {
    const document = annulTarget;
    const reason = annulReason.trim();
    if (
      !document ||
      annulLock.current ||
      annulPending ||
      pendingOperationType ||
      user?.role !== "admin"
    )
      return;
    if (!reason || reason.length > 500) {
      toast.error("Escribe un motivo de 1 a 500 caracteres.");
      return;
    }
    if (!user.authUserId) {
      toast.error("La sesión no está confirmada.");
      return;
    }
    const key = annulKeys.current.get(document.id) ?? globalThis.crypto.randomUUID();
    annulKeys.current.set(document.id, key);
    const request = {
      idempotency_key: key,
      document_type: "sale",
      document_id: document.id,
      reason,
    };
    annulLock.current = true;
    setAnnulPending(true);
    try {
      persistPendingBusinessOperation(window.sessionStorage, user.authUserId, {
        type: "financial_annulment",
        idempotencyKey: key,
        request,
        context: { documentType: "sale", documentId: document.id, reason, document },
      });
      setPendingOperationType("financial_annulment");
      await runFinancialCorrection("financial_annulment", request);
      clearPendingBusinessOperation(window.sessionStorage, user.authUserId, key);
      annulKeys.current.delete(document.id);
      setPendingOperationType(null);
      setAnnulTarget(null);
      setAnnulReason("");
      setAnnulUncertain(false);
      void refreshSales();
      void refreshInventory();
      toast.success("Venta anulada con compensación persistida.");
    } catch (error) {
      const uncertain = error instanceof PersistenceError && error.kind === "uncertain";
      setAnnulUncertain(uncertain);
      if (!uncertain) {
        clearPendingBusinessOperation(window.sessionStorage, user.authUserId, key);
        annulKeys.current.delete(document.id);
        setPendingOperationType(null);
      }
      toast.error(userPersistenceMessage(error));
    } finally {
      annulLock.current = false;
      setAnnulPending(false);
    }
  };

  const reconcileAnnulment = async () => {
    const document = annulTarget;
    const key = document ? annulKeys.current.get(document.id) : null;
    if (!document || !key || !user?.authUserId || annulPending) return;
    setAnnulPending(true);
    try {
      const result = await getConfirmedBusinessOperation("financial_annulment", key);
      if (!result) {
        toast.error(
          "La anulación todavía no aparece confirmada. Conserva el motivo y vuelve a consultar.",
        );
        return;
      }
      clearPendingBusinessOperation(window.sessionStorage, user.authUserId, key);
      annulKeys.current.delete(document.id);
      setPendingOperationType(null);
      setAnnulTarget(null);
      setAnnulReason("");
      setAnnulUncertain(false);
      void refreshSales();
      void refreshInventory();
      toast.success("Anulación confirmada y reconciliada.");
    } catch (error) {
      toast.error(userPersistenceMessage(error));
    } finally {
      setAnnulPending(false);
    }
  };

  const clientName = (id: string) => clients.find((c) => c.id === id)?.name || "—";
  const historyHasFilters = Boolean(
    historySearch || historyPeriod !== "all" || historyFrom || historyTo,
  );
  const salesPageCount = Math.max(1, Math.ceil(salesTotalCount / 25));

  const commitHistorySearch = useCallback((value: string) => {
    setHistorySearch(value);
    setHistoryPageNumber(1);
  }, []);
  const changeHistoryPeriod = useCallback((value: HistoryPeriod) => {
    setHistoryPeriod(value);
    setHistoryPageNumber(1);
    if (value !== "custom") {
      setHistoryFrom("");
      setHistoryTo("");
    }
  }, []);
  const clearHistoryFilters = useCallback(() => {
    setHistorySearch("");
    setHistoryPeriod("all");
    setHistoryFrom("");
    setHistoryTo("");
    setHistoryPageNumber(1);
  }, []);

  useEffect(() => {
    if (!salesLoading && historyPageNumber > salesPageCount) {
      setHistoryPageNumber(salesPageCount);
    }
  }, [historyPageNumber, salesLoading, salesPageCount]);

  const openReceipt = useCallback(async (sale: Sale) => {
    receiptController.current?.abort();
    const requestId = ++receiptRequest.current;
    setReceiptError(null);
    if (sale.lines.length > 0) {
      setReceiptLoading(false);
      setViewing(sale);
      return;
    }
    const controller = new AbortController();
    receiptController.current = controller;
    setViewing({ ...sale, lines: [] });
    setReceiptLoading(true);
    try {
      const lines = await loadSaleHistoryLines(sale.id, controller.signal);
      if (requestId === receiptRequest.current && !controller.signal.aborted) {
        setViewing((current) => (current?.id === sale.id ? { ...sale, lines } : current));
      }
    } catch {
      if (requestId === receiptRequest.current && !controller.signal.aborted) {
        setReceiptError(
          "No se pudieron cargar los detalles del recibo. Puedes volver a intentarlo.",
        );
      }
    } finally {
      if (requestId === receiptRequest.current && !controller.signal.aborted) {
        setReceiptLoading(false);
      }
    }
  }, []);

  const closeReceipt = useCallback(() => {
    receiptRequest.current += 1;
    receiptController.current?.abort();
    receiptController.current = null;
    setViewing(null);
    setReceiptLoading(false);
    setReceiptError(null);
  }, []);

  const retryReceipt = useCallback(() => {
    if (viewing) void openReceipt(viewing);
  }, [openReceipt, viewing]);

  return (
    <div className="sales-page-root">
      {taxPolicyState !== "approved" && (
        <Alert
          variant={
            taxPolicyState === "blocked" || taxPolicyState === "unsupported"
              ? "destructive"
              : "default"
          }
          className="mb-4"
        >
          <AlertTitle>
            {taxPolicyState === "loading"
              ? "Comprobando política tributaria"
              : taxPolicyState === "blocked"
                ? "Ventas bloqueadas"
                : taxPolicyState === "unsupported"
                  ? "Configuración tributaria no disponible para ventas"
                  : "No se puede confirmar la política tributaria"}
          </AlertTitle>
          <AlertDescription>
            {taxPolicyState === "loading"
              ? "Se verificará el estado vigente antes de habilitar la creación de ventas."
              : taxPolicyState === "blocked"
                ? "La política tributaria y sus parámetros requieren aprobación. No se pueden contabilizar ventas hasta que un administrador confirme la aprobación."
                : taxPolicyState === "unsupported"
                  ? "La configuración vigente requiere un cálculo tributario que todavía no forma parte del flujo autorizado. No se contabilizan ventas."
                  : taxPolicyError ||
                    "Solicita a un administrador que revise los permisos y confirme el estado vigente."}
            {taxPolicyState === "unknown" && (
              <Button
                size="sm"
                variant="outline"
                className="ml-2"
                onClick={() => void refreshTaxPolicy()}
              >
                Reintentar
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {pendingOperationType && pendingOperationType !== "sale" && (
        <Alert variant="destructive" className="mb-4">
          <AlertTitle>Hay otra operación pendiente</AlertTitle>
          <AlertDescription>
            Resuelve o reconcilia la operación {pendingOperationType} desde su pantalla antes de
            iniciar otra operación financiera.
          </AlertDescription>
        </Alert>
      )}
      {pendingOperationError && (
        <Alert variant="destructive" className="mb-4">
          <AlertTitle>Revisión necesaria</AlertTitle>
          <AlertDescription>{pendingOperationError}</AlertDescription>
        </Alert>
      )}
      <PageHeader
        title="Ventas"
        description="Emite recibos, controla ingresos y registra ventas a contado o crédito."
        actions={<CashControlActions />}
      />
      <div className="integrated-pos-grid">
        <section className="integrated-pos-left" aria-label="Ventas y catálogo">
          <nav className="integrated-pos-tabs" aria-label="Vistas de ventas">
            <Button
              variant={posTab === "productos" ? "default" : "ghost"}
              onClick={() => setPosTab("productos")}
              aria-pressed={posTab === "productos"}
            >
              <Package className="mr-2 h-4 w-4" />
              Productos
            </Button>
            <Button
              variant={posTab === "historial" ? "default" : "ghost"}
              onClick={() => setPosTab("historial")}
              aria-pressed={posTab === "historial"}
            >
              <History className="mr-2 h-4 w-4" />
              Historial
            </Button>
            <Button
              variant={posTab === "cuadres" ? "default" : "ghost"}
              onClick={() => setPosTab("cuadres")}
              aria-pressed={posTab === "cuadres"}
            >
              <Wallet className="mr-2 h-4 w-4" />
              Cuadres
            </Button>
          </nav>
          {posTab === "productos" && (
            <div className="pos-catalog">
              <div className="pos-catalog-heading">
                <div>
                  <h2 className="text-lg font-semibold">Productos</h2>
                  <p className="text-xs text-muted-foreground">
                    Busca por nombre, SKU o identificador.
                  </p>
                </div>
                <Input
                  value={catalogSearch}
                  onChange={(event) => {
                    setCatalogSearch(event.target.value);
                    setCatalogPage(1);
                  }}
                  placeholder="Buscar productos…"
                  aria-label="Buscar productos por nombre, SKU o código de barras"
                />
              </div>
              {inventoryLoading ? (
                <p className="p-6 text-sm text-muted-foreground" role="status">
                  Cargando catálogo…
                </p>
              ) : inventoryError ? (
                <Alert variant="destructive">
                  <AlertTitle>No se pudo cargar el catálogo</AlertTitle>
                  <AlertDescription>
                    {inventoryError}
                    <Button
                      size="sm"
                      variant="outline"
                      className="ml-2"
                      onClick={() => void refreshInventory()}
                    >
                      Reintentar
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : catalogProducts.length === 0 ? (
                <p className="p-8 text-center text-sm text-muted-foreground">
                  No hay productos que coincidan con la búsqueda.
                </p>
              ) : (
                <div className="pos-catalog-cards">
                  {visibleCatalogProducts.map((item) => {
                    const unavailable = Number(item.quantity) < 1;
                    return (
                      <button
                        type="button"
                        key={item.id}
                        className="pos-product-card"
                        disabled={unavailable || pending || needsReconciliation || !canCreateSales}
                        onClick={() => {
                          const error = addLine(item);
                          if (error) toast.error(error);
                        }}
                        aria-label={`Agregar ${item.name}, SKU ${item.sku}, ${item.quantity} disponibles`}
                      >
                        <span className="pos-product-name">{item.name}</span>
                        <span className="pos-product-sku">{item.sku}</span>
                        <span className="pos-product-meta">
                          <span>
                            {unavailable ? "Sin existencia" : `${item.quantity} disponibles`}
                          </span>
                          <strong>{fmtMoney(item.price, settings.currency)}</strong>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {catalogPageCount > 1 && (
                <div className="pos-catalog-pagination">
                  <span className="text-xs text-muted-foreground">
                    {catalogProducts.length} productos · página {catalogPage} de {catalogPageCount}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={catalogPage <= 1}
                      onClick={() => setCatalogPage((page) => page - 1)}
                    >
                      Anterior
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={catalogPage >= catalogPageCount}
                      onClick={() => setCatalogPage((page) => page + 1)}
                    >
                      Siguiente
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
          {posTab === "cuadres" && (
            <div className="pos-cash-workspace">
              <h2 className="text-lg font-semibold">Cuadres de caja</h2>
              <p className="text-sm text-muted-foreground">
                La caja compartida conserva sus permisos y controles diarios. Usa las acciones de la
                cabecera para abrir la jornada, registrar movimientos, cuadrar y consultar el
                historial. El botón Cuadres abre el historial y permite revisar el detalle de las
                jornadas.
              </p>
            </div>
          )}
          {posTab === "historial" && (
            <div className="pos-history-workspace">
              <HistoryFilterBar
                kind="sales"
                search={historySearch}
                onSearch={commitHistorySearch}
                period={historyPeriod}
                onPeriodChange={changeHistoryPeriod}
                from={historyFrom}
                onFromChange={(value) => {
                  setHistoryFrom(value);
                  setHistoryPageNumber(1);
                }}
                to={historyTo}
                onToChange={(value) => {
                  setHistoryTo(value);
                  setHistoryPageNumber(1);
                }}
                dateError={salesDateError}
                onClear={clearHistoryFilters}
              />

              {salesError && (
                <Alert variant="destructive" className="mb-3">
                  <AlertTitle>No se pudieron cargar las ventas</AlertTitle>
                  <AlertDescription>
                    {salesError}
                    <Button
                      size="sm"
                      variant="outline"
                      className="ml-2"
                      onClick={() => void refreshSales()}
                    >
                      Reintentar
                    </Button>
                  </AlertDescription>
                </Alert>
              )}
              <div className="rounded-lg border border-border bg-card overflow-x-auto">
                <table className="w-full min-w-[680px] text-sm">
                  <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="text-left px-4 py-3">Recibo #</th>
                      <th className="text-left px-4 py-3">Cliente</th>
                      <th className="text-left px-4 py-3">Fecha</th>
                      <th className="text-right px-4 py-3">Piezas</th>
                      <th className="text-right px-4 py-3">Total</th>
                      <th className="px-4 py-3 w-28"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {salesLoading ? (
                      <tr>
                        <td
                          colSpan={6}
                          role="status"
                          className="text-center py-12 text-muted-foreground"
                        >
                          Cargando ventas…
                        </td>
                      </tr>
                    ) : salesError ? (
                      <tr>
                        <td colSpan={6} className="text-center py-12 text-muted-foreground">
                          No se muestran datos porque la lectura falló.
                        </td>
                      </tr>
                    ) : salesDateError ? (
                      <tr>
                        <td colSpan={6} className="text-center py-12 text-muted-foreground">
                          Corrige el rango en los filtros para consultar las ventas.
                        </td>
                      </tr>
                    ) : sales.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="text-center py-12 text-muted-foreground">
                          {historyHasFilters ? (
                            <span>
                              No hay ventas que coincidan con los filtros.
                              <Button
                                variant="link"
                                className="ml-1 h-auto p-0"
                                onClick={clearHistoryFilters}
                              >
                                Limpiar filtros
                              </Button>
                            </span>
                          ) : (
                            "Aún no hay ventas."
                          )}
                        </td>
                      </tr>
                    ) : (
                      sales.map((s) => (
                        <tr key={s.id} className="border-t border-border hover:bg-muted/30">
                          <td className="px-4 py-3 font-mono text-xs">{s.receiptNo}</td>
                          <td className="px-4 py-3">
                            {s.clientName || (s.clientId ? clientName(s.clientId) : "Cliente")}
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground">
                            {fmtDate(s.createdAt)}
                          </td>
                          <td className="px-4 py-3 text-right">{s.pieceCount}</td>
                          <td className="px-4 py-3 text-right font-mono">
                            {fmtMoney(s.total, settings.currency)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex justify-end gap-1">
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => void openReceipt(s)}
                                aria-label={`Ver recibo ${s.receiptNo}`}
                              >
                                <ReceiptIcon className="h-4 w-4" />
                              </Button>
                              {s.voidedAt ? (
                                <span className="px-2 text-xs text-rose-400">
                                  Anulada{s.voidReason ? `: ${s.voidReason}` : ""}
                                </span>
                              ) : (
                                user?.role === "admin" && (
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => {
                                      setAnnulTarget(s);
                                      setAnnulReason("");
                                      setAnnulUncertain(false);
                                    }}
                                    aria-label={`Anular venta ${s.receiptNo}`}
                                    disabled={Boolean(pendingOperationType)}
                                  >
                                    <Ban className="h-4 w-4" />
                                  </Button>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <HistoryPagination
                kind="sales"
                page={historyPageNumber}
                totalCount={salesTotalCount}
                onPageChange={setHistoryPageNumber}
              />
            </div>
          )}
        </section>
        <section className="integrated-pos-sale" aria-label="Venta actual">
          <div className="integrated-pos-sale-heading">
            <div>
              <h2 className="text-lg font-semibold">Venta actual</h2>
              <p className="text-xs text-muted-foreground">
                {lines.length} producto{lines.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>
          <div className="sale-entry-dialog">
            {" "}
            <div className="sale-entry-body space-y-3">
              {Object.keys(saleValidationErrors).length > 0 && (
                <Alert variant="destructive">
                  <AlertTitle>Revisa los datos de la venta</AlertTitle>
                  <AlertDescription>
                    {Object.values(saleValidationErrors).map((message) => (
                      <p key={message}>{message}</p>
                    ))}
                  </AlertDescription>
                </Alert>
              )}
              {(clientsError || inventoryError) && (
                <Alert variant="destructive">
                  <AlertTitle>No se pudo cargar la información necesaria</AlertTitle>
                  <AlertDescription>
                    {clientsError || inventoryError}
                    <div className="mt-2 flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => void refreshClients()}>
                        Reintentar clientes
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void refreshInventory()}>
                        Reintentar artículos
                      </Button>
                    </div>
                  </AlertDescription>
                </Alert>
              )}
              {clientsLoading && (
                <p role="status" className="text-sm text-muted-foreground">
                  Cargando clientes autorizados…
                </p>
              )}
              {inventoryLoading && (
                <p role="status" className="text-sm text-muted-foreground">
                  Cargando artículos activos y existencias…
                </p>
              )}
              <div className="rounded-md border border-border">
                <SaleBarcodeInput
                  disabled={pending || needsReconciliation || !canCreateSales}
                  onScan={scanProduct}
                />
                <div className="sale-entry-manual p-3 flex gap-2 border-b border-border bg-muted/30">
                  <SearchableEntitySelect
                    options={inventory}
                    value={pickItem}
                    onValueChange={setPickItem}
                    getOptionValue={(item) => item.id}
                    getSearchFields={(item) => [item.name, item.sku, item.id]}
                    isOptionDisabled={(item) => Number(item.quantity) < 1}
                    renderOption={(item) => (
                      <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{item.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {item.sku} · ID {item.id.slice(0, 8)}
                          </span>
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {Number(item.quantity) > 0
                            ? `${item.quantity} disponibles`
                            : "Sin existencia"}
                          {" · "}
                          {fmtMoney(item.price, settings.currency)}
                        </span>
                      </span>
                    )}
                    renderValue={(item) => `${item.sku} — ${item.name}`}
                    placeholder="Selecciona producto para agregar"
                    searchPlaceholder="Buscar por nombre, SKU o código…"
                    emptyMessage="No se encontraron productos."
                    className="min-w-0 flex-1"
                  />
                  <Button
                    onClick={() => {
                      const item = inventory.find((product) => product.id === pickItem);
                      if (!item) return;
                      const error = addLine(item);
                      if (error) toast.error(error);
                      else setPickItem("");
                    }}
                    disabled={!pickItem}
                    className="bg-[#D4AF37] text-black hover:bg-[#E5C158] font-semibold border-0"
                  >
                    <Plus /> Agregar
                  </Button>
                </div>
                {lines.length === 0 ? (
                  <div className="p-8 text-center text-sm text-muted-foreground">
                    {inventory.length === 0
                      ? "No hay artículos activos disponibles para vender."
                      : "Sin artículos agregados."}
                  </div>
                ) : (
                  <div
                    className="sale-entry-products"
                    tabIndex={0}
                    role="region"
                    aria-label="Productos agregados"
                  >
                    <table className="w-full table-fixed text-sm">
                      <thead className="text-xs uppercase tracking-wider text-muted-foreground">
                        <tr>
                          <th className="text-left px-3 py-2">Producto</th>
                          <th className="text-right px-3 py-2 w-24">Precio</th>
                          <th className="text-right px-3 py-2 w-20">Cant.</th>
                          <th className="text-right px-3 py-2 w-28">Total</th>
                          <th className="px-3 py-2 w-10"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {lines.map((l) => (
                          <tr key={l.itemId} className="border-t border-border">
                            <td className="px-3 py-2">
                              <div className="truncate font-medium" title={l.name}>
                                {l.name}
                              </div>
                              <div
                                className="truncate text-xs text-muted-foreground font-mono"
                                title={l.sku}
                              >
                                {l.sku}
                              </div>
                            </td>
                            <td className="px-3 py-2 text-right font-mono">
                              {fmtMoney(l.unitPrice, settings.currency)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <Input
                                type="number"
                                min={1}
                                max={inventory.find((item) => item.id === l.itemId)?.quantity ?? 1}
                                value={l.quantity}
                                onChange={(e) => setQty(l.itemId, +e.target.value)}
                                className="h-8 w-16 max-w-full ml-auto text-right"
                                aria-label={`Cantidad de ${l.name}`}
                              />
                            </td>
                            <td className="px-3 py-2 text-right font-mono">
                              {fmtMoney(l.unitPrice * l.quantity, settings.currency)}
                            </td>
                            <td className="px-3 py-2">
                              <Button
                                size="icon"
                                variant="ghost"
                                className="size-7"
                                aria-label={`Quitar ${l.name}`}
                                onClick={() => removeLine(l.itemId)}
                              >
                                <X className="h-4 w-4" />
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="sale-entry-fields grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="sale-customer-mode">Tipo de cliente</Label>
                  <Select
                    value={customerMode}
                    onValueChange={(value) =>
                      changeCustomerMode(value as "registered" | "occasional")
                    }
                  >
                    <SelectTrigger id="sale-customer-mode">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="registered">Cliente registrado</SelectItem>
                      <SelectItem value="occasional">Cliente ocasional</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {customerMode === "registered" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="sale-client">Cliente activo</Label>
                    <SearchableEntitySelect
                      id="sale-client"
                      options={clients.filter((client) => client.status === "activo")}
                      value={clientId}
                      onValueChange={(nextClientId) => {
                        setClientId(nextClientId);
                        setSaleValidationErrors({});
                      }}
                      getOptionValue={(client) => client.id}
                      getSearchFields={(client) => [client.name, client.id]}
                      renderOption={(client) => (
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate">{client.name}</span>
                          <span className="truncate text-xs text-muted-foreground">
                            ID {client.id.slice(0, 8)}
                          </span>
                        </span>
                      )}
                      renderValue={(client) => client.name}
                      placeholder={
                        clients.some((client) => client.status === "activo")
                          ? "Elige un cliente"
                          : "No hay clientes disponibles"
                      }
                      searchPlaceholder="Buscar por nombre o ID…"
                      emptyMessage="No se encontraron clientes activos."
                      aria-invalid={Boolean(saleValidationErrors.clientId)}
                      aria-describedby={
                        saleValidationErrors.clientId ? "sale-client-error" : undefined
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      El UUID identifica al cliente aunque haya nombres iguales.
                    </p>
                    {saleValidationErrors.clientId && (
                      <p id="sale-client-error" role="alert" className="text-xs text-destructive">
                        {saleValidationErrors.clientId}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="sale-walk-in-name">
                      Nombre del cliente ocasional (opcional)
                    </Label>
                    <Input
                      id="sale-walk-in-name"
                      value={walkInName}
                      maxLength={160}
                      autoComplete="name"
                      placeholder="Consumidor final"
                      aria-invalid={Boolean(saleValidationErrors.walkInName)}
                      aria-describedby={
                        saleValidationErrors.walkInName
                          ? "sale-walk-in-name-error"
                          : "sale-walk-in-name-help"
                      }
                      onChange={(event) => {
                        setWalkInName(event.target.value);
                        setSaleValidationErrors({});
                      }}
                    />
                    <p id="sale-walk-in-name-help" className="text-xs text-muted-foreground">
                      Si lo dejas vacío, el recibo mostrará Consumidor final. Este nombre no crea
                      una ficha en Clientes.
                    </p>
                    {saleValidationErrors.walkInName && (
                      <p
                        id="sale-walk-in-name-error"
                        role="alert"
                        className="text-xs text-destructive"
                      >
                        {saleValidationErrors.walkInName}
                      </p>
                    )}
                  </div>
                )}

                <div className="sale-entry-payment space-y-1.5 sm:col-span-2">
                  <Label htmlFor={customerMode === "registered" ? "sale-payment-type" : undefined}>
                    Método de pago
                  </Label>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Métodos de pago">
                    {(
                      [
                        ["efectivo", "Efectivo"],
                        ["tarjeta", "Tarjeta"],
                        ["transferencia", "Transferencia"],
                        ["credito", "Crédito"],
                      ] as const
                    ).map(([method, label]) => {
                      const selected = selectedPaymentMethods.includes(method);
                      return (
                        <Button
                          key={method}
                          id={method === "efectivo" ? "sale-payment-type" : undefined}
                          type="button"
                          size="sm"
                          variant={selected ? "default" : "outline"}
                          aria-pressed={selected}
                          disabled={method === "credito" && customerMode !== "registered"}
                          onClick={() => togglePaymentMethod(method)}
                        >
                          {label}
                        </Button>
                      );
                    })}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {selectedPaymentMethods.map((method) => (
                      <div key={method} className="space-y-1">
                        <Label htmlFor={`sale-payment-${method}`} className="text-xs">
                          {salePaymentMethodLabel(method)} asignado
                        </Label>
                        <Input
                          id={`sale-payment-${method}`}
                          inputMode="decimal"
                          value={effectivePaymentAmounts[method] ?? ""}
                          onChange={(event) => {
                            setPaymentAmounts((current) => ({
                              ...current,
                              [method]: event.target.value,
                            }));
                            setSaleValidationErrors({});
                          }}
                        />
                      </div>
                    ))}
                    {selectedPaymentMethods.includes("efectivo") && (
                      <div className="space-y-1">
                        <Label htmlFor="sale-cash-received" className="text-xs">
                          Efectivo entregado
                        </Label>
                        <Input
                          id="sale-cash-received"
                          inputMode="decimal"
                          value={
                            cashReceived ||
                            (selectedPaymentMethods.length === 1
                              ? (effectivePaymentAmounts.efectivo ?? "")
                              : "")
                          }
                          onChange={(event) => setCashReceived(event.target.value)}
                        />
                        <p className="text-xs text-muted-foreground">
                          Cambio: {fmtMoney(Number(paymentDraft.change ?? 0), settings.currency)}
                        </p>
                      </div>
                    )}
                  </div>
                  <p className="text-sm font-medium" aria-live="polite">
                    {Number(paymentDraft.remaining ?? 0) > 0
                      ? `Saldo pendiente: ${fmtMoney(Number(paymentDraft.remaining), settings.currency)}`
                      : Number(paymentDraft.remaining ?? 0) < 0
                        ? `Exceso asignado: ${fmtMoney(Math.abs(Number(paymentDraft.remaining)), settings.currency)}`
                        : `Saldo pendiente: ${fmtMoney(0, settings.currency)}`}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {customerMode === "registered"
                      ? "El crédito requiere un cliente registrado y activo."
                      : "Las ventas a clientes ocasionales solo se permiten al contado."}
                  </p>
                  {saleValidationErrors.paymentType && (
                    <p role="alert" className="text-xs text-destructive">
                      {saleValidationErrors.paymentType}
                    </p>
                  )}
                </div>
              </div>

              {paymentType === "credito" && (
                <div className="p-3 rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/5 space-y-2">
                  <div className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wider">
                    Venta a Crédito — Cuenta por Cobrar
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="sale-due-date" className="text-xs">
                      Fecha de vencimiento (opcional)
                    </Label>
                    <Input
                      id="sale-due-date"
                      type="date"
                      aria-invalid={Boolean(saleValidationErrors.dueDate)}
                      aria-describedby="sale-due-date-error"
                      value={dueDate}
                      onChange={(e) => {
                        setDueDate(e.target.value);
                        setSaleValidationErrors({});
                      }}
                      className="h-9"
                    />
                    {saleValidationErrors.dueDate && (
                      <p id="sale-due-date-error" role="alert" className="text-xs text-destructive">
                        {saleValidationErrors.dueDate}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {saleValidationErrors.lines && (
                <p role="alert" className="px-3 pb-3 text-xs text-destructive">
                  {saleValidationErrors.lines}
                </p>
              )}
            </div>
            <div className="sale-summary ml-auto w-full sm:w-64 space-y-1 text-sm">
              <Row label="Subtotal" value={fmtMoney(subtotal, settings.currency)} />
              <Row
                label={`ITBIS (${taxPolicyConfig.enabled ? taxPolicyConfig.rate : 0}%)`}
                value={fmtMoney(tax, settings.currency)}
              />
              <div className="h-px bg-border my-1" />
              <Row label="Estimado" value={fmtMoney(total, settings.currency)} bold />
              {taxPolicyConfig.enabled &&
                lines.some((line) => line.taxClassification === "pendiente") && (
                  <p className="text-xs text-destructive" role="alert">
                    Hay productos pendientes de clasificación. Clasifícalos antes de confirmar.
                  </p>
                )}
              <p className="text-xs text-muted-foreground">
                El servidor calculará y confirmará el importe antes de registrar la venta.
              </p>
            </div>
            <DialogFooter className="sale-entry-actions">
              <Button
                variant="outline"
                onClick={() => {
                  reset();
                }}
                disabled={pending || needsReconciliation}
              >
                Cancelar
              </Button>
              <p role="status" className="mr-auto text-sm text-muted-foreground">
                Venta, stock y crédito se confirman en una operación.
              </p>
              {needsReconciliation && (
                <p role="alert" className="text-sm text-destructive">
                  No se recibió confirmación. No repitas la venta; consulta el resultado con la
                  misma clave.
                </p>
              )}
              {needsReconciliation && (
                <Button variant="outline" onClick={reconcileSale} disabled={pending}>
                  Consultar operación
                </Button>
              )}
              <Button
                onClick={save}
                disabled={
                  pending ||
                  needsReconciliation ||
                  Boolean(pendingOperationType) ||
                  taxPolicyState !== "approved" ||
                  clientsLoading ||
                  inventoryLoading ||
                  Boolean(clientsError || inventoryError)
                }
                aria-busy={pending}
                className="bg-[#D4AF37] text-black hover:bg-[#E5C158] font-semibold border-0"
              >
                {pending ? "Confirmando…" : "Confirmar venta"}
              </Button>
            </DialogFooter>
          </div>
        </section>
      </div>

      <ReceiptDialog
        sale={viewing}
        loading={receiptLoading}
        error={receiptError}
        onRetry={retryReceipt}
        onClose={closeReceipt}
      />
      <Dialog
        open={Boolean(annulTarget)}
        onOpenChange={(open) => {
          if (!open && (annulPending || annulUncertain)) return;
          if (!open) {
            setAnnulTarget(null);
            setAnnulReason("");
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Anular venta {annulTarget?.receiptNo}</DialogTitle>
            <DialogDescription>
              La anulación conserva el recibo original y registra una compensación de inventario y
              saldo cuando corresponde.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Alert variant="destructive">
              <AlertTitle>Documento original</AlertTitle>
              <AlertDescription>
                ID {annulTarget?.id} · Total confirmado{" "}
                {annulTarget ? fmtMoney(annulTarget.total, settings.currency) : ""}. Esta acción
                requiere autorización administrativa.
              </AlertDescription>
            </Alert>
            <Label htmlFor="sale-annul-reason">Motivo obligatorio</Label>
            <Textarea
              id="sale-annul-reason"
              value={annulReason}
              maxLength={500}
              aria-invalid={annulReason.trim().length === 0 || annulReason.trim().length > 500}
              aria-describedby="sale-annul-help"
              onChange={(event) => setAnnulReason(event.target.value)}
              placeholder="Explica por qué se anula este documento"
              className="resize-none"
            />
            <p id="sale-annul-help" className="text-xs text-muted-foreground">
              Escribe de 1 a 500 caracteres. La razón queda en el registro de auditoría.{" "}
              {annulReason.trim().length}/500
            </p>
            {annulUncertain && (
              <Alert variant="destructive">
                <AlertTitle>Resultado pendiente</AlertTitle>
                <AlertDescription>
                  No se confirmó la respuesta. Consulta la misma operación antes de cualquier nuevo
                  intento.
                </AlertDescription>
              </Alert>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setAnnulTarget(null);
                setAnnulReason("");
              }}
              disabled={annulPending || annulUncertain}
            >
              Cancelar
            </Button>
            {annulUncertain && (
              <Button
                variant="outline"
                onClick={reconcileAnnulment}
                disabled={annulPending}
                aria-busy={annulPending}
              >
                Consultar resultado
              </Button>
            )}
            {!annulUncertain && (
              <Button
                variant="destructive"
                onClick={confirmAnnulment}
                disabled={
                  annulPending ||
                  !annulReason.trim() ||
                  annulReason.trim().length > 500 ||
                  Boolean(pendingOperationType)
                }
                aria-busy={annulPending}
              >
                {annulPending ? "Anulando…" : "Confirmar anulación"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div
      className={`flex justify-between ${bold ? "font-semibold text-base" : "text-muted-foreground"}`}
    >
      <span>{label}</span>
      <span className="font-mono text-foreground">{value}</span>
    </div>
  );
}

function ReceiptDialog({
  sale,
  loading,
  error,
  onRetry,
  onClose,
}: {
  sale: Sale | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onClose: () => void;
}) {
  const [settings] = useSettings();
  const { data: clients } = useSupabaseView("sales_client_lookup");
  const receiptRef = useRef<HTMLDivElement>(null);
  const [paper, setPaper] = useState<ReceiptPaper>("a4");
  const [printError, setPrintError] = useState(false);
  const [printing, setPrinting] = useState(false);

  const printReceipt = async () => {
    if (loading || error || printing || !receiptRef.current) return;
    setPrintError(false);
    setPrinting(true);
    try {
      await printSaleReceipt(receiptRef.current, paper);
    } catch {
      setPrintError(true);
    } finally {
      setPrinting(false);
    }
  };
  if (!sale) return null;
  const policyEffectiveAt = import.meta.env.VITE_RECEIPT_POLICY_EFFECTIVE_AT ?? "";
  const showReceiptPolicy = isReceiptPolicyApplicable(sale.createdAt, policyEffectiveAt);
  const client = clients.find((c) => c.id === sale.clientId);
  const historyClientName =
    "clientName" in sale && typeof sale.clientName === "string" ? sale.clientName : null;
  const displayedClientName =
    sale.clientNameSnapshot || historyClientName || client?.name || "Cliente";
  return (
    <Dialog open={!!sale} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg receipt-dialog">
        <DialogHeader className="no-print">
          <DialogTitle>Recibo {sale.receiptNo}</DialogTitle>
        </DialogHeader>
        {loading ? (
          <p role="status" className="py-8 text-center text-sm text-muted-foreground">
            Cargando detalles del recibo…
          </p>
        ) : error ? (
          <Alert variant="destructive" className="no-print">
            <AlertTitle>No se pudieron cargar los detalles</AlertTitle>
            <AlertDescription>
              {error}
              <Button type="button" variant="outline" size="sm" className="ml-2" onClick={onRetry}>
                Reintentar
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <div
            ref={receiptRef}
            id="receipt-print"
            className="bg-white text-black p-6 rounded-md font-sans"
          >
            <div className="receipt-heading text-center border-b border-gray-300 pb-2">
              <div
                className="receipt-business font-display text-2xl"
                style={{ fontFamily: "'Cormorant Garamond', serif" }}
              >
                {settings.businessName}
              </div>
              <div className="text-xs text-gray-600 mt-1">{settings.businessAddress}</div>
              <div className="text-xs text-gray-600">{settings.businessPhone}</div>
            </div>
            {sale.voidedAt && (
              <div className="receipt-void mt-3 rounded border border-rose-300 bg-rose-50 p-2 text-xs text-rose-800">
                <strong>VENTA ANULADA</strong> · {fmtDate(sale.voidedAt)}
                {sale.voidReason ? ` · Motivo: ${sale.voidReason}` : ""}
              </div>
            )}
            <div className="receipt-parties flex justify-between text-xs mt-3">
              <div>
                <div className="text-gray-500 uppercase tracking-wider">Cliente</div>
                <div className="font-medium text-sm">{displayedClientName}</div>
              </div>
              <div className="text-right">
                <div className="text-gray-500 uppercase tracking-wider">Recibo</div>
                <div className="font-mono text-sm">{sale.receiptNo}</div>
                <div>{new Date(sale.createdAt).toLocaleString()}</div>
                <div className="mt-1">{sale.paymentType === "credito" ? "Crédito" : "Contado"}</div>
                {sale.paymentAllocations && sale.paymentAllocations.length > 0 && (
                  <div className="mt-1 space-y-0.5">
                    {sale.paymentAllocations.map((allocation) => (
                      <div key={allocation.method}>
                        {salePaymentMethodLabel(allocation.method)}:{" "}
                        {fmtMoney(Number(allocation.amount), settings.currency)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <table className="w-full text-xs mt-4">
              <thead>
                <tr className="border-b border-gray-300">
                  <th className="text-left py-2">Pieza</th>
                  <th className="text-right py-2">Cant.</th>
                  <th className="text-right py-2">Precio</th>
                  <th className="text-right py-2">Total</th>
                </tr>
              </thead>
              <tbody>
                {sale.lines.map((l) => (
                  <tr key={l.itemId} className="border-b border-gray-200">
                    <td className="py-2">
                      <div className="font-medium">{l.name}</div>
                      <div className="text-gray-500 font-mono">{l.sku}</div>
                    </td>
                    <td className="py-2 text-right">{l.quantity}</td>
                    <td className="py-2 text-right font-mono">
                      {fmtMoney(l.unitPrice, settings.currency)}
                    </td>
                    <td className="py-2 text-right font-mono">
                      {fmtMoney(l.unitPrice * l.quantity, settings.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="receipt-totals ml-auto w-full max-w-56 mt-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-mono">{fmtMoney(sale.subtotal, settings.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span>
                  {sale.taxCalculationEnabled === false
                    ? "ITBIS desactivado"
                    : `ITBIS (${sale.taxRate}%)`}
                </span>
                <span className="font-mono">{fmtMoney(sale.tax, settings.currency)}</span>
              </div>
              <div className="receipt-total flex justify-between border-t border-gray-300 pt-1 font-semibold text-sm">
                <span>Total</span>
                <span className="font-mono">{fmtMoney(sale.total, settings.currency)}</span>
              </div>
            </div>
            {showReceiptPolicy ? (
              <section
                data-testid="receipt-policy"
                className="receipt-policy mt-3 border-t border-gray-300 pt-3 text-xs leading-5"
              >
                <p data-testid="receipt-policy-thanks" className="text-center font-semibold">
                  {receiptPolicyCopy.thanks}
                </p>
                <p
                  data-testid="receipt-policy-title"
                  className="mt-1 text-center text-[11px] font-semibold tracking-wide"
                >
                  {receiptPolicyCopy.title}
                </p>
                <div className="mt-2 space-y-1.5 text-gray-700">
                  {receiptPolicyCopy.paragraphs.map((paragraph) => (
                    <p data-testid="receipt-policy-paragraph" key={paragraph}>
                      {paragraph}
                    </p>
                  ))}
                </div>
              </section>
            ) : (
              <div className="receipt-thanks text-center text-xs text-gray-500 mt-6 border-t border-gray-300 pt-3">
                Gracias por su compra en {settings.businessName}.
              </div>
            )}
          </div>
        )}
        {printError && (
          <p role="alert" className="text-sm text-destructive">
            No se pudo preparar el recibo. Intenta imprimir de nuevo.
          </p>
        )}
        <DialogFooter className="no-print">
          <label className="flex items-center gap-2 text-sm">
            Papel
            <select
              className="rounded-md border border-input bg-background px-2 py-1.5"
              value={paper}
              disabled={printing}
              onChange={(event) => setPaper(event.target.value === "thermal" ? "thermal" : "a4")}
            >
              <option value="a4">A4</option>
              <option value="thermal">Térmico · 80 mm</option>
            </select>
          </label>
          <Button variant="outline" onClick={onClose}>
            Cerrar
          </Button>
          <Button
            onClick={() => void printReceipt()}
            disabled={loading || Boolean(error) || printing}
          >
            <Printer /> Imprimir recibo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
