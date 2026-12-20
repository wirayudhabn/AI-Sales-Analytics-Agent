import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Icon } from "@iconify/react";
import Dialog from "../layout/Dialog";
import { createCashier, updateCashier } from "../../services/cashiers";
import { toApiError } from "../../services/api";
import type { Cashier, UpdateCashierPayload } from "../../services/types";

type CashierFormModalProps = {
    open: boolean;
    cashier: Cashier | null;
    onClose: () => void;
    onSaved: (message: string) => void;
};

const inputClass =
    "min-h-11 w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 outline-none focus:border-blue-600";

const CashierFormModal = ({ open, cashier, onClose, onSaved }: CashierFormModalProps) => {
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [isActive, setIsActive] = useState(true);
    const [error, setError] = useState("");
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (!open) return;
        setName(cashier?.name ?? "");
        setEmail(cashier?.email ?? "");
        setPassword("");
        setShowPassword(false);
        setIsActive(cashier?.is_active ?? true);
        setError("");
        setFieldErrors({});
    }, [open, cashier]);

    if (!open) return null;

    const isEdit = cashier !== null;

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault();
        setError("");
        setFieldErrors({});

        if (!name.trim()) {
            setFieldErrors({ name: "Nama lengkap wajib diisi" });
            return;
        }
        if (!email.trim()) {
            setFieldErrors({ email: "Email wajib diisi" });
            return;
        }
        if (!isEdit && password.length < 6) {
            setFieldErrors({ password: "Password minimal 6 karakter" });
            return;
        }
        if (isEdit && password !== "" && password.length < 6) {
            setFieldErrors({ password: "Password minimal 6 karakter" });
            return;
        }

        setSubmitting(true);
        try {
            if (isEdit) {
                const payload: UpdateCashierPayload = {
                    name: name.trim(),
                    email: email.trim(),
                    is_active: isActive,
                };
                if (password !== "") {
                    payload.password = password;
                }
                const result = await updateCashier(cashier._id, payload);
                onSaved(result.message);
            } else {
                const result = await createCashier({
                    name: name.trim(),
                    email: email.trim(),
                    password,
                });
                onSaved(result.message);
            }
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
            labelledBy="cashier-dialog-title"
            className="w-full max-w-xl rounded-2xl bg-white p-4 sm:p-6"
        >
            <form
                onSubmit={handleSubmit}
                className="space-y-4"
            >
                <div className="flex items-center justify-between">
                    <h2 id="cashier-dialog-title" className="min-w-0 break-words text-xl font-semibold">{isEdit ? "Edit Kasir" : "Tambah Kasir"}</h2>
                    <button type="button" onClick={onClose} aria-label="Tutup" className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100">
                        <Icon icon="lucide:x" className="text-2xl" />
                    </button>
                </div>

                {error && (
                    <div role="alert" className="break-words rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 [overflow-wrap:anywhere]">
                        {error}
                    </div>
                )}

                <div className="space-y-1">
                    <label className="text-sm font-medium" htmlFor="cashier-name">Nama Lengkap</label>
                    <input
                        id="cashier-name"
                        type="text"
                        data-dialog-initial-focus
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="Contoh: Budi Santoso"
                        className={inputClass}
                    />
                    {fieldErrors.name && <p className="text-xs text-red-600">{fieldErrors.name}</p>}
                </div>

                <div className="space-y-1">
                    <label className="text-sm font-medium" htmlFor="cashier-email">Email</label>
                    <input
                        id="cashier-email"
                        type="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="Contoh: budi@indocafe.com"
                        className={inputClass}
                    />
                    {fieldErrors.email && <p className="text-xs text-red-600">{fieldErrors.email}</p>}
                </div>

                <div className="space-y-1">
                    <label className="text-sm font-medium" htmlFor="cashier-password">Password</label>
                    <div className="relative">
                        <input
                            id="cashier-password"
                            type={showPassword ? "text" : "password"}
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                            placeholder={
                                isEdit
                                    ? "Kosongkan jika tidak ingin mengubah password"
                                    : "Minimal 6 karakter"
                            }
                            className={`${inputClass} pr-11`}
                        />
                        <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? "Sembunyikan password" : "Lihat password"}
                            className="absolute right-1 top-1/2 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:text-gray-700"
                        >
                            <Icon icon={showPassword ? "lucide:eye-off" : "lucide:eye"} className="text-xl" />
                        </button>
                    </div>
                    {fieldErrors.password && <p className="text-xs text-red-600">{fieldErrors.password}</p>}
                </div>

                {isEdit && (
                    <label className="flex min-h-11 items-center gap-3 text-sm">
                        <input
                            type="checkbox"
                            checked={isActive}
                            onChange={(event) => setIsActive(event.target.checked)}
                            className="size-5 accent-blue-600"
                        />
                        <span>Akun aktif</span>
                    </label>
                )}

                <div className="flex flex-col-reverse justify-end gap-2 pt-2 sm:flex-row">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={submitting}
                        className="min-h-11 cursor-pointer rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                    >
                        Batal
                    </button>
                    <button
                        type="submit"
                        disabled={submitting}
                        className="min-h-11 cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                        {submitting ? "Menyimpan..." : isEdit ? "Simpan Perubahan" : "Tambah Kasir"}
                    </button>
                </div>
            </form>
        </Dialog>
    );
};

export default CashierFormModal;
