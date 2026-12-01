import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon } from '@iconify/react';
import { useAuth } from "../../context/AuthContext";

const SidebarCashier = ({ page }: { page: number }) => {
    const navigate = useNavigate();
    const { logout } = useAuth();
    const [signingOut, setSigningOut] = useState(false);

    const handleLogout = async () => {
        if (signingOut) return;
        setSigningOut(true);
        await logout();
        navigate("/login", { replace: true });
    };

    return(
        <nav className={`p-4 flex flex-col items-center gap-3 h-dvh border-r border-gray-300 sticky top-0 font-semibold`}>
            <div className="p-2">
                <img src="/logo.png" alt="Logo Aplikasi" className="w-7 h-7" />
            </div>
            <div className="flex flex-col gap-1 p-2 h-full">
                <Link className={`w-full p-2 rounded-lg ${page === 1 ? "text-blue-600" : ""}`} to={'/cashier'}><Icon className="text-xl" icon="boxicons:grid-column-left" /></Link>
                <Link className={`w-full p-2 rounded-lg ${page === 2 ? "text-blue-600" : ""}`} to={'/history'}><Icon className="text-xl" icon="icon-park-outline:transaction-order" /></Link>
            </div>
            <button
                type="button"
                onClick={handleLogout}
                disabled={signingOut}
                className="w-full p-2 rounded-lg text-red-600 cursor-pointer disabled:opacity-50"
            >
                <Icon className="text-xl" icon="boxicons:arrow-out-left-square-half-filled" />
            </button>
        </nav>
    )
}

export default SidebarCashier;
