import axios from "axios";
import type { AuthUser } from "./types";

const BASE_URL = import.meta.env.VITE_API_URL as string | undefined;

if (!BASE_URL) {
    // eslint-disable-next-line no-console
    console.warn("VITE_API_URL belum diisi. Salin frontend/.env.example menjadi frontend/.env.");
}

const TOKEN_KEY = "iris_token";
const USER_KEY = "iris_user";

export const api = axios.create({
    baseURL: BASE_URL,
    headers: {
        Accept: "application/json",
    },
});

export function getToken(): string | null {
    return localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): AuthUser | null {
    const raw = localStorage.getItem(USER_KEY) ?? sessionStorage.getItem(USER_KEY);
    if (!raw) return null;
    try {
        return JSON.parse(raw) as AuthUser;
    } catch {
        return null;
    }
}

export function persistAuth(token: string, user: AuthUser, remember: boolean): void {
    clearAuth();
    const storage = remember ? localStorage : sessionStorage;
    storage.setItem(TOKEN_KEY, token);
    storage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth(): void {
    for (const storage of [localStorage, sessionStorage]) {
        storage.removeItem(TOKEN_KEY);
        storage.removeItem(USER_KEY);
    }
}

export type ApiError = {
    message: string;
    status?: number;
    fields?: Record<string, string>;
};

export function toApiError(error: unknown): ApiError {
    if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        const data = error.response?.data as
            | { message?: string; errors?: { field?: string; message?: string }[] }
            | undefined;

        const fields: Record<string, string> = {};
        if (Array.isArray(data?.errors)) {
            for (const item of data.errors) {
                if (item?.field) {
                    fields[item.field] = item.message ?? "Nilai tidak valid";
                }
            }
        }

        let message = data?.message;
        if (!message && error.code === "ERR_NETWORK") {
            message = "Tidak dapat terhubung ke server. Pastikan backend sudah berjalan.";
        }
        if (!message && status) {
            message = `Permintaan gagal (${status})`;
        }
        if (!message) {
            message = error.message;
        }

        return { message, status, fields };
    }

    return {
        message: error instanceof Error ? error.message : "Terjadi kesalahan tak terduga",
    };
}

api.interceptors.request.use((config) => {
    const token = getToken();
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

api.interceptors.response.use(
    (response) => response,
    (error) => {
        const status = axios.isAxiosError(error) ? error.response?.status : undefined;
        const url = axios.isAxiosError(error) ? error.config?.url ?? "" : "";
        const isLoginRequest = url.includes("/auth/login");

        if (status === 401 && !isLoginRequest) {
            clearAuth();
            if (window.location.pathname !== "/login") {
                window.location.assign("/login");
            }
        }

        return Promise.reject(error);
    },
);
