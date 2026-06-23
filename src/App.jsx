import { Routes, Route, Navigate, Link, useLocation } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import Login from './pages/Login'
import Stock from './pages/Stock'
import PuntoDeVenta from './pages/PuntoDeVenta'
import Cajeros from './pages/Cajeros'
import HistorialVentas from './pages/HistorialVentas'
import Caja from './pages/Caja'
import AceptarInvitacion from './pages/AceptarInvitacion'

function ProtectedRoute({ children, soloAdmin = false }) {
  const { user, perfil, cargando, perfilCargando } = useAuth()
  if (cargando) return <Cargando />
  if (!user) return <Navigate to="/login" replace />
  if (perfilCargando) return <Cargando />
  if (soloAdmin && perfil?.rol !== 'admin') return <Navigate to="/ventas" replace />
  return children
}

function Cargando() {
  return (
    <div className="p-10 text-center text-slate-400 animate-pulse">Cargando…</div>
  )
}

// Items de navegación (se filtran por rol)
const NAV = [
  { to: '/stock', label: 'Stock', icon: '📦', soloAdmin: true },
  { to: '/ventas', label: 'Vender', icon: '🛒', soloAdmin: false },
  { to: '/caja', label: 'Caja', icon: '💰', soloAdmin: true },
  { to: '/cajeros', label: 'Cajeros', icon: '👥', soloAdmin: true },
]

function Marca() {
  return (
    <Link to="/ventas" className="flex items-center gap-2 font-extrabold text-lg">
      <span className="grid place-items-center w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 text-white text-base shadow">📦</span>
      <span className="bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent">StockAPP</span>
    </Link>
  )
}

function Nav() {
  const { user, perfil, logout } = useAuth()
  const { pathname } = useLocation()
  if (!user) return null
  const items = NAV.filter((i) => !i.soloAdmin || perfil?.rol === 'admin')

  return (
    <>
      {/* Barra superior */}
      <header className="sticky top-0 z-30 bg-white/80 backdrop-blur border-b border-slate-200">
        <div className="max-w-6xl mx-auto flex items-center gap-2 px-4 h-14">
          <Marca />
          {/* Links en desktop */}
          <nav className="hidden md:flex items-center gap-1 ml-4">
            {items.map((i) => (
              <Link key={i.to} to={i.to}
                className={`px-3 py-2 rounded-lg text-sm font-semibold transition ${
                  pathname === i.to
                    ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow'
                    : 'text-slate-600 hover:bg-slate-100'}`}>
                <span className="mr-1">{i.icon}</span>{i.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden sm:inline text-xs text-slate-500">
              {perfil?.username || perfil?.email} · <b className="text-indigo-600">{perfil?.rol}</b>
            </span>
            <button onClick={logout}
              className="text-sm font-medium text-rose-600 hover:text-rose-700">Salir</button>
          </div>
        </div>
      </header>

      {/* Barra inferior tipo app (solo móvil) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/90 backdrop-blur border-t border-slate-200
                      flex justify-around px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
        {items.map((i) => {
          const activo = pathname === i.to
          return (
            <Link key={i.to} to={i.to}
              className={`flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold transition ${
                activo ? 'text-indigo-600' : 'text-slate-400'}`}>
              <span className={`text-xl leading-none ${activo ? 'scale-110' : ''} transition`}>{i.icon}</span>
              {i.label}
            </Link>
          )
        })}
      </nav>
    </>
  )
}

export default function App() {
  const { user } = useAuth()
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-indigo-50/30 to-violet-50/40 text-slate-800">
      <Nav />
      {/* padding inferior en móvil para no tapar contenido con la barra de tabs */}
      <main className={user ? 'pb-24 md:pb-6' : ''}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/invitacion" element={<AceptarInvitacion />} />
          <Route path="/stock" element={<ProtectedRoute soloAdmin><Stock /></ProtectedRoute>} />
          <Route path="/ventas" element={<ProtectedRoute><PuntoDeVenta /></ProtectedRoute>} />
          <Route path="/caja" element={<ProtectedRoute soloAdmin><Caja /></ProtectedRoute>} />
          <Route path="/historial" element={<ProtectedRoute soloAdmin><HistorialVentas /></ProtectedRoute>} />
          <Route path="/cajeros" element={<ProtectedRoute soloAdmin><Cajeros /></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/ventas" replace />} />
        </Routes>
      </main>
    </div>
  )
}
