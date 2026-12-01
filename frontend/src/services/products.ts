import { api } from "./api";
import type { Product, ProductListResponse } from "./types";

export type ProductQuery = {
    page?: number;
    limit?: number;
    search?: string;
    category?: string;
};

export async function getProducts(params: ProductQuery = {}): Promise<ProductListResponse> {
    const { data } = await api.get<ProductListResponse>("/v1/products", { params });
    return data;
}

export type ProductPayload = {
    name: string;
    category: string;
    selling_price: number;
    cost_price?: number | null;
    is_active?: boolean;
    image?: File | null;
};

function toFormData(payload: ProductPayload): FormData {
    const form = new FormData();
    form.append("name", payload.name);
    form.append("category", payload.category);
    form.append("selling_price", String(payload.selling_price));

    if (payload.cost_price !== undefined) {
        form.append("cost_price", payload.cost_price === null ? "" : String(payload.cost_price));
    }
    if (payload.is_active !== undefined) {
        form.append("is_active", payload.is_active ? "true" : "false");
    }
    if (payload.image) {
        form.append("image", payload.image);
    }

    return form;
}

export async function createProduct(payload: ProductPayload): Promise<{ message: string; data: Product }> {
    const { data } = await api.post<{ message: string; data: Product }>("/v1/products", toFormData(payload));
    return data;
}

export async function updateProduct(
    id: string,
    payload: ProductPayload,
): Promise<{ message: string; data: Product }> {
    const form = toFormData(payload);
    form.append("_method", "PUT");
    const { data } = await api.post<{ message: string; data: Product }>(`/v1/products/${id}`, form);
    return data;
}

export async function deleteProduct(id: string): Promise<{ message: string; data: Product }> {
    const { data } = await api.delete<{ message: string; data: Product }>(`/v1/products/${id}`);
    return data;
}
