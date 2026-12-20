import { Navigate, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import type { Role } from "../services/types";

type ProtectedRouteProps = {
    children: ReactNode;
    allow?: Role[];
};

export default function ProtectedRoute({ children, allow }: ProtectedRouteProps) {
    const { isAuthenticated, role } = useAuth();
    const location = useLocation();

    if (!isAuthenticated) {
        return <Navigate to="/login" replace state={{ from: location.pathname }} />;
    }

    if (allow && role && !allow.includes(role)) {
        return <Navigate to={role === "cashier" ? "/cashier" : "/"} replace />;
    }

    return <>{children}</>;
}
