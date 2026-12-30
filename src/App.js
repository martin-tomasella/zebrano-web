

import React from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './hooks/useAuth'
import { puedeAccederRuta, primeraRutaPermitida } from './lib/permisos'
import AvisoNoGuardado  from './components/AvisoNoGuardado'
import Login            from './pages/Login'
import Dashboard        from './pages/Dashboard'
import Proyectos        from './pages/Proyectos'
import Clientes         from './pages/Clientes'
import Ventas           from './pages/Ventas'
import Produccion       from './pages/Produccion'
import Cotizador        from './pages/Cotizador'
import LandingPreview   from './pages/Landing'
import Usuarios         from './pages/Usuarios'
import RRSS             from './pages/RRSS'
import RRSSImport       from './pages/RRSSImport'
import Prospectos       from './pages/Prospectos'
import ProspectoDetalle from './pages/ProspectoDetalle'
import TikTok           from './pages/TikTok'
import CajaChica        from './pages/CajaChica'
import Finanzas         from './pages/Finanzas'
import Proveedores      from './pages/Proveedores'
import Materiales       from './pages/Materiales'
import Compras          from './pages/Compras'
import Ordenes          from './pages/Ordenes'
import Prospeccion      from './pages/Prospeccion'
import CotizadorModular from './pages/CotizadorModular'
import NuevoTrabajo     from './pages/NuevoTrabajo'
import Mercado          from './pages/Mercado'
import Personal         from './pages/Personal'
import HorasTrabajo     from './pages/HorasTrabajo'
import Metricas         from './pages/Metricas'
import Oficina          from './pages/Oficina'

function PrivateRoute({ children }) {
  const { user, profile, loading } = useAuth()
  const location = useLocation()

  if (loading) return (
    <div style={{ minHeight:'100vh', display:'flex', alignItems:'center', justifyContent:'center', background:'var(--z-bg)' }}>
      <div style={{ width:24, height:24, border:'2px solid var(--z-border)', borderTop:'2px solid var(--z-primary)', borderRadius:'50%', animation:'spin 0.8s linear infinite' }} />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  )

  if (!user) return <Navigate to="/login" replace />

  // Bloqueo por rol: si el perfil ya cargó y el rol no tiene acceso a esta ruta,
  // se redirige a la primera ruta permitida para ese rol (evita acceso directo por URL).
  if (profile && !puedeAccederRuta(profile.rol, location.pathname)) {
    return <Navigate to={primeraRutaPermitida(profile.rol)} replace />
  }

  return children
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login"            element={<Login />} />
      <Route path="/"                 element={<PrivateRoute><Dashboard /></PrivateRoute>} />
      <Route path="/proyectos"        element={<PrivateRoute><Proyectos /></PrivateRoute>} />
      <Route path="/clientes"         element={<PrivateRoute><Clientes /></PrivateRoute>} />
      <Route path="/ventas"           element={<PrivateRoute><Ventas /></PrivateRoute>} />
      <Route path="/produccion"       element={<PrivateRoute><Produccion /></PrivateRoute>} />
      <Route path="/cotizador"        element={<PrivateRoute><Cotizador /></PrivateRoute>} />
      <Route path="/landing"          element={<PrivateRoute><LandingPreview /></PrivateRoute>} />
      <Route path="/usuarios"         element={<PrivateRoute><Usuarios /></PrivateRoute>} />
      <Route path="/rrss"             element={<PrivateRoute><RRSS /></PrivateRoute>} />
      <Route path="/rrss/importar"    element={<PrivateRoute><RRSSImport /></PrivateRoute>} />
      <Route path="/tiktok"           element={<PrivateRoute><TikTok /></PrivateRoute>} />
      <Route path="/prospectos"       element={<PrivateRoute><Prospectos /></PrivateRoute>} />
      <Route path="/prospectos/:id"   element={<PrivateRoute><ProspectoDetalle /></PrivateRoute>} />
      <Route path="/caja-chica"       element={<PrivateRoute><CajaChica /></PrivateRoute>} />
      <Route path="/finanzas"         element={<PrivateRoute><Finanzas /></PrivateRoute>} />
      <Route path="/proveedores"      element={<PrivateRoute><Proveedores /></PrivateRoute>} />
      <Route path="/cotizar-modulos"  element={<PrivateRoute><CotizadorModular /></PrivateRoute>} />
      <Route path="/cotizador/nuevo"  element={<PrivateRoute><NuevoTrabajo /></PrivateRoute>} />
      <Route path="/personal"         element={<PrivateRoute><Personal /></PrivateRoute>} />
      <Route path="/mercado"          element={<PrivateRoute><Mercado /></PrivateRoute>} />
      <Route path="/prospeccion"      element={<PrivateRoute><Prospeccion /></PrivateRoute>} />
      <Route path="/ordenes"          element={<PrivateRoute><Ordenes /></PrivateRoute>} />
      <Route path="/compras"          element={<PrivateRoute><Compras /></PrivateRoute>} />
      <Route path="/materiales"       element={<PrivateRoute><Materiales /></PrivateRoute>} />
      <Route path="/horas-trabajo"    element={<PrivateRoute><HorasTrabajo /></PrivateRoute>} />
      <Route path="/metricas"         element={<PrivateRoute><Metricas /></PrivateRoute>} />
      <Route path="/oficina"          element={<PrivateRoute><Oficina /></PrivateRoute>} />
      <Route path="*"                 element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <AvisoNoGuardado />
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  )
}
