import { createContext, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { clearAuth, getStoredUser, getToken, persistAuth } from "../services/api";
import { login as loginRequest, logout as logoutRequest } from "../services/auth";
import type { AuthUser } from "../services/types";

type AuthContextValue = {
    user: AuthUser | null;
    token: string | null;
    isAuthenticated: boolean;
    role: AuthUser["role"] | null;
    login: (email: string, password: string, remember: boolean) => Promise<AuthUser>;
    logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<AuthUser | null>(() => getStoredUser());
    const [token, setToken] = useState<string | null>(() => getToken());

    const value = useMemo<AuthContextValue>(
        () => ({
            user,
            token,
            isAuthenticated: Boolean(user && token),
            role: user?.role ?? null,
            async login(email, password, remember) {
                const response = await loginRequest(email, password);
                persistAuth(response.token, response.user, remember);
                setUser(response.user);
                setToken(response.token);
                return response.user;
            },
            async logout() {
                try {
                    if (getToken()) {
                        await logoutRequest();
                    }
                } catch {
                    // Token mungkin sudah kedaluwarsa; tetap bersihkan sesi lokal.
                }
                clearAuth();
                setUser(null);
                setToken(null);
            },
        }),
        [user, token],
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error("useAuth harus dipakai di dalam AuthProvider");
    }
    return context;
}
