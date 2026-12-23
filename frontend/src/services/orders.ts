import { api } from "./api";
import type {
    CashierClosingResponse,
    CreateOrderPayload,
    Order,
    OrderListResponse,
    TodayOrdersResponse,
} from "./types";

export type OrderQuery = {
    page?: number;
    limit?: number;
    start_date?: string;
    end_date?: string;
    deletion_status?: "all" | "all_requests" | "pending" | "approved" | "rejected" | "active";
};

export type CashierClosingQuery = {
    date?: string;
    start_date?: string;
    end_date?: string;
};

export async function getOrders(params: OrderQuery = {}): Promise<OrderListResponse> {
    const { data } = await api.get<OrderListResponse>("/v1/orders", { params });
    return data;
}

export async function getValidatorOrders(params: OrderQuery = {}): Promise<OrderListResponse> {
    const { data } = await api.get<OrderListResponse>("/v1/validator/orders", { params });
    return data;
}

export async function validateOrderDeletion(
    id: string,
    payload: { action: "approve" | "reject"; note?: string },
): Promise<{ message: string; data: Order }> {
    const { data } = await api.patch<{ message: string; data: Order }>(
        `/v1/validator/orders/${id}/validate`,
        payload,
    );
    return data;
}

export async function getCashierClosing(
    params: CashierClosingQuery = {},
): Promise<CashierClosingResponse> {
    const { data } = await api.get<CashierClosingResponse>("/v1/orders/cashier-closing", {
        params,
    });
    return data;
}

export async function createPosOrder(
    payload: CreateOrderPayload,
): Promise<{ message: string; data: Order }> {
    const { data } = await api.post<{ message: string; data: Order }>("/v1/pos/orders", payload);
    return data;
}

export async function getTodayOrders(): Promise<TodayOrdersResponse> {
    const { data } = await api.get<TodayOrdersResponse>("/v1/pos/orders/today");
    return data;
}

export async function requestDeleteOrder(
    id: string,
    reason: string,
): Promise<{ message: string; data: Order }> {
    const { data } = await api.post<{ message: string; data: Order }>(
        `/v1/pos/orders/${id}/request-delete`,
        { reason },
    );
    return data;
}
