import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Cashier, CashierClosing, Cashiers, History, IrisAI, Login, Orders, Overview, Products, ValidatorOrders } from './pages';
import { ProtectedRoute } from './components';
import { AuthProvider } from './context/AuthContext';

function AnimatedRoutes() {
  const location = useLocation();

  return (
    <div key={location.pathname} className="page-transition">
      <Routes location={location}>
        {/* Dashboard (owner) */}
        <Route index element={<ProtectedRoute allow={["owner"]}><Overview /></ProtectedRoute>} />
        <Route path="/products" element={<ProtectedRoute allow={["owner"]}><Products /></ProtectedRoute>} />
        <Route path="/orders" element={<ProtectedRoute allow={["owner"]}><Orders /></ProtectedRoute>} />
        <Route path="/ai-assistant" element={<ProtectedRoute allow={["owner"]}><IrisAI /></ProtectedRoute>} />
        <Route path="/iris-ai" element={<Navigate to="/ai-assistant" replace />} />
        <Route path="/cashiers" element={<ProtectedRoute allow={["owner"]}><Cashiers /></ProtectedRoute>} />
        <Route path="/cashier-closing" element={<ProtectedRoute allow={["owner", "validator"]}><CashierClosing /></ProtectedRoute>} />
        <Route path="/validator" element={<ProtectedRoute allow={["owner", "validator"]}><ValidatorOrders /></ProtectedRoute>} />

        {/* Auth */}
        <Route path="/login" element={<Login />} />

        {/* Cashier */}
        <Route path="/cashier" element={<ProtectedRoute allow={["cashier"]}><Cashier /></ProtectedRoute>} />
        <Route path="/history" element={<ProtectedRoute allow={["cashier"]}><History /></ProtectedRoute>} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AnimatedRoutes />
      </BrowserRouter>
    </AuthProvider>
  )
}

export default App
