import { useEffect, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'

/**
 * Pantalla PÚBLICA donde el cajero acepta la invitación (link de WhatsApp).
 * Flujo: ver_invitacion(token) -> el cajero crea SU cuenta (email+clave)
 *        -> aceptar_invitacion(token) lo vincula al negocio como cajero.
 * Login posterior: por EMAIL (único) => imposible cruzarse entre negocios.
 */
export default function AceptarInvitacion() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const navigate = useNavigate()
  const { recargarPerfil } = useAuth()

  const [info, setInfo] = useState(null) // { valida, negocio, nombre, motivo }
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)

  useEffect(() => {
    supabase.rpc('ver_invitacion', { p_token: token }).then(({ data, error }) => {
      setInfo(error ? { valida: false, motivo: 'Error al leer la invitación' } : data)
    })
  }, [token])

  async function aceptar(e) {
    e.preventDefault()
    setError(''); setCargando(true)
    try {
      const { data, error: e1 } = await supabase.auth.signUp({ email: email.trim(), password })
      if (e1) throw e1
      if (!data.session) {
        setError('Cuenta creada. Confirmá tu email y volvé a abrir el link para completar.')
        return
      }
      const { error: e2 } = await supabase.rpc('aceptar_invitacion', { p_token: token })
      if (e2) throw e2
      await recargarPerfil()
      navigate('/ventas')
    } catch (err) {
      setError(err.message ?? 'Error')
    } finally {
      setCargando(false)
    }
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4">
      <div className="flex items-center gap-3 mb-6">
        <span className="grid place-items-center w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-500 text-white text-2xl shadow-lg">📦</span>
        <span className="text-3xl font-extrabold bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent">StockAPP</span>
      </div>

      <div className="w-full max-w-sm bg-white rounded-3xl shadow-xl shadow-indigo-100 border border-slate-100 p-6">
        {!info ? (
          <p className="text-center text-slate-400 animate-pulse">Verificando invitación…</p>
        ) : !info.valida ? (
          <div className="text-center">
            <p className="text-4xl mb-2">⛔</p>
            <p className="font-bold text-slate-800">Invitación no válida</p>
            <p className="text-sm text-slate-500 mt-1">{info.motivo}</p>
            <button onClick={() => navigate('/login')} className="mt-4 text-indigo-600 font-medium hover:underline">
              Ir al inicio
            </button>
          </div>
        ) : (
          <form onSubmit={aceptar} className="space-y-4">
            <div>
              <p className="text-sm text-slate-500">Te invitaron a unirte como cajero a</p>
              <p className="text-xl font-extrabold text-slate-900">{info.negocio}</p>
              {info.nombre && <p className="text-sm text-indigo-600 font-medium">como “{info.nombre}”</p>}
            </div>
            <p className="text-sm text-slate-600">Creá tu cuenta para empezar:</p>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="Tu email" required
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 focus:border-indigo-500 focus:outline-none" />
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
              placeholder="Elegí una contraseña" required minLength={6}
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 focus:border-indigo-500 focus:outline-none" />
            {error && <p className="text-sm text-rose-600">{error}</p>}
            <button disabled={cargando}
              className="w-full bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-xl py-3 font-semibold
                         shadow-lg shadow-indigo-200 hover:opacity-95 active:scale-[0.99] transition disabled:opacity-50">
              {cargando ? 'Creando cuenta…' : 'Aceptar y crear mi cuenta'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
