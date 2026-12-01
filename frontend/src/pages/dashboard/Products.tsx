import { useEffect, useState } from "react";
import { Header, Sidebar, Table } from "../../components";
import type { TableColumn } from "../../components";
import { EmptyState, ErrorState, LoadingState } from "../../components";
import { Icon } from "@iconify/react";
import ProductFormModal from "../../components/products/ProductFormModal";
import { deleteProduct, getProducts } from "../../services/products";
import { toApiError } from "../../services/api";
import type { Pagination, Product } from "../../services/types";
import { CATEGORIES, formatDate, formatRupiah } from "../../utils/format";

const PAGE_SIZE = 10;

const Products = () => {
    const [hide, setHide] = useState(false);
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [category, setCategory] = useState("");

    const [products, setProducts] = useState<Product[]>([]);
    const [pagination, setPagination] = useState<Pagination | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reloadKey, setReloadKey] = useState(0);

    const [modalOpen, setModalOpen] = useState(false);
    const [editingProduct, setEditingProduct] = useState<Product | null>(null);
    const [notice, setNotice] = useState("");
    const [actionError, setActionError] = useState("");
    const [deletingId, setDeletingId] = useState<string | null>(null);

    const handleClick = () => {
        setHide(!hide);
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
                const response = await getProducts({
                    page,
                    limit: PAGE_SIZE,
                    search: debouncedSearch || undefined,
                    category: category || undefined,
                });
                if (!active) return;
                setProducts(response.data);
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
    }, [page, debouncedSearch, category, reloadKey]);

    const openAddModal = () => {
        setEditingProduct(null);
        setModalOpen(true);
        setNotice("");
        setActionError("");
    };

    const openEditModal = (product: Product) => {
        setEditingProduct(product);
        setModalOpen(true);
        setNotice("");
        setActionError("");
    };

    const handleSaved = (message: string) => {
        setNotice(message);
        setPage(1);
        setReloadKey((key) => key + 1);
    };

    const handleDelete = async (product: Product) => {
        if (deletingId) return;
        const confirmed = window.confirm(`Nonaktifkan produk "${product.name}"?`);
        if (!confirmed) return;

        setDeletingId(product._id);
        setNotice("");
        setActionError("");
        try {
            const response = await deleteProduct(product._id);
            setNotice(response.message);
            setReloadKey((key) => key + 1);
        } catch (err) {
            setActionError(toApiError(err).message);
        } finally {
            setDeletingId(null);
        }
    };

    const columns: TableColumn<Product>[] = [
        { key: "product_code", header: "ID Produk" },
        { key: "createdAt", header: "Tanggal", render: (row) => formatDate(row.createdAt) },
        {
            key: "name",
            header: "Produk",
            render: (row) => (
                <div className="flex items-center gap-2">
                    <span>{row.name}</span>
                    {!row.is_active && (
                        <span className="rounded bg-gray-200 px-2 py-0.5 text-xs text-gray-600">Nonaktif</span>
                    )}
                </div>
            ),
        },
        { key: "category", header: "Kategori" },
        {
            key: "selling_price",
            header: "Harga",
            render: (row) => formatRupiah(row.selling_price),
        },
        {
            key: "action",
            header: "Aksi",
            align: "center",
            render: (row) => (
                <div className="flex items-center justify-center gap-2">
                    <button
                        type="button"
                        onClick={() => openEditModal(row)}
                        aria-label="Edit"
                        className="cursor-pointer text-blue-600"
                    >
                        <svg viewBox="0 0 24 24" className="size-4" fill="currentColor">
                            <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" />
                        </svg>
                    </button>
                    <button
                        type="button"
                        onClick={() => handleDelete(row)}
                        disabled={deletingId === row._id}
                        aria-label="Hapus"
                        className="cursor-pointer text-red-600 disabled:opacity-40"
                    >
                        <svg viewBox="0 0 24 24" className="size-4" fill="currentColor">
                            <path d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" />
                        </svg>
                    </button>
                </div>
            ),
        },
    ];

    const totalData = pagination?.total_items ?? 0;
    const totalPages = pagination?.total_pages ?? 1;
    const pageSize = pagination?.limit ?? PAGE_SIZE;

    return (
        <div className="flex">
            {/* Sidebar */}
            <Sidebar hide={hide} page={2} />

            <div className="w-full">
                {/* Header */}
                <Header hide={hide} handleClick={handleClick} />

                {/* Content */}
                <main className="px-7 py-5 space-y-5">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                        <h1 className="text-xl font-semibold">Products</h1>
                        <button
                            type="button"
                            className="flex cursor-pointer items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
                            onClick={openAddModal}
                        >
                            <Icon className="text-lg" icon="akar-icons:plus" />
                            Add Product
                        </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                        <div className="flex flex-1 items-center gap-2 rounded-lg bg-gray-300/30">
                            <Icon icon="lucide:search" className="ml-3 text-gray-500" width={16} height={16} />
                            <input
                                type="search"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder="Cari nama atau kode produk..."
                                className="w-full bg-transparent py-2 pr-3 text-sm outline-none"
                            />
                        </div>
                        <select
                            value={category}
                            onChange={(event) => {
                                setCategory(event.target.value);
                                setPage(1);
                            }}
                            className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm outline-none focus:border-blue-600"
                        >
                            <option value="">Semua kategori</option>
                            {CATEGORIES.map((item) => (
                                <option key={item} value={item}>{item}</option>
                            ))}
                        </select>
                    </div>

                    {notice && (
                        <p className="rounded-lg bg-green-50 px-4 py-2 text-sm text-green-700">{notice}</p>
                    )}
                    {actionError && (
                        <p className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{actionError}</p>
                    )}

                    {loading ? (
                        <LoadingState label="Memuat produk..." />
                    ) : error ? (
                        <ErrorState message={error} onRetry={() => setReloadKey((key) => key + 1)} />
                    ) : products.length === 0 ? (
                        <EmptyState message="Produk tidak ditemukan" />
                    ) : (
                        <Table<Product>
                            columns={columns}
                            data={products}
                            totalData={totalData}
                            totalPages={totalPages}
                            page={page}
                            pageSize={pageSize}
                            onPageChange={setPage}
                            rowKey={(row) => row._id}
                        />
                    )}
                </main>
            </div>

            <ProductFormModal
                open={modalOpen}
                product={editingProduct}
                onClose={() => setModalOpen(false)}
                onSaved={handleSaved}
            />
        </div>
    )
}

export default Products;
