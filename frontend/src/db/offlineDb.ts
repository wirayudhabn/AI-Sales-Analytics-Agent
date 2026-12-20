import Dexie, { type Table } from "dexie";
import type { PaymentMethod } from "../services/types";

export interface CachedProduct {
    id: string;
    name: string;
    price: number;
    category: string;
    image: string;
}

export interface PendingOrderItem {
    product_id: string;
    name: string;
    price: number;
    qty: number;
}

export type PendingOrderStatus = "pending" | "syncing" | "failed";

export interface PendingOrder {
    offline_id: string;
    transaction_time: string;
    cashier_name: string;
    items: PendingOrderItem[];
    total: number;
    paid: number;
    change: number;
    payment_method: PaymentMethod;
    payment_label: string;
    status: PendingOrderStatus;
    error_message?: string;
    permanent_failed?: boolean;
}

export class PosOfflineDB extends Dexie {
    products!: Table<CachedProduct, string>;
    pendingOrders!: Table<PendingOrder, string>;

    constructor() {
        super("IndoCafePOS_DB");
        this.version(1).stores({
            products: "id, category",
            pendingOrders: "offline_id, status, transaction_time",
        });
    }
}

export const db = new PosOfflineDB();
