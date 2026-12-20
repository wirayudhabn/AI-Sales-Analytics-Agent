import axios from "axios";
import { db, type PendingOrder } from "../db/offlineDb";
import { createPosOrder } from "./orders";
import { toApiError } from "./api";

let isSyncing = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;

export type SyncResult = {
    syncedCount: number;
    failedCount: number;
    authExpired: boolean;
    permanentErrors: { offline_id: string; message: string }[];
};

/**
 * Reset order yang menggantung di status 'syncing' (mis. akibat tab ditutup saat sync)
 * kembali ke 'pending' saat startup.
 */
export async function resetStuckSyncingOrders(): Promise<void> {
    try {
        const stuck = await db.pendingOrders.where("status").equals("syncing").toArray();
        if (stuck.length > 0) {
            await Promise.all(
                stuck.map((order) => db.pendingOrders.update(order.offline_id, { status: "pending" })),
            );
        }
    } catch {
        // Abaikan error IndexedDB agar tidak membuat UI crash
    }
}

function scheduleRetry(onSyncComplete?: (result: SyncResult) => void): void {
    if (retryTimer) {
        clearTimeout(retryTimer);
    }
    const delayMs = Math.min(30000, 3000 * Math.pow(2, retryAttempt));
    retryAttempt += 1;
    retryTimer = setTimeout(() => {
        retryTimer = null;
        if (navigator.onLine) {
            void syncPendingOrders(onSyncComplete);
        }
    }, delayMs);
}

export async function syncPendingOrders(
    onSyncComplete?: (result: SyncResult) => void,
): Promise<SyncResult> {
    const emptyResult: SyncResult = {
        syncedCount: 0,
        failedCount: 0,
        authExpired: false,
        permanentErrors: [],
    };

    if (!navigator.onLine || isSyncing) {
        return emptyResult;
    }

    isSyncing = true;
    const result: SyncResult = {
        syncedCount: 0,
        failedCount: 0,
        authExpired: false,
        permanentErrors: [],
    };
    let shouldRetry = false;

    try {
        await resetStuckSyncingOrders();

        const candidates = await db.pendingOrders
            .where("status")
            .anyOf(["pending", "failed"])
            .toArray();

        // Filter keluar yang sudah permanent_failed (4xx validasi)
        const queue: PendingOrder[] = candidates
            .filter((o) => !o.permanent_failed)
            .sort((a, b) => a.transaction_time.localeCompare(b.transaction_time));

        for (const order of queue) {
            if (!navigator.onLine) {
                shouldRetry = true;
                break;
            }

            try {
                await db.pendingOrders.update(order.offline_id, { status: "syncing" });

                await createPosOrder({
                    items: order.items.map((item) => ({
                        product_id: item.product_id,
                        qty: item.qty,
                    })),
                    payment_method: order.payment_method,
                    offline_id: order.offline_id,
                    transaction_time: order.transaction_time,
                });

                // Sukses -> hapus dari antrean lokal
                await db.pendingOrders.delete(order.offline_id);
                result.syncedCount += 1;
            } catch (err: unknown) {
                if (axios.isAxiosError(err)) {
                    const status = err.response?.status;

                    // 401: token kedaluwarsa saat offline lama -> jangan hapus antrean, hentikan sync
                    if (status === 401) {
                        await db.pendingOrders.update(order.offline_id, {
                            status: "pending",
                            error_message: "Sesi login kedaluwarsa. Silakan login ulang.",
                        });
                        result.authExpired = true;
                        break;
                    }

                    // 4xx validasi (400, 403, 404, 422) -> permanent failed, jangan retry tanpa batas
                    if (status && status >= 400 && status < 500) {
                        const apiErr = toApiError(err);
                        await db.pendingOrders.update(order.offline_id, {
                            status: "failed",
                            permanent_failed: true,
                            error_message: apiErr.message,
                        });
                        result.failedCount += 1;
                        result.permanentErrors.push({
                            offline_id: order.offline_id,
                            message: apiErr.message,
                        });
                        continue;
                    }
                }

                // Network error atau 5xx -> tandai failed sementara & jadwalkan retry
                const apiErr = toApiError(err);
                await db.pendingOrders.update(order.offline_id, {
                    status: "failed",
                    permanent_failed: false,
                    error_message: apiErr.message,
                });
                result.failedCount += 1;
                shouldRetry = true;
            }
        }

        if (!shouldRetry && result.failedCount === 0 && !result.authExpired) {
            retryAttempt = 0;
        }
    } catch {
        // Abaikan error IndexedDB agar tidak membuat UI crash
    } finally {
        isSyncing = false;
    }

    if (shouldRetry && navigator.onLine) {
        scheduleRetry(onSyncComplete);
    }

    if (onSyncComplete) {
        onSyncComplete(result);
    }

    return result;
}
