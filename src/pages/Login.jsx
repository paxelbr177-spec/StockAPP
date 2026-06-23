import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import { usernameAEmail } from '../lib/constants'

export default function Login() {
  const [modo, setModo] = useState('login') // 'login' | 'registro'
  const [nombreNegocio, setNombreNegocio] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)
  const navigate = useNavigate()
  const { recargarPerfil } = useAuth()

  async function onSubmit(e) {
    e.preventDefault()
    setError(''); setCargando(true)
    try {
      if (modo === 'registro') {
        // 1) Crea el usuario en Supabase Auth
        const { data, error: e1 } = await supabase.auth.signUp({ email, password })
        if (e1) throw e1
        if (!data.session) {
          // Si tienes activada la confirmación por email, no habrá sesión aún.
          setError('Revisa tu correo para confirmar la cuenta y luego inicia sesión.')
          return
        }
        // 2) Crea el negocio y vincula a este usuario como admin (RPC transaccional)
        const { error: e2 } = await supabase.rpc('crear_negocio_y_admin', {
          p_nombre_negocio: nombreNegocio,
        })
        if (e2) throw e2
        await recargarPerfil()
        navigate('/stock')
      } else {
        // Admin entra con email (lleva "@"); cajero entra con su usuario.
        const credEmail = email.includes('@') ? email.trim() : usernameAEmail(email)
        const { error: e1 } = await supabase.auth.signInWithPassword({ email: credEmail, password })
        if (e1) throw e1
        await recargarPerfil()
        navigate('/ventas')
      }
    } catch (err) {
      setError(err.message ?? 'Error inesperado')
    } finally {
      setCargando(false)
    }
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4">
      {/* Marca StockAPP */}
      <div className="flex items-center gap-3 mb-6">
        <span className="grid place-items-center w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-500 text-white text-2xl shadow-lg">📦</span>
        <span className="text-3xl font-extrabold bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent">StockAPP</span>
      </div>

      <form onSubmit={onSubmit}
        className="w-full max-w-sm bg-white rounded-3xl shadow-xl shadow-indigo-100 border border-slate-100 p-6 space-y-4">
        <h1 className="text-xl font-bold text-slate-900">
          {modo === 'registro' ? 'Registrar negocio' : 'Iniciar sesión'}
        </h1>

        {modo === 'registro' && (
          <input className="w-full border rounded-lg px-3 py-2" placeholder="Nombre del negocio"
            value={nombreNegocio} onChange={e => setNombreNegocio(e.target.value)} required />
        )}
        <input type={modo === 'registro' ? 'email' : 'text'}
          className="w-full border rounded-lg px-3 py-2"
          placeholder={modo === 'registro' ? 'Email del admin' : 'Email (admin) o usuario (cajero)'}
          value={email} onChange={e => setEmail(e.target.value)} required />
        <input type="password" className="w-full border rounded-lg px-3 py-2" placeholder="Contraseña"
          value={password} onChange={e => setPassword(e.target.value)} required minLength={6} />

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button disabled={cargando}
          className="w-full bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-xl py-3 font-semibold
                     shadow-lg shadow-indigo-200 hover:opacity-95 active:scale-[0.99] transition disabled:opacity-50">
          {cargando ? 'Procesando…' : modo === 'registro' ? 'Crear cuenta' : 'Entrar'}
        </button>

        <button type="button" onClick={() => { setModo(modo === 'login' ? 'registro' : 'login'); setError('') }}
          className="w-full text-sm text-indigo-600 font-medium hover:underline">
          {modo === 'login' ? '¿Negocio nuevo? Regístrate' : '¿Ya tienes cuenta? Inicia sesión'}
        </button>
      </form>
    </div>
  )
}
