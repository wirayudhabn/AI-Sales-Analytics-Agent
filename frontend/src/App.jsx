import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Cashier, Cashiers, History, IrisAI, Login, Orders, Overview, Products } from './pages';
import { ProtectedRoute } from './components';
import { AuthProvider } from './context/AuthContext';

function App() {

  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Dashboard (owner) */}
          <Route index element={<ProtectedRoute allow={["owner"]}><Overview /></ProtectedRoute>} />
          <Route path="/products" element={<ProtectedRoute allow={["owner"]}><Products /></ProtectedRoute>} />
          <Route path="/orders" element={<ProtectedRoute allow={["owner"]}><Orders /></ProtectedRoute>} />
          <Route path="/iris-ai" element={<ProtectedRoute allow={["owner"]}><IrisAI /></ProtectedRoute>} />
          <Route path="/cashiers" element={<ProtectedRoute allow={["owner"]}><Cashiers /></ProtectedRoute>} />

          {/* Auth */}
          <Route path="/login" element={<Login />} />

          {/* Cashier */}
          <Route path="/cashier" element={<ProtectedRoute allow={["cashier"]}><Cashier /></ProtectedRoute>} />
          <Route path="/history" element={<ProtectedRoute allow={["cashier"]}><History /></ProtectedRoute>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

export default App
