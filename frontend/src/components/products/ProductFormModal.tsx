import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Icon } from "@iconify/react";
import Dialog from "../layout/Dialog";
import { createProduct, updateProduct } from "../../services/products";
import { toApiError } from "../../services/api";
import { CATEGORIES, formatRupiah } from "../../utils/format";
import type { Product } from "../../services/types";

type ProductFormModalProps = {
    open: boolean;
    product: Product | null;
    onClose: () => void;
    onSaved: (message: string) => void;
};

const inputClass =
    "min-h-11 w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 outline-none focus:border-blue-600";

const ProductFormModal = ({ open, product, onClose, onSaved }: ProductFormModalProps) => {
    const [name, setName] = useState("");
    const [category, setCategory] = useState<string>(CATEGORIES[0]);
    const [sellingPrice, setSellingPrice] = useState("");
    const [costPrice, setCostPrice] = useState("");
    const [isActive, setIsActive] = useState(true);
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [preview, setPreview] = useState<string | null>(null);
    const [error, setError] = useState("");
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (!open) return;
        setName(product?.name ?? "");
        setCategory(product?.category ?? CATEGORIES[0]);
        setSellingPrice(product ? String(product.selling_price) : "");
        setCostPrice(product?.cost_price !== null && product?.cost_price !== undefined ? String(product.cost_price) : "");
        setIsActive(product?.is_active ?? true);
        setImageFile(null);
        setError("");
        setFieldErrors({});
    }, [open, product]);

    useEffect(() => {
        if (imageFile) {
            const url = URL.createObjectURL(imageFile);
            setPreview(url);
            return () => URL.revokeObjectURL(url);
        }
        setPreview(product?.image_url ?? null);
        return undefined;
    }, [imageFile, product]);

    if (!open) return null;

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault();
        setError("");
        setFieldErrors({});

        if (!name.trim()) {
            setFieldErrors({ name: "Nama produk wajib diisi" });
            return;
        }
        if (sellingPrice === "" || Number.isNaN(Number(sellingPrice)) || Number(sellingPrice) < 0) {
            setFieldErrors({ selling_price: "Harga jual wajib berupa angka positif" });
            return;
        }
        if (costPrice !== "" && (Number.isNaN(Number(costPrice)) || Number(costPrice) < 0)) {
            setFieldErrors({ cost_price: "Harga modal harus berupa angka positif" });
            return;
        }

        const payload = {
            name: name.trim(),
            category,
            selling_price: Number(sellingPrice),
            cost_price: costPrice === "" ? null : Number(costPrice),
            is_active: isActive,
            image: imageFile,
        };

        setSubmitting(true);
        try {
            const result = product
                ? await updateProduct(product._id, payload)
                : await createProduct(payload);
            onSaved(result.message);
            onClose();
        } catch (err) {
            const apiError = toApiError(err);
            setError(apiError.message);
            setFieldErrors(apiError.fields ?? {});
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            labelledBy="product-dialog-title"
            className="w-full max-w-xl rounded-2xl bg-white p-4 sm:p-6"
        >
            <form
                onSubmit={handleSubmit}
                className="space-y-4"
            >
                <div className="flex items-center justify-between">
                    <h2 id="product-dialog-title" className="min-w-0 break-words text-xl font-semibold">{product ? "Edit Produk" : "Tambah Produk"}</h2>
                    <button type="button" onClick={onClose} aria-label="Tutup" className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100">
                        <Icon icon="lucide:x" className="text-2xl" />
                    </button>
                </div>

                <div className="space-y-1">
                    <label className="text-sm font-medium" htmlFor="product-name">Nama Produk</label>
                    <input
                        id="product-name"
                        type="text"
                        data-dialog-initial-focus
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="Contoh: Cafe Latte"
                        className={inputClass}
                    />
                    {fieldErrors.name && <p className="text-sm text-red-600">{fieldErrors.name}</p>}
                </div>

                <div className="space-y-1">
                    <label className="text-sm font-medium" htmlFor="product-category">Kategori</label>
                    <select
                        id="product-category"
                        value={category}
                        onChange={(event) => setCategory(event.target.value)}
                        className={inputClass}
                    >
                        {CATEGORIES.map((item) => (
                            <option key={item} value={item}>{item}</option>
                        ))}
                    </select>
                    {fieldErrors.category && <p className="text-sm text-red-600">{fieldErrors.category}</p>}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                        <label className="text-sm font-medium" htmlFor="product-selling-price">Harga Jual</label>
                        <input
                            id="product-selling-price"
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            value={sellingPrice}
                            onChange={(event) => setSellingPrice(event.target.value)}
                            placeholder="18000"
                            className={inputClass}
                        />
                        {fieldErrors.selling_price && <p className="text-sm text-red-600">{fieldErrors.selling_price}</p>}
                    </div>

                    <div className="space-y-1">
                        <label className="text-sm font-medium" htmlFor="product-cost-price">Harga Modal</label>
                        <input
                            id="product-cost-price"
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            value={costPrice}
                            onChange={(event) => setCostPrice(event.target.value)}
                            placeholder="8000"
                            className={inputClass}
                        />
                        {fieldErrors.cost_price && <p className="text-sm text-red-600">{fieldErrors.cost_price}</p>}
                    </div>
                </div>

                <div className="space-y-1">
                    <label className="text-sm font-medium" htmlFor="product-image">Gambar</label>
                    <input
                        id="product-image"
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(event) => setImageFile(event.target.files?.[0] ?? null)}
                        className="w-full text-sm"
                    />
                    {fieldErrors.image && <p className="text-sm text-red-600">{fieldErrors.image}</p>}
                    {preview && (
                        <img
                            src={preview}
                            alt="Pratinjau produk"
                            className="mt-2 h-32 w-32 rounded-lg border border-gray-200 object-cover"
                            onError={(event) => {
                                event.currentTarget.style.display = "none";
                            }}
                        />
                    )}
                </div>

                <label className="flex items-center gap-2 text-sm font-medium">
                    <input
                        type="checkbox"
                        checked={isActive}
                        onChange={(event) => setIsActive(event.target.checked)}
                        className="size-5"
                    />
                    Produk aktif
                </label>

                {sellingPrice !== "" && !Number.isNaN(Number(sellingPrice)) && (
                    <p className="text-sm text-gray-500">Harga jual: {formatRupiah(Number(sellingPrice))}</p>
                )}

                {error && <p role="alert" className="break-words rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600 [overflow-wrap:anywhere]">{error}</p>}

                <div className="flex flex-col-reverse justify-end gap-2 pt-2 sm:flex-row sm:gap-3">
                    <button
                        type="button"
                        onClick={onClose}
                        className="min-h-11 cursor-pointer rounded-lg border border-gray-300 px-4 py-2 hover:bg-gray-100"
                    >
                        Batal
                    </button>
                    <button
                        type="submit"
                        disabled={submitting}
                        className="min-h-11 cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {submitting ? "Menyimpan..." : "Simpan"}
                    </button>
                </div>
            </form>
        </Dialog>
    );
};

export default ProductFormModal;
