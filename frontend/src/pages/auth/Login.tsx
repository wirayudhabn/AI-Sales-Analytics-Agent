import { useState } from "react";
import type { FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { toApiError } from "../../services/api";

const inputClass =
    "min-h-12 w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-base outline-none placeholder:text-gray-500 focus:border-blue-600 sm:px-5 sm:py-4";

const Login = () => {
    const navigate = useNavigate();
    const { login, isAuthenticated, role } = useAuth();
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [remember, setRemember] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    if (isAuthenticated) {
        const target = role === "cashier" ? "/cashier" : role === "validator" ? "/validator" : "/";
        return <Navigate to={target} replace />;
    }

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();

        if (!email.trim() || !password) {
            setError("Email dan password wajib diisi.");
            return;
        }
        setError("");
        setLoading(true);

        try {
            const user = await login(email.trim(), password, remember);
            const target = user.role === "cashier" ? "/cashier" : user.role === "validator" ? "/validator" : "/";
            navigate(target, { replace: true });
        } catch (err) {
            setError(toApiError(err).message);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="flex min-h-dvh items-center justify-center bg-white px-4 py-5 sm:p-8">
            <div className="grid w-full max-w-6xl grid-cols-1 items-center gap-6 md:grid-cols-2 md:gap-8">
                {/* Kolom kiri: form */}
                <section className="flex min-w-0 flex-col">
                    <div className="mb-8 sm:mb-12 lg:mb-16">
                        <img src="/logo.png" alt="Iris" className="size-20 object-contain" />
                    </div>

                    <h1 className="text-3xl font-semibold leading-tight text-[#0B2447] sm:text-4xl">
                        Halo, Selamat
                        <br />
                        Datang Kembali
                    </h1>
                    <p className="mt-5 max-w-md text-slate-600 sm:mt-8">
                        Selamat bertugas, silakan masuk untuk memproses transaksi dan melihat sesi kasir.
                    </p>

                    <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-4 sm:mt-10 lg:mt-12" noValidate>
                        <input
                            type="email"
                            aria-label="Email"
                            placeholder="Email"
                            autoComplete="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className={inputClass}
                        />
                        <input
                            type="password"
                            aria-label="Password"
                            placeholder="Password"
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className={inputClass}
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
                            <label className="flex min-h-11 cursor-pointer items-center gap-3">
                                <input
                                    type="checkbox"
                                    checked={remember}
                                    onChange={(e) => setRemember(e.target.checked)}
                                    className="size-5"
                                />
                                Remember me
                            </label>
                            <button type="button" className="min-h-11 cursor-pointer py-2 text-left hover:underline">
                                Forgot Password
                            </button>
                        </div>

                        {error && (
                            <p role="alert" className="break-words text-sm text-red-600 [overflow-wrap:anywhere]">
                                {error}
                            </p>
                        )}

                        <button
                            type="submit"
                            disabled={loading}
                            className="mt-4 min-h-11 self-start cursor-pointer rounded-lg bg-blue-600 px-6 py-3 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 sm:mt-6"
                        >
                            {loading ? "Memproses..." : "Sign In"}
                        </button>
                    </form>
                </section>

                {/* Kolom kanan: ilustrasi (letakkan file di frontend/public/login-barista.png) */}
                <section className="hidden md:block">
                    <div className="aspect-[4/5] w-full overflow-hidden rounded-3xl bg-gray-100">
                        <img
                            src="/login-barista.png"
                            alt="Barista menyiapkan kopi"
                            className="h-full w-full object-cover"
                        />
                    </div>
                </section>
            </div>
        </div>
    );
};

export default Login;