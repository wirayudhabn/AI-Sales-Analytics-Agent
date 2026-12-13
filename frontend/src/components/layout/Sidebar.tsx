import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon } from '@iconify/react';
import { useAuth } from "../../context/AuthContext";

const Sidebar = ({ hide, page }: { hide: boolean; page: number }) => {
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
        <nav className={`shrink-0 p-2 md:p-4 flex flex-col gap-3 w-[4.5rem] md:w-56 h-dvh border-r border-gray-300 sticky top-0 font-semibold ${hide ? "-ml-[4.5rem] md:-ml-56" : "ml-0"} transition-all`}>
            <div className="p-2 flex items-center gap-2">
                <img src="/logo.png" alt="Logo Aplikasi" className="w-7 h-7" />
                <h2 className="text-blue-600 hidden md:inline">Iris</h2>
            </div>
            <div className="flex flex-col gap-1 p-2 h-full">
                <Link className={`w-full flex items-center gap-2 p-2 rounded-lg ${page === 1 ? "md:bg-blue-100 text-blue-600" : ""}`} to={'/'}><Icon className="text-xl" icon="boxicons:grid-column-left" /> <span className="hidden md:inline">Overview</span></Link>
                <Link className={`w-full flex items-center gap-2 p-2 rounded-lg ${page === 2 ? "md:bg-blue-100 text-blue-600" : ""}`} to={'/products'}><Icon className="text-xl" icon="akar-icons:shipping-box-01" /> <span className="hidden md:inline">Products</span></Link>
                <Link className={`w-full flex items-center gap-2 p-2 rounded-lg ${page === 3 ? "md:bg-blue-100 text-blue-600" : ""}`} to={'/orders'}><Icon className="text-xl" icon="icon-park-outline:transaction-order" /> <span className="hidden md:inline">Orders</span></Link>
                <Link className={`w-full flex items-center gap-2 p-2 rounded-lg ${page === 4 ? "md:bg-blue-100 text-blue-600" : ""}`} to={'/iris-ai'}><Icon className="text-xl" icon="mage:robot-happy" /> <span className="hidden md:inline">Iris AI</span></Link>
                <Link className={`w-full flex items-center gap-2 p-2 rounded-lg ${page === 5 ? "md:bg-blue-100 text-blue-600" : ""}`} to={'/cashiers'}><Icon className="text-xl" icon="lucide:users" /> <span className="hidden md:inline">Kasir</span></Link>
            </div>
            <button
                type="button"
                onClick={handleLogout}
                disabled={signingOut}
                className="w-full flex items-center gap-2 p-2 rounded-lg text-red-600 cursor-pointer disabled:opacity-50"
            >
                <Icon className="text-xl" icon="boxicons:arrow-out-left-square-half-filled" />
                <span className="hidden md:inline">{signingOut ? "Keluar..." : "Sign Out"}</span>
            </button>
        </nav>
    )
}

export default Sidebar;
