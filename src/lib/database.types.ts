/**
 * TypeScript contract for CHG-03's versioned PostgreSQL schema.
 * Keep snake_case here to match PostgREST rows; UI models remain camelCase.
 */
export type UUID = string & { readonly __uuid: unique symbol };
export type Numeric = number;
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type ForeignKey<
  Name extends string,
  Columns extends string[],
  ReferencedRelation extends string,
  ReferencedColumns extends string[],
  OneToOne extends boolean = false,
> = {
  foreignKeyName: Name;
  columns: Columns;
  isOneToOne: OneToOne;
  referencedRelation: ReferencedRelation;
  referencedColumns: ReferencedColumns;
};

type FK<
  Name extends string,
  Column extends string,
  ReferencedRelation extends string,
  ReferencedColumn extends string = "id",
  OneToOne extends boolean = false,
> = ForeignKey<Name, [Column], ReferencedRelation, [ReferencedColumn], OneToOne>;

type Table<
  Row,
  RequiredOnInsert extends keyof Row,
  Relationships extends unknown[] = [],
  Generated extends keyof Row = never,
> = {
  Row: Row;
  Insert: Pick<Row, RequiredOnInsert> & Partial<Omit<Row, RequiredOnInsert | Generated>>;
  Update: Partial<Omit<Row, Generated>>;
  Relationships: Relationships;
};

type TimestampRow = { id: UUID; created_at: string };

