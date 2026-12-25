import { createFileRoute } from "@tanstack/react-router";
import { Children, cloneElement, isValidElement, useEffect, useId, useRef, useState } from "react";
import { useSupabaseTable, uid, fmtMoney } from "@/lib/storage";
import { useSettings } from "@/lib/settings";
import type { InventoryItem } from "@/lib/types";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Plus,
  Pencil,
  Barcode as BarcodeIcon,
  Printer,
  Search,
  Package,
  RefreshCw,
  Power,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

import { BarcodeLabel, LabelSizeControls } from "@/components/BarcodeLabel";
import { printBarcodeLabel } from "@/lib/barcodePrint";
import { toast } from "sonner";
import { userPersistenceMessage } from "@/lib/persistence.js";
import { useAuth } from "@/lib/auth";
import {
  getBarcodeProductDetails,
  getCatalogCategories,
  getCatalogSearchText,
  normalizeCatalogValue,
  parseCatalogAttributes,
  parseCatalogMoney,
  resolveCatalogCategory,
} from "@/lib/catalog.js";
import { persistenceFailure } from "@/lib/persistence.js";
import { validateInventoryAdjustment } from "@/lib/inventoryAdjustment.js";
import { createInitialInventoryRequest, validateInitialInventory } from "@/lib/initialInventory.js";
import { postBusinessOperation } from "@/lib/businessOperations";
import { setProductTaxClassification } from "@/lib/taxClassification.js";
import {
  clearPendingBusinessOperation,
  persistPendingBusinessOperation,
  readPendingBusinessOperation,
} from "@/lib/pendingBusinessOperation.js";

export const Route = createFileRoute("/_app/inventory")({
  component: InventoryPage,
});

type InventoryForm = Omit<
  Pick<
    InventoryItem,
    | "sku"
    | "name"
    | "description"
    | "category"
    | "brand"
    | "presentation"
    | "unit"
    | "attributes"
    | "isActive"
    | "costPrice"
    | "price"
    | "quantity"
    | "taxClassification"
  >,
  "brand" | "presentation" | "unit"
> & { brand: string; presentation: string; unit: string };

const emptyForm: InventoryForm = {
  sku: "",
  name: "",
  description: "",
  category: "",
  brand: "",
  presentation: "",
  unit: "",
  attributes: {},
  isActive: true,
  costPrice: 0,
  price: 0,
  quantity: 0,
  taxClassification: "pendiente",
};

const DEFAULT_INVENTORY_PAGE_SIZE = 6;

function genSku() {
  return "GS-" + Math.random().toString(36).slice(2, 8).toUpperCase();
}

