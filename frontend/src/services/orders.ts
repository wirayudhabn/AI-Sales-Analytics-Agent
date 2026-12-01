import { api } from "./api";
import type { CreateOrderPayload, Order, OrderListResponse, TodayOrdersResponse } from "./types";

export type OrderQuery = {
    page?: number;
    limit?: number;
    start_date?: string;
    end_date?: string;
};

export async function getOrders(params: OrderQuery = {}): Promise<OrderListResponse> {
    const { data } = await api.get<OrderListResponse>("/v1/orders", { params });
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
