export type Client = {
  id: string;
  name: string;
  email: string;
  phone: string;
  phoneSecondary?: string;
  rnc?: string | null;
  province?: string;
  city?: string;
  address: string;
  notes: string;
  status?: "activo" | "inactivo";
  createdAt: string;
};

export type Supplier = {
  id: string;
  rnc: string;
  name: string; // Razón Social / Nombre
  contactName: string;
  phone: string;
  phoneSecondary?: string;
  email: string;
  province: string;
  city: string;
  address: string;
  notes: string;
  status: "activo" | "inactivo";
  createdAt: string;
};

export type InventoryItem = {
  id: string;
  sku: string;
  /** Legacy discriminator retained only to read old rows during migration. */
  kind?: string;
  name: string;
  description: string;
  category: string;
  brand: string | null;
  presentation: string | null;
  unit: string | null;
  attributes: Record<string, unknown>;
  isActive: boolean;
  /** Legacy jewelry columns remain readable until a separately approved cleanup. */
  metal?: string | null;
  karat?: string | null;
  weightGrams?: number | null;
  stone?: string | null;
  stoneCarats?: number | null;
  stoneCut?: string | null;
  stoneClarity?: string | null;
  stoneColor?: string | null;
  sizeMm?: number | null;
  sizeLabel?: string | null;
  costPrice: number;
  price: number;
  quantity: number;
  taxClassification?: "gravado" | "exento" | "pendiente";
  createdAt: string;
};

export type SaleLine = {
  itemId: string;
  sku: string;
  name: string;
  unitPrice: number;
  quantity: number;
  taxClassification?: "gravado" | "exento" | "pendiente";
};

export type SalePaymentMethod = "efectivo" | "tarjeta" | "transferencia" | "credito";

/** Amounts remain decimal strings at the API boundary to preserve cents. */
export type SalePaymentAllocation = {
  method: SalePaymentMethod;
  amount: string;
};

export type SalePaymentAllocationInput = SalePaymentAllocation;

export type PostSaleRequest = Record<string, unknown> & {
  idempotency_key: string;
  client_id: string | null;
  walk_in_name?: string | null;
  payment_type?: "contado" | "credito";
  due_date?: string | null;
  lines: Array<{
    item_id: string;
    quantity: number;
    expected_unit_price: string;
  }>;
  payment_allocations?: SalePaymentAllocationInput[];
};

export type Sale = {
  id: string;
  receiptNo: string;
  clientId: string | null;
  clientNameSnapshot?: string | null;
  lines: SaleLine[];
  subtotal: number;
  taxRate: number;
  tax: number;
  total: number;
  taxPolicyVersion?: string | null;
  taxCalculationEnabled?: boolean;
  receiptMode?: "internal";
  paymentType?: "contado" | "credito";
  paymentAllocations?: SalePaymentAllocation[];
  dueDate?: string;
  createdAt: string;
  voidedAt?: string;
  voidReason?: string;
};

export type Purchase = {
  id: string;
  supplier: string;
  supplierId?: string;
  itemId?: string;
  description: string;
  quantity: number;
  unitCost: number;
  total: number;
  paymentType?: "contado" | "credito";
  invoiceNo?: string;
  dueDate?: string;
  createdAt: string;
  voidedAt?: string;
  voidReason?: string;
  lineCount?: number;
  lineSummary?: Array<{ name: string; quantity: number; itemId?: string | null }>;
};

export type PurchaseHistoryLine = {
  lineNumber: number;
  itemId: string | null;
  skuSnapshot: string | null;
  nameSnapshot: string;
  quantity: number;
  unitCost: number;
  subtotal: number;
  restocked: boolean;
};

export type CreditStatus = "pendiente" | "parcial" | "pagada" | "vencida" | "anulada";
export type PaymentMethod = "efectivo" | "transferencia" | "tarjeta" | "otro" | "cheque";

