import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { EmptyState, ErrorState, Header, LoadingState, Sidebar, Table } from "../../components";
import type { TableColumn } from "../../components";
import CashierFormModal from "../../components/cashiers/CashierFormModal";
import { deleteCashier, getCashiers } from "../../services/cashiers";
import { toApiError } from "../../services/api";
import type { Cashier, Pagination } from "../../services/types";
import { formatDate } from "../../utils/format";

const PAGE_SIZE = 10;

const Cashiers = () => {
    const [hide, setHide] = useState(false);
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<"" | "true" | "false">("");

    const [cashiers, setCashiers] = useState<Cashier[]>([]);
    const [pagination, setPagination] = useState<Pagination | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reloadKey, setReloadKey] = useState(0);

    const [modalOpen, setModalOpen] = useState(false);
    const [editingCashier, setEditingCashier] = useState<Cashier | null>(null);
    const [notice, setNotice] = useState("");
    const [actionError, setActionError] = useState("");
    const [deletingId, setDeletingId] = useState<string | null>(null);

    const handleClick = () => {
        if (window.matchMedia("(min-width: 768px)").matches) {
            setHide((current) => !current);
        } else {
            setMobileNavOpen((current) => !current);
        }
    };

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(search.trim());
            setPage(1);
        }, 350);
        return () => clearTimeout(timer);
    }, [search]);

    useEffect(() => {
        let active = true;

        const load = async () => {
            setLoading(true);
            setError("");
            try {
                const response = await getCashiers({
                    page,
                    limit: PAGE_SIZE,
                    search: debouncedSearch || undefined,
                    is_active: statusFilter === "" ? undefined : statusFilter === "true",
                });
                if (!active) return;
                setCashiers(response.data);
                setPagination(response.pagination);
            } catch (err) {
                if (active) setError(toApiError(err).message);
            } finally {
                if (active) setLoading(false);
            }
        };

        load();
        return () => {
            active = false;
        };
    }, [page, debouncedSearch, statusFilter, reloadKey]);

    const openAddModal = () => {
        setEditingCashier(null);
        setModalOpen(true);
        setNotice("");
        setActionError("");
    };

    const openEditModal = (cashier: Cashier) => {
        setEditingCashier(cashier);
        setModalOpen(true);
        setNotice("");
        setActionError("");
    };

    const handleSaved = (message: string) => {
        setNotice(message);
        setPage(1);
        setReloadKey((key) => key + 1);
    };

    const handleDelete = async (cashier: Cashier) => {
        if (deletingId || !cashier.is_active) return;
        const confirmed = window.confirm(`Nonaktifkan akun kasir "${cashier.name}"?`);
        if (!confirmed) return;

        setDeletingId(cashier._id);
        setNotice("");
        setActionError("");
        try {
            const response = await deleteCashier(cashier._id);
            setNotice(response.message);
            setReloadKey((key) => key + 1);
        } catch (err) {
            setActionError(toApiError(err).message);
        } finally {
            setDeletingId(null);
        }
    };

    const columns: TableColumn<Cashier>[] = [
        { key: "name", header: "Nama" },
        { key: "email", header: "Email" },
        {
            key: "is_active",
            header: "Status",
            render: (row) =>
                row.is_active ? (
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                        Aktif
                    </span>
                ) : (
                    <span className="rounded-full bg-gray-200 px-2.5 py-0.5 text-xs font-medium text-gray-600">
                        Nonaktif
                    </span>
                ),
        },
        {
            key: "createdAt",
            header: "Tanggal Dibuat",
            render: (row) => formatDate(row.createdAt),
        },
        {
            key: "action",
            header: "Aksi",
            align: "center",
            render: (row) => (
                <div className="flex items-center justify-center gap-1">
                    <button
                        type="button"
                        onClick={() => openEditModal(row)}
                        aria-label={`Edit ${row.name}`}
                        className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-blue-600 hover:bg-blue-50"
                    >
                        <Icon icon="lucide:pencil" className="text-base" />
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleDelete(row)}
                        disabled={!row.is_active || deletingId === row._id}
                        aria-label={`Nonaktifkan ${row.name}`}
                        className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        <Icon icon="lucide:user-x" className="text-base" />
                    </button>
                </div>
            ),
        },
    ];

    return (
        <div className="flex min-w-0">
            <Sidebar hide={hide} mobileOpen={mobileNavOpen} onMobileNavigate={() => setMobileNavOpen(false)} page={5} />

            <div className="flex-1 min-w-0">
                <Header hide={hide} mobileOpen={mobileNavOpen} handleClick={handleClick} />

                <main className="mx-auto w-full max-w-screen-2xl min-w-0 space-y-5 px-4 py-4 sm:px-6 sm:py-5 lg:px-7">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h1 className="text-xl font-semibold">Manajemen Kasir</h1>
                            <p className="text-sm text-gray-500">Kelola akun kasir yang dapat mengakses POS</p>
                        </div>

                        <button
                            type="button"
                            onClick={openAddModal}
                            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                        >
                            <Icon icon="lucide:plus" className="text-base" />
                            Tambah Kasir
                        </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                    <div className="flex min-h-11 min-w-0 flex-1 basis-full items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 sm:basis-60">
                            <Icon icon="lucide:search" className="text-gray-400" />
                            <input
                                type="search"
                                aria-label="Cari kasir"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder="Cari nama atau email kasir..."
                                className="min-h-11 w-full min-w-0 bg-transparent py-2 text-base outline-none"
                            />
                        </div>

                        <select
                            aria-label="Filter status kasir"
                            value={statusFilter}
                            onChange={(event) => {
                                setStatusFilter(event.target.value as "" | "true" | "false");
                                setPage(1);
                            }}
                            className="min-h-11 max-w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base outline-none focus:border-blue-600"
                        >
                            <option value="">Semua status</option>
                            <option value="true">Aktif</option>
                            <option value="false">Nonaktif</option>
                        </select>
                    </div>

                    {notice && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
                            {notice}
                        </div>
                    )}

                    {actionError && (
                        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                            {actionError}
                        </div>
                    )}

                    {loading ? (
                        <LoadingState label="Memuat daftar kasir..." />
                    ) : error ? (
                        <ErrorState message={error} onRetry={() => setReloadKey((key) => key + 1)} />
                    ) : cashiers.length === 0 ? (
                        <EmptyState message="Belum ada akun kasir ditemukan" />
                    ) : (
                        <Table<Cashier>
                            columns={columns}
                            data={cashiers}
                            totalData={pagination?.total_items ?? cashiers.length}
                            totalPages={pagination?.total_pages ?? 1}
                            page={page}
                            pageSize={PAGE_SIZE}
                            onPageChange={setPage}
                            rowKey={(row) => row._id}
                        />
                    )}
                </main>
            </div>

            <CashierFormModal
                open={modalOpen}
                cashier={editingCashier}
                onClose={() => setModalOpen(false)}
                onSaved={handleSaved}
            />
        </div>
    );
};

export default Cashiers;