export type Database = {
  public: {
    Tables: {
      clients: Table<
        TimestampRow & {
          name: string;
          email: string;
          phone: string;
          phone_secondary: string | null;
          rnc: string | null;
          rnc_normalized: string | null;
          province: string | null;
          city: string | null;
          address: string;
          notes: string;
          status: "activo" | "inactivo";
        },
        "name",
        [],
        "rnc_normalized"
      >;
      suppliers: Table<
        TimestampRow & {
          rnc: string;
          name: string;
          contact_name: string;
          phone: string;
          phone_secondary: string | null;
          email: string;
          province: string;
          city: string;
          address: string;
          notes: string;
          status: "activo" | "inactivo";
        },
        "name"
      >;
      inventory: Table<
        TimestampRow & {
          sku: string;
          kind: string;
          name: string;
          category: string;
          description: string;
          brand: string | null;
          presentation: string | null;
          unit: string | null;
          attributes: Json;
          is_active: boolean;
          metal: string | null;
          karat: string | null;
          weight_grams: Numeric | null;
          stone: string | null;
          stone_carats: Numeric | null;
          stone_cut: string | null;
          stone_clarity: string | null;
          stone_color: string | null;
          size_mm: Numeric | null;
          size_label: string | null;
          cost_price: Numeric;
          price: Numeric;
          quantity: number;
          tax_classification: "gravado" | "exento" | "pendiente";
        },
        "sku" | "name" | "category"
      >;
      sales: Table<
        TimestampRow & {
          receipt_no: string;
          client_id: UUID | null;
          client_name_snapshot: string | null;
          subtotal: Numeric;
          tax_rate: Numeric;
          tax: Numeric;
          total: Numeric;
          tax_policy_version: string | null;
          tax_calculation_enabled: boolean;
          tax_receipt_mode: "internal";
          cash_session_id: UUID | null;
          payment_type: "contado" | "credito" | null;
          due_date: string | null;
          voided_at: string | null;
          voided_by: UUID | null;
          void_reason: string | null;
        },
        "receipt_no" | "subtotal" | "total",
        [FK<"sales_client_id_fkey", "client_id", "clients">]
      >;
      sale_payment_allocations: Table<
        {
          id: UUID;
          sale_id: UUID;
          method: "efectivo" | "tarjeta" | "transferencia" | "credito";
          amount: Numeric;
          created_at: string;
        },
        "sale_id" | "method" | "amount",
        [FK<"sale_payment_allocations_sale_id_fkey", "sale_id", "sales">]
      >;
      sale_lines: Table<
        TimestampRow & {
          sale_id: UUID;
          item_id: UUID;
          sku: string;
          name: string;
          unit_price: Numeric;
          quantity: number;
          tax_classification: "gravado" | "exento" | "pendiente";
          tax_rate: Numeric;
          tax: Numeric;
        },
        "sale_id" | "item_id" | "sku" | "name" | "unit_price" | "quantity",
        [
          FK<"sale_lines_sale_id_fkey", "sale_id", "sales">,
          FK<"sale_lines_item_id_fkey", "item_id", "inventory">,
        ]
      >;
      purchases: Table<
        TimestampRow & {
          supplier: string;
          supplier_id: UUID | null;
          item_id: UUID | null;
          description: string;
          quantity: number | null;
          unit_cost: Numeric | null;
          total: Numeric;
          payment_type: "contado" | "credito" | null;
          invoice_no: string | null;
          due_date: string | null;
          voided_at: string | null;
          voided_by: UUID | null;
          void_reason: string | null;
        },
        "supplier" | "total",
        [
          FK<"purchases_supplier_id_fkey", "supplier_id", "suppliers">,
          FK<"purchases_item_id_fkey", "item_id", "inventory">,
        ]
      >;
      purchase_lines: Table<
        TimestampRow & {
          purchase_id: UUID;
          line_number: number;
          item_id: UUID | null;
          sku_snapshot: string | null;
          name_snapshot: string;
          quantity: number;
          unit_cost: Numeric;
          subtotal: Numeric;
          restocked: boolean;
        },
        "purchase_id" | "line_number" | "name_snapshot" | "quantity" | "unit_cost" | "subtotal",
        [
          FK<"purchase_lines_purchase_id_fkey", "purchase_id", "purchases">,
          FK<"purchase_lines_item_id_fkey", "item_id", "inventory">,
        ]
      >;
      client_credits: Table<
        TimestampRow & {
          sale_id: UUID;
          client_id: UUID;
          receipt_no: string;
          total: Numeric;
          paid: Numeric;
          balance: Numeric;
          voided_principal: Numeric;
          status: "pendiente" | "parcial" | "pagada" | "vencida" | "anulada";
          due_date: string | null;
        },
        "sale_id" | "client_id" | "receipt_no" | "total" | "balance",
        [
          FK<"client_credits_sale_id_fkey", "sale_id", "sales", "id", true>,
          FK<"client_credits_client_id_fkey", "client_id", "clients">,
        ]
      >;
      supplier_credits: Table<
        TimestampRow & {
          purchase_id: UUID;
          supplier_id: UUID | null;
          supplier_name: string;
          invoice_no: string;
          total: Numeric;
          paid: Numeric;
          balance: Numeric;
          status: "pendiente" | "parcial" | "pagada" | "vencida" | "anulada";
          voided_principal: Numeric;
          due_date: string | null;
        },
        "purchase_id" | "supplier_name" | "invoice_no" | "total" | "balance",
        [
          FK<"supplier_credits_purchase_id_fkey", "purchase_id", "purchases", "id", true>,
          FK<"supplier_credits_supplier_id_fkey", "supplier_id", "suppliers">,
        ]
      >;
      credit_payments: Table<
        TimestampRow & {
          client_credit_id: UUID | null;
          supplier_credit_id: UUID | null;
          amount: Numeric;
          date: string;
          method: "efectivo" | "transferencia" | "tarjeta" | "otro" | "cheque";
          reference: string | null;
          note: string | null;
          cash_session_id: UUID | null;
        },
        "amount",
        [
          FK<"credit_payments_client_credit_id_fkey", "client_credit_id", "client_credits">,
          FK<"credit_payments_supplier_credit_id_fkey", "supplier_credit_id", "supplier_credits">,
        ]
      >;
      expenses: Table<
        TimestampRow & {
          concept: string;
          category:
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
          description: string;
          amount: Numeric;
          date: string;
          payment_method: "efectivo" | "transferencia" | "tarjeta" | "otro" | "cheque";
          beneficiary: string;
          reference: string | null;
          note: string | null;
          status: "registrado" | "anulado";
          registered_by: string;
          updated_at: string;
          voided_at: string | null;
          voided_by: UUID | null;
          void_reason: string | null;
        },
        "concept" | "category" | "amount" | "beneficiary" | "registered_by"
      >;
      payment_reversals: Table<
        {
          id: UUID;
          payment_id: UUID;
          operation_id: UUID;
          amount: Numeric;
          occurred_at: string;
          cash_session_id: UUID | null;
        },
        never,
        [FK<"payment_reversals_payment_id_fkey", "payment_id", "credit_payments">]
      >;
      cash_sessions: Table<
        {
          id: UUID;
          business_date: string;
          opening_amount: Numeric;
          status: "open" | "closed";
          opened_by: UUID;
          opened_at: string;
          closed_by: UUID | null;
          closed_at: string | null;
          opened_operation_id: UUID;
        },
        never
      >;
      cash_movements: Table<
        {
          id: UUID;
          session_id: UUID;
          direction: "entrada" | "salida";
          method: "efectivo" | "tarjeta" | "transferencia" | "otro" | "cheque";
          amount: Numeric;
          concept: string;
          actor_id: UUID;
          operation_id: UUID;
          created_at: string;
        },
        never,
        [FK<"cash_movements_session_id_fkey", "session_id", "cash_sessions">]
      >;
      cash_session_closures: Table<
        {
          session_id: UUID;
          operation_id: UUID;
          closed_by: UUID;
          closed_at: string;
          credit_sales_total: Numeric;
          annulments_by_method: Json;
          reason: string | null;
        },
        never,
        [FK<"cash_session_closures_session_id_fkey", "session_id", "cash_sessions", "id", true>]
      >;
      cash_session_method_counts: Table<
        {
          session_id: UUID;
          method: "efectivo" | "tarjeta" | "transferencia" | "otro" | "cheque";
          expected_amount: Numeric;
          verified_amount: Numeric;
          difference: Numeric;
        },
        never,
        [
          FK<
            "cash_session_method_counts_session_id_fkey",
            "session_id",
            "cash_session_closures",
            "session_id"
          >,
        ],
        "difference"
      >;
      settings: Table<
        {
          id: UUID;
          business_name: string;
          business_address: string;
          business_phone: string;
          tax_rate: Numeric;
          currency: "DOP";
          label_width_mm: Numeric;
          label_height_mm: Numeric;
          label_bar_width: Numeric;
          label_bar_height: Numeric;
          label_show_price: boolean;
          updated_at: string;
          tax_policy_approved: boolean;
          tax_prices_include: boolean | null;
          tax_rounding_policy: string | null;
          tax_calculation_enabled: boolean;
          tax_policy_status: "pending" | "approved";
          tax_policy_version: string | null;
          tax_policy_approved_at: string | null;
          tax_policy_approved_by: UUID | null;
          tax_receipt_mode: "internal";
          cash_control_enabled: boolean;
          default_sales_customer_mode: "occasional" | "registered";
        },
        never
      >;
      user_profiles: Table<
        TimestampRow & {
          auth_user_id: UUID;
          username: string;
          normalized_username: string;
          name: string;
          phone: string | null;
          role: "admin" | "employee";
          permissions: string[];
          active: boolean;
          password_change_required: boolean;
        },
        "auth_user_id" | "username" | "name",
        [FK<"user_profiles_auth_user_id_fkey", "auth_user_id", "users", "id", true>],
        "normalized_username"
      >;
    };
    Views: {
      sales_client_lookup: {
        Row: { id: UUID; name: string; status: "activo" | "inactivo" };
        Relationships: [];
      };
      sales_inventory_lookup: {
        Row: {
          id: UUID;
          sku: string;
          name: string;
          brand: string | null;
          price: Numeric;
          quantity: number;
          tax_classification: "gravado" | "exento" | "pendiente";
        };
        Relationships: [];
      };
      sales_receipt_settings: {
        Row: {
          default_sales_customer_mode: "occasional" | "registered";
          business_name: string;
          business_address: string;
          business_phone: string;
          tax_rate: Numeric;
          currency: "DOP";
        };
        Relationships: [];
      };
      sales_posting_status: {
        Row: { tax_policy_approved: boolean; sales_posting_supported: boolean };
        Relationships: [];
      };
      sales_tax_preview_status: {
        Row: {
          tax_calculation_enabled: boolean;
          tax_rate: Numeric;
          tax_policy_status: "pending" | "approved";
        };
        Relationships: [];
      };
      purchases_supplier_lookup: {
        Row: { id: UUID; name: string; rnc: string; status: "activo" | "inactivo" };
        Relationships: [];
      };
      admin_inventory_catalog: {
        Row: {
          id: UUID;
          sku: string;
          kind: string;
          name: string;
          category: string;
          metal: string | null;
          karat: string | null;
          weight_grams: Numeric | null;
          stone: string | null;
          stone_carats: Numeric | null;
          stone_cut: string | null;
          stone_clarity: string | null;
          stone_color: string | null;
          size_mm: Numeric | null;
          size_label: string | null;
          cost_price: Numeric;
          price: Numeric;
          quantity: number;
          tax_classification: "gravado" | "exento" | "pendiente";
          created_at: string;
          description: string;
          brand: string | null;
          presentation: string | null;
          unit: string | null;
          attributes: Json;
          is_active: boolean;
        };
        Relationships: [];
      };
    };
    Functions: {
      search_sales_history: {
        Args: {
          p_search?: string | null;
          p_from?: string | null;
          p_to_exclusive?: string | null;
          p_page?: number;
        };
        Returns: Json;
      };
      search_purchases_history: {
        Args: {
          p_search?: string | null;
          p_from?: string | null;
          p_to_exclusive?: string | null;
          p_page?: number;
        };
        Returns: Json;
      };
      set_product_tax_classification: {
        Args: { p_request: Json };
        Returns: Json;
      };
      get_cash_control_status: {
        Args: Record<string, never>;
        Returns: Json;
      };
      open_cash_session: {
        Args: { p_request: Json };
        Returns: Json;
      };
      post_cash_movement: {
        Args: { p_request: Json };
        Returns: Json;
      };
      close_cash_session: {
        Args: { p_request: Json };
        Returns: Json;
      };
      get_cash_session_detail: {
        Args: { p_session_id: UUID };
        Returns: Json;
      };
      get_cash_session_close_preview: {
        Args: { p_session_id: UUID };
        Returns: Json;
      };
      list_cash_session_responsibles: {
        Args: Record<string, never>;
        Returns: Json;
      };
      list_cash_sessions: {
        Args: {
          p_from?: string | null;
          p_to?: string | null;
          p_responsible?: UUID | null;
          p_status?: "open" | "closed" | null;
          p_result?: "sin_diferencias" | "con_diferencias" | null;
          p_page?: number;
          p_page_size?: number;
        };
        Returns: Json;
      };
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};