export type CashMethod = PaymentMethod;
export type CashSessionStatus = "open" | "closed";
export type CashMovementDirection = "entrada" | "salida";
export type CashSession = {
  id: string;
  businessDate: string;
  openingAmount: string;
  status: CashSessionStatus;
  openedBy: string;
  openedByName: string;
  openedAt: string;
  closedBy?: string;
  closedByName?: string;
  closedAt?: string;
};
export type CashMovement = {
  id: string;
  sessionId: string;
  direction: CashMovementDirection;
  method: CashMethod;
  amount: string;
  concept: string;
  actorId: string;
  actorName: string;
  createdAt: string;
};
export type CashMethodCount = {
  method: CashMethod;
  expectedAmount: string;
  verifiedAmount: string;
  difference: string;
};
export type CashSessionClose = {
  sessionId: string;
  counts: CashMethodCount[];
  creditSalesTotal: string;
  annulmentsByMethod: Record<string, string>;
  reason: string | null;
  closedBy: string;
  closedByName: string;
  closedAt: string;
};
export type CashControlStatus = {
  enabled: boolean;
  businessDate: string;
  session: CashSession | null;
};
export type CashSessionHistoryItem = CashSession & {
  reason: string | null;
  creditSalesTotal: string | null;
  annulmentsByMethod: Record<string, string>;
  counts: CashMethodCount[];
  hasDifference: boolean;
};
export type CashSessionHistoryPage = {
  page: number;
  pageSize: number;
  totalCount: number;
  items: CashSessionHistoryItem[];
};
export type CashSessionDetail = {
  session: CashSession;
  movements: CashMovement[];
  closure: CashSessionClose | null;
};

export type ClientCredit = {
  id: string;
  saleId: string;
  clientId: string;
  receiptNo: string;
  total: number;
  paid: number;
  balance: number;
  status: CreditStatus;
  dueDate?: string;
  createdAt: string;
};

export type SupplierCredit = {
  id: string;
  purchaseId: string;
  supplierId?: string;
  supplierName: string;
  invoiceNo: string;
  total: number;
  paid: number;
  balance: number;
  status: CreditStatus;
  dueDate?: string;
  createdAt: string;
};

type CreditPaymentBase = {
  id: string;
  amount: number;
  date: string;
  method: PaymentMethod;
  reference?: string;
  note?: string;
  createdAt: string;
};

export type CreditPayment = CreditPaymentBase &
  (
    | { clientCreditId: string; supplierCreditId?: never }
    | { supplierCreditId: string; clientCreditId?: never }
  );

export type ExpenseCategory =
  | "nomina"
  | "alquiler"
  | "electricidad"
  | "agua"
  | "internet"
  | "telefono"
  | "transporte"
  | "combustible"
  | "mantenimiento"
  | "papeleria"
  | "limpieza"
  | "publicidad"
  | "servicios_profesionales"
  | "comisiones"
  | "impuestos"
  | "otros";

export type ExpenseStatus = "registrado" | "anulado";

export type Expense = {
  id: string;
  concept: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  date: string;
  paymentMethod: PaymentMethod | "cheque";
  beneficiary: string;
  reference?: string;
  note?: string;
  status: ExpenseStatus;
  registeredBy: string;
  createdAt: string;
  updatedAt?: string;
};

export type SalesCustomerMode = "registered" | "occasional";

export type Settings = {
  defaultSalesCustomerMode?: SalesCustomerMode;
  businessName: string;
  businessAddress: string;
  businessPhone: string;
  taxRate: number;
  taxCalculationEnabled?: boolean;
  taxPolicyStatus?: "pending" | "approved";
  taxPricesInclude?: boolean;
  taxPolicyVersion?: string | null;
  taxPolicyApprovedAt?: string | null;
  taxPolicyApprovedBy?: string | null;
  taxReceiptMode?: "internal";
  cashControlEnabled: boolean;
  currency: "DOP";
  /** Printed label size in millimeters */
  labelWidthMm: number;
  labelHeightMm: number;
  /** Barcode bar thickness and bar height (px) */
  labelBarWidth: number;
  labelBarHeight: number;
  labelShowPrice: boolean;
};