function InventoryPage() {
  const { isAdmin, can, scopeKey } = useAuth();
  const {
    data: items,
    loading,
    loadError,
    refresh,
    insert: insertItem,
    update: updateItem,
  } = useSupabaseTable<InventoryItem>("inventory");
  const [settings, setSettings, settingsReadStatus] = useSettings();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [attributesText, setAttributesText] = useState("{}");
  const [costPriceText, setCostPriceText] = useState("0");
  const [priceText, setPriceText] = useState("0");
  const [initialQuantityText, setInitialQuantityText] = useState("0");
  const [fieldErrors, setFieldErrors] = useState<
    Partial<
      Record<
        "sku" | "name" | "category" | "costPrice" | "price" | "attributes" | "initialQuantity",
        string
      >
    >
  >({});
  const [q, setQ] = useState("");
  const [pageSize, setPageSize] = useState(DEFAULT_INVENTORY_PAGE_SIZE);
  const [catalogOffset, setCatalogOffset] = useState(0);
  const tableWrapRef = useRef<HTMLDivElement>(null);
  const paginationRef = useRef<HTMLElement>(null);
  const [barcodeItem, setBarcodeItem] = useState<InventoryItem | null>(null);
  const [savingLabelSettings, setSavingLabelSettings] = useState(false);
  const [pending, setPending] = useState(false);
  const [pendingRows, setPendingRows] = useState<Set<string>>(() => new Set());
  const [adjusting, setAdjusting] = useState<InventoryItem | null>(null);
  const [adjustmentTarget, setAdjustmentTarget] = useState("");
  const [adjustmentReason, setAdjustmentReason] = useState("");
  const [adjustmentError, setAdjustmentError] = useState<string | null>(null);
  const [adjustmentPending, setAdjustmentPending] = useState(false);
  const [adjustmentUncertain, setAdjustmentUncertain] = useState(false);
  const [initialProductId, setInitialProductId] = useState<string | null>(null);
  const [initialOperationKey, setInitialOperationKey] = useState<string | null>(null);
  const categories = getCatalogCategories(items);

  const startNew = () => {
    setEditing(null);
    setForm({ ...emptyForm, sku: genSku() });
    setAttributesText("{}");
    setCostPriceText("0");
    setPriceText("0");
    setInitialQuantityText("0");
    setInitialProductId(null);
    setInitialOperationKey(null);
    setFieldErrors({});
    setOpen(true);
  };

  const startEdit = (i: InventoryItem) => {
    setEditing(i);
    setForm({
      ...emptyForm,
      ...i,
      brand: i.brand ?? "",
      presentation: i.presentation ?? "",
      unit: i.unit ?? "",
      taxClassification: i.taxClassification ?? "pendiente",
      attributes: i.attributes ?? {},
    });
    setAttributesText(JSON.stringify(i.attributes ?? {}, null, 2));
    setCostPriceText(String(i.costPrice));
    setPriceText(String(i.price));
    setInitialQuantityText("0");
    setInitialProductId(null);
    setInitialOperationKey(null);
    setFieldErrors({});
    setOpen(true);
  };

  const setMoneyText = (field: "costPrice" | "price", value: string) => {
    if (field === "costPrice") setCostPriceText(value);
    else setPriceText(value);
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };

  const save = async () => {
    if (pending) return;
    const nextErrors: typeof fieldErrors = {};
    if (!form.sku.trim()) nextErrors.sku = "Escribe un SKU para identificar el producto.";
    if (!form.name.trim()) nextErrors.name = "Escribe el nombre del producto.";
    if (!form.category.trim()) nextErrors.category = "Elige o escribe una categoría.";
    const parsedAttributes = parseCatalogAttributes(attributesText);
    if (parsedAttributes.error) nextErrors.attributes = parsedAttributes.error;
    const costPrice = isAdmin ? parseCatalogMoney(costPriceText) : form.costPrice;
    const price = isAdmin ? parseCatalogMoney(priceText) : form.price;
    if (isAdmin && costPrice === null)
      nextErrors.costPrice = "Usa un importe igual o mayor que cero, con hasta 2 decimales.";
    if (isAdmin && price === null)
      nextErrors.price = "Usa un importe igual o mayor que cero, con hasta 2 decimales.";
    const initialValidation = editing ? null : validateInitialInventory(initialQuantityText);
    if (!editing && initialValidation && !initialValidation.ok)
      nextErrors.initialQuantity = initialValidation.error;
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      toast.error("Revisa los campos marcados antes de guardar.");
      return;
    }
    setForm((current) => ({ ...current, costPrice: costPrice as number, price: price as number }));
    if (!form.name.trim() || !form.sku.trim()) {
      toast.error("Nombre y SKU son obligatorios");
      return;
    }
    let attributes: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(attributesText || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw new Error("object_required");
      attributes = parsed as Record<string, unknown>;
    } catch {
      toast.error("Los atributos adicionales deben ser un objeto JSON válido");
      return;
    }
    if (!form.category.trim()) {
      toast.error("La categoría es obligatoria");
      return;
    }
    setPending(true);
    try {
      const productId = initialProductId ?? uid();
      const operationKey = initialOperationKey ?? globalThis.crypto.randomUUID();
      if (!editing) {
        setInitialProductId(productId);
        setInitialOperationKey(operationKey);
      }
      const catalogItem = {
        ...form,
        id: productId,
        quantity: 0,
        sku: form.sku.trim(),
        name: form.name.trim(),
        category: resolveCatalogCategory(form.category, categories),
        description: form.description.trim(),
        brand: form.brand.trim() || null,
        presentation: form.presentation.trim() || null,
        unit: form.unit.trim() || null,
        attributes: parsedAttributes.value as Record<string, unknown>,
        costPrice: costPrice as number,
        price: price as number,
      };
      if (editing) {
        const {
          quantity: _stock,
          taxClassification: _taxClassification,
          ...metadataAndPrice
        } = catalogItem;
        await updateItem(editing.id, metadataAndPrice);
        if (form.taxClassification !== (editing.taxClassification ?? "pendiente")) {
          await setProductTaxClassification(editing.id, form.taxClassification ?? "pendiente");
        }
        toast.success("Producto actualizado");
      } else {
        if (!initialProductId) {
          const { taxClassification: _taxClassification, ...insertableCatalogItem } = catalogItem;
          await insertItem({ createdAt: new Date().toISOString(), ...insertableCatalogItem });
        }
        if (form.taxClassification !== "pendiente") {
          await setProductTaxClassification(productId, form.taxClassification ?? "pendiente");
        }
        const initialQuantity = initialValidation?.ok ? initialValidation.quantity : 0;
        if (initialQuantity > 0) {
          const storage = typeof window === "undefined" ? null : window.sessionStorage;
          const pendingOperation =
            storage && scopeKey ? readPendingBusinessOperation(storage, scopeKey) : null;
          const request =
            pendingOperation?.type === "inventory_adjustment" &&
            pendingOperation.request.item_id === productId
              ? (pendingOperation.request as ReturnType<typeof createInitialInventoryRequest>)
              : createInitialInventoryRequest(productId, initialQuantity, scopeKey, operationKey);
          if (storage && scopeKey) {
            persistPendingBusinessOperation(storage, scopeKey, {
              type: "inventory_adjustment",
              idempotencyKey: String(request.idempotency_key),
              request,
            });
          }
          const confirmed = await postBusinessOperation("inventory_adjustment", request);
          if (Number(confirmed.quantity) !== initialQuantity) {
            throw new Error("La existencia inicial no pudo confirmarse con PostgreSQL.");
          }
          if (storage && scopeKey)
            clearPendingBusinessOperation(storage, scopeKey, String(request.idempotency_key));
        }
        setInitialProductId(null);
        setInitialOperationKey(null);
        toast.success("Producto agregado");
      }
      setOpen(false);
      setFieldErrors({});
    } catch (e) {
      if (persistenceFailure(e).kind === "conflict") {
        setFieldErrors((current) => ({ ...current, sku: "Este SKU ya existe. Usa otro código." }));
        toast.error("El SKU ya está registrado. Usa otro código.");
      } else {
        toast.error(userPersistenceMessage(e));
      }
    } finally {
      setPending(false);
    }
  };

  const toggleActive = async (item: InventoryItem) => {
    if (pendingRows.has(item.id)) return;
    setPendingRows((current) => new Set(current).add(item.id));
    try {
      await updateItem(item.id, { isActive: !item.isActive } as Partial<InventoryItem>);
      toast.success(item.isActive ? "Producto desactivado" : "Producto activado");
    } catch (e) {
      toast.error(userPersistenceMessage(e));
    } finally {
      setPendingRows((current) => {
        const next = new Set(current);
        next.delete(item.id);
        return next;
      });
    }
  };

  const openAdjustment = (item: InventoryItem) => {
    setAdjusting(item);
    setAdjustmentTarget(String(item.quantity));
    setAdjustmentReason("");
    setAdjustmentError(null);
    setAdjustmentUncertain(false);
  };

  const submitAdjustment = async () => {
    if (!adjusting || adjustmentPending) return;
    const validation = validateInventoryAdjustment({
      currentQuantity: adjusting.quantity,
      targetQuantity: adjustmentTarget,
      reason: adjustmentReason,
    });
    if (!validation.ok) {
      setAdjustmentError(validation.error);
      return;
    }
    const { delta, reason } = validation;
    setAdjustmentPending(true);
    setAdjustmentError(null);
    const storage = typeof window === "undefined" ? null : window.sessionStorage;
    const pending = storage && scopeKey ? readPendingBusinessOperation(storage, scopeKey) : null;
    if (
      pending?.type === "inventory_adjustment" &&
      (pending.request.item_id !== adjusting.id ||
        pending.request.expected_quantity !== adjusting.quantity ||
        pending.request.delta !== delta ||
        pending.request.reason !== reason)
    ) {
      setAdjustmentError("Ya existe otro ajuste pendiente de conciliación para esta sesión.");
      setAdjustmentPending(false);
      return;
    }
    const request =
      pending?.type === "inventory_adjustment"
        ? pending.request
        : (() => {
            const operationKey = globalThis.crypto.randomUUID();
            return {
              operation_id: operationKey,
              idempotency_key: operationKey,
              item_id: adjusting.id,
              expected_quantity: adjusting.quantity,
              delta,
              reason,
            };
          })();
    try {
      if (storage && scopeKey) {
        persistPendingBusinessOperation(storage, scopeKey, {
          type: "inventory_adjustment",
          idempotencyKey: String(request.idempotency_key),
          request,
        });
      }
      const result = await postBusinessOperation(
        "inventory_adjustment",
        request as typeof request & { idempotency_key: string },
      );
      const confirmedQuantity = Number(result.quantity);
      setAdjusting((current) => (current ? { ...current, quantity: confirmedQuantity } : current));
      await refresh();
      if (storage && scopeKey)
        clearPendingBusinessOperation(storage, scopeKey, String(request.idempotency_key));
      setAdjustmentUncertain(false);
      setAdjusting(null);
      toast.success("Existencia ajustada y auditada");
    } catch (error) {
      const failure = persistenceFailure(error, true);
      setAdjustmentError(failure.message);
      setAdjustmentUncertain(failure.kind === "uncertain");
    } finally {
      setAdjustmentPending(false);
    }
  };

  const printBarcode = async () => {
    if (!barcodeItem || settingsReadStatus !== "ready" || savingLabelSettings) return;
    try {
      await printBarcodeLabel({
        widthMm: settings.labelWidthMm,
        heightMm: settings.labelHeightMm,
        barWidth: settings.labelBarWidth,
        barHeight: settings.labelBarHeight,
        sku: barcodeItem.sku,
        business: settings.businessName,
        product: barcodeItem.name,
        details: getBarcodeProductDetails(barcodeItem),
        price: settings.labelShowPrice ? fmtMoney(barcodeItem.price, settings.currency) : undefined,
      });
    } catch {
      toast.error("No se pudo preparar la etiqueta para imprimir.");
    }
  };

  const saveLabelSettings = async (patch: Partial<import("@/lib/types").Settings>) => {
    setSavingLabelSettings(true);
    try {
      const confirmed = await setSettings(patch);
      toast.success("Ajuste de etiqueta guardado");
      return confirmed;
    } catch (error) {
      toast.error(userPersistenceMessage(error));
      throw error;
    } finally {
      setSavingLabelSettings(false);
    }
  };

  const normalizedQuery = normalizeCatalogValue(q);
  const filtered = items.filter((i) => getCatalogSearchText(i).includes(normalizedQuery));
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(Math.floor(catalogOffset / pageSize) + 1, pageCount);
  const firstIndex = (currentPage - 1) * pageSize;
  const visibleItems = filtered.slice(firstIndex, firstIndex + pageSize);
  const firstItemId = visibleItems[0]?.id;
  const hasPagination = !loading && !loadError && filtered.length > 0;

  useEffect(() => {
    const wrap = tableWrapRef.current;
    const root = wrap?.parentElement;
    const footer = paginationRef.current;
    const header = wrap?.querySelector("thead");
    const row = wrap?.querySelector(".inventory-product-row");
    if (!wrap || !root || !footer || !header || !row) return;

    const desktop = window.matchMedia("(min-width: 1024px)");
    const measure = () => {
      if (!desktop.matches) {
        setPageSize(DEFAULT_INVENTORY_PAGE_SIZE);
        return;
      }
      const rowHeight = row.getBoundingClientRect().height;
      if (rowHeight <= 0) return;
      const wrapBounds = wrap.getBoundingClientRect();
      const footerBounds = footer.getBoundingClientRect();
      const gutter = footerBounds.top - wrapBounds.bottom;
      const bottomInset =
        (wrap.offsetHeight - wrap.clientHeight - wrap.clientTop) *
        (wrapBounds.height / Math.max(1, wrap.offsetHeight));
      // The module supplies the budget even when the table shrinks on a short page.
      const available =
        root.getBoundingClientRect().bottom -
        footerBounds.height -
        gutter -
        bottomInset -
        header.getBoundingClientRect().bottom;
      setPageSize(Math.max(1, Math.floor((available + 0.25) / rowHeight)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    observer.observe(wrap);
    observer.observe(footer);
    observer.observe(header);
    observer.observe(row);
    desktop.addEventListener("change", measure);
    measure();
    return () => {
      observer.disconnect();
      desktop.removeEventListener("change", measure);
    };
  }, [firstItemId, hasPagination]);

  return (
    <div className="module-no-scroll-root inventory-page-root" data-testid="inventory-page">
      <PageHeader
        title="Inventario de Productos"
        description="Administra productos, categorías, precios y disponibilidad del catálogo."
        actions={
          <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
              if (!pending) setOpen(nextOpen);
            }}
          >
            <DialogTrigger asChild>
              <Button
                onClick={startNew}
                className="bg-[#D4AF37] text-black hover:bg-[#E5C158] font-semibold border-0"
              >
                <Plus className="h-4 w-4 mr-1.5" /> Nuevo producto
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>
                  {editing ? "Editar producto" : "Nuevo producto de inventario"}
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Field label="SKU / Código de barras">
                    <Input
                      data-testid="catalog-sku"
                      value={form.sku}
                      aria-invalid={Boolean(fieldErrors.sku)}
                      aria-describedby={
                        fieldErrors.sku ? "catalog-sku-error catalog-sku-help" : "catalog-sku-help"
                      }
                      onChange={(e) => {
                        setForm({ ...form, sku: e.target.value });
                        setFieldErrors((current) => ({ ...current, sku: undefined }));
                      }}
                    />
                    <p id="catalog-sku-help" className="text-xs text-muted-foreground">
                      El código sugerido se confirma como único al guardar.
                    </p>
                    {fieldErrors.sku && (
                      <p id="catalog-sku-error" className="text-sm text-destructive" role="alert">
                        {fieldErrors.sku}
                      </p>
                    )}
                  </Field>
                  <Field label="Nombre del producto" className="lg:col-span-2">
                    <Input
                      value={form.name}
                      aria-invalid={Boolean(fieldErrors.name)}
                      aria-describedby={fieldErrors.name ? "catalog-name-error" : undefined}
                      onChange={(e) => {
                        setForm({ ...form, name: e.target.value });
                        setFieldErrors((current) => ({ ...current, name: undefined }));
                      }}
                      placeholder="Nombre del producto"
                    />
                    {fieldErrors.name && (
                      <p id="catalog-name-error" className="text-sm text-destructive" role="alert">
                        {fieldErrors.name}
                      </p>
                    )}
                  </Field>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Field label="Categoría">
                    <Input
                      data-testid="catalog-category"
                      value={form.category}
                      list="inventory-categories"
                      aria-invalid={Boolean(fieldErrors.category)}
                      aria-describedby={fieldErrors.category ? "catalog-category-error" : undefined}
                      onChange={(e) => {
                        setForm({ ...form, category: e.target.value });
                        setFieldErrors((current) => ({ ...current, category: undefined }));
                      }}
                      placeholder="Define una categoría"
                    />
                    <datalist id="inventory-categories">
                      {categories.map((category) => (
                        <option key={category} value={category} />
                      ))}
                    </datalist>
                    {fieldErrors.category && (
                      <p
                        id="catalog-category-error"
                        className="text-sm text-destructive"
                        role="alert"
                      >
                        {fieldErrors.category}
                      </p>
                    )}
                  </Field>
                  <Field label="Marca / Fabricante">
                    <Input
                      value={form.brand || ""}
                      data-testid="catalog-brand"
                      onChange={(e) => setForm({ ...form, brand: e.target.value })}
                      placeholder="Grace Supply, Wahl, BaByliss"
                    />
                  </Field>
                  <Field label="Clasificación tributaria">
                    <select
                      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={form.taxClassification}
                      disabled={!can("inventory") || pending}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          taxClassification: event.target
                            .value as InventoryForm["taxClassification"],
                        })
                      }
                    >
                      <option value="pendiente">Pendiente de clasificación</option>
                      <option value="gravado">Gravado</option>
                      <option value="exento">Exento</option>
                    </select>
                  </Field>
                  <Field label="Presentación / Tamaño">
                    <Input
                      value={form.presentation || ""}
                      data-testid="catalog-presentation"
                      onChange={(e) => setForm({ ...form, presentation: e.target.value })}
                      placeholder="250ml, 8.5 oz, N/A"
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Unidad de medida">
                    <Input
                      data-testid="catalog-unit"
                      value={form.unit || ""}
                      onChange={(e) => setForm({ ...form, unit: e.target.value })}
                      placeholder="unidad, ml, g, caja…"
                    />
                  </Field>
                  <Field label="Estado del producto">
                    <div className="flex h-10 items-center gap-2">
                      <Switch
                        id="inventory-active"
                        checked={form.isActive}
                        onCheckedChange={(isActive) => setForm({ ...form, isActive })}
                      />
                      <Label htmlFor="inventory-active">
                        {form.isActive ? "Activo" : "Inactivo"}
                      </Label>
                    </div>
                  </Field>
                  <Field label="Descripción" className="sm:col-span-2">
                    <Textarea
                      className="resize-none"
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                      rows={2}
                    />
                  </Field>
                  <details className="col-span-full rounded-md border border-border px-3 py-2">
                    <summary className="cursor-pointer text-sm font-medium">
                      Atributos adicionales (opcional)
                    </summary>
                    <div className="mt-3 space-y-2">
                      <p id="catalog-attributes-help" className="text-xs text-muted-foreground">
                        Agrega especificaciones opcionales en formato JSON. Déjalo vacío si no
                        necesitas atributos adicionales.
                      </p>
                      <Textarea
                        data-testid="catalog-attributes"
                        className="resize-y font-mono text-xs"
                        value={attributesText}
                        onChange={(e) => {
                          setAttributesText(e.target.value);
                          setFieldErrors((current) => ({ ...current, attributes: undefined }));
                        }}
                        rows={4}
                        aria-invalid={Boolean(fieldErrors.attributes)}
                        aria-describedby={
                          fieldErrors.attributes
                            ? "catalog-attributes-help catalog-attributes-error"
                            : "catalog-attributes-help"
                        }
                      />
                      {fieldErrors.attributes && (
                        <p
                          id="catalog-attributes-error"
                          className="text-sm text-destructive"
                          role="alert"
                        >
                          {fieldErrors.attributes}
                        </p>
                      )}
                    </div>
                  </details>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field label="Costo de compra">
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={costPriceText}
                      disabled={!isAdmin || pending}
                      aria-invalid={Boolean(fieldErrors.costPrice)}
                      aria-describedby={fieldErrors.costPrice ? "catalog-cost-error" : undefined}
                      onChange={(e) => setMoneyText("costPrice", e.target.value)}
                    />
                    {fieldErrors.costPrice && (
                      <p id="catalog-cost-error" className="text-sm text-destructive" role="alert">
                        {fieldErrors.costPrice}
                      </p>
                    )}
                  </Field>
                  <Field label="Precio de venta">
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={priceText}
                      disabled={!isAdmin || pending}
                      aria-invalid={Boolean(fieldErrors.price)}
                      aria-describedby={fieldErrors.price ? "catalog-price-error" : undefined}
                      onChange={(e) => setMoneyText("price", e.target.value)}
                    />
                    {fieldErrors.price && (
                      <p id="catalog-price-error" className="text-sm text-destructive" role="alert">
                        {fieldErrors.price}
                      </p>
                    )}
                  </Field>
                  {editing ? (
                    <Field label="Existencia (Stock)">
                      <Input
                        type="number"
                        value={form.quantity}
                        disabled
                        aria-describedby="stock-operation-note"
                      />
                    </Field>
                  ) : (
                    <Field label="Existencia inicial (opcional)">
                      <Input
                        data-testid="catalog-initial-quantity"
                        type="text"
                        inputMode="numeric"
                        value={initialQuantityText}
                        disabled={pending}
                        aria-invalid={Boolean(fieldErrors.initialQuantity)}
                        aria-describedby={
                          fieldErrors.initialQuantity
                            ? "catalog-initial-quantity-error catalog-initial-quantity-help"
                            : "catalog-initial-quantity-help"
                        }
                        onChange={(event) => {
                          setInitialQuantityText(event.target.value);
                          setFieldErrors((current) => ({ ...current, initialQuantity: undefined }));
                        }}
                      />
                      <p
                        id="catalog-initial-quantity-help"
                        className="text-xs text-muted-foreground"
                      >
                        Se crea primero en cero y luego se confirma mediante un ajuste auditado.
                      </p>
                      {fieldErrors.initialQuantity && (
                        <p
                          id="catalog-initial-quantity-error"
                          className="text-sm text-destructive"
                          role="alert"
                        >
                          {fieldErrors.initialQuantity}
                        </p>
                      )}
                    </Field>
                  )}
                </div>
                <p id="stock-operation-note" className="text-xs text-muted-foreground">
                  El stock se actualiza al registrar una compra o venta autorizada.
                </p>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
                  Cancelar
                </Button>
                <Button
                  onClick={save}
                  disabled={pending}
                  className="bg-[#D4AF37] text-black hover:bg-[#E5C158] font-semibold border-0"
                >
                  {pending ? "Guardando…" : editing ? "Guardar cambios" : "Agregar producto"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        }
      />

      <div className="relative mb-4 max-w-sm">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Buscar por SKU, nombre, categoría, marca o presentación…"
          aria-label="Buscar en el catálogo"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setCatalogOffset(0);
          }}
          className="pl-9"
        />
      </div>

      {loadError && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm"
        >
          <span>No se pudo cargar el catálogo: {loadError}</span>
          <Button variant="outline" size="sm" onClick={() => void refresh()}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Reintentar
          </Button>
        </div>
      )}

      {!loading && !loadError && items.length > 0 && (
        <p className="mb-2 text-xs text-muted-foreground" role="status" aria-live="polite">
          {filtered.length} {filtered.length === 1 ? "producto" : "productos"}
          {q.trim() ? " encontrados" : " en el catálogo"}
        </p>
      )}
      <div
        ref={tableWrapRef}
        className="inventory-table-wrap overflow-x-auto rounded-xl border border-border bg-card shadow-sm"
      >
        <table className="w-full min-w-[760px] text-sm" aria-label="Productos del inventario">
          <thead className="bg-muted/60 text-xs uppercase tracking-wider text-muted-foreground font-semibold">
            <tr>
              <th className="text-left px-4 py-3.5">SKU</th>
              <th className="text-left px-4 py-3.5">Producto</th>
              <th className="text-left px-4 py-3.5">Detalles / Marca</th>
              <th className="text-right px-4 py-3.5">Precio</th>
              <th className="text-right px-4 py-3.5">Stock</th>
              <th className="px-4 py-3.5 w-32"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {loading ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-muted-foreground" role="status">
                  Cargando catálogo…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center py-12 text-muted-foreground">
                  {q ? (
                    "No hay productos que coincidan con la búsqueda."
                  ) : loadError ? (
                    "El catálogo no está disponible."
                  ) : (
                    <div className="flex flex-col items-center gap-3">
                      <Package className="h-8 w-8 opacity-50" />
                      <span>Aún no hay productos. Registra el primero para comenzar.</span>
                      <Button onClick={startNew}>
                        <Plus className="mr-2 h-4 w-4" />
                        Crear primer producto
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ) : (
              visibleItems.map((i) => {
                const details =
                  [i.brand, i.presentation, i.unit].filter(Boolean).join(" · ") ||
                  "Sin detalles adicionales";
                return (
                  <tr
                    key={i.id}
                    className="inventory-product-row hover:bg-muted/30 transition-colors"
                  >
                    <td
                      className="inventory-sku max-w-40 break-all px-4 py-3.5 font-mono text-xs font-semibold text-muted-foreground"
                      title={i.sku}
                    >
                      {i.sku}
                    </td>
                    <td className="inventory-name px-4 py-3.5">
                      <div
                        className={`flex items-center gap-2 break-words font-medium ${i.isActive ? "text-foreground" : "text-muted-foreground"}`}
                      >
                        <Package className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span className="inventory-product-text" title={i.name}>
                          {i.name}
                        </span>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${i.isActive ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}
                        >
                          {i.isActive ? "Activo" : "Inactivo"}
                        </span>
                      </div>
                      <div
                        className="inventory-product-text text-xs text-[#D4AF37] font-medium mt-0.5"
                        title={i.category}
                      >
                        {i.category}
                      </div>
                    </td>
                    <td className="max-w-xs break-words px-4 py-3.5 text-xs text-muted-foreground">
                      <span className="inventory-product-text" title={details}>
                        {details}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-semibold text-foreground whitespace-nowrap">
                      {fmtMoney(i.price, settings.currency)}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-mono font-medium ${i.quantity <= 1 ? "bg-destructive/10 text-destructive border border-destructive/20" : "bg-muted text-foreground"}`}
                      >
                        {i.quantity}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex justify-end gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => setBarcodeItem(i)}
                          title="Código de barras"
                          aria-label={`Código de barras para ${i.name}`}
                          disabled={pendingRows.has(i.id)}
                          className="hover:text-[#D4AF37]"
                        >
                          <BarcodeIcon className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => startEdit(i)}
                          disabled={pendingRows.has(i.id)}
                          className="hover:text-[#D4AF37]"
                          aria-label={`Editar ${i.name}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => void toggleActive(i)}
                          disabled={pendingRows.has(i.id)}
                          aria-busy={pendingRows.has(i.id)}
                          className="hover:text-destructive"
                          aria-label={i.isActive ? `Desactivar ${i.name}` : `Activar ${i.name}`}
                        >
                          <Power className="h-4 w-4" />
                        </Button>
                        {can("inventory") && (
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => openAdjustment(i)}
                            disabled={pendingRows.has(i.id)}
                            aria-label={`Ajustar existencia de ${i.name}`}
                            title="Ajustar existencia"
                            className="hover:text-[#D4AF37]"
                          >
                            <RefreshCw className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {hasPagination && (
        <nav
          ref={paginationRef}
          className="inventory-pagination"
          aria-label="Paginación del inventario"
        >
          <span className="text-xs text-muted-foreground" aria-live="polite">
            Mostrando {firstIndex + 1}–{firstIndex + visibleItems.length} de {filtered.length}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Página anterior"
              onClick={() => setCatalogOffset(Math.max(0, firstIndex - pageSize))}
              disabled={currentPage <= 1}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="min-w-16 text-center text-xs tabular-nums" aria-current="page">
              {currentPage} / {pageCount}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Página siguiente"
              onClick={() => setCatalogOffset(firstIndex + pageSize)}
              disabled={currentPage >= pageCount}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </nav>
      )}

      <Dialog open={!!barcodeItem} onOpenChange={(o) => !o && setBarcodeItem(null)}>
        <DialogContent
          style={{
            width: `clamp(320px, calc(${settings.labelWidthMm}mm + 80px), 90vw)`,
            maxWidth: "90vw",
            maxHeight: "90vh",
          }}
          className="overflow-y-auto"
        >
          <DialogHeader>
            <DialogTitle className="no-print">Código de barras imprimible</DialogTitle>
          </DialogHeader>
          {barcodeItem && (
            <div className="space-y-4">
              <div className="overflow-auto">
                <BarcodeLabel item={barcodeItem} settings={settings} />
              </div>
              <p className="text-sm text-muted-foreground" role="status">
                {settingsReadStatus === "failed"
                  ? "No se pudieron leer los ajustes de etiqueta. La vista previa muestra valores predeterminados; no se puede imprimir hasta volver a cargar los ajustes."
                  : "La vista previa y la impresión usan los últimos ajustes confirmados. La impresión se pausa mientras se guarda un cambio."}
              </p>
              <LabelSizeControls
                settings={settings}
                disabled={settingsReadStatus !== "ready" || savingLabelSettings}
                onChange={saveLabelSettings}
              />
            </div>
          )}
          <DialogFooter className="no-print">
            <Button variant="outline" onClick={() => setBarcodeItem(null)}>
              Cerrar
            </Button>
            <Button
              onClick={printBarcode}
              disabled={settingsReadStatus !== "ready" || savingLabelSettings}
              className="bg-[#D4AF37] text-black hover:bg-[#E5C158] font-semibold border-0"
            >
              <Printer className="h-4 w-4 mr-1.5" /> Imprimir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!adjusting}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !adjustmentPending) setAdjusting(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Ajustar existencia</DialogTitle>
          </DialogHeader>
          {adjusting && (
            <div className="space-y-4">
              <div className="rounded-md border border-border bg-muted/30 p-3 text-sm">
                <p className="font-medium">{adjusting.name}</p>
                <p className="text-xs text-muted-foreground">SKU: {adjusting.sku}</p>
                <p className="mt-2">
                  Existencia confirmada: <strong>{adjusting.quantity}</strong>
                </p>
              </div>
              <Field label="Existencia objetivo">
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={adjustmentTarget}
                  disabled={adjustmentPending}
                  aria-invalid={Boolean(adjustmentError)}
                  onChange={(event) => setAdjustmentTarget(event.target.value)}
                />
              </Field>
              <p className="text-sm text-muted-foreground" role="status">
                Diferencia a aplicar:{" "}
                {Number.isInteger(Number(adjustmentTarget))
                  ? Number(adjustmentTarget) - adjusting.quantity
                  : "—"}
              </p>
              <Field label="Motivo obligatorio">
                <Textarea
                  value={adjustmentReason}
                  maxLength={500}
                  disabled={adjustmentPending}
                  placeholder="Explica el conteo o corrección realizada"
                  onChange={(event) => setAdjustmentReason(event.target.value)}
                />
              </Field>
              {adjustmentError && (
                <p className="text-sm text-destructive" role="alert">
                  {adjustmentError}
                  {adjustmentUncertain
                    ? " Conserva esta operación y reconcilia antes de repetirla."
                    : ""}
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setAdjusting(null)}
              disabled={adjustmentPending}
            >
              Cancelar
            </Button>
            <Button
              onClick={() => void submitAdjustment()}
              disabled={adjustmentPending}
              className="bg-[#D4AF37] text-black hover:bg-[#E5C158] font-semibold border-0"
            >
              {adjustmentPending ? "Confirmando…" : "Confirmar ajuste"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  const id = useId();
  const hasDirectControl = Children.toArray(children).some(
    (child) => isValidElement(child) && (child.type === Input || child.type === Textarea),
  );
  const control = Children.map(children, (child) =>
    isValidElement(child) && (child.type === Input || child.type === Textarea)
      ? cloneElement(child as React.ReactElement<{ id?: string }>, { id })
      : child,
  );
  return (
    <div className={`space-y-1.5 ${className || ""}`}>
      <Label
        htmlFor={hasDirectControl ? id : undefined}
        className="text-xs font-medium text-neutral-300"
      >
        {label}
      </Label>
      {control}
    </div>
  );
}
