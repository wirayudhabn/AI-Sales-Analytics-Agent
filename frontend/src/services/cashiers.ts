import { api } from "./api";
import type {
    Cashier,
    CashierListResponse,
    CreateCashierPayload,
    GetCashiersParams,
    UpdateCashierPayload,
} from "./types";

export async function getCashiers(params: GetCashiersParams = {}): Promise<CashierListResponse> {
    const { data } = await api.get<CashierListResponse>("/v1/users/cashiers", { params });
    return data;
}

export async function createCashier(
    payload: CreateCashierPayload,
): Promise<{ message: string; data: Cashier }> {
    const { data } = await api.post<{ message: string; data: Cashier }>("/v1/users/cashiers", payload);
    return data;
}

export async function updateCashier(
    id: string,
    payload: UpdateCashierPayload,
): Promise<{ message: string; data: Cashier }> {
    const { data } = await api.put<{ message: string; data: Cashier }>(
        `/v1/users/cashiers/${id}`,
        payload,
    );
    return data;
}

export async function deleteCashier(
    id: string,
): Promise<{ message: string; data: Cashier }> {
    const { data } = await api.delete<{ message: string; data: Cashier }>(
        `/v1/users/cashiers/${id}`,
    );
    return data;
}
