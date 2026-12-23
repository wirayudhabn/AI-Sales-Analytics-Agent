export type Role = "owner" | "cashier" | "validator";

export type DeletionStatus = "pending" | "approved" | "rejected" | null;

export type AuthUser = {
    _id: string;
    name: string;
    email: string;
    role: Role;
    createdAt?: string | null;
    updatedAt?: string | null;
};

export type LoginResponse = {
    token: string;
    token_type: string;
    expires_in: number;
    user: AuthUser;
};

export type Pagination = {
    page: number;
    limit: number;
    total_items: number;
    total_pages: number;
};

export type ProductCategory = "Kopi" | "Minuman" | "Makanan" | "Snack" | "Dessert";

export type Product = {
    _id: string;
    product_code: string;
    name: string;
    image: string | null;
    image_url: string | null;
    category: string;
    selling_price: number;
    cost_price: number | null;
    is_active: boolean;
    createdAt: string | null;
    updatedAt: string | null;
};

export type ProductListResponse = {
    data: Product[];
    pagination: Pagination;
};

export type OrderItem = {
    product_id: string;
    product_name: string;
    category: string;
    qty: number;
    price_at_sale: number;
    cost_at_sale: number;
};

export type Order = {
    _id: string;
    transaction_id: string;
    source: string;
    cashier_id: string;
    cashier_name?: string;
    items: OrderItem[];
    total: number;
    payment_method: string;
    transaction_time: string | null;
    createdAt: string | null;
    deletion_status?: DeletionStatus;
    deletion_reason?: string | null;
    deletion_requested_by?: string | null;
    deletion_requested_at?: string | null;
    validated_by?: string | null;
    validated_at?: string | null;
    validator_note?: string | null;
    deleted_at?: string | null;
};

export type CashierClosingRow = {
    cashier_id: string | null;
    cashier_name: string;
    email: string | null;
    total_transactions: number;
    total_items: number;
    total_revenue: number;
    tunai: number;
    qris: number;
    transfer: number;
    void_count: number;
    pending_delete_count: number;
};

export type CashierClosingResponse = {
    start_date: string;
    end_date: string;
    summary: {
        total_transactions: number;
        total_revenue: number;
        active_cashiers: number;
    };
    data: CashierClosingRow[];
};

export type OrderListResponse = {
    data: Order[];
    pagination: Pagination;
};

export type TodayOrdersResponse = {
    date: string;
    total_transactions: number;
    total_omzet: number;
    data: Order[];
};

export type PaymentMethod = "tunai" | "qris" | "transfer";

export type CreateOrderPayload = {
    items: { product_id: string; qty: number }[];
    payment_method: PaymentMethod;
    offline_id?: string;
    transaction_time?: string;
};

export type SalesSummary = {
    start_date: string;
    end_date: string;
    total_omzet: number;
    total_transactions: number;
};

export type BestSellingItem = {
    product_id: string;
    product_code: string | null;
    product_name: string;
    category: string;
    total_qty: number;
    total_revenue: number;
};

export type BestSellingResponse = {
    start_date: string;
    end_date: string;
    limit: number;
    data: BestSellingItem[];
};

export type CategorySalesItem = {
    category: string;
    total_qty: number;
    total_revenue: number;
};

export type CategorySalesResponse = {
    start_date: string;
    end_date: string;
    data: CategorySalesItem[];
    totals: { total_qty: number; total_revenue: number };
};

export type TrendItem = {
    period: string;
    total_qty: number;
    total_revenue: number;
    total_transactions: number;
};

export type TrendResponse = {
    start_date: string;
    end_date: string;
    interval: string;
    filters: { product_id: string | null; category: string | null };
    data: TrendItem[];
};

export type PeriodMetrics = {
    start_date: string;
    end_date: string;
    total_omzet: number;
    total_transactions: number;
    total_qty: number;
};

export type CompareResponse = {
    period1: PeriodMetrics;
    period2: PeriodMetrics;
    changes: {
        omzet_percentage: number;
        transactions_percentage: number;
        qty_percentage: number;
    };
};

export type PeakHourItem = {
    hour: string;
    total_transactions: number;
    total_omzet: number;
};

export type PeakHoursResponse = {
    start_date: string;
    end_date: string;
    data: PeakHourItem[];
};

export type AnomalyItem = {
    product_id: string;
    product_code: string | null;
    product_name: string;
    category: string;
    latest_week_qty: number;
    four_week_average: number;
    deviation_percentage: number;
    status: "above" | "below";
};

export type AnomaliesResponse = {
    analysis_window: { start_date: string; end_date: string; weeks: number };
    generated_at: string;
    data: AnomalyItem[];
};

export interface Cashier {
    _id: string;
    name: string;
    email: string;
    role: "cashier";
    is_active: boolean;
    createdAt: string | null;
    updatedAt: string | null;
}

export type CashierListResponse = {
    data: Cashier[];
    pagination: Pagination;
};

export type GetCashiersParams = {
    page?: number;
    limit?: number;
    search?: string;
    is_active?: boolean;
};

export type CreateCashierPayload = {
    name: string;
    email: string;
    password: string;
};

export type UpdateCashierPayload = {
    name?: string;
    email?: string;
    password?: string;
    is_active?: boolean;
};
